<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://github.com/dockview/dockview/blob/HEAD/static/img/dockview-cover-navy.png?raw=true">
  <img src="https://github.com/dockview/dockview/blob/HEAD/static/img/dockview-cover-light.png?raw=true" alt="Dockview: docking layouts for the web" width="720">
</picture>

<h1>dockview-enterprise</h1>

<p>Enterprise features and licensing for dockview</p>

[![npm version](https://img.shields.io/npm/v/dockview-enterprise)](https://www.npmjs.com/package/dockview-enterprise)
[![npm downloads](https://img.shields.io/npm/dm/dockview-enterprise)](https://www.npmjs.com/package/dockview-enterprise)
[![CI](https://img.shields.io/github/actions/workflow/status/dockview/dockview/main.yml?branch=master&label=CI)](https://github.com/dockview/dockview/actions?query=workflow%3ACI)
[![Coverage](https://img.shields.io/sonar/coverage/dockview_dockview?server=https%3A%2F%2Fsonarcloud.io)](https://sonarcloud.io/summary/overall?id=dockview_dockview)
[![Quality gate](https://img.shields.io/sonar/quality_gate/dockview_dockview?server=https%3A%2F%2Fsonarcloud.io)](https://sonarcloud.io/summary/overall?id=dockview_dockview)

</div>

---

`dockview-enterprise` is a drop-in **superset** of the free `dockview` package.
It exports everything `dockview` does and adds the Enterprise features. Importing
it turns them on for every Dockview instance in your app.

**[Live demo](https://dockview.dev/demo)** ·
**[Setup guide](https://dockview.dev/docs/overview/enterprise-setup)** ·
**[Compare editions](https://dockview.dev/docs/overview/licence)** ·
**[Start a free 30-day trial](https://dockview.dev/trial)**

## What it adds

- [Lazy rendering](https://dockview.dev/docs/core/panels/rendering#lazy-rendering): create a panel's content when it is first shown
- [Layout history](https://dockview.dev/docs/core/state/history): undo and redo for layout changes
- [Pinned tabs](https://dockview.dev/docs/core/panels/pinnedTabs), [multi-row tabs](https://dockview.dev/docs/core/panels/multiRowTabs) and a [searchable tab overflow menu](https://dockview.dev/docs/core/panels/advancedOverflow)
- [Auto-hide edge groups](https://dockview.dev/docs/core/groups/autoHideEdgeGroups) and [docking to the edges](https://dockview.dev/docs/core/groups/autoEdgeGroups)
- [Smart guides](https://dockview.dev/docs/core/dnd/smartGuides) for floating groups, and a [drop compass](https://dockview.dev/docs/core/dnd/dndCompass)
- [Keyboard docking and navigation](https://dockview.dev/docs/advanced/keyboard)

## Install

With JavaScript, install it **instead of** `dockview` and import from it wherever
you would import from `dockview`:

```sh
npm install dockview-enterprise
```

With React, Vue or Angular, install it next to `dockview-react`, `dockview-vue` or
`dockview-angular`, and keep importing your components from there.

## Usage

Set your licence key once, where your app starts:

```ts
import { LicenseManager } from 'dockview-enterprise';

LicenseManager.setLicenseKey('your-licence-key');
```

You can try the Enterprise features locally without a key. Dockview then shows a
watermark. You need a licence to deploy to production.

## Licence

`dockview-enterprise` is proprietary software governed by a commercial licence
agreement. See [LICENCE.md](./LICENCE.md), or
[purchase a licence](https://dockview.dev/enterprise).
