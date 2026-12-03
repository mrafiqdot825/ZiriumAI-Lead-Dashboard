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

import { GET, POST } from "./route";

describe("/api/v1/leads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET returns 400 on unindexed sort parameter", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    const res = await GET(new Request("http://localhost/api/v1/leads?sort=company_name"));
    expect(res.status).toBe(400);
  });

  it("GET returns 200 with class R Cache-Control + ETag and 304 on matching If-None-Match", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });

    const sampleRow = {
      id: "1041",
      display_name: "Ali Khan",
      full_name_norm: "ali khan",
      lead_type: "person" as const,
      company_name: "Acme",
      country_iso2: "PK",
      overall_status_id: 4,
      overall_status_label: "Replied",
      primary_email: "ali@acme.com",
      primary_phone: null,
      owner_user_id: "2",
      account_id: "1",
      next_follow_up_on: "2026-12-03",
      last_activity_at: null,
      needs_review: false,
      do_not_contact: false,
      flags: [],
      version: 3,
    };

    mockWithReadQuery.mockImplementation(async (fn: (client: unknown) => Promise<unknown>) =>
      fn({ query: vi.fn().mockResolvedValueOnce({ rows: [sampleRow] }) }),
    );

    const first = await GET(new Request("http://localhost/api/v1/leads"));
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("private, no-cache");
    const etag = first.headers.get("etag");
    expect(etag).toBeTruthy();

    mockWithReadQuery.mockImplementation(async (fn: (client: unknown) => Promise<unknown>) =>
      fn({ query: vi.fn().mockResolvedValueOnce({ rows: [sampleRow] }) }),
    );

    const second = await GET(
      new Request("http://localhost/api/v1/leads", {
        headers: { "If-None-Match": etag ?? "" },
      }),
    );
    expect(second.status).toBe(304);
  });

  it("POST returns 403 when marketing attempts to create a lead without an account", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 5, email: "m@x.com", name: "Marketing", role: "marketing" },
      token: "tok",
    });
    const res = await POST(
      new Request("http://localhost/api/v1/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead_type: "person", full_name: "Ali Khan" }),
      }),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("POST returns 403 when marketing attempts to add a lead to an unassigned account", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 5, email: "m@x.com", name: "Marketing", role: "marketing" },
      token: "tok",
    });
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ id: 10, name: "Hamza", owner_user_id: 2 }] })
      .mockResolvedValueOnce({ rows: [] });
    mockWithUserTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) => fn({ query: queryMock }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead_type: "person",
          full_name: "Ali Khan",
          account_id: 10,
        }),
      }),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("POST returns 201 and links account_id when marketing adds a lead to their assigned account", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 5, email: "m@x.com", name: "Marketing", role: "marketing" },
      token: "tok",
    });
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ id: 10, name: "Sarah LI", owner_user_id: 5 }] })
      .mockResolvedValueOnce({ rows: [{ lead_id: "901", action: "added" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "901",
            display_name: "Ali Khan",
            full_name_norm: "ali khan",
            lead_type: "person",
            company_name: null,
            country_iso2: null,
            overall_status_id: null,
            overall_status_label: null,
            primary_email: null,
            primary_phone: null,
            owner_user_id: "5",
            account_id: "10",
            next_follow_up_on: null,
            last_activity_at: null,
            needs_review: false,
            do_not_contact: false,
            flags: [],
            version: 1,
          },
        ],
      });
    mockWithUserTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) => fn({ query: queryMock }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead_type: "person",
          full_name: "Ali Khan",
          account_id: 10,
          channel: "linkedin",
        }),
      }),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: number; lead: { account_id: number } };
    expect(body.id).toBe(901);
    expect(body.lead.account_id).toBe(10);
  });

  it("POST returns 409 when a lead with the same email already exists", async () => {
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
    const queryMock = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ email: "ali@acme.com" }] });
    mockWithUserTx.mockImplementation(
      async (_uid: number, fn: (client: unknown) => Promise<unknown>) => fn({ query: queryMock }),
    );

    const res = await POST(
      new Request("http://localhost/api/v1/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead_type: "person",
          full_name: "Ali Khan",
          email: "Ali@Acme.com",
        }),
      }),
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("email_already_exists");
  });
});
