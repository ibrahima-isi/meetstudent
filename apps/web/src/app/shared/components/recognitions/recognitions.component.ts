import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Subject, catchError, combineLatest, of, startWith, switchMap } from 'rxjs';
import { LocaleService } from '@services/locale.service';
import { RecognitionService, RecognitionTarget } from '@services/recognition.service';
import { ErrorStateComponent } from '@shared/components/error-state/error-state.component';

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
  protected readonly retry = new Subject<void>();
  private readonly request = computed(() => ({ target: this.target(), id: this.entityId() }));

  protected readonly previewSize = 3;
  protected readonly expanded = linkedSignal({ source: this.request, computation: () => false });

  protected readonly records = toSignal(
    combineLatest([toObservable(this.request), this.retry.pipe(startWith(undefined))]).pipe(
      switchMap(([{ target, id }]) =>
        this.service.list(target, id).pipe(
          startWith('loading' as const),
          catchError(() => of('error' as const)),
        ),
      ),
    ),
  );
}
