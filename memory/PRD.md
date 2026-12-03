# NavAI – Satellite Intelligence · PRD

## Original problem statement
Academic CSE/SIH project. Iteration 1: an offline app for analysing historical GEO/MEO satellite clock and ephemeris errors, with Random Forest forecasting, honest evaluation (MAE/RMSE/R² compared with a persistence baseline), reports, and Future Scope.
Iteration 2: add LSTM and PatchTST, model-wise and GEO-vs-MEO comparison, a working NTRIP client (configurable casters, sourcetable browser, secure credentials), RTCM 3 decoding with CRC, SSR orbit/clock extraction, a live GNSS monitor, a beginner Learning Guide with an interactive intro, animations and reports. Continuous real-time prediction stays future scope. No fabricated data.

## User choices
Email + password login (Emergent Clerk) · no preloaded datasets · CSV + PDF reports.

## Architecture
React + TypeScript (CRA), Tailwind, Recharts, framer-motion · FastAPI · MongoDB · scikit-learn, PyTorch CPU, Joblib, pyrtcm, ReportLab, cryptography (Fernet).

## Implemented
- 2026-12-02: dataset upload, validation and preprocessing (date-order auto-detect, duplicates, invalid values, intervals); clock and ephemeris analysis; RF training, evaluation and forecast; reports; About page; tests (test_api.py)
- 2026-12-03: LSTM and PatchTST (PyTorch), /ml/capabilities, model-wise comparison, loss curves; GEO vs MEO page; consolidated PDF; SVG chart export; NTRIP sources (encrypted creds or env secrets), sourcetable fetch/parse/classify (v2→v1 fallback), backend NTRIP sessions with reconnect, RTCM framing/CRC/decoding, SSR extraction and storage, GNSS live monitor; Learning Guide (12 chapters, glossary, search, explain-term); Start-Here intro tour; reduced-motion CSS; README
- Verified: test_api 59/59, test_rtcm 5/5, live test_gnss_live 13/13 (RTK2go AGROORSOLIC decoded, BKG 401 handled)
- 2026-12-03 (iter 3): shared chronological test block across all models and lag counts (split on observations, test_block_id) + "Train all models" button + fair-comparison note; Live SSR vs historical panel (/api/gnss/ssr/series, mm→m); Faculty Demo Mode (/demo, ticks from /api/demo/status). test_api 62/62

## Backlog
- P1: Live SSR verification with BKG credentials (SSRA00BKG0 / IGS03); apply SSR to broadcast ephemeris
- P1: Evaluate all models on a common test block (same lags)
- P2: Continuous real-time prediction, online retraining, rolling forecasts (future scope)
- P2: Minor UI labels (Evaluation "RF" headers, prediction chart subtitle), distinct X/Y/Z colours
