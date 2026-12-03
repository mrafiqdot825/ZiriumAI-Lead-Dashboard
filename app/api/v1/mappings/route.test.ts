import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAuth = vi.fn();
const mockWithReadQuery = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/auth/session", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));
vi.mock("@/lib/db/pool", () => ({
  withReadQuery: (...args: unknown[]) => mockWithReadQuery(...args),
}));

import { GET } from "./route";

describe("GET /api/v1/mappings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("returns class L Cache-Control + ETag and 304 on match", async () => {
    mockWithReadQuery.mockResolvedValue([
      { mapping_id: "shagufta.wahaj_linkedin", version: 1, header_fingerprint: [], body: {} },
    ]);

    const first = await GET(new Request("http://localhost/api/v1/mappings"));
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe(
      "private, max-age=300, stale-while-revalidate=3600",
    );
    const etag = first.headers.get("etag");
    expect(etag).toBeTruthy();

    const second = await GET(
      new Request("http://localhost/api/v1/mappings", {
        headers: { "If-None-Match": etag ?? "" },
      }),
    );
    expect(second.status).toBe(304);
  });
});
