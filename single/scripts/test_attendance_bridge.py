import hashlib
import hmac
import io
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import attendance_bridge as bridge


class ExportTests(unittest.TestCase):
    def test_profiles(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'punch.csv'
            for model, headings in bridge.PROFILES.items():
                with self.subTest(model=model):
                    path.write_text(headings+'\nA,001,2026-01-01 09:00,IN,1,0\n')
                    events = bridge.read(path, model)
                    self.assertEqual(events['A'], [model, '001', '2026-01-01T09:00', 'IN', 0])
                    path.write_text(headings+'\nA,001,2026-01-01 09:00,IN,0,0\n')
                    with self.assertRaises(ValueError):
                        bridge.read(path, model)

    @patch.dict(os.environ, LADYLYNX_CLOCK_KEY='x'*32)
    @patch('urllib.request.build_opener')
    def test_sync(self, opener):
        db = sqlite3.connect(':memory:')
        events = {'A': ['UA760', '001', '2026-01-01T09:00', 'IN', 0]}
        args = (db, 'hotel', 'clock', 'Bar')
        bridge.enqueue(*args, events)
        with self.assertRaises(ValueError):
            bridge.enqueue(*args, {'A': ['UA760', '002', '2026-01-01T09:00', 'IN', 0]})
        relay = (db, 'hotel', 'clock', 'UA760', 'Bar', 'https://example.invalid')
        api = opener.return_value.open
        digest = hashlib.sha256(b'["hotel","clock","A"]').hexdigest()
        api.side_effect = [TimeoutError(), io.BytesIO(json.dumps({'id': digest}).encode())]
        with self.assertRaises(TimeoutError):
            bridge.send(*relay)
        bridge.send(*relay)
        row = json.loads(api.call_args.args[0].data)
        message = bridge.encode(['punch-v1','hotel','clock',row['timestamp'],'A',*events['A'],'Bar'])
        self.assertEqual(row['signature'], hmac.new(b'x'*32, message, 'sha256').hexdigest())
        bridge.enqueue(*args, events)
        bridge.send(*relay)
        self.assertEqual(api.call_count, 2)


if __name__ == '__main__':
    unittest.main()
