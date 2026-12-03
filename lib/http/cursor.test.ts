import { describe, expect, it } from "vitest";
import { z } from "zod";
import { decodeCursor, encodeCursor, parseIfMatchVersion } from "./cursor";

describe("cursor and If-Match helpers", () => {
  it("encodes and decodes keyset cursors", () => {
    const schema = z.object({ id: z.number().int().positive() });
    const encoded = encodeCursor({ id: 1040 });
    expect(decodeCursor(encoded, schema)).toEqual({ id: 1040 });
  });

  it("returns null on malformed or invalid cursors", () => {
    const schema = z.object({ id: z.number().int().positive() });
    expect(decodeCursor("!!!not-base64!!!", schema)).toBeNull();
    expect(decodeCursor(encodeCursor({ id: -5 }), schema)).toBeNull();
  });

  it("parses If-Match versions with or without quotes and weak prefix", () => {
    expect(parseIfMatchVersion('"3"')).toBe(3);
    expect(parseIfMatchVersion('W/"12"')).toBe(12);
    expect(parseIfMatchVersion("7")).toBe(7);
    expect(parseIfMatchVersion('"0"')).toBeNull();
    expect(parseIfMatchVersion('"abc"')).toBeNull();
    expect(parseIfMatchVersion(null)).toBeNull();
  });
});
