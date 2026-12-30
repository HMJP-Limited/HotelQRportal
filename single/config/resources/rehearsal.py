import time,hashlib
import subprocess as s,os,pathlib,tempfile,json,datetime
def check(p):
    db=['docker','exec','-i','hotelqrportal-postgres-1']
    cmd=['psql','-XqAt','-v','ON_ERROR_STOP=1','-U','hotelqr','hotelqr']
    q='select (select count(*) from orders),count(*),coalesce(sum("amountMinor"),0),(select count(*) from cash_collections) from payments;select md5(coalesce(string_agg(row_to_json(t)::text,chr(10) order by id),chr(32))) from (select id,"orderId","amountMinor",status,"paidAt" from payments)t;select md5(coalesce(string_agg(id::text,chr(10) order by id),chr(32))) from orders;'
    with s.Popen(db+cmd,text=True,stdin=s.PIPE,stdout=s.PIPE) as a:
     a.stdin.write('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;select pg_export_snapshot();'+q+'\n');a.stdin.flush()
     snap=a.stdout.readline().strip()
     totals='\n'.join(a.stdout.readline().strip() for _ in range(3))
     if not snap or len(totals.splitlines())!=3: raise ValueError('Snapshot unavailable')
     with p.open('xb') as f:s.run(db+['pg_dump','-U','hotelqr','-Fc','--snapshot='+snap,'hotelqr'],stdout=f,check=True)
     a.stdin.write('ROLLBACK;\n\\q\n');a.stdin.flush()
    c=s.check_output(['docker','run','-d','--rm','--memory','2g','--pull','never','--network','none','--tmpfs','/var/lib/postgresql/data:rw','-e','POSTGRES_USER=hotelqr','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17-alpine'],text=True).strip()
    try:
     pre=['docker','exec','-i',c]
     s.run(pre+['sh','-c','until pg_isready -h 127.0.0.1 -U hotelqr;do sleep 1;done'],timeout=80,check=True)
     with p.open('rb') as f:s.run(pre+['pg_restore','--no-owner','--no-acl','--exit-on-error','-U','hotelqr','-d','hotelqr'],stdin=f,check=True)
     if totals!=s.check_output(pre+cmd+['-c',q],text=True).strip(): raise ValueError('Mismatch')
     print('PASS isolated restore: order/payment counts, payment amount and cash collection count matched the same snapshot')
    finally:
     s.run(['docker','stop',c],check=True)
if __name__=='__main__':
    os.umask(0o077)
    dest=pathlib.Path('/etc/hotelqr-signing-backup/rehearsal.json')
    passed=False
    started=time.monotonic()
    digest=None
    try:
        with tempfile.TemporaryDirectory(dir='/dev/shm') as d:
            p=pathlib.Path(d)/'trial.dump'
            check(p)
            with p.open('rb') as fh:digest=hashlib.file_digest(fh,'sha256').hexdigest()
        passed=True
    finally:
        with tempfile.NamedTemporaryFile(dir=dest.parent,mode='w',delete=False) as tmp:
            json.dump(dict(seconds=round(time.monotonic()-started),snapshot=digest,passed=passed,at=datetime.datetime.now(datetime.timezone.utc).isoformat()),tmp)
        os.replace(tmp.name,dest)
