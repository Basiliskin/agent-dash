import type { Provider } from '@nestjs/common';
import { remoteLogin } from './infrastructure/password.js';

/** Remote access's host and login keys, or null when it is off; main.ts hands it to the login check. */
export const REMOTE_LOGIN = Symbol('REMOTE_LOGIN');

/** The login for remote access, from the config. */
export function remoteAccessProviders(config: symbol): Provider[] {
  return [{ provide: REMOTE_LOGIN, useFactory: remoteLogin, inject: [config] }];
}
