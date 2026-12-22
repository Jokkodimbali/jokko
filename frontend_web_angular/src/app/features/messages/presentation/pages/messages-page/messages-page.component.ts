import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { Subscription } from 'rxjs';
import { AuthSessionService } from '../../../../../core/auth/auth-session.service';
import { AppFeedbackService } from '../../../../../core/feedback/app-feedback.service';
import { getHttpErrorMessage } from '../../../../../core/http/api-response.utils';
import {
  isNegotiationInProgressStatus,
  negotiationStatusIcon,
  negotiationStatusLabel as sharedNegotiationStatusLabel,
  reservationStatusIcon,
  reservationStatusLabel,
  reservationStatusTone,
} from '../../../../../shared/utils/jokko-status-labels';
import { publicAssetUrl } from '../../../../../shared/utils/public-asset-url';
import { privateAssetUrl } from '../../../../../shared/utils/private-asset-url';
import { userInitials } from '../../../../../shared/utils/user-initials';
import { AppStarRatingComponent } from '../../../../../shared/ui/app-star-rating/app-star-rating.component';
import { AppPresenceDotComponent } from '../../../../../shared/ui/app-presence-dot/app-presence-dot.component';
import { AppointmentsService } from '../../../../appointments/data-access/appointments.service';
import { ReservationsRealtimeService } from '../../../../appointments/data-access/reservations-realtime.service';
import { AppointmentView } from '../../../../appointments/domain/appointments.models';
import {
  NegotiationView,
  ServiceProposalService,
} from '../../../../services/data-access/service-proposal.service';
import { MessageComposerComponent } from '../../components/message-composer/message-composer.component';
import { MessagesNavigationStateService } from '../../../data-access/messages-navigation-state.service';
import { MessagesService } from '../../../data-access/messages.service';
import { MessagesRealtimeService } from '../../../data-access/messages-realtime.service';
import { Conversation, ConversationMessage } from '../../../domain/models/messages.models';
import { CallFacade } from '../../../../calls/application/call-facade.service';
import { CallsApiService } from '../../../../calls/data-access/calls-api.service';
import type { CallHistoryItem } from '../../../../calls/domain/call.models';

interface PendingProposal {
  negotiationId: string | null;
  conversationId: string | null;
  professionalId: string | null;
  providerName: string;
  serviceName: string;
  amount: number;
  status: string | null;
  reservationId: string | null;
  appointmentDate: string | null;
  address: string | null;
  durationMinutes: number;
  proposalMessage: string | null;
}

interface ReservationPaymentDraft {
  negotiationId: string;
  appointmentDate: string;
  address: string;
  durationMinutes: number;
}

interface PendingAttachmentPreview {
  file: File;
  kind: 'image' | 'file';
  objectUrl: string;
  name: string;
  sizeLabel: string;
  typeLabel: string;
  isImage: boolean;
}

interface ConversationReservationCard {
  source: 'appointment' | 'proposal';
  id: string | null;
  status: string | null;
  statusLabel: string;
  statusIcon: string | null;
  statusTone: 'pending' | 'active' | 'success' | 'danger' | 'neutral';
  personName: string;
  categoryLabel: string;
  serviceName: string;
  dateLabel: string;
  timeLabel: string;
  priceLabel: string;
  avatarUrl: string | null;
  initials: string;
  detailLink: string[] | null;
  detailQueryParams: Record<string, string | number> | null;
  proposal: PendingProposal | null;
  appointment: AppointmentView | null;
}

type ConversationFilter = 'ALL' | 'UNREAD' | 'FAVORITES';

type ConversationPreferences = {
  favoriteIds: string[];
  pinnedIds: string[];
};

@Component({
  selector: 'app-messages-page',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    LucideAngularModule,
    AppStarRatingComponent,
    AppPresenceDotComponent,
    MessageComposerComponent,
  ],
  templateUrl: './messages-page.component.html',
  styleUrl: './messages-page.component.scss',
})
export class MessagesPageComponent implements OnInit, OnDestroy {
  @ViewChild('messageThread') private messageThread?: ElementRef<HTMLElement>;

  private readonly messagesService = inject(MessagesService);
  private readonly proposalService = inject(ServiceProposalService);
  private readonly appointmentsService = inject(AppointmentsService);
  private readonly reservationsRealtime = inject(ReservationsRealtimeService);
  private readonly authSession = inject(AuthSessionService);
  private readonly messagesRealtime = inject(MessagesRealtimeService);
  private readonly messagesNavigationState = inject(MessagesNavigationStateService);
  private readonly feedback = inject(AppFeedbackService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly calls = inject(CallFacade);
  private readonly callsApi = inject(CallsApiService);
  protected readonly callHistory = signal<CallHistoryItem[]>([]);
  protected readonly selectedConversationCalls = computed(() => {
    const conversationId = this.selectedConversationId();
    return conversationId
      ? this.callHistory()
          .filter((call) => call.conversationId === conversationId)
          .sort(
            (first, second) =>
              new Date(first.startedAt).getTime() - new Date(second.startedAt).getTime(),
          )
      : [];
  });
  private readonly callHistoryEffect = effect(() => {
    this.calls.historyVersion();
    this.loadCallHistory();
  });

  protected readonly currentUser = this.authSession.currentUser;
  protected readonly conversations = signal<Conversation[]>([]);
  protected readonly messages = signal<ConversationMessage[]>([]);
  private readonly privateMediaObjectUrls = signal<Record<string, string>>({});
  private readonly requestedPrivateMediaUrls = new Set<string>();
  private readonly privateMediaPreloadEffect = effect(() => {
    const mediaUrls = this.messages()
      .filter(
        (message) =>
          message.mediaUrl &&
          (this.isImageMedia(message.mediaUrl) || this.isAudioMedia(message.mediaUrl)),
      )
      .map((message) => message.mediaUrl as string);
    for (const mediaUrl of new Set(mediaUrls)) {
      const route = privateAssetUrl(mediaUrl);
      if (!route?.includes('/media/private?url=') || this.requestedPrivateMediaUrls.has(mediaUrl))
        continue;
      this.requestedPrivateMediaUrls.add(mediaUrl);
      this.messagesService.downloadMedia(mediaUrl).subscribe({
        next: (blob) => {
          const objectUrl = URL.createObjectURL(blob);
          this.privateMediaObjectUrls.update((urls) => ({ ...urls, [mediaUrl]: objectUrl }));
        },
        error: () => undefined,
      });
    }
  });
  protected readonly selectedConversationId = signal<string | null>(null);
  protected readonly search = signal('');
  protected readonly isThreadSearchOpen = signal(false);
  protected readonly threadSearch = signal('');
  protected readonly draft = signal('');
  protected readonly conversationFilter = signal<ConversationFilter>('ALL');
  protected readonly favoriteConversationIds = signal<Set<string>>(new Set());
  protected readonly pinnedConversationIds = signal<Set<string>>(new Set());
  protected readonly isLoadingConversations = signal(true);
  protected readonly isLoadingMoreConversations = signal(false);
  protected readonly hasMoreConversations = signal(false);
  protected readonly isLoadingMessages = signal(false);
  protected readonly isLoadingEarlierMessages = signal(false);
  protected readonly hasMoreMessages = signal(false);
  protected readonly isSending = signal(false);
  protected readonly isUploadingMedia = signal(false);
  protected readonly isRecordingVoice = signal(false);
  protected readonly selectedAttachmentName = signal<string | null>(null);
  protected readonly pendingMediaUrl = signal<string | null>(null);
  protected readonly pendingMediaKind = signal<'image' | 'file' | 'audio' | null>(null);
  protected readonly pendingAttachmentPreview = signal<PendingAttachmentPreview | null>(null);
  protected readonly pendingVoiceDurationSeconds = signal(0);
  protected readonly voiceRecordingSeconds = signal(0);
  protected readonly voiceLevel = signal(0);
  protected readonly isPreparingPayment = signal(false);
  protected readonly isUpdatingProposal = signal(false);
  protected readonly isCancellingAcceptedProposal = signal(false);
  protected readonly isLoadingAppointmentPreview = signal(false);
  protected readonly isCounterOfferOpen = signal(false);
  protected readonly counterOfferAmount = signal<number | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly pendingProposal = signal<PendingProposal | null>(null);
  protected readonly priceProposals = signal<NegotiationView[]>([]);
  protected readonly appointmentPreview = signal<AppointmentView | null>(null);
  protected readonly failedAvatarUrls = signal<Set<string>>(new Set());
  private readonly requestedConversationId = signal<string | null>(null);
  private readonly requestedReservationId = signal<string | null>(null);
  private readonly requestedNegotiationId = signal<string | null>(null);
  private readonly requestedDirectProfessionalId = signal<string | null>(null);
  private readonly requestedDirectProfessionalUserId = signal<string | null>(null);
  private readonly conversationsPageSize = 30;
  private readonly messagesPageSize = 100;
  private readonly messagesByConversation = new Map<string, ConversationMessage[]>();
  private readonly appointmentPreviewByReservationId = new Map<string, AppointmentView>();
  private activeMessagesRequestId = 0;
  private isOpeningDirectConversation = false;
  private pendingThreadScrollId: ReturnType<typeof setTimeout> | null = null;
  private proposalStatusRefreshId: ReturnType<typeof setInterval> | null = null;
  private completionClockId: ReturnType<typeof setInterval> | null = null;
  private readonly completionClock = signal(Date.now());
  private realtimeMessageSubscription: Subscription | null = null;
  private reservationRealtimeSubscription: Subscription | null = null;
  private routeQuerySubscription: Subscription | null = null;
  private reservationRealtimeScope: 'CLIENT' | 'PRESTATAIRE' | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private voiceChunks: Blob[] = [];
  private voiceRecordingTimer: ReturnType<typeof setInterval> | null = null;
  private voiceAudioContext: AudioContext | null = null;
  private voiceAnalyser: AnalyserNode | null = null;
  private voiceLevelFrame: number | null = null;

  protected readonly selectedConversation = computed(
    () =>
      this.conversations().find(
        (conversation) => conversation.id === this.selectedConversationId(),
      ) ?? null,
  );

  protected readonly visibleAppointmentPreview = computed(() => {
    const appointment = this.appointmentPreview();
    const reservationId = this.currentVisibleReservationId();

    if (!reservationId) {
      return null;
    }

    if (appointment?.id === reservationId) {
      return appointment;
    }

    return this.appointmentPreviewByReservationId.get(reservationId) ?? null;
  });

  protected readonly paidAppointmentPreview = computed(() => this.visibleAppointmentPreview());

  protected readonly conversationReservationCard = computed<ConversationReservationCard | null>(
    () => {
      const appointment = this.visibleAppointmentPreview();
      if (appointment) {
        if (
          appointment.status === 'TERMINEE' &&
          !this.isCompletedReservationGracePeriodActive(appointment)
        ) {
          return null;
        }

        return {
          source: 'appointment',
          id: appointment.id,
          status: appointment.status,
          statusLabel: this.appointmentStatusLabel(appointment.status),
          statusIcon: reservationStatusIcon(appointment.status),
          statusTone: this.appointmentStatusTone(appointment.status),
          personName: this.isClientViewerForAppointment(appointment)
            ? appointment.doctorName
            : appointment.clientName,
          categoryLabel: appointment.serviceCategoryName || appointment.specialty || 'Service',
          serviceName: appointment.serviceName,
          dateLabel: appointment.fullDateLabel,
          timeLabel: appointment.timeLabel,
          priceLabel:
            this.formatAmount(appointment.agreedPrice ?? appointment.servicePrice ?? 0) + ' FCFA',
          avatarUrl: this.isClientViewerForAppointment(appointment)
            ? appointment.avatarUrl
            : appointment.clientAvatarUrl,
          initials: this.initials(
            this.isClientViewerForAppointment(appointment)
              ? appointment.doctorName
              : appointment.clientName,
          ),
          detailLink: this.appointmentDetailLink(appointment),
          detailQueryParams: this.appointmentDetailQueryParams(),
          proposal: this.visibleProposal(),
          appointment,
        };
      }

      // Une conversation liee a une reservation ne doit jamais reutiliser le
      // statut potentiellement ancien de la negotiation pendant son chargement.
      if (this.currentVisibleReservationId()) {
        return null;
      }

      const proposal = this.visibleProposalStep();
      if (!proposal) {
        return null;
      }

      return {
        source: 'proposal',
        id: proposal.reservationId,
        status: proposal.status,
        statusLabel: this.proposalStatusLabel(proposal.status),
        statusIcon: negotiationStatusIcon(proposal.status),
        statusTone: this.proposalStatusTone(proposal.status),
        personName: proposal.providerName,
        categoryLabel: 'Négociation',
        serviceName: proposal.serviceName,
        dateLabel: proposal.appointmentDate
          ? this.formatFullDateTimePart(proposal.appointmentDate, 'date')
          : 'Date à confirmer',
        timeLabel: proposal.appointmentDate
          ? this.formatFullDateTimePart(proposal.appointmentDate, 'time')
          : 'Heure à confirmer',
        priceLabel: this.formatAmount(proposal.amount) + ' FCFA',
        avatarUrl: this.selectedConversation()?.counterpart.avatarUrl ?? null,
        initials: this.initials(proposal.providerName),
        detailLink: proposal.reservationId
          ? this.reservationDetailLink(
              proposal.reservationId,
              proposal.status,
              !this.isProfessionalRole(),
            )
          : this.negotiationDetailLink(proposal),
        detailQueryParams: proposal.reservationId
          ? this.appointmentDetailQueryParams()
          : this.negotiationDetailQueryParams(proposal),
        proposal,
        appointment: null,
      };
    },
  );

  protected readonly filteredConversations = computed(() => {
    const query = this.search().trim().toLowerCase();
    const filter = this.conversationFilter();

    const conversations = this.conversations().filter((conversation) => {
      const lastMessage = conversation.lastMessage?.content ?? '';
      const matchesSearch =
        !query ||
        conversation.counterpart.name.toLowerCase().includes(query) ||
        lastMessage.toLowerCase().includes(query);

      if (!matchesSearch) {
        return false;
      }

      if (filter === 'UNREAD') {
        return conversation.unreadCount > 0;
      }

      if (filter === 'FAVORITES') {
        return this.favoriteConversationIds().has(conversation.id);
      }

      return true;
    });

    return this.sortConversations(conversations);
  });

  protected readonly visibleProposal = computed<PendingProposal | null>(() => {
    const proposal = this.pendingProposal();
    const conversation = this.selectedConversation();
    const conversationProposal = conversation ? this.proposalFromConversation(conversation) : null;

    if (conversationProposal) {
      return proposal && this.isProposalForConversation(proposal, conversation)
        ? {
            ...conversationProposal,
            appointmentDate: proposal.appointmentDate,
            address: proposal.address,
            durationMinutes: proposal.durationMinutes,
            serviceName: proposal.serviceName || conversationProposal.serviceName,
            proposalMessage: proposal.proposalMessage || conversationProposal.proposalMessage,
          }
        : conversationProposal;
    }

    if (proposal && this.isProposalForConversation(proposal, conversation)) {
      return proposal;
    }

    if (!conversation) {
      return proposal;
    }

    return this.proposalFromConversation(conversation);
  });

  protected readonly visibleProposalStep = computed<PendingProposal | null>(() => {
    const proposal = this.visibleProposal();
    if (this.visibleAppointmentPreview()) {
      return null;
    }

    return proposal;
  });

  protected readonly isProposalAccepted = computed(() => {
    const status = this.visibleProposalStep()?.status;
    return status === 'ACCEPTEE' || status === 'CONVERTIE_EN_RESERVATION';
  });

  // The client pays straight from the conversation once the price is accepted.
  protected readonly canPayAcceptedProposal = computed(
    () =>
      this.currentUser()?.role === 'CLIENT' && this.visibleProposalStep()?.status === 'ACCEPTEE',
  );

  protected readonly canRespondToProposal = computed(() => {
    const proposal = this.visibleProposalStep();
    return (
      this.isProfessionalRole() &&
      proposal?.status === 'EN_ATTENTE_PRESTATAIRE' &&
      Boolean(proposal.negotiationId)
    );
  });
  protected readonly canShowNegotiationButton = computed(() => {
    const conversation = this.selectedConversation();
    // Un compte professionnel peut egalement reserver un service comme client.
    // Le droit d'ouvrir une nouvelle negociation depend donc de sa place dans
    // cette conversation, pas du role principal affiche sur son compte.
    if (
      !conversation ||
      conversation.counterpart.isAdmin ||
      !this.isConversationClient(conversation)
    ) {
      return false;
    }
    if (this.conversationReservationCard()) return false;
    const reservationId = this.currentVisibleReservationId();
    if (!reservationId) return true;

    const appointment = this.visibleAppointmentPreview();
    return Boolean(
      appointment?.id === reservationId &&
      appointment.status === 'TERMINEE' &&
      !this.isCompletedReservationGracePeriodActive(appointment),
    );
  });

  protected readonly isDoctorConversation = computed(() =>
    Boolean(this.selectedConversation()?.counterpart.isDoctor),
  );

  protected readonly conversationActionLabel = computed(() =>
    this.isDoctorConversation() ? 'Prendre un rendez-vous' : 'Négocier le prix',
  );

  protected readonly conversationActionIcon = computed(() =>
    this.isDoctorConversation() ? 'calendar-days' : 'banknote',
  );

  protected readonly filteredMessages = computed(() => {
    const query = this.threadSearch().trim().toLocaleLowerCase('fr');
    if (!query) {
      return this.messages();
    }

    return this.messages().filter((message) =>
      (message.content ?? '').toLocaleLowerCase('fr').includes(query),
    );
  });

  protected readonly counterOfferAmountLabel = computed(() =>
    this.formatAmount(this.counterOfferAmount() ?? this.visibleProposalStep()?.amount ?? 0),
  );

  protected readonly acceptedPaymentActionLabel = computed(() => {
    if (this.isPreparingPayment()) {
      return 'Préparation…';
    }

    return this.visibleProposalStep()?.reservationId ? 'Payer maintenant' : 'Préparer le paiement';
  });

  protected readonly acceptedCancelActionLabel = computed(() => {
    if (this.isCancellingAcceptedProposal()) {
      return 'Annulation…';
    }

    return this.visibleProposalStep()?.reservationId ? 'Annuler la réservation' : "Annuler l'offre";
  });

  ngOnInit(): void {
    this.completionClockId = setInterval(() => this.completionClock.set(Date.now()), 1000);
    this.readPendingProposalFromQuery();
    this.restoreConversationPreferences();
    this.restoreLastSelectedConversation();
    this.startRealtimeMessaging();
    this.startReservationRealtime();
    this.startProposalRefresh();
    this.loadConversations();
    let isInitialQueryEmission = true;
    this.routeQuerySubscription = this.route.queryParamMap.subscribe((query) => {
      if (isInitialQueryEmission) {
        isInitialQueryEmission = false;
        return;
      }

      const professionalId = query.get('professionalId');
      const professionalUserId = query.get('professionalUserId');
      if (!professionalId && !professionalUserId) return;
      if (
        professionalId === this.requestedDirectProfessionalId() &&
        professionalUserId === this.requestedDirectProfessionalUserId()
      ) {
        return;
      }

      this.clearPendingMedia();
      this.selectedConversationId.set(null);
      this.messages.set([]);
      this.readPendingProposalFromQuery();
      this.loadConversations();
    });
  }

  ngOnDestroy(): void {
    if (this.proposalStatusRefreshId) {
      clearInterval(this.proposalStatusRefreshId);
    }
    if (this.completionClockId) {
      clearInterval(this.completionClockId);
    }
    this.clearVoiceRecordingTimer();
    this.stopVoiceLevelMeter();
    if (this.pendingThreadScrollId) {
      clearTimeout(this.pendingThreadScrollId);
    }
    this.mediaRecorder?.stream.getTracks().forEach((track) => track.stop());
    this.realtimeMessageSubscription?.unsubscribe();
    this.reservationRealtimeSubscription?.unsubscribe();
    this.routeQuerySubscription?.unsubscribe();
    if (this.reservationRealtimeScope) {
      this.reservationsRealtime.stopWatching(this.reservationRealtimeScope);
    }
    this.revokePendingAttachmentPreview();
  }

  protected selectConversation(conversationId: string): void {
    if (this.selectedConversationId() === conversationId) {
      return;
    }

    this.clearPendingMedia();
    this.isThreadSearchOpen.set(false);
    this.threadSearch.set('');
    this.requestedConversationId.set(conversationId);
    this.requestedReservationId.set(null);
    this.requestedNegotiationId.set(null);
    this.requestedDirectProfessionalId.set(null);
    this.requestedDirectProfessionalUserId.set(null);
    this.pendingProposal.set(null);
    this.appointmentPreview.set(null);
    this.rememberSelectedConversation(conversationId);
    this.selectedConversationId.set(conversationId);
    this.messages.set(this.messagesByConversation.get(conversationId) ?? []);
    this.scrollThreadToBottom();
    this.markConversationAsReadLocally(conversationId);
    this.messagesRealtime.joinConversation(conversationId);
    this.loadMessages(conversationId);
    this.loadAppointmentPreviewForSelectedConversation({ force: true });
    setTimeout(() => this.loadAppointmentPreviewForVisibleProposal({ force: true }), 0);
    // L'URL doit toujours representer la discussion visible. Sans cela, un
    // retour navigateur relit les anciens parametres et ouvre un autre fil.
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { conversationId },
      replaceUrl: true,
    });
  }

  protected callHistoryLabel(call: CallHistoryItem): string {
    const media = call.kind === 'VIDEO' ? 'vidéo' : 'vocal';
    const direction = call.direction === 'INCOMING' ? 'entrant' : 'sortant';
    if (call.status === 'MISSED') {
      return call.direction === 'INCOMING'
        ? `Appel ${media} entrant manqué`
        : `Appel ${media} sortant sans réponse`;
    }
    const label =
      (
        {
          RINGING: 'sans réponse',
          ACCEPTED: 'accepté',
          REJECTED: 'refusé',
          ENDED: 'terminé',
          FAILED: 'échoué',
        } as Record<string, string>
      )[call.status] ?? call.status.toLowerCase();
    return `Appel ${media} ${direction} ${label}`;
  }

  protected callDurationLabel(call: CallHistoryItem): string | null {
    if (call.durationSeconds === null || call.durationSeconds < 0) return null;
    const hours = Math.floor(call.durationSeconds / 3600);
    const minutes = Math.floor((call.durationSeconds % 3600) / 60);
    const seconds = call.durationSeconds % 60;
    if (hours > 0) return `${hours} h ${minutes.toString().padStart(2, '0')} min`;
    if (minutes > 0) return `${minutes} min ${seconds.toString().padStart(2, '0')} s`;
    return `${seconds} s`;
  }

  private loadCallHistory(): void {
    if (!this.currentUser()) return;
    this.callsApi.listHistory().subscribe({
      next: (history) => {
        this.callHistory.set(history);
        if (this.selectedConversationId()) this.scrollThreadToBottom();
      },
    });
  }

  protected closeMobileConversation(): void {
    this.clearPendingMedia();
    this.isThreadSearchOpen.set(false);
    this.threadSearch.set('');
    this.selectedConversationId.set(null);
    this.forgetSelectedConversation();
    this.messages.set([]);
    this.appointmentPreview.set(null);
    this.pendingProposal.set(null);
    void this.router.navigate(['/messages'], { replaceUrl: true });
  }

  protected startNewNegotiation(): void {
    if (!this.canShowNegotiationButton()) {
      return;
    }

    const conversation = this.selectedConversation();
    const professionalProfileId =
      conversation?.professionalProfileId || conversation?.counterpart.professionalProfileId;
    if (!professionalProfileId) {
      this.feedback.error('Impossible de retrouver le prestataire associé à cette discussion.');
      return;
    }

    if (conversation.counterpart.isDoctor) {
      void this.router.navigate(['/medecine', professionalProfileId, 'rendez-vous'], {
        queryParams: { returnUrl: this.router.url },
      });
      return;
    }

    void this.router.navigate(['/services', professionalProfileId, 'proposition'], {
      queryParams: { returnUrl: this.router.url },
    });
  }

  protected updateSearch(value: string): void {
    this.search.set(value);
  }

  protected updateSearchFromEvent(event: Event): void {
    this.updateSearch((event.target as HTMLInputElement | null)?.value ?? '');
  }

  protected selectConversationFilter(filter: ConversationFilter): void {
    this.conversationFilter.set(filter);
  }

  protected loadMoreConversations(): void {
    if (this.isLoadingMoreConversations() || !this.hasMoreConversations()) return;
    this.isLoadingMoreConversations.set(true);
    this.messagesService
      .listConversations(this.conversationsPageSize, this.conversations().length)
      .subscribe({
        next: (page) => {
          const knownIds = new Set(this.conversations().map((conversation) => conversation.id));
          this.conversations.update((items) =>
            this.sortConversations([
              ...items,
              ...page.filter((conversation) => !knownIds.has(conversation.id)),
            ]),
          );
          this.hasMoreConversations.set(page.length === this.conversationsPageSize);
          this.isLoadingMoreConversations.set(false);
        },
        error: () => {
          this.isLoadingMoreConversations.set(false);
          this.feedback.error('Impossible de charger les conversations suivantes.');
        },
      });
  }

  protected loadEarlierMessages(): void {
    const conversationId = this.selectedConversationId();
    if (!conversationId || !this.hasMoreMessages() || this.isLoadingEarlierMessages()) return;

    const thread = this.messageThread?.nativeElement;
    const previousScrollHeight = thread?.scrollHeight ?? 0;
    const offset = this.messages().length;
    const requestId = this.activeMessagesRequestId;
    this.isLoadingEarlierMessages.set(true);
    this.messagesService.listMessages(conversationId, this.messagesPageSize, offset).subscribe({
      next: (page) => {
        if (
          requestId !== this.activeMessagesRequestId ||
          conversationId !== this.selectedConversationId()
        ) {
          return;
        }
        this.cacheConversationMessages(conversationId, page);
        this.messages.set(this.messagesByConversation.get(conversationId) ?? []);
        this.hasMoreMessages.set(page.length === this.messagesPageSize);
        this.isLoadingEarlierMessages.set(false);
        requestAnimationFrame(() => {
          const currentThread = this.messageThread?.nativeElement;
          if (currentThread) {
            currentThread.scrollTop += currentThread.scrollHeight - previousScrollHeight;
          }
        });
      },
      error: () => {
        if (requestId !== this.activeMessagesRequestId) return;
        this.isLoadingEarlierMessages.set(false);
        this.feedback.error('Impossible de charger les messages précédents.');
      },
    });
  }

  protected toggleConversationFavorite(event: Event, conversationId: string): void {
    event.stopPropagation();
    this.favoriteConversationIds.update((ids) => {
      const next = new Set(ids);
      if (next.has(conversationId)) {
        next.delete(conversationId);
      } else {
        next.add(conversationId);
      }
      return next;
    });
    this.persistConversationPreferences();
  }

  protected isFavoriteConversation(conversationId: string): boolean {
    return this.favoriteConversationIds().has(conversationId);
  }

  protected toggleConversationPin(event: Event, conversationId: string): void {
    event.stopPropagation();
    this.pinnedConversationIds.update((ids) => {
      const next = new Set(ids);
      if (next.has(conversationId)) {
        next.delete(conversationId);
      } else {
        next.add(conversationId);
      }
      return next;
    });
    this.persistConversationPreferences();
  }

  protected isPinnedConversation(conversationId: string): boolean {
    return this.pinnedConversationIds().has(conversationId);
  }

  protected updateDraft(value: string): void {
    this.draft.set(value);
  }

  protected toggleThreadSearch(): void {
    this.isThreadSearchOpen.update((isOpen) => !isOpen);
    if (!this.isThreadSearchOpen()) {
      this.threadSearch.set('');
    }
  }

  protected updateThreadSearchFromEvent(event: Event): void {
    this.threadSearch.set((event.target as HTMLInputElement | null)?.value ?? '');
  }

  protected updateDraftFromEvent(event: Event): void {
    this.updateDraft((event.target as HTMLInputElement | null)?.value ?? '');
  }

  protected sendMessage(): void {
    if (this.pendingAttachmentPreview()) {
      this.uploadPendingAttachmentAndSend();
      return;
    }

    this.sendMessageWithMedia(this.pendingMediaUrl() ?? undefined);
  }

  protected sendMessageWithMedia(mediaUrl?: string, fallbackContent = ''): void {
    const conversation = this.selectedConversation();
    const content = this.draft().trim() || fallbackContent;

    if (!conversation || (!content && !mediaUrl) || this.isSending()) {
      return;
    }

    this.isSending.set(true);
    this.messagesService.sendMessage(conversation.id, content, mediaUrl).subscribe({
      next: (message) => {
        this.upsertMessage(message);
        this.draft.set('');
        this.clearPendingMedia();
        this.isSending.set(false);
        this.refreshConversationsSilently();
      },
      error: () => {
        const message = "Impossible d'envoyer le message pour le moment.";
        this.errorMessage.set(message);
        this.feedback.error(message);
        this.isSending.set(false);
      },
    });
  }

  protected selectImage(event: Event): void {
    this.handleMediaInput(event, 'image');
  }

  protected selectAttachment(event: Event): void {
    this.handleMediaInput(event, 'file');
  }

  protected isOwnMessage(message: ConversationMessage): boolean {
    return this.isCurrentUserId(message.senderId) || this.isCurrentUserId(message.sender?.id);
  }

  protected initials(name: string): string {
    return userInitials(name);
  }

  protected visibleAvatarUrl(url: string | null | undefined): string | null {
    const normalizedUrl = publicAssetUrl(url);
    if (!normalizedUrl || this.failedAvatarUrls().has(normalizedUrl)) {
      return null;
    }

    return normalizedUrl;
  }

  protected handleAvatarError(url: string | null | undefined): void {
    const normalizedUrl = publicAssetUrl(url);
    if (!normalizedUrl) {
      return;
    }

    this.failedAvatarUrls.update((urls) => {
      const next = new Set(urls);
      next.add(normalizedUrl);
      return next;
    });
  }

  protected conversationPreview(conversation: Conversation): string {
    if (conversation.lastMessage?.content) {
      return conversation.lastMessage.content;
    }

    if (conversation.lastMessage?.mediaUrl) {
      if (this.isAudioMedia(conversation.lastMessage.mediaUrl)) return 'Message vocal';
      if (this.isImageMedia(conversation.lastMessage.mediaUrl)) return 'Image';
      return 'Pièce jointe';
    }

    return 'Conversation ouverte';
  }

  protected isImageMedia(url: string | null | undefined): boolean {
    return /\.(png|jpe?g|webp|gif|avif)(\?|#|$)/i.test(url ?? '');
  }

  protected isAudioMedia(url: string | null | undefined): boolean {
    return /\.(webm|mp3|m4a|wav|ogg)(\?|#|$)/i.test(url ?? '');
  }

  protected mediaDisplayUrl(url: string | null | undefined): string {
    const privateRoute = privateAssetUrl(url);
    if (privateRoute?.includes('/media/private?url=')) {
      return this.privateMediaObjectUrls()[url ?? ''] ?? '';
    }
    return privateRoute ?? url ?? '';
  }

  protected mediaFileName(url: string | null | undefined): string {
    if (!url) {
      return 'Pièce jointe';
    }

    const cleanUrl = url.split('?')[0].split('#')[0];
    return decodeURIComponent(cleanUrl.split('/').pop() || 'Pièce jointe');
  }

  protected mediaTypeLabelFromUrl(url: string | null | undefined): string {
    const fileName = this.mediaFileName(url).toLowerCase();
    const extension = fileName.includes('.') ? fileName.split('.').pop() : '';

    if (!extension) {
      return 'Document';
    }

    return extension.toUpperCase();
  }

  protected pendingMediaLabel(): string {
    const preview = this.pendingAttachmentPreview();
    if (preview) {
      return preview.name;
    }

    const kind = this.pendingMediaKind();
    if (kind === 'audio') {
      return `Message vocal - ${this.formatDuration(this.pendingVoiceDurationSeconds())}`;
    }

    if (kind === 'image') {
      return this.selectedAttachmentName() || 'Image prête a envoyer';
    }

    return this.selectedAttachmentName() || 'Pièce jointe prête a envoyer';
  }

  protected openMedia(mediaUrl: string): void {
    this.messagesService.resolveMediaDownloadTarget(mediaUrl).subscribe({
      next: (target) => {
        window.open(target.url, '_blank', 'noopener,noreferrer');
        if (target.revokeAfterUse) {
          setTimeout(() => URL.revokeObjectURL(target.url), 60_000);
        }
      },
      error: () => {
        this.feedback.error('Impossible de récupérer ce document pour le moment.');
      },
    });
  }

  protected downloadMedia(mediaUrl: string, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();

    this.messagesService.resolveMediaDownloadTarget(mediaUrl).subscribe({
      next: (target) => {
        this.triggerDownload(target.url, target.fileName);
        if (target.revokeAfterUse) {
          setTimeout(() => URL.revokeObjectURL(target.url), 60_000);
        }
      },
      error: () => {
        this.feedback.error('Impossible de télécharger cette pièce jointe pour le moment.');
      },
    });
  }

  protected downloadPendingAttachment(): void {
    const preview = this.pendingAttachmentPreview();
    if (!preview) {
      return;
    }

    this.triggerDownload(preview.objectUrl, preview.name);
  }

  protected formatDuration(totalSeconds: number): string {
    const seconds = Math.max(0, Math.floor(totalSeconds));
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  }

  protected clearPendingMedia(): void {
    this.revokePendingAttachmentPreview();
    Object.values(this.privateMediaObjectUrls()).forEach((url) => URL.revokeObjectURL(url));
    this.pendingMediaUrl.set(null);
    this.pendingMediaKind.set(null);
    this.selectedAttachmentName.set(null);
    this.pendingVoiceDurationSeconds.set(0);
  }

  protected formatDate(value: string | null): string {
    if (!value) {
      return '';
    }

    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(value));
  }

  protected formatTime(value: string | null): string {
    if (!value) {
      return '';
    }

    return new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value));
  }

  protected formatAmount(value: number): string {
    return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
      .format(value || 0)
      .replace(/\s/g, ' ');
  }

  private handleMediaInput(event: Event, kind: 'image' | 'file'): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (!file) {
      return;
    }

    const maxSize = kind === 'image' ? 8 * 1024 * 1024 : 12 * 1024 * 1024;
    if (file.size > maxSize) {
      this.feedback.error(
        kind === 'image'
          ? "L'image ne doit pas dépasser 8 Mo."
          : 'La pièce jointe ne doit pas dépasser 12 Mo.',
      );
      return;
    }

    this.prepareAttachmentPreview(file, kind);
  }

  private prepareAttachmentPreview(file: File, kind: 'image' | 'file'): void {
    this.revokePendingAttachmentPreview();
    this.pendingMediaUrl.set(null);
    this.pendingMediaKind.set(null);
    this.pendingVoiceDurationSeconds.set(0);
    this.selectedAttachmentName.set(file.name);

    const isImage = kind === 'image' || file.type.startsWith('image/');
    this.pendingAttachmentPreview.set({
      file,
      kind,
      objectUrl: URL.createObjectURL(file),
      name: file.name,
      sizeLabel: this.formatFileSize(file.size),
      typeLabel: this.mediaTypeLabel(file),
      isImage,
    });
  }

  private uploadPendingAttachmentAndSend(): void {
    const preview = this.pendingAttachmentPreview();
    const conversation = this.selectedConversation();

    if (!preview || !conversation || this.isUploadingMedia() || this.isSending()) {
      return;
    }

    this.isUploadingMedia.set(true);
    this.messagesService.uploadMedia(preview.file).subscribe({
      next: ({ mediaUrl }) => {
        this.isUploadingMedia.set(false);
        this.sendMessageWithMedia(mediaUrl);
      },
      error: () => {
        this.isUploadingMedia.set(false);
        this.feedback.error("Impossible d'envoyer ce média pour le moment.");
      },
    });
  }

  private revokePendingAttachmentPreview(): void {
    const preview = this.pendingAttachmentPreview();
    if (preview) {
      URL.revokeObjectURL(preview.objectUrl);
    }

    this.pendingAttachmentPreview.set(null);
  }

  private triggerDownload(url: string, fileName: string): void {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName || 'piece-jointe';
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  private formatFileSize(size: number): string {
    if (size < 1024) {
      return `${size} o`;
    }

    const units = ['Ko', 'Mo', 'Go'];
    let value = size / 1024;
    let unitIndex = 0;

    while (value >= 1024 && unitIndex < units.length - 1) {
      value /= 1024;
      unitIndex += 1;
    }

    return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
  }

  private mediaTypeLabel(file: File): string {
    if (file.type === 'application/pdf') {
      return 'PDF';
    }

    if (file.type.startsWith('image/')) {
      return file.type.replace('image/', '').toUpperCase();
    }

    const extension = file.name.includes('.') ? file.name.split('.').pop() : '';
    return extension ? extension.toUpperCase() : 'Document';
  }

  private uploadMediaForComposer(
    file: File,
    kind: 'image' | 'file' | 'audio',
    durationSeconds = 0,
  ): void {
    const conversation = this.selectedConversation();
    if (!conversation || this.isUploadingMedia() || this.isSending()) {
      return;
    }

    this.selectedAttachmentName.set(file.name);
    this.isUploadingMedia.set(true);
    this.messagesService.uploadMedia(file).subscribe({
      next: ({ mediaUrl }) => {
        this.isUploadingMedia.set(false);
        this.pendingMediaUrl.set(mediaUrl);
        this.pendingMediaKind.set(kind);
        this.pendingVoiceDurationSeconds.set(durationSeconds);
      },
      error: () => {
        this.isUploadingMedia.set(false);
        this.selectedAttachmentName.set(null);
        this.feedback.error("Impossible d'envoyer ce média pour le moment.");
      },
    });
  }

  protected startVoiceRecording(): void {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.feedback.error(this.voiceRecordingUnavailableMessage());
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      .then((stream) => {
        const mimeType = this.supportedVoiceMimeType();
        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        } catch (error) {
          stream.getTracks().forEach((track) => track.stop());
          throw error;
        }
        this.voiceChunks = [];
        this.mediaRecorder = recorder;
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) {
            this.voiceChunks.push(event.data);
          }
        };
        recorder.onstop = () => {
          const durationSeconds = this.voiceRecordingSeconds();
          this.clearVoiceRecordingTimer();
          this.stopVoiceLevelMeter();
          stream.getTracks().forEach((track) => track.stop());
          const voiceType = recorder.mimeType || mimeType || 'audio/webm';
          const voiceBlob = new Blob(this.voiceChunks, { type: voiceType });
          this.voiceChunks = [];
          this.mediaRecorder = null;
          this.voiceRecordingSeconds.set(0);
          this.voiceLevel.set(0);
          if (voiceBlob.size === 0) {
            return;
          }

          const file = new File(
            [voiceBlob],
            `message-vocal-${Date.now()}.${this.voiceFileExtension(voiceType)}`,
            {
              type: voiceType,
            },
          );
          this.uploadVoiceAndSend(file);
        };
        recorder.start();
        this.startVoiceLevelMeter(stream);
        this.isRecordingVoice.set(true);
        this.voiceRecordingSeconds.set(0);
        this.voiceRecordingTimer = setInterval(() => {
          this.voiceRecordingSeconds.update((seconds) => seconds + 1);
        }, 1000);
      })
      .catch((error: unknown) => {
        this.cancelVoiceRecording();
        this.feedback.error(this.voiceRecordingErrorMessage(error));
      });
  }

  protected stopVoiceRecording(): void {
    if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
      this.isRecordingVoice.set(false);
      return;
    }

    this.mediaRecorder.stop();
    this.isRecordingVoice.set(false);
  }

  protected cancelVoiceRecording(): void {
    this.voiceChunks = [];
    this.clearVoiceRecordingTimer();
    this.stopVoiceLevelMeter();
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stream.getTracks().forEach((track) => track.stop());
      this.mediaRecorder.onstop = null;
      this.mediaRecorder.stop();
    }
    this.mediaRecorder = null;
    this.isRecordingVoice.set(false);
    this.voiceRecordingSeconds.set(0);
    this.voiceLevel.set(0);
  }

  private clearVoiceRecordingTimer(): void {
    if (!this.voiceRecordingTimer) {
      return;
    }

    clearInterval(this.voiceRecordingTimer);
    this.voiceRecordingTimer = null;
  }

  private startVoiceLevelMeter(stream: MediaStream): void {
    const AudioContextCtor =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextCtor) {
      return;
    }

    this.stopVoiceLevelMeter();
    this.voiceAudioContext = new AudioContextCtor();
    this.voiceAnalyser = this.voiceAudioContext.createAnalyser();
    this.voiceAnalyser.fftSize = 256;
    const source = this.voiceAudioContext.createMediaStreamSource(stream);
    source.connect(this.voiceAnalyser);
    const data = new Uint8Array(this.voiceAnalyser.frequencyBinCount);

    const tick = () => {
      if (!this.voiceAnalyser) {
        return;
      }

      this.voiceAnalyser.getByteFrequencyData(data);
      const average = data.reduce((sum, value) => sum + value, 0) / data.length;
      this.voiceLevel.set(Math.min(1, average / 92));
      this.voiceLevelFrame = requestAnimationFrame(tick);
    };

    tick();
  }

  private stopVoiceLevelMeter(): void {
    if (this.voiceLevelFrame !== null) {
      cancelAnimationFrame(this.voiceLevelFrame);
      this.voiceLevelFrame = null;
    }
    this.voiceAnalyser = null;
    this.voiceAudioContext?.close().catch(() => undefined);
    this.voiceAudioContext = null;
    this.voiceLevel.set(0);
  }

  private supportedVoiceMimeType(): string {
    if (typeof MediaRecorder.isTypeSupported !== 'function') {
      return '';
    }

    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
      'audio/ogg',
    ];

    return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
  }

  private voiceFileExtension(mimeType: string): string {
    if (mimeType.includes('mp4')) return 'm4a';
    if (mimeType.includes('ogg')) return 'ogg';
    return 'webm';
  }

  private voiceRecordingUnavailableMessage(): string {
    if (!window.isSecureContext) {
      return 'Le micro fonctionne seulement sur HTTPS ou localhost dans le navigateur.';
    }

    return "L'enregistrement vocal n'est pas disponible sur ce navigateur.";
  }

  private voiceRecordingErrorMessage(error: unknown): string {
    const name = error instanceof DOMException ? error.name : '';

    switch (name) {
      case 'NotAllowedError':
      case 'SecurityError':
        return "Le navigateur bloque le micro pour ce site. Vérifiez l'autorisation du site dans la barre d'adresse.";
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return 'Aucun micro détecté sur cet appareil.';
      case 'NotReadableError':
      case 'TrackStartError':
        return 'Le micro est autorisé, mais il est déjà utilisé ou bloqué par Windows.';
      case 'AbortError':
        return "Le micro n'a pas pu démarrer. Fermez les autres applications audio puis réessayez.";
      case 'NotSupportedError':
        return "Ce navigateur ne supporte pas le format d'enregistrement vocal.";
      default:
        return "Impossible de démarrer l'enregistrement vocal. Vérifiez le micro puis réessayez.";
    }
  }

  protected openCounterOffer(): void {
    const proposal = this.visibleProposalStep();
    if (!proposal || !this.canRespondToProposal()) {
      return;
    }

    this.errorMessage.set(null);
    this.counterOfferAmount.set(Math.max(500, Math.round(proposal.amount || 0)));
    this.isCounterOfferOpen.set(true);
  }

  protected closeCounterOffer(): void {
    if (this.isUpdatingProposal()) {
      return;
    }

    this.errorMessage.set(null);
    this.isCounterOfferOpen.set(false);
  }

  protected updateCounterOfferAmount(value: string): void {
    const amount = Number(value.replace(/[^\d]/g, ''));
    this.counterOfferAmount.set(Number.isFinite(amount) ? amount : 0);
  }

  protected updateCounterOfferAmountFromEvent(event: Event): void {
    this.updateCounterOfferAmount((event.target as HTMLInputElement | null)?.value ?? '');
  }

  protected sendCounterOffer(): void {
    const proposal = this.visibleProposalStep();
    if (!proposal || this.isUpdatingProposal()) {
      return;
    }

    if (!this.validateProposalResponse(proposal, 'counter')) {
      return;
    }

    const negotiationId = proposal.negotiationId;
    const amount = Math.round(this.counterOfferAmount() ?? 0);
    if (!negotiationId || !this.validateCounterOfferAmount(proposal, amount)) {
      return;
    }

    this.isUpdatingProposal.set(true);
    this.errorMessage.set(null);

    this.proposalService
      .counterPriceProposal(negotiationId, {
        serviceId: proposal.professionalId ?? negotiationId,
        proposedAmount: amount,
        message: `Nouvelle offre du prestataire: ${this.formatAmount(amount)} FCFA.`,
        dateHeure: proposal.appointmentDate ?? undefined,
        adresseClient: proposal.address ?? undefined,
        dureeMinutes: proposal.durationMinutes,
      })
      .subscribe({
        next: (updatedProposal) => {
          this.upsertProposal(updatedProposal);
          this.pendingProposal.update((current) =>
            current?.negotiationId === updatedProposal.id
              ? {
                  ...current,
                  amount: updatedProposal.montantCourant,
                  status: updatedProposal.statut,
                  reservationId: updatedProposal.reservationId,
                }
              : current,
          );
          this.isUpdatingProposal.set(false);
          this.isCounterOfferOpen.set(false);
          this.counterOfferAmount.set(null);
          this.feedback.success('Nouvelle offre envoyée au client.');
        },
        error: () => {
          const message = "Impossible d'envoyer cette nouvelle offre.";
          this.errorMessage.set(message);
          this.feedback.error(message);
          this.isUpdatingProposal.set(false);
        },
      });
  }

  protected formatUnreadCount(value: number): string {
    return value > 99 ? '99+' : value.toString();
  }

  protected payAcceptedProposal(): void {
    const proposal = this.visibleProposalStep();

    if (!proposal || this.isPreparingPayment()) {
      return;
    }

    if (proposal.reservationId) {
      this.router.navigate(['/appointments', proposal.reservationId, 'payment'], {
        queryParams: this.buildPaymentReturnQuery(proposal),
      });
      return;
    }

    const draft = this.validateReservationPaymentDraft(proposal);
    if (!draft) {
      return;
    }

    this.createReservationCardFromProposal(proposal, draft);
  }

  private createReservationCardFromProposal(
    proposal: PendingProposal,
    draft: ReservationPaymentDraft,
  ): void {
    this.isPreparingPayment.set(true);
    this.errorMessage.set(null);
    this.proposalService
      .createReservationFromNegotiation({
        negotiationId: draft.negotiationId,
        dateHeure: draft.appointmentDate,
        adresseClient: draft.address,
        dureeMinutes: draft.durationMinutes,
        notes: `Réservation créée après acceptation du prix proposé : ${this.formatAmount(proposal.amount)} FCFA.`,
      })
      .subscribe({
        next: (reservation) => {
          this.isPreparingPayment.set(false);
          this.pendingProposal.update((current) =>
            current?.negotiationId === proposal.negotiationId
              ? {
                  ...current,
                  reservationId: reservation.id,
                  status: 'CONVERTIE_EN_RESERVATION',
                }
              : current,
          );
          this.router.navigate(['/appointments', reservation.id, 'payment'], {
            queryParams: this.buildPaymentReturnQuery({
              ...proposal,
              reservationId: reservation.id,
            }),
          });
          this.loadPriceProposals();
          this.refreshConversationsSilently();
        },
        error: (error) => {
          this.errorMessage.set(
            getHttpErrorMessage(error, 'Impossible de créer la réservation avant paiement.'),
          );
          this.isPreparingPayment.set(false);
        },
      });
  }

  protected cancelAcceptedProposal(): void {
    const proposal = this.visibleProposalStep();

    if (!proposal || this.isCancellingAcceptedProposal()) {
      return;
    }

    if (proposal.reservationId) {
      this.isCancellingAcceptedProposal.set(true);
      this.appointmentsService
        .cancelAppointment(proposal.reservationId, 'Annulation demandée depuis la messagerie.')
        .subscribe({
          next: () => {
            this.feedback.success('Réservation annulée.');
            this.appointmentPreview.set(null);
            this.pendingProposal.update((current) =>
              current?.negotiationId === proposal.negotiationId
                ? { ...current, status: 'ANNULEE', reservationId: null }
                : current,
            );
            this.isCancellingAcceptedProposal.set(false);
            this.loadPriceProposals();
            this.refreshConversationsSilently();
          },
          error: (error) => {
            this.errorMessage.set(
              getHttpErrorMessage(error, "Impossible d'annuler cette réservation."),
            );
            this.isCancellingAcceptedProposal.set(false);
          },
        });
      return;
    }

    if (!proposal.negotiationId) {
      this.errorMessage.set("Impossible d'annuler cette offre: identifiant manquant.");
      return;
    }

    this.isCancellingAcceptedProposal.set(true);
    this.proposalService
      .cancelPriceProposal(
        proposal.negotiationId,
        'Annulation demandée par le client depuis la messagerie.',
      )
      .subscribe({
        next: (updatedProposal) => {
          this.upsertProposal(updatedProposal);
          this.pendingProposal.update((current) =>
            current?.negotiationId === updatedProposal.id
              ? {
                  ...current,
                  amount: updatedProposal.montantCourant,
                  status: updatedProposal.statut,
                  reservationId: updatedProposal.reservationId,
                }
              : current,
          );
          this.feedback.success('Offre annulée.');
          this.isCancellingAcceptedProposal.set(false);
          this.loadPriceProposals();
          this.refreshConversationsSilently();
        },
        error: (error) => {
          this.errorMessage.set(getHttpErrorMessage(error, "Impossible d'annuler cette offre."));
          this.isCancellingAcceptedProposal.set(false);
        },
      });
  }

  protected acceptProposal(): void {
    const proposal = this.visibleProposalStep();
    if (!proposal || this.isUpdatingProposal()) {
      return;
    }

    if (!this.validateProposalResponse(proposal, 'accept')) {
      return;
    }
    const negotiationId = proposal.negotiationId;
    if (!negotiationId) {
      return;
    }

    this.isUpdatingProposal.set(true);
    this.errorMessage.set(null);

    this.proposalService.acceptPriceProposal(negotiationId).subscribe({
      next: (updatedProposal) => {
        this.upsertProposal(updatedProposal);
        this.pendingProposal.update((current) =>
          current?.negotiationId === updatedProposal.id
            ? {
                ...current,
                amount: updatedProposal.montantCourant,
                status: updatedProposal.statut,
                reservationId: updatedProposal.reservationId,
              }
            : current,
        );
        this.isUpdatingProposal.set(false);
        this.isCounterOfferOpen.set(false);
        this.feedback.success('Proposition acceptée.');
      },
      error: () => {
        const message = "Impossible d'accepter cette proposition.";
        this.errorMessage.set(message);
        this.feedback.error(message);
        this.isUpdatingProposal.set(false);
      },
    });
  }

  protected rejectProposal(): void {
    const proposal = this.visibleProposalStep();
    if (!proposal || this.isUpdatingProposal()) {
      return;
    }

    if (!this.validateProposalResponse(proposal, 'reject')) {
      return;
    }
    const negotiationId = proposal.negotiationId;
    if (!negotiationId) {
      return;
    }

    this.isUpdatingProposal.set(true);
    this.errorMessage.set(null);

    this.proposalService
      .rejectPriceProposal(negotiationId, 'Négociation annulée par le prestataire.')
      .subscribe({
        next: (updatedProposal) => {
          this.upsertProposal(updatedProposal);
          this.pendingProposal.update((current) =>
            current?.negotiationId === updatedProposal.id
              ? {
                  ...current,
                  amount: updatedProposal.montantCourant,
                  status: updatedProposal.statut,
                  reservationId: updatedProposal.reservationId,
                }
              : current,
          );
          this.isUpdatingProposal.set(false);
          this.isCounterOfferOpen.set(false);
          this.feedback.success('Négociation annulée.');
        },
        error: () => {
          const message = 'Impossible de refuser cette proposition.';
          this.errorMessage.set(message);
          this.feedback.error(message);
          this.isUpdatingProposal.set(false);
        },
      });
  }

  private loadConversations(): void {
    this.isLoadingConversations.set(true);
    this.errorMessage.set(null);

    if (!this.authSession.hasAuthenticatedSession()) {
      this.isLoadingConversations.set(false);
      return;
    }

    this.messagesService.listConversations().subscribe({
      next: (conversations) => {
        const sortedConversations = this.sortConversations(conversations);
        this.conversations.set(sortedConversations);
        this.hasMoreConversations.set(conversations.length === this.conversationsPageSize);
        const requestedConversationId = this.requestedConversationId();
        if (
          requestedConversationId &&
          !sortedConversations.some(
            (conversation) => conversation.id === requestedConversationId,
          ) &&
          conversations.length === this.conversationsPageSize
        ) {
          this.loadRequestedConversationPage(requestedConversationId, conversations.length);
          return;
        }
        const requestedReservationId = this.requestedReservationId();
        const requestedNegotiationId = this.requestedNegotiationId();
        const requestedDirectConversation = this.findDirectConversation(sortedConversations);
        const requestedConversation = sortedConversations.find(
          (conversation) => conversation.id === requestedConversationId,
        );
        const requestedReservationConversation = sortedConversations.find((conversation) =>
          this.isRequestedReservationConversation(conversation),
        );
        const requestedProposalConversation = this.findProposalConversation(sortedConversations);
        if (
          requestedReservationId &&
          !requestedReservationConversation &&
          !this.isRequestedReservationConversation(requestedConversation)
        ) {
          this.openReservationConversation(requestedReservationId);
          return;
        }
        if (requestedNegotiationId && !requestedProposalConversation && !requestedConversationId) {
          this.openNegotiationConversation(requestedNegotiationId);
          return;
        }
        if (
          this.hasRequestedDirectConversation() &&
          !requestedDirectConversation &&
          !requestedConversationId
        ) {
          this.openDirectConversation();
          return;
        }
        const selectedId =
          (requestedReservationId
            ? this.isRequestedReservationConversation(requestedConversation)
              ? requestedConversation?.id
              : null
            : requestedConversation?.id) ??
          requestedReservationConversation?.id ??
          requestedProposalConversation?.id ??
          requestedDirectConversation?.id ??
          null;
        this.selectedConversationId.set(selectedId);
        if (selectedId) {
          this.rememberSelectedConversation(selectedId);
        } else if (requestedConversationId) {
          this.forgetSelectedConversation();
          this.requestedConversationId.set(null);
        }
        this.loadPriceProposals();
        this.isLoadingConversations.set(false);

        if (selectedId) {
          this.messages.set(this.messagesByConversation.get(selectedId) ?? []);
          this.scrollThreadToBottom();
          this.messagesRealtime.joinConversation(selectedId);
          this.loadMessages(selectedId);
          this.loadAppointmentPreviewForSelectedConversation({ force: true });
        } else {
          this.messages.set([]);
        }
      },
      error: () => {
        const message = 'Impossible de charger vos conversations pour le moment.';
        this.errorMessage.set(message);
        this.feedback.error(message);
        this.isLoadingConversations.set(false);
      },
    });
  }

  private loadRequestedConversationPage(conversationId: string, offset: number): void {
    this.messagesService.listConversations(this.conversationsPageSize, offset).subscribe({
      next: (page) => {
        const knownIds = new Set(this.conversations().map((conversation) => conversation.id));
        this.conversations.update((items) =>
          this.sortConversations([
            ...items,
            ...page.filter((conversation) => !knownIds.has(conversation.id)),
          ]),
        );
        this.hasMoreConversations.set(page.length === this.conversationsPageSize);
        const requested = page.find((conversation) => conversation.id === conversationId);
        if (requested) {
          this.selectedConversationId.set(requested.id);
          this.rememberSelectedConversation(requested.id);
          this.messages.set(this.messagesByConversation.get(requested.id) ?? []);
          this.messagesRealtime.joinConversation(requested.id);
          this.loadMessages(requested.id);
          this.loadPriceProposals();
          this.loadAppointmentPreviewForSelectedConversation({ force: true });
          this.isLoadingConversations.set(false);
          return;
        }

        if (page.length === this.conversationsPageSize) {
          this.loadRequestedConversationPage(conversationId, offset + page.length);
          return;
        }

        this.hasMoreConversations.set(false);
        this.requestedConversationId.set(null);
        this.forgetSelectedConversation();
        this.loadPriceProposals();
        this.isLoadingConversations.set(false);
      },
      error: () => {
        this.isLoadingConversations.set(false);
        this.feedback.error('Impossible de retrouver cette conversation.');
      },
    });
  }

  private loadMessages(conversationId: string): void {
    const requestId = ++this.activeMessagesRequestId;
    this.isLoadingEarlierMessages.set(false);
    this.hasMoreMessages.set(false);
    const cachedMessages = this.messagesByConversation.get(conversationId);
    this.isLoadingMessages.set(!cachedMessages);

    this.messagesService.listMessages(conversationId, this.messagesPageSize).subscribe({
      next: (messages) => {
        if (
          requestId !== this.activeMessagesRequestId ||
          conversationId !== this.selectedConversationId()
        ) {
          return;
        }

        this.cacheConversationMessages(conversationId, messages);
        this.messages.set(this.messagesByConversation.get(conversationId) ?? []);
        this.hasMoreMessages.set(messages.length === this.messagesPageSize);
        this.scrollThreadToBottom();
        this.markConversationAsReadLocally(conversationId);
        this.isLoadingMessages.set(false);
        this.refreshConversationsSilently();
      },
      error: () => {
        if (
          requestId !== this.activeMessagesRequestId ||
          conversationId !== this.selectedConversationId()
        ) {
          return;
        }

        const message = 'Impossible de charger cette conversation.';
        this.errorMessage.set(message);
        this.feedback.error(message);
        this.isLoadingMessages.set(false);
      },
    });
  }

  private refreshConversationsSilently(): void {
    this.messagesService.listConversations().subscribe({
      next: (conversations) => {
        const latestIds = new Set(conversations.map((conversation) => conversation.id));
        this.conversations.set(
          this.sortConversations([
            ...conversations,
            ...this.conversations().filter((conversation) => !latestIds.has(conversation.id)),
          ]),
        );
        this.hasMoreConversations.set(
          conversations.length === this.conversationsPageSize ||
            this.conversations().length > conversations.length,
        );
        this.loadAppointmentPreviewForSelectedConversation({ force: true });
      },
    });
  }

  private startReservationRealtime(): void {
    if (!this.authSession.hasAuthenticatedSession() || this.reservationRealtimeSubscription) return;

    const scope = this.isProfessionalRole() ? 'PRESTATAIRE' : 'CLIENT';
    this.reservationRealtimeScope = scope;
    this.reservationRealtimeSubscription = this.reservationsRealtime
      .watchMyReservations(scope)
      .subscribe((event) => {
        const visibleReservationId = this.currentVisibleReservationId();
        if (event.reservationId === visibleReservationId) {
          this.loadAppointmentPreview(event.reservationId);
          return;
        }

        this.refreshConversationsSilently();
      });
  }

  private openReservationConversation(reservationId: string): void {
    this.messagesService.createConversation({ reservationId }).subscribe({
      next: (conversation) => {
        if (!this.isRequestedReservationConversation(conversation)) {
          this.errorMessage.set('La discussion privée liée à cette réservation est introuvable.');
          this.isLoadingConversations.set(false);
          return;
        }
        this.conversations.set(this.sortConversations([conversation, ...this.conversations()]));
        this.selectedConversationId.set(conversation.id);
        this.requestedConversationId.set(conversation.id);
        this.rememberSelectedConversation(conversation.id);
        this.loadPriceProposals();
        this.isLoadingConversations.set(false);
        this.messages.set(this.messagesByConversation.get(conversation.id) ?? []);
        this.scrollThreadToBottom();
        this.messagesRealtime.joinConversation(conversation.id);
        this.loadMessages(conversation.id);
        this.loadAppointmentPreview(reservationId);
      },
      error: () => {
        const message = "Impossible d'ouvrir la discussion liée à cette réservation.";
        this.errorMessage.set(message);
        this.feedback.error(message);
        this.isLoadingConversations.set(false);
      },
    });
  }

  private uploadVoiceAndSend(file: File): void {
    const conversation = this.selectedConversation();
    if (!conversation || this.isUploadingMedia() || this.isSending()) {
      return;
    }

    this.isUploadingMedia.set(true);
    this.messagesService.uploadMedia(file).subscribe({
      next: ({ mediaUrl }) => {
        this.isUploadingMedia.set(false);
        this.sendUploadedVoice(conversation.id, mediaUrl);
      },
      error: () => {
        this.isUploadingMedia.set(false);
        this.feedback.error("Impossible d'envoyer le message vocal pour le moment.");
      },
    });
  }

  private sendUploadedVoice(conversationId: string, mediaUrl: string): void {
    if (this.isSending()) return;

    this.isSending.set(true);
    this.messagesService.sendMessage(conversationId, '', mediaUrl).subscribe({
      next: (message) => {
        this.upsertMessage(message);
        this.isSending.set(false);
        this.refreshConversationsSilently();
      },
      error: () => {
        this.isSending.set(false);
        this.feedback.error("Impossible d'envoyer le message vocal pour le moment.");
      },
    });
  }

  private openNegotiationConversation(negotiationId: string): void {
    this.messagesService.createConversation({ negotiationId }).subscribe({
      next: (conversation) => {
        this.conversations.set(this.sortConversations([conversation, ...this.conversations()]));
        this.selectedConversationId.set(conversation.id);
        this.requestedConversationId.set(conversation.id);
        this.rememberSelectedConversation(conversation.id);
        this.pendingProposal.update((proposal) =>
          proposal?.negotiationId === negotiationId
            ? { ...proposal, conversationId: conversation.id }
            : proposal,
        );
        this.loadPriceProposals();
        this.isLoadingConversations.set(false);
        this.messages.set(this.messagesByConversation.get(conversation.id) ?? []);
        this.scrollThreadToBottom();
        this.messagesRealtime.joinConversation(conversation.id);
        this.loadMessages(conversation.id);
      },
      error: () => {
        const message = "Impossible d'ouvrir la discussion liée à cette négociation.";
        this.errorMessage.set(message);
        this.feedback.error(message);
        this.isLoadingConversations.set(false);
      },
    });
  }

  private openDirectConversation(): void {
    if (this.isOpeningDirectConversation) {
      return;
    }

    const professionalProfileId =
      this.normalizeUuid(this.requestedDirectProfessionalId()) ?? undefined;
    const professionalUserId =
      this.normalizeUuid(this.requestedDirectProfessionalUserId()) ?? undefined;
    if (!professionalProfileId && !professionalUserId) {
      this.isLoadingConversations.set(false);
      return;
    }

    this.isOpeningDirectConversation = true;
    this.messagesService
      .createConversation({ professionalProfileId, professionalUserId })
      .subscribe({
        next: (conversation) => {
          this.isOpeningDirectConversation = false;
          this.conversations.set(this.sortConversations([conversation, ...this.conversations()]));
          this.selectedConversationId.set(conversation.id);
          this.requestedConversationId.set(conversation.id);
          this.rememberSelectedConversation(conversation.id);
          this.loadPriceProposals();
          this.isLoadingConversations.set(false);
          this.messages.set(this.messagesByConversation.get(conversation.id) ?? []);
          this.scrollThreadToBottom();
          this.messagesRealtime.joinConversation(conversation.id);
          this.loadMessages(conversation.id);
        },
        error: () => {
          this.isOpeningDirectConversation = false;
          const message = "Impossible d'ouvrir la discussion avec ce professionnel.";
          this.errorMessage.set(message);
          this.feedback.error(message);
          this.isLoadingConversations.set(false);
        },
      });
  }

  private loadPriceProposals(): void {
    if (!this.authSession.hasAuthenticatedSession()) {
      return;
    }

    const scope = this.resolveNegotiationScope();
    if (!scope) {
      this.priceProposals.set([]);
      return;
    }

    this.proposalService.listMyPriceProposals(scope).subscribe({
      next: (proposals) => {
        this.priceProposals.set(
          proposals.filter((proposal) => this.isVisibleProposalStatus(proposal.statut)),
        );
        this.loadAppointmentPreviewForVisibleProposal({ force: true });
      },
      error: () => {
        this.priceProposals.set([]);
      },
    });
  }

  private refreshPendingProposalStatus(): void {
    const proposal = this.pendingProposal();

    if (!proposal?.negotiationId || !this.authSession.hasAuthenticatedSession()) {
      return;
    }

    const scope = this.resolveNegotiationScope();
    if (!scope) {
      return;
    }

    this.proposalService.listMyPriceProposals(scope).subscribe({
      next: (proposals) => {
        const currentProposal = proposals.find((item) => item.id === proposal.negotiationId);
        if (!currentProposal) {
          return;
        }

        this.pendingProposal.set({
          ...proposal,
          amount: currentProposal.montantCourant || proposal.amount,
          status: currentProposal.statut,
          reservationId: currentProposal.reservationId,
        });
        this.upsertProposal(currentProposal);
        if (currentProposal.reservationId) {
          this.loadAppointmentPreview(currentProposal.reservationId);
        }
      },
      error: () => undefined,
    });
  }

  private startProposalRefresh(): void {
    if (!this.authSession.hasAuthenticatedSession() || this.proposalStatusRefreshId) {
      return;
    }

    this.proposalStatusRefreshId = setInterval(() => {
      this.refreshConversationsSilently();
      this.loadPriceProposals();
      const conversationId = this.selectedConversationId();
      if (conversationId) {
        this.refreshMessagesSilently(conversationId);
      }
      this.loadAppointmentPreviewForSelectedConversation({ force: true });
      this.refreshPendingProposalStatus();
    }, 10000);
  }

  private readPendingProposalFromQuery(): void {
    const query = this.route.snapshot.queryParamMap;
    const rawAmount = Number(query.get('amount'));
    const professionalId = query.get('professionalId');
    const professionalUserId = query.get('professionalUserId');
    const conversationId = query.get('conversationId');
    const negotiationId = query.get('negotiationId');
    const reservationId = query.get('reservationId');
    const status = query.get('status');

    this.requestedConversationId.set(conversationId);
    this.requestedReservationId.set(reservationId);
    this.requestedNegotiationId.set(negotiationId);
    this.requestedDirectProfessionalId.set(professionalId);
    this.requestedDirectProfessionalUserId.set(professionalUserId);

    if (
      !negotiationId &&
      !reservationId &&
      !status &&
      (!Number.isFinite(rawAmount) || rawAmount <= 0)
    ) {
      return;
    }

    // Les boutons lies a une reservation ou une negociation possedent deja
    // une reference metier fiable. Le widget ne doit pas dependre de champs
    // d'affichage optionnels comme le montant ou le profil professionnel.
    if (
      !negotiationId &&
      !reservationId &&
      !conversationId &&
      !professionalId &&
      !professionalUserId &&
      !Number.isFinite(rawAmount)
    ) {
      return;
    }

    this.pendingProposal.set({
      negotiationId,
      conversationId,
      professionalId,
      providerName: query.get('providerName') || 'le prestataire',
      serviceName: query.get('serviceName') || 'service',
      amount: Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : 0,
      status,
      reservationId,
      appointmentDate: query.get('appointmentDate'),
      address: query.get('address'),
      durationMinutes: Number(query.get('durationMinutes')) || 60,
      proposalMessage: null,
    });
  }

  private restoreLastSelectedConversation(): void {
    if (
      this.requestedConversationId() ||
      this.requestedReservationId() ||
      this.requestedNegotiationId() ||
      this.requestedDirectProfessionalId() ||
      this.requestedDirectProfessionalUserId()
    ) {
      return;
    }

    const conversationId = this.messagesNavigationState.getLastConversationId(
      this.currentUser()?.id,
    );
    this.requestedConversationId.set(this.normalizeUuid(conversationId));
  }

  private rememberSelectedConversation(conversationId: string): void {
    const normalizedId = this.normalizeUuid(conversationId);
    if (!normalizedId) return;

    this.messagesNavigationState.rememberConversation(this.currentUser()?.id, normalizedId);
  }

  private forgetSelectedConversation(): void {
    this.messagesNavigationState.forgetConversation(this.currentUser()?.id);
  }

  private hasRequestedDirectConversation(): boolean {
    return Boolean(
      this.requestedDirectProfessionalId() || this.requestedDirectProfessionalUserId(),
    );
  }

  private normalizeUuid(value: string | null): string | null {
    const candidate = value?.trim();
    if (!candidate) return null;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      candidate,
    )
      ? candidate
      : null;
  }

  private findDirectConversation(conversations: Conversation[]): Conversation | null {
    const professionalProfileId = this.requestedDirectProfessionalId();
    const professionalUserId = this.requestedDirectProfessionalUserId();
    if (!professionalProfileId && !professionalUserId) return null;

    return (
      conversations.find(
        (conversation) =>
          (professionalProfileId &&
            (conversation.professionalProfileId === professionalProfileId ||
              conversation.counterpart.professionalProfileId === professionalProfileId)) ||
          (professionalUserId &&
            (conversation.professionalUserId === professionalUserId ||
              conversation.counterpart.userId === professionalUserId)),
      ) ?? null
    );
  }

  private isRequestedReservationConversation(
    conversation: Conversation | null | undefined,
  ): conversation is Conversation {
    const reservationId = this.requestedReservationId();
    if (!conversation || !reservationId || conversation.counterpart.isAdmin) {
      return false;
    }

    const professionalProfileId = this.requestedDirectProfessionalId();
    return (
      conversation.reservationId === reservationId &&
      (!professionalProfileId || conversation.professionalProfileId === professionalProfileId)
    );
  }

  private findProposalConversation(conversations: Conversation[]): Conversation | null {
    const proposal = this.pendingProposal();
    const requestedConversationId = this.requestedConversationId();

    if (requestedConversationId) {
      const requested = conversations.find(
        (conversation) => conversation.id === requestedConversationId,
      );
      if (requested) return requested;
    }

    if (!proposal) {
      return null;
    }

    return (
      conversations.find((conversation) => conversation.id === proposal.conversationId) ??
      conversations.find(
        (conversation) =>
          conversation.counterpart.professionalProfileId === proposal.professionalId ||
          conversation.counterpart.name === proposal.providerName,
      ) ??
      null
    );
  }

  private isProposalForConversation(
    proposal: PendingProposal,
    conversation: Conversation | null,
  ): boolean {
    if (!conversation) {
      return true;
    }

    return (
      conversation.id === proposal.conversationId ||
      conversation.counterpart.professionalProfileId === proposal.professionalId ||
      conversation.counterpart.name === proposal.providerName
    );
  }

  private proposalFromConversation(conversation: Conversation): PendingProposal | null {
    const professionalId =
      conversation.professionalProfileId ?? conversation.counterpart.professionalProfileId;
    const clientId = this.isProfessionalRole()
      ? conversation.counterpart.userId
      : this.currentUser()?.id;
    const requestedNegotiationId = this.requestedNegotiationId();
    const proposals = this.priceProposals();
    const proposal =
      (requestedNegotiationId
        ? proposals.find((item) => item.id === requestedNegotiationId)
        : null) ??
      proposals.find(
        (item) =>
          professionalId &&
          item.professionnelId === professionalId &&
          (!clientId || item.clientId === clientId),
      );

    if (!proposal) {
      return null;
    }
    const details = this.extractProposalDetails(proposal.messageCourant);

    return {
      negotiationId: proposal.id,
      conversationId: conversation.id,
      professionalId: proposal.professionnelId,
      providerName: this.isProfessionalRole() ? 'vous' : conversation.counterpart.name,
      serviceName: details.serviceName ?? 'service',
      amount: proposal.montantCourant || proposal.montantInitial,
      status: proposal.statut,
      reservationId: proposal.reservationId,
      appointmentDate: proposal.dateHeureProposee ?? details.appointmentDate,
      address: proposal.adresseClientProposee ?? details.address,
      durationMinutes: proposal.dureeMinutesProposee ?? details.durationMinutes ?? 60,
      proposalMessage: proposal.messageCourant,
    };
  }

  private isVisibleProposalStatus(status: string): boolean {
    return (
      status === 'EN_ATTENTE_PRESTATAIRE' ||
      status === 'EN_ATTENTE_CLIENT' ||
      status === 'ACCEPTEE' ||
      status === 'CONVERTIE_EN_RESERVATION'
    );
  }

  private resolveNegotiationScope(): 'CLIENT' | 'PRESTATAIRE' | null {
    const role = this.authSession.getAuthenticatedRole();
    if (role === 'CLIENT') return 'CLIENT';
    if (role === 'PRESTATAIRE' || role === 'MEDECIN') return 'PRESTATAIRE';
    return null;
  }

  private upsertProposal(proposal: NegotiationView): void {
    this.priceProposals.update((items) => {
      const others = items.filter((item) => item.id !== proposal.id);
      return this.isVisibleProposalStatus(proposal.statut) ? [proposal, ...others] : others;
    });
  }

  private refreshMessagesSilently(conversationId: string): void {
    this.messagesService.listMessages(conversationId, this.messagesPageSize).subscribe({
      next: (messages) => {
        this.cacheConversationMessages(conversationId, messages);
        if (conversationId === this.selectedConversationId()) {
          this.messages.set(this.messagesByConversation.get(conversationId) ?? []);
          this.scrollThreadToBottom();
        }
      },
    });
  }

  private startRealtimeMessaging(): void {
    if (!this.authSession.hasAuthenticatedSession()) {
      return;
    }

    this.messagesRealtime.connect();
    this.realtimeMessageSubscription = this.messagesRealtime.messageCreated$.subscribe(
      (message) => {
        const isSelectedConversation = message.conversationId === this.selectedConversationId();
        this.upsertConversationFromMessage(message, isSelectedConversation);

        if (!isSelectedConversation) {
          this.refreshConversationsSilently();
          return;
        }

        this.upsertMessage(message);
        this.messagesRealtime.joinConversation(message.conversationId);
        this.refreshConversationsSilently();
      },
    );
  }

  private upsertMessage(message: ConversationMessage): void {
    const cachedMessages = this.mergeMessage(
      this.messagesByConversation.get(message.conversationId) ?? [],
      message,
    );
    this.messagesByConversation.set(message.conversationId, cachedMessages);

    if (message.conversationId !== this.selectedConversationId()) {
      return;
    }

    this.messages.update((items) => {
      if (items.some((item) => item.id === message.id)) {
        return items;
      }

      return this.sortMessages([...items, message]);
    });
    this.scrollThreadToBottom();
  }

  private upsertConversationFromMessage(message: ConversationMessage, isOpen: boolean): void {
    const shouldIncrementUnread = !isOpen && !this.isOwnMessage(message);

    this.conversations.update((items) => {
      const nextItems = items.map((conversation) => {
        if (conversation.id !== message.conversationId) {
          return conversation;
        }

        return {
          ...conversation,
          lastMessageAt: message.createdAt,
          unreadCount: shouldIncrementUnread
            ? conversation.unreadCount + 1
            : conversation.unreadCount,
          lastMessage: {
            id: message.id,
            senderId: message.senderId,
            content: message.content,
            mediaUrl: message.mediaUrl,
            createdAt: message.createdAt,
          },
        };
      });

      return this.sortConversations(nextItems);
    });
  }

  private cacheConversationMessages(conversationId: string, messages: ConversationMessage[]): void {
    const merged = new Map(
      (this.messagesByConversation.get(conversationId) ?? []).map((message) => [
        message.id,
        message,
      ]),
    );
    messages.forEach((message) => merged.set(message.id, message));
    this.messagesByConversation.set(conversationId, this.sortMessages([...merged.values()]));
  }

  private mergeMessage(
    messages: ConversationMessage[],
    message: ConversationMessage,
  ): ConversationMessage[] {
    const withoutDuplicate = messages.filter((item) => item.id !== message.id);
    return this.sortMessages([...withoutDuplicate, message]);
  }

  private sortMessages(messages: ConversationMessage[]): ConversationMessage[] {
    return [...messages].sort((first, second) => {
      const firstTime = new Date(first.createdAt).getTime();
      const secondTime = new Date(second.createdAt).getTime();
      return firstTime - secondTime;
    });
  }

  private sortConversations(conversations: Conversation[]): Conversation[] {
    return [...conversations].sort((first, second) => {
      const firstPinned = this.pinnedConversationIds().has(first.id);
      const secondPinned = this.pinnedConversationIds().has(second.id);
      if (firstPinned !== secondPinned) return firstPinned ? -1 : 1;

      const firstFavorite = this.favoriteConversationIds().has(first.id);
      const secondFavorite = this.favoriteConversationIds().has(second.id);
      if (firstFavorite !== secondFavorite) return firstFavorite ? -1 : 1;

      const firstTime = new Date(first.lastMessageAt || first.createdAt).getTime();
      const secondTime = new Date(second.lastMessageAt || second.createdAt).getTime();
      return secondTime - firstTime;
    });
  }

  private restoreConversationPreferences(): void {
    const key = this.conversationPreferencesStorageKey();
    if (!key || typeof globalThis.localStorage === 'undefined') return;

    try {
      const stored = JSON.parse(
        globalThis.localStorage.getItem(key) ?? '{}',
      ) as Partial<ConversationPreferences>;
      this.favoriteConversationIds.set(
        new Set(this.readConversationPreferenceIds(stored.favoriteIds)),
      );
      this.pinnedConversationIds.set(new Set(this.readConversationPreferenceIds(stored.pinnedIds)));
    } catch {
      this.favoriteConversationIds.set(new Set());
      this.pinnedConversationIds.set(new Set());
    }
  }

  private persistConversationPreferences(): void {
    const key = this.conversationPreferencesStorageKey();
    if (!key || typeof globalThis.localStorage === 'undefined') return;

    const preferences: ConversationPreferences = {
      favoriteIds: [...this.favoriteConversationIds()],
      pinnedIds: [...this.pinnedConversationIds()],
    };
    globalThis.localStorage.setItem(key, JSON.stringify(preferences));
  }

  private conversationPreferencesStorageKey(): string | null {
    const userId = this.currentUser()?.id?.trim();
    return userId ? `jokko:messages:${userId}:preferences` : null;
  }

  private readConversationPreferenceIds(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.filter(
      (id): id is string => typeof id === 'string' && this.normalizeUuid(id) !== null,
    );
  }

  private scrollThreadToBottom(): void {
    if (this.pendingThreadScrollId) {
      clearTimeout(this.pendingThreadScrollId);
    }

    this.pendingThreadScrollId = setTimeout(() => {
      const thread = this.messageThread?.nativeElement;
      if (!thread) return;
      thread.scrollTo({ top: thread.scrollHeight, behavior: 'smooth' });
      this.pendingThreadScrollId = null;
    }, 0);
  }

  private markConversationAsReadLocally(conversationId: string): void {
    this.conversations.update((items) =>
      items.map((conversation) =>
        conversation.id === conversationId ? { ...conversation, unreadCount: 0 } : conversation,
      ),
    );
  }

  private currentVisibleReservationId(): string | null {
    const requestedNegotiationId = this.requestedNegotiationId();
    const requestedProposal = this.visibleProposal();
    if (requestedNegotiationId && requestedProposal?.negotiationId === requestedNegotiationId) {
      // Une nouvelle negociation entre deux personnes peut reutiliser une
      // conversation qui contient encore l'ancien rendez-vous du meme duo.
      // Tant que la negociation courante n'a pas cree sa propre reservation,
      // cet ancien rendez-vous ne doit pas masquer le widget En negociation.
      return requestedProposal.reservationId;
    }

    const conversation = this.selectedConversation();
    if (conversation?.reservationId) {
      return conversation.reservationId;
    }

    const proposalReservationId = this.visibleProposal()?.reservationId;
    if (proposalReservationId) {
      return proposalReservationId;
    }

    const requestedReservationId = this.requestedReservationId();
    if (!requestedReservationId) {
      return null;
    }

    const requestedConversationId = this.requestedConversationId();
    if (!conversation || !requestedConversationId || conversation.id === requestedConversationId) {
      return requestedReservationId;
    }

    return null;
  }

  private isCompletedReservationGracePeriodActive(appointment: AppointmentView): boolean {
    if (appointment.status !== 'TERMINEE') return false;

    const completedAt = new Date(appointment.updatedAt).getTime();
    if (!Number.isFinite(completedAt)) return false;

    return this.completionClock() - completedAt < 5 * 60 * 1000;
  }

  private loadAppointmentPreviewForVisibleProposal(options: { force?: boolean } = {}): void {
    const proposal = this.visibleProposal();
    if (!proposal?.reservationId) {
      return;
    }

    if (!options.force && this.appointmentPreview()?.id === proposal.reservationId) {
      return;
    }

    this.loadAppointmentPreview(proposal.reservationId);
  }

  private loadAppointmentPreviewForSelectedConversation(options: { force?: boolean } = {}): void {
    const reservationId = this.currentVisibleReservationId();
    if (!reservationId) {
      return;
    }

    if (!options.force && this.appointmentPreview()?.id === reservationId) {
      return;
    }

    this.loadAppointmentPreview(reservationId);
  }

  private loadAppointmentPreview(reservationId: string): void {
    this.isLoadingAppointmentPreview.set(true);
    this.appointmentsService.getAppointmentById(reservationId).subscribe({
      next: (appointment) => {
        this.appointmentPreviewByReservationId.set(appointment.id, appointment);
        this.appointmentPreview.set(appointment);
        this.isLoadingAppointmentPreview.set(false);
      },
      error: () => {
        this.errorMessage.set('Impossible de charger le résumé du rendez-vous.');
        this.isLoadingAppointmentPreview.set(false);
      },
    });
  }

  private extractProposalDetails(message: string | null): {
    appointmentDate: string | null;
    address: string | null;
    durationMinutes: number | null;
    serviceName: string | null;
  } {
    if (!message) {
      return {
        appointmentDate: null,
        address: null,
        durationMinutes: null,
        serviceName: null,
      };
    }

    const serviceMatch = message.match(/Service:\s*([^.]+)\./i);
    const dateMatch = message.match(/Date souhait[ée]e:\s*([^.]+)\./i);
    const addressMatch = message.match(/Adresse:\s*([^.]+)\./i);
    const durationMatch = message.match(/Dur[ée]e:\s*(\d{1,4})\s*minutes?\./i);
    const parsedDuration = durationMatch ? Number(durationMatch[1]) : null;
    const durationMinutes =
      typeof parsedDuration === 'number' &&
      Number.isInteger(parsedDuration) &&
      parsedDuration >= 5 &&
      parsedDuration <= 1440
        ? parsedDuration
        : null;

    return {
      appointmentDate: dateMatch ? this.parseProposalDate(dateMatch[1]) : null,
      address: addressMatch?.[1]?.trim() || null,
      durationMinutes,
      serviceName: serviceMatch?.[1]?.trim() || null,
    };
  }

  private resolveReservationDraft(proposal: PendingProposal): {
    appointmentDate: string | null;
    address: string | null;
    durationMinutes: number;
  } {
    const messageDetails = this.extractProposalDetails(
      proposal.proposalMessage || proposal.serviceName,
    );

    return {
      appointmentDate: proposal.appointmentDate || messageDetails.appointmentDate,
      address: proposal.address || messageDetails.address,
      durationMinutes: proposal.durationMinutes || messageDetails.durationMinutes || 60,
    };
  }

  private parseProposalDate(value: string): string | null {
    const normalized = value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
    const match = normalized.match(
      /^(\d{1,2})\s+([A-Z]+)\s+(\d{4})(?:(?:\s+(?:A|À))?\s+(\d{1,2})[:H](\d{2}))?$/,
    );
    if (!match) {
      return null;
    }

    const months: Record<string, number> = {
      JANVIER: 0,
      FEVRIER: 1,
      MARS: 2,
      AVRIL: 3,
      MAI: 4,
      JUIN: 5,
      JUILLET: 6,
      AOUT: 7,
      SEPTEMBRE: 8,
      OCTOBRE: 9,
      NOVEMBRE: 10,
      DECEMBRE: 11,
    };
    const month = months[match[2]];
    if (month === undefined) {
      return null;
    }

    const hours = match[4] ? Number(match[4]) : 12;
    const minutes = match[5] ? Number(match[5]) : 0;
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      return null;
    }

    const date = new Date(Date.UTC(Number(match[3]), month, Number(match[1]), hours, minutes, 0));
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  private buildPaymentReturnQuery(proposal: PendingProposal): Record<string, string | number> {
    const query: Record<string, string | number> = {
      returnTo: 'messages',
      reservationId: proposal.reservationId || '',
      professionalId: proposal.professionalId || '',
      providerName: proposal.providerName,
      serviceName: proposal.serviceName,
      amount: proposal.amount,
      status: proposal.status || '',
    };

    const conversationId = proposal.conversationId || this.selectedConversationId();
    if (conversationId) {
      query['conversationId'] = conversationId;
    }

    if (proposal.negotiationId) {
      query['negotiationId'] = proposal.negotiationId;
    }

    if (proposal.appointmentDate) {
      query['appointmentDate'] = proposal.appointmentDate;
    }

    if (proposal.address) {
      query['address'] = proposal.address;
    }

    if (proposal.durationMinutes) {
      query['durationMinutes'] = proposal.durationMinutes;
    }

    return query;
  }

  private validateCounterOfferAmount(proposal: PendingProposal, amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 500) {
      this.errorMessage.set('Saisissez une nouvelle offre valide, à partir de 500 FCFA.');
      return false;
    }

    if (amount > 100_000_000) {
      this.errorMessage.set('Le montant de la nouvelle offre est trop élevé.');
      return false;
    }

    if (amount === Math.round(proposal.amount)) {
      this.errorMessage.set(
        'La contre-proposition doit être différente du prix proposé par le client.',
      );
      return false;
    }

    return true;
  }

  private validateProposalResponse(
    proposal: PendingProposal,
    action: 'accept' | 'reject' | 'counter',
  ): boolean {
    if (!this.isProfessionalRole()) {
      this.errorMessage.set('Seul le prestataire peut traiter cette proposition.');
      return false;
    }

    if (!proposal.negotiationId) {
      this.errorMessage.set('Impossible de traiter cette proposition: identifiant manquant.');
      return false;
    }

    if (proposal.status !== 'EN_ATTENTE_PRESTATAIRE') {
      const actionLabel =
        action === 'accept' ? 'acceptee' : action === 'reject' ? 'annulee' : 'modifiee';
      this.errorMessage.set(`Cette proposition ne peut plus être ${actionLabel}.`);
      return false;
    }

    if (!Number.isFinite(proposal.amount) || proposal.amount <= 0) {
      this.errorMessage.set('Impossible de traiter cette proposition: montant invalide.');
      return false;
    }

    return true;
  }

  private validateReservationPaymentDraft(
    proposal: PendingProposal,
  ): ReservationPaymentDraft | null {
    if (this.currentUser()?.role !== 'CLIENT') {
      this.errorMessage.set('Seul le client peut préparer le paiement de cette réservation.');
      return null;
    }

    if (proposal.status !== 'ACCEPTEE') {
      this.errorMessage.set('Le paiement est disponible seulement après acceptation du prix.');
      return null;
    }

    if (!proposal.negotiationId) {
      this.errorMessage.set('Impossible de créer la réservation : proposition introuvable.');
      return null;
    }

    if (!Number.isFinite(proposal.amount) || proposal.amount <= 0) {
      this.errorMessage.set('Impossible de créer la réservation : montant invalide.');
      return null;
    }

    const draft = this.resolveReservationDraft(proposal);
    const appointmentDate = draft.appointmentDate;
    const scheduledAt = appointmentDate ? new Date(appointmentDate) : null;
    if (!appointmentDate || !scheduledAt || Number.isNaN(scheduledAt.getTime())) {
      this.errorMessage.set('Impossible de créer la réservation : date du rendez-vous manquante.');
      return null;
    }

    if (scheduledAt.getTime() <= Date.now()) {
      this.errorMessage.set(
        'Impossible de créer la réservation : la date du rendez-vous est déjà passée.',
      );
      return null;
    }

    const address = draft.address?.trim().replace(/\s+/g, ' ') ?? '';
    if (address.length < 5 || address.length > 180) {
      this.errorMessage.set(
        'Impossible de créer la réservation : adresse du rendez-vous invalide.',
      );
      return null;
    }

    const durationMinutes = Math.trunc(Number(draft.durationMinutes));
    if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 1440) {
      this.errorMessage.set('Impossible de créer la réservation : durée du rendez-vous invalide.');
      return null;
    }

    return {
      negotiationId: proposal.negotiationId,
      appointmentDate,
      address,
      durationMinutes,
    };
  }

  private isProfessionalRole(): boolean {
    const role = this.currentUser()?.role;
    return role === 'PRESTATAIRE' || role === 'MEDECIN';
  }

  private isCurrentUserId(userId: string | null | undefined): boolean {
    const currentUserId = this.currentUser()?.id;
    return Boolean(userId && currentUserId && userId.trim() === currentUserId.trim());
  }

  private isConversationClient(conversation: Conversation): boolean {
    return this.isCurrentUserId(conversation.clientUserId);
  }

  private isClientViewerForAppointment(appointment: AppointmentView): boolean {
    return this.isCurrentUserId(appointment.clientId);
  }

  private appointmentStatusLabel(status: AppointmentView['status']): string {
    return reservationStatusLabel(status);
  }

  private appointmentStatusTone(
    status: AppointmentView['status'],
  ): ConversationReservationCard['statusTone'] {
    return this.reservationToneForMessages(status);
  }

  private reservationToneForMessages(
    status: AppointmentView['status'],
  ): ConversationReservationCard['statusTone'] {
    const tone = reservationStatusTone(status);
    if (tone === 'blue') return 'active';
    if (tone === 'green') return 'success';
    if (tone === 'red') return 'danger';
    return 'neutral';
  }

  private proposalStatusLabel(status: string | null): string {
    return sharedNegotiationStatusLabel(status);
  }

  private proposalStatusTone(status: string | null): ConversationReservationCard['statusTone'] {
    switch (status) {
      case 'ACCEPTEE':
      case 'CONVERTIE_EN_RESERVATION':
        return 'success';
      case 'REFUSEE':
      case 'ANNULEE':
        return 'danger';
      case 'EN_ATTENTE_CLIENT':
      case 'EN_ATTENTE_PRESTATAIRE':
        return 'danger';
      default:
        return isNegotiationInProgressStatus(status) ? 'danger' : 'neutral';
    }
  }

  private formatFullDateTimePart(value: string, part: 'date' | 'time'): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return part === 'date' ? 'Date à confirmer' : 'Heure à confirmer';
    }

    if (part === 'date') {
      return new Intl.DateTimeFormat('fr-FR', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      }).format(date);
    }

    return new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  private appointmentDetailLink(appointment: AppointmentView): string[] {
    return this.reservationDetailLink(
      appointment.id,
      appointment.status,
      this.isClientViewerForAppointment(appointment),
    );
  }

  private reservationDetailLink(
    reservationId: string,
    status: string | null,
    canPay: boolean,
  ): string[] {
    if (status === 'CONFIRMEE' && canPay) {
      return ['/appointments', reservationId, 'payment'];
    }

    return ['/appointments', reservationId];
  }

  private appointmentDetailQueryParams(): Record<string, string | number> {
    return {
      returnUrl: '/messages',
    };
  }

  private negotiationDetailLink(proposal: PendingProposal): string[] | null {
    if (!proposal.professionalId) {
      return null;
    }

    return ['/services', proposal.professionalId, 'proposition'];
  }

  private negotiationDetailQueryParams(proposal: PendingProposal): Record<string, string | number> {
    const query: Record<string, string | number> = {
      returnTo: 'messages',
    };

    if (proposal.negotiationId) {
      query['negotiationId'] = proposal.negotiationId;
    }

    if (proposal.conversationId || this.selectedConversationId()) {
      query['conversationId'] = proposal.conversationId || this.selectedConversationId() || '';
    }

    if (this.isProfessionalRole()) {
      query['mode'] = 'prestataire';
    }

    return query;
  }

  private isPaidConversationStatus(status: string | null | undefined): boolean {
    return (
      status === 'PAYEE_SEQUESTRE' ||
      status === 'CONFIRMEE' ||
      status === 'EN_COURS' ||
      status === 'TERMINEE' ||
      status === 'ANNULEE' ||
      status === 'LITIGE'
    );
  }
}
