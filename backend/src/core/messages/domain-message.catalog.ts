export const DOMAIN_MESSAGE_CATALOG = {
  PASSWORD_REQUIRED: 'Le mot de passe est obligatoire',
  PASSWORD_TOO_SHORT: ({ length }: { length: number }) =>
    `Le mot de passe doit contenir au moins 8 caractères (actuellement ${length})`,
  PASSWORD_TOO_LONG: ({ length }: { length: number }) =>
    `Le mot de passe ne doit pas dépasser 64 caractères (actuellement ${length})`,
  PHONE_INVALID: ({ phoneNumber }: { phoneNumber: string }) =>
    `Le numéro de téléphone ${phoneNumber} est invalide`,
  OTP_INVALID_OR_EXPIRED: 'Le code OTP est invalide ou a expiré.',
  OTP_TOO_MANY_REQUESTS:
    'Trop de tentatives OTP. Veuillez réessayer plus tard.',
  OTP_RESEND_TOO_EARLY:
    'Veuillez patienter avant de demander un nouveau code OTP.',
  INVALID_CATEGORY_NAME_LENGTH: ({ length }: { length: number }) =>
    `Le nom de la catégorie doit contenir entre 2 et 100 caractères. Longueur reçue : ${length}.`,
  INVALID_CATEGORY_ICON_URL: ({ url }: { url: string }) =>
    `L'URL d'icône de catégorie est invalide: ${url}.`,
  INVALID_BIO_LENGTH: ({ length }: { length: number }) =>
    `La biographie doit contenir entre 1 et 1 000 caractères. Longueur reçue : ${length}.`,
  INVALID_COMPANY_NAME_LENGTH: ({ length }: { length: number }) =>
    `Le nom de l’entreprise doit contenir entre 1 et 150 caractères. Longueur reçue : ${length}.`,
  INVALID_CITY_LENGTH: ({ length }: { length: number }) =>
    `Le nom de la ville doit contenir entre 1 et 100 caractères. Longueur reçue : ${length}.`,
  INVALID_KYC_URL: ({ url }: { url: string }) =>
    `Le format de l’URL de la pièce d’identité est invalide : ${url}`,
  INVALID_TIME_FORMAT: ({ time }: { time: string }) =>
    `Le format de l’heure est invalide. Format attendu : HH:mm (${time}).`,
  INVALID_DAY_OF_WEEK: ({ day }: { day: number }) =>
    `Le jour de la semaine doit être compris entre 0 et 6. Valeur reçue : ${day}.`,
  PROFILE_NOT_FOUND: ({ profileId }: { profileId: string }) =>
    `Profil professionnel introuvable : ${profileId}`,
  PROFILE_ALREADY_EXISTS: ({ userId }: { userId: string }) =>
    `Un profil existe déjà pour cet utilisateur : ${userId}`,
  INVALID_RATING: ({ rating }: { rating: number }) =>
    `La note doit être comprise entre 0 et 5. Valeur reçue : ${rating}.`,
  KYC_ALREADY_SUBMITTED:
    'Les documents de vérification ont déjà été transmis ; le dossier est en attente ou déjà vérifié.',
  KYC_NOT_SUBMITTED:
    'Les documents de vérification doivent être transmis avant l’approbation ou le rejet du dossier.',
  REJECT_REASON_EMPTY: 'Le motif de rejet ne peut pas être vide',
  INVALID_ROLE: ({ role }: { role: string }) => `Rôle invalide : ${role}`,
  RESERVATION_CLIENT_REQUIRED: 'Le client est obligatoire.',
  RESERVATION_PROFESSIONAL_REQUIRED: 'Le professionnel est obligatoire.',
  RESERVATION_SERVICE_REQUIRED: 'Le service est obligatoire.',
  RESERVATION_ADDRESS_REQUIRED: "L'adresse du client est obligatoire.",
  RESERVATION_INVALID_DURATION: 'La durée de réservation est invalide.',
  RESERVATION_INVALID_DATETIME:
    'La date et l’heure de réservation sont invalides.',
  RESERVATION_PAST_DATETIME: 'La date et l’heure doivent être dans le futur.',
  RESERVATION_NOT_PENDING: 'La réservation doit être en attente.',
  RESERVATION_NOT_ACTIVE: 'La réservation doit être confirmée ou en cours.',
  RESERVATION_NOT_CONFIRMED: 'La réservation doit être confirmée.',
  RESERVATION_ALREADY_CLOSED: 'La réservation est déjà terminée ou annulée.',
  RESERVATION_CANNOT_RESCHEDULE:
    'Impossible de reprogrammer cette réservation.',
  RESERVATION_CANNOT_CANCEL:
    'Impossible d’annuler cette réservation dans son statut actuel.',
  RESERVATION_NOT_FOUND: 'Réservation introuvable.',
  RESERVATION_UNAUTHORIZED:
    'Vous n’êtes pas autorisé à modifier cette réservation.',
  RESERVATION_TIME_SLOT_UNAVAILABLE:
    'Ce créneau vient d’être réservé par un autre client. Choisissez un autre horaire.',
  RESERVATION_CANNOT_MARK_AS_PAID:
    'Impossible de marquer cette réservation comme payée.',
  RESERVATION_CANNOT_START: 'Impossible de démarrer cette réservation.',
  RESERVATION_TOO_EARLY_FOR_NO_SHOW:
    'Vous ne pouvez signaler une absence qu’après l’heure du rendez-vous.',
  RESERVATION_TOO_EARLY_TO_START:
    'La prestation ne peut démarrer que 15 minutes avant l’heure prévue.',
  RESERVATION_PAYMENT_REQUIRED:
    'La réservation doit être payée avant de poursuivre cette action.',
  RESERVATION_PRICE_ADJUSTMENT_STATUS_INVALID:
    "Cette réservation ne permet pas d'ajustement de prix dans son statut actuel.",
  RESERVATION_PRICE_ADJUSTMENT_ALREADY_PENDING:
    "Une demande d'ajustement de prix est déjà en attente de réponse client.",
  RESERVATION_PRICE_ADJUSTMENT_NOT_PENDING:
    "Aucune demande d'ajustement de prix n'est en attente pour cette réservation.",
  RESERVATION_PRICE_ADJUSTMENT_AMOUNT_INVALID:
    'Le montant proposé pour l’ajustement de prix est invalide.',
  RESERVATION_PRICE_ADJUSTMENT_AMOUNT_UNCHANGED:
    'Le nouveau prix proposé doit être différent du prix convenu actuel.',
  RESERVATION_PRICE_ADJUSTMENT_PAYMENT_ALREADY_EXISTS:
    "Impossible d'ajuster le prix après le démarrage du paiement de cette réservation.",
  RESERVATION_CANNOT_OPEN_DISPUTE:
    "Impossible d'ouvrir un litige pour cette réservation.",
  RESERVATION_RESCHEDULE_TOO_LATE:
    'Reprogrammation impossible moins de 24h avant la réservation.',
  RESERVATION_REVIEW_REQUIRES_COMPLETED:
    'La réservation doit être terminée avant de pouvoir laisser un avis.',
  RESERVATION_REVIEW_ALREADY_SUBMITTED:
    'Un avis client a déjà été enregistré pour cette réservation.',
  RESERVATION_REVIEW_RATING_INVALID:
    'La note client doit être un entier compris entre 1 et 5.',
  DISPUTE_REASON_TOO_SHORT:
    'Le motif du litige doit contenir au moins 10 caractères.',
  DISPUTE_INVALID_STATUS_IN_REVIEW:
    'Le litige doit être ouvert pour être pris en charge.',
  DISPUTE_INVALID_STATUS_RESOLVE:
    'Le litige doit être ouvert ou en revue pour être résolu.',
  DISPUTE_INVALID_STATUS_REJECT:
    'Le litige doit être ouvert ou en revue pour être rejeté.',
  DISPUTE_INVALID_RESOLUTION_NOTES:
    'Les notes de résolution du litige sont invalides.',
  DISPUTE_INVALID_REJECTION_NOTES:
    'Les notes de rejet du litige sont invalides.',
  DISPUTE_INVALID_REFUND_PERCENTAGE:
    'Le pourcentage de remboursement du litige est invalide.',
  DISPUTE_WALLET_RECOVERY_DESCRIPTION:
    'Remboursement client après litige Jokko',
  DISPUTE_WALLET_RECOVERY_CANCELLED_DESCRIPTION:
    'Remboursement non abouti : montant restitué',
  DISPUTE_WALLET_TRANSACTION_DESCRIPTION: 'Résolution de litige Jokko',
  LIVE_TRACKING_INVALID_ON_THE_WAY_STATUS:
    'La réservation doit être payée et en attente de démarrage pour activer le suivi en route.',
  LIVE_TRACKING_ACTIVE_SESSION_REQUIRED:
    'Aucune session de suivi en cours n’est disponible pour cette réservation.',
  LIVE_TRACKING_ANOTHER_TRIP_ACTIVE:
    'Vous avez déjà un trajet en cours. Vous ne pouvez pas en démarrer un autre avant de l’avoir terminé ou annulé.',
  LIVE_TRACKING_INVALID_LOCATION:
    'Les coordonnées GPS du suivi sont invalides.',
  MESSAGING_MESSAGE_CONTENT_REQUIRED:
    'Un message doit contenir un texte ou un média.',
  MESSAGING_PARTICIPANTS_REQUIRED:
    'Les participants de la conversation sont obligatoires.',
  USER_NOT_FOUND: 'Utilisateur introuvable',
  USER_ALREADY_EXISTS: ({ identifier }: { identifier: string }) =>
    `L'utilisateur avec ${identifier} existe déjà`,
  USER_NOT_ACTIVE: 'Le compte utilisateur est désactivé',
  USER_ALREADY_DEACTIVATED: 'Le compte utilisateur est déjà désactivé',
  INVALID_EMAIL: ({ email }: { email: string }) =>
    `L’adresse e-mail ${email} est invalide.`,
  EMAIL_ALREADY_USED: ({ email }: { email: string }) =>
    `L’adresse e-mail ${email} est déjà utilisée.`,
  INVALID_NAME: ({ name }: { name: string }) =>
    `Le nom "${name}" est trop court (minimum 2 caractères)`,
  INVALID_ADDRESS: "L'adresse est trop longue (maximum 255 caractères)",
  CANNOT_DELETE_ACTIVE_USER: 'Impossible de supprimer un utilisateur actif',

  // -- Paiements --
  PAYMENT_INVALID_AMOUNT: ({ reason }: { reason: string }) =>
    `Montant invalide : ${reason}`,
  PAYMENT_AMOUNT_NOT_NUMERIC: 'Valeur non numérique',
  PAYMENT_AMOUNT_NEGATIVE: 'Montant négatif non autorisé',
  PAYMENT_AMOUNT_TOO_HIGH: 'Le montant est trop élevé.',
  PAYMENT_AMOUNT_RESULT_NEGATIVE: 'Résultat négatif non autorisé',
  PAYMENT_AMOUNT_DIVISION_BY_ZERO: 'Division par zéro',
  PAYMENT_INVALID_REFERENCE: ({ reason }: { reason: string }) =>
    `Référence invalide : ${reason}`,
  PAYMENT_REFERENCE_LENGTH_INVALID: 'Longueur invalide (10-100 caractères)',
  PAYMENT_REFERENCE_FORMAT_INVALID:
    'Caractères non autorisés (uniquement lettres, chiffres, tirets et underscores)',
  PAYMENT_INSUFFICIENT_FUNDS: ({
    requested,
    available,
  }: {
    requested: number;
    available: number;
  }) =>
    `Fonds insuffisants. Montant demandé : ${requested} ; solde disponible : ${available}.`,
  PAYMENT_INVALID_METHOD: ({ method }: { method: string }) =>
    `Méthode de paiement invalide : ${method}`,
  PAYMENT_ALREADY_PROCESSED: 'Ce paiement a déjà été traité',
  PAYMENT_IDEMPOTENCY_KEY_REQUIRED:
    "La clé d'idempotence est obligatoire pour initier un paiement.",
  PAYMENT_IDEMPOTENCY_CONFLICT:
    'Cette clé d’idempotence a déjà été utilisée avec une requête différente.',
  PAYMENT_IDEMPOTENCY_IN_PROGRESS:
    'Une demande de paiement identique est déjà en cours de traitement.',
  PAYMENT_IN_PROGRESS:
    'Un paiement est déjà en cours pour cette réservation. Terminez-le ou patientez avant de réessayer.',
  PAYMENT_CONCURRENT_UPDATE:
    'Ce paiement vient d’être modifié par une autre opération. Réessayez.',
  PAYMENT_AMOUNT_NOT_WHOLE_XOF:
    'Le montant doit être un nombre entier de FCFA.',
  ESCROW_RELEASE_WINDOW_NOT_ELAPSED:
    'Le délai de contestation du client n’est pas encore écoulé. Les fonds seront libérés automatiquement.',
  WITHDRAWAL_PROVIDER_NOT_CONFIGURED:
    'Les retraits ne sont pas encore disponibles : aucun opérateur de versement n’est configuré.',
  ESCROW_ALREADY_RELEASED: 'Les fonds sous séquestre ont déjà été libérés.',
  ESCROW_ALREADY_DISPUTED: 'Ces fonds sont déjà en litige',
  ESCROW_RELEASE_PROFESSIONAL_ONLY:
    'Seul le client, le prestataire (après le délai de contestation) ou un administrateur peut libérer les fonds.',
  ESCROW_RELEASE_REQUIRES_COMPLETED_RESERVATION:
    'Les fonds ne peuvent être libérés qu’après la fin de la prestation.',
  ESCROW_RELEASE_FORBIDDEN_DURING_DISPUTE:
    'Les fonds ne peuvent pas être libérés pendant un litige.',
  WITHDRAWAL_TOO_SOON: ({ hoursRemaining }: { hoursRemaining: number }) =>
    `Impossible de retirer. Veuillez patienter ${hoursRemaining} heures.`,
  WITHDRAWAL_AMOUNT_TOO_LOW: ({
    minimum,
    requested,
  }: {
    minimum: number;
    requested: number;
  }) =>
    `Le montant est trop faible. Minimum : ${minimum} ; montant demandé : ${requested}.`,
  WITHDRAWAL_AMOUNT_TOO_HIGH: ({
    maximum,
    requested,
  }: {
    maximum: number;
    requested: number;
  }) =>
    `Le montant est trop élevé. Maximum : ${maximum} ; montant demandé : ${requested}.`,
  PAYMENT_NOT_FOUND: ({ paymentId }: { paymentId: string }) =>
    `Paiement introuvable: ${paymentId}`,
  ESCROW_NOT_FOUND: ({ paymentId }: { paymentId: string }) =>
    `Paiement sous séquestre introuvable: ${paymentId}`,
  PAYMENT_GATEWAY_ERROR: ({ details }: { details: string }) =>
    `Erreur du prestataire de paiement: ${details}`,
  PAYMENT_GATEWAY_UNKNOWN_ERROR:
    'Une erreur inconnue est survenue auprès du prestataire de paiement.',
  PAYMENT_FAILED_BY_PROVIDER: 'Paiement refusé par le prestataire de paiement.',
  PAYMENT_INVALID_WEBHOOK_SIGNATURE: 'Signature webhook invalide',
  PAYMENT_WEBHOOK_REPLAY_IGNORED:
    'Ce webhook de paiement a déjà été reçu et ne sera pas traité à nouveau.',
  // No identifier: callers pass account ids as often as payment ids.
  PAYMENT_UNAUTHORIZED_ACCESS: () => 'Accès non autorisé à ce paiement.',
  WITHDRAWAL_NOT_FOUND: ({ withdrawalId }: { withdrawalId: string }) =>
    `Demande de retrait introuvable : ${withdrawalId}.`,
  WITHDRAWAL_ALREADY_PROCESSED: ({ status }: { status: string }) =>
    `Cette demande de retrait a déjà été traitée (statut : ${status}).`,
} as const;

type DomainMessageCatalog = typeof DOMAIN_MESSAGE_CATALOG;
type DomainMessageKey = keyof DomainMessageCatalog;

export function domainMessage<TKey extends DomainMessageKey>(
  key: TKey,
  params?: DomainMessageCatalog[TKey] extends (...args: never[]) => string
    ? Parameters<
        Extract<DomainMessageCatalog[TKey], (...args: never[]) => string>
      >[0]
    : never,
): string {
  const template = DOMAIN_MESSAGE_CATALOG[key];

  if (typeof template === 'function') {
    return template(params as never);
  }

  return template;
}
