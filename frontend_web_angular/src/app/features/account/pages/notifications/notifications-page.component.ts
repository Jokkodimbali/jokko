import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { EMPTY, Subject, catchError, finalize, forkJoin, merge, switchMap, timer } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MessagesRealtimeService } from '../../../messages/data-access/messages-realtime.service';
import { userInitials } from '../../../../shared/utils/user-initials';
import { AuthSessionService } from '../../../../core/auth/auth-session.service';
import {
  formatNotificationTitle,
  isWalletNotification,
  notificationIcon,
  notificationAvatarUrl,
  notificationActorName,
  notificationSubtitle,
  notificationWalletAmountTone,
  notificationWalletAmount,
  notificationWalletTitlePrefix,
  NotificationsService,
  UserNotificationView,
} from '../../../../core/notifications/notifications.service';
import { AppFeedbackService } from '../../../../core/feedback/app-feedback.service';
import { getHttpErrorMessage } from '../../../../core/http/api-response.utils';
import { AppFooterComponent } from '../../../../shared/ui/app-footer/app-footer.component';
import { AppointmentsService } from '../../../appointments/data-access/appointments.service';

type NotificationFilter = 'ALL' | 'UNREAD' | 'READ';

@Component({
  selector: 'app-notifications-page',
  standalone: true,
  imports: [CommonModule, RouterLink, LucideAngularModule, AppFooterComponent],
  templateUrl: './notifications-page.component.html',
  styleUrl: './notifications-page.component.scss',
})
export class NotificationsPageComponent implements OnInit {
  private readonly notificationsService = inject(NotificationsService);
  private readonly feedback = inject(AppFeedbackService);
  private readonly router = inject(Router);
  private readonly appointmentsService = inject(AppointmentsService);
  private readonly authSession = inject(AuthSessionService);

  private readonly realtime = inject(MessagesRealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly refresh = new Subject<void>();
  private readonly failedAvatars = signal<ReadonlySet<string>>(new Set());
  protected readonly icon = notificationIcon;
  protected readonly actorName = notificationActorName;
  protected readonly walletAmountTone = notificationWalletAmountTone;
  protected readonly walletAmount = notificationWalletAmount;
  protected readonly walletTitlePrefix = notificationWalletTitlePrefix;

  protected avatarUrl(notification: UserNotificationView): string | null {
    const avatar = notificationAvatarUrl(notification);
    return avatar && !this.failedAvatars().has(avatar) ? avatar : null;
  }

  protected hideAvatar(notification: UserNotificationView): void {
    const avatar = this.avatarUrl(notification);
    if (avatar) this.failedAvatars.update((urls) => new Set(urls).add(avatar));
  }

  protected initials(notification: UserNotificationView): string {
    return userInitials(notificationActorName(notification), 'N');
  }

  protected readonly notifications = signal<UserNotificationView[]>([]);
  protected readonly searchQuery = signal('');
  protected readonly activeFilter = signal<NotificationFilter>('ALL');
  protected readonly categoryFilter = signal('ALL');
  protected readonly isLoading = signal(false);
  protected readonly isSaving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly unreadCount = computed(
    () => this.notifications().filter((item) => !this.isRead(item)).length,
  );
  protected readonly readCount = computed(() => this.notifications().length - this.unreadCount());
  protected readonly categories = computed(() =>
    [...new Set(this.notifications().map((item) => this.typeLabel(item.type)))].sort((a, b) =>
      a.localeCompare(b, 'fr'),
    ),
  );
  protected readonly visibleNotifications = computed(() => {
    const query = this.normalizeSearch(this.searchQuery());
    return this.notifications().filter((notification) => {
      const read = this.isRead(notification);
      if (this.activeFilter() === 'UNREAD' && read) return false;
      if (this.activeFilter() === 'READ' && !read) return false;
      if (this.categoryFilter() !== 'ALL' && this.typeLabel(notification.type) !== this.categoryFilter())
        return false;
      if (!query) return true;
      return [
        this.title(notification),
        this.body(notification),
        this.actorName(notification),
        this.typeLabel(notification.type),
      ].some((value) => this.normalizeSearch(value || '').includes(query));
    });
  });

  protected setSearchFromEvent(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  protected setCategoryFromEvent(event: Event): void {
    this.categoryFilter.set((event.target as HTMLSelectElement).value);
  }

  protected clearFilters(): void {
    this.searchQuery.set('');
    this.categoryFilter.set('ALL');
    this.activeFilter.set('ALL');
  }

  private normalizeSearch(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase()
      .trim();
  }

  ngOnInit(): void {
    this.isLoading.set(true);
    this.realtime.connect();
    merge(timer(0, 15_000), this.realtime.notificationCreated$, this.refresh)
      .pipe(
        switchMap(() => this.notificationsService.list({ limit: 100 }).pipe(
          catchError((error) => {
            this.errorMessage.set(getHttpErrorMessage(error, 'Impossible de charger vos notifications.'));
            return EMPTY;
          }),
          finalize(() => this.isLoading.set(false)),
        )),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((notifications) => {
        this.errorMessage.set(null);
        this.notifications.set(notifications);
      });
  }

  protected loadNotifications(): void {
    this.errorMessage.set(null);
    this.isLoading.set(true);
    this.refresh.next();
  }

  protected markAllAsRead(): void {
    if (this.isSaving() || this.unreadCount() === 0) return;
    this.isSaving.set(true);
    this.notificationsService
      .markAllAsRead()
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: () => {
          this.notifications.update((items) =>
            items.map((item) => ({ ...item, isRead: true, estLue: true })),
          );
          this.feedback.success('Toutes vos notifications sont marquées comme lues.');
        },
        error: (error) => {
          this.feedback.error(
            getHttpErrorMessage(error, 'Impossible de marquer les notifications comme lues.'),
          );
        },
      });
  }

  protected markAsRead(notification: UserNotificationView): void {
    if (this.isRead(notification)) return;
    this.notificationsService.markAsRead(notification.id).subscribe({
      next: (updated) => {
        this.notifications.update((items) =>
          items.map((item) =>
            item.id === notification.id
              ? { ...item, ...updated,
                  data: { ...(item.data || item.donnees || {}), ...(updated.data || updated.donnees || {}) },
                  isRead: true, estLue: true }
              : item,
          ),
        );
      },
      error: (error) => {
        this.feedback.error(
          getHttpErrorMessage(error, 'Impossible de marquer cette notification comme lue.'),
        );
      },
    });
  }

  protected openNotification(notification: UserNotificationView): void {
    const target = this.resolveNotificationTarget(notification);

    if (this.isRead(notification)) {
      this.navigateToTarget(target);
      return;
    }

    this.notificationsService.markAsRead(notification.id).subscribe({
      next: (updated) => {
        this.notifications.update((items) =>
          items.map((item) =>
            item.id === notification.id
              ? { ...item, ...updated,
                  data: { ...(item.data || item.donnees || {}), ...(updated.data || updated.donnees || {}) },
                  isRead: true, estLue: true }
              : item,
          ),
        );
        this.navigateToTarget(target);
      },
      error: (error) => {
        this.feedback.error(
          getHttpErrorMessage(error, "La notification n'a pas pu être marquée comme lue."),
        );
        this.navigateToTarget(target);
      },
    });
  }

  protected title(notification: UserNotificationView): string {
    return formatNotificationTitle(notification, this.typeLabel(notification.type));
  }

  protected body(notification: UserNotificationView): string {
    return notificationSubtitle(notification);
  }

  protected date(notification: UserNotificationView): string | null {
    return notification.createdAt || notification.creeLe || null;
  }

  protected isRead(notification: UserNotificationView): boolean {
    return Boolean(notification.isRead ?? notification.estLue);
  }

  protected typeLabel(type: string): string {
    const normalized = (type || '').toLowerCase();
    if (normalized.includes('ajustement')) return 'Ajustement du prix';
    if (normalized.includes('en_route')) return 'Prestataire en route';
    if (normalized.includes('reservation')) return 'Réservation';
    if (normalized.includes('payment') || normalized.includes('paiement')) return 'Paiement';
    if (normalized.includes('message')) return 'Message';
    if (normalized.includes('kyc')) return 'Validation du profil';
    if (normalized.includes('litige')) return 'Litige';
    if (normalized.includes('ordonnance')) return 'Ordonnance';
    if (normalized.includes('appel')) return 'Appel';
    if (normalized.includes('annonce')) return 'Information Jokko';
    return 'Notification';
  }

  private resolveNotificationTarget(notification: UserNotificationView): {
    commands: unknown[];
    queryParams?: Record<string, string>;
    reservationId?: string;
  } {
    const metadata = notification.data || notification.donnees || {};
    if (isWalletNotification(notification)) {
      const walletSpace = this.authSession.currentUser()?.role === 'MEDECIN'
        ? '/medecine/espace'
        : '/prestataire/espace';
      return { commands: [walletSpace], queryParams: { section: 'wallet' } };
    }
    const explicitRoute = this.readMetadataString(metadata, 'route');
    if (explicitRoute?.startsWith('/')) {
      return { commands: [explicitRoute] };
    }

    const conversationId = this.readMetadataString(metadata, 'conversationId');
    if (conversationId) {
      return { commands: ['/messages'], queryParams: { conversationId } };
    }

    const reservationId = this.readMetadataString(metadata, 'reservationId');
    const disputeId = this.readMetadataString(metadata, 'disputeId');
    if (disputeId) {
      return this.authSession.currentUser()?.role === 'ADMIN'
        ? { commands: ['/admin'], queryParams: { section: 'disputes', disputeId } }
        : { commands: ['/litiges'], ...(reservationId ? { queryParams: { reservationId } } : {}) };
    }

    if (reservationId) {
      return { commands: ['/appointments', reservationId], reservationId };
    }

    const materialOrderId = this.readMetadataString(metadata, 'materialOrderId');
    if (materialOrderId) {
      return { commands: ['/material-orders', materialOrderId] };
    }

    const pharmacyOrderId = this.readMetadataString(metadata, 'pharmacyOrderId');
    if (pharmacyOrderId) {
      return { commands: ['/pharmacy-orders', pharmacyOrderId] };
    }

    const paymentId = this.readMetadataString(metadata, 'paymentId');
    if (paymentId) {
      return { commands: ['/settings'], queryParams: { section: 'account', paymentId } };
    }

    const negotiationId = this.readMetadataString(metadata, 'negotiationId');
    const professionalId = this.readMetadataString(metadata, 'professionalId');
    if (negotiationId && professionalId) {
      const role = this.authSession.currentUser()?.role;
      return {
        commands: ['/services', professionalId, 'proposition'],
        queryParams: {
          negotiationId,
          ...(role === 'PRESTATAIRE' || role === 'MEDECIN' ? { mode: 'prestataire' } : {}),
        },
      };
    }
    if (negotiationId) {
      return { commands: ['/appointments'], queryParams: { negotiationId } };
    }

    const type = (notification.type || '').toLowerCase();
    if (type.includes('message')) return { commands: ['/messages'] };
    if (type.includes('payment') || type.includes('paiement'))
      return { commands: ['/settings'], queryParams: { section: 'account' } };
    if (type.includes('kyc') || type.includes('profil')) return { commands: ['/settings'] };

    if (professionalId) {
      return { commands: ['/services', professionalId] };
    }
    return { commands: ['/notifications'] };
  }

  private navigateToTarget(target: {
    commands: unknown[];
    queryParams?: Record<string, string>;
    reservationId?: string;
  }): void {
    if (target.reservationId) {
      this.navigateToReservationTarget(target.reservationId);
      return;
    }

    this.router.navigate(target.commands, { queryParams: target.queryParams });
  }

  private navigateToReservationTarget(reservationId: string): void {
    const user = this.authSession.currentUser();
    const requests =
      user?.role === 'MEDECIN' || user?.role === 'PRESTATAIRE'
        ? [
            this.appointmentsService.listMyAppointments('CLIENT'),
            this.appointmentsService.listMyAppointments('PRESTATAIRE'),
          ]
        : [this.appointmentsService.listMyAppointments('CLIENT')];

    forkJoin(requests).subscribe({
      next: (groups) => {
        const exists = groups.flat().some((appointment) => appointment.id === reservationId);
        if (exists) {
          this.router.navigate(['/appointments', reservationId]);
          return;
        }

        this.feedback.info(
          "Cette réservation n'est plus disponible ou n'est pas accessible avec ce compte.",
        );
        this.router.navigate(['/appointments']);
      },
      error: () => {
        this.feedback.info('Impossible de vérifier cette réservation pour le moment.');
        this.router.navigate(['/appointments']);
      },
    });
  }

  private readMetadataString(metadata: Record<string, unknown>, key: string): string | null {
    const value = metadata[key];
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }
}
