/* Lectura del diagrama para orientar la construcción de lazos, sin modificarlo. */
(() => {
  'use strict';

  function analyzeLoops(state, issues = []) {
    const nodes = new Map(state.nodes.map(node => [node.id, node]));
    const outgoing = id => state.edges.filter(edge => edge.from === id);
    const next = (id, kind) => outgoing(id).map(edge => nodes.get(edge.to)).find(node => node?.kind === kind);
    return state.nodes.filter(node => node.kind === 'process').map(process => {
      const connectedVariables=outgoing(process.id).filter(edge=>nodes.get(edge.to)?.kind==='instrument').map(edge=>process.variables?.find(variable=>variable.id===edge.variableId)).filter(Boolean);
      const processVariable=connectedVariables.find(variable=>variable.type==='pressure') || connectedVariables[0] || process.variables?.find(variable=>variable.type==='pressure') || process.variables?.[0];
      const pressure=processVariable?.type==='pressure'?processVariable:null;
      const direct=outgoing(process.id).filter(edge=>edge.variableId===processVariable?.id).map(edge=>nodes.get(edge.to)).find(node=>node?.kind==='instrument');
      const sensor=direct || (!processVariable?next(process.id,'instrument'):null);
      const downstream=sensor&&next(sensor.id,'instrument');
      const transmitter=['transmitter','sensor_transmitter'].includes(sensor?.instrumentType)?sensor:['transmitter','sensor_transmitter'].includes(downstream?.instrumentType)?downstream:null;
      const switchPlc=sensor?.instrumentType==='switch'?next(sensor.id,'controller'):null;
      const controller = switchPlc?.controlMode==='plc'?switchPlc:next(transmitter?.id, 'controller');
      const signalSource=transmitter||(controller?.controlMode==='plc'&&sensor?.instrumentType==='switch'?sensor:null);
      const valve = next(controller?.id, 'final');
      const closed = valve && state.edges.some(edge =>
        edge.from===valve.id&&edge.to===process.id || edge.from===process.id&&edge.to===valve.id&&edge.medium==='hydraulic');
      const path = [process, sensor, transmitter, controller, valve].filter(Boolean);
      const pathIds = new Set(path.map(node => node.id));
      const pathEdges = new Set(state.edges.filter(edge => pathIds.has(edge.from) && pathIds.has(edge.to)).map(edge => edge.id));
      const relevant = issues.filter(issue => pathIds.has(issue.nodeId) || pathEdges.has(issue.edgeId));
      const steps = [
        {done:Boolean(processVariable), text:'Añade una variable al equipo', nodeId:process.id, page:'inventory'},
        {done:Boolean(signalSource && String(signalSource.measurement||'pressure').replace(/^switch_/,'')===processVariable?.type), text:`Conecta un transmisor o switch de ${{pressure:'presión',temperature:'temperatura',flow:'caudal',level:'nivel'}[processVariable?.type]||'la variable'}`, nodeId:signalSource?.id || sensor?.id || process.id, page:signalSource?'measure':'connections'},
        {done:Boolean(controller), text:'Conecta el instrumento al controlador o PLC', nodeId:signalSource?.id || process.id, page:'connections'},
        {done:Boolean(valve), text:'Conecta el controlador a una válvula', nodeId:controller?.id || process.id, page:'connections'},
        {done:Boolean(closed), text:'Conecta equipo → válvula si controla la salida; válvula → equipo si controla la entrada', nodeId:valve?.id || process.id, page:'connections'}
      ];
      const pending = steps.filter(step => !step.done);
      return {
        process, processVariable, pressure, sensor, transmitter, controller, valve,
        name:process.loopName || `${process.tag} · ${processVariable?.tag || 'lazo de proceso'}`,
        nodeIds:pathIds, edgeIds:pathEdges, issues:relevant, steps,
        ready:pending.length === 0 && relevant.length === 0,
        next:pending[0] || (relevant.length ? {text:relevant[0].message,nodeId:relevant[0].nodeId || process.id,page:'parameters'} : null)
      };
    });
  }

  function transitionEvents(previous,current,mode) {
    const events=[];
    if(mode==='on_off'&&current.active!==previous.active)events.push(current.active?'controller-on':'controller-off');
    const moved=Number.isFinite(current.opening)&&Number.isFinite(previous.opening)&&Math.abs(current.opening-previous.opening)>=10;
    if(moved&&(mode==='on_off'||(previous.opening<50&&current.opening>=50)||(previous.opening>50&&current.opening<=50)))events.push('valve-moved');
    const falling=Number.isFinite(current.pressure)&&Number.isFinite(previous.pressure)&&current.pressure<previous.pressure-.01;
    if(falling&&!previous.falling)events.push('pressure-falling');
    return {events,next:{...current,falling}};
  }

  const api={analyzeLoops,transitionEvents};
  if(typeof module!=='undefined' && module.exports)module.exports=api;
  globalThis.InstrumentaWorkflow=api;
})();
