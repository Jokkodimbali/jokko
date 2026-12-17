export function paymentStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'SUCCESS':
      return 'Succès';
    case 'PENDING':
      return 'En attente';
    case 'PROCESSING':
      return 'En traitement';
    case 'FAILED':
      return 'Échec';
    case 'CANCELLED':
      return 'Annulé';
    case 'REFUNDED':
      return 'Remboursé';
    default:
      return 'Statut inconnu';
  }
}

export function paymentMethodLabel(method: string | null | undefined): string {
  switch (method) {
    case 'WAVE':
      return 'Wave';
    case 'ORANGE_MONEY':
      return 'Orange Money';
    case 'CARD':
      return 'Carte bancaire';
    default:
      return 'Autre moyen de paiement';
  }
}
