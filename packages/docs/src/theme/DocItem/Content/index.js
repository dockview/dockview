import React from 'react';
import clsx from 'clsx';
import { ThemeClassNames } from '@docusaurus/theme-common';
import {
    useDoc,
    useSidebarBreadcrumbs,
} from '@docusaurus/plugin-content-docs/client';
import Heading from '@theme/Heading';
import MDXContent from '@theme/MDXContent';
import { FrameworkSelector } from '@site/src/components/frameworkSpecific';
import { EnterpriseBadge } from '@site/src/components/ui/enterprise/enterpriseBadge';
/**
 Title can be declared inside md content or declared through
 front matter and added manually. To make both cases consistent,
 the added title is added under the same div.markdown block
 See https://github.com/facebook/docusaurus/pull/4882#issuecomment-853021120

 We render a "synthetic title" if:
 - user doesn't ask to hide it with front matter
 - the markdown content does not already contain a top-level h1 heading
*/
function useSyntheticTitle() {
    const { metadata, frontMatter, contentTitle } = useDoc();
    const shouldRender =
        !frontMatter.hide_title && typeof contentTitle === 'undefined';
    if (!shouldRender) {
        return null;
    }
    return metadata.title;
}
/** The label of the closest sidebar category that holds this page. */
function useSectionLabel() {
    const breadcrumbs = useSidebarBreadcrumbs();
    return breadcrumbs?.filter((item) => item.type === 'category').pop()?.label;
}
export default function DocItemContent({ children }) {
    const syntheticTitle = useSyntheticTitle();
    const sectionLabel = useSectionLabel();
    const { frontMatter } = useDoc();
    const isEnterprise = Boolean(frontMatter.enterprise);
    const showFrameworkSelector = !frontMatter.hide_framework_selector;
    return (
        <div className={clsx(ThemeClassNames.docs.docMarkdown, 'markdown')}>
            {syntheticTitle && (
                <header>
                    {sectionLabel && (
                        <div className="doc-section-label">{sectionLabel}</div>
                    )}
                    <Heading as="h1">
                        {
                            <div className="doc-title-row">
                                <div className="doc-title">
                                    {syntheticTitle}
                                    {isEnterprise && (
                                        <EnterpriseBadge variant="title" />
                                    )}
                                </div>
                                {showFrameworkSelector && <FrameworkSelector />}
                            </div>
                        }
                    </Heading>
                </header>
            )}
            <MDXContent>{children}</MDXContent>
        </div>
    );
}
