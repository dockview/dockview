<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://github.com/dockview/dockview/blob/HEAD/static/img/dockview-cover-navy.png?raw=true">
  <img src="https://github.com/dockview/dockview/blob/HEAD/static/img/dockview-cover-light.png?raw=true" alt="Dockview: docking layouts for the web" width="720">
</picture>

<h1>dockview-vue</h1>

<p>Vue 3 bindings for dockview, a zero dependency layout manager supporting tabs, groups, grids and splitviews</p>

[![npm version](https://img.shields.io/npm/v/dockview-vue)](https://www.npmjs.com/package/dockview-vue)
[![npm downloads](https://img.shields.io/npm/dm/dockview-vue)](https://www.npmjs.com/package/dockview-vue)
[![CI](https://img.shields.io/github/actions/workflow/status/dockview/dockview/main.yml?branch=master&label=CI)](https://github.com/dockview/dockview/actions?query=workflow%3ACI)
[![Coverage](https://img.shields.io/sonar/coverage/dockview_dockview?server=https%3A%2F%2Fsonarcloud.io)](https://sonarcloud.io/summary/overall?id=dockview_dockview)
[![Quality gate](https://img.shields.io/sonar/quality_gate/dockview_dockview?server=https%3A%2F%2Fsonarcloud.io)](https://sonarcloud.io/summary/overall?id=dockview_dockview)
[![Bundle size](https://img.shields.io/bundlephobia/minzip/dockview-vue?label=size)](https://bundlephobia.com/result?p=dockview-vue)

</div>

---

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://github.com/dockview/dockview/blob/HEAD/static/img/demo-features-dark.webp?raw=true">
  <img src="https://github.com/dockview/dockview/blob/HEAD/static/img/demo-features-light.webp?raw=true" alt="The Dockview features demo: groups docked in a grid and at the edges, tab groups, a pinned tab, and a floating window that holds two groups">
</picture>

**[Live demo](https://dockview.dev/demo)** ·
**[Quickstart](https://dockview.dev/docs/overview/quickstart)** ·
**[Documentation](https://dockview.dev/docs/overview/introduction)** ·
**[Theme builder](https://dockview.dev/theme-builder)** ·
**[What's new in v9](https://dockview.dev/docs/releases/whats-new/whats-new-v9)**

Upgrading from v8? Read the [migration guide](https://dockview.dev/docs/releases/migrating/migrating-to-v9).

## Features

- Tabs, groups and splits that users rearrange by dragging, with mouse, touch or pen
- Floating groups inside the layout, and popout groups in their own browser window
- Edge groups: panels docked to the sides of the layout that collapse to a strip
- Tab groups: named, coloured sets of tabs that collapse
- Save the whole layout to JSON and load it back
- Light and dark themes, all customisable with CSS variables
- ARIA roles, screen reader announcements and keyboard focus
- Context menus for tabs, custom tab components and header actions
- Works in shadow DOM and under a strict Content Security Policy
- No runtime dependencies outside the Dockview packages

[Dockview Enterprise](https://dockview.dev/docs/overview/licence) is a separate,
commercially licensed package. It adds lazy rendering, undo and redo, pinned tabs,
multi-row tabs, auto-hide edge groups, smart guides and keyboard docking.

The trading example from the [live demo](https://dockview.dev/demo?example=trading):

![The Dockview trading demo: a price chart, order book and market list in docked groups, with a floating order form](https://github.com/dockview/dockview/blob/HEAD/static/img/demo-hero.webp?raw=true)

## Quick Start

Needs `vue` 3.4 or later.

```sh
npm install dockview-vue
```

```vue
<script setup lang="ts">
import { DockviewVue, themeDark, type DockviewReadyEvent } from 'dockview-vue';
import 'dockview-vue/dist/styles/dockview.css';

function onReady({ api }: DockviewReadyEvent) {
    api.addPanel({ id: 'panel_1', component: 'default', title: 'Panel 1' });
    api.addPanel({
        id: 'panel_2',
        component: 'default',
        title: 'Panel 2',
        position: { referencePanel: 'panel_1', direction: 'right' },
    });
}
</script>

<template>
    <div style="height: 100dvh">
        <DockviewVue
            style="width: 100%; height: 100%"
            :theme="themeDark"
            @ready="onReady"
        >
            <template #panel-default="{ api }">
                <div>Hello from {{ api.title }}</div>
            </template>
        </DockviewVue>
    </div>
</template>
```

The element around Dockview needs a height of its own. If its height is auto, the
layout collapses to zero and nothing shows.

Panels, tabs (`#tab-<name>`, `#defaultTab`), header actions
(`#rightHeaderActions`, `#leftHeaderActions`, `#prefixHeaderActions`) and the
watermark (`#watermark`) can all be declared as scoped slots, or passed as
components through the `components`, `tabComponents` and `*Component` props.

See the [documentation](https://dockview.dev/docs/overview/introduction) for more examples.

Want to verify our builds? Go [here](https://www.npmjs.com/package/dockview-vue#Provenance).
