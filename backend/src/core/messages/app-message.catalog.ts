import type { HttpStatus } from '@nestjs/common';
import { HTTP_STATUS_CODES } from '../http/http-status-codes';

export type AppMessageDefinition = {
  code: string;
  httpStatus: HttpStatus;
  message: string;
};

export const APP_MESSAGES_BY_MODULE = {
  validation: {
    VALIDATION_REQUEST_INVALID: {
      code: 'VALIDATION_REQUEST_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Les données envoyées sont invalides.',
    },
  },
  auth: {
    AUTH_OTP_SENT: {
      code: 'AUTH_OTP_SENT',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Code OTP envoyé avec succès.',
    },
    AUTH_PHONE_ALREADY_USED: {
      code: 'AUTH_PHONE_ALREADY_USED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Ce numéro de téléphone est déjà utilisé.',
    },
    AUTH_EMAIL_ALREADY_USED: {
      code: 'AUTH_EMAIL_ALREADY_USED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Cette adresse e-mail est déjà utilisée.',
    },
    AUTH_INVALID_CREDENTIALS: {
      code: 'AUTH_INVALID_CREDENTIALS',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.UNAUTHORIZED,
      message: 'Les identifiants sont invalides.',
    },
    AUTH_REFRESH_TOKEN_INVALID: {
      code: 'AUTH_REFRESH_TOKEN_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.UNAUTHORIZED,
      message: 'Le jeton de renouvellement est invalide ou expiré.',
    },
    AUTH_GOOGLE_NOT_CONFIGURED: {
      code: 'AUTH_GOOGLE_NOT_CONFIGURED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.UNAUTHORIZED,
      message: "La connexion Google n'est pas configurée.",
    },
    AUTH_GOOGLE_ACCOUNT_INVALID: {
      code: 'AUTH_GOOGLE_ACCOUNT_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.UNAUTHORIZED,
      message: 'Le compte Google est invalide.',
    },
    AUTH_GOOGLE_ACCOUNT_NOT_LINKED: {
      code: 'AUTH_GOOGLE_ACCOUNT_NOT_LINKED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.UNAUTHORIZED,
      message:
        'Aucun compte n’est lié à Google. Inscrivez-vous avec un code OTP, puis associez votre compte Google.',
    },
    AUTH_APPLE_NOT_CONFIGURED: {
      code: 'AUTH_APPLE_NOT_CONFIGURED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.UNAUTHORIZED,
      message: "La connexion Apple n'est pas configurée.",
    },
    AUTH_APPLE_ACCOUNT_INVALID: {
      code: 'AUTH_APPLE_ACCOUNT_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.UNAUTHORIZED,
      message: 'Le compte Apple est invalide.',
    },
    AUTH_LOGOUT_SUCCESS: {
      code: 'AUTH_LOGOUT_SUCCESS',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Déconnexion effectuée avec succès.',
    },
    AUTH_USER_NOT_FOUND: {
      code: 'AUTH_USER_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Utilisateur introuvable.',
    },
    AUTH_TOKEN_MISSING: {
      code: 'AUTH_TOKEN_MISSING',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.UNAUTHORIZED,
      message: "Le jeton d'authentification est manquant.",
    },
    AUTH_TOKEN_INVALID: {
      code: 'AUTH_TOKEN_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.UNAUTHORIZED,
      message: "Le jeton d'authentification est invalide.",
    },
    AUTH_FORBIDDEN: {
      code: 'AUTH_FORBIDDEN',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message:
        "Vous n'avez pas les droits nécessaires pour accéder à cette ressource.",
    },
    AUTH_OTP_INVALID_OR_EXPIRED: {
      code: 'AUTH_OTP_INVALID_OR_EXPIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.UNAUTHORIZED,
      message: 'Le code OTP est invalide ou expiré.',
    },
    AUTH_OTP_TOO_MANY_REQUESTS: {
      code: 'AUTH_OTP_TOO_MANY_REQUESTS',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.TOO_MANY_REQUESTS,
      message: 'Trop de tentatives OTP. Réessayez plus tard.',
    },
    AUTH_OTP_RESEND_TOO_EARLY: {
      code: 'AUTH_OTP_RESEND_TOO_EARLY',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.TOO_MANY_REQUESTS,
      message: 'Veuillez patienter avant de demander un nouveau code OTP.',
    },
    AUTH_PHONE_INVALID: {
      code: 'AUTH_PHONE_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Le numéro de téléphone est invalide.',
    },
    AUTH_LOGIN_TOO_MANY_ATTEMPTS: {
      code: 'AUTH_LOGIN_TOO_MANY_ATTEMPTS',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.TOO_MANY_REQUESTS,
      message: 'Trop de tentatives de connexion. Réessayez dans 15 minutes.',
    },
    AUTH_CATEGORY_REQUIRED: {
      code: 'AUTH_CATEGORY_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Choisissez au moins une catégorie d’activité.',
    },
    AUTH_CATEGORY_INVALID: {
      code: 'AUTH_CATEGORY_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message:
        'La catégorie choisie n’est plus disponible pour ce type de compte.',
    },
    AUTH_ACCOUNT_INACTIVE: {
      code: 'AUTH_ACCOUNT_INACTIVE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message: 'Ce compte est bloqué ou désactivé par un administrateur.',
    },
  },
  users: {
    USERS_USER_NOT_FOUND: {
      code: 'USERS_USER_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Utilisateur introuvable.',
    },
    USERS_UPDATE_EMPTY: {
      code: 'USERS_UPDATE_EMPTY',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Aucune donnée à mettre à jour.',
    },
    USERS_EMAIL_ALREADY_USED: {
      code: 'USERS_EMAIL_ALREADY_USED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Cette adresse e-mail est déjà utilisée.',
    },
    USERS_PROFILE_UPDATED: {
      code: 'USERS_PROFILE_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Profil mis à jour avec succès.',
    },
    USERS_PASSWORD_UPDATED: {
      code: 'USERS_PASSWORD_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Mot de passe mis à jour avec succès.',
    },
    USERS_MEDICAL_PROFILE_RETRIEVED: {
      code: 'USERS_MEDICAL_PROFILE_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Fiche médicale récupérée avec succès.',
    },
    USERS_MEDICAL_PROFILE_UPDATED: {
      code: 'USERS_MEDICAL_PROFILE_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Fiche médicale mise à jour avec succès.',
    },
    USERS_MEDICAL_TREATMENT_CREATED: {
      code: 'USERS_MEDICAL_TREATMENT_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Traitement médical ajouté avec succès.',
    },
    USERS_MEDICAL_TREATMENT_UPDATED: {
      code: 'USERS_MEDICAL_TREATMENT_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Traitement médical mis à jour avec succès.',
    },
    USERS_MEDICAL_TREATMENT_DELETED: {
      code: 'USERS_MEDICAL_TREATMENT_DELETED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Traitement médical supprimé avec succès.',
    },
    USERS_MEDICAL_TREATMENT_NOT_FOUND: {
      code: 'USERS_MEDICAL_TREATMENT_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Traitement médical introuvable.',
    },
    USERS_PROFESSIONAL_CREDENTIAL_UPLOADED: {
      code: 'USERS_PROFESSIONAL_CREDENTIAL_UPLOADED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Document professionnel ajouté avec succès.',
    },
    USERS_PROFESSIONAL_CREDENTIAL_DELETED: {
      code: 'USERS_PROFESSIONAL_CREDENTIAL_DELETED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Document professionnel supprimé avec succès.',
    },
    USERS_PROFESSIONAL_CREDENTIAL_NOT_FOUND: {
      code: 'USERS_PROFESSIONAL_CREDENTIAL_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Document professionnel introuvable.',
    },
    USERS_PROFESSIONAL_PROFILE_REQUIRED: {
      code: 'USERS_PROFESSIONAL_PROFILE_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message: 'Seuls les prestataires et médecins peuvent gérer ce profil.',
    },
    USERS_MEDICAL_CREDENTIAL_REQUIRED: {
      code: 'USERS_MEDICAL_CREDENTIAL_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message: 'Seuls les médecins peuvent ajouter ce document.',
    },
    USERS_PROFESSIONAL_PROFILE_NOT_FOUND: {
      code: 'USERS_PROFESSIONAL_PROFILE_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Profil professionnel introuvable.',
    },
    USERS_PROFESSIONAL_EXPERTISE_ADDED: {
      code: 'USERS_PROFESSIONAL_EXPERTISE_ADDED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Expertise ajoutée avec succès.',
    },
    USERS_PROFESSIONAL_EXPERTISE_REMOVED: {
      code: 'USERS_PROFESSIONAL_EXPERTISE_REMOVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Expertise retirée avec succès.',
    },
    USERS_PROFESSIONAL_ABOUT_UPDATED: {
      code: 'USERS_PROFESSIONAL_ABOUT_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Présentation professionnelle mise à jour avec succès.',
    },
    USERS_AVATAR_UPDATED: {
      code: 'USERS_AVATAR_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Photo de profil mise à jour avec succès.',
    },
    USERS_ACCOUNT_ANONYMIZED: {
      code: 'USERS_ACCOUNT_ANONYMIZED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Compte anonymisé avec succès.',
    },
    USERS_ACCOUNT_DELETION_BLOCKED: {
      code: 'USERS_ACCOUNT_DELETION_BLOCKED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Suppression impossible : une réservation est en cours, un solde reste à retirer ou un retrait est en attente.',
    },
    USERS_ACCOUNT_DELETION_ADMIN_FORBIDDEN: {
      code: 'USERS_ACCOUNT_DELETION_ADMIN_FORBIDDEN',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message:
        "Un compte administrateur ne peut pas être supprimé depuis l'application.",
    },
    USERS_ADMIN_CANNOT_BLOCK_SELF: {
      code: 'USERS_ADMIN_CANNOT_BLOCK_SELF',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message: 'Vous ne pouvez pas bloquer votre propre compte.',
    },
    USERS_ADMIN_CANNOT_BLOCK_ADMIN: {
      code: 'USERS_ADMIN_CANNOT_BLOCK_ADMIN',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message: 'Un compte administrateur ne peut pas être bloqué.',
    },
    USERS_ADMIN_FORBIDDEN_ROLE: {
      code: 'USERS_ADMIN_FORBIDDEN_ROLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message: 'Seuls les administrateurs peuvent effectuer cette action.',
    },
    USERS_LISTED: {
      code: 'USERS_LISTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Utilisateurs récupérés avec succès.',
    },
    USERS_HISTORY_RETRIEVED: {
      code: 'USERS_HISTORY_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: "Historique de l'utilisateur récupéré avec succès.",
    },
    USERS_BLOCKED: {
      code: 'USERS_BLOCKED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Utilisateur bloqué avec succès.',
    },
    USERS_UNBLOCKED: {
      code: 'USERS_UNBLOCKED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Utilisateur débloqué avec succès.',
    },
  },
  professionals: {
    PROFESSIONALS_FORBIDDEN_ROLE: {
      code: 'PROFESSIONALS_FORBIDDEN_ROLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message:
        'Seuls les comptes professionnels peuvent effectuer cette action.',
    },
    PROFESSIONALS_ADMIN_FORBIDDEN_ROLE: {
      code: 'PROFESSIONALS_ADMIN_FORBIDDEN_ROLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message: 'Seuls les administrateurs peuvent effectuer cette action.',
    },
    PROFESSIONALS_PROFILE_CREATED: {
      code: 'PROFESSIONALS_PROFILE_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Profil professionnel créé avec succès.',
    },
    PROFESSIONALS_PROFILE_ALREADY_EXISTS: {
      code: 'PROFESSIONALS_PROFILE_ALREADY_EXISTS',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Un profil professionnel existe déjà pour ce compte.',
    },
    PROFESSIONALS_PROFILE_NOT_FOUND: {
      code: 'PROFESSIONALS_PROFILE_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Profil professionnel introuvable.',
    },
    PROFESSIONALS_KYC_SUBMITTED: {
      code: 'PROFESSIONALS_KYC_SUBMITTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Document KYC soumis avec succès.',
    },
    PROFESSIONALS_PROFILE_UPDATED: {
      code: 'PROFESSIONALS_PROFILE_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Profil professionnel mis à jour avec succès.',
    },
    PROFESSIONALS_KYC_APPROVED: {
      code: 'PROFESSIONALS_KYC_APPROVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Dossier KYC approuvé avec succès.',
    },
    PROFESSIONALS_KYC_REJECTED: {
      code: 'PROFESSIONALS_KYC_REJECTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'KYC rejeté avec succès.',
    },
    PROFESSIONALS_KYC_NOT_VERIFIED: {
      code: 'PROFESSIONALS_KYC_NOT_VERIFIED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message:
        'Votre profil KYC doit être vérifié pour effectuer cette action.',
    },
    PROFESSIONALS_KYC_ALREADY_VERIFIED: {
      code: 'PROFESSIONALS_KYC_ALREADY_VERIFIED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Votre profil est déjà vérifié : les pièces ne peuvent plus être remplacées.',
    },
    PROFESSIONALS_KYC_INVALID_STATE: {
      code: 'PROFESSIONALS_KYC_INVALID_STATE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Ce dossier KYC ne peut pas passer dans cet état.',
    },
    PROFESSIONALS_KYC_DOCUMENTS_MISSING: {
      code: 'PROFESSIONALS_KYC_DOCUMENTS_MISSING',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Aucune pièce d’identité n’a été soumise pour ce dossier.',
    },
    PROFESSIONALS_KYC_URL_NOT_ALLOWED: {
      code: 'PROFESSIONALS_KYC_URL_NOT_ALLOWED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message:
        'La pièce d’identité doit être téléversée sur la plateforme avant d’être soumise.',
    },
    PROFESSIONALS_CATEGORY_NOT_FOUND: {
      code: 'PROFESSIONALS_CATEGORY_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Catégorie introuvable.',
    },
    PROFESSIONALS_SERVICE_NOT_FOUND: {
      code: 'PROFESSIONALS_SERVICE_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Service introuvable.',
    },
    PROFESSIONALS_SERVICE_CREATED: {
      code: 'PROFESSIONALS_SERVICE_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Service créé avec succès.',
    },
    PROFESSIONALS_SERVICE_UPDATED: {
      code: 'PROFESSIONALS_SERVICE_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Service mis à jour avec succès.',
    },
    PROFESSIONALS_SERVICE_DISABLED: {
      code: 'PROFESSIONALS_SERVICE_DISABLED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Service désactivé avec succès.',
    },
    PROFESSIONALS_PORTFOLIO_ITEM_CREATED: {
      code: 'PROFESSIONALS_PORTFOLIO_ITEM_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Élément du portfolio ajouté avec succès.',
    },
    PROFESSIONALS_PORTFOLIO_ITEM_DELETED: {
      code: 'PROFESSIONALS_PORTFOLIO_ITEM_DELETED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Élément du portfolio supprimé avec succès.',
    },
    PROFESSIONALS_PORTFOLIO_ITEM_NOT_FOUND: {
      code: 'PROFESSIONALS_PORTFOLIO_ITEM_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Élément portfolio introuvable.',
    },
    PROFESSIONALS_AVAILABILITY_CREATED: {
      code: 'PROFESSIONALS_AVAILABILITY_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Disponibilité ajoutée avec succès.',
    },
    PROFESSIONALS_AVAILABILITY_DISABLED: {
      code: 'PROFESSIONALS_AVAILABILITY_DISABLED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Disponibilité désactivée avec succès.',
    },
    PROFESSIONALS_AVAILABILITY_UPDATED: {
      code: 'PROFESSIONALS_AVAILABILITY_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Disponibilité modifiée avec succès.',
    },
    PROFESSIONALS_UPDATE_EMPTY: {
      code: 'PROFESSIONALS_UPDATE_EMPTY',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Au moins un champ doit être fourni pour la mise à jour.',
    },
    PROFESSIONALS_REJECT_REASON_EMPTY: {
      code: 'PROFESSIONALS_REJECT_REASON_EMPTY',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Le motif de rejet ne peut pas être vide.',
    },
    PROFESSIONALS_AVAILABILITY_OVERLAP: {
      code: 'PROFESSIONALS_AVAILABILITY_OVERLAP',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Cette plage horaire chevauche une disponibilité existante ce jour-là.',
    },
    PROFESSIONALS_AVAILABILITY_NOT_FOUND: {
      code: 'PROFESSIONALS_AVAILABILITY_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Disponibilité introuvable.',
    },
  },
  categories: {
    CATEGORIES_ADMIN_FORBIDDEN_ROLE: {
      code: 'CATEGORIES_ADMIN_FORBIDDEN_ROLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message: 'Seuls les administrateurs peuvent effectuer cette action.',
    },
    CATEGORIES_CATEGORY_NOT_FOUND: {
      code: 'CATEGORIES_CATEGORY_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Catégorie introuvable.',
    },
    CATEGORIES_NAME_ALREADY_USED: {
      code: 'CATEGORIES_NAME_ALREADY_USED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Une catégorie avec ce nom existe déjà.',
    },
    CATEGORIES_CATEGORY_CREATED: {
      code: 'CATEGORIES_CATEGORY_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Catégorie créée avec succès.',
    },
    CATEGORIES_CATEGORY_UPDATED: {
      code: 'CATEGORIES_CATEGORY_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Catégorie mise à jour avec succès.',
    },
    CATEGORIES_CATEGORY_DISABLED: {
      code: 'CATEGORIES_CATEGORY_DISABLED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Catégorie désactivée avec succès.',
    },
    CATEGORIES_CATEGORY_ACTIVATED: {
      code: 'CATEGORIES_CATEGORY_ACTIVATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Catégorie activée avec succès.',
    },
    CATEGORIES_COMMISSION_RATE_INVALID: {
      code: 'CATEGORIES_COMMISSION_RATE_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Le taux de commission de la catégorie est invalide.',
    },
    CATEGORIES_UPDATE_EMPTY: {
      code: 'CATEGORIES_UPDATE_EMPTY',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Au moins un champ doit être fourni pour la mise à jour.',
    },
    ADMIN_SERVICE_STRUCTURE_RETRIEVED: {
      code: 'ADMIN_SERVICE_STRUCTURE_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Structure des services récupérée avec succès.',
    },
    ADMIN_CATEGORIES_BULK_CREATED: {
      code: 'ADMIN_CATEGORIES_BULK_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Catégories importées avec succès.',
    },
    ADMIN_SERVICE_SUBCATEGORY_CREATED: {
      code: 'ADMIN_SERVICE_SUBCATEGORY_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Sous-catégorie créée avec succès.',
    },
    ADMIN_SERVICE_SUBCATEGORIES_CREATED: {
      code: 'ADMIN_SERVICE_SUBCATEGORIES_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Sous-catégories importées avec succès.',
    },
    ADMIN_SERVICE_SUBCATEGORIES_ASSIGNED: {
      code: 'ADMIN_SERVICE_SUBCATEGORIES_ASSIGNED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Sous-catégories affectées avec succès.',
    },
    ADMIN_SERVICE_IMAGE_UPLOADED: {
      code: 'ADMIN_SERVICE_IMAGE_UPLOADED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Image de catégorie importée avec succès.',
    },
    ADMIN_SERVICE_SUBCATEGORY_NOT_FOUND: {
      code: 'ADMIN_SERVICE_SUBCATEGORY_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Sous-catégorie introuvable.',
    },
    ADMIN_SERVICE_CATEGORY_DELETED: {
      code: 'ADMIN_SERVICE_CATEGORY_DELETED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Catégorie supprimée définitivement avec succès.',
    },
    ADMIN_SERVICE_CATEGORY_NOT_EMPTY: {
      code: 'ADMIN_SERVICE_CATEGORY_NOT_EMPTY',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Cette catégorie contient encore des services ou des sous-catégories affectées.',
    },
    ADMIN_SERVICE_SUBCATEGORY_DELETED: {
      code: 'ADMIN_SERVICE_SUBCATEGORY_DELETED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Sous-catégorie supprimée définitivement avec succès.',
    },
    ADMIN_SERVICE_SUBCATEGORY_IN_USE: {
      code: 'ADMIN_SERVICE_SUBCATEGORY_IN_USE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Cette sous-catégorie est encore affectée à une ou plusieurs catégories.',
    },
    ADMIN_SERVICE_SUBCATEGORY_ALREADY_ASSIGNED: {
      code: 'ADMIN_SERVICE_SUBCATEGORY_ALREADY_ASSIGNED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Une ou plusieurs sous-catégories sélectionnées sont déjà affectées à une autre catégorie.',
    },
  },
  search: {
    SEARCH_RESULTS_RETRIEVED: {
      code: 'SEARCH_RESULTS_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Résultats de recherche récupérés avec succès.',
    },
    SEARCH_COORDINATES_PAIR_REQUIRED: {
      code: 'SEARCH_COORDINATES_PAIR_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message:
        'La latitude et la longitude doivent être fournies ensemble pour une recherche par localisation.',
    },
  },
  negotiations: {
    NEGOTIATIONS_CLIENT_ROLE_REQUIRED: {
      code: 'NEGOTIATIONS_CLIENT_ROLE_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message:
        'Seuls les clients peuvent commencer ou annuler une négociation de prix.',
    },
    NEGOTIATIONS_PROFESSIONAL_ROLE_REQUIRED: {
      code: 'NEGOTIATIONS_PROFESSIONAL_ROLE_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message:
        'Seuls les prestataires peuvent répondre à cette action de négociation.',
    },
    NEGOTIATIONS_NOT_FOUND: {
      code: 'NEGOTIATIONS_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Négociation introuvable.',
    },
    NEGOTIATIONS_UNAUTHORIZED: {
      code: 'NEGOTIATIONS_UNAUTHORIZED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message: 'Vous n’êtes pas autorisé à accéder à cette négociation.',
    },
    NEGOTIATIONS_SERVICE_NOT_NEGOTIABLE: {
      code: 'NEGOTIATIONS_SERVICE_NOT_NEGOTIABLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Ce service ne permet pas la négociation de prix.',
    },
    NEGOTIATIONS_DATE_IN_PAST: {
      code: 'NEGOTIATIONS_DATE_IN_PAST',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'La date proposée est déjà passée. Choisissez un autre créneau.',
    },
    NEGOTIATIONS_ALREADY_ACTIVE: {
      code: 'NEGOTIATIONS_ALREADY_ACTIVE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Une négociation active existe déjà pour ce service et ce client.',
    },
    NEGOTIATIONS_SELF_NEGOTIATION_FORBIDDEN: {
      code: 'NEGOTIATIONS_SELF_NEGOTIATION_FORBIDDEN',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Un prestataire ne peut pas négocier son propre service en tant que client.',
    },
    NEGOTIATIONS_WRONG_TURN: {
      code: 'NEGOTIATIONS_WRONG_TURN',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Cette action ne correspond pas au tour actuel de la négociation.',
    },
    NEGOTIATIONS_ALREADY_CLOSED: {
      code: 'NEGOTIATIONS_ALREADY_CLOSED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Cette négociation est déjà clôturée.',
    },
    NEGOTIATIONS_ACCEPTED_REQUIRED: {
      code: 'NEGOTIATIONS_ACCEPTED_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'La négociation doit être acceptée avant de créer une réservation.',
    },
    NEGOTIATIONS_ALREADY_CONVERTED: {
      code: 'NEGOTIATIONS_ALREADY_CONVERTED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Cette négociation a déjà été convertie en réservation.',
    },
    NEGOTIATIONS_AMOUNT_INVALID: {
      code: 'NEGOTIATIONS_AMOUNT_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Le montant proposé est invalide.',
    },
    NEGOTIATIONS_CREATED: {
      code: 'NEGOTIATIONS_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Négociation créée avec succès.',
    },
    NEGOTIATIONS_COUNTERED: {
      code: 'NEGOTIATIONS_COUNTERED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Contre-proposition enregistrée avec succès.',
    },
    NEGOTIATIONS_ACCEPTED: {
      code: 'NEGOTIATIONS_ACCEPTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Négociation acceptée avec succès.',
    },
    NEGOTIATIONS_REJECTED: {
      code: 'NEGOTIATIONS_REJECTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Négociation rejetée avec succès.',
    },
    NEGOTIATIONS_CANCELLED: {
      code: 'NEGOTIATIONS_CANCELLED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Négociation annulée avec succès.',
    },
  },
  messaging: {
    MESSAGING_CONVERSATION_CREATED: {
      code: 'MESSAGING_CONVERSATION_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Conversation créée avec succès.',
    },
    MESSAGING_MESSAGES_RETRIEVED: {
      code: 'MESSAGING_MESSAGES_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Messages récupérés avec succès.',
    },
    MESSAGING_MEDIA_URL_FORBIDDEN: {
      code: 'MESSAGING_MEDIA_URL_FORBIDDEN',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'La pièce jointe doit être envoyée depuis Jokko.',
    },
    MESSAGING_MESSAGE_SENT: {
      code: 'MESSAGING_MESSAGE_SENT',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Message envoyé avec succès.',
    },
    MESSAGING_NOT_FOUND: {
      code: 'MESSAGING_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Conversation introuvable.',
    },
    MESSAGING_UNAUTHORIZED: {
      code: 'MESSAGING_UNAUTHORIZED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message: 'Vous n’êtes pas autorisé à accéder à cette conversation.',
    },
    MESSAGING_PROFESSIONAL_NOT_FOUND: {
      code: 'MESSAGING_PROFESSIONAL_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Professionnel introuvable pour cette conversation.',
    },
    MESSAGING_CLIENT_NOT_FOUND: {
      code: 'MESSAGING_CLIENT_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Client introuvable pour cette conversation.',
    },
    MESSAGING_RESERVATION_NOT_FOUND: {
      code: 'MESSAGING_RESERVATION_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Réservation introuvable pour cette conversation.',
    },
    MESSAGING_RESERVATION_REQUIRED: {
      code: 'MESSAGING_RESERVATION_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Une réservation est obligatoire pour ouvrir une conversation.',
    },
    MESSAGING_RESERVATION_PARTICIPANTS_MISMATCH: {
      code: 'MESSAGING_RESERVATION_PARTICIPANTS_MISMATCH',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'La réservation ne correspond pas aux participants de cette conversation.',
    },
    MESSAGING_SELF_CONVERSATION_FORBIDDEN: {
      code: 'MESSAGING_SELF_CONVERSATION_FORBIDDEN',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Impossible de créer une conversation avec soi-même sur la plateforme.',
    },
  },
  disputes: {
    DISPUTES_CREATED: {
      code: 'DISPUTES_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Litige ouvert avec succès.',
    },
    DISPUTES_LISTED: {
      code: 'DISPUTES_LISTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Litiges récupérés avec succès.',
    },
    DISPUTES_RETRIEVED: {
      code: 'DISPUTES_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Litige récupéré avec succès.',
    },
    DISPUTES_MARKED_IN_REVIEW: {
      code: 'DISPUTES_MARKED_IN_REVIEW',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Litige pris en charge avec succès.',
    },
    DISPUTES_RESOLVED: {
      code: 'DISPUTES_RESOLVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Litige résolu avec succès.',
    },
    DISPUTES_REJECTED: {
      code: 'DISPUTES_REJECTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Litige rejeté avec succès.',
    },
    DISPUTES_MESSAGE_SENT: {
      code: 'DISPUTES_MESSAGE_SENT',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Message de médiation envoyé avec succès.',
    },
    DISPUTES_EVIDENCE_UPLOADED: {
      code: 'DISPUTES_EVIDENCE_UPLOADED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Preuves du litige ajoutées avec succès.',
    },
    DISPUTES_EVIDENCE_UPLOAD_FAILED: {
      code: 'DISPUTES_EVIDENCE_UPLOAD_FAILED',
      httpStatus: HTTP_STATUS_CODES.SERVER_ERROR.INTERNAL_SERVER_ERROR,
      message: 'Impossible de téléverser cette pièce pour le moment.',
    },
    DISPUTES_EVIDENCE_DELETED: {
      code: 'DISPUTES_EVIDENCE_DELETED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Preuve supprimée avec succès.',
    },
    DISPUTES_NOT_FOUND: {
      code: 'DISPUTES_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Litige introuvable.',
    },
    PAYMENTS_RESERVATION_NOT_PAYABLE: {
      code: 'PAYMENTS_RESERVATION_NOT_PAYABLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Cette réservation ne peut plus être payée (annulée, terminée ou en litige).',
    },
    RESERVATIONS_PRESCRIPTION_NOT_ALLOWED: {
      code: 'RESERVATIONS_PRESCRIPTION_NOT_ALLOWED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'L’ordonnance n’est possible que pour une consultation payée, en cours ou terminée.',
    },
    PAYMENTS_PRICE_ADJUSTMENT_PENDING: {
      code: 'PAYMENTS_PRICE_ADJUSTMENT_PENDING',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Acceptez ou refusez d’abord le nouveau prix proposé avant de payer.',
    },
    PAYMENTS_REFUND_PAYMENT_MISSING: {
      code: 'PAYMENTS_REFUND_PAYMENT_MISSING',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Aucun paiement à rembourser.',
    },
    PAYMENTS_CANCELLATION_REFUND_NOT_AVAILABLE: {
      code: 'PAYMENTS_CANCELLATION_REFUND_NOT_AVAILABLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Ce paiement ne peut pas être remboursé dans son état actuel.',
    },
    PAYMENTS_CANCELLATION_PAYMENT_MISSING: {
      code: 'PAYMENTS_CANCELLATION_PAYMENT_MISSING',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Le paiement attendu pour cette réservation est introuvable.',
    },
    PAYMENTS_CANCELLATION_PAYMENT_PENDING: {
      code: 'PAYMENTS_CANCELLATION_PAYMENT_PENDING',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Un paiement est en cours de traitement. Réessayez dans quelques minutes.',
    },
    PAYMENTS_CANCELLATION_REFUND_INVALID_AMOUNT: {
      code: 'PAYMENTS_CANCELLATION_REFUND_INVALID_AMOUNT',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Le montant à rembourser est invalide.',
    },
    PAYMENTS_CANCELLATION_REFUND_STATUS_NOT_UPDATED: {
      code: 'PAYMENTS_CANCELLATION_REFUND_STATUS_NOT_UPDATED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Le remboursement n’a pas pu être enregistré sur le paiement.',
    },
    PAYMENTS_REAL_REFUND_PROVIDER_REQUIRED: {
      code: 'PAYMENTS_REAL_REFUND_PROVIDER_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Un remboursement réel auprès du prestataire de paiement est requis.',
    },
    PAYMENTS_REFUND_IN_PROGRESS: {
      code: 'PAYMENTS_REFUND_IN_PROGRESS',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Un remboursement est déjà en cours pour ce paiement.',
    },
    PAYMENTS_REFUND_REFERENCE_MISSING: {
      code: 'PAYMENTS_REFUND_REFERENCE_MISSING',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'La référence du paiement d’origine est introuvable.',
    },
    PAYMENTS_REFUND_ESCROW_NOT_AVAILABLE: {
      code: 'PAYMENTS_REFUND_ESCROW_NOT_AVAILABLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Les fonds de ce paiement ne sont plus disponibles pour un remboursement.',
    },
    PAYMENTS_REFUND_REQUIRES_DISPUTE_RESOLUTION: {
      code: 'PAYMENTS_REFUND_REQUIRES_DISPUTE_RESOLUTION',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Un litige est ouvert sur cette réservation : remboursez en le traitant.',
    },
    PAYMENTS_REFUND_ALREADY_EXISTS: {
      code: 'PAYMENTS_REFUND_ALREADY_EXISTS',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Un remboursement existe déjà pour ce paiement.',
    },
    PAYMENTS_REFUND_PROVIDER_REJECTED: {
      code: 'PAYMENTS_REFUND_PROVIDER_REJECTED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Le prestataire de paiement a refusé le remboursement.',
    },
    PAYMENTS_REFUND_WALLET_INSUFFICIENT: {
      code: 'PAYMENTS_REFUND_WALLET_INSUFFICIENT',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Le portefeuille du prestataire ne couvre pas la part à récupérer (retrait déjà effectué). Régularisez la situation avec le prestataire avant de rembourser.',
    },
    NEGOTIATIONS_QUOTE_LOCKED: {
      code: 'NEGOTIATIONS_QUOTE_LOCKED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Ce devis de matériel ne peut plus être modifié : la négociation est fermée ou le devis a déjà été envoyé.',
    },
    NEGOTIATIONS_CONCURRENT_UPDATE: {
      code: 'NEGOTIATIONS_CONCURRENT_UPDATE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'La négociation vient d’être modifiée par l’autre partie. Actualisez la page.',
    },
    DISPUTES_INVALID_STATUS: {
      code: 'DISPUTES_INVALID_STATUS',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Le statut actuel du litige ne permet pas cette action.',
    },
    DISPUTES_INVALID_RESOLUTION: {
      code: 'DISPUTES_INVALID_RESOLUTION',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'La décision de résolution du litige est invalide.',
    },
  },
  liveTracking: {
    LIVE_TRACKING_ON_THE_WAY_MARKED: {
      code: 'LIVE_TRACKING_ON_THE_WAY_MARKED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Le trajet du prestataire vers la réservation a été activé.',
    },
    LIVE_TRACKING_STATUS_RETRIEVED: {
      code: 'LIVE_TRACKING_STATUS_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message:
        'Le suivi temps réel de la réservation a été récupéré avec succès.',
    },
    LIVE_TRACKING_LOCATION_UPDATED: {
      code: 'LIVE_TRACKING_LOCATION_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'La position GPS du prestataire a été mise à jour.',
    },
    LIVE_TRACKING_PRESENCE_RETRIEVED: {
      code: 'LIVE_TRACKING_PRESENCE_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'La présence du prestataire a été récupérée avec succès.',
    },
    LIVE_TRACKING_INVALID_RESERVATION_STATUS: {
      code: 'LIVE_TRACKING_INVALID_RESERVATION_STATUS',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Le suivi en route ne peut être activé que pour une réservation payée et non démarrée.',
    },
    LIVE_TRACKING_ACTIVE_SESSION_REQUIRED: {
      code: 'LIVE_TRACKING_ACTIVE_SESSION_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Aucune session de suivi active n’est disponible pour cette réservation.',
    },
    LIVE_TRACKING_PROFESSIONAL_PROFILE_NOT_FOUND: {
      code: 'LIVE_TRACKING_PROFESSIONAL_PROFILE_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Profil professionnel introuvable pour le suivi temps réel.',
    },
  },
  maps: {
    MAPS_API_KEY_MISSING: {
      code: 'MAPS_API_KEY_MISSING',
      httpStatus: HTTP_STATUS_CODES.SERVER_ERROR.INTERNAL_SERVER_ERROR,
      message:
        "La carte n'est pas disponible pour le moment. Réessayez plus tard.",
    },
    MAPS_ADDRESS_INVALID: {
      code: 'MAPS_ADDRESS_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'L’adresse à localiser est invalide.',
    },
    MAPS_COORDINATES_INVALID: {
      code: 'MAPS_COORDINATES_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message: 'Les coordonnées GPS sont invalides.',
    },
    MAPS_GOOGLE_UNAVAILABLE: {
      code: 'MAPS_GOOGLE_UNAVAILABLE',
      httpStatus: HTTP_STATUS_CODES.SERVER_ERROR.INTERNAL_SERVER_ERROR,
      message: 'Google Maps est momentanément indisponible.',
    },
    MAPS_GEOAPIFY_UNAVAILABLE: {
      code: 'MAPS_GEOAPIFY_UNAVAILABLE',
      httpStatus: HTTP_STATUS_CODES.SERVER_ERROR.INTERNAL_SERVER_ERROR,
      message: 'Geoapify est momentanément indisponible.',
    },
  },
  reservations: {
    RESERVATIONS_FORBIDDEN_ROLE: {
      code: 'RESERVATIONS_FORBIDDEN_ROLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message:
        'Ce rôle ne peut pas effectuer cette action sur les réservations.',
    },
    RESERVATIONS_NOT_FOUND: {
      code: 'RESERVATIONS_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Réservation introuvable.',
    },
    RESERVATIONS_UNAUTHORIZED: {
      code: 'RESERVATIONS_UNAUTHORIZED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message: 'Vous n’êtes pas autorisé à accéder à cette réservation.',
    },
    RESERVATIONS_SERVICE_NOT_FOUND: {
      code: 'RESERVATIONS_SERVICE_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Service introuvable.',
    },
    RESERVATIONS_PROFESSIONAL_NOT_FOUND: {
      code: 'RESERVATIONS_PROFESSIONAL_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Professionnel introuvable.',
    },
    RESERVATIONS_PROFESSIONAL_ADDRESS_MISSING: {
      code: 'RESERVATIONS_PROFESSIONAL_ADDRESS_MISSING',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Ce professionnel n’a pas encore renseigné l’adresse où vous recevoir. Contactez-le ou choisissez un autre professionnel.',
    },
    RESERVATIONS_SERVICE_PRICE_MISSING: {
      code: 'RESERVATIONS_SERVICE_PRICE_MISSING',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Le tarif de cette prestation n’est pas encore défini. Contactez le prestataire.',
    },
    RESERVATIONS_SERVICE_NOT_AVAILABLE: {
      code: 'RESERVATIONS_SERVICE_NOT_AVAILABLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Ce service n’est pas disponible à la réservation.',
    },
    RESERVATIONS_SERVICE_PROFESSIONAL_MISMATCH: {
      code: 'RESERVATIONS_SERVICE_PROFESSIONAL_MISMATCH',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Ce service n’appartient pas au professionnel sélectionné.',
    },
    RESERVATIONS_SELF_BOOKING_FORBIDDEN: {
      code: 'RESERVATIONS_SELF_BOOKING_FORBIDDEN',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Un prestataire ne peut pas réserver son propre service en tant que client.',
    },
    RESERVATIONS_NEGOTIATION_REQUIRED: {
      code: 'RESERVATIONS_NEGOTIATION_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Ce service nécessite une négociation de prix avant de créer une réservation.',
    },
    RESERVATIONS_NEGOTIATION_DETAILS_MISMATCH: {
      code: 'RESERVATIONS_NEGOTIATION_DETAILS_MISMATCH',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Les détails de réservation ne correspondent pas à la négociation acceptée.',
    },
    RESERVATIONS_NEGOTIATION_NOT_AVAILABLE: {
      code: 'RESERVATIONS_NEGOTIATION_NOT_AVAILABLE',
      httpStatus: HTTP_STATUS_CODES.SERVER_ERROR.NOT_IMPLEMENTED,
      message:
        'La création d’une réservation à partir d’une négociation n’est pas encore disponible.',
    },
    RESERVATIONS_TIME_SLOT_UNAVAILABLE: {
      code: 'RESERVATIONS_TIME_SLOT_UNAVAILABLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Ce créneau vient d’être réservé par un autre client. Choisissez un autre horaire.',
    },
    RESERVATIONS_OUTSIDE_AVAILABILITY: {
      code: 'RESERVATIONS_OUTSIDE_AVAILABILITY',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Ce jour ou cet horaire ne fait pas partie des disponibilités du professionnel. Choisissez un autre créneau.',
    },
    RESERVATIONS_STATUS_PENDING_REQUIRED: {
      code: 'RESERVATIONS_STATUS_PENDING_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'La réservation doit être en attente pour cette action.',
    },
    RESERVATIONS_CONFIRMATION_NOT_REQUIRED: {
      code: 'RESERVATIONS_CONFIRMATION_NOT_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Le prestataire ne confirme pas les réservations. Le rendez-vous est confirmé par la réservation du client puis sécurisé par le paiement.',
    },
    RESERVATIONS_STATUS_ACTIVE_REQUIRED: {
      code: 'RESERVATIONS_STATUS_ACTIVE_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'La réservation doit être confirmée ou en cours pour cette action.',
    },
    RESERVATIONS_PARCEL_ADDRESSES_REQUIRED: {
      code: 'RESERVATIONS_PARCEL_ADDRESSES_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message:
        'Renseignez les adresses de départ et d’arrivée du colis pour calculer le prix.',
    },
    RESERVATIONS_PARCEL_CODE_REQUIRED: {
      code: 'RESERVATIONS_PARCEL_CODE_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message:
        'Scannez le QR code ou saisissez le code à 6 chiffres présenté sur place.',
    },
    RESERVATIONS_PARCEL_CODE_INVALID: {
      code: 'RESERVATIONS_PARCEL_CODE_INVALID',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message:
        'Ce code ne correspond pas à cette livraison. Vérifiez-le avec la personne qui vous le présente.',
    },
    RESERVATIONS_ARRIVAL_REQUIRED: {
      code: 'RESERVATIONS_ARRIVAL_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'La prestation peut commencer uniquement lorsque le participant qui se déplace est arrive à destination.',
    },
    RESERVATIONS_ALREADY_CLOSED: {
      code: 'RESERVATIONS_ALREADY_CLOSED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'La réservation est déjà terminée ou annulée.',
    },
    RESERVATIONS_CREATED: {
      code: 'RESERVATIONS_CREATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Réservation créée avec succès.',
    },
    RESERVATIONS_CONFIRMED: {
      code: 'RESERVATIONS_CONFIRMED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Réservation confirmée avec succès.',
    },
    RESERVATIONS_CANCELLED: {
      code: 'RESERVATIONS_CANCELLED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Réservation annulée avec succès.',
    },
    RESERVATIONS_RESCHEDULED: {
      code: 'RESERVATIONS_RESCHEDULED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Réservation reprogrammée avec succès.',
    },
    RESERVATIONS_PRICE_ADJUSTMENT_PROPOSED: {
      code: 'RESERVATIONS_PRICE_ADJUSTMENT_PROPOSED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: "Demande d'ajustement de prix envoyée au client avec succès.",
    },
    RESERVATIONS_PRICE_ADJUSTMENT_ACCEPTED: {
      code: 'RESERVATIONS_PRICE_ADJUSTMENT_ACCEPTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Ajustement de prix accepté avec succès.',
    },
    RESERVATIONS_PRICE_ADJUSTMENT_REJECTED: {
      code: 'RESERVATIONS_PRICE_ADJUSTMENT_REJECTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Ajustement de prix refusé avec succès.',
    },
    RESERVATIONS_COMPLETED: {
      code: 'RESERVATIONS_COMPLETED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Réservation terminée avec succès.',
    },
    RESERVATIONS_REVIEW_SUBMITTED: {
      code: 'RESERVATIONS_REVIEW_SUBMITTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Avis client enregistré avec succès.',
    },
    RESERVATIONS_NO_SHOW_MARKED: {
      code: 'RESERVATIONS_NO_SHOW_MARKED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Absence du client enregistrée avec succès.',
    },
    RESERVATIONS_DATE_RANGE_REQUIRED: {
      code: 'RESERVATIONS_DATE_RANGE_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.BAD_REQUEST,
      message:
        'Les dates de début et de fin sont obligatoires pour cette requête.',
    },
    RESERVATIONS_PRICE_ADJUSTMENT_FORBIDDEN_AFTER_PAYMENT: {
      code: 'RESERVATIONS_PRICE_ADJUSTMENT_FORBIDDEN_AFTER_PAYMENT',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message:
        'Impossible d’ajuster le prix, car un paiement est déjà en cours ou enregistré pour cette réservation.',
    },
    RESERVATIONS_REVIEW_ALREADY_SUBMITTED: {
      code: 'RESERVATIONS_REVIEW_ALREADY_SUBMITTED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Un avis client existe déjà pour cette réservation.',
    },
    RESERVATIONS_REVIEW_COMPLETED_REQUIRED: {
      code: 'RESERVATIONS_REVIEW_COMPLETED_REQUIRED',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Seules les réservations terminées peuvent être notées.',
    },
  },
  payments: {
    PAYMENTS_FORBIDDEN_ROLE: {
      code: 'PAYMENTS_FORBIDDEN_ROLE',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.FORBIDDEN,
      message:
        'Seuls les utilisateurs autorisés peuvent consulter ces paiements.',
    },
    PAYMENTS_NOT_FOUND: {
      code: 'PAYMENTS_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Paiement introuvable.',
    },
    PAYMENTS_INITIATED: {
      code: 'PAYMENTS_INITIATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Paiement initié avec succès.',
    },
    PAYMENTS_WEBHOOK_PROCESSED: {
      code: 'PAYMENTS_WEBHOOK_PROCESSED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message:
        'Notification de paiement reçue par webhook et traitée avec succès.',
    },
    PAYMENTS_ESCROW_RELEASED: {
      code: 'PAYMENTS_ESCROW_RELEASED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Fonds libérés avec succès au prestataire.',
    },
    PAYMENTS_ESCROW_DISPUTED: {
      code: 'PAYMENTS_ESCROW_DISPUTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Le paiement a été placé en litige.',
    },
    PAYMENTS_ESCROW_REFUNDED: {
      code: 'PAYMENTS_ESCROW_REFUNDED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Le paiement a été remboursé.',
    },
    PAYMENTS_WITHDRAWAL_REQUESTED: {
      code: 'PAYMENTS_WITHDRAWAL_REQUESTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.CREATED,
      message: 'Demande de retrait initiée avec succès.',
    },
  },
  notifications: {
    NOTIFICATIONS_NOT_FOUND: {
      code: 'NOTIFICATIONS_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Notification introuvable.',
    },
    NOTIFICATIONS_MARKED_AS_READ: {
      code: 'NOTIFICATIONS_MARKED_AS_READ',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Notification marquée comme lue avec succès.',
    },
    NOTIFICATIONS_ALL_MARKED_AS_READ: {
      code: 'NOTIFICATIONS_ALL_MARKED_AS_READ',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Toutes les notifications ont été marquées comme lues.',
    },
    NOTIFICATIONS_FCM_TOKEN_UPDATED: {
      code: 'NOTIFICATIONS_FCM_TOKEN_UPDATED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Jeton de notification mis à jour avec succès.',
    },
    NOTIFICATIONS_ADMIN_BROADCAST_SENT: {
      code: 'NOTIFICATIONS_ADMIN_BROADCAST_SENT',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Notification groupée envoyée avec succès.',
    },
  },
  admin: {
    ADMIN_DASHBOARD_RETRIEVED: {
      code: 'ADMIN_DASHBOARD_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Tableau de bord administrateur récupéré avec succès.',
    },
    ADMIN_ARCHIVES_RETRIEVED: {
      code: 'ADMIN_ARCHIVES_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Archives administratives récupérées avec succès.',
    },
    ADMIN_MEDICAL_CREDENTIALS_RETRIEVED: {
      code: 'ADMIN_MEDICAL_CREDENTIALS_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Diplômes des médecins récupérés avec succès.',
    },
    ADMIN_MEDICAL_CREDENTIALS_CERTIFIED: {
      code: 'ADMIN_MEDICAL_CREDENTIALS_CERTIFIED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Diplômes des médecins certifiés avec succès.',
    },
    ADMIN_MEDICAL_CREDENTIALS_REJECTED: {
      code: 'ADMIN_MEDICAL_CREDENTIALS_REJECTED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Diplômes médicaux rejetés avec succès.',
    },
    ADMIN_PROVIDERS_RETRIEVED: {
      code: 'ADMIN_PROVIDERS_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Prestataires récupérés avec succès.',
    },
    ADMIN_REVENUE_RETRIEVED: {
      code: 'ADMIN_REVENUE_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Chiffre d’affaires récupéré avec succès.',
    },
    ADMIN_REGIONS_RETRIEVED: {
      code: 'ADMIN_REGIONS_RETRIEVED',
      httpStatus: HTTP_STATUS_CODES.SUCCESS.OK,
      message: 'Couverture régionale récupérée avec succès.',
    },
  },
  system: {
    SYSTEM_DATABASE_URL_MISSING: {
      code: 'SYSTEM_DATABASE_URL_MISSING',
      httpStatus: HTTP_STATUS_CODES.SERVER_ERROR.INTERNAL_SERVER_ERROR,
      message: "La variable d'environnement DATABASE_URL est obligatoire.",
    },
    SYSTEM_RESOURCE_NOT_FOUND: {
      code: 'SYSTEM_RESOURCE_NOT_FOUND',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.NOT_FOUND,
      message: 'Élément introuvable.',
    },
    SYSTEM_TOO_MANY_REQUESTS: {
      code: 'SYSTEM_TOO_MANY_REQUESTS',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.TOO_MANY_REQUESTS,
      message: 'Trop de tentatives. Patientez un instant puis réessayez.',
    },
    SYSTEM_RESOURCE_CONFLICT: {
      code: 'SYSTEM_RESOURCE_CONFLICT',
      httpStatus: HTTP_STATUS_CODES.CLIENT_ERROR.CONFLICT,
      message: 'Cet élément existe déjà.',
    },
    SYSTEM_INTERNAL_SERVER_ERROR: {
      code: 'SYSTEM_INTERNAL_SERVER_ERROR',
      httpStatus: HTTP_STATUS_CODES.SERVER_ERROR.INTERNAL_SERVER_ERROR,
      message: 'Erreur interne du serveur.',
    },
  },
} as const satisfies Record<string, Record<string, AppMessageDefinition>>;

export const APP_MESSAGE_CATALOG = {
  ...APP_MESSAGES_BY_MODULE.validation,
  ...APP_MESSAGES_BY_MODULE.auth,
  ...APP_MESSAGES_BY_MODULE.users,
  ...APP_MESSAGES_BY_MODULE.professionals,
  ...APP_MESSAGES_BY_MODULE.categories,
  ...APP_MESSAGES_BY_MODULE.search,
  ...APP_MESSAGES_BY_MODULE.negotiations,
  ...APP_MESSAGES_BY_MODULE.messaging,
  ...APP_MESSAGES_BY_MODULE.disputes,
  ...APP_MESSAGES_BY_MODULE.liveTracking,
  ...APP_MESSAGES_BY_MODULE.maps,
  ...APP_MESSAGES_BY_MODULE.reservations,
  ...APP_MESSAGES_BY_MODULE.payments,
  ...APP_MESSAGES_BY_MODULE.notifications,
  ...APP_MESSAGES_BY_MODULE.admin,
  ...APP_MESSAGES_BY_MODULE.system,
} as const satisfies Record<string, AppMessageDefinition>;

export type AppMessageKey = keyof typeof APP_MESSAGE_CATALOG;
