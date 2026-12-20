import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CourseForm } from './course-form';
import { API_URL, SERVER_URL } from '@services/api-config';
import { Course } from '@models/course';

const api = 'http://api.test/api/v1';
const existing: Course = { id: 9, code: 'ALG', name: 'Algèbre', photoMediaId: 4, description: 'Bases de l’algèbre' };

describe('CourseForm', () => {
  let fixture: ComponentFixture<CourseForm>;
  let backend: HttpTestingController;
  let saved: Course[];
  let cancelled: number;

  const el = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(sel: string) => el().querySelector<T>(sel);
  const type = (sel: string, value: string) => {
    const input = q<HTMLInputElement>(sel)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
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
  const png = (name = 'c.png') => new File([new Uint8Array(20)], name, { type: 'image/png' });
  const errorOf = (field: string) => q(`[data-error="${field}"]`)?.textContent?.trim() ?? '';

  function setup(course: Course | null = null) {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_URL, useValue: api },
        { provide: SERVER_URL, useValue: 'http://srv.test' },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CourseForm);
    saved = [];
    cancelled = 0;
    fixture.componentInstance.saved.subscribe((c) => saved.push(c));
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    fixture.componentRef.setInput('programId', 4);
    fixture.componentRef.setInput('course', course);
    fixture.detectChanges();
    if (course) {
      backend.expectOne((request) => request.url === `${api}/courses/${course.id}/accreditations`)
        .flush({ content: [] });
      backend.expectOne((request) => request.url === `${api}/accreditations`)
        .flush({ content: [{ id: 2, name: 'AACSB' }] });
      fixture.detectChanges();
    }
  }

  function setupForCreation() {
    setup();
    type('#durationHours', '30');
    type('#semester', '1');
  }

  afterEach(() => backend.verify());

  it('requires positive whole hours and semester before creating a course', () => {
    setup();
    type('#name', 'Calcul');
    submit();
    backend.expectNone(`${api}/courses`);
    expect(errorOf('durationHours')).toContain('obligatoire');
    expect(errorOf('semester')).toContain('obligatoire');
    for (const invalid of ['0', '-1', '2.5', '2147483648']) {
      type('#durationHours', invalid);
      type('#semester', invalid);
      submit();
      expect(errorOf('durationHours')).toBeTruthy();
      expect(errorOf('semester')).toBeTruthy();
      backend.expectNone(`${api}/courses`);
    }
    type('#durationHours', '36');
    type('#semester', '2');
    submit();
    const req = backend.expectOne(`${api}/courses`);
    expect(req.request.body).toEqual({ name: 'Calcul', programId: 4, durationHours: 36, semester: 2 });
    req.flush({ id: 8, ...req.request.body });
  });

  it('titles the form after the mode', () => {
    setup();
    expect(q('h2')!.textContent).toContain('Nouveau cours');
  });

  it('prefills the fields on edit and says a photo exists', () => {
    setup(existing);
    expect(q('h2')!.textContent).toContain('Modifier');
    expect(q<HTMLInputElement>('#name')!.value).toBe('Algèbre');
    expect(q<HTMLInputElement>('#code')!.value).toBe('ALG');
    expect(el().textContent).toContain('déjà enregistrée');
  });

  it('prefills the description on edit', () => {
    setup(existing);
    expect(q<HTMLTextAreaElement>('#description')!.value).toBe('Bases de l’algèbre');
  });

  it('limits the description to 1000 characters', () => {
    setup();
    type('#name', 'Algèbre');
    type('#description', 'd'.repeat(1001));
    submit();
    backend.expectNone(`${api}/courses`);
    expect(errorOf('description')).toContain('1000');
    type('#description', 'd'.repeat(1000));
    fixture.detectChanges();
    expect(errorOf('description')).toBe('');
  });

  it('sends the trimmed description, and omits it when empty', () => {
    setupForCreation();
    type('#name', 'Algèbre');
    type('#description', '  Un cours  ');
    submit();
    const req = backend.expectOne(`${api}/courses`);
    expect(req.request.body).toEqual({ name: 'Algèbre', programId: 4, durationHours: 30, semester: 1, description: 'Un cours' });
    req.flush({ id: 11, name: 'Algèbre' });
  });

  it('sends an emptied description on edit so the server clears it', () => {
    setup(existing);
    type('#description', '   ');
    submit();
    const req = backend.expectOne(`${api}/courses/9`);
    expect(req.request.body.description).toBe('');
    req.flush({ id: 9, name: 'Algèbre' });
  });

  it('tells that leaving the description empty erases it', () => {
    setup();
    expect(el().textContent).toContain('Laisser vide efface la description');
  });

  it('shows the server error of the description field', () => {
    setupForCreation();
    type('#name', 'Algèbre');
    type('#description', 'x');
    submit();
    backend.expectOne(`${api}/courses`).flush(
      { description: 'description must be at most 1000 characters' },
      { status: 400, statusText: 'Bad Request' },
    );
    fixture.detectChanges();
    expect(errorOf('description')).toContain('1000');
  });

  it('offers course-specific accreditation links when editing a saved course', () => {
    setup(existing);
    expect(q('app-course-accreditations')).not.toBeNull();
    expect(el().textContent).toContain('AACSB');
  });

  it('requires a name and sends nothing while invalid', () => {
    setup();
    type('#name', '   ');
    submit();
    backend.expectNone(`${api}/courses`);
    expect(errorOf('name')).toContain('obligatoire');
  });

  it('mirrors the column limits: name 255, code 5', () => {
    setup();
    type('#name', 'n'.repeat(256));
    type('#code', 'ABCDEF');
    submit();
    backend.expectNone(`${api}/courses`);
    expect(errorOf('name')).toContain('255');
    expect(errorOf('code')).toContain('5');
    type('#name', 'n'.repeat(255));
    type('#code', 'ABCDE');
    fixture.detectChanges();
    expect(errorOf('name')).toBe('');
    expect(errorOf('code')).toBe('');
  });

  it('creates with the trimmed values and the program id, then emits saved', () => {
    setupForCreation();
    type('#name', '  Algèbre ');
    type('#code', 'ALG');
    submit();
    const req = backend.expectOne(`${api}/courses`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ code: 'ALG', name: 'Algèbre', programId: 4, durationHours: 30, semester: 1 });
    req.flush({ id: 11, name: 'Algèbre' });
    expect(saved.length).toBe(1);
  });

  it('updates with PUT, sending an empty description to clear it, omitting an empty code and the photo when none was chosen', () => {
    const officialName = 'Théories des sciences de l’information et de la communication';
    setup({ id: 9, name: officialName });
    submit();
    const req = backend.expectOne(`${api}/courses/9`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ name: officialName, programId: 4, description: '' });
    req.flush({ id: 9, name: officialName });
    expect(saved.length).toBe(1);
  });

  it('uploads the photo as a course photo first, then attaches its id', () => {
    setupForCreation();
    type('#name', 'Algèbre');
    pick(png());
    submit();
    const up = backend.expectOne(`${api}/media`);
    const form = up.request.body as FormData;
    expect(form.get('category')).toBe('COURSE_PHOTO');
    expect((form.get('file') as File).name).toBe('c.png');
    up.flush({ id: 21 });
    const req = backend.expectOne(`${api}/courses`);
    expect(req.request.body).toEqual({ name: 'Algèbre', programId: 4, durationHours: 30, semester: 1, photoMediaId: 21 });
    req.flush({ id: 11, name: 'Algèbre' });
  });

  it('does not upload a rejected file', () => {
    setupForCreation();
    pick(new File(['x'], 'doc.pdf', { type: 'application/pdf' }));
    type('#name', 'Algèbre');
    submit();
    backend.expectNone(`${api}/media`);
    backend.expectOne(`${api}/courses`).flush({ id: 1, name: 'Algèbre' });
  });

  it('stops with an alert when the upload fails and does not re-upload once it worked', () => {
    setupForCreation();
    type('#name', 'Algèbre');
    pick(png());
    submit();
    backend.expectOne(`${api}/media`).flush(null, { status: 500, statusText: 'x' });
    fixture.detectChanges();
    expect(q('[role=alert]')!.textContent).toContain("image");
    backend.expectNone(`${api}/courses`);

    submit();
    backend.expectOne(`${api}/media`).flush({ id: 21 });
    backend.expectOne(`${api}/courses`).flush(null, { status: 500, statusText: 'x' });
    fixture.detectChanges();

    submit();
    backend.expectNone(`${api}/media`);
    expect(backend.expectOne(`${api}/courses`).request.body.photoMediaId).toBe(21);
  });

  it('maps server field errors onto the controls without an alert', () => {
    setupForCreation();
    type('#name', 'Algèbre');
    submit();
    backend.expectOne(`${api}/courses`).flush({ code: 'Code déjà utilisé' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    expect(errorOf('code')).toBe('Code déjà utilisé');
    expect(q('[role=alert]')).toBeNull();
  });

  it('explains a preselected program that disappeared before saving', () => {
    setupForCreation();
    type('#name', 'Architecture');
    submit();
    backend.expectOne(`${api}/courses`).flush({ programId: 'Program not found' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    expect(q('[role=alert]')?.textContent).toContain('filière');
    expect(q<HTMLInputElement>('#name')!.value).toBe('Architecture');
  });

  it('shows an alert on a server failure and re-enables the button', () => {
    setupForCreation();
    type('#name', 'Algèbre');
    submit();
    backend.expectOne(`${api}/courses`).flush(null, { status: 500, statusText: 'x' });
    fixture.detectChanges();
    expect(q('[role=alert]')!.textContent).toContain("enregistrement a échoué");
    expect(q('[role=alert]')!.textContent).not.toContain('unique');
    expect(q<HTMLButtonElement>('button[type=submit]')!.disabled).toBeFalse();
  });

  it('shows a code conflict on 409 and keeps the course name', () => {
    setupForCreation();
    type('#name', 'Algèbre');
    submit();
    backend.expectOne(`${api}/courses`).flush({ message: 'A course with this code already exists' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect(q('[role=alert]')!.textContent).toContain('code existe déjà');
    expect(q<HTMLInputElement>('#name')!.value).toBe('Algèbre');
  });

  it('does not submit twice while saving', () => {
    setupForCreation();
    type('#name', 'Algèbre');
    submit();
    submit();
    backend.expectOne(`${api}/courses`).flush({ id: 1, name: 'Algèbre' });
  });

  it('emits cancelled', () => {
    setup();
    q<HTMLButtonElement>('[data-cancel]')!.click();
    expect(cancelled).toBe(1);
  });
});
