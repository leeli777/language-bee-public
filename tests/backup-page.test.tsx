// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { Simulate } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';
import { VocabularyPage } from '../src/vocabulary/VocabularyPage';
import { DEFAULT_PREFERENCES } from '../src/shared/types';
import { sendMessage } from '../src/shared/messages';
import { importVocabulary, listVocabulary, gradeVocabulary, updateVocabulary, deleteVocabulary } from '../src/storage/vocabulary-db';
import fixtures from './browser/fixtures.json';
import { download } from '../src/vocabulary/download';
vi.mock('../src/vocabulary/download',()=>({download:vi.fn()}));
vi.mock('../src/shared/messages', () => ({ sendMessage: vi.fn() }));
let root: Root;
let host: HTMLDivElement;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('chrome', { runtime: {getManifest:()=>({version:'0.2.0'})}, storage: { onChanged: { addListener: vi.fn(), removeListener: vi.fn() } } });
  localStorage.clear();
  const db = await openDB('language-bee', 1); await db.clear('vocabulary'); db.close();
  await importVocabulary(JSON.stringify(fixtures));
  vi.mocked(sendMessage).mockImplementation(async message => {
    if (message.type === 'GET_PREFERENCES') return { preferences: DEFAULT_PREFERENCES };
    if (message.type === 'IMPORT_VOCABULARY') return importVocabulary(message.payload.json);
    return { entry: null };
  });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.clearAllMocks(); vi.unstubAllGlobals(); });
async function restore(json: string) {
  // jsdom lacks File.text; the browser's file-reading method is the sole file stub.
  const file = new File([json], 'fixture.json', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => json });
  await act(async () => Simulate.change(host.querySelector('input[type="file"]')!, { target: { files: [file], value: 'fixture.json' } } as never));
  await vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect((host.querySelector('input[type="file"]') as HTMLInputElement).disabled).toBe(false);
  });
}
it('file-input restore reports duplicate counts and preserves all existing fields after grading', async () => {
  await gradeVocabulary('learning', 'good');
  await updateVocabulary({ key: 'learning', preferredContext: 0, notes: 'New personal note' });
  const before = await listVocabulary();
  await act(async () => root.render(<VocabularyPage />));
  await restore(JSON.stringify(fixtures));
  expect(host.textContent).toContain('已恢复 0 条；保留 2 条已有词条及进度。');
  expect(await listVocabulary()).toEqual(before);
  expect((host.querySelector('select[aria-label="选择 learning 的上下文"]') as HTMLSelectElement).value).toBe('0');
  // The same file can be selected again because the input is reset.
  await restore(JSON.stringify(fixtures));
  expect(await listVocabulary()).toEqual(before);
  expect(host.querySelector('input[type="file"]')?.getAttribute('disabled')).toBeNull();
});
it('invalid file input reports failure without touching stored entries', async () => {
  const before = await listVocabulary();
  await act(async () => root.render(<VocabularyPage />));
  await restore('{ invalid JSON');
  expect(await listVocabulary()).toEqual(before);
  expect(vi.mocked(sendMessage).mock.calls.some(([message]) => message.type === 'IMPORT_VOCABULARY')).toBe(false);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('不是有效的 JSON');
});

it('backs up all entries including trash during search; secondary formats export visible entries only',async()=>{
 await gradeVocabulary('foreign','good'); await deleteVocabulary('foreign');
 await act(async()=>root.render(<VocabularyPage/>));
 await act(async()=>Simulate.change(host.querySelector('input[type=search]')!,{target:{value:'learning'}} as never));
 expect(host.querySelector('.data-management')?.hasAttribute('open')).toBe(false);
 expect(host.querySelector('.other-exports')?.hasAttribute('open')).toBe(false);
 const click=async(text:string)=>act(async()=>{[...host.querySelectorAll('button')].find(node=>node.textContent===text)!.click();});
 await click('备份全部词库');
 const json=vi.mocked(download).mock.calls[0][1];
 expect(JSON.parse(json).entries).toEqual(await listVocabulary(undefined,true));
 expect(JSON.parse(json).entries.find((entry:{key:string})=>entry.key==='foreign').deletedAt).toBeGreaterThan(0);
 await click('导出 CSV'); await click('导出 Anki TSV');
 expect(vi.mocked(download).mock.calls[1][1]).toContain('learning');
 expect(vi.mocked(download).mock.calls[1][1]).not.toContain('foreign"');
 expect(vi.mocked(download).mock.calls[2][1].split('\n').filter(Boolean)).toHaveLength(2); // header + one card
 expect(host.querySelector('.other-exports')?.textContent).toContain('当前筛选结果，共 1 条');
});
