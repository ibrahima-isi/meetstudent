import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LanguageService } from './language.service';

describe('Back-office language', () => {
  const setup = () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  };
  beforeEach(setup);

  afterEach(() => {
    localStorage.removeItem('meetstudent:backoffice:language');
    document.documentElement.lang = 'fr';
  });

  it('defaults to French, updates live messages and persists only the locale', () => {
    localStorage.setItem('meetstudent:backoffice:language', 'unknown');
    const lang = TestBed.inject(LanguageService);
    expect(lang.locale()).toBe('fr');
    const error = lang.message();
    error.set('Erreur', 'Error');
    expect(error()).toBe('Erreur');
    lang.setLocale('en');
    expect(document.documentElement.lang).toBe('en');
    expect(error()).toBe('Error');
    expect(localStorage.getItem('meetstudent:backoffice:language')).toBe('en');
    TestBed.resetTestingModule();
    setup();
    expect(TestBed.inject(LanguageService).locale()).toBe('en');
  });

  it('remains usable when storage is blocked', () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('blocked');
    spyOn(Storage.prototype, 'setItem').and.throwError('blocked');
    const lang = TestBed.inject(LanguageService);
    lang.setLocale('en');
    expect(lang.t('Profil', 'Profile')).toBe('Profile');
    expect(lang.formatDate('unknown')).toBe('unknown');
  });
});
