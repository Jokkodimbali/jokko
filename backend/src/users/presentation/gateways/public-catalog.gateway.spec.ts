import { type ConfigService } from '@nestjs/config';
import { type JwtService } from '@nestjs/jwt';
import { type Server, type Socket } from 'socket.io';
import { type UsersRepositoryPort } from '../../application/ports/users-repository.port';
import {
  CATALOG_MEMBERS_ROOM,
  MAX_PRESENCE_ENTRIES,
  PublicCatalogGateway,
} from './public-catalog.gateway';

function setup(options: { visible?: boolean } = {}) {
  const membersEmit = jest.fn();
  const server = {
    emit: jest.fn(),
    to: jest.fn().mockReturnValue({ emit: membersEmit }),
  };
  const jwt = {
    verifyAsync: jest
      .fn()
      .mockImplementation((token: string) =>
        token === 'valid'
          ? Promise.resolve({ sub: 'user-1' })
          : Promise.reject(new Error('bad')),
      ),
  };
  const config = { get: jest.fn().mockReturnValue('test-key') };
  const usersRepository = {
    isProfessionalPubliclyVisible: jest
      .fn()
      .mockResolvedValue(options.visible !== false),
  };
  const gateway = new PublicCatalogGateway(
    jwt as unknown as JwtService,
    config as unknown as ConfigService,
    usersRepository as unknown as UsersRepositoryPort,
  );
  gateway.server = server as unknown as Server;
  return { gateway, server, membersEmit, usersRepository };
}

function socket(token?: string) {
  return {
    handshake: { auth: token === undefined ? {} : { token } },
    join: jest.fn().mockResolvedValue(undefined),
    emit: jest.fn(),
  } as unknown as Socket & { join: jest.Mock; emit: jest.Mock };
}

describe('PublicCatalogGateway', () => {
  describe('presence snapshot', () => {
    function seeded() {
      const context = setup();
      context.gateway.handleUserPresenceChanged({
        userId: 'client-1',
        isOnline: true,
        changedAt: '2026-01-01T00:00:00Z',
      });
      context.gateway.handlePresenceChanged({
        userId: 'pro-user-1',
        professionalId: 'pro-1',
        isOnline: true,
        status: 'EN_LIGNE',
        lastSeenAt: null,
      });
      return context;
    }

    it('only shows professionals to an anonymous visitor', async () => {
      const { gateway } = seeded();
      const visitor = socket();

      await gateway.handleConnection(visitor);

      const [event, entries] = visitor.emit.mock.calls[0] as [
        string,
        Array<{ userId?: string; professionalId?: string }>,
      ];
      expect(event).toBe('catalog.presence.snapshot');
      expect(entries.every((entry) => Boolean(entry.professionalId))).toBe(
        true,
      );
      expect(entries.map((entry) => entry.userId)).not.toContain('client-1');
      expect(visitor.join).not.toHaveBeenCalled();
    });

    it('also shows other accounts to a member with a valid token', async () => {
      const { gateway } = seeded();
      const member = socket('valid');

      await gateway.handleConnection(member);

      const entries = member.emit.mock.calls[0][1] as Array<{
        userId?: string;
      }>;
      expect(entries.map((entry) => entry.userId)).toContain('client-1');
      expect(member.join).toHaveBeenCalledWith(CATALOG_MEMBERS_ROOM);
    });

    it('treats an invalid token as an anonymous visitor', async () => {
      const { gateway } = seeded();
      const impostor = socket('forged');

      await gateway.handleConnection(impostor);

      expect(impostor.join).not.toHaveBeenCalled();
      const entries = impostor.emit.mock.calls[0][1] as Array<{
        userId?: string;
      }>;
      expect(entries.map((entry) => entry.userId)).not.toContain('client-1');
    });
  });

  describe('presence broadcasts', () => {
    it("sends a client's presence to members only", () => {
      const { gateway, server, membersEmit } = setup();

      gateway.handleUserPresenceChanged({
        userId: 'client-1',
        isOnline: true,
        changedAt: '2026-01-01T00:00:00Z',
      });

      expect(server.emit).not.toHaveBeenCalled();
      expect(server.to).toHaveBeenCalledWith(CATALOG_MEMBERS_ROOM);
      expect(membersEmit).toHaveBeenCalledWith(
        'catalog.presence.changed',
        expect.objectContaining({ userId: 'client-1' }),
      );
    });

    it("sends a professional's presence to everybody", () => {
      const { gateway, server } = setup();

      gateway.handleUserPresenceChanged({
        userId: 'pro-user-1',
        professionalId: 'pro-1',
        isOnline: true,
        changedAt: '2026-01-01T00:00:00Z',
      });

      expect(server.emit).toHaveBeenCalledWith(
        'catalog.presence.changed',
        expect.objectContaining({ professionalId: 'pro-1' }),
      );
    });

    it('keeps the memory bounded', async () => {
      const { gateway } = setup();
      for (let index = 0; index < MAX_PRESENCE_ENTRIES + 50; index += 1) {
        gateway.handleUserPresenceChanged({
          userId: `user-${index}`,
          professionalId: `pro-${index}`,
          isOnline: true,
          changedAt: '2026-01-01T00:00:00Z',
        });
      }
      const member = socket('valid');

      await gateway.handleConnection(member);

      const entries = member.emit.mock.calls[0][1] as unknown[];
      expect(entries.length).toBeLessThanOrEqual(MAX_PRESENCE_ENTRIES);
    });
  });

  describe('account status', () => {
    it("does not broadcast a client's blocked status publicly", () => {
      const { gateway, server, membersEmit } = setup();

      gateway.handleAccountStatusChanged({
        userId: 'client-1',
        professionalId: null,
        active: false,
        changedAt: '2026-01-01T00:00:00Z',
      });

      expect(server.emit).not.toHaveBeenCalled();
      expect(membersEmit).toHaveBeenCalled();
    });

    it('broadcasts a professional being blocked so the catalog can hide them', () => {
      const { gateway, server } = setup();

      gateway.handleAccountStatusChanged({
        userId: 'pro-user-1',
        professionalId: 'pro-1',
        active: false,
        changedAt: '2026-01-01T00:00:00Z',
      });

      expect(server.emit).toHaveBeenCalledWith(
        'catalog.account-status.changed',
        expect.objectContaining({ professionalId: 'pro-1' }),
      );
    });
  });

  describe('profile changes', () => {
    const payload = {
      userId: 'pro-user-1',
      professionalId: 'pro-1',
      address: 'Rue 10, Dakar',
      latitude: 14.7,
      longitude: -17.4,
      changedAt: '2026-01-01T00:00:00Z',
    };

    it('shares the address of a professional the catalog already shows', async () => {
      const { gateway, server } = setup({ visible: true });

      await gateway.handleProfileChanged(payload);

      expect(server.emit).toHaveBeenCalledWith(
        'catalog.profile.changed',
        payload,
      );
    });

    it('never shares the address of a professional who is not public', async () => {
      const { gateway, server } = setup({ visible: false });

      await gateway.handleProfileChanged(payload);

      expect(server.emit).not.toHaveBeenCalled();
    });

    it('fails closed when the visibility check itself fails', async () => {
      const { gateway, server, usersRepository } = setup();
      usersRepository.isProfessionalPubliclyVisible.mockRejectedValue(
        new Error('db'),
      );

      await gateway.handleProfileChanged(payload);

      expect(server.emit).not.toHaveBeenCalled();
    });
  });
});
