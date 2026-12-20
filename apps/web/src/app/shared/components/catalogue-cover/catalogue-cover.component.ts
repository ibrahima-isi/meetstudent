import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MeshBackgroundComponent } from '@shared/components/mesh-background/mesh-background.component';

@Component({
  selector: 'app-catalogue-cover',
  imports: [MeshBackgroundComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section class="relative isolate overflow-hidden pb-16 pt-32 lg:pb-20 lg:pt-40">
      <app-mesh-background />
      @if (heading()) {
        <div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <h1 class="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">{{ heading() }}</h1>
          <p class="mt-5 max-w-xl text-lg text-foreground/75">{{ description() }}</p>
        </div>
      }
      <ng-content />
    </section>
  `,
})
export class CatalogueCoverComponent {
  readonly heading = input('');
  readonly description = input('');
}
