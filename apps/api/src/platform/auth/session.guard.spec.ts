import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config/app-config.js';
import { OwnAccount, RequirePermission } from './auth.decorators.js';
import type { AuthenticatedUser } from './auth.types.js';
import { SessionGuard } from './session.guard.js';
import type { SessionService } from './session.service.js';

class Endpoints {
  @RequirePermission('stock.post')
  postStock() {}
  @OwnAccount()
  profile() {}
  forgotten() {}
}
const { postStock, profile, forgotten } = Endpoints.prototype;

const call = (handler: () => void, user: Partial<AuthenticatedUser>) => {
  const sessions = {
    authenticate: async () => ({ mustChangePassword: false, roles: [], ...user }),
  };
  const guard = new SessionGuard(
    new Reflector(),
    sessions as unknown as SessionService,
    loadConfig({}),
  );
  const request = { method: 'GET', headers: { cookie: 'mbms_session=x' } };
  return guard.canActivate({
    getHandler: () => handler,
    getClass: () => Endpoints,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext);
};
const rejection = (code: string) => ({ response: { code } });

describe('SessionGuard', () => {
  it('membuka endpoint hanya untuk role yang berhak', async () => {
    await expect(call(postStock, { roles: ['WAREHOUSE'] })).resolves.toBe(true);
    for (const roles of [[], ['QC'], ['SYSTEM_ADMIN'], ['AUDITOR'], ['TIDAK_DIKENAL']]) {
      await expect(call(postStock, { roles })).rejects.toMatchObject(
        rejection('PERMISSION_DENIED'),
      );
    }
  });

  it('menolak endpoint yang lupa diberi aturan akses', async () => {
    await expect(call(forgotten, { roles: ['WAREHOUSE'] })).rejects.toMatchObject(
      rejection('PERMISSION_DENIED'),
    );
  });

  it('menutup endpoint bisnis sampai password sementara diganti', async () => {
    const user = { mustChangePassword: true, roles: ['WAREHOUSE'] };
    await expect(call(postStock, user)).rejects.toMatchObject(
      rejection('PASSWORD_CHANGE_REQUIRED'),
    );
    await expect(call(profile, user)).resolves.toBe(true);
  });
});
