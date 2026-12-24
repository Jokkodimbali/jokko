import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { AppPresenceStatusComponent } from '../../../../../shared/ui/app-presence-status/app-presence-status.component';
import { Subscription, firstValueFrom, forkJoin, of } from 'rxjs';
import { catchError, finalize, switchMap } from 'rxjs/operators';
import { AuthSessionService } from '../../../../../core/auth/auth-session.service';
import { AppFeedbackService } from '../../../../../core/feedback/app-feedback.service';
import { SenegalGeolocationService } from '../../../../../core/location/senegal-geolocation.service';
import { SessionPresenceService } from '../../../../../core/presence/session-presence.service';
import { getHttpErrorMessage } from '../../../../../core/http/api-response.utils';
import { BackNavigationService } from '../../../../../core/navigation/back-navigation.service';
import { AuthService } from '../../../../auth/data-access/auth.service';
import { MessagesService } from '../../../../messages/data-access/messages.service';
import { normalizeSenegalPhoneNumber } from '../../../../auth/domain/auth.validators';
import { UserProfileDto } from '../../../../auth/domain/models/auth.models';
import { AppStarRatingComponent } from '../../../../../shared/ui/app-star-rating/app-star-rating.component';
import {
  AvailabilityRealtimeService,
  ProfessionalAvailabilityChangedEvent,
} from '../../../../services/data-access/availability-realtime.service';
import {
  ReservationAvailabilitySlotView,
  ServiceProposalService,
} from '../../../../services/data-access/service-proposal.service';
import {
  ProposalDetailsModal,
  ServiceProposalDetailsModalComponent,
} from '../../../../services/presentation/components/service-proposal-details-modal/service-proposal-details-modal.component';
import { ServiceProposalMapAddressSelection } from '../../../../services/presentation/components/service-proposal-interactive-map/service-proposal-interactive-map.component';
import { ServicesService } from '../../../../services/data-access/services.service';
import {
  BackendProfessionalDetailService,
  ProfessionalVehicleType,
  ProviderProfileDetail,
} from '../../../../services/domain/models/services.models';
import { publicAssetUrl } from '../../../../../shared/utils/public-asset-url';
import { userInitials } from '../../../../../shared/utils/user-initials';
import { MapsApiService } from '../../../../../shared/maps/maps-api.service';
import {
  AppointmentTrackingStepperComponent,
  appointmentJourneyProgress,
  medicineAppointmentJourneySteps,
} from '../../../../appointments/presentation/components/appointment-tracking-stepper/appointment-tracking-stepper.component';
import { meaningfulAddress } from '../../../../../shared/utils/meaningful-address';

type AppointmentFor = 'ME' | 'RELATIVE';
type MedicalConsultationType = 'CONSULTATION' | 'TELECONSULTATION';
const PROFESSIONAL_VEHICLE_BADGES: Record<
  ProfessionalVehicleType,
  { label: string; imageUrl: string }
> = {
  MOTO_SCOOTER: {
    label: 'Moto / Scooter',
    imageUrl: 'https://res.cloudinary.com/dobuolool/image/upload/jokko/vehicle-assets/moto.png',
  },
  VOITURE: {
    label: 'Voiture',
    imageUrl: 'https://res.cloudinary.com/dobuolool/image/upload/jokko/vehicle-assets/voiture.png',
  },
  CAMIONNETTE: {
    label: 'Camionnette',
    imageUrl:
      'https://res.cloudinary.com/dobuolool/image/upload/jokko/vehicle-assets/camionnette.png',
  },
};

type BookingStep = 'PERSONAL' | 'RESERVATION';
type PatientFormField =
  | 'fullName'
  | 'phoneNumber'
  | 'relationship'
  | 'address'
  | 'notes'
  | 'service'
  | 'schedule'
  | 'selfAddress'
  | 'selfPhone';

interface RelativePatientForm {
  fullName: string;
  phoneNumber: string;
  relationship: string;
  address: string;
  notes: string;
}

interface AppointmentLocation {
  label: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  source: 'GPS' | 'GOOGLE_PLACES';
}

type CalendarDay = {
  date: Date;
  isoDate: string;
  weekdayLabel: string;
  dayNumber: string;
  monthLabel: string;
  isToday: boolean;
  isPast: boolean;
};

const IDEAL_GPS_ACCURACY_METERS = 80;
const MAX_ACCEPTED_GPS_ACCURACY_METERS = 150;
const GPS_COLLECTION_TIMEOUT_MS = 12_000;

@Component({
  selector: 'app-medicine-appointment-booking',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    LucideAngularModule,
    AppPresenceStatusComponent,
    ServiceProposalDetailsModalComponent,
    AppStarRatingComponent,
    AppointmentTrackingStepperComponent,
  ],
  templateUrl: './medicine-appointment-booking.component.html',
  styleUrl: './medicine-appointment-booking.component.scss',
})
export class MedicineAppointmentBookingComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly backNavigation = inject(BackNavigationService);
  private readonly servicesService = inject(ServicesService);
  private readonly presence = inject(SessionPresenceService);
  private readonly proposalService = inject(ServiceProposalService);
  private readonly availabilityRealtime = inject(AvailabilityRealtimeService);
  private readonly authService = inject(AuthService);
  private readonly messagesService = inject(MessagesService);
  private readonly authSession = inject(AuthSessionService);
  private readonly feedback = inject(AppFeedbackService);
  private readonly geolocation = inject(SenegalGeolocationService);
  private readonly mapsApi = inject(MapsApiService);

  protected readonly isLoading = signal(true);
  protected readonly isSubmitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly detail = signal<ProviderProfileDetail | null>(null);
  protected readonly user = signal<UserProfileDto | null>(null);
  protected readonly activeStep = signal<BookingStep>('PERSONAL');
  protected readonly journeySteps = medicineAppointmentJourneySteps(1);
  protected readonly journeyProgress = appointmentJourneyProgress(1);
  protected readonly appointmentFor = signal<AppointmentFor>('ME');
  protected readonly consultationType = signal<MedicalConsultationType>('CONSULTATION');
  protected readonly selectedServiceId = signal<string>('');
  protected readonly selectedDateIso = signal<string>('');
  protected readonly selectedDateTime = signal<string | null>(null);
  protected readonly activeDetailsModal = signal<ProposalDetailsModal | null>(null);
  protected readonly prestationDetailsExpanded = signal(false);
  protected readonly calendarDays = signal<CalendarDay[]>([]);
  protected readonly selectedDateSlots = signal<ReservationAvailabilitySlotView[]>([]);
  protected readonly isLoadingSlots = signal(false);
  protected readonly weekdayHeaders = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  protected readonly relativePatient = signal<RelativePatientForm>({
    fullName: '',
    phoneNumber: '',
    relationship: '',
    address: '',
    notes: '',
  });
  protected readonly fieldErrors = signal<Partial<Record<PatientFormField, string>>>({});
  protected readonly appointmentAddressOverride = signal('');
  protected readonly appointmentPhoneOverride = signal('');
  protected readonly appointmentLocation = signal<AppointmentLocation | null>(null);
  protected readonly isLocatingAddress = signal(false);
  private availabilityRealtimeSubscription: Subscription | null = null;

  protected readonly doctorName = computed(() => {
    const detail = this.detail();
    return (
      detail?.profile.nomEntreprise || detail?.profile.utilisateur.nom || 'Médecin non renseigné'
    );
  });
  protected readonly doctorAvatarUrl = computed(
    () => publicAssetUrl(this.detail()?.profile.utilisateur.urlAvatar) || '',
  );
  protected readonly doctorInitials = computed(() => this.initials(this.doctorName()));
  protected readonly doctorVehicleBadge = computed(() => {
    return null;
  });
  protected readonly doctorRatingLabel = computed(() =>
    Number(this.detail()?.profile.noteGlobale ?? 0).toFixed(1),
  );
  protected readonly doctorReviewsLabel = computed(
    () => `${this.detail()?.profile.nombreAvis ?? 0} avis`,
  );
  protected readonly selectedService = computed(
    () => this.services().find((service) => service.id === this.selectedServiceId()) ?? null,
  );
  protected readonly teleconsultationServices = computed(() =>
    this.services().filter((service) => service.teleconsultationActive === true),
  );
  protected readonly consultationServices = computed(() =>
    this.services().filter((service) => service.teleconsultationActive !== true),
  );
  protected readonly teleconsultationAvailable = computed(
    () => this.teleconsultationServices().length > 0,
  );
  protected readonly bookableServices = computed(() =>
    this.consultationType() === 'TELECONSULTATION'
      ? this.teleconsultationServices()
      : this.consultationServices(),
  );
  protected readonly doctorTravelsToPatient = computed(
    () => this.selectedService()?.modeDeplacement === 'PRESTATAIRE_SE_DEPLACE',
  );
  protected readonly patientTravelsToDoctor = computed(() => !this.doctorTravelsToPatient());
  protected readonly services = computed(() =>
    (this.detail()?.services ?? []).filter(
      // Unpriced motifs are refused at booking time: do not offer them.
      (service) => service.estDisponible && Number(service.prix) > 0,
    ),
  );
  protected readonly doctorInterventionAddress = computed(() => {
    const profile = this.detail()?.profile;
    return (
      meaningfulAddress(
        this.presence.professionalProfile(profile?.utilisateurId, profile?.id)?.address,
      ) ||
      meaningfulAddress(profile?.ville) ||
      meaningfulAddress(profile?.utilisateur.adresse)
    );
  });
  // The patient has to go to the cabinet: without its address the booking cannot proceed.
  protected readonly doctorAddressMissing = computed(
    () =>
      this.consultationType() !== 'TELECONSULTATION' &&
      this.patientTravelsToDoctor() &&
      !!this.detail() &&
      !this.doctorInterventionAddress(),
  );
  protected readonly doctorInterventionAddressLabel = computed(
    () => this.doctorInterventionAddress() || 'Adresse du cabinet non renseignée',
  );
  protected readonly appointmentAddressLabel = computed(() =>
    this.patientTravelsToDoctor() ? 'Adresse du cabinet' : 'Adresse du rendez-vous',
  );
  protected readonly appointmentAddressBadge = computed(() =>
    this.patientTravelsToDoctor() ? 'Cabinet' : 'Domicile',
  );
  protected readonly userName = computed(() => this.user()?.nom?.trim() || 'Nom non renseigné');
  protected readonly userPhoneNumber = computed(() => this.user()?.numeroTelephone?.trim() || '');
  protected readonly userPhone = computed(
    () => this.userPhoneNumber() || 'Téléphone non renseigné',
  );
  protected readonly userAddress = computed(() => this.user()?.adresse?.trim() || '');
  protected readonly appointmentPhoneValue = computed(
    () => this.appointmentPhoneOverride() || this.userPhoneNumber(),
  );
  protected readonly patientSummaryPhone = computed(() => {
    if (this.appointmentFor() === 'ME') {
      return normalizeSenegalPhoneNumber(this.appointmentPhoneValue()) || 'Téléphone à renseigner';
    }

    return (
      normalizeSenegalPhoneNumber(this.relativePatient().phoneNumber || this.userPhoneNumber()) ||
      'Téléphone à renseigner'
    );
  });
  protected readonly locationSummary = computed(() => {
    const location = this.appointmentLocation();
    if (!location) return 'Adresse textuelle uniquement';
    const accuracy =
      location.accuracyMeters === null
        ? 'précision non indiquée'
        : `précision ${Math.round(location.accuracyMeters)} m`;
    return `${location.label} (${accuracy})`;
  });
  protected readonly selectedSlotLabel = computed(() => {
    const dateHeure = this.selectedDateTime();
    if (!dateHeure) return 'Aucun créneau choisi';

    const slot = this.selectedDateSlots().find((item) => item.dateHeure === dateHeure);
    if (slot) return `${this.selectedDateLabel()} à ${slot.label}`;

    return 'Créneau sélectionné';
  });
  protected readonly minAppointmentDay = computed(() => this.toIsoDate(new Date()));
  protected readonly availabilityLabel = computed(() => {
    if (!this.selectedService()) {
      return 'Choisissez d’abord un motif pour afficher les heures disponibles.';
    }

    if (this.isLoadingSlots()) {
      return 'Chargement des heures du médecin…';
    }

    if (this.selectedDateSlots().length === 0) {
      return 'Aucun créneau disponible pour cette date.';
    }

    if (!this.selectedDateTime()) {
      return 'Sélectionnez une heure disponible.';
    }

    return `Créneau choisi : ${this.selectedSlotLabel()}`;
  });
  protected readonly selectedDateLabel = computed(() => {
    const selected = this.calendarDays().find((day) => day.isoDate === this.selectedDateIso());
    if (!selected) return 'Date à choisir';
    return this.formatFullDate(selected.date);
  });
  protected readonly selectedDateShortLabel = computed(() => {
    const dateHeure = this.selectedDateTime();
    if (!dateHeure) return 'Date';

    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })
      .format(new Date(dateHeure))
      .toUpperCase();
  });
  protected readonly selectedTimeLabel = computed(() => {
    const dateHeure = this.selectedDateTime();
    if (!dateHeure) return 'Heure';

    return new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    })
      .format(new Date(dateHeure))
      .replace(':', 'h');
  });
  protected readonly availableSlotsCount = computed(
    () => this.selectedDateSlots().filter((slot) => slot.available).length,
  );
  protected readonly reservedSlotsCount = computed(
    () => this.selectedDateSlots().filter((slot) => slot.status === 'RESERVED').length,
  );
  protected readonly unavailableSlotsCount = computed(
    () => this.selectedDateSlots().filter((slot) => slot.status === 'UNAVAILABLE').length,
  );
  protected readonly priceLabel = computed(() => {
    return `${this.selectedServicePrice().toLocaleString('fr-FR')} FCFA`;
  });
  protected readonly selectedServicePrice = computed(() => {
    const price = Number(this.selectedService()?.prix ?? 0);
    return Number.isFinite(price) ? price : 0;
  });
  protected readonly canGoToReservationStep = computed(
    () => Object.keys(this.collectPersonalStepErrors()).length === 0,
  );
  protected readonly canConfirm = computed(
    () => this.canGoToReservationStep() && !this.isSubmitting(),
  );

  ngOnInit(): void {
    this.loadPage();
  }

  ngOnDestroy(): void {
    const profileId = this.detail()?.profile.id;
    if (profileId) {
      this.availabilityRealtime.stopWatching(profileId);
    }
    this.availabilityRealtimeSubscription?.unsubscribe();
  }

  protected goBack(): void {
    const profileId = this.route.snapshot.paramMap.get('id');
    this.backNavigation.back(
      this.route.snapshot.queryParamMap.get('returnUrl'),
      profileId ? `/medecine/${profileId}` : '/services',
    );
  }

  protected selectAppointmentFor(value: AppointmentFor): void {
    this.appointmentFor.set(value);
    this.fieldErrors.set({});
    this.appointmentLocation.set(null);
    this.appointmentAddressOverride.set('');
    this.appointmentPhoneOverride.set('');
  }

  protected goToPersonalStep(): void {
    this.activeStep.set('PERSONAL');
  }

  protected goToReservationStep(): void {
    if (!this.validatePersonalStep()) {
      this.feedback.info('Complétez tous les champs de la partie 1 avant de continuer.');
      return;
    }

    this.activeStep.set('RESERVATION');
  }

  protected openDetailsModal(modal: ProposalDetailsModal): void {
    if (modal === 'address' && this.patientTravelsToDoctor()) {
      this.feedback.info('Cette adresse est celle renseignée par le médecin dans ses paramètres.');
      return;
    }

    this.activeDetailsModal.set(modal);
  }

  protected closeDetailsModal(): void {
    this.activeDetailsModal.set(null);
  }

  protected togglePrestationDetails(): void {
    this.prestationDetailsExpanded.update((expanded) => !expanded);
  }

  protected selectService(serviceId: string): void {
    this.selectedServiceId.set(serviceId);
    if (!this.teleconsultationAvailable()) {
      this.consultationType.set('CONSULTATION');
    }
    this.selectedDateTime.set(null);
    this.fieldErrors.update((errors) => {
      const next = { ...errors };
      delete next.service;
      delete next.schedule;
      return next;
    });
    if (this.patientTravelsToDoctor()) {
      this.appointmentAddressOverride.set('');
      this.appointmentLocation.set(null);
      this.fieldErrors.update((errors) => {
        const next = { ...errors };
        delete next.selfAddress;
        delete next.address;
        return next;
      });
    }
    this.loadAvailabilityForSelectedDate();
  }

  protected selectCalendarDate(day: CalendarDay): void {
    if (this.selectedDateIso() === day.isoDate) return;
    this.selectedDateIso.set(day.isoDate);
    this.selectedDateTime.set(null);
    this.fieldErrors.update((errors) => {
      const next = { ...errors };
      delete next.schedule;
      return next;
    });
    this.loadAvailabilityForSelectedDate();
  }

  protected updateAppointmentDay(value: string): void {
    if (!value || this.selectedDateIso() === value) return;
    this.selectedDateIso.set(value);
    this.selectedDateTime.set(null);
    this.fieldErrors.update((errors) => {
      const next = { ...errors };
      delete next.schedule;
      return next;
    });
    this.loadAvailabilityForSelectedDate();
  }

  protected selectSlot(slot: ReservationAvailabilitySlotView): void {
    if (!slot.available) {
      this.feedback.info(this.slotStatusLabel(slot));
      return;
    }

    const scheduledAt = new Date(slot.dateHeure);
    if (scheduledAt.getTime() <= Date.now()) {
      this.feedback.info('Ce créneau est déjà dépasse.');
      return;
    }

    const slotDateTime = slot.dateHeure;
    this.selectedDateTime.set(slotDateTime);
    this.fieldErrors.update((errors) => {
      const next = { ...errors };
      delete next.schedule;
      return next;
    });
  }

  protected updateAppointmentAddress(value: string): void {
    if (this.patientTravelsToDoctor()) {
      this.feedback.info('Le lieu du rendez-vous est fixe par le cabinet du médecin.');
      return;
    }

    const address = this.normalizeText(value);
    this.appointmentLocation.set(null);

    if (this.appointmentFor() === 'ME') {
      this.appointmentAddressOverride.set(address);
      this.fieldErrors.update((errors) => {
        const next = { ...errors };
        delete next.selfAddress;
        return next;
      });
      return;
    }

    this.updateRelativePatient('address', address);
  }

  protected resolveAppointmentAddressFromMap(selection: ServiceProposalMapAddressSelection): void {
    if (this.patientTravelsToDoctor()) {
      this.feedback.info('Le lieu du rendez-vous est fixe par le cabinet du médecin.');
      return;
    }

    const address = this.normalizeText(selection.address);
    if (this.appointmentFor() === 'ME') {
      this.appointmentAddressOverride.set(address);
      this.fieldErrors.update((errors) => {
        const next = { ...errors };
        delete next.selfAddress;
        return next;
      });
    } else {
      this.updateRelativePatient('address', address);
    }

    this.appointmentLocation.set({
      label: address,
      latitude: selection.coordinate.latitude,
      longitude: selection.coordinate.longitude,
      accuracyMeters: null,
      source: 'GOOGLE_PLACES',
    });
  }

  protected updateAppointmentPhone(value: string): void {
    this.appointmentPhoneOverride.set(value);
    this.fieldErrors.update((errors) => {
      const next = { ...errors };
      delete next.selfPhone;
      return next;
    });
  }

  protected slotStatusLabel(slot: ReservationAvailabilitySlotView): string {
    if (slot.available) return 'Disponible';
    if (slot.status === 'RESERVED') return 'Déjà réservé';
    if (new Date(slot.dateHeure).getTime() <= Date.now()) return 'Heure dépassée';
    return slot.reason || 'Indisponible';
  }

  protected updateRelativePatient(field: keyof RelativePatientForm, value: string): void {
    this.relativePatient.update((form) => ({ ...form, [field]: value }));
    if (field === 'address') {
      this.appointmentLocation.set(null);
    }
    this.fieldErrors.update((errors) => {
      const next = { ...errors };
      delete next[field];
      return next;
    });
  }

  protected useCurrentLocationForAppointment(): void {
    if (this.patientTravelsToDoctor()) {
      this.feedback.info(
        'La géolocalisation n’est pas nécessaire : le rendez-vous se déroule au cabinet du médecin.',
      );
      return;
    }

    if (!navigator.geolocation) {
      this.feedback.info('La géolocalisation n’est pas disponible sur cet appareil.');
      return;
    }

    this.isLocatingAddress.set(true);
    this.feedback.info(
      'Autorisez le partage de votre position pour renseigner le lieu exact du rendez-vous.',
    );

    let bestPosition: GeolocationPosition | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let watchId: number | null = null;

    const stopWatching = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const completeWithBestPosition = () => {
      stopWatching();
      if (!bestPosition) {
        this.isLocatingAddress.set(false);
        this.feedback.error('Position introuvable. Autorisez la géolocalisation, puis réessayez.');
        return;
      }

      void this.applyGpsPosition(bestPosition);
    };

    watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (!this.geolocation.isInSenegal(position.coords.latitude, position.coords.longitude)) {
          return;
        }
        const currentAccuracy = this.normalizeAccuracy(position.coords.accuracy);
        const bestAccuracy = bestPosition
          ? this.normalizeAccuracy(bestPosition.coords.accuracy)
          : Number.POSITIVE_INFINITY;

        if (!bestPosition || currentAccuracy < bestAccuracy) {
          bestPosition = position;
        }

        if (currentAccuracy <= IDEAL_GPS_ACCURACY_METERS) {
          completeWithBestPosition();
        }
      },
      (error) => {
        stopWatching();
        this.isLocatingAddress.set(false);
        if (error.code === error.PERMISSION_DENIED) {
          this.feedback.error(
            'Autorisez la géolocalisation dans votre navigateur pour indiquer le lieu du rendez-vous.',
          );
          return;
        }
        this.feedback.error(
          'Impossible de récupérer votre position. Vérifiez que le GPS est activé.',
        );
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: GPS_COLLECTION_TIMEOUT_MS,
      },
    );

    timeoutId = setTimeout(completeWithBestPosition, GPS_COLLECTION_TIMEOUT_MS);
  }

  protected confirmAppointment(): void {
    if (!this.authSession.hasAuthenticatedSession()) {
      this.feedback.info('Connectez-vous d’abord pour confirmer ce rendez-vous.');
      this.router.navigate(['/auth/login'], {
        queryParams: { returnUrl: this.router.url },
      });
      return;
    }

    const detail = this.detail();
    const service = this.selectedService();
    const dateHeure = this.selectedDateTime();
    if (!detail || !service || !dateHeure) {
      this.feedback.info('Sélectionnez un motif et un créneau disponible.');
      return;
    }

    const patientDraft = this.buildPatientDraft();
    if (!patientDraft) {
      this.feedback.info('Complétez les informations du patient avant de confirmer.');
      return;
    }

    this.isSubmitting.set(true);
    const location = this.appointmentLocation();
    this.proposalService
      .createDirectReservation({
        professionnelId: detail.profile.id,
        serviceId: service.id,
        dateHeure,
        adresseClient: patientDraft.adresseClient,
        clientLatitude: location?.latitude ?? null,
        clientLongitude: location?.longitude ?? null,
        dureeMinutes: this.serviceDurationMinutes(service),
        notes: patientDraft.notes,
        typeConsultation: this.consultationType(),
      })
      .pipe(finalize(() => this.isSubmitting.set(false)))
      .subscribe({
        next: (reservation) => {
          const created = reservation as { id?: string };
          this.feedback.success('Rendez-vous créé avec succès.');
          if (created.id) {
            this.ensureReservationConversation(created.id);
            this.router.navigate(['/medecine', 'reservations', created.id, 'resume-paiement'], {
              queryParams: { source: 'medecine' },
            });
          } else {
            this.router.navigate(['/appointments']);
          }
        },
        error: (error) => this.handleAppointmentCreationError(error),
      });
  }

  private handleAppointmentCreationError(error: unknown): void {
    if (error instanceof HttpErrorResponse) {
      const errorCode = (error.error as { errorCode?: string } | undefined)?.errorCode;
      if (
        errorCode === 'RESERVATION_TIME_SLOT_UNAVAILABLE' ||
        errorCode === 'RESERVATIONS_TIME_SLOT_UNAVAILABLE'
      ) {
        const message = getHttpErrorMessage(
          error,
          'Ce créneau vient d’être réservé par un autre client. Choisissez un autre horaire.',
        );
        this.feedback.info(message);
        this.fieldErrors.update((errors) => ({ ...errors, schedule: message }));
        this.selectedDateTime.set(null);
        this.loadAvailabilityForSelectedDate();
        return;
      }
    }

    this.feedback.error(getHttpErrorMessage(error, 'Création du rendez-vous impossible.'));
  }

  protected messageDoctor(): void {
    if (!this.authSession.hasAuthenticatedSession()) {
      this.feedback.info('Connectez-vous d’abord pour écrire au médecin.');
      this.router.navigate(['/auth/login'], {
        queryParams: { returnUrl: this.router.url },
      });
      return;
    }

    const detail = this.detail();
    if (!detail?.profile.id) {
      this.feedback.error('Impossible d’ouvrir la discussion avec ce médecin.');
      return;
    }

    this.router.navigate(['/messages'], {
      queryParams: {
        professionalId: detail.profile.id,
        professionalUserId: detail.profile.utilisateur.id,
        providerName: this.doctorName(),
        serviceName: this.selectedService()?.nom || 'Consultation médicale',
      },
    });
  }

  protected selectConsultationType(type: MedicalConsultationType): void {
    if (type === 'TELECONSULTATION' && !this.teleconsultationAvailable()) {
      this.feedback.info("Ce motif n'est pas proposé en téléconsultation par ce médecin.");
      return;
    }
    this.consultationType.set(type);
    const selectedService = this.selectedService();
    const selectedServiceIsCompatible =
      selectedService &&
      (type === 'TELECONSULTATION'
        ? selectedService.teleconsultationActive === true
        : selectedService.teleconsultationActive !== true);
    if (!selectedServiceIsCompatible) {
      this.selectedServiceId.set('');
      this.selectedDateTime.set(null);
    }
  }

  private ensureReservationConversation(reservationId: string): void {
    this.messagesService.createConversation({ reservationId }).subscribe({
      error: () => undefined,
    });
  }

  protected serviceLabel(service: BackendProfessionalDetailService): string {
    return `${service.nom} - ${this.serviceDurationMinutes(service)} min - ${Number(service.prix).toLocaleString('fr-FR')} FCFA`;
  }

  protected patientSummaryName(): string {
    if (this.appointmentFor() === 'ME') return this.userName();
    return this.normalizeText(this.relativePatient().fullName) || 'Patient à renseigner';
  }

  protected patientSummaryAddress(): string {
    if (this.patientTravelsToDoctor()) {
      return this.doctorInterventionAddressLabel();
    }

    if (this.appointmentFor() === 'ME') {
      return (
        this.appointmentAddressOverride() || this.userAddress() || 'Adresse à ajouter au profil'
      );
    }
    return this.normalizeText(this.relativePatient().address) || 'Adresse du proche à renseigner';
  }

  protected selectedServiceSummary(): string {
    const service = this.selectedService();
    if (!service) return 'Sélectionnez un motif de consultation…';
    return `${service.nom} - ${this.serviceDurationMinutes(service)} min`;
  }

  protected stepStatus(step: BookingStep): 'active' | 'done' | 'pending' {
    if (this.activeStep() === step) return 'active';
    if (step === 'PERSONAL' && this.activeStep() === 'RESERVATION') return 'done';
    return 'pending';
  }

  private validatePersonalStep(): boolean {
    const errors = this.collectPersonalStepErrors();

    this.fieldErrors.set(errors);
    return Object.keys(errors).length === 0;
  }

  private collectPersonalStepErrors(): Partial<Record<PatientFormField, string>> {
    const errors: Partial<Record<PatientFormField, string>> = {};

    if (!this.selectedService()) {
      errors.service = 'Choisissez le motif de consultation avant de continuer.';
    }

    if (this.isLoadingSlots()) {
      errors.schedule = 'Patientez pendant le chargement des heures disponibles.';
    } else if (!this.selectedDateTime()) {
      errors.schedule = 'Choisissez une date et une heure disponibles avant de continuer.';
    } else if (new Date(this.selectedDateTime() || '').getTime() <= Date.now()) {
      errors.schedule = 'Choisissez un créneau futur pour ce rendez-vous.';
    }

    if (this.appointmentFor() === 'ME') {
      const address = this.consultationType() === 'TELECONSULTATION'
        ? 'Téléconsultation en ligne'
        : this.patientTravelsToDoctor()
        ? this.normalizeText(this.doctorInterventionAddress())
        : this.normalizeText(this.appointmentAddressOverride() || this.userAddress());

      if (this.consultationType() !== 'TELECONSULTATION' && !this.patientTravelsToDoctor() && address.length < 5) {
        errors.selfAddress = 'Ajoutez une adresse complète avant de continuer.';
      }

      if (this.consultationType() !== 'TELECONSULTATION' && this.patientTravelsToDoctor() && address.length < 5) {
        errors.selfAddress = 'Adresse du cabinet non renseignée par ce médecin.';
      }

      return errors;
    }

    const validation = this.validateRelativePatient(false);
    if (!validation.valid) {
      Object.assign(errors, validation.errors);
    }

    return errors;
  }

  private loadPage(): void {
    const profileId = this.route.snapshot.paramMap.get('id');
    if (!profileId) {
      this.errorMessage.set('Médecin introuvable.');
      this.isLoading.set(false);
      return;
    }

    this.servicesService
      .getProviderProfileDetail(profileId)
      .pipe(
        switchMap((detail) =>
          forkJoin({
            detail: of(detail),
            user: this.authSession.hasAuthenticatedSession()
              ? this.authService.myUserProfile().pipe(catchError(() => of(null)))
              : of(null),
          }),
        ),
        finalize(() => this.isLoading.set(false)),
      )
      .subscribe({
        next: ({ detail, user }) => {
          this.detail.set(detail);
          this.user.set(user);
          const days = this.buildCalendarDays(21);
          this.calendarDays.set(days);
          const todayIso = this.toIsoDate(new Date());
          this.selectedDateIso.set(
            days.find((day) => day.isoDate === todayIso)?.isoDate ?? days[0]?.isoDate ?? '',
          );
          this.startAvailabilityRealtime(detail.profile.id);
          this.loadAvailabilityForSelectedDate();
        },
        error: (error) =>
          this.errorMessage.set(getHttpErrorMessage(error, 'Impossible de charger ce médecin.')),
      });
  }

  private startAvailabilityRealtime(profileId: string): void {
    this.availabilityRealtimeSubscription?.unsubscribe();
    this.availabilityRealtime.stopWatching(profileId);
    this.availabilityRealtimeSubscription = this.availabilityRealtime
      .watchProfessional(profileId)
      .subscribe((event) => this.handleAvailabilityChanged(event));
  }

  private handleAvailabilityChanged(event: ProfessionalAvailabilityChangedEvent): void {
    const profileId = this.detail()?.profile.id;
    if (!profileId || event.professionalId !== profileId) return;

    if (event.reason === 'service') {
      this.refreshDoctorDetailAndSlots(profileId);
      return;
    }

    this.loadAvailabilityForSelectedDate();
  }

  private refreshDoctorDetailAndSlots(profileId: string): void {
    this.servicesService.getProviderProfileDetail(profileId).subscribe({
      next: (detail) => {
        this.detail.set(detail);
        if (!detail.services.some((service) => service.id === this.selectedServiceId())) {
          this.selectedServiceId.set('');
          this.selectedDateTime.set(null);
        }
        this.loadAvailabilityForSelectedDate();
      },
      error: () => this.loadAvailabilityForSelectedDate(),
    });
  }

  private loadAvailabilityForSelectedDate(): void {
    const detail = this.detail();
    const service = this.selectedService();
    const selectedDate = this.selectedDateIso();
    if (!detail || !selectedDate) {
      this.selectedDateSlots.set([]);
      return;
    }

    if (!service) {
      this.selectedDateSlots.set([]);
      this.isLoadingSlots.set(false);
      return;
    }

    this.isLoadingSlots.set(true);
    this.proposalService
      .listReservationAvailabilitySlots({
        professionalId: detail.profile.id,
        date: selectedDate,
        dureeMinutes: this.serviceDurationMinutes(service),
      })
      .pipe(finalize(() => this.isLoadingSlots.set(false)))
      .subscribe({
        next: (result) => this.selectedDateSlots.set(result.slots ?? []),
        error: () => {
          this.selectedDateSlots.set([]);
          this.feedback.error('Impossible de charger les créneaux de cette date.');
        },
      });
  }

  private buildCalendarDays(count: number): CalendarDay[] {
    const weekdayFormatter = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
    const monthFormatter = new Intl.DateTimeFormat('fr-FR', { month: 'short' });
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days: CalendarDay[] = [];
    const cursor = new Date(today);
    const mondayOffset = (cursor.getDay() + 6) % 7;
    cursor.setDate(cursor.getDate() - mondayOffset);

    while (days.length < count) {
      const date = new Date(cursor);
      date.setHours(0, 0, 0, 0);
      days.push({
        date,
        isoDate: this.toIsoDate(date),
        weekdayLabel: weekdayFormatter.format(date).replace('.', ''),
        dayNumber: date.getDate().toString().padStart(2, '0'),
        monthLabel: monthFormatter.format(date).replace('.', ''),
        isToday: date.getTime() === today.getTime(),
        isPast: date.getTime() < today.getTime(),
      });
      cursor.setDate(cursor.getDate() + 1);
    }

    return days;
  }

  private buildPatientDraft(): { adresseClient: string; notes: string } | null {
    if (this.appointmentFor() === 'ME') {
      const address = this.consultationType() === 'TELECONSULTATION'
        ? 'Téléconsultation en ligne'
        : this.patientTravelsToDoctor()
        ? this.normalizeText(this.doctorInterventionAddress())
        : this.normalizeText(this.appointmentAddressOverride() || this.userAddress());
      const errors: Partial<Record<PatientFormField | 'selfAddress' | 'selfPhone', string>> = {};
      const phoneNumber = normalizeSenegalPhoneNumber(this.appointmentPhoneValue());

      if (address.length < 5) {
        errors.selfAddress = 'Ajoutez une adresse complète pour le rendez-vous.';
      }

      if (Object.keys(errors).length > 0) {
        this.fieldErrors.set(errors);
        return null;
      }

      this.fieldErrors.set({});
      return {
        adresseClient: address,
        notes: this.limitNotes(
          [
            'Rendez-vous médical pris depuis l’espace médecine.',
            `Patient: ${this.userName()}.`,
            phoneNumber ? `Téléphone: ${phoneNumber}.` : '',
            this.patientTravelsToDoctor() ? 'Lieu: cabinet du médecin.' : this.formatLocationNote(),
          ]
            .filter(Boolean)
            .join(' '),
        ),
      };
    }

    const validation = this.validateRelativePatient();
    if (!validation.valid) {
      this.fieldErrors.set(validation.errors);
      return null;
    }

    this.fieldErrors.set({});
    const patient = validation.patient;
    const address = this.consultationType() === 'TELECONSULTATION'
      ? 'Téléconsultation en ligne'
      : this.patientTravelsToDoctor()
      ? this.normalizeText(this.doctorInterventionAddress())
      : patient.address;

    if (this.consultationType() !== 'TELECONSULTATION' && address.length < 5) {
      this.fieldErrors.set({ address: 'Adresse du cabinet non renseignée par ce médecin.' });
      return null;
    }

    return {
      adresseClient: address,
      notes: this.limitNotes(
        [
          'Rendez-vous médical pris pour un proche depuis l’espace médecine.',
          `Patient: ${patient.fullName}.`,
          `Lien: ${patient.relationship}.`,
          patient.phoneNumber ? `Téléphone: ${patient.phoneNumber}.` : '',
          this.patientTravelsToDoctor() ? 'Lieu: cabinet du médecin.' : this.formatLocationNote(),
          patient.notes ? `Notes patient: ${patient.notes}.` : '',
        ]
          .filter(Boolean)
          .join(' '),
      ),
    };
  }

  private validateRelativePatient(
    includeErrors = true,
  ):
    | { valid: true; patient: Required<RelativePatientForm> }
    | { valid: false; errors: Partial<Record<PatientFormField, string>> } {
    const raw = this.relativePatient();
    const patient = {
      fullName: this.normalizeText(raw.fullName),
      phoneNumber: normalizeSenegalPhoneNumber(raw.phoneNumber || this.userPhoneNumber()),
      relationship: this.normalizeText(raw.relationship),
      address: this.normalizeText(raw.address),
      notes: this.normalizeText(raw.notes),
    };
    const errors: Partial<Record<PatientFormField, string>> = {};

    if (patient.fullName.length < 2) {
      errors.fullName = 'Saisissez le nom complet du patient.';
    }

    if (patient.relationship.length < 2) {
      errors.relationship = 'Précisez le lien avec le patient.';
    }

    if (this.consultationType() !== 'TELECONSULTATION' && this.doctorTravelsToPatient() && patient.address.length < 5) {
      errors.address = 'Saisissez une adresse complète pour le rendez-vous.';
    }

    if (patient.notes.length > 500) {
      errors.notes = 'Les notes patient ne doivent pas dépasser 500 caractères.';
    }

    if (Object.keys(errors).length > 0) {
      if (includeErrors) this.fieldErrors.set(errors);
      return { valid: false, errors };
    }

    return {
      valid: true,
      patient,
    };
  }

  private normalizeText(value: string): string {
    return value.trim().replace(/\s+/g, ' ');
  }

  private serviceDurationMinutes(service: BackendProfessionalDetailService): number {
    const duration = Number(service.dureeMinutes);
    if (!Number.isInteger(duration) || duration < 5) return 5;
    return Math.min(duration, 1440);
  }

  private initials(name: string): string {
    return userInitials(name, 'JD');
  }

  private limitNotes(value: string): string {
    return value.length <= 1000 ? value : value.slice(0, 997).trimEnd() + '…';
  }

  private formatLocationNote(): string {
    const location = this.appointmentLocation();
    if (!location) return '';

    const accuracy =
      location.accuracyMeters === null
        ? ''
        : ` Précision GPS: ${Math.round(location.accuracyMeters)} mètres.`;
    return `Adresse sélectionnée (${location.source}): ${location.label}.${accuracy} Coordonnées exactes conservées pour le trajet.`;
  }

  private async resolveAddressLabelFromCoordinates(
    latitude: number,
    longitude: number,
    fallbackLabel: string,
  ): Promise<string> {
    try {
      const result = await firstValueFrom(this.mapsApi.reverseGeocode({ latitude, longitude }));
      return result?.formattedAddress || fallbackLabel;
    } catch {
      return fallbackLabel;
    }
  }

  private async applyGpsPosition(position: GeolocationPosition): Promise<void> {
    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;
    const accuracyMeters = this.normalizeAccuracy(position.coords.accuracy);

    if (accuracyMeters > MAX_ACCEPTED_GPS_ACCURACY_METERS) {
      this.isLocatingAddress.set(false);
      this.feedback.error(
        `Position encore trop imprécise (${Math.round(accuracyMeters)} m). Activez le GPS précis de votre appareil puis réessayez.`,
      );
      return;
    }

    const fallbackLabel = 'Position précise sélectionnée, Dakar, Sénégal';
    const label = this.humanMapAddressLabel(
      await this.resolveAddressLabelFromCoordinates(latitude, longitude, fallbackLabel),
    );
    this.isLocatingAddress.set(false);

    if (this.appointmentFor() === 'ME') {
      this.appointmentAddressOverride.set(label);
    } else {
      this.updateRelativePatient('address', label);
    }

    this.appointmentLocation.set({
      label,
      latitude,
      longitude,
      accuracyMeters: Number.isFinite(accuracyMeters) ? accuracyMeters : null,
      source: 'GPS',
    });

    this.feedback.success('Position exacte ajoutée au rendez-vous.');
  }

  private normalizeAccuracy(value: number | null | undefined): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
  }

  private humanMapAddressLabel(value: string): string {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .join(', ');
  }

  private toIsoDate(date: Date): string {
    return `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date
      .getDate()
      .toString()
      .padStart(2, '0')}`;
  }

  private formatFullDate(date: Date): string {
    return new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
      .format(date)
      .replace(/^\p{L}/u, (letter) => letter.toUpperCase());
  }
}
