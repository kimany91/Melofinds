"""Animations des paroles pour Promo (aucune, pop, rebond, glitch, lag, arcade, tremble, néon, gothique, zoom).

Une animation = un état par image (30 / s) : décalage, échelle, rotation, transparence, flou, lettres
affichées (arcade), séparation rouge/cyan (glitch), image fantôme (lag), halo (néon). Même calcul
dans le site (src/core/textfx.js) : l'aperçu du téléphone = la vidéo du PC. Les « hasards »
viennent d'un calcul fixe (même ligne → mêmes secousses partout).
"""

import math

FPS = 30
FX = {"aucune": "Aucune", "pop": "Pop", "rebond": "Rebond", "glitch": "Glitch", "lag": "Lag", "arcade": "Arcade",
      "tremble": "Tremble", "neon": "Néon", "gothique": "Gothique", "zoom": "Zoom"}
NEON = (255, 43, 214)  # halo rose néon


def rnd(seed, k):
    """Hasard fixe dans [0, 1) (identique en JS : Math.imul)."""
    h = (seed * 374761393 + k * 668265263) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h ^= h >> 16
    return h / 4294967296


def seed_of(text, i):
    s = (i + 1) * 2654435761 & 0xFFFFFFFF
    for ch in str(text)[:40]:
        s = (s * 31 + ord(ch)) & 0xFFFFFFFF
    return s


def _r(x):
    return math.floor(x * 100 + 0.5) / 100 + 0.0  # arrondi identique en JS (Math.round)


def state(fx, k, d, n, seed):
    """État de l'image k (0 = apparition) d'une ligne de d secondes et n lettres."""
    t = k / FPS
    s = {"dx": 0.0, "dy": 0.0, "sx": 1.0, "sy": 1.0, "rot": 0.0, "alpha": 1.0, "blur": 0.0, "reveal": -1, "split": 0.0,
         "gx": 0.0, "gy": 0.0, "ga": 0.0, "glow": 0.0}
    if fx == "pop":
        if t < 0.09:
            s["sx"] = s["sy"] = 1.12 - t / 0.09 * 0.12
    elif fx == "zoom":
        if t < 0.25:
            e = 1 - (1 - t / 0.25) ** 3
            s["sx"] = s["sy"] = 1.6 - 0.6 * e
            s["alpha"] = e
    elif fx == "rebond":
        a = math.exp(-6 * t)
        s["dy"] = -140 * math.exp(-7 * t) * abs(math.cos(13 * t)) if t < 0.9 else 0.0
        s["sx"] = 1 + 0.14 * a * math.sin(26 * t)
        s["sy"] = 1 - 0.14 * a * math.sin(26 * t)
        if t < 0.06:
            s["alpha"] = t / 0.06
    elif fx == "glitch":
        burst = t < 0.33 or rnd(seed, k // 3) < 0.12
        if burst:
            s["dx"] = (rnd(seed, k * 7 + 1) - 0.5) * 60
            s["dy"] = (rnd(seed, k * 7 + 2) - 0.5) * 16
            s["split"] = 8 + rnd(seed, k * 7 + 3) * 16
            s["sx"] = 1 + (rnd(seed, k * 7 + 4) - 0.5) * 0.16
            if rnd(seed, k * 7 + 5) < 0.12:
                s["alpha"] = 0.0
    elif fx == "lag":
        q = math.floor(t * 8) / 8  # images saccadées : 8 / s
        if q < 0.5:
            s["dx"] = -220 * (1 - q / 0.5)
        j = math.floor(t * 6)
        if rnd(seed, j) < 0.18:
            s["dx"] += (rnd(seed, j * 3 + 1) - 0.5) * 50
            s["dy"] += (rnd(seed, j * 3 + 2) - 0.5) * 24
            s["gx"], s["gy"], s["ga"] = -s["dx"] * 0.5 - 30, 10.0, 0.45
        elif q < 0.5:
            s["gx"], s["ga"] = 70.0, 0.35
    elif fx == "arcade":
        step = max(0.02, min(0.05, 0.6 / max(1, n)))
        shown = min(n, int(t / step) + 1)
        if shown < n:
            s["reveal"] = shown
        else:
            end = n * step
            if end <= t < end + 0.3 and math.floor((t - end) / 0.075) % 2 == 0:
                s["alpha"] = 0.35
    elif fx == "tremble":
        j = k // 2
        s["dx"] = (rnd(seed, j * 3) - 0.5) * 14
        s["dy"] = (rnd(seed, j * 3 + 1) - 0.5) * 14
        s["rot"] = (rnd(seed, j * 3 + 2) - 0.5) * 3
    elif fx == "neon":
        s["glow"] = 1.0
        if t < 0.5:
            s["alpha"] = 1.0 if rnd(seed, k) > 0.45 or k % 5 == 4 else 0.15
            s["glow"] = s["alpha"]
        elif rnd(seed, k + 999) < 0.03:
            s["alpha"] = s["glow"] = 0.3
    elif fx == "gothique":
        if t < 0.3:
            s["dy"] = -220 * (1 - (t / 0.3) ** 2)
            s["blur"] = 8 * (1 - t / 0.3)
        elif t < 0.5:
            s["dy"] = -30 * math.sin(math.pi * (t - 0.3) / 0.2)
            s["sy"], s["sx"] = 1 - 0.08 * math.sin(math.pi * (t - 0.3) / 0.2), 1 + 0.05 * math.sin(math.pi * (t - 0.3) / 0.2)
        else:
            s["rot"] = 1.2 * math.sin((t - 0.5) * 2.5)
        s["alpha"] = min(1.0, t / 0.12)
    return {key: (_r(v) if isinstance(v, float) else v) for key, v in s.items()}


def frames(fx, d, n, seed):
    """[(image de début, image de fin exclue, état)] : images identiques regroupées."""
    total = max(1, int(math.ceil(d * FPS - 1e-6)))
    out = []
    for k in range(total):
        s = state(fx, k, d, n, seed)
        if out and out[-1][2] == s:
            out[-1][1] = k + 1
        else:
            out.append([k, k + 1, s])
    return [tuple(x) for x in out]
