"""Random Forest forecasting with chronological splits and a persistence baseline."""
import io
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from navai.analysis import frame_of
from navai.preprocessing import DataError, LABELS

MODELS = {"random_forest": "RandomForestRegressor (scikit-learn)", "lstm": "LSTM (PyTorch)", "patchtst": "PatchTST-style Transformer (PyTorch)"}

MIN_TRAIN, MIN_VAL, MIN_TEST = 20, 5, 5
GRID = [dict(max_depth=d, min_samples_leaf=l) for d in (3, 5, 8, None) for l in (1, 3)]


def metrics(actual, predicted):
    actual, predicted = np.asarray(actual, float), np.asarray(predicted, float)
    r2 = float(r2_score(actual, predicted)) if len(actual) >= 2 and np.var(actual) > 0 else None
    return dict(mae=float(mean_absolute_error(actual, predicted)),
                rmse=float(np.sqrt(mean_squared_error(actual, predicted))), r2=r2, n=int(len(actual)))


def feature_names(lags, time_features):
    names = [f"lag_{k}" for k in range(1, lags + 1)] + ["lag_mean", "lag_std", "dt_to_target_h", "mean_dt_lags_h"]
    return names + (["hour_sin", "hour_cos"] if time_features else [])


def make_row(values, times, target_time, lags, time_features):
    """Features for one target from the previous `lags` values (oldest→newest) and their timestamps (s)."""
    hist = np.asarray(values[-lags:], float)
    t = np.asarray(times[-lags:], float)
    row = list(hist[::-1]) + [hist.mean(), hist.std(), (target_time - t[-1]) / 3600.0,
                              (np.diff(t).mean() / 3600.0) if lags > 1 else 0.0]
    if time_features:
        hour = (target_time % 86400) / 3600.0
        row += [np.sin(2 * np.pi * hour / 24), np.cos(2 * np.pi * hour / 24)]
    return row


def build(values, times, lags, time_features):
    x, y = [], []
    for i in range(lags, len(values)):
        x.append(make_row(values[i - lags:i], times[i - lags:i], times[i], lags, time_features))
        y.append(values[i])
    return np.asarray(x), np.asarray(y)


def train(dataset, parameter, lags=6, time_features=True, n_estimators=200, model_type="random_forest"):
    if model_type not in MODELS:
        raise DataError(f"Unknown model '{model_type}'.")
    meta = dataset["meta"]
    if parameter not in meta["parameters"]:
        raise DataError(f"Parameter '{parameter}' is not available in this dataset.")
    if not isinstance(lags, int) or not 2 <= lags <= 24:
        raise DataError("Lag count must be an integer between 2 and 24.")
    df = frame_of(dataset["rows"])[["date", parameter]].dropna().reset_index(drop=True)
    values = df[parameter].to_numpy(float)
    times = (df["date"] - pd.Timestamp(0, tz="UTC")).dt.total_seconds().to_numpy(float)
    x, y = build(values, times, lags, time_features)
    n = len(y)
    # Split on observations (not windows) so every model/lag count shares the same validation and test targets.
    n_obs = len(values)
    n_test = n_val = int(round(n_obs * 0.15))
    n_train = n - n_val - n_test
    if n_train < MIN_TRAIN or n_val < MIN_VAL or n_test < MIN_TEST:
        raise DataError(f"Insufficient observations for reliable chronological training: {len(values)} valid '{parameter}' observations give "
                        f"{n} lag windows (lags={lags}) → {n_train} train / {n_val} validation / {n_test} test. Required at least "
                        f"{MIN_TRAIN}/{MIN_VAL}/{MIN_TEST}. Reduce the lag count or upload a longer dataset.")
    sl_tr, sl_va, sl_te = slice(0, n_train), slice(n_train, n_train + n_val), slice(n_train + n_val, n)
    target_dates = df["date"].iloc[lags:].reset_index(drop=True)

    base_pred = x[sl_te][:, 0]  # persistence: next value = previous observed value
    val_base = metrics(y[sl_va], x[sl_va][:, 0])
    extra = {}
    if model_type == "random_forest":
        search = []
        for params in GRID:
            model = RandomForestRegressor(n_estimators=n_estimators, random_state=42, n_jobs=1, **params)
            model.fit(x[sl_tr], y[sl_tr])
            search.append((float(np.sqrt(mean_squared_error(y[sl_va], model.predict(x[sl_va])))), params))
        best_rmse, best = min(search, key=lambda s: s[0])
        val_model = RandomForestRegressor(n_estimators=n_estimators, random_state=42, n_jobs=1, **best).fit(x[sl_tr], y[sl_tr])
        val_rf = metrics(y[sl_va], val_model.predict(x[sl_va]))
        model = RandomForestRegressor(n_estimators=n_estimators, random_state=42, n_jobs=1, **best)
        model.fit(np.vstack([x[sl_tr], x[sl_va]]), np.concatenate([y[sl_tr], y[sl_va]]))
        rf_pred = model.predict(x[sl_te])
        names = feature_names(lags, time_features)
        importances = sorted(({"feature": f, "importance": float(v)} for f, v in zip(names, model.feature_importances_)), key=lambda r: -r["importance"])
        hyper = {k: v for k, v in best.items()}
        validation_search = [dict(params={k: v for k, v in p.items()}, val_rmse=r) for r, p in search]
        protocol = ("Hyper-parameters chosen on the validation block (model fit on train only). Final model refit on train+validation and "
                    "evaluated once on the untouched test block with one-step-ahead predictions using only earlier observations.")
        artifact = dict(model_type=model_type, model=model, parameter=parameter, lags=lags, time_features=time_features, features=names)
    else:
        from navai import deep
        try:
            out = deep.fit(values, times, lags, n_train, n_val, model_type)
        except ValueError as exc:
            raise DataError(str(exc))
        rf_pred = out["test_pred"]
        val_rf = metrics(y[sl_va], out["val_pred"])
        names = ["value (standardised with train-only mean/std)", "gap to next observation (h, / train median gap)"]
        importances, validation_search = [], []
        hyper = {"epochs_run": out["epochs_run"], "best_epoch": out["best_epoch"], "trainable_parameters": out["parameters"],
                 "optimizer": "Adam lr=3e-3 wd=1e-4", "early_stopping_patience": 40}
        extra = {"loss_curve": out["loss_curve"]}
        protocol = ("Scaler fitted on training observations only. Network trained on the training block; the validation block is used only for "
                    "early stopping (best epoch restored). Evaluated once on the untouched test block with one-step-ahead predictions.")
        artifact = dict(model_type=model_type, state_dict=out["state_dict"], scaler=out["scaler"], parameter=parameter, lags=lags, features=names)
    rf_m, base_m = metrics(y[sl_te], rf_pred), metrics(y[sl_te], base_pred)
    better = rf_m["rmse"] < base_m["rmse"]
    skill = 1 - rf_m["rmse"] / base_m["rmse"] if base_m["rmse"] > 0 else None

    def segment(sl):
        return dict(observations=int(sl.stop - sl.start), start=target_dates.iloc[sl.start].isoformat(), end=target_dates.iloc[sl.stop - 1].isoformat())

    evaluation = [dict(date=target_dates.iloc[n_train + n_val + i].strftime("%Y-%m-%dT%H:%M:%SZ"), actual=float(y[sl_te][i]),
                       predicted=float(rf_pred[i]), baseline=float(base_pred[i])) for i in range(n_test)]
    fit_rows = [dict(date=target_dates.iloc[i].strftime("%Y-%m-%dT%H:%M:%SZ"), actual=float(y[i]),
                     split="train" if i < n_train else "validation" if i < n_train + n_val else "test") for i in range(n)]
    step = float(np.median(np.diff(times))) if len(times) > 1 else None
    label = MODELS[model_type].split(" (")[0]
    verdict = (f"{label} RMSE is {abs(skill) * 100:.1f}% lower than the persistence baseline on the held-out test set." if better and skill is not None
               else f"{label} did NOT beat the persistence baseline on the held-out test set (RMSE {rf_m['rmse']:.4g} vs {base_m['rmse']:.4g}). "
                    "For this series, simply repeating the last observation is as good or better.")
    result = dict(
        model_name=MODELS[model_type], model_type=model_type, parameter=parameter, parameter_label=LABELS[parameter],
        unit=meta["units"].get(parameter), dataset_id=dataset["id"], dataset_name=dataset["name"], orbit_type=meta["orbit_type"],
        lags=lags, time_features=time_features, n_estimators=n_estimators if model_type == "random_forest" else None, hyperparameters=hyper,
        validation_search=validation_search, **extra,
        features=names, feature_importances=importances,
        valid_observations=int(len(values)), windows=n,
        split=dict(train=segment(sl_tr), validation=segment(sl_va), test=segment(sl_te), method="Chronological split on observations: last 15% = test, previous 15% = validation, rest = training (no shuffling); test block is identical for every model and lag count"),
        metrics=dict(model=rf_m, baseline=base_m, validation_model=val_rf, validation_baseline=val_base),
        test_block_id=f"{target_dates.iloc[n_train + n_val].isoformat()}|{n_test}",
        rf_better_than_baseline=better, rmse_skill_vs_baseline=skill, verdict=verdict,
        evaluation=evaluation, history=fit_rows, sampling_step_seconds=step,
        protocol=protocol,
        trained_at=datetime.now(timezone.utc).isoformat())
    artifact.update(last_values=values[-lags:].tolist(), last_times=times[-lags:].tolist(), step=step)
    buffer = io.BytesIO()
    joblib.dump(artifact, buffer, compress=3)
    return result, buffer.getvalue()


def error_bands(evaluation, rows):
    """Empirical intervals from held-out one-step test residuals (actual − predicted), widened by √k for step k."""
    res = np.asarray([e["actual"] - e["predicted"] for e in evaluation], float)
    q = {str(p): float(np.quantile(res, p)) for p in (0.025, 0.1, 0.9, 0.975)}
    for r in rows:
        w = float(np.sqrt(r["step"]))
        r.update(lower95=r["predicted"] + q["0.025"] * w, upper95=r["predicted"] + q["0.975"] * w,
                 lower80=r["predicted"] + q["0.1"] * w, upper80=r["predicted"] + q["0.9"] * w)
    return {"method": "Empirical quantiles of one-step test residuals (actual − predicted); step k widened by √k (assumes roughly independent step errors)",
            "residuals_n": int(len(res)), "residual_quantiles": q, "residual_rmse": float(np.sqrt((res ** 2).mean())),
            "caution": "Only {} test residuals: interval coverage is approximate, especially for the 95% band.".format(len(res)) if len(res) < 50 else None}


def load_artifact(blob: bytes):
    return joblib.load(io.BytesIO(blob))


def forecast(artifact, horizon):
    if not isinstance(horizon, int) or not 1 <= horizon <= 48:
        raise DataError("Forecast horizon must be between 1 and 48 steps.")
    step = artifact["step"]
    if not step or step <= 0:
        raise DataError("Sampling interval could not be determined; forecasting is unavailable.")
    values, times = list(artifact["last_values"]), list(artifact["last_times"])
    kind = artifact.get("model_type", "random_forest")
    if kind != "random_forest":
        from navai import deep
        net = deep.load(artifact)
    rows = []
    for k in range(1, horizon + 1):
        t = times[-1] + step
        if kind == "random_forest":
            value = float(artifact["model"].predict(np.asarray([make_row(values, times, t, artifact["lags"], artifact["time_features"])]))[0])
        else:
            value = deep.predict_next(net, artifact, values, times, t)
        values.append(value)
        times.append(t)
        rows.append(dict(step=k, date=pd.Timestamp(t, unit="s", tz="UTC").strftime("%Y-%m-%dT%H:%M:%SZ"), predicted=value))
    return rows
