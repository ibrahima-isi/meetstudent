import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';

export function createCredentials() {
  const credentials = {};
  for (const role of ['ADMIN', 'STUDENT', 'SWITCH_ADMIN', 'SWITCH_STUDENT']) {
    credentials[role + '_EMAIL'] = randomBytes(24).toString('hex') + '@example.test';
    credentials[role + '_PASSWORD'] = randomBytes(24).toString('hex');
  }
  return credentials;
}

export function redactCredentials(line, credentials) {
  const values = new Set(Object.values(credentials).flatMap(value =>
    [value, encodeURIComponent(value), encodeURI(value)]));
  for (const value of [...values].sort((a, b) => b.length - a.length)) {
    line = line.replaceAll(value, '[redacted]');
  }
  return line;
}

export function playwrightEnvironment(environment) {
  const clean = { ...environment };
  delete clean.DEBUG;
  delete clean.PWDEBUG;
  return clean;
}

export function redactOutput(streams, credentials, writeLine) {
  return Promise.all(streams.map(async stream => {
    const lines = createInterface({ input: stream });
    for await (const line of lines) writeLine(redactCredentials(line, credentials));
  }));
}
