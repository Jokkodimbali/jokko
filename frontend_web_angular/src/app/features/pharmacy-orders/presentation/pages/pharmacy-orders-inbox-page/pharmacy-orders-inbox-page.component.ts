import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { asapScheduler, finalize, interval, observeOn } from 'rxjs';
import { AuthSessionService } from '../../../../../core/auth/auth-session.service';
import { getHttpErrorMessage } from '../../../../../core/http/api-response.utils';
import { MessagesRealtimeService } from '../../../../messages/data-access/messages-realtime.service';
import {
  PharmacyOrderView,
  PharmacyOrdersService,
} from '../../../data-access/pharmacy-orders.service';
import { pharmacyOrderStatusLabel } from '../../../../../shared/utils/order-status-labels';
import { AppPaginationComponent } from '../../../../../shared/ui/app-pagination/app-pagination.component';

@Component({
  selector: 'app-pharmacy-orders-inbox-page',
  standalone: true,
  imports: [CommonModule, RouterLink, LucideAngularModule, AppPaginationComponent],
  templateUrl: './pharmacy-orders-inbox-page.component.html',
  styleUrl: './pharmacy-orders-inbox-page.component.scss',
})
export class PharmacyOrdersInboxPageComponent implements OnInit {
  private readonly ordersService = inject(PharmacyOrdersService);
  private readonly authSession = inject(AuthSessionService);
  private readonly messagesRealtime = inject(MessagesRealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  private refreshInFlight = false;

  protected readonly orders = signal<PharmacyOrderView[]>([]);
  protected readonly loading = signal(true);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly activeFilter = signal<'pending' | 'processed'>('pending');
  protected readonly searchQuery = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = 20;
  protected readonly pharmacyOrders = computed(() => {
    const userId = this.authSession.currentUser()?.id;
    return this.orders().filter((order) => order.pharmacy.userId === userId);
  });
  protected readonly pendingCount = computed(
    () => this.pharmacyOrders().filter((order) => order.status === 'EN_ATTENTE_PHARMACIE').length,
  );
  protected readonly processedCount = computed(
    () => this.pharmacyOrders().filter((order) => order.status !== 'EN_ATTENTE_PHARMACIE').length,
  );
  protected readonly visibleOrders = computed(() => {
    const query = this.normalizeSearch(this.searchQuery());
    return this.pharmacyOrders().filter((order) => {
      const matchesFilter =
        this.activeFilter() === 'pending'
          ? order.status === 'EN_ATTENTE_PHARMACIE'
          : order.status !== 'EN_ATTENTE_PHARMACIE';
      if (!matchesFilter) return false;
      if (!query) return true;
      const searchable = [
        order.client.nom,
        order.id,
        order.medicalReservation.prescriber.name,
        this.statusLabel(order.status),
        ...this.medicines(order),
        ...order.medicineItems.map((item) => item.name),
      ];
      return searchable.some((value) => this.normalizeSearch(value).includes(query));
    });
  });
  protected readonly paginatedOrders = computed(() => {
    const start = (this.page() - 1) * this.pageSize;
    return this.visibleOrders().slice(start, start + this.pageSize);
  });

  protected setSearchFromEvent(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
    this.page.set(1);
  }

  protected setActiveFilter(filter: 'pending' | 'processed'): void {
    this.activeFilter.set(filter);
    this.page.set(1);
  }

  protected changePage(page: number): void {
    this.page.set(page);
  }

  private normalizeSearch(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase()
      .trim();
  }

  ngOnInit(): void {
    this.load();
    this.messagesRealtime.connect();
    this.messagesRealtime.notificationCreated$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((notification) => {
        const metadata = notification.data || notification.donnees || {};
        if (typeof metadata['pharmacyOrderId'] === 'string') this.load(true);
      });
    interval(15_000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load(true));
  }

  protected load(silent = false): void {
    if (this.refreshInFlight) return;
    this.refreshInFlight = true;
    if (!silent) {
      this.loading.set(true);
      this.errorMessage.set(null);
    }
    this.ordersService
      .list()
      .pipe(
        observeOn(asapScheduler),
        finalize(() => {
          this.refreshInFlight = false;
          if (!silent) this.loading.set(false);
        }),
      )
      .subscribe({
        next: (orders) => {
          this.orders.set(orders);
          this.errorMessage.set(null);
        },
        error: (error) => {
          if (!silent) {
            this.errorMessage.set(
              getHttpErrorMessage(error, 'Impossible de charger les ordonnances reçues.'),
            );
          }
        },
      });
  }

  protected medicines(order: PharmacyOrderView): string[] {
    return [
      ...order.medicalReservation.prescription.acts,
      ...order.medicalReservation.prescription.vaccines,
      ...order.medicalReservation.prescription.treatments,
    ].filter(Boolean);
  }

  protected statusLabel(status: string): string {
    return pharmacyOrderStatusLabel(status);
  }

  protected statusTone(status: string): 'pending' | 'success' | 'warning' | 'danger' | 'neutral' {
    if (status === 'EN_ATTENTE_PHARMACIE') return 'pending';
    if (status === 'EN_ATTENTE_PAIEMENT') return 'success';
    if (status === 'PARTIELLEMENT_DISPONIBLE') return 'warning';
    if (status === 'INDISPONIBLE') return 'danger';
    if (status === 'PAYEE_PHARMACIE' || status === 'LIVREE') return 'success';
    return 'neutral';
  }
}
