export type JokkoReservationStatus =
  | 'EN_ATTENTE'
  | 'CONFIRMEE'
  | 'PAYEE_SEQUESTRE'
  | 'EN_COURS'
  | 'TERMINEE'
  | 'ANNULEE'
  | 'NO_SHOW'
  | 'LITIGE';

export type JokkoNegotiationStatus =
  | 'EN_ATTENTE_PRESTATAIRE'
  | 'EN_ATTENTE_CLIENT'
  | 'ACCEPTEE'
  | 'REFUSEE'
  | 'ANNULEE'
  | 'CONVERTIE_EN_RESERVATION';

export type JokkoStatusTone = 'blue' | 'green' | 'red' | 'neutral';
export type JokkoStatusIcon = 'circle-check' | 'handshake' | 'more-horizontal' | 'scale' | null;

export function reservationStatusLabel(status: string | null | undefined): string {
  switch (status) {
    // Accepted but not paid yet: saying "confirmed" would hide the payment.
    case 'CONFIRMEE':
      return 'À payer';
    case 'EN_ATTENTE':
      return 'En attente';
    case 'PAYEE_SEQUESTRE':
      return 'En séquestre';
    case 'EN_COURS':
      return 'En cours';
    case 'TERMINEE':
      return 'Terminée';
    case 'ANNULEE':
      return 'Annulée';
    case 'NO_SHOW':
      return 'Absence du client';
    case 'LITIGE':
      return 'Litige';
    default:
      return 'Réservation';
  }
}

export function reservationStatusTone(status: string | null | undefined): JokkoStatusTone {
  switch (status) {
    case 'PAYEE_SEQUESTRE':
    case 'EN_COURS':
      return 'blue';
    case 'EN_ATTENTE':
      return 'neutral';
    case 'CONFIRMEE':
      return 'green';
    case 'TERMINEE':
      return 'neutral';
    case 'ANNULEE':
    case 'NO_SHOW':
    case 'LITIGE':
      return 'red';
    default:
      return 'neutral';
  }
}

export function reservationStatusIcon(status: string | null | undefined): JokkoStatusIcon {
  switch (status) {
    case 'CONFIRMEE':
      return 'circle-check';
    case 'PAYEE_SEQUESTRE':
    case 'EN_COURS':
      return 'more-horizontal';
    case 'LITIGE':
      return 'scale';
    default:
      return null;
  }
}

export function negotiationStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'ACCEPTEE':
      return 'Acceptée';
    case 'CONVERTIE_EN_RESERVATION':
      return 'Réservation créée';
    case 'REFUSEE':
      return 'Refusée';
    case 'ANNULEE':
      return 'Annulée';
    case 'EN_ATTENTE_PRESTATAIRE':
      return 'En attente du prestataire';
    case 'EN_ATTENTE_CLIENT':
      return 'En attente du client';
    default:
      return 'En négociation';
  }
}

export function negotiationStatusIcon(status: string | null | undefined): JokkoStatusIcon {
  if (status === 'EN_ATTENTE_PRESTATAIRE' || status === 'EN_ATTENTE_CLIENT') return 'handshake';
  if (status === 'ACCEPTEE' || status === 'CONVERTIE_EN_RESERVATION') return 'circle-check';
  return null;
}

export function isNegotiationInProgressStatus(status: string | null | undefined): boolean {
  return (
    status !== 'ACCEPTEE' &&
    status !== 'CONVERTIE_EN_RESERVATION' &&
    status !== 'REFUSEE' &&
    status !== 'ANNULEE'
  );
}

export function kycStatusLabel(status: string | null | undefined): string {
  const labels: Record<string, string> = {
    VERIFIE: 'Vérifié',
    EN_ATTENTE: 'En validation',
    REJETE: 'Rejeté',
  };
  return (status && labels[status]) || 'Non renseigné';
}
