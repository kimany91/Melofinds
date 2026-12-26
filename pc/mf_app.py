"""Melofinds PC en 3D : ce que le logiciel répond à la machine (artifact/pcapp.js).

Tes projets et tes sons sont lus sur le disque (rien ne passe par internet) ; FLmake, Appareils et
Réglages se lisent et se changent depuis la page. Seuls les réglages et les actions listés ici existent :
la page n'envoie jamais de chemin de fichier."""
import json
import os
import re
import subprocess
import time
from pathlib import Path

import mf_core as C
import mf_flmake as FM
import mf_library as L
from mf_core import P

# réglages que la page peut changer (tous : oui / non)
SWITCHES = ("remote", "tunebat_analyzer", "analyse_locale")
FL_SWITCHES = ("fl.on", "fl.open")
_tpl = {"k": None, "v": None}


def error_help(detail):
    """Ce qu'une erreur de téléchargement veut dire, et quoi faire."""
    d = str(detail or "")
    low = d.lower()
    if "sign in to confirm" in low or "not a bot" in low or "pas un robot" in low:
        return ("YouTube bloque les téléchargements depuis ce PC et demande de se connecter. Réglages → « Compte YouTube » → "
                "Connecter YouTube (une fois), puis renvoie la prod depuis l'appli.")
    if "vérification" in low and "tunebat" in low:
        return "Réglages → « Vérifier Tunebat » : coche « je ne suis pas un robot » dans la fenêtre, ferme-la, puis réessaie."
    if re.search(r"winerror (3|206)\b", low) or "nom de fichier ou l'extension est trop long" in low:
        return "Chemin trop long pour Windows : la version 1.20.7 raccourcit le nom tout seul. Renvoie la prod."
    if "winerror 32" in low or "utilisé par un autre processus" in low or "used by another process" in low:
        return "Un fichier était bloqué (antivirus ou autre programme) : la version 1.20.7 n'en fait plus une erreur. Renvoie la prod."
    if "winerror 5" in low or "accès refusé" in low or "access is denied" in low:
        return "Windows refuse d'écrire dans le dossier des projets : choisis-en un autre dans Réglages."
    if "private video" in low or "video unavailable" in low or "vidéo indisponible" in low:
        return "La vidéo est privée ou supprimée."
    return "Le détail complet est aussi dans le journal (Réglages → Journal)."


def read_progress():
    """Téléchargement en cours (écrit par le programme en ligne), ou None."""
    try:
        p = json.loads(P.progress.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(p, dict) or time.time() - float(p.get("at") or 0) > 120:
        return None
    return p


STAGES = {"info": "Recherche de la vidéo…", "download": "Téléchargement", "convert": "Conversion en WAV…",
          "tunebat": "Clé / BPM manquants : recherche sur Tunebat…", "tba": "Clé / BPM : Tunebat Analyzer écoute la prod (fenêtre Tunebat)…", "flp": "Création du projet FL…",
          "login": "YouTube bloque : connecte-toi dans la fenêtre YouTube ouverte, puis ferme-la…"}


def _open(p, show=False):
    """Ouvre un dossier ou un son avec Windows (show : le montre dans l'Explorateur)."""
    if not C.WINDOWS:
        subprocess.Popen(["xdg-open", str(p.parent if show else p)])
    elif show:
        subprocess.Popen(["explorer", "/select,", str(p)])
    else:
        os.startfile(str(p))  # noqa: S606 (dossier ou son trouvé dans le dossier des projets)


def _template(path):
    """État du modèle FL, relu seulement quand le fichier change."""
    if not path:
        return {"ok": False, "msg": "Choisis ton projet modèle pour activer FLmake."}
    try:
        k = (path, Path(path).stat().st_mtime)
    except OSError:
        k = (path, 0)
    if _tpl["k"] != k:
        _tpl["k"], _tpl["v"] = k, FM.inspect_template(path)
    return _tpl["v"]


def _script():
    if not FM.script_installed():
        return {"ok": False, "msg": "Script pas installé"}
    r = FM.last_result()
    if not r:
        return {"ok": False, "msg": "Installé, jamais lancé dans FL : active-le une fois"}
    return {"ok": bool(r[1]), "msg": str(r[2])[:200]}


def download():
    """Ce qui arrive en ce moment, comme la page « File d'attente » du logiciel."""
    p = read_progress()
    if not p:
        return {"inbox": True} if C.inbox_waiting() else None
    stage, pct = p.get("stage"), p.get("pct")
    pct = round(float(pct)) if stage == "download" and isinstance(pct, (int, float)) else None
    return {"t": str(p.get("t") or "Prod")[:200], "stage": "Téléchargement de l'audio…" if stage == "download" else STAGES.get(stage, "…"),
            "pct": pct, "queue": int(p.get("queue") or 0), "wait": [str(x)[:200] for x in (p.get("pending") or []) if isinstance(x, str)][:40]}


def state(cfg=None):
    import mf_install as I
    import mf_ytlogin as Y
    cfg = cfg if cfg is not None else C.load_config()
    fm, st = FM.settings(cfg), C.load_state()
    tpl, scr = _template(fm["template"]), _script()
    devs = [{"id": d["id"], "name": d.get("name") or "", "ua": st["devices"].get(d.get("code"), {}).get("ua") or "",
             "seen": st["devices"].get(d.get("code"), {}).get("last_seen") or 0, "added": d.get("added") or 0} for d in cfg.get("devices", [])]
    hist = [{"ok": bool(x.get("ok")), "t": Path(str(x.get("detail") or "")).stem if x.get("ok") else str(x.get("t") or ""),
             "err": "" if x.get("ok") else str(x.get("detail") or "")[:1500],
             "help": "" if x.get("ok") else error_help(x.get("detail")), "at": x.get("at") or 0,
             "fl": bool(x.get("flp") and not str(x.get("flp")).startswith("FLmake"))} for x in st["history"][:20]]
    return {"version": C.VERSION, "online": bool(I.worker_running()), "wants": bool(I.wants_online(cfg)), "devices": devs, "hist": hist,
            "fl": {"on": bool(fm["on"]), "open": bool(fm.get("open", True)), "template": fm["template"], "tpl_ok": bool(tpl["ok"]), "tpl_msg": tpl["msg"],
                   "dossier": fm["dossier"], "exe": str(FM.fl_exe(fm) or ""), "script_ok": scr["ok"], "script_msg": scr["msg"]},
            "set": {**{k: cfg.get(k, True) is not False for k in SWITCHES}, "mode3d": bool(cfg.get("mode3d"))},
            "dl": download(), "youtube": bool(Y.connected()), "base": str(C.P.base)}


def set_switch(k, v):
    """Change un réglage. Renvoie False s'il n'existe pas."""
    v, cfg = bool(v), C.load_config()
    if k in SWITCHES:
        cfg[k] = v
    elif k in FL_SWITCHES:
        fm = FM.settings(cfg)
        fm[k[3:]] = v
        cfg["flmake"] = fm
    elif k == "mode3d":  # changé dans la page : c'est elle qui a raison
        cfg["mode3d"] = v
        cfg.pop("mode3d_wait", None)
    else:
        return False
    C.save_config(cfg)
    return True


def device(what, args):
    """Renomme ou retire un appareil."""
    cfg = C.load_config()
    d = next((x for x in cfg.get("devices", []) if x["id"] == str(args.get("id") or "")), None)
    if not d:
        raise L.LibError("appareil introuvable")
    if what == "dev.remove":
        cfg["devices"] = [x for x in cfg["devices"] if x is not d]
        msg = f"« {d.get('name') or 'Appareil'} » retiré"
    else:
        name = str(args.get("name") or "").strip()[:40]
        if not name:
            raise L.LibError("choisis un nom")
        d["name"] = name
        msg = "Appareil renommé"
    C.save_config(cfg)
    return msg


def _project(args, cfg):
    it = L.find_project(str(args.get("p") or "")[:260], cfg)
    if not it:
        raise L.LibError("projet introuvable")
    return it


def _tags(args):
    """Clé et BPM venus de la page : seulement des valeurs possibles."""
    key, bpm = str(args.get("key") or ""), args.get("bpm")
    key = key if L.KEY_RE.match(key) else None
    bpm = int(bpm) if isinstance(bpm, (int, float)) and not isinstance(bpm, bool) and 50 <= bpm <= 220 else None
    return key, bpm


def key_bpm(cmd, args, cfg):
    """Clé / BPM d'un projet : lire, faire écouter l'instru par Tunebat, voir le nom, appliquer partout."""
    import mf_tunebat as T
    it, wav = _project(args, cfg), None
    if cmd in ("get", "auto", "web"):
        wav = L.instru_of(it)
    if cmd == "get":
        return {"key": it.key or "", "bpm": it.bpm or 0, "found": bool(it.extra.get("tb")), "wav": wav.name if wav else ""}
    if cmd == "auto":
        if not wav:
            raise L.LibError("pas de .wav d'instru dans ce projet")
        r = T.analyze(wav, tag=it.title[:40], allow_verify=True)
        return {"key": str(r.get("key") or ""), "bpm": r.get("bpm") or 0}
    if cmd == "web":  # Tunebat dans ton navigateur, et le fichier montré à côté
        import mf_embed as E
        (E.OPEN_URL or E._open_default)(T.ANALYZER)
        if wav:
            _open(wav, show=True)
        return {"wav": wav.name if wav else ""}
    (key, bpm), found = _tags(args), bool(args.get("found"))
    if cmd == "name":
        if not key and not bpm:
            return {"name": ""}
        return {"name": C.build_name(it.title, key, bpm, None, tb_key=found, tb_bpm=found) + (f" [{it.lic}]" if it.lic else "")}
    if cmd == "set":
        if not key and not bpm:
            raise L.LibError("choisis une clé ou écris un BPM")
        r = L.apply_key_bpm(it, key, bpm, found=found, open_fl=bool(args.get("fl")))
        return {"msg": "Clé / BPM appliqués : " + r["name"] + (f" · {r['fl']}" if r.get("fl") else "")}
    raise L.LibError("commande inconnue")


def library(cmd, args, cfg):
    """Tout ce que fait la page « Mes projets FL » du logiciel."""
    if cmd == "order":  # glisser-déposer
        ids = args.get("ids")
        if not isinstance(ids, list) or not 0 < len(ids) <= 3000 or not all(isinstance(x, str) and len(x) <= 260 for x in ids) or len(set(ids)) != len(ids):
            raise L.LibError("ordre illisible")
        L.reorder(ids, cfg)
        return {}
    if cmd == "sound":  # le son dans son logiciel habituel
        _, f = L.find_audio(str(args.get("f") or "")[:16], cfg)
        if not f:
            raise L.LibError("son introuvable (déplacé ou renommé ?)")
        _open(Path(f["path"]))
        return {}
    it = _project(args, cfg)
    if cmd == "ren":
        return {"new": L.rename(it, str(args.get("t") or "")[:110], cfg)}
    if cmd == "plan":  # ce que le renommage va faire
        r = L.rename_plan(it, str(args.get("t") or "")[:110])
        return {"new": r["new"], "files": len(r["files"]), "folder": bool(r["folder"])}
    if cmd == "dir":
        _open(it.folder or (it.flp or it.wav).parent)
        return {}
    if cmd == "style":
        c, i = args.get("c"), args.get("i")
        if not ((c is None and i is None) or (c in L.PALETTE and i in L.ICONS)):
            raise L.LibError("couleur ou icône inconnue")
        L.set_style(it, c, i, cfg)
        return {}
    if cmd == "fav":
        if bool(args.get("on")) != bool(it.fav):
            L.toggle_fav(it, cfg)
        return {}
    raise L.LibError("commande inconnue")


def call(service, cmd, args, cfg):
    if cmd == "lib":
        return L.library_index(cfg, 1000)
    if cmd == "lib.audio":
        _, f = L.find_audio(str(args.get("f") or "")[:16], cfg)
        if not f:
            raise L.LibError("son introuvable (déplacé ou renommé ?)")
        return {"token": service.token_for(f["path"]), "name": f["name"]}
    if cmd == "lib.open":
        return {"msg": str(L.open_item(_project(args, cfg), cfg) or "")[:200]}
    if cmd == "lib.cmd":
        return library(str(args.get("cmd") or ""), args, cfg)
    if cmd == "lib.kb":
        return key_bpm(str(args.get("do") or ""), args, cfg)
    if cmd == "app.get":
        return state(cfg)
    if cmd == "app.set":
        k, v = str(args.get("k") or ""), bool(args.get("v"))
        if not set_switch(k, v):
            raise L.LibError("réglage inconnu")
        if service.on_app_set:
            service.on_app_set(k, v)
        return state()
    if cmd == "app.do":
        what = str(args.get("do") or "")
        if what in ("dev.rename", "dev.remove"):
            msg = device(what, args)
        elif service.on_app and what in service.on_app:
            msg = service.on_app[what]()
        else:
            raise L.LibError("action inconnue")
        return {"msg": msg if isinstance(msg, str) else "", "state": state()}
    raise L.LibError("commande inconnue")
