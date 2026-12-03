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

describe("PATCH /api/v1/accounts/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks platform change when account is already in use", async () => {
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
                id: 3,
                name: "Wahaj",
                platform: "linkedin",
                owner_user_id: null,
                daily_request_limit: 25,
                weekly_request_limit: 100,
                active: true,
                created_at: new Date(),
              },
            ],
          })
          .mockResolvedValueOnce({ rows: [{ used: true }] }),
      };
      return fn(client as never);
    });

    const req = new Request("http://localhost/api/v1/accounts/3", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: "email" }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: "3" }) });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("platform_in_use");
  });
});
