/**
 * A duplex channel carrying whole protocol messages. The app implements it with a process
 * started by the backend; tests implement it with a Node child process.
 */
export interface Transport {
  send(message: string): void;
  onMessage(listener: (message: string) => void): void;
  onClose(listener: (reason: string) => void): void;
  close(): void;
}
