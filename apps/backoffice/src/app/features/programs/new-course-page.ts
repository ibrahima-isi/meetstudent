import { LanguageService } from '@services/language.service';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Course } from '@models/course';
import { CourseForm } from './course-form';

@Component({
  selector: 'app-new-course-page',
  imports: [CourseForm, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="mb-5 text-2xl font-semibold text-foreground">{{ lang.t('Nouveau cours', 'New course') }}</h1>
    @if (saved(); as course) {
      <p role="status" class="mb-4 text-foreground">{{ lang.t('Cours « ' + course.name + ' » enregistré.', 'Course “' + course.name + '” saved.') }}</p>
      <div class="flex flex-wrap gap-3">
        <button type="button" class="btn btn-primary" (click)="saved.set(null)">{{ lang.t('Ajouter un autre cours', 'Add another course') }}</button>
        <a routerLink="/programs" class="btn btn-secondary">{{ lang.t('Voir les filières', 'View programs') }}</a>
      </div>
    } @else {
      <app-course-form (saved)="saved.set($event)" (cancelled)="router.navigateByUrl('/programs')" />
    }
  `,
})
export class NewCoursePage {
  readonly lang = inject(LanguageService);
  protected readonly router = inject(Router);
  protected readonly saved = signal<Course | null>(null);
}
