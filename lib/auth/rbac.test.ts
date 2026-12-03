import { describe, expect, it } from "vitest";
import {
  ADMIN_ONLY_ROLES,
  authorizeUser,
  canEraseLeads,
  canManageSettings,
  canPostChat,
  canWriteLeads,
  WRITE_LEAD_ROLES,
} from "./rbac";
import type { SessionUser } from "./types";

const admin: SessionUser = { id: 1, email: "a@x.com", name: "Admin", role: "admin" };
const manager: SessionUser = { id: 2, email: "m@x.com", name: "Manager", role: "manager" };
const marketing: SessionUser = { id: 3, email: "k@x.com", name: "Marketing", role: "marketing" };

describe("RBAC role helpers", () => {
  it("returns 401 when user is null", () => {
    expect(authorizeUser(null, WRITE_LEAD_ROLES)).toEqual({ ok: false, status: 401 });
  });

  it("returns 403 when marketing attempts a lead write", () => {
    expect(authorizeUser(marketing, WRITE_LEAD_ROLES)).toEqual({ ok: false, status: 403 });
    expect(canWriteLeads("marketing")).toBe(false);
    expect(canPostChat("marketing")).toBe(true);
  });

  it("restricts settings and erase to admin only", () => {
    expect(authorizeUser(manager, ADMIN_ONLY_ROLES)).toEqual({ ok: false, status: 403 });
    expect(authorizeUser(admin, ADMIN_ONLY_ROLES)).toEqual({ ok: true, user: admin });
    expect(canManageSettings("admin")).toBe(true);
    expect(canManageSettings("manager")).toBe(false);
    expect(canEraseLeads("admin")).toBe(true);
    expect(canEraseLeads("manager")).toBe(false);
  });
});
