import React from 'react';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import ErrorBoundary from '@docusaurus/ErrorBoundary';
import useBaseUrl from '@docusaurus/useBaseUrl';
import ThemedImage from '@theme/ThemedImage';
import CodeBlock from '@theme/CodeBlock';
import './index.scss';

// ─── Frameworks ───────────────────────────────────────────────────────────────

interface Framework {
    label: string;
    icon: string;
    param: string;
    pkg: string;
    /** Headline colours, one per theme, so the name is legible on both. */
    color: string;
    darkColor: string;
    language: string;
    code: string;
}

// Shortened from docs/overview/quickstart.mdx. Keep the two in step.
const FRAMEWORKS: Framework[] = [
    {
        label: 'React',
        icon: 'img/react-icon.svg',
        param: 'react',
        pkg: 'dockview-react',
        color: '#0a7ea4',
        darkColor: '#61dafb',
        language: 'tsx',
        code: `import {
    DockviewReact,
    themeAbyss,
    type IDockviewPanelProps,
} from 'dockview-react';
import 'dockview-react/dist/styles/dockview.css';

const components = {
    chart: ({ api }: IDockviewPanelProps) => <div>{api.title}</div>,
};

export default function App() {
    return (
        <div style={{ height: '100dvh' }}>
            <DockviewReact
                theme={themeAbyss}
                components={components}
                onReady={({ api }) => {
                    api.addPanel({ id: 'btc', component: 'chart' });
                    api.addPanel({
                        id: 'eth',
                        component: 'chart',
                        position: { direction: 'right' },
                    });
                }}
            />
        </div>
    );
}`,
    },
    {
        label: 'Vue',
        icon: 'img/vue-icon.svg',
        param: 'vue',
        pkg: 'dockview-vue',
        color: '#25825a',
        darkColor: '#42b883',
        language: 'html',
        code: `<script setup>
import { DockviewVue, themeAbyss } from 'dockview-vue';
import 'dockview-vue/dist/styles/dockview.css';

function onReady({ api }) {
    api.addPanel({ id: 'btc', component: 'chart' });
    api.addPanel({
        id: 'eth',
        component: 'chart',
        position: { direction: 'right' },
    });
}
</script>

<template>
    <div style="height: 100dvh">
        <DockviewVue
            style="width: 100%; height: 100%"
            :theme="themeAbyss"
            @ready="onReady"
        >
            <template #panel-chart="{ api }">{{ api.title }}</template>
        </DockviewVue>
    </div>
</template>`,
    },
    {
        label: 'Angular',
        icon: 'img/angular-icon.svg',
        param: 'angular',
        pkg: 'dockview-angular',
        color: '#dd0031',
        darkColor: '#ff5c7a',
        language: 'ts',
        code: `import { Component } from '@angular/core';
import { themeAbyss, type DockviewReadyEvent } from 'dockview-angular';
// Imported and declared in your module, with DockviewAngularModule
import { ChartComponent } from './chart.component';

@Component({
    selector: 'app-root',
    template: \`
        <div style="height: 100dvh">
            <dv-dockview
                [theme]="theme"
                [components]="components"
                (ready)="onReady($event)"
            ></dv-dockview>
        </div>
    \`,
})
export class AppComponent {
    theme = themeAbyss;
    components = { chart: ChartComponent };

    onReady({ api }: DockviewReadyEvent) {
        api.addPanel({ id: 'btc', component: 'chart' });
        api.addPanel({
            id: 'eth',
            component: 'chart',
            position: { direction: 'right' },
        });
    }
}`,
    },
    {
        label: 'JavaScript',
        icon: 'img/js-icon.svg',
        param: 'javascript',
        pkg: 'dockview',
        color: '#8a6d00',
        darkColor: '#f7df1e',
        language: 'js',
        code: `import { createDockview, themeAbyss } from 'dockview';
import 'dockview/dist/styles/dockview.css';

// #app needs a height of its own
const api = createDockview(document.getElementById('app'), {
    theme: themeAbyss,
    createComponent: () => {
        const element = document.createElement('div');
        return {
            element,
            init: ({ api }) => {
                element.textContent = api.title;
            },
        };
    },
});

api.addPanel({ id: 'btc', component: 'chart' });
api.addPanel({
    id: 'eth',
    component: 'chart',
    position: { direction: 'right' },
});`,
    },
];

// ─── Latest release ───────────────────────────────────────────────────────────

// Bump on each major, alongside the `RELEASES` array in whats-new.tsx. Links
// straight at the release notes rather than the /whats-new index so the pill
// lands on the actual content in one click.
const LATEST_VERSION = 'v9.0';
// Short enough to fit beside the version on a phone.
const LATEST_SUMMARY = 'Lazy rendering, new themes';
const LATEST_RELEASE_NOTES = '/docs/releases/whats-new/whats-new-v9';

function HeroRelease() {
    return (
        <Link to={LATEST_RELEASE_NOTES} className="hero-release">
            <span className="hero-release-chip">New in {LATEST_VERSION}</span>
            <span className="hero-release-text">{LATEST_SUMMARY}</span>
            <svg
                className="hero-release-arrow"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
            >
                <path d="M9 6l6 6-6 6" />
            </svg>
        </Link>
    );
}

// ─── Social proof stats ───────────────────────────────────────────────────────

// Rounded down. Downloads are npm's last-month figure for dockview-core.
const STATS: { value: string; label: string; href?: string }[] = [
    {
        value: '3.6k+',
        label: 'GitHub stars',
        href: 'https://github.com/dockview/dockview',
    },
    {
        value: '5M+',
        label: 'monthly downloads',
        href: 'https://www.npmjs.com/package/dockview-core',
    },
    { value: '0', label: 'dependencies' },
    { value: '4', label: 'frameworks' },
];

function HeroStats() {
    return (
        <ul className="hero-stats">
            {STATS.map((stat) => {
                const inner = (
                    <>
                        <span className="hero-stat-value">{stat.value}</span>
                        <span className="hero-stat-label">{stat.label}</span>
                    </>
                );
                return (
                    <li key={stat.label} className="hero-stat">
                        {stat.href ? (
                            <a
                                href={stat.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hero-stat-link"
                            >
                                {inner}
                            </a>
                        ) : (
                            inner
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

function AnimatedFramework() {
    const [index, setIndex] = React.useState(0);

    React.useEffect(() => {
        const id = setInterval(
            () => setIndex((i) => (i + 1) % FRAMEWORKS.length),
            2200
        );
        return () => clearInterval(id);
    }, []);

    const { label, color, darkColor } = FRAMEWORKS[index];

    return (
        <span
            key={index}
            className="hero-framework"
            style={
                {
                    '--hero-framework-light': color,
                    '--hero-framework-dark': darkColor,
                } as React.CSSProperties
            }
        >
            {label}
        </span>
    );
}

// ─── Page sections ────────────────────────────────────────────────────────────

function Hero() {
    return (
        <section className="hero-section">
            <div className="container">
                <div className="hero-text">
                    <HeroRelease />
                    <h1 className="hero-headline">
                        The docking layout manager{' '}
                        <span className="hero-headline-line">
                            for <AnimatedFramework />
                        </span>
                    </h1>
                    <p className="hero-subtitle">
                        Build IDE-like interfaces with tabs, groups, drag and
                        drop, floating panels and popout windows. Touch and
                        mobile ready.
                    </p>
                    <div className="hero-actions hero-actions--main">
                        <Link
                            to="/docs/overview/quickstart"
                            className="button button--primary"
                        >
                            Get started
                        </Link>
                        <Link to="/demo" className="button hero-demo">
                            <svg
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="currentColor"
                                aria-hidden="true"
                            >
                                <path d="M8 5v14l11-7z" />
                            </svg>
                            Live demo
                        </Link>
                    </div>
                    <HeroStats />
                </div>
                <HeroDesks />
            </div>
        </section>
    );
}

// ─── Live layouts ─────────────────────────────────────────────────────────────

const DESKS = [
    {
        id: 'market',
        label: 'Trading',
        Desk: React.lazy(() => import('../components/marketDesk')),
        alt: 'A trading layout built with Dockview. Opens the demo.',
    },
    {
        id: 'sales',
        label: 'Reporting',
        Desk: React.lazy(() => import('../components/salesDesk')),
        alt: 'A sales report built with Dockview. Opens the demo.',
    },
    {
        id: 'code',
        label: 'Code editor',
        Desk: React.lazy(() => import('../components/codeDesk')),
        alt: 'A code editor built with Dockview. Opens the demo.',
    },
    {
        id: 'feature',
        label: 'Features',
        Desk: React.lazy(() => import('../components/featureDesk')),
        alt: 'A layout of empty panels in Dockview. Opens the demo.',
    },
];

// Too narrow for these layouts below this. Matches the media query on
// .hero-desk in index.scss.
const DESK_MIN_WIDTH = '(min-width: 997px)';

function DeskPicture({ id, alt }: { id: string; alt: string }) {
    return (
        <Link to="/demo" className="hero-desk-picture">
            <ThemedImage
                alt={alt}
                sources={{
                    light: useBaseUrl(`/img/${id}-desk-light.webp`),
                    dark: useBaseUrl(`/img/${id}-desk-dark.webp`),
                }}
                width={1256}
                height={700}
            />
        </Link>
    );
}

/**
 * Pictures of the layouts, swapped for working ones once the page has loaded.
 * Phones keep the pictures, which link to the demo.
 */
function HeroDesks() {
    const [live, setLive] = React.useState(false);
    const [active, setActive] = React.useState(0);
    // Opened layouts stay in the page, so that they keep their changes.
    const [opened, setOpened] = React.useState([0]);
    // Those that have been live, which stay behind the picture if the window
    // becomes too narrow for them.
    const [started, setStarted] = React.useState<number[]>([]);
    const select = (index: number) => {
        setActive(index);
        setOpened((from) => (from.includes(index) ? from : [...from, index]));
    };
    const { tabs, onKeyDown } = useTabKeys(DESKS.length, active, select);

    React.useEffect(() => {
        if (live) {
            setStarted(opened);
        }
    }, [live, opened]);

    React.useEffect(() => {
        const wide = window.matchMedia(DESK_MIN_WIDTH);
        const update = () => setLive(wide.matches);
        const start = () => {
            update();
            wide.addEventListener('change', update);
        };
        if (document.readyState === 'complete') {
            start();
        } else {
            window.addEventListener('load', start, { once: true });
        }
        return () => {
            window.removeEventListener('load', start);
            wide.removeEventListener('change', update);
        };
    }, []);

    return (
        <div className="hero-desks">
            <div
                className="hero-desk-tabs"
                role="tablist"
                aria-label="Example layouts"
                onKeyDown={onKeyDown}
            >
                {DESKS.map(({ id, label }, i) => (
                    <button
                        key={id}
                        ref={(element) => {
                            tabs.current[i] = element;
                        }}
                        type="button"
                        role="tab"
                        id={`hero-tab-${id}`}
                        aria-selected={i === active}
                        aria-controls={`hero-desk-${id}`}
                        tabIndex={i === active ? 0 : -1}
                        onClick={() => select(i)}
                    >
                        {label}
                    </button>
                ))}
            </div>
            <div className="hero-desk">
                {DESKS.map(({ id, alt, Desk }, i) => (
                    <div
                        key={id}
                        role="tabpanel"
                        id={`hero-desk-${id}`}
                        aria-labelledby={`hero-tab-${id}`}
                        className={i === active ? undefined : 'hero-desk-away'}
                        inert={i !== active}
                    >
                        {started.includes(i) && (
                            <div
                                className={
                                    live
                                        ? 'hero-desk-live'
                                        : 'hero-desk-away hero-desk-parked'
                                }
                                inert={!live}
                            >
                                <ErrorBoundary
                                    fallback={() => (
                                        <DeskPicture id={id} alt={alt} />
                                    )}
                                >
                                    <React.Suspense
                                        fallback={
                                            <DeskPicture id={id} alt={alt} />
                                        }
                                    >
                                        <Desk active={live && i === active} />
                                    </React.Suspense>
                                </ErrorBoundary>
                            </div>
                        )}
                        {opened.includes(i) &&
                            !(live && started.includes(i)) && (
                                <DeskPicture id={id} alt={alt} />
                            )}
                    </div>
                ))}
            </div>
            {live && (
                <p className="hero-desk-note">
                    <Link to="/docs/core/state/history">Undo</Link>, the{' '}
                    <Link to="/docs/core/dnd/dndCompass">drop compass</Link>,{' '}
                    <Link to="/docs/core/dnd/smartGuides">snapping</Link>,{' '}
                    <Link to="/docs/core/panels/pinnedTabs">pinned tabs</Link>,{' '}
                    <Link to="/docs/core/panels/multiRowTabs">
                        rows of tabs
                    </Link>{' '}
                    and{' '}
                    <Link to="/docs/core/groups/autoHideEdgeGroups">
                        auto-hide side panels
                    </Link>{' '}
                    come with Dockview Enterprise.{' '}
                    <Link to="/docs/overview/licence">Compare editions</Link>
                </p>
            )}
        </div>
    );
}

/** Arrow keys move between tabs, as the ARIA tabs pattern expects. */
function useTabKeys(
    count: number,
    active: number,
    select: (index: number) => void
) {
    const tabs = React.useRef<(HTMLButtonElement | null)[]>([]);
    const onKeyDown = (event: React.KeyboardEvent) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (!step) {
            return;
        }
        event.preventDefault();
        const next = (active + step + count) % count;
        select(next);
        tabs.current[next]?.focus();
    };
    return { tabs, onKeyDown };
}

function Quickstart() {
    const [active, setActive] = React.useState(0);
    const framework = FRAMEWORKS[active];
    const { tabs, onKeyDown } = useTabKeys(
        FRAMEWORKS.length,
        active,
        setActive
    );

    return (
        <section className="home-section">
            <div className="container home-quickstart">
                <div className="home-quickstart-text">
                    <h2 className="home-title">Your first layout</h2>
                    <p className="home-lead">
                        Install one package, register your components and add
                        panels. The layout API is the same in every framework.
                    </p>
                    <CodeBlock language="bash">
                        {`npm install ${framework.pkg}`}
                    </CodeBlock>
                    <Link
                        to={`/docs/overview/quickstart?framework=${framework.param}`}
                        className="home-link"
                    >
                        {framework.label} quickstart{' '}
                        <span aria-hidden="true">→</span>
                    </Link>
                    <p className="home-note">
                        Working with an AI agent? Point it at{' '}
                        <a href="/agents.md" target="_blank">
                            dockview.dev/agents.md
                        </a>
                        .
                    </p>
                </div>
                <div className="home-code">
                    <div
                        className="home-code-tabs"
                        role="tablist"
                        aria-label="Framework"
                        onKeyDown={onKeyDown}
                    >
                        {FRAMEWORKS.map((fw, i) => (
                            <button
                                key={fw.param}
                                ref={(element) => {
                                    tabs.current[i] = element;
                                }}
                                type="button"
                                role="tab"
                                id={`home-tab-${fw.param}`}
                                aria-selected={i === active}
                                aria-controls="home-code-panel"
                                tabIndex={i === active ? 0 : -1}
                                className="home-code-tab"
                                onClick={() => setActive(i)}
                            >
                                <img
                                    src={useBaseUrl(fw.icon)}
                                    width={16}
                                    height={16}
                                    alt=""
                                />
                                {fw.label}
                            </button>
                        ))}
                    </div>
                    <div
                        role="tabpanel"
                        id="home-code-panel"
                        aria-labelledby={`home-tab-${framework.param}`}
                    >
                        <CodeBlock language={framework.language}>
                            {framework.code}
                        </CodeBlock>
                    </div>
                </div>
            </div>
        </section>
    );
}

// ─── Features ─────────────────────────────────────────────────────────────────

// Small layout drawings. `a` marks the part the feature is about; the rest is
// the surrounding layout. Colours are set in index.scss.
const FEATURES: {
    title: string;
    text: string;
    to: string;
    art: React.ReactNode;
}[] = [
    {
        title: 'Drag and drop',
        text: 'Move tabs and groups anywhere in the grid, split a group, or accept drops from outside.',
        to: '/docs/core/dnd/overview',
        art: (
            <>
                <rect x="8" y="8" width="66" height="74" rx="4" />
                <rect x="80" y="8" width="72" height="74" rx="4" />
                <rect className="a" x="116" y="8" width="36" height="74" rx="4" />
                <rect className="b" x="88" y="34" width="38" height="13" rx="3" />
                <path
                    className="cursor"
                    d="M118 42l11 4.5-4.6 1.9-1.9 4.6z"
                />
            </>
        ),
    },
    {
        title: 'Floating groups',
        text: 'Lift a group out of the grid and place it above the layout, then dock it again.',
        to: '/docs/core/groups/floatingGroups',
        art: (
            <>
                <rect x="8" y="8" width="69" height="74" rx="4" />
                <rect x="83" y="8" width="69" height="74" rx="4" />
                <rect className="solid" x="47" y="26" width="68" height="42" rx="4" />
                <path className="b" d="M47 30a4 4 0 0 1 4-4h60a4 4 0 0 1 4 4v7H47z" />
            </>
        ),
    },
    {
        title: 'Popout windows',
        text: 'Open a group in its own browser window, on a second monitor if you have one.',
        to: '/docs/core/groups/popoutGroups',
        art: (
            <>
                <rect x="8" y="20" width="78" height="62" rx="4" />
                <path d="M8 32h78M46 32v50" />
                <rect className="solid" x="98" y="8" width="54" height="50" rx="4" />
                <path className="b" d="M98 12a4 4 0 0 1 4-4h46a4 4 0 0 1 4 4v7H98z" />
                <path className="arrow" d="M70 57h18V36M83 41l5-5 5 5" />
            </>
        ),
    },
    {
        title: 'Edge groups',
        text: 'Pin tool panels to the sides of the layout and collapse them to a strip of tabs.',
        to: '/docs/core/groups/edgeGroups',
        art: (
            <>
                <rect className="a" x="8" y="8" width="12" height="74" rx="4" />
                <rect x="26" y="8" width="92" height="52" rx="4" />
                <rect className="a" x="26" y="66" width="92" height="16" rx="4" />
                <rect className="a" x="124" y="8" width="28" height="74" rx="4" />
            </>
        ),
    },
    {
        title: 'Save and restore',
        text: 'Turn the whole layout into JSON, including floating and popout groups, and load it back.',
        to: '/docs/core/state/save',
        art: (
            <>
                <rect x="8" y="16" width="56" height="58" rx="4" />
                <path d="M36 16v58M36 45h28" />
                <path className="arrow" d="M74 38h14M83 33l5 5-5 5M88 53H74M79 48l-5 5 5 5" />
                <rect className="solid" x="98" y="16" width="54" height="58" rx="4" />
                <path className="b-line" d="M108 29h14M113 38h28M113 47h20M113 56h24M108 65h8" />
            </>
        ),
    },
    {
        title: 'Themes',
        text: 'Start from a built-in theme, change it with CSS variables, or make your own in the theme builder.',
        to: '/docs/core/theming',
        art: (
            <>
                <rect x="8" y="8" width="44" height="74" rx="4" />
                <path d="M8 22h44" />
                <rect className="a" x="58" y="8" width="44" height="74" rx="4" />
                <path className="b-line" d="M58 22h44" />
                <rect className="b" x="108" y="8" width="44" height="74" rx="4" />
                <path className="on-b" d="M108 22h44" />
            </>
        ),
    },
];

function Features() {
    return (
        <section className="home-section">
            <div className="container">
                <h2 className="home-title">What's included</h2>
                <p className="home-lead">
                    Six of the features in the free, MIT licensed packages.
                </p>
                <ul className="home-features">
                    {FEATURES.map((feature) => (
                        <li key={feature.title}>
                            <Link to={feature.to} className="home-feature">
                                <svg
                                    viewBox="0 0 160 90"
                                    className="home-feature-art"
                                    aria-hidden="true"
                                >
                                    {feature.art}
                                </svg>
                                <h3>{feature.title}</h3>
                                <p>{feature.text}</p>
                            </Link>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}

// ─── Enterprise ───────────────────────────────────────────────────────────────

const ENTERPRISE_FEATURES: { label: string; to: string }[] = [
    { label: 'Smart guides', to: '/docs/core/dnd/smartGuides' },
    { label: 'Drop compass', to: '/docs/core/dnd/dndCompass' },
    { label: 'Undo and redo', to: '/docs/core/state/history' },
    { label: 'Pinned tabs', to: '/docs/core/panels/pinnedTabs' },
    { label: 'Multi-row tabs', to: '/docs/core/panels/multiRowTabs' },
    { label: 'Tab search', to: '/docs/core/panels/advancedOverflow' },
    {
        label: 'Auto-hide edge groups',
        to: '/docs/core/groups/autoHideEdgeGroups',
    },
];

function Enterprise() {
    return (
        <section className="home-section">
            <div className="container">
                <div className="home-enterprise">
                    <div>
                        <h2 className="home-title">
                            Dockview Enterprise
                        </h2>
                        <p className="home-lead">
                            Adds more advanced docking features and direct
                            support, under a commercial licence.
                        </p>
                        <div className="hero-actions">
                            <Link to="/trial" className="button button--primary">
                                Start a free trial
                            </Link>
                            <Link
                                to="/docs/overview/licence"
                                className="button button--secondary"
                            >
                                Compare editions
                            </Link>
                        </div>
                    </div>
                    <ul className="home-enterprise-list">
                        {ENTERPRISE_FEATURES.map((feature) => (
                            <li key={feature.label}>
                                <Link to={feature.to}>{feature.label}</Link>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>
        </section>
    );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Home(): JSX.Element {
    return (
        <Layout
            title="Docking Layout Manager"
            description="Dockview is a zero dependency docking layout manager for building IDE-like interfaces with tabs, groups, grids, splitviews, drag and drop, floating panels, and popout windows. Touch and mobile ready. Supports React, Vue, Angular, and vanilla TypeScript."
        >
            <main>
                <Hero />
                <Quickstart />
                <Features />
                <Enterprise />
            </main>
        </Layout>
    );
}
