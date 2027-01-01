import { createContext, useContext } from 'react';
import type { DockviewApi } from 'dockview-react';

export interface LogEntry {
    id: number;
    time: number;
    /** Which of the two layouts it came from. */
    from: 'Editor' | 'Preview';
    event: string;
    detail: string;
}

export interface CodeState {
    preview: DockviewApi | undefined;
    setPreview: (api: DockviewApi) => void;
    log: LogEntry[];
}

export const CodeContext = createContext<CodeState | null>(null);
export const useCode = () => useContext(CodeContext);

/** Reports the main events of a layout. */
export function listen(
    api: DockviewApi,
    add: (event: string, detail: string) => void
): () => void {
    const disposables = [
        api.onDidAddPanel((panel) => add('onDidAddPanel', panel.title)),
        api.onDidRemovePanel((panel) => add('onDidRemovePanel', panel.title)),
        api.onDidMovePanel(({ panel }) => add('onDidMovePanel', panel.title)),
        api.onDidActivePanelChange(({ panel }) =>
            add('onDidActivePanelChange', panel?.title ?? 'none')
        ),
        api.onDidMaximizedGroupChange(({ group, isMaximized }) =>
            add(
                'onDidMaximizedGroupChange',
                `${group.activePanel?.title}, ${isMaximized}`
            )
        ),
        api.onDidAddPopoutGroup(({ group }) =>
            add('onDidAddPopoutGroup', group.activePanel?.title ?? '')
        ),
        api.onDidRemovePopoutGroup(() => add('onDidRemovePopoutGroup', '')),
        api.onDidLayoutFromJSON(() => add('onDidLayoutFromJSON', '')),
    ];
    return () => disposables.forEach((item) => item.dispose());
}
