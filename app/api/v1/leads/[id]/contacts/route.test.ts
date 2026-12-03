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

import { POST } from "./route";

function makeCtx(id: string) {
  return { params: Promise.resolve({ id }) } as unknown as RouteContext<"/api/v1/leads/[id]/contacts">;
}

describe("POST /api/v1/leads/[id]/contacts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("returns 409 with conflict_lead_id when strong contact belongs to another lead", async () => {
    mockWithUserTx.mockImplementation(async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
      fn({
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: "5" }] }) // lead exists
          .mockResolvedValueOnce({ rows: [{ lead_id: "99" }] }), // conflict found
      }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/leads/5/contacts", {
        method: "POST",
        body: JSON.stringify({ kind: "email", value: "ali@acme.com" }),
      }),
      makeCtx("5"),
    );
    expect(res.status).toBe(409);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { code: string; conflict_lead_id: number };
    expect(body.code).toBe("contact_conflict");
    expect(body.conflict_lead_id).toBe(99);
  });
});
