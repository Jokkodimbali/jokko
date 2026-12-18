export const ENV_MESSAGES = {
  INVALID_PORT: (value: string) =>
    `Variable d’environnement invalide : PORT=${value}. Le port doit être un nombre positif.`,
  INVALID_SECRET_MIN_LENGTH: (name: string) =>
    `Variable d’environnement invalide : ${name} doit contenir au moins 16 caractères.`,
  INVALID_PRODUCTION_SECRET_MIN_LENGTH: (name: string) =>
    `Variable d’environnement invalide : ${name} doit contenir au moins 32 caractères en production.`,
  INVALID_SECRET_PLACEHOLDER: (name: string) =>
    `Variable d’environnement invalide : ${name} doit être une valeur secrète réelle, et non un exemple ou un texte explicatif.`,
  INVALID_NODE_ENV: (value: string) =>
    `Variable d’environnement invalide : NODE_ENV=${value}.`,
  INVALID_DATABASE_URL:
    'Variable d’environnement invalide : DATABASE_URL doit commencer par « postgresql:// ».',
  PRODUCTION_CORS_ORIGINS_REQUIRED:
    'Variable d’environnement invalide : CORS_ORIGINS est obligatoire en production.',
  PRODUCTION_PAYMENT_WEBHOOK_SECRET_REQUIRED:
    'Variable d’environnement invalide : PAYMENT_WEBHOOK_SECRET est obligatoire lorsque PAYMENT_GATEWAY_MODE=external en production.',
} as const;

export const TECHNICAL_MESSAGES = {
  INVALID_PHONE_NUMBER_CODE: 'INVALID_PHONE_NUMBER',
  DATABASE_HEALTH_TIMEOUT:
    'Le délai de vérification de la base de données est dépassé.',
  RESERVATION_EMAIL_PROVIDER_NOT_CONFIGURED:
    'Le fournisseur d’e-mails n’est pas configuré. L’envoi de l’e-mail de réservation est ignoré.',
  RESERVATION_EMAIL_PROVIDER_CONFIGURATION_MISSING:
    'Le fournisseur d’e-mails n’est pas configuré.',
  RESERVATION_EMAIL_FAILED: (error: string) =>
    `Échec de l’envoi de l’e-mail de réservation : ${error}`,
  RESERVATION_SMS_PROVIDER_NOT_CONFIGURED:
    'Twilio n’est pas configuré. L’envoi du SMS de réservation est ignoré.',
  RESERVATION_SMS_PROVIDER_CONFIGURATION_MISSING:
    'Le fournisseur Twilio n’est pas configuré.',
  RESERVATION_SMS_FAILED: (error: string) =>
    `Échec de l’envoi du SMS de réservation : ${error}`,
  NOTIFICATION_FCM_PROVIDER_CONFIGURATION_MISSING:
    'Le fournisseur Firebase Cloud Messaging n’est pas configuré.',
  NOTIFICATION_FCM_TOKEN_MISSING:
    'Le jeton d’accès Firebase Cloud Messaging est manquant.',
  NOTIFICATION_FCM_FAILED: (error: string) =>
    `Échec de l’envoi de la notification Firebase Cloud Messaging : ${error}`,
  NOTIFICATION_PUSH_DELIVERY_SKIPPED: (reason: string) =>
    `Envoi de la notification push ignoré : ${reason}`,
  OUTBOX_EVENT_PERSIST_FAILED: (eventName: string, error: string) =>
    `Échec de l’enregistrement de l’événement ${eventName} dans la file d’attente : ${error}`,
  AUDIT_LOG_WRITE_FAILED: (error: string) =>
    `Échec de l’écriture du journal d’audit : ${error}`,
  SEED_DATABASE_URL_MISSING: 'La variable DATABASE_URL n’est pas définie.',
  SEED_CATEGORY_NOT_FOUND: 'Catégorie introuvable.',
  SEED_SUCCESS:
    'Initialisation terminée : utilisateurs, profils, services et réservation créés.',
} as const;
