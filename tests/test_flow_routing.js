'use strict';
const assert=require('node:assert/strict');
const {fluidLinks,valveRoles,routedFlow,valveFlow,sourceOutflow}=require('../web/flow-routing.js');
const {DiagramDiagnostics}=require('../web/flow-diagnostics.js');
const {analyzeLoops}=require('../web/loop-workflow.js');
const source={id:'tank',kind:'process',tag:'TK-1',outflow:12};
const destination={id:'line',kind:'process',tag:'PL-2',inflow:0};
const valve={id:'valve',kind:'final',tag:'FV-1',processRole:'inlet'};
const state={nodes:[source,destination,valve],edges:[
  {from:'tank',to:'valve',medium:'hydraulic'},
  {from:'valve',to:'line',medium:'hydraulic'}
]};
assert.deepEqual(fluidLinks(state,'valve').sources,[source]);
assert.deepEqual(fluidLinks(state,'valve').destinations,[destination]);
assert.deepEqual(valveRoles(state,'tank').map(item=>item.role),['outlet']);
assert.deepEqual(valveRoles(state,'line').map(item=>item.role),['inlet']);
assert.equal(routedFlow(state,'line',()=>50),6);
assert.equal(routedFlow(state,'line',()=>100),12);
assert.equal(routedFlow(state,'line',()=>0),0);
assert.equal(routedFlow(state,'tank',()=>100),0);
assert.equal(valveFlow(state,'valve',()=>50),6);
assert.equal(sourceOutflow(state,'tank',()=>50),6);
assert.equal(sourceOutflow(state,'line',()=>50),null);
const split={nodes:[...state.nodes,{id:'valve-2',kind:'final'}],edges:[...state.edges,{from:'tank',to:'valve-2',medium:'hydraulic'}]};
assert.equal(sourceOutflow(split,'tank',item=>item.id==='valve'?0:100),6);
const process={id:'p',kind:'process',tag:'TK-2',simulationMode:'variables',variables:[{id:'p1',tag:'P-2',type:'pressure',trendMode:'response',startValue:100,targetValue:500,reliefValue:120,responseSeconds:5,delaySeconds:1.5}]};
const transmitter={id:'t',kind:'instrument',tag:'PT-2',instrumentType:'sensor_transmitter',measurement:'pressure',calibrationInputLow:0,calibrationInputHigh:500,calibrationInputUnit:'kPa',calibrationOutputLow:4,calibrationOutputHigh:20};
const controller={id:'c',kind:'controller',tag:'PIC-2',controlMode:'on_off'};
const outlet={id:'v',kind:'final',tag:'PCV-2'};
const pressureLoop={nodes:[process,transmitter,controller,outlet],edges:[
  {id:'measure',from:'p',to:'t',variableId:'p1',medium:'hydraulic'},
  {id:'signal',from:'t',to:'c',medium:'electrical'},
  {id:'command',from:'c',to:'v',medium:'electrical'},
  {id:'discharge',from:'p',to:'v',medium:'hydraulic'}
]};
assert.equal(analyzeLoops(pressureLoop)[0].ready,true);
assert.deepEqual(new DiagramDiagnostics(pressureLoop).check().map(issue=>issue.code),[]);
console.log('Rutas hidráulicas: fuente, destino, roles y caudal nominal correctos.');
