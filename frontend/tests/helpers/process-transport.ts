/** `Content-Length` framing over a child process, as the Rust backend does it in the app. */
import { spawn } from 'node:child_process';
import type { Transport } from '../../src/transport/transport';

export function processTransport(command: string, args: string[], cwd: string): Transport {
  const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = Buffer.alloc(0);
  let listener: (message: string) => void = () => {};
  child.stdout.on('data', (data: Buffer) => {
    buffer = Buffer.concat([buffer, data]);
    for (;;) {
      const header = buffer.indexOf('\r\n\r\n');
      if (header < 0) return;
      const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, header).toString())![1]);
      const end = header + 4 + length;
      if (buffer.length < end) return;
      const message = buffer.subarray(header + 4, end).toString('utf8');
      buffer = buffer.subarray(end);
      listener(message);
    }
  });
  child.stderr.resume();
  return {
    send(message) {
      child.stdin.write(`Content-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`);
    },
    onMessage(next) {
      listener = next;
    },
    onClose(next) {
      child.on('exit', (code) => next(`the process exited with code ${code}`));
      child.on('error', (error) => next(error.message));
    },
    close() {
      child.kill();
    },
  };
}
