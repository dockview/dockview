<div align="center">

<img src="static/img/dockview-logo-white.png#gh-light-mode-only" alt="Dockview: docking layouts for the web" width="600">
<img src="static/img/dockview-logo-navy.png#gh-dark-mode-only" alt="Dockview: docking layouts for the web" width="600">

<h1>docking engine for the web</h1>

<p>Zero dependency layout manager supporting tabs, groups, grids and splitviews. Supports React, Vue, Angular and JavaScript</p>

[![npm version](https://img.shields.io/npm/v/dockview)](https://www.npmjs.com/package/dockview)
[![npm downloads](https://img.shields.io/npm/dm/dockview)](https://www.npmjs.com/package/dockview-core)
[![CI](https://img.shields.io/github/actions/workflow/status/dockview/dockview/main.yml?branch=master&label=CI)](https://github.com/dockview/dockview/actions?query=workflow%3ACI)
[![Coverage](https://img.shields.io/sonar/coverage/dockview_dockview?server=https%3A%2F%2Fsonarcloud.io)](https://sonarcloud.io/summary/overall?id=dockview_dockview)
[![Quality gate](https://img.shields.io/sonar/quality_gate/dockview_dockview?server=https%3A%2F%2Fsonarcloud.io)](https://sonarcloud.io/summary/overall?id=dockview_dockview)
[![Bundle size](https://img.shields.io/bundlephobia/minzip/dockview?label=size)](https://bundlephobia.com/result?p=dockview)

</div>

---

<img src="static/img/demo-features-light.webp#gh-light-mode-only" alt="The Dockview features demo: groups docked in a grid and at the edges, tab groups, a pinned tab, and a floating window that holds two groups">
<img src="static/img/demo-features-dark.webp#gh-dark-mode-only" alt="The Dockview features demo: groups docked in a grid and at the edges, tab groups, a pinned tab, and a floating window that holds two groups">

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

![The Dockview trading demo: a price chart, order book and market list in docked groups, with a floating order form](static/img/demo-hero.webp)

## Packages

| Package                                                                    | Description                                                              | Version                                                                                                               |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| [`dockview`](https://www.npmjs.com/package/dockview)                       | JavaScript, no framework needed                                          | [![npm version](https://img.shields.io/npm/v/dockview)](https://www.npmjs.com/package/dockview)                       |
| [`dockview-react`](https://www.npmjs.com/package/dockview-react)           | React bindings (peer: `react` 16.8–19)                                   | [![npm version](https://img.shields.io/npm/v/dockview-react)](https://www.npmjs.com/package/dockview-react)           |
| [`dockview-vue`](https://www.npmjs.com/package/dockview-vue)               | Vue 3 bindings (peer: `vue` ≥3.4)                                        | [![npm version](https://img.shields.io/npm/v/dockview-vue)](https://www.npmjs.com/package/dockview-vue)               |
| [`dockview-angular`](https://www.npmjs.com/package/dockview-angular)       | Angular bindings (peer: `@angular/core` ≥21.0.6)                         | [![npm version](https://img.shields.io/npm/v/dockview-angular)](https://www.npmjs.com/package/dockview-angular)       |
| [`dockview-enterprise`](https://www.npmjs.com/package/dockview-enterprise) | Enterprise features, drop-in superset of `dockview` (commercial licence) | [![npm version](https://img.shields.io/npm/v/dockview-enterprise)](https://www.npmjs.com/package/dockview-enterprise) |

## Installation

```bash
npm install dockview          # JavaScript
npm install dockview-react    # React
npm install dockview-vue      # Vue
npm install dockview-angular  # Angular
```

## Quick Start (React)

```tsx
import {
    DockviewReact,
    themeDark,
    type DockviewReadyEvent,
    type IDockviewPanelProps,
} from 'dockview-react';
import 'dockview-react/dist/styles/dockview.css';

const components = {
    default: ({ api }: IDockviewPanelProps) => <div>Hello from {api.title}</div>,
};

function onReady({ api }: DockviewReadyEvent) {
    api.addPanel({ id: 'panel_1', component: 'default', title: 'Panel 1' });
    api.addPanel({
        id: 'panel_2',
        component: 'default',
        title: 'Panel 2',
        position: { referencePanel: 'panel_1', direction: 'right' },
    });
}

export default function App() {
    return (
        <div style={{ height: '100dvh' }}>
            <DockviewReact
                theme={themeDark}
                components={components}
                onReady={onReady}
            />
        </div>
    );
}
```

The element around Dockview needs a height of its own. If its height is auto, the
layout collapses to zero and nothing shows.

For JavaScript, Vue and Angular see the [quickstart](https://dockview.dev/docs/overview/quickstart).

## Development

This project is a monorepo using [Yarn v1](https://classic.yarnpkg.com) workspaces.

```bash
yarn install    # Install dependencies
yarn build      # Build all packages
yarn test       # Run tests
yarn lint       # Lint all packages
yarn format     # Format all packages
```

## Contributing

Contributions are welcome! Please open an [issue](https://github.com/dockview/dockview/issues) or submit a pull request.

## Licence

This repository contains packages under more than one licence. Everything is MIT
except `dockview-enterprise`, which is proprietary and governed by a commercial
licence agreement.

See [LICENCE.md](./LICENCE.md) for the breakdown. Each published package ships
its own `LICENCE.md`, which is the authoritative licence for that package.

---

Want to verify our builds? Go [here](https://www.npmjs.com/package/dockview-react#Provenance).
