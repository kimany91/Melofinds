"""Texte « géant » adaptatif (Promo) : la ligne est découpée en « plans » selon le temps de chaque
mot (un mot qui dure assez → seul, en pleine largeur ; une phrase rapide qui tient → sur une ligne ;
sinon quelques mots empilés), placés différemment d'un plan à l'autre ; encre
blanche ou noire + couleur secondaire, et — si « Suit le son » est activé — une réaction sobre aux
vrais coups du morceau (mesures mf_gen.features) : pulsation, décalage net sur les plus gros coups.

Même calcul que src/core/kinetic.js (site / téléphone) : seule la mesure de largeur des mots
diffère (ici : tables de la police .ttf ; là-bas : le navigateur)."""

import math
import re
import struct

W, H = 1080, 1920
FPS = 30
MARGIN = 70  # marge gauche / droite (px)


def side(m):
    """Marge sur les côtés (réglage 0..1) → px de chaque côté : 70 px, jusqu'à 320 px."""
    try:
        m = float(m)
    except (TypeError, ValueError):
        m = 0.0
    if m != m:
        m = 0.0
    return MARGIN + 250 * max(0.0, min(1.0, m))


def clamp_scale(s):
    """Taille (0.4..1.6), bornée comme partout."""
    try:
        s = float(s or 1)
    except (TypeError, ValueError):
        s = 1.0
    return max(0.4, min(1.6, s or 1.0))


def zoom(scale, marge):
    """Zoom de tout le texte : taille sous 1 et marge réduisent tout du même facteur (le texte le plus large
    laisse alors la marge choisie de chaque côté). Au-dessus de 1, la taille agrandit les mots qui ont la place."""
    return min(1.0, clamp_scale(scale)) * (W - 2 * side(marge)) / (W - 2 * MARGIN)


def _zoom_at(at, z, cap):
    # un plan réduit d'un bloc autour de son centre (milieu de l'écran en largeur) : les mots gardent leurs proportions
    if abs(z - 1) < 1e-9 or not at:
        return at
    top, bot = min(o["y"] - o["em"] * cap for o in at), max(o["y"] for o in at)
    cy, cx = (top + bot) / 2, W / 2
    return [{"x": _r(cx + (o["x"] - cx) * z), "y": _r(cy + (o["y"] - cy) * z), "em": _r(o["em"] * z)} for o in at]
LAYOUTS = {"classique": "Sous-titres", "empile": "Géant (plans variés)", "mot": "Mot par mot"}
INKS = {"blanc": (255, 255, 255), "noir": (12, 12, 12)}
ACCENTS = {"aucune": None, "rouge": (214, 20, 32), "jaune": (255, 214, 0), "vert": (60, 220, 90), "bleu": (40, 120, 255),
           "violet": (160, 70, 255), "rose": (255, 60, 160), "orange": (255, 120, 0)}
# hauteur des capitales / taille de la police, et bas des lettres sous la ligne (winDescent), par police
FONT_CAP = {'Anton': 0.86, 'Bebas Neue': 0.7, 'Archivo Black': 0.688, 'Black Ops One': 0.648, 'Permanent Marker': 0.741,
            'Rubik Spray Paint': 0.74, 'Sedgwick Ave Display': 0.813, 'Rubik Wet Paint': 0.7, 'Silkscreen': 0.625,
            'Press Start 2P': 1.0, 'VT323': 0.56, 'Bungee': 0.72, 'Rubik Glitch': 0.7, 'Rubik Dirt': 0.708,
            'UnifrakturMaguntia': 0.775, 'Pirata One': 0.771, 'Grenze Gotisch': 0.623, 'Metal Mania': 0.723,
            'New Rocker': 0.74, 'Creepster': 0.748, 'Nosifer': 0.671, 'Orbitron': 0.72, 'Monoton': 0.809,
            'Audiowide': 0.701, 'Bungee Shade': 0.73,
            'Staatliches': 0.696, 'League Gothic': 0.735, 'Alfa Slab One': 0.778, 'Passion One': 0.621, 'Russo One': 0.7, 'Titan One': 0.71, 'Bowlby One SC': 0.742, 'Oswald': 0.81, 'Teko': 0.642, 'Rubik Mono One': 0.7, 'Big Shoulders Stencil Display': 0.8, 'Bangers': 0.74, 'Knewave': 0.786, 'Rock Salt': 1.041, 'Rubik Puddles': 0.76, 'Finger Paint': 0.742, 'Sedgwick Ave': 0.858, 'Lacquer': 0.653, 'Pixelify Sans': 0.638, 'Jersey 10': 0.536, 'Tiny5': 0.625, 'Micro 5': 0.455, 'Bungee Inline': 0.72, 'Rubik Glitch Pop': 0.707, 'Rubik Distressed': 0.734, 'Rubik Burned': 0.711, 'Rubik Maze': 0.696, 'Rubik Microbe': 0.696, 'Rubik Vinyl': 0.736, 'Monofett': 0.669, 'Germania One': 0.712, 'MedievalSharp': 0.738, 'Jacquard 24': 0.581, 'Fruktur': 0.747, 'Eater': 0.834, 'Butcherman': 0.737, 'Rye': 0.757, 'Frijole': 0.754, 'Rubik Beastly': 0.79, 'Spicy Rice': 0.723, 'Ranchers': 0.818, 'Zen Dots': 0.715, 'Wallpoet': 0.575, 'Michroma': 0.75, 'Iceland': 0.49, 'Aldrich': 0.7, 'Quantico': 0.7, 'Chakra Petch': 0.7, 'Major Mono Display': 0.696, 'Bungee Outline': 0.73, 'Faster One': 0.625}
FONT_DESC = {'Anton': 0.329, 'Bebas Neue': 0.35, 'Archivo Black': 0.312, 'Black Ops One': 0.336, 'Permanent Marker': 0.317,
             'Rubik Spray Paint': 0.374, 'Sedgwick Ave Display': 0.551, 'Rubik Wet Paint': 0.374, 'Silkscreen': 0.25,
             'Press Start 2P': 0.374, 'VT323': 0.24, 'Bungee': 0.927, 'Rubik Glitch': 0.374, 'Rubik Dirt': 0.374,
             'UnifrakturMaguntia': 0.25, 'Pirata One': 0.279, 'Grenze Gotisch': 0.38, 'Metal Mania': 0.296,
             'New Rocker': 0.283, 'Creepster': 0.218, 'Nosifer': 0.648, 'Orbitron': 0.243, 'Monoton': 0.401,
             'Audiowide': 0.285, 'Bungee Shade': 0.927,
             'Staatliches': 0.306, 'League Gothic': 0.25, 'Alfa Slab One': 0.327, 'Passion One': 0.266, 'Russo One': 0.279, 'Titan One': 0.175, 'Bowlby One SC': 0.428, 'Oswald': 0.377, 'Teko': 0.475, 'Rubik Mono One': 0.306, 'Big Shoulders Stencil Display': 0.365, 'Bangers': 0.356, 'Knewave': 0.385, 'Rock Salt': 0.77, 'Rubik Puddles': 0.374, 'Finger Paint': 0.377, 'Sedgwick Ave': 0.551, 'Lacquer': 0.557, 'Pixelify Sans': 0.289, 'Jersey 10': 0.268, 'Tiny5': 0.5, 'Micro 5': 0.279, 'Bungee Inline': 0.927, 'Rubik Glitch Pop': 0.36, 'Rubik Distressed': 0.374, 'Rubik Burned': 0.374, 'Rubik Maze': 0.374, 'Rubik Microbe': 0.374, 'Rubik Vinyl': 0.374, 'Monofett': 0.154, 'Germania One': 0.25, 'MedievalSharp': 0.265, 'Jacquard 24': 0.581, 'Fruktur': 0.272, 'Eater': 0.449, 'Butcherman': 0.666, 'Rye': 0.264, 'Frijole': 0.329, 'Rubik Beastly': 0.374, 'Spicy Rice': 0.358, 'Ranchers': 0.205, 'Zen Dots': 0.3, 'Wallpoet': 0.196, 'Michroma': 0.281, 'Iceland': 0.22, 'Aldrich': 0.286, 'Quantico': 0.367, 'Chakra Petch': 0.566, 'Major Mono Display': 0.223, 'Bungee Outline': 0.927, 'Faster One': 0.372}
GLUE = set("""le la les l' un une des du de d' au aux à a en dans sur sous pour par avec sans chez et ou mais donc ni car que
qu' qui je j' tu il elle on nous vous ils elles me m' te t' se s' ne n' mon ma mes ton ta tes son sa ses ce c' y si""".split())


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


ELIDED = re.compile(r"^[^\W\d_]{1,3}['’]$")


def tokens(text):
    """Mots de la ligne, avec l'indice du 1er morceau : une élision suivie d'une espace (« j' »,
    « m' », « qu' »…) est recollée au mot d'après → « j'm'arrêterais » n'est jamais coupé."""
    out = []
    glue = False
    for i, w in enumerate(str(text or "").split()):
        if glue and out:
            out[-1] = (out[-1][0] + w, out[-1][1])
        else:
            out.append((w, i))
        glue = bool(ELIDED.match(w))
    return out


def join_elided(text):
    """Le texte d'une ligne avec les élisions recollées (sous-titres classiques)."""
    return " ".join(w for w, _ in tokens(text))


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


def layout(widths, words, font, layout_="empile", pos="centre", scale=1.0, marge=0.0):
    """Largeur des mots (en « em » : largeur / taille de police) → [{x, y (ligne de base), em (taille
    de police en px)}]. Chaque mot remplit la largeur, sans dépasser une hauteur maximum ; les petits
    mots (« me », « de »…) plus petits ; le bloc reste dans l'écran."""
    cap = FONT_CAP.get(font, 0.72)
    z = zoom(scale, marge)
    at = _layout_at(widths, words, cap, layout_, pos, scale)
    return [_zoom_at([o], z, cap)[0] for o in at] if layout_ == "mot" else _zoom_at(at, z, cap)


def _layout_at(widths, words, cap, layout_, pos, scale):
    avail = W - 2 * MARGIN
    scale = max(1.0, clamp_scale(scale))
    if layout_ == "mot":
        out = []
        for w, wd in zip(words, widths):
            em = min(avail / max(0.05, wd), 560 * scale / cap)
            ch = em * cap
            y = {"haut": 300 + ch, "bas": H - 380}.get(pos) or max(300 + ch, min(H - 380, CENTRE.get(pos, H / 2) + ch / 2))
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
    top = {"haut": 300.0, "bas": H - 380.0 - tot}.get(pos)
    if top is None:
        top = _top(CENTRE.get(pos, H / 2), tot)
    out, y = [], top
    for i, e in enumerate(ems):
        y += caps[i]
        out.append({"x": float(MARGIN), "y": _r(y), "em": _r(e)})
        y += gaps[i]
    return out


def hits(feats):
    """Les vrais coups du morceau (kicks) : [[image, force, niveau]] — montée nette de la basse,
    0,2 s d'écart minimum. Niveau 1 : les plus forts (40 %) ; 2 : les plus gros (12 %), au plus un
    toutes les 1,5 s. Rien au hasard : seulement ce qu'on entend."""
    out, prev, last = [], 0.0, -99
    for k, f in enumerate(feats or []):
        b = float(f.get("beat", 0))
        if b - prev >= 0.3 and b >= 0.5 and k - last >= 6:
            out.append([k, _r(min(1.0, b - prev) * (0.6 + 0.4 * float(f.get("b", 0)))), 0])
            last = k
        prev = b
    if out:
        ss = sorted(h[1] for h in out)
        strong = ss[int(len(ss) * 0.6)] if len(ss) >= 3 else ss[0]
        big = ss[int(len(ss) * 0.88)] if len(ss) >= 8 else 9.0
        lastbig = -999
        for h in out:
            if h[1] >= strong:
                h[2] = 1
            if h[1] >= big and h[0] - lastbig >= 45:
                h[2], lastbig = 2, h[0]
    return out


def _last_hit(H, k):
    lo, hi = 0, len(H)
    while lo < hi:  # dernier coup avant (ou à) l'image k
        mid = (lo + hi) // 2
        if H[mid][0] <= k:
            lo = mid + 1
        else:
            hi = mid
    return H[lo - 1] if lo else None


def react(k, H):
    """Réaction du texte à l'image k : petite pulsation qui retombe après chaque coup (plus marquée
    sur les coups forts) ; sur les plus gros coups seulement, un décalage net de 3 images."""
    s = {"dx": 0.0, "split": 0.0, "sc": 1.0}
    h = _last_hit(H, k) if H else None
    if h:
        d = k - h[0]
        if d < 6:
            e = (1 - d / 6.0) ** 2
            s["sc"] = _r(1 + (0.08 if h[2] else 0.035) * e)
        if h[2] == 2 and d < 3:
            s["dx"], s["split"] = (20.0, -8.0, 3.0)[d], (16.0, 7.0, 0.0)[d]
    return s


def colors(ink, accent, is_accent):
    """(couleur du mot, couleur de la copie décalée) : la couleur secondaire ne clignote jamais."""
    a = ACCENTS.get(accent)
    base = INKS.get(ink) or INKS["blanc"]
    other = INKS["noir"] if base == INKS["blanc"] else INKS["blanc"]
    col = a if (a and is_accent) else base
    return col, (base if col == a else (a or other))  # l'écho : l'autre couleur, pour qu'on le voie


SOLO = 0.45  # s : un mot dit au moins aussi longtemps a le temps d'être lu seul
FLASH = 0.3  # s : trop court pour être lu seul → reste avec le mot d'après si ça tient sur une ligne
GROUP = 1.6  # s : au-delà, on change de plan
SHOT_MIN = 0.4  # s : un plan plus court « flashe » → il rejoint son voisin (les mots arrivent quand même à leur moment)
LINE_CAP = 110  # px : hauteur mini des lettres d'une phrase sur une seule ligne
SP = 0.25  # espace entre deux mots d'une même ligne (em)
# milieu du bloc de texte selon la place choisie : il reste là d'un plan à l'autre (seul l'alignement gauche / milieu / droite varie)
CENTRE = {"haut": 620, "milhaut": 790, "centre": 960, "milbas": 1130, "bas": 1300}
POS = {"haut": "Haut", "milhaut": "Milieu haut", "centre": "Milieu", "milbas": "Milieu bas", "bas": "Bas"}


def units(words):
    """Groupes de mots : les petits mots (« dans », « ma », « j'me »…) vont avec le mot qui les suit."""
    out, pend = [], []
    for j, w in enumerate(words):
        pend.append(j)
        if not is_glue(w):
            out.append(pend)
            pend = []
    if pend:
        out.append(pend)
    return out


def shots(words, times, end, fits=lambda ix: False):
    """Plans d'une ligne : [{t0, t1, ix (mots), n (groupes)}]. Un groupe dit assez longtemps → seul ;
    les groupes rapides se suivent dans le même plan (3 au plus, 1,6 s au plus) ; un petit mot isolé
    en fin de ligne rejoint le plan d'avant ; des mots rapides suivis d'un mot qui dure (« rallume un
    pet ») restent ensemble si la phrase tient sur une ligne."""
    U = [{"ix": ix, "t0": times[ix[0]], "glue": all(is_glue(words[j]) for j in ix)} for ix in units(words)]
    for i, u in enumerate(U):
        u["t1"] = U[i + 1]["t0"] if i + 1 < len(U) else end
        u["long"] = u["t1"] - u["t0"] >= SOLO
    out, cur = [], None
    for u in U:
        if cur and (u["glue"] or (not cur["long"] and not u["long"] and cur["n"] < 3 and u["t0"] - cur["t0"] < GROUP)):
            cur["ix"] += u["ix"]
            cur["n"] += 1
            continue
        if cur and not cur["long"] and u["long"] and cur["n"] < 3 and u["t0"] - cur["t0"] < FLASH and fits(cur["ix"] + u["ix"]):
            cur["ix"] += u["ix"]
            cur["n"] += 1
            cur["long"] = cur["line"] = True
            continue
        cur = {"t0": u["t0"], "ix": list(u["ix"]), "n": 1, "long": u["long"], "line": False}
        out.append(cur)
    sh = [{"t0": q["t0"], "t1": out[i + 1]["t0"] if i + 1 < len(out) else end, "ix": q["ix"], "n": q["n"], "line": q["line"]}
          for i, q in enumerate(out)]
    return calm(sh, fits)


def calm(sh, fits):
    """Pas de plan qui flashe : un plan de moins de SHOT_MIN s rejoint le suivant (sinon le précédent)
    s'ils tiennent ensemble à l'écran."""
    def ok(a, b):
        return fits(a["ix"] + b["ix"]) or a["n"] + b["n"] <= 4
    i = 0
    while i < len(sh) and len(sh) > 1:
        q = sh[i]
        if q["t1"] - q["t0"] >= SHOT_MIN - 1e-6:
            i += 1
            continue
        if i + 1 < len(sh) and ok(q, sh[i + 1]):
            at = i
        elif i > 0 and ok(sh[i - 1], q):
            at = i - 1
        else:
            i += 1
            continue
        a, b = sh[at], sh[at + 1]
        sh[at:at + 2] = [{"t0": a["t0"], "t1": b["t1"], "ix": a["ix"] + b["ix"], "n": a["n"] + b["n"], "line": a["line"] or b["line"]}]
        i = at
    return sh


def _row_w(widths, ix):
    return sum(widths[j] for j in ix) + SP * (len(ix) - 1)


def _line_em(widths, ix, cap, scale):
    return min((W - 2 * MARGIN) / max(0.05, _row_w(widths, ix)), 300 * scale / cap)


def fits_line(widths, ix, font, scale=1.0):
    """Ces mots tiennent-ils sur une seule ligne, assez grands ?"""
    cap = FONT_CAP.get(font, 0.72)
    scale = max(1.0, clamp_scale(scale))  # même découpage quelle que soit la réduction (le zoom vient après)
    return _line_em(widths, ix, cap, scale) * cap >= LINE_CAP


LOW = re.compile(r"[ÇQ,;gjpqyç]")  # lettres qui descendent sous la ligne : plus d'espace en dessous


def _drop(w, em):
    return 0.2 * em if LOW.search(w) else 0.0


def _top(yc, h):
    return max(120.0, min(max(yc - h / 2, 300.0), H - 380.0 - h))


def _place(pos, h):
    # haut du bloc : collé en haut (haut), posé en bas (bas), sinon centré sur sa place ; le même pour tous les plans
    if pos == "haut":
        return max(120.0, min(300.0, H - 380.0 - h))
    if pos == "bas":
        return max(120.0, H - 380.0 - h)
    return _top(CENTRE.get(pos, CENTRE["centre"]), h)


def _align_x(al, w):
    return float(MARGIN) if al == "l" else (W - MARGIN - w if al == "r" else (W - w) / 2)


def shot_layout(widths, words, font, shot, nth, pos="centre", scale=1.0, marge=0.0):
    """Place les mots d'un plan (largeurs en em) → (genre : solo / ligne / pile, [{x, y, em}])."""
    cap = FONT_CAP.get(font, 0.72)
    kind, at = _shot_layout_at(widths, words, cap, shot, nth, pos, scale)
    return kind, _zoom_at(at, zoom(scale, marge), cap)


def _shot_layout_at(widths, words, cap, shot, nth, pos, scale):
    avail = W - 2 * MARGIN
    scale = max(1.0, clamp_scale(scale))
    ix = shot["ix"]

    def row(js, em, x0, y):
        o, x = [], x0
        for j in js:
            o.append({"x": _r(x), "y": _r(y), "em": _r(em)})
            x += (widths[j] + SP) * em
        return o

    def row_w(js):
        return _row_w(widths, js)

    if shot["n"] == 1:  # seul : le mot en pleine largeur (plus grand s'il reste longtemps), ses petits mots au-dessus
        m, kick = ix[-1], ix[:-1]
        em = min(avail / max(0.05, widths[m]), (680 if shot["t1"] - shot["t0"] >= 0.9 else 520) * scale / cap)
        mc, mw = em * cap, widths[m] * em
        mx = _align_x("c", mw)
        kem = kc = 0.0
        if kick:
            kem = min(max(70.0, 0.24 * mc) / cap, avail / max(0.05, row_w(kick)))
            kc = kem * cap
        kg = max(14.0, 0.12 * kc) + max(_drop(words[j], kem) for j in kick) if kick else 0.0
        top = _place(pos, kc + kg + mc)
        kx = max(float(MARGIN), min(mx, W - MARGIN - row_w(kick) * kem))
        return "solo", row(kick, kem, kx, top + kc) + [{"x": _r(mx), "y": _r(top + kc + kg + mc), "em": _r(em)}]
    al = "clr"[nth % 3]
    lem = _line_em(widths, ix, cap, scale)
    if shot["line"] or (lem * cap >= LINE_CAP and (nth % 2 == 0 or len(ix) >= 4)):  # phrase rapide : sur une ligne
        h = lem * cap
        return "ligne", row(ix, lem, _align_x(al, row_w(ix) * lem), _place(pos, h) + h)
    ems = [min(avail / max(0.05, widths[j]), 420 * scale * (0.62 if is_glue(words[j]) else 1.0) / cap) for j in ix]
    caps = [e * cap for e in ems]
    gaps = [max(14.0, 0.1 * c) + _drop(words[j], e) for c, e, j in zip(caps, ems, ix)]
    tot = sum(caps) + sum(gaps[:-1])
    k = min(1.0, 1300.0 / tot) if tot else 1.0
    ems, caps, gaps = [e * k for e in ems], [c * k for c in caps], [g * k for g in gaps]
    tot *= k
    y, at = _place(pos, tot), []
    for i, j in enumerate(ix):
        y += caps[i]
        at.append({"x": _r(_align_x(al, widths[j] * ems[i])), "y": _r(y), "em": _r(ems[i])})
        y += gaps[i]
    return "pile", at


def plan(lines, font, measure, layout_="empile", pos="centre", scale=1.0, case="upper", ink="blanc", accent="aucune",
         adapt=False, feats=None, dur=None, marge=0.0):
    """Lignes → morceaux à dessiner [{t0, t1, w (texte), x, y, em, col, alt, dx, split, sc, alpha}]
    (un par mot et par état ; les états identiques qui se suivent sont fusionnés)."""
    H = hits(feats) if adapt and feats else []
    out = []
    nth = 0
    for x in lines:
        tk = tokens(x.get("t"))
        if not tk:
            continue
        raw = [w for w, _ in tk]
        words = [w.upper() if case == "upper" else w.lower() if case == "lower" else w for w in raw]
        every = word_times(x)
        times = [every[i] for _, i in tk]
        acc = accent_word(raw) if ACCENTS.get(accent) else -1
        e = float(x["e"])
        widths = [measure(w) for w in words]
        spans = []
        if layout_ == "mot":
            lay = layout(widths, words, font, layout_, pos, scale, marge)
            spans = [(j, times[j], times[j + 1] if j + 1 < len(words) else e, lay[j]) for j in range(len(words))]
        else:
            for shot in shots(words, times, e, lambda ix: fits_line(widths, ix, font, scale)):
                _kind, at = shot_layout(widths, words, font, shot, nth, pos, scale, marge)
                nth += 1
                spans += [(j, max(times[j], shot["t0"]), shot["t1"], at[i]) for i, j in enumerate(shot["ix"])]
        for j, t0, t1, at in spans:
            if t1 - t0 < 0.02:
                continue
            k0, k1 = int(math.floor(t0 * FPS + 1e-6)), int(math.ceil(t1 * FPS - 1e-6))
            # le mot qui tombe pile sur un coup fort prend la couleur secondaire (et la garde)
            on_hit = any(h[2] >= 1 and abs(h[0] - k0) <= 2 for h in H)
            col, alt = colors(ink, accent, j == acc or on_hit)
            wpx = widths[j] * at["em"]
            cur = None
            for k in range(k0, max(k0 + 1, k1)):
                st = react(k, H)
                dx = st["dx"] - (st["sc"] - 1) * wpx / 2  # grossit depuis son centre : ne sort jamais de l'écran
                key = (_r(dx), st["split"], st["sc"])
                a, b = max(t0, k / FPS), min(t1, (k + 1) / FPS)
                if cur and cur["key"] == key:
                    cur["t1"] = b
                    continue
                cur = {"key": key, "t0": a, "t1": b, "w": words[j], "x": at["x"], "y": at["y"], "em": at["em"],
                       "col": col, "alt": alt, "dx": _r(dx), "split": st["split"], "sc": st["sc"], "alpha": 1.0, "w0": t0, "w1": t1}
                out.append(cur)
    for p in out:
        p.pop("key", None)
        p["t0"], p["t1"], p["w0"], p["w1"] = _r(p["t0"]), _r(p["t1"]), _r(p["w0"]), _r(p["w1"])
    return [p for p in out if p["t1"] - p["t0"] >= 0.01]


FX_SPEED = 2  # les mots du rap passent vite : animations jouées 2 fois plus vite que sur les sous-titres


def fx_frames(fx, p):
    """Animation des paroles (mf_textfx) sur un mot du texte géant : [(t0, t1, état)] en secondes. Elle joue quand
    le mot arrive (w0), et la sortie en fondu à la fin de son plan (w1). Même calcul que le site (kinFxAt)."""
    import mf_textfx as T
    if fx not in T.FX or fx == "aucune":
        return []
    d = max(0.05, (p["w1"] - p["w0"]) * FX_SPEED)
    r = T.FPS * FX_SPEED
    return [(p["w0"] + k0 / r, p["w0"] + k1 / r, s) for k0, k1, s in T.frames(fx, d, len(p["w"]), T.seed_of(p["w"], 0), p["w"])]


def fx_zoom(em):
    """Les décalages d'une animation sont pensés pour des sous-titres (~150 px) : à l'échelle du mot géant."""
    return max(1.0, em / 150)


KIN_X0, KIN_X1 = 70, 1010  # largeur utile du texte géant (px sur 1080)


def warp_at(plan_, lines, warp, t, font):
    """Déformation du texte géant à l'instant t (même calcul que le site, kinWarpAt) :
    (déformation de la ligne en cours, (x0, x1, y0, y1) zone des mots affichés, y du centre) ou None."""
    import mf_textfx as T
    if warp not in T.WARPS or warp == "aucune":
        return None
    i = next((j for j, x in enumerate(lines) if x["s"] <= t < x["e"]), -1)
    if i < 0:
        return None
    ln = lines[i]
    w = T.warp(warp, max(0, math.floor((t - ln["s"]) * T.FPS + 1e-6)), T.seed_of(join_elided(ln["t"]), i))
    if not w:
        return None
    cap, desc = FONT_CAP.get(font, 0.72), FONT_DESC.get(font, 0.3)
    top = bot = None
    for p in plan_:
        if p["t0"] <= t < p["t1"] and p["alpha"] > 0:
            b = p["y"] + desc * p["em"]
            a = b - (desc + cap) * p["em"] * p["sc"]
            top, bot = (a, b) if top is None else (min(top, a), max(bot, b))
    if top is None:
        return None
    return w, (KIN_X0 - 12, KIN_X1 + 12, _r(top - 12), _r(bot + 12)), _r((top + bot) / 2)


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
