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

function makeCtx(id: string) {
  return { params: Promise.resolve({ id }) } as unknown as RouteContext<"/api/v1/accounts/[id]/today">;
}

describe("GET /api/v1/accounts/[id]/today", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("returns 400 for non-numeric account id", async () => {
    const res = await GET(new Request("http://localhost/api/v1/accounts/abc/today"), makeCtx("abc"));
    expect(res.status).toBe(400);
  });

  it("returns 404 when account does not exist", async () => {
    mockWithReadQuery.mockImplementation(async (fn: (client: unknown) => Promise<unknown>) => {
      const fakeClient = {
        query: vi.fn().mockResolvedValueOnce({ rows: [] }),
      };
      return fn(fakeClient);
    });

    const res = await GET(new Request("http://localhost/api/v1/accounts/999/today"), makeCtx("999"));
    expect(res.status).toBe(404);
  });

  it("returns 200 with class S Cache-Control and computes limit_reached accurately", async () => {
    mockWithReadQuery.mockImplementation(async (fn: (client: unknown) => Promise<unknown>) => {
      const fakeClient = {
        query: vi
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                id: "7",
                name: "Hamza",
                platform: "linkedin",
                daily_request_limit: 20,
                weekly_request_limit: 100,
              },
            ],
          })
          .mockResolvedValueOnce({
            rows: [{ daily_used: 20, weekly_used: 45 }],
          }),
      };
      return fn(fakeClient);
    });

    const res = await GET(new Request("http://localhost/api/v1/accounts/7/today"), makeCtx("7"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(
      "private, max-age=15, stale-while-revalidate=60",
    );

    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      account_id: 7,
      name: "Hamza",
      platform: "linkedin",
      daily_used: 20,
      daily_limit: 20,
      daily_remaining: 0,
      weekly_used: 45,
      weekly_limit: 100,
      weekly_remaining: 55,
      limit_reached: true,
    });
  });
});
