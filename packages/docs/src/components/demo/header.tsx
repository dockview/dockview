import React from 'react';
import { useColorMode } from '@docusaurus/theme-common';
import useBaseUrl from '@docusaurus/useBaseUrl';
import { useTabKeys } from '../ui/useTabKeys';
import './demo.scss';

const SUN =
    'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10M12 1v2M12 21v2M4.200 4.200l1.400 1.400M18.400 18.400l1.400 1.400M1 12h2M21 12h2M4.200 19.800l1.400-1.400M18.400 5.600l1.400-1.400';
const MOON = 'M21 12.800A9 9 0 1 1 11.200 3a7 7 0 0 0 9.800 9.800z';

/** Takes the place of the site's own header. */
export function DemoHeader(props: {
    examples: { id: string; label: string }[];
    current: string;
    onShow: (id: string) => void;
    /** Goes back to a theme that matches the site. */
    onMode: () => void;
    children?: React.ReactNode;
}) {
    const { examples, current, onShow } = props;
    const { colorMode, setColorMode } = useColorMode();
    const other = colorMode === 'dark' ? 'light' : 'dark';
    const { tabs, onKeyDown } = useTabKeys(
        examples.length,
        examples.findIndex(({ id }) => id === current),
        (index) => onShow(examples[index].id)
    );
    return (
        <header className="demo-header">
            <a href={useBaseUrl('/')} className="demo-home">
                <img
                    src={useBaseUrl('/img/brand/dockview-mark.svg')}
                    alt=""
                    width={22}
                    height={22}
                />
                <span>Dockview</span>
            </a>
            <div role="tablist" aria-label="Examples" onKeyDown={onKeyDown}>
                {examples.map(({ id, label }, i) => (
                    <button
                        key={id}
                        ref={(element) => {
                            tabs.current[i] = element;
                        }}
                        type="button"
                        role="tab"
                        id={`demo-tab-${id}`}
                        aria-selected={id === current}
                        aria-controls={`demo-example-${id}`}
                        tabIndex={id === current ? 0 : -1}
                        onClick={() => onShow(id)}
                    >
                        {label}
                    </button>
                ))}
            </div>
            <div className="demo-links">
                {props.children}
                <button
                    type="button"
                    className="demo-mode"
                    aria-label={`Switch to ${other} mode`}
                    title={`Switch to ${other} mode`}
                    onClick={() => {
                        setColorMode(other);
                        props.onMode();
                    }}
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d={other === 'dark' ? MOON : SUN} />
                    </svg>
                </button>
            </div>
        </header>
    );
}
