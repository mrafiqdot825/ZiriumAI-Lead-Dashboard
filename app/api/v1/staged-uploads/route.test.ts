import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/auth/session", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("@/lib/db/pool", () => ({
  withReadQuery: vi.fn(),
  withUserTx: vi.fn(),
}));

import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { POST as createStaged } from "./route";
import { POST as appendRows } from "./[id]/rows/route";

describe("Staged uploads API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows marketing users to submit a staged upload for admin review", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 3, email: "mkt@test.com", name: "Marketing", role: "marketing" },
      token: "tok",
    });

    vi.mocked(withUserTx).mockImplementation(async (_uid, fn) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: 12, created_at: new Date() }] })
          .mockResolvedValueOnce({ rows: [] }),
      };
      return fn(client as never);
    });

    const req = new Request("http://localhost/api/v1/staged-uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source_list_name: "Q4 Leads",
        file_name: "leads.csv",
        file_sha256: "a".repeat(64),
        sheet_name: "Sheet1",
        mode: "daily",
      }),
    });

    const res = await createStaged(req);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { id: number; state: string };
    expect(body.id).toBe(12);
    expect(body.state).toBe("pending");
  });

  it("rejects staged row batches larger than 200 rows with 413", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 3, email: "mkt@test.com", name: "Marketing", role: "marketing" },
      token: "tok",
    });

    const rows = Array.from({ length: 201 }, (_, i) => ({ full_name: `Lead ${i}` }));
    const req = new Request("http://localhost/api/v1/staged-uploads/12/rows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ offset: 0, rows }),
    });

    const res = await appendRows(req, { params: Promise.resolve({ id: "12" }) });
    expect(res.status).toBe(413);
  });
});
