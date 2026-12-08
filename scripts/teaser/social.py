"""GitHub social preview (1280x640) for link cards on X, Reddit, WhatsApp and so on.

python scripts/teaser/social.py <demo screenshots dir> <out.png>

Drawn at 2x and scaled down. GitHub crops nothing, but some sites crop to the middle, so the
text stays well inside the edges.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

import banner as b

K = 2
W, H = 1280 * K, 640 * K
b.W, b.H = W, H


def text(c, x, y, parts, size, f=b.BOLD):
    fn = b.font(f, size)
    d = ImageDraw.Draw(c)
    for s, col in parts:
        d.text((x, y), s, font=fn, fill=col)
        x += fn.getlength(s)
    return y + sum(fn.getmetrics())


def main(src, out):
    c = b.background()
    x0 = 96 * K

    icon = Image.open(b.APP / 'assets/images/icon.png').convert('RGBA').crop((14, 14, 1010, 1010)).resize((96 * K, 96 * K), Image.LANCZOS)
    m = Image.new('L', icon.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, icon.width - 1, icon.height - 1), 22 * K, fill=255)
    icon.putalpha(m)
    c.alpha_composite(icon, (x0, 118 * K))

    y = text(c, x0 - 4 * K, 226 * K, [('Kokila', b.WHITE), ('Music', b.PINK)], 84 * K)
    y = text(c, x0, y + 2 * K, [('Free, open-source YouTube Music', b.MUTED)], 28 * K, b.SEMI)
    y = text(c, x0, y, [('for Android & iPhone', b.MUTED)], 28 * K, b.SEMI)

    y += 26 * K
    for row in [['No ads', 'Background play', 'Synced lyrics'], ['Listen Together', 'Dynamic Island']]:
        x = x0
        for s in row:
            p = b.pill(s, 20 * K)
            c.alpha_composite(p, (x, y))
            x += p.width + 10 * K
        y += p.height + 10 * K

    # Three phones, the middle one forward.
    phones = [('01-home', -1), ('10-lyrics', 1), ('09-now-playing', 0)]
    for name, side in phones:
        lay, pad = b.phone(Image.open(src / f'demo-{name}.png'), (196 if side == 0 else 168) * K)
        cx = 935 * K + side * 165 * K
        cy = 335 * K + abs(side) * 30 * K
        if side:
            lay = lay.rotate(-side * 6, expand=True, resample=Image.BICUBIC)
        c.alpha_composite(lay, (int(cx - lay.width / 2), int(cy - lay.height / 2)))

    c.convert('RGB').resize((1280, 640), Image.LANCZOS).save(out, quality=92)
    print(out)


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]))
