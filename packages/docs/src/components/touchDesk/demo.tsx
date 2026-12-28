import React from 'react';
import { DemoHeader } from '../demo/header';
import { switchVariant, useDemoTheme, useExample } from '../demo/state';
import { PlaygroundContext } from '../desk/playground';
import { SiteDesk, TouchFeatureDesk, TouchMarketDesk } from './index';

const EXAMPLES = [
    { id: 'site', label: 'Site visit', Desk: SiteDesk },
    { id: 'trading', label: 'Trading', Desk: TouchMarketDesk },
    { id: 'features', label: 'Features', Desk: TouchFeatureDesk },
];

/** The demo for phones and tablets. */
export function TouchDemo() {
    const [current, show] = useExample(
        EXAMPLES.map(({ id }) => id),
        'site'
    );
    const playground = useDemoTheme();
    const { Desk } = EXAMPLES.find(({ id }) => id === current);
    return (
        <div className="touch-page">
            <DemoHeader
                examples={EXAMPLES}
                current={current}
                onShow={show}
                onMode={() => playground.onTheme(null)}
            >
                <button type="button" onClick={() => switchVariant('desktop')}>
                    Desktop
                </button>
            </DemoHeader>
            <div
                role="tabpanel"
                id={`demo-example-${current}`}
                aria-labelledby={`demo-tab-${current}`}
            >
                <PlaygroundContext.Provider value={playground}>
                    <Desk key={current} />
                </PlaygroundContext.Provider>
            </div>
        </div>
    );
}
