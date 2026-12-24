import { ReservationMaterialListComponent } from '../../../../material-orders/presentation/components/reservation-material-list/reservation-material-list.component';
import { InvoiceDocumentService } from '../../../../../shared/documents/invoice-document.service';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import type { RemoteTrack } from 'livekit-client';
import {
  EMPTY,
  Observable,
  Subscription,
  catchError,
  distinctUntilChanged,
  finalize,
  firstValueFrom,
  from,
  merge,
  map,
  of,
  switchMap,
  timer,
} from 'rxjs';
import { AuthSessionService } from '../../../../../core/auth/auth-session.service';
import { AppFeedbackService } from '../../../../../core/feedback/app-feedback.service';
import { SenegalGeolocationService } from '../../../../../core/location/senegal-geolocation.service';
import { BackNavigationService } from '../../../../../core/navigation/back-navigation.service';
import { safeInternalUrl } from '../../../../../shared/utils/safe-internal-url';
import { userInitials } from '../../../../../shared/utils/user-initials';
import { AppStarRatingComponent } from '../../../../../shared/ui/app-star-rating/app-star-rating.component';
import { AppPresenceDotComponent } from '../../../../../shared/ui/app-presence-dot/app-presence-dot.component';
import { getHttpErrorMessage } from '../../../../../core/http/api-response.utils';
import { MessagesService } from '../../../../messages/data-access/messages.service';
import { MessagesRealtimeService } from '../../../../messages/data-access/messages-realtime.service';
import { ConversationMessage } from '../../../../messages/domain/models/messages.models';
import { MaterialOrdersService } from '../../../../material-orders/data-access/material-orders.service';
import { PharmacyOrderEntryComponent } from '../../../../pharmacy-orders/presentation/components/pharmacy-order-entry/pharmacy-order-entry.component';
import { PharmacyOrdersService } from '../../../../pharmacy-orders/data-access/pharmacy-orders.service';
import { OrderCompletionDocumentService } from '../../../../../shared/documents/order-completion-document.service';
import { AppointmentsService } from '../../../data-access/appointments.service';
import { DoctorSpaceService } from '../../../../medicine/data-access/doctor-space.service';
import { ReservationsRealtimeService } from '../../../data-access/reservations-realtime.service';
import {
  AppointmentTrackingView,
  AppointmentVehicleType,
  AppointmentView,
  MedicalPrescriptionPayload,
} from '../../../domain/appointments.models';
import {
  canRefundBeforeWork,
  hasCompletedCancellationRefund,
} from '../../../domain/refund-eligibility';
import { RefundConfirmationDialogComponent } from '../../components/refund-confirmation-dialog/refund-confirmation-dialog.component';
import { AppointmentDetailFormatService } from './appointment-detail-format.service';
import { AppointmentDocumentBuilderService } from './appointment-document-builder.service';
import { AppointmentDocumentRendererService } from './appointment-document-renderer.service';
import { AppointmentGeoService } from './appointment-geo.service';
import { AppointmentMedicalPrescriptionService } from './appointment-medical-prescription.service';
import { AppointmentNavigationService } from './appointment-navigation.service';
import {
  AppointmentRouteAlternativeView,
  AppointmentRouteOption,
  AppointmentRouteService,
} from './appointment-route.service';
import {
  AppointmentTrackingStep,
  AppointmentTrackingStepperComponent,
} from '../../components/appointment-tracking-stepper/appointment-tracking-stepper.component';
import { ProviderLocationService } from '../../../../tracking/data-access/provider-location.service';
import {
  TrackingLocationEvent,
  TrackingLocationUpdate,
  TrackingRealtimeService,
  TrackingRouteMetadataEvent,
  TrackingRouteSelection,
} from '../../../../tracking/data-access/tracking-realtime.service';
import { LatestPendingValue } from '../../../../tracking/data-access/latest-pending-value';
import { ScreenWakeLockService } from '../../../../tracking/data-access/screen-wake-lock.service';
import { findNavigationGuidance } from '../../../../tracking/presentation/navigation-guidance';
import { TrackingGoogleMapRendererService } from '../../../../tracking/presentation/tracking-google-map-renderer.service';
import { TrackingGeoapifyMapRendererService } from '../../../../tracking/presentation/tracking-geoapify-map-renderer.service';
import { TrackingMapRendererService } from '../../../../tracking/presentation/tracking-map-renderer.service';
import { TrackingArrivalStateService } from '../../../../tracking/state/tracking-arrival-state.service';
import { TrackingScenarioStateService } from '../../../../tracking/state/tracking-scenario-state.service';
import { TrackingScenarioViewContext } from '../../../../tracking/state/scenarios/tracking-scenario.types';
import { TrackingStore } from '../../../../tracking/state/tracking.store';
import {
  RouteRecalculationController,
  RouteRecalculationResult,
} from './route-recalculation.controller';
import { MapRouteResult } from '../../../../../shared/maps/map.models';
import { CallFacade } from '../../../../calls/application/call-facade.service';
import { CallsApiService } from '../../../../calls/data-access/calls-api.service';
import { CallLineStatusComponent } from '../../../../calls/presentation/call-line-status.component';
import { CallMediaTrackDirective } from '../../../../calls/presentation/call-media-track.directive';

const START_WINDOW_MINUTES = 15;

type MapCoordinate = { lat: number; lng: number };
type TrackingStepView = AppointmentTrackingStep;
type MedicalRecordKind = 'act' | 'vaccine' | 'treatment';
type RouteMatchMode = 'MATCHED' | 'SUSPECTED_OFF_ROUTE' | 'REROUTING' | 'JOINING_ROUTE';
type RouteRequestInput = {
  origin: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number };
  alternatives?: boolean;
};
type TeleconsultationDocumentPreview = {
  message: ConversationMessage;
  fileName: string;
  url: string;
  safeUrl: SafeResourceUrl;
  revokeAfterUse: boolean;
  kind: 'pdf' | 'image' | 'unsupported';
};

const ARRIVAL_DISTANCE_THRESHOLD_METERS = 120;
const TRACKING_FALLBACK_POLL_INTERVAL_MS = 2500;
const APPOINTMENT_STATE_FALLBACK_INITIAL_DELAY_MS = 400;
const APPOINTMENT_STATE_FALLBACK_INTERVAL_MS = 2500;
const PAYMENT_STATUS_REFRESH_INTERVAL_MS = 2500;
const LIVE_LOCATION_UPDATE_INTERVAL_MS = 1000;
const GPS_RECOVERY_DELAY_MS = 5_000;
const ROUTE_DEVIATION_RECALCULATION_COOLDOWN_MS = 3_000;
const ROUTE_RECALCULATION_STALE_AFTER_MS = 6_000;
const ROUTE_REQUEST_TIMEOUT_MS = 11_000;
const ROUTE_RESPONSE_MAX_ORIGIN_AGE_MS = 13_000;
const ROUTE_RESPONSE_MAX_ORIGIN_DRIFT_METERS = 80;
// Going back this far along the line means the traveller turned around.
const ROUTE_WRONG_WAY_METERS = 20;
const ROUTE_JOIN_CONFIRMATIONS_REQUIRED = 2;
const ROUTE_JOIN_TIMEOUT_MS = 8_000;
const ROUTE_JOIN_MIN_HEADING_SPEED_KMH = 5;
const ROUTE_JOIN_MAX_HEADING_DIFFERENCE_DEGREES = 70;
const ROUTE_RETRY_LIMIT = 3;
const PARCEL_VEHICLE_MARKERS: Record<AppointmentVehicleType, { imageUrl: string; label: string }> =
  {
    MOTO_SCOOTER: {
      imageUrl: '/vehicles/moto.png',
      label: 'Moto / Scooter',
    },
    VOITURE: {
      imageUrl: '/vehicles/voiture.png',
      label: 'Voiture',
    },
    CAMIONNETTE: {
      imageUrl: '/vehicles/camionnette.png',
      label: 'Camionnette',
    },
  };

type AppointmentDetailUiState = 'loading' | 'error' | 'closed' | 'working' | 'route' | 'upcoming';
type AppointmentStatus = AppointmentView['status'];

const CLOSED_APPOINTMENT_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  'ANNULEE',
  'NO_SHOW',
  'LITIGE',
]);
const TERMINAL_APPOINTMENT_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  'TERMINEE',
  ...CLOSED_APPOINTMENT_STATUSES,
]);
const LIVE_TRACKING_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  'PAYEE_SEQUESTRE',
  'EN_COURS',
]);

// Beyond this silence the marker on the map can no longer be trusted as live.
const STALE_POSITION_SECONDS = 30;
const LOST_SIGNAL_SECONDS = 8;

@Component({
  selector: 'app-appointment-detail-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    LucideAngularModule,
    AppStarRatingComponent,
    AppPresenceDotComponent,
    AppointmentTrackingStepperComponent,
    CallLineStatusComponent,
    CallMediaTrackDirective,
    ReservationMaterialListComponent,
    PharmacyOrderEntryComponent,
    RefundConfirmationDialogComponent,
  ],
  templateUrl: './appointment-detail-page.component.html',
  styleUrls: [
    './appointment-detail-page.component.scss',
    './appointment-detail-upcoming.component.scss',
    './appointment-detail-tracking.component.scss',
    './appointment-detail-map.component.scss',
    './appointment-detail-responsive.component.scss',
  ],
  providers: [
    TrackingStore,
    TrackingGoogleMapRendererService,
    TrackingGeoapifyMapRendererService,
    TrackingMapRendererService,
    TrackingArrivalStateService,
    TrackingScenarioStateService,
  ],
})
export class AppointmentDetailPageComponent implements AfterViewInit, OnDestroy, OnInit {
  @ViewChild('trackingMap')
  set trackingMapRef(value: ElementRef<HTMLElement> | undefined) {
    if (!value) {
      this.destroyRouteMap();
      return;
    }

    this.trackingMapElement = value?.nativeElement;
    window.setTimeout(() => void this.initializeGoogleMaps(), 0);
  }

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly appointmentsService = inject(AppointmentsService);
  private readonly reservationsRealtime = inject(ReservationsRealtimeService);
  private readonly messagesService = inject(MessagesService);
  private readonly messagesRealtime = inject(MessagesRealtimeService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly pharmacyOrders = inject(PharmacyOrdersService);
  private readonly materialOrders = inject(MaterialOrdersService);
  private readonly feedback = inject(AppFeedbackService);
  private readonly backNavigation = inject(BackNavigationService);
  private readonly authSession = inject(AuthSessionService);
  private readonly senegalGeolocation = inject(SenegalGeolocationService);
  private readonly trackingRealtime = inject(TrackingRealtimeService);
  private readonly providerLocation = inject(ProviderLocationService);
  private readonly trackingStore = inject(TrackingStore);
  private readonly screenWakeLock = inject(ScreenWakeLockService);
  private readonly arrivalState = inject(TrackingArrivalStateService);
  private readonly trackingScenario = inject(TrackingScenarioStateService);
  private readonly mapRenderer = inject(TrackingMapRendererService);
  private readonly formatter = inject(AppointmentDetailFormatService);
  private readonly geo = inject(AppointmentGeoService);
  private readonly navigationService = inject(AppointmentNavigationService);
  private readonly routeService = inject(AppointmentRouteService);
  private readonly invoiceDocuments = inject(InvoiceDocumentService);
  private readonly documentBuilder = inject(AppointmentDocumentBuilderService);
  private readonly doctorSpace = inject(DoctorSpaceService);
  private readonly documentRenderer = inject(AppointmentDocumentRendererService);
  private readonly orderCompletionDocument = inject(OrderCompletionDocumentService);
  private readonly medicalPrescriptionService = inject(AppointmentMedicalPrescriptionService);
  protected readonly calls = inject(CallFacade);
  private readonly callsApi = inject(CallsApiService);
  private trackingSubscription?: Subscription;
  private trackingLocationSubscription?: Subscription;
  private trackingRouteMetadataSubscription?: Subscription;
  private missionSubscription?: Subscription;
  private routeSelectionSubscription?: Subscription;
  private pendingRouteSelection: TrackingRouteSelection | null = null;
  private connectionSubscription?: Subscription;
  private appointmentStatePollingSubscription?: Subscription;
  private paymentStatusRefreshSubscription?: Subscription;
  private teleconsultationStatusSubscription?: Subscription;
  private reservationRealtimeSubscription?: Subscription;
  private teleconsultationMessageCreatedSubscription?: Subscription;
  private teleconsultationMessageDeletedSubscription?: Subscription;
  private providerLocationSubscription?: Subscription;
  private locationRecoveryTimeoutId?: number;
  private locationUpdateInFlight = false;
  private readonly pendingLocationUpdate = new LatestPendingValue<{
    appointmentId: string;
    location: TrackingLocationUpdate;
  }>();
  private elapsedClockInterval?: number;
  private routeCoordinates: Array<[number, number]> = [];
  private routeOptions: AppointmentRouteOption[] = [];
  private routeCoordinatesKey = '';
  private routeDestinationKey = '';
  private routeRequestedDestinationKey = '';
  private routeRequestBlockedUntilMs = 0;
  private routeDeviationRecalculationBlockedUntilMs = 0;
  private routeDeviationConfirmations = 0;
  private routeMatchMode: RouteMatchMode = 'MATCHED';
  private routeJoinConfirmations = 0;
  private routeJoinLastPositionTimestampMs: number | null = null;
  private routeJoinLastProgressMeters: number | null = null;
  private routeJoinStartedAtMs = 0;
  private routeJoinTimeoutId?: number;
  private routeJoinGeneration = 0;
  private componentDestroyed = false;
  private navigationRetryAttempts = 0;
  private lastOffRouteEvaluatedPositionTimestampMs: number | null = null;
  private routeCalculationStartedAtMs = 0;
  private routeSessionStartedAtMs = 0;
  private parcelDropoffTrackingPrepared = false;
  private parcelDropoffRouteObserved = false;
  private driverViewOffered = false;
  private routeProgressReference: [number, number][] | null = null;
  private routeMaxProgressMeters = 0;
  private parcelDropoffRouteSessionKey = '';
  private trackingMapElement?: HTMLElement;
  private lastResolvedDestinationAddress = '';
  private locationSharingBlockedUntilMs = 0;
  private navigationRetryTimeoutId?: number;
  private readonly routeRecalculation = new RouteRecalculationController<
    RouteRequestInput,
    MapRouteResult[]
  >(
    (input) => this.appointmentsService.computeRoutes(input),
    (result) => this.applyRouteRecalculationResult(result),
    ROUTE_REQUEST_TIMEOUT_MS,
  );
  private readonly routeRequestContext = new Map<
    number,
    {
      provider: [number, number];
      destination: [number, number];
      key: string;
      preserveCurrentRoute: boolean;
      fastReroute: boolean;
      requestedAtMs: number;
    }
  >();
  private medicalPrescriptionSaveVersion = 0;
  private medicalPrescriptionDraftDirty = false;
  protected readonly teleconsultationCompleted = signal(false);
  protected readonly teleconsultationCallEnded = signal(false);
  protected readonly isTeleconsultationEndConfirmationOpen = signal(false);
  protected readonly isPreparingTeleconsultationCall = signal(false);
  private readonly isAutoAcceptingTeleconsultationCall = signal(false);
  /** The video of the consultation is on this page. */
  protected readonly showsTeleconsultationVideo = computed(
    () =>
      this.isTeleconsultation() && this.isProviderWorking() && !this.teleconsultationCompleted(),
  );
  /** Waiting room or consultation: the call window would only cover this page. */
  private readonly teleconsultationOpenEffect = effect(() => {
    const status = this.appointment()?.status;
    this.calls.teleconsultationOpen.set(
      this.isTeleconsultation() &&
        !this.teleconsultationCompleted() &&
        (status === 'PAYEE_SEQUESTRE' || status === 'EN_COURS'),
    );
    this.calls.waitingRoomMedia.set({
      microphone: this.waitingRoomMicrophoneEnabled(),
      camera: this.waitingRoomCameraEnabled(),
    });
  });
  private refreshedForCallId: string | null = null;
  private readonly autoAcceptTeleconsultationCallEffect = effect(() => {
    const appointment = this.appointment();
    const call = this.calls.call();
    // Only the doctor's call for this consultation: any other one rings as usual.
    if (
      !appointment ||
      call?.phase !== 'INCOMING' ||
      !this.calls.isEmbeddedVideoSession() ||
      this.isAutoAcceptingTeleconsultationCall()
    ) {
      return;
    }
    if (!this.showsTeleconsultationVideo()) {
      // The doctor has just started: this page has not heard of it yet.
      if (this.refreshedForCallId === call.callId) return;
      this.refreshedForCallId = call.callId;
      untracked(() => this.refreshAppointmentState(appointment.id));
      return;
    }

    this.isAutoAcceptingTeleconsultationCall.set(true);
    void this.calls.accept().finally(() => this.isAutoAcceptingTeleconsultationCall.set(false));
  });
  private autoStartedTeleconsultationId: string | null = null;
  private readonly autoStartTeleconsultationCallEffect = effect(() => {
    const appointment = this.appointment();
    if (
      !appointment ||
      appointment.consultationType !== 'TELECONSULTATION' ||
      appointment.status !== 'EN_COURS' ||
      !this.isDoctorViewer() ||
      this.teleconsultationCompleted() ||
      this.calls.call() ||
      this.autoStartedTeleconsultationId === appointment.id
    ) {
      return;
    }

    this.autoStartedTeleconsultationId = appointment.id;
    void this.resumeOrStartTeleconsultation(appointment);
  });
  protected readonly teleconsultationMessages = signal<ConversationMessage[]>([]);
  protected readonly teleconsultationChatDraft = signal('');
  protected readonly isSendingTeleconsultationMessage = signal(false);
  protected readonly isUploadingTeleconsultationDocument = signal(false);
  protected readonly deletingTeleconsultationDocumentIds = signal<ReadonlySet<string>>(new Set());
  protected readonly teleconsultationDocumentPreview =
    signal<TeleconsultationDocumentPreview | null>(null);
  protected readonly teleconsultationDocumentZoom = signal(100);
  protected readonly teleconsultationDocuments = computed(() =>
    this.teleconsultationMessages().filter((message) => !!message.mediaUrl),
  );
  private readonly teleconsultationMessagesEffect = effect((onCleanup) => {
    const appointment = this.appointment();
    if (
      !appointment?.conversationId ||
      appointment.consultationType !== 'TELECONSULTATION' ||
      appointment.status !== 'EN_COURS'
    ) {
      this.teleconsultationMessages.set([]);
      return;
    }

    this.messagesRealtime.joinConversation(appointment.conversationId);
    const subscription = timer(0, 2500)
      .pipe(
        switchMap(() =>
          this.messagesService
            .listMessages(appointment.conversationId!, 50, 0)
            .pipe(catchError(() => of(this.teleconsultationMessages()))),
        ),
      )
      .subscribe((messages) => this.teleconsultationMessages.set(messages));
    onCleanup(() => subscription.unsubscribe());
  });
  private readonly teleconsultationRealtimeEndEffect = effect(() => {
    const endedCall = this.calls.lastEndedVideoCall();
    const appointment = this.appointment();
    if (
      !endedCall ||
      !appointment ||
      !this.isDoctorViewer() ||
      appointment.consultationType !== 'TELECONSULTATION' ||
      appointment.conversationId !== endedCall.conversationId ||
      this.teleconsultationCompleted()
    ) {
      return;
    }
    this.teleconsultationCallEnded.set(true);
  });
  /** Coming back from the scanner: the other screen may have moved the delivery on. */
  private readonly refreshParcelCheckpoints = (): void => {
    const appointment = this.appointment();
    if (appointment && this.isParcelTransportAppointment(appointment)) {
      this.refreshAppointmentState(appointment.id);
    }
  };

  protected readonly currentUser = this.authSession.currentUser;
  protected readonly appointment = signal<AppointmentView | null>(null);
  protected readonly tracking = this.trackingStore.tracking;
  protected readonly isLoading = signal(true);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly alertEnabled = signal(false);
  protected readonly isUpdatingStatus = signal(false);
  protected readonly refundConfirmationOpen = signal(false);
  protected readonly locationSharingState = signal<'active' | 'recovering' | 'unavailable'>(
    'active',
  );
  protected readonly nowMs = signal(Date.now());
  protected readonly waitingRoomMicrophoneEnabled = signal(true);
  protected readonly waitingRoomCameraEnabled = signal(true);
  protected readonly isHandlingPriceAdjustment = signal(false);
  protected readonly isRescheduleModalOpen = signal(false);
  protected readonly isPriceAdjustmentModalOpen = signal(false);
  protected readonly isReviewModalOpen = signal(false);
  protected readonly isReviewSuccessModalOpen = signal(false);
  protected readonly parcelContactsModal = signal<{
    sender: { name: string; phone: string };
    recipient: { name: string; phone: string };
  } | null>(null);
  protected readonly rescheduleDateTime = signal('');
  protected readonly priceAdjustmentForm = {
    proposedPrice: 0,
    reason: '',
  };
  protected readonly isSubmittingReview = signal(false);
  protected readonly reviewComment = signal('');
  protected readonly destinationCoordinates = signal<MapCoordinate | null>(null);
  protected readonly routeDistanceKm = signal<number | null>(null);
  protected readonly routeDurationMinutes = signal<number | null>(null);
  protected readonly routeStatus = signal<'idle' | 'calculating' | 'ready' | 'unavailable'>('idle');
  protected readonly isSatelliteMapEnabled = signal(false);
  protected readonly isMapFullscreen = signal(false);
  protected readonly isMapTopView = signal(true);
  protected readonly isNavigationVoiceEnabled = signal(true);
  protected readonly mapHeadingDegrees = signal(0);
  protected readonly selectedRouteId = signal('route-0');
  protected readonly routeAlternatives = signal<AppointmentRouteAlternativeView[]>([]);
  protected readonly routeActorArrivalConfirmed = signal(false);
  protected readonly medicalActs = signal<string[]>([]);
  protected readonly medicalVaccines = signal<string[]>([]);
  protected readonly medicalTreatments = signal<string[]>([]);
  protected readonly currentMedicalAct = signal('');
  protected readonly currentMedicalVaccine = signal('');
  protected readonly currentMedicalTreatment = signal('');
  protected readonly isPrescriptionPreviewOpen = signal(false);
  protected readonly prescriptionPreviewHtml = signal<SafeHtml | null>(null);
  protected readonly prescriptionPreviewLoading = signal(false);
  protected readonly prescriptionPreviewZoom = signal(1);
  private prescriptionPreviewVersion = 0;
  private prescriptionPreviewSource: AppointmentView | null = null;
  protected readonly destinationStatus = signal<'idle' | 'resolving' | 'ready' | 'unavailable'>(
    'idle',
  );
  protected readonly selectedRating = signal(0);
  protected readonly reviewStars = [1, 2, 3, 4, 5];
  protected readonly reviewCommentLength = computed(() => this.reviewComment().length);
  protected readonly canSubmitReview = computed(() => {
    const comment = this.reviewComment().trim();
    return (
      this.selectedRating() > 0 &&
      comment.length > 0 &&
      comment.length <= 500 &&
      !this.isSubmittingReview()
    );
  });
  protected readonly hasPendingPriceAdjustment = computed(() => {
    const appointment = this.appointment();
    return (
      appointment?.priceAdjustmentStatus === 'EN_ATTENTE_CLIENT' &&
      typeof appointment.proposedAdjustedPrice === 'number' &&
      Number.isFinite(appointment.proposedAdjustedPrice)
    );
  });
  protected readonly isClientViewer = computed(() => {
    const appointment = this.appointment();
    const currentUserId = this.currentUser()?.id;
    return (
      !!appointment &&
      !!currentUserId &&
      appointment.clientId === currentUserId &&
      !this.prefersProviderViewer(appointment, currentUserId)
    );
  });
  protected readonly isProviderViewer = computed(() => {
    const appointment = this.appointment();
    const currentUserId = this.currentUser()?.id;
    if (!appointment || !currentUserId) return false;

    return (
      appointment.professionalUserId === currentUserId &&
      (appointment.clientId !== currentUserId ||
        this.prefersProviderViewer(appointment, currentUserId))
    );
  });
  protected readonly isDoctorViewer = computed(
    () => this.isProviderViewer() && this.currentUser()?.role === 'MEDECIN',
  );
  /** No document and no medicine delivery for an empty prescription. */
  protected hasPrescription(appointment: AppointmentView): boolean {
    return this.medicalPrescriptionService.hasContent(
      this.medicalPrescriptionForDocument(appointment),
    );
  }
  protected readonly isMedicalAppointment = computed(() => {
    const appointment = this.appointment();
    if (!appointment) return false;
    if (this.isParcelTransportAppointment(appointment)) return false;
    if (appointment.professionalRole) return appointment.professionalRole === 'MEDECIN';
    if (this.isDoctorViewer()) return true;

    const searchable = [
      appointment.serviceCategoryName,
      appointment.specialty,
      appointment.serviceName,
      appointment.serviceDescription,
    ]
      .filter((value): value is string => Boolean(value?.trim()))
      .map((value) => this.normalizeTextForMatch(value))
      .join(' ');

    return /\b(sante|medical|medecin|consultation|teleconsultation|clinique|pharmacie|ordonnance|prescription)\b/.test(
      searchable,
    );
  });
  protected readonly shouldShowPrescriptionInProgress = computed(
    () => this.isMedicalAppointment() && (this.isDoctorViewer() || this.isClientViewer()),
  );
  protected readonly isTeleconsultation = computed(
    () => this.appointment()?.consultationType === 'TELECONSULTATION',
  );
  protected readonly canOpenMedicalPrescription = computed(
    () => !this.isTeleconsultation() || this.teleconsultationCompleted(),
  );
  protected readonly canManageProviderStatus = computed(() => {
    const appointment = this.appointment();
    return (
      this.isProviderViewer() &&
      !!appointment &&
      !this.isTerminalAppointmentStatus(appointment.status)
    );
  });
  protected readonly canCancelAppointment = computed(() => {
    const appointment = this.appointment();
    return (
      !!appointment &&
      !appointment.workStartedAt &&
      ['CONFIRMEE', 'PAYEE_SEQUESTRE', 'EN_COURS'].includes(appointment.status)
    );
  });
  protected readonly canClientRequestRefund = computed(() => {
    const appointment = this.appointment();
    return !!appointment && this.isClientViewer() && canRefundBeforeWork(appointment);
  });
  protected readonly hasCompletedRefund = computed(() => {
    const appointment = this.appointment();
    return !!appointment && this.isClientViewer() && hasCompletedCancellationRefund(appointment);
  });

  protected refundMethodLabel(appointment: AppointmentView): string {
    switch (appointment.paymentMethod) {
      case 'WAVE':
        return 'Wave';
      case 'ORANGE_MONEY':
        return 'Orange Money';
      case 'CARTE':
        return 'carte bancaire';
      default:
        return 'moyen de paiement initial';
    }
  }

  protected refundCompletedDate(appointment: AppointmentView): string | null {
    const raw = appointment.refund?.completedAt;
    if (!raw) return null;
    const date = new Date(raw);
    return Number.isNaN(date.getTime())
      ? null
      : new Intl.DateTimeFormat('fr-SN', {
          dateStyle: 'long',
          timeStyle: 'short',
          timeZone: 'Africa/Dakar',
        }).format(date);
  }

  protected refundMethodLogo(appointment: AppointmentView): string | null {
    switch (appointment.paymentMethod) {
      case 'WAVE':
        return '/wave.png';
      case 'ORANGE_MONEY':
        return '/Orange-Money-logo.png';
      case 'CARTE':
        return '/logo vissa.avif';
      default:
        return null;
    }
  }

  protected requestRefund(appointment: AppointmentView): void {
    if (!this.canClientRequestRefund() || this.isUpdatingStatus()) return;
    this.refundConfirmationOpen.set(true);
  }

  protected confirmRefund(): void {
    const appointment = this.appointment();
    if (!appointment || !this.refundConfirmationOpen() || this.isUpdatingStatus()) return;
    this.cancelAppointment(appointment);
  }
  protected readonly minRescheduleDateTime = computed(() =>
    this.formatter.toDateTimeLocalValue(new Date(Date.now() + 15 * 60 * 1000)),
  );
  protected readonly isAppointmentCompleted = computed(
    () => this.appointment()?.status === 'TERMINEE',
  );

  protected shouldShowMedicineDelivery(appointment: AppointmentView): boolean {
    return (
      this.isClientViewer() &&
      this.isMedicalAppointment() &&
      !this.isParcelTransportAppointment(appointment) &&
      appointment.status === 'TERMINEE' &&
      this.medicalPrescriptionForDocument(appointment).treatments.length > 0
    );
  }

  protected readonly isAppointmentClosed = computed(() => {
    const status = this.appointment()?.status;
    return !!status && this.isClosedAppointmentStatus(status);
  });
  protected readonly isDisputedAppointment = computed(
    () => this.appointment()?.status === 'LITIGE',
  );
  protected readonly currentPriceLabel = computed(() =>
    this.formatter.formatCurrency(this.appointment()?.agreedPrice ?? 0),
  );
  protected readonly finalPriceLabel = computed(() => {
    const appointment = this.appointment();
    return this.formatter.formatCurrency(
      appointment?.proposedAdjustedPrice ?? appointment?.agreedPrice ?? 0,
    );
  });
  protected readonly completedAtLabel = computed(() => {
    const tracking = this.tracking();
    const appointment = this.appointment();
    return this.formatter.formatTimeFromValue(
      tracking?.endedAt ||
        tracking?.updatedAt ||
        tracking?.lastPositionAt ||
        appointment?.scheduledAt,
    );
  });
  protected readonly completedPaymentLabel = computed(() => {
    const tracking = this.tracking();
    const appointment = this.appointment();
    return `Paiement confirmé le ${this.formatter.formatLongDateTime(
      tracking?.endedAt ||
        tracking?.updatedAt ||
        tracking?.lastPositionAt ||
        appointment?.scheduledAt,
    )}`;
  });
  protected readonly realDurationLabel = computed(() => {
    const tracking = this.tracking();
    const appointment = this.appointment();
    const startedAt = tracking?.startedAt ? new Date(tracking.startedAt) : null;
    const endedAt = tracking?.endedAt ? new Date(tracking.endedAt) : null;

    if (
      startedAt &&
      endedAt &&
      !Number.isNaN(startedAt.getTime()) &&
      !Number.isNaN(endedAt.getTime()) &&
      endedAt.getTime() > startedAt.getTime()
    ) {
      return `${Math.max(1, Math.round((endedAt.getTime() - startedAt.getTime()) / 60000))} min.`;
    }

    return `${appointment?.durationMinutes || 30} min.`;
  });
  protected readonly proposedAdjustedPriceLabel = computed(() =>
    this.formatter.formatCurrency(this.appointment()?.proposedAdjustedPrice ?? 0),
  );
  protected readonly priceAdjustmentDeltaLabel = computed(() => {
    const appointment = this.appointment();
    const currentPrice = appointment?.agreedPrice ?? 0;
    const proposedPrice = appointment?.proposedAdjustedPrice ?? 0;
    const delta = proposedPrice - currentPrice;
    const sign = delta >= 0 ? '+' : '-';
    return `${sign} ${this.formatter.formatCurrency(Math.abs(delta))}`;
  });
  protected readonly isProviderWorking = computed(() => {
    const appointment = this.appointment();
    if (!appointment || this.isAppointmentCompleted() || !this.canShowLiveTracking(appointment)) {
      return false;
    }

    // La presence est globale au professionnel et peut concerner une autre
    // mission. Seul le statut de cette reservation peut declarer son debut.
    return appointment.status === 'EN_COURS' && !!appointment.workStartedAt;
  });
  protected readonly isProviderOnTheWay = computed(() => {
    const appointment = this.appointment();
    if (!appointment || this.isAppointmentCompleted() || !this.canShowLiveTracking(appointment)) {
      return false;
    }

    return !this.isProviderWorking() && this.hasConfirmedRouteStart();
  });
  protected readonly canShowProviderStartAction = computed(
    () =>
      this.isProviderViewer() &&
      !this.isAppointmentCompleted() &&
      !this.isProviderWorking() &&
      (this.clientTravelsToProvider()
        ? this.hasTravelerArrivalConfirmation()
        : this.hasTravelerArrivedAtDestination()),
  );
  protected readonly isOperationalServiceDay = computed(() => {
    const appointment = this.appointment();
    return (
      !!appointment &&
      !this.isAppointmentCompleted() &&
      !this.isAppointmentClosed() &&
      this.canShowLiveTracking(appointment) &&
      (appointment.status === 'PAYEE_SEQUESTRE' || appointment.status === 'EN_COURS')
    );
  });
  protected readonly shouldShowOperationalMap = computed(
    () =>
      this.isProviderOnTheWay() ||
      this.hasTravelerArrivalConfirmation() ||
      this.isParcelDropoffNavigationActive(),
  );
  protected readonly hasActiveTrackingNavigation = computed(
    () =>
      !this.isAppointmentCompleted() &&
      (this.hasConfirmedRouteStart() ||
        this.trackingIndicatesArrival(this.tracking()) ||
        this.isArrivalPinned()),
  );
  private readonly lastSignalReceivedAt = signal(0);
  protected readonly stalePositionLabel = computed(() => {
    if (!this.hasActiveTrackingNavigation() || this.hasTravelerArrivalConfirmation()) return '';
    const tracking = this.tracking();
    const reportedAt = Date.parse(tracking?.lastPositionAt ?? '') || 0;
    const seenAt = Math.max(this.lastSignalReceivedAt(), reportedAt);
    const seconds = Math.floor((this.nowMs() - seenAt) / 1000);
    // A moving vehicle reports every second: a short silence already means a
    // lost signal. A parked phone may stay quiet much longer.
    const moving = (tracking?.lastSpeedKmh ?? 0) >= 10;
    if (!seenAt || seconds < (moving ? LOST_SIGNAL_SECONDS : STALE_POSITION_SECONDS)) return '';
    return seconds < 120
      ? `${moving ? 'Signal GPS faible · position' : 'Position'} il y a ${seconds} s`
      : `Position il y a ${Math.floor(seconds / 60)} min`;
  });
  protected readonly activeTrackingScenario = computed(() =>
    this.trackingScenario.scenarioFor(this.appointment(), this.isMedicalAppointment()),
  );
  protected readonly providerTravelsToClient = computed(() =>
    this.activeTrackingScenario().isProviderTraveler(),
  );
  protected readonly clientTravelsToProvider = computed(() =>
    this.activeTrackingScenario().isClientTraveler(),
  );
  protected readonly isParcelDeliveryFlow = computed(() =>
    this.activeTrackingScenario().isParcelDelivery(),
  );
  protected readonly isMedicineDelivery = computed(() => {
    const appointment = this.appointment();
    const notes = appointment?.notes?.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return (
      !!appointment &&
      this.isParcelTransportAppointment(appointment) &&
      /Type de livraison\s*:\s*Medicaments/i.test(notes ?? '')
    );
  });
  protected readonly isMaterialDelivery = computed(() => {
    const appointment = this.appointment();
    const notes = appointment?.notes?.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return (
      !!appointment &&
      this.isParcelTransportAppointment(appointment) &&
      /Type de livraison\s*:\s*Materiel(?: de prestation)?/i.test(notes ?? '')
    );
  });
  // The reservation status is what every phone agrees on.
  protected readonly isParcelPickupValidated = computed(() => {
    const status = this.appointment()?.status;
    return status === 'EN_COURS' || status === 'TERMINEE';
  });
  protected readonly isParcelDropoffValidated = computed(
    () => this.appointment()?.status === 'TERMINEE',
  );
  /** Closed because the recipient was away and the sender took it back. */
  protected readonly isParcelReturned = computed(
    () => this.appointment()?.notes?.startsWith('Colis retourne') ?? false,
  );
  /** Who hands the parcel over and who receives it, for the courier's card. */
  protected readonly parcelStops = computed(() => {
    const notes = this.appointment()?.notes ?? null;
    return [
      { label: 'Retrait', key: 'Expediteur' as const, address: this.parcelPickupAddress() },
      { label: 'Remise', key: 'Destinataire' as const, address: this.parcelDropoffAddress() },
    ].map(({ label, key, address }) => ({
      label,
      address,
      ...this.parseParcelContact(notes, key),
    }));
  });
  protected readonly parcelPickupAddress = computed(() => {
    const appointment = this.appointment();
    return this.extractAppointmentNoteValue(appointment?.notes ?? null, 'Départ colis') ?? '';
  });
  protected readonly parcelDropoffAddress = computed(() => {
    const appointment = this.appointment();
    return (
      this.extractAppointmentNoteValue(appointment?.notes ?? null, 'Arrivée destinataire') ??
      appointment?.addressLabel ??
      ''
    );
  });
  protected readonly isParcelDropoffNavigationActive = computed(
    () =>
      this.isParcelDeliveryFlow() &&
      this.isProviderWorking() &&
      !this.isParcelDropoffValidated() &&
      !this.isAppointmentCompleted(),
  );
  protected readonly isParcelAwaitingPickupScan = computed(
    () =>
      this.isParcelDeliveryFlow() &&
      this.hasTravelerArrivedAtDestination() &&
      !this.isProviderWorking() &&
      !this.isParcelPickupValidated(),
  );
  protected readonly isParcelAwaitingDropoffScan = computed(
    () =>
      this.isParcelDropoffNavigationActive() &&
      this.hasTravelerArrivedAtDestination() &&
      !this.isParcelDropoffValidated(),
  );
  protected readonly isRouteActorViewer = computed(() =>
    this.clientTravelsToProvider() ? !this.isProviderViewer() : this.isProviderViewer(),
  );
  protected readonly trackedTravelerName = computed(() => {
    return this.activeTrackingScenario().trackedTravelerName(this.appointment());
  });
  protected readonly trackedTravelerRoleLabel = computed(() =>
    this.activeTrackingScenario().trackedTravelerRoleLabel(),
  );
  protected readonly statusLabel = computed(() => {
    const status = this.appointment()?.status;
    if (status === 'NO_SHOW') return 'Absence du client';
    if (status === 'ANNULEE') return 'Rendez-vous annulé';
    if (this.isAppointmentCompleted()) return 'Prestation terminée';
    if (this.hasTravelerArrivedAtDestination()) return 'Sur place';
    if (this.isProviderWorking()) return 'Prestation en cours';
    if (this.isProviderOnTheWay()) return 'Prestation en route';
    return 'Prestation prévue';
  });
  protected readonly trackingLatitude = computed(() => this.tracking()?.lastLatitude ?? null);
  protected readonly trackingLongitude = computed(() => this.tracking()?.lastLongitude ?? null);
  protected readonly hasTrackingCoordinates = computed(() => {
    const latitude = this.trackingLatitude();
    const longitude = this.trackingLongitude();
    return (
      typeof latitude === 'number' &&
      typeof longitude === 'number' &&
      this.geo.isCoordinateInSenegal(latitude, longitude)
    );
  });
  protected readonly canStartRouteToday = computed(() => {
    const appointment = this.appointment();
    return (
      !!appointment &&
      !this.isAppointmentCompleted() &&
      !this.isAppointmentClosed() &&
      appointment.status === 'PAYEE_SEQUESTRE'
    );
  });
  protected readonly canProviderMarkOnTheWay = computed(() => {
    const appointment = this.appointment();
    return (
      !!appointment &&
      this.canManageProviderStatus() &&
      appointment.status === 'PAYEE_SEQUESTRE' &&
      this.providerTravelsToClient() &&
      !this.isProviderOnTheWay() &&
      !this.isProviderWorking() &&
      !this.hasTravelerArrivedAtDestination() &&
      this.canStartRouteToday()
    );
  });
  protected readonly canMarkTravelerOnTheWay = computed(() => {
    const appointment = this.appointment();
    return (
      !!appointment &&
      !this.isTeleconsultation() &&
      appointment.status === 'PAYEE_SEQUESTRE' &&
      this.canStartRouteToday() &&
      this.isRouteActorViewer() &&
      !this.isProviderOnTheWay() &&
      !this.isProviderWorking() &&
      !this.hasTravelerArrivedAtDestination()
    );
  });
  protected readonly canShareTravelerLocation = computed(
    () => this.isRouteActorViewer() && this.isProviderOnTheWay() && !this.isProviderWorking(),
  );
  protected readonly hasTravelerArrivalConfirmation = computed(() =>
    this.clientTravelsToProvider()
      ? this.routeActorArrivalConfirmed() ||
        this.isArrivalPinned() ||
        this.trackingHasExplicitClientArrival(this.tracking())
      : this.trackingIndicatesArrival(this.tracking()),
  );
  protected readonly hasTravelerArrivedAtDestination = computed(() => {
    this.arrivalState.version();
    if (this.isArrivalPinned()) return true;
    if (this.routeActorArrivalConfirmed()) return true;
    if (this.hasTravelerArrivalConfirmation()) return true;
    if (!this.hasConfirmedRouteStart() && !this.isProviderWorking()) return false;
    return false;
  });
  // The backend only lets a paid reservation start from 15 minutes before its time slot.
  protected readonly startWindowOpensAtMs = computed(() => {
    const scheduledAtMs = new Date(this.appointment()?.scheduledAt ?? '').getTime();
    return Number.isFinite(scheduledAtMs) ? scheduledAtMs - START_WINDOW_MINUTES * 60_000 : null;
  });
  protected readonly isStartWindowOpen = computed(() => {
    const opensAtMs = this.startWindowOpensAtMs();
    return opensAtMs === null || this.nowMs() >= opensAtMs;
  });
  protected readonly startWindowHint = computed(() => {
    const opensAtMs = this.startWindowOpensAtMs();
    if (
      opensAtMs === null ||
      this.isStartWindowOpen() ||
      this.appointment()?.status !== 'PAYEE_SEQUESTRE'
    ) {
      return null;
    }
    const opensAt = new Date(opensAtMs);
    const time = opensAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const sameDay = opensAt.toDateString() === new Date(this.nowMs()).toDateString();
    const day = opensAt.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
    return sameDay ? `Disponible à partir de ${time}.` : `Disponible à partir du ${day} à ${time}.`;
  });
  protected readonly canProviderStartWork = computed(() => {
    const appointment = this.appointment();
    if (
      !appointment ||
      !this.canManageProviderStatus() ||
      appointment.status !== 'PAYEE_SEQUESTRE' ||
      !this.isStartWindowOpen()
    ) {
      return false;
    }

    if (this.isParcelTransportAppointment(appointment)) {
      return this.isParcelPickupValidated();
    }

    if (this.clientTravelsToProvider()) {
      return this.hasTravelerArrivedAtDestination();
    }

    return this.canStartRouteToday() && this.hasTravelerArrivedAtDestination();
  });
  protected readonly canTravelerMarkArrived = computed(() => {
    const appointment = this.appointment();
    if (
      appointment &&
      this.isParcelTransportAppointment(appointment) &&
      this.isProviderViewer() &&
      this.isParcelDropoffNavigationActive()
    ) {
      return !this.hasTravelerArrivedAtDestination();
    }

    return (
      !!appointment &&
      appointment.status === 'PAYEE_SEQUESTRE' &&
      this.isRouteActorViewer() &&
      this.isProviderOnTheWay() &&
      !this.isProviderWorking()
    );
  });
  protected readonly canProviderCompleteWork = computed(() => {
    const appointment = this.appointment();
    const isWorkStarted = !!appointment?.workStartedAt;
    return (
      !!appointment &&
      this.canManageProviderStatus() &&
      isWorkStarted &&
      (!this.isParcelTransportAppointment(appointment) || this.isParcelDropoffValidated())
    );
  });
  protected readonly canProviderMarkClientAbsent = computed(() => {
    const appointment = this.appointment();
    return (
      !!appointment &&
      this.canManageProviderStatus() &&
      !this.isAppointmentInFuture(appointment) &&
      (appointment.status === 'PAYEE_SEQUESTRE' || appointment.status === 'EN_COURS')
    );
  });
  protected readonly isPaymentRequired = computed(() => {
    const status = this.appointment()?.status;
    return status === 'CONFIRMEE';
  });
  protected readonly canClientPayAppointment = computed(() => {
    const appointment = this.appointment();
    return (
      !!appointment &&
      this.isPaymentRequired() &&
      this.isClientViewer() &&
      !this.isAppointmentClosed()
    );
  });
  protected readonly operationalStatusTitle = computed(() => {
    const status = this.appointment()?.status;
    if (status === 'PAYEE_SEQUESTRE') return 'Prêt à démarrer';
    if (status === 'EN_COURS') return 'Prestation en cours';
    if (status === 'CONFIRMEE') return 'Paiement à finaliser';
    return 'Statut du rendez-vous';
  });
  protected readonly operationalStatusDescription = computed(() => {
    const status = this.appointment()?.status;
    if (status === 'PAYEE_SEQUESTRE') {
      return 'Le paiement est séquestré. Le prestataire peut activer le trajet puis commencer la prestation le jour du rendez-vous.';
    }
    if (status === 'EN_COURS') {
      return 'La prestation a démarré. Le prestataire peut la marquer comme terminée après intervention.';
    }
    if (status === 'CONFIRMEE') {
      return this.isProviderViewer()
        ? "Le partage de position et les actions de trajet restent bloqués tant que le client n'a pas finalisé le paiement."
        : 'Finalisez le paiement pour débloquer le bouton de partage de position et les actions de trajet.';
    }
    return 'Consultez le statut avant de poursuivre les actions sur ce rendez-vous.';
  });
  protected readonly remainingDistanceLabel = computed(() => {
    if (!this.isProviderOnTheWay()) return 'Suivi inactif';
    const serverDistance = this.tracking()?.route?.distanceRemainingMeters;
    if (typeof serverDistance === 'number' && serverDistance > 0) {
      return `${this.formatter.formatDistance(serverDistance / 1000)} restants`;
    }
    const routeDistance = this.routeDistanceKm();
    if (routeDistance !== null && routeDistance > 0) {
      return `${this.formatter.formatDistance(routeDistance)} restants`;
    }
    if (!this.hasTrackingCoordinates()) {
      return 'Position réelle du prestataire en attente';
    }
    if (this.destinationStatus() !== 'ready') {
      return "Adresse d'intervention en cours de localisation";
    }
    if (this.routeStatus() === 'calculating') return "Calcul de l'itinéraire en cours";
    return 'Itinéraire routier indisponible';
  });
  protected readonly estimatedArrivalMinutes = computed(() => {
    const serverDuration = this.tracking()?.route?.durationRemainingSeconds;
    if (typeof serverDuration === 'number' && serverDuration > 0) {
      return Math.max(1, Math.round(serverDuration / 60));
    }
    const minutes = this.routeDurationMinutes();
    return minutes !== null && minutes > 0 ? minutes : 0;
  });
  protected readonly routeProgress = computed(() => {
    if (this.isProviderWorking() && !this.isParcelDropoffNavigationActive()) return 100;
    const minutes = this.estimatedArrivalMinutes();
    if (minutes <= 0) return 0;
    return Math.max(18, Math.min(82, 100 - minutes * 4));
  });
  protected readonly routeProgressLabel = computed(() => `${this.routeProgress()}%`);
  private parcelTrackingStepIndex(): number {
    if (this.isAppointmentCompleted() || this.isParcelDropoffValidated()) return 4;
    if (this.isParcelAwaitingDropoffScan()) return 4;
    if (this.isParcelDropoffNavigationActive()) return 3;
    if (this.isParcelAwaitingPickupScan() || this.isParcelPickupValidated()) return 2;
    if (this.isProviderOnTheWay() || this.hasConfirmedRouteStart()) return 1;
    return 0;
  }

  protected readonly trackingCurrentStepIndex = computed(() => {
    if (this.isTeleconsultation()) {
      if (this.isAppointmentCompleted()) return 3;
      if (this.teleconsultationCompleted()) return 2;
      if (this.isProviderWorking() || this.appointment()?.status === 'EN_COURS') return 1;
      return 0;
    }
    if (this.isAppointmentCompleted()) return this.isParcelDeliveryFlow() ? 4 : 3;
    if (this.isParcelDeliveryFlow()) {
      return this.parcelTrackingStepIndex();
    }
    if (this.isProviderWorking() || this.appointment()?.status === 'EN_COURS') return 2;
    if (this.hasExplicitTravelerArrival()) return 1;
    if (this.isProviderOnTheWay() || this.hasConfirmedRouteStart()) return 1;
    return 0;
  });
  protected readonly trackingStepProgress = computed(() =>
    Math.round((this.trackingCurrentStepIndex() / (this.isParcelDeliveryFlow() ? 4 : 3)) * 100),
  );
  protected readonly trackingTimelineSteps = computed<TrackingStepView[]>(() => {
    const activeIndex = this.trackingCurrentStepIndex();
    const baseSteps = this.activeTrackingScenario().clientTimelineSteps(
      this.trackingScenarioContext(),
    );
    const steps = this.isTeleconsultation()
      ? [
          { label: 'Confirmé', description: 'Rendez-vous vidéo planifié', icon: 'calendar-days' },
          { label: 'Consultation', description: 'Session vidéo sécurisée', icon: 'video' },
          { label: 'Prescription', description: 'Ordonnance médicale', icon: 'file-text' },
          { label: 'Terminé', description: 'Consultation clôturée', icon: 'check' },
        ]
      : baseSteps;
    // Unpaid bookings are not confirmed yet.
    const unpaid = this.isPaymentRequired();
    return steps.map(
      (step, index): TrackingStepView => ({
        ...step,
        label: unpaid && index === 0 ? 'À payer' : step.label,
        state: index < activeIndex ? 'done' : index === activeIndex ? 'active' : 'pending',
      }),
    );
  });
  protected readonly providerTrackingCurrentStepIndex = computed(() => {
    if (this.isTeleconsultation()) {
      if (this.isAppointmentCompleted()) return 3;
      if (this.teleconsultationCompleted()) return 2;
      if (this.isProviderWorking() || this.appointment()?.status === 'EN_COURS') return 1;
      return 0;
    }
    if (this.isAppointmentCompleted()) return this.isParcelDeliveryFlow() ? 4 : 3;
    if (this.isParcelDeliveryFlow()) {
      return this.parcelTrackingStepIndex();
    }
    if (this.isProviderWorking() || this.appointment()?.status === 'EN_COURS') return 2;
    if (this.hasExplicitTravelerArrival()) return 1;
    if (this.isProviderOnTheWay() || this.hasConfirmedRouteStart()) return 1;
    return 0;
  });
  protected readonly providerTrackingStepProgress = computed(() =>
    Math.round(
      (this.providerTrackingCurrentStepIndex() / (this.isParcelDeliveryFlow() ? 4 : 3)) * 100,
    ),
  );
  protected readonly providerTrackingTimelineSteps = computed<TrackingStepView[]>(() => {
    const activeIndex = this.providerTrackingCurrentStepIndex();
    const baseSteps = this.activeTrackingScenario().providerTimelineSteps(
      this.trackingScenarioContext(),
    );
    const steps = this.isTeleconsultation()
      ? [
          { label: 'Planifié', description: 'Rendez-vous vidéo confirmé', icon: 'calendar-days' },
          { label: 'Consultation', description: 'Session vidéo sécurisée', icon: 'video' },
          { label: 'Prescription', description: 'Ordonnance médicale', icon: 'file-text' },
          { label: 'Clôture', description: 'Consultation terminée', icon: 'check' },
        ]
      : baseSteps;
    return steps.map((step, index) => ({
      ...step,
      state: index < activeIndex ? 'done' : index === activeIndex ? 'active' : 'pending',
    }));
  });
  protected readonly providerConsoleEyebrow = computed(() => {
    if (this.isTeleconsultation() && this.isAppointmentCompleted()) {
      return 'Téléconsultation terminée';
    }
    if (this.isAppointmentCompleted()) return 'Mission clôturée';
    if (this.isTeleconsultation()) return 'Téléconsultation programmée';
    if (this.isParcelDeliveryFlow() && this.isParcelAwaitingPickupScan())
      return "Arrive chez l'expéditeur";
    if (this.isParcelDeliveryFlow() && this.isParcelAwaitingDropoffScan())
      return 'Arrive chez le destinataire';
    if (this.isParcelDropoffNavigationActive()) return 'Navigation vers le destinataire';
    if (this.isProviderWorking()) return 'Temps de travail écoulé';
    if (this.isProviderOnTheWay()) return `Navigation vers ${this.clientFirstNameLabel()}`;
    return this.activeTrackingScenario().providerIdleEyebrow();
  });
  protected readonly providerConsoleTitle = computed(() => {
    const appointment = this.appointment();
    if (this.isTeleconsultation() && this.isAppointmentCompleted()) {
      return 'Consultation terminée';
    }
    if (this.isAppointmentCompleted()) {
      return this.isMedicalAppointment() ? 'Consultation terminée' : 'Mission terminée';
    }
    if (this.isParcelDeliveryFlow() && this.isParcelAwaitingPickupScan())
      return "Sur place chez l'expéditeur";
    if (this.isParcelDeliveryFlow() && this.isParcelAwaitingDropoffScan())
      return 'Sur place chez le destinataire';
    if (this.isParcelDropoffNavigationActive()) return this.routeEtaLabel();
    if (this.isProviderWorking()) return this.providerElapsedWorkLabel();
    if (this.isProviderOnTheWay()) return this.routeEtaLabel();
    return appointment?.timeLabel ?? '--h--';
  });
  protected readonly providerConsoleDescription = computed(() => {
    if (this.isTeleconsultation() && this.isAppointmentCompleted()) {
      return 'La téléconsultation est terminée. Le dossier médical et les documents du patient restent accessibles.';
    }
    if (this.isPaymentRequired() && !this.isAppointmentClosed()) {
      return 'En attente du paiement du client. Vous pourrez démarrer dès qu’il aura payé.';
    }
    if (this.isAppointmentCompleted()) {
      return `Paiement de ${this.finalPriceLabel()} libéré, commission Jokko déduite. ${this.isMedicalAppointment() ? 'Le patient' : 'Le client'} recevra sa facture PDF immédiatement.`;
    }
    if (this.isTeleconsultation()) {
      return this.isProviderWorking()
        ? 'La téléconsultation est en cours avec le patient.'
        : "Ouvrez la téléconsultation à l'heure du rendez-vous pour rejoindre le patient en vidéo.";
    }
    if (this.isParcelDeliveryFlow()) {
      if (this.isParcelAwaitingPickupScan()) {
        return this.isMedicineDelivery()
          ? 'Vous êtes à la pharmacie. Scannez le QR de retrait pour confirmer la prise en charge des médicaments.'
          : this.isMaterialDelivery()
            ? 'Vous êtes à la quincaillerie. Scannez le QR de retrait pour confirmer la prise en charge du matériel.'
            : "Vous êtes chez l'expéditeur. La caméra va scanner le QR de retrait pour confirmer la prise en charge.";
      }
      if (this.isParcelAwaitingDropoffScan()) {
        return this.isMedicineDelivery()
          ? 'Vous êtes chez le client. Scannez le QR de remise pour confirmer la remise des médicaments.'
          : this.isMaterialDelivery()
            ? 'Vous êtes chez le client. Scannez le QR de remise pour confirmer la remise du matériel.'
            : 'Vous êtes chez le destinataire. La caméra va scanner le QR de remise pour confirmer la livraison.';
      }
      if (this.isParcelDropoffNavigationActive()) {
        return this.isMedicineDelivery()
          ? 'Vous transportez les médicaments vers le client. Confirmez votre arrivée une fois à son adresse.'
          : this.isMaterialDelivery()
            ? 'Vous transportez le matériel vers le client. Confirmez votre arrivée une fois à son adresse.'
            : 'Vous êtes en route vers le destinataire. Confirmez votre arrivée une fois sur place.';
      }
      if (this.isProviderOnTheWay()) {
        return this.isMedicineDelivery()
          ? 'Vous êtes en route vers la pharmacie pour récupérer les médicaments du client.'
          : this.isMaterialDelivery()
            ? 'Vous êtes en route vers la quincaillerie pour récupérer le matériel du client.'
            : "Vous êtes en route vers l'expéditeur pour récupérer le colis.";
      }
      return this.isMedicineDelivery()
        ? 'Démarrez la livraison pour partager votre position et rejoindre la pharmacie.'
        : this.isMaterialDelivery()
          ? 'Démarrez la livraison pour partager votre position et rejoindre la quincaillerie.'
          : 'Démarrez la livraison pour partager votre position et rejoindre le point de retrait.';
    }
    if (this.isProviderWorking()) {
      return this.appointment()?.serviceName ?? 'Intervention en cours';
    }
    if (this.isProviderOnTheWay()) {
      return this.navigationInstruction().instruction;
    }
    return this.activeTrackingScenario().providerIdleDescription();
  });
  protected readonly providerElapsedWorkLabel = computed(() => {
    const appointment = this.appointment();
    if (!appointment) return '00:00:00';
    const tracking = this.tracking();
    // The work itself, not the trip that led to it.
    const startedAt =
      appointment.workStartedAt ||
      tracking?.startedAt ||
      tracking?.updatedAt ||
      tracking?.lastPositionAt ||
      appointment.scheduledAt;
    const start = new Date(startedAt);
    if (Number.isNaN(start.getTime())) return '00:00:00';
    const elapsed = Math.max(0, this.nowMs() - start.getTime());
    const hours = Math.floor(elapsed / 3_600_000);
    const minutes = Math.floor((elapsed % 3_600_000) / 60_000);
    const seconds = Math.floor((elapsed % 60_000) / 1000);
    return `${hours.toString().padStart(2, '0')}:${minutes
      .toString()
      .padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  });
  protected readonly providerPrimaryActionLabel = computed(() => {
    if (this.isAppointmentCompleted()) return 'Voir le récapitulatif';
    if (this.isTeleconsultation()) {
      return this.isProviderWorking()
        ? 'Clôturer la téléconsultation'
        : 'Ouvrir la téléconsultation';
    }
    if (this.isParcelDeliveryFlow()) {
      if (this.isParcelAwaitingPickupScan()) return 'Scanner le QR de retrait';
      if (this.isParcelPickupValidated() && !this.isProviderWorking()) {
        return this.isMedicineDelivery()
          ? 'Livrer les médicaments au client'
          : this.isMaterialDelivery()
            ? 'Livrer le matériel au client'
            : 'Partir livrer le colis';
      }
      if (this.isParcelAwaitingDropoffScan()) return 'Scanner le QR de remise';
      if (this.isParcelDropoffValidated()) return 'Livraison terminée';
      if (this.isParcelDropoffNavigationActive()) return 'Sur place';
      if (this.isProviderOnTheWay()) return 'Sur place';
      return 'Commencer la livraison';
    }
    if (this.isProviderWorking()) return "Clôturer l'intervention";
    if (this.clientTravelsToProvider() && this.hasTravelerArrivalConfirmation()) {
      return this.isMedicalAppointment() ? 'Commencer la consultation' : 'Commencer la prestation';
    }
    if (this.isProviderOnTheWay()) {
      return this.activeTrackingScenario().providerOnTheWayActionLabel(
        this.trackingScenarioContext(),
      );
    }
    if (this.canMarkTravelerOnTheWay()) return 'Démarrer le trajet';
    return this.activeTrackingScenario().providerWaitingActionLabel();
  });
  protected readonly canUseProviderPrimaryAction = computed(() => {
    if (this.isAppointmentCompleted()) return true;
    if (this.isTeleconsultation()) {
      if (this.isProviderWorking()) return this.canProviderCompleteWork();
      return this.appointment()?.status === 'PAYEE_SEQUESTRE' && this.canStartRouteToday();
    }
    if (this.isParcelDeliveryFlow()) return this.canUseParcelActionButton();
    if (this.isProviderWorking()) return this.canProviderCompleteWork();
    if (
      this.isProviderOnTheWay() ||
      (this.clientTravelsToProvider() && this.hasTravelerArrivalConfirmation())
    ) {
      return this.canProviderStartWork();
    }
    return this.canMarkTravelerOnTheWay();
  });
  protected readonly providerPrimaryActionIcon = computed(() => {
    if (this.isAppointmentCompleted()) return 'receipt';
    if (this.isTeleconsultation()) return this.isProviderWorking() ? 'check' : 'video';
    if (this.isParcelDeliveryFlow()) {
      if (this.isParcelAwaitingPickupScan() || this.isParcelAwaitingDropoffScan()) {
        return 'maximize-2';
      }
      if (this.isParcelDropoffValidated()) return 'check';
      if (this.isProviderOnTheWay() || this.isParcelDropoffNavigationActive()) return 'map-pin';
      return 'send';
    }
    if (this.isProviderWorking()) return 'check';
    if (
      this.isProviderOnTheWay() ||
      (this.clientTravelsToProvider() && this.hasTravelerArrivalConfirmation())
    ) {
      return 'map-pin';
    }
    return 'send';
  });
  protected readonly clientFirstNameLabel = computed(() => {
    const name = this.appointment()?.clientName?.trim();
    if (!name) return 'le client';
    return name.split(/\s+/)[0] || name;
  });
  protected readonly providerFirstNameLabel = computed(() => {
    const name = this.appointment()?.doctorName?.trim();
    if (!name) return 'Le professionnel';
    return name.split(/\s+/)[0] || name;
  });
  protected readonly providerRoleLabel = computed(() => {
    const appointment = this.appointment();
    return this.providerExpertiseLabel(appointment).toLocaleLowerCase('fr-FR');
  });
  protected readonly trackingScenarioContext = computed<TrackingScenarioViewContext>(() => ({
    appointmentCompleted: this.isAppointmentCompleted(),
    providerWorking: this.isProviderWorking(),
    providerOnTheWay: this.isProviderOnTheWay(),
    travelerArrived: this.hasTravelerArrivedAtDestination(),
    parcelPickupValidated: this.isParcelPickupValidated(),
    parcelDropoffValidated: this.isParcelDropoffValidated(),
    parcelDropoffNavigationActive: this.isParcelDropoffNavigationActive(),
    parcelAwaitingPickupScan: this.isParcelAwaitingPickupScan(),
    parcelAwaitingDropoffScan: this.isParcelAwaitingDropoffScan(),
    routeEtaLabel: this.routeEtaLabel(),
    clientFirstName: this.clientFirstNameLabel(),
    providerFirstName: this.providerFirstNameLabel(),
    providerRole: this.providerRoleLabel(),
    travelerName: this.trackedTravelerName(),
  }));
  protected readonly clientTrackingTitle = computed(() => {
    if (this.canClientPayAppointment()) return 'Paiement à finaliser';
    if (this.isTeleconsultation()) {
      if (this.isAppointmentCompleted()) return 'Terminé';
      if (this.isProviderWorking()) {
        return this.teleconsultationCompleted()
          ? 'Prescription en cours'
          : 'Téléconsultation en cours';
      }
      return 'Téléconsultation programmée';
    }
    if (this.isMedicineDelivery() || this.isMaterialDelivery()) {
      const isMedicine = this.isMedicineDelivery();
      if (this.isAppointmentCompleted())
        return isMedicine ? 'Médicaments livrés' : 'Matériel livré';
      if (this.isParcelAwaitingDropoffScan()) return 'Le livreur est arrivé à votre adresse';
      if (this.isParcelDropoffNavigationActive())
        return isMedicine ? 'Vos médicaments arrivent' : 'Votre matériel arrive';
      if (this.isParcelAwaitingPickupScan())
        return isMedicine
          ? 'Le livreur est arrivé à la pharmacie'
          : 'Le livreur est arrivé à la quincaillerie';
      if (this.isParcelPickupValidated())
        return isMedicine
          ? 'Médicaments récupérés à la pharmacie'
          : 'Matériel récupéré à la quincaillerie';
      if (this.isProviderOnTheWay())
        return isMedicine
          ? 'Le livreur rejoint la pharmacie'
          : 'Le livreur rejoint la quincaillerie';
      return isMedicine ? 'Livraison de médicaments confirmée' : 'Livraison de matériel confirmée';
    }
    return this.activeTrackingScenario().clientTrackingTitle(this.trackingScenarioContext());
  });
  protected readonly clientTrackingDescription = computed(() => {
    if (this.canClientPayAppointment()) {
      return 'Payez pour confirmer votre réservation. Le prestataire ne peut pas se mettre en route avant le paiement.';
    }
    if (this.isTeleconsultation()) {
      if (this.isAppointmentCompleted()) {
        return 'Votre téléconsultation est terminée. Vous pouvez consulter vos documents médicaux.';
      }
      if (this.isProviderWorking()) {
        return this.teleconsultationCompleted()
          ? "L'appel est terminé. Votre médecin rédige votre ordonnance, elle s'affichera ici."
          : 'La consultation vidéo sécurisée avec votre médecin est en cours.';
      }
      return "Rejoignez la consultation vidéo à l'heure du rendez-vous. Aucun déplacement n'est nécessaire.";
    }
    if (this.isMedicineDelivery() || this.isMaterialDelivery()) {
      const isMedicine = this.isMedicineDelivery();
      if (this.isAppointmentCompleted()) {
        return isMedicine
          ? 'La remise de vos médicaments est confirmée. Vous pouvez consulter le récapitulatif de livraison.'
          : 'La remise de votre matériel est confirmée. Vous pouvez consulter le récapitulatif de livraison.';
      }
      if (this.isParcelAwaitingDropoffScan()) {
        return isMedicine
          ? 'Le livreur est arrivé à votre adresse. Présentez votre QR code pour confirmer la remise de vos médicaments.'
          : 'Le livreur est arrivé à votre adresse. Présentez votre QR code pour confirmer la remise de votre matériel.';
      }
      if (this.isParcelDropoffNavigationActive()) {
        return isMedicine
          ? 'Le livreur a récupéré vos médicaments et se dirige maintenant vers votre adresse.'
          : 'Le livreur a récupéré votre matériel et se dirige maintenant vers votre adresse.';
      }
      if (this.isParcelAwaitingPickupScan()) {
        return isMedicine
          ? 'Le livreur est arrivé à la pharmacie. La remise de votre commande sera confirmée avant le départ.'
          : 'Le livreur est arrivé à la quincaillerie. La remise de votre matériel sera confirmée avant le départ.';
      }
      if (this.isParcelPickupValidated()) {
        return isMedicine
          ? 'La pharmacie a remis vos médicaments au livreur. Le trajet vers votre adresse va commencer.'
          : 'La quincaillerie a remis votre matériel au livreur. Le trajet vers votre adresse va commencer.';
      }
      if (this.isProviderOnTheWay()) {
        return isMedicine
          ? 'Le livreur est en route vers la pharmacie pour récupérer votre commande.'
          : 'Le livreur est en route vers la quincaillerie pour récupérer votre matériel.';
      }
      return isMedicine
        ? 'Le livreur est affecté. Son trajet vers la pharmacie apparaîtra ici dès son départ.'
        : 'Le livreur est affecté. Son trajet vers la quincaillerie apparaîtra ici dès son départ.';
    }
    return this.activeTrackingScenario().clientTrackingDescription(this.trackingScenarioContext());
  });
  protected readonly routeRemainingBadgeLabel = computed(() => {
    if (this.hasTravelerArrivedAtDestination()) return 'Sur place';
    // Read first: the route itself is not a signal, its status is.
    this.routeStatus();
    if (this.isParcelDropoffNavigationActive() && this.routeCoordinates.length < 2) {
      return 'Itinéraire en préparation';
    }
    if (this.isProviderWorking() && !this.isParcelDropoffNavigationActive()) return 'Arrive';
    const distance = this.routeDistanceKm();
    const minutes = this.routeDurationMinutes();
    if (distance !== null && distance > 0) return this.formatter.formatDistance(distance);
    if (minutes !== null && minutes > 0) return `${minutes} min`;
    return 'GPS';
  });
  protected readonly routeEtaLabel = computed(() => {
    if (this.hasTravelerArrivedAtDestination()) return 'Sur place';
    if (this.isProviderWorking() && !this.isParcelDropoffNavigationActive()) return 'Arrive';
    const minutes = this.estimatedArrivalMinutes();
    return minutes > 0 ? `${minutes} min` : '-- min';
  });
  protected readonly lastPositionLabel = computed(() => {
    const tracking = this.tracking();
    return (
      tracking?.lastLocationLabel ||
      tracking?.presence.lastLocationLabel ||
      'Position du prestataire'
    );
  });
  protected readonly routeMapStatusLabel = computed(() => {
    if (this.hasTravelerArrivedAtDestination()) return 'Sur place';
    this.routeStatus();
    if (this.isParcelDropoffNavigationActive() && this.routeCoordinates.length < 2) {
      return 'Préparation du trajet vers le destinataire…';
    }
    if (!this.hasTrackingCoordinates()) return 'Position GPS prestataire en attente';
    if (this.destinationStatus() === 'resolving') return "Localisation de l'adresse…";
    if (this.destinationStatus() === 'unavailable') return 'Adresse introuvable sur la carte';
    if (this.routeStatus() === 'unavailable') return 'Itinéraire indisponible pour le moment';
    if (this.routeStatus() === 'calculating') return "Calcul de l'itinéraire…";
    if (this.routeStatus() === 'ready') {
      const minutes = this.estimatedArrivalMinutes();
      return minutes > 0 ? `Itinéraire réel - ${minutes} min` : 'Itinéraire réel prêt';
    }
    return 'Carte en temps réel';
  });
  protected readonly shouldShowMapEmptyState = computed(
    () =>
      !this.shouldRenderTrackingMap() &&
      !this.hasTravelerArrivalConfirmation() &&
      (!this.hasActiveTrackingNavigation() || !this.hasTrackingCoordinates()),
  );
  protected readonly navigationInstruction = computed(() => {
    if (this.isParcelDeliveryFlow() && this.hasTravelerArrivedAtDestination()) {
      return {
        id: 'arrive',
        instruction: this.parcelArrivedVehicleStatusLabel(),
        maneuver: 'ARRIVE',
        distanceMeters: 0,
      };
    }
    if (this.isProviderWorking() && !this.isParcelDropoffNavigationActive()) {
      return {
        id: 'arrive',
        instruction: `Vous êtes arrivé à destination de ${this.arrivalDestinationLabelFromCurrentAppointment()}.`,
        maneuver: 'ARRIVE',
        distanceMeters: 0,
      };
    }

    const guidance = this.currentNavigationGuidance();
    return guidance
      ? {
          id: guidance.step.id,
          // The provider words the last step as if already there.
          instruction:
            guidance.step.maneuver?.startsWith('DestinationReached') && guidance.distanceMeters > 40
              ? 'Continuez jusqu’à votre destination.'
              : this.navigationService.normalizeInstruction(guidance.step),
          maneuver: guidance.step.maneuver,
          distanceMeters: guidance.distanceMeters,
        }
      : {
          id: '',
          instruction:
            this.routeStatus() === 'calculating'
              ? 'Calcul des indications de conduite…'
              : "Continuez sur l'itinéraire affiché.",
          maneuver: null,
          distanceMeters: null,
        };
  });

  private currentNavigationGuidance() {
    const route = this.routeOptions.find((option) => option.id === this.selectedRouteId());
    const latitude = this.trackingLatitude();
    const longitude = this.trackingLongitude();
    if (!route || latitude === null || longitude === null) return null;
    return findNavigationGuidance(route.coordinates, route.navigationSteps, {
      lat: latitude,
      lng: longitude,
    });
  }

  protected readonly navigationDistanceLabel = computed(() => {
    const distance = this.navigationInstruction().distanceMeters;
    if (typeof distance !== 'number' || distance <= 0) return '';
    return this.navigationDistanceText(distance);
  });
  protected readonly navigationManeuverIcon = computed(() => {
    return this.navigationManeuverIconFor(this.navigationInstruction().maneuver);
  });
  /** The manoeuvre that follows the announced one. */
  protected readonly followingNavigationManeuver = computed(() => {
    this.navigationInstruction();
    const guidance = this.currentNavigationGuidance();
    const step = guidance?.nextStep;
    if (!step) return null;
    return {
      icon: this.navigationManeuverIconFor(step.maneuver),
      label: this.navigationService.normalizeInstruction(step),
      distanceLabel: this.navigationDistanceText(guidance.step.distanceMeters ?? 0),
    };
  });

  protected navigationManeuverIconFor(maneuverValue: string | null | undefined): string {
    const maneuver = maneuverValue?.toUpperCase() ?? '';
    if (maneuver.includes('DESTINATION') || maneuver === 'ARRIVE') return 'map-pin';
    if (maneuver.includes('UTURN')) return 'rotate-ccw';
    if (maneuver.includes('ROUNDABOUT')) return 'refresh-cw';
    if (maneuver.includes('LEFT')) return 'corner-up-left';
    if (maneuver.includes('RIGHT')) return 'corner-up-right';
    if (maneuver.includes('MERGE')) return 'git-merge';
    if (maneuver.includes('FORK')) return 'split';
    return 'move-up';
  }

  private navigationDistanceText(distance: number): string {
    return distance < 1000
      ? `${Math.max(10, Math.round(distance / 10) * 10)} m`
      : this.formatter.formatDistance(distance / 1000);
  }

  protected trackByNavigationManeuver(_index: number, maneuver: { id: string }): string {
    return maneuver.id;
  }
  protected readonly arrivedAtLabel = computed(() => {
    const tracking = this.tracking();
    return this.formatter.formatTimeFromValue(
      tracking?.lastPositionAt ||
        tracking?.presence.lastPositionAt ||
        tracking?.updatedAt ||
        tracking?.startedAt,
    );
  });
  protected readonly estimatedEndLabel = computed(() => {
    const appointment = this.appointment();
    if (!appointment) return '--h--';

    const startedAt =
      this.tracking()?.lastPositionAt ||
      this.tracking()?.presence.lastPositionAt ||
      this.tracking()?.updatedAt ||
      this.tracking()?.startedAt ||
      appointment.scheduledAt;
    const startDate = new Date(startedAt);
    if (Number.isNaN(startDate.getTime())) return '--h--';

    startDate.setMinutes(startDate.getMinutes() + (appointment.durationMinutes || 30));
    return this.formatter.formatTimeFromDate(startDate);
  });
  protected readonly showUpcomingDetail = computed(() => {
    const appointment = this.appointment();
    return (
      !!appointment &&
      !this.isAppointmentCompleted() &&
      !this.hasPendingPriceAdjustment() &&
      (appointment.status === 'CONFIRMEE' || appointment.status === 'PAYEE_SEQUESTRE') &&
      this.isAppointmentInFuture(appointment)
    );
  });
  protected readonly showImmersiveDetail = computed(
    () =>
      this.showUpcomingDetail() || this.shouldShowOperationalMap() || this.isAppointmentCompleted(),
  );
  protected readonly detailUiState = computed<AppointmentDetailUiState>(() => {
    if (this.isLoading()) return 'loading';
    if (this.errorMessage()) return 'error';
    if (this.isAppointmentCompleted()) return 'route';
    if (this.isAppointmentClosed()) return 'closed';
    if (this.isProviderViewer() && !this.isAppointmentClosed()) return 'route';
    if (!this.isProviderViewer() && !this.isAppointmentClosed()) return 'route';
    if (this.isProviderWorking()) return 'route';
    if (this.isProviderOnTheWay()) return 'route';
    if (this.isOperationalServiceDay()) return 'route';
    if (this.showUpcomingDetail()) return 'upcoming';
    return 'upcoming';
  });
  protected readonly shouldRenderTrackingMap = computed(() => {
    if (this.isTeleconsultation()) return false;
    // Conserver la meme carte montee pendant toute la transition qui suit
    // le QR de retrait. Les coordonnees et l'itineraire peuvent arriver juste
    // apres le changement de statut, sans remplacer le contenu de la page.
    if (this.isParcelDropoffNavigationActive()) return true;

    const hasArrival = this.hasTravelerArrivedAtDestination();
    const hasLivePosition =
      this.hasActiveTrackingNavigation() &&
      (this.hasTrackingCoordinates() || !!this.destinationCoordinates());
    return (
      !this.isAppointmentCompleted() &&
      (this.isParcelDeliveryFlow() || !this.isProviderWorking()) &&
      (hasArrival ||
        (hasLivePosition && (this.isProviderOnTheWay() || this.isParcelDropoffNavigationActive())))
    );
  });
  protected readonly showProviderConsoleVisual = computed(() => {
    if (!this.isProviderViewer()) return false;
    if (this.shouldRenderTrackingMap()) return false;

    // Apres le QR retrait, le statut passe a EN_COURS avant que la nouvelle
    // position GPS et l'itineraire vers le destinataire soient disponibles.
    // Ne jamais afficher le faux panneau de navigation "-- min" pendant
    // cette courte synchronisation : l'etat d'attente de la carte le remplace.
    if (this.isParcelDropoffNavigationActive()) return false;

    if (this.isProviderWorking() || this.isAppointmentCompleted()) {
      return true;
    }

    return !this.isProviderOnTheWay() && !this.isParcelDropoffNavigationActive();
  });
  protected readonly showClientRoutePanel = computed(
    () => this.isClientViewer() && !this.isProviderViewer(),
  );
  protected readonly showClientTrackingVisual = computed(
    () =>
      this.showClientRoutePanel() &&
      !this.isParcelDropoffNavigationActive() &&
      !this.shouldRenderTrackingMap(),
  );
  protected readonly upcomingCountdownLabel = computed(() => {
    const appointment = this.appointment();
    if (!appointment) return 'À venir';

    const scheduledAt = new Date(appointment.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) return 'À venir';

    const today = new Date();
    const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    const startAppointment = new Date(
      scheduledAt.getFullYear(),
      scheduledAt.getMonth(),
      scheduledAt.getDate(),
    ).getTime();
    const days = Math.ceil((startAppointment - startToday) / 86400000);

    if (days <= 0) return "Aujourd'hui";
    if (days === 1) return 'Demain';
    return `Dans ${days} jours`;
  });
  protected readonly teleconsultationWaitingCountdownLabel = computed(() => {
    const appointment = this.appointment();
    if (!appointment) return '--:--';

    const scheduledAtMs = new Date(appointment.scheduledAt).getTime();
    if (!Number.isFinite(scheduledAtMs)) return '--:--';

    const totalSeconds = Math.max(0, Math.ceil((scheduledAtMs - this.nowMs()) / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    // Beyond a day a ticking "405:59:18" is unreadable: show days and hours.
    if (hours >= 24) {
      return `${Math.floor(hours / 24)} j ${hours % 24} h`;
    }
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const minuteSeconds = `${minutes.toString().padStart(2, '0')}:${seconds
      .toString()
      .padStart(2, '0')}`;

    return hours > 0 ? `${hours.toString().padStart(2, '0')}:${minuteSeconds}` : minuteSeconds;
  });
  protected readonly upcomingPreparationProgress = computed(() => {
    const appointment = this.appointment();
    if (!appointment) return 20;

    const scheduledAt = new Date(appointment.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) return 20;

    const hoursRemaining = (scheduledAt.getTime() - Date.now()) / 3600000;
    if (hoursRemaining <= 6) return 90;
    if (hoursRemaining <= 24) return 70;
    if (hoursRemaining <= 72) return 45;
    return 20;
  });
  protected readonly reservationNumberLabel = computed(() => {
    const id = this.appointment()?.id ?? '';
    const compact = id.replace(/-/g, '').toUpperCase();
    return `#RDV-${compact.slice(0, 4) || '----'}-${compact.slice(-5) || '-----'}`;
  });
  protected readonly upcomingMissionItems = computed(() => {
    const appointment = this.appointment();
    if (!appointment) return [];

    const rawItems = [this.displayableAppointmentNotes(appointment), appointment.serviceDescription]
      .filter((value): value is string => Boolean(value?.trim()))
      .join('\n')
      .split(/\n|;/)
      .map((item) => item.trim())
      .filter(Boolean);

    return rawItems.slice(0, 3).map((label, index) => ({
      code: `INFO${index + 1}`,
      label,
      caption: `Info ${index + 1}`,
    }));
  });

  ngOnInit(): void {
    this.isMapTopView.set(true);
    this.elapsedClockInterval = window.setInterval(() => {
      this.nowMs.set(Date.now());
    }, 1000);
    window.addEventListener('focus', this.refreshParcelCheckpoints);
    const appointmentId = this.route.snapshot.paramMap.get('id');
    if (!appointmentId) {
      this.router.navigate(['/appointments']);
      return;
    }

    this.teleconsultationMessageCreatedSubscription =
      this.messagesRealtime.messageCreated$.subscribe((message) => {
        if (message.conversationId !== this.appointment()?.conversationId) return;
        this.teleconsultationMessages.update((messages) =>
          messages.some(({ id }) => id === message.id) ? messages : [...messages, message],
        );
      });
    this.teleconsultationMessageDeletedSubscription =
      this.messagesRealtime.messageDeleted$.subscribe(({ conversationId, messageId }) => {
        if (conversationId !== this.appointment()?.conversationId) return;
        this.removeTeleconsultationDocumentLocally(messageId);
      });

    this.loadAppointment(appointmentId);
    const reservationScope = ['PRESTATAIRE', 'MEDECIN'].includes(this.currentUser()?.role ?? '')
      ? 'PRESTATAIRE'
      : 'CLIENT';
    this.reservationRealtimeSubscription = this.reservationsRealtime
      .watchMyReservations(reservationScope)
      .subscribe((event) => {
        if (event.reservationId !== appointmentId) return;
        this.appointmentsService.getAppointmentById(appointmentId).subscribe({
          next: (updated) => this.applyRefreshedAppointment(updated),
          error: () => undefined,
        });
      });
  }

  ngAfterViewInit(): void {
    void this.initializeGoogleMaps();
  }

  ngOnDestroy(): void {
    this.componentDestroyed = true;
    this.closeTeleconsultationDocumentPreview();
    this.closePrescriptionPreview();
    this.clearRouteJoiningTimer();
    window.removeEventListener('focus', this.refreshParcelCheckpoints);
    this.stopLiveNavigation(this.appointment()?.id);
    this.exitMapFullscreen();
    if (this.elapsedClockInterval) {
      clearInterval(this.elapsedClockInterval);
    }
    this.clearNavigationRetry();
    this.routeRecalculation.destroy();
    this.clearLocationRecovery();
    this.teleconsultationStatusSubscription?.unsubscribe();
    this.reservationRealtimeSubscription?.unsubscribe();
    this.teleconsultationMessageCreatedSubscription?.unsubscribe();
    this.teleconsultationMessageDeletedSubscription?.unsubscribe();
    this.paymentStatusRefreshSubscription?.unsubscribe();
    this.reservationsRealtime.stopWatching(this.isProviderViewer() ? 'PRESTATAIRE' : 'CLIENT');
    if (this.calls.isEmbeddedVideoSession()) this.calls.minimizeOverlay();
    this.calls.teleconsultationOpen.set(false);
    this.trackingStore.reset();
  }

  protected retryLoading(): void {
    const appointmentId = this.route.snapshot.paramMap.get('id');
    if (appointmentId) this.loadAppointment(appointmentId);
  }

  protected goBack(): void {
    this.backNavigation.back(this.safeReturnUrl(), '/appointments', { preferReturnUrl: true });
  }

  protected durationLabel(appointment: AppointmentView): string {
    return `${appointment.durationMinutes || 30} MIN`;
  }

  protected avatarInitials(appointment: AppointmentView): string {
    return this.initialsFromName(appointment.doctorName, 'JD');
  }

  protected clientInitials(appointment: AppointmentView): string {
    return this.initialsFromName(appointment.clientName, 'CL');
  }

  protected providerRatingLabel(appointment: AppointmentView): string {
    const rating = appointment.professionalRating;
    const reviews = appointment.professionalReviews;
    if (typeof rating !== 'number' || reviews <= 0) {
      return 'Nouveau';
    }

    return `${rating.toFixed(1)} · ${reviews} avis`;
  }

  protected cancelledRatingLabel(appointment: AppointmentView): string {
    const rating = appointment.professionalRating;
    const reviews = appointment.professionalReviews;
    if (typeof rating !== 'number' || reviews <= 0) {
      return 'Nouveau';
    }

    return rating.toFixed(1);
  }

  protected cancelledHeaderDateLabel(appointment: AppointmentView): string {
    const date = new Date(appointment.scheduledAt);
    if (Number.isNaN(date.getTime())) return 'Date non renseignée';

    const dayMonth = new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);

    return `Le ${dayMonth} à ${this.formatter.formatTimeFromDate(date)}`;
  }

  protected cancelledDateLabel(appointment: AppointmentView): string {
    const date = new Date(appointment.scheduledAt);
    if (Number.isNaN(date.getTime())) return appointment.shortDateLabel || 'Date non renseignée';

    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  }

  protected cancelledScreenTitle(appointment: AppointmentView): string {
    if (appointment.status === 'LITIGE') {
      return 'Rendez-vous en litige';
    }

    if (appointment.status === 'NO_SHOW') {
      return 'Rendez-vous non honoré';
    }

    return 'Rendez-vous annulé';
  }

  protected cancelledAmountBadgeLabel(appointment: AppointmentView): string {
    if (appointment.status === 'LITIGE') {
      return 'En litige';
    }

    return appointment.status === 'ANNULEE' ? 'Remboursé' : 'Clôturé';
  }

  protected restartCancelledAppointment(appointment: AppointmentView): void {
    if (!this.isClientViewer()) {
      return;
    }

    this.router.navigate(['/services', appointment.professionalId, 'proposition'], {
      queryParams: {
        serviceId: appointment.serviceId,
        newReservation: 1,
        returnUrl: this.router.url,
      },
    });
  }

  protected cancelledMessageButtonLabel(): string {
    return this.isProviderViewer() ? 'Message au client' : 'Message au prestataire';
  }

  private initialsFromName(name: string, fallback: string): string {
    return userInitials(name, fallback);
  }

  protected serviceDescriptionLabel(appointment: AppointmentView): string {
    return (
      this.displayableAppointmentNotes(appointment) ||
      appointment.serviceDescription?.trim() ||
      'Aucune note particulière n’a été ajoutée à ce rendez-vous.'
    );
  }

  protected displayableAppointmentNotes(appointment: AppointmentView): string {
    return this.medicalPrescriptionService.stripFromNotes(appointment.notes).trim();
  }

  protected canReviewAppointment(appointment: AppointmentView): boolean {
    return (
      this.isClientViewer() && appointment.status === 'TERMINEE' && !appointment.clientReviewedAt
    );
  }

  protected openReviewModal(appointment: AppointmentView): void {
    if (!this.canReviewAppointment(appointment)) return;

    this.selectedRating.set(0);
    this.reviewComment.set('');
    this.isReviewSuccessModalOpen.set(false);
    this.isReviewModalOpen.set(true);
  }

  protected closeReviewModal(): void {
    if (this.isSubmittingReview()) return;
    this.isReviewModalOpen.set(false);
  }

  protected closeReviewSuccessModal(): void {
    this.isReviewSuccessModalOpen.set(false);
  }

  protected setRating(rating: number): void {
    this.selectedRating.set(rating);
  }

  protected updateReviewComment(value: string): void {
    this.reviewComment.set(value.slice(0, 500));
  }

  protected submitReview(appointment: AppointmentView): void {
    const currentAppointment = this.appointment() ?? appointment;
    const rating = this.selectedRating();
    const review = this.reviewComment().trim();
    if (
      !currentAppointment ||
      !this.canReviewAppointment(currentAppointment) ||
      !this.canSubmitReview() ||
      rating <= 0 ||
      review.length === 0
    ) {
      return;
    }

    this.isSubmittingReview.set(true);
    this.appointmentsService.submitReview(currentAppointment.id, rating, review).subscribe({
      next: (updated) => {
        this.appointment.update((current) =>
          this.mergeAppointment(current ?? currentAppointment, updated),
        );
        this.isSubmittingReview.set(false);
        this.isReviewModalOpen.set(false);
        this.isReviewSuccessModalOpen.set(true);
      },
      error: () => {
        this.selectedRating.set(currentAppointment.clientRating ?? 0);
        this.reviewComment.set(currentAppointment.clientReview ?? '');
        this.isSubmittingReview.set(false);
        this.feedback.error("Impossible d'enregistrer votre avis pour le moment.");
      },
    });
  }

  protected updateMedicalDraft(kind: MedicalRecordKind, value: string): void {
    if (kind === 'act') {
      this.currentMedicalAct.set(value);
      return;
    }
    if (kind === 'vaccine') {
      this.currentMedicalVaccine.set(value);
      return;
    }
    this.currentMedicalTreatment.set(value);
  }

  protected addMedicalRecord(kind: MedicalRecordKind, value?: string): void {
    const draft =
      value ??
      (kind === 'act'
        ? this.currentMedicalAct()
        : kind === 'vaccine'
          ? this.currentMedicalVaccine()
          : this.currentMedicalTreatment());
    const normalized = draft.trim();
    if (normalized.length < 2) {
      this.feedback.info('Saisissez un libellé médical valide.');
      return;
    }

    const target =
      kind === 'act'
        ? this.medicalActs
        : kind === 'vaccine'
          ? this.medicalVaccines
          : this.medicalTreatments;

    if (
      target().some(
        (item) => item.toLocaleLowerCase('fr-FR') === normalized.toLocaleLowerCase('fr-FR'),
      )
    ) {
      this.feedback.info('Cet élément est déjà ajouté au dossier.');
      return;
    }

    target.update((items) => [...items, normalized]);
    this.clearMedicalDraft(kind);
    this.persistMedicalPrescriptionDraft();
    this.feedback.success(
      kind === 'act'
        ? 'Acte médical ajouté.'
        : kind === 'vaccine'
          ? 'Vaccin ajouté.'
          : 'Traitement ajouté.',
    );
  }

  protected removeMedicalRecord(kind: MedicalRecordKind, index: number): void {
    const target =
      kind === 'act'
        ? this.medicalActs
        : kind === 'vaccine'
          ? this.medicalVaccines
          : this.medicalTreatments;
    target.update((items) => items.filter((_, itemIndex) => itemIndex !== index));
    this.persistMedicalPrescriptionDraft();
    this.feedback.info('Élément retiré du dossier médical.');
  }

  protected openPrescriptionPreview(): void {
    const appointment = this.appointment();
    if (!appointment) return;
    const version = ++this.prescriptionPreviewVersion;
    this.prescriptionPreviewHtml.set(null);
    this.prescriptionPreviewLoading.set(true);
    this.isPrescriptionPreviewOpen.set(true);
    this.updatePrescriptionPreviewZoom();

    this.appointmentsService
      .getAppointmentById(appointment.id)
      .pipe(
        catchError(() => of(appointment)),
        switchMap((updated) => {
          const source = {
            ...updated,
            prescriptionTemplate: updated.prescriptionTemplate ?? appointment.prescriptionTemplate,
          };
          if (
            this.hasConfiguredPrescriptionTemplate(source.prescriptionTemplate) ||
            !this.isDoctorViewer() ||
            source.status === 'TERMINEE'
          )
            return of(source);
          return this.doctorSpace.getMyPrescriptionTemplate().pipe(
            map((template) => ({ ...source, prescriptionTemplate: template })),
            catchError(() => of(source)),
          );
        }),
      )
      .subscribe((source) => {
        if (version !== this.prescriptionPreviewVersion || !this.isPrescriptionPreviewOpen())
          return;
        this.prescriptionPreviewSource = source;
        const draft = this.currentMedicalPrescriptionPayload();
        const prescription =
          this.isDoctorViewer() && this.medicalPrescriptionService.hasContent(draft)
            ? draft
            : this.medicalPrescriptionForDocument(source);
        const html = this.buildMedicalPrescriptionHtml(source, prescription);
        this.prescriptionPreviewHtml.set(this.sanitizer.bypassSecurityTrustHtml(html));
        this.prescriptionPreviewLoading.set(false);
      });
  }

  @HostListener('window:resize')
  protected resizePrescriptionPreview(): void {
    if (this.isPrescriptionPreviewOpen()) this.updatePrescriptionPreviewZoom();
  }

  private updatePrescriptionPreviewZoom(): void {
    const width = Math.max(320, window.innerWidth - 96);
    const height = Math.max(360, window.innerHeight * 0.92 - 205);
    this.prescriptionPreviewZoom.set(Math.min(1, width / 794, height / 1123));
  }

  private hasConfiguredPrescriptionTemplate(
    template: AppointmentView['prescriptionTemplate'],
  ): boolean {
    return (
      !!template &&
      Object.values(template).some((value) => typeof value === 'string' && value.trim().length > 0)
    );
  }

  protected downloadPrescriptionFromPreview(appointment: AppointmentView): void {
    this.downloadMedicalPrescription(this.prescriptionPreviewSource ?? appointment);
  }

  protected closePrescriptionPreview(): void {
    ++this.prescriptionPreviewVersion;
    this.isPrescriptionPreviewOpen.set(false);
    this.prescriptionPreviewHtml.set(null);
    this.prescriptionPreviewLoading.set(false);
    this.prescriptionPreviewSource = null;
  }

  protected downloadMedicalReceipt(appointment: AppointmentView): void {
    void this.invoiceDocuments.downloadReservation(appointment.id);
  }

  protected downloadMedicalPrescription(appointment: AppointmentView): void {
    const draftPrescription = this.currentMedicalPrescriptionPayload();
    if (
      this.isProviderViewer() &&
      this.isMedicalAppointment() &&
      this.medicalPrescriptionService.hasContent(draftPrescription)
    ) {
      this.appointmentsService
        .saveMedicalPrescription(appointment.id, draftPrescription)
        .pipe(
          catchError(() => of(null)),
          switchMap((updated) => {
            if (!updated) return this.loadAppointmentForDocument(appointment);
            this.appointment.update((current) =>
              current ? this.mergeMedicalPrescriptionUpdate(current, updated) : updated,
            );
            return this.loadAppointmentForDocument(
              this.mergeMedicalPrescriptionUpdate(appointment, updated),
            );
          }),
        )
        .subscribe((source) => {
          this.downloadMedicalPrescriptionDocument(source, draftPrescription);
        });
      return;
    }

    this.loadAppointmentForDocument(appointment).subscribe((source) => {
      this.downloadMedicalPrescriptionDocument(source, this.medicalPrescriptionForDocument(source));
    });
  }

  private loadAppointmentForDocument(fallback: AppointmentView): Observable<AppointmentView> {
    return this.appointmentsService.getAppointmentById(fallback.id).pipe(
      catchError(() => of(fallback)),
      switchMap((updated) => {
        const source =
          this.isDoctorViewer() &&
          !this.hasConfiguredPrescriptionTemplate(updated.prescriptionTemplate) &&
          this.hasConfiguredPrescriptionTemplate(fallback.prescriptionTemplate)
            ? { ...updated, prescriptionTemplate: fallback.prescriptionTemplate }
            : updated;
        this.appointment.update((current) =>
          current ? this.mergeAppointment(current, source) : source,
        );
        this.hydrateMedicalPrescriptionFromAppointment(source);
        return of(source);
      }),
    );
  }

  private downloadMedicalPrescriptionDocument(
    appointment: AppointmentView,
    prescription: MedicalPrescriptionPayload,
  ): void {
    this.downloadHtmlDocument(
      `ordonnance-jokko-${appointment.id.slice(0, 8)}.pdf`,
      'Ordonnance médicale Jokko',
      this.buildMedicalPrescriptionHtml(appointment, prescription),
      'Ordonnance médicale générée.',
    );
  }

  protected downloadInvoice(appointment: AppointmentView): void {
    if (this.isAppointmentCompleted() && (this.isMedicineDelivery() || this.isMaterialDelivery())) {
      this.downloadDeliveryOrderReceipt(appointment);
      return;
    }

    void this.invoiceDocuments.downloadReservation(appointment.id);
  }

  protected downloadDeliveryOrderReceipt(appointment: AppointmentView): void {
    if (this.isMedicineDelivery()) {
      this.pharmacyOrders.getByDeliveryReservation(appointment.id).subscribe({
        next: (order) => {
          void this.orderCompletionDocument
            .download({ kind: 'MEDICAMENTS', orderId: order.id })
            .then((downloaded) => {
              if (downloaded) this.feedback.success('Facture de médicaments générée.');
            });
        },
        error: () =>
          this.feedback.error('Impossible de charger la facture détaillée de cette livraison.'),
      });
      return;
    }

    if (!this.isMaterialDelivery()) return;
    this.materialOrders.getByDeliveryReservation(appointment.id).subscribe({
      next: (order) => {
        void this.orderCompletionDocument
          .download({ kind: 'MATERIEL', orderId: order.id })
          .then((downloaded) => {
            if (downloaded) this.feedback.success('Facture de livraison générée.');
          });
      },
      error: () =>
        this.feedback.error('Impossible de charger la facture détaillée de cette livraison.'),
    });
  }

  protected syncAppointmentToCalendar(appointment: AppointmentView): void {
    const start = new Date(appointment.scheduledAt);
    if (Number.isNaN(start.getTime())) {
      this.feedback.error('Impossible de synchroniser ce rendez-vous : date invalide.');
      return;
    }

    const end = new Date(start.getTime() + Math.max(15, appointment.durationMinutes || 30) * 60000);
    const stamp = this.formatter.toCalendarDate(new Date());
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Jokko//Reservation//FR',
      'BEGIN:VEVENT',
      `UID:${appointment.id}@jokko`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${this.formatter.toCalendarDate(start)}`,
      `DTEND:${this.formatter.toCalendarDate(end)}`,
      `SUMMARY:${this.formatter.escapeCalendarText(appointment.serviceName)} avec ${this.formatter.escapeCalendarText(appointment.doctorName)}`,
      `LOCATION:${this.formatter.escapeCalendarText(appointment.addressLabel)}`,
      `DESCRIPTION:${this.formatter.escapeCalendarText(this.displayableAppointmentNotes(appointment) || 'Rendez-vous réservé sur Jokko Dimbali.')}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rendez-vous-jokko-${appointment.id.slice(0, 8)}.ics`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    this.feedback.success('Fichier calendrier généré.');
  }

  protected messageProvider(appointment: AppointmentView): void {
    this.messagesService
      .createConversation({
        reservationId: appointment.id,
        professionalProfileId: appointment.professionalId,
      })
      .subscribe({
        next: (conversation) => {
          const isExpectedConversation =
            !conversation.counterpart.isAdmin &&
            conversation.reservationId === appointment.id &&
            conversation.clientUserId === appointment.clientId &&
            conversation.professionalProfileId === appointment.professionalId;
          if (!isExpectedConversation) {
            const counterpart = this.isProviderViewer() ? 'ce client' : 'ce prestataire';
            this.feedback.error(`Impossible d'ouvrir la discussion avec ${counterpart}.`);
            return;
          }
          this.router.navigate(['/messages'], {
            queryParams: {
              conversationId: conversation.id,
              professionalId: appointment.professionalId,
              providerName: appointment.doctorName,
              serviceName: appointment.serviceName,
              reservationId: appointment.id,
              appointmentDate: appointment.scheduledAt,
              address: appointment.addressLabel,
              status: appointment.status,
            },
          });
        },
        error: () => {
          const counterpart = this.isProviderViewer() ? 'ce client' : 'ce prestataire';
          this.feedback.error(`Impossible d'ouvrir la discussion avec ${counterpart}.`);
        },
      });
  }

  protected bookAgain(appointment: AppointmentView): void {
    this.router.navigate(['/services'], {
      queryParams: {
        professionalId: appointment.professionalId,
        serviceId: appointment.serviceId,
        serviceName: appointment.serviceName,
      },
    });
  }

  protected payAppointment(appointment: AppointmentView): void {
    if (!this.canClientPayAppointment()) {
      this.feedback.info('Le paiement n’est pas disponible pour ce statut de rendez-vous.');
      return;
    }

    const isMedicineAppointment = this.router.url.startsWith('/medecine/reservations/');
    const commands = isMedicineAppointment
      ? ['/medecine', 'reservations', appointment.id, 'paiement']
      : ['/appointments', appointment.id, 'payment'];

    this.router.navigate(commands, {
      queryParams: {
        returnUrl: this.router.url,
        ...(isMedicineAppointment ? { source: 'medecine' } : {}),
      },
    });
  }

  protected contactProviderByPhone(appointment: AppointmentView): void {
    this.callPhoneNumber(
      appointment.professionalPhone,
      'Le numéro du prestataire n’est pas renseigné.',
    );
  }

  protected contactClientByPhone(appointment: AppointmentView): void {
    if (this.isProviderViewer() && this.isParcelTransportAppointment(appointment)) {
      const sender = this.parseParcelContact(appointment.notes, 'Expediteur');
      const recipient = this.parseParcelContact(appointment.notes, 'Destinataire');
      this.parcelContactsModal.set({
        sender: {
          name: this.validParcelContactName(sender.name)
            ? sender.name
            : appointment.clientName || 'Nom non renseigné',
          phone: sender.phone || appointment.clientPhone || 'Numéro non renseigné',
        },
        recipient: {
          name: recipient.name || 'Nom non renseigné',
          phone: recipient.phone || 'Numéro non renseigné',
        },
      });
      return;
    }

    this.callPhoneNumber(appointment.clientPhone, 'Le numéro du client n’est pas renseigné.');
  }

  protected closeParcelContactsModal(): void {
    this.parcelContactsModal.set(null);
  }

  protected phoneHref(phone: string): string | null {
    const normalized = phone.replace(/[^+\d]/g, '');
    return normalized ? `tel:${normalized}` : null;
  }

  private callPhoneNumber(phoneNumber: string | null, missingMessage: string): void {
    const phone = phoneNumber?.trim();
    if (!phone) {
      this.feedback.info(missingMessage);
      return;
    }

    if (typeof window !== 'undefined') {
      window.location.href = `tel:${phone.replace(/\s/g, '')}`;
    }
  }

  protected reportAppointment(): void {
    const appointment = this.appointment();
    if (!appointment || this.isUpdatingStatus()) return;

    if (!this.canOpenDispute(appointment)) {
      this.feedback.info(this.disputeUnavailableReason(appointment));
      return;
    }

    // The client describes the problem on the report form (reason + evidence),
    // straight for this appointment instead of going through the disputes list.
    if (!this.isProviderViewer()) {
      void this.router.navigate(['/litiges', appointment.id]);
      return;
    }

    const reason = 'Signalement prestataire : incident constaté sur le rendez-vous.';

    this.isUpdatingStatus.set(true);
    this.appointmentsService.openDispute(appointment.id, reason).subscribe({
      next: (updated) => {
        this.appointment.update((current) =>
          this.mergeAppointment(current ?? appointment, updated),
        );
        if (updated.consultationType === 'TELECONSULTATION') {
          this.watchTeleconsultationCompletion(updated);
        }
        this.synchronizeLiveNavigation(updated);
        this.isUpdatingStatus.set(false);
        this.feedback.success('Signalement envoyé. Le rendez-vous est passé en litige.');
      },
      error: (error) => {
        this.isUpdatingStatus.set(false);
        this.feedback.error(
          getHttpErrorMessage(
            error,
            "Impossible d'ouvrir un litige pour le moment. La réservation doit être terminée, non honorée, ou dépassée.",
          ),
        );
      },
    });
  }

  protected canOpenDispute(appointment: AppointmentView): boolean {
    if (appointment.status === 'TERMINEE' || appointment.status === 'NO_SHOW') return true;
    if (appointment.status === 'EN_COURS') return !!appointment.workStartedAt;
    if (appointment.status !== 'PAYEE_SEQUESTRE') return false;
    return this.isPastScheduledEnd(appointment);
  }

  protected disputeUnavailableReason(appointment: AppointmentView): string {
    if (this.canOpenDispute(appointment)) return 'Signaler un litige';
    if (appointment.status === 'LITIGE') return 'Ce rendez-vous est déjà en litige.';
    if (appointment.status === 'ANNULEE')
      return 'Ce rendez-vous annulé ne peut pas être signalé en litige.';
    return 'Le litige sera disponible après la fin prévue de la prestation.';
  }

  private isPastScheduledEnd(appointment: AppointmentView): boolean {
    const start = new Date(appointment.scheduledAt);
    if (Number.isNaN(start.getTime())) return false;
    const durationMinutes = Math.max(0, appointment.durationMinutes || 0);
    return start.getTime() + durationMinutes * 60 * 1000 <= Date.now();
  }

  protected openQrCodePage(
    appointment: AppointmentView,
    type: 'expediteur' | 'destinataire' | 'retour',
    scanMode = false,
  ): void {
    if (!this.isParcelTransportAppointment(appointment)) return;

    this.router.navigate(['/appointments', appointment.id, 'qr', type], {
      queryParams: { returnUrl: this.router.url, ...(scanMode ? { scan: '1' } : {}) },
    });
  }

  protected openDisputeTracking(appointment: AppointmentView): void {
    this.router.navigate(['/litiges'], {
      queryParams: { reservationId: appointment.id },
    });
  }

  protected isParcelTransportAppointment(appointment: AppointmentView): boolean {
    return appointment.travelMode === 'TRANSPORT_COLIS';
  }

  protected currentRouteDestinationAddress(appointment: AppointmentView): string {
    if (!this.isParcelTransportAppointment(appointment)) {
      if (this.clientTravelsToProvider()) {
        return appointment.professionalAddressLabel?.trim() || appointment.addressLabel;
      }
      return appointment.addressLabel;
    }

    const destination = this.isParcelPickupValidated()
      ? this.parcelDropoffAddress()
      : this.parcelPickupAddress();
    return destination?.trim() || appointment.addressLabel;
  }

  private currentRouteDestinationCoordinates(): MapCoordinate | null {
    const appointment = this.appointment();
    if (!appointment || this.isParcelTransportAppointment(appointment)) {
      return null;
    }

    const latitude = this.clientTravelsToProvider()
      ? appointment.professionalLatitude
      : appointment.clientLatitude;
    const longitude = this.clientTravelsToProvider()
      ? appointment.professionalLongitude
      : appointment.clientLongitude;
    if (
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      !this.geo.isCoordinateInSenegal(latitude, longitude)
    ) {
      return null;
    }

    return { lat: latitude, lng: longitude };
  }

  protected parcelActionButtonLabel(): string {
    if (this.isParcelAwaitingPickupScan()) {
      return this.isMaterialDelivery() ? 'Scanner à la quincaillerie' : "Scanner chez l'expéditeur";
    }
    if (this.isParcelPickupValidated() && !this.isProviderWorking()) {
      return this.isMaterialDelivery() ? 'Livrer le matériel' : 'Partir livrer le colis';
    }
    if (this.isParcelAwaitingDropoffScan()) {
      return this.isMaterialDelivery()
        ? 'Scanner le matériel livré'
        : 'Scanner chez le destinataire';
    }
    if (this.isParcelDropoffValidated()) return 'Livraison terminée';
    if (this.isParcelDropoffNavigationActive() || this.isProviderOnTheWay()) return 'Sur place';
    return 'Commencer la livraison';
  }

  protected canUseParcelActionButton(): boolean {
    const appointment = this.appointment();
    if (!appointment || !this.isProviderViewer() || this.isAppointmentCompleted()) {
      return false;
    }

    if (this.isParcelAwaitingPickupScan() || this.isParcelAwaitingDropoffScan()) {
      return true;
    }
    if (!this.isProviderOnTheWay() && !this.isProviderWorking()) {
      return this.canMarkTravelerOnTheWay();
    }
    if (this.isParcelPickupValidated() && !this.isProviderWorking()) {
      return this.canProviderStartWork();
    }
    if (this.isParcelDropoffValidated()) {
      return this.canProviderCompleteWork();
    }
    if (this.isParcelDropoffNavigationActive()) {
      return !this.hasTravelerArrivedAtDestination();
    }
    return this.isProviderOnTheWay() && !this.hasTravelerArrivedAtDestination();
  }

  private prepareParcelDropoffNavigationAfterPickup(appointment: AppointmentView): void {
    if (!this.isParcelTransportAppointment(appointment) || !this.isParcelPickupValidated()) {
      this.resolveDestinationCoordinates(this.currentRouteDestinationAddress(appointment));
      return;
    }

    if (this.parcelDropoffTrackingPrepared) {
      this.resolveDestinationCoordinates(this.currentRouteDestinationAddress(appointment));
      this.updateGoogleMaps();
      return;
    }

    this.parcelDropoffTrackingPrepared = true;
    this.parcelDropoffRouteObserved = this.tracking()?.trackingStatus === 'EN_ROUTE';

    this.routeActorArrivalConfirmed.set(false);
    this.arrivalState.clear(appointment.id);
    this.routeCoordinates = [];
    this.routeOptions = [];
    this.routeCoordinatesKey = '';
    this.routeDestinationKey = '';
    this.routeRequestedDestinationKey = '';
    this.routeRequestBlockedUntilMs = 0;
    this.routeDeviationRecalculationBlockedUntilMs = 0;
    this.clearNavigationRetry();
    this.routeAlternatives.set([]);
    this.routeDistanceKm.set(null);
    this.routeDurationMinutes.set(null);
    this.routeStatus.set('idle');
    this.mapRenderer.resetRoute();
    this.resolveDestinationCoordinates(this.currentRouteDestinationAddress(appointment));
    this.updateGoogleMaps();
  }

  private extractAppointmentNoteValue(notes: string | null, key: string): string | null {
    if (!notes) return null;
    // Stored notes are written without accents, so match either spelling.
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[eé]/g, '[eé]');
    const pattern = new RegExp(
      `${escapedKey}\\s*[:=-]\\s*(.*?)(?=\\.\\s+(?:Patient|Lien|Telephone|Lieu|Adresse selectionnee|Notes patient|Motif|Type de livraison|Expediteur|Depart colis|Destinataire|Arrivee destinataire|Distance estimee|Tarif kilometrique|Prix calcule|Colis\\s+\\d+|Note livraison)\\s*[:(]|$)`,
      'i',
    );
    const match = notes.match(pattern);
    return match?.[1]?.trim().replace(/\.$/, '').trim() || null;
  }

  private parseParcelContact(
    notes: string | null,
    key: 'Expediteur' | 'Destinataire',
  ): { name: string; phone: string } {
    const compatibleNotes =
      notes?.replace(/expéditeur/gi, 'Expediteur').replace(/téléphone/gi, 'Telephone') ?? null;
    const value = this.extractAppointmentNoteValue(compatibleNotes, key) ?? '';
    const parts = value.split(/\s+[-–—]\s+/);
    const name = parts.shift()?.trim() ?? '';
    const phone = parts.join(' - ').trim();
    return {
      name,
      phone,
    };
  }

  private validParcelContactName(name: string): boolean {
    return name.replace(/[^A-Za-zÀ-ÿ]/g, '').length >= 2;
  }

  protected arrivalDestinationLabel(appointment: AppointmentView): string {
    if (this.isParcelTransportAppointment(appointment)) {
      return this.isParcelPickupValidated() ? 'le destinataire' : "l'expediteur";
    }

    const service = (appointment.serviceName || '').trim().toLowerCase();
    if (service) return service;

    const address = (appointment.addressLabel || '').trim();
    return address ? address : 'la prestation';
  }

  protected acceptPriceAdjustment(appointment: AppointmentView): void {
    if (this.isHandlingPriceAdjustment()) return;

    this.isHandlingPriceAdjustment.set(true);
    this.appointmentsService.acceptPriceAdjustment(appointment.id).subscribe({
      next: (updated) => {
        this.appointment.update((current) =>
          this.mergeAppointment(current ?? appointment, updated),
        );
        this.isHandlingPriceAdjustment.set(false);
        this.feedback.success('Ajustement du prix accepté.');
      },
      error: () => {
        this.isHandlingPriceAdjustment.set(false);
        this.feedback.error("Impossible d'accepter cet ajustement pour le moment.");
      },
    });
  }

  protected rejectPriceAdjustment(appointment: AppointmentView): void {
    if (this.isHandlingPriceAdjustment()) return;

    this.isHandlingPriceAdjustment.set(true);
    this.appointmentsService.rejectPriceAdjustment(appointment.id).subscribe({
      next: (updated) => {
        this.appointment.update((current) =>
          this.mergeAppointment(current ?? appointment, updated),
        );
        this.isHandlingPriceAdjustment.set(false);
        this.feedback.success('Ajustement du prix refusé.');
      },
      error: () => {
        this.isHandlingPriceAdjustment.set(false);
        this.feedback.error('Impossible de refuser cet ajustement pour le moment.');
      },
    });
  }

  protected submitNegotiation(appointment: AppointmentView, proposedPrice: number): void {
    this.priceAdjustmentForm.proposedPrice = proposedPrice;
    this.priceAdjustmentForm.reason = 'Ajustement proposé depuis la négociation de la réservation.';
    this.submitPriceAdjustment(appointment);
  }

  protected openRescheduleModal(appointment: AppointmentView): void {
    this.rescheduleDateTime.set(
      this.formatter.toDateTimeLocalValue(new Date(appointment.scheduledAt)),
    );
    this.isRescheduleModalOpen.set(true);
  }

  protected closeRescheduleModal(): void {
    if (this.isUpdatingStatus()) return;
    this.isRescheduleModalOpen.set(false);
  }

  protected saveReschedule(appointment: AppointmentView): void {
    if (this.isUpdatingStatus()) return;
    const date = new Date(this.rescheduleDateTime());
    if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
      this.feedback.info('Choisissez une nouvelle date future pour le rendez-vous.');
      return;
    }

    this.isUpdatingStatus.set(true);
    this.appointmentsService
      .rescheduleAppointment(appointment.id, { newDateTime: date.toISOString() })
      .subscribe({
        next: (updated) => {
          this.appointment.update((current) =>
            this.mergeAppointment(current ?? appointment, updated),
          );
          this.synchronizeLiveNavigation(updated);
          this.isUpdatingStatus.set(false);
          this.isRescheduleModalOpen.set(false);
          this.feedback.success('Rendez-vous reprogrammé.');
        },
        error: () => {
          this.isUpdatingStatus.set(false);
          this.feedback.error('Impossible de reprogrammer ce rendez-vous.');
        },
      });
  }

  protected cancelAppointment(appointment: AppointmentView): void {
    if (this.isUpdatingStatus() || !this.canCancelAppointment()) return;
    this.isUpdatingStatus.set(true);
    this.appointmentsService
      .cancelAppointment(appointment.id, 'Annulation demandée depuis le détail du rendez-vous.')
      .pipe(switchMap((updated) => this.appointmentsService.getAppointmentById(updated.id)))
      .subscribe({
        next: (updated) => {
          this.refundConfirmationOpen.set(false);
          this.appointment.update((current) =>
            this.mergeAppointment(current ?? appointment, updated),
          );
          this.synchronizeLiveNavigation(updated);
          this.isUpdatingStatus.set(false);
          this.feedback.success(
            canRefundBeforeWork(appointment)
              ? hasCompletedCancellationRefund(updated)
                ? 'Remboursement confirmé.'
                : 'Réservation annulée. Le remboursement n’est pas encore confirmé.'
              : 'Rendez-vous annulé.',
          );
        },
        error: () => {
          this.isUpdatingStatus.set(false);
          this.feedback.error(
            'Impossible de confirmer le remboursement. Vérifiez son statut avant de réessayer.',
          );
        },
      });
  }

  protected openPriceAdjustmentModal(appointment: AppointmentView): void {
    this.priceAdjustmentForm.proposedPrice = appointment.agreedPrice ?? 0;
    this.priceAdjustmentForm.reason = '';
    this.isPriceAdjustmentModalOpen.set(true);
  }

  protected closePriceAdjustmentModal(): void {
    if (this.isHandlingPriceAdjustment()) return;
    this.isPriceAdjustmentModalOpen.set(false);
  }

  protected submitPriceAdjustment(appointment: AppointmentView): void {
    if (this.isHandlingPriceAdjustment()) return;
    const proposedPrice = Math.trunc(Number(this.priceAdjustmentForm.proposedPrice));
    const reason = this.priceAdjustmentForm.reason.trim();
    if (!Number.isFinite(proposedPrice) || proposedPrice < 500) {
      this.feedback.info('Saisissez un montant valide à partir de 500 FCFA.');
      return;
    }
    if (reason.length < 8) {
      this.feedback.info('Expliquez clairement la raison de cet ajustement.');
      return;
    }

    this.isHandlingPriceAdjustment.set(true);
    this.appointmentsService
      .proposePriceAdjustment(appointment.id, { proposedPrice, reason })
      .subscribe({
        next: (updated) => {
          this.appointment.update((current) =>
            this.mergeAppointment(current ?? appointment, updated),
          );
          this.isHandlingPriceAdjustment.set(false);
          this.isPriceAdjustmentModalOpen.set(false);
          this.feedback.success('Ajustement de prix envoyé au client.');
        },
        error: () => {
          this.isHandlingPriceAdjustment.set(false);
          this.feedback.error("Impossible d'envoyer cet ajustement de prix.");
        },
      });
  }

  protected markNoShow(appointment: AppointmentView): void {
    if (this.isUpdatingStatus()) return;
    if (!this.canProviderMarkClientAbsent()) {
      this.feedback.info(
        "L'absence client peut être signalée après l'heure du rendez-vous, sur une réservation payée ou en cours.",
      );
      return;
    }

    this.isUpdatingStatus.set(true);
    this.appointmentsService.markNoShow(appointment.id).subscribe({
      next: (updated) => {
        this.appointment.update((current) =>
          this.mergeAppointment(current ?? appointment, updated),
        );
        this.synchronizeLiveNavigation(updated);
        this.isUpdatingStatus.set(false);
        this.feedback.success('Absence du client signalée pour ce rendez-vous.');
      },
      error: () => {
        this.isUpdatingStatus.set(false);
        this.feedback.error("Impossible de signaler l'absence pour ce rendez-vous.");
      },
    });
  }

  protected async markOnTheWay(appointment: AppointmentView): Promise<void> {
    // Starting the trip opens the driver view, as a navigation app does.
    this.driverViewOffered = true;
    this.isMapTopView.set(false);
    await this.transitionOnTheWay(appointment, false);
  }

  protected markTravelerArrived(appointment: AppointmentView): void {
    if (!this.canTravelerMarkArrived()) {
      this.feedback.info(
        this.clientTravelsToProvider()
          ? "Le client doit d'abord partager sa position et arriver à destination."
          : "Le trajet doit être actif avant de confirmer l'arrivée.",
      );
      return;
    }

    if (this.providerTravelsToClient()) {
      this.isUpdatingStatus.set(true);
      this.stopProviderLocationSharing();
      const destination = this.providerArrivalDestination(appointment);
      if (!destination) {
        this.resolveProviderArrivalDestinationAndConfirm(appointment);
        return;
      }

      this.pinArrival(destination);
      this.clearNavigationRouteAfterArrival();
      this.renderArrivalOnMap(appointment, destination, null);
      this.submitProviderArrivalAtDestination(appointment, destination);
      return;
    }

    this.confirmClientArrival(appointment);
  }

  protected shareProviderLocation(appointment: AppointmentView): void {
    if (this.isUpdatingStatus() || !this.isRouteActorViewer()) return;

    void this.providerLocation.requestOrientationPermission();
    this.isUpdatingStatus.set(true);
    this.feedback.info(
      'Autorisez la localisation du navigateur pour partager automatiquement votre position réelle.',
    );
    this.resolveCurrentLocation(this.trackedTravelerPositionLabel())
      .then((location) => {
        const handleSuccess = (tracking: AppointmentTrackingView): void => {
          if (this.clientTravelsToProvider()) {
            this.routeActorArrivalConfirmed.set(false);
            this.arrivalState.clear(appointment.id);
          }
          this.setTrackingSafely(this.normalizeTrackingAfterTripStart(tracking));
          this.startProviderLocationSharing(appointment.id);
          this.isUpdatingStatus.set(false);
          this.feedback.success('Position partagée. Le trajet peut démarrer.');
        };

        this.appointmentsService.markProviderOnTheWay(appointment.id, location).subscribe({
          next: handleSuccess,
          error: () => {
            this.stopProviderLocationSharing();
            this.refreshTracking(appointment.id);
            this.isUpdatingStatus.set(false);
            this.feedback.error(
              "Impossible de partager la position. Vérifiez le GPS et l'état de la réservation.",
            );
          },
        });
      })
      .catch((error) => {
        this.isUpdatingStatus.set(false);
        this.feedback.error(this.formatter.providerLocationHelpMessage(error));
      });
  }

  protected toggleSatelliteMap(): void {
    if (!this.mapRenderer.supportsSatellite()) return;
    this.isSatelliteMapEnabled.update((enabled) => !enabled);
    this.mapRenderer.setSatellite(this.isSatelliteMapEnabled());
  }

  protected supportsSatelliteMap(): boolean {
    return this.mapRenderer.supportsSatellite();
  }

  protected toggleMapPerspective(): void {
    if (!this.isRouteActorViewer()) return;

    if (!this.isMapTopView() && this.mapRenderer.getCameraMode() === 'FREE') {
      this.mapRenderer.recenterNavigationCamera();
      window.setTimeout(() => this.updateGoogleMaps(), 60);
      return;
    }

    this.isMapTopView.update((enabled) => !enabled);
    this.mapRenderer.setTopView(this.isMapTopView());
    window.setTimeout(() => this.updateGoogleMaps(), 60);
  }

  private effectiveMapTopView(): boolean {
    return !this.isRouteActorViewer() || this.isMapTopView();
  }

  protected toggleMapFullscreen(): void {
    if (this.isMapFullscreen()) {
      this.exitMapFullscreen();
      return;
    }

    this.isMapFullscreen.set(true);
    window.setTimeout(() => this.updateGoogleMaps(), 80);
  }

  protected exitMapFullscreen(): void {
    if (!this.isMapFullscreen()) return;
    this.isMapFullscreen.set(false);
    window.setTimeout(() => this.updateGoogleMaps(), 80);
  }

  protected setMapDirection(headingDegrees: number): void {
    const normalizedHeading = ((headingDegrees % 360) + 360) % 360;
    this.mapHeadingDegrees.set(normalizedHeading);
    this.mapRenderer.setHeading(normalizedHeading);
  }

  protected toggleNavigationVoice(): void {
    this.isNavigationVoiceEnabled.update((enabled) => !enabled);
    if (this.isNavigationVoiceEnabled()) {
      this.navigationService.resetVoice();
      this.announceNavigationInstruction(true);
    } else {
      this.navigationService.cancelVoice();
    }
  }

  protected selectRouteAlternative(routeId: string): void {
    if (!this.isRouteActorViewer()) return;
    const route = this.routeOptions.find((option) => option.id === routeId);
    if (!route) return;

    this.selectedRouteId.set(routeId);
    this.applySelectedRoute(route);
    this.refreshRouteAlternatives();
    this.updateGoogleMaps();
    const reservationId = this.appointment()?.id;
    const sessionStartedAt = this.tracking()?.startedAt;
    if (reservationId && sessionStartedAt) {
      this.trackingRealtime.publishRouteSelection({
        reservationId,
        sessionStartedAt,
        routeId: route.id,
        coordinates: route.coordinates.map(([lat, lng]) => ({ lat, lng })),
        distanceKm: route.distanceKm,
        durationMinutes: route.durationMinutes,
        navigationSteps: route.navigationSteps,
        selectedAt: new Date().toISOString(),
      });
    }
  }

  protected startTeleconsultation(appointment: AppointmentView): void {
    if (!appointment.conversationId) {
      if (this.isPreparingTeleconsultationCall()) return;
      this.isPreparingTeleconsultationCall.set(true);
      this.messagesService
        .createConversation({
          reservationId: appointment.id,
          professionalProfileId: appointment.professionalId,
        })
        .subscribe({
          next: (conversation) => {
            const appointmentWithConversation = { ...appointment, conversationId: conversation.id };
            this.appointment.update((current) =>
              current?.id === appointment.id
                ? { ...current, conversationId: conversation.id }
                : current,
            );
            this.isPreparingTeleconsultationCall.set(false);
            this.startTeleconsultation(appointmentWithConversation);
          },
          error: () => {
            this.isPreparingTeleconsultationCall.set(false);
            this.feedback.error("Impossible de préparer la conversation sécurisée pour l'appel.");
          },
        });
      return;
    }
    const counterpartName = this.isProviderViewer()
      ? appointment.clientName
      : appointment.doctorName;
    const counterpartAvatar = this.isProviderViewer()
      ? appointment.clientAvatarUrl
      : appointment.avatarUrl;
    void this.calls.start(
      appointment.conversationId,
      'VIDEO',
      counterpartName,
      counterpartAvatar || null,
    );
  }

  private async resumeOrStartTeleconsultation(appointment: AppointmentView): Promise<void> {
    try {
      // Au rechargement, CallFacade restaure l'appel depuis le backend. Lire
      // d'abord cette meme source evite de creer un second appel pendant la
      // courte fenetre de reconnexion du socket.
      const activeCall = await firstValueFrom(this.callsApi.getActiveCall());
      const current = this.appointment();
      if (
        !current ||
        current.id !== appointment.id ||
        current.status !== 'EN_COURS' ||
        this.teleconsultationCompleted()
      ) {
        return;
      }

      // An old call this tab never joined must not block the consultation: the
      // server ends it when nobody is left, or answers that the line is busy.
      const isLiveHere =
        !!activeCall &&
        (this.calls.ownsCall(activeCall.callId) ||
          (activeCall.status === 'RINGING' && activeCall.direction === 'INCOMING'));
      if (isLiveHere) return;

      this.startTeleconsultation(current);
    } catch {
      // Ne pas demarrer un nouvel appel quand l'etat serveur est inconnu :
      // une reconnexion ulterieure relancera la verification sans doublon.
      this.autoStartedTeleconsultationId = null;
    }
  }

  protected toggleTeleconsultation(): void {
    if (!this.calls.call()) return;
    if (this.isDoctorViewer() && this.calls.call()?.phase === 'ACTIVE') {
      this.isTeleconsultationEndConfirmationOpen.set(true);
      return;
    }
    void this.endTeleconsultationCall();
  }

  protected setWaitingRoomMicrophone(enabled: boolean): void {
    this.waitingRoomMicrophoneEnabled.set(enabled);
  }

  protected setWaitingRoomCamera(enabled: boolean): void {
    this.waitingRoomCameraEnabled.set(enabled);
  }

  protected sendTeleconsultationChatMessage(appointment: AppointmentView): void {
    const conversationId = appointment.conversationId;
    const content = this.teleconsultationChatDraft().trim();
    if (!conversationId || !content || this.isSendingTeleconsultationMessage()) return;

    this.isSendingTeleconsultationMessage.set(true);
    this.messagesService
      .sendMessage(conversationId, content)
      .pipe(finalize(() => this.isSendingTeleconsultationMessage.set(false)))
      .subscribe({
        next: (message) => {
          this.teleconsultationMessages.update((messages) => [...messages, message]);
          this.teleconsultationChatDraft.set('');
        },
        error: () => this.feedback.error("Le message n'a pas pu être envoyé."),
      });
  }

  protected uploadTeleconsultationDocument(event: Event, appointment: AppointmentView): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const conversationId = appointment.conversationId;
    input.value = '';
    if (!file || !conversationId || this.isUploadingTeleconsultationDocument()) return;

    this.isUploadingTeleconsultationDocument.set(true);
    this.messagesService
      .uploadMedia(file)
      .pipe(
        switchMap(({ mediaUrl }) =>
          this.messagesService.sendMessage(
            conversationId,
            `Document partagé : ${file.name}`,
            mediaUrl,
          ),
        ),
        finalize(() => this.isUploadingTeleconsultationDocument.set(false)),
      )
      .subscribe({
        next: (message) =>
          this.teleconsultationMessages.update((messages) => [...messages, message]),
        error: () => this.feedback.error("Le document n'a pas pu être envoyé."),
      });
  }

  protected deleteTeleconsultationDocument(
    event: Event | null,
    message: ConversationMessage,
  ): void {
    event?.stopPropagation();
    if (!this.isOwnTeleconsultationMessage(message)) return;
    if (this.deletingTeleconsultationDocumentIds().has(message.id)) return;

    this.deletingTeleconsultationDocumentIds.update((ids) => new Set(ids).add(message.id));
    this.messagesService
      .deleteTeleconsultationDocument(message.conversationId, message.id)
      .pipe(
        finalize(() =>
          this.deletingTeleconsultationDocumentIds.update((ids) => {
            const next = new Set(ids);
            next.delete(message.id);
            return next;
          }),
        ),
      )
      .subscribe({
        next: () => {
          this.removeTeleconsultationDocumentLocally(message.id);
          this.feedback.success('Document supprimé.');
        },
        error: (error) =>
          this.feedback.error(getHttpErrorMessage(error, "Le document n'a pas pu être supprimé.")),
      });
  }

  private removeTeleconsultationDocumentLocally(messageId: string): void {
    this.teleconsultationMessages.update((messages) =>
      messages.filter(({ id }) => id !== messageId),
    );
    if (this.teleconsultationDocumentPreview()?.message.id === messageId) {
      this.closeTeleconsultationDocumentPreview();
    }
  }

  protected downloadTeleconsultationDocument(message: ConversationMessage): void {
    if (!message.mediaUrl) return;
    this.messagesService.resolveMediaDownloadTarget(message.mediaUrl).subscribe({
      next: (target) => {
        const link = document.createElement('a');
        link.href = target.url;
        link.download = target.fileName;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
        if (target.revokeAfterUse) window.setTimeout(() => URL.revokeObjectURL(target.url), 1000);
      },
      error: () => this.feedback.error("Le document n'a pas pu être téléchargé."),
    });
  }

  protected openTeleconsultationDocument(message: ConversationMessage): void {
    if (!message.mediaUrl) return;
    this.closeTeleconsultationDocumentPreview();
    this.messagesService.resolveMediaDownloadTarget(message.mediaUrl).subscribe({
      next: (target) => {
        const fileName = this.teleconsultationDocumentName(message);
        const extension = fileName.split('.').pop()?.toLocaleLowerCase('fr-FR') ?? '';
        const kind: TeleconsultationDocumentPreview['kind'] =
          extension === 'pdf'
            ? 'pdf'
            : ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(extension)
              ? 'image'
              : 'unsupported';
        this.teleconsultationDocumentZoom.set(100);
        this.teleconsultationDocumentPreview.set({
          message,
          fileName,
          url: target.url,
          safeUrl: this.sanitizer.bypassSecurityTrustResourceUrl(
            kind === 'pdf' ? `${target.url}#toolbar=0&navpanes=0&view=FitH` : target.url,
          ),
          revokeAfterUse: target.revokeAfterUse,
          kind,
        });
      },
      error: () => this.feedback.error("Le document n'a pas pu être ouvert."),
    });
  }

  protected closeTeleconsultationDocumentPreview(): void {
    const preview = this.teleconsultationDocumentPreview();
    if (preview?.revokeAfterUse) URL.revokeObjectURL(preview.url);
    this.teleconsultationDocumentPreview.set(null);
    this.teleconsultationDocumentZoom.set(100);
  }

  protected changeTeleconsultationDocumentZoom(delta: number): void {
    this.teleconsultationDocumentZoom.update((zoom) => Math.min(200, Math.max(50, zoom + delta)));
  }

  protected teleconsultationDocumentName(message: ConversationMessage): string {
    const content = message.content?.replace(/^Document partagé\s*:\s*/i, '').trim();
    if (content) return content;
    const mediaUrl = message.mediaUrl ?? '';
    const cleanUrl = mediaUrl.split('?')[0].split('#')[0];
    return decodeURIComponent(cleanUrl.split('/').pop() || 'Document partagé');
  }

  protected isOwnTeleconsultationMessage(message: ConversationMessage): boolean {
    return message.senderId === this.currentUser()?.id;
  }

  protected enterTeleconsultationWaitingRoom(appointment: AppointmentView): void {
    if (this.isDoctorViewer()) {
      this.runProviderPrimaryAction(appointment);
      return;
    }

    if (this.calls.call()?.phase === 'INCOMING') {
      void this.calls.accept();
      return;
    }

    this.feedback.info("Vous êtes dans la salle d'attente. Le médecin démarrera l'appel.");
  }

  private async endTeleconsultationCall(): Promise<void> {
    const activeCall = this.calls.call();
    const wasAccepted = activeCall?.phase === 'ACTIVE';
    await this.calls.end();
    if (wasAccepted && !this.calls.call() && this.isDoctorViewer()) {
      this.teleconsultationCallEnded.set(true);
    }
  }

  protected continueTeleconsultationCall(): void {
    this.isTeleconsultationEndConfirmationOpen.set(false);
  }

  protected confirmTeleconsultationEndAndContinue(appointment: AppointmentView): void {
    if (this.isUpdatingStatus()) return;
    this.isTeleconsultationEndConfirmationOpen.set(false);
    void this.endTeleconsultationAndContinueToPrescription(appointment);
  }

  private async endTeleconsultationAndContinueToPrescription(
    appointment: AppointmentView,
  ): Promise<void> {
    try {
      await this.endTeleconsultationCall();
      if (!this.calls.call() && this.teleconsultationCallEnded()) {
        this.confirmTeleconsultationCompleted(appointment);
      }
    } catch {
      this.feedback.error("Impossible de terminer l'appel pour le moment.");
    }
  }

  protected confirmTeleconsultationCompleted(appointment: AppointmentView): void {
    if (!this.isDoctorViewer() || this.isUpdatingStatus()) return;
    this.isUpdatingStatus.set(true);
    this.appointmentsService.confirmTeleconsultationCompleted(appointment.id).subscribe({
      next: (updated) => {
        this.appointment.update((current) =>
          this.mergeAppointment(current ?? appointment, updated),
        );
        this.teleconsultationCompleted.set(true);
        this.teleconsultationMessages.set([]);
        this.closeTeleconsultationDocumentPreview();
        this.isUpdatingStatus.set(false);
        this.feedback.success('Téléconsultation terminée. Vous pouvez maintenant prescrire.');
      },
      error: (error) => {
        this.isUpdatingStatus.set(false);
        this.feedback.error(
          getHttpErrorMessage(error, 'Impossible de confirmer la fin de la téléconsultation.'),
        );
      },
    });
  }

  protected teleconsultationDurationLabel(): string {
    const duration = this.calls.durationSeconds();
    const minutes = Math.floor(duration / 60);
    const seconds = duration % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  protected teleconsultationMainName(appointment: AppointmentView): string {
    return this.isProviderViewer() ? appointment.clientName : appointment.doctorName;
  }

  protected teleconsultationLocalAvatar(appointment: AppointmentView): string | null | undefined {
    return this.isProviderViewer() ? appointment.avatarUrl : appointment.clientAvatarUrl;
  }

  protected teleconsultationLocalInitials(appointment: AppointmentView): string {
    return this.isProviderViewer()
      ? this.avatarInitials(appointment)
      : this.clientInitials(appointment);
  }

  protected teleconsultationMainRole(): string {
    return this.isProviderViewer() ? 'PATIENT' : 'MÉDECIN';
  }

  protected teleconsultationRemoteVideoTracks(): RemoteTrack[] {
    const muted = this.calls.mutedRemoteTrackIds();
    return this.calls
      .remoteTrack()
      .filter(
        (track) =>
          track.kind === 'video' && !track.isMuted && (!track.sid || !muted.has(track.sid)),
      );
  }

  private watchTeleconsultationCompletion(appointment: AppointmentView): void {
    this.teleconsultationStatusSubscription?.unsubscribe();
    this.teleconsultationCompleted.set(
      appointment.notes?.includes('---JOKKO_TELECONSULTATION_COMPLETED---') ?? false,
    );
    this.teleconsultationCallEnded.set(false);
    if (appointment.consultationType !== 'TELECONSULTATION') return;
    if (appointment.status !== 'EN_COURS' && appointment.status !== 'TERMINEE') return;

    const sessionStartedAt = Date.parse(appointment.workStartedAt ?? appointment.updatedAt);

    this.teleconsultationStatusSubscription = timer(0, 2500)
      .pipe(switchMap(() => this.callsApi.listHistory().pipe(catchError(() => of([])))))
      .subscribe((history) => {
        this.teleconsultationCallEnded.set(
          history.some(
            (call) =>
              // The conversation is created with the first call, after this watch.
              call.conversationId === this.appointment()?.conversationId &&
              call.kind === 'VIDEO' &&
              call.status === 'ENDED' &&
              !!call.acceptedAt &&
              !!call.endedAt &&
              // Dropped as soon as answered: nobody was seen.
              Date.parse(call.endedAt) - Date.parse(call.acceptedAt) >= 30_000 &&
              Number.isFinite(sessionStartedAt) &&
              Date.parse(call.startedAt) >= sessionStartedAt,
          ),
        );
      });
  }

  private async transitionOnTheWay(appointment: AppointmentView, silent: boolean): Promise<void> {
    if (this.isUpdatingStatus()) return;
    if (!this.canMarkTravelerOnTheWay()) {
      if (!silent) {
        this.feedback.info(
          "Le suivi en route s'active après confirmation et paiement de la réservation.",
        );
      }
      return;
    }

    if (!silent) {
      void this.providerLocation.requestOrientationPermission();
    }
    this.isUpdatingStatus.set(true);
    this.routeActorArrivalConfirmed.set(false);
    this.arrivalState.clear(appointment.id);
    this.routeCoordinates = [];
    this.routeOptions = [];
    this.routeCoordinatesKey = '';
    this.routeDestinationKey = '';
    this.routeRequestedDestinationKey = '';
    this.routeAlternatives.set([]);
    this.routeDistanceKm.set(null);
    this.routeDurationMinutes.set(null);
    this.routeStatus.set('idle');
    this.mapRenderer.resetRoute();
    if (!silent) {
      this.feedback.info(
        'Partagez votre position GPS réelle pour activer le trajet automatiquement.',
      );
    }

    const location = await this.resolveCurrentLocation(this.trackedTravelerPositionLabel()).catch(
      (error) => {
        if (!silent) {
          this.feedback.error(this.formatter.providerLocationHelpMessage(error));
        }
        return null;
      },
    );
    if (!location) {
      this.isUpdatingStatus.set(false);
      return;
    }
    this.appointmentsService.markProviderOnTheWay(appointment.id, location).subscribe({
      next: (tracking) => {
        this.setTrackingSafely(this.normalizeTrackingAfterTripStart(tracking));
        this.refreshAppointmentState(appointment.id);
        this.resolveDestinationCoordinates(this.currentRouteDestinationAddress(appointment));
        this.startProviderLocationSharing(appointment.id);
        this.isUpdatingStatus.set(false);
        if (!silent) {
          this.feedback.success(`Statut mis à jour : ${this.trackedTravelerRoleLabel()} en route.`);
        }
      },
      error: (error) => {
        this.isUpdatingStatus.set(false);
        if (!silent) {
          this.feedback.error(
            getHttpErrorMessage(
              error,
              "Impossible d'activer le suivi en route. Vérifiez que la réservation est payée.",
            ),
          );
        }
      },
    });
  }

  protected startWork(appointment: AppointmentView): void {
    this.transitionStartWork(appointment, false);
  }

  private transitionStartWork(appointment: AppointmentView, silent: boolean): void {
    if (this.isUpdatingStatus()) return;
    if (!this.canProviderStartWork()) {
      if (!silent) {
        this.feedback.info(
          'La prestation peut commencer uniquement quand le participant qui se déplace est arrivé à destination.',
        );
      }
      return;
    }

    this.isUpdatingStatus.set(true);
    this.submitStartWork(appointment, silent);
  }

  private submitStartWork(appointment: AppointmentView, silent: boolean): void {
    this.appointmentsService.startAppointment(appointment.id).subscribe({
      next: (updated) => {
        this.appointment.update((current) =>
          this.mergeAppointment(current ?? appointment, updated),
        );
        // Only now that it has started can the end of the call be watched.
        const started = this.appointment();
        if (started?.consultationType === 'TELECONSULTATION') {
          this.watchTeleconsultationCompletion(started);
        }
        if (this.isParcelTransportAppointment(updated)) {
          this.beginParcelDropoffTracking(updated);
        } else {
          this.synchronizeLiveNavigationAfterStatusPaint(updated);
          this.refreshAppointmentState(updated.id);
          this.refreshTracking(updated.id);
          this.stopProviderLocationSharing();
        }
        this.isUpdatingStatus.set(false);
        if (!silent) {
          this.feedback.success(
            this.isParcelTransportAppointment(updated)
              ? 'Retrait confirmé. Trajet vers le destinataire active.'
              : 'Prestation démarrée.',
          );
        }
      },
      error: () => {
        this.isUpdatingStatus.set(false);
        if (!silent) {
          this.feedback.error(
            "Impossible de démarrer. Vérifiez que le trajet est actif et que l'arrivée est confirmée.",
          );
        }
      },
    });
  }

  protected completeWork(appointment: AppointmentView): void {
    this.transitionCompleteWork(appointment, false);
  }

  private transitionCompleteWork(appointment: AppointmentView, silent: boolean): void {
    if (this.isUpdatingStatus()) return;
    if (!this.canProviderCompleteWork()) {
      if (!silent) {
        this.feedback.info('La prestation doit être démarrée avant de pouvoir être terminée.');
      }
      return;
    }

    this.isUpdatingStatus.set(true);
    const prescription = this.isMedicalAppointment()
      ? this.currentMedicalPrescriptionPayload()
      : undefined;
    const hasPrescriptionToPersist =
      prescription !== undefined && this.medicalPrescriptionService.hasContent(prescription);
    const completion$ =
      this.isMedicalAppointment() && hasPrescriptionToPersist
        ? this.appointmentsService.saveMedicalPrescription(appointment.id, prescription).pipe(
            catchError(() => of(null)),
            switchMap(() =>
              this.appointmentsService.completeAppointment(appointment.id, prescription),
            ),
          )
        : this.appointmentsService.completeAppointment(appointment.id, prescription);

    completion$.subscribe({
      next: (updated) => {
        this.appointment.update((current) =>
          this.mergeAppointment(current ?? appointment, updated),
        );
        this.hydrateMedicalPrescriptionFromAppointment(updated);
        this.synchronizeLiveNavigationAfterStatusPaint(updated);
        this.loadTerminalTrackingSnapshot(appointment.id);
        this.refreshAppointmentState(appointment.id);
        this.isUpdatingStatus.set(false);
        if (!silent) {
          this.feedback.success('Prestation terminée.');
        }
      },
      error: () => {
        this.isUpdatingStatus.set(false);
        if (!silent) {
          this.feedback.error('Impossible de terminer cette prestation pour le moment.');
        }
      },
    });
  }

  protected workProgressSteps(): Array<{ label: string; state: 'done' | 'active' | 'pending' }> {
    return [
      { label: 'Diagnostic', state: 'done' },
      { label: 'Réparations', state: 'active' },
      { label: 'Test', state: 'pending' },
    ];
  }

  private loadAppointment(appointmentId: string): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    this.appointmentsService.getAppointmentById(appointmentId).subscribe({
      next: (appointment) => {
        this.medicalPrescriptionDraftDirty = false;
        this.medicalPrescriptionSaveVersion = 0;
        this.appointment.set(appointment);
        this.startPaymentStatusRefresh(appointmentId);
        this.watchTeleconsultationCompletion(appointment);
        this.hydrateMedicalPrescriptionFromAppointment(appointment);
        this.selectedRating.set(appointment.clientRating ?? 0);
        this.reviewComment.set(appointment.clientReview ?? '');
        this.hydrateInitialTrackingBeforeReveal(appointment);
      },
      error: (error) => {
        const notFoundOrForbidden =
          error instanceof HttpErrorResponse && (error.status === 403 || error.status === 404);
        this.errorMessage.set(
          notFoundOrForbidden
            ? "Ce rendez-vous n'existe plus ou n'est pas accessible avec votre compte."
            : 'Impossible de charger ce rendez-vous.',
        );
        this.isLoading.set(false);
      },
    });
  }

  private beginParcelDropoffTracking(appointment: AppointmentView): void {
    const previousTracking = this.tracking();
    const startedAt = new Date().toISOString();

    this.routeActorArrivalConfirmed.set(false);
    this.arrivalState.clear(appointment.id);
    this.prepareParcelDropoffNavigationAfterPickup(appointment);

    if (previousTracking) {
      // Afficher sans interruption le vehicule au point de retrait pendant
      // que le premier echantillon GPS reactive la session cote backend.
      this.setTrackingSafely({
        ...previousTracking,
        trackingStatus: 'EN_ROUTE',
        startedAt,
        endedAt: null,
        presence: {
          ...previousTracking.presence,
          status: 'EN_ROUTE',
        },
        route: null,
      });
    }

    this.synchronizeLiveNavigationAfterStatusPaint(appointment);
    this.refreshAppointmentState(appointment.id);
    this.stopProviderLocationSharing();
    this.startProviderLocationSharing(appointment.id);
    this.updateGoogleMaps();
  }

  private hydrateInitialTrackingBeforeReveal(appointment: AppointmentView): void {
    const reveal = (): void => {
      this.isLoading.set(false);
      // Une nouvelle instance de page peut encore partager l'etat d'arrivee
      // du trajet vers l'expediteur. Le retrait valide ouvre un nouveau
      // trajet et doit toujours effacer cet ancien point d'arrivee.
      if (this.isParcelTransportAppointment(appointment) && this.isParcelPickupValidated()) {
        this.prepareParcelDropoffNavigationAfterPickup(appointment);
      }
      this.synchronizeLiveNavigation(appointment);
      if (appointment.status === 'TERMINEE') {
        this.loadTerminalTrackingSnapshot(appointment.id);
      } else if (!this.isTerminalStatus(appointment.status)) {
        this.resolveDestinationCoordinates(this.currentRouteDestinationAddress(appointment));
        window.setTimeout(() => void this.initializeGoogleMaps(), 0);
      }
    };

    if (appointment.status !== 'PAYEE_SEQUESTRE' && appointment.status !== 'EN_COURS') {
      reveal();
      return;
    }

    // Ne jamais peindre l'ecran initial avant de connaitre l'etat reel du
    // trajet. Le premier snapshot determine directement Trajet/Intervention.
    this.appointmentsService
      .getAppointmentTracking(appointment.id)
      .pipe(catchError(() => of(null)))
      .subscribe((tracking) => {
        if (tracking) this.setTrackingSafely(tracking);
        reveal();
      });
  }

  private safeReturnUrl(): string | null {
    return safeInternalUrl(this.route.snapshot.queryParamMap.get('returnUrl'));
  }

  private startTrackingPolling(appointmentId: string): void {
    this.trackingSubscription?.unsubscribe();
    this.trackingLocationSubscription?.unsubscribe();
    this.trackingRouteMetadataSubscription?.unsubscribe();
    this.missionSubscription?.unsubscribe();
    this.routeSelectionSubscription?.unsubscribe();
    this.connectionSubscription?.unsubscribe();
    this.appointmentStatePollingSubscription?.unsubscribe();
    const fallbackPolling$ = this.trackingRealtime.connectionState$.pipe(
      distinctUntilChanged(),
      switchMap((state) =>
        state === 'connected'
          ? EMPTY
          : timer(0, TRACKING_FALLBACK_POLL_INTERVAL_MS).pipe(
              switchMap(() =>
                this.appointmentsService
                  .getAppointmentTracking(appointmentId)
                  .pipe(catchError(() => of(null))),
              ),
            ),
      ),
    );
    const realtime$ = this.trackingRealtime
      .watchReservation(appointmentId)
      .pipe(catchError(() => of(null)));

    this.trackingSubscription = merge(fallbackPolling$, realtime$).subscribe((tracking) => {
      if (tracking) {
        this.setTrackingSafely(tracking);
      }
    });
    this.connectionSubscription = this.trackingRealtime.connectionState$.subscribe((state) => {
      this.trackingStore.setConnectionState(state);
      if (state === 'connected') this.refreshAppointmentState(appointmentId);
    });
    this.appointmentStatePollingSubscription = timer(
      APPOINTMENT_STATE_FALLBACK_INITIAL_DELAY_MS,
      APPOINTMENT_STATE_FALLBACK_INTERVAL_MS,
    )
      .pipe(
        switchMap(() =>
          this.isUpdatingStatus()
            ? of(null)
            : this.appointmentsService
                .getAppointmentById(appointmentId)
                .pipe(catchError(() => of(null))),
        ),
      )
      .subscribe((appointment) => {
        if (appointment) {
          this.applyRefreshedAppointment(appointment);
        }
      });
    this.missionSubscription = this.trackingRealtime.missionUpdated$.subscribe((event) => {
      if (event.reservationId !== appointmentId) return;
      this.trackingStore.setMissionEvent(event);
      if (event.tracking) {
        this.setTrackingSafely(event.tracking);
      } else {
        this.refreshTracking(appointmentId);
      }
      this.refreshAppointmentState(appointmentId);
    });
    this.trackingLocationSubscription = this.trackingRealtime.locationUpdated$.subscribe(
      (event) => {
        if (event.reservationId === appointmentId) this.applyRealtimeLocation(event);
      },
    );
    this.trackingRouteMetadataSubscription = this.trackingRealtime.routeMetadataUpdated$.subscribe(
      (event) => {
        if (event.reservationId === appointmentId) this.applyRealtimeRouteMetadata(event);
      },
    );
    this.routeSelectionSubscription = this.trackingRealtime.routeSelected$.subscribe((event) => {
      if (
        event.reservationId !== appointmentId ||
        this.isRouteActorViewer() ||
        event.coordinates.length < 2
      )
        return;
      const currentSession = this.tracking()?.startedAt;
      const eventStartedAtMs = Date.parse(event.sessionStartedAt);
      const currentStartedAtMs = Date.parse(currentSession ?? '');
      if (event.sessionStartedAt !== currentSession) {
        // Le tracé peut arriver avant le snapshot de la nouvelle session.
        if (
          !Number.isFinite(currentStartedAtMs) ||
          (Number.isFinite(eventStartedAtMs) && eventStartedAtMs > currentStartedAtMs)
        ) {
          this.pendingRouteSelection = event;
          this.refreshTracking(appointmentId);
          this.refreshAppointmentState(appointmentId);
        }
        return;
      }
      const appointment = this.appointment();
      if (
        appointment &&
        this.isParcelTransportAppointment(appointment) &&
        !this.isParcelDropoffNavigationActive()
      ) {
        this.pendingRouteSelection = event;
        this.refreshAppointmentState(appointmentId);
        return;
      }
      this.installSharedRouteSelection(event);
    });
  }

  private installSharedRouteSelection(event: TrackingRouteSelection): void {
    const coordinates = event.coordinates.map(({ lat, lng }) => [lat, lng] as [number, number]);
    if (coordinates.length < 2) return;
    this.routeOptions = [
      {
        id: event.routeId,
        coordinates,
        distanceKm: event.distanceKm,
        durationMinutes: event.durationMinutes,
        navigationSteps: event.navigationSteps,
      },
    ];
    this.selectedRouteId.set(event.routeId);
    this.applySelectedRoute(this.routeOptions[0]);
    this.routeStatus.set('ready');
    this.updateGoogleMaps();
  }

  private applyPendingRouteSelection(): void {
    const event = this.pendingRouteSelection;
    if (!event || event.sessionStartedAt !== this.tracking()?.startedAt) return;
    const appointment = this.appointment();
    if (
      !appointment ||
      (this.isParcelTransportAppointment(appointment) && !this.isParcelDropoffNavigationActive())
    )
      return;
    this.pendingRouteSelection = null;
    this.installSharedRouteSelection(event);
  }

  private synchronizeLiveNavigation(appointment: AppointmentView): void {
    if (this.isTerminalStatus(appointment.status)) {
      this.stopLiveNavigation(appointment.id, false);
      return;
    }

    if (!this.shouldRunLiveNavigation(appointment)) {
      this.stopLiveNavigation(appointment.id, false);
      return;
    }

    if (!this.trackingSubscription) {
      this.startTrackingPolling(appointment.id);
    }
  }

  private synchronizeLiveNavigationAfterStatusPaint(appointment: AppointmentView): void {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const current = this.appointment();
        if (!current || current.id !== appointment.id || current.status !== appointment.status) {
          return;
        }

        this.synchronizeLiveNavigation(current);
      });
    });
  }

  private stopLiveNavigation(appointmentId?: string, resetTracking = false): void {
    this.clearRouteJoiningTimer();
    this.trackingSubscription?.unsubscribe();
    this.trackingLocationSubscription?.unsubscribe();
    this.trackingRouteMetadataSubscription?.unsubscribe();
    this.missionSubscription?.unsubscribe();
    this.routeSelectionSubscription?.unsubscribe();
    this.connectionSubscription?.unsubscribe();
    this.appointmentStatePollingSubscription?.unsubscribe();
    this.trackingSubscription = undefined;
    this.trackingLocationSubscription = undefined;
    this.trackingRouteMetadataSubscription = undefined;
    this.missionSubscription = undefined;
    this.routeSelectionSubscription = undefined;
    this.pendingRouteSelection = null;
    this.connectionSubscription = undefined;
    this.appointmentStatePollingSubscription = undefined;
    this.stopProviderLocationSharing();
    if (appointmentId) {
      this.trackingRealtime.stopWatching(appointmentId);
    }
    this.resetNavigationPresentation();
    if (resetTracking) {
      this.trackingStore.reset();
    }
  }

  private suspendNavigationPresentation(): void {
    this.stopProviderLocationSharing();
    this.resetNavigationPresentation();
  }

  private resetNavigationPresentation(): void {
    this.clearRouteJoiningTimer();
    this.navigationService.cancelVoice();
    this.mapRenderer.destroyRouteMap();
    this.routeCoordinates = [];
    this.routeOptions = [];
    this.routeAlternatives.set([]);
    this.routeCoordinatesKey = '';
    this.routeDestinationKey = '';
    this.routeRequestedDestinationKey = '';
    this.routeDistanceKm.set(null);
    this.routeDurationMinutes.set(null);
    this.routeStatus.set('idle');
  }

  private loadTerminalTrackingSnapshot(appointmentId: string): void {
    this.appointmentsService
      .getAppointmentTracking(appointmentId)
      .pipe(catchError(() => of(null)))
      .subscribe((tracking) => {
        if (tracking) {
          const normalizedTracking = this.normalizeArrivedTravelerTracking(tracking);
          this.trackingStore.setTracking(normalizedTracking);
          this.syncAppointmentStatusFromTracking(normalizedTracking);
        }
      });
  }

  private isTerminalStatus(status: AppointmentView['status']): boolean {
    return this.isTerminalAppointmentStatus(status);
  }

  private shouldRunLiveNavigation(appointment: AppointmentView): boolean {
    return LIVE_TRACKING_STATUSES.has(appointment.status) && this.canShowLiveTracking(appointment);
  }

  private refreshAppointmentState(appointmentId: string): void {
    this.appointmentsService
      .getAppointmentById(appointmentId)
      .pipe(catchError(() => of(null)))
      .subscribe((appointment) => {
        if (appointment) {
          this.applyRefreshedAppointment(appointment);
        }
      });
  }

  /**
   * The reservation socket normally updates the provider instantly when the
   * client pays. This short-lived fallback keeps the action available if the
   * socket reconnects at that precise moment.
   */
  private startPaymentStatusRefresh(appointmentId: string): void {
    if (!this.isProviderViewer()) return;

    this.paymentStatusRefreshSubscription?.unsubscribe();
    this.paymentStatusRefreshSubscription = timer(0, PAYMENT_STATUS_REFRESH_INTERVAL_MS)
      .pipe(
        switchMap(() => {
          const appointment = this.appointment();
          if (appointment?.status && appointment.status !== 'CONFIRMEE') {
            this.paymentStatusRefreshSubscription?.unsubscribe();
            return of(null);
          }
          return this.appointmentsService
            .getAppointmentById(appointmentId)
            .pipe(catchError(() => of(null)));
        }),
      )
      .subscribe((appointment) => {
        if (appointment) this.applyRefreshedAppointment(appointment);
      });
  }

  private confirmClientArrival(appointment: AppointmentView): void {
    const currentPosition = this.currentReservationTrackingPoint();
    if (!currentPosition) {
      this.routeActorArrivalConfirmed.set(false);
      this.arrivalState.clear(appointment.id);
      this.feedback.info(
        "Partagez d'abord votre position GPS réelle avant de confirmer l'arrivée.",
      );
      return;
    }

    const destination = this.providerArrivalDestination(appointment);
    if (!destination) {
      this.routeActorArrivalConfirmed.set(false);
      this.arrivalState.clear(appointment.id);
      this.feedback.error(
        "L'adresse d'intervention ne peut pas encore être positionnée sur la carte.",
      );
      return;
    }

    this.isUpdatingStatus.set(true);
    this.stopProviderLocationSharing();
    this.pinArrival(destination);
    this.clearNavigationRouteAfterArrival();
    this.renderArrivalOnMap(appointment, destination, this.reliableTrackingHeading());

    this.appointmentsService.confirmTrackingArrival(appointment.id).subscribe({
      next: (tracking) => {
        this.setTrackingSafely(tracking);
        this.stopProviderLocationSharing();
        this.refreshAppointmentAfterArrival(appointment.id);
        this.feedback.success('Arrivée confirmée. Le médecin peut commencer la prestation.');
      },
      error: () => {
        this.isUpdatingStatus.set(false);
        this.feedback.error("Impossible de confirmer l'arrivée pour le moment.");
      },
    });
  }

  private providerArrivalDestination(appointment: AppointmentView): MapCoordinate | null {
    const destination =
      this.destinationCoordinates() ||
      this.currentRouteDestinationCoordinates() ||
      this.geo.extractCoordinatesFromAddress(
        this.geo.normalizeAddressQuery(this.currentRouteDestinationAddress(appointment)),
      );

    if (destination && this.geo.isCoordinateInSenegal(destination.lat, destination.lng)) {
      this.destinationCoordinates.set(destination);
      this.destinationStatus.set('ready');
      return destination;
    }

    return null;
  }

  private resolveProviderArrivalDestinationAndConfirm(appointment: AppointmentView): void {
    const query = this.geo.normalizeAddressQuery(this.currentRouteDestinationAddress(appointment));
    if (!query) {
      this.isUpdatingStatus.set(false);
      this.feedback.error("Adresse d'intervention introuvable sur la carte.");
      return;
    }

    this.destinationStatus.set('resolving');
    this.appointmentsService.geocodeAddress(query).subscribe({
      next: (result) => {
        if (!result || !this.geo.isCoordinateInSenegal(result.latitude, result.longitude)) {
          this.destinationStatus.set('unavailable');
          this.isUpdatingStatus.set(false);
          this.feedback.error("Adresse d'intervention introuvable sur la carte.");
          return;
        }

        const destination = { lat: result.latitude, lng: result.longitude };
        this.destinationCoordinates.set(destination);
        this.destinationStatus.set('ready');
        this.pinArrival(destination);
        this.clearNavigationRouteAfterArrival();
        this.renderArrivalOnMap(appointment, destination, null);
        this.submitProviderArrivalAtDestination(appointment, destination);
      },
      error: () => {
        this.destinationStatus.set('unavailable');
        this.isUpdatingStatus.set(false);
        this.feedback.error("Impossible de localiser l'adresse d'intervention pour le moment.");
      },
    });
  }

  private submitProviderArrivalAtDestination(
    appointment: AppointmentView,
    destination: MapCoordinate,
  ): void {
    this.appointmentsService.confirmTrackingArrival(appointment.id).subscribe({
      next: (tracking) => {
        this.setTrackingSafely(tracking);
        this.pinArrival(destination);
        this.clearNavigationRouteAfterArrival();
        this.renderArrivalOnMap(appointment, destination, null);
        this.refreshAppointmentAfterArrival(appointment.id);
        this.isUpdatingStatus.set(false);
        this.feedback.success('Arrivée confirmée. Vous pouvez commencer la prestation.');
      },
      error: (error) => {
        if (error instanceof HttpErrorResponse && error.status === 409) {
          this.acceptLocalTravelerArrivalAfterTrackingConflict(appointment);
          return;
        }
        this.isUpdatingStatus.set(false);
        this.feedback.error("Impossible de confirmer l'arrivée pour le moment.");
      },
    });
  }

  private renderArrivalOnMap(
    appointment: AppointmentView,
    destination: MapCoordinate | null,
    headingDegrees: number | null,
  ): void {
    if (!destination) {
      this.updateGoogleMaps();
      return;
    }

    this.mapRenderer.render({
      provider: destination,
      destination,
      destinationMarker: this.destinationMapMarker(),
      remainingLabel: 'Arrive',
      statusLabel: `Arrivé à destination de ${this.arrivalDestinationLabel(appointment)}`,
      headingDegrees,
      routes: [],
      showAlternativeRoutes: this.isRouteActorViewer(),
      showManeuverMarkers: this.isRouteActorViewer(),
      arrived: true,
      travelerMarker: this.travelerMapMarker(),
      driverView: this.isRouteActorViewer(),
    });
  }

  private refreshAppointmentAfterArrival(appointmentId: string): void {
    this.appointmentsService.getAppointmentById(appointmentId).subscribe({
      next: (updated) => {
        this.appointment.update((current) =>
          current ? this.mergeAppointment(current, updated) : updated,
        );
        this.synchronizeLiveNavigation(updated);
        this.isUpdatingStatus.set(false);
      },
      error: () => {
        this.refreshTracking(appointmentId);
        this.isUpdatingStatus.set(false);
      },
    });
  }

  private applyRefreshedAppointment(appointment: AppointmentView): void {
    const current = this.appointment();
    if (current && current.id !== appointment.id) return;
    if (
      current?.updatedAt &&
      appointment.updatedAt &&
      Date.parse(appointment.updatedAt) < Date.parse(current.updatedAt)
    )
      return;
    const previousStatus = current?.status;
    const nextAppointment = current ? this.mergeAppointment(current, appointment) : appointment;
    this.appointment.set(nextAppointment);
    // The patient learns of the start here, not from a button of their own.
    if (
      nextAppointment.status === 'EN_COURS' &&
      previousStatus !== 'EN_COURS' &&
      nextAppointment.consultationType === 'TELECONSULTATION'
    ) {
      this.watchTeleconsultationCompletion(nextAppointment);
    }
    if (nextAppointment.status !== 'CONFIRMEE') {
      this.paymentStatusRefreshSubscription?.unsubscribe();
      this.paymentStatusRefreshSubscription = undefined;
    }
    if (
      nextAppointment.consultationType === 'TELECONSULTATION' &&
      nextAppointment.notes?.includes('---JOKKO_TELECONSULTATION_COMPLETED---')
    ) {
      this.teleconsultationCompleted.set(true);
      this.teleconsultationCallEnded.set(true);
    }
    if (
      this.isParcelTransportAppointment(nextAppointment) &&
      nextAppointment.status === 'EN_COURS' &&
      previousStatus !== 'EN_COURS'
    ) {
      this.prepareParcelDropoffNavigationAfterPickup(nextAppointment);
    }
    this.synchronizeLiveNavigation(nextAppointment);
    this.applyPendingRouteSelection();
    if (nextAppointment.status === 'TERMINEE' && previousStatus !== 'TERMINEE') {
      this.loadTerminalTrackingSnapshot(nextAppointment.id);
    }
  }

  private acceptLocalTravelerArrivalAfterTrackingConflict(appointment: AppointmentView): void {
    this.locationSharingBlockedUntilMs = Date.now() + 30_000;
    this.stopProviderLocationSharing();
    const destination = this.destinationCoordinates();
    this.pinArrival(destination);
    this.clearNavigationRouteAfterArrival();
    this.renderArrivalOnMap(appointment, destination, this.reliableTrackingHeading());
    this.refreshTracking(appointment.id);
    this.refreshAppointmentState(appointment.id);
    this.isUpdatingStatus.set(false);
    this.feedback.success('Arrivée confirmée. Vous pouvez continuer la mission.');
  }

  private refreshTracking(appointmentId: string): void {
    this.appointmentsService
      .getAppointmentTracking(appointmentId)
      .pipe(catchError(() => of(null)))
      .subscribe((tracking) => {
        if (tracking) {
          this.setTrackingSafely(tracking);
        }
      });
  }

  private normalizeArrivedTravelerTracking(
    tracking: AppointmentTrackingView,
  ): AppointmentTrackingView {
    if (!this.shouldAcceptTrackingArrivalFromServer(tracking) && !this.isArrivalPinned()) {
      return tracking;
    }

    if (!this.trackingIndicatesArrival(tracking) && !this.isArrivalPinned()) {
      return tracking;
    }

    return {
      ...tracking,
      lastSpeedKmh: 0,
      presence: {
        ...tracking.presence,
        lastSpeedKmh: 0,
      },
      route: {
        distanceRemainingMeters: 0,
        durationRemainingSeconds: 0,
        estimatedArrivalAt: new Date().toISOString(),
        encodedPolyline: '',
        coordinates: [],
        navigationSteps: [],
      },
    };
  }

  private normalizeTrackingAfterTripStart(
    tracking: AppointmentTrackingView,
  ): AppointmentTrackingView {
    const startedAtMs = Date.parse(tracking.startedAt ?? '');
    this.routeSessionStartedAtMs = Number.isFinite(startedAtMs) ? startedAtMs : Date.now();

    const label = this.clientTravelsToProvider()
      ? 'Position GPS du client'
      : tracking.lastLocationLabel;
    return {
      ...tracking,
      trackingStatus: 'EN_ROUTE',
      endedAt: null,
      lastLocationLabel: label,
      presence: {
        ...tracking.presence,
        lastLocationLabel: label,
      },
    };
  }

  private hasConfirmedRouteStart(): boolean {
    return this.isConfirmedRouteTracking(this.tracking());
  }

  private isConfirmedRouteTracking(tracking: AppointmentTrackingView | null | undefined): boolean {
    if (!tracking) return false;

    const hasStartedAt = Boolean(tracking.startedAt);
    if (tracking.trackingStatus === 'EN_ROUTE' && hasStartedAt) {
      return true;
    }

    const hasRouteCoordinates =
      typeof tracking.lastLatitude === 'number' &&
      typeof tracking.lastLongitude === 'number' &&
      Boolean(tracking.lastPositionAt || tracking.updatedAt);

    return tracking.presence.status === 'EN_ROUTE' && hasRouteCoordinates;
  }

  private trackingIndicatesArrival(tracking: AppointmentTrackingView | null | undefined): boolean {
    if (tracking?.trackingStatus !== 'TERMINEE') return false;
    // Pendant la phase depot, le premier TERMINEE encore visible appartient
    // au trajet vers l'expediteur. Il ne devient une arrivee destinataire
    // qu'apres observation de la nouvelle session EN_ROUTE. Apres un
    // rechargement cette observation memoire est perdue : la reservation en
    // cours et le retrait persiste permettent alors d'identifier sans ambiguite
    // l'arrivee du trajet vers le destinataire.
    if (
      this.isParcelDropoffNavigationActive() &&
      !this.parcelDropoffRouteObserved &&
      !this.isPersistedParcelDropoffArrival(tracking)
    ) {
      return false;
    }
    if (this.routeSessionStartedAtMs === 0) return true;

    const startedAtMs = Date.parse(tracking.startedAt ?? '');
    const endedAtMs = Date.parse(tracking.endedAt ?? '');
    return (
      Number.isFinite(startedAtMs) &&
      startedAtMs >= this.routeSessionStartedAtMs &&
      Number.isFinite(endedAtMs) &&
      endedAtMs >= startedAtMs
    );
  }

  private isCurrentParcelDropoffTrackingSession(
    tracking: AppointmentTrackingView | null | undefined,
  ): boolean {
    const pickupValidatedAtMs = Date.parse(this.appointment()?.updatedAt ?? '');
    const startedAtMs = Date.parse(tracking?.startedAt ?? '');
    return (
      tracking?.trackingStatus === 'EN_ROUTE' &&
      Number.isFinite(pickupValidatedAtMs) &&
      Number.isFinite(startedAtMs) &&
      startedAtMs > pickupValidatedAtMs
    );
  }

  private isPersistedParcelDropoffArrival(tracking: AppointmentTrackingView): boolean {
    const appointment = this.appointment();
    if (
      !appointment ||
      appointment.status !== 'EN_COURS' ||
      !this.isParcelTransportAppointment(appointment) ||
      !this.isParcelPickupValidated()
    ) {
      return false;
    }

    // Le statut EN_COURS est publie avant le redemarrage du suivi. Une session
    // terminee avant ce changement de statut est l'arrivee au retrait, pas au depot.
    const pickupValidatedAtMs = Date.parse(appointment.updatedAt ?? '');
    const startedAtMs = Date.parse(tracking.startedAt ?? '');
    const endedAtMs = Date.parse(tracking.endedAt ?? '');
    return (
      Number.isFinite(pickupValidatedAtMs) &&
      Number.isFinite(startedAtMs) &&
      startedAtMs > pickupValidatedAtMs &&
      Number.isFinite(endedAtMs) &&
      endedAtMs >= startedAtMs
    );
  }

  private trackingHasExplicitClientArrival(
    tracking: AppointmentTrackingView | null | undefined,
  ): boolean {
    if (tracking?.trackingStatus !== 'TERMINEE') return false;
    if (this.routeSessionStartedAtMs === 0) return true;

    const startedAtMs = Date.parse(tracking.startedAt ?? '');
    const endedAtMs = Date.parse(tracking.endedAt ?? '');
    return (
      Number.isFinite(startedAtMs) &&
      startedAtMs >= this.routeSessionStartedAtMs &&
      Number.isFinite(endedAtMs) &&
      endedAtMs >= startedAtMs
    );
  }

  private hasExplicitTravelerArrival(): boolean {
    return (
      this.routeActorArrivalConfirmed() ||
      this.isArrivalPinned() ||
      this.trackingHasExplicitClientArrival(this.tracking())
    );
  }

  private currentReservationTrackingPoint(): MapCoordinate | null {
    const tracking = this.tracking();
    if (!this.hasReservationTrackingPoint(tracking)) return null;
    return {
      lat: tracking.lastLatitude as number,
      lng: tracking.lastLongitude as number,
    };
  }

  private hasReservationTrackingPoint(
    tracking: AppointmentTrackingView | null | undefined,
  ): tracking is AppointmentTrackingView & {
    lastLatitude: number;
    lastLongitude: number;
  } {
    return (
      !!tracking &&
      tracking.trackingStatus === 'EN_ROUTE' &&
      typeof tracking.lastLatitude === 'number' &&
      typeof tracking.lastLongitude === 'number' &&
      Boolean(tracking.startedAt || tracking.lastPositionAt || tracking.updatedAt)
    );
  }

  private isArrivalPinned(): boolean {
    return this.arrivalState.isArrived(this.appointment()?.id);
  }

  private shouldAcceptTrackingArrivalFromServer(
    tracking?: AppointmentTrackingView | null,
  ): boolean {
    return (
      !this.clientTravelsToProvider() ||
      this.trackingHasExplicitClientArrival(tracking ?? this.tracking())
    );
  }

  private pinArrival(point: MapCoordinate | null): void {
    const appointment = this.appointment();
    if (!appointment) return;
    this.routeActorArrivalConfirmed.set(true);
    this.arrivalState.markArrived(appointment.id, point);
  }

  private pinnedArrivalPoint(): MapCoordinate | null {
    return this.arrivalState.pointFor(this.appointment()?.id);
  }

  private resolveArrivalPoint(
    destination: MapCoordinate | null,
    tracking?: AppointmentTrackingView | null,
  ): MapCoordinate | null {
    // Une arrivee confirmee est rattachee au lieu de la prestation. Apres un
    // rechargement, une ancienne mesure GPS peut encore correspondre au depart
    // du trajet : la destination persistante doit donc rester prioritaire.
    if (destination) return destination;
    const pinned = this.pinnedArrivalPoint();
    if (pinned) return pinned;
    if (typeof tracking?.lastLatitude === 'number' && typeof tracking.lastLongitude === 'number') {
      return { lat: tracking.lastLatitude, lng: tracking.lastLongitude };
    }
    return null;
  }

  private isTravelerCloseEnoughToDestination(): boolean {
    const serverDistance = this.tracking()?.route?.distanceRemainingMeters;
    if (typeof serverDistance === 'number') {
      return serverDistance <= ARRIVAL_DISTANCE_THRESHOLD_METERS;
    }

    const destination = this.destinationCoordinates();
    if (destination && this.hasTrackingCoordinates()) {
      return (
        this.distanceMetersBetweenCurrentPosition(destination) <= ARRIVAL_DISTANCE_THRESHOLD_METERS
      );
    }

    const routeDistance = this.routeDistanceKm();
    return routeDistance !== null && routeDistance * 1000 <= ARRIVAL_DISTANCE_THRESHOLD_METERS;
  }

  private applyRealtimeLocation(event: TrackingLocationEvent): void {
    const current = this.tracking();
    if (!current) {
      this.refreshTracking(event.reservationId);
      return;
    }
    this.lastSignalReceivedAt.set(Date.now());
    this.setTrackingSafely({
      ...current,
      lastLatitude: event.latitude,
      lastLongitude: event.longitude,
      lastAccuracyMeters: event.accuracyMeters,
      lastHeadingDegrees: event.headingDegrees,
      lastSpeedKmh: event.speedKmh,
      lastPositionAt: event.positionTimestamp,
      updatedAt: event.positionTimestamp,
      presence: {
        ...current.presence,
        lastLatitude: event.latitude,
        lastLongitude: event.longitude,
        lastAccuracyMeters: event.accuracyMeters,
        lastHeadingDegrees: event.headingDegrees,
        lastSpeedKmh: event.speedKmh,
        lastPositionAt: event.positionTimestamp,
      },
    });
  }

  private applyRealtimeRouteMetadata(event: TrackingRouteMetadataEvent): void {
    if (
      this.isParcelDropoffNavigationActive() &&
      !this.isCurrentParcelDropoffTrackingSession(this.tracking())
    )
      return;
    if (!this.trackingStore.setRouteMetadata(event.route, event.positionTimestamp)) return;
    this.restoreDestinationFromRoute(event.route.coordinates);
    this.routeDistanceKm.set(event.route.distanceRemainingMeters / 1000);
    this.routeDurationMinutes.set(
      Math.max(1, Math.round(event.route.durationRemainingSeconds / 60)),
    );
    // Les metriques ne repassent jamais dans setTrackingSafely : elles ne
    // relancent donc ni filtrage GPS, ni matching, ni detection hors-route.
    // Avant la selection d'une alternative, la route calculee par le serveur
    // est deja le trace commun et doit etre visible par le client.
    if (
      (this.isRouteActorViewer() && this.routeOptions.length > 0) ||
      (this.isParcelDropoffNavigationActive() &&
        !this.isCurrentParcelDropoffTrackingSession(this.tracking()))
    )
      return;
    const serverCoordinates = event.route.coordinates.map(
      ({ latitude, longitude }) => [latitude, longitude] as [number, number],
    );
    if (serverCoordinates.length > 1) {
      this.routeCoordinates = serverCoordinates;
      const currentRoute = this.routeService.mapTrackingRoute(event.route, serverCoordinates);
      this.routeOptions = [currentRoute];
      this.selectedRouteId.set(currentRoute.id);
      this.routeStatus.set('ready');
      this.updateGoogleMaps();
    }
  }

  private setTrackingSafely(tracking: NonNullable<ReturnType<typeof this.tracking>>): void {
    this.registerActiveRouteSession(tracking);
    const previousTracking = this.tracking();
    // Reopening the page during a trip goes straight back to the driver view.
    if (
      !this.driverViewOffered &&
      tracking.trackingStatus === 'EN_ROUTE' &&
      this.isRouteActorViewer()
    ) {
      this.driverViewOffered = true;
      this.isMapTopView.set(false);
    }
    const normalizedTracking = this.normalizeArrivedTravelerTracking(tracking);
    if (!this.trackingStore.setTracking(normalizedTracking)) return;
    const acceptedTracking = this.tracking();
    if (!acceptedTracking) return;
    const previousSessionAt = Date.parse(previousTracking?.startedAt ?? '');
    const currentSessionAt = Date.parse(acceptedTracking.startedAt ?? '');
    if (
      previousTracking &&
      acceptedTracking.trackingStatus === 'EN_ROUTE' &&
      Number.isFinite(currentSessionAt) &&
      (!Number.isFinite(previousSessionAt) || currentSessionAt > previousSessionAt)
    ) {
      this.mapRenderer.resetTravelerMarker();
    }
    this.syncAppointmentStatusFromTracking(acceptedTracking);
    const appointment = this.appointment();
    if (
      appointment &&
      this.isParcelTransportAppointment(appointment) &&
      appointment.status === 'PAYEE_SEQUESTRE' &&
      acceptedTracking.trackingStatus === 'EN_ROUTE' &&
      previousTracking?.startedAt !== acceptedTracking.startedAt
    ) {
      // Le nouveau trajet peut précéder le statut EN_COURS : effacer l'ancien tracé.
      this.routeCoordinates = [];
      this.routeOptions = [];
      this.routeStatus.set('idle');
      this.mapRenderer.resetRoute();
      this.refreshAppointmentState(appointment.id);
    }
    if (appointment) {
      this.refreshParcelDropoffRouteForNewTrackingSession(appointment, acceptedTracking);
    }
    if (appointment && !this.shouldRunLiveNavigation(appointment)) {
      this.stopLiveNavigation(appointment.id, false);
      return;
    }
    if (!this.hasActiveNavigationState()) {
      this.suspendNavigationPresentation();
      return;
    }
    if (
      this.shouldAcceptTrackingArrivalFromServer(acceptedTracking) &&
      this.trackingIndicatesArrival(acceptedTracking)
    ) {
      this.pinArrival(this.resolveArrivalPoint(this.destinationCoordinates(), normalizedTracking));
      this.clearNavigationRouteAfterArrival();
      this.updateGoogleMaps();
      return;
    }

    const serverRoute = acceptedTracking.route;
    if (serverRoute) {
      this.restoreDestinationFromRoute(serverRoute.coordinates);
      const serverRoutePositionAt = serverRoute.positionTimestamp
        ? Date.parse(serverRoute.positionTimestamp)
        : Number.NaN;
      const acceptedPositionAt = this.trackingPositionTimestampMs(acceptedTracking);
      if (
        Number.isFinite(serverRoutePositionAt) &&
        acceptedPositionAt !== null &&
        serverRoutePositionAt < acceptedPositionAt
      ) {
        this.updateGoogleMaps();
        return;
      }
      this.routeDistanceKm.set(serverRoute.distanceRemainingMeters / 1000);
      this.routeDurationMinutes.set(
        Math.max(1, Math.round(serverRoute.durationRemainingSeconds / 60)),
      );
      const serverCoordinates = serverRoute.coordinates.map(
        (coordinate) => [coordinate.latitude, coordinate.longitude] as [number, number],
      );
      // La route persistée est commune aux deux écrans. L'acteur conserve
      // toutefois ses alternatives locales tant qu'il n'a pas rechargé.
      const shouldRestoreSelected =
        !!serverRoute.selectedRouteId &&
        (this.routeOptions.length === 0 || this.selectedRouteId() !== serverRoute.selectedRouteId);
      const hasNoLocalRoute = this.routeOptions.length === 0 && this.routeCoordinates.length < 2;
      if (
        serverCoordinates.length > 1 &&
        (!this.isRouteActorViewer() || hasNoLocalRoute || shouldRestoreSelected) &&
        (!this.isParcelDropoffNavigationActive() ||
          this.isCurrentParcelDropoffTrackingSession(acceptedTracking))
      ) {
        this.routeCoordinates = serverCoordinates;
        const currentRoute = this.routeService.mapTrackingRoute(serverRoute, serverCoordinates);
        this.routeOptions = [currentRoute];
        this.selectedRouteId.set(currentRoute.id);
      }
      if (this.routeStatus() !== 'calculating') {
        this.routeStatus.set(this.routeCoordinates.length > 1 ? 'ready' : 'unavailable');
      }
    }
    this.applyPendingRouteSelection();
    this.updateGoogleMaps();
    this.announceNavigationInstruction();
    if (
      appointment &&
      this.isRouteActorViewer() &&
      (this.isProviderOnTheWay() || this.isParcelDropoffNavigationActive()) &&
      Date.now() >= this.locationSharingBlockedUntilMs
    ) {
      this.startProviderLocationSharing(appointment.id);
    }
  }

  private restoreDestinationFromRoute(
    coordinates: Array<{ latitude: number; longitude: number }>,
  ): void {
    const appointment = this.appointment();
    if (!appointment) return;
    if (
      this.isParcelTransportAppointment(appointment) &&
      this.isParcelPickupValidated() &&
      !this.isCurrentParcelDropoffTrackingSession(this.tracking())
    )
      return;
    if (this.destinationCoordinates() || this.currentRouteDestinationCoordinates()) return;
    const last = coordinates.at(-1);
    if (!last || !this.geo.isCoordinateInSenegal(last.latitude, last.longitude)) return;
    this.destinationCoordinates.set({ lat: last.latitude, lng: last.longitude });
    this.destinationStatus.set('ready');
  }

  /**
   * Le scan de retrait ouvre une nouvelle session EN_ROUTE. Le premier
   * échantillon GPS peut arriver avant le rafraîchissement de la réservation :
   * identifier la session plutôt que l'échantillon garantit que le livreur
   * abandonne immédiatement la route vers l'expéditeur pour celle du
   * destinataire, quel que soit le type de colis.
   */
  private refreshParcelDropoffRouteForNewTrackingSession(
    appointment: AppointmentView,
    tracking: AppointmentTrackingView,
  ): void {
    if (
      !this.isParcelTransportAppointment(appointment) ||
      !this.isParcelPickupValidated() ||
      tracking.trackingStatus !== 'EN_ROUTE'
    ) {
      return;
    }

    const startedAt = tracking.startedAt ?? tracking.updatedAt;
    if (!startedAt) return;

    const sessionKey = `${appointment.id}:${startedAt}`;
    if (this.parcelDropoffRouteSessionKey === sessionKey) return;
    this.parcelDropoffRouteSessionKey = sessionKey;
    this.parcelDropoffTrackingPrepared = false;
    this.prepareParcelDropoffNavigationAfterPickup(appointment);
  }

  private syncAppointmentStatusFromTracking(tracking: AppointmentTrackingView): void {
    this.appointment.update((appointment) => {
      if (!appointment) return appointment;

      if (
        tracking.presence.status === 'EN_PRESTATION' &&
        appointment.status !== 'EN_COURS' &&
        appointment.status !== 'TERMINEE'
      ) {
        return this.mergeAppointment(appointment, { ...appointment, status: 'EN_COURS' });
      }

      return appointment;
    });

    if (tracking.trackingStatus === 'TERMINEE' && this.appointment()?.status === 'TERMINEE') {
      this.exitMapFullscreen();
      this.stopProviderLocationSharing();
      this.suspendNavigationPresentation();
    }
  }

  private startProviderLocationSharing(appointmentId: string): void {
    if (
      this.providerLocationSubscription ||
      !this.isRouteActorViewer() ||
      Date.now() < this.locationSharingBlockedUntilMs
    ) {
      return;
    }

    this.clearLocationRecovery();
    this.screenWakeLock.keepAwake();
    const tracking = this.tracking();
    const initialGps =
      tracking?.trackingStatus === 'EN_ROUTE' &&
      typeof tracking.lastLatitude === 'number' &&
      typeof tracking.lastLongitude === 'number'
        ? {
            latitude: tracking.lastLatitude,
            longitude: tracking.lastLongitude,
            accuracyMeters: tracking.lastAccuracyMeters ?? 20,
            headingDegrees: tracking.lastHeadingDegrees ?? null,
            speedKmh: tracking.lastSpeedKmh ?? null,
            recordedAt: Math.min(
              Date.now() - 1_000,
              Date.parse(tracking.lastPositionAt ?? '') || Date.now() - 1_000,
            ),
          }
        : null;
    this.providerLocationSubscription = this.providerLocation
      .watch(LIVE_LOCATION_UPDATE_INTERVAL_MS, initialGps, (heading) =>
        this.mapRenderer.setCompassHeading(heading),
      )
      .subscribe({
        next: (position) => {
          this.locationSharingState.set('active');
          if (!this.isProviderOnTheWay() && !this.isParcelDropoffNavigationActive()) {
            this.stopProviderLocationSharing();
            return;
          }

          if (
            this.hasTravelerArrivedAtDestination() ||
            (!this.clientTravelsToProvider() && this.trackingIndicatesArrival(this.tracking()))
          ) {
            this.stopProviderLocationSharing();
            return;
          }

          if (!this.geo.isCoordinateInSenegal(position.latitude, position.longitude)) {
            return;
          }

          const location = {
            latitude: position.latitude,
            longitude: position.longitude,
            recordedAt: new Date(position.recordedAt).toISOString(),
            accuracyMeters: position.accuracyMeters,
            headingDegrees: position.headingDegrees,
            speedKmh: position.speedKmh,
            locationLabel: this.trackedTravelerPositionLabel(),
          };
          this.renderLocalTrackingLocation(appointmentId, location);
          this.queueLocationUpdate(appointmentId, location);
        },
        error: (error: GeolocationPositionError | Error) => {
          this.stopProviderLocationSharing();
          if ('code' in error && error.code === error.PERMISSION_DENIED) {
            this.locationSharingState.set('unavailable');
            return;
          }
          this.locationSharingState.set('recovering');
          this.scheduleLocationRecovery(appointmentId);
        },
      });
  }

  private stopProviderLocationSharing(): void {
    this.screenWakeLock.release();
    this.providerLocationSubscription?.unsubscribe();
    this.providerLocationSubscription = undefined;
    this.locationUpdateInFlight = false;
    this.pendingLocationUpdate.clear();
  }

  private registerActiveRouteSession(tracking: AppointmentTrackingView): void {
    if (tracking.trackingStatus !== 'EN_ROUTE') return;

    if (this.isParcelDropoffNavigationActive()) {
      this.parcelDropoffRouteObserved = true;
    }

    const startedAtMs = Date.parse(tracking.startedAt ?? '');
    if (!Number.isFinite(startedAtMs) || startedAtMs <= this.routeSessionStartedAtMs) return;

    this.routeSessionStartedAtMs = startedAtMs;
    this.routeActorArrivalConfirmed.set(false);
    this.arrivalState.clear(tracking.reservationId);
  }

  private queueLocationUpdate(appointmentId: string, location: TrackingLocationUpdate): void {
    if (this.locationUpdateInFlight) {
      // Une seule mesure est en vol et seule la plus recente est conservee.
      // A, puis B/C/D pendant l'envoi de A => D part des l'ACK de A.
      this.pendingLocationUpdate.replace({ appointmentId, location });
      return;
    }
    this.sendLocationUpdate(appointmentId, location);
  }

  private renderLocalTrackingLocation(
    appointmentId: string,
    location: TrackingLocationUpdate,
  ): void {
    const current = this.tracking();
    if (!current || current.reservationId !== appointmentId) return;
    const recordedAt = location.recordedAt ?? new Date().toISOString();

    // Le telephone acteur pilote son rendu depuis le capteur local. L'ACK
    // reseau ne sert qu'a synchroniser le serveur et les autres observateurs.
    this.setTrackingSafely({
      ...current,
      trackingStatus: 'EN_ROUTE',
      endedAt: null,
      lastLatitude: location.latitude,
      lastLongitude: location.longitude,
      lastAccuracyMeters: location.accuracyMeters ?? null,
      lastHeadingDegrees: location.headingDegrees ?? null,
      lastSpeedKmh: location.speedKmh ?? null,
      lastLocationLabel: location.locationLabel ?? current.lastLocationLabel,
      lastPositionAt: recordedAt,
      updatedAt: recordedAt,
      presence: {
        ...current.presence,
        status: 'EN_ROUTE',
        isOnline: true,
        lastLatitude: location.latitude,
        lastLongitude: location.longitude,
        lastAccuracyMeters: location.accuracyMeters ?? null,
        lastHeadingDegrees: location.headingDegrees ?? null,
        lastSpeedKmh: location.speedKmh ?? null,
        lastLocationLabel: location.locationLabel ?? current.presence.lastLocationLabel,
        lastPositionAt: recordedAt,
        lastSeenAt: recordedAt,
        updatedAt: recordedAt,
      },
    });
  }

  private sendLocationUpdate(appointmentId: string, location: TrackingLocationUpdate): void {
    this.locationUpdateInFlight = true;
    from(this.trackingRealtime.publishLocation(appointmentId, location))
      .pipe(
        switchMap((result) =>
          result.status === 'unavailable'
            ? this.appointmentsService.updateProviderTrackingLocation(appointmentId, location)
            : of(result.tracking),
        ),
        catchError((error) => {
          if (error instanceof HttpErrorResponse && error.status === 409) {
            this.locationSharingBlockedUntilMs = Date.now() + 30_000;
            this.stopProviderLocationSharing();
            window.setTimeout(() => this.refreshTracking(appointmentId), 1200);
          }
          return of(null);
        }),
        finalize(() => {
          this.locationUpdateInFlight = false;
          const pending = this.pendingLocationUpdate.take();
          if (pending && this.providerLocationSubscription) {
            this.sendLocationUpdate(pending.appointmentId, pending.location);
          }
        }),
      )
      .subscribe((tracking) => {
        if (tracking) this.setTrackingSafely(tracking);
      });
  }

  private scheduleLocationRecovery(appointmentId: string): void {
    this.clearLocationRecovery();
    this.locationRecoveryTimeoutId = window.setTimeout(() => {
      this.locationRecoveryTimeoutId = undefined;
      if (
        this.isRouteActorViewer() &&
        (this.isProviderOnTheWay() || this.isParcelDropoffNavigationActive()) &&
        !this.hasTravelerArrivedAtDestination()
      ) {
        this.startProviderLocationSharing(appointmentId);
      }
    }, GPS_RECOVERY_DELAY_MS);
  }

  private clearLocationRecovery(): void {
    if (this.locationRecoveryTimeoutId !== undefined) {
      window.clearTimeout(this.locationRecoveryTimeoutId);
      this.locationRecoveryTimeoutId = undefined;
    }
  }

  private isServiceDay(appointment: AppointmentView): boolean {
    const scheduledAt = new Date(appointment.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) return false;

    const today = new Date();
    return (
      scheduledAt.getFullYear() === today.getFullYear() &&
      scheduledAt.getMonth() === today.getMonth() &&
      scheduledAt.getDate() === today.getDate()
    );
  }

  private isProfessionalRole(role: string | null | undefined): boolean {
    return role === 'PRESTATAIRE' || role === 'MEDECIN';
  }

  private prefersProviderViewer(appointment: AppointmentView, currentUserId: string): boolean {
    if (appointment.professionalUserId !== currentUserId) return false;

    const query = this.route.snapshot.queryParamMap;
    const mode = query.get('mode') || query.get('scope') || query.get('viewer');
    if (mode === 'prestataire' || mode === 'provider' || mode === 'PRESTATAIRE') return true;

    const returnUrl = query.get('returnUrl') ?? '';
    return returnUrl.startsWith('/medecine/espace') || returnUrl.startsWith('/prestataire/espace');
  }

  private normalizeTextForMatch(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('fr-FR');
  }

  private isClosedAppointmentStatus(status: AppointmentStatus): boolean {
    return CLOSED_APPOINTMENT_STATUSES.has(status);
  }

  private isTerminalAppointmentStatus(status: AppointmentStatus): boolean {
    return TERMINAL_APPOINTMENT_STATUSES.has(status);
  }

  private clearMedicalDraft(kind: MedicalRecordKind): void {
    if (kind === 'act') {
      this.currentMedicalAct.set('');
      return;
    }
    if (kind === 'vaccine') {
      this.currentMedicalVaccine.set('');
      return;
    }
    this.currentMedicalTreatment.set('');
  }

  private downloadHtmlDocument(
    fileName: string,
    title: string,
    body: string,
    successMessage: string,
  ): void {
    void this.documentRenderer.downloadHtmlDocument(fileName, title, body).then((downloaded) => {
      if (downloaded) this.feedback.success(successMessage);
    });
  }

  private buildMedicalPrescriptionHtml(
    appointment: AppointmentView,
    prescription: MedicalPrescriptionPayload,
  ): string {
    return this.documentBuilder.buildMedicalPrescriptionHtml(appointment, prescription);
  }

  protected formatCurrency(value: number): string {
    return this.formatter.formatCurrency(value);
  }

  private isAppointmentInFuture(appointment: AppointmentView): boolean {
    const scheduledAt = new Date(appointment.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) return false;

    return scheduledAt.getTime() > Date.now();
  }

  private canShowLiveTracking(appointment: AppointmentView): boolean {
    return (
      !this.isTerminalAppointmentStatus(appointment.status) ||
      LIVE_TRACKING_STATUSES.has(appointment.status)
    );
  }

  private async initializeGoogleMaps(): Promise<void> {
    if (typeof window === 'undefined') return;

    try {
      if (this.trackingMapElement?.isConnected) {
        await this.mapRenderer.initializeRouteMap(
          this.trackingMapElement,
          this.isSatelliteMapEnabled(),
          (routeId) => this.selectRouteAlternative(routeId),
          this.hasTrackingCoordinates()
            ? { lat: this.trackingLatitude() as number, lng: this.trackingLongitude() as number }
            : (this.destinationCoordinates() ?? undefined),
        );
        this.mapRenderer.setTopView(this.effectiveMapTopView());
      }
      this.updateGoogleMaps();
    } catch {
      this.routeStatus.set('unavailable');
    }
  }

  private updateGoogleMaps(): void {
    if (!this.hasActiveNavigationState()) {
      return;
    }

    const destination = this.destinationCoordinates();
    const tracking = this.tracking();
    const arrived = this.hasTravelerArrivedAtDestination();
    const arrivalPoint = arrived ? this.resolveArrivalPoint(destination, this.tracking()) : null;
    const latitude = this.trackingLatitude();
    const longitude = this.trackingLongitude();
    if (!arrivalPoint && !this.hasTrackingCoordinates() && !destination) {
      return;
    }

    const trackedProvider: [number, number] | null = arrivalPoint
      ? [arrivalPoint.lat, arrivalPoint.lng]
      : this.hasTrackingCoordinates() && latitude !== null && longitude !== null
        ? [latitude, longitude]
        : null;
    const displayedProvider = trackedProvider;
    this.mapRenderer.setTopView(this.effectiveMapTopView());
    if (destination && !arrived) {
      this.invalidateRouteForChangedDestination(destination);
    }
    if (destination && arrived) {
      this.clearNavigationRouteAfterArrival();
    }
    if (destination && !arrived && trackedProvider) {
      this.recalculateRouteIfOffCourse(trackedProvider, destination);
    }
    const travelerNeedsGoogleRouteOptions =
      this.isRouteActorViewer() && this.routeOptions.length === 0;
    if (
      destination &&
      trackedProvider &&
      this.isRouteActorViewer() &&
      (!this.isProviderWorking() || this.isParcelDropoffNavigationActive()) &&
      !this.hasTravelerArrivalConfirmation() &&
      !this.hasTravelerArrivedAtDestination() &&
      (this.routeCoordinates.length < 2 || travelerNeedsGoogleRouteOptions) &&
      this.routeStatus() !== 'calculating' &&
      Date.now() >= this.routeRequestBlockedUntilMs
    ) {
      this.loadRouteCoordinates(trackedProvider, [destination.lat, destination.lng]);
    }
    this.mapRenderer.render({
      provider: displayedProvider ? { lat: displayedProvider[0], lng: displayedProvider[1] } : null,
      positionTimestampMs: this.trackingPositionTimestampMs(tracking),
      destination,
      destinationMarker: this.destinationMapMarker(),
      remainingLabel: this.routeRemainingBadgeLabel(),
      statusLabel: this.vehicleStatusLabel(),
      headingDegrees: this.reliableTrackingHeading(),
      accuracyMeters: tracking?.lastAccuracyMeters ?? tracking?.presence.lastAccuracyMeters ?? null,
      speedKmh: tracking?.lastSpeedKmh ?? tracking?.presence.lastSpeedKmh ?? null,
      routes: this.serializedMapRoutes(),
      showAlternativeRoutes: this.isRouteActorViewer(),
      showManeuverMarkers: this.isRouteActorViewer(),
      routeCalculating: this.routeStatus() === 'calculating',
      routeMatchMode: this.routeMatchMode,
      arrived: this.hasTravelerArrivedAtDestination(),
      travelerMarker: this.travelerMapMarker(),
      driverView: this.isRouteActorViewer(),
    });
  }

  private trackingPositionTimestampMs(tracking: AppointmentTrackingView | null): number | null {
    const value = tracking?.lastPositionAt ?? tracking?.presence.lastPositionAt;
    if (!value) return null;
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  private travelerMapMarker(): {
    kind: 'avatar' | 'vehicle' | 'navigation';
    imageUrl: string | null;
    initials: string;
    name: string;
    roleLabel: string;
    badgeAccent?: 'blue' | 'red';
  } {
    const appointment = this.appointment();
    if (!appointment) {
      return {
        kind: 'avatar',
        imageUrl: null,
        initials: 'JK',
        name: 'Jokko',
        roleLabel: 'En route',
      };
    }

    if (this.isParcelDeliveryFlow() && appointment.vehicleType) {
      const vehicle = PARCEL_VEHICLE_MARKERS[appointment.vehicleType];
      return {
        kind: 'vehicle',
        imageUrl: vehicle.imageUrl,
        initials: vehicle.label.slice(0, 2).toUpperCase(),
        name: vehicle.label,
        roleLabel: vehicle.label,
      };
    }

    if (this.isParcelTransportAppointment(appointment) && this.isClientViewer()) {
      return {
        kind: 'avatar',
        imageUrl: appointment.avatarUrl || null,
        initials: userInitials(appointment.doctorName, 'LV'),
        name: appointment.doctorName || 'Livreur Jokko',
        roleLabel: 'Livreur',
        badgeAccent: 'blue',
      };
    }

    if (this.isRouteActorViewer()) {
      const travelerIsClient = this.clientTravelsToProvider();
      return {
        kind: 'navigation',
        imageUrl: travelerIsClient
          ? appointment.clientAvatarUrl || null
          : appointment.avatarUrl || null,
        initials: travelerIsClient
          ? userInitials(appointment.clientName)
          : userInitials(appointment.doctorName),
        name: travelerIsClient ? appointment.clientName : appointment.doctorName,
        roleLabel: this.routeRemainingBadgeLabel(),
      };
    }

    if (this.clientTravelsToProvider()) {
      return {
        kind: 'avatar',
        imageUrl: appointment.clientAvatarUrl || null,
        initials: userInitials(appointment.clientName),
        name: appointment.clientName,
        roleLabel: this.clientFirstNameLabel(),
        badgeAccent: 'blue',
      };
    }

    return {
      kind: 'avatar',
      imageUrl: appointment.avatarUrl || null,
      initials: userInitials(appointment.doctorName),
      name: appointment.doctorName,
      roleLabel: this.providerRoleLabel(),
      badgeAccent: 'red',
    };
  }

  private singleSpecialtyLabel(label: string): string {
    return (
      label
        .split(/(?:\s+-\s+)|[,;\n|/]+/)
        .map((item) => item.trim())
        .find(Boolean) || label.trim()
    );
  }

  private providerExpertiseLabel(appointment: AppointmentView | null): string {
    if (!appointment) return 'professionnel';

    const candidates = [
      appointment.professionalSubCategoryName?.trim(),
      this.isServiceNameLabel(appointment.specialty, appointment)
        ? null
        : appointment.specialty?.trim(),
    ].filter((value): value is string => Boolean(value));

    const expertise = candidates.find((value) => {
      const normalized = value.toLocaleLowerCase('fr-FR');
      return normalized !== 'service non renseigne';
    });

    return this.singleSpecialtyLabel(expertise || 'professionnel');
  }

  private isServiceNameLabel(
    value: string | null | undefined,
    appointment: AppointmentView,
  ): boolean {
    const normalized = value?.trim().toLocaleLowerCase('fr-FR');
    if (!normalized) return false;

    return [appointment.serviceName, appointment.serviceCategoryName]
      .map((candidate) => candidate?.trim().toLocaleLowerCase('fr-FR'))
      .includes(normalized);
  }

  private destinationMapMarker(): {
    title: string;
    subtitle: string;
    etaLabel: string;
    accent: 'blue' | 'red';
    person?: {
      imageUrl: string | null;
      initials: string;
      name: string;
      label: string;
      badgeAccent: 'blue' | 'red';
      icon?: 'pharmacy' | 'hardware';
    } | null;
  } {
    const appointment = this.appointment();
    return {
      title: appointment ? this.destinationMapMarkerTitle(appointment) : "Lieu d'arrivée",
      subtitle: this.destinationMapMarkerSubtitle(),
      etaLabel: this.destinationMapMarkerEtaLabel(),
      accent: appointment ? this.destinationMapMarkerAccent(appointment) : 'blue',
      person: appointment ? this.destinationMapMarkerPerson(appointment) : null,
    };
  }

  private destinationMapMarkerPerson(appointment: AppointmentView): {
    imageUrl: string | null;
    initials: string;
    name: string;
    label: string;
    badgeAccent: 'blue' | 'red';
    icon?: 'pharmacy' | 'hardware';
  } | null {
    if (this.isParcelTransportAppointment(appointment)) {
      if (this.isParcelPickupValidated()) {
        const recipientName = this.parseParcelContact(appointment.notes, 'Destinataire').name;
        const isClientRecipient =
          !recipientName ||
          recipientName.toLocaleLowerCase('fr') === 'client' ||
          recipientName.toLocaleLowerCase('fr') === appointment.clientName.toLocaleLowerCase('fr');
        const name = isClientRecipient ? appointment.clientName : recipientName;
        return {
          imageUrl: isClientRecipient ? appointment.clientAvatarUrl || null : null,
          initials: userInitials(name),
          name,
          label: isClientRecipient && this.isClientViewer() ? 'Moi' : name,
          badgeAccent: 'blue',
        };
      }

      const pharmacyPickup = this.isMedicineDelivery();
      const hardwarePickup = this.isMaterialDelivery();
      const senderName = this.parseParcelContact(appointment.notes, 'Expediteur').name;
      const name =
        senderName ||
        (pharmacyPickup ? 'Pharmacie' : hardwarePickup ? 'Quincaillerie' : 'Expéditeur');
      return {
        imageUrl: null,
        initials: pharmacyPickup ? 'PH' : hardwarePickup ? 'QC' : userInitials(name),
        name,
        label: name,
        badgeAccent: 'blue',
        icon: pharmacyPickup ? 'pharmacy' : hardwarePickup ? 'hardware' : undefined,
      };
    }

    if (this.clientTravelsToProvider()) {
      return {
        imageUrl: appointment.avatarUrl || null,
        initials: userInitials(appointment.doctorName),
        name: appointment.doctorName,
        label: this.providerRoleLabel(),
        badgeAccent: 'red',
      };
    }

    if (this.providerTravelsToClient()) {
      return {
        imageUrl: appointment.clientAvatarUrl || null,
        initials: userInitials(appointment.clientName),
        name: appointment.clientName,
        label: this.isClientViewer() ? 'Moi' : this.clientFirstNameLabel(),
        badgeAccent: 'blue',
      };
    }

    return null;
  }

  private destinationMapMarkerTitle(appointment: AppointmentView): string {
    if (this.isParcelTransportAppointment(appointment)) {
      return this.isParcelPickupValidated() || this.isParcelDropoffNavigationActive()
        ? 'Destination de dépôt de colis'
        : 'Destination de retrait de colis';
    }

    return appointment.travelMode === 'CLIENT_SE_DEPLACE'
      ? this.isMedicalAppointment()
        ? 'Cabinet du médecin'
        : "Adresse d'intervention"
      : "Lieu d'intervention";
  }

  private destinationMapMarkerSubtitle(): string {
    const distance = this.routeDistanceKm();
    return distance !== null && distance > 0 ? this.formatter.formatDistance(distance) : '';
  }

  private destinationMapMarkerEtaLabel(): string {
    return this.hasTravelerArrivedAtDestination() ? '0 min' : this.routeEtaLabel();
  }

  private destinationMapMarkerAccent(appointment: AppointmentView): 'blue' | 'red' {
    if (this.isParcelTransportAppointment(appointment)) return 'blue';
    return appointment.travelMode === 'PRESTATAIRE_SE_DEPLACE' ? 'red' : 'blue';
  }

  private isNonParcelWorkArrivedOnMap(): boolean {
    return (
      this.isProviderWorking() &&
      !this.isParcelDropoffNavigationActive() &&
      !this.isParcelDeliveryFlow()
    );
  }

  private serializedMapRoutes(): Array<{
    id: string;
    selected: boolean;
    coordinates: MapCoordinate[];
    navigationSteps: Array<{
      id: string;
      instruction: string;
      maneuver: string | null;
      distanceMeters: number | null;
      start: MapCoordinate | null;
      end: MapCoordinate | null;
    }>;
  }> {
    const routes = this.isRouteActorViewer()
      ? this.routeOptions
      : this.routeOptions.filter((route) => route.id === this.selectedRouteId());
    return this.routeService.serializeMapRoutes(routes, this.selectedRouteId());
  }

  private recalculateRouteIfOffCourse(
    trackedProvider: [number, number],
    destination: MapCoordinate,
  ): boolean {
    // Seul l'acteur peut modifier le trace; le spectateur suit la route partagee.
    if (!this.isRouteActorViewer()) return false;
    const positionTimestampMs = this.trackingPositionTimestampMs(this.tracking());
    if (
      positionTimestampMs !== null &&
      positionTimestampMs === this.lastOffRouteEvaluatedPositionTimestampMs
    ) {
      return false;
    }
    if (positionTimestampMs !== null) {
      this.lastOffRouteEvaluatedPositionTimestampMs = positionTimestampMs;
    }
    if (this.routeMatchMode === 'JOINING_ROUTE') {
      return this.confirmJoiningRoute(trackedProvider, positionTimestampMs, destination);
    }
    if (
      this.routeCoordinates.length < 2 ||
      Date.now() < this.routeRequestBlockedUntilMs ||
      Date.now() < this.routeDeviationRecalculationBlockedUntilMs
    ) {
      return false;
    }

    if (
      this.routeStatus() === 'calculating' &&
      Date.now() - this.routeCalculationStartedAtMs < ROUTE_RECALCULATION_STALE_AFTER_MS
    ) {
      return false;
    }

    const currentPosition = { lat: trackedProvider[0], lng: trackedProvider[1] };
    if (
      this.geo.distanceMetersBetweenPoints(currentPosition, destination) <=
      ARRIVAL_DISTANCE_THRESHOLD_METERS
    ) {
      return false;
    }

    const deviationMeters = this.distanceFromCurrentRouteMeters(currentPosition);
    const tracking = this.tracking();
    const accuracyMeters =
      tracking?.lastAccuracyMeters ?? tracking?.presence.lastAccuracyMeters ?? 35;
    const dynamicDeviationThreshold = Math.max(12, Math.min(45, accuracyMeters * 0.9));
    // A U-turn keeps the traveller on the line: only the lost progress shows it.
    const turnedBack =
      deviationMeters <= dynamicDeviationThreshold &&
      this.isGoingBackAlongRoute(currentPosition, accuracyMeters);
    if (deviationMeters <= dynamicDeviationThreshold && !turnedBack) {
      this.routeDeviationConfirmations = 0;
      if (this.routeMatchMode === 'SUSPECTED_OFF_ROUTE') this.routeMatchMode = 'MATCHED';
      return false;
    }

    const severeDeviation = deviationMeters >= Math.max(35, dynamicDeviationThreshold * 2);
    const reliableDeviation = accuracyMeters <= 20;
    const confirmationsRequired =
      turnedBack || severeDeviation || reliableDeviation ? 1 : accuracyMeters > 35 ? 3 : 2;
    this.routeDeviationConfirmations += 1;
    this.routeMatchMode = 'SUSPECTED_OFF_ROUTE';
    if (this.routeDeviationConfirmations < confirmationsRequired) return false;
    this.routeDeviationConfirmations = 0;

    this.routeDeviationRecalculationBlockedUntilMs =
      Date.now() + ROUTE_DEVIATION_RECALCULATION_COOLDOWN_MS;
    this.clearRouteJoiningTimer();
    this.routeMatchMode = 'REROUTING';
    // Conserver l'ancienne polyline et ses metriques comme contexte visuel,
    // mais le renderer suit desormais le GPS reel jusqu'a la nouvelle route.
    this.loadRouteCoordinates(trackedProvider, [destination.lat, destination.lng], true, true);
    return true;
  }

  private isGoingBackAlongRoute(position: MapCoordinate, accuracyMeters: number): boolean {
    const projection = this.projectPointOnCurrentRoute(position);
    if (!projection) return false;
    if (this.routeProgressReference !== this.routeCoordinates) {
      this.routeProgressReference = this.routeCoordinates;
      this.routeMaxProgressMeters = projection.progressMeters;
      return false;
    }
    this.routeMaxProgressMeters = Math.max(this.routeMaxProgressMeters, projection.progressMeters);
    return (
      this.routeMaxProgressMeters - projection.progressMeters >=
      Math.max(ROUTE_WRONG_WAY_METERS, accuracyMeters * 1.5)
    );
  }

  private confirmJoiningRoute(
    trackedProvider: [number, number],
    positionTimestampMs: number | null,
    destination: MapCoordinate,
  ): boolean {
    if (
      positionTimestampMs === null ||
      positionTimestampMs === this.routeJoinLastPositionTimestampMs
    )
      return false;

    this.routeJoinLastPositionTimestampMs = positionTimestampMs;
    const projection = this.projectPointOnCurrentRoute({
      lat: trackedProvider[0],
      lng: trackedProvider[1],
    });
    const tracking = this.tracking();
    const accuracyMeters = Math.max(
      5,
      tracking?.lastAccuracyMeters ?? tracking?.presence.lastAccuracyMeters ?? 35,
    );
    const corridorMeters = Math.min(45, Math.max(12, accuracyMeters * 1.25));
    const rawHeading =
      tracking?.lastHeadingDegrees ?? tracking?.presence.lastHeadingDegrees ?? null;
    const rawSpeedKmh = tracking?.lastSpeedKmh ?? tracking?.presence.lastSpeedKmh ?? null;
    const headingIsReliable =
      typeof rawHeading === 'number' &&
      Number.isFinite(rawHeading) &&
      rawHeading >= 0 &&
      rawHeading <= 360 &&
      typeof rawSpeedKmh === 'number' &&
      Number.isFinite(rawSpeedKmh) &&
      rawSpeedKmh >= ROUTE_JOIN_MIN_HEADING_SPEED_KMH;
    const headingCompatible =
      !headingIsReliable ||
      (projection !== null &&
        this.shortestHeadingDifferenceDegrees(rawHeading, projection.segmentBearingDegrees) <=
          ROUTE_JOIN_MAX_HEADING_DIFFERENCE_DEGREES);
    const progressCompatible =
      projection !== null &&
      (this.routeJoinLastProgressMeters === null ||
        projection.progressMeters + 15 >= this.routeJoinLastProgressMeters);

    if (
      projection &&
      projection.distanceMeters <= corridorMeters &&
      progressCompatible &&
      headingCompatible
    ) {
      this.routeJoinConfirmations += 1;
      this.routeJoinLastProgressMeters = projection.progressMeters;
      if (this.routeJoinConfirmations >= ROUTE_JOIN_CONFIRMATIONS_REQUIRED) {
        this.routeMatchMode = 'MATCHED';
        this.navigationRetryAttempts = 0;
        this.resetRouteJoiningConfirmation();
        this.clearRouteJoiningTimer();
        return false;
      }
    } else {
      this.routeJoinConfirmations = 0;
      this.routeJoinLastProgressMeters = null;
      // Clearly somewhere else already: waiting for the timer would be too slow.
      if (
        projection &&
        projection.distanceMeters > Math.max(60, corridorMeters * 2) &&
        Date.now() >= this.routeDeviationRecalculationBlockedUntilMs
      ) {
        this.clearRouteJoiningTimer();
        this.resetRouteJoiningConfirmation();
        this.routeMatchMode = 'REROUTING';
        this.routeDeviationRecalculationBlockedUntilMs =
          Date.now() + ROUTE_DEVIATION_RECALCULATION_COOLDOWN_MS;
        this.loadRouteCoordinates(trackedProvider, [destination.lat, destination.lng], true, true);
        return true;
      }
    }

    return false;
  }

  private projectPointOnCurrentRoute(point: MapCoordinate): {
    distanceMeters: number;
    progressMeters: number;
    segmentIndex: number;
    segmentBearingDegrees: number;
  } | null {
    if (this.routeCoordinates.length < 2) return null;
    let best: {
      distanceMeters: number;
      progressMeters: number;
      segmentIndex: number;
      segmentBearingDegrees: number;
    } | null = null;
    let progressBeforeSegment = 0;
    for (let index = 1; index < this.routeCoordinates.length; index += 1) {
      const previous = this.routeCoordinates[index - 1];
      const current = this.routeCoordinates[index];
      const start = { lat: previous[0], lng: previous[1] };
      const end = { lat: current[0], lng: current[1] };
      const segmentMeters = this.geo.distanceMetersBetweenPoints(start, end);
      if (segmentMeters <= 0) continue;
      const metersPerLatitudeDegree = 110_540;
      const metersPerLongitudeDegree = 111_320 * Math.cos((point.lat * Math.PI) / 180);
      const startX = (start.lng - point.lng) * metersPerLongitudeDegree;
      const startY = (start.lat - point.lat) * metersPerLatitudeDegree;
      const endX = (end.lng - point.lng) * metersPerLongitudeDegree;
      const endY = (end.lat - point.lat) * metersPerLatitudeDegree;
      const segmentX = endX - startX;
      const segmentY = endY - startY;
      const denominator = segmentX * segmentX + segmentY * segmentY;
      const ratio =
        denominator <= 0
          ? 0
          : Math.max(0, Math.min(1, -(startX * segmentX + startY * segmentY) / denominator));
      const closestX = startX + segmentX * ratio;
      const closestY = startY + segmentY * ratio;
      const candidate = {
        distanceMeters: Math.hypot(closestX, closestY),
        progressMeters: progressBeforeSegment + segmentMeters * ratio,
        segmentIndex: index - 1,
        segmentBearingDegrees: this.bearingDegrees(start, end),
      };
      if (!best || candidate.distanceMeters < best.distanceMeters) best = candidate;
      progressBeforeSegment += segmentMeters;
    }
    return best;
  }

  private resetRouteJoiningConfirmation(): void {
    this.routeJoinConfirmations = 0;
    this.routeJoinLastPositionTimestampMs = null;
    this.routeJoinLastProgressMeters = null;
    this.routeJoinStartedAtMs = 0;
  }

  private shortestHeadingDifferenceDegrees(heading: number, bearing: number): number {
    return Math.abs(((heading - bearing + 540) % 360) - 180);
  }

  private bearingDegrees(start: MapCoordinate, end: MapCoordinate): number {
    const startLatitude = (start.lat * Math.PI) / 180;
    const endLatitude = (end.lat * Math.PI) / 180;
    const longitudeDelta = ((end.lng - start.lng) * Math.PI) / 180;
    const y = Math.sin(longitudeDelta) * Math.cos(endLatitude);
    const x =
      Math.cos(startLatitude) * Math.sin(endLatitude) -
      Math.sin(startLatitude) * Math.cos(endLatitude) * Math.cos(longitudeDelta);
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  }

  private startRouteJoiningTimer(): void {
    this.clearRouteJoiningTimer();
    this.routeJoinStartedAtMs = Date.now();
    const generation = ++this.routeJoinGeneration;
    this.routeJoinTimeoutId = window.setTimeout(() => {
      this.routeJoinTimeoutId = undefined;
      if (
        this.componentDestroyed ||
        this.routeMatchMode !== 'JOINING_ROUTE' ||
        generation !== this.routeJoinGeneration
      )
        return;
      this.routeMatchMode = 'REROUTING';
      this.resetRouteJoiningConfirmation();
      this.routeCoordinatesKey = '';
      this.routeRequestedDestinationKey = '';
      this.routeCalculationStartedAtMs = 0;
      this.routeStatus.set(this.routeCoordinates.length > 1 ? 'ready' : 'unavailable');
      this.scheduleNavigationRetry(0);
    }, ROUTE_JOIN_TIMEOUT_MS);
  }

  private clearRouteJoiningTimer(): void {
    this.routeJoinGeneration += 1;
    if (this.routeJoinTimeoutId === undefined) return;
    window.clearTimeout(this.routeJoinTimeoutId);
    this.routeJoinTimeoutId = undefined;
  }

  private distanceFromCurrentRouteMeters(position: MapCoordinate): number {
    if (this.routeCoordinates.length < 2) {
      return Number.POSITIVE_INFINITY;
    }

    let nearestDistance = Number.POSITIVE_INFINITY;
    for (let index = 1; index < this.routeCoordinates.length; index += 1) {
      const previous = this.routeCoordinates[index - 1];
      const current = this.routeCoordinates[index];
      const distance = this.distanceToRouteSegmentMeters(
        position,
        {
          lat: previous[0],
          lng: previous[1],
        },
        {
          lat: current[0],
          lng: current[1],
        },
      );
      if (distance < nearestDistance) {
        nearestDistance = distance;
      }
    }

    return nearestDistance;
  }

  private distanceToRouteSegmentMeters(
    point: MapCoordinate,
    start: MapCoordinate,
    end: MapCoordinate,
  ): number {
    const metersPerLatitudeDegree = 110_540;
    const metersPerLongitudeDegree = 111_320 * Math.cos((point.lat * Math.PI) / 180);
    const startX = (start.lng - point.lng) * metersPerLongitudeDegree;
    const startY = (start.lat - point.lat) * metersPerLatitudeDegree;
    const endX = (end.lng - point.lng) * metersPerLongitudeDegree;
    const endY = (end.lat - point.lat) * metersPerLatitudeDegree;
    const segmentX = endX - startX;
    const segmentY = endY - startY;
    const segmentLengthSquared = segmentX * segmentX + segmentY * segmentY;

    if (segmentLengthSquared <= 0) {
      return this.geo.distanceMetersBetweenPoints(point, start);
    }

    const projection = Math.max(
      0,
      Math.min(1, -(startX * segmentX + startY * segmentY) / segmentLengthSquared),
    );
    const closestX = startX + projection * segmentX;
    const closestY = startY + projection * segmentY;
    return Math.sqrt(closestX * closestX + closestY * closestY);
  }

  protected runProviderPrimaryAction(appointment: AppointmentView): void {
    if (this.isAppointmentCompleted()) {
      this.downloadInvoice(appointment);
      return;
    }
    if (this.isParcelTransportAppointment(appointment)) {
      this.runParcelPrimaryAction(appointment);
      return;
    }
    if (this.isTeleconsultation()) {
      if (this.isProviderWorking()) {
        this.completeWork(appointment);
      } else {
        this.isUpdatingStatus.set(true);
        this.submitStartWork(appointment, false);
      }
      return;
    }
    if (this.isProviderWorking()) {
      this.completeWork(appointment);
      return;
    }
    if (
      this.isProviderOnTheWay() ||
      (this.clientTravelsToProvider() && this.hasTravelerArrivalConfirmation())
    ) {
      this.startWork(appointment);
      return;
    }
    void this.markOnTheWay(appointment);
  }

  protected runParcelPrimaryAction(appointment: AppointmentView): void {
    if (!this.canUseParcelActionButton()) return;

    if (this.isParcelAwaitingPickupScan()) {
      this.openQrCodePage(appointment, 'expediteur', true);
      return;
    }

    if (this.isParcelPickupValidated() && !this.isProviderWorking()) {
      this.routeActorArrivalConfirmed.set(false);
      this.arrivalState.clear(appointment.id);
      this.isUpdatingStatus.set(true);
      this.submitStartWork(appointment, false);
      return;
    }

    if (this.isParcelAwaitingDropoffScan()) {
      this.openQrCodePage(appointment, 'destinataire', true);
      return;
    }

    if (!this.isProviderOnTheWay() && !this.isProviderWorking()) {
      void this.markOnTheWay(appointment);
      return;
    }

    if (this.isParcelDropoffNavigationActive() || this.isProviderOnTheWay()) {
      this.markTravelerArrived(appointment);
    }
  }

  private vehicleStatusLabel(): string {
    const appointment = this.appointment();
    if (!appointment) return 'Trajet en cours';
    if (this.isParcelTransportAppointment(appointment)) {
      if (this.hasTravelerArrivedAtDestination()) {
        return this.activeTrackingScenario().vehicleArrivedLabel(this.trackingScenarioContext());
      }
      return this.isParcelPickupValidated()
        ? `Le livreur est en route vers le destinataire · ${this.routeEtaLabel()}`
        : `Le livreur est en route vers l'expéditeur · ${this.routeEtaLabel()}`;
    }
    if (this.hasTravelerArrivedAtDestination()) {
      return this.activeTrackingScenario().vehicleArrivedLabel(this.trackingScenarioContext());
    }
    if (!this.isProviderWorking() || this.isParcelDropoffNavigationActive()) {
      return this.activeVehicleRouteLabel(true);
    }
    return this.isProviderWorking() && !this.isParcelDropoffNavigationActive()
      ? `Arrivé à destination de ${this.arrivalDestinationLabel(appointment)}`
      : `En route vers ${this.routeVehiclePersonLabel()} · ${this.routeEtaLabel()}`;
  }

  private activeVehicleRouteLabel(withEta: boolean): string {
    const appointment = this.appointment();
    if (!appointment) return 'Trajet en cours';

    let label: string;
    if (appointment.travelMode === 'PRESTATAIRE_SE_DEPLACE') {
      label = `En route vers ${this.clientRouteName(appointment)}`;
    } else if (appointment.travelMode === 'CLIENT_SE_DEPLACE') {
      label = `${this.clientRouteName(appointment)} en route vers le lieu du rendez-vous`;
    } else {
      label = `En route vers ${this.routeVehiclePersonLabel()}`;
    }

    return withEta ? `${label} - ${this.routeEtaLabel()}` : label;
  }

  private clientRouteName(appointment: AppointmentView): string {
    return appointment.clientName?.trim() || 'Le client';
  }

  private routeVehiclePersonLabel(): string {
    const appointment = this.appointment();
    if (!appointment) {
      return this.isProviderViewer() ? 'le client' : 'le prestataire';
    }

    const personName = this.isProviderViewer()
      ? appointment.clientName?.trim()
      : appointment.doctorName?.trim();

    if (personName) return personName;
    return this.isProviderViewer() ? 'le client' : 'le prestataire';
  }

  private parcelArrivedVehicleStatusLabel(): string {
    return this.activeTrackingScenario().vehicleArrivedLabel(this.trackingScenarioContext());
  }

  private trackedTravelerPositionLabel(): string {
    return this.clientTravelsToProvider()
      ? 'Position GPS du client'
      : 'Position GPS du prestataire';
  }

  private reliableTrackingHeading(): number | null {
    if (this.isProviderWorking() && !this.isParcelDropoffNavigationActive()) {
      return null;
    }

    const tracking = this.tracking();
    const heading = tracking?.lastHeadingDegrees ?? tracking?.presence.lastHeadingDegrees ?? null;
    return typeof heading === 'number' && Number.isFinite(heading) ? heading : null;
  }

  private arrivalDestinationLabelFromCurrentAppointment(): string {
    const appointment = this.appointment();
    return appointment ? this.arrivalDestinationLabel(appointment) : 'la destination';
  }

  private distanceMetersBetweenCurrentPosition(destination: MapCoordinate): number {
    const latitude = this.trackingLatitude();
    const longitude = this.trackingLongitude();
    if (latitude === null || longitude === null) {
      return Number.POSITIVE_INFINITY;
    }

    return this.geo.distanceMetersBetweenPoints({ lat: latitude, lng: longitude }, destination);
  }

  private announceNavigationInstruction(force = false): void {
    if (
      !this.hasActiveNavigationState() ||
      !this.isNavigationVoiceEnabled() ||
      typeof window === 'undefined'
    ) {
      return;
    }

    this.navigationService.speakInstruction(
      this.navigationInstruction(),
      this.navigationDistanceLabel(),
      force,
    );
  }

  private hasActiveNavigationState(): boolean {
    // Apres validation du QR expediteur, la navigation vers le destinataire
    // est deja active meme si le backend n'a pas encore publie le premier
    // echantillon de la nouvelle session EN_ROUTE. Conserver la derniere
    // position connue permet d'afficher immediatement vehicule, marqueurs et
    // itineraire, puis le GPS courant prend naturellement le relais.
    return this.hasActiveTrackingNavigation() || this.isParcelDropoffNavigationActive();
  }

  private destroyRouteMap(): void {
    this.mapRenderer.destroyRouteMap();
    this.trackingMapElement = undefined;
  }

  private loadRouteCoordinates(
    provider: [number, number],
    destinationPoint: [number, number],
    preserveCurrentRoute = false,
    fastReroute = false,
  ): void {
    // Un spectateur ne calcule jamais une autre polyline dans son navigateur.
    if (!this.isRouteActorViewer()) return;
    const key = `${this.geo.routePointKey(provider)}|${this.geo.routePointKey(destinationPoint)}`;
    if (this.routeCoordinatesKey === key) return;
    this.routeCoordinatesKey = key;
    this.routeCalculationStartedAtMs = Date.now();
    this.routeRequestedDestinationKey = this.geo.routePointKey(destinationPoint);
    if (!preserveCurrentRoute) {
      this.routeCoordinates = [];
      this.routeOptions = [];
      this.routeAlternatives.set([]);
      this.routeDistanceKm.set(null);
      this.routeDurationMinutes.set(null);
    }
    this.routeStatus.set('calculating');
    const input: RouteRequestInput = {
      origin: { latitude: provider[0], longitude: provider[1] },
      destination: { latitude: destinationPoint[0], longitude: destinationPoint[1] },
      alternatives: this.isRouteActorViewer() && !fastReroute,
    };
    const requestedAtMs = Date.now();
    const request = this.routeRecalculation.reserve(
      input,
      { lat: provider[0], lng: provider[1] },
      requestedAtMs,
    );
    this.routeRequestContext.clear();
    this.routeRequestContext.set(request.generation, {
      provider,
      destination: destinationPoint,
      key,
      preserveCurrentRoute,
      fastReroute,
      requestedAtMs,
    });
    this.routeRecalculation.dispatch(request);
  }

  private applyRouteRecalculationResult(
    outcome: RouteRecalculationResult<RouteRequestInput, MapRouteResult[]>,
  ): void {
    const context = this.routeRequestContext.get(outcome.request.generation);
    if (!context || this.routeCoordinatesKey !== context.key) return;
    this.routeCalculationStartedAtMs = 0;
    const currentPosition = this.currentReservationTrackingPoint();
    const responseAgeMs = Date.now() - context.requestedAtMs;
    const originDriftMeters = currentPosition
      ? this.geo.distanceMetersBetweenPoints(currentPosition, {
          lat: context.provider[0],
          lng: context.provider[1],
        })
      : 0;
    // A fast vehicle is far from the origin by the time the answer arrives: the
    // route is still good as long as it is driving on it.
    const drivingOnResult =
      originDriftMeters > ROUTE_RESPONSE_MAX_ORIGIN_DRIFT_METERS &&
      !('error' in outcome) &&
      !!currentPosition &&
      this.routeService
        .mapGoogleRoutes(outcome.result)[0]
        ?.coordinates.some(([lat, lng], index, path) => {
          if (index === 0) return false;
          const [previousLat, previousLng] = path[index - 1];
          return (
            this.distanceToRouteSegmentMeters(
              currentPosition,
              { lat: previousLat, lng: previousLng },
              { lat, lng },
            ) <= ROUTE_WRONG_WAY_METERS
          );
        });
    if (
      responseAgeMs > ROUTE_RESPONSE_MAX_ORIGIN_AGE_MS ||
      (originDriftMeters > ROUTE_RESPONSE_MAX_ORIGIN_DRIFT_METERS && !drivingOnResult)
    ) {
      this.finishFailedRouteRequest(context, 300);
      return;
    }
    if ('error' in outcome) {
      this.routeRequestBlockedUntilMs = Date.now() + 750;
      this.finishFailedRouteRequest(context, 650);
      return;
    }

    const routes = this.routeService.mapGoogleRoutes(outcome.result);
    const route = routes[0];
    if (
      !route ||
      !this.geo.isCoordinateInSenegal(context.provider[0], context.provider[1]) ||
      !this.geo.isCoordinateInSenegal(context.destination[0], context.destination[1])
    ) {
      this.finishFailedRouteRequest(context, 650);
      return;
    }

    const installedRoutes = routes.map((candidate, index) => {
      const firstPoint = candidate.coordinates[0];
      const origin = { lat: context.provider[0], lng: context.provider[1] };
      const gapMeters = firstPoint
        ? this.geo.distanceMetersBetweenPoints(origin, { lat: firstPoint[0], lng: firstPoint[1] })
        : 0;
      return {
        ...candidate,
        id: `route-${index}`,
        // Google peut commencer sa route au milieu de la rue. Conserver le
        // point GPS de départ dans la géométrie partagée par les deux écrans.
        coordinates:
          gapMeters > 2 ? [context.provider, ...candidate.coordinates] : candidate.coordinates,
      };
    });
    // Installation atomique : route active, options et metriques changent
    // ensemble. Le renderer remappe sa position visible sans redemarrer ses RAF.
    this.routeOptions = installedRoutes;
    this.routeDestinationKey = this.geo.routePointKey(context.destination);
    this.selectedRouteId.set('route-0');
    this.applySelectedRoute(installedRoutes[0]);
    const reservationId = this.appointment()?.id;
    const sessionStartedAt = this.tracking()?.startedAt;
    if (this.isRouteActorViewer() && reservationId && sessionStartedAt) {
      this.trackingRealtime.publishRouteSelection({
        reservationId,
        sessionStartedAt,
        routeId: installedRoutes[0].id,
        coordinates: installedRoutes[0].coordinates.map(([lat, lng]) => ({ lat, lng })),
        distanceKm: installedRoutes[0].distanceKm,
        durationMinutes: installedRoutes[0].durationMinutes,
        navigationSteps: installedRoutes[0].navigationSteps,
        selectedAt: new Date().toISOString(),
      });
    }
    this.routeMatchMode = context.fastReroute ? 'JOINING_ROUTE' : 'MATCHED';
    if (context.fastReroute) {
      this.resetRouteJoiningConfirmation();
      this.startRouteJoiningTimer();
    } else {
      this.clearRouteJoiningTimer();
    }
    this.refreshRouteAlternatives();
    this.routeStatus.set(this.routeCoordinates.length > 1 ? 'ready' : 'unavailable');
    this.clearNavigationRetry(!context.fastReroute);
    this.updateGoogleMaps();
    this.announceNavigationInstruction();
  }

  private finishFailedRouteRequest(context: { fastReroute: boolean }, retryDelayMs: number): void {
    this.clearRouteJoiningTimer();
    this.routeCoordinatesKey = '';
    this.routeRequestedDestinationKey = '';
    this.routeCalculationStartedAtMs = 0;
    const hasUsableRoute = this.routeCoordinates.length > 1;
    this.routeStatus.set(hasUsableRoute ? 'ready' : 'unavailable');
    this.routeMatchMode = context.fastReroute
      ? 'REROUTING'
      : hasUsableRoute
        ? 'MATCHED'
        : 'REROUTING';
    this.scheduleNavigationRetry(retryDelayMs);
  }

  private applySelectedRoute(route: AppointmentRouteOption | undefined): void {
    if (!route) return;

    this.routeCoordinates = route.coordinates;
    this.routeDistanceKm.set(route.distanceKm);
    this.routeDurationMinutes.set(route.durationMinutes);
  }

  private refreshRouteAlternatives(): void {
    if (!this.isRouteActorViewer()) {
      this.routeAlternatives.set([]);
      return;
    }
    if (this.routeOptions.length < 2) {
      this.routeAlternatives.set([]);
      return;
    }

    const selectedRouteId = this.selectedRouteId();
    const fastestRouteId = this.routeOptions[0]?.id;
    this.routeAlternatives.set(
      this.routeOptions.map((route) => ({
        id: route.id,
        label: route.id === fastestRouteId ? 'Le plus rapide' : 'Alternative',
        distanceLabel:
          typeof route.distanceKm === 'number'
            ? this.formatter.formatDistance(route.distanceKm)
            : '--',
        durationLabel:
          typeof route.durationMinutes === 'number' ? `${route.durationMinutes} min` : '-- min',
        isSelected: route.id === selectedRouteId,
      })),
    );
  }

  private clearNavigationRouteAfterArrival(): void {
    this.clearRouteJoiningTimer();
    this.routeDistanceKm.set(0);
    this.routeDurationMinutes.set(0);
    this.routeCoordinates = [];
    this.routeOptions = [];
    this.routeAlternatives.set([]);
    this.routeCoordinatesKey = '';
    this.routeDestinationKey = '';
    this.routeRequestedDestinationKey = '';
    this.routeStatus.set('ready');
  }

  private resolveDestinationCoordinates(addressLabel: string): void {
    const appointment = this.appointment();
    if (
      appointment &&
      this.isParcelTransportAppointment(appointment) &&
      this.destinationCoordinates() &&
      (this.tracking()?.route?.coordinates.length ?? 0) > 1 &&
      (!this.isParcelPickupValidated() ||
        this.isCurrentParcelDropoffTrackingSession(this.tracking()))
    ) {
      // Le serveur partage deja le point d'arrivee exact avec les deux roles.
      // Ne pas effacer ce trajet pour geocoder a nouveau une adresse textuelle.
      this.updateGoogleMaps();
      return;
    }
    const preferredCoordinates = this.currentRouteDestinationCoordinates();
    if (preferredCoordinates && typeof window !== 'undefined') {
      const coordinateKey = `coords:${preferredCoordinates.lat.toFixed(7)},${preferredCoordinates.lng.toFixed(7)}`;
      if (coordinateKey === this.lastResolvedDestinationAddress && this.destinationCoordinates()) {
        this.updateGoogleMaps();
        return;
      }

      this.clearResolvedDestination();
      this.lastResolvedDestinationAddress = coordinateKey;
      this.destinationCoordinates.set(preferredCoordinates);
      this.destinationStatus.set('ready');
      this.renderResolvedDestination();
      return;
    }

    const query = this.geo.normalizeAddressQuery(addressLabel);
    if (!query || typeof window === 'undefined') {
      if (!query && this.lastResolvedDestinationAddress) {
        this.clearResolvedDestination();
      }
      return;
    }
    if (query === this.lastResolvedDestinationAddress && this.destinationCoordinates()) {
      this.updateGoogleMaps();
      return;
    }

    this.clearResolvedDestination();
    this.lastResolvedDestinationAddress = query;
    const explicitCoordinates = this.geo.extractCoordinatesFromAddress(query);
    if (!explicitCoordinates && this.geo.hasCoordinateLikeAddress(query)) {
      this.destinationStatus.set('unavailable');
      return;
    }

    if (explicitCoordinates) {
      this.destinationCoordinates.set(explicitCoordinates);
      this.destinationStatus.set('ready');
      this.renderResolvedDestination();
      return;
    }

    this.destinationStatus.set('resolving');

    this.appointmentsService.geocodeAddress(query).subscribe({
      next: (result) => {
        if (result && this.geo.isCoordinateInSenegal(result.latitude, result.longitude)) {
          this.destinationCoordinates.set({
            lat: result.latitude,
            lng: result.longitude,
          });
          this.destinationStatus.set('ready');
          this.clearNavigationRetry();
          this.renderResolvedDestination();
          return;
        }
        this.destinationStatus.set('unavailable');
        this.scheduleNavigationRetry();
      },
      error: () => {
        this.destinationStatus.set('unavailable');
        this.scheduleNavigationRetry();
      },
    });
  }

  private renderResolvedDestination(): void {
    const destination = this.destinationCoordinates();
    const latitude = this.trackingLatitude();
    const longitude = this.trackingLongitude();

    if (
      this.isParcelDropoffNavigationActive() &&
      destination &&
      latitude !== null &&
      longitude !== null &&
      this.geo.isCoordinateInSenegal(latitude, longitude)
    ) {
      this.routeRequestBlockedUntilMs = 0;
      this.routeCoordinatesKey = '';
      this.loadRouteCoordinates([latitude, longitude], [destination.lat, destination.lng]);
    }

    window.setTimeout(() => {
      void this.initializeGoogleMaps().then(() => this.updateGoogleMaps());
    }, 0);
  }

  private scheduleNavigationRetry(delayMs = 2_600): void {
    if (
      this.navigationRetryTimeoutId !== undefined ||
      this.navigationRetryAttempts >= ROUTE_RETRY_LIMIT
    )
      return;
    this.navigationRetryAttempts += 1;

    this.navigationRetryTimeoutId = window.setTimeout(() => {
      this.navigationRetryTimeoutId = undefined;
      const appointment = this.appointment();
      if (
        !appointment ||
        this.isAppointmentCompleted() ||
        (!this.isProviderOnTheWay() && !this.isParcelDropoffNavigationActive())
      ) {
        return;
      }

      if (!this.destinationCoordinates()) {
        this.lastResolvedDestinationAddress = '';
        this.resolveDestinationCoordinates(this.currentRouteDestinationAddress(appointment));
        return;
      }

      this.routeRequestBlockedUntilMs = 0;
      const destination = this.destinationCoordinates();
      const latitude = this.trackingLatitude();
      const longitude = this.trackingLongitude();
      if (
        destination &&
        latitude !== null &&
        longitude !== null &&
        this.geo.isCoordinateInSenegal(latitude, longitude)
      ) {
        this.routeCoordinatesKey = '';
        this.loadRouteCoordinates(
          [latitude, longitude],
          [destination.lat, destination.lng],
          this.routeCoordinates.length > 1,
          this.routeMatchMode === 'REROUTING' || this.routeMatchMode === 'JOINING_ROUTE',
        );
      } else {
        this.updateGoogleMaps();
      }
    }, delayMs);
  }

  private clearNavigationRetry(resetAttempts = true): void {
    if (resetAttempts) this.navigationRetryAttempts = 0;
    if (this.navigationRetryTimeoutId === undefined) return;
    window.clearTimeout(this.navigationRetryTimeoutId);
    this.navigationRetryTimeoutId = undefined;
  }

  private clearResolvedDestination(): void {
    this.clearRouteJoiningTimer();
    this.destinationCoordinates.set(null);
    this.destinationStatus.set('idle');
    this.routeStatus.set('idle');
    this.routeCoordinates = [];
    this.routeOptions = [];
    this.routeAlternatives.set([]);
    this.routeCoordinatesKey = '';
    this.routeDestinationKey = '';
    this.routeRequestedDestinationKey = '';
    this.routeRequestBlockedUntilMs = 0;
    this.routeCalculationStartedAtMs = 0;
    this.mapRenderer.resetRoute();
    this.routeDistanceKm.set(null);
    this.routeDurationMinutes.set(null);
  }

  private invalidateRouteForChangedDestination(destination: MapCoordinate): void {
    const destinationKey = this.geo.routePointKey([destination.lat, destination.lng]);
    const currentDestinationKey = this.routeRequestedDestinationKey || this.routeDestinationKey;
    if (!currentDestinationKey || currentDestinationKey === destinationKey) {
      return;
    }

    this.routeCoordinates = [];
    this.routeOptions = [];
    this.routeAlternatives.set([]);
    this.routeCoordinatesKey = '';
    this.routeDestinationKey = '';
    this.routeRequestedDestinationKey = '';
    this.routeDistanceKm.set(null);
    this.routeDurationMinutes.set(null);
    this.routeStatus.set('idle');
    this.mapRenderer.resetRoute();
  }

  private mergeAppointment(current: AppointmentView, updated: AppointmentView): AppointmentView {
    const merged = {
      ...current,
      ...updated,
      status: this.mergeAppointmentStatus(current.status, updated.status),
      doctorName: current.doctorName,
      specialty: current.specialty,
      avatarUrl: current.avatarUrl,
      professionalPhone: current.professionalPhone,
      professionalAddressLabel: current.professionalAddressLabel,
      professionalRating: current.professionalRating,
      professionalReviews: current.professionalReviews,
      clientName: current.clientName,
      clientPhone: current.clientPhone,
      clientAvatarUrl: current.clientAvatarUrl,
      serviceName: current.serviceName,
      serviceDescription: current.serviceDescription,
      serviceCategoryName: current.serviceCategoryName,
      professionalSubCategoryName: current.professionalSubCategoryName,
      consultationType: updated.consultationType ?? current.consultationType,
      conversationId: updated.conversationId ?? current.conversationId,
    };
    this.hydrateMedicalPrescriptionFromAppointment(merged);
    return merged;
  }

  private mergeAppointmentStatus(
    current: AppointmentView['status'],
    updated: AppointmentView['status'],
  ): AppointmentView['status'] {
    if (current === 'EN_COURS' && (updated === 'PAYEE_SEQUESTRE' || updated === 'CONFIRMEE')) {
      return current;
    }

    if (current === 'TERMINEE' && updated !== 'TERMINEE') {
      return current;
    }

    return updated;
  }

  private currentMedicalPrescriptionPayload(): MedicalPrescriptionPayload {
    return {
      acts: this.medicalPrescriptionService.normalizeItems([
        ...this.medicalActs(),
        this.currentMedicalAct(),
      ]),
      vaccines: this.medicalPrescriptionService.normalizeItems([
        ...this.medicalVaccines(),
        this.currentMedicalVaccine(),
      ]),
      treatments: this.medicalPrescriptionService.normalizeItems([
        ...this.medicalTreatments(),
        this.currentMedicalTreatment(),
      ]),
    };
  }

  private medicalPrescriptionForDocument(appointment: AppointmentView): MedicalPrescriptionPayload {
    const persisted = this.medicalPrescriptionService.hasContent(appointment.medicalPrescription)
      ? appointment.medicalPrescription
      : this.medicalPrescriptionService.extractFromNotes(appointment.notes);
    if (persisted && this.medicalPrescriptionService.hasContent(persisted)) {
      return persisted;
    }

    return this.currentMedicalPrescriptionPayload();
  }

  private persistMedicalPrescriptionDraft(): void {
    const appointment = this.appointment();
    if (!appointment || !this.isProviderViewer() || !this.isMedicalAppointment()) return;

    const prescription = this.currentMedicalPrescriptionPayload();
    if (!this.medicalPrescriptionService.hasContent(prescription)) return;
    const saveVersion = ++this.medicalPrescriptionSaveVersion;
    this.medicalPrescriptionDraftDirty = true;

    this.appointmentsService
      .saveMedicalPrescription(appointment.id, prescription)
      .pipe(catchError(() => of(null)))
      .subscribe((updated) => {
        // Un ajout plus recent est deja visible et en cours de sauvegarde :
        // une ancienne reponse ne doit jamais reecrire le brouillon courant.
        if (saveVersion !== this.medicalPrescriptionSaveVersion) return;
        if (!updated) {
          this.feedback.error(
            "Impossible d'enregistrer l'ordonnance. Vos ajouts restent affiches pour réessayer.",
          );
          return;
        }
        // Le brouillon local reste prioritaire pendant toute la session d'édition.
        // Un événement temps réel reçu juste après cette réponse peut encore contenir
        // l'ancienne ordonnance et ne doit pas effacer l'ajout qui vient d'être validé.
        this.appointment.update((current) =>
          current ? this.mergeMedicalPrescriptionUpdate(current, updated) : updated,
        );
      });
  }

  private mergeMedicalPrescriptionUpdate(
    current: AppointmentView,
    updated: AppointmentView,
  ): AppointmentView {
    const merged = {
      ...current,
      notes: updated.notes,
      medicalPrescription: updated.medicalPrescription,
      prescriptionTemplate: this.hasConfiguredPrescriptionTemplate(updated.prescriptionTemplate)
        ? updated.prescriptionTemplate
        : (current.prescriptionTemplate ?? updated.prescriptionTemplate),
    };
    this.hydrateMedicalPrescriptionFromAppointment(merged);
    return merged;
  }

  private hydrateMedicalPrescriptionFromAppointment(appointment: AppointmentView): void {
    // Le polling et le temps reel peuvent encore contenir la version precedente
    // pendant que le medecin modifie l'ordonnance. Le brouillon local est alors prioritaire.
    if (this.medicalPrescriptionDraftDirty) return;

    const prescription = this.medicalPrescriptionService.hasContent(appointment.medicalPrescription)
      ? appointment.medicalPrescription
      : this.medicalPrescriptionService.extractFromNotes(appointment.notes);
    if (!prescription) return;

    this.medicalActs.set(prescription.acts);
    this.medicalVaccines.set(prescription.vaccines);
    this.medicalTreatments.set(prescription.treatments);
  }

  private resolveCurrentLocation(locationLabel: string): Promise<{
    latitude: number;
    longitude: number;
    accuracyMeters?: number | null;
    headingDegrees?: number | null;
    speedKmh?: number | null;
    locationLabel?: string | null;
  }> {
    return this.senegalGeolocation
      .getCurrentPosition(20_000, { desiredAccuracyMeters: 50, accuracyWaitMs: 4_000 })
      .then((position) => ({
        ...position,
        locationLabel,
      }));
  }
}
