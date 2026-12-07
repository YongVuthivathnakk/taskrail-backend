import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { MEMBERSHIP_TTL_MS, MembershipService } from './membership.service.js';
import type { TeamRole, UserServiceClient } from './user-service.client.js';

describe('MembershipService', () => {
  const getRole = vi.fn<(teamId: string, userId: string) => Promise<TeamRole | null>>();
  const client = { getRole } as unknown as UserServiceClient;
  let service: MembershipService;

  beforeEach(() => {
    vi.useFakeTimers();
    getRole.mockReset();
    service = new MembershipService(client);
  });

  afterEach(() => vi.useRealTimers());

  it('returns the role of a member', async () => {
    getRole.mockResolvedValue('MEMBER');
    await expect(service.require('t1', 'u1')).resolves.toBe('MEMBER');
    expect(getRole).toHaveBeenCalledWith('t1', 'u1');
  });

  it('404 for a non-member, so the team stays hidden', async () => {
    getRole.mockResolvedValue(null);
    await expect(service.require('t1', 'u1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('403 when the role is not allowed (members cannot manage projects)', async () => {
    getRole.mockResolvedValue('MEMBER');
    await expect(service.require('t1', 'u1', ['OWNER', 'ADMIN'])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    getRole.mockResolvedValue('ADMIN');
    await expect(service.require('t2', 'u1', ['OWNER', 'ADMIN'])).resolves.toBe('ADMIN');
  });

  it('caches a role per user+team until the TTL passes', async () => {
    getRole.mockResolvedValue('ADMIN');
    await service.require('t1', 'u1');
    await service.require('t1', 'u1');
    expect(getRole).toHaveBeenCalledTimes(1);

    await service.require('t2', 'u1'); // other team: separate entry
    expect(getRole).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(MEMBERSHIP_TTL_MS + 1);
    await service.require('t1', 'u1');
    expect(getRole).toHaveBeenCalledTimes(3);
  });

  it('does not cache non-membership, so a newly added member gets in at once', async () => {
    getRole.mockResolvedValueOnce(null).mockResolvedValueOnce('MEMBER');
    await expect(service.require('t1', 'u1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.require('t1', 'u1')).resolves.toBe('MEMBER');
  });

  it('forget / forgetTeam drop cached roles (member removed, team deleted)', async () => {
    getRole.mockResolvedValue('MEMBER');
    await service.require('t1', 'u1');
    await service.require('t1', 'u2');
    service.forget('t1', 'u1');
    await service.require('t1', 'u1');
    expect(getRole).toHaveBeenCalledTimes(3);

    service.forgetTeam('t1');
    await service.require('t1', 'u2');
    expect(getRole).toHaveBeenCalledTimes(4);
  });

  it('surfaces user-service being down instead of granting access', async () => {
    getRole.mockRejectedValue(new Error('down'));
    await expect(service.require('t1', 'u1')).rejects.toThrow('down');
  });
});
