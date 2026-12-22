/* Replace the old readout card with a direct process tap or an actual indicator. */
(() => {
  'use strict';

  function migrateReadoutNodes(state) {
    const byId=new Map(state.nodes.map(node=>[node.id,node]));
    const removed=new Set();
    const replacementEdges=[];
    for(const node of state.nodes.filter(item=>item.kind==='variable')) {
      const incoming=state.edges.filter(edge=>edge.to===node.id);
      const outgoing=state.edges.filter(edge=>edge.from===node.id);
      const source=incoming.length===1?byId.get(incoming[0].from):incoming.length===0?byId.get(node.processId):null;
      const selectedId=incoming[0]?.variableId||node.processVariableId;
      const selected=source?.variables?.find(variable=>variable.id===selectedId);
      const directTargets=outgoing.length>0&&outgoing.every(edge=>byId.get(edge.to)?.kind==='instrument');
      const alreadyLinked=outgoing.some(edge=>state.edges.some(other=>other.from===source?.id&&other.to===edge.to));
      const switchMode=String(node.variableType||'').startsWith('switch_');
      if(!node.fixed&&!switchMode&&source?.kind==='process'&&selected&&directTargets&&!alreadyLinked){
        for(const edge of outgoing)replacementEdges.push({
          id:edge.id,from:source.id,to:edge.to,
          fromSide:incoming[0]?.fromSide||'right',toSide:edge.toSide||'left',
          variableId:selected.id,medium:incoming[0]?.medium||'hydraulic'
        });
        removed.add(node.id);
        continue;
      }
      node.kind='instrument';
      node.instrumentType=switchMode?'switch':'indicator';
      node.measurement=String(node.variableType||'pressure').replace(/^switch_/,'');
      if(!node.name||/punto de lectura/i.test(node.name))node.name=`Indicador de ${node.measurement}`;
      if(!node.fixed&&incoming.length===0&&source?.kind==='process'&&selected){
        const proposedId=`readout-source-${node.id}`;
        const existingIds=new Set([...state.edges,...replacementEdges].map(edge=>edge.id));
        let edgeId=proposedId,suffix=2;
        while(existingIds.has(edgeId))edgeId=`${proposedId}-${suffix++}`;
        replacementEdges.push({id:edgeId,from:source.id,to:node.id,fromSide:'right',toSide:'left',variableId:selected.id,medium:'hydraulic'});
      }
      delete node.variableType;
      delete node.processId;
      delete node.processVariableId;
      for(const edge of outgoing)if(byId.get(edge.to)?.kind==='instrument'&&['hydraulic','mechanical'].includes(edge.medium))edge.medium='electrical';
    }
    state.nodes=state.nodes.filter(node=>!removed.has(node.id));
    state.edges=state.edges.filter(edge=>!removed.has(edge.from)&&!removed.has(edge.to));
    state.edges.push(...replacementEdges);
    return state;
  }

  const api={migrateReadoutNodes};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  globalThis.InstrumentaDiagramMigration=api;
})();
