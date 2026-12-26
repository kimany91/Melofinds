"""Essai sur un vrai Windows : la barre de recherche du logiciel reçoit-elle toujours le clavier ?
On clique et on tape comme une personne (SendInput), après chaque façon de perdre le clavier."""
import ctypes
import json
import os
import subprocess
import sys
import threading
import time
import tkinter as tk
from ctypes import wintypes
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pc"))
import mf_embed as E  # noqa: E402

U, K = ctypes.WinDLL("user32"), ctypes.WinDLL("kernel32")
U.GetAncestor.restype = U.GetForegroundWindow.restype = U.FindWindowW.restype = wintypes.HWND
U.GetAncestor.argtypes = [wintypes.HWND, ctypes.c_uint]
U.SetForegroundWindow.argtypes = U.IsIconic.argtypes = [wintypes.HWND]
U.IsChild.argtypes = [wintypes.HWND, wintypes.HWND]
U.IsWindowVisible.argtypes = [wintypes.HWND]
U.GetAsyncKeyState.restype = ctypes.c_short
U.WindowFromPoint.argtypes, U.WindowFromPoint.restype = [wintypes.POINT], wintypes.HWND
U.MoveWindow.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.BOOL]
U.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]


class GUI(ctypes.Structure):
    _fields_ = [("cb", wintypes.DWORD), ("flags", wintypes.DWORD)] + [(n, wintypes.HWND) for n in ("active", "focus", "capture", "menu", "size", "caret")] + [("rc", wintypes.RECT)]


def who(h):
    b = ctypes.create_unicode_buffer(80)
    U.GetClassNameW(wintypes.HWND(h or 0), b, 80)
    return b.value


def focus_of():
    g = GUI()
    g.cb = ctypes.sizeof(g)
    U.GetGUIThreadInfo(0, ctypes.byref(g))
    return f"actif={who(g.active)} clavier={who(g.focus)}"


def click(x, y):
    U.SetCursorPos(int(x), int(y))
    time.sleep(0.15)
    U.mouse_event(2, 0, 0, 0, 0)
    time.sleep(0.05)
    U.mouse_event(4, 0, 0, 0, 0)
    time.sleep(0.5)


def typ(s):
    for c in s.upper():
        U.keybd_event(ord(c), 0, 0, 0)
        time.sleep(0.02)
        U.keybd_event(ord(c), 0, 2, 0)
        time.sleep(0.04)
    time.sleep(0.5)


def inside(self, h):
    return bool(h) and (h == self.hwnd or bool(U.IsChild(self.hwnd, h)))


def guard(self, typing=False):
    """PROTOTYPE (ira dans mf_embed.Panel)."""
    if not self.alive() or not U.IsWindowVisible(self.hwnd):
        return False
    keys = [U.GetAsyncKeyState(k) for k in (1, 2)]
    pressed = any(k & 0x8001 for k in keys)
    top, g = U.GetAncestor(self.hwnd, 2), GUI()
    g.cb = ctypes.sizeof(g)
    if U.GetForegroundWindow() != top or not U.GetGUIThreadInfo(0, ctypes.byref(g)) or g.flags & 0x1E or inside(self, g.focus):
        return False
    pt = wintypes.POINT()
    U.GetCursorPos(ctypes.byref(pt))
    if (pressed and inside(self, U.WindowFromPoint(pt))) or not (typing or pressed):
        self.focus()
        return True
    return False


def main():
    root = tk.Tk()
    root.title("Essai clavier")
    root.geometry("1040x700+40+40")
    side = tk.Entry(root)
    side.pack(fill="x")
    host = tk.Frame(root)
    host.pack(fill="both", expand=True)
    root.update()
    panel = E.Panel()
    panel.online = False
    panel.start(host.winfo_id(), (host.winfo_rootx(), host.winfo_rooty()), (host.winfo_width(), host.winfo_height()))
    count = [0]

    def keep():
        try:
            w = root.focus_get()
        except KeyError:
            w = None
        count[0] += bool(guard(panel, bool(w and w.winfo_viewable() and w.winfo_class() == "Entry")))
        root.after(60, keep)
    keep()
    out, top = [], U.GetAncestor(root.winfo_id(), 2)
    ox, oy = host.winfo_rootx(), host.winfo_rooty()

    def ui(fn):
        ev = threading.Event()
        root.after(0, lambda: (fn(), ev.set()))
        ev.wait(5)

    def spot():
        return json.loads(panel._eval("(()=>{const i=document.querySelector('#prompt');scrollTo(0,0);i.value='';const r=i.getBoundingClientRect(),d=devicePixelRatio;return JSON.stringify([(r.x+r.width/2)*d,(r.y+r.height/2)*d])})()"))

    def tries(name, before, clicks=True):
        try:
            x, y = spot()
            before()
            time.sleep(0.8)
            f0 = focus_of()
            if clicks:
                click(ox + x, oy + y)
            typ("zed")
            r = json.loads(panel._eval("JSON.stringify([document.querySelector('#prompt').value,document.hasFocus(),document.activeElement.id])"))
            out.append({"cas": name, "ok": r[0] == "zed", "champ": r, "avant": f0, "apres": focus_of()})
        except Exception as e:
            out.append({"cas": name, "ok": False, "err": repr(e)[:200]})
        print(json.dumps(out[-1], ensure_ascii=False), flush=True)

    def other():  # une autre appli passe devant
        p = subprocess.Popen(["notepad.exe"])
        time.sleep(3)
        U.MoveWindow(U.GetForegroundWindow(), 700, 500, 300, 200, True)  # à côté de la barre de recherche
        time.sleep(0.5)
        print("devant :", who(U.GetForegroundWindow()), flush=True)
        return p

    def run():
        t0 = time.time()
        while panel.state not in ("ready", "error") and time.time() - t0 < 60:
            time.sleep(0.3)
        print("état", panel.state, panel.detail, flush=True)
        time.sleep(4)
        keeps = []
        tries("ouverture", lambda: click(500, 52))
        tries("ouverture + panel.focus", lambda: ui(panel.focus))
        tries("sans cliquer après focus", lambda: (panel._eval("document.querySelector('#prompt').focus(),1"), ui(panel.focus)), False)
        tries("clavier pris par le logiciel", lambda: ui(root.focus_force))
        tries("champ du logiciel", lambda: ui(side.focus_force))
        typ("abc")  # le champ du logiciel garde le clavier tant qu'on ne clique pas dans la page
        ui(lambda: side.delete(0, "end"))
        ui(side.focus_force)
        typ("abc")
        got = []
        ui(lambda: got.append(side.get()))
        out.append({"cas": "écrire dans un champ du logiciel", "ok": got == ["abc"], "champ": got})
        print(json.dumps(out[-1], ensure_ascii=False), flush=True)
        tries("autre appli puis barre de titre", lambda: (keeps.append(other()), click(500, 52)))
        tries("autre appli puis clic direct", lambda: (keeps.append(other())))
        tries("autre appli puis retour (alt-tab)", lambda: (keeps.append(other()), U.keybd_event(0x12, 0, 0, 0), U.SetForegroundWindow(top), U.keybd_event(0x12, 0, 2, 0)))
        tries("alt-tab, sans cliquer", lambda: (panel._eval("document.querySelector('#prompt').focus(),1"), ui(panel.focus), keeps.append(other()), U.keybd_event(0x12, 0, 0, 0), U.SetForegroundWindow(top), U.keybd_event(0x12, 0, 2, 0)), False)
        tries("réduit puis rouvert", lambda: (U.ShowWindow(top, 6), time.sleep(1.5), U.ShowWindow(top, 9), time.sleep(1)))
        tries("page cachée puis montrée", lambda: (ui(host.pack_forget), time.sleep(1), ui(lambda: host.pack(fill="both", expand=True)), ui(root.focus_force)))
        for p in keeps:
            p.kill()
        print("clavier rendu", count[0], "fois")
        print("BILAN", sum(o["ok"] for o in out), "/", len(out), flush=True)
        panel.close()
        os._exit(0 if out and all(o["ok"] for o in out) else 1)

    threading.Thread(target=run, daemon=True).start()
    root.mainloop()


main()
