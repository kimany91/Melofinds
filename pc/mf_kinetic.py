"""Texte « géant » adaptatif (Promo) : mots énormes en vertical (empilés ou un par un), encre
blanche ou noire + couleur secondaire, et — si « Suit le son » est activé — flash, glitch, lag et
clignotement calés sur les beats du morceau (mesures mf_gen.features).

Même calcul que src/core/kinetic.js (site / téléphone) : seule la mesure de largeur des mots
diffère (ici : tables de la police .ttf ; là-bas : le navigateur)."""

import math
import re
import struct

W, H = 1080, 1920
FPS = 30
MARGIN = 70  # marge gauche / droite (px)
LAYOUTS = {"classique": "Sous-titres", "empile": "Géant empilé", "mot": "Mot par mot"}
INKS = {"blanc": (255, 255, 255), "noir": (12, 12, 12)}
ACCENTS = {"aucune": None, "rouge": (214, 20, 32), "jaune": (255, 214, 0), "vert": (60, 220, 90), "bleu": (40, 120, 255),
           "violet": (160, 70, 255), "rose": (255, 60, 160), "orange": (255, 120, 0)}
# hauteur des capitales / taille de la police, et bas des lettres sous la ligne (winDescent), par police
FONT_CAP = {'Anton': 0.86, 'Bebas Neue': 0.7, 'Archivo Black': 0.688, 'Black Ops One': 0.648, 'Permanent Marker': 0.741,
            'Rubik Spray Paint': 0.74, 'Sedgwick Ave Display': 0.813, 'Rubik Wet Paint': 0.7, 'Silkscreen': 0.625,
            'Press Start 2P': 1.0, 'VT323': 0.56, 'Bungee': 0.72, 'Rubik Glitch': 0.7, 'Rubik Dirt': 0.708,
            'UnifrakturMaguntia': 0.775, 'Pirata One': 0.771, 'Grenze Gotisch': 0.623, 'Metal Mania': 0.723,
            'New Rocker': 0.74, 'Creepster': 0.748, 'Nosifer': 0.671, 'Orbitron': 0.72, 'Monoton': 0.809,
            'Audiowide': 0.701, 'Bungee Shade': 0.73}
FONT_DESC = {'Anton': 0.329, 'Bebas Neue': 0.35, 'Archivo Black': 0.312, 'Black Ops One': 0.336, 'Permanent Marker': 0.317,
             'Rubik Spray Paint': 0.374, 'Sedgwick Ave Display': 0.551, 'Rubik Wet Paint': 0.374, 'Silkscreen': 0.25,
             'Press Start 2P': 0.374, 'VT323': 0.24, 'Bungee': 0.927, 'Rubik Glitch': 0.374, 'Rubik Dirt': 0.374,
             'UnifrakturMaguntia': 0.25, 'Pirata One': 0.279, 'Grenze Gotisch': 0.38, 'Metal Mania': 0.296,
             'New Rocker': 0.283, 'Creepster': 0.218, 'Nosifer': 0.648, 'Orbitron': 0.243, 'Monoton': 0.401,
             'Audiowide': 0.285, 'Bungee Shade': 0.927}
GLUE = set("""le la les l' un une des du de d' au aux à a en dans sur sous pour par avec sans chez et ou mais donc ni car que
qu' qui je j' tu il elle on nous vous ils elles me m' te t' se s' ne n' mon ma mes ton ta tes son sa ses ce c' y si""".split())


def rnd(seed, k):
    """Hasard reproductible (identique à kinetic.js)."""
    x = (seed * 374761393 + k * 668265263) & 0xFFFFFFFF
    x = ((x ^ (x >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((x ^ (x >> 16)) & 0xFFFF) / 65536.0


def _r(x):
    return math.floor(x * 100 + 0.5) / 100 + 0.0


def syllables(w):
    return max(1, len(re.findall(r"[aeiouyàâéèêëîïôûùü]+", str(w).lower())))


def is_glue(w):
    """Petit mot (« me », « la », « j'me »…) : plus petit dans le texte géant."""
    b = re.sub(r"[^\w']", "", str(w).lower().replace("’", "'"))
    if len(b.replace("'", "")) > 3:
        return False
    return not b or b in GLUE or b.endswith("'") or all(p in GLUE or p + "'" in GLUE for p in b.split("'") if p)


def word_times(line):
    """Moment où chaque mot de la ligne est dit : les temps des mots si la ligne vient de Whisper
    (« wo » : décalages depuis le début de la ligne), sinon répartis selon les syllabes (~5 / s)."""
    words = str(line.get("t") or "").split()
    s, e = float(line["s"]), float(line["e"])
    wo = line.get("wo")
    if isinstance(wo, list) and len(wo) == len(words):
        out, prev = [], s
        for o in wo:
            t = min(e - 0.05, max(prev, s + float(o)))
            out.append(_r(t))
            prev = t
        return out
    sy = [syllables(w) for w in words]
    tot = float(sum(sy)) or 1.0
    span = min(e - s, max(0.25 * len(words), tot / 5.0))
    out, acc = [], 0
    for n in sy:
        out.append(_r(s + span * acc / tot))
        acc += n
    return out


def accent_word(words):
    """Le mot qui prend la couleur secondaire : le plus long qui n'est pas un petit mot."""
    best, bl = -1, 0
    for i, w in enumerate(words):
        n = len(re.sub(r"[^\w]", "", w))
        if not is_glue(w) and n > bl:
            best, bl = i, n
    return best


def layout(widths, words, font, layout_="empile", pos="centre", scale=1.0):
    """Largeur des mots (en « em » : largeur / taille de police) → [{x, y (ligne de base), em (taille
    de police en px)}]. Chaque mot remplit la largeur, sans dépasser une hauteur maximum ; les petits
    mots (« me », « de »…) plus petits ; le bloc reste dans l'écran."""
    cap = FONT_CAP.get(font, 0.72)
    avail = W - 2 * MARGIN
    scale = max(0.6, min(1.6, float(scale or 1)))
    if layout_ == "mot":
        out = []
        for w, wd in zip(words, widths):
            em = min(avail / max(0.05, wd), 560 * scale / cap)
            ch = em * cap
            y = {"haut": 300 + ch, "bas": H - 380}.get(pos, H / 2 + ch / 2)
            out.append({"x": _r((W - wd * em) / 2), "y": _r(y), "em": _r(em)})
        return out
    ems = []
    for w, wd in zip(words, widths):
        lim = (420 if len(words) > 1 else 520) * scale * (0.62 if is_glue(w) and len(words) > 1 else 1.0)
        ems.append(min(avail / max(0.05, wd), lim / cap))
    caps = [e * cap for e in ems]
    gaps = [max(14.0, 0.1 * c) for c in caps]
    tot = sum(caps) + sum(gaps[:-1])
    k = min(1.0, 1300.0 / tot) if tot else 1.0
    ems, caps, gaps = [e * k for e in ems], [c * k for c in caps], [g * k for g in gaps]
    tot *= k
    top = {"haut": 300.0, "bas": H - 380.0 - tot}.get(pos, (H - tot) / 2)
    out, y = [], top
    for i, e in enumerate(ems):
        y += caps[i]
        out.append({"x": float(MARGIN), "y": _r(y), "em": _r(e)})
        y += gaps[i]
    return out


def state(k, feats, seed, adapt):
    """Réaction d'un mot au son à l'image k : {flash (0/1 : couleur échangée), dx, split (copie
    décalée), sc (taille), alpha}. Sans « Suit le son » : immobile."""
    s = {"flash": 0, "dx": 0.0, "split": 0.0, "sc": 1.0, "alpha": 1.0}
    if not adapt or not feats:
        return s
    f = feats[min(len(feats) - 1, max(0, k))]
    beat, hi = float(f.get("beat", 0)), float(f.get("h", 0))
    if beat >= 0.55:
        s["flash"] = 1
    if beat >= 0.3:  # glitch : le mot saute de côté, une copie décalée traîne
        s["dx"] = _r((rnd(seed, k) - 0.5) * 44 * beat)
        s["split"] = _r(10 + 18 * beat)
    if beat >= 0.75 and rnd(seed, k + 101) < 0.35:  # lag : une image du mot sautée
        s["alpha"] = 0.0
    elif hi >= 0.8 and rnd(seed, k + 211) < 0.18:  # clignote sur les charleys
        s["alpha"] = 0.35
    s["sc"] = _r(1 + 0.05 * beat)
    return s


def seed_of(text, i):
    h = 7 + i * 131
    for ch in str(text):
        h = (h * 31 + ord(ch)) & 0x7FFFFFFF
    return h


def colors(ink, accent, flash, is_accent):
    """(couleur du mot, couleur du contour / de la copie décalée)."""
    a = ACCENTS.get(accent)
    base = INKS.get(ink) or INKS["blanc"]
    other = INKS["noir"] if base == INKS["blanc"] else INKS["blanc"]
    col = a if (a and is_accent) else base
    if flash:  # beat : la couleur s'échange (encre ↔ couleur secondaire, sinon blanc ↔ noir)
        col = (base if col == a else a) if a else other
    return col, (a or other)


def plan(lines, font, measure, layout_="empile", pos="centre", scale=1.0, case="upper", ink="blanc", accent="aucune",
         adapt=False, feats=None, dur=None):
    """Lignes → morceaux à dessiner [{t0, t1, w (texte), x, y, em, col, alt, dx, split, sc, alpha, ...}]
    (un par mot et par état ; les états identiques qui se suivent sont fusionnés)."""
    out = []
    for i, x in enumerate(lines):
        raw = str(x.get("t") or "").split()
        if not raw:
            continue
        words = [w.upper() if case == "upper" else w.lower() if case == "lower" else w for w in raw]
        times = word_times(x)
        acc = accent_word(raw) if ACCENTS.get(accent) else -1
        seed = seed_of(x.get("t"), i)
        spans = []
        if layout_ == "mot":
            for j in range(len(words)):
                spans.append((j, times[j], times[j + 1] if j + 1 < len(words) else float(x["e"])))
        else:
            spans = [(j, times[j], float(x["e"])) for j in range(len(words))]
        lay = layout([measure(w) for w in words], words, font, layout_, pos, scale)
        for j, t0, t1 in spans:
            if t1 - t0 < 0.02:
                continue
            hit = False  # « Suit le son » : un mot dit pile sur un beat prend aussi la couleur secondaire
            if adapt and feats and int(t0 * FPS) < len(feats):
                k0 = int(t0 * FPS)
                hit = max(float(feats[min(len(feats) - 1, q)].get("beat", 0)) for q in range(k0, k0 + 3)) >= 0.5
            is_acc = j == acc or hit
            k0, k1 = int(math.floor(t0 * FPS + 1e-6)), int(math.ceil(t1 * FPS - 1e-6))
            cur = None
            for k in range(k0, max(k0 + 1, k1)):
                st = state(k, feats, seed + j * 17, adapt)
                col, alt = colors(ink, accent, st["flash"], is_acc)
                key = (col, alt, st["dx"], st["split"], st["sc"], st["alpha"])
                a, b = max(t0, k / FPS), min(t1, (k + 1) / FPS)
                if cur and cur["key"] == key:
                    cur["t1"] = b
                    continue
                cur = {"key": key, "t0": a, "t1": b, "w": words[j], "x": lay[j]["x"], "y": lay[j]["y"], "em": lay[j]["em"],
                       "col": col, "alt": alt, "dx": st["dx"], "split": st["split"], "sc": st["sc"], "alpha": st["alpha"]}
                out.append(cur)
    for p in out:
        p.pop("key", None)
        p["t0"], p["t1"] = _r(p["t0"]), _r(p["t1"])
    return [p for p in out if p["t1"] - p["t0"] >= 0.01]


# ---------- largeur des mots : tables de la police (.ttf), sans rien installer

class TTF:
    def __init__(self, path):
        with open(path, "rb") as fh:
            b = fh.read()
        n = struct.unpack(">H", b[4:6])[0]
        t = {}
        for i in range(n):
            tag, _cs, off, ln = struct.unpack(">4sIII", b[12 + 16 * i:28 + 16 * i])
            t[tag.decode("latin-1")] = (off, ln)
        self.upm = struct.unpack(">H", b[t["head"][0] + 18:t["head"][0] + 20])[0]
        nh = struct.unpack(">H", b[t["hhea"][0] + 34:t["hhea"][0] + 36])[0]
        ho = t["hmtx"][0]
        self.adv = [struct.unpack(">H", b[ho + 4 * i:ho + 4 * i + 2])[0] for i in range(nh)]
        self.cmap = self._cmap(b, t["cmap"][0])

    @staticmethod
    def _cmap(b, base):
        n = struct.unpack(">H", b[base + 2:base + 4])[0]
        subs = []
        for i in range(n):
            pid, eid, off = struct.unpack(">HHI", b[base + 4 + 8 * i:base + 12 + 8 * i])
            fmt = struct.unpack(">H", b[base + off:base + off + 2])[0]
            subs.append((0 if fmt == 12 else 1 if fmt == 4 else 9, base + off, fmt))
        subs.sort()
        out = {}
        for _p, o, fmt in subs:
            if fmt == 12:
                ng = struct.unpack(">I", b[o + 12:o + 16])[0]
                for i in range(ng):
                    a, z, g = struct.unpack(">III", b[o + 16 + 12 * i:o + 28 + 12 * i])
                    for c in range(a, min(z, 0x2FFFF) + 1):
                        out.setdefault(c, g + c - a)
                return out
            if fmt == 4:
                sc = struct.unpack(">H", b[o + 6:o + 8])[0] // 2
                ends = struct.unpack(f">{sc}H", b[o + 14:o + 14 + 2 * sc])
                so = o + 16 + 2 * sc
                starts = struct.unpack(f">{sc}H", b[so:so + 2 * sc])
                deltas = struct.unpack(f">{sc}h", b[so + 2 * sc:so + 4 * sc])
                ro = so + 4 * sc
                ranges = struct.unpack(f">{sc}H", b[ro:ro + 2 * sc])
                for i in range(sc):
                    for c in range(starts[i], ends[i] + 1):
                        if c == 0xFFFF:
                            continue
                        if ranges[i] == 0:
                            g = (c + deltas[i]) & 0xFFFF
                        else:
                            p = ro + 2 * i + ranges[i] + 2 * (c - starts[i])
                            g = struct.unpack(">H", b[p:p + 2])[0]
                            g = (g + deltas[i]) & 0xFFFF if g else 0
                        out.setdefault(c, g)
                return out
        return out

    def width(self, text):
        """Largeur du texte en « em » (sans crénage)."""
        tot = 0
        for ch in str(text):
            g = self.cmap.get(ord(ch), 0)
            tot += self.adv[min(g, len(self.adv) - 1)]
        return tot / self.upm


_TTF = {}


def measurer(path):
    """Fonction mot → largeur en em."""
    try:
        f = _TTF.get(str(path)) or TTF(path)
        _TTF[str(path)] = f
    except (OSError, KeyError, struct.error, IndexError, ValueError):
        f = None

    def m(w):
        return f.width(w) if f else 0.55 * len(w)
    return m
