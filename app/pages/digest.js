// Hashes a file of any size in slices, so memory stays flat and the page keeps painting.
import { Sha256, toHex } from '../engine/hash.js';
import { createPace } from './pace.js';

const SLICE = 2 * 1024 * 1024;

/** `progress` gets the finished share between 0 and 1. */
export async function digestOf(blob, { progress, signal } = {}) {
  const hash = new Sha256();
  const rest = createPace();
  for (let at = 0; at < blob.size; at += SLICE) {
    hash.update(new Uint8Array(await blob.slice(at, at + SLICE).arrayBuffer()));
    signal?.throwIfAborted();
    progress?.(Math.min(1, (at + SLICE) / blob.size));
    await rest();
  }
  return toHex(hash.digest());
}
