import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostBinding, Input, Output } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

export type AppointmentTrackingStep = {
  label: string;
  description?: string;
  icon: string;
  state: 'done' | 'active' | 'pending';
};

const APPOINTMENT_JOURNEY_LABELS = [
  'Prix et détails',
  'Paiement',
  'Confirmé',
  'Suivi du rendez-vous',
] as const;

const MEDICINE_APPOINTMENT_JOURNEY_LABELS = [
  'Informations patient',
  'Paiement',
  'Confirmé',
  'Suivi du rendez-vous',
] as const;

function journeySteps(
  labels: readonly string[],
  currentStep: 1 | 2 | 3 | 4,
): AppointmentTrackingStep[] {
  return labels.map((label, index) => ({
    label,
    icon: 'circle',
    state: index + 1 < currentStep ? 'done' : index + 1 === currentStep ? 'active' : 'pending',
  }));
}

export function appointmentJourneySteps(
  currentStep: 1 | 2 | 3 | 4,
  followUpLabel?: string,
): AppointmentTrackingStep[] {
  const labels = followUpLabel
    ? [...APPOINTMENT_JOURNEY_LABELS.slice(0, 3), followUpLabel]
    : APPOINTMENT_JOURNEY_LABELS;
  return journeySteps(labels, currentStep);
}

export function medicineAppointmentJourneySteps(
  currentStep: 1 | 2 | 3 | 4,
): AppointmentTrackingStep[] {
  return journeySteps(MEDICINE_APPOINTMENT_JOURNEY_LABELS, currentStep);
}

export function appointmentJourneyProgress(currentStep: 1 | 2 | 3 | 4): number {
  return ((currentStep - 1) / (APPOINTMENT_JOURNEY_LABELS.length - 1)) * 82;
}

@Component({
  selector: 'app-appointment-tracking-stepper',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  templateUrl: './appointment-tracking-stepper.component.html',
  styleUrl: './appointment-tracking-stepper.component.scss',
})
export class AppointmentTrackingStepperComponent {
  @Input({ required: true }) steps: AppointmentTrackingStep[] = [];
  @Input() progress = 0;
  @Input() ariaLabel = 'Suivi de la réservation';
  @Input() providerMode = false;
  @Input() pharmacyMode = false;
  @Input() showBack = true;
  @Input() backOnly = false;
  @Input() embedded = false;
  @Input() hideLastStepContent = false;
  @Input() clickableStepIndexes: number[] = [];

  @Output() back = new EventEmitter<void>();
  @Output() stepSelected = new EventEmitter<number>();

  @HostBinding('class.appointment-tracking-stepper-host--embedded')
  protected get embeddedHost(): boolean {
    return this.embedded;
  }

  protected selectStep(index: number): void {
    if (this.clickableStepIndexes.includes(index)) {
      this.stepSelected.emit(index);
    }
  }
}
