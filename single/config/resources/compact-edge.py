"""Stage only the assets of verified rollbacks, keeping the live image untouched."""
import hashlib, json, re, subprocess, sys, tempfile
from pathlib import Path

def retained(receipts):
    files={}
    for receipt in receipts:
        _, records=json.loads(receipt.read_text())
        for app in ('staff','superadmin'):
            index=f'/apps/{app}/dist/index.html'
            if not any(k.endswith(index) for k in records):
                raise ValueError('Missing index for '+app)
            assets={app+'/assets/'+k.rsplit('/assets/',1)[1]:v[1] for k,v in records.items()
                    if f'/apps/{app}/dist/assets/' in k}
            if not assets: raise ValueError('Empty rollback')
            for path,digest in assets.items():
                if not re.fullmatch(r'[A-Za-z0-9_./@+-]+',path) or '..' in path or files.setdefault(path,digest)!=digest:
                    raise ValueError('Unsafe or conflicting asset '+path)
    return files

def prepare(name, target, receipts):
    files=retained(receipts)
    target.mkdir(exist_ok=False)
    with tempfile.TemporaryFile() as archive:
        subprocess.run(['docker','exec','-i',name,'tar','-cf','-','-C','/srv','staff/downloads','superadmin/downloads','-T','-'],
                       input=('\n'.join(files)+'\n').encode(),stdout=archive,check=True)
        archive.seek(0)
        subprocess.run(['tar','-xf','-','-C',target],stdin=archive,check=True)
    for path,digest in files.items():
        if hashlib.file_digest((target/path).open('rb'),'sha256').hexdigest()!=digest:
            raise ValueError('Rollback mismatch '+path)
    print(json.dumps(dict(rollbacks=len(receipts),assets=len(files),bytes=sum((target/p).stat().st_size for p in files))))
if __name__=='__main__':
    count=json.loads(Path('/var/lib/hotelqr-resources/state.json').read_text())['settings']['rollbackVersions']
    if len(sys.argv[3:])<max(count,3):sys.exit('Insufficient rollback history')
    prepare(sys.argv[1],Path(sys.argv[2]),list(map(Path,sys.argv[3:])))
