import { LanguageService } from '@services/language.service';
import { fullAdminProvider } from '@services/session.fixture';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ProgramForm } from './program-form';
import { API_URL, SERVER_URL } from '@services/api-config';
import { Program } from '@models/program';
import { School } from '@models/school';

const api = 'http://api.test/api/v1';
const schools: School[] = [
  { id: 3, name: 'Ecole A' },
  { id: 8, name: 'Ecole B' },
];
const existing: Program = {
  id: 7,
  code: 'MST',
  name: 'Master',
  duration: 2,
  schoolId: 8,
  photoMediaId: 4,
  photo: { id: 4, publicUrl: '/uploads/public/p.png' },
};

describe('ProgramForm', () => {
  let fixture: ComponentFixture<ProgramForm>;
  let backend: HttpTestingController;
  let saved: Program[];
  let cancelled: number;

  const el = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(sel: string) => el().querySelector<T>(sel);
  const type = (sel: string, value: string) => {
    const input = q<HTMLInputElement>(sel)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const choose = (value: string) => {
    const select = q<HTMLSelectElement>('#schoolId')!;
    select.value = value;
    select.dispatchEvent(new Event('change'));
  };
  const submit = () => {
    q<HTMLButtonElement>('button[type=submit]')!.click();
    fixture.detectChanges();
  };
  const pick = (f: File) => {
    const dt = new DataTransfer();
    dt.items.add(f);
    const input = q<HTMLInputElement>('#photo')!;
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };
  const png = (name = 'p.png') => new File([new Uint8Array(20)], name, { type: 'image/png' });
  const errorOf = (field: string) => q(`[data-error="${field}"]`)?.textContent?.trim() ?? '';

  function setup(program: Program | null = null, list: School[] = schools) {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(), fullAdminProvider,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: api },
        { provide: SERVER_URL, useValue: 'http://srv.test' },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ProgramForm);
    saved = [];
    cancelled = 0;
    fixture.componentInstance.saved.subscribe((p) => saved.push(p));
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    fixture.componentRef.setInput('program', program);
    fixture.componentRef.setInput('schools', list);
    fixture.detectChanges();
    if (program) {
      backend.expectOne(`${api}/programs/${program.id}/accreditations`).flush([]);
      backend.expectOne((r) => r.url === `${api}/accreditations`).flush({ content: [] });
      fixture.detectChanges();
    }
  }

  afterEach(() => backend.verify());

  it('translates level options and validation without changing the draft', () => {
    setup({ ...existing, level: 'LICENCE' });
    type('#name', 'Économie');
    type('#duration', '0');
    submit();
    expect(errorOf('duration')).toContain('années');
    const lang = TestBed.inject(LanguageService);
    try {
      lang.setLocale('en');
      fixture.detectChanges();
      expect(q('#level option:checked')?.textContent).toContain('Bachelor');
      expect(q<HTMLSelectElement>('#level')?.value).toBe('LICENCE');
      expect(q<HTMLInputElement>('#name')?.value).toBe('Économie');
      expect(errorOf('duration')).toContain('years');
      expect(q('legend')?.textContent).toContain('Accreditations');
    } finally {
      lang.setLocale('fr');
    }
  });

  it('selects a school by name without submitting the typed text or losing its id', () => {
    setup(null, [...schools, ...Array.from({ length: 9 }, (_, i) => ({ id: 10 + i, name: 'Institut ' + i }))]);
    type('#name', 'Master');
    type('#schoolId', 'ÉCOLE B');
    fixture.detectChanges();
    expect(q('#schoolId')!.getAttribute('aria-expanded')).toBe('true');
    q<HTMLElement>('[role=option]')!.click();
    submit();
    const req = backend.expectOne(api + '/programs');
    expect(req.request.body.schoolId).toBe(8);
    req.flush({ id: 1, name: 'Master', schoolId: 8 });
  });

  it('reserves space for the school and level chevrons beside the selected values', () => {
    setup(existing);

    for (const selector of ['#schoolId', '#level']) {
      const style = getComputedStyle(q(selector)!);
      expect(style.backgroundImage).withContext(selector).not.toBe('none');
      expect(parseFloat(style.paddingInlineEnd)).withContext(selector).toBeGreaterThanOrEqual(40);
    }
  });

  it('offers no accreditations before the program exists', () => {
    setup();
    expect(q('app-program-accreditations')).toBeNull();
    expect(el().textContent).toContain('Enregistrez la filière');
  });

  it('shows the accreditations of an existing program', () => {
    setup(existing);
    expect(q('app-program-accreditations')).not.toBeNull();
  });

  it('prefills the fields, the school and the photo on edit', () => {
    setup(existing);
    expect(q('h2')!.textContent).toContain('Modifier');
    expect(q<HTMLInputElement>('#name')!.value).toBe('Master');
    expect(q<HTMLInputElement>('#code')!.value).toBe('MST');
    expect(q<HTMLInputElement>('#duration')!.value).toBe('2');
    expect(q<HTMLSelectElement>('#schoolId')!.value).toBe('8');
    expect(q<HTMLImageElement>('img[data-preview]')!.getAttribute('src')).toBe('http://srv.test/uploads/public/p.png');
  });

  it('lists the schools, with none selected on create', () => {
    setup();
    const labels = Array.from(el().querySelectorAll('#schoolId option')).map((o) => o.textContent!.trim());
    expect(labels).toEqual(['Aucune', 'Ecole A', 'Ecole B']);
    expect(q<HTMLSelectElement>('#schoolId')!.value).toBe('');
  });

  it('keeps the program school selectable when the list does not contain it', () => {
    setup(existing, [schools[0]]);
    expect(q<HTMLSelectElement>('#schoolId')!.value).toBe('8');
  });

  it('requires a name and sends nothing while invalid', () => {
    setup();
    submit();
    backend.expectNone(`${api}/programs`);
    expect(errorOf('name')).toContain('obligatoire');
  });

  it('mirrors the column limits: name 255, code 5', () => {
    setup();
    type('#name', 'n'.repeat(256));
    type('#code', 'ABCDEF');
    submit();
    backend.expectNone(`${api}/programs`);
    expect(errorOf('name')).toContain('255');
    expect(errorOf('code')).toContain('5');
  });

  it('accepts only a positive whole number of years', () => {
    setup();
    type('#name', 'Master');
    for (const bad of ['0', '-1', '1.5', 'abc']) {
      type('#duration', bad);
      submit();
      backend.expectNone(`${api}/programs`);
      expect(errorOf('duration')).toContain('entier');
    }
    type('#duration', '');
    submit();
    backend.expectOne(`${api}/programs`).flush({ id: 1, name: 'Master' });
  });

  it('creates with the trimmed values, then emits saved', () => {
    setup();
    type('#name', '  Master ');
    type('#code', 'MST');
    type('#duration', '2');
    choose('3');
    submit();
    const req = backend.expectOne(`${api}/programs`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ code: 'MST', name: 'Master', duration: 2, schoolId: 3 });
    req.flush({ id: 1, name: 'Master' });
    expect(saved.length).toBe(1);
  });

  it('omits what is empty instead of sending blanks', () => {
    setup();
    type('#name', 'Master');
    submit();
    const req = backend.expectOne(`${api}/programs`);
    expect(req.request.body).toEqual({ name: 'Master' });
    req.flush({ id: 1, name: 'Master' });
  });

  it('updates with PUT and leaves the photo out when none was chosen', () => {
    const officialName =
      'Licence professionnelle en Technologies de l’information et de la communication appliquées au tourisme';
    setup({ ...existing, name: officialName });
    submit();
    const req = backend.expectOne(`${api}/programs/7`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ code: 'MST', name: officialName, duration: 2, description: '', schoolId: 8 });
    req.flush({ id: 7, name: officialName });
    expect(saved.length).toBe(1);
  });

  it('uploads the photo as a program photo first, then attaches its id', () => {
    setup();
    type('#name', 'Master');
    pick(png());
    expect(q<HTMLImageElement>('img[data-preview]')!.getAttribute('src')).toMatch(/^blob:/);
    submit();
    const up = backend.expectOne(`${api}/media`);
    expect((up.request.body as FormData).get('category')).toBe('PROGRAM_PHOTO');
    up.flush({ id: 21 });
    const req = backend.expectOne(`${api}/programs`);
    expect(req.request.body).toEqual({ name: 'Master', photoMediaId: 21 });
    req.flush({ id: 1, name: 'Master' });
  });

  it('stops with an alert when the upload fails and does not re-upload once it worked', () => {
    setup();
    type('#name', 'Master');
    pick(png());
    submit();
    backend.expectOne(`${api}/media`).flush(null, { status: 500, statusText: 'x' });
    fixture.detectChanges();
    expect(q('[role=alert]')!.textContent).toContain('image');
    backend.expectNone(`${api}/programs`);

    submit();
    backend.expectOne(`${api}/media`).flush({ id: 21 });
    backend.expectOne(`${api}/programs`).flush(null, { status: 500, statusText: 'x' });
    fixture.detectChanges();

    submit();
    backend.expectNone(`${api}/media`);
    expect(backend.expectOne(`${api}/programs`).request.body.photoMediaId).toBe(21);
  });

  it('maps server field errors onto the controls, and unknown ones to an alert', () => {
    setup();
    type('#name', 'Master');
    submit();
    backend
      .expectOne(`${api}/programs`)
      .flush({ code: 'Code déjà utilisé', other: 'raw@example.test' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    expect(errorOf('code')).toBe('Code déjà utilisé');
    expect(q('[role=alert]')!.textContent).toContain('invalide');
    expect(el().textContent).not.toContain('raw@example.test');
  });

  it('shows an alert on a server failure and re-enables the button', () => {
    setup();
    type('#name', 'Master');
    submit();
    backend.expectOne(`${api}/programs`).flush(null, { status: 500, statusText: 'x' });
    fixture.detectChanges();
    expect(q('[role=alert]')!.textContent).toContain("enregistrement a échoué");
    expect(q('[role=alert]')!.textContent).not.toContain('unique');
    expect(q<HTMLButtonElement>('button[type=submit]')!.disabled).toBeFalse();
  });

  it('shows a code conflict on 409 without resetting the form', () => {
    setup();
    type('#name', 'Master');
    submit();
    backend.expectOne(`${api}/programs`).flush({ message: 'A program with this code already exists' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect(q('[role=alert]')!.textContent).toContain('code existe déjà');
    expect(q<HTMLInputElement>('#name')!.value).toBe('Master');
  });

  it('does not submit twice while saving', () => {
    setup();
    type('#name', 'Master');
    submit();
    submit();
    backend.expectOne(`${api}/programs`).flush({ id: 1, name: 'Master' });
  });

  describe('details', () => {
    const detailed: Program = { ...existing, description: 'Texte', availableSeats: 0, annualFee: 1250.5, level: 'MASTER' };
    const choosePlain = (id: string, value: string) => {
      const select = q<HTMLSelectElement>(id)!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
    };

    it('defaults to FCFA and submits the chosen currency without converting the amount', () => {
      setup();
      const currency = q<HTMLSelectElement>('#annualFeeCurrency')!;
      expect(Array.from(currency.options, o => [o.value, o.text.trim()])).toEqual([
        ['XOF', 'FCFA'], ['USD', 'USD'], ['EUR', 'EUR'],
      ]);
      expect(currency.value).toBe('XOF');
      type('#name', 'Master');
      type('#annualFee', '1250,50');
      choosePlain('#annualFeeCurrency', 'USD');
      submit();
      const req = backend.expectOne(`${api}/programs`);
      expect(req.request.body).toEqual({ name: 'Master', annualFee: 1250.5, annualFeeCurrency: 'USD' });
      req.flush({ id: 1, name: 'Master' });
    });

    it('saves an explicit currency on creation even when the fee is unknown', () => {
      setup();
      type('#name', 'Master');
      choosePlain('#annualFeeCurrency', 'USD');
      submit();
      const req = backend.expectOne(`${api}/programs`);
      expect(req.request.body).toEqual({ name: 'Master', annualFeeCurrency: 'USD' });
      req.flush({ id: 1, name: 'Master', annualFeeCurrency: 'USD' });
    });

    it('saves a change back to FCFA without replacing an omitted fee on edit', () => {
      setup({ ...detailed, annualFeeCurrency: 'EUR' });
      type('#annualFee', '');
      choosePlain('#annualFeeCurrency', 'XOF');
      submit();
      const req = backend.expectOne(`${api}/programs/7`);
      expect(req.request.body.annualFee).toBeUndefined();
      expect(req.request.body.annualFeeCurrency).toBe('XOF');
      req.flush({ ...detailed, annualFeeCurrency: 'XOF' });
    });

    it('keeps the selected currency across language changes and saves it on edit', () => {
      setup({ ...detailed, annualFeeCurrency: 'USD' });
      expect(q('label[for="annualFeeCurrency"]')?.textContent).toContain('Devise');
      choosePlain('#annualFeeCurrency', 'EUR');
      const lang = TestBed.inject(LanguageService);
      try {
        lang.setLocale('en');
        fixture.detectChanges();
        expect(q('label[for="annualFeeCurrency"]')?.textContent).toContain('Currency');
        expect(q<HTMLSelectElement>('#annualFeeCurrency')!.value).toBe('EUR');
        submit();
        const req = backend.expectOne(`${api}/programs/7`);
        expect(req.request.body.annualFee).toBe(1250.5);
        expect(req.request.body.annualFeeCurrency).toBe('EUR');
        req.flush({ ...detailed, annualFeeCurrency: 'EUR' });
      } finally {
        lang.setLocale('fr');
      }
    });

    it('prefills the currency on edit and keeps both stored values when the fee is blank', () => {
      setup({ ...detailed, annualFeeCurrency: 'EUR' });
      expect(q<HTMLSelectElement>('#annualFeeCurrency')!.value).toBe('EUR');
      type('#annualFee', '');
      submit();
      const req = backend.expectOne(`${api}/programs/7`);
      expect(req.request.body.annualFee).toBeUndefined();
      expect(req.request.body.annualFeeCurrency).toBeUndefined();
      req.flush(detailed);
    });

    it('prefills description, seats (even 0), fee and level on edit', () => {
      setup(detailed);
      expect(q<HTMLTextAreaElement>('#description')!.value).toBe('Texte');
      expect(q<HTMLInputElement>('#availableSeats')!.value).toBe('0');
      expect(q<HTMLInputElement>('#annualFee')!.value).toBe('1250.5');
      expect(q<HTMLSelectElement>('#level')!.value).toBe('MASTER');
    });

    it('offers the closed list of levels, none selected on create', () => {
      setup();
      const values = Array.from(el().querySelectorAll<HTMLOptionElement>('#level option')).map((o) => o.value);
      expect(values).toEqual(['', 'BTS_DUT', 'LICENCE', 'MASTER', 'DOCTORAT', 'AUTRE']);
      expect(q<HTMLSelectElement>('#level')!.value).toBe('');
    });

    it('sends the four details when filled', () => {
      setup();
      type('#name', 'Master');
      type('#description', ' Un programme ');
      type('#availableSeats', '30');
      type('#annualFee', '1250.50');
      choosePlain('#level', 'LICENCE');
      submit();
      const req = backend.expectOne(`${api}/programs`);
      expect(req.request.body).toEqual({
        name: 'Master',
        description: 'Un programme',
        availableSeats: 30,
        annualFee: 1250.5,
        annualFeeCurrency: 'XOF',
        level: 'LICENCE',
      });
      req.flush({ id: 1, name: 'Master' });
    });

    it('sends 0 seats and a free (0) fee instead of dropping them', () => {
      setup();
      type('#name', 'Master');
      type('#availableSeats', '0');
      type('#annualFee', '0');
      submit();
      const req = backend.expectOne(`${api}/programs`);
      expect(req.request.body).toEqual({ name: 'Master', availableSeats: 0, annualFee: 0, annualFeeCurrency: 'XOF' });
      req.flush({ id: 1, name: 'Master' });
    });

    it('rejects bad seats, bad fee and a too long description', () => {
      setup();
      type('#name', 'Master');
      type('#availableSeats', '-1');
      type('#annualFee', '1.234');
      type('#description', 'x'.repeat(1001));
      submit();
      backend.expectNone(`${api}/programs`);
      expect(errorOf('availableSeats')).toContain('entier');
      expect(errorOf('annualFee')).toContain('montant');
      expect(errorOf('description')).toContain('1000');
      type('#availableSeats', '1.5');
      type('#annualFee', 'abc');
      submit();
      expect(errorOf('availableSeats')).toContain('entier');
      expect(errorOf('annualFee')).toContain('montant');
    });

    it('accepts a decimal comma: 1250,50 is sent as 1250.5', () => {
      setup();
      type('#name', 'Master');
      type('#annualFee', '1250,50');
      submit();
      const req = backend.expectOne(`${api}/programs`);
      expect(req.request.body).toEqual({ name: 'Master', annualFee: 1250.5, annualFeeCurrency: 'XOF' });
      req.flush({ id: 1, name: 'Master' });
    });

    it('sends an empty description on edit so that it clears the stored one', () => {
      setup(detailed);
      type('#description', '');
      submit();
      const req = backend.expectOne(`${api}/programs/7`);
      expect(req.request.body.description).toBe('');
      req.flush({ id: 7, name: 'Master' });
    });

    it('omits the description on create when left empty', () => {
      setup();
      type('#name', 'Master');
      submit();
      const req = backend.expectOne(`${api}/programs`);
      expect('description' in req.request.body).toBeFalse();
      req.flush({ id: 1, name: 'Master' });
    });

    it('refuses more than 6 digits of seats', () => {
      setup();
      type('#name', 'Master');
      type('#availableSeats', '1000000');
      submit();
      backend.expectNone(`${api}/programs`);
      expect(errorOf('availableSeats')).toContain('entier');
    });

    it('tells that an empty field keeps the current value', () => {
      setup();
      const hints = el().querySelectorAll('[data-hint]');
      expect(hints.length).toBe(4);
      expect(hints[0].textContent).toContain('Laisser vide efface la description');
      hints.forEach((h, i) => {
        if (i > 0) expect(h.textContent).toContain('Laisser vide conserve la valeur actuelle');
      });
    });

    it('maps server errors on the new fields onto the controls', () => {
      setup();
      type('#name', 'Master');
      submit();
      backend
        .expectOne(`${api}/programs`)
        .flush({ level: 'level invalide' }, { status: 400, statusText: 'Bad Request' });
      fixture.detectChanges();
      expect(errorOf('level')).toBe('Niveau invalide');
    });
  });

  it('emits cancelled', () => {
    setup();
    q<HTMLButtonElement>('[data-cancel]')!.click();
    expect(cancelled).toBe(1);
  });
});
