# NavAI – Satellite Intelligence

Academic CSE/SIH project: analysis and ML forecasting of GNSS satellite **clock** and **ephemeris** errors from historical GEO/MEO datasets,
plus a backend **NTRIP** client with **RTCM 3** decoding and **SSR** orbit/clock correction extraction.

## Architecture
| Layer | Technology |
|---|---|
| Frontend | React 19 + TypeScript (CRA/craco), Tailwind CSS, Recharts, framer-motion (`/app/frontend/src`) |
| Backend | Python FastAPI (`/app/backend/server.py`), Pandas, NumPy, scikit-learn, PyTorch (CPU), Joblib, pyrtcm, ReportLab |
| Storage | MongoDB (datasets, original files, processed rows, models + Joblib artifacts, forecasts, NTRIP sources, SSR records, sessions) |
| Auth | Emergent-managed Clerk (email + password); every API route is per-user |

Backend modules: `navai/preprocessing.py` (validation), `navai/analysis.py` (statistics), `navai/ml.py` (Random Forest + shared split/metrics),
`navai/deep.py` (LSTM, PatchTST), `navai/reports.py` (CSV/PDF), `gnss/sourcetable.py`, `gnss/ntrip.py` (sessions), `gnss/rtcm.py` (framing, CRC, decoding, SSR).

## ML workflow & evaluation
1. Processed copy is sorted chronologically; originals are stored byte-for-byte.
2. Lag windows (k previous observations) → targets. Windows are split **chronologically 70/15/15** (train/validation/test).
3. Random Forest: features = lags, lag mean/std, time gap to target, optional hour-of-day; hyper-parameters chosen on validation; refit on train+val.
4. LSTM / PatchTST: scaler fitted on **training observations only**, early stopping on validation, best epoch restored.
5. Test block evaluated once with one-step-ahead predictions → MAE, RMSE, R², compared with the **persistence baseline** (previous value).
6. Models are saved (Joblib) and reused for recursive forecasts at the dataset's median sampling step.

## Live GNSS
* Sourcetable browser (NTRIP 2.0 then 1.0 fallback), filters for SSR / orbit-clock / ephemeris / observations / public.
* Sessions run on the backend; statuses: Not configured, Connecting, Connected, Receiving, Decoding, SSR available, Disconnected, Error.
* Frames validated with CRC-24Q; decoded with pyrtcm; unsupported types are shown as unsupported.
* SSR (1057–1068, 1240–1263, IGS 4076) orbit/clock corrections are only shown after extraction from valid messages.
* Credentials: stored encrypted (Fernet, key `NTRIP_SECRET_KEY`) or taken from deployment secrets `NTRIP_USERNAME` / `NTRIP_PASSWORD`; never returned by the API.

## Run
```bash
cd backend && pip install -r requirements.txt   # includes the PyTorch CPU index
cd frontend && yarn install && yarn start
```
Backend env: `MONGO_URL`, `DB_NAME`, `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `NTRIP_SECRET_KEY` (optional `NTRIP_USERNAME`, `NTRIP_PASSWORD`). Frontend env: `REACT_APP_BACKEND_URL`.

## Tests
```bash
cd backend
python3 tests/test_api.py          # datasets, analysis, RF/LSTM/PatchTST, metrics, reports, isolation
python3 -m pytest tests/test_rtcm.py -q -n 0   # CRC, framing, decoding (real RTK2go capture), SSR 1060 fixture, sourcetable parsing
python3 tests/test_gnss_live.py    # live: BKG + RTK2go sourcetables, RTK2go stream decoding, BKG 401 handling
```
Sample data: `/app/sample_data/*.csv`. `tests/rtcm_sample.bin` is a real capture from RTK2go mountpoint AGROORSOLIC.

## Limitations
* CSVs contain precomputed errors and no satellite IDs → each file is analysed as one series.
* Small datasets (46–143 observations) give small test sets; metrics have high uncertainty and models often do not beat persistence.
* PatchTST is a compact adaptation (patching + Transformer encoder + window normalisation), not the full reference implementation.
* SSR extraction is verified on a synthetic RTCM 1060 test fixture; live SSR requires BKG/IGS credentials (RTK2go streams are observation-only).
* Continuous real-time prediction, online retraining and applying SSR to broadcast orbits are future scope.
