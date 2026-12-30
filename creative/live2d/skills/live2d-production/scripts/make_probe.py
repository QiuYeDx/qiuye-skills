#!/usr/bin/env python3
"""Build a standalone Cubism linear-key test motion and a zero-based capture plan."""
import argparse
import json
from math import isfinite
from pathlib import Path

# Indices are positions on the screen, not the performer's anatomical sides.
POINTS = {
    "C": (0, 0), "L": (-1, 0), "R": (1, 0), "U": (0, 1), "D": (0, -1),
    "UL": (-1, 1), "UR": (1, 1), "DL": (-1, -1), "DR": (1, -1),
}
GRID = ("UL", "U", "UR", "L", "C", "R", "DL", "D", "DR")
# First two sweeps isolate axes. Bidirectional edges expose path-dependent defects.
SWEEP = "C L C R C U C D C L UL U UR R DR D DL L C R UR U UL L DL D DR R C".split()


def arguments():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path, help="new directory, outside the live model")
    for axis, param, labels in [
        ("x", "ParamAngleX", ("LEFT", "REST", "RIGHT")),
        ("y", "ParamAngleY", ("DOWN", "REST", "UP")),
        ("z", "ParamAngleZ", ("TILT_L", "REST", "TILT_R")),
    ]:
        p.add_argument("--"+axis, type=float, nargs=3, required=axis != "z", metavar=labels,
                       help="model values for these screen directions")
        p.add_argument("--"+axis+"-id", default=param, help="parameter ID")
    p.add_argument("--fps", type=int, default=60, choices=(24, 25, 30, 48, 50, 60, 90, 120))
    p.add_argument("--move", type=float, default=.55, help="seconds per transition (0.1 to 4)")
    p.add_argument("--hold", type=float, default=.35, help="seconds per hold (0.1 to 4)")
    args = p.parse_args()
    if not all(.1 <= t <= 4 for t in [args.move, args.hold]):
        p.error("use finite durations from 0.1 to 4 seconds")
    ids = []
    for name in ("x", "y", "z"):
        values = getattr(args, name)
        if values is None:
            continue
        ident = getattr(args, name+"_id")
        if not ident.strip() or ident in ids:
            p.error("use distinct, nonempty parameter IDs")
        ids.append(ident)
        a, b, c = values
        if not (all(map(isfinite, values)) and (a < b < c or c < b < a)):
            p.error(f"--{name} needs finite endpoints with the rest value strictly between them")
    return args


def build(args):
    fps = args.fps
    hold, move = round(args.hold*fps), round(args.move*fps)
    axes = [(args.x_id, args.x), (args.y_id, args.y)]
    # Reuse the same corner with/without roll. X, Y stay at the corner while Z changes.
    path = [(point, 0) for point in SWEEP]
    if args.z:
        axes.append((args.z_id, args.z))
        for corner, roll in (("DL", -1), ("UR", 1), ("DR", 1), ("UL", -1)):
            path.extend([(corner, 0), (corner, roll), (corner, 0), ("C", 0)])

    poses, takes, first, between = [], [], {}, []
    previous = None
    for point, roll in path:
        indices = (*POINTS[point], roll)
        target = [values[index+1] for (_, values), index in zip(axes, indices)]
        if previous is not None:
            # Sample on frame times so the transition midpoint is inspectable.
            between.append(len(poses)-1+move//2)
            for i in range(1, move):
                t = i/move
                h = t*t*t*(10+t*(-15+6*t))
                poses.append([a*(1-h)+b*h for a, b in zip(previous, target)])
        sample = len(poses)+hold//2
        if not roll:
            first.setdefault(point, sample)
        takes.append({"view": point, "roll": roll, "frame": sample,
                      "time": round(sample/fps, 7), "values": target})
        poses.extend([target]*hold)
        previous = target

    # Duration excludes the duplicate end key. Use a final hold, do not require looping.
    poses.append(poses[-1])
    frames = len(poses)-1
    curves = []
    for j, (ident, _) in enumerate(axes):
        segments = [0, poses[0][j]]
        for i in range(1, frames+1):
            if i < frames and poses[i-1][j] == poses[i][j] == poses[i+1][j]:
                continue
            segments.extend([0, round(i/fps, 7), round(poses[i][j], 8)])
        curves.append({"Target": "Parameter", "Id": ident, "Segments": segments})
    count = sum((len(c["Segments"])-2)//3 for c in curves)
    motion = {"Version": 3, "Meta": {
        "Duration": round(frames/fps, 7), "Fps": fps, "Loop": False, "AreBeziersRestricted": True,
        "CurveCount": len(curves), "TotalSegmentCount": count, "TotalPointCount": count+len(curves),
        "UserDataCount": 0, "TotalUserDataSize": 0,
    }, "Curves": curves, "UserData": []}
    plan = {"fps": fps, "frames": frames, "parameters": dict(axes), "frameOrigin": 0,
            "grid": {p:first[p] for p in GRID}, "transitions": between, "holds": takes}
    return motion, plan


def main():
    args = arguments()
    motion, plan = build(args)
    try:
        args.folder.mkdir(parents=True, exist_ok=False)
        for stem, data in [("Review.motion3.json", motion), ("cues.json", plan)]:
            with (args.folder/stem).open("x", encoding="utf-8", newline="\n") as f:
                json.dump(data, f, allow_nan=False, ensure_ascii=False, indent=2 if stem=="cues.json" else None)
                f.write("\n")
    except OSError as e:
        raise SystemExit(str(e))
    print(f"{plan['frames']} frames at {args.fps} fps. Render from t=0 in a test copy.")
    print("Grid:", plan["grid"])


if __name__ == "__main__":
    main()
