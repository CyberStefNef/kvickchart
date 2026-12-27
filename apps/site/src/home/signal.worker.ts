/** Computes the measurements away from the page, and hands them over without a copy. */
import { measure } from "./signal.ts";

const values = measure();
(self as unknown as { postMessage(message: Float32Array, transfer: readonly ArrayBufferLike[]): void })
  .postMessage(values, [values.buffer]);
