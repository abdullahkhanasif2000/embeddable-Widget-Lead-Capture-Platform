// `npm start`: run the API and the worker together, as two processes.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const children = ['server.js', 'worker.js'].map((file) =>
  spawn(process.execPath, [fileURLToPath(new URL(file, import.meta.url))], { stdio: 'inherit' }));

let closing = false;
const stop = (signal) => {
  if (closing) return;
  closing = true;
  for (const child of children) child.kill(signal);
};
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
for (const child of children) {
  child.on('exit', (code) => {
    stop('SIGTERM');
    process.exitCode = process.exitCode || code || 0;
  });
}
