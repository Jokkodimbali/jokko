import { Inject, Injectable } from '@nestjs/common';
import { JwtTokenService } from './jwt-token.service';
import { PhoneNumberValidator } from '../../domain/validators/phone-number.validator';
import { PasswordHashService } from './password-hash.service';
import { RefreshSessionService } from './refresh-session.service';
import { GoogleAuthService } from './google-auth.service';
import { AppleAuthService } from './apple-auth.service';
import { AuthMapper } from '../mappers/auth.mapper';
import { normalizeEmail } from '../../../shared/utils/string.utils';
import {
  appHttpException,
  appMessage,
} from '../../../core/http/app-http.exception';
import {
  AUTH_REPOSITORY_PORT,
  type AuthUserSummary,
  type AuthRepositoryPort,
} from '../ports/auth-repository.port';
import { OTP_PORT, type OtpPort } from '../ports/otp.port';
import type { LoginCommand, RegisterCommand } from '../commands/auth.commands';
import { DomainValidationError } from '../../domain/errors/domain-validation.error';
import type { AppMessageKey } from '../../../core/http/app-messages';

type AuthSessionContext = {
  userAgent?: string;
};
import { LoginAttemptLimiter } from './login-attempt-limiter';

@Injectable()
export class AuthService {
  private readonly loginAttempts = new LoginAttemptLimiter();

  constructor(
    @Inject(AUTH_REPOSITORY_PORT)
    private readonly authRepository: AuthRepositoryPort,
    @Inject(OTP_PORT)
    private readonly otpService: OtpPort,
    private readonly jwtTokenService: JwtTokenService,
    private readonly phoneNumberValidator: PhoneNumberValidator,
    private readonly passwordHashService: PasswordHashService,
    private readonly refreshSessionService: RefreshSessionService,
    private readonly googleAuthService: GoogleAuthService,
    private readonly appleAuthService: AppleAuthService,
  ) {}

  async sendOtp(phoneNumber: string) {
    const normalizedPhoneNumber = this.normalizePhoneNumber(phoneNumber);
    const otp = await this.otpService.create(normalizedPhoneNumber);
    return {
      message: appMessage('AUTH_OTP_SENT').message,
      expiresInSeconds: otp.expiresInSeconds,
    };
  }

  async verifyOtp(
    phoneNumber: string,
    code: string,
    context: AuthSessionContext = {},
  ) {
    const normalizedPhoneNumber = this.normalizePhoneNumber(phoneNumber);
    await this.otpService.verify(normalizedPhoneNumber, code);

    let user = await this.authRepository.findByPhoneNumber(
      normalizedPhoneNumber,
    );

    if (!user) {
      const createdUser = await this.authRepository.createClientByPhoneNumber(
        normalizedPhoneNumber,
      );
      user =
        createdUser ??
        (await this.authRepository.findByPhoneNumber(normalizedPhoneNumber));
    }

    if (!user) {
      throw appHttpException('AUTH_PHONE_ALREADY_USED');
    }

    this.assertActiveUser(user);

    const { accessToken, refreshToken } =
      await this.issueTokensAndPersistSession(user, context);

    return {
      accessToken,
      refreshToken,
      user: AuthMapper.toApiUserWithEmail(user),
    };
  }

  async register(command: RegisterCommand, context: AuthSessionContext = {}) {
    const phoneNumber = this.normalizePhoneNumber(command.phoneNumber);
    const normalizedEmail = normalizeEmail(command.email);
    const existing = await this.authRepository.findByPhoneNumber(phoneNumber);
    if (existing) {
      throw appHttpException('AUTH_PHONE_ALREADY_USED');
    }
    if (
      normalizedEmail &&
      (await this.authRepository.findByEmail(normalizedEmail))
    ) {
      throw appHttpException('AUTH_EMAIL_ALREADY_USED');
    }

    const passwordHash = await this.passwordHashService.hash(command.password);
    const user = await this.authRepository.createClientWithPassword({
      phoneNumber,
      name: command.name.trim(),
      email: normalizedEmail ?? undefined,
      passwordHash,
      role: command.role,
      adresse: command.adresse.trim(),
      medicalSpecialty: command.medicalSpecialty?.trim(),
      medicalExpertises: command.medicalExpertises,
      medicalDocumentNames: command.medicalDocumentNames,
      categoryIds: command.categoryIds,
      subCategoryIds: command.subCategoryIds,
    });
    if (!user) {
      const userByPhone =
        await this.authRepository.findByPhoneNumber(phoneNumber);
      if (userByPhone) {
        throw appHttpException('AUTH_PHONE_ALREADY_USED');
      }
      if (
        normalizedEmail &&
        (await this.authRepository.findByEmail(normalizedEmail))
      ) {
        throw appHttpException('AUTH_EMAIL_ALREADY_USED');
      }
      throw appHttpException('SYSTEM_INTERNAL_SERVER_ERROR');
    }

    const { accessToken, refreshToken } =
      await this.issueTokensAndPersistSession(user, context);

    return {
      accessToken,
      refreshToken,
      user: AuthMapper.toApiUserWithEmail(user),
    };
  }

  async login(command: LoginCommand, context: AuthSessionContext = {}) {
    const user = await this.findUserWithPasswordByLoginIdentifier(command);
    // Keyed on the account when it exists, so that switching between its phone
    // number and its e-mail does not grant more tries.
    const attemptKey =
      user?.id ??
      (command.identifier ?? command.phoneNumber ?? '').trim().toLowerCase();
    this.loginAttempts.assertAllowed(attemptKey);
    if (!user?.motDePasseHash) {
      this.loginAttempts.recordFailure(attemptKey);
      throw appHttpException('AUTH_INVALID_CREDENTIALS');
    }

    this.assertActiveUser(user);

    const isValidPassword = await this.passwordHashService.compare(
      command.password,
      user.motDePasseHash,
    );
    if (!isValidPassword) {
      this.loginAttempts.recordFailure(attemptKey);
      throw appHttpException('AUTH_INVALID_CREDENTIALS');
    }
    this.loginAttempts.reset(attemptKey);

    const { accessToken, refreshToken } =
      await this.issueTokensAndPersistSession(user, context);

    return {
      accessToken,
      refreshToken,
      user: AuthMapper.toApiUser(user),
    };
  }

  async refresh(refreshToken: string, context: AuthSessionContext = {}) {
    const session = await this.refreshSessionService.assertValid(refreshToken);
    let payload: Awaited<ReturnType<JwtTokenService['verifyRefreshToken']>>;
    try {
      payload = await this.jwtTokenService.verifyRefreshToken(refreshToken);
    } catch {
      throw appHttpException('AUTH_REFRESH_TOKEN_INVALID');
    }
    if (session.utilisateurId !== payload.sub) {
      throw appHttpException('AUTH_REFRESH_TOKEN_INVALID');
    }

    const user = await this.authRepository.findById(payload.sub);
    if (!user) {
      throw appHttpException('AUTH_REFRESH_TOKEN_INVALID');
    }

    this.assertActiveUser(user);

    const newTokens = await this.jwtTokenService.issueTokens({
      sub: user.id,
      role: user.role,
      phoneNumber: user.numeroTelephone,
    });
    await this.refreshSessionService.rotate(
      session.id,
      user.id,
      newTokens.refreshToken,
      this.jwtTokenService.getRefreshTokenExpiryDate(),
      this.buildSessionMetadata(context.userAgent),
    );

    return {
      ...newTokens,
      user: AuthMapper.toApiUserWithEmail(user),
    };
  }

  async loginWithGoogle(idToken: string, context: AuthSessionContext = {}) {
    const googlePayload = await this.googleAuthService.verifyIdToken(idToken);
    const email = googlePayload.email?.toLowerCase();
    if (!email) {
      throw appHttpException('AUTH_GOOGLE_ACCOUNT_INVALID');
    }

    let user = await this.authRepository.findByGoogleIdentity(
      googlePayload.sub,
    );
    user ??= await this.authRepository.findByEmail(email);
    if (!user) {
      user = await this.authRepository.createGoogleClient({
        email,
        name: googlePayload.name?.trim() || email.split('@')[0],
        googleSub: googlePayload.sub,
        avatarUrl: googlePayload.picture,
      });
    }

    if (!user) {
      throw appHttpException('SYSTEM_INTERNAL_SERVER_ERROR');
    }

    this.assertActiveUser(user);

    if (user.identifiantOauth !== googlePayload.sub) {
      await this.authRepository.linkGoogleIdentity(user.id, googlePayload.sub);
    }
    const { accessToken, refreshToken } =
      await this.issueTokensAndPersistSession(user, context);

    return {
      accessToken,
      refreshToken,
      user: AuthMapper.toApiUserWithEmail(user),
    };
  }

  async loginWithApple(
    idToken: string,
    name: string | undefined,
    context: AuthSessionContext = {},
  ) {
    const applePayload = await this.appleAuthService.verifyIdToken(idToken);
    const email = applePayload.email.toLowerCase();

    let user = await this.authRepository.findByAppleIdentity(applePayload.sub);
    user ??= await this.authRepository.findByEmail(email);
    if (!user) {
      user = await this.authRepository.createAppleClient({
        email,
        name: name?.trim() || email.split('@')[0],
        appleSub: applePayload.sub,
      });
    }

    if (!user) throw appHttpException('SYSTEM_INTERNAL_SERVER_ERROR');
    this.assertActiveUser(user);

    if (user.identifiantApple !== applePayload.sub) {
      await this.authRepository.linkAppleIdentity(user.id, applePayload.sub);
    }

    const { accessToken, refreshToken } =
      await this.issueTokensAndPersistSession(user, context);
    return {
      accessToken,
      refreshToken,
      user: AuthMapper.toApiUserWithEmail(user),
    };
  }

  async logout(refreshToken: string) {
    await this.refreshSessionService.revoke(refreshToken);
    return {
      message: appMessage('AUTH_LOGOUT_SUCCESS').message,
    };
  }

  async getProfile(userId: string) {
    const user = await this.authRepository.findPublicProfileById(userId);
    if (!user) {
      throw appHttpException('AUTH_USER_NOT_FOUND');
    }

    return user;
  }

  private async issueTokensAndPersistSession(
    user: AuthUserSummary,
    context: AuthSessionContext = {},
  ) {
    const tokens = await this.jwtTokenService.issueTokens({
      sub: user.id,
      role: user.role,
      phoneNumber: user.numeroTelephone,
    });

    await this.refreshSessionService.persist(
      user.id,
      tokens.refreshToken,
      this.jwtTokenService.getRefreshTokenExpiryDate(),
      this.buildSessionMetadata(context.userAgent),
    );

    return tokens;
  }

  private buildSessionMetadata(userAgent?: string): {
    platform: 'web' | 'ios' | 'android';
    userAgent?: string;
  } {
    return {
      platform: this.classifyClientPlatform(userAgent),
      userAgent,
    };
  }

  private classifyClientPlatform(
    userAgent?: string,
  ): 'web' | 'ios' | 'android' {
    const value = (userAgent ?? '').toLowerCase();
    if (value.includes('jokko-ios') || value.includes('jokko-dimbali-ios')) {
      return 'ios';
    }
    if (
      value.includes('jokko-android') ||
      value.includes('jokko-dimbali-android')
    ) {
      return 'android';
    }
    return 'web';
  }

  private normalizePhoneNumber(phoneNumber: string): string {
    try {
      return this.phoneNumberValidator.normalizeOrThrow(phoneNumber);
    } catch (error) {
      if (error instanceof DomainValidationError) {
        throw appHttpException(error.code as AppMessageKey);
      }
      throw error;
    }
  }

  private async findUserWithPasswordByLoginIdentifier(command: LoginCommand) {
    const identifier = (command.identifier ?? command.phoneNumber ?? '').trim();

    if (identifier.includes('@')) {
      const email = normalizeEmail(identifier);
      if (!email) {
        throw appHttpException('AUTH_INVALID_CREDENTIALS');
      }

      return this.authRepository.findWithPasswordByEmail(email);
    }

    const phoneNumber = this.normalizePhoneNumber(identifier);
    return this.authRepository.findWithPasswordByPhoneNumber(phoneNumber);
  }

  private assertActiveUser(user: AuthUserSummary): void {
    if (!user.estActif) {
      throw appHttpException('AUTH_ACCOUNT_INACTIVE');
    }
  }
}
