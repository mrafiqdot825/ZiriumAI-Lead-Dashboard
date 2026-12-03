import { describe, expect, it } from "vitest";
import { CACHE_CONTROL_HEADERS, computeEtag, jsonResponse } from "./cache";

describe("HTTP cache classes", () => {
  it("never emits public Cache-Control for any class", () => {
    for (const header of Object.values(CACHE_CONTROL_HEADERS)) {
      expect(header).not.toContain("public");
    }
  });

  it("sets no-store and no ETag for class N", () => {
    const res = jsonResponse(null, { ok: true }, { cacheClass: "N" });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("etag")).toBeNull();
  });

  it("sets private short cache for class S without ETag", () => {
    const res = jsonResponse(null, { count: 4 }, { cacheClass: "S" });
    expect(res.headers.get("cache-control")).toBe("private, max-age=15, stale-while-revalidate=60");
    expect(res.headers.get("etag")).toBeNull();
  });

  it("sets ETag and returns 304 on matching If-None-Match for class R", () => {
    const payload = { items: [1, 2, 3] };
    const first = jsonResponse(null, payload, { cacheClass: "R" });
    expect(first.headers.get("cache-control")).toBe("private, no-cache");
    const etag = first.headers.get("etag");
    expect(etag).toBe(computeEtag(JSON.stringify(payload)));

    const req = new Request("http://localhost/api/v1/leads", {
      headers: { "If-None-Match": etag ?? "" },
    });
    const second = jsonResponse(req, payload, { cacheClass: "R" });
    expect(second.status).toBe(304);
    expect(second.headers.get("etag")).toBe(etag);
    expect(second.headers.get("cache-control")).toBe("private, no-cache");
  });

  it("supports weak ETag matching and long cache for class L", () => {
    const payload = { version: 1 };
    const etag = computeEtag(JSON.stringify(payload));
    const req = new Request("http://localhost/api/v1/bootstrap", {
      headers: { "If-None-Match": `W/${etag}` },
    });
    const res = jsonResponse(req, payload, { cacheClass: "L" });
    expect(res.status).toBe(304);
    expect(res.headers.get("cache-control")).toBe("private, max-age=300, stale-while-revalidate=3600");
  });
});
