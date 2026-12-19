#!/usr/bin/env python3
"""Generate the 1024px 简墨 app mark from the product's paper-and-ink palette."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "design" / "jianmo-icon-1024.png"
OUT.parent.mkdir(parents=True, exist_ok=True)

SIZE = 1024
SCALE = 2
S = SIZE * SCALE

# A quiet sheet of warm paper, lit from the top-left.
canvas = Image.new("RGB", (S, S), "#f0eadc")
pixels = canvas.load()
for y in range(S):
    t = y / (S - 1)
    for x in range(S):
        u = x / (S - 1)
        shade = 1 - 0.075 * t - 0.028 * u + 0.02 * (1 - u) * (1 - t)
        pixels[x, y] = (
            int(249 * shade),
            int(245 * shade),
            int(234 * shade),
        )

mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=232 * SCALE, fill=255)
icon = Image.new("RGBA", (S, S), (0, 0, 0, 0))
icon.paste(canvas, (0, 0), mask)

d = ImageDraw.Draw(icon)
# Hairline frame, like the edge of an engraved bookplate.
d.rounded_rectangle(
    (28 * SCALE, 28 * SCALE, S - 28 * SCALE, S - 28 * SCALE),
    radius=212 * SCALE,
    outline=(198, 188, 169, 150),
    width=3 * SCALE,
)

# The ink-green seal. A soft shadow lifts it off the paper without gloss.
seal_box = (170 * SCALE, 142 * SCALE, 854 * SCALE, 882 * SCALE)
shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(shadow).rounded_rectangle(
    (176 * SCALE, 162 * SCALE, 860 * SCALE, 902 * SCALE),
    radius=150 * SCALE,
    fill=(27, 44, 36, 95),
)
shadow = shadow.filter(ImageFilter.GaussianBlur(22 * SCALE))
icon.alpha_composite(shadow)
d = ImageDraw.Draw(icon)
d.rounded_rectangle(seal_box, radius=150 * SCALE, fill="#23594a")
d.rounded_rectangle(
    (190 * SCALE, 162 * SCALE, 834 * SCALE, 862 * SCALE),
    radius=132 * SCALE,
    outline=(117, 166, 144, 175),
    width=3 * SCALE,
)

# Songti gives the mark the serif, handwritten-page character of the editor.
font = None
for candidate in (
    "/System/Library/Fonts/Supplemental/Songti.ttc",
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/System/Library/Fonts/PingFang.ttc",
):
    if Path(candidate).exists():
        for index in range(0, 8):
            try:
                trial = ImageFont.truetype(candidate, 500 * SCALE, index=index)
            except OSError:
                break
            left, top, right, bottom = trial.getbbox("简")
            if right - left > 250 * SCALE and bottom - top > 250 * SCALE:
                font = trial
                break
        if font:
            break
if font is None:
    raise SystemExit("No suitable CJK font found for the icon")

left, top, right, bottom = font.getbbox("简")
gx = (S - (right - left)) / 2 - left
gy = (S - (bottom - top)) / 2 - top - 22 * SCALE
# A tiny ink bleed, then the crisp warm-white glyph.
d.text((gx + 4 * SCALE, gy + 7 * SCALE), "简", font=font, fill=(8, 27, 20, 110))
d.text((gx, gy), "简", font=font, fill="#fdf8ea")

# A terracotta bookmark dot — the one warm note of editorial attention.
d.ellipse((704 * SCALE, 760 * SCALE, 752 * SCALE, 808 * SCALE), fill="#d28b62")
d.ellipse((577 * SCALE, 773 * SCALE, 589 * SCALE, 785 * SCALE), fill="#9ac3ae")
d.ellipse((552 * SCALE, 783 * SCALE, 561 * SCALE, 792 * SCALE), fill="#9ac3ae")

icon = icon.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
icon.save(OUT, optimize=True)
print(OUT)
