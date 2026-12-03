import { describe, expect, it } from "vitest";
import { z } from "zod";
import { problems, readJsonBody } from "./problem";

describe("problem+json and request parsing", () => {
  it("formats problem responses with no-store and problem+json content-type", async () => {
    const res = problems.forbidden("Marketing cannot edit leads.");
    expect(res.status).toBe(403);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(res.headers.get("cache-control")).toBe("no-store");

    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe(403);
    expect(body.code).toBe("forbidden");
    expect(body.detail).toBe("Marketing cannot edit leads.");
  });

  it("rejects oversized request bodies with 413", async () => {
    const schema = z.object({ text: z.string() });
    const req = new Request("http://localhost/api/v1/test", {
      method: "POST",
      body: JSON.stringify({ text: "a".repeat(200) }),
    });
    const parsed = await readJsonBody(req, schema, { maxBytes: 50 });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.response.status).toBe(413);
    }
  });

  it("returns 400 with validation issues on invalid schema input", async () => {
    const schema = z.object({ email: z.string().email() });
    const req = new Request("http://localhost/api/v1/test", {
      method: "POST",
      body: JSON.stringify({ email: "not-an-email" }),
    });
    const parsed = await readJsonBody(req, schema);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.response.status).toBe(400);
      const body = (await parsed.response.json()) as { code: string; issues: unknown[] };
      expect(body.code).toBe("validation_error");
      expect(body.issues.length).toBeGreaterThan(0);
    }
  });
});
