"""Run with python -m backend.app from the repository root."""
import json
import logging
import os
import secrets
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import joblib
import pandas as pd
from flask import Flask, jsonify, request, session
from flask_cors import CORS
from werkzeug.exceptions import HTTPException
from werkzeug.utils import secure_filename
from backend.config import Config
from backend.services.storage import folder, identifier, read_json, save_dataset, write_json, delete_dataset
from backend.services.preprocessing import preprocess, inspect_csv
from backend.services.analysis import analyze
from backend.services.training import available_models, train, forecast
from backend.utils.validation import ApiError


def create_app(test_config=None):
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)
    root = app.config['DATA_ROOT']
    root.mkdir(parents=True, exist_ok=True)
    key_file = root / '.session-key'
    if not key_file.exists():
        try:
            with key_file.open('xb') as stream:
                stream.write(secrets.token_bytes(32))
            key_file.chmod(0o600)
        except FileExistsError:
            pass
    app.secret_key = os.environ.get('NAVAI_SECRET_KEY') or key_file.read_bytes()
    CORS(app, origins=app.config['CORS_ORIGINS'], supports_credentials=True)
    executor = ThreadPoolExecutor(max_workers=1)
    busy = threading.Lock()

    def owner():
        if 'owner' not in session:
            session['owner'] = uuid.uuid4().hex
            session.permanent = True
        return session['owner']

    def body():
        value = request.get_json(silent=True)
        if not isinstance(value, dict):
            raise ApiError('Expected a JSON object.')
        return value

    def dataset_path(options):
        return folder(root, owner(), options.get('dataset_id'))

    def read_dataset(path):
        return pd.read_csv(path / 'normalized.csv', dtype={'satellite': str}), read_json(path / 'metadata.json')

    def models(path):
        return [read_json(p) for p in sorted(path.glob('*.json')) if len(p.stem) == 32]

    @app.before_request
    def origin_check():
        if request.method in ('POST', 'DELETE', 'PUT', 'PATCH'):
            origin = request.headers.get('Origin')
            if origin and origin not in app.config['CORS_ORIGINS']:
                raise ApiError('This website origin is not permitted.', 403)

    @app.after_request
    def headers(response):
        response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        return response

    @app.errorhandler(ApiError)
    def invalid(error):
        return jsonify(error=str(error)), error.status

    @app.errorhandler(HTTPException)
    def http_error(error):
        return jsonify(error='Upload exceeds 10 MB.' if error.code == 413 else error.description), error.code

    @app.errorhandler(Exception)
    def unexpected(error):
        logging.exception('Python service error')
        return jsonify(error='Processing failed. Check the Python service logs; no internal details are exposed.'), 500

    @app.get('/api/health')
    def health():
        owner()
        return jsonify(status='online', models=available_models())

    @app.post('/api/inspect')
    def inspect():
        f = request.files.get('file')
        if not f or not f.filename or not f.filename.lower().endswith('.csv'):
            raise ApiError('Choose a CSV file.')
        raw = f.read()
        frame, columns, mapping = inspect_csv(raw, app.config['MAX_ROWS'])
        preview = frame.head(5).astype(object).where(pd.notna(frame.head(5)), None).to_dict('records')
        return jsonify(columns=columns, mapping=mapping, total_rows=len(frame), preview=preview)

    @app.post('/api/upload')
    def upload():
        f = request.files.get('file')
        if not f or not f.filename or not f.filename.lower().endswith('.csv'):
            raise ApiError('Choose a CSV file.')
        try:
            options = json.loads(request.form.get('options', '{}'))
        except ValueError:
            raise ApiError('Upload options must be valid JSON.')
        if not isinstance(options, dict):
            raise ApiError('Upload options must be an object.')
        parent = root / owner()
        if parent.exists() and len(list(parent.glob('*/metadata.json'))) >= app.config['MAX_DATASETS']:
            raise ApiError('Remove an existing dataset before uploading another.', 429)
        total_bytes = sum(p.stat().st_size for p in root.rglob('*') if p.is_file())
        if total_bytes > 1024**3:
            raise ApiError('Storage capacity reached. Remove datasets or increase service storage.', 507)
        raw = f.read()
        frame, metadata = preprocess(raw, options, app.config['MAX_ROWS'])
        metadata.update(name=secure_filename(f.filename)[:180] or 'dataset.csv', size=len(raw), uploaded_at=datetime.now(timezone.utc).isoformat())
        saved = save_dataset(root, owner(), frame, metadata, raw)
        return jsonify(dataset=saved), 201

    @app.get('/api/datasets')
    def datasets():
        parent = root / owner()
        return jsonify(datasets=[read_json(p) for p in sorted(parent.glob('*/metadata.json'))], active_id=session.get('active_dataset_id'), active_satellite=session.get('active_satellite'))

    @app.delete('/api/datasets/<dataset_id>')
    def remove(dataset_id):
        if busy.locked():
            raise ApiError('Wait for training to finish before removing datasets.', 409)
        delete_dataset(folder(root, owner(), dataset_id))
        return jsonify(status='removed')

    @app.post('/api/analyze')
    def analysis():
        options = body()
        path = dataset_path(options)
        frame, metadata = read_dataset(path)
        result = analyze(frame, metadata, options.get('satellite'))
        write_json(path / 'analysis.json', result)
        session['active_dataset_id'] = metadata['id']
        session['active_satellite'] = options.get('satellite')
        return jsonify(result)

    @app.post('/api/train')
    def training():
        options = body()
        path = dataset_path(options)
        frame, metadata = read_dataset(path)
        if not busy.acquire(blocking=False):
            raise ApiError('Another training job is running. Retry after it completes.', 409)
        job = uuid.uuid4().hex
        job_path = path / f'job-{job}.json'
        write_json(job_path, dict(id=job, status='training'))
        def work():
            try:
                result = train(frame, metadata, options, path)
                write_json(job_path, dict(id=job, status='trained', result=result))
            except ApiError as error:
                write_json(job_path, dict(id=job, status='failed', error=str(error)))
            except Exception:
                logging.exception('Training failed')
                write_json(job_path, dict(id=job, status='failed', error='Training failed. Check the Python service logs.'))
            finally:
                busy.release()
        executor.submit(work)
        return jsonify(id=job, status='training'), 202

    @app.get('/api/jobs/<job_id>')
    def job_status(job_id):
        path = dataset_path(request.args)
        result = read_json(path / f'job-{identifier(job_id)}.json')
        if not result:
            raise ApiError('Training job not found.', 404)
        return jsonify(result)

    @app.post('/api/predict')
    def predict():
        options = body()
        path = dataset_path(options)
        model_id = identifier(options.get('model_id'))
        artifact_path = path / f'{model_id}.joblib'
        if not artifact_path.exists():
            raise ApiError('Train the selected model first.', 409)
        frame, metadata = read_dataset(path)
        artifact = joblib.load(artifact_path)  # only internally created files; users cannot upload artifacts
        result = forecast(frame, metadata, artifact, options.get('horizon', 14))
        write_json(path / f'prediction-{model_id}.json', result)
        return jsonify(result)

    @app.get('/api/metrics')
    def metrics():
        path = dataset_path(request.args)
        return jsonify(models=models(path))

    @app.get('/api/results')
    def results():
        path = dataset_path(request.args)
        return jsonify(dataset=read_json(path / 'metadata.json'), analysis=read_json(path / 'analysis.json'),
                       models=models(path), predictions=[read_json(p) for p in sorted(path.glob('prediction-*.json'))])

    @app.route('/api/preferences', methods=['GET', 'POST'])
    def preferences():
        options = request.args if request.method == 'GET' else body()
        path = dataset_path(options)
        defaults = dict(clockWarn=2.5, clockCrit=3.2, orbitWarn=2., orbitCrit=2.4, xWarn=2., xCrit=3., yWarn=2., yCrit=3., zWarn=2., zCrit=3.)
        if request.method == 'GET':
            return jsonify(read_json(path / 'preferences.json', {'thresholds': defaults, 'acknowledged': []}))
        thresholds, acknowledged = options.get('thresholds'), options.get('acknowledged')
        import math
        if not isinstance(thresholds, dict) or set(thresholds) != set(defaults):
            raise ApiError('Supply all warning and critical thresholds.')
        for p in ('clock', 'orbit', 'x', 'y', 'z'):
            w, c = thresholds[p+'Warn'], thresholds[p+'Crit']
            if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in (w,c)) or not 0 <= w < c:
                raise ApiError('Critical thresholds must exceed finite, non-negative warning thresholds.')
        if not isinstance(acknowledged, list) or len(acknowledged) > 10000 or any(not isinstance(v, str) or len(v) > 200 for v in acknowledged):
            raise ApiError('Invalid acknowledged alert list.')
        write_json(path / 'preferences.json', {'thresholds': thresholds, 'acknowledged': acknowledged})
        return jsonify(status='saved')

    return app

if __name__ == '__main__':
    create_app().run(host='127.0.0.1', port=int(os.environ.get('PORT', '5001')), debug=False)
