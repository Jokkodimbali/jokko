export const DOMAIN_MESSAGE_CATALOG = {
  PASSWORD_REQUIRED: 'Le mot de passe est obligatoire',
  PASSWORD_TOO_SHORT: ({ length }: { length: number }) =>
    `Le mot de passe doit contenir au moins 8 caracteres (actuellement ${length})`,
  PASSWORD_TOO_LONG: ({ length }: { length: number }) =>
    `Le mot de passe ne doit pas depasser 64 caracteres (actuellement ${length})`,
  PHONE_INVALID: ({ phoneNumber }: { phoneNumber: string }) =>
    `Le numero de telephone ${phoneNumber} est invalide`,
  OTP_INVALID_OR_EXPIRED: 'Le code OTP est invalide ou a expire',
  OTP_TOO_MANY_REQUESTS:
    'Trop de tentatives OTP. Veuillez reessayer plus tard.',
  OTP_RESEND_TOO_EARLY: 'Veuillez attendre avant de redemander un code OTP.',
  INVALID_CATEGORY_NAME_LENGTH: ({ length }: { length: number }) =>
    `Le nom de categorie doit contenir entre 2 et 100 caracteres. Longueur recue: ${length}.`,
  INVALID_CATEGORY_ICON_URL: ({ url }: { url: string }) =>
    `L'URL d'icone de categorie est invalide: ${url}.`,
  INVALID_BIO_LENGTH: ({ length }: { length: number }) =>
    `Bio length must be between 1 and 1000 characters. Got: ${length}`,
  INVALID_COMPANY_NAME_LENGTH: ({ length }: { length: number }) =>
    `Company name length must be between 1 and 150 characters. Got: ${length}`,
  INVALID_CITY_LENGTH: ({ length }: { length: number }) =>
    `City length must be between 1 and 100 characters. Got: ${length}`,
  INVALID_KYC_URL: ({ url }: { url: string }) =>
    `Invalid KYC ID card URL format: ${url}`,
  INVALID_TIME_FORMAT: ({ time }: { time: string }) =>
    `Invalid time format, expected HH:mm: ${time}`,
  INVALID_DAY_OF_WEEK: ({ day }: { day: number }) =>
    `Day of week must be between 0 and 6. Got: ${day}`,
  PROFILE_NOT_FOUND: ({ profileId }: { profileId: string }) =>
    `Profile not found: ${profileId}`,
  PROFILE_ALREADY_EXISTS: ({ userId }: { userId: string }) =>
    `Profile already exists for user: ${userId}`,
  INVALID_RATING: ({ rating }: { rating: number }) =>
    `Rating must be between 0 and 5. Got: ${rating}`,
  KYC_ALREADY_SUBMITTED:
    'KYC has already been submitted and is pending or verified',
  KYC_NOT_SUBMITTED:
    'KYC must be submitted before it can be approved or rejected',
  REJECT_REASON_EMPTY: 'Le motif de rejet ne peut pas etre vide',
  INVALID_ROLE: ({ role }: { role: string }) => `Role invalide : ${role}`,
  RESERVATION_CLIENT_REQUIRED: 'Le client est obligatoire.',
  RESERVATION_PROFESSIONAL_REQUIRED: 'Le professionnel est obligatoire.',
  RESERVATION_SERVICE_REQUIRED: 'Le service est obligatoire.',
  RESERVATION_ADDRESS_REQUIRED: "L'adresse du client est obligatoire.",
  RESERVATION_INVALID_DURATION: 'La duree de reservation est invalide.',
  RESERVATION_INVALID_DATETIME:
    'La date et l heure de reservation sont invalides.',
  RESERVATION_PAST_DATETIME: 'La date et l heure doivent etre dans le futur.',
  RESERVATION_NOT_PENDING: 'La reservation doit etre en attente.',
  RESERVATION_NOT_ACTIVE: 'La reservation doit etre confirmee ou en cours.',
  RESERVATION_NOT_CONFIRMED: 'La reservation doit etre confirmee.',
  RESERVATION_ALREADY_CLOSED: 'La reservation est deja terminee ou annulee.',
  RESERVATION_CANNOT_RESCHEDULE:
    'Impossible de reprogrammer cette reservation.',
  RESERVATION_CANNOT_CANCEL:
    'Impossible d annuler cette reservation dans son statut actuel.',
  RESERVATION_NOT_FOUND: 'Reservation introuvable.',
  RESERVATION_UNAUTHORIZED:
    "Vous n'etes pas autorise a modifier cette reservation.",
  RESERVATION_TIME_SLOT_UNAVAILABLE:
    'Ce creneau vient detre reserve par un autre client. Choisissez un autre horaire.',
  RESERVATION_CANNOT_MARK_AS_PAID:
    'Impossible de marquer cette reservation comme payee.',
  RESERVATION_CANNOT_START: 'Impossible de demarrer cette reservation.',
  RESERVATION_PAYMENT_REQUIRED:
    'La reservation doit etre payee avant de poursuivre cette action.',
  RESERVATION_PRICE_ADJUSTMENT_STATUS_INVALID:
    "Cette reservation ne permet pas d'ajustement de prix dans son statut actuel.",
  RESERVATION_PRICE_ADJUSTMENT_ALREADY_PENDING:
    "Une demande d'ajustement de prix est deja en attente de reponse client.",
  RESERVATION_PRICE_ADJUSTMENT_NOT_PENDING:
    "Aucune demande d'ajustement de prix n'est en attente pour cette reservation.",
  RESERVATION_PRICE_ADJUSTMENT_AMOUNT_INVALID:
    "Le montant propose pour l'ajustement de prix est invalide.",
  RESERVATION_PRICE_ADJUSTMENT_AMOUNT_UNCHANGED:
    'Le nouveau prix propose doit etre different du prix convenu actuel.',
  RESERVATION_PRICE_ADJUSTMENT_PAYMENT_ALREADY_EXISTS:
    "Impossible d'ajuster le prix apres le demarrage du paiement de cette reservation.",
  RESERVATION_CANNOT_OPEN_DISPUTE:
    "Impossible d'ouvrir un litige pour cette reservation.",
  RESERVATION_RESCHEDULE_TOO_LATE:
    'Reprogrammation impossible moins de 24h avant la reservation.',
  RESERVATION_REVIEW_REQUIRES_COMPLETED:
    'La reservation doit etre terminee avant de pouvoir laisser un avis.',
  RESERVATION_REVIEW_ALREADY_SUBMITTED:
    'Un avis client a deja ete enregistre pour cette reservation.',
  RESERVATION_REVIEW_RATING_INVALID:
    'La note client doit etre un entier compris entre 1 et 5.',
  DISPUTE_REASON_TOO_SHORT:
    'Le motif du litige doit contenir au moins 10 caracteres.',
  DISPUTE_INVALID_STATUS_IN_REVIEW:
    'Le litige doit etre ouvert pour etre pris en charge.',
  DISPUTE_INVALID_STATUS_RESOLVE:
    'Le litige doit etre ouvert ou en revue pour etre resolu.',
  DISPUTE_INVALID_STATUS_REJECT:
    'Le litige doit etre ouvert ou en revue pour etre rejete.',
  DISPUTE_INVALID_RESOLUTION_NOTES:
    'Les notes de resolution du litige sont invalides.',
  DISPUTE_INVALID_REJECTION_NOTES:
    'Les notes de rejet du litige sont invalides.',
  DISPUTE_INVALID_REFUND_PERCENTAGE:
    'Le pourcentage de remboursement du litige est invalide.',
  DISPUTE_WALLET_RECOVERY_DESCRIPTION:
    'Remboursement client apres litige Jokko',
  DISPUTE_WALLET_RECOVERY_CANCELLED_DESCRIPTION:
    'Remboursement non abouti : montant restitue',
  DISPUTE_WALLET_TRANSACTION_DESCRIPTION: 'Resolution de litige Jokko',
  LIVE_TRACKING_INVALID_ON_THE_WAY_STATUS:
    'La reservation doit etre payee et en attente de demarrage pour activer le suivi en route.',
  LIVE_TRACKING_ACTIVE_SESSION_REQUIRED:
    'Aucune session de suivi en cours nest disponible pour cette reservation.',
  LIVE_TRACKING_ANOTHER_TRIP_ACTIVE:
    'Vous avez déjà un trajet en cours. Vous ne pouvez pas en démarrer un autre avant de l’avoir terminé ou annulé.',
  LIVE_TRACKING_INVALID_LOCATION:
    'Les coordonnees GPS du suivi sont invalides.',
  MESSAGING_MESSAGE_CONTENT_REQUIRED:
    'Un message doit contenir un texte ou un media.',
  MESSAGING_PARTICIPANTS_REQUIRED:
    'Les participants de la conversation sont obligatoires.',
  USER_NOT_FOUND: 'Utilisateur introuvable',
  USER_ALREADY_EXISTS: ({ identifier }: { identifier: string }) =>
    `L'utilisateur avec ${identifier} existe deja`,
  USER_NOT_ACTIVE: 'Le compte utilisateur est desactive',
  USER_ALREADY_DEACTIVATED: 'Le compte utilisateur est deja desactive',
  INVALID_EMAIL: ({ email }: { email: string }) =>
    `L'email ${email} est invalide`,
  EMAIL_ALREADY_USED: ({ email }: { email: string }) =>
    `L'email ${email} est deja utilise`,
  INVALID_NAME: ({ name }: { name: string }) =>
    `Le nom "${name}" est trop court (minimum 2 caracteres)`,
  INVALID_ADDRESS: "L'adresse est trop longue (maximum 255 caracteres)",
  CANNOT_DELETE_ACTIVE_USER: 'Impossible de supprimer un utilisateur actif',

  // -- Paiements --
  PAYMENT_INVALID_AMOUNT: ({ reason }: { reason: string }) =>
    `Montant invalide : ${reason}`,
  PAYMENT_AMOUNT_NOT_NUMERIC: 'Valeur non numerique',
  PAYMENT_AMOUNT_NEGATIVE: 'Montant negatif non autorise',
  PAYMENT_AMOUNT_TOO_HIGH: 'Montant trop eleve',
  PAYMENT_AMOUNT_RESULT_NEGATIVE: 'Resultat negatif non autorise',
  PAYMENT_AMOUNT_DIVISION_BY_ZERO: 'Division par zero',
  PAYMENT_INVALID_REFERENCE: ({ reason }: { reason: string }) =>
    `Reference invalide : ${reason}`,
  PAYMENT_REFERENCE_LENGTH_INVALID: 'Longueur invalide (10-100 caracteres)',
  PAYMENT_REFERENCE_FORMAT_INVALID:
    'Caracteres non autorises (uniquement lettres, chiffres, tirets et underscores)',
  PAYMENT_INSUFFICIENT_FUNDS: ({
    requested,
    available,
  }: {
    requested: number;
    available: number;
  }) => `Fonds insuffisants. Demande: ${requested}, Disponible: ${available}`,
  PAYMENT_INVALID_METHOD: ({ method }: { method: string }) =>
    `Methode de paiement invalide : ${method}`,
  PAYMENT_ALREADY_PROCESSED: 'Ce paiement a deja ete traite',
  PAYMENT_IDEMPOTENCY_KEY_REQUIRED:
    "La cle d'idempotence est obligatoire pour initier un paiement.",
  PAYMENT_IDEMPOTENCY_CONFLICT:
    "Cette cle d'idempotence a deja ete utilisee avec une requete differente.",
  PAYMENT_IDEMPOTENCY_IN_PROGRESS:
    'Une demande de paiement identique est deja en cours de traitement.',
  PAYMENT_IN_PROGRESS:
    'Un paiement est deja en cours pour cette reservation. Terminez-le ou patientez avant de reessayer.',
  PAYMENT_CONCURRENT_UPDATE:
    'Ce paiement vient d etre modifie par une autre operation. Reessayez.',
  PAYMENT_AMOUNT_NOT_WHOLE_XOF:
    'Le montant doit etre un nombre entier de FCFA.',
  ESCROW_RELEASE_WINDOW_NOT_ELAPSED:
    'Le delai de contestation du client n est pas encore ecoule. Les fonds seront liberes automatiquement.',
  WITHDRAWAL_PROVIDER_NOT_CONFIGURED:
    'Les retraits ne sont pas encore disponibles : aucun operateur de versement n est configure.',
  ESCROW_ALREADY_RELEASED: 'Les fonds sous sequestre ont deja ete liberes',
  ESCROW_ALREADY_DISPUTED: 'Ces fonds sont deja en litige',
  ESCROW_RELEASE_PROFESSIONAL_ONLY:
    'Seul le client, le prestataire (apres le delai de contestation) ou un administrateur peut liberer les fonds.',
  ESCROW_RELEASE_REQUIRES_COMPLETED_RESERVATION:
    'Les fonds ne peuvent etre liberes qu apres une prestation terminee.',
  ESCROW_RELEASE_FORBIDDEN_DURING_DISPUTE:
    'Les fonds ne peuvent pas etre liberes pendant un litige.',
  WITHDRAWAL_TOO_SOON: ({ hoursRemaining }: { hoursRemaining: number }) =>
    `Impossible de retirer. Veuillez patienter ${hoursRemaining} heures.`,
  WITHDRAWAL_AMOUNT_TOO_LOW: ({
    minimum,
    requested,
  }: {
    minimum: number;
    requested: number;
  }) => `Montant trop faible. Minimum: ${minimum}, Demande: ${requested}`,
  WITHDRAWAL_AMOUNT_TOO_HIGH: ({
    maximum,
    requested,
  }: {
    maximum: number;
    requested: number;
  }) => `Montant trop eleve. Maximum: ${maximum}, Demande: ${requested}`,
  PAYMENT_NOT_FOUND: ({ paymentId }: { paymentId: string }) =>
    `Paiement introuvable: ${paymentId}`,
  ESCROW_NOT_FOUND: ({ paymentId }: { paymentId: string }) =>
    `Paiement sous sequestre introuvable: ${paymentId}`,
  PAYMENT_GATEWAY_ERROR: ({ details }: { details: string }) =>
    `Erreur du prestataire de paiement: ${details}`,
  PAYMENT_GATEWAY_UNKNOWN_ERROR: 'Erreur gateway inconnue',
  PAYMENT_FAILED_BY_PROVIDER: 'Paiement refuse par le prestataire',
  PAYMENT_INVALID_WEBHOOK_SIGNATURE: 'Signature webhook invalide',
  PAYMENT_WEBHOOK_REPLAY_IGNORED:
    'Ce webhook paiement a deja ete recu et ne sera pas rejoue.',
  // No identifier: callers pass account ids as often as payment ids.
  PAYMENT_UNAUTHORIZED_ACCESS: () => 'Acces non autorise a ce paiement.',
  WITHDRAWAL_NOT_FOUND: ({ withdrawalId }: { withdrawalId: string }) =>
    `Demande de retrait introuvable : ${withdrawalId}.`,
  WITHDRAWAL_ALREADY_PROCESSED: ({ status }: { status: string }) =>
    `Cette demande de retrait a deja ete traitee (statut : ${status}).`,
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
