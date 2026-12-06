import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const css = await readFile('src/content/overlay/styles.css', 'utf8');
const token = word => `<span class="lb-token"><button class="lb-word">${word}</button></span>`;
const prefix = 'NO BENDING. WE NEED TO'.split(' ').map(token).join(' ');
const suffix = 'OF THIS CANYON.'.split(' ').map(token).join(' ');
const old = `${prefix} <span class="lb-phrase-group"><button class="lb-phrase-mark"></button>${token('GET')}<span class="lb-token">\n<button class="lb-word">OUT</button></span></span> ${suffix}`;
const fixed = `${prefix} ${token('GET')}\n${token('OUT')} ${suffix}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  async function positions(html, width) {
    await page.setContent(`<style>${css}</style><div style="width:${width}px;font:48px Arial;text-align:center"><span class="lb-interactive-text">${html}</span></div>`);
    return page.locator('.lb-word').evaluateAll(nodes => Object.fromEntries(nodes.map(n => [n.textContent, { y:n.getBoundingClientRect().y, x:n.getBoundingClientRect().x }])));
  }
  const before = await positions(old, 1400);
  assert(before.GET.y < before.NO.y, 'old grouping reproduces raised GET');
  for (const width of [1400, 1000, 600]) {
    const after = await positions(fixed, width);
    assert.equal(after.GET.y, after.TO.y, 'GET stays on the preceding source line');
    assert(after.OUT.y > after.GET.y, 'OUT starts the next source line');
    assert.equal(after.OUT.y, after.OF.y);
  }
  console.log('PASS: old layout reproduced; corrected line ordering at 1400/1000/600px');
} finally { await browser.close(); }
