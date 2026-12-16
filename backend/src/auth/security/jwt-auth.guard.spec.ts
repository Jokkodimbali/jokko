import type { ExecutionContext } from '@nestjs/common';
import { appMessage } from '../../core/http/app-http.exception';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const verifyAsync = jest.fn();
  const isActive = jest.fn();
  const configService = { get: jest.fn().mockReturnValue('access-key') };
  let guard: JwtAuthGuard;

  const contextFor = (request: Record<string, unknown>) =>
    ({
      switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jest.resetAllMocks();
    configService.get.mockReturnValue('access-key');
    guard = new JwtAuthGuard(
      { verifyAsync } as never,
      configService as never,
      { isActive } as never,
    );
  });

  it('lets an active account through and exposes the token payload', async () => {
    const payload = { sub: 'u1', role: 'CLIENT', phoneNumber: '+221770000000' };
    verifyAsync.mockResolvedValue(payload);
    isActive.mockResolvedValue(true);
    const request: Record<string, unknown> = {
      headers: { authorization: 'Bearer good-token' },
    };

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);

    expect(request.user).toBe(payload);
    expect(isActive).toHaveBeenCalledWith('u1');
  });

  it('rejects a blocked account even though its token is still valid', async () => {
    verifyAsync.mockResolvedValue({ sub: 'u1', role: 'CLIENT' });
    isActive.mockResolvedValue(false);
    const request: Record<string, unknown> = {
      headers: { authorization: 'Bearer good-token' },
    };

    await expect(guard.canActivate(contextFor(request))).rejects.toMatchObject({
      message: appMessage('AUTH_ACCOUNT_INACTIVE').message,
    });
    expect(request.user).toBeUndefined();
  });

  it('rejects an invalid token without looking the account up', async () => {
    verifyAsync.mockRejectedValue(new Error('jwt expired'));

    await expect(
      guard.canActivate(
        contextFor({ headers: { authorization: 'Bearer bad-token' } }),
      ),
    ).rejects.toMatchObject({
      message: appMessage('AUTH_TOKEN_INVALID').message,
    });
    expect(isActive).not.toHaveBeenCalled();
  });

  it('rejects a request without any token', async () => {
    await expect(
      guard.canActivate(contextFor({ headers: {} })),
    ).rejects.toMatchObject({
      message: appMessage('AUTH_TOKEN_MISSING').message,
    });
    expect(verifyAsync).not.toHaveBeenCalled();
  });

  it('reads the token from the access cookie when there is no header', async () => {
    verifyAsync.mockResolvedValue({ sub: 'u1', role: 'CLIENT' });
    isActive.mockResolvedValue(true);

    await guard.canActivate(
      contextFor({
        headers: { cookie: 'other=1; jokko_access_token=cookie%20token' },
      }),
    );

    expect(verifyAsync).toHaveBeenCalledWith(
      'cookie token',
      expect.any(Object),
    );
  });

  it('does not swallow a failure of the status lookup as an auth error', async () => {
    verifyAsync.mockResolvedValue({ sub: 'u1', role: 'CLIENT' });
    isActive.mockRejectedValue(new Error('db down'));

    await expect(
      guard.canActivate(
        contextFor({ headers: { authorization: 'Bearer good-token' } }),
      ),
    ).rejects.toThrow('db down');
  });
});
