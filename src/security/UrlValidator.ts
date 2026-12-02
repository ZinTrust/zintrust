/**
 * Security Utilities
 * Mitigates SSRF (SonarQube S5144)
 */

import { ErrorFactory, type IZintrustError } from '@exceptions/ZintrustError';

export interface IUrlValidator {
  validateUrl(url: string, allowedDomains?: string[]): void;
}

/**
 * Validate URL for SSRF protection
 * Requires an explicit host allowlist. DNS resolution and redirect policy belong
 * to the HTTP transport; this synchronous validator does not pin resolved IPs.
 */
const validate = (url: string, allowedDomains: string[] = []): void => {
  try {
    const parsedUrl = new URL(url);
    const hostname = parsedUrl.hostname.toLowerCase().replace(/\.$/, '');
    if (
      !['http:', 'https:'].includes(parsedUrl.protocol) ||
      parsedUrl.username !== '' ||
      parsedUrl.password !== ''
    ) {
      throw ErrorFactory.createValidationError('Only HTTP(S) URLs without credentials are allowed');
    }

    const isAllowed = allowedDomains.some((domain) => {
      const normalized = domain.trim().toLowerCase().replace(/\.$/, '');
      if (normalized === '' || normalized.includes('*')) return false;
      return (
        hostname === normalized ||
        (normalized !== 'localhost' &&
          !normalized.includes(':') &&
          !/^[\d.]+$/.test(normalized) &&
          hostname.endsWith(`.${normalized}`))
      );
    });

    if (!isAllowed) {
      throw ErrorFactory.createValidationError(
        `URL hostname '${hostname}' is not allowed (SSRF Protection)`,
        { hostname }
      );
    }
  } catch (error) {
    const maybeZinError = error as Partial<IZintrustError>;
    if (maybeZinError.code === 'VALIDATION_ERROR') {
      throw error;
    }

    throw ErrorFactory.createValidationError(`Invalid URL: ${url}`, { cause: error });
  }
};

const validateUrl = (url: string, allowedDomains?: string[]): void => {
  return validate(url, allowedDomains);
};

/**
 * UrlValidator handles URL validation for SSRF protection
 * Sealed namespace for immutability
 */
export const UrlValidator: IUrlValidator = Object.freeze({
  validate,
  validateUrl,
});

// Re-export for backward compatibility
export { validate, validateUrl };
