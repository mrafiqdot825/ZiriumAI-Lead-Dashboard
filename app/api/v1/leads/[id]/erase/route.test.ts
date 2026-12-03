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
  return { params: Promise.resolve({ id }) } as unknown as RouteContext<"/api/v1/leads/[id]/erase">;
}

describe("POST /api/v1/leads/[id]/erase", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 403 for non-admin users", async () => {
    mockRequireAuth.mockResolvedValue({ ok: false, response: problems.forbidden() });
    const res = await POST(
      new Request("http://localhost/api/v1/leads/5/erase", {
        method: "POST",
        body: JSON.stringify({ confirm_name: "Ali Khan" }),
      }),
      makeCtx("5"),
    );
    expect(res.status).toBe(403);
  });

  it("returns 400 when confirm_name does not match display_name", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    mockWithUserTx.mockImplementation(async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
      fn({
        query: vi.fn().mockResolvedValueOnce({ rows: [{ display_name: "Ali Khan" }] }),
      }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/leads/5/erase", {
        method: "POST",
        body: JSON.stringify({ confirm_name: "Wrong Name" }),
      }),
      makeCtx("5"),
    );
    expect(res.status).toBe(400);
  });

  it("calls erase_lead when admin provides exact display_name", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ display_name: "Ali Khan" }] })
      .mockResolvedValueOnce({ rows: [] });
    mockWithUserTx.mockImplementation(async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
      fn({ query: queryMock }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/leads/5/erase", {
        method: "POST",
        body: JSON.stringify({ confirm_name: "ali khan" }),
      }),
      makeCtx("5"),
    );
    expect(res.status).toBe(200);
    expect(String(queryMock.mock.calls[1][0])).toContain("erase_lead");
  });
});
