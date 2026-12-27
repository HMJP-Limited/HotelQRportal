"""Collect classes, resources and manifest components for the pinned messaging SDK."""
from pathlib import Path
import sys, zipfile, shutil, subprocess
import xml.etree.ElementTree as xml

out = Path(sys.argv[1])
manifest = xml.parse(out/'AndroidManifest.xml')
app = manifest.find('application')
ns = 'http://schemas.android.com/apk/res/android'
xml.register_namespace('android',ns)
name = '{'+ns+'}name'
for folder in ['jars','gen','res']:
    shutil.rmtree(out/folder, ignore_errors=True)
    (out/folder).mkdir()
packages = set()
for f in sorted(Path(sys.argv[2]).iterdir()):
    if f.suffix == '.jar':
        shutil.copy(f,out/'jars')
        continue
    with zipfile.ZipFile(f) as archive:
        if 'classes.jar' in archive.namelist():
            (out/'jars'/(f.stem+'.jar')).write_bytes(archive.read('classes.jar'))
        lib = xml.fromstring(archive.read('AndroidManifest.xml'))
        if any(i.startswith('res/') for i in archive.namelist()):
            packages.add(lib.get('package'))
            for i in archive.namelist():
                if i.startswith('res/'):
                    archive.extract(i,out/f.stem)
            subprocess.run(['aapt2','compile','--dir',out/f.stem/'res','-o',out/'res'/(f.stem+'.zip')],check=True)
        for perm in lib.findall('uses-permission'):
            if all(p.get(name)!=perm.get(name) for p in manifest.findall('uses-permission')):
                manifest.getroot().insert(1,perm)
        for item in lib.findall('application/*'):
            if item.get(name)=='com.google.firebase.provider.FirebaseInitProvider':
                continue # Hotel View initializes Firebase from the selected hotel's config.
            for el in item.iter():
                for key in list(el.attrib):
                    if key.startswith('{http://schemas.android.com/tools}'):
                        del el.attrib[key]
            match=next((v for v in app if v.tag==item.tag and v.get(name)==item.get(name)),None)
            if match is None:
                app.append(item)
            else:
                match.extend(item)
manifest.write(out/'AndroidManifest.xml',encoding='utf-8')
(out/'packages').write_text(':'.join(sorted(packages)))
