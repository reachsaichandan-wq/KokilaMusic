"""Clean 60-second KokilaMusic teaser for social posts, in 16:9 or 9:16, cut to the music's beat grid.

python scripts/teaser/clean.py <demo screenshots dir> <work dir (music.mp3, vo/)> <out.mp4> <landscape|portrait> [stills t1,t2,...]

Same music and voiceover as render.py; a calmer look: no grain, no glitches, no strobes. Type
slides up into place, phones glide with soft shadows, and soft colour glows shift per section.
"""
import math
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

SRC, WORK, OUT, MODE = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4]
PORTRAIT = MODE == 'portrait'
W, H = (1080, 1920) if PORTRAIT else (1920, 1080)
FPS, DUR = 30, 60.0
BEAT, PHASE = 0.49923, 0.05
FONTS = Path('C:/Windows/Fonts')
BOLD, SEMI, REG, LIGHT = FONTS / 'segoeuib.ttf', FONTS / 'seguisb.ttf', FONTS / 'segoeui.ttf', FONTS / 'segoeuil.ttf'
APP = Path(__file__).resolve().parents[2]

BASE = (10, 10, 15)
WHITE = (255, 255, 255)
MUTED = (160, 160, 172)
PINK = (255, 64, 112)
VIOLET = (124, 77, 255)
BLUE = (46, 110, 255)
TEAL = (20, 184, 166)
AMBER = (255, 160, 64)

VO_AT = [0.35, 4.1, 7.7, 12.7, 30.2, 34.3, 38.4, 45.0, 55.8, 16.25]

# ---------- layout ----------
S = W / 1920 if not PORTRAIT else 1.0  # type scale
HEAD = 96 if PORTRAIT else 104
SUB = 40 if PORTRAIT else 40
LABEL = 26 if PORTRAIT else 24
TEXT_X = W / 2 if PORTRAIT else W * 0.08  # left edge (landscape) or centre (portrait)
TEXT_Y = H * 0.12 if PORTRAIT else H * 0.36
ALIGN = 'center' if PORTRAIT else 'left'
PHONE_X = W / 2 if PORTRAIT else W * 0.70
PHONE_Y = H * 0.62 if PORTRAIT else H * 0.53
PHONE_S = 0.86 if PORTRAIT else 0.70


# ---------- timing ----------
def clamp(x, a=0.0, b=1.0):
    return a if x < a else b if x > b else x


def prog(t, a, b):
    return clamp((t - a) / (b - a))


def eo(x):  # ease out expo-ish
    x = clamp(x)
    return 1 - pow(2, -10 * x) if x < 1 else 1.0


def eio(x):
    x = clamp(x)
    return 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2


def lerp(a, b, x):
    return a + (b - a) * x


def lerpc(c1, c2, x):
    return tuple(round(lerp(c1[i], c2[i], clamp(x))) for i in range(3))


def beat_index(t):
    return math.floor((t - PHASE) / BEAT)


def hit(t, k=6.0):
    return math.exp(-(((t - PHASE) / BEAT) % 1) * k)


# ---------- music bands (for the subtle EQ) ----------
def load_bands():
    raw = WORK / 'music.raw'
    x = np.fromfile(raw, np.float32)
    sr, win, nb = 22050, 2048, 24
    edges = np.geomspace(50, 8000, nb + 1)
    freqs = np.fft.rfftfreq(win, 1 / sr)
    idx = [(np.searchsorted(freqs, edges[i]), max(np.searchsorted(freqs, edges[i + 1]), np.searchsorted(freqs, edges[i]) + 1)) for i in range(nb)]
    frames = int(DUR * FPS)
    out = np.zeros((frames, nb), np.float32)
    hann = np.hanning(win)
    for f in range(frames):
        c = int(f / FPS * sr)
        seg = x[max(0, c - win // 2): c + win // 2]
        if len(seg) < win:
            seg = np.pad(seg, (0, win - len(seg)))
        sp = np.abs(np.fft.rfft(seg * hann))
        out[f] = [np.log1p(sp[a:b].mean() * 4) for a, b in idx]
    out /= np.percentile(out, 98, axis=0) + 1e-6
    for f in range(1, frames):
        out[f] = np.maximum(out[f], out[f - 1] * 0.82)
    return np.clip(out, 0, 1.1)


BANDS = load_bands()


def bands_at(t):
    return BANDS[min(len(BANDS) - 1, max(0, int(t * FPS)))]


# ---------- background: base colour with two soft glows ----------
YY, XX = np.mgrid[0:H, 0:W].astype(np.float32)
DIAG = math.hypot(W, H)


@lru_cache(maxsize=32)
def glow_mask(cx, cy, r):
    d = np.sqrt((XX - cx * W) ** 2 + (YY - cy * H) ** 2) / (r * DIAG)
    return np.exp(-d ** 2 * 2.2)[..., None].astype(np.float32)


# Section colours: (start time, glow A, glow B)
PALETTE = [(0, PINK, VIOLET), (4, PINK, AMBER), (8, VIOLET, PINK), (12, BLUE, VIOLET), (16, VIOLET, TEAL), (20, BLUE, PINK),
           (24, PINK, VIOLET), (28, PINK, AMBER), (30, VIOLET, PINK), (34, BLUE, TEAL), (38, TEAL, BLUE), (44, VIOLET, BLUE),
           (52, PINK, VIOLET), (56, PINK, VIOLET)]


def palette(t):
    cur = PALETTE[0]
    prev = PALETTE[0]
    for p in PALETTE:
        if p[0] <= t:
            prev, cur = cur, p
    k = eio(prog(t, cur[0], cur[0] + 0.8))
    return lerpc(prev[1], cur[1], k), lerpc(prev[2], cur[2], k)


def background(t, strength=0.30):
    a, b = palette(t)
    drift = math.sin(t * 0.35) * 0.06
    img = np.array(BASE, np.float32)[None, None, :] * np.ones((H, W, 1), np.float32)
    img += glow_mask(round(0.78 + drift, 2), 0.18, 0.55) * np.array(a, np.float32) * strength
    img += glow_mask(round(0.18 - drift, 2), 0.88, 0.60) * np.array(b, np.float32) * strength * 0.8
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), 'RGB').convert('RGBA')


# ---------- drawing primitives ----------
def paste(canvas, layer, cx, cy, alpha=1.0):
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
        layer = layer.resize((max(1, int(layer.width * scale)), max(1, int(layer.height * scale))), Image.BICUBIC)
    if abs(rot) > 0.05:
        layer = layer.rotate(rot, expand=True, resample=Image.BICUBIC)
    return layer


@lru_cache(maxsize=512)
def text(s, size, color=WHITE, font=BOLD, tracking=0.0):
    f = ImageFont.truetype(str(font), size)
    widths = [f.getlength(ch) for ch in s]
    track = size * tracking
    w = int(sum(widths) + track * max(0, len(s) - 1)) + 20
    asc, desc = f.getmetrics()
    h = asc + desc
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    x = 10
    for ch, cw in zip(s, widths):
        d.text((x, 0), ch, font=f, fill=color + (255,))
        x += cw + track
    box = img.getbbox() or (0, 0, 1, 1)
    return img.crop((box[0], 0, box[2], h))


def rich(parts, size, font=BOLD, tracking=-0.01):
    """A line made of (text, colour) parts, e.g. a white word followed by a pink full stop."""
    layers = [text(s, size, c, font, tracking) for s, c in parts]
    w = sum(l.width for l in layers) + int(size * 0.02) * (len(layers) - 1)
    h = max(l.height for l in layers)
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    x = 0
    for l in layers:
        out.alpha_composite(l, (x, 0))
        x += l.width + int(size * 0.02)
    return out


def reveal(canvas, layer, x, y, t0, t, t1=None, align=ALIGN, dur=0.55, dim=1.0):
    """The line slides up from behind its own baseline (a mask), and slides away at t1."""
    if t < t0:
        return
    p = eo(prog(t, t0, t0 + dur))
    out = eo(prog(t, t1, t1 + 0.4)) if t1 is not None else 0.0
    h = layer.height
    dy = (1 - p) * h * 0.9 - out * h * 0.5
    vis = layer.crop((0, 0, layer.width, max(1, int(h - max(0, dy)))))
    left = x if align == 'left' else x - layer.width / 2
    a = clamp(p * 1.4) * (1 - out) * dim
    if a <= 0:
        return
    if a < 0.999:
        vis = vis.copy()
        vis.putalpha(vis.getchannel('A').point(lambda v: int(v * a)))
    top = y + max(0, dy)
    paste(canvas, vis, left + vis.width / 2, top + vis.height / 2)


def below(top, size, font=BOLD, sub=None, sub_font=SEMI):
    """Top y for a subline under a text layer placed at `top`: equal visual gap everywhere."""
    sub = sub or SUB
    asc = ImageFont.truetype(str(font), size).getmetrics()[0]
    f = ImageFont.truetype(str(sub_font), sub)
    cap_top = f.getmetrics()[0] - (f.getbbox('H')[3] - f.getbbox('H')[1])
    return top + asc + size * 0.30 - cap_top



def headline(canvas, lines, t, t1=None, x=None, y=None, size=None, gap=1.08, stagger=0.12):
    """Stacked headline lines. Each line is a list of (text, colour) parts, plus its start time."""
    size = size or HEAD
    x = TEXT_X if x is None else x
    y = TEXT_Y if y is None else y
    for i, (parts, t0) in enumerate(lines):
        reveal(canvas, rich(parts, size), x, y + i * size * gap, t0, t, t1)
    return below(y + (len(lines) - 1) * size * gap, size)


def subline(canvas, s, t0, t, t1=None, x=None, y=None, color=MUTED, size=None, font=SEMI):
    size = size or SUB
    reveal(canvas, text(s, size, color, font, 0.0), TEXT_X if x is None else x, y, t0, t, t1, dur=0.6)


def label(canvas, s, x, y, t0, t, color=PINK, align='center', t1=None):
    reveal(canvas, text(s.upper(), LABEL, color, BOLD, 0.22), x, y, t0, t, t1, align=align, dur=0.5)


def pill(s, size=None, fg=WHITE, bg=(255, 255, 255, 22), border=(255, 255, 255, 40)):
    size = size or (40 if PORTRAIT else 38)
    lay = text(s, size, fg, SEMI, 0.0)
    pw, ph = lay.width + size * 1.6, lay.height + size * 0.9
    out = Image.new('RGBA', (int(pw), int(ph)), (0, 0, 0, 0))
    ImageDraw.Draw(out).rounded_rectangle((0, 0, pw - 1, ph - 1), ph / 2, fill=bg, outline=border, width=2)
    out.alpha_composite(lay, (int(size * 0.8), int(size * 0.45)))
    return out


# ---------- phones ----------
def phone_img(shot, width):
    bezel = round(width * 0.03)
    sw = width - 2 * bezel
    sh = round(shot.height * sw / shot.width)
    screen = shot.convert('RGB').resize((sw, sh), Image.LANCZOS)
    r = round(width * 0.15)
    out = Image.new('RGBA', (width, sh + 2 * bezel), (0, 0, 0, 0))
    d = ImageDraw.Draw(out)
    d.rounded_rectangle((0, 0, width - 1, sh + 2 * bezel - 1), r, fill=(22, 22, 26, 255))
    d.rounded_rectangle((2, 2, width - 3, sh + 2 * bezel - 3), r - 2, outline=(70, 70, 78, 255), width=2)
    mask = Image.new('L', (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, sw - 1, sh - 1), r - bezel, fill=255)
    out.paste(screen, (bezel, bezel), mask)
    return out


NAMES = ['01-home', '02-home-scrolled', '03-mixes', '04-charts', '05-library', '06-wrapped', '07-wrapped-minutes',
         '08-search', '09-now-playing', '10-lyrics', '11-queue', '12-dynamic-island-compact', '13-dynamic-island-expanded']
SHOTS = {n.split('-', 1)[1]: Image.open(SRC / f'demo-{n}.png').convert('RGB') for n in NAMES}
PH = {k: phone_img(v, 600) for k, v in SHOTS.items()}


@lru_cache(maxsize=64)
def shadowed(key):
    lay = PH[key]
    blur, pad, dy = 40, 120, 40
    a = lay.getchannel('A').point(lambda v: 150 if v else 0)
    out = Image.new('RGBA', (lay.width + 2 * pad, lay.height + 2 * pad), (0, 0, 0, 0))
    sh = Image.new('RGBA', lay.size, (0, 0, 0, 255))
    sh.putalpha(a)
    out.alpha_composite(sh, (pad, pad + dy))
    out = out.filter(ImageFilter.GaussianBlur(blur))
    out.alpha_composite(lay, (pad, pad))
    return out


def _coeffs(dst, src):
    m = []
    for (x, y), (u, v) in zip(dst, src):
        m.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        m.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    return np.linalg.solve(np.array(m, np.float64), np.array(src, np.float64).reshape(8)).tolist()


def tilt(layer, yaw=0.0, pitch=0.0, focal=2.6):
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
    size = (int(max(p[0] for p in pts) - minx) + 1, int(max(p[1] for p in pts) - miny) + 1)
    dst = [(p[0] - minx, p[1] - miny) for p in pts]
    return layer.transform(size, Image.PERSPECTIVE, _coeffs(dst, [(0, 0), (w, 0), (w, h), (0, h)]), Image.BICUBIC)


def phone(canvas, key, cx, cy, scale=PHONE_S, rot=0.0, yaw=0.0, pitch=0.0, alpha=1.0, dim=0.0):
    lay = shadowed(key)
    if dim > 0:
        lay = lay.copy()
        cover = Image.new('RGBA', lay.size, (0, 0, 0, int(230 * dim)))
        cover.putalpha(Image.eval(lay.getchannel('A'), lambda v: int(min(v, 255) * dim * 0.92) if v > 200 else 0))
        lay.alpha_composite(cover)
    lay = xform(lay, scale)
    if yaw or pitch:
        lay = tilt(lay, yaw, pitch)
    if rot:
        lay = xform(lay, 1.0, rot)
    paste(canvas, lay, cx, cy, alpha)


def glide_in(t, t0, dur=0.8):
    """0 → 1 with a long soft settle."""
    return eo(prog(t, t0, t0 + dur))


# ---------- scenes ----------
def s_hook(c, t):
    # 0 – 4: a line draws on the first hit, the wordmark rises from it, then "No limits."
    cx, cy = W / 2, H / 2
    lw = eo(prog(t, 0.05, 0.6)) * (W * (0.5 if PORTRAIT else 0.36))
    fade = 1 - eo(prog(t, 1.9, 2.3))
    if lw > 2 and fade > 0:
        ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(ov).rounded_rectangle((cx - lw / 2, cy + 8, cx + lw / 2, cy + 12), 2, fill=PINK + (int(255 * fade),))
        c.alpha_composite(ov)
    word = rich([('Kokila', WHITE), ('Music', PINK)], 150 if PORTRAIT else 170, BOLD, -0.02)
    if t < 2.3:
        reveal(c, word, cx, cy - word.height + 6, 0.15, t, 1.9, 'center', 0.7)
        reveal(c, text('Your music. No limits.', SUB, MUTED, SEMI), cx, cy + 40, 0.55, t, 1.9, 'center', 0.6)
    if t >= 2.0:
        lines = [([('No limits', WHITE), ('.', PINK)], 2.05)]
        _sy = headline(c, lines, t, 3.75, x=cx, y=cy - HEAD * 0.7, size=int(HEAD * 1.5))
        subline(c, 'All the music you love, in one app', 2.45, t, 3.75, x=cx, y=_sy)


def s_kinetic(c, t):
    # 4 – 8: three lines land on the beat; earlier lines step back.
    lines = [('No ads', 4.05), ('No interruptions', 5.05), ('Just music', 6.55)]
    size = int(HEAD * (1.0 if PORTRAIT else 1.2))
    x = W / 2 if PORTRAIT else W * 0.08
    y0 = H * 0.36 if PORTRAIT else H * 0.26
    for i, (s, t0) in enumerate(lines):
        later = [a for _, a in lines[i + 1:] if a <= t]
        dim = 0.32 if later else 1.0
        reveal(c, rich([(s, WHITE), ('.', PINK)], size), x, y0 + i * size * 1.25, t0, t, 7.65, dur=0.5, dim=dim)
    if not PORTRAIT:
        bars(c, t, W * 0.80, H * 0.5, W * 0.2, 0.55 * (1 - prog(t, 7.6, 7.95)))


def bars(c, t, cx, cy, width, alpha):
    if alpha <= 0:
        return
    b = bands_at(t)
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    n = len(b)
    bw = width / n
    for i in range(n):
        h = 12 + 300 * b[i] * (0.6 + 0.4 * math.sin(i))
        x = cx - width / 2 + i * bw
        d.rounded_rectangle((x + bw * 0.25, cy - h / 2, x + bw * 0.75, cy + h / 2), bw * 0.25, fill=PINK + (int(200 * alpha),))
    c.alpha_composite(ov)


def s_shapes(c, t):
    # 8 – 12: a circle pulses with the beat, then becomes the phone.
    cx, cy = PHONE_X, PHONE_Y
    grow = eo(prog(t, 8.05, 8.6))
    morph = eio(prog(t, 10.6, 11.4))
    h = hit(t)
    r = (140 + 14 * h) * grow * (S if not PORTRAIT else 1.1)
    pw, ph = 600 * PHONE_S / 2 * 0.94, 1300 * PHONE_S / 2 * 0.94
    rw, rh = lerp(r, pw, morph), lerp(r, ph, morph)
    rad = lerp(r, 70 * PHONE_S, morph)
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for k in range(3):
        rr = r * (1.5 + k * 0.5) + h * 12
        a = int(70 * (1 - morph) * (1 - k * 0.3) * grow)
        d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), outline=(255, 255, 255, a), width=2)
    d.rounded_rectangle((cx - rw, cy - rh, cx + rw, cy + rh), rad, fill=PINK + (int(255 * (1 - morph * 0.85)),))
    c.alpha_composite(ov)
    ph_in = prog(t, 11.1, 11.7)
    if ph_in > 0:
        phone(c, 'home', cx, cy, PHONE_S, alpha=eo(ph_in))
    if PORTRAIT:
        _sy = headline(c, [([('Every song', WHITE), ('.', PINK)], 8.1), ([('Every video', WHITE), ('.', PINK)], 8.9)], t, 11.75)
        subline(c, 'All of YouTube Music', 10.0, t, 11.75, y=_sy)
    else:
        _sy = headline(c, [([('Every song', WHITE), ('.', PINK)], 8.1), ([('Every video', WHITE), ('.', PINK)], 8.9)], t, 11.75)
        subline(c, 'All of YouTube Music, with no ads', 10.0, t, 11.75, y=_sy)


def s_background(c, t):
    # 12 – 16: the camera swings around the phone; the screen goes dark and the music keeps going.
    k = eio(prog(t, 12.0, 16.0))
    off = eio(prog(t, 14.4, 15.0))
    key = 'home-scrolled' if t > 13.4 else 'home'
    phone(c, key, PHONE_X + lerp(60, -20, k), PHONE_Y, PHONE_S, yaw=lerp(-28, 14, k), pitch=lerp(8, -3, k), dim=off)
    if off > 0:
        b = bands_at(t)
        ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(ov)
        for i in range(9):
            h = (14 + 110 * b[i * 2]) * off
            x = PHONE_X - 4 * 26 + i * 26
            d.rounded_rectangle((x - 6, PHONE_Y - h / 2, x + 6, PHONE_Y + h / 2), 6, fill=PINK + (int(255 * off),))
        c.alpha_composite(ov)
        label(c, 'Still playing', PHONE_X, PHONE_Y + 120, 14.7, t)
    _sy = headline(c, [([('Keeps playing', WHITE), ('.', PINK)], 12.7)], t, 15.75)
    subline(c, 'In the background, even with the screen off', 13.5, t, 15.75, y=_sy)


def avatar(d, cx, cy, r, col, a=255):
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=col + (a,))
    d.ellipse((cx - r * 0.3, cy - r * 0.52, cx + r * 0.3, cy + r * 0.06), fill=(255, 255, 255, a))
    d.pieslice((cx - r * 0.58, cy + r * 0.14, cx + r * 0.58, cy + r * 1.1), 180, 360, fill=(255, 255, 255, a))


def s_together(c, t):
    # 16 – 20: friends join on the beat; everyone pulses together.
    cx, cy = PHONE_X, PHONE_Y
    sc = PHONE_S * 0.78
    spread = (W * 0.36, H * 0.17) if PORTRAIT else (W * 0.17, H * 0.3)
    friends = [(-1, -0.7, PINK, 16.55), (1, -0.7, VIOLET, 17.05), (-1, 0.75, AMBER, 17.55), (1, 0.75, TEAL, 18.05)]
    h = hit(t)
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    pts = []
    for fx, fy, col, t0 in friends:
        p = eo(prog(t, t0, t0 + 0.6))
        if p <= 0:
            continue
        x, y = cx + fx * spread[0] * p, cy + fy * spread[1] * p
        pts.append((x, y, col, p))
        d.line((cx, cy, x, y), fill=(255, 255, 255, int(50 * p)), width=2)
        f = ((t - PHASE) / BEAT) % 1
        d.ellipse((lerp(cx, x, f) - 5, lerp(cy, y, f) - 5, lerp(cx, x, f) + 5, lerp(cy, y, f) + 5), fill=(255, 255, 255, int(200 * (1 - f) * p)))
    c.alpha_composite(ov)
    phone(c, 'now-playing', cx, cy, sc * (1 + 0.01 * h), alpha=glide_in(t, 16.0, 0.6))
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for x, y, col, p in pts:
        r = 52 * p
        rr = r + 10 + 14 * h
        d.ellipse((x - rr, y - rr, x + rr, y + rr), outline=col + (int(150 * h),), width=3)
        avatar(d, x, y, r, col)
    c.alpha_composite(ov)
    if PORTRAIT:
        _sy = headline(c, [([('Listen together', WHITE), ('.', PINK)], 16.25)], t, 19.75, size=int(HEAD * 0.92))
        subline(c, 'Rooms that play in sync with friends', 16.9, t, 19.75, y=_sy)
    else:
        _sy = headline(c, [([('Listen', WHITE)], 16.25), ([('together', WHITE), ('.', PINK)], 16.45)], t, 19.75, x=W * 0.06)
        subline(c, 'Rooms that play in sync with friends', 16.9, t, 19.75, x=W * 0.06, y=_sy)


def s_grid(c, t):
    # 20 – 24: four screens slide up on consecutive beats.
    keys = [('search', 'Search'), ('mixes', 'Mixes'), ('charts', 'Charts'), ('library', 'Library')]
    out = eo(prog(t, 23.6, 24.0))
    if PORTRAIT:
        sc = 0.52
        pos = [(W * 0.28, H * 0.42), (W * 0.72, H * 0.42), (W * 0.28, H * 0.79), (W * 0.72, H * 0.79)]
    else:
        sc = 0.5
        pos = [(W * (0.17 + i * 0.22), H * 0.56) for i in range(4)]
    for i, ((k, name), (x, y)) in enumerate(zip(keys, pos)):
        t0 = 20.05 + i * BEAT
        p = eo(prog(t, t0, t0 + 0.7))
        if p <= 0:
            continue
        phone(c, k, x, y + (1 - p) * 160 - out * 60, sc, alpha=p * (1 - out))
        label(c, name, x, y - 760 * sc / 2 * 1.75 / 1.0 if not PORTRAIT else y - H * 0.19, t0 + 0.15, t, WHITE, t1=23.6)
    if PORTRAIT:
        headline(c, [([('Made for you', WHITE), ('.', PINK)], 20.05)], t, 23.6, y=H * 0.08, size=int(HEAD * 0.9))
    else:
        headline(c, [([('Made for you', WHITE), ('.', PINK)], 20.05)], t, 23.6, x=W / 2, y=H * 0.06, size=int(HEAD * 0.85))


FEATURES = ['Downloads', 'Music videos', 'Picture in picture', 'Sleep timer', 'SponsorBlock', 'Last.fm', 'Normalization',
            'Return YouTube Dislike', 'Podcasts', 'Radio', 'Comments', 'Subtitles', 'Over-the-air updates', 'And more']
FEAT_AT = [24.1 + 3.3 * (1 - (1 - k / (len(FEATURES) - 1)) ** 1.7) for k in range(len(FEATURES))]


def s_features(c, t):
    # 24 – 28: the riser. Feature pills pop into a grid faster and faster.
    cols = 2 if PORTRAIT else 4
    cw = W * (0.46 if PORTRAIT else 0.23)
    rh = H * (0.062 if PORTRAIT else 0.115)
    rows = math.ceil(len(FEATURES) / cols)
    x0 = W / 2 - cw * (cols - 1) / 2
    y0 = H * (0.30 if PORTRAIT else 0.34)
    out = eo(prog(t, 27.7, 28.0))
    for i, (s, t0) in enumerate(zip(FEATURES, FEAT_AT)):
        p = eo(prog(t, t0, t0 + 0.35))
        if p <= 0:
            continue
        r, col = divmod(i, cols)
        last = s == 'And more'
        lay = pill(s, fg=WHITE, bg=(PINK + (255,)) if last else (255, 255, 255, 18), border=(PINK + (255,)) if last else (255, 255, 255, 46))
        paste(c, xform(lay, lerp(0.85, 1.0, p)), x0 + col * cw, y0 + r * rh + (1 - p) * 24, p * (1 - out))
    headline(c, [([('And so much more', WHITE), ('.', PINK)], 24.1)], t, 27.7, x=W / 2, y=H * (0.16 if PORTRAIT else 0.13), size=int(HEAD * (0.85 if PORTRAIT else 0.95)))
    _ = rows


def s_player(c, t):
    # 28 – 30: the drop. Now Playing settles in, EQ breathing behind it.
    p = eo(prog(t, 28.05, 28.9))
    b = bands_at(t)
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    n = 48
    r0 = 430 * PHONE_S * (1.0 if PORTRAIT else 1.0)
    for i in range(n):
        a = i / n * 2 * math.pi - math.pi / 2
        v = b[(i if i < n // 2 else n - 1 - i) * len(b) // (n // 2)]
        l = 10 + 120 * v
        x0, y0 = PHONE_X + math.cos(a) * r0, PHONE_Y + math.sin(a) * r0
        x1, y1 = PHONE_X + math.cos(a) * (r0 + l), PHONE_Y + math.sin(a) * (r0 + l)
        d.line((x0, y0, x1, y1), fill=(255, 255, 255, int(90 * p)), width=5)
    c.alpha_composite(ov)
    phone(c, 'now-playing', PHONE_X, PHONE_Y + (1 - p) * 120, PHONE_S * lerp(1.15, 1.0, p) * (1 + 0.012 * hit(t)), alpha=clamp(p * 2))
    _sy = headline(c, [([('A player', WHITE)], 28.1), ([('you\u2019ll love', WHITE), ('.', PINK)], 28.35)], t, 29.75)
    subline(c, 'Liquid Glass, three styles', 28.7, t, 29.75, y=_sy)


def s_lyrics(c, t):
    # 30 – 34: lyrics.
    k = eio(prog(t, 30, 34))
    phone(c, 'lyrics', PHONE_X, PHONE_Y, PHONE_S, yaw=lerp(18, 6, k), alpha=glide_in(t, 30.0, 0.5))
    _sy = headline(c, [([('Lyrics that', WHITE)], 30.2), ([('move with', WHITE)], 30.6), ([('every line', WHITE), ('.', PINK)], 31.0)], t, 33.75)
    subline(c, 'Synced, in any language', 31.6, t, 33.75, y=_sy)


def s_island(c, t):
    # 34 – 38: the camera pushes into the Dynamic Island.
    z = eio(prog(t, 34.5, 36.2))
    lay = shadowed('dynamic-island-expanded')
    sc = lerp(PHONE_S, PHONE_S * (1.6 if PORTRAIT else 3.0), z)
    lay = xform(lay, sc)
    focus = lerp(0.5, 0.12, z)
    cx = lerp(PHONE_X, W / 2, z)
    cy = lerp(PHONE_Y, H * (0.27 if PORTRAIT else 0.45), z) + (0.5 - focus) * lay.height
    paste(c, lay, cx, cy)
    # soft vignette so the type stays readable over the zoomed phone
    if z > 0.6:
        ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(ov)
        top = H * (0.72 if PORTRAIT else 0.7)
        ramp = 260 if PORTRAIT else 120
        for i in range(int(H - top + ramp)):
            d.line((0, top - ramp + i, W, top - ramp + i), fill=BASE + (int(min(245, 245 * i / ramp) * prog(t, 35.6, 36.2)),))
        c.alpha_composite(ov)
        _sy = headline(c, [([('Dynamic Island', WHITE), ('.', PINK)], 36.1)], t, 37.75, x=W / 2, y=top + 40, size=int(HEAD * 0.9))
        subline(c, 'and lock screen controls', 36.5, t, 37.75, x=W / 2, y=_sy)
    else:
        headline(c, [([('Control it all', WHITE), ('.', PINK)], 34.3)], t, 35.4)


def s_sync(c, t):
    # 38 – 44: library and queue, gently floating.
    out = eo(prog(t, 43.5, 44.0))
    if PORTRAIT:
        pos = [(W * 0.3, H * 0.62, 6), (W * 0.7, H * 0.66, -6)]
        sc = 0.62
    else:
        pos = [(W * 0.6, H * 0.53, 8), (W * 0.82, H * 0.57, -8)]
        sc = 0.56
    for i, ((x, y, yaw), k) in enumerate(zip(pos, ['library', 'queue'])):
        p = glide_in(t, 38.05 + i * BEAT, 0.8)
        phone(c, k, x, y + (1 - p) * 140 + math.sin(t * 1.3 + i * 2) * 10, sc, yaw=yaw, alpha=p * (1 - out))
    _sy = headline(c, [([('Always', WHITE)], 38.4), ([('in sync', WHITE), ('.', PINK)], 38.7)], t, 43.5)
    subline(c, 'Liked songs, playlists and downloads', 39.4, t, 43.5, y=_sy)


def s_wrapped(c, t):
    # 44 – 52: calm. Your year in music.
    n = int(lerp(2000, 2026, eo(prog(t, 44.2, 45.6))))
    big = text(str(n), int(HEAD * 2.3), WHITE, BOLD, -0.02)
    bx = W / 2 if PORTRAIT else W * 0.08
    by = H * 0.13 if PORTRAIT else H * 0.25
    reveal(c, big, bx, by, 44.1, t, 51.6, dur=0.7)
    subline(c, 'Your year in music,', 45.0, t, 51.6, x=bx, y=by + big.height + 10, color=WHITE, size=int(SUB * 1.2))
    reveal(c, rich([('Wrapped', PINK), ('.', WHITE)], int(SUB * 1.2), SEMI), bx, by + big.height + 10 + SUB * 1.6, 46.4, t, 51.6)
    p = glide_in(t, 44.6, 1.0)
    key = 'wrapped' if t < 48.5 else 'wrapped-minutes'
    if PORTRAIT:
        phone(c, key, W / 2, H * 0.68 + (1 - p) * 200, 0.72, yaw=math.sin(t * 0.5) * 5, alpha=p * (1 - prog(t, 51.6, 52)))
    else:
        phone(c, key, W * 0.72, H * 0.53 + (1 - p) * 200, PHONE_S, yaw=-10 + math.sin(t * 0.5) * 4, alpha=p * (1 - prog(t, 51.6, 52)))


WALL = ['home', 'now-playing', 'lyrics', 'dynamic-island-expanded', 'search', 'library', 'queue', 'mixes', 'charts', 'wrapped', 'wrapped-minutes', 'home-scrolled']


@lru_cache(maxsize=1)
def wall_img():
    cols, rows = (3, 4) if PORTRAIT else (6, 2)
    cw, rh = 640, 1360
    img = Image.new('RGBA', (cols * cw, rows * rh), (0, 0, 0, 0))
    for i, k in enumerate(WALL[: cols * rows]):
        p = PH[k]
        img.alpha_composite(p, ((i % cols) * cw + (cw - p.width) // 2, (i // cols) * rh + (rh - p.height) // 2))
    return img


def s_wall(c, t):
    # 52 – 56: every screen; the camera pulls back.
    k = eio(prog(t, 52.0, 55.4))
    base = wall_img()
    fit = min(W / base.width, H / base.height) * 0.92
    sc = lerp(fit * 2.6, fit, k)
    paste(c, xform(base, sc), W / 2, H / 2, 1 - prog(t, 55.6, 56.0))
    ov = Image.new('RGBA', (W, H), BASE + (int(150 * k),))
    c.alpha_composite(ov)
    headline(c, [([('All in one app', WHITE), ('.', PINK)], 54.05)], t, 55.75, x=W / 2, y=H / 2 - HEAD * 0.7, size=int(HEAD * 1.2))


def s_end(c, t):
    # 56 – 60: the final frame.
    cx = W / 2
    icon = Image.open(APP / 'assets/images/icon.png').convert('RGBA').crop((14, 14, 1010, 1010)).resize((260, 260), Image.LANCZOS)
    m = Image.new('L', (260, 260), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, 259, 259), 60, fill=255)
    icon.putalpha(m)
    p = eo(prog(t, 56.05, 56.8))
    top = H * (0.32 if PORTRAIT else 0.24)
    paste(c, xform(icon, lerp(0.85, 1.0, p)), cx, top + (1 - p) * 30, p)
    word = rich([('Kokila', WHITE), ('Music', PINK)], 120 if PORTRAIT else 112, BOLD, -0.02)
    reveal(c, word, cx, top + 190, 56.35, t, None, 'center', 0.7)
    reveal(c, text('Free on Android & iPhone', SUB, WHITE, SEMI), cx, top + 190 + word.height + 30, 56.9, t, None, 'center')
    reveal(c, text('github.com/reachsaichandan-wq/KokilaMusic', int(SUB * 0.7), MUTED, REG), cx, top + 190 + word.height + 100, 57.4, t, None, 'center')


SCENES = [(0, 4, s_hook), (4, 8, s_kinetic), (8, 12, s_shapes), (12, 16, s_background), (16, 20, s_together),
          (20, 24, s_grid), (24, 28, s_features), (28, 30, s_player), (30, 34, s_lyrics), (34, 38, s_island),
          (38, 44, s_sync), (44, 52, s_wrapped), (52, 56, s_wall), (56, 60.1, s_end)]


def frame(t):
    c = background(t)
    for a, b, fn in SCENES:
        if a <= t < b:
            fn(c, t)
            break
    return c.convert('RGB')


def render_video(path):
    cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
           '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p', '-profile:v', 'high', str(path)]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for n in range(int(DUR * FPS)):
        p.stdin.write(frame(n / FPS).tobytes())
        if n % 300 == 0:
            print(f'{n / FPS:4.0f}s', flush=True)
    p.stdin.close()
    p.wait()


def mix_audio(video, out):
    vo = [WORK / 'vo' / f'l{i}.mp3' for i in range(len(VO_AT))]
    inputs = ['-i', str(video), '-i', str(WORK / 'music.mp3')]
    for v in vo:
        inputs += ['-i', str(v)]
    parts, labels = [], []
    for i, at in enumerate(VO_AT):
        ms = int(at * 1000)
        parts.append(f'[{i + 2}:a]aresample=48000,adelay={ms}|{ms},apad[v{i}]')
        labels.append(f'[v{i}]')
    parts.append(f'{"".join(labels)}amix=inputs={len(vo)}:normalize=0,atrim=0:{DUR},volume=1.6,asplit=2[vo][sc]')
    parts.append(f'[1:a]aresample=48000,apad,atrim=0:{DUR},volume=0.85,afade=t=out:st={DUR - 1.2}:d=1.2[mu]')
    parts.append('[mu][sc]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350:makeup=1[duck]')
    parts.append('[duck][vo]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.0:LRA=9[a]')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *inputs, '-filter_complex', ';'.join(parts), '-map', '0:v', '-map', '[a]',
                    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', '-t', str(DUR), str(out)], check=True)


if __name__ == '__main__':
    if len(sys.argv) > 6 and sys.argv[5] == 'stills':
        for ts in [float(x) for x in sys.argv[6].split(',')]:
            frame(ts).save(OUT.parent / f'{MODE}-{ts:05.2f}.jpg', quality=85)
        sys.exit(0)
    silent = OUT.with_name(OUT.stem + '-video.mp4')
    render_video(silent)
    mix_audio(silent, OUT)
    print('done', OUT)
