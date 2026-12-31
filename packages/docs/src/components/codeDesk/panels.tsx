import React from 'react';
import { usePrismTheme } from '@docusaurus/theme-common';
import type {
    AddPanelOptions,
    DockviewApi,
    IDockviewPanelProps,
} from 'dockview-react';
import { Highlight } from 'prism-react-renderer';
import { inMiddle } from '../desk/layouts';
import { useThemePicker } from '../desk/themePicker';
import { App } from './app/App';
import { FILES, LAYOUT_FILE } from './files';
import { useCode } from './state';

const fileId = (name: string) => `file-${name}`;

/** Opens a file as a tab, beside the files that are open already. */
export function openFile(
    api: DockviewApi,
    name: string,
    options?: Partial<AddPanelOptions>
) {
    const existing = api.getPanel(fileId(name));
    if (existing) {
        existing.api.setActive();
        return;
    }
    const other = api.panels.find(
        ({ id }) => id.startsWith('file-') && id !== fileId(LAYOUT_FILE)
    );
    api.addPanel({
        id: fileId(name),
        component: name === LAYOUT_FILE ? 'json' : 'file',
        title: name,
        params: { name, closable: true },
        ...(options ??
            (other ? { position: { referencePanel: other.id } } : inMiddle)),
    } as AddPanelOptions);
}

function Code({ text, language }: { text: string; language: string }) {
    const theme = usePrismTheme();
    return (
        <Highlight code={text.trimEnd()} language={language} theme={theme}>
            {({ tokens, getLineProps, getTokenProps }) => (
                <pre className="desk-scroll code-text" tabIndex={0}>
                    {tokens.map((line, i) => (
                        <div key={i} {...getLineProps({ line })}>
                            <span className="code-number">{i + 1}</span>
                            {line.map((token, key) => (
                                <span key={key} {...getTokenProps({ token })} />
                            ))}
                        </div>
                    ))}
                </pre>
            )}
        </Highlight>
    );
}

export function FilePanel({ params }: IDockviewPanelProps<{ name: string }>) {
    return <Code {...FILES[params.name]} />;
}

/** The layout in the preview, as the app would save it. */
export function JsonPanel() {
    const { preview } = useCode();
    const [text, setText] = React.useState('');

    React.useEffect(() => {
        if (!preview) {
            return;
        }
        const update = () =>
            setText(JSON.stringify(preview.toJSON(), null, 2));
        update();
        const disposable = preview.onDidLayoutChange(update);
        return () => disposable.dispose();
    }, [preview]);

    return <Code text={text} language="json" />;
}

export function FilesPanel({ containerApi }: IDockviewPanelProps) {
    const [active, setActive] = React.useState(containerApi.activePanel?.id);

    React.useEffect(() => {
        const disposable = containerApi.onDidActivePanelChange(({ panel }) =>
            setActive(panel?.id)
        );
        return () => disposable.dispose();
    }, [containerApi]);

    const renderFile = (name: string) => (
        <button
            key={name}
            type="button"
            aria-current={active === fileId(name)}
            onClick={() => openFile(containerApi, name)}
        >
            {name}
        </button>
    );

    return (
        <div className="desk-scroll code-files">
            <strong>notes-app</strong>
            <span>src</span>
            {Object.keys(FILES).map(renderFile)}
            <span>saved</span>
            {renderFile(LAYOUT_FILE)}
        </div>
    );
}

export function PreviewPanel() {
    const { setPreview } = useCode();
    const { theme, picker } = useThemePicker();

    return (
        <div className="desk-panel">
            <div className="desk-tools">{picker}</div>
            <div className="code-app">
                <App
                    theme={theme}
                    onReady={(event) => setPreview(event.api)}
                />
            </div>
        </div>
    );
}

export function EventsPanel() {
    const { log } = useCode();
    return (
        <div className="desk-scroll">
            <table className="code-events">
                <thead>
                    <tr>
                        <th>Time</th>
                        <th>Layout</th>
                        <th>Event</th>
                        <th>Panel</th>
                    </tr>
                </thead>
                <tbody>
                    {log.map(({ id, time, from, event, detail }) => (
                        <tr key={id}>
                            <td className="muted">
                                {new Date(time).toLocaleTimeString('en-GB')}
                            </td>
                            <td>{from}</td>
                            <td>
                                <code>{event}</code>
                            </td>
                            <td>{detail}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {log.length === 0 && (
                <p>Move or open something and its events show up here.</p>
            )}
        </div>
    );
}
