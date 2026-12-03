import asyncio
import logging
import os
import uuid
from contextlib import suppress
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Optional

from bson import Binary
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse, Response
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING, IndexModel
from starlette.concurrency import run_in_threadpool
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

try:  # launched as `backend.server` (the default)
    from backend.clerk_auth import clerk_router, require_user
except ModuleNotFoundError:  # launched from inside backend/ as `server`
    from clerk_auth import clerk_router, require_user

import sys
sys.path.insert(0, str(ROOT_DIR))
from navai import ml, reports  # noqa: E402
from navai.analysis import analyze  # noqa: E402
from navai.preprocessing import LABELS, DataError, inspect, preprocess  # noqa: E402
from navai.analysis import frame_of, stats  # noqa: E402
from gnss import sourcetable as st  # noqa: E402
from gnss.ntrip import manager as ntrip_manager  # noqa: E402
from cryptography.fernet import Fernet, InvalidToken  # noqa: E402

client = AsyncIOMotorClient(os.environ['MONGO_URL'])
db = client[os.environ['DB_NAME']]
MAX_BYTES = 8 * 1024 * 1024

INDEXES: dict[str, list[IndexModel]] = {
    "datasets": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("user_id", ASCENDING), ("uploaded_at", DESCENDING)], name="user_uploaded")],
    "dataset_rows": [IndexModel([("dataset_id", ASCENDING)], name="dataset_id", unique=True)],
    "dataset_files": [IndexModel([("dataset_id", ASCENDING)], name="dataset_id", unique=True)],
    "models": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("user_id", ASCENDING), ("dataset_id", ASCENDING), ("trained_at", DESCENDING)], name="user_dataset")],
    "model_artifacts": [IndexModel([("model_id", ASCENDING)], name="model_id", unique=True)],
    "gnss_sources": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("user_id", ASCENDING)], name="user")],
    "gnss_ssr": [IndexModel([("user_id", ASCENDING), ("received_at", DESCENDING)], name="user_received")],
    "gnss_sessions": [IndexModel([("user_id", ASCENDING), ("started_at", DESCENDING)], name="user_started")],
    "predictions": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("user_id", ASCENDING), ("generated_at", DESCENDING)], name="user_generated")],
}


async def ensure_indexes() -> None:
    await db.models.update_many({"metrics.random_forest": {"$exists": True}},
                                {"$rename": {"metrics.random_forest": "metrics.model", "metrics.validation_random_forest": "metrics.validation_model"},
                                 "$set": {"model_type": "random_forest"}})
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logging.getLogger(__name__).error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


app = FastAPI(title="NavAI – Satellite Intelligence API")
api = APIRouter(prefix="/api")
NO_ID = {"_id": 0}
LIGHT_MODEL = {"_id": 0, "history": 0, "evaluation": 0, "validation_search": 0, "loss_curve": 0}


@app.exception_handler(DataError)
async def data_error(_, exc: DataError):
    return JSONResponse(status_code=422, content={"detail": str(exc)})


def now():
    return datetime.now(timezone.utc).isoformat()


async def get_dataset(dataset_id: str, user_id: str, with_rows=False):
    ds = await db.datasets.find_one({"id": dataset_id, "user_id": user_id}, NO_ID)
    if not ds:
        raise HTTPException(404, "Dataset not found.")
    if with_rows:
        ds["rows"] = (await db.dataset_rows.find_one({"dataset_id": dataset_id}, NO_ID))["rows"]
    return ds


async def get_model(model_id: str, user_id: str, light=False):
    m = await db.models.find_one({"id": model_id, "user_id": user_id}, LIGHT_MODEL if light else NO_ID)
    if not m:
        raise HTTPException(404, "Model not found.")
    return m


async def read_upload(file: UploadFile):
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise DataError("Please choose a .csv file.")
    raw = await file.read()
    if len(raw) > MAX_BYTES:
        raise DataError("File exceeds the 8 MB upload limit.")
    return raw


def download(content, filename, media="text/csv"):
    body = content.encode("utf-8") if isinstance(content, str) else content
    return Response(body, media_type=media, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


class TrainIn(BaseModel):
    dataset_id: str
    parameter: Literal["clock", "x", "y", "z", "orbit"]
    model: Literal["random_forest", "lstm", "patchtst"] = "random_forest"
    lags: int = Field(6, ge=2, le=24)
    time_features: bool = True


class ForecastIn(BaseModel):
    horizon: int = Field(12, ge=1, le=48)


@api.get("/health")
async def health():
    await db.command("ping")
    return {"status": "online", "service": "NavAI Python backend", "ml": "scikit-learn RandomForestRegressor", "time": now()}


@api.post("/datasets/inspect")
async def inspect_dataset(file: UploadFile = File(...), user: dict = Depends(require_user)):
    raw = await read_upload(file)
    return await run_in_threadpool(inspect, raw)


@api.post("/datasets", status_code=201)
async def upload_dataset(file: UploadFile = File(...), orbit_type: str = Form(...), date_order: str = Form("auto"),
                         user: dict = Depends(require_user)):
    raw = await read_upload(file)
    rows, meta = await run_in_threadpool(preprocess, raw, orbit_type, date_order)
    ds = dict(id=uuid.uuid4().hex, user_id=user["user_id"], name=file.filename[:180], size=len(raw), uploaded_at=now(), meta=meta)
    await db.dataset_files.insert_one({"dataset_id": ds["id"], "user_id": user["user_id"], "raw": Binary(raw)})
    await db.dataset_rows.insert_one({"dataset_id": ds["id"], "user_id": user["user_id"], "rows": rows})
    await db.datasets.insert_one(dict(ds))
    return {**ds, "preview": rows[:15]}


@api.get("/datasets")
async def list_datasets(user: dict = Depends(require_user)):
    return await db.datasets.find({"user_id": user["user_id"]}, NO_ID).sort("uploaded_at", -1).to_list(200)


@api.get("/datasets/{dataset_id}")
async def dataset_detail(dataset_id: str, user: dict = Depends(require_user)):
    ds = await get_dataset(dataset_id, user["user_id"], with_rows=True)
    rows = ds.pop("rows")
    raw = (await db.dataset_files.find_one({"dataset_id": dataset_id}, NO_ID))["raw"]
    original = await run_in_threadpool(inspect, bytes(raw))
    return {**ds, "preview": rows[:15], "original_preview": original["preview"]}


@api.delete("/datasets/{dataset_id}")
async def delete_dataset(dataset_id: str, user: dict = Depends(require_user)):
    await get_dataset(dataset_id, user["user_id"])
    model_ids = [m["id"] async for m in db.models.find({"dataset_id": dataset_id, "user_id": user["user_id"]}, {"id": 1})]
    await db.model_artifacts.delete_many({"model_id": {"$in": model_ids}})
    for coll in ("models", "predictions", "dataset_rows", "dataset_files"):
        await db[coll].delete_many({"dataset_id": dataset_id, "user_id": user["user_id"]})
    await db.datasets.delete_one({"id": dataset_id, "user_id": user["user_id"]})
    return {"status": "deleted", "models_removed": len(model_ids)}


@api.get("/datasets/{dataset_id}/original")
async def original_file(dataset_id: str, user: dict = Depends(require_user)):
    ds = await get_dataset(dataset_id, user["user_id"])
    raw = (await db.dataset_files.find_one({"dataset_id": dataset_id}, NO_ID))["raw"]
    return download(bytes(raw), ds["name"])


@api.get("/analysis/{dataset_id}/{kind}")
async def analysis(dataset_id: str, kind: Literal["clock", "ephemeris"], user: dict = Depends(require_user)):
    ds = await get_dataset(dataset_id, user["user_id"], with_rows=True)
    return await run_in_threadpool(analyze, ds, kind)


@api.post("/models/train", status_code=201)
async def train_model(body: TrainIn, user: dict = Depends(require_user)):
    ds = await get_dataset(body.dataset_id, user["user_id"], with_rows=True)
    result, blob = await run_in_threadpool(ml.train, ds, body.parameter, body.lags, body.time_features, 200, body.model)
    result.update(id=uuid.uuid4().hex, user_id=user["user_id"], status="trained", artifact_bytes=len(blob), artifact_format="joblib")
    await db.model_artifacts.insert_one({"model_id": result["id"], "user_id": user["user_id"], "blob": Binary(blob)})
    await db.models.insert_one(dict(result))
    result.pop("_id", None)
    return result


@api.get("/models")
async def list_models(dataset_id: Optional[str] = None, user: dict = Depends(require_user)):
    query = {"user_id": user["user_id"], **({"dataset_id": dataset_id} if dataset_id else {})}
    return await db.models.find(query, LIGHT_MODEL).sort("trained_at", -1).to_list(200)


@api.get("/models/{model_id}")
async def model_detail(model_id: str, user: dict = Depends(require_user)):
    return await get_model(model_id, user["user_id"])


@api.delete("/models/{model_id}")
async def delete_model(model_id: str, user: dict = Depends(require_user)):
    await get_model(model_id, user["user_id"], light=True)
    await db.model_artifacts.delete_one({"model_id": model_id})
    await db.predictions.delete_many({"model_id": model_id, "user_id": user["user_id"]})
    await db.models.delete_one({"id": model_id, "user_id": user["user_id"]})
    return {"status": "deleted"}


@api.post("/models/{model_id}/forecast", status_code=201)
async def forecast(model_id: str, body: ForecastIn, user: dict = Depends(require_user)):
    m = await get_model(model_id, user["user_id"], light=True)
    art = await db.model_artifacts.find_one({"model_id": model_id}, NO_ID)
    if not art:
        raise HTTPException(409, "Saved model file is missing; retrain the model.")
    artifact = await run_in_threadpool(ml.load_artifact, bytes(art["blob"]))
    rows = await run_in_threadpool(ml.forecast, artifact, body.horizon)
    evaluation = (await db.models.find_one({"id": model_id}, {"_id": 0, "evaluation": 1}))["evaluation"]
    bands = ml.error_bands(evaluation, rows)
    pred = dict(id=uuid.uuid4().hex, user_id=user["user_id"], model_id=model_id, dataset_id=m["dataset_id"], dataset_name=m["dataset_name"],
                orbit_type=m["orbit_type"], parameter=m["parameter"], parameter_label=LABELS[m["parameter"]], unit=m["unit"],
                horizon=body.horizon, step_seconds=artifact["step"], generated_at=now(), rows=rows, uncertainty=bands,
                reference_test_rmse=m["metrics"]["model"]["rmse"], model_type=m.get("model_type", "random_forest"), model_name=m.get("model_name"), loaded_from="joblib artifact (no retraining)",
                label="Model-generated forecast — not a live satellite measurement")
    await db.predictions.insert_one(dict(pred))
    return pred


@api.get("/predictions")
async def list_predictions(dataset_id: Optional[str] = None, model_id: Optional[str] = None, user: dict = Depends(require_user)):
    query = {"user_id": user["user_id"], **({"dataset_id": dataset_id} if dataset_id else {}), **({"model_id": model_id} if model_id else {})}
    return await db.predictions.find(query, NO_ID).sort("generated_at", -1).to_list(100)


@api.get("/overview")
async def overview(user: dict = Depends(require_user)):
    uid = user["user_id"]
    datasets = await db.datasets.find({"user_id": uid}, NO_ID).sort("uploaded_at", -1).to_list(200)
    models = await db.models.find({"user_id": uid}, LIGHT_MODEL).sort("trained_at", -1).to_list(200)
    latest_pred = await db.predictions.find_one({"user_id": uid}, NO_ID, sort=[("generated_at", -1)])
    summaries = []
    for ds in datasets[:6]:
        ds_full = await get_dataset(ds["id"], uid, with_rows=True)
        clock = await run_in_threadpool(analyze, ds_full, "clock") if "clock" in ds["meta"]["parameters"] else None
        eph = await run_in_threadpool(analyze, ds_full, "ephemeris")
        summaries.append(dict(id=ds["id"], name=ds["name"], orbit_type=ds["meta"]["orbit_type"], valid_rows=ds["meta"]["valid_rows"],
                              start=ds["meta"]["start"], end=ds["meta"]["end"], units=ds["meta"]["units"],
                              clock=clock["statistics"]["clock"] if clock else None,
                              orbit=eph["statistics"].get("orbit"),
                              clock_series=[{"date": r["date"], "value": r["clock"]} for r in clock["rows"]] if clock else [],
                              orbit_series=[{"date": r["date"], "value": r.get("orbit")} for r in eph["rows"]] if "orbit" in eph["parameters"] else []))
    return dict(total_datasets=len(datasets), total_observations=sum(d["meta"]["valid_rows"] for d in datasets),
                total_rows_in_files=sum(d["meta"]["total_rows"] for d in datasets),
                geo=[d["id"] for d in datasets if d["meta"]["orbit_type"] == "GEO"], meo=[d["id"] for d in datasets if d["meta"]["orbit_type"] == "MEO"],
                datasets=datasets, summaries=summaries, models=models[:10], model_count=len(models), latest_prediction=latest_pred)


@api.get("/reports/predictions/{prediction_id}.csv")
async def report_prediction(prediction_id: str, user: dict = Depends(require_user)):
    p = await db.predictions.find_one({"id": prediction_id, "user_id": user["user_id"]}, NO_ID)
    if not p:
        raise HTTPException(404, "Prediction not found.")
    return download(reports.prediction_csv(p), f"navai_forecast_{p['parameter']}_{prediction_id[:8]}.csv")


@api.get("/reports/{dataset_id}/summary.csv")
async def report_summary(dataset_id: str, user: dict = Depends(require_user)):
    ds = await get_dataset(dataset_id, user["user_id"], with_rows=True)
    return download(reports.summary_csv(ds), f"navai_{ds['meta']['orbit_type']}_dataset_summary.csv")


@api.get("/reports/{dataset_id}/{kind}.csv")
async def report_analysis(dataset_id: str, kind: Literal["clock", "ephemeris"], user: dict = Depends(require_user)):
    ds = await get_dataset(dataset_id, user["user_id"], with_rows=True)
    return download(await run_in_threadpool(reports.analysis_csv, ds, kind), f"navai_{ds['meta']['orbit_type']}_{kind}_analysis.csv")


@api.get("/reports/{dataset_id}/report.pdf")
async def report_pdf(dataset_id: str, user: dict = Depends(require_user)):
    ds = await get_dataset(dataset_id, user["user_id"], with_rows=True)
    models = await db.models.find({"user_id": user["user_id"], "dataset_id": dataset_id}, NO_ID).sort("trained_at", -1).to_list(20)
    preds = await db.predictions.find({"user_id": user["user_id"], "dataset_id": dataset_id}, NO_ID).sort("generated_at", -1).to_list(5)
    pdf = await run_in_threadpool(reports.pdf_report, ds, models, preds)
    return download(pdf, f"navai_{ds['meta']['orbit_type']}_report.pdf", "application/pdf")


@api.get("/reports/metrics.csv")
async def report_metrics(dataset_id: Optional[str] = None, user: dict = Depends(require_user)):
    query = {"user_id": user["user_id"], **({"dataset_id": dataset_id} if dataset_id else {})}
    models = await db.models.find(query, LIGHT_MODEL).sort("trained_at", -1).to_list(200)
    return download(reports.metrics_csv(models), "navai_model_metrics.csv")


@api.get("/reports/models/{model_id}/evaluation.csv")
async def report_evaluation(model_id: str, user: dict = Depends(require_user)):
    m = await get_model(model_id, user["user_id"])
    return download(reports.evaluation_csv(m), f"navai_evaluation_{m['parameter']}_{model_id[:8]}.csv")


# ---------------- ML capabilities & GEO/MEO comparison ----------------
@api.get("/ml/capabilities")
async def ml_capabilities(user: dict = Depends(require_user)):
    try:
        from navai import deep
        ok, detail = deep.available()
    except Exception as exc:
        ok, detail = False, f"PyTorch not importable: {exc}"
    import sklearn
    return {"models": [
        {"id": "random_forest", "name": "Random Forest", "available": True, "library": f"scikit-learn {sklearn.__version__}", "default_lags": 6, "min_lags": 2},
        {"id": "lstm", "name": "LSTM", "available": ok, "library": detail, "default_lags": 12, "min_lags": 2},
        {"id": "patchtst", "name": "PatchTST", "available": ok, "library": detail, "default_lags": 16, "min_lags": 8},
    ]}


@api.get("/compare")
async def compare(geo: str, meo: str, user: dict = Depends(require_user)):
    out = {}
    for key, did in (("geo", geo), ("meo", meo)):
        ds = await get_dataset(did, user["user_id"], with_rows=True)
        df = frame_of(ds["rows"])
        models = await db.models.find({"user_id": user["user_id"], "dataset_id": did}, LIGHT_MODEL).sort("trained_at", -1).to_list(100)
        out[key] = {"id": did, "name": ds["name"], "orbit_type": ds["meta"]["orbit_type"], "units": ds["meta"]["units"], "valid_rows": ds["meta"]["valid_rows"],
                    "start": ds["meta"]["start"], "end": ds["meta"]["end"], "median_interval": ds["meta"]["intervals"]["median_seconds"],
                    "statistics": {p: stats(df[p], df["date"]) for p in ds["meta"]["parameters"]},
                    "models": [{k: m.get(k) for k in ("id", "parameter", "model_type", "model_name", "lags", "metrics", "rf_better_than_baseline", "trained_at", "split")} for m in models]}
    out["common_parameters"] = [p for p in out["geo"]["statistics"] if p in out["meo"]["statistics"]]
    return out


@api.get("/reports/consolidated.pdf")
async def report_consolidated(user: dict = Depends(require_user)):
    metas = await db.datasets.find({"user_id": user["user_id"]}, NO_ID).sort("uploaded_at", -1).to_list(50)
    if not metas:
        raise HTTPException(404, "Upload at least one dataset first.")
    datasets = [await get_dataset(d["id"], user["user_id"], with_rows=True) for d in metas]
    models = await db.models.find({"user_id": user["user_id"]}, LIGHT_MODEL).sort("trained_at", -1).to_list(200)
    pdf = await run_in_threadpool(reports.consolidated_pdf, datasets, models)
    return download(pdf, "navai_consolidated_geo_meo_report.pdf", "application/pdf")


# ---------------- GNSS: NTRIP sources, sourcetable, live session ----------------
PRESETS = [
    {"name": "RTK2go (public test caster)", "host": "rtk2go.com", "port": 2101, "version": 1,
     "note": "Free community caster. Requires a real e-mail address as user name and 'none' as password. Streams are base-station observations; SSR orbit/clock products are not expected."},
    {"name": "BKG IGS Products", "host": "products.igs-ip.net", "port": 2101, "version": 2,
     "note": "IGS/BKG real-time products (SSR orbit & clock corrections, broadcast ephemeris). Requires an approved BKG account."},
]


def _fernet():
    key = os.environ.get("NTRIP_SECRET_KEY")
    if not key:
        raise HTTPException(503, "NTRIP_SECRET_KEY is not configured on the backend; credentials cannot be stored.")
    return Fernet(key.encode())


class SourceIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    host: str = Field(..., min_length=3, max_length=200, pattern=r"^[A-Za-z0-9.-]+$")
    port: int = Field(2101, ge=1, le=65535)
    mountpoint: str = Field("", max_length=100, pattern=r"^[A-Za-z0-9_.\-]*$")
    version: Literal[1, 2] = 2
    credential_source: Literal["none", "stored", "env"] = "none"
    username: Optional[str] = Field(None, max_length=200)
    password: Optional[str] = Field(None, max_length=200)
    auto_reconnect: bool = True


def public_source(doc):
    return {k: v for k, v in doc.items() if k not in ("password_enc", "_id", "user_id")} | {"has_password": bool(doc.get("password_enc"))}


async def get_source(source_id, user_id):
    doc = await db.gnss_sources.find_one({"id": source_id, "user_id": user_id}, NO_ID)
    if not doc:
        raise HTTPException(404, "NTRIP source not found.")
    return doc


def credentials(doc):
    if doc.get("credential_source") == "env":
        u, p = os.environ.get("NTRIP_USERNAME"), os.environ.get("NTRIP_PASSWORD")
        if not u:
            raise HTTPException(409, "This source uses deployment secrets, but NTRIP_USERNAME / NTRIP_PASSWORD are not set on the backend.")
        return u, p
    if doc.get("credential_source") == "stored":
        password = None
        if doc.get("password_enc"):
            try:
                password = _fernet().decrypt(doc["password_enc"].encode()).decode()
            except InvalidToken:
                raise HTTPException(409, "Stored password could not be decrypted (secret key changed). Re-enter it.")
        return doc.get("username"), password
    return None, None


@api.get("/gnss/presets")
async def gnss_presets(user: dict = Depends(require_user)):
    return {"presets": PRESETS, "env_credentials_configured": bool(os.environ.get("NTRIP_USERNAME"))}


@api.get("/gnss/sources")
async def list_sources(user: dict = Depends(require_user)):
    docs = await db.gnss_sources.find({"user_id": user["user_id"]}, NO_ID).sort("created_at", 1).to_list(50)
    return [public_source(d) for d in docs]


@api.post("/gnss/sources", status_code=201)
async def create_source(body: SourceIn, user: dict = Depends(require_user)):
    doc = body.model_dump(exclude={"password"}) | {"id": uuid.uuid4().hex, "user_id": user["user_id"], "created_at": now(), "updated_at": now()}
    doc["password_enc"] = _fernet().encrypt(body.password.encode()).decode() if body.password and body.credential_source == "stored" else None
    await db.gnss_sources.insert_one(dict(doc))
    return public_source(doc)


@api.put("/gnss/sources/{source_id}")
async def update_source(source_id: str, body: SourceIn, user: dict = Depends(require_user)):
    old = await get_source(source_id, user["user_id"])
    update = body.model_dump(exclude={"password"}) | {"updated_at": now()}
    if body.credential_source != "stored":
        update["password_enc"], update["username"] = None, None if body.credential_source == "none" else update["username"]
    elif body.password:
        update["password_enc"] = _fernet().encrypt(body.password.encode()).decode()
    await db.gnss_sources.update_one({"id": source_id, "user_id": user["user_id"]}, {"$set": update})
    return public_source(old | update)


@api.delete("/gnss/sources/{source_id}")
async def delete_source(source_id: str, user: dict = Depends(require_user)):
    await get_source(source_id, user["user_id"])
    session = ntrip_manager.get(user["user_id"])
    if session and session.source.get("id") == source_id and session.status not in ("disconnected", "error"):
        raise HTTPException(409, "Disconnect this source before deleting it.")
    await db.gnss_sources.delete_one({"id": source_id, "user_id": user["user_id"]})
    return {"status": "deleted"}


class SourcetableIn(BaseModel):
    host: str = Field(..., min_length=3, max_length=200, pattern=r"^[A-Za-z0-9.-]+$")
    port: int = Field(2101, ge=1, le=65535)
    source_id: Optional[str] = None


@api.post("/gnss/sourcetable")
async def fetch_sourcetable(body: SourcetableIn, user: dict = Depends(require_user)):
    username = password = None
    if body.source_id:
        username, password = credentials(await get_source(body.source_id, user["user_id"]))
    try:
        result = await st.fetch(body.host, body.port, username, password)
    except (ConnectionError, OSError) as exc:
        raise HTTPException(502, str(exc))
    result["fetched_at"] = now()
    await db.gnss_sourcetables.update_one({"user_id": user["user_id"], "host": body.host, "port": body.port},
                                          {"$set": {**result, "user_id": user["user_id"]}}, upsert=True)
    return result


@api.get("/gnss/sourcetable")
async def cached_sourcetable(host: str, port: int = 2101, user: dict = Depends(require_user)):
    doc = await db.gnss_sourcetables.find_one({"user_id": user["user_id"], "host": host, "port": port}, NO_ID)
    if not doc:
        raise HTTPException(404, "No sourcetable fetched yet for this caster.")
    return doc


async def _store_ssr(session, record):
    info = record["info"]
    await db.gnss_ssr.insert_one({"user_id": session.user_id, "session_started_at": session.started_at, "source_id": session.source.get("id"),
                                  "mountpoint": session.source.get("mountpoint"), "received_at": record["received_at"], "identity": record["identity"],
                                  "kind": info["kind"], "system": info["system"], "epoch": info.get("epoch"), "satellites": info["satellites"], "units": info["units"]})


async def _store_session(session):
    snap = session.snapshot()
    await db.gnss_sessions.insert_one({"user_id": session.user_id, "ended_at": now(), "final_status": snap["status"], "detail": snap["detail"],
                                       **{k: snap[k] for k in ("source", "started_at", "connected_at", "last_data_at", "bytes_received", "frames_valid",
                                                               "crc_failures", "frames_decoded", "frames_undecoded", "reconnects", "messages", "ssr", "station")}})


@api.post("/gnss/connect")
async def gnss_connect(body: dict, user: dict = Depends(require_user)):
    doc = await get_source(str(body.get("source_id", "")), user["user_id"])
    if not doc.get("mountpoint"):
        raise HTTPException(422, "Select a mountpoint for this source first (use the sourcetable browser).")
    username, password = credentials(doc)
    if doc["host"] == "rtk2go.com" and (not username or "@" not in username):
        raise HTTPException(422, "RTK2go requires a valid e-mail address as the user name (password 'none').")
    session = await ntrip_manager.start(user["user_id"], public_source(doc), username, password, on_ssr=_store_ssr, on_end=_store_session)
    session.user_id = user["user_id"]
    return session.snapshot()


@api.post("/gnss/disconnect")
async def gnss_disconnect(user: dict = Depends(require_user)):
    session = await ntrip_manager.stop(user["user_id"])
    if not session:
        raise HTTPException(409, "No active NTRIP session.")
    snap = session.snapshot()
    ntrip_manager.sessions.pop(user["user_id"], None)
    return snap | {"status": "disconnected", "live": False}


@api.get("/gnss/status")
async def gnss_status(user: dict = Depends(require_user)):
    session = ntrip_manager.get(user["user_id"])
    if session:
        return session.snapshot()
    sources = await db.gnss_sources.count_documents({"user_id": user["user_id"], "mountpoint": {"$ne": ""}})
    last = await db.gnss_sessions.find_one({"user_id": user["user_id"]}, NO_ID, sort=[("started_at", -1)])
    return {"status": "disconnected" if sources else "not_configured", "live": False, "last_session": last,
            "detail": "No NTRIP session is running." if sources else "No NTRIP source with a mountpoint has been configured."}


@api.get("/gnss/ssr")
async def gnss_ssr(limit: int = Query(50, ge=1, le=500), user: dict = Depends(require_user)):
    return await db.gnss_ssr.find({"user_id": user["user_id"]}, NO_ID).sort("received_at", -1).to_list(min(limit, 500))


@api.get("/gnss/ssr/series")
async def gnss_ssr_series(limit: int = Query(3000, ge=1, le=10000), user: dict = Depends(require_user)):
    """Per-satellite time series of decoded SSR corrections (mm → m by the RTCM field definitions)."""
    docs = await db.gnss_ssr.find({"user_id": user["user_id"]}, NO_ID).sort("received_at", 1).to_list(min(limit, 10000))
    series = {}
    for d in docs:
        for row in d["satellites"]:
            point = series.setdefault(row["satellite"], {}).setdefault(d["received_at"], {"date": d["received_at"]})
            if "radial" in row:
                r, a, c = row.get("radial", 0.0), row.get("along", 0.0), row.get("cross", 0.0)
                point.update(radial_m=r / 1000, along_m=a / 1000, cross_m=c / 1000, orbit_3d_m=(r * r + a * a + c * c) ** 0.5 / 1000)
            if "c0" in row:
                point["clock_c0_m"] = row["c0"] / 1000
            if row.get("corrected"):
                c = row["corrected"]
                point.update(ssr_applied_3d_m=c["correction_3d_m"], corrected_x_km=c["corrected_ecef_m"][0] / 1000,
                             corrected_y_km=c["corrected_ecef_m"][1] / 1000, corrected_z_km=c["corrected_ecef_m"][2] / 1000, iod=c["iod"])
    out = []
    for sat, points in sorted(series.items()):
        rows = list(points.values())
        orbit = [p["orbit_3d_m"] for p in rows if "orbit_3d_m" in p]
        clock = [p["clock_c0_m"] for p in rows if "clock_c0_m" in p]
        out.append({"satellite": sat, "points": rows, "n": len(rows), "corrected_points": sum("corrected_x_km" in p for p in rows),
                    "orbit_3d_mean_m": sum(orbit) / len(orbit) if orbit else None, "clock_c0_mean_abs_m": sum(abs(v) for v in clock) / len(clock) if clock else None})
    return {"records": len(docs), "satellites": out, "first": docs[0]["received_at"] if docs else None, "last": docs[-1]["received_at"] if docs else None,
            "mountpoints": sorted({d.get("mountpoint") or "" for d in docs}),
            "units": "metres (RTCM SSR deltas are transmitted in mm; divided by 1000)"}


@api.get("/reports/demo-handout.pdf")
async def demo_handout(user: dict = Depends(require_user)):
    status = await demo_status(user)
    uid = user["user_id"]
    datasets = await db.datasets.find({"user_id": uid}, NO_ID).sort("uploaded_at", -1).to_list(20)
    models = await db.models.find({"user_id": uid, "test_block_id": {"$exists": True}}, LIGHT_MODEL).sort("trained_at", -1).to_list(200)
    fair = []
    if models:
        key = (models[0]["dataset_id"], models[0]["parameter"], models[0]["test_block_id"])
        latest = {}
        for m in models:
            if (m["dataset_id"], m["parameter"], m["test_block_id"]) == key:
                latest.setdefault(m.get("model_type", "random_forest"), m)
        fair = list(latest.values())
    session = await db.gnss_sessions.find_one({"user_id": uid, "frames_valid": {"$gt": 0}}, NO_ID, sort=[("started_at", -1)])
    pdf = await run_in_threadpool(reports.demo_handout, status, datasets, fair, session)
    return download(pdf, "navai_demo_handout.pdf", "application/pdf")


@api.get("/demo/status")
async def demo_status(user: dict = Depends(require_user)):
    uid = user["user_id"]
    datasets = await db.datasets.find({"user_id": uid}, {"_id": 0, "meta.orbit_type": 1}).to_list(200)
    models = await db.models.find({"user_id": uid}, {"_id": 0, "model_type": 1, "test_block_id": 1, "parameter": 1, "dataset_id": 1}).to_list(500)
    groups = {}
    for m in models:
        if m.get("test_block_id"):
            groups.setdefault((m["dataset_id"], m["parameter"], m["test_block_id"]), set()).add(m.get("model_type", "random_forest"))
    session = ntrip_manager.get(uid)
    return {"geo": sum(d["meta"]["orbit_type"] == "GEO" for d in datasets), "meo": sum(d["meta"]["orbit_type"] == "MEO" for d in datasets),
            "models": {t: sum(m.get("model_type", "random_forest") == t for m in models) for t in ("random_forest", "lstm", "patchtst")},
            "fair_comparison_ready": any(len(v) >= 3 for v in groups.values()),
            "predictions": await db.predictions.count_documents({"user_id": uid}),
            "sources_with_mountpoint": await db.gnss_sources.count_documents({"user_id": uid, "mountpoint": {"$ne": ""}}),
            "gnss_status": session.status if session else "not_running", "gnss_frames_valid": session.parser.valid if session else 0,
            "gnss_sessions": await db.gnss_sessions.count_documents({"user_id": uid, "frames_valid": {"$gt": 0}}), "ssr_records": await db.gnss_ssr.count_documents({"user_id": uid})}


@api.get("/gnss/sessions")
async def gnss_sessions(user: dict = Depends(require_user)):
    return await db.gnss_sessions.find({"user_id": user["user_id"]}, {"_id": 0, "messages": 0}).sort("started_at", -1).to_list(20)


app.include_router(api)
app.include_router(clerk_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')


@app.on_event("startup")
async def start_index_build():
    app.state.index_task = asyncio.create_task(ensure_indexes())


@app.on_event("shutdown")
async def shutdown_db_client():
    await ntrip_manager.shutdown()
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
