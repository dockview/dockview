import React from 'react';
import type { IDockviewPanelProps } from 'dockview-react';
import { openNote } from './layout';
import { notes } from './notes';

export function NoteList({ containerApi }: IDockviewPanelProps) {
    return (
        <ul className="note-list">
            {Object.entries(notes).map(([id, { title }]) => (
                <li key={id}>
                    <button
                        type="button"
                        onClick={() => openNote(containerApi, id)}
                    >
                        {title}
                    </button>
                </li>
            ))}
        </ul>
    );
}

export function NoteEditor({
    api,
    params,
}: IDockviewPanelProps<{ text: string }>) {
    return (
        <textarea
            className="note-editor"
            aria-label={api.title}
            value={params.text}
            onChange={(event) =>
                api.updateParameters({ text: event.target.value })
            }
        />
    );
}

export function WordCount({ containerApi }: IDockviewPanelProps) {
    const [text, setText] = React.useState('');

    React.useEffect(() => {
        const update = () => {
            const note = containerApi.panels.find(
                (panel) => panel.params?.text && panel.api.isVisible
            );
            setText(note?.params?.text ?? '');
        };
        update();
        const disposable = containerApi.onDidLayoutChange(update);
        return () => disposable.dispose();
    }, [containerApi]);

    return <p className="note-count">{text.match(/\S+/g)?.length ?? 0}</p>;
}
