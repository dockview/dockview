import { createContext } from 'react';
import type { DockviewApi, IDockviewReactProps } from 'dockview-react';

/** Lets the demo page look into, and change, the example that it shows. */
export interface Playground {
    onApi?: (api: DockviewApi) => void;
    /** Win over the example's own. */
    options?: Partial<IDockviewReactProps>;
    /** Where an example puts settings of its own. */
    slot?: HTMLElement | null;
    /** The name of the theme picked, if any. */
    theme: string | null;
    onTheme: (name: string | null) => void;
}

export const PlaygroundContext = createContext<Playground | null>(null);
