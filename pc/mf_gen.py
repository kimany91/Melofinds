"""Fonds générés pour Promo : de l'art en formules (pas d'IA), qui bouge avec TA musique.

Le son de l'extrait est découpé en images (30 par seconde) ; pour chacune on mesure les basses,
les médiums, les aigus et les coups (kick) ; le fond est un champ de couleurs calculé pixel par
pixel (sinus, anneaux, tunnel, liquide) dont la vitesse, la luminosité et les couleurs suivent
ces mesures. Même calcul dans l'app web (src/core/genart.js) : l'aperçu = la vidéo.
"""

import math
import subprocess

import mf_core as C

FPS = 30
SR = 22050
WIN = 2048
STYLES = {"aurore": "Aurore", "anneaux": "Anneaux", "tunnel": "Tunnel", "liquide": "Liquide"}
# palettes « cosinus » : couleur(t) = a + b·cos(2π(c·t + d))
PALETTES = {
    "feu": ((0.55, 0.25, 0.10), (0.45, 0.30, 0.12), (1.0, 1.0, 1.0), (0.00, 0.08, 0.16)),
    "ocean": ((0.08, 0.28, 0.42), (0.08, 0.24, 0.32), (1.0, 1.0, 1.0), (0.55, 0.50, 0.45)),
    "neon": ((0.42, 0.18, 0.50), (0.40, 0.30, 0.45), (1.0, 1.0, 1.0), (0.72, 0.92, 0.18)),
    "nuit": ((0.30, 0.30, 0.38), (0.30, 0.30, 0.36), (1.0, 1.0, 1.0), (0.10, 0.10, 0.15)),
}
PALETTE_NAMES = {"feu": "Feu", "ocean": "Océan", "neon": "Néon", "nuit": "Nuit"}
BANDS = ((20, 150), (150, 2000), (2000, 10000))  # basses, médiums, aigus (Hz)


class GenError(Exception):
    pass


def decode(audio, start, dur):
    """Extrait du son → échantillons mono 22,05 kHz (numpy float32)."""
    import numpy as np
    ffmpeg = C.tool_path("ffmpeg.exe")
    if not ffmpeg:
        raise GenError("ffmpeg manquant")
    r = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-ss", f"{max(0.0, float(start)):.3f}",
                        "-t", f"{float(dur):.3f}", "-i", str(audio), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                       capture_output=True, timeout=300, creationflags=C.NO_WINDOW, stdin=subprocess.DEVNULL)
    if r.returncode != 0:
        raise GenError("son illisible")
    return np.frombuffer(r.stdout, dtype="<f4").astype(np.float32)


def features(samples, sr=SR, fps=FPS, frames=None):
    """Mesures par image : liste de dicts {b, m, h, beat, phase} (0..1, phase qui avance avec les basses)."""
    import numpy as np
    x = np.asarray(samples, dtype=np.float64)
    hop = sr / fps
    n = frames if frames is not None else max(1, int(len(x) / hop))
    win = np.hanning(WIN)
    freqs = np.fft.rfftfreq(WIN, 1 / sr)
    idx = [(freqs >= lo) & (freqs < hi) for lo, hi in BANDS]
    raw = np.zeros((n, 3))
    pad = np.concatenate([np.zeros(WIN // 2), x, np.zeros(WIN)])
    for k in range(n):
        a = int(k * hop)
        spec = np.abs(np.fft.rfft(pad[a:a + WIN] * win)) ** 2
        for j in range(3):
            raw[k, j] = math.log1p(float(spec[idx[j]].mean()) * 1000.0)
    out = []
    norm = np.percentile(raw, 95, axis=0) if n else np.ones(3)
    norm[norm <= 1e-9] = 1.0
    lo = np.percentile(raw, 10, axis=0) if n else np.zeros(3)
    sm = [0.0, 0.0, 0.0]
    beat, phase, prev = 0.0, 0.0, 0.0
    for k in range(n):
        v = [min(1.0, max(0.0, (raw[k, j] - lo[j]) / max(1e-9, norm[j] - lo[j]))) for j in range(3)]
        for j in range(3):
            sm[j] += (v[j] - sm[j]) * (0.6 if v[j] > sm[j] else 0.15)
        onset = max(0.0, v[0] - prev - 0.12)
        prev = v[0]
        beat = max(min(1.0, onset * 3.0), beat * 0.85)
        phase += (0.5 + 1.5 * sm[0]) / fps
        out.append({"b": round(sm[0], 4), "m": round(sm[1], 4), "h": round(sm[2], 4), "beat": round(beat, 4), "phase": round(phase, 4)})
    return out


def audio_features(audio, start, dur, fps=FPS):
    return features(decode(audio, start, dur), SR, fps, frames=max(1, int(round(float(dur) * fps))))


def frame(style, palette, f, w, h):
    """Une image du fond (numpy uint8, h × w × 3) pour les mesures f."""
    import numpy as np
    pal = PALETTES.get(palette) or PALETTES["feu"]
    asp = w / h
    xs = (np.arange(w) + 0.5) / w * 2 - 1
    ys = (np.arange(h) + 0.5) / h * 2 - 1
    x, y = np.meshgrid(xs * asp, ys)
    p, b, m, hi, bt = f["phase"], f["b"], f["m"], f["h"], f["beat"]
    r = np.sqrt(x * x + y * y)
    if style == "anneaux":
        v = 0.5 + 0.5 * np.sin(r * 14 - p * 4 - bt * 3) * np.exp(-r * 1.2 * (1 - 0.5 * b))
    elif style == "tunnel":
        a = np.arctan2(y, x) / math.pi
        z = 1 / (r + 0.15)
        v = 0.5 + 0.25 * np.sin(z * 4 - p * 4) + 0.25 * np.sin(a * 6 * math.pi + p + z)
    elif style == "liquide":
        qx = x + 0.4 * np.sin(y * 3 + p)
        qy = y + 0.4 * np.sin(x * 3 - p * 1.1)
        rx = qx + 0.3 * np.sin(qy * 4 + p * 0.7 + 2 * b)
        ry = qy + 0.3 * np.sin(qx * 4 - p * 0.5)
        v = 0.5 + 0.5 * np.sin(rx * 3 + ry * 2 + p)
    else:  # aurore
        s = (np.sin(x * 3.0 + p) + np.sin(y * 2.0 * (1 + 0.3 * math.sin(p * 0.3)) + p * 1.3) + np.sin((x + y) * 2.5 + p * 0.7)
             + np.sin(np.sqrt((x + 0.3 * math.sin(p)) ** 2 + (y - 0.4 * math.cos(p * 0.8)) ** 2) * 6 - p * 2))
        v = s / 8 + 0.5
    v = v + 0.025 * hi * np.sin(x * 23 + p * 5) * np.sin(y * 19 - p * 4)  # scintillement léger des aigus
    t = v + 0.15 * m + 0.02 * p
    rgb = np.stack([pal[0][c] + pal[1][c] * np.cos(2 * math.pi * (pal[2][c] * t + pal[3][c])) for c in range(3)], axis=-1)
    light = 0.55 + 0.45 * b + 0.3 * bt
    if style == "tunnel":
        light = light * (np.clip(r * 1.5, 0, 1) + 0.2 * b)[..., None]
    vign = np.clip(1 - 0.45 * ((x / max(asp, 1e-3)) ** 2 + y ** 2) / 2, 0, 1)[..., None]
    img = np.clip(rgb * light * vign * 0.85, 0, 1)
    return (img * 255 + 0.5).astype(np.uint8)


def png(img):
    """Image numpy → PNG (pour l'aperçu du logiciel), sans bibliothèque en plus."""
    import struct
    import zlib
    h, w, _ = img.shape
    raw = b"".join(b"\x00" + img[i].tobytes() for i in range(h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 1)) + chunk(b"IEND", b""))


def write_frames(feats, style, palette, w, h, stream, stop=None):
    """Toutes les images, brutes (RGB), dans stream (entrée de ffmpeg)."""
    for f in feats:
        if stop is not None and stop.is_set():
            return
        stream.write(frame(style, palette, f, w, h).tobytes())
