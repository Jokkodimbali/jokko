import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { Observable, Subscription, forkJoin, of, timer } from 'rxjs';
import { catchError, finalize, switchMap } from 'rxjs/operators';
import { AppFeedbackService } from '../../../../../core/feedback/app-feedback.service';
import { getHttpErrorMessage } from '../../../../../core/http/api-response.utils';
import { AppPaginationComponent } from '../../../../../shared/ui/app-pagination/app-pagination.component';
import { PharmacyOrdersService } from '../../../../pharmacy-orders/data-access/pharmacy-orders.service';
import { MaterialOrdersService } from '../../../../material-orders/data-access/material-orders.service';
import {
  isNegotiationInProgressStatus,
  negotiationStatusIcon as sharedNegotiationStatusIcon,
  negotiationStatusLabel as sharedNegotiationStatusLabel,
  reservationStatusIcon,
  reservationStatusLabel,
  reservationStatusTone,
} from '../../../../../shared/utils/jokko-status-labels';
import { publicAssetUrl } from '../../../../../shared/utils/public-asset-url';
import { userInitials } from '../../../../../shared/utils/user-initials';
import {
  BackendProfessionalAvailability,
  BackendProfessionalDetailService,
  BackendProfessionalPortfolioItem,
  BackendProfessionalProfile,
  CategoryStructure,
  ProfessionalVehicleType,
  ServiceTravelMode,
} from '../../../../services/domain/models/services.models';
import {
  NegotiationStatus,
  NegotiationView,
  ServiceProposalService,
} from '../../../../services/data-access/service-proposal.service';
import { NegotiationsRealtimeService } from '../../../../services/data-access/negotiations-realtime.service';
import {
  ServiceProposalInteractiveMapComponent,
  ServiceProposalMapAddressSelection,
} from '../../../../services/presentation/components/service-proposal-interactive-map/service-proposal-interactive-map.component';
import {
  AppointmentStatus,
  AppointmentTravelMode,
  BackendReservation,
} from '../../../../appointments/domain/appointments.models';
import { ReservationsRealtimeService } from '../../../../appointments/data-access/reservations-realtime.service';
import {
  DoctorSpaceService,
  DoctorWalletPendingEscrow,
  DoctorWalletTransaction,
  DoctorWalletView,
  ProfessionalUploadView,
} from '../../../data-access/doctor-space.service';
import { PrescriptionTemplateEditorComponent } from '../../components/prescription-template-editor/prescription-template-editor.component';
import {
  DoctorSpaceSectionData,
  DoctorSpaceSectionLoaderService,
} from '../../../data-access/doctor-space-section-loader.service';
import { resolveAgendaDropSlot } from './doctor-space-agenda-drop';

type ManagementTab = 'availability' | 'travel' | 'services' | 'invoices' | 'prescription';
type RequestsTab = 'requests' | 'agenda';

type DoctorSpaceSection =
  | 'profile'
  | 'availability'
  | 'consultation'
  | 'negotiations'
  | 'patient-appointments'
  | 'agenda'
  | 'wallet';

const DOCTOR_SPACE_SECTIONS: readonly DoctorSpaceSection[] = [
  'profile',
  'availability',
  'consultation',
  'negotiations',
  'patient-appointments',
  'agenda',
  'wallet',
];

type AvailabilitySlot = {
  id: string | null;
  startTime: string;
  endTime: string;
  isSaving?: boolean;
};

type AppointmentSlotPreview = {
  startTime: string;
  endTime: string;
};

type AvailabilityPreviewDay = {
  key: string;
  label: string;
  weekday: string;
  dayNumber: number;
  isBlocked: boolean;
  previews: AppointmentSlotPreview[];
};

type DaySchedule = {
  dayOfWeek: number;
  label: string;
  enabled: boolean;
  slots: AvailabilitySlot[];
};

type CalendarDay = {
  dayOfMonth: number;
  date: Date | null;
  isToday: boolean;
  isSelected: boolean;
  isOutside: boolean;
  isWorkingDay: boolean;
  isBlocked: boolean;
};

type ConsultationMotif = {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  imageUrl: string | null;
  durationMinutes: number;
  pauseMinutes: number;
  price: number;
  isRequired: boolean;
  teleconsultationEnabled: boolean;
  travelMode: ServiceTravelMode;
};

type TravelModeOption = {
  value: ServiceTravelMode;
  icon: string;
  title: string;
  description: string;
};

type VehicleOption = {
  value: ProfessionalVehicleType;
  title: string;
  imageUrl: string;
};

type ReservationStatusFilter =
  | 'ALL'
  | 'CONFIRMEE'
  | 'IN_PROGRESS'
  | 'TERMINEE'
  | 'ANNULEE'
  | 'NO_SHOW'
  | 'LITIGE';
type AgendaFilter = ReservationStatusFilter;
type AgendaTravelFilter = 'ALL' | ServiceTravelMode;
type AgendaViewMode = 'day' | 'week' | 'month' | 'year';
type ProviderNegotiationFilter =
  | 'ALL'
  | 'PENDING'
  | 'WAITING_CLIENT'
  | 'ACCEPTED'
  | 'CONFIRMED'
  | 'CLOSED';
type WalletTransactionFilter = 'ALL' | 'IN' | 'OUT' | 'PENDING';

type ProviderNegotiationGroup = {
  key: string;
  label: string;
  items: NegotiationView[];
};

type ProviderReservationGroup = {
  key: string;
  label: string;
  items: BackendReservation[];
};

type ProviderNegotiationTimelineItem = NegotiationView & {
  timelineDate: Date;
  timelineKind: 'negotiation' | 'reservation';
  timelineReservation?: BackendReservation;
};

type ProviderNegotiationTimelineGroup = {
  key: string;
  label: string;
  items: ProviderNegotiationTimelineItem[];
};

type ProviderNegotiationCalendarDay = {
  key: string;
  day: number | null;
  count: number;
  dateKey: string | null;
};

type AgendaDay = {
  date: Date;
  dayLabel: string;
  dayNumber: string;
};

type AgendaEvent = {
  id: string;
  title: string;
  timeLabel: string;
  startLabel: string;
  travelMode: AppointmentTravelMode | null;
  clientLabel: string;
  price: number;
  status: AppointmentStatus;
  statusLabel: string;
  canMove: boolean;
  dayIndex: number;
  rowStart: number;
  rowSpan: number;
  offsetTop: number;
  variant:
    | 'pending'
    | 'confirmed'
    | 'paid'
    | 'active'
    | 'done'
    | 'cancelled'
    | 'absent'
    | 'dispute';
};

type AgendaReservationDetail = BackendReservation;

type WithdrawalMethodOption = {
  id: 'WAVE' | 'ORANGE_MONEY' | 'BANK_TRANSFER';
  label: string;
  detail: string;
  logoUrl?: string;
  enabled: boolean;
};

type ProfessionalProfileForm = {
  companyName: string;
  city: string;
  bio: string;
};

type ProfessionalKycForm = {
  idCardUrl: string;
  idCardUrlVerso: string;
};

type ProfessionalPortfolioForm = {
  title: string;
  description: string;
  imageUrl: string;
};

type ProfessionalUploadTarget =
  | 'kyc-front'
  | 'kyc-back'
  | 'portfolio'
  | 'service-image'
  | 'service-edit-image';

type UploadPreview = {
  url: string;
  name: string;
  mimeType: string;
  isImage: boolean;
  isLocal?: boolean;
};

@Component({
  selector: 'app-doctor-space-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    LucideAngularModule,
    AppPaginationComponent,
    ServiceProposalInteractiveMapComponent,
    PrescriptionTemplateEditorComponent,
  ],
  templateUrl: './doctor-space-page.component.html',
  styleUrl: './doctor-space-page.component.scss',
})
export class DoctorSpacePageComponent implements OnInit, OnDestroy {
  private readonly doctorSpaceService = inject(DoctorSpaceService);
  private readonly sectionLoader = inject(DoctorSpaceSectionLoaderService);
  private readonly proposalService = inject(ServiceProposalService);
  private readonly pharmacyOrdersService = inject(PharmacyOrdersService);
  private readonly materialOrdersService = inject(MaterialOrdersService);
  private readonly negotiationsRealtime = inject(NegotiationsRealtimeService);
  private readonly reservationsRealtime = inject(ReservationsRealtimeService);
  private readonly feedback = inject(AppFeedbackService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private negotiationsRealtimeSubscription?: Subscription;
  private reservationsRealtimeSubscription?: Subscription;
  private professionalRealtimeFallbackSubscription?: Subscription;
  private agendaClockSubscription?: Subscription;
  private routeSectionSubscription?: Subscription;
  private pharmacyAccessSubscription?: Subscription;
  private isReservationsRefreshInProgress = false;
  private readonly loadedSections = new Set<DoctorSpaceSection>();

  protected readonly activeSection = signal<DoctorSpaceSection>('patient-appointments');
  protected readonly managementTab = signal<ManagementTab>('availability');
  protected readonly requestsTab = signal<RequestsTab>('requests');
  protected readonly isLoading = signal(false);
  protected readonly isSaving = signal(false);
  protected readonly isProfileSaving = signal(false);
  protected readonly isKycSubmitting = signal(false);
  protected readonly isPortfolioSaving = signal(false);
  protected readonly uploadingProfessionalAsset = signal<ProfessionalUploadTarget | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly professionalName = signal('Mon espace professionnel');
  protected readonly professionalProfile = signal<BackendProfessionalProfile | null>(null);
  protected readonly professionalProfileId = signal<string | null>(null);
  protected readonly portfolioItems = signal<BackendProfessionalPortfolioItem[]>([]);
  protected readonly days = signal<DaySchedule[]>(this.buildEmptyWeek());
  protected readonly motifs = signal<ConsultationMotif[]>([]);
  protected readonly editingMotifId = signal<string | null>(null);
  protected readonly editingMotif = signal<ConsultationMotif | null>(null);
  protected readonly isMotifCreateModalOpen = signal(false);
  protected readonly categories = signal<CategoryStructure[]>([]);
  protected readonly reservations = signal<BackendReservation[]>([]);
  protected readonly invoicesLoaded = signal(false);
  protected readonly invoicesError = signal<string | null>(null);
  protected readonly negotiations = signal<NegotiationView[]>([]);
  protected readonly wallet = signal<DoctorWalletView | null>(null);
  protected readonly walletSearchQuery = signal('');
  protected readonly walletTransactionFilter = signal<WalletTransactionFilter>('ALL');
  protected readonly filteredWalletTransactions = computed(() => {
    const query = this.normalizeWalletSearch(this.walletSearchQuery());
    return this.walletTransactions().filter((transaction) => {
      const filter = this.walletTransactionFilter();
      if (filter === 'IN' && transaction.direction !== 'IN') return false;
      if (filter === 'OUT' && transaction.direction !== 'OUT') return false;
      if (filter === 'PENDING' && transaction.status !== 'EN_ATTENTE') return false;
      if (!query) return true;
      return [
        transaction.title,
        transaction.reference,
        transaction.type,
        this.walletTransactionStatusLabel(transaction.status),
        transaction.date,
      ].some((value) => this.normalizeWalletSearch(value).includes(query));
    });
  });
  protected readonly walletTransactionsPage = signal(1);
  protected readonly walletEscrowPage = signal(1);
  protected readonly walletListPageSize = 10;
  protected readonly walletTransactionTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredWalletTransactions().length / this.walletListPageSize)),
  );
  protected readonly walletTransactionEffectivePage = computed(() =>
    Math.min(this.walletTransactionsPage(), this.walletTransactionTotalPages()),
  );
  protected readonly paginatedWalletTransactions = computed(() => {
    const start = (this.walletTransactionEffectivePage() - 1) * this.walletListPageSize;
    return this.filteredWalletTransactions().slice(start, start + this.walletListPageSize);
  });
  protected readonly walletEscrowTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.walletPendingEscrow().length / this.walletListPageSize)),
  );
  protected readonly walletEscrowEffectivePage = computed(() =>
    Math.min(this.walletEscrowPage(), this.walletEscrowTotalPages()),
  );
  protected readonly paginatedWalletEscrow = computed(() => {
    const start = (this.walletEscrowEffectivePage() - 1) * this.walletListPageSize;
    return this.walletPendingEscrow().slice(start, start + this.walletListPageSize);
  });
  protected readonly releasingEscrowId = signal<string | null>(null);
  protected readonly appointmentDuration = signal(0);
  protected readonly appointmentPause = signal(0);
  protected readonly selectedTravelMode = signal<ServiceTravelMode>('PRESTATAIRE_SE_DEPLACE');
  protected readonly selectedVehicleType = signal<ProfessionalVehicleType>('VOITURE');
  protected readonly interventionAddress = signal('');
  protected readonly interventionCoordinate = signal<{
    latitude: number;
    longitude: number;
  } | null>(null);
  protected readonly isInterventionMapExpanded = signal(false);
  protected readonly agendaCursor = signal(this.startOfDay(new Date()));
  protected readonly agendaFilter = signal<AgendaFilter>('ALL');
  protected readonly agendaTravelFilter = signal<AgendaTravelFilter>('ALL');
  protected readonly patientReservationFilter = signal<ReservationStatusFilter>('ALL');
  protected readonly patientReservationSearchQuery = signal('');
  protected readonly patientReservationsPage = signal(1);
  protected readonly negotiationListPage = signal(1);
  protected readonly patientListPageSize = 10;
  protected readonly patientReservationFilterOptions = [
    { value: 'CONFIRMEE', status: 'CONFIRMEE' },
    { value: 'IN_PROGRESS', status: 'PAYEE_SEQUESTRE' },
    { value: 'TERMINEE', status: 'TERMINEE' },
    { value: 'ANNULEE', status: 'ANNULEE' },
    { value: 'NO_SHOW', status: 'NO_SHOW' },
    { value: 'LITIGE', status: 'LITIGE' },
  ] as const;
  protected readonly agendaStatusFilterOptions = this.patientReservationFilterOptions;
  protected readonly agendaViewMode = signal<AgendaViewMode>('week');
  protected readonly negotiationMonth = signal(this.monthInputValue(new Date()));
  protected readonly negotiationFilter = signal<ProviderNegotiationFilter>('ALL');
  protected readonly selectedNegotiationDate = signal<string | null>(null);
  protected readonly selectedAgendaReservation = signal<AgendaReservationDetail | null>(null);
  protected readonly selectedAvailabilityPreviewKey = signal<string | null>(null);
  protected readonly selectedAvailabilityPreviewDayKey = signal<string | null>(null);
  protected readonly isAgendaReservationLoading = signal(false);
  protected readonly isAgendaReservationCancelling = signal(false);
  protected readonly isAgendaCancelExpanded = signal(false);
  protected readonly agendaReservationError = signal<string | null>(null);
  protected readonly agendaPendingMove = signal<{ id: string; newDateTime: string } | null>(null);
  protected readonly agendaNotice = signal<{
    tone: 'info' | 'success' | 'error';
    message: string;
  } | null>(null);
  private agendaNoticeTimeout: ReturnType<typeof setTimeout> | null = null;
  protected readonly agendaMoveConflict = computed(() => {
    const move = this.agendaPendingMove();
    if (!move) return false;
    const moving = this.reservations().find((item) => item.id === move.id);
    const start = new Date(move.newDateTime).getTime();
    if (!moving || Number.isNaN(start)) return false;
    const end = start + moving.dureeMinutes * 60_000;
    return this.reservations().some((item) => {
      if (
        item.id === move.id ||
        this.isCancelledStatus(item.statut) ||
        item.statut === 'TERMINEE'
      ) {
        return false;
      }
      const otherStart = new Date(item.dateHeure).getTime();
      const otherEnd = otherStart + item.dureeMinutes * 60_000;
      return otherStart < end && otherEnd > start;
    });
  });
  protected readonly agendaMoveOutsideAvailability = computed(() => {
    const move = this.agendaPendingMove();
    if (!move) return false;
    const reservation = this.reservations().find((item) => item.id === move.id);
    const target = new Date(move.newDateTime);
    if (!reservation || Number.isNaN(target.getTime())) return false;
    const day = this.days().find((item) => item.dayOfWeek === target.getDay());
    if (!day?.enabled) return true;
    const start = target.getHours() * 60 + target.getMinutes();
    const end = start + reservation.dureeMinutes;
    return !day.slots.some(
      (slot) =>
        start >= this.timeToMinutes(slot.startTime) && end <= this.timeToMinutes(slot.endTime),
    );
  });
  protected readonly isAgendaRescheduling = signal(false);
  private draggedAgendaReservationId: string | null = null;
  private highlightedAgendaDropCell: HTMLElement | null = null;
  protected readonly isWithdrawalModalOpen = signal(false);
  protected readonly agendaPeriodStart = signal('');
  protected readonly agendaPeriodEnd = signal('');
  protected readonly todayDate = signal(this.startOfDay(new Date()));
  protected readonly motifForm = {
    categoryId: '',
    name: '',
    imageUrl: '',
    durationMinutes: 15,
    price: 10000,
    isRequired: true,
    teleconsultationEnabled: false,
  };
  protected readonly motifEditForm = {
    categoryId: '',
    name: '',
    imageUrl: '',
    durationMinutes: 15,
    price: 10000,
    isRequired: true,
    teleconsultationEnabled: false,
    travelMode: 'PRESTATAIRE_SE_DEPLACE' as ServiceTravelMode,
  };
  protected readonly travelModeOptions: TravelModeOption[] = [
    {
      value: 'PRESTATAIRE_SE_DEPLACE',
      icon: 'wrench',
      title: 'Le prestataire se déplace',
      description: 'Vous vous rendez chez le client à l’adresse indiquée lors de la réservation.',
    },
    {
      value: 'CLIENT_SE_DEPLACE',
      icon: 'map-pin',
      title: 'Le client se déplace',
      description: 'Le client vient vous retrouver à votre adresse ou point de rendez-vous défini.',
    },
    {
      value: 'TRANSPORT_COLIS',
      icon: 'clipboard',
      title: 'Transport de colis',
      description: 'Vous transportez un colis du point A au point B choisis par le client.',
    },
  ];
  protected readonly visibleTravelModeOptions = computed(() =>
    this.isProviderSpace()
      ? this.travelModeOptions
      : this.travelModeOptions.filter((option) => option.value !== 'TRANSPORT_COLIS'),
  );
  protected readonly vehicleOptions: VehicleOption[] = [
    {
      value: 'MOTO_SCOOTER',
      title: 'Moto / Scooter',
      imageUrl: 'https://res.cloudinary.com/dobuolool/image/upload/jokko/vehicle-assets/moto.png',
    },
    {
      value: 'VOITURE',
      title: 'Voiture',
      imageUrl:
        'https://res.cloudinary.com/dobuolool/image/upload/jokko/vehicle-assets/voiture.png',
    },
    {
      value: 'CAMIONNETTE',
      title: 'Camionnette',
      imageUrl:
        'https://res.cloudinary.com/dobuolool/image/upload/jokko/vehicle-assets/camionnette.png',
    },
  ];
  protected readonly shouldShowInterventionMap = computed(
    () => this.selectedTravelMode() === 'CLIENT_SE_DEPLACE',
  );
  protected readonly shouldShowVehicleChoice = computed(
    () => this.isProviderSpace() && this.selectedTravelMode() === 'TRANSPORT_COLIS',
  );
  protected readonly interventionAddressHint = computed(() => {
    const address = this.interventionAddress().trim();
    if (address) return address;
    return 'Sélectionnez le point de rendez-vous sur la carte.';
  });
  protected readonly withdrawalForm = {
    amount: 0,
    method: 'WAVE' as 'WAVE' | 'ORANGE_MONEY',
  };
  protected readonly agendaCancelForm = {
    reason: '',
    details: '',
  };
  protected readonly profileForm: ProfessionalProfileForm = {
    companyName: '',
    city: '',
    bio: '',
  };
  protected readonly kycForm: ProfessionalKycForm = {
    idCardUrl: '',
    idCardUrlVerso: '',
  };
  protected readonly kycFileNames: ProfessionalKycForm = {
    idCardUrl: '',
    idCardUrlVerso: '',
  };
  protected readonly kycFrontPreview = signal<UploadPreview | null>(null);
  protected readonly kycBackPreview = signal<UploadPreview | null>(null);
  protected readonly kycFrontFile = signal<File | null>(null);
  protected readonly kycBackFile = signal<File | null>(null);
  protected readonly portfolioForm: ProfessionalPortfolioForm = {
    title: '',
    description: '',
    imageUrl: '',
  };
  protected readonly portfolioFileName = signal('');
  protected readonly portfolioPreview = signal<UploadPreview | null>(null);
  protected readonly portfolioFile = signal<File | null>(null);
  protected readonly serviceImageFileName = signal('');
  protected readonly serviceImagePreview = signal<UploadPreview | null>(null);
  protected readonly serviceImageFile = signal<File | null>(null);
  protected readonly serviceEditImageFileName = signal('');
  protected readonly serviceEditImagePreview = signal<UploadPreview | null>(null);
  protected readonly serviceEditImageFile = signal<File | null>(null);
  protected readonly withdrawalMethods: WithdrawalMethodOption[] = [
    {
      id: 'WAVE',
      label: 'WAVE',
      detail: 'Instantané - 0 FCFA',
      logoUrl: '/wave.png',
      enabled: true,
    },
    {
      id: 'ORANGE_MONEY',
      label: 'Orange Money',
      detail: 'Instantané - 0 FCFA',
      logoUrl: '/Orange-Money-logo.png',
      enabled: true,
    },
    {
      id: 'BANK_TRANSFER',
      label: 'Virement bancaire',
      detail: '1-3 jours ouvres',
      enabled: false,
    },
  ];
  protected readonly calendarCursor = signal(this.startOfMonth(new Date()));
  protected readonly blockedCalendarDates = signal<ReadonlySet<string>>(new Set<string>());
  protected readonly isProviderSpace = computed(() =>
    this.router.url.startsWith('/prestataire/espace'),
  );
  protected readonly isPharmacyAccount = signal(false);
  protected readonly isHardwareStoreAccount = signal(false);
  protected readonly professionalAccessLoaded = signal(false);
  protected readonly professionalAccessCheckFailed = signal(false);
  protected readonly isMerchantAccount = computed(
    () => this.isPharmacyAccount() || this.isHardwareStoreAccount(),
  );
  protected readonly showStandardSchedulingOptions = computed(
    () =>
      !this.isProviderSpace() ||
      (this.professionalAccessLoaded() &&
        !this.professionalAccessCheckFailed() &&
        !this.isMerchantAccount()),
  );
  protected readonly serviceSectionLabel = computed(() =>
    this.isProviderSpace() ? 'Mes services' : 'Services et motifs',
  );
  protected readonly hasProfessionalProfile = computed(() => !!this.professionalProfileId());
  protected readonly kycStatusLabel = computed(() => {
    const status = this.professionalProfile()?.statutKyc;
    if (!status) return 'Profil à créer';
    const labels: Record<BackendProfessionalProfile['statutKyc'], string> = {
      NON_SOUMIS: 'Non soumis',
      EN_ATTENTE: 'En vérification',
      VERIFIE: 'Vérifié',
      REJETE: 'Rejeté',
    };
    return labels[status];
  });
  protected readonly motifRequiredCount = computed(
    () => this.motifs().filter((motif) => motif.isRequired).length,
  );
  protected readonly motifAveragePrice = computed(() => {
    const motifs = this.motifs();
    if (motifs.length === 0) return 0;
    return Math.round(motifs.reduce((total, motif) => total + motif.price, 0) / motifs.length);
  });
  protected readonly profileCompletionItems = computed(() => {
    const serviceCount = this.motifs().length;
    const portfolioCount = this.portfolioItems().length;
    const serviceHint = this.isProviderSpace()
      ? serviceCount === 1
        ? '1 service enregistré'
        : `${serviceCount} services enregistrés`
      : serviceCount === 1
        ? '1 motif enregistré'
        : `${serviceCount} motifs enregistrés`;

    return [
      {
        label: 'Profil',
        done: this.hasProfessionalProfile(),
        hint: this.hasProfessionalProfile() ? 'Fiche créée' : 'Nom, ville et biographie',
      },
      {
        label: 'KYC',
        done: this.professionalProfile()?.statutKyc === 'VERIFIE',
        hint: this.kycStatusLabel(),
      },
      {
        label: this.serviceSectionLabel(),
        done: serviceCount > 0,
        hint: serviceHint,
      },
      {
        label: 'Portfolio',
        done: portfolioCount > 0,
        hint: `${portfolioCount} ${portfolioCount === 1 ? 'réalisation' : 'réalisations'}`,
      },
    ];
  });
  protected readonly profileCompletionPercent = computed(() => {
    const items = this.profileCompletionItems();
    if (items.length === 0) return 0;
    return Math.round((items.filter((item) => item.done).length / items.length) * 100);
  });
  protected readonly defaultServicePriceType = computed<'FIXE' | 'NEGOCIABLE'>(() =>
    this.isProviderSpace() ? 'NEGOCIABLE' : 'FIXE',
  );
  protected readonly serviceFormTitle = computed(() =>
    this.isProviderSpace() ? 'Nouveau service' : 'Nouveau motif',
  );
  protected readonly serviceEditModalTitle = computed(() =>
    this.isProviderSpace() ? 'Modifier ce service' : 'Modifier ce motif',
  );
  protected readonly serviceFormSubtitle = computed(() =>
    this.isProviderSpace()
      ? this.isAddMotifParcelDelivery()
        ? 'Nommez votre service et indiquez le prix par kilomètre négociable.'
        : 'Nommez votre service et indiquez le prix de départ négociable.'
      : 'Nommez le motif de consultation et indiquez le tarif fixe.',
  );
  protected readonly serviceNameLabel = computed(() =>
    this.isProviderSpace() ? 'Nom du service' : 'Nom du motif',
  );
  protected readonly serviceNamePlaceholder = computed(() =>
    this.isProviderSpace()
      ? 'Ex. : Plomberie sanitaire, installation chauffe-eau'
      : 'Ex. : Consultation générale',
  );
  protected readonly servicePriceHelp = computed(() =>
    this.isProviderSpace()
      ? this.isAddMotifParcelDelivery()
        ? "Prix par kilomètre utilisé pour calculer automatiquement le prix selon l'adresse de retrait et de dépôt. Le client pourra négocier."
        : 'Prix de départ affiche. Le client pourra négocier avec vous.'
      : 'Prix fixe affiche au client avant réservation.',
  );
  protected readonly serviceListTitle = computed(() =>
    this.isProviderSpace() ? 'Mes services et spécialités' : 'Mes motifs',
  );
  protected readonly serviceEmptyLabel = computed(() =>
    this.isProviderSpace()
      ? 'Aucun service enregistré. Ajoutez au moins un service pour apparaître clairement sur la page d’accueil.'
      : 'Aucun motif de consultation enregistré.',
  );
  protected readonly servicePriceFieldLabel = computed(() =>
    this.isAddMotifParcelDelivery() ? 'Prix par kilomètre (FCFA/km)' : 'Tarif (FCFA)',
  );
  protected readonly servicePriceFieldStep = computed(() =>
    this.isAddMotifParcelDelivery() ? 100 : 500,
  );

  protected editServicePriceFieldLabel(): string {
    return this.isEditMotifParcelDelivery() ? 'Prix par kilomètre (FCFA/km)' : 'Tarif (FCFA)';
  }

  protected editServicePriceHelp(): string {
    if (!this.isProviderSpace()) {
      return 'Prix fixe affiche au client avant réservation.';
    }

    return this.isEditMotifParcelDelivery()
      ? "Prix par kilomètre utilisé pour calculer automatiquement le prix selon l'adresse de retrait et de dépôt. Le client pourra négocier."
      : 'Prix de départ affiche. Le client pourra négocier avec vous.';
  }

  protected editServicePriceFieldStep(): number {
    return this.isEditMotifParcelDelivery() ? 100 : 500;
  }

  protected motifPriceUnitLabel(motif: ConsultationMotif): string {
    return motif.travelMode === 'TRANSPORT_COLIS' ? 'FCFA/km' : 'FCFA';
  }

  protected readonly calendarDays = computed(() =>
    this.buildCalendarDays(this.calendarCursor(), this.days(), this.blockedCalendarDates()),
  );
  protected readonly blockedCalendarDateLabels = computed(() =>
    Array.from(this.blockedCalendarDates())
      .sort()
      .map((key) => ({
        key,
        label: this.formatBlockedCalendarDate(key),
      })),
  );
  protected readonly monthLabel = computed(() =>
    new Intl.DateTimeFormat('fr-FR', {
      month: 'short',
      year: 'numeric',
    }).format(this.calendarCursor()),
  );
  protected readonly durationProgress = computed(() =>
    this.progressPercent(this.appointmentDuration(), 0, 90),
  );
  protected readonly pauseProgress = computed(() =>
    this.progressPercent(this.appointmentPause(), 0, 60),
  );
  protected readonly appointmentStepMinutes = computed(() =>
    Math.max(5, this.appointmentDuration() + this.appointmentPause()),
  );
  protected readonly weeklyAppointmentCapacity = computed(() =>
    this.days().reduce((total, day) => total + this.dayAppointmentCapacity(day), 0),
  );
  protected readonly availabilityPreviewDays = computed(() => this.buildAvailabilityPreviewDays());
  protected readonly availabilityPreviewTotal = computed(() =>
    this.availabilityPreviewDays().reduce((total, day) => total + day.previews.length, 0),
  );
  protected readonly invoiceReservations = computed(() =>
    this.reservations()
      .filter((reservation) => reservation.statut === 'TERMINEE')
      .sort((left, right) => right.dateHeure.localeCompare(left.dateHeure)),
  );
  protected readonly motifPage = signal(1);
  protected readonly invoicePage = signal(1);
  protected readonly profileListPageSize = 10;
  protected readonly motifTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.motifs().length / this.profileListPageSize)),
  );
  protected readonly motifEffectivePage = computed(() =>
    Math.min(this.motifPage(), this.motifTotalPages()),
  );
  protected readonly paginatedMotifs = computed(() => {
    const start = (this.motifEffectivePage() - 1) * this.profileListPageSize;
    return this.motifs().slice(start, start + this.profileListPageSize);
  });
  protected readonly invoiceTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.invoiceReservations().length / this.profileListPageSize)),
  );
  protected readonly invoiceEffectivePage = computed(() =>
    Math.min(this.invoicePage(), this.invoiceTotalPages()),
  );
  protected readonly paginatedInvoiceReservations = computed(() => {
    const start = (this.invoiceEffectivePage() - 1) * this.profileListPageSize;
    return this.invoiceReservations().slice(start, start + this.profileListPageSize);
  });
  protected readonly activeAvailabilityPreviewDay = computed(() => {
    const days = this.availabilityPreviewDays();
    return (
      days.find((day) => day.key === this.selectedAvailabilityPreviewDayKey()) ??
      days.find((day) => day.previews.length > 0) ??
      days[0]
    );
  });
  protected readonly agendaWeekDays = computed(() => this.buildAgendaWeekDays(this.agendaCursor()));
  protected readonly agendaVisibleDays = computed(() =>
    this.agendaViewMode() === 'day'
      ? this.agendaWeekDays().filter((day) => this.isSameDay(day.date, this.agendaCursor()))
      : this.agendaWeekDays(),
  );
  protected readonly agendaRows = computed(() => this.buildAgendaRows());
  protected readonly agendaEvents = computed(() => this.buildAgendaEvents());
  protected readonly agendaFilteredReservations = computed(() => {
    const startBoundary = this.parsePeriodBoundary(this.agendaPeriodStart(), false);
    const endBoundary = this.parsePeriodBoundary(this.agendaPeriodEnd(), true);
    return this.reservations().filter((reservation) => {
      const at = new Date(reservation.dateHeure);
      return (
        !Number.isNaN(at.getTime()) &&
        (!startBoundary || at >= startBoundary) &&
        (!endBoundary || at <= endBoundary) &&
        this.matchesAgendaFilter(reservation.statut) &&
        (this.agendaTravelFilter() === 'ALL' ||
          this.normalizeTravelModeForSpace(
            reservation.service?.modeDeplacement ?? 'PRESTATAIRE_SE_DEPLACE',
          ) === this.agendaTravelFilter())
      );
    });
  });
  protected readonly agendaMonthDays = computed(() => {
    const cursor = this.agendaCursor();
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = this.startOfWeek(first);
    const reservations = this.agendaFilteredReservations();
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return {
        date,
        inMonth: date.getMonth() === cursor.getMonth(),
        reservations: reservations.filter((item) => this.isSameDay(new Date(item.dateHeure), date)),
      };
    });
  });
  protected readonly agendaYearMonths = computed(() => {
    const cursor = this.agendaCursor();
    const reservations = this.agendaFilteredReservations();
    return Array.from({ length: 12 }, (_, month) => ({
      month,
      label: new Intl.DateTimeFormat('fr-FR', { month: 'long' }).format(
        new Date(cursor.getFullYear(), month, 1),
      ),
      count: reservations.filter((item) => {
        const date = new Date(item.dateHeure);
        return date.getFullYear() === cursor.getFullYear() && date.getMonth() === month;
      }).length,
    }));
  });
  protected readonly agendaUpcoming = computed(() =>
    this.reservations()
      .filter(
        (reservation) =>
          new Date(reservation.dateHeure).getTime() >= Date.now() &&
          !this.isCancelledStatus(reservation.statut),
      )
      .sort(
        (left, right) => new Date(left.dateHeure).getTime() - new Date(right.dateHeure).getTime(),
      )
      .slice(0, 7),
  );
  protected readonly agendaRowHeight = signal(48);
  protected readonly agendaZoomPercent = computed(() =>
    Math.round((this.agendaRowHeight() / 48) * 100),
  );
  protected readonly negotiationMonthOptions = computed(() => {
    const months = new Map<string, Date>();
    for (const negotiation of this.negotiations()) {
      const date = this.negotiationDate(negotiation);
      months.set(this.monthInputValue(date), new Date(date.getFullYear(), date.getMonth(), 1));
    }
    for (const reservation of this.reservations()) {
      const date = new Date(reservation.dateHeure);
      if (!Number.isNaN(date.getTime())) {
        months.set(this.monthInputValue(date), new Date(date.getFullYear(), date.getMonth(), 1));
      }
    }
    if (!months.has(this.negotiationMonth())) {
      const selected = this.parseMonthValue(this.negotiationMonth()) ?? new Date();
      months.set(this.negotiationMonth(), selected);
    }
    return Array.from(months, ([value, date]) => ({
      value,
      label: this.formatMonthLabel(date),
    })).sort((left, right) => right.value.localeCompare(left.value));
  });
  protected readonly negotiationMonthRows = computed(() =>
    this.negotiations().filter(
      (negotiation) =>
        this.monthInputValue(this.negotiationDate(negotiation)) === this.negotiationMonth(),
    ),
  );
  protected readonly negotiationVisibleRows = computed(() =>
    this.negotiationMonthRows().filter((negotiation) => {
      if (negotiation.reservationId) return false;
      const selectedDate = this.selectedNegotiationDate();
      if (selectedDate && this.dateInputValue(this.negotiationDate(negotiation)) !== selectedDate)
        return false;
      const filter = this.negotiationFilter();
      if (filter === 'ALL') return true;
      if (filter === 'PENDING') return negotiation.statut === 'EN_ATTENTE_PRESTATAIRE';
      if (filter === 'WAITING_CLIENT') return negotiation.statut === 'EN_ATTENTE_CLIENT';
      if (filter === 'ACCEPTED') return negotiation.statut === 'ACCEPTEE';
      if (filter === 'CLOSED')
        return negotiation.statut === 'REFUSEE' || negotiation.statut === 'ANNULEE';
      return false;
    }),
  );
  protected readonly negotiationGroups = computed<ProviderNegotiationGroup[]>(() => {
    const groups = new Map<string, NegotiationView[]>();
    for (const negotiation of this.negotiationVisibleRows()) {
      const key = this.dateInputValue(this.negotiationDate(negotiation));
      groups.set(key, [...(groups.get(key) ?? []), negotiation]);
    }
    return Array.from(groups, ([key, items]) => ({
      key,
      label: new Intl.DateTimeFormat('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      })
        .format(this.negotiationDate(items[0]))
        .toUpperCase(),
      items: this.sortNegotiationsByDate(items),
    })).sort((left, right) => right.key.localeCompare(left.key));
  });
  protected readonly negotiationTimelineGroups = computed<ProviderNegotiationTimelineGroup[]>(
    () => {
      const groups = new Map<string, ProviderNegotiationTimelineItem[]>();
      const addItem = (item: ProviderNegotiationTimelineItem) => {
        const key = this.dateInputValue(item.timelineDate);
        groups.set(key, [...(groups.get(key) ?? []), item]);
      };

      for (const negotiation of this.negotiationVisibleRows()) {
        addItem({
          ...negotiation,
          timelineDate: this.negotiationDate(negotiation),
          timelineKind: 'negotiation',
        });
      }

      for (const reservation of this.negotiationReservationVisibleRows()) {
        addItem(this.reservationToNegotiationTimelineItem(reservation));
      }

      return Array.from(groups, ([key, items]) => ({
        key,
        label: new Intl.DateTimeFormat('fr-FR', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })
          .format(items[0].timelineDate)
          .toUpperCase(),
        items: this.sortTimelineByDate(items),
      })).sort((left, right) => right.key.localeCompare(left.key));
    },
  );
  protected readonly negotiationReservationMonthRows = computed(() =>
    this.reservations().filter(
      (reservation) =>
        this.monthInputValue(new Date(reservation.dateHeure)) === this.negotiationMonth(),
    ),
  );
  protected readonly negotiationReservationVisibleRows = computed(() =>
    this.negotiationReservationMonthRows().filter((reservation) => {
      const selectedDate = this.selectedNegotiationDate();
      if (selectedDate && this.dateInputValue(new Date(reservation.dateHeure)) !== selectedDate)
        return false;
      if (this.activeSection() === 'patient-appointments') {
        return (
          this.matchesReservationStatusFilter(
            reservation.statut,
            this.patientReservationFilter(),
          ) &&
          this.matchesPatientReservationSearch(reservation, this.patientReservationSearchQuery())
        );
      }
      const filter = this.negotiationFilter();
      if (filter === 'ALL') return true;
      if (filter === 'CONFIRMED') {
        return (
          reservation.statut === 'CONFIRMEE' ||
          reservation.statut === 'PAYEE_SEQUESTRE' ||
          reservation.statut === 'EN_COURS' ||
          reservation.statut === 'TERMINEE'
        );
      }
      if (filter === 'CLOSED') {
        return (
          reservation.statut === 'ANNULEE' ||
          reservation.statut === 'NO_SHOW' ||
          reservation.statut === 'LITIGE'
        );
      }
      return false;
    }),
  );
  protected readonly negotiationReservationGroups = computed<ProviderReservationGroup[]>(() => {
    const groups = new Map<string, BackendReservation[]>();
    for (const reservation of this.negotiationReservationVisibleRows()) {
      const date = new Date(reservation.dateHeure);
      const key = this.dateInputValue(date);
      groups.set(key, [...(groups.get(key) ?? []), reservation]);
    }
    return Array.from(groups, ([key, items]) => ({
      key,
      label: new Intl.DateTimeFormat('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      })
        .format(new Date(items[0].dateHeure))
        .toUpperCase(),
      items: this.sortReservationsByDate(items),
    })).sort((left, right) => right.key.localeCompare(left.key));
  });
  protected readonly patientReservationTotalPages = computed(() =>
    Math.max(
      1,
      Math.ceil(this.negotiationReservationVisibleRows().length / this.patientListPageSize),
    ),
  );
  protected readonly patientReservationEffectivePage = computed(() =>
    Math.min(this.patientReservationsPage(), this.patientReservationTotalPages()),
  );
  protected readonly paginatedNegotiationReservationGroups = computed<ProviderReservationGroup[]>(
    () => {
      const start = (this.patientReservationEffectivePage() - 1) * this.patientListPageSize;
      const pageItems = this.sortReservationsByDate(this.negotiationReservationVisibleRows()).slice(
        start,
        start + this.patientListPageSize,
      );
      const groups = new Map<string, BackendReservation[]>();
      for (const reservation of pageItems) {
        const key = this.dateInputValue(new Date(reservation.dateHeure));
        groups.set(key, [...(groups.get(key) ?? []), reservation]);
      }
      return Array.from(groups, ([key, items]) => ({
        key,
        label: new Intl.DateTimeFormat('fr-FR', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })
          .format(new Date(items[0].dateHeure))
          .toUpperCase(),
        items,
      }));
    },
  );
  protected readonly negotiationTimelineTotalItems = computed(() =>
    this.negotiationTimelineGroups().reduce((count, group) => count + group.items.length, 0),
  );
  protected readonly negotiationTimelineTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.negotiationTimelineTotalItems() / this.patientListPageSize)),
  );
  protected readonly negotiationListEffectivePage = computed(() =>
    Math.min(this.negotiationListPage(), this.negotiationTimelineTotalPages()),
  );
  protected readonly paginatedNegotiationTimelineGroups = computed<
    ProviderNegotiationTimelineGroup[]
  >(() => {
    const allItems = this.negotiationTimelineGroups().flatMap((group) => group.items);
    const start = (this.negotiationListEffectivePage() - 1) * this.patientListPageSize;
    const pageItems = allItems.slice(start, start + this.patientListPageSize);
    const groups = new Map<string, ProviderNegotiationTimelineItem[]>();
    for (const item of pageItems) {
      const key = this.dateInputValue(item.timelineDate);
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return Array.from(groups, ([key, items]) => ({
      key,
      label: new Intl.DateTimeFormat('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      })
        .format(items[0].timelineDate)
        .toUpperCase(),
      items,
    }));
  });

  private sortNegotiationsByDate(negotiations: NegotiationView[]): NegotiationView[] {
    return [...negotiations].sort((left, right) =>
      this.compareDatesDescending(this.negotiationDate(left), this.negotiationDate(right)),
    );
  }

  private sortReservationsByDate(reservations: BackendReservation[]): BackendReservation[] {
    return [...reservations].sort((left, right) =>
      this.compareDatesDescending(new Date(left.dateHeure), new Date(right.dateHeure)),
    );
  }

  private sortTimelineByDate(
    items: ProviderNegotiationTimelineItem[],
  ): ProviderNegotiationTimelineItem[] {
    return [...items].sort((left, right) =>
      this.compareDatesDescending(left.timelineDate, right.timelineDate),
    );
  }

  private reservationToNegotiationTimelineItem(
    reservation: BackendReservation,
  ): ProviderNegotiationTimelineItem {
    const servicePrice = reservation.prixConvenu ?? reservation.service?.prix ?? 0;
    const reservationDate = new Date(reservation.dateHeure);

    return {
      id: reservation.id,
      clientId: reservation.clientId,
      professionnelId: reservation.professionnelId,
      serviceId: reservation.serviceId,
      statut: reservation.statut as unknown as NegotiationStatus,
      montantInitial: servicePrice,
      montantCourant: servicePrice,
      montantAccepte: servicePrice,
      dernierProposePar: 'CLIENT',
      messageCourant: reservation.notes,
      dateHeureProposee: reservation.dateHeure,
      adresseClientProposee: reservation.adresseClient,
      dureeMinutesProposee: reservation.dureeMinutes,
      reservationId: reservation.id,
      creeLe: reservation.creeLe,
      misAJourLe: reservation.misAJourLe,
      client: reservation.client
        ? {
            id: reservation.client.id,
            nom: reservation.client.nom,
            adresse: reservation.adresseClient,
            urlAvatar: reservation.client.urlAvatar,
          }
        : undefined,
      service: reservation.service
        ? {
            id: reservation.service.id,
            nom: this.requestedReservationServiceName(reservation) ?? reservation.service.nom,
            prix: servicePrice,
          }
        : undefined,
      timelineDate: reservationDate,
      timelineKind: 'reservation',
      timelineReservation: reservation,
    };
  }

  private compareDatesDescending(left: Date, right: Date): number {
    const leftTime = left.getTime();
    const rightTime = right.getTime();
    const leftInvalid = Number.isNaN(leftTime);
    const rightInvalid = Number.isNaN(rightTime);

    if (leftInvalid && rightInvalid) return 0;
    if (leftInvalid) return 1;
    if (rightInvalid) return -1;

    return rightTime - leftTime;
  }

  protected readonly negotiationCalendarDays = computed<ProviderNegotiationCalendarDay[]>(() => {
    const month = this.parseMonthValue(this.negotiationMonth()) ?? new Date();
    const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
    const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const leading = (firstDay.getDay() + 6) % 7;
    const counts = new Map<string, number>();
    for (const negotiation of this.negotiationMonthRows()) {
      const key = this.dateInputValue(this.negotiationDate(negotiation));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const reservation of this.negotiationReservationMonthRows()) {
      const key = this.dateInputValue(new Date(reservation.dateHeure));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from({ length: leading + daysInMonth }, (_, index) => {
      if (index < leading) return { key: `blank-${index}`, day: null, count: 0, dateKey: null };
      const day = index - leading + 1;
      const date = new Date(month.getFullYear(), month.getMonth(), day);
      const key = this.dateInputValue(date);
      return { key, day, count: counts.get(key) ?? 0, dateKey: key };
    });
  });
  protected readonly negotiationAllCount = computed(
    () =>
      this.negotiationMonthRows().filter((negotiation) => !negotiation.reservationId).length +
      this.negotiationReservationMonthRows().length,
  );
  protected readonly negotiationPendingCount = computed(
    () =>
      this.negotiationMonthRows().filter(
        (negotiation) =>
          !negotiation.reservationId && negotiation.statut === 'EN_ATTENTE_PRESTATAIRE',
      ).length,
  );
  protected readonly negotiationWaitingClientCount = computed(
    () =>
      this.negotiationMonthRows().filter(
        (negotiation) => !negotiation.reservationId && negotiation.statut === 'EN_ATTENTE_CLIENT',
      ).length,
  );
  protected readonly negotiationAcceptedCount = computed(
    () =>
      this.negotiationMonthRows().filter(
        (negotiation) => !negotiation.reservationId && negotiation.statut === 'ACCEPTEE',
      ).length,
  );
  protected readonly negotiationConfirmedCount = computed(
    () =>
      this.negotiationReservationMonthRows().filter(
        (reservation) =>
          reservation.statut === 'CONFIRMEE' ||
          reservation.statut === 'PAYEE_SEQUESTRE' ||
          reservation.statut === 'EN_COURS' ||
          reservation.statut === 'TERMINEE',
      ).length,
  );
  protected readonly negotiationClosedCount = computed(
    () =>
      this.negotiationMonthRows().filter(
        (negotiation) =>
          !negotiation.reservationId &&
          (negotiation.statut === 'REFUSEE' || negotiation.statut === 'ANNULEE'),
      ).length +
      this.negotiationReservationMonthRows().filter(
        (reservation) =>
          reservation.statut === 'ANNULEE' ||
          reservation.statut === 'NO_SHOW' ||
          reservation.statut === 'LITIGE',
      ).length,
  );
  protected readonly pageTitle = computed(() => {
    switch (this.activeSection()) {
      case 'profile':
        return 'Profil professionnel';
      case 'availability':
      case 'consultation':
        return this.isProviderSpace() ? 'Disponibilités et services' : 'Motifs et disponibilités';
      case 'negotiations':
        return this.isProviderSpace() ? 'Gestion des clients' : 'Gestion des patients';
      case 'patient-appointments':
        return 'Gestion des patients';
      case 'agenda':
        return 'Agenda des rendez-vous';
      case 'wallet':
        return 'Portefeuille';
    }
  });
  protected readonly pageSubtitle = computed(() => {
    switch (this.activeSection()) {
      case 'profile':
        return 'Complétez votre fiche publique, vos justificatifs KYC et vos réalisations.';
      case 'availability':
      case 'consultation':
        return "Les modifications s'appliquent immédiatement lors de la prise de rendez-vous.";
      case 'negotiations':
        return '';
      case 'patient-appointments':
        return '';
      case 'agenda':
        return '';
      case 'wallet':
        return 'Suivez vos revenus et retirez vos gains via Wave ou Orange Money.';
    }
  });

  ngOnInit(): void {
    this.agendaClockSubscription = timer(0, 30_000).subscribe(() => {
      const now = new Date();
      this.todayDate.set(this.startOfDay(now));
    });
    this.requestsTab.set(this.resolveRequestsTabFromRoute());
    this.activeSection.set(this.resolveSectionFromRoute());
    this.managementTab.set(this.resolveManagementTabFromRoute());
    if (this.isProviderSpace()) {
      this.pharmacyAccessSubscription = forkJoin({
        pharmacy: this.pharmacyOrdersService.getAccess().pipe(
          catchError(() => {
            this.professionalAccessCheckFailed.set(true);
            return of({ isPharmacy: false });
          }),
        ),
        hardware: this.materialOrdersService.getAccess().pipe(
          catchError(() => {
            this.professionalAccessCheckFailed.set(true);
            return of({ isHardwareStore: false });
          }),
        ),
      }).subscribe(({ pharmacy, hardware }) => {
        this.isPharmacyAccount.set(pharmacy.isPharmacy);
        this.isHardwareStoreAccount.set(hardware.isHardwareStore);
        this.professionalAccessLoaded.set(true);
        if (pharmacy.isPharmacy || hardware.isHardwareStore) {
          if (this.activeSection() === 'negotiations') {
            this.setActiveSection('consultation');
          }
          if (this.managementTab() === 'travel') {
            this.selectManagementTab('services');
          }
        }
      });
    }
    this.routeSectionSubscription = this.route.queryParamMap.subscribe(() => {
      this.managementTab.set(this.resolveManagementTabFromRoute());
      if (
        this.managementTab() === 'invoices' &&
        this.professionalProfileId() &&
        !this.invoicesLoaded()
      ) {
        this.refreshReservations();
      }
      this.requestsTab.set(this.resolveRequestsTabFromRoute());
      const section = this.resolveSectionFromRoute();
      if (section === this.activeSection()) return;
      this.activeSection.set(section);
      this.loadSection(section);
    });
    this.loadSchedule();
  }

  ngOnDestroy(): void {
    if (this.agendaNoticeTimeout) clearTimeout(this.agendaNoticeTimeout);
    this.agendaClockSubscription?.unsubscribe();
    this.routeSectionSubscription?.unsubscribe();
    this.pharmacyAccessSubscription?.unsubscribe();
    this.negotiationsRealtimeSubscription?.unsubscribe();
    this.reservationsRealtimeSubscription?.unsubscribe();
    this.professionalRealtimeFallbackSubscription?.unsubscribe();
    this.negotiationsRealtime.stopWatching('PRESTATAIRE');
    this.reservationsRealtime.stopWatching('PRESTATAIRE');
  }

  private resolveSectionFromRoute(): DoctorSpaceSection {
    if (this.router.url.startsWith('/medecine/espace/rdv-patients')) {
      return 'patient-appointments';
    }

    const section = this.route.snapshot.queryParamMap.get('section');
    if (this.isMerchantAccount() && (section === 'negotiations' || !section)) {
      return 'consultation';
    }
    if (section === 'profile') return this.defaultSectionForSpace();
    if (section === 'availability') return 'consultation';
    if (section === 'agenda' && this.isProviderSpace()) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { section: 'negotiations', view: 'agenda' },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      return 'negotiations';
    }
    if (section === 'agenda') {
      void this.router.navigate(['/medecine/espace/rdv-patients'], {
        queryParams: { view: 'agenda' },
        replaceUrl: true,
      });
      return 'patient-appointments';
    }
    if (section === 'patient-appointments' && this.isProviderSpace()) return 'negotiations';
    if (section === 'negotiations' && !this.isProviderSpace()) return 'patient-appointments';
    return DOCTOR_SPACE_SECTIONS.includes(section as DoctorSpaceSection)
      ? (section as DoctorSpaceSection)
      : this.defaultSectionForSpace();
  }

  private resolveRequestsTabFromRoute(): RequestsTab {
    const query = this.route.snapshot.queryParamMap;
    return query.get('section') === 'agenda' || query.get('view') === 'agenda'
      ? 'agenda'
      : 'requests';
  }

  protected selectRequestsTab(tab: RequestsTab): void {
    if (this.requestsTab() === tab) return;
    this.requestsTab.set(tab);
    if (!this.isProviderSpace()) {
      void this.router.navigate(['/medecine/espace/rdv-patients'], {
        queryParams: { view: tab },
        replaceUrl: true,
      });
      return;
    }
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { section: 'negotiations', view: tab },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private resolveManagementTabFromRoute(): ManagementTab {
    const query = this.route.snapshot.queryParamMap;
    const view = query.get('view');
    if (view === 'prescription') return this.isProviderSpace() ? 'services' : view;
    if (view === 'invoices') return this.isProviderSpace() ? view : 'services';
    if (view === 'travel') return this.isMerchantAccount() ? 'services' : view;
    if (view === 'services' || view === 'availability') return view;
    return query.get('section') === 'availability' ? 'availability' : 'services';
  }

  protected selectManagementTab(tab: ManagementTab): void {
    if (tab === 'travel' && this.isMerchantAccount()) return;
    if (this.managementTab() === tab) return;
    this.managementTab.set(tab);
    if (tab === 'invoices') this.reloadInvoices();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { section: 'consultation', view: tab },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private defaultSectionForSpace(): DoctorSpaceSection {
    return this.isProviderSpace() ? 'negotiations' : 'patient-appointments';
  }

  private setActiveSection(section: DoctorSpaceSection): void {
    this.activeSection.set(section);
    if (!this.isProviderSpace() && section === 'patient-appointments') {
      this.router.navigate(['/medecine/espace/rdv-patients'], {
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      return;
    }

    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { section },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected selectAgendaFilter(filter: AgendaFilter): void {
    this.agendaFilter.set(filter);
  }

  protected selectPatientReservationFilter(filter: ReservationStatusFilter): void {
    this.patientReservationFilter.set(filter);
    this.patientReservationsPage.set(1);
  }

  protected setPatientReservationSearch(value: string): void {
    this.patientReservationSearchQuery.set(value);
    this.patientReservationsPage.set(1);
  }

  protected changePatientReservationsPage(page: number): void {
    if (page >= 1 && page <= this.patientReservationTotalPages()) {
      this.patientReservationsPage.set(page);
    }
  }

  protected changeNegotiationListPage(page: number): void {
    if (page >= 1 && page <= this.negotiationTimelineTotalPages()) {
      this.negotiationListPage.set(page);
    }
  }

  protected changeMotifPage(page: number): void {
    if (page >= 1 && page <= this.motifTotalPages()) this.motifPage.set(page);
  }

  protected changeInvoicePage(page: number): void {
    if (page >= 1 && page <= this.invoiceTotalPages()) this.invoicePage.set(page);
  }

  protected reservationFilterLabel(filter: ReservationStatusFilter): string {
    if (filter === 'ALL') return 'Toutes';
    const option = this.patientReservationFilterOptions.find((item) => item.value === filter);
    return option ? reservationStatusLabel(option.status) : 'Réservation';
  }

  protected patientReservationFilterCount(filter: ReservationStatusFilter): number {
    return this.negotiationReservationMonthRows().filter((reservation) =>
      this.matchesReservationStatusFilter(reservation.statut, filter),
    ).length;
  }

  protected clearPatientReservationSearch(): void {
    this.patientReservationSearchQuery.set('');
    this.patientReservationsPage.set(1);
  }

  private matchesPatientReservationSearch(reservation: BackendReservation, query: string): boolean {
    const normalizedQuery = this.normalizePatientSearchText(query);
    if (!normalizedQuery) return true;

    const searchableText = [
      this.negotiationReservationClientName(reservation),
      reservation.client?.numeroTelephone,
      reservation.client?.adresse,
      this.agendaReservationServiceName(reservation),
      reservation.service?.categorie?.nom,
      reservationStatusLabel(reservation.statut),
    ]
      .filter((value): value is string => !!value)
      .map((value) => this.normalizePatientSearchText(value))
      .join(' ');

    return searchableText.includes(normalizedQuery);
  }

  private normalizePatientSearchText(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('fr-FR')
      .trim();
  }

  protected selectAgendaViewMode(mode: AgendaViewMode): void {
    this.agendaViewMode.set(mode);
  }

  protected showAgendaDay(date: Date): void {
    this.agendaCursor.set(this.startOfDay(date));
    this.agendaViewMode.set('day');
  }

  protected showAgendaMonth(month: number): void {
    this.agendaCursor.set(new Date(this.agendaCursor().getFullYear(), month, 1));
    this.agendaViewMode.set('month');
  }

  protected saveProfessionalProfile(): void {
    const payload = {
      companyName: this.profileForm.companyName.trim() || null,
      city: this.profileForm.city.trim() || null,
      bio: this.profileForm.bio.trim() || null,
    };
    const hasContent = !!(payload.companyName || payload.city || payload.bio);

    if (!hasContent) {
      this.feedback.info('Saisissez au moins un nom professionnel, une ville ou une biographie.');
      return;
    }

    const isUpdate = !!this.professionalProfileId();
    const request$ = isUpdate
      ? this.doctorSpaceService.updateMyProfessionalProfile(payload)
      : this.doctorSpaceService.createMyProfessionalProfile(payload);

    this.isProfileSaving.set(true);
    request$.pipe(finalize(() => this.isProfileSaving.set(false))).subscribe({
      next: (profile) => {
        this.professionalProfile.set(profile);
        this.professionalProfileId.set(profile.id);
        this.professionalName.set(profile.utilisateur.nom);
        this.patchProfileForm(profile);
        this.feedback.success(
          isUpdate ? 'Profil professionnel enregistré.' : 'Profil professionnel créé.',
        );
        this.loadSchedule();
      },
      error: (error) =>
        this.feedback.error(getHttpErrorMessage(error, 'Enregistrement du profil impossible.')),
    });
  }

  protected submitProfessionalKyc(): void {
    const idCardUrl = this.kycForm.idCardUrl.trim();
    const idCardUrlVerso = this.kycForm.idCardUrlVerso.trim();
    const frontFile = this.kycFrontFile();
    const backFile = this.kycBackFile();

    if (!this.professionalProfileId()) {
      this.feedback.info('Créez votre profil professionnel avant de soumettre le KYC.');
      return;
    }

    if (!idCardUrl && !frontFile) {
      this.feedback.info('Ajoutez le document recto avant de soumettre le KYC.');
      return;
    }

    this.isKycSubmitting.set(true);
    this.uploadingProfessionalAsset.set(frontFile ? 'kyc-front' : backFile ? 'kyc-back' : null);
    forkJoin({
      front: frontFile ? this.doctorSpaceService.uploadProfessionalAsset(frontFile, 'kyc') : of(null),
      back: backFile ? this.doctorSpaceService.uploadProfessionalAsset(backFile, 'kyc') : of(null),
    })
      .pipe(
        switchMap(({ front, back }) =>
          this.doctorSpaceService.submitMyKyc({
            idCardUrl: publicAssetUrl(front?.fileUrl ?? idCardUrl) ?? front?.fileUrl ?? idCardUrl,
            ...((back?.fileUrl ?? idCardUrlVerso)
              ? {
                  idCardUrlVerso:
                    publicAssetUrl(back?.fileUrl ?? idCardUrlVerso) ??
                    back?.fileUrl ??
                    idCardUrlVerso,
                }
              : {}),
          }),
        ),
        finalize(() => {
          this.isKycSubmitting.set(false);
          this.uploadingProfessionalAsset.set(null);
        }),
      )
      .subscribe({
        next: (profile) => {
          this.professionalProfile.set(profile);
          this.patchProfileForm(profile);
          this.kycForm.idCardUrl = '';
          this.kycForm.idCardUrlVerso = '';
          this.kycFileNames.idCardUrl = '';
          this.kycFileNames.idCardUrlVerso = '';
          this.kycFrontFile.set(null);
          this.kycBackFile.set(null);
          this.kycFrontPreview.set(null);
          this.kycBackPreview.set(null);
          this.feedback.success('Dossier KYC soumis pour vérification.');
        },
        error: (error) =>
          this.feedback.error(getHttpErrorMessage(error, 'Soumission KYC impossible.')),
      });
  }

  protected selectProfessionalAsset(event: Event, target: ProfessionalUploadTarget): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    if (!file) return;

    if (!this.isValidProfessionalAsset(file, target)) {
      input.value = '';
      return;
    }

    const preview = this.toLocalUploadPreview(file);
    if (target === 'kyc-front') {
      this.kycFrontFile.set(file);
      this.kycFileNames.idCardUrl = file.name;
      this.kycFrontPreview.set(preview);
      this.kycForm.idCardUrl = '';
    } else if (target === 'kyc-back') {
      this.kycBackFile.set(file);
      this.kycFileNames.idCardUrlVerso = file.name;
      this.kycBackPreview.set(preview);
      this.kycForm.idCardUrlVerso = '';
    } else if (target === 'portfolio') {
      this.portfolioFile.set(file);
      this.portfolioFileName.set(file.name);
      this.portfolioPreview.set(preview);
      this.portfolioForm.imageUrl = '';
    } else if (target === 'service-image') {
      this.serviceImageFile.set(file);
      this.serviceImageFileName.set(file.name);
      this.serviceImagePreview.set(preview);
      this.motifForm.imageUrl = '';
    } else {
      this.serviceEditImageFile.set(file);
      this.serviceEditImageFileName.set(file.name);
      this.serviceEditImagePreview.set(preview);
      this.motifEditForm.imageUrl = '';
    }
  }

  protected addPortfolioItem(): void {
    const title = this.portfolioForm.title.trim();
    const description = this.portfolioForm.description.trim();
    const imageUrl = this.portfolioForm.imageUrl.trim();
    const file = this.portfolioFile();

    if (!this.professionalProfileId()) {
      this.feedback.info('Créez votre profil professionnel avant d’ajouter un portfolio.');
      return;
    }

    if (!title || (!imageUrl && !file)) {
      this.feedback.info('Saisissez le titre, puis sélectionnez une image pour le portfolio.');
      return;
    }

    this.isPortfolioSaving.set(true);
    this.uploadingProfessionalAsset.set(file ? 'portfolio' : null);
    const upload$ = file
      ? this.doctorSpaceService.uploadProfessionalAsset(file)
      : of(null as ProfessionalUploadView | null);
    upload$
      .pipe(
        switchMap((uploaded) =>
          this.doctorSpaceService.createPortfolioItem({
            title,
            imageUrl:
              publicAssetUrl(uploaded?.imageUrl || uploaded?.fileUrl || imageUrl) ??
              uploaded?.imageUrl ??
              uploaded?.fileUrl ??
              imageUrl,
            description: description || null,
          }),
        ),
        finalize(() => {
          this.isPortfolioSaving.set(false);
          this.uploadingProfessionalAsset.set(null);
        }),
      )
      .subscribe({
        next: (item) => {
          this.portfolioItems.update((items) => [
            { ...item, urlImage: publicAssetUrl(item.urlImage) ?? item.urlImage },
            ...items,
          ]);
          this.portfolioForm.title = '';
          this.portfolioForm.description = '';
          this.portfolioForm.imageUrl = '';
          this.portfolioFileName.set('');
          this.portfolioPreview.set(null);
          this.portfolioFile.set(null);
          this.feedback.success('Élément du portfolio ajouté.');
        },
        error: (error) =>
          this.feedback.error(getHttpErrorMessage(error, 'Ajout du portfolio impossible.')),
      });
  }

  protected deletePortfolioItem(item: BackendProfessionalPortfolioItem): void {
    this.isPortfolioSaving.set(true);
    this.doctorSpaceService
      .deletePortfolioItem(item.id)
      .pipe(finalize(() => this.isPortfolioSaving.set(false)))
      .subscribe({
        next: () => {
          this.portfolioItems.update((items) => items.filter((current) => current.id !== item.id));
          this.feedback.success('Élément du portfolio supprimé.');
        },
        error: (error) =>
          this.feedback.error(getHttpErrorMessage(error, 'Suppression du portfolio impossible.')),
      });
  }

  protected selectNegotiationFilter(filter: ProviderNegotiationFilter): void {
    this.negotiationFilter.set(filter);
    this.negotiationListPage.set(1);
  }

  protected selectNegotiationCalendarDay(day: ProviderNegotiationCalendarDay): void {
    if (!day.dateKey) return;
    this.selectedNegotiationDate.update((selected) =>
      selected === day.dateKey ? null : day.dateKey,
    );
    this.negotiationListPage.set(1);
  }

  protected updateNegotiationMonth(value: string): void {
    this.negotiationMonth.set(value);
    this.selectedNegotiationDate.set(null);
    this.patientReservationsPage.set(1);
    this.negotiationListPage.set(1);
  }

  protected shiftNegotiationMonth(direction: -1 | 1): void {
    const month = this.parseMonthValue(this.negotiationMonth()) ?? new Date();
    month.setMonth(month.getMonth() + direction);
    this.negotiationMonth.set(this.monthInputValue(month));
    this.selectedNegotiationDate.set(null);
    this.patientReservationsPage.set(1);
    this.negotiationListPage.set(1);
  }

  protected openNegotiation(negotiation: NegotiationView): void {
    if (negotiation.reservationId) {
      this.openReservationDetail(negotiation.reservationId);
      return;
    }

    this.router.navigate(['/services', negotiation.professionnelId, 'proposition'], {
      queryParams: {
        negotiationId: negotiation.id,
        serviceId: negotiation.serviceId,
        mode: 'prestataire',
        returnUrl: this.router.url,
      },
    });
  }

  protected negotiationStatusLabel(status: NegotiationStatus | AppointmentStatus): string {
    return this.isNegotiationReservationStatus(status)
      ? reservationStatusLabel(status)
      : sharedNegotiationStatusLabel(status);
  }

  protected negotiationStatusIcon(status: NegotiationStatus | AppointmentStatus): string | null {
    return this.isNegotiationReservationStatus(status)
      ? reservationStatusIcon(status)
      : sharedNegotiationStatusIcon(status);
  }

  private isNegotiationReservationStatus(
    status: NegotiationStatus | AppointmentStatus,
  ): status is AppointmentStatus {
    return (
      status === 'CONFIRMEE' ||
      status === 'PAYEE_SEQUESTRE' ||
      status === 'EN_COURS' ||
      status === 'TERMINEE' ||
      status === 'ANNULEE' ||
      status === 'NO_SHOW' ||
      status === 'LITIGE'
    );
  }

  protected negotiationTone(negotiation: NegotiationView): string {
    if (this.isTimelineReservation(negotiation))
      return this.negotiationReservationTone(negotiation.statut as AppointmentStatus);
    if (isNegotiationInProgressStatus(negotiation.statut)) return 'rejected';
    if (negotiation.statut === 'ACCEPTEE') return 'accepted';
    if (negotiation.statut === 'CONVERTIE_EN_RESERVATION') return 'confirmed';
    if (negotiation.statut === 'REFUSEE') return 'cancelled';
    return 'cancelled';
  }

  protected negotiationClientName(negotiation: NegotiationView): string {
    return negotiation.client?.nom || `Client ${negotiation.clientId.slice(0, 6).toUpperCase()}`;
  }

  protected negotiationInitials(negotiation: NegotiationView): string {
    return this.initialsForName(this.negotiationClientName(negotiation));
  }

  protected negotiationDateValue(negotiation: NegotiationView): Date {
    return this.negotiationDate(negotiation);
  }

  protected negotiationLocation(negotiation: NegotiationView): string {
    return negotiation.adresseClientProposee || negotiation.client?.adresse || 'Lieu à confirmer';
  }

  protected isTeleconsultationReservation(reservation: BackendReservation): boolean {
    return reservation.typeConsultation === 'TELECONSULTATION';
  }

  protected reservationLocationLabel(reservation: BackendReservation): string {
    return this.isTeleconsultationReservation(reservation)
      ? 'Téléconsultation vidéo'
      : reservation.adresseClient || reservation.client?.adresse || 'Adresse non renseignée';
  }

  protected negotiationPhoneHref(negotiation: NegotiationView): string | null {
    const reservation = this.timelineReservationFor(negotiation);
    if (reservation) return this.negotiationReservationPhoneHref(reservation);

    const phone = (
      negotiation.client as { numeroTelephone?: string } | undefined
    )?.numeroTelephone?.trim();
    return phone ? `tel:${phone.replace(/\s+/g, '')}` : null;
  }

  protected isClosedNegotiation(negotiation: NegotiationView): boolean {
    if (this.isTimelineReservation(negotiation)) return false;
    return negotiation.statut === 'REFUSEE' || negotiation.statut === 'ANNULEE';
  }

  protected negotiationCardTitle(negotiation: NegotiationView): string {
    if (this.isClosedNegotiation(negotiation)) {
      return 'Prix proposé';
    }

    return (
      this.requestedNegotiationServiceName(negotiation) || negotiation.service?.nom || 'Service'
    );
  }

  protected negotiationAmountValue(negotiation: NegotiationView): number {
    return (
      negotiation.montantAccepte || negotiation.montantCourant || negotiation.montantInitial || 0
    );
  }

  protected negotiationMessageQueryParams(negotiation: NegotiationView): Record<string, string> {
    const reservation = this.timelineReservationFor(negotiation);
    if (reservation) return this.negotiationReservationMessageQueryParams(reservation);

    return {
      negotiationId: negotiation.id,
      professionalId: negotiation.professionnelId,
      returnUrl: this.router.url,
    };
  }

  private isTimelineReservation(negotiation: NegotiationView): boolean {
    return (negotiation as Partial<ProviderNegotiationTimelineItem>).timelineKind === 'reservation';
  }

  private timelineReservationFor(negotiation: NegotiationView): BackendReservation | null {
    return (negotiation as Partial<ProviderNegotiationTimelineItem>).timelineReservation ?? null;
  }

  protected openNegotiationReservation(reservation: BackendReservation): void {
    this.openReservationDetail(reservation.id);
  }

  protected negotiationReservationClientName(reservation: BackendReservation): string {
    return reservation.client?.nom || `Client ${reservation.clientId.slice(0, 6).toUpperCase()}`;
  }

  protected negotiationReservationInitials(reservation: BackendReservation): string {
    return this.initialsForName(this.negotiationReservationClientName(reservation));
  }

  protected negotiationReservationPhoneHref(reservation: BackendReservation): string | null {
    const phone = reservation.client?.numeroTelephone?.trim();
    return phone ? `tel:${phone.replace(/\s+/g, '')}` : null;
  }

  protected negotiationReservationMessageQueryParams(
    reservation: BackendReservation,
  ): Record<string, string> {
    return {
      reservationId: reservation.id,
      returnUrl: this.router.url,
    };
  }

  protected formatPatientInitials(name: string): string {
    return this.initialsForName(name);
  }

  protected negotiationReservationStatusLabel(status: AppointmentStatus): string {
    return this.agendaReservationStatusLabel(status);
  }

  protected negotiationReservationTone(status: AppointmentStatus): string {
    if (status === 'TERMINEE') return 'done';
    const tone = reservationStatusTone(status);
    if (tone === 'blue') return 'active';
    if (tone === 'green') return 'confirmed';
    if (status === 'ANNULEE' || status === 'NO_SHOW') return 'cancelled';
    if (status === 'LITIGE') return 'rejected';
    return 'cancelled';
  }

  protected walletBalance(): number {
    return this.wallet()?.availableBalance ?? 0;
  }

  protected walletTotalBalance(): number {
    return this.wallet()?.totalCollected ?? this.walletBalance() + this.walletPendingEscrowTotal();
  }

  protected walletMonthlyRevenue(): number {
    return this.wallet()?.monthlyRevenue.amount ?? 0;
  }

  protected walletMonthlyChangeLabel(): string {
    const change = this.wallet()?.monthlyRevenue.changePercent ?? 0;
    const sign = change > 0 ? '+' : '';
    return `${sign}${change} % vs mois précédent`;
  }

  protected walletMonthlyChangePercent(): number {
    return this.wallet()?.monthlyRevenue.changePercent ?? 0;
  }

  protected walletConsultationCount(): number {
    return this.wallet()?.monthlyRevenue.consultationCount ?? 0;
  }

  protected walletTeleconsultationCount(): number {
    return this.wallet()?.monthlyRevenue.teleconsultationCount ?? 0;
  }

  protected walletRefundedCancellationCount(): number {
    return this.wallet()?.monthlyRevenue.refundedCancellationCount ?? 0;
  }

  protected walletTransactions(): DoctorWalletTransaction[] {
    return this.wallet()?.transactions ?? [];
  }

  protected setWalletSearchFromEvent(event: Event): void {
    this.walletSearchQuery.set((event.target as HTMLInputElement).value);
    this.walletTransactionsPage.set(1);
  }

  protected setWalletTransactionFilterFromEvent(event: Event): void {
    this.walletTransactionFilter.set(
      (event.target as HTMLSelectElement).value as WalletTransactionFilter,
    );
    this.walletTransactionsPage.set(1);
  }

  protected changeWalletTransactionsPage(page: number): void {
    if (page >= 1 && page <= this.walletTransactionTotalPages()) {
      this.walletTransactionsPage.set(page);
    }
  }

  protected changeWalletEscrowPage(page: number): void {
    if (page >= 1 && page <= this.walletEscrowTotalPages()) {
      this.walletEscrowPage.set(page);
    }
  }

  protected walletTransactionStatusLabel(status: DoctorWalletTransaction['status']): string {
    return status === 'EN_ATTENTE' ? 'En attente' : 'Terminée';
  }

  private normalizeWalletSearch(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase()
      .trim();
  }

  protected walletPendingEscrow(): DoctorWalletPendingEscrow[] {
    return this.wallet()?.pendingEscrow ?? [];
  }

  protected walletPendingEscrowTotal(): number {
    return this.walletPendingEscrow().reduce(
      (total, escrow) => total + Number(escrow.netAmount || escrow.amount || 0),
      0,
    );
  }

  protected escrowReleaseStatusLabel(escrow: DoctorWalletPendingEscrow): string {
    if (escrow.reservationStatus === 'TERMINEE') return 'Prêt à libérer';
    if (escrow.reservationStatus === 'LITIGE') return 'Bloqué par un litige';
    if (escrow.reservationStatus === 'ANNULEE') return 'Annulé ou remboursable';
    return 'Bloqué jusqu’à la fin de la prestation';
  }

  protected canRequestEscrowRelease(escrow: DoctorWalletPendingEscrow): boolean {
    return escrow.canRequestRelease && this.releasingEscrowId() !== escrow.paymentId;
  }

  protected requestEscrowRelease(escrow: DoctorWalletPendingEscrow): void {
    if (!this.canRequestEscrowRelease(escrow)) {
      return;
    }

    this.releasingEscrowId.set(escrow.paymentId);
    this.doctorSpaceService
      .releaseEscrow(escrow.paymentId)
      .pipe(finalize(() => this.releasingEscrowId.set(null)))
      .subscribe({
        next: () => {
          this.feedback.success('Fonds libérés dans votre portefeuille.');
          this.refreshWallet();
        },
        error: (error) =>
          this.feedback.error(getHttpErrorMessage(error, 'Impossible de libérer ces fonds.')),
      });
  }

  protected openWithdrawalModal(): void {
    const balance = Math.floor(this.walletBalance());
    this.withdrawalForm.amount = balance >= 2000 ? Math.min(balance, 50000) : 0;
    this.isWithdrawalModalOpen.set(true);
  }

  protected closeWithdrawalModal(): void {
    if (this.isSaving()) return;
    this.isWithdrawalModalOpen.set(false);
  }

  protected selectWithdrawalMethod(method: WithdrawalMethodOption): void {
    if (!method.enabled || method.id === 'BANK_TRANSFER') return;
    this.withdrawalForm.method = method.id;
  }

  protected requestWalletWithdrawal(): void {
    const amount = Number(this.withdrawalForm.amount);
    if (!Number.isFinite(amount) || amount < 2000) {
      this.feedback.info('Le montant minimum de retrait est de 2000 FCFA.');
      return;
    }

    if (amount > this.walletBalance()) {
      this.feedback.info('Le montant dépasse le solde disponible.');
      return;
    }

    this.isSaving.set(true);
    this.doctorSpaceService
      .requestWithdrawal({
        amount,
        method: this.withdrawalForm.method,
      })
      .pipe(
        switchMap(() => this.doctorSpaceService.getWallet()),
        finalize(() => this.isSaving.set(false)),
      )
      .subscribe({
        next: (wallet) => {
          this.wallet.set(wallet);
          this.withdrawalForm.amount = 0;
          this.isWithdrawalModalOpen.set(false);
          this.feedback.success('Retrait demande avec succès.');
        },
        error: (error) => this.feedback.error(getHttpErrorMessage(error, 'Retrait impossible.')),
      });
  }

  protected zoomAgendaIn(): void {
    this.agendaRowHeight.update((height) => Math.min(66, height + 3));
  }

  protected zoomAgendaOut(): void {
    this.agendaRowHeight.update((height) => Math.max(36, height - 3));
  }

  protected openAgendaReservation(event: AgendaEvent): void {
    this.openAgendaReservationById(event.id);
  }

  protected selectAgendaTravelFilter(value: AgendaTravelFilter): void {
    if (!this.isProviderSpace() && value === 'TRANSPORT_COLIS') {
      this.agendaTravelFilter.set('ALL');
      return;
    }
    this.agendaTravelFilter.set(value);
  }

  protected canRescheduleAgendaReservation(reservation: BackendReservation): boolean {
    return this.agendaMoveUnavailableReason(reservation) === null;
  }

  private agendaMoveUnavailableReason(reservation: BackendReservation | undefined): string | null {
    if (!reservation) return 'Ce rendez-vous est introuvable. Actualisez l’agenda et réessayez.';
    const scheduledAt = new Date(reservation.dateHeure).getTime();
    if (Number.isNaN(scheduledAt))
      return 'La date de ce rendez-vous est invalide. Actualisez l’agenda et réessayez.';
    switch (reservation.statut) {
      case 'CONFIRMEE':
      case 'PAYEE_SEQUESTRE':
        return scheduledAt > Date.now()
          ? null
          : 'La date de ce rendez-vous est passée : il ne peut plus être déplacé.';
      case 'EN_COURS':
        return 'Ce rendez-vous a déjà commencé : il ne peut plus être déplacé.';
      case 'TERMINEE':
        return 'Ce rendez-vous est terminé : il ne peut plus être déplacé.';
      case 'ANNULEE':
        return 'Ce rendez-vous a été annulé : il ne peut plus être déplacé.';
      case 'NO_SHOW':
        return 'Ce rendez-vous est marqué comme non honoré : il ne peut plus être déplacé.';
      case 'LITIGE':
        return 'Ce rendez-vous est en litige : il ne peut plus être déplacé.';
      default:
        return 'Ce rendez-vous ne peut pas être déplacé dans son état actuel.';
    }
  }

  private showAgendaNotice(tone: 'info' | 'success' | 'error', message: string): void {
    this.dismissAgendaNotice();
    const notice = { tone, message };
    this.agendaNotice.set(notice);
    this.agendaNoticeTimeout = setTimeout(() => {
      if (this.agendaNotice() === notice) this.agendaNotice.set(null);
      this.agendaNoticeTimeout = null;
    }, 30_000);
  }

  protected dismissAgendaNotice(): void {
    if (this.agendaNoticeTimeout) clearTimeout(this.agendaNoticeTimeout);
    this.agendaNoticeTimeout = null;
    this.agendaNotice.set(null);
  }

  protected agendaMoveHint(event: AgendaEvent): string {
    return event.canMove
      ? 'Glissez vers un autre créneau pour reprogrammer'
      : (this.agendaMoveUnavailableReason(
          this.reservations().find((item) => item.id === event.id),
        ) ?? '');
  }

  protected agendaEventTooltip(event: AgendaEvent): string {
    return [
      `${event.timeLabel} · ${event.statusLabel}`,
      event.title,
      event.clientLabel,
      `${event.price.toLocaleString('fr-FR')} FCFA`,
      this.agendaMoveHint(event),
    ].join('\n');
  }

  protected startAgendaDrag(event: DragEvent, reservationId: string): void {
    const reservation = this.reservations().find((item) => item.id === reservationId);
    if (!reservation || !this.canRescheduleAgendaReservation(reservation)) {
      event.preventDefault();
      this.showAgendaNotice(
        'error',
        this.agendaMoveUnavailableReason(reservation) ?? 'Ce rendez-vous ne peut pas être déplacé.',
      );
      return;
    }
    this.draggedAgendaReservationId = reservationId;
    event.dataTransfer?.setData('text/plain', reservationId);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    this.showAgendaNotice(
      'info',
      'Rendez-vous sélectionné : déposez-le sur un autre jour et un autre horaire, puis confirmez le changement.',
    );
  }

  protected endAgendaDrag(): void {
    this.draggedAgendaReservationId = null;
    this.clearAgendaDropHighlight();
  }

  protected allowAgendaDrop(event: DragEvent): void {
    if (!this.draggedAgendaReservationId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const cell = (event.target as HTMLElement).closest(
      '.doctor-space__agenda-cell',
    ) as HTMLElement | null;
    if (!cell) {
      this.clearAgendaDropHighlight();
      return;
    }
    if (cell !== this.highlightedAgendaDropCell) {
      this.clearAgendaDropHighlight();
      cell.classList.add('doctor-space__agenda-cell--drop-target');
      this.highlightedAgendaDropCell = cell;
    }
  }

  protected clearAgendaDropHighlight(): void {
    this.highlightedAgendaDropCell?.classList.remove('doctor-space__agenda-cell--drop-target');
    this.highlightedAgendaDropCell = null;
  }

  protected dropAgendaReservation(event: DragEvent): void {
    event.preventDefault();
    this.clearAgendaDropHighlight();
    const id = this.draggedAgendaReservationId || event.dataTransfer?.getData('text/plain');
    this.draggedAgendaReservationId = null;
    if (!id) return;
    const grid = event.currentTarget as HTMLElement;
    const bounds = grid.getBoundingClientRect();
    const slot = resolveAgendaDropSlot({
      clientX: event.clientX,
      clientY: event.clientY,
      gridLeft: bounds.left,
      gridTop: bounds.top,
      scrollLeft: grid.scrollLeft,
      scrollWidth: grid.scrollWidth,
      dayCount: this.agendaVisibleDays().length,
      rowCount: this.agendaRows().length,
      rowHeight: this.agendaRowHeight(),
    });
    if (!slot) {
      this.showAgendaNotice(
        'error',
        'Déposez le rendez-vous dans une case du calendrier, à droite de la colonne des heures.',
      );
      return;
    }
    const day = this.agendaVisibleDays()[slot.dayIndex];
    const row = this.agendaRows()[slot.rowIndex];
    if (!day || !row) return;
    const [hours, minutes] = row.split(':').map(Number);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return;
    const target = new Date(day.date);
    target.setHours(hours, minutes, 0, 0);
    this.prepareAgendaMove(id, target);
  }

  protected allowAgendaMonthDrop(event: DragEvent): void {
    if (!this.draggedAgendaReservationId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const day = event.currentTarget as HTMLElement;
    if (day !== this.highlightedAgendaDropCell) {
      this.clearAgendaDropHighlight();
      day.classList.add('doctor-space__agenda-cell--drop-target');
      this.highlightedAgendaDropCell = day;
    }
  }

  protected dropAgendaReservationOnMonth(event: DragEvent, date: Date): void {
    event.preventDefault();
    this.clearAgendaDropHighlight();
    const id = this.draggedAgendaReservationId || event.dataTransfer?.getData('text/plain');
    this.draggedAgendaReservationId = null;
    const reservation = this.reservations().find((item) => item.id === id);
    if (!reservation) return;
    const original = new Date(reservation.dateHeure);
    const target = new Date(date);
    target.setHours(original.getHours(), original.getMinutes(), 0, 0);
    this.prepareAgendaMove(reservation.id, target);
  }

  protected prepareAgendaMove(id: string, target: Date): void {
    const reservation = this.reservations().find((item) => item.id === id);
    if (!reservation || !this.canRescheduleAgendaReservation(reservation)) {
      this.showAgendaNotice(
        'error',
        this.agendaMoveUnavailableReason(reservation) ??
          'Ce rendez-vous ne peut plus être déplacé.',
      );
      return;
    }
    if (target.getTime() <= Date.now() || Number.isNaN(target.getTime())) {
      this.showAgendaNotice(
        'error',
        'Choisissez un créneau futur : un rendez-vous ne peut pas être déplacé dans le passé.',
      );
      return;
    }
    if (target.getTime() === new Date(reservation.dateHeure).getTime()) {
      this.showAgendaNotice(
        'info',
        'Le rendez-vous est déjà prévu à cet horaire. Déposez-le sur un autre créneau.',
      );
      return;
    }
    this.agendaPendingMove.set({ id, newDateTime: this.localAgendaDateTime(target) });
    this.showAgendaNotice(
      'info',
      'Nouveau créneau sélectionné. Vérifiez la date et confirmez pour notifier le client.',
    );
  }

  protected openAgendaReschedule(reservation: BackendReservation): void {
    const unavailableReason = this.agendaMoveUnavailableReason(reservation);
    if (unavailableReason) {
      this.showAgendaNotice('error', unavailableReason);
      return;
    }
    this.agendaPendingMove.set({
      id: reservation.id,
      newDateTime: this.localAgendaDateTime(new Date(reservation.dateHeure)),
    });
  }

  protected updateAgendaMoveDateTime(value: string): void {
    this.agendaPendingMove.update((move) => (move ? { ...move, newDateTime: value } : null));
  }

  protected cancelAgendaMove(): void {
    if (!this.isAgendaRescheduling()) this.agendaPendingMove.set(null);
  }

  protected confirmAgendaMove(): void {
    const move = this.agendaPendingMove();
    if (!move || this.isAgendaRescheduling()) return;
    const target = new Date(move.newDateTime);
    if (Number.isNaN(target.getTime()) || target.getTime() <= Date.now()) {
      this.showAgendaNotice('error', 'La nouvelle date doit être dans le futur.');
      return;
    }
    const current = this.reservations().find((item) => item.id === move.id);
    if (!current || !this.canRescheduleAgendaReservation(current)) {
      this.showAgendaNotice(
        'error',
        this.agendaMoveUnavailableReason(current) ??
          'Ce rendez-vous ne peut plus être déplacé. Actualisez l’agenda et réessayez.',
      );
      return;
    }
    if (target.getTime() === new Date(current.dateHeure).getTime()) {
      this.showAgendaNotice(
        'error',
        'Choisissez un autre créneau : la date et l’heure sont inchangées.',
      );
      return;
    }
    if (this.agendaMoveConflict()) {
      this.showAgendaNotice(
        'error',
        'Ce créneau chevauche un autre rendez-vous. Choisissez un horaire libre.',
      );
      return;
    }
    if (this.agendaMoveOutsideAvailability()) {
      this.showAgendaNotice(
        'error',
        'Ce jour ou cet horaire est hors des disponibilités du professionnel. Choisissez un autre créneau.',
      );
      return;
    }
    this.showAgendaNotice('info', 'Enregistrement du nouveau créneau en cours…');
    this.isAgendaRescheduling.set(true);
    this.doctorSpaceService
      .rescheduleReservation(move.id, target.toISOString())
      .pipe(finalize(() => this.isAgendaRescheduling.set(false)))
      .subscribe({
        next: (updated) => {
          this.mergeReservation(updated);
          if (this.selectedAgendaReservation()?.id === updated.id) {
            this.selectedAgendaReservation.set(updated);
          }
          this.agendaCursor.set(this.startOfDay(new Date(updated.dateHeure)));
          this.agendaPendingMove.set(null);
          this.showAgendaNotice(
            'success',
            'Rendez-vous reprogrammé. La personne concernée a été notifiée.',
          );
        },
        error: (error: unknown) => {
          const message = getHttpErrorMessage(
            error,
            'Ce créneau est indisponible ou ne peut pas être réservé.',
          );
          this.feedback.error(message);
          this.showAgendaNotice('error', message);
        },
      });
  }

  private localAgendaDateTime(date: Date): string {
    const pad = (value: number) => value.toString().padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  protected openReservationDetail(reservationId: string): void {
    this.router.navigate(['/appointments', reservationId], {
      queryParams: { mode: 'prestataire', returnUrl: this.router.url },
    });
  }

  protected openAgendaReservationById(reservationId: string): void {
    const cachedReservation = this.reservations().find((item) => item.id === reservationId) ?? null;
    this.isAgendaReservationLoading.set(true);
    this.agendaReservationError.set(null);
    this.selectedAgendaReservation.set(cachedReservation);
    this.agendaCancelForm.reason = '';
    this.agendaCancelForm.details = '';
    this.isAgendaCancelExpanded.set(false);

    this.doctorSpaceService
      .getReservationById(reservationId)
      .pipe(finalize(() => this.isAgendaReservationLoading.set(false)))
      .subscribe({
        next: (reservation) => {
          if (this.selectedAgendaReservation()?.id === reservationId || !cachedReservation) {
            this.selectedAgendaReservation.set(reservation);
          }
          this.mergeReservation(reservation);
        },
        error: (error: unknown) => {
          this.agendaReservationError.set(
            getHttpErrorMessage(error, 'Impossible de charger le détail de cette réservation.'),
          );
        },
      });
  }

  protected closeAgendaReservation(): void {
    if (this.isAgendaReservationCancelling()) return;
    this.selectedAgendaReservation.set(null);
    this.agendaReservationError.set(null);
    this.agendaCancelForm.reason = '';
    this.agendaCancelForm.details = '';
    this.isAgendaCancelExpanded.set(false);
  }

  protected canCancelAgendaReservation(reservation: BackendReservation): boolean {
    return this.agendaCancelUnavailableReason(reservation) === null;
  }

  protected agendaCancelUnavailableReason(reservation: BackendReservation): string | null {
    if (this.isCancelledStatus(reservation.statut))
      return 'Ce rendez-vous est déjà annulé ou marqué comme non honoré.';
    if (reservation.statut === 'TERMINEE')
      return 'Ce rendez-vous est terminé et ne peut plus être annulé.';
    if (reservation.statut === 'LITIGE')
      return 'Ce rendez-vous est en litige et ne peut pas être annulé ici.';
    return null;
  }

  protected openAgendaCancel(reservation: BackendReservation): void {
    const unavailableReason = this.agendaCancelUnavailableReason(reservation);
    if (unavailableReason) {
      this.showAgendaNotice('error', unavailableReason);
      return;
    }
    this.selectedAgendaReservation.set(reservation);
    this.agendaCancelForm.reason = 'Indisponibilité du prestataire';
    this.agendaCancelForm.details = '';
    this.agendaReservationError.set(null);
    this.isAgendaCancelExpanded.set(true);
    this.showAgendaNotice(
      'info',
      'Choisissez un motif et confirmez. Si le rendez-vous est payé, son remboursement sera demandé automatiquement.',
    );
  }

  protected cancelAgendaReservation(reservation: BackendReservation): void {
    if (!this.canCancelAgendaReservation(reservation) || this.isAgendaReservationCancelling()) {
      const reason = this.agendaCancelUnavailableReason(reservation);
      if (reason) this.showAgendaNotice('error', reason);
      return;
    }

    const selectedReason = this.agendaCancelForm.reason.trim();
    const details = this.agendaCancelForm.details.trim();
    const reason =
      selectedReason === 'Autre'
        ? details || 'Autre motif indiqué par le professionnel'
        : [selectedReason || 'Indisponibilité du prestataire', details].filter(Boolean).join(' — ');
    this.isAgendaReservationCancelling.set(true);
    this.agendaReservationError.set(null);
    this.showAgendaNotice(
      'info',
      'Annulation en cours… Le remboursement sera vérifié si le rendez-vous est payé.',
    );

    this.doctorSpaceService
      .cancelReservation(reservation.id, reason)
      .pipe(finalize(() => this.isAgendaReservationCancelling.set(false)))
      .subscribe({
        next: (updated) => {
          this.mergeReservation(updated);
          this.selectedAgendaReservation.set(updated);
          this.agendaCancelForm.reason = '';
          this.agendaCancelForm.details = '';
          this.isAgendaCancelExpanded.set(false);
          const successMessage =
            reservation.statut === 'PAYEE_SEQUESTRE' || reservation.statut === 'EN_COURS'
              ? 'Rendez-vous annulé. Le remboursement a été accepté par le prestataire de paiement et la personne concernée a été notifiée. Le délai de crédit dépend de sa banque.'
              : 'Rendez-vous annulé. La personne concernée a été notifiée.';
          this.showAgendaNotice('success', successMessage);
        },
        error: (error: unknown) => {
          const message = getHttpErrorMessage(error, 'Impossible d’annuler le rendez-vous.');
          this.agendaReservationError.set(message);
          this.showAgendaNotice('error', message);
        },
      });
  }

  protected agendaReservationStatusLabel(status: AppointmentStatus): string {
    return reservationStatusLabel(status);
  }

  protected agendaReservationDateLabel(reservation: BackendReservation): string {
    const date = new Date(reservation.dateHeure);
    if (Number.isNaN(date.getTime())) return 'Date non renseignée';
    return new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  protected agendaReservationEndTimeLabel(reservation: BackendReservation): string {
    const date = new Date(reservation.dateHeure);
    if (Number.isNaN(date.getTime())) return '--:--';
    const end = new Date(date.getTime() + reservation.dureeMinutes * 60 * 1000);
    return this.formatAgendaTime(end);
  }

  protected agendaReservationPrice(reservation: BackendReservation): number {
    return Number(reservation.prixConvenu ?? reservation.service?.prix ?? 0);
  }

  protected agendaTravelModeLabel(reservation: BackendReservation): string {
    switch (
      this.normalizeTravelModeForSpace(
        reservation.service?.modeDeplacement ?? 'PRESTATAIRE_SE_DEPLACE',
      )
    ) {
      case 'CLIENT_SE_DEPLACE':
        return 'Client se déplace';
      default:
        return 'Prestataire se déplace';
    }
  }

  protected agendaTravelModeIcon(mode: ServiceTravelMode | null | undefined): string {
    const visibleMode = this.normalizeTravelModeForSpace(mode ?? 'PRESTATAIRE_SE_DEPLACE');
    return this.travelModeOptions.find((option) => option.value === visibleMode)?.icon ?? 'wrench';
  }

  protected agendaClientInitials(reservation: BackendReservation): string {
    return userInitials(this.clientLabel(reservation), 'CL');
  }

  protected agendaParcelNoteValue(reservation: BackendReservation, key: string): string | null {
    const notes = reservation.notes;
    if (!notes) return null;
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(
      `${escapedKey}\\s*[:=-]\\s*(.*?)(?=\\.\\s+(?:Expediteur|Depart colis|Destinataire|Arrivee destinataire|Colis\\s+\\d+|Note livraison|Distance estimee|Tarif kilometrique|Prix calcule)\\s*[:(]|$)`,
      'i',
    );
    return notes.match(pattern)?.[1]?.trim().replace(/\.$/, '') || null;
  }

  protected agendaParcelSummary(reservation: BackendReservation): string | null {
    const parcels = Array.from(
      reservation.notes?.matchAll(/Colis\s+\d+\s*\(([^)]*)\):\s*([^.]*)/gi) ?? [],
    ).map((match) => `${match[2].trim()} (${match[1].trim()})`);
    return parcels.length ? parcels.join(' · ') : null;
  }

  protected agendaReservationNotes(reservation: BackendReservation): string | null {
    const notes = reservation.notes?.trim();
    if (!notes) return null;

    if (this.isProviderSpace() && reservation.service?.modeDeplacement === 'TRANSPORT_COLIS') {
      const deliveryNote = this.agendaParcelNoteValue(reservation, 'Note livraison');
      if (!deliveryNote || /^Frais de livraison déjà inclus\b/i.test(deliveryNote)) return null;
      return deliveryNote;
    }

    return notes;
  }

  protected agendaReservationServiceName(reservation: BackendReservation): string {
    return this.requestedReservationServiceName(reservation) ?? 'Service non renseigné';
  }

  private requestedReservationServiceName(reservation: BackendReservation): string | null {
    const match = reservation.notes?.match(
      /(?:^|\s)Motif reserve:\s*(.+?)\.\s*(?:R[ée]servation cr[ée][ée]e|$)/i,
    );
    return match?.[1]?.trim().replace(/\s+/g, ' ') || reservation.service?.nom || null;
  }

  private requestedNegotiationServiceName(negotiation: NegotiationView): string | null {
    const messages = [
      negotiation.messageCourant,
      ...(negotiation.propositions ?? [])
        .slice()
        .reverse()
        .map((offer) => offer.message),
    ];
    for (const message of messages) {
      const match = message?.match(/(?:^|\s)Service:\s*(.+?)\.\s*(?:Proposition de prix:|$)/i);
      const name = match?.[1]?.trim().replace(/\s+/g, ' ');
      if (name) return name;
    }
    return null;
  }

  protected agendaReservationCategoryName(reservation: BackendReservation): string {
    return reservation.service?.categorie?.nom ?? 'Catégorie non renseignée';
  }

  protected isAgendaDayActive(date: Date): boolean {
    return this.isSameDay(date, this.agendaCursor());
  }

  protected isSameAgendaDay(left: Date, right: Date): boolean {
    return this.isSameDay(left, right);
  }

  protected updateAgendaPeriodStart(value: string): void {
    this.agendaPeriodStart.set(value);
    const selectedDate = this.parsePeriodBoundary(value, false);
    if (selectedDate) this.agendaCursor.set(this.startOfDay(selectedDate));
  }

  protected updateAgendaPeriodEnd(value: string): void {
    this.agendaPeriodEnd.set(value);
    if (!this.agendaPeriodStart()) {
      const selectedDate = this.parsePeriodBoundary(value, false);
      if (selectedDate) this.agendaCursor.set(this.startOfDay(selectedDate));
    }
  }

  protected toggleDay(day: DaySchedule): void {
    if (this.isSaving()) return;
    const hasSlots = day.slots.length > 0;
    if (hasSlots) {
      this.disableDay(day);
      return;
    }

    this.createDefaultSlots(day.dayOfWeek);
  }

  protected addSlot(day: DaySchedule): void {
    if (this.isSaving()) return;
    const nextSlot = this.getNextSlot(day.slots);
    this.createSlot(day.dayOfWeek, nextSlot.startTime, nextSlot.endTime);
  }

  protected removeSlot(day: DaySchedule, slot: AvailabilitySlot): void {
    if (this.isSaving()) return;
    if (!slot.id) {
      this.days.update((days) =>
        days.map((item) =>
          item.dayOfWeek === day.dayOfWeek
            ? { ...item, slots: item.slots.filter((candidate) => candidate !== slot) }
            : item,
        ),
      );
      return;
    }

    this.isSaving.set(true);
    this.doctorSpaceService
      .deleteAvailability(slot.id)
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: () => {
          this.applyAvailabilities(
            this.days().flatMap((item) =>
              item.slots
                .filter((candidate) => candidate.id && candidate.id !== slot.id)
                .map((candidate) =>
                  this.toAvailability(
                    item.dayOfWeek,
                    candidate.id!,
                    candidate.startTime,
                    candidate.endTime,
                  ),
                ),
            ),
          );
          this.feedback.success('Disponibilité supprimée.');
        },
        error: (error) =>
          this.feedback.error(getHttpErrorMessage(error, 'Suppression impossible.')),
      });
  }

  protected saveSlot(day: DaySchedule, slot: AvailabilitySlot): void {
    if (this.isSaving() || !this.isValidSlot(slot)) return;

    if (!slot.id) {
      this.createSlot(day.dayOfWeek, slot.startTime, slot.endTime);
      return;
    }

    this.isSaving.set(true);
    this.doctorSpaceService
      .updateAvailability(slot.id, {
        dayOfWeek: day.dayOfWeek,
        startTime: slot.startTime,
        endTime: slot.endTime,
      })
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: () => {
          this.feedback.success('Horaire mis à jour.');
          this.refreshAvailabilities();
        },
        error: (error) => {
          this.feedback.error(getHttpErrorMessage(error, 'Mise à jour impossible.'));
          this.refreshAvailabilities();
        },
      });
  }

  protected trackDay(_index: number, day: DaySchedule): number {
    return day.dayOfWeek;
  }

  protected trackSlot(_index: number, slot: AvailabilitySlot): string {
    return slot.id ?? `${slot.startTime}-${slot.endTime}`;
  }

  protected trackAgendaDay(_index: number, day: AgendaDay): string {
    return day.date.toISOString();
  }

  protected trackAgendaRow(_index: number, row: string): string {
    return row;
  }

  protected trackAgendaEvent(_index: number, event: AgendaEvent): string {
    return event.id;
  }

  protected updateAppointmentDuration(value: string | number): void {
    const duration = this.normalizeMinutes(value, 0, 90);
    this.appointmentDuration.set(duration);
    this.motifForm.durationMinutes = duration;
  }

  protected updateAppointmentPause(value: string | number): void {
    this.appointmentPause.set(this.normalizeMinutes(value, 0, 60));
  }

  protected selectTravelMode(mode: ServiceTravelMode): void {
    if (!this.isProviderSpace() && mode === 'TRANSPORT_COLIS') {
      this.selectedTravelMode.set('PRESTATAIRE_SE_DEPLACE');
      return;
    }

    this.selectedTravelMode.set(mode);
    if (mode === 'TRANSPORT_COLIS' && this.motifForm.price === 10000) {
      this.motifForm.price = 500;
    }
  }

  protected updateInterventionAddress(address: string): void {
    this.interventionAddress.set(address);
  }

  protected resolveInterventionAddress(selection: ServiceProposalMapAddressSelection): void {
    this.interventionAddress.set(selection.address);
    this.interventionCoordinate.set(selection.coordinate);
  }

  protected setInterventionMapExpanded(expanded: boolean): void {
    this.isInterventionMapExpanded.set(expanded);
  }

  protected selectVehicleType(vehicleType: ProfessionalVehicleType): void {
    this.selectedVehicleType.set(vehicleType);
  }

  protected saveTravelMode(): void {
    const selectedMode = this.selectedTravelMode();
    const mode =
      !this.isProviderSpace() && selectedMode === 'TRANSPORT_COLIS'
        ? 'PRESTATAIRE_SE_DEPLACE'
        : selectedMode;
    const motifs = this.motifs().filter((motif) => motif.travelMode !== mode);
    const mustSaveInterventionLocation = mode === 'CLIENT_SE_DEPLACE';
    const interventionAddress = this.interventionAddress().trim();
    const interventionCoordinate = this.interventionCoordinate();

    if (mustSaveInterventionLocation && !this.professionalProfileId()) {
      this.feedback.info('Créez votre profil professionnel avant de définir cette adresse.');
      return;
    }

    if (mustSaveInterventionLocation && (!interventionAddress || !interventionCoordinate)) {
      this.feedback.info("Sélectionnez l'adresse d'intervention directement sur la carte.");
      return;
    }

    if (motifs.length === 0 && !mustSaveInterventionLocation && !this.professionalProfileId()) {
      this.feedback.success('Mode de déplacement enregistré.');
      return;
    }

    const shouldSaveVehicleType = mode === 'TRANSPORT_COLIS';
    const profileUpdatePayload: {
      city?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      vehicleType?: ProfessionalVehicleType;
    } = {};

    if (shouldSaveVehicleType) {
      profileUpdatePayload.vehicleType = this.selectedVehicleType();
    }

    if (mustSaveInterventionLocation) {
      profileUpdatePayload.city = interventionAddress;
      profileUpdatePayload.latitude = interventionCoordinate?.latitude ?? null;
      profileUpdatePayload.longitude = interventionCoordinate?.longitude ?? null;
    }

    const profileUpdate$: Observable<BackendProfessionalProfile | null> =
      this.professionalProfileId() && Object.keys(profileUpdatePayload).length > 0
        ? this.doctorSpaceService.updateMyProfessionalProfile(profileUpdatePayload)
        : of(null);

    this.isSaving.set(true);
    profileUpdate$
      .pipe(
        switchMap((profile: BackendProfessionalProfile | null) => {
          if (profile) {
            this.professionalProfile.set(profile);
            this.professionalProfileId.set(profile.id);
            this.professionalName.set(profile.utilisateur.nom);
            this.patchProfileForm(profile);
          }

          return motifs.length > 0
            ? forkJoin(
                motifs.map((motif) =>
                  this.doctorSpaceService.updateService(motif.id, { travelMode: mode }),
                ),
              )
            : of([]);
        }),
        finalize(() => this.isSaving.set(false)),
      )
      .subscribe({
        next: () => {
          this.feedback.success(
            mustSaveInterventionLocation
              ? "Mode et adresse d'intervention mis à jour."
              : shouldSaveVehicleType
                ? 'Mode de déplacement et véhicule mis à jour.'
                : 'Mode de déplacement mis à jour.',
          );
          if (motifs.length > 0) {
            this.refreshServices();
          }
        },
        error: (error: unknown) =>
          this.feedback.error(
            getHttpErrorMessage(error, 'Mise à jour du mode de déplacement impossible.'),
          ),
      });
  }

  private isAddMotifParcelDelivery(): boolean {
    return this.isProviderSpace() && this.selectedTravelMode() === 'TRANSPORT_COLIS';
  }

  private isEditMotifParcelDelivery(): boolean {
    return this.isProviderSpace() && this.motifEditForm.travelMode === 'TRANSPORT_COLIS';
  }

  protected persistAppointmentSettings(): void {
    this.syncMotifDurationsWithAppointmentDuration();
  }

  protected dayAppointmentCapacity(day: DaySchedule): number {
    if (!day.enabled) return 0;
    return day.slots.reduce((total, slot) => total + this.availabilitySlotCapacity(slot), 0);
  }

  protected availabilitySlotCapacity(slot: AvailabilitySlot): number {
    return this.buildAppointmentSlotPreviews(slot).length;
  }

  protected availabilitySlotPreviews(slot: AvailabilitySlot): AppointmentSlotPreview[] {
    return this.buildAppointmentSlotPreviews(slot).slice(0, 6);
  }

  protected dayAppointmentPreviews(day: DaySchedule): AppointmentSlotPreview[] {
    if (!day.enabled) return [];
    return day.slots.flatMap((slot) => this.buildAppointmentSlotPreviews(slot));
  }

  protected remainingAvailabilitySlotCount(slot: AvailabilitySlot): number {
    return Math.max(
      0,
      this.availabilitySlotCapacity(slot) - this.availabilitySlotPreviews(slot).length,
    );
  }

  protected timeOptionsFor(...currentValues: string[]): string[] {
    const step = Math.max(5, this.appointmentStepMinutes());
    const options = new Set<string>();
    for (let minutes = 0; minutes < 24 * 60; minutes += step) {
      options.add(this.minutesToTime(minutes));
    }

    currentValues
      .filter((value) => /^\d{2}:\d{2}$/.test(value))
      .forEach((value) => options.add(value));

    return Array.from(options).sort(
      (left, right) => this.timeToMinutes(left) - this.timeToMinutes(right),
    );
  }

  protected selectAvailabilityPreviewDay(day: AvailabilityPreviewDay): void {
    this.selectedAvailabilityPreviewDayKey.set(day.key);
  }

  protected selectAvailablePreview(
    day: AvailabilityPreviewDay,
    preview: AppointmentSlotPreview,
  ): void {
    this.selectedAvailabilityPreviewKey.set(this.availabilityPreviewKey(day, preview));
  }

  protected isAvailablePreviewSelected(
    day: AvailabilityPreviewDay,
    preview: AppointmentSlotPreview,
  ): boolean {
    return this.selectedAvailabilityPreviewKey() === this.availabilityPreviewKey(day, preview);
  }

  protected previousYear(): void {
    this.shiftCalendar(-12);
  }

  protected previousMonth(): void {
    this.shiftCalendar(-1);
  }

  protected nextMonth(): void {
    this.shiftCalendar(1);
  }

  protected nextYear(): void {
    this.shiftCalendar(12);
  }

  protected selectCalendarDay(day: CalendarDay): void {
    if (!day.date || day.isOutside) return;
    this.toggleBlockedCalendarDate(this.dateKey(day.date));
  }

  protected removeBlockedCalendarDate(key: string): void {
    this.blockedCalendarDates.update((dates) => {
      const next = new Set(dates);
      next.delete(key);
      return next;
    });
  }

  protected openMotifCreateModal(): void {
    this.resetMotifForm();
    this.isMotifCreateModalOpen.set(true);
  }

  protected closeMotifCreateModal(): void {
    if (this.isSaving()) return;
    this.isMotifCreateModalOpen.set(false);
    this.resetMotifForm();
  }

  protected addMotif(): void {
    const categoryId = this.motifForm.categoryId || this.resolveMotifCategoryId();
    const durationMinutes = this.appointmentDuration();
    const price = Number(this.motifForm.price);
    const name = this.motifForm.name.trim();
    const imageUrl = this.motifForm.imageUrl.trim();
    const imageFile = this.serviceImageFile();

    if (!categoryId) {
      this.feedback.info('Sélectionnez une catégorie avant d’enregistrer ce service.');
      return;
    }
    if (!name || price <= 0) {
      this.feedback.info('Saisissez un nom et un tarif valides.');
      return;
    }

    this.isSaving.set(true);
    this.uploadingProfessionalAsset.set(imageFile ? 'service-image' : null);

    const upload$ = imageFile
      ? this.doctorSpaceService.uploadProfessionalAsset(imageFile)
      : of(null as ProfessionalUploadView | null);

    upload$
      .pipe(
        switchMap((uploaded) =>
          this.doctorSpaceService.createService({
            categoryId,
            name,
            description: this.buildServiceDescription(name),
            imageUrl: this.resolveUploadedServiceImageUrl(uploaded, imageUrl),
            price,
            priceType: this.defaultServicePriceType(),
            travelMode: this.selectedTravelMode(),
            durationMinutes,
            pauseMinutes: this.appointmentPause(),
            isRequired: this.motifForm.isRequired,
            teleconsultationEnabled:
              !this.isProviderSpace() && this.motifForm.teleconsultationEnabled,
          }),
        ),
        finalize(() => {
          this.isSaving.set(false);
          this.uploadingProfessionalAsset.set(null);
        }),
      )
      .subscribe({
        next: () => {
          this.feedback.success('Motif ajouté.');
          this.isMotifCreateModalOpen.set(false);
          this.resetMotifForm();
          this.refreshServices();
        },
        error: (error) =>
          this.feedback.error(getHttpErrorMessage(error, 'Création du motif impossible.')),
      });
  }

  protected editMotif(motif: ConsultationMotif): void {
    this.editingMotifId.set(motif.id);
    this.editingMotif.set(motif);
    this.motifEditForm.categoryId = motif.categoryId;
    this.motifEditForm.name = motif.name;
    this.motifEditForm.imageUrl = motif.imageUrl ?? '';
    this.serviceEditImagePreview.set(
      motif.imageUrl
        ? {
            url: motif.imageUrl,
            name: motif.name,
            mimeType: 'image/*',
            isImage: true,
            isLocal: false,
          }
        : null,
    );
    this.serviceEditImageFileName.set(motif.imageUrl ? 'Image actuelle' : '');
    this.serviceEditImageFile.set(null);
    this.motifEditForm.durationMinutes = motif.durationMinutes;
    this.motifEditForm.price = motif.price;
    this.motifEditForm.isRequired = motif.isRequired;
    this.motifEditForm.teleconsultationEnabled = motif.teleconsultationEnabled;
    this.motifEditForm.travelMode = motif.travelMode;
  }

  protected closeMotifEditModal(): void {
    this.editingMotifId.set(null);
    this.editingMotif.set(null);
    this.resetMotifEditForm();
  }

  protected saveEditedMotif(): void {
    const editingMotifId = this.editingMotifId();
    const categoryId = this.motifEditForm.categoryId || this.resolveMotifCategoryId();
    const durationMinutes = this.appointmentDuration();
    const price = Number(this.motifEditForm.price);
    const name = this.motifEditForm.name.trim();
    const imageUrl = this.motifEditForm.imageUrl.trim();
    const imageFile = this.serviceEditImageFile();

    if (!editingMotifId || !categoryId) {
      this.feedback.info('Sélectionnez un service valide avant de modifier.');
      return;
    }
    if (!name || price <= 0) {
      this.feedback.info('Saisissez un nom et un tarif valides.');
      return;
    }

    this.isSaving.set(true);
    this.uploadingProfessionalAsset.set(imageFile ? 'service-edit-image' : null);
    const upload$ = imageFile
      ? this.doctorSpaceService.uploadProfessionalAsset(imageFile)
      : of(null as ProfessionalUploadView | null);

    upload$
      .pipe(
        switchMap((uploaded) =>
          this.doctorSpaceService.updateService(editingMotifId, {
            name,
            description: this.buildServiceDescription(name),
            imageUrl: this.resolveUploadedServiceImageUrl(uploaded, imageUrl),
            price,
            priceType: this.defaultServicePriceType(),
            travelMode: this.motifEditForm.travelMode,
            durationMinutes,
            pauseMinutes: this.appointmentPause(),
            isRequired: this.motifEditForm.isRequired,
            teleconsultationEnabled:
              !this.isProviderSpace() && this.motifEditForm.teleconsultationEnabled,
          }),
        ),
        finalize(() => {
          this.isSaving.set(false);
          this.uploadingProfessionalAsset.set(null);
        }),
      )
      .subscribe({
        next: () => {
          this.feedback.success('Motif mis à jour.');
          this.closeMotifEditModal();
          this.refreshServices();
        },
        error: (error) =>
          this.feedback.error(getHttpErrorMessage(error, 'Mise à jour du motif impossible.')),
      });
  }

  protected resetMotifForm(): void {
    this.editingMotifId.set(null);
    this.editingMotif.set(null);
    this.motifForm.categoryId = '';
    this.motifForm.name = '';
    this.motifForm.imageUrl = '';
    this.motifForm.durationMinutes = this.appointmentDuration();
    this.motifForm.price = this.selectedTravelMode() === 'TRANSPORT_COLIS' ? 500 : 10000;
    this.motifForm.isRequired = true;
    this.motifForm.teleconsultationEnabled = false;
    this.serviceImageFileName.set('');
    this.serviceImagePreview.set(null);
    this.serviceImageFile.set(null);
  }

  private resetMotifEditForm(): void {
    this.motifEditForm.categoryId = '';
    this.motifEditForm.name = '';
    this.motifEditForm.imageUrl = '';
    this.motifEditForm.durationMinutes = this.appointmentDuration();
    this.motifEditForm.price = this.selectedTravelMode() === 'TRANSPORT_COLIS' ? 500 : 10000;
    this.motifEditForm.isRequired = true;
    this.motifEditForm.teleconsultationEnabled = false;
    this.motifEditForm.travelMode = this.selectedTravelMode();
    this.serviceEditImageFileName.set('');
    this.serviceEditImagePreview.set(null);
    this.serviceEditImageFile.set(null);
  }

  protected toggleMotifRequired(motif: ConsultationMotif): void {
    this.isSaving.set(true);
    this.doctorSpaceService
      .updateService(motif.id, { isRequired: !motif.isRequired })
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: () => this.refreshServices(),
        error: (error) =>
          this.feedback.error(getHttpErrorMessage(error, 'Mise à jour impossible.')),
      });
  }

  protected deleteMotif(motif: ConsultationMotif): void {
    this.isSaving.set(true);
    this.doctorSpaceService
      .deleteService(motif.id)
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: () => {
          this.feedback.success('Motif supprimé.');
          this.refreshServices();
        },
        error: (error) =>
          this.feedback.error(getHttpErrorMessage(error, 'Suppression du motif impossible.')),
      });
  }

  private loadSchedule(): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    const initialSection = this.activeSection();
    const canLoadSectionWithoutProfile =
      initialSection !== 'profile' && initialSection !== 'consultation';

    forkJoin({
      profile: this.doctorSpaceService
        .getMyProfile()
        .pipe(catchError(() => of(null as BackendProfessionalProfile | null))),
      data: canLoadSectionWithoutProfile
        ? this.sectionLoader.load(initialSection, null, this.isProviderSpace())
        : of(null as DoctorSpaceSectionData | null),
    })
      .pipe(
        switchMap(({ profile, data }) => {
          this.professionalProfile.set(profile);
          this.professionalProfileId.set(profile?.id ?? null);
          this.professionalName.set(profile?.utilisateur.nom ?? 'Mon espace professionnel');
          this.patchProfileForm(profile);
          if (!profile) {
            this.setActiveSection('profile');
          }

          if (data || !profile) {
            return of(data ?? ({} as DoctorSpaceSectionData));
          }

          return this.sectionLoader.load(this.activeSection(), profile, this.isProviderSpace());
        }),
        catchError((error) => {
          this.errorMessage.set(
            getHttpErrorMessage(error, "Impossible de charger l'espace prestataire."),
          );
          return of({} as DoctorSpaceSectionData);
        }),
        finalize(() => this.isLoading.set(false)),
      )
      .subscribe((data) => {
        this.applySectionData(data);
        this.loadedSections.add(this.activeSection());
        this.ensureActiveSectionIsAvailable();
        this.startNegotiationRealtime();
        this.startReservationRealtime();
        this.startProfessionalRealtimeFallback();
        if (this.managementTab() === 'invoices' && !this.invoicesLoaded()) {
          this.refreshReservations();
        }
      });
  }

  private loadSection(section: DoctorSpaceSection): void {
    const profile = this.professionalProfile();
    if (!profile || this.loadedSections.has(section)) return;

    this.isLoading.set(true);
    this.sectionLoader
      .load(section, profile, this.isProviderSpace())
      .pipe(finalize(() => this.isLoading.set(false)))
      .subscribe((data) => {
        this.applySectionData(data);
        this.loadedSections.add(section);
      });
  }

  private applySectionData(data: DoctorSpaceSectionData): void {
    if (data.availabilities) this.applyAvailabilities(data.availabilities);
    if (data.services) this.applyServices(data.services);
    if (data.categories) this.categories.set(data.categories);
    if (data.reservations) {
      this.reservations.set(data.reservations);
    }
    if (data.negotiations) this.negotiations.set(data.negotiations);
    if (data.wallet !== undefined) this.wallet.set(data.wallet);
    if (data.portfolio) this.portfolioItems.set(data.portfolio);
  }

  private ensureActiveSectionIsAvailable(): void {
    const section = this.activeSection();
    if (section !== 'profile' && !this.professionalProfileId()) {
      this.setActiveSection('profile');
      return;
    }
  }

  private refreshAvailabilities(): void {
    const profileId = this.professionalProfileId();
    if (!profileId) {
      this.loadSchedule();
      return;
    }

    this.doctorSpaceService.listMyAvailabilities().subscribe({
      next: (availabilities) => this.applyAvailabilities(availabilities),
      error: (error) =>
        this.feedback.error(getHttpErrorMessage(error, 'Synchronisation impossible.')),
    });
  }

  private patchProfileForm(profile: BackendProfessionalProfile | null): void {
    this.profileForm.companyName = profile?.nomEntreprise ?? '';
    this.profileForm.city = profile?.ville ?? '';
    this.profileForm.bio = profile?.biographie ?? '';
    this.selectedVehicleType.set(profile?.typeVehicule ?? 'VOITURE');
    this.interventionAddress.set(profile?.ville ?? '');
    this.interventionCoordinate.set(
      typeof profile?.latitude === 'number' && typeof profile?.longitude === 'number'
        ? {
            latitude: profile.latitude,
            longitude: profile.longitude,
          }
        : null,
    );
  }

  private toLocalUploadPreview(file: File): UploadPreview {
    return {
      url: URL.createObjectURL(file),
      name: file.name,
      mimeType: file.type,
      isImage: file.type.startsWith('image/'),
      isLocal: true,
    };
  }

  private isValidProfessionalAsset(file: File, target: ProfessionalUploadTarget): boolean {
    const allowedTypes =
      target === 'portfolio' || target === 'service-image' || target === 'service-edit-image'
        ? ['image/png', 'image/jpeg', 'image/webp']
        : ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    const maxSizeMb =
      target === 'portfolio' || target === 'service-image' || target === 'service-edit-image'
        ? 5
        : 8;

    if (!allowedTypes.includes(file.type)) {
      this.feedback.info(
        target === 'portfolio' || target === 'service-image' || target === 'service-edit-image'
          ? 'Choisissez une image PNG, JPG ou WEBP.'
          : 'Choisissez une image PNG, JPG, WEBP ou un PDF pour le KYC.',
      );
      return false;
    }

    if (file.size > maxSizeMb * 1024 * 1024) {
      this.feedback.info(`Le fichier ne doit pas dépasser ${maxSizeMb} Mo.`);
      return false;
    }

    return true;
  }

  private resolveUploadedServiceImageUrl(
    uploaded: ProfessionalUploadView | null,
    fallbackUrl: string,
  ): string | null {
    const rawUrl = uploaded?.imageUrl || uploaded?.fileUrl || fallbackUrl;
    return (publicAssetUrl(rawUrl) ?? rawUrl) || null;
  }

  private refreshServices(): void {
    const profileId = this.professionalProfileId();
    if (!profileId) return;

    this.doctorSpaceService.listMyServices().subscribe({
      next: (services) => this.applyServices(services),
      error: (error) =>
        this.feedback.error(getHttpErrorMessage(error, 'Synchronisation des motifs impossible.')),
    });
  }

  private refreshNegotiations(forceRefresh = false): void {
    if (!this.professionalProfileId() || !this.isProviderSpace()) return;

    this.proposalService.listMyPriceProposals('PRESTATAIRE', forceRefresh).subscribe({
      next: (negotiations) => this.negotiations.set(negotiations),
      error: (error) =>
        this.feedback.error(
          getHttpErrorMessage(error, 'Impossible de charger les négociations clients.'),
        ),
    });
  }

  protected reloadInvoices(): void {
    this.invoicesLoaded.set(false);
    this.invoicesError.set(null);
    this.refreshReservations();
  }

  protected openInvoiceReservation(reservationId: string): void {
    this.openReservationDetail(reservationId);
  }

  private refreshReservations(showErrors = true): void {
    if (!this.professionalProfileId()) return;
    if (this.isReservationsRefreshInProgress) return;

    this.isReservationsRefreshInProgress = true;
    this.doctorSpaceService
      .listMyReservations()
      .pipe(
        finalize(() => {
          this.isReservationsRefreshInProgress = false;
        }),
      )
      .subscribe({
        next: (reservations) => {
          this.reservations.set(reservations);
          this.invoicesLoaded.set(true);
          this.invoicesError.set(null);
        },
        error: (error) => {
          if (this.managementTab() === 'invoices') {
            this.invoicesError.set(
              getHttpErrorMessage(error, 'Impossible de charger les factures.'),
            );
          }
          if (showErrors) {
            this.feedback.error(
              getHttpErrorMessage(error, 'Impossible de charger les rendez-vous.'),
            );
          }
        },
      });
  }

  private startReservationRealtime(): void {
    if (!this.professionalProfileId() || this.reservationsRealtimeSubscription) {
      return;
    }

    this.reservationsRealtimeSubscription = this.reservationsRealtime
      .watchMyReservations('PRESTATAIRE')
      .subscribe((event) => {
        if (event.reservation) {
          this.upsertReservation(event.reservation);
        }
        this.refreshReservations();
      });
  }

  private startProfessionalRealtimeFallback(): void {
    if (!this.professionalProfileId() || this.professionalRealtimeFallbackSubscription) {
      return;
    }

    this.professionalRealtimeFallbackSubscription = timer(2500, 2500).subscribe(() => {
      const section = this.activeSection();
      if (section === 'negotiations') {
        this.refreshNegotiations(true);
      }
      if (
        section === 'patient-appointments' ||
        section === 'negotiations' ||
        section === 'agenda'
      ) {
        this.refreshReservations(false);
      }
    });
  }

  private startNegotiationRealtime(): void {
    if (
      !this.professionalProfileId() ||
      !this.isProviderSpace() ||
      this.negotiationsRealtimeSubscription
    ) {
      return;
    }

    this.negotiationsRealtimeSubscription = this.negotiationsRealtime
      .watchMyNegotiations('PRESTATAIRE')
      .subscribe((event) => {
        if (event.negotiation) {
          this.upsertNegotiation(event.negotiation);
        }
        this.refreshNegotiations(true);
      });
  }

  private upsertNegotiation(negotiation: NegotiationView): void {
    this.negotiations.update((negotiations) => {
      const exists = negotiations.some((item) => item.id === negotiation.id);
      return exists
        ? negotiations.map((item) => (item.id === negotiation.id ? negotiation : item))
        : [negotiation, ...negotiations];
    });
  }

  private upsertReservation(reservation: BackendReservation): void {
    this.reservations.update((reservations) => {
      const exists = reservations.some((item) => item.id === reservation.id);
      const next = exists
        ? reservations.map((item) => (item.id === reservation.id ? reservation : item))
        : [reservation, ...reservations];
      return next;
    });
  }

  private refreshWallet(): void {
    if (!this.professionalProfileId()) return;

    this.doctorSpaceService
      .getWallet()
      .pipe(catchError(() => of(null as DoctorWalletView | null)))
      .subscribe((wallet) => this.wallet.set(wallet));
  }

  private syncMotifDurationsWithAppointmentDuration(): void {
    const durationMinutes = this.appointmentDuration();
    const pauseMinutes = this.appointmentPause();
    const motifsToSync = this.motifs().filter(
      (motif) => motif.durationMinutes !== durationMinutes || motif.pauseMinutes !== pauseMinutes,
    );
    if (motifsToSync.length === 0) return;

    this.isSaving.set(true);
    forkJoin(
      motifsToSync.map((motif) =>
        this.doctorSpaceService.updateService(motif.id, { durationMinutes, pauseMinutes }),
      ),
    )
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: () => {
          this.motifs.update((motifs) =>
            motifs.map((motif) => ({ ...motif, durationMinutes, pauseMinutes })),
          );
          this.feedback.success('Paramètres des rendez-vous synchronisés avec les motifs.');
        },
        error: (error) =>
          this.feedback.error(
            getHttpErrorMessage(error, 'Synchronisation de la durée impossible.'),
          ),
      });
  }

  private mergeReservation(updated: BackendReservation): void {
    this.reservations.update((reservations) => {
      const exists = reservations.some((reservation) => reservation.id === updated.id);
      if (!exists) return [...reservations, updated];
      return reservations.map((reservation) =>
        reservation.id === updated.id ? updated : reservation,
      );
    });
  }

  private buildAgendaRows(): string[] {
    const rows: string[] = [];
    const slotMinutes = 30;
    const { minMinutes, maxMinutes } = this.agendaTimeBounds();

    for (let minutes = minMinutes; minutes < maxMinutes; minutes += slotMinutes) {
      const hour = Math.floor(minutes / 60);
      const minute = minutes % 60;
      rows.push(`${hour}:${minute.toString().padStart(2, '0')}`);
    }

    return rows;
  }

  private agendaTimeBounds(): { minMinutes: number; maxMinutes: number } {
    const weekDays = this.agendaVisibleDays();
    const startBoundary = this.parsePeriodBoundary(this.agendaPeriodStart(), false);
    const endBoundary = this.parsePeriodBoundary(this.agendaPeriodEnd(), true);
    let minMinutes = 7 * 60;
    let maxMinutes = 21 * 60;

    for (const reservation of this.reservations()) {
      const scheduledAt = new Date(reservation.dateHeure);
      if (Number.isNaN(scheduledAt.getTime())) continue;
      if (startBoundary && scheduledAt < startBoundary) continue;
      if (endBoundary && scheduledAt > endBoundary) continue;
      if (!this.matchesAgendaFilter(reservation.statut)) continue;
      if (!weekDays.some((day) => this.isSameDay(day.date, scheduledAt))) continue;

      const start = scheduledAt.getHours() * 60 + scheduledAt.getMinutes();
      const end =
        start + Math.max(30, reservation.dureeMinutes || reservation.service?.dureeMinutes || 30);
      minMinutes = Math.min(minMinutes, Math.max(0, Math.floor(start / 60) * 60));
      maxMinutes = Math.max(maxMinutes, Math.min(24 * 60, Math.ceil(end / 60) * 60));
    }

    return { minMinutes, maxMinutes };
  }

  private buildAgendaWeekDays(date: Date): AgendaDay[] {
    const monday = this.startOfWeek(date);
    return Array.from({ length: 7 }, (_, index) => {
      const current = new Date(monday);
      current.setDate(monday.getDate() + index);
      return {
        date: current,
        dayLabel: ['LUN', 'MAR', 'MER', 'JEU', 'VEN', 'SAM', 'DIM'][index],
        dayNumber: current.getDate().toString().padStart(2, '0'),
      };
    });
  }

  private buildAgendaEvents(): AgendaEvent[] {
    const weekDays = this.agendaVisibleDays();
    const services = new Map(this.motifs().map((motif) => [motif.id, motif]));
    const startBoundary = this.parsePeriodBoundary(this.agendaPeriodStart(), false);
    const endBoundary = this.parsePeriodBoundary(this.agendaPeriodEnd(), true);
    const { minMinutes, maxMinutes } = this.agendaTimeBounds();

    return this.reservations()
      .map((reservation) => {
        const scheduledAt = new Date(reservation.dateHeure);
        if (Number.isNaN(scheduledAt.getTime())) return null;
        if (startBoundary && scheduledAt < startBoundary) return null;
        if (endBoundary && scheduledAt > endBoundary) return null;
        if (!this.matchesAgendaFilter(reservation.statut)) return null;
        if (
          this.agendaTravelFilter() !== 'ALL' &&
          this.normalizeTravelModeForSpace(
            reservation.service?.modeDeplacement ?? 'PRESTATAIRE_SE_DEPLACE',
          ) !== this.agendaTravelFilter()
        )
          return null;

        const dayIndex = weekDays.findIndex((day) => this.isSameDay(day.date, scheduledAt));
        if (dayIndex < 0) return null;

        const startMinutes = scheduledAt.getHours() * 60 + scheduledAt.getMinutes();
        if (startMinutes < minMinutes || startMinutes >= maxMinutes) return null;

        const localService = services.get(reservation.serviceId);
        const duration = Math.max(
          30,
          reservation.dureeMinutes ||
            reservation.service?.dureeMinutes ||
            localService?.durationMinutes ||
            30,
        );
        const slotMinutes = 30;
        const rowStart = 2 + Math.floor((startMinutes - minMinutes) / slotMinutes);
        const offsetMinutes = (startMinutes - minMinutes) % slotMinutes;
        const rowSpan = Math.max(1, Math.ceil((duration + offsetMinutes) / slotMinutes));
        const offsetTop = Math.round((offsetMinutes / slotMinutes) * this.agendaRowHeight());
        const price =
          reservation.prixConvenu ?? reservation.service?.prix ?? localService?.price ?? 0;

        return {
          id: reservation.id,
          title:
            this.requestedReservationServiceName(reservation) ??
            localService?.name ??
            'Consultation',
          timeLabel: `${this.formatAgendaTime(scheduledAt)} - ${this.formatAgendaTime(
            new Date(scheduledAt.getTime() + duration * 60 * 1000),
          )}`,
          startLabel: this.formatAgendaTime(scheduledAt),
          travelMode: reservation.service?.modeDeplacement
            ? this.normalizeTravelModeForSpace(reservation.service.modeDeplacement)
            : null,
          clientLabel: this.clientLabel(reservation),
          price,
          status: reservation.statut,
          statusLabel: this.agendaReservationStatusLabel(reservation.statut),
          canMove: this.canRescheduleAgendaReservation(reservation),
          dayIndex,
          rowStart,
          rowSpan,
          offsetTop,
          variant: this.agendaEventVariant(reservation.statut),
        } satisfies AgendaEvent;
      })
      .filter((event): event is AgendaEvent => event !== null);
  }

  private matchesAgendaFilter(status: AppointmentStatus): boolean {
    return this.matchesReservationStatusFilter(status, this.agendaFilter());
  }

  private matchesReservationStatusFilter(
    status: AppointmentStatus,
    filter: ReservationStatusFilter,
  ): boolean {
    switch (filter) {
      case 'ALL':
        return true;
      case 'CONFIRMEE':
        return status === 'CONFIRMEE';
      case 'IN_PROGRESS':
        return status === 'PAYEE_SEQUESTRE' || status === 'EN_COURS';
      case 'TERMINEE':
        return status === 'TERMINEE';
      case 'ANNULEE':
        return status === 'ANNULEE';
      case 'NO_SHOW':
        return status === 'NO_SHOW';
      case 'LITIGE':
        return status === 'LITIGE';
    }
  }

  protected isCancelledStatus(status: AppointmentStatus): boolean {
    return status === 'ANNULEE' || status === 'NO_SHOW';
  }

  private agendaEventVariant(status: AppointmentStatus): AgendaEvent['variant'] {
    const tone = reservationStatusTone(status);
    if (tone === 'blue') return 'pending';
    if (tone === 'green') return status === 'TERMINEE' ? 'done' : 'confirmed';
    if (status === 'LITIGE') return 'dispute';
    if (status === 'NO_SHOW') return 'absent';
    if (status === 'ANNULEE') return 'cancelled';

    const variants: Record<AppointmentStatus, AgendaEvent['variant']> = {
      CONFIRMEE: 'confirmed',
      PAYEE_SEQUESTRE: 'active',
      EN_COURS: 'active',
      TERMINEE: 'done',
      ANNULEE: 'cancelled',
      NO_SHOW: 'absent',
      LITIGE: 'dispute',
    };
    return variants[status];
  }

  protected clientLabel(reservation: BackendReservation): string {
    return reservation.client?.nom || `Client ${reservation.clientId.slice(0, 6).toUpperCase()}`;
  }

  private initialsForName(name: string): string {
    return userInitials(name, 'CL');
  }

  private monthInputValue(date: Date): string {
    return `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}`;
  }

  private dateInputValue(date: Date): string {
    return `${this.monthInputValue(date)}-${date.getDate().toString().padStart(2, '0')}`;
  }

  private negotiationDate(negotiation: NegotiationView): Date {
    const date = new Date(negotiation.dateHeureProposee || negotiation.creeLe);
    return Number.isNaN(date.getTime()) ? new Date() : date;
  }

  private parseMonthValue(value: string): Date | null {
    const [year, month] = value.split('-').map(Number);
    if (!year || !month || month < 1 || month > 12) return null;
    return new Date(year, month - 1, 1);
  }

  private formatMonthLabel(date: Date): string {
    const label = new Intl.DateTimeFormat('fr-FR', {
      month: 'long',
      year: 'numeric',
    }).format(date);
    return label.replace(/^\p{L}/u, (letter) => letter.toUpperCase());
  }

  private startOfWeek(date: Date): Date {
    const current = this.startOfDay(date);
    const mondayOffset = (current.getDay() + 6) % 7;
    current.setDate(current.getDate() - mondayOffset);
    return current;
  }

  private parsePeriodBoundary(value: string, endOfDay: boolean): Date | null {
    if (!value) return null;
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return null;
    if (endOfDay) date.setHours(23, 59, 59, 999);
    return date;
  }

  protected formatAgendaTime(value: Date | string): string {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '--:--';
    return `${date.getHours().toString().padStart(2, '0')}:${date
      .getMinutes()
      .toString()
      .padStart(2, '0')}`;
  }

  private applyServices(services: BackendProfessionalDetailService[]): void {
    const activeServices = services.filter((service) => service.estDisponible);
    const firstTravelMode = activeServices.find(
      (service) => service.modeDeplacement,
    )?.modeDeplacement;
    if (firstTravelMode) {
      this.selectedTravelMode.set(this.normalizeTravelModeForSpace(firstTravelMode));
    }

    const firstDuration = activeServices.find(
      (service) => Number(service.dureeMinutes) > 0,
    )?.dureeMinutes;
    if (firstDuration) {
      this.appointmentDuration.set(this.normalizeMinutes(firstDuration, 0, 90));
      this.motifForm.durationMinutes = this.appointmentDuration();
    }
    const firstPause = activeServices.find(
      (service) => Number(service.pauseMinutes) >= 0,
    )?.pauseMinutes;
    if (typeof firstPause === 'number') {
      this.appointmentPause.set(this.normalizeMinutes(firstPause, 0, 60));
    }

    this.motifs.set(
      activeServices.map((service) => ({
        id: service.id,
        categoryId: service.categorieId,
        name: service.nom,
        description: service.description,
        imageUrl: publicAssetUrl(service.urlImage) ?? service.urlImage ?? null,
        durationMinutes: service.dureeMinutes ?? 15,
        pauseMinutes: service.pauseMinutes ?? 0,
        price: Number(service.prix),
        isRequired: service.estObligatoire ?? false,
        teleconsultationEnabled: service.teleconsultationActive ?? false,
        travelMode: this.normalizeTravelModeForSpace(
          service.modeDeplacement ?? 'PRESTATAIRE_SE_DEPLACE',
        ),
      })),
    );
  }

  private normalizeTravelModeForSpace(mode: ServiceTravelMode): ServiceTravelMode {
    return !this.isProviderSpace() && mode === 'TRANSPORT_COLIS' ? 'PRESTATAIRE_SE_DEPLACE' : mode;
  }

  private resolveMotifCategoryId(): string | null {
    const existingCategoryId = this.motifs()[0]?.categoryId;
    if (existingCategoryId) return existingCategoryId;

    return (
      this.categories().find((category) =>
        category.nom
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .includes('sante'),
      )?.id ??
      this.categories().find((category) =>
        category.nom
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .includes('medec'),
      )?.id ??
      this.categories().find((category) => category.estActive !== false)?.id ??
      null
    );
  }

  private buildServiceDescription(name: string): string {
    return this.isProviderSpace()
      ? `Service professionnel: ${name}`
      : `Motif de consultation: ${name}`;
  }

  private disableDay(day: DaySchedule): void {
    const ids = day.slots.map((slot) => slot.id).filter((id): id is string => !!id);
    if (ids.length === 0) {
      this.applyDaySlots(day.dayOfWeek, []);
      return;
    }

    this.isSaving.set(true);
    forkJoin(ids.map((id) => this.doctorSpaceService.deleteAvailability(id)))
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: () => {
          this.applyDaySlots(day.dayOfWeek, []);
          this.feedback.success(`${day.label} est maintenant indisponible.`);
        },
        error: (error) => {
          this.feedback.error(getHttpErrorMessage(error, 'Désactivation impossible.'));
          this.refreshAvailabilities();
        },
      });
  }

  private createDefaultSlots(dayOfWeek: number): void {
    this.isSaving.set(true);
    forkJoin([
      this.doctorSpaceService.createAvailability({
        dayOfWeek,
        startTime: '09:00',
        endTime: '12:00',
      }),
      this.doctorSpaceService.createAvailability({
        dayOfWeek,
        startTime: '14:00',
        endTime: '17:00',
      }),
    ])
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: () => {
          this.feedback.success('Disponibilités activées.');
          this.refreshAvailabilities();
        },
        error: (error) => this.feedback.error(getHttpErrorMessage(error, 'Activation impossible.')),
      });
  }

  private createSlot(dayOfWeek: number, startTime: string, endTime: string): void {
    this.isSaving.set(true);
    this.doctorSpaceService
      .createAvailability({ dayOfWeek, startTime, endTime })
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: () => {
          this.feedback.success('Nouvelle disponibilité ajoutée.');
          this.refreshAvailabilities();
        },
        error: (error) => this.feedback.error(getHttpErrorMessage(error, 'Création impossible.')),
      });
  }

  private applyAvailabilities(availabilities: BackendProfessionalAvailability[]): void {
    const nextDays = this.buildEmptyWeek();
    for (const availability of availabilities.filter((item) => item.estActive)) {
      const day = nextDays.find((item) => item.dayOfWeek === availability.jourSemaine);
      if (!day) continue;
      day.enabled = true;
      day.slots.push({
        id: availability.id,
        startTime: this.formatTime(availability.heureDebut),
        endTime: this.formatTime(availability.heureFin),
      });
    }

    for (const day of nextDays) {
      day.slots.sort((left, right) => left.startTime.localeCompare(right.startTime));
      day.enabled = day.slots.length > 0;
    }

    this.days.set(nextDays);
    this.updateAppointmentSettings(nextDays);
  }

  private applyDaySlots(dayOfWeek: number, slots: AvailabilitySlot[]): void {
    this.days.update((days) =>
      days.map((day) =>
        day.dayOfWeek === dayOfWeek ? { ...day, enabled: slots.length > 0, slots } : day,
      ),
    );
  }

  private updateAppointmentSettings(days: DaySchedule[]): void {
    const firstServiceDuration = this.motifs().find(
      (motif) => motif.durationMinutes > 0,
    )?.durationMinutes;
    if (firstServiceDuration) {
      this.appointmentDuration.set(this.normalizeMinutes(firstServiceDuration, 0, 90));
    }
    const firstServicePause = this.motifs().find((motif) => motif.pauseMinutes >= 0)?.pauseMinutes;
    if (typeof firstServicePause === 'number') {
      this.appointmentPause.set(this.normalizeMinutes(firstServicePause, 0, 60));
    }
    this.motifForm.durationMinutes = this.appointmentDuration();
  }

  private buildEmptyWeek(): DaySchedule[] {
    return [
      { dayOfWeek: 1, label: 'Lundi', enabled: false, slots: [] },
      { dayOfWeek: 2, label: 'Mardi', enabled: false, slots: [] },
      { dayOfWeek: 3, label: 'Mercredi', enabled: false, slots: [] },
      { dayOfWeek: 4, label: 'Jeudi', enabled: false, slots: [] },
      { dayOfWeek: 5, label: 'Vendredi', enabled: false, slots: [] },
      { dayOfWeek: 6, label: 'Samedi', enabled: false, slots: [] },
      { dayOfWeek: 0, label: 'Dimanche', enabled: false, slots: [] },
    ];
  }

  private buildCalendarDays(
    date: Date,
    days: DaySchedule[],
    selectedDateKeys: ReadonlySet<string>,
  ): CalendarDay[] {
    const today = new Date();
    const year = date.getFullYear();
    const month = date.getMonth();
    const first = new Date(year, month, 1);
    const firstWeekDay = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const enabledDays = new Set(days.filter((day) => day.enabled).map((day) => day.dayOfWeek));
    const cells: CalendarDay[] = [];

    for (let i = 0; i < firstWeekDay; i += 1) {
      cells.push({
        dayOfMonth: 0,
        date: null,
        isToday: false,
        isSelected: false,
        isOutside: true,
        isWorkingDay: false,
        isBlocked: false,
      });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const cellDate = new Date(year, month, day);
      const dayOfWeek = cellDate.getDay();
      const isWorkingDay = enabledDays.has(dayOfWeek);
      cells.push({
        dayOfMonth: day,
        isToday:
          day === today.getDate() && month === today.getMonth() && year === today.getFullYear(),
        isSelected: selectedDateKeys.has(this.dateKey(cellDate)),
        date: cellDate,
        isWorkingDay,
        isBlocked: !isWorkingDay,
        isOutside: false,
      });
    }
    while (cells.length < 35) {
      cells.push({
        dayOfMonth: 0,
        date: null,
        isToday: false,
        isSelected: false,
        isOutside: true,
        isWorkingDay: false,
        isBlocked: false,
      });
    }
    return cells.slice(0, 35);
  }

  private shiftCalendar(monthDelta: number): void {
    const current = this.calendarCursor();
    const next = new Date(current.getFullYear(), current.getMonth() + monthDelta, 1);
    this.calendarCursor.set(next);
  }

  private startOfMonth(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), 1);
  }

  private startOfDay(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  private toggleBlockedCalendarDate(key: string): void {
    this.blockedCalendarDates.update((dates) => {
      const next = new Set(dates);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  private dateKey(date: Date): string {
    const year = date.getFullYear();
    const month = `${date.getMonth() + 1}`.padStart(2, '0');
    const day = `${date.getDate()}`.padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private formatBlockedCalendarDate(key: string): string {
    const [year, month, day] = key.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'short',
    }).format(date);
  }

  private isSameDay(left: Date, right: Date): boolean {
    return (
      left.getFullYear() === right.getFullYear() &&
      left.getMonth() === right.getMonth() &&
      left.getDate() === right.getDate()
    );
  }

  private progressPercent(value: number, min: number, max: number): number {
    return Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  }

  private getNextSlot(slots: AvailabilitySlot[]): { startTime: string; endTime: string } {
    if (slots.length === 0) return { startTime: '09:00', endTime: '12:00' };
    if (slots.length === 1) return { startTime: '14:00', endTime: '17:00' };
    return { startTime: '17:00', endTime: '18:00' };
  }

  private isValidSlot(slot: AvailabilitySlot): boolean {
    return (
      /^\d{2}:\d{2}$/.test(slot.startTime) &&
      /^\d{2}:\d{2}$/.test(slot.endTime) &&
      slot.startTime < slot.endTime
    );
  }

  private formatTime(value: string): string {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return `${date.getUTCHours().toString().padStart(2, '0')}:${date
        .getUTCMinutes()
        .toString()
        .padStart(2, '0')}`;
    }
    return value.slice(0, 5);
  }

  private minutesBetween(startTime: string, endTime: string): number {
    const [startHour, startMinute] = startTime.split(':').map(Number);
    const [endHour, endMinute] = endTime.split(':').map(Number);
    return endHour * 60 + endMinute - (startHour * 60 + startMinute);
  }

  private buildAppointmentSlotPreviews(slot: AvailabilitySlot): AppointmentSlotPreview[] {
    if (!this.isValidSlot(slot)) return [];

    const duration = this.appointmentDuration();
    const pause = this.appointmentPause();
    const step = duration + pause;
    if (duration <= 0 || step <= 0) return [];

    const start = this.timeToMinutes(slot.startTime);
    const end = this.timeToMinutes(slot.endTime);
    const previews: AppointmentSlotPreview[] = [];

    for (let cursor = start; cursor + duration <= end; cursor += step) {
      previews.push({
        startTime: this.minutesToTime(cursor),
        endTime: this.minutesToTime(cursor + duration),
      });
    }

    return previews;
  }

  private availabilityPreviewKey(
    day: AvailabilityPreviewDay,
    preview: AppointmentSlotPreview,
  ): string {
    return `${day.key}-${preview.startTime}-${preview.endTime}`;
  }

  private buildAvailabilityPreviewDays(): AvailabilityPreviewDay[] {
    const days = this.days();
    const blockedDates = this.blockedCalendarDates();
    const today = this.startOfDay(new Date());

    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(today);
      date.setDate(today.getDate() + index);
      const key = this.dateKey(date);
      const isBlocked = blockedDates.has(key);
      const schedule = days.find((day) => day.dayOfWeek === date.getDay());
      return {
        key,
        label: this.formatAvailabilityPreviewDate(date),
        weekday: new Intl.DateTimeFormat('fr-FR', { weekday: 'short' })
          .format(date)
          .replace('.', '')
          .replace(/^\p{L}/u, (letter) => letter.toUpperCase()),
        dayNumber: date.getDate(),
        isBlocked,
        previews: !isBlocked && schedule ? this.dayAppointmentPreviews(schedule) : [],
      };
    });
  }

  private formatAvailabilityPreviewDate(date: Date): string {
    const value = new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: '2-digit',
      month: 'short',
    }).format(date);
    return value.replace('.', '').replace(/^\p{L}/u, (letter) => letter.toUpperCase());
  }

  private normalizeMinutes(value: string | number, min: number, max: number): number {
    const numeric = Math.trunc(Number(value));
    if (!Number.isFinite(numeric)) return min;
    const clamped = Math.max(min, Math.min(max, numeric));
    return Math.round(clamped / 5) * 5;
  }

  private timeToMinutes(value: string): number {
    const [hour, minute] = value.split(':').map(Number);
    return hour * 60 + minute;
  }

  private minutesToTime(value: number): string {
    const normalized = ((value % 1440) + 1440) % 1440;
    const hour = Math.floor(normalized / 60);
    const minute = normalized % 60;
    return `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
  }

  private toAvailability(
    dayOfWeek: number,
    id: string,
    startTime: string,
    endTime: string,
  ): BackendProfessionalAvailability {
    return {
      id,
      jourSemaine: dayOfWeek,
      heureDebut: startTime,
      heureFin: endTime,
      estActive: true,
    };
  }
}
