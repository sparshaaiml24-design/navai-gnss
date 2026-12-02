import numpy as np
import pandas as pd
from backend.utils.validation import ApiError


def select_series(frame, satellite=None):
    if 'satellite' in frame:
        ids = frame['satellite'].dropna().astype(str).unique()
        if len(ids) > 1 and not satellite:
            raise ApiError('Select a satellite before analysis or training.')
        if satellite:
            frame = frame[frame['satellite'].astype(str) == satellite]
        if frame.empty:
            raise ApiError('Selected satellite has no observations.')
    return frame


def analyze(frame, metadata, satellite=None):
    frame = select_series(frame, satellite)
    dates = pd.to_datetime(frame['date'], utc=True)
    deltas = dates.diff().dropna().dt.total_seconds()
    regular = bool(len(deltas) > 0 and deltas.nunique() == 1 and deltas.iloc[0] > 0)
    frequency = float(deltas.iloc[0]) if regular else None
    summaries = {}
    for p in metadata['parameters']:
        values = frame[p].dropna()
        summaries[p] = dict(count=len(values), avg=float(values.mean()), min=float(values.min()), max=float(values.max()),
                            std=float(values.std(ddof=0))) if len(values) else None
    rows = frame.where(pd.notna(frame), None).to_dict('records')
    # Float columns still contain NaN after where(); serialize explicit nulls.
    rows = [{k: None if isinstance(v, float) and not np.isfinite(v) else v for k, v in r.items()} for r in rows]
    return dict(dataset_id=metadata['id'], satellite=satellite, rows=rows, statistics=summaries,
                frequency_seconds=frequency, regular=regular,
                warnings=metadata['warnings'] + ([] if regular else ['Irregular timestamps: future timestamped forecasting is unavailable.']))
