import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-account-shell',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './account-shell.component.html',
  styleUrl: './account-shell.component.scss',
})
export class AccountShellComponent {
  @Input({ required: true }) title = '';
  @Input() subtitle = '';
  @Input() showHeader = true;
  @Input() contentWide = false;
}
