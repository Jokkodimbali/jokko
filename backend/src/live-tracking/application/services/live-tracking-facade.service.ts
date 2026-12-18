import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../auth/security/auth-user.type';
import type { TrackingRouteSelection } from '../ports/live-tracking-repository.port';
import type { TrackingLocationCommand } from '../commands/tracking-location.command';
import type { ActiveProfessionalLocationCommand } from '../commands/active-professional-location.command';
import { LiveTrackingCommandService } from './live-tracking-command.service';
import { LiveTrackingQueryService } from './live-tracking-query.service';

@Injectable()
export class LiveTrackingFacade {
  constructor(
    private readonly commandService: LiveTrackingCommandService,
    private readonly queryService: LiveTrackingQueryService,
  ) {}

  updateOwnActiveLocation(
    user: AuthUser,
    location: ActiveProfessionalLocationCommand,
  ) {
    return this.commandService.updateOwnActiveLocation(user, location);
  }

  clearOwnActiveLocation(user: AuthUser) {
    return this.commandService.clearOwnActiveLocation(user);
  }

  markOnTheWay(
    user: AuthUser,
    reservationId: string,
    dto: TrackingLocationCommand,
  ) {
    return this.commandService.markOnTheWay(user, reservationId, dto);
  }

  updateLocation(
    user: AuthUser,
    reservationId: string,
    dto: TrackingLocationCommand,
  ) {
    return this.commandService.updateLocation(user, reservationId, dto);
  }

  updateLocationWithAcceptance(
    user: AuthUser,
    reservationId: string,
    dto: TrackingLocationCommand,
  ) {
    return this.commandService.updateLocationWithAcceptance(
      user,
      reservationId,
      dto,
    );
  }

  syncProfessionalConnection(user: AuthUser, isOnline: boolean) {
    return this.commandService.syncProfessionalConnection(user, isOnline);
  }

  confirmArrival(user: AuthUser, reservationId: string) {
    return this.commandService.confirmArrival(user, reservationId);
  }

  resumeParcelTrackingAfterPickup(input: {
    reservationId: string;
    professionalId: string;
  }) {
    return this.commandService.resumeParcelTrackingAfterPickup(input);
  }

  finalizeReservationTracking(input: {
    reservationId: string;
    professionalId: string;
    trackingStatus: 'TERMINEE' | 'ANNULEE';
    nextPresenceStatus: 'EN_LIGNE' | 'EN_PRESTATION' | 'HORS_LIGNE';
  }) {
    return this.commandService.finalizeReservationTracking(input);
  }

  selectRoute(user: AuthUser, selection: TrackingRouteSelection) {
    return this.commandService.selectRoute(user, selection);
  }

  getReservationTracking(user: AuthUser, reservationId: string) {
    return this.queryService.getReservationTracking(user, reservationId);
  }

  getProfessionalPresence(professionalId: string) {
    return this.queryService.getProfessionalPresence(professionalId);
  }
}
