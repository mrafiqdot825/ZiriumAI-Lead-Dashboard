import { describe, expect, it, vi } from "vitest";
import type { PoolClient } from "pg";

vi.mock("server-only", () => ({}));

import { extractRowEmails, filterNewRowsByEmail } from "./email-check";

describe("lib/leads/email-check", () => {
  it("extracts normalized emails from contacts and top-level fields", () => {
    const emails = extractRowEmails({
      email: "  Alice@Acme.com ",
      contacts: [
        { kind: "email", value_norm: "bob@acme.com" },
        { kind: "phone", value_norm: "+923001234567" },
      ],
    });
    expect(emails).toEqual(["bob@acme.com", "alice@acme.com"]);
  });

  it("filters out rows whose email already exists in DB or duplicates earlier row, keeping no-email rows", async () => {
    const query = vi.fn().mockResolvedValueOnce({
      rows: [{ email: "existing@acme.com" }],
    });
    const client = { query } as unknown as PoolClient;

    const rows = [
      {
        display_name: "Already Exists",
        contacts: [{ kind: "email", value_norm: "existing@acme.com" }],
      },
      {
        display_name: "Brand New 1",
        contacts: [{ kind: "email", value_norm: "new1@acme.com" }],
      },
      {
        display_name: "Duplicate In Same File",
        contacts: [{ kind: "email", value_norm: "NEW1@acme.com" }],
      },
      {
        display_name: "LinkedIn Only No Email",
        contacts: [],
      },
    ];

    const res = await filterNewRowsByEmail(client, rows);
    expect(res.skippedCount).toBe(2);
    expect(res.skippedEmails).toEqual(["existing@acme.com", "new1@acme.com"]);
    expect(res.newRows).toHaveLength(2);
    expect(res.newRows.map((r) => r.display_name)).toEqual([
      "Brand New 1",
      "LinkedIn Only No Email",
    ]);
  });
});
