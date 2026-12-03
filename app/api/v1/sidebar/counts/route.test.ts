import { beforeEach, describe, expect, it, vi } from "vitest";
import { problems } from "@/lib/http/problem";

const mockRequireAuth = vi.fn();
const mockWithReadQuery = vi.fn();

vi.mock("next/server", () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/auth/session", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));

vi.mock("@/lib/db/pool", () => ({
  withReadQuery: (...args: unknown[]) => mockWithReadQuery(...args),
}));

import { GET } from "./route";

describe("GET /api/v1/sidebar/counts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireAuth.mockResolvedValue({ ok: false, response: problems.unauthorized() });
    const res = await GET(new Request("http://localhost/api/v1/sidebar/counts"));
    expect(res.status).toBe(401);
  });

  it("returns 200 with class S Cache-Control and aggregated counts", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    mockWithReadQuery.mockImplementation(async (fn: (client: unknown) => Promise<unknown>) => {
      const fakeClient = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [{ total_leads: 2066, needs_review_leads: 5 }] })
          .mockResolvedValueOnce({ rows: [{ account_id: "1", cnt: 400 }] })
          .mockResolvedValueOnce({ rows: [{ overall_status_id: 4, cnt: 12 }] })
          .mockResolvedValueOnce({ rows: [{ source_list_id: "3", cnt: 150 }] })
          .mockResolvedValueOnce({ rows: [{ cnt: 7 }] })
          .mockResolvedValueOnce({ rows: [{ cnt: 9 }] })
          .mockResolvedValueOnce({ rows: [{ cnt: 3 }] })
          .mockResolvedValueOnce({ rows: [{ cnt: 2 }] })
          .mockResolvedValueOnce({ rows: [{ accounts_count: 6, linkedin_accounts_count: 4 }] })
          .mockResolvedValueOnce({ rows: [{ cnt: 1 }] }),
      };
      return fn(fakeClient);
    });

    const res = await GET(new Request("http://localhost/api/v1/sidebar/counts"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(
      "private, max-age=15, stale-while-revalidate=60",
    );

    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      total_leads: 2066,
      needs_review_leads: 5,
      by_account: { "1": 400 },
      by_status: { "4": 12 },
      by_source_list: { "3": 150 },
      drafts_due_today: 7,
      follow_ups_due: 9,
      open_duplicates: 3,
      unread_chat: 2,
      accounts_count: 6,
      linkedin_accounts_count: 4,
      pending_staged_uploads: 1,
    });
  });
});
