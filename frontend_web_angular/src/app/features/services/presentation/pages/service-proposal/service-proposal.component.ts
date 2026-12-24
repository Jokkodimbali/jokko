import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { Subscription, catchError, forkJoin, of } from 'rxjs';
import { AuthSessionService } from '../../../../../core/auth/auth-session.service';
import { AppFeedbackService } from '../../../../../core/feedback/app-feedback.service';
import { SenegalGeolocationService } from '../../../../../core/location/senegal-geolocation.service';
import { SessionPresenceService } from '../../../../../core/presence/session-presence.service';
import { getHttpErrorMessage } from '../../../../../core/http/api-response.utils';
import { BackNavigationService } from '../../../../../core/navigation/back-navigation.service';
import { MapCoordinate } from '../../../../../shared/maps/map.models';
import { MapsApiService } from '../../../../../shared/maps/maps-api.service';
import { safeInternalUrl } from '../../../../../shared/utils/safe-internal-url';
import { userInitials } from '../../../../../shared/utils/user-initials';
import { AppStarRatingComponent } from '../../../../../shared/ui/app-star-rating/app-star-rating.component';
import { AppPresenceStatusComponent } from '../../../../../shared/ui/app-presence-status/app-presence-status.component';
import { AppPresenceDotComponent } from '../../../../../shared/ui/app-presence-dot/app-presence-dot.component';
import { MaterialQuoteSummaryCardComponent } from '../../../../../shared/ui/material-quote-summary-card/material-quote-summary-card.component';
import { MaterialQuoteFormComponent } from '../../../../../shared/ui/material-quote-form/material-quote-form.component';
import {
  AppointmentTrackingStepperComponent,
  appointmentJourneyProgress,
  appointmentJourneySteps,
} from '../../../../appointments/presentation/components/appointment-tracking-stepper/appointment-tracking-stepper.component';
import { AuthService } from '../../../../auth/data-access/auth.service';
import { MessagesService } from '../../../../messages/data-access/messages.service';
import { ReservationsRealtimeService } from '../../../../appointments/data-access/reservations-realtime.service';
import {
  AvailabilityRealtimeService,
  ProfessionalAvailabilityChangedEvent,
} from '../../../data-access/availability-realtime.service';
import {
  NegotiationRealtimeEvent,
  NegotiationsRealtimeService,
} from '../../../data-access/negotiations-realtime.service';
import {
  CreateReservationFromNegotiationPayload,
  NegotiationView,
  MaterialQuoteView,
  ProposalReservationStatus,
  ReservationAvailabilitySlotView,
  ReservationAvailabilityView,
  ServiceProposalService,
} from '../../../data-access/service-proposal.service';
import { ServicesService } from '../../../data-access/services.service';
import {
  BackendProfessionalDetailService,
  ProfessionalVehicleType,
  ProviderProfileDetail,
  ServiceTravelMode,
} from '../../../domain/models/services.models';
import {
  ProposalDetailsModal,
  ServiceProposalDetailsModalComponent,
} from '../../components/service-proposal-details-modal/service-proposal-details-modal.component';
import { ServiceProposalFormatService } from './service-proposal-format.service';
import {
  MaterialQuoteAuthor,
  MaterialQuoteDraft,
  MaterialQuoteEntry,
  ServiceProposalMaterialQuoteService,
} from './service-proposal-material-quote.service';
import {
  ParcelContactDraft,
  ParcelDraft,
  ServiceProposalParcelService,
} from './service-proposal-parcel.service';
import { AppointmentsService } from '../../../../appointments/data-access/appointments.service';
import { ServiceProposalPricingViewService } from './service-proposal-pricing-view.service';
import {
  PaymentMethod,
  ReservationDraft,
  ServiceProposalReservationBuilderService,
} from './service-proposal-reservation-builder.service';
import { ServiceProposalStateService } from './service-proposal-state.service';
import { ServiceProposalUiService } from './service-proposal-ui.service';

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

const TRAVEL_MODE_IMAGES: Record<ServiceTravelMode, string> = {
  CLIENT_SE_DEPLACE: '/mode travel/le_client_se_deplace-removebg-preview.png',
  PRESTATAIRE_SE_DEPLACE: '/mode travel/le_prestataire_se_deplace-removebg-preview.png',
  TRANSPORT_COLIS: '/mode travel/livraisonde_colis-removebg-preview.png',
};

type ClientBookingStep = 'DETAILS' | 'PRICE';
type ClientDetailsField =
  | 'service'
  | 'schedule'
  | 'address'
  | 'availability'
  | 'parcels'
  | 'pickupAddress'
  | 'pickupContact'
  | 'dropoffAddress'
  | 'dropoffContact';

interface AddressSuggestion {
  id: string;
  label: string;
  detail: string;
  latitude: number | null;
  longitude: number | null;
  source: 'GOOGLE_PLACES' | 'OPENSTREETMAP';
}

interface ServiceProposalClientDraft {
  selectedServiceId: string;
  customServiceName: string;
  selectedPayment: PaymentMethod;
  appointmentDate: string;
  address: string;
  clientBookingStep: ClientBookingStep;
  parcelDeliveryType: string;
  parcelNote: string;
  parcelPickupAddress: string;
  parcelDropoffAddress: string;
  parcelPickupContact: ParcelContactDraft;
  parcelDropoffContact: ParcelContactDraft;
  parcels: ParcelDraft[];
  offerAmount: number;
  customOfferTouched: boolean;
  selectedOfferStep: number;
}

interface AcceptedReservationConfirmation {
  reservationId: string;
  proposal: NegotiationView;
  dateHeure: string;
  adresseClient: string;
  dureeMinutes: number;
}

@Component({
  selector: 'app-service-proposal',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    LucideAngularModule,
    AppStarRatingComponent,
    AppPresenceStatusComponent,
    AppPresenceDotComponent,
    AppointmentTrackingStepperComponent,
    MaterialQuoteSummaryCardComponent,
    MaterialQuoteFormComponent,
    ServiceProposalDetailsModalComponent,
  ],
  templateUrl: './service-proposal.component.html',
  styleUrls: [
    './service-proposal.component.scss',
    './service-proposal-parcel.component.scss',
    './service-proposal-provider-mode.component.scss',
    './service-proposal-negotiation-state.component.scss',
    './service-proposal-responsive.component.scss',
  ],
})
export class ServiceProposalComponent implements OnDestroy, OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly servicesService = inject(ServicesService);
  private readonly presence = inject(SessionPresenceService);
  private readonly proposalService = inject(ServiceProposalService);
  private readonly availabilityRealtime = inject(AvailabilityRealtimeService);
  private readonly negotiationsRealtime = inject(NegotiationsRealtimeService);
  private readonly reservationsRealtime = inject(ReservationsRealtimeService);
  private readonly authService = inject(AuthService);
  private readonly messagesService = inject(MessagesService);
  private readonly feedback = inject(AppFeedbackService);
  private readonly geolocation = inject(SenegalGeolocationService);
  private readonly authSession = inject(AuthSessionService);
  private readonly backNavigation = inject(BackNavigationService);
  private readonly mapsApi = inject(MapsApiService);
  private readonly formatter = inject(ServiceProposalFormatService);
  private readonly materialQuoteMapper = inject(ServiceProposalMaterialQuoteService);
  private readonly parcelService = inject(ServiceProposalParcelService);
  private readonly appointmentsService = inject(AppointmentsService);
  private readonly reservationBuilder = inject(ServiceProposalReservationBuilderService);
  private readonly proposalState = inject(ServiceProposalStateService);
  private readonly proposalUi = inject(ServiceProposalUiService);
  private readonly pricingView = inject(ServiceProposalPricingViewService);

  protected readonly detail = signal<ProviderProfileDetail | null>(null);
  protected readonly isLoading = signal(true);
  protected readonly isSubmitting = signal(false);
  protected readonly isCheckingAvailability = signal(false);
  protected readonly isLoadingAvailabilitySlots = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly availabilityStatus = signal<ReservationAvailabilityView | null>(null);
  protected readonly availabilitySlots = signal<ReservationAvailabilitySlotView[]>([]);
  protected readonly pendingProposal = signal<NegotiationView | null>(null);
  protected readonly isProviderProposalSubmitting = signal(false);
  protected readonly isProviderOfferDirty = signal(false);
  protected readonly acceptedConfirmation = signal<AcceptedReservationConfirmation | null>(null);
  protected readonly linkedReservationStatus = signal<ProposalReservationStatus | null>(null);
  protected readonly journeyStep = computed<1 | 2 | 3 | 4>(() => {
    const status = this.linkedReservationStatus();
    if (status === 'CONFIRMEE') return 2;
    if (status === 'PAYEE_SEQUESTRE') return 3;
    if (
      status === 'EN_COURS' ||
      status === 'TERMINEE' ||
      status === 'NO_SHOW' ||
      status === 'LITIGE'
    ) {
      return 4;
    }
    return 1;
  });
  protected readonly journeySteps = computed(() =>
    appointmentJourneySteps(
      this.journeyStep(),
      this.isParcelDeliveryService() ? 'Suivi du colis' : undefined,
    ),
  );
  /** Prefills the sender or recipient when it is the person booking. */
  protected readonly selfContact = computed(() => {
    const user = this.authSession.currentUser();
    return user?.name && user.phoneNumber ? { name: user.name, phone: user.phoneNumber } : null;
  });
  protected readonly journeyProgress = computed(() =>
    appointmentJourneyProgress(this.journeyStep()),
  );
  protected readonly linkedReservationCancellationReason = signal<string | null>(null);
  protected readonly proposalAction = signal<'cancel' | 'refuse' | null>(null);
  protected readonly isRespondingToCounterOffer = signal(false);
  protected readonly addressSuggestions = signal<AddressSuggestion[]>([]);
  protected readonly isLoadingAddressSuggestions = signal(false);
  protected readonly isAddressSuggestionsOpen = signal(false);
  protected readonly isLocatingAddress = signal(false);
  protected readonly activeDetailsModal = signal<ProposalDetailsModal | null>(null);
  protected readonly clientBookingStep = signal<ClientBookingStep>('DETAILS');
  protected readonly clientDetailsErrors = signal<Partial<Record<ClientDetailsField, string>>>({});
  protected readonly clientBookingDetailsExpanded = signal(false);
  protected readonly materialQuoteExpanded = signal(false);
  protected readonly isMaterialQuoteFormOpen = signal(false);
  protected readonly materialQuoteEntries = signal<MaterialQuoteEntry[]>([]);
  protected readonly isMaterialQuotesLoading = signal(false);
  private readonly materialQuotesLoadedFor = signal<string | null>(null);
  private readonly usedParcelNumbers = new Set<string>();
  private proposalRefreshIntervalId: ReturnType<typeof setInterval> | null = null;
  private proposalRealtimeSubscription: Subscription | null = null;
  private reservationRealtimeSubscription: Subscription | null = null;
  private reservationCreationNegotiationId: string | null = null;
  private linkedReservationRefreshIntervalId: ReturnType<typeof setInterval> | null = null;
  private watchedReservationId: string | null = null;
  private parcelPriceRequestId = 0;

  protected readonly profileId = this.route.snapshot.paramMap.get('id') || '';
  protected readonly negotiationId = this.route.snapshot.queryParamMap.get('negotiationId') || '';
  protected readonly isProviderProposalMode =
    this.route.snapshot.queryParamMap.get('mode') === 'prestataire';
  private readonly isNewReservationFlow =
    this.route.snapshot.queryParamMap.get('newReservation') === '1';
  protected readonly selectedServiceId = signal(
    this.route.snapshot.queryParamMap.get('serviceId') || '',
  );
  protected readonly customServiceName = signal('');
  protected readonly selectedPayment = signal<PaymentMethod>('WAVE');

  protected readonly appointmentDate = signal('');
  protected readonly address = signal('');
  protected readonly parcelDeliveryType = signal('');
  protected readonly parcelNote = signal('');
  protected readonly parcelPickupAddress = signal('');
  protected readonly parcelDropoffAddress = signal('');
  protected readonly parcelPickupContact = signal<ParcelContactDraft>({ name: '', phone: '' });
  protected readonly parcelDropoffContact = signal<ParcelContactDraft>({ name: '', phone: '' });
  protected readonly parcelDescriptionExpanded = signal(true);
  protected readonly parcels = signal<ParcelDraft[]>([]);
  protected readonly appointmentAddressCoordinate = signal<MapCoordinate | null>(null);
  private readonly parcelPickupCoordinate = signal<MapCoordinate | null>(null);
  private readonly parcelDropoffCoordinate = signal<MapCoordinate | null>(null);
  protected readonly parcelDistanceMeters = signal<number | null>(null);
  private readonly parcelQuotedAmount = signal(0);
  protected readonly isParcelPriceLoading = signal(false);
  protected readonly parcelPriceError = signal<string | null>(null);
  private readonly clientDefaultAddress = signal('');
  protected readonly offerAmount = signal(0);
  protected readonly customOfferTouched = signal(false);
  protected readonly offerSteps = [100, 250, 500];
  protected readonly selectedOfferStep = signal(250);
  private readonly draftPersistenceReady = signal(false);
  private readonly clientDraftAutosave = effect(() => {
    if (!this.draftPersistenceReady()) {
      return;
    }

    this.persistClientReservationDraft({
      selectedServiceId: this.selectedServiceId(),
      customServiceName: this.customServiceName(),
      selectedPayment: this.selectedPayment(),
      appointmentDate: this.appointmentDate(),
      address: this.address(),
      clientBookingStep: this.clientBookingStep(),
      parcelDeliveryType: this.parcelDeliveryType(),
      parcelNote: this.parcelNote(),
      parcelPickupAddress: this.parcelPickupAddress(),
      parcelDropoffAddress: this.parcelDropoffAddress(),
      parcelPickupContact: this.parcelPickupContact(),
      parcelDropoffContact: this.parcelDropoffContact(),
      parcels: this.parcels(),
      offerAmount: this.offerAmount(),
      customOfferTouched: this.customOfferTouched(),
      selectedOfferStep: this.selectedOfferStep(),
    });
  });
  protected readonly materialQuoteDraft: MaterialQuoteDraft = {
    designation: '',
    unitPrice: null,
    quantity: 1,
    author: 'CLIENT',
  };

  protected readonly paymentOptions = this.proposalUi.paymentOptions;

  protected readonly currentService = computed<BackendProfessionalDetailService | null>(() => {
    const services = this.detail()?.services ?? [];
    const selectedId = this.selectedServiceId();
    return selectedId ? (services.find((service) => service.id === selectedId) ?? null) : null;
  });
  protected readonly customNegotiationService = computed<BackendProfessionalDetailService | null>(
    () => this.resolveCustomNegotiationService(this.currentService()),
  );
  protected readonly providerTravelsToClient = computed(
    () => this.currentService()?.modeDeplacement !== 'CLIENT_SE_DEPLACE',
  );
  protected readonly isParcelDeliveryService = computed(
    () => this.currentService()?.modeDeplacement === 'TRANSPORT_COLIS',
  );
  protected readonly parcelPricePerKm = computed(() => {
    if (!this.isParcelDeliveryService()) return 0;
    const price = Math.trunc(Number(this.currentService()?.prix ?? 0));
    return Number.isFinite(price) && price > 0 ? price : 0;
  });
  protected readonly parcelComputedPrice = computed(() => this.parcelQuotedAmount());
  protected readonly fairServiceAmount = computed(() => {
    if (this.customServiceName()) {
      return 0;
    }

    if (this.isParcelDeliveryService()) {
      return this.parcelComputedPrice();
    }

    return Math.trunc(Number(this.currentService()?.prix ?? 0));
  });
  protected readonly clientTravelsToProvider = computed(() => !this.providerTravelsToClient());
  protected readonly providerInterventionAddress = computed(() => {
    const profile = this.detail()?.profile;
    return (
      this.presence.professionalProfile(profile?.utilisateurId, profile?.id)?.address ||
      this.resolveInitialAddress(this.detail())
    );
  });
  protected readonly providerInterventionAddressLabel = computed(
    () => this.providerInterventionAddress() || 'Adresse du prestataire non renseignée',
  );
  protected readonly appointmentAddressLabel = computed(() =>
    this.isParcelDeliveryService()
      ? 'Arrivée destinataire'
      : this.clientTravelsToProvider()
        ? 'Adresse du prestataire'
        : "Adresse d'intervention",
  );

  protected readonly displayName = computed(() => {
    const profile = this.detail()?.profile;
    return profile?.nomEntreprise || profile?.utilisateur.nom || 'Prestataire';
  });

  protected readonly avatarUrl = computed(() => this.detail()?.profile.utilisateur.urlAvatar || '');

  protected readonly providerInitials = computed(() => userInitials(this.displayName(), 'JD'));
  protected readonly providerVehicleBadge = computed(() => {
    if (this.currentService()?.modeDeplacement !== 'TRANSPORT_COLIS') return null;
    const vehicleType = this.detail()?.profile.typeVehicule;
    return vehicleType ? PROFESSIONAL_VEHICLE_BADGES[vehicleType] : null;
  });
  protected readonly reservationTravelModeLabel = computed(() => {
    const mode = this.currentService()?.modeDeplacement;
    if (mode === 'CLIENT_SE_DEPLACE') return 'Le client se déplace';
    if (mode === 'TRANSPORT_COLIS') return 'Transport de colis';
    return 'Le prestataire se déplace';
  });
  protected readonly reservationTravelModeImageUrl = computed(() => {
    const mode = this.currentService()?.modeDeplacement;
    return mode ? TRAVEL_MODE_IMAGES[mode] : null;
  });
  protected readonly reservationTravelModeBadgeClass = computed(() => {
    const mode = this.currentService()?.modeDeplacement;
    if (mode === 'PRESTATAIRE_SE_DEPLACE') return 'service-proposal__movement-badge--provider';
    if (mode === 'TRANSPORT_COLIS') return 'service-proposal__movement-badge--parcel';
    if (mode === 'CLIENT_SE_DEPLACE') return 'service-proposal__movement-badge--client';
    return 'service-proposal__movement-badge--provider';
  });
  protected readonly proposalClientName = computed(
    () => this.pendingProposal()?.client?.nom || 'Client',
  );
  protected readonly proposalClientInitials = computed(() =>
    userInitials(this.proposalClientName(), 'CL'),
  );
  protected readonly canProviderRespond = computed(
    () => this.pendingProposal()?.statut === 'EN_ATTENTE_PRESTATAIRE',
  );
  protected readonly isProviderWaitingForClient = computed(
    () => this.pendingProposal()?.statut === 'EN_ATTENTE_CLIENT',
  );
  protected readonly isProviderWaitingForReservation = computed(
    () => this.pendingProposal()?.statut === 'ACCEPTEE' && !this.pendingProposal()?.reservationId,
  );
  protected readonly providerBaseOfferAmount = computed(() =>
    this.pricingView.providerBaseOfferAmount({
      proposal: this.pendingProposal(),
      currentService: this.currentService(),
      fairServiceAmount: this.fairServiceAmount(),
    }),
  );
  protected readonly providerBaseOfferLabel = computed(() =>
    this.formatAmount(this.providerBaseOfferAmount()),
  );
  protected readonly providerHasPreviousOffer = computed(() =>
    Boolean(
      this.pendingProposal() && this.latestNegotiationOffer(this.pendingProposal()!, 'PRESTATAIRE'),
    ),
  );
  protected readonly providerCurrentClientOfferLabel = computed(() => {
    const proposal = this.pendingProposal();
    const amount = proposal
      ? (this.latestNegotiationOffer(proposal, 'CLIENT') ??
        proposal.montantCourant ??
        proposal.montantInitial)
      : this.offerAmount();
    return this.formatAmount(amount);
  });
  protected readonly providerCounterDifferenceLabel = computed(() =>
    this.pricingView.counterOfferDifferenceFromLastReceived({
      proposal: this.pendingProposal(),
      offerAmount: this.offerAmount(),
      viewer: 'PRESTATAIRE',
    }),
  );
  protected readonly providerCounterActionLabel = computed(() =>
    this.pricingView.providerCounterActionLabel(this.pendingProposal(), this.offerAmount()),
  );
  protected readonly providerSummaryPriceLabel = computed(() =>
    this.pricingView.providerSummaryPriceLabel(this.pendingProposal()),
  );
  protected readonly providerSummaryAmountLabel = computed(() =>
    this.formatAmount(this.providerBaseOfferAmount()),
  );
  protected readonly parcelDistanceLabel = computed(() => {
    const meters = this.parcelDistanceMeters();
    if (!meters || meters <= 0) return '';
    return `${this.formatDecimal(meters / 1000, 1)} km`;
  });
  protected readonly parcelPricePerKmLabel = computed(() => {
    const price = this.parcelPricePerKm();
    return price > 0 ? `${this.formatAmount(price)} FCFA/km` : '';
  });
              protected readonly materialQuoteTotalLabel = computed(() => {
    const total = this.materialQuoteEntries()
      .filter((item) => item.status !== 'REFUSE')
      .reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    return `${this.formatAmount(total)} FCFA`;
  });
  protected readonly materialQuoteVisibleCount = computed(
    () => this.materialQuoteEntries().filter((entry) => entry.status !== 'REFUSE').length,
  );
  protected readonly materialQuoteCountLabel = computed(() => {
    const count = this.materialQuoteVisibleCount();
    return `${count} ${count > 1 ? 'articles' : 'article'}`;
  });
  protected readonly materialQuoteAuthorLabel = computed(
    () => `${this.displayName().toUpperCase()} PROPOSÉ :`,
  );
  protected readonly canShowMaterialQuotePanel = computed(() => !this.isParcelDeliveryService());
  protected readonly canCurrentUserCreateMaterialQuote = computed(
    () => this.isProviderProposalMode && this.canShowMaterialQuotePanel(),
  );
  protected readonly hasBlockingMaterialQuote = computed(() => {
    return false;
  });
  protected readonly durationMinutes = computed(() =>
    this.serviceDurationMinutes(this.currentService()),
  );
  protected readonly pauseMinutes = computed(() => this.servicePauseMinutes(this.currentService()));
  protected readonly isMaterialQuoteStateReady = computed(() => {
    if (!this.canShowMaterialQuotePanel()) return true;
    const proposalId = this.pendingProposal()?.id;
    return !proposalId || this.materialQuotesLoadedFor() === proposalId;
  });
  protected readonly canCurrentUserRespondToMaterialQuote = computed(
    () => !this.isProviderProposalMode,
  );
  protected readonly providerProposalFinalized = computed(() => {
    const proposal = this.pendingProposal();
    if (!proposal) return null;
    if (this.isLinkedReservationCancelled()) return null;
    return proposal.reservationId || proposal.statut === 'CONVERTIE_EN_RESERVATION'
      ? proposal
      : null;
  });
  protected readonly closedProposal = computed(() => {
    const proposal = this.pendingProposal();
    return proposal &&
      (this.proposalState.isNegotiationClosed(proposal) || this.isLinkedReservationCancelled())
      ? proposal
      : null;
  });
  protected readonly closedNegotiationTitleLabel = computed(() => {
    const proposal = this.closedProposal();
    return proposal ? this.closedNegotiationTitle(proposal) : '';
  });
  protected readonly closedMessageActionLabel = computed(() =>
    this.isProviderProposalMode ? 'Message au client' : 'Message au prestataire',
  );
  protected readonly confirmedReservationProposal = computed(
    () => this.acceptedConfirmation()?.proposal ?? this.providerProposalFinalized(),
  );
  protected readonly confirmedReservationId = computed(
    () =>
      this.acceptedConfirmation()?.reservationId ??
      this.providerProposalFinalized()?.reservationId ??
      null,
  );
  protected readonly canSourceConfirmedMaterials = computed(
    () =>
      !this.isProviderProposalMode &&
      Boolean(this.confirmedReservationId()) &&
      this.materialQuoteEntries().some((entry) => entry.status !== 'REFUSE'),
  );
  protected readonly confirmedReservationServiceLabel = computed(
    () =>
      this.reservationBuilder.extractRequestedServiceName(this.confirmedReservationProposal()) ||
      this.customServiceName() ||
      this.confirmedReservationProposal()?.service?.nom ||
      this.currentService()?.nom ||
      this.categoryLabel(),
  );
  protected readonly confirmedReservationAmountLabel = computed(() =>
    this.formatAmount(
      this.confirmedReservationProposal()?.montantAccepte ??
        this.confirmedReservationProposal()?.montantCourant ??
        this.offerAmount(),
    ),
  );
  protected readonly confirmedReservationDateLabel = computed(() => {
    const date =
      this.acceptedConfirmation()?.dateHeure ||
      this.confirmedReservationProposal()?.dateHeureProposee ||
      this.appointmentDate();
    return date ? this.formatAcceptedDate(date) : this.formattedDate();
  });
  protected readonly confirmedReservationTimeLabel = computed(() => {
    const date =
      this.acceptedConfirmation()?.dateHeure ||
      this.confirmedReservationProposal()?.dateHeureProposee ||
      this.appointmentDate();
    return date ? this.formatAcceptedTime(date) : this.formattedTime();
  });
  protected readonly confirmedReservationAddressLabel = computed(
    () =>
      this.acceptedConfirmation()?.adresseClient ||
      this.confirmedReservationProposal()?.adresseClientProposee ||
      this.shortAddress(),
  );
  protected readonly confirmedCounterpartName = computed(() =>
    this.isProviderProposalMode ? this.proposalClientName() : this.displayName(),
  );
  protected readonly confirmedCounterpartRole = computed(() =>
    this.isProviderProposalMode ? 'Client' : 'Prestataire',
  );
  protected readonly confirmedCounterpartSubtitle = computed(() =>
    this.isProviderProposalMode ? 'Réservation acceptée' : this.confirmedReservationServiceLabel(),
  );
  protected readonly confirmedCounterpartAvatarUrl = computed(() =>
    this.isProviderProposalMode
      ? this.confirmedReservationProposal()?.client?.urlAvatar || ''
      : this.avatarUrl(),
  );
  protected readonly confirmedCounterpartInitials = computed(() =>
    userInitials(this.confirmedCounterpartName(), this.isProviderProposalMode ? 'CL' : 'JD'),
  );
  protected readonly confirmedCounterpartMeta = computed(() =>
    this.isProviderProposalMode
      ? 'Prix accepté'
      : `${this.confirmedCounterpartSubtitle()} · ★ ${this.ratingLabel()}`,
  );

  protected readonly categoryLabel = computed(
    () => this.customServiceName() || this.currentService()?.nom || 'Sélectionnez un motif…',
  );
  protected readonly isFixedPriceService = computed(
    () => !this.customServiceName() && this.currentService()?.typePrix === 'FIXE',
  );
  protected readonly pageTitle = computed(() =>
    this.isFixedPriceService()
      ? 'Confirmez votre rendez-vous'
      : 'Proposez un prix et choisissez votre rendez-vous',
  );
  protected readonly priceSectionTitle = computed(() =>
    this.proposalUi.priceSectionTitle(this.isFixedPriceService()),
  );
  protected readonly offerFieldLabel = computed(() =>
    this.proposalUi.offerFieldLabel(this.isFixedPriceService()),
  );
  protected readonly summaryPriceLabel = computed(() =>
    this.proposalUi.summaryPriceLabel(this.isFixedPriceService()),
  );
  protected readonly checkoutTotalLabel = computed(() =>
    this.proposalUi.checkoutTotalLabel(this.isFixedPriceService()),
  );
  protected readonly canGoToClientPriceStep = computed(
    () => Object.keys(this.collectClientDetailsErrors(false)).length === 0,
  );
  protected readonly submitButtonLabel = computed(() => {
    return this.proposalUi.submitButtonLabel({
      isSubmitting: this.isSubmitting(),
      hasCustomServiceName: Boolean(this.customServiceName()),
      isFixedPriceService: this.isFixedPriceService(),
      isOfferAdjusted: this.isOfferAdjusted(),
    });
  });
  protected readonly submitButtonVisualLabel = computed(() =>
    this.proposalUi.submitButtonVisualLabel({
      isSubmitting: this.isSubmitting(),
      submitButtonLabel: this.submitButtonLabel(),
      hasCustomServiceName: Boolean(this.customServiceName()),
      isOfferAdjusted: this.isOfferAdjusted(),
    }),
  );

  protected readonly ratingLabel = computed(() => {
    return this.proposalUi.ratingLabel(this.detail());
  });

  protected readonly formattedDate = computed(() => {
    return this.proposalUi.formattedDate(this.appointmentDate());
  });

  protected readonly formattedTime = computed(() => {
    return this.proposalUi.formattedTime(this.appointmentDate());
  });

  protected readonly initialPriceLabel = computed(() => {
    const price = this.fairServiceAmount();
    return price > 0 ? `${this.formatAmount(price)} FCFA` : 'A définir';
  });

  protected readonly offerDifferenceLabel = computed(() =>
    this.pricingView.offerDifferenceLabel({
      servicePrice: this.fairServiceAmount(),
      offerAmount: this.offerAmount(),
      hasCustomServiceName: Boolean(this.customServiceName()),
    }),
  );
  protected readonly isOfferAdjusted = computed(() => {
    if (this.isFixedPriceService()) {
      return false;
    }

    if (this.customServiceName()) {
      return Math.trunc(Number(this.offerAmount())) > 0;
    }

    const servicePrice = Math.trunc(Number(this.fairServiceAmount()));
    const offer = Math.trunc(Number(this.offerAmount()));
    return servicePrice > 0 && offer > 0 && servicePrice !== offer;
  });
  protected readonly offerDifferenceIcon = computed(() =>
    this.pricingView.offerDifferenceIcon(this.fairServiceAmount(), this.offerAmount()),
  );
  protected readonly offerEquityLabel = computed(() =>
    this.pricingView.offerEquityLabel({
      hasCustomServiceName: Boolean(this.customServiceName()),
      isFixedPriceService: this.isFixedPriceService(),
    }),
  );

  protected equityDirectionLabel(label: string | null | undefined): '+' | '-' | '' {
    const value = (label || '').trim().toLowerCase();

    if (value.startsWith('-')) {
      return '-';
    }

    if (value.startsWith('+')) {
      return '+';
    }

    if (value.includes('moins') || value.includes('moins cher')) {
      return '-';
    }

    if (value.includes('plus')) {
      return '+';
    }

    return '';
  }

  protected equityDirectionIcon(label: string | null | undefined): 'arrow-up' | 'arrow-down' | '' {
    const direction = this.equityDirectionLabel(label);

    if (direction === '+') {
      return 'arrow-up';
    }

    if (direction === '-') {
      return 'arrow-down';
    }

    return '';
  }

  protected equityTextWithoutDirection(label: string | null | undefined): string {
    return (label || 'Prix équitable du service').trim().replace(/^[+-]\s*/, '');
  }

  protected readonly bookingHeading = computed(() =>
    (this.negotiationId || this.pendingProposal()) && !this.providerProposalFinalized()
      ? 'Négociation'
      : 'Réservation finale',
  );

  protected shortOfferName(name: string | null | undefined): string {
    return (name || '').trim().split(/\s+/)[0] || 'prestataire';
  }

  protected readonly shortAddress = computed(() =>
    this.truncate(
      this.isParcelDeliveryService()
        ? this.parcelDropoffAddress()
        : this.clientTravelsToProvider()
          ? this.providerInterventionAddressLabel()
          : this.address(),
      28,
    ),
  );
  protected readonly hasCustomOfferAmount = computed(
    () =>
      !this.customServiceName() ||
      (this.customOfferTouched() && Math.trunc(Number(this.offerAmount())) >= 500),
  );
  protected readonly formattedOffer = computed(() =>
    !this.isProviderProposalMode && this.customServiceName() && !this.customOfferTouched()
      ? ''
      : this.formatAmount(this.offerAmount()),
  );
  protected readonly pendingOfferAmountLabel = computed(() => {
    const proposal = this.pendingProposal();
    return this.formatAmount(proposal?.montantCourant ?? this.offerAmount());
  });
  protected readonly hasProviderCounterOffer = computed(
    () => this.pendingProposal()?.statut === 'EN_ATTENTE_CLIENT',
  );
  protected readonly clientLatestOfferAmountLabel = computed(() =>
    this.formatAmount(this.clientLatestOfferAmount()),
  );
  protected readonly providerCounterAmountLabel = computed(() =>
    this.formatAmount(this.pendingProposal()?.montantCourant ?? this.offerAmount()),
  );
  protected readonly counterDifferenceLabel = computed(() =>
    this.pricingView.counterOfferDifferenceFromLastReceived({
      proposal: this.pendingProposal(),
      offerAmount: this.offerAmount(),
      viewer: 'CLIENT',
    }),
  );
  protected readonly counterActionLabel = computed(() =>
    this.pricingView.counterActionLabel(this.pendingProposal(), this.offerAmount()),
  );
  protected readonly minAppointmentDate = computed(() =>
    this.toDateInputValue(new Date(Date.now() + 5 * 60 * 1000)),
  );
  protected readonly appointmentDay = computed(() => this.appointmentDate().slice(0, 10));
  protected readonly minAppointmentDay = computed(() => this.minAppointmentDate().slice(0, 10));
  protected readonly selectedSlotLabel = computed(() => {
    const selectedIso = this.toIsoDateTime(this.appointmentDate());
    const slot = this.availabilitySlots().find((item) => item.dateHeure === selectedIso);
    return slot?.label || 'Heure à choisir';
  });
  protected readonly scheduleLabel = computed(() =>
    this.appointmentDate()
      ? `${this.formattedDate()} à ${this.selectedSlotLabel()}`
      : 'Choisir une date et une heure',
  );
  protected readonly availabilityLabel = computed(() => {
    if (this.isLoadingAvailabilitySlots()) {
      return 'Chargement des heures du prestataire…';
    }

    if (this.isCheckingAvailability()) {
      return 'Vérification du créneau sélectionné…';
    }

    if (!this.appointmentDay()) {
      return 'Choisissez d’abord une date.';
    }

    if (this.availabilitySlots().length === 0) {
      return 'Aucun créneau disponible pour cette date.';
    }

    if (this.appointmentDay() < this.minAppointmentDay()) {
      return 'Cette date est passée. Choisissez un autre jour.';
    }

    if (this.availabilitySlots().every((slot) => !slot.available)) {
      return 'Aucun créneau libre à cette date. Choisissez un autre jour.';
    }

    const status = this.availabilityStatus();
    if (!status) {
      return 'Sélectionnez une heure disponible.';
    }

    return status.available ? 'Créneau disponible pour ce prestataire.' : status.reason;
  });
  protected readonly isAvailabilityValid = computed(
    () => this.availabilityStatus()?.available === true && !this.isCheckingAvailability(),
  );
  private availabilityCheckTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private availabilityRealtimeSubscription: Subscription | null = null;

  ngOnInit(): void {
    this.loadDetail();
  }

  ngOnDestroy(): void {
    if (this.availabilityCheckTimeoutId) {
      clearTimeout(this.availabilityCheckTimeoutId);
    }

    this.stopAvailabilityRealtime();
    this.stopProposalRefresh();
    this.stopLinkedReservationSync();
  }

  protected goBack(): void {
    if (!this.isProviderProposalMode && this.clientBookingStep() === 'PRICE') {
      this.goToClientDetailsStep();
      return;
    }

    const fallback = this.isProviderProposalMode
      ? '/prestataire/espace?section=negotiations'
      : `/services/${this.profileId || this.detail()?.profile.id || ''}`;
    this.backNavigation.back(this.safeReturnUrl(), fallback, {
      preferReturnUrl: this.isProviderProposalMode,
    });
  }

  protected trackByParcelId(_index: number, parcel: ParcelDraft): string {
    return parcel.id;
  }

  protected selectPayment(method: PaymentMethod): void {
    this.selectedPayment.set(method);
  }

  protected readonly offerRangeError = computed(() => {
    const amount = this.offerAmount();
    if (amount <= 0 || (amount >= 500 && amount <= 10_000_000)) return '';
    return 'Le montant doit être entre 500 et 10 000 000 FCFA.';
  });

  protected updateOfferAmount(value: number | string): void {
    const amount = Number(String(value).replace(/[^\d]/g, ''));
    if (this.customServiceName()) {
      this.customOfferTouched.set(String(value).trim().length > 0);
    }
    this.offerAmount.set(Number.isFinite(amount) ? amount : 0);
    if (this.isProviderProposalMode && this.canProviderRespond()) {
      this.isProviderOfferDirty.set(true);
    }
  }

  protected openDetailsModal(modal: ProposalDetailsModal): void {
    if (modal === 'address' && this.clientTravelsToProvider()) {
      this.syncAddressForCurrentTravelMode();
      this.feedback.info(
        'Cette adresse est celle renseignée par le prestataire dans ses paramètres.',
      );
      return;
    }

    this.activeDetailsModal.set(modal);
  }

  protected activeModalAddress(): string {
    const modal = this.activeDetailsModal();
    if (modal === 'parcelPickup') return this.parcelPickupAddress();
    if (modal === 'parcelDropoff') return this.parcelDropoffAddress();
    return this.address();
  }

  protected activeModalContactName(): string {
    const modal = this.activeDetailsModal();
    if (modal === 'parcelPickup') return this.parcelPickupContact().name;
    if (modal === 'parcelDropoff') return this.parcelDropoffContact().name;
    return '';
  }

  protected activeModalContactPhone(): string {
    const modal = this.activeDetailsModal();
    if (modal === 'parcelPickup') return this.parcelPickupContact().phone;
    if (modal === 'parcelDropoff') return this.parcelDropoffContact().phone;
    return '';
  }

  protected closeDetailsModal(): void {
    this.activeDetailsModal.set(null);
    this.isAddressSuggestionsOpen.set(false);
  }

  protected goToClientDetailsStep(): void {
    this.clientBookingStep.set('DETAILS');
  }

  // A fixed price has nothing to negotiate: the details form books directly.
  protected continueClientBooking(): void {
    if (!this.isFixedPriceService()) {
      this.goToClientPriceStep();
      return;
    }
    if (!this.validateClientDetailsStep()) {
      this.feedback.info('Complétez tous les champs avant de réserver.');
      return;
    }
    this.submitProposal();
  }

  protected goToClientPriceStep(): void {
    if (!this.validateClientDetailsStep()) {
      this.feedback.info('Complétez tous les champs de la partie 1 avant de continuer.');
      return;
    }

    this.clientBookingStep.set('PRICE');
  }

  protected toggleClientBookingDetails(): void {
    this.clientBookingDetailsExpanded.update((expanded) => !expanded);
  }

  protected toggleParcelDescription(): void {
    this.parcelDescriptionExpanded.update((expanded) => !expanded);
  }

  protected toggleMaterialQuote(): void {
    this.materialQuoteExpanded.update((expanded) => !expanded);
  }

  protected requestMaterialQuoteItem(): void {
    if (!this.canCurrentUserCreateMaterialQuote()) {
      this.feedback.info('Le devis matériel doit être renseigné par le prestataire.');
      return;
    }
    this.materialQuoteExpanded.set(true);
    this.materialQuoteDraft.author = this.isProviderProposalMode ? 'PRESTATAIRE' : 'CLIENT';
    this.isMaterialQuoteFormOpen.set(true);
  }

  protected closeMaterialQuoteForm(): void {
    this.resetMaterialQuoteDraft();
    this.isMaterialQuoteFormOpen.set(false);
  }

  protected selectMaterialQuoteAuthor(author: MaterialQuoteAuthor): void {
    this.materialQuoteDraft.author = author;
  }

  protected validateMaterialQuoteDraft(): void {
    if (!this.canCurrentUserCreateMaterialQuote()) {
      this.feedback.info('Le devis matériel doit être renseigné par le prestataire.');
      return;
    }
    const designation = this.materialQuoteDraft.designation.trim();
    const unitPrice = 0;
    const quantity = Math.max(1, Math.trunc(Number(this.materialQuoteDraft.quantity)));

    if (!designation) {
      this.feedback.info('Renseignez le nom du matériel.');
      return;
    }

    const proposal = this.pendingProposal();
    if (!proposal?.id) {
      this.materialQuoteEntries.update((items) => [
        ...items,
        this.materialQuoteMapper.toLocalEntry({
          designation,
          unitPrice,
          quantity,
          userId: this.userId(),
          author: this.isProviderProposalMode ? 'PRESTATAIRE' : 'CLIENT',
        }),
      ]);
      this.resetMaterialQuoteDraft();
      this.isMaterialQuoteFormOpen.set(false);
      return;
    }

    this.proposalService
      .createMaterialQuote(proposal.id, { designation, unitPrice, quantity })
      .subscribe({
        next: (quote) => {
          this.materialQuoteEntries.update((items) => [
            ...items,
            this.materialQuoteMapper.toEntry(quote),
          ]);
          this.resetMaterialQuoteDraft();
          this.isMaterialQuoteFormOpen.set(false);
          this.feedback.success('Matériel ajouté au devis.');
        },
        error: (error) => this.handleProposalError(error),
      });
  }

  protected validateMaterialQuoteEntry(entryId: string): void {
    const proposal = this.pendingProposal();
    if (!proposal?.id || entryId.startsWith('local-')) {
      this.materialQuoteEntries.update((items) =>
        items.map((item) =>
          item.id === entryId
            ? { ...item, status: 'VALIDE', clientValidatedAt: new Date().toISOString() }
            : item,
        ),
      );
      return;
    }

    this.proposalService.approveMaterialQuote(proposal.id, entryId).subscribe({
      next: (quote) => this.replaceMaterialQuoteEntry(quote),
      error: (error) => this.handleProposalError(error),
    });
  }

  protected removeMaterialQuoteEntry(entryId: string): void {
    const proposal = this.pendingProposal();
    if (!proposal?.id || entryId.startsWith('local-')) {
      this.materialQuoteEntries.update((items) => items.filter((item) => item.id !== entryId));
      return;
    }

    this.proposalService.rejectMaterialQuote(proposal.id, entryId).subscribe({
      next: (quote) => this.replaceMaterialQuoteEntry(quote),
      error: (error) => this.handleProposalError(error),
    });
  }

  protected canShowMaterialQuoteDecision(entry: MaterialQuoteEntry): boolean {
    return false;
  }

  protected materialQuoteEntryAuthorLabel(entry: MaterialQuoteEntry): string {
    return this.materialQuoteMapper.authorLabel(entry);
  }

  protected materialQuoteDraftAuthorLabel(): string {
    return this.materialQuoteMapper.draftAuthorLabel(this.isProviderProposalMode);
  }

  protected materialQuoteEntryTotalLabel(entry: MaterialQuoteEntry): string {
    return `${this.formatAmount(entry.unitPrice * entry.quantity)} FCFA`;
  }

  protected materialQuoteEntryUnitLabel(entry: MaterialQuoteEntry): string {
    return `${this.formatAmount(entry.unitPrice)} FCFA/u`;
  }

  protected materialQuoteEntryIsValidatedByCurrentUser(entry: MaterialQuoteEntry): boolean {
    return this.materialQuoteMapper.isValidatedByViewer(entry, this.isProviderProposalMode);
  }

  protected materialQuoteEntryStatusLabel(entry: MaterialQuoteEntry): string {
    return this.materialQuoteMapper.statusLabel(entry, this.isProviderProposalMode);
  }

  private resetMaterialQuoteDraft(): void {
    this.materialQuoteDraft.designation = '';
    this.materialQuoteDraft.unitPrice = null;
    this.materialQuoteDraft.quantity = 1;
    this.materialQuoteDraft.author = this.isProviderProposalMode ? 'PRESTATAIRE' : 'CLIENT';
  }

  private replaceMaterialQuoteEntry(quote: MaterialQuoteView): void {
    const entry = this.materialQuoteMapper.toEntry(quote);
    this.materialQuoteEntries.update((items) =>
      items.map((item) => (item.id === entry.id ? entry : item)),
    );
  }

  private loadMaterialQuotes(negotiationId: string): void {
    const isFirstLoadForNegotiation = this.materialQuotesLoadedFor() !== negotiationId;
    if (isFirstLoadForNegotiation) {
      this.isMaterialQuotesLoading.set(true);
      this.materialQuoteEntries.set([]);
    }

    this.proposalService.listMaterialQuotes(negotiationId).subscribe({
      next: (quotes) => {
        if (this.pendingProposal()?.id !== negotiationId) return;

        const serverEntries = quotes.map((quote) => this.materialQuoteMapper.toEntry(quote));
        const serverIds = new Set(serverEntries.map((entry) => entry.id));
        const entriesPendingServerRefresh = this.materialQuoteEntries().filter(
          (entry) => !serverIds.has(entry.id),
        );
        this.materialQuoteEntries.set([...serverEntries, ...entriesPendingServerRefresh]);
        this.materialQuotesLoadedFor.set(negotiationId);
        this.isMaterialQuotesLoading.set(false);
      },
      error: () => {
        this.isMaterialQuotesLoading.set(false);
        this.materialQuotesLoadedFor.set(null);
      },
    });
  }

  private syncLocalMaterialQuotes(negotiationId: string, done: () => void): void {
    const localQuotes = this.materialQuoteEntries().filter((item) => item.id.startsWith('local-'));
    if (localQuotes.length === 0) {
      done();
      return;
    }

    forkJoin(
      localQuotes.map((item) =>
        this.proposalService.createMaterialQuote(negotiationId, {
          designation: item.designation,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
        }),
      ),
    ).subscribe({
      next: (quotes) => {
        this.materialQuoteEntries.set(
          quotes.map((quote) => this.materialQuoteMapper.toEntry(quote)),
        );
        done();
      },
      error: (error) => {
        this.handleProposalError(error);
        done();
      },
    });
  }

  private finalizeMaterialQuotesForReservation(
    proposal: NegotiationView,
    reservationId: string,
  ): void {
    this.proposalService.finalizeMaterialQuotes(proposal.id, reservationId).subscribe({
      next: () => undefined,
      error: (error) => this.handleProposalError(error),
    });
  }

  private userId(): string {
    return this.authSession.currentUser()?.id ?? '';
  }

  protected selectService(serviceId: string): void {
    const service = this.detail()?.services.find((item) => item.id === serviceId);
    if (!service) return;

    this.customServiceName.set('');
    this.customOfferTouched.set(false);
    this.selectedServiceId.set(service.id);
    if (service.modeDeplacement === 'TRANSPORT_COLIS') {
      this.ensureFirstParcel();
      this.offerAmount.set(this.parcelComputedPrice());
      this.refreshParcelDeliveryPriceEstimate();
    } else {
      this.resetParcelDeliveryPricing();
      this.offerAmount.set(service.prix ?? 0);
    }
    this.syncAddressForCurrentTravelMode();
    this.availabilityStatus.set(null);
    this.availabilitySlots.set([]);
    this.clearClientDetailsErrors('service', 'schedule', 'availability');
    this.scheduleAvailabilityCheck();
  }

  protected selectCustomService(name: string): void {
    const normalizedName = name.trim().replace(/\s+/g, ' ');
    if (normalizedName.length < 3 || normalizedName.length > 200) {
      this.feedback.info('Le motif doit contenir entre 3 et 200 caractères.');
      return;
    }

    this.customServiceName.set(normalizedName);
    const supportService = this.resolveCustomNegotiationService(this.currentService());
    if (!supportService) {
      this.customServiceName.set('');
      this.feedback.info(
        'Ce prestataire doit avoir au moins un service négociable disponible pour recevoir une offre personnalisée.',
      );
      return;
    }

    this.selectedServiceId.set(supportService.id);
    this.offerAmount.set(0);
    this.customOfferTouched.set(false);
    this.syncAddressForCurrentTravelMode();
    this.availabilityStatus.set(null);
    this.availabilitySlots.set([]);
    this.clearClientDetailsErrors('service', 'schedule', 'availability');
    this.scheduleAvailabilityCheck();
    this.feedback.success('Le nouveau motif a été ajouté à votre proposition.');
  }

  protected respondToClientProposal(): void {
    const proposal = this.pendingProposal();
    const amount = Math.trunc(Number(this.offerAmount()));
    if (!proposal || !this.canProviderRespond() || this.isProviderProposalSubmitting()) return;

    if (amount === Math.trunc(Number(proposal.montantCourant))) {
      this.acceptClientProposal();
      return;
    }

    this.submitProviderCounterOffer();
  }

  protected submitProviderCounterOffer(): void {
    const proposal = this.pendingProposal();
    const amount = Math.trunc(Number(this.offerAmount()));
    if (!proposal || !this.canProviderRespond() || this.isProviderProposalSubmitting()) return;
    if (!Number.isFinite(amount) || amount < 500 || amount > 10_000_000) {
      this.feedback.info('Renseignez un montant entre 500 et 10 000 000 FCFA.');
      return;
    }
    if (amount === Math.trunc(proposal.montantCourant)) {
      this.feedback.info(
        'La contre-proposition doit être différente du montant proposé par le client.',
      );
      return;
    }

    this.isProviderProposalSubmitting.set(true);
    this.proposalService
      .counterPriceProposal(proposal.id, {
        serviceId: proposal.serviceId,
        proposedAmount: amount,
        message: `Contre-proposition du prestataire: ${this.formatAmount(amount)} FCFA.`,
        dateHeure: proposal.dateHeureProposee || undefined,
        adresseClient: proposal.adresseClientProposee || undefined,
        dureeMinutes: proposal.dureeMinutesProposee || undefined,
      })
      .subscribe({
        next: (updated) => {
          this.applyIncomingProposal(updated, { force: true });
          this.isProviderOfferDirty.set(false);
          this.isProviderProposalSubmitting.set(false);
          this.feedback.success('Votre contre-proposition a été envoyée au client.');
          this.startProposalRefresh(updated.id);
        },
        error: (error) => {
          this.isProviderProposalSubmitting.set(false);
          this.handleProposalError(error);
        },
      });
  }

  protected acceptClientProposal(): void {
    const proposal = this.pendingProposal();
    if (!proposal || !this.canProviderRespond() || this.isProviderProposalSubmitting()) return;

    this.isProviderProposalSubmitting.set(true);
    this.proposalService.acceptPriceProposal(proposal.id).subscribe({
      next: (updated) => {
        this.applyIncomingProposal(updated, { force: true });
        this.isProviderOfferDirty.set(false);
        this.isProviderProposalSubmitting.set(false);
        this.feedback.success('Le prix proposé par le client a été accepté.');
        this.startProposalRefresh(updated.id);
      },
      error: (error) => {
        this.isProviderProposalSubmitting.set(false);
        this.handleProposalError(error);
      },
    });
  }

  protected rejectClientProposal(): void {
    const proposal = this.pendingProposal();
    if (!proposal || !this.canProviderRespond() || this.isProviderProposalSubmitting()) return;

    this.isProviderProposalSubmitting.set(true);
    this.proposalService
      .rejectPriceProposal(proposal.id, 'Négociation annulée par le prestataire.')
      .subscribe({
        next: (updated) => {
          this.applyIncomingProposal(updated, { force: true });
          this.isProviderOfferDirty.set(false);
          this.isProviderProposalSubmitting.set(false);
          this.feedback.success('La négociation a été annulée.');
        },
        error: (error) => {
          this.isProviderProposalSubmitting.set(false);
          this.handleProposalError(error);
        },
      });
  }

  protected selectOfferStep(step: number): void {
    this.selectedOfferStep.set(step);
  }

  protected updateOfferStep(value: number | string): void {
    const step = Math.trunc(Number(value));
    if (!Number.isFinite(step)) {
      return;
    }

    this.selectedOfferStep.set(Math.min(1000, Math.max(100, step)));
  }

  protected decreaseOffer(): void {
    if (this.isFixedPriceService()) {
      return;
    }

    const nextAmount = Math.max(500, Math.trunc(this.offerAmount() - this.selectedOfferStep()));
    this.offerAmount.set(nextAmount);
    if (this.customServiceName()) {
      this.customOfferTouched.set(true);
    }
    if (this.isProviderProposalMode && this.canProviderRespond()) {
      this.isProviderOfferDirty.set(true);
    }
  }

  protected increaseOffer(): void {
    if (this.isFixedPriceService()) {
      return;
    }

    const nextAmount = Math.min(
      10_000_000,
      this.customServiceName() && Math.trunc(this.offerAmount()) <= 0
        ? 500
        : Math.max(0, Math.trunc(this.offerAmount())) + this.selectedOfferStep(),
    );
    this.offerAmount.set(nextAmount);
    if (this.customServiceName()) {
      this.customOfferTouched.set(true);
    }
    if (this.isProviderProposalMode && this.canProviderRespond()) {
      this.isProviderOfferDirty.set(true);
    }
  }

  protected messageProvider(): void {
    if (!this.authSession.getAccessToken()) {
      this.feedback.info('Connectez-vous d’abord pour écrire au prestataire.');
      this.router.navigate(['/auth/login'], {
        queryParams: { returnUrl: this.router.url },
      });
      return;
    }

    const service = this.currentService();
    const proposal = this.pendingProposal();
    const professionalId = proposal?.professionnelId ?? service?.profilProfessionnelId;
    if (!professionalId) {
      this.feedback.error('Impossible d’ouvrir la discussion avec ce prestataire.');
      return;
    }

    const messageQuery = this.buildMessageQuery({
      professionalId,
      providerName: this.displayName(),
      serviceName: service?.nom || this.categoryLabel(),
      proposal,
    });

    if (!proposal?.id) {
      this.router.navigate(['/messages'], { queryParams: messageQuery });
      return;
    }

    // L'identifiant de conversation renvoye par le backend est la seule
    // reference fiable quand le client a deja plusieurs discussions.
    this.openNegotiationConversation(proposal.id, messageQuery);
  }

  protected messageClient(): void {
    if (!this.authSession.getAccessToken()) {
      this.feedback.info('Connectez-vous d’abord pour écrire au client.');
      this.router.navigate(['/auth/login'], {
        queryParams: { returnUrl: this.router.url },
      });
      return;
    }

    const proposal = this.pendingProposal();
    if (!proposal) {
      this.feedback.error('Impossible d’ouvrir la discussion avec ce client.');
      return;
    }

    const messageQuery = this.buildMessageQuery({
      professionalId: proposal.professionnelId,
      providerName: this.proposalClientName(),
      serviceName: proposal.service?.nom || this.categoryLabel(),
      proposal,
    });

    this.openNegotiationConversation(proposal.id, messageQuery);
  }

  private openNegotiationConversation(
    negotiationId: string,
    messageQuery: Record<string, string | number>,
  ): void {
    this.messagesService.createConversation({ negotiationId }).subscribe({
      next: (conversation) => {
        this.router.navigate(['/messages'], {
          queryParams: { ...messageQuery, conversationId: conversation.id },
        });
      },
      error: () => {
        this.router.navigate(['/messages'], { queryParams: messageQuery });
      },
    });
  }

  private buildMessageQuery(input: {
    professionalId: string;
    providerName: string;
    serviceName: string;
    proposal: NegotiationView | null;
  }): Record<string, string | number> {
    const proposal = input.proposal;
    const query: Record<string, string | number> = {
      professionalId: input.professionalId,
      providerName: input.providerName,
      serviceName: input.serviceName,
      amount: Math.trunc(Number(proposal?.montantCourant ?? this.offerAmount() ?? 0)),
    };

    if (proposal?.id) {
      query['negotiationId'] = proposal.id;
    }

    if (proposal?.reservationId) {
      query['reservationId'] = proposal.reservationId;
    }

    if (proposal?.statut) {
      query['status'] = proposal.statut;
    }

    if (proposal?.dateHeureProposee) {
      query['appointmentDate'] = proposal.dateHeureProposee;
    }

    if (proposal?.adresseClientProposee) {
      query['address'] = proposal.adresseClientProposee;
    }

    if (proposal?.dureeMinutesProposee) {
      query['durationMinutes'] = proposal.dureeMinutesProposee;
    }

    return query;
  }

  protected cancelPendingProposal(): void {
    const proposal = this.pendingProposal();
    if (!proposal || this.proposalAction() !== null) {
      return;
    }

    this.proposalAction.set('cancel');
    this.proposalService
      .cancelPriceProposal(proposal.id, 'Annulation demandée par le client.')
      .subscribe({
        next: () => {
          this.feedback.success('Votre offre a été annulée.');
          this.pendingProposal.set(null);
          this.stopProposalRefresh();
          this.proposalAction.set(null);
        },
        error: (error) => {
          this.proposalAction.set(null);
          this.handleProposalError(error);
        },
      });
  }

  protected respondToProviderCounterOffer(): void {
    const proposal = this.pendingProposal();
    const service = this.currentService();
    if (!proposal || !service || this.isRespondingToCounterOffer()) {
      return;
    }

    const amount = Math.trunc(Number(this.offerAmount()));
    if (!Number.isFinite(amount) || amount < 500 || amount > 10_000_000) {
      this.feedback.info('Renseignez un montant entre 500 et 10 000 000 FCFA.');
      return;
    }

    if (amount !== proposal.montantCourant) {
      this.sendClientCounterOffer(proposal, service, amount);
      return;
    }

    if (!this.isMaterialQuoteStateReady()) {
      this.feedback.info('Synchronisation du devis matériel en cours. Réessayez dans un instant.');
      return;
    }

    if (this.hasBlockingMaterialQuote()) {
      this.feedback.info('Validez ou refusez le devis matériel avant de finaliser la réservation.');
      return;
    }

    if (!this.ensureFutureSlotForExpiredProposal(proposal, service)) {
      return;
    }

    this.acceptProviderCounterOffer(proposal);
  }

  protected refuseProviderCounterOffer(): void {
    const proposal = this.pendingProposal();
    if (!proposal || this.proposalAction() !== null) {
      return;
    }

    this.proposalAction.set('refuse');
    this.proposalService
      .cancelPriceProposal(proposal.id, 'Négociation annulée par le client.')
      .subscribe({
        next: () => {
          this.feedback.success('La négociation a été annulée.');
          this.pendingProposal.set(null);
          this.stopProposalRefresh();
          this.proposalAction.set(null);
        },
        error: (error) => {
          this.proposalAction.set(null);
          this.handleProposalError(error);
        },
      });
  }

  protected updateAppointmentDate(value: string): void {
    this.appointmentDate.set(value);
    this.clearClientDetailsErrors('schedule', 'availability');
    this.scheduleAvailabilityCheck();
  }

  protected updateParcelDeliveryType(value: string): void {
    this.parcelDeliveryType.set(value);
  }

  protected updateParcelDescription(parcelId: string, value: string): void {
    this.parcels.update((parcels) =>
      parcels.map((parcel) =>
        parcel.id === parcelId ? { ...parcel, description: value } : parcel,
      ),
    );
    this.clearClientDetailsErrors('parcels');
  }

  protected addParcel(): void {
    const nextIndex = this.parcels().length + 1;
    this.parcels.update((parcels) => [
      ...parcels,
      this.parcelService.createParcelDraft(nextIndex, this.usedParcelNumbers),
    ]);
    this.clearClientDetailsErrors('parcels');
  }

  /** One parcel is the usual case: its line is there without asking. */
  private ensureFirstParcel(): void {
    if (this.parcels().length === 0) {
      this.parcels.set([this.parcelService.createParcelDraft(1, this.usedParcelNumbers)]);
    }
  }

  protected removeParcel(parcelId: string): void {
    this.parcels.update((parcels) => parcels.filter((parcel) => parcel.id !== parcelId));
    this.clearClientDetailsErrors('parcels');
  }

  protected updateParcelNote(value: string): void {
    this.parcelNote.set(value);
  }

  protected updateParcelPickupAddress(
    value: string,
    coordinate: MapCoordinate | null = null,
  ): void {
    this.parcelPickupAddress.set(value);
    this.parcelPickupCoordinate.set(coordinate);
    this.refreshParcelDeliveryPriceEstimate();
    this.clearClientDetailsErrors('pickupAddress');
  }

  protected updateParcelDropoffAddress(
    value: string,
    coordinate: MapCoordinate | null = null,
  ): void {
    this.parcelDropoffAddress.set(value);
    this.address.set(value);
    this.parcelDropoffCoordinate.set(coordinate);
    this.refreshParcelDeliveryPriceEstimate();
    this.clearClientDetailsErrors('dropoffAddress', 'address');
  }

  protected updateActiveParcelAddress(value: string): void {
    const modal = this.activeDetailsModal();
    if (modal === 'parcelPickup') {
      this.updateParcelPickupAddress(value);
      return;
    }

    if (modal === 'parcelDropoff') {
      this.updateParcelDropoffAddress(value);
      return;
    }

    this.updateAddress(value);
  }

  protected updateActiveParcelAddressFromMap(selection: {
    address: string;
    coordinate: MapCoordinate;
  }): void {
    this.updateActiveParcelAddressWithCoordinate(selection.address, selection.coordinate);
  }

  private updateActiveParcelAddressWithCoordinate(
    value: string,
    coordinate: MapCoordinate,
  ): void {
    const validCoordinate = this.parcelService.normalizeCoordinate(coordinate);
    const modal = this.activeDetailsModal();
    if (modal === 'parcelPickup') {
      this.updateParcelPickupAddress(value, validCoordinate);
      return;
    }

    if (modal === 'parcelDropoff') {
      this.updateParcelDropoffAddress(value, validCoordinate);
      return;
    }

    this.address.set(value);
    this.appointmentAddressCoordinate.set(validCoordinate);
    this.clearClientDetailsErrors('address');
  }

  protected updateActiveParcelContactName(value: string): void {
    const name = value.replace(/\s+/g, ' ');
    const modal = this.activeDetailsModal();
    if (modal === 'parcelPickup') {
      this.parcelPickupContact.update((contact) => ({ ...contact, name }));
      this.clearClientDetailsErrors('pickupContact');
      return;
    }

    if (modal === 'parcelDropoff') {
      this.parcelDropoffContact.update((contact) => ({ ...contact, name }));
      this.clearClientDetailsErrors('dropoffContact');
    }
  }

  protected updateActiveParcelContactPhone(value: string): void {
    const phone = value.replace(/[^\d+ ]/g, '').replace(/\s+/g, ' ');
    const modal = this.activeDetailsModal();
    if (modal === 'parcelPickup') {
      this.parcelPickupContact.update((contact) => ({ ...contact, phone }));
      this.clearClientDetailsErrors('pickupContact');
      return;
    }

    if (modal === 'parcelDropoff') {
      this.parcelDropoffContact.update((contact) => ({ ...contact, phone }));
      this.clearClientDetailsErrors('dropoffContact');
    }
  }

  protected updateAppointmentDay(value: string): void {
    if (!value) {
      return;
    }

    this.appointmentDate.set(`${value}T`);
    this.clearClientDetailsErrors('schedule', 'availability');
    this.scheduleAvailabilityCheck();
  }

  protected handleAddressFocus(): void {
    const query = this.address().trim();
    if (query.length >= 1 && this.addressSuggestions().length > 0) {
      this.isAddressSuggestionsOpen.set(true);
    }
  }

  protected updateAddress(value: string): void {
    if (this.clientTravelsToProvider()) {
      this.syncAddressForCurrentTravelMode();
      this.feedback.info('Le lieu du rendez-vous est fixe par le prestataire.');
      return;
    }

    this.address.set(value);
    this.appointmentAddressCoordinate.set(null);
    this.clearClientDetailsErrors('address');
  }

  protected selectAddressSuggestion(suggestion: AddressSuggestion): void {
    if (
      this.activeDetailsModal() === 'parcelPickup' ||
      this.activeDetailsModal() === 'parcelDropoff'
    ) {
      const coordinate =
        suggestion.latitude === null || suggestion.longitude === null
          ? null
          : this.parcelService.normalizeCoordinate({
              latitude: Number(suggestion.latitude),
              longitude: Number(suggestion.longitude),
            });
      if (coordinate) {
        this.updateActiveParcelAddressWithCoordinate(suggestion.label, coordinate);
      } else {
        this.updateActiveParcelAddress(suggestion.label);
      }
      this.addressSuggestions.set([]);
      this.isAddressSuggestionsOpen.set(false);
      return;
    }

    if (this.clientTravelsToProvider()) {
      this.syncAddressForCurrentTravelMode();
      return;
    }

    this.address.set(suggestion.label);
    this.appointmentAddressCoordinate.set(
      suggestion.latitude === null || suggestion.longitude === null
        ? null
        : this.parcelService.normalizeCoordinate({
            latitude: Number(suggestion.latitude),
            longitude: Number(suggestion.longitude),
          }),
    );
    this.clearClientDetailsErrors('address');
    this.addressSuggestions.set([]);
    this.isAddressSuggestionsOpen.set(false);
  }

  protected closeAddressSuggestionsSoon(): void {
    setTimeout(() => this.isAddressSuggestionsOpen.set(false), 160);
  }

  protected useCurrentLocationForAddress(): void {
    const isParcelAddressModal =
      this.activeDetailsModal() === 'parcelPickup' || this.activeDetailsModal() === 'parcelDropoff';
    if (this.clientTravelsToProvider() && !isParcelAddressModal) {
      this.syncAddressForCurrentTravelMode();
      this.feedback.info(
        'La géolocalisation n’est pas nécessaire : le rendez-vous se déroule chez le prestataire.',
      );
      return;
    }

    if (!navigator.geolocation) {
      this.feedback.info('La géolocalisation n’est pas disponible sur cet appareil.');
      return;
    }

    this.isLocatingAddress.set(true);
    this.feedback.info(
      'Autorisez le partage de votre position pour renseigner votre adresse exacte.',
    );

    let bestPosition: GeolocationPosition | null = null;
    let completed = false;
    let watchId: number | null = null;
    const idealAccuracyMeters = 35;

    const stopWatching = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
    };

    const finishWithBestPosition = () => {
      if (completed) {
        return;
      }

      completed = true;
      stopWatching();

      if (!bestPosition) {
        this.isLocatingAddress.set(false);
        this.feedback.info('Impossible de récupérer une position précise pour le moment.');
        return;
      }

      const { latitude, longitude, accuracy } = bestPosition.coords;
      const coordinate = { latitude, longitude };
      const fallbackLabel = 'Position actuelle';

      this.updateActiveParcelAddressWithCoordinate(fallbackLabel, coordinate);
      this.addressSuggestions.set([]);
      this.isAddressSuggestionsOpen.set(false);
      this.isLocatingAddress.set(false);
      this.feedback.success(
        accuracy
          ? `Position exacte récupérée avec une précision d'environ ${Math.round(accuracy)} m.`
          : 'Position exacte récupérée.',
      );

      this.mapsApi.reverseGeocode(coordinate).subscribe({
        next: (result) => {
          const label = result?.formattedAddress?.trim() || fallbackLabel;
          this.updateActiveParcelAddressWithCoordinate(
            this.humanMapAddressLabel(label),
            coordinate,
          );
        },
        error: () => undefined,
      });
    };

    watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (!this.geolocation.isInSenegal(position.coords.latitude, position.coords.longitude)) {
          return;
        }
        if (!bestPosition || position.coords.accuracy < bestPosition.coords.accuracy) {
          bestPosition = position;
        }

        if (position.coords.accuracy <= idealAccuracyMeters) {
          finishWithBestPosition();
        }
      },
      () => {
        this.isLocatingAddress.set(false);
        stopWatching();
        this.feedback.info(
          'Autorisez la localisation précise pour renseigner automatiquement votre adresse.',
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 15_000,
        maximumAge: 0,
      },
    );

    setTimeout(finishWithBestPosition, 15_000);
  }

  protected selectAvailabilitySlot(slot: ReservationAvailabilitySlotView): void {
    if (!slot.available) {
      this.feedback.info(slot.reason || 'Ce créneau n’est pas disponible.');
      return;
    }

    this.appointmentDate.set(this.toDateInputValue(new Date(slot.dateHeure)));
    this.clearClientDetailsErrors('schedule', 'availability');
    const service = this.currentService();
    this.availabilityStatus.set({
      available: true,
      reason: slot.reason || 'Disponible',
      professionalId: service?.profilProfessionnelId || '',
      dateHeure: slot.dateHeure,
      dureeMinutes: this.durationMinutes(),
      withinAvailability: true,
      hasConflict: false,
    });
  }

  protected isSlotSelected(slot: ReservationAvailabilitySlotView): boolean {
    return slot.dateHeure === this.toIsoDateTime(this.appointmentDate());
  }

  protected submitProposal(): void {
    // A second tap while the first request is running would create a duplicate.
    if (this.isSubmitting()) return;

    const service = this.customServiceName()
      ? this.customNegotiationService()
      : this.currentService();

    if (!this.authSession.getAccessToken()) {
      this.feedback.info('Connectez-vous d’abord pour proposer un prix.');
      this.router.navigate(['/auth/login'], {
        queryParams: { returnUrl: this.router.url },
      });
      return;
    }

    const draft = this.validateReservationDraft(service);
    if (!draft) {
      return;
    }

    if (
      !this.customServiceName() &&
      (draft.service.typePrix !== 'NEGOCIABLE' || !this.isOfferAdjusted())
    ) {
      this.createDirectReservation(draft);
      return;
    }

    this.isSubmitting.set(true);
    this.proposalService.findActiveProposalForService(draft.service.id).subscribe({
      next: (activeProposal) => {
        if (activeProposal) {
          this.updateActiveProposalThenOpenDiscussion(activeProposal, draft);
          return;
        }

        this.createProposal(draft);
      },
      error: (error) => {
        this.isSubmitting.set(false);
        this.handleProposalError(error);
      },
    });
  }

  private createProposal(draft: ReservationDraft): void {
    this.proposalService
      .createPriceProposal({
        serviceId: draft.service.id,
        proposedAmount: draft.amount,
        message: this.buildProposalMessage(draft),
        dateHeure: draft.dateHeure,
        adresseClient: draft.adresseClient,
        dureeMinutes: draft.dureeMinutes,
      })
      .subscribe({
        next: (proposal) => {
          const hasExistingHistory = (proposal.propositions?.length ?? 0) > 1;
          this.clearClientReservationDraft();
          if (hasExistingHistory) {
            this.feedback.info('Une discussion est déjà ouverte pour ce service.');
          } else {
            this.feedback.success('Votre proposition a été envoyée au prestataire.');
          }
          this.ensureNegotiationConversation(proposal);
          this.syncLocalMaterialQuotes(proposal.id, () =>
            this.showPendingProposal(proposal, draft),
          );
        },
        error: (error) => {
          this.isSubmitting.set(false);
          this.handleProposalError(error);
        },
      });
  }

  private updateActiveProposalThenOpenDiscussion(
    activeProposal: NegotiationView,
    draft: ReservationDraft,
  ): void {
    if (activeProposal.statut !== 'EN_ATTENTE_CLIENT') {
      this.feedback.info('Une proposition est déjà en attente de réponse du prestataire.');
      this.showPendingProposal(activeProposal, draft);
      return;
    }

    this.proposalService
      .counterPriceProposal(activeProposal.id, {
        serviceId: draft.service.id,
        proposedAmount: draft.amount,
        message: this.buildProposalMessage(draft),
        dateHeure: draft.dateHeure,
        adresseClient: draft.adresseClient,
        dureeMinutes: draft.dureeMinutes,
      })
      .subscribe({
        next: (proposal) => {
          this.clearClientReservationDraft();
          this.feedback.success('Votre nouvelle proposition a été envoyée.');
          this.syncLocalMaterialQuotes(proposal.id, () =>
            this.showPendingProposal(proposal, draft),
          );
        },
        error: (error) => {
          this.isSubmitting.set(false);
          this.handleProposalError(error);
        },
      });
  }

  private createDirectReservation(draft: ReservationDraft): void {
    this.isSubmitting.set(true);
    this.proposalService
      .createDirectReservation({
        professionnelId: draft.service.profilProfessionnelId,
        serviceId: draft.service.id,
        dateHeure: draft.dateHeure,
        adresseClient: draft.adresseClient,
        clientLatitude: this.appointmentAddressCoordinate()?.latitude ?? null,
        clientLongitude: this.appointmentAddressCoordinate()?.longitude ?? null,
        dureeMinutes: draft.dureeMinutes,
        notes: this.reservationBuilder.joinLimitedNotes([
          `Montant affiché: ${this.formatAmount(draft.amount)} FCFA.`,
          ...this.reservationLocationNotes(),
        ]),
      })
      .subscribe({
        next: (reservation) => {
          this.feedback.success('Votre rendez-vous a été créé avec succès.');
          this.clearClientReservationDraft();
          if (reservation.id) {
            this.ensureReservationConversation(reservation.id);
          }
          this.cancelActiveProposalAfterDirectReservation(draft.service.id);
          if (reservation.id) {
            this.router.navigate(['/appointments', reservation.id, 'payment'], {
              queryParams: { returnUrl: '/appointments' },
              replaceUrl: true,
            });
            return;
          }

          this.router.navigate(['/appointments']);
        },
        error: (error) => {
          this.isSubmitting.set(false);
          this.handleProposalError(error);
        },
      });
  }

  private ensureNegotiationConversation(proposal: NegotiationView): void {
    this.messagesService
      .createConversation(
        proposal.professionnelId
          ? { professionalProfileId: proposal.professionnelId }
          : { negotiationId: proposal.id },
      )
      .pipe(
        catchError(() => {
          if (!proposal.id || !proposal.professionnelId) {
            return of(null);
          }

          return this.messagesService.createConversation({
            negotiationId: proposal.id,
          });
        }),
      )
      .subscribe({
        next: () => undefined,
        error: () => undefined,
      });
  }

  private ensureReservationConversation(reservationId: string): void {
    this.messagesService.createConversation({ reservationId }).subscribe({
      error: () => undefined,
    });
  }

  private cancelActiveProposalAfterDirectReservation(serviceId: string): void {
    this.proposalService.findActiveProposalForService(serviceId).subscribe({
      next: (proposal) => {
        if (!proposal) return;
        this.proposalService
          .cancelPriceProposal(proposal.id, 'Réservation directe finalisée au prix équitable.')
          .subscribe({ error: () => undefined });
      },
      error: () => undefined,
    });
  }

  private showPendingProposal(proposal: NegotiationView, draft: ReservationDraft): void {
    this.acceptedConfirmation.set(null);
    this.applyPendingProposalState(proposal, { fallbackAmount: draft.amount });
    this.isSubmitting.set(false);
  }

  private acceptProviderCounterOffer(proposal: NegotiationView): void {
    this.isRespondingToCounterOffer.set(true);
    this.proposalService.acceptPriceProposal(proposal.id).subscribe({
      next: (acceptedProposal) => {
        this.pendingProposal.set(acceptedProposal);
        this.createReservationFromAcceptedNegotiation(acceptedProposal);
      },
      error: (error) => {
        this.isRespondingToCounterOffer.set(false);
        this.handleProposalError(error);
      },
    });
  }

  private sendClientCounterOffer(
    proposal: NegotiationView,
    service: BackendProfessionalDetailService,
    amount: number,
  ): void {
    const adresseClient = this.resolveAppointmentAddress(proposal.adresseClientProposee || '');

    this.isRespondingToCounterOffer.set(true);
    this.proposalService
      .counterPriceProposal(proposal.id, {
        serviceId: service.id,
        proposedAmount: amount,
        message: this.buildProposalMessage({
          service,
          amount,
          dateHeure: this.toIsoDateTime(this.appointmentDate()) ?? proposal.dateHeureProposee ?? '',
          adresseClient,
          dureeMinutes: this.durationMinutes(),
          paymentMethod: this.selectedPayment(),
        }),
        dateHeure:
          this.toIsoDateTime(this.appointmentDate()) ?? proposal.dateHeureProposee ?? undefined,
        adresseClient: adresseClient || undefined,
        dureeMinutes: this.durationMinutes(),
      })
      .subscribe({
        next: (updatedProposal) => {
          this.applyIncomingProposal(updatedProposal, { force: true });
          this.feedback.success('Votre contre-offre a été envoyée au prestataire.');
          this.isRespondingToCounterOffer.set(false);
          this.startProposalRefresh(updatedProposal.id);
        },
        error: (error) => {
          this.isRespondingToCounterOffer.set(false);
          this.handleProposalError(error);
        },
      });
  }

  private createReservationFromAcceptedNegotiation(proposal: NegotiationView): void {
    if (this.reservationCreationNegotiationId === proposal.id) return;
    this.reservationCreationNegotiationId = proposal.id;
    const reservationPayload = this.buildAcceptedNegotiationReservationPayload(proposal);

    if (!reservationPayload) {
      this.reservationCreationNegotiationId = null;
      this.isRespondingToCounterOffer.set(false);
      this.feedback.error('Date ou adresse manquante pour créer la réservation.');
      return;
    }

    this.proposalService
      .createReservationFromNegotiation({
        ...reservationPayload,
        notes: this.buildAcceptedReservationNotes(proposal),
      })
      .subscribe({
        next: (reservation) => {
          const reservationId = reservation.id;
          this.isRespondingToCounterOffer.set(false);
          this.stopProposalRefresh();
          this.feedback.success('Offre acceptée. Vous pouvez finaliser le paiement.');
          if (!reservationId) {
            this.feedback.error('Réservation créée, mais identifiant de paiement manquant.');
            return;
          }

          this.linkedReservationStatus.set('CONFIRMEE');
          this.linkedReservationCancellationReason.set(null);
          this.finalizeMaterialQuotesForReservation(proposal, reservationId);
          this.router.navigate(['/appointments', reservationId, 'payment'], {
            queryParams: {
              returnUrl: '/appointments',
              providerName: this.displayName(),
            },
            replaceUrl: true,
          });
        },
        error: (error) => {
          this.proposalService.getPriceProposal(proposal.id).subscribe({
            next: (latestProposal) => {
              if (latestProposal.reservationId) {
                this.stopProposalRefresh();
                void this.router.navigate(
                  ['/appointments', latestProposal.reservationId, 'payment'],
                  {
                    queryParams: {
                      returnUrl: '/appointments',
                      providerName: this.displayName(),
                    },
                    replaceUrl: true,
                  },
                );
                return;
              }
              this.reservationCreationNegotiationId = null;
              this.isRespondingToCounterOffer.set(false);
              this.handleProposalError(error);
            },
            error: () => {
              this.reservationCreationNegotiationId = null;
              this.isRespondingToCounterOffer.set(false);
              this.handleProposalError(error);
            },
          });
        },
      });
  }

  protected openConfirmedReservation(): void {
    const reservationId = this.confirmedReservationId();
    if (!reservationId) {
      this.feedback.info('La réservation est en cours de finalisation.');
      return;
    }

    this.router.navigate(['/appointments', reservationId], {
      queryParams: { returnUrl: '/appointments' },
      replaceUrl: true,
    });
  }

  protected closedNegotiationTitle(proposal: NegotiationView): string {
    return this.proposalState.closedNegotiationTitle({
      proposal,
      isLinkedReservationCancelled: this.isLinkedReservationCancelled(),
      isProviderProposalMode: this.isProviderProposalMode,
    });
  }

  protected closedProposalStatusLabel(proposal: NegotiationView): string {
    return this.pricingView.providerProposalStatusLabel(proposal.statut);
  }

  protected exitClosedNegotiation(): void {
    this.pendingProposal.set(null);
    this.stopProposalRefresh();
    this.goBack();
  }

  private startProposalRefresh(negotiationId: string): void {
    this.stopProposalRefresh();
    this.startProposalRealtime(negotiationId);
    this.refreshPendingProposal(negotiationId);
    this.proposalRefreshIntervalId = setInterval(() => {
      this.refreshPendingProposal(negotiationId);
    }, 2000);
  }

  private startProposalRealtime(negotiationId: string): void {
    this.proposalRealtimeSubscription = this.negotiationsRealtime
      .watchMyNegotiations(this.isProviderProposalMode ? 'PRESTATAIRE' : 'CLIENT')
      .subscribe((event) => this.handleProposalRealtimeEvent(negotiationId, event));
  }

  private stopProposalRefresh(): void {
    if (this.proposalRefreshIntervalId) {
      clearInterval(this.proposalRefreshIntervalId);
      this.proposalRefreshIntervalId = null;
    }
    this.proposalRealtimeSubscription?.unsubscribe();
    this.proposalRealtimeSubscription = null;
  }

  private refreshPendingProposal(negotiationId: string): void {
    this.proposalService.getPriceProposal(negotiationId).subscribe({
      next: (proposal) => {
        this.applyIncomingProposal(proposal);
      },
      // A transient mobile/PWA network failure must not permanently disable
      // realtime and polling while the negotiation is still open.
      error: () => undefined,
    });
  }

  protected openHardwareStoreSelection(): void {
    const reservationId = this.confirmedReservationId();
    if (!reservationId) {
      this.feedback.info(
        'Confirmez d’abord la réservation pour choisir une quincaillerie et organiser la livraison.',
      );
      return;
    }
    void this.router.navigate(['/material-orders/select'], {
      queryParams: {
        reservationId,
        returnUrl: `/appointments/${reservationId}`,
      },
    });
  }

  private handleProposalRealtimeEvent(
    negotiationId: string,
    event: NegotiationRealtimeEvent,
  ): void {
    if (event.negotiationId !== negotiationId) {
      return;
    }

    if (event.negotiation) {
      this.applyIncomingProposal(event.negotiation);
      return;
    }

    this.refreshPendingProposal(negotiationId);
  }

  private applyIncomingProposal(
    proposal: NegotiationView,
    options: { force?: boolean } = {},
  ): void {
    const previous = this.pendingProposal();
    if (!options.force && previous && !this.isIncomingProposalFresh(previous, proposal)) {
      return;
    }

    this.pendingProposal.set(proposal);
    this.refreshLinkedReservationStatus(proposal);
    this.restoreRequestedServiceName(proposal);
    this.loadMaterialQuotes(proposal.id);

    const shouldKeepProviderDraft =
      this.isProviderProposalMode &&
      this.isProviderOfferDirty() &&
      proposal.statut === 'EN_ATTENTE_PRESTATAIRE';
    if (
      !shouldKeepProviderDraft &&
      !(proposal.statut === 'EN_ATTENTE_CLIENT' && previous?.statut === 'EN_ATTENTE_CLIENT')
    ) {
      this.offerAmount.set(proposal.montantCourant);
    }

    if (proposal.statut === 'EN_ATTENTE_CLIENT' && previous?.statut !== 'EN_ATTENTE_CLIENT') {
      this.selectedOfferStep.set(1000);
    }

    if (proposal.dateHeureProposee) {
      this.appointmentDate.set(this.toDateInputValue(new Date(proposal.dateHeureProposee)));
    }

    if (proposal.adresseClientProposee?.trim()) {
      this.address.set(proposal.adresseClientProposee.trim());
    }

    if (this.continueAcceptedProposal(proposal, previous?.statut !== 'ACCEPTEE')) {
      return;
    }

    if (this.shouldStopProposalRefresh(proposal)) {
      this.stopProposalRefresh();
    }
  }

  private isIncomingProposalFresh(current: NegotiationView, incoming: NegotiationView): boolean {
    if (current.id !== incoming.id) {
      return true;
    }

    const currentUpdatedAt = new Date(current.misAJourLe).getTime();
    const incomingUpdatedAt = new Date(incoming.misAJourLe).getTime();
    if (
      Number.isFinite(currentUpdatedAt) &&
      Number.isFinite(incomingUpdatedAt) &&
      incomingUpdatedAt < currentUpdatedAt
    ) {
      return false;
    }

    const currentOffersCount = current.propositions?.length ?? 0;
    const incomingOffersCount = incoming.propositions?.length ?? 0;
    if (incomingUpdatedAt === currentUpdatedAt && incomingOffersCount < currentOffersCount) {
      return false;
    }

    return true;
  }

  private restoreAcceptedReservationFromProposal(proposal: NegotiationView): boolean {
    if (this.isProviderProposalMode || !proposal.reservationId) {
      return false;
    }

    if (proposal.statut !== 'ACCEPTEE' && proposal.statut !== 'CONVERTIE_EN_RESERVATION') {
      return false;
    }

    const reservationPayload = this.buildAcceptedNegotiationReservationPayload(proposal);
    if (!reservationPayload) {
      return false;
    }

    this.linkedReservationStatus.set('CONFIRMEE');
    this.linkedReservationCancellationReason.set(null);
    this.isRespondingToCounterOffer.set(false);
    this.acceptedConfirmation.set({
      reservationId: proposal.reservationId,
      proposal,
      dateHeure: reservationPayload.dateHeure,
      adresseClient: reservationPayload.adresseClient,
      dureeMinutes: reservationPayload.dureeMinutes,
    });
    return true;
  }

  private handleProposalError(error: unknown): void {
    if (error instanceof HttpErrorResponse) {
      const errorCode = (error.error as { errorCode?: string } | undefined)?.errorCode;

      if (error.status === 401) {
        this.feedback.info('Votre session a expiré. Connectez-vous pour continuer.');
        this.router.navigate(['/auth/login'], {
          queryParams: { returnUrl: this.router.url },
        });
        return;
      }

      if (errorCode === 'NEGOTIATIONS_ALREADY_ACTIVE') {
        this.feedback.info('Une proposition de prix est déjà ouverte pour ce service.');
        const service = this.currentService();
        if (service) {
          this.proposalService.findActiveProposalForService(service.id).subscribe({
            next: (proposal) => {
              this.isSubmitting.set(false);
              if (proposal) {
                this.showPendingProposal(
                  proposal,
                  this.buildFallbackReservationDraft(service, this.offerAmount()),
                );
                return;
              }

              this.feedback.error('Impossible de retrouver la proposition active.');
            },
            error: () => {
              this.isSubmitting.set(false);
              this.feedback.error('Impossible de retrouver la proposition active.');
            },
          });
          return;
        }
        this.isSubmitting.set(false);
        return;
      }

      if (this.isTimeSlotUnavailableError(errorCode)) {
        this.handleTimeSlotUnavailable(error);
        return;
      }
    }

    this.feedback.error(
      getHttpErrorMessage(error, "Impossible d'envoyer cette proposition pour le moment."),
    );
  }

  private isTimeSlotUnavailableError(errorCode: string | undefined): boolean {
    return (
      errorCode === 'RESERVATION_TIME_SLOT_UNAVAILABLE' ||
      errorCode === 'RESERVATIONS_TIME_SLOT_UNAVAILABLE'
    );
  }

  private handleTimeSlotUnavailable(error: HttpErrorResponse): void {
    const service = this.currentService();
    const dateHeure = this.toIsoDateTime(this.appointmentDate());
    const message = getHttpErrorMessage(
      error,
      'Ce créneau vient d’être réservé par un autre client. Choisissez un autre horaire.',
    );

    this.isSubmitting.set(false);
    this.isRespondingToCounterOffer.set(false);
    this.feedback.info(message);

    if (service && dateHeure) {
      this.availabilityStatus.set({
        available: false,
        reason: message,
        professionalId: service.profilProfessionnelId,
        dateHeure,
        dureeMinutes: this.durationMinutes(),
        withinAvailability: true,
        hasConflict: true,
      });
      this.clientDetailsErrors.update((errors) => ({
        ...errors,
        availability: message,
      }));

      const selectedDate = this.appointmentDay();
      if (selectedDate) {
        this.loadAvailabilitySlots(service, selectedDate);
      }
    }
  }

  private loadDetail(): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    forkJoin({
      detail: this.servicesService.getProviderProfileDetail(this.profileId),
      proposal: this.negotiationId
        ? this.proposalService.getPriceProposal(this.negotiationId)
        : of(null as NegotiationView | null),
      user: this.authSession.hasAuthenticatedSession()
        ? this.authService.myUserProfile().pipe(catchError(() => of(null)))
        : of(null),
    }).subscribe({
      next: ({ detail, proposal, user }) => {
        // New client booking with a doctor: the medical flow asks for the type
        // (consultation / teleconsultation) and patient details, which this page cannot.
        if (
          detail.profile.utilisateur?.role === 'MEDECIN' &&
          !this.isProviderProposalMode &&
          !proposal
        ) {
          void this.router.navigate(['/medecine', this.profileId, 'rendez-vous'], {
            queryParams: { returnUrl: this.route.snapshot.queryParamMap.get('returnUrl') },
            replaceUrl: true,
          });
          return;
        }
        this.detail.set(detail);
        this.startAvailabilityRealtime(detail.profile.id);
        if (proposal) {
          this.draftPersistenceReady.set(false);
          this.applyPendingProposalState(proposal);
          this.isLoading.set(false);
          if (!this.isProviderProposalMode) {
            this.scheduleAvailabilityCheck();
          }
          return;
        } else {
          this.clientDefaultAddress.set(user?.adresse?.trim() || '');
          if (this.isNewReservationFlow) {
            this.clearClientReservationDraft();
            this.clientBookingStep.set('DETAILS');
          }
          const restoredDraft = this.isNewReservationFlow
            ? false
            : this.restoreClientReservationDraft();
          const service = this.currentService();
          if (!restoredDraft) {
            const providerAddress = this.resolveInitialAddress(detail);
            this.address.set(
              service?.modeDeplacement === 'CLIENT_SE_DEPLACE' ? providerAddress : '',
            );
          }
          if (service && !restoredDraft) {
            if (service.modeDeplacement === 'TRANSPORT_COLIS') {
              this.ensureFirstParcel();
              this.offerAmount.set(this.parcelComputedPrice());
              this.refreshParcelDeliveryPriceEstimate();
            } else {
              this.offerAmount.set(service.prix ?? 0);
            }
          } else if (service?.modeDeplacement === 'TRANSPORT_COLIS') {
            this.ensureFirstParcel();
            this.refreshParcelDeliveryPriceEstimate();
          }
          this.draftPersistenceReady.set(!this.isProviderProposalMode);
          if (
            !this.isNewReservationFlow &&
            !this.isProviderProposalMode &&
            service &&
            this.authSession.hasAuthenticatedSession()
          ) {
            this.resumeActiveClientProposal(service);
            return;
          }
        }
        this.isLoading.set(false);
        if (!this.isProviderProposalMode) {
          this.scheduleAvailabilityCheck();
        }
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 404) {
          this.servicesService.clearCache();
          this.clearClientReservationDraft();
          this.feedback.info(
            "Ce prestataire n'est plus disponible. Choisissez un autre prestataire.",
          );
          void this.router.navigate(['/services'], { replaceUrl: true });
          return;
        }
        this.errorMessage.set('Impossible de charger les informations du rendez-vous.');
        this.isLoading.set(false);
      },
    });
  }

  private clientReservationDraftKey(): string {
    return [
      'jokko',
      'service-proposal-draft',
      this.profileId || 'provider',
      this.negotiationId || 'direct',
    ].join(':');
  }

  private persistClientReservationDraft(draft: ServiceProposalClientDraft): void {
    if (this.isProviderProposalMode || this.pendingProposal()) {
      return;
    }

    try {
      sessionStorage.setItem(this.clientReservationDraftKey(), JSON.stringify(draft));
    } catch {
      // Le brouillon est un confort UI: l'envoi de reservation ne doit jamais dependre du stockage navigateur.
    }
  }

  private restoreClientReservationDraft(): boolean {
    if (this.isProviderProposalMode) {
      return false;
    }

    const raw = this.readClientReservationDraft();
    if (!raw) {
      return false;
    }

    const availableServices = this.detail()?.services ?? [];
    const serviceExists = raw.selectedServiceId
      ? availableServices.some((service) => service.id === raw.selectedServiceId)
      : true;

    if (!serviceExists) {
      this.clearClientReservationDraft();
      return false;
    }

    this.selectedServiceId.set(raw.selectedServiceId || this.selectedServiceId());
    this.customServiceName.set(raw.customServiceName);
    this.selectedPayment.set(raw.selectedPayment);
    this.appointmentDate.set(raw.appointmentDate);
    this.address.set(raw.address);
    this.clientBookingStep.set(raw.clientBookingStep);
    this.parcelDeliveryType.set(raw.parcelDeliveryType);
    this.parcelNote.set(raw.parcelNote);
    this.parcelPickupAddress.set(raw.parcelPickupAddress);
    this.parcelDropoffAddress.set(raw.parcelDropoffAddress);
    this.parcelPickupContact.set(raw.parcelPickupContact);
    this.parcelDropoffContact.set(raw.parcelDropoffContact);
    this.parcels.set(raw.parcels);
    this.offerAmount.set(raw.offerAmount);
    this.customOfferTouched.set(raw.customOfferTouched);
    this.selectedOfferStep.set(raw.selectedOfferStep);
    this.scheduleAvailabilityCheck();
    return true;
  }

  private readClientReservationDraft(): ServiceProposalClientDraft | null {
    try {
      const raw = sessionStorage.getItem(this.clientReservationDraftKey());
      if (!raw) {
        return null;
      }

      const parsed = JSON.parse(raw) as Partial<ServiceProposalClientDraft>;
      const selectedPayment = this.normalizeDraftPayment(parsed.selectedPayment);
      const clientBookingStep = parsed.clientBookingStep === 'PRICE' ? 'PRICE' : 'DETAILS';

      return {
        selectedServiceId:
          typeof parsed.selectedServiceId === 'string' ? parsed.selectedServiceId : '',
        customServiceName:
          typeof parsed.customServiceName === 'string' ? parsed.customServiceName : '',
        selectedPayment,
        appointmentDate: typeof parsed.appointmentDate === 'string' ? parsed.appointmentDate : '',
        address: typeof parsed.address === 'string' ? parsed.address : '',
        clientBookingStep,
        parcelDeliveryType:
          typeof parsed.parcelDeliveryType === 'string' ? parsed.parcelDeliveryType : '',
        parcelNote: typeof parsed.parcelNote === 'string' ? parsed.parcelNote : '',
        parcelPickupAddress:
          typeof parsed.parcelPickupAddress === 'string' ? parsed.parcelPickupAddress : '',
        parcelDropoffAddress:
          typeof parsed.parcelDropoffAddress === 'string' ? parsed.parcelDropoffAddress : '',
        parcelPickupContact: this.normalizeDraftContact(parsed.parcelPickupContact),
        parcelDropoffContact: this.normalizeDraftContact(parsed.parcelDropoffContact),
        parcels: Array.isArray(parsed.parcels) ? parsed.parcels : [],
        offerAmount: Number.isFinite(Number(parsed.offerAmount)) ? Number(parsed.offerAmount) : 0,
        customOfferTouched: parsed.customOfferTouched === true,
        selectedOfferStep: this.offerSteps.includes(Number(parsed.selectedOfferStep))
          ? Number(parsed.selectedOfferStep)
          : 250,
      };
    } catch {
      this.clearClientReservationDraft();
      return null;
    }
  }

  private normalizeDraftPayment(value: unknown): PaymentMethod {
    return value === 'ORANGE_MONEY' || value === 'VISA' || value === 'WAVE' ? value : 'WAVE';
  }

  private normalizeDraftContact(value: unknown): ParcelContactDraft {
    if (!value || typeof value !== 'object') {
      return { name: '', phone: '' };
    }

    const contact = value as Partial<ParcelContactDraft>;
    return {
      name: typeof contact.name === 'string' ? contact.name : '',
      phone: typeof contact.phone === 'string' ? contact.phone : '',
    };
  }

  private clearClientReservationDraft(): void {
    try {
      sessionStorage.removeItem(this.clientReservationDraftKey());
    } catch {
      // Rien a faire si le navigateur bloque le stockage.
    }
  }

  private startAvailabilityRealtime(profileId: string): void {
    this.stopAvailabilityRealtime();
    this.availabilityRealtimeSubscription = this.availabilityRealtime
      .watchProfessional(profileId)
      .subscribe((event) => this.handleAvailabilityChanged(event));
  }

  private stopAvailabilityRealtime(): void {
    const profileId = this.detail()?.profile.id || this.profileId;
    if (profileId) {
      this.availabilityRealtime.stopWatching(profileId);
    }
    this.availabilityRealtimeSubscription?.unsubscribe();
    this.availabilityRealtimeSubscription = null;
  }

  private handleAvailabilityChanged(event: ProfessionalAvailabilityChangedEvent): void {
    const profileId = this.detail()?.profile.id || this.profileId;
    if (event.professionalId !== profileId || this.isProviderProposalMode) return;

    if (event.reason === 'service') {
      this.refreshProviderDetailAndAvailability(profileId);
      return;
    }

    this.scheduleAvailabilityCheck();
  }

  private refreshProviderDetailAndAvailability(profileId: string): void {
    this.servicesService.getProviderProfileDetail(profileId).subscribe({
      next: (detail) => {
        this.detail.set(detail);
        if (!detail.services.some((service) => service.id === this.selectedServiceId())) {
          this.selectedServiceId.set(
            detail.services.find((service) => service.estDisponible)?.id ?? '',
          );
          this.availabilityStatus.set(null);
          this.availabilitySlots.set([]);
        }
        this.scheduleAvailabilityCheck();
      },
      error: () => this.scheduleAvailabilityCheck(),
    });
  }

  private resumeActiveClientProposal(service: BackendProfessionalDetailService): void {
    this.proposalService.findActiveProposalForService(service.id).subscribe({
      next: (proposal) => {
        if (proposal) {
          this.applyPendingProposalState(proposal);
        }
        this.isLoading.set(false);
        this.scheduleAvailabilityCheck();
      },
      error: () => {
        this.isLoading.set(false);
        this.scheduleAvailabilityCheck();
      },
    });
  }

  private applyPendingProposalState(
    proposal: NegotiationView,
    options: { fallbackAmount?: number; syncUrl?: boolean; startRefresh?: boolean } = {},
  ): void {
    this.pendingProposal.set(proposal);
    this.refreshLinkedReservationStatus(proposal);
    this.selectedServiceId.set(proposal.serviceId);
    this.restoreRequestedServiceName(proposal);
    this.offerAmount.set(proposal.montantCourant || options.fallbackAmount || 0);
    this.isProviderOfferDirty.set(false);

    if (proposal.statut === 'EN_ATTENTE_CLIENT') {
      this.selectedOfferStep.set(1000);
    }

    if (proposal.dateHeureProposee) {
      this.appointmentDate.set(this.toDateInputValue(new Date(proposal.dateHeureProposee)));
    }

    const proposedAddress =
      proposal.adresseClientProposee?.trim() || proposal.client?.adresse || '';
    if (proposedAddress) {
      this.address.set(proposedAddress);
    }

    if (options.syncUrl !== false) {
      this.syncNegotiationUrl(proposal);
    }

    if (options.startRefresh !== false) {
      this.startProposalRefresh(proposal.id);
    }

    this.loadMaterialQuotes(proposal.id);
    // Opened on an offer that is already accepted (from a notification, for
    // example): go on to the reservation and its payment instead of waiting.
    this.continueAcceptedProposal(proposal, true);
  }

  // An accepted price moves the client on: back to its reservation, or a new
  // reservation then the payment page. Returns true when it took over.
  private continueAcceptedProposal(proposal: NegotiationView, canCreate: boolean): boolean {
    if (this.restoreAcceptedReservationFromProposal(proposal)) {
      this.stopProposalRefresh();
      return true;
    }
    if (
      canCreate &&
      !this.isProviderProposalMode &&
      proposal.statut === 'ACCEPTEE' &&
      !proposal.reservationId &&
      !this.isRespondingToCounterOffer()
    ) {
      this.isRespondingToCounterOffer.set(true);
      this.createReservationFromAcceptedNegotiation(proposal);
      return true;
    }
    return false;
  }

  private syncNegotiationUrl(proposal: NegotiationView): void {
    const currentNegotiationId = this.route.snapshot.queryParamMap.get('negotiationId');
    const currentServiceId = this.route.snapshot.queryParamMap.get('serviceId');
    if (currentNegotiationId === proposal.id && currentServiceId === proposal.serviceId) {
      return;
    }

    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        negotiationId: proposal.id,
        serviceId: proposal.serviceId,
        mode: this.isProviderProposalMode ? 'prestataire' : null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private safeReturnUrl(): string | null {
    return safeInternalUrl(this.route.snapshot.queryParamMap.get('returnUrl'));
  }

  private syncAddressForCurrentTravelMode(): void {
    if (this.clientTravelsToProvider()) {
      const providerAddress = this.providerInterventionAddress();
      if (providerAddress) {
        this.address.set(providerAddress);
      }
      this.appointmentAddressCoordinate.set(null);
      return;
    }

    const providerAddress = this.providerInterventionAddress();
    const currentAddress = this.address().trim();
    if (!currentAddress || currentAddress === providerAddress) {
      this.address.set('');
      this.appointmentAddressCoordinate.set(null);
    }
  }

  private resolveAppointmentAddress(fallbackAddress = ''): string {
    if (this.clientTravelsToProvider()) {
      return this.providerInterventionAddress().trim();
    }

    return this.address().trim() || fallbackAddress.trim();
  }

  private resolveInitialAddress(detail: ProviderProfileDetail | null): string {
    const profile = detail?.profile;
    return profile?.utilisateur.adresse?.trim() || profile?.ville?.trim() || '';
  }

  private parcelReservationNotes(): string[] {
    return this.parcelService.reservationNotes({
      isParcelDeliveryService: this.isParcelDeliveryService(),
      parcels: this.parcels(),
      note: this.parcelNote(),
      pickupContact: this.parcelPickupContact(),
      dropoffContact: this.parcelDropoffContact(),
      deliveryType: this.parcelDeliveryType(),
      categoryLabel: this.categoryLabel(),
      pickupAddress: this.parcelPickupAddress(),
      dropoffAddress: this.parcelDropoffAddress(),
      pricingNotes: this.parcelPricingNotes(),
    });
  }

  private appointmentLocationNotes(): string[] {
    if (this.isParcelDeliveryService() || this.clientTravelsToProvider()) {
      return [];
    }

    const coordinate = this.appointmentAddressCoordinate();
    if (!coordinate) {
      return [];
    }

    return [
      `Adresse pointee sur carte: ${this.resolveAppointmentAddress()}.`,
      'Position exacte conservée pour le trajet.',
    ];
  }

  private reservationLocationNotes(): string[] {
    return [...this.parcelReservationNotes(), ...this.appointmentLocationNotes()];
  }

  private parcelPricingNotes(): string[] {
    if (!this.isParcelDeliveryService() || !this.parcelDistanceMeters()) {
      return [];
    }

    return [
      `Distance estimee: ${this.parcelDistanceLabel()}.`,
      `Tarif kilometrique: ${this.parcelPricePerKmLabel()}.`,
      `Prix calcule: ${this.formatAmount(this.parcelComputedPrice())} FCFA.`,
    ];
  }

  private buildProposalMessage(draft: ReservationDraft): string {
    return this.reservationBuilder.buildProposalMessage({
      draft,
      serviceName: this.customServiceName() || draft.service.nom || this.categoryLabel(),
      amountLabel: this.formatAmount(draft.amount),
      proposalDateLabel: this.formatProposalDate(draft.dateHeure),
      isParcelDeliveryService: this.isParcelDeliveryService(),
      parcelNotes: this.reservationLocationNotes(),
    });
  }

  private restoreRequestedServiceName(proposal: NegotiationView): void {
    const requestedServiceName = this.reservationBuilder.extractRequestedServiceName(proposal);
    const persistedServiceName =
      proposal.service?.nom?.trim() || this.currentService()?.nom?.trim() || '';
    this.customServiceName.set(
      requestedServiceName && requestedServiceName !== persistedServiceName
        ? requestedServiceName
        : '',
    );
  }

  private buildAcceptedReservationNotes(proposal: NegotiationView): string {
    return this.reservationBuilder.buildAcceptedReservationNotes({
      proposal,
      acceptedAmountLabel: this.formatAmount(proposal.montantCourant),
      parcelNotes: this.reservationLocationNotes(),
    });
  }

  private isValidAppointmentDate(): boolean {
    return this.proposalState.isValidAppointmentDate(this.appointmentDate());
  }

  private clearClientDetailsErrors(...fields: ClientDetailsField[]): void {
    if (fields.length === 0) {
      this.clientDetailsErrors.set({});
      return;
    }

    this.clientDetailsErrors.update((errors) => {
      const next = { ...errors };
      fields.forEach((field) => delete next[field]);
      return next;
    });
  }

  private shouldStopProposalRefresh(proposal: NegotiationView): boolean {
    return this.proposalState.shouldStopProposalRefresh(proposal);
  }

  private refreshLinkedReservationStatus(proposal: NegotiationView): void {
    if (!proposal.reservationId) {
      this.linkedReservationStatus.set(null);
      this.linkedReservationCancellationReason.set(null);
      return;
    }

    this.startLinkedReservationSync(proposal.reservationId);

    this.fetchLinkedReservationStatus(proposal.reservationId);
  }

  private startLinkedReservationSync(reservationId: string): void {
    if (!this.isProviderProposalMode || this.watchedReservationId === reservationId) return;

    this.stopLinkedReservationSync();
    this.watchedReservationId = reservationId;
    this.reservationRealtimeSubscription = this.reservationsRealtime
      .watchMyReservations('PRESTATAIRE')
      .subscribe((event) => {
        if (event.reservationId !== reservationId) return;
        if (event.reservation?.statut) {
          this.linkedReservationStatus.set(event.reservation.statut as ProposalReservationStatus);
          this.linkedReservationCancellationReason.set(event.reservation.raisonAnnulation ?? null);
          return;
        }
        this.fetchLinkedReservationStatus(reservationId);
      });
    this.linkedReservationRefreshIntervalId = setInterval(
      () => this.fetchLinkedReservationStatus(reservationId),
      2500,
    );
  }

  private stopLinkedReservationSync(): void {
    if (this.linkedReservationRefreshIntervalId) {
      clearInterval(this.linkedReservationRefreshIntervalId);
      this.linkedReservationRefreshIntervalId = null;
    }
    this.reservationRealtimeSubscription?.unsubscribe();
    this.reservationRealtimeSubscription = null;
    this.reservationsRealtime.stopWatching('PRESTATAIRE');
    this.watchedReservationId = null;
  }

  private fetchLinkedReservationStatus(reservationId: string): void {
    this.proposalService.getReservation(reservationId).subscribe({
      next: (reservation) => {
        this.linkedReservationStatus.set(reservation.statut);
        this.linkedReservationCancellationReason.set(reservation.raisonAnnulation);
      },
      error: () => undefined,
    });
  }

  private isLinkedReservationCancelled(): boolean {
    return this.linkedReservationStatus() === 'ANNULEE';
  }

  private validateClientDetailsStep(): boolean {
    const errors = this.collectClientDetailsErrors(true);

    this.clientDetailsErrors.set(errors);
    return Object.keys(errors).length === 0;
  }

  private collectClientDetailsErrors(
    triggerAvailabilityCheck: boolean,
  ): Partial<Record<ClientDetailsField, string>> {
    const errors: Partial<Record<ClientDetailsField, string>> = {};
    const service = this.currentService();

    if (!service) {
      errors.service = 'Choisissez le motif de prestation avant de continuer.';
    }

    const dateHeure = this.toIsoDateTime(this.appointmentDate());
    if (!dateHeure || !this.isValidAppointmentDate()) {
      errors.schedule = 'Choisissez une date et une heure futures pour le rendez-vous.';
    }

    if (this.isCheckingAvailability() || this.isLoadingAvailabilitySlots()) {
      errors.availability = 'Patientez pendant la vérification de la disponibilité du créneau.';
    } else if (service && dateHeure) {
      const availabilityStatus = this.availabilityStatus();
      if (!availabilityStatus || availabilityStatus.dateHeure !== dateHeure) {
        errors.availability = 'Sélectionnez un créneau disponible avant de continuer.';
        if (triggerAvailabilityCheck) {
          this.checkAvailabilityNow(service, dateHeure);
        }
      } else if (!availabilityStatus.available) {
        errors.availability = availabilityStatus.reason || 'Ce créneau n’est pas disponible.';
      }
    }

    if (this.isParcelDeliveryService()) {
      const describedParcels = this.parcels().filter(
        (parcel) => parcel.description.trim().length >= 3,
      );
      const pickupAddress = this.parcelPickupAddress().trim().replace(/\s+/g, ' ');
      const dropoffAddress = this.parcelDropoffAddress().trim().replace(/\s+/g, ' ');
      const pickupContact = this.parcelPickupContact();
      const dropoffContact = this.parcelDropoffContact();

      if (describedParcels.length === 0) {
        errors.parcels = 'Ajoutez au moins un colis avec une description claire.';
      }

      if (!this.parcelService.isValidContact(pickupContact)) {
        errors.pickupContact = "Renseignez le nom et le téléphone de l'expéditeur.";
      }

      if (pickupAddress.length < 5 || pickupAddress.length > 180) {
        errors.pickupAddress = 'Renseignez une adresse de départ entre 5 et 180 caractères.';
      }

      if (!this.parcelService.isValidContact(dropoffContact)) {
        errors.dropoffContact = 'Renseignez le nom et le téléphone du destinataire.';
      }

      if (dropoffAddress.length < 5 || dropoffAddress.length > 180) {
        errors.dropoffAddress = "Renseignez une adresse d'arrivée entre 5 et 180 caractères.";
      }

      return errors;
    }

    const address = this.resolveAppointmentAddress().replace(/\s+/g, ' ');
    if (address.length < 5 || address.length > 180) {
      errors.address = this.clientTravelsToProvider()
        ? 'Adresse du prestataire non renseignée pour ce service.'
        : 'Renseignez une adresse précise entre 5 et 180 caractères.';
    }

    return errors;
  }

  private validateReservationDraft(
    service: BackendProfessionalDetailService | null,
  ): ReservationDraft | null {
    if (!service) {
      this.feedback.info('Sélectionnez un service valide avant de confirmer.');
      return null;
    }

    if (this.customServiceName() && service.typePrix !== 'NEGOCIABLE') {
      this.feedback.info(
        'Ce prestataire doit avoir au moins un service négociable disponible pour recevoir une offre personnalisée.',
      );
      return null;
    }

    // A fixed parcel tariff is a price per kilometre: the amount is the quote.
    const amount =
      !this.customServiceName() && service.typePrix === 'FIXE'
        ? this.isParcelDeliveryService()
          ? this.parcelComputedPrice()
          : Math.trunc(Number(service.prix))
        : Math.trunc(Number(this.offerAmount()));
    if (this.isParcelDeliveryService() && (!Number.isFinite(amount) || amount <= 0)) {
      this.feedback.info(
        "Choisissez l'adresse de retrait et l'adresse de dépôt sur la carte pour calculer le prix de livraison.",
      );
      return null;
    }
    if (service.typePrix === 'FIXE' && (!Number.isFinite(amount) || amount <= 0)) {
      this.feedback.info('Ce service fixe doit avoir un tarif renseigné avant la réservation.');
      return null;
    }

    if (
      (this.customServiceName() || service.typePrix === 'NEGOCIABLE') &&
      (!Number.isFinite(amount) || amount < 500 || amount > 10_000_000)
    ) {
      this.feedback.info('Renseignez un montant entre 500 et 10 000 000 FCFA.');
      return null;
    }

    const dateHeure = this.toIsoDateTime(this.appointmentDate());
    if (!dateHeure || !this.isValidAppointmentDate()) {
      this.feedback.info('Choisissez une date et une heure future pour le rendez-vous.');
      return null;
    }

    if (this.isCheckingAvailability() || this.isLoadingAvailabilitySlots()) {
      this.feedback.info('Patientez pendant la vérification des créneaux.');
      return null;
    }

    const availabilityStatus = this.availabilityStatus();
    if (!availabilityStatus || availabilityStatus.dateHeure !== dateHeure) {
      this.feedback.info('Vérifiez la disponibilité du créneau avant de confirmer.');
      this.checkAvailabilityNow(service, dateHeure);
      return null;
    }

    if (!availabilityStatus.available) {
      this.feedback.info(availabilityStatus.reason || 'Ce créneau n’est pas disponible.');
      return null;
    }

    const adresseClient = (
      this.isParcelDeliveryService()
        ? this.parcelDropoffAddress()
        : this.clientTravelsToProvider()
          ? this.providerInterventionAddress()
          : this.address()
    )
      .trim()
      .replace(/\s+/g, ' ');
    if (adresseClient.length < 5 || adresseClient.length > 180) {
      this.feedback.info(
        this.clientTravelsToProvider()
          ? 'Adresse du prestataire non renseignée pour ce service.'
          : this.isParcelDeliveryService()
            ? "Renseignez une adresse d'arrivée précise entre 5 et 180 caractères."
            : 'Renseignez une adresse précise entre 5 et 180 caractères.',
      );
      return null;
    }

    if (
      !Number.isInteger(this.durationMinutes()) ||
      this.durationMinutes() < 5 ||
      this.durationMinutes() > 1440
    ) {
      this.feedback.info('La durée du rendez-vous est invalide.');
      return null;
    }

    const paymentMethod = this.selectedPayment();
    if (!this.paymentOptions.some((payment) => payment.id === paymentMethod)) {
      this.feedback.info('Sélectionnez un moyen de paiement valide.');
      return null;
    }

    return {
      service,
      amount,
      dateHeure,
      adresseClient,
      dureeMinutes: this.durationMinutes(),
      paymentMethod,
    };
  }

  private scheduleAvailabilityCheck(): void {
    if (this.availabilityCheckTimeoutId) {
      clearTimeout(this.availabilityCheckTimeoutId);
    }

    this.availabilityStatus.set(null);
    this.availabilityCheckTimeoutId = setTimeout(() => {
      const service = this.currentService();
      const date = this.appointmentDay();
      if (!service || !date) {
        this.isCheckingAvailability.set(false);
        this.isLoadingAvailabilitySlots.set(false);
        return;
      }

      this.loadAvailabilitySlots(service, date);
    }, 450);
  }

  private loadAvailabilitySlots(service: BackendProfessionalDetailService, date: string): void {
    this.isLoadingAvailabilitySlots.set(true);
    this.availabilitySlots.set([]);
    this.proposalService
      .listReservationAvailabilitySlots({
        professionalId: service.profilProfessionnelId,
        date,
        dureeMinutes: this.durationMinutes(),
        pauseMinutes: this.pauseMinutes(),
      })
      .subscribe({
        next: (result) => {
          if (this.appointmentDay() !== result.date) {
            return;
          }

          this.availabilitySlots.set(result.slots);
          const selectedIso = this.toIsoDateTime(this.appointmentDate());
          const selectedSlot = result.slots.find((slot) => slot.dateHeure === selectedIso);

          if (selectedSlot?.available) {
            this.selectAvailabilitySlot(selectedSlot);
          } else if (selectedSlot) {
            this.availabilityStatus.set({
              available: false,
              reason: selectedSlot.reason || 'Ce créneau n’est pas disponible.',
              professionalId: service.profilProfessionnelId,
              dateHeure: selectedSlot.dateHeure,
              dureeMinutes: this.durationMinutes(),
              withinAvailability: true,
              hasConflict: selectedSlot.status === 'RESERVED',
            });
          } else {
            this.availabilityStatus.set(null);
          }

          this.isLoadingAvailabilitySlots.set(false);
        },
        error: () => {
          this.availabilitySlots.set([]);
          this.availabilityStatus.set(null);
          this.isLoadingAvailabilitySlots.set(false);
        },
      });
  }

  private humanMapAddressLabel(value: string): string {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .join(', ');
  }

  private resolveCustomNegotiationService(
    current: BackendProfessionalDetailService | null,
  ): BackendProfessionalDetailService | null {
    if (!this.customServiceName()) {
      return current;
    }

    if (current?.estDisponible && current.typePrix === 'NEGOCIABLE') {
      return current;
    }

    return (
      (this.detail()?.services ?? []).find(
        (service) => service.estDisponible && service.typePrix === 'NEGOCIABLE',
      ) ?? null
    );
  }

  private refreshParcelDeliveryPriceEstimate(): void {
    if (!this.isParcelDeliveryService()) {
      this.resetParcelDeliveryPricing();
      return;
    }

    const pickup = this.parcelPickupAddress().trim();
    const dropoff = this.parcelDropoffAddress().trim();
    const serviceId = this.currentService()?.id;
    const pricePerKm = this.parcelPricePerKm();
    const requestId = ++this.parcelPriceRequestId;

    if (!serviceId || pickup.length < 5 || dropoff.length < 5 || pricePerKm <= 0) {
      this.parcelDistanceMeters.set(null);
      this.parcelQuotedAmount.set(0);
      this.isParcelPriceLoading.set(false);
      this.parcelPriceError.set(
        pricePerKm <= 0
          ? 'Tarif kilométrique non renseigné.'
          : 'Renseignez départ et arrivée pour calculer le prix.',
      );
      if (!this.isProviderProposalMode) {
        this.offerAmount.set(0);
      }
      return;
    }

    this.isParcelPriceLoading.set(true);
    this.parcelPriceError.set(null);
    // The server computes it: what is shown is what will be billed.
    this.appointmentsService
      .quoteParcelDelivery({ serviceId, pickupAddress: pickup, dropoffAddress: dropoff })
      .pipe(catchError(() => of(null)))
      .subscribe((quote) => {
        if (requestId !== this.parcelPriceRequestId) {
          return;
        }

        this.isParcelPriceLoading.set(false);
        this.parcelDistanceMeters.set(quote ? quote.distanceKm * 1000 : null);
        this.parcelQuotedAmount.set(quote?.amount ?? 0);
        this.parcelPriceError.set(
          quote ? null : 'Impossible de calculer le prix. Précisez les deux adresses.',
        );
        if (!this.isProviderProposalMode) {
          this.offerAmount.set(this.parcelComputedPrice());
        }
      });
  }

  private buildAcceptedNegotiationReservationPayload(
    proposal: NegotiationView,
  ): CreateReservationFromNegotiationPayload | null {
    const negotiatedDate = proposal.dateHeureProposee ? new Date(proposal.dateHeureProposee) : null;
    const negotiatedDateIsFuture = Boolean(
      negotiatedDate &&
      !Number.isNaN(negotiatedDate.getTime()) &&
      negotiatedDate.getTime() > Date.now(),
    );
    const dateHeure = negotiatedDateIsFuture
      ? negotiatedDate!.toISOString()
      : this.toIsoDateTime(this.appointmentDate());
    const adresseClient =
      proposal.adresseClientProposee?.trim() || this.resolveAppointmentAddress('').trim();
    const dureeMinutes = Number(proposal.dureeMinutesProposee ?? this.durationMinutes());
    const clientCoordinate = this.appointmentAddressCoordinate();

    return this.reservationBuilder.buildAcceptedNegotiationReservationPayload({
      proposal,
      dateHeure,
      adresseClient,
      clientLatitude: clientCoordinate?.latitude ?? null,
      clientLongitude: clientCoordinate?.longitude ?? null,
      dureeMinutes,
    });
  }

  private ensureFutureSlotForExpiredProposal(
    proposal: NegotiationView,
    service: BackendProfessionalDetailService,
  ): boolean {
    const negotiatedDate = proposal.dateHeureProposee ? new Date(proposal.dateHeureProposee) : null;
    if (
      negotiatedDate &&
      !Number.isNaN(negotiatedDate.getTime()) &&
      negotiatedDate.getTime() > Date.now()
    ) {
      return true;
    }

    const selectedDate = this.toIsoDateTime(this.appointmentDate());
    if (!selectedDate || !this.isValidAppointmentDate()) {
      this.feedback.info("L'ancien horaire est dépasse. Choisissez un nouveau créneau disponible.");
      this.openDetailsModal('schedule');
      return false;
    }

    const availability = this.availabilityStatus();
    if (!availability || availability.dateHeure !== selectedDate || !availability.available) {
      this.feedback.info(
        availability?.reason ||
          "L'ancien horaire est dépasse. Sélectionnez et vérifiez un nouveau créneau.",
      );
      this.openDetailsModal('schedule');
      this.checkAvailabilityNow(service, selectedDate);
      return false;
    }

    return true;
  }

  private resetParcelDeliveryPricing(): void {
    this.parcelPriceRequestId += 1;
    this.parcelDistanceMeters.set(null);
    this.parcelQuotedAmount.set(0);
    this.isParcelPriceLoading.set(false);
    this.parcelPriceError.set(null);
  }

  private serviceDurationMinutes(service: BackendProfessionalDetailService | null): number {
    return this.proposalState.serviceDurationMinutes(service);
  }

  private servicePauseMinutes(service: BackendProfessionalDetailService | null): number {
    return this.proposalState.servicePauseMinutes(service);
  }

  private checkAvailabilityNow(service: BackendProfessionalDetailService, dateHeure: string): void {
    this.isCheckingAvailability.set(true);
    this.proposalService
      .checkReservationAvailability({
        professionalId: service.profilProfessionnelId,
        dateHeure,
        dureeMinutes: this.durationMinutes(),
        pauseMinutes: this.pauseMinutes(),
      })
      .subscribe({
        next: (status) => {
          if (this.toIsoDateTime(this.appointmentDate()) === status.dateHeure) {
            this.availabilityStatus.set(status);
          }
          this.isCheckingAvailability.set(false);
        },
        error: () => {
          this.availabilityStatus.set({
            available: false,
            reason: 'Impossible de vérifier ce créneau pour le moment.',
            professionalId: service.profilProfessionnelId,
            dateHeure,
            dureeMinutes: this.durationMinutes(),
            withinAvailability: false,
            hasConflict: false,
          });
          this.isCheckingAvailability.set(false);
        },
      });
  }

  private buildFallbackReservationDraft(
    service: BackendProfessionalDetailService,
    fallbackAmount: number,
  ): ReservationDraft {
    const detail = this.detail();

    return this.reservationBuilder.buildFallbackReservationDraft({
      service,
      fallbackAmount,
      dateHeure:
        this.toIsoDateTime(this.appointmentDate()) ??
        this.getDefaultAppointmentDate().toISOString(),
      adresseClient: this.clientTravelsToProvider()
        ? this.providerInterventionAddress()
        : this.address().trim() || (detail ? this.resolveInitialAddress(detail) : ''),
      dureeMinutes: this.durationMinutes(),
      paymentMethod: this.selectedPayment(),
    });
  }

  private getDefaultAppointmentDate(): Date {
    return this.formatter.defaultAppointmentDate();
  }

  private toDateInputValue(date: Date): string {
    return this.formatter.toDateInputValue(date);
  }

  private toIsoDateTime(value: string): string | null {
    return this.formatter.toIsoDateTime(value);
  }

  private formatProposalDate(value: string): string {
    return this.formatter.formatProposalDate(value, this.formattedDate());
  }

  protected formatAmount(value: number): string {
    return this.formatter.formatAmount(value);
  }

  private clientLatestOfferAmount(): number {
    const proposal = this.pendingProposal();
    if (!proposal) return this.offerAmount();

    return (
      this.latestNegotiationOffer(proposal, 'CLIENT') ??
      Number(proposal.montantInitial || this.offerAmount())
    );
  }

  private latestNegotiationOffer(
    negotiation: NegotiationView,
    actor: 'CLIENT' | 'PRESTATAIRE',
  ): number | null {
    const offer = [...(negotiation.propositions ?? [])]
      .reverse()
      .find((item) => item.proposePar === actor);
    const amount = Number(offer?.montant);
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  }

  private formatDecimal(value: number, digits = 1): string {
    return this.formatter.formatDecimal(value, digits);
  }

  private toPositiveAmount(value: number | null | undefined): number | null {
    return this.formatter.toPositiveAmount(value);
  }

  private formatAcceptedDateTime(value: string): string {
    return this.formatter.formatAcceptedDateTime(value);
  }

  private formatAcceptedDate(value: string): string {
    return this.formatter.formatAcceptedDate(value);
  }

  private formatAcceptedTime(value: string): string {
    return this.formatter.formatAcceptedTime(value);
  }

  private truncate(value: string, maxLength: number): string {
    return this.formatter.truncate(value, maxLength);
  }
}
