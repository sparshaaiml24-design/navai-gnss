"""End-to-end API test against the running backend using the real sample CSVs.
Run: cd /app/backend && python3 tests/test_api.py"""
import json
import os
import sys
import urllib.parse
import urllib.request

import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
BASE = os.environ.get("NAVAI_TEST_URL", "http://localhost:8001") + "/api"
SAMPLES = os.path.join(os.path.dirname(__file__), "..", "..", "sample_data")
SK = os.environ["CLERK_SECRET_KEY"]
results = []


def bapi(path, body, method="POST"):
    req = urllib.request.Request("https://api.clerk.com/v1" + path, data=json.dumps(body).encode() if body is not None else None, method=method,
                                 headers={"Authorization": "Bearer " + SK, "Content-Type": "application/json", "User-Agent": "navai-test"})
    return json.load(urllib.request.urlopen(req))


def token_for(email):
    found = bapi("/users?email_address=" + urllib.parse.quote(email), None, "GET")  # '+' must be URL-encoded
    user = found[0] if found else bapi("/users", {"email_address": [email], "password": "NavAI-test-12345!", "skip_password_checks": True})
    session = bapi("/sessions", {"user_id": user["id"]})
    return bapi(f"/sessions/{session['id']}/tokens", {"expires_in_seconds": 1800})["jwt"]


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (f" — {detail}" if detail else ""))


def main():
    h = {"Authorization": "Bearer " + token_for("navai.tester+clerk_test@example.com")}
    check("Backend health", requests.get(BASE + "/health").json()["status"] == "online")
    check("Auth required (401 without token)", requests.get(BASE + "/datasets").status_code == 401)
    bad = requests.post(BASE + "/datasets", headers=h, files={"file": ("bad.csv", b"foo,bar\n1,2\n")}, data={"orbit_type": "GEO"})
    check("Incompatible CSV rejected with message", bad.status_code == 422 and "Incompatible" in bad.json()["detail"], bad.json().get("detail", "")[:80])
    ids = {}
    for fname, orbit in (("DATA_GEO_Train.csv", "GEO"), ("DATA_MEO_Train.csv", "MEO"), ("DATA_MEO_Train2.csv", "MEO")):
        with open(os.path.join(SAMPLES, fname), "rb") as f:
            raw = f.read()
        r = requests.post(BASE + "/datasets", headers=h, files={"file": (fname, raw)}, data={"orbit_type": orbit})
        ok = r.status_code == 201
        check(f"Upload {fname} ({orbit})", ok, r.text[:120] if not ok else f"{r.json()['meta']['valid_rows']} valid rows")
        if not ok:
            continue
        ds = r.json()
        ids[fname] = ds["id"]
        orig = requests.get(f"{BASE}/datasets/{ds['id']}/original", headers=h).content
        check(f"Original file preserved {fname}", orig == raw)
        check(f"3D error computed {fname}", "orbit" in ds["meta"]["parameters"])
        clock = requests.get(f"{BASE}/analysis/{ds['id']}/clock", headers=h).json()
        s = clock["statistics"]["clock"]
        check(f"Clock stats {fname}", s["count"] == ds["meta"]["valid_rows"] and s["min"] <= s["mean"] <= s["max"], f"mean={s['mean']:.4f} {clock['units']['clock']}")
        eph = requests.get(f"{BASE}/analysis/{ds['id']}/ephemeris", headers=h).json()
        row = next(r for r in eph["rows"] if r["x"] is not None)
        check(f"3D formula {fname}", abs(row["orbit"] - (row["x"] ** 2 + row["y"] ** 2 + row["z"] ** 2) ** 0.5) < 1e-9)
    geo = ids.get("DATA_GEO_Train.csv")
    for param in ("clock", "x", "y", "z", "orbit"):
        r = requests.post(BASE + "/models/train", headers=h, json={"dataset_id": geo, "parameter": param, "lags": 6})
        ok = r.status_code == 201
        if ok:
            m = r.json()
            ev = m["evaluation"]
            import numpy as np
            a, p, b = (np.array([e[k] for e in ev]) for k in ("actual", "predicted", "baseline"))
            mae, rmse = float(np.mean(np.abs(a - p))), float(np.sqrt(np.mean((a - p) ** 2)))
            r2 = 1 - float(np.sum((a - p) ** 2) / np.sum((a - a.mean()) ** 2))
            check(f"Train RF GEO {param} + metrics recomputed", abs(mae - m["metrics"]["model"]["mae"]) < 1e-9 and abs(rmse - m["metrics"]["model"]["rmse"]) < 1e-9 and abs(r2 - m["metrics"]["model"]["r2"]) < 1e-9,
                  f"RF RMSE {rmse:.4f} vs baseline {m['metrics']['baseline']['rmse']:.4f} → {'better' if m['rf_better_than_baseline'] else 'WORSE'}")
            check(f"Baseline = persistence GEO {param}", abs(float(np.sqrt(np.mean((a - b) ** 2))) - m["metrics"]["baseline"]["rmse"]) < 1e-9)
            check(f"Chronological split GEO {param}", m["split"]["train"]["end"] < m["split"]["validation"]["start"] <= m["split"]["validation"]["end"] < m["split"]["test"]["start"])
            f = requests.post(f"{BASE}/models/{m['id']}/forecast", headers=h, json={"horizon": 6})
            check(f"Forecast from saved joblib GEO {param}", f.status_code == 201 and len(f.json()["rows"]) == 6 and f.json()["rows"][0]["date"] > m["history"][-1]["date"])
        else:
            check(f"Train RF GEO {param}", False, r.text[:200])
    for mt, lags in (("lstm", 12), ("patchtst", 16)):
        r = requests.post(BASE + "/models/train", headers=h, json={"dataset_id": geo, "parameter": "clock", "model": mt, "lags": lags}, timeout=180)
        ok = r.status_code == 201
        check(f"Train {mt} GEO clock", ok and r.json()["model_type"] == mt and r.json()["hyperparameters"]["epochs_run"] > 0,
              (f"RMSE {r.json()['metrics']['model']['rmse']:.4f} vs baseline {r.json()['metrics']['baseline']['rmse']:.4f}, epochs {r.json()['hyperparameters']['epochs_run']}" if ok else r.text[:200]))
        if ok:
            f = requests.post(f"{BASE}/models/{r.json()['id']}/forecast", headers=h, json={"horizon": 4})
            check(f"Forecast from saved {mt}", f.status_code == 201 and len(f.json()["rows"]) == 4)
            listed = requests.get(f"{BASE}/models?dataset_id={geo}", headers=h).json()
            check(f"{mt} model visible to Evaluation", any(m["id"] == r.json()["id"] for m in listed))
    short = requests.post(BASE + "/models/train", headers=h, json={"dataset_id": geo, "parameter": "clock", "model": "patchtst", "lags": 4})
    check("PatchTST rejects lags < 8 with explanation", short.status_code == 422 and "PatchTST" in short.json()["detail"])
    pdf = requests.get(BASE + "/reports/consolidated.pdf", headers=h)
    check("Consolidated PDF", pdf.status_code == 200 and pdf.content[:4] == b"%PDF")
    blocks = {mt: requests.post(BASE + "/models/train", headers=h, json={"dataset_id": geo, "parameter": "x", "model": mt, "lags": lg}, timeout=180).json().get("test_block_id")
              for mt, lg in (("random_forest", 6), ("lstm", 12), ("patchtst", 16))}
    check("Fair comparison: identical test block for all models/lags", len(set(blocks.values())) == 1 and None not in blocks.values(), str(set(blocks.values())))
    demo = requests.get(BASE + "/demo/status", headers=h).json()
    check("Demo status reflects real state", demo["fair_comparison_ready"] and demo["geo"] >= 1 and demo["meo"] >= 1)
    import jwt as _jwt
    from pymongo import MongoClient
    uid = _jwt.decode(h["Authorization"][7:], options={"verify_signature": False})["sub"]
    coll = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]["gnss_ssr"]
    coll.insert_one({"user_id": uid, "received_at": "2026-01-01T00:00:00+00:00", "identity": "1060", "kind": "combined", "system": "GPS", "mountpoint": "TEST_FIXTURE",
                     "satellites": [{"satellite": "G05", "radial": 300.0, "along": 400.0, "cross": 0.0, "c0": -1200.0}], "units": {}})
    series = requests.get(BASE + "/gnss/ssr/series", headers=h).json()
    g05 = next((s for s in series["satellites"] if s["satellite"] == "G05"), None)
    check("SSR series mm→m and 3D magnitude", g05 and abs(g05["points"][0]["orbit_3d_m"] - 0.5) < 1e-9 and abs(g05["points"][0]["clock_c0_m"] + 1.2) < 1e-9)
    coll.delete_many({"user_id": uid, "mountpoint": "TEST_FIXTURE"})
    any_model = requests.get(f"{BASE}/models?dataset_id={geo}", headers=h).json()[0]
    fc = requests.post(f"{BASE}/models/{any_model['id']}/forecast", headers=h, json={"horizon": 4}).json()
    r1, r4 = fc["rows"][0], fc["rows"][3]
    check("Forecast error bands from test residuals widen with horizon", fc["uncertainty"]["residuals_n"] == any_model["split"]["test"]["observations"]
          and r1["lower95"] <= r1["lower80"] <= r1["predicted"] <= r1["upper80"] <= r1["upper95"] and (r4["upper95"] - r4["lower95"]) > (r1["upper95"] - r1["lower95"]))
    ho = requests.get(f"{BASE}/reports/demo-handout.pdf", headers=h)
    check("Demo handout is a one-page PDF", ho.status_code == 200 and ho.content[:4] == b"%PDF" and b"/Count 1" in ho.content)
    meo = ids.get("DATA_MEO_Train2.csv")
    cmp_ = requests.get(f"{BASE}/compare?geo={geo}&meo={meo}", headers=h)
    check("GEO vs MEO comparison", cmp_.status_code == 200 and "clock" in cmp_.json()["common_parameters"])
    r = requests.post(BASE + "/models/train", headers=h, json={"dataset_id": meo, "parameter": "clock", "lags": 6})
    check("Train RF MEO clock", r.status_code == 201)
    if r.status_code == 201:
        mid = r.json()["id"]
        check("Evaluation CSV", requests.get(f"{BASE}/reports/models/{mid}/evaluation.csv", headers=h).text.startswith("timestamp_utc"))
    small = requests.post(BASE + "/models/train", headers=h, json={"dataset_id": ids.get("DATA_MEO_Train.csv"), "parameter": "clock", "lags": 24})
    check("Insufficient data explained", small.status_code == 422 and "Insufficient" in small.json()["detail"])
    for path in (f"/reports/{geo}/summary.csv", f"/reports/{geo}/clock.csv", f"/reports/{geo}/ephemeris.csv", "/reports/metrics.csv"):
        r = requests.get(BASE + path, headers=h)
        check(f"Download {path.split('/')[-1]}", r.status_code == 200 and len(r.content) > 50)
    preds = requests.get(BASE + "/predictions", headers=h).json()
    check("Prediction CSV", requests.get(f"{BASE}/reports/predictions/{preds[0]['id']}.csv", headers=h).text.startswith("# MODEL-GENERATED"))
    pdf = requests.get(f"{BASE}/reports/{geo}/report.pdf", headers=h)
    check("PDF report", pdf.status_code == 200 and pdf.content[:4] == b"%PDF", f"{len(pdf.content)//1024} KB")
    ov = requests.get(BASE + "/overview", headers=h).json()
    check("Overview reflects data", ov["total_datasets"] >= 3 and ov["model_count"] >= 6)
    other = {"Authorization": "Bearer " + token_for("navai.other+clerk_test@example.com")}
    check("User isolation", requests.get(f"{BASE}/datasets/{geo}", headers=other).status_code == 404)
    for i in ids.values():
        requests.delete(f"{BASE}/datasets/{i}", headers=h)
    check("Delete datasets", all(requests.get(f"{BASE}/datasets/{i}", headers=h).status_code == 404 for i in ids.values()))
    failed = [n for n, ok in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} passed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
