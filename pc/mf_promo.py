"""Promo : une vidéo TikTok / Reels avec tes paroles en sous-titres, sur le visuel choisi.

- Paroles : Whisper (OpenAI, licence MIT) par whisper.cpp (MIT), sur le PC, sans service
  payant ni envoi de ton son. Modèle « large-v3-turbo » (le plus précis qui reste rapide),
  téléchargé une fois depuis les dépôts officiels et vérifié (empreinte publiée). Chaque mot
  a son moment exact (alignement DTW) ; les phrases s'enchaînent sans trou. Tu peux corriger
  le texte et caler une ligne avant l'export.
- Visuels : ta vidéo, ou une vidéo Instagram que tu as ouverte (lien d'un post / reel).
  Le nom du compte est gardé pour la mention « visuel : @compte ».
- Export : ffmpeg (déjà inclus) : 1080x1920, 30 i/s, H.264 + AAC, sous-titres incrustés
  (polices libres Anton / Silkscreen / Archivo Black, licence OFL, de Google Fonts).
"""

import base64
import binascii
import difflib
import hashlib
import json
import math
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
import unicodedata
import urllib.error
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path

import mf_core as C

WHISPER_API = "https://api.github.com/repos/ggml-org/whisper.cpp/releases/latest"
WHISPER_ASSET = "whisper-bin-x64.zip"
# Deux moteurs d'écoute. « precise » : Whisper large-v3 complet (32 couches pour écrire les
# mots, contre 4 pour turbo) : bien meilleur sur le rap rapide ou mal articulé, plus lent.
MODELS = {
    # slow : voix ralentie (même hauteur) pour suivre un débit rapide. Mesuré (CI, voix très
    # rapide sur un beat) : précise ralentie 31/33 mots justes, précise 29/33, rapide 30/33.
    "precise": {"file": "ggml-large-v3.bin", "dtw": "large.v3", "size": "3 Go", "label": "Précise", "slow": 0.85},
    "rapide": {"file": "ggml-large-v3-turbo-q5_0.bin", "dtw": "large.v3.turbo", "size": "550 Mo", "label": "Rapide", "slow": 1.0},
}
QUALITY = "precise"
MODEL = MODELS["rapide"]["file"]  # (ancien nom, gardé pour les tests)
MODEL_DTW = MODELS["rapide"]["dtw"]
HF = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/"
MODEL_URL = HF + MODEL
MODEL_TREE = "https://huggingface.co/api/models/ggerganov/whisper.cpp/tree/main"
AUDIO_EXT = {".wav", ".mp3", ".m4a", ".flac", ".ogg", ".aac"}
VIDEO_EXT = {".mp4", ".mov", ".webm", ".mkv", ".m4v"}
IG_RE = re.compile(r"^https://(?:www\.)?instagram\.com/(?:[A-Za-z0-9._]{1,30}/)?(?:p|reels?|tv)/([A-Za-z0-9_-]{5,40})/?(?:\?[^\s]*)?$")
USER_RE = re.compile(r"^[A-Za-z0-9._]{1,30}$")
ACCOUNTS = ["otisaltaiexp", "godhandusa", "psxsht", "violetnmarlowne"]

W, H = 1080, 1920
# Styles des sous-titres : polices libres (OFL, Google Fonts), rangées par ambiance
def _st(label, cat, font, size, outline=6, shadow=2, case="upper", spacing=0, file=None, wght=None, sys=None):
    # "sys" : nom de la police une fois installée (graisse 800 : nom propre à cette graisse, pour l'incrustation)
    return {"label": label, "cat": cat, "font": font, "size": size, "outline": outline, "shadow": shadow, "case": case,
            "spacing": spacing, "file": file or font.replace(" ", "") + ".ttf", "wght": wght,
            "sys": sys or (f"{font} ExtraBold" if wght == 800 else font)}


STYLES = {
    "impact": _st("Impact", "Rap", "Anton", 87, 7, 3, spacing=1),
    "bebas": _st("Bebas", "Rap", "Bebas Neue", 112, 7, 3, spacing=2),
    "bold": _st("Gras", "Rap", "Archivo Black", 70, 6, 2, case=""),
    "ops": _st("Commando", "Rap", "Black Ops One", 72, 6, 2),
    "marker": _st("Marqueur", "Graffiti", "Permanent Marker", 78, 6, 2),
    "spray": _st("Bombe", "Graffiti", "Rubik Spray Paint", 76, 5, 2),
    "tag": _st("Tag", "Graffiti", "Sedgwick Ave Display", 92, 6, 2, case=""),
    "drip": _st("Coulures", "Graffiti", "Rubik Wet Paint", 72, 5, 2),
    "pixel": _st("Pixel", "Arcade", "Silkscreen", 58, 6, 0, case="lower", wght=700),
    "arcade": _st("Arcade", "Arcade", "Press Start 2P", 40, 6, 0, file="PressStart2P.ttf"),
    "vhs": _st("VHS", "Arcade", "VT323", 112, 6, 0),
    "bungee": _st("Bungee", "Arcade", "Bungee", 64, 6, 2),
    "glitch": _st("Glitch", "Glitch", "Rubik Glitch", 76, 5, 2),
    "sale": _st("Sale", "Glitch", "Rubik Dirt", 76, 5, 2),
    "fraktur": _st("Fraktur", "Gothique", "UnifrakturMaguntia", 104, 6, 2, case=""),
    "pirate": _st("Pirate", "Gothique", "Pirata One", 96, 6, 2, case=""),
    "gotisch": _st("Gotisch", "Gothique", "Grenze Gotisch", 82, 6, 2, case="", wght=800, file="GrenzeGotisch.ttf"),
    "metal": _st("Metal", "Rock", "Metal Mania", 88, 6, 2),
    "rocker": _st("Rocker", "Rock", "New Rocker", 84, 6, 2),
    "horreur": _st("Horreur", "Rock", "Creepster", 98, 6, 2),
    "sang": _st("Sang", "Rock", "Nosifer", 48, 5, 2),
    "futur": _st("Futur", "Futur", "Orbitron", 64, 6, 2, wght=800, file="Orbitron.ttf"),
    "neon": _st("Néon", "Futur", "Monoton", 64, 4, 0),
    "y2k": _st("Y2K", "Futur", "Audiowide", 68, 6, 2),
    "relief": _st("Relief", "Futur", "Bungee Shade", 62, 3, 0),
    # nouvelles polices (1.46)
    "stade": _st("Stade", "Rap", "Staatliches", 109, 6, 2),
    "conde": _st("Condensé", "Rap", "League Gothic", 112, 7, 3),
    "slab": _st("Slab", "Rap", "Alfa Slab One", 62, 6, 2),
    "passion": _st("Passion", "Rap", "Passion One", 102, 6, 2),
    "russe": _st("Russo", "Rap", "Russo One", 69, 6, 2),
    "titan": _st("Titan", "Rap", "Titan One", 73, 6, 2),
    "bowlby": _st("Bowlby", "Rap", "Bowlby One SC", 64, 6, 2),
    "oswald": _st("Oswald", "Rap", "Oswald", 90, 7, 3, wght=700),
    "teko": _st("Teko", "Rap", "Teko", 97, 6, 2, wght=700),
    "mono": _st("Mono", "Rap", "Rubik Mono One", 47, 6, 2),
    "pochoir": _st("Pochoir", "Rap", "Big Shoulders Stencil Display", 100, 6, 2, wght=900, sys="Big Shoulders Stencil Display Black"),
    "comics": _st("Comics", "Graffiti", "Bangers", 112, 6, 3),
    "brush": _st("Pinceau", "Graffiti", "Knewave", 79, 6, 2),
    "feutre": _st("Feutre", "Graffiti", "Rock Salt", 66, 5, 2, case=""),
    "flaques": _st("Flaques", "Graffiti", "Rubik Puddles", 69, 5, 2),
    "doigts": _st("Doigts", "Graffiti", "Finger Paint", 69, 6, 2),
    "tagfin": _st("Tag fin", "Graffiti", "Sedgwick Ave", 100, 6, 2, case=""),
    "laque": _st("Laque", "Graffiti", "Lacquer", 76, 6, 2),
    "bit8": _st("8-bit", "Arcade", "Pixelify Sans", 77, 6, 0, wght=700),
    "maillot": _st("Maillot", "Arcade", "Jersey 10", 112, 6, 0),
    "tiny": _st("Mini", "Arcade", "Tiny5", 78, 6, 0),
    "micro": _st("Micro", "Arcade", "Micro 5", 112, 6, 0),
    "inline": _st("Inline", "Arcade", "Bungee Inline", 65, 6, 2),
    "glitchpop": _st("Glitch pop", "Glitch", "Rubik Glitch Pop", 69, 5, 2),
    "use": _st("Usé", "Glitch", "Rubik Distressed", 69, 5, 2),
    "brule": _st("Brûlé", "Glitch", "Rubik Burned", 69, 5, 2),
    "laby": _st("Labyrinthe", "Glitch", "Rubik Maze", 69, 5, 2),
    "microbe": _st("Microbe", "Glitch", "Rubik Microbe", 69, 5, 2),
    "vinyle": _st("Vinyle", "Glitch", "Rubik Vinyl", 69, 5, 2),
    "bug": _st("Bug", "Glitch", "Monofett", 81, 6, 2),
    "germania": _st("Germania", "Gothique", "Germania One", 110, 6, 2, case=""),
    "medieval": _st("Médiéval", "Gothique", "MedievalSharp", 94, 6, 2, case=""),
    "jacquard": _st("Jacquard", "Gothique", "Jacquard 24", 112, 6, 2, case=""),
    "fruktur": _st("Fruktur", "Gothique", "Fruktur", 96, 6, 2, case=""),
    "zombie": _st("Zombie", "Rock", "Eater", 70, 5, 2),
    "boucher": _st("Boucher", "Rock", "Butcherman", 86, 5, 2),
    "western": _st("Western", "Rock", "Rye", 65, 6, 2),
    "frijole": _st("Frijole", "Rock", "Frijole", 48, 5, 2),
    "bete": _st("Bête", "Rock", "Rubik Beastly", 69, 5, 2),
    "epice": _st("Épicé", "Rock", "Spicy Rice", 87, 6, 2),
    "ranch": _st("Ranch", "Rock", "Ranchers", 97, 6, 2),
    "zen": _st("Zen", "Futur", "Zen Dots", 52, 6, 2),
    "mur": _st("Mur", "Futur", "Wallpoet", 58, 6, 2),
    "michroma": _st("Michroma", "Futur", "Michroma", 51, 6, 2),
    "islande": _st("Islande", "Futur", "Iceland", 89, 6, 2),
    "aldrich": _st("Aldrich", "Futur", "Aldrich", 67, 6, 2),
    "quantico": _st("Quantico", "Futur", "Quantico", 75, 6, 2, wght=700),
    "chakra": _st("Chakra", "Futur", "Chakra Petch", 73, 6, 2, wght=700),
    "major": _st("Major", "Futur", "Major Mono Display", 54, 6, 2, case="lower"),
    "contour": _st("Contour", "Futur", "Bungee Outline", 65, 3, 0),
    "vitesse": _st("Vitesse", "Futur", "Faster One", 64, 5, 2),
}
# taille réelle des lettres : l'incrustation (libass, comme Windows) fait tenir « Fontsize » dans
# winAscent + winDescent de la police ; em = ce rapport (mesuré) → taille CSS / Tk = size / em
FONT_EM = {'Anton': 1.733, 'Bebas Neue': 1.3, 'Archivo Black': 1.347, 'Black Ops One': 1.426, 'Permanent Marker': 1.427, 'Rubik Spray Paint': 1.414, 'Sedgwick Ave Display': 3.106, 'Rubik Wet Paint': 1.414, 'Silkscreen': 1.25, 'Press Start 2P': 1.374, 'VT323': 1.28, 'Bungee': 2.574, 'Rubik Glitch': 1.414, 'Rubik Dirt': 1.414, 'UnifrakturMaguntia': 1.035, 'Pirata One': 1.285, 'Grenze Gotisch': 1.491, 'Metal Mania': 1.238, 'New Rocker': 1.229, 'Creepster': 1.169, 'Nosifer': 1.74, 'Orbitron': 1.254, 'Monoton': 1.557, 'Audiowide': 1.275, 'Bungee Shade': 2.574,
          'Staatliches': 1.312, 'League Gothic': 1.302, 'Alfa Slab One': 1.565, 'Passion One': 1.101, 'Russo One': 1.205, 'Titan One': 1.145, 'Bowlby One SC': 1.525, 'Oswald': 1.702, 'Teko': 1.433, 'Rubik Mono One': 1.238, 'Big Shoulders Stencil Display': 1.672, 'Bangers': 1.757, 'Knewave': 1.554, 'Rock Salt': 2.354, 'Rubik Puddles': 1.414, 'Finger Paint': 1.474, 'Sedgwick Ave': 3.106, 'Lacquer': 1.707, 'Pixelify Sans': 1.211, 'Jersey 10': 1.075, 'Tiny5': 2.0, 'Micro 5': 1.097, 'Bungee Inline': 2.574, 'Rubik Glitch Pop': 1.306, 'Rubik Distressed': 1.414, 'Rubik Burned': 1.414, 'Rubik Maze': 1.414, 'Rubik Microbe': 1.414, 'Rubik Vinyl': 1.414, 'Monofett': 1.131, 'Germania One': 1.161, 'MedievalSharp': 1.13, 'Jacquard 24': 1.374, 'Fruktur': 1.604, 'Eater': 1.864, 'Butcherman': 1.935, 'Rye': 1.25, 'Frijole': 1.379, 'Rubik Beastly': 1.414, 'Spicy Rice': 1.379, 'Ranchers': 1.25, 'Zen Dots': 1.26, 'Wallpoet': 1.002, 'Michroma': 1.766, 'Iceland': 0.97, 'Aldrich': 1.2, 'Quantico': 1.43, 'Chakra Petch': 1.814, 'Major Mono Display': 1.375, 'Bungee Outline': 2.574, 'Faster One': 1.371}
for _v in STYLES.values():  # « size » donné en taille de lettre (px sur 1080) → taille pour l'incrustation
    _v["em"] = FONT_EM.get(_v["font"], 1.3)
    _v["px"], _v["size"] = _v["size"], round(_v["size"] * _v["em"])
STYLE_CATS = ["Rap", "Graffiti", "Arcade", "Glitch", "Gothique", "Rock", "Futur"]
FONT_FILES = {v["font"]: v["file"] for v in STYLES.values()}
FONTS_CSS = "https://fonts.googleapis.com/css2?" + "&".join(
    sorted({"family=" + v["font"].replace(" ", "+") + (f":wght@{v['wght']}" if v["wght"] else "") for v in STYLES.values()}))
POSITIONS = {"centre": (5, 0), "bas": (2, 430), "haut": (8, 360), "milhaut": (5, 0), "milbas": (5, 0)}
# Phrases que Whisper invente sur la musique sans voix (connues) : jamais affichées
HALLU = re.compile(r"amara\.org|sous-titr|merci d'avoir regard|abonnez-vous|n'oubliez pas de vous abonner|"
                   r"thanks for watching|subtitles by", re.I)
PROMPT = "Paroles d'un morceau de rap français, avec de l'argot."
# Whisper (alignement DTW) date les mots en retard : mesuré mot par mot sur une voix aux moments
# connus, posée sur un beat (CI Windows) : 0,09 à 0,30 s, 0,17 s en moyenne, jamais en avance.
DTW_SHIFT = 0.14
# large-v3 complet n'a pas ce retard (mesuré : 0,01 s d'avance en moyenne) : rien à corriger
DTW_SHIFTS = {"precise": 0.0, "rapide": 0.14}
LEAD = 0.5  # silence ajouté avant l'extrait pour Whisper (s)
LEX_MAX = 80


class PromoError(Exception):
    pass


# ---------------------------------------------------------------------------
# Dossiers

def promo_dir(cfg=None):
    return C.projects_root(cfg if cfg is not None else C.load_config()) / "Promo"


def visuals_dir(cfg=None):
    return promo_dir(cfg) / "Visuels"


def videos_dir(cfg=None):
    return promo_dir(cfg) / "Vidéos"


def whisper_dir():
    return C.P.tools / "whisper"


def fonts_dir():
    return C.P.tools / "fonts"


def safe_name(s, n=60):
    s = re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", str(s or "")).strip(" .")
    return re.sub(r"\s+", " ", s)[:n].strip(" .") or "promo"


# ---------------------------------------------------------------------------
# Outils : whisper.cpp, modèle, polices (téléchargés une fois, vérifiés)

def whisper_exe():
    d = whisper_dir()
    for n in ("whisper-cli.exe", "whisper-cli", "main.exe"):
        if (d / n).exists():
            return d / n
    if not C.WINDOWS:
        p = shutil.which("whisper-cli")
        return Path(p) if p else None
    return None


def _quality(q):
    return q if q in MODELS else QUALITY


def model_path(quality=None):
    p = whisper_dir() / MODELS[_quality(quality)]["file"]
    return p if p.exists() else None


def ready(quality=None):
    return {"whisper": bool(whisper_exe()), "model": bool(model_path(quality)), "fonts": all((fonts_dir() / f).exists() for f in FONT_FILES.values())}


# ---------- Tes mots : ce que tu corriges dans les paroles est retenu et donné à Whisper la
# fois d'après (ton blaze, ton argot, les noms…), pour qu'il les entende bien.
def _lex_file():
    return C.P.base / "promo-mots.json"


def lexicon():
    d = C._read_json(_lex_file())
    return [w for w in d.get("mots") or [] if isinstance(w, str)][-LEX_MAX:] if isinstance(d, dict) else []


def _tok(text):
    return [t for t in re.findall(r"[\w'’-]+", _fix_text(str(text or "")).lower()) if len(t) > 1 and not t.isdigit()]


def learn_words(heard, lines):
    """Mots écrits dans les paroles finales que Whisper n'avait pas entendus : retenus."""
    got = set(_tok(" ".join(str(w.get("w") or "") for w in heard or [])))
    new = []
    for ln in lines or []:
        for t in re.findall(r"[\w'’-]+", _fix_text(str(ln.get("t") or ""))):
            if len(t) > 1 and not t.isdigit() and t.lower() not in got and t.lower() not in {x.lower() for x in new}:
                new.append(t[:30])
    if not new:
        return []
    keep = [w for w in lexicon() if w.lower() not in {x.lower() for x in new}] + new
    try:
        C._write_json(_lex_file(), {"mots": keep[-LEX_MAX:]})
    except OSError:
        return []
    return new


def forget_word(word):
    keep = [w for w in lexicon() if w.lower() != str(word).lower()]
    C._write_json(_lex_file(), {"mots": keep})
    return keep


def prompt_for(title="", text=""):
    """Consigne donnée à Whisper : rap français + le titre + tes mots (≈ 150 mots au plus).
    Avec tes paroles collées (courtes) : elles-mêmes, pour qu'il entende exactement tes mots."""
    p = PROMPT
    t = re.sub(r"\s+", " ", str(text or "")).strip()
    if t and len(t) <= 600:
        return f"{p} {t}"
    t = re.sub(r"\s+", " ", re.sub(r"[\[\]()_]", " ", str(title or ""))).strip()[:60]
    if t:
        p += f" Titre : {t}."
    lex = lexicon()[-60:]
    if lex:
        p += " Mots : " + ", ".join(lex) + "."
    return p


def _json(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": f"melofinds-pc/{C.VERSION}", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def _safe_member(name):
    base = name.replace("\\", "/").rsplit("/", 1)[-1]
    return base if re.fullmatch(r"[\w.+-]{1,80}\.(?:exe|dll)", base, re.I) else None


def pick_whisper_asset(assets):
    """Le .zip Windows 64 bits « processeur » de la version officielle (pas CUDA / BLAS)."""
    ok = [a for a in assets if isinstance(a, dict) and re.fullmatch(r"whisper-bin-x64\.zip", str(a.get("name") or ""))]
    ok = ok or [a for a in assets if isinstance(a, dict) and re.fullmatch(r"whisper-[\w.-]*bin[\w.-]*x64[\w.-]*\.zip", str(a.get("name") or ""), re.I)
                and not re.search(r"cublas|cuda|blas|vulkan|arm", str(a.get("name") or ""), re.I)]
    return ok[0] if ok else None


def ensure_whisper(progress=None, quality=None):
    """whisper.cpp (version officielle pour Windows) + le modèle choisi. Lève PromoError."""
    q = MODELS[_quality(quality)]
    say = progress or (lambda *_: None)
    d = whisper_dir()
    d.mkdir(parents=True, exist_ok=True)
    if not whisper_exe():
        if not C.WINDOWS:
            raise PromoError("whisper-cli introuvable")
        say("Téléchargement du moteur de paroles (whisper.cpp)…")
        try:
            rels = [_json(WHISPER_API)]
        except (urllib.error.URLError, OSError, ValueError) as e:
            raise PromoError(f"whisper.cpp introuvable ({e})")
        rel = asset = None
        for i in range(2):  # la dernière version, sinon la plus récente qui a le fichier Windows et son empreinte
            for r in rels:
                a = pick_whisper_asset(r.get("assets") or [])
                if a and str(a.get("digest") or "").startswith("sha256:") and not r.get("prerelease") and not r.get("draft"):
                    rel, asset = r, a
                    break
            if asset or i:
                break
            try:
                rels = _json(WHISPER_API.replace("/latest", "?per_page=10"))
            except (urllib.error.URLError, OSError, ValueError):
                break
        if not asset:
            last = rels[0] if rels else {}
            names = ", ".join(f"{a.get('name')}{'' if a.get('digest') else ' (sans empreinte)'}" for a in last.get("assets") or [])[:400]
            raise PromoError(f"whisper.cpp {last.get('tag_name')} : fichier Windows ou empreinte introuvable ({names})")
        digest = str(asset.get("digest"))
        with tempfile.TemporaryDirectory(prefix="melofinds-whisper-", ignore_cleanup_errors=True) as tmp:
            z = Path(tmp) / WHISPER_ASSET
            with C.busy("whisper.cpp"):
                got = C.download_file(asset["browser_download_url"], z, say, "whisper.cpp")
            if got.lower() != digest.split(":", 1)[1].lower():
                raise PromoError("whisper.cpp : empreinte différente, fichier refusé")
            with zipfile.ZipFile(z) as zf:
                for m in zf.namelist():
                    base = _safe_member(m)
                    if base:
                        with zf.open(m) as src, open(d / base, "wb") as dst:
                            shutil.copyfileobj(src, dst)
        if not whisper_exe():
            raise PromoError("whisper.cpp : programme absent de l'archive")
        C.log(f"whisper.cpp installé ({rel.get('tag_name')})")
    if not model_path(quality):
        say(f"Téléchargement du modèle de paroles {q['label'].lower()} (une seule fois, ~{q['size']})…")
        try:
            tree = _json(MODEL_TREE)
        except (urllib.error.URLError, OSError, ValueError) as e:
            raise PromoError(f"modèle introuvable ({e})")
        ent = next((t for t in tree if isinstance(t, dict) and t.get("path") == q["file"]), None)
        sha = str(((ent or {}).get("lfs") or {}).get("oid") or "")
        if not re.fullmatch(r"[a-f0-9]{64}", sha):
            raise PromoError("modèle : empreinte officielle introuvable")
        part = d / (q["file"] + ".part")  # gardé si le téléchargement est coupé : repris là où il s'est arrêté
        with C.busy("modèle de paroles"):
            got = C.download_file(HF + q["file"], part, say, "modèle", resume=True)
        if got != sha:
            part.unlink(missing_ok=True)
            raise PromoError("modèle : empreinte différente, fichier refusé")
        part.replace(d / q["file"])
        C.log(f"Modèle Whisper installé ({q['file']})")
    return whisper_exe(), model_path(quality)


def ensure_fonts(progress=None):
    """Polices des sous-titres (OFL, Google Fonts). Sans réseau : polices de Windows."""
    d = fonts_dir()
    if all((d / f).exists() for f in FONT_FILES.values()):
        return d
    d.mkdir(parents=True, exist_ok=True)
    (progress or (lambda *_: None))("Polices des sous-titres…")
    try:
        req = urllib.request.Request(FONTS_CSS, headers={"User-Agent": "Mozilla/5.0"})  # navigateur ancien : .ttf
        css = urllib.request.urlopen(req, timeout=20).read().decode("utf-8", "replace")
    except (urllib.error.URLError, OSError) as e:
        C.log(f"Polices : {e}")
        return d
    for fam, url in re.findall(r"font-family:\s*'([^']+)';[^}]*?src:\s*url\((https://fonts\.gstatic\.com/[^)]+\.ttf)\)", css, re.S):
        name = FONT_FILES.get(fam)
        if not name or (d / name).exists():
            continue
        try:
            data = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30).read(5_000_000)
        except (urllib.error.URLError, OSError):
            continue
        if data[:4] in (b"\x00\x01\x00\x00", b"true", b"OTTO"):
            (d / name).write_bytes(data)
    return d


# ---------------------------------------------------------------------------
# Paroles : Whisper → mots datés → lignes de sous-titres sans trou

def _fix_text(s):
    return s.encode("utf-8", "surrogateescape").decode("utf-8", "replace").replace("�", "")


# Whisper écrit parfois « ä » (ou å, ã, ö) au lieu de « a » / « à » : « çä », « lä », « ä » tout seul.
# Ces lettres n'existent pas en français : remises comme il faut (« à » en fin de mot seulement
# pour « à », « là », « déjà », « voilà », « holà », « delà », « jusqu'à », « celle-là », « là-bas »).
_FR_ODD = re.compile("[äÄåÅãÃöÖ]")
_FR_GRAVE = re.compile(r"(?:^|[-'’])(?:|l|déj|dej|voil|hol|del)$")


def fr_fix(text):
    text = str(text or "")

    def sub(m):
        c, i = m.group(0), m.start()
        if c in "öÖ":
            return "o" if c == "ö" else "O"
        head = re.split(r"[^\w'’-]|[\d_]", text[:i])[-1].lower()
        nxt = text[i + 1:i + 2]
        end = not (nxt.isalpha())
        grave = end and _FR_GRAVE.search(head) is not None
        up = c != c.lower()
        return ("À" if up else "à") if grave else ("A" if up else "a")
    return _FR_ODD.sub(sub, text)


def words_from_json(data):
    """Sortie JSON complète de whisper.cpp → [{w, s, e}] (secondes). Les jetons qui commencent
    par une espace ouvrent un mot ; le moment vient de l'alignement DTW quand il existe."""
    words = []
    for gi, seg in enumerate((data or {}).get("transcription") or []):
        if HALLU.search(_fix_text(str(seg.get("text") or ""))):
            continue
        for tok in seg.get("tokens") or []:
            t = str(tok.get("text") or "")
            if not t or t.startswith("[_") or t.startswith("<|"):
                continue
            off = tok.get("offsets") or {}
            dtw = tok.get("t_dtw", -1)
            s = (dtw * 10 if isinstance(dtw, (int, float)) and dtw >= 0 else off.get("from", 0)) / 1000
            e = (off.get("to") or 0) / 1000
            if t.startswith(" ") or not words or words[-1].get("g") != gi:
                words.append({"w": t.strip(), "s": s, "e": max(e, s), "g": gi})  # g : phrase de Whisper
            else:
                words[-1]["w"] += t
                words[-1]["e"] = max(words[-1]["e"], e)
    out = []
    for w in words:
        w["w"] = fr_fix(_fix_text(w["w"])).strip().strip('"“”«»„').strip()  # guillemets ajoutés par Whisper
        if w["w"] and re.search(r"\w", w["w"]):
            out.append(w)
    for i in range(1, len(out)):  # dans l'ordre, toujours
        out[i]["s"] = max(out[i]["s"], out[i - 1]["s"])
    for i in range(len(out) - 1):  # un mot dure jusqu'au suivant (au plus 1,2 s)
        out[i]["e"] = min(max(out[i]["e"], out[i]["s"] + 0.08), out[i + 1]["s"] if out[i + 1]["s"] > out[i]["s"] else out[i]["s"] + 0.08)
        out[i]["e"] = min(out[i]["e"], out[i]["s"] + 1.2)
    if out:
        out[-1]["e"] = min(max(out[-1]["e"], out[-1]["s"] + 0.25), out[-1]["s"] + 1.5)
    return out


# Petits mots qui appellent la suite : une ligne ne finit jamais par eux (« le », « de », « que »…)
GLUE = set("""le la les l' un une des du de d' au aux à a en dans sur sous pour par avec sans chez vers entre et ou mais donc
ni car que qu' qui quoi dont où je j' tu il elle on nous vous ils elles me m' te t' se s' ne n' mon ma mes ton ta tes son sa ses
notre nos votre vos leur leurs ce c' cet cette ces y si comme quand plus très trop pas the a an to of and or but in on at for
with my your his her our their i you we they is are was it that this tout tous toute toutes chaque même quelques""".split())
# Mots qui ouvrent une nouvelle idée : couper juste avant est naturel
STARTERS = set("""avec mais et quand pour dans sur sous comme parce puisque alors donc ou si sans depuis pendant chez vers
que qui où dont moi toi lui eux but and when because cause if with so then""".split())
# Rythme des sous-titres : mots par ligne, longueur, durée visée / minimale (secondes)
MODES = {
    "deux": {"label": "2 mots", "words": 2, "chars": 16, "target": 0.55, "min": 0.3},
    "court": {"label": "Phrases courtes", "words": 4, "chars": 24, "target": 1.0, "min": 0.5},
    "phrase": {"label": "Phrase entière", "words": 8, "chars": 38, "target": 2.0, "min": 0.8},
}


def _glue(word):
    """Le mot appelle la suite (article, préposition, pronom… ou « j'la », « l'y », « qu' »)."""
    w = re.sub(r"[^\w']", "", word.lower()).replace("’", "'")
    if not w or w.endswith("'") or w in GLUE:
        return True
    parts = [x for x in w.split("'") if x]
    return len(parts) > 1 and all((p + "'") in GLUE or p in GLUE for p in parts)


def _say(w):
    """Durée probable d'un mot dit (rap) : sert à repérer les respirations entre deux mots."""
    return 0.06 + 0.055 * len(re.sub(r"\W", "", w["w"]))


# Découpage sans « flash » : une ligne doit rester assez longtemps à l'écran pour être lue. Si couper
# à un endroit la ferait passer en coup de vent, on ne coupe pas là (la ligne est un peu plus longue,
# affichée normalement) ; on coupe plutôt sur une respiration, une ponctuation, un back ou un mot appuyé.
FLASH_MIN = 0.5   # s : en dessous, une ligne n'a pas le temps d'être lue (effet « accéléré »)
READ_CPS = 26.0   # lettres lues par seconde (tu entends les paroles en même temps)


def _bare(w):
    return re.sub(r"[^\w]", "", str(w).lower())


def _blocks(words, hold=1.2):
    """Coupe seulement sur un vrai silence (> hold s) : là, la ligne quitte l'écran de toute façon."""
    out, cur = [], []
    for w in words:
        if cur:
            prev = cur[-1]
            if w["s"] - (prev["s"] + max(_say(prev), 0.25)) > hold:
                out.append(cur)
                cur = []
        cur.append(w)
    if cur:
        out.append(cur)
    return out


def _phrases(words):
    """(ancien nom) Coupe sur les vrais silences."""
    return _blocks(words)


def _cut_score(a, b):
    """Coût de couper entre le mot a et le mot b (négatif : bon endroit pour couper)."""
    c = 0.0
    if _glue(a["w"]):
        c += 4.0  # « … que » / « … de » : la suite irait sur la ligne d'après
    gap = b["s"] - (a["s"] + _say(a))
    if gap > 0.15:
        c -= min(1.2, gap * 1.5)  # respiration
    if re.search(r"[.!?…]$", a["w"]):
        c -= 1.2
    elif re.search(r"[,;:]$", a["w"]):
        c -= 0.6
    if a.get("g") != b.get("g"):
        c -= 1.0  # nouvelle phrase (de Whisper ou de ton texte)
    if bool(a.get("b")) != bool(b.get("b")) or a["w"].endswith(")") or b["w"].startswith("("):
        c -= 0.9  # un back / ad-lib commence ou finit
    held = min(b["s"], a["e"] if a.get("e") is not None else b["s"]) - a["s"]
    stretch = held / _say(a)
    if stretch >= 1.8 and not _glue(a["w"]):
        c -= min(0.9, 0.3 * (stretch - 1))  # mot appuyé (tenu) : on coupe après lui
    if _bare(b["w"]) in STARTERS:
        c -= 0.5  # la ligne suivante commence par « avec », « mais », « quand »…
    return c


def _split(ph, m, last_end=None):
    """Meilleur découpage d'un passage en lignes (programmation dynamique sur tout le passage) :
    chaque ligne reste à l'écran jusqu'à la suivante ; jamais de ligne qui flashe si on peut
    l'éviter (on garde alors plus de mots ensemble), coupures sur les respirations, la ponctuation,
    les backs et les mots appuyés, jamais après un petit mot, durées régulières."""
    n = len(ph)
    if not n:
        return []
    tail = ph[-1]["s"] + max(_say(ph[-1]), 0.25) + 0.3 if last_end is None else last_end
    ends = [ph[i + 1]["s"] if i + 1 < n else tail for i in range(n)]
    cut = [0.0] + [_cut_score(ph[i - 1], ph[i]) for i in range(1, n)]
    gchg = [0] + [int(ph[i].get("g") != ph[i - 1].get("g")) for i in range(1, n)]
    bchg = [0] + [int(bool(ph[i].get("b")) != bool(ph[i - 1].get("b"))) for i in range(1, n)]
    # ponctuation au milieu d'une ligne : deux bouts de phrase collés (une virgule : 1, un point : 2)
    pchg = [0] + [2 if re.search(r"[.!?…]$", ph[i - 1]["w"]) else int(bool(re.search(r"[,;:]$", ph[i - 1]["w"]))) for i in range(1, n)]
    maxw, maxc = m["words"] * 2 + 2, m["chars"] * 2 + 12
    best = [0.0] + [float("inf")] * n
    back = [0] * (n + 1)
    for i in range(1, n + 1):
        text_len, inside_g, inside_b, inside_p = -1, 0, 0, 0
        for j in range(i - 1, max(-1, i - 1 - maxw), -1):  # ligne ph[j:i], en l'allongeant vers la gauche
            text_len += len(ph[j]["w"]) + 1
            if j + 1 < i:
                inside_g += gchg[j + 1]
                inside_b += bchg[j + 1]
                inside_p += pchg[j + 1]
            k = i - j
            if text_len > maxc and k > 1:
                break
            d = ends[i - 1] - ph[j]["s"]
            need = max(m["min"], FLASH_MIN, 0.2 + text_len / READ_CPS)
            cost = 0.35 + min(3.0, 0.6 * ((d - m["target"]) / m["target"]) ** 2)
            if d < FLASH_MIN:
                cost += 8.0 + 20.0 * (FLASH_MIN - d)  # flash : à éviter presque à tout prix
            elif d < need:
                cost += 3.0 * (need - d) / need  # un peu juste pour la lire
            if text_len > m["chars"]:
                cost += 0.8 + 2.0 * (text_len - m["chars"]) / m["chars"]
            if k > m["words"]:
                cost += 0.7 * (k - m["words"])
            cost += 2.0 * inside_g + 0.8 * inside_b + 0.6 * inside_p  # deux phrases / une phrase et un back mélangés
            if k == 1 and len(_bare(ph[j]["w"])) <= 3 and n > 1:
                cost += 1.5  # un petit mot tout seul (« pas », « moi »…)
            if i < n:
                cost += cut[i]
            if best[j] + cost < best[i]:
                best[i], back[i] = best[j] + cost, j
    cuts, i = [], n
    while i > 0:
        cuts.append((back[i], i))
        i = back[i]
    return [ph[a:b] for a, b in reversed(cuts)]


def lines_from_words(words, mode="court", hold=1.2, end=None):
    """Mots datés → lignes de sous-titres lisibles : chaque ligne reste à l'écran jusqu'à la suivante
    (pas de trou), sauf vrai silence (> hold s : elle part 0,3 s après le dernier mot), et assez
    longtemps pour être lue (pas d'effet « accéléré »). end : fin de l'extrait (s) : la dernière ligne
    s'arrête au cut ; une ligne qui commencerait juste avant le cut (elle flasherait) n'est pas affichée,
    celle d'avant reste jusqu'au bout."""
    m = MODES.get(mode) or MODES["court"]
    groups = []
    for ph in _blocks([w for w in words if w.get("w") and (end is None or w["s"] < end)], hold):
        groups += _split(ph, m)
    out = []
    for k, g in enumerate(groups):
        s = g[0]["s"]
        last = g[-1]["s"] + max(_say(g[-1]), 0.25)
        nxt = groups[k + 1][0]["s"] if k + 1 < len(groups) else None
        e = nxt if nxt is not None and nxt - last <= hold else last + 0.3
        text = re.sub(r"\s+", " ", " ".join(x["w"] for x in g)).strip()
        text = re.sub(r"[,;:.…]+$", "", text)
        out.append({"t": text, "s": round(s, 2), "e": round(max(e, s + 0.3), 2),
                    "wo": [round(max(0.0, x["s"] - s), 2) for x in g]})  # moment de chaque mot (texte géant)
    if end is not None:
        import mf_trim as TR
        out = TR.fit_lines(out, end)
    return out


# ---------- Tes paroles collées : placées au moment où tu les dis
def _key(w):
    w = unicodedata.normalize("NFKD", _fix_text(str(w or "")).lower())
    return re.sub(r"[^a-z0-9]", "", "".join(c for c in w if not unicodedata.combining(c)))


# Lignes qui ne sont pas des paroles : « [Refrain] », « (x2) », « (Couplet 2) »… Une ligne de backs
# entre parenthèses (« (Ouais, j'arrive) ») est chantée : gardée.
HEADER = re.compile(r"^\s*\[[^\]]*\]\s*$|^\s*\(\s*(?:x\s*\d+|\d+\s*x|bis|refrain|couplet|intro|outro|pont|bridge|hook|chorus|"
                    r"verse|pr[ée]-?refrain|interlude|break|instru\w*|[\w\s]*feat\.?[^)]*)[^)]*\)\s*$", re.I)


def text_words(text):
    """Paroles collées → mots (avec leur ponctuation) ; « g » = numéro de la ligne (jamais deux
    lignes de ton texte dans le même sous-titre)."""
    out = []
    for li, line in enumerate(str(text or "").replace("\r", "").split("\n")):
        if HEADER.match(line):
            continue
        depth = 0
        for tok in re.findall(r"\S+", line):
            k = _key(tok)
            back = depth > 0 or tok.startswith("(")  # back / ad-lib écrite entre parenthèses
            depth = max(0, depth + tok.count("(") - tok.count(")"))
            if k:
                out.append({"w": tok[:40], "k": k, "g": li, "b": back})
            elif out and out[-1]["g"] == li:
                out[-1]["w"] = (out[-1]["w"] + tok)[:40]  # « , » ou « ! » isolé : collé au mot d'avant
    return out


_SOUND = [("eaux", "o"), ("eau", "o"), ("aux", "o"), ("au", "o"), ("ph", "f"), ("qu", "k"), ("ck", "k"), ("ç", "s"),
          ("ai", "e"), ("ei", "e"), ("er", "e"), ("ez", "e"), ("et", "e"), ("y", "i"), ("h", ""), ("x", "s"), ("z", "s"),
          ("c", "s"), ("w", "v"), ("ou", "u"), ("an", "a"), ("en", "a"), ("am", "a"), ("em", "a"), ("on", "o"), ("om", "o")]


def _sound(k):
    """Clé « au son » (français approximatif) : « ça » / « sa », « mé » / « mais », « j'suis » / « jsui »…"""
    k = re.sub(r"(.)\1+", r"\1", str(k or ""))
    for a, b in _SOUND:
        k = k.replace(a, b)
    return re.sub(r"[estdpx]+$", "", k) or k[:1]


def _sim(a, b):
    if a == b:
        return 1.0
    if not a or not b:
        return 0.0
    if len(a) >= 3 and len(b) >= 3 and (a.startswith(b) or b.startswith(a)):
        return 0.8
    sa, sb = _sound(a), _sound(b)
    if sa == sb and len(sa) >= 2:
        return 0.85
    return max(difflib.SequenceMatcher(None, a, b).ratio(), difflib.SequenceMatcher(None, sa, sb).ratio() * 0.95)


def _syllables(w):
    return max(1, len(re.findall(r"[aeiouyàâéèêëîïôûùü]+", str(w).lower())))


# ---------- Où ta voix est-elle là ? (moments chantés) : les mots ne sont placés que là

def voiced_from_env(env, hop=0.01):
    """Énergie de la voix seule (dB / 10 ms) → moments chantés [(début, fin)] : trous de moins de
    0,15 s bouchés (consonnes), éclats de moins de 0,06 s ignorés. None : pas de voix nette."""
    if not env:
        return None
    srt = sorted(env)
    floor, peak = srt[len(env) // 10], srt[int(len(env) * 0.95)]
    if peak - floor < 12:
        return None
    thr = floor + (peak - floor) * 0.3
    segs, a = [], None
    for i, v in enumerate(list(env) + [floor - 1]):
        if v > thr and a is None:
            a = i
        elif v <= thr and a is not None:
            segs.append([a * hop, i * hop])
            a = None
    out = []
    for x in segs:
        if out and x[0] - out[-1][1] < 0.15:
            out[-1][1] = x[1]
        else:
            out.append(list(x))
    return [(round(a, 2), round(b, 2)) for a, b in out if b - a >= 0.06]


def voiced_from_words(words, dur=None):
    """Sans voix seule : les moments où Whisper a entendu des mots."""
    out = []
    for w in sorted(words or [], key=lambda x: x["s"]):
        a, b = max(0.0, w["s"]), max(w["e"], w["s"] + 0.15) + 0.05
        if dur:
            b = min(b, dur)
        if out and a - out[-1][1] < 0.15:
            out[-1][1] = max(out[-1][1], b)
        elif b > a:
            out.append([a, b])
    return [(round(a, 2), round(b, 2)) for a, b in out]


def _vclip(voiced, t0, t1):
    return [(max(a, t0), min(b, t1)) for a, b in (voiced or []) if b > t0 and a < t1 and min(b, t1) - max(a, t0) > 0.005]


def voiced_len(voiced, t0, t1):
    return sum(b - a for a, b in _vclip(voiced, t0, t1))


def spread(ws, t0, t1, voiced=None):
    """Place des mots entre t0 et t1 selon leurs syllabes, UNIQUEMENT sur les moments chantés
    (respirations et silences respectés) ; sans moments chantés fiables : régulièrement."""
    if not ws:
        return ws
    t0, t1 = min(t0, t1), max(t0, t1)
    sy = [_syllables(w["w"]) for w in ws]
    tot = float(sum(sy))
    segs = _vclip(voiced, t0, t1)
    V = sum(b - a for a, b in segs)
    if not segs or V < max(0.12 * len(ws), 0.25 * (t1 - t0)):
        segs, V = [(t0, t1)], t1 - t0

    def at(v, end=False):
        for a, b in segs:
            if v < b - a or (end and v <= b - a + 1e-9):
                return a + v
            v -= b - a
        return segs[-1][1]
    acc = 0
    for w, n in zip(ws, sy):
        w["s"] = round(at(V * acc / tot), 2)
        acc += n
        w["e"] = round(max(w["s"] + 0.05, at(V * acc / tot, end=True)), 2)
    return ws


def _rate(words, voiced):
    """Débit mesuré (syllabes par seconde chantée) sur des mots bien placés : 3 à 9."""
    if not words:
        return 5.0
    v = voiced_len(voiced, words[0]["s"], words[-1]["e"]) if voiced else words[-1]["e"] - words[0]["s"]
    if v < 0.5:
        return 5.0
    return max(3.0, min(9.0, sum(_syllables(w["w"]) for w in words) / v))


def desilence(words, voiced, dur=None, most=3.0):
    """Mot daté pendant un silence (Whisper met souvent le 1er mot d'une phrase trop tôt, pendant
    l'intro ou une respiration) : la suite de mots silencieux est décalée jusqu'à l'attaque réelle de
    la voix, sans jamais dépasser le mot suivant bien placé."""
    if not (words and voiced):
        return words
    out = [dict(w) for w in words]

    def silent(w):
        return voiced_len(voiced, w["s"], w["s"] + 0.1) < 0.02

    def onset(t):
        return next((a for a, b in voiced if a >= t - 1e-9), None)
    n, i = len(out), 0
    while i < n:
        if not silent(out[i]):
            i += 1
            continue
        j = i
        while j < n and silent(out[j]):
            j += 1
        on = onset(out[i]["s"])
        limit = out[j]["s"] if j < n else (dur if dur else out[j - 1]["s"] + most + 1)
        if on is not None and on - out[i]["s"] <= most and on < limit - 0.05:
            d = on - out[i]["s"]
            for k in range(i, j):
                out[k]["s"] = round(min(out[k]["s"] + d, limit - 0.05 * (j - k)), 2)
                out[k]["e"] = round(max(out[k]["s"] + 0.05, min(out[k]["e"] + d, limit)), 2)
        i = j
    for k in range(1, n):
        out[k]["s"] = round(max(out[k]["s"], out[k - 1]["s"] + 0.03), 2)
    return out


def place_text(heard, text, dur, voiced=None):
    """Tes paroles collées → tes mots, datés, TOUJOURS (jamais « ne correspondent pas ») :
    - assez de mots bien entendus : alignement (align_text) ;
    - sinon (beat fort, rap rapide, Whisper qui entend mal) : tes lignes sont réparties sur le temps
      où ta voix est là (du 1er au dernier mot entendu), selon le nombre de syllabes, en gardant les
      quelques mots sûrs comme repères ; le recalage sur la voix fait le reste.
    → (mots, {"mode": "aligne" | "reparti", "retrouves": part, "mots": n})."""
    voiced = voiced or voiced_from_words(heard, dur)
    words, q = align_text(heard, text, voiced)
    good = sum(1 for w in words if w.get("_ok"))
    for w in words:
        w.pop("_ok", None)
    T = text_words(text)
    if words and good >= 3 and good >= 0.25 * len(words):
        return words, {"mode": "aligne", "retrouves": round(q, 2), "mots": len(words)}
    if not T:
        return [], {"mode": "vide", "retrouves": 0, "mots": 0}
    heard = [w for w in heard if _key(w.get("w"))]
    t0 = heard[0]["s"] if heard else 0.0
    t1 = heard[-1]["e"] if heard else dur
    if voiced:  # du premier au dernier moment chanté
        t0, t1 = min(t0, voiced[0][0]), max(t1, voiced[-1][1])
    tot = sum(_syllables(w["w"]) for w in T)
    t0, t1 = max(0.0, t0), min(dur, t1)
    if t1 - t0 < tot / 7.0:  # trop court pour tout dire (rap rapide : ~5 syllabes / s)
        t1 = min(dur, t0 + tot / 4.5)
    if t1 - t0 < tot / 7.0:
        t0, t1 = 0.0, dur
    out = [{"w": w["w"], "g": w["g"]} for w in T]
    spread(out, t0, t1, voiced)  # sur les moments chantés : respirations respectées
    return out, {"mode": "reparti", "retrouves": round(q, 2), "mots": len(out)}


def align_text(heard, text, voiced=None):
    """Mots entendus par Whisper (datés) + tes paroles (le morceau entier ou juste l'extrait) →
    tes mots, datés. Alignement global des deux suites (programmation dynamique) : on retrouve la
    partie de ton texte chantée dans l'extrait, chaque mot prend le moment du mot entendu qui lui
    correspond ; un mot que Whisper a raté prend une place entre ses voisins. Renvoie (mots, part
    des mots entendus retrouvés dans ton texte)."""
    T = text_words(text)
    R = [dict(w, k=_key(w["w"])) for w in heard if _key(w.get("w"))]
    n, m = len(R), len(T)
    if not n or not m:
        return [], 0.0
    GAP_R, GAP_T = -1.0, -0.6
    H = [[0.0] * (m + 1) for _ in range(n + 1)]
    B = [[0] * (m + 1) for _ in range(n + 1)]  # 1 : diagonale, 2 : mot entendu en trop, 3 : mot du texte sauté
    for i in range(1, n + 1):
        H[i][0], B[i][0] = H[i - 1][0] + GAP_R, 2
        for j in range(1, m + 1):
            sim = _sim(R[i - 1]["k"], T[j - 1]["k"])
            # mots qui ne se ressemblent pas : jamais associés (plus cher que d'ignorer les deux) ;
            # une back que tu n'as pas écrite reste ainsi un mot entendu « en trop », sans rien décaler
            d = H[i - 1][j - 1] + (2.0 * sim if sim >= 0.6 else -1.2 if sim >= 0.5 else -2.0)
            u = H[i - 1][j] + GAP_R
            left = H[i][j - 1] + (GAP_T * 0.3 if T[j - 1].get("b") else GAP_T)  # back pas entendue : normal
            best = max(d, u, left)
            H[i][j], B[i][j] = best, (1 if best == d else 2 if best == u else 3)
    j = max(range(m + 1), key=lambda x: H[n][x])  # le texte peut continuer après l'extrait
    pairs, i = {}, n
    while i > 0 and j > 0:
        b = B[i][j]
        if b == 1:
            pairs[j - 1] = i - 1
            i, j = i - 1, j - 1
        elif b == 2:
            i -= 1
        else:
            j -= 1
    if not pairs:
        return [], 0.0
    lo, hi = min(pairs), max(pairs)
    # bords de l'extrait : des mots entendus avant le premier mot retrouvé (ou après le dernier)
    # sont tes mots juste avant (ou après) que Whisper a mal compris (« Et » pour « elle ») : gardés
    # … seulement s'ils lui ressemblent un peu : sinon c'est une back que tu n'as pas écrite (ignorée)
    r_first, r_last, lo0, hi0 = pairs[lo], pairs[hi], lo, hi
    k = 0
    while k < min(r_first, 3, lo0) and _sim(R[r_first - k - 1]["k"], T[lo0 - k - 1]["k"]) >= 0.4:
        k += 1
    lo = lo0 - k
    for t in range(lo, lo0):
        pairs[t] = r_first - (lo0 - t)
    k = 0
    while k < min(n - 1 - r_last, 3, m - 1 - hi0) and _sim(R[r_last + k + 1]["k"], T[hi0 + k + 1]["k"]) >= 0.4:
        k += 1
    hi = hi0 + k
    for t in range(hi0 + 1, hi + 1):
        pairs[t] = r_last + (t - hi0)
    # début de ligne que Whisper n'a pas entendu du tout (« elle » avant « veut… ») : gardé, placé
    # juste avant, s'il y a la place (sinon l'extrait commence au milieu de la ligne)
    room = R[pairs[lo]]["s"]
    while lo > 0 and T[lo - 1]["g"] == T[lo]["g"] and lo0 - lo < 3 and room >= 0.25 * (lo0 - lo + 1):
        lo -= 1
    out = []
    good = 0
    for t in range(lo, hi + 1):
        w = {"w": T[t]["w"], "g": T[t]["g"]}
        if T[t].get("b"):
            w["b"] = True
        if t in pairs:
            r = R[pairs[t]]
            w["s"], w["e"] = round(r["s"], 2), round(r["e"], 2)
            if _sim(r["k"], T[t]["k"]) >= 0.6:
                good += 1
                w["_ok"] = True
        out.append(w)
    # mots ratés par Whisper : placés entre le mot d'avant et celui d'après, selon leurs syllabes,
    # sur les moments où ta voix chante
    k = 0
    while k < len(out):
        if "s" in out[k]:
            k += 1
            continue
        a = k
        while k < len(out) and "s" not in out[k]:
            k += 1
        t0 = out[a - 1]["e"] if a > 0 else out[k]["s"] - 0.25 * (k - a)
        t1 = out[k]["s"] if k < len(out) else t0 + 0.25 * (k - a)
        run = out[a:k]
        if a > 0 and k < len(out) and all(x.get("b") for x in run):
            # backs pas entendues (plus faibles que ta voix) : chantées APRÈS la phrase, pas collées
            # à son dernier mot → une petite pause, puis le temps de les dire à ton débit
            done = [x for x in out if x.get("_ok") and "s" in x]
            need = sum(_syllables(x["w"]) for x in run) / _rate(done or [x for x in out if "s" in x], voiced)
            s0 = t0 + min(0.5, 0.25 * (t1 - t0))
            if s0 + need > t1 - 0.05:
                s0 = max(t0, t1 - 0.05 - need)
            spread(run, s0, max(s0 + 0.05 * len(run), min(t1 - 0.05, s0 + need)), None)
            continue
        spread(run, t0, t1, voiced)
    # fin d'une ligne mal entendue (ta voix continue après le dernier mot retrouvé) : la ligne est
    # finie avec tes mots, sur le temps chanté qui suit
    if out and hi + 1 < m and T[hi + 1]["g"] == T[hi]["g"]:
        last = out[-1]["e"]
        nxt = [x for x in T[hi + 1:] if x["g"] == T[hi]["g"]]
        after = [r for r in R if r["s"] >= last - 0.05]
        v_after = voiced_len(voiced, last, last + 3.0) if voiced else 0.0
        if after or v_after >= 0.2:
            rate = _rate([x for x in out if x.get("_ok")] or out, voiced)
            need = sum(_syllables(x["w"]) for x in nxt) / rate
            end = after[min(len(after), len(nxt)) - 1]["e"] if after else last + need
            end = max(end, last + 0.15 * len(nxt))
            new = [dict({"w": x["w"], "g": x["g"]}, **({"b": True} if x.get("b") else {})) for x in nxt]
            spread(new, last, end, voiced)
            out += new
    # début de l'extrait : lignes de ton texte que Whisper n'a pas entendues du tout (le tout début,
    # des backs…) mais où ta voix chante déjà → gardées, autant que le temps chanté le permet
    if lo > 0 and voiced and out:
        first = out[0]["s"]
        rate = _rate([x for x in out if x.get("_ok")] or out, voiced)
        # chant juste avant : on remonte les moments chantés, jamais au-delà d'un vrai silence (> 1,2 s)
        near, edge = _vclip(voiced, 0.0, first - 0.05), first
        start = first
        for a_, b_ in reversed(near):
            if edge - b_ > 1.2:
                break
            start, edge = a_, a_
        cap = voiced_len(voiced, start, first - 0.05) * rate
        early = [r for r in R if r["s"] < first - 0.05 and r["s"] >= start - 0.1]
        add, j = [], lo - 1
        while j >= 0 and cap >= 1.5:
            g0 = j
            while g0 > 0 and T[g0 - 1]["g"] == T[j]["g"]:
                g0 -= 1
            line = T[g0:j + 1]
            ls = sum(_syllables(x["w"]) for x in line)
            # Whisper a entendu autre chose ici (une back que tu n'as pas écrite) : ligne pas ajoutée
            if early and not any(_sim(r["k"], x["k"]) >= 0.6 for r in early for x in line):
                break
            # ta voix démarre après un silence : c'est le début d'une ligne → la ligne entière
            if ls <= cap * 1.25 or (start > 0.2 and not add and ls <= cap * 2.2):
                add = line + add
                cap -= ls
                j = g0 - 1
                continue
            part = []  # l'extrait commence au milieu de cette ligne : sa fin seulement
            for x in reversed(line):
                n_ = _syllables(x["w"])
                if n_ > cap:
                    break
                part.insert(0, x)
                cap -= n_
            add = part + add
            break
        if add:
            need = sum(_syllables(x["w"]) for x in add) / rate
            t0, v = first - 0.05, 0.0
            for a_, b_ in reversed(_vclip(voiced, start, first - 0.05)):
                if v + (b_ - a_) >= need:
                    t0 = b_ - (need - v)
                    break
                v += b_ - a_
                t0 = a_
            new = [dict({"w": x["w"], "g": x["g"]}, **({"b": True} if x.get("b") else {})) for x in add]
            spread(new, max(start, t0), first - 0.03, voiced)
            out = new + out
    return out, good / max(1, len(out), len(R))  # part des mots entendus retrouvés dans ton texte


def snap_to_voice(lines, vocals, start, dur):
    """Avec la voix seule : chaque ligne commence exactement quand ta voix reprend (montée du
    niveau de la piste voix près du moment donné par Whisper, ±0,35 s)."""
    ffmpeg = C.tool_path("ffmpeg.exe")
    if not (ffmpeg and vocals and lines):
        return lines
    try:
        r = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-ss", f"{max(0.0, start):.3f}", "-t", f"{dur:.3f}",
                            "-i", str(vocals), "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], capture_output=True, timeout=120,
                           creationflags=C.NO_WINDOW, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        return lines
    import array
    pcm = array.array("h")
    pcm.frombytes(r.stdout[: len(r.stdout) // 2 * 2])
    hop = 80  # 10 ms
    rms = [(sum(x * x for x in pcm[i:i + hop]) / hop) ** 0.5 for i in range(0, len(pcm) - hop, hop)]
    if not rms:
        return lines
    loud = sorted(rms)[int(len(rms) * 0.9)] or 1
    thr = loud * 0.12
    out = []
    for i, ln in enumerate(lines):
        c = int(ln["s"] * 100)
        lo, hi = max(0, c - 35), min(len(rms) - 1, c + 35)
        best = None
        for f in range(lo + 3, hi + 1):  # attaque : silence juste avant, voix juste après
            if rms[f] >= thr and max(rms[f - 3:f]) < thr and (best is None or abs(f - c) < abs(best - c)):
                best = f
        s = best / 100 if best is not None else ln["s"]
        prev_s = out[-1]["s"] if out else -1
        out.append({**ln, "s": round(max(s, prev_s + 0.1), 2)})
    for i in range(len(out) - 1):
        if out[i]["e"] >= lines[i + 1]["s"] - 0.01:  # collée à la suivante : le reste
            out[i]["e"] = out[i + 1]["s"]
        out[i]["e"] = max(out[i]["e"], out[i]["s"] + 0.2)
    return out


def clean_lines(lines, dur=None):
    """Lignes venues de l'app (corrigées à la main) : texte court, temps rangés, sans chevauchement."""
    out = []
    for x in lines or []:
        if not isinstance(x, dict):
            continue
        t = re.sub(r"\s+", " ", str(x.get("t") or "")).strip()[:120]
        try:
            s, e = float(x.get("s")), float(x.get("e"))
        except (TypeError, ValueError):
            continue
        if not t or s < 0 or (dur and s >= dur):
            continue
        y = {"t": t, "s": s, "e": max(e, s + 0.1)}
        wo = x.get("wo")
        if isinstance(wo, list) and 0 < len(wo) <= 40 and len(wo) == len(t.split()):
            try:
                y["wo"] = [round(max(0.0, min(60.0, float(o))), 2) for o in wo]
            except (TypeError, ValueError):
                pass
        out.append(y)
    out.sort(key=lambda x: x["s"])
    for i in range(len(out) - 1):
        out[i]["e"] = min(out[i]["e"], out[i + 1]["s"])
    if dur:  # extrait coupé : pas de ligne qui passe en un éclair au début ou au cut de la fin
        import mf_trim as TR
        out = TR.fit_lines(out, dur)
    return out[:400]


def _run_whisper(cmd, exe, dur, say):
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                            creationflags=C.NO_WINDOW, cwd=str(exe.parent))
    tail = []
    end = time.time() + max(900, dur * 60)
    for raw in iter(proc.stdout.readline, b""):
        line = raw.decode("utf-8", "replace").strip()
        if line:
            tail = (tail + [line])[-12:]
        m = re.search(r"progress\s*=\s*(\d+)%", line)
        if m:
            say("Écoute des paroles…", int(m.group(1)))
        if time.time() > end:
            proc.kill()
            raise PromoError("la transcription a pris trop de temps")
    proc.wait(timeout=60)
    if proc.returncode != 0:
        C.log("whisper : " + " | ".join(tail[-6:]))
    return proc.returncode, tail


def wave_samples(path, sr=8000):
    """Le son entier en mono 8 kHz (entiers 16 bits) : forme d'onde du choix de l'extrait."""
    import array
    ffmpeg = C.tool_path("ffmpeg.exe")
    pcm = array.array("h")
    if not ffmpeg:
        return pcm
    try:
        r = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-i", str(path), "-ac", "1", "-ar", str(sr),
                            "-f", "s16le", "-"], capture_output=True, timeout=180, creationflags=C.NO_WINDOW, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        return pcm
    pcm.frombytes(r.stdout[: len(r.stdout) // 2 * 2])
    return pcm


def audio_duration(path):
    d = C.audio_seconds(path)
    return round(d, 2) if d else None


def transcribe(audio, start=0.0, dur=None, vocals=None, progress=None, lang="fr", threads=None, mode="court",
               isolate=True, snap=True, quality=None, title="", slow=None, text=""):
    """Paroles de l'extrait [start, start+dur] : {words, lines} (temps depuis le début de l'extrait).

    Whisper écoute TA VOIX SEULE : ta piste voix si tu l'as donnée, sinon ta voix séparée du beat
    sur le PC (mf_sep). Chaque mot est ensuite recalé sur l'attaque réelle de ta voix."""
    say = progress or (lambda *_: None)
    quality = _quality(quality)
    exe, model = ensure_whisper(say, quality)
    ffmpeg = C.tool_path("ffmpeg.exe")
    if not ffmpeg:
        raise PromoError("ffmpeg manquant")
    total = audio_duration(vocals or audio) or 0
    start = max(0.0, float(start or 0))
    dur = float(dur) if dur else max(1.0, total - start)
    pad = min(start, 1.0)
    with tempfile.TemporaryDirectory(prefix="melofinds-paroles-", ignore_cleanup_errors=True) as tmp:
        voice, off, how = (Path(vocals), start - pad, "piste voix") if vocals else (Path(audio), start - pad, "mix")
        if not vocals and isolate:
            import mf_sep as S
            if S.available():
                try:
                    voice = S.separate(audio, start - pad, dur + pad + 0.5, Path(tmp) / "voix.wav", say)
                    off, how = 0.0, "voix séparée"
                except Exception as e:  # séparation impossible : Whisper écoute le mix (moins précis)
                    C.log(f"Promo : voix non séparée ({e})")
        wav = Path(tmp) / "extrait.wav"
        flt = "highpass=f=100,lowpass=f=7000,dynaudnorm=f=150" if how == "mix" else "highpass=f=70,dynaudnorm=f=150"
        # un court silence avant le son : Whisper ne rate plus les mots dits tout au début
        flt = f"adelay={int(LEAD * 1000)}:all=1," + flt
        # slow (< 1) : la voix est ralentie (même hauteur) pour que Whisper suive un débit rapide ;
        # les moments des mots sont ensuite remis à la vraie vitesse
        slow = MODELS[quality]["slow"] if slow is None else slow
        slow = float(slow) if slow and 0.5 <= float(slow) < 1 else 1.0
        if slow < 1:
            flt += f",atempo={slow:.3f}"
        r = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{off:.3f}",
                            "-t", f"{dur + pad + 0.5:.3f}", "-i", str(voice), "-vn", "-ac", "1", "-ar", "16000",
                            "-af", flt, "-c:a", "pcm_s16le", str(wav)],
                           capture_output=True, timeout=300, creationflags=C.NO_WINDOW, stdin=subprocess.DEVNULL)
        if r.returncode != 0 or not wav.exists():
            raise PromoError(f"son illisible : {C.last_line(r.stderr)}")
        say("Écoute des paroles…", 0)
        base = [str(exe), "-m", str(model), "-f", str(wav), "-l", lang, "-ojf", "-of", str(Path(tmp) / "paroles"),
                "-t", str(threads or max(2, min(8, (os.cpu_count() or 4)))), "-pp", "--dtw", MODELS[quality]["dtw"],
                "-bs", "5", "-bo", "5", "--prompt", prompt_for(title, text)]
        out = Path(tmp) / "paroles.json"
        # « -nfa » : l'alignement mot à mot (DTW) ne marche pas avec l'accélération « flash attention »
        # (activée d'office dans les versions récentes) ; sans cette option si la version ne la connaît pas
        for cmd in (base + ["-nfa"], base):
            code, tail = _run_whisper(cmd, exe, dur, say)
            if code == 0 and out.exists():
                break
            if not any(re.search(r"unknown|invalid|usage", t, re.I) for t in tail):
                break
        if code != 0 or not out.exists():
            raise PromoError("transcription impossible : " + (tail[-1] if tail else f"code {code}"))
        data = json.loads(out.read_bytes().decode("utf-8", "surrogateescape"))
        dtw = sum(1 for seg in data.get("transcription") or [] for t in seg.get("tokens") or []
                  if isinstance(t.get("t_dtw"), (int, float)) and t["t_dtw"] >= 0)
        words = []
        for w in words_from_json(data):
            s, e = w["s"] * slow - pad - LEAD, w["e"] * slow - pad - LEAD
            if e <= 0 or s >= dur:
                continue
            words.append({"w": w["w"], "s": round(max(0.0, s), 2), "e": round(min(dur, e), 2), "g": w.get("g", 0)})
        if dtw:  # retard de Whisper corrigé (les mots restent dans l'ordre)
            for w in words:
                w["s"] = round(max(0.0, w["s"] - DTW_SHIFTS.get(quality, DTW_SHIFT)), 2)
        aligned = None
        # moments où ta voix chante vraiment (voix seule), sinon ceux où Whisper a entendu des mots
        env = _voice_env(voice, off + pad, dur) if how != "mix" else None
        voiced = voiced_from_env(env) or voiced_from_words(words, dur)
        words = desilence(words, voiced if env else None, dur)  # 1er mot daté pendant l'intro : recalé
        if str(text or "").strip():  # tes paroles collées : tes mots, au moment où tu les dis
            mine, aligned = place_text(words, text, dur, voiced)
            if not mine:
                raise PromoError("aucun mot dans tes paroles")
            words = desilence(mine, voiced if env else None, dur)
        if how != "mix" and snap:  # voix seule : chaque mot recalé sur l'attaque réelle de la voix
            say("Calage des mots sur ta voix…", None)
            words = snap_words(words, voice, off + pad, dur, env=env)
    lines = lines_from_words(words, mode, end=dur)
    return {"words": words, "lines": lines, "dur": round(dur, 2), "dtw": dtw, "voice": how, "quality": quality, "aligned": aligned}


def _voice_env(voice, off, dur):
    """Énergie de la voix (dB) toutes les 10 ms, à partir de `off` secondes dans le fichier."""
    ffmpeg = C.tool_path("ffmpeg.exe")
    if not ffmpeg:
        return None
    try:
        r = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-ss", f"{max(0.0, off):.3f}", "-t", f"{dur + 0.5:.3f}",
                            "-i", str(voice), "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], capture_output=True, timeout=120,
                           creationflags=C.NO_WINDOW, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        return None
    import array
    import math
    pcm = array.array("h")
    pcm.frombytes(r.stdout[: len(r.stdout) // 2 * 2])
    hop = 80
    env = []
    for i in range(0, len(pcm) - hop, hop):
        e = sum(x * x for x in pcm[i:i + hop]) / hop
        env.append(10 * math.log10(e + 1.0))
    return env


def snap_words(words, voice, off, dur, reach=0.12, later=0.05, env=None):
    """Recale les mots sur les attaques de la voix seule (montées d'énergie). Mise en
    correspondance globale dans l'ordre (programmation dynamique) : chaque mot prend une attaque
    différente, la plus proche de son moment Whisper (jusqu'à `reach` s avant, `later` s après) ;
    sinon il garde ce moment. Mesuré (CI) : 0,05 s d'erreur moyenne → environ 0,03 s."""
    env = env or _voice_env(voice, off, dur)
    if not env or not words:
        return words
    srt = sorted(env)
    floor, peak = srt[len(env) // 10], srt[int(len(env) * 0.95)]
    if peak - floor < 12:  # pas de voix nette : on ne touche à rien
        return words
    strength = [0.0] * len(env)
    for t in range(3, len(env)):
        rise = env[t] - env[t - 3]
        if rise > 4 and env[t] > floor + (peak - floor) * 0.3:
            strength[t] = rise
    cands = []  # attaques : maxima locaux, au moins 60 ms d'écart
    for t in range(3, len(env) - 1):
        if strength[t] > 0 and strength[t] >= strength[t - 1] and strength[t] >= strength[t + 1]:
            if cands and t - cands[-1][0] < 6:
                if strength[t] > cands[-1][1]:
                    cands[-1] = (t, strength[t])
                continue
            cands.append((t, strength[t]))
    times = [(t - 2) / 100 for t, _ in cands]  # début de la montée
    n, m = len(words), len(times)
    if not m:
        return words
    big = 10 ** 9
    keep = reach * 0.9  # coût d'un mot laissé à son moment Whisper
    # best[i][j] : coût minimal des i premiers mots en n'utilisant que les j premières attaques
    best = [[0.0] * (m + 1)] + [[big] * (m + 1) for _ in range(n)]
    how = [[None] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        ws = words[i - 1]["s"]
        for j in range(0, m + 1):
            c = best[i - 1][j] + keep  # mot non recalé
            h = ("keep", j)
            if j > 0:
                c2 = best[i][j - 1]  # attaque j inutilisée
                if c2 < c:
                    c, h = c2, ("skip", j - 1)
                d = times[j - 1] - ws  # mesuré : avancer jusqu'à 0,12 s aide ; reculer de plus de 0,05 s non
                if -reach <= d <= later:
                    d = abs(d)
                    c3 = best[i - 1][j - 1] + d - 0.01 * min(cands[j - 1][1], 20) / 20
                    if c3 < c:
                        c, h = c3, ("take", j - 1)
            best[i][j], how[i][j] = c, h
    out = [dict(w) for w in words]
    i, j = n, m
    while i > 0:
        kind, jj = how[i][j]
        if kind == "take":
            out[i - 1]["s"] = round(max(0.0, times[jj]), 2)
            i, j = i - 1, jj
        elif kind == "skip":
            j = jj
        else:
            i, j = i - 1, jj
    for k in range(1, n):  # toujours dans l'ordre
        out[k]["s"] = round(max(out[k]["s"], out[k - 1]["s"] + 0.05), 2)
    for k in range(n - 1):
        out[k]["e"] = max(out[k]["s"] + 0.05, min(out[k]["e"], out[k + 1]["s"]))
    return out


# ---------------------------------------------------------------------------
# Sous-titres (ASS) et vidéo

def _ass_time(t):
    t = max(0.0, t)
    h, rem = divmod(int(round(t * 100)), 360000)
    m, rem = divmod(rem, 6000)
    s, cs = divmod(rem, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _ass_text(t, case):
    t = t.upper() if case == "upper" else t.lower() if case == "lower" else t
    return t.replace("\\", "/").replace("{", "(").replace("}", ")").replace("\n", " ")


POS_XY = {"centre": (5, H / 2), "bas": (2, H - 430), "haut": (8, 360), "milhaut": (5, 660), "milbas": (5, 1260)}


def _ass_col(rgb):
    r, g, b = rgb
    return f"&H{b:02X}{g:02X}{r:02X}&"


def _ass_alpha(a):
    return f"&H{max(0, min(255, int(round((1 - a) * 255)))):02X}&"


def sub_side(marge=0.0):
    """Marge gauche / droite des paroles classiques (px) : 90, jusqu'à 340 avec la marge au maximum (comme le site)."""
    return 90 + 250 * clean_marge(marge)


def _text_box(text, st, size, pos, fonts=None, side=90):
    """Bloc de texte d'une ligne classique, autour de son point d'accroche (comme libass le pose) :
    (gauche, droite, haut, bas) en px, haut / bas relatifs au point d'accroche."""
    import mf_kinetic as K
    measure = K.measurer(Path(fonts or fonts_dir()) / FONT_FILES.get(st["font"], ""))
    em_px = size / st.get("em", 1.3)
    width = measure(text) * em_px + st["spacing"] * max(0, len(text) - 1)
    avail = W - 2 * side
    n = max(1, int(-(-width // avail)))
    wmax = min(width, avail)
    h = n * size
    top = -h / 2 if pos not in ("bas", "haut") else (-h if pos == "bas" else 0.0)
    return W / 2 - wmax / 2, W / 2 + wmax / 2, top, top + h


def _wrap_breaks(text, st, size, fonts=None, side=90):
    """Où couper la ligne (indices des espaces → retour à la ligne), comme le site (promoWrap) : au plus large
    possible, et deux lignes équilibrées. Sert quand le texte grossit à l'apparition (pop, zoom, choc…) : sans
    ça, le texte agrandi passerait sur deux lignes puis reviendrait sur une seule (saut à l'image)."""
    import mf_kinetic as K
    measure = K.measurer(Path(fonts or fonts_dir()) / FONT_FILES.get(st["font"], ""))
    em_px = size / st.get("em", 1.3)
    width = lambda x: measure(x) * em_px + st["spacing"] * max(0, len(x) - 1)
    avail = W - 2 * side
    spans, i = [], 0
    for w in text.split(" "):
        if w:
            spans.append((i, w))
        i += len(w) + 1
    if len(spans) < 2:
        return set()
    lines = [[spans[0]]]
    for sp in spans[1:]:
        if width(" ".join(x[1] for x in lines[-1] + [sp])) > avail:
            lines.append([sp])
        else:
            lines[-1].append(sp)
    if len(lines) == 2:  # deux lignes équilibrées
        best = None
        for k in range(1, len(spans)):
            wa, wb = width(" ".join(x[1] for x in spans[:k])), width(" ".join(x[1] for x in spans[k:]))
            if wa <= avail and wb <= avail and (best is None or abs(wa - wb) < best[0]):
                best = (abs(wa - wb), k)
        if best:
            lines = [spans[:best[1]], spans[best[1]:]]
    return {ln[0][0] - 1 for ln in lines[1:]}


def _warp_cuts(w, x0, x1, y0, y1):
    """Morceaux d'un texte déformé dans la zone (x0, x1, y0, y1) : [(clip, dx, ky, cy, a)] — clip en px écran,
    dx : glissement de la tranche, ky : étirement en hauteur de la colonne autour de y = cy (None : le point
    d'accroche du texte), a : opacité de la tranche. Le premier et le dernier
    morceau vont jusqu'au bord de l'écran (rien du texte ne peut disparaître)."""
    import mf_textfx as T
    key = "rows" if "rows" in w else "cols"
    over = w.get("pin") in ("drip", "spike")  # texte intact + coulures (sous cy) / épines (au-dessus de cy)
    cy = y0 + (T.DRIP_V if w.get("pin") == "drip" else T.SPIKE_V) * (y1 - y0) if over else None
    parts = []
    for u0, u1, v, *al in w[key]:  # morceaux voisins identiques : un seul
        al = al[0] if al else 1.0
        if parts and parts[-1][2] == v and parts[-1][3] == al:
            parts[-1][1] = u1
        else:
            parts.append([u0, u1, v, al])
    out = []
    if over:
        out.append((None, 0.0, 1.0, None, 1.0))
        for u0, u1, v, _al in parts:
            if v != 1:
                a, b = x0 + u0 * (x1 - x0), x0 + u1 * (x1 - x0)
                out.append(((a, cy, b, H) if w["pin"] == "drip" else (a, 0, b, cy), 0.0, v, cy, 1.0))
        return out
    for i, (u0, u1, v, al) in enumerate(parts):
        if key == "rows":
            a = 0 if i == 0 else y0 + u0 * (y1 - y0)
            b = H if i == len(parts) - 1 else y0 + u1 * (y1 - y0)
            out.append(((0, a, W, b), v, 1.0, None, al))
        else:
            a = 0 if i == 0 else x0 + u0 * (x1 - x0)
            b = W if i == len(parts) - 1 else x0 + u1 * (x1 - x0)
            out.append(((a, 0, b, H), 0.0, v, cy, 1.0))
    return out


def _warp_pieces(w, box, px, py, sy, pad):
    """Morceaux d'une ligne classique déformée : [(clip, dx, dy, ky, a)] (étirée autour de son point d'accroche,
    ou du haut / du bas du texte : dy recale l'étirement fait autour de l'accroche)."""
    left, right, top, bottom = box
    return [(c, dx, 0.0 if cy is None else (cy - py) * (1 - ky), ky, a)
            for c, dx, ky, cy, a in _warp_cuts(w, left - pad, right + pad, py + (top - pad) * sy, py + (bottom + pad) * sy)]


def _fx_events(x, st, pos, size, fx, idx, warp="aucune", fonts=None, bord=1.0, side=90):
    """Une ligne animée → événements ASS (un par état, au rythme des images : 30 / s).
    warp : déformation du texte lui-même (découpé en tranches / colonnes, voir mf_textfx.warp)."""
    import mf_textfx as T
    text = _ass_text(x["t"], st["case"])
    an, y0 = POS_XY.get(pos) or POS_XY["centre"]
    x0 = W / 2
    d = max(0.05, x["e"] - x["s"])
    letters = list(text)
    seed = T.seed_of(x["t"], idx)
    warp = warp if warp in T.WARPS else "aucune"
    if warp == "aucune":
        frames = [(k0, k1, s, None) for k0, k1, s in T.frames(fx, d, len(letters), seed, text)]
    else:  # la déformation change 15 fois / s : états regroupés tant que rien ne change
        frames = []
        total = max(1, int(math.ceil(d * T.FPS - 1e-6)))
        for k in range(0, total, T.WARP_STEP):
            s, w = T.state(fx, k, d, len(letters), seed, text), T.warp(warp, k, seed)
            if frames and frames[-1][2] == s and frames[-1][3] == w:
                frames[-1][1] = min(total, k + T.WARP_STEP)
            else:
                frames.append([k, min(total, k + T.WARP_STEP), s, w])
    box = _text_box(text, st, size, pos, fonts, side) if warp != "aucune" else None
    pad = st["outline"] * 2 * bord + st["shadow"] + 6
    fixed = any(f[2]["sx"] > 1 or f[2]["sy"] > 1 for f in frames)  # le texte grossit : coupures fixées d'avance
    if fixed:
        for j in _wrap_breaks(text, st, size, fonts, side):
            letters[j] = r"\N"
    out = []
    for k0, k1, s, w in frames:
        t0, t1 = x["s"] + k0 / T.FPS, min(x["e"], x["s"] + k1 / T.FPS)
        if t1 - t0 < 0.005 or s["alpha"] <= 0:
            continue
        if s["reveal"] >= 0:  # machine / mot à mot : lettres pas encore là invisibles (la ligne ne bouge pas)
            f, p = s["reveal"], s["reveal"] + s["rr"]
            part = ("{\\alpha" + _ass_alpha(s["ra"] * s["alpha"]) + "}" + "".join(letters[f:p])) if s["rr"] and p > f else ""
            body = "".join(letters[:f]) + part + r"{\alpha&HFF&}" + "".join(letters[p:])
        else:
            body = "".join(letters)
        px, py = x0 + s["dx"], y0 + s["dy"]
        span = f"{_ass_time(t0)},{_ass_time(t1)},Promo,,0,0,0,,"
        pieces = _warp_pieces(w, box, px, py, s["sy"], pad) if w else [(None, 0.0, 0.0, 1.0, 1.0)]

        def ev(layer, ox, oy, extra, la, sx=s["sx"], sy=s["sy"], rot=True):
            """la : opacité de la couche (multipliée par celle de la tranche : no signal)."""
            for clip, dx, dy, ky, pa in pieces:
                al = la * pa
                tags = ((r"\q2" if fixed else "") + rf"\an{an}\pos({px + ox + dx:.1f},{py + oy + dy:.1f})\fscx{sx * 100:.0f}\fscy{sy * ky * 100:.0f}"
                        + (rf"\frz{-s['rot']:.2f}" if rot and s["rot"] else "") + (rf"\blur{s['blur']:.1f}" if rot and s["blur"] else "")
                        + (rf"\clip({clip[0]:.0f},{clip[1]:.0f},{clip[2]:.0f},{clip[3]:.0f})" if clip else ""))
                out.append(f"Dialogue: {layer},{span}{{{tags}{extra}{'' if al >= 1 else chr(92) + 'alpha' + _ass_alpha(al)}}}{body}")
        if s["glow"]:  # néon : lueur douce sous le texte
            c = _ass_col(T.NEON)
            ev(0, 0, 0, f"\\bord{st['outline'] * 2}\\blur10\\shad0\\1c{c}\\3c{c}", 0.4 * s["glow"])
        if s["ga"]:  # lag : image fantôme
            ev(1, s["gx"], s["gy"], "", s["ga"] * s["alpha"], rot=False)
        if s["split"]:  # glitch : léger dédoublement (couleurs adoucies) de part et d'autre
            for dx, col in ((-s["split"], T.SPLIT[0]), (s["split"], T.SPLIT[1])):
                ev(1, dx, 0, f"\\bord0\\shad0\\1c{_ass_col(col)}", 0.35 * s["alpha"], rot=False)
        ev(2, 0, 0, "", s["alpha"])
    return out


def _warp_names():
    import mf_textfx as T
    return T.WARPS


def _fx_names():
    import mf_textfx as T
    return T.FX


def clean_kin(kin):
    """Réglages du texte géant venus de l'app : valeurs connues seulement."""
    import mf_kinetic as K
    kin = kin if isinstance(kin, dict) else {}
    out = {"layout": kin.get("layout") if kin.get("layout") in K.LAYOUTS else "classique",
           "ink": kin.get("ink") if kin.get("ink") in K.INKS else "blanc",
           "accent": kin.get("accent") if kin.get("accent") in K.ACCENTS else "aucune",
           "adapt": bool(kin.get("adapt")), "bord": clean_bord(kin.get("bord")), "marge": clean_marge(kin.get("marge"))}
    return out


def clean_marge(m):
    """Marge sur les côtés : 0 (le texte va presque au bord) à 1 (grosse marge), par pas de 0.05 (comme le site)."""
    try:
        m = float(m)
    except (TypeError, ValueError):
        return 0.0
    if m != m:  # NaN
        return 0.0
    return round(max(0.0, min(1.0, m)) * 20) / 20


def clean_bord(b):
    """Bordure du texte : 0 (aucune) à 3 fois celle du style, 1 par défaut (comme le site), au quart près."""
    try:
        b = float(b)
    except (TypeError, ValueError):
        return 1.0
    if b != b:  # NaN
        return 1.0
    return round(max(0.0, min(3.0, b)) * 4) / 4


def kin_line_alpha(b):
    """Contour du texte géant : un peu plus marqué quand la bordure est plus épaisse (comme le site)."""
    return min(0.9, 0.5 + 0.2 * (b - 1)) if b > 1 else 0.5


def _kin_warp_segments(plan_, lines, warp, font):
    """Texte géant déformé : [(t0, t1, état)] image par image, états identiques regroupés (état None : intact)."""
    import mf_kinetic as K
    import mf_textfx as T
    if warp not in T.WARPS or warp == "aucune" or not plan_:
        return []
    f0 = math.floor(min(p["t0"] for p in plan_) * T.FPS)
    f1 = math.ceil(max(p["t1"] for p in plan_) * T.FPS)
    segs = []
    for f in range(f0, f1 + 1):
        stt = K.warp_at(plan_, lines, warp, f / T.FPS, font)
        if segs and segs[-1][2] == stt:
            segs[-1][1] = (f + 1) / T.FPS
        else:
            segs.append([f / T.FPS, (f + 1) / T.FPS, stt])
    return segs


def _kin_events(lines, st, pos, scale, kin, feats, fonts, warp="aucune", fx="aucune"):
    """Texte géant : un événement ASS par mot et par état (couleur, saut, copie décalée…).
    warp : les mots affichés sont découpés en tranches qui glissent / colonnes étirées (comme le site).
    fx : animation des paroles jouée sur chaque mot quand il arrive (mf_kinetic.fx_frames, comme le site)."""
    import mf_kinetic as K
    import mf_textfx as T
    font = st["font"]
    measure = K.measurer(Path(fonts or fonts_dir()) / FONT_FILES.get(font, ""))
    em_r, desc, cap = FONT_EM.get(font, 1.3), K.FONT_DESC.get(font, 0.3), K.FONT_CAP.get(font, 0.72)
    out = []
    plan_ = K.plan(lines, font, measure, kin["layout"], pos, scale, st["case"], kin["ink"], kin["accent"], kin["adapt"], feats, marge=kin["marge"])
    segs = _kin_warp_segments(plan_, lines, warp, font)
    for p in plan_:
        if p["alpha"] <= 0:
            continue
        letters = list(_ass_text(p["w"], ""))
        kb = kin["bord"]
        fs, bord, la = p["em"] * em_r, max(2.0, p["em"] * 0.012) * kb, kin_line_alpha(kb)
        z, wpx = K.fx_zoom(p["em"]), measure(p["w"]) * p["em"]
        other = (12, 12, 12) if p["col"] != (12, 12, 12) else (255, 255, 255)
        spans = [(p["t0"], p["t1"], None)]
        if segs:
            spans = [(max(p["t0"], a), min(p["t1"], b), stt) for a, b, stt in segs if a < p["t1"] and b > p["t0"]]
        fxs = K.fx_frames(fx, p)
        if fxs:
            spans = [(max(a, c), min(b, e), stt, f) for a, b, stt in spans for c, e, f in fxs if c < b and e > a]
        else:
            spans = [(a, b, stt, None) for a, b, stt in spans]
        for t0, t1, stt, f in spans:
            if t1 - t0 < 0.005:
                continue
            A = p["alpha"] * (f["alpha"] if f else 1.0)
            if A <= 0:
                continue
            fsx, fsy = (f["sx"], f["sy"]) if f else (1.0, 1.0)
            # l'animation grossit le mot depuis son centre et le décale à l'échelle du mot
            x = p["x"] + p["dx"] + ((f["dx"] * z - (fsx - 1) * wpx * p["sc"] / 2) if f else 0.0)
            y = p["y"] + desc * p["em"] + ((f["dy"] * z + (fsy - 1) * (desc + cap / 2) * p["em"] * p["sc"]) if f else 0.0)
            if f and f["reveal"] >= 0:  # machine / mot à mot : lettres pas encore là invisibles
                a0, a1 = f["reveal"], f["reveal"] + f["rr"]
                part = ("{\\1a" + _ass_alpha(f["ra"] * A) + "\\3a" + _ass_alpha(la * f["ra"] * A) + "}" + "".join(letters[a0:a1])) if f["rr"] else ""
                text = "".join(letters[:a0]) + part + r"{\alpha&HFF&}" + "".join(letters[a1:])
            else:
                text = "".join(letters)
            span = f"{_ass_time(t0)},{_ass_time(t1)},Promo,,0,0,0,,"
            pieces = [(None, 0.0, 1.0, None, 1.0)]
            ay = y
            if stt:
                w, (x0, x1, y0, y1), ay = stt
                pieces = _warp_cuts(w, x0, x1, y0, y1)
            extra = ""
            if f and f["blur"]:
                extra += rf"\blur{f['blur'] * z:.1f}"
            if f and f["rot"]:
                extra += rf"\frz{-f['rot']:.2f}"
            for clip, dx, ky, cy, pa in pieces:
                c0 = ay if cy is None else cy  # colonne étirée autour du milieu des mots affichés (ou du haut / du bas)
                yy = c0 + (y - c0) * ky
                Ap = A * pa  # tranche à demi effacée (no signal)
                sx, sy = p["sc"] * fsx, p["sc"] * fsy * ky
                sc = f"\\fscx{sx * 100:.0f}\\fscy{sy * 100:.0f}" if sx != 1 or sy != 1 else ""
                cl = rf"\clip({clip[0]:.0f},{clip[1]:.0f},{clip[2]:.0f},{clip[3]:.0f})" if clip else ""
                at = lambda ox: f"\\an1\\pos({x + dx + ox:.1f},{yy:.1f})\\fs{fs:.1f}{sc}{cl}\\fsp0{extra}"
                if f and f["glow"]:  # lueur douce
                    c = _ass_col(T.NEON)
                    out.append(f"Dialogue: 0,{span}{{{at(0)}\\bord{max(4.0, p['em'] * 0.05):.1f}\\blur{p['em'] * 0.06:.1f}\\shad0"
                               f"\\1c{c}\\3c{c}\\alpha{_ass_alpha(0.4 * f['glow'] * Ap)}}}{text}")
                if p["split"]:
                    out.append(f"Dialogue: 1,{span}{{{at(p['split'])}\\bord0\\shad0"
                               f"\\1c{_ass_col(p['alt'])}\\alpha{_ass_alpha(0.55 * Ap)}}}{text}")
                if f and f["split"]:  # glitch : léger dédoublement
                    for ox, col in ((-f["split"] * z, T.SPLIT[0]), (f["split"] * z, T.SPLIT[1])):
                        out.append(f"Dialogue: 1,{span}{{{at(ox)}\\bord0\\shad0\\1c{_ass_col(col)}\\alpha{_ass_alpha(0.35 * Ap)}}}{text}")
                al = f"\\3a{_ass_alpha(la)}" if Ap >= 1 else f"\\1a{_ass_alpha(Ap)}\\3a{_ass_alpha(la * Ap)}"
                out.append(f"Dialogue: 2,{span}{{{at(0)}\\bord{bord:.1f}\\shad0"
                           f"\\1c{_ass_col(p['col'])}\\3c{_ass_col(other)}{al}}}{text}")
    return out


def make_ass(lines, style="impact", pos="centre", scale=1.0, fx="pop", kin=None, feats=None, fonts=None, warp="aucune"):
    import mf_textfx as T
    st = STYLES.get(style) or STYLES["impact"]
    kin = clean_kin(kin)
    fx = fx if fx in T.FX else "pop"
    warp = warp if warp in T.WARPS else "aucune"
    align, margin = POSITIONS.get(pos) or POSITIONS["centre"]
    import mf_kinetic as K
    size = int(st["size"] * K.clamp_scale(scale))
    side = int(round(sub_side(kin["marge"])))
    head = ["[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}", "WrapStyle: 0", "ScaledBorderAndShadow: yes", "",
            "[V4+ Styles]",
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, "
            "StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
            f"Style: Promo,{st['sys']},{size},{'&H000C0C0C' if kin['ink'] == 'noir' else '&H00FFFFFF'},&H00FFFFFF,"
            f"{'&H00FFFFFF' if kin['ink'] == 'noir' else '&H00000000'},&H78000000,0,0,0,0,100,100,{st['spacing']},0,1,"
            f"{st['outline'] * kin['bord']:g},{st['shadow']},{align},{side},{side},{margin},1", "",
            "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"]
    ev = []
    if kin["layout"] != "classique":
        return "\n".join(head + _kin_events(lines, st, pos, scale, kin, feats, fonts, warp, fx)) + "\n"
    lines = [dict(x, t=K.join_elided(x["t"])) for x in lines]  # « j' m'arrêterais » jamais coupé
    for i, x in enumerate(lines):
        if fx == "aucune" and warp == "aucune":
            at = f"{{\\an5\\pos({W // 2},{POS_XY[pos][1]:.0f})}}" if pos in ("milhaut", "milbas") else ""  # milieu haut / bas : placé au px
            ev.append(f"Dialogue: 2,{_ass_time(x['s'])},{_ass_time(x['e'])},Promo,,0,0,0,,{at}{_ass_text(x['t'], st['case'])}")
        else:
            ev += _fx_events(x, st, pos, size, fx, i, warp, fonts, kin["bord"], side)
    return "\n".join(head + ev) + "\n"


SPEEDS = (0.5, 0.75, 1.0, 1.25, 1.5, 2.0)


def media_duration(path):
    d = C.audio_seconds(path)
    return round(d, 2) if d else None


def clip_visual(bg, out, vstart=0.0, vlen=None, speed=1.0, w=W, h=H, fps=30, crf=18, total=None):
    """La partie choisie du visuel (à partir de `vstart` s, `vlen` s du visuel, vitesse `speed`)
    → clip propre en portrait w x h, images régulières, sans son : c'est lui qui tourne en boucle
    derrière les paroles (horodatage remis à zéro : la vidéo défile toujours, jamais figée)."""
    ffmpeg = C.tool_path("ffmpeg.exe")
    if not ffmpeg:
        raise PromoError("ffmpeg manquant")
    speed = min(4.0, max(0.25, float(speed or 1.0)))
    total = total if total is not None else (media_duration(bg) or 0.0)
    vstart = max(0.0, float(vstart or 0.0))
    if total:
        vstart = min(vstart, max(0.0, total - 0.3))
    span = float(vlen) if vlen else (total - vstart if total else 60.0)
    span = max(0.3, min(180.0 * speed, span, (total - vstart) if total else span))
    vf = (f"setpts=(PTS-STARTPTS)/{speed:.4f},scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},"
          f"setsar=1,fps={fps},format=yuv420p")
    r = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{vstart:.3f}", "-t", f"{span:.3f}",
                        "-i", str(bg), "-an", "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf), str(out)],
                       capture_output=True, timeout=600, creationflags=C.NO_WINDOW, stdin=subprocess.DEVNULL)
    if r.returncode != 0 or not Path(out).exists() or Path(out).stat().st_size < 500:
        raise PromoError(f"visuel illisible : {C.last_line(r.stderr)}")
    return Path(out), round(span / speed, 3)


def preview_stream(clip, offset=0.0, fps=12):
    """Images PNG du clip d'aperçu, au rythme réel et en boucle (pour l'aperçu qui bouge)."""
    ffmpeg = C.tool_path("ffmpeg.exe")
    if not ffmpeg:
        return None
    return subprocess.Popen([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-re", "-stream_loop", "-1",
                             "-ss", f"{max(0.0, offset):.3f}", "-i", str(clip), "-vf", f"fps={fps}", "-f", "image2pipe",
                             "-vcodec", "png", "-"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL,
                            creationflags=C.NO_WINDOW)


PNG_SIG = b"\x89PNG\r\n\x1a\n"


def png_frames(f):
    """Découpe un flux d'images PNG collées les unes aux autres (sortie de preview_stream)."""
    while True:
        sig = f.read(8)
        if len(sig) < 8 or sig != PNG_SIG:
            return
        parts = [sig]
        while True:
            head = f.read(8)
            if len(head) < 8:
                return
            n = int.from_bytes(head[:4], "big")
            if n > 50_000_000:
                return
            body = f.read(n + 4)
            if len(body) < n + 4:
                return
            parts += [head, body]
            if head[4:8] == b"IEND":
                break
        yield b"".join(parts)


GEN_W, GEN_H = 360, 640  # fond généré : calculé en 360x640 puis agrandi (dégradés doux : aucune perte visible)


def render(bg, audio, start, dur, lines, out, style="impact", pos="centre", scale=1.0, progress=None, visual=None, gen=None, fx="pop",
           kin=None, warp="aucune"):
    """Vidéo 1080x1920 : visuel (la partie choisie, recadré, en boucle) + extrait du son + paroles incrustées.
    visual : {"start": s dans la vidéo, "len": s utilisées (None : jusqu'à la fin), "speed": vitesse}.
    gen : {"style", "palette"} → fond généré qui bouge avec la musique (mf_gen), à la place de bg.
    kin : {"layout", "ink", "accent", "adapt"} → texte géant (mf_kinetic), qui suit le son si adapt."""
    say = progress or (lambda *_: None)
    ffmpeg = C.tool_path("ffmpeg.exe")
    if not ffmpeg:
        raise PromoError("ffmpeg manquant")
    fonts = ensure_fonts(say)
    dur = max(1.0, min(180.0, float(dur)))
    lines = clean_lines(lines, dur)
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="melofinds-promo-", ignore_cleanup_errors=True) as tmp:
        tmp = Path(tmp)
        kin = clean_kin(kin)
        feats = None
        if gen or (kin["adapt"] and kin["layout"] != "classique"):  # mesures du son (fond généré, texte qui suit le son)
            import mf_gen as G
            say("Écoute de ta musique…", None)
            feats = G.audio_features(audio, start, dur)
        (tmp / "paroles.ass").write_text(make_ass(lines, style, pos, scale, fx, kin, feats, fonts, warp), encoding="utf-8")
        fd = tmp / "fonts"
        fd.mkdir()
        for f in Path(fonts).glob("*.ttf"):
            shutil.copyfile(f, fd / f.name)
        part = tmp / "promo.mp4"
        vis = visual or {}
        if gen:  # fond généré : images calculées une à une
            video_in = ["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{GEN_W}x{GEN_H}", "-r", str(G.FPS), "-i", "-"]
            vf = f"scale={W}:{H}:flags=bicubic,ass=paroles.ass:fontsdir=fonts"
        else:
            say("Préparation du visuel…", None)
            seg, _ = clip_visual(bg, tmp / "visuel.mp4", vis.get("start") or 0.0, vis.get("len"), vis.get("speed") or 1.0)
            video_in = ["-stream_loop", "-1", "-i", str(seg)]
            vf = "ass=paroles.ass:fontsdir=fonts"
        af = f"afade=t=in:d=0.03,afade=t=out:st={max(0.0, dur - 0.4):.2f}:d=0.4"
        cmd = [ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-progress", "pipe:1", "-nostats",
               *video_in, "-ss", f"{float(start):.3f}", "-t", f"{dur:.3f}", "-i", str(audio),
               "-map", "0:v:0", "-map", "1:a:0", "-vf", vf, "-af", af, "-c:v", "libx264", "-preset", "veryfast", "-crf", "19",
               "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-t", f"{dur:.3f}", "-movflags", "+faststart",
               str(part)]
        if gen:
            cmd.remove("-nostdin")
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                stdin=subprocess.PIPE if gen else subprocess.DEVNULL,
                                creationflags=C.NO_WINDOW, cwd=str(tmp))
        if gen:
            def feed():
                try:
                    G.write_frames(feats, gen.get("style"), gen.get("palette"), GEN_W, GEN_H, proc.stdin)
                except (OSError, ValueError):
                    pass
                finally:
                    try:
                        proc.stdin.close()
                    except OSError:
                        pass
            threading.Thread(target=feed, daemon=True).start()
        for raw in iter(proc.stdout.readline, b""):
            m = re.match(rb"out_time_(?:us|ms)=(\d+)", raw)
            if m:
                say("Création de la vidéo…", min(99, int(int(m.group(1)) / 1e6 / dur * 100)))
        err = proc.stderr.read()
        proc.wait(timeout=60)
        if proc.returncode != 0 or not part.exists() or part.stat().st_size < 1000:
            raise PromoError(f"vidéo impossible : {C.last_line(err)}")
        shutil.move(str(part), str(out))
    say("Vidéo prête", 100)
    return out


def out_name(title, cfg=None):
    return videos_dir(cfg) / f"{safe_name(title)} - promo {datetime.now():%Y-%m-%d %H-%M-%S}.mp4"


def thumbnail(video, dest):
    ffmpeg = C.tool_path("ffmpeg.exe")
    if not ffmpeg:
        return None
    r = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-ss", "0.8", "-i", str(video),
                        "-frames:v", "1", "-vf", "scale=360:-2", str(dest)], capture_output=True, timeout=60,
                       creationflags=C.NO_WINDOW, stdin=subprocess.DEVNULL)
    return Path(dest) if r.returncode == 0 and Path(dest).exists() else None


# ---------------------------------------------------------------------------
# Visuels : tes vidéos et celles d'Instagram (avec le nom du compte pour la mention)

# ---------- presets : tout ce que tu as réglé dans Promo, rangé sous un nom (comme « Enregistrer / Enregistrer sous »)
PRESET_MAX = 200


def _preset_file():
    return C.P.base / "promo-presets.json"


def _num(v, lo, hi, dflt):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return dflt
    return dflt if v != v else min(hi, max(lo, v))


def _preset_lines(lines, dur):
    """Lignes placées : {t, s, e, wo?} (wo : moment de chaque mot depuis le début de la ligne)."""
    out = []
    for ln in (lines if isinstance(lines, list) else [])[:400]:
        if not isinstance(ln, dict):
            continue
        s = _num(ln.get("s"), 0.0, dur, 0.0)
        o = {"t": str(ln.get("t") or "")[:300], "s": s, "e": _num(ln.get("e"), s, dur, s)}
        if isinstance(ln.get("wo"), list):
            o["wo"] = [_num(x, 0.0, 60.0, 0.0) for x in ln["wo"][:80]]
        out.append(o)
    return out


def _preset_words(words, dur):
    """Mots entendus par Whisper : {w, s, e, g}."""
    out = []
    for w in (words if isinstance(words, list) else [])[:3000]:
        if isinstance(w, dict):
            s = _num(w.get("s"), 0.0, dur, 0.0)
            out.append({"w": str(w.get("w") or "")[:60], "s": s, "e": _num(w.get("e"), s, dur, s), "g": int(_num(w.get("g"), 0, 1e6, 0))})
    return out


def clean_preset(d):
    """Contenu d'un preset : valeurs connues seulement (le fichier peut avoir été touché à la main)."""
    import mf_gen as G
    import mf_textfx as TFX
    d = d if isinstance(d, dict) else {}
    dur = _num(d.get("dur"), 1.0, 600.0, 20.0)
    audio = str(d.get("audio") or "")
    out = {"audio": audio if Path(audio).suffix.lower() in AUDIO_EXT else "",
           "title": str(d.get("title") or "")[:200], "label": str(d.get("label") or "")[:200], "voice": bool(d.get("voice", True)),
           "vocals": str(d.get("vocals") or "") if Path(str(d.get("vocals") or "")).suffix.lower() in AUDIO_EXT else "",
           "start": _num(d.get("start"), 0.0, 36000.0, 0.0), "dur": dur,
           "lines": _preset_lines(d.get("lines"), dur), "words": _preset_words(d.get("words"), dur),
           "text": str(d.get("text") or "")[:20000],
           "style": d.get("style") if d.get("style") in STYLES else "impact",
           "fx": d.get("fx") if d.get("fx") in TFX.FX else "pop",
           "warp": d.get("warp") if d.get("warp") in TFX.WARPS else "aucune",
           "kin": clean_kin(d.get("kin")),
           "pos": d.get("pos") if d.get("pos") in POSITIONS else "centre",
           "scale": _num(d.get("scale"), 0.4, 2.0, 1.0),
           "mode": d.get("mode") if d.get("mode") in MODES else "court",
           "quality": d.get("quality") if d.get("quality") in MODELS else QUALITY,
           "tags": str(d.get("tags") or "")[:500],
           "bg": None, "gen": None, "vis": {"start": 0.0, "len": None, "speed": 1.0}}
    bg = d.get("bg")
    g = d.get("gen")
    if isinstance(bg, dict) and bg.get("file") and Path(str(bg["file"])).name == str(bg["file"]):
        out["bg"] = {k: str(bg[k])[:300] for k in ("file", "thumb", "user", "url", "at") if bg.get(k) is not None}
        vis = d.get("vis") if isinstance(d.get("vis"), dict) else {}
        out["vis"] = {"start": _num(vis.get("start"), 0.0, 36000.0, 0.0),
                      "len": None if vis.get("len") is None else _num(vis.get("len"), 0.1, 36000.0, None),
                      "speed": _num(vis.get("speed"), 0.25, 4.0, 1.0)}
    elif isinstance(g, dict) and g.get("style") in G.STYLES:
        out["gen"] = {"style": g["style"], "palette": g.get("palette") if g.get("palette") in G.PALETTE_NAMES else "neon"}
    return out


def presets():
    """[{id, name, at, data}], les derniers enregistrés d'abord."""
    db = C._read_json(_preset_file()).get("presets")
    out = []
    for p in db if isinstance(db, list) else []:
        if isinstance(p, dict) and re.fullmatch(r"[0-9a-f]{12}", str(p.get("id") or "")) and str(p.get("name") or "").strip():
            out.append({"id": p["id"], "name": str(p["name"])[:60], "at": _num(p.get("at"), 0, 1e12, 0), "data": clean_preset(p.get("data"))})
    return sorted(out, key=lambda p: -p["at"])


def _preset_write(items):
    C._write_json(_preset_file(), {"presets": [{k: p[k] for k in ("id", "name", "at", "data")} for p in items[:PRESET_MAX]]})


def preset_name(name, items, skip=None):
    """Nom propre et libre : « Mon preset », sinon « Mon preset (2) »…"""
    base = re.sub(r"\s+", " ", str(name or "")).strip()[:60] or "Preset"
    taken = {p["name"].lower() for p in items if p["id"] != skip}
    if base.lower() not in taken:
        return base
    n = 2
    while f"{base[:54]} ({n})".lower() in taken:
        n += 1
    return f"{base[:54]} ({n})"


def preset_save(name, data, pid=None):
    """Enregistrer (pid : met à jour ce preset) ou Enregistrer sous (pas de pid : un nouveau)."""
    items = presets()
    old = next((p for p in items if p["id"] == pid), None) if pid else None
    if old:
        p = {"id": old["id"], "name": preset_name(name or old["name"], items, skip=old["id"]), "at": time.time(), "data": clean_preset(data)}
        items = [p] + [x for x in items if x["id"] != old["id"]]
    else:
        p = {"id": secrets.token_hex(6), "name": preset_name(name, items), "at": time.time(), "data": clean_preset(data)}
        items = [p] + items
    _preset_write(items)
    return p


def preset_rename(pid, name):
    items = presets()
    for p in items:
        if p["id"] == pid:
            p["name"] = preset_name(name, items, skip=pid)
            _preset_write(items)
            return p
    raise PromoError("preset introuvable")


def preset_delete(pid):
    items = presets()
    _preset_write([p for p in items if p["id"] != pid])


def _visuals_db(cfg=None):
    return visuals_dir(cfg) / "visuels.json"


def visuals(cfg=None):
    """Visuels gardés : [{file, thumb, user, url, at}] (les plus récents d'abord, fichiers présents)."""
    try:
        db = json.loads(_visuals_db(cfg).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        db = []
    out = []
    for v in db if isinstance(db, list) else []:
        f = visuals_dir(cfg) / str(v.get("file") or "")
        if v.get("file") and f.exists() and f.parent == visuals_dir(cfg):
            out.append(v)
    return sorted(out, key=lambda v: -(v.get("at") or 0))


def _save_visual(entry, cfg=None):
    db = [v for v in visuals(cfg) if v.get("file") != entry["file"]]
    db.insert(0, entry)
    p = _visuals_db(cfg)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(db[:300], ensure_ascii=False, indent=1), encoding="utf-8")
    return entry


def ig_shortcode(url):
    m = IG_RE.match(str(url or "").strip())
    return m.group(1) if m else None


def ig_download(url, progress=None, cookies=None, cfg=None):
    """Télécharge la vidéo d'un post / reel Instagram (lien choisi par toi) dans Promo/Visuels."""
    say = progress or (lambda *_: None)
    url = str(url or "").strip()
    code = ig_shortcode(url)
    if not code:
        raise PromoError("colle le lien d'une vidéo Instagram (…instagram.com/reel/… ou /p/…)")
    have = next((v for v in visuals(cfg) if v.get("code") == code), None)
    if have:
        return have
    ytdlp, ffmpeg = C.tool_path("yt-dlp.exe"), C.tool_path("ffmpeg.exe")
    if not ytdlp:
        raise PromoError("yt-dlp manquant")
    dest = visuals_dir(cfg)
    dest.mkdir(parents=True, exist_ok=True)
    say("Téléchargement du visuel…", None)
    with tempfile.TemporaryDirectory(prefix="melofinds-visuel-", ignore_cleanup_errors=True) as tmp:
        cmd = [ytdlp, "--no-playlist", "--no-warnings", "--no-progress", "-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b",
               "--merge-output-format", "mp4", "--write-info-json", "-o", str(Path(tmp) / "v.%(ext)s"), "--max-filesize", "300M"]
        if ffmpeg:
            cmd += ["--ffmpeg-location", str(Path(ffmpeg).parent)]
        if cookies and Path(cookies).exists():
            cmd += ["--cookies", str(cookies)]
        r = C.run_tool(cmd + [f"https://www.instagram.com/p/{code}/"], 600)
        vids = [p for p in Path(tmp).iterdir() if p.suffix.lower() in VIDEO_EXT]
        if r.returncode != 0 or not vids:
            msg = C.last_line(r.stderr) or C.last_line(r.stdout)
            if re.search(r"login|log in|rate-limit|not available|private", msg, re.I):
                raise PromoError("Instagram demande d'être connecté : Réglages → Compte Instagram, puis réessaie")
            raise PromoError(f"téléchargement impossible : {msg[:160]}")
        info = {}
        for j in Path(tmp).glob("*.info.json"):
            try:
                info = json.loads(j.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                pass
        user = next((str(info.get(k)) for k in ("channel", "uploader_id", "uploader") if USER_RE.match(str(info.get(k) or ""))), "")
        name = f"{safe_name(user or 'instagram', 30)} - {code}.mp4"
        shutil.move(str(vids[0]), str(dest / name))
    th = thumbnail(dest / name, dest / f"{Path(name).stem}.jpg")
    return _save_visual({"file": name, "thumb": th.name if th else "", "user": user, "url": f"https://www.instagram.com/p/{code}/",
                         "code": code, "at": int(time.time())}, cfg)


def add_own_video(path, cfg=None):
    """Ta vidéo (choisie sur le PC) : copiée dans Promo/Visuels, sans mention."""
    src = Path(path)
    if src.suffix.lower() not in VIDEO_EXT or not src.is_file():
        raise PromoError("vidéo .mp4, .mov, .webm ou .mkv attendue")
    dest = visuals_dir(cfg)
    dest.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha1(f"{src.resolve()}|{src.stat().st_size}|{src.stat().st_mtime}".encode()).hexdigest()[:8]
    name = f"{safe_name(src.stem, 40)} - {digest}{src.suffix.lower()}"
    if not (dest / name).exists():
        shutil.copyfile(src, dest / name)
    th = thumbnail(dest / name, dest / f"{Path(name).stem}.jpg")
    return _save_visual({"file": name, "thumb": th.name if th else "", "user": "", "url": "", "code": "", "at": int(time.time())}, cfg)


def remove_visual(name, cfg=None):
    vs = visuals(cfg)
    v = next((x for x in vs if x.get("file") == name), None)
    if not v:
        return False
    for f in (v.get("file"), v.get("thumb")):
        if f:
            try:
                (visuals_dir(cfg) / f).unlink(missing_ok=True)
            except OSError:
                pass
    p = _visuals_db(cfg)
    p.write_text(json.dumps([x for x in vs if x.get("file") != name], ensure_ascii=False, indent=1), encoding="utf-8")
    return True


def description(title, tags, user="", extra=""):
    """Description à copier : titre, tes #, et « visuel : @compte » à la fin."""
    tags = [t if t.startswith("#") else f"#{t}" for t in (re.sub(r"[^\w#]", "", str(x)) for x in tags or []) if len(t.strip("#"))]
    parts = [p for p in (str(title or "").strip(), str(extra or "").strip(), " ".join(dict.fromkeys(tags))) if p]
    if user:
        parts.append(f"visuel : @{user.lstrip('@')}")
    return "\n\n".join(parts)


def project_sounds(cfg=None):
    """Tous tes projets FL, chacun avec ses sons : tes versions (avec ta voix) de la plus récente
    à la plus ancienne, tes exports, puis l'instru (sans voix) en dernier."""
    import mf_library as L
    cfg = cfg if cfg is not None else C.load_config()
    out = []
    for it in L.scan_projects(cfg)[:600]:
        af = [f for f in L.audio_files(it, 120) if f["kind"] != "fl" and f["ext"] in ("wav", "mp3", "m4a", "flac", "ogg")]
        if not af:
            continue
        vers = sorted((f for f in af if f["kind"] == "version"), key=lambda f: f["ver"], reverse=True)
        exps = sorted((f for f in af if f["kind"] == "export"), key=lambda f: -f["mtime"])
        ins = [f for f in af if f["instru"]]
        files = []
        for f in vers + exps + ins:
            label = f["label"] or (f["name"][:50] if f["kind"] == "export" else "Instru")
            files.append({"path": Path(f["path"]), "label": label, "kind": f["kind"], "ext": f["ext"],
                          "voice": not f["instru"], "latest": bool(f.get("latest")), "date": int(f["mtime"])})
        out.append({"title": it.title[:120], "key": it.key or "", "bpm": it.bpm or 0, "color": it.extra.get("color"),
                    "date": int(it.date or 0), "fl": bool(it.flp), "files": files[:40]})
    return out


VOCAL_RE = re.compile(r"(?:^|[\s_\-.(\[])(voix|vocals?|vox|voc|acap+ella|a\s?cap+ella|lead|chant|rap)(?:$|[\s_\-.)\]\d])", re.I)


def find_vocal_stem(audio):
    """Ta piste voix exportée dans le même projet (« LESGUI voix.wav », « Lead Vocal.wav »…), la plus
    récente, sinon None. Promo l'utilise toute seule : les paroles sont calées sur ta vraie voix."""
    audio = Path(audio)
    seen, found = set(), []
    for d in {audio.parent, audio.parent.parent} if audio.parent.name.lower() in ("exports", "export", "stems", "bounces") else {audio.parent}:
        try:
            for p in d.rglob("*"):
                if len(p.relative_to(d).parts) > 3 or p.suffix.lower() not in AUDIO_EXT or p == audio or p in seen:
                    continue
                seen.add(p)
                if VOCAL_RE.search(p.stem) and not re.search(r"instru|beat|prod|sans voix|no vocal", p.stem, re.I):
                    found.append(p)
        except OSError:
            continue
    return max(found, key=lambda p: p.stat().st_mtime) if found else None


def frame_png(video, dest, w=270, h=480, at=1.0):
    """Image du visuel recadrée en portrait (PNG : lisible par la fenêtre du logiciel)."""
    ffmpeg = C.tool_path("ffmpeg.exe")
    if not ffmpeg:
        return None
    for t in (at, 0):
        r = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{t:.2f}", "-i", str(video),
                            "-frames:v", "1", "-vf", f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}", str(dest)],
                           capture_output=True, timeout=60, creationflags=C.NO_WINDOW, stdin=subprocess.DEVNULL)
        if r.returncode == 0 and Path(dest).exists():
            return Path(dest)
    return None


def new_token():
    return secrets.token_hex(12)


# ---------------------------------------------------------------------------
# Instagram : fenêtre normale où TU navigues (connecté ou non) ; Melofinds lit seulement
# l'adresse de la vidéo ouverte pour proposer « Utiliser cette vidéo ». Rien n'est aspiré.

def ig_profile_dir():
    return C.P.base / "instagram-profile"


def ig_cookies_file():
    return C.P.base / "instagram-cookies.txt"


IG_DOMAINS = (".instagram.com", "instagram.com")


class IGBrowser:
    def __init__(self, on_url=None):
        self.on_url = on_url or (lambda *_: None)
        self.proc = self.port = self.bpath = None
        self.last = None

    def running(self):
        if not (self.proc and self.port):
            return False
        if self.proc.poll() is None:
            return True
        try:  # le processus lancé a pu passer la main à un autre Edge : la fenêtre répond-elle ?
            import mf_tunebat as T
            T.local_get(f"http://127.0.0.1:{self.port}/json/version", 2)
            return True
        except OSError:
            return False

    def open(self, user=""):
        import threading
        import mf_tunebat as T
        user = user if USER_RE.match(str(user or "")) else ""
        url = f"https://www.instagram.com/{user}/" if user else "https://www.instagram.com/"
        if self.running():
            try:
                page = T._page(self.port, 5)
                c = T.CDP(page["webSocketDebuggerUrl"])
                try:
                    c.call("Page.navigate", {"url": url})
                finally:
                    c.close()
                return url
            except Exception:
                pass
        browser = T.find_browser()
        if not browser:
            raise PromoError("Edge ou Chrome introuvable sur ce PC")
        prof = ig_profile_dir()
        prof.mkdir(parents=True, exist_ok=True)
        T.kill_profile(prof)
        pf = prof / "DevToolsActivePort"
        try:
            pf.unlink(missing_ok=True)
        except OSError:
            pass
        self.proc = subprocess.Popen([browser, f"--user-data-dir={prof}", "--remote-debugging-port=0", "--no-first-run", *T.NO_BACKGROUND,
                                      "--no-default-browser-check", f"--app={url}", "--window-size=520,900"],
                                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            self.port, self.bpath = T._wait_port(pf, self.proc, 30)
        except T.TunebatError as e:
            raise PromoError(str(e))
        threading.Thread(target=self._watch, daemon=True).start()
        return url

    def _watch(self):
        import mf_tunebat as T
        while self.running():
            for t in T._targets(self.port):
                u = str(t.get("url") or "")
                if t.get("type") == "page" and ig_shortcode(u) and u != self.last:
                    self.last = u
                    self.on_url(u)
            time.sleep(1.0)
        self.on_url(None)

    def cookies(self):
        """Cookies Instagram de la fenêtre (si tu t'y es connecté) pour yt-dlp, sinon None."""
        import mf_tunebat as T
        import mf_ytlogin as Y
        check = lambda text: "\tsessionid\t" in text
        try:
            if self.running():
                b = T.CDP(f"ws://127.0.0.1:{self.port}{self.bpath}")
                try:
                    cookies = (b.call("Storage.getCookies") or {}).get("cookies") or []
                finally:
                    b.close()
                text, n = Y._netscape(cookies, IG_DOMAINS)
                if n:
                    ig_cookies_file().write_text(text, encoding="utf-8")
                    return ig_cookies_file() if check(text) else None
                return None
            if ig_profile_dir().exists():
                return ig_cookies_file() if Y.export_cookies(prof=ig_profile_dir(), out=ig_cookies_file(), domains=IG_DOMAINS,
                                                             check=check) else None
        except Exception as e:
            C.log(f"Cookies Instagram : {e}")
        return None

    def close(self):
        if self.proc and self.proc.poll() is None:
            try:
                self.proc.terminate()
            except OSError:
                pass


# ---------------------------------------------------------------------------
# Service appelé par le site (page Promo dans Melofinds PC). Les fichiers ne sont jamais
# désignés par un chemin venu du site : seulement par un jeton donné par le PC.

def _gen_arg(g):
    """Fond généré demandé par le site : {style, palette} validés, sinon None."""
    import mf_gen as G
    if not isinstance(g, dict):
        return None
    st, pal = str(g.get("style") or ""), str(g.get("palette") or "")
    return {"style": st, "palette": pal} if st in G.STYLES and pal in G.PALETTES else None


_YT_AUDIO = {}  # vid → (lien, moment)
LISTEN_KEEP = 10  # sons écoutés gardés en cache


def yt_audio_file(vid):
    """Le son entier de la prod dans le cache du logiciel (yt-dlp télécharge par morceaux, comme
    YouTube l'accepte) : le lecteur le lit depuis le PC, sans coupure au milieu."""
    vid = str(vid or "")
    if not C.VIDEO_ID.match(vid):
        raise PromoError("vidéo invalide")
    d = C.P.base / "ecoute"
    d.mkdir(parents=True, exist_ok=True)
    got = [f for f in d.glob(vid + ".*") if f.suffix.lower() in (".m4a", ".webm", ".mp3", ".opus") and f.stat().st_size > 0]
    if got:
        os.utime(got[0])
        return got[0]
    ytdlp = C.tool_path("yt-dlp.exe")
    if not ytdlp:
        raise PromoError("yt-dlp manquant")
    import mf_ytlogin as Y
    r = C.run_tool([ytdlp, "-f", "bestaudio[ext=m4a]/bestaudio", "--no-playlist", "--no-warnings", "--max-filesize", "40M",
                    "-o", str(d / f"{vid}.%(ext)s"), *C._yt_extra(Y), f"https://www.youtube.com/watch?v={vid}"], 180)
    got = [f for f in d.glob(vid + ".*") if f.suffix.lower() in (".m4a", ".webm", ".mp3", ".opus") and f.stat().st_size > 0]
    if r.returncode != 0 or not got:
        raise PromoError("son introuvable")
    files = sorted((f for f in d.iterdir() if f.is_file()), key=lambda f: -f.stat().st_mtime)
    for f in files[LISTEN_KEEP:]:
        try:
            f.unlink()
        except OSError:
            pass
    return got[0]


def yt_audio_url(vid):
    """Écoute SANS PUB dans le logiciel : le lien du son de la prod, donné par yt-dlp (mêmes
    réglages que les téléchargements). Gardé 1 h (les liens de YouTube durent ~6 h)."""
    vid = str(vid or "")
    if not C.VIDEO_ID.match(vid):
        raise PromoError("vidéo invalide")
    hit = _YT_AUDIO.get(vid)
    if hit and time.time() - hit[1] < 3600:
        return hit[0]
    ytdlp = C.tool_path("yt-dlp.exe")
    if not ytdlp:
        raise PromoError("yt-dlp manquant")
    import mf_ytlogin as Y
    r = C.run_tool([ytdlp, "-g", "-f", "bestaudio[ext=m4a]/bestaudio", "--no-playlist", "--no-warnings", *C._yt_extra(Y),
                    f"https://www.youtube.com/watch?v={vid}"], 45)
    url = next((ln.strip() for ln in C.decode(r.stdout or b"").splitlines() if ln.strip().startswith("https://")), "")
    if r.returncode != 0 or not url:
        raise PromoError("son introuvable")
    if len(_YT_AUDIO) > 200:
        _YT_AUDIO.clear()
    _YT_AUDIO[vid] = (url, time.time())
    return url


KEEP_PART = 4 * 1024 * 1024
KEEP_MAX_PARTS = 150  # 450 Mo au plus


class Service:
    def __init__(self, ask_file=None, emit=None, reveal=None):
        self.ask_file = ask_file or (lambda kind: None)
        self.emit = emit or (lambda ev: None)
        self.reveal = reveal or _reveal
        self.files = {}  # jeton → chemin
        self.ig = IGBrowser(lambda u: self.emit({"type": "ig-url", "url": u}))
        self.want_view = None  # page du site à ouvrir (bouton « Promo » du logiciel)
        # Studio 3D ouvert depuis la Promo du logiciel : ton projet en cours (son, extrait), et ce
        # que fait le logiciel quand le monde filmé arrive (on_w3d) ou quand tu fermes (on_w3d_back)
        self.w3d_ctx = None
        self.on_w3d = None
        self.on_w3d_back = None
        # Le logiciel en 3D (mf_app) : ses actions {nom: fonction}, et ce qu'il fait quand un réglage change
        self.on_app = {}
        self.on_app_set = None

    def token_for(self, path):
        path = Path(path)
        for k, v in self.files.items():
            if v == path:
                return k
        k = new_token()
        self.files[k] = path
        return k

    def path_of(self, token, kinds=None):
        p = self.files.get(str(token or ""))
        if not p or not p.exists():
            raise PromoError("fichier introuvable (recharge la page Promo)")
        if kinds and p.suffix.lower() not in kinds:
            raise PromoError("type de fichier refusé")
        return p

    def media(self, p):
        return {"token": self.token_for(p), "name": Path(p).name}

    def _visual(self, v, cfg=None):
        d = visuals_dir(cfg)
        out = {**self.media(d / v["file"]), "user": v.get("user") or "", "url": v.get("url") or "", "file": v["file"]}
        if v.get("thumb") and (d / v["thumb"]).exists():
            out["thumb"] = self.token_for(d / v["thumb"])
        return out

    def call(self, cmd, args, progress):
        """Commande du site → résultat (dict / liste). Lève PromoError avec un message clair."""
        args = args if isinstance(args, dict) else {}
        cfg = C.load_config()
        if cmd == "lib" or cmd.startswith(("lib.", "app.")):  # le logiciel en 3D : projets du disque, réglages
            import mf_app
            return mf_app.call(self, cmd, args, cfg)
        if cmd == "hello":
            view, self.want_view = self.want_view, None
            return {"version": C.VERSION, "view": view, "ready": ready(), "accounts": ACCOUNTS, "styles": {k: v["label"] for k, v in STYLES.items()},
                    "fx": dict(_fx_names()), "warps": dict(_warp_names()), "kin": True,
                    "folder": str(promo_dir(cfg))}
        if cmd == "projects":
            return self.projects(cfg)
        if cmd == "status":  # « Que fait le PC ? » : ce que fait le programme en ligne, et la fin du journal
            import mf_install as I
            try:
                prog = json.loads(C.P.progress.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                prog = None
            try:
                inbox = sum(1 for _ in C.P.inbox.glob("*.json"))
            except OSError:
                inbox = 0
            try:
                lines = C.P.log.read_text(encoding="utf-8", errors="replace").splitlines()[-40:]
            except OSError:
                lines = []
            return {"running": bool(I.worker_running()), "progress": prog, "inbox": inbox, "version": C.VERSION,
                    "log": [x[:300] for x in lines if "[recherche]" not in x][-25:]}
        if cmd == "unblock":  # « Débloquer » : le programme en ligne arrête l'outil coincé et passe à la suite
            (C.P.base / "debloquer").write_text(str(time.time()), encoding="utf-8")
            return True
        if cmd == "pairwin":  # la page du logiciel n'est plus reliée (appareil retiré) : on la relie de nouveau
            import mf_webwin as WW
            code, key = WW.window_device(cfg)
            C.save_config(cfg)
            return {"code": code, "key": key}
        if cmd == "send":  # prod / commande du site : directement au programme en ligne, sans internet
            code = str(args.get("code") or "")
            if not any(d.get("code") == code for d in cfg.get("devices", [])):
                raise PromoError("appareil inconnu de ce PC")
            C.inbox_put(code, str(args.get("body") or ""))
            import mf_install as I
            on = bool(I.worker_running())
            if not on:  # programme en ligne arrêté : la prod envoyée depuis le logiciel le démarre
                threading.Thread(target=I.go_online, daemon=True).start()
            return {"online": on, "starting": not on}
        if cmd == "pick":
            kind = "video" if args.get("kind") == "video" else "audio"
            p = self.ask_file(kind)
            if not p:
                return None
            p = Path(p)
            if kind == "video":
                return self._visual(add_own_video(p, cfg), cfg)
            if p.suffix.lower() not in AUDIO_EXT:
                raise PromoError("son .wav, .mp3, .m4a ou .flac attendu")
            return {**self.media(p), "title": p.stem, "dur": audio_duration(p)}
        if cmd == "info":  # durée d'un son ou d'un visuel
            p = self.path_of(args.get("token"), AUDIO_EXT | VIDEO_EXT)
            return {"dur": audio_duration(p), "title": p.stem}
        if cmd == "prepare":
            ensure_whisper(progress)
            ensure_fonts(progress)
            return ready()
        if cmd == "transcribe":
            audio = self.path_of(args.get("audio"), AUDIO_EXT)
            vocals = self.path_of(args["vocals"], AUDIO_EXT) if args.get("vocals") else None
            return transcribe(audio, float(args.get("start") or 0), float(args.get("dur") or 0) or None, vocals, progress,
                              quality=args.get("quality"), title=str(args.get("title") or "")[:80], text=str(args.get("text") or "")[:20000],
                              mode=str(args.get("mode") or "court") if str(args.get("mode") or "") in MODES else "court")
        if cmd == "render":
            audio = self.path_of(args.get("audio"), AUDIO_EXT)
            bg = None if _gen_arg(args.get("gen")) else self.path_of(args.get("bg"), VIDEO_EXT)
            out = render(bg, audio, float(args.get("start") or 0), float(args.get("dur") or 15), args.get("lines") or [],
                         out_name(args.get("title") or audio.stem, cfg), str(args.get("style") or "impact"),
                         str(args.get("pos") or "centre"), float(args.get("scale") or 1), progress,
                         visual={k: args["visual"].get(k) for k in ("start", "len", "speed")} if isinstance(args.get("visual"), dict) else None,
                         gen=_gen_arg(args.get("gen")), fx=str(args.get("fx") or "pop"), kin=clean_kin(args.get("kin")),
                         warp=str(args.get("warp") or "aucune"))
            return {**self.media(out), "path": str(out)}
        if cmd == "keep.part":  # vidéo faite dans la page du logiciel (monde 3D) : un morceau
            return self.keep_part(args)
        if cmd == "keep.done":  # … tous les morceaux reçus : rangée dans Promo/Vidéos
            if args.get("as") == "visual":  # monde 3D filmé pour la Promo du logiciel : devient un visuel
                v = self.keep_done(args, cfg, as_visual=True)
                if self.on_w3d:
                    self.on_w3d(v)
                return self._visual(v, cfg)
            out = self.keep_done(args, cfg)
            return {**self.media(out), "path": str(out)}
        if cmd == "ytaudio":  # écoute sans pub dans le logiciel
            return {"url": yt_audio_url(args.get("id"))}
        if cmd == "ytaudio.file":  # le son entier, en cache sur le PC : lu sans coupure
            return {"token": self.token_for(yt_audio_file(args.get("id")))}
        if cmd == "w3d.ctx":  # le studio 3D demande ton projet en cours
            c = self.w3d_ctx or {}
            out = {"start": float(c.get("start") or 0), "dur": float(c.get("dur") or 20)}
            a = Path(c["audio"]) if c.get("audio") else None
            if a and a.is_file() and a.suffix.lower() in AUDIO_EXT:
                out["audio"] = {**self.media(a), "title": str(c.get("title") or a.stem)[:120], "dur": float(c.get("dur_total") or 0) or None}
            return out
        if cmd == "w3d.back":  # studio 3D fermé : retour à la Promo du logiciel
            if self.on_w3d_back:
                self.on_w3d_back()
            return True
        if cmd == "visuals":
            return [self._visual(v, cfg) for v in visuals(cfg)]
        if cmd == "ig.open":
            return {"url": self.ig.open(str(args.get("user") or ""))}
        if cmd == "ig.use":
            v = ig_download(str(args.get("url") or ""), progress, self.ig.cookies(), cfg)
            return self._visual(v, cfg)
        if cmd == "visual.remove":
            return remove_visual(str(args.get("file") or ""), cfg)
        if cmd == "reveal":
            p = self.path_of(args.get("token"))
            self.reveal(p)
            return True
        if cmd == "folder":
            d = promo_dir(cfg)
            d.mkdir(parents=True, exist_ok=True)
            self.reveal(d)
            return True
        raise PromoError("commande inconnue")

    # --- vidéo faite dans la page (le monde 3D se filme dans le navigateur), gardée sur ce PC
    def _keep_dir(self, uid):
        if not re.fullmatch(r"[0-9a-f]{16}", str(uid or "")):
            raise PromoError("envoi refusé")
        d = Path(tempfile.gettempdir()) / "melofinds-keep" / uid
        d.mkdir(parents=True, exist_ok=True)
        return d

    def keep_part(self, args):
        try:
            i, of = int(args.get("i")), int(args.get("of"))
        except (TypeError, ValueError):
            raise PromoError("envoi refusé") from None
        if not (0 < of <= KEEP_MAX_PARTS and 0 <= i < of):
            raise PromoError("vidéo trop longue")
        try:
            data = base64.b64decode(str(args.get("b64") or ""), validate=True)
        except (ValueError, binascii.Error):
            raise PromoError("envoi abîmé") from None
        if not data or len(data) > KEEP_PART:
            raise PromoError("envoi refusé")
        (self._keep_dir(args.get("uid")) / f"{i:04d}.part").write_bytes(data)
        return True

    def keep_done(self, args, cfg=None, as_visual=False):
        d = self._keep_dir(args.get("uid"))
        try:
            of = int(args.get("of"))
            parts = [d / f"{i:04d}.part" for i in range(of)]
            if not (0 < of <= KEEP_MAX_PARTS) or not all(p.exists() for p in parts):
                raise PromoError("vidéo incomplète : réessaie")
            head = b""
            for p in parts:  # les premiers octets (même si le premier morceau est tout petit)
                head += p.read_bytes()[:12]
                if len(head) >= 12:
                    break
            ext = ".mp4" if head[4:8] == b"ftyp" else ".webm" if head[:4] == b"\x1a\x45\xdf\xa3" else None
            if not ext:  # seulement une vraie vidéo MP4 / WebM
                raise PromoError("ce n'est pas une vidéo")
            if as_visual:  # rangée avec tes visuels (Promo/Visuels), comme une vidéo à toi
                src = d / f"{safe_name(str(args.get('title') or 'Monde 3D'), 60)}{ext}"
                with open(src, "wb") as f:
                    for p in parts:
                        f.write(p.read_bytes())
                return add_own_video(src, cfg)
            out = out_name(str(args.get("title") or "promo")[:120], cfg).with_suffix(ext)
            out.parent.mkdir(parents=True, exist_ok=True)
            with open(out, "wb") as f:
                for p in parts:
                    f.write(p.read_bytes())
            return out
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def projects(self, cfg):
        out = project_sounds(cfg)
        for p in out:
            p["files"] = [{**{k: v for k, v in f.items() if k != "path"}, **self.media(f["path"])} for f in p["files"]]
        return out

    def close(self):
        self.ig.close()


def _reveal(p):
    p = Path(p)
    if C.WINDOWS:
        if p.is_file():
            subprocess.Popen(["explorer", "/select,", str(p)])
        else:
            os.startfile(str(p))  # noqa (Windows)
    else:
        subprocess.Popen(["xdg-open", str(p if p.is_dir() else p.parent)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
