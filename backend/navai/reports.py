import csv
import io
from datetime import datetime, timezone

from reportlab.graphics.charts.lineplots import LinePlot
from reportlab.graphics.shapes import Drawing, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from navai.analysis import analyze, frame_of
from navai.preprocessing import LABELS


def to_csv(header, rows):
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(header)
    writer.writerows(rows)
    return buf.getvalue()


def fmt(v, digits=6):
    if v is None:
        return ""
    if isinstance(v, float):
        return f"{v:.{digits}g}"
    return str(v)


def unit(meta, p):
    return meta["units"].get(p) or "unknown"


def summary_csv(dataset):
    meta = dataset["meta"]
    rows = [["Dataset", dataset["name"]], ["Orbit type", meta["orbit_type"]], ["Uploaded at", dataset["uploaded_at"]],
            ["Rows in file", meta["total_rows"]], ["Valid observations", meta["valid_rows"]], ["Start (UTC)", meta["start"]],
            ["End (UTC)", meta["end"]], ["Date order", meta["date_order"]], ["Exact duplicates removed", meta["exact_duplicates"]],
            ["Conflicting duplicates", meta["conflicting_duplicates"]], ["Invalid timestamps", meta["invalid_timestamps"]],
            ["Re-interpreted timestamps", meta["reinterpreted_timestamps"]],
            ["Median sampling interval (s)", fmt(meta["intervals"]["median_seconds"])], ["Irregular intervals", meta["intervals"]["irregular_intervals"]],
            ["Gaps (> 2x median)", meta["intervals"]["gaps"]]]
    for p, c in meta["mapping"].items():
        rows.append([f"Column mapping: {p}", c])
    for p in meta["missing_values"]:
        rows.append([f"Missing values: {p}", meta["missing_values"][p]])
        rows.append([f"Invalid values: {p}", meta["invalid_values"][p]])
    df = frame_of(dataset["rows"])
    from navai.analysis import stats
    for p in meta["parameters"]:
        s = stats(df[p], df["date"])
        for k in ("count", "min", "max", "mean", "std", "median", "rms"):
            rows.append([f"{LABELS[p]} {k} ({unit(meta, p)})" if k != "count" else f"{LABELS[p]} count", fmt(s[k])])
    for w in meta["warnings"]:
        rows.append(["Warning", w])
    return to_csv(["Field", "Value"], rows)


def analysis_csv(dataset, kind):
    result = analyze(dataset, kind)
    params = result["parameters"]
    header = ["timestamp_utc"] + [f"{p}_error ({result['units'][p] or 'unknown'})" if p != "orbit" else f"position_3d_error ({result['units'][p]})" for p in params]
    header += [f"{p}_rolling_mean_5" for p in params]
    rows = [[r["date"]] + [fmt(r[p], 10) for p in params] + [fmt(r[p + "_rolling"], 10) for p in params] for r in result["rows"]]
    stat_rows = [[f"# {p} {k}", fmt(v, 10)] for p in params for k, v in (result["statistics"][p] or {}).items() if not isinstance(v, dict)]
    trend_rows = [[f"# {p} trend slope per day", fmt(result["statistics"][p]["trend"]["slope_per_day"], 10)] for p in params if result["statistics"][p].get("trend")]
    return to_csv(header, rows) + "\n" + to_csv(["# statistic", "value"], stat_rows + trend_rows)


def evaluation_csv(model):
    rows = [[e["date"], fmt(e["actual"], 10), fmt(e["predicted"], 10), fmt(e["baseline"], 10),
             fmt(e["predicted"] - e["actual"], 10), fmt(e["baseline"] - e["actual"], 10)] for e in model["evaluation"]]
    return to_csv(["timestamp_utc", "actual", "model_predicted", "persistence_baseline", "rf_error", "baseline_error"], rows)


def metrics_csv(models):
    rows = []
    for m in models:
        for name, key in ((m.get("model_name", "Random Forest"), "model"), ("Persistence baseline", "baseline")):
            x = m["metrics"][key]
            rows.append([m["id"], m["dataset_name"], m["orbit_type"], m["parameter"], m["unit"] or "unknown", name, fmt(x["mae"], 10),
                         fmt(x["rmse"], 10), fmt(x["r2"], 10), x["n"], m["split"]["train"]["observations"],
                         m["split"]["validation"]["observations"], m["split"]["test"]["observations"], m["rf_better_than_baseline"], m["trained_at"]])
    return to_csv(["model_id", "dataset", "orbit", "parameter", "unit", "model", "MAE", "RMSE", "R2", "test_n", "train_n", "validation_n",
                   "test_n_total", "rf_beats_baseline", "trained_at"], rows)


def prediction_csv(pred):
    rows = [[r["step"], r["date"], fmt(r["predicted"], 10)] for r in pred["rows"]]
    head = f"# MODEL-GENERATED FORECAST (not a satellite measurement). Model {pred['model_id']} | parameter {pred['parameter']} ({pred['unit'] or 'unknown'}) | step {pred['step_seconds']} s\n"
    return head + to_csv(["step", "timestamp_utc", "predicted_value"], rows)


def _chart(title, dates, series, width=170 * mm, height=60 * mm):
    d = Drawing(width, height + 14)
    d.add(String(0, height + 4, title, fontSize=9, fillColor=colors.HexColor("#0F172A")))
    plot = LinePlot()
    plot.x, plot.y, plot.width, plot.height = 30, 15, width - 40, height - 20
    data = []
    for values in series.values():
        data.append([(i, v) for i, v in enumerate(values) if v is not None])
    plot.data = data
    palette = [colors.HexColor(c) for c in ("#0891B2", "#2563EB", "#7C3AED", "#E11D48", "#F59E0B")]
    for i in range(len(data)):
        plot.lines[i].strokeColor = palette[i % len(palette)]
        plot.lines[i].strokeWidth = 1
    plot.xValueAxis.labels.fontSize = 6
    plot.yValueAxis.labels.fontSize = 6
    plot.xValueAxis.labelTextFormat = lambda i: dates[int(i)][5:16].replace("T", " ") if 0 <= int(i) < len(dates) else ""
    d.add(plot)
    x = 30
    for (name, _), color in zip(series.items(), palette):
        d.add(String(x, 2, name, fontSize=7, fillColor=color))
        x += 90
    return d


def _table(rows, widths=None):
    t = Table(rows, colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0B132B")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                           ("FONTSIZE", (0, 0), (-1, -1), 7.5), ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#CBD5E1")),
                           ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F1F5F9")])]))
    return t


def pdf_report(dataset, models, predictions):
    meta = dataset["meta"]
    styles = getSampleStyleSheet()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
                            title=f"NavAI report – {dataset['name']}")
    small = styles["BodyText"].clone("small", fontSize=8, leading=10)
    story = [Paragraph("NavAI – Satellite Intelligence", styles["Title"]),
             Paragraph(f"Offline historical analysis report · {dataset['name']} ({meta['orbit_type']}) · generated "
                       f"{datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}", small),
             Paragraph("All values come from the uploaded CSV (precomputed errors). Forecasts are model-generated, not live satellite measurements.", small),
             Spacer(1, 8), Paragraph("1. Dataset summary", styles["Heading2"])]
    iv = meta["intervals"]
    story.append(_table([["Field", "Value"], ["Rows in file / valid", f"{meta['total_rows']} / {meta['valid_rows']}"],
                         ["Time span (UTC)", f"{meta['start'][:16]} → {meta['end'][:16]}"], ["Date order", meta["date_order"]],
                         ["Duplicates removed", str(meta["exact_duplicates"])], ["Invalid timestamps", str(meta["invalid_timestamps"])],
                         ["Median interval", f"{fmt(iv['median_seconds'])} s"], ["Irregular intervals / gaps", f"{iv['irregular_intervals']} / {iv['gaps']}"],
                         ["Parameters", ", ".join(meta["parameters"])]], [55 * mm, 115 * mm]))
    for w in meta["warnings"]:
        story.append(Paragraph("• " + w, small))

    for kind, title in (("clock", "2. Clock error analysis"), ("ephemeris", "3. Ephemeris error analysis")):
        result = analyze(dataset, kind)
        story += [Spacer(1, 8), Paragraph(title, styles["Heading2"])]
        if not result["parameters"]:
            story.append(Paragraph("Not available in this dataset.", small))
            continue
        rows = [["Parameter", "Unit", "N", "Min", "Max", "Mean", "Std", "RMS", "Trend/day"]]
        for p in result["parameters"]:
            s = result["statistics"][p]
            rows.append([LABELS[p], result["units"][p] or "unknown", s["count"], fmt(s["min"], 4), fmt(s["max"], 4), fmt(s["mean"], 4),
                         fmt(s["std"], 4), fmt(s["rms"], 4), fmt(s.get("trend", {}).get("slope_per_day"), 3)])
        story.append(_table(rows))
        dates = [r["date"] for r in result["rows"]]
        story.append(Spacer(1, 6))
        story.append(_chart(f"{title[3:]} vs observation index", dates, {LABELS[p]: [r[p] for r in result["rows"]] for p in result["parameters"]}))

    story += [PageBreak(), Paragraph("4. ML models (Random Forest / LSTM / PatchTST) vs persistence baseline", styles["Heading2"])]
    if not models:
        story.append(Paragraph("No models have been trained on this dataset yet.", small))
    for m in models:
        rf, base = m["metrics"]["model"], m["metrics"]["baseline"]
        story += [Spacer(1, 6), Paragraph(f"<b>{m['parameter_label']}</b> · {m.get('model_name', 'Random Forest')} ({m['unit'] or 'unknown'}) · lags={m['lags']} · trained {m['trained_at'][:16]}", small),
                  _table([["Model", "MAE", "RMSE", "R²", "Test N"],
                          [m.get("model_name", "Random Forest").split(" (")[0], fmt(rf["mae"], 4), fmt(rf["rmse"], 4), fmt(rf["r2"], 4), rf["n"]],
                          ["Persistence baseline", fmt(base["mae"], 4), fmt(base["rmse"], 4), fmt(base["r2"], 4), base["n"]]]),
                  Paragraph(f"Split: train {m['split']['train']['observations']} / validation {m['split']['validation']['observations']} / test "
                            f"{m['split']['test']['observations']} ({m['split']['method']}). {m['verdict']}", small),
                  _chart("Test block: actual vs predicted", [e["date"] for e in m["evaluation"]],
                         {"Actual": [e["actual"] for e in m["evaluation"]], "Model": [e["predicted"] for e in m["evaluation"]],
                          "Persistence": [e["baseline"] for e in m["evaluation"]]}, height=45 * mm)]

    story += [Spacer(1, 8), Paragraph("5. Model-generated forecasts", styles["Heading2"])]
    if not predictions:
        story.append(Paragraph("No forecasts generated yet.", small))
    for p in predictions[:5]:
        story.append(Paragraph(f"{LABELS[p['parameter']]} · {p['horizon']} steps of {fmt(p['step_seconds'])} s · generated {p['generated_at'][:16]}", small))
        story.append(_table([["Step", "Timestamp (UTC)", f"Predicted ({p['unit'] or 'unknown'})"]] +
                            [[r["step"], r["date"][:16].replace("T", " "), fmt(r["predicted"], 5)] for r in p["rows"][:24]]))
    story += [Spacer(1, 8), Paragraph("Limitations: offline historical data only; no live NTRIP/RTCM/IGS-SSR ingestion; no satellite IDs unless present in CSV; "
                                      "forecast error grows with horizon because forecasts are recursive.", small)]
    doc.build(story)
    return buf.getvalue()


def consolidated_pdf(datasets, models):
    """GEO vs MEO consolidated report built from stored datasets and trained models."""
    from navai.analysis import frame_of, stats
    styles = getSampleStyleSheet()
    small = styles["BodyText"].clone("small2", fontSize=8, leading=10)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
                            title="NavAI consolidated GEO/MEO report")
    story = [Paragraph("NavAI – Consolidated GEO / MEO Report", styles["Title"]),
             Paragraph(f"Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} · {len(datasets)} dataset(s) · {len(models)} model(s). "
                       "Historical uploaded data only; forecasts are model-generated.", small), Spacer(1, 8),
             Paragraph("1. Datasets", styles["Heading2"])]
    story.append(_table([["Dataset", "Orbit", "Valid obs.", "Span (UTC)", "Median interval (s)"]] +
                        [[d["name"][:40], d["meta"]["orbit_type"], d["meta"]["valid_rows"], f"{d['meta']['start'][:16]} → {d['meta']['end'][:16]}",
                          fmt(d["meta"]["intervals"]["median_seconds"])] for d in datasets]))
    story += [Spacer(1, 8), Paragraph("2. Error statistics by dataset", styles["Heading2"])]
    rows = [["Dataset", "Orbit", "Parameter", "Unit", "Mean", "Std", "RMS", "Max |v|"]]
    for d in datasets:
        df = frame_of(d["rows"])
        for p in d["meta"]["parameters"]:
            s_ = stats(df[p], df["date"])
            rows.append([d["name"][:28], d["meta"]["orbit_type"], LABELS[p], unit(d["meta"], p), fmt(s_["mean"], 4), fmt(s_["std"], 4), fmt(s_["rms"], 4),
                         fmt(max(abs(s_["min"]), abs(s_["max"])), 4)])
    story.append(_table(rows))
    story += [Spacer(1, 8), Paragraph("3. Model evaluation (held-out test block)", styles["Heading2"])]
    if models:
        story.append(_table([["Dataset", "Orbit", "Target", "Model", "MAE", "RMSE", "R²", "Baseline RMSE", "Beats baseline"]] +
                            [[m["dataset_name"][:24], m["orbit_type"], m["parameter"], m.get("model_name", "Random Forest").split(" (")[0], fmt(m["metrics"]["model"]["mae"], 4),
                              fmt(m["metrics"]["model"]["rmse"], 4), fmt(m["metrics"]["model"]["r2"], 3), fmt(m["metrics"]["baseline"]["rmse"], 4),
                              "yes" if m["rf_better_than_baseline"] else "no"] for m in models]))
    else:
        story.append(Paragraph("No models trained yet.", small))
    story += [Spacer(1, 8), Paragraph("Notes: values are precomputed errors from the uploaded CSVs. Negative R² means the model is worse than predicting the "
                                      "test mean. Live NTRIP/RTCM data is not mixed into these historical results.", small)]
    doc.build(story)
    return buf.getvalue()


DEMO_STEPS = [
    ("Introduce the problem", "Satellite clock and orbit errors; can ML forecast them better than a naive baseline?"),
    ("Upload GEO and MEO datasets", "Original stored unchanged; cleaned copy with date-order detection, duplicates and interval checks."),
    ("Clock & ephemeris analysis", "Statistics, trends, 3D error = sqrt(X^2+Y^2+Z^2); GEO vs MEO comparison."),
    ("Train RF, LSTM and PatchTST", "Backend training on a shared chronological split; train-only scaling."),
    ("Evaluate honestly", "MAE / RMSE / R^2 on one shared test block vs persistence baseline."),
    ("Forecast from saved model", "Joblib model reloaded; empirical error bands from test residuals."),
    ("Browse caster sourcetable", "BKG IGS Products (SSR, credentials pending) and RTK2go (public observations)."),
    ("Live RTCM decoding", "CRC-24Q validated frames, decoded message types, satellites; SSR shown only when received."),
    ("Reports & future scope", "Consolidated PDF; continuous real-time prediction is future work."),
]


def demo_handout(status, datasets, fair, session):
    """One-page examiner handout: demo script plus the latest real metrics."""
    styles = getSampleStyleSheet()
    small = styles["BodyText"].clone("h_small", fontSize=7.5, leading=9.2)
    h2 = styles["Heading3"].clone("h_h2", fontSize=10, spaceBefore=4, spaceAfter=2)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm, topMargin=11 * mm, bottomMargin=10 * mm, title="NavAI demo handout")
    story = [Paragraph("NavAI – Satellite Intelligence · Demo Handout", styles["Title"].clone("h_t", fontSize=15, spaceAfter=2)),
             Paragraph(f"Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} from the presenter's live application data. "
                       "Historical CSV results and live NTRIP results are separate.", small),
             Paragraph("Demo script (~8.5 min)", h2)]
    story.append(_table([["#", "Step", "What is shown"]] + [[i + 1, t, Paragraph(d, small)] for i, (t, d) in enumerate(DEMO_STEPS)], [8 * mm, 45 * mm, 129 * mm]))
    story.append(Paragraph("Datasets", h2))
    story.append(_table([["Dataset", "Orbit", "Valid obs.", "Span (UTC)", "Duplicates removed"]] +
                        [[d["name"][:38], d["meta"]["orbit_type"], d["meta"]["valid_rows"], f"{d['meta']['start'][:16]} → {d['meta']['end'][:16]}", d["meta"]["exact_duplicates"]] for d in datasets[:5]]
                        if datasets else [["No datasets uploaded yet"]]))
    story.append(Paragraph("Latest fair model comparison (shared test block)", h2))
    if fair:
        m0 = fair[0]
        story.append(Paragraph(f"{m0['dataset_name']} ({m0['orbit_type']}) · target {LABELS[m0['parameter']]} ({m0['unit'] or 'unknown'}) · test block "
                               f"{m0['split']['test']['observations']} obs from {m0['split']['test']['start'][:16]} · train {m0['split']['train']['observations']} obs", small))
        rows = [["Model", "Lags", "MAE", "RMSE", "R²", "Beats persistence?"]]
        rows += [[m["model_name"].split(" (")[0], m["lags"], fmt(m["metrics"]["model"]["mae"], 4), fmt(m["metrics"]["model"]["rmse"], 4),
                  fmt(m["metrics"]["model"]["r2"], 3), "yes" if m["rf_better_than_baseline"] else "no"] for m in fair]
        b = m0["metrics"]["baseline"]
        rows.append(["Persistence baseline", "—", fmt(b["mae"], 4), fmt(b["rmse"], 4), fmt(b["r2"], 3), "—"])
        story.append(_table(rows))
    else:
        story.append(Paragraph("No models trained on the shared split yet.", small))
    story.append(Paragraph("Latest live NTRIP session", h2))
    if session:
        src = session.get("source") or {}
        msgs = ", ".join(sorted({m["identity"] for m in session.get("messages", [])}))
        story.append(_table([["Caster / mountpoint", "Bytes", "Valid frames", "CRC failures", "Decoded", "SSR orbit / clock"],
                             [f"{src.get('host')}/{src.get('mountpoint')}", session["bytes_received"], session["frames_valid"], session["crc_failures"],
                              session["frames_decoded"], f"{'yes' if session['ssr'].get('orbit_available') else 'no'} / {'yes' if session['ssr'].get('clock_available') else 'no'}"]]))
        story.append(Paragraph(f"Message types decoded: {msgs or '—'} · session {session['started_at'][:16]} UTC", small))
    else:
        story.append(Paragraph("No live session with valid frames recorded yet.", small))
    story.append(Paragraph(f"Stored SSR messages: {status['ssr_records']}. Limitations: small datasets give few test points; PatchTST is a compact adaptation; "
                           "live SSR needs BKG/IGS credentials; continuous real-time prediction is future scope.", small))
    doc.build(story)
    return buf.getvalue()
