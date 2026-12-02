import io
import re
import numpy as np
import pandas as pd
from backend.utils.validation import ApiError

PARAMETERS = ('clock', 'x', 'y', 'z')
ALIASES = {'date': ('date', 'time', 'timestamp', 'datetime', 'epoch'),
           'clock': ('satclockerror', 'clockerror'), 'x': ('xerror',), 'y': ('yerror',), 'z': ('zerror',),
           'satellite': ('satelliteid', 'satellite', 'prn', 'sv')}


def norm(value):
    return re.sub(r'[^a-z0-9]', '', re.sub(r'\(.*?\)|\[.*?\]', '', str(value)).lower())


def unit(column):
    match = re.search(r'[\(\[]\s*(m|km|cm|mm|ns|us|s)\s*[\)\]]', column, re.I)
    return match.group(1).lower() if match else None


def inspect_csv(raw, max_rows):
    try:
        frame = pd.read_csv(io.BytesIO(raw), nrows=max_rows + 1)
    except (ValueError, UnicodeError, pd.errors.ParserError):
        raise ApiError('CSV could not be read. Use a UTF-8 CSV with a header row.')
    if frame.empty:
        raise ApiError('CSV has no data rows.')
    if len(frame) > max_rows:
        raise ApiError(f'CSV exceeds the {max_rows:,} row limit.')
    if len(frame.columns) > 100:
        raise ApiError('CSV exceeds the 100-column limit.')
    columns = [str(c) for c in frame.columns]
    mapping = {}
    for key, aliases in ALIASES.items():
        candidates = [c for c in columns if norm(c) in aliases]
        if len(candidates) == 1:
            mapping[key] = candidates[0]
    return frame, columns, mapping


def preprocess(raw, options, max_rows=100_000):
    frame, columns, detected = inspect_csv(raw, max_rows)
    orbit_type = options.get('orbit_type')
    if orbit_type not in ('GEO', 'MEO'):
        raise ApiError('Select GEO or MEO orbit type.')
    date_order = options.get('date_order', 'day-first')
    if date_order not in ('day-first', 'month-first', 'iso'):
        raise ApiError('Unsupported date order.')
    mapping = options.get('mapping', detected)
    if not isinstance(mapping, dict):
        raise ApiError('Column mapping must be an object.')
    if any(k not in (*ALIASES.keys(), 'clock_raw', 'clock_modelled', 'x_raw', 'x_modelled', 'y_raw', 'y_modelled', 'z_raw', 'z_modelled') for k in mapping):
        raise ApiError('Unsupported mapping key.')
    for c in mapping.values():
        if c and (not isinstance(c, str) or c not in columns):
            raise ApiError('A mapped column does not exist in the CSV.')
    if not mapping.get('date'):
        raise ApiError('Map a timestamp column before processing.')
    supplied_units = options.get('units', {})
    if not isinstance(supplied_units, dict) or any(v not in ('m', 'km', 'cm', 'mm', 'ns', 'us', 's', '') for v in supplied_units.values()):
        raise ApiError('Unsupported unit. Confirm units explicitly.')
    date_strings = frame[mapping['date']].astype('string')
    iso_mask = date_strings.str.match(r'^\d{4}-\d{2}-\d{2}', na=False)
    dates = pd.Series(pd.NaT, index=frame.index, dtype='datetime64[ns, UTC]')
    dates.loc[iso_mask] = pd.to_datetime(date_strings[iso_mask], errors='coerce', format='mixed', dayfirst=False, utc=True)
    dates.loc[~iso_mask] = pd.to_datetime(date_strings[~iso_mask], errors='coerce', format='mixed', dayfirst=date_order == 'day-first', utc=True)
    normalized = pd.DataFrame({'date': dates})
    provenance, units = {}, {}
    for p in PARAMETERS:
        raw_col, model_col = mapping.get(p + '_raw'), mapping.get(p + '_modelled')
        error_col = mapping.get(p)
        if raw_col and model_col:
            raw_unit, model_unit = unit(raw_col), unit(model_col)
            confirmed = supplied_units.get(p) or None
            if (raw_unit and model_unit and raw_unit != model_unit) or not (confirmed or (raw_unit and raw_unit == model_unit)):
                raise ApiError(f'Confirm matching units for the raw/modelled {p} pair.')
            normalized[p] = pd.to_numeric(frame[raw_col], errors='coerce') - pd.to_numeric(frame[model_col], errors='coerce')
            provenance[p] = 'uploaded minus modelled'
            units[p] = confirmed or raw_unit
        elif error_col:
            normalized[p] = pd.to_numeric(frame[error_col], errors='coerce')
            provenance[p] = 'precomputed error'
            units[p] = supplied_units.get(p) or unit(error_col)
        elif raw_col or model_col:
            raise ApiError(f'Both raw and modelled {p} columns are needed to calculate a difference.')
    available = [p for p in PARAMETERS if p in normalized]
    if not available:
        raise ApiError('Map at least one error parameter or a complete raw/modelled pair.')
    if mapping.get('satellite'):
        normalized['satellite'] = frame[mapping['satellite']].astype('string')
    missing = int(frame[[c for c in mapping.values() if c]].isna().any(axis=1).sum())
    invalid_timestamps = int(dates.isna().sum())
    invalid_values = int((~np.isfinite(normalized[available])).any(axis=1).sum())
    normalized[available] = normalized[available].replace([np.inf, -np.inf], np.nan)
    normalized = normalized.dropna(subset=['date']).dropna(subset=available, how='all')
    duplicate_count = int(normalized.duplicated().sum())
    normalized = normalized.drop_duplicates().sort_values('date', kind='stable')
    conflict_keys = ['date'] + (['satellite'] if 'satellite' in normalized else [])
    if normalized.duplicated(subset=conflict_keys).any():
        raise ApiError('Conflicting records share a timestamp. Map satellite IDs or resolve duplicates before processing.')
    if normalized.empty:
        raise ApiError('No usable observations remain after validation.')
    warnings = []
    if missing or invalid_values or invalid_timestamps:
        warnings.append('Missing/non-finite parameter values are retained as unavailable; invalid timestamps and entirely empty observations are removed.')
    if all(p in normalized for p in ('x', 'y', 'z')):
        position_units = [units[p] for p in ('x', 'y', 'z')]
        if position_units[0] and len(set(position_units)) == 1 and position_units[0] in ('m', 'km', 'cm', 'mm'):
            normalized['orbit'] = np.sqrt((normalized[['x', 'y', 'z']] ** 2).sum(axis=1, min_count=3))
            units['orbit'] = position_units[0]
            provenance['orbit'] = 'sqrt(X² + Y² + Z²)'
        else:
            warnings.append('3D orbit error unavailable: confirm matching position units for X, Y and Z.')
    else:
        warnings.append('3D orbit error unavailable: X, Y and Z components are required.')
    if any(v == 'precomputed error' for v in provenance.values()):
        warnings.append('This CSV contains precomputed errors. Raw-versus-modelled differences cannot be independently verified without both source values.')
    normalized['date'] = normalized['date'].dt.strftime('%Y-%m-%dT%H:%M:%SZ')
    satellites = sorted(normalized['satellite'].dropna().unique().tolist()) if 'satellite' in normalized else []
    metadata = dict(orbit_type=orbit_type, columns=columns, mapping=mapping, units=units, provenance=provenance,
                    parameters=[p for p in (*PARAMETERS, 'orbit') if p in normalized], total_rows=len(frame), valid_rows=len(normalized),
                    missing=missing, invalid_values=invalid_values, invalid_timestamps=invalid_timestamps,
                    duplicates=duplicate_count, dropped=len(frame) - len(normalized), warnings=warnings,
                    satellites=satellites, satellite_count=len(satellites) if satellites else None, date_order=date_order)
    return normalized, metadata
