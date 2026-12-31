/**
 * Wraps @theme-original/DocSidebar/Desktop/Content to put the framework
 * selector above the menu, where it stays in place while the menu scrolls.
 */
import React from 'react';
import Content from '@theme-original/DocSidebar/Desktop/Content';
import { FrameworkSelector } from '@site/src/components/frameworkSpecific';

export default function DocSidebarDesktopContent(props) {
    return (
        <>
            <div className="sidebar-framework">
                <FrameworkSelector placement="sidebar" />
            </div>
            <Content {...props} />
        </>
    );
}
