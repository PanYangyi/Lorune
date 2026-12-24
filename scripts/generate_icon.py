#!/usr/bin/env python3
"""Generate the 1024px lorune app icon from the white "月点 L." mark.

The vector source is design/lorune-mark.svg (also mirrored as a Svelte component
in src/lib/components/BrandMark.svelte). This script rasterises the same 128-unit
grid on a white rounded paper ground, with no gradients, shadows or colour.
"""

from __future__ import annotations

import re
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
MARK = ROOT / "design" / "lorune-mark.svg"
OUT = ROOT / "design" / "lorune-icon-1024.png"

SIZE = 1024
SUPERSAMPLE = 4
S = SIZE * SUPERSAMPLE
INK = "#0a0a0a"
PAPER = "#ffffff"

TOKEN = re.compile(r"[MLHVQZ]|-?(?:\d+(?:\.\d*)?|\.\d+)")
CURVE_STEPS = 24


def read_mark_svg() -> tuple[str, float, float, float]:
    """Return the L. path plus the dot centre/radius from the shared SVG mark."""
    svg = MARK.read_text(encoding="utf-8")
    path = re.search(r'<path[^>]*\bd="([^"]+)"', svg)
    dot = re.search(r'<circle[^>]*\bcx="([\d.]+)"[^>]*\bcy="([\d.]+)"[^>]*\br="([\d.]+)"', svg)
    if not path or not dot:
        raise SystemExit(f"Unexpected mark SVG: {MARK}")
    return path.group(1), float(dot.group(1)), float(dot.group(2)), float(dot.group(3))


def path_to_polygons(path: str) -> list[list[tuple[float, float]]]:
    """Flatten the small M/L/H/V/Q/Z path used by the mark into polygons."""
    tokens = TOKEN.findall(path)
    polygons: list[list[tuple[float, float]]] = []
    points: list[tuple[float, float]] = []
    current = (0.0, 0.0)
    start = current
    command: str | None = None
    i = 0

    while i < len(tokens):
        if tokens[i].isalpha():
            command = tokens[i]
            i += 1
            continue

        if command == "M":
            x, y = float(tokens[i]), float(tokens[i + 1])
            i += 2
            if points:
                polygons.append(points)
            current = (x, y)
            start = current
            points = [current]
            command = "L"  # subsequent coordinate pairs after M are implicit lines
        elif command == "L":
            x, y = float(tokens[i]), float(tokens[i + 1])
            i += 2
            current = (x, y)
            points.append(current)
        elif command == "H":
            x = float(tokens[i])
            i += 1
            current = (x, current[1])
            points.append(current)
        elif command == "V":
            y = float(tokens[i])
            i += 1
            current = (current[0], y)
            points.append(current)
        elif command == "Q":
            cx, cy, x, y = map(float, tokens[i : i + 4])
            i += 4
            x0, y0 = current
            for step in range(1, CURVE_STEPS + 1):
                t = step / CURVE_STEPS
                points.append(
                    (
                        (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x,
                        (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y,
                    )
                )
            current = (x, y)
        elif command == "Z":
            if points:
                points.append(start)
                polygons.append(points)
                points = []
            current = start
            command = None
        else:
            raise SystemExit(f"Unsupported path command: {command}")

    if points:
        polygons.append(points)
    return polygons


def main() -> None:
    path, dot_x, dot_y, dot_r = read_mark_svg()
    polygons = path_to_polygons(path)
    k = S / 128  # marked grid scale

    icon = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(icon)

    # White rounded paper, with the same 4/128 ink border as the in-app mark.
    d.rounded_rectangle(
        (0, 0, S - 1, S - 1),
        radius=round(26 * k),
        fill=PAPER,
        outline=INK,
        width=round(4 * k),
    )
    for polygon in polygons:
        d.polygon([(round(x * k), round(y * k)) for x, y in polygon], fill=INK)
    d.ellipse(
        (
            round((dot_x - dot_r) * k),
            round((dot_y - dot_r) * k),
            round((dot_x + dot_r) * k),
            round((dot_y + dot_r) * k),
        ),
        fill=INK,
    )

    icon = icon.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    icon.save(OUT, optimize=True)
    print(OUT)


if __name__ == "__main__":
    main()
