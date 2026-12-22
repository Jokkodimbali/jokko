import { firstValueFrom } from 'rxjs';
import { SenegalGeolocationService } from '../../../core/location/senegal-geolocation.service';
import { AppActiveLocationService } from '../../../core/location/app-active-location.service';
import { MapsApiService } from '../../../shared/maps/maps-api.service';
import { MapCoordinate } from '../../../shared/maps/map.models';
import { normalizeSearchText } from '../../../shared/utils/normalize-search-text';
import { CommonModule } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  Output,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LucideAngularModule } from 'lucide-angular';
import { ServicesService } from '../../services/data-access/services.service';
import { CategoryStructure } from '../../services/domain/models/services.models';
import {
  ServiceProposalInteractiveMapComponent,
  ServiceProposalMapAddressSelection,
} from '../../services/presentation/components/service-proposal-interactive-map/service-proposal-interactive-map.component';
import { TenderPriceControlComponent } from './tender-price-control.component';
import { CreateTender } from '../data-access/tenders.models';
import { TendersService } from '../data-access/tenders.service';

export type TenderAudience = {
  count: number;
  avatars: { name: string; avatarUrl: string | null }[];
};

@Component({
  selector: 'app-tender-composer',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    LucideAngularModule,
    ServiceProposalInteractiveMapComponent,
    TenderPriceControlComponent,
  ],
  templateUrl: './tender-composer.component.html',
  styleUrl: './tenders.shared.scss',
})
export class TenderComposerComponent {
  @Input() busy = false;
  @Input() availableProviderCount: number | null = null;
  @Output() readonly publish = new EventEmitter<CreateTender>();
  @Output() readonly audienceChange = new EventEmitter<TenderAudience | null>();
  private readonly tenders = inject(TendersService);
  private readonly destroyRef = inject(DestroyRef);
  private previewRequest = 0;
  private readonly geolocation = inject(SenegalGeolocationService);
  private readonly appLocation = inject(AppActiveLocationService);
  private readonly maps = inject(MapsApiService);
  // Zoneless app: plain fields changed after a request must ask for a refresh.
  private readonly cdr = inject(ChangeDetectorRef);
  protected locating = false;
  protected audienceLoading = false;
  protected mapExpanded = false;
  private readonly catalog = inject(ServicesService);
  protected readonly categories = signal<CategoryStructure[]>([]);
  protected readonly query = signal('');
  protected readonly catalogError = signal('');
  protected readonly searchOpen = signal(false);
  protected highlightedSuggestion = -1;
  protected selected: { categoryId: string; subCategoryId?: string; label: string } | null = null;
  protected description = '';
  protected address = '';
  protected coordinate: { lat: number; lng: number } | null = null;
  protected get mapCoordinate(): MapCoordinate | null {
    return this.coordinate
      ? { latitude: this.coordinate.lat, longitude: this.coordinate.lng }
      : null;
  }
  protected price = 10000;
  protected date = '';
  protected time = '';
  protected error = '';
  protected validation = { job: '', address: '', date: '', time: '', price: '' };
  protected readonly suggestions = computed(() => {
    const query = this.normalize(this.query());
    if (query.length < 2) return [];
    return this.categories()
      .flatMap((category) => [
        { id: category.id, name: category.nom },
        ...category.subCategories
          .filter((sub) => sub.estActive)
          .map((sub) => ({ id: `${category.id}:${sub.id}`, name: sub.nom })),
      ])
      .filter((item) => this.normalize(item.name).includes(query))
      .sort((a, b) => {
        const aStarts = this.normalize(a.name).startsWith(query);
        const bStarts = this.normalize(b.name).startsWith(query);
        return Number(bStarts) - Number(aStarts) || a.name.length - b.name.length;
      })
      .slice(0, 6);
  });
  constructor() {
    effect(() => {
      const position = this.appLocation.position();
      if (!position || this.coordinate || this.address.trim()) return;
      this.maps.reverseGeocode(position)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (result) => {
            if (this.coordinate || this.address.trim()) return;
            this.locate({
              address: result?.formattedAddress ??
                `${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)}`,
              coordinate: position,
            });
          },
          error: () => {
            if (this.coordinate || this.address.trim()) return;
            this.locate({
              address: `${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)}`,
              coordinate: position,
            });
          },
        });
    });
    this.catalog
      .getCategoryStructure()
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (categories) =>
          this.categories.set(
            categories.filter(
              (category) => category.estActive && category.typeEspace === 'PRESTATAIRE',
            ),
          ),
        error: () =>
          this.catalogError.set(
            'Le catalogue est indisponible. Actualisez la page pour réessayer.',
          ),
      });
  }
  private normalize(value: string) {
    return normalizeSearchText(value).trim();
  }
  protected search(value: string) {
    this.previewRequest++;
    this.audienceLoading = false;
    this.query.set(value);
    this.selected = null;
    this.validation.job = '';
    this.audienceChange.emit(null);
    this.searchOpen.set(true);
    this.highlightedSuggestion = -1;
  }
  protected clearSearch() {
    this.search('');
  }
  protected submitSearch() {
    const option = this.suggestions()[this.highlightedSuggestion] ?? this.suggestions()[0];
    if (option) this.choose(option.id);
    else this.searchOpen.set(true);
  }
  protected searchKeydown(event: KeyboardEvent) {
    const options = this.suggestions();
    if (event.key === 'Escape') {
      this.searchOpen.set(false);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.submitSearch();
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && options.length) {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      this.highlightedSuggestion =
        this.highlightedSuggestion < 0
          ? direction > 0
            ? 0
            : options.length - 1
          : (this.highlightedSuggestion + direction + options.length) % options.length;
    }
  }
  protected closeSearchSoon() {
    setTimeout(() => this.searchOpen.set(false), 150);
  }
  protected choose(id: string) {
    const [categoryId, subCategoryId] = id.split(':');
    const category = this.categories().find((item) => item.id === categoryId);
    if (!category) return;
    const label = subCategoryId
      ? category.subCategories.find((item) => item.id === subCategoryId)?.nom
      : category.nom;
    if (!label) return;
    this.selected = { categoryId, subCategoryId, label };
    this.validation.job = '';
    this.query.set(label);
    this.searchOpen.set(false);
    this.loadAudience();
  }
  protected dateChanged(value: string) {
    this.date = value;
    this.validation.date = '';
    this.validation.time = '';
  }
  protected timeChanged(value: string) {
    this.time = value;
    this.validation.time = '';
  }
  protected localDate() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  protected locate(selection: ServiceProposalMapAddressSelection) {
    this.address = selection.address;
    this.coordinate = { lat: selection.coordinate.latitude, lng: selection.coordinate.longitude };
    this.validation.address = '';
    this.loadAudience();
    this.cdr.markForCheck();
  }
  protected addressEdited(address: string) {
    if (address !== this.address) {
      this.previewRequest++;
      this.audienceLoading = false;
      this.coordinate = null;
      this.audienceChange.emit(null);
    }
    this.address = address;
    this.validation.address = '';
  }
  private loadAudience() {
    const requestId = ++this.previewRequest;
    if (!this.selected || !this.coordinate) {
      this.audienceLoading = false;
      return;
    }
    this.audienceLoading = true;
    this.tenders
      .preview({
        categoryId: this.selected.categoryId,
        ...(this.selected.subCategoryId ? { subCategoryId: this.selected.subCategoryId } : {}),
        latitude: this.coordinate.lat,
        longitude: this.coordinate.lng,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (audience) => {
          if (requestId === this.previewRequest) {
            this.audienceLoading = false;
            this.audienceChange.emit(audience);
          }
          this.cdr.markForCheck();
        },
        error: () => {
          if (requestId === this.previewRequest) {
            this.audienceLoading = false;
            this.audienceChange.emit(null);
          }
          this.cdr.markForCheck();
        },
      });
  }
  protected async usePosition() {
    this.locating = true;
    this.error = '';
    try {
      const coordinate = await this.geolocation.getCurrentPosition();
      const result = await firstValueFrom(this.maps.reverseGeocode(coordinate)).catch(() => null);
      this.locate({
        address:
          result?.formattedAddress ??
          `${coordinate.latitude.toFixed(5)}, ${coordinate.longitude.toFixed(5)}`,
        coordinate,
      });
    } catch {
      this.error =
        'Position indisponible. Autorisez la localisation ou recherchez une adresse sur la carte.';
    } finally {
      this.locating = false;
      this.cdr.markForCheck();
    }
  }
  protected submit() {
    this.error = '';
    if (this.busy) return;
    if (this.audienceLoading) {
      this.error = 'Nous vérifions les prestataires disponibles. Réessayez dans un instant.';
      return;
    }
    if (this.availableProviderCount === 0) {
      this.error =
        'Aucun prestataire ne correspond à ce métier dans ce secteur. Essayez une autre adresse ou un autre métier.';
      return;
    }
    this.validation = { job: '', address: '', date: '', time: '', price: '' };
    if (!this.selected)
      this.validation.job = 'Sélectionnez un métier dans les résultats de recherche.';
    if (!this.coordinate || this.address.trim().length < 3 || this.address.trim().length > 180)
      this.validation.address = 'Choisissez une adresse sur la carte (180 caractères maximum).';
    if (!this.date) this.validation.date = 'Choisissez une date.';
    if (!this.time) this.validation.time = 'Choisissez une heure.';
    if (!Number.isInteger(this.price) || this.price < 500 || this.price > 99999999)
      this.validation.price = 'Indiquez un prix entre 500 et 99 999 999 FCFA.';
    const scheduledAt = this.date && this.time ? new Date(`${this.date}T${this.time}`) : null;
    if (this.date && !Number.isFinite(new Date(`${this.date}T00:00`).getTime()))
      this.validation.date = 'Choisissez une date valide.';
    if (this.time && (!scheduledAt || !Number.isFinite(scheduledAt.getTime())))
      this.validation.time = 'Choisissez une heure valide.';
    if (
      scheduledAt &&
      Number.isFinite(scheduledAt.getTime()) &&
      scheduledAt.getTime() <= Date.now()
    )
      this.validation.time = 'Choisissez une date et une heure futures.';
    if (
      Object.values(this.validation).some(Boolean) ||
      !this.selected ||
      !this.coordinate ||
      !scheduledAt
    )
      return;
    this.publish.emit({
      categoryId: this.selected.categoryId,
      subCategoryId: this.selected.subCategoryId,
      description: this.description.trim(),
      address: this.address.trim(),
      latitude: this.coordinate.lat,
      longitude: this.coordinate.lng,
      proposedPrice: this.price,
      radiusKm: 25,
      scheduledAt: scheduledAt.toISOString(),
    });
  }
}
