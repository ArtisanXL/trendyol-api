import { describe, expect, it } from "vitest";
import { leadingBytes, matchSignature, prefix, type Signature } from "../src/file-type.ts";

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];
const JPEG = [0xff, 0xd8, 0xff];
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

const KINDS: readonly { signature: Signature; name: string }[] = [
  { signature: prefix(PDF), name: "pdf" },
  { signature: prefix(JPEG), name: "jpeg" },
  {
    signature: [
      { at: 0, bytes: ascii("RIFF") },
      { at: 8, bytes: ascii("WEBP") },
    ],
    name: "webp",
  },
];

describe("leadingBytes", () => {
  it("reads at most `length` leading bytes of a Uint8Array", async () => {
    const file = new Uint8Array([1, 2, 3, 4, 5]);
    expect([...(await leadingBytes(file, 3))]).toEqual([1, 2, 3]);
    expect([...(await leadingBytes(file, 12))]).toEqual([1, 2, 3, 4, 5]);
  });

  it("reads at most `length` leading bytes of a Blob", async () => {
    const file = new Blob([new Uint8Array([9, 8, 7, 6])]);
    expect([...(await leadingBytes(file, 2))]).toEqual([9, 8]);
    expect([...(await leadingBytes(file, 8))]).toEqual([9, 8, 7, 6]);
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
