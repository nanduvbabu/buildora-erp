import { redirect } from 'next/navigation';

/** Old address for asking for leave. The form is now a pop-up on the list. */
export default function Page() { redirect('/leave?new=1'); }
