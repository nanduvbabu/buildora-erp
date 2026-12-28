import { supabase } from '@/lib/supabase/client';
import { showError } from '@/lib/ui/dialogs';

/** Stored files are private. Older records hold a full public address, newer ones only the path. */
export function pathInBucket(bucket: string, stored: string): string {
  const m = stored.match(new RegExp(`/storage/v1/object/(?:public|sign|authenticated)/${bucket}/([^?]+)`)); return m ? decodeURIComponent(m[1]) : stored;
}
/** A link that works for a few minutes, for the signed-in person only. */
export async function fileLink(bucket: string, stored: string): Promise<string> {
  const path = pathInBucket(bucket, stored); if (/^https?:\/\//i.test(path)) return path;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 300); if (error) throw error; return data.signedUrl;
}
/** Opens a stored file in a new tab. The tab is opened first, so pop-up blockers allow it. */
export async function openFile(bucket: string, stored: string) {
  const tab = window.open('', '_blank'); if (tab) tab.opener = null;
  try { const url = await fileLink(bucket, stored); if (tab) tab.location.replace(url); else window.location.assign(url); } catch (e) { tab?.close(); showError(e, 'The file could not be opened'); }
}
/** Stops large or unexpected files before they are sent. */
export function fileProblem(f: File, maxMb = 10): string {
  if (f.size > maxMb * 1024 * 1024) return `The file is larger than ${maxMb} MB`;
  return /\.(pdf|jpe?g|png|webp|heic|docx?|xlsx?|csv|dwg|txt)$/i.test(f.name) ? '' : 'Use a PDF, picture, Word or Excel file';
}
