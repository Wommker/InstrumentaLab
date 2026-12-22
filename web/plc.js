/* PLC didáctico: condiciones declarativas sobre entradas conectadas, una salida por actuador. */
(() => {
  'use strict';
  function createOutput(targetId, sourceId = '') {
    return {id:globalThis.crypto?.randomUUID?.()||`plc-${Date.now()}-${Math.random()}`,targetId,combine:'all',
      conditions:sourceId?[createCondition(sourceId)]:[],onCurrent:20,offCurrent:4};
  }
  function createCondition(sourceId = '', digital = false) {
    return {id:globalThis.crypto?.randomUUID?.()||`condition-${Date.now()}-${Math.random()}`,
      sourceId,operator:digital?'on':'above',threshold:12};
  }
  function evaluateOutput(output, readInput) {
    if(!output||!Array.isArray(output.conditions)||!output.conditions.length)return null;
    if(!['all','any'].includes(output.combine))return null;
    const results=[];
    for(const condition of output.conditions) {
      if(!condition.sourceId)return null;
      const reading=readInput(condition.sourceId);
      if(!reading)return null;
      if(condition.operator==='on'||condition.operator==='off') {
        if(typeof reading.on!=='boolean')return null;
        results.push(reading.on===(condition.operator==='on'));
      } else {
        if(!['above','below'].includes(condition.operator))return null;
        if(!Number.isFinite(Number(condition.threshold))||reading.value===undefined)return null;
        const current=globalThis.InstrumentaSimulation?.convertResult
          ? globalThis.InstrumentaSimulation.convertResult(reading,'mA')
          : reading.unit==='mA'?reading:null;
        if(!current||!Number.isFinite(current.value))return null;
        results.push(condition.operator==='below'?current.value<=Number(condition.threshold):current.value>=Number(condition.threshold));
      }
    }
    const active=output.combine==='any'?results.some(Boolean):results.every(Boolean);
    const value=Number(active?output.onCurrent:output.offCurrent);
    return Number.isFinite(value)&&value>=4&&value<=20?{value,unit:'mA',active}:null;
  }
  const api={createOutput,createCondition,evaluateOutput};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  globalThis.InstrumentaPLC=api;
})();
