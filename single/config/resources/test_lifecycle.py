import json,os,runpy,sys,time,tempfile,unittest
from pathlib import Path
def module(name):return runpy.run_path(str(Path(__file__).with_name(name+'.py')))
class Lifecycle(unittest.TestCase):
 def test_receipt(self):
    check=module('image-recovery')['validate']
    q=dict(restoredId='abc',sha256='xyz',offsite='box')
    self.assertTrue(check(q,dict(q,verifiedAt=2),3))
    for entry in [dict(q,verifiedAt=5),dict(q,verifiedAt=-99999),dict(q,verifiedAt=2,offsite='other')]:
        self.assertFalse(check(q,entry,3))
 def test_closed(self):
    with tempfile.TemporaryDirectory() as d:
        root=Path(d);p=root/'old';p.mkdir(mode=0o700)
        mark=p/'.closed-for-retirement';mark.write_text('old')
        for x in [mark,p]:os.utime(x,(1,1))
        row=module('workspace-audit')['scan'](root)['rows'][0]
        self.assertEqual(row['classification'],'Closed')
        queue=root/'queue';queue.mkdir()
        f=module('retire-workspace')['handoff'];f.__globals__['QUEUE']=queue
        ticket=root/'one.ticket';ticket.write_text(json.dumps(dict(name='old',token=row['token'],at=time.time())))
        with mark.open():f(ticket,3)
        self.assertTrue(p.exists())
        f(ticket,3)
        self.assertTrue((queue/'old.ready').exists())
 def test_budget(self):
    with tempfile.TemporaryDirectory() as tmp:
        execute=module('build-budget')['execute']
        (Path(tmp)/'output').write_bytes(b'x'*10000)
        self.assertEqual(execute([sys.executable,'-c','pass'],tmp,1000000),0)
        self.assertEqual(execute([sys.executable,'-c','pass'],tmp,0),75)

class Recovery(unittest.TestCase):
 def test_retry(self):
    m=module('monitor');data=m['initial'](100)
    for i in range(4):m['retry_plan'](data,100)
    self.assertEqual(data['retryAt'],1300)
    self.assertEqual(data['history'][0]['kind'],'error')
    data['settings']['enabled']=False
    m['retry_plan'](data,300)
    self.assertEqual(data['deferredCount'],4)
