import { NamePicker, NATIVE_CHOICE_LIMIT } from '@shared/components/name-picker';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { School } from '@models/school';
import { injectSchoolChoices } from './school-choices';

@Component({
  selector: 'app-course-program-picker',
  imports: [FormsModule, ReactiveFormsModule, NamePicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <fieldset [disabled]="saving()" class="space-y-4">
      <div class="space-y-1">
        <label for="schoolId" class="text-sm font-medium text-foreground">École *</label>
        @if (schools.state() === 'loading') {
          <p role="status" class="text-sm text-muted-foreground">Chargement des écoles…</p>
        } @else if (schools.state() === 'failed') {
          <p role="alert" class="text-sm text-destructive">
            Impossible de charger les écoles.
            <button type="button" class="underline" (click)="schools.retry()">Réessayer</button>
          </p>
        } @else if (schools.items().length) {
          <app-name-picker fieldId="schoolId" [options]="schools.items()" [mandatory]="true" [showCode]="true"
            placeholder="Sélectionner une école" noResults="Aucun résultat" [ngModel]="selected()?.id"
            (ngModelChange)="chooseSchool($event)" />
        } @else {
          <p role="status" class="text-sm text-muted-foreground">Aucune école disponible.</p>
        }
      </div>

      @if (selected(); as current) {
        @if (current.programs?.length) {
          <div class="grid gap-4" [class.sm:grid-cols-2]="shortList()">
            @if (shortList()) {
              <div class="space-y-1">
                <label for="programSearch" class="text-sm font-medium text-foreground">Rechercher une filière</label>
                <input id="programSearch" type="search" class="field-input field-search" placeholder="Nom ou code"
                       [value]="query()" (input)="filter(search.value)" #search />
              </div>
            }
            <div class="min-w-0 space-y-1">
              <label for="programId" class="text-sm font-medium text-foreground">Filière *</label>
              <app-name-picker fieldId="programId" [formControl]="control()" [options]="programs()"
                [numeric]="true" [mandatory]="true" [showCode]="true" [invalid]="error() ? true : null"
                [placeholder]="programs().length ? 'Sélectionner une filière' : 'Aucun résultat'" noResults="Aucun résultat" />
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
  readonly control = input.required<FormControl<number | null>>();
  readonly error = input.required<string>();
  readonly saving = input.required<boolean>();
  protected readonly schools = injectSchoolChoices();
  protected readonly selected = signal<School | null>(null);
  protected readonly shortList = computed(() => (this.selected()?.programs?.length ?? 0) <= NATIVE_CHOICE_LIMIT);
  protected readonly query = signal('');
  protected readonly programs = computed(() => {
    const term = this.query().trim().toLocaleLowerCase('fr');
    return (this.selected()?.programs ?? [])
      .filter((p) => p.name.toLocaleLowerCase('fr').includes(term) || p.code?.toLocaleLowerCase('fr').includes(term))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  });

  protected chooseSchool(id: string) {
    this.selected.set(this.schools.items().find((school) => school.id === Number(id)) ?? null);
    this.filter('');
  }

  protected filter(term: string) {
    this.query.set(term);
    this.control().reset();
  }
}
