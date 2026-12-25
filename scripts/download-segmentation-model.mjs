import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const url = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
const target = 'public/models/selfie_segmenter.tflite';
const expectedSize = 249537;
const expectedSha256 = '191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b';

await mkdir('public/models', { recursive: true });
console.log('Downloading the official Google MediaPipe Selfie Segmenter model…');
const response = await fetch(url, { redirect: 'follow' });
if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
const bytes = Buffer.from(await response.arrayBuffer());
const hash = createHash('sha256').update(bytes).digest('hex');
if (bytes.length !== expectedSize || hash !== expectedSha256) {
  throw new Error(`Model verification failed. Size=${bytes.length}; SHA-256=${hash}. File was not installed.`);
}
await writeFile(target, bytes);
console.log(`Verified and installed ${target} (${bytes.length} bytes).`);
