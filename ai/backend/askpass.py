#!/usr/bin/env python3
"""Bridge OpenSSH's askpass process to one pending sidebar challenge."""
import os
import secrets
import socket
import sys
import tempfile
import threading
from contextlib import contextmanager


class Challenges:
    def __init__(self):
        self.lock = threading.Lock()
        self.pending = None

    def current(self):
        with self.lock:
            return self.pending[0] if self.pending else None

    def answer(self, token, value):
        if not isinstance(value, str) or any(c in value for c in '\r\n\0'):
            raise ValueError('Invalid SSH response.')
        with self.lock:
            if not self.pending or self.pending[0]['id'] != token:
                raise ValueError('SSH prompt expired. Try again.')
            _, client, done = self.pending
            self.pending = None
            try:
                client.sendall(value.encode() + b'\n')
            finally:
                done.set()

    def cancel(self):
        with self.lock:
            if self.pending:
                self.pending[2].set()
                self.pending = None

    @contextmanager
    def bridge(self):
        with tempfile.TemporaryDirectory(dir='/tmp') as folder, socket.socket(socket.AF_UNIX) as listener:
            path = folder + '/prompt'
            listener.bind(path)
            listener.listen(1)
            listener.settimeout(0.2)
            stopped = threading.Event()

            def serve():
                while not stopped.is_set():
                    try:
                        client, _ = listener.accept()
                    except socket.timeout:
                        continue
                    with client:
                        client.settimeout(3)
                        try:
                            text = client.recv(4096).decode(errors='replace')
                        except OSError:
                            continue
                        done = threading.Event()
                        with self.lock:
                            if stopped.is_set():
                                return
                            self.pending = ({'id':secrets.token_urlsafe(), 'text':text[:500]}, client, done)
                        done.wait(120)
                        self.cancel()

            thread = threading.Thread(target=serve, daemon=True)
            thread.start()
            try:
                yield dict(SSH_ASKPASS=os.path.abspath(__file__), SSH_ASKPASS_REQUIRE='force',
                           BEEMOL_PROMPT_SOCKET=path, DISPLAY=':0')
            finally:
                stopped.set()
                self.cancel()
                thread.join()


if __name__ == '__main__':
    with socket.socket(socket.AF_UNIX) as client:
        client.connect(os.environ['BEEMOL_PROMPT_SOCKET'])
        client.sendall(sys.argv[1].encode()[:4096])
        with client.makefile('rb') as stream:
            answer = stream.readline()
        if not answer:
            sys.exit(1)
        sys.stdout.buffer.write(answer)
