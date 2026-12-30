#!/usr/bin/env python3
"""Static Cubism package preflight. No extraction, network or model execution."""
import argparse
from collections import Counter
from contextlib import contextmanager
import json
from math import isfinite
from pathlib import Path, PurePosixPath
import stat
import sys
from zlib import error as ZlibError
from zipfile import BadZipFile, ZipFile


def require(test, message):
    if not test:
        raise ValueError(message)


def logical(name):
    require(isinstance(name, str) and name.strip(), "empty or invalid file name")
    parts = name.replace("\\", "/").split("/")
    require(not any(p in ("..", "") or ":" in p for p in parts), f"unsafe or non-portable path: {name}")
    path = PurePosixPath(*parts)
    require(str(path) != ".", f"missing file name: {name}")
    return path.as_posix()


@contextmanager
def open_package(path):
    # Compare exact names even on a case-insensitive filesystem.
    if path.suffix.lower()==".zip" and path.is_file():
        with ZipFile(path) as z:
            files = {}
            for info in z.infolist():
                if info.is_dir():
                    continue
                key = logical(info.filename)
                require(key not in files, f"duplicate ZIP entry: {key}")
                require(not stat.S_ISLNK(info.external_attr >> 16), f"symlink in ZIP: {key}")
                files[key] = info
            yield files, lambda name:z.open(files[name])
        return
    root = path if path.is_dir() else path.parent
    require(root.is_dir(), f"missing directory: {root}")
    root = root.resolve()
    files = {}
    for f in root.rglob("*"):
        if f.is_file() and not f.is_symlink() and f.resolve().is_relative_to(root):
            files[f.relative_to(root).as_posix()] = f
    yield files, lambda name:files[name].open("rb")


def load_json(file, get):
    with get(file) as stream:
        raw = stream.read(64*1024*1024+1)
    require(len(raw)<=64*1024*1024, f"{file}: JSON exceeds this checker's 64 MiB limit")
    try:
        doc = json.loads(raw)
    except (ValueError, UnicodeError) as exc:
        raise ValueError(f"{file}: {exc}") from exc
    require(isinstance(doc,dict), f"{file}: expected JSON object")
    return doc


def check_motion(name, obj):
    meta, curves = obj["Meta"], obj["Curves"]
    require(meta["CurveCount"]==len(curves), f"{name}: CurveCount mismatch")
    require(meta["Duration"]>0 and isfinite(meta["Duration"]), f"{name}: invalid duration")
    ids, total, points = set(), 0, 0
    for c in curves:
        s = c["Segments"]
        label = f"{name} / {c['Id']}"
        require(len(s)>=2 and all(isinstance(x,(int,float)) and isfinite(x) for x in s), f"{label}: invalid samples")
        if c["Target"]=="Parameter":
            ids.add(c["Id"])
        i, t = 2, s[0]
        points += 1
        while i<len(s):
            code = s[i]
            require(code in (0,1,2,3), f"{label}: unknown segment at {i}")
            step = 7 if code==1 else 3
            require(i+step<=len(s), f"{label}: truncated segment at {i}")
            end = s[i+step-2]
            require(end>=t, f"{label}: time runs backwards at {i}")
            t, i = end, i+step
            total += 1
            points += step//2
    require((total,points)==(meta["TotalSegmentCount"],meta["TotalPointCount"]),
            f"{name}: segment or point count mismatch")
    return ids


def audit(path, entry=None):
    warnings, notes = [], []
    with open_package(path) as (files, get):
        if path.is_file() and path.name.endswith(".model3.json"):
            entry = path.name
        names = sorted(n for n in files if n.endswith(".model3.json"))
        if entry is None:
            require(len(names)==1,f"select one .model3.json with --entry, found {names[:10]}")
            entry = names[0]
        require(entry in names, f"model entry not found: {entry}")
        parent = PurePosixPath(entry).parent
        scope = {str(PurePosixPath(n).relative_to(parent)):n for n in files
                 if PurePosixPath(n).is_relative_to(parent)}
        if len(set(n.casefold() for n in scope))!=len(scope):
            warnings.append("File names collide ignoring case. Check on a clean target filesystem.")
        used = {entry}
        def ref(n):
            rel = logical(n)
            if rel not in scope:
                alike = next((a for a in scope if a.casefold()==rel.casefold()), None)
                raise ValueError(f"{entry}: missing {rel}"+(f" (case mismatch: {alike})" if alike else ""))
            used.add(scope[rel])
            return scope[rel]
        def doc(n):
            return load_json(ref(n),get)
        def signature(n, magic):
            with get(ref(n)) as f:
                require(f.read(len(magic))==magic,f"{n}: wrong or empty header")

        spec = load_json(entry,get)
        refs = spec["FileReferences"]
        if "Physics" not in refs and any(n.endswith(".physics3.json") for n in scope):
            warnings.append("Physics file present but not registered in this model entry.")
        if "DisplayInfo" not in refs and any(n.endswith(".cdi3.json") for n in scope):
            notes.append("Display data present but not registered in this model entry.")
        signature(refs["Moc"],b"MOC3")
        require(isinstance(refs["Textures"],list) and refs["Textures"],"missing texture list")
        for tex in refs["Textures"]:
            signature(tex,b"\x89PNG\r\n\x1a\n")
        for k in ("Pose","UserData"):
            if k in refs:
                doc(refs[k])
        known = set()
        if "DisplayInfo" in refs:
            known.update(row["Id"] for row in doc(refs["DisplayInfo"]).get("Parameters",[]))
        physics, inputs, expression_ids, all_ids = set(), set(), set(), set()
        groups = doc(refs["Physics"])["PhysicsSettings"] if "Physics" in refs else []
        for g in groups:
            inputs.update(row["Source"]["Id"] for row in g["Input"])
            physics.update(row["Destination"]["Id"] for row in g["Output"])
        expressions = refs.get("Expressions",[])
        for e in expressions:
            expression_ids.update(p["Id"] for p in doc(e["File"])["Parameters"])
        animations = {}
        def motion(file):
            if file not in animations:
                animations[file] = check_motion(file,doc(file))
            return animations[file]
        idle = set()
        for group, clips in refs.get("Motions",{}).items():
            for m in clips:
                ids = motion(m["File"])
                if group.casefold()=="idle":
                    idle.update(ids)
                if m.get("Sound"):
                    ref(m["Sound"])
        declared = len(animations)
        for g in spec.get("Groups",[]):
            if g.get("Target")=="Parameter":
                all_ids.update(g["Ids"])

        profiles = [n for n in scope if "/" not in n and n.endswith(".vtube.json")]
        vts, tracking = [], set()
        for cfg in profiles:
            v = doc(cfg)
            lookup = v.get("FileReferences",{})
            if not lookup.get("Model"):
                warnings.append(f"{cfg}: no model specified in FileReferences")
                continue
            if logical(lookup["Model"])!=PurePosixPath(entry).name:
                warnings.append(f"{cfg}: points to another model, skipped")
                continue
            def local(name):
                # VTS often stores motion basenames. Report ambiguity rather than guessing.
                normalized = logical(name)
                if normalized in scope:
                    return normalized
                candidates = [n for n in scope if n.endswith("/"+normalized)]
                require(len(candidates)==1, f"{cfg}: missing or ambiguous resource {normalized}")
                return candidates[0]
            if lookup.get("Icon"):
                ref(local(lookup["Icon"]))
            if lookup.get("IdleAnimation"):
                idle = set(motion(local(lookup["IdleAnimation"])))
            if lookup.get("IdleAnimationWhenTrackingLost"):
                motion(local(lookup["IdleAnimationWhenTrackingLost"]))
            buttons = []
            for h in v.get("Hotkeys",[]):
                if not h.get("IsActive",True):
                    continue
                button = h.get("Triggers",{}).get("ScreenButton",-1)
                if button != -1:
                    if type(button) is not int or not 1<=button<=8:
                        warnings.append(f"{cfg}: unexpected screen button {button} for {h.get('Name')}")
                    else:
                        buttons.append(button)
                filename = h.get("File") or ""
                if filename.endswith(".motion3.json"):
                    motion(local(filename))
                elif filename.endswith(".exp3.json"):
                    efile=local(filename)
                    expression_ids.update(p["Id"] for p in doc(efile)["Parameters"])
            for number, count in Counter(buttons).items():
                if count>1:
                    warnings.append(f"{cfg}: {count} actions on button {number}, confirm intent")
            mapped = [r["OutputLive2D"] for r in v.get("ParameterSettings",[]) if r.get("OutputLive2D")]
            for output,count in Counter(mapped).items():
                if count>1:
                    warnings.append(f"{cfg}: {count} mappings for {output}")
            tracking.update(mapped)
            vts.append({"config":cfg, "mappings":len(mapped), "buttons":sorted(buttons)})
        if len(vts)>1:
            warnings.append("Multiple VTS profiles found. Check each one separately.")
        for label,overlap in [("idle and tracking",idle & tracking),
                              ("physics outputs and tracking",physics & tracking),
                              ("expressions and tracking",expression_ids & tracking)]:
            if overlap:
                notes.append(f"Review ownership at playback and release ({label}): {', '.join(sorted(overlap))}")
        for ids in animations.values():
            all_ids.update(ids)
        all_ids |= inputs | physics | tracking | expression_ids
        if known and all_ids-known:
            warnings.append("Not listed in optional display data. Verify against the runtime: "
                            +", ".join(sorted(all_ids-known)))
        if not known:
            notes.append("No display parameter list. Read actual parameter IDs and ranges from the model.")
        return {"model":entry,"filesReferenced":len(used),"textures":len(refs["Textures"]),
                "displayParameters":len(known),"physicsGroups":len(groups),"expressions":len(expressions),
                "registeredMotions":declared,"checkedMotions":len(animations),"profiles":vts,
                "warnings":warnings,"review":notes,
                "scope":"Static references and curve structure only. No runtime, art or tracking verdict."}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("source",type=Path,help=".model3.json, model directory, or ZIP")
    p.add_argument("--entry",help="exact model path inside the ZIP or directory")
    args=p.parse_args()
    try:
        require(args.source.exists(),f"missing input: {args.source}")
        require(args.source.is_dir() or args.source.name.lower().endswith((".model3.json",".zip")),
                "supply a model entry, directory or ZIP")
        result=audit(args.source,args.entry)
    except (ValueError, TypeError, AttributeError, KeyError, IndexError, BadZipFile, RuntimeError,
            OSError, ArithmeticError, ZlibError, EOFError) as exc:
        print(f"ERROR {type(exc).__name__}: {exc}",file=sys.stderr)
        return 1
    print(json.dumps(result,ensure_ascii=False,indent=2))
    return 0


if __name__=="__main__":
    sys.exit(main())
