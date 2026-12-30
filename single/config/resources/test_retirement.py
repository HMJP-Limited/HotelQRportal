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
