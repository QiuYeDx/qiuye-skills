"""Portable black-box tests. Fixtures simulate structure only. No character art or SDK required."""
from pathlib import Path
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
SKILL = HERE.parents[1]/"creative"/"live2d"/"skills"/"live2d-production"
SCRIPTS = SKILL/"scripts"


class Checks(unittest.TestCase):
    def setUp(self):
        area = tempfile.TemporaryDirectory()
        self.addCleanup(area.cleanup)
        self.work = Path(area.name)
        self.d = self.work/"Sample"
        self.d.mkdir()
        (self.d/"mesh.moc3").write_bytes(b"MOC3-header-only")
        (self.d/"a.png").write_bytes(b"\x89PNG\r\n\x1a\nheader-only")
        self.spec = {"Version":3, "FileReferences":{"Moc":"mesh.moc3","Textures":["a.png"]}}
        self.save("sample.model3.json", self.spec)

    def save(self,name,data):
        (self.d/name).write_text(json.dumps(data), encoding="utf8")

    def call(self,tool,*args, fail=False):
        script = HERE/"sync.py" if tool=="sync" else SCRIPTS/(tool+".py")
        p = subprocess.run([sys.executable, "-X", "utf8", str(script), *map(str,args)],cwd=self.work,
                           capture_output=True, text=True,encoding="utf8")
        self.assertEqual(p.returncode != 0, fail, p.stderr+p.stdout)
        self.assertNotIn("Traceback",p.stderr)
        return p.stderr+p.stdout

    def test_package(self):
        report=json.loads(self.call("check_model",self.d/"sample.model3.json"))
        self.assertEqual(report["filesReferenced"],3)
        self.assertFalse(report["displayParameters"])
        self.assertTrue(report["review"])
        z=self.work/"two.zip"
        with ZipFile(z,"x") as out:
            for folder in ("a","b"):
                for f in self.d.iterdir():
                    out.write(f,folder+"/"+f.name)
        self.assertIn("--entry",self.call("check_model",z,fail=True))
        self.assertEqual(json.loads(self.call("check_model",z,"--entry","b/sample.model3.json"))["textures"],1)

    def test_broken_refs(self):
        for filename,reason in [("missing.png","missing"),("A.png","case mismatch"),
                                ("../a.png","unsafe"),("D:/a.png","unsafe")]:
            self.spec["FileReferences"]["Textures"]=[filename]
            self.save("sample.model3.json", self.spec)
            self.assertIn(reason,self.call("check_model",self.d,fail=True))
        z=self.work/"bad.zip"
        with ZipFile(z,"x") as out:
            out.writestr("../outside","never extract")
        self.assertIn("unsafe",self.call("check_model",z,fail=True))
        self.assertFalse((self.work/"outside").exists())

    def test_foreign_axes(self):
        t=self.work/"new take"
        opts=[t,"--x",18,2,-21,"--x-id","Turn","--y",-8,-1,9,"--y-id","Nod","--fps",30]
        self.call("make_probe",*opts)
        cue=json.loads((t/"cues.json").read_bytes())
        clip=json.loads((t/"Review.motion3.json").read_bytes())
        self.assertEqual([c["Id"] for c in clip["Curves"]],["Turn","Nod"])
        self.assertEqual([c["Segments"][1] for c in clip["Curves"]],[2,-1])
        self.assertEqual([c["Segments"][-1] for c in clip["Curves"]],[2,-1])
        self.assertEqual(len(cue["grid"]),9)
        self.assertAlmostEqual(cue["frames"]/30,clip["Meta"]["Duration"],6)
        for view,x,y in [("UL",18,9),("C",2,-1),("DR",-21,-8)]:
            for c,expected in zip(clip["Curves"],(x,y)):
                s=c["Segments"]
                points=[s[:2]]+[s[i+1:i+3] for i in range(2,len(s),3)]
                capture=cue["grid"][view]/cue["fps"]
                self.assertEqual(max(p for p in points if p[0]<=capture)[1],expected)
                self.assertEqual(min(p for p in points if p[0]>=capture)[1],expected)
        self.call("make_probe",*opts,fail=True)
        self.assertEqual(json.loads((t/"Review.motion3.json").read_bytes()),clip)
        self.call("make_probe","bad","--x",1,0,9,"--y",-1,0,1,fail=True)
        self.call("make_probe","bad","--x",-1,0,1,"--y",-2,0,2,"--y-id","ParamAngleX",fail=True)
        self.assertFalse((self.work/"bad").exists())

    def test_profile_and_motion(self):
        t=self.work/"normal"
        self.call("make_probe",t,"--x",-10,0,10,"--y",-9,0,9,"--z",-8,0,8)
        cut=json.loads((t/"Review.motion3.json").read_bytes())
        self.assertEqual(cut["Meta"]["CurveCount"],3)
        self.save("Review.motion3.json",cut)
        self.save("profile.vtube.json",{"FileReferences":{"Model":"sample.model3.json","IdleAnimation":"Review.motion3.json"},
            "ParameterSettings":[{"OutputLive2D":"ParamAngleX"}],
            "Hotkeys":[{"File":"Review.motion3.json","Triggers":{"ScreenButton":0}}]})
        report=json.loads(self.call("check_model",self.d))
        self.assertIn("button 0",str(report["warnings"]))
        self.assertIn("idle and tracking",str(report["review"]))
        cut["Meta"]["TotalPointCount"]+=1
        self.save("Review.motion3.json",cut)
        self.assertIn("count mismatch",self.call("check_model",self.d,fail=True))
        cut["Curves"][0]["Segments"].pop()
        self.save("Review.motion3.json",cut)
        self.assertIn("truncated",self.call("check_model",self.d,fail=True))

    @unittest.skipUnless(shutil.which("git"),"requires Git")
    def test_sync(self):
        p=self.work/"example project"
        subprocess.run(["git","init","-q",p],check=True)
        def git(*args):
            subprocess.run(["git","-C",p,"-c","user.name=Test","-c","user.email=test@example.invalid",
                            "-c","commit.gpgsign=false",*args],check=True,capture_output=True)
        copy=p/".agents"/"skills"/SKILL.name
        self.call("sync",p,fail=True)
        self.assertFalse(copy.exists())
        self.call("sync",p,"--write")
        self.call("sync",p)
        f=copy/"SKILL.md"
        original=f.read_bytes()
        f.write_bytes(b"old draft\n")
        self.call("sync",p,"--write",fail=True)
        self.assertEqual(f.read_bytes(),b"old draft\n")
        git("add","--",".agents")
        git("commit","-q","-m","test")
        self.call("sync",p,"--write")
        self.assertEqual(f.read_bytes(),original)
        self.call("sync",p)
        f.write_bytes(b"unsaved\n")
        self.call("sync",p,"--write",fail=True)
        self.assertEqual(f.read_bytes(),b"unsaved\n")
        other=copy/"local-only.md"
        other.write_bytes(b"local")
        self.call("sync",p,"--write",fail=True)
        self.assertEqual(other.read_bytes(),b"local")

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"requires FFmpeg and ffprobe")
    def test_sheet(self):
        try:
            from PIL import Image
        except ImportError:
            self.skipTest("requires Pillow")
        # Two short lossless clips with opposite luminance order. Never use real footage.
        for name,levels in [("a.mkv",[5,90,240]),("b.mkv",[240,90,5])]:
            src=b"".join(bytes([level])*180*100 for level in levels)
            subprocess.run(["ffmpeg","-v","error","-f","rawvideo","-pix_fmt","gray","-s","180x100",
                            "-framerate","30","-i","pipe:0","-c:v","ffv1",str(self.work/name)],input=src,check=True)
        dest=self.work/"proof.png"
        cmd=["a.mkv","--compare","b.mkv","--frames",2,0,2,"--columns",1,"--out",dest]
        self.call("review_sheet",*cmd)
        with Image.open(dest) as pic:
            for row in range(3):
                y=75+130*row
                self.assertEqual(pic.getpixel((65,y))[0]>pic.getpixel((245,y))[0],row!=1)
        self.call("review_sheet",*cmd,fail=True)
        self.call("review_sheet","a.mkv","--frames",12,"--out","missing.png",fail=True)
        self.call("review_sheet","a.mkv","--frames",1,"--crop",10,10,180,100,"--out","bad.png",fail=True)
        self.call("make_probe","cue","--x",-1,0,1,"--y",-1,0,1)
        self.call("review_sheet","a.mkv","--cues","cue/cues.json","--out","mismatch.png",fail=True)


if __name__=="__main__":
    unittest.main(verbosity=2)
