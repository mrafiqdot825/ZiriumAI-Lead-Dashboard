import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAuth = vi.fn();
const mockWithReadQuery = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/auth/session", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));
vi.mock("@/lib/db/pool", () => ({
  withReadQuery: (...args: unknown[]) => mockWithReadQuery(...args),
}));

import { POST } from "./route";

describe("POST /api/v1/leads/check-emails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 3, email: "m@x.com", name: "Marketing", role: "marketing" },
      token: "tok",
    });
  });

  it("returns existing normalized emails with no-store", async () => {
    mockWithReadQuery.mockImplementation(
      async (fn: (client: unknown) => Promise<unknown>) =>
        fn({
          query: vi.fn().mockResolvedValueOnce({
            rows: [{ email: "ali@acme.com" }],
          }),
        }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/leads/check-emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emails: ["Ali@Acme.com", "new@acme.com"] }),
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ existing: ["ali@acme.com"] });
  });
});
