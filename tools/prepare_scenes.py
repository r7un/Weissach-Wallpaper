#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Turn the source photographs into Weissach scenes.

Every photo goes through the same recipe, so fourteen photographers read as
one set: cut the car out, flatten it into cartoon tones with inked contours,
pull the background into motion streaks, match everything to one tonal curve,
then Atkinson-dither to four tones. Strongly coloured parts (calipers, light
bars, a yellow car) become a fifth "accent" ink. The result holds no colour of
its own: each pixel is an ink number, 0 to 4, and the wallpaper picks the inks.

  python3 -m pip install pillow numpy opencv-python-headless
  python3 tools/prepare_scenes.py path/to/source/photos

The car outlines are kept in tools/masks. Writes web/scenes.js. Needs a C compiler (`cc`).
"""
import base64, ctypes, io, json, pathlib, subprocess, sys, tempfile
import cv2, numpy as np
from PIL import Image, ImageCms, ImageOps

HERE = pathlib.Path(__file__).resolve().parent
SRC = pathlib.Path(sys.argv[1]).expanduser()
CFG = json.loads((HERE / "scenes.json").read_text())
W, H = CFG["size"]
NONE = 5   # nothing here: look through to the layer behind

lib_path = pathlib.Path(tempfile.mkdtemp()) / "dither.so"
subprocess.check_call(["cc", "-O3", "-shared", "-fPIC", "-o", str(lib_path), str(HERE / "dither.c")])
lib = ctypes.CDLL(str(lib_path))
F, U = np.ctypeslib.ndpointer(np.float32, flags="C"), np.ctypeslib.ndpointer(np.uint8, flags="C")
lib.atkinson.argtypes = [F, U, ctypes.c_int, ctypes.c_int, ctypes.c_int]


def dither(img, tones):
    out = np.zeros((H, W), np.uint8)
    lib.atkinson(np.ascontiguousarray(img, np.float32), out, W, H, tones)
    return out


def load(path):
    im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    icc = im.info.get("icc_profile")
    if icc:
        im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(icc)), ImageCms.createProfile("sRGB"))
    return np.asarray(im)


def streak(img, trail, length=190):
    """Motion blur that pulls the picture backwards, away from the car."""
    out, step = img.copy(), 1.0
    while step < length:
        if trail == "zoom":
            k = 1 + step / 420
            M = np.float32([[k, 0, W / 2 * (1 - k)], [0, k, H * 0.48 * (1 - k)]])
        else:
            t = np.deg2rad(trail)
            M = np.float32([[1, 0, step * np.cos(t)], [0, 1, step * np.sin(t)]])
        out = 0.5 * out + 0.5 * cv2.warpAffine(out, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        step *= 2
    return out


def grade(v, where, shares, strength):
    """The shared colour correction: pull a region towards one tonal curve."""
    px = v[where]
    ranks = np.searchsorted(np.sort(px), px, side="left") / max(len(px), 1)
    target = np.interp(ranks, np.cumsum([0] + shares), np.linspace(0, 1, len(shares) + 1))
    out = v.copy()
    out[where] = strength * target + (1 - strength) * px
    return out


def poster(v, tones, hard):
    """Flat areas of ink, with dots only where one tone turns into the next."""
    x = np.clip(v, 0, 1) * (tones - 1)
    f = np.floor(x)
    return np.clip((f + np.clip((x - f - 0.5) * hard + 0.5, 0, 1)) / (tones - 1), 0, 1)


def scene(s, photo):
    ph, pw = photo.shape[:2]
    x, y, w = s["crop"]
    cw = int(w * pw); ch = int(cw * H / W); x0 = int(x * pw); y0 = min(int(y * ph), ph - ch)
    assert x0 + cw <= pw and y0 >= 0, s["id"]
    im = cv2.resize(photo[y0:y0 + ch, x0:x0 + cw], (W, H), interpolation=cv2.INTER_AREA)

    # Spot colour: which parts take the accent ink.
    hsv = cv2.cvtColor(im.astype(np.float32) / 255, cv2.COLOR_RGB2HSV)
    hue, sat, val = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    a, b = s["hue"]
    inside = (hue >= a) & (hue <= b) if a < b else (hue >= a) | (hue <= b)
    accent = (inside * np.clip((sat - s["sat"]) / 0.12, 0, 1) * np.clip((val - 0.16) / 0.35, 0, 1)).astype(np.float32)
    accent = cv2.GaussianBlur(accent, (0, 0), 0.7)

    # Light: lift local contrast, then flatten into cartoon areas.
    lab = cv2.cvtColor(im, cv2.COLOR_RGB2LAB)
    raw = cv2.createCLAHE(2.6, (5, 4)).apply(lab[..., 0])
    raw = cv2.addWeighted(raw, 0.6, lab[..., 0], 0.4, 0)
    if s.get("calm"):   # wet paint: keep the shape, lose the raindrops
        raw = cv2.bilateralFilter(cv2.medianBlur(raw, 7), 9, 40, 5)
    flat = raw
    flat = cv2.medianBlur(flat, 5)
    for _ in range(5):
        flat = cv2.bilateralFilter(flat, 7, 28, 4)
    lo, hi = np.percentile(flat, [1.0, 99.5])
    flat = np.clip((flat.astype(np.float32) - lo) / (hi - lo), 0, 1)
    car = np.asarray(Image.open(HERE / "masks" / f'{s["id"]}.png').convert("L")) > 127

    # The car: one curve for every photo, solid tones, inked contours.
    v = poster(grade(flat, car, [0.40, 0.27, 0.20, 0.13], 0.62), 4, 2.4)
    r = raw.astype(np.float32) / 255
    line = cv2.GaussianBlur(r, (0, 0), 0.9) - 0.985 * cv2.GaussianBlur(r, (0, 0), 1.9)
    v = np.where(line < -0.016, 0, v).astype(np.float32)
    front = dither(v, 4)
    front[dither(np.clip(accent * 1.3, 0, 1), 2) == 1] = 4
    if "ink" in s:
        front[:] = s["ink"]
    front[~car] = NONE
    if s["keyline"]:   # like the edge of a sticker
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        c = car.astype(np.uint8)
        front[(cv2.dilate(c, k) - c) == 1] = 3

    # The world: abstracted into streaks, always quieter than the car. It is a
    # layer of its own, so it can rush past behind the car.
    world = cv2.GaussianBlur(flat, (0, 0), 1.5)
    world = cv2.GaussianBlur(streak(world, s["trail"]), (0, 0), 0.8)
    world = grade(world, np.ones_like(car), [0.44, 0.40, 0.16], 0.85) * 0.66
    back = dither(poster(world, 4, 1.5).astype(np.float32), 4)
    back[dither(np.clip(streak(accent, s["trail"], 330) * 2.2, 0, 0.8), 2) == 1] = 4
    return front, back


def encode(ink):
    p = Image.fromarray(ink, "P")
    p.putpalette(sum(([i * 51] * 3 for i in range(6)), []) + [0] * 30)
    buf = io.BytesIO(); p.save(buf, "PNG", bits=4, compress_level=9)
    return buf.getvalue()


if __name__ == "__main__":
    photos, rows, total = {}, [], 0
    for s in CFG["scenes"]:
        if s["file"] not in photos:
            photos[s["file"]] = load(SRC / s["file"])
        front, back = (encode(i) for i in scene(s, photos[s["file"]]))
        total += len(front) + len(back)
        uri = lambda b: "data:image/png;base64," + base64.b64encode(b).decode()
        rows.append(f'  {{id: {json.dumps(s["id"])}, trail: {json.dumps(s["trail"])},\n   front: "{uri(front)}",\n   back: "{uri(back)}"}}')
        print(f'{s["id"]:14} {(len(front) + len(back)) // 1024:4} KB')
        if len(sys.argv) > 2:
            pathlib.Path(sys.argv[2], s["id"] + ".front.png").write_bytes(front)
            pathlib.Path(sys.argv[2], s["id"] + ".back.png").write_bytes(back)
    (HERE.parent / "web" / "scenes.js").write_text(
        "/* Generated by tools/prepare_scenes.py. Derived from Unsplash photographs:\n"
        "   see docs/CREDITS.md. Not covered by the code licence. */\n"
        "window.WEISSACH_SCENES = [\n" + ",\n".join(rows) + "\n];\n")
    print("total", total // 1024, "KB")
