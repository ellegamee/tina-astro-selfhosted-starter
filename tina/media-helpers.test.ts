import { describe, expect, it } from "vitest";
import {
  bytesToBase64,
  parseDataUrl,
  repoMediaPath,
  safeFilename,
  shortHash,
  uniqueName,
} from "./media-helpers";

describe("repoMediaPath", () => {
  it("joins directory and filename under the media root", () => {
    expect(repoMediaPath("", "photo.jpg")).toBe("public/uploads/photo.jpg");
    expect(repoMediaPath("/", "photo.jpg")).toBe("public/uploads/photo.jpg");
    expect(repoMediaPath("/uploads", "")).toBe("public/uploads/uploads");
  });

  it("rejects traversal and normalized absolute paths", () => {
    expect(() => repoMediaPath("../evil", "x.png")).toThrow();
    expect(() => repoMediaPath("..%2f", "x.png")).toThrow();
    // Absolute paths collapse to subdirectories, which the flat root rejects.
    expect(() => repoMediaPath("/etc", "passwd")).toThrow();
  });

  it("rejects control characters", () => {
    expect(() => repoMediaPath("a\nb", "x.png")).toThrow();
  });

  it("rejects subdirectories beyond the media root depth", () => {
    expect(() => repoMediaPath("a/b", "x.png")).toThrow();
  });
});

describe("safeFilename", () => {
  it("strips path separators and unsafe characters", () => {
    expect(safeFilename("../../etc/passwd")).toBe("etcpasswd");
    expect(safeFilename("photo (1).jpg")).toBe("photo (1).jpg");
  });

  it("throws when nothing usable remains", () => {
    expect(() => safeFilename("   ")).toThrow();
    expect(() => safeFilename("..")).toThrow();
  });
});

describe("uniqueName", () => {
  it("keeps the original name with an empty suffix", () => {
    expect(uniqueName("photo.jpg", "")).toBe("photo.jpg");
  });

  it("inserts the suffix before the extension", () => {
    expect(uniqueName("photo.jpg", "abc12345")).toBe("photo-abc12345.jpg");
    expect(uniqueName("noext", "abc12345")).toBe("noext-abc12345");
  });
});

describe("shortHash", () => {
  it("is deterministic and differs by content", () => {
    const a = shortHash(new Uint8Array([1, 2, 3]));
    const b = shortHash(new Uint8Array([1, 2, 3]));
    const c = shortHash(new Uint8Array([1, 2, 4]));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("parseDataUrl / bytesToBase64", () => {
  it("round-trips base64 payloads", () => {
    const bytes = new Uint8Array([104, 105]);
    const dataUrl = `data:image/png;base64,${bytesToBase64(bytes)}`;
    expect(parseDataUrl(dataUrl)).toEqual({
      mime: "image/png",
      bytes,
    });
  });

  it("rejects non-data urls", () => {
    expect(() => parseDataUrl("http://example.com/a.png")).toThrow();
  });
});
