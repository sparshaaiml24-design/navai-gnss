"""Backend NTRIP client sessions (one per user) with RTCM decoding and SSR extraction."""
import asyncio
import collections
import time
from datetime import datetime, timezone

from gnss import orbit, rtcm
from gnss.sourcetable import request_bytes

MAX_RECONNECTS = 5
STALE_SECONDS = 30
MAX_SESSION_SECONDS = 2 * 3600


def now():
    return datetime.now(timezone.utc).isoformat()


class Dechunker:
    def __init__(self):
        self.buf = bytearray()

    def feed(self, data):
        self.buf += data
        out = bytearray()
        while True:
            j = self.buf.find(b"\r\n")
            if j < 0:
                break
            try:
                size = int(bytes(self.buf[:j]).split(b";")[0], 16)
            except ValueError:
                out += self.buf
                self.buf.clear()
                break
            if len(self.buf) < j + 2 + size + 2:
                break
            out += self.buf[j + 2:j + 2 + size]
            del self.buf[:j + 2 + size + 2]
        return bytes(out)


class NtripSession:
    def __init__(self, source, username, password, on_ssr=None, on_end=None):
        self.source = source
        self._username, self._password = username, password
        self.on_ssr, self.on_end = on_ssr, on_end
        self.status, self.detail = "connecting", "Opening TCP connection"
        self.log = collections.deque(maxlen=250)
        self.recent = collections.deque(maxlen=40)
        self.messages = {}
        self.satellites = {}
        self.station = None
        self.ephemerides = {}
        self.corrected_count = 0
        self.latest_epoch = None
        self.ssr = {"orbit_available": False, "clock_available": False, "messages": 0, "last_at": None, "systems": []}
        self.parser = rtcm.FrameParser()
        self.bytes_received = 0
        self.decoded = self.undecoded = 0
        self.reconnects = 0
        self.started_at, self.connected_at, self.last_data_at = now(), None, None
        self._rate = collections.deque(maxlen=60)
        self._stop = asyncio.Event()
        self.task = asyncio.create_task(self._run())

    def _log(self, level, message):
        self.log.appendleft({"at": now(), "level": level, "message": message})

    async def stop(self):
        self._stop.set()
        self.task.cancel()
        try:
            await self.task
        except (asyncio.CancelledError, Exception):
            pass

    def _set(self, status, detail):
        if status != self.status or detail != self.detail:
            self.status, self.detail = status, detail

    async def _run(self):
        started = time.monotonic()
        try:
            while not self._stop.is_set():
                try:
                    await self._connect_once(started)
                    if self._stop.is_set():
                        break
                    raise ConnectionError("Caster closed the connection")
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    self._set("error", str(exc)[:200])
                    self._log("error", str(exc)[:300])
                    if isinstance(exc, PermissionError) or not self.source.get("auto_reconnect", True) or self.reconnects >= MAX_RECONNECTS:
                        self._log("info", "Not reconnecting." if self.reconnects < MAX_RECONNECTS else f"Gave up after {MAX_RECONNECTS} reconnect attempts.")
                        return
                    if time.monotonic() - started > MAX_SESSION_SECONDS:
                        return
                    self.reconnects += 1
                    delay = min(30, 2 ** self.reconnects)
                    self._log("info", f"Reconnecting in {delay}s (attempt {self.reconnects}/{MAX_RECONNECTS})")
                    await asyncio.sleep(delay)
                    self._set("connecting", f"Reconnect attempt {self.reconnects}")
        except asyncio.CancelledError:
            pass
        finally:
            if self._stop.is_set():
                self._set("disconnected", "Disconnected by user")
                self._log("info", "Disconnected by user")
            if self.on_end:
                try:
                    await self.on_end(self)
                except Exception:
                    pass

    async def _connect_once(self, started):
        s = self.source
        self._log("info", f"Connecting to {s['host']}:{s['port']}/{s['mountpoint']} (NTRIP {s['version']}.0)")
        reader, writer = await asyncio.wait_for(asyncio.open_connection(s["host"], int(s["port"])), timeout=10)
        try:
            writer.write(request_bytes(s["host"], s["port"], s["mountpoint"], int(s["version"]), self._username, self._password))
            await writer.drain()
            head = await asyncio.wait_for(reader.readuntil(b"\r\n"), timeout=15)
            status_line = head.decode("latin1", "replace").strip()
            headers = b""
            if status_line.startswith("HTTP/"):
                headers = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=15)
            code = status_line.split(" ")[1] if " " in status_line else ""
            if status_line.startswith("SOURCETABLE"):
                raise PermissionError("Caster returned its sourcetable instead of data: the mountpoint does not exist or is offline.")
            if code == "401":
                raise PermissionError("401 Unauthorized: this mountpoint requires valid caster credentials.")
            if code not in ("200",):
                body = (await asyncio.wait_for(reader.read(400), timeout=3)).decode("latin1", "replace") if not reader.at_eof() else ""
                raise PermissionError(f"Caster rejected the request: {status_line} {body[:160]}".strip())
            if b"gnss/sourcetable" in headers.lower():
                raise PermissionError("Caster returned a sourcetable: mountpoint not found.")
            chunked = b"transfer-encoding: chunked" in headers.lower()
            dechunk = Dechunker() if chunked else None
            self.connected_at = now()
            self._set("connected", f"{status_line} · waiting for data")
            self._log("success", f"Caster accepted the request: {status_line}{' (chunked)' if chunked else ''}")
            while not self._stop.is_set():
                if time.monotonic() - started > MAX_SESSION_SECONDS:
                    self._log("info", "Maximum session length (2 h) reached; disconnecting.")
                    self._stop.set()
                    break
                try:
                    data = await asyncio.wait_for(reader.read(8192), timeout=STALE_SECONDS)
                except asyncio.TimeoutError:
                    raise ConnectionError(f"No data received for {STALE_SECONDS}s")
                if not data:
                    return
                if dechunk:
                    data = dechunk.feed(data)
                self._ingest(data)
        finally:
            writer.close()

    def _ingest(self, data):
        self.bytes_received += len(data)
        self.last_data_at = now()
        self._rate.append((time.monotonic(), len(data)))
        if self.status == "connected":
            self._set("receiving", "Bytes arriving; searching for RTCM 3 frames")
        for frame in self.parser.feed(data):
            record, _ = rtcm.decode(frame)
            key = record["identity"]
            m = self.messages.setdefault(key, {"identity": key, "number": record["number"], "category": record["category"], "count": 0,
                                               "supported": record["supported"], "decoded": 0, "undecoded": 0, "last_at": None, "last_epoch": None})
            m["count"] += 1
            m["last_at"] = record["received_at"]
            if record["decoded"]:
                m["decoded"] += 1
                self.decoded += 1
                if record.get("epoch"):
                    m["last_epoch"] = record["epoch"]
                    self.latest_epoch = {**record["epoch"], "message": key, "at": record["received_at"]}
                self._apply(record)
            else:
                m["undecoded"] += 1
                self.undecoded += 1
            self.recent.appendleft({k: record.get(k) for k in ("identity", "category", "decoded", "length", "received_at", "epoch", "error")})
        if self.decoded and self.status in ("connected", "receiving"):
            self._set("decoding", "Valid RTCM frames are being decoded")
        if self.ssr["orbit_available"] or self.ssr["clock_available"]:
            self._set("ssr_available", "SSR orbit/clock corrections extracted from received messages")

    def _sat(self, sat, system):
        return self.satellites.setdefault(sat, {"satellite": sat, "system": system})

    def _apply(self, record):
        info, at = record.get("info") or {}, record["received_at"]
        cat = record["category"]
        if record["number"] in (1005, 1006) and info:
            self.station = {**info, "at": at}
        elif cat == "ephemeris" and info.get("satellite"):
            sat = self._sat(info["satellite"], info["system"])
            sat.update(ephemeris_at=at, ephemeris_msg=record["identity"])
            eph = orbit.ephemeris_from_fields(info["system"], info.get("params") or {})
            if eph:
                self.ephemerides[info["satellite"]] = eph
                sat["ephemeris_iod"] = eph["iod"]
        elif cat == "observation" and info.get("satellites"):
            for sat in info["satellites"]:
                self._sat(sat, info["system"]).update(observed_at=at)
        elif cat == "ssr" and info.get("satellites") is not None:
            self.ssr["messages"] += 1
            self.ssr["last_at"] = at
            if info["system"] not in self.ssr["systems"]:
                self.ssr["systems"].append(info["system"])
            for row in info["satellites"]:
                sat = self._sat(row["satellite"], info["system"])
                if info["kind"] in ("orbit", "combined") and "radial" in row:
                    self.ssr["orbit_available"] = True
                    sat["ssr_orbit"] = {k: row.get(k) for k in ("radial", "along", "cross")} | {"at": at, "message": record["identity"]}
                if info["kind"] in ("clock", "combined") and "c0" in row:
                    self.ssr["clock_available"] = True
                    sat["ssr_clock"] = {k: row.get(k) for k in ("c0", "c1", "c2")} | {"at": at, "message": record["identity"]}
                sat["ssr_epoch"] = info.get("epoch")
                corr = self._correct(row, info, sat, at)
                if corr:
                    row["corrected"] = corr
            if self.on_ssr:
                asyncio.create_task(self.on_ssr(self, record))

    def _correct(self, row, info, sat, at):
        """Apply SSR orbit (and clock) to the matching broadcast ephemeris; only when IODs match."""
        eph = self.ephemerides.get(row["satellite"])
        epoch = (info.get("epoch") or {}).get("value")
        orb = sat.get("ssr_orbit")
        if not eph or epoch is None or not orb or orb.get("radial") is None:
            return None
        if row.get("iod") is not None and row["iod"] != eph["iod"]:
            sat["corrected_status"] = f"IOD mismatch (SSR {row['iod']} vs ephemeris {eph['iod']})"
            return None
        clock = sat.get("ssr_clock") or {}
        try:
            out = orbit.apply_ssr(eph, float(epoch), orb["radial"], orb.get("along") or 0.0, orb.get("cross") or 0.0, clock.get("c0"))
        except (ValueError, ZeroDivisionError):
            return None
        out.update(epoch_tow_s=float(epoch), iod=eph["iod"], at=at)
        sat["corrected"], sat["corrected_status"] = out, "corrected"
        self.corrected_count += 1
        return out

    def snapshot(self):
        t = time.monotonic()
        recent_bytes = sum(n for ts, n in self._rate if t - ts <= 10)
        cats = collections.Counter()
        for m in self.messages.values():
            cats[m["category"]] += m["count"]
        return {
            "status": self.status, "detail": self.detail, "live": not self.task.done(),
            "source": {k: self.source.get(k) for k in ("id", "name", "host", "port", "mountpoint", "version", "auto_reconnect")},
            "started_at": self.started_at, "connected_at": self.connected_at, "last_data_at": self.last_data_at,
            "bytes_received": self.bytes_received, "bytes_per_second": round(recent_bytes / 10, 1),
            "frames_valid": self.parser.valid, "crc_failures": self.parser.crc_failures, "discarded_bytes": self.parser.discarded,
            "frames_decoded": self.decoded, "frames_undecoded": self.undecoded, "reconnects": self.reconnects,
            "messages": sorted(self.messages.values(), key=lambda m: m["number"]), "categories": dict(cats),
            "station": self.station, "latest_epoch": self.latest_epoch, "ssr": self.ssr | {"corrected_positions": self.corrected_count, "ephemerides": len(self.ephemerides)},
            "satellites": sorted(self.satellites.values(), key=lambda s: s["satellite"]),
            "recent": list(self.recent), "log": list(self.log),
        }


class Manager:
    def __init__(self):
        self.sessions = {}

    def get(self, user_id):
        return self.sessions.get(user_id)

    async def start(self, user_id, source, username, password, on_ssr=None, on_end=None):
        await self.stop(user_id)
        self.sessions[user_id] = NtripSession(source, username, password, on_ssr, on_end)
        return self.sessions[user_id]

    async def stop(self, user_id):
        session = self.sessions.get(user_id)
        if session:
            await session.stop()
        return session

    async def shutdown(self):
        for s in list(self.sessions.values()):
            await s.stop()


manager = Manager()
