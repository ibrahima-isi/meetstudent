import { DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, expand } from 'rxjs';
import { School } from '@models/school';
import { SchoolService } from '@services/school.service';

/** Load every page before enabling search. A retry resumes at the first missing page. */
export function injectSchoolChoices() {
  const service = inject(SchoolService);
  const destroyRef = inject(DestroyRef);
  const items = signal<School[]>([]);
  const state = signal<'loading' | 'failed' | 'ready'>('loading');
  let next = 0;

  function load() {
    state.set('loading');
    const page = () => service.list(next, 200);
    page().pipe(
      expand(result => ++next < result.totalPages ? page() : EMPTY),
      takeUntilDestroyed(destroyRef),
    ).subscribe({
      next: result => items.update(previous => [...previous, ...result.content]),
      complete: () => state.set('ready'),
      error: () => state.set('failed'),
    });
  }

  load();
  return { items, state, retry: load };
}
