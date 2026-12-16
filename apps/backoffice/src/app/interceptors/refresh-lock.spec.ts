import { EnvironmentInjector, createEnvironmentInjector, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, HttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '@services/auth.service';
import { TokenService } from '@services/token.service';
import { jwtInterceptor } from './jwt.interceptor';
import { refreshInterceptor } from './refresh.interceptor';
import { API_URL } from '@services/api-config';

describe('simultaneous 401s in two tabs with Web Locks', () => {
  it('rotates once and completes both reads with the new credentials', async () => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const tab = () => createEnvironmentInjector([
      AuthService, TokenService, { provide: API_URL, useValue: '/api' },
      provideHttpClient(withInterceptors([jwtInterceptor, refreshInterceptor])),
      provideHttpClientTesting(),
    ], TestBed.inject(EnvironmentInjector));
    const first = tab();
    first.get(TokenService).startSession({
      id: 1, firstname: 'Ada', lastname: 'Fall', email: 'ada@example.test', role: { name: 'ROLE_ADMIN' },
    }, 'expired', 'old-secret');
    const tabs = [first, tab()];
    const servers = tabs.map(t => t.get(HttpTestingController));
    const results: string[] = [];
    let rotations = 0;
    try {
      for (const t of tabs) {
        t.get(HttpClient).get<string>('/private').subscribe({ next: value => results.push(value), error: fail });
        t.get(HttpTestingController).expectOne('/private').flush(null, { status: 401, statusText: 'Unauthorized' });
      }
      // Web Locks delivers the callbacks asynchronously. Drain each tab's HTTP
      // requests until both complete, including any unexpected second rotation.
      for (let tick = 0; tick < 100 && results.length < 2; tick++) {
        await new Promise(resolve => setTimeout(resolve, 5));
        for (const server of servers) {
          for (const rotation of server.match('/api/auth/refresh')) {
            rotations++;
            rotation.flush({ accessToken: 'fresh', refreshToken: 'new-secret' });
          }
          for (const retry of server.match('/private')) {
            expect(retry.request.headers.get('Authorization')).toBe('Bearer fresh');
            retry.flush('ok');
          }
        }
      }
      expect(rotations).toBe(1);
      expect(results).toEqual(['ok', 'ok']);
      for (const t of tabs) {
        expect(t.get(TokenService).refreshToken()).toBe('new-secret');
        t.get(HttpTestingController).verify();
      }
    } finally {
      tabs.forEach(t => t.destroy());
      localStorage.clear();
    }
  });
});
