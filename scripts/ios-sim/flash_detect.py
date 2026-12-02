"""
Module:   flash_detect
Purpose:  Find short flashes in a screen recording: a horizontal strip of the
          screen changes and comes back to what it was within a few frames
          (a band not painted, a white frame). Used on the iPhone Simulator
          recording of the weekly Safari run (MEH-4167) and on any recording.
Does NOT: judge animations that do not come back (a swipe, a scroll, a page
          change); those are not flashes. It reads pixels, not the DOM.
Related:  MEH-4161 (the header band on Back, found by hand in a recording).
History:  MEH-4167 (creation).
"""
import argparse
import json
import subprocess
import sys

WIDTH = 96          # frames are scaled to this width before comparing
BAND = 16           # rows per horizontal strip, after scaling
CHANGED = 10        # mean luma change (0-255) that counts as a change
SAME = 3            # max luma distance that counts as "back to before"


def ffmpeg_exe():
    try:
        import imageio_ffmpeg  # bundles a static ffmpeg on macOS and Linux
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        return "ffmpeg"


def probe(path):
    """Frame rate and size, from ffmpeg's own stream line."""
    err = subprocess.run([ffmpeg_exe(), "-i", path], capture_output=True, text=True).stderr
    for line in err.splitlines():
        if "Video:" in line:
            fps = None
            for part in line.split(","):
                part = part.strip()
                if part.endswith(" fps"):
                    fps = float(part.split()[0])
                if "x" in part and part.split()[0].replace("x", "").isdigit():
                    w, h = part.split()[0].split("x")
                    size = (int(w), int(h))
            return fps, size
    raise SystemExit(f"flash_detect: no video stream in {path}")


def frames(path, fps_out):
    """Gray frames scaled to WIDTH, resampled to a constant fps_out."""
    import numpy as np  # decoding only; the detection below is plain Python

    _, (w, h) = probe(path)
    height = int(round(h * WIDTH / w / 2)) * 2
    cmd = [ffmpeg_exe(), "-v", "error", "-i", path, "-vf",
           f"fps={fps_out},scale={WIDTH}:{height}", "-f", "rawvideo", "-pix_fmt", "gray", "-"]
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    n = len(raw) // (WIDTH * height)
    return np.frombuffer(raw, np.uint8)[: n * WIDTH * height].reshape(n, height, WIDTH).astype(np.int16)


def strips(a):
    """Mean luma of each BAND-row horizontal strip, per frame (list of lists)."""
    n, h, _ = a.shape
    k = h // BAND
    return a[:, : k * BAND, :].reshape(n, k, BAND, WIDTH).mean(axis=(2, 3)).tolist()


def find_flashes(a, fps, max_ms):
    return find_flashes_in_strips(strips(a), fps, max_ms)


def find_flashes_in_strips(b, fps, max_ms):
    """A flash: frame i differs from i-1 by CHANGED somewhere, and a frame
    within max_ms is back within SAME of frame i-1 everywhere. `b` is one list
    of strip means per frame. Returns time, length, and the changed rows as a
    0-1 fraction of the height."""
    n = len(b)
    k = len(b[0]) if n else 0
    max_frames = max(1, int(max_ms * fps / 1000))

    def dist(x, y):
        return [abs(p - q) for p, q in zip(x, y)]

    out, last = [], -99
    for i in range(1, n - 1):
        d = dist(b[i], b[i - 1])
        if max(d) < CHANGED:
            continue
        for j in range(1, max_frames + 1):
            if i + j >= n:
                break
            if max(dist(b[i + j], b[i - 1])) < SAME:
                if i - last > 3:
                    rows = [r for r, v in enumerate(d) if v >= CHANGED]
                    out.append({
                        "t": round(i / fps, 2),
                        "ms": round(j * 1000 / fps),
                        "top": round(rows[0] / k, 2),
                        "bottom": round((rows[-1] + 1) / k, 2),
                    })
                last = i
                break
    return out


def in_windows(t, windows):
    return any(a <= t <= b for a, b in windows)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("video")
    p.add_argument("--fps", type=float, default=60, help="resample rate (default 60)")
    p.add_argument("--max-ms", type=float, default=150, help="longest flash (default 150 ms)")
    p.add_argument("--window", action="append", default=[],
                   help="start:end seconds; only flashes inside count (repeatable)")
    p.add_argument("--json", help="write the findings here")
    args = p.parse_args()
    a = frames(args.video, args.fps)
    found = find_flashes(a, args.fps, args.max_ms)
    windows = [tuple(float(x) for x in w.split(":")) for w in args.window]
    counted = [f for f in found if not windows or in_windows(f["t"], windows)]
    print(f"flash_detect: {len(a)} frames at {args.fps:g} fps, {len(found)} flash(es), "
          f"{len(counted)} inside the windows")
    for f in counted:
        print(f"  {f['t']:7.2f}s  {f['ms']:4d} ms  rows {f['top']:.2f}-{f['bottom']:.2f} of the height")
    if args.json:
        with open(args.json, "w") as fh:
            json.dump({"frames": len(a), "all": found, "counted": counted}, fh, indent=1)
    if len(a) < args.fps:  # under a second of video: the run recorded nothing useful
        print("flash_detect: under one second of video — this run proves nothing", file=sys.stderr)
        return 2
    return 1 if counted else 0


if __name__ == "__main__":
    sys.exit(main())
