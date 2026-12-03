"""Live NTRIP integration test through the NavAI API (needs internet).
Run: cd /app/backend && python3 tests/test_gnss_live.py"""
import os
import sys
import time

import requests

sys.path.insert(0, os.path.dirname(__file__))
from test_api import BASE, check, results, token_for  # noqa: E402

EMAIL = os.environ.get("RTK2GO_EMAIL", "navai.project.test@gmail.com")


def main():
    h = {"Authorization": "Bearer " + token_for("navai.tester+clerk_test@example.com")}
    caps = requests.get(BASE + "/ml/capabilities", headers=h).json()
    check("ML capabilities list RF/LSTM/PatchTST", [m["id"] for m in caps["models"]] == ["random_forest", "lstm", "patchtst"] and all(m["available"] for m in caps["models"]))
    st = requests.post(BASE + "/gnss/sourcetable", headers=h, json={"host": "products.igs-ip.net", "port": 2101}, timeout=60)
    ok = st.status_code == 200
    check("BKG IGS products sourcetable", ok and len(st.json()["streams"]) > 50, f"{len(st.json()['streams'])} streams" if ok else st.text[:120])
    if ok:
        ssr = [s for s in st.json()["streams"] if s["advertises_ssr"]]
        check("BKG sourcetable SSR streams identified", len(ssr) > 5 and all(not s["public"] for s in ssr[:5]), f"{len(ssr)} SSR streams")
    st2 = requests.post(BASE + "/gnss/sourcetable", headers=h, json={"host": "rtk2go.com", "port": 2101}, timeout=60)
    check("RTK2go sourcetable", st2.status_code == 200 and len(st2.json()["streams"]) > 100, st2.text[:100] if st2.status_code != 200 else st2.json()["protocol"])
    src = requests.post(BASE + "/gnss/sources", headers=h, json={"name": "RTK2go test", "host": "rtk2go.com", "port": 2101, "mountpoint": "AGROORSOLIC",
                                                                  "version": 1, "credential_source": "stored", "username": EMAIL, "password": "none"}).json()
    check("Source saved without exposing password", "password" not in src and "password_enc" not in src and src["has_password"])
    listed = requests.get(BASE + "/gnss/sources", headers=h).text
    check("Password never in list response", "none" not in listed.replace('"credential_source":"none"', ""))
    snap = requests.post(BASE + "/gnss/connect", headers=h, json={"source_id": src["id"]}).json()
    check("Connect starts in connecting state", snap["status"] == "connecting")
    for _ in range(25):
        time.sleep(1)
        snap = requests.get(BASE + "/gnss/status", headers=h).json()
        if snap["frames_decoded"] > 10:
            break
    check("Live bytes received", snap["bytes_received"] > 0, f"{snap['bytes_received']} B, status {snap['status']}")
    check("Valid RTCM frames with CRC", snap["frames_valid"] > 0, f"valid={snap['frames_valid']} crc_fail={snap['crc_failures']}")
    check("Messages decoded", snap["frames_decoded"] > 0 and snap["status"] == "decoding", ", ".join(m["identity"] for m in snap["messages"]))
    check("No SSR claimed from observation stream", not snap["ssr"]["orbit_available"] and not snap["ssr"]["clock_available"])
    dis = requests.post(BASE + "/gnss/disconnect", headers=h).json()
    check("Disconnect", dis["status"] == "disconnected")
    bkg = requests.post(BASE + "/gnss/sources", headers=h, json={"name": "BKG no creds", "host": "products.igs-ip.net", "port": 2101, "mountpoint": "SSRA00BKG0", "version": 2}).json()
    requests.post(BASE + "/gnss/connect", headers=h, json={"source_id": bkg["id"]})
    for _ in range(15):
        time.sleep(1)
        snap = requests.get(BASE + "/gnss/status", headers=h).json()
        if snap["status"] == "error":
            break
    check("BKG without credentials reports error, not connected", snap["status"] == "error" and snap["bytes_received"] == 0, snap["detail"])
    requests.post(BASE + "/gnss/disconnect", headers=h)
    for s in (src, bkg):
        requests.delete(f"{BASE}/gnss/sources/{s['id']}", headers=h)
    failed = [n for n, ok in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} passed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
