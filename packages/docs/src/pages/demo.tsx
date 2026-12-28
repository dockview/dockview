import React from 'react';
import BrowserOnly from '@docusaurus/BrowserOnly';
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
    React.useEffect(() => {
        document.documentElement.classList.add('dv-demo-route');
        return () => document.documentElement.classList.remove('dv-demo-route');
    }, []);

    return (
        <Layout
            title="Demo"
            description="Try Dockview's tabs, splits, floating groups, edge groups and layouts in four live examples."
            noFooter={true}
        >
            <BrowserOnly>{() => <DemoForDevice />}</BrowserOnly>
        </Layout>
    );
}
