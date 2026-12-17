export const VALIDATION_MESSAGE_CATALOG = {
  PHONE_REQUIRED: 'Le numéro de téléphone est obligatoire.',
  PHONE_FORMAT:
    'Le numéro de téléphone doit être un numéro sénégalais valide au format +221770000000.',
  LOGIN_IDENTIFIER_FORMAT:
    'Saisissez un numéro de téléphone sénégalais valide ou une adresse e-mail valide.',
  OTP_CODE_REQUIRED: 'Le code OTP est obligatoire.',
  OTP_CODE_LENGTH: 'Le code OTP doit contenir exactement 6 chiffres.',
  NAME_REQUIRED: 'Le nom est obligatoire.',
  NAME_MIN: 'Le nom doit contenir au moins 2 caractères.',
  NAME_MAX: 'Le nom ne doit pas dépasser 100 caractères.',
  EMAIL_INVALID: "L'adresse e-mail est invalide.",
  AVATAR_URL_INVALID: "L'URL de l'avatar est invalide.",
  AVATAR_URL_REQUIRED: "L'URL de l'avatar est obligatoire.",
  ADDRESS_INVALID: "L'adresse est invalide.",
  ADDRESS_MAX: "L'adresse ne doit pas dépasser 255 caractères.",
  HISTORY_LIMIT_MIN: 'La limite minimale est 1.',
  HISTORY_LIMIT_MAX:
    "Le nombre de résultats de l'historique ne doit pas dépasser 100.",
  HISTORY_LIMIT_INVALID:
    "Le nombre de résultats de l'historique doit être un nombre entier supérieur ou égal à 1.",
  BIO_MAX: 'La biographie ne doit pas dépasser 1 000 caractères.',
  COMPANY_NAME_MAX:
    "Le nom de l'entreprise ne doit pas dépasser 150 caractères.",
  CITY_MAX: 'La ville ne doit pas dépasser 100 caractères.',
  KYC_ID_CARD_URL_REQUIRED: "L'URL de la pièce d'identité est obligatoire.",
  KYC_ID_CARD_URL_INVALID: "L'URL de la pièce d'identité est invalide.",
  PROFESSIONALS_LIMIT_MIN:
    "Le nombre de résultats par page doit être d'au moins 1.",
  PROFESSIONALS_LIMIT_MAX:
    'Le nombre de résultats par page ne doit pas dépasser 50.',
  PROFESSIONALS_PAGE_INVALID:
    'Le numéro de page doit être un nombre entier supérieur ou égal à 1.',
  KYC_REJECT_REASON_REQUIRED: 'Le motif de rejet KYC est obligatoire.',
  KYC_REJECT_REASON_MIN:
    'Le motif de rejet KYC doit contenir au moins 10 caractères.',
  KYC_REJECT_REASON_MAX:
    'Le motif de rejet KYC ne doit pas dépasser 1 000 caractères.',
  CATEGORY_ID_REQUIRED: 'La catégorie est obligatoire.',
  CATEGORY_ID_FORMAT: "Le format de l'identifiant de catégorie est invalide.",
  CATEGORY_NAME_REQUIRED: 'Le nom de la catégorie est obligatoire.',
  CATEGORY_NAME_MIN:
    'Le nom de la catégorie doit contenir au moins 2 caractères.',
  CATEGORY_NAME_MAX:
    'Le nom de la catégorie ne doit pas dépasser 100 caractères.',
  CATEGORY_ICON_URL_INVALID: "L'URL de l'icône de catégorie est invalide.",
  CATEGORY_COMMISSION_RATE_INVALID:
    'Le taux de commission de la catégorie doit être un nombre décimal valide.',
  CATEGORY_COMMISSION_RATE_MIN:
    'Le taux de commission de la catégorie ne peut pas être négatif.',
  CATEGORY_COMMISSION_RATE_MAX:
    'Le taux de commission de la catégorie ne doit pas dépasser 100%.',
  SERVICE_NAME_REQUIRED: 'Le nom du service est obligatoire.',
  SERVICE_NAME_MAX: 'Le nom du service ne doit pas dépasser 200 caractères.',
  SERVICE_DESCRIPTION_REQUIRED: 'La description du service est obligatoire.',
  SERVICE_PRICE_INVALID: 'Le prix du service est invalide.',
  SERVICE_PRICE_MUST_BE_POSITIVE:
    'Le prix du service doit être un nombre positif.',
  SERVICE_PRICE_TYPE_INVALID: 'Le type de prix est invalide.',
  SERVICE_ID_REQUIRED: 'Le service est obligatoire.',
  SERVICE_ID_FORMAT: "Le format de l'identifiant du service est invalide.",
  PORTFOLIO_TITLE_REQUIRED: 'Le titre du portfolio est obligatoire.',
  PORTFOLIO_TITLE_MAX:
    'Le titre du portfolio ne doit pas dépasser 200 caractères.',
  PORTFOLIO_IMAGE_URL_REQUIRED: "L'URL de l'image est obligatoire.",
  PORTFOLIO_IMAGE_URL_INVALID: "L'URL de l'image est invalide.",
  DAY_OF_WEEK_INVALID:
    'Le jour de la semaine doit être un nombre entier compris entre 0 et 6.',
  DAY_OF_WEEK_MUST_BE_INTEGER:
    'Le jour de la semaine doit être un nombre entier.',
  START_TIME_REQUIRED: "L'heure de début est obligatoire.",
  END_TIME_REQUIRED: "L'heure de fin est obligatoire.",
  TIME_FORMAT_INVALID: "Le format d'heure doit être HH:mm.",
  PROFESSIONALS_UPDATE_EMPTY:
    'Au moins un champ doit être fourni pour la mise à jour.',
  PROFESSIONALS_REJECT_REASON_EMPTY: 'Le motif de rejet ne peut pas être vide.',
  RESERVATION_PROFESSIONAL_ID_REQUIRED: 'Le professionnel est obligatoire.',
  RESERVATION_PROFESSIONAL_ID_FORMAT:
    "Le format de l'identifiant du professionnel est invalide.",
  RESERVATION_NEGOTIATION_ID_REQUIRED: 'La négociation est obligatoire.',
  RESERVATION_NEGOTIATION_ID_FORMAT:
    "Le format de l'identifiant de négociation est invalide.",
  RESERVATION_DATE_REQUIRED: 'La date de réservation est obligatoire.',
  RESERVATION_DATE_INVALID:
    'La date de réservation doit respecter le format ISO 8601.',
  RESERVATION_ADDRESS_REQUIRED:
    "L'adresse client de réservation est obligatoire.",
  RESERVATION_ADDRESS_MAX:
    "L'adresse client de réservation ne doit pas dépasser 255 caractères.",
  RESERVATION_DURATION_REQUIRED: 'La durée de réservation est obligatoire.',
  RESERVATION_DURATION_INTEGER:
    'La durée de réservation doit être un nombre entier.',
  RESERVATION_DURATION_MIN:
    'La durée de réservation doit être d’au moins 5 minutes.',
  RESERVATION_DURATION_MAX:
    'La durée de réservation ne doit pas dépasser 1440 minutes.',
  RESERVATION_NOTES_MAX:
    'Les notes de réservation ne doivent pas dépasser 1 000 caractères.',
  NEGOTIATION_AMOUNT_INVALID: 'Le montant de négociation est invalide.',
  NEGOTIATION_AMOUNT_MIN:
    'Le montant de négociation doit être supérieur ou égal à 1 FCFA.',
  NEGOTIATION_AMOUNT_MAX:
    'Le montant de négociation ne doit pas dépasser 100 000 000 FCFA.',
  NEGOTIATION_MESSAGE_INVALID: 'Le message de négociation est invalide.',
  NEGOTIATION_MESSAGE_MAX:
    'Le message de négociation ne doit pas dépasser 1 000 caractères.',
  NEGOTIATION_REASON_INVALID:
    'Le motif de clôture de la négociation est invalide.',
  NEGOTIATION_REASON_MAX:
    'Le motif de clôture de la négociation ne doit pas dépasser 1 000 caractères.',
  NEGOTIATION_SCOPE_INVALID:
    'Le périmètre de consultation des négociations est invalide.',
  NEGOTIATION_STATUS_INVALID: 'Le statut de négociation est invalide.',
  NEGOTIATION_LIMIT_INVALID:
    'La limite des négociations doit être un nombre entier.',
  NEGOTIATION_LIMIT_MIN:
    'La limite des négociations doit être supérieure ou égale à 1.',
  NEGOTIATION_LIMIT_MAX: 'La limite des négociations ne doit pas dépasser 100.',
  NEGOTIATION_OFFSET_INVALID:
    'Le décalage de pagination des négociations doit être un nombre entier.',
  NEGOTIATION_OFFSET_MIN:
    'Le décalage de pagination des négociations ne peut pas être négatif.',
  MESSAGING_PROFESSIONAL_ID_FORMAT:
    "Le format de l'identifiant du professionnel est invalide.",
  MESSAGING_CLIENT_ID_FORMAT:
    "Le format de l'identifiant du client est invalide.",
  MESSAGING_RESERVATION_ID_REQUIRED:
    "L'identifiant de réservation est obligatoire pour la conversation.",
  MESSAGING_RESERVATION_ID_FORMAT:
    "Le format de l'identifiant de réservation est invalide.",
  MESSAGING_MESSAGE_CONTENT_INVALID: 'Le contenu du message est invalide.',
  MESSAGING_MESSAGE_CONTENT_MAX:
    'Le contenu du message ne doit pas dépasser 2 000 caractères.',
  MESSAGING_MEDIA_URL_INVALID: "L'URL du média du message est invalide.",
  MESSAGING_LIMIT_INVALID:
    'La limite des conversations doit être un nombre entier.',
  MESSAGING_LIMIT_MIN:
    'La limite des conversations doit être supérieure ou égale à 1.',
  MESSAGING_LIMIT_MAX: 'La limite des conversations ne doit pas dépasser 100.',
  MESSAGING_OFFSET_INVALID:
    'Le décalage de pagination des conversations doit être un nombre entier.',
  MESSAGING_OFFSET_MIN:
    'Le décalage de pagination des conversations ne peut pas être négatif.',
  RESERVATION_CANCEL_REASON_MAX:
    "Le motif d'annulation ne doit pas dépasser 1 000 caractères.",
  RESERVATION_PRICE_ADJUSTMENT_AMOUNT_INVALID:
    "Le montant proposé pour l'ajustement de prix est invalide.",
  RESERVATION_PRICE_ADJUSTMENT_AMOUNT_MIN:
    "Le montant proposé pour l'ajustement de prix doit être supérieur ou égal à 1 FCFA.",
  RESERVATION_PRICE_ADJUSTMENT_AMOUNT_MAX:
    "Le montant proposé pour l'ajustement de prix ne doit pas dépasser 100 000 000 FCFA.",
  RESERVATION_PRICE_ADJUSTMENT_REASON_MAX:
    "Le motif d'ajustement de prix ne doit pas dépasser 1 000 caractères.",
  RESERVATION_REVIEW_RATING_INVALID:
    'La note de réservation doit être un entier valide.',
  RESERVATION_REVIEW_RATING_MIN:
    'La note de réservation doit être au minimum de 1 sur 5.',
  RESERVATION_REVIEW_RATING_MAX:
    'La note de réservation doit être au maximum de 5 sur 5.',
  RESERVATION_REVIEW_MAX:
    "L'avis client ne doit pas dépasser 1 000 caractères.",
  LIVE_TRACKING_ACCURACY_INVALID:
    'La précision GPS doit être un nombre positif inférieur ou égal à 10 000 mètres.',
  LIVE_TRACKING_HEADING_INVALID:
    'L’orientation GPS doit être un entier compris entre 0 et 360 degrés.',
  LIVE_TRACKING_SPEED_INVALID:
    'La vitesse GPS doit être un nombre positif inférieur ou égal à 300 km/h.',
  LIVE_TRACKING_LOCATION_LABEL_MAX:
    'Le libellé de localisation ne doit pas dépasser 255 caractères.',
  RESERVATION_QUERY_DATE_INVALID:
    'La date fournie dans les filtres est invalide.',
  PASSWORD_REQUIRED: 'Le mot de passe est obligatoire.',
  PASSWORD_LENGTH: 'Le mot de passe doit contenir entre 8 et 64 caractères.',
  ID_TOKEN_REQUIRED: 'Le jeton Google est obligatoire.',
  ID_TOKEN_MIN: 'Le jeton Google est invalide.',
  REFRESH_TOKEN_REQUIRED: 'Le jeton de renouvellement est obligatoire.',
  REFRESH_TOKEN_MIN: 'Le jeton de renouvellement est invalide.',
  NON_WHITELISTED_FIELD:
    'La requête contient un champ qui n’est pas autorisé par le backend.',

  // -- Paiements --
  PAYMENT_BOOKING_ID_FORMAT:
    "Le format de l'identifiant de réservation est invalide.",
  PAYMENT_BOOKING_ID_REQUIRED:
    'La réservation est obligatoire pour le paiement.',
  PAYMENT_METHOD_REQUIRED: 'La méthode de paiement est obligatoire.',
  PAYMENT_METHOD_INVALID: 'La méthode de paiement est invalide.',
  PAYMENT_CALLBACK_URL_INVALID: "L'URL de retour est invalide.",
  PAYMENT_SUCCESS_URL_INVALID: "L'URL de succès est invalide.",
  PAYMENT_CANCEL_URL_INVALID: "L'URL d'annulation est invalide.",
  PAYMENT_STATUS_INVALID: 'Le statut de paiement est invalide.',
  WITHDRAWAL_AMOUNT_REQUIRED: 'Le montant du retrait est obligatoire.',
  WITHDRAWAL_AMOUNT_INVALID: 'Le montant du retrait est invalide.',
  WITHDRAWAL_AMOUNT_MIN: "Le montant minimum de retrait n'est pas atteint.",
  WITHDRAWAL_AMOUNT_MAX:
    'Le montant dépasse le plafond autorisé pour un retrait.',
  WITHDRAWAL_METHOD_REQUIRED: 'La méthode de retrait est obligatoire.',
  WITHDRAWAL_METHOD_INVALID: 'La méthode de retrait est invalide.',
  PAYMENT_REASON_MAX: 'Le motif ne doit pas dépasser 1 000 caractères.',

  // -- Notifications --
  NOTIFICATION_READ_INVALID:
    'Le filtre de lecture doit être un booléen valide.',
  NOTIFICATION_LIMIT_INVALID:
    'La limite des notifications doit être un nombre entier.',
  NOTIFICATION_LIMIT_MIN:
    'La limite des notifications doit être supérieure ou égale à 1.',
  NOTIFICATION_LIMIT_MAX:
    'La limite des notifications ne doit pas dépasser 100.',
  NOTIFICATION_OFFSET_INVALID:
    'Le décalage de pagination des notifications doit être un nombre entier.',
  NOTIFICATION_OFFSET_MIN:
    'Le décalage de pagination des notifications ne peut pas être négatif.',
  NOTIFICATION_FCM_TOKEN_REQUIRED:
    'Le jeton de notification mobile est obligatoire.',
  NOTIFICATION_FCM_TOKEN_INVALID:
    'Le jeton de notification mobile est invalide.',
  NOTIFICATION_FCM_TOKEN_TOO_LONG:
    'Le jeton de notification mobile ne doit pas dépasser 500 caractères.',
  NOTIFICATION_BROADCAST_TITLE_REQUIRED:
    'Le titre de la notification administrative est obligatoire.',
  NOTIFICATION_BROADCAST_TITLE_MAX:
    'Le titre de la notification administrative ne doit pas dépasser 200 caractères.',
  NOTIFICATION_BROADCAST_BODY_REQUIRED:
    'Le contenu de la notification administrative est obligatoire.',
  NOTIFICATION_BROADCAST_BODY_MAX:
    'Le contenu de la notification administrative ne doit pas dépasser 2 000 caractères.',
  NOTIFICATION_BROADCAST_TARGET_REQUIRED:
    'La cible de diffusion administrative est obligatoire.',
  NOTIFICATION_BROADCAST_TARGET_INVALID:
    'La cible de diffusion administrative est invalide.',

  // -- Search --
  SEARCH_LATITUDE_INVALID:
    'La latitude doit être un nombre décimal compris entre -90 et 90.',
  SEARCH_LONGITUDE_INVALID:
    'La longitude doit être un nombre décimal compris entre -180 et 180.',
  SEARCH_RADIUS_INVALID:
    'Le rayon de recherche doit être un nombre positif inférieur ou égal à 100.',
  SEARCH_PAGE_INVALID:
    'Le numéro de page doit être un nombre entier supérieur ou égal à 1.',
  SEARCH_LIMIT_MIN:
    'Le nombre de résultats de recherche doit être d’au moins 1.',
  SEARCH_LIMIT_MAX:
    'Le nombre de résultats de recherche ne doit pas dépasser 50.',
  SEARCH_QUERY_MAX:
    'Le texte de recherche ne doit pas dépasser 150 caractères.',
  SEARCH_CATEGORY_ID_FORMAT:
    "Le format de l'identifiant de catégorie de recherche est invalide.",
  ADMIN_USER_LIMIT_INVALID:
    'La limite du nombre d’utilisateurs dans l’administration doit être un nombre entier.',
  ADMIN_USER_LIMIT_MIN:
    'La limite du nombre d’utilisateurs dans l’administration doit être supérieure ou égale à 1.',
  ADMIN_USER_LIMIT_MAX:
    'La limite du nombre d’utilisateurs dans l’administration ne doit pas dépasser 100.',
  ADMIN_USER_OFFSET_INVALID:
    'Le décalage de pagination des utilisateurs dans l’administration doit être un nombre entier.',
  ADMIN_USER_OFFSET_MIN:
    'Le décalage de pagination des utilisateurs dans l’administration ne peut pas être négatif.',
  ADMIN_USER_ROLE_INVALID: 'Le filtre par rôle est invalide.',
  ADMIN_USER_STATUS_INVALID: 'Le filtre par état du compte est invalide.',
  ADMIN_USER_SEARCH_MAX:
    'Le texte recherché pour filtrer les utilisateurs ne doit pas dépasser 100 caractères.',
} as const;

export type ValidationMessageKey = keyof typeof VALIDATION_MESSAGE_CATALOG;

export const VALIDATION_MESSAGES = Object.freeze(
  Object.keys(VALIDATION_MESSAGE_CATALOG).reduce(
    (accumulator, key) => ({
      ...accumulator,
      [key]: VALIDATION_MESSAGE_CATALOG[key as ValidationMessageKey],
    }),
    {} as Record<ValidationMessageKey, string>,
  ),
) as Record<ValidationMessageKey, string>;

export function resolveValidationMessage(message: string): string {
  if (message in VALIDATION_MESSAGE_CATALOG) {
    return VALIDATION_MESSAGE_CATALOG[message as ValidationMessageKey];
  }

  return message;
}
