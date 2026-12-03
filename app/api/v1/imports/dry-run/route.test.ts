import { beforeEach, describe, expect, it, vi } from "vitest";
import { problems } from "@/lib/http/problem";

const mockRequireAuth = vi.fn();
const mockWithRollbackTx = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/auth/session", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));
vi.mock("@/lib/db/pool", () => ({
  withRollbackTx: (...args: unknown[]) => mockWithRollbackTx(...args),
}));

import { POST } from "./route";

describe("POST /api/v1/imports/dry-run", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireAuth.mockResolvedValue({ ok: false, response: problems.unauthorized() });
    const res = await POST(
      new Request("http://localhost/api/v1/imports/dry-run", {
        method: "POST",
        body: JSON.stringify({ rows: [{ display_name: "Ali" }] }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it("allows marketing and manager to run dry-run preview", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 3, email: "m@x.com", name: "Marketing", role: "marketing" },
      token: "tok",
    });
    mockWithRollbackTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
        fn({
          query: vi.fn().mockResolvedValueOnce({
            rows: [{ result: { added: 1, merged: 0, review: 0, replayed: 0, failed: 0, errors: [] } }],
          }),
        }),
    );
    const res = await POST(
      new Request("http://localhost/api/v1/imports/dry-run", {
        method: "POST",
        body: JSON.stringify({ rows: [{ display_name: "Ali" }] }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ added: 1, skipped_existing_email: 0 });
  });

  it("rejects batches over 200 rows with 413", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    const rows = Array.from({ length: 201 }, (_, i) => ({ display_name: `Lead ${i}` }));
    const res = await POST(
      new Request("http://localhost/api/v1/imports/dry-run", {
        method: "POST",
        body: JSON.stringify({ rows }),
      }),
    );
    expect(res.status).toBe(413);
  });

  it("executes import_dry_run inside withRollbackTx with no-store", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    mockWithRollbackTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
        fn({
          query: vi.fn().mockResolvedValueOnce({
            rows: [{ result: { added: 2, merged: 1, review: 0, replayed: 0, failed: 0, errors: [] } }],
          }),
        }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/imports/dry-run", {
        method: "POST",
        body: JSON.stringify({ rows: [{ display_name: "Ali" }] }),
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ added: 2, merged: 1, skipped_existing_email: 0 });
  });

  it("reports skipped_existing_email without calling import_dry_run when all emails already exist", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ email: "dup@acme.com" }] });
    mockWithRollbackTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
        fn({ query: queryMock }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/imports/dry-run", {
        method: "POST",
        body: JSON.stringify({
          rows: [{ display_name: "Dup", contacts: [{ kind: "email", value_norm: "dup@acme.com" }] }],
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      added: 0,
      skipped_existing_email: 1,
      skipped_emails: ["dup@acme.com"],
    });
    expect(queryMock).toHaveBeenCalledTimes(1);
  });
});
