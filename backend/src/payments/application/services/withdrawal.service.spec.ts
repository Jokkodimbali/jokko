import { WithdrawalService } from './withdrawal.service';
import { PaymentAmount } from '../../domain/value-objects/payment-amount.vo';
import { WithdrawalStatus } from '../../domain/value-objects/payment-types.vo';
import type { WithdrawalRequest } from '../../domain/entities/withdrawal-request.entity';

describe('WithdrawalService', () => {
  function setup(
    options: {
      method?: 'WAVE' | 'ORANGE_MONEY';
      mode?: 'mock' | 'external';
    } = {},
  ) {
    const { method = 'WAVE', mode = 'mock' } = options;
    let saved: WithdrawalRequest | undefined;
    const repository = {
      findById: jest.fn(async () => saved),
    };
    const ledger = {
      reserveWithdrawal: jest.fn(
        async (input: { withdrawalId: string; amount: number }) => {
          saved = {
            id: input.withdrawalId,
            professionalId: 'professional-profile-id',
            amount: PaymentAmount.create(input.amount),
            method,
            status: WithdrawalStatus.PROCESSING,
            requestedAt: new Date(),
          };
        },
      ),
      completeWithdrawal: jest.fn(async () => {
        saved = { ...saved!, status: WithdrawalStatus.COMPLETED };
      }),
      failWithdrawal: jest.fn().mockResolvedValue(undefined),
    };
    const dispatcher = { publish: jest.fn() };
    const notifications = {
      createInAppNotification: jest.fn(
        async ({ userId }: { userId: string }) => {
          if (userId !== 'professional-user-id') {
            throw new Error('Notification recipient must reference a user');
          }
        },
      ),
    };
    const prisma = {
      profilProfessionnel: {
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ utilisateurId: 'professional-user-id' }),
      },
    };
    const config = {
      get: (key: string) => (key === 'PAYMENT_GATEWAY_MODE' ? mode : undefined),
    };
    const service = new WithdrawalService(
      repository as never,
      ledger as never,
      dispatcher as never,
      notifications as never,
      prisma as never,
      config as never,
    );
    const params = {
      professionalId: 'professional-profile-id',
      amount: 3000,
      method,
    };
    return { service, repository, ledger, notifications, prisma, params };
  }

  it.each(['WAVE', 'ORANGE_MONEY'] as const)(
    'reserves, completes and notifies a %s withdrawal',
    async (method) => {
      const { service, ledger, notifications, params } = setup({ method });
      const result = await service.requestWithdrawal(params);

      expect(result.status).toBe(WithdrawalStatus.COMPLETED);
      expect(ledger.reserveWithdrawal).toHaveBeenCalledTimes(1);
      expect(ledger.reserveWithdrawal).toHaveBeenCalledWith(
        expect.objectContaining({
          professionalId: params.professionalId,
          amount: 3000,
          method,
        }),
      );
      expect(ledger.completeWithdrawal).toHaveBeenCalledWith(
        expect.objectContaining({
          withdrawalId: result.id,
          gatewayReference: `SIM_WD_${result.id}`,
        }),
      );
      expect(notifications.createInAppNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'professional-user-id',
          type: 'RETRAIT_EFFECTUE',
          data: {
            withdrawalId: result.id,
            amount: 3000,
            method,
            walletDebit: true,
          },
        }),
      );
    },
  );

  it('refuses to fake a payout when no real provider is configured', async () => {
    const { service, ledger, params } = setup({ mode: 'external' });
    await expect(service.requestWithdrawal(params)).rejects.toMatchObject({
      code: 'WITHDRAWAL_PROVIDER_NOT_CONFIGURED',
    });
    expect(ledger.reserveWithdrawal).not.toHaveBeenCalled();
  });

  it.each([
    [1999, 'WITHDRAWAL_AMOUNT_TOO_LOW'],
    [500001, 'WITHDRAWAL_AMOUNT_TOO_HIGH'],
    [3000.5, 'PAYMENT_AMOUNT_NOT_WHOLE_XOF'],
  ])(
    'rejects an amount of %s before touching the wallet',
    async (amount, code) => {
      const { service, ledger, params } = setup();
      await expect(
        service.requestWithdrawal({ ...params, amount }),
      ).rejects.toMatchObject({ code });
      expect(ledger.reserveWithdrawal).not.toHaveBeenCalled();
    },
  );

  it('propagates insufficient funds raised by the atomic debit', async () => {
    const { service, ledger, notifications, params } = setup();
    ledger.reserveWithdrawal.mockRejectedValue(
      Object.assign(new Error('insufficient'), {
        code: 'PAYMENT_INSUFFICIENT_FUNDS',
      }),
    );
    await expect(service.requestWithdrawal(params)).rejects.toMatchObject({
      code: 'PAYMENT_INSUFFICIENT_FUNDS',
    });
    expect(ledger.completeWithdrawal).not.toHaveBeenCalled();
    expect(notifications.createInAppNotification).not.toHaveBeenCalled();
  });

  it('gives the money back when the payout step fails', async () => {
    const { service, ledger, notifications, params } = setup();
    ledger.completeWithdrawal.mockRejectedValue(new Error('payout failed'));

    await expect(service.requestWithdrawal(params)).rejects.toThrow(
      'payout failed',
    );

    expect(ledger.failWithdrawal).toHaveBeenCalledWith(
      expect.objectContaining({
        professionalId: params.professionalId,
        amount: 3000,
      }),
    );
    expect(notifications.createInAppNotification).not.toHaveBeenCalled();
  });
});
