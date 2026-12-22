import { AuthSessionService } from '../../../../../core/auth/auth-session.service';
import {
  MERCHANT_MAP_IMAGES,
  applyMerchantAvatarStyle,
} from '../../../../../shared/maps/merchant-map-assets';
import { MapProviderService } from '../../../../../shared/maps/map-provider.service';
import { renderGeoapifyMerchantMap } from '../../../../../shared/maps/geoapify-merchant-map';
import type * as Leaflet from 'leaflet';
import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { finalize } from 'rxjs';
import { BackNavigationService } from '../../../../../core/navigation/back-navigation.service';
import { SenegalGeolocationService } from '../../../../../core/location/senegal-geolocation.service';
import { MapsApiService } from '../../../../../shared/maps/maps-api.service';
import { AppPaginationComponent } from '../../../../../shared/ui/app-pagination/app-pagination.component';
import {
  AppointmentTrackingStep,
  AppointmentTrackingStepperComponent,
} from '../../../../appointments/presentation/components/appointment-tracking-stepper/appointment-tracking-stepper.component';
import {
  GoogleMapsLoaderService,
  GoogleMapsMapInstance,
} from '../../../../../shared/maps/google-maps-loader.service';
import {
  MaterialOrdersService,
  NearbyHardwareStore,
} from '../../../data-access/material-orders.service';

@Component({
  selector: 'app-hardware-store-selection-page',
  standalone: true,
  imports: [
    CommonModule,
    LucideAngularModule,
    AppointmentTrackingStepperComponent,
    AppPaginationComponent,
  ],
  templateUrl: './hardware-store-selection-page.component.html',
  styleUrl: './hardware-store-selection-page.component.scss',
})
export class HardwareStoreSelectionPageComponent implements AfterViewInit, OnDestroy {
  @ViewChild('map') private mapElement?: ElementRef<HTMLElement>;

  private readonly orders = inject(MaterialOrdersService);
  private readonly maps = inject(GoogleMapsLoaderService);
  private readonly mapProvider = inject(MapProviderService);
  private leafletMap: Leaflet.Map | null = null;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly backNavigation = inject(BackNavigationService);
  private readonly geolocation = inject(SenegalGeolocationService);
  private readonly mapsApi = inject(MapsApiService);
  private readonly authSession = inject(AuthSessionService);
  protected readonly needsManualLocation = signal(false);
  protected readonly manualAddress = signal('');
  protected readonly locatingAddress = signal(false);

  protected readonly steps: AppointmentTrackingStep[] = [
    { label: 'Quincaillerie', icon: 'circle', state: 'active' },
    { label: 'Matériel', icon: 'circle', state: 'pending' },
    { label: 'Paiement', icon: 'circle', state: 'pending' },
    { label: 'Livraison', icon: 'circle', state: 'pending' },
  ];

  protected readonly stores = signal<NearbyHardwareStore[]>([]);
  protected readonly page = signal(1);
  protected readonly pageSize = 8;
  protected readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.stores().length / this.pageSize)),
  );
  protected readonly effectivePage = computed(() => Math.min(this.page(), this.totalPages()));
  protected readonly visibleStores = computed(() => {
    const start = (this.effectivePage() - 1) * this.pageSize;
    return this.stores().slice(start, start + this.pageSize);
  });
  protected readonly selected = signal<NearbyHardwareStore | null>(null);
  protected readonly loading = signal(true);
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  private position: { latitude: number; longitude: number } | null = null;
  private readonly markerElements = new Map<string, HTMLButtonElement>();

  protected changePage(page: number): void {
    if (page >= 1 && page <= this.totalPages()) this.page.set(page);
  }

  ngOnDestroy(): void {
    this.leafletMap?.remove();
  }

  ngAfterViewInit(): void {
    const reservationId = this.route.snapshot.queryParamMap.get('reservationId');
    if (reservationId) {
      this.orders.getEligibility(reservationId).subscribe({
        next: (eligibility) => {
          if (eligibility.existingOrder) {
            void this.router.navigate(['/material-orders', eligibility.existingOrder.id], {
              queryParams: { returnUrl: this.route.snapshot.queryParamMap.get('returnUrl') },
              replaceUrl: true,
            });
            return;
          }
          this.startSelection();
        },
        error: () => this.startSelection(),
      });
      return;
    }

    this.startSelection();
  }

  private startSelection(): void {
    void this.mapProvider.config().then((config) => {
      if (config.provider === 'google') void this.maps.load().catch(() => undefined);
    });
    void this.geolocation
      .getCurrentPosition()
      .then((position) => {
        this.position = position;
        this.load();
      })
      .catch(() => {
        // Without GPS the client can still search around a neighbourhood or a city.
        this.loading.set(false);
        this.needsManualLocation.set(true);
        this.error.set('Position non disponible. Indiquez votre quartier ou votre ville.');
        // Fall back on the address saved in the profile, so the list shows without typing.
        const savedAddress = this.authSession.currentUser()?.address?.trim();
        if (savedAddress && savedAddress !== 'Adresse non renseignée') {
          this.manualAddress.set(savedAddress);
          this.searchByAddress();
        }
      });
  }

  protected searchByAddress(): void {
    const address = this.manualAddress().trim();
    if (!address || this.locatingAddress()) return;
    this.locatingAddress.set(true);
    this.error.set(null);
    this.mapsApi
      .geocodeAddress(`${address}, Sénégal`)
      .pipe(finalize(() => this.locatingAddress.set(false)))
      .subscribe({
        next: (place) => {
          if (!place) {
            this.error.set(
              'Adresse introuvable. Essayez avec le nom de votre quartier ou de votre ville.',
            );
            return;
          }
          this.position = { latitude: place.latitude, longitude: place.longitude };
          this.needsManualLocation.set(false);
          this.loading.set(true);
          this.load();
        },
        error: () =>
          this.error.set(
            'Recherche impossible pour le moment. Vérifiez votre connexion et réessayez.',
          ),
      });
  }

  protected choose(store: NearbyHardwareStore): void {
    this.selected.set(store);
    this.syncMarkerSelection();
  }

  protected goBack(): void {
    const reservationId = this.route.snapshot.queryParamMap.get('reservationId');
    this.backNavigation.back(
      this.route.snapshot.queryParamMap.get('returnUrl'),
      reservationId ? `/appointments/${reservationId}` : '/appointments',
      { preferReturnUrl: true },
    );
  }

  protected send(): void {
    const reservationId = this.route.snapshot.queryParamMap.get('reservationId');
    const store = this.selected();
    if (!reservationId || !store || this.sending()) return;
    this.sending.set(true);
    this.error.set(null);
    this.orders
      .create(reservationId, store.id)
      .pipe(finalize(() => this.sending.set(false)))
      .subscribe({
        next: (order) => void this.router.navigate(['/material-orders', order.id]),
        error: (error: { error?: { message?: string } }) =>
          this.error.set(
            error.error?.message ??
              "Impossible d'envoyer la liste de matériel à cette quincaillerie.",
          ),
      });
  }

  private load(): void {
    if (!this.position) return;
    this.orders
      .listNearby(this.position)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: async (stores) => {
          this.stores.set(stores);
          this.page.set(1);
          this.selected.set(stores[0] ?? null);
          await this.renderMap(stores);
        },
        error: () => this.error.set('Impossible de charger les quincailleries proches.'),
      });
  }

  private async renderMap(stores: NearbyHardwareStore[]): Promise<void> {
    const element = this.mapElement?.nativeElement;
    if (!element || !this.position) return;
    try {
      if ((await this.mapProvider.config()).provider === 'geoapify') {
        this.leafletMap?.remove();
        this.markerElements.clear();
        this.leafletMap = await renderGeoapifyMerchantMap(
          element,
          this.position,
          stores,
          this.mapProvider,
          (store) => {
            const marker = this.createHardwareStoreMarker(store);
            this.markerElements.set(store.id, marker);
            return marker;
          },
          (store) => this.choose(store),
        );
        this.syncMarkerSelection();
        return;
      }
      const google = await this.maps.load();
      const map = new google.maps.Map(element, {
        center: { lat: this.position.latitude, lng: this.position.longitude },
        zoom: 13,
        disableDefaultUI: true,
        zoomControl: true,
        mapId: google.mapId,
      }) as GoogleMapsMapInstance;
      const Marker = google.maps.marker?.AdvancedMarkerElement;
      if (!Marker) return;
      this.markerElements.clear();
      for (const store of stores) {
        const content = this.createHardwareStoreMarker(store);
        new Marker({
          map,
          position: { lat: store.latitude, lng: store.longitude },
          title: store.name,
          content,
          anchorLeft: '-50%',
          anchorTop: '-100%',
          zIndex: 20,
        });
        content.addEventListener('click', (event) => {
          event.stopPropagation();
          this.choose(store);
        });
        this.markerElements.set(store.id, content);
      }
      this.syncMarkerSelection();
      this.syncMarkerZoom(map);
      map.addListener('zoom_changed', () => this.syncMarkerZoom(map));
    } catch {
      this.error.set('La carte est momentanément indisponible.');
    }
  }

  private createHardwareStoreMarker(store: NearbyHardwareStore): HTMLButtonElement {
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = 'hardware-map-marker';
    marker.title = store.name;
    marker.setAttribute('aria-label', `Sélectionner ${store.name}`);

    const icon = document.createElement('span');
    icon.className = 'hardware-map-marker__icon';
    applyMerchantAvatarStyle(icon, 'MATERIAL');
    const image = document.createElement('img');
    image.src = MERCHANT_MAP_IMAGES.MATERIAL;
    image.alt = '';
    image.setAttribute('aria-hidden', 'true');
    icon.append(image);

    const label = document.createElement('span');
    label.className = 'hardware-map-marker__label';
    label.textContent = store.name;
    marker.append(icon, label);
    return marker;
  }

  private syncMarkerSelection(): void {
    const selectedId = this.selected()?.id;
    for (const [storeId, marker] of this.markerElements) {
      const isSelected = storeId === selectedId;
      marker.classList.toggle('is-selected', isSelected);
      marker.setAttribute('aria-pressed', String(isSelected));
    }
  }

  private syncMarkerZoom(map: GoogleMapsMapInstance): void {
    const zoom = map.getZoom?.() ?? 13;
    const scale = Math.min(1.35, Math.max(0.65, 0.76 + (zoom - 10) * 0.08));
    for (const marker of this.markerElements.values()) {
      marker.style.setProperty('--map-zoom-scale', scale.toFixed(2));
    }
  }
}
