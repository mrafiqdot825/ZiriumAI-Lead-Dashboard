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
import { GET } from "./route";

describe("GET /api/v1/activity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns plain-English activity feed with Class R Cache-Control and ETag", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 1, email: "m@b.com", name: "Marketing", role: "marketing" },
      token: "tok",
    });

    const now = new Date("2026-12-01T10:00:00Z");
    vi.mocked(withReadQuery).mockImplementation(async (fn) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                id: 7,
                at: now,
                user_id: 2,
                user_name: "Manager",
                lead_id: 42,
                lead_display_name: "Ada Lovelace",
                import_batch_id: null,
                event_type: "status_changed",
                field: "status",
                sentence: "Manager changed Ada Lovelace to Replied.",
              },
            ],
          })
          .mockResolvedValueOnce({ rows: [{ id: 2, name: "Manager" }] })
          .mockResolvedValueOnce({ rows: [{ event_type: "status_changed" }] }),
      };
      return fn(client as never);
    });

    const req = new Request("http://localhost/api/v1/activity?type=status_changed");
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    expect(res.headers.get("etag")).toBeTruthy();

    const body = (await res.json()) as {
      items: Array<{ id: number; sentence: string }>;
      event_types: string[];
    };
    expect(body.items).toHaveLength(1);
    expect(body.items[0].sentence).toContain("Ada Lovelace");
    expect(body.event_types).toEqual(["status_changed"]);
  });
});
