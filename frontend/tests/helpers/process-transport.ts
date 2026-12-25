/** `Content-Length` framing, as the Rust backend does it in the app. */
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { connect } from 'node:net';
import type { Readable, Writable } from 'node:stream';
import type { Transport } from '../../src/transport/transport';

function framed(input: Readable, output: Writable) {
  let buffer = Buffer.alloc(0);
  let listener: (message: string) => void = () => {};
  input.on('data', (data: Buffer) => {
    buffer = Buffer.concat([buffer, data]);
    for (;;) {
      const header = buffer.indexOf('\r\n\r\n');
      if (header < 0) return;
      const length = Number(
        /Content-Length: (\d+)/i.exec(buffer.subarray(0, header).toString())![1],
      );
      const end = header + 4 + length;
      if (buffer.length < end) return;
      const message = buffer.subarray(header + 4, end).toString('utf8');
      buffer = buffer.subarray(end);
      listener(message);
    }
  });
  return {
    send(message: string) {
      output.write(`Content-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`);
    },
    onMessage(next: (message: string) => void) {
      listener = next;
    },
  };
}

/**
 * Removes a test's temporary folder. Windows keeps it locked while a program the server started
 * is still ending; a folder left behind in the temporary directory fails nothing.
 */
export const discard = (folder: string) =>
  rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});

export function processTransport(command: string, args: string[], cwd: string): Transport {
  const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stderr.resume();
  return {
    ...framed(child.stdout, child.stdin),
    onClose(next) {
      child.on('exit', (code) => next(`the process exited with code ${code}`));
      child.on('error', (error) => next(error.message));
    },
    close() {
      child.kill();
    },
  };
}

export function socketTransport(port: number): Transport {
  const socket = connect(port, '127.0.0.1');
  return {
    ...framed(socket, socket),
    onClose(next) {
      socket.on('close', () => next('the connection was closed'));
      socket.on('error', (error) => next(error.message));
    },
    close() {
      socket.destroy();
    },
  };
}
