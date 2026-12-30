import os, runpy, tempfile, unittest
from pathlib import Path

compact = runpy.run_path(str(Path(__file__).with_name("compact-assets.py")))["compact"]

class Assets(unittest.TestCase):
    def test_preview_and_exclusions(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve()
            files=[]
            for name in ['first','second','different','protected','mounted']:
                f=root/name/'repo/single/apps/staff/dist/assets/chunk-abcdefgh.js'
                f.parent.mkdir(parents=True)
                f.write_bytes(b'a'*8192 if name!='different' else b'b'*8192)
                f.chmod(0o644)
                files.append(f)
            (root/'protected/HOLD').touch()
            mounts={root/'mounted'}
            a,b,c,d,e=files
            self.assertEqual(compact(root,mounts,True)[0],0)
            self.assertEqual(compact(root,mounts,False,0)[0],1)
            self.assertFalse(a.samefile(b))
            self.assertEqual(compact(root,mounts,True,0)[0],1)
            self.assertTrue(a.samefile(b))
            for other in [c,d,e]:self.assertFalse(a.samefile(other))
            self.assertEqual(compact(root,mounts,True,0)[0],0)

if __name__=='__main__': unittest.main()
