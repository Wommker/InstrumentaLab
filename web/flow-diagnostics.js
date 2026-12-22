/* Validación estática del diagrama; no altera el estado ni ejecuta el simulador. */
(() => {
  'use strict';
  const {baseMagnitude}=globalThis.InstrumentaSimulation || require('./simulation.js');
  const expectedMediums={
    'process>instrument':['hydraulic','pneumatic','mechanical'],
    'process>final':['hydraulic'],
    'instrument>instrument':['electrical','wireless','pneumatic'],
    'instrument>process':['hydraulic'],
    'instrument>controller':['electrical','wireless','pneumatic'],
    'controller>controller':['electrical','wireless','pneumatic'],
    'controller>final':['electrical','wireless','pneumatic'],
    'final>process':['mechanical','hydraulic','pneumatic']
  };
  const magnitude=node=>String(node?.measurement||'').replace(/^switch_/,'');
  class DiagramDiagnostics {
    constructor(state) {this.state=state;}
    check() {
      const issues=[], nodes=new Map(this.state.nodes.map(node=>[node.id,node]));
      const add=(code,message,nodeId=null,edgeId=null)=>issues.push({code,message,nodeId,edgeId,severity:'error'});
      for(const edge of this.state.edges){
        const from=nodes.get(edge.from),to=nodes.get(edge.to);
        if(!from||!to){add('missing-card','La conexión apunta a un símbolo inexistente.',to?.id||from?.id||null,edge.id);continue;}
        const route=`${from.kind}>${to.kind}`, allowed=expectedMediums[route];
        if(!allowed||!allowed.includes(edge.medium))add('incompatible-connection',`${from.tag} → ${to.tag}: ${edge.medium||'sin medio'} no es una conexión compatible.`,to.id,edge.id);
        if(from.kind==='process'&&to.kind==='instrument'){
          const variable=from.variables?.find(item=>item.id===edge.variableId);
          if(!variable)add('missing-variable',`${from.tag} → ${to.tag}: selecciona una variable de origen.`,to.id,edge.id);
          else if(variable.type!==magnitude(to))add('incompatible-variable',`${to.tag} mide ${magnitude(to)}, pero ${variable.tag} es ${variable.type}.`,to.id,edge.id);
        }
        if(to.kind==='instrument'&&from.kind==='instrument'&&magnitude(to)!==magnitude(from))add('incompatible-variable',`${from.tag} y ${to.tag} miden magnitudes diferentes.`,to.id,edge.id);
        if(from.kind==='instrument'&&to.kind==='process'&&(magnitude(from)!=='flow'||from.instrumentType==='switch'))add('incompatible-variable',`${from.tag} debe medir caudal para alimentar el balance de ${to.tag}.`,from.id,edge.id);
        if(to.kind==='controller'&&!(from.kind==='instrument'&&(
          ['transmitter','sensor_transmitter'].includes(from.instrumentType)||to.controlMode==='plc'&&from.instrumentType==='switch')))
          add('not-current',to.controlMode==='plc'?`${to.tag} recibe transmisores en mA o switches eléctricos ON/OFF.`:`${to.tag} necesita 4–20 mA de un transmisor.`,to.id,edge.id);
        if(to.kind==='final'&&from.kind!=='controller'&&!(from.kind==='process'&&edge.medium==='hydraulic'))add('not-control-output',`${to.tag} necesita la salida de un controlador.`,to.id,edge.id);
        if(from.kind==='final'&&to.kind==='process'&&edge.medium==='mechanical'&&!to.variables?.some(variable=>variable.trendMode==='response')&&!from.processActions?.some(action=>action.processId===to.id))add('missing-action',`${from.tag} está conectada a ${to.tag}, pero no tiene una acción configurada para ese objeto.`,from.id,edge.id);
        if(from.kind==='process'&&to.kind==='final'&&edge.medium==='hydraulic'&&from.simulationMode!=='volume'&&!from.variables?.some(variable=>variable.trendMode==='response')&&!from.processActions?.some(action=>action.processId===from.id))add('missing-action',`${to.tag} controla la salida de ${from.tag}, pero no hay balance ni respuesta de presión configurada.`,to.id,edge.id);
      }
      for(const node of this.state.nodes){
        if(node.kind==='final'){
          const sources=this.state.edges.filter(edge=>edge.medium==='hydraulic'&&edge.to===node.id&&nodes.get(edge.from)?.kind==='process');
          const destinations=this.state.edges.filter(edge=>edge.medium==='hydraulic'&&edge.from===node.id&&nodes.get(edge.to)?.kind==='process');
          if(sources.length>1||destinations.length>1)add('fluid-route-ambiguous',`${node.tag}: usa un origen y un destino hidráulico como máximo.`,node.id);
          if(sources.some(source=>destinations.some(destination=>destination.to===source.from)))add('fluid-route-cycle',`${node.tag}: el origen y destino del fluido no pueden ser el mismo equipo.`,node.id);
        }
        if(['instrument','controller','final'].includes(node.kind)&&!node.fixed&&!this.state.edges.some(edge=>edge.to===node.id&&(node.kind!=='final'||nodes.get(edge.from)?.kind==='controller')))add('no-source',`${node.tag} no tiene señal de origen; conecta un símbolo o fuerza un valor de prueba.`,node.id);
        if(node.kind==='instrument'&&['transmitter','sensor_transmitter'].includes(node.instrumentType)){
          const low=Number(node.calibrationInputLow),high=Number(node.calibrationInputHigh),outLow=Number(node.calibrationOutputLow),outHigh=Number(node.calibrationOutputHigh);
          if(![low,high,outLow,outHigh].every(Number.isFinite)||!(high>low)||!(outHigh>outLow))add('calibration-range',`${node.tag}: la calibración requiere máximos mayores que mínimos y valores finitos.`,node.id);
          const dimension=baseMagnitude(0,node.calibrationInputUnit).dimension;
          if(dimension!==magnitude(node)&&!(magnitude(node)==='level'&&dimension==='percent'))add('calibration-unit',`${node.tag}: la unidad de calibración no corresponde a ${magnitude(node)}.`,node.id);
        }
        if(node.kind==='instrument'&&node.instrumentType==='switch'){
          const on=Number(node.onThreshold),off=Number(node.offThreshold),direction=node.switchDirection||'high';
          if(!Number.isFinite(on)||!Number.isFinite(off)||(direction==='low'?!(on<off):!(on>off)))add('switch-range',`${node.tag}: ON y OFF deben definir una histéresis válida.`,node.id);
          const dimension=baseMagnitude(0,node.thresholdUnit||node.unit).dimension;
          if(dimension!==magnitude(node)&&!(magnitude(node)==='level'&&dimension==='percent'))add('switch-unit',`${node.tag}: la unidad del umbral no corresponde a ${magnitude(node)}.`,node.id);
        }
        if(node.kind==='instrument'&&['sensor','indicator'].includes(node.instrumentType)&&!(Number(node.displayHigh??100)>Number(node.displayLow??0)))add('visual-range',`${node.tag}: la escala visual de la aguja requiere máximo mayor que mínimo.`,node.id);
        if(node.kind==='controller'&&node.controlMode==='progressive'&&!(Number(node.inputHigh)>Number(node.inputLow)))add('controller-range',`${node.tag}: rango de entrada mA inválido.`,node.id);
        if(node.kind==='controller'&&node.controlMode!=='plc'&&this.state.edges.filter(edge=>edge.to===node.id).length>1)add('multiple-sources',`${node.tag}: el modo actual admite una sola entrada; cambia a PLC o elimina conexiones.`,node.id);
        if(node.kind==='controller'&&node.controlMode==='plc'){
          const inputs=new Set(this.state.edges.filter(edge=>edge.to===node.id).map(edge=>edge.from));
          const targets=this.state.edges.filter(edge=>edge.from===node.id&&nodes.get(edge.to)?.kind==='final');
          for(const edge of targets){
            const output=node.plcOutputs?.find(item=>item.targetId===edge.to);
            if(!output?.conditions?.length){add('plc-no-condition',`${node.tag} → ${nodes.get(edge.to).tag}: agrega al menos una condición.`,node.id,edge.id);continue;}
            if(![output.onCurrent,output.offCurrent].every(value=>Number.isFinite(Number(value))&&Number(value)>=4&&Number(value)<=20))add('plc-current',`${node.tag}: las órdenes de salida deben estar entre 4 y 20 mA.`,node.id,edge.id);
            for(const condition of output.conditions){
              const source=nodes.get(condition.sourceId);
              if(!inputs.has(condition.sourceId)||source?.kind!=='instrument')add('plc-input',`${node.tag}: una condición usa una entrada que no está conectada.`,node.id,edge.id);
              else if(source.instrumentType==='switch'?!['on','off'].includes(condition.operator):!['above','below'].includes(condition.operator)||!Number.isFinite(Number(condition.threshold)))add('plc-condition',`${node.tag}: revisa la comparación de ${source.tag}.`,node.id,edge.id);
            }
          }
        }
        if(node.kind==='process')for(const variable of node.variables||[])if(variable.trendMode==='response'){
          if(variable.type!=='pressure'||![variable.startValue,variable.targetValue,variable.reliefValue,variable.responseSeconds,variable.delaySeconds].every(value=>Number.isFinite(Number(value)))||!(Number(variable.responseSeconds)>0)||Number(variable.delaySeconds)<0)add('pressure-model',`${node.tag} · ${variable.tag}: revisa presión inicial, objetivos, constante de tiempo y demora.`,node.id);
        }
        if(node.kind==='process'&&node.variables?.some(variable=>variable.trendMode==='response')){
          const roles=new Set(this.state.edges.flatMap(edge=>{
            const source=nodes.get(edge.from),target=nodes.get(edge.to);
            if(source?.kind==='final'&&target?.id===node.id)return [edge.medium==='hydraulic'?'inlet':source.processRole||'outlet'];
            if(source?.id===node.id&&target?.kind==='final'&&edge.medium==='hydraulic')return ['outlet'];
            return [];
          }));
          if(roles.size>1)add('pressure-model-actuators',`${node.tag}: el modelo gradual admite una sola función de válvula (entrada o salida) por variable.`,node.id);
        }
      }
      return issues;
    }
  }
  const api={DiagramDiagnostics};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  globalThis.InstrumentaFlowDiagnostics=api;
})();
