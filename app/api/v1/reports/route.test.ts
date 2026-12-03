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
}));

import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { pct } from "@/lib/reports/query";
import { GET } from "./route";

describe("GET /api/v1/reports", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("computes conversion percentages accurately", () => {
    expect(pct(0, 0)).toBe(0);
    expect(pct(1, 4)).toBe(25);
    expect(pct(1, 3)).toBe(33.3);
  });

  it("returns Class S Cache-Control and computed funnel/activity payload", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@b.com", name: "Admin", role: "admin" },
      token: "tok",
    });

    vi.mocked(withReadQuery).mockImplementation(async (fn) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                period: "2026-11-30",
                account_id: 1,
                account_name: "Wahaj",
                requests_sent: 10,
                messages_sent: 5,
                replies: 2,
                meetings: 1,
                notes: 3,
              },
            ],
          })
          .mockResolvedValueOnce({
            rows: [
              {
                group_id: 1,
                group_name: "Wahaj",
                total_leads: 100,
                contacted: 50,
                replied: 10,
                meeting: 4,
                won: 2,
              },
            ],
          })
          .mockResolvedValueOnce({ rows: [] })
          .mockResolvedValueOnce({ rows: [] }),
      };
      return fn(client as never);
    });

    const req = new Request(
      "http://localhost/api/v1/reports?from=2026-11-01&to=2026-12-01&granularity=weekly",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(
      "private, max-age=15, stale-while-revalidate=60",
    );

    const body = (await res.json()) as {
      funnel_by_account: Array<{
        reply_rate_pct: number;
        meeting_rate_pct: number;
        win_rate_pct: number;
      }>;
    };
    expect(body.funnel_by_account[0]).toMatchObject({
      reply_rate_pct: 20,
      meeting_rate_pct: 40,
      win_rate_pct: 2,
    });
  });
});
