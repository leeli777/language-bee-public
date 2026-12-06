import { chromium } from 'playwright';
import http from 'node:http';
const server = http.createServer((req,res) => {res.setHeader('content-type','text/html'); res.end(`<button id="start">Start local translation probe</button><pre id="status"></pre><script>
const report = value => { document.querySelector('#status').textContent += JSON.stringify(value)+'\\n'; console.log(JSON.stringify(value)); };
start.onclick = async () => { try {
report({api:typeof Translator,availability:await Translator.availability({sourceLanguage:'en',targetLanguage:'zh'})});
const translator=await Translator.create({sourceLanguage:'en',targetLanguage:'zh',monitor(m){m.addEventListener('downloadprogress',e=>report({download:e.loaded}));}});
report({ready:true});
const started=performance.now();
for(let i=0;i<750;i++) {
const source='We have '+(i+1)+' minutes to get everyone across the river before the storm arrives.';
const translated=await translator.translate(source);
if(!translated || translated===source || !/[\\u3400-\\u9fff]/.test(translated)) throw new Error('invalid translation at '+i);
if(i%50===0) report({completed:i+1,elapsedMs:Math.round(performance.now()-started),sample:translated});
}
report({complete:750,elapsedMs:Math.round(performance.now()-started)}); window.done=true;
} catch(e){report({error:String(e)}); window.failed=String(e);window.done=true;} };
</script>`); });
await new Promise(r=>server.listen(4187,'127.0.0.1',r));
if(process.argv.includes('--serve')) { console.log('Probe available at http://127.0.0.1:4187'); await new Promise(()=>{}); }
const context=await chromium.launchPersistentContext('/tmp/language-bee-translator-probe',{channel:'chrome',headless:true,ignoreDefaultArgs:['--disable-component-update','--disable-background-networking']});
try {
const page=await context.newPage();page.on('console',m=>console.log(m.text()));
await page.goto('http://127.0.0.1:4187');await page.click('#start');
await page.waitForFunction(()=>window.done,{},{timeout:600000});
if(await page.evaluate(()=>window.failed)) process.exitCode=1;
} finally {await context.close();server.close();}
