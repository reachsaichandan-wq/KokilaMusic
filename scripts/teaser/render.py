"""60-second KokilaMusic teaser, rendered frame by frame and cut to the music's beat grid.

python scripts/teaser/render.py <demo screenshots dir> <work dir with music.mp3 and vo/l0..l8.mp3> <out.mp4>
"""
import math
import random
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H, FPS, DUR = 1920, 1080, 30, 60.0
BEAT, PHASE = 0.49923, 0.05  # measured from the track: 120.2 BPM, first beat at 0.05 s
FONTS = Path('C:/Windows/Fonts')
BLACK, BOLD, REG = FONTS / 'seguibl.ttf', FONTS / 'segoeuib.ttf', FONTS / 'segoeui.ttf'

PINK = (255, 64, 112)
CRIMSON = (176, 16, 58)
VIOLET = (110, 40, 255)
BLUE = (24, 60, 255)
INK = (8, 5, 12)
WHITE = (255, 255, 255)

# Voiceover lines and where they start (seconds).
VO_AT = [0.35, 4.1, 7.7, 12.7, 30.2, 34.3, 38.4, 45.0, 55.8, 16.25]

SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('.')
WORK = Path(sys.argv[2]) if len(sys.argv) > 2 else Path('.')
OUT = Path(sys.argv[3]) if len(sys.argv) > 3 else Path('teaser.mp4')
APP = Path(__file__).resolve().parents[2]


# ---------- timing helpers ----------
def clamp(x, a=0.0, b=1.0):
    return a if x < a else b if x > b else x


def prog(t, a, b):
    return clamp((t - a) / (b - a))


def eo(x):  # ease out cubic
    x = clamp(x)
    return 1 - (1 - x) ** 3


def eio(x):  # ease in-out cubic
    x = clamp(x)
    return 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2


def eback(x, s=1.7):  # ease out back (overshoot)
    x = clamp(x) - 1
    return 1 + (s + 1) * x ** 3 + s * x ** 2


def beat_index(t):
    return math.floor((t - PHASE) / BEAT)


def hit(t, k=6.0):
    """1 on each beat, decaying to 0 before the next one."""
    f = ((t - PHASE) / BEAT) % 1
    return math.exp(-f * k)


def lerp(a, b, x):
    return a + (b - a) * x


def lerpc(c1, c2, x):
    return tuple(round(lerp(c1[i], c2[i], clamp(x))) for i in range(3))


# ---------- music analysis for reactive shapes ----------
def load_bands():
    raw = WORK / 'music.raw'
    if not raw.exists():
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(WORK / 'music.mp3'), '-ac', '1', '-ar', '22050', '-f', 'f32le', str(raw)], check=True)
    x = np.fromfile(raw, np.float32)
    sr, win, nb = 22050, 2048, 32
    edges = np.geomspace(40, 9000, nb + 1)
    freqs = np.fft.rfftfreq(win, 1 / sr)
    idx = [(np.searchsorted(freqs, edges[i]), max(np.searchsorted(freqs, edges[i + 1]), np.searchsorted(freqs, edges[i]) + 1)) for i in range(nb)]
    frames = int(DUR * FPS)
    out = np.zeros((frames, nb), np.float32)
    level = np.zeros(frames, np.float32)
    hann = np.hanning(win)
    for f in range(frames):
        c = int(f / FPS * sr)
        seg = x[max(0, c - win // 2): c + win // 2]
        if len(seg) < win:
            seg = np.pad(seg, (0, win - len(seg)))
        sp = np.abs(np.fft.rfft(seg * hann))
        out[f] = [np.log1p(sp[a:b].mean() * 4) for a, b in idx]
        level[f] = np.sqrt((seg ** 2).mean())
    out /= np.percentile(out, 98, axis=0) + 1e-6
    level /= np.percentile(level, 98) + 1e-6
    # light smoothing over time
    for f in range(1, frames):
        out[f] = np.maximum(out[f], out[f - 1] * 0.8)
    return np.clip(out, 0, 1.2), np.clip(level, 0, 1.2)


BANDS, LEVEL = load_bands()


def bands_at(t):
    return BANDS[min(len(BANDS) - 1, max(0, int(t * FPS)))]


def level_at(t):
    return float(LEVEL[min(len(LEVEL) - 1, max(0, int(t * FPS)))])


# ---------- drawing primitives ----------
YY, XX = np.mgrid[0:H, 0:W].astype(np.float32)


def radial(cx=0.5, cy=0.5):
    d = np.sqrt(((XX - cx * W) / W) ** 2 + ((YY - cy * H) / W) ** 2) / 0.75
    return np.clip(d, 0, 1)[..., None]


R_CENTER = radial()
VIGNETTE = Image.fromarray((np.clip((R_CENTER[..., 0] - 0.45) * 1.6, 0, 1) ** 1.6 * 200).astype(np.uint8))
_vig = Image.new('RGBA', (W, H), (0, 0, 0, 0))
_vig.putalpha(VIGNETTE)
VIGNETTE = _vig
rng = np.random.default_rng(7)
GRAIN = [Image.fromarray(rng.integers(0, 255, (H // 2, W // 2), dtype=np.uint8)).resize((W, H)) for _ in range(4)]


def background(c_in, c_out, cx=0.5, cy=0.5):
    d = R_CENTER if (cx, cy) == (0.5, 0.5) else radial(cx, cy)
    a = np.array(c_in, np.float32)
    b = np.array(c_out, np.float32)
    img = (a + (b - a) * d).astype(np.uint8)
    return Image.fromarray(img, 'RGB').convert('RGBA')


def paste(canvas, layer, cx, cy, alpha=1.0):
    """Composite `layer` centered on (cx, cy), clipping at the frame edges."""
    if alpha <= 0.003:
        return
    if alpha < 0.999:
        layer = layer.copy()
        layer.putalpha(layer.getchannel('A').point(lambda v: int(v * alpha)))
    x, y = int(round(cx - layer.width / 2)), int(round(cy - layer.height / 2))
    sx, sy = max(0, -x), max(0, -y)
    ex, ey = min(layer.width, W - x), min(layer.height, H - y)
    if ex <= sx or ey <= sy:
        return
    canvas.alpha_composite(layer, (x + sx, y + sy), (sx, sy, ex, ey))


def xform(layer, scale=1.0, rot=0.0):
    if abs(scale - 1) > 1e-3:
        layer = layer.resize((max(1, int(layer.width * scale)), max(1, int(layer.height * scale))), Image.BILINEAR)
    if abs(rot) > 0.05:
        layer = layer.rotate(rot, expand=True, resample=Image.BICUBIC)
    return layer


@lru_cache(maxsize=256)
def text(s, size, color=WHITE, font=BLACK, tracking=0.0, stroke=0, baseline=False):
    f = ImageFont.truetype(str(font), size)
    widths = [f.getlength(ch) for ch in s]
    track = size * tracking
    w = int(sum(widths) + track * max(0, len(s) - 1)) + 40 + stroke * 2
    asc, desc = f.getmetrics()
    h = asc + desc + 40
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    x = 20 + stroke
    for ch, cw in zip(s, widths):
        if stroke:
            d.text((x, 20), ch, font=f, fill=(0, 0, 0, 0), stroke_width=stroke, stroke_fill=color + (255,))
        else:
            d.text((x, 20), ch, font=f, fill=color + (255,))
        x += cw + track
    box = img.getbbox() or (0, 0, 1, 1)
    if baseline:  # keep the full line height so letters drawn one by one share a baseline
        return img.crop((box[0], 0, box[2], h))
    return img.crop(box)


def glow(layer, radius=18, strength=1.0):
    g = layer.filter(ImageFilter.GaussianBlur(radius))
    if strength != 1.0:
        g.putalpha(g.getchannel('A').point(lambda v: min(255, int(v * strength))))
    out = Image.new('RGBA', (layer.width + radius * 4, layer.height + radius * 4), (0, 0, 0, 0))
    out.alpha_composite(g.resize(g.size), (radius * 2, radius * 2))
    out.alpha_composite(layer, (radius * 2, radius * 2))
    return out


def chroma(frame, amount):
    """Split red and blue apart horizontally: a punchy hit effect."""
    d = int(amount)
    if d < 1:
        return frame
    a = np.array(frame)
    a[..., 0] = np.roll(a[..., 0], d, axis=1)
    a[..., 2] = np.roll(a[..., 2], -d, axis=1)
    return Image.fromarray(a)


def flash(canvas, amount, color=WHITE):
    if amount > 0.003:
        canvas.alpha_composite(Image.new('RGBA', (W, H), color + (int(255 * clamp(amount)),)))


def ring(canvas, cx, cy, r, width, color, alpha=1.0):
    if r <= 1 or alpha <= 0:
        return
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(ov).ellipse((cx - r, cy - r, cx + r, cy + r), outline=color + (int(255 * clamp(alpha)),), width=max(1, int(width)))
    canvas.alpha_composite(ov)


# ---------- phones ----------
def phone_img(shot: Image.Image, width: int) -> Image.Image:
    bezel = round(width * 0.035)
    sw = width - 2 * bezel
    sh = round(shot.height * sw / shot.width)
    screen = shot.convert('RGB').resize((sw, sh), Image.LANCZOS)
    r_out = round(width * 0.15)
    out = Image.new('RGBA', (width, sh + 2 * bezel), (0, 0, 0, 0))
    d = ImageDraw.Draw(out)
    d.rounded_rectangle((0, 0, width - 1, sh + 2 * bezel - 1), r_out, fill=(16, 16, 18, 255))
    d.rounded_rectangle((3, 3, width - 4, sh + 2 * bezel - 4), r_out - 3, outline=(90, 90, 98, 255), width=3)
    mask = Image.new('L', (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, sw - 1, sh - 1), r_out - bezel, fill=255)
    out.paste(screen, (bezel, bezel), mask)
    return out


NAMES = ['01-home', '02-home-scrolled', '03-mixes', '04-charts', '05-library', '06-wrapped', '07-wrapped-minutes',
         '08-search', '09-now-playing', '10-lyrics', '11-queue', '12-dynamic-island-compact', '13-dynamic-island-expanded']
SHOTS = {n.split('-', 1)[1]: Image.open(SRC / f'demo-{n}.png').convert('RGB') for n in NAMES}
PH = {k: phone_img(v, 560) for k, v in SHOTS.items()}  # ~1240 px tall
PH_SMALL = {k: v.resize((v.width // 2, v.height // 2), Image.LANCZOS) for k, v in PH.items()}


def shadowed(layer, blur=30, alpha=150, dy=24):
    a = layer.getchannel('A').point(lambda v: alpha if v > 0 else 0)
    pad = blur * 3
    s = Image.new('RGBA', (layer.width + 2 * pad, layer.height + 2 * pad + dy), (0, 0, 0, 0))
    sh = Image.new('RGBA', layer.size, (0, 0, 0, 255))
    sh.putalpha(a)
    s.alpha_composite(sh, (pad, pad + dy))
    s = s.filter(ImageFilter.GaussianBlur(blur))
    s.alpha_composite(layer, (pad, pad))
    return s


@lru_cache(maxsize=64)
def shadowed_phone(key, small=False):
    return shadowed((PH_SMALL if small else PH)[key], 22 if small else 36)


def _coeffs(dst, src):
    m = []
    for (x, y), (u, v) in zip(dst, src):
        m.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        m.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    A = np.array(m, np.float64)
    B = np.array(src, np.float64).reshape(8)
    return np.linalg.solve(A, B).tolist()


def tilt(layer, yaw=0.0, pitch=0.0, focal=2.2):
    """Rotate a flat layer in 3D (degrees) and project it with perspective."""
    w, h = layer.size
    f = focal * max(w, h)
    cy_, sy_ = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    cp, sp = math.cos(math.radians(pitch)), math.sin(math.radians(pitch))
    pts = []
    for x, y in [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]:
        X, Z = x * cy_, x * sy_
        Y, Z = y * cp - Z * sp, y * sp + Z * cp
        s = f / (f + Z)
        pts.append((X * s, Y * s))
    minx, miny = min(p[0] for p in pts), min(p[1] for p in pts)
    maxx, maxy = max(p[0] for p in pts), max(p[1] for p in pts)
    dst = [(p[0] - minx, p[1] - miny) for p in pts]
    src = [(0, 0), (w, 0), (w, h), (0, h)]
    size = (int(maxx - minx) + 1, int(maxy - miny) + 1)
    return layer.transform(size, Image.PERSPECTIVE, _coeffs(dst, src), Image.BICUBIC)


def phone_at(canvas, key, cx, cy, scale=1.0, rot=0.0, yaw=0.0, pitch=0.0, alpha=1.0, small=False):
    lay = shadowed_phone(key, small)
    if yaw or pitch:
        lay = tilt(xform(lay, scale), yaw, pitch)
        lay = xform(lay, 1.0, rot)
    else:
        lay = xform(lay, scale, rot)
    paste(canvas, lay, cx, cy, alpha)


# ---------- reusable motifs ----------
random.seed(3)
SHARDS = [(random.uniform(0, 2 * math.pi), random.uniform(500, 1500), random.uniform(10, 46), random.uniform(-400, 400), random.choice([PINK, WHITE, VIOLET])) for _ in range(46)]
STARS = [(random.uniform(0, W), random.uniform(0, H), random.uniform(1, 3.2), random.uniform(0.2, 1)) for _ in range(160)]


def radial_eq(canvas, t, cx, cy, r0, length, color, n=64, width=10, alpha=1.0):
    b = bands_at(t)
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for i in range(n):
        v = b[(i if i < n // 2 else n - 1 - i) * len(b) // (n // 2)]
        a = i / n * 2 * math.pi - math.pi / 2
        l = 8 + length * v
        x0, y0 = cx + math.cos(a) * r0, cy + math.sin(a) * r0
        x1, y1 = cx + math.cos(a) * (r0 + l), cy + math.sin(a) * (r0 + l)
        d.line((x0, y0, x1, y1), fill=color + (int(255 * alpha),), width=width)
    canvas.alpha_composite(ov)


def bar_eq(canvas, t, y, height, color, n=48, alpha=1.0, mirrored=True):
    b = bands_at(t)
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    bw = W / n
    for i in range(n):
        v = b[i * len(b) // n]
        hh = 6 + height * v
        x = i * bw
        if mirrored:
            d.rounded_rectangle((x + 4, y - hh / 2, x + bw - 4, y + hh / 2), 6, fill=color + (int(255 * alpha),))
        else:
            d.rounded_rectangle((x + 4, y - hh, x + bw - 4, y), 6, fill=color + (int(255 * alpha),))
    canvas.alpha_composite(ov)


def stars(canvas, t, speed=20, alpha=1.0, color=WHITE):
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for x, y, r, a in STARS:
        yy = (y - t * speed * a) % H
        tw = 0.6 + 0.4 * math.sin(t * 3 + x)
        d.ellipse((x - r, yy - r, x + r, yy + r), fill=color + (int(200 * a * tw * alpha),))
    canvas.alpha_composite(ov)


def word(canvas, s, size, cx, cy, t0, t, color=WHITE, font=BLACK, tracking=0.0, punch=1.3, rot=0.0, alpha=1.0, glow_r=0):
    """A word that slams in at t0 with a scale punch."""
    if t < t0:
        return
    p = prog(t, t0, t0 + 0.16)
    sc = lerp(punch, 1.0, eo(p))
    lay = text(s, size, color, font, tracking)
    if glow_r:
        lay = glow(lay, glow_r, 0.9)
    paste(canvas, xform(lay, sc, rot), cx, cy, alpha * clamp(p * 3))


def wipe_text(canvas, s, size, cx, cy, t0, dur, t, color=WHITE, font=BLACK, tracking=0.08, alpha=1.0):
    """Letters rise in one after another."""
    if t < t0:
        return
    f = ImageFont.truetype(str(font), size)
    widths = [f.getlength(ch) + size * tracking for ch in s]
    total = sum(widths) - size * tracking
    x = cx - total / 2
    for i, ch in enumerate(s):
        p = eo(prog(t, t0 + i * dur / max(1, len(s)), t0 + i * dur / max(1, len(s)) + 0.25))
        if p > 0 and ch != ' ':
            lay = text(ch, size, color, font, baseline=True)
            paste(canvas, lay, x + widths[i] / 2, cy + (1 - p) * size * 0.6, alpha * p)
        x += widths[i]


# ---------- scenes ----------
def s_hook(c, t):
    # 0.0 – 2.0: impact, crimson burst, KOKILA slam.
    e = math.exp(-t * 2.2)
    bg = background(lerpc(INK, CRIMSON, e * 1.1), INK)
    c.alpha_composite(bg)
    for k in range(3):
        ring(c, W / 2, H / 2, 80 + (t - k * 0.12) * 1500, 40 * math.exp(-t * 2), PINK if k != 1 else WHITE, clamp(1 - (t - k * 0.12) * 0.9))
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for ang, sp, sz, spin, col in SHARDS:
        dist = sp * eo(t / 1.6) + 60
        x, y = W / 2 + math.cos(ang) * dist, H / 2 + math.sin(ang) * dist
        a = clamp(1.4 - t)
        s = sz * (1 - t / 2.5)
        rot = math.radians(spin * t)
        pts = [(x + math.cos(rot + q * math.pi / 2) * s, y + math.sin(rot + q * math.pi / 2) * s * 0.5) for q in range(4)]
        d.polygon(pts, fill=col + (int(255 * a),))
    c.alpha_composite(ov)
    sc = lerp(2.6, 1.0, eo(t / 0.22)) * (1 + 0.04 * t)
    title = glow(text('KOKILA', 300, WHITE, BLACK, 0.06), 24, 0.6)
    paste(c, xform(title, sc), W / 2, H / 2 - 40)
    wipe_text(c, 'YOUR MUSIC.  NO LIMITS.', 54, W / 2, H / 2 + 170, 0.45, 0.9, t, PINK, BOLD, 0.14)
    flash(c, clamp(1 - t / 0.14))


def s_limits(c, t):
    # 2.0 – 4.0: quiet. KOKILA splits, a line draws, dot grid drifts.
    c.alpha_composite(background((28, 8, 26), INK))
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    off = (t * 30) % 60
    for gx in range(-60, W + 60, 60):
        for gy in range(-60, H + 60, 60):
            dd = math.hypot(gx - W / 2, gy - H / 2)
            a = clamp(1 - dd / 900) * 0.5 * clamp(t * 2)
            d.ellipse((gx + off - 2, gy - 2, gx + off + 2, gy + 2), fill=(255, 64, 112, int(255 * a)))
    c.alpha_composite(ov)
    split = eio(prog(t, 0, 0.45))
    title = text('KOKILA', 300, WHITE, BLACK, 0.06)
    top = title.crop((0, 0, title.width, title.height // 2))
    bot = title.crop((0, title.height // 2, title.width, title.height))
    paste(c, top, W / 2, H / 2 - 40 - title.height / 4 - split * 700, 1 - split)
    paste(c, bot, W / 2, H / 2 - 40 + title.height / 4 + split * 700, 1 - split)
    lw = eio(prog(t, 0.15, 0.8)) * 1300
    ImageDraw.Draw(c).rectangle((W / 2 - lw / 2, H / 2 - 3, W / 2 + lw / 2, H / 2 + 3), fill=PINK + (255,))
    wipe_text(c, 'NO LIMITS', 150, W / 2, H / 2 - 120, 0.7, 0.8, t, WHITE, BLACK, 0.2)
    wipe_text(c, 'ALL THE MUSIC YOU LOVE', 44, W / 2, H / 2 + 80, 1.1, 0.7, t, (230, 200, 214), BOLD, 0.3)
    # build: the line flickers on the last beat
    flash(c, 0.6 * clamp(1 - abs(t - 1.98) / 0.06), PINK)


KINETIC = [('NO', 4.05), ('ADS.', 4.55), ('NO', 5.05), ('INTERRUPTIONS.', 5.55), ('JUST', 6.55), ('MUSIC.', 7.05), ('MUSIC.', 7.55)]


def s_kinetic(c, t):
    # 4.0 – 8.0: one word per beat, colours invert on every hit.
    i = max(0, beat_index(t) - beat_index(4.05))
    inv = i % 2 == 1
    bg_c, fg = (PINK, INK) if inv else (INK, PINK)
    if t >= 7.55:
        bg_c, fg = (WHITE, CRIMSON)
    c.alpha_composite(Image.new('RGBA', (W, H), bg_c + (255,)))
    # moving stripes
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    off = (t * 900) % 240
    for k in range(-2, 12):
        x = k * 240 + off
        d.polygon([(x, 0), (x + 60, 0), (x - 200, H), (x - 260, H)], fill=fg + (22,))
    c.alpha_composite(ov)
    cur = [w for w in KINETIC if w[1] <= t]
    if cur:
        s, t0 = cur[-1]
        size = 330 if len(s) < 8 else 190
        rot = (-4 if i % 2 else 3) * math.exp(-(t - t0) * 5)
        word(c, s, size, W / 2 + (t - t0) * (-60 if i % 2 else 60), H / 2, t0, t, fg, BLACK, 0.02, 1.45, rot)
        if s == 'INTERRUPTIONS.' or (s == 'MUSIC.' and t0 == 7.55):
            pass
    # beat counter dots
    for k in range(8):
        on = k <= i
        x = W / 2 - 7 * 22 + k * 44
        ImageDraw.Draw(c).ellipse((x - 7, H - 90 - 7, x + 7, H - 90 + 7), fill=(fg if on else lerpc(fg, bg_c, 0.75)) + (255,))


def s_shapes(c, t):
    # 8.0 – 12.0: shape play. Rings, radial EQ, then the circle becomes a phone.
    lt = t - 8.0
    c.alpha_composite(background(lerpc((60, 18, 120), (40, 10, 60), lt / 4), INK))
    h = hit(t)
    morph = eio(prog(t, 10.9, 11.7))
    cx, cy = W / 2, H / 2
    if morph < 1:
        for k in range(5):
            r = 120 + k * 70 + h * 18 * (5 - k)
            ring(c, cx, cy, r * (1 - morph * 0.6), 4 + (5 - k), [PINK, VIOLET, WHITE, BLUE, PINK][k], (0.85 - k * 0.14) * (1 - morph))
        radial_eq(c, t, cx, cy, 470 * (1 - morph * 0.5), 170, PINK, 72, 9, 1 - morph)
    # circle -> rounded phone outline
    r_w = lerp(220, 280, morph)
    r_h = lerp(220, 600, morph)
    rad = lerp(220, 84, morph)
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(ov).rounded_rectangle((cx - r_w, cy - r_h, cx + r_w, cy + r_h), rad, fill=(255, 64, 112, int(255 * (0.9 - morph * 0.9))), outline=(255, 255, 255, 255), width=6)
    c.alpha_composite(ov)
    ph = prog(t, 11.45, 11.95)
    if ph > 0:
        phone_at(c, 'home', cx, cy + 20, 0.98, alpha=eo(ph))
    if morph < 0.2:
        note = glow(text('♪', 230, WHITE, FONTS / 'seguisym.ttf' if (FONTS / 'seguisym.ttf').exists() else BOLD), 16, 0.8)
        paste(c, xform(note, 1 + h * 0.12), cx, cy, 1 - morph * 5)
    a = 1 - prog(t, 10.9, 11.3)
    word(c, 'EVERY SONG', 92, 420, 300, 8.15, t, WHITE, BLACK, 0.04, 1.4, 0, a)
    word(c, 'EVERY VIDEO', 92, W - 420, 300, 9.15, t, WHITE, BLACK, 0.04, 1.4, 0, a)
    word(c, 'ALL OF YOUTUBE MUSIC', 70, W / 2, H - 150, 10.15, t, PINK, BLACK, 0.08, 1.3, 0, a)


def s_camera(c, t):
    # 12.0 – 16.0: 3D camera move around the Home screen; the screen goes dark, music keeps playing.
    lt = t - 12.0
    c.alpha_composite(background(lerpc(VIOLET, BLUE, lt / 4), INK, 0.62, 0.5))
    stars(c, t, 30, 0.6)
    yaw = lerp(-38, 18, eio(lt / 4))
    pitch = lerp(12, -4, eio(lt / 4))
    x = lerp(W * 0.70, W * 0.66, eio(lt / 4))
    off = prog(t, 14.6, 15.1)
    key = 'home-scrolled' if t > 13.6 else 'home'
    lay = shadowed_phone(key)
    if off > 0:
        lay = lay.copy()
        dark = Image.new('RGBA', lay.size, (0, 0, 0, int(235 * off)))
        lay.alpha_composite(dark.crop((0, 0) + lay.size), (0, 0))
        lay.putalpha(shadowed_phone(key).getchannel('A'))
    lay = tilt(xform(lay, 0.82), yaw, pitch)
    paste(c, lay, x, H / 2)
    if off > 0:
        b = bands_at(t)
        d = ImageDraw.Draw(c)
        for k in range(12):
            hh = 10 + 120 * b[k * 2]
            bx = x - 6 * 22 + k * 22
            d.rounded_rectangle((bx, H / 2 - hh / 2, bx + 12, H / 2 + hh / 2), 6, fill=PINK + (int(255 * off),))
        paste(c, glow(text('STILL PLAYING', 40, WHITE, BOLD, 0.3), 12), x, H / 2 + 260, off)
    wipe_text(c, 'KEEPS', 150, 520, 330, 12.4, 0.4, t, WHITE, BLACK, 0.04)
    wipe_text(c, 'PLAYING', 150, 520, 490, 12.9, 0.5, t, PINK, BLACK, 0.04)
    wipe_text(c, 'IN THE BACKGROUND', 46, 520, 640, 13.6, 0.6, t, (220, 220, 255), BOLD, 0.25)
    wipe_text(c, 'EVEN WITH THE SCREEN OFF', 46, 520, 720, 14.6, 0.7, t, (220, 220, 255), BOLD, 0.25)


def s_trio(c, t):
    # 16.0 – 20.0: three phones land on beats, the camera trucks sideways.
    lt = t - 16.0
    c.alpha_composite(background(lerpc(BLUE, (16, 30, 120), lt / 4), INK))
    pan = lerp(140, -140, eio(lt / 4))
    keys = [('search', 'SEARCH', 16.05), ('mixes', 'MIXES', 16.55), ('charts', 'CHARTS', 17.05)]
    for i, (k, label, t0) in enumerate(keys):
        p = eback(prog(t, t0, t0 + 0.4))
        x = W / 2 + (i - 1) * 560 + pan
        y = lerp(H + 700, H / 2 + 40, p)
        sc = 0.72 + 0.03 * hit(t) * (beat_index(t) % 3 == i)
        phone_at(c, k, x, y, sc, rot=(i - 1) * -3, small=False)
        word(c, label, 64, x, 110, t0 + 0.2, t, WHITE, BLACK, 0.2, 1.3)
    # spotlight sweep on each beat after they land
    if t > 17.6:
        i = beat_index(t) % 3
        x = W / 2 + (i - 1) * 560 + pan
        ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(ov).rounded_rectangle((x - 230, 160, x + 230, H - 30), 60, outline=(255, 64, 112, int(255 * hit(t))), width=8)
        c.alpha_composite(ov)


def avatar(d, cx, cy, r, col, alpha=1.0):
    a = int(255 * clamp(alpha))
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=col + (a,), outline=WHITE + (a,), width=5)
    d.ellipse((cx - r * 0.32, cy - r * 0.55, cx + r * 0.32, cy - r * 0.0), fill=WHITE + (a,))
    d.pieslice((cx - r * 0.6, cy + r * 0.12, cx + r * 0.6, cy + r * 1.1), 180, 360, fill=WHITE + (a,))


def s_together(c, t):
    # 16.0 - 20.0: Listen Together. Friends join on beats; everyone pulses on the same beat.
    lt = t - 16.0
    c.alpha_composite(background(lerpc(BLUE, VIOLET, lt / 4), INK))
    stars(c, t, 20, 0.4)
    h = hit(t)
    cx, cy = W / 2, H / 2 + 30
    friends = [(-560, -170, PINK, 16.05), (560, -170, VIOLET, 16.55), (-430, 250, (255, 150, 40), 17.05), (430, 250, (40, 200, 160), 17.55)]
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for dx, dy, col, t0 in friends:
        p = eback(prog(t, t0, t0 + 0.35))
        if p <= 0:
            continue
        fx, fy = cx + dx * clamp(p, 0, 1.1), cy + dy * clamp(p, 0, 1.1)
        d.line((cx, cy, fx, fy), fill=(255, 255, 255, 90), width=4)
        # a pulse travels from the phone to each friend on every beat
        f = ((t - PHASE) / BEAT) % 1
        px, py = lerp(cx, fx, f), lerp(cy, fy, f)
        d.ellipse((px - 9, py - 9, px + 9, py + 9), fill=WHITE + (int(255 * (1 - f)),))
    c.alpha_composite(ov)
    phone_at(c, 'now-playing', cx, cy, 0.5 * (1 + 0.03 * h))
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for dx, dy, col, t0 in friends:
        p = eback(prog(t, t0, t0 + 0.35))
        if p <= 0:
            continue
        fx, fy = cx + dx * clamp(p, 0, 1.1), cy + dy * clamp(p, 0, 1.1)
        rr = 70 * clamp(p, 0, 1.2)
        d.ellipse((fx - rr - 20 * h - 6, fy - rr - 20 * h - 6, fx + rr + 20 * h + 6, fy + rr + 20 * h + 6), outline=col + (int(200 * h),), width=6)
        avatar(d, fx, fy, rr, col)
    c.alpha_composite(ov)
    word(c, 'LISTEN TOGETHER', 120, W / 2, 105, 16.3, t, WHITE, BLACK, 0.06, 1.4)
    word(c, 'ROOMS THAT PLAY IN SYNC WITH FRIENDS', 42, W / 2, H - 70, 17.3, t, (255, 210, 230), BOLD, 0.25, 1.2)


FEATS = ['DOWNLOADS', 'MUSIC VIDEOS', 'PICTURE IN PICTURE', 'SLEEP TIMER', 'SPONSORBLOCK', 'LAST.FM SCROBBLING',
         'VOLUME NORMALIZATION', 'RETURN YOUTUBE DISLIKE', 'PODCASTS', 'RADIO', 'COMMENTS', 'SUBTITLES', 'OVER-THE-AIR UPDATES', 'AND MORE']
FEAT_AT = [24.05 + 3.45 * (1 - (1 - k / (len(FEATS) - 1)) ** 1.9) for k in range(len(FEATS))]


def s_riser(c, t):
    # 24.0 - 28.0: tension builds; features roll past faster and faster into the drop.
    lt = t - 24.0
    k = lt / 4
    c.alpha_composite(background(lerpc((20, 4, 20), (90, 6, 40), k), INK))
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for ang, sp, sz, spin, col in SHARDS:
        dist = lerp(1300, 40, eio(k)) * (0.5 + sp / 3000)
        x, y = W / 2 + math.cos(ang + k * 2) * dist, H / 2 + math.sin(ang + k * 2) * dist
        d.ellipse((x - 4, y - 4, x + 4, y + 4), fill=col + (int(220 * k + 35),))
    c.alpha_composite(ov)
    for j in range(4):
        ring(c, W / 2, H / 2, lerp(900, 160, eio(k)) + j * 40, 3, PINK if j % 2 else WHITE, 0.25 + k * 0.5)
    i = max(0, max(j for j, a in enumerate(FEAT_AT) if a <= t) if t >= FEAT_AT[0] else 0)
    t0 = FEAT_AT[i]
    gap = (FEAT_AT[i + 1] - t0) if i + 1 < len(FEATS) else 0.5
    p = eo(prog(t, t0, t0 + min(0.12, gap * 0.5)))
    size = 120 if len(FEATS[i]) < 14 else 92
    col = PINK if FEATS[i] == 'AND MORE' else WHITE
    lay = glow(text(FEATS[i], size, col, BLACK, 0.05), 18, 0.6)
    paste(c, lay, W / 2, H / 2 + (1 - p) * 120, p)
    if i > 0 and p < 1:
        prev = text(FEATS[i - 1], 120 if len(FEATS[i - 1]) < 14 else 92, WHITE, BLACK, 0.05)
        paste(c, prev, W / 2, H / 2 - p * 120, 1 - p)
    paste(c, text(f'+{i + 1:02d}', 44, PINK, BOLD, 0.2), W / 2, H / 2 - 230)
    paste(c, text('MORE FEATURES', 30, (230, 200, 214), BOLD, 0.4), W / 2, H / 2 + 160, 0.8)
    if t > 27.0:
        rate = 0.125 if t > 27.5 else 0.25
        if ((t - 27.0) % rate) < rate / 2:
            flash(c, 0.2 + 0.35 * prog(t, 27, 28), PINK)


CHIPS = ['Listen Together', 'Downloads', 'Synced lyrics', 'Music videos', 'Picture in picture', 'Sleep timer', 'SponsorBlock',
         'Last.fm', 'Wrapped', 'Dynamic Island', 'Podcasts', 'No ads']


def chips(c, t, t0, alpha=1.0):
    for i, s in enumerate(CHIPS):
        ta = t0 + i * BEAT / 2
        p = eback(prog(t, ta, ta + 0.3))
        if p <= 0:
            continue
        ang = i / len(CHIPS) * 2 * math.pi + t * 0.35
        x, y = W / 2 + math.cos(ang) * 760, H / 2 + math.sin(ang) * 400
        lay = text(s, 34, WHITE, BOLD, 0.02)
        pill = Image.new('RGBA', (lay.width + 56, lay.height + 32), (0, 0, 0, 0))
        ImageDraw.Draw(pill).rounded_rectangle((0, 0, pill.width - 1, pill.height - 1), pill.height // 2, fill=(20, 10, 24, 215), outline=PINK + (255,), width=3)
        pill.alpha_composite(lay, (28, 16))
        paste(c, xform(pill, max(0.05, p)), x, y, alpha * clamp(p))


CUTS = [('charts', 'CHARTS', PINK), ('mixes', 'MIXES', VIOLET), ('library', 'LIBRARY', BLUE), ('search', 'SEARCH', PINK),
        ('queue', 'QUEUE', VIOLET), ('lyrics', 'LYRICS', BLUE), ('now-playing', 'PLAYER', PINK), ('wrapped', 'WRAPPED', VIOLET)]


def s_cuts(c, t):
    # 20.0 – 24.0: a hard cut on every beat, full-bleed crops with a zoom punch.
    i = clamp(beat_index(t) - beat_index(20.05), 0, 7)
    i = int(i)
    key, label, col = CUTS[i]
    f = ((t - PHASE) / BEAT) % 1
    shot = SHOTS[key]
    z = lerp(1.18, 1.0, eo(f * 2))
    crop_h = shot.width * H / W
    top = [0.25, 0.3, 0.15, 0.1, 0.35, 0.25, 0.2, 0.2][i] * (shot.height - crop_h)
    region = shot.crop((0, int(top), shot.width, int(top + crop_h))).resize((W, H), Image.BILINEAR)
    region = region.resize((int(W * z), int(H * z)), Image.BILINEAR)
    region = region.crop(((region.width - W) // 2, (region.height - H) // 2, (region.width - W) // 2 + W, (region.height - H) // 2 + H))
    c.alpha_composite(region.convert('RGBA'))
    c.alpha_composite(Image.new('RGBA', (W, H), col + (120,)))
    c.alpha_composite(Image.new('RGBA', (W, H), (0, 0, 0, 90)))
    word(c, label, 260, W / 2, H / 2, PHASE + (beat_index(t)) * BEAT, t, WHITE, BLACK, 0.06, 1.5, (-3 if i % 2 else 3))
    paste(c, text(f'{i + 1:02d}', 60, WHITE, BOLD, 0.2), 120, 90)
    paste(c, text('/ 08', 60, (255, 255, 255), REG, 0.2), 250, 90, 0.6)


def s_drop(c, t):
    # 28.0 – 30.0: the drop. Now Playing slams in, EQ bursts around it.
    lt = t - 28.0
    h = hit(t, 5)
    c.alpha_composite(background(lerpc(PINK, CRIMSON, lt / 2 + 0.2 - h * 0.3), INK))
    for k in range(3):
        ring(c, W / 2, H / 2, 300 + ((lt * 1.6 + k / 3) % 1) * 900, 6, WHITE, 0.5 * (1 - ((lt * 1.6 + k / 3) % 1)))
    radial_eq(c, t, W / 2, H / 2, 360, 260, WHITE, 90, 8, 0.7)
    sc = lerp(3.2, 0.78, eo(lt / 0.35)) * (1 + 0.025 * h)
    rot = lerp(-14, 0, eo(lt / 0.5))
    phone_at(c, 'now-playing', W / 2, H / 2, sc, rot)
    word(c, 'FEEL', 210, 330, H / 2, 28.05, t, WHITE, BLACK, 0.02, 1.6)
    word(c, 'EVERY', 150, W - 330, H / 2 - 90, 28.55, t, WHITE, BLACK, 0.02, 1.6)
    word(c, 'BEAT', 210, W - 330, H / 2 + 80, 29.05, t, INK, BLACK, 0.02, 1.6)
    flash(c, clamp(1 - lt / 0.18))


def s_lyrics(c, t):
    # 30.0 – 34.0: lyrics. Tilted phone left, kinetic lines right.
    lt = t - 30.0
    c.alpha_composite(background(lerpc(CRIMSON, (60, 10, 60), lt / 4), INK, 0.3, 0.5))
    stars(c, t, 40, 0.5)
    yaw = lerp(32, 18, eio(lt / 4))
    x = lerp(W * 0.12, W * 0.3, eo(lt / 0.5))
    phone_at(c, 'lyrics', x, H / 2, 0.8 * (1 + 0.015 * hit(t)), yaw=yaw, pitch=-4)
    lines = [('LYRICS THAT', 30.2), ('MOVE WITH', 30.9), ('EVERY LINE', 31.6)]
    for i, (s, t0) in enumerate(lines):
        cur = i == max(j for j, (_, a) in enumerate(lines) if a <= t) if t >= lines[0][1] else False
        col = WHITE if cur else (200, 160, 190)
        wipe_text(c, s, 120, W * 0.66, 340 + i * 160, t0, 0.35, t, col, BLACK, 0.02)
    word(c, 'SYNCED · ANY LANGUAGE', 42, W * 0.66, 860, 32.6, t, PINK, BOLD, 0.25, 1.2)


def s_island(c, t):
    # 34.0 – 38.0: camera pushes into the Dynamic Island.
    lt = t - 34.0
    c.alpha_composite(background(lerpc((60, 10, 60), (10, 10, 30), lt / 4), INK))
    z = lerp(0.62, 2.7, eio(prog(t, 34.6, 36.4)))
    ph = shadowed_phone('dynamic-island-expanded')
    lay = xform(ph, z)
    # keep the island (near the top of the phone) moving to frame center
    focus = lerp(0.5, 0.105, eio(prog(t, 34.6, 36.4)))
    cy = H / 2 + (0.5 - focus) * lay.height
    paste(c, lay, W / 2, cy)
    a = prog(t, 36.0, 36.4)
    if a > 0:
        ov = Image.new("RGBA", (W, H), (0, 0, 0, int(238 * a)))
        c.alpha_composite(ov)
        isl = SHOTS['dynamic-island-expanded'].crop((30, 40, 1149, 560)).convert('RGBA')
        isl = isl.resize((int(isl.width * 1.2), int(isl.height * 1.2)), Image.LANCZOS)
        m = Image.new('L', isl.size, 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, isl.width - 1, isl.height - 1), 120, fill=255)
        isl.putalpha(m)
        paste(c, xform(glow(isl, 30, 0.5), lerp(0.85, 0.95, eo(a)) * (1 + 0.02 * hit(t))), W / 2, H / 2 - 110, eo(a))
        word(c, 'DYNAMIC ISLAND', 120, W / 2, H - 170, 36.3, t, WHITE, BLACK, 0.12, 1.3)
        word(c, '& LOCK SCREEN CONTROLS', 44, W / 2, H - 80, 36.8, t, PINK, BOLD, 0.3, 1.2)
    else:
        word(c, 'CONTROL IT ALL', 110, W / 2, 140, 34.3, t, WHITE, BLACK, 0.06, 1.4, 0, 1 - prog(t, 35.6, 36))


def s_sync(c, t):
    # 38.0 – 44.0: library and queue, parallax pair, sync arrows.
    lt = t - 38.0
    c.alpha_composite(background(lerpc((10, 10, 30), (70, 20, 140), lt / 6), INK))
    h = hit(t)
    out = eio(prog(t, 43.0, 43.95))
    for i, (k, yaw) in enumerate([('library', 22), ('queue', -22)]):
        x = W / 2 + (-1 if i == 0 else 1) * lerp(340, 400, lt / 6) + (-1 if i == 0 else 1) * out * 1400
        y = H / 2 + 50 + math.sin(t * 1.5 + i * 2) * 14
        phone_at(c, k, x, y, 0.62 * (1 + 0.02 * h), yaw=yaw * (1 - 0.3 * lt / 6), pitch=0)
    # sync arrows spinning between them
    a = 1 - out
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    r = 90 + 8 * h
    ang = t * 160
    for k in range(2):
        d.arc((W / 2 - r, H / 2 - r, W / 2 + r, H / 2 + r), ang + k * 180, ang + k * 180 + 120, fill=PINK + (int(255 * a),), width=14)
        tip = math.radians(ang + k * 180 + 120)
        tx, ty = W / 2 + math.cos(tip) * r, H / 2 + math.sin(tip) * r
        d.ellipse((tx - 14, ty - 14, tx + 14, ty + 14), fill=PINK + (int(255 * a),))
    c.alpha_composite(ov)
    word(c, 'ALWAYS IN SYNC', 110, W / 2, 95, 38.4, t, WHITE, BLACK, 0.06, 1.3, 0, a)
    word(c, 'LIKED SONGS · PLAYLISTS · DOWNLOADS', 40, W / 2, H - 90, 39.6, t, (225, 210, 255), BOLD, 0.25, 1.2, 0, a)


def s_wrapped(c, t):
    # 44.0 – 52.0: breakdown. Your year in music.
    lt = t - 44.0
    c.alpha_composite(background(lerpc((40, 20, 140), (90, 30, 200), math.sin(lt / 8 * math.pi)), (6, 4, 20)))
    stars(c, t, 14, 0.9)
    n = int(lerp(2000, 2026, eo(prog(t, 44.2, 45.4))))
    big = glow(text(str(n), 330, WHITE, BLACK, 0.02), 30, 0.7)
    s = lerp(1.0, 1.12, lt / 8)
    paste(c, xform(big, s), W * 0.34, H / 2 - 40, 1 - prog(t, 50.8, 51.6) * 0.0)
    wipe_text(c, 'YOUR YEAR IN MUSIC', 64, W * 0.34, H / 2 + 170, 45.0, 0.6, t, (230, 220, 255), BOLD, 0.3)
    wipe_text(c, 'WRAPPED.', 120, W * 0.34, H / 2 + 300, 46.6, 0.5, t, PINK, BLACK, 0.06)
    p = eo(prog(t, 44.6, 45.6))
    key = 'wrapped' if t < 48.5 else 'wrapped-minutes'
    phone_at(c, key, lerp(W + 400, W * 0.74, p), H / 2 + math.sin(t) * 12, 0.78, rot=lerp(8, -4, lt / 8), yaw=-12)
    # the riser into the final lift
    flash(c, prog(t, 51.4, 52.0) * 0.8, WHITE)


WALL = ['home', 'now-playing', 'lyrics', 'dynamic-island-expanded', 'search', 'library', 'queue', 'mixes', 'charts', 'wrapped', 'wrapped-minutes', 'home-scrolled']


def s_wall(c, t):
    # 52.0 – 56.0: final lift. A wall of every screen; the camera pulls out fast.
    lt = t - 52.0
    cols = [PINK, VIOLET, BLUE, CRIMSON]
    col = cols[beat_index(t) % 4]
    c.alpha_composite(background(col, INK))
    z = lerp(2.4, 0.62, eio(lt / 3.6))
    wall = Image.new('RGBA', (4 * 330, 3 * 660), (0, 0, 0, 0))
    for i, k in enumerate(WALL):
        p = PH_SMALL[k]
        wall.alpha_composite(p, (i % 4 * 330 + (330 - p.width) // 2, i // 4 * 660 + (660 - p.height) // 2))
    lay = xform(wall, z * (1 + 0.03 * hit(t)), -12 + lt * 3)
    paste(c, lay, W / 2, H / 2)
    flash(c, 0.35 * hit(t, 10))
    chips(c, t, 52.3, 1 - prog(t, 55.6, 56))
    word(c, 'ALL IN ONE APP', 150, W / 2, H / 2, 54.05, t, WHITE, BLACK, 0.06, 1.5, 0, 1 - prog(t, 55.6, 56))
    flash(c, prog(t, 55.75, 56.0))


def s_end(c, t):
    # 56.0 – 60.0: the clean final frame.
    lt = t - 56.0
    c.alpha_composite(background((46, 8, 26), INK, 0.5, 0.42))
    icon = Image.open(APP / 'assets/images/icon.png').convert('RGBA').crop((14, 14, 1010, 1010)).resize((300, 300), Image.LANCZOS)
    m = Image.new('L', (300, 300), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, 299, 299), 70, fill=255)
    icon.putalpha(m)
    sc = eback(prog(t, 56.05, 56.6), 2.2)
    paste(c, xform(glow(icon, 26, 0.6), max(0.01, sc)), W / 2, 330)
    wipe_text(c, 'KokilaMusic', 132, W / 2, 610, 56.35, 0.55, t, WHITE, BLACK, 0.0)
    p = eo(prog(t, 57.2, 57.7))
    paste(c, text('Free on Android & iPhone', 52, PINK, BOLD, 0.04), W / 2, 760 + (1 - p) * 20, p)
    p2 = eo(prog(t, 57.8, 58.3))
    paste(c, text('github.com/reachsaichandan-wq/KokilaMusic', 34, (200, 190, 200), REG, 0.04), W / 2, 850 + (1 - p2) * 16, p2)
    lw = eio(prog(t, 56.9, 57.6)) * 420
    ImageDraw.Draw(c).rounded_rectangle((W / 2 - lw / 2, 690, W / 2 + lw / 2, 696), 3, fill=PINK + (255,))
    flash(c, clamp(1 - lt / 0.25))


SCENES = [(0, 2, s_hook), (2, 4, s_limits), (4, 8, s_kinetic), (8, 12, s_shapes), (12, 16, s_camera), (16, 20, s_together),
          (20, 24, s_cuts), (24, 28, s_riser), (28, 30, s_drop), (30, 34, s_lyrics), (34, 38, s_island), (38, 44, s_sync),
          (44, 52, s_wrapped), (52, 56, s_wall), (56, 60.1, s_end)]

# Chromatic hits: strong on section changes, light on beats in the busy parts.
SECTION_HITS = [0.05, 4.05, 8.05, 12.05, 16.05, 20.05, 28.05, 34.05, 38.05, 44.05, 52.05, 56.05]


def frame(t):
    c = Image.new('RGBA', (W, H), INK + (255,))
    for a, b, fn in SCENES:
        if a <= t < b:
            fn(c, t)
            break
    c.alpha_composite(VIGNETTE)
    g = GRAIN[int(t * FPS) % 4]
    rgb = c.convert('RGB')
    rgb = Image.blend(rgb, Image.merge('RGB', (g, g, g)), 0.035)
    ab = max([28 * math.exp(-(t - s) * 9) for s in SECTION_HITS if t >= s] + [0])
    busy = (4 <= t < 8) or (20 <= t < 24) or (28 <= t < 34) or (52 <= t < 56)
    if busy:
        ab = max(ab, 10 * hit(t, 9))
    return chroma(rgb, ab)


def render_video(path_noaudio, start=0.0, end=DUR, step=1):
    cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS // step), '-i', '-',
           '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', str(path_noaudio)]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    n0, n1 = int(start * FPS), int(end * FPS)
    for n in range(n0, n1, step):
        p.stdin.write(frame(n / FPS).tobytes())
        if n % 150 == 0:
            print(f'{n / FPS:5.1f}s', flush=True)
    p.stdin.close()
    p.wait()


def mix_audio(video, out):
    vo = [WORK / 'vo' / f'l{i}.mp3' for i in range(len(VO_AT))]
    inputs = ['-i', str(video), '-i', str(WORK / 'music.mp3')]
    for v in vo:
        inputs += ['-i', str(v)]
    parts = []
    labels = []
    for i, at in enumerate(VO_AT):
        ms = int(at * 1000)
        parts.append(f'[{i + 2}:a]aresample=48000,adelay={ms}|{ms},apad[v{i}]')
        labels.append(f'[v{i}]')
    parts.append(f'{"".join(labels)}amix=inputs={len(vo)}:normalize=0,atrim=0:{DUR},volume=1.6,asplit=2[vo][sc]')
    parts.append(f'[1:a]aresample=48000,apad,atrim=0:{DUR},volume=0.9,afade=t=out:st={DUR - 1.2}:d=1.2[mu]')
    parts.append('[mu][sc]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350:makeup=1[duck]')
    parts.append('[duck][vo]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.0:LRA=9[a]')
    cmd = ['ffmpeg', '-v', 'error', '-y', *inputs, '-filter_complex', ';'.join(parts), '-map', '0:v', '-map', '[a]',
           '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', '-t', str(DUR), str(out)]
    subprocess.run(cmd, check=True)


if __name__ == '__main__':
    if len(sys.argv) > 4 and sys.argv[4] == 'stills':
        outdir = OUT.parent
        for ts in [float(x) for x in sys.argv[5].split(',')]:
            frame(ts).save(outdir / f'still-{ts:05.2f}.jpg', quality=85)
        sys.exit(0)
    silent = OUT.with_name(OUT.stem + '-video.mp4')
    render_video(silent)
    mix_audio(silent, OUT)
    print('done', OUT)
