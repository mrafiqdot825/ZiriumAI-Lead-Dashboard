import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAuth = vi.fn();
const mockWithReadQuery = vi.fn();
const mockWithUserTx = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/auth/session", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));
vi.mock("@/lib/db/pool", () => ({
  withReadQuery: (...args: unknown[]) => mockWithReadQuery(...args),
  withUserTx: (...args: unknown[]) => mockWithUserTx(...args),
}));

import { POST } from "./route";

const VALID_SHA = "a".repeat(64);

describe("POST /api/v1/imports", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("returns 409 already_committed when file+sheet was already committed", async () => {
    mockWithUserTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
        fn({
          query: vi.fn().mockResolvedValueOnce({ rows: [{ id: "12", state: "committed" }] }),
        }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/imports", {
        method: "POST",
        body: JSON.stringify({
          source_list_name: "Dubai",
          file_name: "dubai.xlsx",
          file_sha256: VALID_SHA,
          sheet_name: "Sheet1",
          mode: "daily",
        }),
      }),
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code: string; batch_id: number };
    expect(body.code).toBe("already_committed");
    expect(body.batch_id).toBe(12);
  });

  it("resumes an open committing batch instead of creating a duplicate", async () => {
    mockWithUserTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
        fn({
          query: vi.fn().mockResolvedValueOnce({ rows: [{ id: "15", state: "committing" }] }),
        }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/imports", {
        method: "POST",
        body: JSON.stringify({
          source_list_name: "Dubai",
          file_name: "dubai.xlsx",
          file_sha256: VALID_SHA,
          sheet_name: "Sheet1",
          mode: "daily",
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ batch_id: 15, resumed: true });
  });
});
