"""RTCM framing/CRC/decoding tests: real RTK2go capture + a synthetic SSR 1060 fixture (test-only, never shown in the app).
Run: cd /app/backend && python3 -m pytest tests/test_rtcm.py -q -p no:xdist"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from gnss import rtcm  # noqa: E402
from gnss.sourcetable import parse  # noqa: E402

SAMPLE = os.path.join(os.path.dirname(__file__), "rtcm_sample.bin")


class Bits:
    def __init__(self):
        self.bits = []

    def put(self, value, width, signed=False):
        if signed and value < 0:
            value += 1 << width
        self.bits += [(value >> (width - 1 - i)) & 1 for i in range(width)]

    def bytes(self):
        bits = self.bits + [0] * (-len(self.bits) % 8)
        return bytes(int("".join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8))


def frame(payload: bytes):
    head = bytes([0xD3, (len(payload) >> 8) & 0x03, len(payload) & 0xFF]) + payload
    return head + rtcm.crc24q(head).to_bytes(3, "big")


def ssr_1060(sats, epoch=345600, iod=42):
    b = Bits()
    b.put(1060, 12); b.put(int(epoch), 20); b.put(2, 4); b.put(0, 1); b.put(0, 1); b.put(1, 4); b.put(256, 16); b.put(1, 4); b.put(len(sats), 6)
    for prn, radial_mm, c0_mm in sats:
        b.put(prn, 6); b.put(iod, 8)
        b.put(int(radial_mm / 0.1), 22, True); b.put(int(120.0 / 0.4), 20, True); b.put(int(-80.0 / 0.4), 20, True)
        b.put(0, 21, True); b.put(0, 19, True); b.put(0, 19, True)
        b.put(int(c0_mm / 0.1), 22, True); b.put(0, 21, True); b.put(0, 27, True)
    return frame(b.bytes())


def test_crc_and_framing_on_real_capture():
    data = open(SAMPLE, "rb").read()
    parser = rtcm.FrameParser()
    frames = parser.feed(data[:5000]) + parser.feed(data[5000:])
    assert parser.valid == len(frames) > 20
    assert all(rtcm.crc24q(f[:-3]) == int.from_bytes(f[-3:], "big") for f in frames)
    nums = {rtcm.message_number(f) for f in frames}
    assert {1005, 1077}.issubset(nums)


def test_corrupted_frame_counts_crc_failure():
    data = bytearray(open(SAMPLE, "rb").read()[:4000])
    good = rtcm.FrameParser(); good.feed(bytes(data))
    data[10] ^= 0xFF
    bad = rtcm.FrameParser(); bad.feed(bytes(data))
    assert bad.crc_failures >= 1 and bad.valid == good.valid - 1


def test_decode_station_and_msm():
    parser = rtcm.FrameParser()
    records = [rtcm.decode(f)[0] for f in parser.feed(open(SAMPLE, "rb").read())]
    station = next(r for r in records if r["number"] == 1005)
    assert station["decoded"] and abs(station["info"]["ecef_x_m"]) > 1e6
    msm = next(r for r in records if r["number"] == 1077)
    assert msm["decoded"] and msm["category"] == "observation" and msm["info"]["satellites"]
    assert not any(r["category"] == "ssr" for r in records)


def test_ssr_extraction_from_valid_1060():
    f = ssr_1060([(5, 123.4, -56.7), (12, -10.0, 3.2)])
    parser = rtcm.FrameParser()
    [parsed] = parser.feed(f)
    record, _ = rtcm.decode(parsed)
    assert record["decoded"] and record["category"] == "ssr"
    info = record["info"]
    assert info["kind"] == "combined" and info["system"] == "GPS"
    g05 = info["satellites"][0]
    assert g05["satellite"] == "G05" and abs(g05["radial"] - 123.4) < 0.11 and abs(g05["c0"] + 56.7) < 0.11
    assert abs(g05["along"] - 120.0) < 0.5 and info["satellites"][1]["satellite"] == "G12"


def test_sourcetable_classification():
    text = ("STR;SSRA00BKG0;BKG;RTCM 3.1;1057(60),1058(10),1059(10),1060(10);0;GPS;MISC;DEU;50.09;8.66;0;1;BNC;none;B;N;2000;BKG\n"
            "STR;BCEP00BKG0;Assisted-GNSS;RTCM 3.3;1019,1020,1042;0;GPS+GLO;IGS;DEU;50.09;8.66;0;1;BNC;none;B;N;18600;BKG\n"
            "STR;PUB;Town;RTCM 3.3;1005(10), 1077(1);2;GPS;SNIP;USA;47.7;-122.9;1;0;SNIP;none;N;N;3000;\nENDSOURCETABLE")
    streams, _, _ = parse(text)
    s = {x["mountpoint"]: x for x in streams}
    assert s["SSRA00BKG0"]["advertises_ssr"] and s["SSRA00BKG0"]["advertises_orbit_clock"] and not s["SSRA00BKG0"]["public"]
    assert s["BCEP00BKG0"]["advertises_ephemeris"] and not s["BCEP00BKG0"]["advertises_ssr"]
    assert s["PUB"]["public"] and s["PUB"]["advertises_observations"] and not s["PUB"]["advertises_ssr"]


def test_broadcast_orbits_match_observed_visibility():
    """Satellites tracked in the real MSM capture must be above the station horizon when computed from the captured 1019 ephemerides."""
    import numpy as np
    from gnss import orbit
    parser = rtcm.FrameParser()
    recs = [rtcm.decode(f)[0] for f in parser.feed(open(SAMPLE, "rb").read())]
    st = next(r for r in recs if r["number"] == 1005)["info"]
    station = np.array([st["ecef_x_m"], st["ecef_y_m"], st["ecef_z_m"]])
    msm = next(r for r in recs if r["number"] == 1077)
    t = msm["epoch"]["value"] / 1000
    up = station / np.linalg.norm(station)
    ephs = [r for r in recs if r["number"] == 1019]
    assert ephs
    for r in ephs:
        eph = orbit.ephemeris_from_fields("GPS", r["info"]["params"])
        pos = orbit.position(eph, t)
        assert 25_500e3 < np.linalg.norm(pos) < 27_500e3
        d = pos - station
        if r["info"]["satellite"] in msm["info"]["satellites"]:
            assert d @ up / np.linalg.norm(d) > 0


def test_ssr_application_geometry_and_iod():
    import numpy as np
    from gnss import orbit
    parser = rtcm.FrameParser()
    eph_rec = next(rtcm.decode(f)[0] for f in parser.feed(open(SAMPLE, "rb").read()) if rtcm.message_number(f) == 1019)
    eph = orbit.ephemeris_from_fields("GPS", eph_rec["info"]["params"])
    out = orbit.apply_ssr(eph, eph["toe"], 1000.0, 0.0, 0.0, 300.0)
    r = np.array(out["broadcast_ecef_m"])
    delta = np.array(out["delta_ecef_m"])
    assert abs(np.linalg.norm(delta) - 1.0) < 1e-6 and delta @ r / np.linalg.norm(r) < -0.99  # +radial delta moves the satellite inward
    assert abs((out["broadcast_clock_s"] - out["corrected_clock_s"]) * orbit.C - 0.3) < 1e-6
    [f] = rtcm.FrameParser().feed(ssr_1060([(5, 1.0, 1.0)]))
    assert rtcm.decode(f)[0]["info"]["satellites"][0]["iod"] == 42


def test_session_applies_ssr_to_matching_ephemeris():
    import asyncio
    from gnss.ntrip import NtripSession

    async def run():
        session = NtripSession({"host": "127.0.0.1", "port": 9, "mountpoint": "X", "version": 1, "auto_reconnect": False}, None, None)
        data = open(SAMPLE, "rb").read()
        session._ingest(data)
        eph = session.ephemerides["G09"]
        session._ingest(ssr_1060([(9, 500.0, 100.0), (2, 1.0, 1.0)], epoch=eph["toe"], iod=eph["iod"]))
        g09, g02 = session.satellites["G09"], session.satellites.get("G02", {})
        await session.stop()
        return g09, g02, session.snapshot()

    g09, g02, snap = asyncio.run(run())
    assert g09["corrected_status"] == "corrected" and abs(g09["corrected"]["correction_3d_m"] - (0.5**2 + 0.12**2 + 0.08**2) ** 0.5) < 1e-3
    assert "corrected" not in g02  # no broadcast ephemeris for G02 → no corrected position
    assert snap["ssr"]["corrected_positions"] == 1 and snap["ssr"]["orbit_available"]
