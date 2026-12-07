# Repository Guidelines

## Project Structure & Module Organization

This repository is an Angular 21 standalone application. Application code lives in `src/app`: `core/` contains shared services, models, and guards; `features/` contains portfolio, admin, and authentication pages; and `layouts/` contains the public and admin shells. Global styles are in `src/styles.css`; static files are in `public/`. Supabase configuration, migrations, and read-only setup checks are under `supabase/`. Keep feature tests beside their implementation as `*.spec.ts` files.

## Build, Test, and Development Commands

Run commands from the repository root:

- `npm start` (or `npx ng serve`) starts the local development server at `http://localhost:4200`.
- `npm run build` (or `npx ng build`) creates the production build in `dist/`.
- `npm test` (or `npx ng test`) runs the Angular unit-test target using Vitest.
- `npm run watch` rebuilds continuously with the development configuration.

## Coding Style & Naming Conventions

Follow `.editorconfig`: UTF-8, two spaces, final newline, and no trailing whitespace; TypeScript uses single quotes. TypeScript classes use PascalCase, methods and fields use camelCase, and Angular selectors use the `app-` prefix. Keep components feature-local, use standalone imports and strict template typing, and follow the existing paired `.ts`, `.html`, and `.css` naming. Preserve French/English behavior when changing user-facing text.

## Testing Guidelines

Name tests `*.spec.ts` and keep them beside the code they cover. Use Vitest and existing Angular service/component patterns; run `npm test` after behavior changes and `npm run build` before submitting. Add focused tests for authorization, session state, form validation, and failure paths when relevant. Do not represent mocked tests as live Supabase verification.

## Security & Supabase

Use only the public/publishable Supabase key in browser code. Keep authorization in existing Auth services and RLS policies; never disable RLS or add service-role secrets to frontend configuration. Create versioned migrations for schema or policy changes, and do not apply production SQL without explicit approval.

## Commits & Pull Requests

Git history is not available in this checkout, so no repository-specific commit convention could be confirmed. Use concise imperative commit subjects (for example, `Harden client session checks`). PRs should describe user-visible and security changes, link relevant issues, list tests run, and include screenshots for UI changes.
