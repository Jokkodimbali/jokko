export type CreateReservationCommand = {
  professionnelId: string;
  serviceId: string;
  dateHeure: string;
  adresseClient: string;
  clientLatitude?: number;
  clientLongitude?: number;
  dureeMinutes: number;
  notes?: string;
  typeConsultation?: 'CONSULTATION' | 'TELECONSULTATION';
};

export type CreateReservationFromNegotiationCommand = {
  negotiationId: string;
  dateHeure: string;
  adresseClient: string;
  clientLatitude?: number;
  clientLongitude?: number;
  dureeMinutes: number;
  notes?: string;
};

export type CancelReservationCommand = {
  reason?: string;
};

export type RescheduleReservationCommand = {
  newDateTime: string;
};

export type ProposeReservationPriceAdjustmentCommand = {
  proposedPrice: number;
  reason?: string;
};

export type SubmitReservationReviewCommand = {
  rating: number;
  review?: string;
};

export type CompleteReservationCommand = {
  parcelCode?: string;
  prescription?: {
    acts?: string[];
    vaccines?: string[];
    treatments?: string[];
  };
};

export type ListReservationsQuery = {
  startDate?: string;
  endDate?: string;
  scope?: 'CLIENT' | 'PRESTATAIRE';
  status?: string;
  serviceId?: string;
  clientId?: string;
  professionalId?: string;
  search?: string;
  limit?: number;
  offset?: number;
};

export type ReservationFilters = {
  clientId?: string;
  professionalId?: string;
  serviceId?: string;
  status?: string;
  excludeStatuses?: string[];
  startDate?: Date;
  endDate?: Date;
  search?: string;
};
