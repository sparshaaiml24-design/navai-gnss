"""NTRIP sourcetable retrieval and parsing (NTRIP 2.0 with 1.0 fallback)."""
import asyncio
import base64
import re

STR_FIELDS = ["type", "mountpoint", "identifier", "format", "format_details", "carrier", "nav_system", "network", "country",
              "latitude", "longitude", "nmea", "solution", "generator", "compression", "authentication", "fee", "bitrate", "misc"]
SSR_IDS = set(range(1057, 1069)) | set(range(1240, 1271))
EPH_IDS = {1019, 1020, 1041, 1042, 1043, 1044, 1045, 1046}
AUTH = {"N": "none (public)", "B": "Basic (credentials required)", "D": "Digest (credentials required)"}


def request_bytes(host, port, path, version, username=None, password=None):
    lines = [f"GET /{path} HTTP/1.{'1' if version == 2 else '0'}", "User-Agent: NTRIP NavAI/1.0"]
    if version == 2:
        lines += [f"Host: {host}:{port}", "Ntrip-Version: Ntrip/2.0", "Connection: close"]
    if username:
        lines.append("Authorization: Basic " + base64.b64encode(f"{username}:{password or ''}".encode()).decode())
    return ("\r\n".join(lines) + "\r\n\r\n").encode()


def classify(record):
    details = record["format_details"]
    ids = {int(m) for m in re.findall(r"(?<![\d_])(\d{4})(?:\(\d+\))?(?![\d_])", details)}
    igs_ssr = "4076" in details
    fmt = (record["format"] + " " + record["identifier"]).upper()
    record["message_ids"] = sorted(ids)
    record["advertises_ssr"] = bool(ids & SSR_IDS) or igs_ssr or "SSR" in fmt
    record["advertises_igs_ssr"] = igs_ssr or "IGS-SSR" in fmt
    record["advertises_orbit_clock"] = bool(ids & ({1057, 1058, 1059, 1060, 1063, 1064, 1066, 1240, 1241, 1243, 1258, 1259, 1261})) or bool(re.search(r"4076_0[0-9][123]", details))
    record["advertises_ephemeris"] = bool(ids & EPH_IDS)
    record["advertises_observations"] = any(1001 <= i <= 1012 or 1071 <= i <= 1137 for i in ids)
    record["is_rtcm3"] = "RTCM 3" in record["format"].upper()
    record["access"] = AUTH.get(record["authentication"], record["authentication"] or "unknown")
    record["public"] = record["authentication"] == "N"
    return record


def parse(text: str):
    streams, casters, networks = [], [], []
    for line in text.splitlines():
        parts = line.strip().split(";")
        if parts[0] == "STR" and len(parts) >= 18:
            rec = dict(zip(STR_FIELDS, parts + [""] * (19 - len(parts))))
            rec["misc"] = ";".join(parts[18:]) if len(parts) > 18 else ""
            for key in ("latitude", "longitude"):
                try:
                    rec[key] = float(rec[key])
                except ValueError:
                    rec[key] = None
            streams.append(classify(rec))
        elif parts[0] == "CAS":
            casters.append(parts[1:])
        elif parts[0] == "NET":
            networks.append(parts[1:])
    return streams, casters, networks


async def _read(host, port, payload, timeout=20, limit=4_000_000):
    reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout=10)
    writer.write(payload)
    await writer.drain()
    data = b""
    loop = asyncio.get_running_loop()
    end = loop.time() + timeout
    try:
        while len(data) < limit and loop.time() < end:
            try:
                chunk = await asyncio.wait_for(reader.read(65536), timeout=min(5, max(0.1, end - loop.time())))
            except asyncio.TimeoutError:
                if data:
                    break
                continue
            if not chunk:
                break
            data += chunk
            if b"ENDSOURCETABLE" in data:
                break
    finally:
        writer.close()
    return data


def _dechunk(body: bytes):
    out, i = bytearray(), 0
    while i < len(body):
        j = body.find(b"\r\n", i)
        if j < 0:
            break
        try:
            size = int(body[i:j].split(b";")[0], 16)
        except ValueError:
            return body
        if size == 0:
            break
        out += body[j + 2:j + 2 + size]
        i = j + 2 + size + 2
    return bytes(out)


async def fetch(host, port, username=None, password=None):
    attempts = []
    for version in (2, 1):
        for user in ([None, username] if username else [None]):
            try:
                raw = await _read(host, port, request_bytes(host, port, "", version, user, password))
            except Exception as exc:
                attempts.append({"version": f"{version}.0", "auth": bool(user), "result": f"{type(exc).__name__}: {exc}"[:160]})
                continue
            head, _, body = raw.partition(b"\r\n\r\n")
            status = head.split(b"\r\n", 1)[0].decode("latin1", "replace")
            if b"chunked" in head.lower():
                body = _dechunk(body)
            text = body.decode("latin1", "replace")
            streams, casters, networks = parse(text)
            attempts.append({"version": f"{version}.0", "auth": bool(user), "result": f"{status} · {len(streams)} streams"})
            if streams:
                return {"host": host, "port": port, "streams": streams, "casters": casters, "networks": networks,
                        "status_line": status, "protocol": f"NTRIP {version}.0", "attempts": attempts, "bytes": len(raw)}
    raise ConnectionError("Could not retrieve a sourcetable. Attempts: " + " | ".join(f"v{a['version']}{' +auth' if a['auth'] else ''}: {a['result']}" for a in attempts))
