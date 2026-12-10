"""Animations des paroles pour Promo (fondu, montée, glisse, mot à mot, mise au point, lueur, machine, pop, zoom,
choc, rebond, saccade, glitch, tremble).

Une animation = un état par image (30 / s) : décalage, échelle, rotation, transparence, flou, lettres
affichées (machine, mot à mot : reveal lettres pleines puis rr lettres à l'opacité ra), dédoublement (glitch),
image fantôme, halo (lueur). Même calcul dans le site (src/core/textfx.js) : l'aperçu du téléphone = la vidéo
du PC. Les « hasards » viennent d'un calcul fixe (même ligne → mêmes secousses partout).
"""

import math

FPS = 30
FX = {"aucune": "Aucune", "fondu": "Fondu", "montee": "Montée", "glisse": "Glisse", "cascade": "Mot à mot",
      "gothique": "Mise au point", "neon": "Lueur", "arcade": "Machine", "pop": "Pop", "zoom": "Zoom", "choc": "Choc",
      "rebond": "Rebond", "lag": "Saccade", "glitch": "Glitch", "tremble": "Tremble"}
NEON = (255, 255, 255)  # lueur blanche douce
SPLIT = ((235, 64, 90), (64, 200, 235))  # glitch : dédoublement discret (couleurs adoucies)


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


def _smooth(x):
    return x * x * (3 - 2 * x)


def _out3(u):
    v = 1 - u
    return 1 - v * v * v


def _out4(u):
    v = 1 - u
    return 1 - v * v * v * v


def words_of(text):
    """Mots de la ligne : [début, longueur] en lettres (séparés par des espaces)."""
    out = []
    for i, ch in enumerate(str(text)):
        if ch == " ":
            continue
        if out and out[-1][0] + out[-1][1] == i:
            out[-1][1] += 1
        else:
            out.append([i, 1])
    return out


def state(fx, k, d, n, seed, text=""):
    """État de l'image k (0 = apparition) d'une ligne de d secondes et n lettres (text : la ligne, pour « mot à mot »).
    reveal >= 0 : seules les reveal premières lettres sont montrées, puis rr lettres à l'opacité ra (le reste attend)."""
    t = k / FPS
    s = {"dx": 0.0, "dy": 0.0, "sx": 1.0, "sy": 1.0, "rot": 0.0, "alpha": 1.0, "blur": 0.0, "reveal": -1, "rr": 0, "ra": 0.0,
         "split": 0.0, "gx": 0.0, "gy": 0.0, "ga": 0.0, "glow": 0.0}
    # Effets sobres, comme les vidéos de paroles pro : courbes douces, l'effet joue à l'apparition de la phrase,
    # puis le texte reste net et immobile (lisible). Fondu / Montée / Glisse s'effacent aussi en douceur à la fin.
    out = min(1.0, (d - t) / 0.12) if d >= 0.8 else 1.0
    if fx == "fondu":
        s["alpha"] = _smooth(min(1.0, t / 0.3)) * out
    elif fx == "montee":
        s["dy"] = 26 * (1 - _out4(min(1.0, t / 0.45)))
        s["alpha"] = _smooth(min(1.0, t / 0.25)) * out
    elif fx == "glisse":
        s["dx"] = -46 * (1 - _out4(min(1.0, t / 0.4)))
        s["alpha"] = _smooth(min(1.0, t / 0.22)) * out
    elif fx == "cascade":  # les mots arrivent l'un après l'autre en fondu
        ws = words_of(text)
        if len(ws) > 1:
            iv = min(0.18, max(0.06, d * 0.45 / len(ws)))
            j = min(len(ws) - 1, math.floor(t / iv + 1e-9))
            a = min(1.0, (t - j * iv) / iv)
            if j < len(ws) - 1 or a < 1:
                s["reveal"], s["rr"], s["ra"] = ws[j][0], ws[j][1], _smooth(a)
        else:
            s["alpha"] = _smooth(min(1.0, t / 0.15))
    elif fx == "pop":
        s["sx"] = s["sy"] = 1.07 - 0.07 * _out3(min(1.0, t / 0.12))
    elif fx == "zoom":
        e = _out3(min(1.0, t / 0.25))
        s["sx"] = s["sy"] = 1.15 - 0.15 * e
        s["alpha"] = e
    elif fx == "choc":  # arrive gros et flou, se pose net en 4 images
        e = _out3(min(1.0, t / 0.14))
        s["sx"] = s["sy"] = 1.2 - 0.2 * e
        s["blur"] = 3 * (1 - e)
    elif fx == "rebond":  # monte de 30 px, dépasse à peine, se pose
        if t < 0.4:
            u = t / 0.4 - 1
            e = 1 + 2.2 * u * u * u + 1.2 * u * u
            s["dy"] = 30 * (1 - e)
            s["sx"] = s["sy"] = 0.94 + 0.06 * e
        s["alpha"] = min(1.0, t / 0.1)
    elif fx == "glitch":  # 5 images : léger dédoublement qui se résorbe, deux petites secousses
        if k < 5:
            s["split"] = 4 * (1 - k / 5)
            if k < 3:
                s["dx"] = (rnd(seed, k) - 0.5) * 10
    elif fx == "lag":  # arrive par à-coups (10 images / s), puis reste fixe
        if t < 0.3:
            q = math.floor(t * 10) / 10
            s["dy"] = 30 * (1 - q / 0.3)
            s["alpha"] = 0.6 if q == 0 else 1.0
    elif fx == "arcade":  # lettre par lettre, chaque lettre apparaît en fondu
        step = max(0.02, min(0.05, 0.6 / max(1, n)))
        shown = math.floor(t / step + 1e-9)
        if shown < n:
            s["reveal"], s["rr"], s["ra"] = shown, 1, t / step - shown
    elif fx == "tremble":  # vibration fine, continue
        j = k // 3
        s["dx"] = (rnd(seed, j * 3) - 0.5) * 3
        s["dy"] = (rnd(seed, j * 3 + 1) - 0.5) * 3
        s["rot"] = (rnd(seed, j * 3 + 2) - 0.5) * 0.4
    elif fx == "neon":  # la lueur monte doucement, sans clignoter
        s["alpha"] = _smooth(min(1.0, t / 0.2))
        s["glow"] = _smooth(min(1.0, t / 0.5))
    elif fx == "gothique":  # sort du flou en descendant un peu
        e = _out3(min(1.0, t / 0.45))
        s["dy"] = -18 * (1 - e)
        s["blur"] = 7 * (1 - e)
        s["alpha"] = _smooth(min(1.0, t / 0.3))
    return {key: (_r(float(v)) if key not in ("reveal", "rr") else int(v)) for key, v in s.items()}


def frames(fx, d, n, seed, text=""):
    """[(image de début, image de fin exclue, état)] : images identiques regroupées."""
    total = max(1, int(math.ceil(d * FPS - 1e-6)))
    out = []
    for k in range(total):
        s = state(fx, k, d, n, seed, text)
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
WARPS = {"aucune": "Aucune", "coupure": "Coupure", "signal": "No signal", "encre": "Encre", "epines": "Épines", "biais": "Biais",
         "etire": "Étiré", "tranches": "Tranches", "onde": "Onde", "pics": "Pics", "vague": "Vague"}
WARP_STEP = 2  # images


def _cuts(n):
    return [i / n for i in range(n + 1)]


DRIP_V, SPIKE_V = 0.6, 0.4  # où commence la coulure / l'épine, dans la hauteur de la zone du texte


def _q50(x):
    return math.floor(x * 50 + 0.5) / 50  # arrondi au 1/50 identique en JS (Math.round)


def warp(kind, k, seed):
    """Déformation de l'image k (0 = apparition) : None (texte intact) ou
    {"rows": [[u0, u1, dx]]} (ou [u0, u1, dx, a] : bande à l'opacité a) ou
    {"cols": [[u0, u1, ky]], "pin": "mid"} (colonnes étirées autour du milieu du texte) ou
    {"cols": …, "pin": "drip" | "spike"} : texte intact, seul le bas des lettres coule vers le bas (sous DRIP_V
    de la zone) ou seul leur haut jaillit vers le haut (au-dessus de SPIKE_V) — l'autre ligne ne bouge pas."""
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
    q, w = j % 12, j // 12  # après l'apparition : une petite secousse possible toutes les 0,8 s
    kick = j >= 12 and q < 3 and rnd(seed, 3100 + w) < 0.5
    sign = 1 if rnd(seed, 3300 + w) < 0.5 else -1
    if kind == "coupure":  # coupé net en deux : les deux moitiés glissent en sens contraire, puis se recollent
        cut, off = 0.42 + 0.16 * rnd(seed, 3), 44 * (1 - _out3(min(1.0, t / 0.35)))
        if kick:
            cut, off = 0.3 + 0.4 * rnd(seed, 3200 + w), (22, -10, 4)[q] * sign
        if abs(off) < 0.5:
            return None
        return {"rows": [[0.0, _r(cut), _r(-off)], [_r(cut), 1.0, _r(off)]]}
    if kind == "biais":  # le texte arrive penché (cisaillé) et se redresse ; petits coups de biais ensuite
        sh = 60 * (1 - _out3(min(1.0, t / 0.3)))
        if kick:
            sh = (26, -12, 5)[q] * sign
        if abs(sh) < 0.5:
            return None
        c = _cuts(16)
        return {"rows": [[_r(c[i]), _r(c[i + 1]), _r(sh * (0.5 - (c[i] + c[i + 1]) / 2))] for i in range(16)]}
    if kind == "etire":  # le texte arrive étiré en hauteur et se tasse d'un coup ; petits rebonds ensuite
        ky = 1 + 0.45 * (1 - _out3(min(1.0, t / 0.3)))
        if kick:
            ky = (1.25, 1.1, 1.03)[q]
        ky = _q50(ky)
        if ky == 1:
            return None
        return {"cols": [[0.0, 1.0, _r(ky)]], "pin": "mid"}
    if kind == "signal":  # « no signal » : lignes de balayage, bandes qui décrochent et lignes qui sautent, par salves
        n = 24
        c = _cuts(n)
        dx, a = [0.0] * n, [1.0 if i % 2 == 0 else 0.72 for i in range(n)]
        if j < 4:  # l'image s'accroche à l'apparition
            for i in range(n):
                if rnd(seed, 5000 + j * 32 + i) < 0.55:
                    dx[i] = (rnd(seed, 5100 + j * 32 + i) - 0.5) * 90 * (1 - j / 4)
                if rnd(seed, 5200 + j * 32 + i) < 0.15:
                    a[i] = 0.25
        else:
            b = j // 9
            if j % 9 < 2 and rnd(seed, 5300 + b) < 0.45:
                i0 = int(rnd(seed, 5400 + b) * (n - 4))
                for i in range(i0, i0 + 2 + int(rnd(seed, 5500 + b) * 4)):
                    dx[i] = (1 if rnd(seed, 5600 + b) < 0.5 else -1) * (12 + 28 * rnd(seed, 5700 + b * 8 + i % 8))
                a[int(rnd(seed, 5800 + b) * n)] = 0.15
        return {"rows": [[_r(c[i]), _r(c[i + 1]), _r(dx[i]), _r(a[i])] for i in range(n)]}
    n = 48
    c = _cuts(n)
    mids = [(c[i] + c[i + 1]) / 2 for i in range(n)]
    if kind == "encre":  # l'encre coule : quelques lettres s'allongent vers le bas, lentement, puis restent
        drips = []
        for i in range(5 + int(rnd(seed, 40) * 3)):
            g = _out3(max(0.0, min(1.0, (t - 0.6 * rnd(seed, 60 + i)) / 1.0)))
            drips.append((rnd(seed, 50 + i), (0.5 + 0.9 * rnd(seed, 70 + i)) * g, 0.006 + 0.006 * rnd(seed, 80 + i)))
        ky = [min(2.4, 1 + sum(h * math.exp(-abs(u - p) / wd) for p, h, wd in drips)) for u in mids]
        return {"cols": [[_r(c[i]), _r(c[i + 1]), _r(_q50(ky[i]))] for i in range(n)], "pin": "drip"}
    if kind == "epines":  # des épines fines jaillissent du haut des lettres, par salves, et retombent
        b, q6 = j // 6, j % 6
        fall = (1 - q6 / 6) ** 2
        spikes = [(rnd(seed, 1300 + b * 8 + i), (0.6 + 0.9 * rnd(seed, 1400 + b * 8 + i)) * fall * (1.3 if b == 0 else 1), 0.006 + 0.006 * rnd(seed, 1500 + b * 8 + i))
                  for i in range(4 + int(rnd(seed, 1200 + b) * 3))]
        ky = [min(2.6, 1 + sum(h * math.exp(-abs(u - p) / wd) for p, h, wd in spikes)) for u in mids]
        return {"cols": [[_r(c[i]), _r(c[i + 1]), _r(_q50(ky[i]))] for i in range(n)], "pin": "spike"}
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
