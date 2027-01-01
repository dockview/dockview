import React from 'react';
import type { DockviewApi, IDockviewPanel } from 'dockview-react';
import { listen } from '../codeDesk/state';

interface Entry {
    id: number;
    kind: 'call' | 'event';
    name: string;
    detail?: string;
}

const LOG_LENGTH = 40;
let nextId = 0;

const PLACES = {
    grid: 'In the layout',
    floating: 'Floating',
    popout: 'In its own window',
    edge: 'Docked at the edge',
} as const;

export interface DragOptions {
    dndCompass: boolean;
    smartGuides: boolean;
}

/** Lists what the layout reports, and the calls made from the panel. */
function useLog(api: DockviewApi | undefined) {
    const [log, setLog] = React.useState<Entry[]>([]);
    const add = React.useCallback(
        (kind: Entry['kind'], name: string, detail?: string) =>
            setLog((from) =>
                [{ id: nextId++, kind, name, detail }, ...from].slice(
                    0,
                    LOG_LENGTH
                )
            ),
        []
    );

    React.useEffect(() => {
        setLog([]);
        return api && listen(api, (name, detail) => add('event', name, detail));
    }, [api, add]);

    return { log, add };
}

function Selected(props: {
    api: DockviewApi;
    panel: IDockviewPanel;
    call: (code: string, run: () => void) => void;
}) {
    const { api, panel, call } = props;
    const place = panel.api.location.type;
    const maximised = panel.api.isMaximized();
    const pinned = panel.api.isPinned;

    return (
        <>
            <h2>
                {panel.title}
                <small>{PLACES[place]}</small>
            </h2>
            <div className="demo-actions">
                {place === 'grid' || place === 'edge' ? (
                    <button
                        type="button"
                        onClick={() =>
                            call('api.addFloatingGroup(panel)', () =>
                                api.addFloatingGroup(panel, {
                                    width: 380,
                                    height: 280,
                                })
                            )
                        }
                    >
                        Float
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() =>
                            call(
                                "panel.group.api.moveTo({ position: 'right' })",
                                () =>
                                    panel.group.api.moveTo({
                                        position: 'right',
                                    })
                            )
                        }
                    >
                        Dock
                    </button>
                )}
                <button
                    type="button"
                    disabled={place === 'popout'}
                    onClick={() =>
                        call('api.addPopoutGroup(panel)', () => {
                            void api.addPopoutGroup(panel);
                        })
                    }
                >
                    New window
                </button>
                <button
                    type="button"
                    disabled={place !== 'grid'}
                    onClick={() =>
                        maximised
                            ? call('panel.api.exitMaximized()', () =>
                                  panel.api.exitMaximized()
                              )
                            : call('panel.api.maximize()', () =>
                                  panel.api.maximize()
                              )
                    }
                >
                    {maximised ? 'Restore' : 'Maximise'}
                </button>
                <button
                    type="button"
                    disabled={place === 'edge'}
                    onClick={() =>
                        call(`panel.api.setPinned(${!pinned})`, () =>
                            panel.api.setPinned(!pinned)
                        )
                    }
                >
                    {pinned ? 'Unpin' : 'Pin'}
                </button>
                <button
                    type="button"
                    onClick={() =>
                        call('panel.api.close()', () => panel.api.close())
                    }
                >
                    Close
                </button>
            </div>
        </>
    );
}

function Toggle(props: {
    label: string;
    prop: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}) {
    return (
        <label className="demo-toggle">
            <input
                type="checkbox"
                checked={props.checked}
                onChange={(event) => props.onChange(event.target.checked)}
            />
            {props.label}
            <code>{props.prop}</code>
        </label>
    );
}

export function DemoControls(props: {
    api: DockviewApi | undefined;
    drag: DragOptions;
    onDrag: (drag: DragOptions) => void;
    slot: (element: HTMLElement | null) => void;
    /** The example has settings to put in the slot. */
    hasSettings: boolean;
}) {
    const { api, drag, onDrag } = props;
    const { log, add } = useLog(api);
    const [copied, setCopied] = React.useState(false);
    const [, redraw] = React.useReducer((count: number) => count + 1, 0);

    React.useEffect(() => {
        const disposables = [
            api?.onDidActivePanelChange(redraw),
            api?.onDidLayoutChange(redraw),
            api?.onDidMaximizedGroupChange(redraw),
            api?.onDidPanelPinnedChange(redraw),
        ];
        return () => disposables.forEach((item) => item?.dispose());
    }, [api]);

    const call = (code: string, run: () => void) => {
        add('call', code);
        run();
    };
    const panel = api?.activePanel;

    return (
        <aside className="desk demo-controls" aria-label="Controls">
            <section>
                {panel ? (
                    <Selected api={api} panel={panel} call={call} />
                ) : (
                    <p>Click a tab to select it.</p>
                )}
            </section>
            <section className="demo-settings" hidden={!props.hasSettings}>
                <h3>Look</h3>
                <div ref={props.slot} />
            </section>
            <section>
                <h3>Dragging</h3>
                <Toggle
                    label="Drop compass"
                    prop="dndCompass"
                    checked={drag.dndCompass}
                    onChange={(dndCompass) => onDrag({ ...drag, dndCompass })}
                />
                <Toggle
                    label="Snap floating groups"
                    prop="smartGuides"
                    checked={drag.smartGuides}
                    onChange={(smartGuides) => onDrag({ ...drag, smartGuides })}
                />
            </section>
            <section className="demo-log">
                <h3>
                    Calls and events
                    <button
                        type="button"
                        onClick={() => {
                            void navigator.clipboard
                                .writeText(
                                    JSON.stringify(api?.toJSON(), null, 2)
                                )
                                .then(() => {
                                    setCopied(true);
                                    setTimeout(() => setCopied(false), 1500);
                                });
                        }}
                    >
                        {copied ? 'Copied' : 'Copy layout JSON'}
                    </button>
                </h3>
                <ol>
                    {log.map(({ id, kind, name, detail }) => (
                        <li key={id} className={`demo-${kind}`}>
                            <code>{name}</code>
                            {detail && <span>{detail}</span>}
                        </li>
                    ))}
                    {log.length === 0 && (
                        <li>Move a tab or press a button above.</li>
                    )}
                </ol>
            </section>
        </aside>
    );
}
