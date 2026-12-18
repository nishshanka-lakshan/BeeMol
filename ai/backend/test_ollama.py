import io
import json
import os
import socket
import sys
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import Mock, patch

import server
from ollama import Session, messages

AI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AI))
import start_beemol as launcher

CFG = json.loads((AI/'local.example.json').read_text())


def ssh(output='BEEMOL_READY\n'):
    process = Mock(stdin=io.StringIO(), stdout=io.StringIO(output))
    process.poll.return_value = None
    return process


class TunnelTests(unittest.TestCase):
    def setUp(self):
        self.session = Session(dict(CFG, port=0))
        self.session.api = Mock(side_effect=lambda path,*args:{
            'version':{'version':'1'}, 'tags':{'models':[{'name':CFG['model']}]},
            'ps':{'models':[]}, 'generate':{}, 'show':{}}[path])
        self.addCleanup(self.session.disconnect)

    @patch('ollama.subprocess.Popen')
    def test_reuse_reconnect(self, popen):
        first = ssh()
        popen.side_effect = [first, ssh()]
        with patch.dict(os.environ, BEEMOL_MODEL_API_KEY='secret'):
            self.session.run('connect')
        self.assertNotIn('BEEMOL_MODEL_API_KEY', popen.call_args.kwargs['env'])
        self.assertEqual(first.stdin.getvalue(), '')
        self.session.run('connect')
        self.assertEqual(popen.call_count, 1)
        self.assertEqual(self.session.api.call_args_list[-4].args[1]['keep_alive'], CFG['keep_alive'])
        first.poll.return_value = 255
        self.assertEqual(self.session.status()['state'], 'Connection lost')
        self.session.run('connect')
        self.assertEqual(popen.call_count, 2)

    @patch('ollama.subprocess.Popen')
    def test_start(self, popen):
        popen.return_value = ssh('BEEMOL_READY\nBEEMOL_STARTED\n')
        self.session.api.side_effect = [ConnectionResetError(), {'version':'1'},
            {'models':[{'name':CFG['model']}]}, {'models':[]}, {}, {}, {'version':'1'},
            {'models':[{'name':CFG['model']}]}, {'models':[{'name':CFG['model'],'size_vram':1}]}]
        self.session.run('connect')
        self.assertEqual(popen.return_value.stdin.getvalue(), 'start\n')
        self.assertEqual(self.session.gpu, 'GPU active')

    @patch('ollama.subprocess.Popen')
    def test_auth_cancel(self, popen):
        popen.return_value = ssh('')
        with self.assertRaises(ConnectionError):
            self.session.run('connect')
        self.assertFalse(self.session.live())

    @patch('ollama.subprocess.Popen')
    def test_missing(self, popen):
        popen.return_value = ssh()
        self.session.model = 'missing'
        with self.assertRaisesRegex(ValueError, 'unavailable'):
            self.session.run('connect')
        self.assertEqual(self.session.models, [CFG['model']])
        self.assertTrue(self.session.live())
        self.session.run('load', CFG['model'])
        self.assertEqual(self.session.verified, CFG['model'])

    def test_cloud_model_blocked(self):
        self.session.process = ssh()
        self.session.models = [CFG['model']]
        self.session.api.side_effect = [{'remote_host':'https://example.invalid'}]
        with self.assertRaisesRegex(ValueError, 'Cloud'):
            self.session.run('load')
        self.assertIsNone(self.session.verified)
        with self.assertRaisesRegex(ValueError, 'Load'):
            self.session.run('chat')
        self.assertEqual(self.session.api.call_count, 1)

    def test_port_conflict(self):
        with socket.socket() as listener:
            listener.bind(('127.0.0.1',0))
            listener.listen()
            self.session.cfg['port'] = listener.getsockname()[1]
            with self.assertRaisesRegex(ValueError, 'port in use'):
                self.session.run('connect')

    def test_cancel(self):
        sock, peer = socket.socketpair()
        with sock, peer:
            self.session.active = ('a',sock)
            self.session.cancel('a')
            self.assertEqual(peer.recv(1), b'')

    def test_history_limit(self):
        prompt = messages('', 'why', {'datasets':[]}, {},
                          [{'role':'user','content':'x'*20000}], CFG)
        self.assertEqual(len(prompt),2)

class FakeOllama(server.BaseHTTPRequestHandler):
    def do_POST(self):
        self.server.received = (self.path, self.headers, json.loads(self.rfile.read(int(self.headers['Content-Length']))))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"message":{"content":"Hi"}}\n{"done":true,"eval_count":1,"eval_duration":100}\n')


class EndToEnd(unittest.TestCase):
    def serve(self, handler):
        httpd = server.ThreadingHTTPServer(('127.0.0.1',0), handler)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        return httpd

    def test_private_settings(self):
        self.assertEqual(launcher.settings(Path('/nonexistent/beemol.json'))['host'], '')
        self.assertIsNone(launcher.live_origin(''))
        self.assertEqual(launcher.live_origin('http://localhost:6317/'), 'http://localhost:6317')
        for origin in ('https://example.org', 'http://localhost.evil.invalid',
                       'http://user@localhost', 'http://localhost:8000/site', 'file:///'):
            with self.assertRaises(ValueError):
                launcher.live_origin(origin)

    def test_live_server_opt_in(self):
        gateway = self.serve(launcher.LocalHandler)
        gateway.session = Mock()
        gateway.session.status.return_value = {'state':'Connected'}
        client = HTTPConnection('127.0.0.1', gateway.server_port, timeout=5)
        self.addCleanup(client.close)
        headers = {'Host':launcher.HOST, 'Origin':'http://localhost:6317', 'Content-Type':'application/json'}
        for enabled, expected in [(False,403), (True,200)]:
            gateway.live_origin = headers['Origin'] if enabled else None
            client.request('POST','/api/local/connect','{}',headers)
            response = client.getresponse()
            self.assertEqual(response.status, expected)
            response.read()
        gateway.session.run.assert_called_once_with('connect', username='')
        client.request('OPTIONS','/api/analyze',headers=headers)
        self.assertEqual(client.getresponse().getheader('Access-Control-Allow-Origin'), 'http://localhost:6317')

    def test_local_stream_and_origin(self):
        fake = self.serve(FakeOllama)
        gateway = self.serve(launcher.LocalHandler)
        session = gateway.session = Session(dict(CFG,port=fake.server_port))
        session.process = ssh()
        session.models = [session.model]
        session.verified = session.model
        self.addCleanup(session.disconnect)
        headers = {'Host':launcher.HOST,'Origin':launcher.ORIGIN,'Content-Type':'application/json'}
        client = HTTPConnection('127.0.0.1',gateway.server_port,timeout=5)
        self.addCleanup(client.close)
        client.request('POST','/api/local/connect','{}',dict(headers,Origin='https://evil.invalid'))
        self.assertEqual(client.getresponse().status,403)
        history = [{'role':'user','content':'prior'}]
        data = dict(provider='beemolai',id='test',question='q',history=history,
                    context={'formula':'H2'},datasets=[dict(timeUnit='atomic_unit',points=[[0,1],[1,0]])])
        with patch.dict(os.environ, BEEMOL_MODEL_API_KEY='secret'):
            client.request('POST','/api/analyze',json.dumps(data),headers)
            events = [json.loads(line) for line in client.getresponse()]
        self.assertEqual(events[0]['evidence']['datasets'][0]['count'],2)
        self.assertEqual(events[1]['message']['content'],'Hi')
        self.assertTrue(events[2]['done'])
        path, headers, body = fake.received
        self.assertEqual(path,'/api/chat')
        self.assertNotIn('Authorization',headers)
        self.assertEqual(body['messages'][1],history[0])
        self.assertIn('H2',body['messages'][-1]['content'])
        self.assertNotIn('points',str(body))


class SidebarLogin(unittest.TestCase):
    def test_prompt_sequence(self):
        import subprocess
        import time
        session = Session(CFG)
        with session.auth.bridge() as env:
            for prompt in ('Password:', 'Verification code:'):
                with subprocess.Popen([env['SSH_ASKPASS'], prompt], env={**os.environ, **env},
                                      stdout=subprocess.PIPE) as child:
                    for _ in range(100):
                        challenge = session.status()['challenge']
                        if challenge:
                            break
                        time.sleep(.02)
                    self.assertEqual(challenge['text'], prompt)
                    with self.assertRaises(ValueError):
                        session.auth.answer('stale','dummy')
                    session.auth.answer(challenge['id'],'dummy')
                    self.assertEqual(child.communicate(timeout=3)[0], b'dummy\n')
                    self.assertIsNone(session.auth.current())
                    self.assertNotIn('dummy', str(session.status()))

    def test_fixed_host(self):
        session = Session(CFG)
        for name in ('someone@else', '-o', 'x y'):
            with self.assertRaises(ValueError):
                session.connect(name)
