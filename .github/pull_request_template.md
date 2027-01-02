## Description

<!-- What does this PR do and why? Link the issue it fixes, for example "Fixes #123". -->

## Type of change

<!-- Check all that apply -->

- [ ] Bug fix
- [ ] New feature
- [ ] Breaking change
- [ ] Documentation
- [ ] Refactor / cleanup
- [ ] Tests
- [ ] Build / CI / tooling

## Affected packages

<!-- Check all that apply -->

- [ ] `dockview-core`
- [ ] `dockview`
- [ ] `dockview-react`
- [ ] `dockview-vue`
- [ ] `dockview-angular`
- [ ] `dockview-enterprise`
- [ ] `docs`

## Screenshots

<!-- For a change to what users see: before and after, taken at this PR's head. See "Screenshots for PR descriptions" in AGENTS.md. Otherwise delete this section. -->

## How to test

<!-- How can a reviewer check this change? Describe the steps, link to a sandbox, or name the tests. For a change to a framework package, or to how core creates, updates or disposes what one renders, say which real app you ran it in and on which framework versions. -->

## Checklist

- [ ] `yarn lint` passes
- [ ] `yarn format:check` passes
- [ ] `yarn test` passes
- [ ] `yarn test:e2e` passes, for a change to layout, dragging, popouts or styles (CI doesn't run it)
- [ ] `yarn gen` has been run and any changes to `__generated__/` are committed
- [ ] I have added or updated tests where applicable, and a bug fix has a test that fails without it
- [ ] Public API changes and behaviour changes are listed in the description
- [ ] Breaking changes are in the migration guide
