'use strict';

// Run with Node >=20 and Playwright available in NODE_PATH (or installed locally).
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href);
    await page.locator('.node').first().waitFor();
    assert.equal(await page.locator('#inspector').isVisible(),false);
    await page.locator('#toggle-inspector').click();
    assert.equal(await page.locator('#inspector').isVisible(),true);
    // Use a private browser context: never modify the user's saved diagram.
    await page.waitForFunction(() => localStorage.getItem('instrumentalab.flow-diagram.v2'));
    await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('instrumentalab.flow-diagram.v2'));
      state.nodes.push({id:'unconnected',kind:'process',tag:'TK-999',name:'No conectado',x:100,y:800,
        simulationMode:'variables',variables:[{id:'hidden-variable',tag:'HIDDEN-P',type:'pressure',unit:'kPa',source:'manual',value:999}]});
      localStorage.setItem('instrumentalab.flow-diagram.v2',JSON.stringify(state));
    });
    await page.reload();

    const width = selector => page.locator(selector).evaluate(element => element.getBoundingClientRect().width);
    async function resize(name, dx) {
      const rect = await page.locator(`[data-resize="${name}"]`).boundingBox();
      await page.mouse.move(rect.x+rect.width/2,rect.y+60);
      await page.mouse.down();
      await page.mouse.move(rect.x+rect.width/2+dx,rect.y+60,{steps:8});
      await page.mouse.up();
    }
    const left = await width('.sidebar');
    await resize('sidebar',55);
    assert.equal(await width('.sidebar'),left+55);
    const right = await width('.inspector');
    await resize('inspector',-70);
    assert.equal(await width('.inspector'),right+70);
    await page.reload();
    assert.equal(await width('.sidebar'),left+55);
    assert.equal(await width('.inspector'),right+70);
    await page.locator('[data-resize="inspector"]').press('ArrowLeft');
    assert.equal(await width('.inspector'),right+80);

    async function select(id) {
      await page.locator(`.node[data-id="${id}"] .node-more`).click();
    }
    for (const id of ['pipe-demo','pt-demo','pic-demo','pcv-demo']) {
      await select(id);
      const labels = await page.locator('.inspector-menu-item strong').allTextContents();
      assert(labels.length>=4 && labels.every(label => label.trim()));
      assert.equal(await page.locator('[data-inspector-reading]').isVisible(),true);
      assert.equal(await page.locator('.inspector-menu').isVisible(),true);
    }
    // One configuration task at a time; the back button returns to the short menu.
    await select('pic-demo');
    await page.locator('[data-page="logic"]').click();
    await page.getByLabel('Respuesta a la señal').selectOption('progressive');
    await page.locator('[data-inspector-back]').click();
    await page.locator('[data-page="response"]').click();
    assert.equal(await page.getByLabel('Entrada mínima',{exact:true}).isVisible(),true);
    await page.locator('[data-inspector-back]').click();
    await page.locator('[data-page="logic"]').click();
    await page.getByLabel('Respuesta a la señal').selectOption('on_off');
    await page.locator('[data-inspector-back]').click();
    await page.locator('[data-page="response"]').click();
    assert.equal(await page.getByLabel('ON desde (mA)',{exact:true}).isVisible(),true);
    await page.getByLabel('ON desde (mA)',{exact:true}).fill('16');
    await page.getByLabel('OFF desde (mA)',{exact:true}).click();
    assert.equal(await page.getByLabel('OFF desde (mA)',{exact:true}).evaluate(element=>element===document.activeElement),true);
    assert.equal(await page.getByLabel('ON desde (mA)',{exact:true}).inputValue(),'16');
    await page.locator('[data-inspector-back]').click();
    await page.locator('[data-page="connections"]').click();
    assert.equal(await page.locator('.signal-trace').isVisible(),true);
    await page.locator('[data-inspector-back]').click();
    await page.locator('[data-page="test"]').click();
    await page.getByLabel('Usar valor constante para este símbolo').check();
    assert.equal(await page.getByLabel('Valor fijo',{exact:true}).isVisible(),true);
    await page.getByLabel('Usar valor constante para este símbolo').uncheck();
    await page.locator('#component-search').fill('valvula');
    assert.equal(await page.locator('.library-item:visible').count(),1);
    await page.locator('#component-search').fill('no-existe');
    assert.equal(await page.locator('#component-empty').isVisible(),true);
    await page.locator('#component-search').fill('');
    assert.equal(await page.locator('.library-item:visible').count(),5);
    await select('pipe-demo');
    await page.locator('[data-page="inventory"]').click();
    const first = page.locator('[data-variable-id="pipe-pressure-demo"]');
    await first.locator('[data-toggle-variable]').click();
    assert.equal(await first.locator('.object-variable-body').isVisible(),false);
    assert.equal(await first.locator('.object-variable-reading').isVisible(),true);
    assert.equal(await page.locator('[data-variable-id="pipe-temperature-demo"] .object-variable-body').isVisible(),true);
    await page.locator('[data-add-variable="flow"]').click();
    assert.equal(await first.locator('.object-variable-body').isVisible(),false);
    await first.locator('[data-toggle-variable]').press('Enter');
    assert.equal(await first.locator('.object-variable-body').isVisible(),true);

    await select('pt-demo');
    await page.locator('[data-page="measure"]').click();
    await page.getByLabel('Mide').selectOption('temperature');
    const source = page.locator('select[name="edgeVariableId"]');
    const labels = await source.locator('option').allTextContents();
    assert(labels.some(label=>label.includes('T-101')));
    assert(!labels.some(label=>label.includes('P-101')));
    assert(!labels.some(label => /TK-999|HIDDEN|PL-101/.test(label)));
    await source.selectOption('pipe-temperature-demo');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('instrumentalab.flow-diagram.v2')).edges.find(e=>e.id==='e1').variableId==='pipe-temperature-demo');
    const edge = await page.evaluate(() => JSON.parse(localStorage.getItem('instrumentalab.flow-diagram.v2')).edges.find(e=>e.id==='e1'));
    assert.deepEqual(edge,{id:'e1',from:'pipe-demo',to:'pt-demo',fromSide:'top',toSide:'left',variableId:'pipe-temperature-demo',medium:'hydraulic'});
    assert.match(await page.locator('[data-id="pt-demo"] .node-value').innerText(),/mA/);

    await page.locator('.edge[data-edge="e1"]').dispatchEvent('click');
    assert.equal(await page.locator('#delete-edge').isVisible(),true);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('instrumentalab.flow-diagram.v2')).edges.some(e=>e.id==='e1')),true);
    await page.locator('#delete-edge').click();
    await select('pt-demo');
    await page.locator('[data-page="measure"]').click();
    assert.match(await page.locator('.source-badge').innerText(),/Sin fuente conectada/);
    assert.match(await page.locator('[data-id="pt-demo"] .node-value').innerText(),/Sin lectura/);
    await page.waitForFunction(() => !JSON.parse(localStorage.getItem('instrumentalab.flow-diagram.v2')).edges.some(e=>e.id==='e1'));
    await page.reload();
    assert.match(await page.locator('[data-id="pt-demo"] .node-value').innerText(),/Sin lectura/);

    // No wrap/overflow of the page when panels must shrink for a smaller screen.
    for (const screen of [1024,800]) {
      await page.setViewportSize({width:screen,height:800});
      await page.waitForFunction(() => document.querySelector('.workspace').clientWidth >= 240);
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
      assert(await width('.workspace') >= 240);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    }
    await page.setViewportSize({width:1440,height:1000});
    await select('pipe-demo');
    await page.locator('[data-page="inventory"]').click();
    await page.locator('[data-variable-id="pipe-temperature-demo"] [data-toggle-variable]').click();
    if(process.env.UI_SCREENSHOT)await page.screenshot({path:process.env.UI_SCREENSHOT,fullPage:true});
    assert.deepEqual(errors,[]);
    // Visual review: a separate fresh diagram, without altering the user's session.
    const preview=await browser.newPage({viewport:{width:1600,height:1000}});
    preview.on('pageerror',error=>errors.push(error.message));
    await preview.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href);
    assert.equal(await preview.locator('#response-panel').evaluate(element=>element.classList.contains('collapsed')),true);
    await preview.locator('.node[data-id="pic-demo"] .node-more').click();
    assert.equal(await preview.locator('#inspector').isVisible(),true);
    await preview.locator('#toggle-library').click();
    assert.equal(await preview.locator('#library-panel').isVisible(),false);
    await preview.locator('#toggle-library').click();
    assert.equal(await preview.locator('#library-panel').isVisible(),true);
    await preview.locator('#close-inspector').click();
    assert.equal(await preview.locator('#inspector').isVisible(),false);
    await preview.locator('#toggle-inspector').click();
    assert.equal(await preview.locator('[data-inspector-reading]').isVisible(),true);
    await preview.locator('#fit-canvas').click();
    await preview.waitForFunction(()=>{
      const viewport=document.querySelector('#viewport').getBoundingClientRect();
      return [...document.querySelectorAll('.node')].every(node=>{
        const rect=node.getBoundingClientRect();
        return rect.left>=viewport.left&&rect.right<=viewport.right&&rect.top>=viewport.top&&rect.bottom<=viewport.bottom;
      });
    });
    if(process.env.UI_SCREENSHOT)await preview.screenshot({path:process.env.UI_SCREENSHOT.replace('.png','-studio.png'),fullPage:true});
    assert.equal(await preview.locator('#response-plot .comparison-band').count(),4);
    assert.equal(await preview.locator('#comparison-values span').count(),4);
    await preview.locator('#response-collapse').click();
    assert.equal(await preview.locator('.response-content').isVisible(),true);
    await preview.locator('#response-mode').click();
    await preview.locator('#response-signal').selectOption('process:pipe-demo:pipe-pressure-demo');
    assert.match(await preview.locator('#response-current').innerText(),/100.*kPa/);
    assert.equal(await preview.locator('#response-target-legend').isVisible(),false);
    await preview.locator('#simulate').click();
    await preview.waitForFunction(()=>document.querySelectorAll('#response-plot .response-data-line').length>0);
    assert(Number((await preview.locator('#response-current').innerText()).replace(/[^0-9,]/g,'').replace(',','.'))>100);
    assert.notEqual(await preview.locator('#response-time').innerText(),'0 s');
    if(process.env.UI_SCREENSHOT)await preview.screenshot({path:process.env.UI_SCREENSHOT.replace('.png','-pressure-live.png'),fullPage:true});
    await preview.locator('#response-signal').selectOption('card:pt-demo');
    assert.match(await preview.locator('#response-current').innerText(),/mA/);
    assert.equal(await preview.locator('#response-target-legend').isVisible(),false);
    await preview.locator('#response-signal').selectOption('card:pcv-demo');
    assert.match(await preview.locator('#response-current').innerText(),/%/);
    assert.notEqual(await preview.locator('[data-inspector-reading]').innerText(),'—');
    await preview.locator('#simulate').click();
    await preview.locator('#response-collapse').click();
    assert.equal(await preview.locator('.response-content').isVisible(),false);
    await preview.locator('#response-collapse').click();
    await preview.locator('#reset-scenario').click();
    assert.equal(await preview.locator('#response-time').innerText(),'0 s');
    assert.equal(await preview.locator('#response-plot .response-data-line').count(),0);
    await preview.locator('#theme-toggle').click();
    if(process.env.UI_SCREENSHOT)await preview.screenshot({path:process.env.UI_SCREENSHOT.replace('.png','-dark.png'),fullPage:true});
    await preview.setViewportSize({width:1024,height:768});
    await preview.locator('#fit-canvas').click();
    await preview.waitForFunction(()=>{
      const viewport=document.querySelector('#viewport').getBoundingClientRect();
      return [...document.querySelectorAll('.node')].every(node=>{
        const rect=node.getBoundingClientRect();
        return rect.left>=viewport.left-1&&rect.right<=viewport.right+1&&rect.top>=viewport.top-1&&rect.bottom<=viewport.bottom+1;
      });
    });
    await preview.locator('[data-page="test"]').click();
    assert.equal(await preview.locator('#property-content[role="region"]').isVisible(),true);
    assert.equal(await preview.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.equal(await preview.locator('#response-current').isVisible(),true);
    if(process.env.UI_SCREENSHOT)await preview.screenshot({path:process.env.UI_SCREENSHOT.replace('.png','-tablet.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    await preview.locator('.node[data-id="pipe-demo"] .node-more').click();
    await preview.locator('[data-page="inventory"]').click();
    await preview.setViewportSize({width:1600,height:1000});
    await preview.locator('#theme-toggle').click();
    if(process.env.UI_SCREENSHOT)await preview.screenshot({path:process.env.UI_SCREENSHOT.replace('.png','-variables.png'),fullPage:true});
    console.log('UI: menú de propiedades, configuración focalizada, búsqueda, modos, paneles, persistencia, variables y conexiones verificados.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
