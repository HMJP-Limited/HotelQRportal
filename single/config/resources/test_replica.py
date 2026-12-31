import unittest, hashlib, tempfile,datetime,contextlib,re
from types import SimpleNamespace
from pathlib import Path
from unittest.mock import Mock
from replica import mirror

class TestMirror(unittest.TestCase):
 def test_validation(self):
    payload=b'ciphertext'
    item=dict(name='backup.age',bytes=len(payload),sha256=hashlib.sha256(payload).hexdigest())
    db=SimpleNamespace(ARCHIVE=re.compile('backup.age'),now=datetime.datetime.now,state=lambda:contextlib.nullcontext(dict(copies=[item])))
    transfer=Mock()
    manager={'load':lambda:{'replica':'test','providers':{}},'transfer':transfer}
    with tempfile.TemporaryDirectory() as t:
        root=Path(t)
        with self.assertRaises(RuntimeError):mirror(db,manager,root)
        manager['load']=lambda:{'replica':'test','providers':{'hetzner-object':{'tested':True}}}
        for blob in (b'broken',payload):
            db.Storage=lambda d:SimpleNamespace(run=lambda cmd:(d/'copy').write_bytes(blob))
            if blob!=payload:
                with self.assertRaises(RuntimeError):mirror(db,manager,root)
                transfer.assert_not_called()
            else:
                self.assertEqual(mirror(db,manager,root),'backup.age')
                self.assertEqual(mirror(db,manager,root),'current')
                transfer.assert_called_once()
