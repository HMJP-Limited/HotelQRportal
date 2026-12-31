"""Inventory only. No image or release deletion."""
import json,os,subprocess,time
from pathlib import Path

def run(*args):
    return subprocess.check_output(args,text=True,timeout=600).strip()

def inventory():
    root="/srv/hotelqr-provisioning"
    sql="""select json_build_object('files',count(*),'bytes',coalesce(sum((v->>'recoverable')::bigint),0))
    from pos_retention,jsonb_array_elements(snapshot->'rows') v where fault is null
    and settings->>'enabled'='true' and queue ? (v->>'version')"""
    pending=json.loads(run('docker','exec','hotelqrportal-postgres-1','psql','-XAt','-U','hotelqr','-d','hotelqr','-c',sql))
    images=set(run('docker','image','ls','--no-trunc','-q').split())
    refs=set(run('docker','inspect','-f','{{.Image}}',*run('docker','ps','-aq').split()).split())
    layers=set()
    for iid in refs:
        layers.update(json.loads(run('docker','image','inspect','-f','{{json .RootFS.Layers}}',iid)) or [])
    state=Path('/var/lib/hotelqr-resources')
    history=[]
    for app in ('edge','api'):
        iid=run('docker','inspect','-f','{{.Image}}','hotelqrportal-'+app+'-1')
        size=int(run('docker','image','inspect','-f','{{.Size}}',iid))
        log=state/('sizes-'+app+'.json')
        rows=json.loads(log.read_text()) if log.exists() else []
        if not rows or rows[-1]['id']!=iid:
            rows=(rows+[dict(at=int(time.time()),id=iid,size=size)])[-30:]
            log.with_suffix('.tmp').write_text(json.dumps(rows))
            os.replace(log.with_suffix('.tmp'),log)
        history.append(dict(app=app,size=size,delta=size-rows[-2]['size'] if len(rows)>1 else None))
    saved=0
    journal=state/'workspace-log.jsonl'
    if journal.exists():
        saved=sum(json.loads(x)['freed'] for x in journal.read_text().splitlines())
    return dict(images=history,retired=saved,at=int(time.time()),available=os.statvfs(root).f_bavail*os.statvfs(root).f_frsize,pending=pending,review=len(images-refs),protected=len(refs),layers=len(layers))

if __name__=='__main__':
    result=inventory()
    dst=Path('/var/lib/hotelqr-resources/release.json')
    tmp=dst.with_suffix('.tmp')
    tmp.write_text(json.dumps(result))
    os.replace(tmp,dst)
