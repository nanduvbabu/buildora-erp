/** Turns database and network errors into a sentence the person can act on. */
export function friendlyError(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const { message: m = '', code = '' } = (e || {}) as { message?: string; code?: string };
  if (/Segregation of duties/i.test(m)) return 'You created this, so someone else must approve it.';
  if (/immutable/i.test(m)) return 'This is already posted and cannot be edited. Reverse it instead.';
  if (/Invalid transition|terminal status/i.test(m)) return 'Its status has changed since you opened it. Refresh and try again.';
  if (/row-level security|permission denied/i.test(m)) return 'Your role does not allow this, or you are not on this project’s team.';
  if (code === '23505') return 'That number or name is already used.';
  if (code === '23503') return 'It is linked to other records, so this cannot be done.';
  if (code === '23514') return 'One of the values is not allowed here.';
  if (code === 'PGRST116') return 'This record was not found, or you do not have access to it.';
  if (['PGRST200', 'PGRST202', 'PGRST205', '42P01', '42703'].includes(code)) return 'The database needs the latest Buildora update. Ask your administrator to run it.';
  if (/failed to fetch|networkerror|network request/i.test(m)) return 'No connection. Your entry is still here; try again when you are online.';
  return m || fallback;
}

/** Row level security hides rows instead of failing, so a change that touched nothing must be reported. */
export async function mustChange(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<void> {
  const { data, error } = await q;
  if (error) throw error;
  if (Array.isArray(data) && data.length === 0) throw new Error('Nothing was changed. Your role does not allow this, or the record is gone.');
}
