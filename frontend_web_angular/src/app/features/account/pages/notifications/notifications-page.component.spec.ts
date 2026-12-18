import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationsPageComponent } from './notifications-page.component';
import {
  NotificationsService,
  UserNotificationPage,
  UserNotificationView,
} from '../../../../core/notifications/notifications.service';
import { AuthSessionService } from '../../../../core/auth/auth-session.service';
import { AppFeedbackService } from '../../../../core/feedback/app-feedback.service';
import { AppointmentsService } from '../../../appointments/data-access/appointments.service';
import { MessagesRealtimeService } from '../../../messages/data-access/messages-realtime.service';

describe('notification page live updates', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it.each([
    [
      'CLIENT',
      'reservation-1',
      { commands: ['/litiges'], queryParams: { reservationId: 'reservation-1' } },
    ],
    ['PRESTATAIRE', undefined, { commands: ['/litiges'] }],
    [
      'ADMIN',
      'reservation-1',
      { commands: ['/admin'], queryParams: { section: 'disputes', disputeId: 'dispute-1' } },
    ],
  ])(
    'routes dispute notifications for %s without treating a dispute ID as a reservation ID',
    (role, reservationId, expected) => {
      TestBed.configureTestingModule({
        providers: [
          { provide: NotificationsService, useValue: {} },
          { provide: MessagesRealtimeService, useValue: {} },
          { provide: AuthSessionService, useValue: { currentUser: () => ({ role }) } },
          { provide: AppFeedbackService, useValue: {} },
          { provide: AppointmentsService, useValue: {} },
          { provide: Router, useValue: {} },
        ],
      });
      const component = TestBed.runInInjectionContext(() => new NotificationsPageComponent());
      const resolver = component as unknown as {
        resolveNotificationTarget(notification: UserNotificationView): unknown;
      };
      expect(
        resolver.resolveNotificationTarget({
          id: 'notification-1',
          type: 'LITIGE_OUVERT',
          data: { disputeId: 'dispute-1', ...(reservationId ? { reservationId } : {}) },
        }),
      ).toEqual(expected);
    },
  );

  it.each([
    ['PRESTATAIRE', '/prestataire/espace'],
    ['MEDECIN', '/medecine/espace'],
  ])('routes a wallet credit for %s to the wallet section', (role, walletSpace) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: NotificationsService, useValue: {} },
        { provide: MessagesRealtimeService, useValue: {} },
        { provide: AuthSessionService, useValue: { currentUser: () => ({ role }) } },
        { provide: AppFeedbackService, useValue: {} },
        { provide: AppointmentsService, useValue: {} },
        { provide: Router, useValue: {} },
      ],
    });
    const component = TestBed.runInInjectionContext(() => new NotificationsPageComponent());
    const resolver = component as unknown as {
      resolveNotificationTarget(notification: UserNotificationView): unknown;
    };

    expect(
      resolver.resolveNotificationTarget({
        id: 'wallet-credit',
        type: 'PAIEMENT_LIBERE',
        data: {
          walletCredit: true,
          reservationId: 'reservation-1',
          paymentId: 'payment-1',
        },
      }),
    ).toEqual({ commands: [walletSpace], queryParams: { section: 'wallet' } });
  });

  it('cancels stale requests, refreshes on socket events and cleans up on destruction', () => {
    vi.useFakeTimers();
    const events = new Subject<UserNotificationView>();
    const responses: Subject<UserNotificationPage>[] = [];
    const listPage = vi.fn(() => {
      const response = new Subject<UserNotificationPage>();
      responses.push(response);
      return response;
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: NotificationsService, useValue: { listPage } },
        {
          provide: MessagesRealtimeService,
          useValue: { connect: vi.fn(), notificationCreated$: events },
        },
        { provide: AuthSessionService, useValue: {} },
        { provide: AppFeedbackService, useValue: {} },
        { provide: AppointmentsService, useValue: {} },
        { provide: Router, useValue: {} },
      ],
    });
    const component = TestBed.runInInjectionContext(() => new NotificationsPageComponent());
    const view = component as unknown as { notifications: () => UserNotificationView[] };
    component.ngOnInit();
    vi.advanceTimersByTime(0);
    const latest = { id: 'latest', type: 'APPEL_MANQUE' };
    events.next(latest);
    const page = (items: UserNotificationView[]): UserNotificationPage => ({
      items,
      pagination: {
        total: items.length,
        page: 1,
        limit: 20,
        totalPages: 1,
        hasNext: false,
        hasPrevious: false,
      },
      allCount: items.length,
      unreadCount: items.length,
    });
    responses[1].next(page([latest]));
    responses[0].next(page([{ id: 'stale', type: 'NOUVEAU_MESSAGE' }]));
    expect(view.notifications()).toEqual([latest]);
    vi.advanceTimersByTime(15_000);
    expect(listPage).toHaveBeenCalledTimes(3);
    TestBed.resetTestingModule();
    events.next(latest);
    vi.advanceTimersByTime(15_000);
    expect(listPage).toHaveBeenCalledTimes(3);
  });
});
