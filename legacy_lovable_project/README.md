# NavAI – Satellite Intelligence

NavAI analyses uploaded navigation-satellite clock and ephemeris errors and trains genuine forecasting models. It retains the existing seven-page dark aerospace dashboard, NavAI logo and navigation.

## Objective and scientific scope

Develop AI/ML models for time-varying error build-up between satellite observations and modelled parameters. Most supplied data contains **precomputed errors**: NavAI analyses those measurements, rather than claiming to independently reproduce their source differences. Explicit raw/modelled column pairs with compatible units support uploaded-minus-modelled differences.

This is uploaded-dataset monitoring, **not live satellite connectivity**. Satellite counts are unknown unless identifiers are supplied. Unknown units remain unknown. Combined 3D position error is `sqrt(X² + Y² + Z²)` only when all components have confirmed matching position units.

## Architecture

- **Website:** React 19, TypeScript, TanStack Start, Tailwind CSS, Recharts and Lucide React. The original sidebar, seven routes and chart styles are retained.
- **Python service:** Flask / Flask-CORS, Pandas / NumPy preprocessing, Scikit-learn Random Forest, Joblib artifacts, and optional PyTorch LSTM / patch transformer.
- **Storage:** Python files under `NAVAI_DATA_ROOT`, organised by signed-session owner and opaque dataset ID. Stored CSVs, normalized rows, metadata, analyses, models, training status, predictions and alert preferences belong to that session. A database is not required. Lovable Cloud has been enabled for platform integration; it is not used instead of Python ML.
- **Central website API:** `src/lib/navai-api.ts`; shared data and operation state in `src/lib/navai-store.tsx`.
- **Local preview:** development-only `src/routes/api.ml.$.ts` relays `/api/ml/*` to Flask on port 5001. It is disabled when published. No Python subprocess runs in the website host.
- **Production:** direct HTTPS calls to a separately hosted Python service through `VITE_API_BASE_URL`. Flask session cookies enforce file ownership. Do not expose the service without HTTPS, origin restrictions and resource controls.

## Installation and exact commands

Run these from the repository root, using two terminals. Python 3.11+ and Bun are required.

### Terminal 1: Python

```sh
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install -r backend/requirements.txt
# Optional: train LSTM and the patch transformer (CPU wheels are sufficient)
python3 -m pip install -r backend/requirements-ml.txt
NAVAI_DATA_ROOT=/tmp/navai-local-data PYTHONDONTWRITEBYTECODE=1 python3 -m backend.app
```

The Flask development server listens on `http://127.0.0.1:5001`. The `/tmp` destination is convenient for testing but **not persistent**. Choose a persistent directory outside the source checkout for normal use, e.g. `NAVAI_DATA_ROOT=$HOME/navai-data`. The service creates a private session signing key there; keep it secure and backed up, or set `NAVAI_SECRET_KEY` securely in the host's environment. Never commit a key or trained/runtime files.

### Terminal 2: website

```sh
bun install
bun run dev -- --port 8080
```

Open `http://localhost:8080`. The local relay needs no extra API URL. Other local website ports must be added to `NAVAI_CORS_ORIGINS` before starting Flask.

To call another Python host:

```sh
VITE_API_BASE_URL=https://your-python-host.example/api bun run dev -- --port 8080
```

The example hostname is documentation only, not a configured deployment. Set the actual public API URL in the website environment before publishing. `VITE_API_BASE_URL` is public configuration, not a private key.

## Dataset format and upload

CSV files must have a header and at least one error parameter (or one complete raw/modelled pair) plus a timestamp. Maximum upload: 10 MB; maximum rows: 100,000; maximum columns: 100; maximum datasets per session: 20. The service currently refuses additional uploads when its total storage exceeds 1 GiB.

Recognised headers include:

```csv
date,x_error (m),y_error (m),z_error (m),satclockerror (m)
```

Column spelling/spacing and bracketed units are normalised for detection. Explicit mappings support unfamiliar MEO formats. Supplied files use **day–month–year**: `09-01-2025 14:00` is 9 January 2025. ISO year-first dates are parsed separately so day-first selection never swaps ISO months/days. Timestamps are treated as UTC; if the source uses another timezone, convert it first.

1. Open **Upload Dataset** and select GEO or MEO and date order.
2. Browse/drop the actual CSV. Inspection sends it to Python and displays detected columns.
3. Confirm timestamp/error mappings, optionally satellite IDs, raw/modelled pairs and units.
4. Click **Process & upload**. Review duplicates, invalid/missing values, available parameters, scientific-provenance warnings and preview.
5. Select a stored dataset by its name. Multi-satellite data requires selection of a single satellite series.
6. Use the trash action to remove the dataset and all associated artifacts; confirmation is required.

Exact duplicate observations are removed. Conflicting values for the same timestamp/satellite are rejected instead of merged. Invalid timestamps and observations with no valid mapped errors are removed; partial missing components remain null, not invented. Chronological analysis is performed on retained original observations. Date filters include the entire selected day.

## Analysis and models

Clock and ephemeris pages show original observations with mean/min/max/population standard deviation. Saved genuine forecasts are added only when available for the selected dataset/parameter/satellite.

### Random Forest

100-tree lag-feature regressors; validation compares depth 4, 8 and unrestricted trees. Training is deterministic with random seed 42, no random time-series shuffling, and bounded CPU use. The trained estimator is saved via Joblib.

### LSTM

A genuine one-layer LSTM with 24 hidden units, training-only StandardScaler, inverse scaling, Adam training, validation-based checkpoint selection and gradient clipping. Trained from scratch, not pretrained.

### PatchTST-style transformer

A genuine single-series patch transformer with 4-observation overlapping patches, learned positions and a Transformer encoder. **This is a working PatchTST-style alternative, not the official PatchTST implementation or an invented pretrained checkpoint.** No prior model code/checkpoints were present in the project. PyTorch missing means these neural models are explicitly unavailable, not silently simulated.

### Chronological evaluation

Observations are split 60% training / 20% validation / 20% test. Lag windows use only earlier values. Neural scalers fit only the training portion; validation selects a trained checkpoint, not a test score. Test evaluation is **rolling one-step prediction**: earlier actual test observations may be used as lag inputs for the next test prediction, never future observations. Comparison charts restrict models to matching parameter, satellite, lag count, regularisation settings and test start.

The saved evaluation model is retained for forecasts; **it is not refit on test data**. Multi-step forecasts recursively use previous predictions. This maintains an honest test/evaluation boundary but may underperform a separately refitted production model. A future enhancement can add a clearly separated refit artifact.

### Sampling and explicit regularisation

No fixed 15-minute or daily assumption is made. Training/forecasting on an unchanged series requires constant positive timestamp intervals and complete selected-parameter values.

For irregular data, the user can explicitly enable **regularisation**, selecting a bin interval in minutes:

- Bin means include observations only at/before the right-hand bin label.
- Forward fill uses past values only and fills at most one missing bin.
- Training uses the longest resulting contiguous segment; displayed metadata records its start/end and policy.
- Original uploaded analysis data remains unchanged. Forecast origin is the selected modelling segment's last timestamp, which may be earlier than the latest raw observation.
- Minimum history: 20 training lag windows, 5 validation and 5 test observations. Insufficient series fail explicitly.

Review this modelling policy scientifically; do not assume it is appropriate for every satellite or gap. No interpolation from future values is performed.

## Train and forecast

1. Select a real dataset (demo observations cannot be trained).
2. Open **AI Predictions**, choose parameter/model and lag count (4–48), and epochs (1–150) for neural models.
3. Inspect the sampling status. If needed, explicitly choose a regularisation interval (1–1440 minutes).
4. Click **Train model**. One bounded background job runs at a time per Python process. The page polls until successful saving/evaluation or a clear error.
5. Review test graph, model status, training/validation/test counts and metrics.
6. Select a forecast horizon (1–120 observations) and click **Generate forecast**.
7. The page shows the saved future line, timestamp, duration and forecast origin. Refreshing reads artifacts back from Python and preserves the active dataset selection.

Training status is a coarse job state (training/trained/failed), not epoch-by-epoch progress. A browser timeout does not cancel a running job. Reload to retrieve saved results.

## Metrics

- **MAE:** average absolute prediction error; lower is better, in the parameter's units.
- **RMSE:** square root of mean squared error; penalises large misses, in the parameter's units.
- **R²:** fit relative to predicting the test mean; 1 is perfect and negative is worse than that baseline. Undefined for a constant or too-small test set.

Metric information icons explain these in the dashboard. Values are computed from actual held-out predictions, never hardcoded. Negative values and poor accuracy remain visible. One-step held-out performance is not a guarantee of recursive multi-step forecast accuracy.

## Alerts

Configurable warning/critical thresholds for clock, X, Y, Z and 3D orbit. Signed errors use **absolute magnitude**. Warning must be finite and non-negative, critical strictly greater than warning. Alert rows keep the signed measured value and show actual/predicted provenance, timestamp, severity and acknowledgement. Predicted alerts are dataset/model-scoped. Thresholds and acknowledgements persist in Python per dataset; demo preferences are temporary.

## REST API

All responses are JSON; validation errors return `{ "error": "..." }`. Requests use session cookies, including credentialed cross-origin calls. Never log session cookies. The public health/inspection endpoints return no stored user data.

| Method | Endpoint | Contract |
|---|---|---|
| GET | `/api/health` | Status and model availability; establishes session |
| POST | `/api/inspect` | Multipart `file`; columns/detected mapping/preview |
| POST | `/api/upload` | Multipart `file`, JSON-string `options`: orbit_type, date_order, mapping, units |
| GET | `/api/datasets` | Session-owned metadata, active dataset/satellite |
| DELETE | `/api/datasets/<id>` | Remove session-owned dataset/artifacts; blocked during training |
| POST | `/api/analyze` | JSON dataset_id, optional satellite; rows/statistics/frequency/warnings |
| POST | `/api/train` | JSON dataset_id, model, parameter, satellite, lags, epochs, optional resample_seconds; job ID |
| GET | `/api/jobs/<id>?dataset_id=<id>` | Training/failed/trained and saved result |
| POST | `/api/predict` | JSON dataset_id, model_id, horizon; timestamped recursive predictions |
| GET | `/api/metrics?dataset_id=<id>` | Actual saved model evaluation results |
| GET | `/api/results?dataset_id=<id>` | Dataset, stored analysis, models and predictions |
| GET/POST | `/api/preferences` | Dataset ID; thresholds and acknowledged alert IDs |

Internally generated Joblib artifacts are loaded only from session-owned paths. Users cannot upload model binaries. Dataset/owner/model IDs must be opaque 32-character hexadecimal IDs; internal file paths are not returned. CORS origins are an exact allowlist, and untrusted Origin writes are rejected.

## Tests and verified workflow

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest backend.tests.test_workflow -v
bunx vitest run src/test/navai-rules.test.ts src/test/app-routing.test.tsx
```

Neural test coverage requires optional PyTorch. Python tests use synthetic fixtures **only for tests**, not as real scientific results. Tests cover 3D mathematics, partial/unknown units, raw/modelled provenance, day-first dates, missing/invalid/duplicate rows, invalid CSV, chronological model counts, training-only scalers, actual RF/LSTM/patch-transformer training, predictions/metrics, insufficient/irregular data and session isolation/deletion. Frontend tests cover threshold rules, magnitude/provenance/identity, backend errors and routing.

### Actual uploaded files (tested November 29, 2026)

| File | Original rows | Usable unique rows | Finding |
|---|---:|---:|---|
| DATA_GEO_Train.csv | 142 | 142 | Irregular timestamps; successful real RF clock training with explicitly selected 120-minute bins, 69 modelling observations |
| DATA_MEO_Train.csv | 90 | 46 | 44 exact duplicate observations; irregular dates; insufficient contiguous training history under tested conservative policies |
| DATA_MEO_Train2.csv | 143 | 143 | Irregular timestamps and gaps; insufficient contiguous history under tested 10/60/120-minute policies |

All three actual files were uploaded and analysed through the browser. Genuine GEO Random Forest training/prediction, clock/orbit graphs, persisted reload results, predicted threshold alerts, saved acknowledgement and offline failure without demo fallback were verified. Tiny genuine neural trainings are covered by fixture tests; performance quality on real satellite data is not guaranteed.

### Complete manual test checklist

1. Upload each real file with correct orbit and day-first dates; inspect original/duplicate/valid counts.
2. Upload an invalid CSV, then a CSV with one missing/non-numeric error; inspect errors/counts without silently changing the active dataset.
3. Open Clock and Ephemeris pages; compare statistics with the uploaded measurements and inspect null-component states.
4. Train GEO RF: clock, 12 lags, explicit regularisation 120 minutes. Verify successful status and genuine test scores, including negative R².
5. Generate 7 observations; verify 14-hour duration and reported modelling origin, saved forecast and held-out comparison.
6. Train LSTM or the patch transformer when PyTorch is installed; inspect actual status/scores (no promised accuracy).
7. Save clock thresholds warning 0.1 m, critical 0.2 m; filter predicted alerts, acknowledge, reload and verify persistence.
8. Stop Flask; retry connection. Verify the error and that real data does not become demo data. Restart and retry.
9. Delete a dataset with confirmation; its saved model/results must no longer be accessible from that session.
10. Use a second browser session; it must not see another session's stored datasets.

## Production deployment and manual setup still required

Publishing in Lovable deploys the website, **not** Flask/PyTorch. No production Python URL is configured yet.

1. Provision a separate Python host with persistent disk, HTTPS and enough RAM/CPU (CPU neural inference/training is supported; GPUs optional).
2. Install requirements and optional neural requirements. Set a secure `NAVAI_SECRET_KEY`, persistent `NAVAI_DATA_ROOT`, `NAVAI_HTTPS=1`, and comma-separated `NAVAI_CORS_ORIGINS` including the website's exact origin.
3. Run a production WSGI server, for this initial version with **one worker** so its training queue/lock is coherent:

```sh
NAVAI_DATA_ROOT=/var/lib/navai NAVAI_HTTPS=1 \
NAVAI_CORS_ORIGINS=https://your-website.example \
gunicorn --workers 1 --threads 4 --bind 0.0.0.0:5001 'backend.app:create_app()'
```

Configure HTTPS/reverse proxy in the host. Do not use Flask's development server in production. Keep secrets in the hosting environment, not in commands committed to source or browser code.

4. Configure `VITE_API_BASE_URL=https://your-python-host.example/api` for the website build, publish, then verify from the actual public website.
5. Prefer website/Python subdomains on the same site. Cross-site session cookies use Secure/SameSite=None but may be blocked by third-party-cookie policies; if so, place Python behind a same-site reverse proxy. **Public cross-site cookies have not been tested here.**
6. Back up persistent storage and session signing key. Apply host-level authentication/access restrictions, rate limits, disk quotas and job supervision for a public multi-user service. Session-only ownership is not account login; losing/expiring the browser session loses access to its old datasets. No email/password accounts are added by this task.
7. Exclude Python runtime data, `.venv` and cache folders in your repository's ignore settings before running locally in the source directory. Preview tests use `/tmp` data and disable bytecode generation, so no CSVs/artifacts/secrets are included in the project source.

## Current limitations and future enhancements

- No official PatchTST checkpoints, pretrained models, real-time feeds or fabricated satellite identity.
- Supplied MEO date gaps need more scientifically consistent history or a user-approved alternative policy; forecasts are not forced.
- Timestamp timezone is treated as UTC; no timezone UI or multi-file joining.
- No uncertainty bands, hyperparameter search beyond RF depth, epoch progress, cancellation, distributed job queue or automatic retention.
- One Python-process training queue; publicly accessible production needs stronger host-level abuse protections before broad use.
- Acknowledgement saving is per dataset. Demo is explicit and contains no fake trained models/metrics.
- Future: refit production artifact separately from evaluation, uncertainty/calibration, official PatchTST integration, exogenous satellite features, persistent account ownership, job queue/cancellation, audit trail, better gap-aware modelling and optional live feeds only when genuinely connected.

## Created and modified files

Created: `backend/app.py`, `config.py`, requirements files, service modules (storage/preprocessing/analysis/training), neural model module, validation utilities, Python tests and backend README; `src/lib/navai-api.ts`, `src/components/navai/ServiceStatus.tsx`, development-only API relay and frontend scientific-rule tests.

Modified: shared NavAI data/store, AppShell/DateRange, all seven content pages, README, AGENTS and roadmap. Lovable Cloud also generated connection files and updated startup/dependencies. Existing logo/theme/chart design and routes are retained.
