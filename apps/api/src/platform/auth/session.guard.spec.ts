import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config/app-config.js';
import { AllowedBeforePasswordChange } from './auth.decorators.js';
import { SessionGuard } from './session.guard.js';
import type { SessionService } from './session.service.js';

class Endpoints {
  business() {}
  @AllowedBeforePasswordChange()
  profile() {}
}

const call = (handler: () => void, mustChangePassword: boolean) => {
  const sessions = { authenticate: async () => ({ mustChangePassword }) };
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

describe('SessionGuard untuk user yang wajib ganti password', () => {
  const { business, profile } = Endpoints.prototype;

  it('menutup endpoint bisnis', async () => {
    await expect(call(business, true)).rejects.toMatchObject({
      response: { code: 'PASSWORD_CHANGE_REQUIRED' },
    });
    await expect(call(business, false)).resolves.toBe(true);
  });

  it('tetap membuka endpoint yang ditandai', async () => {
    await expect(call(profile, true)).resolves.toBe(true);
  });
});
