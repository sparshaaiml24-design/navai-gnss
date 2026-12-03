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


def ssr_1060(sats):
    b = Bits()
    b.put(1060, 12); b.put(345600, 20); b.put(2, 4); b.put(0, 1); b.put(0, 1); b.put(1, 4); b.put(256, 16); b.put(1, 4); b.put(len(sats), 6)
    for prn, radial_mm, c0_mm in sats:
        b.put(prn, 6); b.put(42, 8)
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
