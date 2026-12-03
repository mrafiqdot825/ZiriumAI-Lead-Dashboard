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
  return { params: Promise.resolve({ id }) } as unknown as RouteContext<"/api/v1/drafts/[id]/ready">;
}

describe("POST /api/v1/drafts/[id]/ready", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("returns 422 when draft_guard trigger rejects an over-limit draft", async () => {
    mockWithUserTx.mockRejectedValue(new Error("draft is 201 characters, the limit is 200"));
    const res = await POST(
      new Request("http://localhost/api/v1/drafts/5/ready", { method: "POST" }),
      makeCtx("5"),
    );
    expect(res.status).toBe(422);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
