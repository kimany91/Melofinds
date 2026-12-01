"""Promo depuis le site ou l'appli (téléphone, autre navigateur) : le PC fait le travail lourd.

Le téléphone envoie des commandes signées « promo » (comme les prods) ; le programme en ligne les
exécute avec le même moteur que la page Promo du logiciel (mf_promo.Service) et répond :
- en direct sur le Wi-Fi quand le téléphone y est (mf_lan : aucune limite) ;
- sinon par ntfy.sh (réponses en pièce jointe, fichiers en morceaux de 1,9 Mo, avec des limites).

Les fichiers du téléphone (ton son, ta vidéo) arrivent en morceaux signés : chaque morceau porte
l'empreinte SHA-256 de son contenu, signée avec la clé de l'appareil ; rien d'autre n'est accepté.
Seuls les sons (.wav .mp3 .m4a .flac .ogg .aac) et vidéos (.mp4 .mov .webm .mkv) sont gardés,
dans le dossier du programme (Promo/Envois), et vérifiés par ffprobe.
"""

import base64
import hashlib
import hmac
import json
import queue
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

import mf_core as C
import mf_promo as PM

# commandes possibles depuis le téléphone (pas d'ouverture de fenêtre ou de dossier sur le PC)
ALLOWED = {"hello", "projects", "info", "prepare", "transcribe", "render", "visuals", "ig.use", "visual.remove",
           "media", "preview", "vclip", "upload"}
NTFY_CHUNK = C.ATTACH_MAX
LAN_CHUNK = 6_000_000
NTFY_MEDIA_MAX = 8_000_000   # sans Wi-Fi : au plus ~4 morceaux (limites de ntfy.sh)
LAN_MEDIA_MAX = 60_000_000
UP_MAX = 80_000_000
UID_RE = re.compile(r"^[a-f0-9]{16}$")


def up_dir():
    return C.P.base / "promo-envois"


def cache_dir():
    return C.P.base / "promo-cache"


def up_sig(key_hex, uid, i, of, digest):
    return hmac.new(bytes.fromhex(key_hex), f"up:{uid}:{i}:{of}:{digest}".encode(), hashlib.sha256).hexdigest()


def save_part(key_hex, uid, i, of, sig, data):
    """Morceau d'un fichier envoyé par le téléphone : gardé seulement si sa signature est bonne."""
    if not UID_RE.match(str(uid)) or not (0 <= int(i) < int(of) <= 200) or len(data) > LAN_CHUNK + 1024:
        raise ValueError("morceau refusé")
    digest = hashlib.sha256(data).hexdigest()
    if not hmac.compare_digest(up_sig(key_hex, uid, int(i), int(of), digest), str(sig).lower()):
        raise ValueError("signature fausse")
    d = up_dir() / uid
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / f"{int(i):03d}.tmp"
    tmp.write_bytes(data)
    tmp.replace(d / f"{int(i):03d}.part")
    _clean_old()
    return True


def _clean_old(days=2):
    now = time.time()
    for base in (up_dir(), cache_dir()):
        try:
            for p in base.iterdir():
                if now - p.stat().st_mtime > days * 86400:
                    shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)
        except OSError:
            pass


def _probe_kind(path):
    """« audio » / « video » d'après le contenu (ffprobe), sinon None."""
    probe = C.tool_path("ffprobe.exe")
    if not probe:
        return None
    try:
        r = subprocess.run([probe, "-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(path)],
                           capture_output=True, timeout=60, creationflags=C.NO_WINDOW, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        return None
    kinds = set(C.decode(r.stdout).split())
    return "video" if "video" in kinds else "audio" if "audio" in kinds else None


def assemble(uid, of, name, kind, wait=90):
    """Réunit les morceaux (ils peuvent arriver un peu après la commande, par ntfy.sh)."""
    if not UID_RE.match(str(uid)) or not (1 <= int(of) <= 200):
        raise PM.PromoError("envoi refusé")
    d = up_dir() / uid
    end = time.time() + wait
    while True:
        parts = [d / f"{i:03d}.part" for i in range(int(of))]
        if all(p.exists() for p in parts):
            break
        if time.time() > end:
            raise PM.PromoError("ton fichier n'est pas arrivé en entier : renvoie-le")
        time.sleep(1)
    ext = Path(str(name or "")).suffix.lower()
    allowed = PM.VIDEO_EXT if kind == "video" else PM.AUDIO_EXT
    if ext not in allowed:
        raise PM.PromoError("vidéo .mp4, .mov, .webm ou .mkv attendue" if kind == "video" else "son .wav, .mp3, .m4a, .flac, .ogg ou .aac attendu")
    stem = PM.safe_name(Path(str(name)).stem)[:80] or "envoi"
    out = up_dir() / f"{stem}-{uid[:6]}{ext}"
    total = 0
    with open(out, "wb") as f:
        for p in parts:
            b = p.read_bytes()
            total += len(b)
            if total > UP_MAX:
                f.close()
                out.unlink(missing_ok=True)
                raise PM.PromoError("fichier trop gros")
            f.write(b)
    shutil.rmtree(d, ignore_errors=True)
    got = _probe_kind(out)  # un son avec sa pochette compte comme « video » : accepté comme son
    if (kind == "video" and got != "video") or (kind != "video" and got is None):
        out.unlink(missing_ok=True)
        raise PM.PromoError("ce fichier n'est pas un son lisible" if kind == "audio" else "cette vidéo n'est pas lisible")
    return out


class PromoRemote:
    """Commandes Promo du téléphone, une à la fois (le PC ne fait qu'une transcription à la fois)."""

    def __init__(self):
        self.svc = None
        self.jobs = queue.Queue()
        self.thread = None

    def service(self):
        if self.svc is None:
            self.svc = PM.Service()
        return self.svc

    def request(self, code, msg):
        rid = str(msg.get("id") or "")
        if not re.fullmatch(r"[a-f0-9]{8,16}", rid):
            return
        self.jobs.put((code, rid, str(msg.get("c") or ""), msg.get("a") if isinstance(msg.get("a"), dict) else {}))
        if not (self.thread and self.thread.is_alive()):
            self.thread = threading.Thread(target=self._run, daemon=True, name="melofinds-promo")
            self.thread.start()

    def _run(self):
        while True:
            try:
                code, rid, cmd, args = self.jobs.get(timeout=300)
            except queue.Empty:
                return
            try:
                self.handle(code, rid, cmd, args)
            except PM.PromoError as e:
                C.reply(code, {"pr": rid, "err": str(e)[:300]})
            except Exception as e:  # jamais de plantage du programme en ligne
                C.log(f"Promo (téléphone) : {e}")
                C.reply(code, {"pr": rid, "err": f"erreur sur le PC : {e}"[:300]})

    # ------------------------------------------------------------------
    def handle(self, code, rid, cmd, args):
        if cmd not in ALLOWED:
            raise PM.PromoError("commande pas possible depuis le téléphone")
        svc = self.service()
        last = [0.0]

        def progress(text="", pct=None):
            # avancement : seulement en direct (Wi-Fi), par ntfy.sh ça coûterait des envois
            if C.lan_active(code) and time.time() - last[0] > 1.2:
                last[0] = time.time()
                C.reply(code, {"pr": rid, "p": [str(text or "")[:120], None if pct is None else int(pct)]})
        if cmd == "media":
            self.send_media(code, rid, svc.path_of(args.get("token")), str(args.get("kind") or ""))
            return
        if cmd == "preview":  # ton son en léger (pour l'écouter sur le téléphone)
            src = svc.path_of(args.get("token"), PM.AUDIO_EXT)
            out = self._cached(src, "ecoute", ".m4a", lambda dst: C.make_preview(src, dst))
            self.send_media(code, rid, out, "audio")
            return
        if cmd == "vclip":  # la partie choisie du visuel, en petit, pour l'aperçu du téléphone
            src = svc.path_of(args.get("token"), PM.VIDEO_EXT)
            vis = args.get("vis") if isinstance(args.get("vis"), dict) else {}
            key = f"{vis.get('start') or 0}-{vis.get('len') or 'fin'}-{vis.get('speed') or 1}"
            out = self._cached(src, f"apercu-{key}", ".mp4", lambda dst: PM.clip_visual(
                src, dst, float(vis.get("start") or 0), float(vis["len"]) if vis.get("len") else None, float(vis.get("speed") or 1),
                360, 640, fps=24, crf=30))
            self.send_media(code, rid, out, "video")
            return
        if cmd == "upload":
            p = assemble(str(args.get("uid") or ""), int(args.get("of") or 0), str(args.get("name") or ""),
                         "video" if args.get("kind") == "video" else "audio")
            if args.get("kind") == "video":
                v = PM.add_own_video(p)
                p.unlink(missing_ok=True)
                res = svc._visual(v)
            else:
                res = {**svc.media(p), "title": Path(str(args.get("name") or p.name)).stem[:120], "dur": PM.audio_duration(p)}
            self.answer(code, rid, res)
            return
        res = svc.call(cmd, args, progress)
        if cmd == "visuals":  # vignettes dans la réponse (le téléphone ne lit pas les fichiers du PC)
            res = [{**v, "thumb_data": self._thumb(svc, v)} for v in res[:40]]
        if cmd == "hello":
            res = {**res, "remote": True, "wifi": C.lan_active(code)}
        self.answer(code, rid, res)

    def _thumb(self, svc, v):
        try:
            src = svc.path_of(v["token"])
            out = self._cached(src, "vignette", ".png", lambda dst: _need(PM.frame_png(src, dst, 90, 160)))
            return "data:image/png;base64," + base64.b64encode(out.read_bytes()).decode()
        except Exception:
            return ""

    def _cached(self, src, tag, ext, make):
        src = Path(src)
        st = src.stat()
        h = hashlib.sha1(f"{src}|{st.st_size}|{int(st.st_mtime)}|{tag}".encode()).hexdigest()[:16]
        d = cache_dir()
        d.mkdir(parents=True, exist_ok=True)
        out = d / f"{h}{ext}"
        if not out.exists():
            tmp = d / f"{h}.tmp{ext}"
            make(tmp)
            tmp.replace(out)
        return out

    def answer(self, code, rid, res):
        body = json.dumps({"pr": rid, "ok": 1, "r": res}, ensure_ascii=False, separators=(",", ":"))
        if len(body.encode("utf-8")) <= 3000:
            C.reply(code, json.loads(body))
            return
        data = body.encode("utf-8")
        if len(data) > 1_800_000:
            raise PM.PromoError("réponse trop grosse")
        if not C.publish_attachment(code, data, "promo.json", {"pr": rid, "att": 1}):
            raise PM.PromoError("réponse pas envoyée (ntfy.sh)")

    def send_media(self, code, rid, path, kind=""):
        """Fichier → téléphone en morceaux (Wi-Fi : gros morceaux ; ntfy.sh : 1,9 Mo, 8 Mo au plus).
        Une vidéo trop grosse sans Wi-Fi part en copie plus légère (720x1280)."""
        path = Path(path)
        lan = C.lan_active(code)
        size = path.stat().st_size
        if not lan and size > NTFY_MEDIA_MAX and path.suffix.lower() in PM.VIDEO_EXT:
            path = self._cached(path, "telephone", ".mp4", lambda dst: _phone_copy(path, dst))
            size = path.stat().st_size
        if size > (LAN_MEDIA_MAX if lan else NTFY_MEDIA_MAX):
            raise PM.PromoError("fichier trop gros sans Wi-Fi : mets le téléphone sur le même Wi-Fi que le PC" if not lan else "fichier trop gros")
        data = path.read_bytes()
        parts = C.chunks(data, LAN_CHUNK if lan else NTFY_CHUNK)
        mime = {".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska",
                ".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".flac": "audio/flac", ".ogg": "audio/ogg",
                ".aac": "audio/aac", ".png": "image/png"}.get(path.suffix.lower(), "application/octet-stream")
        for i, part in enumerate(parts):
            if not C.publish_attachment(code, part, f"promo-{rid}-{i}{path.suffix}", {"prf": rid, "i": i, "of": len(parts), "len": len(data), "mime": mime}):
                raise PM.PromoError("envoi du fichier impossible (limite de ntfy.sh ?)")
        C.reply(code, {"pr": rid, "ok": 1, "r": {"of": len(parts), "len": len(data), "mime": mime, "name": path.name}})


def _need(p):
    if not p:
        raise OSError("image impossible")
    return p


def _phone_copy(src, dst):
    ffmpeg = C.tool_path("ffmpeg.exe")
    r = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", str(src), "-vf", "scale=720:1280",
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(dst)],
                       capture_output=True, timeout=600, creationflags=C.NO_WINDOW, stdin=subprocess.DEVNULL)
    if r.returncode != 0:
        raise PM.PromoError("copie pour le téléphone impossible")
    return dst


def part_from_ntfy(code, key_hex, ev, msg):
    """Morceau arrivé par ntfy.sh (pièce jointe d'un envoi signé) : téléchargé, vérifié, gardé."""
    url = str(((ev or {}).get("attachment") or {}).get("url") or "")
    if not url.startswith(f"{C.NTFY}/file/"):
        return False
    data = C.http_get(url, timeout=60)
    if hashlib.sha256(data).hexdigest() != str(msg.get("h") or ""):
        return False
    return save_part(key_hex, str(msg.get("up") or ""), int(msg.get("i") or 0), int(msg.get("of") or 0),
                     up_sig(key_hex, str(msg.get("up")), int(msg.get("i") or 0), int(msg.get("of") or 0), msg.get("h")), data)
