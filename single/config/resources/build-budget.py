"""Measure disposable output with a bounded private process group."""
import json,os,signal,subprocess,time,sys
from pathlib import Path
def execute(command,folder,limit,interval=5):
    run=subprocess.Popen(command,start_new_session=True)
    peak=0
    try:
        while True:
            try: status=run.wait(timeout=interval)
            except subprocess.TimeoutExpired:status=None
            used=int(subprocess.check_output(['du','-sx','-B1',folder]).split()[0])
            peak=max(peak,used)
            if used>limit:
                print('Disposable build exceeded workspace budget',file=sys.stderr)
                return 75
            if status is not None:return status
    finally:
        if run.poll() is None:
            os.killpg(run.pid,signal.SIGTERM)
            try:run.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(run.pid,signal.SIGKILL)
                run.wait()
        print(json.dumps(dict(at=int(time.time()),peakBytes=peak,budget=limit)),file=sys.stderr)
if __name__=='__main__':
    policy=json.loads(Path('/var/lib/hotelqr-resources/state.json').read_text())['settings']
    sys.exit(execute(sys.argv[1:],os.environ['TMPDIR'],int(policy['workspaceBudget'])*2**30))
