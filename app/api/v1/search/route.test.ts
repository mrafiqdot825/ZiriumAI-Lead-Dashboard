import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAuth = vi.fn();
const mockWithReadQuery = vi.fn();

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

describe("GET /api/v1/search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("returns empty items without hitting DB when q has fewer than 3 chars", async () => {
    const res = await GET(new Request("http://localhost/api/v1/search?q=al"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(
      "private, max-age=15, stale-while-revalidate=60",
    );
    expect(mockWithReadQuery).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ items: [] });
  });
});
