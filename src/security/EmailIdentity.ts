import { Sanitizer } from '@security/Sanitizer';

export const normalizeEmailIdentity = (value: unknown, bulletproof = true): string =>
  Sanitizer.email(value, bulletproof).trim().toLowerCase();
