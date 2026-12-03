import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { PATCH } from "./route";

function makeCtx(id: string) {
  return { params: Promise.resolve({ id }) } as unknown as RouteContext<"/api/v1/follow-ups/[id]">;
}

describe("PATCH /api/v1/follow-ups/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("snoozes by closing the current follow-up and opening a new one atomically", async () => {
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ id: "7", lead_id: "10", note: "Check in" }] })
      .mockResolvedValueOnce({ rows: [{ id: "8", due_on: "2026-12-10", note: "Check in" }] });
    mockWithUserTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) => fn({ query: queryMock }),
    );

    const res = await PATCH(
      new Request("http://localhost/api/v1/follow-ups/7", {
        method: "PATCH",
        body: JSON.stringify({ snooze_to: "2026-12-10" }),
      }),
      makeCtx("7"),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ id: 8, lead_id: 10, state: "open", due_on: "2026-12-10" });
  });
});
