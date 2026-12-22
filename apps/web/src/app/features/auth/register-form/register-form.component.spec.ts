import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { EMPTY, of, throwError } from 'rxjs';
import { provideTransloco, TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { translocoOptions } from '@i18n/transloco.config';
import { RegisterFormComponent } from './register-form.component';
import { Router } from '@angular/router';
import { LocaleService } from '@services/locale.service';
import { AuthService } from '@services/auth.service';
import { environment } from '../../../../environments/environment';

/**
 * The backend binds RegisterRequest, which requires `confirmedPassword` and
 * accepts only STUDENT or EXPERT. Sending `confirmPassword` (or omitting it)
 * makes every signup 400; the selected role must reach the API.
 */
describe('RegisterFormComponent registration payload', () => {
  let fixture: ComponentFixture<RegisterFormComponent>;
  let component: RegisterFormComponent;
  let httpMock: HttpTestingController;
  let login: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [RegisterFormComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideZonelessChangeDetection(),
        // The form navigates to /verify now instead of emitting, so it reaches
        // Router and LocaleService — and LocaleService reaches Transloco.
        provideRouter([]),
        provideTransloco(translocoOptions)
      ],
    });
    fixture = TestBed.createComponent(RegisterFormComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    // A successful signup signs the user in; the payload specs below do not care how.
    login = spyOn(TestBed.inject(AuthService), 'login').and.returnValue(EMPTY);
  });

  afterEach(() => httpMock.verify());

  function fillValidForm() {
    component.step1Form.patchValue({
      firstname: 'Awa',
      lastname: 'Diop',
      email: 'awa@example.com',
      town: 'Dakar'
    });
    component.step2Form.patchValue({
      password: 'sup3rsecret',
      confirmPassword: 'sup3rsecret',
      terms: true
    });
  }

  it('sends confirmedPassword matching the password', () => {
    fillValidForm();
    component.handleSubmit();

    const req = httpMock.expectOne(`${environment.apiUrl}/users`);
    expect(req.request.body.confirmedPassword).toBe('sup3rsecret');
    expect(req.request.body.password).toBe('sup3rsecret');
    req.flush({});
  });

  it('sends the fields the backend RegisterRequest expects', () => {
    fillValidForm();
    component.handleSubmit();

    const req = httpMock.expectOne(`${environment.apiUrl}/users`);
    expect(req.request.body.firstname).toBe('Awa');
    expect(req.request.body.lastname).toBe('Diop');
    expect(req.request.body.email).toBe('awa@example.com');
    req.flush({});
  });

  describe('after a successful registration', () => {
    const user = { id: 3, email: 'awa@example.com' };

    function register() {
      fillValidForm();
      component.handleSubmit();
      httpMock.expectOne(`${environment.apiUrl}/users`).flush({});
    }

    it('signs the user in with the credentials just chosen, then lands on home', () => {
      const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      spyOn(TestBed.inject(LocaleService), 'active').and.returnValue('en');
      login.and.returnValue(of(user));
      register();

      expect(login).toHaveBeenCalledOnceWith('awa@example.com', 'sup3rsecret');
      expect(navigate).toHaveBeenCalledOnceWith(['/', 'en', 'home']);
    });

    it('keeps the automatic sign-in and English route for a teacher', () => {
      const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      spyOn(TestBed.inject(LocaleService), 'active').and.returnValue('en');
      login.and.returnValue(of(user));
      fillValidForm();
      component.setUserType('teacher');
      component.step1Form.patchValue({ specialty: 'Mathématiques' });
      component.handleNextStep();
      expect(component.step()).toBe(2);
      component.handleSubmit();

      const request = httpMock.expectOne(`${environment.apiUrl}/users`);
      expect(request.request.body.role).toBe('ROLE_EXPERT');
      expect(request.request.body.lang).toBe('en');
      request.flush({});

      expect(login).toHaveBeenCalledOnceWith('awa@example.com', 'sup3rsecret');
      expect(navigate).toHaveBeenCalledOnceWith(['/', 'en', 'home']);
    });

    it('goes back to the page the guard interrupted when the visitor came from one', () => {
      const router = TestBed.inject(Router);
      const navigate = spyOn(router, 'navigate').and.resolveTo(true);
      const navigateByUrl = spyOn(router, 'navigateByUrl').and.resolveTo(true);
      TestBed.inject(ActivatedRoute).snapshot.queryParams = { returnUrl: '/fr/schools/4' };
      login.and.returnValue(of(user));
      register();

      expect(navigateByUrl).toHaveBeenCalledOnceWith('/fr/schools/4');
      expect(navigate).not.toHaveBeenCalled();
    });

    it('ignores a returnUrl that leaves the site', () => {
      const router = TestBed.inject(Router);
      const navigate = spyOn(router, 'navigate').and.resolveTo(true);
      const navigateByUrl = spyOn(router, 'navigateByUrl').and.resolveTo(true);
      TestBed.inject(ActivatedRoute).snapshot.queryParams = { returnUrl: '//evil.example' };
      login.and.returnValue(of(user));
      register();

      expect(navigateByUrl).not.toHaveBeenCalled();
      expect((navigate.calls.mostRecent().args[0] as string[]).at(-1)).toBe('home');
    });

    it('falls back to the login page with the success notice when the automatic sign-in fails', () => {
      const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      login.and.returnValue(throwError(() => new Error('nope')));
      register();

      const [commands, extras] = navigate.calls.mostRecent().args;
      expect((commands as string[]).at(-1)).toBe('login');
      expect(extras).toEqual({ queryParams: { registered: '1' } });
    });
  });

  it('sends the current locale as lang, so the confirmation email is in the language being read', () => {
    spyOn(TestBed.inject(LocaleService), 'active').and.returnValue('en');
    fillValidForm();
    component.handleSubmit();

    const req = httpMock.expectOne(`${environment.apiUrl}/users`);
    expect(req.request.body.lang).toBe('en');
    req.flush({});
  });

  it('sends ROLE_EXPERT when the visitor chooses teacher', () => {
    fillValidForm();
    component.setUserType('teacher');
    component.handleSubmit();

    const req = httpMock.expectOne(`${environment.apiUrl}/users`);
    expect(req.request.body.role).toBe('ROLE_EXPERT');
    req.flush({});
  });

  it('sends the trimmed teacher specialty as qualification', () => {
    fillValidForm();
    component.setUserType('teacher');
    component.step1Form.patchValue({ specialty: '  Mathématiques  ' });
    component.handleSubmit();

    const req = httpMock.expectOne(`${environment.apiUrl}/users`);
    expect(req.request.body.role).toBe('ROLE_EXPERT');
    expect(req.request.body.qualification).toBe('Mathématiques');
    req.flush({});
  });

  it('sends ROLE_STUDENT when the visitor chooses student', () => {
    fillValidForm();
    component.setUserType('student');
    component.handleSubmit();

    const req = httpMock.expectOne(`${environment.apiUrl}/users`);
    expect(req.request.body.role).toBe('ROLE_STUDENT');
    req.flush({});
  });

  it('does not send a stale teacher specialty after switching to student', () => {
    fillValidForm();
    component.setUserType('teacher');
    component.step1Form.patchValue({ specialty: 'Mathématiques' });
    component.setUserType('student');
    component.handleSubmit();

    const req = httpMock.expectOne(`${environment.apiUrl}/users`);
    expect(req.request.body.role).toBe('ROLE_STUDENT');
    expect(req.request.body.qualification).toBeUndefined();
    req.flush({});
  });

  // Opposite of the happy path: mismatched passwords must not reach the network.
  it('does not call the API when passwords do not match', () => {
    fillValidForm();
    component.step2Form.patchValue({ confirmPassword: 'different' });
    component.handleSubmit();

    httpMock.expectNone(`${environment.apiUrl}/users`);
    expect(component.error()).toBeTruthy();
  });
});

describe('RegisterFormComponent translations', () => {
  let fixture: ComponentFixture<RegisterFormComponent>;
  let httpMock: HttpTestingController;

  function text(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  async function render(lang: 'fr' | 'en') {
    const transloco = TestBed.inject(TranslocoService);
    // *transloco renders nothing until the dynamic import resolves.
    await firstValueFrom(transloco.load(lang));
    transloco.setActiveLang(lang);
    fixture = TestBed.createComponent(RegisterFormComponent);
    fixture.detectChanges();
    httpMock.expectOne(environment.apiUrl + '/auth/social/providers').flush([]);
    await fixture.whenStable();
  }

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [RegisterFormComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideTransloco(translocoOptions),
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('renders in French, the source language', async () => {
    await render('fr');

    expect(fixture.nativeElement.querySelector('h1').textContent.trim()).toBe('Créer un compte');
    expect(text()).toContain('Étape 1 sur 2 : informations de base');
  });

  it('renders in English when English is active', async () => {
    await render('en');

    expect(fixture.nativeElement.querySelector('h1').textContent.trim()).toBe('Create Account');
    expect(text()).toContain('Step 1 of 2: Basic Information');
  });

  it('explains a password mismatch in the active language', async () => {
    await render('fr');
    const component = fixture.componentInstance;
    component.step.set(2);
    component.step2Form.setValue({ password: 'sup3rsecret', confirmPassword: 'other', terms: true });

    component.handleSubmit();
    await settle();

    expect(text()).toContain('Les mots de passe ne correspondent pas.');
  });

  // Decision 5: ErrorResponse.message is for logs, never for the user.
  it('shows its own failure text, never the API message', async () => {
    await render('en');
    const component = fixture.componentInstance;
    component.step1Form.patchValue({ firstname: 'Awa', lastname: 'Diop', email: 'awa@example.com', town: 'Dakar' });
    component.step.set(2);
    component.step2Form.setValue({ password: 'sup3rsecret', confirmPassword: 'sup3rsecret', terms: true });

    component.handleSubmit();
    httpMock
      .expectOne(`${environment.apiUrl}/users`)
      .flush({ message: 'Email already used (constraint uk_users_email)' }, { status: 409, statusText: 'Conflict' });
    await settle();

    expect(text()).toContain('Registration failed.');
    expect(text()).not.toContain('uk_users_email');
  });

  async function submitWith(body: Record<string, string>) {
    const component = fixture.componentInstance;
    component.step1Form.patchValue({ firstname: 'Awa', lastname: 'Diop', email: 'awa@example.com', town: 'Dakar' });
    component.step.set(2);
    await settle();
    component.step2Form.setValue({ password: 'sup3rsecret', confirmPassword: 'sup3rsecret', terms: true });
    component.handleSubmit();
    httpMock.expectOne(`${environment.apiUrl}/users`).flush(body, { status: 400, statusText: 'Bad Request' });
  }

  it('shows the API email message under the email field, back on step 1', async () => {
    await render('fr');
    await submitWith({ email: 'Cet email est déjà utilisé' });
    await settle();

    const component = fixture.componentInstance;
    expect(component.step()).toBe(1);
    const message = fixture.nativeElement.querySelector('[data-testid="error-email"]') as HTMLElement;
    expect(message.textContent).toContain('Cet email est déjà utilisé');
    expect(text()).not.toContain("L'inscription a échoué");
  });

  it('shows the API confirmedPassword message under the confirmation field', async () => {
    await render('fr');
    await submitWith({ confirmedPassword: 'Les mots de passe ne correspondent pas' });
    await settle();

    const component = fixture.componentInstance;
    expect(component.step()).toBe(2);
    const message = fixture.nativeElement.querySelector('[data-testid="error-confirmedPassword"]') as HTMLElement;
    expect(message.textContent).toContain('Les mots de passe ne correspondent pas');
  });

  it('shows the API role message beside the account type choices', async () => {
    await render('en');
    await submitWith({ role: 'Choose Student or Teacher' });
    await settle();

    expect(fixture.componentInstance.step()).toBe(1);
    const message = fixture.nativeElement.querySelector('[data-testid="error-role"]') as HTMLElement;
    expect(message.textContent).toContain('Choose Student or Teacher');
    fixture.componentInstance.setUserType('teacher');
    await settle();
    expect(fixture.nativeElement.querySelector('[data-testid="error-role"]')).toBeNull();
  });

  it('shows a missing teacher specialty beside the field in French', async () => {
    await render('fr');
    const component = fixture.componentInstance;
    component.step1Form.patchValue({ firstname: 'Awa', lastname: 'Diop', email: 'awa@example.com', town: 'Dakar' });
    component.setUserType('teacher');
    component.handleNextStep();
    await settle();

    expect(component.step()).toBe(1);
    expect((fixture.nativeElement.querySelector('[data-testid="error-specialty"]') as HTMLElement).textContent)
      .toContain('spécialité');
  });

  it('limits teacher specialty to 100 characters and lets a student proceed without it', async () => {
    await render('en');
    const component = fixture.componentInstance;
    component.step1Form.patchValue({ firstname: 'Awa', lastname: 'Diop', email: 'awa@example.com', town: 'Dakar' });
    component.setUserType('teacher');
    component.step1Form.patchValue({ specialty: 'x'.repeat(101) });
    component.handleNextStep();
    await settle();
    expect(component.step()).toBe(1);
    expect((fixture.nativeElement.querySelector('[data-testid="error-specialty"]') as HTMLElement).textContent)
      .toContain('100');

    component.setUserType('student');
    component.step1Form.patchValue({ specialty: '', bacType: 'bac-general', collegeLevel: 'l1' });
    component.handleNextStep();
    await settle();
    expect(component.step()).toBe(2);
  });

  it('shows the API qualification error under specialty and clears it on edit', async () => {
    await render('en');
    const component = fixture.componentInstance;
    component.setUserType('teacher');
    component.step1Form.patchValue({ firstname: 'Awa', lastname: 'Diop', email: 'awa@example.com', town: 'Dakar', specialty: 'Math' });
    component.step.set(2);
    component.step2Form.setValue({ password: 'sup3rsecret', confirmPassword: 'sup3rsecret', terms: true });
    component.handleSubmit();
    httpMock.expectOne(`${environment.apiUrl}/users`)
      .flush({ qualification: 'Specialty is invalid' }, { status: 400, statusText: 'Bad Request' });
    await settle();

    expect(component.step()).toBe(1);
    const field = fixture.nativeElement.querySelector('#specialty') as HTMLInputElement;
    expect(field.getAttribute('aria-describedby')).toBe('specialty-error');
    expect((fixture.nativeElement.querySelector('[data-testid="error-specialty"]') as HTMLElement).textContent)
      .toContain('Specialty is invalid');
    field.focus();
    await settle();
    const error = fixture.nativeElement.querySelector('#specialty-error') as HTMLElement;
    const suggestion = fixture.nativeElement.querySelector('button.w-full.text-left') as HTMLElement;
    expect(suggestion.getBoundingClientRect().top).toBeGreaterThanOrEqual(error.getBoundingClientRect().bottom);
    component.step1Form.get('specialty')?.setValue('Physics');
    await settle();
    expect(fixture.nativeElement.querySelector('[data-testid="error-specialty"]')).toBeNull();
  });

  it('clears a field error as soon as the visitor edits that field', async () => {
    await render('fr');
    await submitWith({ email: 'Cet email est déjà utilisé' });
    await settle();

    fixture.componentInstance.step1Form.get('email')?.setValue('awa2@example.com');
    await settle();

    expect(fixture.nativeElement.querySelector('[data-testid="error-email"]')).toBeNull();
  });

  function bacOptions(): { value: string; label: string }[] {
    const select = fixture.nativeElement.querySelector('select#bacType') as HTMLSelectElement;
    return Array.from(select.options)
      .filter((option) => option.value !== '')
      .map((option) => ({ value: option.value, label: option.textContent!.trim() }));
  }

  it('labels the bac options in French', async () => {
    await render('fr');
    fixture.componentInstance.setUserType('student');
    await settle();

    expect(bacOptions()).toEqual([
      { value: 'bac-general', label: 'Bac Général' },
      { value: 'bac-techno-sti2d', label: 'Bac Technologique - STI2D' },
      { value: 'bac-techno-stmg', label: 'Bac Technologique - STMG' },
      { value: 'bac-pro', label: 'Bac Professionnel' },
    ]);
  });

  it('labels the bac options in English without changing their values', async () => {
    await render('en');
    fixture.componentInstance.setUserType('student');
    await settle();

    expect(bacOptions()).toEqual([
      { value: 'bac-general', label: 'General Baccalaureate' },
      { value: 'bac-techno-sti2d', label: 'Technological Baccalaureate - STI2D' },
      { value: 'bac-techno-stmg', label: 'Technological Baccalaureate - STMG' },
      { value: 'bac-pro', label: 'Vocational Baccalaureate' },
    ]);
    expect(text()).not.toContain('Bac Général');
    expect(text()).not.toContain('Bac Professionnel');
  });

  function collegeLevelOptions(): { value: string; label: string }[] {
    const select = fixture.nativeElement.querySelector('select#collegeLevel') as HTMLSelectElement;
    return Array.from(select.options)
      .filter((option) => option.value !== '')
      .map((option) => ({ value: option.value, label: option.textContent!.trim() }));
  }

  it('labels the college levels in French', async () => {
    await render('fr');
    fixture.componentInstance.setUserType('student');
    await settle();

    expect(collegeLevelOptions()).toEqual([
      { value: 'l1', label: 'Licence 1 (L1)' },
      { value: 'l2', label: 'Licence 2 (L2)' },
      { value: 'm1', label: 'Master 1 (M1)' },
    ]);
  });

  it('labels the college levels in English without changing their values', async () => {
    await render('en');
    fixture.componentInstance.setUserType('student');
    await settle();

    expect(collegeLevelOptions()).toEqual([
      { value: 'l1', label: "Bachelor's year 1 (L1)" },
      { value: 'l2', label: "Bachelor's year 2 (L2)" },
      { value: 'm1', label: "Master's year 1 (M1)" },
    ]);
    expect(text()).not.toContain('Licence 1');
  });
});

describe('RegisterFormComponent restyle', () => {
  let fixture: ComponentFixture<RegisterFormComponent>;

  async function render() {
    const transloco = TestBed.inject(TranslocoService);
    await firstValueFrom(transloco.load('fr'));
    transloco.setActiveLang('fr');
    fixture = TestBed.createComponent(RegisterFormComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function root(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function segments(): HTMLElement[] {
    return Array.from(root().querySelectorAll<HTMLElement>('[data-testid="progress-segment"]'));
  }

  function expectFieldInputs() {
    const fields = Array.from(root().querySelectorAll('input[formControlName], select[formControlName]')).filter(
      (el) => (el as HTMLInputElement).type !== 'checkbox',
    );
    expect(fields.length).toBeGreaterThan(0);
    for (const field of fields) {
      expect(field.classList.contains('field-input')).withContext(field.id).toBeTrue();
    }
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [RegisterFormComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideTransloco(translocoOptions),
      ],
    });
  });

  it('keeps the specialty icon centered on the input when validation text appears', async () => {
    await render();
    fixture.componentInstance.setUserType('teacher');
    fixture.componentInstance.step1Form.get('specialty')!.markAsTouched();
    await settle();
    expect(root().querySelector('#specialty-error')).not.toBeNull();
    const field = root().querySelector<HTMLInputElement>('#specialty')!;
    const box = field.getBoundingClientRect();
    const icon = field.parentElement!.querySelector('svg')!.getBoundingClientRect();
    expect(Math.abs(icon.top + icon.height / 2 - box.top - box.height / 2)).toBeLessThan(1);
    expect(box.left + parseFloat(getComputedStyle(field).paddingLeft) - icon.right).toBeGreaterThanOrEqual(8);
  });

  it('styles every step 1 field with field-input and the next button as a large primary button', async () => {
    await render();
    fixture.componentInstance.setUserType('student');
    await settle();
    expectFieldInputs();
    fixture.componentInstance.setUserType('teacher');
    await settle();
    expectFieldInputs();

    const submit = root().querySelector('form button[type="submit"]') as HTMLElement;
    for (const cls of ['btn', 'btn-primary', 'btn-lg']) {
      expect(submit.classList.contains(cls)).withContext(cls).toBeTrue();
    }
  });

  it('styles every step 2 field with field-input and the submit button as a large primary button', async () => {
    await render();
    fixture.componentInstance.step.set(2);
    await settle();
    expectFieldInputs();

    const submit = root().querySelector('form button[type="submit"]') as HTMLElement;
    for (const cls of ['btn', 'btn-primary', 'btn-lg']) {
      expect(submit.classList.contains(cls)).withContext(cls).toBeTrue();
    }
  });

  it('colours the progress segments with the brand token for reached steps and shows a caption', async () => {
    await render();
    let [first, second] = segments();
    expect(first.classList.contains('bg-brand')).toBeTrue();
    expect(second.classList.contains('bg-muted')).toBeTrue();
    expect(first.getAttribute('aria-current')).toBe('step');
    expect(second.getAttribute('aria-current')).toBeNull();
    expect(root().textContent).toContain('1/2');

    fixture.componentInstance.step.set(2);
    await settle();
    [first, second] = segments();
    expect(first.classList.contains('bg-brand')).toBeTrue();
    expect(second.classList.contains('bg-brand')).toBeTrue();
    expect(first.getAttribute('aria-current')).toBeNull();
    expect(second.getAttribute('aria-current')).toBe('step');
    expect(root().textContent).toContain('2/2');
  });

  it('marks a field with an API error as aria-invalid', async () => {
    await render();
    const component = fixture.componentInstance;
    component.step1Form.patchValue({ firstname: 'Awa', lastname: 'Diop', email: 'awa@example.com', town: 'Dakar' });
    component.step.set(2);
    await settle();
    component.step2Form.setValue({ password: 'sup3rsecret', confirmPassword: 'sup3rsecret', terms: true });
    component.handleSubmit();
    const httpMock = TestBed.inject(HttpTestingController);
    httpMock
      .expectOne(`${environment.apiUrl}/users`)
      .flush({ email: 'Cet email est déjà utilisé' }, { status: 400, statusText: 'Bad Request' });
    await settle();

    expect(root().querySelector('#email')?.getAttribute('aria-invalid')).toBe('true');
    expect(root().querySelector('#town')?.getAttribute('aria-invalid')).toBeNull();
  });
  async function submitWithErrors(body: Record<string, string>) {
    const component = fixture.componentInstance;
    component.step1Form.patchValue({ firstname: 'Awa', lastname: 'Diop', email: 'awa@example.com', town: 'Dakar' });
    component.step.set(2);
    await settle();
    component.step2Form.setValue({ password: 'sup3rsecret', confirmPassword: 'sup3rsecret', terms: true });
    component.handleSubmit();
    TestBed.inject(HttpTestingController)
      .expectOne(`${environment.apiUrl}/users`)
      .flush(body, { status: 400, statusText: 'Bad Request' });
    await settle();
  }

  it('wires aria-describedby to the rendered error on step 1 and drops it otherwise', async () => {
    await render();
    expect(root().querySelector('#email')?.getAttribute('aria-describedby')).toBeNull();

    await submitWithErrors({ email: 'Cet email est déjà utilisé', firstname: 'Prénom invalide', lastname: 'Nom invalide' });
    expect(fixture.componentInstance.step()).toBe(1);

    for (const field of ['firstname', 'lastname', 'email']) {
      const describedBy = root().querySelector(`#${field}`)?.getAttribute('aria-describedby');
      expect(describedBy).withContext(field).toBeTruthy();
      const target = root().querySelector(`#${describedBy}`);
      expect(target?.getAttribute('data-testid')).withContext(field).toBe(`error-${field}`);
    }
    expect(root().querySelector('#town')?.getAttribute('aria-describedby')).toBeNull();
  });

  it('wires aria-describedby to the rendered error on step 2', async () => {
    await render();
    await submitWithErrors({ password: 'Trop court', confirmedPassword: 'Différent' });
    expect(fixture.componentInstance.step()).toBe(2);

    const password = root().querySelector('#password')?.getAttribute('aria-describedby');
    const confirm = root().querySelector('#confirmPassword')?.getAttribute('aria-describedby');
    expect(password).toBeTruthy();
    expect(confirm).toBeTruthy();
    expect(root().querySelector(`#${password}`)?.getAttribute('data-testid')).toBe('error-password');
    expect(root().querySelector(`#${confirm}`)?.getAttribute('data-testid')).toBe('error-confirmedPassword');
  });

  it('uses no raw indigo or gray palette classes', async () => {
    await render();
    const component = fixture.componentInstance;
    component.userType.set('teacher');
    await settle();
    component.step.set(2);
    await settle();
    expect(root().innerHTML).not.toMatch(/(indigo|gray)-\d/);
    component.step.set(1);
    await settle();
    component.filteredSpecialties.set(['Mathématiques']);
    component.showSuggestions.set(true);
    await settle();
    expect(root().querySelector('button[type="button"].w-full.text-left')).not.toBeNull();
    expect(root().innerHTML).not.toMatch(/(indigo|gray)-\d/);
    component.step.set(1);
    await settle();
    expect(root().innerHTML).not.toMatch(/(indigo|gray)-\d/);
  });

  it('keeps the selected user type visually distinct from the other', async () => {
    await render();
    fixture.componentInstance.setUserType('student');
    await settle();
    const [student, teacher] = Array.from(root().querySelectorAll<HTMLElement>('button[type="button"]')).slice(0, 2);
    expect(student.className).not.toBe(teacher.className);
    expect(student.classList.contains('border-brand')).toBeTrue();
    expect(teacher.classList.contains('border-brand')).toBeFalse();
  });

  it('tints the terms checkbox with the brand colour', async () => {
    await render();
    fixture.componentInstance.step.set(2);
    await settle();
    expect(root().querySelector('#terms')?.classList.contains('accent-brand')).toBeTrue();
  });
  it('announces the failure banner with role="alert"', async () => {
    await render();
    const component = fixture.componentInstance;
    component.step1Form.patchValue({ firstname: 'Awa', lastname: 'Diop', email: 'awa@example.com', town: 'Dakar' });
    component.step.set(2);
    await settle();
    component.step2Form.setValue({ password: 'sup3rsecret', confirmPassword: 'sup3rsecret', terms: true });
    component.handleSubmit();
    TestBed.inject(HttpTestingController)
      .expectOne(`${environment.apiUrl}/users`)
      .flush({}, { status: 500, statusText: 'Server Error' });
    await settle();

    const banner = Array.from(root().querySelectorAll('[role="alert"]')).find((b) =>
      b.textContent?.includes("L'inscription a échoué"),
    );
    expect(banner).toBeDefined();
  });

  it('gives the browser autocomplete hints', async () => {
    await render();
    const ac = (id: string) => root().querySelector(`#${id}`)?.getAttribute('autocomplete');
    expect(ac('firstname')).toBe('given-name');
    expect(ac('lastname')).toBe('family-name');
    expect(ac('email')).toBe('email');
    fixture.componentInstance.step.set(2);
    await settle();
    expect(ac('password')).toBe('new-password');
    expect(ac('confirmPassword')).toBe('new-password');
  });
});
