#!/usr/bin/env python3
"""cmdr's app icons and brand images for the vendored engine's apps.

The engine's apps ship upstream's raster artwork, which the text rename cannot touch. This
script draws cmdr's mark (an upward triangle in the brand gradient, its left half tinted like
the ◭ glyph, framing a ``>_`` prompt) and writes every image the shipped apps load, at the
paths, sizes and formats the engine expects, into an overlay tree that tools/vendor-engine.sh
copies over vendor/engine after the patches.

Run it with an interpreter that has Pillow and resvg-py (cmdr's runtime has both):

    ~/.cmdr/runtime/engine-<version>/bin/python tools/brand-icons.py            # write vendor/overlay
    ~/.cmdr/runtime/engine-<version>/bin/python tools/brand-icons.py --preview DIR
"""

from __future__ import annotations

import argparse
import io
import json
import math
from pathlib import Path

import resvg_py
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OVERLAY = ROOT / "vendor" / "overlay" / "engine"

GREEN, CYAN = "#7CFF5B", "#22D3EE"          # the CLI banner's gradient
GREEN_DEEP, CYAN_DEEP = "#16A34A", "#0891B2"  # the same ramp, dark enough for a white tile
DARK = "#0d1117"                              # the apps' dark surface (icon.icon fill)
LIGHT = "#ffffff"
INK = "#e6edf3"


def mark(box: tuple[float, float, float], *, dark: bool, gid: str, mono: bool = False,
         ink: str | None = None) -> str:
    """The mark inside a square box (x, y, size): triangle, tinted left half, prompt."""
    x, y, s = box
    p = lambda fx, fy: f"{x + fx * s:.2f},{y + fy * s:.2f}"  # noqa: E731
    a, c = (GREEN, CYAN) if dark else (GREEN_DEEP, CYAN_DEEP)
    prompt = ink or (INK if dark else DARK)
    if mono:
        a = c = prompt = "#ffffff"
    stroke, glyph = 0.062 * s, 0.056 * s
    apex, left, right, mid = p(0.5, 0.135), p(0.11, 0.835), p(0.89, 0.835), p(0.5, 0.835)
    return f"""
  <defs>
    <linearGradient id="{gid}" gradientUnits="userSpaceOnUse" x1="{x + 0.12 * s:.2f}" y1="{y + 0.84 * s:.2f}" x2="{x + 0.88 * s:.2f}" y2="{y + 0.16 * s:.2f}">
      <stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{c}"/>
    </linearGradient>
  </defs>
  <polygon points="{apex} {mid} {left}" fill="url(#{gid})" fill-opacity="{0.55 if mono else 0.24}"/>
  <polygon points="{apex} {right} {left}" fill="none" stroke="url(#{gid})" stroke-width="{stroke:.2f}" stroke-linejoin="round"/>
  <polyline points="{p(0.385, 0.49)} {p(0.485, 0.585)} {p(0.385, 0.68)}" fill="none" stroke="{prompt}" stroke-width="{glyph:.2f}" stroke-linecap="round" stroke-linejoin="round"/>
  <line x1="{x + 0.535 * s:.2f}" y1="{y + 0.68 * s:.2f}" x2="{x + 0.655 * s:.2f}" y2="{y + 0.68 * s:.2f}" stroke="{prompt}" stroke-width="{glyph:.2f}" stroke-linecap="round"/>"""


def svg(body: str, w: int = 1024, h: int = 1024) -> str:
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">{body}\n</svg>\n'


def tile(*, dark: bool, mac: bool = False) -> str:
    """Squircle tile with the mark. ``mac`` uses Apple's 824 grid with 100px margins."""
    if mac:
        rect = f'<rect x="100" y="100" width="824" height="824" rx="185.4" fill="{DARK if dark else LIGHT}"/>'
        box = (100 + 824 * 0.17, 100 + 824 * 0.15, 824 * 0.66)
    else:
        rect = f'<rect x="0" y="0" width="1024" height="1024" rx="245" fill="{DARK if dark else LIGHT}"/>'
        box = (1024 * 0.17, 1024 * 0.15, 1024 * 0.66)
    return svg("\n  " + rect + mark(box, dark=dark, gid="g"))


def layer(*, dark: bool, mono: bool = False) -> str:
    """A canvas-filling Icon Composer layer: the mark alone; macOS supplies tile and mask."""
    return svg(mark((1024 * 0.15, 1024 * 0.13, 1024 * 0.70), dark=dark, gid="g", mono=mono))


def banner(w: int, h: int) -> str:
    """The mark alone in white, centred in a wide transparent canvas (connecting overlay)."""
    size = h * 0.86
    return svg(mark(((w - size) / 2, (h - size) / 2, size), dark=True, gid="g", mono=True), w, h)


def nav_glyph() -> str:
    """The app's small brand glyph (nav badge, boot screen, catalog): the ◭ form of the mark, white
    on transparent, for the luminance mask the app's CSS applies. Same intrinsic size as the glyph
    it replaces (78.1 x 156.92, no viewBox), so the app's scale(0.155) still lands on 12 x 24 px."""
    w, h = 78.1, 156.92
    cx, top, base, half = w / 2, h / 2 - 34, h / 2 + 32, 33.0
    apex, left, right, mid = (cx, top), (cx - half, base), (cx + half, base), (cx, base)
    pts = lambda *ps: " ".join(f"{x:.2f},{y:.2f}" for x, y in ps)  # noqa: E731
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}">\n'
            f'  <polygon points="{pts(apex, mid, left)}" fill="#ffffff"/>\n'
            f'  <polygon points="{pts(apex, right, left)}" fill="none" stroke="#ffffff" stroke-width="9" stroke-linejoin="round"/>\n'
            '</svg>\n')


def render(source: str, w: int, h: int | None = None) -> Image.Image:
    data = resvg_py.svg_to_bytes(svg_string=source, width=w, height=h or w)
    return Image.open(io.BytesIO(bytes(data))).convert("RGBA")


def png(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def ico(source: str, sizes: tuple[int, ...]) -> bytes:
    buf = io.BytesIO()
    big = render(source, 256)
    big.save(buf, format="ICO", sizes=[(n, n) for n in sizes],
             append_images=[render(source, n) for n in sizes if n != 256])
    return buf.getvalue()


def icns(source: str) -> bytes:
    buf = io.BytesIO()
    render(source, 1024).save(buf, format="ICNS",
                              append_images=[render(source, n) for n in (16, 32, 64, 128, 256, 512)])
    return buf.getvalue()


def frames(count: int, size: int) -> list[Image.Image]:
    """The mark on a dark tile, its glow breathing over ``count`` frames (mascot stand-in)."""
    out = []
    for i in range(count):
        glow = 0.35 + 0.25 * math.sin(2 * math.pi * i / count)
        body = (f'\n  <defs><radialGradient id="r"><stop offset="0" stop-color="{CYAN}" stop-opacity="{glow:.3f}"/>'
                f'<stop offset="1" stop-color="{CYAN}" stop-opacity="0"/></radialGradient></defs>'
                f'\n  <circle cx="512" cy="560" r="420" fill="url(#r)"/>' + mark((112, 112, 800), dark=True, gid="g"))
        out.append(render(svg(body), size))
    return out


def icon_manifest() -> bytes:
    """The engine's Icon Composer manifest with the dark tile in every appearance: on a white
    tile a triangle reads as a warning sign, so cmdr's icon is dark in light mode too."""
    source = (ROOT / "vendor" / "engine" / "apps" / "desktop" / "assets" / "icon.icon" / "icon.json")
    data = json.loads(source.read_text(encoding="utf-8"))
    specs = data["fill-specializations"]  # upstream's (light + dark), or this function's own output
    dark_fill = next((spec["value"] for spec in specs if spec.get("appearance") == "dark"), specs[0]["value"])
    data["fill-specializations"] = [{"value": dark_fill}]
    for group in data["groups"]:
        for item in group["layers"]:
            if "image-name-specializations" in item:
                item["image-name-specializations"] = [{"value": "art-dark.png"}]
    return (json.dumps(data, indent=2) + "\n").encode()


def outputs() -> dict[str, bytes]:
    # One identity in both appearances (see icon_manifest): the dark tile everywhere.
    light = dark = tile(dark=True)
    mac_dark = tile(dark=True, mac=True)
    files: dict[str, bytes] = {
        "assets/icon-master.svg": light.encode(),
        "assets/icon-master-dark.svg": dark.encode(),
        "apps/desktop/assets/icon.png": png(render(light, 1024)),
        "apps/desktop/assets/icon-dark.png": png(render(dark, 1024)),
        "apps/desktop/assets/icon-mac.png": png(render(mac_dark, 1024)),
        "apps/desktop/assets/icon.ico": ico(light, (16, 24, 32, 48, 64, 128, 256)),
        "apps/desktop/assets/icon-dark.ico": ico(dark, (16, 24, 32, 48, 64, 128, 256)),
        "apps/desktop/assets/icon.icns": icns(mac_dark),
        "apps/desktop/assets/icon-dark.icns": icns(mac_dark),
        "apps/desktop/assets/icon.icon/icon.json": icon_manifest(),
        "apps/desktop/assets/icon.icon/Assets/art-light.png": png(render(layer(dark=True), 1024)),
        "apps/desktop/assets/icon.icon/Assets/art-dark.png": png(render(layer(dark=True), 1024)),
        "apps/desktop/assets/icon.icon/Assets/mono.png": png(render(layer(dark=True, mono=True), 1024)),
        "apps/desktop/packaging/dmg-volume.icns": icns(mac_dark),
        "assets/dmg-volume.png": png(render(mac_dark, 1024)),
        "apps/desktop/public/apple-touch-icon.png": png(render(light, 1024)),
        "apps/desktop/public/nous-girl.png": png(render(light, 256)),
        "apps/desktop/public/nous-girl-dark.png": png(render(dark, 256)),
        "apps/desktop/public/cmdr.png": png(render(dark, 1254)),
        "apps/desktop/src/assets/wing-engraved.png": png(render(banner(1440, 779), 1440, 779)),
        "web/public/favicon.ico": ico(dark, (16, 32, 48)),
        "apps/desktop/src/assets/catalog-wing-retro.svg": nav_glyph().encode(),
    }
    # Mascot stand-ins: 8 frames and the 8x9 sheet of 192x208 cells the old sprite used.
    cells = frames(8, 192)
    for i, frame in enumerate(frames(8, 512)):
        files[f"apps/desktop/public/cmdr-frames/cmdr-frame-{i}.png"] = png(frame)
    sheet = Image.new("RGBA", (8 * 192, 9 * 208), (0, 0, 0, 0))
    for row in range(9):
        for col in range(8):
            sheet.paste(cells[(row + col) % 8], (col * 192, row * 208 + 8))
    files["apps/desktop/public/cmdr-sprite.png"] = png(sheet)
    return files


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--preview", type=Path, help="write a few previews here instead of the overlay")
    args = parser.parse_args()
    if args.preview:
        args.preview.mkdir(parents=True, exist_ok=True)
        for name, source in {"tile-light": tile(dark=False), "tile-dark": tile(dark=True),
                             "mac-dark": tile(dark=True, mac=True)}.items():
            render(source, 512).save(args.preview / f"{name}.png")
        for n in (16, 32, 64):
            render(tile(dark=True, mac=True), n).resize((128, 128), Image.NEAREST).save(args.preview / f"mac-{n}.png")
        render(banner(1440, 779), 720, 390).save(args.preview / "banner.png")
        return 0
    for rel, data in outputs().items():
        target = OVERLAY / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    print(f"brand-icons: wrote {len(outputs())} files under {OVERLAY.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
