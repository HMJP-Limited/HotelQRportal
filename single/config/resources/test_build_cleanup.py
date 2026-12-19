import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch
import fcntl
import build_cleanup as b


class Maintenance(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.root = Path(d.name)
        self.guard = self.root/'production-release.lock'
        self.guard.touch()
        self.one = self.root/'20261105-old'
        self.two = self.root/'20261106-old'
        self.out = self.root/'20261109-different'
        self.later = time.time() + 5*86400
        # Run against a disposable directory without any production cache references.
        patches = patch.multiple(b, ROOT=self.root, TMP=self.root/'tmp')
        patches.start()
        self.addCleanup(patches.stop)
        self.groups = ['builds','duplicates','development']

    def work(self, apply=True, groups=None):
        with patch.object(b.time, 'time', return_value=self.later):
            return b.scan(3, self.groups if groups is None else groups, apply)

    def put(self, rel, base=None, content=b'sample'):
        path = (base or self.one)/rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        return path

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_scoped_cleanup(self):
        tmp = 'source/single/apps/staff-native/android/app/build/intermediates/'
        dev = 'stage/single/.turbo/cache/'
        a=self.put(tmp+'one/x.o')
        c=self.put(dev+'0123456789abcdef.tar.zst')
        keep=[self.put(tmp+'active.dex'),self.put(tmp+'release.exe'),
              self.put(tmp+'held.so'),self.put(tmp+'recent.class'),
              self.put('artifacts/setup.exe'),self.put('build-edge/admin/signing.key'),
              self.put('20261218-rc21/'+tmp+'protected.dex',self.root),
              self.put('tmp/node-compile-cache/sample/123456ab',self.root)]
        self.put(tmp+'source/customer.pem')
        os.link(keep[2],self.root/'alias')
        os.utime(keep[3],(self.later,self.later))
        (c.parent/'link').symlink_to(self.root)
        (a.parent/'link.so').symlink_to(keep[0])
        with keep[0].open():
            self.assertEqual([x['files'] for x in self.work(False)],[1,0,2])
            self.assertTrue(a.exists() and c.exists())
            self.assertEqual(self.work(groups=['builds'])[0]['files'],1)
            self.assertFalse(a.exists())
            self.assertTrue(c.exists())
            self.assertEqual(self.work()[2]['files'],2)
            self.assertFalse(c.exists())
            self.assertTrue(all(f.exists() for f in keep[:-1]))

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_duplicates(self):
        name='build-edge/staff/assets/index-Ab12cd34.js'
        a=self.put(name, self.one, b'a'*5000)
        b2=self.put(name, self.two, b'a'*5000)
        c=self.put(name, self.out, b'b'*5000)
        self.assertEqual(self.work(False)[1]['files'],1)
        self.assertFalse(a.samefile(b2))
        self.assertEqual(self.work()[1]['files'],1)
        self.assertTrue(a.samefile(b2))
        self.assertFalse(a.samefile(c))
        self.assertEqual(c.read_bytes(),b'b'*5000)
        self.assertEqual(self.work()[1]['files'],0)

    def test_guards(self):
        with self.guard.open() as busy:
            fcntl.flock(busy, fcntl.LOCK_EX)
            with self.assertRaises(BlockingIOError):
                self.work()
        for days, groups in [(0, ['builds']), (200,['development']), (True,[]), (7,['/etc'])]:
            with self.assertRaises(ValueError):
                b.scan(days,groups,True)

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_scheduled_run_with_socket(self):
        import json
        import monitor as m
        import socketserver
        import threading
        first = self.put('source/single/apps/staff-native/android/app/build/intermediates/x.o')
        cached = self.put('v123/01234567',self.root/'tmp/node-compile-cache')
        excluded = self.put('source/single/apps/staff-native/android/app/build/outputs/release.apk')
        same='build-edge/superadmin/assets/widget-Dew923Q8.css'
        left=self.put(same,self.one,b'a'*9000)
        right=self.put(same,self.two,b'a'*9000)
        sock=str(self.root/'fixture.sock')
        class Worker(socketserver.StreamRequestHandler):
            def handle(self):
                req=json.loads(self.rfile.readline(1024))
                self.wfile.write(json.dumps(b.scan(**req)).encode()+b'\n')
        class Inline:
            def __init__(self,target,args=(),daemon=None):
                self.target,self.args=target,args
            def start(self):
                self.target(*self.args)
        now=int(self.later)
        state=m.initial(now)
        state['next']=now
        with socketserver.UnixStreamServer(sock,Worker) as server:
            thread=threading.Thread(target=server.serve_forever)
            thread.start()
            try:
                with patch.multiple(m, STATE=self.root/'state',WORKER=sock,CACHES={}), \
                        patch.object(m,'state',state,create=True), patch.object(m,'preview',[],create=True), \
                        patch.object(m.time,'time',return_value=self.later), patch.object(m,'disk',return_value={'percent':87}), \
                        patch.object(m.threading,'Thread',Inline):
                    m.due(now,94)
                    result=next(row for row in state['history'] if row['kind']=='cleanup')
                    self.assertEqual(result['actor'],'scheduler')
                    self.assertEqual([x['files'] for x in result['categories']],[1,1,1])
                    self.assertFalse(first.exists() or cached.exists())
                    self.assertTrue(excluded.exists() and left.samefile(right))
                    self.assertIsNone(state['pending'])
                    self.assertGreater(state['next'],now)
                    self.assertTrue(all(x['files']==0 for x in m.preview))
            finally:
                server.shutdown()
                thread.join()
