# AGENTS.md - dockview-angular

Angular bindings for dockview using standalone components and NgModule.

## Overview

- Peer dependencies: `@angular/core` and `@angular/common` `^21.0.6 || ^22.0.0`, `rxjs >=7.0.0`
- Runtime dependency: `dockview` (re-exports `dockview-core`)
- Entry point: `src/public-api.ts` (ng-packagr entry)

## Source Structure

- `src/public-api.ts` - Public API surface (ng-packagr entry point)
- `src/lib/` - Angular components and services
- `src/index.ts` - Re-exports

## Build

- `build:angular` - Angular Package Format build via `ng-packagr` (`ng-packagr -c tsconfig.lib.json -p ng-package.json`)
- `build:css` - Copies CSS from `dockview-core` (`node scripts/copy-css.js`)
- `build` - Both above in sequence
- No `build:bundle` script (removed due to known OOM issue on limited-heap machines)
- `clean` - Remove `dist/`, `.build/`, `.rollup.cache/`

## Testing

- `test` - Jest with `jest-preset-angular`
- Setup file: `__tests__/setup-jest.ts`
- Config: `jest.config.ts` (project name: `dockview-angular`)

## Config Files

- `tsconfig.lib.json` - ng-packagr TypeScript config
- `ng-package.json` - ng-packagr package config
- Self-contained tsconfig (does not extend root `tsconfig.base.json`)
- Uses `experimentalDecorators` and `emitDecoratorMetadata`

## Known Issues

- Unit tests load zone.js through the test setup, and new Angular apps don't have it. Test a change to rendering both ways (see `component-inputs.spec.ts`) and in a real app (see the root `AGENTS.md`).

## Dependencies

- Depends on: `dockview` (must be built first; build chain: dockview-core -> dockview -> this)
