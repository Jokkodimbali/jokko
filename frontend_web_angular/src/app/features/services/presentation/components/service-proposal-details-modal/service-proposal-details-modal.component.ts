import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { MapCoordinate } from '../../../../../shared/maps/map.models';
import { ReservationAvailabilitySlotView } from '../../../data-access/service-proposal.service';
import { BackendProfessionalDetailService } from '../../../domain/models/services.models';
import {
  ServiceProposalInteractiveMapComponent,
  ServiceProposalMapAddressSelection,
} from '../service-proposal-interactive-map/service-proposal-interactive-map.component';

export type ProposalDetailsModal =
  | 'service'
  | 'schedule'
  | 'address'
  | 'parcelPickup'
  | 'parcelDropoff';

export interface ProposalAddressSuggestion {
  id: string;
  label: string;
  detail: string;
  latitude: number | null;
  longitude: number | null;
  source: 'GOOGLE_PLACES' | 'OPENSTREETMAP';
}

@Component({
  selector: 'app-service-proposal-details-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, ServiceProposalInteractiveMapComponent],
  templateUrl: './service-proposal-details-modal.component.html',
  styleUrl: './service-proposal-details-modal.component.scss',
})
export class ServiceProposalDetailsModalComponent {
  @Input({ required: true }) mode!: ProposalDetailsModal;
  @Input() services: BackendProfessionalDetailService[] = [];
  @Input() selectedServiceId = '';
  @Input() fallbackServiceName = 'Service Jokko';
  @Input() fallbackServicePrice = 0;
  @Input() appointmentDay = '';
  @Input() minAppointmentDay = '';
  @Input() slots: ReservationAvailabilitySlotView[] = [];
  @Input() selectedDateTime = '';
  @Input() availabilityLabel = '';
  @Input() loadingSlots = false;
  @Input() address = '';
  @Input() coordinate: MapCoordinate | null = null;
  @Input() parcelContactName = '';
  @Input() parcelContactPhone = '';
  @Input() selfContact: { name: string; phone: string } | null = null;
  @Input() parcelDelivery = false;
  @Input() medical = false;
  @Input() suggestions: ProposalAddressSuggestion[] = [];
  @Input() loadingSuggestions = false;
  @Input() locatingAddress = false;
  protected isAddressMapExpanded = false;
  protected isCreatingCustomService = false;
  protected customServiceName = '';

  @Output() readonly close = new EventEmitter<void>();
  @Output() readonly serviceSelected = new EventEmitter<string>();
  @Output() readonly customServiceCreated = new EventEmitter<string>();
  @Output() readonly dayChanged = new EventEmitter<string>();
  @Output() readonly slotSelected = new EventEmitter<ReservationAvailabilitySlotView>();
  @Output() readonly addressChanged = new EventEmitter<string>();
  @Output() readonly addressResolved = new EventEmitter<ServiceProposalMapAddressSelection>();
  @Output() readonly parcelContactNameChanged = new EventEmitter<string>();
  @Output() readonly parcelContactPhoneChanged = new EventEmitter<string>();
  @Output() readonly suggestionSelected = new EventEmitter<ProposalAddressSuggestion>();
  @Output() readonly locate = new EventEmitter<void>();

  protected get scheduleTitle(): string {
    return this.parcelDelivery ? 'Heure de retrait du colis' : 'Planifier le rendez-vous';
  }

  protected get addressHelp(): string {
    if (this.mode === 'parcelPickup') {
      return 'Où le livreur doit-il prendre le colis ? Cherchez l’adresse ou placez le repère sur la carte.';
    }
    if (this.mode === 'parcelDropoff') {
      return 'Où faut-il livrer le colis ? Cherchez l’adresse ou placez le repère sur la carte.';
    }
    return 'Déplacez la carte pour définir votre zone d’intervention ou recherchez une adresse dans la liste de suggestions.';
  }

  protected get selfContactLabel(): string {
    return this.mode === 'parcelPickup' ? 'C’est moi qui envoie' : 'C’est moi qui reçois';
  }

  /** Times already gone are noise; booked ones stay, struck through. */
  protected get upcomingSlots(): ReservationAvailabilitySlotView[] {
    return this.slots.filter(
      (slot) => slot.available || new Date(slot.dateHeure).getTime() > Date.now(),
    );
  }

  protected get firstFreeSlot(): ReservationAvailabilitySlotView | null {
    return this.slots.find((slot) => slot.available) ?? null;
  }

  protected useSelfContact(): void {
    if (!this.selfContact) return;
    this.parcelContactNameChanged.emit(this.selfContact.name);
    this.parcelContactPhoneChanged.emit(this.selfContact.phone);
  }

  protected get isAddressMode(): boolean {
    return this.mode === 'address' || this.isParcelAddressMode;
  }

  protected get isParcelAddressMode(): boolean {
    return this.mode === 'parcelPickup' || this.mode === 'parcelDropoff';
  }

  protected get addressHeaderTitle(): string {
    if (this.mode === 'parcelPickup') return 'Point de départ et expéditeur';
    if (this.mode === 'parcelDropoff') return 'Point d’arrivée et destinataire';
    return "Adresse d'intervention";
  }

  protected get contactNameLabel(): string {
    return this.mode === 'parcelPickup'
      ? "Nom et prénom de l'expéditeur"
      : 'Nom et prénom du destinataire';
  }

  protected get contactPhoneLabel(): string {
    return this.mode === 'parcelPickup' ? "Téléphone de l'expéditeur" : 'Téléphone du destinataire';
  }

  protected get contactNamePlaceholder(): string {
    return this.mode === 'parcelPickup' ? 'Ex. : Moustapha Sow' : 'Ex. : Awa Ndiaye';
  }

  protected get contactPhonePlaceholder(): string {
    return 'Ex. : +221 77 123 45 67';
  }

  protected isSelectedSlot(slot: ReservationAvailabilitySlotView): boolean {
    const slotTimestamp = new Date(slot.dateHeure).getTime();
    const selectedTimestamp = new Date(this.selectedDateTime).getTime();
    return Number.isFinite(slotTimestamp) && slotTimestamp === selectedTimestamp;
  }

  protected serviceName(service: BackendProfessionalDetailService): string {
    return service.nom?.trim() || this.fallbackServiceName;
  }

  protected serviceDescription(service: BackendProfessionalDetailService): string {
    return service.description?.trim() || 'Service Jokko';
  }

  protected servicePrice(service: BackendProfessionalDetailService): number {
    const price = Number(service.prix);
    return Number.isFinite(price) && price > 0 ? price : this.fallbackServicePrice;
  }

  protected servicePriceLabel(service: BackendProfessionalDetailService): string {
    return this.servicePrice(service).toLocaleString('fr-FR');
  }

  protected serviceIcon(service: BackendProfessionalDetailService): string {
    const name = this.serviceName(service).toLowerCase();
    if (name.includes('plomb')) return 'wrench';
    if (name.includes('elect')) return 'zap';
    if (name.includes('chauff')) return 'flame';
    if (name.includes('peint')) return 'paintbrush';
    return 'briefcase-business';
  }

  protected selectService(serviceId: string): void {
    this.serviceSelected.emit(serviceId);
    this.close.emit();
  }

  protected openCustomServiceCreation(): void {
    this.customServiceName = '';
    this.isCreatingCustomService = true;
  }

  protected closeCustomServiceCreation(): void {
    this.isCreatingCustomService = false;
  }

  protected createCustomService(): void {
    const name = this.customServiceName.trim().replace(/\s+/g, ' ');
    if (name.length < 3 || name.length > 200) return;

    this.customServiceCreated.emit(name);
    this.close.emit();
  }

  protected saveAddress(): void {
    if (!this.address.trim()) {
      this.addressChanged.emit("Adresse d'intervention non fournie");
    }
    this.close.emit();
  }
}
