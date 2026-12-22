'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');

(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1600,height:1000}});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href);
    await page.locator('.node').first().waitFor();
    assert.equal(await page.locator('.node').count(),4);
    assert.equal(await page.locator('.node.variable').count(),0);
    await page.waitForFunction(()=>{
      const view=document.querySelector('#viewport').getBoundingClientRect();
      return [...document.querySelectorAll('.node')].every(element=>{
        const card=element.getBoundingClientRect();
        return card.left>=view.left-1&&card.right<=view.right+1&&card.top>=view.top-1&&card.bottom<=view.bottom+1;
      });
    });
    assert.equal(await page.locator('#diagnostics-panel').isVisible(),false);
    assert.equal(await page.locator('#response-plot .comparison-band').count(),4);
    assert.equal(await page.locator('path.edge[marker-end]').count(),4);
    await page.waitForFunction(()=>localStorage.getItem('instrumentalab.flow-diagram.v2'));
    await page.locator('#simulate').click();
    await page.waitForFunction(()=>Number(JSON.parse(localStorage.getItem('instrumentalab.flow-diagram.v2')).elapsedSeconds)>=1,null,{timeout:5000});
    assert.equal(await page.locator('#response-plot .comparison-line').count(),4);
    const running=JSON.parse(await page.evaluate(()=>localStorage.getItem('instrumentalab.flow-diagram.v2')));
    assert.ok(running.nodes.find(node=>node.id==='pipe-demo').variables[0].value>100);
    await page.waitForFunction(()=>document.querySelector('.node[data-id="pcv-demo"] .node-value')?.textContent.includes('100.0'),null,{timeout:11000});
    const pressureAtOpening=await page.evaluate(()=>JSON.parse(localStorage.getItem('instrumentalab.flow-diagram.v2')).nodes.find(node=>node.id==='pipe-demo').variables[0].value);
    await page.waitForFunction(openingPressure=>{
      const state=JSON.parse(localStorage.getItem('instrumentalab.flow-diagram.v2'));
      return state.elapsedSeconds>=7&&state.nodes.find(node=>node.id==='pipe-demo').variables[0].value<openingPressure-10;
    },pressureAtOpening,{timeout:10000});
    await page.locator('#simulate').click();
    await page.locator('.node[data-id="pt-demo"] .node-more').click();
    await page.locator('[data-page="calibration"]').click();
    await page.getByLabel('Entrada máxima',{exact:true}).fill('0');
    await page.getByLabel('Entrada máxima',{exact:true}).press('Tab');
    assert.equal(await page.locator('#diagnostics-panel').isVisible(),true);
    await page.locator('#diagnostics-toggle').click();
    assert.match(await page.locator('#diagnostics-list').innerText(),/calibración requiere máximos/);
    assert.equal(await page.locator('.node[data-id="pt-demo"]').evaluate(el=>el.classList.contains('has-diagnostic')),true);
    await page.getByLabel('Entrada máxima',{exact:true}).fill('500');
    await page.getByLabel('Entrada máxima',{exact:true}).press('Tab');
    assert.equal(await page.locator('#diagnostics-panel').isVisible(),false);
    await page.waitForFunction(()=>localStorage.getItem('instrumentalab.flow-diagram.v2'));
    await page.evaluate(()=>{
      const key='instrumentalab.flow-diagram.v2',state=JSON.parse(localStorage.getItem(key));
      state.edges.find(edge=>edge.id==='e1').medium='electrical';
      state.edges=state.edges.filter(edge=>edge.id!=='e3');
      localStorage.setItem(key,JSON.stringify(state));
    });
    await page.reload();
    assert.equal(await page.locator('.edge[data-edge="e1"]').evaluate(el=>el.classList.contains('invalid')),true);
    await page.locator('#diagnostics-toggle').click();
    const messages=await page.locator('#diagnostics-list').innerText();
    assert.match(messages,/no es una conexión compatible/);
    assert.match(messages,/PIC-101 no tiene señal de origen/);
    assert.deepEqual(errors,[]);
    console.log('UI 2D: ejemplo, cuatro tendencias, modelo activo y diagnósticos visibles correctos.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
