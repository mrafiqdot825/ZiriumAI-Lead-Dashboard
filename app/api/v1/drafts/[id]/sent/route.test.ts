import { beforeEach, describe, expect, it, vi } from "vitest";
import { problems } from "@/lib/http/problem";

const mockRequireAuth = vi.fn();
const mockWithUserTx = vi.fn();

vi.mock("server-only", () => ({}));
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

function makeCtx(id: string) {
  return { params: Promise.resolve({ id }) } as unknown as RouteContext<"/api/v1/drafts/[id]/sent">;
}

describe("POST /api/v1/drafts/[id]/sent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 403 for marketing", async () => {
    mockRequireAuth.mockResolvedValue({ ok: false, response: problems.forbidden() });
    const res = await POST(
      new Request("http://localhost/api/v1/drafts/5/sent", { method: "POST" }),
      makeCtx("5"),
    );
    expect(res.status).toBe(403);
  });

  it("returns 409 already_sent on double-click", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    mockWithUserTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
        fn({
          query: vi
            .fn()
            .mockResolvedValueOnce({ rows: [] }) // conditional update matched 0 rows
            .mockResolvedValueOnce({ rows: [{ state: "sent" }] }), // check state
        }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/drafts/5/sent", { method: "POST" }),
      makeCtx("5"),
    );
    expect(res.status).toBe(409);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("already_sent");
  });

  it("atomically marks sent, inserts interaction, and upserts lead_channel", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            id: "5",
            lead_id: "10",
            rule_id: null,
            account_id: "1",
            channel: "linkedin",
            body: "Hi Ali!",
            sent_at: new Date(),
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] }) // interaction insert
      .mockResolvedValueOnce({ rows: [] }); // lead_channel upsert

    mockWithUserTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) => fn({ query: queryMock }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/drafts/5/sent", {
        method: "POST",
        body: JSON.stringify({ status_id: 3 }),
      }),
      makeCtx("5"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(queryMock).toHaveBeenCalledTimes(3);
  });
});
