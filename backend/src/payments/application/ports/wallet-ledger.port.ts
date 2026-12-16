import { type Payment } from '../../domain/entities/payment.entity';
import { type WithdrawalMethod } from '../../domain/entities/withdrawal-request.entity';

export const WALLET_LEDGER_PORT = Symbol('WALLET_LEDGER_PORT');

export interface WalletLedgerPort {
  getAvailableBalance(professionalId: string): Promise<number>;
  creditReleasedEscrow(payment: Payment): Promise<void>;
  /**
   * Atomically debits the wallet and records the withdrawal as IN PROGRESS.
   * Fails with "insufficient funds" when the balance does not cover it, even
   * when several withdrawals race: the balance can never go negative.
   */
  reserveWithdrawal(params: {
    withdrawalId: string;
    professionalId: string;
    amount: number;
    method: WithdrawalMethod;
    requestedAt: Date;
  }): Promise<void>;
  completeWithdrawal(params: {
    withdrawalId: string;
    processedAt: Date;
    gatewayReference: string;
  }): Promise<void>;
  /** Marks the withdrawal failed and gives the money back (idempotent). */
  failWithdrawal(params: {
    withdrawalId: string;
    professionalId: string;
    amount: number;
  }): Promise<void>;
}
