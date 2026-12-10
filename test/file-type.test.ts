import { describe, expect, it } from "vitest";
import { leadingBytes, matchSignature, prefixSignature, type Signature } from "../src/file-type.ts";

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];
const JPEG = [0xff, 0xd8, 0xff];
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

const KINDS: readonly { signature: Signature; name: string }[] = [
  { signature: prefixSignature(PDF), name: "pdf" },
  { signature: prefixSignature(JPEG), name: "jpeg" },
  {
    signature: [
      { at: 0, bytes: ascii("RIFF") },
      { at: 8, bytes: ascii("WEBP") },
    ],
    name: "webp",
  },
];

describe("leadingBytes", () => {
  // The longest check of KINDS ends at offset 12 ("WEBP" at 8).
  it("reads as many leading bytes of a Uint8Array as the signatures look at", async () => {
    const file = new Uint8Array(Array.from({ length: 20 }, (_, i) => i));
    expect([...(await leadingBytes(file, KINDS))]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect([...(await leadingBytes(file, [{ signature: prefixSignature(JPEG) }]))]).toEqual([
      0, 1, 2,
    ]);
  });

  it("reads as many leading bytes of a Blob as the signatures look at", async () => {
    const file = new Blob([new Uint8Array([9, 8, 7, 6])]);
    expect([...(await leadingBytes(file, [{ signature: prefixSignature(JPEG) }]))]).toEqual([
      9, 8, 7,
    ]);
  });

  it("returns a shorter file whole", async () => {
    expect([...(await leadingBytes(new Uint8Array([1, 2]), KINDS))]).toEqual([1, 2]);
    expect([...(await leadingBytes(new Blob([new Uint8Array([3])]), KINDS))]).toEqual([3]);
  });
});

describe("matchSignature", () => {
  it("returns the first kind whose every byte check matches", () => {
    expect(matchSignature(new Uint8Array([...PDF, 0x31]), KINDS)?.name).toBe("pdf");
    expect(matchSignature(new Uint8Array([...JPEG, 0xe0]), KINDS)?.name).toBe("jpeg");
  });

  it("checks bytes at offsets, ignoring the bytes in between", () => {
    const webp = new Uint8Array([...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBP")]);
    expect(matchSignature(webp, KINDS)?.name).toBe("webp");
    const wave = new Uint8Array([...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WAVE")]);
    expect(matchSignature(wave, KINDS)).toBeUndefined();
  });

  it("matches nothing when the head is shorter than a signature or unknown", () => {
    expect(matchSignature(new Uint8Array([0x25, 0x50]), KINDS)).toBeUndefined();
    expect(matchSignature(new Uint8Array(ascii("RIFF")), KINDS)).toBeUndefined();
    expect(matchSignature(new Uint8Array([0, 0, 0, 0, 0]), KINDS)).toBeUndefined();
    expect(matchSignature(new Uint8Array(), KINDS)).toBeUndefined();
  });
});
