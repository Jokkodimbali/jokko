import { ConflictException } from '@nestjs/common';
import { CallsGateway } from './calls.gateway';

describe('CallsGateway answers', () => {
  const signal = {
    callId: 'call-1',
    conversationId: 'conversation-1',
    kind: 'VOICE' as const,
    callerId: 'caller',
    recipientId: 'recipient',
  };

  function setup(calls: object, connected: string[] = []) {
    const emit = jest.fn();
    const to = jest.fn(() => ({ emit }));
    const server = {
      to,
      in: (room: string) => ({
        fetchSockets: () =>
          Promise.resolve(connected.includes(room) ? [{}] : []),
      }),
    };
    const gateway = new CallsGateway(
      {
        verifyAsync: jest.fn().mockResolvedValue({ sub: 'recipient' }),
      } as never,
      { get: jest.fn() } as never,
      { assertUserCanCall: jest.fn(), ...calls } as never,
    );
    gateway.server = server as never;
    const client = (sub: string) =>
      ({
        data: { user: { sub } },
        handshake: { auth: { token: 'token' } },
        join: jest.fn(),
        disconnect: jest.fn(),
        to,
      }) as never;
    return { gateway, client, emit, to };
  }

  it('tells the caller whether the other phone can ring at all', async () => {
    const calls = { initiate: jest.fn().mockResolvedValue(signal) };
    const away = setup(calls);
    await expect(
      away.gateway.initiate(away.client('caller'), signal),
    ).resolves.toEqual({
      ok: true,
      data: { ...signal, recipientOnline: false },
    });

    const online = setup(calls, ['user:recipient']);
    await expect(
      online.gateway.initiate(online.client('caller'), signal),
    ).resolves.toEqual({
      ok: true,
      data: { ...signal, recipientOnline: true },
    });
  });

  it('tells the caller when the person called comes back and hears the ring', async () => {
    const ringing = { ...signal, status: 'RINGING', direction: 'INCOMING' };
    const { gateway, client, emit, to } = setup({
      getActiveCall: jest.fn().mockResolvedValue(ringing),
    });
    await gateway.handleConnection(client('recipient'));
    await new Promise(setImmediate);
    expect(to).toHaveBeenCalledWith('user:caller');
    expect(emit).toHaveBeenCalledWith('call.ringing', ringing);
  });

  it('answers at once when the call to pick up is already over', async () => {
    const { gateway, client, emit } = setup({
      transition: jest
        .fn()
        .mockRejectedValue(new ConflictException('Déjà terminé.')),
    });
    await expect(gateway.accept(client('recipient'), signal)).resolves.toEqual({
      ok: false,
      message: 'Déjà terminé.',
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it('still answers when something unexpected breaks', async () => {
    const { gateway, client } = setup({
      initiate: jest.fn().mockRejectedValue(new Error('database')),
    });
    const log = jest.spyOn(gateway['logger'], 'error').mockReturnValue();
    await expect(gateway.initiate(client('caller'), signal)).resolves.toEqual({
      ok: false,
    });
    expect(log).toHaveBeenCalledTimes(1);
  });
});
