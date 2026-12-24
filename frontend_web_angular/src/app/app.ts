import { TabSessionStorageService } from './core/storage/tab-session-storage.service';
import { DeliveryOfferCardComponent } from './features/delivery-offers/delivery-offer-card.component';
import { CommonModule } from '@angular/common';
import { Component, HostListener, computed, effect, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { LucideAngularModule } from 'lucide-angular';
import { catchError, filter, map, of, startWith } from 'rxjs';
import { AppFeedbackService } from './core/feedback/app-feedback.service';
import { InlineFormValidationService } from './core/forms/inline-form-validation.service';
import { SessionPresenceService } from './core/presence/session-presence.service';
import { CallOverlayComponent } from './features/calls/presentation/call-overlay.component';
import { AppNavbarComponent } from './shared/ui/app-navbar/app-navbar.component';
import { AppFooterComponent } from './shared/ui/app-footer/app-footer.component';
import { AppNavbarPresentationService } from './shared/ui/app-navbar/app-navbar-presentation.service';
import { AuthSessionService } from './core/auth/auth-session.service';
import { MessagesRealtimeService } from './features/messages/data-access/messages-realtime.service';
import { MessagesService } from './features/messages/data-access/messages.service';
import { getHttpErrorMessage } from './core/http/api-response.utils';
import { AuthService } from './features/auth/data-access/auth.service';
import { clearHttpResponseCache } from './core/http/http-cache.interceptor';
import { CatalogRealtimeService } from './features/services/data-access/catalog-realtime.service';
import { AppActiveLocationService } from './core/location/app-active-location.service';

@Component({
  selector: 'app-root',
  imports: [
    CommonModule,
    RouterOutlet,
    LucideAngularModule,
    CallOverlayComponent,
    DeliveryOfferCardComponent,
    AppNavbarComponent,
    AppFooterComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  private readonly feedback = inject(AppFeedbackService);
  private readonly inlineFormValidation = inject(InlineFormValidationService);
  private readonly sessionPresence = inject(SessionPresenceService);
  private readonly authSession = inject(AuthSessionService);
  private readonly authService = inject(AuthService);
  private readonly messagesRealtime = inject(MessagesRealtimeService);
  private readonly messagesService = inject(MessagesService);
  private readonly router = inject(Router);
  private readonly catalogRealtime = inject(CatalogRealtimeService);
  private readonly activeLocation = inject(AppActiveLocationService);
  private readonly tabStorage = inject(TabSessionStorageService);
  // When the position is refused or unavailable, say it once per tab in a short toast
  // that hides itself, instead of a card covering the page.
  private readonly locationToast = effect(() => {
    const status = this.activeLocation.status();
    if (status === 'available' || status === 'requesting') return;
    const role = this.authSession.currentUser()?.role ?? '';
    if (role === 'ADMIN' || this.tabStorage.get('locationNoticeShown') === '1') return;
    this.tabStorage.set('locationNoticeShown', '1');
    const messages: Record<string, string> = {
      PRESTATAIRE: 'Position non partagée : activez-la pour recevoir les appels d’offres proches.',
      MEDECIN: 'Position non partagée : activez-la pour être visible des patients proches.',
    };
    this.feedback.info(
      messages[role] ??
        'Position non partagée : vous pouvez saisir votre quartier pour trouver les services proches.',
    );
  });
  protected readonly navbarPresentation = inject(AppNavbarPresentationService);
  protected readonly isOpeningSupport = signal(false);
  protected readonly showSupportButton = computed(() => {
    const role = this.authSession.currentUser()?.role;
    const path = this.normalizedPath(this.currentUrl());
    // It would cover the buttons of a booking or of a trip in progress.
    const isBookingFlow =
      /^\/(appointments\/[^/]+|services\/[^/]+\/proposition|medecine\/reservations\/|medecine\/[^/]+\/rendez-vous)/.test(
        path,
      );
    return (
      path !== '/messages' &&
      !isBookingFlow &&
      (role === 'CLIENT' || role === 'PRESTATAIRE' || role === 'MEDECIN')
    );
  });

  // On phones the bubble covers the row actions of these pages: the menu holds it instead.
  protected readonly supportIsInMenu = computed(() =>
    /^\/(medecine\/espace|prestataire\/espace|settings)/.test(
      this.normalizedPath(this.currentUrl()),
    ),
  );

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  protected readonly feedbackMessage = this.feedback.message;
  protected readonly showNavbar = computed(() => this.isNavbarRoute(this.currentUrl()));
  // A chat fills the screen: a footer under it would only move the message field.
  protected readonly showFooter = computed(
    () => this.showNavbar() && this.normalizedPath(this.currentUrl()) !== '/messages',
  );
  protected readonly navbarMobileLocationStatic = computed(
    () => this.normalizedPath(this.currentUrl()) === '/services',
  );
  protected readonly navbarMobilePageTitle = computed(() => {
    const path = this.normalizedPath(this.currentUrl());
    if (path === '/appointments') return 'Rendez-vous et négociations';
    if (path === '/messages') return 'Messages';
    if (path.startsWith('/appels-offres')) return 'Appels d’offres';
    if (path === '/medecine/espace/rdv-patients') return 'Gestion des patients';
    if (path.startsWith('/prestataire/espace')) return 'Espace prestataire';
    if (path.startsWith('/medecine/espace')) return 'Espace médecin';
    if (this.authSession.currentUser()?.role === 'PRESTATAIRE') {
      if (path.startsWith('/pharmacy-orders')) return 'Ordonnances';
      if (path.startsWith('/material-orders')) return 'Matériel';
    }
    return '';
  });
  protected readonly navbarMobilePageSubtitle = computed(() => {
    const path = this.normalizedPath(this.currentUrl());
    if (path === '/appointments') return 'Suivez vos rendez-vous et vos négociations';
    if (path === '/messages') return 'Échangez avec vos contacts';
    return '';
  });

  constructor() {
    this.activeLocation.start();
    this.inlineFormValidation.install();
    this.catalogRealtime.watchCategoryRules().subscribe(() => {
      clearHttpResponseCache();
      if (!this.authSession.getAccessToken()) return;

      this.authService
        .myUserProfile()
        .pipe(catchError(() => of(null)))
        .subscribe((profile) => {
          if (profile) this.authSession.saveUserProfile(profile);
        });
    });
    effect(() => {
      this.authSession.authVersion();
      if (this.authSession.getAccessToken()) {
        this.messagesRealtime.connect();
      } else {
        this.messagesRealtime.disconnect();
      }
    });
  }

  /** Signed out in another tab: this one has no session left either. */
  @HostListener('window:storage')
  protected followSignOut(): void {
    if (!this.authSession.currentUser() || this.authSession.getAccessToken()) return;
    this.authSession.clear();
    void this.router.navigate(['/auth/login']);
  }

  private isNavbarRoute(url: string): boolean {
    const path = this.normalizedPath(url);
    if (
      path === '/services' ||
      path === '/appels-offres' ||
      path.startsWith('/appels-offres/') ||
      path === '/favorites' ||
      path === '/notifications' ||
      path === '/appointments' ||
      path === '/messages' ||
      path === '/contact' ||
      path === '/a-propos'
    ) {
      return true;
    }

    const role = this.authSession.currentUser()?.role;
    if (role === 'PRESTATAIRE' || role === 'MEDECIN') {
      if (
        path === '/prestataire/espace' ||
        path === '/medecine/espace' ||
        path === '/medecine/espace/rdv-patients'
      )
        return true;
      if (
        role === 'PRESTATAIRE' &&
        (path === '/pharmacy-orders' ||
          path === '/material-orders' ||
          /^\/(pharmacy-orders|material-orders)\/(?!select$)[^/]+$/.test(path))
      )
        return true;
    }

    if (/^\/services\/[^/]+$/.test(path)) return true;
    return /^\/medecine\/(?!espace$|reservations\/)[^/]+$/.test(path);
  }

  private normalizedPath(url: string): string {
    return (url.split(/[?#]/, 1)[0] || '/').replace(/\/$/, '') || '/';
  }

  protected openSupportConversation(): void {
    if (this.isOpeningSupport()) return;
    this.isOpeningSupport.set(true);
    this.messagesService.createConversation({ support: true }).subscribe({
      next: (conversation) => {
        this.isOpeningSupport.set(false);
        void this.router.navigate(['/messages'], {
          queryParams: { conversationId: conversation.id },
        });
      },
      error: (error) => {
        this.isOpeningSupport.set(false);
        this.feedback.error(
          getHttpErrorMessage(error, 'Impossible d’ouvrir la discussion avec le service client.'),
        );
      },
    });
  }
}
