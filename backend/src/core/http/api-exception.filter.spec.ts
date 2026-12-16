import { type ArgumentsHost, HttpException, Logger } from '@nestjs/common';
import { ApiExceptionFilter } from './api-exception.filter';

function run(exception: unknown) {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status, locals: {} }),
      getRequest: () => ({ method: 'GET', url: '/api/v1/x?token=secret' }),
    }),
  } as unknown as ArgumentsHost;

  new ApiExceptionFilter().catch(exception, host);

  const calls = json.mock.calls as Array<[{ errorCode: string }]>;
  return {
    status: (status.mock.calls as number[][])[0][0],
    body: calls[0][0],
  };
}

function prismaError(code: string): Error {
  return Object.assign(new Error(code), {
    name: 'PrismaClientKnownRequestError',
    code,
  });
}

describe('ApiExceptionFilter', () => {
  let logged: jest.SpyInstance;

  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => logged.mockRestore());

  it.each([
    ['P2007', 400, 'VALIDATION_REQUEST_INVALID'],
    ['P2023', 400, 'VALIDATION_REQUEST_INVALID'],
    ['P2025', 404, 'SYSTEM_RESOURCE_NOT_FOUND'],
    ['P2002', 409, 'SYSTEM_RESOURCE_CONFLICT'],
  ])('maps database error %s to %i', (code, status, errorCode) => {
    const result = run(prismaError(code));

    expect(result.status).toBe(status);
    expect(result.body.errorCode).toBe(errorCode);
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    [404, 'SYSTEM_RESOURCE_NOT_FOUND'],
    [429, 'SYSTEM_TOO_MANY_REQUESTS'],
  ])('gives framework error %i an application code', (status, errorCode) => {
    const result = run(new HttpException('framework', status));

    expect(result.status).toBe(status);
    expect(result.body.errorCode).toBe(errorCode);
  });

  it('logs unexpected errors without the query string', () => {
    const result = run(new Error('boom'));

    expect(result.status).toBe(500);
    expect(logged).toHaveBeenCalledWith(
      'GET /api/v1/x -> 500',
      expect.stringContaining('boom'),
    );
  });
});
