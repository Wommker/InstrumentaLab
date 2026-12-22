/* Rutas hidráulicas explícitas; no resuelve mecánica de fluidos. */
(() => {
  'use strict';
  function fluidLinks(state,valveId){
    const byId=new Map(state.nodes.map(node=>[node.id,node]));
    const sources=state.edges.filter(edge=>edge.medium==='hydraulic'&&edge.to===valveId&&byId.get(edge.from)?.kind==='process').map(edge=>byId.get(edge.from));
    const destinations=state.edges.filter(edge=>edge.medium==='hydraulic'&&edge.from===valveId&&byId.get(edge.to)?.kind==='process').map(edge=>byId.get(edge.to));
    return {sources,destinations};
  }
  function valveRoles(state,processId){
    const byId=new Map(state.nodes.map(node=>[node.id,node]));
    const roles=[];
    for(const edge of state.edges){
      const from=byId.get(edge.from),to=byId.get(edge.to);
      if(edge.medium==='hydraulic'&&from?.id===processId&&to?.kind==='final')roles.push({valve:to,role:'outlet'});
      if(edge.medium==='hydraulic'&&from?.kind==='final'&&to?.id===processId)roles.push({valve:from,role:'inlet'});
      if(edge.medium==='mechanical'&&from?.kind==='final'&&to?.id===processId)roles.push({valve:from,role:from.processRole==='inlet'?'inlet':'outlet'});
    }
    return roles.filter((item,index)=>roles.findIndex(other=>other.valve.id===item.valve.id&&other.role===item.role)===index);
  }
  function routedFlow(state,destinationId,openingOf){
    const byId=new Map(state.nodes.map(node=>[node.id,node]));
    let total=0;
    for(const edge of state.edges.filter(item=>item.medium==='hydraulic'&&item.to===destinationId)){
      const valve=byId.get(edge.from);
      if(valve?.kind!=='final')continue;
      const {sources}=fluidLinks(state,valve.id);
      for(const source of sources){
        const branchCount=state.edges.filter(item=>item.medium==='hydraulic'&&item.from===source.id&&byId.get(item.to)?.kind==='final').length||1;
        const opening=Math.max(0,Math.min(100,Number(openingOf(valve))||0));
        total+=Math.max(0,Number(source.outflow)||0)/branchCount*opening/100;
      }
    }
    return total;
  }
  function valveFlow(state,valveId,openingOf){
    const {sources,destinations}=fluidLinks(state,valveId);
    const byId=new Map(state.nodes.map(node=>[node.id,node]));
    const opening=Math.max(0,Math.min(100,Number(openingOf(byId.get(valveId)))||0));
    if(!sources.length)return Math.max(0,Number(destinations[0]?.inflow)||0)*opening/100;
    return sources.reduce((sum,source)=>{
      const branchCount=state.edges.filter(edge=>edge.medium==='hydraulic'&&edge.from===source.id&&byId.get(edge.to)?.kind==='final').length||1;
      return sum+Math.max(0,Number(source.outflow)||0)/branchCount*opening/100;
    },0);
  }
  function sourceOutflow(state,sourceId,openingOf){
    const source=state.nodes.find(node=>node.id===sourceId);
    const byId=new Map(state.nodes.map(node=>[node.id,node]));
    const valves=state.edges.filter(edge=>edge.medium==='hydraulic'&&edge.from===sourceId&&byId.get(edge.to)?.kind==='final').map(edge=>byId.get(edge.to));
    if(!valves.length)return null;
    const nominal=Math.max(0,Number(source?.outflow)||0)/valves.length;
    return valves.reduce((sum,valve)=>sum+nominal*Math.max(0,Math.min(100,Number(openingOf(valve))||0))/100,0);
  }
  const api={fluidLinks,valveRoles,routedFlow,valveFlow,sourceOutflow};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  globalThis.InstrumentaFlowRouting=api;
})();
