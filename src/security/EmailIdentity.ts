import { Sanitizer } from '@security/Sanitizer';
import { Xss } from '@security/Xss';

export const normalizeEmailIdentity = (value: unknown, bulletproof = true): string =>
  Sanitizer.email(Xss.sanitize(value), bulletproof).trim().toLowerCase();
