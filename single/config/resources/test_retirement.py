import runpy,unittest
from pathlib import Path
eligible=runpy.run_path(str(Path(__file__).with_name('image-retirement.py')))['eligible']
class Retirement(unittest.TestCase):
 def test_guards(self):
    tag='hotelqrportal-api:people100-abcdef1'
    m=dict(Id='live',RepoTags=[tag],Config=dict(Labels={'org.opencontainers.image.revision':'abcdef1'+'0'*33}))
    self.assertFalse(eligible(tag,m,{'live'},999999))
    self.assertFalse(eligible(tag,m,set(),60))
    self.assertTrue(eligible(tag,m,set(),999999))
    m['RepoTags'].append('other')
    self.assertFalse(eligible(tag,m,set(),999999))
 def test_restore_binding(self):
    import tempfile,json,os
    check=runpy.run_path(str(Path(__file__).with_name('image-retirement.py')))['verified']
    with tempfile.TemporaryDirectory() as tmp:
        check.__globals__['state']=Path(tmp)
        digest='a'*64
        image='sha256:'+'b'*64
        record=dict(restoredId=image,sha256=digest,offsite='TernopilDew/HotelQR-POS-Archive/recovery/image-'+digest+'.age')
        for directory in ['recovery-queue','verified-images']:
            dest=Path(tmp)/directory/(image[7:]+'.json')
            dest.parent.mkdir()
            dest.write_text(json.dumps(dict(record,verifiedAt=100)))
        self.assertEqual(check(image,102),os.getuid()==0)
        self.assertFalse(check(image,86500))
        dest.write_text(json.dumps(dict(record,verifiedAt=100,sha256='c'*64)))
        self.assertFalse(check(image,101))
