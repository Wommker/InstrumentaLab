'use strict';
const assert=require('node:assert/strict');
const {analyzeLoops,transitionEvents}=require('../web/loop-workflow.js');
require('../web/response-chart.js');

const process={id:'p',kind:'process',tag:'PL-1',loopName:'Presión de descarga',variables:[{id:'pressure',tag:'P-1',type:'pressure'},{id:'temperature',tag:'T-1',type:'temperature'}]};
const transmitter={id:'pt',kind:'instrument',tag:'PT-1',instrumentType:'sensor_transmitter',measurement:'pressure'};
const controller={id:'c',kind:'controller',tag:'PIC-1'};
const valve={id:'f',kind:'final',tag:'PCV-1'};
const nodes=[process,transmitter,controller,valve];
const edges=[
  {id:'e1',from:'p',to:'pt',variableId:'pressure'},
  {id:'e2',from:'pt',to:'c'},
  {id:'e3',from:'c',to:'f'},
  {id:'e4',from:'f',to:'p'}
];
const complete=analyzeLoops({nodes,edges});
assert.equal(complete.length,1);
assert.equal(complete[0].name,'Presión de descarga');
assert.equal(complete[0].sensor,transmitter);
assert.equal(complete[0].ready,true);
assert(complete[0].nodeIds.has('pt'));

const noValve=analyzeLoops({nodes,edges:edges.filter(edge=>edge.id!=='e3')})[0];
assert.equal(noValve.ready,false);
assert.match(noValve.next.text,/válvula/);
assert.equal(noValve.next.nodeId,'c');

const invalid=analyzeLoops({nodes,edges},[{code:'calibration-range',nodeId:'pt',message:'Calibración inválida'}])[0];
assert.equal(invalid.ready,false);
assert.equal(invalid.next.nodeId,'pt');

const sensor={id:'s',kind:'instrument',tag:'PE-1',instrumentType:'sensor',measurement:'pressure'};
const separated=analyzeLoops({nodes:[process,sensor,transmitter,controller,valve],edges:[
  {id:'sensor',from:'p',to:'s',variableId:'pressure'},{id:'transmit',from:'s',to:'pt'},...edges.slice(1)
]})[0];
assert.equal(separated.ready,true);
assert.equal(separated.sensor,sensor);
assert.equal(separated.transmitter,transmitter);
assert(separated.nodeIds.has('s'));

const switchSensor={id:'psh',kind:'instrument',tag:'PSH-1',instrumentType:'switch',measurement:'switch_pressure'};
const plc={id:'plc',kind:'controller',tag:'PLC-1',controlMode:'plc'};
const plcLoop=analyzeLoops({nodes:[process,switchSensor,plc,valve],edges:[
  {from:'p',to:'psh',variableId:'pressure'},
  {from:'psh',to:'plc'},
  {from:'plc',to:'f'},
  {from:'f',to:'p'}
]})[0];
assert.equal(plcLoop.ready,true);
assert.equal(plcLoop.controller,plc);
assert.equal(plcLoop.transmitter,null);

const thermal={id:'thermal',kind:'process',tag:'TK-2',variables:[{id:'heat',tag:'T-2',type:'temperature'}]};
const thermalSensor={id:'thermal-tt',kind:'instrument',tag:'TT-2',instrumentType:'sensor_transmitter',measurement:'temperature'};
const thermalLoop=analyzeLoops({nodes:[thermal,thermalSensor,controller,valve],edges:[
  {id:'heat-edge',from:'thermal',to:'thermal-tt',variableId:'heat'},
  {id:'heat-controller',from:'thermal-tt',to:'c'},edges[2],{id:'heat-close',from:'f',to:'thermal'}
]})[0];
assert.equal(thermalLoop.ready,true);
assert.equal(thermalLoop.processVariable.tag,'T-2');
assert.equal(thermalLoop.pressure,null);
assert.equal(analyzeLoops({nodes:[thermal,thermalSensor,controller,valve],edges:[
  {id:'heat-edge',from:'thermal',to:'thermal-tt',variableId:'heat'},
  {id:'heat-controller',from:'thermal-tt',to:'c'},edges[2],{id:'heat-close',from:'f',to:'thermal'}
]},[{code:'missing-action',nodeId:'f',message:'Falta configurar acción'}])[0].ready,false);

const start={active:false,opening:0,pressure:340,falling:false};
const switched=transitionEvents(start,{active:true,opening:100,pressure:350},'on_off');
assert.deepEqual(switched.events,['controller-on','valve-moved']);
const descending=transitionEvents(switched.next,{active:true,opening:100,pressure:345},'on_off');
assert.deepEqual(descending.events,['pressure-falling']);
assert.deepEqual(transitionEvents(descending.next,{active:true,opening:100,pressure:340},'on_off').events,[]);
const chart=Object.create(globalThis.InstrumentaResponse.ResponseChart.prototype);
chart.events=[{loopId:'p',message:'P'},{loopId:'other',message:'Other'},{message:'Inicio'}];
chart.eventFilter=()=> 'p';
assert.deepEqual(chart.visibleEvents().map(event=>event.message),['P','Inicio']);
console.log('Guía de lazos: cadena completa, prioridad de presión, pendientes y diagnóstico correctos.');
