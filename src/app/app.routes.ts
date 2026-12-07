
import { Routes } from '@angular/router';
import { adminGuard } from './core/guards/admin.guard';

export const routes: Routes = [
  {
    path: 'auth',
    children: [
      { path: 'login', data: { authMode: 'login' }, loadComponent: () => import('./features/auth/auth-page').then(m => m.AuthPage) },
      { path: 'register', data: { authMode: 'register' }, loadComponent: () => import('./features/auth/auth-page').then(m => m.AuthPage) },
      { path: 'forgot-password', data: { authMode: 'forgot-password' }, loadComponent: () => import('./features/auth/auth-page').then(m => m.AuthPage) },
      { path: 'callback', loadComponent: () => import('./features/auth/auth-callback').then(m => m.AuthCallback) },
      { path: 'update-password', loadComponent: () => import('./features/auth/update-password').then(m => m.UpdatePassword) },
    ],
  },
  {
    path: 'admin/login',
    pathMatch: 'full',
    redirectTo: '/auth/login',
  },
  {
    path: '',
    loadComponent: () =>
      import('./layouts/public-layout/public-layout')
        .then(m => m.PublicLayout),
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./features/portfolio/home/home').then(m => m.Home),
      },
      {
        path: 'about',
        loadComponent: () => import('./features/portfolio/about/about').then(m => m.About),
      },
      {
        path: 'projects',
        loadComponent: () => import('./features/portfolio/projects/projects').then(m => m.Projects),
      },
      {
        path: 'projects/:slug',
        loadComponent: () => import('./features/portfolio/project-detail/project-detail').then(m => m.ProjectDetail),
      },
      {
        path: 'contact',
        loadComponent: () => import('./features/portfolio/contact/contact').then(m => m.Contact),
      },
    ],
  },
  {
    path: 'admin',
    data: { requiresAuthentication: true },
    canActivateChild: [adminGuard],
    loadComponent: () =>
      import('./layouts/admin-layout/admin-layout')
        .then(m => m.AdminLayout),
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./features/admin/dashboard/dashboard').then(m => m.Dashboard),
      },
      {
        path: 'manage/:collection',
        loadComponent: () => import('./features/admin/content-manager/content-manager').then(m => m.ContentManager),
      },
    ],
  },
  {
    path: '**',
    loadComponent: () => import('./features/not-found/not-found').then(m => m.NotFound),
  }
];
