import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAuth = vi.fn();
const mockWithUserTx = vi.fn();
const mockFetchLeadDetail = vi.fn();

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
vi.mock("@/lib/leads/detail", async () => {
  const actual = await vi.importActual<typeof import("@/lib/leads/detail")>("@/lib/leads/detail");
  return {
    ...actual,
    fetchLeadDetail: (...args: unknown[]) => mockFetchLeadDetail(...args),
  };
});

import { POST } from "./route";

function makeCtx(id: string) {
  return { params: Promise.resolve({ id }) } as unknown as RouteContext<"/api/v1/leads/[id]/interactions">;
}

describe("POST /api/v1/leads/[id]/interactions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("inserts interaction and upserts lead_channel in the same transaction", async () => {
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ id: "5" }] }) // lead exists
      .mockResolvedValueOnce({ rows: [{ id: "42", happened_at: new Date() }] }) // insert interaction
      .mockResolvedValueOnce({ rows: [] }); // upsert lead_channel

    mockFetchLeadDetail.mockResolvedValue({ id: 5, display_name: "Ali Khan", version: 2 });
    mockWithUserTx.mockImplementation(async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
      fn({ query: queryMock }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/leads/5/interactions", {
        method: "POST",
        body: JSON.stringify({
          channel: "linkedin",
          direction: "out",
          kind: "message",
          body: "Hi Ali!",
          status_id: 3,
        }),
      }),
      makeCtx("5"),
    );

    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(queryMock).toHaveBeenCalledTimes(3);
    expect(String(queryMock.mock.calls[2][0])).toContain("insert into lead_channel");
  });
});
