// File-type sniffing: a file's type comes from its leading bytes, never from a name or a declared MIME type.
// Each caller keeps its own accepted kinds, names and messages; this module only reads and matches bytes.

/** `bytes` must appear at offset `at`. */
export interface ByteCheck {
  at: number;
  bytes: readonly number[];
}

/** A file kind's magic: every check must hold. */
export type Signature = readonly ByteCheck[];

/** The signature of a kind identified by its first bytes. */
export const prefix = (bytes: readonly number[]): Signature => [{ at: 0, bytes }];

/** The first `length` bytes of `file` (fewer when it is shorter); a `Blob` is only read that far. */
export async function leadingBytes(file: Blob | Uint8Array, length: number): Promise<Uint8Array> {
  return file instanceof Blob
    ? new Uint8Array(await file.slice(0, length).arrayBuffer())
    : file.subarray(0, length);
}

/** The first of `kinds` whose signature `head` matches, or `undefined`. */
export function matchSignature<K extends { signature: Signature }>(
  head: Uint8Array,
  kinds: readonly K[],
): K | undefined {
  return kinds.find(({ signature }) =>
    signature.every(({ at, bytes }) => bytes.every((byte, i) => head[at + i] === byte)),
  );
}
