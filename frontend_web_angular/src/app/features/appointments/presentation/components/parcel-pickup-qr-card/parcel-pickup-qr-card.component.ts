import { CommonModule } from '@angular/common';
import { Component, Input, OnChanges, inject, signal } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import QRCode from 'qrcode';
import { AppointmentsService } from '../../../data-access/appointments.service';
import { buildParcelQrUrl } from '../../pages/appointment-qr-code-page/parcel-qr-token.util';

@Component({
  selector: 'app-parcel-pickup-qr-card',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  templateUrl: './parcel-pickup-qr-card.component.html',
  styleUrl: './parcel-pickup-qr-card.component.scss',
})
export class ParcelPickupQrCardComponent implements OnChanges {
  @Input() reservationStatus: string | null = null;
  protected get isAvailable(): boolean {
    if (['TERMINEE', 'ANNULEE', 'NO_SHOW'].includes(this.reservationStatus || '')) return false;
    return this.checkpoint !== 'RETRAIT' || this.reservationStatus !== 'EN_COURS';
  }
  @Input() checkpoint: 'RETRAIT' | 'DEPOT' = 'RETRAIT';
  protected get checkpointLabel(): string { return this.checkpoint === 'DEPOT' ? 'remise' : 'retrait'; }
  @Input({ required: true }) reservationId = '';
  @Input({ required: true }) itemLabel = '';
  @Input({ required: true }) pickupTitle = '';

  private readonly appointmentsService = inject(AppointmentsService);
  protected readonly imageUrl = signal<string | null>(null);
  protected readonly manualCode = signal('');
  protected readonly hasError = signal(false);

  ngOnChanges(): void {
    this.imageUrl.set(null);
    this.manualCode.set('');
    this.hasError.set(false);
    if (!this.reservationId || !this.isAvailable) return;
    this.appointmentsService.getParcelCodes(this.reservationId).subscribe({
      next: (codes) => {
        const code = this.checkpoint === 'DEPOT' ? codes.dropoffCode : codes.pickupCode;
        if (!code) {
          this.hasError.set(true);
          return;
        }
        this.manualCode.set(code);
        void this.generateQrCode(code);
      },
      error: () => this.hasError.set(true),
    });
  }

  protected downloadQrCode(): void {
    const imageUrl = this.imageUrl();
    if (!imageUrl || typeof document === 'undefined') return;

    const link = document.createElement('a');
    link.href = imageUrl;
    link.download = `jokko-${this.checkpointLabel}-colis.png`;
    link.click();
  }

  private async generateQrCode(code: string): Promise<void> {
    try {
      const value = buildParcelQrUrl({
        reservationId: this.reservationId,
        checkpoint: this.checkpoint,
        code,
        origin: window.location.origin,
      });
      this.imageUrl.set(
        await QRCode.toDataURL(value, {
          errorCorrectionLevel: 'M',
          margin: 2,
          scale: 8,
          color: { dark: '#111827', light: '#ffffff' },
        }),
      );
    } catch {
      this.hasError.set(true);
    }
  }
}
