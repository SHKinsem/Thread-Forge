const { chromium } = require('/tmp/thread-forge-qa/node_modules/playwright');
const fs = require('node:fs/promises');
(async () => {
 const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']});
 try {
  await fs.mkdir('qa-screenshots',{recursive:true});
  for (const [width,height] of [[1440,900],[1024,768],[826,680],[390,840],[320,700]]) {
   const page = await browser.newPage({ viewport:{width,height}, acceptDownloads:true });
   const errors=[]; page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(10000);
   await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});
   await page.screenshot({path:'qa-screenshots/'+width+'.png',fullPage:true});
   const metrics = await page.evaluate(()=>{
    const selectors=['.topbar','.wordmark','#help-open','#presets-open','.workbench','.geometry','.drawing','.print','.drawing-head h2','.drawing-actions','.viewport','#section-svg','.readout','.motion','.exports','.export-controls','#part','#export-stl','#export-step'];
    const view={w:innerWidth,h:innerHeight,sw:document.documentElement.scrollWidth,sh:document.documentElement.scrollHeight};
    const rects=Object.fromEntries(selectors.map(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return [s,[r.x,r.y,r.width,r.height,e.clientWidth,e.scrollWidth].map(n=>Math.round(n))]}));
    return {view,rects,svg:document.querySelector('#section-objects').childElementCount,part:[...document.querySelector('#part').options].map(o=>o.textContent), exportText:document.querySelector('.export-controls').innerText}
   });
   console.log(JSON.stringify({width,metrics,errors}));
   if(errors.length||metrics.svg<1) throw Error('Initial render failed: '+JSON.stringify({width,errors,svg:metrics.svg}));
   if(metrics.view.sw>width||((width>=826)&&metrics.view.sh>height))throw Error('Page overflows: '+JSON.stringify(metrics.view));
   if(metrics.rects['#part'][2]<95 || metrics.rects['#export-step'][0]+metrics.rects['#export-step'][2]>width) throw Error('Export controls are clipped');
   if(width===1440){
    const preview=await page.screenshot({type:'jpeg', quality:44, scale:'css'});
    const encoded=preview.toString('base64');
    for(let i=0;i<encoded.length;i+=5000)console.log('PREVIEW64',i,encoded.slice(i,i+5000));
    await page.locator('#help-open').click(); await page.locator('#help-dialog[open]').waitFor(); await page.locator('#help-close').click();
    await page.locator('#view-tooth').click(); await page.locator('#tooth-svg .td-solid').first().waitFor();
    await page.locator('#view-3d').click(); await page.locator('#scene3d canvas').waitFor(); 
    await page.screenshot({path:'qa-screenshots/3d.png'});
    await page.locator('#presets-open').click();await page.locator('#presets-dialog[open] li').first().waitFor();await page.locator('#presets-close').click();
    await page.locator('#view-section').click(); await page.locator('#section-svg').waitFor();
    await page.locator('#scrub').fill('250'); console.log('SCRUB',await page.locator('#travel').innerText());
    await page.selectOption('#part','male');
    for(const format of ['stl','step']){
     const download=page.waitForEvent('download',{timeout:45000});
     await page.locator('#export-'+format).click();
     console.log('DOWNLOAD',format,(await download).suggestedFilename());
    }
   }
   if(errors.length)throw Error('Browser errors: '+errors.join('; '));
   await page.close();
  }
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
