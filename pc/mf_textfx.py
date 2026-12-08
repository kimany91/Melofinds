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
NEON = (255, 255, 255)  # lueur blanche douce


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
    # Effets sobres, comme les vidéos de paroles pro : ils jouent à l'apparition de la phrase,
    # en petit, puis le texte reste net et immobile (lisible).
    if fx == "pop":
        if t < 0.09:
            s["sx"] = s["sy"] = 1.12 - t / 0.09 * 0.12
    elif fx == "zoom":
        if t < 0.2:
            e = 1 - (1 - t / 0.2) ** 3
            s["sx"] = s["sy"] = 1.25 - 0.25 * e
            s["alpha"] = e
    elif fx == "rebond":  # monte de 40 px, dépasse un peu, se pose
        if t < 0.4:
            u = t / 0.4 - 1
            e = 1 + 2.70158 * u ** 3 + 1.70158 * u ** 2
            s["dy"] = 40 * (1 - e)
            s["sx"] = s["sy"] = 0.9 + 0.1 * e
        s["alpha"] = min(1.0, t / 0.08)
    elif fx == "glitch":  # 0,2 s : léger décalage rouge / cyan qui se résorbe, deux petites secousses
        if k < 6:
            s["split"] = 6 * (1 - k / 6)
            if k < 4:
                s["dx"] = (rnd(seed, k) - 0.5) * 12
    elif fx == "lag":  # arrive par à-coups (10 images / s), puis reste fixe
        if t < 0.3:
            q = math.floor(t * 10) / 10
            s["dy"] = 30 * (1 - q / 0.3)
            s["alpha"] = 0.6 if q == 0 else 1.0
    elif fx == "arcade":  # lettre par lettre
        step = max(0.02, min(0.05, 0.6 / max(1, n)))
        shown = min(n, int(t / step) + 1)
        if shown < n:
            s["reveal"] = shown
    elif fx == "tremble":  # vibration fine, continue
        j = k // 2
        s["dx"] = (rnd(seed, j * 3) - 0.5) * 5
        s["dy"] = (rnd(seed, j * 3 + 1) - 0.5) * 5
        s["rot"] = (rnd(seed, j * 3 + 2) - 0.5) * 0.8
    elif fx == "neon":  # lueur douce ; deux brèves coupures à l'allumage
        s["alpha"] = 0.25 if k in (1, 4) else 1.0
        s["glow"] = s["alpha"]
    elif fx == "gothique":  # descend doucement en sortant du flou
        if t < 0.4:
            e = 1 - (1 - t / 0.4) ** 3
            s["dy"] = -40 * (1 - e)
            s["blur"] = 6 * (1 - e)
        s["alpha"] = min(1.0, t / 0.25)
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


# ---------------------------------------------------------------------------
# Déformations : le texte lui-même est découpé et déformé (pas un filtre posé dessus).
# Le bloc de texte est coupé en bandes horizontales (« rows » : chaque bande glisse de dx px) ou en
# colonnes (« cols » : chaque colonne est étirée en hauteur de ky, autour du point d'accroche du texte). u = position dans le bloc (0 → 1) : chaque appareil
# place les bandes sur son propre bloc. Change 15 fois / s ; mêmes « hasards » partout.
WARPS = {"aucune": "Aucune", "tranches": "Tranches", "onde": "Onde", "pics": "Pics", "vague": "Vague"}
WARP_STEP = 2  # images


def _cuts(n):
    return [i / n for i in range(n + 1)]


def warp(kind, k, seed):
    """Déformation de l'image k (0 = apparition) : None (texte intact) ou
    {"rows": [[u0, u1, dx]]} ou {"cols": [[u0, u1, ky]], "pin": "mid" | "top"}."""
    if kind not in WARPS or kind == "aucune":
        return None
    j = k // WARP_STEP
    t = j * WARP_STEP / FPS
    if kind == "tranches":  # glitch : le texte se déchire en tranches qui glissent, par salves
        if j >= 3 and rnd(seed, 7000 + j // 2) >= 0.3:
            return None
        n = 4 + int(rnd(seed, 7100 + j) * 5)
        cuts = sorted(rnd(seed, 7200 + j * 16 + i) for i in range(n - 1))
        cuts = [0.0] + [c for c in cuts] + [1.0]
        rows = []
        for i in range(len(cuts) - 1):
            if cuts[i + 1] - cuts[i] < 0.02:
                continue
            r = rnd(seed, 7400 + j * 16 + i)
            dx = 0.0 if r < 0.4 else (1 if r < 0.7 else -1) * (18 + 80 * rnd(seed, 7600 + j * 16 + i))
            rows.append([_r(cuts[i]), _r(cuts[i + 1]), _r(dx)])
        if rows:
            rows[-1][1] = 1.0
        return {"rows": rows}
    if kind == "onde":  # le texte ondule : chaque bande glisse sur une vague qui monte
        n = 20
        c = _cuts(n)
        return {"rows": [[_r(c[i]), _r(c[i + 1]), _r(16 * math.sin(2 * math.pi * (1.3 * (c[i] + c[i + 1]) / 2 - 1.4 * t)))] for i in range(n)]}
    n = 48
    c = _cuts(n)
    mids = [(c[i] + c[i + 1]) / 2 for i in range(n)]
    if kind == "pics":  # les lettres s'étirent en pics qui jaillissent et filent le long de la ligne
        p = (0.1 + 0.8 * rnd(seed, 1) + t * 0.75) % 1.0
        spikes = [(p, 1.2, 0.022)]
        w = j // 3
        fade = 1 - (j % 3) / 3 * 0.6
        for i in range(3):
            spikes.append((rnd(seed, 900 + w * 8 + i), (0.35 + 0.75 * rnd(seed, 1000 + w * 8 + i)) * fade, 0.012 + 0.02 * rnd(seed, 1100 + w * 8 + i)))
        ky = [min(2.6, 1 + sum(h * math.exp(-abs(u - q) / wd) for q, h, wd in spikes)) for u in mids]
        return {"cols": [[_r(c[i]), _r(c[i + 1]), _r(round(ky[i] * 50) / 50)] for i in range(n)], "pin": "mid"}
    # vague : les lettres grandissent et rétrécissent en vague, comme une onde sonore
    return {"cols": [[_r(c[i]), _r(c[i + 1]), _r(round((1 + 0.3 * math.sin(2 * math.pi * (1.2 * mids[i] - 1.3 * t))) * 50) / 50)]
                     for i in range(n)], "pin": "mid"}
