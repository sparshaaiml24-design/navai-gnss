import numpy as np
import pandas as pd

from navai.preprocessing import LABELS


def frame_of(rows):
    df = pd.DataFrame(rows)
    df["date"] = pd.to_datetime(df["date"], utc=True)
    return df.sort_values("date").reset_index(drop=True)


def stats(values: pd.Series, dates: pd.Series):
    mask = values.notna()
    v, d = values[mask].astype(float), dates[mask]
    if v.empty:
        return None
    out = dict(count=int(len(v)), min=float(v.min()), max=float(v.max()), mean=float(v.mean()),
               std=float(v.std(ddof=1)) if len(v) > 1 else 0.0, median=float(v.median()),
               rms=float(np.sqrt((v ** 2).mean())), mean_abs=float(v.abs().mean()),
               min_at=d.iloc[int(np.argmin(v.values))].isoformat(), max_at=d.iloc[int(np.argmax(v.values))].isoformat())
    if len(v) >= 3:
        hours = (d - d.iloc[0]).dt.total_seconds().values / 3600.0
        if np.ptp(hours) > 0:
            slope, intercept = np.polyfit(hours, v.values, 1)
            fitted = slope * hours + intercept
            ss_res = float(((v.values - fitted) ** 2).sum())
            ss_tot = float(((v.values - v.values.mean()) ** 2).sum())
            out["trend"] = dict(slope_per_hour=float(slope), slope_per_day=float(slope * 24), intercept=float(intercept),
                                r2=float(1 - ss_res / ss_tot) if ss_tot > 0 else None,
                                direction="increasing" if slope > 0 else "decreasing" if slope < 0 else "flat")
    med = float(v.median())
    mad = float((v - med).abs().median())
    out["outliers"] = int(((v - med).abs() > 5 * 1.4826 * mad).sum()) if mad > 0 else 0
    return out


def series_payload(df, params, window=5):
    rows = []
    rolling = {p: df[p].rolling(window, min_periods=1).mean() for p in params if p in df}
    for i in range(len(df)):
        r = {"date": df["date"].iloc[i].strftime("%Y-%m-%dT%H:%M:%SZ")}
        for p in params:
            if p in df:
                val = df[p].iloc[i]
                r[p] = None if pd.isna(val) else float(val)
                r[p + "_rolling"] = None if pd.isna(rolling[p].iloc[i]) else float(rolling[p].iloc[i])
        rows.append(r)
    return rows


def analyze(dataset, kind):
    df = frame_of(dataset["rows"])
    meta = dataset["meta"]
    params = ["clock"] if kind == "clock" else [p for p in ("x", "y", "z", "orbit") if p in meta["parameters"]]
    available = [p for p in params if p in meta["parameters"]]
    unavailable = [p for p in params if p not in meta["parameters"]]
    if kind == "ephemeris":
        unavailable = [p for p in ("x", "y", "z", "orbit") if p not in meta["parameters"]]
    return dict(dataset_id=dataset["id"], dataset_name=dataset["name"], orbit_type=meta["orbit_type"], kind=kind,
                parameters=available, unavailable=unavailable,
                labels={p: LABELS[p] for p in available}, units={p: meta["units"].get(p) for p in available},
                statistics={p: stats(df[p], df["date"]) for p in available},
                rows=series_payload(df, available), intervals=meta["intervals"],
                source_columns={p: meta["mapping"].get(p) for p in available if p in meta["mapping"]},
                formula="sqrt(X_error² + Y_error² + Z_error²)" if "orbit" in available else None,
                start=meta["start"], end=meta["end"], warnings=meta["warnings"])
