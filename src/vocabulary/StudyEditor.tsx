import { useEffect, useRef, useState } from 'react';
import type { VocabularyEntry } from '@/shared/types';
import { sendMessage } from '@/shared/messages';

export function StudyEditor({ item, onSaved, onCancel }: { item: VocabularyEntry; onSaved: () => void; onCancel: () => void }) {
  const initial = useRef({ definitions: item.definitions.join('\n'), examples: item.examples?.join('\n') ?? '', notes: item.notes ?? '' }).current;
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const dirty = Object.keys(initial).some(key => draft[key as keyof typeof draft] !== initial[key as keyof typeof initial]);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialog.current?.showModal?.();
    return () => { opener?.focus?.(); };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function close() {
    if (saving.current) return;
    if (dirty) setConfirmClose(true); else onCancel();
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    const definitions = draft.definitions.split('\n').map(line => line.trim()).filter(Boolean);
    const examples = draft.examples.split('\n').map(line => line.trim()).filter(Boolean);
    if (definitions.length > 100 || examples.length > 20) { setError('释义最多 100 条，例句最多 20 条。请减少行数后重试。'); return; }
    const patch = {
      ...(draft.definitions !== initial.definitions ? { definitions } : {}),
      ...(draft.examples !== initial.examples ? { examples } : {}),
      ...(draft.notes !== initial.notes ? { notes: draft.notes } : {})
    };
    if (!Object.keys(patch).length) { onCancel(); return; }
    saving.current = true; setBusy(true); setError('');
    try {
      const result = await sendMessage<{ entry: VocabularyEntry | null }>({ type: 'UPDATE_VOCABULARY', payload: { key: item.key, ...patch } });
      if (!result.entry) throw new Error('词条已不可用，请保留草稿并检查词库后重试。');
      onSaved();
    } catch (error) { setError(error instanceof Error ? error.message : '保存失败，请重试。'); }
    finally { saving.current = false; setBusy(false); }
  }
  return <dialog ref={dialog} className="study-dialog" aria-labelledby="editor-title" onCancel={event => { event.preventDefault(); close(); }}>
    <form className="study-editor" onSubmit={save}>
      <div className="editor-head"><h2 id="editor-title">编辑：{item.word}</h2><button type="button" disabled={busy} aria-label="关闭编辑" onClick={close}>关闭</button></div>
      <p className="note">每行一条释义或例句。只更新修改的内容，保留来源与复习进度。</p>
      <label>释义（每行一条）<textarea autoFocus value={draft.definitions} onChange={e => setDraft({ ...draft, definitions: e.target.value })} maxLength={20000} /></label>
      <label>例句（每行一条）<textarea value={draft.examples} onChange={e => setDraft({ ...draft, examples: e.target.value })} maxLength={20000} /></label>
      <label>笔记<textarea value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value })} maxLength={20000} /></label>
      {error && <p role="alert">{error}</p>}
      {confirmClose && <div className="draft-confirm" role="alert"><p>有尚未保存的修改。继续编辑，或放弃这些修改后关闭。</p><div className="button-row"><button type="button" onClick={() => setConfirmClose(false)}>继续编辑</button><button type="button" className="danger" onClick={onCancel}>放弃修改</button></div></div>}
      <div className="button-row"><button className="primary" disabled={busy || !dirty}>{busy ? '正在保存…' : '保存内容'}</button><button type="button" disabled={busy} onClick={close}>取消</button></div>
    </form>
  </dialog>;
}
