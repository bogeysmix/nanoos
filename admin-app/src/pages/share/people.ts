import type { User } from '@nanoos/shared';

export const NAME_LETTERS = 80; // the API's own limit (handlers/common/models.py)

/** Where somebody is on the way in: invited, signed in, or shut out. */
export function standing(user: User): { label: string; tone: 'ok' | 'danger' | 'muted'; waiting: boolean } {
  if (user.status !== 'active') return { label: 'Disabled', tone: 'danger', waiting: false };
  if (user.joinedAt || (user.role === 'admin' && !user.invitedAt)) return { label: 'Active', tone: 'ok', waiting: false };
  return user.invitedAt ? { label: 'Invited', tone: 'muted', waiting: true } : { label: 'Not emailed', tone: 'danger', waiting: true };
}
