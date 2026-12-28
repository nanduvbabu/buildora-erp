import { redirect } from 'next/navigation';

/** The read-only list is replaced by the schedule and quality pages. Old links still work. */
export default function Page() { redirect('/modules/schedule'); }
