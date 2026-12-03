"""Iteration-3 helper: state dump, TEST_ dataset upload, sign-in ticket, cleanup by id.
Usage: python3 tests/iter3_helper.py state|upload|ticket|cleanup <ids...>"""
import os
import sys
import json
import requests
sys.path.insert(0, os.path.dirname(__file__))
from test_api import bapi, token_for, SAMPLES  # noqa

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api" if os.environ.get("REACT_APP_BACKEND_URL") else None
EMAIL = "navai.tester+clerk_test@example.com"


def h():
    return {"Authorization": "Bearer " + token_for(EMAIL)}


cmd = sys.argv[1]
if cmd == "state":
    hh = h()
    ds = requests.get(BASE + "/datasets", headers=hh).json()
    print("datasets", [(d["id"][:8], d["name"], d["meta"]["orbit_type"]) for d in ds])
    print("demo", requests.get(BASE + "/demo/status", headers=hh).json())
    print("ssr", json.dumps(requests.get(BASE + "/gnss/ssr/series", headers=hh).json())[:300])
    print("sources", [(s.get("id"), s.get("name"), s.get("mountpoint")) for s in requests.get(BASE + "/gnss/sources", headers=hh).json()])
elif cmd == "upload":
    hh = h()
    for fname, orbit in (("DATA_GEO_Train.csv", "GEO"), ("DATA_MEO_Train2.csv", "MEO")):
        raw = open(os.path.join(SAMPLES, fname), "rb").read()
        r = requests.post(BASE + "/datasets", headers=hh, files={"file": ("TEST_iter3_" + fname, raw)}, data={"orbit_type": orbit})
        print(r.status_code, r.json().get("id"), orbit)
elif cmd == "ticket":
    u = bapi("/users?email_address=" + requests.utils.quote(EMAIL), None, "GET")[0]
    print(bapi("/sign_in_tokens", {"user_id": u["id"], "expires_in_seconds": 3000})["token"])
elif cmd == "cleanup":
    hh = h()
    for i in sys.argv[2:]:
        print(i, requests.delete(f"{BASE}/datasets/{i}", headers=hh).status_code)
elif cmd == "src":
    hh = h()
    for i in sys.argv[2:]:
        print(i, requests.delete(f"{BASE}/gnss/sources/{i}", headers=hh).status_code)
elif cmd == "mksrc":
    hh = h()
    r = requests.post(BASE + "/gnss/sources", headers=hh, json={"name": "TEST_iter3_RTK2go", "host": "rtk2go.com", "port": 2101, "mountpoint": "AGROORSOLIC",
                                                              "version": 1, "credential_source": "stored", "username": "navai.project.test@gmail.com", "password": "none"})
    print(r.status_code, r.json().get("id"))
