import { LoginAttemptLimiter } from './login-attempt-limiter';

describe('LoginAttemptLimiter', () => {
  afterEach(() => jest.useRealTimers());

  const fail = (limiter: LoginAttemptLimiter, times: number) => {
    for (let i = 0; i < times; i++) limiter.recordFailure('+221770000000');
  };

  it('blocks an account after ten failures, others stay usable', () => {
    const limiter = new LoginAttemptLimiter();
    fail(limiter, 9);
    expect(() => limiter.assertAllowed('+221770000000')).not.toThrow();

    fail(limiter, 1);

    expect(() => limiter.assertAllowed('+221770000000')).toThrow();
    expect(() => limiter.assertAllowed('+221771111111')).not.toThrow();
  });

  it('opens again after fifteen minutes', () => {
    jest.useFakeTimers();
    const limiter = new LoginAttemptLimiter();
    fail(limiter, 10);

    jest.advanceTimersByTime(15 * 60_000);

    expect(() => limiter.assertAllowed('+221770000000')).not.toThrow();
  });

  it('forgets the failures after a successful sign-in', () => {
    const limiter = new LoginAttemptLimiter();
    fail(limiter, 9);

    limiter.reset('+221770000000');
    fail(limiter, 1);

    expect(() => limiter.assertAllowed('+221770000000')).not.toThrow();
  });
});
