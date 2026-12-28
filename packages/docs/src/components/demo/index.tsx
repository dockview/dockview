import React from 'react';
import type { DockviewApi } from 'dockview-react';
import { type Playground, PlaygroundContext } from '../desk/playground';
import '../desk/desk.scss';
import { DemoControls } from './controls';
import { DemoHeader } from './header';
import { switchVariant, useDemoTheme, useExample } from './state';

const EXAMPLES = [
    {
        id: 'features',
        label: 'Features',
        Desk: React.lazy(() => import('../featureDesk')),
    },
    {
        id: 'trading',
        label: 'Trading',
        Desk: React.lazy(() => import('../marketDesk')),
    },
    {
        id: 'reporting',
        label: 'Reporting',
        Desk: React.lazy(() => import('../salesDesk')),
    },
    {
        id: 'code',
        label: 'Code editor',
        Desk: React.lazy(() => import('../codeDesk')),
    },
];

/** One example. It stays in the page once opened, to keep its changes. */
function Stage(props: {
    id: string;
    active: boolean;
    shared: Omit<Playground, 'onApi'>;
    onApi: (id: string, api: DockviewApi) => void;
    Desk: React.ComponentType<{ active: boolean }>;
}) {
    const { id, active, shared, onApi, Desk } = props;
    const playground = React.useMemo(
        () => ({ ...shared, onApi: (api: DockviewApi) => onApi(id, api) }),
        [id, shared, onApi]
    );
    return (
        <div
            role="tabpanel"
            id={`demo-example-${id}`}
            aria-labelledby={`demo-tab-${id}`}
            inert={!active}
        >
            <PlaygroundContext.Provider value={playground}>
                <React.Suspense fallback={null}>
                    <Desk active={active} />
                </React.Suspense>
            </PlaygroundContext.Provider>
        </div>
    );
}

/** The four examples from the landing page, with controls beside them. */
export function Demo() {
    const [current, show] = useExample(
        EXAMPLES.map(({ id }) => id),
        'features'
    );
    const [opened, setOpened] = React.useState([current]);
    const [apis, setApis] = React.useState<Record<string, DockviewApi>>({});
    const [open, setOpen] = React.useState(() => window.innerWidth >= 1100);
    const [slot, setSlot] = React.useState<HTMLElement | null>(null);
    const [drag, setDrag] = React.useState({
        dndCompass: false,
        smartGuides: true,
    });
    const { theme, onTheme } = useDemoTheme();
    const shared = React.useMemo(
        () => ({
            slot,
            theme,
            onTheme,
            options: {
                dndCompass: drag.dndCompass,
                ...(drag.smartGuides ? {} : { smartGuides: undefined }),
            },
        }),
        [slot, theme, onTheme, drag]
    );
    const onApi = React.useCallback(
        (id: string, api: DockviewApi) =>
            setApis((from) => ({ ...from, [id]: api })),
        []
    );

    return (
        <div className="demo-page">
            <DemoHeader
                examples={EXAMPLES}
                current={current}
                onShow={(id) => {
                    show(id);
                    setOpened((from) =>
                        from.includes(id) ? from : [...from, id]
                    );
                }}
                onMode={() => onTheme(null)}
            >
                <a href="/docs/overview/introduction">Docs</a>
                <a href={`/theme-builder${theme ? `?theme=${theme}` : ''}`}>
                    Theme builder
                </a>
                <button type="button" onClick={() => switchVariant('mobile')}>
                    Touch version
                </button>
                <button
                    type="button"
                    className="demo-toggle-controls"
                    aria-pressed={open}
                    onClick={() => setOpen(!open)}
                >
                    Controls
                </button>
            </DemoHeader>
            <div className="demo-body">
                <div className="demo-stage">
                    {EXAMPLES.filter(({ id }) => opened.includes(id)).map(
                        ({ id, Desk }) => (
                            <Stage
                                key={id}
                                id={id}
                                active={id === current}
                                shared={shared}
                                onApi={onApi}
                                Desk={Desk}
                            />
                        )
                    )}
                </div>
                {open && (
                    <DemoControls
                        api={apis[current]}
                        drag={drag}
                        onDrag={setDrag}
                        slot={setSlot}
                        hasSettings={current === 'features'}
                    />
                )}
            </div>
        </div>
    );
}
