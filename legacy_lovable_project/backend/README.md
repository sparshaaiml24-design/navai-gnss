# NavAI Python service

This standalone service performs actual CSV preprocessing, analysis, model training and prediction. It is not executed by the Lovable website host. See the root README for architecture, API contracts, scientific limitations, dataset mapping, test results and production setup.

## Run from the repository root

```sh
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install -r backend/requirements.txt
# Optional LSTM / PatchTST-style training
python3 -m pip install -r backend/requirements-ml.txt
NAVAI_DATA_ROOT=/tmp/navai-local-data PYTHONDONTWRITEBYTECODE=1 python3 -m backend.app
```

Default port: 5001. `/tmp` data is temporary; production requires persistent disk. Configure NAVAI_SECRET_KEY securely in your host, NAVAI_CORS_ORIGINS with exact allowed origins, and NAVAI_HTTPS=1 behind HTTPS. Do not store secret values in source.

For a production host:

```sh
gunicorn --workers 1 --threads 4 --bind 0.0.0.0:5001 'backend.app:create_app()'
```

One worker maintains a coherent in-process training lock. Broad multi-user deployments need a durable job queue, rate limiting and additional host-level security/resource controls. Do not use the development server publicly.

## Tests

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest backend.tests.test_workflow -v
```

Neural tests require PyTorch. All test fixtures are synthetic and identified as such; real CSV verification is described separately in the root README.

## Storage

`NAVAI_DATA_ROOT/<session-owner>/<dataset-id>/` contains uploaded/normalized CSVs, metadata, analysis JSON, saved Joblib artifacts, training jobs, forecasts and alert preferences. A private `.session-key` file is created in DATA_ROOT only when NAVAI_SECRET_KEY is absent. Keep storage/key backed up and never commit them. Expiring a browser session removes its ability to access the old owner folder; this version has no account ownership recovery.
