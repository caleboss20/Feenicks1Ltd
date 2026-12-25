import { describe, expect, it } from "vitest";
import { detectImageType } from "./imageCheck";

const bytes = (...values: number[]) => new Uint8Array(values);

describe("detectImageType", () => {
  it("knows a JPEG, a PNG and a WebP by their first bytes", () => {
    expect(detectImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))).toBe("image/jpeg");
    expect(detectImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("image/png");
    expect(detectImageType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))).toBe("image/webp");
  });

  it("refuses anything else, whatever it is called", () => {
    expect(detectImageType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImageType(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
    expect(detectImageType(bytes(0x4d, 0x5a))).toBeNull(); // a Windows program
    expect(detectImageType(bytes())).toBeNull();
    // "RIFF" without "WEBP" (e.g. a WAV sound file)
    expect(detectImageType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45))).toBeNull();
  });
});
