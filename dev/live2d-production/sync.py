#!/usr/bin/env python3
"""Check the installed project copy. Only --write copies from this repository."""
import argparse
from hashlib import sha256
from pathlib import Path
import shutil
import subprocess
import sys

NAME = "live2d-production"
SOURCE = Path(__file__).resolve().parents[2]/"creative"/"live2d"/"skills"/NAME
REL = Path(".agents")/"skills"/NAME


def linked(p):
    return p.is_symlink() or bool(getattr(p.lstat(), "st_file_attributes", 0) & 0x400)


def inventory(root):
    if not root.exists():
        return {}
    if not root.is_dir() or linked(root):
        raise ValueError(f"expected a real directory: {root}")
    result = {}
    for f in sorted(root.iterdir()):
        if linked(f):
            raise ValueError(f"refusing linked path: {f}")
        if f.name=="__pycache__" or f.suffix==".pyc":
            continue
        if f.is_dir():
            result.update({f.name+"/"+k:v for k,v in inventory(f).items()})
        elif f.is_file():
            result[f.name]=sha256(f.read_bytes()).hexdigest()
        else:
            raise ValueError(f"unexpected entry: {f}")
    return result


def check_clean(project, changed):
    # Never replace an uncommitted local variant. New files are created with xb.
    for name in changed:
        file = (REL/name).as_posix()
        git = ["git","-C",str(project)]
        subprocess.run(git+["ls-files","--error-unmatch","--",file],check=True,
                       stdout=subprocess.DEVNULL)
        subprocess.run(git+["diff","--quiet","HEAD","--",file],check=True)


def sync(project, write):
    project = project.resolve(strict=True)
    if not (project/".git").exists():
        raise ValueError("pass a project Git root")
    target = project/REL
    for component in (project/".agents",project/".agents"/"skills",target):
        if component.is_symlink() or (component.exists() and (linked(component) or not component.is_dir())):
            raise ValueError(f"refusing indirect destination: {component}")
    if target.resolve()==SOURCE:
        raise ValueError("same source and destination")
    wanted, actual=inventory(SOURCE),inventory(target)
    if "SKILL.md" not in wanted or "agents/openai.yaml" not in wanted:
        raise ValueError("source is incomplete")
    if any(f.split("/")[0] not in {"SKILL.md","agents","references","scripts","assets","cases"}
           or any(part.startswith(".") for part in f.split("/")) for f in wanted):
        raise ValueError("review unexpected files in the source skill")
    extra = sorted(actual.keys()-wanted.keys())
    changed = sorted(k for k in wanted if k in actual and wanted[k]!=actual[k])
    missing = sorted(wanted.keys()-actual.keys())
    for status, names in [("extra",extra),("different",changed),("missing",missing)]:
        for f in names:
            print(status, f)
    if wanted!=actual and not write:
        return 1
    if extra:
        raise ValueError("review target-only files manually, nothing deleted")
    if changed:
        check_clean(project,changed)
    if missing or changed:
        for name in missing+changed:
            src, dst = SOURCE/name, target/name
            dst.parent.mkdir(parents=True,exist_ok=True)
            if name in changed and sha256(dst.read_bytes()).hexdigest()!=actual[name]:
                raise ValueError(f"destination changed during sync: {name}")
            with src.open("rb") as f, dst.open("wb" if name in changed else "xb") as out:
                shutil.copyfileobj(f,out)
        if inventory(target)!=wanted:
            raise ValueError("post-copy mismatch")
    print(f"{NAME}: {len(wanted)} files identical")
    return 0


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project",type=Path,help="Git root of the recipient project")
    parser.add_argument("--write",action="store_true",help="copy into its .agents/skills/live2d-production")
    args=parser.parse_args()
    try:
        sys.exit(sync(args.project,args.write))
    except subprocess.CalledProcessError:
        sys.exit("Local file not tracked or has changes. Reconcile before updating.")
    except (OSError,ValueError) as exc:
        sys.exit(str(exc))
