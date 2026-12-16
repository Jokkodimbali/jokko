import { RoleUtilisateur, StatutReservation, TypePrix } from '@prisma/client';
import { appMessage } from '../../core/http/app-http.exception';
import { UsersService } from './services/users.service';

describe('UsersService', () => {
  const usersRepository = {
    findMeById: jest.fn(),
    findByEmail: jest.fn(),
    findByPhoneNumber: jest.fn(),
    updateMeById: jest.fn(),
    anonymizeAndRevokeById: jest.fn(),
    listClientHistory: jest.fn(),
    findPasswordHashById: jest.fn(),
    updatePasswordHashById: jest.fn(),
    getAccountDeletionBlockers: jest.fn(),
    setUserActiveStatus: jest.fn(),
  };
  const passwordHashService = {
    compare: jest.fn(),
    hash: jest.fn(),
  };
  const phoneNumberValidator = {
    normalizeOrThrow: jest.fn(),
  };
  const eventEmitter = { emit: jest.fn() };

  let service: UsersService;

  const noBlockers = {
    activeReservations: 0,
    walletBalance: 0,
    pendingWithdrawals: 0,
  };

  const userView = (overrides: Record<string, unknown> = {}) => ({
    id: 'u1',
    numeroTelephone: '+221770000000',
    nom: 'Test',
    email: null,
    adresse: null,
    role: RoleUtilisateur.CLIENT,
    urlAvatar: null,
    estActif: true,
    creeLe: new Date(),
    profilProfessionnel: null,
    ...overrides,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    service = new UsersService(
      usersRepository as never,
      passwordHashService as never,
      phoneNumberValidator as never,
      eventEmitter as never,
    );
  });

  it('me should return current user profile', async () => {
    usersRepository.findMeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: '+221770000000',
      nom: 'Test',
      email: null,
      adresse: null,
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: true,
      creeLe: new Date(),
    });

    const result = await service.me('u1');
    expect(result.id).toBe('u1');
  });

  it('updateMe should fail with empty payload', async () => {
    usersRepository.findMeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: '+221770000000',
      nom: 'Test',
      email: null,
      adresse: null,
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: true,
      creeLe: new Date(),
    });

    await expect(service.updateMe('u1', {})).rejects.toMatchObject({
      message: appMessage('USERS_UPDATE_EMPTY').message,
    });
  });

  it('updateMe should fail if email is already used', async () => {
    usersRepository.findMeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: '+221770000000',
      nom: 'Test',
      email: null,
      adresse: null,
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: true,
      creeLe: new Date(),
    });
    usersRepository.findByEmail.mockResolvedValue({ id: 'u2' });

    await expect(
      service.updateMe('u1', { email: 'used@example.com' }),
    ).rejects.toMatchObject({
      message: appMessage('USERS_EMAIL_ALREADY_USED').message,
    });
  });

  it('updateMe should update phone number after normalization', async () => {
    usersRepository.findMeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: '+221770000000',
      nom: 'Test',
      email: null,
      adresse: null,
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: true,
      creeLe: new Date(),
    });
    phoneNumberValidator.normalizeOrThrow.mockReturnValue('+221710000000');
    usersRepository.findByPhoneNumber.mockResolvedValue(null);
    usersRepository.updateMeById.mockResolvedValue({
      status: 'updated',
      user: {
        id: 'u1',
        numeroTelephone: '+221710000000',
        nom: 'Test',
        email: null,
        adresse: null,
        role: RoleUtilisateur.CLIENT,
        urlAvatar: null,
        estActif: true,
        creeLe: new Date(),
      },
    });

    const result = await service.updateMe('u1', {
      phoneNumber: '71 000 00 00',
    });

    expect(phoneNumberValidator.normalizeOrThrow).toHaveBeenCalledWith(
      '71 000 00 00',
    );
    expect(usersRepository.findByPhoneNumber).toHaveBeenCalledWith(
      '+221710000000',
    );
    expect(usersRepository.updateMeById).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ numeroTelephone: '+221710000000' }),
    );
    expect(result.numeroTelephone).toBe('+221710000000');
  });

  it('updateMe should fail if phone number is already used', async () => {
    usersRepository.findMeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: '+221770000000',
      nom: 'Test',
      email: null,
      adresse: null,
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: true,
      creeLe: new Date(),
    });
    phoneNumberValidator.normalizeOrThrow.mockReturnValue('+221710000000');
    usersRepository.findByPhoneNumber.mockResolvedValue({ id: 'u2' });

    await expect(
      service.updateMe('u1', { phoneNumber: '71 000 00 00' }),
    ).rejects.toMatchObject({
      message: appMessage('AUTH_PHONE_ALREADY_USED').message,
    });
    expect(usersRepository.updateMeById).not.toHaveBeenCalled();
  });

  it('anonymizeMe should revoke sessions and anonymize user', async () => {
    usersRepository.findMeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: '+221770000000',
      nom: 'Test',
      email: 'test@example.com',
      adresse: 'Dakar',
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: true,
      creeLe: new Date(),
    });
    usersRepository.getAccountDeletionBlockers.mockResolvedValue(noBlockers);
    usersRepository.anonymizeAndRevokeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: 'del-u1-1234',
      nom: 'Utilisateur supprime',
      email: null,
      adresse: null,
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: false,
      creeLe: new Date(),
      profilProfessionnel: null,
    });

    await service.anonymizeMe('u1');

    expect(usersRepository.anonymizeAndRevokeById).toHaveBeenCalled();
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      'catalog.account-status.changed',
      expect.objectContaining({ userId: 'u1', active: false }),
    );
  });

  describe('anonymizeMe guards', () => {
    it.each([
      ['an unsettled reservation', { ...noBlockers, activeReservations: 1 }],
      ['a wallet balance to withdraw', { ...noBlockers, walletBalance: 5000 }],
      ['a pending withdrawal', { ...noBlockers, pendingWithdrawals: 1 }],
    ])('refuses to anonymize an account with %s', async (_label, blockers) => {
      usersRepository.findMeById.mockResolvedValue(userView());
      usersRepository.getAccountDeletionBlockers.mockResolvedValue(blockers);

      await expect(service.anonymizeMe('u1')).rejects.toMatchObject({
        message: appMessage('USERS_ACCOUNT_DELETION_BLOCKED').message,
      });
      expect(usersRepository.anonymizeAndRevokeById).not.toHaveBeenCalled();
      expect(eventEmitter.emit).not.toHaveBeenCalled();
    });

    it('never anonymizes an administrator from the self-service route', async () => {
      usersRepository.findMeById.mockResolvedValue(
        userView({ role: RoleUtilisateur.ADMIN }),
      );

      await expect(service.anonymizeMe('u1')).rejects.toMatchObject({
        message: appMessage('USERS_ACCOUNT_DELETION_ADMIN_FORBIDDEN').message,
      });
      expect(usersRepository.getAccountDeletionBlockers).not.toHaveBeenCalled();
      expect(usersRepository.anonymizeAndRevokeById).not.toHaveBeenCalled();
    });
  });

  describe('blockUser', () => {
    const admin = { sub: 'admin-1', role: RoleUtilisateur.ADMIN };

    it('blocks a regular account and tells the catalog', async () => {
      usersRepository.findMeById.mockResolvedValue(userView({ id: 'u2' }));
      usersRepository.setUserActiveStatus.mockResolvedValue(
        userView({ id: 'u2', estActif: false }),
      );

      const result = await service.blockUser(admin, 'u2');

      expect(usersRepository.setUserActiveStatus).toHaveBeenCalledWith(
        'u2',
        false,
      );
      expect(result.estActif).toBe(false);
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        'catalog.account-status.changed',
        expect.objectContaining({ userId: 'u2', active: false }),
      );
    });

    it('refuses to let an admin block their own account', async () => {
      await expect(service.blockUser(admin, 'admin-1')).rejects.toMatchObject({
        message: appMessage('USERS_ADMIN_CANNOT_BLOCK_SELF').message,
      });
      expect(usersRepository.setUserActiveStatus).not.toHaveBeenCalled();
    });

    it('refuses to block another administrator', async () => {
      usersRepository.findMeById.mockResolvedValue(
        userView({ id: 'admin-2', role: RoleUtilisateur.ADMIN }),
      );

      await expect(service.blockUser(admin, 'admin-2')).rejects.toMatchObject({
        message: appMessage('USERS_ADMIN_CANNOT_BLOCK_ADMIN').message,
      });
      expect(usersRepository.setUserActiveStatus).not.toHaveBeenCalled();
    });

    it('reports an unknown account as not found', async () => {
      usersRepository.findMeById.mockResolvedValue(null);

      await expect(service.blockUser(admin, 'ghost')).rejects.toMatchObject({
        message: appMessage('USERS_USER_NOT_FOUND').message,
      });
    });

    it('refuses a non-admin caller before touching anything', async () => {
      await expect(
        service.blockUser({ sub: 'c1', role: RoleUtilisateur.CLIENT }, 'u2'),
      ).rejects.toMatchObject({
        message: appMessage('USERS_ADMIN_FORBIDDEN_ROLE').message,
      });
      expect(usersRepository.findMeById).not.toHaveBeenCalled();
    });
  });

  it('updateMe should fail when repository reports email conflict', async () => {
    usersRepository.findMeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: '+221770000000',
      nom: 'Test',
      email: null,
      adresse: null,
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: true,
      creeLe: new Date(),
    });
    usersRepository.findByEmail.mockResolvedValue(null);
    usersRepository.updateMeById.mockResolvedValue({
      status: 'email_conflict',
    });

    await expect(
      service.updateMe('u1', { email: 'used@example.com' }),
    ).rejects.toMatchObject({
      message: appMessage('USERS_EMAIL_ALREADY_USED').message,
    });
  });

  it('updateMyAvatar should update avatar url', async () => {
    usersRepository.findMeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: '+221770000000',
      nom: 'Test',
      email: null,
      adresse: null,
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: true,
      creeLe: new Date(),
    });
    usersRepository.updateMeById.mockResolvedValue({
      status: 'updated',
      user: {
        id: 'u1',
        numeroTelephone: '+221770000000',
        nom: 'Test',
        email: null,
        adresse: null,
        role: RoleUtilisateur.CLIENT,
        urlAvatar: 'https://cdn.jokko.sn/new-avatar.png',
        estActif: true,
        creeLe: new Date(),
      },
    });

    const result = await service.updateMyAvatar('u1', {
      avatarUrl: 'https://cdn.jokko.sn/new-avatar.png',
    });
    expect(result.urlAvatar).toBe('https://cdn.jokko.sn/new-avatar.png');
  });

  it('getMyHistory should return booking history list', async () => {
    usersRepository.findMeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: '+221770000000',
      nom: 'Test',
      email: null,
      adresse: null,
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: true,
      creeLe: new Date(),
    });
    usersRepository.listClientHistory.mockResolvedValue([
      {
        id: 'b1',
        statut: StatutReservation.CONFIRMEE,
        planifieeLe: new Date(),
        adresseClient: 'Dakar',
        prixAccorde: 10000,
        creeLe: new Date(),
        service: {
          id: 's1',
          nom: 'Plomberie',
          prix: 10000,
          typePrix: TypePrix.FIXE,
        },
      },
    ]);

    const result = await service.getMyHistory('u1', { limit: 10 });
    expect(result).toHaveLength(1);
    expect(usersRepository.listClientHistory).toHaveBeenCalledWith('u1', 10);
  });

  it('changeMyPassword should verify current password and store a new hash', async () => {
    usersRepository.findMeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: '+221770000000',
      nom: 'Test',
      email: null,
      adresse: null,
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: true,
      creeLe: new Date(),
    });
    usersRepository.findPasswordHashById.mockResolvedValue('old-hash');
    passwordHashService.compare.mockResolvedValue(true);
    passwordHashService.hash.mockResolvedValue('new-hash');
    usersRepository.updatePasswordHashById.mockResolvedValue(true);

    await service.changeMyPassword('u1', {
      currentPassword: 'old-password',
      newPassword: 'new-password',
    });

    expect(passwordHashService.compare).toHaveBeenCalledWith(
      'old-password',
      'old-hash',
    );
    expect(usersRepository.updatePasswordHashById).toHaveBeenCalledWith(
      'u1',
      'new-hash',
    );
  });

  it('changeMyPassword should create first local password when no password exists', async () => {
    usersRepository.findMeById.mockResolvedValue({
      id: 'u1',
      numeroTelephone: '+221770000000',
      nom: 'Google User',
      email: 'google@jokko.sn',
      adresse: null,
      role: RoleUtilisateur.CLIENT,
      urlAvatar: null,
      estActif: true,
      creeLe: new Date(),
    });
    usersRepository.findPasswordHashById.mockResolvedValue(null);
    passwordHashService.hash.mockResolvedValue('new-local-hash');
    usersRepository.updatePasswordHashById.mockResolvedValue(true);

    await service.changeMyPassword('u1', {
      newPassword: 'new-password',
    });

    expect(passwordHashService.compare).not.toHaveBeenCalled();
    expect(usersRepository.updatePasswordHashById).toHaveBeenCalledWith(
      'u1',
      'new-local-hash',
    );
  });
});
