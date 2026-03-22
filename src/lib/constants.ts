export const ADMIN_EMAIL = 'amkwork66@gmail.com';

export const ADMIN_LOGIN_TIME_KEY = 'adminLoginTime';

export const ADMIN_SESSION_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour

export type UserRole = 'admin' | 'participant';

export function getRoleForEmail(email: string | null | undefined): UserRole {
  if (!email) return 'participant';
  // Role is determined strictly by the configured ADMIN_EMAIL.
  return email.trim() === ADMIN_EMAIL ? 'admin' : 'participant';
}
