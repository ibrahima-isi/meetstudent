import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, forwardRef, inject, input, signal } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

export const NATIVE_CHOICE_LIMIT = 10;

type Choice = string | { id: number; name: string; code?: string | null };
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function rank(name: string, term: string): number {
  if (name.startsWith(term)) return 0;
  if (!name.includes(term)) return 3; // Only the code matched.
  for (let at = name.indexOf(term); at > 0; at = name.indexOf(term, at + 1)) {
    if (/[^\p{L}\p{N}]/u.test(name[at - 1])) return 1;
  }
  return 2;
}

/** The query is transient. Angular forms only receive an explicit choice or a reset. */
@Component({
  selector: 'app-name-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => NamePicker), multi: true }],
  host: { class: 'relative block min-w-0' },
  template: `
    @if (choices().length <= nativeLimit) {
      <select #select [id]="fieldId()" [attr.data-testid]="testId()" class="field-input"
        [disabled]="disabled()" [attr.aria-invalid]="invalid()" [attr.aria-describedby]="descriptionId()"
        [attr.aria-required]="mandatory() || null" (change)="choose(select.value)" (blur)="touch()">
        <option value="" [selected]="!value()">{{ matches().length || !term() ? placeholder() : noResults() }}</option>
        @for (item of matches(); track item.value) {
          <option [value]="item.value" [selected]="item.value === value()">{{ item.label }}</option>
        }
      </select>
    } @else {
      <input #field [id]="fieldId()" [attr.data-testid]="testId()" type="text" class="field-input field-search truncate"
        role="combobox" aria-autocomplete="list" autocomplete="off" spellcheck="false"
        [disabled]="disabled()" [attr.aria-invalid]="invalid()" [attr.aria-describedby]="descriptionId()"
        [attr.aria-required]="mandatory() || null" [attr.aria-expanded]="open()"
        [attr.aria-controls]="open() ? fieldId() + '-list' : null"
        [attr.aria-activedescendant]="open() && results()[active()] ? fieldId() + '-' + active() : null"
        [placeholder]="placeholder()" [value]="query() ?? selectedLabel()"
        (focus)="show(field)" (click)="show(field)" (input)="search(field.value)"
        (keydown)="navigate($event)" (blur)="close(); touch()" />
      @if (open()) {
        <div class="absolute z-30 mt-1.5 max-h-64 w-full overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-1 shadow-lg">
          <ul [id]="fieldId() + '-list'" role="listbox" [attr.aria-label]="placeholder()">
            @for (item of results(); track item.value; let i = $index) {
              <li role="option" [id]="fieldId() + '-' + i" [attr.aria-selected]="value() === item.value"
                class="cursor-pointer rounded-lg px-3 py-2.5 text-sm wrap-anywhere hover:bg-accent"
                [class.bg-brand-soft]="active() === i" [class.font-semibold]="value() === item.value"
                (mousedown)="$event.preventDefault()" (click)="choose(item.value)">{{ item.label }}</li>
            }
          </ul>
          @if (!results().length) {
            <p role="status" class="px-3 py-2.5 text-sm text-muted-foreground">{{ noResults() }}</p>
          }
        </div>
      }
    }
  `,
})
export class NamePicker implements ControlValueAccessor {
  protected readonly nativeLimit = NATIVE_CHOICE_LIMIT;
  readonly fieldId = input.required<string>();
  readonly options = input.required<readonly Choice[]>();
  readonly placeholder = input.required<string>();
  readonly noResults = input.required<string>();
  readonly testId = input<string>();
  readonly invalid = input<boolean | null>(null);
  readonly descriptionId = input<string | null>(null);
  readonly mandatory = input(false);
  readonly showCode = input(false);
  readonly nativeSearch = input('');
  readonly numeric = input(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly disabled = signal(false);
  protected readonly value = signal('');
  protected readonly query = signal<string | null>(null);
  protected readonly active = signal(-1);
  protected readonly open = signal(false);
  protected readonly choices = computed(() => this.options().map(option => {
    const value = typeof option === 'string' ? option : String(option.id);
    const name = typeof option === 'string' ? option : option.name;
    const code = typeof option !== 'string' && this.showCode() ? option.code : null;
    const label = code ? name + ' · ' + code : name;
    const normalizedName = fold(name);
    return { value, label, normalizedName, text: code ? fold(label) : normalizedName };
  }));
  protected readonly selectedLabel = computed(() => this.choices().find(item => item.value === this.value())?.label ?? '');
  protected readonly term = computed(() => fold((this.query() ?? this.nativeSearch()).trim()));
  protected readonly matches = computed(() => {
    const term = this.term();
    if (!term) return this.choices();
    return this.choices().filter(item => item.text.includes(term))
      .sort((a, b) => rank(a.normalizedName, term) - rank(b.normalizedName, term));
  });
  protected readonly results = computed(() =>
    this.term() ? this.matches() : [{ value: '', label: this.placeholder() }, ...this.matches()],
  );

  constructor() {
    // The first arrow key can mount the list and move the highlight in the same render.
    afterRenderEffect(() => {
      const index = this.active();
      if (this.open() && this.results()[index]) {
        this.host.nativeElement.querySelectorAll('[role=option]')[index]?.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  private change: (value: string | number | null) => void = () => {};
  protected touch = () => {};
  registerOnChange(fn: typeof this.change) { this.change = fn; }
  registerOnTouched(fn: () => void) { this.touch = fn; }
  setDisabledState(disabled: boolean) {
    this.disabled.set(disabled);
    if (disabled) this.close();
  }
  writeValue(value: string | number | null) {
    this.value.set(String(value ?? ''));
    this.close();
  }

  protected show(field: HTMLInputElement) {
    if (this.query() === null) field.select();
    this.open.set(true);
  }

  protected search(text: string) {
    this.query.set(text);
    this.open.set(true);
    this.active.set(0);
  }

  protected close() {
    this.open.set(false);
    this.query.set(null);
    this.active.set(-1);
  }

  protected choose(value: string) {
    if (value === this.value()) return this.close();
    this.writeValue(value);
    this.change(this.numeric() ? (value ? Number(value) : null) : value);
  }

  protected navigate(event: KeyboardEvent) {
    if (event.isComposing) return;
    const key = event.key;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      this.open.set(true);
      const count = this.results().length;
      if (!count) return;
      const next = this.active() < 0 ? (key === 'ArrowDown' ? 0 : count - 1)
        : (this.active() + (key === 'ArrowDown' ? 1 : -1) + count) % count;
      this.active.set(next);
    } else if (this.open() && (key === 'Escape' || key === 'Enter')) {
      event.preventDefault();
      event.stopPropagation();
      const item = this.results()[this.active()];
      if (key === 'Escape') this.close();
      else if (item) this.choose(item.value);
    }
  }
}
