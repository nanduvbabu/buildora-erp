import React from 'react';
import { InfoTip } from './InfoTip';
import styles from './PageHeader.module.css';

interface PageHeaderProps {
  /** The menu group this page is in. Shown under the title as a path, such as "People / Employees". */
  group?: string;
  /** The last part of the path, when it is not the title. */
  crumb?: string;
  title: string;
  /** What the page is for. Shown when the reader hovers, focuses or taps the "i" beside the title. */
  help?: string;
  /** A fact about this record, such as the client's name. Always visible. */
  subtitle?: string;
  actions?: React.ReactNode;
}

export function PageHeader({ group, crumb, title, help, subtitle, actions }: PageHeaderProps) {
  return (
    <header className={styles.header}>
      <div className={styles.titleGroup}>
        <div className={styles.titleRow}><h1 className={styles.title}>{title}</h1>{help && <InfoTip text={help} />}</div>
        {group && <nav className={styles.path} aria-label="You are here"><span>{group}</span><i aria-hidden>/</i><span aria-current="page">{crumb || title}</span></nav>}
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
