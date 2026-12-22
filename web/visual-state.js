/* Presentación de estados: ninguna de estas funciones modifica el simulador. */
(() => {
  'use strict';
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number(value)));
  function normalizedRatio(value,low,high){
    if(![value,low,high].every(item=>Number.isFinite(Number(item)))||Number(high)<=Number(low))return null;
    return clamp((Number(value)-Number(low))/(Number(high)-Number(low)),0,1);
  }
  function needleAngle(ratio){return ratio===null?null:-65+130*clamp(ratio,0,1);}
  function fillRatio(fill){return Number.isFinite(Number(fill))?clamp(Number(fill)/100,0,1):0;}
  function valveLift(opening){return Number.isFinite(Number(opening))&&Number(opening)>0?-8*clamp(opening,0,100)/100:0;}
  function valveGateLift(opening){return Number.isFinite(Number(opening))&&Number(opening)>0?-19*clamp(opening,0,100)/100:0;}
  function hasFlow(reading){return reading?.value!==undefined&&Number.isFinite(Number(reading.value))&&Number(reading.value)>0;}
  const api={normalizedRatio,needleAngle,fillRatio,valveLift,valveGateLift,hasFlow};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  globalThis.InstrumentaVisualState=api;
})();
