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
        self.public = self.root/'published'
        self.public.mkdir()
        self.one = self.root/'20261105-old'
        self.two = self.root/'20261106-old'
        self.out = self.root/'20261109-different'
        self.later = time.time() + 5*86400
        # Run against a disposable directory without any production cache references.
        patches = patch.multiple(b, ROOT=self.root, PUBLISHED=self.public, TMP=self.root/'tmp', building=lambda:False)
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

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_generated_build_paths(self):
        module = 'source/single/node_modules/.pnpm/expo-sqlite@1.2/node_modules/expo-sqlite/android/'
        obj = self.put(module+'build/intermediates/cxx/obj/test.o')
        binary = self.put(module+'libs/test.so')
        cache = self.put('guest/source/single/apps/guest/.next/cache/webpack/client/0.pack')
        asset = 'assets/index-Ab12cd34.js.map'
        data = b'q'*6000
        a = self.put('rollout/edge/staff/'+asset,self.one,data)
        named = self.root/'ui-updates70'
        other = self.put('repo/single/apps/staff/dist/'+asset,named,data)
        held = self.put('edge/staff/'+asset,self.two,data)
        self.put('HOLD',self.two)
        self.assertEqual([r['files'] for r in self.work()],[2,1,0])
        self.assertTrue(a.samefile(other))
        self.assertFalse(a.samefile(held))
        self.assertTrue(binary.exists())
        self.assertFalse(obj.exists() or cache.exists())

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_publish_log_names_and_version_pins(self):
        for version, name in [('48.55','20261225-rc48-55'), ('48.57','live-test-57'),
                              ('48.66','pay66'), ('48.68','ps68'), ('48.69','workspaces69')]:
            work = self.flat(version,True)[0].parent.rename(self.root/name)
            if name != 'live-test-57':
                (work/'rollout/published.log').rename(work/'rollout/publish.log')
        bad = self.root/'pay66'
        self.put('rollout/published.log',bad,b'failed')
        self.assertEqual({v[0] for v in b.verified_releases(set()).values()},{'48.55','48.57'})
        self.assertEqual(self.work(False,['staging'])[0]['skipped'],1)
        (bad/'rollout/published.log').unlink()
        self.assertEqual(self.work(groups=['staging'])[0]['files'],9)
        for name in ('ps68','workspaces69'):
            self.assertTrue(list((self.root/name/'release/standard').glob('*.exe')))
        self.assertEqual(self.work(groups=['staging'])[0]['files'],0)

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
                try:
                    reply=b.scan(**req)
                except BlockingIOError:
                    reply={"busy":True}
                self.wfile.write(json.dumps(reply).encode()+b'\n')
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
                    self.assertEqual([x['files'] for x in result['categories']],[1,1,1,0,0])
                    self.assertFalse(first.exists() or cached.exists())
                    self.assertTrue(excluded.exists() and left.samefile(right))
                    self.assertIsNone(state['pending'])
                    self.assertGreater(state['next'],now)
                    self.assertTrue(all(x['files']==0 for x in m.preview))
                    # Critical pressure uses normal retention even with the schedule off.
                    state['settings']['enabled']=False
                    state['next']=None
                    critical=self.put('source/single/apps/staff-native/android/app/build/intermediates/x.dex')
                    young=self.put('v123/bbbbbbbb',self.root/'tmp/node-compile-cache')
                    os.utime(young,(now-7200,now-7200))
                    with self.guard.open() as busy:
                        fcntl.flock(busy,fcntl.LOCK_EX)
                        m.emergency(now,95)
                        self.assertEqual(state['history'][0]['kind'],'deferred')
                        self.assertTrue(critical.exists())
                    m.emergency(now+299,96)
                    self.assertTrue(critical.exists())
                    m.emergency(now+300,96)
                    self.assertEqual(state['history'][0]['actor'],'emergency-95')
                    self.assertFalse(critical.exists())
                    self.assertTrue(young.exists() and excluded.exists())
                    with patch.object(m,'next_probe',0):
                        m.post_build(now+301)
                    self.assertEqual(state['history'][0]['actor'],'post-build')
                    self.assertFalse(young.exists())
                    self.assertTrue(excluded.exists() and left.samefile(right))
            finally:
                server.shutdown()
                thread.join()

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_idle_cache_and_temporary_images(self):
        base=self.root/'tmp/hq-sdk/sdk/system-images/android-35/default/x86_64'
        self.put('package.xml',base,b'<localPackage path="system-images;android-35;default;x86_64"/>')
        self.put('source.properties',base)
        image=self.put('system.img',base)
        self.put('data/misc/emulator/config/radioconfig.xml',base)
        avd=self.put('20261219-pilot21/avd/Pilot8.avd/cache.img',self.root)
        keep=[self.put('20261219-pilot21/pilot.apk',self.root),self.put('20261219-pos30/origin/update.exe',self.root),
              self.put('20261219-pilot21/avd/Pilot8.avd/config.ini',self.root),self.put('test.key',self.root/'tmp/hq-sdk')]
        dev=self.put('aa/'+'0'*70+'.mp',self.root/'tmp/metro-cache')
        def run(apply=True):
            return b.scan(3,['testing','development'],apply,60)
        with patch.object(b,'building',return_value=False):
            self.assertEqual(run()[0]['files'],0)
            with patch.object(b.time,'time',return_value=time.time()+3700):
                with patch.object(b,'building',return_value=True),self.assertRaises(BlockingIOError):
                    run()
                with image.open(),avd.open(),dev.open():
                    self.assertEqual([x['files'] for x in run()],[0,0])
                link=base/'link'
                link.symlink_to(keep[0])
                self.assertEqual(run(False)[0]['files'],1)
                link.unlink()
                self.assertEqual([x['files'] for x in run(False)],[5,1])
                self.assertTrue(image.exists() and dev.exists())
                self.assertEqual([x['files'] for x in run()],[5,1])
                self.assertFalse(image.exists() or avd.exists() or dev.exists())
                self.assertTrue(all(x.exists() for x in keep))
        for groups,minutes in [(['duplicates'],29),(['testing'],0),(['builds'],1441),(['development'],True)]:
            with self.assertRaises(ValueError):
                b.scan(3,groups,True,minutes)

    def release(self, v):
        import hashlib
        base = self.root/'20261221-pos38/next'/('rc'+v.replace('.', '-'))
        self.put('publish.log', base, b'BEGIN\nINSERT 0 1\nINSERT 0 1\nCOMMIT\n')
        lines = []
        paths = []
        for kind, folder, template, edition in b.STAGES:
            data = (kind+v).encode()
            sha = hashlib.sha256(data).hexdigest()
            name = f'HotelQR-POS-RC{v}-{edition}-x64.exe'
            published = self.put(sha+'.exe',self.public,data)
            self.put(sha+'.name',self.public,name.encode())
            self.put(kind+'-pass',base,f'PASS https://updates.ternopildew.com/downloads/{sha}/{name}\n'.encode())
            staged = self.put(folder+'/'+template.format(v=v),base,data)
            paths.append((staged,published))
            if kind != 'setup':
                suffix = '-legacy' if kind == 'legacy' else ''
                lines.append(f'PASS 1.0.0-rc.{v}{suffix} pilot {sha[:12]}')
        self.put('verify-prod.log',base,('\n'.join(lines)+'\n0\n').encode())
        return base, paths

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_protected_versions_and_idle(self):
        old,pairs = self.release('48.9')
        pinned = [self.release(v) for v in ('48.10','48.11')]
        unfinished,more = self.release('48.12')
        (unfinished/'verify-prod.log').unlink()
        keep = [self.put('before.dump',old),self.put('setup/payload/Legacy.exe',old),
                self.put('standard/release.json',old),self.put('origin/setup.exe',old)]
        self.assertEqual(b.scan(3,['staging'],True)[0]['files'],0)
        with patch.object(b.time,'time',return_value=time.time()+3700):
            self.assertEqual(b.scan(3,['staging'],False,60)[0]['files'],3)
            self.assertEqual(b.scan(3,['staging'],True)[0]['files'],0)
            with pairs[0][0].open():
                self.assertEqual(b.scan(3,['staging'],True,60)[0]['files'],2)
        self.assertEqual(self.work(groups=['staging'])[0]['files'],1)
        self.assertEqual(self.work(groups=['staging'])[0]['files'],0)
        self.assertTrue(all(not a.exists() and p.exists() for a,p in pairs))
        self.assertTrue(all(p.exists() for p in keep))
        for _, protected in pinned+[(unfinished,more)]:
            self.assertTrue(all(a.read_bytes()==p.read_bytes() for a,p in protected))

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_refuse_changed_missing_or_shared(self):
        base,pairs=self.release('49.1')
        other,extra=self.release('49.2')
        self.release('49.3')
        self.release('49.4')
        pairs[0][0].write_bytes(b'x'*pairs[0][0].stat().st_size)
        pairs[1][1].unlink()
        pairs[2][1].with_suffix('.name').write_text('another.exe')
        os.link(extra[0][0],other/'hard')
        extra[1][0].unlink()
        extra[1][0].symlink_to(extra[1][1])
        extra[2][1].unlink()
        extra[2][1].symlink_to(extra[2][0])
        self.assertEqual(self.work(groups=['staging'])[0]['files'],0)
        self.assertTrue(all(a.exists() for a,_ in pairs+extra))

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_nested_qa_and_numbered_pilot(self):
        old,_=self.release('48.12')
        self.release('48.13')
        recent,_=self.release('48.14')
        avd=self.root/'pilot34/avd/Menu.avd'
        self.put('config.ini',avd,b'AvdId = Menu\n')
        targets=[self.put('userdata-qemu.img.qcow2',avd),
                 self.put('extract-standard/HotelQR POS.exe',old),
                 self.put('ui-legacy/profile-aBcD12/catalogue-v1/'+'a'*64+'.webp',old)]
        keep=[self.put('profile-aBcD12/journal.sqlite',old),self.put('profile-aBcD12/storage.key',old),
              self.put('extract-standard/HotelQR POS.exe',recent), self.put('real.avd/cache.img',avd.parent),
              self.put('random/HotelQR POS.exe',old)]
        cache=self.put('source/single/apps/guest/.next/cache/webpack/one/a.pack',old)
        self.assertEqual(self.work(groups=['testing'])[0]['files'],3)
        self.assertTrue(cache.exists())
        self.assertEqual(self.work(groups=['builds'])[0]['files'],1)
        self.assertFalse(any(x.exists() for x in targets))
        self.assertTrue(all(x.exists() for x in keep))

    def flat(self, v, nested):
        import json
        old, pairs = self.release(v)
        work = self.root/('20261225-rc'+v.replace('.', '-'))
        base = work/'release' if nested else work
        base.parent.mkdir(exist_ok=True)
        old.rename(base)
        sha = {}
        staged = []
        for (kind, rel, _, _), (src, published) in zip(b.STAGES, pairs):
            (base/(kind+'-pass')).unlink()
            target = base/src.relative_to(old)
            staged.append(target)
            sha[kind] = published.stem
            (base/'origin').mkdir(exist_ok=True)
            os.link(published, base/'origin'/published.name)
            if kind != 'setup':
                self.put(rel+'/SHA256SUMS.txt',base,(published.stem+'  '+src.name).encode())
        self.put('setup-metadata.json',base,json.dumps(dict(version='1.0.0-rc.'+v+'-legacy',
                 payload=sha['legacy'],sha256=sha['setup'])).encode())
        self.put('setup-verify.log',base,b'All embedded SHA-256 checks passed.')
        self.put('packaged.log' if nested else 'package-qa.log',base,
                 b'PASS standard extracted installer checksums\nPASS legacy extracted installer checksums')
        if nested:
            self.put('rollout/published.log',work,b'BEGIN\nCOMMIT\nPublished Standard and Legacy pilot updates and verified all three installer URLs. No terminal assignments.')
        else:
            self.put('deploy.log',work,f'BEGIN\nCOMMIT\nPASS production Staff Web and QR Admin. Both RC{v} pilots published. No terminal assignments.'.encode())
        return base, staged

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_flat_pins_and_verified_pair(self):
        first, files = self.flat('48.17',False)
        next_base, more = self.flat('48.25',True)
        pinned = [self.flat(v,True) for v in ('48.31','48.32')]
        alias = first/'setup/payload/Legacy.exe'
        alias.parent.mkdir()
        os.link(files[1],alias)
        hard = next_base/'other.exe'
        os.link(more[1],hard)
        extract = self.put('extract-standard/HotelQR POS.exe',first)
        more[0].write_bytes(b'x'*more[0].stat().st_size)
        more[2].unlink()
        os.link(next((next_base/'origin').glob('*.exe')),more[2])
        before = {p:p.read_bytes() for p in self.public.iterdir()}
        self.assertEqual(b.scan(3,['staging'],True,60)[0]['files'],0)
        preview = self.work(False,['staging','testing'])
        self.assertEqual([x['files'] for x in preview],[4,1])
        self.assertEqual(preview[0]['bytes'],sum(p.stat().st_blocks*512 for p in files))
        with alias.open():
            self.assertEqual(self.work(groups=['staging'])[0]['files'],2)
        self.assertEqual(self.work(groups=['staging'])[0]['files'],2)
        self.assertFalse(any(p.exists() for p in files+[alias]))
        self.assertEqual(self.work(groups=['testing'])[0]['files'],1)
        self.assertFalse(extract.exists())
        self.assertTrue(all(p.exists() for p in more+[hard]+[p for _, ps in pinned for p in ps]))
        self.assertEqual(before,{p:p.read_bytes() for p in self.public.iterdir()})

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_flat_fail_closed(self):
        base, files = self.flat('48.26',True)
        self.flat('48.27',True)
        self.flat('48.28',True)
        self.put('extract-legacy/HotelQR POS.exe',base)
        for path in [base/'HOLD',base.parent/'HOLD',base/'packaged.log',base.parent/'rollout/published.log',
                     base/'setup-metadata.json',base/'legacy/SHA256SUMS.txt',self.public/(next((base/'origin').glob('*.exe')).stem+'.name')]:
            saved = path.read_bytes() if path.exists() else None
            path.write_bytes(b'bad')
            self.assertEqual([x['files'] for x in self.work(groups=['staging','testing'])],[0,0],path)
            if saved is None:
                path.unlink()
            else:
                path.write_bytes(saved)
        self.assertTrue(all(p.exists() for p in files))

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_menu_test_workspace(self):
        work = self.root/'android-menu-test.aB0123'
        folder = work/'sdk/system-images/android-35/default/x86_64'
        for name in b.IMAGE_FILES - {'package.xml'}:
            self.put(name,folder)
        self.put('source.properties',folder,b'Pkg.Desc=Android SDK System Image\nPkg.UserSrc=false\nPkg.Revision=2\nAndroidVersion.ApiLevel=35\nSystemImage.Abi=x86_64\nSystemImage.TagId=default')
        self.put('avd/Menu.avd/config.ini',work,b'AvdId = Menu')
        disk = self.put('avd/Menu.avd/userdata-qemu.img.qcow2',work)
        hold = self.put('HOLD',work)
        self.assertEqual(self.work(groups=['testing'])[0]['files'],0)
        hold.unlink()
        unknown = self.put('other',folder)
        self.assertEqual(self.work(False,['testing'])[0]['files'],1)
        unknown.unlink()
        self.assertEqual(self.work(groups=['testing'])[0]['files'],len(b.IMAGE_FILES))
        self.assertFalse(folder.exists() or disk.exists())

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_earlier_publication_and_named_workspace(self):
        first, pairs = self.release('48.4')
        work = first.parent/'quick-pay'
        first.rename(work)
        (work/'origin').mkdir()
        for _, public in pairs:
            os.link(public,work/'origin'/public.name)
        self.flat('48.26',True)[0].parent.rename(self.root/'20261225-reporting')
        self.flat('48.27',True)
        pass_file = work/'legacy-pass'
        proof = pass_file.read_bytes()
        pass_file.write_bytes(b'Incomplete')
        self.assertEqual(self.work(groups=['staging'])[0]['files'],0)
        pass_file.write_bytes(proof)
        self.assertEqual(self.work(groups=['staging'])[0]['files'],3)
        self.assertTrue(all(p.exists() for _,p in pairs))

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_publication_drift_is_visible(self):
        base, files = self.flat('49',True)
        self.flat('49.1',True)
        self.flat('49.2',True)
        self.assertEqual(self.work(False,['staging'])[0]['files'],3)
        (base.parent/'rollout/published.log').write_text('Unexpected new publication format')
        row = self.work(groups=['staging'])[0]
        self.assertEqual((row['files'],row['skipped']),(0,1))
        self.assertTrue(all(p.exists() for p in files))

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_cleared_publication_requires_complete_evidence(self):
        older, private = self.flat('48.73', True)
        self.flat('48.74', True)
        base, staged = self.flat('48.75', True)
        (base/'setup/payload').mkdir()
        for path in staged:
            path.unlink()
        proof = []
        for binary in (base/'origin').glob('*.exe'):
            name = (self.public/(binary.stem+'.name')).read_bytes()
            self.put('origin/'+binary.stem+'.name', base, name)
            proof += ['200 '+name.decode().strip()+' https://updates.ternopildew.com/downloads/'+binary.name,
                      'SHA-256 verified '+name.decode().strip()]
            binary.unlink()
        log = self.put('rollout/download-check.log', base.parent, '\n'.join(proof[:-1]).encode())
        self.assertEqual(self.work(False,['staging'])[0]['skipped'],1)
        self.assertEqual(self.work(groups=['staging'])[0]['files'],0)
        log.write_text('\n'.join(proof))
        staged[0].touch()
        self.assertEqual(self.work(groups=['staging'])[0]['files'],0)
        staged[0].unlink()
        self.assertTrue(all(p.exists() for p in private))
        self.assertEqual(self.work(groups=['staging'])[0]['files'],3)
        self.assertTrue((older/'setup-metadata.json').exists())
        self.assertEqual(len(list(self.public.glob('*.exe'))),9)

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_generated_guest_copies_and_receipt_samples_only(self):
        bundle='build-guest/standalone/'
        dep='node_modules/.pnpm/typescript@5.9.3/node_modules/typescript/lib/typescript.js'
        sample='receipts/qa/samples/TDH-RED-034.webp'
        data=b'z'*6500
        for base in (self.one,self.two,self.out):
            self.put(bundle+'apps/guest/server.js',base)
            self.put(bundle+dep,base,data)
            self.put(sample,base,data)
        self.put('HOLD',self.out)
        keep=[self.put(dep,self.one,data), self.put('source/single/config/hotel/product-images/TDH-RED-034.webp',self.two,data),
              self.put(bundle+dep.replace('5.9.3','5.9.4'),self.two,data)]
        self.assertEqual(b.scan(3,['duplicates'],True)[0]['files'],0)
        self.assertEqual(self.work(False,['duplicates'])[0]['files'],2)
        self.assertEqual(self.work(True,['duplicates'])[0]['files'],2)
        for path in (bundle+dep,sample):
            self.assertTrue((self.one/path).samefile(self.two/path))
            self.assertEqual((self.two/path).read_bytes(),data)
            self.assertEqual((self.out/path).stat().st_nlink,1)
        self.assertTrue(all(f.stat().st_nlink==1 for f in keep))
        self.assertEqual(self.work(True,['duplicates'])[0]['files'],0)

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_idle_web_only_compacts_verified_release_assets(self):
        import gzip
        released, pairs = self.release('48.41')
        older, _ = self.release('48.40')
        recent, _ = self.release('48.42')
        self.release('48.43')
        unfinished, _ = self.release('48.44')
        (unfinished/'verify-prod.log').unlink()
        script, source, compressed = self.web_map(released)
        data = source.read_bytes()
        untouched = [self.web_map(folder)[1] for folder in (self.one, recent, unfinished)]
        cache = self.put('source/single/apps/guest/.next/cache/webpack/client/0.pack',released)
        asset = 'edge/admin/assets/sales-ABCD1234.css'
        a,beta,c = [self.put(asset,base,b'q'*5000) for base in (older,released,self.one)]
        self.put('HOLD', older/'edge')
        with patch.object(b.time,'time',return_value=time.time()+3700):
            def scan(apply=True,groups=None):
                return [r['files'] for r in b.scan(3,groups or ['builds','duplicates'],apply,60)]
            self.assertEqual(scan(False),[1,0])
            (older/'edge/HOLD').unlink()
            self.assertEqual(scan(False),[1,1])
            self.assertTrue(source.exists() and not a.samefile(beta))
            with script.open():
                self.assertEqual(scan(groups=['builds']),[0])
            self.assertEqual(scan(groups=['builds']),[1])
            self.assertFalse(a.samefile(beta))
            self.assertEqual(scan(),[0,1])
            self.assertEqual(scan(),[0,0])
        self.assertEqual(gzip.decompress(compressed.read_bytes()),data)
        self.assertTrue(a.samefile(beta) and not c.samefile(beta))
        self.assertTrue(all(x.exists() for x in [cache,*untouched]))
        self.assertTrue(all(a.read_bytes()==p.read_bytes() for a,p in pairs))

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_print_and_map_copies_are_private_and_scoped(self):
        old, _ = self.release('48.41')
        recent, _ = self.release('48.42')
        self.release('48.43')
        library = 'pdf.worker.mjs'
        data = b'lib!'*2300
        left = self.put('print-standard/'+library,old,data)
        right = self.put('print-legacy/'+library,old,data)
        kept = [self.put('print-standard/'+library,recent,data),
                self.put('node_modules/'+library,old,data),
                self.put('print-legacy/print.mjs',old,data),
                self.put('print-standard/print.mjs',old,data)]
        # Keep the gzip result above the duplicate rule's 4 KiB minimum.
        mappings = ','.join(str(i) for i in range(18000)).encode()
        for folder in ('portal/staff','edge-context/admin'):
            _, source, _ = self.web_map(self.one,folder+'/assets')
            source.write_bytes(b'{"version":3,"mappings":"' + mappings + b'"}')
        self.assertEqual(self.work(groups=['builds'])[0]['files'],2)
        with patch.object(b.time,'time',return_value=time.time()+3700):
            self.assertEqual(b.scan(3,['duplicates'],True,60)[0]['files'],1)
        self.assertTrue(left.samefile(right))
        self.assertTrue(all(item.stat().st_nlink==1 for item in kept))
        self.assertEqual(self.work(groups=['duplicates'])[0]['files'],1)
        copies=list(self.one.rglob('*.js.map.gz'))
        self.assertEqual(len(copies),2)
        self.assertTrue(copies[0].samefile(copies[1]))

    def web_map(self, workspace, folder='edge/staff/assets', stem='report-ABCD1234'):
        name = stem+'.js'
        data = b'{"version":3,"mappings":"' + b'AAAA;'*24000 + b'"}'
        js = self.put(folder+'/'+name,workspace,b'code();\n//# sourceMappingURL='+name.encode()+b'.map\n')
        source = self.put(folder+'/'+name+'.map',workspace,data)
        return js, source, source.with_suffix('.map.gz')

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_private_web_map_roundtrip_and_preview(self):
        import gzip
        js, source, compressed = self.web_map(self.one)
        data, code = source.read_bytes(), js.read_bytes()
        self.assertEqual(b.scan(3,['builds'],True)[0]['files'],0)
        pending = self.work(False,['builds'])[0]
        self.assertEqual(pending['files'],1)
        self.assertGreater(pending['bytes'],0)
        self.assertTrue(source.exists() and not compressed.exists())
        self.assertEqual(self.work(True,['builds'])[0],pending)
        self.assertEqual(gzip.decompress(compressed.read_bytes()),data)
        self.assertEqual(js.read_bytes(),code)
        self.assertFalse(source.exists())
        self.assertEqual(self.work(False,['builds'])[0]['files'],0)

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_map_and_duplicates_share_scan_budget(self):
        _, source, _ = self.web_map(self.one)
        with patch.object(b, 'ASSET_SCAN_LIMIT', 2):
            rows = self.work(False, ['builds','duplicates'])
            self.assertEqual([r['skipped'] for r in rows], [0,0])
            self.assertEqual([r['files'] for r in rows], [1,0])
        with patch.object(b, 'MAP_INPUT_LIMIT', source.stat().st_size - 1):
            row = self.work(True, ['builds'])[0]
            self.assertEqual((row['files'], row['skipped']), (0,1))
            self.assertTrue(source.exists())
        self.put('stage/single/.turbo/cache/0123456789abcdef.tar.zst')
        with patch.object(b, 'ASSET_SCAN_LIMIT', 1):
            rows = self.work(False)
            self.assertEqual([r['skipped'] for r in rows], [1,1,0])
            self.assertEqual(rows[2]['files'], 1)

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_maps_require_inactive_generated_pair(self):
        js,source,_ = self.web_map(self.one)
        wrong,_,_ = self.web_map(self.one,stem='wrong-ABCD1234')
        wrong.write_bytes(b'//# sourceMappingURL=another.map')
        _,_,existing = self.web_map(self.two)
        existing.write_bytes(b'first')
        self.web_map(self.out)
        self.put('edge/HOLD',self.out)
        self.web_map(self.two,folder='edge/staff/assets/other')
        self.web_map(self.one,folder='edge/staff/downloads')
        self.web_map(self.root/'20261218-rc21')
        self.web_map(self.one,stem='manual')
        _,alias,_ = self.web_map(self.one,stem='linked-ABCD1234')
        os.link(alias,self.root/'elsewhere')
        with js.open():
            self.assertEqual(self.work(True,['builds'])[0]['files'],0)
        with source.open():
            self.assertEqual(self.work(True,['builds'])[0]['files'],0)
        self.assertEqual(existing.read_bytes(),b'first')
        self.assertTrue(source.exists())
        with patch.object(b.os,'fsync',side_effect=OSError()):
            row = self.work(True,['builds'])[0]
            self.assertEqual(row['files'],0)
            self.assertEqual(row['skipped'],1)
        self.assertTrue(source.exists())
        self.assertFalse(list(source.parent.glob('.hqr-*')))

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_copied_mjs_matches_and_held_context(self):
        p='context/admin/assets/pdf.worker.min-ABCD1234.mjs'
        first=self.put(p,self.one,b'x'*8000)
        second=self.put(p,self.two,b'x'*8000)
        held=self.put(p,self.out,b'x'*8000)
        self.put('context/HOLD',self.out)
        self.assertEqual(self.work(True,['duplicates'])[0]['files'],1)
        self.assertTrue(first.samefile(second))
        self.assertFalse(first.samefile(held))

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_qa_receipt_copies_respect_intermediate_hold(self):
        parent = self.root/'20261216-windows-pos'
        path='receipts/qa/samples/TDH-BLUE-123.webp'
        files=[self.put(path,parent/name,b'Q'*8192) for name in ('rc3','rc4','rc5','other')]
        self.put('rc5/receipts/HOLD',parent)
        assets=[self.put('trial-staff/assets/inter-400-BMa5IoM-.ttf',d,b'F'*8192)
                for d in (self.one,self.two)]
        self.assertEqual(self.work(True,['duplicates'])[0]['files'],2)
        self.assertTrue(files[0].samefile(files[1]))
        self.assertTrue(assets[0].samefile(assets[1]))
        self.assertTrue(all(f.stat().st_nlink==1 for f in files[2:]))

    def draft(self, v='48.70'):
        import hashlib
        import json
        work = self.root/('20261225-rc'+v.replace('.', '-'))
        draft = work/'draft'
        files = []
        hashes = {}
        for kind, rel, template, edition in b.STAGES:
            blob = ('draft '+kind).encode()
            sha = hashes[kind] = hashlib.sha256(blob).hexdigest()
            name = template.format(v=v)
            self.put('origin/'+sha+'.name', draft, f'HotelQR-POS-RC{v}-{edition}-x64.exe'.encode())
            sums = name+'.sha256' if kind == 'setup' else 'SHA256SUMS.txt'
            self.put(rel+'/'+sums, draft, f'{sha}  {name}'.encode())
            if kind != 'setup':
                files.append(self.put(rel+'/'+name, draft, blob))
        files.append(draft/'setup/payload/Legacy.exe')
        files[-1].parent.mkdir()
        os.link(files[1], files[-1])
        self.put('setup-metadata.json', draft, json.dumps(dict(version='1.0.0-rc.'+v+'-legacy',
                 payload=hashes['legacy'],sha256=hashes['setup'])).encode())
        # Ensure all draft metadata predates the publication evidence.
        time.sleep(.02)
        self.flat(v, True)
        return draft, files, hashes

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_draft_requires_verified_publication_both_settings_and_version_pins(self):
        _, files, _ = self.draft()
        _, pin, _ = self.draft('48.71')
        groups = ['builds', 'staging']
        self.assertEqual(self.work(groups=groups)[0]['files'], 0)
        self.flat('48.72', True)
        self.assertEqual(self.work(groups=['builds'])[0]['files'], 0)
        self.assertEqual(b.scan(3, groups, True, 60)[0]['files'], 0)
        before = {p:p.read_bytes() for p in self.public.iterdir()}
        self.work(groups=['staging'])
        self.assertTrue(all(p.exists() for p in files))
        expected = sum(p.stat().st_blocks*512 for p in files[:2])
        preview = self.work(False, groups)[0]
        self.assertEqual((preview['files'],preview['bytes']), (3,expected))
        self.assertTrue(all(p.exists() for p in files))
        with files[1].open():
            self.assertEqual(self.work(groups=groups)[0]['files'], 0)
        with patch.object(b.time, 'time', return_value=self.later):
            result = b.scan(3, groups, True, 60)[0]
        self.assertEqual(result, preview)
        self.assertFalse(any(p.exists() for p in files))
        self.assertTrue(all(p.exists() for p in pin))
        (files[0].parents[1]/'setup-metadata.json').unlink()
        again = self.work(groups=groups)[0]
        self.assertEqual((again['files'], again['skipped']), (0,0))
        self.assertEqual(before, {p:p.read_bytes() for p in self.public.iterdir()})

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_draft_fails_closed(self):
        draft, files, sha = self.draft()
        self.flat('48.71', True)
        self.flat('48.72', True)
        def check():
            self.assertEqual(self.work(groups=['builds','staging'])[0]['files'], 0)
            self.assertTrue(all(p.exists() for p in files))
        for path in (self.public/(sha['standard']+'.exe'), draft/'HOLD', draft/'setup/HOLD',
                     draft/'published.log', draft/'origin/other.name', draft.parent/'rollout/HOLD'):
            path.touch()
            check()
            path.unlink()
        self.assertEqual(self.work(False,['builds','staging'])[0]['files'], 3)
        os.link(files[1], draft/'unrecognised-link')
        check()

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_draft_mismatched_checksum_retains_both(self):
        draft, files, _ = self.draft()
        self.flat('48.71', True)
        self.flat('48.72', True)
        sums = draft/'legacy/SHA256SUMS.txt'
        sums.write_text('0'*64+'  '+files[1].name)
        self.assertEqual(self.work(groups=['builds','staging'])[0]['files'], 0)
        self.assertTrue(all(p.exists() for p in files))

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_stripped_release_only_compacts_web_with_complete_download_proof(self):
        base, files = self.flat('48.70',True)
        proof = []
        for binary in (base/'origin').glob('*.exe'):
            name = (self.public/(binary.stem+'.name')).read_text().strip()
            proof += ['200 '+name+' https://updates.ternopildew.com/downloads/'+binary.name,
                      'SHA-256 verified '+name]
            binary.unlink()
        (base/'origin').rmdir()
        for f in files:
            f.unlink()
        (base/'setup/bin').rmdir()
        log = self.put('rollout/download-check.log', base.parent, '\n'.join(proof).encode())
        other = self.put('extract-standard/HotelQR POS.exe',base)
        web = [self.put(f'{folder}/staff/assets/a-ABCDEFGH.js',base.parent,b'x'*8192)
               for folder in ('edge','overlay/edge')]
        groups = ['duplicates','testing']
        self.flat('48.71',True)
        self.assertEqual(self.work(groups=groups)[0]['files'],0)
        self.flat('48.72',True)
        log.write_text('\n'.join(proof[:-1]))
        self.assertEqual(self.work(groups=groups)[0]['files'],0)
        log.write_text('\n'.join(proof))
        files[0].touch()
        self.assertEqual(self.work(groups=groups)[0]['files'],0)
        files[0].unlink()
        self.assertEqual(self.work(groups=groups)[0]['files'],1)
        self.assertTrue(web[0].samefile(web[1]) and other.exists())

    @unittest.skipUnless(os.getuid()==0,'Only root-owned files are eligible')
    def test_corrupt_replacement_blocks_draft_cleanup(self):
        draft, files, _ = self.draft()
        self.flat('48.71',True)
        self.flat('48.72',True)
        next((draft.parent/'release/origin').glob('*.exe')).write_bytes(b'corrupt')
        preview = self.work(False,['builds','staging'])[0]
        self.assertEqual((preview['files'],preview['skipped']), (0,1))
        self.assertEqual(self.work(groups=['builds','staging'])[0]['files'],0)
        self.assertTrue(all(p.exists() for p in files))
