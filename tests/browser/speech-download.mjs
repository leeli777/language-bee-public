// Installed extension and real CDN. Uses only disposable Chrome profiles and test text.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const profile = await mkdtemp(join(tmpdir(), 'language-bee-speech-'));
const extension = resolve(process.env.EXTENSION_DIR || 'dist');
let context, browser, page, id, speak, network;
const checks = {};
const resource = { sampleIntervalMs: 250, peakChromeProcessRssKiB: 0, peakRendererRssKiB: 0, samples: 0 };
const run = promisify(execFile);
let sampleTimer;
async function sampleMemory() {
  const { processInfo } = await browser.send('SystemInfo.getProcessInfo');
  const pids = processInfo.map(item => item.id);
  const { stdout } = await run('ps', ['-o', 'pid=,rss=', '-p', pids.join(',')]);
  const data = new Map(stdout.trim().split('\n').map(line => line.trim().split(/\s+/).map(Number)));
  resource.peakChromeProcessRssKiB = Math.max(resource.peakChromeProcessRssKiB, [...data.values()].reduce((a, b) => a + b, 0));
  resource.peakRendererRssKiB = Math.max(resource.peakRendererRssKiB, ...processInfo.filter(item => item.type === 'renderer').map(item => data.get(item.id) ?? 0));
  resource.samples++;
}
function startSampling() {
  const tick = async () => {
    try { await sampleMemory(); } catch { /* Chrome may exit between enumerating and sampling. */ }
    if (sampleTimer) sampleTimer = setTimeout(tick, resource.sampleIntervalMs);
  };
  sampleTimer = setTimeout(tick, 0);
}
function stopSampling() { clearTimeout(sampleTimer); sampleTimer = undefined; }

async function launch() {
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chrome', headless: true, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging']
  });
  browser = await context.browser().newBrowserCDPSession();
  ({ id } = await browser.send('Extensions.loadUnpacked', { path: extension }));
  page = context.pages()[0] || await context.newPage();
  await page.goto(`chrome-extension://${id}/src/vocabulary/index.html`);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  speak = page.getByRole('button', { name: '试听单词：comfortable', exact: true });
}

async function observeSpeechNetwork() {
  const { targetInfos } = await browser.send('Target.getTargets');
  const target = targetInfos.find(item => item.url === `chrome-extension://${id}/src/speech/index.html`);
  assert.ok(target, 'Speech offscreen document was created');
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId: target.targetId, flatten: false });
  const requests = [];
  const responses = [];
  const pending = new Map();
  let sequence = 0;
  browser.on('Target.receivedMessageFromTarget', event => {
    if (event.sessionId !== sessionId) return;
    const message = JSON.parse(event.message);
    if (message.method === 'Network.requestWillBeSent' && message.params.request.url.startsWith('https:')) {
      requests.push(new URL(message.params.request.url).hostname);
    }
    if (message.method === 'Network.responseReceived' && message.params.response.url.startsWith('https:')) {
      const { url, status } = message.params.response;
      responses.push({ host: new URL(url).hostname, status });
    }
    const complete = pending.get(message.id);
    if (complete) {
      pending.delete(message.id);
      complete(message);
    }
  });
  async function send(method, params = {}) {
    const commandId = ++sequence;
    const response = new Promise(resolve => pending.set(commandId, resolve));
    await browser.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: commandId, method, params }) });
    const result = await response;
    assert.equal(result.error, undefined, JSON.stringify(result.error));
    assert.equal(result.result?.exceptionDetails, undefined, JSON.stringify(result.result?.exceptionDetails));
    return result.result;
  }
  await send('Network.enable');
  const evaluate = async expression => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  await evaluate(`globalThis.__beeWave = undefined; (() => {
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = blob => { if (blob.type === 'audio/wav') globalThis.__beeWave = blob; return create(blob); };
  })()`);
  return { requests, responses, evaluate, block: blocked => send('Network.setBlockedURLs', { urls: blocked ? ['https://*'] : [] }) };
}

async function cacheSizes() {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('language-bee-kokoro');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = db.transaction('assets').objectStore('assets').getAll();
        request.onsuccess = () => resolve(request.result.map(blob => blob.size).sort((a, b) => b - a));
        request.onerror = () => reject(request.error);
      });
    } finally { db.close(); }
  });
}

async function played(control = speak) {
  await control.evaluate(button => new Promise((resolve, reject) => {
    const observer = new MutationObserver(check);
    const timeout = setTimeout(() => finish(new Error('Speech did not finish')), 330_000);
    function finish(error) {
      clearTimeout(timeout);
      observer.disconnect();
      if (error) reject(error);
      else resolve();
    }
    function check() {
      if (button.getAttribute('aria-pressed') === 'false' && [...button.parentElement.querySelectorAll('button')].some(node => ['重试', 'Retry'].includes(node.textContent))) finish(new Error(button.parentElement.textContent));
      else if (button.getAttribute('aria-pressed') === 'false') finish();
    }
    observer.observe(button.parentElement, { attributes: true, childList: true, subtree: true });
    check();
  }), undefined, { timeout: 340_000 });
  assert.equal(await page.getByRole('button', { name: '确认下载' }).count(), 0);
}

async function wave(network, voice, kind) {
  const data = await network.evaluate(`globalThis.__beeWave && new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(globalThis.__beeWave);
  })`);
  const bytes = Buffer.from(data ?? '', 'base64');
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.ok(bytes.length > 44);
  assert.ok(bytes.subarray(44).some(byte => byte !== 0), 'WAV contains non-silent PCM');
  if (process.env.AUDITION_DIR) {
    await mkdir(process.env.AUDITION_DIR, { recursive: true });
    await writeFile(join(process.env.AUDITION_DIR, voice + '-' + kind + '.wav'), bytes);
  }
  await network.evaluate('globalThis.__beeWave = undefined');
  return (bytes.length - 44) / 48000;
}

async function longSentence(voice) {
  const response = await page.evaluate(async ({ voice, text }) => {
    await chrome.runtime.sendMessage({ type: 'OPEN_LOCAL_SPEECH' });
    return new Promise(resolve => {
      const port = chrome.runtime.connect({ name: 'language-bee-local-speech' });
      port.onMessage.addListener(status => {
        if (['error', 'download-error', 'ended'].includes(status.type)) { resolve(status); port.disconnect(); }
      });
      port.onDisconnect.addListener(() => resolve({ type: 'disconnect' }));
      port.postMessage({ voice, text });
    });
  }, { voice, text: 'After the rain stopped, Zorvandel carried the heavy basket across the old bridge, while Michael waited beside the river and watched the last boat disappear into the evening mist.' });
  assert.equal(response.type, 'ended', JSON.stringify(response));
}

try {
  await launch();
  const version = context.browser().version();
  const modelOrigins = ['modelscope.cn', 'cdn-lfs-cn-1.modelscope.cn', 'hf-mirror.com',
    'huggingface.co', 'us.aws.cdn.hf.co', 'cdn-lfs.huggingface.co'].map(host => `https://${host}/*`);
  assert.equal(await page.evaluate(origins => chrome.permissions.contains({ origins }), modelOrigins), true);
  checks.downloadHostGrants = true;
  await speak.click();
  const confirm = page.getByRole('button', { name: '确认下载', exact: true });
  await confirm.waitFor();
  assert.deepEqual(await cacheSizes(), []);
  checks.firstClickShowsConsentWithEmptyCache = true;

  network = await observeSpeechNetwork();
  startSampling();
  await network.block(true);
  await confirm.click();
  const failure = page.getByRole('status').filter({ hasText: /请开启 VPN 全局模式|Switch your VPN to global mode/ });
  const retry = failure.getByRole('button', { name: /^(重试|Retry)$/ });
  await retry.waitFor();
  checks.allSourcesFailedHint = await failure.innerText();
  checks.confirmationStartsDownloadAndFailureShowsRetry = true;

  await network.block(false);
  network.requests.length = 0;
  network.responses.length = 0;
  await retry.click();
  await page.getByRole('progressbar', { name: '下载语音模型' }).waitFor({ timeout: 15_000 });
  checks.retryShowsDownloadProgress = true;
  await page.getByText('自定义词典', { exact: true }).click();
  await page.getByLabel('词典名称').waitFor();
  checks.settingsRemainInteractive = true;
  await played();
  assert.deepEqual(await cacheSizes(), [92361116, 522240]);
  assert.equal(network.requests[0], 'huggingface.co');
  checks.originalWordAutomaticallyPlayed = true;

  const auditions = { af_heart: { wordSeconds: await wave(network, 'af_heart', 'word') } };
  await longSentence('af_heart');
  auditions.af_heart.sentenceSeconds = await wave(network, 'af_heart', 'sentence');
  stopSampling();
  const voices = page.getByLabel('英语音色');
  assert.equal(await voices.inputValue(), 'af_heart');
  assert.equal(await voices.locator('option').count(), 4);
  for (const [index, voice] of ['af_bella', 'bf_emma', 'am_michael'].entries()) {
    await voices.selectOption(voice);
    await page.getByText('设置已保存。', { exact: true }).waitFor();
    assert.equal((await cacheSizes()).length, index + 2);
    await speak.click();
    await played();
    assert.deepEqual(await cacheSizes(), [92361116, ...Array(index + 2).fill(522240)]);
    auditions[voice] = { wordSeconds: await wave(network, voice, 'word') };
    await longSentence(voice);
    auditions[voice].sentenceSeconds = await wave(network, voice, 'sentence');
  }
  checks.allFourVoicesPlayAndOnlySelectedVoiceDownloads = true;


  const hashes = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('language-bee-kokoro');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const store = db.transaction('assets').objectStore('assets');
      const read = request => new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const [keys, blobs] = await Promise.all([read(store.getAllKeys()), read(store.getAll())]);
      return Promise.all(blobs.map(async (blob, index) => ({
        expected: keys[index],
        actual: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())),
          byte => byte.toString(16).padStart(2, '0')).join('')
      })));
    } finally { db.close(); }
  });
  assert.equal(hashes.length, 5);
  for (const { expected, actual } of hashes) assert.equal(actual, expected);
  checks.finalDownloadResponses = network.responses;
  checks.verifiedCacheHashes = hashes.map(item => item.actual);
  assert.equal(network.responses.length, 5);
  assert.ok(network.responses.every(({ host, status }) =>
    status === 200 && ['huggingface.co', 'us.aws.cdn.hf.co', 'cdn-lfs.huggingface.co'].includes(host)));
  assert.ok(!network.requests.some(host => ['modelscope.cn', 'hf-mirror.com'].includes(host)), 'Hugging Face serves all five files without fallback');

  await context.close();
  await launch();
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'OPEN_LOCAL_SPEECH' }));
  const restartedNetwork = await observeSpeechNetwork();
  await restartedNetwork.block(true);
  await page.waitForFunction(() => document.querySelector('.settings select')?.value === 'am_michael');
  await speak.click();
  await played();
  assert.deepEqual(await cacheSizes(), [92361116, 522240, 522240, 522240, 522240]);
  assert.deepEqual(restartedNetwork.requests, []);
  checks.restartOfflineCachedPlayback = true;
  checks.newHttpsRequestsDuringOfflinePlayback = restartedNetwork.requests.length;
  await page.getByRole('button', { name: '清除语音缓存' }).click();
  await page.getByText('语音缓存已清除。', { exact: true }).waitFor();
  assert.deepEqual(await cacheSizes(), []);
  checks.clearCacheWorks = true;
  const deadline = Date.now() + 40_000;
  while (Date.now() < deadline) {
    const { targetInfos } = await browser.send('Target.getTargets');
    if (!targetInfos.some(item => item.url === `chrome-extension://${id}/src/speech/index.html`)) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  const { targetInfos } = await browser.send('Target.getTargets');
  assert.equal(targetInfos.some(item => item.url === `chrome-extension://${id}/src/speech/index.html`), false);
  checks.idleOffscreenCloses = true;
  console.log(JSON.stringify({ chrome: version, checks, auditions, resource }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ checks, resource, requests: network?.requests, responses: network?.responses }));
  throw error;
} finally {
  stopSampling();
  await context?.close();
  await rm(profile, { recursive: true, force: true });
}
