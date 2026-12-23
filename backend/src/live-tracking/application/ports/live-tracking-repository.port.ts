import type {
  ProfessionalPresence,
  ProfessionalPresenceStatus,
} from '../../domain/entities/professional-presence.entity';
import type { ReservationTrackingSession } from '../../domain/entities/reservation-tracking-session.entity';

export const LIVE_TRACKING_REPOSITORY_PORT = Symbol(
  'LIVE_TRACKING_REPOSITORY_PORT',
);

export type ReservationTrackingContext = {
  reservationId: string;
  clientUserId: string;
  professionalId: string;
  professionalUserId: string;
  professionalName: string;
  clientName: string;
  serviceName: string;
  dateHeure: Date;
  adresseClient: string;
  /** Point the client picked on the map when booking, when there is one. */
  coordonneesClient?: { latitude: number; longitude: number } | null;
  adresseDestinationPrestataire: string;
  reservationNotes: string | null;
  reservationStatus: string;
  travelMode:
    | 'PRESTATAIRE_SE_DEPLACE'
    | 'CLIENT_SE_DEPLACE'
    | 'TRANSPORT_COLIS';
};

export type TrackingRouteSelection = {
  reservationId: string;
  sessionStartedAt: string;
  routeId: string;
  coordinates: Array<{ lat: number; lng: number }>;
  distanceKm: number | null;
  durationMinutes: number | null;
  navigationSteps: Array<{
    id: string;
    instruction: string;
    maneuver: string | null;
    distanceMeters: number | null;
    start: { lat: number; lng: number } | null;
    end: { lat: number; lng: number } | null;
  }>;
  selectedAt: string;
};

export type ReservationTrackingView = ReservationTrackingSession & {
  presence: ProfessionalPresence;
  selectedRoute?: TrackingRouteSelection | null;
  route?: {
    selectedRouteId?: string;
    distanceRemainingMeters: number;
    durationRemainingSeconds: number;
    estimatedArrivalAt: string;
    positionTimestamp: string;
    encodedPolyline: string;
    coordinates: Array<{ latitude: number; longitude: number }>;
    navigationSteps?: Array<{
      id: string;
      instruction: string;
      maneuver: string | null;
      distanceMeters: number | null;
      durationSeconds: number | null;
      start: { latitude: number; longitude: number } | null;
      end: { latitude: number; longitude: number } | null;
    }>;
  } | null;
};

export type TrackingLocationWriteResult = {
  tracking: ReservationTrackingView;
  accepted: boolean;
};

export type TrackingLocationRealtimePayload = {
  reservationId: string;
  clientUserId: string;
  professionalId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  headingDegrees: number | null;
  speedKmh: number | null;
  positionTimestamp: string;
};

export type TrackingRouteMetadataRealtimePayload = {
  reservationId: string;
  clientUserId: string;
  professionalId: string;
  positionTimestamp: string;
  route: NonNullable<ReservationTrackingView['route']>;
};

export interface LiveTrackingRepositoryPort {
  saveSelectedRoute(selection: TrackingRouteSelection): Promise<boolean>;
  findReservationContext(
    reservationId: string,
  ): Promise<ReservationTrackingContext | null>;
  findProfessionalPresence(
    professionalId: string,
  ): Promise<ProfessionalPresence | null>;
  findTrackingByReservationId(
    reservationId: string,
  ): Promise<ReservationTrackingView | null>;
  upsertPresence(input: {
    professionalId: string;
    isOnline?: boolean;
    status?: ProfessionalPresenceStatus;
    latitude?: number | null;
    longitude?: number | null;
    accuracyMeters?: number | null;
    headingDegrees?: number | null;
    speedKmh?: number | null;
    locationLabel?: string | null;
    activeLocationSharingAllowed?: boolean;
  }): Promise<ProfessionalPresence>;
  startOrResumeTracking(input: {
    session: ReservationTrackingSession;
    presence: ProfessionalPresence;
  }): Promise<ReservationTrackingView>;
  startOrResumeTravelerTracking(input: {
    session: ReservationTrackingSession;
  }): Promise<ReservationTrackingView>;
  recordTrackingLocation(input: {
    reservationId: string;
    professionalId: string;
    latitude: number;
    longitude: number;
    accuracyMeters?: number | null;
    headingDegrees?: number | null;
    speedKmh?: number | null;
    locationLabel?: string | null;
    recordedAt: Date;
  }): Promise<TrackingLocationWriteResult | null>;
  recordTravelerTrackingLocation(input: {
    reservationId: string;
    professionalId: string;
    latitude: number;
    longitude: number;
    accuracyMeters?: number | null;
    headingDegrees?: number | null;
    speedKmh?: number | null;
    locationLabel?: string | null;
    recordedAt: Date;
  }): Promise<TrackingLocationWriteResult | null>;
  confirmArrival(input: {
    reservationId: string;
    professionalId: string;
    updateProfessionalPresence: boolean;
  }): Promise<ReservationTrackingView | null>;
  startReservationFromArrival(input: {
    reservationId: string;
    professionalId: string;
  }): Promise<ReservationTrackingView | null>;
  resumeParcelTrackingAfterPickup(input: {
    reservationId: string;
    professionalId: string;
  }): Promise<ReservationTrackingView | null>;
  finalizeTrackingForReservation(input: {
    reservationId: string;
    professionalId: string;
    trackingStatus: 'TERMINEE' | 'ANNULEE';
    nextPresenceStatus: ProfessionalPresenceStatus;
  }): Promise<ReservationTrackingView | null>;
}
