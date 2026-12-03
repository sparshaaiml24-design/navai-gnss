"""RTCM 3.x framing (preamble 0xD3, 10-bit length, CRC-24Q) and decoding via pyrtcm."""
from datetime import datetime, timezone

from pyrtcm import RTCM_DATA_FIELDS, RTCM_MSGIDS, RTCM_PAYLOADS_GET, RTCM_PAYLOADS_GET_IGS, RTCM_PAYLOADS_GET_MSM, RTCMReader

PREAMBLE = 0xD3
_CRC_TABLE = []
for i in range(256):
    crc = i << 16
    for _ in range(8):
        crc <<= 1
        if crc & 0x1000000:
            crc ^= 0x1864CFB
    _CRC_TABLE.append(crc & 0xFFFFFF)


def crc24q(data: bytes) -> int:
    crc = 0
    for b in data:
        crc = ((crc << 8) & 0xFFFFFF) ^ _CRC_TABLE[(crc >> 16) ^ b]
    return crc


class FrameParser:
    """Incremental frame extractor. Counts valid frames, CRC failures and discarded bytes."""

    def __init__(self):
        self.buf = bytearray()
        self.valid = 0
        self.crc_failures = 0
        self.discarded = 0

    def feed(self, data: bytes):
        self.buf.extend(data)
        frames = []
        while True:
            start = self.buf.find(bytes([PREAMBLE]))
            if start < 0:
                self.discarded += len(self.buf)
                self.buf.clear()
                break
            if start:
                self.discarded += start
                del self.buf[:start]
            if len(self.buf) < 3:
                break
            if self.buf[1] & 0xFC:  # 6 reserved bits must be zero
                self.discarded += 1
                del self.buf[:1]
                continue
            length = ((self.buf[1] & 0x03) << 8) | self.buf[2]
            total = 3 + length + 3
            if len(self.buf) < total:
                break
            frame = bytes(self.buf[:total])
            if crc24q(frame[:-3]) == int.from_bytes(frame[-3:], "big"):
                self.valid += 1
                frames.append(frame)
                del self.buf[:total]
            else:
                self.crc_failures += 1
                self.discarded += 1
                del self.buf[:1]
        return frames


def message_number(frame: bytes) -> int:
    return (frame[3] << 4) | (frame[4] >> 4)


SSR_ORBIT = {1057: "GPS", 1063: "GLONASS", 1240: "Galileo", 1246: "QZSS", 1252: "SBAS", 1258: "BeiDou"}
SSR_CLOCK = {1058: "GPS", 1064: "GLONASS", 1241: "Galileo", 1247: "QZSS", 1253: "SBAS", 1259: "BeiDou"}
SSR_COMBINED = {1060: "GPS", 1066: "GLONASS", 1243: "Galileo", 1249: "QZSS", 1255: "SBAS", 1261: "BeiDou"}
SSR_OTHER = set(range(1057, 1069)) | set(range(1240, 1264)) | {1264, 1265, 1266, 1267, 1268, 1269, 1270}
IGS_SYSTEMS = {2: "GPS", 4: "GLONASS", 6: "Galileo", 8: "QZSS", 10: "BeiDou", 12: "SBAS"}
EPHEMERIS = {1019: ("GPS", "DF009", "G"), 1020: ("GLONASS", "DF038", "R"), 1041: ("NavIC", "DF516", "I"), 1042: ("BeiDou", "DF488", "C"),
             1044: ("QZSS", "DF429", "J"), 1045: ("Galileo", "DF252", "E"), 1046: ("Galileo", "DF252", "E")}
SAT_ID_FIELDS = {"DF068": "G", "DF384": "R", "DF252": "E", "DF249": "J", "DF250": "S", "DF488": "C", "IDF011": None}
PREFIX = {"GPS": "G", "GLONASS": "R", "Galileo": "E", "QZSS": "J", "SBAS": "S", "BeiDou": "C", "NavIC": "I"}
MSM_SYSTEMS = {107: "GPS", 108: "GLONASS", 109: "Galileo", 110: "SBAS", 111: "QZSS", 112: "BeiDou", 113: "NavIC"}


def category(num: int, identity: str = "") -> str:
    if identity.startswith("4076"):
        return "ssr"
    if num in SSR_OTHER:
        return "ssr"
    if num in EPHEMERIS:
        return "ephemeris"
    if 1001 <= num <= 1004 or 1009 <= num <= 1012 or 1071 <= num <= 1137:
        return "observation"
    if num in (1005, 1006, 1007, 1008, 1033):
        return "station"
    if num == 1230:
        return "glonass_bias"
    if num in (1013, 1029):
        return "text_system"
    return "other"


def is_supported(identity: str) -> bool:
    return identity in RTCM_MSGIDS or identity in RTCM_PAYLOADS_GET or identity in RTCM_PAYLOADS_GET_IGS or identity in RTCM_PAYLOADS_GET_MSM


def payload_definition(identity: str):
    if identity.startswith("4076"):
        return RTCM_PAYLOADS_GET_IGS.get(identity)
    return RTCM_PAYLOADS_GET.get(identity) or RTCM_PAYLOADS_GET_MSM.get(identity)


def _group(defn):
    for key, value in (defn or {}).items():
        if isinstance(value, tuple) and len(value) == 2 and isinstance(value[1], dict):
            return value[1]
    return None


def _epoch(msg, defn):
    for field, desc in (defn or {}).items():
        if isinstance(desc, str) and "Epoch Time" in desc and hasattr(msg, field):
            return {"field": field, "description": desc, "value": getattr(msg, field)}
    return None


def _ssr_system(num, identity, msg):
    if identity.startswith("4076"):
        sub = int(identity.split("_")[1])
        return IGS_SYSTEMS.get(sub // 10), sub % 10
    for table in (SSR_ORBIT, SSR_CLOCK, SSR_COMBINED):
        if num in table:
            return table[num], None
    return None, None


def extract_ssr(num, identity, msg):
    """Per-satellite orbit/clock corrections from decoded SSR messages, using pyrtcm field definitions."""
    defn = payload_definition(identity)
    group = _group(defn)
    system, igs_sub = _ssr_system(num, identity, msg)
    kind = None
    if identity.startswith("4076"):
        kind = {1: "orbit", 2: "clock", 3: "combined"}.get(igs_sub)
    elif num in SSR_ORBIT:
        kind = "orbit"
    elif num in SSR_CLOCK:
        kind = "clock"
    elif num in SSR_COMBINED:
        kind = "combined"
    if not kind or not group or not system:
        return None
    by_desc = {}
    for field, desc in group.items():
        by_desc.setdefault(desc, field)

    def pick(*names):
        for n in names:
            if n in by_desc:
                return by_desc[n]
        return None

    fields = {"radial": pick("Delta Radial", "Delta Orbit Radial"), "along": pick("Delta Along-Track", "Delta Orbit Along-Track"),
              "cross": pick("Delta Cross-Track", "Delta Orbit Cross-Track"), "c0": pick("Delta Clock C0"),
              "c1": pick("Delta Clock C1"), "c2": pick("Delta Clock C2")}
    sat_field = next((f for f in group if f in SAT_ID_FIELDS), None)
    iod_field = next((f for f, d in group.items() if isinstance(d, str) and "IOD" in d.upper()), None)
    epoch = _epoch(msg, defn)
    sats = []
    i = 1
    while sat_field and hasattr(msg, f"{sat_field}_{i:02d}"):
        row = {"satellite": f"{PREFIX[system]}{int(getattr(msg, f'{sat_field}_{i:02d}')):02d}"}
        if iod_field and hasattr(msg, f"{iod_field}_{i:02d}"):
            row["iod"] = int(getattr(msg, f"{iod_field}_{i:02d}"))
        for key, field in fields.items():
            if field and hasattr(msg, f"{field}_{i:02d}"):
                row[key] = float(getattr(msg, f"{field}_{i:02d}"))
        sats.append(row)
        i += 1
    return {"kind": kind, "system": system, "epoch": epoch, "satellites": sats,
            "units": {"radial": "mm", "along": "mm", "cross": "mm", "c0": "mm", "c1": "mm/s", "c2": "mm/s²"}}


def decode(frame: bytes):
    """Return a structured record for a CRC-valid frame. `decoded` is False when pyrtcm cannot parse it."""
    num = message_number(frame)
    now = datetime.now(timezone.utc).isoformat()
    record = {"number": num, "identity": str(num), "category": category(num), "length": len(frame) - 6, "received_at": now,
              "decoded": False, "supported": False}
    try:
        msg = RTCMReader.parse(frame)
    except Exception as exc:
        record["error"] = f"{type(exc).__name__}: {exc}"[:200]
        return record, None
    identity = getattr(msg, "identity", str(num))
    record.update(identity=identity, category=category(num, identity), supported=is_supported(identity))
    defn = payload_definition(identity)
    record["decoded"] = bool(defn) and record["supported"]
    if not record["decoded"]:
        return record, None
    epoch = _epoch(msg, defn)
    if epoch:
        record["epoch"] = epoch
    info = {}
    if num in (1005, 1006):
        info = {"station_id": getattr(msg, "DF003", None), "ecef_x_m": getattr(msg, "DF025", None),
                "ecef_y_m": getattr(msg, "DF026", None), "ecef_z_m": getattr(msg, "DF027", None)}
    elif num in EPHEMERIS:
        system, field, prefix = EPHEMERIS[num]
        if hasattr(msg, field):
            info = {"system": system, "satellite": f"{prefix}{int(getattr(msg, field)):02d}",
                    "params": {k: getattr(msg, k) for k in (defn or {}) if isinstance(k, str) and hasattr(msg, k)}}
    elif num // 10 in MSM_SYSTEMS and 1071 <= num <= 1137:
        system = MSM_SYSTEMS[num // 10]
        sats = []
        try:
            from pyrtcm import parse_msm
            parsed = parse_msm(msg)
            if parsed:
                sats = sorted({f"{PREFIX[system]}{int(s['PRN']):02d}" for s in parsed[1] if str(s.get("PRN", "")).isdigit()})
                record["epoch"] = {"field": "DF004" if system == "GPS" else "epoch", "description": f"{system} MSM epoch (ms of week/day)", "value": parsed[0].get("epoch")}
        except Exception:
            sats = []
        info = {"system": system, "msm": num % 10, "satellites": sats, "station_id": getattr(msg, "DF003", None)}
    elif record["category"] == "ssr":
        ssr = extract_ssr(num, identity, msg)
        if ssr:
            info = ssr
    record["info"] = info
    return record, msg


def describe_fields(identity: str):
    defn = payload_definition(identity) or {}
    return {k: v for k, v in defn.items() if isinstance(v, str)}


def data_field_unit(field):
    return RTCM_DATA_FIELDS.get(field)
