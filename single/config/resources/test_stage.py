import unittest,runpy,tempfile
from pathlib import Path
lib=runpy.run_path(str(Path(__file__).with_name('restore-stage.py')))
class Retirement(unittest.TestCase):
 def test_recover(self):
    with tempfile.TemporaryDirectory() as t:
        base=Path(t)/'people101'
        p=base/'stage/edge/staff/file'
        q=base/'repo/single/apps/staff/dist/file'
        for f in [p,q]:
            f.parent.mkdir(parents=True)
            f.write_bytes(b'build')
        scan=lib['lib']['scan']
        self.assertFalse(list(scan(base,{str(p)},0)))
        (base/'HOLD').touch()
        self.assertFalse(list(scan(base,set(),0)))
        (base/'HOLD').unlink()
        _,_,sha,_=next(scan(base,set(),0))
        journal=Path(t)/"journal"
        self.assertTrue(lib["lib"]["retire"](p,q,sha,p.stat(),journal))
        self.assertFalse(p.exists())
        self.assertIn(sha,journal.read_text())
        row=dict(path=str(p),source=str(q),sha256=sha)
        lib['restore'](row,Path(t))
        self.assertEqual(p.read_bytes(),q.read_bytes())
        q.write_bytes(b'changed')
        self.assertFalse(list(scan(base,set(),0)))
        with self.assertRaises(ValueError):lib['restore'](row,Path(t))
