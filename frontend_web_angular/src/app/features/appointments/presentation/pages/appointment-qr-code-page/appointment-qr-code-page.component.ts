import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import jsQR from 'jsqr';
import { LucideAngularModule } from 'lucide-angular';
import QRCode from 'qrcode';
import { AuthSessionService } from '../../../../../core/auth/auth-session.service';
import { BackNavigationService } from '../../../../../core/navigation/back-navigation.service';
import { AppointmentsService } from '../../../data-access/appointments.service';
import { AppointmentView } from '../../../domain/appointments.models';
import { buildParcelQrUrl, readParcelCode } from './parcel-qr-token.util';

type QrMode = 'expediteur' | 'destinataire' | 'retour';
type ParcelCheckpoint = 'RETRAIT' | 'DEPOT' | 'RETOUR';

interface ParcelLine {
  index: number;
  number: string;
  description: string;
}

interface ParcelManifest {
  deliveryType: string;
  pickupName: string;
  pickupPhone: string;
  pickupAddress: string;
  dropoffName: string;
  dropoffPhone: string;
  dropoffAddress: string;
  parcels: ParcelLine[];
  note: string;
}

@Component({
  selector: 'app-appointment-qr-code-page',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  templateUrl: './appointment-qr-code-page.component.html',
  styleUrl: './appointment-qr-code-page.component.scss',
})
export class AppointmentQrCodePageComponent implements AfterViewInit, OnDestroy, OnInit {
  @ViewChild('cameraPreview')
  set cameraPreviewRef(value: ElementRef<HTMLVideoElement> | undefined) {
    this.cameraVideo = value?.nativeElement;
    if (this.cameraVideo && this.scanMode()) {
      window.setTimeout(() => void this.startCamera(), 0);
    }
  }

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly backNavigation = inject(BackNavigationService);
  private readonly appointmentsService = inject(AppointmentsService);
  private readonly authSession = inject(AuthSessionService);
  private cameraVideo?: HTMLVideoElement;
  private cameraStream?: MediaStream;
  private cameraScanIntervalId?: number;
  private barcodeDetector?: {
    detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>;
  };
  private scanCanvas?: HTMLCanvasElement;
  private scanCanvasContext?: CanvasRenderingContext2D | null;
  private autoReturnScheduled = false;
  private autoReturnTimerId: number | undefined;
  private isFinalizingScan = false;
  private isDestroyed = false;

  protected readonly appointment = signal<AppointmentView | null>(null);
  protected readonly isLoading = signal(true);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly mode = signal<QrMode>('expediteur');
  protected readonly scanMode = signal(false);
  protected readonly qrImageUrl = signal<string | null>(null);
  protected readonly scannedPayload = signal('');
  protected readonly codes = signal<{
    pickupCode: string | null;
    dropoffCode: string | null;
    returnCode: string | null;
  } | null>(null);
  protected readonly validationMessage = signal<string | null>(null);
  protected readonly validationError = signal<string | null>(null);
  protected readonly isCameraActive = signal(false);
  protected readonly isCameraStarting = signal(false);
  protected readonly cameraError = signal<string | null>(null);

  protected readonly title = computed(() => {
    const step = { expediteur: 'retrait', destinataire: 'remise', retour: 'retour' }[this.mode()];
    const scanned = { expediteur: 'le retrait', destinataire: 'la remise', retour: 'le retour' }[
      this.mode()
    ];
    return this.scanMode() ? `Valider ${scanned}` : `QR code de ${step}`;
  });
  protected readonly checkpoint = computed<ParcelCheckpoint>(
    () =>
      (({ expediteur: 'RETRAIT', destinataire: 'DEPOT', retour: 'RETOUR' }) as const)[this.mode()],
  );
  protected readonly targetRoleLabel = computed(() =>
    this.mode() === 'expediteur' ? 'expediteur' : 'destinataire',
  );
  protected readonly targetRoleDisplay = computed(() =>
    this.mode() === 'expediteur' ? 'EXPEDITEUR' : 'DESTINATAIRE',
  );
  protected readonly manifest = computed(() =>
    this.parseParcelManifest(this.appointment()?.notes ?? null),
  );
  protected readonly targetName = computed(() => {
    const appointment = this.appointment();
    if (!appointment) return '';

    if (this.mode() === 'expediteur') {
      return this.manifest().pickupName || appointment.clientName;
    }

    return this.manifest().dropoffName || appointment.clientName;
  });
  protected readonly parcelNumber = computed(() => {
    const appointment = this.appointment();
    if (!appointment) return '-----';

    return this.currentParcelNumbers(appointment).join(', ');
  });
  protected readonly parcelCountLabel = computed(() => {
    const count = this.manifest().parcels.length;
    return count > 1 ? `${count} colis` : '1 colis';
  });
  protected readonly infoText = computed(() => {
    if (this.mode() === 'retour') {
      return this.scanMode()
        ? 'Destinataire absent ? Rapportez le colis à l’expéditeur et saisissez le code de retour.'
        : 'Destinataire absent ? Le livreur vous rapporte le colis : donnez-lui ce code une fois le colis récupéré.';
    }
    const name = this.targetName() || `le ${this.targetRoleLabel()}`;
    if (this.scanMode()) {
      return `Scannez le QR code présenté par ${name}, ou saisissez son code à 6 chiffres.`;
    }
    return this.mode() === 'expediteur'
      ? `QR code de retrait pour ${name}. Présentez-le au livreur quand il vient chercher le colis.`
      : `QR code de remise pour ${name}. Transmettez-le à la personne qui reçoit : le livreur en a besoin pour terminer la livraison.`;
  });
  protected readonly sideNotice = computed(() =>
    this.mode() === 'retour'
      ? 'La course est alors terminée et payée au livreur.'
      : this.mode() === 'expediteur'
        ? 'Le retrait et la remise ont chacun leur code.'
      : 'Ne donnez ce code au livreur qu’une fois le colis entre vos mains.',
  );
  protected readonly statusLabel = computed(() => 'En attente de validation');
  protected readonly parcelCode = computed(() => {
    const codes = this.codes();
    if (!codes) return null;
    return {
      expediteur: codes.pickupCode,
      destinataire: codes.dropoffCode,
      retour: codes.returnCode,
    }[this.mode()];
  });
  protected readonly isDeliveryPersonView = computed(() => {
    const role = this.authSession.currentUser()?.role;
    return role === 'PRESTATAIRE' || role === 'MEDECIN';
  });
  protected readonly canRevealParcelDetails = computed(
    () => !this.isDeliveryPersonView() || this.isCheckpointValidated(),
  );
  protected readonly manualScanValue = signal('');
  protected readonly isCheckpointValidated = computed(() => {
    const status = this.appointment()?.status;
    return status === 'TERMINEE' || (status === 'EN_COURS' && this.checkpoint() === 'RETRAIT');
  });
  ngOnInit(): void {
    const type = this.route.snapshot.paramMap.get('type');
    this.mode.set(type === 'destinataire' || type === 'retour' ? type : 'expediteur');
    this.scanMode.set(this.route.snapshot.queryParamMap.get('scan') === '1');

    const reservationId = this.route.snapshot.paramMap.get('id');
    if (!reservationId) {
      this.isLoading.set(false);
      this.errorMessage.set('Réservation introuvable.');
      return;
    }

    this.appointmentsService.getAppointmentById(reservationId).subscribe({
      next: (appointment) => {
        if (appointment.travelMode !== 'TRANSPORT_COLIS') {
          this.isLoading.set(false);
          this.errorMessage.set(
            'Les QR codes expéditeur et destinataire sont réservés au transport de colis.',
          );
          return;
        }

        this.appointment.set(appointment);
        this.restoreValidationState();
        if (this.isDeliveryPersonView()) {
          // The courier has no code to show: this screen is where one is entered.
          this.scanMode.set(true);
          this.restoreScannedValueFromUrl();
          this.isLoading.set(false);
          window.setTimeout(() => void this.startCamera(), 120);
          return;
        }
        this.scanMode.set(false);
        this.loadCodes(appointment.id);
      },
      error: () => {
        this.isLoading.set(false);
        this.errorMessage.set('Impossible de charger le QR code de ce colis.');
      },
    });
  }

  private loadCodes(reservationId: string): void {
    this.appointmentsService.getParcelCodes(reservationId).subscribe({
      next: (codes) => {
        this.codes.set(codes);
        void this.generateQrImage();
      },
      error: () => {
        this.isLoading.set(false);
        this.errorMessage.set('Impossible de charger le code de cette livraison.');
      },
    });
  }

  ngAfterViewInit(): void {
    if (this.scanMode()) {
      window.setTimeout(() => void this.startCamera(), 0);
    }
  }

  ngOnDestroy(): void {
    this.isDestroyed = true;
    this.clearAutoReturnTimer();
    this.stopCamera();
  }

  protected goBack(): void {
    this.clearAutoReturnTimer();
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    const reservationId = this.route.snapshot.paramMap.get('id');
    this.backNavigation.back(
      returnUrl,
      reservationId ? `/appointments/${reservationId}` : '/appointments',
      { preferReturnUrl: true },
    );
  }

  protected downloadQrPdf(): void {
    if (typeof window !== 'undefined') {
      window.print();
    }
  }

  protected switchMode(mode: QrMode): void {
    if (this.mode() === mode) return;
    this.isFinalizingScan = false;
    this.manualScanValue.set('');
    this.mode.set(mode);
    this.autoReturnScheduled = false;
    this.validationMessage.set(null);
    this.validationError.set(null);
    this.scannedPayload.set('');
    void this.generateQrImage();
  }

  protected updateScannedPayload(value: string): void {
    this.manualScanValue.set(value);
    this.scannedPayload.set(value);
    this.validationError.set(null);
    this.validationMessage.set(null);
  }

  protected async startCamera(): Promise<void> {
    if (!this.scanMode() || this.isCameraActive() || this.isCameraStarting()) {
      return;
    }
    if (!this.cameraVideo) return;
    if (!this.canUseCameraInCurrentContext()) {
      this.cameraError.set(
        "La caméra est disponible uniquement en HTTPS ou sur localhost. Ouvrez l'application depuis localhost ou une URL sécurisée.",
      );
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.cameraError.set(
        "Ce navigateur ne permet pas d'activer la caméra. Utilisez la saisie manuelle du QR code.",
      );
      return;
    }

    this.isCameraStarting.set(true);
    this.cameraError.set(null);

    try {
      const stream = await this.openCameraStream();
      this.cameraStream = stream;
      this.cameraVideo.srcObject = stream;
      await this.playCameraPreview();
      this.isCameraActive.set(true);
      this.prepareBarcodeDetector();
      this.startCameraLoop();
    } catch (error) {
      this.cameraError.set(this.cameraActivationErrorMessage(error));
    } finally {
      this.isCameraStarting.set(false);
    }
  }

  protected stopCamera(): void {
    if (this.cameraScanIntervalId) {
      window.clearInterval(this.cameraScanIntervalId);
      this.cameraScanIntervalId = undefined;
    }
    this.cameraStream?.getTracks().forEach((track) => track.stop());
    this.cameraStream = undefined;
    if (this.cameraVideo) {
      this.cameraVideo.srcObject = null;
    }
    this.isCameraActive.set(false);
  }

  protected validateScannedQr(): void {
    const appointment = this.appointment();
    if (!appointment || !this.isDeliveryPersonView() || this.isFinalizingScan) return;

    const rawValue = this.scannedPayload().trim();
    if (!rawValue) {
      this.validationError.set('Scannez le QR code ou saisissez le code à 6 chiffres.');
      return;
    }
    if (this.isCheckpointValidated()) {
      this.restoreValidationState();
      return;
    }
    const read = readParcelCode(rawValue, appointment.id, this.checkpoint());
    if ('error' in read) {
      this.validationError.set(
        read.error === 'other-checkpoint'
          ? 'Ce QR code ne correspond pas à l’étape affichée.'
          : read.error === 'other-reservation'
            ? 'Ce QR code appartient à une autre livraison.'
            : 'Saisissez le code à 6 chiffres ou scannez le QR code de cette livraison.',
      );
      return;
    }
    this.submitCode(appointment.id, read.code);
  }

  private submitCode(reservationId: string, code: string): void {
    this.isFinalizingScan = true;
    this.validationError.set(null);
    const pickup = this.checkpoint() === 'RETRAIT';
    const request = pickup
      ? this.appointmentsService.startAppointment(reservationId, code)
      : this.appointmentsService.completeAppointment(reservationId, undefined, code);

    request.subscribe({
      next: (updated) => {
        this.stopCamera();
        this.appointment.set(updated);
        this.validationMessage.set(
          pickup
            ? 'Retrait confirmé. Trajet vers le destinataire activé.'
            : this.checkpoint() === 'RETOUR'
              ? 'Retour confirmé. La course est terminée.'
              : 'Remise confirmée. Livraison terminée.',
        );
        this.scheduleAutoReturnAfterScan(pickup ? 0 : 800);
      },
      error: (error: unknown) => {
        this.isFinalizingScan = false;
        const message = (error as { error?: { message?: unknown } })?.error?.message;
        this.validationError.set(
          typeof message === 'string' && message
            ? message
            : 'Validation impossible. Vérifiez votre connexion puis réessayez.',
        );
      },
    });
  }

  protected trackByIndex(index: number): number {
    return index;
  }


  private async generateQrImage(): Promise<void> {
    const appointment = this.appointment();
    const code = this.parcelCode();
    if (!appointment || !code) {
      this.qrImageUrl.set(null);
      this.isLoading.set(false);
      return;
    }

    try {
      const dataUrl = await QRCode.toDataURL(
        buildParcelQrUrl({
          reservationId: appointment.id,
          checkpoint: this.checkpoint(),
          code,
          origin: window.location.origin,
        }),
        {
          errorCorrectionLevel: 'M',
          margin: 2,
          scale: 9,
          color: { dark: '#111111', light: '#ffffff' },
        },
      );
      this.qrImageUrl.set(dataUrl);
      this.isLoading.set(false);
    } catch {
      this.qrImageUrl.set(null);
      this.isLoading.set(false);
      this.errorMessage.set('Impossible de générer le code QR sur cet appareil.');
    }
  }

  private restoreValidationState(): void {
    if (this.isCheckpointValidated()) {
      this.validationMessage.set(
        this.mode() === 'expediteur' ? 'Retrait déjà validé.' : 'Dépôt déjà validé.',
      );
    }
  }

  /** A QR read by the phone's own camera opens this page with the code. */
  private restoreScannedValueFromUrl(): void {
    const code = this.route.snapshot.queryParamMap.get('code');
    if (!code) return;
    this.scannedPayload.set(code);
    this.manualScanValue.set(code);
  }

  private prepareBarcodeDetector(): void {
    const detectorConstructor = (
      window as Window & {
        BarcodeDetector?: new (options?: { formats?: string[] }) => {
          detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>;
        };
      }
    ).BarcodeDetector;

    if (!detectorConstructor) {
      this.barcodeDetector = undefined;
      return;
    }

    this.barcodeDetector = new detectorConstructor({ formats: ['qr_code'] });
  }

  private startCameraLoop(): void {
    if (this.cameraScanIntervalId) {
      window.clearInterval(this.cameraScanIntervalId);
    }

    this.cameraScanIntervalId = window.setInterval(() => {
      void this.detectQrFromCamera();
    }, 600);
  }

  private async detectQrFromCamera(): Promise<void> {
    if (!this.cameraVideo || this.cameraVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return;
    }

    try {
      const rawValue = await this.readQrFromCamera();
      if (!rawValue || rawValue === this.scannedPayload().trim()) return;
      this.scannedPayload.set(rawValue);
      this.manualScanValue.set('');
      this.validateScannedQr();
    } catch {
      this.cameraError.set(
        'Lecture du QR code impossible pour le moment. Rapprochez le code de la caméra.',
      );
    }
  }

  private async readQrFromCamera(): Promise<string | null> {
    if (!this.cameraVideo) return null;

    if (this.barcodeDetector) {
      try {
        const results = await this.barcodeDetector.detect(this.cameraVideo);
        const nativeValue = results.find((result) => !!result.rawValue)?.rawValue?.trim();
        if (nativeValue) return nativeValue;
      } catch {
        this.barcodeDetector = undefined;
      }
    }

    return this.readQrWithCanvas();
  }

  private readQrWithCanvas(): string | null {
    if (!this.cameraVideo) return null;

    const width = this.cameraVideo.videoWidth || this.cameraVideo.clientWidth;
    const height = this.cameraVideo.videoHeight || this.cameraVideo.clientHeight;
    if (!width || !height) return null;

    if (!this.scanCanvas) {
      this.scanCanvas = document.createElement('canvas');
      this.scanCanvasContext = this.scanCanvas.getContext('2d', { willReadFrequently: true });
    }

    if (!this.scanCanvasContext) return null;

    this.scanCanvas.width = width;
    this.scanCanvas.height = height;
    this.scanCanvasContext.drawImage(this.cameraVideo, 0, 0, width, height);
    const imageData = this.scanCanvasContext.getImageData(0, 0, width, height);
    const result = jsQR(imageData.data, width, height, {
      inversionAttempts: 'attemptBoth',
    });

    return result?.data?.trim() || null;
  }

  private async openCameraStream(): Promise<MediaStream> {
    const constraints: MediaStreamConstraints[] = [
      {
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      },
      {
        video: true,
        audio: false,
      },
    ];

    let lastError: unknown;
    for (const constraint of constraints) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraint);
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError;
  }

  private async playCameraPreview(): Promise<void> {
    if (!this.cameraVideo) return;

    const playPromise = this.cameraVideo.play();
    await Promise.race([
      playPromise,
      new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
    ]);
  }

  private canUseCameraInCurrentContext(): boolean {
    if (typeof window === 'undefined') return false;
    if (window.isSecureContext) return true;
    const host = window.location.hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  }

  private cameraActivationErrorMessage(error: unknown): string {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return 'Accès à la caméra refusé. Autorisez la caméra dans le navigateur puis réessayez.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return "Aucune caméra n'a été détectée sur cet appareil. Saisissez le numéro de colis manuellement.";
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'La caméra est déjà utilisée par une autre application. Fermez-la puis réessayez.';
    }
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
      return 'La caméra disponible ne correspond pas aux réglages demandés. Réessayez ou saisissez le numéro de colis.';
    }
    return "Impossible d'activer la caméra. Autorisez l'accès à la caméra ou saisissez le numéro de colis manuellement.";
  }

  private scheduleAutoReturnAfterScan(delayMilliseconds = 800): void {
    if (this.isDestroyed || !this.scanMode() || this.autoReturnScheduled) return;
    this.autoReturnScheduled = true;
    this.autoReturnTimerId = window.setTimeout(() => this.goBack(), delayMilliseconds);
  }

  private clearAutoReturnTimer(): void {
    if (this.autoReturnTimerId !== undefined) {
      window.clearTimeout(this.autoReturnTimerId);
      this.autoReturnTimerId = undefined;
    }
    this.autoReturnScheduled = false;
  }

  private parseParcelManifest(notes: string | null): ParcelManifest {
    const pickup = this.extractContact(notes, 'Expediteur');
    const dropoff = this.extractContact(notes, 'Destinataire');
    return {
      deliveryType: this.extractNamedValue(notes, 'Type de livraison') ?? '',
      pickupName: pickup.name,
      pickupPhone: pickup.phone,
      pickupAddress: this.extractNamedValue(notes, 'Départ colis') ?? '',
      dropoffName: dropoff.name,
      dropoffPhone: dropoff.phone,
      dropoffAddress: this.extractNamedValue(notes, 'Arrivée destinataire') ?? '',
      parcels: this.extractParcels(notes),
      note: this.extractNamedValue(notes, 'Note livraison') ?? '',
    };
  }

  private extractContact(notes: string | null, key: string): { name: string; phone: string } {
    const value = this.extractNamedValue(notes, key) ?? '';
    const [name = '', phone = ''] = value.split(/\s+-\s+/);
    return {
      name: name.trim(),
      phone: phone.trim(),
    };
  }

  private extractNamedValue(notes: string | null, key: string): string | null {
    if (!notes) return null;
    // Stored notes are written without accents, so match either spelling.
    const escapedKey = key
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/[eé]/g, '[eé]');
    const pattern = new RegExp(
      `${escapedKey}\\s*[:=-]\\s*(.*?)(?=\\.\\s+(?:Type de livraison|Expediteur|Depart colis|Destinataire|Arrivee destinataire|Distance estimee|Tarif kilometrique|Prix calcule|Colis\\s+\\d+|Note livraison)\\s*[:(]|$)`,
      'i',
    );
    const match = notes.match(pattern);
    return match?.[1]?.trim().replace(/\.$/, '').trim() || null;
  }

  private extractParcels(notes: string | null): ParcelLine[] {
    if (!notes) return [];
    const parcels: ParcelLine[] = [];
    const regex = /Colis\s+(\d+)\s*\(([A-Z0-9-]+)\)\s*:\s*([^\.]+)\./gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(notes)) !== null) {
      parcels.push({
        index: Number(match[1]),
        number: match[2].trim().toUpperCase(),
        description: match[3].trim(),
      });
    }

    return parcels;
  }

  /** The numbers printed at booking; a delivery without a list gets one from its id. */
  private currentParcelNumbers(appointment: AppointmentView): string[] {
    const numbers = this.manifest().parcels.map((parcel) => parcel.number);
    if (numbers.length > 0) return [...new Set(numbers)];
    return [String(1000 + (this.checksum(appointment.id) % 9000))];
  }

  private checksum(value: string): number {
    return value.split('').reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) % 99991, 17);
  }
}
