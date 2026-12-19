import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch
from datetime import datetime
import monitor as m


class Tests(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.root = Path(d.name)
        self.base = self.root/'cache'
        self.base.mkdir()
        for name, result in [("build_scan", []), ("refresh", None), ("disk", {"percent": 1})]:
            stub = patch.object(m, name, return_value=result)
            stub.start()
            self.addCleanup(stub.stop)
        self.now = int(datetime(2026,12,18,3,44,tzinfo=m.ZONE).timestamp())
        patches = patch.multiple(m, STATE=self.root/'state', CACHES={'test':(str(self.base),'.json')})
        patches.start()
        self.addCleanup(patches.stop)
        m.state = m.initial(self.now)
        m.preview = []
        m.current = {}

    def test_alerts(self):
        for t, pct in enumerate([79.9,80,81,89.99,90,90,95,96,94,83,79,79]):
            m.evaluate(m.state,pct,self.now+t)
        self.assertEqual([x['level'] for x in reversed(m.state['history'])],[80,90,95,90,80,0])
        m.save(m.state)
        self.assertEqual(m.json.loads(m.STATE.read_text()),m.state)

    def test_times(self):
        self.assertEqual(m.state['next'],self.now+60)
        self.assertEqual(m.next_run(dict(m.DEFAULT,frequency='weekly',weekday=0),self.now),self.now+60+86400*3)
        self.assertIsNone(m.next_run(dict(m.DEFAULT,enabled=False),self.now))

    def test_skipped_and_overdue(self):
        m.due(self.now+60,79.8)
        self.assertEqual(m.state['history'][0]['kind'],'skipped')
        with patch.object(m,'start') as start:
            m.due(self.now+86400*3,80)
            m.due(self.now+86400*3,90)
            start.assert_called_once()

    def test_cleanup(self):
        def old(p):
            p.write_text("test")
            os.utime(p,(1,1))
        old(self.base/'old.json')
        old(self.base/'pos.exe')
        old(self.root/'backup.json')
        (self.base/'recent.json').write_text('test')
        (self.base/'link.json').symlink_to(self.root/'backup.json')
        (self.base/'dir').symlink_to(self.root)
        os.link(self.root/'backup.json', self.base/'hard.json')
        self.assertEqual(m.scan(30)[0]['files'],1)
        self.assertTrue((self.base/'old.json').exists())
        m.cleanup(True,'scheduler')
        self.assertEqual(m.state['history'][0]['kind'],'cleanup')
        self.assertFalse((self.base/'old.json').exists())
        for name in ['pos.exe','recent.json','link.json','hard.json']:
            self.assertTrue((self.base/name).exists())
        self.assertTrue((self.root/'backup.json').exists())

    def test_validation(self):
        for bad in [dict(days=0),dict(enabled='yes'),dict(path='/'),dict(time='25:00'),dict(minimum=20)]:
            with self.assertRaises(ValueError):
                m.validate(dict(m.DEFAULT,**bad))
        m.command(dict(action='save',revision=0,settings=m.DEFAULT),'user')
        for change in [dict(action='save',revision=0,settings=m.DEFAULT),dict(action='run',revision=1),dict(action='delete',revision=1)]:
            with self.assertRaises(ValueError):
                m.command(change,'user')
        m.state['pending']=self.now
        with self.assertRaises(ValueError):
            m.command(dict(action='run',revision=1,confirm=True),'user')
