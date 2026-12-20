import { Directive, output } from '@angular/core';

@Directive({
  selector: 'button[appCatalogueFilterChip]',
  host: {
    class: 'shrink-0 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground cursor-pointer',
    '(click)': 'onClick($event)',
  },
})
export class CatalogueFilterChipDirective {
  readonly filterActivated = output<void>();
  private readonly handledClicks = new WeakSet<Event>();

  protected onClick(event: Event): void {
    // A click handled before Angular stabilizes can also be replayed during hydration.
    if (this.handledClicks.has(event)) return;
    this.handledClicks.add(event);
    this.filterActivated.emit();
  }
}
