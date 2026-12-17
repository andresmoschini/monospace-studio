import { describe, expect, it } from "vitest";
import {
  MAX_DECOMPRESSED_BYTES,
  MAX_SHARE_URL_LENGTH,
  decodeDiagramHash,
  encodeDiagramHash,
  extractDiagramHashParam,
} from "./url-codec.ts";

describe("share url codec (spec 0024)", () => {
  it("0024-A1: round-trips arbitrary diagram JSON through #d=v1.<deflate-raw+base64url>", async () => {
    const diagram = JSON.stringify({
      next_id: 3,
      shapes: [
        {
          kind: "box",
          id: 1,
          at: { x: 0, y: 0 },
          size: { width: 12, height: 3 },
          stroke: "light",
          text: "Café ✓\nline two",
        },
      ],
    });

    const hash = await encodeDiagramHash(diagram);
    expect(hash.startsWith("#d=v1.")).toBe(true);
    expect(hash).toMatch(/^#d=v1\.[A-Za-z0-9_-]+$/u);
    expect(extractDiagramHashParam(hash)).toBe(hash.slice("#d=v1.".length));
    expect(MAX_SHARE_URL_LENGTH).toBe(16_384);
    await expect(decodeDiagramHash(hash)).resolves.toBe(diagram);
  });

  it("0024-A1: rejects malformed payloads and unknown versions cleanly", async () => {
    expect(extractDiagramHashParam("")).toBeNull();
    expect(extractDiagramHashParam("#other=1")).toBeNull();
    expect(extractDiagramHashParam("#foo#d=v1.abc")).toBeNull();
    expect(() => extractDiagramHashParam("#d=v2.abc")).toThrow(
      "Unsupported shared diagram version",
    );
    expect(() => extractDiagramHashParam("#d=v1.")).toThrow("Invalid shared diagram payload");
    expect(() => extractDiagramHashParam("#d=v1.abc*")).toThrow("Invalid shared diagram payload");
    await expect(decodeDiagramHash("#d=v1.AAAA")).rejects.toThrow(
      "Corrupted shared diagram payload",
    );
    await expect(decodeDiagramHash("#d=v2.abc")).rejects.toThrow(
      "Unsupported shared diagram version",
    );
    await expect(decodeDiagramHash("#other=1")).rejects.toThrow("Missing shared diagram hash");
    await expect(decodeDiagramHash("#foo#d=v1.abc")).rejects.toThrow("Missing shared diagram hash");
  });

  it("0024-A1: rejects compressed payloads whose inflated size exceeds MAX_DECOMPRESSED_BYTES", async () => {
    const atLimit = "a".repeat(MAX_DECOMPRESSED_BYTES);
    const validHash = await encodeDiagramHash(atLimit);
    expect(validHash.length).toBeLessThan(MAX_SHARE_URL_LENGTH);
    await expect(decodeDiagramHash(validHash)).resolves.toBe(atLimit);

    const zipBomb = await encodeDiagramHash("a".repeat(MAX_DECOMPRESSED_BYTES + 1));
    expect(zipBomb.length).toBeLessThan(MAX_SHARE_URL_LENGTH);
    await expect(decodeDiagramHash(zipBomb)).rejects.toThrow("Shared diagram payload is too large");
  });
});
