import { redirect } from 'next/navigation';

/** Old address for new employees. The form is now a pop-up on the list. */
export default function Page() { redirect('/employees?new=1'); }
