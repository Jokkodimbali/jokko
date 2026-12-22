import { kycStatusLabel } from '../../../../../shared/utils/jokko-status-labels';
import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output, computed, signal } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { userInitials } from '../../../../../shared/utils/user-initials';
import { privateAssetUrl } from '../../../../../shared/utils/private-asset-url';
import { AppPaginationComponent } from '../../../../../shared/ui/app-pagination/app-pagination.component';
import { AdminMedicalValidation, AdminOffsetPagination } from '../../../data-access/admin.models';

@Component({
  selector: 'app-admin-medical-credentials-panel',
  standalone: true,
  imports: [CommonModule, LucideAngularModule, AppPaginationComponent],
  templateUrl: './admin-medical-credentials-panel.component.html',
  styleUrl: './admin-medical-credentials-panel.component.scss',
})
export class AdminMedicalCredentialsPanelComponent implements OnChanges {
  protected readonly kycStatusLabel = kycStatusLabel;
  protected readonly privateAssetUrl = privateAssetUrl;
  @Input({ required: true }) profiles: AdminMedicalValidation[] = [];
  @Input() pagination: AdminOffsetPagination | null = null;
  @Input() actionId: string | null = null;
  @Output() certify = new EventEmitter<string>();
  @Output() reject = new EventEmitter<{ profileId: string; reason: string }>();
  @Output() pageChange = new EventEmitter<number>();

  protected readonly selectedId = signal<string | null>(null);
  protected readonly selectedProfile = computed(
    () =>
      this.profiles.find((profile) => profile.id === this.selectedId()) ?? this.profiles[0] ?? null,
  );

  ngOnChanges(): void {
    if (!this.profiles.some((profile) => profile.id === this.selectedId())) {
      this.selectedId.set(this.profiles[0]?.id ?? null);
    }
  }

  protected select(profileId: string): void {
    this.selectedId.set(profileId);
  }

  protected certifySelected(): void {
    const profile = this.selectedProfile();
    if (!profile) return;
    this.certify.emit(profile.id);
  }

  protected rejectSelected(): void {
    const profile = this.selectedProfile();
    if (!profile) return;
    const reason = window.prompt('Motif de suspension du dossier médecin (10 caractères minimum)');
    if (!reason?.trim()) return;
    this.reject.emit({ profileId: profile.id, reason: reason.trim() });
  }

  protected changePage(page: number): void {
    this.pageChange.emit(page);
  }

  protected initials(profile: AdminMedicalValidation): string {
    return userInitials(profile.name);
  }

  protected formatDate(value: string | Date): string {
    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(value));
  }
}
