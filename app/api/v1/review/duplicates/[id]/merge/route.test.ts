import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("@/lib/db/pool", () => ({
  withUserTx: vi.fn(),
}));
vi.mock("@/lib/leads/detail", () => ({
  fetchLeadDetail: vi.fn(),
}));

import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { fetchLeadDetail } from "@/lib/leads/detail";
import { POST } from "./route";

describe("POST /api/v1/review/duplicates/[id]/merge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects keep_id that does not match either lead in the pair", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@b.com", name: "Admin", role: "admin" },
      token: "tok",
    });

    vi.mocked(withUserTx).mockImplementation(async (_uid, fn) => {
      const client = {
        query: vi.fn().mockResolvedValue({
          rows: [{ id: 5, lead_a_id: 10, lead_b_id: 20, state: "open" }],
        }),
      };
      return fn(client as never);
    });

    const req = new Request("http://localhost/api/v1/review/duplicates/5/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keep_id: 999 }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "5" }) });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("invalid_keep_id");
  });

  it("merges valid pair with lead_merge and returns no-store header", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@b.com", name: "Admin", role: "admin" },
      token: "tok",
    });

    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [{ id: 5, lead_a_id: 10, lead_b_id: 20, state: "open" }],
      })
      .mockResolvedValueOnce({ rows: [] });

    vi.mocked(withUserTx).mockImplementation(async (_uid, fn) => {
      return fn({ query: queryMock } as never);
    });
    vi.mocked(fetchLeadDetail).mockResolvedValue({ id: 10, display_name: "Ada" } as never);

    const req = new Request("http://localhost/api/v1/review/duplicates/5/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keep_id: 10 }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "5" }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(queryMock).toHaveBeenCalledWith("select lead_merge($1, $2)", [10, 20]);
    const body = (await res.json()) as { merged: boolean; dropped_id: number };
    expect(body.merged).toBe(true);
    expect(body.dropped_id).toBe(20);
  });
});
