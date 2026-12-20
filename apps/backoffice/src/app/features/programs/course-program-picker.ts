import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { School } from '@models/school';
import { SchoolService } from '@services/school.service';

@Component({
  selector: 'app-course-program-picker',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <fieldset [disabled]="saving()" class="space-y-4">
      <div class="space-y-1">
        <label for="schoolId" class="text-sm font-medium text-foreground">École *</label>
        <select id="schoolId" class="field-input" aria-required="true" #school
                (change)="chooseSchool(school.value)">
          <option value="">Sélectionner une école</option>
          @for (item of schools(); track item.id) {
            <option [value]="item.id">{{ item.name }}{{ item.code ? ' · ' + item.code : '' }}</option>
          }
        </select>
        @if (loading()) {
          <p role="status" class="text-sm text-muted-foreground">Chargement des écoles…</p>
        } @else if (failed()) {
          <p role="alert" class="text-sm text-destructive">
            Impossible de charger les écoles.
            <button type="button" class="underline" (click)="load()">Réessayer</button>
          </p>
        } @else if (more()) {
          <button type="button" class="text-sm text-brand hover:underline" (click)="load()">Charger plus d’écoles</button>
        } @else if (!schools().length) {
          <p role="status" class="text-sm text-muted-foreground">Aucune école disponible.</p>
        }
      </div>

      @if (selected(); as current) {
        @if (current.programs?.length) {
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="space-y-1">
              <label for="programSearch" class="text-sm font-medium text-foreground">Rechercher une filière</label>
              <input id="programSearch" type="search" class="field-input field-search" placeholder="Nom ou code"
                     [value]="query()" (input)="filter(search.value)" #search />
            </div>
            <div class="space-y-1">
              <label for="programId" class="text-sm font-medium text-foreground">Filière *</label>
              <select id="programId" class="field-input" [formControl]="control()" aria-required="true"
                      [attr.aria-invalid]="error() ? 'true' : null">
                <option [ngValue]="null">{{ programs().length ? 'Sélectionner une filière' : 'Aucun résultat' }}</option>
                @for (program of programs(); track program.id) {
                  <option [ngValue]="program.id">{{ program.name }}{{ program.code ? ' · ' + program.code : '' }}</option>
                }
              </select>
            </div>
          </div>
        } @else {
          <p role="status" class="text-sm text-muted-foreground">Aucune filière pour cette école.</p>
        }
      }
      @if (error()) {
        <p role="alert" class="text-xs text-destructive">{{ error() }}</p>
      }
    </fieldset>
  `,
})
export class CourseProgramPicker {
  private readonly service = inject(SchoolService);
  readonly control = input.required<FormControl<number | null>>();
  readonly error = input.required<string>();
  readonly saving = input.required<boolean>();
  protected readonly schools = signal<School[]>([]);
  protected readonly selected = signal<School | null>(null);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  protected readonly more = signal(false);
  protected readonly query = signal('');
  protected readonly programs = computed(() => {
    const term = this.query().trim().toLocaleLowerCase('fr');
    return (this.selected()?.programs ?? [])
      .filter((p) => p.name.toLocaleLowerCase('fr').includes(term) || p.code?.toLocaleLowerCase('fr').includes(term))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  });
  private page = 0;

  constructor() {
    this.load();
  }

  protected load() {
    this.loading.set(true);
    this.failed.set(false);
    this.service.list(this.page, 50).subscribe({
      next: (page) => {
        this.schools.update((items) => [...items, ...page.content]);
        this.page = page.number + 1;
        this.more.set(this.page < page.totalPages);
        this.loading.set(false);
      },
      error: () => {
        this.failed.set(true);
        this.loading.set(false);
      },
    });
  }

  protected chooseSchool(id: string) {
    this.selected.set(this.schools().find((school) => school.id === Number(id)) ?? null);
    this.filter('');
  }

  protected filter(term: string) {
    this.query.set(term);
    this.control().reset();
  }
}
