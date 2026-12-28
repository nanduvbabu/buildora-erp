'use client';
import { useCallback, useEffect, useState } from 'react';
import { File as FileIcon, Folder, FolderPlus, Upload } from 'lucide-react';
import { friendlyError } from '@/lib/utils/errors';
import { fileProblem, openFile } from '@/lib/utils/storage';
import { askConfirm, askText, notify, showError } from '@/lib/ui/dialogs';
import type { Row } from './data';
import { DataTable, Note, showDate } from './ui';
import s from './features.module.css';

interface Doc { id: string; name: string; type: 'folder' | 'file'; file_url?: string; file_size?: number; created_at?: string }
export interface Cabinet { bucket: string; root: string; list: (folder: string | null) => Promise<Doc[]>; folder: (name: string, parent: string | null) => Promise<unknown>; upload: (f: File, parent: string | null) => Promise<unknown>; remove: (id: string) => Promise<void> }
const size = (n?: number) => (!n ? '–' : n < 1e6 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** Folders and private files, used for employee records and company files. */
export function FileCabinet({ cabinet: c, canAdd, canDelete }: { cabinet: Cabinet; canAdd: boolean; canDelete: boolean }) {
  const [path, setPath] = useState<Doc[]>([]); const [rows, setRows] = useState<Doc[] | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(''); const here = path[path.length - 1]?.id || null;
  const load = useCallback(async () => { try { setRows(await c.list(here)); setError(''); } catch (e) { setRows([]); setError(friendlyError(e)); } }, [c, here]); useEffect(() => { queueMicrotask(() => { setRows(null); void load(); }); }, [load]);
  const add = async () => { const name = await askText('New folder', { label: 'Folder name', action: 'Create' }); if (!name?.trim()) return; try { await c.folder(name.trim(), here); await load(); } catch (e) { showError(e, 'The folder was not created'); } };
  const upload = async (list: FileList | null) => { const files = [...(list || [])]; let ok = 0; for (const [i, f] of files.entries()) { const bad = fileProblem(f, 25); if (bad) { notify(`${f.name} was not uploaded`, 'bad', bad); continue; } setBusy(`Uploading ${i + 1} of ${files.length}`); try { await c.upload(f, here); ok++; } catch (e) { showError(e, `${f.name} was not uploaded`); } } setBusy(''); if (ok) { notify(ok === 1 ? 'File uploaded' : `${ok} files uploaded`); await load(); } };
  const remove = async (d: Doc) => { if (!(await askConfirm(`Delete “${d.name}”?`, { action: 'Delete', danger: true, body: d.type === 'folder' ? 'Everything inside is deleted too. This cannot be undone.' : 'This cannot be undone.' }))) return; try { await c.remove(d.id); notify('Deleted'); await load(); } catch (e) { showError(e, 'It was not deleted'); } };
  return <>
    <div className={s.bar}>
      <nav className={s.crumbs} aria-label="Folder path"><button type="button" className={s.link} onClick={() => setPath([])}>{c.root}</button>{path.map((f, i) => <span key={f.id}>/ <button type="button" className={s.link} onClick={() => setPath(path.slice(0, i + 1))}>{f.name}</button></span>)}</nav>
      {canAdd && <div className={s.group}><button type="button" className={s.btn} onClick={() => void add()}><FolderPlus size={16} aria-hidden /> New folder</button><label className={`${s.btn} ${s.main} ${s.pick}`}><Upload size={16} aria-hidden /> {busy || 'Upload files'}<input type="file" multiple disabled={!!busy} onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} /></label></div>}
    </div>
    {error && <Note tone="bad">{error}</Note>}
    {!rows ? <p className={s.muted} role="status">Loading…</p> : <DataTable label="Files" rows={rows as unknown as Row[]} onOpen={(r) => { const d = r as unknown as Doc; if (d.type === 'folder') setPath([...path, d]); else void openFile(c.bucket, d.file_url || ''); }} empty="This folder is empty." cols={[{ label: 'Name', cell: (r) => <span className={s.file}>{r.type === 'folder' ? <Folder size={18} aria-label="Folder" /> : <FileIcon size={18} aria-label="File" />}{r.name}</span> }, { label: 'Size', right: true, cell: (r) => (r.type === 'folder' ? '–' : size(r.file_size)) }, { label: 'Added', cell: (r) => showDate(r.created_at) }, ...(canDelete ? [{ label: 'Actions', cell: (r: Row) => <button type="button" className={`${s.btn} ${s.danger} ${s.small}`} onClick={(e) => { e.stopPropagation(); void remove(r as unknown as Doc); }}>Delete</button> }] : [])]} />}
    <p className={s.muted}>Files are private. A link works for five minutes after you open it.</p>
  </>;
}
