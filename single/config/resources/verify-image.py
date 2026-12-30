"""Read encrypted Docker exports back from Storage Box on an isolated recovery host."""
import argparse, hashlib, json, os, re, subprocess, tempfile, time
from pathlib import Path

def verify(image, remote, digest, identity, transport, scratch, socket):
    if not re.fullmatch('sha256:[0-9a-f]{64}',image) or not re.fullmatch('[0-9a-f]{64}',digest):
        raise ValueError('Invalid image or archive digest')
    if not re.fullmatch(r'TernopilDew/HotelQR-POS-Archive/recovery/[a-zA-Z0-9._-]+\.age',remote):
        raise ValueError('Invalid archive path')
    # The recovery machine has a dedicated daemon and no production mounts.
    if Path('/srv/hotelqr-provisioning/production-release.lock').exists() or socket.resolve()==Path('/run/docker.sock'):
        raise ValueError('Use a dedicated recovery daemon off production')
    cli=['docker','--host','unix://'+str(socket)]
    if subprocess.check_output(cli+['image','ls','-aq']).strip():
        raise ValueError('Recovery daemon must be empty')
    with tempfile.TemporaryDirectory(dir=scratch) as tmp:
        src=Path(tmp)/'image.age'
        with src.open('xb') as f:
            subprocess.run([transport,'cat',remote],stdout=f,check=True,timeout=3600)
        with src.open('rb') as f:
            if hashlib.file_digest(f,'sha256').hexdigest()!=digest:
                raise ValueError('Remote digest mismatch')
        with subprocess.Popen(['age','-d','-i',identity,src],stdout=subprocess.PIPE) as dec:
            subprocess.run(cli+['image','load'],stdin=dec.stdout,stdout=subprocess.DEVNULL,check=True)
            if dec.wait()!=0:
                raise ValueError('Archive decryption failed')
        actual=subprocess.check_output(cli+['image','inspect','--format','{{.Id}}',image],text=True).strip()
        if actual!=image:
            raise ValueError('Wrong restored image')
        return dict(restoredId=image,offsite=remote,sha256=digest,verifiedAt=int(time.time()))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ('image','remote','digest','identity','transport','scratch','socket'):
        parser.add_argument('--'+key,required=True,type=Path if key=='socket' else str)
    print(json.dumps(verify(**vars(parser.parse_args()))))
