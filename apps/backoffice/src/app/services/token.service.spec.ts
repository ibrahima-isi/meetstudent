import { admin, legacySession, publish, sessionKey, stored } from '@services/session.fixture';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TokenService } from './token.service';
import { provideRouter } from '@angular/router';
import { App } from '../app';

describe('TokenService', () => {
  const create = () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter([])] });
    return TestBed.inject(TokenService);
  };

  const resetStorage = () => {
    localStorage.clear();
    sessionStorage.clear();
  };
  beforeEach(resetStorage);
  afterEach(resetStorage);

  it('keeps another account isolated before and after refusing it, even after reloading', () => {
    const tokens = create();
    tokens.startSession(admin, 'a', 'r');
    publish({ user: { ...admin, id: 2 }, sessionId: 'other', token: 'b', refreshToken: 's' });
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: sessionKey }));

    expect(create().isAuthenticated()).toBeFalse();
    const app = TestBed.createComponent(App);
    app.detectChanges();
    const buttons: NodeListOf<HTMLButtonElement> = app.nativeElement.querySelectorAll('button');
    const decline = Array.from(buttons).find(button => button.textContent.trim() === 'Refuser');
    expect(decline).toBeDefined();
    decline?.click();

    const reloaded = create();
    const isolated = TestBed.createComponent(App);
    isolated.detectChanges();
    expect(reloaded.user()).toBeNull();
    expect(reloaded.token()).toBeNull();
    expect(isolated.nativeElement.querySelector('router-outlet')).toBeNull();
    expect(isolated.nativeElement.textContent).toContain('Continuer avec le nouveau compte');
    expect(isolated.nativeElement.textContent).toContain('Fermer cet onglet');
    expect(stored()?.token).toBe('b');
  });

  it('requires a new decision if the pending session changes, but keeps consent across rotation', () => {
    const tokens = create();
    tokens.startSession(admin, 'a', 'r');
    publish({ user: { ...admin, id: 2 }, sessionId: 'second', token: 'b', refreshToken: 's' });
    tokens.syncFromStorage();
    tokens.declineAccount();

    publish({ sessionId: 'third' });
    expect(tokens.acceptAccount()).toBeFalse();
    expect(tokens.declined()).toBeFalse();
    expect(tokens.acceptAccount()).toBeTrue();
    publish({ token: 'rotated' });
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: sessionKey }));
    expect(tokens.token()).toBeNull();
    expect(create().token()).toBe('rotated');
  });

  for (const denied of ['read', 'write']) {
    it(`keeps the shared session isolated if tab storage denies a ${denied} on reload and consent`, () => {
      create().startSession(admin, 'a', 'r');
      sessionStorage.clear();
      if (denied === 'read') {
        const read = Storage.prototype.getItem;
        spyOn(Storage.prototype, 'getItem').and.callFake(function (this: Storage, key) {
          if (this === sessionStorage) throw new DOMException('Denied', 'SecurityError');
          return read.call(this, key);
        });
      } else {
        const write = Storage.prototype.setItem;
        spyOn(Storage.prototype, 'setItem').and.callFake(function (this: Storage, key, value) {
          if (this === sessionStorage) throw new DOMException('Full', 'QuotaExceededError');
          write.call(this, key, value);
        });
      }

      const tokens = create();
      expect(tokens.transition()).toBe('switch');
      expect(tokens.user()).toBeNull();
      expect(tokens.token()).toBeNull();
      tokens.declineAccount();
      expect(tokens.acceptAccount()).toBeFalse();
      expect(create().isAuthenticated()).toBeFalse();
      expect(stored()?.token).toBe('a');
      expect(stored()?.refreshToken).toBe('r');
    });
  }

  it('preserves a refusal after tab storage recovers before the decision', () => {
    create().startSession(admin, 'a', 'r');
    sessionStorage.clear();
    const write = Storage.prototype.setItem;
    const denied = spyOn(Storage.prototype, 'setItem').and.callFake(function (this: Storage, key, value) {
      if (this === sessionStorage) throw new DOMException('Full', 'QuotaExceededError');
      write.call(this, key, value);
    });
    const pending = create();
    expect(pending.transition()).toBe('switch');
    denied.and.callThrough();
    pending.declineAccount();

    const reloaded = create();
    expect(reloaded.isAuthenticated()).toBeFalse();
    expect(reloaded.declined()).toBeTrue();
    expect(reloaded.acceptAccount()).toBeTrue();
    expect(create().token()).toBe('a');
  });

  it('starts anonymous', () => {
    const tokens = create();
    expect(tokens.isAuthenticated()).toBeFalse();
    expect(tokens.isAdmin()).toBeFalse();
  });

  it('persists tokens and user, and restores them in a new instance', () => {
    const tokens = create();
    tokens.startSession(admin, 'a', 'r');

    const reloaded = create();
    expect(reloaded.token()).toBe('a');
    expect(reloaded.refreshToken()).toBe('r');
    expect(reloaded.user()).toEqual(admin);
    expect(reloaded.isAuthenticated()).toBeTrue();
    expect(reloaded.isAdmin()).toBeTrue();
  });

  it('adopts the rotated pair and then signs out when another tab clears storage', () => {
    const tokens = create();
    tokens.startSession(admin, 'a', 'r');
    publish({ token: 'new', refreshToken: 'rotated' });
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: sessionKey }));

    expect(tokens.token()).toBe('new');
    expect(tokens.refreshToken()).toBe('rotated');
    expect(tokens.isAdmin()).toBeTrue();

    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage }));
    expect(tokens.isAuthenticated()).toBeFalse();
    expect(tokens.user()).toBeNull();
  });

  it('is not admin for another role', () => {
    const tokens = create();
    tokens.startSession({ ...admin, role: { name: 'ROLE_STUDENT' } }, 'a', 'r');
    expect(tokens.isAdmin()).toBeFalse();
  });

  it('clear wipes signals and storage', () => {
    const tokens = create();
    tokens.startSession(admin, 'a', 'r');
    tokens.clear();

    expect(tokens.token()).toBeNull();
    expect(tokens.user()).toBeNull();
    expect(stored()).toBeNull();
  });

  it('migrates a complete legacy admin once, ignoring stale keys after damage or logout', () => {
    legacySession();
    const migrated = create();
    expect(migrated.token()).toBe('old-access');
    expect(migrated.refreshToken()).toBe('old-refresh');
    expect(migrated.sessionId()).toBeNull();
    expect(migrated.user()).toEqual(admin);
    expect(localStorage.getItem('auth_token')).toBeNull();
    expect(localStorage.getItem('auth_refresh_token')).toBeNull();
    expect(localStorage.getItem('auth_user')).toBeNull();
    migrated.setTokens('new', 'rotated');
    expect(create().token()).toBe('new');

    legacySession();
    localStorage.setItem(sessionKey, '{bad json');
    expect(create().token()).toBeNull();
    localStorage.removeItem(sessionKey);
    expect(create().user()).toBeNull();
  });

  it('never falls back to stale split keys after an existing snapshot is removed', () => {
    legacySession();
    publish({ user: admin, token: 'winner', refreshToken: 'new', sessionId: 'winner' });
    expect(create().token()).toBe('winner');
    localStorage.removeItem(sessionKey);
    expect(create().token()).toBeNull();
  });

  it('never restores split credentials when the snapshot is unreadable', () => {
    legacySession();
    const read = Storage.prototype.getItem;
    spyOn(Storage.prototype, 'getItem').and.callFake(function (this: Storage, key) {
      if (this === localStorage && key === sessionKey) throw new DOMException('Denied', 'SecurityError');
      return read.call(this, key);
    });
    expect(create().token()).toBeNull();
  });

  it('requires fresh consent if the shared login changes after Continue but before reload', () => {
    const tokens = create();
    tokens.startSession(admin, 'a', 'r');
    publish({ user: { ...admin, id: 2 }, sessionId: 'second', token: 'b', refreshToken: 's' });
    tokens.syncFromStorage();
    expect(tokens.acceptAccount()).toBeTrue();
    publish({ sessionId: 'third', token: 'c', refreshToken: 't' });
    expect(create().isAuthenticated()).toBeFalse();
  });

  it('ignores a corrupted stored user', () => {
    localStorage.setItem('auth_user', '{not json');
    expect(create().user()).toBeNull();
  });
});
