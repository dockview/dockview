import React from 'react';
import BrowserOnly from '@docusaurus/BrowserOnly';
import { HtmlClassNameProvider } from '@docusaurus/theme-common';
import Layout from '@theme/Layout';
import { usesTouch } from '../components/demo/state';

// Only one of them is needed, so each has files of its own.
const Demo = React.lazy(() =>
    import('../components/demo').then((module) => ({ default: module.Demo }))
);
const TouchDemo = React.lazy(() =>
    import('../components/touchDesk/demo').then((module) => ({
        default: module.TouchDemo,
    }))
);

function DemoForDevice() {
    // Decided once, so that turning a device doesn't swap the demo.
    const [touch] = React.useState(usesTouch);
    return (
        <React.Suspense fallback={null}>
            {touch ? <TouchDemo /> : <Demo />}
        </React.Suspense>
    );
}

export default function DemoPage() {
    // The Navbar swizzle (src/theme/Navbar) leaves the site's header out here,
    // and this class (custom.scss) makes the page fill the window.
    return (
        <HtmlClassNameProvider className="dv-demo-route">
            <Layout
                title="Demo"
                description="Try Dockview's tabs, splits, floating groups, edge groups and layouts in four live examples."
                noFooter={true}
            >
                <BrowserOnly>{() => <DemoForDevice />}</BrowserOnly>
            </Layout>
        </HtmlClassNameProvider>
    );
}
