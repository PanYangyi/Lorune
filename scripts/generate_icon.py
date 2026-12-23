#!/usr/bin/env python3
"""Generate the 1024px lorune app mark: an ink-black bookplate with a serif wordmark."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "design" / "lorune-icon-1024.png"
OUT.parent.mkdir(parents=True, exist_ok=True)

SIZE = 1024
SCALE = 2
S = SIZE * SCALE

# A quiet, neutral paper ground. No colour: the identity is ink on white.
canvas = Image.new("RGB", (S, S), "#f4f4f1")
pixels = canvas.load()
for y in range(S):
    t = y / (S - 1)
    shade = 250 - round(10 * t)
    for x in range(S):
        u = x / (S - 1)
        pixels[x, y] = (shade + round(1 * (1 - u) * (1 - t)),) * 3

mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=232 * SCALE, fill=255)
icon = Image.new("RGBA", (S, S), (0, 0, 0, 0))
icon.paste(canvas, (0, 0), mask)

d = ImageDraw.Draw(icon)
# Hairline frame, like the edge of an engraved bookplate.
d.rounded_rectangle(
    (28 * SCALE, 28 * SCALE, S - 28 * SCALE, S - 28 * SCALE),
    radius=212 * SCALE,
    outline=(205, 205, 201, 180),
    width=3 * SCALE,
)

# The ink-black seal: a single quiet block on the paper.
seal_box = (132 * SCALE, 122 * SCALE, 892 * SCALE, 902 * SCALE)
shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(shadow).rounded_rectangle(
    (seal_box[0] + 2 * SCALE, seal_box[1] + 20 * SCALE, seal_box[2] + 2 * SCALE, seal_box[3] + 24 * SCALE),
    radius=174 * SCALE,
    fill=(0, 0, 0, 48),
)
shadow = shadow.filter(ImageFilter.GaussianBlur(24 * SCALE))
icon.alpha_composite(shadow)
d = ImageDraw.Draw(icon)
d.rounded_rectangle(seal_box, radius=174 * SCALE, fill="#111111")
d.rounded_rectangle(
    (152 * SCALE, 142 * SCALE, 872 * SCALE, 882 * SCALE),
    radius=154 * SCALE,
    outline=(255, 255, 255, 38),
    width=3 * SCALE,
)

# A modern editorial serif, set as a lowercase wordmark: the whole brand is the mark.
font = None
for candidate in (
    "/System/Library/Fonts/NewYork.ttf",
    "/System/Library/Fonts/Supplemental/Georgia.ttf",
    "/System/Library/Fonts/Supplemental/Times New Roman.ttf",
):
    if Path(candidate).exists():
        try:
            font = ImageFont.truetype(candidate, 186 * SCALE)
            break
        except OSError:
            continue
if font is None:
    raise SystemExit("No suitable serif font found for the icon")

word = "lorune"
# Track the letters very slightly so the wordmark reads as a designed label.
tracking = 5 * SCALE
widths = [font.getlength(ch) for ch in word]
total = sum(widths) + tracking * (len(word) - 1)
bbox = font.getbbox("lorune")
x = (S - total) / 2
y = (S - (bbox[3] - bbox[1])) / 2 - bbox[1] - 8 * SCALE
for ch, advance in zip(word, widths):
    d.text((x, y), ch, font=font, fill="#f8f8f4")
    x += advance + tracking

# A small ink-line under the word: book rule / running foot.
line_y = 694 * SCALE
d.rounded_rectangle((414 * SCALE, line_y, 610 * SCALE, line_y + 4 * SCALE), radius=2 * SCALE, fill="#a6a6a2")
d.ellipse((498 * SCALE, line_y - 7 * SCALE, 526 * SCALE, line_y + 21 * SCALE), fill="#f8f8f4")

icon = icon.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
icon.save(OUT, optimize=True)
print(OUT)
