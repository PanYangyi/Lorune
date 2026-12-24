"""lorune 的 Python 代码示例：语法高亮、折叠与函数。"""

from dataclasses import dataclass
from pathlib import Path

INK = "#0a0a0a"
PAPER = "#ffffff"


@dataclass
class MarkSpec:
    """A mark measured in logical pixels."""

    width: int
    height: int
    radius: int


def square_mark(size: int = 1024, scale: float = 1.0) -> MarkSpec:
    """Return the rounded-square geometry of the mark."""
    side = round(size * scale)
    return MarkSpec(width=side, height=side, radius=round(side * 0.18))


def write_preview(spec: MarkSpec, output: Path) -> None:
    """Write a tiny text preview; real icons are rendered by Pillow."""
    lines = [
        f"size: {spec.width} × {spec.height}",
        f"radius: {spec.radius}",
        f"paper: {PAPER}",
        f"ink: {INK}",
    ]
    output.write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    print(square_mark(scale=0.5))
    for index in range(3):
        print(f"preview {index}: ok" if index else "drawing the mark…")
