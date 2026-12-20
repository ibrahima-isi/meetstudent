import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Course } from '@models/entities';

@Component({
  selector: 'app-course-schedule',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective],
  host: { class: 'contents' },
  template: `
    @let hours = course().durationHours;
    @let semester = course().semester;
    @if (hours || semester) {
      <p *transloco="let t" class="text-sm text-muted-foreground">
        @if (hours) { {{ t('courses.hours', { count: hours }) }} }
        @if (hours && semester) { · }
        @if (semester) { {{ t('courses.semester', { number: semester }) }} }
      </p>
    }
  `,
})
export class CourseScheduleComponent {
  readonly course = input.required<Course>();
}
