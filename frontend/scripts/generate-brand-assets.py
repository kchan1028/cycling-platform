"""Generates SurgeIQ Lab brand assets into frontend/public/.

The mark is a structured workout profile — a wide easy warmup block, a work
interval, a recovery, and a taller work interval — so it reads as both a
workout and progression. It is
defined once on a 16-unit grid (pixel-aligned for favicon sizes) and a 64-unit
grid (for the SVG and large icons).

Usage (needs Pillow and the Archivo variable font TTF from Google Fonts):
    python3 scripts/generate-brand-assets.py path/to/Archivo[wdth,wght].ttf
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / 'public'
BG, EASY, WORK = '#0c1017', '#8ecbff', '#9cff78'
MUTED, TEXT, LINE = '#828d9d', '#f5f7fb', '#1a2230'

# (x, top, width, bottom) per bar, and corner radius, per grid.
GRID16 = {'size': 16, 'radius': 3, 'bar_radius': 0,
          'bars': [(2, 9, 4, 13, EASY), (7, 6, 2, 13, WORK), (10, 9, 2, 13, EASY), (13, 3, 2, 13, WORK)]}
GRID64 = {'size': 64, 'radius': 14, 'bar_radius': 2,
          'bars': [(8, 36, 18, 54, EASY), (29, 22, 8, 54, WORK), (40, 36, 8, 54, EASY), (51, 10, 8, 54, WORK)]}


def draw_mark(size, grid, background=True):
    scale = size / grid['size']
    image = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    if background:
        draw.rounded_rectangle([0, 0, size - 1, size - 1], radius=round(grid['radius'] * scale), fill=BG)
    for x, top, width, bottom, color in grid['bars']:
        box = [round(x * scale), round(top * scale), round((x + width) * scale) - 1, round(bottom * scale) - 1]
        if grid['bar_radius']:
            draw.rounded_rectangle(box, radius=max(1, round(grid['bar_radius'] * scale)), fill=color)
        else:
            draw.rectangle(box, fill=color)
    return image


def supersampled(size, grid=GRID64, factor=4):
    return draw_mark(size * factor, grid).resize((size, size), Image.LANCZOS)


def svg():
    bars = '\n'.join(
        f'  <rect x="{x}" y="{top}" width="{w}" height="{bottom - top}" rx="2" fill="{color}"/>'
        for x, top, w, bottom, color in GRID64['bars'])
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="SurgeIQ Lab">\n'
            f'  <rect width="64" height="64" rx="14" fill="{BG}"/>\n{bars}\n</svg>\n')


def font(path, size, weight, width=100):
    f = ImageFont.truetype(path, size)
    f.set_variation_by_axes([weight, width])   # Archivo axes: [wght, wdth]
    return f


def og_image(font_path):
    W, H = 1200, 630
    image = Image.new('RGB', (W, H), BG)
    draw = ImageDraw.Draw(image)
    for y in range(90, H, 90):                       # faint data grid
        draw.line([(0, y), (W, y)], fill=LINE, width=1)

    image.paste(supersampled(88), (72, 64), supersampled(88))
    draw.text((180, 78), 'SurgeIQ Lab', font=font(font_path, 46, 800, 112), fill=TEXT)
    draw.text((72, 196), 'Train with structure.', font=font(font_path, 78, 800, 100), fill=TEXT)
    draw.text((72, 284), 'Understand your progress.', font=font(font_path, 78, 800, 100), fill=WORK)
    draw.text((72, 388), 'Structured workouts  ·  Training plans  ·  FIT files for bike computers',
              font=font(font_path, 26, 500, 100), fill=MUTED)

    # A real structured workout: 10' warmup, 4 × (5' @105–110% / 3' @50–60%), 10' cooldown.
    base, left, right = 590, 72, W - 72
    steps = [(600, 0.58, EASY)] + [(300, 1.08, WORK), (180, 0.55, EASY)] * 4 + [(600, 0.5, EASY)]
    total = sum(s for s, _, _ in steps)
    x = left
    for seconds, level, color in steps:
        width = (right - left) * seconds / total
        draw.rounded_rectangle([x + 2, base - level * 120, x + width - 2, base], radius=4, fill=color)
        x += width
    rep_start = left + (right - left) * 600 / total
    rep_end = left + (right - left) * (600 + 4 * 480) / total
    draw.line([(rep_start + 2, 440), (rep_end - 2, 440)], fill=MUTED, width=2)
    draw.text((rep_start + 4, 410), '4×', font=font(font_path, 22, 700, 100), fill=MUTED)
    return image


def main():
    OUT.mkdir(exist_ok=True)
    (OUT / 'favicon.svg').write_text(svg())
    draw_mark(16, GRID16).save(OUT / 'favicon-16x16.png')
    draw_mark(32, GRID16).save(OUT / 'favicon-32x32.png')
    ico_16, ico_32, ico_48 = draw_mark(16, GRID16), draw_mark(32, GRID16), supersampled(48)
    ico_48.save(OUT / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)], append_images=[ico_16, ico_32])
    # Apple touch icons are shown on a light/any background, so fill the full square.
    apple = Image.new('RGB', (180, 180), BG)
    apple.paste(supersampled(180), (0, 0), supersampled(180))
    apple.save(OUT / 'apple-touch-icon.png')
    if len(sys.argv) > 1:
        og_image(sys.argv[1]).save(OUT / 'og-default.png', optimize=True)
    print('Wrote brand assets to', OUT)


if __name__ == '__main__':
    main()
