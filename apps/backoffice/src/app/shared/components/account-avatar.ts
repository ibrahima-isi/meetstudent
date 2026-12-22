import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-account-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    class: 'inline-grid shrink-0 place-items-center rounded-full bg-brand font-semibold text-brand-foreground',
  },
  template: `
    @if (initials()) {
      {{ initials() }}
    } @else {
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <circle cx="12" cy="8" r="4"/><path d="M4 21a8 7 0 0 1 16 0"/>
      </svg>
    }
  `,
})
export class AccountAvatar {
  readonly name = input.required<string>();
  readonly initials = computed(() => {
    const parts = this.name().trim().split(/\s+/);
    const words = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
    return words.map(word => Array.from(word)[0]).join('').toUpperCase();
  });
}
