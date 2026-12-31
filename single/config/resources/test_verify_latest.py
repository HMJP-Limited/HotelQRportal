from contextlib import nullcontext
import hashlib
from pathlib import Path
import re
import runpy
from types import SimpleNamespace
from unittest import TestCase

verify = runpy.run_path(str(Path(__file__).with_name('verify-latest.py')))['verify']


class Readback(TestCase):
    def test_verify(self):
        data = b'backup'
        item = dict(name='archive', bytes=len(data), at='now', sha256=hashlib.sha256(data).hexdigest())
        db = SimpleNamespace(state=lambda: nullcontext(dict(copies=[item])), ARCHIVE=re.compile('archive'),
                             Storage=lambda folder: SimpleNamespace(run=lambda _: (folder/'check').write_bytes(data)))
        self.assertEqual(verify(db), ('now', 6))
        for key, value in [('name', '../archive'), ('bytes', 11), ('sha256', 'x')]:
            original = item[key]
            item[key] = value
            with self.assertRaises(ValueError):
                verify(db)
            item[key] = original
