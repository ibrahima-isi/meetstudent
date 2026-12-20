import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Course } from '@models/course';
import { CourseForm } from './course-form';

@Component({
  selector: 'app-new-course-page',
  imports: [CourseForm, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="mb-5 text-2xl font-semibold text-foreground">Nouveau cours</h1>
    @if (saved(); as course) {
      <p role="status" class="mb-4 text-foreground">Cours « {{ course.name }} » enregistré.</p>
      <div class="flex flex-wrap gap-3">
        <button type="button" class="btn btn-primary" (click)="saved.set(null)">Ajouter un autre cours</button>
        <a routerLink="/programs" class="btn btn-secondary">Voir les filières</a>
      </div>
    } @else {
      <app-course-form (saved)="saved.set($event)" (cancelled)="router.navigateByUrl('/programs')" />
    }
  `,
})
export class NewCoursePage {
  protected readonly router = inject(Router);
  protected readonly saved = signal<Course | null>(null);
}
