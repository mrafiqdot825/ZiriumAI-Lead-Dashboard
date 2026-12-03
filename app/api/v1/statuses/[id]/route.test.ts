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
import { DELETE } from "./route";

describe("DELETE /api/v1/statuses/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 409 status_in_use if any lead or channel references the status", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 1, email: "admin@test.com", name: "Admin", role: "admin" },
      token: "tok",
    });

    vi.mocked(withUserTx).mockImplementation(async (_uid, fn) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: 15 }] })
          .mockResolvedValueOnce({ rows: [{ used: true }] }),
      };
      return fn(client as never);
    });

    const req = new Request("http://localhost/api/v1/statuses/15", {
      method: "DELETE",
    });
    const res = await DELETE(req, { params: Promise.resolve({ id: "15" }) });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("status_in_use");
  });
});
