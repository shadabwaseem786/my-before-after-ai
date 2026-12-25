import { cp, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
const source = 'node_modules/@mediapipe/tasks-vision/wasm';
const target = 'public/mediapipe/wasm';
if (!existsSync(source)) {
  console.warn('MediaPipe WASM directory not found; install dependencies first.');
  process.exit(0);
}
await mkdir('public/mediapipe', { recursive: true });
await cp(source, target, { recursive: true, force: true });
console.log('Copied MediaPipe WASM assets into public/mediapipe/wasm.');
