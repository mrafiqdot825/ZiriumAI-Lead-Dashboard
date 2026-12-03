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

import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { GET, POST } from "./route";

describe("/api/v1/linkedin-profiles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET scopes LinkedIn profiles to assigned accounts for marketing users", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 7, email: "mkt@b.com", name: "Marketing", role: "marketing" },
      token: "tok",
    });

    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            id: 4,
            name: "Wahaj",
            platform: "linkedin",
            owner_user_id: 7,
            owner_name: "Marketing",
            profile_url: "https://www.linkedin.com/in/wahaj",
            headline: "Founder",
            notes: null,
            daily_request_limit: 25,
            weekly_request_limit: 100,
            active: true,
            created_at: new Date(),
            leads_count: 120,
            replies_count: 6,
            drafts_count: 4,
            follow_ups_due: 2,
            daily_used: 5,
            weekly_used: 30,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ account_id: 4, user_id: 7, name: "Marketing", role: "marketing" }],
      });

    vi.mocked(withReadQuery).mockImplementation(async (fn) =>
      fn({ query: queryMock } as never),
    );

    const res = await GET(new Request("http://localhost/api/v1/linkedin-profiles"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(
      "private, max-age=15, stale-while-revalidate=60",
    );
    // Verify marketing user id (7) was passed to scope the query
    expect(queryMock.mock.calls[0][1]).toContain(7);

    const body = (await res.json()) as {
      items: Array<{ name: string; assigned_users: Array<{ id: number }> }>;
    };
    expect(body.items[0].name).toBe("Wahaj");
    expect(body.items[0].assigned_users[0].id).toBe(7);
  });

  it("POST enforces ADMIN_ONLY_ROLES and assigns validated Settings users", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 1, email: "admin@b.com", name: "Admin", role: "admin" },
      token: "tok",
    });

    vi.mocked(withUserTx).mockImplementation(async (_uid, fn) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [] }) // duplicate check
          .mockResolvedValueOnce({
            rows: [{ id: 7, name: "Marketing", role: "marketing" }],
          }) // validate Settings users
          .mockResolvedValueOnce({
            rows: [
              {
                id: 8,
                name: "Hamza",
                platform: "linkedin",
                owner_user_id: 7,
                profile_url: "https://www.linkedin.com/in/hamza",
                headline: "BD Manager",
                notes: null,
                daily_request_limit: 20,
                weekly_request_limit: 80,
                active: true,
                created_at: new Date(),
              },
            ],
          }) // insert account
          .mockResolvedValueOnce({ rows: [] }) // insert account_member
          .mockResolvedValueOnce({ rows: [] }), // activity_log
      };
      return fn(client as never);
    });

    const req = new Request("http://localhost/api/v1/linkedin-profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Hamza",
        profile_url: "https://www.linkedin.com/in/hamza",
        headline: "BD Manager",
        daily_request_limit: 20,
        weekly_request_limit: 80,
        owner_user_id: 7,
        member_user_ids: [7],
      }),
    });
    const res = await POST(req);
    expect(requireAuth).toHaveBeenCalledWith(req, {
      roles: ADMIN_ONLY_ROLES,
      isWrite: true,
    });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
