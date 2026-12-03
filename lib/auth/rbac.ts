import type { SessionUser, UserRole } from "./types";

export const READ_ROLES: readonly UserRole[] = ["admin", "manager", "marketing"];
export const WRITE_LEAD_ROLES: readonly UserRole[] = ["admin", "manager"];
export const CHAT_ROLES: readonly UserRole[] = ["admin", "manager", "marketing"];
export const UPLOAD_SUBMIT_ROLES: readonly UserRole[] = ["admin", "manager", "marketing"];
export const UPLOAD_COMMIT_ROLES: readonly UserRole[] = ["admin", "manager", "marketing"];
export const ADMIN_ONLY_ROLES: readonly UserRole[] = ["admin"];

export function hasAllowedRole(role: UserRole, allowed: readonly UserRole[]): boolean {
  return allowed.includes(role);
}

export function canWriteLeads(role: UserRole): boolean {
  return hasAllowedRole(role, WRITE_LEAD_ROLES);
}

export function canManageSettings(role: UserRole): boolean {
  return hasAllowedRole(role, ADMIN_ONLY_ROLES);
}

export function canEraseLeads(role: UserRole): boolean {
  return hasAllowedRole(role, ADMIN_ONLY_ROLES);
}

export function canPostChat(role: UserRole): boolean {
  return hasAllowedRole(role, CHAT_ROLES);
}

export function authorizeUser(
  user: SessionUser | null,
  allowedRoles?: readonly UserRole[],
): { ok: true; user: SessionUser } | { ok: false; status: 401 | 403 } {
  if (!user) {
    return { ok: false, status: 401 };
  }
  if (allowedRoles && !hasAllowedRole(user.role, allowedRoles)) {
    return { ok: false, status: 403 };
  }
  return { ok: true, user };
}
