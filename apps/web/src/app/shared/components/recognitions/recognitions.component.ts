import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Subject, catchError, exhaustMap, of, scan, startWith, switchMap } from 'rxjs';
import { LocaleService } from '@services/locale.service';
import { Recognition, RecognitionService, RecognitionTarget } from '@services/recognition.service';
import { ErrorStateComponent } from '@shared/components/error-state/error-state.component';

interface DecisionList {
  items: Recognition[];
  nextPage: number;
  more: boolean;
  status: 'loading' | 'error' | 'ready';
}

@Component({
  selector: 'app-recognitions',
  imports: [ErrorStateComponent, RouterLink, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './recognitions.component.html',
})
export class RecognitionsComponent {
  readonly target = input.required<RecognitionTarget>();
  readonly entityId = input.required<number>();
  readonly catalogueSourceUrl = input<string | null>();

  protected readonly listing = computed(() => {
    const href = this.catalogueSourceUrl();
    if (!href || !URL.canParse(href)) return null;
    const url = new URL(href);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return {
      href,
      host: url.hostname.replace(/^www\./, ''),
      archived: url.hostname === 'web.archive.org',
    };
  });

  private readonly service = inject(RecognitionService);
  protected readonly locale = inject(LocaleService);
  protected readonly loadPage = new Subject<number>();
  private readonly request = computed(() => ({ target: this.target(), id: this.entityId() }));

  protected readonly records = toSignal(
    toObservable(this.request).pipe(
      switchMap(({ target, id }) =>
        this.loadPage.pipe(
          startWith(0),
          exhaustMap(page =>
            this.service.list(target, id, page).pipe(
              startWith('loading' as const),
              catchError(() => of('error' as const)),
            ),
          ),
          scan((state: DecisionList, result): DecisionList => {
            if (typeof result === 'string') return { ...state, status: result };
            return {
              items: [...state.items, ...result.content],
              nextPage: result.number + 1,
              more: result.number + 1 < result.totalPages,
              status: 'ready',
            };
          }, { items: [], nextPage: 0, more: false, status: 'loading' } satisfies DecisionList),
        ),
      ),
    ),
  );
}
