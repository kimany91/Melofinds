"""Melofinds PC — panneau de gestion (l'installation est faite par MelofindsSetup.exe).

Même identité que Melofinds Web : anthracite profond, accent violet, chiffres en mono.
Menu à gauche : Accueil (en ligne, téléchargement en cours), Mes projets FL, FLmake,
Appareils, Réglages.
"""

import json
import queue
import os
import re
import subprocess
import sys
import threading
import time
from datetime import datetime
from pathlib import Path

import mf_app
import mf_core as C
import mf_embed as E
import mf_promo as PM
import mf_flmake as FM
import mf_install as I
import mf_library as L
import mf_tunebat as T
import mf_webwin as WW
import mf_ytlogin as Y
from mf_app import STAGES, error_help, read_progress
from mf_core import P

# Couleurs de Melofinds Web (artifact/style.css)
BG, BG2, PANEL, PANEL2, PANEL3 = "#0f1012", "#131417", "#17181b", "#1d1f23", "#272a30"
LINE, LINE2 = "#26282d", "#33363d"
FG, MUTED, FAINT = "#ececee", "#a1a3ab", "#6f727b"
TB_BLUE = "#60a5fa"  # clé / BPM trouvés avec Tunebat (comme dans l'app web)
ACCENT, ACCENT2, PINK = "#f2a33a", "#f0952a", "#f0952a"  # un seul accent (ambre), comme l'app web
ON_ACCENT = "#1b1204"
GREEN, AMBER, RED, BLUE = "#43c38a", "#e5b84b", "#e36b6b", "#6aa3e8"
FONT = "Segoe UI" if C.WINDOWS else "DejaVu Sans"
SYMB = "Segoe UI Symbol" if C.WINDOWS else "DejaVu Sans"  # icônes ♪ ★ ⚡ …
MONO = "Consolas" if C.WINDOWS else "DejaVu Sans Mono"
LIC_COLORS = {"FFP": GREEN, "F": BLUE}

SITE_URL = "https://kimany91.github.io/Melofinds/"


def blend(color, base, t):
    """Mélange color (proportion t) avec base : teinte douce d'une couleur sur le fond."""
    a = [int(color[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(base[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x * t + y * (1 - t)):02x}" for x, y in zip(a, b))


def _ago(ts):
    if not ts:
        return "jamais"
    s = time.time() - ts
    if s < 90:
        return "à l'instant"
    if s < 3600:
        return f"il y a {int(s // 60)} min"
    if s < 86400:
        return f"il y a {int(s // 3600)} h"
    if s < 7 * 86400:
        return f"il y a {int(s // 86400)} j"
    return datetime.fromtimestamp(ts).strftime("%d/%m/%Y")


def _chrome_path():
    """Chrome installé sur ce PC (dossiers habituels, puis le registre Windows)."""
    cands = []
    for env in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
        base = os.environ.get(env)
        if base:
            cands.append(Path(base) / "Google" / "Chrome" / "Application" / "chrome.exe")
    for p in cands:
        if p.exists():
            return str(p)
    if C.WINDOWS:
        import winreg
        for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(hive, r"Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe") as k:
                    v = winreg.QueryValueEx(k, None)[0]
                    if v and Path(v).exists():
                        return v
            except OSError:
                pass
    import shutil
    return shutil.which("google-chrome") or shutil.which("chrome")


def open_url(url):
    """Ouvre un lien dans Chrome (sinon le navigateur par défaut)."""
    chrome = _chrome_path()
    if chrome:
        try:
            subprocess.Popen([chrome, url], close_fds=True)
            return
        except OSError:
            pass
    import webbrowser
    webbrowser.open(url)


E.OPEN_URL = open_url  # liens externes du site intégré → ton vrai Chrome


def open_site():
    """Ouvre Melofinds Web dans Chrome (sinon le navigateur par défaut)."""
    open_url(SITE_URL)


def _open_path(p):
    try:
        if C.WINDOWS:
            os.startfile(str(p))  # noqa: S606 (dossier choisi par l'utilisateur)
        else:
            subprocess.Popen(["xdg-open", str(p)])
    except OSError:
        pass


def _mmss(sec):
    sec = int(sec or 0)
    return f"{sec // 60}:{sec % 60:02d}"


def _hls(h, l, s):
    import colorsys
    r, g, b = colorsys.hls_to_rgb((h % 360) / 360, max(0.0, min(1.0, l)), max(0.0, min(1.0, s)))
    return f"#{int(r * 255):02x}{int(g * 255):02x}{int(b * 255):02x}"


_ICON_CACHE = {}


def ico(name, size=20, color="muted"):
    """Icône Lucide (mf_icons) en PhotoImage, gardée en mémoire (Tk l'efface sinon)."""
    k = (name, size, color)
    if k not in _ICON_CACHE:
        import tkinter as tk
        import mf_icons
        data = mf_icons.DATA.get(f"{name}|{size}|{color}")
        _ICON_CACHE[k] = tk.PhotoImage(data=data) if data else None
    return _ICON_CACHE[k]


def ease(a, b, t):
    """Mouvement doux (fin ralentie) entre a et b, t de 0 à 1."""
    t = max(0.0, min(1.0, t))
    return a + (b - a) * (1 - (1 - t) ** 3)


def _rgb_ok(c):
    return isinstance(c, str) and len(c) == 7 and c.startswith("#")


def fade(widgets, end, ms=140, attr="bg"):
    """Transition de couleur (survol, clic) : de la couleur actuelle vers `end`, en douceur.
    Seulement en réponse à la souris : rien ne bouge tout seul."""
    widgets = [w for w in widgets if w is not None]
    if not widgets or not _rgb_ok(end):
        return
    w0 = widgets[0]
    try:
        start = w0.cget(attr)
    except Exception:
        return
    job = getattr(w0, "_mf_fade", None)
    if job:
        try:
            w0.after_cancel(job)
        except Exception:
            pass
    if not _rgb_ok(start) or start == end:
        for w in widgets:
            try:
                w.configure(**{attr: end})
            except Exception:
                pass
        w0._mf_fade = None
        return
    t0 = time.time()

    def step():
        k = min(1.0, (time.time() - t0) * 1000 / ms)
        c = blend(end, start, ease(0.0, 1.0, k))
        for w in widgets:
            try:
                w.configure(**{attr: c})
            except Exception:
                return
        w0._mf_fade = w0.after(12, step) if k < 1 else None
    step()


def pulse(widget, color, back=None, ms=260, attr="bg"):
    """Petit flash au clic (bouton play…), puis retour à la couleur d'origine."""
    try:
        back = back or widget.cget(attr)
        widget.configure(**{attr: color})
    except Exception:
        return
    widget.after(40, lambda: fade([widget], back, ms, attr))


def listen_palette(color):
    """Couleurs de la barre d'écoute, tirées de la couleur de la prod [teinte, saturation %]
    (la même que sur le téléphone) ; violet Melofinds si elle n'en a pas."""
    h, s = (color[0], color[1] / 100) if isinstance(color, (list, tuple)) and len(color) == 2 else (262, 0.6)
    return {"bg": _hls(h, 0.12, s * 0.55), "bg2": _hls(h, 0.18, s * 0.5), "line": _hls(h, 0.6, s),
            "chip": _hls(h, 0.26, s * 0.6), "chip_fg": _hls(h, 0.82, s), "fill": _hls(h, 0.7, s), "knob": "#ffffff"}


def read_listen(now=None):
    """La prod jouée sur le PC depuis le téléphone (écrite par le programme en ligne), ou None."""
    try:
        st = json.loads(P.listen.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    now = time.time() if now is None else now
    if not isinstance(st, dict) or st.get("s") not in ("loading", "playing", "paused"):
        return None
    try:
        at = float(st.get("at") or 0)
        pos, length = int(st.get("pos") or 0), int(st.get("len") or 0)
    except (TypeError, ValueError):
        return None
    if now - at > (30 if st["s"] == "playing" else 3 * 3600):  # programme arrêté sans avoir effacé
        return None
    if st["s"] == "loading":
        pos = length = 0
    if st["s"] == "playing":
        pos += int((now - at) * 1000)  # la position avance toute seule entre deux nouvelles
    img = str(st.get("img") or "")
    if img and not re.fullmatch(r"[A-Za-z0-9_-]{11}\.png", Path(img).name):
        img = ""
    tags = [str(x)[:24] for x in (st.get("tags") or [])[:4] if isinstance(x, str)] if isinstance(st.get("tags"), list) else []
    return {"v": str(st.get("v") or "")[:11], "t": str(st.get("t") or "Prod")[:160], "ch": str(st.get("ch") or "")[:60],
            "tags": tags, "s": st["s"], "pos": max(0, min(pos, length)) if length else 0, "len": max(0, length),
            "img": img, "color": st.get("color")}


def listen_command(a, ms=None):
    """Bouton de la barre d'écoute : le programme en ligne le fait (pause, arrêt, avance)."""
    try:
        tmp = P.listen_cmd.with_suffix(".tmp")
        tmp.write_text(json.dumps({"a": a, **({"ms": int(ms)} if ms is not None else {})}), encoding="utf-8")
        tmp.replace(P.listen_cmd)
    except OSError:
        pass


class Player:
    """Lecture des sons dans le panneau avec le lecteur intégré à Windows (MCI) : .wav,
    .mp3…, pause, reprise, position. Ailleurs : le lecteur par défaut du système."""

    def __init__(self):
        self.path = None
        self.length = 0
        self.ok = C.WINDOWS
        if self.ok:
            import ctypes
            self._send = ctypes.windll.winmm.mciSendStringW
            self._buf = ctypes.create_unicode_buffer(256)

    def _cmd(self, text):
        if not self.ok:
            return None
        return self._buf.value if self._send(text, self._buf, 255, 0) == 0 else None

    def play(self, path):
        self.stop()
        p = str(path).replace('"', "")
        if not self.ok or (self._cmd(f'open "{p}" type mpegvideo alias mfplay') is None and self._cmd(f'open "{p}" alias mfplay') is None):
            _open_path(path)
            return False
        self._cmd("set mfplay time format milliseconds")
        try:
            self.length = int(self._cmd("status mfplay length") or 0)
        except ValueError:
            self.length = 0
        self._cmd("play mfplay")
        self.path = str(path)
        return True

    def mode(self):
        return (self._cmd("status mfplay mode") or "stopped") if self.path else None

    def position(self):
        try:
            return int(self._cmd("status mfplay position") or 0) if self.path else 0
        except ValueError:
            return 0

    def toggle(self):
        m = self.mode()
        if m == "playing":
            self._cmd("pause mfplay")
        elif m in ("paused", "stopped"):
            self._cmd("play mfplay")

    def seek(self, frac):
        if not self.path or not self.length:
            return
        ms = int(max(0.0, min(1.0, frac)) * self.length)
        was = self.mode()
        self._cmd(f"seek mfplay to {ms}")
        if was == "playing":
            self._cmd("play mfplay")

    def play_at(self, path, seconds):
        """Joue le son à partir de `seconds` (aperçu Promo)."""
        ok = self.play(path)
        if ok and seconds > 0:
            self._cmd(f"seek mfplay to {int(seconds * 1000)}")
            self._cmd("play mfplay")
        return ok

    def play_range(self, path, a, b):
        """Joue le son de `a` à `b` secondes, puis s'arrête (écoute de l'extrait choisi, à la milliseconde)."""
        if not self.ok:
            return False
        if not self.is_(path) and not self.play(path):
            return False
        return self._cmd(f"play mfplay from {max(0, int(round(a * 1000)))} to {max(1, int(round(b * 1000)))}") is not None

    def stop(self):
        if self.path:
            self._cmd("close mfplay")
        self.path, self.length = None, 0

    def is_(self, path):
        return bool(self.path) and str(path).lower() == self.path.lower()


PLAYER = Player()


def _release(item):
    """Avant de renommer une prod : le lecteur lâche son fichier s'il en joue (ou en a joué) un."""
    if not PLAYER.path:
        return
    p = str(PLAYER.path).lower()
    for base in (item.folder, item.wav, item.flp):
        b = str(base).lower().rstrip("\\/") if base else ""
        if b and (p == b or p.startswith(b + os.sep.lower()) or p.startswith(b + "/")):
            PLAYER.stop()
            return


L.BEFORE_MOVE.append(_release)


# ---------------------------------------------------------------------------
# Petits composants (Tk) au style de Melofinds Web

SCROLLERS = {}


def _ui():
    import tkinter as tk
    from tkinter import ttk

    class Btn(tk.Label):
        """Bouton plat : primary (violet), ghost (gris), danger, subtle (texte)."""
        KINDS = {"primary": (ACCENT2, ON_ACCENT, ACCENT), "ghost": (PANEL2, FG, PANEL3),
                 "danger": (PANEL2, RED, PANEL3), "subtle": (None, MUTED, None), "online": (GREEN, BG, "#3ab07c")}

        def __init__(self, parent, text, command=None, kind="ghost", size=10, padx=14, pady=7, **kw):
            self.bg_parent = parent.cget("bg")
            bg, fg, hover = self.KINDS[kind]
            super().__init__(parent, text=text, bg=bg or self.bg_parent, fg=fg, font=(FONT, size, "bold"),
                             padx=padx, pady=pady, cursor="hand2", **kw)
            self.kind, self.command, self.enabled = kind, command, True
            self.bind("<Enter>", lambda e: self.enabled and self.hover(True))
            self.bind("<Leave>", lambda e: self.hover(False))
            self.bind("<Button-1>", lambda e: self.click())

        def hover(self, on):
            bg, fg, hov = self.KINDS[self.kind]
            if on and self.enabled:
                self.configure(fg=FG if self.kind == "subtle" else fg)
                fade([self], hov or self.bg_parent, 120)
            else:
                self.configure(fg=fg if self.enabled else FAINT)
                fade([self], bg or self.bg_parent, 180)

        def click(self):
            if not (self.enabled and self.command):
                return
            bg, _, hov = self.KINDS[self.kind]
            if bg:  # flash au clic
                pulse(self, blend("#ffffff", hov or bg, 0.22), hov or bg, 240)
            self.command()

        def restyle(self):
            bg, fg, _ = self.KINDS[self.kind]
            self.configure(bg=bg or self.bg_parent, fg=fg if self.enabled else FAINT)

        def set(self, text=None, kind=None, enabled=None):
            if text is not None:
                self.configure(text=text)
            if kind:
                self.kind = kind
            if enabled is not None:
                self.enabled = enabled
                self.configure(cursor="hand2" if enabled else "arrow")
            self.restyle()

    class Switch(tk.Canvas):
        """Interrupteur on/off."""

        def __init__(self, parent, value=False, command=None):
            super().__init__(parent, width=40, height=22, bg=parent.cget("bg"), highlightthickness=0, cursor="hand2")
            self.value, self.command = bool(value), command
            self.bind("<Button-1>", lambda e: self.toggle())
            self.draw()

        def draw(self):
            self.delete("all")
            c = ACCENT2 if self.value else PANEL3
            self.create_oval(1, 1, 21, 21, fill=c, outline=c)
            self.create_oval(19, 1, 39, 21, fill=c, outline=c)
            self.create_rectangle(11, 1, 29, 21, fill=c, outline=c)
            x = 20 if self.value else 3
            self.create_oval(x, 3, x + 16, 19, fill="#ffffff", outline="")

        def set(self, v):
            self.value = bool(v)
            self.draw()

        def toggle(self):
            self.set(not self.value)
            if self.command:
                self.command(self.value)

    class Bar(tk.Canvas):
        """Barre de progression (pourcentage, ou animation quand on ne sait pas)."""

        def __init__(self, parent):
            super().__init__(parent, height=8, bg=parent.cget("bg"), highlightthickness=0)
            self.pct, self.phase = 0.0, 0.0
            self.bind("<Configure>", lambda e: self.draw())

        def draw(self):
            self.delete("all")
            w = max(10, self.winfo_width())
            self.create_rectangle(0, 0, w, 8, fill=PANEL3, outline="")
            if self.pct is None:  # étape sans pourcentage : un segment qui glisse
                seg = w * 0.28
                x = (self.phase % 1.0) * (w + seg) - seg
                self.create_rectangle(max(0, x), 0, min(w, x + seg), 8, fill=ACCENT2, outline="")
            else:
                fw = w * max(0.0, min(100.0, self.pct)) / 100
                if fw > 0:
                    self.create_rectangle(0, 0, fw * 0.7, 8, fill=ACCENT2, outline="")
                    self.create_rectangle(fw * 0.7, 0, fw, 8, fill=PINK if fw > 40 else ACCENT2, outline="")

        def set(self, pct):
            self.pct = pct
            self.draw()

        def tick(self):
            if self.pct is None:
                self.phase += 0.025
                self.draw()

    def card(parent, padx=18, pady=16, **kw):
        f = tk.Frame(parent, bg=PANEL, highlightthickness=1, highlightbackground=LINE, padx=padx, pady=pady, **kw)
        return f

    def label(parent, text="", size=10, color=FG, bold=False, mono=False, wrap=0, **kw):
        return tk.Label(parent, text=text, bg=parent.cget("bg"), fg=color, justify="left", anchor="w",
                        font=(MONO if mono else FONT, size, "bold" if bold else "normal"), wraplength=wrap, **kw)

    def entry(parent, var, width=30, readonly=False):
        e = tk.Entry(parent, textvariable=var, width=width, bg=PANEL2, fg=FG, insertbackground=FG, relief="flat",
                     highlightthickness=1, highlightbackground=LINE2, highlightcolor=ACCENT, font=(FONT, 10),
                     readonlybackground=PANEL2, disabledforeground=MUTED)
        if readonly:
            e.configure(state="readonly")
        return e

    def scroll_area(parent):
        canvas = tk.Canvas(parent, bg=BG, highlightthickness=0)
        sb = ttk.Scrollbar(parent, orient="vertical", command=canvas.yview, style="Dark.Vertical.TScrollbar")
        body = tk.Frame(canvas, bg=BG)
        win = canvas.create_window((0, 0), window=body, anchor="nw")
        body.bind("<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))
        canvas.bind("<Configure>", lambda e: canvas.itemconfigure(win, width=e.width))
        canvas.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        SCROLLERS[str(canvas)] = (canvas, body)
        if not SCROLLERS.get("_bound"):
            SCROLLERS["_bound"] = True

            def wheel(e):
                w = e.widget.winfo_containing(e.x_root, e.y_root) if hasattr(e.widget, "winfo_containing") else None
                path = str(w) if w else ""
                for key, val in SCROLLERS.items():
                    if key == "_bound":
                        continue
                    cv, bd = val
                    if path.startswith(key) and bd.winfo_height() > cv.winfo_height():
                        step = -1 if getattr(e, "num", 0) == 4 or getattr(e, "delta", 0) > 0 else 1
                        cv.yview_scroll(step * 3, "units")
                        return
            for ev in ("<MouseWheel>", "<Button-4>", "<Button-5>"):
                canvas.bind_all(ev, wheel, add="+")
        return body

    SCROLLERS.clear()
    return tk, ttk, Btn, Switch, Bar, card, label, entry, scroll_area


def _style(root):
    from tkinter import ttk
    root.configure(bg=BG)
    st = ttk.Style(root)
    try:
        st.theme_use("clam")
    except Exception:
        pass
    st.configure(".", background=BG, foreground=FG, font=(FONT, 10), fieldbackground=PANEL2, bordercolor=LINE)
    st.configure("Treeview", background=PANEL, fieldbackground=PANEL, foreground=FG, rowheight=34, borderwidth=0,
                 font=(FONT, 10), lightcolor=PANEL, darkcolor=PANEL, bordercolor=PANEL)
    st.configure("Treeview.Heading", background=PANEL, foreground=FAINT, font=(FONT, 9, "bold"), borderwidth=0,
                 relief="flat", padding=(8, 8), lightcolor=PANEL, darkcolor=PANEL, bordercolor=LINE)
    st.map("Treeview.Heading", background=[("active", PANEL2)])
    st.map("Treeview", background=[("selected", PANEL3)], foreground=[("selected", FG)])
    st.layout("Treeview", [("Treeview.treearea", {"sticky": "nswe"})])
    st.configure("Dark.Vertical.TScrollbar", background=PANEL2, troughcolor=BG, bordercolor=BG, arrowcolor=MUTED,
                 lightcolor=PANEL2, darkcolor=PANEL2, gripcount=0, relief="flat")
    st.map("Dark.Vertical.TScrollbar", background=[("active", PANEL3)])
    return st


def _icon(root):
    """Icône de la fenêtre et de la barre des tâches : le logo Melofinds (M en barres, ambre)."""
    try:
        import tkinter as tk
        import mf_logo
        imgs = [tk.PhotoImage(data=mf_logo.PNG[n]) for n in (64, 32, 16)]
        root.iconphoto(True, *imgs)
        root._icon = imgs
    except Exception:
        pass


def run_embedtest(root, show, panel, out):
    """Test automatique (GitHub, Windows) : la page Rechercher doit montrer le site Melofinds
    rangé dans la fenêtre. Écrit le résultat (et les mesures) puis ferme après la capture."""
    t0 = time.time()
    res = {"version": C.VERSION}
    panel.online = False
    root.geometry("1040x700+40+40")
    if os.environ.get("MELOFINDS_TEST_STALE") and E.WINDOWS:
        # comme chez certains : un Edge resté ouvert (arrière-plan) sur le profil de la page
        try:
            b = T.find_browser()
            E.profile_dir().mkdir(parents=True, exist_ok=True)
            subprocess.Popen([b, f"--user-data-dir={E.profile_dir()}", "--no-first-run", "--no-default-browser-check",
                              "--window-position=600,200", "--window-size=400,300", "about:blank"])
            res["stale"] = True
        except Exception as e:
            res["stale"] = f"erreur {e}"
        root.after(5000, lambda: show("search"))
    else:
        root.after(800, lambda: show("search"))

    def check():
        st = panel.state
        if st == "ready" and time.time() - t0 < 60:  # fenêtre rangée, mais le site peut encore charger
            try:
                if not panel._eval("document.readyState === 'complete' && !!document.querySelector('input') && !!window.mfPc"):
                    root.after(500, check)
                    return
            except Exception:
                root.after(500, check)
                return
        if st in ("ready", "error") or time.time() - t0 > 60:
            res.update(state=st, detail=panel.detail, top=panel.top, size=panel.size, alive=panel.alive())
            if st == "ready":
                try:
                    import mf_embed as E
                    r = panel._eval("JSON.stringify({t: document.title, iw: innerWidth, ih: innerHeight, "
                                    "q: !!document.querySelector('input,textarea'), n: document.body.innerText.length})")
                    res["page"] = json.loads(r) if isinstance(r, str) else r
                    w, h = panel.size  # le site remplit exactement la page (barre de titre et bords cachés)
                    res["fit"] = abs(res["page"]["iw"] - w) <= 3 and abs(res["page"]["ih"] - h) <= 3
                    # pont Promo : le site appelle le PC, et lit un fichier du PC (servi en local)
                    import tempfile as _tf
                    probe = Path(_tf.mkdtemp(prefix="mf-pont-")) / "essai.wav"
                    probe.write_bytes(b"RIFF" + b"\0" * 5000)
                    tok = panel.service.token_for(probe) if panel.service else ""
                    r2 = panel._eval("(async()=>{try{const h=await window.mfPc.call('hello');"
                                     f"const f=await fetch(mfPc.url('{tok}'));const b=await f.arrayBuffer();"
                                     "return JSON.stringify({ok:true,v:h.version,status:f.status,bytes:b.byteLength,"
                                     "promo:!document.querySelector('#navPromo').hidden})}"
                                     "catch(e){return JSON.stringify({ok:false,e:String(e)})}})()")
                    res["bridge"] = json.loads(r2) if isinstance(r2, str) else r2
                    # Réglages → « Activer le mode 3D » : la page suit, et revient en 2D
                    res["mode3d"] = [panel.mode3d(None, 10), panel.mode3d(True), panel.mode3d(False)]
                    if E.WINDOWS:
                        import ctypes
                        res["parent_ok"] = bool(ctypes.windll.user32.GetParent(panel.hwnd))
                    if (res.get("bridge") or {}).get("ok"):
                        # lien coupé + page rechargée (comme chez certains) : il doit revenir tout seul
                        try:
                            panel.bridge.close()
                        except Exception:
                            pass
                        panel._eval("setTimeout(() => location.reload(), 100), 1")
                        root.after(15000, again)
                        return
                except Exception as e:
                    res["page"] = f"erreur {e}"
            finish()
            return
        root.after(500, check)

    def again():
        try:
            r3 = panel._eval("(async()=>{try{const h=await window.mfPc.call('hello');"
                             "return JSON.stringify({ok:true,v:h.version})}catch(e){return JSON.stringify({ok:false,e:String(e)})}})()")
            res["bridge_again"] = json.loads(r3) if isinstance(r3, str) else r3
        except Exception as e:
            res["bridge_again"] = {"ok": False, "e": str(e)[:200]}
        # mode 3D : la machine remplit toute la fenêtre, et lit les projets et les réglages du logiciel
        try:
            r5 = panel._eval("(async()=>{try{const l=await mfPc.call('lib');const a=await mfPc.call('app.get');"
                             "return JSON.stringify({projects:Array.isArray(l.projects),v:a.version,pages:!document.querySelector('#view-flmake').hidden,menu:(()=>{const e=new MouseEvent('contextmenu',{bubbles:true,cancelable:true});document.body.dispatchEvent(e);return e.defaultPrevented})()})}"
                             "catch(e){return JSON.stringify({e:String(e)})}})()")
            res["app"] = json.loads(r5) if isinstance(r5, str) else r5
            show("search")
            panel.mode3d(True)
        except Exception as e:
            res["app"] = {"e": str(e)[:200]}
        t1 = time.time()

        def full_check():
            wide = root._full["on"] and abs(panel.size[0] - root.winfo_width()) <= 3
            if not wide and time.time() - t1 < 10:
                root.after(150, full_check)
                return
            res["full"] = [bool(wide)]
            f11(True)
        full_check()

    def f11(on):  # demandé par la page, comme la touche F11
        try:
            panel._eval("mfPc.call('app.do', {do: 'full'}), 1")
        except Exception as e:
            res["f11"] = [str(e)[:200]]
        root.after(2500, lambda: f11_check(on))

    def f11_check(on):
        try:
            m = json.loads(panel._eval("JSON.stringify([innerWidth * devicePixelRatio, innerHeight * devicePixelRatio])"))
            sw, sh, w, h = root.winfo_screenwidth(), root.winfo_screenheight(), root.winfo_width(), root.winfo_height()
            whole = (w, h) == (sw, sh) and abs(m[0] - w) <= 3 and abs(m[1] - h) <= 3
            res.setdefault("f11", []).append(bool(whole if on else (w, h) != (sw, sh) and abs(m[0] - w) <= 3))
            res.setdefault("f11_px", []).append([sw, sh, w, h, *m, panel.alive()])
        except Exception as e:
            res.setdefault("f11", []).append(str(e)[:200])
        if on:
            f11(False)
        else:
            panel.mode3d(False)
            root.after(1500, back_2d)

    def back_2d():  # coupé : la barre de gauche revient
        res["full"].append(bool(not root._full["on"] and panel.size[0] < root.winfo_width() - 100))
        show("promo")  # la page Promo du logiciel : le studio Promo du site, rangé là
        root.after(6000, promo_check)

    def promo_check():
        try:
            r4 = panel._eval("JSON.stringify({view: !!document.querySelector('#view-promo.active'), "
                             "studio: !!document.querySelector('#promoRoot .pr-studio'), iw: innerWidth, ih: innerHeight})")
            res["promo"] = json.loads(r4) if isinstance(r4, str) else r4
            if E.WINDOWS:
                import ctypes
                res["promo"]["parent"] = ctypes.windll.user32.GetParent(panel.hwnd) == root._pw_host.winfo_id()
        except Exception as e:
            res["promo"] = {"e": str(e)[:200]}
        finish()

    def finish():
        try:
            res["log"] = [x for x in C.P.log.read_text(encoding="utf-8", errors="replace").splitlines() if "[recherche]" in x][-12:]
        except OSError:
            res["log"] = []
        with open(out, "w", encoding="utf-8") as f:
            json.dump(res, f, ensure_ascii=False, indent=2)
        root.after(12000, lambda: (panel.close(), root.destroy()))  # le temps de la capture d'écran

    root.after(1500, check)


# ---------------------------------------------------------------------------
# Panneau de gestion

def manager_window(selftest=False, embedtest=None):
    from tkinter import filedialog, messagebox, simpledialog
    tk, ttk, Btn, Switch, Bar, card, label, entry, scroll_area = _ui()

    E.allow_mixed_dpi()  # avant la fenêtre : la page Rechercher peut y ranger le site
    root = tk.Tk()
    root.title("Melofinds PC")
    root.geometry("1040x700")
    root.minsize(880, 580)
    _style(root)
    _icon(root)

    # ----- Mise en page : barre fixe à gauche (icône + nom toujours visibles), page à droite
    RAIL, WIDE = 56, 236  # RAIL : colonne des icônes dans la barre
    side = tk.Frame(root, bg=BG2, width=WIDE, highlightthickness=0)
    side.pack(side="left", fill="y")
    side.pack_propagate(False)
    side_line = tk.Frame(root, bg=LINE, width=1)
    side_line.pack(side="left", fill="y")
    main = tk.Frame(root, bg=BG)
    main.pack(side="left", fill="both", expand=True)

    # ----- Barre d'écoute (en bas, sur toutes les pages) : la prod jouée ici depuis le téléphone
    lb = {"v": None, "img": None, "photo": None, "sig": None, "drag": None, "st": None}
    lbar = tk.Frame(root, bg=PANEL, height=104)
    lbar.pack_propagate(False)
    lb_line = tk.Frame(lbar, bg=ACCENT2, height=2)
    lb_line.pack(side="top", fill="x")
    lb_in = tk.Frame(lbar, bg=PANEL, padx=16, pady=12)
    lb_in.pack(fill="both", expand=True)
    lb_in.grid_columnconfigure(1, weight=3, minsize=230)
    lb_in.grid_columnconfigure(2, weight=2, minsize=300)
    lb_artbox = tk.Frame(lb_in, width=128, height=72, bg=PANEL3)
    lb_artbox.pack_propagate(False)
    lb_artbox.grid(row=0, column=0, rowspan=2, sticky="w", padx=(0, 14))
    lb_art = tk.Label(lb_artbox, bg=PANEL3, fg=FAINT, text="♪", font=(SYMB, 20), bd=0)
    lb_art.pack(fill="both", expand=True)
    lb_meta = tk.Frame(lb_in, bg=PANEL)
    lb_meta.grid(row=0, column=1, rowspan=2, sticky="nsew")
    lb_srow = tk.Frame(lb_meta, bg=PANEL)
    lb_srow.pack(anchor="w", fill="x")
    lb_vu = tk.Canvas(lb_srow, width=22, height=12, bg=PANEL, highlightthickness=0)  # vu-mètre qui bouge pendant la lecture
    lb_vu.pack(side="left", padx=(0, 6))
    lb_vu_bars = [lb_vu.create_rectangle(i * 5, 6, i * 5 + 3, 12, fill=ACCENT, outline="") for i in range(5)]
    lb_state = tk.Label(lb_srow, bg=PANEL, fg=FAINT, font=(FONT, 8, "bold"), anchor="w")
    lb_state.pack(side="left", fill="x", expand=True)
    lb_title = tk.Label(lb_meta, bg=PANEL, fg=FG, font=(FONT, 12, "bold"), anchor="w")
    lb_title.pack(anchor="w", fill="x")
    lb_chips = tk.Frame(lb_meta, bg=PANEL)
    lb_chips.pack(anchor="w", pady=(3, 0))
    lb_ch = tk.Label(lb_meta, bg=PANEL, fg=MUTED, font=(FONT, 9), anchor="w")
    lb_ch.pack(anchor="w", fill="x")
    lb_play = tk.Frame(lb_in, bg=PANEL)
    lb_play.grid(row=0, column=2, rowspan=2, sticky="nsew", padx=(14, 0))
    lb_ctl = tk.Frame(lb_play, bg=PANEL)
    lb_ctl.pack(pady=(0, 4))
    lb_toggle = tk.Canvas(lb_ctl, width=44, height=44, bg=PANEL, highlightthickness=0, cursor="hand2")
    lb_stop = tk.Canvas(lb_ctl, width=34, height=34, bg=PANEL, highlightthickness=0, cursor="hand2")
    lb_toggle.pack(side="left", padx=8)
    lb_stop.pack(side="left", padx=8)
    lb_seekrow = tk.Frame(lb_play, bg=PANEL)
    lb_seekrow.pack(fill="x")
    lb_pos = tk.Label(lb_seekrow, bg=PANEL, fg=MUTED, font=(MONO, 9), width=5, anchor="e")
    lb_pos.pack(side="left")
    lb_seek = tk.Canvas(lb_seekrow, width=120, height=18, bg=PANEL, highlightthickness=0, cursor="hand2")
    lb_seek.pack(side="left", fill="x", expand=True, padx=8)
    lb_len = tk.Label(lb_seekrow, bg=PANEL, fg=MUTED, font=(MONO, 9), width=5, anchor="w")
    lb_len.pack(side="left")
    lb_bgs = [lbar, lb_in, lb_meta, lb_srow, lb_vu, lb_state, lb_title, lb_chips, lb_ch, lb_play, lb_ctl, lb_toggle, lb_stop,
              lb_seekrow, lb_pos, lb_seek, lb_len]

    def lb_draw_buttons(pal, playing, busy, inset=2):
        lb_toggle.delete("all")
        lb_toggle.create_oval(inset, inset, 44 - inset, 44 - inset, fill="#ffffff" if not busy else pal["chip"], outline="")
        dark = pal["bg"]
        if busy:
            lb_toggle.create_text(22, 22, text="…", fill="#ffffff", font=(FONT, 14, "bold"))
        elif playing:
            lb_toggle.create_rectangle(15, 13, 19, 31, fill=dark, outline="")
            lb_toggle.create_rectangle(25, 13, 29, 31, fill=dark, outline="")
        else:
            lb_toggle.create_polygon(17, 12, 17, 32, 32, 22, fill=dark, outline="")
        lb_stop.delete("all")
        lb_stop.create_oval(2, 2, 32, 32, fill=pal["bg2"], outline="")
        lb_stop.create_rectangle(12, 12, 22, 22, fill="#ffffff", outline="")

    def lb_draw_seek(pal, pos, length):
        lb_seek.delete("all")
        w = max(20, lb_seek.winfo_width())
        y = 9
        if length <= 0:
            return  # téléchargement en cours : pas encore de barre
        lb_seek.create_line(6, y, w - 6, y, fill=pal["bg2"], width=4, capstyle="round")
        if length > 0:
            x = 6 + (w - 12) * max(0.0, min(1.0, pos / length))
            lb_seek.create_line(6, y, x, y, fill=pal["fill"], width=4, capstyle="round")
            lb_seek.create_oval(x - 6, y - 6, x + 6, y + 6, fill=pal["knob"], outline="")

    def lb_frac(e):
        w = max(20, lb_seek.winfo_width())
        return max(0.0, min(1.0, (e.x - 6) / (w - 12)))

    def lb_seek_move(e):
        st = lb["st"]
        if st and st["len"]:
            lb["drag"] = lb_frac(e) * st["len"]
            lb_pos.configure(text=_mmss(lb["drag"] / 1000))
            lb_draw_seek(listen_palette(st["color"]), lb["drag"], st["len"])

    def lb_seek_up(e):
        st = lb["st"]
        if st and st["len"]:
            listen_command("seek", lb_frac(e) * st["len"])
        lb["drag"] = None
    lb_seek.bind("<Button-1>", lb_seek_move)
    lb_seek.bind("<B1-Motion>", lb_seek_move)
    lb_seek.bind("<ButtonRelease-1>", lb_seek_up)

    def lb_toggle_click(_e=None):
        st = lb["st"]
        if st and st["s"] != "loading":
            listen_command("toggle")
            st["s"] = "paused" if st["s"] == "playing" else "playing"  # tout de suite à l'écran
            lb["sig"] = None
            press_anim(st)

    def press_anim(st):
        """Le bouton s'enfonce puis revient (animation du clic sur play / pause)."""
        t0 = time.time()

        def step():
            k = min(1.0, (time.time() - t0) / 0.24)
            inset = 2 + 5 * (1 - k) if k > 0.25 else 2 + 5 * (k / 0.25)
            try:
                lb_draw_buttons(listen_palette(st["color"]), st["s"] == "playing", False, inset)
            except Exception:
                return
            if k < 1:
                root.after(12, step)
        step()
    lb_toggle.bind("<Button-1>", lb_toggle_click)
    lb_stop.bind("<Button-1>", lambda e: (listen_command("stop"), lbar.pack_forget()))

    def lb_paint(st):
        pal = listen_palette(st["color"])
        for w in lb_bgs:
            w.configure(bg=pal["bg"])
        lb_line.configure(bg=pal["line"])
        for w in lb_chips.winfo_children():
            w.destroy()
        for t in st["tags"]:
            tk.Label(lb_chips, text=t, bg=pal["chip"], fg=pal["chip_fg"], font=(MONO, 8, "bold"), padx=6, pady=1).pack(side="left", padx=(0, 4))
        lb_title.configure(text=st["t"] if len(st["t"]) <= 52 else st["t"][:50].rstrip() + "…")
        lb_ch.configure(text=st["ch"])
        lb_state.configure(text={"loading": "DEPUIS TON TÉLÉPHONE · TÉLÉCHARGEMENT…",
                                 "playing": "DEPUIS TON TÉLÉPHONE · EN LECTURE", "paused": "DEPUIS TON TÉLÉPHONE · EN PAUSE"}[st["s"]],
                           fg=pal["chip_fg"])
        if st["img"] != lb["img"]:
            lb["img"] = st["img"]
            try:
                lb["photo"] = tk.PhotoImage(file=st["img"]) if st["img"] else None
            except Exception:
                lb["photo"] = None
            lb_art.configure(image=lb["photo"] or "", text="" if lb["photo"] else "♪")
        lb_art.configure(bg=pal["bg2"])
        lb_artbox.configure(bg=pal["bg2"])
        lb_draw_buttons(pal, st["s"] == "playing", st["s"] == "loading")

    # Logo : égaliseur animé (il danse quand un son joue)
    logo = tk.Frame(side, bg=BG2, pady=18)
    logo.pack(fill="x")
    mark_box = tk.Frame(logo, bg=BG2, width=RAIL, height=36)
    mark_box.pack(side="left")
    mark_box.pack_propagate(False)
    mark = tk.Canvas(mark_box, width=34, height=34, bg=BG2, highlightthickness=0)
    mark.place(relx=0.5, rely=0.5, anchor="center")
    import mf_logo
    try:
        mark._bg = tk.PhotoImage(data=mf_logo.BG34)  # fond du logo (ambre en relief)
        mark.create_image(0, 0, image=mark._bg, anchor="nw")
    except Exception:
        mark.create_rectangle(0, 0, 34, 34, fill=ACCENT2, outline="")
    # le M : 5 barres (comme l'icône) ; elles dansent seulement pendant la lecture
    EQ_X0, EQ_W, EQ_GAP, EQ_BOT, EQ_H = 5.6, 3.1, 1.85, 25.5, 17.0
    eq_bars = [mark.create_line(EQ_X0 + i * (EQ_W + EQ_GAP) + EQ_W / 2, EQ_BOT - EQ_H * h, EQ_X0 + i * (EQ_W + EQ_GAP) + EQ_W / 2, EQ_BOT,
                                fill=mf_logo.BAR_COLOR, width=EQ_W, capstyle="round") for i, h in enumerate(mf_logo.BARS)]
    eq = {"h": [0.9] * 5, "t": [1.0, 0.72, 0.45, 0.72, 1.0], "vu": False}
    tl = tk.Frame(logo, bg=BG2)
    tl.pack(side="left", padx=(2, 0))
    label(tl, "Melofinds", 14, bold=True).pack(anchor="w")
    label(tl, "STUDIO · PC", 7, ACCENT, bold=True).pack(anchor="w")

    nav = tk.Frame(side, bg=BG2)
    nav.pack(fill="x", pady=(10, 0))
    nav_ind = tk.Frame(side, bg=ACCENT2, width=3, height=24)  # indicateur de la page, il glisse
    pages, nav_items = {}, {}
    current = {"page": None}
    NAV_ICONS = {"search": "search", "train": "mic-vocal", "promo": "sparkles", "home": "list-music", "prods": "folder-open", "flmake": "file-music",
                 "devices": "smartphone", "settings": "settings"}

    def nav_item(key, text, glyph):
        row = tk.Frame(nav, bg=BG2, cursor="hand2", height=44)
        row.pack(fill="x", pady=2)
        row.pack_propagate(False)
        bar = tk.Frame(row, bg=BG2, width=0)
        g = tk.Label(row, image=ico(NAV_ICONS.get(key, "circle-dot"), 20, "muted"), bg=BG2, width=RAIL - 4)
        g.pack(side="left")
        t = tk.Label(row, text=text, bg=BG2, fg=MUTED, font=(FONT, 10, "bold"), anchor="w")
        t.pack(side="left", fill="x", expand=True)
        badge = tk.Label(row, text="", bg=BG2, fg=ACCENT, font=(MONO, 9, "bold"))
        badge.pack(side="right", padx=14)
        nav_items[key] = (row, bar, g, t, badge)
        for w in (row, g, t, badge):
            w.bind("<Button-1>", lambda e, k=key: show(k))
            w.bind("<Enter>", lambda e, k=key: current["page"] != k and paint(k, hover=True))
            w.bind("<Leave>", lambda e, k=key: paint(k))

    def paint(key, hover=False):
        row, bar, g, t, badge = nav_items[key]
        on = current["page"] == key or (key == "promo" and current["page"] in ("promo3d", "promotk"))
        bg = PANEL2 if on else (PANEL if hover else BG2)
        fade([row, g, t, badge], bg, 110 if hover else 200)
        t.configure(fg=FG if (on or hover) else MUTED)
        g.configure(image=ico(NAV_ICONS.get(key, "circle-dot"), 20, "accent" if on else "fg" if hover else "muted"))

    for k, txt, gl in (("search", "Rechercher", ""), ("train", "Train", ""), ("promo", "Promo", ""), ("home", "File d'attente", ""), ("prods", "Mes projets FL", ""), ("flmake", "FLmake", ""),
                       ("devices", "Appareils", ""), ("settings", "Réglages", "")):
        nav_item(k, txt, gl)

    ind = {"y": None, "job": None}

    def move_indicator(key, instant=False):
        row = nav_items[key][0]
        root.update_idletasks()
        target = row.winfo_rooty() - side.winfo_rooty() + 10
        if ind["job"]:
            root.after_cancel(ind["job"])
            ind["job"] = None
        start, t0 = (ind["y"] if ind["y"] is not None and not instant else target), time.time()

        def step():
            k = min(1.0, (time.time() - t0) / 0.22)
            y = ease(start, target, k)
            ind["y"] = y
            nav_ind.place(x=0, y=int(y), width=3, height=24)
            nav_ind.lift()
            ind["job"] = root.after(12, step) if k < 1 else None
        step()

    # Bas de la barre : état (point) et, barre ouverte, le détail + mise en ligne
    foot = tk.Frame(side, bg=BG2, pady=14)
    foot.pack(side="bottom", fill="x")
    srow = tk.Frame(foot, bg=BG2)
    srow.pack(fill="x")
    dot_col = tk.Frame(srow, bg=BG2, width=RAIL, height=26)
    dot_col.pack(side="left", anchor="n")
    dot_col.pack_propagate(False)
    dot = tk.Canvas(dot_col, width=14, height=14, bg=BG2, highlightthickness=0)
    dot.place(relx=0.5, rely=0.5, anchor="center")
    dot_ring = dot.create_oval(1, 1, 13, 13, outline=MUTED, width=1)
    dot_id = dot.create_oval(4, 4, 10, 10, fill=MUTED, outline="")
    status_box = tk.Frame(srow, bg=BG2)
    status_box.pack(side="left", fill="x", expand=True, padx=(0, 16))
    status_lbl = label(status_box, "…", 11, bold=True)
    status_lbl.pack(anchor="w")
    status_sub = label(status_box, "", 9, MUTED, wrap=150)
    status_sub.pack(anchor="w", pady=(2, 8))
    toggle = Btn(status_box, "Mettre en ligne", kind="online", pady=7)
    toggle.pack(fill="x")
    lrow = tk.Frame(foot, bg=BG2, cursor="hand2")
    lrow.pack(fill="x", pady=(12, 0))
    lg = tk.Label(lrow, image=ico("external-link", 16, "muted"), bg=BG2, width=RAIL - 4)
    lg.pack(side="left")
    lt = tk.Label(lrow, text="Ouvrir Melofinds", bg=BG2, fg=MUTED, font=(FONT, 9, "bold"), anchor="w")
    lt.pack(side="left")
    for w in (lrow, lg, lt):
        w.bind("<Button-1>", lambda e: show("search"))
    vrow = tk.Frame(foot, bg=BG2)
    vrow.pack(fill="x", pady=(6, 0))
    tk.Frame(vrow, bg=BG2, width=RAIL, height=1).pack(side="left")
    label(vrow, f"version {C.VERSION}", 8, FAINT, mono=True).pack(side="left")

    def eq_tick():
        """Logo : les barres dansent seulement quand un son joue (immobiles sinon)."""
        import random
        playing = bool(PLAYER.path and PLAYER.mode() == "playing") or bool(lb.get("st") and lb["st"].get("s") == "playing")
        rest = mf_logo.BARS  # au repos : le M
        eq["t"] = [random.uniform(0.3, 1.0) for _ in range(5)] if playing else list(rest)
        moved = False
        for i, r in enumerate(eq_bars):
            d = (eq["t"][i] - eq["h"][i]) * (0.45 if playing else 0.3)
            if abs(d) > 0.002:
                eq["h"][i] += d
                moved = True
                cx = EQ_X0 + i * (EQ_W + EQ_GAP) + EQ_W / 2
                mark.coords(r, cx, EQ_BOT - EQ_H * eq["h"][i] + EQ_W / 2, cx, EQ_BOT - EQ_W / 2)
        if lbar.winfo_ismapped():  # vu-mètre de la barre d'écoute
            live = bool(lb.get("st") and lb["st"].get("s") == "playing")
            if live or eq.get("vu"):
                for i, r in enumerate(lb_vu_bars):
                    h = 2 + (random.uniform(2, 10) if live else 1)
                    lb_vu.coords(r, i * 5, 12 - h, i * 5 + 3, 12)
                eq["vu"] = live
        # au repos : on vérifie juste de temps en temps si un son démarre (rien ne bouge)
        root.after(70 if (playing or moved) else 400, eq_tick)

    # En-tête de page + zone de message
    head = tk.Frame(main, bg=BG, padx=30, pady=22)
    head.pack(fill="x")
    head_row = tk.Frame(head, bg=BG)
    head_row.pack(anchor="w")
    page_icon = tk.Label(head_row, bg=BG)
    page_icon.pack(side="left", padx=(0, 10))
    page_title = label(head_row, "", 20, bold=True)
    page_title.pack(side="left")
    page_sub = label(head, "", 10, MUTED, wrap=720)
    page_sub.pack(anchor="w", pady=(2, 0))
    toast_lbl = tk.Label(main, text="", bg=PANEL3, fg=FG, font=(FONT, 10), padx=14, pady=9)
    toast_state = {"after": None}

    def toast(msg, ms=4500):
        if not msg:
            return
        if full["on"] and panel.alive():  # la machine couvre la fenêtre : c'est elle qui affiche le message
            panel.service.emit({"type": "toast", "text": str(msg)})
            return
        toast_lbl.configure(text=msg)
        t0 = time.time()

        def rise():
            k = min(1.0, (time.time() - t0) / 0.2)
            toast_lbl.place(relx=0.5, rely=1.0, y=int(ease(24, -18, k)), anchor="s")
            toast_lbl.lift()
            if k < 1:
                root.after(12, rise)
        rise()
        if toast_state["after"]:
            root.after_cancel(toast_state["after"])
        toast_state["after"] = root.after(ms, toast_lbl.place_forget)

    body = tk.Frame(main, bg=BG)
    body.pack(fill="both", expand=True)

    def page(key, title, sub, scroll=False):
        outer = tk.Frame(body, bg=BG)
        inner = scroll_area(outer) if scroll else outer
        content = tk.Frame(inner, bg=BG, padx=30)
        content.pack(fill="both", expand=True, pady=(0, 24))
        pages[key] = (outer, title, sub)
        return content

    on_show = {}
    m3 = {"on": bool(C.load_config().get("mode3d"))}  # mode 3D du site : la machine est alors TOUT le logiciel
    full = {"on": False}  # la machine remplit la fenêtre (barre de gauche rangée)
    studio = {"on": False, "leave": None}  # studio 3D affiché dans Promo (fenêtre du site rangée là)
    pweb = {"on": False, "leave": None, "placed": False}  # Promo : le studio Promo du site (fenêtre du site rangée là)

    slide = {"job": None}

    def show(key):
        same = current["page"] == key
        if key != "promo3d" and studio["on"] and studio["leave"]:
            studio["leave"]()  # la fenêtre du site retourne dans la page Rechercher
        if key != "promo" and pweb["on"] and pweb["leave"]:
            pweb["leave"]()
        current["page"] = key
        for k, (f, _, _) in pages.items():
            if k != key:
                f.place_forget()
        f, t, s = pages[key]
        if key in ("search", "train", "promo3d", "promo"):
            head.pack_forget()
        elif not head.winfo_ismapped():
            head.pack(fill="x", before=body)
        page_title.configure(text=t)
        page_sub.configure(text=s)
        page_icon.configure(image=ico(NAV_ICONS.get(key, "circle-dot"), 24, "accent"))
        for k in nav_items:
            paint(k)
        if key in nav_items or key in ("promo3d", "promotk"):
            move_indicator("promo" if key in ("promo3d", "promotk") else key)
        # la page arrive en glissant (léger, 180 ms)
        if slide["job"]:
            root.after_cancel(slide["job"])
            slide["job"] = None
        t0, start = time.time(), (0 if same or key in ("search", "train", "promo3d", "promo") else 28)

        def step():
            k = min(1.0, (time.time() - t0) / 0.18)
            f.place(x=int(ease(start, 0, k)), y=0, relwidth=1, relheight=1)
            slide["job"] = root.after(12, step) if k < 1 else None
        step()
        full_apply()
        if key in on_show:
            on_show[key]()

    def full_apply():
        """Mode 3D : la machine prend toute la fenêtre, elle remplace la barre de gauche. La barre revient
        en 2D, sur les pages du logiciel, ou si la page ne s'ouvre pas (jamais de fenêtre sans menu)."""
        on = bool(E.WINDOWS and m3["on"] and current["page"] == "search" and panel.state != "error")
        if on == full["on"]:
            return
        full["on"] = on
        if on:
            side.pack_forget()
            side_line.pack_forget()
        else:
            side.pack(side="left", fill="y", before=main)
            side_line.pack(side="left", fill="y", before=main)

    def screen_toggle():  # F11 : tout l'écran, sans barre de titre ni barre des tâches ; encore F11 : comme avant
        on = not root.attributes("-fullscreen")
        root.attributes("-fullscreen", on)
        return "Plein écran · F11 pour quitter" if on else ""
    root.bind("<F11>", lambda e: screen_toggle() and None)

    def m3_set(v):
        m3["on"] = bool(v)
        full_apply()

    # ================= Rechercher : le VRAI site Melofinds, rangé dans le logiciel (Windows)
    s_outer = tk.Frame(body, bg=BG)
    pages["search"] = (s_outer, "Rechercher des prods", "")
    web_host = tk.Frame(s_outer, bg=BG, highlightthickness=0)  # la fenêtre du site vient se ranger ici
    web_host.pack(fill="both", expand=True)
    web_msg = tk.Frame(web_host, bg=BG)
    web_ic = tk.Label(web_msg, image=ico("search", 24, "accent"), bg=BG)
    web_ic.pack(pady=(0, 12))
    web_title = label(web_msg, "Chargement du moteur Melofinds…", 15, bold=True)
    web_title.pack()
    web_sub = tk.Label(web_msg, text="", bg=BG, fg=MUTED, font=(FONT, 10), wraplength=520, justify="center")
    web_sub.pack(pady=(6, 14))
    web_btns = tk.Frame(web_msg, bg=BG)
    web_btns.pack()
    panel = E.Panel()
    web = {"seen": None, "preload": None}

    # Promo : le site demande un fichier → fenêtre de choix de Windows (dans le fil de Tk)
    ui_q = queue.Queue()

    def on_ui(fn, wait=900):
        box, ev = {}, threading.Event()
        ui_q.put((fn, box, ev))
        ev.wait(wait)
        if "e" in box:
            raise box["e"]
        return box.get("r")

    def ui_pump():
        try:
            while True:
                fn, box, ev = ui_q.get_nowait()
                try:
                    box["r"] = fn()
                except Exception as e:
                    box["e"] = e
                ev.set()
        except queue.Empty:
            pass
        root.after(120, ui_pump)
    ui_pump()

    def ask_file(kind):
        types = ([("Vidéos", "*.mp4 *.mov *.webm *.mkv *.m4v")] if kind == "video"
                 else [("Sons", "*.wav *.mp3 *.m4a *.flac *.ogg *.aac")])
        return on_ui(lambda: filedialog.askopenfilename(parent=root, title="Choisis ta vidéo" if kind == "video" else "Choisis ton son",
                                                         filetypes=types) or None)
    panel.service = PM.Service(ask_file=ask_file)

    def web_start(force=False, host=None):
        if not E.WINDOWS:
            web_show_msg("error", "la recherche intégrée marche sur Windows")
            return
        if panel.alive() or panel.state == "loading":
            return
        root.update_idletasks()
        w, h = max(200, body.winfo_width()), max(200, body.winfo_height())
        x, y = body.winfo_rootx(), body.winfo_rooty()
        panel.start((host or web_host).winfo_id(), (x, y), (w, h))
        web_show_msg("loading")

    def keyboard():  # la barre de recherche écrit toujours : la page reprend le clavier que Windows ne lui rend pas
        try:
            w = root.focus_get()
            panel.guard(bool(w and w.winfo_viewable() and w.winfo_class() in ("Entry", "Text", "TEntry", "TCombobox", "Spinbox", "Listbox")))
        except (KeyError, tk.TclError, OSError):
            pass
        root.after(60, keyboard)
    if E.WINDOWS:
        root.after(1000, keyboard)

    def web_show_msg(state, detail=""):
        for c in web_btns.winfo_children():
            c.destroy()
        if state == "ready":
            web_msg.place_forget()
            return
        if state == "loading":
            web_title.configure(text="Chargement du moteur Melofinds…")
            web_sub.configure(text="Le site Melofinds s'ouvre ici, dans le logiciel.")
        else:
            web_title.configure(text="La recherche n'a pas pu s'ouvrir ici")
            web_sub.configure(text=(f"Raison : {detail}. " if detail else "") + "Tu peux réessayer, ou l'ouvrir dans une fenêtre à part.")
            if E.WINDOWS:
                Btn(web_btns, "Réessayer", lambda: web_start(True), kind="primary").pack(side="left", padx=4)
            Btn(web_btns, "Ouvrir dans une fenêtre", lambda: (WW.open_search(""), toast("Fenêtre Melofinds ouverte"))).pack(side="left", padx=4)
        web_msg.place(relx=0.5, rely=0.42, anchor="center")
        web_msg.lift()

    def web_poll():
        st = panel.state
        if st == "ready" and not panel.alive():  # navigateur fermé : on le relance à la prochaine visite
            panel.state = "idle"
            st = "idle"
            if current["page"] in ("search", "train"):
                web_start()
        if (st, panel.detail) != web["seen"]:
            web["seen"] = (st, panel.detail)
            if st in ("ready", "error", "loading"):
                web_show_msg(st, panel.detail)
            if st == "ready":
                m3_sync()
        full_apply()
        root.after(300, web_poll)

    web_host.bind("<Configure>", lambda e: None if (studio["on"] or pweb["on"]) else panel.resize(e.width, e.height))
    def open_view(view):
        panel.service.want_view = view  # page encore en chargement : le site la demande en arrivant
        web_start()
        if panel.alive():
            root.after(60, lambda: current["page"] in ("search", "train") and panel.show(web_host.winfo_id(), body_size()))
        panel.open_view(view)
        root.after(250, panel.focus)
    on_show["search"] = lambda: open_view(web.pop("next", None) or "search")
    # Train : le même site (même fenêtre), sur la page Train (instrus au hasard + rimes)
    pages["train"] = (s_outer, "Train", "")
    on_show["train"] = lambda: open_view("train")

    # ================= Promo · Studio 3D : le studio du site (WebGL), rangé DANS la page Promo.
    # Il part de ton projet en cours (son, extrait) ; « Utiliser ce monde » le filme sur ton son et
    # le rend à ta Promo comme visuel. La fenêtre du site est la même que celle de Rechercher.
    s3_outer = tk.Frame(body, bg=BG)
    pages["promo3d"] = (s3_outer, "Promo · Studio 3D", "")
    s3_host = tk.Frame(s3_outer, bg=BG, highlightthickness=0)
    s3_host.pack(fill="both", expand=True)
    s3_msg = tk.Frame(s3_host, bg=BG)
    label(s3_msg, "Ouverture du studio 3D…", 15, bold=True).pack()
    tk.Label(s3_msg, text="Il s'ouvre ici, dans Promo, sur ton son.", bg=BG, fg=MUTED, font=(FONT, 10)).pack(pady=(6, 12))
    Btn(s3_msg, "Retour à la Promo", lambda: show("promotk")).pack()
    s3_msg.place(relx=0.5, rely=0.42, anchor="center")
    s3_host.bind("<Configure>", lambda e: panel.resize(e.width, e.height) if studio["on"] else None)

    def body_size():
        root.update_idletasks()
        return max(200, body.winfo_width()), max(200, body.winfo_height())

    def studio_leave():
        studio["on"] = False
        if panel.alive():
            panel.move_to(web_host.winfo_id(), body_size())
    studio["leave"] = studio_leave

    def open_studio3d(info=None):  # bouton « Studio 3D » de Promo
        if not E.WINDOWS:
            toast("Le studio 3D s'ouvre dans le logiciel sur Windows")
            return
        panel.service.w3d_ctx = dict(info or {})
        show("promo3d")
        studio["on"] = True
        if panel.alive():
            panel.move_to(s3_host.winfo_id(), body_size())
            panel.open_view("promo3d-pc")
            root.after(200, panel.focus)
        else:
            panel.service.want_view = "promo3d-pc"  # la page le demande en arrivant
            web_start(host=s3_host)

    def studio_back():  # depuis le studio (bouton « Retour », ou monde filmé)
        if current["page"] == "promo3d":
            show("promotk")
        else:
            studio_leave()

    def studio_poll():
        if studio["on"] and panel.state == "error":
            studio_leave()
            if current["page"] == "promo3d":
                show("promotk")
            toast("Le studio 3D n'a pas pu s'ouvrir : " + (panel.detail or "réessaie"))
        root.after(500, studio_poll)
    studio_poll()
    web_poll()

    # ================= Promo : page du logiciel (sans navigateur), voir mf_promo_gui
    import types
    import mf_promo_gui as PG
    on_close = []
    pg_ctx = types.SimpleNamespace(
        tk=tk, root=root, page=page, Btn=Btn, card=card, label=label, entry=entry, scroll_area=scroll_area, Bar=Bar, toast=toast,
        PLAYER=PLAYER, filedialog=filedialog, messagebox=messagebox, on_show=on_show, on_close=on_close, open_path=_open_path, open_studio3d=open_studio3d,
        colors={"BG": BG, "PANEL": PANEL, "PANEL2": PANEL2, "PANEL3": PANEL3, "FG": FG, "MUTED": MUTED, "FAINT": FAINT,
                "ACCENT": ACCENT, "LINE": LINE, "FONT": FONT, "MONO": MONO})
    PG.build(pg_ctx)
    # l'ancienne page Promo (Tk) reste en secours : sans Windows, ou si le site ne s'ouvre pas ici
    pages["promotk"] = pages.pop("promo")
    on_show["promotk"] = on_show.pop("promo")

    # ================= Promo : le studio Promo du site (même interface que le site et l'appli),
    # rangé dans le logiciel. Tout passe par le pont : tes projets FL, tes fichiers, les paroles
    # (Whisper du PC) et la vidéo, créée par le PC et rangée dans ton dossier Promo.
    pw_outer = tk.Frame(body, bg=BG)
    pages["promo"] = (pw_outer, "Promo", "")
    pw_host = tk.Frame(pw_outer, bg=BG, highlightthickness=0)
    pw_host.pack(fill="both", expand=True)
    pw_msg = tk.Frame(pw_host, bg=BG)
    tk.Label(pw_msg, image=ico("sparkles", 24, "accent"), bg=BG).pack(pady=(0, 12))
    pw_title = label(pw_msg, "Ouverture du studio Promo…", 15, bold=True)
    pw_title.pack()
    pw_sub = tk.Label(pw_msg, text="", bg=BG, fg=MUTED, font=(FONT, 10), wraplength=520, justify="center")
    pw_sub.pack(pady=(6, 14))
    pw_btns = tk.Frame(pw_msg, bg=BG)
    pw_btns.pack()
    pw_host.bind("<Configure>", lambda e: panel.resize(e.width, e.height) if pweb["on"] else None)
    pw_seen = {"v": None}

    def pw_show_msg(state, detail=""):
        if (state, detail) == pw_seen["v"]:
            return
        pw_seen["v"] = (state, detail)
        for c in pw_btns.winfo_children():
            c.destroy()
        if state == "ready":
            pw_msg.place_forget()
            return
        if state == "error":
            pw_title.configure(text="Le studio Promo n'a pas pu s'ouvrir ici")
            pw_sub.configure(text=(f"Raison : {detail}. " if detail else "") + "Tu peux réessayer, ou utiliser l'ancienne page Promo.")
            Btn(pw_btns, "Réessayer", lambda: (pw_seen.update(v=None), promo_web_open()), kind="primary").pack(side="left", padx=4)
        else:
            pw_title.configure(text="Ouverture du studio Promo…")
            pw_sub.configure(text="La même Promo que sur le site et l'appli, avec la puissance de ton PC.")
        Btn(pw_btns, "Ancienne page Promo", lambda: show("promotk")).pack(side="left", padx=4)
        pw_msg.place(relx=0.5, rely=0.42, anchor="center")
        pw_msg.lift()

    def pw_leave():
        pweb["on"] = pweb["placed"] = False
        if panel.alive():
            panel.move_to(web_host.winfo_id(), body_size())
    pweb["leave"] = pw_leave

    def pw_place():  # la fenêtre du site arrive dans la page Promo, sur la vue Promo du site
        if panel.alive():
            panel.move_to(pw_host.winfo_id(), body_size())
            pweb["placed"] = True
            panel.open_view("promo")
            root.after(200, panel.focus)

    def promo_web_open():
        if not E.WINDOWS:
            root.after(0, lambda: show("promotk"))
            return
        pweb["on"], pweb["placed"] = True, False
        panel.service.want_view = "promo"  # page encore en chargement : le site l'ouvre en arrivant
        if panel.alive():
            pw_place()
        else:
            web_start(host=pw_host)

    def pw_poll():
        if pweb["on"]:
            st_ = panel.state
            if st_ == "ready" and not pweb["placed"]:
                pw_place()  # chargée pendant que la Promo était affichée (ou navigateur relancé)
            elif st_ == "idle":  # navigateur fermé : relancé ici
                web_start(host=pw_host)
            pw_show_msg("ready" if (st_ == "ready" and panel.alive()) else "error" if st_ == "error" else "loading", panel.detail if st_ == "error" else "")
        root.after(300, pw_poll)
    pw_poll()
    on_show["promo"] = promo_web_open
    root._pw_host = pw_host  # (test : la fenêtre du site doit se ranger dans la page Promo)

    def in_tk(fn):  # appelé par le fil du pont : exécuté dans le fil de Tk
        ui_q.put((fn, {}, threading.Event()))

    def w3d_done(v):  # monde 3D filmé : retour à ta Promo, avec ce visuel choisi
        def go():
            studio_back()
            if getattr(pg_ctx, "w3d_done", None):
                pg_ctx.w3d_done(v)
        in_tk(go)
    panel.service.on_w3d = w3d_done
    panel.service.on_w3d_back = lambda: in_tk(studio_back)

    # ================= Accueil
    home = page("home", "File d'attente", "Les prods envoyées depuis Melofinds Web : celle qui arrive, celles qui attendent, "
                                          "et les dernières reçues (en .wav, dans ton dossier des projets).")
    dl = card(home)
    dl.pack(fill="x", pady=(0, 14))
    dl_top = tk.Frame(dl, bg=PANEL)
    dl_top.pack(fill="x")
    label(dl_top, "TÉLÉCHARGEMENT", 8, FAINT, bold=True).pack(side="left")
    dl_queue = label(dl_top, "", 9, ACCENT, bold=True)
    dl_queue.pack(side="right")
    dl_title = label(dl, "Aucun téléchargement en cours", 13, bold=True, wrap=680)
    dl_title.pack(anchor="w", pady=(8, 2))
    dl_stage = label(dl, "Les prods envoyées depuis ton téléphone s'affichent ici pendant qu'elles arrivent.", 10, MUTED, wrap=680)
    dl_stage.pack(anchor="w")
    dl_barrow = tk.Frame(dl, bg=PANEL)
    dl_bar = Bar(dl_barrow)
    dl_bar.pack(side="left", fill="x", expand=True, pady=(12, 0))
    dl_pct = label(dl_barrow, "", 10, FG, bold=True, mono=True)
    dl_pct.pack(side="left", padx=(12, 0), pady=(10, 0))

    waitc = card(home, pady=12)
    waitc.pack(fill="x", pady=(0, 14))
    label(waitc, "EN ATTENTE", 8, FAINT, bold=True).pack(anchor="w")
    wait_box = tk.Frame(waitc, bg=PANEL)
    wait_box.pack(fill="x", pady=(6, 0))
    wait_state = {"sig": None}


    def fill_wait(items):
        if items == wait_state["sig"]:
            return
        wait_state["sig"] = items
        for w in wait_box.winfo_children():
            w.destroy()
        if not items:
            label(wait_box, "Rien en attente. Les prods envoyées pendant qu'une autre arrive s'affichent ici.", 10, MUTED, wrap=680).pack(anchor="w")
            return
        for n, t in enumerate(items[:12], 1):
            r = tk.Frame(wait_box, bg=PANEL)
            r.pack(fill="x", pady=2)
            label(r, f"{n}", 9, FAINT, mono=True).pack(side="left", padx=(0, 10))
            label(r, t, 10, FG).pack(side="left")
        if len(items) > 12:
            label(wait_box, f"+ {len(items) - 12} autres", 9, FAINT).pack(anchor="w", pady=(4, 0))
    fill_wait([])

    recent = card(home, pady=12)
    recent.pack(fill="both", expand=True)
    rh = tk.Frame(recent, bg=PANEL)
    rh.pack(fill="x", pady=(0, 6))
    label(rh, "Dernières prods reçues", 11, bold=True).pack(side="left")
    Btn(rh, "Voir mes projets FL →", kind="subtle", command=lambda: show("prods"), padx=0).pack(side="right")
    hist = ttk.Treeview(recent, columns=("ok", "prod", "quand"), show="", height=7, selectmode="none")
    hist.column("ok", width=34, anchor="center", stretch=False)
    hist.column("prod", width=560)
    hist.column("quand", width=120, anchor="e", stretch=False)
    hist.tag_configure("err", foreground=RED)
    hist.tag_configure("ok", foreground=FG)
    hist.pack(fill="both", expand=True)
    hist_rows = {}  # ligne → (titre, détail complet) : un clic sur une erreur l'affiche en entier

    def hist_click(e):
        row = hist.identify_row(e.y)
        if row in hist_rows:
            t, detail = hist_rows[row]
            messagebox.showinfo("Erreur de téléchargement", f"{t}\n\n{detail}\n\n{error_help(detail)}")
    hist.bind("<Button-1>", hist_click)

    fdir_var = tk.StringVar()

    # ================= Mes projets FL
    prods = page("prods", "Mes projets FL", "Chaque prod reçue arrive dans son propre dossier de projet, avec son projet FL. "
                                            "Double-clic pour ouvrir dans FL.")
    fold = tk.Frame(prods, bg=BG)
    fold.pack(fill="x", pady=(0, 10))
    fold_lbl = label(fold, "", 9, FAINT, mono=True)
    fold_lbl.pack(side="left")

    def change_proj_dir():
        """Le seul dossier : chaque prod reçue y arrive dans son dossier de projet."""
        p = filedialog.askdirectory(title="Ton dossier des projets", initialdir=FM.settings()["dossier"], parent=root)
        if not p:
            return
        Path(p).mkdir(parents=True, exist_ok=True)
        cfg = C.load_config()
        fm = FM.settings(cfg)
        fm["dossier"] = cfg["dossier"] = str(Path(p))
        cfg["flmake"] = fm
        C.save_config(cfg)
        fdir_var.set(str(Path(p)))
        load_prods(force=True)
        toast("Dossier des projets changé : les prochaines prods arriveront là, chacune dans son dossier.")
    Btn(fold, "Changer…", change_proj_dir, kind="subtle", padx=8, pady=0).pack(side="left", padx=(8, 0))
    Btn(fold, "Ouvrir", lambda: _open_path(FM.settings()["dossier"]), kind="subtle", padx=0, pady=0).pack(side="left")

    bar = tk.Frame(prods, bg=BG)
    bar.pack(fill="x", pady=(0, 12))
    q_var = tk.StringVar()
    q = entry(bar, q_var, width=32)
    q.pack(side="left", ipady=6)
    q_hint = label(q, "", 10, FAINT)
    filt = {"v": "all"}
    seg = tk.Frame(bar, bg=PANEL2, padx=3, pady=3)
    seg.pack(side="left", padx=12)
    seg_btns = {}
    for k, txt in (("all", "Tous"), ("fav", "★ Favoris")):
        b = tk.Label(seg, text=txt, bg=PANEL2, fg=MUTED, font=(FONT, 9, "bold"), padx=12, pady=5, cursor="hand2")
        b.pack(side="left")
        b.bind("<Button-1>", lambda e, k=k: (filt.update(v=k), paint_seg(), fill_prods()))
        seg_btns[k] = b

    def paint_seg():
        for k, b in seg_btns.items():
            b.configure(bg=PANEL3 if filt["v"] == k else PANEL2, fg=FG if filt["v"] == k else MUTED)
    paint_seg()
    count_lbl = label(bar, "", 9, FAINT)
    count_lbl.pack(side="right")

    gridwrap = tk.Frame(prods, bg=BG)
    gridwrap.pack(fill="both", expand=True)
    gbody = scroll_area(gridwrap)
    grid = tk.Frame(gbody, bg=BG)
    grid.pack(fill="both", expand=True)
    empty_lbl = label(gridwrap, "", 10, MUTED, wrap=600)

    acts = tk.Frame(prods, bg=BG)
    acts.pack(fill="x", pady=(12, 0))
    a_open = Btn(acts, "Ouvrir dans FL", kind="primary")
    a_ren = Btn(acts, "Renommer")
    a_kb = Btn(acts, "Clé / BPM")
    a_style = Btn(acts, "Icône et couleur")
    a_dir = Btn(acts, "Dossier")
    a_play = Btn(acts, "Sons")
    for b in (a_play, a_dir, a_style, a_kb, a_ren, a_open):  # les boutons d'abord : jamais coupés
        b.pack(side="right", padx=(8, 0))
    sel_lbl = label(acts, "Choisis un projet.", 10, MUTED)
    sel_lbl.pack(side="left", fill="x", expand=True)

    lib = {"items": [], "by_id": {}, "sig": None, "shown": []}
    sel = {"id": None}
    cards = {}
    lay = {"cols": 0}
    CARD_W = 218

    def selected():
        return lib["by_id"].get(sel["id"])

    def ncols():
        w = gbody.winfo_width() or grid.winfo_width() or 760
        return max(1, (w - 8) // (CARD_W + 14))

    def icon_tile(parent, color, icon, size=42, bg=PANEL):
        cv = tk.Canvas(parent, width=size, height=size, bg=bg, highlightthickness=0)
        r = size // 4
        tint = blend(color, bg, 0.24)
        cv.create_rectangle(r, 0, size - r, size, fill=tint, outline="")
        cv.create_rectangle(0, r, size, size - r, fill=tint, outline="")
        for x, y in ((0, 0), (size - 2 * r, 0), (0, size - 2 * r), (size - 2 * r, size - 2 * r)):
            cv.create_oval(x, y, x + 2 * r, y + 2 * r, fill=tint, outline="")
        cv.create_text(size / 2, size / 2 + 1, text=icon, fill=color, font=(SYMB, int(size * 0.42)))
        return cv

    # --- Glisser-déposer, comme les icônes du bureau de Windows : la carte suit la souris
    # et les autres se poussent pour lui faire de la place ; on lâche, c'est rangé.
    drag = {"src": None, "x": 0, "y": 0, "on": False, "ghost": None, "order": None}
    gcanvas = gbody.master

    def card_at(x, y):
        w = root.winfo_containing(x, y)
        while w is not None:
            cid = getattr(w, "_mf_card", None)
            if cid:
                return cid
            w = getattr(w, "master", None)
        return None

    def drag_start(e, it):
        drag.update(src=it.id, x=e.x_root, y=e.y_root, on=False, order=None)

    def make_ghost(it):
        g = tk.Toplevel(root)
        g.overrideredirect(True)
        try:
            g.attributes("-alpha", 0.88)
            g.attributes("-topmost", True)
        except tk.TclError:
            pass
        color = it.extra.get("color", ACCENT2)
        f = tk.Frame(g, bg=PANEL, highlightthickness=2, highlightbackground=color, padx=10, pady=8)
        f.pack()
        icon_tile(f, color, it.extra.get("icon", "♪"), 34, PANEL).pack(side="left")
        tk.Label(f, text=it.title[:30], bg=PANEL, fg=FG, font=(FONT, 10, "bold")).pack(side="left", padx=(10, 4))
        return g

    def drag_move(e):
        src = drag["src"]
        if not src or src not in cards:
            return
        if not drag["on"]:
            if abs(e.x_root - drag["x"]) + abs(e.y_root - drag["y"]) < 10:
                return
            drag.update(on=True, order=list(lib["shown"]), ghost=make_ghost(lib["by_id"][src]))
            root.configure(cursor="fleur")
            frame_card(src, state="drag")
        drag["ghost"].geometry(f"+{e.x_root + 16}+{e.y_root + 12}")
        top, bottom = gcanvas.winfo_rooty(), gcanvas.winfo_rooty() + gcanvas.winfo_height()
        if e.y_root < top + 40:
            gcanvas.yview_scroll(-1, "units")
        elif e.y_root > bottom - 40:
            gcanvas.yview_scroll(1, "units")
        tgt = card_at(e.x_root, e.y_root)
        if not tgt or tgt == src or tgt not in cards:
            return
        c = cards[tgt]
        after = e.x_root > c.winfo_rootx() + c.winfo_width() / 2  # moitié droite : après
        order = [x for x in drag["order"] if x != src]
        order.insert(order.index(tgt) + (1 if after else 0), src)
        if order != drag["order"]:
            drag["order"] = order
            lib["shown"] = order
            for idx, cid in enumerate(order):
                place(cid, idx)

    def drag_end(e):
        src, was, order, ghost = drag["src"], drag["on"], drag["order"], drag["ghost"]
        drag.update(src=None, on=False, order=None, ghost=None)
        if not was:
            return
        if ghost:
            ghost.destroy()
        root.configure(cursor="")
        frame_card(src)
        if order:
            L.reorder(order)
            load_prods(force=True)
            toast("Projet rangé · ton ordre est gardé")

    def frame_card(cid, state=None):
        c = cards.get(cid)
        it = lib["by_id"].get(cid)
        if not c or not it or not c.winfo_exists():
            return
        color = it.extra.get("color", ACCENT2)
        if state == "drag":  # sa place pendant le déplacement : un cadre en pointillés
            c.configure(highlightthickness=3, highlightbackground=ACCENT)
        else:
            on = sel["id"] == cid
            c.configure(highlightthickness=3 if on else 2, highlightbackground=color if on else blend(color, PANEL, 0.55))

    def bind_all_children(w, it):
        w.bind("<ButtonPress-1>", lambda e, i=it: (drag_start(e, i), select(i.id)), add="+")
        w.bind("<B1-Motion>", drag_move, add="+")
        w.bind("<ButtonRelease-1>", drag_end, add="+")
        w.bind("<Double-1>", lambda e, i=it: do_open(i))
        w.bind("<Button-3>", lambda e, i=it: (select(i.id), menu.tk_popup(e.x_root, e.y_root)))
        for ch in w.winfo_children():
            bind_all_children(ch, it)

    def open_video(it):
        it = it or selected()
        vid = it.extra.get("yt") if it else None
        if vid:
            open_url(f"{C.YT_URL}{vid}")
            toast("Vidéo ouverte dans Chrome")
        elif it:
            toast("Pas de vidéo YouTube : ce projet ne vient pas d'une prod envoyée depuis l'app")

    # --- Lecteur de chaque carte : le son principal (dernière version, sinon l'instru, sinon
    # ton dernier export), barre de lecture, et ▾ pour les autres versions.
    choice = {}          # projet → son choisi dans son lecteur
    opened = set()       # projets dont la liste des versions est ouverte
    pw = {}              # projet → widgets de son lecteur

    def refresh_players():
        for cid, w in list(pw.items()):
            if not w["btn"].winfo_exists():
                pw.pop(cid, None)
                continue
            on = PLAYER.is_(w["path"])
            playing = on and PLAYER.mode() == "playing"
            w["btn"].configure(text="❚❚" if playing else "▶")
            if not on:
                w["bar"].delete("all")
                w["tm"].configure(text=w["dur"])

    def tick_player():
        try:
            if PLAYER.path:
                pos, length, mode = PLAYER.position(), PLAYER.length, PLAYER.mode()
                if mode == "stopped" and length and pos >= length - 250:
                    PLAYER.stop()
                    refresh_players()
                for w in pw.values():
                    if PLAYER.is_(w["path"]) and w["bar"].winfo_exists():
                        bw = w["bar"].winfo_width()
                        w["bar"].delete("all")
                        if length:
                            w["bar"].create_rectangle(0, 0, bw * pos / length, 6, fill=w["color"], width=0)
                        w["tm"].configure(text=f"{_mmss(pos / 1000)} / {_mmss(length / 1000)}")
        finally:
            root.after(250, tick_player)

    def rebuild_card(cid):
        it = lib["by_id"].get(cid)
        if not it or cid not in cards:
            return
        cards[cid].destroy()
        cards[cid] = make_card(it)
        if cid in lib["shown"]:
            place(cid, lib["shown"].index(cid))

    def player_box(parent, it, files, color):
        mine = [f for f in files if f["kind"] != "fl"]
        if not mine:
            return None
        cur = next((f for f in mine if f["id"] == choice.get(it.id)), None) or next((f for f in mine if f.get("main")), mine[0])
        box = tk.Frame(parent, bg=PANEL2, highlightthickness=1, highlightbackground=blend(color, PANEL2, 0.45), padx=8, pady=7)
        row = tk.Frame(box, bg=PANEL2)
        row.pack(fill="x")
        btn = tk.Label(row, text="▶", bg=color, fg=BG, font=(SYMB, 9, "bold"), width=3, cursor="hand2")
        btn.pack(side="left")
        btn.bind("<Enter>", lambda e: fade([btn], blend("#ffffff", color, 0.25), 110))
        btn.bind("<Leave>", lambda e: fade([btn], color, 180))
        tag = "INSTRU" if cur["instru"] else cur["label"].upper() if cur["label"] else "MIX"
        tk.Label(row, text=tag, bg=PANEL2, fg=GREEN if cur["instru"] else ACCENT if cur["label"] else MUTED,
                 font=(MONO, 7, "bold")).pack(side="left", padx=(7, 4))
        name = L.parse_name(cur["name"])[0] or cur["name"]
        tk.Label(row, text=name if len(name) <= 16 else name[:15] + "…", bg=PANEL2, fg=FG, font=(FONT, 9), anchor="w").pack(side="left", fill="x", expand=True)
        others = [f for f in mine if f["id"] != cur["id"]]
        nfl = sum(1 for f in files if f["kind"] == "fl")
        arrow = None
        if others or nfl:
            arrow = tk.Label(row, text="▴" if it.id in opened else "▾", bg=PANEL2, fg=MUTED, font=(SYMB, 11), cursor="hand2")
            arrow.pack(side="right")
        bar = tk.Canvas(box, height=6, bg=PANEL3, highlightthickness=0, cursor="hand2")
        bar.pack(fill="x", pady=(7, 1))
        dur = L._duration(cur["path"])
        tm = tk.Label(box, text=_mmss(dur) if dur else "", bg=PANEL2, fg=FAINT, font=(MONO, 7))
        tm.pack(anchor="e")
        picks = []
        if it.id in opened:
            lst = tk.Frame(box, bg=PANEL2)
            lst.pack(fill="x", pady=(4, 0))
            for f in others[:14]:
                r = tk.Frame(lst, bg=PANEL2, cursor="hand2")
                r.pack(fill="x", pady=1)
                t = "INSTRU" if f["instru"] else f["label"].upper() if f["label"] else "MIX"
                a1 = tk.Label(r, text="▶", bg=PANEL2, fg=MUTED, font=(SYMB, 8))
                a1.pack(side="left")
                a2 = tk.Label(r, text=t, bg=PANEL2, fg=ACCENT if f["label"] else MUTED, font=(MONO, 7, "bold"))
                a2.pack(side="left", padx=(4, 4))
                nm = L.parse_name(f["name"])[0] or f["name"]
                a3 = tk.Label(r, text=nm if len(nm) <= 18 else nm[:17] + "…", bg=PANEL2, fg=FG, font=(FONT, 8), anchor="w")
                a3.pack(side="left", fill="x", expand=True)
                picks += [(w_, f) for w_ in (r, a1, a2, a3)]
            if nfl:
                more = tk.Label(lst, text=f"+ {nfl} son{'s' if nfl > 1 else ''} créé{'s' if nfl > 1 else ''} par FL", bg=PANEL2, fg=FAINT,
                                font=(FONT, 8), cursor="hand2", anchor="w")
                more.pack(fill="x", pady=(3, 0))
                picks.append((more, None))
        pw[it.id] = {"btn": btn, "bar": bar, "tm": tm, "path": str(cur["path"]), "color": color, "dur": _mmss(dur) if dur else ""}

        def toggle(_e=None, path=str(cur["path"])):
            if PLAYER.is_(path):
                PLAYER.toggle()
            else:
                PLAYER.play(path)
            pulse(btn, "#ffffff", color, 320)
            refresh_players()
            return "break"

        def seek(e, path=str(cur["path"])):
            if not PLAYER.is_(path):
                PLAYER.play(path)
            PLAYER.seek(e.x / max(1, e.widget.winfo_width()))
            refresh_players()
            return "break"

        def flip(_e=None):
            opened.symmetric_difference_update({it.id})
            rebuild_card(it.id)
            return "break"

        def pick(_e=None, f=None):
            if f is None:
                do_play(it)
                return "break"
            choice[it.id] = f["id"]
            opened.discard(it.id)
            PLAYER.play(f["path"])
            rebuild_card(it.id)
            refresh_players()
            return "break"
        handlers = [(btn, toggle), (bar, seek)] + ([(arrow, flip)] if arrow else []) + [(w_, lambda e, f=f: pick(e, f)) for w_, f in picks]
        return box, handlers

    def make_card(it):
        color, icon = it.extra.get("color", ACCENT2), it.extra.get("icon", "♪")
        on = sel["id"] == it.id
        bgc = PANEL
        c = tk.Frame(grid, bg=bgc, highlightthickness=3 if on else 2, highlightbackground=color if on else blend(color, PANEL, 0.55),
                     cursor="hand2", width=CARD_W)
        c._mf_card = it.id
        tk.Frame(c, bg=color, height=5).pack(fill="x")
        inner = tk.Frame(c, bg=bgc, padx=14, pady=12)
        inner.pack(fill="both", expand=True)
        top = tk.Frame(inner, bg=bgc)
        top.pack(fill="x")
        tile = icon_tile(top, color, icon, 44, bgc)
        tile.pack(side="left")
        star = tk.Label(top, text="★" if it.fav else "☆", bg=bgc, fg=AMBER if it.fav else FAINT, font=(SYMB, 14), cursor="hand2")
        star.pack(side="right", anchor="n")
        tk.Label(inner, text=it.title if len(it.title) <= 64 else it.title[:62] + "…", bg=bgc, fg=FG, font=(FONT, 11, "bold"),
                 wraplength=CARD_W - 34, justify="left", anchor="w").pack(fill="x", pady=(10, 6))
        chips = tk.Frame(inner, bg=bgc)
        chips.pack(fill="x")
        tb = it.extra.get("tb") or ()
        for txt, col in ((it.key, TB_BLUE if "key" in tb else FG), (f"{it.bpm} BPM" if it.bpm else "", TB_BLUE if "bpm" in tb else FG),
                         (it.lic, LIC_COLORS.get(it.lic.split(",")[0], AMBER) if it.lic else FG)):
            if txt:
                tk.Label(chips, text=txt, bg=PANEL3 if not on else blend(color, PANEL3, 0.18), fg=col, font=(MONO, 8, "bold"),
                         padx=7, pady=2).pack(side="left", padx=(0, 6))
        dur = it.extra.get("dur")
        if dur:
            tk.Label(chips, text=f"{int(dur) // 60}:{int(dur) % 60:02d}", bg=PANEL3, fg=MUTED, font=(MONO, 8, "bold"),
                     padx=7, pady=2).pack(side="left", padx=(0, 6))
        if not (it.key or it.bpm or it.lic or dur):
            tk.Label(chips, text="—", bg=bgc, fg=FAINT, font=(MONO, 8)).pack(side="left")

        foot = tk.Frame(inner, bg=bgc)
        foot.pack(fill="x", pady=(6, 0))
        tk.Label(foot, text="Projet FL" if it.flp else "Prod seule", bg=bgc, fg=GREEN if it.flp else AMBER, font=(FONT, 8, "bold")).pack(side="left")
        tk.Label(foot, text=_ago(it.date), bg=bgc, fg=FAINT, font=(FONT, 8)).pack(side="right")
        yt = None
        if it.extra.get("yt"):
            yt = tk.Label(inner, text="▶ Voir la vidéo YouTube", bg=bgc, fg="#ff5a52", font=(FONT, 9, "bold"), cursor="hand2", anchor="w")
            yt.pack(fill="x", pady=(6, 0))
        pb = player_box(inner, it, it.extra["audio"] if "audio" in it.extra else L.audio_files(it), color)
        if pb:
            pb[0].pack(fill="x", pady=(10, 0), before=foot)
        else:
            tk.Label(inner, text="Aucun son à écouter", bg=bgc, fg=FAINT, font=(FONT, 9), anchor="w").pack(fill="x", pady=(10, 0), before=foot)
        bind_all_children(c, it)

        def hov(on):  # la bordure s'allume au survol, dans la couleur du projet
            if c.winfo_exists():
                fade([c], color if on or sel["id"] == it.id else blend(color, PANEL, 0.55), 130 if on else 220, "highlightbackground")

        def leave(e):
            try:
                x, y = root.winfo_pointerxy()
                inside = c.winfo_rootx() <= x < c.winfo_rootx() + c.winfo_width() and c.winfo_rooty() <= y < c.winfo_rooty() + c.winfo_height()
            except Exception:
                inside = False
            if not inside:
                hov(False)
        c.bind("<Enter>", lambda e: hov(True), add="+")
        c.bind("<Leave>", leave, add="+")
        if pb:  # le lecteur garde ses clics pour lui (ni sélection, ni déplacement, ni ouverture)
            def quiet(w):
                w.bind("<Button-1>", lambda e: "break")
                w.unbind("<Double-1>")
                w.unbind("<B1-Motion>")
                for ch in w.winfo_children():
                    quiet(ch)
            quiet(pb[0])
            for w_, fn in pb[1]:
                w_.bind("<Button-1>", fn)
        star.bind("<Button-1>", lambda e, i=it: (do_fav(i), "break")[1])
        tile.configure(cursor="hand2")
        tile.bind("<Button-1>", lambda e, i=it: (select(i.id), do_style(i), "break")[2])
        if yt:
            yt.bind("<Button-1>", lambda e, i=it: (open_video(i), "break")[1])
        return c

    def place(cid, idx):
        cols = lay["cols"]
        cards[cid].grid(row=idx // cols, column=idx % cols, padx=6, pady=6, sticky="nsew")

    def relayout(force=False):
        cols = ncols()
        if cols == lay["cols"] and not force:
            return
        lay["cols"] = cols
        for i in range(12):
            grid.columnconfigure(i, weight=1 if i < cols else 0, uniform="c" if i < cols else "")
        for idx, cid in enumerate(lib["shown"]):
            place(cid, idx)
    gbody.bind("<Configure>", lambda e: relayout(), add="+")

    def select(cid):
        """Sélection sans recréer la carte (le double-clic pour ouvrir dans FL marche à coup sûr)."""
        old = sel["id"]
        sel["id"] = cid
        for x in {old, cid}:
            if x:
                frame_card(x)
        update_actions()

    def fill_prods():
        text = q_var.get().strip().lower()
        items = lib["items"]
        shown = [i for i in items if (not text or text in i.name.lower() or text in i.extra.get("instru", "").lower())
                 and (filt["v"] == "all" or i.fav)]
        for c in cards.values():
            c.destroy()
        cards.clear()
        lib["shown"] = [i.id for i in shown]
        if sel["id"] not in lib["by_id"]:
            sel["id"] = None
        for i in shown:
            cards[i.id] = make_card(i)
        relayout(force=True)
        n_fav = sum(1 for i in items if i.fav)
        count_lbl.configure(text=f"{len(shown)} / {len(items)} projet{'s' if len(items) > 1 else ''} · {n_fav} favori{'s' if n_fav > 1 else ''}")
        if not items:
            empty_lbl.configure(text="Aucun projet pour l'instant. Chaque prod envoyée depuis ton téléphone arrivera ici, dans son dossier de projet.")
            empty_lbl.place(relx=0.5, rely=0.4, anchor="center")
        elif not shown:
            empty_lbl.configure(text="Aucun projet ne correspond.")
            empty_lbl.place(relx=0.5, rely=0.4, anchor="center")
        else:
            empty_lbl.place_forget()
        update_actions()
        nav_items["prods"][4].configure(text=str(len(items)) if items else "")

    scan = {"busy": False, "fsig": None, "at": 0.0, "again": False}

    def load_prods(force=False):
        """La liste est lue en arrière-plan (la fenêtre ne se fige jamais), et seulement si le
        dossier a changé (empreinte légère), ou après un changement fait ici (force)."""
        fold_lbl.configure(text=f"Dossier : {FM.settings()['dossier']}")
        try:
            fsig = L.folder_sig()
        except OSError:
            fsig = None
        if not force and fsig == scan["fsig"] and time.time() - scan["at"] < 120:
            return
        if scan["busy"]:
            scan["again"] = scan["again"] or force or fsig != scan["fsig"]
            return
        scan.update(busy=True, fsig=fsig, at=time.time())

        def work():
            try:
                items = L.scan_projects()
                for i in items:  # les sons de chaque projet aussi, ici (jamais pendant l'affichage)
                    try:
                        i.extra["audio"] = L.audio_files(i)
                    except OSError:
                        i.extra["audio"] = []
            except Exception:
                items = []
            root.after(0, lambda: done(items))

        def done(items):
            scan["busy"] = False
            sig = [(i.id, i.name, i.fav, int(i.date), i.extra.get("instru"), i.extra.get("color"), i.extra.get("icon"), bool(i.flp)) for i in items]
            if force or sig != lib["sig"]:
                lib.update(items=items, by_id={i.id: i for i in items}, sig=sig)
                fill_prods()
            if scan["again"]:
                scan["again"] = False
                load_prods(force=True)
        threading.Thread(target=work, daemon=True).start()

    def update_actions():
        it = selected()
        for b in (a_open, a_ren, a_style, a_dir, a_play):
            b.set(enabled=bool(it))
        if not it:
            sel_lbl.configure(text="Double-clic : ouvrir dans FL")
            return
        a_open.set(text="Ouvrir dans FL" if it.flp else ("Créer le projet FL" if FM.settings()["template"] else "Ouvrir la prod"))
        ip = it.extra.get("instru_path")
        a_play.set(enabled=bool((ip and Path(ip).is_file()) or it.folder))
        files = it.extra.get("files")
        sel_lbl.configure(text=f"{it.title[:28]}" + (f"  ·  {files} fichier{'s' if files > 1 else ''}" if files else ""))

    def do_open(it=None):
        it = it or selected()
        if not it:
            return
        try:
            toast(L.open_item(it), 7000)
        except (OSError, FM.FlpError, L.LibError) as e:
            toast(f"Impossible d'ouvrir : {e}")
        load_prods(force=True)

    def do_fav(it=None):
        it = it or selected()
        if it:
            L.toggle_fav(it)
            load_prods(force=True)

    def do_dir():
        it = selected()
        if it:
            _open_path(it.folder or it.flp.parent)

    playing = {"path": None, "after": None}

    def stop_sound():
        playing["path"] = None
        PLAYER.stop()
        refresh_players()

    def play_sound(path):
        """Joue le son ici (lecteur de Windows : .wav, .mp3…)."""
        ok = PLAYER.play(path)
        playing["path"] = PLAYER.path
        refresh_players()
        return ok

    def do_play(it=None):
        """Sons du projet : l'instru, les versions (0.1, 1.3.3…) dans l'ordre, les autres sons."""
        it = it or selected()
        if not it:
            return
        files = L.audio_files(it)
        dlg, f = dialog("Sons du projet")
        head = tk.Frame(f, bg=PANEL)
        head.pack(fill="x")
        icon_tile(head, it.extra.get("color", L.PALETTE[0]), it.extra.get("icon", L.ICONS[0]), 44).pack(side="left")
        hx = tk.Frame(head, bg=PANEL)
        hx.pack(side="left", padx=12)
        label(hx, it.title[:60], 13, bold=True, wrap=420).pack(anchor="w")
        files = [x for x in files if x["kind"] != "fl"] + [x for x in files if x["kind"] == "fl"]
        nv = sum(1 for x in files if x["ver"])
        label(hx, f"{len(files)} son{'s' if len(files) > 1 else ''}" + (f" · {nv} version{'s' if nv > 1 else ''}, de la plus ancienne à la plus récente" if nv else ""),
              9, MUTED).pack(anchor="w")
        box = tk.Frame(f, bg=PANEL)
        box.pack(fill="both", pady=(14, 0))
        rows = {}

        def paint():
            for pth, (btn, row) in rows.items():
                on = playing["path"] == pth
                btn.configure(text="■" if on else "▶", fg=BG if on else FG, bg=ACCENT if on else PANEL3)
                row.configure(highlightbackground=ACCENT2 if on else LINE)

        def toggle(pth):
            if playing["path"] == pth:
                stop_sound()
            else:
                play_sound(pth)
            paint()
        if not files:
            label(box, "Aucun son dans ce projet.", 10, MUTED).pack(anchor="w")
        fl_head = False
        for x in files:
            if x["kind"] == "fl" and not fl_head:
                fl_head = True
                label(box, "CRÉÉS PAR FL · enregistrements, rendus, samples", 8, FAINT, bold=True).pack(anchor="w", pady=(10, 2))
            pth = str(x["path"])
            row = tk.Frame(box, bg=PANEL2, highlightthickness=1, highlightbackground=LINE, padx=10, pady=7)
            row.pack(fill="x", pady=3)
            btn = tk.Label(row, text="▶", bg=PANEL3, fg=FG, font=(SYMB, 11), width=3, cursor="hand2")
            btn.pack(side="left")
            btn.bind("<Button-1>", lambda e, p=pth: toggle(p))
            tag = "INSTRU" if x["instru"] else x["label"].upper() if x["ver"] else x["ext"].upper()
            tcol = GREEN if x["instru"] else ACCENT if x["ver"] else FAINT
            tk.Label(row, text=tag, bg=PANEL2, fg=tcol, font=(MONO, 8, "bold"), width=9).pack(side="left", padx=(10, 6))
            label(row, x["name"][:70], 10, FG).pack(side="left")
            if x.get("latest"):
                tk.Label(row, text="DERNIÈRE", bg=blend(ACCENT, PANEL2, 0.25), fg=ACCENT, font=(MONO, 7, "bold"), padx=5).pack(side="left", padx=8)
            o = tk.Label(row, text="Ouvrir", bg=PANEL2, fg=MUTED, font=(FONT, 9), cursor="hand2")
            o.pack(side="right")
            o.bind("<Button-1>", lambda e, p=pth: (stop_sound(), paint(), _open_path(p)))
            rows[pth] = (btn, row)
        foot = tk.Frame(f, bg=PANEL)
        foot.pack(fill="x", pady=(14, 0))
        label(foot, "▶ joue le son ici (.wav, .mp3…), ■ l'arrête.", 8, FAINT).pack(side="left")

        def close():
            stop_sound()
            dlg.destroy()
        Btn(foot, "Fermer", close).pack(side="right")
        dlg.protocol("WM_DELETE_WINDOW", close)
        dlg.bind("<Escape>", lambda _e: close())
        dlg.update_idletasks()
        dlg.geometry(f"+{root.winfo_rootx() + 200}+{root.winfo_rooty() + 90}")

    def dialog(title):
        dlg = tk.Toplevel(root, bg=PANEL)
        dlg.title(title)
        dlg.transient(root)
        dlg.resizable(False, False)
        f = tk.Frame(dlg, bg=PANEL, padx=24, pady=20)
        f.pack(fill="both", expand=True)
        return dlg, f

    def show_dialog(dlg):
        dlg.update_idletasks()
        dlg.geometry(f"+{root.winfo_rootx() + 240}+{root.winfo_rooty() + 110}")
        dlg.grab_set()

    def do_style(it=None):
        it = it or selected()
        if not it:
            return
        dlg, f = dialog("Icône et couleur")
        st = {"color": it.extra.get("color", L.PALETTE[0]), "icon": it.extra.get("icon", L.ICONS[0])}
        head = tk.Frame(f, bg=PANEL)
        head.pack(fill="x")
        prev = tk.Frame(head, bg=PANEL)
        prev.pack(side="left")
        label(head, it.title[:50], 13, bold=True, wrap=360).pack(side="left", padx=14)
        label(f, "COULEUR", 8, FAINT, bold=True).pack(anchor="w", pady=(18, 6))
        sw = tk.Frame(f, bg=PANEL)
        sw.pack(anchor="w")
        label(f, "ICÔNE", 8, FAINT, bold=True).pack(anchor="w", pady=(16, 6))
        ig = tk.Frame(f, bg=PANEL)
        ig.pack(anchor="w")
        swatches, icons = {}, {}

        def redraw():
            for w in prev.winfo_children():
                w.destroy()
            icon_tile(prev, st["color"], st["icon"], 58).pack()
            for c, cv in swatches.items():
                cv.delete("all")
                if c == st["color"]:
                    cv.create_oval(1, 1, 29, 29, outline=FG, width=2)
                cv.create_oval(5, 5, 25, 25, fill=c, outline="")
            for ic, lb in icons.items():
                lb.configure(bg=blend(st["color"], PANEL, 0.28) if ic == st["icon"] else PANEL2,
                             fg=st["color"] if ic == st["icon"] else MUTED)

        for c in L.PALETTE:
            cv = tk.Canvas(sw, width=30, height=30, bg=PANEL, highlightthickness=0, cursor="hand2")
            cv.pack(side="left", padx=2)
            cv.bind("<Button-1>", lambda e, c=c: (st.update(color=c), redraw()))
            swatches[c] = cv
        for n, ic in enumerate(L.ICONS):
            lb = tk.Label(ig, text=ic, font=(SYMB, 15), width=2, bg=PANEL2, fg=MUTED, cursor="hand2", pady=4)
            lb.grid(row=n // 10, column=n % 10, padx=2, pady=2)
            lb.bind("<Button-1>", lambda e, ic=ic: (st.update(icon=ic), redraw()))
            icons[ic] = lb
        redraw()
        row = tk.Frame(f, bg=PANEL)
        row.pack(fill="x", pady=(20, 0))

        def save():
            L.set_style(it, st["color"], st["icon"])
            dlg.destroy()
            load_prods(force=True)

        def reset():
            L.set_style(it, None, None)
            dlg.destroy()
            load_prods(force=True)
        Btn(row, "Enregistrer", save, kind="primary").pack(side="right")
        Btn(row, "Annuler", dlg.destroy).pack(side="right", padx=8)
        Btn(row, "Par défaut", reset, kind="subtle", padx=0).pack(side="left")
        dlg.bind("<Escape>", lambda _e: dlg.destroy())
        dlg.bind("<Return>", lambda _e: save())
        show_dialog(dlg)

    def do_rename():
        it = selected()
        if not it:
            return
        dlg, f = dialog("Renommer le projet")
        label(f, "Renommer le projet", 14, bold=True).pack(anchor="w")
        label(f, "Le dossier du projet et tous les fichiers qui portent son nom (prod, projet, sauvegardes, exports) prennent le "
                 "nouveau nom ; les chemins enregistrés dans les projets FL suivent. La clé et le BPM restent.", 9, MUTED, wrap=460).pack(anchor="w", pady=(4, 14))
        v = tk.StringVar(value=it.title)
        e = entry(f, v, width=56)
        e.pack(fill="x", ipady=7)
        preview = label(f, "", 9, ACCENT, mono=True, wrap=460)
        preview.pack(anchor="w", pady=(10, 0))
        what = label(f, "", 9, MUTED, wrap=460)
        what.pack(anchor="w", pady=(4, 0))
        err = label(f, "", 9, RED, wrap=460)
        err.pack(anchor="w", pady=(6, 0))

        def upd(*_):
            try:
                plan = L.rename_plan(it, v.get())
            except L.LibError as ex:
                preview.configure(text="")
                what.configure(text=str(ex))
                return
            preview.configure(text=plan["new"])
            n = len(plan["files"])
            what.configure(text=f"Renommé : le dossier et {n} fichier{'s' if n > 1 else ''}" if plan["folder"] else "Renommé : le projet")
        v.trace_add("write", upd)
        upd()
        row = tk.Frame(f, bg=PANEL)
        row.pack(fill="x", pady=(16, 0))

        def ok():
            try:
                new = L.rename(it, v.get())
            except L.LibError as ex:
                err.configure(text=str(ex))
                return
            dlg.destroy()
            toast(f"Projet renommé : {new}")
            sel["id"] = f"p:{new.lower()}"
            load_prods(force=True)
        Btn(row, "Renommer", ok, kind="primary").pack(side="right")
        Btn(row, "Annuler", dlg.destroy).pack(side="right", padx=8)
        e.focus_set()
        e.select_range(0, "end")
        e.bind("<Return>", lambda _e: ok())
        e.bind("<Escape>", lambda _e: dlg.destroy())
        show_dialog(dlg)

    NOTES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
    FLATS = {"Db": "C#", "Eb": "D#", "Gb": "F#", "Ab": "G#", "Bb": "A#"}

    def do_keybpm(it=None):
        """Clé / BPM d'un projet : Re-Tunebat (le site analyse le fichier de l'instru), Tunebat dans
        ton navigateur (tu glisses le fichier toi-même), ou à la main ; appliqué partout (noms, tempo
        du projet FL, Graillon sur la nouvelle clé)."""
        it = it or selected()
        if not it:
            return
        wav = L.instru_of(it)
        cur_note, cur_mode = FM.split_key(it.key) if it.key else ("", "")
        st = {"note": FLATS.get(cur_note, cur_note), "mode": cur_mode or "min", "src": None, "busy": False}
        dlg, f = dialog("Clé / BPM")
        label(f, "Clé et BPM", 14, bold=True).pack(anchor="w")
        label(f, it.title[:70], 10, MUTED).pack(anchor="w", pady=(2, 0))
        now = f"Actuellement : {it.key or 'clé inconnue'}, {f'{it.bpm} BPM' if it.bpm else 'BPM inconnu'}" + (
            " (trouvés par une analyse)" if it.extra.get("tb") else "")
        label(f, now, 9, FAINT).pack(anchor="w", pady=(2, 12))
        # --- Tunebat
        tb = tk.Frame(f, bg=PANEL)
        tb.pack(fill="x")
        b_auto = Btn(tb, "Re-Tunebat", kind="primary")
        b_auto.pack(side="left")
        b_mine = Btn(tb, "Tunebat dans mon navigateur")
        b_mine.pack(side="left", padx=8)
        info = label(f, "Re-Tunebat : Tunebat Analyzer écoute le fichier de l'instru (comme quand tu le glisses sur le site). "
                        "S'il demande « je ne suis pas un robot » et bloque : « Tunebat dans mon navigateur », glisse le fichier, "
                        "puis écris ici ce qu'il trouve.", 9, MUTED, wrap=470)
        info.pack(anchor="w", pady=(8, 12))
        # --- clé
        label(f, "CLÉ", 8, FAINT, bold=True).pack(anchor="w")
        nrow = tk.Frame(f, bg=PANEL)
        nrow.pack(anchor="w", pady=(4, 4))
        mrow = tk.Frame(f, bg=PANEL)
        mrow.pack(anchor="w", pady=(0, 10))
        chips = {}

        def paint():
            for k, w in chips.items():
                on = (k[0] == "n" and k[1] == st["note"]) or (k[0] == "m" and k[1] == st["mode"])
                w.configure(bg=ACCENT if on else PANEL3, fg=ON_ACCENT if on else FG)
            preview.configure(text=preview_text())

        def chip(parent, key, text, width=3):
            w = tk.Label(parent, text=text, bg=PANEL3, fg=FG, font=(FONT, 10, "bold"), width=width, pady=4, cursor="hand2")
            w.bind("<Button-1>", lambda _e: (st.update({"note" if key[0] == "n" else "mode": key[1], "src": None}), paint()))
            chips[key] = w
            return w
        for n in NOTES:
            chip(nrow, ("n", n), n).pack(side="left", padx=(0, 3))
        chip(mrow, ("m", "min"), "Mineur", 8).pack(side="left", padx=(0, 4))
        chip(mrow, ("m", "maj"), "Majeur", 8).pack(side="left")
        # --- BPM
        label(f, "BPM", 8, FAINT, bold=True).pack(anchor="w")
        brow = tk.Frame(f, bg=PANEL)
        brow.pack(anchor="w", pady=(4, 10))
        bv = tk.StringVar(value=str(it.bpm or ""))
        be = entry(brow, bv, width=8)
        be.pack(side="left", ipady=5)

        def nudge(d):
            try:
                bv.set(str(max(50, min(220, int(float(bv.get() or 0)) + d))))
            except ValueError:
                bv.set(str(it.bpm or 140))
            st["src"] = None
        for t_, d in (("−", -1), ("+", 1), ("÷2", "half"), ("×2", "double")):
            def act(d=d):
                if d in ("half", "double"):
                    try:
                        v = int(float(bv.get()))
                        bv.set(str(max(50, min(220, round(v / 2) if d == "half" else v * 2))))
                    except ValueError:
                        pass
                    st["src"] = None
                else:
                    nudge(d)
            Btn(brow, t_, act, padx=8, pady=2).pack(side="left", padx=(6, 0))
        bv.trace_add("write", lambda *_: preview.configure(text=preview_text()))
        fl_v = tk.BooleanVar(value=True)
        tk.Checkbutton(f, text="Ouvrir dans FL Studio et régler l'autotune (Graillon) sur la nouvelle clé", variable=fl_v,
                       bg=PANEL, fg=FG, selectcolor=PANEL3, activebackground=PANEL, activeforeground=FG,
                       font=(FONT, 9), anchor="w").pack(anchor="w")
        label(f, "Le tempo du projet FL change aussi (le clip de l'instru suit). Ferme d'abord ce projet dans FL s'il est ouvert.",
              8, FAINT, wrap=470).pack(anchor="w", pady=(2, 8))
        preview = label(f, "", 9, ACCENT, mono=True, wrap=470)
        preview.pack(anchor="w")
        err = label(f, "", 9, RED, wrap=470)
        err.pack(anchor="w", pady=(4, 0))

        def values():
            try:
                bpm = int(round(float(bv.get())))
            except ValueError:
                bpm = None
            bpm = bpm if bpm and 50 <= bpm <= 220 else None
            key = f"{st['note']} {st['mode']}" if st["note"] else None
            return key, bpm

        def preview_text():
            key, bpm = values()
            if not key and not bpm:
                return ""
            found = st["src"] == "tunebat"
            return "Nouveau nom : " + C.build_name(it.title, key, bpm, None, tb_key=found, tb_bpm=found) + (f" {it.lic and f'[{it.lic}]' or ''}" if it.lic else "")

        def busy(on, text=""):
            st["busy"] = on
            b_auto.set(enabled=not on)
            if text:
                info.configure(text=text, fg=MUTED)

        def auto():
            if st["busy"]:
                return
            if not wav:
                err.configure(text="Pas de .wav d'instru dans ce projet.")
                return
            busy(True, "Tunebat écoute l'instru… (si une fenêtre demande « je ne suis pas un robot », fais-la puis ferme-la)")
            box = {}

            def run():
                try:
                    box["r"] = T.analyze(wav, tag=it.title[:40], allow_verify=True)
                except Exception as e:  # message clair, jamais de plantage
                    box["e"] = str(e)
            threading.Thread(target=run, daemon=True).start()

            def wait():
                if not dlg.winfo_exists():
                    return
                if "r" not in box and "e" not in box:
                    dlg.after(400, wait)
                    return
                busy(False)
                if "e" in box:
                    info.configure(text=f"Tunebat : {box['e'][:220]}. Essaie « Tunebat dans mon navigateur ».", fg=RED)
                    return
                r = box["r"]
                n, m = FM.split_key(r.get("key") or "")
                if n:
                    st["note"], st["mode"] = FLATS.get(n, n), m or st["mode"]
                if r.get("bpm"):
                    bv.set(str(r["bpm"]))
                st["src"] = "tunebat"
                info.configure(text=f"Tunebat a trouvé : {r.get('key') or '?'}, {r.get('bpm') or '?'} BPM. Vérifie, puis « Appliquer partout ».", fg=ACCENT)
                paint()
            wait()

        def mine():
            open_url(T.ANALYZER)
            if wav and C.WINDOWS:
                try:
                    subprocess.Popen(["explorer", "/select,", str(wav)])
                except OSError:
                    pass
            info.configure(text=f"Tunebat est ouvert dans ton navigateur et le fichier est montré dans l'Explorateur : glisse "
                                f"« {wav.name if wav else 'l’instru'} » sur Tunebat, puis choisis ici la clé et écris le BPM trouvés.", fg=MUTED)

        def ok():
            key, bpm = values()
            if not key and not bpm:
                err.configure(text="Choisis une clé ou écris un BPM.")
                return
            try:
                r = L.apply_key_bpm(it, key, bpm, found=st["src"] == "tunebat", open_fl=fl_v.get())
            except (L.LibError, OSError) as ex:
                err.configure(text=str(ex))
                return
            dlg.destroy()
            toast("Clé / BPM appliqués : " + r["name"] + (f" · {r['fl']}" if r.get("fl") else ""))
            sel["id"] = f"p:{r['name'].lower()}"
            load_prods(force=True)
        b_auto.command, b_mine.command = auto, mine
        row = tk.Frame(f, bg=PANEL)
        row.pack(fill="x", pady=(14, 0))
        Btn(row, "Appliquer partout", ok, kind="primary").pack(side="right")
        Btn(row, "Annuler", dlg.destroy).pack(side="right", padx=8)
        paint()
        dlg.bind("<Escape>", lambda _e: dlg.destroy())
        show_dialog(dlg)

    a_open.command, a_ren.command, a_style.command, a_dir.command, a_play.command = do_open, do_rename, do_style, do_dir, do_play
    a_kb.command = do_keybpm
    menu = tk.Menu(root, tearoff=0, bg=PANEL2, fg=FG, activebackground=ACCENT2, activeforeground=ON_ACCENT, bd=0, font=(FONT, 10))
    menu.add_command(label="Ouvrir dans FL", command=do_open)
    menu.add_command(label="Renommer…", command=do_rename)
    menu.add_command(label="Clé / BPM (Re-Tunebat)…", command=do_keybpm)
    menu.add_command(label="Icône et couleur…", command=do_style)
    menu.add_command(label="Favori ★", command=do_fav)
    menu.add_separator()
    menu.add_command(label="Écouter les sons (instru, versions)…", command=do_play)
    menu.add_command(label="Ouvrir le dossier", command=do_dir)
    menu.add_command(label="Voir la vidéo YouTube", command=lambda: open_video(None))
    q_var.trace_add("write", lambda *_: fill_prods())

    def q_placeholder(*_):
        if q_var.get() or root.focus_get() == q:
            q_hint.place_forget()
        else:
            q_hint.configure(text="Rechercher un projet…", bg=PANEL2)
            q_hint.place(x=8, rely=0.5, anchor="w")
    q.bind("<FocusIn>", q_placeholder)
    q.bind("<FocusOut>", q_placeholder)
    q_hint.bind("<Button-1>", lambda e: q.focus_set())
    q_var.trace_add("write", q_placeholder)
    root.after(50, q_placeholder)
    on_show["prods"] = lambda: load_prods(force=True)

    # ================= FLmake
    flm = page("flmake", "FLmake", "Un projet FL Studio prêt pour chaque prod reçue : ton preset de voix, le BPM, l'instru sur la piste INSTRU, "
                                  "Graillon sur la clé de la prod.", scroll=True)
    fm0 = FM.settings()

    def fm_save(**kw):
        cfg = C.load_config()
        fm = FM.settings(cfg)
        fm.update(kw)
        cfg["flmake"] = fm
        C.save_config(cfg)
        return fm

    def setting_row(parent, title, sub, widget_factory):
        r = tk.Frame(parent, bg=PANEL)
        r.pack(fill="x", pady=6)
        t = tk.Frame(r, bg=PANEL)
        t.pack(side="left", fill="x", expand=True)
        label(t, title, 10, bold=True).pack(anchor="w")
        if sub:
            label(t, sub, 9, MUTED, wrap=560).pack(anchor="w")
        w = widget_factory(r)
        w.pack(side="right", padx=(12, 0))
        return w

    c = card(flm)
    c.pack(fill="x", pady=(0, 14))
    sw_on = setting_row(c, "Activer FLmake", "Pour chaque prod reçue, un projet FL au nom de la prod, dans son dossier.",
                        lambda p: Switch(p, fm0["on"], lambda v: (fm_save(on=v), toast("FLmake activé" if v else "FLmake désactivé"))))
    tk.Frame(c, bg=LINE, height=1).pack(fill="x", pady=6)
    sw_open = setting_row(c, "Ouvrir FL Studio tout seul", "Quand la prod arrive (une seule fois si plusieurs arrivent d'un coup).",
                          lambda p: Switch(p, fm0.get("open", True), lambda v: fm_save(open=v)))

    def path_card(parent, title, sub, var, buttons):
        cc = card(parent)
        cc.pack(fill="x", pady=(0, 14))
        label(cc, title, 11, bold=True).pack(anchor="w")
        if sub:
            label(cc, sub, 9, MUTED, wrap=680).pack(anchor="w", pady=(2, 0))
        r = tk.Frame(cc, bg=PANEL)
        r.pack(fill="x", pady=(10, 0))
        entry(r, var, readonly=True).pack(side="left", fill="x", expand=True, ipady=6)
        for txt, cmd, kind in buttons:
            Btn(r, txt, cmd, kind=kind).pack(side="left", padx=(8, 0))
        return cc

    tpl_var = tk.StringVar(value=fm0["template"] or "Pas encore choisi")

    def pick_tpl():
        p = filedialog.askopenfilename(title="Ton projet modèle FL (preset de voix)", filetypes=[("Projet FL Studio", "*.flp")], parent=root)
        if p:
            fm_save(template=str(Path(p)))
            tpl_var.set(str(Path(p)))
            check_tpl()

    def help_tpl():
        messagebox.showinfo("Créer ton modèle FL", (
            "À faire une seule fois :\n\n"
            "1. Dans FL Studio : Fichier → Nouveau.\n"
            "2. Mixer, insert 2 : charge ton preset de voix (glisse ton fichier .fst sur l'insert 2), avec Graillon dedans. "
            "En haut à droite du mixer, choisis ton micro comme entrée de l'insert 2.\n"
            "3. Playlist : nomme la piste du haut « INSTRU » et relie-la à l'insert 1 ; la piste « VOICE » à l'insert 2. "
            "FLmake pose l'instru tout seul au début de la piste INSTRU.\n"
            "4. Fichier → Enregistrer sous… (ex. « MODEL FL.flp »), puis choisis ce fichier ici."), parent=root)
    tc = path_card(flm, "Ton preset de voix (projet modèle FL)", "", tpl_var,
                   (("Choisir…", pick_tpl, "primary"), ("Comment le créer ?", help_tpl, "ghost")))
    tpl_state = label(tc, "", 9, MUTED, wrap=680)
    tpl_state.pack(anchor="w", pady=(8, 0))

    def check_tpl():
        p = FM.settings()["template"]
        if not p:
            tpl_state.configure(text="Choisis ton projet modèle (preset de voix) pour activer FLmake.", fg=AMBER)
            return
        t = FM.inspect_template(p)
        tpl_state.configure(text=t["msg"], fg=GREEN if t["ok"] else RED)
    check_tpl()

    fdir_var.set(fm0["dossier"])

    path_card(flm, "Dossier des projets", "Chaque prod arrive dans son dossier, au nom de la prod : la prod (.wav) et son projet FL.", fdir_var,
              (("Changer…", change_proj_dir, "ghost"),
               ("Ouvrir", lambda: (Path(fdir_var.get()).mkdir(parents=True, exist_ok=True), _open_path(fdir_var.get())), "ghost")))

    flexe_var = tk.StringVar(value=FM.fl_exe(fm0) or "FL Studio introuvable : choisis FL64.exe")

    def pick_fl():
        p = filedialog.askopenfilename(title="FL Studio (FL64.exe)", filetypes=[("FL Studio", "FL64.exe FL.exe"), ("Programme", "*.exe")], parent=root)
        if p:
            fm_save(fl=str(Path(p)))
            flexe_var.set(str(Path(p)))
    path_card(flm, "FL Studio", "", flexe_var, (("Choisir…", pick_fl, "ghost"),))

    gc = card(flm)
    gc.pack(fill="x", pady=(0, 14))
    label(gc, "Clé de Graillon automatique", 11, bold=True).pack(anchor="w")
    script_lbl = label(gc, "", 9, MUTED, wrap=680)
    script_lbl.pack(anchor="w", pady=(2, 10))
    gr = tk.Frame(gc, bg=PANEL)
    gr.pack(fill="x")

    def inst_script():
        try:
            toast(f"Script installé : {FM.install_script().name}")
        except OSError as ex:
            toast(f"Installation du script impossible : {ex}")
        refresh_fl()

    def help_script():
        messagebox.showinfo("Clé de Graillon automatique", (
            "FL Studio ne lance ses scripts que sur un port MIDI. À faire une seule fois :\n\n"
            "1. Clique « Installer le script dans FL ».\n"
            "2. Installe loopMIDI (gratuit : tobias-erichsen.de/software/loopmidi.html) et crée un port avec le bouton +.\n"
            "3. Dans FL Studio : Options → MIDI settings. Dans « Input », choisis le port loopMIDI, active-le, "
            "et dans « Controller type » choisis « Melofinds FLmake ». Redémarre FL.\n\n"
            "Sans ça, tout le reste marche : seule la clé de Graillon reste à régler à la main (elle est dans le nom du projet)."), parent=root)
    Btn(gr, "Installer le script dans FL", inst_script, kind="primary").pack(side="left")
    Btn(gr, "Comment l'activer ?", help_script).pack(side="left", padx=8)

    def test_make():
        start = C.load_config().get("dossier") or C.default_folder()
        p = filedialog.askopenfilename(title="Une prod (.wav) pour tester FLmake", initialdir=start, filetypes=[("Prod", "*.wav")], parent=root)
        if not p:
            return
        stem = Path(p).stem
        try:
            out, msg = FM.make(p, C.find_key(stem), C.find_bpm(stem), stem)
            if FM.settings().get("open", True):
                msg = f"{msg} · {FM.open_in_fl(out)}"
            toast(msg, 7000)
        except (OSError, FM.FlpError) as ex:
            toast(f"FLmake : {ex}", 7000)
    tt = card(flm)
    tt.pack(fill="x")
    ttr = tk.Frame(tt, bg=PANEL)
    ttr.pack(fill="x")
    tx = tk.Frame(ttr, bg=PANEL)
    tx.pack(side="left", fill="x", expand=True)
    label(tx, "Tester FLmake", 11, bold=True).pack(anchor="w")
    label(tx, "Choisis une prod de ton dossier : FLmake crée son projet et l'ouvre dans FL.", 9, MUTED).pack(anchor="w")
    Btn(ttr, "Tester avec une prod…", test_make, kind="primary").pack(side="right")

    def refresh_fl():
        res = FM.last_result()
        if not FM.script_installed():
            script_lbl.configure(text="Script pas installé : la clé de Graillon ne se réglera pas toute seule.", fg=AMBER)
        elif res:
            script_lbl.configure(text=f"Dernier passage du script dans FL : {'✓' if res[1] else '✗'} {res[2]}", fg=GREEN if res[1] else RED)
        else:
            script_lbl.configure(text="Script installé, mais il n'a encore jamais tourné dans FL : active-le une fois "
                                      "(« Comment l'activer ? » : loopMIDI + Controller type « Melofinds FLmake »).", fg=AMBER)
    on_show["flmake"] = lambda: (check_tpl(), refresh_fl())

    # ================= Appareils
    devp = page("devices", "Appareils", "Les téléphones (ou ordinateurs) qui peuvent envoyer des prods à ce PC. Chacun a son propre code secret.")
    dc = card(devp, padx=2, pady=2)
    dc.pack(fill="both", expand=True)
    devs = ttk.Treeview(dc, columns=("nom", "type", "activite", "ajout"), show="headings", height=8, selectmode="browse")
    for col, txt, w in (("nom", "NOM", 200), ("type", "APPAREIL", 190), ("activite", "DERNIÈRE ACTIVITÉ", 160), ("ajout", "AJOUTÉ LE", 120)):
        devs.heading(col, text=txt, anchor="w")
        devs.column(col, width=w)
    devs.pack(fill="both", expand=True)
    dev_empty = label(dc, "Aucun appareil. Touche « Ajouter un appareil » et scanne le QR code avec ton téléphone.", 10, MUTED, wrap=560)
    dbar = tk.Frame(devp, bg=BG)
    dbar.pack(fill="x", pady=(12, 0))

    def add_dev():
        dlg = tk.Toplevel(root, bg=PANEL)
        dlg.title("Ajouter un appareil")
        dlg.transient(root)
        f = tk.Frame(dlg, bg=PANEL, padx=24, pady=20)
        f.pack(fill="both", expand=True)
        label(f, "Ajouter un appareil", 14, bold=True).pack(anchor="w")
        # 1) QR code : le PC crée le code, le téléphone le scanne (rien à copier)
        qcode, qkey = C.new_pairing()
        try:  # adresses du PC sur le Wi-Fi : le téléphone le joint en direct (sans la limite de ntfy.sh)
            import mf_lan
            wifi = mf_lan.pairing_addresses()
        except Exception:
            wifi = []
        rows = C.qr_rows(C.pairing_url(qcode, qkey, wifi))
        qr = {"dev": None, "done": False, "msg": None}
        qstop = threading.Event()
        if rows:
            cfg0 = C.load_config()
            qr["dev"] = I.add_device(cfg0, f"{qcode}.{qkey}", "Téléphone (QR code)")["id"]
            C.save_config(cfg0)
            I.go_online()

            def listen_phone():
                """Le panneau attend lui-même le téléphone (flux ntfy, réponse dans la seconde),
                même si le programme en ligne est occupé (téléchargement, autres appareils) ;
                il lui répond aussitôt : le téléphone se sait relié tout de suite."""
                msg = C.wait_signed(qcode, qkey, qstop)
                if not msg:
                    return
                qr["msg"] = msg
                c = C.load_config()
                dev = next((x for x in c["devices"] if x["code"] == qcode), None)
                C.reply(qcode, {"pc": "online", "pong": msg.get("n"), "version": C.VERSION,
                                "dossier": str(C.projects_root(c)), "name": (dev or {}).get("name", "")})
            threading.Thread(target=listen_phone, daemon=True).start()
            label(f, "Scanne ce QR code avec ton téléphone : appli Melofinds → Mon PC → « Scanner le QR code du PC » "
                     "(ou l'appareil photo du téléphone : il ouvre Melofinds et le relie tout seul).", 9, MUTED, wrap=520).pack(anchor="w", pady=(4, 10))
            px = max(4, min(7, 300 // len(rows)))
            cv = tk.Canvas(f, width=len(rows) * px, height=len(rows) * px, bg="#ffffff", highlightthickness=0)
            for y, row in enumerate(rows):
                for x, on in enumerate(row):
                    if on:
                        cv.create_rectangle(x * px, y * px, x * px + px, y * px + px, fill="#000000", width=0)
            cv.pack(anchor="center")
            qstat = label(f, "En attente du téléphone…", 10, MUTED)
            qstat.pack(anchor="center", pady=(8, 4))
            if wifi:
                label(f, "Même Wi-Fi que le PC : le téléphone le joint en direct, sans limite. Si Windows demande "
                         "l'accès au réseau pour Melofinds PC, clique « Autoriser ».", 9, MUTED, wrap=520).pack(anchor="w", pady=(2, 0))
            label(f, "Ou colle le code du téléphone (Melofinds Web → Mon PC → Copier) :", 9, MUTED).pack(anchor="w", pady=(10, 6))
        else:
            label(f, "Sur le téléphone : Melofinds Web → Mon PC → Copier, puis colle le code ici.", 9, MUTED).pack(anchor="w", pady=(4, 12))

        def drop_qr():
            """Le QR n'a pas servi : l'appareil préparé est retiré (sauf si le téléphone l'a scanné)."""
            qstop.set()
            if qr["dev"] and not qr["done"] and not qr["msg"]:
                c = C.load_config()
                c["devices"] = [x for x in c["devices"] if x["id"] != qr["dev"]]
                C.save_config(c)
                qr["dev"] = None

        def poll():
            try:
                alive = dlg.winfo_exists()
            except tk.TclError:
                alive = False
            if not alive or not qr["dev"] or qr["done"]:
                return
            info = C.load_state()["devices"].get(qcode, {})
            msg = qr["msg"]
            if info.get("last_seen") or msg:
                qr["done"] = True
                qstop.set()
                ua = info.get("ua") or re.sub(r"[^\w\s·.,()+-]", "", str((msg or {}).get("dev") or ""))[:40].strip()
                c = C.load_config()
                for x in c["devices"]:
                    if x["id"] == qr["dev"] and x.get("name") == "Téléphone (QR code)":
                        x["name"] = (name.get().strip() if name.get().strip() and not name.get().startswith("Appareil ") else ua or "Téléphone")[:40]
                C.save_config(c)
                dlg.destroy()
                refresh()
                toast("Téléphone relié !")
                return
            dlg.after(500, poll)
        code = tk.StringVar()
        e = entry(f, code, width=70)
        e.configure(font=(MONO, 9))
        e.pack(fill="x", ipady=6)
        label(f, "Nom (ex. « iPhone de Kim »)", 10, bold=True).pack(anchor="w", pady=(12, 4))
        name = tk.StringVar(value=f"Appareil {len(C.load_config()['devices']) + 1}")
        entry(f, name).pack(fill="x", ipady=6)
        err = label(f, "", 9, RED)
        err.pack(anchor="w", pady=(8, 0))

        def ok():
            if not code.get().strip() and qr["dev"]:
                err.configure(text="Scanne le QR code avec le téléphone, ou colle son code ici.")
                return
            drop_qr()
            cfg = C.load_config()
            try:
                I.add_device(cfg, code.get(), name.get().strip())
            except ValueError as ex:
                err.configure(text=str(ex))
                return
            C.save_config(cfg)
            dlg.destroy()
            I.go_online()
            refresh()
            toast("Appareil ajouté")
        row = tk.Frame(f, bg=PANEL)
        row.pack(fill="x", pady=(14, 0))
        def cancel():
            drop_qr()
            dlg.destroy()
            refresh()
        Btn(row, "Ajouter", ok, kind="primary").pack(side="right")
        Btn(row, "Annuler", cancel).pack(side="right", padx=8)
        dlg.protocol("WM_DELETE_WINDOW", cancel)
        if not qr["dev"]:
            e.focus_set()
        dlg.update_idletasks()
        dlg.geometry(f"+{root.winfo_rootx() + 220}+{root.winfo_rooty() + 60}")
        dlg.grab_set()
        dlg.after(500, poll)

    def selected_device():
        sel = devs.selection()
        if not sel:
            toast("Choisis d'abord un appareil dans la liste.")
            return None, None
        cfg = C.load_config()
        for d in cfg["devices"]:
            if d["id"] == sel[0]:
                return cfg, d
        return None, None

    def rename_dev():
        cfg, d = selected_device()
        if not d:
            return
        new = simpledialog.askstring("Renommer", "Nouveau nom de l'appareil :", initialvalue=d.get("name", ""), parent=root)
        if new and new.strip():
            d["name"] = new.strip()[:40]
            C.save_config(cfg)
            refresh()

    def remove_dev():
        cfg, d = selected_device()
        if not d:
            return
        if messagebox.askyesno("Retirer l'appareil", f"Retirer « {d.get('name')} » ? Il ne pourra plus envoyer de prods à ce PC.", parent=root):
            cfg["devices"] = [x for x in cfg["devices"] if x["id"] != d["id"]]
            C.save_config(cfg)
            refresh()
    Btn(dbar, "Ajouter un appareil", add_dev, kind="primary").pack(side="left")
    Btn(dbar, "Renommer", rename_dev).pack(side="left", padx=8)
    Btn(dbar, "Retirer", remove_dev, kind="danger").pack(side="left")

    # ================= Réglages
    setp = page("settings", "Réglages", "Dossier des projets, démarrage, mises à jour.", scroll=True)
    path_card(setp, "Dossier des projets", "Chaque prod reçue y arrive dans son propre dossier : « Nom/Nom.wav », et « Nom/Nom.flp » "
                                         "avec FLmake. Seuls des fichiers .wav y sont téléchargés.", fdir_var,
              (("Changer…", change_proj_dir, "ghost"), ("Ouvrir", lambda: (Path(fdir_var.get()).mkdir(parents=True, exist_ok=True), _open_path(fdir_var.get())), "ghost")))
    dc = card(setp)
    dc.pack(fill="x", pady=(0, 14))

    def m3_sync():
        def run():
            v = panel.mode3d_sync()
            on_ui(lambda: (sw_3d.set(v), m3_set(v)))
        if panel.alive():
            threading.Thread(target=run, daemon=True).start()

    def set_3d(v):  # retenu ici, et donné au site (tout de suite, ou à sa prochaine ouverture)
        cfg = C.load_config()
        cfg["mode3d"], cfg["mode3d_wait"] = bool(v), True
        C.save_config(cfg)
        m3_sync()
        m3_set(v)
        if v and E.WINDOWS:
            show("search")  # la machine s'ouvre tout de suite
        else:
            toast("Mode 3D activé" if v else "Mode 3D désactivé")
    sw_3d = setting_row(dc, "Activer le mode 3D", "Melofinds devient un studio en 3D : une machine géante remplace le menu. "
                            "Demande un PC assez puissant.",
                        lambda p: Switch(p, bool(C.load_config().get("mode3d")), set_3d))
    on_show["settings"] = m3_sync  # changé depuis la page elle-même (sa roue « Paramètres »)
    sc = card(setp)
    sc.pack(fill="x", pady=(0, 14))
    label(sc, "Reconnexion automatique", 11, bold=True).pack(anchor="w")
    label(sc, "Melofinds PC reste en ligne tout seul : quand tu fermes ce panneau, quand tu redémarres l'ordinateur "
              "et après chaque mise à jour. Il ne se met hors ligne que si tu appuies sur « Mettre hors ligne ».",
          9, MUTED, wrap=680).pack(anchor="w", pady=(2, 0))
    rc = card(setp)
    rc.pack(fill="x", pady=(0, 14))

    def set_remote(v):
        cfg = C.load_config()
        cfg["remote"] = bool(v)
        C.save_config(cfg)
        toast("Écoute et gestion depuis l'app web " + ("activées" if v else "désactivées"))
    sw_remote = setting_row(rc, "Écouter et gérer depuis l'app web", "Ta liste de projets et des copies d'écoute légères passent par ntfy.sh pour "
                    "l'onglet « File d'attente » de Melofinds Web (renommer, icône, couleur, favori, écouter, même PC éteint).",
                lambda p: Switch(p, C.load_config().get("remote", True) is not False, set_remote))
    tc = card(setp)
    tc.pack(fill="x", pady=(0, 14))

    def set_tba(v):
        cfg = C.load_config()
        cfg["tunebat_analyzer"] = bool(v)
        C.save_config(cfg)
        toast("Tunebat Analyzer automatique " + ("activé" if v else "désactivé"))
    sw_tba = setting_row(tc, "Clé et BPM automatiques", "Quand la clé ou le BPM ne sont ni dans la description ni trouvés sur Tunebat, "
                    "la prod est analysée (aussi pour le bouton « BPM » de l'app web).",
                lambda p: Switch(p, C.load_config().get("tunebat_analyzer", True) is not False, set_tba))

    def set_local(v):
        cfg = C.load_config()
        cfg["analyse_locale"] = bool(v)
        C.save_config(cfg)
        toast("Analyse sur le PC " + ("activée" if v else "désactivée : Tunebat.com sera utilisé"))
    sw_local = setting_row(tc, "Analyser sur ce PC (Essentia)", "Rapide, invisible, sans vérification « je ne suis pas un robot » : le moteur "
                    "Essentia (UPF), la technologie que Tunebat utilise dans le navigateur, tourne sur ton PC. "
                    "Coupé : tunebat.com/Analyzer dans une petite fenêtre.",
                lambda p: Switch(p, C.load_config().get("analyse_locale", True) is not False, set_local))

    def tb_verify():
        def run():
            try:
                T.verify_window()
                msg = "Vérification Tunebat gardée : l'analyse automatique peut reprendre"
            except Exception as e:
                msg = f"Tunebat : {e}"
            root.after(0, lambda: toast(msg))
        toast("Fais la vérification « je ne suis pas un robot » dans la fenêtre Tunebat, puis ferme-la", 8000)
        threading.Thread(target=run, daemon=True).start()
    tvr = tk.Frame(tc, bg=PANEL)
    tvr.pack(fill="x", pady=(8, 0))
    label(tvr, "Tunebat bloque sur « je ne suis pas un robot » ? Fais la vérification une fois ici.", 9, MUTED).pack(side="left")
    Btn(tvr, "Vérifier Tunebat", tb_verify, padx=10, pady=4).pack(side="right")
    # Compte YouTube : quand YouTube bloque le PC (« confirme que tu n'es pas un robot »)
    yc = card(setp)
    yc.pack(fill="x", pady=(0, 14))
    yr = tk.Frame(yc, bg=PANEL)
    yr.pack(fill="x")
    yx = tk.Frame(yr, bg=PANEL)
    yx.pack(side="left", fill="x", expand=True)
    label(yx, "Compte YouTube", 11, bold=True).pack(anchor="w")
    label(yx, "Seulement si YouTube bloque les téléchargements (« Sign in to confirm you're not a bot »). Connecte-toi "
              "une fois dans la fenêtre qui s'ouvre (profil à part, ton navigateur n'est pas touché), puis ferme-la. "
              "Un compte secondaire est conseillé.", 9, MUTED, wrap=520).pack(anchor="w")
    yt_state = label(yx, "", 9, FAINT, bold=True)
    yt_state.pack(anchor="w", pady=(4, 0))
    yt_btn = Btn(yr, "Connecter YouTube", kind="primary")
    yt_btn.pack(side="right")

    def yt_refresh():
        on = Y.connected()
        yt_state.configure(text="✓ Compte relié : les téléchargements l'utilisent" if on else "Aucun compte relié", fg=GREEN if on else FAINT)
        yt_btn.set(text="Déconnecter" if on else "Connecter YouTube", kind="ghost" if on else "primary", enabled=True)

    def yt_click():
        if Y.connected():
            if messagebox.askyesno("Compte YouTube", "Déconnecter le compte YouTube de Melofinds PC ?"):
                Y.disconnect()
                toast("Compte YouTube déconnecté")
            yt_refresh()
            return
        yt_btn.set(text="Connexion en cours…", enabled=False)
        yt_state.configure(text="Connecte-toi dans la fenêtre YouTube, puis ferme-la.", fg=AMBER)

        def run():
            try:
                Y.connect()
                msg = "Compte YouTube relié : renvoie la prod depuis l'appli"
            except Exception as e:  # fenêtre fermée sans connexion, navigateur absent…
                msg = f"Compte YouTube : {e}"
            root.after(0, lambda: (toast(msg), yt_refresh()))
        threading.Thread(target=run, daemon=True).start()
    yt_btn.command = yt_click
    yt_refresh()

    pc_ = card(setp)
    pc_.pack(fill="x", pady=(0, 14))
    label(pc_, "Emplacement du programme", 11, bold=True).pack(anchor="w")
    label(pc_, str(P.base), 9, MUTED, mono=True, wrap=680).pack(anchor="w", pady=(2, 10))
    r5 = tk.Frame(pc_, bg=PANEL)
    r5.pack(fill="x")
    Btn(r5, "Ouvrir", lambda: _open_path(P.base)).pack(side="left")
    Btn(r5, "Journal", lambda: _open_path(P.log)).pack(side="left", padx=8)
    uc = card(setp)
    uc.pack(fill="x", pady=(0, 14))
    ur = tk.Frame(uc, bg=PANEL)
    ur.pack(fill="x")
    ux = tk.Frame(ur, bg=PANEL)
    ux.pack(side="left", fill="x", expand=True)
    label(ux, "Mises à jour", 11, bold=True).pack(anchor="w")
    label(ux, "Seulement les versions officielles (github.com/kimany91/Melofinds), empreinte vérifiée. Vérification automatique chaque jour.",
          9, MUTED, wrap=520).pack(anchor="w")

    def upd():
        if C.is_busy():  # couper maintenant ferait recommencer ce gros téléchargement plus tard
            toast("Le moteur de paroles se télécharge encore : mets à jour quand c'est fini.")
            return
        toast("Recherche d'une mise à jour…")

        def work():
            try:
                r = C.apply_update(lambda s: root.after(0, toast, s), reopen=True)
            except Exception as ex:
                r = f"Mise à jour impossible : {ex}"
            root.after(0, toast, r)
            if r.startswith("Mise à jour vers"):
                # le panneau se ferme pour laisser l'installateur remplacer ses fichiers ; il se rouvre ensuite
                updating["v"] = True
                root.after(0, toast, f"{r} Le panneau se rouvre tout seul dans un instant.")
                root.after(2500, root.destroy)
        threading.Thread(target=work, daemon=True).start()
    Btn(ur, "Vérifier maintenant", upd, kind="primary").pack(side="right")

    def remove():
        unins = I.uninstaller()
        if not unins:
            messagebox.showinfo("Melofinds PC", "Pour désinstaller : Paramètres Windows → Applications → Melofinds PC.", parent=root)
            return
        subprocess.Popen([str(unins)], close_fds=True)
        root.destroy()
    Btn(setp, "Désinstaller Melofinds PC", remove, kind="danger").pack(anchor="e")

    # ================= En ligne / hors ligne, rafraîchissement
    busy = {"v": False}
    updating = {"v": False}
    down = {"n": 0}

    def toggle_online():
        if busy["v"]:
            return
        going_online = not I.worker_running()
        if going_online and not C.load_config()["devices"]:
            show("devices")
            toast("Ajoute d'abord ton téléphone avec son code d'appairage.")
            return
        busy["v"] = True
        toggle.set(text="Mise en ligne…" if going_online else "Mise hors ligne…", enabled=False)

        def work():
            if going_online:
                I.go_online()
                for _ in range(30):
                    if I.worker_running():
                        break
                    time.sleep(0.5)
            else:
                I.go_offline()
            busy["v"] = False
            root.after(0, refresh)
        threading.Thread(target=work, daemon=True).start()
    toggle.command = toggle_online

    last = {"hist": None}

    def refresh():
        cfg = C.load_config()
        st = C.load_state()
        on = I.worker_running()
        n = len(cfg["devices"])
        if not busy["v"]:
            if on:
                status_lbl.configure(text="En ligne")
                status_sub.configure(text=f"Prêt à recevoir les prods de {n} appareil{'s' if n > 1 else ''}." if n else "Ajoute ton téléphone dans Appareils.")
                dot.itemconfigure(dot_id, fill=GREEN)
                toggle.set(text="Mettre hors ligne", kind="ghost", enabled=True)
            elif I.wants_online(cfg):
                status_lbl.configure(text="Reconnexion…")
                status_sub.configure(text="Melofinds PC se remet en ligne tout seul.")
                dot.itemconfigure(dot_id, fill=AMBER)
                toggle.set(text="Mettre en ligne", kind="online", enabled=True)
            else:
                status_lbl.configure(text="Hors ligne")
                status_sub.configure(text="Tu l'as mis hors ligne. Les prods envoyées t'attendent : elles arrivent dès que tu remets en ligne.")
                dot.itemconfigure(dot_id, fill=AMBER)
                toggle.set(text="Mettre en ligne", kind="online", enabled=True)
        # Reconnexion automatique : en ligne voulu mais programme arrêté (plantage, fermeture…)
        if not busy["v"] and not updating["v"] and not on and I.wants_online(cfg) and not I.update_in_progress():
            down["n"] += 1
            if down["n"] >= 2:
                down["n"] = 0
                I.start_worker()
        else:
            down["n"] = 0
        sel = devs.selection()
        devs.delete(*devs.get_children())
        for d in cfg["devices"]:
            info = st["devices"].get(d["code"], {})
            devs.insert("", "end", iid=d["id"], values=(d.get("name", ""), info.get("ua") or "—", _ago(info.get("last_seen")),
                                                         datetime.fromtimestamp(d.get("added", 0)).strftime("%d/%m/%Y") if d.get("added") else "—"))
        if sel and devs.exists(sel[0]):
            devs.selection_set(sel[0])
        if cfg["devices"]:
            dev_empty.place_forget()
        else:
            dev_empty.place(relx=0.5, rely=0.45, anchor="center")
        nav_items["devices"][4].configure(text=str(n) if n else "")
        h = [(x.get("ok"), x.get("detail"), x.get("t"), x.get("at"), x.get("flp")) for x in st["history"][:40]]
        if h != last["hist"]:
            last["hist"] = h
            hist.delete(*hist.get_children())
            hist_rows.clear()
            for ok, detail, t, at, flp in h:
                fl = "   · projet FL ✓" if flp and not str(flp).startswith("FLmake") else ""
                row = hist.insert("", "end", tags=("ok" if ok else "err",),
                                  values=("✓" if ok else "✗", f"{Path(detail).stem}{fl}" if ok else f"{t} — {detail}", _ago(at)))
                if not ok:
                    hist_rows[row] = (t, detail)
            if not h:
                hist.insert("", "end", values=("", "Aucune prod reçue pour l'instant.", ""))
            if current["page"] == "prods":
                load_prods()

    def tick_progress():
        p = read_progress()
        if p:
            dl_title.configure(text=p.get("t") or "Prod")
            stage = p.get("stage")
            pct = p.get("pct")
            dl_stage.configure(text=STAGES.get(stage, "…") if stage != "download" else "Téléchargement de l'audio…")
            dl_bar.set(float(pct) if (stage == "download" and pct is not None) else None)
            dl_pct.configure(text=f"{float(pct):.0f} %" if stage == "download" and pct is not None else "")
            fill_wait([str(x) for x in (p.get("pending") or []) if isinstance(x, str)])
            qn = int(p.get("queue") or 0)
            dl_queue.configure(text=f"+{qn} en attente" if qn else "EN COURS")
            if not dl_barrow.winfo_ismapped():
                dl_barrow.pack(fill="x")
            dl.configure(highlightbackground=ACCENT2)
            nav_items["home"][4].configure(text="⬇")
        else:
            if dl_barrow.winfo_ismapped():
                dl_barrow.pack_forget()
                last["hist"] = None
                refresh()
            fill_wait([])
            waiting = C.inbox_waiting()
            if waiting:  # reçues (page du logiciel, téléphone sur le Wi-Fi) mais pas encore prises
                running = I.worker_running()
                if not running and time.time() - last.get("autostart", 0) > 60:
                    last["autostart"] = time.time()
                    threading.Thread(target=I.go_online, daemon=True).start()
                dl_title.configure(text="Prod reçue : elle part dans un instant")
                dl_stage.configure(text="Le programme en ligne était arrêté : il démarre et la télécharge." if not running else
                                   "Le programme en ligne finit ce qu'il fait (une fenêtre YouTube ou Tunebat attend peut-être "
                                   "ta validation), puis la télécharge.")
            else:
                dl_title.configure(text="Aucun téléchargement en cours")
                dl_stage.configure(text="Les prods envoyées depuis ton téléphone s'affichent ici pendant qu'elles arrivent.")
            dl_queue.configure(text="")
            dl.configure(highlightbackground=LINE)
            nav_items["home"][4].configure(text="")
        dl_bar.tick()
        root.after(120 if p else 600, tick_progress)

    def tick():
        try:
            refresh()
            if current["page"] == "flmake":
                refresh_fl()
            elif current["page"] == "prods":
                load_prods()
        finally:
            root.after(3000, tick)

    root._show, root._select, root._style, root._sounds = show, lambda cid: select(cid), lambda: do_style(), lambda: do_play()  # (tests : captures d'écran)
    if not selftest:
        threading.Thread(target=C.refresh_icons, daemon=True).start()  # nouveau logo : icônes de Windows relues
        I.ensure_autostart()
        if I.wants_online() and not I.worker_running():
            I.start_worker()  # ouvrir le panneau remet en ligne s'il le faut
    # la machine en 3D : ses pages FLmake, Appareils et Réglages font agir le logiciel (mf_app.py)
    def app_online():
        if not I.worker_running() and not C.load_config()["devices"]:
            return "Ajoute d'abord ton téléphone dans « Appareils »."
        toggle_online()
        return "Mise hors ligne…" if I.worker_running() else "Mise en ligne…"

    def in_ui(fn):  # exécuté dans le fil de Tk ; la page attend la réponse
        return lambda: on_ui(fn)
    open_folder = lambda: (Path(fdir_var.get()).mkdir(parents=True, exist_ok=True), _open_path(fdir_var.get()))  # noqa: E731
    panel.service.on_app = {k: in_ui(f) for k, f in {
        "online": app_online, "folder.pick": change_proj_dir, "folder.open": open_folder, "tpl.pick": pick_tpl, "tpl.help": help_tpl,
        "fl.pick": pick_fl, "fl.test": test_make, "script.install": inst_script, "script.help": help_script, "dev.add": add_dev,
        "tunebat": tb_verify, "youtube": yt_click, "update": upd, "full": screen_toggle, "base.open": lambda: _open_path(P.base), "log": lambda: _open_path(P.log),
        "uninstall": lambda: root.after(300, remove) and ""}.items()}

    def app_set(k, v):  # réglage changé dans la page : les pages du logiciel montrent la même chose
        sw = {"mode3d": sw_3d, "remote": sw_remote, "tunebat_analyzer": sw_tba, "analyse_locale": sw_local, "fl.on": sw_on, "fl.open": sw_open}.get(k)
        in_tk(lambda: (sw and sw.set(v), k == "mode3d" and m3_set(v)))
    panel.service.on_app_set = app_set
    root._full = full  # (test : la machine remplit la fenêtre)
    show("search" if m3["on"] and E.WINDOWS else "home" if C.load_config()["devices"] else "devices")
    tick()
    def tick_listen():
        st = read_listen()
        if st:
            if lb["drag"] is not None and lb["st"]:
                st["pos"] = lb["drag"]
            sig = (st["v"], st["s"], st["img"], str(st["color"]), tuple(st["tags"]), st["t"])
            if sig != lb["sig"]:
                lb["sig"] = sig
                lb_paint(st)
            lb["st"] = st
            if lb["drag"] is None:
                lb_pos.configure(text=_mmss(st["pos"] / 1000) if st["len"] else "")
                lb_draw_seek(listen_palette(st["color"]), st["pos"], st["len"])
            lb_len.configure(text=_mmss(st["len"] / 1000) if st["len"] else "")
            if not lbar.winfo_ismapped():
                lbar.pack(side="bottom", fill="x", before=side if side.winfo_manager() else main)
                # un peu plus haute pendant l'écoute : le menu de gauche garde toute sa place
                root.minsize(880, 690)
                if root.winfo_height() < 690:
                    root.geometry(f"{max(880, root.winfo_width())}x690")
        else:
            lb["st"], lb["sig"] = None, None
            if lbar.winfo_ismapped():
                lbar.pack_forget()
                root.minsize(880, 580)
        root.after(250, tick_listen)

    tick_progress()
    tick_listen()
    eq_tick()
    # une fois la fenêtre affichée : l'indicateur se place sur la page ouverte
    root.after(350, lambda: current["page"] in nav_items and move_indicator(current["page"], instant=True))
    root.bind("<Configure>", lambda e: e.widget is root and current["page"] in nav_items and move_indicator(current["page"], instant=True), add="+")
    tick_player()
    def quit_all():
        for fn in on_close:
            try:
                fn()
            except Exception:
                pass
        panel.service.close()
        panel.close()
        root.destroy()
    root.protocol("WM_DELETE_WINDOW", quit_all)
    root.bind("<Destroy>", lambda e: e.widget is root and threading.Thread(target=panel.close, daemon=True).start(), add="+")
    if embedtest:
        run_embedtest(root, show, panel, embedtest)
        root.mainloop()
        return
    if selftest:
        for k in ("home", "prods", "flmake", "devices", "settings", "promotk"):
            show(k)
            root.update()
        root.destroy()
        return
    root.mainloop()
