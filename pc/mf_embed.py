"""Le site Melofinds DANS le logiciel (page « Rechercher » de Melofinds PC, Windows).

Le vrai moteur de prods Melofinds (le même site que sur le téléphone) est ouvert par Edge /
Chrome en mode application (profil à part, ton navigateur n'est pas touché), puis sa fenêtre
est rangée dans la page « Rechercher » du logiciel : plus de fenêtre séparée. La barre de titre
du navigateur est cachée, il ne reste que le site, qui suit la taille du logiciel.

La première fois, cette page est reliée à ce PC comme un téléphone : le bouton « Sur mon PC »
d'une prod la télécharge ici. Le protocole DevTools (local, 127.0.0.1) sert seulement à mesurer
la barre de titre et à fermer proprement le navigateur avec le logiciel.
"""

import json
import os
import subprocess
import threading
import time

import mf_core as C
import mf_install as I
import mf_tunebat as T
import mf_webwin as WW

WINDOWS = os.name == "nt"
CHROME_CLASS = "Chrome_WidgetWin_1"


class EmbedError(Exception):
    pass


def profile_dir():
    return C.P.base / "web-panel"


def log(msg):
    try:
        C.log(f"[recherche] {msg}")
    except Exception:
        pass


def allow_mixed_dpi():
    """À appeler AVANT de créer la fenêtre Tk : Windows accepte alors d'y ranger la fenêtre
    du navigateur (réglage d'échelle différent)."""
    if not WINDOWS:
        return False
    try:
        import ctypes
        ctypes.windll.user32.SetThreadDpiHostingBehavior(1)  # DPI_HOSTING_BEHAVIOR_MIXED
        return True
    except Exception:
        return False


def start_url(cfg=None, online=True):
    """Adresse du site ; la première fois, avec la clé qui relie la page à ce PC (après « # »)."""
    cfg = cfg if cfg is not None else C.load_config()
    pairing = None
    if not cfg.get("panel_paired"):
        pairing = WW.window_device(cfg)
        C.save_config(cfg)
        try:
            if online:
                I.go_online()  # le programme en ligne répond à la page comme à un téléphone
        except Exception:
            pass
    return WW.window_url("", pairing)


def launch_args(browser, url, x=None, y=None, w=1100, h=760):
    a = [browser, f"--user-data-dir={profile_dir()}", f"--app={url}", "--remote-debugging-port=0",
         "--no-first-run", "--no-default-browser-check", "--hide-crash-restore-bubble",
         "--disable-session-crashed-bubble", "--lang=fr", "--accept-lang=fr-FR,fr",
         "--disable-features=Translate,msTranslateOnLoad,msEdgeStartupBoost,CalculateNativeWinOcclusion",
         "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", *T.NO_BACKGROUND, f"--window-size={max(200, int(w))},{max(200, int(h))}"]
    if x is not None and y is not None:  # la fenêtre apparaît déjà à la place de la page
        a.append(f"--window-position={int(x)},{int(y)}")
    return a


def frame_sizes(m, host_w):
    """(barre de titre, bord) du navigateur en pixels de la page Tk, à partir des mesures du
    site : outer/inner (px CSS). Indépendant de l'échelle de Windows."""
    try:
        ow, oh, iw, ih = (float(m[k]) for k in ("ow", "oh", "iw", "ih"))
    except (KeyError, TypeError, ValueError):
        return 0, 0
    if ow <= 0 or host_w <= 0:
        return 0, 0
    ratio = host_w / ow  # px Tk par px CSS
    border = min(max(0.0, (ow - iw) / 2), 20)
    top = min(max(0.0, oh - ih - border), 120)
    return int(round(top * ratio)), int(round(border * ratio))


def title_offset(m, host_w):
    return frame_sizes(m, host_w)[0]


def site_page(port, prefix=None, seconds=15):
    """La page du site Melofinds dans le navigateur (DevTools). Edge ouvre parfois d'autres pages
    cachées (pages intégrées d'Edge) : on prend celle dont l'adresse est le site, jamais la
    première venue."""
    prefix = prefix or C.WEB_APP
    end, seen = time.time() + seconds, []
    while time.time() < end:
        try:
            targets = json.loads(T.local_get(f"http://127.0.0.1:{port}/json/list"))
        except (OSError, ValueError):
            targets = []
        pages = [t for t in targets if t.get("type") == "page" and t.get("webSocketDebuggerUrl")]
        seen = [str(t.get("url") or "")[:80] for t in pages]
        mine = [t for t in pages if str(t.get("url") or "").startswith(prefix)]
        if mine:
            return mine[0]
        time.sleep(0.3)
    raise EmbedError(f"page Melofinds introuvable dans le navigateur ({', '.join(seen) or 'aucune page'})")


if WINDOWS:
    import ctypes
    from ctypes import wintypes

    _U = ctypes.WinDLL("user32", use_last_error=True)
    _ENUM = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    _U.EnumWindows.argtypes = [_ENUM, wintypes.LPARAM]
    _U.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    _U.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    _U.IsWindowVisible.argtypes = [wintypes.HWND]
    _U.IsWindow.argtypes = [wintypes.HWND]
    _U.SetParent.argtypes = [wintypes.HWND, wintypes.HWND]
    _U.SetParent.restype = wintypes.HWND
    _GETL = getattr(_U, "GetWindowLongPtrW", None) or _U.GetWindowLongW
    _SETL = getattr(_U, "SetWindowLongPtrW", None) or _U.SetWindowLongW
    _GETL.argtypes = [wintypes.HWND, ctypes.c_int]
    _GETL.restype = ctypes.c_ssize_t
    _SETL.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t]
    _SETL.restype = ctypes.c_ssize_t
    _U.MoveWindow.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.BOOL]
    _U.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint]
    _U.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    _U.PostMessageW.argtypes = [wintypes.HWND, ctypes.c_uint, wintypes.WPARAM, wintypes.LPARAM]
    _U.SetFocus.argtypes = [wintypes.HWND]
    _U.GetParent.argtypes = [wintypes.HWND]
    _U.GetParent.restype = wintypes.HWND
    _U.RedrawWindow.argtypes = [wintypes.HWND, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint]
    _U.AttachThreadInput.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.BOOL]
    _U.IsChild.argtypes = [wintypes.HWND, wintypes.HWND]
    _U.GetAncestor.argtypes, _U.GetAncestor.restype = [wintypes.HWND, ctypes.c_uint], wintypes.HWND
    _U.GetForegroundWindow.restype = wintypes.HWND
    _U.GetAsyncKeyState.restype = ctypes.c_short
    _U.WindowFromPoint.argtypes, _U.WindowFromPoint.restype = [wintypes.POINT], wintypes.HWND

    class _GUI(ctypes.Structure):  # GUITHREADINFO
        _fields_ = [("cbSize", wintypes.DWORD), ("flags", wintypes.DWORD)] + [
            (n, wintypes.HWND) for n in ("hwndActive", "hwndFocus", "hwndCapture", "hwndMenu", "hwndSize", "hwndCaret")] + [("rc", wintypes.RECT)]
    _K32 = ctypes.WinDLL("kernel32")
    RDW_ALL = 0x1 | 0x80 | 0x100 | 0x400  # INVALIDATE | ALLCHILDREN | UPDATENOW | FRAME

    GWL_STYLE, GWL_EXSTYLE = -16, -20
    WS_CHILD, WS_POPUP, WS_CAPTION, WS_THICKFRAME = 0x40000000, 0x80000000, 0x00C00000, 0x00040000
    WS_SYSMENU, WS_MINIMIZEBOX, WS_MAXIMIZEBOX = 0x00080000, 0x00020000, 0x00010000
    WS_EX_APPWINDOW, WS_EX_WINDOWEDGE, WS_EX_CLIENTEDGE, WS_EX_DLGMODALFRAME = 0x40000, 0x100, 0x200, 0x1
    SWP_NOZORDER, SWP_NOACTIVATE, SWP_FRAMECHANGED, SWP_SHOWWINDOW = 0x4, 0x10, 0x20, 0x40


def browser_windows(pid):
    """Fenêtres visibles du navigateur lancé (processus pid)."""
    if not WINDOWS:
        return []
    out = []

    def cb(h, _):
        p = wintypes.DWORD()
        _U.GetWindowThreadProcessId(h, ctypes.byref(p))
        if p.value == pid and _U.IsWindowVisible(h):
            buf = ctypes.create_unicode_buffer(64)
            _U.GetClassNameW(h, buf, 64)
            if buf.value == CHROME_CLASS:
                out.append(h)
        return True
    _U.EnumWindows(_ENUM(cb), 0)
    return out


def browser_pid(port, bpath):
    """Le vrai processus du navigateur (celui des fenêtres), demandé à Edge par DevTools."""
    try:
        b = T.CDP(f"ws://127.0.0.1:{port}{bpath}")
    except Exception:
        return None
    try:
        r = b.call("SystemInfo.getProcessInfo", timeout=5)
        for p in r.get("processInfo") or []:
            if p.get("type") == "browser" and int(p.get("id") or 0) > 0:
                return int(p["id"])
    except Exception:
        return None
    finally:
        b.close()
    return None


def titled_windows(title):
    """Fenêtres d'Edge / Chrome (mode application) dont le titre est exactement `title` (plan B quand
    le processus du navigateur est introuvable)."""
    if not WINDOWS:
        return []
    out = []
    _U.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]

    def cb(h, _):
        if _U.IsWindowVisible(h):
            buf = ctypes.create_unicode_buffer(64)
            _U.GetClassNameW(h, buf, 64)
            if buf.value == CHROME_CLASS:
                t = ctypes.create_unicode_buffer(128)
                _U.GetWindowTextW(h, t, 128)
                if t.value == title:
                    out.append(h)
        return True
    _U.EnumWindows(_ENUM(cb), 0)
    return out


class Keep:
    """Quand la page doit-elle reprendre le clavier ? (sans Windows : testable partout)

    Windows ne rend pas le clavier à la page rangée dans le logiciel : ni quand on clique dedans, ni
    quand on revient d'une autre appli. Sans ça, la barre de recherche a le curseur mais rien ne s'écrit."""

    def __init__(self):
        self.click = 0.0      # dernier clic dans la page
        self.page = True      # la page avait le clavier la dernière fois
        self.away = False     # on revient d'une autre appli

    def step(self, now, front, inside, clicked, held, typing, menu):
        """front : le logiciel est devant ; inside : la page a le clavier ; clicked : clic dans la page ;
        held : bouton enfoncé ; typing : un champ du logiciel est en train d'être rempli."""
        if clicked:
            self.click = now
        if not front:
            self.away = True
            return False
        if menu:
            return False
        if inside:
            self.page, self.away, self.click = True, False, 0.0
            return False
        if now - self.click < 0.6 and self.click:  # on a cliqué dans la page : elle écrit
            return True
        if held:
            return False
        if typing and not (self.away and self.page):
            self.page = self.away = False
            return False
        return True


class Panel:
    """Le site rangé dans un cadre Tk (host_hwnd). start() en arrière-plan ; resize() depuis Tk."""

    def __init__(self, on_state=None):
        self.on_state = on_state or (lambda *_: None)
        self.state, self.detail = "idle", ""
        self.proc = self.hwnd = self.port = self.bpath = None
        self.top = self.border = 0
        self.pid = None
        self.size = (0, 0)
        self.lock = threading.Lock()
        self.online = True  # (tests : ne pas mettre le PC en ligne)
        self.service = None  # Promo (mf_promo.Service), branché par le logiciel
        self.bridge = None
        self.lock3d = threading.Lock()
        self.keep = Keep()  # à qui est le clavier

    def _set(self, state, detail=""):
        self.state, self.detail = state, detail
        log(f"{state} {detail}".strip())
        try:
            self.on_state(state, detail)
        except Exception:
            pass

    def alive(self):
        # la fenêtre rangée existe encore (le processus lancé peut avoir passé la main à un autre Edge)
        return bool(self.proc and self.hwnd and WINDOWS and _U.IsWindow(self.hwnd))

    # --- démarrage
    def start(self, host_hwnd, screen_xy, size, browser=None, url=None):
        if self.state == "loading" or self.alive():
            return
        self.size = size
        self._set("loading")
        threading.Thread(target=self._start, args=(host_hwnd, screen_xy, size, browser, url), daemon=True).start()

    def _close_old(self):
        """Un ancien Edge de cette page encore ouvert (logiciel fermé brutalement, ou Edge resté en
        arrière-plan) : fermé, sinon il prendrait la nouvelle fenêtre (impossible à ranger)."""
        pf = profile_dir() / "DevToolsActivePort"
        try:
            port, bpath = pf.read_text(encoding="utf-8").splitlines()[:2]
            b = T.CDP(f"ws://127.0.0.1:{int(port)}{bpath.strip()}")
            try:
                b.ws.send(json.dumps({"id": 1, "method": "Browser.close"}))
            finally:
                b.close()
            time.sleep(1.5)
            log("ancien navigateur de la page fermé")
        except Exception:
            pass
        T.kill_profile(profile_dir())
        try:
            pf.unlink(missing_ok=True)
        except OSError:
            pass

    def _start(self, host_hwnd, screen_xy, size, browser, url):
        try:
            if not WINDOWS:
                raise EmbedError("seulement sur Windows")
            browser = browser or T.find_browser()
            if not browser:
                raise EmbedError("Edge ou Chrome introuvable sur ce PC")
            first = not C.load_config().get("panel_paired")
            url = url or start_url(online=self.online)
            profile_dir().mkdir(parents=True, exist_ok=True)
            self._close_old()
            w, h = size
            self.proc = subprocess.Popen(launch_args(browser, url, *screen_xy, w, h), stdin=subprocess.DEVNULL,
                                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                self.port, self.bpath = T._wait_port(profile_dir() / "DevToolsActivePort", self.proc, 30)
            except T.TunebatError as e:
                if self.proc.poll() == 0:  # lancement repris par un autre Edge ouvert sur ce profil
                    raise EmbedError("un Edge déjà ouvert a pris la page : réessaie (il vient d'être fermé)")
                raise EmbedError(str(e))
            # Le processus lancé n'est pas toujours celui qui affiche la fenêtre : Edge passe parfois
            # la main à un autre processus (mise à jour en attente…) puis se ferme. On demande à Edge
            # lui-même son vrai processus.
            hwnd, end, pid = None, time.time() + 20, None
            while not hwnd and time.time() < end:
                if pid is None or (pid == self.proc.pid and self.proc.poll() is not None):
                    pid = browser_pid(self.port, self.bpath) or self.proc.pid
                wins = browser_windows(pid) or (titled_windows("Melofinds") if self.proc.poll() is not None else [])
                hwnd = wins[0] if wins else None
                if not hwnd:
                    if pid == self.proc.pid and self.proc.poll() is not None and not browser_pid(self.port, self.bpath):
                        raise EmbedError("le navigateur s'est fermé")
                    time.sleep(0.1)
            self.pid = pid
            log(f"fenêtre trouvée (processus {pid}{'' if pid == self.proc.pid else ', relancé par Edge'})")
            if not hwnd:
                raise EmbedError("fenêtre du navigateur introuvable")
            self.hwnd = hwnd
            self._attach(host_hwnd)
            self._measure()
            self._bridge()
            if first:
                try:
                    cfg = C.load_config()
                    cfg["panel_paired"] = True
                    C.save_config(cfg)
                except OSError as e:  # réglage non noté : la page sera simplement reliée de nouveau
                    log(f"réglage non enregistré : {e}")
            self._set("ready")
            threading.Thread(target=self.mode3d_sync, daemon=True).start()
        except Exception as e:
            self._set("error", str(e)[:200])
            self.close()
            T.kill_profile(profile_dir())  # pas de fenêtre Edge laissée par-dessus le logiciel

    def _attach(self, host):
        h = self.hwnd
        st = _GETL(h, GWL_STYLE)
        st = (st & ~(WS_POPUP | WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX)) | WS_CHILD
        _SETL(h, GWL_STYLE, st)
        ex = _GETL(h, GWL_EXSTYLE)
        _SETL(h, GWL_EXSTYLE, ex & ~(WS_EX_APPWINDOW | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_DLGMODALFRAME))
        ctypes.set_last_error(0)
        if not _U.SetParent(h, host) and ctypes.get_last_error():
            raise EmbedError(f"rangement de la fenêtre refusé par Windows (erreur {ctypes.get_last_error()})")
        w, h_ = self.size
        _U.SetWindowPos(h, None, 0, 0, w, h_, SWP_NOZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW | SWP_NOACTIVATE)
        _U.ShowWindow(h, 5)  # SW_SHOW

    def _eval(self, expr):
        page = site_page(self.port)
        c = T.CDP(page["webSocketDebuggerUrl"])
        try:
            return c.eval(expr)
        finally:
            c.close()

    def _measure(self):
        """Mesure la barre de titre du navigateur pour la cacher (au-dessus du cadre)."""
        try:
            time.sleep(0.4)
            r = self._eval("JSON.stringify({ow: outerWidth, oh: outerHeight, iw: innerWidth, ih: innerHeight})")
            m = json.loads(r) if isinstance(r, str) else r
            self.top, self.border = frame_sizes(m, self.size[0])
            log(f"mesures {m} → barre de titre {self.top}px, bord {self.border}px")
        except Exception as e:
            self.top = self.border = 0
            log(f"mesure impossible : {e}")
        self.resize(*self.size)

    def _bridge(self):
        if not self.service:
            return
        old, self.bridge = self.bridge, None
        if old:
            try:
                old.close()
            except Exception:
                pass
        try:
            self.bridge = Bridge(self.port, self.service, C.WEB_APP)
            self.service.emit = self.bridge.event
            log("pont Promo prêt")
        except Exception as e:
            self.bridge = None
            log(f"pont Promo impossible : {e}")
        if not getattr(self, "_keeper", None):
            self._keeper = threading.Thread(target=self._keep_bridge, daemon=True, name="melofinds-pont")
            self._keeper.start()

    def _keep_bridge(self, every=4.0):
        """Le lien page ↔ logiciel ne doit jamais rester coupé : sinon la page envoie ses prods par
        ntfy.sh (souvent limité) et elles « attendent sur le PC » pour toujours. Vérifié toutes les
        4 s : lien perdu, ou page rechargée sans lui → recréé tout de suite."""
        while self.proc and self.service:
            time.sleep(every)
            if not self.alive():
                continue
            br = self.bridge
            try:
                ok = bool(br and br.alive and br.linked())
            except Exception:
                ok = False
            if not ok:
                log("pont Promo perdu : recréé")
                self._bridge()
        self._keeper = None

    def event(self, ev):
        if self.bridge and self.bridge.alive:
            self.bridge.event(ev)
            return True
        return False

    def open_view(self, view):
        """Affiche une page du site (Rechercher / Promo) : directement dans la page (sans passer
        par le pont), et le pont est recréé s'il n'est plus là."""
        if not self.alive():
            return False
        view = view if view in ("search", "train", "promo", "promo3d", "promo3d-pc") else "search"

        def go():
            if self.service and not (self.bridge and self.bridge.alive):
                self._bridge()
            try:
                if view == "promo3d-pc":  # le studio 3D pour la Promo du logiciel (ton projet en cours)
                    self._eval("(window.mfW3OpenPc ? (mfW3OpenPc(), 1) : (location.hash = 'promo', 0))")
                elif view == "promo3d":  # le studio 3D (Promo du site)
                    self._eval("(window.mfW3Open ? (mfW3Open(), 1) : (location.hash = 'promo', 0))")
                else:
                    self._eval(f"(window.mfShowView ? (mfShowView('{view}'), 1) : (location.hash = '{view}', 0))")
            except Exception as e:
                log(f"page {view} non affichée : {e}")
        threading.Thread(target=go, daemon=True).start()
        return True

    # --- depuis Tk
    def move_to(self, host_hwnd, size):
        """La fenêtre du site change de cadre (page Rechercher ↔ studio 3D dans Promo)."""
        if not (WINDOWS and self.alive()):
            return False
        try:
            _U.SetParent(self.hwnd, host_hwnd)
            self.resize(*size)
            _U.ShowWindow(self.hwnd, 5)  # SW_SHOW
            return True
        except Exception as e:
            log(f"changement de cadre impossible : {e}")
            return False

    def resize(self, w, h):
        self.size = (int(w), int(h))
        if WINDOWS and self.hwnd:
            try:
                b = self.border  # bords et barre de titre du navigateur : hors du cadre (cachés)
                _U.MoveWindow(self.hwnd, -b, -self.top, int(w) + 2 * b, int(h) + self.top + b, True)
            except Exception:
                pass

    def show(self, host_hwnd, size):
        """Retour sur la page : la fenêtre du site revient dans son cadre et se redessine
        (sinon le navigateur, caché un moment, peut rester blanc)."""
        if not (WINDOWS and self.alive()):
            return False
        try:
            if _U.GetParent(self.hwnd) != host_hwnd:
                _U.SetParent(self.hwnd, host_hwnd)
            _U.ShowWindow(self.hwnd, 5)  # SW_SHOW
            w, h = int(size[0]), int(size[1])
            self.resize(w + 1, h)  # petit changement de taille : le navigateur repeint tout
            self.resize(w, h)
            _U.RedrawWindow(self.hwnd, None, None, RDW_ALL)
        except Exception as e:
            log(f"réaffichage impossible : {e}")
            return False
        threading.Thread(target=lambda: self._quiet_eval("window.dispatchEvent(new Event('resize')), 1"), daemon=True).start()
        return True

    def _quiet_eval(self, expr):
        try:
            self._eval(expr)
        except Exception:
            pass

    # --- mode 3D du site (Réglages → « Activer le mode 3D »)
    # Le site garde lui-même ce réglage (sa roue « Paramètres » le change aussi). Ici : « mode3d » =
    # dernière valeur connue, « mode3d_wait » = choix fait ici, pas encore donné à la page.
    def mode3d(self, want=None, tries=1):
        """Lit (want=None) ou change le mode 3D du site. None : la page ne répond pas (encore)."""
        arg = "" if want is None else ("true" if want else "false")
        for i in range(tries):
            try:
                r = self._eval(f"(window.mfMode3d ? mfMode3d({arg}) : null)")
                if isinstance(r, bool):
                    return r
            except Exception:
                pass
            if i + 1 < tries:
                time.sleep(0.5)
        return None

    def mode3d_sync(self, tries=30):
        """Donne à la page le choix en attente, sinon note celui de la page. Renvoie la valeur connue."""
        with self.lock3d:
            cfg = C.load_config()
            wait, val = bool(cfg.get("mode3d_wait")), bool(cfg.get("mode3d"))
            r = self.mode3d(val if wait else None, tries)
            if r is None:
                return val  # page pas prête : gardé pour la prochaine ouverture
            cfg = C.load_config()
            if bool(cfg.get("mode3d_wait")) and bool(cfg.get("mode3d")) != val:
                return bool(cfg.get("mode3d"))  # changé entre-temps : la demande suivante s'en occupe
            if bool(cfg.get("mode3d")) != r or cfg.get("mode3d_wait"):
                cfg["mode3d"] = r
                cfg.pop("mode3d_wait", None)
                C.save_config(cfg)
            return r

    def focus(self):
        """Donne le clavier au site (toutes les touches, ⌫ compris)."""
        if not (WINDOWS and self.alive()):
            return
        try:
            me = _K32.GetCurrentThreadId()
            other = _U.GetWindowThreadProcessId(self.hwnd, None)
            tied = bool(other and other != me and _U.AttachThreadInput(me, other, True))
            try:
                _U.SetFocus(self.hwnd)
            finally:
                if tied:
                    _U.AttachThreadInput(me, other, False)
        except Exception:
            pass

    def guard(self, typing=False):
        """À appeler souvent depuis Tk : rend le clavier à la page quand il faut. typing : un champ du logiciel l'a."""
        if not (WINDOWS and self.alive()) or not _U.IsWindowVisible(self.hwnd):
            return False

        def ours(h):
            return bool(h) and (h == self.hwnd or bool(_U.IsChild(self.hwnd, h)))

        keys = [_U.GetAsyncKeyState(k) for k in (1, 2)]  # boutons gauche et droit : enfoncé, ou cliqué depuis la dernière fois
        pt, g = wintypes.POINT(), _GUI(cbSize=ctypes.sizeof(_GUI))
        _U.GetCursorPos(ctypes.byref(pt))
        front = _U.GetForegroundWindow() == _U.GetAncestor(self.hwnd, 2)  # GA_ROOT
        if not _U.GetGUIThreadInfo(0, ctypes.byref(g)):
            return False
        if self.keep.step(time.time(), front, ours(g.hwndFocus), any(k & 0x8001 for k in keys) and ours(_U.WindowFromPoint(pt)),
                          any(k & 0x8000 for k in keys), typing, bool(g.flags & 0x1E)):  # 0x1E : menu ouvert, fenêtre déplacée
            self.focus()
            return True
        return False

    def navigate(self, url):
        """Ouvre une adresse du site (recherche, lien de prod) dans la page."""
        if not self.alive():
            return False
        try:
            self._eval(f"location.href = {json.dumps(url)}; 1")
            return True
        except Exception as e:
            log(f"navigation impossible : {e}")
            return False

    def close(self):
        """Ferme proprement le navigateur de la page (avec le logiciel)."""
        with self.lock:
            proc, port, bpath = self.proc, self.port, self.bpath
            self.proc = self.hwnd = None
            br, self.bridge = self.bridge, None
        if br:
            br.close()
        if not proc:
            return
        try:
            if port:  # même si le processus lancé a passé la main : Edge se ferme par DevTools
                b = T.CDP(f"ws://127.0.0.1:{port}{bpath}")
                try:
                    b.ws.send(json.dumps({"id": 1, "method": "Browser.close"}))
                finally:
                    b.close()
            proc.wait(timeout=5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass


# ---------------------------------------------------------------------------
# Pont site ↔ logiciel (page Promo) : le site appelle window.mfPc.call(cmd, args) ; les sons
# et vidéos du PC lui sont servis à l'adresse …/__mfpc/<jeton> (interceptée ici, jamais sur
# internet). Seulement pour le site Melofinds, dans la fenêtre du logiciel.

SHIM = r"""(() => {
  if (window.mfPc || typeof mfPcBridge !== 'function') return;
  const wait = new Map(); const fns = new Set(); let n = 0;
  window.mfPc = {
    app: 1, // ce logiciel sait répondre à « lib » et « app… » (mf_app.py)
    call(cmd, args) {
      return new Promise((ok, no) => {
        const id = ++n;
        wait.set(id, { ok, no });
        // commandes rapides : jamais d'attente sans fin si le lien vient de tomber (la page passe alors par ntfy.sh)
        if (['send', 'status', 'pairwin', 'unblock', 'hello'].includes(cmd)) setTimeout(() => { if (wait.delete(id)) no(new Error('le logiciel ne répond pas')); }, 8000);
        try { mfPcBridge(JSON.stringify({ id, cmd, args: args || {} })); } catch (e) { wait.delete(id); no(e); }
      });
    },
    on(fn) { fns.add(fn); return () => fns.delete(fn); },
    url(token) { return `${location.origin}${location.pathname.replace(/[^/]*$/, '')}__mfpc/${token}`; },
  };
  window.__mfPcReply = (id, ok, data) => { const w = wait.get(id); if (!w) return; wait.delete(id); if (ok) w.ok(data); else w.no(new Error(String(data || 'erreur'))); };
  window.__mfPcEvent = (e) => { fns.forEach((f) => { try { f(e); } catch (x) { /* rien */ } }); };
  // Liens externes (YouTube, Tunebat…) : dans ton vrai Chrome, pas dans cette fenêtre
  // (sinon Google / YouTube demandent « je ne suis pas un robot »).
  const ext = (u) => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) && x.origin !== location.origin ? x.href : null; } catch { return null; } };
  const out = (u) => { try { mfPcBridge(JSON.stringify({ id: ++n, cmd: 'open-url', args: { url: u } })); return true; } catch { return false; } };
  const onLink = (e) => {
    if (e.defaultPrevented || (e.type === 'auxclick' && e.button !== 1)) return;
    const a = e.target.closest && e.target.closest('a[href]');
    const u = a && ext(a.href);
    if (u && out(u)) e.preventDefault();
  };
  addEventListener('click', onLink); // après les gestionnaires du site (lecture dans la page…)
  addEventListener('auxclick', onLink);
  const wopen = window.open.bind(window);
  window.open = (u, ...r) => { const x = u && ext(String(u)); return x && out(x) ? null : wopen(u, ...r); };
  window.dispatchEvent(new Event('mfpc-ready'));
})();"""

# Ouvre un lien dans le vrai Chrome de l'utilisateur (donné par mf_gui au démarrage).
OPEN_URL = None


def _open_default(url):
    import webbrowser
    webbrowser.open(url)


MIME = {".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska",
        ".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".flac": "audio/flac", ".ogg": "audio/ogg",
        ".aac": "audio/aac", ".opus": "audio/ogg", ".jpg": "image/jpeg", ".png": "image/png"}
CHUNK = 2 * 1024 * 1024


def parse_range(header, size):
    """« bytes=a-b » → (début, fin incluse) bornés, ou None."""
    import re
    m = re.match(r"bytes=(\d*)-(\d*)$", str(header or "").strip())
    if not m or size <= 0:
        return None
    a, b = m.group(1), m.group(2)
    if a == "":
        n = int(b or 0)
        start, end = max(0, size - n), size - 1
    else:
        start = int(a)
        end = min(size - 1, int(b) if b else start + CHUNK - 1)
    if start >= size or end < start:
        return None
    return start, min(end, start + CHUNK - 1)


class Bridge:
    def __init__(self, port, service, allowed_prefix, log_fn=log):
        import base64
        self.b64 = base64.b64encode
        self.service, self.allowed, self.log = service, allowed_prefix, log_fn
        page = site_page(port, allowed_prefix)
        self.ws = T.WS(page["webSocketDebuggerUrl"])
        self.lock = threading.Lock()
        self.n = 0
        self.wait = {}
        self.alive = True
        threading.Thread(target=self._read, daemon=True).start()
        self.call("Runtime.enable")
        self.call("Runtime.addBinding", {"name": "mfPcBridge"})
        self.call("Page.enable")
        self.call("Page.addScriptToEvaluateOnNewDocument", {"source": SHIM})
        self.call("Fetch.enable", {"patterns": [{"urlPattern": "*__mfpc/*", "requestStage": "Request"}]})
        self.call("Runtime.evaluate", {"expression": SHIM})
        threading.Thread(target=self._outbox, daemon=True).start()

    def _outbox(self):
        """Réponses du programme en ligne à ce site (prod reçue, clé / BPM…) : tout de suite, sans internet."""
        while self.alive:
            for d in C.outbox_take():
                if time.time() - float(d.get("time") or 0) > 600:  # réponse ancienne (logiciel fermé) : ignorée
                    continue
                self.event({"type": "pc-msg", "code": d.get("code"), "message": d.get("message"), "time": d.get("time")})
            time.sleep(0.4)

    def send(self, method, params=None):
        with self.lock:
            self.n += 1
            i = self.n
            self.ws.send(json.dumps({"id": i, "method": method, "params": params or {}}))
        return i

    def call(self, method, params=None, timeout=15):
        ev = threading.Event()
        box = {}
        with self.lock:
            self.n += 1
            i = self.n
            self.wait[i] = (ev, box)
            self.ws.send(json.dumps({"id": i, "method": method, "params": params or {}}))
        if not ev.wait(timeout):
            self.wait.pop(i, None)
            raise EmbedError(f"{method} : pas de réponse")
        if "error" in box:
            raise EmbedError(str(box["error"]))
        return box.get("result") or {}

    def _read(self):
        while self.alive:
            try:
                msg = json.loads(self.ws.recv())
            except Exception:
                self.alive = False
                break
            if "id" in msg:
                w = self.wait.pop(msg["id"], None)
                if w:
                    ev, box = w
                    if "error" in msg:
                        box["error"] = (msg["error"] or {}).get("message")
                    else:
                        box["result"] = msg.get("result")
                    ev.set()
                continue
            method, p = msg.get("method"), msg.get("params") or {}
            if method == "Runtime.bindingCalled" and p.get("name") == "mfPcBridge":
                threading.Thread(target=self._command, args=(p.get("payload"),), daemon=True).start()
            elif method == "Fetch.requestPaused":
                threading.Thread(target=self._serve, args=(p,), daemon=True).start()

    def linked(self):
        """La page a bien le lien (après un rechargement, il est remis tout seul ; sinon on le remet)."""
        r = self.call("Runtime.evaluate", {"expression": "typeof window.mfPc === 'object' && typeof window.mfPcBridge === 'function'",
                                           "returnByValue": True}, 5)
        if (r.get("result") or {}).get("value") is True:
            return True
        if not self._page_ok():
            return True  # autre page affichée (lien externe…) : rien à relier
        self.call("Runtime.evaluate", {"expression": SHIM})
        r = self.call("Runtime.evaluate", {"expression": "typeof window.mfPc === 'object'", "returnByValue": True}, 5)
        return (r.get("result") or {}).get("value") is True

    def _page_ok(self):
        try:
            r = self.call("Runtime.evaluate", {"expression": "location.href", "returnByValue": True}, 5)
            return str((r.get("result") or {}).get("value") or "").startswith(self.allowed)
        except EmbedError:
            return False

    def js(self, expr):
        try:
            self.send("Runtime.evaluate", {"expression": expr})
        except Exception:
            pass

    def event(self, ev):
        self.js(f"window.__mfPcEvent && __mfPcEvent({json.dumps(ev, ensure_ascii=True)})")

    def _command(self, payload):
        try:
            req = json.loads(payload)
            rid, cmd, args = int(req["id"]), str(req["cmd"])[:40], req.get("args") or {}
        except (ValueError, KeyError, TypeError):
            return
        if not self._page_ok():  # seulement le site Melofinds
            self.js(f"__mfPcReply({rid}, false, {json.dumps('page non autorisée')})")
            return

        if cmd == "open-url":  # lien externe de la page → le vrai navigateur de l'utilisateur
            url = str(args.get("url") or "")[:2000]
            if url.startswith(("https://", "http://")) and not any(c in url for c in "\r\n\"<> "):
                try:
                    (OPEN_URL or _open_default)(url)
                except Exception as e:
                    self.log(f"lien non ouvert : {e}")
            self.js(f"__mfPcReply({rid}, true, null)")
            return

        if cmd == "paste":  # « Coller » du clic droit : comme Ctrl+V dans le champ choisi
            k = {"modifiers": 2, "key": "v", "code": "KeyV", "windowsVirtualKeyCode": 86}
            self.send("Input.dispatchKeyEvent", {"type": "rawKeyDown", "commands": ["paste"], **k})
            self.send("Input.dispatchKeyEvent", {"type": "keyUp", **k})
            self.js(f"__mfPcReply({rid}, true, null)")
            return

        def progress(text="", pct=None):
            self.event({"type": "progress", "id": rid, "cmd": cmd, "text": str(text)[:200], "pct": pct})
        try:
            res = self.service.call(cmd, args, progress)
            self.js(f"__mfPcReply({rid}, true, {json.dumps(res, ensure_ascii=True)})")
        except Exception as e:
            self.log(f"Promo {cmd} : {e}")
            self.js(f"__mfPcReply({rid}, false, {json.dumps(str(e)[:300], ensure_ascii=True)})")

    def _serve(self, p):
        rid = p.get("requestId")
        req = p.get("request") or {}
        url = str(req.get("url") or "")
        token = url.split("__mfpc/", 1)[-1].split("?", 1)[0].split("/", 1)[0]
        path = self.service.files.get(token) if url.startswith(self.allowed) else None
        try:
            if not path or not path.exists():
                self.send("Fetch.fulfillRequest", {"requestId": rid, "responseCode": 404, "body": ""})
                return
            size = path.stat().st_size
            headers = {k.lower(): v for k, v in (req.get("headers") or {}).items()}
            rng = parse_range(headers.get("range"), size)
            if rng is None and size > CHUNK and path.suffix.lower() not in (".jpg", ".png"):
                rng = (0, CHUNK - 1)  # gros fichier : par morceaux (le lecteur redemande la suite)
            with open(path, "rb") as f:
                if rng:
                    f.seek(rng[0])
                    data = f.read(rng[1] - rng[0] + 1)
                else:
                    data = f.read()
            hs = [{"name": "Content-Type", "value": MIME.get(path.suffix.lower(), "application/octet-stream")},
                  {"name": "Accept-Ranges", "value": "bytes"}, {"name": "Cache-Control", "value": "no-store"},
                  {"name": "Content-Length", "value": str(len(data))}]
            if rng:
                hs.append({"name": "Content-Range", "value": f"bytes {rng[0]}-{rng[0] + len(data) - 1}/{size}"})
            self.send("Fetch.fulfillRequest", {"requestId": rid, "responseCode": 206 if rng else 200, "responseHeaders": hs,
                                               "body": self.b64(data).decode()})
        except Exception as e:
            self.log(f"Promo : fichier non servi ({e})")
            try:
                self.send("Fetch.failRequest", {"requestId": rid, "errorReason": "Failed"})
            except Exception:
                pass

    def close(self):
        self.alive = False
        self.ws.close()
