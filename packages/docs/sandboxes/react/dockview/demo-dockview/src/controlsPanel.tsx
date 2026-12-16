import * as React from 'react';
import {
    DockviewApi,
    DockviewGroupPanel,
    DockviewHeaderPosition,
    EdgeGroupPosition,
    IDockviewPanel,
} from 'dockview-react';
import { SB } from './sidebarTheme';
import { IconBtn } from './sidebarKit';
import {
    defaultConfig,
    nextId,
    populateEdgeGroups,
    setupEdgeGroups,
} from './defaultLayout';
import { usePopover } from './gridActions';
import { PanelBuilder } from './panelBuilder';

// The demo's side panel, organised by what the visitor is trying to do:
//   Selection  - act on the focused tab and its group
//   Layout     - add things, edge groups, save / restore
//   Docking    - dockview features to switch on and off
//   Developer  - debug overlay and event log
//   Shortcuts  - keyboard reference
// `layout="tabs"` shows one section at a time behind a tab strip;
// `layout="stack"` shows them all in one scrolling column.

const STORAGE_KEY = 'dv-demo-state-v9';

export type ControlsPanelProps = {
    open: boolean;
    onClose: () => void;
    api?: DockviewApi;
    activePanel?: string;
    activeGroup?: string;
    layout?: 'stack' | 'tabs';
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

const Icon = (props: { name: string; size?: number; color?: string }) => (
    <span
        className="material-symbols-outlined"
        aria-hidden="true"
        style={{
            fontSize: props.size ?? 16,
            color: props.color,
            lineHeight: 1,
        }}
    >
        {props.name}
    </span>
);

const SectionHeading = (props: {
    children: React.ReactNode;
    right?: React.ReactNode;
}) => (
    <div
        style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            margin: '0 0 8px',
        }}
    >
        <h3
            style={{
                margin: 0,
                flex: 1,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                color: SB.muted,
                fontFamily: SB.ui,
            }}
        >
            {props.children}
        </h3>
        {props.right}
    </div>
);

const Section = (props: { children: React.ReactNode; last?: boolean }) => (
    <section
        style={{
            padding: '14px 14px 16px',
            borderBottom: props.last ? 'none' : `1px solid ${SB.border}`,
        }}
    >
        {props.children}
    </section>
);

const SubLabel = (props: { children: React.ReactNode }) => (
    <div
        style={{
            fontSize: 11.5,
            color: SB.muted,
            fontFamily: SB.ui,
            margin: '12px 0 6px',
        }}
    >
        {props.children}
    </div>
);

type ActionTone = 'default' | 'danger';

// A labelled action. Icon above a short label, so a row of them reads as a
// toolbar without relying on hover titles.
const Action = (props: {
    icon: string;
    label: string;
    onClick: () => void;
    pressed?: boolean;
    disabled?: boolean;
    tone?: ActionTone;
    title?: string;
}) => {
    const pressed = !!props.pressed;
    const danger = props.tone === 'danger';
    return (
        <button
            type="button"
            onClick={props.onClick}
            disabled={props.disabled}
            aria-pressed={props.pressed === undefined ? undefined : pressed}
            title={props.title ?? props.label}
            style={{
                height: 'auto', // the demo fixes buttons at 25px
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 3,
                padding: '7px 4px 6px',
                minWidth: 0,
                fontSize: 10.5,
                fontWeight: 600,
                fontFamily: SB.ui,
                borderRadius: SB.radiusSm,
                border: `1px solid ${pressed ? SB.accent : SB.border}`,
                background: pressed ? SB.accentSoft : SB.surface,
                color: props.disabled
                    ? SB.faint
                    : pressed
                      ? SB.accent
                      : danger
                        ? 'var(--ifm-color-danger, #e5484d)'
                        : SB.text,
                cursor: props.disabled ? 'default' : 'pointer',
                opacity: props.disabled ? 0.6 : 1,
                whiteSpace: 'nowrap',
            }}
        >
            <Icon name={props.icon} size={17} />
            <span
                style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    maxWidth: '100%',
                }}
            >
                {props.label}
            </span>
        </button>
    );
};

const ActionGrid = (props: { children: React.ReactNode; columns?: number }) => (
    <div
        style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${props.columns ?? 4}, minmax(0, 1fr))`,
            gap: 6,
        }}
    >
        {props.children}
    </div>
);

const Toggle = (props: {
    label: string;
    description?: string;
    checked: boolean;
    onChange: () => void;
}) => (
    <button
        type="button"
        role="switch"
        aria-checked={props.checked}
        onClick={props.onChange}
        style={{
            height: 'auto', // the demo fixes buttons at 25px
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
            width: '100%',
            padding: '7px 0',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            textAlign: 'left',
            fontFamily: SB.ui,
        }}
    >
        <span style={{ flex: 1, minWidth: 0 }}>
            <span
                style={{
                    display: 'block',
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: SB.heading,
                }}
            >
                {props.label}
            </span>
            {props.description && (
                <span
                    style={{
                        display: 'block',
                        fontSize: 11.5,
                        lineHeight: 1.4,
                        color: SB.muted,
                        marginTop: 1,
                    }}
                >
                    {props.description}
                </span>
            )}
        </span>
        <span
            aria-hidden="true"
            style={{
                marginTop: 2,
                width: 30,
                height: 18,
                borderRadius: 999,
                flexShrink: 0,
                position: 'relative',
                background: props.checked ? SB.accent : SB.surface,
                border: `1px solid ${props.checked ? SB.accent : SB.borderStrong}`,
                transition: 'background 0.15s, border-color 0.15s',
            }}
        >
            <span
                style={{
                    position: 'absolute',
                    top: 2,
                    left: props.checked ? 14 : 2,
                    width: 12,
                    height: 12,
                    borderRadius: 999,
                    background: props.checked ? SB.accentContrast : SB.muted,
                    transition: 'left 0.15s',
                }}
            />
        </span>
    </button>
);

const Segments = <T extends string>(props: {
    label: string;
    value: T;
    options: { value: T; label: string; icon?: string }[];
    onChange: (v: T) => void;
}) => (
    <div
        role="radiogroup"
        aria-label={props.label}
        style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${props.options.length}, minmax(0, 1fr))`,
            gap: 2,
            padding: 2,
            borderRadius: SB.radiusSm,
            border: `1px solid ${SB.border}`,
            background: SB.surface,
        }}
    >
        {props.options.map((o) => {
            const on = o.value === props.value;
            return (
                <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => props.onChange(o.value)}
                    style={{
                        height: 'auto', // the demo fixes buttons at 25px
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                        padding: '4px 6px',
                        fontSize: 11,
                        fontWeight: on ? 600 : 500,
                        fontFamily: SB.ui,
                        border: 'none',
                        borderRadius: 6,
                        cursor: 'pointer',
                        background: on ? SB.card : 'transparent',
                        color: on ? SB.heading : SB.muted,
                        boxShadow: on ? SB.shadowSm : 'none',
                    }}
                >
                    {o.icon && <Icon name={o.icon} size={14} />}
                    {o.label}
                </button>
            );
        })}
    </div>
);

const EmptyHint = (props: { children: React.ReactNode }) => (
    <div
        style={{
            padding: '12px',
            borderRadius: SB.radiusSm,
            border: `1px dashed ${SB.border}`,
            fontSize: 12,
            lineHeight: 1.45,
            color: SB.muted,
            fontFamily: SB.ui,
            textAlign: 'center',
        }}
    >
        {props.children}
    </div>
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

const locationLabel = (group: DockviewGroupPanel) => {
    switch (group.api.location.type) {
        case 'floating':
            return 'Floating';
        case 'popout':
            return 'Popout window';
        default:
            return 'Docked';
    }
};

const SelectionCard = (props: {
    kind: string;
    title: string;
    meta: string;
}) => (
    <div
        style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: 8,
            marginBottom: 8,
            fontFamily: SB.ui,
        }}
    >
        <span
            style={{
                fontSize: 10.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: SB.faint,
                width: 40,
                flexShrink: 0,
            }}
        >
            {props.kind}
        </span>
        <span
            style={{
                fontSize: 13,
                fontWeight: 700,
                color: SB.heading,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                minWidth: 0,
            }}
        >
            {props.title}
        </span>
        <span
            style={{
                marginLeft: 'auto',
                fontSize: 11,
                color: SB.muted,
                whiteSpace: 'nowrap',
            }}
        >
            {props.meta}
        </span>
    </div>
);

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
            <EmptyHint>
                Click a tab to select it. Its panel and group actions appear
                here.
            </EmptyHint>
        );
    }

    return (
        <>
            {panel && (
                <>
                    <SelectionCard
                        kind="Tab"
                        title={panel.title ?? panel.id}
                        meta={`id: ${panel.id}`}
                    />
                    <ActionGrid columns={3}>
                        <Action
                            icon="ad_group"
                            label="Float"
                            title="Move this tab into a floating group"
                            onClick={() => api.addFloatingGroup(panel)}
                        />
                        <Action
                            icon="open_in_new"
                            label="Pop out"
                            title="Move this tab into a new browser window"
                            onClick={() => api.addPopoutGroup(panel)}
                        />
                        <Action
                            icon="close"
                            label="Close"
                            tone="danger"
                            onClick={() => panel.api.close()}
                        />
                    </ActionGrid>
                </>
            )}

            {group && (
                <div style={{ marginTop: panel ? 16 : 0 }}>
                    <SelectionCard
                        kind="Group"
                        title={`${group.panels.length} tab${group.panels.length === 1 ? '' : 's'}`}
                        meta={locationLabel(group)}
                    />
                    <ActionGrid columns={5}>
                        <Action
                            icon="ad_group"
                            label="Float"
                            title="Float the whole group"
                            pressed={group.api.location.type === 'floating'}
                            onClick={() =>
                                api.addFloatingGroup(group, {
                                    position: { bottom: 50, right: 50 },
                                    width: 400,
                                    height: 300,
                                })
                            }
                        />
                        <Action
                            icon="open_in_new"
                            label="Pop out"
                            title="Move the whole group into a new window"
                            pressed={group.api.location.type === 'popout'}
                            onClick={() => api.addPopoutGroup(group)}
                        />
                        <Action
                            icon={
                                group.api.isMaximized()
                                    ? 'fullscreen_exit'
                                    : 'fullscreen'
                            }
                            label={group.api.isMaximized() ? 'Restore' : 'Expand'}
                            title="Maximise the group to fill the dock"
                            pressed={group.api.isMaximized()}
                            onClick={() =>
                                group.api.isMaximized()
                                    ? group.api.exitMaximized()
                                    : group.api.maximize()
                            }
                        />
                        <Action
                            icon="visibility_off"
                            label="Hide"
                            title="Hide the group (it keeps its place in the layout)"
                            pressed={!group.api.isVisible}
                            onClick={() =>
                                group.api.setVisible(!group.api.isVisible)
                            }
                        />
                        <Action
                            icon="close"
                            label="Close"
                            tone="danger"
                            onClick={() => group.api.close()}
                        />
                    </ActionGrid>
                    <SubLabel>Tab bar position</SubLabel>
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
                </div>
            )}
        </>
    );
};

// ── Layout ───────────────────────────────────────────────────────────────────

const EDGES: EdgeGroupPosition[] = ['top', 'right', 'bottom', 'left'];

// A miniature of the dock: click an edge bar to add or remove that edge group.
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

    const bar = (
        position: EdgeGroupPosition,
        style: React.CSSProperties
    ) => {
        const active = on(position);
        return (
            <button
                key={position}
                type="button"
                role="switch"
                aria-checked={active}
                aria-label={`${position} edge group`}
                title={`${active ? 'Remove' : 'Add'} the ${position} edge group`}
                onClick={() => toggle(position)}
                style={{
                    height: 'auto', // the demo fixes buttons at 25px
                    position: 'absolute',
                    border: `1px solid ${active ? SB.accent : SB.muted}`,
                    background: active ? SB.accent : 'transparent',
                    borderStyle: active ? 'solid' : 'dashed',
                    borderRadius: 4,
                    cursor: 'pointer',
                    padding: 0,
                    ...style,
                }}
            />
        );
    };

    const count = EDGES.filter(on).length;

    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
                style={{
                    position: 'relative',
                    width: 96,
                    height: 66,
                    flexShrink: 0,
                    borderRadius: 6,
                    background: SB.surface,
                    border: `1px solid ${SB.border}`,
                }}
            >
                {bar('top', { top: 4, left: 18, right: 18, height: 9 })}
                {bar('bottom', { bottom: 4, left: 18, right: 18, height: 9 })}
                {bar('left', { left: 4, top: 4, bottom: 4, width: 10 })}
                {bar('right', { right: 4, top: 4, bottom: 4, width: 10 })}
                <span
                    aria-hidden="true"
                    style={{
                        position: 'absolute',
                        left: 18,
                        right: 18,
                        top: 17,
                        bottom: 17,
                        borderRadius: 3,
                        background: SB.border,
                    }}
                />
            </div>
            <div
                style={{
                    fontSize: 11.5,
                    lineHeight: 1.45,
                    color: SB.muted,
                    fontFamily: SB.ui,
                }}
            >
                <div style={{ color: SB.heading, fontWeight: 600 }}>
                    {count === 0 ? 'No edge groups' : `${count} of 4 edges on`}
                </div>
                Click an edge to add or remove a collapsible edge group.
            </div>
        </div>
    );
};

const LayoutSection = (props: { api?: DockviewApi }) => {
    const api = props.api;
    const popover = usePopover();
    const [hasSaved, setHasSaved] = React.useState(
        () => !!localStorage.getItem(STORAGE_KEY)
    );
    const [flash, setFlash] = React.useState<string | null>(null);
    const say = (text: string) => {
        setFlash(text);
        window.setTimeout(() => setFlash(null), 1600);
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
        say('Layout saved in this browser');
    };

    const restore = () => {
        const state = localStorage.getItem(STORAGE_KEY);
        if (!state) return;
        try {
            api.fromJSON(JSON.parse(state));
            say('Saved layout restored');
        } catch (err) {
            console.error('failed to load state', err);
            localStorage.removeItem(STORAGE_KEY);
            setHasSaved(false);
        }
    };

    const resetToDefault = () => {
        try {
            api.clear();
            setupEdgeGroups(api);
            defaultConfig(api);
            populateEdgeGroups(api);
            say('Default layout restored');
        } catch {}
    };

    return (
        <>
            <SubLabel>Add</SubLabel>
            <ActionGrid columns={4}>
                <Action icon="tab" label="Tab" onClick={() => addPanel()} />
                <Action
                    icon="dashboard"
                    label="Nested"
                    title="Add a tab that contains its own dockview"
                    onClick={() => addPanel(true)}
                />
                <Action
                    icon="add_box"
                    label="Group"
                    title="Add an empty group"
                    onClick={() => api.addGroup()}
                />
                <Action
                    icon="edit_note"
                    label="Custom…"
                    title="Choose the id, title, position and renderer"
                    onClick={() =>
                        popover.open(({ close }) => (
                            <PanelBuilder api={api} done={close} />
                        ))
                    }
                />
            </ActionGrid>

            <SubLabel>Edge groups</SubLabel>
            <EdgeDiagram api={api} />

            <SubLabel>
                Saved layout
                {flash && (
                    <span style={{ color: SB.accent, marginLeft: 8 }}>
                        {flash}
                    </span>
                )}
            </SubLabel>
            <ActionGrid columns={4}>
                <Action icon="save" label="Save" onClick={save} />
                <Action
                    icon="history"
                    label="Restore"
                    disabled={!hasSaved}
                    title={
                        hasSaved
                            ? 'Load the layout you saved'
                            : 'Save a layout first'
                    }
                    onClick={restore}
                />
                <Action
                    icon="restart_alt"
                    label="Default"
                    title="Go back to the layout the demo started with"
                    onClick={resetToDefault}
                />
                <Action
                    icon="delete_sweep"
                    label="Clear"
                    tone="danger"
                    title="Remove every panel"
                    onClick={() => api.clear()}
                />
            </ActionGrid>
        </>
    );
};

// ── Docking options / developer ──────────────────────────────────────────────

const DockingSection = (props: ControlsPanelProps) => (
    <>
        <Toggle
            label="Smart guides"
            description="Snap lines when moving and resizing floating groups."
            checked={props.smartGuides}
            onChange={props.onToggleSmartGuides}
        />
        <Toggle
            label="Drop compass"
            description="Show a compass of drop targets while dragging a tab."
            checked={props.dndCompass}
            onChange={props.onToggleDndCompass}
        />
        <Toggle
            label="Proportional resizing"
            description="Groups keep their share of space when the window resizes."
            checked={props.proportionalLayout}
            onChange={props.onToggleProportionalLayout}
        />
        <Toggle
            label="Custom drag ghost"
            description="Replace the browser's drag image with your own element."
            checked={props.hasCustomGhost}
            onChange={props.toggleCustomGhost}
        />
        <Toggle
            label="Custom watermark"
            description="What an empty dock shows. Clear the layout to see it."
            checked={props.hasCustomWatermark}
            onChange={props.toggleCustomWatermark}
        />
    </>
);

const DeveloperSection = (props: ControlsPanelProps) => (
    <>
        <Toggle
            label="Debug overlay"
            description="Outline groups and show their ids and sizes."
            checked={props.debug}
            onChange={props.onToggleDebug}
        />
        <Toggle
            label="Event log"
            description="Stream dockview events into a side panel."
            checked={props.showLogs}
            onChange={props.onToggleShowLogs}
        />
    </>
);

const Kbd = (props: { children: React.ReactNode }) => (
    <kbd
        style={{
            display: 'inline-block',
            padding: '1px 6px',
            fontSize: 10,
            fontFamily: SB.mono,
            lineHeight: '16px',
            border: `1px solid ${SB.border}`,
            borderBottomWidth: 2,
            borderRadius: 4,
            background: SB.surface,
            color: SB.muted,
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
        title: 'Move focus',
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
            <div key={g.title} style={{ marginTop: i === 0 ? 0 : 12 }}>
                <SubLabel>{g.title}</SubLabel>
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

type TabId = 'selection' | 'layout' | 'options' | 'keys';

export const ControlsPanel = (props: ControlsPanelProps) => {
    const [tab, setTab] = React.useState<TabId>('selection');
    if (!props.open) return null;
    const mode = props.layout ?? 'stack';

    const sections: { id: TabId; title: string; icon: string; body: React.ReactNode }[] = [
        {
            id: 'selection',
            title: 'Selection',
            icon: 'select',
            body: (
                <SelectionSection
                    api={props.api}
                    activePanel={props.activePanel}
                    activeGroup={props.activeGroup}
                />
            ),
        },
        {
            id: 'layout',
            title: 'Layout',
            icon: 'dashboard_customize',
            body: <LayoutSection api={props.api} />,
        },
        {
            id: 'options',
            title: 'Options',
            icon: 'toggle_on',
            body: (
                <>
                    <DockingSection {...props} />
                    <div
                        style={{
                            margin: '12px 0 4px',
                            borderTop: `1px solid ${SB.border}`,
                        }}
                    />
                    <SubLabel>Developer</SubLabel>
                    <DeveloperSection {...props} />
                </>
            ),
        },
        {
            id: 'keys',
            title: 'Keyboard',
            icon: 'keyboard',
            body: <ShortcutsSection />,
        },
    ];

    const stackSections: { title: string; body: React.ReactNode }[] = [
        { title: 'Selection', body: sections[0].body },
        { title: 'Layout', body: sections[1].body },
        { title: 'Docking options', body: <DockingSection {...props} /> },
        { title: 'Developer', body: <DeveloperSection {...props} /> },
    ];

    return (
        <div
            className="dv-sb-panel"
            style={{
                width: 320,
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
                    padding: '10px 10px 10px 14px',
                    borderBottom: `1px solid ${SB.border}`,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    flexShrink: 0,
                }}
            >
                <span
                    style={{
                        marginRight: 'auto',
                        fontSize: 13,
                        fontWeight: 700,
                        color: SB.heading,
                    }}
                >
                    Controls
                </span>
                {mode === 'stack' && (
                    <IconBtn
                        icon="keyboard"
                        title="Keyboard shortcuts"
                        active={tab === 'keys'}
                        onClick={() =>
                            setTab((t) => (t === 'keys' ? 'selection' : 'keys'))
                        }
                    />
                )}
                <IconBtn onClick={props.onClose} icon="close" title="Close" />
            </div>

            {mode === 'tabs' && (
                <div
                    role="tablist"
                    style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                        borderBottom: `1px solid ${SB.border}`,
                        flexShrink: 0,
                    }}
                >
                    {sections.map((s) => {
                        const on = s.id === tab;
                        return (
                            <button
                                key={s.id}
                                role="tab"
                                aria-selected={on}
                                onClick={() => setTab(s.id)}
                                style={{
                                    height: 'auto', // the demo fixes buttons at 25px
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    gap: 2,
                                    padding: '8px 0 7px',
                                    fontSize: 11,
                                    fontWeight: on ? 700 : 500,
                                    fontFamily: SB.ui,
                                    background: 'none',
                                    border: 'none',
                                    borderBottom: `2px solid ${on ? SB.accent : 'transparent'}`,
                                    color: on ? SB.heading : SB.muted,
                                    cursor: 'pointer',
                                }}
                            >
                                <Icon name={s.icon} size={18} />
                                {s.title}
                            </button>
                        );
                    })}
                </div>
            )}

            <div
                className="dv-trade-scroll"
                style={{ flexGrow: 1, overflowY: 'auto' }}
            >
                {mode === 'tabs' ? (
                    <Section last>{sections.find((s) => s.id === tab)!.body}</Section>
                ) : tab === 'keys' ? (
                    <Section last>
                        <SectionHeading
                            right={
                                <button
                                    type="button"
                                    onClick={() => setTab('selection')}
                                    style={{
                                        height: 'auto', // the demo fixes buttons at 25px
                                        background: 'none',
                                        border: 'none',
                                        color: SB.accent,
                                        fontSize: 11.5,
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        fontFamily: SB.ui,
                                    }}
                                >
                                    Back
                                </button>
                            }
                        >
                            Keyboard shortcuts
                        </SectionHeading>
                        <ShortcutsSection />
                    </Section>
                ) : (
                    stackSections.map((s, i) => (
                        <Section key={s.title} last={i === stackSections.length - 1}>
                            <SectionHeading>{s.title}</SectionHeading>
                            {s.body}
                        </Section>
                    ))
                )}
            </div>
        </div>
    );
};
