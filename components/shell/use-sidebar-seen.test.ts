import { describe, expect, it } from "vitest";
import { computeUnseenBadge, reconcileSeenCounts } from "./use-sidebar-seen";

describe("sidebar unseen notification badges", () => {
  const initialCounts = {
    "/accounts": 5,
    "/linkedin": 3,
    "/leads": 2066,
    "/inbox": 10,
    "/follow-ups": 4,
    "/drafts": 2,
    "/meetings": 1,
    "/upload": 2,
    "/review": 6,
  };

  it("initializes historical counts as seen while alerting immediately on /upload pending items", () => {
    const { next, changed } = reconcileSeenCounts({}, initialCounts, "/");
    expect(changed).toBe(true);
    expect(next["/leads"]).toBe(2066);
    expect(next["/accounts"]).toBe(5);
    expect(next["/upload"]).toBe(0);

    expect(computeUnseenBadge("/leads", "/", initialCounts, next, true)).toBe(0);
    expect(computeUnseenBadge("/accounts", "/", initialCounts, next, true)).toBe(0);
    expect(computeUnseenBadge("/upload", "/", initialCounts, next, true)).toBe(2);
  });

  it("shows unseen badge delta when accounts, leads, follow-ups, or drafts increase", () => {
    const { next: baseline } = reconcileSeenCounts({}, initialCounts, "/");
    const afterChanges = {
      ...initialCounts,
      "/accounts": 6,
      "/leads": 2076,
      "/follow-ups": 5,
      "/drafts": 4,
    };

    expect(computeUnseenBadge("/accounts", "/", afterChanges, baseline, true)).toBe(1);
    expect(computeUnseenBadge("/leads", "/", afterChanges, baseline, true)).toBe(10);
    expect(computeUnseenBadge("/follow-ups", "/", afterChanges, baseline, true)).toBe(1);
    expect(computeUnseenBadge("/drafts", "/", afterChanges, baseline, true)).toBe(2);
  });

  it("hides badge immediately when opening that tab and keeps it hidden after navigating away", () => {
    const { next: baseline } = reconcileSeenCounts({}, initialCounts, "/");
    const afterUpload = { ...initialCounts, "/leads": 2080 };

    // On Dashboard -> badge shows 14
    expect(computeUnseenBadge("/leads", "/", afterUpload, baseline, true)).toBe(14);

    // User opens /leads -> badge immediately hides and baseline updates
    expect(computeUnseenBadge("/leads", "/leads", afterUpload, baseline, true)).toBe(0);
    const { next: afterOpeningLeads } = reconcileSeenCounts(baseline, afterUpload, "/leads");
    expect(afterOpeningLeads["/leads"]).toBe(2080);

    // User navigates back to Dashboard -> badge stays hidden
    expect(computeUnseenBadge("/leads", "/", afterUpload, afterOpeningLeads, true)).toBe(0);
  });

  it("ratchets seen count downward when items are completed/deleted so new additions notify again", () => {
    const { next: baseline } = reconcileSeenCounts({}, initialCounts, "/");
    // Follow-ups drop from 4 -> 2
    const afterComplete = { ...initialCounts, "/follow-ups": 2 };
    const { next: ratcheted } = reconcileSeenCounts(baseline, afterComplete, "/");
    expect(ratcheted["/follow-ups"]).toBe(2);

    // Later, a new follow-up becomes due (2 -> 3) -> badge shows 1
    const afterNewFollowUp = { ...initialCounts, "/follow-ups": 3 };
    expect(computeUnseenBadge("/follow-ups", "/", afterNewFollowUp, ratcheted, true)).toBe(1);
  });
});
