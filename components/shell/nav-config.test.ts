import { describe, expect, it } from "vitest";
import {
  LEGACY_REDIRECTS,
  canRoleAccessPath,
  canRoleAccessSettings,
  getNavItemsForRole,
} from "./nav-config";

describe("role-based navigation config", () => {
  it("shows at most 5 primary sidebar items for every role", () => {
    expect(getNavItemsForRole("admin").length).toBeLessThanOrEqual(5);
    expect(getNavItemsForRole("manager").length).toBeLessThanOrEqual(5);
    expect(getNavItemsForRole("marketing").length).toBeLessThanOrEqual(5);
  });

  it("matches exact role visibility matrix", () => {
    expect(getNavItemsForRole("admin").map((i) => i.label)).toEqual([
      "Today",
      "Leads",
      "Import",
      "Accounts",
      "Insights",
    ]);
    expect(getNavItemsForRole("manager").map((i) => i.label)).toEqual([
      "Today",
      "Leads",
      "Import",
      "Accounts",
      "Insights",
    ]);
    expect(getNavItemsForRole("marketing").map((i) => i.label)).toEqual([
      "Today",
      "Leads",
      "Import",
      "Accounts",
    ]);
  });

  it("restricts Settings to Admin and Insights to Admin/Manager", () => {
    expect(canRoleAccessSettings("admin")).toBe(true);
    expect(canRoleAccessSettings("manager")).toBe(false);
    expect(canRoleAccessSettings("marketing")).toBe(false);

    expect(canRoleAccessPath("admin", "/settings")).toBe(true);
    expect(canRoleAccessPath("manager", "/settings")).toBe(false);
    expect(canRoleAccessPath("marketing", "/settings")).toBe(false);

    expect(canRoleAccessPath("admin", "/insights")).toBe(true);
    expect(canRoleAccessPath("manager", "/insights")).toBe(true);
    expect(canRoleAccessPath("marketing", "/insights")).toBe(false);
  });

  it("maps every legacy route to its consolidated destination", () => {
    expect(LEGACY_REDIRECTS["/inbox"]).toBe("/?tab=replies");
    expect(LEGACY_REDIRECTS["/follow-ups"]).toBe("/?tab=follow-ups");
    expect(LEGACY_REDIRECTS["/drafts"]).toBe("/?tab=drafts");
    expect(LEGACY_REDIRECTS["/meetings"]).toBe("/leads?view=meetings");
    expect(LEGACY_REDIRECTS["/review"]).toBe("/leads?view=review");
    expect(LEGACY_REDIRECTS["/linkedin"]).toBe("/accounts?platform=linkedin");
    expect(LEGACY_REDIRECTS["/reports"]).toBe("/insights?tab=reports");
    expect(LEGACY_REDIRECTS["/activity"]).toBe("/insights?tab=activity");
  });
});
