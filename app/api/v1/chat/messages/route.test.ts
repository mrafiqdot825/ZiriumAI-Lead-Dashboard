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
import { withReadQuery } from "@/lib/db/pool";
import { GET } from "./route";

describe("GET /api/v1/chat/messages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses Class R (private, no-cache + ETag) for history load", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 3, email: "mkt@b.com", name: "Marketing", role: "marketing" },
      token: "tok",
    });

    vi.mocked(withReadQuery).mockImplementation(async (fn) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: 1 }] }) // chat_channel
          .mockResolvedValueOnce({ rows: [] }) // messages
          .mockResolvedValueOnce({ rows: [{ last_read_msg: 0 }] }) // read state
          .mockResolvedValueOnce({ rows: [{ id: 3, name: "Marketing", role: "marketing" }] }),
      };
      return fn(client as never);
    });

    const req = new Request("http://localhost/api/v1/chat/messages");
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    expect(res.headers.get("etag")).toBeTruthy();
  });

  it("uses Class N (no-store) for after_id polling", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { id: 3, email: "mkt@b.com", name: "Marketing", role: "marketing" },
      token: "tok",
    });

    vi.mocked(withReadQuery).mockImplementation(async (fn) => {
      const client = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: 1 }] })
          .mockResolvedValueOnce({ rows: [] }),
      };
      return fn(client as never);
    });

    const req = new Request("http://localhost/api/v1/chat/messages?after_id=12");
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
