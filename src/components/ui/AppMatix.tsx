import css from './AppMatix.module.css';

/** The company name, always lettered the same way: the name in bold, "Solutions" lighter beside it. */
export function AppMatix() { return <span className={css.mark}><b>AppMatix</b> Solutions</span>; }
