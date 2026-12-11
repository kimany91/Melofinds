"""Page « Promo » du logiciel (Tk, sans navigateur) : ton son → paroles écrites par Whisper
(au mot près, corrigeables) → visuel → style → vidéo TikTok / Reels + description à copier.

Le travail lourd est dans mf_promo (Whisper, ffmpeg) ; cette page n'est que l'interface. Les
tâches longues tournent en arrière-plan et rendent la main à Tk par une file (jamais d'appel à
Tk depuis un autre fil).
"""

import base64
import queue
import re
import tempfile
import threading
import time
from pathlib import Path

import mf_core as C
import mf_gen as G
import mf_kinetic as K
import mf_trim as TR
import mf_promo as PM
import mf_textfx as TFX

PREVIEW_W, PREVIEW_H = 270, 480
DURS = (10, 15, 20, 30, 45, 60)
# police de Windows si les polices des sous-titres ne sont pas (encore) là
CAT_FALLBACK = {"Rap": "Impact", "Graffiti": "Segoe Print", "Arcade": "Consolas", "Glitch": "Impact", "Gothique": "Old English Text MT",
                "Rock": "Impact", "Futur": "Arial Black"}
DEFAULT_TAGS = "#rap #rapfr #spotify"


def _mmss(t):
    t = max(0.0, float(t or 0))
    return f"{int(t // 60)}:{int(t % 60):02d}.{int((t % 1) * 10)}"


def parse_time(text):
    m = re.fullmatch(r"\s*(?:(\d+):)?(\d+(?:[.,]\d+)?)\s*", str(text or ""))
    return int(m.group(1) or 0) * 60 + float(m.group(2).replace(",", ".")) if m else None


def norm_lines(lines, dur):
    """Lignes rangées dans l'ordre ; chacune reste jusqu'à la suivante (pas de trou)."""
    lines.sort(key=lambda x: x["s"])
    for i, ln in enumerate(lines):
        nxt = lines[i + 1] if i + 1 < len(lines) else None
        if nxt and (ln["e"] > nxt["s"] or nxt["s"] - ln["e"] <= 1.2):
            ln["e"] = nxt["s"]
        if not nxt:
            ln["e"] = min(dur, max(ln["e"], ln["s"] + 0.3))
    return lines


def description(title, tags, user):
    return PM.description(title, str(tags or "").split(), user)


def register_fonts():
    """Polices des sous-titres utilisables dans la fenêtre (Windows : pour ce programme seulement)."""
    if not C.WINDOWS:
        return
    try:
        import ctypes
        for f in Path(PM.fonts_dir()).glob("*.ttf"):
            ctypes.windll.gdi32.AddFontResourceExW(str(f), 0x10, 0)  # FR_PRIVATE
    except Exception:
        pass


def build(ctx):
    """ctx : tk, root, page, Btn, card, label, entry, scroll_area, toast, PLAYER, colors, ico, filedialog, on_show."""
    tk, root, Btn, card, label = ctx.tk, ctx.root, ctx.Btn, ctx.card, ctx.label
    BG, PANEL, PANEL2, PANEL3, FG, MUTED, FAINT, ACCENT, LINE, FONT, MONO = (
        ctx.colors[k] for k in ("BG", "PANEL", "PANEL2", "PANEL3", "FG", "MUTED", "FAINT", "ACCENT", "LINE", "FONT", "MONO"))
    PLAYER = ctx.PLAYER
    content = ctx.page("promo", "Promo", "Ta vidéo TikTok / Reels : tes paroles en sous-titres, au mot près, sur le visuel que tu choisis.")

    cfg0 = C.load_config()
    st = {"projects": None, "q": "", "more": False, "audio": None, "title": "", "label": "", "voice": True, "dur_total": 0.0,
          "vocals": None, "vocals_auto": False, "start": 0.0, "dur": 20, "wave": None, "trim": {"edge": "start", "step": 0.01, "loupe": 4, "loop": False}, "listen": None,
          "lines": [], "words": [], "mode": cfg0.get("promo_mode", "court"), "quality": cfg0.get("promo_quality", PM.QUALITY), "visuals": None, "bg": None, "style": cfg0.get("promo_style", "impact") if cfg0.get("promo_style") in PM.STYLES else "impact",
          "fx": cfg0.get("promo_fx", "pop") if cfg0.get("promo_fx") in TFX.FX else "pop",
          "warp": cfg0.get("promo_warp") if cfg0.get("promo_warp") in TFX.WARPS else "aucune", "kin": PM.clean_kin(cfg0.get("promo_kin")), "kplan": None,
          "pos": cfg0.get("promo_pos", "centre"), "scale": float(cfg0.get("promo_scale", 1.0) or 1.0), "busy": None, "result": None,
          "ig_url": None, "accounts": list(cfg0.get("promo_accounts") or PM.ACCOUNTS), "tags": cfg0.get("promo_tags", DEFAULT_TAGS),
          "keep": cfg0.get("promo_keep_tags", True), "frame": None, "playing": False, "cur": -1, "thumbs": {}, "fonts": False,
          # partie du visuel : début dans la vidéo, durée utilisée (None : jusqu'à la fin), vitesse
          "vis": {"start": 0.0, "len": None, "speed": 1.0}, "text": "", "gen": None, "gfeats": None, "vdur": 0.0, "pclip": None, "vstream": None, "vimg": None}
    q = queue.Queue()
    tmpdir = Path(tempfile.mkdtemp(prefix="melofinds-promo-ui-"))

    # ---------- tâches en arrière-plan → retour dans Tk
    def bg(fn, done=None, fail=None, busy=None):
        if busy:
            if st["busy"]:
                ctx.toast("Attends la fin de l'opération en cours")
                return
            st["busy"] = busy
            set_busy(busy, None)

        def run():
            try:
                q.put(("ok", done, fn(), busy))
            except Exception as e:  # message clair, jamais de plantage de la fenêtre
                q.put(("err", fail, e, busy))
        threading.Thread(target=run, daemon=True).start()

    def progress(text="", pct=None):
        q.put(("prog", None, (text, pct), None))

    def pump():
        try:
            while True:
                kind, cb, val, busy = q.get_nowait()
                if kind == "prog":
                    if st["busy"]:
                        set_busy(val[0] or st["busy"], val[1])
                    continue
                if busy:
                    st["busy"] = None
                    set_busy(None, None)
                if kind == "ok" and cb:
                    cb(val)
                elif kind == "err":
                    (cb or (lambda e: ctx.toast(f"Promo : {e}"[:200])))(val)
                elif kind == "call" and cb:
                    cb(val)
        except queue.Empty:
            pass
        root.after(120, pump)
    pump()

    def save_cfg(**kw):
        def w():
            cfg = C.load_config()
            cfg.update(kw)
            C.save_config(cfg)
        threading.Thread(target=w, daemon=True).start()

    # ---------- mise en page : étapes à gauche (défilent), aperçu à droite (fixe)
    cols = tk.Frame(content, bg=BG)
    cols.pack(fill="both", expand=True)
    right = tk.Frame(cols, bg=BG, width=PREVIEW_W + 20)
    right.pack(side="right", fill="y", padx=(16, 0))
    left_wrap = tk.Frame(cols, bg=BG)
    left_wrap.pack(side="left", fill="both", expand=True)
    left = ctx.scroll_area(left_wrap)

    def step(n, title):
        c = card(left, padx=16, pady=12)
        c.pack(fill="x", pady=(0, 10), padx=(0, 6))
        head = tk.Frame(c, bg=PANEL)
        head.pack(fill="x")
        tk.Label(head, text=str(n), bg=PANEL3, fg=ACCENT, font=(MONO, 9, "bold"), width=2).pack(side="left")
        label(head, title, 12, bold=True).pack(side="left", padx=(8, 0))
        body = tk.Frame(c, bg=PANEL)
        body.pack(fill="x", pady=(8, 0))
        return body

    def clear(fr):
        for w in fr.winfo_children():
            w.destroy()

    def chip(parent, text, cmd, on=False, dim=False):
        b = tk.Label(parent, text=text, bg=ACCENT if on else PANEL3, fg="#1b1204" if on else (FAINT if dim else FG),
                     font=(FONT, 9, "bold"), padx=9, pady=3, cursor="hand2")
        b.bind("<Button-1>", lambda e: cmd())
        return b

    # ---------- presets : Enregistrer / Enregistrer sous / Ouvrir (tout le réglage de ta Promo)
    pre_card = card(left, padx=16, pady=10)
    pre_card.pack(fill="x", pady=(0, 10), padx=(0, 6))
    s_pre = tk.Frame(pre_card, bg=PANEL)
    s_pre.pack(fill="x")

    s_sound = step(1, "Ton son")
    s_lyr = step(2, "Les paroles")
    s_vis = step(3, "Le visuel")
    s_sty = step(4, "Le style")
    s_out = step(5, "La vidéo")
    s_desc = step(6, "La description")

    # ---------- aperçu (droite)
    prev = tk.Canvas(right, width=PREVIEW_W, height=PREVIEW_H, bg="#000000", highlightthickness=1, highlightbackground=LINE)
    prev.pack(pady=(0, 8))
    ctl = tk.Frame(right, bg=BG)
    ctl.pack(fill="x")
    play_btn = Btn(ctl, "▶  Aperçu", lambda: toggle_play(), kind="primary", padx=14, pady=6)
    play_btn.pack(side="left")
    time_lbl = label(ctl, "", 9, MUTED, mono=True)
    time_lbl.pack(side="right")
    busy_lbl = label(right, "", 9, ACCENT, wrap=PREVIEW_W)
    busy_lbl.pack(fill="x", pady=(10, 2))
    busy_bar = ctx.Bar(right)
    st["bar"] = busy_bar

    def set_busy(text, pct):
        if not text:
            busy_lbl.configure(text="")
            busy_bar.pack_forget()
            for b in st.get("busy_btns", []):
                b.set(enabled=True)
            return
        busy_lbl.configure(text=text if pct is None else f"{text} {int(pct)} %")
        if not busy_bar.winfo_ismapped():
            busy_bar.pack(fill="x")
        busy_bar.set(None if pct is None else pct)

    def bar_tick():
        if st["busy"] and busy_bar.winfo_ismapped():
            busy_bar.tick()
        root.after(40, bar_tick)
    bar_tick()

    def font_for(px, style=None):
        sty = PM.STYLES.get(style or st["style"]) or PM.STYLES["impact"]
        fam = sty["sys"] if st["fonts"] and C.WINDOWS else CAT_FALLBACK.get(sty["cat"], "Impact")
        return (fam, -max(8, int(px)))

    def draw_preview():
        prev.delete("all")
        if st["frame"]:
            prev.create_image(0, 0, image=st["frame"], anchor="nw")
        else:
            prev.create_text(PREVIEW_W / 2, PREVIEW_H / 2, text="Aperçu\n(choisis un visuel)", fill="#6f727b", font=(FONT, 11), justify="center")
        draw_sub()

    def fx_now(i):
        """État de l'animation de la ligne i à l'instant joué (immobile à l'arrêt)."""
        ln = st["lines"][i]
        if not st["playing"] or st["fx"] == "aucune":
            return None
        t = PLAYER.position() / 1000 - st["start"] - ln["s"]
        sty = PM.STYLES.get(st["style"], PM.STYLES["impact"])
        text = K.join_elided(ln["t"])
        shown = PM._ass_text(text, sty["case"])
        return TFX.state(st["fx"], max(0, int(t * TFX.FPS)), max(0.05, ln["e"] - ln["s"]), len(shown), TFX.seed_of(text, i), shown)

    def giant():
        return st["kin"]["layout"] != "classique"

    def kin_plan():
        """Plan du texte géant (mots, places, couleurs, réactions au son), recalculé si besoin.
        À l'arrêt : le texte au calme (sans les réactions au son), pour bien voir la mise en page."""
        kin = dict(st["kin"], adapt=st["kin"]["adapt"] and st["playing"])
        feats = None
        if kin["adapt"]:
            if st["gfeats"] and st["gfeats"][0] == gen_key():
                feats = st["gfeats"][1]
            elif st["audio"] and not st.get("kfeats_wait"):
                st["kfeats_wait"] = True
                with_feats(lambda f: (st.update(kfeats_wait=False), draw_sub()))
        lines = [ln for ln in st["lines"] if ln["t"].strip()]
        key = (repr([(ln["t"], ln["s"], ln["e"], ln.get("wo")) for ln in lines]), st["style"], st["pos"], st["scale"], repr(kin), id(feats))
        if not st["kplan"] or st["kplan"][0] != key:
            sty = PM.STYLES.get(st["style"], PM.STYLES["impact"])
            measure = K.measurer(PM.fonts_dir() / PM.FONT_FILES.get(sty["font"], ""))
            plan = K.plan(lines, sty["font"], measure, kin["layout"], st["pos"], st["scale"], sty["case"], kin["ink"], kin["accent"],
                          kin["adapt"], feats, marge=kin.get("marge", 0.0))
            st["kplan"] = (key, plan)
        return st["kplan"][1]

    def draw_kin(i):
        """Texte géant dans l'aperçu (comme la vidéo, en réduit)."""
        lines = [ln for ln in st["lines"] if ln["t"].strip()]
        if not lines:
            return
        if st["playing"]:
            t = PLAYER.position() / 1000 - st["start"]
        else:  # à l'arrêt : la ligne entière, pour voir la mise en page
            ln = st["lines"][i] if 0 <= i < len(st["lines"]) and st["lines"][i]["t"].strip() else lines[0]
            t = ln["e"] - 0.04
        sty = PM.STYLES.get(st["style"], PM.STYLES["impact"])
        desc = K.FONT_DESC.get(sty["font"], 0.3)
        k = PREVIEW_W / PM.W
        hexc = lambda c: "#%02x%02x%02x" % tuple(c)
        for p in kin_plan():
            if not (p["t0"] <= t < p["t1"]) or p["alpha"] < 0.4:
                continue
            em = p["em"] * p["sc"]
            f = font_for(em * k)
            x, y = (p["x"] + p["dx"]) * k, (p["y"] + desc * p["em"]) * k
            kw = dict(text=p["w"], font=f, anchor="sw", tags="sub")
            if p["split"]:
                prev.create_text(x + p["split"] * k, y, fill=hexc(p["alt"]), **kw)
            edge = "#ffffff" if tuple(p["col"]) == K.INKS["noir"] else "#0c0c0c"
            for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                prev.create_text(x + dx, y + dy, fill=edge, **kw)
            prev.create_text(x, y, fill=hexc(p["col"]), **kw)

    def draw_sub():
        prev.delete("sub")
        i = st["cur"]
        if giant():
            draw_kin(i)
            return
        if not (0 <= i < len(st["lines"])):
            if st["lines"] and not st["playing"]:
                i = 0
            else:
                return
        sty = PM.STYLES.get(st["style"], PM.STYLES["impact"])
        text = PM._ass_text(K.join_elided(st["lines"][i]["t"]), sty["case"])
        fx = fx_now(i) or {}
        if fx.get("alpha", 1) < 0.4:
            return
        if fx.get("reveal", -1) >= 0:  # machine / mot à mot : la lettre (ou le mot) qui arrive compte dès la moitié du fondu
            text = text[:fx["reveal"] + (fx.get("rr", 0) if fx.get("ra", 0) >= 0.5 else 0)]
        k = PREVIEW_W / PM.W
        px = sty["px"] * st["scale"] * k * (fx.get("sx", 1) + fx.get("sy", 1)) / 2
        f = font_for(px)
        ow = max(1, round(sty["outline"] * k))
        if st["pos"] == "bas":
            x, y, anchor = PREVIEW_W / 2, PREVIEW_H - 430 * k, "s"
        elif st["pos"] == "haut":
            x, y, anchor = PREVIEW_W / 2, 360 * k, "n"
        else:  # milieu, milieu haut, milieu bas (comme la vidéo)
            x, y, anchor = PREVIEW_W / 2, PM.POS_XY.get(st["pos"], PM.POS_XY["centre"])[1] * k, "center"
        x, y = x + fx.get("dx", 0) * k, y + fx.get("dy", 0) * k
        width = PREVIEW_W - 2 * PM.sub_side(st["kin"].get("marge", 0.0)) * k
        kw = dict(text=text, font=f, width=width, justify="center", anchor=anchor, tags="sub")
        noir = st["kin"]["ink"] == "noir"
        edge = "#ffffff" if noir else "#000000"
        for dx in range(-ow, ow + 1):
            for dy in range(-ow, ow + 1):
                if dx or dy:
                    prev.create_text(x + dx, y + dy, fill=edge, **kw)
        if fx.get("split"):  # glitch : léger dédoublement
            prev.create_text(x - fx["split"] * k, y, fill="#%02x%02x%02x" % TFX.SPLIT[0], **kw)
            prev.create_text(x + fx["split"] * k, y, fill="#%02x%02x%02x" % TFX.SPLIT[1], **kw)
        prev.create_text(x, y, fill=("#0c0c0c" if noir else "#ffffff") if fx.get("alpha", 1) >= 0.9 else "#bdbdbd", **kw)

    def gen_key():
        return (str(st["audio"]), round(float(st["start"]), 3), float(st["dur"]))

    def with_feats(cb):
        """Mesures de la musique (pour le fond généré), calculées une fois par extrait."""
        if not st["audio"]:
            cb([])
            return
        key = gen_key()
        if st["gfeats"] and st["gfeats"][0] == key:
            cb(st["gfeats"][1])
            return
        audio, start, dur = st["audio"], st["start"], st["dur"]

        def done(f):
            st["gfeats"] = (key, f)
            cb(f)
        bg(lambda: G.audio_features(audio, start, dur), done)

    def gen_still(f):
        g = st["gen"]
        if not g:
            return
        k = f[min(len(f) - 1, int(G.FPS * 1.5))] if f else {"b": 0.4, "m": 0.4, "h": 0.2, "beat": 0.0, "phase": 1.0}
        try:
            st["frame"] = tk.PhotoImage(data=base64.b64encode(G.png(G.frame(g["style"], g["palette"], k, PREVIEW_W // 2, PREVIEW_H // 2))).decode("ascii")).zoom(2)
        except Exception:
            st["frame"] = None
        draw_preview()

    def load_frame():
        if st["gen"]:
            with_feats(gen_still)
            return
        if not st["bg"]:
            st["frame"] = None
            draw_preview()
            return
        path = PM.visuals_dir() / st["bg"]["file"]
        at = float(st["vis"]["start"] or 0.0)
        dest = tmpdir / f"frame-{abs(hash(str(path)))}-{int(at * 10)}.png"

        def done(p):
            try:
                st["frame"] = tk.PhotoImage(file=str(p)) if p else None
            except Exception:
                st["frame"] = None
            draw_preview()
        bg(lambda: dest if dest.exists() else PM.frame_png(path, dest, at=at + 0.05), done)

    def toggle_play():
        if not st["audio"]:
            ctx.toast("Choisis d'abord ton son")
            return
        if st["playing"]:
            stop_play()
            return
        st["listen"] = None
        if not PLAYER.play_at(st["audio"], st["start"]):
            ctx.toast("Lecture impossible ici")
            return
        st["playing"] = True
        play_btn.configure(text="❚❚  Pause")
        start_video(0.0)
        tick_play()

    # ---------- l'aperçu bouge : la partie choisie du visuel défile derrière les paroles
    def vis_key():
        v = st["vis"]
        return (st["bg"]["file"], round(float(v["start"] or 0), 2), v["len"] and round(float(v["len"]), 2), float(v["speed"] or 1))

    def start_video(t):
        stop_video()
        if st["gen"]:
            start_gen(t)
            return
        if not st["bg"]:
            return
        key, path, vis, total = vis_key(), PM.visuals_dir() / st["bg"]["file"], dict(st["vis"]), st["vdur"] or None
        token = object()
        st["vstream"] = {"token": token, "proc": None, "data": None, "n": 0, "shown": 0}

        def run():
            vs = st["vstream"]
            try:
                if not (st["pclip"] and st["pclip"][0] == key and Path(st["pclip"][1]).exists()):
                    dest = tmpdir / f"apercu-{abs(hash(key))}.mp4"
                    clip, length = PM.clip_visual(path, dest, vis["start"], vis["len"], vis["speed"], PREVIEW_W, PREVIEW_H,
                                                  fps=15, crf=30, total=total)
                    st["pclip"] = (key, clip, length)
                _, clip, length = st["pclip"]
                if not vs or vs["token"] is not token:
                    return
                proc = PM.preview_stream(clip, (t % length) if length else 0.0, fps=15)
                if not proc:
                    return
                vs["proc"] = proc
                for png in PM.png_frames(proc.stdout):
                    if st["vstream"] is not vs:
                        break
                    vs["data"] = png
                    vs["n"] += 1
            except Exception as e:
                C.log(f"Promo : aperçu du visuel impossible ({e})")
            finally:
                p = vs.get("proc") if vs else None
                if p and p.poll() is None:
                    p.kill()
        threading.Thread(target=run, daemon=True).start()

    def start_gen(t):
        """Aperçu du fond généré : images calculées au rythme du son (15 / s, en petit puis agrandies)."""
        g = dict(st["gen"])
        token = object()
        vs = {"token": token, "proc": None, "data": None, "n": 0, "shown": 0, "zoom": 2}
        st["vstream"] = vs

        def go(feats):
            if st["vstream"] is not vs or not feats:
                return

            def run():
                t0 = time.time() - t
                while st["vstream"] is vs:
                    k = int((time.time() - t0) * G.FPS)
                    f = feats[k % len(feats)]
                    try:
                        vs["data"] = G.png(G.frame(g["style"], g["palette"], f, PREVIEW_W // 2, PREVIEW_H // 2))
                        vs["n"] += 1
                    except Exception as e:
                        C.log(f"Promo : aperçu du fond impossible ({e})")
                        return
                    time.sleep(max(0.0, 1 / 15 - 0.005))
            threading.Thread(target=run, daemon=True).start()
        with_feats(go)

    def stop_video():
        vs, st["vstream"] = st["vstream"], None
        if vs and vs.get("proc") and vs["proc"].poll() is None:
            try:
                vs["proc"].kill()
            except OSError:
                pass
        if st["vimg"] is not None:
            st["vimg"] = None
            draw_preview()

    def show_video_frame():
        vs = st["vstream"]
        if not vs or vs["n"] == vs["shown"] or not vs["data"]:
            return
        vs["shown"] = vs["n"]
        try:
            st["vimg"] = tk.PhotoImage(data=base64.b64encode(vs["data"]).decode("ascii"))
            if vs.get("zoom"):
                st["vimg"] = st["vimg"].zoom(vs["zoom"])
        except Exception:
            return
        prev.delete("vid")
        prev.create_image(0, 0, image=st["vimg"], anchor="nw", tags="vid")
        prev.tag_raise("sub")
    ctx.on_close.append(stop_video)

    def stop_play():
        st["playing"] = False
        play_btn.configure(text="▶  Aperçu")
        stop_video()
        if PLAYER.path and st["audio"] and PLAYER.is_(st["audio"]):
            PLAYER.stop()

    def tick_play():
        if not st["playing"]:
            return
        t = PLAYER.position() / 1000 - st["start"]
        if t >= st["dur"] or PLAYER.mode() not in ("playing", "seeking"):
            stop_play()
            st["cur"] = -1
            draw_sub()
            time_lbl.configure(text="")
            return
        show_video_frame()
        i = next((n for n, ln in enumerate(st["lines"]) if ln["s"] <= t < ln["e"]), -1)
        if i != st["cur"] or (i >= 0 and (st["fx"] != "aucune" or giant())):  # animation : redessinée à chaque pas
            st["cur"] = i
            draw_sub()
        time_lbl.configure(text=f"{_mmss(t)[:-2]} / {_mmss(st['dur'])[:-2]}")
        root.after(40, tick_play)

    # ---------- 1. le son
    def set_audio(path, title, label_, voice):
        stop_play()
        st.update(audio=Path(path), title=title, label=label_, voice=voice, lines=[], words=[], result=None, cur=-1, dur_total=0.0,
                  vocals=None, vocals_auto=False)
        bg(lambda: PM.audio_duration(path) or 0.0, lambda d: (st.update(dur_total=d), trim_set(st["start"], st["start"] + st["dur"], "move"),
                                                              render_sound()))
        st["wave"] = {"path": str(path), "pcm": None, "sr": 8000, "overview": None}

        def got_wave(pcm):
            if st["wave"] and st["wave"]["path"] == str(path):
                st["wave"]["pcm"] = pcm
                if not st["dur_total"] and len(pcm):
                    st["dur_total"] = len(pcm) / 8000
                trim_draw()
        bg(lambda: PM.wave_samples(path), got_wave)

        def stem(found):  # ta piste voix exportée dans le projet : utilisée toute seule
            if found and st["audio"] == Path(path) and not st["vocals"]:
                st.update(vocals=found, vocals_auto=True)
                render_sound()
        bg(lambda: PM.find_vocal_stem(path), stem)
        render_all()

    # ---------- le moment exact de l'extrait (comme CapCut) : forme d'onde du son entier avec deux poignées,
    # loupe pour régler à la milliseconde, écoute de l'extrait, de son début ou de sa fin
    trim_w = {}

    def t_end():
        return TR.ms(st["start"] + st["dur"])

    def t_total():
        w = st["wave"]
        return st["dur_total"] or (len(w["pcm"]) / w["sr"] if w and w["pcm"] else 0.0)

    def dur_txt(d):
        return f"{TR.ms(d):g} s".replace(".", ",")

    def trim_set(start, end, which, frm=None):
        r = TR.clamp(start, end, t_total(), which)
        frm = frm or {"start": st["start"], "lines": st["lines"], "words": st["words"]}
        delta = r["start"] - frm["start"]
        st["start"], st["dur"] = r["start"], r["dur"]
        st["lines"] = TR.shift_lines(frm["lines"], delta, r["dur"], fit=True)
        st["words"] = TR.shift_lines(frm["words"], delta, r["dur"])
        st["result"] = None
        trim_text()
        trim_draw()
        return r

    def trim_done():
        render_lyrics()
        draw_sub()

    def trim_text():
        for k, v in (("s", st["start"]), ("e", t_end())):
            e = trim_w.get(k)
            if e and e.winfo_exists() and root.focus_get() is not e:
                trim_w[k + "v"].set(TR.fmt(v))
        if trim_w.get("d") and trim_w["d"].winfo_exists():
            trim_w["d"].configure(text=f"Durée {dur_txt(st['dur'])}")
        for c in trim_w.get("presets") or []:
            if c.winfo_exists():
                on = abs(st["dur"] - c.v) < 0.0005
                c.configure(bg=ACCENT if on else PANEL3, fg="#1b1204" if on else FG)
        for k in ("start", "end"):
            b = trim_w.get("b" + k)
            if b and b.winfo_exists():
                on = st["trim"]["edge"] == k
                b.configure(bg=ACCENT if on else PANEL3, fg="#1b1204" if on else FG)

    def bars(cv, peaks, w, hh, color_at):
        n = len(peaks)
        for i, v in enumerate(peaks):
            v = max(0.03, v) * 0.92
            x = i * w / n
            cv.create_rectangle(x, hh / 2 - v * hh / 2, x + max(1, w / n - 1), hh / 2 + v * hh / 2, fill=color_at(i), width=0)

    def trim_draw(head=None):
        ov, lp = trim_w.get("ov"), trim_w.get("lp")
        if not (ov and lp and ov.winfo_exists() and st["audio"]):
            return
        T = t_total() or max(t_end(), 1.0)
        s, e = st["start"], t_end()
        W = st["wave"]
        pcm = W["pcm"] if W else None
        # vue d'ensemble : le son entier
        ov.delete("all")
        w, hh = max(10, ov.winfo_width()), int(ov["height"])
        nb = max(40, w // 4)
        if pcm and (not W["overview"] or len(W["overview"]) != nb):
            W["overview"] = TR.peaks(pcm, W["sr"], 0, len(pcm) / W["sr"], nb)
        pk = (W and W["overview"]) or [0.04] * nb
        bars(ov, pk, w, hh, lambda i: FG if s <= (i + 0.5) / len(pk) * T <= e else LINE)
        xs, xe = s / T * w, e / T * w
        ov.create_rectangle(xs + 1, 1, max(xs + 2, xe - 1), hh - 1, outline=ACCENT, width=2)
        for x, k in ((xs, "start"), (xe - 9, "end")):
            ov.create_rectangle(x, 0, x + 9, hh, fill=ACCENT, width=0)
            ov.create_rectangle(x + 4, hh / 2 - 7, x + 5, hh / 2 + 7, fill="#1b1204", width=0)
        if head is not None:
            ov.create_line(head / T * w, 0, head / T * w, hh, fill=FG, width=2)
        # loupe : autour du bord choisi, à la milliseconde
        lp.delete("all")
        w, hh = max(10, lp.winfo_width()), int(lp["height"])
        c = e if st["trim"]["edge"] == "end" else s
        span = st["trim"]["loupe"]
        a0 = c - span / 2
        nb = max(40, w // 3)
        pk = TR.peaks(pcm, W["sr"], a0, a0 + span, nb) if pcm else [0.04] * nb
        bars(lp, pk, w, hh - 14, lambda i: FG if s <= a0 + (i + 0.5) / nb * span <= e and 0 <= a0 + (i + 0.5) / nb * span <= T else LINE)
        tick = 0.1 if span <= 1 else 0.5 if span <= 4 else 1.0
        t = (int(a0 / tick) + (1 if a0 > 0 else 0)) * tick
        while t <= a0 + span:
            x = (t - a0) / span * w
            lp.create_line(x, hh - 12, x, hh - 8, fill=FAINT)
            t += tick
        lp.create_text(3, hh - 1, text=TR.fmt(max(0.0, a0)), anchor="sw", fill=FAINT, font=(MONO, 7))
        lp.create_text(w - 3, hh - 1, text=TR.fmt(a0 + span), anchor="se", fill=FAINT, font=(MONO, 7))
        lp.create_line(w / 2, 0, w / 2, hh - 14, fill=ACCENT, width=2)
        lp.create_polygon(w / 2 - 6, 0, w / 2 + 6, 0, w / 2, 7, fill=ACCENT)
        if head is not None and a0 <= head <= a0 + span:
            x = (head - a0) / span * w
            lp.create_line(x, 0, x, hh - 14, fill=FG, width=2)

    def listen(a, b, loop=False):
        if not st["audio"]:
            return
        if st["playing"]:
            stop_play()
        a = max(0.0, a)
        if not PLAYER.play_range(st["audio"], a, b):
            ctx.toast("Écoute possible sur Windows seulement")
            return
        st["listen"] = {"a": a, "b": b, "loop": loop, "id": time.time()}
        tick_listen(st["listen"]["id"])

    def tick_listen(lid):
        L = st["listen"]
        if not L or L["id"] != lid:
            return
        pos = PLAYER.position() / 1000
        if pos >= L["b"] - 0.01 or PLAYER.mode() not in ("playing", "seeking"):
            if L["loop"] and PLAYER.play_range(st["audio"], L["a"], L["b"]):
                root.after(30, lambda: tick_listen(lid))
                return
            st["listen"] = None
            trim_draw()
            return
        trim_draw(pos)
        root.after(30, lambda: tick_listen(lid))

    def listen_edge():
        if st["trim"]["edge"] == "end":
            listen(t_end() - 1.5, t_end())
        else:
            listen(st["start"], st["start"] + 1.5)

    def trim_ui(parent):
        tr = st["trim"]
        box = tk.Frame(parent, bg=PANEL)
        box.pack(fill="x", pady=(8, 0))
        ov = tk.Canvas(box, height=56, bg=PANEL2, highlightthickness=0, cursor="hand2")
        ov.pack(fill="x")
        lp = tk.Canvas(box, height=74, bg=PANEL2, highlightthickness=0, cursor="sb_h_double_arrow")
        lp.pack(fill="x", pady=(6, 0))
        trim_w.update(ov=ov, lp=lp)
        drag = {}

        def ov_down(e):
            T = t_total() or max(t_end(), 1.0)
            w = max(10, ov.winfo_width())
            xs, xe = st["start"] / T * w, t_end() / T * w
            mode = None
            if abs(e.x - xs) <= 12 and abs(e.x - xs) <= abs(e.x - xe):
                mode = "start"
            elif abs(e.x - xe) <= 12:
                mode = "end"
            elif xs < e.x < xe:
                mode = "move"
            drag.clear()
            drag.update(cv="ov", mode=mode, x0=e.x, t0=e.x / w * T, moved=False, T=T, w=w,
                        frm={"start": st["start"], "end": t_end(), "lines": st["lines"], "words": st["words"]})
            if mode in ("start", "end"):
                tr["edge"] = mode
            trim_text()
            trim_draw()

        def ov_move(e):
            if drag.get("cv") != "ov" or not drag.get("mode"):
                return
            if not drag["moved"] and abs(e.x - drag["x0"]) < 3:
                return
            drag["moved"] = True
            dt = (e.x - drag["x0"]) / drag["w"] * drag["T"]
            f = drag["frm"]
            if drag["mode"] == "start":
                trim_set(f["start"] + dt, f["end"], "start", f)
            elif drag["mode"] == "end":
                trim_set(f["start"], f["end"] + dt, "end", f)
            else:
                trim_set(f["start"] + dt, f["end"] + dt, "move", f)

        def ov_up(e):
            if drag.get("cv") != "ov":
                return
            d = dict(drag)
            drag.clear()
            if not d["moved"]:  # un clic : écoute depuis là
                listen(d["t0"], t_end() if d["mode"] else d["t0"] + 6)
                return
            trim_done()
            if d["mode"] == "end":
                listen(t_end() - 1.5, t_end())
            else:
                listen(st["start"], st["start"] + 1.5)

        def lp_down(e):
            drag.clear()
            drag.update(cv="lp", x0=e.x, w=max(10, lp.winfo_width()), moved=False,
                        frm={"start": st["start"], "end": t_end(), "lines": st["lines"], "words": st["words"]})

        def lp_move(e):
            if drag.get("cv") != "lp":
                return
            if not drag["moved"] and abs(e.x - drag["x0"]) < 3:
                return
            drag["moved"] = True
            dt = -(e.x - drag["x0"]) / drag["w"] * tr["loupe"]
            f = drag["frm"]
            if tr["edge"] == "end":
                trim_set(f["start"], f["end"] + dt, "end", f)
            else:
                trim_set(f["start"] + dt, f["end"], "start", f)

        def lp_up(e):
            if drag.get("cv") != "lp":
                return
            moved = drag["moved"]
            drag.clear()
            if moved:
                trim_done()
            listen_edge()

        def wheel(e):  # molette sur la loupe : ±1 pas
            nudge(1 if (getattr(e, "delta", 0) > 0 or getattr(e, "num", 0) == 4) else -1)

        ov.bind("<ButtonPress-1>", ov_down)
        ov.bind("<B1-Motion>", ov_move)
        ov.bind("<ButtonRelease-1>", ov_up)
        lp.bind("<ButtonPress-1>", lp_down)
        lp.bind("<B1-Motion>", lp_move)
        lp.bind("<ButtonRelease-1>", lp_up)
        lp.bind("<MouseWheel>", wheel)
        ov.bind("<Configure>", lambda e: trim_draw())
        lp.bind("<Configure>", lambda e: trim_draw())

        def nudge(sign):
            f = {"start": st["start"], "end": t_end(), "lines": st["lines"], "words": st["words"]}
            d = sign * tr["step"]
            root.focus_set()  # le champ affiche la nouvelle valeur
            if tr["edge"] == "end":
                trim_set(f["start"], f["end"] + d, "end", f)
            else:
                trim_set(f["start"] + d, f["end"], "start", f)
            trim_done()

        fields = tk.Frame(box, bg=PANEL)
        fields.pack(fill="x", pady=(8, 0))
        for k, edge, name in (("s", "start", "Début"), ("e", "end", "Fin")):
            b = tk.Label(fields, text=name, font=(FONT, 9, "bold"), padx=9, pady=3, cursor="hand2")
            b.pack(side="left", padx=(0 if k == "s" else 10, 4))
            b.bind("<Button-1>", lambda e, edge=edge: (tr.update(edge=edge), trim_text(), trim_draw(), listen_edge()))
            v = tk.StringVar(value=TR.fmt(st["start"] if k == "s" else t_end()))
            ent = tk.Entry(fields, textvariable=v, width=10, bg=PANEL2, fg=FG, insertbackground=FG, relief="flat", font=(MONO, 10),
                           highlightthickness=1, highlightbackground=LINE, highlightcolor=ACCENT)
            ent.pack(side="left", ipady=3)

            def commit(e=None, k=k, edge=edge, v=v):
                t = TR.parse(v.get())
                if t is None:
                    ctx.toast("Écris le temps comme 1:23.456 (minutes:secondes.millisecondes)")
                elif edge == "end":
                    trim_set(st["start"], t, "end")
                    trim_done()
                else:
                    trim_set(t, t_end(), "start")
                    trim_done()
                v.set(TR.fmt(st["start"] if k == "s" else t_end()))
            ent.bind("<Return>", commit)
            ent.bind("<FocusOut>", commit)
            ent.bind("<FocusIn>", lambda e, edge=edge: (tr.update(edge=edge), trim_text(), trim_draw()))
            trim_w.update({k: ent, k + "v": v, "b" + edge: b})
        row = tk.Frame(box, bg=PANEL)
        row.pack(fill="x", pady=(8, 0))
        Btn(row, "−", lambda: nudge(-1), kind="subtle", padx=10, pady=0).pack(side="left")
        steps = []
        for val, name in ((0.001, "1 ms"), (0.01, "10 ms"), (0.1, "0,1 s"), (1.0, "1 s")):
            c = chip(row, name, lambda val=val: (tr.update(step=val), [x.configure(bg=ACCENT if x.v == val else PANEL3,
                                                                                 fg="#1b1204" if x.v == val else FG) for x in steps]),
                     on=tr["step"] == val)
            c.v = val
            steps.append(c)
            c.pack(side="left", padx=(4, 0))
        Btn(row, "+", lambda: nudge(1), kind="subtle", padx=10, pady=0).pack(side="left", padx=(4, 0))
        trim_w["d"] = label(row, f"Durée {dur_txt(st['dur'])}", 9, MUTED)
        trim_w["d"].pack(side="right")
        row2 = tk.Frame(box, bg=PANEL)
        row2.pack(fill="x", pady=(6, 0))
        label(row2, "Loupe", 9, MUTED).pack(side="left")
        zs = []
        for val in (1, 4, 15):
            c = chip(row2, f"{val} s", lambda val=val: (tr.update(loupe=val), [x.configure(bg=ACCENT if x.v == val else PANEL3,
                                                                                         fg="#1b1204" if x.v == val else FG) for x in zs],
                                                           trim_draw()), on=tr["loupe"] == val)
            c.v = val
            zs.append(c)
            c.pack(side="left", padx=(4, 0))
        row3 = tk.Frame(box, bg=PANEL)
        row3.pack(fill="x", pady=(6, 0))
        label(row3, "Écouter", 9, MUTED).pack(side="left")
        for name, fn in (("▶ Extrait", lambda: listen(st["start"], t_end(), tr["loop"])), ("▶ Début", lambda: listen(st["start"], st["start"] + 2)),
                         ("▶ Fin", lambda: listen(t_end() - 2, t_end()))):
            Btn(row3, name, fn, kind="subtle", padx=8, pady=0).pack(side="left", padx=(4, 0))
        loop = tk.BooleanVar(value=tr["loop"])
        tk.Checkbutton(row3, text="En boucle", variable=loop, bg=PANEL, fg=MUTED, selectcolor=PANEL2, activebackground=PANEL,
                       activeforeground=FG, font=(FONT, 9), command=lambda: tr.update(loop=loop.get())).pack(side="right")
        durs = tk.Frame(box, bg=PANEL)
        durs.pack(anchor="w", pady=(6, 0))
        trim_w["presets"] = []
        for d in DURS:
            c = chip(durs, f"{d} s", lambda d=d: (trim_set(st["start"], st["start"] + d, "end"), trim_done()),
                     on=abs(st["dur"] - d) < 0.0005)
            c.v = d
            c.pack(side="left", padx=(0, 4))
            trim_w["presets"].append(c)
        trim_text()
        root.after(30, trim_draw)

    def render_sound():
        clear(s_sound)
        if st["audio"]:
            top = tk.Frame(s_sound, bg=PANEL)
            top.pack(fill="x")
            label(top, st["title"], 11, bold=True).pack(side="left")
            if st["label"]:
                chip(top, st["label"], lambda: None, on=True).pack(side="left", padx=8)
            label(top, f"{_mmss(st['dur_total'])[:-2]} au total" if st["dur_total"] else "…", 9, MUTED).pack(side="left")
            Btn(top, "Changer de son", lambda: (stop_play(), st.update(audio=None, lines=[]), render_all()), kind="subtle", padx=0, pady=0).pack(side="right")
            if not st["voice"]:
                label(s_sound, "C'est l'instru (sans ta voix) : choisis plutôt une version pour que les paroles soient écrites.", 9, "#e8894a",
                      wrap=390).pack(anchor="w", pady=(6, 0))
            trim_ui(s_sound)
            voc = tk.Frame(s_sound, bg=PANEL)
            voc.pack(fill="x", pady=(8, 0))
            if st["vocals"]:
                label(voc, ("Ta piste voix trouvée : " if st.get("vocals_auto") else "Voix seule : ") + Path(st["vocals"]).name[:40],
                      9, FG).pack(side="left")
                Btn(voc, "Retirer", lambda: (st.update(vocals=None, vocals_auto=False), render_sound()), kind="subtle", padx=8, pady=0).pack(side="left")
            else:
                label(voc, "Ta voix sera séparée du beat sur le PC pour caler les paroles.", 9, MUTED).pack(side="left")
                Btn(voc, "ou choisir ta piste voix…", pick_vocals, kind="subtle", padx=8, pady=0).pack(side="left")
            return
        label(s_sound, "Choisis la version de ton son (le .wav avec ta voix) : les paroles seront écrites à partir d'elle.", 9, MUTED,
              wrap=390).pack(anchor="w")
        bar = tk.Frame(s_sound, bg=PANEL)
        bar.pack(fill="x", pady=(8, 6))
        qv = tk.StringVar(value=st["q"])
        qe = ctx.entry(bar, qv, width=30)
        qe.pack(side="left", ipady=4)
        Btn(bar, "Autre fichier…", pick_audio, padx=10, pady=4).pack(side="left", padx=8)
        Btn(bar, "Actualiser", lambda: load_projects(True), kind="subtle", padx=4, pady=4).pack(side="right")
        lst = tk.Frame(s_sound, bg=PANEL)
        lst.pack(fill="x")

        def fill():
            clear(lst)
            if st["projects"] is None:
                label(lst, "Lecture de tes projets FL…", 9, MUTED).pack(anchor="w")
                return
            needle = st["q"].strip().lower()
            items = [p for p in st["projects"] if not needle or needle in p["title"].lower()]
            for p in items[: (600 if st["more"] else 30)]:
                row = tk.Frame(lst, bg=PANEL2, padx=10, pady=6)
                row.pack(fill="x", pady=2)
                top = tk.Frame(row, bg=PANEL2)
                top.pack(fill="x")
                tk.Frame(top, bg=p.get("color") or ACCENT, width=8, height=8).pack(side="left", padx=(0, 8))
                tk.Label(top, text=p["title"][:60], bg=PANEL2, fg=FG, font=(FONT, 10, "bold"), anchor="w").pack(side="left")
                meta = " · ".join(x for x in (p["key"], f"{p['bpm']} BPM" if p["bpm"] else "", "FL" if p["fl"] else "") if x)
                tk.Label(top, text=meta, bg=PANEL2, fg=FAINT, font=(MONO, 8)).pack(side="right")
                fr = tk.Frame(row, bg=PANEL2)
                fr.pack(fill="x", pady=(4, 0), padx=(16, 0))
                for f in p["files"][:10]:
                    txt = ("Instru" if f["kind"] == "instru" else f["label"][:28]) + ("  dernière" if f["latest"] else "")
                    chip(fr, txt, lambda p=p, f=f: set_audio(f["path"], p["title"], f["label"], f["voice"]), on=f["latest"],
                         dim=not f["voice"]).pack(side="left", padx=(0, 4), pady=1)
            if not items:
                label(lst, "Aucun projet trouvé." if needle else "Aucun son dans tes projets FL.", 9, MUTED).pack(anchor="w")
            elif len(items) > 30 and not st["more"]:
                Btn(lst, f"Voir les {len(items)} projets", lambda: (st.update(more=True), fill()), kind="subtle", padx=0, pady=4).pack(anchor="w")
        qv.trace_add("write", lambda *_: (st.update(q=qv.get()), fill()))
        fill()

    def load_projects(force=False):
        if st["projects"] is not None and not force:
            return
        st["projects"] = None
        render_sound()
        bg(lambda: PM.project_sounds(), lambda ps: (st.update(projects=ps), render_sound() if not st["audio"] else None))

    def pick_audio():
        p = ctx.filedialog.askopenfilename(parent=root, title="Choisis ton son", filetypes=[("Sons", "*.wav *.mp3 *.m4a *.flac *.ogg")])
        if p and Path(p).suffix.lower() in PM.AUDIO_EXT:
            set_audio(p, Path(p).stem, "", True)

    def pick_vocals():
        p = ctx.filedialog.askopenfilename(parent=root, title="Ta piste voix (seule)", filetypes=[("Sons", "*.wav *.mp3 *.m4a *.flac")])
        if p and Path(p).suffix.lower() in PM.AUDIO_EXT:
            st["vocals"] = Path(p)
            render_sound()

    # ---------- 2. les paroles
    def transcribe():
        if not st["audio"]:
            return
        stop_play()
        audio, vocals, start, dur = st["audio"], st["vocals"], st["start"], st["dur"]

        def done(r):
            st["words"] = list(r.get("words") or [])
            st["lines"] = norm_lines([dict(x) for x in r.get("lines") or []], st["dur"])
            st["result"], st["cur"] = None, -1
            if not st["lines"]:
                ctx.toast("Aucune parole entendue sur cet extrait : choisis un autre début, ou ajoute la voix seule")
            render_all()
        mode, quality, title, text = st["mode"], st["quality"], st["title"], st["text"].strip()

        def done2(r):
            done(r)
            if text and r.get("aligned"):
                ctx.toast("Tes paroles sont placées à peu près sur ta voix (Whisper entend mal ce passage) : écoute et recale une ligne si besoin"
                          if r["aligned"].get("mode") == "reparti" else
                          f"Tes paroles sont placées : {int(r['aligned']['retrouves'] * 100)} % des mots entendus tels quels")
        bg(lambda: PM.transcribe(audio, start, dur, vocals, progress, mode=mode, quality=quality, title=title, text=text), done2,
           busy="Placement de tes paroles…" if text else "Écoute des paroles…")

    def set_quality(q):
        st["quality"] = q
        save_cfg(promo_quality=q)
        render_lyrics()

    def set_mode(mode):
        st["mode"] = mode
        save_cfg(promo_mode=mode)
        if not st["words"]:
            render_lyrics()
            return
        words, vocals, start, dur = st["words"], st["vocals"], st["start"], st["dur"]

        def cut():
            lines = PM.lines_from_words(words, mode, end=dur)
            return PM.snap_to_voice(lines, vocals, start, dur) if vocals else lines
        bg(cut, lambda lines: (st.update(lines=norm_lines(lines, st["dur"]), result=None, cur=-1), render_all()))

    def render_lyrics():
        clear(s_lyr)
        if not st["audio"]:
            label(s_lyr, "Choisis d'abord ton son.", 9, MUTED).pack(anchor="w")
            return
        top = tk.Frame(s_lyr, bg=PANEL)
        top.pack(fill="x")
        mine = bool(st["text"].strip())
        b = Btn(top, ("Replacer mes paroles" if st["lines"] else "Placer mes paroles au bon moment") if mine else
                ("Réécouter les paroles" if st["lines"] else "Écrire les paroles automatiquement"), transcribe, kind="primary", padx=14, pady=6)
        b.pack(side="left")
        st["busy_btns"] = [b]
        label(s_lyr, "Tes paroles (facultatif) : colle le texte, tout le morceau ou juste ce passage. Elles seront placées au moment "
                     "exact où tu les dis. Vide : Whisper les écrit tout seul.", 9, MUTED, wrap=390).pack(anchor="w", pady=(8, 2))
        tb = tk.Text(s_lyr, height=4, bg=PANEL2, fg=FG, insertbackground=FG, relief="flat", font=(FONT, 10), wrap="word",
                     highlightthickness=1, highlightbackground=LINE, padx=6, pady=4, undo=True)
        tb.insert("1.0", st["text"])
        tb.pack(fill="x")

        def on_text(e=None):
            old = bool(st["text"].strip())
            st["text"] = tb.get("1.0", "end-1c")[:20000]
            if old != bool(st["text"].strip()):
                b.configure(text=("Placer mes paroles au bon moment" if st["text"].strip() else "Écrire les paroles automatiquement"))
        tb.bind("<KeyRelease>", on_text)
        tb.bind("<<Paste>>", lambda e: root.after(10, on_text))
        label(s_lyr, "Whisper, sur ton PC : chaque phrase arrive au moment où tu la dis. Corrige un mot ou recale une ligne si besoin : "
                     "les mots que tu corriges sont retenus pour la prochaine fois.",
              9, MUTED, wrap=390).pack(anchor="w", pady=(6, 0))
        md = tk.Frame(s_lyr, bg=PANEL)
        md.pack(anchor="w", pady=(6, 0))
        label(md, "Découpage", 9, MUTED).pack(side="left", padx=(0, 8))
        for k, m in PM.MODES.items():
            chip(md, m["label"], lambda k=k: set_mode(k), on=st["mode"] == k).pack(side="left", padx=(0, 4))
        qd = tk.Frame(s_lyr, bg=PANEL)
        qd.pack(anchor="w", pady=(4, 0))
        label(qd, "Écoute", 9, MUTED).pack(side="left", padx=(0, 8))
        for k, m in PM.MODELS.items():
            chip(qd, m["label"], lambda k=k: set_quality(k), on=st["quality"] == k).pack(side="left", padx=(0, 4))
        label(qd, "gros modèle : comprend le rap rapide, plus lent" if st["quality"] == "precise" else "modèle léger : rapide, se trompe plus",
              9, MUTED).pack(side="left", padx=(6, 0))
        lex = PM.lexicon()
        if lex:
            lx = tk.Frame(s_lyr, bg=PANEL)
            lx.pack(fill="x", pady=(4, 0))
            label(lx, f"Tes mots ({len(lex)})", 9, MUTED).pack(side="left", padx=(0, 8))
            for w in lex[-12:][::-1]:
                chip(lx, f"{w}  ×", lambda w=w: (PM.forget_word(w), render_lyrics())).pack(side="left", padx=(0, 3))
        rows = tk.Frame(s_lyr, bg=PANEL)
        rows.pack(fill="x", pady=(8, 0))
        for i, ln in enumerate(st["lines"]):
            r = tk.Frame(rows, bg=PANEL)
            r.pack(fill="x", pady=1)
            tv = tk.StringVar(value=_mmss(ln["s"]))
            te = tk.Entry(r, textvariable=tv, width=7, bg=PANEL2, fg=FG, insertbackground=FG, relief="flat", font=(MONO, 9),
                          justify="center", highlightthickness=1, highlightbackground=LINE)
            te.pack(side="left", ipady=3)

            def set_t(e=None, ln=ln, tv=tv):
                v = parse_time(tv.get())
                if v is not None and 0 <= v < st["dur"]:
                    ln["s"] = v
                    norm_lines(st["lines"], st["dur"])
                    render_lyrics()
                else:
                    tv.set(_mmss(ln["s"]))
            te.bind("<Return>", set_t)
            te.bind("<FocusOut>", set_t)
            for sym, dv in (("−", -0.1), ("+", 0.1)):
                chip(r, sym, lambda ln=ln, dv=dv: (ln.update(s=min(st["dur"] - 0.1, max(0.0, ln["s"] + dv))),
                                                     norm_lines(st["lines"], st["dur"]), render_lyrics())).pack(side="left", padx=(3, 0))
            xv = tk.StringVar(value=ln["t"])
            xe = tk.Entry(r, textvariable=xv, bg=PANEL2, fg=FG, insertbackground=FG, relief="flat", font=(FONT, 10),
                          highlightthickness=1, highlightbackground=LINE)
            xe.pack(side="left", fill="x", expand=True, padx=6, ipady=3)
            xv.trace_add("write", lambda *_, ln=ln, xv=xv: (ln.update(t=xv.get()), st.update(result=None), draw_sub()))
            xe.bind("<FocusIn>", lambda e, i=i: (st.update(cur=i), draw_sub()))
            chip(r, "▶", lambda ln=ln: (stop_play(), st.update(start_tmp=None), play_from(ln["s"]))).pack(side="left")
            chip(r, "×", lambda i=i: (st["lines"].pop(i), norm_lines(st["lines"], st["dur"]), render_lyrics(), draw_sub())).pack(side="left", padx=(3, 0))
        Btn(s_lyr, "+ Ajouter une ligne", add_line, kind="subtle", padx=0, pady=4).pack(anchor="w", pady=(6, 0))
        render_out()

    def play_from(t):
        if not st["audio"]:
            return
        if PLAYER.play_at(st["audio"], st["start"] + t):
            st["playing"] = True
            play_btn.configure(text="❚❚  Pause")
            start_video(t)
            tick_play()

    def add_line():
        last = st["lines"][-1] if st["lines"] else None
        st["lines"].append({"t": "", "s": min(st["dur"] - 0.5, last["s"] + 1.5) if last else 0.0, "e": st["dur"]})
        norm_lines(st["lines"], st["dur"])
        render_lyrics()

    # ---------- 3. le visuel
    def thumb(v):
        key = v["file"]
        if key in st["thumbs"]:
            return st["thumbs"][key]
        st["thumbs"][key] = None
        src = PM.visuals_dir() / v["file"]
        dest = tmpdir / f"thumb-{abs(hash(key))}.png"

        def done(p):
            try:
                st["thumbs"][key] = tk.PhotoImage(file=str(p)) if p else None
            except Exception:
                st["thumbs"][key] = None
            render_visuals()
        bg(lambda: PM.frame_png(src, dest, 72, 128), done)
        return None

    def choose_gen(style, palette):
        if st["playing"]:
            stop_play()
        st.update(gen={"style": style, "palette": palette}, bg=None, result=None)
        save_cfg(promo_gen=st["gen"])
        load_frame()
        render_visuals()
        render_out()
        render_desc()

    def render_gen():
        """« Fond généré » : de l'art en formules (pas d'IA) qui bouge avec ta musique."""
        box = tk.Frame(s_vis, bg=PANEL2, padx=10, pady=8)
        box.pack(fill="x", pady=(0, 8))
        label(box, "Fond généré (sans IA), qui bouge avec ta musique", 10, FG, bold=True).pack(anchor="w")
        label(box, "Les basses font pulser, les coups font flasher, les médiums changent les couleurs.", 8, FAINT).pack(anchor="w", pady=(2, 6))
        g = st["gen"] or {}
        cur_pal = g.get("palette") or (C.load_config().get("promo_gen") or {}).get("palette") or "neon"
        r1 = tk.Frame(box, bg=PANEL2)
        r1.pack(anchor="w")
        for k, name in G.STYLES.items():
            chip(r1, name, lambda k=k: choose_gen(k, cur_pal), on=g.get("style") == k).pack(side="left", padx=(0, 4))
        r2 = tk.Frame(box, bg=PANEL2)
        r2.pack(anchor="w", pady=(6, 0))
        label(r2, "Couleurs", 9, MUTED).pack(side="left", padx=(0, 8))
        for k, name in G.PALETTE_NAMES.items():
            chip(r2, name, lambda k=k: choose_gen(g.get("style") or "aurore", k), on=bool(g) and cur_pal == k).pack(side="left", padx=(0, 4))
        if getattr(ctx, "open_studio3d", None):  # le studio 3D s'ouvre ici, dans Promo, sur ton projet en cours
            b3 = tk.Frame(s_vis, bg=PANEL2, padx=10, pady=8)
            b3.pack(fill="x", pady=(0, 8))
            label(b3, "Monde 3D : un clip filmé dans ton monde", 10, FG, bold=True, wrap=280).pack(anchor="w")
            label(b3, "Plage, forêt enchantée, city la nuit, volcan… Le studio s'ouvre ici sur ton son. Quand tu valides, "
                      "le monde est filmé sur ton extrait et devient le visuel de ta vidéo : tes paroles sont posées dessus.", 8, FAINT,
                  wrap=280).pack(anchor="w", pady=(2, 6))
            Btn(b3, "Ouvrir le studio 3D", open_studio3d).pack(anchor="w")

    def open_studio3d():
        if not st["audio"]:
            ctx.toast("Choisis d'abord ton son (étape 1) : le monde est filmé dessus")
            return
        if st["playing"]:
            stop_play()
        ctx.open_studio3d({"audio": str(st["audio"]), "start": float(st["start"]), "dur": float(st["dur"]),
                           "title": st["title"] or Path(st["audio"]).stem, "dur_total": float(st["dur_total"] or 0)})

    def w3d_done(v):  # le monde filmé arrive : il devient ton visuel
        st["visuals"] = PM.visuals()
        choose_visual(next((x for x in st["visuals"] if x.get("file") == v.get("file")), v))
        ctx.toast("Monde 3D filmé sur ton son : c'est ton visuel")
    ctx.w3d_done = w3d_done

    def choose_visual(v):
        if st["playing"]:
            stop_play()
        st.update(bg=v, gen=None, result=None, vis={"start": 0.0, "len": None, "speed": 1.0}, vdur=0.0, pclip=None)
        load_frame()
        render_visuals()
        render_out()
        render_desc()
        path = PM.visuals_dir() / v["file"]
        bg(lambda: PM.media_duration(path) or 0.0,
           lambda d: (st.update(vdur=d), render_visuals()) if st["bg"] is v else None)

    def vis_changed(refresh_frame=False):
        st["result"], st["pclip"] = None, None
        if st["playing"]:  # pendant que tu bouges le curseur : l'aperçu repart une fois arrêté
            if st.get("video_job"):
                root.after_cancel(st["video_job"])
            st["video_job"] = root.after(450, lambda: st["playing"] and start_video(max(0.0, PLAYER.position() / 1000 - st["start"])))
        if refresh_frame:
            if st.get("frame_job"):
                root.after_cancel(st["frame_job"])
            st["frame_job"] = root.after(250, load_frame)

    def render_cut():
        """Moment, durée et vitesse du visuel derrière les paroles."""
        box = tk.Frame(s_vis, bg=PANEL2, padx=10, pady=8)
        box.pack(fill="x", pady=(8, 0))
        vd, v = st["vdur"], st["vis"]
        label(box, "Partie du visuel", 10, FG, bold=True).pack(anchor="w")
        if not vd:
            label(box, "Lecture de la vidéo…", 9, MUTED).pack(anchor="w")
            return
        start_lbl = label(box, "", 9, FG, wrap=370)
        start_lbl.pack(anchor="w", pady=(4, 0))
        sc = tk.Scale(box, from_=0, to=max(0.1, vd - 0.3), orient="horizontal", resolution=0.1, showvalue=False,
                      bg=PANEL2, troughcolor=PANEL3, highlightthickness=0, bd=0, sliderrelief="flat", activebackground=ACCENT)
        sc.set(v["start"])
        sc.pack(fill="x")
        len_lbl = label(box, "", 9, FG, wrap=370)
        len_lbl.pack(anchor="w", pady=(6, 0))
        sl = tk.Scale(box, from_=0.5, to=max(0.6, vd), orient="horizontal", resolution=0.1, showvalue=False,
                      bg=PANEL2, troughcolor=PANEL3, highlightthickness=0, bd=0, sliderrelief="flat", activebackground=ACCENT)
        sl.set(v["len"] or vd)
        sl.pack(fill="x")

        def texts():
            left_ = max(0.3, vd - v["start"])
            used = min(v["len"] or left_, left_)
            start_lbl.configure(text=f"Commence à {_mmss(v['start'])[:-2]} de la vidéo (sur {_mmss(vd)[:-2]})")
            loop = used / (v["speed"] or 1)
            len_lbl.configure(text=f"Durée utilisée : {used:.1f} s" + ("" if v["len"] else " (jusqu'à la fin)")
                                   + (f" · tourne en boucle toutes les {loop:.1f} s" if loop < st["dur"] else ""))

        def on_start(x):
            x = float(x)
            if abs(x - v["start"]) < 0.05:
                return
            v["start"] = x
            texts()
            vis_changed(refresh_frame=True)

        def on_len(x):
            x = float(x)
            new = None if x >= vd - 0.05 else x
            if new == v["len"]:
                return
            v["len"] = new
            texts()
            vis_changed()
        sc.configure(command=on_start)
        sl.configure(command=on_len)
        texts()
        sp = tk.Frame(box, bg=PANEL2)
        sp.pack(anchor="w", pady=(6, 0))
        label(sp, "Vitesse", 9, MUTED).pack(side="left", padx=(0, 8))
        for k in PM.SPEEDS:
            chip(sp, f"x{k:g}", lambda k=k: (v.update(speed=k), vis_changed(), render_visuals()), on=float(v["speed"]) == k).pack(side="left", padx=(0, 3))
        label(box, "Lance l'aperçu pour voir la vidéo défiler derrière tes paroles.", 8, FAINT).pack(anchor="w", pady=(6, 0))

    def render_visuals():
        clear(s_vis)
        render_gen()
        if st["ig_url"]:
            ig = tk.Frame(s_vis, bg=PANEL2, padx=10, pady=8)
            ig.pack(fill="x", pady=(0, 8))
            label(ig, "Vidéo ouverte dans Instagram", 10, FG, bold=True).pack(side="left")
            Btn(ig, "Utiliser cette vidéo", lambda: use_ig(st["ig_url"]), kind="primary", padx=12, pady=4).pack(side="right")
        grid = tk.Frame(s_vis, bg=PANEL)
        grid.pack(fill="x")
        vs = st["visuals"]
        if vs is None:
            label(grid, "Chargement…", 9, MUTED).pack(anchor="w")
        elif not vs:
            label(grid, "Tes visuels s'afficheront ici.", 9, MUTED).pack(anchor="w")
        for n, v in enumerate((vs or [])[:24]):
            on = st["bg"] and st["bg"]["file"] == v["file"]
            cell = tk.Frame(grid, bg=ACCENT if on else PANEL, padx=2, pady=2, cursor="hand2")
            cell.grid(row=n // 6, column=n % 6, padx=3, pady=3)
            img = thumb(v)
            pic = tk.Label(cell, image=img, bg="#000000", width=72, height=128) if img else tk.Label(cell, text="…", bg="#000000", fg=FAINT, width=9, height=8)
            pic.pack()
            tk.Label(cell, text=(f"@{v['user']}" if v.get("user") else "Ma vidéo")[:12], bg=ACCENT if on else PANEL,
                     fg="#1b1204" if on else MUTED, font=(FONT, 7, "bold")).pack(fill="x")
            for w in (cell, pic):
                w.bind("<Button-1>", lambda e, v=v: choose_visual(v))
                w.bind("<Button-3>", lambda e, v=v: remove_visual(v))
        if st["bg"]:
            render_cut()
        row = tk.Frame(s_vis, bg=PANEL)
        row.pack(fill="x", pady=(8, 0))
        Btn(row, "Ma vidéo…", pick_video, padx=10, pady=4).pack(side="left")
        lv = tk.StringVar()
        le = ctx.entry(row, lv, width=34)
        le.pack(side="left", padx=8, ipady=4)
        le.insert(0, "")
        Btn(row, "Utiliser le lien", lambda: use_ig(lv.get().strip()), padx=10, pady=4).pack(side="left")
        label(s_vis, "Colle le lien d'une vidéo Instagram (reel ou post), ou ouvre un compte et choisis une vidéo. Clic droit sur un "
                     "visuel pour le retirer. Le nom du compte va dans la description.", 8, FAINT, wrap=390).pack(anchor="w", pady=(6, 4))
        acc = tk.Frame(s_vis, bg=PANEL)
        acc.pack(fill="x")
        for n, u in enumerate(st["accounts"]):
            a = tk.Frame(acc, bg=PANEL2, padx=8, pady=6)
            a.grid(row=n // 3, column=n % 3, padx=3, pady=3, sticky="we")
            tk.Label(a, text=f"@{u}", bg=PANEL2, fg=FG, font=(FONT, 9, "bold")).pack(side="left")
            chip(a, "Voir", lambda u=u: open_ig(u)).pack(side="left", padx=6)
            chip(a, "×", lambda u=u: (st["accounts"].remove(u), save_cfg(promo_accounts=st["accounts"]), render_visuals())).pack(side="left")
        add = tk.Frame(s_vis, bg=PANEL)
        add.pack(fill="x", pady=(6, 0))
        av = tk.StringVar()
        ctx.entry(add, av, width=24).pack(side="left", ipady=3)

        def add_acc():
            u = re.sub(r"^https?://(www\.)?instagram\.com/", "", av.get().strip()).strip("/@ ").split("/")[0]
            if PM.USER_RE.match(u) and u not in st["accounts"]:
                st["accounts"].append(u)
                save_cfg(promo_accounts=st["accounts"])
                render_visuals()
        Btn(add, "Ajouter un compte", add_acc, kind="subtle", padx=8, pady=3).pack(side="left")

    ig = PM.IGBrowser(lambda u: q.put(("call", lambda u_: (st.update(ig_url=u_), render_visuals()), u, None)))
    ctx.on_close.append(ig.close)

    def open_ig(user):
        bg(lambda: ig.open(user), lambda _: ctx.toast("Instagram ouvert : choisis une vidéo, puis « Utiliser cette vidéo »"))

    def use_ig(url):
        if not PM.ig_shortcode(url):
            ctx.toast("Colle le lien d'une vidéo Instagram (…/reel/… ou …/p/…)")
            return

        def done(v):
            st.update(bg=v, gen=None, ig_url=None, result=None)
            load_visuals()
            load_frame()
            render_desc()
            ctx.toast(f"Visuel de @{v['user']} prêt" if v.get("user") else "Visuel prêt")
        bg(lambda: PM.ig_download(url, progress, ig.cookies()), done, busy="Téléchargement du visuel…")

    def pick_video():
        p = ctx.filedialog.askopenfilename(parent=root, title="Choisis ta vidéo", filetypes=[("Vidéos", "*.mp4 *.mov *.webm *.mkv *.m4v")])
        if p:
            bg(lambda: PM.add_own_video(p), lambda v: (st.update(bg=v, gen=None, result=None), load_visuals(), load_frame(), render_desc()),
               busy="Ajout de ta vidéo…")

    def remove_visual(v):
        if ctx.messagebox.askyesno("Promo", "Retirer ce visuel ?", parent=root):
            PM.remove_visual(v["file"])
            if st["bg"] and st["bg"]["file"] == v["file"]:
                st["bg"], st["frame"] = None, None
                draw_preview()
            load_visuals()

    def load_visuals():
        bg(lambda: PM.visuals(), lambda vs: (st.update(visuals=vs), render_visuals()))

    # ---------- 4. le style
    def set_style(k):
        st.update(style=k, result=None)
        save_cfg(promo_style=k)
        render_style()
        draw_sub()

    def set_warp(k):
        st.update(warp=k, result=None)
        save_cfg(promo_warp=k)
        render_style()

    def set_fx(k):
        st.update(fx=k, result=None)
        save_cfg(promo_fx=k)
        render_style()
        if not st["playing"] and st["lines"]:  # montre l'animation tout de suite
            play_from(st["lines"][max(0, st["cur"])]["s"])

    def set_kin(**kw):
        st.update(kin=PM.clean_kin({**st["kin"], **kw}), result=None)
        save_cfg(promo_kin=st["kin"])
        render_style()
        draw_sub()
        if ("layout" in kw or "adapt" in kw) and giant() and not st["playing"] and st["lines"]:
            play_from(st["lines"][max(0, st["cur"])]["s"])

    def render_style():
        clear(s_sty)
        label(s_sty, "Police", 9, MUTED).pack(anchor="w")
        for cat in PM.STYLE_CATS:
            label(s_sty, cat, 9, FAINT, bold=True).pack(anchor="w", pady=(6, 2))
            grid = tk.Frame(s_sty, bg=PANEL)  # beaucoup de polices par famille : rangées de 4
            grid.pack(anchor="w")
            n = 0
            for k, v in PM.STYLES.items():
                if v["cat"] != cat:
                    continue
                c = chip(grid, v["label"], lambda k=k: set_style(k), on=st["style"] == k)
                c.configure(font=font_for(14, k))  # chaque police écrite dans sa police
                c.grid(row=n // 4, column=n % 4, padx=(0, 4), pady=(0, 4), sticky="we")
                n += 1
        label(s_sty, "Mise en page", 9, MUTED).pack(anchor="w", pady=(10, 0))
        rk = tk.Frame(s_sty, bg=PANEL)
        rk.pack(anchor="w", pady=(4, 0))
        for k, lab in K.LAYOUTS.items():
            chip(rk, lab, lambda k=k: set_kin(layout=k), on=st["kin"]["layout"] == k).pack(side="left", padx=(0, 4))
        rc = tk.Frame(s_sty, bg=PANEL)
        rc.pack(anchor="w", pady=(8, 0))
        label(rc, "Couleur", 9, MUTED).pack(side="left", padx=(0, 8))
        for k, lab in (("blanc", "Blanc"), ("noir", "Noir")):
            chip(rc, lab, lambda k=k: set_kin(ink=k), on=st["kin"]["ink"] == k).pack(side="left", padx=(0, 4))
        ra = tk.Frame(s_sty, bg=PANEL)
        ra.pack(anchor="w", pady=(8, 0))
        label(ra, "Couleur secondaire", 9, MUTED).pack(side="left", padx=(0, 8))
        for k, c in K.ACCENTS.items():
            on = st["kin"]["accent"] == k
            sw = tk.Label(ra, text="✕" if c is None else "", width=2, bg="#%02x%02x%02x" % c if c else PANEL3, fg=FAINT,
                          font=(FONT, 8, "bold"), cursor="hand2", highlightthickness=2, highlightbackground=FG if on else PANEL)
            sw.bind("<Button-1>", lambda e, k=k: set_kin(accent=k))
            sw.pack(side="left", padx=(0, 3))
        if giant():
            chip(s_sty, ("✓ " if st["kin"]["adapt"] else "") + "Suit le son : pulse sur les kicks, décalage net sur les gros coups",
                 lambda: set_kin(adapt=not st["kin"]["adapt"]), on=st["kin"]["adapt"]).pack(anchor="w", pady=(8, 0))
        label(s_sty, "Animation des mots (chaque mot quand il arrive)" if giant() else "Animation des paroles", 9, MUTED).pack(anchor="w", pady=(10, 0))
        fr = tk.Frame(s_sty, bg=PANEL)
        fr.pack(anchor="w", pady=(4, 0))
        for n, (k, lab) in enumerate(TFX.FX.items()):
            chip(fr, lab, lambda k=k: set_fx(k), on=st["fx"] == k).grid(row=n // 5, column=n % 5, padx=(0, 4), pady=(0, 4), sticky="we")
        label(s_sty, "Déformation du texte (glitch, pics… dans la vidéo)", 9, MUTED).pack(anchor="w", pady=(6, 0))
        fw = tk.Frame(s_sty, bg=PANEL)
        fw.pack(anchor="w", pady=(4, 0))
        for n, (k, lab) in enumerate(TFX.WARPS.items()):
            chip(fw, lab, lambda k=k: set_warp(k), on=st["warp"] == k).grid(row=n // 6, column=n % 6, padx=(0, 4), pady=(0, 4), sticky="we")
        r1 = tk.Frame(s_sty, bg=PANEL)
        r1.pack(anchor="w", pady=(6, 0))
        label(r1, "Place", 9, MUTED).pack(side="left", padx=(0, 8))
        for k, lab in K.POS.items():
            chip(r1, lab, lambda k=k: (st.update(pos=k, result=None), save_cfg(promo_pos=k), render_style(), draw_sub()),
                 on=st["pos"] == k).pack(side="left", padx=(0, 4))
        r2 = tk.Frame(s_sty, bg=PANEL)
        r2.pack(fill="x", pady=(8, 0))
        label(r2, "Taille", 9, MUTED).pack(side="left")
        sc = tk.Scale(r2, from_=0.4, to=1.4, resolution=0.05, orient="horizontal", showvalue=False, bg=PANEL, troughcolor=PANEL3,
                      highlightthickness=0, bd=0, sliderrelief="flat", activebackground=ACCENT)
        sc.set(st["scale"])
        sc.pack(side="left", fill="x", expand=True, padx=8)
        sc.configure(command=lambda v: (st.update(scale=float(v), result=None), draw_sub()))
        sc.bind("<ButtonRelease-1>", lambda e: save_cfg(promo_scale=st["scale"]))
        r3 = tk.Frame(s_sty, bg=PANEL)
        r3.pack(fill="x", pady=(6, 0))
        label(r3, "Marge", 9, MUTED).pack(side="left")
        sm = tk.Scale(r3, from_=0, to=1, resolution=0.05, orient="horizontal", showvalue=False, bg=PANEL, troughcolor=PANEL3,
                      highlightthickness=0, bd=0, sliderrelief="flat", activebackground=ACCENT)
        sm.set(st["kin"].get("marge", 0.0))
        sm.pack(side="left", fill="x", expand=True, padx=8)  # espace laissé à gauche et à droite du texte
        sm.configure(command=lambda v: (st.update(kin=PM.clean_kin({**st["kin"], "marge": float(v)}), result=None, kplan=None), draw_sub()))
        sm.bind("<ButtonRelease-1>", lambda e: save_cfg(promo_kin=st["kin"]))

    # ---------- 5. la vidéo
    def make_video():
        lines = [{"t": ln["t"].strip(), "s": ln["s"], "e": ln["e"], **({"wo": ln["wo"]} if ln.get("wo") else {})}
                 for ln in st["lines"] if ln["t"].strip()]
        if not (st["audio"] and (st["bg"] or st["gen"]) and lines):
            ctx.toast("Son, paroles et visuel d'abord")
            return
        stop_play()
        audio, bgv = st["audio"], (PM.visuals_dir() / st["bg"]["file"]) if st["bg"] else None
        gen = dict(st["gen"]) if st["gen"] else None
        fx, warp = st["fx"], st["warp"]
        kin = dict(st["kin"])
        args = (st["start"], st["dur"], lines, PM.out_name(st["title"] or audio.stem), st["style"], st["pos"], st["scale"])
        vis = dict(st["vis"])

        heard = list(st["words"])

        def done(out):
            st["result"] = out
            if heard:  # mots corrigés à la main : Whisper les connaîtra la prochaine fois
                try:
                    PM.learn_words(heard, lines)
                except OSError:
                    pass
            render_out()
            ctx.toast("Vidéo prête : dans le dossier Promo de tes projets")
        bg(lambda: PM.render(bgv, audio, args[0], args[1], args[2], args[3], args[4], args[5], args[6], progress, visual=vis, gen=gen, fx=fx, kin=kin,
                            warp=warp), done,
           busy="Création de la vidéo…")

    def render_out():
        clear(s_out)
        ok = bool(st["audio"] and (st["bg"] or st["gen"]) and any(ln["t"].strip() for ln in st["lines"]))
        row = tk.Frame(s_out, bg=PANEL)
        row.pack(fill="x")
        b = Btn(row, "Créer la vidéo (1080x1920)", make_video, kind="primary", padx=14, pady=6)
        b.pack(side="left")
        b.set(enabled=ok)
        label(row, f"{st['dur']} s · {len(st['lines'])} lignes" if ok else "Son, paroles et visuel d'abord.", 9, MUTED).pack(side="left", padx=10)
        if st["result"]:
            res = tk.Frame(s_out, bg=PANEL2, padx=10, pady=8)
            res.pack(fill="x", pady=(8, 0))
            label(res, Path(st["result"]).name, 10, FG, bold=True).pack(anchor="w")
            br = tk.Frame(res, bg=PANEL2)
            br.pack(anchor="w", pady=(6, 0))
            Btn(br, "▶ Voir la vidéo", lambda: ctx.open_path(st["result"]), kind="primary", padx=12, pady=4).pack(side="left")
            Btn(br, "Montrer dans le dossier", lambda: PM._reveal(st["result"]), padx=12, pady=4).pack(side="left", padx=8)

    # ---------- 6. la description
    def render_desc():
        clear(s_desc)
        r = tk.Frame(s_desc, bg=PANEL)
        r.pack(fill="x")
        label(r, "Tes #", 9, MUTED).pack(side="left")
        tv = tk.StringVar(value=st["tags"])
        ctx.entry(r, tv, width=40).pack(side="left", padx=8, ipady=3, fill="x", expand=True)
        keep = tk.BooleanVar(value=bool(st["keep"]))
        tk.Checkbutton(s_desc, text="Toujours mettre ces #", variable=keep, bg=PANEL, fg=FG, selectcolor=PANEL3, activebackground=PANEL,
                       activeforeground=FG, font=(FONT, 9), command=lambda: (st.update(keep=keep.get()),
                                                                              save_cfg(promo_keep_tags=keep.get(), **({"promo_tags": st["tags"]} if keep.get() else {})))
                       ).pack(anchor="w", pady=(4, 0))
        txt = tk.Text(s_desc, height=5, bg=PANEL2, fg=FG, insertbackground=FG, relief="flat", font=(FONT, 10), wrap="word",
                      highlightthickness=1, highlightbackground=LINE, padx=8, pady=6)
        txt.pack(fill="x", pady=(6, 0))

        def refill(*_):
            txt.delete("1.0", "end")
            txt.insert("1.0", description(st["title"], st["tags"], (st["bg"] or {}).get("user", "")))
        refill()

        def on_tags(*_):
            st["tags"] = tv.get()
            if st["keep"]:
                save_cfg(promo_tags=st["tags"])
            refill()
        tv.trace_add("write", on_tags)

        def copy():
            root.clipboard_clear()
            root.clipboard_append(txt.get("1.0", "end").strip())
            ctx.toast("Description copiée")
        Btn(s_desc, "Copier la description", copy, kind="primary", padx=14, pady=6).pack(anchor="w", pady=(8, 0))

    # ---------- presets
    def snapshot():
        """Tout ce que tu as réglé : son, extrait, paroles placées, visuel, style, texte, #."""
        return {"audio": str(st["audio"] or ""), "title": st["title"], "label": st["label"], "voice": st["voice"],
                "vocals": str(st["vocals"] or "") if st["vocals"] and not st.get("vocals_auto") else "",
                "start": st["start"], "dur": st["dur"], "lines": st["lines"], "words": st["words"], "text": st["text"],
                "style": st["style"], "fx": st["fx"], "warp": st["warp"], "kin": st["kin"], "pos": st["pos"], "scale": st["scale"],
                "mode": st["mode"], "quality": st["quality"], "tags": st["tags"],
                "bg": st["bg"], "gen": st["gen"], "vis": st["vis"]}

    def render_presets():
        clear(s_pre)
        cur = st.get("preset")
        row = tk.Frame(s_pre, bg=PANEL)
        row.pack(fill="x")
        label(row, "PRESET", 8, FAINT, bold=True).pack(side="left")
        label(row, cur["name"] if cur else "aucun (nouveau)", 10, FG if cur else MUTED, bold=bool(cur)).pack(side="left", padx=(8, 0))
        btns = tk.Frame(s_pre, bg=PANEL)
        btns.pack(fill="x", pady=(6, 0))
        Btn(btns, "Ouvrir…", open_presets, padx=10, pady=3).pack(side="left")
        Btn(btns, "Enregistrer", lambda: save_preset(False), kind="primary", padx=10, pady=3).pack(side="left", padx=6)
        Btn(btns, "Enregistrer sous…", lambda: save_preset(True), padx=10, pady=3).pack(side="left")
        if cur:
            Btn(btns, "Nouveau", lambda: (st.update(preset=None), render_presets()), kind="subtle", padx=8, pady=3).pack(side="right")

    def ask_name(title, initial, done):
        dlg = tk.Toplevel(root, bg=PANEL)
        dlg.title(title)
        dlg.transient(root)
        dlg.resizable(False, False)
        f = tk.Frame(dlg, bg=PANEL, padx=22, pady=18)
        f.pack(fill="both", expand=True)
        label(f, title, 12, bold=True).pack(anchor="w")
        label(f, "Le nom de ton preset", 9, MUTED).pack(anchor="w", pady=(8, 4))
        v = tk.StringVar(value=initial)
        e = ctx.entry(f, v, width=36)
        e.pack(fill="x", ipady=4)
        e.select_range(0, "end")
        e.focus_set()
        r = tk.Frame(f, bg=PANEL)
        r.pack(fill="x", pady=(14, 0))

        def ok(_e=None):
            name = v.get().strip()
            if not name:
                e.focus_set()
                return
            dlg.destroy()
            done(name)
        Btn(r, "Enregistrer", ok, kind="primary", padx=14, pady=5).pack(side="right")
        Btn(r, "Annuler", dlg.destroy, kind="subtle", padx=10, pady=5).pack(side="right", padx=6)
        e.bind("<Return>", ok)
        dlg.bind("<Escape>", lambda _e: dlg.destroy())
        dlg.update_idletasks()
        dlg.geometry(f"+{root.winfo_rootx() + 240}+{root.winfo_rooty() + 110}")
        dlg.grab_set()
        st["dlg"] = dlg
        return dlg

    def save_preset(as_new):
        cur = st.get("preset")
        data = snapshot()

        def write(name, pid):
            def done(p):
                st["preset"] = {"id": p["id"], "name": p["name"]}
                render_presets()
                ctx.toast(f"Preset « {p['name']} » enregistré" if pid else f"Nouveau preset « {p['name']} » enregistré")
            bg(lambda: PM.preset_save(name, data, pid), done, lambda e: ctx.toast(f"Preset non enregistré : {e}"))
        if cur and not as_new:
            write(cur["name"], cur["id"])
            return
        base = (cur["name"] + " v2") if cur else (st["title"] or (Path(st["audio"]).stem if st["audio"] else "Ma promo"))
        ask_name("Enregistrer sous" if cur else "Enregistrer le preset", base[:60], lambda name: write(name, None))

    def apply_preset(p):
        d = p["data"]
        stop_play()
        miss = []
        a = Path(d["audio"]) if d["audio"] else None
        if a and a.is_file():
            set_audio(a, d["title"] or a.stem, d["label"], d["voice"])
        else:
            if a:
                miss.append("le son")
            st.update(audio=None, wave=None, dur_total=0.0, vocals=None, vocals_auto=False)
        st.update(start=d["start"], dur=d["dur"], lines=[dict(x) for x in d["lines"]], words=[dict(x) for x in d["words"]],
                  text=d["text"], style=d["style"], fx=d["fx"], warp=d["warp"], kin=dict(d["kin"]), pos=d["pos"], scale=d["scale"],
                  mode=d["mode"], quality=d["quality"], tags=d["tags"] or st["tags"], result=None, cur=-1, kplan=None)
        if d["vocals"] and Path(d["vocals"]).is_file():
            st.update(vocals=Path(d["vocals"]), vocals_auto=False)
        if d["bg"]:
            st["visuals"] = PM.visuals()
            v = next((x for x in st["visuals"] if x.get("file") == d["bg"]["file"]), None)
            if v:
                choose_visual(v)
                st["vis"] = dict(d["vis"])
                load_frame()
            else:
                miss.append("le visuel")
        elif d["gen"]:
            st.update(gen=dict(d["gen"]), bg=None)
            load_frame()
        st["preset"] = {"id": p["id"], "name": p["name"]}
        render_all()
        render_visuals()
        render_presets()
        draw_sub()
        ctx.toast(f"Preset « {p['name']} » ouvert" + (f" ({' et '.join(miss)} introuvable)" if miss else ""))

    def open_presets():
        items = PM.presets()
        dlg = tk.Toplevel(root, bg=PANEL)
        dlg.title("Ouvrir un preset")
        dlg.transient(root)
        dlg.resizable(False, False)
        f = tk.Frame(dlg, bg=PANEL, padx=22, pady=18)
        f.pack(fill="both", expand=True)
        label(f, "Tes presets", 12, bold=True).pack(anchor="w")
        label(f, "Le son, l'extrait, les paroles à leur place, le fond, la police, le style et les # reviennent tels quels.", 9, MUTED,
              wrap=420).pack(anchor="w", pady=(4, 10))
        lst = tk.Frame(f, bg=PANEL)
        lst.pack(fill="x")

        def fill():
            clear(lst)
            now = PM.presets()
            if not now:
                label(lst, "Aucun preset pour l'instant : règle ta Promo puis « Enregistrer ».", 9, MUTED, wrap=420).pack(anchor="w")
            for p in now[:60]:
                row = tk.Frame(lst, bg=PANEL2, padx=10, pady=6)
                row.pack(fill="x", pady=2)
                d = p["data"]
                txt = tk.Frame(row, bg=PANEL2)
                txt.pack(side="left", fill="x", expand=True)
                tk.Label(txt, text=p["name"], bg=PANEL2, fg=FG, font=(FONT, 10, "bold"), anchor="w").pack(anchor="w")
                meta = " · ".join(x for x in (d["title"][:30], f"{len(d['lines'])} ligne" + ("s" if len(d["lines"]) > 1 else "") if d["lines"] else "",
                                              PM.STYLES[d["style"]]["label"] if d["style"] in PM.STYLES else "",
                                              time.strftime("%d/%m %H:%M", time.localtime(p["at"])) if p["at"] else "") if x)
                tk.Label(txt, text=meta, bg=PANEL2, fg=FAINT, font=(FONT, 8), anchor="w").pack(anchor="w")
                Btn(row, "Supprimer", lambda p=p: delete(p), kind="subtle", padx=6, pady=2).pack(side="right")
                Btn(row, "Renommer", lambda p=p: ask_name("Renommer", p["name"], lambda n, p=p: rename(p, n)),
                    kind="subtle", padx=6, pady=2).pack(side="right")
                Btn(row, "Ouvrir", lambda p=p: (dlg.destroy(), apply_preset(p)), kind="primary", padx=10, pady=2).pack(side="right", padx=4)

        def rename(p, n):
            q = PM.preset_rename(p["id"], n)
            if st.get("preset") and st["preset"]["id"] == p["id"]:
                st["preset"]["name"] = q["name"]
                render_presets()
            fill()

        def delete(p):
            if not ctx.messagebox.askyesno("Supprimer", f"Supprimer le preset « {p['name']} » ?", parent=dlg):
                return
            PM.preset_delete(p["id"])
            if st.get("preset") and st["preset"]["id"] == p["id"]:
                st["preset"] = None
                render_presets()
            fill()
        fill()
        Btn(f, "Fermer", dlg.destroy, kind="subtle", padx=10, pady=5).pack(anchor="e", pady=(12, 0))
        dlg.bind("<Escape>", lambda _e: dlg.destroy())
        dlg.update_idletasks()
        dlg.geometry(f"+{root.winfo_rootx() + 220}+{root.winfo_rooty() + 90}")
        st["dlg"] = dlg
        return items

    def render_all():
        render_presets()
        render_sound()
        render_lyrics()
        render_style()
        render_out()
        render_desc()
        draw_preview()

    def on_show():
        load_projects()
        if st["visuals"] is None:
            load_visuals()
        if not st["fonts"]:
            def fonts():
                PM.ensure_fonts()
                register_fonts()
                return True
            bg(fonts, lambda ok: (st.update(fonts=bool(ok)), render_style(), draw_sub()))
    ctx.on_show["promo"] = on_show
    render_all()
    render_visuals()
    # (tests / captures : actions de la page)
    st["api"] = {"set_audio": set_audio, "render_all": render_all, "load_frame": load_frame, "draw_preview": draw_preview,
                 "render_visuals": render_visuals, "norm": lambda: norm_lines(st["lines"], st["dur"]),
                 "choose_visual": choose_visual, "start_video": start_video, "snapshot": snapshot, "save_preset": save_preset,
                 "apply_preset": apply_preset, "open_presets": open_presets, "stop_video": stop_video, "show_frame": show_video_frame}
    ctx.root._promo = st
    return st
