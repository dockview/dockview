import * as React from 'react';
import {
    DockviewApi,
    DockviewGroupPanel,
    DockviewHeaderPosition,
    EdgeGroupPosition,
    IDockviewPanel,
} from 'dockview-react';
import { SB } from './sidebarTheme';
import {
    defaultConfig,
    nextId,
    populateEdgeGroups,
    setupEdgeGroups,
} from './defaultLayout';
import { usePopover } from './popover';
import { PanelBuilder } from './panelBuilder';

// The demo's side panel, laid out like an inspector:
//   Selection  - the focused tab and its group, with their actions
//   Layout     - add panels and groups, edge groups, save / restore
//   Options    - dockview options, each labelled with the prop it sets
//   Developer  - demo-only debugging aids
// Keyboard shortcuts sit behind the keyboard button in the header.
//
// Buttons carry `dv-cp-*` classes for hover and focus states (see app.scss);
// everything else is inline so the panel also works in the CodeSandbox build.

const STORAGE_KEY = 'dv-demo-state-v9';

const RADIUS = 4;

export type ControlsPanelProps = {
    open: boolean;
    onClose: () => void;
    api?: DockviewApi;
    activePanel?: string;
    activeGroup?: string;
    hasCustomWatermark: boolean;
    toggleCustomWatermark: () => void;
    hasCustomGhost: boolean;
    toggleCustomGhost: () => void;
    dndCompass: boolean;
    onToggleDndCompass: () => void;
    smartGuides: boolean;
    onToggleSmartGuides: () => void;
    proportionalLayout: boolean;
    onToggleProportionalLayout: () => void;
    debug: boolean;
    onToggleDebug: () => void;
    showLogs: boolean;
    onToggleShowLogs: () => void;
};

// ── Primitives ───────────────────────────────────────────────────────────────

// The demo styles every <button> (fixed height, fill, outline). Each button
// here resets those inline so only the panel's own look applies.
const buttonReset: React.CSSProperties = {
    height: 'auto',
    margin: 0,
    outline: 'none',
    border: 'none',
    background: 'none',
    fontFamily: SB.ui,
    cursor: 'pointer',
};

const Code = (props: { children: React.ReactNode }) => (
    <code
        style={{
            fontFamily: SB.mono,
            fontSize: 11,
            color: SB.muted,
            background: 'none',
            border: 'none',
            padding: 0,
        }}
    >
        {props.children}
    </code>
);

const Section = (props: {
    title: string;
    children: React.ReactNode;
    last?: boolean;
}) => (
    <section
        style={{
            padding: '12px 14px 14px',
            borderBottom: props.last ? 'none' : `1px solid ${SB.border}`,
        }}
    >
        <h3
            style={{
                margin: '0 0 10px',
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                color: SB.muted,
                fontFamily: SB.ui,
            }}
        >
            {props.title}
        </h3>
        {props.children}
    </section>
);

// A label column on the left, the value or control on the right.
const Row = (props: { label: string; children: React.ReactNode }) => (
    <div
        style={{
            display: 'grid',
            gridTemplateColumns: '44px minmax(0, 1fr)',
            alignItems: 'center',
            columnGap: 10,
            minHeight: 26,
            margin: '6px 0',
            fontFamily: SB.ui,
            fontSize: 12,
        }}
    >
        <span style={{ color: SB.muted }}>{props.label}</span>
        <div style={{ minWidth: 0 }}>{props.children}</div>
    </div>
);

// Adjoining text buttons sharing one border, like an editor toolbar.
const ButtonGroup = (props: { children: React.ReactNode; label: string }) => (
    <div
        role="group"
        aria-label={props.label}
        style={{
            display: 'flex',
            border: `1px solid ${SB.borderStrong}`,
            borderRadius: RADIUS,
            overflow: 'hidden',
        }}
    >
        {props.children}
    </div>
);

const GroupButton = (props: {
    label: string;
    onClick: () => void;
    title?: string;
    pressed?: boolean;
    disabled?: boolean;
    danger?: boolean;
}) => (
    <button
        type="button"
        className={`dv-cp-btn${props.danger ? ' dv-cp-danger' : ''}`}
        onClick={props.onClick}
        disabled={props.disabled}
        title={props.title}
        aria-pressed={props.pressed}
        style={{
            ...buttonReset,
            flex: '1 1 0',
            minWidth: 0,
            padding: '5px 4px',
            fontSize: 11.5,
            fontWeight: 500,
            whiteSpace: 'nowrap',
            borderLeft: `1px solid ${SB.borderStrong}`,
            marginLeft: -1,
            background: props.pressed ? SB.accentSoft : 'transparent',
            color: props.disabled
                ? SB.faint
                : props.pressed
                  ? SB.accent
                  : SB.text,
            cursor: props.disabled ? 'default' : 'pointer',
        }}
    >
        {props.label}
    </button>
);

const Switch = (props: {
    label: string;
    code?: string;
    hint: string;
    checked: boolean;
    onChange: () => void;
}) => (
    <button
        type="button"
        role="switch"
        aria-checked={props.checked}
        className="dv-cp-row"
        onClick={props.onChange}
        title={props.hint}
        style={{
            ...buttonReset,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            width: 'calc(100% + 12px)',
            margin: '0 -6px',
            padding: '5px 6px',
            borderRadius: RADIUS,
            textAlign: 'left',
        }}
    >
        <span style={{ flex: 1, minWidth: 0 }}>
            <span
                style={{
                    display: 'block',
                    fontSize: 12,
                    color: SB.heading,
                }}
            >
                {props.label}
            </span>
            <span style={{ display: 'block', lineHeight: 1.5 }}>
                {props.code ? (
                    <Code>{props.code}</Code>
                ) : (
                    <span style={{ fontSize: 11, color: SB.muted }}>
                        {props.hint}
                    </span>
                )}
            </span>
        </span>
        <span
            aria-hidden="true"
            style={{
                width: 26,
                height: 14,
                borderRadius: 999,
                flexShrink: 0,
                position: 'relative',
                boxSizing: 'border-box',
                background: props.checked ? SB.accent : 'transparent',
                border: `1px solid ${props.checked ? SB.accent : SB.borderStrong}`,
                transition: 'background 0.12s, border-color 0.12s',
            }}
        >
            <span
                style={{
                    position: 'absolute',
                    top: 2,
                    left: props.checked ? 14 : 2,
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: props.checked ? SB.accentContrast : SB.muted,
                    transition: 'left 0.12s',
                }}
            />
        </span>
    </button>
);

const Segments = <T extends string>(props: {
    label: string;
    value: T;
    options: { value: T; label: string }[];
    onChange: (v: T) => void;
}) => (
    <ButtonGroup label={props.label}>
        {props.options.map((o) => (
            <GroupButton
                key={o.value}
                label={o.label}
                pressed={o.value === props.value}
                onClick={() => props.onChange(o.value)}
            />
        ))}
    </ButtonGroup>
);

const HeaderButton = (props: {
    icon: string;
    title: string;
    onClick: () => void;
    pressed?: boolean;
}) => (
    <button
        type="button"
        className="dv-cp-btn"
        onClick={props.onClick}
        title={props.title}
        aria-label={props.title}
        aria-pressed={props.pressed}
        style={{
            ...buttonReset,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 26,
            height: 26,
            borderRadius: RADIUS,
            color: props.pressed ? SB.accent : SB.muted,
            background: props.pressed ? SB.accentSoft : 'transparent',
        }}
    >
        <span
            className="material-symbols-outlined"
            aria-hidden="true"
            style={{ fontSize: 17 }}
        >
            {props.icon}
        </span>
    </button>
);

// Re-render whenever the layout changes, so titles, counts and locations stay
// current without threading every event through props.
function useLayoutTick(api?: DockviewApi) {
    const [, setTick] = React.useState(0);
    React.useEffect(() => {
        if (!api) return;
        const bump = () => setTick((t) => t + 1);
        const subs = [
            api.onDidLayoutChange(bump),
            api.onDidMaximizedGroupChange(bump),
            api.onDidActivePanelChange(bump),
            api.onDidActiveGroupChange(bump),
        ];
        return () => subs.forEach((s) => s.dispose());
    }, [api]);
}

// ── Selection ────────────────────────────────────────────────────────────────

const locationOf = (group: DockviewGroupPanel) => group.api.location.type;

const SelectionSection = (props: {
    api?: DockviewApi;
    activePanel?: string;
    activeGroup?: string;
}) => {
    useLayoutTick(props.api);
    const api = props.api;
    const panel: IDockviewPanel | undefined =
        api && props.activePanel ? api.getPanel(props.activePanel) : undefined;
    // getGroup returns the interface; the float / popout calls want the class.
    const group = (
        api && props.activeGroup ? api.getGroup(props.activeGroup) : undefined
    ) as DockviewGroupPanel | undefined;

    if (!api || (!panel && !group)) {
        return (
            <p
                style={{
                    margin: 0,
                    fontSize: 12,
                    color: SB.muted,
                    fontFamily: SB.ui,
                }}
            >
                Click a tab in the dock to inspect it.
            </p>
        );
    }

    return (
        <>
            {panel && (
                <>
                    <Row label="Panel">
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'baseline',
                                gap: 8,
                            }}
                        >
                            <span
                                style={{
                                    color: SB.heading,
                                    fontWeight: 600,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                }}
                            >
                                {panel.title ?? panel.id}
                            </span>
                            <span style={{ marginLeft: 'auto' }}>
                                <Code>{panel.id}</Code>
                            </span>
                        </div>
                    </Row>
                    <ButtonGroup label="Panel actions">
                        <GroupButton
                            label="Float"
                            title="api.addFloatingGroup(panel)"
                            onClick={() => api.addFloatingGroup(panel)}
                        />
                        <GroupButton
                            label="Pop out"
                            title="api.addPopoutGroup(panel)"
                            onClick={() => api.addPopoutGroup(panel)}
                        />
                        <GroupButton
                            label="Close"
                            title="panel.api.close()"
                            danger
                            onClick={() => panel.api.close()}
                        />
                    </ButtonGroup>
                </>
            )}

            {group && (
                <div style={{ marginTop: panel ? 14 : 0 }}>
                    <Row label="Group">
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'baseline',
                                gap: 8,
                                color: SB.text,
                            }}
                        >
                            <span>
                                {group.panels.length}{' '}
                                {group.panels.length === 1 ? 'panel' : 'panels'}
                                <span style={{ color: SB.faint }}> · </span>
                                <Code>{locationOf(group)}</Code>
                            </span>
                            <span style={{ marginLeft: 'auto' }}>
                                <Code>{group.id}</Code>
                            </span>
                        </div>
                    </Row>
                    <ButtonGroup label="Group actions">
                        <GroupButton
                            label="Float"
                            title="api.addFloatingGroup(group)"
                            pressed={locationOf(group) === 'floating'}
                            onClick={() =>
                                api.addFloatingGroup(group, {
                                    position: { bottom: 50, right: 50 },
                                    width: 400,
                                    height: 300,
                                })
                            }
                        />
                        <GroupButton
                            label="Pop out"
                            title="api.addPopoutGroup(group)"
                            pressed={locationOf(group) === 'popout'}
                            onClick={() => api.addPopoutGroup(group)}
                        />
                        <GroupButton
                            label="Expand"
                            title="group.api.maximize()"
                            pressed={group.api.isMaximized()}
                            onClick={() =>
                                group.api.isMaximized()
                                    ? group.api.exitMaximized()
                                    : group.api.maximize()
                            }
                        />
                        <GroupButton
                            label="Hide"
                            title="group.api.setVisible(false)"
                            pressed={!group.api.isVisible}
                            onClick={() =>
                                group.api.setVisible(!group.api.isVisible)
                            }
                        />
                        <GroupButton
                            label="Close"
                            title="group.api.close()"
                            danger
                            onClick={() => group.api.close()}
                        />
                    </ButtonGroup>
                    <Row label="Tab bar">
                        <Segments<DockviewHeaderPosition>
                            label="Tab bar position"
                            value={group.api.getHeaderPosition()}
                            options={[
                                { value: 'top', label: 'Top' },
                                { value: 'bottom', label: 'Bottom' },
                                { value: 'left', label: 'Left' },
                                { value: 'right', label: 'Right' },
                            ]}
                            onChange={(v) => group.api.setHeaderPosition(v)}
                        />
                    </Row>
                </div>
            )}
        </>
    );
};

// ── Layout ───────────────────────────────────────────────────────────────────

const EDGES: EdgeGroupPosition[] = ['top', 'right', 'bottom', 'left'];

// A miniature of the dock: click an edge to add or remove that edge group.
const EdgeDiagram = (props: { api: DockviewApi }) => {
    useLayoutTick(props.api);
    const on = (p: EdgeGroupPosition) =>
        props.api.getEdgeGroup(p) !== undefined;

    const toggle = (position: EdgeGroupPosition) => {
        if (on(position)) {
            props.api.removeEdgeGroup(position);
            return;
        }
        const groupApi = props.api.addEdgeGroup(position, {
            id: `edge-${position}`,
            initialSize: 200,
            minimumSize: 100,
        });
        props.api.addPanel({
            id: `edge-panel-${position}-${Date.now()}`,
            component: 'fixedPlaceholder',
            title: `Tab ${nextId()}`,
            position: { referenceGroup: groupApi.id },
            params: { label: position, position },
        });
    };

    const bar = (position: EdgeGroupPosition, style: React.CSSProperties) => {
        const active = on(position);
        return (
            <button
                key={position}
                type="button"
                role="switch"
                aria-checked={active}
                aria-label={`${position} edge group`}
                title={`api.${active ? 'removeEdgeGroup' : 'addEdgeGroup'}('${position}')`}
                className="dv-cp-edge"
                onClick={() => toggle(position)}
                style={{
                    ...buttonReset,
                    position: 'absolute',
                    padding: 0,
                    boxSizing: 'border-box',
                    borderRadius: 2,
                    border: active
                        ? `1px solid ${SB.accent}`
                        : `1px dashed ${SB.muted}`,
                    background: active ? SB.accent : 'transparent',
                    ...style,
                }}
            />
        );
    };

    const active = EDGES.filter(on);

    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
                style={{
                    position: 'relative',
                    width: 64,
                    height: 44,
                    flexShrink: 0,
                    boxSizing: 'border-box',
                    borderRadius: RADIUS,
                    border: `1px solid ${SB.borderStrong}`,
                }}
            >
                {bar('top', { top: 3, left: 12, right: 12, height: 7 })}
                {bar('bottom', { bottom: 3, left: 12, right: 12, height: 7 })}
                {bar('left', { left: 3, top: 3, bottom: 3, width: 7 })}
                {bar('right', { right: 3, top: 3, bottom: 3, width: 7 })}
            </div>
            <span style={{ lineHeight: 1.45, minWidth: 0 }}>
                {active.length === 0 ? (
                    <span style={{ color: SB.muted }}>None</span>
                ) : (
                    <Code>{active.join(', ')}</Code>
                )}
                <span
                    style={{
                        display: 'block',
                        fontSize: 11,
                        color: SB.muted,
                    }}
                >
                    Click an edge to toggle it
                </span>
            </span>
        </div>
    );
};

const LayoutSection = (props: { api?: DockviewApi }) => {
    const api = props.api;
    const popover = usePopover();
    const [hasSaved, setHasSaved] = React.useState(
        () => !!localStorage.getItem(STORAGE_KEY)
    );
    const [status, setStatus] = React.useState<string | null>(null);
    const say = (text: string) => {
        setStatus(text);
        window.setTimeout(() => setStatus(null), 1600);
    };

    if (!api) return null;

    const addPanel = (nested?: boolean) =>
        api.addPanel({
            id: `id_${Date.now().toString()}`,
            component: nested ? 'nested' : 'default',
            title: `Tab ${nextId()}`,
            renderer: 'always',
        });

    const save = () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(api.toJSON()));
        setHasSaved(true);
        say('Saved to localStorage');
    };

    const restore = () => {
        const state = localStorage.getItem(STORAGE_KEY);
        if (!state) return;
        try {
            api.fromJSON(JSON.parse(state));
            say('Restored');
        } catch (err) {
            console.error('failed to load state', err);
            localStorage.removeItem(STORAGE_KEY);
            setHasSaved(false);
        }
    };

    // Also drops the saved layout, so the next page load starts from the
    // default rather than restoring it.
    const resetToDefault = () => {
        localStorage.removeItem(STORAGE_KEY);
        setHasSaved(false);
        try {
            api.clear();
            setupEdgeGroups(api);
            defaultConfig(api);
            populateEdgeGroups(api);
            say('Default layout loaded');
        } catch {}
    };

    return (
        <>
            <Row label="Add">
                <ButtonGroup label="Add">
                    <GroupButton
                        label="Panel"
                        title="api.addPanel({ ... })"
                        onClick={() => addPanel()}
                    />
                    <GroupButton
                        label="Nested"
                        title="A panel that hosts its own dockview"
                        onClick={() => addPanel(true)}
                    />
                    <GroupButton
                        label="Group"
                        title="api.addGroup()"
                        onClick={() => api.addGroup()}
                    />
                    <GroupButton
                        label="Custom"
                        title="Set the id, title, position and renderer"
                        onClick={() =>
                            popover.open(({ close }) => (
                                <PanelBuilder api={api} done={close} />
                            ))
                        }
                    />
                </ButtonGroup>
            </Row>
            <Row label="Edges">
                <EdgeDiagram api={api} />
            </Row>
            <Row label="State">
                <ButtonGroup label="Layout state">
                    <GroupButton
                        label="Save"
                        title="api.toJSON() to localStorage"
                        onClick={save}
                    />
                    <GroupButton
                        label="Restore"
                        title={
                            hasSaved
                                ? 'api.fromJSON(saved)'
                                : 'Nothing saved yet'
                        }
                        disabled={!hasSaved}
                        onClick={restore}
                    />
                    <GroupButton
                        label="Default"
                        title="Rebuild the layout the demo starts with"
                        onClick={resetToDefault}
                    />
                    <GroupButton
                        label="Clear"
                        title="api.clear()"
                        danger
                        onClick={() => api.clear()}
                    />
                </ButtonGroup>
            </Row>
            {status && (
                <div
                    role="status"
                    style={{
                        paddingLeft: 54,
                        fontSize: 11,
                        color: SB.muted,
                        fontFamily: SB.ui,
                    }}
                >
                    {status}
                </div>
            )}
        </>
    );
};

// ── Options / developer ──────────────────────────────────────────────────────

const OptionsSection = (props: ControlsPanelProps) => (
    <>
        <Switch
            label="Smart guides"
            code="smartGuides"
            hint="Snap lines while moving and resizing floating groups"
            checked={props.smartGuides}
            onChange={props.onToggleSmartGuides}
        />
        <Switch
            label="Drop compass"
            code="dndCompass"
            hint="Show drop targets as a compass while dragging a tab"
            checked={props.dndCompass}
            onChange={props.onToggleDndCompass}
        />
        <Switch
            label="Proportional resizing"
            code="proportionalLayout"
            hint="Groups keep their share of space when the window resizes"
            checked={props.proportionalLayout}
            onChange={props.onToggleProportionalLayout}
        />
        <Switch
            label="Custom drag ghost"
            code="groupDragGhostComponent"
            hint="Your own element as the drag image when dragging a group"
            checked={props.hasCustomGhost}
            onChange={props.toggleCustomGhost}
        />
        <Switch
            label="Custom watermark"
            code="watermarkComponent"
            hint="What an empty dock shows. Clear the layout to see it."
            checked={props.hasCustomWatermark}
            onChange={props.toggleCustomWatermark}
        />
    </>
);

const DeveloperSection = (props: ControlsPanelProps) => (
    <>
        <Switch
            label="Debug overlay"
            hint="Outline groups with their ids and sizes"
            checked={props.debug}
            onChange={props.onToggleDebug}
        />
        <Switch
            label="Event log"
            hint="Stream dockview events into a side panel"
            checked={props.showLogs}
            onChange={props.onToggleShowLogs}
        />
    </>
);

const Kbd = (props: { children: React.ReactNode }) => (
    <kbd
        style={{
            display: 'inline-block',
            padding: '0 5px',
            fontSize: 10.5,
            fontFamily: SB.mono,
            lineHeight: '17px',
            border: `1px solid ${SB.borderStrong}`,
            borderRadius: 3,
            background: 'transparent',
            boxShadow: 'none',
            color: SB.text,
            whiteSpace: 'nowrap',
        }}
    >
        {props.children}
    </kbd>
);

// Mirrors the enabled `keyboardNavigation` bindings. Keep in sync with
// DEFAULT_KEYMAP in dockview-enterprise if the defaults change.
const SHORTCUT_GROUPS: {
    title: string;
    rows: { label: string; keys: string[] }[];
}[] = [
    {
        title: 'Focus',
        rows: [
            { label: 'Next / previous group', keys: ['F6', '⇧ F6'] },
            { label: 'Group in a direction', keys: ['Ctrl ⇧ ←↑↓→'] },
            { label: 'Next / previous tab', keys: ['Ctrl ]', 'Ctrl ['] },
            { label: 'Tab strip', keys: ['Ctrl ⇧ \\'] },
        ],
    },
    {
        title: 'Move a panel',
        rows: [
            { label: 'Start moving', keys: ['Ctrl M'] },
            { label: 'Pick target and edge', keys: ['←↑↓→'] },
            { label: 'Drop as a tab', keys: ['Space'] },
            { label: 'Float instead', keys: ['Ctrl ⇧ F'] },
            { label: 'Confirm / cancel', keys: ['Enter', 'Esc'] },
        ],
    },
];

const ShortcutsSection = () => (
    <>
        {SHORTCUT_GROUPS.map((g, i) => (
            <div key={g.title} style={{ marginTop: i === 0 ? 0 : 16 }}>
                <h3
                    style={{
                        margin: '0 0 6px',
                        fontSize: 11,
                        fontWeight: 600,
                        letterSpacing: '0.04em',
                        textTransform: 'uppercase',
                        color: SB.muted,
                        fontFamily: SB.ui,
                    }}
                >
                    {g.title}
                </h3>
                {g.rows.map((row) => (
                    <div
                        key={row.label}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '4px 0',
                            fontSize: 12,
                            color: SB.text,
                            fontFamily: SB.ui,
                        }}
                    >
                        <span>{row.label}</span>
                        <span style={{ display: 'flex', gap: 4 }}>
                            {row.keys.map((k) => (
                                <Kbd key={k}>{k}</Kbd>
                            ))}
                        </span>
                    </div>
                ))}
            </div>
        ))}
    </>
);

// ── Panel shell ──────────────────────────────────────────────────────────────

export const ControlsPanel = (props: ControlsPanelProps) => {
    const [showKeys, setShowKeys] = React.useState(false);
    if (!props.open) return null;

    const sections: { title: string; body: React.ReactNode }[] = [
        {
            title: 'Selection',
            body: (
                <SelectionSection
                    api={props.api}
                    activePanel={props.activePanel}
                    activeGroup={props.activeGroup}
                />
            ),
        },
        { title: 'Layout', body: <LayoutSection api={props.api} /> },
        { title: 'Options', body: <OptionsSection {...props} /> },
        { title: 'Developer', body: <DeveloperSection {...props} /> },
    ];

    return (
        <div
            className="dv-sb-panel"
            style={{
                width: 312,
                background: SB.bg,
                color: SB.text,
                borderLeft: `1px solid ${SB.border}`,
                display: 'flex',
                flexDirection: 'column',
                flexShrink: 0,
                fontFamily: SB.ui,
            }}
        >
            <div
                style={{
                    height: 40,
                    padding: '0 8px 0 14px',
                    borderBottom: `1px solid ${SB.border}`,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 2,
                    flexShrink: 0,
                }}
            >
                <span
                    style={{
                        marginRight: 'auto',
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: SB.heading,
                    }}
                >
                    {showKeys ? 'Keyboard shortcuts' : 'Controls'}
                </span>
                <HeaderButton
                    icon="keyboard"
                    title="Keyboard shortcuts"
                    pressed={showKeys}
                    onClick={() => setShowKeys((v) => !v)}
                />
                <HeaderButton
                    icon="close"
                    title="Close"
                    onClick={props.onClose}
                />
            </div>

            <div
                className="dv-trade-scroll"
                style={{ flexGrow: 1, overflowY: 'auto' }}
            >
                {showKeys ? (
                    <section style={{ padding: '12px 14px' }}>
                        <ShortcutsSection />
                    </section>
                ) : (
                    sections.map((s, i) => (
                        <Section
                            key={s.title}
                            title={s.title}
                            last={i === sections.length - 1}
                        >
                            {s.body}
                        </Section>
                    ))
                )}
            </div>
        </div>
    );
};
