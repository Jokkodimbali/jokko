import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/core/http/api-exception.filter';
import { buildValidationException } from '../src/core/http/validation-exception.factory';
import { DeliveryPricingService } from '../src/maps/application/delivery-pricing.service';
import { PrismaService } from '../src/prisma/prisma.service';

type Actor = { id: string; token: string; phone: string };

// Pharmacy and hardware-store orders, from the request to the delivery: money
// movements, courier assignment and cancellations.
describe('Pharmacy and material orders (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = Date.now().toString().slice(-6);
  let sequence = 0;

  let client: Actor;
  let doctor: Actor;
  let pharmacy: Actor;
  let store: Actor;
  let courier: Actor;
  let pharmacyProfileId: string;
  let storeProfileId: string;
  let courierProfileId: string;
  let doctorProfileId: string;
  let medicalServiceId: string;
  let categoryId: string;

  const http = () => request(app.getHttpServer());
  const as = (actor: Actor) => ({ Authorization: `Bearer ${actor.token}` });

  async function register(name: string, role?: string): Promise<Actor> {
    sequence += 1;
    const phone = `+22170${run}${sequence}`;
    const password = 'Password!123';
    const registered = await http()
      .post('/api/v1/auth/register')
      .send({ phoneNumber: phone, name, password })
      .expect(201);
    const id = registered.body.data.user.id as string;
    if (role) {
      await prisma.utilisateur.update({
        where: { id },
        data: { role: role as never, adresse: `${name}, Dakar` },
      });
    }
    const login = await http()
      .post('/api/v1/auth/login')
      .send({ phoneNumber: phone, password })
      .expect(200);
    return { id, phone, token: login.body.data.accessToken as string };
  }

  async function createProfile(
    actor: Actor,
    data: { estPharmacie?: boolean; estQuincaillerie?: boolean },
  ): Promise<string> {
    const profile = await prisma.profilProfessionnel.create({
      data: {
        utilisateurId: actor.id,
        biographie: 'Profil de test commandes',
        nomEntreprise: `Test ${run}`,
        statutKyc: 'VERIFIE',
        ville: 'Dakar',
        ...data,
      },
    });
    await prisma.$executeRawUnsafe(
      `UPDATE professional_profiles SET localisation = ST_SetSRID(ST_MakePoint(-17.44, 14.69), 4326)::geography WHERE id = '${profile.id}'`,
    );
    return profile.id;
  }

  const createService = async (profileId: string, travelMode?: string) =>
    (
      await prisma.service.create({
        data: {
          profilProfessionnelId: profileId,
          categorieId: categoryId,
          nom: travelMode ? `Livraison ${run}` : `Consultation ${run}`,
          description: 'Service de test.',
          prix: 500,
          typePrix: 'FIXE',
          estDisponible: true,
          ...(travelMode ? { modeDeplacement: travelMode as never } : {}),
        },
      })
    ).id;

  const balance = async (profileId: string) =>
    Number(
      (
        await prisma.profilProfessionnel.findUniqueOrThrow({
          where: { id: profileId },
        })
      ).soldePortefeuille,
    );

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Geocoding and routing are external services.
      .overrideProvider(DeliveryPricingService)
      .useValue({ quote: async () => ({ amount: 2000, distanceKm: 4 }) })
      .compile();
    app = moduleFixture.createNestApplication();
    prisma = app.get(PrismaService);
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        forbidUnknownValues: true,
        exceptionFactory: buildValidationException,
      }),
    );
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix('api/v1');
    await app.init();

    client = await register(`Patient ${run}`, 'CLIENT');
    doctor = await register(`Docteur ${run}`, 'MEDECIN');
    pharmacy = await register(`Pharmacie ${run}`, 'PRESTATAIRE');
    store = await register(`Quincaillerie ${run}`, 'PRESTATAIRE');
    courier = await register(`Livreur ${run}`, 'PRESTATAIRE');
    categoryId = (
      await prisma.categorie.create({
        data: { nom: `Sante ${run}`, estActive: true },
      })
    ).id;
    doctorProfileId = await createProfile(doctor, {});
    pharmacyProfileId = await createProfile(pharmacy, { estPharmacie: true });
    storeProfileId = await createProfile(store, { estQuincaillerie: true });
    courierProfileId = await createProfile(courier, {});
    medicalServiceId = await createService(doctorProfileId);
    await createService(courierProfileId, 'TRANSPORT_COLIS');
  });

  // Each scenario starts with a free courier.
  afterEach(async () => {
    await prisma.reservation.updateMany({
      where: {
        professionnelId: courierProfileId,
        statut: 'PAYEE_SEQUESTRE',
      },
      data: { statut: 'TERMINEE' },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  async function consultation(statut: 'TERMINEE' | 'CONFIRMEE', days: number) {
    return (
      await prisma.reservation.create({
        data: {
          id: randomUUID(),
          clientId: client.id,
          professionnelId: doctorProfileId,
          serviceId: medicalServiceId,
          dateHeure: new Date(Date.now() + days * 24 * 3600 * 1000),
          adresseClient: 'Ouakam, Dakar',
          dureeMinutes: 30,
          statut,
          traitementsPrescriptionMedicale: ['Paracetamol'],
        },
      })
    ).id;
  }

  /** A paid pharmacy order with home delivery, waiting for a courier. */
  async function paidPharmacyOrder(day: number): Promise<string> {
    const reservationId = await consultation('TERMINEE', -day);
    const created = await http()
      .post('/api/v1/pharmacy-orders')
      .set(as(client))
      .send({
        medicalReservationId: reservationId,
        pharmacyId: pharmacyProfileId,
      })
      .expect(201);
    const orderId = created.body.data.id as string;
    await http()
      .patch(`/api/v1/pharmacy-orders/${orderId}/validation`)
      .set(as(pharmacy))
      .send({
        status: 'EN_ATTENTE_PAIEMENT',
        medicineItems: [
          { position: 0, name: 'Paracetamol', isAvailable: true, price: 3000 },
        ],
      })
      .expect(200);
    await http()
      .patch(`/api/v1/pharmacy-orders/${orderId}/delivery-option`)
      .set(as(client))
      .send({ deliveryRequested: true, deliveryAddress: 'Ouakam, Dakar' })
      .expect(200);
    await http()
      .post(`/api/v1/pharmacy-orders/${orderId}/payment`)
      .set(as(client))
      .set('Idempotency-Key', `pharmacy-${orderId}`)
      .send({ method: 'WAVE' })
      .expect(201);
    await http()
      .post(`/api/v1/pharmacy-orders/${orderId}/payment/mock-confirm`)
      .set(as(client))
      .expect(201);
    return orderId;
  }

  async function acceptDelivery(path: string): Promise<string> {
    const accepted = await http()
      .post(`/api/v1/${path}/delivery/accept`)
      .set(as(courier))
      .expect(201);
    return accepted.body.data.deliveryReservation.id as string;
  }

  const cancel = (reservationId: string, actor: Actor) =>
    http()
      .patch(`/api/v1/reservations/${reservationId}/cancel`)
      .set(as(actor))
      .send({ reason: 'Empechement de derniere minute.' });

  const pharmacyOrder = (id: string) =>
    prisma.commandePharmacie.findUniqueOrThrow({ where: { id } });

  it('credits the pharmacy in full (no commission) when the order is paid', async () => {
    const before = await balance(pharmacyProfileId);
    const orderId = await paidPharmacyOrder(1);

    expect(await balance(pharmacyProfileId)).toBe(before + 3000);
    expect((await pharmacyOrder(orderId)).statut).toBe(
      'EN_ATTENTE_TRANSPORTEUR',
    );
  });

  it('puts the order back up for delivery when the courier cancels', async () => {
    const orderId = await paidPharmacyOrder(2);
    const first = await acceptDelivery(`pharmacy-orders/${orderId}`);

    await cancel(first, courier).expect(200);

    const order = await pharmacyOrder(orderId);
    expect(order.statut).toBe('EN_ATTENTE_TRANSPORTEUR');
    expect(order.reservationLivraisonId).toBeNull();
    expect(order.livraisonDemandee).toBe(true);
    // The patient paid for a delivery and still gets one: nothing is refunded.
    expect(
      await prisma.remboursementPaiement.count({
        where: { reservationId: first },
      }),
    ).toBe(0);
    const second = await acceptDelivery(`pharmacy-orders/${orderId}`);
    expect(second).not.toBe(first);
  });

  it('hands over a pharmacy delivery only with the codes of each side', async () => {
    const orderId = await paidPharmacyOrder(3);
    const delivery = await acceptDelivery(`pharmacy-orders/${orderId}`);
    const url = `/api/v1/reservations/${delivery}`;
    const codes = async (actor: Actor) =>
      (await http().get(`${url}/parcel-codes`).set(as(actor)).expect(200)).body
        .data as { pickupCode: string | null; dropoffCode: string | null };

    await http().get(`${url}/parcel-codes`).set(as(courier)).expect(403);
    const shop = await codes(pharmacy);
    expect(shop.pickupCode).toMatch(/^\d{6}$/);
    expect(shop.dropoffCode).toBeNull();
    const patient = await codes(client);
    expect(patient.pickupCode).toBe(shop.pickupCode);

    await http()
      .patch(`${url}/on-the-way`)
      .set(as(courier))
      .send({ latitude: 14.69, longitude: -17.44 })
      .expect(200);
    await http()
      .patch(`${url}/live-tracking/arrival`)
      .set(as(courier))
      .send({})
      .expect(200);
    await http().patch(`${url}/start`).set(as(courier)).send({}).expect(400);
    await http()
      .patch(`${url}/start`)
      .set(as(courier))
      .send({ parcelCode: shop.pickupCode })
      .expect(200);
    await http().patch(`${url}/complete`).set(as(courier)).send({}).expect(400);
    await http()
      .patch(`${url}/complete`)
      .set(as(courier))
      .send({ parcelCode: patient.dropoffCode })
      .expect(200);

    expect((await pharmacyOrder(orderId)).statut).toBe('LIVREE');
  });

  it('explains why a busy courier cannot take a second run', async () => {
    const first = await paidPharmacyOrder(4);
    const second = await paidPharmacyOrder(5);
    await acceptDelivery(`pharmacy-orders/${first}`);

    const refused = await http()
      .post(`/api/v1/pharmacy-orders/${second}/delivery/accept`)
      .set(as(courier))
      .expect(409);

    expect(refused.body.errorCode).toBe('RESERVATIONS_TIME_SLOT_UNAVAILABLE');
    expect((await pharmacyOrder(second)).statut).toBe(
      'EN_ATTENTE_TRANSPORTEUR',
    );
  });

  it('refunds the delivery fee when the patient cancels the delivery', async () => {
    const orderId = await paidPharmacyOrder(3);
    const reservationId = await acceptDelivery(`pharmacy-orders/${orderId}`);

    await cancel(reservationId, client).expect(200);

    const refund = await prisma.remboursementPaiement.findUniqueOrThrow({
      where: { reservationId },
    });
    expect(refund.statut).toBe('TERMINE');
    expect(Number(refund.montant)).toBe(2000);
    const order = await pharmacyOrder(orderId);
    expect(order.statut).toBe('PAYEE_PHARMACIE');
    expect(order.livraisonDemandee).toBe(false);
    expect(order.reservationLivraisonId).toBeNull();
  });

  it('runs a material order: validation, payment, delivery and cancellation', async () => {
    const reservationId = await consultation('CONFIRMEE', 5);
    await prisma.devisMaterielNegotiation.create({
      data: {
        reservationId,
        creeParId: doctor.id,
        creePar: 'PRESTATAIRE',
        designation: 'Tube PVC',
        prixUnitaire: 1000,
        quantite: 2,
        statut: 'VALIDE',
      },
    });
    const created = await http()
      .post('/api/v1/material-orders')
      .set(as(client))
      .send({ reservationId, hardwareStoreId: storeProfileId })
      .expect(201);
    const orderId = created.body.data.id as string;
    await http()
      .patch(`/api/v1/material-orders/${orderId}/validation`)
      .set(as(store))
      .send({
        status: 'EN_ATTENTE_PAIEMENT',
        items: [
          { position: 0, name: 'Tube PVC', isAvailable: true, unitPrice: 1500 },
        ],
      })
      .expect(200);
    await http()
      .patch(`/api/v1/material-orders/${orderId}/delivery-option`)
      .set(as(client))
      .send({ deliveryRequested: true, deliveryAddress: 'Ouakam, Dakar' })
      .expect(200);
    await http()
      .post(`/api/v1/material-orders/${orderId}/payment`)
      .set(as(client))
      .set('Idempotency-Key', `material-${orderId}`)
      .send({ method: 'WAVE' })
      .expect(201);
    const before = await balance(storeProfileId);
    await http()
      .post(`/api/v1/material-orders/${orderId}/payment/mock-confirm`)
      .set(as(client))
      .expect(201);
    expect(await balance(storeProfileId)).toBe(before + 3000);

    const first = await acceptDelivery(`material-orders/${orderId}`);
    await cancel(first, courier).expect(200);
    const reopened = await prisma.commandeMateriel.findUniqueOrThrow({
      where: { id: orderId },
    });
    expect(reopened.statut).toBe('EN_ATTENTE_TRANSPORTEUR');

    const second = await acceptDelivery(`material-orders/${orderId}`);
    await cancel(second, client).expect(200);
    const order = await prisma.commandeMateriel.findUniqueOrThrow({
      where: { id: orderId },
    });
    expect(order.statut).toBe('PAYEE_QUINCAILLERIE');
    expect(order.livraisonDemandee).toBe(false);
  });
});
