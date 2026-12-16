import { Injectable, Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PaymentDomainError } from '../../domain/errors/payment.domain-error';
import {
  DOMAIN_EVENT_DISPATCHER,
  type DomainEventDispatcher,
} from '../../../shared/domain/events/domain-event-dispatcher';
import {
  WithdrawalRequestedEvent,
  WithdrawalCompletedEvent,
} from '../../domain/events/payment.events';
import {
  WITHDRAWALS_REPOSITORY_PORT,
  type WithdrawalsRepository,
} from '../ports/withdrawals-repository.port';
import {
  WALLET_LEDGER_PORT,
  type WalletLedgerPort,
} from '../ports/wallet-ledger.port';
import { type WithdrawalRequest } from '../../domain/entities/withdrawal-request.entity';
import {
  WITHDRAWAL_MAX_AMOUNT,
  WITHDRAWAL_MIN_AMOUNT,
} from '../../domain/payment.constants';
import { NotificationsService } from '../../../notifications/application/services/notifications.service';
import { NOTIFICATION_TYPES } from '../../../notifications/domain/entities/notification.entity';
import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class WithdrawalService {
  private readonly logger = new Logger(WithdrawalService.name);

  constructor(
    @Inject(WITHDRAWALS_REPOSITORY_PORT)
    private readonly withdrawalsRepository: WithdrawalsRepository,
    @Inject(WALLET_LEDGER_PORT)
    private readonly walletLedger: WalletLedgerPort,
    @Inject(DOMAIN_EVENT_DISPATCHER)
    private readonly domainEventDispatcher: DomainEventDispatcher,
    private readonly notificationsService: NotificationsService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Flow: validate -> atomically debit the wallet and record the request as
   * IN PROGRESS -> pay out -> mark completed. If the payout fails the debit
   * is reversed, so money is never lost nor created.
   *
   * No real payout provider (Wave / Orange Money business API) is integrated
   * yet: in a non-simulated environment the request is refused up-front
   * instead of pretending that the money was sent.
   */
  async requestWithdrawal(params: {
    professionalId: string;
    amount: number;
    method: 'WAVE' | 'ORANGE_MONEY';
  }): Promise<WithdrawalRequest> {
    const { professionalId, amount, method } = params;

    if (amount < WITHDRAWAL_MIN_AMOUNT) {
      throw PaymentDomainError.withdrawalAmountTooLow(
        WITHDRAWAL_MIN_AMOUNT,
        amount,
      );
    }
    if (amount > WITHDRAWAL_MAX_AMOUNT) {
      throw PaymentDomainError.withdrawalAmountTooHigh(
        WITHDRAWAL_MAX_AMOUNT,
        amount,
      );
    }
    if (!Number.isInteger(amount)) {
      throw PaymentDomainError.invalidAmountNotWholeXof();
    }
    if (!this.isSimulatedPayout()) {
      throw PaymentDomainError.withdrawalProviderNotConfigured();
    }

    const withdrawalId = randomUUID();
    const requestedAt = new Date();

    await this.walletLedger.reserveWithdrawal({
      withdrawalId,
      professionalId,
      amount,
      method,
      requestedAt,
    });

    this.domainEventDispatcher.publish(
      new WithdrawalRequestedEvent(
        withdrawalId,
        professionalId,
        amount,
        method,
      ),
    );

    try {
      await this.walletLedger.completeWithdrawal({
        withdrawalId,
        processedAt: new Date(),
        // Clearly marked so a simulated payout can never be mistaken for a
        // real provider reference in reconciliation.
        gatewayReference: `SIM_WD_${withdrawalId}`,
      });
    } catch (error) {
      this.logger.error(
        `Withdrawal ${withdrawalId} failed, restoring wallet: ${String(error)}`,
      );
      await this.walletLedger.failWithdrawal({
        withdrawalId,
        professionalId,
        amount,
      });
      throw error;
    }

    await this.notifyCompleted(withdrawalId, professionalId, amount, method);

    const processed = await this.withdrawalsRepository.findById(withdrawalId);
    if (!processed) {
      throw PaymentDomainError.withdrawalNotFound(withdrawalId);
    }
    return processed;
  }

  async getProfessionalWithdrawals(
    professionalId: string,
  ): Promise<WithdrawalRequest[]> {
    return this.withdrawalsRepository.findByProfessionalId(professionalId);
  }

  private async notifyCompleted(
    withdrawalId: string,
    professionalId: string,
    amount: number,
    method: 'WAVE' | 'ORANGE_MONEY',
  ): Promise<void> {
    this.domainEventDispatcher.publish(
      new WithdrawalCompletedEvent(withdrawalId, professionalId, amount),
    );

    const professional =
      await this.prisma.profilProfessionnel.findUniqueOrThrow({
        where: { id: professionalId },
        select: { utilisateurId: true },
      });

    await this.notificationsService.createInAppNotification({
      userId: professional.utilisateurId,
      type: NOTIFICATION_TYPES.RETRAIT_EFFECTUE,
      title: 'Retrait effectué',
      body: `${amount.toLocaleString('fr-FR')} FCFA ont été retirés de votre portefeuille vers ${method === 'WAVE' ? 'Wave' : 'Orange Money'}.`,
      data: {
        withdrawalId,
        amount,
        method,
        walletDebit: true,
      },
    });
  }

  private isSimulatedPayout(): boolean {
    const mode =
      this.config.get<string>('PAYMENT_GATEWAY_MODE') ??
      (this.config.get<string>('NODE_ENV') === 'production'
        ? 'external'
        : 'mock');
    return mode === 'mock';
  }
}
