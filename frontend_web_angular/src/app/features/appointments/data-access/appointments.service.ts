import { reservationServiceNameFromNotes } from '../domain/reservation-service-name';
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Observable, catchError, forkJoin, map, of, shareReplay, switchMap, tap } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { publicAssetUrl } from '../../../shared/utils/public-asset-url';
import { ApiResponse } from '../../../core/http/api-response.models';
import { unwrapApiResponse } from '../../../core/http/api-response.utils';
import { SKIP_HTTP_CACHE } from '../../../core/http/http-cache.interceptor';
import { ServicesService } from '../../services/data-access/services.service';
import {
  MapCoordinate,
  GeocodedAddress,
  MapRouteResult,
} from '../../../shared/maps/map.models';
import { MapsApiService } from '../../../shared/maps/maps-api.service';
import {
  AppointmentView,
  AppointmentTrackingView,
  BackendReservation,
  MedicalPrescriptionPayload,
  PaymentInitiationView,
  PaymentMethod,
  ReservationDisputeView,
} from '../domain/appointments.models';

@Injectable({
  providedIn: 'root',
})
export class AppointmentsService {
  private readonly geocodeCache = new Map<string, Observable<GeocodedAddress | null>>();
  private readonly http = inject(HttpClient);
  private readonly servicesService = inject(ServicesService);
  private readonly mapsApi = inject(MapsApiService);
  private readonly apiUrl = environment.apiUrl;

  listMyAppointments(scope: 'CLIENT' | 'PRESTATAIRE' = 'CLIENT'): Observable<AppointmentView[]> {
    return this.http
      .get<ApiResponse<BackendReservation[]>>(`${this.apiUrl}/reservations/my`, {
        params: { scope },
      })
      .pipe(
        map(unwrapApiResponse),
        switchMap((reservations) => {
          if (reservations.length === 0) return of([]);

          return forkJoin(
            reservations.map((reservation) => {
              const enriched = this.mapFromEnrichedReservation(reservation);
              if (enriched) return of(enriched);

              return this.servicesService
                .getProviderProfileDetail(reservation.professionnelId)
                .pipe(
                  map((detail) => {
                    const service =
                      detail.services.find((item) => item.id === reservation.serviceId) ??
                      detail.services[0];

                    return this.mapAppointment(reservation, {
                      doctorName:
                        detail.profile.nomEntreprise ||
                        detail.profile.utilisateur.nom ||
                        'Prestataire non renseigne',
                      specialty: detail.profile.subCategoryNames?.find((name) => name.trim()),
                      avatarUrl: detail.profile.utilisateur.urlAvatar || '',
                      professionalPhone: detail.profile.utilisateur.numeroTelephone || null,
                      professionalAddressLabel: this.firstNonEmpty(
                        detail.profile.utilisateur.adresse,
                        detail.profile.ville,
                      ),
                      professionalLatitude: detail.profile.latitude ?? null,
                      professionalLongitude: detail.profile.longitude ?? null,
                      professionalRating: detail.profile.noteGlobale ?? null,
                      professionalReviews: detail.profile.nombreAvis ?? 0,
                      serviceName: service?.nom || 'Service non renseigne',
                      serviceDescription: service?.description || null,
                      serviceCategoryName: null,
                      professionalSubCategoryName: this.firstNonEmpty(
                        (service as { subCategoryName?: string | null } | undefined)
                          ?.subCategoryName,
                      ),
                      servicePrice: service?.prix ?? null,
                      travelMode: service?.modeDeplacement ?? null,
                      vehicleType: detail.profile.typeVehicule ?? null,
                    });
                  }),
                  catchError(() => of(this.mapAppointment(reservation))),
                );
            }),
          );
        }),
        catchError(() => of([])),
      );
  }

  getAppointmentById(reservationId: string): Observable<AppointmentView> {
    return this.http
      .get<ApiResponse<BackendReservation>>(`${this.apiUrl}/reservations/${reservationId}`, {
        context: new HttpContext().set(SKIP_HTTP_CACHE, true),
      })
      .pipe(
        map(unwrapApiResponse),
        switchMap((reservation) => {
          return this.servicesService.getProviderProfileDetail(reservation.professionnelId).pipe(
            map((detail) => {
              const service =
                detail.services.find((item) => item.id === reservation.serviceId) ??
                detail.services[0];

              return this.mapAppointment(reservation, {
                doctorName:
                  detail.profile.utilisateur.nom ||
                  detail.profile.nomEntreprise ||
                  reservation.professionnel?.utilisateur.nom ||
                  reservation.professionnel?.nomEntreprise ||
                  '',
                specialty: detail.profile.subCategoryNames?.find((name) => name.trim()),
                avatarUrl: detail.profile.utilisateur.urlAvatar || '',
                professionalPhone: detail.profile.utilisateur.numeroTelephone || null,
                professionalAddressLabel: this.firstNonEmpty(
                  detail.profile.utilisateur.adresse,
                  detail.profile.ville,
                ),
                professionalLatitude: detail.profile.latitude ?? null,
                professionalLongitude: detail.profile.longitude ?? null,
                professionalRating: detail.profile.noteGlobale ?? null,
                professionalReviews: detail.profile.nombreAvis ?? 0,
                serviceName: service?.nom || 'Service non renseigne',
                serviceDescription: service?.description || null,
                serviceCategoryName: null,
                professionalSubCategoryName: this.firstNonEmpty(
                  (service as { subCategoryName?: string | null } | undefined)?.subCategoryName,
                ),
                servicePrice: service?.prix ?? null,
                travelMode: service?.modeDeplacement ?? null,
                vehicleType: detail.profile.typeVehicule ?? null,
              });
            }),
            catchError(() =>
              of(this.mapFromEnrichedReservation(reservation) ?? this.mapAppointment(reservation)),
            ),
          );
        }),
      );
  }

  getAppointmentTracking(reservationId: string): Observable<AppointmentTrackingView> {
    return this.http
      .get<
        ApiResponse<AppointmentTrackingView>
      >(`${this.apiUrl}/reservations/${reservationId}/live-tracking`)
      .pipe(map(unwrapApiResponse));
  }

  geocodeAddress(address: string): Observable<GeocodedAddress | null> {
    const key = address.trim().toLocaleLowerCase('fr-FR');
    const cached = this.geocodeCache.get(key);
    if (cached) return cached;
    const request = this.mapsApi.geocodeAddress(address).pipe(
      tap({
        next: (result) => {
          if (!result) this.geocodeCache.delete(key);
        },
        error: () => this.geocodeCache.delete(key),
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.geocodeCache.set(key, request);
    return request;
  }

  computeRoutes(input: {
    origin: MapCoordinate;
    destination: MapCoordinate;
    alternatives?: boolean;
  }): Observable<MapRouteResult[]> {
    return this.mapsApi.computeRoutes(input);
  }

  markAppointmentAsPaid(reservationId: string): Observable<AppointmentView> {
    return this.http
      .patch<
        ApiResponse<BackendReservation>
      >(`${this.apiUrl}/reservations/${reservationId}/mark-paid`, {})
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  confirmAppointment(reservationId: string): Observable<AppointmentView> {
    return this.http
      .patch<
        ApiResponse<BackendReservation>
      >(`${this.apiUrl}/reservations/${reservationId}/confirm`, {})
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  rescheduleAppointment(
    reservationId: string,
    data: {
      newDateTime: string;
    },
  ): Observable<AppointmentView> {
    return this.http
      .patch<
        ApiResponse<BackendReservation>
      >(`${this.apiUrl}/reservations/${reservationId}/reschedule`, data)
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  openDispute(reservationId: string, reason: string): Observable<AppointmentView> {
    return this.http
      .patch<ApiResponse<BackendReservation>>(
        `${this.apiUrl}/reservations/${reservationId}/dispute`,
        {
          reason,
        },
      )
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  uploadDisputeEvidence(reservationId: string, files: File[]): Observable<unknown[]> {
    const formData = new FormData();
    files.forEach((file) => formData.append('evidence', file));

    return this.http
      .post<
        ApiResponse<unknown[]>
      >(`${this.apiUrl}/reservations/${reservationId}/dispute/evidence`, formData)
      .pipe(map(unwrapApiResponse));
  }

  deleteDisputeEvidence(reservationId: string, evidenceId: string): Observable<unknown[]> {
    return this.http
      .delete<
        ApiResponse<unknown[]>
      >(`${this.apiUrl}/reservations/${reservationId}/dispute/evidence/${evidenceId}`)
      .pipe(map(unwrapApiResponse));
  }

  getReservationDispute(reservationId: string): Observable<ReservationDisputeView> {
    return this.http
      .get<
        ApiResponse<ReservationDisputeView>
      >(`${this.apiUrl}/reservations/${reservationId}/dispute`)
      .pipe(map(unwrapApiResponse));
  }

  markProviderOnTheWay(
    reservationId: string,
    location: {
      latitude?: number;
      longitude?: number;
      accuracyMeters?: number | null;
      headingDegrees?: number | null;
      speedKmh?: number | null;
      locationLabel?: string | null;
    },
  ): Observable<AppointmentTrackingView> {
    return this.http
      .patch<
        ApiResponse<AppointmentTrackingView>
      >(`${this.apiUrl}/reservations/${reservationId}/on-the-way`, location)
      .pipe(map(unwrapApiResponse));
  }

  updateProviderTrackingLocation(
    reservationId: string,
    location: {
      latitude: number;
      longitude: number;
      recordedAt?: string;
      accuracyMeters?: number | null;
      headingDegrees?: number | null;
      speedKmh?: number | null;
      locationLabel?: string | null;
    },
  ): Observable<AppointmentTrackingView> {
    return this.http
      .patch<
        ApiResponse<AppointmentTrackingView>
      >(`${this.apiUrl}/reservations/${reservationId}/live-tracking/location`, location)
      .pipe(map(unwrapApiResponse));
  }

  confirmTrackingArrival(reservationId: string): Observable<AppointmentTrackingView> {
    return this.http
      .patch<
        ApiResponse<AppointmentTrackingView>
      >(`${this.apiUrl}/reservations/${reservationId}/live-tracking/arrival`, {})
      .pipe(map(unwrapApiResponse));
  }

  quoteParcelDelivery(input: {
    serviceId: string;
    pickupAddress: string;
    dropoffAddress: string;
  }): Observable<{ distanceKm: number; amount: number }> {
    return this.http
      .post<
        ApiResponse<{ distanceKm: number; amount: number }>
      >(`${this.apiUrl}/reservations/parcel-quote`, input)
      .pipe(map(unwrapApiResponse));
  }

  getParcelCodes(
    reservationId: string,
  ): Observable<{
    pickupCode: string | null;
    dropoffCode: string | null;
    returnCode: string | null;
  }> {
    return this.http
      .get<
        ApiResponse<{
          pickupCode: string | null;
          dropoffCode: string | null;
          returnCode: string | null;
        }>
      >(`${this.apiUrl}/reservations/${reservationId}/parcel-codes`)
      .pipe(map(unwrapApiResponse));
  }

  startAppointment(reservationId: string, parcelCode?: string): Observable<AppointmentView> {
    return this.http
      .patch<
        ApiResponse<BackendReservation>
      >(`${this.apiUrl}/reservations/${reservationId}/start`, parcelCode ? { parcelCode } : {})
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  completeAppointment(
    reservationId: string,
    prescription?: MedicalPrescriptionPayload,
    parcelCode?: string,
  ): Observable<AppointmentView> {
    return this.http
      .patch<ApiResponse<BackendReservation>>(
        `${this.apiUrl}/reservations/${reservationId}/complete`,
        { ...(prescription ? { prescription } : {}), ...(parcelCode ? { parcelCode } : {}) },
      )
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  saveMedicalPrescription(
    reservationId: string,
    prescription: MedicalPrescriptionPayload,
  ): Observable<AppointmentView> {
    return this.http
      .patch<
        ApiResponse<BackendReservation>
      >(`${this.apiUrl}/reservations/${reservationId}/medical-prescription`, { prescription })
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  confirmTeleconsultationCompleted(reservationId: string): Observable<AppointmentView> {
    return this.http
      .patch<
        ApiResponse<BackendReservation>
      >(`${this.apiUrl}/reservations/${reservationId}/teleconsultation/complete`, {})
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  initiatePayment(
    reservationId: string,
    method: PaymentMethod,
    options?: { successPath?: string; cancelPath?: string },
  ): Observable<PaymentInitiationView> {
    return this.http
      .post<ApiResponse<PaymentInitiationView>>(
        `${this.apiUrl}/payments/initiate`,
        {
          bookingId: reservationId,
          method,
          successUrl: this.absoluteUrl(options?.successPath ?? `/appointments/${reservationId}`),
          cancelUrl: this.absoluteUrl(
            options?.cancelPath ?? `/appointments/${reservationId}/payment`,
          ),
        },
        {
          headers: {
            'Idempotency-Key': `web-payment-${reservationId}-${method}-${Date.now()}`,
          },
        },
      )
      .pipe(map(unwrapApiResponse));
  }

  verifyReservationPayment(reservationId: string): Observable<{ paid: boolean }> {
    return this.http
      .post<ApiResponse<{ paid: boolean }>>(
        `${this.apiUrl}/payments/reservations/${reservationId}/verify`, {},
      )
      .pipe(map(unwrapApiResponse));
  }

  simulateReservationPayment(reservationId: string): Observable<{ paid: boolean }> {
    return this.http
      .post<ApiResponse<{ paid: boolean }>>(
        `${this.apiUrl}/payments/reservations/${reservationId}/simulate`, {},
      )
      .pipe(map(unwrapApiResponse));
  }

  getAvailablePaymentMethods(): Observable<{ methods: PaymentMethod[]; simulated: boolean }> {
    return this.http
      .get<ApiResponse<{ methods: PaymentMethod[]; simulated: boolean }>>(`${this.apiUrl}/payments/available-methods`)
      .pipe(map(unwrapApiResponse));
  }

  cancelAppointment(
    reservationId: string,
    reason = 'Annulation demandée depuis l’espace rendez-vous.',
  ): Observable<AppointmentView> {
    return this.http
      .patch<ApiResponse<BackendReservation>>(
        `${this.apiUrl}/reservations/${reservationId}/cancel`,
        {
          reason,
        },
      )
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  acceptPriceAdjustment(reservationId: string): Observable<AppointmentView> {
    return this.http
      .patch<
        ApiResponse<BackendReservation>
      >(`${this.apiUrl}/reservations/${reservationId}/price-adjustment/accept`, {})
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  rejectPriceAdjustment(reservationId: string): Observable<AppointmentView> {
    return this.http
      .patch<
        ApiResponse<BackendReservation>
      >(`${this.apiUrl}/reservations/${reservationId}/price-adjustment/reject`, {})
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  proposePriceAdjustment(
    reservationId: string,
    data: {
      proposedPrice: number;
      reason: string;
    },
  ): Observable<AppointmentView> {
    return this.http
      .patch<
        ApiResponse<BackendReservation>
      >(`${this.apiUrl}/reservations/${reservationId}/price-adjustment/propose`, data)
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  markNoShow(reservationId: string): Observable<AppointmentView> {
    return this.http
      .patch<
        ApiResponse<BackendReservation>
      >(`${this.apiUrl}/reservations/${reservationId}/no-show`, {})
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  submitReview(
    reservationId: string,
    rating: number,
    review?: string,
  ): Observable<AppointmentView> {
    return this.http
      .patch<
        ApiResponse<BackendReservation>
      >(`${this.apiUrl}/reservations/${reservationId}/review`, { rating, review })
      .pipe(
        map(unwrapApiResponse),
        map((reservation) => this.mapAppointment(reservation)),
      );
  }

  private mapAppointment(
    reservation: BackendReservation,
    professional: {
      doctorName?: string;
      specialty?: string;
      avatarUrl?: string;
      professionalPhone?: string | null;
      professionalAddressLabel?: string | null;
      professionalLatitude?: number | null;
      professionalLongitude?: number | null;
      professionalRating?: number | null;
      professionalReviews?: number;
      serviceName?: string;
      serviceDescription?: string | null;
      serviceCategoryName?: string | null;
      professionalSubCategoryName?: string | null;
      servicePrice?: number | null;
      travelMode?: AppointmentView['travelMode'];
      vehicleType?: AppointmentView['vehicleType'];
    } = {},
  ): AppointmentView {
    const date = new Date(reservation.dateHeure);
    const status = this.normalizeReservationStatus(reservation.statut);
    const professionalName = this.firstNonEmpty(
      professional.doctorName,
      reservation.professionnel?.nomEntreprise,
      reservation.professionnel?.utilisateur.nom,
    );
    const serviceName = this.firstNonEmpty(
      reservationServiceNameFromNotes(reservation.notes),
      professional.serviceName,
      reservation.service?.nom,
    );
    const avatarUrl = this.firstNonEmpty(
      professional.avatarUrl,
      reservation.professionnel?.utilisateur.urlAvatar,
    );
    const consultationType = reservation.typeConsultation ?? 'CONSULTATION';
    const travelMode = professional.travelMode ?? reservation.service?.modeDeplacement ?? null;
    const agreedPrice =
      this.toPositiveAmount(reservation.prixConvenu) ??
      (travelMode === 'TRANSPORT_COLIS'
        ? this.legacyParcelDeliveryAmount(reservation.notes)
        : null);
    const locationLabel =
      consultationType === 'TELECONSULTATION'
        ? 'Téléconsultation vidéo'
        : reservation.adresseClient || 'Adresse non renseignée';

    return {
      id: reservation.id,
      clientId: reservation.clientId,
      professionalId: reservation.professionnelId,
      professionalUserId: reservation.professionnel?.utilisateur.id ?? null,
      professionalRole: reservation.professionnel?.utilisateur.role ?? null,
      serviceId: reservation.serviceId,
      status,
      workStartedAt: reservation.prestationDemarreeLe ?? null,
      updatedAt: reservation.misAJourLe,
      scheduledAt: reservation.dateHeure,
      durationMinutes: reservation.dureeMinutes,
      eyebrow: this.isDone(status) ? 'RENDEZ-VOUS TERMINÉ' : 'PROCHAIN RENDEZ-VOUS',
      dateLabel: this.formatDate(date),
      shortDateLabel: this.formatShortDate(date),
      fullDateLabel: this.formatFullDate(date),
      timeLabel: this.formatTime(date),
      locationLabel,
      clientLatitude: reservation.clientLatitude ?? null,
      clientLongitude: reservation.clientLongitude ?? null,
      doctorName: professionalName || 'Prestataire non renseigne',
      specialty: this.firstNonEmpty(
        this.validProfessionalSubCategoryName(professional.professionalSubCategoryName, reservation),
        this.professionalSubCategoryName(reservation),
        this.validProfessionalSubCategoryName(professional.specialty, reservation),
      ) || (reservation.professionnel?.utilisateur.role === 'MEDECIN' ? 'Médecin' : 'Prestataire'),
      avatarUrl: publicAssetUrl(avatarUrl) || '',
      professionalPhone:
        professional.professionalPhone ??
        reservation.professionnel?.utilisateur.numeroTelephone ??
        null,
      professionalAddressLabel:
        professional.professionalAddressLabel ?? reservation.professionnel?.ville ?? null,
      professionalLatitude:
        professional.professionalLatitude ?? reservation.professionnel?.latitude ?? null,
      professionalLongitude:
        professional.professionalLongitude ?? reservation.professionnel?.longitude ?? null,
      professionalRating:
        professional.professionalRating ?? reservation.professionnel?.noteGlobale ?? null,
      professionalReviews:
        professional.professionalReviews ?? reservation.professionnel?.nombreAvis ?? 0,
      clientName: reservation.client?.nom || 'Client non renseigne',
      patientAddress: reservation.client?.adresse || reservation.adresseClient || null,
      clientPhone: reservation.client?.numeroTelephone || null,
      clientAvatarUrl: publicAssetUrl(reservation.client?.urlAvatar) || '',
      serviceName: serviceName || 'Service non renseigne',
      serviceDescription:
        professional.serviceDescription ?? reservation.service?.description ?? null,
      serviceCategoryName:
        professional.serviceCategoryName ?? reservation.service?.categorie?.nom ?? null,
      professionalSubCategoryName:
        this.validProfessionalSubCategoryName(
          professional.professionalSubCategoryName ?? this.professionalSubCategoryName(reservation),
          reservation,
        ) ?? null,
      // The parcel service price is a per-kilometre setting. It is not a reservation total.
      servicePrice:
        travelMode === 'TRANSPORT_COLIS'
          ? null
          : (professional.servicePrice ?? reservation.service?.prix ?? null),
      travelMode,
      vehicleType: professional.vehicleType ?? reservation.professionnel?.typeVehicule ?? null,
      notes: reservation.notes,
      consultationType,
      conversationId: reservation.conversation?.id ?? null,
      medicalPrescription: {
        acts: this.normalizePrescriptionItems(reservation.actesPrescriptionMedicale),
        vaccines: this.normalizePrescriptionItems(reservation.vaccinsPrescriptionMedicale),
        treatments: this.normalizePrescriptionItems(reservation.traitementsPrescriptionMedicale),
      },
      prescriptionTemplate: reservation.professionnel?.modeleOrdonnance ?? null,
      agreedPrice,
      paymentMethod: reservation.paiement?.methode ?? null,
      paymentStatus: reservation.paiement?.statut ?? null,
      refund: reservation.paiement?.remboursement ? {
        amount: reservation.paiement.remboursement.montant,
        status: reservation.paiement.remboursement.statut,
        simulated: reservation.paiement.remboursement.estSimule,
        reference: reservation.paiement.remboursement.reference,
        completedAt: reservation.paiement.remboursement.termineLe,
      } : null,
      priceAdjustmentStatus: reservation.statutAjustementPrix || 'AUCUN',
      proposedAdjustedPrice: reservation.prixAjustementPropose,
      priceAdjustmentReason: reservation.raisonAjustementPrix,
      priceAdjustmentRequestedAt: reservation.demandeAjustementPrixLe,
      clientRating: reservation.clientRating,
      clientReview: reservation.clientReview,
      clientReviewedAt: reservation.clientReviewedAt,
      confirmationLabel: this.confirmationLabel(status),
      addressLabel: locationLabel,
    };
  }

  private normalizeReservationStatus(
    status: BackendReservation['statut'] | 'EN_ATTENTE',
  ): AppointmentView['status'] {
    return status === 'EN_ATTENTE' ? 'CONFIRMEE' : status;
  }

  private isDone(status: AppointmentView['status']): boolean {
    return status === 'TERMINEE' || status === 'ANNULEE' || status === 'NO_SHOW';
  }

  private confirmationLabel(status: AppointmentView['status']): string {
    const labels: Record<AppointmentView['status'], string> = {
      CONFIRMEE: 'Votre intervention est confirmée, paiement à finaliser',
      PAYEE_SEQUESTRE: 'Votre intervention est confirmée',
      EN_COURS: 'Votre rendez-vous est en cours',
      TERMINEE: 'Votre rendez-vous est terminé',
      ANNULEE: 'Votre rendez-vous est annulé',
      NO_SHOW: 'Absence du client',
      LITIGE: 'Votre rendez-vous est en litige',
    };

    return labels[status];
  }

  private formatDate(date: Date): string {
    if (Number.isNaN(date.getTime())) return 'Date à confirmer';

    return new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(date);
  }

  private mapFromEnrichedReservation(reservation: BackendReservation): AppointmentView | null {
    if (!reservation.service || !reservation.professionnel) return null;

    return this.mapAppointment(reservation, {
      doctorName:
        reservation.professionnel.nomEntreprise ||
        reservation.professionnel.utilisateur.nom ||
        'Prestataire non renseigne',
      specialty: this.professionalSubCategoryName(reservation) ?? undefined,
      avatarUrl: reservation.professionnel.utilisateur.urlAvatar || '',
      professionalPhone: reservation.professionnel.utilisateur.numeroTelephone || null,
      professionalAddressLabel: reservation.professionnel.ville || null,
      professionalLatitude: reservation.professionnel.latitude ?? null,
      professionalLongitude: reservation.professionnel.longitude ?? null,
      professionalRating: reservation.professionnel.noteGlobale,
      professionalReviews: reservation.professionnel.nombreAvis,
      serviceName: reservation.service.nom,
      serviceDescription: reservation.service.description,
      serviceCategoryName: reservation.service.categorie?.nom ?? null,
      professionalSubCategoryName: this.professionalSubCategoryName(reservation),
      travelMode: reservation.service.modeDeplacement,
      vehicleType: reservation.professionnel.typeVehicule ?? null,
    });
  }

  private professionalSubCategoryName(reservation: BackendReservation): string | null {
    const specialties = reservation.professionnel?.specialites ?? [];
    const candidates = specialties.map((specialty) => specialty.sousCategorie?.nom ?? null);

    return (
      candidates
        .map((value) => this.validProfessionalSubCategoryName(value, reservation))
        .find((value): value is string => Boolean(value)) ?? null
    );
  }

  private validProfessionalSubCategoryName(
    value: string | null | undefined,
    reservation: BackendReservation,
  ): string | null {
    const normalized = value?.trim();
    if (!normalized) return null;

    const forbidden = [
      reservation.service?.nom,
      reservation.service?.categorie?.nom,
      'Service non renseigne',
    ].map((item) => item?.trim().toLocaleLowerCase('fr-FR'));

    return forbidden.includes(normalized.toLocaleLowerCase('fr-FR')) ? null : normalized;
  }

  private firstNonEmpty(...values: Array<string | null | undefined>): string | null {
    return (
      values.map((value) => value?.trim()).find((value): value is string => Boolean(value)) ?? null
    );
  }

  private toPositiveAmount(value: number | null | undefined): number | null {
    const amount = Number(value);
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  }

  private legacyParcelDeliveryAmount(notes: string | null): number | null {
    const value = notes?.match(/Prix\s+calcul(?:e|é)\s*[:=-]\s*([\d\s.,]+)/i)?.[1] ?? '';
    const amount = Number(value.replace(/[^\d]/g, ''));
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  }

  private normalizePrescriptionItems(value: unknown): string[] {
    if (!Array.isArray(value)) return [];

    return value
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((item, index, items) => item.length >= 2 && items.indexOf(item) === index);
  }

  private formatShortDate(date: Date): string {
    if (Number.isNaN(date.getTime())) return '--/--/--';

    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
    }).format(date);
  }

  private formatFullDate(date: Date): string {
    if (Number.isNaN(date.getTime())) return 'date à confirmer';

    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'long',
    }).format(date);
  }

  private formatTime(date: Date): string {
    if (Number.isNaN(date.getTime())) return '--h--';

    return new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    })
      .format(date)
      .replace(':', 'h');
  }

  private absoluteUrl(path: string): string {
    if (typeof window === 'undefined') {
      return path;
    }

    return `${window.location.origin}${path}`;
  }
}
