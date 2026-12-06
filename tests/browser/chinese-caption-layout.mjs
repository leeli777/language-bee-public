import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
const css = await readFile('src/content/overlay/styles.css', 'utf8');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const sample = '张：我们的先祖\n蔚勤，正要离开\n西门';
  async function layout(width, override = '') {
    await page.setViewportSize({width, height:900});
    await page.setContent(`<style>body{background:black}${css}${override}</style><div class="lb-overlay" style="font-size:48px"><div class="lb-line lb-primary">Zhang: OUR FOREFATHER,<br>WAI GHIN, WAS LEAVING<br>THE WESTERN GATE</div><div class="lb-line lb-secondary">${sample}</div></div>`);
    return page.locator('.lb-secondary').evaluate(el=>{
      const range=document.createRange();range.selectNodeContents(el);
      const lines=new Set([...range.getClientRects()].filter(r=>r.width>0).map(r=>Math.round(r.y)));
      const r=el.getBoundingClientRect();
      return {lines:lines.size,width:r.width,left:r.left,right:r.right};
    });
  }
  const before = await layout(1440, '.lb-secondary{white-space:pre-line}');
  assert.equal(before.lines,3);
  const after = await layout(1440);
  assert.equal(after.lines,1,'Chinese must use available width instead of copied source line breaks');
  assert(after.width>before.width*1.5);
  await mkdir('docs/validation/chinese-fallback-2026-11-14',{recursive:true});
  await page.screenshot({path:'docs/validation/chinese-fallback-2026-11-14/chinese-layout.png'});
  const narrow = await layout(420);
  assert(narrow.lines>1);
  assert(narrow.left>=0 && narrow.right<=420,'Chinese stays inside narrow viewport');
  console.log('PASS: old 3-line layout reproduced; wide Chinese uses 1 line; narrow viewport wraps without overflow');
} finally {await browser.close();}
