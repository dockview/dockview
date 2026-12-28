import React from 'react';
// Importing it turns on the enterprise features for every dock on the page.
import { LicenseManager } from 'dockview-enterprise';
import {
    type DockviewApi,
    DockviewReact,
    type GetTabContextMenuItemsParams,
    type GetTabGroupChipContextMenuItemsParams,
    type IDockviewReactProps,
} from 'dockview-react';
import { GroupActions, groupTabs, type Layout } from './layouts';
import { PlaygroundContext } from './playground';
import { createDeskTheme, DeskTab } from './theme';

// dockview.dev docs license key. Replace with your own key in production.
LicenseManager.setLicenseKey(
    '[KeyId:DOCKVIEW-DOCS]_[Company:Dockview]_[Plan:team]_[AppName:Dockview_Docs]_[Email:enterprise@dockview.dev]_[ValidFrom:01_Jan_2025]_[ValidUntil:01_Jan_2099]__aaa294ecec1eed47'
);

type OverflowMode = 'dropdown' | 'wrap';

const closeItems = [
    'close',
    'closeOthers',
    'closeLeft',
    'closeRight',
    'closeAll',
    'separator',
] as const;

/**
 * Lifting the finger can press whatever the menu put under it, so a menu that
 * was opened by touch has nothing that closes a tab.
 */
const byTouch = (event: MouseEvent) =>
    (event as PointerEvent).pointerType === 'touch';

/** Dockview puts "Pin tab" above these. */
const getTabMenu = (
    { panel, group, api, event }: GetTabContextMenuItemsParams,
    mode: OverflowMode,
    setMode: (mode: OverflowMode) => void
): ReturnType<IDockviewReactProps['getTabContextMenuItems']> => {
    const at = { groupId: group.id, panelId: panel.id };
    const current = api.getTabGroupForPanel(at);
    const autoHide = group.api.isAutoHide();
    return [
        'separator',
        ...(byTouch(event) ? [] : closeItems),
        // A group at the edge can't do these, but can stay open.
        ...(group.api.location.type === 'edge'
            ? [
                  {
                      label: autoHide ? 'Stop hiding' : 'Hide when not in use',
                      action: () => {
                          group.api.setAutoHide(!autoHide);
                          if (autoHide) {
                              // Nothing else would open it from here on.
                              group.api.expand();
                          }
                      },
                  },
              ]
            : (['float', 'popout', 'maximize'] as const)),
        'separator',
        ...(current
            ? [
                  {
                      label: `Remove from "${current.label}"`,
                      action: () => api.removePanelFromTabGroup(at),
                  },
              ]
            : []),
        ...api
            .getTabGroups({ groupId: group.id })
            .filter(({ id }) => id !== current?.id)
            .map(({ id, label }) => ({
                label: `Add to "${label}"`,
                action: () => api.addPanelToTabGroup({ ...at, tabGroupId: id }),
            })),
        {
            label: 'New tab group',
            action: () => groupTabs(api, 'New group', 'orange', [panel.id]),
        },
        'separator',
        {
            label: mode === 'wrap' ? 'Keep tabs on one row' : 'Wrap tabs',
            action: () => setMode(mode === 'wrap' ? 'dropdown' : 'wrap'),
        },
    ];
};

const getTabGroupMenu = ({
    tabGroup,
    group,
    api,
    event,
}: GetTabGroupChipContextMenuItemsParams): ReturnType<
    IDockviewReactProps['getTabGroupChipContextMenuItems']
> => [
    'rename',
    'colorPicker',
    'collapse',
    ...(byTouch(event) ? [] : (['close'] as const)),
    {
        label: 'Ungroup',
        action: () =>
            api.dissolveTabGroup({
                groupId: group.id,
                tabGroupId: tabGroup.id,
            }),
    },
    ...(group.api.location.type === 'edge'
        ? []
        : ([
              'separator',
              {
                  label: 'Float all tabs',
                  action: () => api.addFloatingGroup(group),
                  disabled: group.api.location.type === 'floating',
              },
              {
                  label: 'Open all in New Window',
                  action: () => void api.addPopoutGroup(group),
                  disabled: group.api.location.type === 'popout',
              },
          ] as const)),
];

/** What the layouts on the landing page have in common. */
const OPTIONS: Partial<IDockviewReactProps> = {
    defaultTabComponent: DeskTab,
    rightHeaderActionsComponent: GroupActions,
    floatingGroupDragHandle: 'tabbar',
    getTabGroupChipContextMenuItems: getTabGroupMenu,
    // Enterprise features
    autoHideEdgeGroups: true,
    edgeGroupPeek: { pinnedTabPosition: 'edge' },
    keyboardNavigation: true,
    layoutHistory: { enabled: true, undoableProgrammaticMutations: true },
    pinnedTabs: { enabled: true },
    smartGuides: { snapTargets: { splitters: true } },
};

export function DeskDock(props: {
    /** Also the class name that its panels are styled by. */
    name: string;
    components: IDockviewReactProps['components'];
    layouts: Layout[];
    /** The one to open on, if not the first. */
    initial?: string;
    /** Changes to what the layouts have in common. */
    options?: Partial<IDockviewReactProps>;
    /** For an example that keeps `overflow` in its own options. */
    onOverflowMode?: (mode: OverflowMode) => void;
    onReady: (api: DockviewApi) => void;
}) {
    const [theme] = React.useState(() => createDeskTheme(props.name));
    const playground = React.useContext(PlaygroundContext);
    const [ownMode, setOwnMode] = React.useState<OverflowMode>('dropdown');
    const mode = props.options?.overflow?.mode ?? ownMode;
    const setMode = props.onOverflowMode ?? setOwnMode;
    const overflow = React.useMemo(() => ({ mode }), [mode]);
    const getTabContextMenuItems = React.useCallback(
        (params: GetTabContextMenuItemsParams) =>
            getTabMenu(params, mode, setMode),
        [mode, setMode]
    );
    return (
        <div className="desk-dock">
            <DockviewReact
                {...OPTIONS}
                theme={theme}
                overflow={overflow}
                getTabContextMenuItems={getTabContextMenuItems}
                {...props.options}
                {...playground?.options}
                components={props.components}
                onReady={({ api }) => {
                    (
                        props.layouts.find(
                            ({ name }) => name === props.initial
                        ) ?? props.layouts[0]
                    ).build(api);
                    // The first layout isn't something to undo.
                    api.clearHistory();
                    props.onReady(api);
                    playground?.onApi?.(api);
                }}
            />
        </div>
    );
}
