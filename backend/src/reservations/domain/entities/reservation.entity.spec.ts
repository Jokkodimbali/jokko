import { ReservationEntity } from './reservation.entity';

describe('ReservationEntity', () => {
  function buildFutureDate(hoursAhead: number = 24): Date {
    return new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
  }

  function buildEntity() {
    return ReservationEntity.create({
      id: 'reservation-id',
      clientId: 'client-id',
      professionnelId: 'professional-id',
      serviceId: 'service-id',
      dateHeure: buildFutureDate(),
      adresseClient: 'Dakar Plateau',
      dureeMinutes: 60,
      notes: 'Intervention standard',
      prixConvenu: 25000,
    });
  }

  it('requires a non-empty client address', () => {
    expect(() =>
      ReservationEntity.create({
        id: 'reservation-id',
        clientId: 'client-id',
        professionnelId: 'professional-id',
        serviceId: 'service-id',
        dateHeure: buildFutureDate(),
        adresseClient: '   ',
        dureeMinutes: 60,
      }),
    ).toThrow(/adresse du client/i);
  });

  it('refuses a no-show before the appointment time', () => {
    const reservation = buildEntity();
    reservation.markAsPaid();

    expect(() => reservation.markAsNoShow()).toThrow(/après l’heure/i);
  });

  it('does not allow cancelling a no-show reservation', () => {
    const reservation = ReservationEntity.reconstitute({
      ...buildEntity().toView(),
      dateHeure: new Date(Date.now() - 60 * 60 * 1000),
    });
    reservation.markAsPaid();
    reservation.markAsNoShow();

    expect(() => reservation.cancel('Trop tard')).toThrow(
      /statut actuel|déjà terminée ou annulée/i,
    );
  });

  it('allows cancelling a confirmed reservation before payment even less than 24 hours before', () => {
    const reservation = ReservationEntity.reconstitute({
      ...buildEntity().toView(),
      dateHeure: buildFutureDate(2),
      statut: 'CONFIRMEE',
    });

    reservation.cancel('Annulation depuis la page de paiement.');

    expect(reservation.toView()).toMatchObject({
      statut: 'ANNULEE',
      raisonAnnulation: 'Annulation depuis la page de paiement.',
    });
  });

  it('allows cancelling a paid reservation less than 24 hours before', () => {
    const reservation = ReservationEntity.reconstitute({
      ...buildEntity().toView(),
      dateHeure: buildFutureDate(2),
      statut: 'PAYEE_SEQUESTRE',
    });

    reservation.cancel('Annulation tardive');

    expect(reservation.toView()).toMatchObject({
      statut: 'ANNULEE',
      raisonAnnulation: 'Annulation tardive',
    });
  });

  it('refuses a refund cancellation once the prestation has started', () => {
    const reservation = ReservationEntity.reconstitute({
      ...buildEntity().toView(),
      statut: 'EN_COURS',
      prestationDemarreeLe: new Date(),
    });

    expect(() => reservation.cancel('Remboursement')).toThrow();
    expect(reservation.toView().statut).toBe('EN_COURS');
    reservation.openDispute('Prestation contestée après le démarrage.');
    expect(reservation.toView().statut).toBe('LITIGE');
  });

  it('allows refund cancellation during travel before the prestation starts', () => {
    const reservation = ReservationEntity.reconstitute({
      ...buildEntity().toView(),
      statut: 'EN_COURS',
      prestationDemarreeLe: null,
    });

    reservation.cancel('Annulation avant intervention');
    expect(reservation.toView().statut).toBe('ANNULEE');
  });

  it('records the actual start even when the reservation was already marked in progress', () => {
    const reservation = ReservationEntity.reconstitute({
      ...buildEntity().toView(),
      statut: 'EN_COURS',
      prestationDemarreeLe: null,
      dateHeure: new Date(Date.now() + 5 * 60 * 1000),
    });

    reservation.startReservation();
    expect(reservation.toView().prestationDemarreeLe).toBeInstanceOf(Date);
    expect(() => reservation.cancel('Remboursement')).toThrow();
  });

  describe('start window', () => {
    const paidAt = (minutesFromNow: number) =>
      ReservationEntity.reconstitute({
        ...buildEntity().toView(),
        statut: 'PAYEE_SEQUESTRE',
        prestationDemarreeLe: null,
        dateHeure: new Date(Date.now() + minutesFromNow * 60 * 1000),
      });

    it('refuses to start a paid reservation days before its time slot', () => {
      const reservation = paidAt(3 * 24 * 60);

      expect(() => reservation.startReservation()).toThrow(
        expect.objectContaining({ code: 'RESERVATION_TOO_EARLY_TO_START' }),
      );
      expect(reservation.toView().statut).toBe('PAYEE_SEQUESTRE');
      expect(reservation.toView().prestationDemarreeLe).toBeNull();
    });

    it('refuses to start more than 15 minutes before the time slot', () => {
      expect(() => paidAt(16).startReservation()).toThrow(
        expect.objectContaining({ code: 'RESERVATION_TOO_EARLY_TO_START' }),
      );
    });

    it('allows the start from 15 minutes before and after the time slot', () => {
      expect(() => paidAt(14).startReservation()).not.toThrow();
      expect(() => paidAt(-90).startReservation()).not.toThrow();
    });
  });

  it('allows the owning professional to reschedule a future reservation within 24 hours', () => {
    const reservation = ReservationEntity.reconstitute({
      ...buildEntity().toView(),
      dateHeure: buildFutureDate(2),
      statut: 'PAYEE_SEQUESTRE',
    });
    const target = buildFutureDate(4);

    reservation.reschedule(target, true);

    expect(reservation.toView().dateHeure).toEqual(target);
  });

  it('keeps the 24-hour rule for other callers and never moves an elapsed reservation', () => {
    const nearReservation = ReservationEntity.reconstitute({
      ...buildEntity().toView(),
      dateHeure: buildFutureDate(2),
      statut: 'CONFIRMEE',
    });
    expect(() => nearReservation.reschedule(buildFutureDate(4))).toThrow(
      /24h/i,
    );

    const pastReservation = ReservationEntity.reconstitute({
      ...buildEntity().toView(),
      dateHeure: buildFutureDate(-1),
      statut: 'CONFIRMEE',
    });
    expect(() => pastReservation.reschedule(buildFutureDate(4), true)).toThrow(
      /24h/i,
    );
  });

  it('requires payment before completing a confirmed reservation', () => {
    const reservation = buildEntity();

    expect(() => reservation.markAsCompleted()).toThrow(/doit être payée/i);
  });

  it('requires a started intervention before completion', () => {
    const reservation = buildEntity();
    reservation.markAsPaid();

    expect(() => reservation.markAsCompleted()).toThrow(
      /confirmée ou en cours/i,
    );
  });

  it('creates client reservations as confirmed without provider confirmation', () => {
    const reservation = buildEntity();

    expect(reservation.toView().statut).toBe('CONFIRMEE');
  });

  it('allows marking a confirmed reservation as paid after client payment', () => {
    const reservation = buildEntity();

    reservation.markAsPaid();

    expect(reservation.toView().statut).toBe('PAYEE_SEQUESTRE');
  });

  it('allows opening a dispute for a paid reservation after the scheduled end', () => {
    const reservation = ReservationEntity.reconstitute({
      ...buildEntity().toView(),
      dateHeure: new Date(Date.now() - 2 * 60 * 60 * 1000),
      dureeMinutes: 60,
      statut: 'PAYEE_SEQUESTRE',
    });

    reservation.openDispute('Le prestataire ne sest pas presente.');

    expect(reservation.toView().statut).toBe('LITIGE');
  });

  it('rejects opening a dispute for a paid reservation before the scheduled end', () => {
    const reservation = ReservationEntity.reconstitute({
      ...buildEntity().toView(),
      dateHeure: new Date(Date.now() - 15 * 60 * 1000),
      dureeMinutes: 60,
      statut: 'PAYEE_SEQUESTRE',
    });

    expect(() => reservation.openDispute('Trop tot.')).toThrow(/litige/i);
  });

  it('rejects invalid reconstituted dates', () => {
    expect(() =>
      ReservationEntity.reconstitute({
        id: 'reservation-id',
        clientId: 'client-id',
        professionnelId: 'professional-id',
        serviceId: 'service-id',
        dateHeure: new Date('invalid'),
        adresseClient: 'Dakar Plateau',
        dureeMinutes: 60,
        statut: 'CONFIRMEE',
        notes: null,
        prixConvenu: 25000,
        raisonAnnulation: null,
        creeLe: new Date(),
        misAJourLe: new Date(),
        statutAjustementPrix: 'AUCUN',
        prixAjustementPropose: null,
        raisonAjustementPrix: null,
        demandeAjustementPrixLe: null,
        clientRating: null,
        clientReview: null,
        clientReviewedAt: null,
        actesPrescriptionMedicale: [],
        vaccinsPrescriptionMedicale: [],
        traitementsPrescriptionMedicale: [],
        clientLatitude: null,
        clientLongitude: null,
      }),
    ).toThrow(/invalides/i);
  });

  it('returns defensive copies for reservation dates', () => {
    const reservation = buildEntity();
    const view = reservation.toView();

    view.dateHeure.setFullYear(2035);

    expect(reservation.dateHeure.getFullYear()).not.toBe(2035);
  });
});
