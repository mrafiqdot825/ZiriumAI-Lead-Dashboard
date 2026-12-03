import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/db/pool", () => ({
  query: vi.fn().mockResolvedValue({ rows: [{ ok: 1 }] }),
}));

import { GET } from "./route";

describe("GET /api/v1/health", () => {
  it("returns 200 with Cache-Control: no-store", async () => {
    const req = new Request("http://localhost/api/v1/health");
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { ok: boolean; db: string };
    expect(body.ok).toBe(true);
    expect(body.db).toBe("up");
  });
});
