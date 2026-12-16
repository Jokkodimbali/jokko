import {
  type RoleUtilisateur,
  type StatutReservation,
  type TypePrix,
} from '@prisma/client';

export const USERS_REPOSITORY_PORT = Symbol('USERS_REPOSITORY_PORT');

export type UserMeView = {
  id: string;
  numeroTelephone: string;
  nom: string;
  email: string | null;
  adresse: string | null;
  role: RoleUtilisateur;
  urlAvatar: string | null;
  hasPassword: boolean;
  estActif: boolean;
  creeLe: Date;
  profilProfessionnel: {
    id: string;
    biographie: string | null;
    nomEntreprise: string | null;
    urlBanniere: string | null;
    statutKyc: string;
    ville: string | null;
    categories: string[];
    diplomesMedicaux: Array<{
      id: string;
      titre: string;
      etablissement: string;
      promotion: string | null;
      numeroReference: string | null;
      urlDocument: string | null;
      statut: string;
      verifieLe: Date | null;
    }>;
  } | null;
};

export type AdminUserListItem = UserMeView & {
  nombreReservationsClient: number;
  nombreReservationsPrestataire: number;
};

export type AdminUserHistoryView = {
  user: UserMeView;
  reservationsAsClient: UserHistoryItem[];
  reservationsAsProfessional: UserHistoryItem[];
  paymentsAsClient: Array<{
    id: string;
    bookingId: string;
    amount: number;
    status: string;
    createdAt: Date;
  }>;
  withdrawalsAsProfessional: Array<{
    id: string;
    amount: number;
    status: string;
    requestedAt: Date;
  }>;
  notificationsCount: number;
};

export type UserProfileUpdateInput = {
  nom?: string;
  email?: string | null;
  numeroTelephone?: string;
  adresse?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  urlAvatar?: string | null;
};

export type UserProfileUpdateResult =
  | { status: 'updated'; user: UserMeView }
  | { status: 'not_found' }
  | { status: 'email_conflict' }
  | { status: 'phone_conflict' };

export type UserHistoryItem = {
  id: string;
  statut: StatutReservation;
  dateHeure: Date;
  notes: string | null;
  creeLe: Date;
  service: {
    id: string;
    nom: string;
    prix: number;
    typePrix: TypePrix;
  };
};

export type UserMedicalCredentialView = {
  id: string;
  titre: string;
  etablissement: string;
  promotion: string | null;
  numeroReference: string | null;
  urlDocument: string | null;
  statut: string;
  verifieLe: Date | null;
};

export type AccountDeletionBlockers = {
  /** Reservations as client or professional that are not settled yet. */
  activeReservations: number;
  /** Money the professional can still withdraw, in the platform currency. */
  walletBalance: number;
  /** Withdrawals requested but not finished. */
  pendingWithdrawals: number;
};

export interface UsersRepositoryPort {
  findMeById(userId: string): Promise<UserMeView | null>;
  findByEmail(email: string): Promise<{ id: string } | null>;
  findByPhoneNumber(phoneNumber: string): Promise<{ id: string } | null>;
  updateMeById(
    userId: string,
    data: UserProfileUpdateInput,
  ): Promise<UserProfileUpdateResult>;
  anonymizeAndRevokeById(
    userId: string,
    replacementPhoneNumber: string,
  ): Promise<UserMeView | null>;
  listClientHistory(userId: string, limit: number): Promise<UserHistoryItem[]>;
  listAdminUsers(query?: {
    role?: RoleUtilisateur;
    isActive?: boolean;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<AdminUserListItem[]>;
  findAdminUserById(userId: string): Promise<UserMeView | null>;
  setUserActiveStatus(
    userId: string,
    isActive: boolean,
  ): Promise<UserMeView | null>;
  /** True when the public catalog already lists this professional (KYC verified, account active). */
  isProfessionalPubliclyVisible(professionalId: string): Promise<boolean>;
  getAdminUserHistory(
    userId: string,
    limit: number,
  ): Promise<AdminUserHistoryView | null>;
  countActiveUsers(): Promise<number>;
  findPasswordHashById(userId: string): Promise<string | null | undefined>;
  /**
   * Stores the new password hash and revokes every refresh session of the
   * account in the same transaction, so a stolen session cannot outlive the
   * password change.
   */
  updatePasswordHashById(
    userId: string,
    passwordHash: string,
  ): Promise<boolean>;
  /** What still ties the account to money or work in progress. */
  getAccountDeletionBlockers(userId: string): Promise<AccountDeletionBlockers>;
  createProfessionalCredentialForUser(
    userId: string,
    data: {
      title: string;
      institution: string;
      graduationYear?: string | null;
      referenceNumber?: string | null;
      documentUrl: string;
    },
  ): Promise<
    | { status: 'created'; credential: UserMedicalCredentialView }
    | { status: 'professional_profile_not_found' }
  >;
  updateProfessionalBiographyForUser(
    userId: string,
    biography: string | null,
  ): Promise<UserMeView | null>;
  deleteProfessionalCredentialForUser(
    userId: string,
    credentialId: string,
  ): Promise<
    | { status: 'deleted'; user: UserMeView }
    | { status: 'credential_not_found' }
    | { status: 'professional_profile_not_found' }
  >;
}
