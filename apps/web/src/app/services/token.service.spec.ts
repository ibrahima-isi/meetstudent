import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { User } from '@models/entities';
import { TokenService } from './token.service';

describe('TokenService', () => {
  let tokens: TokenService;
  const key = 'meetstudent:web:session';
  const stored = () => JSON.parse(localStorage.getItem(key)!);
  const update = (changes: object) => otherTabWrites(key, JSON.stringify({ ...stored(), ...changes }));

  function legacy() {
    localStorage.setItem('auth_token', 'access-1');
    localStorage.setItem('refresh_token', 'refresh-1');
    localStorage.setItem('auth_user', JSON.stringify(user('Ada')));
  }

  const user = (firstname: string) => ({ id: 1, firstname, lastname: 'B', email: 'a@b.c', role: { id: 1, name: 'ROLE_STUDENT' } }) as User;

  /** What another tab does: writes to localStorage, which fires `storage` here only (never in the writing tab). */
  function otherTabWrites(key: string, value: string | null) {
    const oldValue = localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: value, storageArea: localStorage }));
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    legacy();
    tokens = TestBed.inject(TokenService);
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('reloading a stored session', () => {
    function reload() {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
      return TestBed.inject(TokenService);
    }

    for (const profile of [null, '{broken', '', 'null', '{}', '{"id":1,"firstname":42}', '{"id":1,"lastname":[]}']) {
      it(`discards only the damaged session when auth_user is ${JSON.stringify(profile)}`, () => {
        localStorage.clear();
        legacy();
        localStorage.setItem('theme', 'dark');
        if (profile === null) localStorage.removeItem('auth_user');
        else localStorage.setItem('auth_user', profile);
        const restored = reload();

        expect(restored.isAuthenticated()).toBeFalse();
        expect(restored.token()).toBeNull();
        expect(restored.refreshToken()).toBeNull();
        expect(restored.user()).toBeNull();
        expect(localStorage.getItem('auth_token')).toBeNull();
        expect(localStorage.getItem('refresh_token')).toBeNull();
        expect(localStorage.getItem('auth_user')).toBeNull();
        expect(localStorage.getItem('theme')).toBe('dark');
      });
    }

    it('requires consent again when a new session arrives before confirmation', () => {
      tokens.startSession(user('Ada'), 'access', 'refresh');
      update({ sessionId: 'second', user: { id: 2 }, token: 'other', refreshToken: 'other-refresh' });
      expect(tokens.transition()).toBe('switch');
      localStorage.setItem(key, JSON.stringify({ ...stored(), sessionId: 'third' }));
      expect(tokens.acceptSwitch()).toBeFalse();
      expect(tokens.isAuthenticated()).toBeFalse();
      expect(tokens.acceptSwitch()).toBeTrue();
      expect(reload().user()?.id).toBe(2);
    });

    it('requires consent again if the accepted account signs in again before the page loads', () => {
      update({ sessionId: 'second', user: { id: 2 }, token: 'other', refreshToken: 'other-refresh' });
      tokens.declineSwitch();
      expect(tokens.acceptSwitch()).toBeTrue();
      localStorage.setItem(key, JSON.stringify({ ...stored(), sessionId: 'third' }));
      const restored = reload();
      expect(restored.transition()).toBe('switch');
      expect(restored.isAuthenticated()).toBeFalse();
      expect(restored.declined()).toBeFalse();
    });

    it('keeps a refusal after tab storage recovers, until the session is accepted', () => {
      sessionStorage.clear();
      const original = Storage.prototype.setItem;
      let denied = true;
      spyOn(Storage.prototype, 'setItem').and.callFake(function(this: Storage, key: string, value: string) {
        if (this === sessionStorage && denied) throw new DOMException('Denied', 'SecurityError');
        original.call(this, key, value);
      });
      const first = reload();
      expect(first.transition()).toBe('switch');
      denied = false;
      first.declineSwitch();

      const next = reload();
      expect(next.transition()).toBe('switch');
      expect(next.declined()).toBeTrue();
      expect(next.isAuthenticated()).toBeFalse();
      expect(next.acceptSwitch()).toBeTrue();
      expect(reload().user()?.id).toBe(1);
    });

    for (const method of ['getItem', 'setItem'] as const) {
      it(`isolates the shared account if sessionStorage.${method} is unavailable`, () => {
        sessionStorage.clear();
        const original = Storage.prototype[method];
        spyOn(Storage.prototype, method).and.callFake(function(this: Storage, key: string, value?: string) {
          if (this === sessionStorage) throw new DOMException('Denied', 'SecurityError');
          return Reflect.apply(original, this, [key, value]);
        });
        const restored = reload();
        expect(restored.transition()).toBe('switch');
        expect(restored.isAuthenticated()).toBeFalse();
        expect(() => restored.declineSwitch()).not.toThrow();
        expect(restored.acceptSwitch()).toBeFalse();
        expect(stored().token).toBe('access-1');
      });
    }

    it('starts signed out if browser policy denies access to shared storage', () => {
      const read = Storage.prototype.getItem;
      spyOn(Storage.prototype, 'getItem').and.callFake(function(this: Storage, key: string) {
        if (this === localStorage) throw new DOMException('Denied', 'SecurityError');
        return read.call(this, key);
      });
      const restored = reload();
      expect(restored.isAuthenticated()).toBeFalse();
      expect(restored.user()).toBeNull();
      expect(restored.captureSession()()).toBeTrue();
    });

    for (const denied of ['snapshot', 'cleanup', 'runtime']) {
      it(`isolates the local document on partial storage denial (${denied}) without clearing the shared login`, () => {
        const original = localStorage.getItem(key);
        const get = Storage.prototype.getItem;
        const remove = Storage.prototype.removeItem;
        const reader = spyOn(Storage.prototype, 'getItem').and.callFake(function(this: Storage, name) {
          if (this === localStorage && name === key && denied !== 'cleanup') throw new DOMException('Denied', 'SecurityError');
          return get.call(this, name);
        });
        spyOn(Storage.prototype, 'removeItem').and.callFake(function(this: Storage, name) {
          if (this === localStorage && name === 'auth_user' && denied === 'cleanup') throw new DOMException('Denied', 'SecurityError');
          remove.call(this, name);
        });
        const current = denied === 'runtime' ? tokens : reload();
        if (denied === 'runtime') expect(current.captureSession()()).toBeFalse();
        expect(current.isAuthenticated()).toBeFalse();
        reader.and.callThrough();
        expect(localStorage.getItem(key)).toBe(original);
      });
    }

    it('keeps an older profile with only an id', () => {
      localStorage.clear();
      legacy();
      localStorage.setItem('auth_user', '{"id":1}');
      const restored = reload();
      expect(restored.user()?.id).toBe(1);
      expect(restored.token()).toBe('access-1');
    });

    for (const damaged of ['{broken', 'null', '{}', null]) {
      it(`does not revive stale credentials after snapshot corruption or removal (${damaged})`, () => {
        legacy();
        if (damaged === null) localStorage.removeItem(key);
        else localStorage.setItem(key, damaged);
        expect(reload().isAuthenticated()).toBeFalse();
        expect(localStorage.getItem(key)).toBeNull();
        expect(reload().isAuthenticated()).toBeFalse();
      });
    }

    it('never revives old keys after a corrupt legacy profile, successful login and logout', () => {
      localStorage.clear();
      legacy();
      localStorage.setItem('auth_user', '{broken');
      const restored = reload();
      expect(restored.isAuthenticated()).toBeFalse();
      restored.startSession(user('Ada'), 'new', 'new-refresh');
      restored.clear();
      legacy();
      expect(reload().isAuthenticated()).toBeFalse();
    });

    it('migrates a legacy session once and preserves rotations during a profile update', () => {
      expect(localStorage.getItem('auth_token')).toBeNull();
      expect(localStorage.getItem('refresh_token')).toBeNull();
      expect(localStorage.getItem('auth_user')).toBeNull();
      localStorage.setItem(key, JSON.stringify({ ...stored(), token: 'rotated', refreshToken: 'new' }));
      tokens.setUser(user('Updated'));
      const restored = reload();
      expect(restored.token()).toBe('rotated');
      expect(restored.refreshToken()).toBe('new');
      expect(restored.user()?.firstname).toBe('Updated');
    });

    it('never republishes the old credentials when another login wins during a profile save', () => {
      const write = Storage.prototype.setItem;
      let raced = false;
      const winner = JSON.stringify({ user: { id: 2 }, token: 'B', refreshToken: 'RB', sessionId: 'second' });
      spyOn(Storage.prototype, 'setItem').and.callFake(function(this: Storage, name, value) {
        if (this === localStorage && !raced) {
          raced = true;
          write.call(this, key, winner);
        }
        write.call(this, name, value);
      });
      tokens.setUser(user('Stale profile'));
      expect(raced).toBeTrue();
      expect(localStorage.getItem(key)).toBe(winner);
      expect(JSON.stringify(localStorage)).not.toContain('Stale profile');
      expect(tokens.transition()).toBe('switch');
      expect(tokens.user()).toBeNull();
    });

    it('persists profile changes across refresh and removes the profile on explicit logout', () => {
      const other = TestBed.runInInjectionContext(() => new TokenService());
      const initial = new Set(Object.keys(localStorage));
      tokens.setUser(user('Updated profile'));
      const profile = Object.keys(localStorage).find(name => !initial.has(name));
      expect(profile).toBeDefined();
      expect(localStorage.getItem(profile!)).not.toContain('refresh-1');
      window.dispatchEvent(new StorageEvent('storage', { key: profile, storageArea: localStorage }));
      expect(other.user()?.firstname).toBe('Updated profile');
      const restored = reload();
      expect(restored.user()?.firstname).toBe('Updated profile');
      restored.setTokens('new', 'fresh');
      expect(restored.user()?.firstname).toBe('Updated profile');
      restored.clear();
      expect(JSON.stringify(localStorage)).not.toContain('Updated profile');
    });

    it('restores both tokens and a readable user', () => {
      const restored = reload();

      expect(restored.token()).toBe('access-1');
      expect(restored.refreshToken()).toBe('refresh-1');
      expect(restored.user()).toEqual(user('Ada'));
    });
  });

  describe('another tab rotates the session', () => {
    it('adopts the new access and refresh tokens', () => {
      update({ token: 'access-2', refreshToken: 'refresh-2' });

      expect(tokens.token()).toBe('access-2');
      expect(tokens.refreshToken()).toBe('refresh-2');
      expect(tokens.isAuthenticated()).toBeTrue();
    });

    it('adopts a refresh token written alone', () => {
      update({ refreshToken: 'refresh-2' });
      expect(tokens.refreshToken()).toBe('refresh-2');
      expect(tokens.token()).toBe('access-1');
    });

    it('adopts the user the other tab saved', () => {
      update({ user: user('Grace') });
      expect(tokens.user()?.firstname).toBe('Grace');
    });

    it('reloads a fresh tab into the session published by another tab', () => {
      tokens.clear();
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
      tokens = TestBed.inject(TokenService);
      update({ sessionId: 'new', token: 'access-9', refreshToken: 'refresh-9', user: user('Ada') });
      expect(tokens.transition()).toBe('reload');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
      expect(TestBed.inject(TokenService).refreshToken()).toBe('refresh-9');
    });

    it('forgets a corrupt snapshot without mixing in the cached user', () => {
      expect(() => otherTabWrites(key, '{not json')).not.toThrow();
      expect(tokens.user()).toBeNull();
      expect(tokens.isAuthenticated()).toBeFalse();
    });
  });

  describe('another tab signs out', () => {
    it('forgets the session when the access token is removed', () => {
      otherTabWrites(key, null);
      expect(tokens.token()).toBeNull();
      expect(tokens.refreshToken()).toBeNull();
      expect(tokens.user()).toBeNull();
    });

    it('forgets the session when storage is cleared altogether', () => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: localStorage }));
      expect(tokens.isAuthenticated()).toBeFalse();
      expect(tokens.user()).toBeNull();
    });

    it('keeps the session when a sign-in is already stored by the time the removal is seen', () => {
      const oldValue = localStorage.getItem(key);
      localStorage.setItem(key, JSON.stringify({ ...stored(), token: 'access-2' }));
      window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: null, storageArea: localStorage }));
      expect(tokens.token()).toBe('access-2');
    });
  });

  describe('what it must not react to', () => {
    it('ignores unrelated keys', () => {
      otherTabWrites('theme', 'dark');
      expect(tokens.token()).toBe('access-1');
      expect(tokens.refreshToken()).toBe('refresh-1');
    });

    it('ignores sessionStorage events', () => {
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'refresh-evil', storageArea: sessionStorage }));
      expect(tokens.refreshToken()).toBe('refresh-1');
    });

    it('stops listening once destroyed', () => {
      TestBed.resetTestingModule();
      update({ refreshToken: 'refresh-late' });
      expect(tokens.refreshToken()).toBe('refresh-1');
    });
  });
});
