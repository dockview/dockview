import React from 'react';
import './enterpriseIcon.scss';

/**
 * Inline mark for Enterprise (`dockview-enterprise`) content inside a page:
 * a heading, a list item or a sentence. Not a link, because headings are
 * copied into the table of contents, which is itself a list of links.
 * Whole Enterprise pages use `EnterpriseBadge` through frontmatter instead.
 * Registered in `src/theme/MDXComponents.js`, so MDX uses it without an import:
 *
 * ```mdx
 * ### Lazy rendering <EnterpriseIcon />
 * ```
 */
export function EnterpriseIcon(): React.JSX.Element {
    return (
        <span
            className="enterprise-icon"
            title="Enterprise feature, part of the dockview-enterprise package"
            aria-label="Enterprise feature"
            role="img"
        >
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path d="M8 1.5 14.5 6 8 14.5 1.5 6Z" />
                <path d="M1.5 6h13M5.5 6 8 14.5 10.5 6M5.5 6 8 1.5 10.5 6" />
            </svg>
        </span>
    );
}

export default EnterpriseIcon;
