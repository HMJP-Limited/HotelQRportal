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
        for name, result in [("request_scan", []), ("refresh", None), ("disk", {"percent": 1})]:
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
        with patch.object(m,'available',return_value=90*2**30):m.due(self.now+60,79.8)
        self.assertEqual(m.state['history'][0]['kind'],'skipped')
        with patch.object(m,'start') as start:
            m.due(self.now+86400*3,80)
            m.due(self.now+86400*3,90)
            start.assert_called_once()

    def test_free_space_target(self):
        with patch.object(m,'available',return_value=60*2**30), patch.object(m,'start') as start:
            m.due(self.now+60,70)
            start.assert_called_once()
        for bad in (39,513,True,'40'):
            with self.assertRaises(ValueError):m.validate(dict(m.DEFAULT,targetGiB=bad))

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

    def test_emergencies_persist_and_escalate(self):
        now = self.now
        m.state['settings']['enabled'] = False
        with patch.object(m,'start') as start:
            m.emergency(now,89.999)
            start.assert_not_called()
            m.emergency(now,90)
            start.assert_called_once_with(now,False,'emergency-90')
            m.save(m.state)
            m.state=m.json.loads(m.STATE.read_text())
            m.emergency(now+1,94.99)
            self.assertEqual(start.call_count,1)
            m.emergency(now+2,95)
            start.assert_called_with(now+2,False,'emergency-95')
            m.emergency(now+3,96)
            m.emergency(now+4,91)
            self.assertEqual(start.call_count,2)
            m.state['pending']=now
            m.emergency(now+3602,99)
            self.assertEqual(start.call_count,2)
            m.state['pending']=None
            m.emergency(now+3602,95)
            self.assertEqual(start.call_count,3)

    def test_emergency_busy_retry(self):
        with patch.object(m,'inspect_files',side_effect=BlockingIOError),patch.object(m.time,'time',return_value=self.now):
            m.cleanup(False,'emergency-95')
        self.assertEqual(m.state['history'][0]['kind'],'deferred')
        with patch.object(m,'start') as start:
            m.emergency(self.now+299,96)
            start.assert_not_called()
            m.emergency(self.now+300,96)
            start.assert_called_once()

    def test_upgrade_and_switches(self):
        s=m.state['settings']
        for k in m.AUTOMATION:
            del s[k]
        s['buildDays']=8
        m.upgrade(m.state,self.now)
        m.upgrade(m.state,self.now)
        self.assertEqual(m.state['revision'],1)
        self.assertEqual(s['buildDays'],8)
        self.assertTrue(s['testing'] and s['postBuild'] and s['emergency90'] and s['emergency95'])
        for bad in [dict(idleMinutes=29),dict(idleMinutes=1441),dict(emergency95=1),dict(postBuild=None)]:
            with self.assertRaises(ValueError):
                m.validate(dict(s,**bad))
        s.update(emergency90=False,emergency95=False,postBuild=False)
        with patch.object(m,'start') as start,patch.object(m.threading,'Thread') as thread:
            m.emergency(self.now,98)
            m.post_build(self.now)
            start.assert_not_called()
            thread.assert_not_called()

    def test_idle_trigger(self):
        # Web compaction can run with all three older post-build groups off.
        m.state['settings'].update(testing=False, development=False, staging=False, duplicates=False, builds=True)
        class Inline:
            def __init__(self,target,daemon=None):
                self.start=target
        with patch.object(m.threading,'Thread',Inline),patch.object(m,'next_probe',0),patch.object(m,'start') as start:
            with patch.object(m,'inspect_files',return_value=[dict(files=1)]) as rows:
                m.post_build(self.now)
                m.post_build(self.now+1)
                rows.assert_called_once_with(m.state['settings'],idle=True)
                self.assertEqual(start.call_args.args[2],'post-build')
            with patch.object(m,'inspect_files',return_value=[]):
                m.post_build(self.now+300)
                start.assert_called_once()

    def test_release_upgrade(self):
        s=m.state['settings']
        del s['staging']
        s['duplicates']=False
        m.upgrade(m.state,self.now)
        self.assertFalse(s['staging'])
        self.assertEqual(m.state['revision'],1)
        with self.assertRaises(ValueError):
            m.validate(dict(s,staging='yes'))
        with patch.object(m,'request_scan',side_effect=OSError):
            rows=m.inspect_files(s,True)
            self.assertEqual(rows[-1]['skipped'],1)
            self.assertEqual(m.worker['status'],'unavailable')
        with patch.object(m,'request_scan',return_value=[{'files':0}]):
            m.inspect_files(s)
            self.assertEqual(m.worker['status'],'ready')
