import { LanguageService } from '@services/language.service';
import { NamePicker } from '@shared/components/name-picker';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Accreditation } from '@models/accreditation';
import { Page } from '@models/entities';
import { CourseAccreditation } from '@models/course';
import { ProgramAccreditation } from '@models/program';
import { Observable, map, of, switchMap } from 'rxjs';
import { AccreditationService } from '@services/accreditation.service';
import { CourseService } from '@services/course.service';
import { ProgramService } from '@services/program.service';
import { Alert } from '@shared/components/alert/alert';

const YEAR = /^\d{4}$/;
const ACCREDITATIONS_SIZE = 200;
type AccreditationLink = CourseAccreditation | ProgramAccreditation;

/** Shared editor for direct program and course accreditation links. */
@Component({
  selector: 'app-accreditation-links',
  host: { class: 'block' },
  imports: [NamePicker, ReactiveFormsModule, Alert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset class="space-y-3">
      <legend class="text-sm font-medium text-foreground">{{ kind() === 'course' ? lang.t('Accréditations du cours', 'Course accreditations') : lang.t('Accréditations', 'Accreditations') }}</legend>
      <app-alert [message]="error()" />
      @if (notice()) {
        <div role="status" data-notice class="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
          {{ notice() }}
        </div>
      }

      @if (links().length) {
        <ul class="divide-y divide-border rounded-md border border-border bg-card text-sm">
          @for (link of links(); track link.accreditationId) {
            <li data-link-row class="flex items-center justify-between gap-3 px-3 py-2">
              <span>
                <span class="font-medium text-foreground">{{ nameOf(link) }}</span>
                <span class="ml-2 text-muted-foreground">{{ link.startsAt }} – {{ link.endsAt }}</span>
              </span>
              <button
                type="button"
                data-unlink
                [disabled]="busy()"
                (click)="unlink(link)"
                class="btn btn-secondary border-destructive text-destructive hover:bg-destructive/10 h-8 px-3 text-xs"
              >
                {{ lang.t('Retirer', 'Remove') }}
              </button>
            </li>
          }
        </ul>
      } @else if (!loading()) {
        <p class="text-sm text-muted-foreground">{{ lang.t('Aucune accréditation associée.', 'No accreditations linked.') }}</p>
      }

      <div [formGroup]="form" class="flex flex-wrap items-end gap-3" (keydown.enter)="onEnter($event)">
        <div class="min-w-0 max-w-full space-y-1">
          <label [attr.for]="fieldId('accreditation')" class="block text-sm text-foreground">{{ lang.t('Accréditation', 'Accreditation') }}</label>
          <app-name-picker [fieldId]="fieldId('accreditation')" formControlName="accreditationId"
            [options]="available()" [placeholder]="lang.t('Choisir…', 'Select…')" [noResults]="lang.t('Aucun résultat', 'No results')" [mandatory]="true" />
        </div>
        <div class="space-y-1">
          <label [attr.for]="fieldId('startsAt')" class="block text-sm text-foreground">{{ lang.t('Début (année)', 'Start year') }}</label>
          <input
            [id]="fieldId('startsAt')"
            type="text"
            inputmode="numeric"
            placeholder="2020"
            formControlName="startsAt"
            class="field-input w-24 "
          />
        </div>
        <div class="space-y-1">
          <label [attr.for]="fieldId('endsAt')" class="block text-sm text-foreground">{{ lang.t('Fin (année)', 'End year') }}</label>
          <input
            [id]="fieldId('endsAt')"
            type="text"
            inputmode="numeric"
            placeholder="2025"
            formControlName="endsAt"
            class="field-input w-24 "
          />
        </div>
        <button
          type="button"
          data-link
          [disabled]="busy()"
          (click)="link()"
          class="btn btn-secondary disabled:opacity-60"
        >
          {{ lang.t('Associer', 'Link') }}
        </button>
      </div>
      @if (linkError()) {
        <p class="text-xs text-destructive" data-link-error>{{ linkError() }}</p>
      }
    </fieldset>
  `,
})
export class AccreditationLinks implements OnInit {
  readonly lang = inject(LanguageService);
  private readonly courses = inject(CourseService);
  private readonly programs = inject(ProgramService);
  private readonly accreditations = inject(AccreditationService);

  readonly kind = input.required<'course' | 'program'>();
  readonly resourceId = input.required<number>();

  readonly form = inject(FormBuilder).nonNullable.group({
    accreditationId: [''],
    startsAt: [''],
    endsAt: [''],
  });

  readonly links = signal<AccreditationLink[]>([]);
  private readonly known = signal<Accreditation[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = this.lang.message();
  readonly notice = this.lang.message();
  readonly linkError = this.lang.message();

  readonly available = computed(() => {
    const taken = new Set(this.links().map((l) => l.accreditationId));
    return this.known().filter((a) => !taken.has(a.id));
  });

  ngOnInit() {
    const failed = () => this.error.set('Impossible de charger les accréditations.', 'Could not load accreditations.');
    this.loadLinks().subscribe({
      next: (links) => {
        this.links.set(links);
        for (const link of links) {
          if (link.accreditation) this.remember(link.accreditation);
        }
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        failed();
      },
    });
    this.loadAllPages((page) => this.accreditations.list(page, ACCREDITATIONS_SIZE)).subscribe({
      next: (items) => items.forEach((accreditation) => this.remember(accreditation)),
      error: failed,
    });
  }

  nameOf(link: AccreditationLink): string {
    return link.accreditation?.name ?? this.known().find((a) => a.id === link.accreditationId)?.name ?? this.lang.t(`n° ${link.accreditationId}`, `#${link.accreditationId}`);
  }

  private remember(accreditation: Accreditation) {
    this.known.update((items) => [...items.filter((item) => item.id !== accreditation.id), accreditation]);
  }

  protected onEnter(event: Event) {
    if (event instanceof KeyboardEvent && event.isComposing) return;
    event.preventDefault();
    this.link();
  }

  link() {
    if (this.busy()) return;
    const { accreditationId, startsAt, endsAt } = this.form.getRawValue();
    this.linkError.set(() => this.validate(accreditationId, startsAt.trim(), endsAt.trim()));
    if (this.linkError()) return;

    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    this.linkResource(Number(accreditationId), Number(startsAt), Number(endsAt)).subscribe({
      next: (created) => {
        this.busy.set(false);
        this.links.update((list) => [...list, created]);
        this.form.reset();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(() => err instanceof HttpErrorResponse && err.status === 409
          ? this.lang.t(
              `Cette accréditation est déjà associée au ${this.kind() === 'course' ? 'cours' : 'programme'}.`,
              `This accreditation is already linked to the ${this.kind()}.`,
            )
          : this.lang.t("L'association a échoué.", 'Could not link this accreditation.'));
      },
    });
  }

  unlink(link: AccreditationLink) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    this.unlinkResource(link.accreditationId).subscribe({
      next: () => {
        this.busy.set(false);
        this.links.update((list) => list.filter((l) => l.accreditationId !== link.accreditationId));
        this.notice.set('Lien retiré. L’accréditation reste disponible.', 'Link removed. The accreditation is still available.');
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.error.set(() => err instanceof HttpErrorResponse && err.status === 404
          ? this.lang.t('Association introuvable. Actualisez la page puis réessayez.', 'Link not found. Refresh the page and try again.')
          : this.lang.t("La suppression de l'association a échoué.", 'Could not remove the link.'));
      },
    });
  }

  fieldId(field: string): string {
    return this.kind() === 'course' ? `course-${field}` : field;
  }

  private loadLinks(): Observable<AccreditationLink[]> {
    return this.kind() === 'course'
      ? this.loadAllPages((page) => this.courses.accreditationsOf(this.resourceId(), page))
      : this.programs.accreditationsOf(this.resourceId());
  }

  private loadAllPages<T>(fetchPage: (pageNumber: number) => Observable<Page<T>>, pageNumber = 0): Observable<T[]> {
    return fetchPage(pageNumber).pipe(
      switchMap((page) => pageNumber + 1 < page.totalPages
        ? this.loadAllPages(fetchPage, pageNumber + 1).pipe(map((next) => [...page.content, ...next]))
        : of(page.content)),
    );
  }

  private linkResource(accreditationId: number, startsAt: number, endsAt: number): Observable<AccreditationLink> {
    return this.kind() === 'course'
      ? this.courses.link(this.resourceId(), accreditationId, startsAt, endsAt)
      : this.programs.link(this.resourceId(), accreditationId, startsAt, endsAt);
  }

  private unlinkResource(accreditationId: number): Observable<void> {
    return this.kind() === 'course'
      ? this.courses.unlink(this.resourceId(), accreditationId)
      : this.programs.unlink(this.resourceId(), accreditationId);
  }

  private validate(accreditationId: string, startsAt: string, endsAt: string): string {
    if (!accreditationId) return this.lang.t('Choisissez une accréditation.', 'Select an accreditation.');
    if (!YEAR.test(startsAt) || !YEAR.test(endsAt)) return this.lang.t('Indiquez les années de début et de fin (4 chiffres).', 'Enter four digits for each year.');
    if (Number(endsAt) < Number(startsAt)) return this.lang.t('La fin doit être après (ou égale à) le début.', 'The end year cannot be earlier than the start year.');
    return '';
  }
}
