'use strict';
const assert=require('node:assert/strict');
const fixture=require('./pressure_response_cases.json');
const {FirstOrderPressureResponse,FixedStepClock,CurrentController,ValveActuator,ProcessAction}=require('../web/simulation.js');
const {DiagramDiagnostics}=require('../web/flow-diagnostics.js');

function runResponse(){
  const variable={value:fixture.initial,startValue:fixture.initial,targetValue:fixture.target,
    reliefValue:fixture.relieved,responseSeconds:fixture.responseSeconds,delaySeconds:fixture.delaySeconds};
  const model=new FirstOrderPressureResponse(variable);
  let index=0;
  for(const [count,opening] of fixture.openingSegments)for(let j=0;j<count;j++){
    index++;model.advance(fixture.stepSeconds,opening);
    if(fixture.checkpoints[index])assert.ok(Math.abs(variable.value-fixture.checkpoints[index])<1e-9,`Paso ${index}`);
  }
  model.reset();assert.equal(variable.value,100);assert.equal(variable.responseState.time,0);
}
runResponse();

function runClock(chunks){
  const clock=new FixedStepClock(.25,3),steps=[];
  for(const chunk of chunks){clock.advance(chunk,dt=>steps.push(dt));while(clock.pending>=.25-1e-10)clock.advance(0,dt=>steps.push(dt));}
  return {steps,pending:clock.pending};
}
assert.deepEqual(runClock([.1,.2,.7,1.25,1.25]).steps,runClock([3.5]).steps);
assert.equal(runClock([3.5]).steps.length,14);
const delayed=new FixedStepClock(.25,3),processed=[];
assert.equal(delayed.advance(2,dt=>processed.push(dt)),3);
assert.ok(delayed.pending>=1.25);
while(delayed.pending>=.25-1e-10)delayed.advance(0,dt=>processed.push(dt));
assert.equal(processed.length,8);

const pressure={id:'p',type:'pressure',unit:'kPa',source:'manual',trendMode:'response',value:100};
assert.equal(new ProcessAction({id:'line',variables:[pressure]},{processId:'line',variableId:'p',effect:'decrease',rate:50,when:'open'}).apply(100,.25),false);

const invalid={nodes:[
  {id:'line',kind:'process',tag:'PL',variables:[{id:'p',tag:'P',type:'pressure'}]},
  {id:'pt',kind:'instrument',tag:'PT',instrumentType:'transmitter',measurement:'pressure',calibrationInputUnit:'°C',calibrationInputLow:500,calibrationInputHigh:0,calibrationOutputLow:20,calibrationOutputHigh:4},
  {id:'pic',kind:'controller',tag:'PIC',controlMode:'on_off'},
],edges:[{id:'e1',from:'line',to:'pt',medium:'electrical',variableId:'p'}]};
const codes=new DiagramDiagnostics(invalid).check().map(issue=>issue.code);
for(const code of ['incompatible-connection','calibration-range','calibration-unit','no-source'])assert.ok(codes.includes(code),code);

const direct={nodes:[
  {id:'line',kind:'process',tag:'PL',variables:[{id:'p',tag:'P',type:'pressure'},{id:'t',tag:'T',type:'temperature'}]},
  {id:'pt',kind:'instrument',tag:'PT',instrumentType:'transmitter',measurement:'pressure',calibrationInputUnit:'kPa',calibrationInputLow:0,calibrationInputHigh:500,calibrationOutputLow:4,calibrationOutputHigh:20}
],edges:[{id:'tap',from:'line',to:'pt',medium:'hydraulic',variableId:'p'}]};
assert.deepEqual(new DiagramDiagnostics(direct).check(),[],'El instrumento debe poder medir directamente P');
direct.edges[0].variableId='t';
assert.ok(new DiagramDiagnostics(direct).check().some(issue=>issue.code==='incompatible-variable'));
direct.edges[0].variableId='';
assert.ok(new DiagramDiagnostics(direct).check().some(issue=>issue.code==='missing-variable'));

const plcDiagram={nodes:[
  {id:'line',kind:'process',tag:'PL',variables:[{id:'p',tag:'P',type:'pressure'}]},
  {id:'psh',kind:'instrument',tag:'PSH',instrumentType:'switch',measurement:'switch_pressure',switchDirection:'high',onThreshold:350,offThreshold:300,thresholdUnit:'kPa'},
  {id:'pt',kind:'instrument',tag:'PT',instrumentType:'transmitter',measurement:'pressure',calibrationInputUnit:'kPa',calibrationInputLow:0,calibrationInputHigh:500,calibrationOutputLow:4,calibrationOutputHigh:20},
  {id:'plc',kind:'controller',tag:'PLC',controlMode:'plc',plcOutputs:[{targetId:'valve-a',combine:'all',onCurrent:20,offCurrent:4,conditions:[{sourceId:'psh',operator:'on'},{sourceId:'pt',operator:'above',threshold:12}]},{targetId:'valve-b',combine:'any',onCurrent:20,offCurrent:4,conditions:[{sourceId:'psh',operator:'off'}]}]},
  {id:'valve-a',kind:'final',tag:'XV-A'},{id:'valve-b',kind:'final',tag:'XV-B'}
],edges:[
  {id:'p1',from:'line',to:'psh',medium:'hydraulic',variableId:'p'},
  {id:'p2',from:'line',to:'pt',medium:'hydraulic',variableId:'p'},
  {id:'s1',from:'psh',to:'plc',medium:'electrical'},
  {id:'s2',from:'pt',to:'plc',medium:'electrical'},
  {id:'o1',from:'plc',to:'valve-a',medium:'electrical'},
  {id:'o2',from:'plc',to:'valve-b',medium:'electrical'}
]};
assert.deepEqual(new DiagramDiagnostics(plcDiagram).check(),[],'Un PLC puede recibir switch y transmisor y controlar varias válvulas');
plcDiagram.nodes.find(node=>node.id==='plc').plcOutputs[0].conditions[0].sourceId='ausente';
assert.ok(new DiagramDiagnostics(plcDiagram).check().some(issue=>issue.code==='plc-input'));
const levelSwitch={nodes:[{id:'tank',kind:'process',tag:'TK',variables:[{id:'level',tag:'L',type:'level'}]},{id:'ls',kind:'instrument',tag:'LSH',instrumentType:'switch',measurement:'switch_level',switchDirection:'high',onThreshold:80,offThreshold:70,thresholdUnit:'%'}],edges:[{id:'level-tap',from:'tank',to:'ls',medium:'hydraulic',variableId:'level'}]};
assert.deepEqual(new DiagramDiagnostics(levelSwitch).check(),[],'El switch de nivel debe aceptar porcentaje');

// Ensayo de lazo completo: el controlador conmuta y la válvula modifica el equilibrio después de la demora.
const variable={value:100,startValue:100,targetValue:500,reliefValue:120,responseSeconds:5,delaySeconds:1.5};
const model=new FirstOrderPressureResponse(variable);
const controller={controlMode:'on_off',onCurrent:15.2,offCurrent:9.76,activeOutput:20,inactiveOutput:4,active:false};
const trajectory=[];
for(let step=0;step<80;step++){
  const transmitter={value:4+variable.value/500*16,unit:'mA'};
  const output=new CurrentController(controller).evaluate(transmitter);
  const opening=new ValveActuator().position(output).value;
  model.advance(.25,opening);
  trajectory.push({pressure:variable.value,opening});
}
assert.ok(trajectory.some(item=>item.pressure>350&&item.opening===100));
assert.ok(trajectory.some((item,index)=>index>30&&item.pressure<300&&item.opening===100));
assert.ok(trajectory.some((item,index)=>index>55&&item.opening===0));
console.log('Contrato de presión, reloj fijo, diagnósticos y lazo cerrado web: correctos.');
