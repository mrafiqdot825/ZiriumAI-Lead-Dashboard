import { beforeEach, describe, expect, it, vi } from "vitest";
import { problems } from "@/lib/http/problem";

const mockRequireAuth = vi.fn();
const mockWithUserTx = vi.fn();

vi.mock("next/server", () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/auth/session", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));

vi.mock("@/lib/db/pool", () => ({
  withUserTx: (...args: unknown[]) => mockWithUserTx(...args),
}));

import { POST } from "./route";

describe("POST /api/v1/leads/bulk", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 403 when marketing calls bulk update", async () => {
    mockRequireAuth.mockResolvedValue({ ok: false, response: problems.forbidden() });
    const res = await POST(
      new Request("http://localhost/api/v1/leads/bulk", {
        method: "POST",
        body: JSON.stringify({ lead_ids: [1], action: "add_tag", tag: "vip" }),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("rejects more than 200 lead ids with 400", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    const tooMany = Array.from({ length: 201 }, (_, i) => i + 1);
    const res = await POST(
      new Request("http://localhost/api/v1/leads/bulk", {
        method: "POST",
        body: JSON.stringify({ lead_ids: tooMany, action: "set_do_not_contact", do_not_contact: true }),
      }),
    );
    expect(res.status).toBe(400);
  });

  it("updates locked leads in id order and returns per-id results with no-store", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    mockWithUserTx.mockImplementation(async (_uid: number, fn: (client: unknown) => Promise<unknown>) => {
      const fakeClient = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [] }) // set_config app.bulk
          .mockResolvedValueOnce({ rows: [{ id: "10" }] }) // locked active leads (20 missing)
          .mockResolvedValueOnce({ rows: [] }) // update lead
          .mockResolvedValueOnce({ rows: [] }), // insert activity_log
      };
      return fn(fakeClient);
    });

    const res = await POST(
      new Request("http://localhost/api/v1/leads/bulk", {
        method: "POST",
        body: JSON.stringify({
          lead_ids: [20, 10],
          action: "set_do_not_contact",
          do_not_contact: true,
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as {
      updated: number;
      results: Array<{ id: number; ok: boolean }>;
    };
    expect(body.updated).toBe(1);
    expect(body.results).toEqual([
      { id: 10, ok: true },
      { id: 20, ok: false, reason: "Lead not found or deleted." },
    ]);
  });
});
