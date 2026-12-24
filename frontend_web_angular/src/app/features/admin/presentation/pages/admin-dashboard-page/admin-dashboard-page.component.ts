import { AdminInvoiceSettingsComponent } from '../../components/admin-invoice-settings/admin-invoice-settings.component';
import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  afterRenderEffect,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { Subscription, catchError, of } from 'rxjs';
import { AuthSessionService } from '../../../../../core/auth/auth-session.service';
import { AppFeedbackService } from '../../../../../core/feedback/app-feedback.service';
import {
  AdminArchivesReport,
  AdminDashboard,
  AdminDisputeCase,
  AdminKycProfile,
  AdminMedicalValidation,
  AdminOffsetPagination,
  AdminPaginatedResult,
  AdminProviderListQuery,
  AdminProviderProfile,
  AdminProviderStats,
  AdminRegionsReport,
  AdminRevenuePeriod,
  AdminRevenueReport,
  AdminServiceStructureReport,
  AdminCategoryPayload,
  AdminSubCategoryPayload,
} from '../../../data-access/admin.models';
import { AdminDashboardService } from '../../../data-access/admin-dashboard.service';
import { AdminDisputesService } from '../../../data-access/admin-disputes.service';
import { AdminKycService } from '../../../data-access/admin-kyc.service';
import { getHttpErrorMessage } from '../../../../../core/http/api-response.utils';
import { AdminMedicalCredentialsService } from '../../../data-access/admin-medical-credentials.service';
import { AdminProvidersService } from '../../../data-access/admin-providers.service';
import { AdminArchivesPanelComponent } from '../../components/admin-archives-panel/admin-archives-panel.component';
import { AdminDisputesPanelComponent } from '../../components/admin-disputes-panel/admin-disputes-panel.component';
import { AdminMedicalCredentialsPanelComponent } from '../../components/admin-medical-credentials-panel/admin-medical-credentials-panel.component';
import { AdminKycValidationPanelComponent } from '../../components/admin-kyc-validation-panel/admin-kyc-validation-panel.component';
import { AdminOverviewPanelComponent } from '../../components/admin-overview-panel/admin-overview-panel.component';
import { AdminProvidersPanelComponent } from '../../components/admin-providers-panel/admin-providers-panel.component';
import { AdminRegionsPanelComponent } from '../../components/admin-regions-panel/admin-regions-panel.component';
import { AdminRevenuePanelComponent } from '../../components/admin-revenue-panel/admin-revenue-panel.component';
import { AdminServiceStructurePanelComponent } from '../../components/admin-service-structure-panel/admin-service-structure-panel.component';
import { AdminTrafficAnalyticsPanelComponent } from '../../components/admin-traffic-analytics-panel/admin-traffic-analytics-panel.component';
import { AdminReservationsPanelComponent } from '../../components/admin-reservations-panel/admin-reservations-panel.component';
import { AdminPaymentsPanelComponent } from '../../components/admin-payments-panel/admin-payments-panel.component';
import { AdminNotificationsPanelComponent } from '../../components/admin-notifications-panel/admin-notifications-panel.component';
import { userInitials } from '../../../../../shared/utils/user-initials';
import { MessagesRealtimeService } from '../../../../messages/data-access/messages-realtime.service';

type AdminSection =
  | 'overview'
  | 'validations'
  | 'doctors'
  | 'disputes'
  | 'providers'
  | 'traffic'
  | 'revenue'
  | 'regions'
  | 'archives'
  | 'structure'
  | 'reservations'
  | 'payments'
  | 'notifications'
  | 'settings';

type SettingsSubPage = 'banners' | 'pricing' | 'invoice';

interface EditableAppBanner {
  id: string;
  imageUrl: string;
  redirectUrl: string | null;
  isActive: boolean;
  imageWidth: number | null;
  imageHeight: number | null;
}

interface DeliveryPricingSettings {
  pricePerKm: number;
  courierCommissionRate: number;
}

const APP_BANNER_WIDTH = 950;
const APP_BANNER_HEIGHT = 500;
const APP_BANNER_RATIO = APP_BANNER_WIDTH / APP_BANNER_HEIGHT;
const APP_BANNER_MAX_FILE_SIZE = 2 * 1024 * 1024;
const APP_BANNER_ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

@Component({
  selector: 'app-admin-dashboard-page',
  standalone: true,
  imports: [
    AdminInvoiceSettingsComponent,
    CommonModule,
    RouterLink,
    LucideAngularModule,
    AdminArchivesPanelComponent,
    AdminDisputesPanelComponent,
    AdminKycValidationPanelComponent,
    AdminMedicalCredentialsPanelComponent,
    AdminOverviewPanelComponent,
    AdminProvidersPanelComponent,
    AdminRegionsPanelComponent,
    AdminReservationsPanelComponent,
    AdminRevenuePanelComponent,
    AdminServiceStructurePanelComponent,
    AdminTrafficAnalyticsPanelComponent,
    AdminPaymentsPanelComponent,
    AdminNotificationsPanelComponent,
  ],
  templateUrl: './admin-dashboard-page.component.html',
  styleUrl: './admin-dashboard-page.component.scss',
})
export class AdminDashboardPageComponent implements OnInit, OnDestroy {
  private readonly adminDashboardService = inject(AdminDashboardService);
  private readonly adminDisputesService = inject(AdminDisputesService);
  private readonly adminKycService = inject(AdminKycService);
  private readonly adminMedicalCredentialsService = inject(AdminMedicalCredentialsService);
  private readonly adminProvidersService = inject(AdminProvidersService);
  private readonly messagesRealtime = inject(MessagesRealtimeService);
  private readonly authSession = inject(AuthSessionService);
  private readonly feedback = inject(AppFeedbackService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly subscriptions = new Subscription();

  protected readonly dashboard = signal<AdminDashboard | null>(null);
  protected readonly archivesReport = signal<AdminArchivesReport | null>(null);
  protected readonly disputeCases = signal<AdminDisputeCase[]>([]);
  protected readonly disputeNextCursor = signal<string | null>(null);
  protected readonly kycProfiles = signal<AdminKycProfile[]>([]);
  protected readonly kycPagination = signal<
    AdminPaginatedResult<AdminKycProfile>['pagination'] | null
  >(null);
  protected readonly medicalCredentialProfiles = signal<AdminMedicalValidation[]>([]);
  protected readonly medicalCredentialPagination = signal<AdminOffsetPagination | null>(null);
  protected readonly providerProfiles = signal<AdminProviderProfile[]>([]);
  protected readonly selectedProviderDetail = signal<AdminProviderProfile | null>(null);
  protected readonly providerPagination = signal<
    AdminPaginatedResult<AdminProviderProfile>['pagination'] | null
  >(null);
  protected readonly providerStats = signal<AdminProviderStats | null>(null);
  protected readonly regionsReport = signal<AdminRegionsReport | null>(null);
  protected readonly revenueReport = signal<AdminRevenueReport | null>(null);
  protected readonly serviceStructureReport = signal<AdminServiceStructureReport | null>(null);
  protected readonly selectedProviderId = signal<string | null>(null);
  protected readonly providerQuery = signal<AdminProviderListQuery>({ page: 1, limit: 12 });
  protected readonly isLoading = signal(true);
  protected readonly isArchivesLoading = signal(false);
  protected readonly isDisputesLoading = signal(false);
  protected readonly isLoadingMoreDisputes = signal(false);
  protected readonly isKycLoading = signal(false);
  protected readonly isMedicalLoading = signal(false);
  protected readonly isProvidersLoading = signal(false);
  protected readonly isRegionsLoading = signal(false);
  protected readonly isRevenueLoading = signal(false);
  protected readonly isStructureLoading = signal(false);
  protected readonly isProviderActionLoading = signal(false);
  protected readonly structureActionId = signal<string | null>(null);
  protected readonly kycActionId = signal<string | null>(null);
  protected readonly activeSection = signal<AdminSection>('overview');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  // On phones the menu scrolls sideways: keep the current section in sight.
  private readonly revealActiveSection = afterRenderEffect(() => {
    this.activeSection();
    // The counters widen the entries once their data is loaded.
    this.navItems.forEach((entry) => entry.badge?.());
    const item = this.host.nativeElement.querySelector<HTMLElement>('.admin-sidebar__item--active');
    const nav = item?.parentElement;
    if (!item || !nav || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollLeft = item.offsetLeft - (nav.clientWidth - item.offsetWidth) / 2;
  });
  protected readonly settingsSubPage = signal<SettingsSubPage>('banners');
  protected readonly appBanners = signal<EditableAppBanner[]>([]);
  protected readonly isAppBannersLoading = signal(false);
  protected readonly deliveryPricing = signal<DeliveryPricingSettings>({
    pricePerKm: 500,
    courierCommissionRate: 10,
  });
  protected readonly isDeliveryPricingLoading = signal(false);
  protected readonly adminSearchQuery = signal('');
  protected readonly user = this.authSession.currentUser;
  protected readonly userInitials = computed(() => {
    const name = this.user()?.name ?? 'MD';
    return userInitials(name, 'MD');
  });

  protected readonly openDisputes = computed(() => {
    const disputes = this.dashboard()?.disputes;
    return disputes ? disputes.open + disputes.inReview : 0;
  });
  protected readonly closedDisputes = computed(() => {
    const disputes = this.dashboard()?.disputes;
    return disputes ? disputes.resolved + disputes.rejected : 0;
  });
  protected readonly providerCount = computed(() => {
    const kpi = this.dashboard()?.overview.kpis.find((item) => item.key === 'providers');
    return kpi?.value ?? 0;
  });
  protected readonly trafficCount = computed(() =>
    (this.dashboard()?.overview.platforms ?? []).reduce(
      (sum, platform) => sum + Number(platform.value ?? 0),
      0,
    ),
  );
  protected readonly categoryTotal = computed(() =>
    (this.dashboard()?.overview.categoryDistribution ?? []).reduce(
      (sum, item) => sum + item.value,
      0,
    ),
  );
  protected readonly navItems: Array<{
    key: AdminSection;
    label: string;
    icon: string;
    badge?: () => number;
  }> = [
    { key: 'overview', label: 'Vue d’ensemble', icon: 'layout-dashboard' },
    {
      key: 'validations',
      label: 'Validations',
      icon: 'shield-check',
      badge: () => this.dashboard()?.kyc.pending ?? 0,
    },
    {
      key: 'doctors',
      label: 'Médecins et diplômes',
      icon: 'stethoscope',
      badge: () => this.medicalCredentialPagination()?.total ?? 0,
    },
    { key: 'disputes', label: 'Litiges', icon: 'scale', badge: () => this.openDisputes() },
    { key: 'providers', label: 'Utilisateurs', icon: 'users', badge: () => this.providerCount() },
    {
      key: 'reservations',
      label: 'Réservations',
      icon: 'calendar-days',
      badge: () => this.dashboard()?.reservations.active ?? 0,
    },
    {
      key: 'payments',
      label: 'Paiements',
      icon: 'banknote',
      badge: () => this.dashboard()?.reservations.inEscrow ?? 0,
    },
    { key: 'notifications', label: 'Notifications', icon: 'bell' },
    { key: 'settings', label: 'Paramètres de l’application', icon: 'sliders-horizontal' },
    {
      key: 'traffic',
      label: 'Trafic et statistiques',
      icon: 'chart-no-axes-combined',
      badge: () => this.trafficCount(),
    },
    {
      key: 'revenue',
      label: 'Chiffre d’affaires',
      icon: 'wallet-cards',
      badge: () => this.dashboard()?.revenue.monthlyGross ?? 0,
    },
    {
      key: 'regions',
      label: 'Régions du Sénégal',
      icon: 'globe-2',
      badge: () => this.regionsReport()?.totals.regions ?? 0,
    },
    { key: 'archives', label: 'Archives', icon: 'archive', badge: () => this.closedDisputes() },
    {
      key: 'structure',
      label: 'Structure des services',
      icon: 'git-fork',
      badge: () => this.serviceStructureReport()?.totals.categories ?? this.categoryTotal(),
    },
  ];

  ngOnInit(): void {
    if (this.authSession.getAuthenticatedRole() !== 'ADMIN') {
      this.router.navigate(['/services']);
      return;
    }

    this.restoreSectionFromUrl();

    this.loadAdminDashboard();
    this.messagesRealtime.connect();
    this.subscriptions.add(
      this.messagesRealtime.messageCreated$.subscribe((message) => {
        // The administrator already sees their own send locally. Refresh only
        // when a client, provider or doctor replies.
        if (
          message.senderId !== this.authSession.currentUser()?.id &&
          this.activeSection() === 'disputes'
        ) {
          if (message.disputeId) this.loadDisputeDetail(message.disputeId);
          else this.refreshDisputesSilently();
        }
      }),
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  protected loadAdminDashboard(): void {
    this.isLoading.set(true);
    this.adminDashboardService
      .getDashboard()
      .pipe(
        catchError(() => {
          this.isLoading.set(false);
          this.feedback.error('Impossible de charger les données admin pour le moment.');
          return of(null);
        }),
      )
      .subscribe((dashboard) => {
        this.dashboard.set(dashboard);
        this.isLoading.set(false);
      });
  }

  protected selectSection(section: AdminSection): void {
    this.activeSection.set(section);
    if (section === 'settings') {
      this.settingsSubPage.set('banners');
    }
    this.adminSearchQuery.set('');
    if (section !== 'providers') {
      this.selectedProviderId.set(null);
      this.selectedProviderDetail.set(null);
    }
    this.updateAdminUrl({ section, providerId: null });
    this.loadSectionData(section);
  }

  protected selectSettingsSubPage(page: SettingsSubPage): void {
    this.settingsSubPage.set(page);
  }

  protected updateAdminSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.adminSearchQuery.set(input.value);
  }

  protected clearAdminSearch(): void {
    this.adminSearchQuery.set('');
  }

  private loadSectionData(section: AdminSection): void {
    if (section === 'validations') {
      this.loadPendingKyc();
    }
    if (section === 'doctors' && this.medicalCredentialProfiles().length === 0) {
      this.loadMedicalCredentials();
    }
    if (section === 'disputes' && this.disputeCases().length === 0) {
      this.loadDisputes();
    }
    if (section === 'providers' && this.providerProfiles().length === 0) {
      this.loadProviders();
    }
    if (section === 'revenue' && !this.revenueReport()) {
      this.loadRevenue();
    }
    if (section === 'regions' && !this.regionsReport()) {
      this.loadRegions();
    }
    if (section === 'archives' && !this.archivesReport()) {
      this.loadArchives();
    }
    if (section === 'structure' && !this.serviceStructureReport()) {
      this.loadServiceStructure();
    }
    if (section === 'settings') {
      if (this.appBanners().length === 0) this.loadAppBanners();
      this.loadDeliveryPricing();
    }
  }

  protected loadDeliveryPricing(): void {
    this.isDeliveryPricingLoading.set(true);
    this.adminDashboardService
      .getDeliveryPricing()
      .pipe(catchError(() => of(null)))
      .subscribe((pricing) => {
        if (pricing) this.deliveryPricing.set(pricing);
        this.isDeliveryPricingLoading.set(false);
      });
  }

  protected updateDeliveryPricing(field: keyof DeliveryPricingSettings, event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(value))
      this.deliveryPricing.update((current) => ({ ...current, [field]: value }));
  }

  protected saveDeliveryPricing(): void {
    const pricing = this.deliveryPricing();
    if (
      pricing.pricePerKm < 0 ||
      pricing.courierCommissionRate < 0 ||
      pricing.courierCommissionRate > 100
    ) {
      this.feedback.error(
        'Saisissez des tarifs positifs et une commission comprise entre 0 et 100 %.',
      );
      return;
    }
    this.isDeliveryPricingLoading.set(true);
    this.adminDashboardService
      .saveDeliveryPricing(pricing)
      .pipe(catchError(() => of(null)))
      .subscribe((result) => {
        this.isDeliveryPricingLoading.set(false);
        if (result !== null) this.feedback.success('Tarification des livraisons enregistrée.');
      });
  }

  protected loadAppBanners(): void {
    this.isAppBannersLoading.set(true);
    this.adminDashboardService
      .getAppBanners()
      .pipe(catchError(() => of([])))
      .subscribe((banners) => {
        this.appBanners.set(
          banners.map((banner) => ({ ...banner, imageWidth: null, imageHeight: null })),
        );
        this.isAppBannersLoading.set(false);
      });
  }

  protected addAppBanner(): void {
    if (this.appBanners().length >= 5) return;
    this.appBanners.update((items) => [
      ...items,
      {
        id: crypto.randomUUID(),
        imageUrl: '',
        redirectUrl: null,
        isActive: true,
        imageWidth: null,
        imageHeight: null,
      },
    ]);
  }

  protected removeAppBanner(index: number): void {
    this.appBanners.update((items) => items.filter((_, itemIndex) => itemIndex !== index));
  }

  protected trackAppBannerById(_index: number, banner: EditableAppBanner): string {
    return banner.id;
  }

  protected updateAppBanner(index: number, field: 'imageUrl' | 'redirectUrl', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.appBanners.update((items) => {
      const current = items[index];
      const nextValue = value || null;
      if (!current || current[field] === nextValue) return items;
      return items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [field]: nextValue } : item,
      );
    });
  }

  protected async uploadAppBannerImage(index: number, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (!APP_BANNER_ALLOWED_TYPES.has(file.type)) {
      this.feedback.error('Utilisez une image JPG, PNG ou WebP pour la bannière.');
      input.value = '';
      return;
    }
    if (file.size > APP_BANNER_MAX_FILE_SIZE) {
      this.feedback.error('L’image de bannière ne doit pas dépasser 2 Mo.');
      input.value = '';
      return;
    }

    const dimensions = await this.readImageDimensions(file).catch(() => null);
    if (!dimensions) {
      this.feedback.error('Impossible de lire les dimensions de cette image.');
      input.value = '';
      return;
    }

    this.setAppBannerDimensions(index, dimensions.width, dimensions.height);
    if (!this.hasRecommendedBannerFormat(dimensions.width, dimensions.height)) {
      this.feedback.info(
        `Image ${dimensions.width} × ${dimensions.height} px : utilisez 950 × 500 px pour éviter de couper du texte.`,
      );
    }

    this.isAppBannersLoading.set(true);
    this.adminDashboardService
      .uploadAppBannerImage(file)
      .pipe(
        catchError(() => {
          this.feedback.error('Impossible d’envoyer cette image.');
          return of(null);
        }),
      )
      .subscribe((result) => {
        this.isAppBannersLoading.set(false);
        input.value = '';
        if (!result) return;
        this.appBanners.update((items) =>
          items.map((item, itemIndex) =>
            itemIndex === index ? { ...item, imageUrl: result.imageUrl } : item,
          ),
        );
      });
  }

  protected recordAppBannerImageDimensions(index: number, event: Event): void {
    const image = event.target as HTMLImageElement;
    this.setAppBannerDimensions(index, image.naturalWidth, image.naturalHeight);
  }

  protected isAppBannerFormatConform(banner: EditableAppBanner): boolean {
    return this.hasRecommendedBannerFormat(banner.imageWidth, banner.imageHeight);
  }

  protected appBannerFormatMessage(banner: EditableAppBanner): string {
    const { imageWidth: width, imageHeight: height } = banner;
    if (!width || !height) return 'Format attendu : 950 × 500 px (ratio 1,9:1).';
    if (this.hasRecommendedBannerFormat(width, height)) {
      return 'Format conforme : 950 × 500 px.';
    }
    const ratioMatches = Math.abs(width / height - APP_BANNER_RATIO) / APP_BANNER_RATIO <= 0.005;
    if (ratioMatches) {
      return `Dimensions détectées : ${width} × ${height} px. Le ratio est correct, mais 950 × 500 px est recommandé.`;
    }
    return `Dimensions détectées : ${width} × ${height} px. Ratio non conforme : l’image sera recadrée. Utilisez 950 × 500 px et gardez le texte important au centre.`;
  }

  protected saveAppBanners(): void {
    const banners = this.appBanners();
    if (banners.some((banner) => !banner.imageUrl)) {
      this.feedback.error('Chaque bannière doit avoir une image.');
      return;
    }
    this.isAppBannersLoading.set(true);
    this.adminDashboardService
      .saveAppBanners(banners)
      .pipe(
        catchError(() => {
          this.feedback.error('Impossible d’enregistrer les bannières.');
          return of(null);
        }),
      )
      .subscribe((result) => {
        this.isAppBannersLoading.set(false);
        if (result !== null) this.feedback.success('Bannières enregistrées.');
      });
  }

  private hasRecommendedBannerFormat(width: number | null, height: number | null): boolean {
    return width === APP_BANNER_WIDTH && height === APP_BANNER_HEIGHT;
  }

  private setAppBannerDimensions(index: number, width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.appBanners.update((items) => {
      const current = items[index];
      if (!current || (current.imageWidth === width && current.imageHeight === height)) {
        return items;
      }
      return items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, imageWidth: width, imageHeight: height } : item,
      );
    });
  }

  private readImageDimensions(file: File): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve({ width: image.naturalWidth, height: image.naturalHeight });
      };
      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Image illisible'));
      };
      image.src = objectUrl;
    });
  }

  protected loadArchives(query = {}): void {
    this.isArchivesLoading.set(true);
    this.adminDashboardService
      .getArchives(query)
      .pipe(
        catchError(() => {
          this.isArchivesLoading.set(false);
          this.feedback.error('Impossible de charger les archives admin pour le moment.');
          return of(null);
        }),
      )
      .subscribe((report) => {
        this.archivesReport.set(report);
        this.isArchivesLoading.set(false);
      });
  }

  protected loadRegions(): void {
    this.isRegionsLoading.set(true);
    this.adminDashboardService
      .getRegions()
      .pipe(
        catchError(() => {
          this.isRegionsLoading.set(false);
          this.feedback.error('Impossible de charger les données régionales pour le moment.');
          return of(null);
        }),
      )
      .subscribe((report) => {
        this.regionsReport.set(report);
        this.isRegionsLoading.set(false);
      });
  }

  protected loadServiceStructure(): void {
    this.isStructureLoading.set(true);
    this.adminDashboardService
      .getServiceStructure()
      .pipe(
        catchError(() => {
          this.isStructureLoading.set(false);
          this.feedback.error('Impossible de charger la structure des services pour le moment.');
          return of(null);
        }),
      )
      .subscribe((report) => {
        this.serviceStructureReport.set(report);
        this.isStructureLoading.set(false);
      });
  }

  protected createCategory(payload: AdminCategoryPayload): void {
    this.structureActionId.set('create');
    this.adminDashboardService
      .createCategory(payload)
      .pipe(catchError(() => of(null)))
      .subscribe((result) => this.afterCategoryMutation(!!result, 'Catégorie créée.'));
  }

  protected bulkCreateCategories(payload: AdminCategoryPayload[]): void {
    this.structureActionId.set('bulk-categories');
    this.adminDashboardService
      .bulkCreateCategories(payload)
      .pipe(catchError(() => of(null)))
      .subscribe((result) => this.afterCategoryMutation(!!result, 'Catégories importées.'));
  }

  protected updateCategory(payload: { categoryId: string; payload: AdminCategoryPayload }): void {
    this.structureActionId.set(payload.categoryId);
    this.adminDashboardService
      .updateCategory(payload.categoryId, payload.payload)
      .pipe(catchError(() => of(null)))
      .subscribe((result) => this.afterCategoryMutation(!!result, 'Catégorie mise à jour.'));
  }

  protected updateSubCategorySpace(payload: {
    subCategoryId: string;
    professionalSpaceType:
      | import('../../../data-access/admin.models').AdminProfessionalSpaceType
      | null;
  }): void {
    this.structureActionId.set(payload.subCategoryId);
    this.adminDashboardService
      .updateSubCategorySpace(payload.subCategoryId, payload.professionalSpaceType)
      .pipe(catchError(() => of(null)))
      .subscribe((result) =>
        this.afterCategoryMutation(!!result, 'Type d’espace de la sous-catégorie mis à jour.'),
      );
  }

  protected disableCategory(categoryId: string): void {
    this.structureActionId.set(categoryId);
    this.adminDashboardService
      .disableCategory(categoryId)
      .pipe(catchError(() => of(null)))
      .subscribe((result) => this.afterCategoryMutation(!!result, 'Catégorie désactivée.'));
  }

  protected activateCategory(categoryId: string): void {
    this.structureActionId.set(categoryId);
    this.adminDashboardService
      .activateCategory(categoryId)
      .pipe(catchError(() => of(null)))
      .subscribe((result) => this.afterCategoryMutation(!!result, 'Catégorie activée.'));
  }

  protected deleteEmptyCategory(categoryId: string): void {
    this.structureActionId.set(categoryId);
    this.adminDashboardService
      .deleteEmptyCategory(categoryId)
      .pipe(catchError(() => of(null)))
      .subscribe((result) =>
        this.afterCategoryMutation(!!result, 'Catégorie supprimée définitivement.'),
      );
  }

  protected createSubCategory(payload: AdminSubCategoryPayload): void {
    this.structureActionId.set('subcategory');
    this.adminDashboardService
      .createSubCategory(payload)
      .pipe(catchError(() => of(null)))
      .subscribe((result) => this.afterCategoryMutation(!!result, 'Sous-catégorie créée.'));
  }

  protected bulkCreateSubCategories(payload: AdminSubCategoryPayload[]): void {
    this.structureActionId.set('bulk-subcategories');
    this.adminDashboardService
      .bulkCreateSubCategories(payload)
      .pipe(catchError(() => of(null)))
      .subscribe((result) => this.afterCategoryMutation(!!result, 'Sous-catégories importées.'));
  }

  protected assignSubCategories(payload: { categoryId: string; subCategoryIds: string[] }): void {
    this.structureActionId.set(payload.categoryId);
    this.adminDashboardService
      .assignSubCategories(payload.categoryId, payload.subCategoryIds)
      .pipe(catchError(() => of(null)))
      .subscribe((result) => this.afterCategoryMutation(!!result, 'Sous-catégories affectées.'));
  }

  protected deleteUnusedSubCategory(subCategoryId: string): void {
    this.structureActionId.set(subCategoryId);
    this.adminDashboardService
      .deleteUnusedSubCategory(subCategoryId)
      .pipe(catchError(() => of(null)))
      .subscribe((result) =>
        this.afterCategoryMutation(!!result, 'Sous-catégorie supprimée définitivement.'),
      );
  }

  private afterCategoryMutation(succeeded: boolean, successMessage: string): void {
    this.structureActionId.set(null);
    if (succeeded) {
      this.feedback.success(successMessage);
    } else {
      this.feedback.error('Action impossible sur la structure des services.');
    }
    this.loadServiceStructure();
    this.adminDashboardService
      .getDashboard()
      .pipe(catchError(() => of(null)))
      .subscribe((dashboard) => {
        if (dashboard) this.dashboard.set(dashboard);
      });
  }

  protected loadRevenue(period: AdminRevenuePeriod = this.revenueReport()?.period ?? '12m'): void {
    this.isRevenueLoading.set(true);
    this.adminDashboardService
      .getRevenue(period)
      .pipe(
        catchError(() => {
          this.isRevenueLoading.set(false);
          this.feedback.error('Impossible de charger les indicateurs financiers pour le moment.');
          return of(null);
        }),
      )
      .subscribe((report) => {
        this.revenueReport.set(report);
        this.isRevenueLoading.set(false);
      });
  }

  protected loadDisputes(): void {
    this.disputeNextCursor.set(null);
    this.isDisputesLoading.set(true);
    this.adminDisputesService
      .listOpen(20)
      .pipe(
        catchError(() => {
          this.isDisputesLoading.set(false);
          this.feedback.error('Impossible de charger les litiges admin pour le moment.');
          return of(null);
        }),
      )
      .subscribe((result) => {
        if (result) {
          this.disputeCases.set(result.items);
          this.disputeNextCursor.set(result.nextCursor);
        }
        this.isDisputesLoading.set(false);
      });
  }

  protected loadMoreDisputes(): void {
    const cursor = this.disputeNextCursor();
    if (!cursor || this.isLoadingMoreDisputes()) return;
    this.isLoadingMoreDisputes.set(true);
    this.adminDisputesService
      .listOpen(20, cursor)
      .pipe(
        catchError(() => {
          this.feedback.error('Impossible de charger les litiges suivants.');
          return of(null);
        }),
      )
      .subscribe((result) => {
        if (result) {
          this.disputeCases.update((items) => [
            ...items,
            ...result.items.filter((item) => !items.some((existing) => existing.id === item.id)),
          ]);
          this.disputeNextCursor.set(result.nextCursor);
        }
        this.isLoadingMoreDisputes.set(false);
      });
  }

  private refreshDisputesSilently(): void {
    this.adminDisputesService
      .listOpen(20)
      .pipe(catchError(() => of(null)))
      .subscribe((result) => {
        if (result) {
          this.disputeCases.set(result.items);
          this.disputeNextCursor.set(result.nextCursor);
        }
      });
  }

  protected handleDisputeAction(payload: {
    disputeId: string;
    action:
      | 'review'
      | 'refund-client'
      | 'credit-professional'
      | 'reject'
      | 'message-client'
      | 'message-professional'
      | 'message-both';
    notes?: string;
    clientRefundPercentage?: number;
  }): void {
    this.kycActionId.set(payload.disputeId);
    const request = this.buildDisputeActionRequest(payload);

    request
      .pipe(
        catchError((error: { error?: { message?: string } }) => {
          this.kycActionId.set(null);
          // The server says why (refund refused, wallet already withdrawn...).
          this.feedback.error(
            error.error?.message ?? 'Impossible de traiter ce litige pour le moment.',
          );
          return of(null);
        }),
      )
      .subscribe((updated) => this.afterDisputeMutation(updated, payload.action));
  }

  private buildDisputeActionRequest(payload: {
    disputeId: string;
    action:
      | 'review'
      | 'refund-client'
      | 'credit-professional'
      | 'reject'
      | 'message-client'
      | 'message-professional'
      | 'message-both';
    notes?: string;
    clientRefundPercentage?: number;
  }) {
    if (payload.action === 'refund-client') {
      return this.adminDisputesService.refundClient(
        payload.disputeId,
        payload.notes ?? '',
        payload.clientRefundPercentage,
      );
    }
    if (payload.action === 'credit-professional') {
      return this.adminDisputesService.creditProfessional(
        payload.disputeId,
        payload.notes ?? '',
        payload.clientRefundPercentage,
      );
    }
    if (payload.action === 'message-client') {
      return this.adminDisputesService.sendMessage(
        payload.disputeId,
        'CLIENT',
        payload.notes ?? '',
      );
    }
    if (payload.action === 'message-professional') {
      return this.adminDisputesService.sendMessage(
        payload.disputeId,
        'PRESTATAIRE',
        payload.notes ?? '',
      );
    }
    if (payload.action === 'message-both') {
      return this.adminDisputesService.sendMessage(payload.disputeId, 'TOUS', payload.notes ?? '');
    }
    if (payload.action === 'reject') {
      return this.adminDisputesService.reject(payload.disputeId, payload.notes ?? '');
    }
    return this.adminDisputesService.markInReview(payload.disputeId);
  }

  protected loadDisputeDetail(disputeId: string): void {
    this.adminDisputesService
      .get(disputeId)
      .pipe(catchError(() => of(null)))
      .subscribe((updated) => {
        if (!updated) return;
        this.disputeCases.set(
          this.disputeCases().map((dispute) => (dispute.id === updated.id ? updated : dispute)),
        );
      });
  }

  protected afterDisputeMutation(
    updated: AdminDisputeCase | unknown | null,
    action?: string,
  ): void {
    this.kycActionId.set(null);
    if (updated && this.isAdminDisputeCase(updated)) {
      this.feedback.success('Litige mis à jour avec succès.');
      this.disputeCases.set(
        this.disputeCases().map((dispute) => (dispute.id === updated.id ? updated : dispute)),
      );
    }
    const isMessageAction = action?.startsWith('message-');
    if (isMessageAction) return;

    this.loadDisputes();
    this.adminDashboardService
      .getDashboard()
      .pipe(catchError(() => of(null)))
      .subscribe((dashboard) => {
        if (dashboard) this.dashboard.set(dashboard);
      });
  }

  protected loadProviders(query: AdminProviderListQuery = this.providerQuery()): void {
    this.providerQuery.set({ ...this.providerQuery(), ...query });
    this.isProvidersLoading.set(true);
    this.adminProvidersService
      .list(this.providerQuery())
      .pipe(
        catchError(() => {
          this.isProvidersLoading.set(false);
          this.feedback.error('Impossible de charger les prestataires admin pour le moment.');
          return of(null);
        }),
      )
      .subscribe((result) => {
        if (!result) return;
        this.providerProfiles.set(result.items);
        this.providerPagination.set(result.pagination);
        this.providerStats.set(result.stats ?? null);
        this.isProvidersLoading.set(false);
        const providerId = this.selectedProviderId();
        if (providerId && !this.selectedProviderDetail()) {
          this.loadProviderDetail(providerId);
        }
      });
  }

  protected loadProviderDetail(providerId: string): void {
    this.selectedProviderId.set(providerId);
    this.updateAdminUrl({ section: 'providers', providerId });
    this.adminProvidersService
      .get(providerId)
      .pipe(
        catchError(() => {
          this.feedback.error('Impossible de charger le détail de ce prestataire.');
          return of(null);
        }),
      )
      .subscribe((provider) => this.selectedProviderDetail.set(provider));
  }

  protected closeProviderDetail(): void {
    this.selectedProviderId.set(null);
    this.selectedProviderDetail.set(null);
    this.updateAdminUrl({ section: 'providers', providerId: null });
  }

  protected handleProviderActivation(payload: { providerId: string; active: boolean }): void {
    this.isProviderActionLoading.set(true);
    const request = payload.active
      ? this.adminProvidersService.activate(payload.providerId)
      : this.adminProvidersService.deactivate(payload.providerId);
    request
      .pipe(
        catchError(() => {
          this.feedback.error('Impossible de mettre à jour ce prestataire.');
          return of(null);
        }),
      )
      .subscribe((provider) => this.afterProviderMutation(provider));
  }

  private afterProviderMutation(provider: AdminProviderProfile | null): void {
    this.isProviderActionLoading.set(false);
    if (!provider) return;
    this.feedback.success('Statut du prestataire mis à jour.');
    const query = this.providerQuery();
    const remainsVisible = query.active === undefined || query.active === provider.active;
    const previousProvider = this.providerProfiles().find((item) => item.id === provider.id);

    if (previousProvider && previousProvider.active !== provider.active) {
      this.providerStats.update((stats) =>
        stats
          ? {
              ...stats,
              activeCount: Math.max(0, stats.activeCount + (provider.active ? 1 : -1)),
            }
          : stats,
      );
    }

    if (remainsVisible) {
      this.selectedProviderDetail.set(provider);
      this.providerProfiles.set(
        this.providerProfiles().map((item) =>
          item.id === provider.id ? { ...item, ...provider } : item,
        ),
      );
    } else {
      this.providerProfiles.set(this.providerProfiles().filter((item) => item.id !== provider.id));
      this.providerPagination.update((pagination) =>
        pagination
          ? {
              ...pagination,
              total: Math.max(0, pagination.total - 1),
            }
          : pagination,
      );
      this.closeProviderDetail();
    }

    this.adminDashboardService
      .getDashboard()
      .pipe(catchError(() => of(null)))
      .subscribe((dashboard) => {
        if (dashboard) this.dashboard.set(dashboard);
      });
  }

  private isAdminDisputeCase(value: unknown): value is AdminDisputeCase {
    return typeof value === 'object' && value !== null && 'reservationId' in value;
  }

  private restoreSectionFromUrl(): void {
    const sectionParam = this.route.snapshot.queryParamMap.get('section');
    const legacyUsersSection = sectionParam === 'users';
    const section: AdminSection = legacyUsersSection
      ? 'providers'
      : this.isAdminSection(sectionParam)
        ? sectionParam
        : 'overview';
    const providerId = this.route.snapshot.queryParamMap.get('providerId');
    if (legacyUsersSection) {
      this.updateAdminUrl({ section: 'providers', providerId });
    }
    this.activeSection.set(section);

    if (section === 'providers') {
      this.selectedProviderId.set(providerId);
      this.loadProviders();
      if (providerId) {
        this.loadProviderDetail(providerId);
      }
      return;
    }

    this.loadSectionData(section);
  }

  private updateAdminUrl(params: { section: AdminSection; providerId?: string | null }): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        section: params.section === 'overview' ? null : params.section,
        providerId: params.providerId ?? null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private isAdminSection(value: string | null): value is AdminSection {
    return this.navItems.some((item) => item.key === value);
  }

  protected loadPendingKyc(page = 1): void {
    this.isKycLoading.set(true);
    this.adminKycService
      .listPending(12, (page - 1) * 12)
      .pipe(
        catchError(() => {
          this.isKycLoading.set(false);
          this.feedback.error('Impossible de charger les dossiers KYC pour le moment.');
          return of(null);
        }),
      )
      .subscribe((result) => {
        if (result) {
          this.kycProfiles.set(result.items);
          this.kycPagination.set(result.pagination);
        }
        this.isKycLoading.set(false);
      });
  }

  protected changeKycPage(page: number): void {
    this.loadPendingKyc(page);
  }

  protected approveKyc(profileId: string): void {
    this.kycActionId.set(profileId);
    this.adminKycService
      .approve(profileId)
      .pipe(
        catchError(() => {
          this.kycActionId.set(null);
          this.feedback.error('Impossible d’approuver ce dossier KYC.');
          return of(null);
        }),
      )
      .subscribe((updated) => this.afterKycMutation(updated));
  }

  protected loadKycDetail(profileId: string): void {
    this.adminKycService
      .get(profileId)
      .pipe(catchError(() => of(null)))
      .subscribe((detail) => {
        if (!detail) return;
        this.kycProfiles.set(
          this.kycProfiles().map((profile) => (profile.id === detail.id ? detail : profile)),
        );
      });
  }

  protected rejectKyc(payload: { profileId: string; reason: string }): void {
    this.kycActionId.set(payload.profileId);
    this.adminKycService
      .reject(payload.profileId, payload.reason)
      .pipe(
        catchError((error) => {
          this.kycActionId.set(null);
          this.feedback.error(getHttpErrorMessage(error, 'Impossible de rejeter ce dossier KYC.'));
          return of(null);
        }),
      )
      .subscribe((updated) => this.afterKycMutation(updated));
  }

  protected afterKycMutation(updated: AdminKycProfile | null): void {
    this.kycActionId.set(null);
    if (!updated) return;
    this.feedback.success('Dossier KYC traité avec succès.');
    const remaining = this.kycProfiles().filter((profile) => profile.id !== updated.id);
    this.kycProfiles.set(remaining);
    this.kycPagination.update((pagination) =>
      pagination ? { ...pagination, total: Math.max(0, pagination.total - 1) } : null,
    );
    const dashboard = this.dashboard();
    if (!dashboard) return;
    this.dashboard.set({
      ...dashboard,
      kyc: {
        ...dashboard.kyc,
        pending: Math.max(0, dashboard.kyc.pending - 1),
      },
      overview: {
        ...dashboard.overview,
      },
    });
    const pagination = this.kycPagination();
    if (remaining.length === 0 && pagination?.page && pagination.page > 1) {
      this.loadPendingKyc(pagination.page - 1);
    } else if (pagination?.hasNext) {
      this.loadPendingKyc(pagination.page);
    }
  }

  protected loadMedicalCredentials(page = 1): void {
    this.isMedicalLoading.set(true);
    this.adminMedicalCredentialsService
      .listPending(12, (page - 1) * 12)
      .pipe(
        catchError(() => {
          this.isMedicalLoading.set(false);
          this.feedback.error('Impossible de charger les diplômes médecins pour le moment.');
          return of(null);
        }),
      )
      .subscribe((result) => {
        if (result) {
          this.medicalCredentialProfiles.set(result.items);
          this.medicalCredentialPagination.set(result.pagination);
        }
        this.isMedicalLoading.set(false);
      });
  }

  protected changeMedicalCredentialPage(page: number): void {
    this.loadMedicalCredentials(page);
  }

  protected certifyMedical(profileId: string): void {
    this.kycActionId.set(profileId);
    this.adminMedicalCredentialsService
      .certify(profileId)
      .pipe(
        catchError(() => {
          this.kycActionId.set(null);
          this.feedback.error('Impossible de certifier ce médecin.');
          return of(null);
        }),
      )
      .subscribe((updated) => this.afterMedicalMutation(updated?.professionalId ?? null));
  }

  protected rejectMedical(payload: { profileId: string; reason: string }): void {
    this.kycActionId.set(payload.profileId);
    this.adminMedicalCredentialsService
      .reject(payload.profileId, payload.reason)
      .pipe(
        catchError((error) => {
          this.kycActionId.set(null);
          this.feedback.error(
            getHttpErrorMessage(error, 'Impossible de rejeter ce diplôme médecin.'),
          );
          return of(null);
        }),
      )
      .subscribe((updated) => this.afterMedicalMutation(updated?.professionalId ?? null));
  }

  protected afterMedicalMutation(profileId: string | null): void {
    this.kycActionId.set(null);
    if (!profileId) return;
    this.feedback.success('Dossier médecin traité avec succès.');
    const dashboard = this.dashboard();
    const remaining = this.medicalCredentialProfiles().filter(
      (profile) => profile.id !== profileId,
    );
    this.medicalCredentialProfiles.set(remaining);
    const medicalPagination = this.medicalCredentialPagination();
    if (medicalPagination) {
      const currentPage = medicalPagination.page;
      const nextPage = remaining.length === 0 && currentPage > 1 ? currentPage - 1 : currentPage;
      this.loadMedicalCredentials(nextPage);
      this.medicalCredentialPagination.update((pagination) =>
        pagination
          ? {
              ...pagination,
              total: Math.max(0, pagination.total - 1),
              totalPages: Math.ceil(Math.max(0, pagination.total - 1) / pagination.limit),
            }
          : null,
      );
    }
    if (!dashboard) return;
    this.dashboard.set({
      ...dashboard,
      kyc: {
        ...dashboard.kyc,
        pending: Math.max(0, dashboard.kyc.pending - 1),
      },
    });
    this.kycProfiles.set(this.kycProfiles().filter((profile) => profile.id !== profileId));
  }

  protected formatMetric(value: number, unit?: string): string {
    if (unit === 'FCFA') {
      if (value >= 1_000_000) {
        return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(value / 1_000_000)} M FCFA`;
      }
      return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(value)} FCFA`;
    }

    if (value >= 1_000_000) {
      return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(value / 1_000_000)} Millions`;
    }

    return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(value);
  }

  protected formatBadge(value: number): string {
    if (value >= 1_000_000) {
      return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(value / 1_000_000)}M`;
    }
    if (value >= 1_000) {
      return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(value / 1_000)}K`;
    }
    return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(value);
  }
}
