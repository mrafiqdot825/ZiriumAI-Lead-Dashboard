import { describe, expect, it } from "vitest";
import { computeUnseenBadge, reconcileSeenCounts } from "./use-sidebar-seen";

describe("sidebar unseen notification badges", () => {
  const initialCounts = {
    "/": 16,
    "/leads": 2072,
    "/upload": 2,
    "/accounts": 5,
  };

  it("initializes historical counts as seen while alerting immediately on /upload pending items", () => {
    const { next, changed } = reconcileSeenCounts({}, initialCounts, "/");
    expect(changed).toBe(true);
    expect(next["/"]).toBe(16);
    expect(next["/leads"]).toBe(2072);
    expect(next["/accounts"]).toBe(5);
    expect(next["/upload"]).toBe(0);

    expect(computeUnseenBadge("/", "/", initialCounts, next, true)).toBe(0);
    expect(computeUnseenBadge("/leads", "/", initialCounts, next, true)).toBe(0);
    expect(computeUnseenBadge("/accounts", "/", initialCounts, next, true)).toBe(0);
    expect(computeUnseenBadge("/upload", "/", initialCounts, next, true)).toBe(2);
  });

  it("shows unseen badge delta when Today, Leads, or Accounts counts increase", () => {
    const { next: baseline } = reconcileSeenCounts({}, initialCounts, "/leads");
    const afterChanges = {
      ...initialCounts,
      "/": 19,
      "/accounts": 6,
      "/leads": 2082,
    };

    expect(computeUnseenBadge("/", "/leads", afterChanges, baseline, true)).toBe(3);
    expect(computeUnseenBadge("/accounts", "/leads", afterChanges, baseline, true)).toBe(1);
    expect(computeUnseenBadge("/leads", "/", afterChanges, baseline, true)).toBe(10);
  });

  it("hides badge immediately when opening that tab and keeps it hidden after navigating away", () => {
    const { next: baseline } = reconcileSeenCounts({}, initialCounts, "/");
    const afterUpload = { ...initialCounts, "/leads": 2086 };

    // On Today -> badge shows 14
    expect(computeUnseenBadge("/leads", "/", afterUpload, baseline, true)).toBe(14);

    // User opens /leads -> badge immediately hides and baseline updates
    expect(computeUnseenBadge("/leads", "/leads", afterUpload, baseline, true)).toBe(0);
    const { next: afterOpeningLeads } = reconcileSeenCounts(baseline, afterUpload, "/leads");
    expect(afterOpeningLeads["/leads"]).toBe(2086);

    // User navigates back to Today -> badge stays hidden
    expect(computeUnseenBadge("/leads", "/", afterUpload, afterOpeningLeads, true)).toBe(0);
  });

  it("ratchets seen count downward when items are completed/deleted so new additions notify again", () => {
    const { next: baseline } = reconcileSeenCounts({}, initialCounts, "/leads");
    // Today queue drops from 16 -> 12
    const afterComplete = { ...initialCounts, "/": 12 };
    const { next: ratcheted } = reconcileSeenCounts(baseline, afterComplete, "/leads");
    expect(ratcheted["/"]).toBe(12);

    // Later, a new reply/follow-up arrives (12 -> 14) -> badge shows 2
    const afterNewItems = { ...initialCounts, "/": 14 };
    expect(computeUnseenBadge("/", "/leads", afterNewItems, ratcheted, true)).toBe(2);
  });
});
