import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-pagination',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './app-pagination.component.html',
  styleUrl: './app-pagination.component.scss',
})
export class AppPaginationComponent {
  @Input() page = 1;
  @Input() pageSize = 20;
  @Input() totalItems = 0;
  @Input() disabled = false;
  @Input() label = 'résultats';
  @Output() pageChange = new EventEmitter<number>();

  protected get totalPages(): number {
    return Math.max(1, Math.ceil(this.totalItems / Math.max(1, this.pageSize)));
  }

  protected get firstItem(): number {
    return this.totalItems === 0 ? 0 : (this.page - 1) * this.pageSize + 1;
  }

  protected get lastItem(): number {
    return Math.min(this.page * this.pageSize, this.totalItems);
  }

  protected goTo(page: number): void {
    if (this.disabled || page < 1 || page > this.totalPages || page === this.page) return;
    this.pageChange.emit(page);
  }
}
