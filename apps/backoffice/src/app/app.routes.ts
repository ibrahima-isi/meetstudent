import { Routes } from '@angular/router';
import { adminGuard, staffGuard } from '@guards/admin.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./features/auth/login-page/login-page').then((m) => m.LoginPage),
  },
  {
    path: '',
    canActivate: [adminGuard],
    canActivateChild: [staffGuard],
    loadComponent: () => import('./features/shell/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'moderation' },
      {
        path: 'profile',
        loadComponent: () => import('./features/profile/profile-page').then((m) => m.ProfilePage),
      },
      {
        path: 'moderation',
        loadComponent: () => import('./features/moderation/moderation-page').then((m) => m.ModerationPage),
      },
      {
        path: 'schools',
        loadComponent: () => import('./features/schools/schools-page').then((m) => m.SchoolsPage),
      },
      {
        path: 'programs',
        loadComponent: () => import('./features/programs/programs-page').then((m) => m.ProgramsPage),
      },
      {
        path: 'courses',
        loadComponent: () => import('./features/programs/new-course-page').then((m) => m.NewCoursePage),
      },
      {
        path: 'tags',
        loadComponent: () => import('./features/tags/tags-page').then((m) => m.TagsPage),
      },
      {
        path: 'experts',
        loadComponent: () => import('./features/experts/experts-page').then((m) => m.ExpertsPage),
      },
      {
        path: 'messages',
        loadComponent: () => import('./features/messages/messages-page').then((m) => m.MessagesPage),
      },
      {
        path: 'forum',
        loadComponent: () => import('./features/forum/forum-page').then((m) => m.ForumPage),
      },
      {
        path: 'staff',
        loadComponent: () => import('./features/staff/staff-page').then((m) => m.StaffPage),
      },
      {
        path: 'settings',
        loadComponent: () => import('./features/settings/settings-page').then((m) => m.SettingsPage),
      },
    ],
  },
  {
    path: '**',
    loadComponent: () => import('./features/not-found/not-found-page').then((m) => m.NotFoundPage),
  },
];
