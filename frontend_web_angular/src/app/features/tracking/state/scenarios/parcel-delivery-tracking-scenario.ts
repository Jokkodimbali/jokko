import {
  AppointmentTravelMode,
  AppointmentView,
} from '../../../appointments/domain/appointments.models';
import { BaseServiceTrackingScenario } from './base-service-tracking-scenario';
import { TrackingScenarioStep, TrackingScenarioViewContext } from './tracking-scenario.types';

export class ParcelDeliveryTrackingScenario extends BaseServiceTrackingScenario {
  readonly id = 'parcel-delivery' as const;
  readonly travelMode: AppointmentTravelMode = 'TRANSPORT_COLIS';
  readonly routeActor = 'provider' as const;

  override isParcelDelivery(): boolean {
    return true;
  }

  override trackedTravelerName(appointment: AppointmentView | null | undefined): string {
    return appointment?.doctorName || 'Le livreur';
  }

  override clientTrackingTitle(context: TrackingScenarioViewContext): string {
    if (context.appointmentCompleted) return 'Transport de colis terminé';
    if (context.parcelAwaitingDropoffScan) return 'Livreur arrive chez le destinataire';
    if (context.travelerArrived) return 'Livreur sur place';
    if (context.parcelDropoffNavigationActive) return 'Livreur en route vers le destinataire';
    if (context.parcelPickupValidated) return 'Colis pris en charge';
    if (context.parcelAwaitingPickupScan) return "Livreur arrivé chez l'expéditeur";
    if (context.providerOnTheWay) return "Livreur en route vers l'expéditeur";
    return 'Transport de colis';
  }

  override clientTrackingDescription(context: TrackingScenarioViewContext): string {
    if (context.appointmentCompleted) {
      return 'Votre colis a été livré avec succès au destinataire.';
    }
    if (context.parcelAwaitingDropoffScan) {
      return 'Le livreur est sur place chez le destinataire. Le QR dépôt doit être scanné pour valider la livraison.';
    }
    if (context.travelerArrived) {
      return 'Le livreur est sur place. La prochaine validation peut être effectuée.';
    }
    if (context.parcelDropoffNavigationActive) {
      return 'Le livreur transporte le colis vers le destinataire. Le QR dépôt sera demandé à son arrivée.';
    }
    if (context.parcelPickupValidated) {
      return 'Le retrait est confirmé. Le livreur peut maintenant rejoindre le destinataire.';
    }
    if (context.parcelAwaitingPickupScan) {
      return "Le livreur est sur place chez l'expéditeur. Le QR retrait doit être scanné pour confirmer la prise en charge.";
    }
    if (context.providerOnTheWay) {
      return "Le livreur rejoint l'expéditeur. Préparez le QR retrait pour confirmer la prise en charge.";
    }
    return "Votre colis est pris en charge. Téléchargez les QR codes à remettre à l'expéditeur et au destinataire.";
  }

  override clientTimelineSteps(context: TrackingScenarioViewContext): TrackingScenarioStep[] {
    return this.parcelSteps(false, context);
  }

  override providerTimelineSteps(context: TrackingScenarioViewContext): TrackingScenarioStep[] {
    return this.parcelSteps(true, context);
  }

  override providerIdleEyebrow(): string {
    return 'Arrivée client souhaitée';
  }

  override providerIdleDescription(): string {
    return 'Démarrez la livraison pour partager votre position et rejoindre le point de retrait.';
  }

  override providerOnTheWayActionLabel(): string {
    return 'Sur place';
  }

  override vehicleArrivedLabel(context: TrackingScenarioViewContext): string {
    return context.parcelPickupValidated
      ? 'Le livreur est arrive sur place chez le destinataire'
      : "Le livreur est arrivé sur place chez l'expéditeur";
  }

  protected workStepLabel(): string {
    return 'QR retrait';
  }

  protected workStepDescription(): string {
    return 'Colis pris en charge';
  }

  protected workStepIcon(): string {
    return 'maximize-2';
  }

  protected workInProgressTitle(): string {
    return 'Livraison en cours';
  }

  protected idleClientTitle(): string {
    return 'Transport de colis';
  }

  protected idleClientDescription(): string {
    return "Votre colis est pris en charge. Téléchargez les QR codes à remettre à l'expéditeur et au destinataire.";
  }

  protected completedClientDescription(): string {
    return 'Votre colis a été livré avec succès au destinataire.';
  }

  protected providerNameLabel(): string {
    return 'Le livreur';
  }

  private parcelSteps(
    providerMode: boolean,
    context: TrackingScenarioViewContext,
  ): TrackingScenarioStep[] {
    return [
      {
        label: 'Planifié',
        description: providerMode ? 'Livraison confirmée' : 'Le transport du colis est programme',
        icon: 'calendar-days',
      },
      {
        label: 'Vers expéditeur',
        description: providerMode
          ? "Rejoignez l'expéditeur pour récupérer le colis"
          : "Le livreur est en route vers l'expéditeur",
        icon: 'send',
      },
      {
        label: 'QR retrait',
        description: context.parcelPickupValidated
          ? 'Retrait validé, colis pris en charge'
          : "Scan chez l'expéditeur attendu",
        icon: 'maximize-2',
      },
      {
        label: 'Vers destinataire',
        description: providerMode
          ? 'Livrez le colis au destinataire'
          : 'Le livreur transporte le colis au destinataire',
        icon: 'map-pin',
      },
      {
        label: context.appointmentCompleted ? 'Livré' : 'QR dépôt',
        description:
          context.parcelDropoffValidated || context.appointmentCompleted
            ? 'Livraison validée chez le destinataire'
            : 'Scan chez le destinataire attendu',
        icon: 'check',
      },
    ];
  }
}
