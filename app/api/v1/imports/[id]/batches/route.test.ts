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
  return { params: Promise.resolve({ id }) } as unknown as RouteContext<"/api/v1/imports/[id]/batches">;
}

describe("POST /api/v1/imports/[id]/batches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("rejects batches over 200 rows with 413 before touching DB", async () => {
    const rows = Array.from({ length: 201 }, (_, i) => ({ display_name: `Lead ${i}` }));
    const res = await POST(
      new Request("http://localhost/api/v1/imports/5/batches", {
        method: "POST",
        body: JSON.stringify({ rows }),
      }),
      makeCtx("5"),
    );
    expect(res.status).toBe(413);
    expect(mockWithUserTx).not.toHaveBeenCalled();
  });

  it("calls import_apply_batch, syncs lead.account_id, and returns counts with no-store", async () => {
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [{ result: { added: 150, merged: 40, review: 5, replayed: 0, failed: 5 } }],
      })
      .mockResolvedValueOnce({ rows: [] });

    mockWithUserTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
        fn({ query: queryMock }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/imports/5/batches", {
        method: "POST",
        body: JSON.stringify({ rows: [{ display_name: "Ali" }] }),
      }),
      makeCtx("5"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      added: 150,
      merged: 40,
      review: 5,
      replayed: 0,
      failed: 5,
      skipped_existing_email: 0,
      skipped_emails: [],
    });
  });

  it("skips rows whose email already exists and only passes new rows to import_apply_batch", async () => {
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ email: "exists@acme.com" }] })
      .mockResolvedValueOnce({
        rows: [{ result: { added: 1, merged: 0, review: 0, replayed: 0, failed: 0 } }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    mockWithUserTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
        fn({ query: queryMock }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/imports/5/batches", {
        method: "POST",
        body: JSON.stringify({
          rows: [
            { display_name: "Existing", contacts: [{ kind: "email", value_norm: "exists@acme.com" }] },
            { display_name: "Fresh", contacts: [{ kind: "email", value_norm: "fresh@acme.com" }] },
          ],
        }),
      }),
      makeCtx("5"),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      added: 1,
      merged: 0,
      review: 0,
      replayed: 0,
      failed: 0,
      skipped_existing_email: 1,
      skipped_emails: ["exists@acme.com"],
    });
    // Verify import_apply_batch received ONLY the fresh row
    const applyCall = queryMock.mock.calls[1];
    expect(JSON.parse(applyCall[1][1] as string)).toHaveLength(1);
  });
});
