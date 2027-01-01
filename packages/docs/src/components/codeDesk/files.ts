import app from './app/App.tsx?raw';
import css from './app/app.css?raw';
import layout from './app/layout.ts?raw';
import main from './app/main.tsx.txt?raw';
import notes from './app/notes.ts?raw';
import panels from './app/panels.tsx?raw';

/** The source of the app in the preview, as it is on disk. */
export const FILES: Record<string, { text: string; language: string }> = {
    'App.tsx': { text: app, language: 'tsx' },
    'app.css': { text: css, language: 'css' },
    'layout.ts': { text: layout, language: 'typescript' },
    'main.tsx': { text: main, language: 'tsx' },
    'notes.ts': { text: notes, language: 'typescript' },
    'panels.tsx': { text: panels, language: 'tsx' },
};

/** Written out again each time the layout in the preview changes. */
export const LAYOUT_FILE = 'layout.json';
