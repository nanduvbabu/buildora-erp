import { redirect } from 'next/navigation';

/** Old address for new projects. The form is now a pop-up on the list. */
export default function Page() { redirect('/projects?new=1'); }
