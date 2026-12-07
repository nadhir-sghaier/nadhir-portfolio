import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { routes } from './app.routes';
import { App } from './app';

describe('application shell and routes', () => {
  it('declares the application root component', () => {
    expect(new App()).toBeInstanceOf(App);
  });

  it('registers public pages and a guarded admin route tree', () => {
    const publicRoot = routes.find(route => route.path === '');
    const adminRoot = routes.find(route => route.path === 'admin');
    expect(publicRoot?.children?.map(route => route.path)).toEqual(expect.arrayContaining(['', 'about', 'projects', 'projects/:slug', 'contact']));
    expect(adminRoot?.canActivateChild).toHaveLength(1);
    expect(adminRoot?.children?.map(route => route.path)).toEqual(expect.arrayContaining(['', 'manage/:collection']));
  });
});
