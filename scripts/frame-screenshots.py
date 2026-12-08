"""Store-style screenshots for the README: a phone frame on a soft gradient with a title.

python scripts/frame-screenshots.py <folder with demo-*.png> <output folder>
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1242, 2208
FONTS = Path('C:/Windows/Fonts')
TITLE = ImageFont.truetype(str(FONTS / 'segoeuib.ttf'), 84)
SUB = ImageFont.truetype(str(FONTS / 'segoeui.ttf'), 46)
INK, SUB_INK = (24, 58, 72), (70, 98, 110)

CARDS = [
    ('01-home', 'Free and no ads', 'Music and videos from YouTube Music,\nwith no ads', 'tilt'),
    ('09-now-playing', 'Beautiful player', 'Liquid Glass Now Playing\nin three styles', 'top'),
    ('10-lyrics', 'Synced lyrics', 'Line-by-line lyrics in any language,\nwith a timing offset', 'top'),
    ('13-dynamic-island-expanded', 'Dynamic Island', 'Control your music from the\nDynamic Island and lock screen', 'top'),
    ('08-search', 'Everything', 'Search songs, albums, artists,\nvideos and podcasts', 'top'),
    ('05-library', 'Your library', 'Liked songs, playlists and downloads,\nsynced with your account', 'top'),
    ('11-queue', 'Queue and most played', 'Drag to reorder, autoplay\nsimilar songs, sleep timer', 'top'),
    ('03-mixes', 'Mixes for you', 'Daily mixes and radio\nmade from your taste', 'top'),
    ('04-charts', 'Charts and new releases', 'Top songs and videos\nfrom every country', 'top'),
    ('06-wrapped', 'Your year in music', 'Wrapped with your top songs\nand artists', 'top'),
    ('07-wrapped-minutes', 'Minutes listened', 'See how much you listened,\nshare it as a receipt', 'top'),
    ('12-dynamic-island-compact', 'Background play', 'Keeps playing with the\nscreen off', 'top'),
]


def background():
    """White at the top left, sky blue at the bottom right."""
    a, b = (255, 255, 255), (128, 196, 236)
    g = Image.new('RGB', (W, H))
    px = g.load()
    for y in range(H):
        for x in range(0, W, 2):
            t = min(1, max(0, (0.35 * x / W + 0.85 * y / H) - 0.15))
            c = tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))
            px[x, y] = c
            if x + 1 < W:
                px[x + 1, y] = c
    return g


def phone(shot: Image.Image, width: int) -> Image.Image:
    """The screenshot inside a dark bezel with rounded corners, on a transparent layer."""
    bezel = round(width * 0.035)
    sw = width - 2 * bezel
    sh = round(shot.height * sw / shot.width)
    screen = shot.convert('RGB').resize((sw, sh), Image.LANCZOS)
    r_out = round(width * 0.15)
    r_in = r_out - bezel
    out = Image.new('RGBA', (width, sh + 2 * bezel), (0, 0, 0, 0))
    d = ImageDraw.Draw(out)
    d.rounded_rectangle((0, 0, width - 1, sh + 2 * bezel - 1), r_out, fill=(18, 18, 20, 255))
    d.rounded_rectangle((3, 3, width - 4, sh + 2 * bezel - 4), r_out - 3, outline=(70, 70, 76, 255), width=3)
    mask = Image.new('L', (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, sw - 1, sh - 1), r_in, fill=255)
    out.paste(screen, (bezel, bezel), mask)
    return out


def shadow(layer: Image.Image, blur=40, alpha=110):
    a = layer.split()[3].point(lambda v: alpha if v else 0)
    s = Image.new('RGBA', layer.size, (20, 50, 70, 0))
    s.putalpha(a)
    pad = blur * 3
    big = Image.new('RGBA', (layer.width + 2 * pad, layer.height + 2 * pad), (0, 0, 0, 0))
    big.paste(s, (pad, pad))
    return big.filter(ImageFilter.GaussianBlur(blur)), pad


def text(d: ImageDraw.ImageDraw, top: int, title: str, sub: str):
    d.text((W / 2, top), title, font=TITLE, fill=INK, anchor='ma')
    d.multiline_text((W / 2, top + 120), sub, font=SUB, fill=SUB_INK, anchor='ma', align='center', spacing=14)


def card(shot: Image.Image, title: str, sub: str, kind: str) -> Image.Image:
    img = background().convert('RGBA')
    if kind == 'tilt':
        p = phone(shot, 860).rotate(-24, expand=True, resample=Image.BICUBIC)
        s, pad = shadow(p, 46, 120)
        x, y = (W - p.width) // 2 + 90, -170
        img.alpha_composite(s, (x - pad + 30, y - pad + 50))
        img.alpha_composite(p, (x, y))
        # Soft white fade so the text stays readable over the phone.
        fade = Image.new('L', (W, H), 0)
        fd = ImageDraw.Draw(fade)
        for i in range(560):
            fd.line((0, H - 560 + i, W, H - 560 + i), fill=min(240, round(240 * i / 240)))
        img = Image.composite(Image.new('RGBA', (W, H), (236, 246, 252, 255)), img, fade)
        text(ImageDraw.Draw(img), H - 380, title, sub)
    else:
        text(ImageDraw.Draw(img), 150, title, sub)
        p = phone(shot, 770)
        s, pad = shadow(p)
        x, y = (W - p.width) // 2, 440
        img.alpha_composite(s, (x - pad, y - pad + 30))
        img.alpha_composite(p, (x, y))
    return img.convert('RGB')


def main(src: str, dst: str):
    out = Path(dst)
    out.mkdir(parents=True, exist_ok=True)
    for i, (name, title, sub, kind) in enumerate(CARDS, 1):
        shot = Image.open(Path(src) / f'demo-{name}.png')
        im = card(shot, title, sub, kind).resize((828, 1472), Image.LANCZOS)
        im.save(out / f'{i:02d}-{name.split("-", 1)[1]}.jpg', quality=86, optimize=True, progressive=True)
        print(out / f'{i:02d}-{name.split("-", 1)[1]}.jpg')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
