
import argparse
import json
import os
from pathlib import Path
import queue
import subprocess
import threading
import time
import uuid


class WhatsAppSender:
    def __init__(self, group_name, startup_timeout=180):
        group_names = [group_name] if isinstance(group_name, str) else list(group_name)
        if not group_names or any(not isinstance(name, str) or not name.strip() for name in group_names):
            raise ValueError('Provide at least one nonempty group name.')
        self.group_names = list(dict.fromkeys(group_names))
        self._events = queue.Queue()
        self._lock = threading.Lock()
        self._broken = False
        script = Path(__file__).resolve().with_name('whatsapp_sender.js')
        self.process = subprocess.Popen(
            ['node', str(script)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            # Inherit stderr so the QR code remains visible in your terminal.
            stderr=None,
            text=True,
            encoding='utf-8',
            bufsize=1,
            env={**os.environ, 'WA_GROUP_NAMES': json.dumps(self.group_names)},
        )
        threading.Thread(target=self._read_output, daemon=True).start()
        try:
            phase = 'waiting for QR scan and authentication'
            deadline = time.monotonic() + startup_timeout
            while True:
                try:
                    event = self._next_event(max(0, deadline - time.monotonic()))
                except TimeoutError:
                    raise TimeoutError(
                        f'WhatsApp startup timed out after {startup_timeout}s while {phase}. '
                        'No messages were sent. Restart to try again.'
                    ) from None
                if event.get('event') == 'ready':
                    break
                self._raise_event(event)
                next_phase = {
                    'authenticated': 'loading WhatsApp',
                    'resolving_groups': 'reading chats and resolving target groups',
                }.get(event.get('event'))
                if next_phase and next_phase != phase:
                    phase = next_phase
                    deadline = time.monotonic() + startup_timeout
        except BaseException:
            self.close()
            raise

    def _read_output(self):
        try:
            for line in self.process.stdout:
                try:
                    self._events.put(json.loads(line))
                except json.JSONDecodeError:
                    self._events.put({'event': 'fatal', 'error': 'Unexpected non-JSON sender output.'})
        finally:
            self._events.put({'event': 'fatal', 'error': 'Sender process ended.'})

    def _next_event(self, timeout):
        try:
            return self._events.get(timeout=timeout)
        except queue.Empty:
            raise TimeoutError('No sender response. Check the terminal; do not retry a send blindly.') from None

    @staticmethod
    def _raise_event(event):
        if event.get('event') in {'fatal', 'disconnected', 'auth_failure', 'error'}:
            raise RuntimeError(event.get('error', 'Sender failed.'))

    def send(self, message, timeout=None):
        if not isinstance(message, str) or not message.strip():
            raise ValueError('Provide one nonempty text message.')
        if timeout is None:
            timeout = 60 * len(self.group_names)
        with self._lock:
            if self._broken or self.process.poll() is not None:
                raise RuntimeError('Sender unavailable. Check WhatsApp and restart the client.')
            request_id = uuid.uuid4().hex
            try:
                self.process.stdin.write(json.dumps({'id': request_id, 'message': message}) + '\n')
                self.process.stdin.flush()
                deadline = time.monotonic() + timeout
                while True:
                    event = self._next_event(max(0, deadline - time.monotonic()))
                    self._raise_event(event)
                    if event.get('id') == request_id and event.get('event') == 'submitted':
                        return event  # Submitted does not guarantee recipient delivery.
            except BaseException:
                self._broken = True
                raise

    def close(self):
        if self.process.poll() is None:
            try:
                self.process.stdin.close()
            except OSError:
                pass
            try:
                self.process.wait(timeout=12)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
        self.process.stdout.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Send one WhatsApp message per input using a process pipe.')
    parser.add_argument('--group', required=True, action='append',
                        help='Exact group name; repeat --group to send to multiple groups.')
    args = parser.parse_args()
    try:
        with WhatsAppSender(args.group) as sender:
            print('Connected. Enter a message, or /quit to stop. Each entry sends immediately.')
            while True:
                try:
                    message = input('Message: ')
                except EOFError:
                    break
                if message == '/quit':
                    break
                if message.strip():
                    print(sender.send(message))
    except KeyboardInterrupt:
        pass
    except (OSError, RuntimeError, TimeoutError, ValueError) as error:
        parser.exit(1, f'{error}\n')
