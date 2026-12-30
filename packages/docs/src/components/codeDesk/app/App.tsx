import React from 'react';
import {
    DockviewReact,
    type DockviewReadyEvent,
    type DockviewTheme,
} from 'dockview-react';
import { buildLayout } from './layout';
import { NoteList, NoteEditor, WordCount } from './panels';
import './app.css';

const components = {
    list: NoteList,
    note: NoteEditor,
    count: WordCount,
};

export function App(props: {
    theme: DockviewTheme;
    onReady?: (event: DockviewReadyEvent) => void;
}) {
    return (
        <div className="notes">
            <DockviewReact
                theme={props.theme}
                components={components}
                onReady={(event) => {
                    buildLayout(event.api);
                    props.onReady?.(event);
                }}
            />
        </div>
    );
}
