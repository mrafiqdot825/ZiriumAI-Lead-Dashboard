import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("@/lib/db/pool", () => ({
  withReadQuery: vi.fn(),
}));

import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { POST } from "./route";

describe("POST /api/v1/rules/[id]/test", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("evaluates rule deterministically in read-only tx and returns no-store", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 1, email: "admin@test.com", name: "Admin User", role: "admin" },
      token: "tok",
    });

    vi.mocked(withReadQuery).mockImplementation(async (fn) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                id: 9,
                name: "LinkedIn Opener",
                priority: 10,
                conditions: { status_codes: ["new"] },
                template_id: 2,
                template_channel: "linkedin",
                template_body: "{greeting} Saw {company} — would love to connect.",
                template_max_len: 200,
                delay_days: 0,
                status_after_send_id: null,
              },
            ],
          })
          .mockResolvedValueOnce({
            rows: [
              {
                id: 42,
                display_name: "Ada Lovelace",
                first_name: "Ada",
                full_name: "Ada Lovelace",
                company_name: "Analytical Engines",
                country_iso2: "GB",
                fit_tier: "A",
                suggested_pitch: null,
                account_id: 1,
                overall_status_code: "new",
                do_not_contact: false,
                deleted_at: null,
                next_follow_up_on: null,
                last_activity_at: null,
                custom: {},
              },
            ],
          })
          .mockResolvedValueOnce({ rows: [] }) // tags
          .mockResolvedValueOnce({ rows: [] }), // channels
      };
      return fn(client as never);
    });

    const req = new Request("http://localhost/api/v1/rules/9/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lead_id: 42 }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: "9" }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const body = (await res.json()) as {
      matched: boolean;
      rendered_body: string;
      exceeds_limit: boolean;
    };
    expect(body.matched).toBe(true);
    expect(body.rendered_body).toBe(
      "Hi Ada, Saw Analytical Engines — would love to connect.",
    );
    expect(body.exceeds_limit).toBe(false);
  });
});
