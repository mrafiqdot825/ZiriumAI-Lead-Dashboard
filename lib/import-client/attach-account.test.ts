import { describe, expect, it } from "vitest";
import { attachAccountToLeads } from "./attach-account";

describe("attachAccountToLeads", () => {
  it("writes account into channels[platform] and defaults status to new when missing", () => {
    const input = [{ display_name: "Ali Khan", contacts: [] }];
    const [out] = attachAccountToLeads(input, "Wahaj", "linkedin");

    expect(out.channels).toEqual({
      linkedin: { account: "Wahaj", status: "new" },
    });
    expect(out).not.toHaveProperty("channel_events");
  });

  it("preserves existing status and date_contacted while setting the target account", () => {
    const input = [
      {
        display_name: "Sara Ahmed",
        channels: {
          linkedin: { status: "replied", date_contacted: "2026-11-30" },
          email: { status: "contacted" },
        },
      },
    ];
    const [out] = attachAccountToLeads(input, "Hamza", "linkedin");

    expect(out.channels).toEqual({
      linkedin: {
        status: "replied",
        date_contacted: "2026-11-30",
        account: "Hamza",
      },
      email: { status: "contacted" },
    });
  });
});
