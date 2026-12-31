import tempfile,unittest
from vault import Path,recover,archive,digest

class Vault(unittest.TestCase):
    def test_delta(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            base=root/'prior'
            src=root/'next'
            base.write_bytes(b'a'*1048576+b'b')
            src.write_bytes(b'a'*1048576+b'c')
            archive(root,base,'standard',2000000)
            report=archive(root,src,'standard',2000000)
            self.assertEqual(report['newBytes'],1)
            out=root/'out'
            self.assertEqual(recover(root/'standard',report['sha256'],out,base),1048576)
            self.assertEqual(src.read_bytes(),out.read_bytes())
            (root/'standard'/digest(b'c')).write_bytes(b'd')
            with self.assertRaises(IOError): recover(root/'standard',report['sha256'],root/'bad')
            self.assertFalse((root/'bad').exists())
            with self.assertRaises(IOError): archive(root,src,'other',3)
