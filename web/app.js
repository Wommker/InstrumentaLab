(() => {
  'use strict';

  const STORAGE_KEY = 'instrumentalab.flow-diagram.v2';
  const THEME_KEY = 'instrumentalab.theme';
  const canvas = document.querySelector('#canvas');
  const svg = document.querySelector('#connections');
  const viewport = document.querySelector('#viewport');
  const inspector = document.querySelector('#inspector');
  const toastEl = document.querySelector('#toast');
  const {icon} = globalThis.InstrumentaIcons;
  const kinds = {
    process: {label:'Tanque / tubería', icon:'▤', subtitle:'Objeto físico'},
    instrument: {label:'Instrumento', icon:'◉', subtitle:'Sensor, indicador o transmisor'},
    controller: {label:'Controlador', icon:'⌁', subtitle:'Sistema de control'},
    final: {label:'Elemento final', icon:'⌖', subtitle:'Elemento final de control'}
  };
  const mediumLabels = {electrical:'eléctrica', hydraulic:'hidráulica', pneumatic:'neumática', mechanical:'mecánica', wireless:'inalámbrica'};
  for(const [kind,meta] of Object.entries(kinds))meta.icon=icon(kind);
  const unitOptions = {
    pressure:['kPa','Pa','bar','psi'], temperature:['°C','°F','K'], flow:['m³/h','L/min','m³/s'],
    level:['%','m','cm'], current:['mA','A'], percent:['%']
  };
  const {baseMagnitude,convertResult,ValveActuator,VariableTrend,FirstOrderPressureResponse,FixedStepClock,
    CurrentController,ProcessAction,ProcessVariableSource,compatibleMeasurement,SwitchHysteresis} = globalThis.InstrumentaSimulation;
  const {DiagramDiagnostics}=globalThis.InstrumentaFlowDiagnostics;
  const {analyzeLoops,transitionEvents}=globalThis.InstrumentaWorkflow;
  const {createOutput,createCondition,evaluateOutput}=globalThis.InstrumentaPLC;
  const visual=globalThis.InstrumentaVisualState;
  const flowRouting=globalThis.InstrumentaFlowRouting;
  const defaultState = () => {
    const nodes = [
      {id:'pipe-demo',kind:'process',subtype:'Línea de proceso',tag:'PL-101',name:'Línea de proceso',x:60,y:170,
        simulationMode:'variables',pressureUnit:'kPa',startPressure:100,pressure:100,targetPressure:500,
        riseSeconds:10,reliefPressure:120,reliefSeconds:5,fixed:false,capacity:10,fill:0,inflow:0,outflow:0,
        variables:[
          {id:'pipe-pressure-demo',tag:'P-101',type:'pressure',unit:'kPa',source:'manual',trendMode:'response',value:100,startValue:100,targetValue:500,reliefValue:120,responseSeconds:5,delaySeconds:1.5},
          {id:'pipe-temperature-demo',tag:'T-101',type:'temperature',unit:'°C',source:'manual',trendMode:'static',value:28,startValue:28,targetValue:28,durationSeconds:10}
        ]},
      {id:'pt-demo',kind:'instrument',tag:'PT-101',name:'Transmisor de presión',x:615,y:60,instrumentType:'sensor_transmitter',measurement:'pressure',integrated:true,fixed:false,value:4,unit:'mA',calibrationInputLow:0,calibrationInputHigh:500,calibrationInputUnit:'kPa',calibrationOutputLow:4,calibrationOutputHigh:20},
      {id:'pic-demo',kind:'controller',tag:'PIC-101',name:'Controlador 4–20 mA',x:615,y:315,fixed:false,value:4,unit:'mA',controlMode:'on_off',onCurrent:15.2,offCurrent:9.76,activeOutput:20,inactiveOutput:4,active:false,inputLow:4,inputHigh:20,outputLow:4,outputHigh:20},
      {id:'pcv-demo',kind:'final',tag:'PCV-101',name:'Válvula de descarga',x:300,y:330,fixed:false,value:0,unit:'%',processRole:'outlet',processActions:[]}
    ];
    const edges = [
      {id:'e1',from:'pipe-demo',to:'pt-demo',fromSide:'top',toSide:'left',variableId:'pipe-pressure-demo',medium:'hydraulic'},
      {id:'e3',from:'pt-demo',to:'pic-demo',fromSide:'bottom',toSide:'top',medium:'electrical'},
      {id:'e4',from:'pic-demo',to:'pcv-demo',fromSide:'left',toSide:'right',medium:'electrical'},
      {id:'e5',from:'pcv-demo',to:'pipe-demo',fromSide:'left',toSide:'bottom',medium:'mechanical'}
    ];
    return {nodes,edges,elapsedSeconds:0,visualLevel:'animated'};
  };
  let state = loadState();
  const responseChart = new globalThis.InstrumentaResponse.ResponseChart(document.querySelector('#response-panel'), responseSources, comparisonSources);
  let selectedId = null;
  let selectedEdgeId = null;
  let focusedLoopId = null;
  let pendingFrom = null;
  let connectFrom = null;
  let zoom = 1;
  let saveTimer;
  let toastTimer;
  let drag = null;
  let pan = null;
  let recentlyDragged = {id:null,at:0};
  let connectionDrag = null;
  let simulationTimer = null;
  let simulationLastTime = null;
  const simulationClock=new FixedStepClock(.25,40);
  const collapsedVariables = new Set();
  const editHistory={past:[],future:[],current:JSON.stringify(state)};
  const eventState=new Map();
  responseChart.eventFilter=(sourceId,compare)=>{
    const loops=analyzeLoops(state);
    const sourceNodeId=sourceId?.startsWith('process:')?sourceId.split(':')[1]:sourceId?.startsWith('card:')?sourceId.slice(5):null;
    const preferred=compare?(focusedLoopId||selectedId):(sourceNodeId||focusedLoopId||selectedId);
    return loops.find(loop=>loop.process.id===preferred||loop.nodeIds.has(preferred))?.process.id||loops[0]?.process.id||null;
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) return defaultState();
      const normalized=normalizeState(parsed);
      if(JSON.stringify(normalized)!==raw)try{localStorage.setItem(STORAGE_KEY,JSON.stringify(normalized));}catch{/* Keep the migrated diagram in memory. */}
      return normalized;
    } catch { return defaultState(); }
  }
  function defaultVariableSource() { return 'manual'; }
  function makeProcessVariable(process,type='pressure',seed={}) {
    const source=seed.source||defaultVariableSource(process,type);
    const unit=seed.unit||(source==='scenario'?process.pressureUnit||'kPa':source==='fill'?'%':(unitOptions[type]||['%'])[0]);
    let number=1;
    while(process.variables?.some(variable=>variable.tag===`${type[0].toUpperCase()}-${number}`))number++;
    return {id:seed.id||crypto.randomUUID(),tag:seed.tag||`${type[0].toUpperCase()}-${number}`,
      type,unit,source,value:Number(seed.value??0),trendMode:seed.trendMode||'static',
      startValue:Number(seed.startValue??seed.value??0),targetValue:Number(seed.targetValue??seed.value??0),
      durationSeconds:Number(seed.durationSeconds??10),reliefValue:Number(seed.reliefValue??seed.value??0),
      responseSeconds:Number(seed.responseSeconds??5),delaySeconds:Number(seed.delaySeconds??0)};
  }
  function normalizeState(candidate) {
    candidate.visualLevel=candidate.visualLevel==='animated'?'animated':'state';
    for(const controller of candidate.nodes.filter(node=>node.kind==='controller')){
      if(!Array.isArray(controller.plcOutputs))controller.plcOutputs=[];
      for(const output of controller.plcOutputs)if(!Array.isArray(output.conditions))output.conditions=[];
    }
    const processes=new Map(candidate.nodes.filter(node=>node.kind==='process').map(process=>{
      process.variables=Array.isArray(process.variables)?process.variables:[];
      process.simulationMode=process.simulationMode||'volume';
      if(process.simulationMode==='guided_pressure'){
        process.simulationMode='variables';
        for(const variable of process.variables.filter(item=>item.type==='pressure'&&item.source==='scenario')){
          const inUnit=value=>convertResult({value:Number(value),unit:process.pressureUnit||'kPa'},variable.unit||process.pressureUnit||'kPa')?.value??Number(value);
          variable.source='manual';variable.trendMode='rise';
          variable.startValue=inUnit(process.startPressure??100);
          variable.targetValue=inUnit(process.targetPressure??500);
          variable.durationSeconds=Number(process.riseSeconds??10);
          variable.value=inUnit(process.pressure??process.startPressure??100);
        }
      }
      for(const variable of process.variables){
        delete variable.name;
        variable.trendMode=variable.trendMode||'static';
        variable.startValue=Number(variable.startValue??variable.value??0);
        variable.targetValue=Number(variable.targetValue??variable.value??0);
        variable.durationSeconds=Number(variable.durationSeconds??10);
        variable.reliefValue=Number(variable.reliefValue??variable.startValue??0);
        variable.responseSeconds=Number(variable.responseSeconds??5);
        variable.delaySeconds=Number(variable.delaySeconds??0);
      }
      return [process.id,process];
    }));
    for(const node of candidate.nodes.filter(item=>item.kind==='variable'&&item.processId)) {
      const process=processes.get(node.processId);
      if(!process)continue;
      const existing=process.variables.find(variable=>variable.id===node.processVariableId);
      if(existing)continue;
      const type=String(node.variableType||'pressure').replace(/^switch_/,'');
      const created=makeProcessVariable(process,type,{tag:node.tag,unit:node.unit,value:node.value});
      process.variables.push(created);
      node.processVariableId=created.id;
    }
    for(const edge of candidate.edges) {
      const source=processes.get(edge.from);
      const target=candidate.nodes.find(node=>node.id===edge.to);
      if(source&&target?.kind==='variable'&&!edge.variableId)edge.variableId=target.processVariableId;
      if(source&&target?.kind==='instrument'&&!edge.variableId){
        const type=String(target.measurement||'pressure').replace(/^switch_/,'');
        const matching=source.variables.filter(variable=>variable.type===type);
        if(matching.length===1)edge.variableId=matching[0].id;
      }
    }
    for(const controller of candidate.nodes.filter(node=>node.kind==='controller')){
      if(controller.name==='Controlador de presión')controller.name='Controlador 4–20 mA';
      if(controller.controlMode==='translate')controller.controlMode='progressive';
      if(controller.controlMode==='threshold'){
        const edge=candidate.edges.find(item=>item.to===controller.id);
        const source=candidate.nodes.find(node=>node.id===edge?.from);
        const toCurrent=pressure=>{
          const measured=convertResult({value:Number(pressure),unit:controller.thresholdUnit||'kPa'},source?.calibrationInputUnit||'kPa');
          const low=Number(source?.calibrationInputLow??0),high=Number(source?.calibrationInputHigh??500);
          return measured&&high!==low?Number(source?.calibrationOutputLow??4)+(measured.value-low)/(high-low)*(Number(source?.calibrationOutputHigh??20)-Number(source?.calibrationOutputLow??4)):null;
        };
        controller.onCurrent=toCurrent(controller.openThreshold??350)??15.2;
        controller.offCurrent=toCurrent(controller.closeThreshold??180)??9.76;
        controller.activeOutput=controller.highAction==='close'?4:20;
        controller.inactiveOutput=controller.activeOutput===20?4:20;
        controller.controlMode='on_off';
      }
    }
    for(const final of candidate.nodes.filter(node=>node.kind==='final')){
      if(Array.isArray(final.processActions))continue;
      final.processActions=[];
      for(const edge of candidate.edges.filter(item=>item.from===final.id)){
        const process=processes.get(edge.to);
        const variable=process?.variables.find(item=>item.type==='pressure'&&item.trendMode==='rise');
        if(variable){
          const rise=(Number(process.targetPressure??500)-Number(process.startPressure??100))/Math.max(.1,Number(process.riseSeconds??10));
          const relief=(Number(process.targetPressure??500)-Number(process.reliefPressure??120))/Math.max(.1,Number(process.reliefSeconds??5));
          const rate=convertResult({value:Math.max(0,rise+relief),unit:process.pressureUnit||'kPa'},variable.unit||process.pressureUnit||'kPa')?.value??Math.max(0,rise+relief);
          final.processActions.push({id:crypto.randomUUID(),processId:process.id,variableId:variable.id,when:final.processRole==='inlet'?'closed':'open',effect:'decrease',rate});
        }
      }
    }
    // Migra solo el ejemplo original sin modificar: los diagramas del usuario conservan sus modos.
    const demo=candidate.nodes.find(node=>node.id==='pipe-demo');
    const demoPressure=demo?.variables?.find(variable=>variable.id==='pipe-pressure-demo');
    if(demoPressure?.trendMode==='rise'&&Number(demoPressure.startValue)===100&&Number(demoPressure.targetValue)===500&&Number(demoPressure.durationSeconds)===10){
      Object.assign(demoPressure,{trendMode:'response',reliefValue:120,responseSeconds:5,delaySeconds:1.5});
      const valve=candidate.nodes.find(node=>node.id==='pcv-demo');
      if(valve)valve.processActions=(valve.processActions||[]).filter(action=>action.id!=='action-demo');
      const oldPositions={
        'pipe-demo':[95,250,60,170],'pv-demo':[460,72,300,60],
        'pt-demo':[850,100,615,60],'pic-demo':[850,490,615,315],
        'pcv-demo':[460,535,300,330]
      };
      if(candidate.nodes.length===5&&Object.entries(oldPositions).every(([id,[x,y]])=>{
        const node=candidate.nodes.find(item=>item.id===id);return node&&node.x===x&&node.y===y;
      }))for(const [id,[, ,x,y]] of Object.entries(oldPositions))Object.assign(candidate.nodes.find(node=>node.id===id),{x,y});
    }
    return globalThis.InstrumentaDiagramMigration.migrateReadoutNodes(candidate);
  }
  function updateHistoryButtons() {
    document.querySelector('#undo-edit').disabled=!editHistory.past.length;
    document.querySelector('#redo-edit').disabled=!editHistory.future.length;
  }
  function persist(show = false, recordEdit = true) {
    const snapshot=JSON.stringify(state);
    if(snapshot!==editHistory.current){
      if(recordEdit){
        editHistory.past.push(editHistory.current);
        if(editHistory.past.length>50)editHistory.past.shift();
        editHistory.future=[];
      }
      editHistory.current=snapshot;
      updateHistoryButtons();
    }
    document.querySelector('#save-state').textContent = 'Guardando…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        document.querySelector('#save-state').textContent = 'Guardado local';
        document.querySelector('#save-button').innerHTML = '<span>✓</span> Guardado';
        if (show) toast('Diagrama guardado en este navegador.');
      } catch { toast('No se pudo guardar en el almacenamiento local.'); }
    }, 180);
  }
  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2300);
  }
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  }
  function nodeById(id) { return state.nodes.find(node => node.id === id); }
  function edgesIn(id) { return state.edges.filter(edge => edge.to === id); }
  function edgesOut(id) { return state.edges.filter(edge => edge.from === id); }
  function controlledProcesses(final){
    return state.nodes.filter(node=>node.kind==='process'&&flowRouting.valveRoles(state,node.id).some(item=>item.valve.id===final.id));
  }
  function restoreEdit(direction) {
    const source=direction==='undo'?editHistory.past:editHistory.future;
    const target=direction==='undo'?editHistory.future:editHistory.past;
    if(!source.length)return;
    stopSimulation();
    target.push(editHistory.current);
    editHistory.current=source.pop();
    state=JSON.parse(editHistory.current);
    selectedId=null;selectedEdgeId=null;focusedLoopId=null;pendingFrom=null;
    eventState.clear();responseChart.reset();
    render();persist(false,false);updateHistoryButtons();updateSimulateButton();
    toast(direction==='undo'?'Edición deshecha.':'Edición rehecha.');
  }
  document.querySelector('#undo-edit').addEventListener('click',()=>restoreEdit('undo'));
  document.querySelector('#redo-edit').addEventListener('click',()=>restoreEdit('redo'));
  document.addEventListener('keydown',event=>{
    if(!(event.ctrlKey||event.metaKey)||event.altKey||event.key.toLowerCase()!=='z')return;
    if(document.querySelector('dialog[open]')||event.target.closest('input,textarea,select,[contenteditable]'))return;
    event.preventDefault();restoreEdit(event.shiftKey?'redo':'undo');
  });
  function outputChannel(node) { return node ? `${node.tag}.out` : ''; }
  function toM3PerHour(value, unit) {
    if (unit === 'm³/s') return value * 3600;
    if (unit === 'L/min') return value * 0.06;
    return value;
  }
  function translate(value, inputLow, inputHigh, outputLow, outputHigh, inputUnit, outputUnit) {
    if (!value || value.value === undefined) return null;
    const source = baseMagnitude(value.value, value.unit || inputUnit);
    const low = baseMagnitude(inputLow, inputUnit);
    const high = baseMagnitude(inputHigh, inputUnit);
    if (source.dimension !== low.dimension || low.dimension !== high.dimension || !(high.value > low.value) || !(outputHigh > outputLow)) return null;
    const fraction = (source.value - low.value) / (high.value - low.value);
    return {value: outputLow + fraction * (outputHigh - outputLow), unit: outputUnit};
  }
  function processFill(node) { return Math.max(0, Math.min(100, Number(node.fill) || 0)); }
  function processVariableById(process,id) { return process?.variables?.find(variable=>variable.id===id); }
  function plcInputNodes(controller){
    return edgesIn(controller.id).map(edge=>nodeById(edge.from)).filter(node=>node?.kind==='instrument'&&(node.instrumentType==='switch'||['transmitter','sensor_transmitter'].includes(node.instrumentType)));
  }
  function syncPlcOutputs(controller){
    if(controller.controlMode!=='plc')return;
    controller.plcOutputs=Array.isArray(controller.plcOutputs)?controller.plcOutputs:[];
    const input=plcInputNodes(controller)[0];
    for(const edge of edgesOut(controller.id)){
      if(nodeById(edge.to)?.kind!=='final'||controller.plcOutputs.some(output=>output.targetId===edge.to))continue;
      const output=createOutput(edge.to,input?.id);
      if(input?.instrumentType==='switch')output.conditions[0].operator='on';
      controller.plcOutputs.push(output);
    }
  }
  function plcOutput(controller,targetId,seen=new Set()){
    if(controller.fixed){
      const fixed=convertResult({value:Number(controller.value),unit:controller.unit||'mA'},'mA');
      return fixed?{...fixed,active:fixed.value>=12}:null;
    }
    const output=(controller.plcOutputs||[]).find(item=>item.targetId===targetId);
    if(!output)return null;
    const ancestry=new Set(seen);ancestry.add(controller.id);
    return evaluateOutput(output,sourceId=>{
      if(!edgesIn(controller.id).some(edge=>edge.from===sourceId))return null;
      return valueOf(nodeById(sourceId),new Set(ancestry));
    });
  }
  function plcOutputCount(controller){
    const targets=edgesOut(controller.id).map(edge=>nodeById(edge.to)).filter(node=>node?.kind==='final');
    return {total:targets.length,active:targets.filter(target=>plcOutput(controller,target.id)?.active).length};
  }

  function valueOf(node, seen = new Set()) {
    if (!node || seen.has(node.id)) return null;
    seen.add(node.id);
    if (node.fixed) {
      if (node.kind === 'process') return node.simulationMode==='volume'
        ? {value:processFill(node),unit:'%'} : {value:(node.variables||[]).length,unit:'variables'};
      if (isSwitch(node)) return {on: Boolean(node.switchOn), unit:'ON/OFF'};
      const fixed={value:Number(node.value) || 0,unit:node.unit || '%'};
      if(node.kind==='instrument'&&['transmitter','sensor_transmitter'].includes(node.instrumentType)) {
        const current=convertResult(fixed,'mA');
        const low=Number(node.calibrationOutputLow??4),high=Number(node.calibrationOutputHigh??20);
        if(current&&high!==low)fixed.engineering={
          value:Number(node.calibrationInputLow??0)+(current.value-low)/(high-low)*(Number(node.calibrationInputHigh??100)-Number(node.calibrationInputLow??0)),
          unit:node.calibrationInputUnit||(unitOptions[magnitudeType(node)]||['%'])[0]
        };
      }
      return fixed;
    }
    if (node.kind === 'process') return node.simulationMode === 'volume'
      ? {value:processFill(node),unit:'%'} : {value:(node.variables||[]).length,unit:'variables'};
    if (node.kind === 'instrument') {
      const incomingEdge=edgesIn(node.id)[0];
      const source=nodeById(incomingEdge?.from);
      let incoming=null;
      if(source?.kind==='process') {
        const bound=processVariableById(source,incomingEdge.variableId);
        if(bound?.type===magnitudeType(node))incoming=new ProcessVariableSource(source,bound).read();
      } else if(source) incoming=valueOf(source,seen);
      if(incoming?.value!==undefined&&!compatibleMeasurement(node.measurement,incoming))return null;
      if(isSwitch(node)){
        if(incoming?.on!==undefined)return incoming;
        return new SwitchHysteresis(node).evaluate(incoming);
      }
      if(incoming?.on!==undefined)return null;
      if (incoming?.value === undefined) return incoming;
      if (node.instrumentType === 'transmitter' || node.instrumentType === 'sensor_transmitter') {
        const translated = translate(incoming, Number(node.calibrationInputLow ?? 0), Number(node.calibrationInputHigh ?? 100),
          Number(node.calibrationOutputLow ?? 4), Number(node.calibrationOutputHigh ?? 20),
          node.calibrationInputUnit || incoming.unit || node.measurement, 'mA');
        if (translated) translated.engineering = {value:incoming.value,unit:incoming.unit};
        return translated;
      }
      return convertResult(incoming,node.unit) || incoming;
    }
    if (node.kind === 'controller') {
      if(node.controlMode==='plc'){
        const first=edgesOut(node.id).find(edge=>nodeById(edge.to)?.kind==='final');
        return first?plcOutput(node,first.to,seen):null;
      }
      const source = edgesIn(node.id).map(edge => nodeById(edge.from)).find(Boolean);
      const incoming = source ? valueOf(source, seen) : null;
      if (incoming?.value === undefined) return null;
      return new CurrentController(node).evaluate(incoming);
    }
    if (node.kind === 'final') {
      const source = edgesIn(node.id).map(edge => nodeById(edge.from)).find(item=>item?.kind==='controller');
      const incoming = source?.kind==='controller'&&source.controlMode==='plc'&&!source.fixed
        ? plcOutput(source,node.id,seen):source?valueOf(source,seen):null;
      return new ValveActuator().position(incoming);
    }
    return null;
  }

  function responseSources() {
    const processSignals=state.nodes.filter(node=>node.kind==='process').flatMap(process=>
      (process.variables||[]).map(variable=>({
        id:`process:${process.id}:${variable.id}`,
        label:`${variable.tag} · ${process.tag} · ${typeLabel(variable.type)}`,
        unit:variable.unit,
        target:['rise','fall'].includes(variable.trendMode)&&variable.source==='manual'?Number(variable.targetValue):null,
        read:()=>new ProcessVariableSource(process,variable).read()
      })));
    const cardSignals=state.nodes.filter(node=>node.kind!=='process').map(node=>({
      id:`card:${node.id}`,
      label:`${node.tag} · ${node.kind==='final'?'Apertura':node.kind==='controller'?'Salida':node.kind==='instrument'?'Instrumento':'Lectura'}`,
      unit:isSwitch(node)?'ON/OFF':node.unit||'%',
      binary:isSwitch(node),
      read:()=>valueOf(node)
    }));
    const plcSignals=state.nodes.filter(node=>node.kind==='controller'&&node.controlMode==='plc').flatMap(controller=>
      edgesOut(controller.id).filter(edge=>nodeById(edge.to)?.kind==='final').map(edge=>({
        id:`plc:${controller.id}:${edge.to}`,
        label:`${controller.tag} → ${nodeById(edge.to).tag} · orden`,unit:'mA',
        read:()=>plcOutput(controller,edge.to)
      })));
    return [...processSignals,...cardSignals,...plcSignals];
  }
  function comparisonSources() {
    const all=responseSources();
    const loops=analyzeLoops(state).filter(loop=>loop.processVariable);
    const loop=loops.find(item=>item.process.id===focusedLoopId)||loops.find(item=>item.nodeIds.has(selectedId))||loops[0];
    if(!loop)return [];
    const pick=(id,label)=>{const source=all.find(item=>item.id===id);return source?{...source,label}:null;};
    const processSource=pick(`process:${loop.process.id}:${loop.processVariable.id}`,`${typeLabel(loop.processVariable.type)} · ${loop.processVariable.tag}`);
    if(processSource)processSource.scaleMax=Math.max(Number(loop.processVariable.targetValue)||0,Number(loop.processVariable.reliefValue)||0,Number(loop.processVariable.startValue)||0);
    return [processSource,
      pick(`card:${loop.transmitter?.id}`,`Transmisor · ${loop.transmitter?.tag||'—'}`),
      pick(`card:${loop.controller?.id}`,`Controlador · ${loop.controller?.tag||'—'}`),
      pick(`card:${loop.valve?.id}`,`Válvula · ${loop.valve?.tag||'—'}`)].filter(Boolean);
  }
  function processControlInputs(process) {
    const result={inletOpening:100,outletOpening:0,inletConnected:false,outletConnected:false};
    for(const {valve:actuator,role} of flowRouting.valveRoles(state,process.id)) {
      const position=valueOf(actuator);
      if(!position || !Number.isFinite(position.value))continue;
      const opening=Math.max(0,Math.min(100,Number(position.value)));
      if(role==='inlet') {
        result.inletConnected=true;
        result.inletOpening=Math.min(result.inletOpening,opening);
      } else {
        result.outletConnected=true;
        result.outletOpening=Math.max(result.outletOpening,opening);
      }
    }
    return result;
  }
  function isSwitch(node) { return node.instrumentType==='switch' || node.measurement?.startsWith('switch_'); }
  function magnitudeType(node) {
    const value = node.measurement || 'pressure';
    return value.replace('switch_','');
  }
  function formatValue(result, digits = 1) {
    if (!result) return '—';
    if (result.on !== undefined) return result.on ? 'ON' : 'OFF';
    return `${Number(result.value).toFixed(digits)} ${result.unit || ''}`.trim();
  }
  function descriptor(node) {
    if (node.kind === 'process') {
      const action=processControlInputs(node);
      const control=action.inletConnected?`entrada ${action.inletOpening.toFixed(0)} %`:action.outletConnected?`salida ${action.outletOpening.toFixed(0)} %`:'';
      return node.simulationMode === 'volume'
        ? `${node.subtype} · ${Number(node.capacity).toFixed(1)} m³${control?` · ${control}`:''}`
        : `${node.subtype} · ${(node.variables||[]).some(variable=>variable.trendMode==='response')?'respuesta gradual de presión':'tendencias de prueba'}${control?` · ${control}`:''}`;
    }
    if (node.kind === 'instrument') return `${({sensor:'Sensor',indicator:'Indicador',transmitter:'Transmisor',sensor_transmitter:'Sensor + transmisor',switch:'Switch'})[node.instrumentType]||'Instrumento'} · ${typeLabel(node.measurement)}`;
    if (node.kind === 'controller') {
      if(node.fixed)return 'Salida de prueba constante';
      if(node.controlMode==='plc'){
        const count=plcOutputCount(node);
        return `PLC · ${count.active}/${count.total} salidas activas`;
      }
      return node.controlMode === 'on_off' ? 'Decisión ON/OFF desde mA' : 'Escalado de corriente mA → mA';
    }
    const processes=controlledProcesses(node);
    const dynamic=processes.some(process=>process.variables?.some(variable=>variable.trendMode==='response'));
    const links=flowRouting.fluidLinks(state,node.id);
    const role=links.sources.length&&links.destinations.length?'transfer':links.sources.length?'outlet':links.destinations.length?'inlet':node.processRole||'outlet';
    const position=role==='transfer'?'Transferencia':role==='inlet'?'Entrada':'Descarga';
    return dynamic?`${position} · presión gradual`:`${position} · ${(node.processActions||[]).length} acciones`;
  }
  function currentValue(node) {
    return valueOf(node);
  }
  function typeLabel(type) {
    return ({pressure:'Presión',temperature:'Temperatura',flow:'Caudal',level:'Nivel'})[String(type||'').replace(/^switch_/,'')]||'Variable';
  }
  function visualStyles(node){
    if(node.kind==='process')return node.subtype==='Línea de proceso'?[['classic','Tubería recta'],['alternate','Tubería con codo']]:[['classic','Tanque vertical'],['alternate','Tanque horizontal']];
    if(node.kind==='instrument')return node.instrumentType==='switch'?[['classic','Contacto rectangular'],['alternate','Contacto circular']]:[['classic','Carátula circular'],['alternate','Indicador digital']];
    if(node.kind==='controller')return node.controlMode==='plc'?[['classic','PLC de gabinete'],['alternate','PLC compacto']]:[['classic','Panel de control'],['alternate','Módulo compacto']];
    return [['classic','Válvula de compuerta'],['alternate','Válvula de globo']];
  }
  function diagramSymbol(node) {
    const start='<svg class="diagram-symbol" viewBox="0 0 96 72" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    const end='</svg>';
    if(node.kind==='process'&&node.subtype==='Línea de proceso'&&node.visualStyle==='alternate')
      return `${start}<path d="M6 48h31V22h50" class="pid-light-fill" stroke-width="15"/><rect x="6" y="41" width="31" height="14" class="pid-line-fill"/><rect x="30" y="22" width="14" height="33" class="pid-liquid-level"/><path d="M6 48h31V22h50" class="pid-flow-stream" stroke-width="4"/><path d="M6 48h31V22h50"/><path d="m13 43 7 5-7 5m61-36 7 5-7 5"/>${end}`;
    if(node.kind==='process'&&node.subtype==='Línea de proceso')
      return `${start}<path d="M26 21h44v30H26z" class="pid-light-fill"/><rect x="27" y="22" width="42" height="28" class="pid-line-fill"/><path d="M4 36h22m44 0h22M26 21v30m44-30v30M26 21h44v30H26z"/><path d="M28 36h40" class="pid-flow-stream"/><path d="M38 29l9 7-9 7m16-14 9 7-9 7"/><path d="M8 31l7 5-7 5m76-10 7 5-7 5"/>${end}`;
    if(node.kind==='process'&&node.visualStyle==='alternate')
      return `${start}<rect x="13" y="22" width="70" height="31" rx="15" class="pid-vessel"/><rect x="14" y="23" width="68" height="29" rx="14" class="pid-line-fill"/><path d="M13 36H3m80 0h10M24 53v8m48-8v8M13 37h70"/><path d="M24 31l7 5-7 5m32-10 7 5-7 5" class="pid-flow-stream"/>${end}`;
    if(node.kind==='process')
      return `${start}<path d="M35 8Q48 3 61 8V62Q48 67 35 62Z" class="pid-vessel"/><path d="M36 10V62H60V10Z" class="pid-liquid-level"/><path d="M35 10Q48 14 61 10M35 46Q48 49 61 46"/><path d="M7 29h28m26 22h28M20 24l8 5-8 5m58 12 8 5-8 5"/><path d="M48 7V2m0 64v4"/>${end}`;
    if(node.kind==='instrument') {
      if(node.instrumentType==='switch'&&node.visualStyle==='alternate')return `${start}<circle cx="48" cy="36" r="24" class="pid-gauge"/><circle cx="35" cy="38" r="3"/><circle cx="62" cy="38" r="3"/><path d="M38 38L62 24" class="pid-switch-blade"/><path d="M48 60v9"/>${end}`;
      if(node.instrumentType==='switch')return `${start}<rect x="20" y="18" width="56" height="38" rx="2" class="pid-gauge"/><circle cx="33" cy="39" r="3"/><circle cx="64" cy="39" r="3"/><path d="M36 39L64 25" class="pid-switch-blade"/><path d="M48 56v11m-7 0h14"/>${end}`;
      if(node.visualStyle==='alternate')return `${start}<rect x="17" y="15" width="62" height="39" rx="3" class="pid-display"/><rect x="24" y="23" width="48" height="21" rx="2"/><path d="M36 54v11m24-11v11M28 65h40"/><text x="48" y="38" text-anchor="middle" stroke="none" fill="currentColor" font-size="12" font-weight="700">PV</text>${end}`;
      const output=['transmitter','sensor_transmitter'].includes(node.instrumentType)?'<path d="M74 32h17m-6-5 6 5-6 5"/>':'';
      return `${start}<circle cx="46" cy="32" r="25" class="pid-gauge"/><path d="M27 43l4-3m-1-21 4 4m12-10v5m15 1-4 4m9 20-4-3"/><path d="M46 32V13" class="pid-needle"/><circle cx="46" cy="32" r="2.5" class="pid-dot"/><path d="M46 57v11M40 68h12"/>${output}${end}`;
    }
    if(node.kind==='controller'&&node.controlMode==='plc'&&node.visualStyle==='alternate')
      return `${start}<rect x="8" y="17" width="80" height="39" rx="2" class="pid-controller"/><path d="M20 17v39m56-39v39M30 28h34m-34 14h34"/><circle cx="20" cy="28" r="3" class="pid-plc-led"/><circle cx="20" cy="43" r="3" class="pid-plc-led"/><text x="48" y="38" text-anchor="middle" stroke="none" fill="currentColor" font-size="10" font-weight="700">PLC</text>${end}`;
    if(node.kind==='controller'&&node.controlMode==='plc')
      return `${start}<rect x="13" y="9" width="70" height="54" rx="2" class="pid-controller"/><path d="M23 18h50M23 54h50M33 18v36M63 18v36"/><circle cx="23" cy="29" r="3" class="pid-plc-led"/><circle cx="23" cy="43" r="3" class="pid-plc-led"/><path d="M40 29h14m-14 14h14M69 29h4m-4 14h4"/><text x="47" y="38" text-anchor="middle" stroke="none" fill="currentColor" font-size="10" font-weight="700">PLC</text>${end}`;
    if(node.kind==='controller'&&node.visualStyle==='alternate')
      return `${start}<rect x="15" y="17" width="66" height="40" rx="2" class="pid-controller"/><rect x="24" y="25" width="29" height="16" rx="1" class="pid-display"/><path d="M60 27h13m-13 7h13m-13 7h13M25 48h47"/>${end}`;
    if(node.kind==='controller')
      return `${start}<rect x="16" y="6" width="64" height="57" rx="2" class="pid-controller"/><path d="M23 47h49M23 53h49"/><path d="M27 15h18v19H27zM31 29l7-10 4 6"/><path d="M54 16v27m9-27v27m9-27v27"/><circle cx="54" cy="28" r="3" class="pid-knob"/><circle cx="63" cy="36" r="3" class="pid-knob"/><circle cx="72" cy="24" r="3" class="pid-knob"/>${end}`;
    if(node.visualStyle==='alternate')return `${start}<path d="M4 36h18m52 0h18M22 24Q48 5 74 24L66 48H30Z" class="pid-valve"/><path d="M23 36h50"/><g class="pid-valve-gate"><path d="M35 36h26"/></g><g class="pid-valve-stem"><path d="M48 35V12m-12 0h24"/></g>${end}`;
    return `${start}<path d="M4 36h18m52 0h18M22 23l26 13-26 13V23Zm52 0L48 36l26 13V23Z" class="pid-valve"/><g class="pid-valve-gate"><path d="M38 36h20"/></g><g class="pid-valve-stem"><path d="M48 36V12m-12 0h24M48 12V5"/></g>${end}`;
  }

  document.querySelectorAll('.library-item[data-create] .library-icon').forEach(symbol=>{
    const kind=symbol.closest('[data-create]').dataset.create;
    symbol.innerHTML=diagramSymbol({kind:kind==='plc'?'controller':kind,controlMode:kind==='plc'?'plc':undefined,subtype:'Tanque'});
  });

  function render(preserveInspector=false) {
    document.body.dataset.visualLevel=state.visualLevel==='animated'?'animated':'state';
    syncVisualModeButton();
    const issues=new DiagramDiagnostics(state).check();
    const loops=analyzeLoops(state,issues);
    const badNodes=new Set(issues.map(issue=>issue.nodeId));
    const focused=loops.find(loop=>loop.process.id===focusedLoopId);
    canvas.classList.toggle('loop-focused',Boolean(focused));
    canvas.style.height=`${Math.max(1080,...state.nodes.map(node=>Number(node.y||0)+260))}px`;
    canvas.style.width=`${Math.max(1800,...state.nodes.map(node=>Number(node.x||0)+300))}px`;
    canvas.querySelectorAll('.node').forEach(el => el.remove());
    document.querySelector('#canvas-hint').classList.toggle('visible', state.nodes.length === 0);
    for (const node of state.nodes) {
      const meta = kinds[node.kind];
      const value = currentValue(node);
      const unitText = node.kind==='process'&&node.simulationMode!=='volume'||value?.on !== undefined ? '' : (value?.unit ? `<small>${escapeHtml(value.unit)}</small>` : '');
      const textValue = node.kind==='process'&&node.simulationMode!=='volume'?`${(node.variables||[]).length} variables`:value?.on !== undefined ? (value.on ? 'ON' : 'OFF') : (value ? Number(value.value).toFixed(1) : (node.kind === 'controller' ? 'Sin señal' : 'Sin lectura'));
      const element = document.createElement('article');
      element.className = `node ${node.kind}${node.kind==='process'&&node.simulationMode==='variables'?' variables-mode':''}${node.kind==='process'&&node.simulationMode==='volume'?' volume-mode':''}${selectedId === node.id ? ' selected' : ''}${badNodes.has(node.id)?' has-diagnostic':''}${focused?.nodeIds.has(node.id)?' in-loop':''}`;
      element.dataset.id = node.id;
      element.title = `${node.tag} · ${node.name} · ${descriptor(node)}`;
      element.style.left = `${node.x}px`;
      element.style.top = `${node.y}px`;
      element.innerHTML = `<div class="node-header"><span class="node-icon">${diagramSymbol(node)}</span><span class="node-title"><strong>${escapeHtml(node.tag)}</strong><small>${escapeHtml(node.name)}</small></span>${badNodes.has(node.id)?'<span class="node-warning" title="Revisar diagnósticos">!</span>':''}<button class="node-more" title="Editar propiedades" aria-label="Editar ${escapeHtml(node.tag)}">···</button></div><div class="node-body"><div class="node-value">${escapeHtml(textValue)} ${unitText}</div><div class="node-state-readout"></div>${node.fixed?'<span class="test-badge">PRUEBA</span>':''}</div><div class="port-row">${['top','right','bottom','left'].map(side=>`<button class="port ${side}${pendingFrom?.id===node.id&&pendingFrom.side===side?' pending':''}" title="Conectar desde ${side}" aria-label="Conector ${side}" data-side="${side}"></button>`).join('')}</div>`;
      element.addEventListener('click', event => {
        if (event.target.closest('.port')) return;
        if (recentlyDragged.id===node.id&&performance.now()-recentlyDragged.at<250)return;
        selectNode(node.id);
      });
      element.querySelector('.node-more').addEventListener('click', event => { event.stopPropagation(); selectNode(node.id); });
      element.querySelectorAll('.port').forEach(port => port.addEventListener('pointerdown', event => {
        event.stopPropagation();
        startConnection(event, node.id,port.dataset.side);
      }));
      element.querySelector('.node-header').addEventListener('pointerdown', event => startDrag(event,node.id,element));
      canvas.append(element);
    }
    drawEdges(issues);
    updateVisualStates();
    renderDiagnostics(issues);
    renderLoopGuide(loops);
    document.querySelector('#node-count').textContent = state.nodes.length;
    document.querySelector('#connection-count').textContent = `${state.edges.length} conexión${state.edges.length === 1 ? '' : 'es'}`;
    document.querySelector('#status-message').textContent = state.nodes.length ? `${state.nodes.length} objetos en el diagrama` : 'Diagrama listo';
    if (selectedId && nodeById(selectedId)) {
      if(!preserveInspector)renderInspector(nodeById(selectedId));
    }
    else if(selectedEdgeId&&state.edges.some(edge=>edge.id===selectedEdgeId))showEdgeInspector(state.edges.find(edge=>edge.id===selectedEdgeId));
    else { selectedId = null;selectedEdgeId=null; inspectorPage='home'; showEmptyInspector(); }
    responseChart.record(state.elapsedSeconds||0);
    responseChart.setRunning(Boolean(simulationTimer));
  }
  function loopRouteText(loop){
    if(!loop.valve)return '';
    if(state.edges.some(edge=>edge.from===loop.process.id&&edge.to===loop.valve.id&&edge.medium==='hydraulic'))return 'Fluido: sale del equipo → válvula.';
    if(state.edges.some(edge=>edge.from===loop.valve.id&&edge.to===loop.process.id&&edge.medium==='hydraulic'))return 'Fluido: válvula → entra al equipo.';
    return `Acción mecánica: la válvula regula la ${loop.valve.processRole==='inlet'?'entrada':'salida'} del equipo.`;
  }
  function renderLoopGuide(loops) {
    const toggle=document.querySelector('#loop-guide-toggle');
    const ready=loops.filter(loop=>loop.ready).length;
    toggle.textContent=loops.length?`${simulationTimer?'Simulando':'Lazos'} · ${ready}/${loops.length} listos`:'Lazos · empieza aquí';
    const panel=document.querySelector('#loop-guide-panel');
    panel.style.top=`${document.querySelector('.workspace-bar').offsetTop+document.querySelector('.workspace-bar').offsetHeight+2}px`;
    panel.innerHTML=`<div class="loop-guide-heading"><strong>Mis lazos</strong><button type="button" data-show-all>Mostrar todos</button></div>${loops.length?loops.map(loop=>`<div class="loop-guide-item"><div class="loop-guide-item-head"><strong>${escapeHtml(loop.name)}</strong><span class="loop-state ${loop.ready?'ready':''}">${loop.ready?(simulationTimer?'Simulando':'Listo'):`Incompleto · ${loop.steps.filter(step=>!step.done).length+loop.issues.length}`}</span></div><div class="loop-chain" aria-label="Cadena del lazo">${[['Equipo',loop.process?.tag],['Mide',loop.transmitter?.tag||loop.sensor?.tag],['Decide',loop.controller?.tag],['Actúa',loop.valve?.tag]].map(([label,tag])=>`<span><small>${label}</small>${escapeHtml(tag||'Pendiente')}</span>`).join('')}</div>${loop.valve?`<p class="loop-fluid-note">${escapeHtml(loopRouteText(loop))}</p>`:''}${loop.next?`<p>Próximo paso: ${escapeHtml(loop.next.text)}</p><button class="loop-guide-step" type="button" data-guide-target="${escapeHtml(loop.next.nodeId)}" data-guide-page="${escapeHtml(loop.next.page)}">Ir a resolver →</button>`:'<p>Cadena completa. Simula y observa la respuesta.</p>'}<details class="loop-guide-checklist"><summary>Ver recorrido del lazo</summary><ol>${loop.steps.map(step=>`<li class="${step.done?'complete':''}">${step.done?'✓':'○'} ${escapeHtml(step.text)}</li>`).join('')}</ol>${loop.issues.length?`<p>${loop.issues.length} diagnóstico(s) por corregir</p>`:''}</details><div class="loop-guide-actions"><button type="button" data-focus-loop="${escapeHtml(loop.process.id)}">Ver lazo</button></div></div>`).join(''):'<p class="loop-guide-empty">Crea un lazo de presión o añade símbolos al diagrama.</p>'}<div class="loop-guide-actions"><button type="button" data-create-loop>＋ Crear lazo de presión</button></div>`;
    panel.querySelector('[data-show-all]').addEventListener('click',()=>{focusedLoopId=null;closeLoopGuide();render();fitCanvas();});
    panel.querySelector('[data-create-loop]').addEventListener('click',()=>document.querySelector('#new-loop-button').click());
    panel.querySelectorAll('[data-guide-target]').forEach(button=>button.addEventListener('click',()=>{
      const node=nodeById(button.dataset.guideTarget);
      if(!node)return;
      closeLoopGuide();
      inspectorPage=button.dataset.guidePage||'parameters';
      updateFocusedLoopForNode(node.id);
      selectedId=node.id;selectedEdgeId=null;globalThis.InstrumentaPanels.expand('inspector');
      render();viewport.scrollTo({left:Math.max(0,node.x*zoom-viewport.clientWidth/2),top:Math.max(0,node.y*zoom-viewport.clientHeight/2),behavior:'smooth'});
    }));
    panel.querySelectorAll('[data-focus-loop]').forEach(button=>button.addEventListener('click',()=>{
      focusedLoopId=button.dataset.focusLoop;
      const loop=loops.find(item=>item.process.id===focusedLoopId);
      closeLoopGuide();
      selectedId=loop.process.id;selectedEdgeId=null;
      render();fitCanvas([...loop.nodeIds].map(nodeById).filter(Boolean));
    }));
  }
  function closeLoopGuide(){
    document.querySelector('#loop-guide-panel').hidden=true;
    document.querySelector('#loop-guide-toggle').setAttribute('aria-expanded','false');
  }
  document.querySelector('#loop-guide-toggle').addEventListener('click',()=>{
    const panel=document.querySelector('#loop-guide-panel');
    panel.hidden=!panel.hidden;
    document.querySelector('#loop-guide-toggle').setAttribute('aria-expanded',String(!panel.hidden));
  });
  function renderDiagnostics(issues) {
    const panel=document.querySelector('#diagnostics-panel');
    panel.hidden=!issues.length;
    if(!issues.length)return;
    const toggle=document.querySelector('#diagnostics-toggle');
    toggle.textContent=`⚠ ${issues.length} diagnóstico${issues.length===1?'':'s'} · Ver detalles`;
    const list=document.querySelector('#diagnostics-list');
    list.replaceChildren(...issues.map(issue=>{
      const button=document.createElement('button');
      button.type='button';button.className='diagnostic-item';button.textContent=`⚠ ${issue.message}`;
      button.addEventListener('click',()=>{
        if(issue.nodeId){selectNode(issue.nodeId);const node=nodeById(issue.nodeId);if(node)viewport.scrollTo({left:Math.max(0,node.x*zoom-viewport.clientWidth/2),top:Math.max(0,node.y*zoom-viewport.clientHeight/2),behavior:'smooth'});}
      });
      return button;
    }));
  }
  document.querySelector('#diagnostics-toggle').addEventListener('click',event=>{
    const list=document.querySelector('#diagnostics-list');list.hidden=!list.hidden;
    event.currentTarget.setAttribute('aria-expanded',String(!list.hidden));
  });
  function portAnchor(node,side) {
    const element=Array.from(canvas.querySelectorAll('.node')).find(card=>card.dataset.id===node.id);
    const width=element?.offsetWidth||240,height=element?.offsetHeight||175;
    const points={top:[width/2,0,0,-1],right:[width,height/2,1,0],bottom:[width/2,height,0,1],left:[0,height/2,-1,0]};
    const [x,y,nx,ny]=points[side]||points.right;
    return {x:node.x+x,y:node.y+y,nx,ny};
  }
  function edgeSides(edge,from,to) {
    if(edge.fromSide&&edge.toSide)return [edge.fromSide,edge.toSide];
    const dx=(to.x+120)-(from.x+120),dy=(to.y+85)-(from.y+85);
    return Math.abs(dx)>=Math.abs(dy)
      ? [dx>=0?'right':'left',dx>=0?'left':'right']
      : [dy>=0?'bottom':'top',dy>=0?'top':'bottom'];
  }
  function orthogonalPath(start,end) {
    const distance=Math.hypot(end.x-start.x,end.y-start.y);
    const stub=Math.min(28,Math.max(12,distance/5));
    const first={x:start.x+start.nx*stub,y:start.y+start.ny*stub};
    const last={x:end.x+end.nx*stub,y:end.y+end.ny*stub};
    const points=[{x:start.x,y:start.y},first];
    if(Math.abs(first.x-last.x)>1&&Math.abs(first.y-last.y)>1) {
      if(start.nx&&end.nx) {
        const middle=(first.x+last.x)/2;
        points.push({x:middle,y:first.y},{x:middle,y:last.y});
      } else if(start.ny&&end.ny) {
        const middle=(first.y+last.y)/2;
        points.push({x:first.x,y:middle},{x:last.x,y:middle});
      } else if(start.nx) points.push({x:last.x,y:first.y});
      else points.push({x:first.x,y:last.y});
    }
    points.push(last,{x:end.x,y:end.y});
    const distinct=points.filter((point,index)=>!index||point.x!==points[index-1].x||point.y!==points[index-1].y);
    const segments=distinct.slice(1).map((point,index)=>({from:distinct[index],to:point,length:Math.hypot(point.x-distinct[index].x,point.y-distinct[index].y)}));
    const longest=segments.reduce((best,segment)=>segment.length>best.length?segment:best,segments[0]);
    return {d:distinct.map((point,index)=>`${index?'L':'M'} ${point.x} ${point.y}`).join(' '),labelX:(longest.from.x+longest.to.x)/2+(longest.from.x===longest.to.x?9:0),labelY:(longest.from.y+longest.to.y)/2-(longest.from.y===longest.to.y?0:8)};
  }
  function drawEdges(issues=new DiagramDiagnostics(state).check()) {
    const colors={hydraulic:'#4c85ae',electrical:'#8fc4d2',pneumatic:'#af8b50',mechanical:'#788ca3',wireless:'#5caa9d',invalid:'#cf4652'};
    svg.innerHTML=`<defs>${Object.entries(colors).map(([name,color])=>`<marker id="arrow-${name}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="${color}"/></marker>`).join('')}</defs>`;
    const invalid=new Set(issues.map(issue=>issue.edgeId));
    for (const edge of state.edges) {
      const from = nodeById(edge.from), to = nodeById(edge.to);
      if (!from || !to) continue;
      const [fromSide,toSide]=edgeSides(edge,from,to);
      const start=portAnchor(from,fromSide),end=portAnchor(to,toSide);
      const route=orthogonalPath(start,end);
      const hit=document.createElementNS('http://www.w3.org/2000/svg','path');
      hit.setAttribute('d',route.d);hit.setAttribute('class','edge-hit');hit.setAttribute('data-edge',edge.id);
      hit.addEventListener('click',()=>selectEdge(edge.id));svg.append(hit);
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d',route.d);path.setAttribute('class',`edge ${edge.medium}${invalid.has(edge.id)?' invalid':''}${selectedEdgeId===edge.id?' selected-edge':''}`);path.setAttribute('marker-end',`url(#arrow-${invalid.has(edge.id)?'invalid':colors[edge.medium]?edge.medium:'invalid'})`);path.setAttribute('data-edge',edge.id);
      path.addEventListener('click',()=>selectEdge(edge.id));
      svg.append(path);
      const fluidEdge=edge.medium==='hydraulic'&&(from.kind==='process'&&to.kind==='final'||from.kind==='final'&&to.kind==='process');
      const signal=fluidEdge?'fluido':from.kind==='process'?processVariableById(from,edge.variableId)?.tag||'sin variable':from.kind==='final'?'apertura':from.kind==='controller'?'4–20 mA':from.kind==='instrument'?(['transmitter','sensor_transmitter'].includes(from.instrumentType)?'4–20 mA':from.instrumentType==='switch'?'ON/OFF':from.unit||typeLabel(from.measurement)):'';
      const fullLabel=`${mediumLabels[edge.medium]||edge.medium} · ${signal} →`;
      const title=document.createElementNS('http://www.w3.org/2000/svg','title');title.textContent=fullLabel;path.append(title);
      const label=document.createElementNS('http://www.w3.org/2000/svg','text');
      label.setAttribute('x',route.labelX);label.setAttribute('y',route.labelY);label.setAttribute('text-anchor','middle');label.setAttribute('class','edge-label');
      label.setAttribute('data-edge',edge.id);
      label.textContent=signal;
      label.addEventListener('click',()=>selectEdge(edge.id));svg.append(label);
    }
    if (connectionDrag) {
      const from = nodeById(connectionDrag.from);
      if (from) {
        const rect = canvas.getBoundingClientRect();
        const start=portAnchor(from,connectionDrag.fromSide);
        const end={x:(connectionDrag.clientX-rect.left)/zoom,y:(connectionDrag.clientY-rect.top)/zoom,nx:0,ny:0};
        const path = document.createElementNS('http://www.w3.org/2000/svg','path');
        path.setAttribute('d',orthogonalPath(start,end).d);
        path.setAttribute('class', 'edge electrical connection-preview');
        svg.append(path);
      }
    }
  }
  function startConnection(event, id, side) {
    if (event.button !== 0) return;
    event.preventDefault();
    if(pendingFrom&&pendingFrom.id!==id) {
      const from=pendingFrom;
      pendingFrom=null;
      requestConnection(from.id,id,from.side,side);
      return;
    }
    connectionDrag = {from:id,fromSide:side,startX:event.clientX,startY:event.clientY,clientX:event.clientX, clientY:event.clientY};
    document.querySelector('#status-message').textContent = 'Arrastra hacia cualquier punto de otro símbolo';
    document.addEventListener('pointermove', moveConnection);
    document.addEventListener('pointerup', finishConnection, {once:true});
    document.addEventListener('pointercancel', cancelConnection, {once:true});
    drawEdges();
  }
  function moveConnection(event) {
    if (!connectionDrag) return;
    connectionDrag.clientX = event.clientX;
    connectionDrag.clientY = event.clientY;
    drawEdges();
  }
  function finishConnection(event) {
    const origin=connectionDrag;
    const targetPort = document.elementFromPoint(event.clientX, event.clientY)?.closest('.port');
    connectionDrag = null;
    document.removeEventListener('pointermove', moveConnection);
    document.removeEventListener('pointercancel', cancelConnection);
    drawEdges();
    if (!origin) return;
    const target=targetPort?.closest('.node')?.dataset.id;
    if(target&&target!==origin.from) {
      pendingFrom=null;
      requestConnection(origin.from,target,origin.fromSide,targetPort.dataset.side);
      return;
    }
    if(Math.hypot(event.clientX-origin.startX,event.clientY-origin.startY)<6) {
      pendingFrom=pendingFrom?.id===origin.from&&pendingFrom.side===origin.fromSide?null:{id:origin.from,side:origin.fromSide};
      render();
      document.querySelector('#status-message').textContent=pendingFrom?'Elige cualquier punto de otro símbolo':'Diagrama listo';
    } else {
      document.querySelector('#status-message').textContent = 'Diagrama listo';
    }
  }
  function cancelConnection(){
    connectionDrag=null;
    document.removeEventListener('pointermove',moveConnection);
    document.removeEventListener('pointerup',finishConnection);
    drawEdges();
    document.querySelector('#status-message').textContent='Diagrama listo';
  }
  function startDrag(event,id,element) {
    if (event.button !== 0 || event.target.closest('button')) return;
    event.preventDefault();
    if(selectedId!==id)inspectorPage='home';
    updateFocusedLoopForNode(id);
    selectedId = id;
    selectedEdgeId=null;
    element.classList.add('selected');
    renderInspector(nodeById(id));
    drag={id,element,startX:event.clientX,startY:event.clientY,originX:nodeById(id).x,originY:nodeById(id).y,moved:false};
    element.setPointerCapture(event.pointerId);
    element.addEventListener('pointermove',moveDrag);
    element.addEventListener('pointerup',endDrag,{once:true});
    element.addEventListener('pointercancel',endDrag,{once:true});
  }
  function moveDrag(event) {
    if (!drag) return;
    if(Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)>5)drag.moved=true;
    const node=nodeById(drag.id);if(!node)return;
    node.x=Math.max(0,drag.originX+(event.clientX-drag.startX)/zoom);
    node.y=Math.max(0,drag.originY+(event.clientY-drag.startY)/zoom);
    drag.element.style.left=`${node.x}px`;drag.element.style.top=`${node.y}px`;drawEdges();
  }
  function endDrag() { if(drag){const moved=drag.moved,id=drag.id;if(moved)recentlyDragged={id,at:performance.now()};drag.element.removeEventListener('pointermove',moveDrag);drag.element.removeEventListener('pointerup',endDrag);drag.element.removeEventListener('pointercancel',endDrag);drag=null;if(moved){responseChart.followNode(nodeById(id));render();}persist();} }

  canvas.addEventListener('dragstart',event=>event.preventDefault());
  viewport.addEventListener('pointerdown',event=>{
    if(event.button!==0||event.target.closest('.node,.edge-hit,.edge-label,.edge,button'))return;
    event.preventDefault();
    pan={pointerId:event.pointerId,x:event.clientX,y:event.clientY,left:viewport.scrollLeft,top:viewport.scrollTop};
    viewport.classList.add('panning');
    viewport.setPointerCapture(event.pointerId);
  });
  viewport.addEventListener('pointermove',event=>{
    if(!pan||pan.pointerId!==event.pointerId)return;
    viewport.scrollLeft=pan.left-(event.clientX-pan.x);
    viewport.scrollTop=pan.top-(event.clientY-pan.y);
  });
  function finishPan(event){
    if(!pan||pan.pointerId!==event.pointerId)return;
    pan=null;viewport.classList.remove('panning');
    if(viewport.hasPointerCapture(event.pointerId))viewport.releasePointerCapture(event.pointerId);
  }
  viewport.addEventListener('pointerup',finishPan);
  viewport.addEventListener('pointercancel',finishPan);

  function requestConnection(fromId,toId,fromSide,toSide) {
    const source=nodeById(fromId),target=nodeById(toId);
    if(!source||!target||source.id===target.id)return;
    if(state.edges.some(edge=>edge.from===fromId&&edge.to===toId)){toast('Estos símbolos ya están conectados.');return;}
    if(source.kind==='process'&&!['instrument','final'].includes(target.kind)){
      toast('Desde un equipo conecta a un instrumento para medir o a una válvula para sacar fluido.');return;
    }
    if(target.kind==='instrument'&&edgesIn(toId).length||target.kind==='final'&&edgesIn(toId).some(edge=>nodeById(edge.from)?.kind===source.kind)||target.kind==='controller'&&target.controlMode!=='plc'&&edgesIn(toId).length){
      toast('Este símbolo ya tiene una fuente. Elimina esa conexión para cambiarla.');return;
    }
    if(source.kind==='controller'&&source.controlMode==='plc'&&target.kind!=='final'){
      toast('Cada salida del PLC debe conectarse a un elemento final.');return;
    }
    if(target.kind==='instrument'&&source.kind==='instrument'&&magnitudeType(source)!==magnitudeType(target)){
      toast('Los instrumentos deben medir la misma magnitud.');return;
    }
    if(target.kind==='controller'&&!(source.kind==='instrument'&&(
      ['transmitter','sensor_transmitter'].includes(source.instrumentType)||target.controlMode==='plc'&&source.instrumentType==='switch'))){
      toast(target.controlMode==='plc'?'El PLC recibe transmisores en mA o switches ON/OFF.':'El controlador necesita una señal en mA de un transmisor.');return;
    }
    const variableGroup=document.querySelector('#connection-variable-group');
    variableGroup.hidden=true;
    if(source.kind==='process'&&target.kind==='instrument') {
      const choices=(source.variables||[]).filter(variable=>variable.type===magnitudeType(target));
      if(!choices.length){toast(`Añade ${typeLabel(magnitudeType(target)).toLowerCase()} dentro de ${source.tag}.`);return;}
      const select=document.querySelector('#connection-variable');
      select.innerHTML=choices.map(variable=>`<option value="${escapeHtml(variable.id)}">${escapeHtml(variable.tag)} · ${escapeHtml(typeLabel(variable.type))}</option>`).join('');
      variableGroup.hidden=false;
    }
    connectFrom={from:fromId,to:toId,fromSide,toSide};
    document.querySelector('#connection-route').textContent=source.kind==='process'&&target.kind==='final'
      ?`${source.tag} → ${target.tag} · salida del fluido`
      :source.kind==='final'&&target.kind==='process'?`${source.tag} → ${target.tag} · entrada del fluido o efecto de control`:`${source.tag} → ${target.tag}`;
    document.querySelector('#connection-hint').textContent=source.kind==='process'&&target.kind==='final'
      ?'Hidráulica: controla la salida del equipo. La válvula necesita además una señal del controlador.'
      :source.kind==='final'&&target.kind==='process'?'Hidráulica: fluido hacia el equipo. Mecánica: enlace de acción anterior; su función se elige en la válvula.':'La flecha indica quién entrega la señal y quién la recibe.';
    document.querySelector('#connection-medium').value=source.kind==='process'||(target.kind==='process'&&source.kind==='instrument')?'hydraulic':source.kind==='final'&&target.kind==='process'?'hydraulic':'electrical';
    document.querySelector('#connection-dialog').showModal();
  }
  document.querySelector('#confirm-connection').addEventListener('click',event=>{
    event.preventDefault();if(!connectFrom)return;
    const medium=document.querySelector('#connection-medium').value;
    const target=nodeById(connectFrom.to), source=nodeById(connectFrom.from);
    if(medium==='hydraulic'&&source.kind==='process'&&target.kind==='final'&&flowRouting.fluidLinks(state,target.id).destinations.some(node=>node.id===source.id)){
      toast('El origen y destino del fluido deben ser equipos distintos.');return;
    }
    if(medium==='hydraulic'&&source.kind==='final'&&target.kind==='process'&&flowRouting.fluidLinks(state,source.id).destinations.some(node=>node.id!==target.id)){
      toast('Esta válvula ya tiene un destino de fluido. Cámbialo en Ruta de fluido.');return;
    }
    if(medium==='hydraulic'&&source.kind==='final'&&target.kind==='process'&&flowRouting.fluidLinks(state,source.id).sources.some(node=>node.id===target.id)){
      toast('El origen y destino del fluido deben ser equipos distintos.');return;
    }
    const variableId=source.kind==='process'&&target.kind==='instrument'?document.querySelector('#connection-variable').value:undefined;
    state.edges.push({id:crypto.randomUUID(),...connectFrom,medium,...(variableId?{variableId}:{})});
    if(source.kind==='controller'&&source.controlMode==='plc')syncPlcOutputs(source);
    if(target.kind==='controller'&&target.controlMode==='plc'){
      syncPlcOutputs(target);
      for(const output of target.plcOutputs||[])if(!output.conditions.length)output.conditions.push(createCondition(source.id,source.instrumentType==='switch'));
    }
    if(source.kind==='final'&&target.kind==='process'){
      selectedId=source.id;
      inspectorPage='actions';
    }
    document.querySelector('#connection-dialog').close();pendingFrom=null;connectFrom=null;render();persist();toast('Conexión creada.');
  });

  let inspectorPage='home';
  let fieldSequence=0;
  function updateFocusedLoopForNode(id){
    if(!focusedLoopId)return;
    focusedLoopId=analyzeLoops(state).find(loop=>loop.nodeIds.has(id))?.process.id||null;
  }
  function selectNode(id) { if(selectedId!==id)inspectorPage='home';updateFocusedLoopForNode(id);selectedId=id;selectedEdgeId=null;globalThis.InstrumentaPanels.expand('inspector');responseChart.followNode(nodeById(id));render(); }
  function selectEdge(id) { updateFocusedLoopForNode(state.edges.find(edge=>edge.id===id)?.from);selectedId=null;selectedEdgeId=id;globalThis.InstrumentaPanels.expand('inspector');render(); }
  function showEdgeInspector(edge) {
    const source=nodeById(edge.from),target=nodeById(edge.to);
    inspector.removeAttribute('data-node-id');
    inspector.innerHTML=`<div class="properties-heading">${icon('connections')}<strong>Conexión</strong><button class="icon-button" id="close-inspector" aria-label="Minimizar propiedades">−</button></div><div class="edge-inspector"><h2>${escapeHtml(source?.tag||'—')} → ${escapeHtml(target?.tag||'—')}</h2><p>Medio: ${escapeHtml(mediumLabels[edge.medium]||edge.medium)}. El sentido sigue la flecha del diagrama.</p><p>Selecciona los símbolos para editar su medición y respuesta.</p><button class="button danger" id="delete-edge" type="button">Eliminar conexión</button></div>`;
    inspector.querySelector('#close-inspector').addEventListener('click',()=>globalThis.InstrumentaPanels.collapse('inspector'));
    inspector.querySelector('#delete-edge').addEventListener('click',()=>{
      state.edges=state.edges.filter(item=>item.id!==edge.id);
      selectedEdgeId=null;render();persist();toast('Conexión eliminada. Puedes deshacer la edición.');
    });
  }
  function showEmptyInspector() {
    inspector.removeAttribute('data-node-id');
    inspector.innerHTML=`<div class="properties-heading">${icon('parameters')}<strong>Propiedades</strong></div><div class="inspector-empty"><div class="inspector-art">${icon('controller')}</div><h2>Selecciona un símbolo</h2><p>Configúralo aquí. Arrastra entre puntos para conectarlo.</p></div>`;
  }
  function traceFor(node) {
    if(node.kind==='process'){
      const pressure=node.variables?.find(variable=>variable.type==='pressure')||node.variables?.[0];
      return {input:'Escenario de prueba',rule:pressure?.trendMode==='response'?'Respuesta gradual con demora':pressure?.trendMode==='static'?'Valor constante':'Tendencia configurada',output:pressure?`${pressure.tag}: ${formatValue(new ProcessVariableSource(node,pressure).read())}`:'Añade una variable'};
    }
    if(node.fixed)return {input:'Valor forzado',rule:'Modo de prueba',output:formatValue(valueOf(node))};
    if(node.kind==='controller'&&node.controlMode==='plc'){
      const inputs=plcInputNodes(node);
      const count=plcOutputCount(node);
      return {input:inputs.length?inputs.map(source=>`${source.tag}: ${formatValue(valueOf(source))}`).join(' · '):'Sin entradas',rule:'Condiciones AND / OR por salida',output:`${count.active}/${count.total} salidas ON`};
    }
    const edge=edgesIn(node.id)[0],source=nodeById(edge?.from);
    let incoming=source?valueOf(source):null;
    if(source?.kind==='process'){
      const variable=processVariableById(source,edge.variableId);
      incoming=variable?new ProcessVariableSource(source,variable).read():null;
    }
    const rule=node.kind==='instrument'
      ?(['transmitter','sensor_transmitter'].includes(node.instrumentType)?`${node.calibrationInputLow}–${node.calibrationInputHigh} ${node.calibrationInputUnit} → ${node.calibrationOutputLow}–${node.calibrationOutputHigh} mA`:node.instrumentType==='indicator'?'Indicación directa':node.instrumentType==='switch'?'Contacto ON / OFF':'Lectura del sensor')
      :node.kind==='controller'?(node.controlMode==='plc'?'Condiciones por salida (AND / OR)':node.controlMode==='on_off'?'ON/OFF por umbrales':'Escala mA → mA (sin consigna)'):'4–20 mA → 0–100 %';
    return {input:source?`${source.tag}: ${formatValue(incoming)}`:'Sin fuente',rule,output:formatValue(valueOf(node))};
  }
  function signalTraceHtml(node){
    const trace=traceFor(node);
    return `<div class="signal-trace" aria-label="Recorrido de la señal"><span>Entrada<b data-trace-input>${escapeHtml(trace.input)}</b></span><span>Transformación<b>${escapeHtml(trace.rule)}</b></span><span>Salida<b data-trace-output>${escapeHtml(trace.output)}</b></span></div>`;
  }
  function optionList(options,selected) { return options.map(([value,label])=>`<option value="${escapeHtml(value)}" ${value===selected?'selected':''}>${escapeHtml(label)}</option>`).join(''); }
  function field(label,name,value,type='text',help='') { const id=`field-${++fieldSequence}`;return `<div class="field"><label for="${id}">${escapeHtml(label)}</label><input id="${id}" name="${name}" type="${type}" ${type==='number'?'step="any"':''} value="${escapeHtml(value)}">${help?`<div class="field-help">${escapeHtml(help)}</div>`:''}</div>`; }
  function selectField(label,name,options,selected) { const id=`field-${++fieldSequence}`;return `<div class="field"><label for="${id}">${escapeHtml(label)}</label><select id="${id}" name="${name}">${optionList(options,selected)}</select></div>`; }

  class PropertyInspector {
    constructor(node,pages) {
      this.node=node;
      this.pages=pages;
      const primary=pages.filter(page=>!['inventory','identity','connections','test'].includes(page.id));
      this.options=[...primary,...['inventory','connections','test','identity'].map(id=>pages.find(page=>page.id===id)).filter(Boolean)];
      this.active=pages.find(page=>page.id===inspectorPage)||(inspectorPage==='parameters'?primary[0]:null);
      inspectorPage=this.active?.id||'home';
    }
    title(page) {
      const titles={object:'Equipo',inventory:'Variables del proceso',source:'Origen de la lectura',measure:'Medición',calibration:'Calibración 4–20 mA',logic:'Modo de control',plc:'Entradas y salidas PLC',response:'Respuesta de salida',valve:'Válvula de control',actions:'Acciones sobre el proceso',switch:'Contacto ON / OFF',test:'Valor de prueba',connections:'Conexiones y señal',fill:'Balance de llenado',identity:'Identificación',appearance:'Símbolo 2D',fluid:'Ruta de fluido'};
      return titles[page.id]||page.label;
    }
    description(page) {
      const descriptions={object:'Forma y tipo de simulación',inventory:'Magnitudes medidas del equipo',source:'Variable que alimenta esta lectura',measure:'Función y magnitud del instrumento',calibration:'Escala de entrada y salida',logic:'Progresivo, todo/nada o PLC',plc:'Condiciones independientes por válvula',response:'Umbrales y corriente de salida',valve:'Orden y posición de apertura',actions:'Efecto de la válvula sobre el proceso',switch:'Puntos de activación',test:'Fijar un valor para ensayar',connections:'Origen, destino y transformación',fill:'Capacidad, entrada y salida',identity:'Etiqueta, nombre y eliminación',appearance:'Escoge el dibujo sin cambiar el cálculo',fluid:'Origen, destino y válvula del fluido'};
      return descriptions[page.id]||'';
    }
    menu() {
      const node=this.node;
      return `<nav class="inspector-menu" aria-label="Opciones de ${escapeHtml(node.tag)}"><p class="inspector-menu-title">¿Qué quieres configurar?</p>${this.options.map(page=>{
        const count=page.id==='inventory'?(node.variables||[]).length:page.id==='connections'?edgesIn(node.id).length+edgesOut(node.id).length:null;
        return `<button class="inspector-menu-item" type="button" data-page="${page.id}"><span class="inspector-menu-icon">${icon(page.id)}</span><span class="inspector-menu-copy"><strong>${this.title(page)}</strong><small>${this.description(page)}</small></span>${count!==null?`<span class="inspector-menu-count">${count}</span>`:''}<span class="inspector-menu-arrow" aria-hidden="true">›</span></button>`;
      }).join('')}</nav>`;
    }
    section(page) {
      return `<section class="property-section" data-section="${page.id}" aria-label="${this.title(page)}">${page.id==='connections'?signalTraceHtml(this.node):''}${page.html}</section>`;
    }
    html() {
      const node=this.node,meta=kinds[node.kind];
      const reading=node.kind==='process'?`${(node.variables||[]).length} variables`:node.controlMode==='plc'&&!node.fixed?`${plcOutputCount(node).active}/${plcOutputCount(node).total} salidas ON`:formatValue(currentValue(node));
      return `<div class="properties-heading">${icon('parameters')}<strong>Propiedades</strong><button class="icon-button" id="close-inspector" aria-label="Minimizar propiedades" title="Minimizar propiedades">−</button></div>
        <div class="inspector-head"><span class="node-icon ${node.kind}">${meta.icon}</span><div><h2>${escapeHtml(node.tag)}</h2><small>${escapeHtml(meta.label)} · ${escapeHtml(node.name||'Sin nombre')}</small></div></div>
        <div class="property-reading"><span>${node.fixed?'Valor de prueba':node.kind==='process'?'Variables':'Lectura actual'}</span><strong data-inspector-reading>${escapeHtml(reading)}</strong></div>
        <div class="inspector-body" id="property-content" role="region" aria-label="${this.active?this.title(this.active):'Opciones de configuración'}">${this.active?`<div class="inspector-detail-nav"><button type="button" data-inspector-back>← Todas las opciones</button><h3>${this.title(this.active)}</h3><p>${this.description(this.active)}</p></div>${this.section(this.active)}`:this.menu()}</div>
        <div class="inspector-save-note">${icon('check')} Edición directa · guardado automático local</div>`;
    }
  }
  function renderAfterFieldEdit(control) {
    // Keep the focused form intact when a blur commits a typed value.
    // Otherwise the next field or navigation button can disappear before receiving its click.
    const preserve=control.tagName==='INPUT'&&control.type!=='checkbox';
    render(preserve);
    if(preserve){
      const selected=nodeById(selectedId);
      const heading=inspector.querySelector('.inspector-head h2');
      if(heading&&selected)heading.textContent=selected.tag;
      for(const row of inspector.querySelectorAll('[data-variable-id]')){
        const variable=processVariableById(selected,row.dataset.variableId);
        if(!variable)continue;
        row.querySelector('.variable-toggle strong').textContent=variable.tag;
        row.querySelector('[data-toggle-variable]').setAttribute('aria-label',`Mostrar u ocultar ${variable.tag}`);
      }
      refreshLiveValues();
    }
    persist();
  }
  function renderInspector(node) {
    const scroll=inspector.dataset.nodeId===node.id?inspector.querySelector('.inspector-body')?.scrollTop||0:0;
    const pages=[];
    const addPage=(id,icon,label,html)=>pages.push({id,icon,label,html});
    addPage('appearance','▣','Símbolo',`<div class="inspector-section">${selectField('Vista del equipo','visualStyle',visualStyles(node),node.visualStyle||'classic')}<div class="field-help">Solo cambia el símbolo 2D. Las señales y el modelo de proceso siguen iguales.</div></div>`);
    if(node.kind==='process') {
      addPage('object','▤','Objeto',`<div class="inspector-section">${selectField('Forma','subtype',[['Tanque','Tanque'],['Línea de proceso','Tubería / línea']],node.subtype)}${selectField('Simulación','simulationMode',[['variables','Tendencias por variable'],['volume','Balance de llenado']],node.simulationMode||'variables')}</div>`);
      addPage('fluid','⇄','Fluido',processFluidSection(node));
      addPage('inventory','◉','Variables',processInventorySection(node));
      if(node.simulationMode==='volume')addPage('fill','▥','Llenado',`<div class="inspector-section">${field('Capacidad (m³)','capacity',node.capacity,'number')}<div class="field-row">${field('Llenado (%)','fill',node.fill,'number')}${field('Entrada (m³/h)','inflow',node.inflow,'number')}</div>${field('Salida (m³/h)','outflow',node.outflow,'number')}<label class="check-field"><input type="checkbox" name="fixed" ${node.fixed?'checked':''}><span>Fijar llenado</span></label>${calculatedProcess(node)}</div>`);
    } else if(node.kind==='instrument') {
      addPage('measure','◉','Medición',`<div class="inspector-section">${selectField('Función','instrumentType',[['sensor','Sensor'],['indicator','Indicador'],['transmitter','Transmisor'],['sensor_transmitter','Sensor + transmisor'],['switch','Switch']],node.instrumentType)}${selectField('Mide','measurement',[['pressure','Presión'],['temperature','Temperatura'],['flow','Caudal'],['level','Nivel']],magnitudeType(node))}${instrumentSourceSection(node)}${['sensor','indicator'].includes(node.instrumentType)?`<div class="field-help">Escala visual de la aguja (${escapeHtml(node.unit||'')}); no modifica la medida.</div><div class="field-row">${field('Aguja mínima','displayLow',node.displayLow??0,'number')}${field('Aguja máxima','displayHigh',node.displayHigh??100,'number')}</div>`:''}${node.instrumentType==='sensor_transmitter'?`<label class="check-field"><input type="checkbox" name="integrated" ${node.integrated?'checked':''}><span>Sensor integrado</span></label>`:''}</div>`);
      if(node.instrumentType==='switch')addPage('switch','◐','Contacto',switchSection(node));
      if(node.instrumentType==='transmitter'||node.instrumentType==='sensor_transmitter')addPage('calibration','⌁','Calibración',calibrationSection(node));
      addPage('test','⚑','Prueba',fixedSection(node));
    } else if(node.kind==='controller') {
      addPage('logic','◇','Modo',`<div class="inspector-section">${selectField('Respuesta a la señal','controlMode',[['progressive','Escalado de corriente'],['on_off','ON / OFF'],['plc','PLC · lógica por salidas']],node.controlMode||'progressive')}</div>`);
      if(node.controlMode==='plc'){
        syncPlcOutputs(node);
        addPage('plc','⌁','PLC',plcSection(node));
      }else addPage('response','⌁','Respuesta',node.controlMode==='on_off'?controllerCurrentSwitchSection(node):controllerTranslationSection(node));
      addPage('test','⚑','Prueba',fixedSection(node));
    } else {
      addPage('valve','⌖','Válvula',`<div class="inspector-section"><div class="signal-map"><span>4 mA · cerrada</span><span>20 mA · abierta</span></div><div class="field-help">La ruta hidráulica define entrada o salida según el sentido de la flecha. La opción siguiente solo aplica a enlaces mecánicos anteriores.</div>${selectField('Función en enlace mecánico','processRole',[['outlet','Salida / descarga'],['inlet','Entrada / alimentación']],node.processRole||'outlet')}</div>`);
      addPage('fluid','⇄','Fluido',fluidRouteSection(node));
      addPage('actions','↗','Acciones',processActionsSection(node));
      addPage('test','⚑','Prueba',fixedSection(node));
    }
    const incoming=edgesIn(node.id).map(edge=>{const other=nodeById(edge.from);return other?`← ${escapeHtml(other.tag)} <span>· ${mediumLabels[edge.medium]}</span>`:''}).filter(Boolean);
    const outgoing=edgesOut(node.id).map(edge=>{const other=nodeById(edge.to);return other?`→ ${escapeHtml(other.tag)} <span>· ${mediumLabels[edge.medium]}</span>`:''}).filter(Boolean);
    addPage('identity','✎','Etiqueta',`<div class="inspector-section">${field('Etiqueta','tag',node.tag)}${node.kind==='process'?field('Nombre del lazo','loopName',node.loopName||''):''}${field('Nombre secundario','name',node.name)}</div><div class="inspector-footer"><button class="button danger" id="delete-node">Eliminar símbolo</button></div>`);
    addPage('connections','⇄','Conexiones',`<div class="inspector-section"><div class="inspector-connections">${incoming.length?incoming.join('<br>'):'Sin entradas'}<br>${outgoing.length?outgoing.join('<br>'):'Sin salidas'}</div></div>`);
    inspector.innerHTML=new PropertyInspector(node,pages).html();
    inspector.dataset.nodeId=node.id;
    inspector.querySelector('.inspector-body').scrollTop=scroll;
    inspector.querySelector('#close-inspector').addEventListener('click',()=>globalThis.InstrumentaPanels.collapse('inspector'));
    inspector.querySelectorAll('[data-page]').forEach(button=>button.addEventListener('click',()=>{
      inspectorPage=button.dataset.page;
      renderInspector(node);
      inspector.querySelector('.inspector-body').scrollTop=0;
      inspector.querySelector('[data-inspector-back]')?.focus();
    }));
    inspector.querySelector('[data-inspector-back]')?.addEventListener('click',()=>{
      inspectorPage='home';
      renderInspector(node);
      inspector.querySelector('.inspector-body').scrollTop=0;
      inspector.querySelector('.inspector-menu-item')?.focus();
    });
    inspector.querySelector('#delete-node')?.addEventListener('click',()=>deleteNode(node.id));
    inspector.querySelectorAll('.object-variable input,.object-variable select').forEach(control=>{control.dataset.variableField=control.name;});
    inspector.querySelectorAll('.action-row input,.action-row select').forEach(control=>{control.dataset.actionField=control.name;});
    inspector.querySelectorAll('input:not([data-variable-field]):not([data-action-field]):not([data-plc-field]),select:not([data-variable-field]):not([data-action-field]):not([data-plc-field]):not([name="fluidSource"]):not([name="fluidDestination"]):not([name="outletValve"]):not([name="inletValve"])').forEach(control=>control.addEventListener('change',()=>{
      if(control.name==='edgeVariableId'){
        const edge=edgesIn(node.id)[0];
        if(edge)edge.variableId=control.value;
        render();persist();return;
      }
      const previousValue=node[control.name];
      if(control.name==='fixed'||control.name==='integrated')node[control.name]=control.checked;
      else if(control.name==='switchOn')node.switchOn=control.value==='true';
      else if(['capacity','fill','inflow','outflow','value','threshold','onThreshold','offThreshold','calibrationInputLow','calibrationInputHigh','calibrationOutputLow','calibrationOutputHigh','displayLow','displayHigh','inputLow','inputHigh','outputLow','outputHigh','onCurrent','offCurrent','activeOutput','inactiveOutput'].includes(control.name))node[control.name]=Number(control.value);
      else node[control.name]=control.value;
      if(control.name==='thresholdUnit') {
        for(const key of ['onThreshold','offThreshold']) {
          if(node[key]!==undefined) node[key]=convertResult({value:node[key],unit:previousValue||node.unit},node.thresholdUnit)?.value??node[key];
        }
      }
      if(control.name==='simulationMode'&&node.kind==='process')for(const variable of node.variables||[]){
        if(['fill','inflow','outflow'].includes(variable.source)&&node.simulationMode!=='volume')variable.source='manual';
      }
      if(control.name==='switchDirection'&&node.kind==='controller'){
        node.active=false;
        if((node.switchDirection==='low'&&Number(node.onCurrent)>Number(node.offCurrent))||
          (node.switchDirection==='high'&&Number(node.onCurrent)<Number(node.offCurrent))){
          [node.onCurrent,node.offCurrent]=[node.offCurrent,node.onCurrent];
        }
      } else if(control.name==='switchDirection'){
        node.switchOn=false;
        if((node.switchDirection==='low'&&Number(node.onThreshold)>Number(node.offThreshold))||
          (node.switchDirection==='high'&&Number(node.onThreshold)<Number(node.offThreshold))){
          [node.onThreshold,node.offThreshold]=[node.offThreshold,node.onThreshold];
        }
      }
      if(control.name==='instrumentType'&&control.value==='switch'&&!node.measurement.startsWith('switch_'))node.measurement=`switch_${node.measurement}`;
      if(control.name==='instrumentType'&&control.value!=='switch'&&node.measurement.startsWith('switch_'))node.measurement=node.measurement.slice(7);
      if(control.name==='controlMode'&&control.value==='plc')syncPlcOutputs(node);
      if(['measurement','instrumentType'].includes(control.name)){
        const choices=node.kind==='instrument'&&['transmitter','sensor_transmitter'].includes(node.instrumentType)?['mA']:[...(unitOptions[magnitudeType(node)]||['%'])];
        if(!choices.includes(node.unit))node.unit=choices[0];
        if(node.kind==='instrument'&&control.name==='measurement')node.calibrationInputUnit=(unitOptions[magnitudeType(node)]||['%'])[0];
        if(isSwitch(node)){
          const thresholdChoices=unitOptions[magnitudeType(node)]||['%'];
          if(!thresholdChoices.includes(node.thresholdUnit)){
            node.thresholdUnit=thresholdChoices[0];
            node.onThreshold=node.switchDirection==='low'?10:100;
            node.offThreshold=node.switchDirection==='low'?14:90;
            node.switchOn=false;
          }
        }
      }
      renderAfterFieldEdit(control);
    }));
    bindProcessInventory(node);
    bindProcessActions(node);
    bindFluidRoute(node);
    bindProcessFluid(node);
    bindPlcLogic(node);
  }
  function processFluidSection(process){
    const options=[['','Sin válvula'],...state.nodes.filter(node=>node.kind==='final').map(node=>[node.id,node.tag])];
    const outlet=edgesOut(process.id).find(edge=>edge.medium==='hydraulic'&&nodeById(edge.to)?.kind==='final');
    const inlet=edgesIn(process.id).find(edge=>edge.medium==='hydraulic'&&nodeById(edge.from)?.kind==='final');
    return `<div class="inspector-section"><div class="route-explainer"><b>Origen → válvula → destino</b><span>Selecciona una válvula para la salida o entrada. Luego, en la válvula, puedes escoger el otro equipo de la ruta.</span></div>${selectField('Válvula en la salida','outletValve',options,outlet?.to||'')}${selectField('Válvula en la entrada','inletValve',options,inlet?.from||'')}<div class="field-row">${field('Entrada externa nominal (m³/h)','inflow',process.inflow??0,'number')}${field('Salida nominal (m³/h)','outflow',process.outflow??0,'number')}</div><div class="field-help">En balance de llenado estos caudales cambian el porcentaje. En tendencias de presión solo sirven para visualizar una ruta de fluido; no predicen presión.</div></div>`;
  }
  function bindProcessFluid(process){
    if(process.kind!=='process')return;
    for(const [name,role] of [['outletValve','outlet'],['inletValve','inlet']]){
      const control=inspector.querySelector(`[name="${name}"]`);
      if(!control)continue;
      control.addEventListener('change',()=>{
        const opposite=role==='outlet'?edgesIn(process.id).find(edge=>edge.medium==='hydraulic'&&nodeById(edge.from)?.kind==='final')?.from:edgesOut(process.id).find(edge=>edge.medium==='hydraulic'&&nodeById(edge.to)?.kind==='final')?.to;
        if(control.value&&control.value===opposite){toast('No uses la misma válvula como entrada y salida del mismo equipo.');render();return;}
        if(control.value){
          const links=flowRouting.fluidLinks(state,control.value);
          const occupied=role==='outlet'
            ?links.sources.some(node=>node.id!==process.id)||links.destinations.some(node=>node.id===process.id)
            :links.destinations.some(node=>node.id!==process.id)||links.sources.some(node=>node.id===process.id);
          if(occupied){toast('Esa válvula ya pertenece a otra ruta. Selecciónala y cambia su origen o destino.');render();return;}
        }
        state.edges=state.edges.filter(edge=>!(edge.medium==='hydraulic'&&(role==='outlet'?edge.from===process.id&&nodeById(edge.to)?.kind==='final':edge.to===process.id&&nodeById(edge.from)?.kind==='final')));
        if(control.value)state.edges.push({id:crypto.randomUUID(),from:role==='outlet'?process.id:control.value,to:role==='outlet'?control.value:process.id,medium:'hydraulic'});
        render();persist();toast('Válvula del equipo actualizada.');
      });
    }
  }
  function fluidRouteSection(final){
    const links=flowRouting.fluidLinks(state,final.id);
    const options=[['','Sin conectar'],...state.nodes.filter(node=>node.kind==='process').map(node=>[node.id,node.tag])];
    const source=links.sources[0],destination=links.destinations[0];
    const flow=source?Number(source.outflow)||0:0;
    return `<div class="inspector-section"><div class="route-explainer"><b>Origen del fluido → válvula → destino</b><span>La flecha hidráulica equipo → válvula controla la salida de ese equipo. Válvula → equipo controla su entrada.</span></div>${selectField('¿De dónde viene el fluido?','fluidSource',options,source?.id||'')}${selectField('¿A qué equipo llega?','fluidDestination',options,destination?.id||'')}<div class="field-help">${source?`Caudal nominal del origen: ${escapeHtml(flow)} m³/h. ${flow>0?'Se regula con la apertura de esta válvula.':'Configura una salida nominal mayor que cero en Fluido del origen para ver el caudal.'}`:'Si no hay origen, puedes usar la entrada nominal del equipo destino como alimentación externa.'} No se calculan pérdidas ni presión hidráulica.</div></div>`;
  }
  function bindFluidRoute(final){
    if(final.kind!=='final')return;
    for(const [name,role] of [['fluidSource','source'],['fluidDestination','destination']]){
      const control=inspector.querySelector(`[name="${name}"]`);
      if(!control)continue;
      control.dataset.fluidRoute=role;
      control.addEventListener('change',()=>{
        const other=role==='source'?flowRouting.fluidLinks(state,final.id).destinations[0]:flowRouting.fluidLinks(state,final.id).sources[0];
        if(control.value&&control.value===other?.id){toast('El origen y el destino deben ser equipos distintos.');render();return;}
        state.edges=state.edges.filter(edge=>!(edge.medium==='hydraulic'&&(role==='source'?edge.to===final.id&&nodeById(edge.from)?.kind==='process':edge.from===final.id&&nodeById(edge.to)?.kind==='process')));
        if(control.value)state.edges.push({id:crypto.randomUUID(),from:role==='source'?control.value:final.id,to:role==='source'?final.id:control.value,medium:'hydraulic'});
        render();persist();toast('Ruta de fluido actualizada.');
      });
    }
  }
  function processInventorySection(process) {
    const rows=(process.variables||[]).map(variable=>{
      const sources=[['manual','Valor de esta variable']];
      if(variable.type==='level'&&process.simulationMode==='volume')sources.push(['fill','↗ Llenado del objeto']);
      if(variable.type==='flow'&&process.simulationMode==='volume')sources.push(['inflow','↗ Entrada nominal'],['outflow','↗ Salida nominal']);
      const units=variable.source==='fill'?['%']:(unitOptions[variable.type]||['%']);
      const reading=new ProcessVariableSource(process,variable).read();
      const trendOptions=[['static','— Estática'],['rise','↗ Subir (rampa de prueba)'],['fall','↘ Bajar (rampa de prueba)']];
      if(variable.type==='pressure')trendOptions.push(['response','↝ Respuesta gradual a válvula']);
      const behavior=variable.source==='manual'?selectField('Comportamiento','trendMode',trendOptions,variable.trendMode||'static'):'';
      const values=variable.source!=='manual'?'':variable.trendMode==='response'
        ? `<div class="field-help pressure-assumption">Ensayo de primer orden: la presión se aproxima al objetivo alto con la válvula cerrada y al objetivo bajo con la válvula abierta, tras una demora. No calcula caudal ni predice presión real.</div><div class="field-row">${field('Presión inicial','startValue',variable.startValue??variable.value,'number')}${field('Objetivo · cerrada','targetValue',variable.targetValue??variable.value,'number')}</div><div class="field-row">${field('Objetivo · abierta','reliefValue',variable.reliefValue??variable.startValue,'number')}${field('Respuesta τ (s)','responseSeconds',variable.responseSeconds??5,'number')}</div><div class="field-row">${field('Demora (s)','delaySeconds',variable.delaySeconds??0,'number')}${field('Actual','value',variable.value,'number')}</div>`
        :variable.trendMode==='rise'||variable.trendMode==='fall'
        ? `<div class="field-row">${field('Inicio','startValue',variable.startValue??variable.value,'number')}${field('Meta','targetValue',variable.targetValue??variable.value,'number')}</div><div class="field-row">${field('Tiempo (s)','durationSeconds',variable.durationSeconds??10,'number')}${field('Actual','value',variable.value,'number')}</div>`
        :field('Valor fijo','value',variable.value,'number');
      const collapsed=collapsedVariables.has(`${process.id}|${variable.id}`);
      return `<div class="object-variable" data-variable-id="${escapeHtml(variable.id)}"><div class="object-variable-head"><button class="variable-toggle" data-toggle-variable aria-expanded="${!collapsed}" aria-label="Mostrar u ocultar ${escapeHtml(variable.tag)}"><span class="variable-chevron" aria-hidden="true">▾</span><span class="type-mark ${variable.type}">${escapeHtml(variable.type[0].toUpperCase())}</span><strong>${escapeHtml(variable.tag)}</strong><span class="object-variable-reading">${escapeHtml(formatValue(reading))}</span></button><button class="mini-action remove" data-remove-variable="${escapeHtml(variable.id)}" title="Eliminar variable" aria-label="Eliminar ${escapeHtml(variable.tag)}">×</button></div><div class="object-variable-body" ${collapsed?'hidden':''}><div class="field-row">${selectField('Magnitud','type',[['pressure','Presión'],['temperature','Temperatura'],['flow','Caudal'],['level','Nivel']],variable.type)}${field('Etiqueta','tag',variable.tag)}</div><div class="field-row">${selectField('Origen','source',sources,variable.source)}${selectField('Unidad','unit',units.map(unit=>[unit,unit]),variable.unit)}</div>${behavior}${values}</div></div>`;
    }).join('');
    return `<div class="inspector-section inventory-section"><div class="inspector-label">Variables del objeto <span class="count-pill">${(process.variables||[]).length}</span></div><div class="variable-add-grid">${[['pressure','P · Presión'],['temperature','T · Temperatura'],['flow','F · Caudal'],['level','L · Nivel']].map(([type,label])=>`<button class="variable-add" data-add-variable="${type}">＋ ${label}</button>`).join('')}</div>${rows||'<div class="inventory-empty">Añade una magnitud al objeto</div>'}</div>`;
  }
  function bindProcessInventory(process) {
    if(process.kind!=='process')return;
    inspector.querySelectorAll('[data-add-variable]').forEach(button=>button.addEventListener('click',()=>{
      process.variables.push(makeProcessVariable(process,button.dataset.addVariable));render();persist();
    }));
    inspector.querySelectorAll('[data-variable-id]').forEach(row=>{
      const variable=processVariableById(process,row.dataset.variableId);
      const toggle=row.querySelector('[data-toggle-variable]');
      toggle.addEventListener('click',()=>{
        const key=`${process.id}|${variable.id}`;
        const collapsed=!collapsedVariables.has(key);
        if(collapsed)collapsedVariables.add(key);else collapsedVariables.delete(key);
        toggle.setAttribute('aria-expanded',String(!collapsed));
        row.querySelector('.object-variable-body').hidden=collapsed;
      });
      row.querySelectorAll('input,select').forEach(control=>{
        control.dataset.variableField=control.name;
        control.addEventListener('change',()=>{
          if(control.name==='tag'&&(!control.value.trim()||process.variables.some(item=>item.id!==variable.id&&item.tag===control.value.trim()))){
            toast('La etiqueta debe ser única dentro del objeto.');render();return;
          }
          const oldUnit=variable.unit;
          if(['value','startValue','targetValue','durationSeconds','reliefValue','responseSeconds','delaySeconds'].includes(control.name))variable[control.name]=control.value===''?NaN:Number(control.value);
          else variable[control.name]=control.name==='tag'?control.value.trim():control.value;
          if(control.name==='type'){
            variable.source=defaultVariableSource(process,variable.type);
            variable.unit=variable.source==='fill'?'%':unitOptions[variable.type][0];
            variable.trendMode='static';variable.value=0;variable.startValue=0;variable.targetValue=0;
          }
          if(control.name==='source'){
            variable.trendMode='static';
            if(variable.source==='fill')variable.unit='%';
          }
          if(control.name==='trendMode'){
            variable.startValue=Number(variable.value)||0;
            if(variable.trendMode==='response'){
              variable.targetValue=Math.max(variable.startValue+100,Number(variable.targetValue)||0);
              variable.reliefValue=Number(variable.reliefValue??variable.startValue);
              variable.responseSeconds=Number(variable.responseSeconds)||5;
              variable.delaySeconds=Number(variable.delaySeconds)||0;
              new FirstOrderPressureResponse(variable).reset();
            }
            if(variable.trendMode==='rise'&&Number(variable.targetValue)<=variable.startValue)variable.targetValue=variable.startValue+100;
            if(variable.trendMode==='fall'&&Number(variable.targetValue)>=variable.startValue)variable.targetValue=variable.type==='temperature'?variable.startValue-100:Math.max(0,variable.startValue-100);
          }
          if(control.name==='startValue'){
            variable.value=variable.startValue;
            if(variable.trendMode==='response')new FirstOrderPressureResponse(variable).reset();
          }
          if(control.name==='value'&&variable.trendMode==='static'){
            variable.startValue=variable.value;variable.targetValue=variable.value;
          }
          if(control.name==='unit'&&oldUnit!==variable.unit&&variable.source==='manual'){
            for(const key of ['value','startValue','targetValue','reliefValue'])if(variable[key]!==undefined)variable[key]=convertResult({value:variable[key],unit:oldUnit},variable.unit)?.value??variable[key];
            for(const final of state.nodes.filter(item=>item.kind==='final'))for(const action of final.processActions||[]){
              if(action.processId!==process.id||action.variableId!==variable.id)continue;
              if(action.targetValue!==undefined)action.targetValue=convertResult({value:action.targetValue,unit:oldUnit},variable.unit)?.value??action.targetValue;
              if(action.rate!==undefined){
                const converted=convertResult({value:action.rate,unit:oldUnit},variable.unit);
                const zero=convertResult({value:0,unit:oldUnit},variable.unit);
                if(converted&&zero)action.rate=converted.value-zero.value;
              }
            }
          }
          renderAfterFieldEdit(control);
        });
      });
    });
    inspector.querySelectorAll('[data-remove-variable]').forEach(button=>button.addEventListener('click',()=>{
      removeProcessVariable(process,button.dataset.removeVariable);
    }));
  }
  function removeProcessVariable(process,id) {
    const variable=processVariableById(process,id);
    if(!variable||!confirm(`¿Eliminar ${variable.tag} del objeto?`))return;
    process.variables=process.variables.filter(item=>item.id!==id);
    for(const final of state.nodes.filter(item=>item.kind==='final'))final.processActions=(final.processActions||[]).filter(action=>!(action.processId===process.id&&action.variableId===id));
    state.edges=state.edges.filter(edge=>!(edge.from===process.id&&edge.variableId===id));
    render();persist();toast('Variable eliminada. Los instrumentos asociados quedaron sin fuente.');
  }
  function fixedSection(node) {
    const switchMode=isSwitch(node);
    const type=magnitudeType(node);
    const available=node.kind==='controller'?['mA']:node.kind==='final'?['%']:(node.kind==='instrument'&&(node.instrumentType==='transmitter'||node.instrumentType==='sensor_transmitter'))?['mA']:[...(unitOptions[type]||['%'])];
    const shownUnit=node.unit||available[0];
    const units=switchMode?'':selectField('Unidad de lectura','unit',available.map(unit=>[unit,unit]),available.includes(shownUnit)?shownUnit:available[0]);
    const fixedControl=switchMode?`<div class="field"><label>Estado fijo</label><select name="switchOn"><option value="true" ${node.switchOn?'selected':''}>ON</option><option value="false" ${!node.switchOn?'selected':''}>OFF</option></select></div>`:field('Valor fijo','value',node.value??0,'number');
    return `<div class="inspector-section"><div class="inspector-label">Valor de prueba</div><label class="check-field"><input type="checkbox" name="fixed" ${node.fixed?'checked':''}><span>Usar valor constante para este símbolo</span></label>${units}${node.fixed?fixedControl:`<div class="field-help">El símbolo usa la entrada conectada o el valor calculado del proceso.</div>`}</div>`;
  }
  function instrumentSourceSection(node) {
    const edge=edgesIn(node.id)[0];
    const source=nodeById(edge?.from);
    if(source?.kind==='process') {
      const choices=(source.variables||[]).filter(variable=>variable.type===magnitudeType(node));
      return choices.length?selectField('Variable medida','edgeVariableId',[["",'Selecciona una variable'],...choices.map(variable=>[variable.id,`${variable.tag} · ${typeLabel(variable.type)}`])],choices.some(variable=>variable.id===edge.variableId)?edge.variableId:'')
        :'<div class="source-badge warning">Sin variable compatible en el objeto</div>';
    }
    if(source) {
      const matching=source.kind==='instrument'?magnitudeType(source)===magnitudeType(node):true;
      return `<div class="source-badge${matching?'':' warning'}">${matching?'↘':'!'} ${escapeHtml(source.tag)} · ${matching?'Fuente conectada':'Magnitud incompatible'}</div>`;
    }
    return '<div class="source-badge muted">○ Sin fuente conectada</div>';
  }
  function switchSection(node) {
    const units=unitOptions[magnitudeType(node)]||['%'];
    const direction=node.switchDirection||(node.comparison==='less'?'low':'high');
    const on=node.onThreshold??node.threshold??0,off=node.offThreshold??node.threshold??0;
    return `<div class="inspector-section switch-section"><div class="inspector-label">Contacto ON / OFF</div>${selectField('Actuar cuando la magnitud','switchDirection',[['high','Sube'],['low','Baja']],direction)}${selectField('Unidad de umbral','thresholdUnit',units.map(unit=>[unit,unit]),node.thresholdUnit||node.unit||units[0])}<div class="switch-thresholds"><div class="switch-limit on"><span>● ON</span>${field(direction==='low'?'Al bajar hasta':'Al subir hasta','onThreshold',on,'number')}</div><div class="switch-limit off"><span>○ OFF</span>${field(direction==='low'?'Al subir hasta':'Al bajar hasta','offThreshold',off,'number')}</div></div></div>`;
  }
  function calibrationSection(node) {
    const units = unitOptions[magnitudeType(node)] || ['%'];
    const selected = node.calibrationInputUnit || units[0];
    return `<div class="inspector-section"><div class="inspector-label">Calibración de salida</div><div class="field-help">La entrada se escala a una salida normalizada de corriente.</div><div class="field-row">${field('Entrada mínima','calibrationInputLow',node.calibrationInputLow??0,'number')}${field('Entrada máxima','calibrationInputHigh',node.calibrationInputHigh??100,'number')}</div>${selectField('Unidad de entrada','calibrationInputUnit',units.map(unit=>[unit,unit]),selected)}<div class="field-row">${field('Salida mínima (mA)','calibrationOutputLow',node.calibrationOutputLow??4,'number')}${field('Salida máxima (mA)','calibrationOutputHigh',node.calibrationOutputHigh??20,'number')}</div></div>`;
  }
  function plcSection(controller){
    const inputs=plcInputNodes(controller);
    const outputs=edgesOut(controller.id).map(edge=>nodeById(edge.to)).filter(node=>node?.kind==='final');
    const inputOptions=selected=>`<option value="">Selecciona entrada</option>${inputs.map(input=>`<option value="${escapeHtml(input.id)}" ${selected===input.id?'selected':''}>${escapeHtml(input.tag)} · ${input.instrumentType==='switch'?'ON/OFF':'mA'}</option>`).join('')}`;
    const outputHtml=outputs.map(target=>{
      const rule=(controller.plcOutputs||[]).find(item=>item.targetId===target.id);
      if(!rule)return '';
      const result=plcOutput(controller,target.id);
      const rows=(rule.conditions||[]).map(condition=>{
        const source=nodeById(condition.sourceId);
        const digital=source?.instrumentType==='switch';
        const ops=digital?[['on','está ON'],['off','está OFF']]:[['above','≥ umbral'],['below','≤ umbral']];
        return `<div class="plc-condition" data-condition-id="${escapeHtml(condition.id)}"><select data-plc-field="sourceId" aria-label="Entrada de la condición">${inputOptions(condition.sourceId)}</select><select data-plc-field="operator" aria-label="Comparación">${optionList(ops,condition.operator)}</select>${digital?'':`<label>Umbral (mA)<input data-plc-field="threshold" type="number" step="any" value="${escapeHtml(condition.threshold??12)}"></label>`}<button type="button" data-remove-plc-condition="${escapeHtml(condition.id)}" aria-label="Eliminar condición" title="Eliminar condición">×</button></div>`;
      }).join('');
      return `<div class="plc-output" data-rule-id="${escapeHtml(rule.id)}"><div class="plc-output-heading"><strong>→ ${escapeHtml(target.tag)}</strong><span>${result?result.active?'ON':'OFF':'Sin señal'}</span></div><label>Activar cuando<select data-plc-field="combine"><option value="all" ${rule.combine!=='any'?'selected':''}>Todas las condiciones (AND)</option><option value="any" ${rule.combine==='any'?'selected':''}>Cualquiera (OR)</option></select></label><div class="plc-conditions">${rows||'<p>Agrega una condición para esta salida.</p>'}</div><button type="button" class="button quiet" data-add-plc-condition ${inputs.length?'':'disabled'}>＋ Condición</button><div class="plc-currents"><label>Orden ON (mA)<input data-plc-field="onCurrent" type="number" step="any" value="${escapeHtml(rule.onCurrent??20)}"></label><label>Orden OFF (mA)<input data-plc-field="offCurrent" type="number" step="any" value="${escapeHtml(rule.offCurrent??4)}"></label></div></div>`;
    }).join('');
    return `<div class="inspector-section plc-section"><div class="inspector-label">Lógica declarativa por salida</div><p>Conecta transmisores o switches a este PLC y conecta sus salidas a las válvulas. Cada válvula puede tener condiciones distintas. Las comparaciones analógicas usan mA.</p><div class="plc-input-summary">Entradas: ${inputs.length?inputs.map(node=>escapeHtml(node.tag)).join(', '):'ninguna conectada'}</div>${outputHtml||'<div class="inventory-empty">Conecta una válvula a la salida del PLC para crear su lógica.</div>'}</div>`;
  }
  function bindPlcLogic(controller){
    if(controller.kind!=='controller'||controller.controlMode!=='plc')return;
    inspector.querySelectorAll('.plc-output').forEach(row=>{
      const output=controller.plcOutputs?.find(item=>item.id===row.dataset.ruleId);
      if(!output)return;
      row.querySelector('[data-add-plc-condition]')?.addEventListener('click',()=>{
        const input=plcInputNodes(controller)[0];if(!input)return;
        output.conditions.push(createCondition(input.id,input.instrumentType==='switch'));
        render();persist();
      });
      row.querySelectorAll('[data-remove-plc-condition]').forEach(button=>button.addEventListener('click',()=>{
        output.conditions=output.conditions.filter(item=>item.id!==button.dataset.removePlcCondition);
        render();persist();
      }));
      row.querySelectorAll('[data-plc-field]').forEach(control=>control.addEventListener('change',()=>{
        const condition=control.closest('[data-condition-id]')&&output.conditions.find(item=>item.id===control.closest('[data-condition-id]').dataset.conditionId);
        const target=condition||output;
        target[control.dataset.plcField]=control.type==='number'?control.value===''?NaN:Number(control.value):control.value;
        if(control.dataset.plcField==='sourceId'){
          const source=nodeById(control.value);
          condition.operator=source?.instrumentType==='switch'?'on':'above';
        }
        if(control.type==='number'){render(true);refreshLiveValues();persist();return;}
        render();persist();
      }));
    });
  }
  function controllerTranslationSection(node) {
    return `<div class="inspector-section"><div class="inspector-label">mA de entrada → mA de salida</div><div class="field-row">${field('Entrada mínima','inputLow',node.inputLow??4,'number')}${field('Entrada máxima','inputHigh',node.inputHigh??20,'number')}</div><div class="field-row">${field('Salida mínima','outputLow',node.outputLow??4,'number')}${field('Salida máxima','outputHigh',node.outputHigh??20,'number')}</div></div>`;
  }
  function controllerCurrentSwitchSection(node) {
    return `<div class="inspector-section"><div class="inspector-label">Decisión por corriente</div>${selectField('Actuar cuando la corriente','switchDirection',[['high','Sube'],['low','Baja']],node.switchDirection||'high')}<div class="field-row">${field('ON desde (mA)','onCurrent',node.onCurrent??15.2,'number')}${field('OFF desde (mA)','offCurrent',node.offCurrent??9.76,'number')}</div><div class="field-row">${field('Orden ON (mA)','activeOutput',node.activeOutput??20,'number')}${field('Orden OFF (mA)','inactiveOutput',node.inactiveOutput??4,'number')}</div></div>`;
  }
  function processActionsSection(final) {
    const processes=controlledProcesses(final);
    const responseTags=processes.flatMap(process=>(process.variables||[]).filter(variable=>variable.trendMode==='response').map(variable=>`${process.tag} / ${variable.tag}`));
    const responseNote=responseTags.length?`<div class="pressure-assumption">La apertura de la válvula ya cambia el equilibrio de ${escapeHtml(responseTags.join(', '))}. La tasa de acción manual no se aplica a esa presión.</div>`:'';
    const choices=processes.flatMap(process=>[
      ...(process.simulationMode==='volume'?[[`${process.id}|__fill__`,`${process.tag} / Llenado · %`]]:[]),
      ...(process.variables||[]).filter(variable=>variable.source==='manual'&&variable.trendMode!=='response').map(variable=>[`${process.id}|${variable.id}`,`${process.tag} / ${variable.tag} · ${typeLabel(variable.type)}`])
    ]);
    if(!processes.length)return '<div class="inspector-section"><div class="source-badge muted">○ Conecta la válvula a un objeto</div></div>';
    if(!choices.length)return `<div class="inspector-section">${responseNote}<div class="source-badge muted">○ Añade otras variables para configurar acciones adicionales</div></div>`;
    const rows=(final.processActions||[]).map((action,index)=>{
      const selected=`${action.processId||processes[0].id}|${action.variableId}`;
      const process=processes.find(item=>item.id===action.processId);
      const unit=action.variableId==='__fill__'?'%':process?.variables?.find(item=>item.id===action.variableId)?.unit||'';
      const targetChoices=choices.some(([id])=>id===selected)?choices:[['','Selecciona destino'],...choices];
      return `<div class="action-row" data-action-id="${escapeHtml(action.id)}"><div class="action-head"><strong>Orden ${index+1}</strong><button class="mini-action remove" data-remove-action="${escapeHtml(action.id)}" title="Eliminar orden">×</button></div>${selectField('Variable afectada','actionTarget',targetChoices,selected)}<div class="field-row">${selectField('Cuando la válvula','when',[['open','Abre'],['closed','Cierra']],action.when||'open')}${selectField('Efecto','effect',[['decrease','Bajar'],['increase','Subir'],['set','Fijar']],action.effect||'decrease')}</div>${action.effect==='set'?field(`Fijar en (${unit})`,'targetValue',action.targetValue??0,'number'):field(`Cambio (${unit}/s)`,'rate',action.rate??0,'number')}</div>`;
    }).join('');
    return `<div class="inspector-section"><div class="inspector-label">Órdenes al objeto conectado</div>${responseNote}<div class="source-badge">↘ ${processes.map(process=>escapeHtml(process.tag)).join(' · ')} · ${choices.length} destinos adicionales</div><div class="signal-map"><span>0 % cerrada</span><span>100 % abierta</span></div>${rows}<button class="add-action" id="add-process-action">＋ Añadir acción</button></div>`;
  }
  function bindProcessActions(final) {
    if(final.kind!=='final')return;
    inspector.querySelector('#add-process-action')?.addEventListener('click',()=>{
      const process=controlledProcesses(final).find(node=>node.simulationMode==='volume'||node.variables?.some(variable=>variable.source==='manual'&&variable.trendMode!=='response'));
      if(!process)return;
      const variable=process.variables?.find(item=>item.source==='manual'&&item.trendMode!=='response');
      final.processActions ||= [];
      final.processActions.push({id:crypto.randomUUID(),processId:process.id,variableId:variable?.id||'__fill__',when:'open',effect:'decrease',rate:10});
      render();persist();
    });
    inspector.querySelectorAll('[data-action-id]').forEach(row=>{
      const action=final.processActions?.find(item=>item.id===row.dataset.actionId);
      if(!action)return;
      row.querySelectorAll('input,select').forEach(control=>{
        control.dataset.actionField=control.name;
        control.addEventListener('change',()=>{
          if(control.name==='actionTarget'){
            if(!control.value)return;
            [action.processId,action.variableId]=control.value.split('|');
          } else if(control.name==='rate'||control.name==='targetValue')action[control.name]=Number(control.value);
          else action[control.name]=control.value;
          renderAfterFieldEdit(control);
        });
      });
    });
    inspector.querySelectorAll('[data-remove-action]').forEach(button=>button.addEventListener('click',()=>{
      final.processActions=final.processActions.filter(item=>item.id!==button.dataset.removeAction);
      render();persist();
    }));
  }
  function processActuationText(node) {
    const action=processControlInputs(node);
    const inlet=action.inletConnected?`entrada ${action.inletOpening.toFixed(0)} % abierta`:'entrada libre';
    const outlet=action.outletConnected?`salida ${action.outletOpening.toFixed(0)} % abierta`:'salida sin válvula';
    return `${inlet} · ${outlet}`;
  }
  function calculatedProcess(node) {
    const action=processControlInputs(node);
    const inlet=(Number(node.inflow)||0)*action.inletOpening/100;
    const outlet=(Number(node.outflow)||0)*(action.outletConnected?action.outletOpening/100:1);
    return `<div class="calculated-box"><span>Contenido actual · ${Number(node.capacity||0).toFixed(1)} m³ capacidad</span><b>${(Number(node.capacity||0)*processFill(node)/100).toFixed(2)} m³ · ${processFill(node).toFixed(1)} % lleno</b><span class="actuation-readout" style="margin-top:6px">Entrada efectiva ${inlet.toFixed(2)} · salida efectiva ${outlet.toFixed(2)} m³/h</span></div>`;
  }
  function deleteNode(id) {
    const target=nodeById(id);
    if(target?.kind==='process')for(const final of state.nodes.filter(node=>node.kind==='final'))final.processActions=(final.processActions||[]).filter(action=>action.processId!==id);
    state.nodes=state.nodes.filter(node=>node.id!==id);
    state.edges=state.edges.filter(edge=>edge.from!==id&&edge.to!==id);
    selectedId=null;selectedEdgeId=null;render();persist();toast('Símbolo eliminado. Puedes deshacer la edición.');
  }
  function addNode(kind,position=null) {
    const asPlc=kind==='plc';
    if(asPlc)kind='controller';
    const index=state.nodes.length;
    const node={id:crypto.randomUUID(),kind,tag:`${asPlc?'PLC':({process:'PR',instrument:'I',controller:'C',final:'FE'})[kind]}-${String(index+101).padStart(3,'0')}`,name:kinds[kind].label,x:position?.x??75+(index%4)*270,y:position?.y??75+Math.floor(index/4)*190,fixed:false,value:0,unit:'%'};
    if(kind==='process')Object.assign(node,{subtype:'Tanque',name:'Nuevo tanque',simulationMode:'variables',capacity:10,fill:0,inflow:0,outflow:0,variables:[]});
    if(kind==='instrument')Object.assign(node,{name:'Nuevo transmisor',instrumentType:'sensor_transmitter',measurement:'pressure',integrated:true,value:4,unit:'mA',fixed:false,switchOn:false,switchDirection:'high',onThreshold:100,offThreshold:90,thresholdUnit:'kPa',calibrationInputLow:0,calibrationInputHigh:500,calibrationInputUnit:'kPa',calibrationOutputLow:4,calibrationOutputHigh:20});
    if(kind==='controller')Object.assign(node,{name:'Nuevo controlador',value:12,unit:'mA',fixed:false,controlMode:'progressive',inputLow:4,inputHigh:20,outputLow:4,outputHigh:20,onCurrent:15.2,offCurrent:9.76,activeOutput:20,inactiveOutput:4,active:false});
    if(asPlc)Object.assign(node,{name:'Nuevo PLC',controlMode:'plc',plcOutputs:[]});
    if(kind==='final')Object.assign(node,{name:'Nuevo elemento final',value:0,unit:'%',fixed:false,processRole:'outlet',processActions:[]});
    state.nodes.push(node);selectedId=node.id;selectedEdgeId=null;focusedLoopId=null;inspectorPage='home';globalThis.InstrumentaPanels.expand('inspector');responseChart.followNode(node);render();persist();toast(`${kinds[kind].label} añadido al diagrama.`);
  }

  const PALETTE_DRAG_TYPE='application/x-instrumentalab-symbol';
  document.querySelectorAll('[data-create]').forEach(button=>{
    button.addEventListener('click',()=>addNode(button.dataset.create));
    button.draggable=true;
    button.addEventListener('dragstart',event=>{
      event.dataTransfer.setData(PALETTE_DRAG_TYPE,button.dataset.create);
      event.dataTransfer.effectAllowed='copy';
    });
    button.addEventListener('dragend',()=>viewport.classList.remove('drop-target'));
  });
  viewport.addEventListener('dragover',event=>{
    if(!event.dataTransfer.types.includes(PALETTE_DRAG_TYPE))return;
    event.preventDefault();event.dataTransfer.dropEffect='copy';
    viewport.classList.add('drop-target');
  });
  viewport.addEventListener('dragleave',event=>{
    if(!viewport.contains(event.relatedTarget))viewport.classList.remove('drop-target');
  });
  viewport.addEventListener('drop',event=>{
    viewport.classList.remove('drop-target');
    const kind=event.dataTransfer.getData(PALETTE_DRAG_TYPE);
    if(!Object.hasOwn(kinds,kind)&&kind!=='plc')return;
    event.preventDefault();
    const rect=viewport.getBoundingClientRect();
    addNode(kind,{x:Math.max(0,Math.round((event.clientX-rect.left+viewport.scrollLeft)/zoom-62)),y:Math.max(0,Math.round((event.clientY-rect.top+viewport.scrollTop)/zoom-42))});
  });
  const componentSearch=document.querySelector('#component-search');
  const searchGroupState=new Map();
  componentSearch.addEventListener('input',()=>{
    const normalize=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const query=normalize(componentSearch.value.trim());
    let total=0;
    document.querySelectorAll('#component-library .library-group').forEach(group=>{
      if(query&&!searchGroupState.has(group))searchGroupState.set(group,group.open);
      let matches=0;
      group.querySelectorAll('[data-create]').forEach(button=>{
        button.hidden=!normalize(`${button.textContent} ${button.title}`).includes(query);
        if(!button.hidden)matches++;
      });
      group.hidden=matches===0;
      if(query)group.open=true;
      else if(searchGroupState.has(group)){group.open=searchGroupState.get(group);searchGroupState.delete(group);}
      total+=matches;
    });
    document.querySelector('#component-empty').hidden=total>0;
  });
  function addPressureExample(role, options={}) {
    if(simulationTimer)stopSimulation();
    const inlet=role==='inlet';
    let suffix=state.nodes.length+101;
    while(state.nodes.some(node=>['PL','P','PT','PIC','PCV'].some(prefix=>node.tag===`${prefix}-${suffix}`)))suffix++;
    const unit=options.unit||'kPa';
    const start=Number(options.start??100),target=Number(options.target??500);
    const trigger=Number(options.trigger??350),relief=Number(options.relief??120);
    const close=start+(trigger-start)*.32;
    const range=Math.max(target,trigger,1);
    const toCurrent=value=>4+16*value/range;
    const baseY=state.nodes.length ? Math.max(...state.nodes.map(node=>Number(node.y)||0))+470 : 170;
    const ids=Array.from({length:4},()=>crypto.randomUUID());
    const reusable=state.nodes.find(node=>node.id===options.valveChoice&&node.kind==='final'&&!state.edges.some(edge=>edge.from===node.id||edge.to===node.id));
    if(reusable)ids[3]=reusable.id;
    const pressureId=crypto.randomUUID();
    const nodes=[
      {id:ids[0],kind:'process',subtype:options.subtype||'Línea de proceso',tag:options.equipmentTag||`PL-${suffix}`,name:options.subtype==='Tanque'?'Tanque':'Línea de proceso',loopName:options.loopName||`${inlet?'Cierre de alimentación':'Descarga por presión'} · PL-${suffix}`,x:60,y:baseY,simulationMode:'variables',fixed:false,capacity:10,fill:0,inflow:0,outflow:0,variables:[
        {id:pressureId,tag:`P-${suffix}`,type:'pressure',unit,source:'manual',trendMode:'response',value:start,startValue:start,targetValue:target,reliefValue:relief,responseSeconds:5,delaySeconds:1.5},
        {id:crypto.randomUUID(),tag:`T-${suffix}`,type:'temperature',unit:'°C',source:'manual',trendMode:'static',value:28,startValue:28,targetValue:28,durationSeconds:10}
      ]},
      {id:ids[1],kind:'instrument',tag:`PT-${suffix}`,name:'Transmisor de presión',x:615,y:baseY-110,instrumentType:'sensor_transmitter',measurement:'pressure',integrated:true,fixed:false,value:4,unit:'mA',calibrationInputLow:0,calibrationInputHigh:range,calibrationInputUnit:unit,calibrationOutputLow:4,calibrationOutputHigh:20},
      {id:ids[2],kind:'controller',tag:`PIC-${suffix}`,name:'Controlador 4–20 mA',x:615,y:baseY+145,fixed:false,value:inlet?20:4,unit:'mA',controlMode:'on_off',onCurrent:toCurrent(trigger),offCurrent:toCurrent(close),activeOutput:inlet?4:20,inactiveOutput:inlet?20:4,active:false,inputLow:4,inputHigh:20,outputLow:4,outputHigh:20},
      {id:ids[3],kind:'final',tag:`PCV-${suffix}`,name:inlet?'Válvula de entrada':'Válvula de descarga',x:300,y:baseY+160,fixed:false,value:inlet?100:0,unit:'%',processRole:role,visualStyle:options.valveStyle||'classic',processActions:[]}
    ];
    if(reusable){
      reusable.processRole=role;
      reusable.visualStyle=options.valveStyle||reusable.visualStyle||'classic';
      reusable.fixed=false;
    }
    const pairs=[[0,1,'hydraulic','top','left'],[1,2,'electrical','bottom','top'],[2,3,'electrical','left','right'],...(inlet?[[3,0,'hydraulic','left','bottom']]:[[0,3,'hydraulic','bottom','left']])];
    state.nodes.push(...(reusable?nodes.slice(0,3):nodes));
    state.edges.push(...pairs.map(([from,to,medium,fromSide,toSide])=>({id:crypto.randomUUID(),from:ids[from],to:ids[to],medium,fromSide,toSide,...(from===0&&to===1?{variableId:pressureId}:{})})));
    if(inlet&&options.fluidSource&&state.nodes.some(node=>node.id===options.fluidSource&&node.kind==='process'))state.edges.push({id:crypto.randomUUID(),from:options.fluidSource,to:ids[3],medium:'hydraulic'});
    selectedId=ids[0];selectedEdgeId=null;focusedLoopId=ids[0];inspectorPage='home';globalThis.InstrumentaPanels.expand('inspector');responseChart.followNode(nodes[0]);render();persist();
    requestAnimationFrame(()=>fitCanvas(reusable?[...nodes.slice(0,3),reusable]:nodes));
    toast(`Lazo de ${inlet?'cierre de entrada':'apertura de salida'} añadido. Inicia la simulación.`);
  }
  document.querySelector('#add-pressure-example').addEventListener('click',()=>addPressureExample('outlet'));
  document.querySelector('#add-inlet-example').addEventListener('click',()=>addPressureExample('inlet'));
  const newLoopDialog=document.querySelector('#new-loop-dialog');
  const newLoopForm=document.querySelector('#new-loop-form');
  function updateLoopFluidFields(){
    const inlet=newLoopForm.elements.role.value==='inlet';
    const source=state.nodes.find(node=>node.id===newLoopForm.elements.fluidSource.value&&node.kind==='process');
    document.querySelector('#loop-fluid-source-field').hidden=!inlet;
    document.querySelector('#loop-fluid-explanation').textContent=inlet
      ?source?`La válvula recibe fluido de ${source.tag} y alimenta el equipo creado. ${Number(source.outflow)>0?'El caudal visible usa su salida nominal.':'Su salida nominal es 0: configúrala en Fluido para ver caudal.'}`:'La válvula alimenta el equipo creado desde una fuente externa. Configura una entrada nominal si quieres ver caudal.'
      :'El fluido sale del equipo creado y atraviesa la válvula. La flecha hidráulica mostrará esa dirección.';
  }
  document.querySelector('#new-loop-button').addEventListener('click',()=>{
    closeLoopGuide();
    newLoopForm.reset();newLoopForm.elements.unit.dataset.previous='kPa';
    newLoopForm.querySelector('.guide-advanced').open=false;
    let candidate=state.nodes.length+101;
    while(state.nodes.some(node=>node.tag===`PL-${candidate}`))candidate++;
    newLoopForm.elements.equipmentTag.value=`PL-${candidate}`;
    newLoopForm.elements.loopName.value=`Control de presión · PL-${candidate}`;
    const freeValves=state.nodes.filter(node=>node.kind==='final'&&!state.edges.some(edge=>edge.from===node.id||edge.to===node.id));
    newLoopForm.elements.valveChoice.innerHTML='<option value="">Crear una válvula nueva</option>'+freeValves.map(node=>`<option value="${escapeHtml(node.id)}">Usar ${escapeHtml(node.tag)} · sin conexiones</option>`).join('');
    newLoopForm.elements.fluidSource.innerHTML='<option value="">Alimentación externa</option>'+state.nodes.filter(node=>node.kind==='process').map(node=>`<option value="${escapeHtml(node.id)}">${escapeHtml(node.tag)} · salida ${escapeHtml(Number(node.outflow)||0)} m³/h</option>`).join('');
    updateLoopFluidFields();
    document.querySelector('#new-loop-error').hidden=true;
    newLoopDialog.showModal();
  });
  document.querySelector('#cancel-new-loop').addEventListener('click',()=>newLoopDialog.close());
  newLoopForm.elements.role.addEventListener('change',updateLoopFluidFields);
  newLoopForm.elements.fluidSource.addEventListener('change',updateLoopFluidFields);
  newLoopForm.elements.subtype.addEventListener('change',event=>{
    const field=newLoopForm.elements.equipmentTag;
    if(!/^(PL|TK)-\d+$/i.test(field.value))return;
    const prefix=event.target.value==='Tanque'?'TK':'PL';
    let candidate=state.nodes.length+101;
    while(state.nodes.some(node=>node.tag===`${prefix}-${candidate}`))candidate++;
    field.value=`${prefix}-${candidate}`;
    if(newLoopForm.elements.loopName.value.startsWith('Control de presión · '))newLoopForm.elements.loopName.value=`Control de presión · ${field.value}`;
  });
  newLoopForm.elements.unit.addEventListener('change',event=>{
    const previous=event.target.dataset.previous||'kPa',next=event.target.value;
    for(const key of ['start','target','trigger','relief']){
      const field=newLoopForm.elements[key];
      const converted=convertResult({value:Number(field.value),unit:previous},next);
      if(converted)field.value=String(Number(converted.value.toFixed(2)));
    }
    event.target.dataset.previous=next;
  });
  newLoopForm.addEventListener('invalid',event=>{event.target.closest('details')?.setAttribute('open','');},true);
  newLoopForm.addEventListener('submit',event=>{
    event.preventDefault();
    const data=Object.fromEntries(new FormData(newLoopForm));
    const start=Number(data.start),target=Number(data.target),trigger=Number(data.trigger),relief=Number(data.relief);
    const error=document.querySelector('#new-loop-error');
    let message='';
    if(!data.equipmentTag.trim()||!data.loopName.trim())message='Indica un nombre y una etiqueta válidos.';
    else if(state.nodes.some(node=>node.tag.toLowerCase()===data.equipmentTag.trim().toLowerCase()))message='La etiqueta del equipo ya existe.';
    else if(![start,target,trigger,relief].every(Number.isFinite)||start<0||relief<0||!(start<trigger&&trigger<target))message='Usa presión inicial < umbral de actuación < presión objetivo, sin valores negativos.';
    else if(relief>=trigger)message='La presión con la acción aplicada debe ser menor que el umbral de actuación.';
    if(message){if(!message.includes('etiqueta'))newLoopForm.querySelector('.guide-advanced').open=true;error.textContent=message;error.hidden=false;return;}
    error.hidden=true;newLoopDialog.close();
    addPressureExample(data.role,{...data,equipmentTag:data.equipmentTag.trim(),loopName:data.loopName.trim(),start,target,trigger,relief});
  });
  document.querySelector('#save-button').addEventListener('click',()=>persist(true));
  const projectSettingsDialog=document.querySelector('#project-settings-dialog');
  function syncVisualModeButton(){
    const button=document.querySelector('#visual-mode-toggle');
    const animated=state.visualLevel==='animated';
    button.textContent=animated?'Animación: sí':'Animación: no';
    button.setAttribute('aria-pressed',String(animated));
  }
  document.querySelector('#visual-mode-toggle').addEventListener('click',()=>{
    state.visualLevel=state.visualLevel==='animated'?'state':'animated';
    syncVisualModeButton();updateVisualStates();persist();
  });
  document.querySelector('#project-settings-button').addEventListener('click',()=>{
    document.querySelector('.project-menu').open=false;
    projectSettingsDialog.querySelector(`input[value="${state.visualLevel==='animated'?'animated':'state'}"]`).checked=true;
    projectSettingsDialog.showModal();
  });
  projectSettingsDialog.querySelectorAll('input[name="visualLevel"]').forEach(input=>input.addEventListener('change',()=>{
    if(!input.checked)return;
    state.visualLevel=input.value==='animated'?'animated':'state';
    syncVisualModeButton();updateVisualStates();persist();
  }));
  document.querySelector('#export-button').addEventListener('click',()=>{
    const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='instrumentalab-diagrama.json';a.click();URL.revokeObjectURL(url);toast('Copia del diagrama descargada.');
  });
  document.querySelector('#import-button').addEventListener('click',()=>document.querySelector('#import-file').click());
  document.querySelector('#import-file').addEventListener('change',async event=>{
    const file=event.target.files?.[0];if(!file)return;
    try{const candidate=JSON.parse(await file.text());if(!Array.isArray(candidate.nodes)||!Array.isArray(candidate.edges))throw new Error();stopSimulation();state=normalizeState(candidate);selectedId=null;selectedEdgeId=null;focusedLoopId=null;eventState.clear();responseChart.reset();render();persist();updateSimulateButton();toast('Diagrama importado.');}
    catch{toast('El archivo no contiene un diagrama válido.');}event.target.value='';
  });
  document.querySelector('#clear-board').addEventListener('click',()=>{if(!confirm('¿Crear un diagrama nuevo? Esto reemplazará el diagrama guardado en este navegador.'))return;stopSimulation();state={nodes:[],edges:[],elapsedSeconds:0,visualLevel:state.visualLevel};selectedId=null;selectedEdgeId=null;focusedLoopId=null;pendingFrom=null;eventState.clear();responseChart.reset();showEmptyInspector();render();persist();updateSimulateButton();toast('Diagrama nuevo creado.');});
  document.querySelector('#simulate').addEventListener('click',()=>{
    if (simulationTimer) stopSimulation(); else startSimulation();
  });
  document.querySelector('#step-simulation').addEventListener('click',()=>{
    if(simulationTimer||!canSimulate())return;
    if(state.elapsedSeconds===0&&responseChart.events.length===0)beginSimulationTrace();
    advanceSimulation(.25);refreshLiveValues();persist(false,false);updateSimulateButton();
    document.querySelector('#status-message').textContent=`Paso manual · ${state.elapsedSeconds.toFixed(2)} s`;
  });
  document.querySelector('#reset-scenario').addEventListener('click',()=>{
    for(const node of state.nodes){
      if(node.kind==='process')for(const variable of node.variables||[]){
        if(variable.trendMode==='response')new FirstOrderPressureResponse(variable).reset();
        else new VariableTrend(variable).reset();
      }
      if(node.kind==='controller'&&node.controlMode==='on_off')node.active=false;
    }
    simulationClock.reset();simulationLastTime=performance.now();
    state.elapsedSeconds=0;eventState.clear();responseChart.reset();refreshLiveValues();responseChart.setRunning(Boolean(simulationTimer));persist(false,false);updateSimulateButton();toast('Escenario y reloj reiniciados.');
  });
  function beginSimulationTrace() {
    eventState.clear();
    for(const loop of analyzeLoops(state,new DiagramDiagnostics(state).check())){
      eventState.set(loop.process.id,{
        active:loop.controller?.active??false,
        opening:loop.valve?valueOf(loop.valve)?.value:null,
        pressure:loop.pressure?Number(loop.pressure.value):null,
        falling:false
      });
    }
    for(const controller of state.nodes.filter(node=>node.kind==='controller'&&node.controlMode==='plc'))for(const edge of edgesOut(controller.id)){
      if(nodeById(edge.to)?.kind==='final')eventState.set(`plc:${controller.id}:${edge.to}`,plcOutput(controller,edge.to)?.active??null);
    }
    responseChart.revealForFirstRun();
    responseChart.recordEvent({time:Number(state.elapsedSeconds)||0,message:'Prueba iniciada; observa la presión y la señal de salida.'});
  }
  function captureSimulationEvents() {
    for(const loop of analyzeLoops(state,new DiagramDiagnostics(state).check())){
      if(!loop.processVariable||!loop.transmitter||!loop.controller||!loop.valve)continue;
      const previous=eventState.get(loop.process.id)||{active:loop.controller.active,opening:valueOf(loop.valve)?.value,pressure:loop.pressure?Number(loop.pressure.value):null,falling:false};
      const output=valueOf(loop.controller);
      const opening=valueOf(loop.valve)?.value;
      const pressure=loop.pressure?Number(loop.pressure.value):null;
      const transmitter=valueOf(loop.transmitter);
      const active=Boolean(loop.controller.active);
      const {events,next}=transitionEvents(previous,{active,opening,pressure},loop.controller.controlMode);
      if(events.includes('controller-on')||events.includes('controller-off')){
        const threshold=active?loop.controller.onCurrent:loop.controller.offCurrent;
        responseChart.recordEvent({time:state.elapsedSeconds,loopId:loop.process.id,message:`${loop.transmitter.tag} entrega ${formatValue(transmitter)} (${formatValue(transmitter?.engineering)}); ${loop.controller.tag} ${active?'activa':'libera'} el umbral ${Number(threshold).toFixed(2)} mA y ordena ${formatValue(output)}.`});
      }
      const role=flowRouting.valveRoles(state,loop.process.id).find(item=>item.valve.id===loop.valve.id)?.role||loop.valve.processRole||'outlet';
      if(events.includes('valve-moved'))responseChart.recordEvent({time:state.elapsedSeconds,loopId:loop.process.id,message:`${loop.valve.tag}: ${opening>previous.opening?'abrió':'cerró'} hasta ${opening.toFixed(0)} %. Acción: ${role==='inlet'?'alimentación':'descarga'}.`});
      const relieving=role==='inlet'?opening<100:opening>0;
      if(events.includes('pressure-falling')&&loop.pressure?.trendMode==='response'&&loop.ready&&relieving){
        responseChart.recordEvent({time:state.elapsedSeconds,loopId:loop.process.id,message:`${loop.pressure.tag}: la presión comenzó a descender tras la demora configurada (${Number(loop.pressure.delaySeconds||0).toFixed(2)} s).`});
      }
      if(!loop.ready||!relieving)next.falling=false;
      eventState.set(loop.process.id,next);
    }
    for(const controller of state.nodes.filter(node=>node.kind==='controller'&&node.controlMode==='plc'))for(const edge of edgesOut(controller.id)){
      const target=nodeById(edge.to);
      if(target?.kind!=='final')continue;
      const key=`plc:${controller.id}:${target.id}`;
      const previous=eventState.get(key);
      const output=plcOutput(controller,target.id);
      const active=output?.active??null;
      if(active!==null&&active!==previous)responseChart.recordEvent({time:state.elapsedSeconds,message:`${controller.tag} ${active?'activó':'desactivó'} ${target.tag}: ${formatValue(output)}. La válvula responde a esa orden.`});
      eventState.set(key,active);
    }
  }
  function canSimulate() {
    const invalid=new DiagramDiagnostics(state).check().filter(issue=>issue.code==='pressure-model'||issue.code==='pressure-model-actuators');
    if(invalid.length){document.querySelector('#diagnostics-list').hidden=false;document.querySelector('#diagnostics-toggle').setAttribute('aria-expanded','true');toast('Corrige el modelo de presión antes de simular.');return false;}
    return true;
  }
  function startSimulation() {
    if(!canSimulate())return;
    const issueCount=new DiagramDiagnostics(state).check().length;
    if(state.elapsedSeconds===0&&responseChart.events.length===0)beginSimulationTrace();
    simulationClock.reset();
    simulationLastTime = performance.now();
    simulationTimer = setInterval(() => {
      const now = performance.now();
      if(document.hidden){simulationLastTime=now;document.querySelector('#status-message').textContent='Simulación pausada · pestaña inactiva';return;}
      const elapsed = Math.max(0, (now - simulationLastTime) / 1000);
      simulationLastTime = now;
      const steps=simulationClock.advance(elapsed,advanceSimulation);
      if(steps){refreshLiveValues();persist(false,false);}
      if(simulationClock.pending>=simulationClock.stepSeconds)document.querySelector('#status-message').textContent=`Recuperando pasos · ${simulationClock.pending.toFixed(1)} s pendientes`;
    }, 100);
    responseChart.setRunning(true);
    document.querySelector('#step-simulation').disabled=true;
    updateSimulateButton();
    renderLoopGuide(analyzeLoops(state,new DiagramDiagnostics(state).check()));
    document.querySelector('#status-message').textContent = 'Simulación · paso fijo 0,25 s';
    toast(issueCount?`Simulación con ${issueCount} diagnóstico(s); algunas señales pueden no responder.`:'Simulación iniciada con pasos fijos de 0,25 s.');
  }
  function updateSimulateButton() {
    document.querySelector('#simulate').innerHTML=simulationTimer?'<span>Ⅱ</span> Pausar':`${icon('play')} ${(state.elapsedSeconds||0)>0?'Continuar':'Simular'}`;
  }
  function stopSimulation() {
    if (simulationTimer) clearInterval(simulationTimer);
    simulationTimer = null;
    simulationLastTime = null;
    responseChart.setRunning(false);
    document.querySelector('#step-simulation').disabled=false;
    updateSimulateButton();
    renderLoopGuide(analyzeLoops(state,new DiagramDiagnostics(state).check()));
    document.querySelector('#status-message').textContent = 'Simulación pausada';
  }
  document.addEventListener('visibilitychange',()=>{
    if(!simulationTimer)return;
    simulationLastTime=performance.now();
    document.querySelector('#status-message').textContent=document.hidden
      ? 'Simulación pausada · pestaña inactiva'
      : 'Simulación reanudada · paso fijo 0,25 s';
  });
  function advanceSimulation(seconds) {
    state.elapsedSeconds = (state.elapsedSeconds || 0) + seconds;
    const processes=state.nodes.filter(node=>node.kind==='process');
    const actuationAtStart=new Map(processes.map(process=>[process.id,processControlInputs(process)]));
    const finalAtStart=new Map(state.nodes.filter(node=>node.kind==='final').map(final=>[final.id,valueOf(final)?.value]));
    for (const process of processes) {
      const actuation=actuationAtStart.get(process.id);
      for(const variable of process.variables||[]){
        if(variable.trendMode==='response'&&variable.type==='pressure'&&!process.fixed){
          const opening=actuation.inletConnected?actuation.inletOpening:actuation.outletOpening;
          new FirstOrderPressureResponse(variable).advance(seconds,opening,actuation.inletConnected?'inlet':'outlet');
        } else new VariableTrend(variable).advance(seconds);
      }
      if(process.simulationMode==='volume') {
        let inputFlow = Number(process.inflow) || 0;
        const flowInput = edgesIn(process.id).map(edge => nodeById(edge.from)).find(node => node?.kind==='instrument'&&magnitudeType(node)==='flow');
        if (flowInput) {
          const result = valueOf(flowInput);
          const flow=result?.engineering||result;
          if (flow?.value != null) inputFlow = toM3PerHour(Number(flow.value), flow.unit);
        }
        const routed=flowRouting.routedFlow(state,process.id,final=>finalAtStart.get(final.id));
        const hasRoutedSource=state.edges.some(edge=>edge.medium==='hydraulic'&&edge.to===process.id&&nodeById(edge.from)?.kind==='final'&&flowRouting.fluidLinks(state,edge.from).sources.length);
        inputFlow*=hasRoutedSource?1:actuation.inletOpening/100;
        inputFlow+=routed;
        const outputFlow=flowRouting.sourceOutflow(state,process.id,final=>finalAtStart.get(final.id))??(Number(process.outflow)||0)*(actuation.outletConnected?actuation.outletOpening/100:1);
        const delta = ((inputFlow - outputFlow) * seconds / 3600) / (Number(process.capacity) || 1) * 100;
        if (!process.fixed) process.fill = Math.max(0, Math.min(100, (Number(process.fill) || 0) + delta));
      }
      for(const {valve:final} of flowRouting.valveRoles(state,process.id)){
        const opening=finalAtStart.get(final.id);
        if(opening===undefined)continue;
        for(const action of final.processActions||[])new ProcessAction(process,action).apply(opening,seconds);
      }
    }
    captureSimulationEvents();
    responseChart.record(state.elapsedSeconds||0,true);
  }
  function processFlowReading(process){
    const instrument=edgesIn(process.id).map(edge=>nodeById(edge.from)).find(node=>node?.kind==='instrument'&&magnitudeType(node)==='flow');
    const measured=instrument&&valueOf(instrument);
    if(measured?.engineering?.value!==undefined)return measured.engineering;
    if(measured?.value!==undefined&&baseMagnitude(measured.value,measured.unit).dimension==='flow')return measured;
    if(process.simulationMode==='volume'){
      const controls=processControlInputs(process);
      const routed=flowRouting.routedFlow(state,process.id,final=>valueOf(final)?.value);
      const hasRoutedSource=state.edges.some(edge=>edge.medium==='hydraulic'&&edge.to===process.id&&nodeById(edge.from)?.kind==='final'&&flowRouting.fluidLinks(state,edge.from).sources.length);
      const input=(Number(process.inflow)||0)*(hasRoutedSource?1:controls.inletOpening/100)+routed;
      const output=flowRouting.sourceOutflow(state,process.id,final=>valueOf(final)?.value)??(Number(process.outflow)||0)*(controls.outletConnected?controls.outletOpening/100:1);
      if(Math.max(input,output)>0)return {value:Math.max(input,output),unit:'m³/h'};
    }
    const variable=(process.variables||[]).find(item=>item.type==='flow');
    const reading=variable&&new ProcessVariableSource(process,variable).read();
    if(reading?.value!==undefined)return reading;
    const routedIn=edgesIn(process.id).filter(edge=>edge.medium==='hydraulic'&&nodeById(edge.from)?.kind==='final')
      .reduce((sum,edge)=>sum+flowRouting.valveFlow(state,edge.from,final=>valueOf(final)?.value),0);
    const routedOut=flowRouting.sourceOutflow(state,process.id,final=>valueOf(final)?.value)||0;
    if(Math.max(routedIn,routedOut)>0)return {value:Math.max(routedIn,routedOut),unit:'m³/h'};
    if(process.simulationMode==='volume')return {value:0,unit:'m³/h'};
    return null;
  }
  function needleFraction(node,reading){
    const engineering=reading?.engineering||reading;
    if(engineering?.value===undefined)return null;
    const calibrated=['transmitter','sensor_transmitter'].includes(node.instrumentType);
    const unit=calibrated?node.calibrationInputUnit:node.unit||engineering.unit;
    const converted=convertResult(engineering,unit);
    const low=Number(calibrated?node.calibrationInputLow:node.displayLow??0);
    const high=Number(calibrated?node.calibrationInputHigh:node.displayHigh??100);
    if(!converted||!Number.isFinite(low)||!Number.isFinite(high)||high<=low)return null;
    return visual.normalizedRatio(converted.value,low,high);
  }
  function updateVisualStates(){
    document.body.dataset.visualLevel=state.visualLevel==='animated'?'animated':'state';
    const elements=new Map(Array.from(canvas.querySelectorAll('.node')).map(element=>[element.dataset.id,element]));
    const paths=new Map(Array.from(svg.querySelectorAll('.edge[data-edge]')).map(path=>[path.dataset.edge,path]));
    const labels=new Map(Array.from(svg.querySelectorAll('.edge-label[data-edge]')).map(label=>[label.dataset.edge,label]));
    for(const node of state.nodes){
      const element=elements.get(node.id);if(!element)continue;
      const reading=currentValue(node),status=element.querySelector('.node-state-readout');
      let detail='';
      if(node.kind==='process'){
        element.style.setProperty('--fill-ratio',String(visual.fillRatio(processFill(node))));
        const flow=processFlowReading(node);
        const flowActive=visual.hasFlow(flow);
        element.classList.toggle('has-flow',Boolean(flowActive));
        if(node.simulationMode==='volume')detail=flowActive?`Flujo ${formatValue(flow,0)}`:'Sin flujo';
        else if(flowActive)detail=`Flujo ${formatValue(flow,0)}`;
        else {
          const pressure=(node.variables||[]).find(variable=>variable.type==='pressure');
          if(pressure)detail=`P ${formatValue(new ProcessVariableSource(node,pressure).read(),0)}`;
        }
      } else if(node.kind==='instrument'){
        const fraction=!isSwitch(node)?needleFraction(node,reading):null;
        element.style.setProperty('--needle-angle',`${fraction===null?-65:visual.needleAngle(fraction)}deg`);
        element.classList.toggle('is-active',reading?.on===true);
        if(isSwitch(node))detail=reading?.on===undefined?'Sin contacto':`Contacto ${reading.on?'ON':'OFF'}`;
        else if(fraction===null&&reading?.value!==undefined)detail='Revisa la escala';
        else if(reading?.engineering)detail=`Mide ${formatValue(reading.engineering,0)}`;
        else if(reading?.value!==undefined)detail='Lectura disponible';
        else detail='Sin lectura';
      } else if(node.kind==='controller'){
        if(node.controlMode==='plc'){
          const count=plcOutputCount(node);
          element.classList.toggle('is-active',count.active>0);
          detail=`${count.active}/${count.total} salidas ON`;
          element.querySelector('.node-value').textContent=count.total?`${count.active}/${count.total} ON`:'Sin salidas';
        } else {
          element.classList.toggle('is-active',Boolean(node.active));
          detail=node.controlMode==='on_off'?`Orden ${node.active?'ON':'OFF'}`:reading?'Señal activa':'Sin señal';
        }
      } else if(node.kind==='final'){
        const opening=Number(reading?.value);
        const available=reading?.value!==undefined&&Number.isFinite(opening);
        element.style.setProperty('--valve-lift',`${available?visual.valveLift(opening):0}px`);
        element.style.setProperty('--gate-lift',`${available?visual.valveGateLift(opening):0}px`);
        element.classList.toggle('is-active',available&&opening>0);
        detail=available?opening<=0?'Cerrada':opening>=100?'Abierta':`Abierta ${opening.toFixed(0)} %`:'Sin orden';
      }
      if(status)status.textContent=detail;
    }
    for(const edge of state.edges){
      const path=paths.get(edge.id);
      if(!path||path.classList.contains('invalid'))continue;
      const source=nodeById(edge.from),target=nodeById(edge.to);
      const fluidEdge=edge.medium==='hydraulic'&&(source?.kind==='process'&&target?.kind==='final'||source?.kind==='final'&&target?.kind==='process');
      if(fluidEdge){
        const valve=source?.kind==='final'?source:target;
        const flow=flowRouting.valveFlow(state,valve.id,final=>valueOf(final)?.value);
        const label=labels.get(edge.id);
        if(label)label.textContent=`${flow.toFixed(1)} m³/h`;
        path.classList.toggle('flowing',flow>0);
        path.classList.toggle('live-signal',flow>0);
        continue;
      }
      let reading=null;
      if(source?.kind==='process'){
        const variable=processVariableById(source,edge.variableId);
        reading=variable?new ProcessVariableSource(source,variable).read():null;
      } else if(source?.kind==='controller'&&source.controlMode==='plc'&&target?.kind==='final')reading=plcOutput(source,target.id);
      else reading=currentValue(source);
      const label=labels.get(edge.id);
      if(label&&source?.kind==='controller'&&source.controlMode==='plc'&&target?.kind==='final')label.textContent=reading?formatValue(reading,0):'sin señal';
      else if(label&&source?.kind==='instrument'&&isSwitch(source))label.textContent=reading?.on===undefined?'sin señal':reading.on?'ON':'OFF';
      const active=typeof reading?.active==='boolean'?reading.active:reading?.on===true||reading?.value!==undefined&&(
        edge.medium==='electrical'||edge.medium==='wireless'||edge.medium==='pneumatic'
          ?Number(reading.value)>4:Math.abs(Number(reading.value))>0);
      path.classList.toggle('live-signal',Boolean(active));
      path.classList.toggle('flowing',source?.kind==='process'&&edge.medium==='hydraulic'&&processVariableById(source,edge.variableId)?.type==='flow'&&visual.hasFlow(reading));
    }
    if(selectedId){
      const selected=nodeById(selectedId);
      if(selected?.controlMode==='plc')for(const row of inspector.querySelectorAll('.plc-output')){
        const rule=selected.plcOutputs?.find(item=>item.id===row.dataset.ruleId);
        const output=rule&&plcOutput(selected,rule.targetId);
        const label=row.querySelector('.plc-output-heading span');
        if(label)label.textContent=output?output.active?'ON':'OFF':'Sin señal';
      }
    }
  }
  function refreshLiveValues() {
    const live=inspector.querySelector('[data-inspector-reading]'),current=nodeById(selectedId);
    if(live&&current)live.textContent=current.kind==='process'?`${(current.variables||[]).length} variables`:current.controlMode==='plc'&&!current.fixed?`${plcOutputCount(current).active}/${plcOutputCount(current).total} salidas ON`:formatValue(currentValue(current));
    if(current&&inspector.querySelector('[data-trace-input]')){
      const trace=traceFor(current);
      inspector.querySelector('[data-trace-input]').textContent=trace.input;
      inspector.querySelector('[data-trace-output]').textContent=trace.output;
    }
    for(const node of state.nodes) {
      const element=Array.from(canvas.querySelectorAll('.node')).find(card=>card.dataset.id===node.id);
      if(!element)continue;
      const result=currentValue(node);
      element.title=`${node.tag} · ${node.name} · ${descriptor(node)}`;
      element.querySelector('.node-value').textContent=node.kind==='process'&&node.simulationMode!=='volume'?`${(node.variables||[]).length} variables`:formatValue(result);
    }
    const selected=nodeById(selectedId);
    if(selected?.kind==='process') {
      inspector.querySelectorAll('.object-variable').forEach(row=>{
        const variable=processVariableById(selected,row.dataset.variableId);
        const output=row.querySelector('.object-variable-reading');
        if(variable&&output)output.textContent=formatValue(new ProcessVariableSource(selected,variable).read());
        const currentField=row.querySelector('input[name="value"]');
        if(variable&&currentField&&document.activeElement!==currentField)currentField.value=String(variable.value);
      });
      const display=inspector.querySelector('.calculated-box b');
      const actuationDisplay=inspector.querySelector('.actuation-readout');
      if(selected.simulationMode==='volume') {
        if(display)display.textContent=`${((Number(selected.capacity)||0)*processFill(selected)/100).toFixed(2)} m³ · ${processFill(selected).toFixed(1)} % lleno`;
        if(actuationDisplay) {
          const action=processControlInputs(selected);
          const inlet=(Number(selected.inflow)||0)*action.inletOpening/100;
          const outlet=(Number(selected.outflow)||0)*(action.outletConnected?action.outletOpening/100:1);
          actuationDisplay.textContent=`Entrada efectiva ${inlet.toFixed(2)} · salida efectiva ${outlet.toFixed(2)} m³/h`;
        }
      }
    }
    responseChart.record(state.elapsedSeconds||0);
    updateVisualStates();
    if(simulationTimer)document.querySelector('#status-message').textContent=`Simulación · ${Math.floor(state.elapsedSeconds)} s simulados`;
  }
  document.querySelector('#zoom-in').addEventListener('click',()=>setZoom(Math.min(1.4,zoom+.1)));
  document.querySelector('#zoom-out').addEventListener('click',()=>setZoom(Math.max(.15,zoom-.1)));
  document.querySelector('#fit-canvas').addEventListener('click',()=>fitCanvas());
  function setZoom(value){zoom=value;canvas.style.transform=`scale(${zoom})`;document.querySelector('#zoom-label').textContent=`${Math.round(zoom*100)}%`;}
  function fitCanvas(nodes=state.nodes){
    if(!nodes.length){setZoom(1);viewport.scrollTo({left:0,top:0});return;}
    const minX=Math.min(...nodes.map(node=>Number(node.x)||0));
    const minY=Math.min(...nodes.map(node=>Number(node.y)||0));
    const maxX=Math.max(...nodes.map(node=>{
      const symbol=canvas.querySelector(`.node[data-id="${CSS.escape(node.id)}"]`);
      return (Number(node.x)||0)+(symbol?.offsetWidth||124);
    }));
    const maxY=Math.max(...nodes.map(node=>{
      const card=Array.from(canvas.querySelectorAll('.node')).find(element=>element.dataset.id===node.id);
      return (Number(node.y)||0)+(card?.offsetHeight||180);
    }));
    const factor=Math.min(1,Math.max(.15,Math.min((viewport.clientWidth-36)/(maxX-minX+36),(viewport.clientHeight-36)/(maxY-minY+36))));
    setZoom(factor);
    viewport.scrollTo({left:Math.max(0,minX*factor-18),top:Math.max(0,minY*factor-18),behavior:'smooth'});
  }
  function applyTheme(theme) {
    const dark=theme==='dark';
    document.body.dataset.theme=dark?'dark':'light';
    const button=document.querySelector('#theme-toggle');
    button.textContent=dark?'☀':'☾';
    button.setAttribute('aria-label',dark?'Activar modo claro':'Activar modo oscuro');
    button.title=dark?'Activar modo claro':'Activar modo oscuro';
  }
  const savedTheme=localStorage.getItem(THEME_KEY);
  applyTheme(savedTheme||'light');
  document.querySelector('#theme-toggle').addEventListener('click',()=>{
    const next=document.body.dataset.theme==='dark'?'light':'dark';
    localStorage.setItem(THEME_KEY,next);
    applyTheme(next);
  });

  render();
  requestAnimationFrame(()=>fitCanvas());
  if(!localStorage.getItem(STORAGE_KEY))persist();
})();
