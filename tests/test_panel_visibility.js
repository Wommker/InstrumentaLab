'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const saved=new Map();
const elements=new Map();
const context={
  localStorage:{getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)},
  document:{activeElement:null},
  getComputedStyle:()=>({getPropertyValue:key=>key==='--sidebar'?'216px':'318px',paddingLeft:'8px',paddingRight:'8px'}),
  ResizeObserver:class { observe() {} }
};
context.globalThis=context;
function element(name){
  const item={name,attributes:new Map(),listeners:new Map(),inert:false,
    addEventListener(type,callback){this.listeners.set(type,callback);},
    setAttribute(key,value){this.attributes.set(key,String(value));},
    removeAttribute(key){this.attributes.delete(key);},
    contains(target){return target===this;},
    focus(){context.document.activeElement=this;}};
  elements.set(name,item);
  return item;
}
const library=element('#library-panel'),inspector=element('#inspector');
const libraryHandle=element('[data-resize="sidebar"]'),inspectorHandle=element('[data-resize="inspector"]');
libraryHandle.dataset={resize:'sidebar'};inspectorHandle.dataset={resize:'inspector'};
const libraryToggle=element('#toggle-library'),inspectorToggle=element('#toggle-inspector');
const classes=new Set();
const shell={clientWidth:1600,style:{setProperty(){}},
  classList:{toggle(name,on){if(on)classes.add(name);else classes.delete(name);}},
  querySelector:selector=>elements.get(selector),
  querySelectorAll:selector=>selector==='[data-resize]'?[libraryHandle,inspectorHandle]:[]};
context.document.querySelector=()=>shell;
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../web/panels.js'),'utf8'),context);

const panels=context.InstrumentaPanels;
assert.equal(panels.isCollapsed('sidebar'),false);
assert.equal(panels.isCollapsed('inspector'),true);
assert(classes.has('inspector-collapsed'));
assert.equal(inspector.inert,true);
assert.equal(inspectorToggle.attributes.get('aria-expanded'),'false');
panels.expand('inspector');
assert.equal(inspector.inert,false);
assert.equal(inspectorToggle.attributes.get('aria-expanded'),'true');
context.document.activeElement=inspector;
panels.collapse('inspector');
assert.equal(context.document.activeElement,inspectorToggle);
libraryToggle.listeners.get('click')();
assert(classes.has('library-collapsed'));
assert.equal(library.inert,true);
assert.equal(libraryHandle.inert,true);
assert.deepEqual(JSON.parse(saved.get('instrumentalab.panel-visibility.v1')),{sidebar:true,inspector:true});
console.log('Paneles: minimización, reapertura, foco y persistencia correctos.');
