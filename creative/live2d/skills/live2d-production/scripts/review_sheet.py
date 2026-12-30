#!/usr/bin/env python3
"""Inspect one or two matched constant-rate renders without changing either input."""
import argparse
from fractions import Fraction
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory


def probe(path):
    if not path.is_file():
        raise ValueError(f"missing local render: {path}")
    cmd = ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
           "stream=width,height,avg_frame_rate:frame=best_effort_timestamp_time",
           "-of", "json", str(path.resolve())]
    report = json.loads(subprocess.check_output(cmd))
    stream = report["streams"][0]
    fps = Fraction(stream["avg_frame_rate"])
    stamps = [float(f["best_effort_timestamp_time"]) for f in report["frames"]]
    if not stamps or fps <= 0 or any(abs((t-stamps[0])*float(fps)-i) > .1 for i,t in enumerate(stamps)):
        raise ValueError(f"need constant frame rate and continuous timestamps: {path}")
    return stream["width"], stream["height"], fps, len(stamps)


def schedule(args, fps, count):
    if args.frames is not None:
        if args.view != "grid":
            raise ValueError("--view applies only to --cues")
        return [(i, "") for i in args.frames]
    plan = json.loads(args.cues.read_text(encoding="utf8"))
    if plan["frameOrigin"] != 0 or fps != plan["fps"] or count != plan["frames"]:
        raise ValueError(f"render must start at motion frame 0 and match cue fps/count, got {fps} fps, {count} frames")
    if args.view == "grid":
        grid = plan["grid"]
        return [(grid[key], key) for key in "UL U UR L C R DL D DR".split()]
    if args.view == "mid":
        return [(n, f"mid {i+1}") for i,n in enumerate(plan["transitions"])]
    if args.view=="tilt" and not any(h["roll"] for h in plan["holds"]):
        raise ValueError("no roll samples in this plan. Generate one with --z for --view tilt.")
    return [(p["frame"], p["view"] + {0:"", 1:" tilt R", -1:" tilt L"}[p["roll"]])
            for p in plan["holds"] if args.view=="holds" or p["roll"]]


def extract(path, folder, samples, crop, width, height):
    # Decode in source order. Map back to the requested order, including repeated frames.
    indices = sorted({n for n,label in samples})
    filters = ["select="+ "+".join(f"eq(n\\,{i})" for i in indices)]
    if crop:
        filters.extend(["format=rgb24", "crop="+":".join(map(str, [*crop[2:], *crop[:2]]))])
    filters.append(f"scale={width}:{height}:flags=lanczos")
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-n", "-noautorotate", "-i", str(path.resolve()),
                    "-map", "0:v:0", "-vf", ",".join(filters), "-fps_mode", "passthrough",
                    "-frames:v", str(len(indices)), "-start_number", "0", str(folder/"%03d.png")], check=True)
    return {idx:folder/f"{k:03d}.png" for k,idx in enumerate(indices)}


def sheet(args):
    from PIL import Image, ImageDraw, ImageFont
    paths = [args.render] + ([args.compare] if args.compare else [])
    w, h, fps, count = probe(paths[0])
    if len(paths) == 2 and probe(paths[1]) != (w,h,fps,count):
        raise ValueError("A/B dimensions, frame rates or lengths differ. Re-render on a common timeline.")
    samples = schedule(args, fps, count)
    if not 1 <= len(samples) <= 64 or any(type(i) is not int or not 0 <= i < count for i,_ in samples):
        raise ValueError(f"select 1–64 available frames from 0 to {count-1}")
    if args.crop:
        x,y,a,b = args.crop
        if x<0 or y<0 or a<1 or b<1 or x+a>w or y+b>h:
            raise ValueError("crop must be inside the source in pixels")
        w,h = a,b
    s = min(1, args.size/max(w,h))
    w,h = max(1,round(w*s)),max(1,round(h*s))
    columns = min(args.columns, len(samples))
    rows = (len(samples)+columns-1)//columns
    cell_w,cell_h = w*len(paths)+6,h+30
    if columns*rows*cell_w*cell_h > 64_000_000:
        raise ValueError("sheet too large. Use fewer frames or a smaller --size")
    with TemporaryDirectory() as tmp:
        mapping = []
        for j,path in enumerate(paths):
            folder = Path(tmp)/str(j)
            folder.mkdir()
            mapping.append(extract(path,folder,samples,args.crop,w,h))
        canvas = Image.new("RGB",(columns*cell_w,rows*cell_h),"#f4f1ee")
        draw = ImageDraw.Draw(canvas)
        font = ImageFont.load_default(size=14)
        for k,(n,label) in enumerate(samples):
            x,y = (k%columns)*cell_w+3, (k//columns)*cell_h+3
            for j, source in enumerate(mapping):
                with Image.open(source[n]) as frame:
                    canvas.paste(frame.convert("RGB"),(x+j*w,y+22))
                tag = ("AB"[j]+"  " if len(mapping)>1 else "") + f"#{n}  {label}"
                if draw.textlength(tag,font=font) > w:
                    raise ValueError("frame too narrow to label. Increase --size or use a wider crop.")
                draw.text((x+j*w+2,y+1),tag,font=font,fill="#312532")
        with args.out.open("xb") as dest:
            canvas.save(dest,format="PNG")
    print(f"Saved {len(samples)} positions, {fps} fps, zero-based. Verify pose and camera agreement separately.")


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("render", type=Path)
    p.add_argument("--compare", type=Path, help="optional second movie (B, right)")
    sel=p.add_mutually_exclusive_group(required=True)
    sel.add_argument("--cues",type=Path,help="cues.json from make_probe.py")
    sel.add_argument("--frames",type=int,nargs="+",help="frame numbers, first frame is zero")
    p.add_argument("--view",choices=("grid","holds","mid","tilt"),default="grid")
    p.add_argument("--crop",type=int,nargs=4,metavar=("X","Y","W","H"))
    p.add_argument("--size",type=int,default=360,help="max image side in pixels, 128–1600")
    p.add_argument("--columns",type=int,default=3)
    p.add_argument("--out",type=Path,required=True,help="new PNG path under an existing folder")
    a=p.parse_args()
    if not 128<=a.size<=1600 or not 1<=a.columns<=8 or a.out.suffix.lower()!=".png" or a.out.exists():
        p.error("provide --size 128..1600, --columns 1..8 and an unused .png output")
    try:
        sheet(a)
    except (OSError, ValueError, KeyError, IndexError, TypeError, ZeroDivisionError,
            subprocess.CalledProcessError, ImportError, OverflowError) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
