import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { finalize } from 'rxjs';
import {
  MaterialOrdersService,
  MaterialOrderView,
} from '../../../data-access/material-orders.service';
import { MaterialOrdersRealtimeService } from '../../../data-access/material-orders-realtime.service';

@Component({
  selector: 'app-material-orders-inbox-page',
  standalone: true,
  imports: [CommonModule, RouterLink, LucideAngularModule],
  templateUrl: './material-orders-inbox-page.component.html',
  styleUrl: './material-orders-inbox-page.component.scss',
})
export class MaterialOrdersInboxPageComponent implements OnInit {
  private readonly ordersService = inject(MaterialOrdersService);
  private readonly realtime = inject(MaterialOrdersRealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly orders = signal<MaterialOrderView[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly searchQuery = signal('');
  protected readonly statusFilter = signal('ALL');
  protected readonly activeFilter = signal<'ALL' | 'TO_REVIEW' | 'IN_PROGRESS' | 'DELIVERED'>('ALL');
  protected readonly statusOptions = [
    { value: 'EN_ATTENTE_QUINCAILLERIE', label: 'Vérification en attente' },
    { value: 'EN_ATTENTE_PAIEMENT', label: 'Tout le matériel est disponible' },
    { value: 'PARTIELLEMENT_DISPONIBLE', label: 'Matériel partiellement disponible' },
    { value: 'INDISPONIBLE', label: 'Matériel indisponible' },
    { value: 'PAYEE_QUINCAILLERIE', label: 'Commande payée' },
    { value: 'EN_ATTENTE_TRANSPORTEUR', label: 'Recherche d’un livreur' },
    { value: 'TRANSPORTEUR_ASSIGNE', label: 'Livreur assigné' },
    { value: 'EN_LIVRAISON', label: 'En livraison' },
    { value: 'LIVREE', label: 'Matériel livré' },
    { value: 'ANNULEE', label: 'Commande annulée' },
  ];
  private requestInFlight = false;
  protected readonly pendingCount = computed(
    () => this.orders().filter((order) => order.status === 'EN_ATTENTE_QUINCAILLERIE').length,
  );
  protected readonly deliveredCount = computed(
    () => this.orders().filter((order) => order.status === 'LIVREE').length,
  );
  protected readonly inProgressCount = computed(
    () => this.orders().filter((order) => this.isInProgress(order.status)).length,
  );
  protected readonly visibleOrders = computed(() => {
    const query = this.normalizeSearch(this.searchQuery());
    return this.orders().filter((order) => {
      if (this.statusFilter() !== 'ALL' && order.status !== this.statusFilter()) return false;
      if (this.activeFilter() === 'TO_REVIEW' && order.status !== 'EN_ATTENTE_QUINCAILLERIE')
        return false;
      if (this.activeFilter() === 'IN_PROGRESS' && !this.isInProgress(order.status)) return false;
      if (this.activeFilter() === 'DELIVERED' && order.status !== 'LIVREE') return false;
      if (!query) return true;
      const searchable = [
        order.client.nom,
        order.client.adresse ?? '',
        order.id,
        order.reservation?.service.nom ?? '',
        order.reservation?.provider.name ?? '',
        order.deliveryAddress ?? '',
        this.statusLabel(order.status),
        ...order.items.map((item) => item.name),
      ];
      return searchable.some((value) => this.normalizeSearch(value).includes(query));
    });
  });

  ngOnInit(): void {
    this.realtime.connect();
    this.realtime.orderChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load(false));
    this.load(true);
  }

  protected load(showLoader = true): void {
    if (this.requestInFlight) return;
    this.requestInFlight = true;
    if (showLoader) {
      this.loading.set(true);
      this.error.set(null);
    }
    this.ordersService
      .list()
      .pipe(
        finalize(() => {
          this.requestInFlight = false;
          if (showLoader) this.loading.set(false);
        }),
      )
      .subscribe({
        next: (orders) => {
          this.orders.set(orders);
          this.error.set(null);
        },
        error: () => {
          if (showLoader) this.error.set('Impossible de charger les demandes de matériel.');
        },
      });
  }

  protected clearFilters(): void {
    this.searchQuery.set('');
    this.statusFilter.set('ALL');
    this.activeFilter.set('ALL');
  }

  protected statusTone(status: string): 'pending' | 'success' | 'warning' | 'danger' | 'neutral' {
    if (status === 'EN_ATTENTE_QUINCAILLERIE') return 'pending';
    if (['EN_ATTENTE_PAIEMENT', 'PAYEE_QUINCAILLERIE', 'LIVREE'].includes(status)) return 'success';
    if (['PARTIELLEMENT_DISPONIBLE', 'EN_ATTENTE_TRANSPORTEUR'].includes(status)) return 'warning';
    if (status === 'INDISPONIBLE' || status === 'ANNULEE') return 'danger';
    return 'neutral';
  }

  protected itemPreview(order: MaterialOrderView): string[] {
    return order.items.slice(0, 3).map((item) => `${item.name} × ${item.quantity}`);
  }

  protected orderReference(order: MaterialOrderView): string {
    return order.id.slice(-8).toUpperCase();
  }

  private isInProgress(status: string): boolean {
    return !['EN_ATTENTE_QUINCAILLERIE', 'LIVREE', 'ANNULEE'].includes(status);
  }

  protected setSearchFromEvent(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  protected setStatusFilterFromEvent(event: Event): void {
    this.statusFilter.set((event.target as HTMLSelectElement).value);
  }

  private normalizeSearch(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase()
      .trim();
  }

  protected statusLabel(status: string): string {
    const labels: Record<string, string> = {
      EN_ATTENTE_QUINCAILLERIE: 'Vérification en attente',
      EN_ATTENTE_PAIEMENT: 'Tout le matériel est disponible',
      PARTIELLEMENT_DISPONIBLE: 'Matériel partiellement disponible',
      INDISPONIBLE: 'Matériel indisponible',
      PAYEE_QUINCAILLERIE: 'Commande payée',
      EN_ATTENTE_TRANSPORTEUR: 'Recherche d’un livreur',
      TRANSPORTEUR_ASSIGNE: 'Livreur assigné',
      EN_LIVRAISON: 'En livraison',
      LIVREE: 'Matériel livré',
      ANNULEE: 'Commande annulée',
    };
    return labels[status] ?? status;
  }
}
