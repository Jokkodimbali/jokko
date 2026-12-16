import { DisputeRefundService } from './dispute-refund.service';

const configFor = (mode: 'mock' | 'external') =>
  ({
    get: (key: string) => (key === 'PAYMENT_GATEWAY_MODE' ? mode : undefined),
  }) as never;

const deliveries = {
  reopenAfterCourierCancellation: jest.fn().mockResolvedValue(false),
  switchToPickup: jest.fn().mockResolvedValue(undefined),
};

describe('DisputeRefundService', () => {
  const input = {
    disputeId: 'dispute-1',
    paymentId: 'payment-1',
    amount: 5_000,
    reason: 'Prestation non fournie',
  };

  it('records a completed refund only after the payment gateway succeeds', async () => {
    const prisma = {
      paiement: {
        findUnique: jest.fn().mockResolvedValue({
          gatewayReference: 'gateway-1',
          referenceFournisseur: null,
          escrowStatus: 'DISPUTED',
        }),
      },
      remboursementPaiement: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'refund-1' }),
        update: jest.fn().mockResolvedValue(undefined),
      },
    };
    const gateway = {
      processRefund: jest.fn().mockResolvedValue({
        success: true,
        gatewayReference: 'refund-provider-1',
      }),
    };
    const service = new DisputeRefundService(
      prisma as never,
      gateway as never,
      configFor('external'),
      deliveries as never,
    );

    await service.refundForDispute(input);

    expect(gateway.processRefund).toHaveBeenCalledWith({
      gatewayReference: 'gateway-1',
      amount: 5_000,
      reason: input.reason,
      idempotencyKey: 'dispute-refund:dispute-1',
    });
    expect(prisma.remboursementPaiement.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          statut: 'TERMINE',
          referenceFournisseur: 'refund-provider-1',
        }),
      }),
    );
  });

  it('does not call the provider twice when the dispute was already refunded', async () => {
    const prisma = {
      paiement: {
        findUnique: jest.fn().mockResolvedValue({
          gatewayReference: 'gateway-1',
          referenceFournisseur: null,
          escrowStatus: 'DISPUTED',
        }),
      },
      remboursementPaiement: {
        findUnique: jest.fn().mockResolvedValue({ statut: 'TERMINE' }),
      },
    };
    const gateway = { processRefund: jest.fn() };
    const service = new DisputeRefundService(
      prisma as never,
      gateway as never,
      configFor('external'),
      deliveries as never,
    );

    await service.refundForDispute(input);

    expect(gateway.processRefund).not.toHaveBeenCalled();
  });

  it('refunds a cancelled reservation to the original payment method before marking it refunded', async () => {
    const prisma = {
      paiement: {
        findUnique: jest
          .fn()
          .mockImplementation(
            ({ where }: { where: { reservationId?: string } }) =>
              Promise.resolve(
                where.reservationId
                  ? { id: 'payment-1', montant: 5_000, statut: 'SUCCES' }
                  : {
                      gatewayReference: 'gateway-1',
                      referenceFournisseur: null,
                      escrowStatus: 'LOCKED',
                    },
              ),
          ),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      remboursementPaiement: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'refund-1' }),
        update: jest.fn().mockResolvedValue(undefined),
      },
    };
    const gateway = {
      processRefund: jest.fn().mockResolvedValue({
        success: true,
        gatewayReference: 'refund-provider-1',
        data: { refunded: true },
      }),
    };
    const service = new DisputeRefundService(
      prisma as never,
      gateway as never,
      configFor('external'),
      deliveries as never,
    );

    await service.refundForCancellation({
      reservationId: 'reservation-1',
      reason: 'Annulation du RDV',
    });

    expect(gateway.processRefund).toHaveBeenCalledWith({
      gatewayReference: 'gateway-1',
      amount: 5_000,
      reason: 'Annulation du RDV',
      idempotencyKey: 'reservation-cancellation-refund:reservation-1',
    });
    expect(prisma.remboursementPaiement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        reservationId: 'reservation-1',
        paiementId: 'payment-1',
      }),
    });
    expect(prisma.paiement.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          statut: 'REMBOURSE',
          escrowStatus: 'REFUNDED',
        }),
      }),
    );
    expect(prisma.remboursementPaiement.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ statut: 'TERMINE', estSimule: false }),
      }),
    );
  });

  it('rejects a simulated refund without marking the payment refunded', async () => {
    const prisma = {
      paiement: {
        findUnique: jest
          .fn()
          .mockImplementation(
            ({ where }: { where: { reservationId?: string } }) =>
              Promise.resolve(
                where.reservationId
                  ? { id: 'payment-1', montant: 5000, statut: 'SUCCES' }
                  : { gatewayReference: 'gateway-1', escrowStatus: 'LOCKED' },
              ),
          ),
        updateMany: jest.fn(),
      },
      remboursementPaiement: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'refund-1' }),
        update: jest.fn().mockResolvedValue(undefined),
      },
    };
    const gateway = {
      processRefund: jest
        .fn()
        .mockResolvedValue({ success: true, data: { simulated: true } }),
    };
    const service = new DisputeRefundService(
      prisma as never,
      gateway as never,
      configFor('external'),
      deliveries as never,
    );

    await expect(
      service.refundForCancellation({
        reservationId: 'reservation-1',
        reason: 'Annulation',
      }),
    ).rejects.toMatchObject({
      response: { errorCode: 'PAYMENTS_REAL_REFUND_PROVIDER_REQUIRED' },
    });
    expect(prisma.paiement.updateMany).not.toHaveBeenCalled();
    expect(prisma.remboursementPaiement.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ statut: 'ECHEC' }),
      }),
    );
  });

  it('does not mark the payment refunded when the provider rejects cancellation refund', async () => {
    const prisma = {
      paiement: {
        findUnique: jest
          .fn()
          .mockImplementation(
            ({ where }: { where: { reservationId?: string } }) =>
              Promise.resolve(
                where.reservationId
                  ? { id: 'payment-1', montant: 5_000, statut: 'SUCCES' }
                  : {
                      gatewayReference: 'gateway-1',
                      referenceFournisseur: null,
                      escrowStatus: 'LOCKED',
                    },
              ),
          ),
        updateMany: jest.fn(),
      },
      remboursementPaiement: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'refund-1' }),
        update: jest.fn().mockResolvedValue(undefined),
      },
    };
    const gateway = {
      processRefund: jest.fn().mockResolvedValue({ success: false }),
    };
    const service = new DisputeRefundService(
      prisma as never,
      gateway as never,
      configFor('external'),
      deliveries as never,
    );

    await expect(
      service.refundForCancellation({
        reservationId: 'reservation-1',
        reason: 'Annulation',
      }),
    ).rejects.toThrow();
    expect(prisma.paiement.updateMany).not.toHaveBeenCalled();
    expect(prisma.remboursementPaiement.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ statut: 'ECHEC' }),
      }),
    );
  });

  it('refuses cancellation when a paid reservation has no payment record', async () => {
    const prisma = {
      paiement: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const gateway = { processRefund: jest.fn() };
    const service = new DisputeRefundService(
      prisma as never,
      gateway as never,
      configFor('external'),
      deliveries as never,
    );

    await expect(
      service.refundForCancellation({
        reservationId: 'reservation-1',
        reason: 'Annulation',
        paymentRequired: true,
      }),
    ).rejects.toMatchObject({
      response: { errorCode: 'PAYMENTS_CANCELLATION_PAYMENT_MISSING' },
    });
    expect(gateway.processRefund).not.toHaveBeenCalled();
  });

  it('refuses cancellation while payment is pending', async () => {
    const prisma = {
      paiement: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'payment-1', statut: 'EN_ATTENTE' }),
      },
    };
    const gateway = { processRefund: jest.fn() };
    const service = new DisputeRefundService(
      prisma as never,
      gateway as never,
      configFor('external'),
      deliveries as never,
    );

    await expect(
      service.refundForCancellation({
        paymentRequired: true,
        reservationId: 'reservation-1',
        reason: 'Annulation',
      }),
    ).rejects.toMatchObject({
      response: { errorCode: 'PAYMENTS_CANCELLATION_PAYMENT_PENDING' },
    });
    expect(gateway.processRefund).not.toHaveBeenCalled();
  });

  it('lets a never-paid reservation be cancelled while a payment is pending', async () => {
    const prisma = {
      paiement: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'payment-1', statut: 'EN_ATTENTE' }),
      },
    };
    const gateway = { processRefund: jest.fn() };
    const service = new DisputeRefundService(
      prisma as never,
      gateway as never,
      configFor('external'),
      deliveries as never,
    );

    await expect(
      service.refundForCancellation({
        paymentRequired: false,
        reservationId: 'reservation-1',
        reason: 'Annulation',
      }),
    ).resolves.toBeUndefined();
    expect(gateway.processRefund).not.toHaveBeenCalled();
  });

  describe('simulated gateway', () => {
    const buildPrisma = () => ({
      paiement: {
        findUnique: jest
          .fn()
          .mockImplementation(
            ({ where }: { where: { reservationId?: string; id?: string } }) =>
              Promise.resolve(
                where.reservationId
                  ? { id: 'payment-1', montant: 5000, statut: 'SUCCES' }
                  : { gatewayReference: 'gateway-1', escrowStatus: 'LOCKED' },
              ),
          ),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      remboursementPaiement: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'refund-1' }),
        update: jest.fn().mockResolvedValue(undefined),
      },
    });

    it('accepts a simulated refund while the whole gateway is simulated', async () => {
      const prisma = buildPrisma();
      const gateway = {
        processRefund: jest
          .fn()
          .mockResolvedValue({ success: true, data: { simulated: true } }),
      };
      const service = new DisputeRefundService(
        prisma as never,
        gateway as never,
        configFor('mock'),
        deliveries as never,
      );

      await service.refundForCancellation({
        reservationId: 'reservation-1',
        reason: 'Annulation',
      });

      expect(prisma.remboursementPaiement.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ statut: 'TERMINE', estSimule: true }),
        }),
      );
      expect(prisma.paiement.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ statut: 'REMBOURSE' }),
        }),
      );
    });

    it('refuses a second refund of a payment already refunded by another path', async () => {
      const prisma = buildPrisma();
      prisma.remboursementPaiement.findFirst.mockResolvedValue({
        id: 'other-refund',
      });
      const gateway = { processRefund: jest.fn() };
      const service = new DisputeRefundService(
        prisma as never,
        gateway as never,
        configFor('mock'),
        deliveries as never,
      );

      await expect(
        service.refundForCancellation({
          reservationId: 'reservation-1',
          reason: 'Annulation',
        }),
      ).rejects.toMatchObject({
        response: { errorCode: 'PAYMENTS_REFUND_ALREADY_EXISTS' },
      });
      expect(gateway.processRefund).not.toHaveBeenCalled();
    });

    it('refunds a payment on behalf of an administrator through the provider', async () => {
      const prisma = buildPrisma();
      prisma.paiement.findUnique.mockImplementation(
        ({ where }: { where: { id?: string } }) =>
          Promise.resolve(
            where.id
              ? {
                  id: 'payment-1',
                  montant: 5000,
                  statut: 'SUCCES',
                  reservationId: 'reservation-1',
                  reservation: { statut: 'PAYEE_SEQUESTRE' },
                  gatewayReference: 'gateway-1',
                  escrowStatus: 'LOCKED',
                }
              : null,
          ),
      );
      const reservationUpdate = jest.fn().mockResolvedValue({ count: 1 });
      Object.assign(prisma, {
        reservation: { updateMany: reservationUpdate },
      });
      const gateway = {
        processRefund: jest
          .fn()
          .mockResolvedValue({ success: true, data: { refunded: true } }),
      };
      const service = new DisputeRefundService(
        prisma as never,
        gateway as never,
        configFor('external'),
        deliveries as never,
      );

      await service.refundForAdmin({
        paymentId: 'payment-1',
        reason: 'Geste commercial',
      });

      expect(gateway.processRefund).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 5000,
          idempotencyKey: 'admin-refund:payment-1',
        }),
      );
      expect(prisma.paiement.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            escrowStatus: { in: ['LOCKED', 'DISPUTED'] },
          }),
        }),
      );
      expect(reservationUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { statut: 'ANNULEE', raisonAnnulation: 'Geste commercial' },
        }),
      );
      expect(deliveries.switchToPickup).toHaveBeenCalledWith('reservation-1');
    });

    it('refuses a direct refund while a dispute is open on the reservation', async () => {
      const prisma = buildPrisma();
      prisma.paiement.findUnique.mockResolvedValue({
        id: 'payment-1',
        montant: 5000,
        statut: 'SUCCES',
        reservationId: 'reservation-1',
        reservation: { statut: 'LITIGE' },
      });
      const gateway = { processRefund: jest.fn() };
      const service = new DisputeRefundService(
        prisma as never,
        gateway as never,
        configFor('external'),
        deliveries as never,
      );

      await expect(
        service.refundForAdmin({
          paymentId: 'payment-1',
          reason: 'Geste commercial',
        }),
      ).rejects.toBeDefined();
      expect(gateway.processRefund).not.toHaveBeenCalled();
    });
  });
});
