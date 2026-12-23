import { parcelCode } from './parcel-code';
import { HttpException } from '@nestjs/common';
import { ReservationCommandService } from './reservation-command.service';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import type { Reservation } from '../../domain/entities/reservation.entity';

describe('ReservationCommandService', () => {
  const clientUser: AuthUser = {
    sub: 'client-id',
    role: 'CLIENT',
    phoneNumber: '+221772345678',
  };

  const professionalUser: AuthUser = {
    sub: 'professional-user-id',
    role: 'PRESTATAIRE',
    phoneNumber: '+221773456789',
  };
  const doctorUser: AuthUser = {
    sub: 'professional-user-id',
    role: 'MEDECIN',
    phoneNumber: '+221773456789',
  };

  const buildReservation = (
    overrides: Partial<Reservation> = {},
  ): Reservation =>
    ({
      id: 'reservation-id',
      clientId: 'client-id',
      professionnelId: 'professional-id',
      serviceId: 'service-id',
      dateHeure: new Date('2026-06-20T10:00:00.000Z'),
      adresseClient: 'Dakar Plateau',
      dureeMinutes: 60,
      statut: 'PAYEE_SEQUESTRE',
      notes: null,
      prixConvenu: 12000,
      statutAjustementPrix: 'AUCUN',
      prixAjustementPropose: null,
      raisonAjustementPrix: null,
      demandeAjustementPrixLe: null,
      raisonAnnulation: null,
      clientRating: null,
      clientReview: null,
      clientReviewedAt: null,
      creeLe: new Date('2026-06-10T10:00:00.000Z'),
      misAJourLe: new Date('2026-06-10T10:00:00.000Z'),
      ...overrides,
    }) as Reservation;

  const buildService = (overrides?: {
    reservation?: Reservation;
    professionalId?: string;
    env?: Record<string, string>;
  }) => {
    const reservationsRepository = {
      findById: jest
        .fn()
        .mockResolvedValue(overrides?.reservation ?? buildReservation()),
      findDetailedById: jest.fn().mockResolvedValue({
        ...(overrides?.reservation ?? buildReservation()),
        client: {
          id: 'client-id',
          nom: 'Client Jokko',
          numeroTelephone: '+221772345678',
          email: null,
          adresse: 'Dakar Plateau',
          urlAvatar: null,
        },
      }),
      update: jest.fn((reservation: Reservation) =>
        Promise.resolve(reservation),
      ),
      save: jest.fn((reservation: Reservation) => Promise.resolve(reservation)),
      saveFromNegotiation: jest.fn((reservation: Reservation) =>
        Promise.resolve(reservation),
      ),
      hasPaymentForReservation: jest.fn().mockResolvedValue(false),
    };
    const professionalsRepository = {
      findByUserId: jest.fn().mockResolvedValue({
        id: overrides?.professionalId ?? 'professional-id',
        utilisateur: {
          id: 'professional-user-id',
          nom: 'Prestataire Jokko',
        },
      }),
      findVerifiedById: jest.fn().mockResolvedValue({
        id: 'professional-id',
        utilisateur: {
          id: 'professional-user-id',
          nom: 'Prestataire Jokko',
        },
      }),
      getServiceById: jest.fn().mockResolvedValue({
        id: 'service-id',
        profilProfessionnelId: 'professional-id',
        nom: 'Informatique',
        prix: 15000,
        estDisponible: true,
        typePrix: 'NEGOCIABLE',
      }),
    };
    const eventBus = { publier: jest.fn() };
    const negotiationsFacade = {
      getAcceptedNegotiationForReservation: jest.fn().mockResolvedValue({
        id: 'negotiation-id',
        clientId: 'client-id',
        professionnelId: 'professional-id',
        serviceId: 'service-id',
        statut: 'ACCEPTEE',
        montantCourant: 12000,
        montantAccepte: 12000,
        dateHeureProposee: new Date('2030-06-20T10:00:00.000Z'),
        adresseClientProposee: 'Dakar Plateau',
        dureeMinutesProposee: 60,
      }),
    };
    const reservationClientNotificationService = {
      notifyReservationCreated: jest.fn(),
      notifyReservationStarted: jest.fn().mockResolvedValue(undefined),
      notifyReservationConfirmed: jest.fn(),
      notifyReservationRescheduled: jest.fn(),
      notifyReservationCreatedForProfessional: jest.fn(),
      notifyReservationCompleted: jest.fn(),
      notifyParcelReturned: jest.fn(),
      notifyTripStatus: jest.fn(),
      notifyReservationCancelled: jest.fn(),
      notifyReservationRefunded: jest.fn(),
      notifyReservationCancelledForProfessional: jest.fn(),
      notifyPriceAdjustmentProposed: jest.fn(),
    };
    const disputesFacade = {};
    const liveTrackingFacade = {
      finalizeReservationTracking: jest.fn(),
      getReservationTracking: jest
        .fn()
        .mockResolvedValue({ trackingStatus: 'TERMINEE' }),
    };
    const prisma = {
      negotiation: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ clientId: 'client-id', reservationId: null }),
      },
      devisMaterielNegotiation: {
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      paiement: {
        updateMany: jest.fn(),
      },
      remboursementPaiement: {
        findUnique: jest.fn().mockResolvedValue({
          statut: 'TERMINE',
          estSimule: false,
          montant: 5000,
          referenceFournisseur: 'refund-provider-1',
          paiement: { methode: 'WAVE' },
        }),
      },
      appel: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      commandePharmacie: { findFirst: jest.fn().mockResolvedValue(null) },
      commandeMateriel: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const realtimeEvents = {
      emitAsync: jest.fn().mockResolvedValue([undefined]),
    };
    const reservationQueryService = {
      checkAvailability: jest.fn().mockResolvedValue({
        available: true,
        withinAvailability: true,
        hasConflict: false,
      }),
    };

    return {
      service: new ReservationCommandService(
        reservationsRepository as never,
        professionalsRepository as never,
        eventBus,
        negotiationsFacade as never,
        reservationClientNotificationService as never,
        disputesFacade as never,
        liveTrackingFacade as never,
        prisma as never,
        {
          deleteAllForReservation: jest.fn().mockResolvedValue(undefined),
        } as never,
        realtimeEvents as never,
        reservationQueryService as never,
        {
          get: jest.fn((key: string) => overrides?.env?.[key] ?? 'mock'),
          getOrThrow: jest.fn(() => 'parcel-secret'),
        } as never,
        {
          quote: jest.fn().mockResolvedValue({ distanceKm: 4, amount: 6000 }),
        } as never,
      ),
      reservationsRepository,
      professionalsRepository,
      negotiationsFacade,
      eventBus,
      prisma,
      realtimeEvents,
      reservationQueryService,
      liveTrackingFacade,
      reservationClientNotificationService,
    };
  };

  it('notifies the client and publishes the update after a professional reschedules', async () => {
    const { service, reservationClientNotificationService, eventBus } =
      buildService({
        reservation: buildReservation({
          dateHeure: new Date('2030-06-20T10:00:00.000Z'),
        }),
      });

    const result = await service.rescheduleReservation(
      professionalUser,
      'reservation-id',
      {
        newDateTime: '2030-06-22T14:00:00.000Z',
      },
    );

    expect(result.dateHeure).toEqual(new Date('2030-06-22T14:00:00.000Z'));
    expect(
      reservationClientNotificationService.notifyReservationRescheduled,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        reservationId: 'reservation-id',
        clientId: 'client-id',
        dateHeure: new Date('2030-06-22T14:00:00.000Z'),
      }),
    );
    expect(eventBus.publier).toHaveBeenCalledWith(
      expect.objectContaining({ nom: 'reservations.updated' }),
    );
  });

  it('lets the assigned professional reschedule within 24 hours and still notifies the client', async () => {
    const {
      service,
      reservationClientNotificationService,
      reservationQueryService,
    } = buildService({
      reservation: buildReservation({
        dateHeure: new Date(Date.now() + 2 * 60 * 60 * 1000),
      }),
    });
    const target = new Date(Date.now() + 4 * 60 * 60 * 1000);

    const result = await service.rescheduleReservation(
      professionalUser,
      'reservation-id',
      {
        newDateTime: target.toISOString(),
      },
    );

    expect(result.dateHeure).toEqual(target);
    expect(reservationQueryService.checkAvailability).toHaveBeenCalledWith({
      professionalId: 'professional-id',
      dateHeure: target.toISOString(),
      dureeMinutes: 60,
      excludeReservationId: 'reservation-id',
    });
    expect(
      reservationClientNotificationService.notifyReservationRescheduled,
    ).toHaveBeenCalled();
  });

  it.each([
    [
      { available: false, withinAvailability: false },
      'RESERVATIONS_OUTSIDE_AVAILABILITY',
    ],
    [
      { available: false, withinAvailability: true },
      'RESERVATIONS_TIME_SLOT_UNAVAILABLE',
    ],
  ])(
    'refuses rescheduling outside a free professional slot',
    async (availability, errorCode) => {
      const {
        service,
        reservationQueryService,
        reservationsRepository,
        reservationClientNotificationService,
      } = buildService({
        reservation: buildReservation({
          dateHeure: new Date('2030-06-20T10:00:00.000Z'),
        }),
      });
      reservationQueryService.checkAvailability.mockResolvedValueOnce(
        availability,
      );

      await expect(
        service.rescheduleReservation(professionalUser, 'reservation-id', {
          newDateTime: '2030-06-22T14:00:00.000Z',
        }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ errorCode }),
      });
      expect(reservationsRepository.update).not.toHaveBeenCalled();
      expect(
        reservationClientNotificationService.notifyReservationRescheduled,
      ).not.toHaveBeenCalled();
    },
  );

  it('keeps the short-notice restriction for a client', async () => {
    const { service } = buildService({
      reservation: buildReservation({
        dateHeure: new Date(Date.now() + 2 * 60 * 60 * 1000),
      }),
    });

    await expect(
      service.rescheduleReservation(clientUser, 'reservation-id', {
        newDateTime: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
      }),
    ).rejects.toThrow();
  });

  it('refuses to start a teleconsultation days before its time slot', async () => {
    const { service, reservationsRepository } = buildService({
      reservation: buildReservation({
        typeConsultation: 'TELECONSULTATION',
        dateHeure: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      }),
      professionalId: 'professional-id',
    });

    await expect(
      service.startReservation(doctorUser, 'reservation-id'),
    ).rejects.toMatchObject({ code: 'RESERVATION_TOO_EARLY_TO_START' });
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });

  it('starts a teleconsultation without requiring GPS tracking or arrival', async () => {
    const {
      service,
      reservationsRepository,
      liveTrackingFacade,
      reservationClientNotificationService,
    } = buildService({
      reservation: buildReservation({ typeConsultation: 'TELECONSULTATION' }),
      professionalId: 'professional-id',
    });

    const result = await service.startReservation(doctorUser, 'reservation-id');

    expect(result.statut).toBe('EN_COURS');
    expect(
      reservationClientNotificationService.notifyReservationStarted,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        reservationId: 'reservation-id',
        clientId: 'client-id',
        professionalUserId: 'professional-user-id',
      }),
    );
    expect(reservationsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ statut: 'EN_COURS' }),
    );
    expect(liveTrackingFacade.getReservationTracking).not.toHaveBeenCalled();
    expect(
      liveTrackingFacade.finalizeReservationTracking,
    ).not.toHaveBeenCalled();
  });

  it('refuses to book a service whose price is not set yet', async () => {
    const { service, reservationsRepository, professionalsRepository } =
      buildService();
    professionalsRepository.getServiceById.mockResolvedValue({
      id: 'service-id',
      profilProfessionnelId: 'professional-id',
      nom: 'Informatique',
      prix: 0,
      estDisponible: true,
      typePrix: 'NEGOCIABLE',
    });

    await expect(
      service.createReservation(clientUser, {
        professionnelId: 'professional-id',
        serviceId: 'service-id',
        dateHeure: '2030-06-20T10:00:00.000Z',
        adresseClient: 'Dakar Plateau',
        dureeMinutes: 60,
      }),
    ).rejects.toThrow('Le tarif de cette prestation');
    expect(reservationsRepository.save).not.toHaveBeenCalled();
  });

  it('notifies both the client and the professional when a reservation is created', async () => {
    const { service, reservationClientNotificationService } = buildService();

    await service.createReservation(clientUser, {
      professionnelId: 'professional-id',
      serviceId: 'service-id',
      dateHeure: '2030-06-20T10:00:00.000Z',
      adresseClient: 'Dakar Plateau',
      dureeMinutes: 60,
    });

    expect(
      reservationClientNotificationService.notifyReservationConfirmed,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: 'client-id',
        reservationId: expect.any(String),
      }),
    );
    expect(
      reservationClientNotificationService.notifyReservationCreatedForProfessional,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        professionalUserId: 'professional-user-id',
        clientName: 'Client Jokko',
      }),
    );
  });

  it('rejects reservation conversion when requested details differ from accepted negotiation details', async () => {
    const { service } = buildService();

    try {
      await service.createReservationFromNegotiation(clientUser, {
        negotiationId: 'negotiation-id',
        dateHeure: '2030-06-21T10:00:00.000Z',
        adresseClient: 'Dakar Plateau',
        dureeMinutes: 60,
      });
      throw new Error('Expected reservation conversion to fail.');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getResponse()).toMatchObject({
        errorCode: 'RESERVATIONS_NEGOTIATION_DETAILS_MISMATCH',
      });
    }
  });

  it('uses the new future slot when the accepted negotiation slot has expired', async () => {
    const { service, negotiationsFacade, reservationsRepository } =
      buildService();
    const negotiation =
      await negotiationsFacade.getAcceptedNegotiationForReservation();
    negotiationsFacade.getAcceptedNegotiationForReservation.mockResolvedValue({
      ...negotiation,
      dateHeureProposee: new Date(Date.now() - 60_000),
    });
    const newSlot = new Date(Date.now() + 3_600_000).toISOString();

    const reservation = await service.createReservationFromNegotiation(
      clientUser,
      {
        negotiationId: 'negotiation-id',
        dateHeure: newSlot,
        adresseClient: 'Dakar Plateau',
        dureeMinutes: 60,
      },
    );

    expect(reservation.dateHeure).toEqual(new Date(newSlot));
    expect(reservationsRepository.saveFromNegotiation).toHaveBeenCalledWith(
      expect.objectContaining({ dateHeure: new Date(newSlot) }),
      'negotiation-id',
    );
  });

  it('still rejects a past replacement slot for an expired negotiation', async () => {
    const { service, negotiationsFacade, reservationsRepository } =
      buildService();
    const negotiation =
      await negotiationsFacade.getAcceptedNegotiationForReservation();
    negotiationsFacade.getAcceptedNegotiationForReservation.mockResolvedValue({
      ...negotiation,
      dateHeureProposee: new Date(Date.now() - 120_000),
    });

    await expect(
      service.createReservationFromNegotiation(clientUser, {
        negotiationId: 'negotiation-id',
        dateHeure: new Date(Date.now() - 60_000).toISOString(),
        adresseClient: 'Dakar Plateau',
        dureeMinutes: 60,
      }),
    ).rejects.toMatchObject({
      code: 'RESERVATION_PAST_DATETIME',
    });
    expect(reservationsRepository.saveFromNegotiation).not.toHaveBeenCalled();
  });

  it('rejects paid transition when the requester is not the reservation client', async () => {
    const { service, reservationsRepository } = buildService({
      reservation: buildReservation({
        clientId: 'client-id',
        professionnelId: 'professional-id',
        statut: 'CONFIRMEE',
      }),
    });

    await expect(
      service.markAsPaid(professionalUser, 'reservation-id'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        errorCode: 'RESERVATIONS_UNAUTHORIZED',
      }),
    });
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });

  it('requires a captured payment to mark as paid in production, even with simulated payments', async () => {
    const { service, reservationsRepository, prisma } = buildService({
      reservation: buildReservation({ statut: 'CONFIRMEE' }),
      env: { NODE_ENV: 'production', PAYMENT_GATEWAY_MODE: 'mock' },
    });
    Object.assign(prisma.paiement, {
      findUnique: jest.fn().mockResolvedValue(null),
    });

    await expect(
      service.markAsPaid(clientUser, 'reservation-id'),
    ).rejects.toThrow('RESERVATIONS_PAYMENT_NOT_CAPTURED');
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });

  it('marks the pending payment as successful when the client confirms the simulated payment', async () => {
    const { service, reservationsRepository, prisma } = buildService({
      reservation: buildReservation({
        clientId: 'client-id',
        professionnelId: 'professional-id',
        statut: 'CONFIRMEE',
      }),
    });

    const result = await service.markAsPaid(clientUser, 'reservation-id');

    expect(result.statut).toBe('PAYEE_SEQUESTRE');
    expect(reservationsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ statut: 'PAYEE_SEQUESTRE' }),
    );
    expect(prisma.paiement.updateMany).toHaveBeenCalledWith({
      where: {
        reservationId: 'reservation-id',
        statut: 'EN_ATTENTE',
        escrowStatus: 'LOCKED',
      },
      data: expect.objectContaining({
        statut: 'SUCCES',
      }),
    });
  });

  it('rejects provider reservation confirmation because client booking is already confirmed', async () => {
    const { service, reservationsRepository } = buildService({
      reservation: buildReservation({
        clientId: 'professional-user-id',
        professionnelId: 'other-professional-id',
        statut: 'CONFIRMEE',
      }),
      professionalId: 'professional-id',
    });

    expect(() =>
      service.confirmReservation(professionalUser, 'reservation-id'),
    ).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          errorCode: 'RESERVATIONS_CONFIRMATION_NOT_REQUIRED',
        }),
      }),
    );
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });

  it('blocks a teleconsultation prescription until the doctor confirms its completion', async () => {
    const { service, reservationsRepository, prisma } = buildService({
      reservation: buildReservation({
        statut: 'EN_COURS',
        typeConsultation: 'TELECONSULTATION',
      }),
    });

    await expect(
      service.saveMedicalPrescription(doctorUser, 'reservation-id', {
        prescription: { treatments: ['Traitement test'] },
      }),
    ).rejects.toThrow('La téléconsultation doit être acceptée et terminée');
    expect(prisma.appel.findMany).not.toHaveBeenCalled();
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });

  it('rejects teleconsultation booking when the doctor disabled it for the selected motif', async () => {
    const { service } = buildService();

    await expect(
      service.createReservation(clientUser, {
        professionnelId: 'professional-id',
        serviceId: 'service-id',
        dateHeure: '2030-06-20T10:00:00.000Z',
        adresseClient: 'Teleconsultation en ligne',
        dureeMinutes: 30,
        typeConsultation: 'TELECONSULTATION',
      }),
    ).rejects.toThrow("Ce motif n'est pas disponible en téléconsultation");
  });

  describe('hours published by the professional', () => {
    const command = {
      professionnelId: 'professional-id',
      serviceId: 'service-id',
      dateHeure: '2030-06-20T03:00:00.000Z',
      adresseClient: 'Dakar Plateau',
      dureeMinutes: 60,
    };

    it('refuses a direct booking outside the published hours', async () => {
      const { service, reservationQueryService, reservationsRepository } =
        buildService();
      reservationQueryService.checkAvailability.mockResolvedValueOnce({
        available: false,
        withinAvailability: false,
        hasConflict: false,
      });

      await expect(
        service.createReservation(clientUser, command),
      ).rejects.toThrow('ne fait pas partie des disponibilités');
      expect(reservationsRepository.save).not.toHaveBeenCalled();
      expect(reservationQueryService.checkAvailability).toHaveBeenCalledWith({
        professionalId: 'professional-id',
        dateHeure: '2030-06-20T03:00:00.000Z',
        dureeMinutes: 60,
      });
    });

    it('books when the slot is inside the published hours', async () => {
      const { service, reservationsRepository } = buildService();

      await service.createReservation(clientUser, {
        ...command,
        dateHeure: '2030-06-20T10:00:00.000Z',
      });

      expect(reservationsRepository.save).toHaveBeenCalled();
    });
  });

  describe('address where the client is received', () => {
    const clientTravels = {
      id: 'service-id',
      profilProfessionnelId: 'professional-id',
      nom: 'Consultation générale',
      prix: 10000,
      estDisponible: true,
      typePrix: 'FIXE',
      modeDeplacement: 'CLIENT_SE_DEPLACE',
    };
    const professionalWith = (
      adresse: string | null,
      ville: string | null,
    ) => ({
      id: 'professional-id',
      ville,
      utilisateur: { id: 'professional-user-id', nom: 'Dr Sow', adresse },
    });
    const command = {
      professionnelId: 'professional-id',
      serviceId: 'service-id',
      dateHeure: '2030-06-20T10:00:00.000Z',
      adresseClient: 'Dakar Plateau',
      dureeMinutes: 30,
    };

    it.each([
      ['the signup placeholder', 'Adresse non renseignée', null],
      [
        'the signup placeholder in both fields',
        'Adresse non renseignée',
        'Adresse non renseignée',
      ],
      ['an empty address', '  ', ''],
      ['no address at all', null, null],
    ])(
      'refuses a visit to a professional with %s',
      async (_label, adresse, ville) => {
        const { service, professionalsRepository } = buildService();
        professionalsRepository.getServiceById.mockResolvedValueOnce(
          clientTravels,
        );
        professionalsRepository.findVerifiedById.mockResolvedValueOnce(
          professionalWith(adresse, ville),
        );

        await expect(
          service.createReservation(clientUser, command),
        ).rejects.toThrow('pas encore renseigné l’adresse');
      },
    );

    it('accepts a visit when the professional has an address or at least a city', async () => {
      for (const [adresse, ville] of [
        ['Avenue Pompidou, Dakar', null],
        ['Adresse non renseignée', 'Dakar'],
      ] as const) {
        const { service, professionalsRepository } = buildService();
        professionalsRepository.getServiceById.mockResolvedValueOnce(
          clientTravels,
        );
        professionalsRepository.findVerifiedById.mockResolvedValueOnce(
          professionalWith(adresse, ville),
        );

        await expect(
          service.createReservation(clientUser, command),
        ).resolves.toBeDefined();
      }
    });

    it('does not need an address when the professional travels or for a teleconsultation', async () => {
      const travelling = buildService();
      travelling.professionalsRepository.getServiceById.mockResolvedValueOnce({
        ...clientTravels,
        modeDeplacement: 'PRESTATAIRE_SE_DEPLACE',
      });
      travelling.professionalsRepository.findVerifiedById.mockResolvedValueOnce(
        professionalWith(null, null),
      );
      await expect(
        travelling.service.createReservation(clientUser, command),
      ).resolves.toBeDefined();

      const tele = buildService();
      tele.professionalsRepository.getServiceById.mockResolvedValueOnce({
        ...clientTravels,
        teleconsultationActive: true,
      });
      tele.professionalsRepository.findVerifiedById.mockResolvedValueOnce(
        professionalWith(null, null),
      );
      await expect(
        tele.service.createReservation(clientUser, {
          ...command,
          typeConsultation: 'TELECONSULTATION',
        }),
      ).resolves.toBeDefined();
    });
  });

  it('rejects a physical consultation for a teleconsultation-only motif', async () => {
    const { service, professionalsRepository } = buildService();
    professionalsRepository.getServiceById.mockResolvedValueOnce({
      id: 'service-id',
      profilProfessionnelId: 'professional-id',
      nom: 'Téléconsultation de suivi',
      prix: 15000,
      estDisponible: true,
      typePrix: 'FIXE',
      teleconsultationActive: true,
    });

    await expect(
      service.createReservation(clientUser, {
        professionnelId: 'professional-id',
        serviceId: 'service-id',
        dateHeure: '2030-06-20T10:00:00.000Z',
        adresseClient: 'Dakar Plateau',
        clientLatitude: 14.7167,
        clientLongitude: -17.4677,
        dureeMinutes: 30,
        typeConsultation: 'CONSULTATION',
      }),
    ).rejects.toThrow('Ce motif est réservé à la téléconsultation');
  });

  it('allows the prescription after the doctor confirmed the teleconsultation completion', async () => {
    const { service, reservationsRepository } = buildService({
      reservation: buildReservation({
        statut: 'EN_COURS',
        typeConsultation: 'TELECONSULTATION',
        notes: '---JOKKO_TELECONSULTATION_COMPLETED---',
      }),
    });

    await service.saveMedicalPrescription(doctorUser, 'reservation-id', {
      prescription: { treatments: ['Traitement test'] },
    });

    expect(reservationsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        traitementsPrescriptionMedicale: ['Traitement test'],
      }),
    );
  });

  it.each(['CONFIRMEE', 'ANNULEE', 'NO_SHOW'] as const)(
    'refuses a prescription on a %s consultation',
    async (statut) => {
      const { service, reservationsRepository } = buildService({
        reservation: buildReservation({ statut }),
      });

      await expect(
        service.saveMedicalPrescription(doctorUser, 'reservation-id', {
          prescription: { treatments: ['Traitement test'] },
        }),
      ).rejects.toThrow('consultation payée');
      expect(reservationsRepository.update).not.toHaveBeenCalled();
    },
  );

  it('prevents a provider from creating a medical prescription', async () => {
    const { service, reservationsRepository } = buildService({
      reservation: buildReservation({ statut: 'EN_COURS' }),
    });

    await expect(
      service.saveMedicalPrescription(professionalUser, 'reservation-id', {
        prescription: { treatments: ['Traitement test'] },
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        errorCode: 'RESERVATIONS_FORBIDDEN_ROLE',
      }),
    });
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });

  it('prevents a provider from completing a reservation with a prescription', async () => {
    const { service, reservationsRepository } = buildService({
      reservation: buildReservation({ statut: 'EN_COURS' }),
    });

    await expect(
      service.completeReservation(professionalUser, 'reservation-id', {
        prescription: { treatments: ['Traitement test'] },
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        errorCode: 'RESERVATIONS_FORBIDDEN_ROLE',
      }),
    });
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });

  it('requires an ended accepted video call before the doctor confirms completion', async () => {
    const { service, reservationsRepository } = buildService({
      reservation: buildReservation({
        statut: 'EN_COURS',
        typeConsultation: 'TELECONSULTATION',
      }),
    });

    await expect(
      service.confirmTeleconsultationCompleted(doctorUser, 'reservation-id'),
    ).rejects.toThrow("L'appel vidéo avec le patient doit avoir eu lieu");
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });

  it('persists the doctor confirmation after an ended accepted video call', async () => {
    const { service, reservationsRepository, prisma } = buildService({
      reservation: buildReservation({
        statut: 'EN_COURS',
        typeConsultation: 'TELECONSULTATION',
      }),
    });
    prisma.appel.findMany.mockResolvedValue([
      {
        accepteLe: new Date('2030-06-20T10:00:00.000Z'),
        termineLe: new Date('2030-06-20T10:12:00.000Z'),
      },
    ]);

    await service.confirmTeleconsultationCompleted(
      doctorUser,
      'reservation-id',
    );
    // The patient may have booked this doctor before: search by the two people.
    expect(prisma.appel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          conversation: {
            clientId: 'client-id',
            prestataireId: doctorUser.sub,
          },
        }),
      }),
    );

    expect(reservationsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        notes: expect.stringContaining(
          '---JOKKO_TELECONSULTATION_COMPLETED---',
        ),
      }),
    );
  });

  it('lets the client cancel an unpaid confirmed reservation from the payment page', async () => {
    const { service, reservationsRepository, realtimeEvents } = buildService({
      reservation: buildReservation({
        statut: 'CONFIRMEE',
        dateHeure: new Date(Date.now() + 2 * 60 * 60 * 1000),
      }),
    });

    const result = await service.cancelReservation(
      clientUser,
      'reservation-id',
      {
        reason: 'Annulation demandee depuis la page de paiement.',
      },
    );

    expect(result.statut).toBe('ANNULEE');
    expect(result.raisonAnnulation).toBe(
      'Annulation demandee depuis la page de paiement.',
    );
    expect(reservationsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ statut: 'ANNULEE' }),
    );
    expect(realtimeEvents.emitAsync).toHaveBeenCalledWith(
      'reservations.cancellation.refund.requested',
      expect.objectContaining({ reservationId: 'reservation-id' }),
    );
  });

  it.each([clientUser, professionalUser, doctorUser])(
    'allows %s to cancel a paid reservation within 24 hours after the refund succeeds',
    async (user) => {
      const {
        service,
        reservationsRepository,
        realtimeEvents,
        reservationClientNotificationService,
      } = buildService({
        reservation: buildReservation({
          statut: 'PAYEE_SEQUESTRE',
          dateHeure: new Date(Date.now() + 2 * 60 * 60 * 1000),
        }),
      });

      const result = await service.cancelReservation(user, 'reservation-id', {
        reason: 'Annulation avec remboursement',
      });

      expect(result.statut).toBe('ANNULEE');
      expect(realtimeEvents.emitAsync).toHaveBeenCalledWith(
        'reservations.cancellation.refund.requested',
        expect.objectContaining({ reservationId: 'reservation-id' }),
      );
      expect(reservationsRepository.update).toHaveBeenCalledTimes(1);
      expect(
        reservationClientNotificationService.notifyReservationCancelled,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          clientId: 'client-id',
          cancelledByProfessional:
            user.role === 'PRESTATAIRE' || user.role === 'MEDECIN',
        }),
      );
      expect(
        reservationClientNotificationService.notifyReservationRefunded,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          clientId: 'client-id',
          amount: 5000,
          method: 'WAVE',
        }),
      );
    },
  );

  it('does not cancel when the external refund fails', async () => {
    const { service, reservationsRepository, realtimeEvents } = buildService({
      reservation: buildReservation({ statut: 'PAYEE_SEQUESTRE' }),
    });
    realtimeEvents.emitAsync.mockRejectedValueOnce(
      new Error('REFUND_REJECTED'),
    );

    await expect(
      service.cancelReservation(clientUser, 'reservation-id', {
        reason: 'Annulation avec remboursement',
      }),
    ).rejects.toThrow('REFUND_REJECTED');
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });

  it('does not request a refund after the prestation has started', async () => {
    const { service, reservationsRepository, realtimeEvents } = buildService({
      reservation: buildReservation({
        statut: 'EN_COURS',
        prestationDemarreeLe: new Date(),
      }),
    });

    await expect(
      service.cancelReservation(clientUser, 'reservation-id', {
        reason: 'Demande de remboursement',
      }),
    ).rejects.toThrow();
    expect(realtimeEvents.emitAsync).not.toHaveBeenCalledWith(
      'reservations.cancellation.refund.requested',
      expect.anything(),
    );
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });

  it('refunds an EN_COURS reservation when the prestation has not started', async () => {
    const { service, reservationsRepository, realtimeEvents } = buildService({
      reservation: buildReservation({
        statut: 'EN_COURS',
        prestationDemarreeLe: null,
      }),
    });

    const result = await service.cancelReservation(
      clientUser,
      'reservation-id',
      {
        reason: 'Annulation avant début',
      },
    );

    expect(result.statut).toBe('ANNULEE');
    expect(realtimeEvents.emitAsync).toHaveBeenCalledWith(
      'reservations.cancellation.refund.requested',
      expect.objectContaining({ paymentRequired: true }),
    );
    expect(reservationsRepository.update).toHaveBeenCalledTimes(1);
  });

  it('rejects no-show transition when the professional does not own the reservation', async () => {
    const { service, reservationsRepository } = buildService({
      reservation: buildReservation({
        clientId: 'professional-user-id',
        professionnelId: 'other-professional-id',
        statut: 'PAYEE_SEQUESTRE',
      }),
      professionalId: 'professional-id',
    });

    await expect(
      service.markNoShow(professionalUser, 'reservation-id'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        errorCode: 'RESERVATIONS_UNAUTHORIZED',
      }),
    });
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });

  it('lets the owning professional complete a started reservation', async () => {
    const {
      service,
      reservationsRepository,
      reservationClientNotificationService,
      eventBus,
    } = buildService({
      reservation: buildReservation({
        clientId: 'client-id',
        professionnelId: 'professional-id',
        statut: 'EN_COURS',
      }),
      professionalId: 'professional-id',
    });

    const result = await service.completeReservation(
      professionalUser,
      'reservation-id',
    );

    expect(result.statut).toBe('TERMINEE');
    expect(reservationsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ statut: 'TERMINEE' }),
    );
    expect(
      reservationClientNotificationService.notifyReservationCompleted.mock
        .invocationCallOrder[0],
    ).toBeLessThan(eventBus.publier.mock.invocationCallOrder[0]);
  });

  describe('parcel hand-overs', () => {
    const parcel = (statut: 'PAYEE_SEQUESTRE' | 'EN_COURS') =>
      buildService({
        reservation: buildReservation({
          statut,
          notes:
            'Depart colis: Plateau. Arrivee destinataire: Yoff. Note livraison: fragile.',
        }),
        professionalId: 'professional-id',
      });

    it('never releases the delivery without the drop-off code', async () => {
      const { service, reservationsRepository } = parcel('EN_COURS');

      for (const [parcelCodeInput, code] of [
        [undefined, 'RESERVATIONS_PARCEL_CODE_REQUIRED'],
        ['000000', 'RESERVATIONS_PARCEL_CODE_INVALID'],
        // The pickup code is not the drop-off one.
        [
          parcelCode('parcel-secret', 'reservation-id', 'RETRAIT'),
          'RESERVATIONS_PARCEL_CODE_INVALID',
        ],
      ]) {
        await expect(
          service.completeReservation(professionalUser, 'reservation-id', {
            parcelCode: parcelCodeInput,
          }),
        ).rejects.toMatchObject({ response: { errorCode: code } });
      }
      expect(reservationsRepository.update).not.toHaveBeenCalled();
    });

    it('completes with the code shown by the recipient', async () => {
      const { service } = parcel('EN_COURS');

      const result = await service.completeReservation(
        professionalUser,
        'reservation-id',
        {
          parcelCode: parcelCode('parcel-secret', 'reservation-id', 'DEPOT'),
        },
      );

      expect(result.statut).toBe('TERMINEE');
    });

    it('never gives the codes to the courier', async () => {
      const { service, prisma } = parcel('PAYEE_SEQUESTRE');
      Object.assign(prisma, {
        commandePharmacie: { findFirst: jest.fn().mockResolvedValue(null) },
        commandeMateriel: { findFirst: jest.fn().mockResolvedValue(null) },
      });

      await expect(
        service.getParcelCodes(professionalUser, 'reservation-id'),
      ).rejects.toMatchObject({
        response: { errorCode: 'RESERVATIONS_FORBIDDEN_ROLE' },
      });
      await expect(
        service.getParcelCodes(clientUser, 'reservation-id'),
      ).resolves.toEqual({
        pickupCode: parcelCode('parcel-secret', 'reservation-id', 'RETRAIT'),
        dropoffCode: parcelCode('parcel-secret', 'reservation-id', 'DEPOT'),
        returnCode: null,
      });
    });

    it('closes the run when the parcel goes back to an absent recipient’s sender', async () => {
      const { service, reservationsRepository } = parcel('EN_COURS');

      const result = await service.completeReservation(
        professionalUser,
        'reservation-id',
        { parcelCode: parcelCode('parcel-secret', 'reservation-id', 'RETOUR') },
      );

      expect(result.statut).toBe('TERMINEE');
      expect(reservationsRepository.update).toHaveBeenCalledWith(
        expect.objectContaining({
          notes: expect.stringMatching(/^Colis retourne/),
        }),
      );
    });
  });

  it('bills a parcel by distance, not at the per-kilometre rate', async () => {
    const { service, professionalsRepository, reservationsRepository } =
      buildService();
    professionalsRepository.getServiceById.mockResolvedValue({
      id: 'service-id',
      profilProfessionnelId: 'professional-id',
      nom: 'Livraison de colis',
      prix: 1500,
      estDisponible: true,
      modeDeplacement: 'TRANSPORT_COLIS',
    });
    const command = {
      professionnelId: 'professional-id',
      serviceId: 'service-id',
      dateHeure: new Date(Date.now() + 3_600_000).toISOString(),
      adresseClient: 'Dakar Plateau',
      dureeMinutes: 30,
    };

    await expect(
      service.createReservation(clientUser, command),
    ).rejects.toMatchObject({
      response: { errorCode: 'RESERVATIONS_PARCEL_ADDRESSES_REQUIRED' },
    });

    await service.createReservation(clientUser, {
      ...command,
      notes:
        'Depart colis: Dakar Plateau. Arrivee destinataire: Yoff. Distance estimee: 4 km.',
    });
    expect(reservationsRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ prixConvenu: 6000 }),
    );
  });

  it('does not count a call dropped as soon as answered as a consultation', async () => {
    const { service, prisma, reservationsRepository } = buildService({
      reservation: buildReservation({
        statut: 'EN_COURS',
        typeConsultation: 'TELECONSULTATION',
      }),
      professionalId: 'professional-id',
    });
    const answeredAt = new Date('2030-06-20T10:00:00.000Z');
    prisma.appel.findMany.mockResolvedValue([
      {
        accepteLe: answeredAt,
        termineLe: new Date(answeredAt.getTime() + 2_000),
      },
    ]);

    await expect(
      service.confirmTeleconsultationCompleted(doctorUser, 'reservation-id'),
    ).rejects.toThrow('au moins 30 secondes');
    expect(reservationsRepository.update).not.toHaveBeenCalled();
  });
});
