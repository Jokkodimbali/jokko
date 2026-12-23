import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ActivatedRoute } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { AppStarRatingComponent } from '../../../../../shared/ui/app-star-rating/app-star-rating.component';
import { MaterialQuoteSummaryCardComponent } from '../../../../../shared/ui/material-quote-summary-card/material-quote-summary-card.component';
import {
  AppointmentTrackingStepperComponent,
  appointmentJourneyProgress,
  appointmentJourneySteps,
  medicineAppointmentJourneySteps,
} from '../../components/appointment-tracking-stepper/appointment-tracking-stepper.component';
import { AppFeedbackService } from '../../../../../core/feedback/app-feedback.service';
import { AuthSessionService } from '../../../../../core/auth/auth-session.service';
import { getHttpErrorMessage } from '../../../../../core/http/api-response.utils';
import { BackNavigationService } from '../../../../../core/navigation/back-navigation.service';
import { safeInternalUrl } from '../../../../../shared/utils/safe-internal-url';
import { userInitials } from '../../../../../shared/utils/user-initials';
import { MessagesService } from '../../../../messages/data-access/messages.service';
import {
  MaterialQuoteView,
  ServiceProposalService,
} from '../../../../services/data-access/service-proposal.service';
import { AppointmentsService } from '../../../data-access/appointments.service';
import { AppointmentView, PaymentMethod } from '../../../domain/appointments.models';

interface PaymentOption {
  id: PaymentMethod;
  label: string;
  logoUrl: string;
  subtitle: string;
}

@Component({
  selector: 'app-appointment-payment-page',
  standalone: true,
  imports: [
    CommonModule,
    LucideAngularModule,
    AppStarRatingComponent,
    MaterialQuoteSummaryCardComponent,
    AppointmentTrackingStepperComponent,
  ],
  templateUrl: './appointment-payment-page.component.html',
  styleUrl: './appointment-payment-page.component.scss',
})
export class AppointmentPaymentPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly backNavigation = inject(BackNavigationService);
  private readonly appointmentsService = inject(AppointmentsService);
  private readonly messagesService = inject(MessagesService);
  private readonly serviceProposalService = inject(ServiceProposalService);
  private readonly feedback = inject(AppFeedbackService);
  private readonly authSession = inject(AuthSessionService);

  protected readonly appointment = signal<AppointmentView | null>(null);
  protected readonly selectedMethod = signal<PaymentMethod>('WAVE');
  protected readonly availableMethods = signal<PaymentMethod[]>([]);
  protected readonly simulatedPayment = signal(false);
  protected readonly methodsLoading = signal(true);
  protected readonly methodsLoadError = signal(false);
  protected readonly isLoading = signal(true);
  protected readonly isPaying = signal(false);
  protected readonly isCancelling = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly materialQuotes = signal<MaterialQuoteView[]>([]);
  protected readonly isProfessionalViewer = computed(() => {
    const role = this.authSession.currentUser()?.role;
    return role === 'PRESTATAIRE' || role === 'MEDECIN';
  });

  private readonly allPaymentOptions: PaymentOption[] = [
    { id: 'WAVE', label: 'Wave', logoUrl: '/wave.png', subtitle: 'Paiement mobile instantané' },
    {
      id: 'ORANGE_MONEY',
      label: 'Orange Money',
      logoUrl: '/Orange-Money-logo.png',
      subtitle: 'Transfert depuis votre mobile',
    },
    {
      id: 'CARD',
      label: 'Carte bancaire',
      logoUrl: '/logo vissa.avif',
      subtitle: 'Visa, Mastercard acceptes',
    },
  ];
  protected readonly paymentOptions = computed(() =>
    this.allPaymentOptions.filter((option) => this.availableMethods().includes(option.id)),
  );

  protected readonly amountValueLabel = computed(() =>
    new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
      .format(this.appointment()?.agreedPrice ?? 0)
      .replace(/\s/g, ' '),
  );
  protected readonly isPaymentConfirmed = computed(() => {
    const status = this.appointment()?.status;
    return status === 'PAYEE_SEQUESTRE' || status === 'EN_COURS' || status === 'TERMINEE';
  });
  protected readonly journeyCurrentStep = computed<2 | 3>(() =>
    this.isPaymentConfirmed() ? 3 : 2,
  );
  protected readonly isMedicinePaymentFlow = computed(() => this.isMedicineFlow());
  protected readonly isTeleconsultation = computed(
    () => this.appointment()?.consultationType === 'TELECONSULTATION',
  );
  protected readonly isParcel = computed(
    () => this.appointment()?.travelMode === 'TRANSPORT_COLIS',
  );
  protected readonly journeySteps = computed(() =>
    this.isMedicinePaymentFlow()
      ? medicineAppointmentJourneySteps(this.journeyCurrentStep())
      : appointmentJourneySteps(
          this.journeyCurrentStep(),
          this.isParcel() ? 'Suivi du colis' : undefined,
        ),
  );
  protected readonly journeyProgress = computed(() =>
    appointmentJourneyProgress(this.journeyCurrentStep()),
  );
  protected readonly counterpartRoleLabel = computed(() =>
    this.isProfessionalViewer()
      ? 'Client'
      : this.isMedicinePaymentFlow()
        ? 'Médecin'
        : 'Prestataire',
  );
  protected readonly confirmedHeadingDescription = computed(() => {
    const appointment = this.appointment();
    if (this.isTeleconsultation()) {
      if (this.isProfessionalViewer()) {
        const clientName = appointment?.clientName || 'Le patient';
        return `La téléconsultation de ${clientName} est confirmée. Rejoignez la session vidéo à l'heure du rendez-vous.`;
      }
      return "Votre téléconsultation est confirmée. Vous pourrez rejoindre le médecin en vidéo à l'heure du rendez-vous.";
    }
    if (this.isProfessionalViewer()) {
      const clientName = appointment?.clientName || 'Le client';
      return `La réservation de ${clientName} est confirmée. Vous pouvez maintenant préparer la prestation.`;
    }

    const providerLabel = this.isMedicinePaymentFlow() ? 'Le médecin' : 'Le prestataire';
    return `Votre réservation a été enregistrée. ${providerLabel} se prépare pour votre service.`;
  });
  protected readonly confirmedAmountCaption = computed(() =>
    this.isProfessionalViewer() ? 'Paiement du client' : 'Total payé',
  );
  protected readonly confirmedNotificationNote = computed(() =>
    this.isProfessionalViewer()
      ? 'Le client a reçu le récapitulatif par SMS et e-mail'
      : 'Un récapitulatif vous a été envoyé par SMS et e-mail',
  );
  protected readonly paymentCommissionLabel = computed(() => {
    const total = this.toPositiveAmount(this.appointment()?.agreedPrice) ?? 0;
    return this.formatAmountValue(Math.round(total * 0.1));
  });
  protected readonly paymentServiceShareLabel = computed(() => {
    const total = this.toPositiveAmount(this.appointment()?.agreedPrice) ?? 0;
    return this.formatAmountValue(total - Math.round(total * 0.1));
  });
  protected readonly comparisonLabel = computed(() => {
    const appointment = this.appointment();
    const servicePrice = this.toPositiveAmount(appointment?.servicePrice);
    const agreedPrice = this.toPositiveAmount(appointment?.agreedPrice);

    if (!servicePrice) {
      return 'Prix initial';
    }

    if (!agreedPrice || servicePrice === agreedPrice) {
      return 'Différence';
    }

    return agreedPrice < servicePrice ? 'Économie' : 'Ajustement';
  });
  protected readonly comparisonAmountLabel = computed(() => {
    const appointment = this.appointment();
    const servicePrice = this.toPositiveAmount(appointment?.servicePrice);
    const agreedPrice = this.toPositiveAmount(appointment?.agreedPrice);

    if (!servicePrice) {
      return 'À confirmer';
    }

    if (!agreedPrice || servicePrice === agreedPrice) {
      return '0 FCFA';
    }

    const difference = Math.abs(servicePrice - agreedPrice);
    const sign = agreedPrice < servicePrice ? '-' : '+';
    return `${sign} ${this.formatAmountValue(difference)} FCFA`;
  });
  protected readonly basePriceLabel = computed(() => {
    const appointment = this.appointment();
    const servicePrice = this.toPositiveAmount(appointment?.servicePrice);
    return servicePrice ? `${this.formatAmountValue(servicePrice)} FCFA` : 'À confirmer';
  });
  protected readonly hasNegotiatedDiscount = computed(() => {
    const appointment = this.appointment();
    const servicePrice = this.toPositiveAmount(appointment?.servicePrice);
    const agreedPrice = this.toPositiveAmount(appointment?.agreedPrice);
    return Boolean(servicePrice && agreedPrice && agreedPrice < servicePrice);
  });
  protected readonly savingsBannerLabel = computed(() => {
    const appointment = this.appointment();
    const servicePrice = this.toPositiveAmount(appointment?.servicePrice);
    const agreedPrice = this.toPositiveAmount(appointment?.agreedPrice);
    if (servicePrice && agreedPrice && agreedPrice < servicePrice) {
      return `Vous économisez ${this.formatAmountValue(servicePrice - agreedPrice)} FCFA`;
    }
    return 'Votre réservation est prête à être finalisée';
  });
  // "Offre acceptée" only makes sense when a price was actually agreed on: a fixed
  // price has no offer, it is just the reservation summary.
  protected readonly isNegotiatedOffer = computed(() => {
    const appointment = this.appointment();
    const servicePrice = this.toPositiveAmount(appointment?.servicePrice);
    const agreedPrice = this.toPositiveAmount(appointment?.agreedPrice);
    return !!servicePrice && !!agreedPrice && servicePrice !== agreedPrice;
  });
  protected readonly acceptedOfferBannerTitle = computed(() => {
    const appointment = this.appointment();
    const name = appointment?.doctorName || this.counterpartRoleLabel().toLowerCase();
    return this.isNegotiatedOffer()
      ? `Vous avez accepté l'offre de ${name}`
      : `Votre réservation avec ${name}`;
  });
  protected readonly providerRatingShortLabel = computed(() => {
    const appointment = this.appointment();
    const rating = this.toPositiveAmount(appointment?.professionalRating);
    if (!rating) {
      return 'Nouveau';
    }

    return new Intl.NumberFormat('fr-FR', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })
      .format(rating)
      .replace(/\s/g, ' ');
  });

  ngOnInit(): void {
    const reservationId = this.route.snapshot.paramMap.get('id');

    if (!reservationId) {
      this.router.navigate(['/appointments']);
      return;
    }

    this.loadAppointment(reservationId);
    this.appointmentsService.getAvailablePaymentMethods().subscribe({
      next: ({ methods, simulated }) => {
        this.availableMethods.set(methods);
        this.simulatedPayment.set(simulated);
        this.methodsLoadError.set(false);
        if (methods.length > 0) this.selectedMethod.set(methods[0]);
        this.methodsLoading.set(false);
      },
      error: () => {
        this.methodsLoadError.set(true);
        this.methodsLoading.set(false);
      },
    });
  }

  protected goBack(): void {
    const appointment = this.appointment();
    const fallback = appointment?.id ? `/appointments/${appointment.id}` : '/appointments';
    this.backNavigation.back(this.safeReturnUrl(), fallback, { preferReturnUrl: true });
  }

  protected selectMethod(method: PaymentMethod): void {
    this.selectedMethod.set(method);
  }

  protected avatarInitials(appointment: AppointmentView): string {
    return userInitials(appointment.doctorName, 'JD');
  }

  protected confirmedCounterpartName(appointment: AppointmentView): string {
    return this.isProfessionalViewer()
      ? appointment.clientName || 'Client'
      : appointment.doctorName;
  }

  protected confirmedCounterpartAvatar(appointment: AppointmentView): string | null {
    return this.isProfessionalViewer() ? appointment.clientAvatarUrl : appointment.avatarUrl;
  }

  protected confirmedCounterpartInitials(appointment: AppointmentView): string {
    return userInitials(
      this.confirmedCounterpartName(appointment),
      this.isProfessionalViewer() ? 'CL' : 'PR',
    );
  }

  protected confirmedCounterpartSubtitle(appointment: AppointmentView): string {
    if (appointment.consultationType === 'TELECONSULTATION') {
      return 'Consultation médicale en vidéo';
    }
    return this.isProfessionalViewer()
      ? appointment.addressLabel
      : this.confirmedProviderSubtitle(appointment);
  }

  protected pay(): void {
    const appointment = this.appointment();

    if (!appointment || this.isPaying() || this.isCancelling()) {
      return;
    }
    if (!this.availableMethods().includes(this.selectedMethod())) {
      this.errorMessage.set('Aucun moyen de paiement n’est disponible actuellement.');
      return;
    }

    if (!appointment.agreedPrice || appointment.agreedPrice <= 0) {
      this.errorMessage.set('Le prix convenu est manquant pour ce rendez-vous.');
      return;
    }

    this.isPaying.set(true);
    this.errorMessage.set(null);

    this.appointmentsService
      .initiatePayment(
        appointment.id,
        this.selectedMethod(),
        this.buildPaymentRedirectOptions(appointment),
      )
      .subscribe({
        next: (payment) => {
          if (this.simulatedPayment()) {
            this.confirmSimulatedPayment(appointment.id);
            return;
          }
          this.isPaying.set(false);
          this.feedback.success('Paiement initialisé avec succès.');

          if (this.canRedirectToPaymentUrl(payment.paymentUrl)) {
            window.location.href = payment.paymentUrl;
            return;
          }
          this.errorMessage.set('Le prestataire de paiement n’a pas fourni de lien sécurisé. Aucun paiement n’a été confirmé.');
        },
        error: (error) => {
          this.handlePaymentInitiationError(error, appointment);
        },
      });
  }

  private confirmSimulatedPayment(reservationId: string): void {
    this.appointmentsService.simulateReservationPayment(reservationId).subscribe({
      next: ({ paid }) => {
        if (!paid) {
          this.isPaying.set(false);
          this.errorMessage.set('La simulation du paiement n’a pas été confirmée.');
          return;
        }
        this.appointmentsService.getAppointmentById(reservationId).subscribe({
          next: (appointment) => this.handlePaidAppointment(appointment),
          error: () => {
            this.isPaying.set(false);
            this.errorMessage.set('Simulation confirmée, mais la réservation ne peut pas être rechargée.');
          },
        });
      },
      error: (error) => {
        this.isPaying.set(false);
        this.errorMessage.set(getHttpErrorMessage(error, 'Impossible de confirmer la simulation du paiement.'));
      },
    });
  }

  protected cancelReservation(): void {
    const appointment = this.appointment();

    if (!appointment || this.isCancelling() || this.isPaying()) {
      return;
    }

    this.isCancelling.set(true);
    this.errorMessage.set(null);

    this.appointmentsService
      .cancelAppointment(appointment.id, 'Annulation demandée depuis la page de paiement.')
      .subscribe({
        next: () => {
          this.feedback.success('Réservation annulée.');
          this.router.navigate(['/appointments']);
        },
        error: (error) => {
          this.errorMessage.set(
            getHttpErrorMessage(error, "Impossible d'annuler cette réservation."),
          );
          this.isCancelling.set(false);
        },
      });
  }

  protected messageProvider(): void {
    const appointment = this.appointment();
    if (!appointment) {
      return;
    }

    this.messagesService
      .createConversation({
        reservationId: appointment.id,
        professionalProfileId: appointment.professionalId,
      })
      .subscribe({
        next: (conversation) => {
          this.router.navigate(['/messages'], {
            queryParams: {
              conversationId: conversation.id,
              professionalId: appointment.professionalId,
              providerName: appointment.doctorName,
              serviceName: appointment.serviceName,
              amount: appointment.agreedPrice ?? 0,
              reservationId: appointment.id,
              appointmentDate: appointment.scheduledAt,
              address: appointment.addressLabel,
              status: appointment.status,
            },
          });
        },
        error: (error) => {
          this.feedback.error(
            getHttpErrorMessage(
              error,
              this.isMedicinePaymentFlow()
                ? "Impossible d'ouvrir la discussion avec ce médecin."
                : "Impossible d'ouvrir la discussion avec ce prestataire.",
            ),
          );
        },
      });
  }

  protected openAppointmentPage(appointment: AppointmentView): void {
    this.router.navigate(['/appointments', appointment.id], {
      queryParams: { returnUrl: '/appointments' },
    });
  }

  // Paid: skip the confirmation screen and open the appointment tracking directly.
  private openTrackingAfterPayment(appointment: AppointmentView): void {
    this.feedback.success('Paiement confirmé. Votre rendez-vous est réservé.');
    void this.router.navigate(['/appointments', appointment.id], {
      queryParams: { returnUrl: this.safeReturnUrl() ?? '/appointments' },
      replaceUrl: true,
    });
  }

  private handlePaidAppointment(appointment: AppointmentView): void {
    this.isPaying.set(false);
    if (this.route.snapshot.queryParamMap.get('source') === 'tender') {
      void this.router.navigateByUrl('/appels-offres', { replaceUrl: true });
      return;
    }
    if (!this.shouldReturnToMessages()) {
      this.appointment.set(this.withPaymentDisplayLabels(appointment));
      if (!this.isMedicineFlow()) {
        this.openTrackingAfterPayment(appointment);
        return;
      }
      this.router.navigateByUrl(
        this.withQueryParams(this.paymentConfirmationPath(appointment), {
          confirmed: '1',
          returnUrl: this.safeReturnUrl() ?? '/appointments',
        }),
        { replaceUrl: true },
      );
      return;
    }

    this.messagesService
      .createConversation({
        reservationId: appointment.id,
        professionalProfileId: appointment.professionalId,
      })
      .subscribe({
        next: (conversation) =>
          this.navigateAfterPayment(appointment, 'PAYEE_SEQUESTRE', conversation.id),
        error: () => this.navigateAfterPayment(appointment, 'PAYEE_SEQUESTRE'),
      });
  }

  private handlePaymentInitiationError(error: unknown, appointment: AppointmentView): void {
    const errorCode = (error as { error?: { errorCode?: string } })?.error?.errorCode;
    if (errorCode === 'PAYMENT_ALREADY_PROCESSED') {
      this.feedback.info('Paiement déjà initié. Vérification de la réservation en cours.');
      if (this.simulatedPayment()) this.confirmSimulatedPayment(appointment.id);
      else this.verifyReturnedPayment(appointment.id);
      return;
    }

    this.errorMessage.set(getHttpErrorMessage(error, "Impossible d'initialiser le paiement."));
    this.isPaying.set(false);
  }

  private buildPaymentRedirectOptions(appointment: AppointmentView):
    | {
        successPath?: string;
        cancelPath?: string;
      }
    | undefined {
    return {
      successPath: `${this.router.url}${this.router.url.includes('?') ? '&' : '?'}paymentReturn=1`,
      cancelPath: this.paymentPath(appointment),
    };
  }

  private navigateAfterPayment(
    appointment: AppointmentView,
    status: string,
    conversationId?: string,
  ): void {
    if (!this.shouldReturnToMessages()) {
      if (!this.isMedicineFlow()) {
        this.openTrackingAfterPayment(appointment);
        return;
      }
      this.router.navigateByUrl(this.paymentConfirmationPath(appointment));
      return;
    }

    this.router.navigate(['/messages'], {
      queryParams: this.buildMessagesQueryParams(appointment, status, conversationId),
    });
  }

  private buildMessagesPath(appointment: AppointmentView, status: string): string {
    const params = new URLSearchParams();
    const queryParams = this.buildMessagesQueryParams(appointment, status);
    Object.entries(queryParams).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        params.set(key, String(value));
      }
    });

    const query = params.toString();
    return query ? `/messages?${query}` : '/messages';
  }

  private buildMessagesQueryParams(
    appointment: AppointmentView,
    status: string,
    conversationId = this.route.snapshot.queryParamMap.get('conversationId') || undefined,
  ): Record<string, string | number | undefined> {
    return {
      conversationId,
      returnTo: 'messages',
      professionalId: appointment.professionalId,
      providerName: appointment.doctorName,
      serviceName: appointment.serviceName,
      amount: appointment.agreedPrice ?? 0,
      reservationId: appointment.id,
      appointmentDate: appointment.scheduledAt,
      address: appointment.addressLabel,
      status,
    };
  }

  private shouldReturnToMessages(): boolean {
    return this.route.snapshot.queryParamMap.get('returnTo') === 'messages';
  }

  private isMedicineFlow(): boolean {
    const source = this.route.snapshot.queryParamMap.get('source')?.toLowerCase();
    return (
      this.router.url.startsWith('/medecine/reservations/') ||
      source === 'medecine' ||
      source === 'medicine'
    );
  }

  private paymentPath(appointment: AppointmentView): string {
    if (this.isMedicineFlow()) {
      return `/medecine/reservations/${appointment.id}/paiement?source=medecine`;
    }

    return `/appointments/${appointment.id}/payment`;
  }

  private paymentConfirmationPath(appointment: AppointmentView): string {
    const path = this.isMedicineFlow()
      ? `/medecine/reservations/${appointment.id}/confirmation?source=medecine`
      : `/appointments/${appointment.id}/payment`;
    const providerName = [
      appointment.doctorName,
      this.appointment()?.doctorName,
      this.route.snapshot.queryParamMap.get('providerName'),
    ].find((value) => !this.isPlaceholderLabel(value));

    return providerName ? this.withQueryParams(path, { providerName: providerName.trim() }) : path;
  }

  private withQueryParams(path: string, params: Record<string, string>): string {
    const [pathname, existingQuery = ''] = path.split('?');
    const searchParams = new URLSearchParams(existingQuery);
    Object.entries(params).forEach(([key, value]) => {
      if (value) {
        searchParams.set(key, value);
      }
    });
    const query = searchParams.toString();
    return query ? `${pathname}?${query}` : pathname;
  }

  private safeReturnUrl(): string | null {
    return safeInternalUrl(this.route.snapshot.queryParamMap.get('returnUrl'));
  }

  protected formatPaymentDate(appointment: AppointmentView): string {
    const date = new Date(appointment.scheduledAt);
    if (Number.isNaN(date.getTime())) {
      return 'Date à confirmer';
    }

    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
      .format(date)
      .toUpperCase()
      .replace('.', '');
  }

  protected confirmedServiceLabel(appointment: AppointmentView): string {
    return this.firstDisplayLabel(
      appointment.serviceName,
      appointment.specialty,
      appointment.professionalSubCategoryName,
      appointment.serviceCategoryName,
      this.isMedicinePaymentFlow() ? 'Consultation médicale' : 'Prestation confirmée',
    );
  }

  protected confirmedProviderSubtitle(appointment: AppointmentView): string {
    return this.firstDisplayLabel(
      appointment.specialty,
      appointment.professionalSubCategoryName,
      appointment.serviceCategoryName,
      this.confirmedServiceLabel(appointment),
    );
  }

  protected confirmedDateLabel(appointment: AppointmentView): string {
    const formatted = this.formatPaymentDate(appointment);
    return this.firstDisplayLabel(
      formatted,
      appointment.shortDateLabel,
      appointment.fullDateLabel,
      'Date à confirmer',
    );
  }

  protected confirmedTimeLabel(appointment: AppointmentView): string {
    if (!this.isPlaceholderLabel(appointment.timeLabel)) {
      return appointment.timeLabel;
    }

    const date = new Date(appointment.scheduledAt);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      })
        .format(date)
        .replace(':', 'h');
    }

    return 'Heure à confirmer';
  }

  protected methodAriaLabel(option: PaymentOption): string {
    return `Payer avec ${option.label}`;
  }

  protected paymentOptionSubtitle(option: PaymentOption): string {
    return option.subtitle;
  }

  protected formatPaymentLongDate(appointment: AppointmentView): string {
    const date = new Date(appointment.scheduledAt);
    if (Number.isNaN(date.getTime())) {
      return appointment.fullDateLabel || 'Date à confirmer';
    }

    return new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })
      .format(date)
      .replace(/^\p{Ll}/u, (char) => char.toUpperCase());
  }

  private loadAppointment(reservationId: string): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    this.appointmentsService.getAppointmentById(reservationId).subscribe({
      next: (appointment) => {
        this.appointment.set(this.withPaymentDisplayLabels(appointment));
        this.isLoading.set(false);
        if (this.route.snapshot.queryParamMap.get('source') === 'tender' && this.isPaymentConfirmed()) {
          this.handlePaidAppointment(appointment);
          return;
        }
        if (this.route.snapshot.queryParamMap.get('paymentReturn') === '1' && !this.isPaymentConfirmed()) {
          this.verifyReturnedPayment(reservationId);
        }
      },
      error: () => {
        this.errorMessage.set('Impossible de charger le rendez-vous à payer.');
        this.isLoading.set(false);
      },
    });

    this.serviceProposalService.listReservationMaterialQuotes(reservationId).subscribe({
      next: (quotes) => this.materialQuotes.set(quotes),
      error: () => this.materialQuotes.set([]),
    });
  }

  private verifyReturnedPayment(reservationId: string): void {
    this.isPaying.set(true);
    this.appointmentsService.verifyReservationPayment(reservationId).subscribe({
      next: ({ paid }) => {
        this.isPaying.set(false);
        if (!paid) {
          this.errorMessage.set('Paiement encore en attente de confirmation chez le fournisseur. Revenez dans quelques instants.');
          return;
        }
        this.appointmentsService.getAppointmentById(reservationId).subscribe({
          next: (appointment) => this.handlePaidAppointment(appointment),
          error: () => this.errorMessage.set('Paiement confirmé, mais la réservation ne peut pas être rechargée pour le moment.'),
        });
      },
      error: (error) => {
        this.isPaying.set(false);
        this.errorMessage.set(getHttpErrorMessage(error, 'Impossible de vérifier le paiement chez Wave. Réessayez plus tard.'));
      },
    });
  }

  protected openMaterialDelivery(): void {
    const reservationId = this.appointment()?.id;
    if (!reservationId) return;
    void this.router.navigate(['/material-orders/select'], {
      queryParams: {
        reservationId,
        returnUrl: `/appointments/${reservationId}/payment`,
      },
    });
  }

  private formatAmount(value: number): string {
    return `${this.formatAmountValue(value)} FCFA`;
  }

  private formatAmountValue(value: number): string {
    return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
      .format(value || 0)
      .replace(/\s/g, ' ');
  }

  private toPositiveAmount(value: number | null | undefined): number | null {
    const amount = Number(value ?? 0);
    return Number.isFinite(amount) && amount > 0 ? Math.trunc(amount) : null;
  }

  private withPaymentDisplayLabels(appointment: AppointmentView): AppointmentView {
    const serviceName = this.confirmedServiceLabel(appointment);
    const specialty = this.confirmedProviderSubtitle({ ...appointment, serviceName });
    const doctorName = this.firstDisplayLabel(
      appointment.doctorName,
      this.appointment()?.doctorName,
      this.route.snapshot.queryParamMap.get('providerName'),
      this.counterpartRoleLabel(),
    );

    return {
      ...appointment,
      doctorName,
      serviceName,
      specialty,
      timeLabel: this.confirmedTimeLabel(appointment),
    };
  }

  private firstDisplayLabel(...values: Array<string | null | undefined>): string {
    return (
      values.find((value) => !this.isPlaceholderLabel(value))?.trim() ?? 'Prestation confirmée'
    );
  }

  private isPlaceholderLabel(value: string | null | undefined): boolean {
    if (!value) {
      return true;
    }

    const normalized = value
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    return (
      normalized.length === 0 ||
      normalized === 'a confirmer' ||
      normalized.includes('non rense') ||
      normalized.includes('rendez-vous non') ||
      normalized.includes('rendez vous non')
    );
  }

  private canRedirectToPaymentUrl(paymentUrl?: string): boolean {
    if (!paymentUrl) return false;

    try {
      const parsedUrl = new URL(paymentUrl);
      return parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:';
    } catch {
      return false;
    }
  }
}
