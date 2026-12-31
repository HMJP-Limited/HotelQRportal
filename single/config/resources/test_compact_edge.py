import runpy,unittest,json,tempfile
from pathlib import Path
retained=runpy.run_path(str(Path(__file__).with_name('compact-edge.py')))['retained']
class Compact(unittest.TestCase):
    def test_retain(self):
        with tempfile.TemporaryDirectory() as d:
            receipt=Path(d)/'receipt'
            data={f'/apps/{a}/dist/{f}':[1,'a'*64] for a in ('staff','superadmin') for f in ('index.html','assets/active.js')}
            receipt.write_text(json.dumps(['x',data]))
            self.assertEqual(len(retained([receipt,receipt])),2)
            bad=Path(d)/'bad'
            for key in ('active.js','../escape.js'):
                bad.write_text(json.dumps(['x',{**data,'/apps/staff/dist/assets/'+key:[1,'b'*64]}]))
                with self.assertRaises(ValueError):retained([receipt,bad])
            receipt.write_text('["x",{}]')
            with self.assertRaises(ValueError):retained([receipt])
