"""Bruitages du mode 3D : de vrais enregistrements CC0 (liste et liens : scripts/sfx/SOURCES.md), découpés, superposés
et posés dans la même petite pièce, puis réglés à la même force. Rien de synthétique, sauf l'écho de la pièce.

    python3 scripts/sfx/mix.py <dossier des enregistrements>     (numpy, scipy, ffmpeg)

→ artifact/sfx.flac (tous les sons à la suite) et artifact/sfx.json {son: [[début, durée], …]}, en secondes."""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy import signal as S

SR = 44100
ROOT = Path(__file__).resolve().parents[2]
RAW = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(".")

# une couche : (fichier, début, durée, retard, niveau dB, {rate vitesse, lp / hp filtres Hz, fin / fade montée et descente en s})
F = lambda f, at=0.0, dur=0.6, dl=0.0, db=0.0, **k: (f, at, dur, dl, db, k)  # noqa: E731
SW, KEY = "ui51/switch{}.wav", "keyb/keypress-{:03d}.wav"

# son : (force visée en dB, part de pièce 0–1, [variantes, chacune une liste de couches])
CUES = {
    # ---------- la machine : survol (très léger), puis entrée dans l'objet
    "h_search": (-40, .5, [[F("sfx100b/sfx100v2_glass_04.ogg", rate=r, hp=900)] for r in (.92, 1.0)]),
    "c_search": (-30, .45, [[F("sfx100b/sfx100v2_glass_02.ogg", rate=.86, db=0), F("sfx100/switch_01.ogg", db=-8, rate=.8)]]),
    "h_promo": (-39, .3, [[F("mech7/mechanical_clicks-02.flac", dur=.2)], [F("mech7/mechanical_clicks-04.flac", dur=.2)]]),
    "c_promo": (-30, .3, [[F("mechs/mechanical1.wav", at=.28, dur=.5, lp=6500), F("rpg50/doorClose_4.ogg", at=.08, dl=.02, db=-7, lp=700), F("steam/steam_hisses_-_Marker_#1.wav", dur=1.0, dl=.2, db=-15, lp=6000, hp=500, fade=.6)]]),
    "h_sounds": (-39, .3, [[F("sfx100/switch_01.ogg", rate=r)] for r in (1.0, 1.1)]),
    "c_sounds": (-30, .35, [[F("light/light_switch_turn_on.mp3", rate=.8, lp=7000), F("rpg50/dropLeather.ogg", at=.1, dl=.015, db=-3, lp=500, rate=.85), F("sfx100/switch_02.ogg", dl=.1, db=-12, rate=.7)]]),
    "h_saved": (-39, .5, [[F("rpg50/dropLeather.ogg", at=.1, dur=.2, lp=420, rate=.8)]]),
    "c_saved": (-29, .4, [[F("rpg50/dropLeather.ogg", at=.1, dur=.25, lp=380, rate=.72), F("rpg50/dropLeather.ogg", at=.1, dur=.25, dl=.27, db=-3, lp=330, rate=.62), F("sfx100/glass_02.ogg", db=-19, rate=.7, lp=5000)]]),
    "h_recs": (-39, .3, [[F("sfx100b/sfx100v2_metal_06.ogg", rate=.75, lp=6000)], [F("mechs/lightclunk2.wav")]]),
    "c_recs": (-30, .25, [[F("breaker/switch_on.wav", at=.42, dur=.4, lp=7000), F("doorlock/DoorLock.wav", at=.1, dl=.11, db=-3, lp=4500)]]),
    "h_train": (-38, .4, [[F("mw100/wood_hit_03.ogg", dur=.25)]]),
    "c_train": (-30, .4, [[F("mw100/wood_hit_03.ogg", dur=.3), F("mw100/wood_hit_03.ogg", dur=.3, dl=.22, db=-2, rate=.8), F("mw100/wood_hit_03.ogg", dur=.3, dl=.44, db=-5)]]),
    "h_verify": (-39, .3, [[F("rpg50/metalClick.ogg", at=.07, dur=.16, lp=5500)]]),
    "c_verify": (-29, .35, [[F("mechs/squeakyclick1.wav", at=.08, dur=.16, db=-10, lp=6000), F("mw100/wood_close_02.ogg", dl=.13, lp=2600), F("rpg50/bookClose.ogg", at=.05, dl=.14, db=-5, lp=900)]]),
    "h_history": (-38, .3, [[F("tick3/ticking_clock_-_tick1.wav")], [F("tick3/ticking_clock_-_tick3.wav")]]),
    "c_history": (-30, .3, [[F("wind/multiwind2.wav", at=.03, dur=.62, hp=110), F("tick3/ticking_clock_-_tick4.wav", dl=.62, db=-5)]]),
    "h_pc": (-39, .25, [[F("btn16/Clic03.mp3.flac", dur=.13)], [F("btn16/Clic05.mp3.flac", dur=.13)]]),
    "c_pc": (-30, .3, [[F("tape/tape_recorder_opening.wav", at=.28, dur=.35, db=-7, lp=6500), F("tape/tape_recorder_closing.wav", at=.8, dur=.35, dl=.24, lp=6500), F("mw100/wood_hit_08.ogg", dl=.25, db=-9, lp=700)]]),
    "h_phone": (-39, .2, [[F("btn16/Clic06.mp3.flac", dur=.13)]]),
    "c_phone": (-31, .2, [[F("btn16/button02.mp3.flac"), F("btn16/Clic08.mp3.flac", dl=.12, db=-4)]]),
    "h_flmake": (-38, .2, [[F(KEY.format(n))] for n in (4, 13, 17)]),
    "c_flmake": (-30, .25, [[F(KEY.format(4)), F(KEY.format(13), dl=.1, db=-1), F(KEY.format(17), dl=.2, db=-1), F("sfx100/switch_02.ogg", dl=.31, db=1, rate=.8)]]),
    "h_settings": (-39, .3, [[F("wind/singlewind1.wav", hp=120)], [F("wind/singlewind3.wav", hp=120)]]),
    "c_settings": (-30, .3, [[F("wind/multiwind1.wav", at=.08, dur=.5, rate=.85, hp=110), F("workshop/workshop_-_ratchet1.wav", at=.36, dur=.8, db=-7, lp=5000), F("mechs/lightclunk1.wav", at=.08, dl=.6, db=-1)]]),
    "h_devices": (-39, .2, [[F("btn16/Clic01.mp3.flac", dur=.13)]]),
    "c_devices": (-30, .25, [[F("rpg50/metalLatch.ogg", rate=.8, lp=5000, db=-5), F("sfx100/microwave_door_close.ogg", at=.3, dur=.35, dl=.09, lp=4500)]]),
    "h_door": (-41, .4, [[F("mw100/wood_misc_05.ogg", dur=.2, rate=.8, lp=3000)]]),
    # les trajets : de l'air, et les lames de bois du mur
    "go": (-38, .3, [[F("sfx100b/sfx100v2_air_02.ogg", dur=.95, rate=.62, lp=1900, hp=140, fin=.45, fade=.7)]]),
    "menu": (-34, .4, [[F("mw100/wood_misc_04.ogg", db=-6, rate=.85, lp=3500), F("sfx100b/sfx100v2_air_02.ogg", dur=.9, rate=.55, db=-3, lp=1700, hp=140, fin=.4, fade=.7), F("rpg50/doorClose_4.ogg", at=.08, dl=.72, db=-7, lp=600)]]),
    "swap": (-36, .35, [[F("mw100/wood_misc_04.ogg", rate=.95, db=-2, lp=4000), F("sfx100b/sfx100v2_air_02.ogg", dur=.7, rate=.8, db=-7, lp=2200, hp=160, fin=.18, fade=.45)], [F("mw100/wood_misc_03.ogg", rate=1.05, db=-2, lp=4000), F("sfx100b/sfx100v2_air_02.ogg", dur=.7, rate=.85, db=-7, lp=2200, hp=160, fin=.18, fade=.45)]]),
    # ---------- dans les pages
    "hov": (-43, .15, [[F(KEY.format(n), rate=1.15, lp=6000)] for n in (21, 16, 18, 22)]),
    "hov_card": (-43, .2, [[F("rpg50/cloth4.ogg", dur=.2, rate=1.2)], [F("rpg50/handleSmallLeather.ogg", at=.1, rate=1.2)], [F("sfx100/paper_03.ogg", dur=.16, lp=5000)]]),
    "tap": (-34, .15, [[F(KEY.format(n))] for n in (6, 4, 13, 19)]),
    "tap_big": (-31, .22, [[F("clips87/click10.wav", at=.05), F("mw100/wood_hit_08.ogg", db=-8, lp=600)], [F("clips87/click15.wav", at=.05, rate=.9), F("mw100/wood_hit_08.ogg", db=-8, lp=600)]]),
    "chip": (-36, .15, [[F("btn16/Clic03.mp3.flac", dur=.13)], [F("btn16/Clic05.mp3.flac", dur=.13)], [F("btn16/Clic01.mp3.flac", dur=.13)]]),
    "tab": (-36, .2, [[F("rpg50/bookFlip3.ogg", db=-4, lp=6000), F("sfx100/switch_01.ogg", dl=.03, db=-3)]]),
    "on": (-32, .22, [[F("light/light_switch_turn_on.mp3", lp=8000), F("mw100/wood_hit_08.ogg", db=-12, lp=700)]]),
    "off": (-33, .22, [[F("light/light_switch_turn_off.mp3", rate=.88, lp=7000), F("mw100/wood_hit_08.ogg", db=-13, lp=600)]]),
    "fav": (-34, .4, [[F("sfx100b/sfx100v2_glass_04.ogg", rate=1.12, db=-3, hp=700), F("rpg50/dropLeather.ogg", at=.1, dur=.2, lp=450, rate=.85)]]),
    "unfav": (-36, .2, [[F("rpg50/dropLeather.ogg", at=.1, dur=.2, lp=600)]]),
    "open": (-34, .3, [[F("rpg50/bookOpen.ogg", db=-1), F("rpg50/bookFlip2.ogg", dl=.02, db=-5, lp=5500)]]),
    "close": (-35, .3, [[F("rpg50/bookClose.ogg", at=.05, lp=2500)]]),
    "ctx": (-36, .2, [[F("sfx100/paper_03.ogg", dur=.2, db=-5, lp=6000), F("sfx100/switch_01.ogg", dl=.02, db=-1, rate=1.1)]]),
    "lift": (-36, .25, [[F("rpg50/handleSmallLeather2.ogg", at=.12), F("sfx100/paper_01.ogg", dur=.25, db=-8, lp=5000)]]),
    "slide": (-42, .2, [[F("rpg50/cloth4.ogg", dur=.22)], [F("rpg50/cloth2.ogg", at=.08, dur=.25)]]),
    "drop": (-31, .3, [[F("mw100/wood_close_01.ogg", lp=3500), F("rpg50/bookPlace1.ogg", at=.04, db=-6, lp=1800)]]),
    "send": (-33, .3, [[F("sfx100b/sfx100v2_air_03.ogg", db=-6, rate=.75, lp=3500, fin=.08), F("rpg50/bookFlip3.ogg", db=-7), F("mw100/wood_hit_08.ogg", dl=.22, lp=1500), F("rpg50/metalClick.ogg", at=.07, dur=.18, dl=.23, db=-8, lp=6000)]]),
    "trash": (-35, .25, [[F("paper/Paper_Crushed_-_2.wav", dur=.42, lp=6000, fade=.15)]]),
    "err": (-33, .25, [[F("doorlock/LockedDoorHandleJiggle.wav", at=.05, dur=.4, lp=3500)]]),
}


def load(name):
    p = next((x for x in RAW.rglob(Path(name).name) if x.relative_to(RAW).parts[0] == name.split("/")[0]), None)
    if p is None:  # noms avec des espaces dans certaines archives
        p = next(x for x in RAW.rglob("*") if x.name.replace(" ", "_") == Path(name).name)
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(p), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True)
    return np.frombuffer(r.stdout, np.float32).astype(float)


def onset(x):
    """Le vrai début du son : pas de silence avant (sinon le clic paraît en retard)."""
    e = np.abs(x)
    return max(0, int(np.argmax(e > e.max() * .06)) - int(.0015 * SR))


def layer(f, at, dur, dl, db, k):
    x = load(f)[int(at * SR):][:int(dur * SR)]
    x = x[onset(x):]
    if k.get("rate", 1) != 1:
        n = int(len(x) / k["rate"])
        x = S.resample_poly(x, 1000, int(1000 * k["rate"])) if k["rate"] > 1 else S.resample(x, n)
    for kind, key in (("low", "lp"), ("high", "hp")):
        if key in k:
            x = S.sosfilt(S.butter(2, k[key], kind, fs=SR, output="sos"), x)
    a, z = int(k.get("fin", .0008) * SR), min(len(x) // 2, int(k.get("fade", .03) * SR))
    a = min(a, len(x) // 2)
    x[:a] *= np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    x[-z:] *= np.cos(np.linspace(0, np.pi / 2, z)) ** 2
    x *= 10 ** (db / 20) / (np.abs(x).max() + 1e-9)
    return np.concatenate([np.zeros(int(dl * SR)), x])


def room():
    """La pièce : quelques échos proches, puis une fin mate de 0,28 s."""
    r, n = np.random.default_rng(7), int(.28 * SR)
    t = np.arange(n) / SR
    y = r.standard_normal(n) * np.exp(-t / .055) * np.minimum(1, t / .012) * .5
    for ms, g in ((7, .7), (11, -.5), (17, .4), (23, .32), (31, -.25)):
        y[int(ms * SR / 1000)] += g * 6
    y = S.sosfilt(S.butter(2, [180, 4200], "band", fs=SR, output="sos"), y)
    return y / np.sqrt((y ** 2).sum())


def weigh(x):
    """Force ressentie : l'oreille entend moins les graves (pondération A), sur 50 ms."""
    X, f = np.fft.rfft(x, 2 * len(x)), np.fft.rfftfreq(2 * len(x), 1 / SR)
    A = 1.2589 * 12194 ** 2 * f ** 4 / ((f ** 2 + 20.6 ** 2) * np.sqrt((f ** 2 + 107.7 ** 2) * (f ** 2 + 737.9 ** 2)) * (f ** 2 + 12194 ** 2) + 1e-9)
    y, n = np.fft.irfft(X * A)[:len(x)], int(.05 * SR)
    return 10 * np.log10(np.convolve(y ** 2, np.ones(n) / n).max() + 1e-12)


PEAK = -11.0  # jamais plus haut : même plusieurs sons ensemble ne saturent pas


def cue(target, wet, layers, ir):
    ls = [layer(*x) for x in layers]
    x = np.zeros(max(map(len, ls)) + int(.3 * SR))
    for y in ls:
        x[:len(y)] += y
    x = x + wet * .5 * S.fftconvolve(x, ir)[:len(x)]
    x = S.sosfilt(S.butter(2, 55, "high", fs=SR, output="sos"), x)
    b, a = S.butter(1, 7000, "low", fs=SR)
    x = .55 * x + .45 * S.lfilter(b, a, x)  # aigus adoucis : jamais agressif
    keep = np.nonzero(np.abs(x) > np.abs(x).max() * 10 ** (-52 / 20))[0]
    x = x[:keep[-1] + 1]
    z = min(len(x) // 3, int(.04 * SR))
    x[-z:] *= np.linspace(1, 0, z) ** 2
    x *= 10 ** ((target - weigh(x)) / 20)
    # crêtes arrondies doucement, sans cassure
    lim = 10 ** (PEAK / 20)
    k = lim * .6
    over = np.abs(x) > k
    x[over] = np.sign(x[over]) * (k + (lim - k) * np.tanh((np.abs(x[over]) - k) / (lim - k)))
    return x


def main():
    ir, out, idx, n = room(), [], {}, 0
    gap = np.zeros(int(.03 * SR))
    for name, (target, wet, vs) in CUES.items():
        idx[name] = []
        for v in vs:
            x = cue(target, wet, v, ir)
            out += [gap, x]
            n += len(gap)
            idx[name].append([round(n / SR, 5), round(len(x) / SR, 4)])
            n += len(x)
            print(f"{name:10s} {len(x) / SR:5.2f}s  force {weigh(x):6.1f}  crête {20 * np.log10(np.abs(x).max()):6.1f}")
    x = np.concatenate([*out, gap])
    pcm = (np.clip(x + np.random.default_rng(1).triangular(-1, 0, 1, len(x)) / 32768, -1, 1) * 32767).astype("<i2")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-", "-compression_level", "12", str(ROOT / "artifact/sfx.flac")], input=pcm.tobytes(), check=True)
    (ROOT / "artifact/sfx.json").write_text(json.dumps(idx, separators=(",", ":")) + "\n")
    print(len(CUES), "sons,", round(len(x) / SR, 1), "s,", (ROOT / "artifact/sfx.flac").stat().st_size // 1024, "Ko")


if __name__ == "__main__":
    main()
