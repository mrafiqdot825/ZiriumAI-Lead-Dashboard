import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAuth = vi.fn();
const mockConnect = vi.fn();

vi.mock("next/server", () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/auth/session", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));

vi.mock("@/lib/db/pool", () => ({
  getPool: () => ({ connect: mockConnect }),
}));

import { GET } from "./route";

describe("GET /api/v1/leads/export.csv", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("streams CSV with no-store and neutralizes formula cells", async () => {
    const fakeClient = {
      query: vi
        .fn()
        .mockResolvedValueOnce({}) // begin read only
        .mockResolvedValueOnce({}) // statement_timeout
        .mockResolvedValueOnce({
          rows: [
            {
              id: "1",
              display_name: "=cmd|' /C calc'!A0",
              lead_type: "person",
              company_name: "Acme",
              country_iso2: "PK",
              overall_status_label: "Replied",
              primary_email: "ali@acme.com",
              primary_phone: "+923001234567",
              next_follow_up_on: null,
              last_activity_at: null,
              needs_review: false,
              do_not_contact: false,
              flags: [],
            },
          ],
        })
        .mockResolvedValueOnce({}), // commit
      release: vi.fn(),
    };
    mockConnect.mockResolvedValue(fakeClient);

    const res = await GET(new Request("http://localhost/api/v1/leads/export.csv"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-type")).toContain("text/csv");

    const text = await res.text();
    expect(text).toContain("'=cmd|' /C calc'!A0");
    expect(text).toContain("'+923001234567");
  });
});
