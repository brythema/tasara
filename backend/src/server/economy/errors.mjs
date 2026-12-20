/* Error taxonomy. One error type, one JSON shape, predictable HTTP statuses. Services throw AppError;
   the HTTP layer serialises it. Never include raw Firestore errors, tokens or secrets in a
   client-facing message. */

const STATUS_BY_CODE = Object.freeze({
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500
});

/* Domain-specific codes that map onto the generic HTTP buckets. */
const DOMAIN_CODES = Object.freeze({
  INVALID_AMOUNT: 400,
  INVALID_ACCOUNT_NUMBER: 400,
  INVALID_MEMO: 400,
  INVALID_IDEMPOTENCY_KEY: 400,
  UNEXPECTED_FIELD: 400,
  SELF_TRANSFER: 400,
  MISSING_FIELD: 400,
  INVALID_WALLET_STATUS: 400,
  NON_REVERSIBLE_TRANSACTION: 400,
  TRANSACTION_CONTENTION: 409,
  MEMBER_NOT_FOUND: 404,
  TRANSACTION_NOT_FOUND: 404,
  WALLET_NOT_FOUND: 404,
  MEMBER_NOT_ELIGIBLE: 403,
  ADMIN_REQUIRED: 403,
  ACCOUNT_BLOCKED: 403,
  ACCOUNT_CLOSED: 403,
  EMAIL_NOT_VERIFIED: 403,
  PROFILE_REQUIRED: 403,
  LEGAL_ACCEPTANCE_REQUIRED: 403,
  SELLER_REQUIRED: 403,
  SELLER_NOT_FOUND: 404,
  KYC_DOCUMENT_REQUIRED: 409,
  EMAIL_RECIPIENT_INVALID: 409,
  ACCOUNT_CODE_MIGRATION_REQUIRED: 409,
  INSUFFICIENT_FUNDS: 409,
  FROZEN_WALLET: 409,
  TREASURY_SHORTAGE: 409,
  IDEMPOTENCY_CONFLICT: 409,
  DUPLICATE_REVERSAL: 409,
  ECONOMY_NOT_INITIALISED: 409,
  GENESIS_EXISTS: 409,
  CONFIG_INVALID: 500,
  TRANSACTION_TIMEOUT: 503
});

export class AppError extends Error {
  constructor(code, message, options = {}) {
    super(message || code);
    this.name = 'AppError';
    this.code = code;
    this.status = options.status || STATUS_BY_CODE[code] || DOMAIN_CODES[code] || 500;
    this.internal = Boolean(options.internal); // true = log detail, never echo it
    if (options.cause && !this.cause) this.cause = options.cause;
  }

  toJSON() {
    return { code: this.code, message: this.message };
  }
}

/* Convenience constructors keep call sites terse and the mapping in one place. */
export const errors = {
  validation: (message, code = 'VALIDATION_ERROR') => new AppError(code, message),
  unauthenticated: (message = 'Sign in to continue.') => new AppError('UNAUTHENTICATED', message),
  forbidden: (message = 'This action is not permitted for your account.', code = 'FORBIDDEN') =>
    new AppError(code, message),
  notFound: (message, code = 'NOT_FOUND') => new AppError(code, message || 'Not found.'),
  conflict: (message, code = 'CONFLICT') => new AppError(code, message),
  rateLimited: (message = 'Too many requests. Please try again later.') => new AppError('RATE_LIMITED', message),
  internal: (message = 'The request could not be completed.', cause) =>
    new AppError('INTERNAL', message, { internal: true, cause }),
  from(error) {
    if (error instanceof AppError) return error;
    const rawCode = error && error.code;
    const code = typeof rawCode === 'string' ? rawCode.toLowerCase() : Number(rawCode);
    if (code === 10 || code === '10' || code === 'aborted') {
      return new AppError(
        'TRANSACTION_CONTENTION',
        'This operation conflicted with another update. Please retry the request.',
        { internal: true, cause: error }
      );
    }
    if (code === 4 || code === '4' || code === 'deadline-exceeded' || code === 'deadline_exceeded') {
      return new AppError(
        'TRANSACTION_TIMEOUT',
        'The operation took too long to complete. Please retry the request.',
        { internal: true, cause: error }
      );
    }
    return errors.internal(undefined, error);
  }
};
