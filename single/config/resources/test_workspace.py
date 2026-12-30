import os,runpy,tempfile,unittest
from pathlib import Path
scan=runpy.run_path(str(Path(__file__).with_name('workspace-audit.py')))['scan']
class Audit(unittest.TestCase):
 def test_duplicate(self):
    with tempfile.TemporaryDirectory() as folder:
        base=Path(folder)
        for name in ['a','b']:
            (base/name).mkdir()
            (base/name/'pnpm-lock.yaml').write_text('sample')
        os.link(base/'a/pnpm-lock.yaml',base/'b/payload')
        (base/'b/link').symlink_to(base/'a')
        report=scan(base)
        self.assertEqual(report['duplicates'],[['a','b']])
        self.assertEqual(len(report['rows']),2)
        self.assertGreater(sum(x['shared'] for x in report['rows']),0)
