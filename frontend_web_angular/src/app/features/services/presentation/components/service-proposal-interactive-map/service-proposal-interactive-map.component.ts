import { geoapifyTileUrl, GEOAPIFY_ATTRIBUTION } from '../../../../../shared/maps/geoapify-tiles';
import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import type * as Leaflet from 'leaflet';
import { firstValueFrom } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LucideAngularModule } from 'lucide-angular';
import {
  GoogleMapsAdvancedMarkerInstance,
  GoogleMapsAutocompleteSessionToken,
  GoogleMapsLoaderService,
  GoogleMapsPlace,
  GoogleMapsPlacePrediction,
  GoogleMapsRuntime,
} from '../../../../../shared/maps/google-maps-loader.service';
import { MapCoordinate } from '../../../../../shared/maps/map.models';
import { MapsApiService } from '../../../../../shared/maps/maps-api.service';
import { MapProviderService } from '../../../../../shared/maps/map-provider.service';
import { loadLeaflet } from '../../../../../shared/maps/leaflet-loader';

type MapStyle = 'roadmap' | 'satellite';
type GoogleMapInstance = {
  setCenter: (coordinate: { lat: number; lng: number }) => void;
  setZoom: (zoom: number) => void;
  setMapTypeId: (type: MapStyle) => void;
  addListener: (
    eventName: string,
    handler: (event: { latLng?: { lat: () => number; lng: () => number } }) => void,
  ) => void;
};
type AddressSuggestion = {
  id: string;
  label: string;
  prediction?: GoogleMapsPlacePrediction;
  coordinate?: MapCoordinate;
};

export type ServiceProposalMapAddressSelection = {
  address: string;
  coordinate: MapCoordinate;
};

@Component({
  selector: 'app-service-proposal-interactive-map',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './service-proposal-interactive-map.component.html',
  styleUrl: './service-proposal-interactive-map.component.scss',
})
export class ServiceProposalInteractiveMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('mapContainer') private readonly mapContainer?: ElementRef<HTMLDivElement>;
  @ViewChild('fallbackMapContainer')
  private readonly fallbackMapContainer?: ElementRef<HTMLDivElement>;

  @Input() address = '';
  @Input() selectedCoordinate: MapCoordinate | null = null;
  @Input() expanded = false;
  @Output() readonly addressSelected = new EventEmitter<string>();
  @Output() readonly addressResolved = new EventEmitter<ServiceProposalMapAddressSelection>();
  @Output() readonly expandedChange = new EventEmitter<boolean>();

  protected searchQuery = '';
  protected loading = true;
  protected isSearching = false;
  protected geocodingStatus = '';
  protected mapStyle: MapStyle = 'roadmap';
  protected readonly addressSuggestions = signal<AddressSuggestion[]>([]);
  protected readonly isLoadingSuggestions = signal(false);

  private readonly zone = inject(NgZone);
  private readonly googleMaps = inject(GoogleMapsLoaderService);
  private readonly mapsApi = inject(MapsApiService);
  private readonly mapProvider = inject(MapProviderService);
  private geoapifyKey = '';
  protected isGeoapify = false;
  private readonly cdr = inject(ChangeDetectorRef);
  protected mapUnavailable = '';
  private readonly dakarCoords: MapCoordinate = {
    latitude: 14.7167,
    longitude: -17.4677,
  };
  protected hasGoogleMap = true;
  protected hasLeafletMap = false;
  private leafletMap: Leaflet.Map | null = null;
  private leafletMarker: Leaflet.CircleMarker | null = null;
  private leafletRuntime: typeof Leaflet | null = null;
  private map: GoogleMapInstance | null = null;
  private marker: GoogleMapsAdvancedMarkerInstance | null = null;
  private autocompleteSessionToken: GoogleMapsAutocompleteSessionToken | null = null;
  private google: GoogleMapsRuntime | null = null;
  private resizeTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private autocompleteTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private autocompleteRequestId = 0;
  private reverseGeocodeRequestId = 0;
  private mapLoadStarted = false;
  private resizeObserver: ResizeObserver | null = null;
  private refreshAnimationFrameId: number | null = null;

  constructor() {
    this.googleMaps.authenticationFailed$.pipe(takeUntilDestroyed()).subscribe(() => {
      this.zone.run(() => {
        if (this.marker) this.marker.map = null;
        this.marker = null;
        this.map = null;
        this.showMapUnavailable('Carte Google Maps indisponible.');
      });
    });
  }

  ngAfterViewInit(): void {
    this.searchQuery = this.address;
    this.observeMapContainer();
    this.loadMap();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['address'] && changes['address'].currentValue !== this.searchQuery) {
      this.searchQuery = changes['address'].currentValue || '';
    }

    if (changes['selectedCoordinate']) {
      if (this.selectedCoordinate) this.focusSelectedCoordinate();
      else this.clearSelectedCoordinate();
    }

    if (changes['expanded']) {
      this.refreshMapViewport(320);
    }
  }

  ngOnDestroy(): void {
    if (this.resizeTimeoutId) {
      clearTimeout(this.resizeTimeoutId);
    }
    if (this.autocompleteTimeoutId) {
      clearTimeout(this.autocompleteTimeoutId);
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }
    if (this.refreshAnimationFrameId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.refreshAnimationFrameId);
    }
    if (this.marker) {
      this.marker.map = null;
    }
    this.marker = null;
    this.map = null;
    this.leafletMap?.remove();
    this.leafletMap = null;
    this.leafletMarker = null;
    this.leafletRuntime = null;
    this.autocompleteSessionToken = null;
  }

  protected updateSearch(value: string): void {
    this.searchQuery = value;
    this.addressSelected.emit(value);
    this.geocodingStatus = value.trim() ? this.statusLabel(value) : '';
    this.scheduleAutocomplete(value);
  }

  protected showAddressSuggestions(): void {
    if (this.searchQuery.trim().length >= 2) {
      this.scheduleAutocomplete(this.searchQuery, 0);
    }
  }

  protected hideAddressSuggestionsSoon(): void {
    setTimeout(() => {
      this.addressSuggestions.set([]);
    }, 160);
  }

  protected selectAddressSuggestion(suggestion: AddressSuggestion): void {
    if (suggestion.coordinate) {
      const { latitude, longitude } = suggestion.coordinate;
      this.searchQuery = suggestion.label;
      this.addressSuggestions.set([]);
      this.placeFallbackMarker(latitude, longitude);
      this.leafletMap?.setView([latitude, longitude], 16);
      this.applyAddress(suggestion.label, suggestion.coordinate);
      this.geocodingStatus = this.statusLabel(suggestion.label);
    } else if (suggestion.prediction) {
      void this.selectAutocompletePlace(suggestion.prediction);
    }
  }

  protected submitSearch(): void {
    const query = this.searchQuery.trim();
    if (!query) return;

    this.isSearching = true;
    this.mapsApi.geocodeAddress(query).subscribe({
      next: (result) => {
        this.isSearching = false;
        if (!result) {
          this.geocodingStatus = this.isGeoapify
            ? 'Adresse introuvable'
            : 'Adresse introuvable sur Google Maps';
          this.applyAddress(query);
          return;
        }
        this.placeMarker(result.latitude, result.longitude);
        this.placeFallbackMarker(result.latitude, result.longitude);
        this.map?.setCenter(this.toGooglePoint(result));
        this.map?.setZoom(16);
        this.leafletMap?.setView([result.latitude, result.longitude], 16);
        this.applyAddress(result.formattedAddress, result);
        this.geocodingStatus = this.statusLabel(result.formattedAddress);
      },
      error: () => {
        this.isSearching = false;
        this.geocodingStatus = this.isGeoapify
          ? "Recherche d'adresse indisponible"
          : 'Recherche Google Maps indisponible';
        this.applyAddress(query);
      },
    });
  }

  protected setMapStyle(style: MapStyle): void {
    if (this.mapStyle === style) {
      return;
    }
    this.mapStyle = style;
    this.map?.setMapTypeId(style);
  }

  protected toggleExpanded(): void {
    this.expandedChange.emit(!this.expanded);
  }

  private loadMap(): void {
    if (this.mapLoadStarted) return;
    this.mapLoadStarted = true;
    void this.mapProvider
      .config()
      .then((config) => {
        if (config.provider === 'geoapify') {
          this.isGeoapify = true;
          this.geoapifyKey = config.geoapifyBrowserApiKey;
          if (!this.geoapifyKey) {
            this.zone.run(() => this.showMapUnavailable('Clé navigateur Geoapify manquante.'));
            return;
          }
          this.zone.run(() => {
            this.loading = false;
            this.hasGoogleMap = false;
            this.geocodingStatus = 'Cliquez sur la carte pour choisir l’adresse.';
            this.cdr.detectChanges();
            void this.initializeGeoapifyMap();
          });
          return;
        }
        this.googleMaps
          .load()
          .then((google) => {
            this.google = google;
            this.hasGoogleMap = true;
            this.initializeMapWhenReady();
          })
          .catch(() =>
            this.zone.run(() => this.showMapUnavailable('Carte Google Maps indisponible.')),
          );
      })
      .catch(() =>
        this.zone.run(() => this.showMapUnavailable('Configuration de la carte indisponible.')),
      );
  }

  private showMapUnavailable(message: string): void {
    this.loading = false;
    this.hasGoogleMap = false;
    this.mapUnavailable = message;
    this.cdr.detectChanges();
  }

  private async initializeGeoapifyMap(): Promise<void> {
    if (this.leafletMap) return;
    const container = this.fallbackMapContainer?.nativeElement;
    if (!container) return;
    try {
      const leaflet = await loadLeaflet();
      if (!container.isConnected || this.leafletMap) return;
      const map = leaflet
        .map(container, { zoomControl: true })
        .setView([this.dakarCoords.latitude, this.dakarCoords.longitude], 13);
      leaflet
        .tileLayer(geoapifyTileUrl(this.geoapifyKey), {
          maxZoom: 19,
          attribution: GEOAPIFY_ATTRIBUTION,
        })
        .addTo(map);
      map.on('click', (event: Leaflet.LeafletMouseEvent) => {
        this.zone.run(() => this.selectCoordinates(event.latlng.lat, event.latlng.lng));
      });
      this.leafletMap = map;
      this.leafletRuntime = leaflet;
      this.hasLeafletMap = true;
      this.focusSelectedCoordinate();
      this.cdr.markForCheck();
      setTimeout(() => map.invalidateSize(), 0);
    } catch {
      this.hasLeafletMap = false;
      this.mapUnavailable = 'Carte Geoapify indisponible.';
      this.cdr.markForCheck();
    }
  }

  private placeFallbackMarker(lat: number, lng: number): void {
    if (!this.leafletMap || !this.leafletRuntime) return;
    if (this.leafletMarker) this.leafletMarker.setLatLng([lat, lng]);
    else {
      this.leafletMarker = this.leafletRuntime
        .circleMarker([lat, lng], {
          radius: 9,
          color: '#ffffff',
          weight: 3,
          fillColor: '#865221',
          fillOpacity: 1,
        })
        .addTo(this.leafletMap);
    }
  }

  private observeMapContainer(): void {
    const container = this.mapContainer?.nativeElement;
    if (!container || typeof ResizeObserver === 'undefined') return;

    this.resizeObserver = new ResizeObserver(() => {
      if (!this.map) {
        this.initializeMapWhenReady();
        return;
      }
      this.refreshMapViewport();
    });
    this.resizeObserver.observe(container);
  }

  private initializeMapWhenReady(): void {
    const google = this.google;
    const container = this.mapContainer?.nativeElement;
    if (!google || !container || this.map) return;

    const { width, height } = container.getBoundingClientRect();
    if (width < 40 || height < 40) {
      this.refreshMapViewport(80);
      return;
    }

    this.zone.runOutsideAngular(() => {
      const map = new google.maps.Map(container, {
        center: this.toGooglePoint(this.dakarCoords),
        zoom: 13,
        mapTypeId: this.mapStyle,
        disableDefaultUI: true,
        zoomControl: true,
        fullscreenControl: false,
        streetViewControl: false,
        mapTypeControl: false,
        clickableIcons: false,
        mapId: google.mapId,
      }) as GoogleMapInstance;

      this.map = map;
      this.focusSelectedCoordinate();
      map.addListener('click', (event) => {
        const lat = event.latLng?.lat();
        const lng = event.latLng?.lng();
        if (typeof lat === 'number' && typeof lng === 'number') {
          this.zone.run(() => this.selectCoordinates(lat, lng));
        }
      });

      this.zone.run(() => {
        this.loading = false;
        this.geocodingStatus = this.address ? this.statusLabel(this.address) : '';
        if (this.searchQuery.trim().length >= 2) {
          this.scheduleAutocomplete(this.searchQuery, 0);
        }
        this.cdr.markForCheck();
      });

      this.refreshMapViewport();
    });
  }

  private refreshMapViewport(delayMs = 0): void {
    if (this.resizeTimeoutId) {
      clearTimeout(this.resizeTimeoutId);
    }

    const refresh = () => {
      if (this.refreshAnimationFrameId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(this.refreshAnimationFrameId);
      }

      if (typeof window === 'undefined') {
        this.forceMapRefresh();
        return;
      }

      this.refreshAnimationFrameId = window.requestAnimationFrame(() => {
        this.refreshAnimationFrameId = null;
        this.initializeMapWhenReady();
        this.forceMapRefresh();
      });
    };

    if (delayMs > 0) {
      this.resizeTimeoutId = setTimeout(refresh, delayMs);
      return;
    }

    refresh();
  }

  private forceMapRefresh(): void {
    this.leafletMap?.invalidateSize();
    if (!this.map) return;

    const eventApi = this.google?.maps.event as
      | ({ trigger?: (instance: object, eventName: string) => void } & object)
      | undefined;
    eventApi?.trigger?.(this.map as object, 'resize');
    this.map.setCenter(this.markerPosition() ?? this.toGooglePoint(this.dakarCoords));
    this.map.setMapTypeId(this.mapStyle);
  }

  private markerPosition(): { lat: number; lng: number } | null {
    const position = this.marker?.position;
    if (!position) return null;

    if (
      typeof (position as { lat?: unknown }).lat === 'number' &&
      typeof (position as { lng?: unknown }).lng === 'number'
    ) {
      return position as { lat: number; lng: number };
    }

    const lat = (position as { lat?: unknown }).lat;
    const lng = (position as { lng?: unknown }).lng;
    if (typeof lat === 'function' && typeof lng === 'function') {
      const latitude = lat();
      const longitude = lng();
      return typeof latitude === 'number' && typeof longitude === 'number'
        ? { lat: latitude, lng: longitude }
        : null;
    }

    return null;
  }

  private placeMarker(lat: number, lng: number, label = 'Adresse sélectionnée'): void {
    const AdvancedMarkerElement = this.google?.maps.marker?.AdvancedMarkerElement;
    if (!AdvancedMarkerElement || !this.map) return;
    const position = { lat, lng };

    if (this.marker) {
      this.marker.position = position;
      this.updateMarkerLabel(label);
      return;
    }

    const content = this.createMarkerContent(label);
    this.marker = new AdvancedMarkerElement({
      position,
      map: this.map,
      title: label,
      content,
    });
  }

  private focusSelectedCoordinate(): void {
    const coordinate = this.selectedCoordinate;
    if (
      !coordinate ||
      !Number.isFinite(coordinate.latitude) ||
      !Number.isFinite(coordinate.longitude) ||
      Math.abs(coordinate.latitude) > 90 ||
      Math.abs(coordinate.longitude) > 180
    ) {
      return;
    }

    const point = { lat: coordinate.latitude, lng: coordinate.longitude };
    const markerLabel = this.markerAddressLabel(this.address.trim() || 'Position actuelle');
    this.placeMarker(point.lat, point.lng, markerLabel);
    this.placeFallbackMarker(point.lat, point.lng);
    this.map?.setCenter(point);
    this.map?.setZoom(16);
    this.leafletMap?.setView([point.lat, point.lng], 16);
  }

  private clearSelectedCoordinate(): void {
    if (this.marker) {
      this.marker.map = null;
      this.marker = null;
    }
    this.leafletMarker?.remove();
    this.leafletMarker = null;
  }

  private createMarkerContent(label: string): HTMLElement {
    const content = document.createElement('div');
    content.className = 'jokko-map-marker';
    content.innerHTML = `
      <b>${this.escapeHtml(label)}</b>
      <span></span>
      <i></i>
    `;
    return content;
  }

  private updateMarkerLabel(label: string): void {
    const content = this.marker?.content as HTMLElement | null | undefined;
    const labelElement = content?.querySelector('b');
    if (labelElement) {
      labelElement.textContent = label;
    }
    if (this.marker) {
      this.marker.title = label;
    }
  }

  private scheduleAutocomplete(value: string, delay = 220): void {
    if (this.autocompleteTimeoutId) {
      clearTimeout(this.autocompleteTimeoutId);
    }

    const query = value.trim();
    if (query.length < 2) {
      this.addressSuggestions.set([]);
      this.isLoadingSuggestions.set(false);
      return;
    }

    this.autocompleteTimeoutId = setTimeout(() => {
      void this.loadAddressSuggestions(query);
    }, delay);
  }

  private async loadAddressSuggestions(query: string): Promise<void> {
    if (this.isGeoapify) {
      const requestId = ++this.autocompleteRequestId;
      this.isLoadingSuggestions.set(true);
      try {
        const results = await firstValueFrom(this.mapsApi.autocomplete(query));
        if (requestId !== this.autocompleteRequestId) return;
        this.addressSuggestions.set(
          results.map((result, index) => ({
            id: result.placeId || `${query}-${index}`,
            label: result.formattedAddress,
            coordinate: { latitude: result.latitude, longitude: result.longitude },
          })),
        );
      } catch {
        if (requestId === this.autocompleteRequestId) this.addressSuggestions.set([]);
      } finally {
        if (requestId === this.autocompleteRequestId) this.isLoadingSuggestions.set(false);
      }
      return;
    }
    const places = this.google?.maps.places;
    if (!places?.AutocompleteSuggestion || !places.AutocompleteSessionToken) {
      this.addressSuggestions.set([]);
      return;
    }

    const requestId = ++this.autocompleteRequestId;
    this.isLoadingSuggestions.set(true);
    this.autocompleteSessionToken ??= new places.AutocompleteSessionToken();

    try {
      const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: query,
        includedRegionCodes: ['sn'],
        language: 'fr',
        region: 'sn',
        sessionToken: this.autocompleteSessionToken,
      });
      if (requestId !== this.autocompleteRequestId) return;

      this.zone.run(() => {
        this.addressSuggestions.set(
          suggestions
            .flatMap((suggestion, index): AddressSuggestion[] => {
              const prediction = suggestion.placePrediction;
              if (!prediction) return [];
              return [
                {
                  id: prediction.placeId || `${query}-${index}`,
                  label: prediction.text.toString(),
                  prediction,
                },
              ];
            })
            .slice(0, 6),
        );
      });
    } catch {
      if (requestId === this.autocompleteRequestId) {
        this.zone.run(() => {
          this.addressSuggestions.set([]);
        });
      }
    } finally {
      if (requestId === this.autocompleteRequestId) {
        this.zone.run(() => {
          this.isLoadingSuggestions.set(false);
        });
      }
    }
  }

  private async selectAutocompletePlace(prediction: GoogleMapsPlacePrediction): Promise<void> {
    const place = prediction.toPlace();

    await place.fetchFields({
      fields: ['displayName', 'formattedAddress', 'location'],
    });
    const location = place.location;
    if (!location) return;

    this.zone.run(() => {
      const address = place.formattedAddress || place.displayName || this.searchQuery;
      this.searchQuery = address;
      this.addressSuggestions.set([]);
      this.autocompleteSessionToken = null;
      this.placeMarker(location.lat(), location.lng(), this.markerAddressLabel(address));
      this.map?.setCenter({ lat: location.lat(), lng: location.lng() });
      this.map?.setZoom(16);
      this.applyAddress(address, {
        latitude: location.lat(),
        longitude: location.lng(),
      });
      this.geocodingStatus = this.statusLabel(address);
    });
  }

  private selectCoordinates(lat: number, lng: number): void {
    this.addressSuggestions.set([]);
    this.autocompleteSessionToken = null;

    const coordinate: MapCoordinate = { latitude: lat, longitude: lng };
    const fallbackAddress = this.coordinateAreaLabel(lat, lng);
    const requestId = ++this.reverseGeocodeRequestId;

    this.placeMarker(lat, lng, 'Recherche de l’adresse…');
    this.placeFallbackMarker(lat, lng);
    this.searchQuery = fallbackAddress;
    this.applyAddress(fallbackAddress, coordinate);
    this.geocodingStatus = 'Recherche de l’adresse…';

    this.mapsApi.reverseGeocode(coordinate).subscribe({
      next: (result) => {
        if (requestId !== this.reverseGeocodeRequestId) return;
        const address = this.humanAddressLabel(result?.formattedAddress || fallbackAddress);
        this.updateMarkerLabel(this.markerAddressLabel(address));
        this.applyAddress(address, coordinate);
        this.geocodingStatus = this.statusLabel(address);
      },
      error: () => {
        if (requestId !== this.reverseGeocodeRequestId) return;
        this.updateMarkerLabel(this.markerAddressLabel(fallbackAddress));
        this.applyAddress(fallbackAddress, coordinate);
        this.geocodingStatus = this.statusLabel(fallbackAddress);
      },
    });
  }

  private applyAddress(value: string, coordinate?: MapCoordinate): void {
    this.searchQuery = value;
    this.addressSelected.emit(value);
    if (coordinate) {
      this.addressResolved.emit({ address: value, coordinate });
    }
  }

  private statusLabel(value: string): string {
    return value ? `Adresse sélectionnée: ${this.humanAddressLabel(value)}` : '';
  }

  private humanAddressLabel(value: string): string {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .join(', ');
  }

  private coordinateAreaLabel(_lat: number, _lng: number): string {
    return 'Zone sélectionnée sur la carte, Dakar, Sénégal';
  }

  private markerAddressLabel(value: string): string {
    const parts = value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    return parts.join(', ') || 'Adresse sélectionnée';
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  private toGooglePoint(coordinate: MapCoordinate): { lat: number; lng: number } {
    return {
      lat: coordinate.latitude,
      lng: coordinate.longitude,
    };
  }
}
