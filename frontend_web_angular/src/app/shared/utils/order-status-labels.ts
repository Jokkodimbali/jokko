export const MATERIAL_ORDER_STATUS_LABELS: Record<string, string> = {
  EN_ATTENTE_QUINCAILLERIE: 'À vérifier',
  EN_ATTENTE_PAIEMENT: 'Paiement attendu',
  PARTIELLEMENT_DISPONIBLE: 'Matériel partiellement disponible',
  INDISPONIBLE: 'Matériel indisponible',
  PAYEE_QUINCAILLERIE: 'Commande payée',
  EN_ATTENTE_TRANSPORTEUR: 'Recherche d’un livreur',
  TRANSPORTEUR_ASSIGNE: 'Livreur assigné',
  EN_LIVRAISON: 'En livraison',
  LIVREE: 'Matériel livré',
  ANNULEE: 'Commande annulée',
};

export const PHARMACY_ORDER_STATUS_LABELS: Record<string, string> = {
  EN_ATTENTE_PHARMACIE: 'À vérifier',
  EN_ATTENTE_PAIEMENT: 'Paiement attendu',
  PARTIELLEMENT_DISPONIBLE: 'Médicaments partiellement disponibles',
  INDISPONIBLE: 'Médicaments indisponibles',
  PAYEE_PHARMACIE: 'Commande payée',
  EN_ATTENTE_TRANSPORTEUR: 'Recherche d’un livreur',
  TRANSPORTEUR_ASSIGNE: 'Livreur assigné',
  EN_LIVRAISON: 'En livraison',
  LIVREE: 'Médicaments livrés',
  ANNULEE: 'Commande annulée',
};

export function materialOrderStatusLabel(status: string): string {
  return MATERIAL_ORDER_STATUS_LABELS[status] ?? 'Statut inconnu';
}

export function pharmacyOrderStatusLabel(status: string): string {
  return PHARMACY_ORDER_STATUS_LABELS[status] ?? 'Statut inconnu';
}
