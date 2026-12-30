"""Read published releases through a local socket. Never expose credentials to the web container."""
import hashlib, http.server, os, pathlib, re, shutil, socketserver, subprocess, tempfile, threading
from pathlib import Path
STORE = Path('/srv/hotelqr-provisioning/20261218-rc21/artifacts')
SOCKET = STORE/'delivery.sock'
LIMIT = threading.BoundedSemaphore(3)

def fetch(sha, size, stream):
    assert re.fullmatch('[a-f0-9]{64}',sha) and 0 < size <= 600*1024**2
    creds=Path(os.environ['CREDENTIALS_DIRECTORY'])
    host=os.environ['BOX_DEST']
    assert re.fullmatch('[a-zA-Z0-9_][a-zA-Z0-9_-]*@[a-zA-Z0-9.-]+',host)
    args=['/usr/bin/ssh','-F','/dev/null','-p','23','-o','IdentityAgent=none','-o','IdentitiesOnly=yes',
          '-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','HostKeyAlgorithms=ssh-ed25519',
          '-o','GlobalKnownHostsFile=/dev/null','-o','UserKnownHostsFile='+str(creds/'known_hosts'),
          '-o','ConnectTimeout=12','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=2',
          '-i',str(creds/'identity'),host,'cat','TernopilDew/HotelQR-POS-Archive/sha256/'+sha+'.exe']
    subprocess.run(args,stdin=subprocess.DEVNULL,stdout=stream,stderr=subprocess.DEVNULL,timeout=100,check=True)
    if stream.tell()!=size:raise ValueError('Size mismatch')
    stream.seek(0)
    if hashlib.file_digest(stream,'sha256').hexdigest()!=sha:raise ValueError('Checksum mismatch')
    stream.seek(0)

class Handler(http.server.BaseHTTPRequestHandler):
    def address_string(self):return 'origin'
    def do_GET(self):
        if not re.fullmatch('/[a-f0-9]{64}',self.path):return self.send_error(404)
        sha=self.path[1:]
        if not LIMIT.acquire(False):return self.send_error(503)
        try:
            with tempfile.TemporaryFile(dir='/dev/shm') as stream:
                try:
                    size=int((STORE/(sha+'.remote')).read_text())
                    fetch(sha,size,stream)
                except Exception:
                    return self.send_error(503)
                self.send_response(200)
                self.send_header('Content-Length',str(size))
                self.end_headers()
                shutil.copyfileobj(stream,self.wfile,1024*1024)
        finally:LIMIT.release()

if __name__=='__main__':
    if SOCKET.is_socket():SOCKET.unlink()
    with socketserver.ThreadingUnixStreamServer(str(SOCKET),Handler) as server:
        os.chown(SOCKET,0,1000)
        SOCKET.chmod(0o660)
        server.serve_forever()
