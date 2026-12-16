import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  PAYMENTS_REPOSITORY_PORT,
  type PaymentsRepository,
} from '../ports/payments-repository.port';
import { DisputeRefundService } from '../services/dispute-refund.service';
import { EscrowService } from '../services/escrow.service';
import { PaymentCommandService } from '../services/payment-command.service';

const DEFAULT_INTERVAL_MS = 60_000;
const STALE_ATTEMPT_MS = 30 * 60 * 1000;
const BATCH_SIZE = 50;
/** Leaves the normal cancellation flow time to refund before we step in. */
const ORPHAN_REFUND_GRACE_MS = 10 * 60 * 1000;
const IDEMPOTENCY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Background housekeeping of the payment module. Every task is idempotent
 * (state changes are conditional writes), so running on several instances or
 * after a crash is safe; the in-process guard only avoids overlapping runs.
 *
 * Disable with PAYMENTS_MAINTENANCE_ENABLED=false (always off under test).
 */
@Injectable()
export class PaymentsMaintenanceService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PaymentsMaintenanceService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(PAYMENTS_REPOSITORY_PORT)
    private readonly paymentsRepository: PaymentsRepository,
    private readonly paymentCommand: PaymentCommandService,
    private readonly escrow: EscrowService,
    private readonly disputeRefunds: DisputeRefundService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    if (!this.isEnabled()) {
      return;
    }
    const interval = Number(
      this.config.get<string>('PAYMENTS_MAINTENANCE_INTERVAL_MS') ??
        DEFAULT_INTERVAL_MS,
    );
    this.timer = setInterval(
      () => void this.runOnce(),
      Number.isFinite(interval) && interval >= 1000
        ? interval
        : DEFAULT_INTERVAL_MS,
    );
    // Never keep the process alive just for housekeeping.
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Runs every task once; exposed for tests and manual triggering. */
  async runOnce(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      await this.safely('expire stale payment attempts', () =>
        this.expireStaleAttempts(),
      );
      await this.safely('repair reservations of captured payments', () =>
        this.repairUnpaidReservations(),
      );
      await this.safely('refund payments of closed reservations', () =>
        this.refundOrphanedPayments(),
      );
      await this.safely('release due escrows', () => this.releaseDueEscrows());
      await this.safely('purge idempotency keys', () =>
        this.purgeIdempotencyKeys(),
      );
    } finally {
      this.running = false;
    }
  }

  async expireStaleAttempts(): Promise<number> {
    const stale = await this.paymentsRepository.findExpiredPayments(
      STALE_ATTEMPT_MS,
      BATCH_SIZE,
    );
    let handled = 0;
    for (const payment of stale) {
      await this.perItem(`expire attempt ${payment.id}`, async () => {
        await this.paymentCommand.expireStaleAttempt(payment.id);
        handled += 1;
      });
    }
    return handled;
  }

  /** Captured payment whose reservation update was lost to a crash. */
  async repairUnpaidReservations(): Promise<number> {
    const payments =
      await this.paymentsRepository.findCapturedPaymentsWithUnpaidReservation(
        BATCH_SIZE,
      );
    let handled = 0;
    for (const payment of payments) {
      await this.perItem(`repair reservation of ${payment.id}`, async () => {
        await this.paymentCommand.syncReservationWithCapturedPayment(payment);
        handled += 1;
      });
    }
    return handled;
  }

  /** Money captured for a reservation that was cancelled meanwhile. */
  async refundOrphanedPayments(): Promise<number> {
    const payments =
      await this.paymentsRepository.findCapturedPaymentsOnClosedReservations(
        new Date(Date.now() - ORPHAN_REFUND_GRACE_MS),
        BATCH_SIZE,
      );
    let handled = 0;
    for (const payment of payments) {
      await this.perItem(`refund orphan payment ${payment.id}`, async () => {
        await this.disputeRefunds.refundForCancellation({
          reservationId: payment.bookingId,
          reason: 'Reservation annulee : remboursement automatique',
        });
        handled += 1;
      });
    }
    return handled;
  }

  /** Escrow whose contestation window ended without a dispute. */
  async releaseDueEscrows(): Promise<number> {
    const due = await this.paymentsRepository.findDueEscrowReleases(
      new Date(),
      this.escrow.getReleaseDelayMs(),
      BATCH_SIZE,
    );
    let released = 0;
    for (const payment of due) {
      await this.perItem(`release escrow ${payment.id}`, async () => {
        await this.escrow.releaseEscrow(payment.id);
        released += 1;
      });
    }
    return released;
  }

  async purgeIdempotencyKeys(): Promise<number> {
    const purged = await this.prisma.cleIdempotence.deleteMany({
      where: {
        expireLe: { lt: new Date(Date.now() - IDEMPOTENCY_RETENTION_MS) },
      },
    });
    return purged.count;
  }

  private isEnabled(): boolean {
    if (this.config.get<string>('NODE_ENV') === 'test') {
      return false;
    }
    return this.config.get<string>('PAYMENTS_MAINTENANCE_ENABLED') !== 'false';
  }

  private async safely(
    label: string,
    task: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await task();
    } catch (error) {
      this.logger.error(
        `Payments maintenance "${label}" failed: ${String(error)}`,
      );
    }
  }

  /** One failing payment must never block the rest of the batch. */
  private async perItem(
    label: string,
    task: () => Promise<void>,
  ): Promise<void> {
    try {
      await task();
    } catch (error) {
      this.logger.warn(
        `Payments maintenance "${label}" skipped: ${String(error)}`,
      );
    }
  }
}
