"""Social banner (4:5, for Threads / Instagram) with every app screenshot.

python scripts/teaser/banner.py <demo screenshots dir> <out.png>
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

W, H = 1440, 1800
APP = Path(__file__).resolve().parents[2]
FONTS = Path('C:/Windows/Fonts')
BOLD, SEMI, REG = FONTS / 'segoeuib.ttf', FONTS / 'seguisb.ttf', FONTS / 'segoeui.ttf'
BASE = (10, 10, 15)
WHITE, MUTED = (255, 255, 255), (170, 170, 182)
PINK, VIOLET, BLUE = (255, 64, 112), (124, 77, 255), (46, 110, 255)

NAMES = ['09-now-playing', '01-home', '10-lyrics', '13-dynamic-island-expanded', '08-search', '06-wrapped', '11-queue',
         '03-mixes', '05-library', '04-charts', '07-wrapped-minutes', '02-home-scrolled', '12-dynamic-island-compact']


def background():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    img = np.ones((H, W, 3), np.float32) * np.array(BASE, np.float32)
    for cx, cy, r, col, k in [(0.85, 0.05, 0.55, PINK, 0.42), (0.1, 0.55, 0.6, VIOLET, 0.30), (0.9, 0.95, 0.5, BLUE, 0.22)]:
        d = np.sqrt((xx - cx * W) ** 2 + (yy - cy * H) ** 2) / (r * np.hypot(W, H))
        img += np.exp(-d ** 2 * 2.2)[..., None] * np.array(col, np.float32) * k
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA')


def font(f, size):
    return ImageFont.truetype(str(f), size)


def center_text(c, y, parts, size, f=BOLD):
    """Draws (text, colour) parts as one centred line with its top at y. Returns the line's bottom."""
    fn = font(f, size)
    w = sum(fn.getlength(s) for s, _ in parts)
    x = (W - w) / 2
    d = ImageDraw.Draw(c)
    for s, col in parts:
        d.text((x, y), s, font=fn, fill=col)
        x += fn.getlength(s)
    return y + sum(fn.getmetrics())


def pill(s, size=30):
    fn = font(SEMI, size)
    tw = fn.getlength(s)
    pw, ph = int(tw + size * 1.4), int(size * 1.9)
    out = Image.new('RGBA', (pw, ph), (0, 0, 0, 0))
    d = ImageDraw.Draw(out)
    d.rounded_rectangle((0, 0, pw - 1, ph - 1), ph / 2, fill=(255, 255, 255, 20), outline=(255, 255, 255, 50), width=2)
    asc, desc = fn.getmetrics()
    d.text(((pw - tw) / 2, (ph - asc - desc) / 2 - 1), s, font=fn, fill=WHITE)
    return out


def pill_rows(c, y, rows, gap=14):
    for row in rows:
        ps = [pill(s) for s in row]
        total = sum(p.width for p in ps) + gap * (len(ps) - 1)
        x = (W - total) // 2
        for p in ps:
            c.alpha_composite(p, (x, y))
            x += p.width + gap
        y += ps[0].height + gap
    return y


def phone(shot, width):
    bezel = round(width * 0.035)
    sw = width - 2 * bezel
    sh = round(sw * 2.165)  # same frame for every screenshot
    r = round(width * 0.16)
    lay = Image.new('RGBA', (width, sh + 2 * bezel), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.rounded_rectangle((0, 0, width - 1, lay.height - 1), r, fill=(22, 22, 26, 255))
    d.rounded_rectangle((1, 1, width - 2, lay.height - 2), r - 1, outline=(80, 80, 90, 255), width=2)
    mask = Image.new('L', (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, sw - 1, sh - 1), r - bezel, fill=255)
    lay.paste(ImageOps.fit(shot.convert('RGB'), (sw, sh), Image.LANCZOS, centering=(0.5, 0.0)), (bezel, bezel), mask)
    pad = 60
    out = Image.new('RGBA', (width + 2 * pad, lay.height + 2 * pad), (0, 0, 0, 0))
    sh_ = Image.new('RGBA', lay.size, (0, 0, 0, 170))
    sh_.putalpha(lay.getchannel('A').point(lambda v: 170 if v else 0))
    out.alpha_composite(sh_, (pad, pad + 22))
    out = out.filter(ImageFilter.GaussianBlur(22))
    out.alpha_composite(lay, (pad, pad))
    return out, pad


def main(SRC, OUT):
    c = background()
    shots = [Image.open(SRC / f'demo-{n}.png') for n in NAMES]

    # Header: icon, wordmark, tagline.
    icon = Image.open(APP / 'assets/images/icon.png').convert('RGBA').crop((14, 14, 1010, 1010)).resize((132, 132), Image.LANCZOS)
    m = Image.new('L', icon.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, 131, 131), 30, fill=255)
    icon.putalpha(m)
    c.alpha_composite(icon, ((W - 132) // 2, 120))
    y = center_text(c, 266, [('Kokila', WHITE), ('Music', PINK)], 112)
    y = center_text(c, y + 6, [('Free, open-source YouTube Music for Android & iPhone', MUTED)], 36, SEMI)
    y = pill_rows(c, y + 44, [['No ads', 'Background play', 'Synced lyrics', 'Downloads'],
                               ['Listen Together', 'Dynamic Island', 'Music videos', 'Wrapped']])

    # Phones: 7 on top, 6 below, set half a phone apart so the rows interlock.
    pw, gap = 176, 22
    lays = [phone(s, pw) for s in shots]
    ph = lays[0][0].height - 2 * lays[0][1]
    top = y + 76
    for row, (a, b) in enumerate([(0, 7), (7, 13)]):
        n = b - a
        x0 = (W - (n * pw + (n - 1) * gap)) / 2
        ry = top + row * (ph + 56)
        for i in range(n):
            lay, pad = lays[a + i]
            lift = -24 if (i % 2) == row % 2 else 0  # gentle wave
            c.alpha_composite(lay, (int(x0 + i * (pw + gap) - pad), int(ry + lift - pad)))
    bottom = top + 2 * ph + 56

    # Footer.
    d = ImageDraw.Draw(c)
    d.rounded_rectangle(((W - 120) / 2, bottom + 48, (W + 120) / 2, bottom + 52), 2, fill=PINK)
    center_text(c, bottom + 74, [('github.com/reachsaichandan-wq/KokilaMusic', WHITE)], 34, SEMI)
    c.convert('RGB').save(OUT, quality=95)
    print(OUT, 'bottom', bottom + 74 + 50, 'of', H)


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]))
