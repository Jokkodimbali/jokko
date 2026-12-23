import { RoleUtilisateur } from '@prisma/client';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import { PaymentsFacade } from './payments-facade.service';

const authUser = (sub: string, role: RoleUtilisateur): AuthUser => ({
  sub,
  role,
  phoneNumber: '+221770000000',
});

describe('PaymentsFacade escrow release', () => {
  let paymentQuery: { getPaymentById: jest.Mock };
  let escrow: { releaseEscrow: jest.Mock; getReleaseDelayMs: jest.Mock };
  let reservations: { getReservationById: jest.Mock };
  let professionals: { findByUserId: jest.Mock };
  let facade: PaymentsFacade;
  let windowElapsed: boolean;

  const buildPayment = () => ({
    id: 'payment-1',
    bookingId: 'booking-1',
    clientId: 'client-1',
    professionalId: 'pro-profile-1',
    isEscrowReleaseWindowElapsed: () => windowElapsed,
  });

  beforeEach(() => {
    windowElapsed = false;
    paymentQuery = {
      getPaymentById: jest.fn().mockImplementation(() => buildPayment()),
    };
    escrow = {
      releaseEscrow: jest.fn().mockResolvedValue({ id: 'payment-1' }),
      // A contestation window is configured unless a test says otherwise.
      getReleaseDelayMs: jest.fn().mockReturnValue(48 * 3_600_000),
    };
    reservations = {
      getReservationById: jest.fn().mockResolvedValue({ statut: 'TERMINEE' }),
    };
    professionals = {
      findByUserId: jest.fn().mockResolvedValue({ id: 'pro-profile-1' }),
    };

    facade = new PaymentsFacade(
      {} as never,
      paymentQuery as never,
      escrow as never,
      {} as never,
      reservations as never,
      {} as never,
      professionals as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
  });

  it('lets the client who paid confirm and release at any time', async () => {
    await facade.releaseEscrowForUser(
      authUser('client-1', RoleUtilisateur.CLIENT),
      'payment-1',
    );

    expect(escrow.releaseEscrow).toHaveBeenCalledWith('payment-1');
  });

  it('lets an administrator release at any time', async () => {
    await facade.releaseEscrowForUser(
      authUser('admin-1', RoleUtilisateur.ADMIN),
      'payment-1',
    );

    expect(escrow.releaseEscrow).toHaveBeenCalledWith('payment-1');
  });

  it('blocks the provider while the contestation window is still open', async () => {
    windowElapsed = false;

    await expect(
      facade.releaseEscrowForUser(
        authUser('pro-user-1', RoleUtilisateur.PRESTATAIRE),
        'payment-1',
      ),
    ).rejects.toMatchObject({ code: 'ESCROW_RELEASE_WINDOW_NOT_ELAPSED' });

    expect(escrow.releaseEscrow).not.toHaveBeenCalled();
  });

  it('enforces no window when funds are released at completion (delay 0)', async () => {
    escrow.getReleaseDelayMs.mockReturnValue(0);
    windowElapsed = false;

    await facade.releaseEscrowForUser(
      authUser('pro-user-1', RoleUtilisateur.PRESTATAIRE),
      'payment-1',
    );

    expect(escrow.releaseEscrow).toHaveBeenCalledWith('payment-1');
  });

  it('lets the provider release once the window is over', async () => {
    windowElapsed = true;

    await facade.releaseEscrowForUser(
      authUser('pro-user-1', RoleUtilisateur.PRESTATAIRE),
      'payment-1',
    );

    expect(escrow.releaseEscrow).toHaveBeenCalledWith('payment-1');
  });

  it('applies the same window to a doctor', async () => {
    windowElapsed = false;

    await expect(
      facade.releaseEscrowForUser(
        authUser('doc-user-1', RoleUtilisateur.MEDECIN),
        'payment-1',
      ),
    ).rejects.toMatchObject({ code: 'ESCROW_RELEASE_WINDOW_NOT_ELAPSED' });
  });

  it('refuses a provider who is not the one of this payment', async () => {
    windowElapsed = true;
    professionals.findByUserId.mockResolvedValue({ id: 'someone-else' });

    await expect(
      facade.releaseEscrowForUser(
        authUser('pro-user-2', RoleUtilisateur.PRESTATAIRE),
        'payment-1',
      ),
    ).rejects.toMatchObject({ code: 'PAYMENT_UNAUTHORIZED_ACCESS' });

    expect(escrow.releaseEscrow).not.toHaveBeenCalled();
  });

  it('refuses a client who is not the payer', async () => {
    await expect(
      facade.releaseEscrowForUser(
        authUser('client-2', RoleUtilisateur.CLIENT),
        'payment-1',
      ),
    ).rejects.toMatchObject({ code: 'ESCROW_RELEASE_PROFESSIONAL_ONLY' });

    expect(escrow.releaseEscrow).not.toHaveBeenCalled();
  });

  it('never releases while the reservation is in dispute', async () => {
    reservations.getReservationById.mockResolvedValue({ statut: 'LITIGE' });

    await expect(
      facade.releaseEscrowForUser(
        authUser('client-1', RoleUtilisateur.CLIENT),
        'payment-1',
      ),
    ).rejects.toMatchObject({
      code: 'ESCROW_RELEASE_FORBIDDEN_DURING_DISPUTE',
    });

    expect(escrow.releaseEscrow).not.toHaveBeenCalled();
  });

  it('never releases before the service is completed', async () => {
    reservations.getReservationById.mockResolvedValue({ statut: 'CONFIRMEE' });

    await expect(
      facade.releaseEscrowForUser(
        authUser('client-1', RoleUtilisateur.CLIENT),
        'payment-1',
      ),
    ).rejects.toMatchObject({
      code: 'ESCROW_RELEASE_REQUIRES_COMPLETED_RESERVATION',
    });
  });
});

describe('PaymentsFacade webhook events', () => {
  let webhookEvents: {
    recordReceived: jest.Mock;
    markProcessed: jest.Mock;
    markFailed: jest.Mock;
  };
  let security: { verifySignature: jest.Mock };
  let paymentCommand: { processPaymentWebhook: jest.Mock };
  let pharmacy: { processGatewayStatus: jest.Mock };
  let material: { processGatewayStatus: jest.Mock };
  let facade: PaymentsFacade;

  beforeEach(() => {
    webhookEvents = {
      recordReceived: jest.fn().mockResolvedValue({ isReplay: false }),
      markProcessed: jest.fn().mockResolvedValue(undefined),
      markFailed: jest.fn().mockResolvedValue(undefined),
    };
    security = { verifySignature: jest.fn().mockReturnValue(true) };
    paymentCommand = {
      processPaymentWebhook: jest.fn().mockResolvedValue(undefined),
    };
    pharmacy = { processGatewayStatus: jest.fn().mockResolvedValue(false) };
    material = { processGatewayStatus: jest.fn().mockResolvedValue(false) };

    facade = new PaymentsFacade(
      paymentCommand as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      webhookEvents,
      security,
      {} as never,
      {} as never,
      pharmacy as never,
      material as never,
    );
  });

  it('verifies the signature against the exact raw body when provided', async () => {
    await facade.processGatewayWebhookEvent({
      gatewayReference: 'wave_ref_1',
      status: 'completed',
      signature: 'sig',
      timestamp: '123',
      rawPayload: '{"exact":"bytes"}',
      payload: { reordered: true },
    });

    expect(security.verifySignature).toHaveBeenCalledWith({
      rawPayload: '{"exact":"bytes"}',
      signature: 'sig',
      timestamp: '123',
    });
  });

  it('rejects an invalid signature before recording anything', async () => {
    security.verifySignature.mockReturnValue(false);

    await expect(
      facade.processGatewayWebhookEvent({
        gatewayReference: 'wave_ref_1',
        status: 'completed',
        payload: {},
      }),
    ).rejects.toMatchObject({ code: expect.stringContaining('SIGNATURE') });

    expect(webhookEvents.recordReceived).not.toHaveBeenCalled();
  });

  it('does not process a replayed event twice', async () => {
    webhookEvents.recordReceived.mockResolvedValue({ isReplay: true });

    await expect(
      facade.processGatewayWebhookEvent({
        gatewayReference: 'wave_ref_1',
        status: 'completed',
        payload: {},
      }),
    ).resolves.toEqual({ received: true, processed: false, replay: true });

    expect(paymentCommand.processPaymentWebhook).not.toHaveBeenCalled();
  });

  it('marks the event as failed so the provider can retry it', async () => {
    paymentCommand.processPaymentWebhook.mockRejectedValue(new Error('boom'));

    await expect(
      facade.processGatewayWebhookEvent({
        gatewayReference: 'wave_ref_1',
        status: 'completed',
        payload: {},
      }),
    ).rejects.toThrow('boom');

    expect(webhookEvents.markFailed).toHaveBeenCalledWith(
      'wave_ref_1:completed',
      'boom',
    );
    expect(webhookEvents.markProcessed).not.toHaveBeenCalled();
  });

  it('marks the event as processed on success', async () => {
    await expect(
      facade.processGatewayWebhookEvent({
        gatewayReference: 'wave_ref_1',
        status: 'completed',
        payload: {},
      }),
    ).resolves.toEqual({ received: true, processed: true, replay: false });

    expect(webhookEvents.markProcessed).toHaveBeenCalledWith(
      'wave_ref_1:completed',
    );
  });

  it('ignores a call without reference or status', async () => {
    await expect(
      facade.processGatewayWebhookEvent({ payload: {} }),
    ).resolves.toEqual({ received: true, processed: false, replay: false });

    expect(security.verifySignature).not.toHaveBeenCalled();
  });
});

describe('PaymentsFacade payment initiation', () => {
  const build = (statut: string, statutAjustementPrix = 'AUCUN') => {
    const reservations = {
      getReservationById: jest.fn().mockResolvedValue({
        statut,
        statutAjustementPrix,
        clientId: 'client-1',
        serviceId: 'service-1',
      }),
    };
    const services = { getServiceById: jest.fn() };
    const facade = new PaymentsFacade(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      reservations as never,
      {} as never,
      services as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { facade, services };
  };

  it.each(['ANNULEE', 'TERMINEE', 'EN_COURS', 'NO_SHOW', 'LITIGE'])(
    'refuses to open a payment for a %s reservation',
    async (statut) => {
      const { facade, services } = build(statut);

      await expect(
        facade.initiatePaymentForReservation(
          authUser('client-1', RoleUtilisateur.CLIENT),
          { bookingId: 'booking-1', method: 'WAVE' } as never,
        ),
      ).rejects.toThrow('ne peut plus être payée');
      expect(services.getServiceById).not.toHaveBeenCalled();
    },
  );

  it('asks the client to answer a pending price adjustment first', async () => {
    const { facade, services } = build('CONFIRMEE', 'EN_ATTENTE_CLIENT');

    await expect(
      facade.initiatePaymentForReservation(
        authUser('client-1', RoleUtilisateur.CLIENT),
        { bookingId: 'booking-1', method: 'WAVE' } as never,
      ),
    ).rejects.toThrow('nouveau prix');
    expect(services.getServiceById).not.toHaveBeenCalled();
  });
});
