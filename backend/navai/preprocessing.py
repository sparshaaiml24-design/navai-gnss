"""CSV inspection, validation and preprocessing. Adapted from the original NavAI Flask service."""
import io
import re

import numpy as np
import pandas as pd


class DataError(Exception):
    pass


PARAMETERS = ("clock", "x", "y", "z")
LABELS = {"clock": "Satellite clock error", "x": "X-axis ephemeris error", "y": "Y-axis ephemeris error",
          "z": "Z-axis ephemeris error", "orbit": "3D position error"}
ALIASES = {"date": ("date", "time", "timestamp", "datetime", "epoch", "utc"),
           "clock": ("satclockerror", "clockerror", "clock", "satclock", "clkerror"),
           "x": ("xerror", "x", "dx", "errorx"), "y": ("yerror", "y", "dy", "errory"),
           "z": ("zerror", "z", "dz", "errorz"),
           "satellite": ("satelliteid", "satellite", "prn", "sv", "satid")}
DATE_RE = re.compile(r"^\s*(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*$")


def norm(value):
    return re.sub(r"[^a-z0-9]", "", re.sub(r"\(.*?\)|\[.*?\]", "", str(value)).lower())


def unit_of(column):
    match = re.search(r"[\(\[]\s*([a-zA-Zµ]+)\s*[\)\]]", str(column))
    return match.group(1) if match else None


def read_csv(raw: bytes, max_rows=50_000):
    if not raw.strip():
        raise DataError("The file is empty.")
    try:
        frame = pd.read_csv(io.BytesIO(raw), encoding="utf-8-sig", dtype=str, keep_default_na=False)
    except (UnicodeDecodeError, ValueError, pd.errors.ParserError) as exc:
        raise DataError(f"CSV could not be read ({type(exc).__name__}). Use a UTF-8 comma-separated file with a header row.")
    if frame.empty:
        raise DataError("The CSV has a header but no data rows.")
    if len(frame) > max_rows:
        raise DataError(f"The CSV has {len(frame):,} rows; the limit is {max_rows:,}.")
    frame.columns = [str(c) for c in frame.columns]
    return frame


def detect_mapping(columns):
    mapping = {}
    for key, aliases in ALIASES.items():
        candidates = [c for c in columns if norm(c) in aliases]
        if len(candidates) == 1:
            mapping[key] = candidates[0]
    return mapping


def _build(day, month, year, hh, mm, ss):
    try:
        return pd.Timestamp(year=year, month=month, day=day, hour=hh, minute=mm, second=ss, tz="UTC")
    except ValueError:
        return pd.NaT


def parse_dates(series: pd.Series, order="auto"):
    """Return (timestamps, info). Numeric dd-mm vs mm-dd ambiguity is resolved transparently."""
    n = len(series)
    df_parse, mf_parse = [pd.NaT] * n, [pd.NaT] * n
    matched = np.zeros(n, dtype=bool)
    evidence_df = evidence_mf = 0
    for i, text in enumerate(series.astype(str)):
        m = DATE_RE.match(text)
        if not m:
            continue
        matched[i] = True
        a, b, year = int(m.group(1)), int(m.group(2)), int(m.group(3))
        hh, mi, ss = int(m.group(4) or 0), int(m.group(5) or 0), int(m.group(6) or 0)
        df_parse[i] = _build(a, b, year, hh, mi, ss)
        mf_parse[i] = _build(b, a, year, hh, mi, ss)
        evidence_df += a > 12
        evidence_mf += b > 12
    df_s = pd.Series(df_parse, dtype="datetime64[ns, UTC]")
    mf_s = pd.Series(mf_parse, dtype="datetime64[ns, UTC]")
    other = pd.to_datetime(series.where(~matched), errors="coerce", utc=True, format="mixed") if (~matched).any() else pd.Series(pd.NaT, index=range(n), dtype="datetime64[ns, UTC]")
    other = other.reset_index(drop=True)
    info = {"requested_order": order, "reinterpreted_rows": [], "format": "ISO / other" if not matched.any() else "DD-MM-YYYY or MM-DD-YYYY"}

    if order == "day-first":
        chosen = "day-first"
    elif order == "month-first":
        chosen = "month-first"
    elif evidence_df and not evidence_mf:
        chosen = "day-first"
    elif evidence_mf and not evidence_df:
        chosen = "month-first"
    else:
        def spread(s):
            d = s[matched].dropna().diff().abs().dt.total_seconds().dropna()
            return float(d.mean()) if len(d) else np.inf
        chosen = "day-first" if spread(df_s) <= spread(mf_s) else "month-first"
        info["ambiguous"] = True
    primary, alternate = (df_s, mf_s) if chosen == "day-first" else (mf_s, df_s)
    result = primary.where(primary.notna(), alternate if order == "auto" else primary)
    if order == "auto" and matched.sum() >= 10:
        valid = result[matched].dropna()
        q10, q90 = valid.quantile(0.1), valid.quantile(0.9)
        window = max(pd.Timedelta(days=1), q90 - q10)
        low, high = q10 - window, q90 + window
        for i in np.where(matched)[0]:
            p, alt = result.iloc[i], alternate.iloc[i]
            if pd.notna(p) and pd.notna(alt) and not (low <= p <= high) and low <= alt <= high:
                result.iloc[i] = alt
                info["reinterpreted_rows"].append(int(i) + 2)
    result = result.where(result.notna(), other)
    info["detected_order"] = chosen
    return result, info


def interval_stats(dates: pd.Series):
    deltas = dates.sort_values().diff().dropna().dt.total_seconds()
    deltas = deltas[deltas > 0]
    if deltas.empty:
        return {"median_seconds": None, "min_seconds": None, "max_seconds": None, "irregular_intervals": 0, "gaps": 0, "regular": False}
    med = float(deltas.median())
    irregular = int((abs(deltas - med) > 0.1 * med).sum())
    return {"median_seconds": med, "min_seconds": float(deltas.min()), "max_seconds": float(deltas.max()),
            "irregular_intervals": irregular, "gaps": int((deltas > 2 * med).sum()), "regular": irregular == 0}


def inspect(raw: bytes):
    frame = read_csv(raw)
    columns = list(frame.columns)
    mapping = detect_mapping(columns)
    units = {k: unit_of(mapping[k]) for k in PARAMETERS if k in mapping}
    problems = []
    if "date" not in mapping:
        problems.append("No timestamp column found (expected a header such as 'date', 'time' or 'timestamp').")
    if not any(k in mapping for k in PARAMETERS):
        problems.append("No supported error column found (expected e.g. 'satclockerror (m)', 'x_error (m)', 'y_error (m)', 'z_error (m)').")
    unmapped = [c for c in columns if c not in mapping.values()]
    return {"columns": columns, "mapping": mapping, "units": units, "unmapped_columns": unmapped,
            "total_rows": len(frame), "preview": frame.head(10).to_dict("records"), "compatible": not problems, "problems": problems}


def preprocess(raw: bytes, orbit_type: str, date_order="auto"):
    if orbit_type not in ("GEO", "MEO"):
        raise DataError("Select the orbit type (GEO or MEO).")
    if date_order not in ("auto", "day-first", "month-first"):
        raise DataError("Unsupported date order.")
    report = inspect(raw)
    if not report["compatible"]:
        raise DataError("Incompatible dataset: " + " ".join(report["problems"]))
    frame = read_csv(raw)
    mapping = report["mapping"]
    params = [p for p in PARAMETERS if p in mapping]
    warnings = []

    text = frame[mapping["date"]].astype(str).str.strip()
    dates, date_info = parse_dates(text, date_order)
    dates.index = frame.index
    clean = pd.DataFrame({"date": dates})
    missing, invalid = {}, {}
    for p in params:
        col = frame[mapping[p]].astype(str).str.strip()
        is_missing = col.isin(["", "nan", "NaN", "NA", "null", "None"])
        numeric = pd.to_numeric(col.where(~is_missing), errors="coerce")
        bad = (~is_missing) & (numeric.isna() | ~np.isfinite(numeric.fillna(0)))
        numeric = numeric.where(np.isfinite(numeric))
        missing[p], invalid[p] = int(is_missing.sum()), int(bad.sum())
        clean[p] = numeric
    if mapping.get("satellite"):
        clean["satellite"] = frame[mapping["satellite"]].astype(str)

    invalid_ts = int(clean["date"].isna().sum())
    invalid_ts_rows = [int(i) + 2 for i in clean.index[clean["date"].isna()][:20]]
    clean = clean.dropna(subset=["date"])
    empty_rows = int(clean[params].isna().all(axis=1).sum())
    clean = clean.dropna(subset=params, how="all")
    out_of_order = int((clean["date"].diff().dt.total_seconds() < 0).sum())

    key = ["date"] + (["satellite"] if "satellite" in clean else [])
    exact_dupes = int(clean.duplicated().sum())
    clean = clean.drop_duplicates()
    conflicts = int(clean.duplicated(subset=key).sum())
    clean = clean.drop_duplicates(subset=key, keep="first")
    clean = clean.sort_values("date", kind="stable").reset_index(drop=True)
    if len(clean) == 0:
        raise DataError("No usable observations remain after validation (all timestamps or values were invalid).")

    units = {p: unit_of(mapping[p]) for p in params}
    if all(p in params for p in ("x", "y", "z")):
        if units["x"] and units["x"] == units["y"] == units["z"]:
            clean["orbit"] = np.sqrt(clean["x"] ** 2 + clean["y"] ** 2 + clean["z"] ** 2)
            units["orbit"] = units["x"]
        else:
            warnings.append("3D position error not computed: X, Y and Z units are missing or do not match.")
    else:
        warnings.append("3D position error not computed: X, Y and Z components are all required.")

    if date_info["reinterpreted_rows"]:
        rows = date_info["reinterpreted_rows"]
        warnings.append(f"{len(rows)} timestamp(s) used the opposite day/month order to the rest of the file and fell outside its date range; "
                        f"they were read with the swapped order (CSV lines {', '.join(map(str, rows[:15]))}{'…' if len(rows) > 15 else ''}).")
    if date_info.get("ambiguous"):
        warnings.append(f"Date order is ambiguous (all day/month values ≤ 12); '{date_info['detected_order']}' was chosen because it gives the most consistent sampling. Override it if this is wrong.")
    if exact_dupes:
        warnings.append(f"{exact_dupes} exact duplicate observation(s) were removed from the processed copy.")
    if conflicts:
        warnings.append(f"{conflicts} observation(s) shared a timestamp with different values; the first occurrence was kept.")
    if invalid_ts:
        warnings.append(f"{invalid_ts} row(s) had unreadable timestamps and were excluded.")
    if out_of_order:
        warnings.append(f"{out_of_order} row(s) were out of chronological order in the file; the processed copy is sorted by time.")
    if not mapping.get("satellite"):
        warnings.append("No satellite ID column: results describe the dataset as a single series, not individual satellites.")
    warnings.append("Values are precomputed errors from the CSV; NavAI analyses them and does not recompute them from raw navigation data.")
    missing_units = [p for p in params if not units.get(p)]
    if missing_units:
        warnings.append(f"Units not stated in header for: {', '.join(missing_units)}. They are shown as 'unknown'.")

    intervals = interval_stats(clean["date"])
    final_params = params + (["orbit"] if "orbit" in clean else [])
    meta = dict(orbit_type=orbit_type, columns=report["columns"], mapping=mapping, units=units,
                parameters=final_params, total_rows=report["total_rows"], valid_rows=len(clean),
                missing_values=missing, invalid_values=invalid, invalid_timestamps=invalid_ts, invalid_timestamp_rows=invalid_ts_rows,
                empty_rows=empty_rows, exact_duplicates=exact_dupes, conflicting_duplicates=conflicts, out_of_order_rows=out_of_order,
                reinterpreted_timestamps=len(date_info["reinterpreted_rows"]), date_order=date_info["detected_order"],
                requested_date_order=date_order, start=clean["date"].iloc[0].isoformat(), end=clean["date"].iloc[-1].isoformat(),
                intervals=intervals, warnings=warnings, has_satellite_ids=bool(mapping.get("satellite")),
                unmapped_columns=report["unmapped_columns"])
    clean["date"] = clean["date"].dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    rows = [{k: (None if isinstance(v, float) and not np.isfinite(v) else v) for k, v in r.items()} for r in clean.to_dict("records")]
    return rows, meta
