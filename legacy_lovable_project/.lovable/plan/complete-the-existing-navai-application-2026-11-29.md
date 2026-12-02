# Complete the existing NavAI application

## Inspection findings

- All seven pages already exist: Mission Overview, Upload Dataset, Clock Error Analysis, Ephemeris Error Analysis, AI Predictions, Alerts & Monitoring and About NavAI.
- The current sidebar, branding, dark aerospace theme and Recharts graphs will be preserved.
- Upload currently parses CSVs in the browser and keeps one dataset in memory. It requires all error columns and does not validate timestamps, sort records or detect duplicates.
- Analysis reads uploaded errors, but some wording incorrectly implies raw-versus-modelled differencing and live monitoring. The overview invents a satellite count for uploaded files.
- Predictions and comparison metrics use a simulated trend calculation, not trained Random Forest, LSTM or PatchTST models.
- Alerts cover clock and combined orbit errors only, with no predicted-alert distinction.
- No Python backend, model implementations, checkpoints or real GEO/MEO CSVs are currently present. Existing automated coverage is a routing test.

## 1. Python service and safe storage

Create the requested `/backend` directory with Flask, Flask-CORS, Pandas, NumPy, Scikit-learn, Matplotlib and Joblib, plus optional PyTorch dependencies for neural models.

Implement health, upload, analyze, train, predict, metrics and results endpoints, alongside dataset listing/deletion and training-job status endpoints needed by the interface. Store CSVs, normalized data, analysis output and trained artifacts under opaque dataset identifiers. Apply upload/row limits, input validation, restricted CORS, access checks and safe errors without exposing file paths. Keep training bounded and report progress rather than leaving the page apparently frozen.

No application database is planned: Python owns dataset files, model artifacts and result storage. Enable Lovable Cloud for website-side backend integration where required by the platform; do not use it as a replacement for Python analysis or training, or introduce database tables unnecessarily.

## 2. Honest GEO/MEO preprocessing and analysis

- Add orbit-type selection, dataset selection and explicit column mapping to the existing upload page. Detect familiar column names but let users confirm unfamiliar MEO mappings.
- Parse timestamps, sort chronologically, report missing/invalid values and duplicates, and expose preview/statistics. Flag conflicting observations at the same timestamp instead of arbitrarily merging different satellites.
- Preserve satellite identifiers and units only when supplied or explicitly confirmed. If multiple satellites occur, isolate a selected series rather than mixing them for training.
- Support available error parameters independently; do not require absent X/Y/Z measurements or fill them with invented values.
- Use precomputed error columns when supplied. For raw/modelled pairs with matching units, compute uploaded minus modelled values and report the provenance.
- Return minimum, maximum, mean and standard deviation for available parameters. Compute 3D error only where all three position components exist with compatible units.
- Detect sampling frequency and gaps. Irregular observations remain irregular unless the user explicitly chooses an appropriate preprocessing policy.

## 3. Genuine training and forecasts

- Start with a working Random Forest on lagged observations, saved with Joblib.
- Implement a scaled LSTM and a clearly labelled, newly trained PatchTST-style patch transformer using PyTorch. There are no existing checkpoints to reuse; never label either as pretrained. If PyTorch is unavailable, show these models as unavailable and retain the working Random Forest alternative.
- Use chronological train/validation/test boundaries, training-only scaler fitting and identical eligible test targets across comparable models. Prevent future observations from entering training or preprocessing.
- Report training/test observation counts and genuine MAE, RMSE and R², including undefined R² where appropriate. Keep held-out actual-versus-predicted results separate from forecasts made after final fitting.
- Generate timestamped forecasts only for a supported regular series. Express horizon in observations and display the corresponding duration; do not assume daily or 15-minute spacing.
- Handle insufficient history, missing parameters, irregular frequency and failed training with explicit errors. Mark a model trained only after its artifact and evaluation have been saved successfully.

## 4. Connect every existing page

Create one typed API service using `VITE_API_BASE_URL` and extend the shared NavAI state to track active dataset, analysis, training and prediction results.

- **Mission Overview:** real dataset summaries, real processing/training/connection status and recent results; unknown satellite count stays unknown.
- **Upload Dataset:** upload the actual CSV to Python, inspect mappings, display preprocessing warnings and previews, select or remove datasets.
- **Clock/Ephemeris:** retrieve Python analysis, retain current graphs/date controls and show unavailable-parameter states. Attach genuine forecasts only when they exist for the selected dataset and parameter.
- **AI Predictions:** select orbit/dataset, parameter, model and supported horizon; train, generate forecasts and show historical/future lines, held-out comparisons, metrics, training counts and prediction time. Provide metric information tooltips and a real model comparison chart.
- **Alerts:** configure warning/critical thresholds for clock, X, Y, Z and 3D; distinguish actual and predicted alerts, retain filtering and acknowledgement, and validate threshold ordering. Use magnitude for signed error thresholds and label that interpretation.
- **About:** accurate implemented capabilities and limitations.

Retain explicitly labelled demo mode, isolated from genuine uploads and training. Failed backend calls must not silently switch the user back to demo data. Add loading, success, error and empty states without changing the overall layout. Give every content page complete, distinct NavAI metadata.

## 5. Verification and documentation

Add Python tests for preprocessing, provenance, partial components, frequency, chronological splits, scaler isolation, real model training/metrics, file access/deletion and alert rules. Add focused frontend tests for dataset isolation, API failures and threshold behavior.

Run the existing routing test and new focused tests. Exercise the complete upload → analyze → train Random Forest → predict → read results → trigger alerts workflow through the browser and API, plus invalid CSV and backend-offline states. Check desktop/mobile layouts. Neural models receive small actual training tests when dependencies are available.

Use clearly identified synthetic fixtures for automated tests, not as real scientific evidence. Verification with your actual GEO/MEO files remains pending until you supply them; do not claim it passed beforehand.

Replace the current README with installation/run commands, architecture, dataset mapping, API contracts, training/prediction instructions, metric interpretation, a test checklist, limitations and future enhancements. Include a backend README and environment examples without secrets. Summarize implemented files, verified flows and remaining setup.

## Deployment and information needed from you

The Lovable website host cannot run Flask or PyTorch directly. The Python service can be built and tested here, but publishing the website does **not** deploy Python. Production needs a separate Python host with persistent disk, HTTPS, sufficient training resources and the website origin allowed by CORS. Configure its URL as `VITE_API_BASE_URL` before publishing.

Your real GEO and MEO CSVs are requested so their actual column structures, units and sampling can be verified. Until then, implement general mappings and test fixtures; make no claims about your unseen files.

## Technical structure

```text
backend/
  app.py, config.py, requirements.txt, requirements-ml.txt
  services/     preprocessing, analysis, training, prediction, storage
  models/       Random Forest, LSTM, patch transformer implementations
  utils/        validation and error handling
  tests/        API and scientific-integrity tests
  data/, uploads/, outputs/   runtime files (excluded from source control)
src/lib/
  navai-api.ts   centralized Flask API contract
  navai-store.tsx   shared dataset/result state
src/routes/     retain and extend the existing seven pages
```

Keep the existing TanStack Start application and Recharts components. Do not attempt to launch Python from website server functions. Record implementation architecture in `AGENTS.md` and keep the completion roadmap updated.