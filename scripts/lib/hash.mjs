import { createHash } from 'node:crypto';
import fs from 'node:fs';

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function sha256File(file) {
  return sha256(fs.readFileSync(file));
}
