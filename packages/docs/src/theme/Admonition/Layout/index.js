import React from 'react';
import clsx from 'clsx';
import { ThemeClassNames } from '@docusaurus/theme-common';
import styles from './styles.module.css';

/**
 * An icon beside the title and content. The heading is only shown when the
 * author wrote one (`hasTitle`, set in ../index.js). Otherwise the default
 * label ("info", "warning") is kept for screen readers, which the icon and
 * colour do not reach.
 */
export default function AdmonitionLayout(props) {
    const { type, icon, title, hasTitle, children, className } = props;
    return (
        <div
            className={clsx(
                ThemeClassNames.common.admonition,
                ThemeClassNames.common.admonitionType(type),
                styles.admonition,
                className
            )}
        >
            <span className={styles.admonitionIcon}>{icon}</span>
            <div className={styles.admonitionBody}>
                <div
                    className={
                        hasTitle ? styles.admonitionTitle : styles.visuallyHidden
                    }
                >
                    {title}
                </div>
                {children && (
                    <div className={styles.admonitionContent}>{children}</div>
                )}
            </div>
        </div>
    );
}
