import { AppointmentTravelMode } from '../../../appointments/domain/appointments.models';
import { BaseServiceTrackingScenario } from './base-service-tracking-scenario';
import { TrackingScenarioViewContext } from './tracking-scenario.types';

export class ClientToDoctorTrackingScenario extends BaseServiceTrackingScenario {
  readonly id = 'client-to-doctor' as const;
  readonly travelMode: AppointmentTravelMode = 'CLIENT_SE_DEPLACE';
  readonly routeActor = 'client' as const;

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
    return 'Partager votre position';
  }

  protected idleClientDescription(): string {
    return 'Vous devez partager votre position pour que le médecin puisse voir votre déplacement et préparer la consultation à votre arrivée.';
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
    return 'Vous êtes sur place. Le médecin peut commencer la consultation.';
  }

  protected override onTheWayClientDescription(_context: TrackingScenarioViewContext): string {
    return 'Vous êtes en déplacement. Le médecin suit votre trajet.';
  }

  override providerIdleEyebrow(): string {
    return 'Patient attendu à';
  }

  override providerIdleDescription(): string {
    return 'En attente du patient. Quand il partage sa position, vous suivez son trajet sur la carte.';
  }
}
