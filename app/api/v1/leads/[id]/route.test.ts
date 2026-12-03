import { beforeEach, describe, expect, it, vi } from "vitest";
import { problems } from "@/lib/http/problem";

const mockRequireAuth = vi.fn();
const mockWithReadQuery = vi.fn();
const mockWithUserTx = vi.fn();
const mockFetchLeadDetail = vi.fn();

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
vi.mock("@/lib/leads/detail", async () => {
  const actual = await vi.importActual<typeof import("@/lib/leads/detail")>("@/lib/leads/detail");
  return {
    ...actual,
    fetchLeadDetail: (...args: unknown[]) => mockFetchLeadDetail(...args),
  };
});

import { DELETE, GET, PATCH } from "./route";

function makeCtx(id: string) {
  return { params: Promise.resolve({ id }) } as unknown as RouteContext<"/api/v1/leads/[id]">;
}

describe("/api/v1/leads/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      ok: true,
      user: { id: 1, email: "a@x.com", name: "Admin", role: "admin" },
      token: "tok",
    });
  });

  it("GET returns 200 with class R Cache-Control + ETag and 304 on match", async () => {
    const sample = { id: 5, display_name: "Ali Khan", version: 3 };
    mockFetchLeadDetail.mockResolvedValue(sample);
    mockWithReadQuery.mockImplementation(async (fn: (client: unknown) => Promise<unknown>) => fn({}));

    const first = await GET(new Request("http://localhost/api/v1/leads/5"), makeCtx("5"));
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("private, no-cache");
    const etag = first.headers.get("etag");
    expect(etag).toBeTruthy();

    const second = await GET(
      new Request("http://localhost/api/v1/leads/5", {
        headers: { "If-None-Match": etag ?? "" },
      }),
      makeCtx("5"),
    );
    expect(second.status).toBe(304);
  });

  it("PATCH returns 400 when If-Match header is missing", async () => {
    const res = await PATCH(
      new Request("http://localhost/api/v1/leads/5", {
        method: "PATCH",
        body: JSON.stringify({ notes: "Updated" }),
      }),
      makeCtx("5"),
    );
    expect(res.status).toBe(400);
  });

  it("PATCH returns 412 with current_lead on version mismatch", async () => {
    const latest = { id: 5, display_name: "Ali Khan", version: 4 };
    mockFetchLeadDetail.mockResolvedValue(latest);
    mockWithUserTx.mockImplementation(async (_uid: number, fn: (client: unknown) => Promise<unknown>) =>
      fn({
        query: vi.fn().mockResolvedValueOnce({ rows: [{ version: 4, company_id: null }] }),
      }),
    );

    const res = await PATCH(
      new Request("http://localhost/api/v1/leads/5", {
        method: "PATCH",
        headers: { "If-Match": '"3"' },
        body: JSON.stringify({ notes: "Stale edit" }),
      }),
      makeCtx("5"),
    );
    expect(res.status).toBe(412);
    const body = (await res.json()) as { code: string; current_lead: { version: number } };
    expect(body.code).toBe("version_conflict");
    expect(body.current_lead.version).toBe(4);
  });

  it("DELETE returns 403 for marketing", async () => {
    mockRequireAuth.mockResolvedValue({ ok: false, response: problems.forbidden() });
    const res = await DELETE(
      new Request("http://localhost/api/v1/leads/5", { method: "DELETE" }),
      makeCtx("5"),
    );
    expect(res.status).toBe(403);
  });
});
