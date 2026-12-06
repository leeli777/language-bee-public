// Real installed production extension in a disposable, task-owned Chrome profile.
// All video pages and caption responses are local synthetic fixtures, not live-platform acceptance.
import { chromium } from 'playwright';
import { writeFile, readFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const folder = resolve(process.env.EXTENSION_OUTPUT || 'docs/validation/adversarial-remediation-2026-10-29');
await mkdir(folder, { recursive: true });
const profile = await mkdtemp(join(tmpdir(), 'language-bee-regression-'));
const result = { scope: 'Installed production extension; disposable Chrome profile; synthetic local video and storage fixtures', checks: {} };
let context;
try {
  context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true, ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  context.setDefaultTimeout(20000);
  const session = await context.browser().newBrowserCDPSession();
  const { id } = await session.send('Extensions.loadUnpacked', { path: resolve(process.env.EXTENSION_DIR || 'dist') });
  result.browser = context.browser().version();
  let page = context.pages()[0] || await context.newPage();
  const errors = [], learningRequests = [];
  context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
  context.on('request', request => {
    const url = new URL(request.url());
    if (url.protocol === 'https:' && !['www.youtube.com', 'www.netflix.com'].includes(url.hostname)) learningRequests.push(url.hostname);
  });
  await page.goto(`chrome-extension://${id}/src/vocabulary/index.html`);
  await page.getByRole('heading', { name: 'Language Bee', exact: true }).waitFor();
  result.version = await page.evaluate(() => chrome.runtime.getManifest().version_name);
  await page.evaluate(() => { globalThis.__testSenders = []; chrome.runtime.onMessage.addListener((message, sender) => { globalThis.__testSenders.push({ type: message.type, url: sender.url, tabUrl: sender.tab?.url }); }); });
  const prefs = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'GET_PREFERENCES' }));
  assert.equal(prefs.preferences.netflixEnabled, false);
  assert.equal(prefs.preferences.onlineDictionaryEnabled, false);
  assert.equal(prefs.preferences.localTranslationEnabled, false);
  assert.equal(prefs.preferences.theme, 'honey');
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'SET_PREFERENCES', payload: { playbackSpeed: 1.5 } }));
  result.checks.localhostPermissions = await page.evaluate(async () => ({
    speech: await chrome.permissions.contains({ origins: ['http://127.0.0.1:18765/*'] }),
    unrelated: await chrome.permissions.contains({ origins: ['http://127.0.0.1:18766/*'] })
  }));
  assert.deepEqual(result.checks.localhostPermissions, { speech: false, unrelated: false });
  result.checks.installAndDefaults = true;
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'SET_PREFERENCES', payload: { netflixEnabled: true } }));
  await context.route('https://www.netflix.com/browse', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><title>Netflix SPA fixture</title><button>Enter watch</button>
      <script>
        const track = { trackId: 'fixture-english', bcp47: 'en-US', trackType: 'PRIMARY', isSelected: true,
          url: 'https://fixture.nflxvideo.net/english.vtt' };
        const player = { getMovieId: () => '100', getTimedTextTrackList: () => [track] };
        window.netflix = { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer: {
          getAllPlayerSessionIds: () => ['fixture'], getVideoPlayerBySessionId: () => player
        } }) } } } };
        document.querySelector('button').onclick = () => {
          history.pushState({}, '', '/watch/100');
          const video = document.body.appendChild(document.createElement('video'));
          Object.defineProperty(video, 'duration', { value: 20 });
          video.currentTime = 2;
          setInterval(() => video.dispatchEvent(new Event('timeupdate')), 100);
        };
      </script>`
  }));
  await context.route('https://fixture.nflxvideo.net/english.vtt', route => route.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'text/vtt',
    body: 'WEBVTT\n\n00:00:01.000 --> 00:00:05.000\nCaption after browse.\n'
  }));
  const netflix = await context.newPage();
  const earlyAdapter = netflix.waitForEvent('console', { predicate: message =>
    message.text().includes('Injected Netflix interceptor') });
  await netflix.goto('https://www.netflix.com/browse');
  await earlyAdapter;
  assert.equal(await netflix.locator('#language-bee-root').count(), 0);
  await netflix.getByRole('button', { name: 'Enter watch' }).click();
  await netflix.locator('.lb-primary').filter({ hasText: 'Caption after browse.' }).waitFor();
  result.checks.netflixBrowseToWatch = true;
  await netflix.close();
  learningRequests.length = 0;
  let releaseOld, oldRequested;
  const oldSeen = new Promise(resolve => { oldRequested = resolve; });
  await context.route('https://www.youtube.com/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/timedtext') {
      if (url.searchParams.has('hold')) { oldRequested(); await new Promise(resolve => { releaseOld = resolve; }); }
      const text = url.searchParams.get('v') === 'A' ? 'Synthetic old caption.' : 'What does this word mean?';
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ events: [{ tStartMs: 10000, dDurationMs: 4000, segs: [{ utf8: text }] }] }) });
    }
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Synthetic regression</title>
      <style>#movie_player{position:relative;width:800px;height:500px}.ytp-chrome-bottom{position:absolute;bottom:0;height:45px;width:800px}</style>
      <div id="movie_player" class="html5-video-player"><video class="html5-main-video"></video><div class="ytp-caption-window-container">Native captions</div><div class="ytp-chrome-bottom"><div class="ytp-left-controls"></div></div></div>
      <script>const video=document.querySelector('video');video.currentTime=11;video.playbackRate=1.75;setInterval(()=>video.dispatchEvent(new Event('timeupdate')),100);</script>` });
  });
  const watching = await context.newPage();
  await watching.goto('https://www.youtube.com/watch?v=A');
  await watching.getByRole('button', { name: '逐字稿（Transcript）', exact: true }).waitFor();
  await watching.waitForTimeout(3200); // Outlast the former 8 * 300 ms discovery window.
  assert.equal(await watching.locator('video').evaluate(v => v.playbackRate), 1.75);
  await watching.evaluate(() => fetch('/api/timedtext?v=A&lang=en'));
  await watching.locator('.lb-primary').filter({ hasText: 'Synthetic old caption.' }).waitFor();
  await watching.getByRole('button', { name: '逐字稿（Transcript）', exact: true }).click();
  await watching.locator('.lb-transcript-row').filter({ hasText: 'Synthetic old caption.' }).waitFor();
  result.checks.lateEnglishCaptionAfterStartup = true;
  await watching.evaluate(() => { void fetch('/api/timedtext?v=A&lang=en&hold=1'); });
  await oldSeen;
  await watching.evaluate(async () => {
    history.pushState({}, '', '/watch?v=B');
    await fetch('/api/timedtext?v=B&lang=en'); // New caption arrives before session reset.
    await new Promise(resolve => setTimeout(resolve, 50));
    window.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await watching.locator('.lb-primary').filter({ hasText: 'What does this word mean?' }).waitFor();
  releaseOld(); await watching.waitForTimeout(500);
  assert.match(await watching.locator('.lb-primary').innerText(), /What does this word mean/);
  assert.equal(await watching.locator('video').evaluate(v => v.playbackRate), 1.75);
  result.checks.sessionIdentityAndEarlyNewCaption = true;
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'SET_PREFERENCES', payload: { playbackSpeed: .75 } }));
  await watching.waitForFunction(() => document.querySelector('video').playbackRate === .75);
  result.checks.nativeSpeedPreservedAndExplicitChangeApplied = true;
  const prefsPopup = await context.newPage();
  await prefsPopup.addInitScript(() => { Object.defineProperty(globalThis, 'Translator', { value: undefined, configurable: true }); });
  await prefsPopup.goto(`chrome-extension://${id}/src/popup/index.html`);
  await prefsPopup.getByText('当前浏览器无法提供英译中文的本机翻译。').waitFor();
  assert.equal(await prefsPopup.getByLabel('自动翻译中文字幕', { exact: true }).isDisabled(), true);
  result.checks.missingTranslatorDisablesPopupEntry = true;
  await prefsPopup.close();
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'SET_PREFERENCES', payload: { localTranslationEnabled: true } }));
  const opted = (await page.evaluate(() => chrome.runtime.sendMessage({ type: 'GET_PREFERENCES' }))).preferences;
  assert.equal(opted.localTranslationEnabled, true);
  assert.equal(opted.onlineDictionaryEnabled, false);
  await watching.locator('.lb-primary').getByRole('button', { name: 'What', exact: true }).click();
  await watching.locator('.lb-lookup-card').filter({ hasText: 'Asks about a thing or information' }).waitFor();
  await watching.getByRole('button', { name: '＋ 收藏单词', exact: true }).click();
  await watching.waitForTimeout(300);
  result.checks.lookupSaveDiagnostics = { card: await watching.locator('.lb-lookup-card').innerText(), senders: await page.evaluate(() => globalThis.__testSenders.filter(m => m.type === 'SAVE_VOCABULARY')) };
  await page.getByRole('article', { name: '词条：what', exact: true }).waitFor();
  delete result.checks.lookupSaveDiagnostics;
  assert.deepEqual(learningRequests, []);
  result.checks.lookupWithOnlyLocalTranslationEnabled = { externalRequests: 0, onlineDictionaryEnabled: false };
  result.checks.offlineWhatLookupAndSave = true;
  await page.getByRole('button', { name: '开始复习（1）', exact: true }).click();
  await page.getByRole('button', { name: '显示答案', exact: true }).click();
  await page.getByRole('button', { name: '记住了，下一条', exact: true }).click();
  await page.locator('.review-complete').waitFor();
  await page.getByRole('button', { name: '返回词库', exact: true }).click();
  const speak = page.getByRole('button', { name: '朗读词条：what', exact: true });
  await speak.click();
  await page.getByRole('group', { name: '语音下载' }).waitFor();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  assert.equal(await speak.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(learningRequests, []);
  result.checks.firstUseConsentCanBeCancelled = true;
  result.checks.offlineLookupSaveAndGrade = true;
  await watching.close();

  const seed = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('language-bee'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const tx = db.transaction('vocabulary','readwrite'), store = tx.objectStore('vocabulary'); store.clear();
    const note = 'x'.repeat(19500);
    for (let i=0;i<3600;i++) store.put({ key: 'sentence:synthetic '+i, kind:'sentence', word:'Synthetic '+i, definitions:[], contexts:[{platform:'youtube',url:'https://www.youtube.com/watch?v=synthetic',sourceText:'Synthetic source '+i,videoTitle:'Synthetic title',timestamp:i,savedAt:1}], notes:note, status:'learning', marked:i%11!==0, deletedAt:i%11===0 ? 42 : undefined, review:{dueAt:100+i,intervalDays:i%30,easeFactor:2.5,repetitions:i%9},createdAt:1,updatedAt:i+1 });
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);}); db.close();
    return { entries:3600, noteCharacters:19500, noteBytes:3600*19500 };
  });
  assert.ok(seed.noteBytes > 64*1024*1024);
  async function digest() {
    return page.evaluate(async () => {
      const db = await new Promise((resolve,reject)=>{const r=indexedDB.open('language-bee');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      const all = await new Promise((resolve,reject)=>{const r=db.transaction('vocabulary').objectStore('vocabulary').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}); db.close();
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(all)));
      return {count:all.length,trash:all.filter(x=>x.deletedAt).length,sha256:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')};
    });
  }
  const before=await digest();
  await page.reload();
  await page.locator('.entry').first().waitFor();
  assert.equal(await page.locator('.entry').count(),60);
  const count = await page.evaluate(() => chrome.runtime.sendMessage({type:'GET_VOCABULARY_COUNT'}));
  assert.equal(count.count, before.count-before.trash);
  await page.locator('.data-management > summary').click();
  await page.getByRole('button',{name:'备份全部词库',exact:true}).click();
  const buttons=page.locator('.backup-parts button'); await buttons.first().waitFor();
  const paths=[]; let recoveredCount=0;
  for(let i=0;i<await buttons.count();i++) {
    const download=page.waitForEvent('download'); await buttons.nth(i).click(); const file=await download;
    const path=join(profile,file.suggestedFilename()); await file.saveAs(path); paths.push(path);
    const data=await readFile(path); assert.ok(data.length<=10*1024*1024); recoveredCount+=JSON.parse(data).entries.length;
  }
  assert.equal(recoveredCount,3600); assert.ok(paths.length>=7);
  // Restore into a second entirely clean browser profile, not the source profile's database.
  await context.close(); context = undefined;
  context = await chromium.launchPersistentContext(join(profile, 'restore-profile'), { channel: 'chrome', headless: true, ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  context.setDefaultTimeout(20000);
  const restoreSession = await context.browser().newBrowserCDPSession();
  const restoredExtension = await restoreSession.send('Extensions.loadUnpacked', { path: resolve(process.env.EXTENSION_DIR || 'dist') });
  page = context.pages()[0] || await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`chrome-extension://${restoredExtension.id}/src/vocabulary/index.html`);
  await page.getByRole('heading',{name:'还没有收藏词条',exact:true}).waitFor();
  assert.equal((await digest()).count, 0);
  await page.locator('.data-management > summary').click();
  for(const path of paths) {
    await page.locator('input[type=file]').setInputFiles(path);
    await page.locator('.data-management [role=status]').filter({hasText:'已恢复'}).waitFor();
    await page.waitForFunction(()=>!document.querySelector('input[type=file]').disabled);
  }
  const after=await digest(); assert.deepEqual(after,before);
  result.checks.largeBackupAndRestore={...seed,files:paths.length,restoredIntoSecondCleanProfile:true,...after};
  assert.deepEqual(learningRequests,[]); assert.deepEqual(errors,[]);
  result.checks.noRemoteLearningRequests=true; result.checks.pageErrors=errors;
} catch(error) {result.failure=String(error);process.exitCode=1;}
finally {
  await context?.close(); await rm(profile,{recursive:true,force:true}); await mkdir(folder,{recursive:true});
  await writeFile(join(folder,'extension-regression.json'),JSON.stringify(result,null,2)+'\n'); console.log(JSON.stringify(result,null,2));
}
