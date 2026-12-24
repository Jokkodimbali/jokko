import { AppointmentTravelMode } from '../../../appointments/domain/appointments.models';
import { BaseServiceTrackingScenario } from './base-service-tracking-scenario';
import { TrackingScenarioViewContext } from './tracking-scenario.types';

export class DoctorToClientTrackingScenario extends BaseServiceTrackingScenario {
  readonly id = 'doctor-to-client' as const;
  readonly travelMode: AppointmentTravelMode = 'PRESTATAIRE_SE_DEPLACE';
  readonly routeActor = 'provider' as const;

  protected workStepLabel(): string {
    return 'Consultation';
  }

  protected workStepDescription(): string {
    return 'Soins en cours';
  }

  protected workStepIcon(): string {
    return 'stethoscope';
  }

  protected workInProgressTitle(): string {
    return 'Consultation en cours';
  }

  protected idleClientTitle(): string {
    return 'Consultation confirmée';
  }

  protected idleClientDescription(): string {
    return "Votre médecin se prépare. L'heure de rendez-vous a été bloquée dans son agenda.";
  }

  protected completedClientDescription(): string {
    return "La consultation s'est déroulée avec succès.";
  }

  protected providerNameLabel(_context: TrackingScenarioViewContext): string {
    return 'Le médecin';
  }

  protected override workingClientDescription(_context: TrackingScenarioViewContext): string {
    return 'La consultation est en cours.';
  }

  protected override arrivedClientDescription(_context: TrackingScenarioViewContext): string {
    return 'Le médecin est sur place. La consultation peut commencer.';
  }

  override providerIdleEyebrow(): string {
    return 'Le patient vous attend à';
  }
}
