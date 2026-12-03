"""NavAI edge-case regression tests (pytest). Complements tests/test_api.py.
Run: cd /app/backend && pytest tests/test_navai_edge_cases.py -v"""
import os
import urllib.parse

import pytest
import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")
BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
SAMPLES = "/app/sample_data"
CLERK = "https://api.clerk.com/v1"
SKH = {"Authorization": "Bearer " + os.environ["CLERK_SECRET_KEY"]}
EMAIL = "navai.tester+clerk_test@example.com"


def _token():
    users = requests.get(f"{CLERK}/users?email_address=" + urllib.parse.quote(EMAIL), headers=SKH).json()
    if not users:
        pytest.skip("Clerk test user missing")
    s = requests.post(f"{CLERK}/sessions", headers=SKH, json={"user_id": users[0]["id"]}).json()
    return requests.post(f"{CLERK}/sessions/{s['id']}/tokens", headers=SKH, json={"expires_in_seconds": 1800}).json()["jwt"]


@pytest.fixture(scope="module")
def h():
    return {"Authorization": "Bearer " + _token()}


@pytest.fixture(scope="module")
def created(h):
    ids = []
    yield ids
    for i in ids:
        requests.delete(f"{BASE}/datasets/{i}", headers=h)


def _upload(h, created, fname, orbit):
    with open(os.path.join(SAMPLES, fname), "rb") as f:
        r = requests.post(f"{BASE}/datasets", headers=h, files={"file": (fname, f.read())}, data={"orbit_type": orbit})
    assert r.status_code == 201, r.text[:200]
    created.append(r.json()["id"])
    return r.json()


# Inspect endpoint
def test_inspect_compatible(h):
    with open(f"{SAMPLES}/DATA_GEO_Train.csv", "rb") as f:
        r = requests.post(f"{BASE}/datasets/inspect", headers=h, files={"file": ("DATA_GEO_Train.csv", f.read())})
    d = r.json()
    assert r.status_code == 200 and d["compatible"] is True
    assert set(d["mapping"]) >= {"date", "clock", "x", "y", "z"}


def test_inspect_incompatible(h):
    r = requests.post(f"{BASE}/datasets/inspect", headers=h, files={"file": ("bad.csv", b"foo,bar\n1,2\n")})
    assert r.status_code == 200 and r.json()["compatible"] is False and r.json()["problems"]


def test_non_csv_rejected(h):
    r = requests.post(f"{BASE}/datasets", headers=h, files={"file": ("a.txt", b"x")}, data={"orbit_type": "GEO"})
    assert r.status_code == 422 and ".csv" in r.json()["detail"]


def test_bad_orbit_type(h):
    with open(f"{SAMPLES}/DATA_GEO_Train.csv", "rb") as f:
        r = requests.post(f"{BASE}/datasets", headers=h, files={"file": ("g.csv", f.read())}, data={"orbit_type": "LEO"})
    assert r.status_code == 422


def test_empty_csv(h):
    r = requests.post(f"{BASE}/datasets", headers=h, files={"file": ("e.csv", b"")}, data={"orbit_type": "GEO"})
    assert r.status_code == 422 and "empty" in r.json()["detail"].lower()


def test_incompatible_not_saved(h):
    before = len(requests.get(f"{BASE}/datasets", headers=h).json())
    requests.post(f"{BASE}/datasets", headers=h, files={"file": ("TEST_bad.csv", b"foo,bar\n1,2\n")}, data={"orbit_type": "GEO"})
    assert len(requests.get(f"{BASE}/datasets", headers=h).json()) == before


# Preprocessing summary counts from the brief
def test_geo_summary_counts(h, created):
    m = _upload(h, created, "DATA_GEO_Train.csv", "GEO")["meta"]
    assert (m["total_rows"], m["valid_rows"], m["exact_duplicates"] + m["conflicting_duplicates"], m["reinterpreted_timestamps"]) == (142, 136, 6, 9)


def test_meo_counts(h, created):
    assert _upload(h, created, "DATA_MEO_Train2.csv", "MEO")["meta"]["valid_rows"] == 143
    m = _upload(h, created, "DATA_MEO_Train.csv", "MEO")["meta"]
    assert m["valid_rows"] == 46 and m["exact_duplicates"] + m["conflicting_duplicates"] == 44


# Validation of training / forecast bounds
def test_lag_bounds(h, created):
    r = requests.post(f"{BASE}/models/train", headers=h, json={"dataset_id": created[0], "parameter": "clock", "lags": 25})
    assert r.status_code == 422
    r = requests.post(f"{BASE}/models/train", headers=h, json={"dataset_id": created[0], "parameter": "clock", "lags": 1})
    assert r.status_code == 422


def test_insufficient_small_meo(h, created):
    r = requests.post(f"{BASE}/models/train", headers=h, json={"dataset_id": created[2], "parameter": "clock", "lags": 24})
    assert r.status_code == 422 and "Insufficient" in r.json()["detail"]


def test_train_forecast_bounds_and_cascade_delete(h, created):
    r = requests.post(f"{BASE}/models/train", headers=h, json={"dataset_id": created[0], "parameter": "clock", "lags": 6})
    assert r.status_code == 201
    mid = r.json()["id"]
    assert r.json()["split"]["train"]["observations"] > 0
    assert requests.post(f"{BASE}/models/{mid}/forecast", headers=h, json={"horizon": 49}).status_code == 422
    assert requests.post(f"{BASE}/models/{mid}/forecast", headers=h, json={"horizon": 0}).status_code == 422
    f = requests.post(f"{BASE}/models/{mid}/forecast", headers=h, json={"horizon": 48})
    assert f.status_code == 201 and len(f.json()["rows"]) == 48
    d = requests.delete(f"{BASE}/datasets/{created[0]}", headers=h)
    assert d.status_code == 200 and d.json()["models_removed"] == 1
    assert requests.get(f"{BASE}/models/{mid}", headers=h).status_code == 404
    assert requests.get(f"{BASE}/predictions?model_id={mid}", headers=h).json() == []


def test_404s(h):
    assert requests.get(f"{BASE}/datasets/nope", headers=h).status_code == 404
    assert requests.get(f"{BASE}/models/nope", headers=h).status_code == 404
    assert requests.get(f"{BASE}/reports/predictions/nope.csv", headers=h).status_code == 404
    assert requests.get(f"{BASE}/analysis/nope/clock", headers=h).status_code == 404


def test_invalid_token():
    assert requests.get(f"{BASE}/datasets", headers={"Authorization": "Bearer garbage"}).status_code == 401
