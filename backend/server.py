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
from fastapi import APIRouter, Depends, FastAPI, File, Form, HTTPException, UploadFile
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

client = AsyncIOMotorClient(os.environ['MONGO_URL'])
db = client[os.environ['DB_NAME']]
MAX_BYTES = 8 * 1024 * 1024

INDEXES: dict[str, list[IndexModel]] = {
    "datasets": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("user_id", ASCENDING), ("uploaded_at", DESCENDING)], name="user_uploaded")],
    "dataset_rows": [IndexModel([("dataset_id", ASCENDING)], name="dataset_id", unique=True)],
    "dataset_files": [IndexModel([("dataset_id", ASCENDING)], name="dataset_id", unique=True)],
    "models": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("user_id", ASCENDING), ("dataset_id", ASCENDING), ("trained_at", DESCENDING)], name="user_dataset")],
    "model_artifacts": [IndexModel([("model_id", ASCENDING)], name="model_id", unique=True)],
    "predictions": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("user_id", ASCENDING), ("generated_at", DESCENDING)], name="user_generated")],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logging.getLogger(__name__).error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


app = FastAPI(title="NavAI – Satellite Intelligence API")
api = APIRouter(prefix="/api")
NO_ID = {"_id": 0}
LIGHT_MODEL = {"_id": 0, "history": 0, "evaluation": 0, "validation_search": 0}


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
    model: Literal["random_forest"] = "random_forest"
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
    result, blob = await run_in_threadpool(ml.train, ds, body.parameter, body.lags, body.time_features)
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
    pred = dict(id=uuid.uuid4().hex, user_id=user["user_id"], model_id=model_id, dataset_id=m["dataset_id"], dataset_name=m["dataset_name"],
                orbit_type=m["orbit_type"], parameter=m["parameter"], parameter_label=LABELS[m["parameter"]], unit=m["unit"],
                horizon=body.horizon, step_seconds=artifact["step"], generated_at=now(), rows=rows,
                reference_test_rmse=m["metrics"]["random_forest"]["rmse"], loaded_from="joblib artifact (no retraining)",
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
        clock = analyze(ds_full, "clock") if "clock" in ds["meta"]["parameters"] else None
        eph = analyze(ds_full, "ephemeris")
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
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
