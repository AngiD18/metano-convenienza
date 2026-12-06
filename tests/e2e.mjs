import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const url = 'https://angid18.github.io/metano-convenienza/';
const browser = await chromium.launch({headless:true});
let passed = 0;
async function testcase(name, fn) {
  try { await fn(); passed++; console.log('PASS:',name); }
  catch(e) { console.error('FAIL:',name, e); process.exitCode = 1; }
}
const data={
  updated_at:'2026-12-05T18:25:04Z',
  stations:{
    arz:{status:'reference',price:2.499,reported_at:'09/11/2026'},
    can:{status:'official',price:1.999,reported_at:'03/12/2026'},
    eni:{status:'official',price:1.969,reported_at:'03/12/2026'},
    sao:{status:'official',price:2.199,reported_at:'01/12/2026'}
  }
};
const pageErrors=[];
const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,locale:'it-IT'});
const page=await context.newPage();
page.on('pageerror',error=>pageErrors.push(error.message));
await page.route('**/data/prices.json**', route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)}));
await testcase('La pagina pubblica si apre su iPhone',async()=>{
  const r=await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
  assert.equal(r.status(),200);
  assert.equal(await page.locator('#stations .station').count(),4);
  assert.equal(await page.locator('h1').textContent(),'Dove conviene fare metano?');
  await page.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('ministeriali'),{timeout:10000});
  const width=await page.evaluate(()=>({page:document.documentElement.scrollWidth,screen:window.innerWidth}));
  assert(width.page<=width.screen+2,'Pagina più larga dello schermo: '+JSON.stringify(width));
});
await testcase('I prezzi ministeriali vengono letti, i valori manuali rispettati',async()=>{
  await page.locator('#manualTab').click();
  await page.locator('#origin').fill('Origine di test');
  await page.locator('#dest').fill('Destinazione di test');
  await page.locator('#kg').fill('10');
  await page.locator('#consumption').fill('20');
  for(const id of ['arz','can','eni','sao']) await page.locator('#extra_'+id).fill('0');
  await page.locator('#price_eni').fill('1.100');
  assert.match(await page.locator('#outcome').textContent(),/Enilive/);
  assert.match(await page.locator('#outcome').textContent(),/11,00/);
  await page.locator('#syncBtn').click();
  assert.equal(await page.locator('#price_eni').inputValue(),'1.100');
  assert.match(await page.locator('#mode_eni').textContent(),/Manuale/);
});
await testcase('I dati restano soltanto nel browser e persistono dopo ricarica',async()=>{
  const raw=await page.evaluate(()=>localStorage.getItem('metano_confronto_3_v3'));
  assert(raw?.includes('Origine di test'),'Partenza non salvata localmente');
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('#origin').inputValue(),'Origine di test');
  assert.equal(await page.locator('#dest').inputValue(),'Destinazione di test');
  assert.equal(await page.locator('#price_eni').inputValue(),'1.100');
});
await testcase('Cancella dati locali',async()=>{
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#clearDataBtn').click();
  await page.waitForLoadState('domcontentloaded');
  assert.equal(await page.locator('#origin').inputValue(),'');
  assert.equal(await page.locator('#dest').inputValue(),'');
  assert.equal(await page.evaluate(()=>localStorage.getItem('metano_confronto_3_v3')),null);
});
await testcase('Percorsi e calcolo chilometri extra con risposte cartografiche simulate',async()=>{
  let geo=0,routeCount=0;
  await page.route('https://nominatim.openstreetmap.org/**',r=> {
    geo++;
    return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{lat:String(45.35+geo/100),lon:String(12.1+geo/100),display_name:'Distributore di prova'}])});
  });
  await page.route('https://valhalla1.openstreetmap.de/**',r=>{
    const distance=[10000,15000,11000,30000,12000][routeCount++];
    return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({routes:[{distance,geometry:{type:'LineString',coordinates:[[12.1,45.3],[12.2,45.4]]}}]})});
  });
  await page.locator('#autoTab').click();
  await page.locator('#origin').fill('45.31, 12.11');
  await page.locator('#dest').fill('45.42, 12.22');
  await page.locator('#routeBtn').click();
  await page.waitForFunction(()=>!document.querySelector('#routeBtn').disabled,{timeout:90000});
  assert.match(await page.locator('#routeStatus').textContent(),/calcolati/i);
  assert.equal(await page.locator('#extra_arz').inputValue(),'5.00');
  assert.equal(await page.locator('#extra_can').inputValue(),'1.00');
  assert.equal(await page.locator('#extra_eni').inputValue(),'20.00');
  assert.equal(await page.locator('#extra_sao').inputValue(),'2.00');
  assert.match(await page.locator('#outcome').textContent(),/Distributore più conveniente/);
  assert.equal(routeCount,5);
});
await testcase('Nessuna eccezione JavaScript non gestita',async()=>assert.equal(pageErrors.length,0,pageErrors.join('\n')));
await context.close();
await browser.close();
console.log('RISULTATO:',passed,'test superati su 6');
if(passed<6)process.exitCode=1;
