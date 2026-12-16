export const PAYMENT_COMMISSION_RATE_PERCENT = 10;

/** Withdrawal bounds in FCFA, shared by the DTO and the service. */
export const WITHDRAWAL_MIN_AMOUNT = 2000;
export const WITHDRAWAL_MAX_AMOUNT = 500000;

/** Contestation window before escrow is released automatically. */
/** 0 = funds are released as soon as the service is completed. */
export const DEFAULT_ESCROW_RELEASE_DELAY_HOURS = 0;
