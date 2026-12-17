export const AUTH_UI_MESSAGES = {
  loginFailed: 'Une erreur est survenue lors de la connexion.',
  loginSuccess: 'Connexion effectuée avec succès.',
  logoutSuccess: 'Déconnexion effectuée avec succès.',
  registerSuccess: 'Compte créé avec succès.',
  registerFailed: 'Une erreur est survenue lors de l’inscription.',
  otpInvalid: 'Code OTP invalide ou expiré.',
  otpResendFailed: 'Erreur lors du renvoi du code.',
  otpResent: 'Un nouveau code a été envoyé.',
  phoneRequired: 'Saisissez un numéro de téléphone sénégalais valide au format +221770000000.',
  emailInvalid: 'Saisissez une adresse e-mail valide.',
  loginIdentifierInvalid:
    'Saisissez un numéro de téléphone sénégalais valide ou une adresse e-mail valide.',
  passwordLength: 'Le mot de passe doit contenir entre 8 et 64 caractères.',
  otpCodeInvalid: 'Saisissez un code de vérification valide (exactement 6 chiffres).',
  missingPhoneForOtp: 'Le numéro de téléphone est requis pour vérifier le code.',
  nameInvalid: 'Nom invalide (2-100 caractères).',
  phoneInvalidShort: 'Numéro sénégalais invalide. Exemple : +221770000000.',
} as const;
