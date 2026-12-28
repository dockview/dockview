import React from 'react';

/**
 * "Enterprise" pill used to mark Enterprise (`dockview-enterprise`) content.
 * A labelled badge with a native tooltip. Whole pages get it next to the title
 * and on their sidebar item from frontmatter (`enterprise: true` /
 * `sidebar_custom_props.enterprise`). For part of a page, such as a heading or
 * a list item, MDX uses `<EnterpriseBadge variant="inline" />`, registered in
 * `src/theme/MDXComponents.js`.
 */
export function EnterpriseBadge({
    variant,
}: {
    variant?: 'title' | 'sidebar' | 'inline';
}): JSX.Element {
    const className = variant
        ? `enterprise-badge enterprise-badge--${variant}`
        : 'enterprise-badge';
    return (
        <span
            className={className}
            title="Enterprise feature, part of the dockview-enterprise package"
            aria-label="Enterprise feature"
            role="img"
        >
            <span className="enterprise-badge__label">Enterprise</span>
        </span>
    );
}

export default EnterpriseBadge;
