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

describe("GET /api/v1/drafts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("always returns Cache-Control: no-store (Class N)", async () => {
    mockWithReadQuery.mockResolvedValue({ items: [], next: null });
    const res = await GET(new Request("http://localhost/api/v1/drafts"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
