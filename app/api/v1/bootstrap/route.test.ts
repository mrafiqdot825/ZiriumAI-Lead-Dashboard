import { beforeEach, describe, expect, it, vi } from "vitest";
import { problems } from "@/lib/http/problem";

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

describe("GET /api/v1/bootstrap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireAuth.mockResolvedValue({ ok: false, response: problems.unauthorized() });
    const res = await GET(new Request("http://localhost/api/v1/bootstrap"));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("returns 200 with class L Cache-Control + ETag, and 304 on matching If-None-Match", async () => {
    const user = { id: 1, email: "a@x.com", name: "Admin", role: "admin" as const };
    mockRequireAuth.mockResolvedValue({ ok: true, user, token: "tok" });
    mockWithReadQuery.mockImplementation(async (fn: (client: unknown) => Promise<unknown>) => {
      const fakeClient = {
        query: vi
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                id: "1",
                name: "Wahaj",
                platform: "linkedin",
                owner_user_id: "1",
                daily_request_limit: 20,
                weekly_request_limit: 100,
              },
            ],
          })
          .mockResolvedValueOnce({ rows: [{ id: "10", name: "Dubai", kind: "list" }] })
          .mockResolvedValueOnce({
            rows: [
              { id: 1, code: "replied", label: "Replied", sort_order: 60, kind: "open", color: "#10b981" },
            ],
          })
          .mockResolvedValueOnce({ rows: [{ id: "2", name: "parked" }] })
          .mockResolvedValueOnce({ rows: [] })
          .mockResolvedValueOnce({ rows: [] })
          .mockResolvedValueOnce({ rows: [] }),
      };
      return fn(fakeClient);
    });

    const first = await GET(new Request("http://localhost/api/v1/bootstrap"));
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("private, max-age=300, stale-while-revalidate=3600");
    const etag = first.headers.get("etag");
    expect(etag).toBeTruthy();

    const body = (await first.json()) as {
      user: { id: number };
      accounts: Array<{ id: number; name: string }>;
    };
    expect(body.user.id).toBe(1);
    expect(body.accounts[0]).toMatchObject({ id: 1, name: "Wahaj" });

    // Second request with If-None-Match returns 304
    mockWithReadQuery.mockImplementation(async (fn: (client: unknown) => Promise<unknown>) => {
      const fakeClient = {
        query: vi
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                id: "1",
                name: "Wahaj",
                platform: "linkedin",
                owner_user_id: "1",
                daily_request_limit: 20,
                weekly_request_limit: 100,
              },
            ],
          })
          .mockResolvedValueOnce({ rows: [{ id: "10", name: "Dubai", kind: "list" }] })
          .mockResolvedValueOnce({
            rows: [
              { id: 1, code: "replied", label: "Replied", sort_order: 60, kind: "open", color: "#10b981" },
            ],
          })
          .mockResolvedValueOnce({ rows: [{ id: "2", name: "parked" }] })
          .mockResolvedValueOnce({ rows: [] })
          .mockResolvedValueOnce({ rows: [] })
          .mockResolvedValueOnce({ rows: [] }),
      };
      return fn(fakeClient);
    });

    const second = await GET(
      new Request("http://localhost/api/v1/bootstrap", {
        headers: { "If-None-Match": etag ?? "" },
      }),
    );
    expect(second.status).toBe(304);
  });
});
