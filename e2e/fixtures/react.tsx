import * as React from 'react';
import { createRoot } from 'react-dom/client';
import 'dockview-enterprise';
import {
    DockviewReact,
    type IDockviewPanelProps,
    themeLight,
} from 'dockview-react';

const Panel = (props: IDockviewPanelProps) => (
    <div className="dv-test-panel">{props.api.id}</div>
);

const components = { default: Panel };
// one hidden panel kept, so going round three tabs recreates their content
const lazyRendering = { maxCached: 1 };

createRoot(document.getElementById('app')!).render(
    <DockviewReact
        theme={themeLight}
        components={components}
        lazyRendering={lazyRendering}
        onReady={({ api }) => {
            Object.assign(window, { __dockview: api, __ready: true });
        }}
    />
);
