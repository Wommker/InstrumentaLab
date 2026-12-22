'use strict';
const assert=require('node:assert/strict');
const {migrateReadoutNodes}=require('../web/diagram-migration.js');

const diagram={nodes:[
  {id:'process',kind:'process',tag:'PL-1',variables:[{id:'pressure',tag:'P-1',type:'pressure'}]},
  {id:'old',kind:'variable',tag:'PV-1',variableType:'pressure',processId:'process',processVariableId:'pressure',fixed:false},
  {id:'transmitter',kind:'instrument',tag:'PT-1',instrumentType:'sensor_transmitter',measurement:'pressure'},
  {id:'solo',kind:'variable',tag:'TI-1',variableType:'temperature',fixed:false},
  {id:'fixed',kind:'variable',tag:'FI-1',variableType:'flow',fixed:true,value:12,unit:'m³/h'},
  {id:'switch',kind:'variable',tag:'PSH-1',variableType:'switch_pressure',fixed:false,onThreshold:100,offThreshold:90}
],edges:[
  {id:'tap',from:'process',to:'old',fromSide:'top',toSide:'left',variableId:'pressure',medium:'hydraulic'},
  {id:'wire',from:'old',to:'transmitter',fromSide:'right',toSide:'left',medium:'electrical'}
]};
migrateReadoutNodes(diagram);
assert(!diagram.nodes.some(node=>node.kind==='variable'));
assert(!diagram.nodes.some(node=>node.id==='old'));
assert.deepEqual(diagram.edges,[{id:'wire',from:'process',to:'transmitter',fromSide:'top',toSide:'left',variableId:'pressure',medium:'hydraulic'}]);
assert.equal(diagram.nodes.find(node=>node.id==='solo').instrumentType,'indicator');
assert.equal(diagram.nodes.find(node=>node.id==='fixed').value,12);
assert.equal(diagram.nodes.find(node=>node.id==='switch').instrumentType,'switch');
assert.equal(diagram.nodes.find(node=>node.id==='switch').onThreshold,100);
migrateReadoutNodes(diagram);
assert.equal(diagram.edges.length,1);
const implicit={nodes:[
  {id:'process',kind:'process',variables:[{id:'pressure',type:'pressure'}]},
  {id:'old',kind:'variable',variableType:'pressure',processId:'process',processVariableId:'pressure',fixed:false},
  {id:'pt',kind:'instrument',instrumentType:'transmitter',measurement:'pressure'},
  {id:'display',kind:'variable',variableType:'pressure',processId:'process',processVariableId:'pressure',fixed:false}
],edges:[{id:'old-to-pt',from:'old',to:'pt',toSide:'left',medium:'electrical'}]};
migrateReadoutNodes(implicit);
assert(!implicit.nodes.some(node=>node.id==='old'));
assert.deepEqual(implicit.edges.find(edge=>edge.id==='old-to-pt'),{id:'old-to-pt',from:'process',to:'pt',fromSide:'right',toSide:'left',variableId:'pressure',medium:'hydraulic'});
assert.equal(implicit.nodes.find(node=>node.id==='display').instrumentType,'indicator');
assert.deepEqual(implicit.edges.find(edge=>edge.to==='display'),{id:'readout-source-display',from:'process',to:'display',fromSide:'right',toSide:'left',variableId:'pressure',medium:'hydraulic'});
console.log('Migración: lectura intermedia eliminada y lecturas independientes conservadas como instrumentos.');
