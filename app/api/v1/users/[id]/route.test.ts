import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("@/lib/db/pool", () => ({
  withUserTx: vi.fn(),
}));

import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { PATCH } from "./route";

describe("PATCH /api/v1/users/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks deactivating the last active admin with 409 last_admin", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 1, email: "admin@test.com", name: "Admin", role: "admin" },
      token: "tok",
    });

    vi.mocked(withUserTx).mockImplementation(async (_uid, fn) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                id: 1,
                email: "admin@test.com",
                name: "Admin",
                role: "admin",
                active: true,
                created_at: new Date(),
              },
            ],
          })
          .mockResolvedValueOnce({ rows: [{ cnt: 0 }] }),
      };
      return fn(client as never);
    });

    const req = new Request("http://localhost/api/v1/users/1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: false }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: "1" }) });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("last_admin");
  });

  it("revokes app_session rows when deactivating a manager", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 1, email: "admin@test.com", name: "Admin", role: "admin" },
      token: "tok",
    });

    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            id: 2,
            email: "mgr@test.com",
            name: "Manager",
            role: "manager",
            active: true,
            created_at: new Date(),
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 2,
            email: "mgr@test.com",
            name: "Manager",
            role: "manager",
            active: false,
            created_at: new Date(),
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    vi.mocked(withUserTx).mockImplementation(async (_uid, fn) =>
      fn({ query: queryMock } as never),
    );

    const req = new Request("http://localhost/api/v1/users/2", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: false }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: "2" }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(queryMock).toHaveBeenCalledWith(
      "delete from app_session where user_id = $1",
      [2],
    );
  });
});
