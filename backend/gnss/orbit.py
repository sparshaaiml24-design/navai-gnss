"""Broadcast-ephemeris satellite positions (IS-GPS-200 / Galileo OS-SIS-ICD Keplerian model) and SSR orbit/clock application (RTCM 10403.3 §3.5.12)."""
import math

import numpy as np

MU = {"GPS": 3.986005e14, "Galileo": 3.986004418e14}
OMEGA_E = 7.2921151467e-5
C = 299792458.0
PI = 3.1415926535898  # value mandated by the GPS ICD
# RTCM field names per system: semicircle angles are converted to radians below.
FIELDS = {
    "GPS": {"sat": "DF009", "iod": "DF071", "toe": "DF093", "sqrtA": "DF092", "e": "DF090", "i0": "DF097", "Omega0": "DF095", "omega": "DF099",
            "M0": "DF088", "dn": "DF087", "idot": "DF079", "OmegaDot": "DF100", "cuc": "DF089", "cus": "DF091", "crc": "DF098", "crs": "DF086",
            "cic": "DF094", "cis": "DF096", "toc": "DF081", "af0": "DF084", "af1": "DF083", "af2": "DF082"},
    "Galileo": {"sat": "DF252", "iod": "DF290", "toe": "DF304", "sqrtA": "DF303", "e": "DF301", "i0": "DF308", "Omega0": "DF306", "omega": "DF310",
                "M0": "DF299", "dn": "DF298", "idot": "DF292", "OmegaDot": "DF311", "cuc": "DF300", "cus": "DF302", "crc": "DF309", "crs": "DF297",
                "cic": "DF305", "cis": "DF307", "toc": "DF293", "af0": "DF296", "af1": "DF295", "af2": "DF294"},
}
SEMICIRCLES = {"i0", "Omega0", "omega", "M0", "dn", "idot", "OmegaDot"}


def ephemeris_from_fields(system, raw):
    names = FIELDS.get(system)
    if not names or any(f not in raw for f in names.values()):
        return None
    eph = {k: float(raw[f]) * (PI if k in SEMICIRCLES else 1.0) for k, f in names.items()}
    eph["system"], eph["iod"], eph["sat"] = system, int(raw[names["iod"]]), int(raw[names["sat"]])
    return eph


def _dt(t, ref):
    d = t - ref
    if d > 302400:
        d -= 604800
    elif d < -302400:
        d += 604800
    return d


def position(eph, t):
    """ECEF position (m) at GNSS time-of-week t (s)."""
    a = eph["sqrtA"] ** 2
    tk = _dt(t, eph["toe"])
    n = math.sqrt(MU[eph["system"]] / a ** 3) + eph["dn"]
    m = eph["M0"] + n * tk
    e = eph["e"]
    ek = m
    for _ in range(30):
        nxt = m + e * math.sin(ek)
        if abs(nxt - ek) < 1e-13:
            ek = nxt
            break
        ek = nxt
    vk = math.atan2(math.sqrt(1 - e * e) * math.sin(ek), math.cos(ek) - e)
    phi = vk + eph["omega"]
    du = eph["cus"] * math.sin(2 * phi) + eph["cuc"] * math.cos(2 * phi)
    dr = eph["crs"] * math.sin(2 * phi) + eph["crc"] * math.cos(2 * phi)
    di = eph["cis"] * math.sin(2 * phi) + eph["cic"] * math.cos(2 * phi)
    u, r, i = phi + du, a * (1 - e * math.cos(ek)) + dr, eph["i0"] + di + eph["idot"] * tk
    x, y = r * math.cos(u), r * math.sin(u)
    om = eph["Omega0"] + (eph["OmegaDot"] - OMEGA_E) * tk - OMEGA_E * eph["toe"]
    return np.array([x * math.cos(om) - y * math.cos(i) * math.sin(om), x * math.sin(om) + y * math.cos(i) * math.cos(om), y * math.sin(i)])


def velocity(eph, t, h=0.5):
    return (position(eph, t + h) - position(eph, t - h)) / (2 * h)


def clock_offset(eph, t):
    dt = _dt(t, eph["toc"])
    return eph["af0"] + eph["af1"] * dt + eph["af2"] * dt * dt


def apply_ssr(eph, t, radial_mm, along_mm, cross_mm, c0_mm=None):
    """X_corrected = X_broadcast − δX, δX = e_r·δr + e_a·δa + e_c·δc (RTCM SSR sign convention)."""
    r, v = position(eph, t), velocity(eph, t)
    e_a = v / np.linalg.norm(v)
    rxv = np.cross(r, v)
    e_c = rxv / np.linalg.norm(rxv)
    e_r = np.cross(e_a, e_c)
    delta = (e_r * radial_mm + e_a * along_mm + e_c * cross_mm) / 1000.0
    out = {"broadcast_ecef_m": r.tolist(), "corrected_ecef_m": (r - delta).tolist(), "delta_ecef_m": (-delta).tolist(),
           "correction_3d_m": float(np.linalg.norm(delta)), "orbit_radius_km": float(np.linalg.norm(r) / 1000)}
    if c0_mm is not None:
        dts = clock_offset(eph, t)
        out.update(broadcast_clock_s=dts, corrected_clock_s=dts - (c0_mm / 1000.0) / C, clock_correction_m=c0_mm / 1000.0)
    return out
