export const USER_ROLES = ["admin", "manager", "marketing"] as const;

export type UserRole = (typeof USER_ROLES)[number];

export interface SessionUser {
  id: number;
  email: string;
  name: string;
  role: UserRole;
}

export const SESSION_COOKIE_NAME = "ld_session";
