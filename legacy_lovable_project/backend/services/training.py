import importlib.util
import uuid
from datetime import datetime, timezone
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.preprocessing import StandardScaler
from backend.services.analysis import analyze, select_series
from backend.services.storage import write_json
from backend.utils.validation import ApiError, integer


def available_models():
    neural = importlib.util.find_spec('torch') is not None
    return [dict(id='rf', name='Random Forest', available=True),
            dict(id='lstm', name='LSTM', available=neural),
            dict(id='patchtst', name='PatchTST-style (from scratch)', available=neural)]


def score(actual, predicted):
    return dict(mae=float(mean_absolute_error(actual, predicted)), rmse=float(np.sqrt(mean_squared_error(actual, predicted))),
                r2=float(r2_score(actual, predicted)) if len(actual) >= 2 and np.var(actual) > 0 else None)


def features(values, lags, start, stop):
    return np.asarray([values[i-lags:i] for i in range(start, stop)]), values[start:stop]


def prepare_training(frame, parameter, seconds=None):
    if seconds is None:
        return frame
    seconds = integer(seconds, 60, 86400, 'Resampling interval (seconds)')
    data = frame[['date', parameter]].copy()
    data['date'] = pd.to_datetime(data['date'], utc=True)
    if (data['date'].max() - data['date'].min()).total_seconds() / seconds > 100_000:
        raise ApiError('Selected regularisation would exceed 100,000 bins. Choose a larger interval or a shorter dataset.')
    # Each bin uses only observations at/before its label. Forward fill uses past values only.
    data = data.set_index('date').resample(f'{seconds}s', closed='right', label='right').mean()
    data[parameter] = data[parameter].ffill(limit=1)
    valid = data[parameter].notna()
    groups = (~valid).cumsum()
    counts = data[valid].groupby(groups[valid]).size()
    if counts.empty:
        raise ApiError('No contiguous observations remain after the selected regularisation.')
    segment = data[valid & (groups == counts.idxmax())].reset_index()
    segment['date'] = segment['date'].dt.strftime('%Y-%m-%dT%H:%M:%SZ')
    return segment


def predict_values(artifact, x):
    if artifact['kind'] == 'rf':
        return artifact['model'].predict(x)
    from backend.models.neural import predict_neural
    scaled = artifact['scaler'].transform(np.asarray(x).reshape(-1, 1)).reshape(np.asarray(x).shape)
    prediction = predict_neural(artifact['model'], scaled)
    return artifact['scaler'].inverse_transform(prediction.reshape(-1, 1)).ravel()


def train(frame, metadata, options, path):
    p, kind, satellite = options.get('parameter'), options.get('model'), options.get('satellite')
    if p not in metadata['parameters']:
        raise ApiError('Selected error parameter is unavailable.')
    if kind not in ('rf', 'lstm', 'patchtst'):
        raise ApiError('Unknown model.')
    if not next(m for m in available_models() if m['id'] == kind)['available']:
        raise ApiError('Install the optional PyTorch dependencies to train this model.', 503)
    lags = integer(options.get('lags', 12), 4, 48, 'Lag count')
    epochs = integer(options.get('epochs', 40), 1, 150, 'Epoch count')
    frame = select_series(frame, satellite)
    frame = prepare_training(frame, p, options.get('resample_seconds'))
    series_metadata = {**metadata, 'parameters': [p]}
    analysis = analyze(frame, series_metadata)
    if not analysis['regular']:
        raise ApiError('Training requires regular timestamps. Resolve gaps explicitly; no automatic resampling is performed.')
    values = frame[p].to_numpy(dtype=float)
    if not np.isfinite(values).all():
        raise ApiError('Selected series has missing values. Supply complete observations; values are not silently imputed.')
    n = len(values)
    if n > 5000:
        raise ApiError('This initial service supports up to 5,000 modelling observations per training job. Upload a shorter series or choose a larger explicit bin interval.')
    train_end, validation_end = int(n * 0.6), int(n * 0.8)
    if train_end - lags < 20 or validation_end - train_end < 5 or n - validation_end < 5:
        raise ApiError('Insufficient history: need at least 20 training windows and 5 validation/test observations.')
    x, y = features(values, lags, lags, train_end)
    vx, vy = features(values, lags, train_end, validation_end)
    tx, actual = features(values, lags, validation_end, n)
    artifact = dict(kind=kind, parameter=p, satellite=satellite, lags=lags, frequency_seconds=analysis['frequency_seconds'], frame=frame)
    if kind == 'rf':
        candidates = []
        for depth in (4, 8, None):
            model = RandomForestRegressor(n_estimators=100, max_depth=depth, min_samples_leaf=2, random_state=42, n_jobs=1)
            model.fit(x, y)
            candidates.append((mean_squared_error(vy, model.predict(vx)), model))
        artifact['model'] = min(candidates, key=lambda pair: pair[0])[1]
    else:
        from backend.models.neural import fit_neural
        scaler = StandardScaler().fit(values[:train_end].reshape(-1, 1))
        sx = scaler.transform(x.reshape(-1, 1)).reshape(x.shape)
        sy = scaler.transform(y.reshape(-1, 1)).ravel()
        svx = scaler.transform(vx.reshape(-1, 1)).reshape(vx.shape)
        svy = scaler.transform(vy.reshape(-1, 1)).ravel()
        artifact['scaler'] = scaler
        artifact['model'] = fit_neural(kind, sx, sy, svx, svy, epochs)
    predicted = predict_values(artifact, tx)
    if not np.isfinite(predicted).all():
        raise ApiError('Training produced non-finite predictions. No trained artifact was saved.')
    model_id = uuid.uuid4().hex
    now = datetime.now(timezone.utc).isoformat()
    result = dict(id=model_id, dataset_id=metadata['id'], parameter=p, model=kind, satellite=satellite,
                  status='trained', trained_at=now, lags=lags, train_observations=train_end,
                  train_windows=len(y), validation_observations=len(vy), test_observations=len(actual),
                  test_start=str(frame.iloc[validation_end]['date']), metrics=score(actual, predicted),
                  history=[dict(date=str(d), value=float(v)) for d, v in zip(frame['date'], values)],
                  evaluation=[dict(date=str(d), actual=float(a), predicted=float(b)) for d, a, b in zip(frame['date'].iloc[validation_end:], actual, predicted)],
                  evaluation_protocol='Chronological 60/20/20; rolling one-step test using only prior observations.',
                  resample_seconds=options.get('resample_seconds'), training_start=str(frame.iloc[0]['date']), training_end=str(frame.iloc[-1]['date']),
                  preprocessing='Unchanged regular observations' if options.get('resample_seconds') is None else 'Explicit bin means, past-only forward fill (one bin maximum), longest contiguous segment',
                  forecast_protocol='Recursive multi-step forecast from the modelling segment’s last observation; evaluation model retained, not refit on test data.')
    artifact['result'] = result
    joblib.dump(artifact, path / f'{model_id}.joblib')
    write_json(path / f'{model_id}.json', result)
    return result


def forecast(frame, metadata, artifact, horizon):
    horizon = integer(horizon, 1, 120, 'Horizon')
    frame = artifact['frame']
    analysis = analyze(frame, {**metadata, 'parameters': [artifact['parameter']]})
    if not analysis['regular'] or analysis['frequency_seconds'] != artifact['frequency_seconds']:
        raise ApiError('Sampling frequency no longer matches the trained model.')
    values = frame[artifact['parameter']].to_numpy(dtype=float).tolist()
    if not np.isfinite(values).all():
        raise ApiError('Forecast input contains missing values.')
    last = pd.to_datetime(frame['date'].iloc[-1], utc=True)
    rows = []
    for i in range(horizon):
        value = float(predict_values(artifact, np.asarray([values[-artifact['lags']:]]))[0])
        if not np.isfinite(value):
            raise ApiError('Forecast is non-finite; prediction was not saved.')
        values.append(value)
        date = last + pd.Timedelta(seconds=artifact['frequency_seconds'] * (i + 1))
        rows.append(dict(date=date.strftime('%Y-%m-%dT%H:%M:%SZ'), value=value))
    return dict(dataset_id=metadata['id'], model_id=artifact['result']['id'], model=artifact['kind'], parameter=artifact['parameter'],
                satellite=artifact['satellite'], horizon=horizon, frequency_seconds=artifact['frequency_seconds'],
                generated_at=datetime.now(timezone.utc).isoformat(), rows=rows)
