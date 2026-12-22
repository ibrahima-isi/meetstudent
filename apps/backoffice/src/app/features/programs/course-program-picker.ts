import { LanguageService } from '@services/language.service';
import { NamePicker, NATIVE_CHOICE_LIMIT } from '@shared/components/name-picker';
import { ChangeDetectionStrategy, Component, inject, computed, input, signal } from '@angular/core';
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
        <label for="schoolId" class="text-sm font-medium text-foreground">{{ lang.t('École *', 'School *') }}</label>
        @if (schools.state() === 'loading') {
          <p role="status" class="text-sm text-muted-foreground">{{ lang.t('Chargement des écoles…', 'Loading schools…') }}</p>
        } @else if (schools.state() === 'failed') {
          <p role="alert" class="text-sm text-destructive">
            {{ lang.t('Impossible de charger les écoles.', 'Could not load schools.') }}
            <button type="button" class="underline" (click)="schools.retry()">{{ lang.t('Réessayer', 'Retry') }}</button>
          </p>
        } @else if (schools.items().length) {
          <app-name-picker fieldId="schoolId" [options]="schools.items()" [mandatory]="true" [showCode]="true"
            [placeholder]="lang.t('Sélectionner une école', 'Select a school')" [noResults]="lang.t('Aucun résultat', 'No results')" [ngModel]="selected()?.id"
            (ngModelChange)="chooseSchool($event)" />
        } @else {
          <p role="status" class="text-sm text-muted-foreground">{{ lang.t('Aucune école disponible.', 'No schools available.') }}</p>
        }
      </div>

      @if (selected(); as current) {
        @if (current.programs?.length) {
          <div class="grid gap-4" [class.sm:grid-cols-2]="shortList()">
            @if (shortList()) {
              <div class="space-y-1">
                <label for="programSearch" class="text-sm font-medium text-foreground">{{ lang.t('Rechercher une filière', 'Search for a program') }}</label>
                <input id="programSearch" type="search" class="field-input field-search" [placeholder]="lang.t('Nom ou code', 'Name or code')"
                       [value]="query()" (input)="filter(search.value)" #search />
              </div>
            }
            <div class="min-w-0 space-y-1">
              <label for="programId" class="text-sm font-medium text-foreground">{{ lang.t('Filière *', 'Program *') }}</label>
              <app-name-picker fieldId="programId" [formControl]="control()" [options]="programs()"
                [numeric]="true" [mandatory]="true" [showCode]="true" [invalid]="error() ? true : null"
                [nativeSearch]="query()" [placeholder]="lang.t('Sélectionner une filière', 'Select a program')" [noResults]="lang.t('Aucun résultat', 'No results')" />
            </div>
          </div>
        } @else {
          <p role="status" class="text-sm text-muted-foreground">{{ lang.t('Aucune filière pour cette école.', 'No programs for this school.') }}</p>
        }
      }
      @if (error()) {
        <p role="alert" class="text-xs text-destructive">{{ error() }}</p>
      }
    </fieldset>
  `,
})
export class CourseProgramPicker {
  readonly lang = inject(LanguageService);
  readonly control = input.required<FormControl<number | null>>();
  readonly error = input.required<string>();
  readonly saving = input.required<boolean>();
  protected readonly schools = injectSchoolChoices();
  protected readonly selected = signal<School | null>(null);
  protected readonly shortList = computed(() => (this.selected()?.programs?.length ?? 0) <= NATIVE_CHOICE_LIMIT);
  protected readonly query = signal('');
  protected readonly programs = computed(() =>
    [...(this.selected()?.programs ?? [])].sort((a, b) => a.name.localeCompare(b.name, this.lang.locale())),
  );

  protected chooseSchool(id: string) {
    this.selected.set(this.schools.items().find((school) => school.id === Number(id)) ?? null);
    this.filter('');
  }

  protected filter(term: string) {
    this.query.set(term);
    this.control().reset();
  }
}
