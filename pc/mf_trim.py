"""Choix de l'extrait (Promo), à la milliseconde, comme dans CapCut : début et fin réglés à la main,
jamais croisés, durée entre TRIM_MIN et TRIM_MAX. Même calcul que le site / l'appli (src/core/trim.js)."""
import math
import re

TRIM_MIN = 1.0
TRIM_MAX = 180.0


def ms(t):
    return math.floor(float(t or 0) * 1000 + 0.5) / 1000


def fmt(t):
    """83.0456 → « 1:23.046 »"""
    v = max(0, math.floor(float(t or 0) * 1000 + 0.5))
    return f"{v // 60000}:{(v % 60000) // 1000:02d}.{v % 1000:03d}"


def parse(s):
    """« 1:23.046 », « 1:23,5 », « 83.046 », « 1:23 » → secondes (None si illisible)"""
    m = re.fullmatch(r"(?:(\d+):)?(\d+(?:\.\d*)?)", str(s if s is not None else "").strip().replace(",", ".", 1))
    if not m:
        return None
    sec = float(m.group(2))
    if m.group(1) is not None and sec >= 60:
        return None
    return ms(int(m.group(1) or 0) * 60 + sec)


def clamp(start, end, total, which="start"):
    """Règle un bord (« start » ou « end ») ou déplace tout l'extrait (« move ») : le bord réglé s'arrête
    contre l'autre, qui ne bouge que pour garder la durée dans [TRIM_MIN, TRIM_MAX] et rester dans le son
    (total 0 = inconnu)."""
    T = float(total) if total and float(total) > 0 else math.inf
    mn = min(TRIM_MIN, T)
    s = max(0.0, float(start or 0))
    e = max(0.0, float(end or 0))
    if which == "move":
        d = max(mn, min(TRIM_MAX, e - s, T))
        s = min(max(0.0, s), T - d)
        e = s + d
    elif which == "end":
        e = min(max(e, s + mn), T)
        if e - s < mn:
            s = max(0.0, e - mn)
        if e - s > TRIM_MAX:
            s = e - TRIM_MAX
    else:
        e = min(e, T)
        s = max(0.0, min(s, e - mn, T - mn))
        if e - s < mn:
            e = min(T, s + mn)
        if e - s > TRIM_MAX:
            e = s + TRIM_MAX
    s, e = ms(s), ms(e)
    return {"start": s, "end": e, "dur": ms(e - s)}


def shift_lines(lines, delta, dur):
    """Les paroles sont datées depuis le début de l'extrait : le début avance de `delta` s → elles reculent
    d'autant ; celles qui sortent de l'extrait (durée `dur`) sont retirées."""
    out = []
    for ln in lines or []:
        s = ms(ln["s"] - delta)
        e = ms((ln.get("e") if ln.get("e") is not None else ln["s"] + 1) - delta)
        if e <= 0.05 or s >= dur - 0.05:
            continue
        o = {**ln, "s": max(0.0, s), "e": min(dur, e)}
        if s < 0 and isinstance(ln.get("wo"), list):  # ligne coupée au début : ses mots gardent leur vrai moment
            o["wo"] = [ms(max(0.0, x + s)) for x in ln["wo"]]
        out.append(o)
    return out


def peaks(samples, sr, a, b, bins):
    """Forme d'onde : `bins` hauteurs (0..1, crête de chaque tranche) entre a et b secondes."""
    bins = max(0, int(bins))
    out = [0.0] * bins
    if samples is None or not len(samples) or not b > a or not bins:
        return out
    per = (b - a) * sr / bins
    n = len(samples)
    top = 0.0
    for i in range(bins):
        i0 = math.floor(a * sr + i * per)
        i1 = max(i0 + 1, math.floor(a * sr + (i + 1) * per))
        lo, hi = max(0, i0), min(n, i1)
        m = 0.0
        if hi > lo:
            seg = samples[lo:hi]
            m = float(max(max(seg), -min(seg)))
        out[i] = m
        top = max(top, m)
    return [math.floor(v / top * 1000 + 0.5) / 1000 for v in out] if top > 0 else out
