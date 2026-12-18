"""Loopback-only launcher. Authenticate through the local BeeMol sidebar."""
import json
import mimetypes
import os
import sys
import webbrowser
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT/'ai/backend'))
from server import Handler, ThreadingHTTPServer, SYSTEM
from ollama import Session, messages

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
        if (not self.allowed() or not self.headers.get('Origin') or
                self.headers.get_content_type() != 'application/json'):
            return self.reply(403, {'error':'Use the launcher page.'})
        if not self.path.startswith('/api/local/'):
            return super().do_POST()
        session = self.server.session
        action = self.path[len('/api/local/'):]
        try:
            size = int(self.headers.get('Content-Length', 0))
            if not 0 < size <= 4096:
                raise ValueError('Invalid control request.')
            data = json.loads(self.rfile.read(size))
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
            prompt = messages(SYSTEM, question, evidence, context, history, session.cfg)
            session.run('chat', data.get('model'), prompt, emit, data['id'])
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
