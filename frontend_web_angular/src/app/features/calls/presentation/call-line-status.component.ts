import { Component, inject } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { CallFacade } from '../application/call-facade.service';

/** State of the line, said the same way in the call window and in a teleconsultation. */
@Component({
  selector: 'app-call-line-status',
  imports: [LucideAngularModule],
  template: `
    @if (calls.lineStatus(); as status) {
      <p role="status" [class.is-weak]="!status.lost">
        @if (status.lost) {
          <i aria-hidden="true"></i>
        } @else {
          <lucide-icon [name]="status.icon ?? 'wifi-off'" size="16" />
        }
        <span>{{ status.text }}</span>
      </p>
    }
    @if (calls.audioPlaybackBlocked()) {
      <button type="button" (click)="calls.enableRemoteAudio()">Activer le son</button>
    }
  `,
  styleUrl: './call-line-status.component.scss',
})
export class CallLineStatusComponent {
  protected readonly calls = inject(CallFacade);
}
