"""Melofinds PC en 3D : ce que le logiciel répond à la machine (artifact/pcapp.js).

Tes projets et tes sons sont lus sur le disque (rien ne passe par internet) ; FLmake, Appareils et
Réglages se lisent et se changent depuis la page. Seuls les réglages et les actions listés ici existent :
la page n'envoie jamais de chemin de fichier."""
from pathlib import Path

import mf_core as C
import mf_flmake as FM
import mf_library as L

# réglages que la page peut changer (tous : oui / non)
SWITCHES = ("remote", "tunebat_analyzer", "analyse_locale")
FL_SWITCHES = ("fl.on", "fl.open")
_tpl = {"k": None, "v": None}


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


def state(cfg=None):
    import mf_install as I
    import mf_ytlogin as Y
    cfg = cfg if cfg is not None else C.load_config()
    fm, st = FM.settings(cfg), C.load_state()
    tpl, scr = _template(fm["template"]), _script()
    devs = [{"id": d["id"], "name": d.get("name") or "", "ua": st["devices"].get(d.get("code"), {}).get("ua") or "",
             "seen": st["devices"].get(d.get("code"), {}).get("last_seen") or 0} for d in cfg.get("devices", [])]
    hist = [{"ok": bool(x.get("ok")), "t": Path(str(x.get("detail") or "")).stem if x.get("ok") else str(x.get("t") or ""),
             "err": "" if x.get("ok") else str(x.get("detail") or "")[:160], "at": x.get("at") or 0,
             "fl": bool(x.get("flp") and not str(x.get("flp")).startswith("FLmake"))} for x in st["history"][:12]]
    return {"version": C.VERSION, "online": bool(I.worker_running()), "wants": bool(I.wants_online(cfg)), "devices": devs, "hist": hist,
            "fl": {"on": bool(fm["on"]), "open": bool(fm.get("open", True)), "template": fm["template"], "tpl_ok": bool(tpl["ok"]), "tpl_msg": tpl["msg"],
                   "dossier": fm["dossier"], "exe": str(FM.fl_exe(fm) or ""), "script_ok": scr["ok"], "script_msg": scr["msg"]},
            "set": {**{k: cfg.get(k, True) is not False for k in SWITCHES}, "mode3d": bool(cfg.get("mode3d"))},
            "youtube": bool(Y.connected()), "base": str(C.P.base)}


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


def library(cmd, args, cfg):
    """Renommer, icône / couleur, favori : comme la page « Mes projets FL » du logiciel."""
    it = L.find_project(str(args.get("p") or "")[:260], cfg)
    if not it:
        raise L.LibError("projet introuvable")
    if cmd == "ren":
        return {"new": L.rename(it, str(args.get("t") or "")[:110], cfg)}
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
        return L.library_index(cfg)
    if cmd == "lib.audio":
        _, f = L.find_audio(str(args.get("f") or "")[:16], cfg)
        if not f:
            raise L.LibError("son introuvable (déplacé ou renommé ?)")
        return {"token": service.token_for(f["path"]), "name": f["name"]}
    if cmd == "lib.open":
        it = L.find_project(str(args.get("p") or "")[:260], cfg)
        if not it:
            raise L.LibError("projet introuvable")
        return {"msg": str(L.open_item(it, cfg) or "")[:200]}
    if cmd == "lib.cmd":
        return library(str(args.get("cmd") or ""), args, cfg)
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
