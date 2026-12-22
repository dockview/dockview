import React from 'react';
import Layout from '@theme/Layout';
import useBaseUrl from '@docusaurus/useBaseUrl';
import { EnterpriseBadge } from '@site/src/components/ui/enterprise/enterpriseBadge';
import {
    FRAMEWORK_OPTIONS,
    useActiveFramework,
} from '@site/src/components/frameworkSpecific';
import './examples.scss';

type Framework = 'react' | 'vue' | 'angular' | 'typescript';

interface Example {
    name: string;
    frameworks: Framework[];
    /** Requires a `dockview-enterprise` feature, marked with the Enterprise pill. */
    enterprise?: boolean;
}

interface ComponentGroup {
    component: string;
    label: string;
    description: string;
    examples: Example[];
}

// The docs framework setting is shared with this page. Its "JavaScript" option
// maps to the `typescript` template folder, as it does on docs pages.
const TEMPLATE_FOLDER: Record<string, Framework> = {
    JavaScript: 'typescript',
    React: 'react',
    Vue: 'vue',
    Angular: 'angular',
};

const FRAMEWORK_LABEL: Record<Framework, string> = {
    typescript: 'JavaScript',
    react: 'React',
    vue: 'Vue',
    angular: 'Angular',
};

// Titles that read badly when generated from the folder name.
const DISPLAY_NAMES: Record<string, string> = {
    'demo-dockview': 'Full demo',
    'dnd-events': 'Drag and drop events',
    'dnd-external': 'External drag and drop',
    'dnd-compass': 'Drop compass',
    iframe: 'Iframes',
    tabview: 'Tab view',
};

const COMPONENTS: ComponentGroup[] = [
    {
        component: 'dockview',
        label: 'Dockview',
        description:
            'Full-featured docking layout with tabs, groups, drag & drop, floating panels, and popout windows.',
        examples: [
            {
                name: 'auto-hide-edge-groups',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
                enterprise: true,
            },
            {
                name: 'basic',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'constraints',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'context-menu',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'custom-header',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'demo-dockview',
                frameworks: ['react', 'angular'],
                enterprise: true,
            },
            {
                name: 'dnd-events',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'dnd-external',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'dnd-compass',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
                enterprise: true,
            },
            {
                name: 'edge-groups',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'floating-groups',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'full-width-tab',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'group-actions',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'iframe',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'keyboard',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
                enterprise: true,
            },
            {
                name: 'layout',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'layout-history',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
                enterprise: true,
            },
            {
                name: 'locked',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'maximize-group',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'nested',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'pinned-tabs',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
                enterprise: true,
            },
            {
                name: 'popout-group',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'render-mode',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'resize',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'resize-container',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'scrollbars',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'smart-guides',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
                enterprise: true,
            },
            {
                name: 'tab-groups',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
                enterprise: true,
            },
            {
                name: 'tab-overflow',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
                enterprise: true,
            },
            {
                name: 'tabview',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'update-parameters',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'update-title',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
            {
                name: 'watermark',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
        ],
    },
    {
        component: 'splitview',
        label: 'Splitview',
        description:
            'Resizable split panels arranged horizontally or vertically.',
        examples: [
            {
                name: 'basic',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
        ],
    },
    {
        component: 'gridview',
        label: 'Gridview',
        description: 'Grid-based layout with resizable rows and columns.',
        examples: [
            {
                name: 'basic',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
        ],
    },
    {
        component: 'paneview',
        label: 'Paneview',
        description: 'Collapsible accordion-style pane layout.',
        examples: [
            {
                name: 'basic',
                frameworks: ['react', 'vue', 'angular', 'typescript'],
            },
        ],
    },
];

function formatName(name: string): string {
    if (DISPLAY_NAMES[name]) {
        return DISPLAY_NAMES[name];
    }
    const words = name.split('-').join(' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
}

function templateUrl(component: string, example: string, fw: Framework) {
    return `/templates/${component}/${example}/${fw}/index.html`;
}

function ExampleCard({
    component,
    example,
    framework,
}: {
    component: string;
    example: Example;
    framework: Framework;
}) {
    const anchorId = `${component}-${example.name}`;
    const title = formatName(example.name);
    const available = example.frameworks.includes(framework);

    const header = (
        <div className="example-card-header">
            <h3 className="example-card-title" id={`${anchorId}-title`}>
                {title}
            </h3>
            {example.enterprise && <EnterpriseBadge variant="title" />}
        </div>
    );

    if (available) {
        return (
            <a
                className="example-card"
                id={anchorId}
                href={templateUrl(component, example.name, framework)}
                target="_blank"
                rel="noopener noreferrer"
                title={`Open ${title} (${FRAMEWORK_LABEL[framework]}) in a new tab`}
            >
                {header}
                <span className="example-card-open" aria-hidden="true">
                    Open →
                </span>
            </a>
        );
    }

    // Not available for the chosen framework: link the ones that exist.
    return (
        <div className="example-card example-card--unavailable" id={anchorId}>
            {header}
            <span className="example-card-alternatives">
                {example.frameworks.map((fw, i) => (
                    <React.Fragment key={fw}>
                        {i > 0 && ' · '}
                        <a
                            href={templateUrl(component, example.name, fw)}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {FRAMEWORK_LABEL[fw]}
                        </a>
                    </React.Fragment>
                ))}
            </span>
        </div>
    );
}

function FrameworkPicker() {
    const [active, setActive] = useActiveFramework();
    return (
        <div
            className="examples-framework-picker"
            role="radiogroup"
            aria-label="Framework"
        >
            {FRAMEWORK_OPTIONS.map((fw) => (
                <button
                    key={fw.value}
                    type="button"
                    role="radio"
                    aria-checked={active.value === fw.value}
                    className="examples-framework-option"
                    onClick={() => setActive(fw.value)}
                >
                    <img src={useBaseUrl(fw.icon)} width={14} height={14} alt="" />
                    {fw.label}
                </button>
            ))}
        </div>
    );
}

function ComponentSection({
    group,
    framework,
}: {
    group: ComponentGroup;
    framework: Framework;
}) {
    return (
        <section className="examples-component-section" id={group.component}>
            <div className="examples-component-header">
                <h2
                    className="examples-component-title"
                    id={`${group.component}-heading`}
                >
                    {group.label}
                </h2>
                <p className="examples-component-description">
                    {group.description}
                </p>
            </div>
            <div className="examples-grid">
                {group.examples.map((ex) => (
                    <ExampleCard
                        key={ex.name}
                        component={group.component}
                        example={ex}
                        framework={framework}
                    />
                ))}
            </div>
        </section>
    );
}

export default function Examples(): JSX.Element {
    const [active] = useActiveFramework();
    const framework = TEMPLATE_FOLDER[active.value] ?? 'typescript';
    return (
        <Layout
            title="Examples"
            description="Browse interactive examples for Dockview, Splitview, Gridview, and Paneview across React, Vue, Angular, and TypeScript."
        >
            <main className="examples-page">
                <div className="container">
                    <div className="examples-hero">
                        <h1>Examples</h1>
                        <p>
                            Interactive examples for every component and
                            framework. Each example opens in its own page where
                            you can view the source or edit in CodeSandbox.
                        </p>
                        <FrameworkPicker />
                    </div>
                    {COMPONENTS.map((group) => (
                        <ComponentSection
                            key={group.component}
                            group={group}
                            framework={framework}
                        />
                    ))}
                </div>
            </main>
        </Layout>
    );
}
