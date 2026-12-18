"""Loopback-only launcher. Authenticate through the local BeeMol sidebar."""
import json
import mimetypes
import os
import sys
import webbrowser
from pathlib import Path
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT/'ai/backend'))
from server import Handler, ThreadingHTTPServer, SYSTEM
import base64
import re
import shlex
import secrets
import subprocess
import threading
import time
from askpass import Challenges

LIMIT = 24 * 1024 * 1024
BOOTSTRAP = r'''# Run inside a remote login bash. Stay attached for the lifetime of the tunnel.
set -e
umask 077
worker="$1/training/beemol_worker.py"
if [[ ! -f "$worker" || ! -r "$worker" ]]; then
  echo BEEMOL_WORKER_MISSING
  exit 1
fi
if command -v nvidia-smi >/dev/null; then
  gpu=$(timeout 5 nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -n 1)
  [[ -z $gpu ]] || echo "BEEMOL_GPU $gpu"
fi
exec "$1/env/bin/python" -I -u "$worker" --serve'''

class Session:
    def __init__(self, cfg):
        self.cfg = cfg
        self.auth = Challenges()
        self.model = cfg['model']
        self.models = []
        self.verified = None
        self.state = 'Disconnected'
        self.device = ''
        self.gpu = 'Unknown'
        self.process = self.active = None
        self.lock = threading.Lock()
        self.operation = threading.Lock()
        self.store_lock = threading.Lock()
        self.store_id = None
        self.checked = 0
        self.writer = threading.Lock()

    def live(self):
        return self.process is not None and self.process.poll() is None

    def status(self):
        if self.process and not self.live() and self.state != 'Error':
            self.state = 'Connection lost'
        if self.state == 'Connected' and time.monotonic()-self.checked > 15 and not self.store_lock.locked() and self.operation.acquire(False):
            try:
                self.update(self.request('refresh'))
            except (OSError, ValueError, KeyError):
                self.state = 'Connection lost'
            finally:
                self.operation.release()
        username, _, host = self.cfg['host'].rpartition('@')
        return dict(training_setup=True,project_scan=True, store=self.store_id if self.live() and self.state not in ('Connecting','Authentication required') else None, username=username, host=host, challenge=self.auth.current(), state=self.state, model=self.model, models=self.models,
                    gpu=self.device+self.gpu if self.live() else 'Unknown', connected=self.live(),
                    verified=self.verified, timeout=self.cfg['generation_timeout'])


    def cancel(self, request_id=None):
        with self.writer:
            if self.live() and self.active and request_id in (None,self.active):
                try:
                    self.send(dict(kind='cancel',id=self.active))
                except (OSError, ValueError):
                    pass

    def send(self, request):
        self.process.stdin.write(json.dumps(request)+'\n')
        self.process.stdin.flush()

    def update(self, info):
        self.models,self.model,self.gpu = info['models'],info['model'],info['gpu']
        self.checked = time.monotonic()

    def request(self, kind, emit=None, **payload):
        with self.store_lock:
            if not self.live() or not self.store_id:
                raise ValueError('Log in via SSH first.')
            if kind=='records' and payload.get('store')!=self.store_id:
                raise ValueError('Reconnect to access workstation records.')
            p=self.process
            timeout=self.cfg['generation_timeout'] if emit else self.cfg['load_timeout']
            timer=threading.Timer(timeout+30,p.terminate)
            timer.start()
            try:
                with self.writer:
                    if self.process is not p:
                        raise ValueError('SSH connection changed.')
                    self.active=payload.get('id') if emit else None
                    self.send(dict(payload,kind=kind))
                for line in p.stdout:
                    result=json.loads(line)
                    if 'error' in result:
                        raise ValueError(result['error'])
                    if 'event' not in result:
                        return result
                    if emit:
                        try:
                            emit(result['event'])
                        except OSError:
                            self.cancel()
                            emit=None
                raise ConnectionError('Workstation disconnected. Check the worker and reconnect.')
            finally:
                timer.cancel()
                self.active=None

    def records(self, data):
        return self.request('records',**{k:v for k,v in data.items() if k not in ('kind','emit','self')})

    def disconnect(self):
        self.auth.cancel()
        with self.lock:
            self.store_id = None
            self.verified = None
            p, self.process = self.process, None
            self.state = 'Disconnected'
            if p:
                if p.poll() is None:
                    p.terminate()
                    try:
                        p.wait(3)
                    except subprocess.TimeoutExpired:
                        p.kill()
                        p.wait()
                p.stdin.close()
                p.stdout.close()

    def connect(self, username):
        if not isinstance(username, str) or (username and not re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}', username)):
            raise ValueError('Enter just the SSH username.')
        if self.process and not self.live():
            self.disconnect()
        if self.live():
            try:
                self.update(self.request('refresh'))
                return
            except OSError:
                self.disconnect()
        cfg = self.cfg
        if not cfg['host']:
            raise ValueError('Set your SSH host and project in ~/.config/beemol/local.json.')
        if not re.fullmatch(r'[\w.][\w.@-]*', cfg['host']):
            raise ValueError('Invalid SSH alias.')
        command = shlex.join(['bash','-lc',BOOTSTRAP,'beemol',cfg['project']])
        self.state = 'Connecting'
        self.device = ''
        with self.auth.bridge() as prompt_env:
            env = {k:v for k,v in os.environ.items() if not k.startswith('BEEMOL_')}
            env.update(prompt_env)
            with self.lock:
                self.process = p = subprocess.Popen([
                    'ssh', *(['-l', username] if username else []), '-o','StrictHostKeyChecking=yes',
                    '-o','BatchMode=no','-o','ConnectTimeout=20','-T','-S','none','-o','ControlMaster=no','-o','ForkAfterAuthentication=no','-o','ExitOnForwardFailure=yes',
                    '-o','ServerAliveInterval=30','-o','ServerAliveCountMax=3',
                    cfg['host'].split('@')[-1] if username else cfg['host'],command],
                    env=env, start_new_session=True,
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
            self.state = 'Authentication required'
            def wait_for(marker):
                for line in p.stdout:
                    if line.strip() == 'BEEMOL_WORKER_MISSING':
                        raise ConnectionError('Upload beemol_worker.py to the workstation project training/ directory and reconnect.')
                    if line.strip() == 'BEEMOL_STORE_READY':
                        raise ConnectionError('Upload the updated beemol_worker.py and reconnect.')
                    if line.startswith('BEEMOL_GPU '):
                        self.device = line[11:].strip()[:80] + ' · '
                    if line.strip() == marker:
                        return
                raise ConnectionError('SSH or remote setup failed. Check your login, VPN and trusted host key.')

            wait_for('BEEMOL_WORKER_V2')
        self.state='Connecting'
        self.store_id=secrets.token_hex(16)
        keys=('model','temperature','num_ctx','num_predict','keep_alive','parallel',
              'load_timeout','generation_timeout','module')
        self.update(self.request('init',config={k:cfg[k] for k in keys}))

    def run(self,action,model=None,username='',**payload):
        if not self.operation.acquire(False):
            raise ValueError('BeeMolAI is busy.')
        try:
            if action=='connect':
                try:
                    self.connect(username)
                except Exception:
                    self.disconnect()
                    raise
            if action=='chat':
                if not model or model!=self.verified:
                    raise ValueError('Load the selected model first.')
                self.state='Generating response'
                self.request('chat',model=model,**payload)
            else:
                self.state='Loading model'
                self.update(self.request('load',model=model or self.model))
                self.verified=self.model
        finally:
            self.state=('Connected' if self.verified else 'Error') if self.live() else 'Disconnected'
            self.operation.release()


HOST = '127.0.0.1:8787'
ORIGIN = 'http://' + HOST


CONFIG_PATH = Path.home()/'.config'/'beemol'/'local.json'


def live_origin(value):
    """Allow exactly the local web origin selected by this installation."""
    if not value:
        return None
    url = urlsplit(value)
    if (url.scheme not in ('http', 'https') or url.hostname not in ('localhost', '127.0.0.1', '::1')
            or url.username is not None or url.password is not None
            or url.path not in ('', '/') or url.query or url.fragment or url.port == 0):
        raise ValueError('Set live_origin to a loopback origin without a path.')
    host = '[::1]' if url.hostname == '::1' else url.hostname
    if url.port and url.port != (443 if url.scheme == 'https' else 80):
        host += f':{url.port}'
    return f'{url.scheme}://{host}'


def settings(path=CONFIG_PATH):
    config = json.loads((ROOT/'ai/local.example.json').read_text())
    if path.is_file():
        config.update(json.loads(path.read_text()))
    else:
        config['host'] = ''
    return config


class LocalHandler(Handler):
    def allowed(self):
        origin = self.headers.get('Origin', ORIGIN)
        live = (origin == getattr(self.server, 'live_origin', None) and
                (self.path.startswith('/api/local/') or self.path == '/api/analyze'))
        return self.headers.get('Host') == HOST and (origin == ORIGIN or live)

    def end_headers(self):
        if self.path.startswith('/api/local/'):
            self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        if not self.allowed():
            return self.reply(403, {})
        path = urlsplit(self.path).path
        if path == '/api/local/status':
            return self.reply(200, self.server.session.status())
        file = (ROOT / (path.lstrip('/') or 'index.html')).resolve()
        if (file != ROOT/'index.html' and
            not any(folder in file.parents for folder in (ROOT/'assets',ROOT/'orbital-visualization'))):
            return super().do_GET()
        if not file.is_file():
            return self.reply(404, {})
        self.send_response(200)
        self.send_header('Content-Type', mimetypes.guess_type(file)[0] or 'application/octet-stream')
        self.send_header('X-Frame-Options','DENY')
        self.end_headers()
        self.wfile.write(file.read_bytes())

    def do_POST(self):
        if self.path == '/api/local/pdf':
            if (not self.allowed() or not self.headers.get('Origin') or
                    self.headers.get_content_type() != 'application/pdf'):
                return self.reply(403, {'error':'Use the local BeeMol page.'})
            try:
                size = int(self.headers.get('Content-Length',0))
                if not 0 < size <= LIMIT:
                    raise ValueError('Choose a PDF up to 24 MiB.')
                name = unquote(self.headers.get('X-Paper-Name','paper.pdf'))
                result = self.server.session.request('pdf',origin=self.headers['Origin'],name=name,
                    pdf=base64.b64encode(self.rfile.read(size)).decode('ascii'))
                return self.reply(200, result)
            except ValueError as exc:
                return self.reply(400, {'error':str(exc)})
            except Exception:
                return self.reply(500, {'error':'Could not store PDF text on the workstation.'})
        if (not self.allowed() or not self.headers.get('Origin') or
                self.headers.get_content_type() != 'application/json'):
            return self.reply(403, {'error':'Use the launcher page.'})
        if not self.path.startswith('/api/local/'):
            return super().do_POST()
        session = self.server.session
        action = self.path[len('/api/local/'):]
        try:
            size = int(self.headers.get('Content-Length', 0))
            if not 0 < size <= (16000000 if action == 'records' else 4096):
                raise ValueError('Invalid control request.')
            data = json.loads(self.rfile.read(size))
            if action == 'records':
                return self.reply(200,session.records(data))
            if action in ('papers','remove-paper'):
                return self.reply(200,session.request(action,origin=self.headers['Origin'],id=data.get('id')))
            if action == 'disconnect':
                session.disconnect()
            elif action == 'cancel':
                session.cancel(data['id'])
            elif action == 'answer':
                session.auth.answer(data['id'], data.pop('response'))
            elif action == 'connect':
                session.run('connect', username=data.get('username',''))
            elif action == 'load':
                session.run(action, data.get('model'))
            else:
                return self.reply(404, {})
            self.reply(200, session.status())
        except Exception as exc:
            self.reply(503, {'error':str(exc) or 'Check SSH and Ollama.'})

    def local_chat(self, data, question, evidence, context, history):
        session = self.server.session
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', self.headers['Origin'])
        self.send_header('Vary', 'Origin')
        self.send_header('Content-Type','application/x-ndjson')
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        def emit(event):
            self.wfile.write(json.dumps(event).encode()+b'\n')
            self.wfile.flush()
        try:
            emit({'evidence':evidence})
            session.run('chat', data.get('model'), emit=emit, id=data['id'], question=question,
                        paper=data.get('paper'), origin=self.headers['Origin'], system=SYSTEM,
                        evidence=evidence, context=context, history=history)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:
            emit({'error':str(exc) or 'Generation interrupted.'})


if __name__ == '__main__':
    config = settings()
    with ThreadingHTTPServer(('127.0.0.1',8787),LocalHandler) as server:
        server.session = Session(config)
        print('BeeMol', ORIGIN, '• SSH prompts appear in the Chat sidebar.')
        server.live_origin = None
        if '--live-server' in sys.argv:
            server.live_origin = live_origin(os.getenv('BEEMOL_LIVE_ORIGIN', config['live_origin']))
        if server.live_origin:
            print('Live Server enabled for', server.live_origin)
        else:
            webbrowser.open(ORIGIN)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.session.disconnect()
