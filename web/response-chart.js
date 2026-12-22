(() => {
  'use strict';

  const MAX_POINTS = 3000;

  class ResponseChart {
    constructor(root, sources, comparisonSources = () => []) {
      this.root = root;
      this.sources = sources;
      this.comparisonSources = comparisonSources;
      this.compare = true;
      this.history = new Map();
      this.events = [];
      this.eventFilter = () => null;
      this.selectedId = null;
      this.elapsed = 0;
      this.lastTime = null;
      this.picker = root.querySelector('#response-signal');
      this.scroller = root.querySelector('#response-scroll');
      this.plot = root.querySelector('#response-plot');
      const collapseKey='instrumentalab.response-collapsed.v1';
      let savedCollapse=null;
      try { savedCollapse=localStorage.getItem(collapseKey); } catch { /* Use the default layout. */ }
      this.collapsePreference=savedCollapse;
      const initiallyCollapsed=savedCollapse===null?true:savedCollapse==='true';
      root.classList.toggle('collapsed',initiallyCollapsed);
      const collapseButton=root.querySelector('#response-collapse');
      collapseButton.setAttribute('aria-expanded',String(!initiallyCollapsed));
      collapseButton.setAttribute('aria-label',initiallyCollapsed?'Mostrar gráfica':'Ocultar gráfica');
      this.modeButton=root.querySelector('#response-mode');
      this.modeButton.addEventListener('click',()=>{
        this.compare=!this.compare;
        this.modeButton.setAttribute('aria-pressed',String(this.compare));
        this.modeButton.textContent=this.compare?'Comparar lazo':'Señal individual';
        this.renderEvents();
        this.draw();
      });
      this.picker.addEventListener('change', () => {
        this.selectedId = this.picker.value;
        this.renderEvents();
        this.draw();
      });
      collapseButton.addEventListener('click', event => {
        const collapsed = root.classList.toggle('collapsed');
        event.currentTarget.setAttribute('aria-expanded', String(!collapsed));
        event.currentTarget.setAttribute('aria-label', collapsed ? 'Mostrar gráfica' : 'Ocultar gráfica');
        this.collapsePreference=String(collapsed);
        try { localStorage.setItem(collapseKey,String(collapsed)); } catch { /* Optional preference. */ }
        if (!collapsed) this.draw();
      });
      new ResizeObserver(() => { if (!root.classList.contains('collapsed')) this.draw(); }).observe(this.scroller);
    }

    reset() {
      this.history.clear();
      this.events=[];
      this.renderEvents();
      this.lastTime = null;
      this.elapsed = 0;
      this.render();
      this.scroller.scrollLeft = 0;
    }

    revealForFirstRun() {
      if(this.collapsePreference!==null||!this.root.classList.contains('collapsed'))return;
      this.root.querySelector('#response-collapse').click();
      this.collapsePreference=null;
      try { localStorage.removeItem('instrumentalab.response-collapsed.v1'); } catch { /* Optional preference. */ }
    }

    recordEvent(event) {
      this.events.push(event);
      if(this.events.length>80)this.events.shift();
      this.renderEvents();
      if(!this.root.classList.contains('collapsed'))this.draw();
    }

    visibleEvents() {
      const loopId=this.eventFilter(this.selectedId,this.compare);
      return this.events.filter(event=>!event.loopId||!loopId||event.loopId===loopId);
    }

    renderEvents() {
      const root=this.root.querySelector('#response-events');
      const events=this.visibleEvents();
      root.querySelector('summary').textContent=`Eventos · ${events.length}${events.length?` · ${events.at(-1).message}`:''}`;
      const list=this.root.querySelector('#response-event-list');
      list.replaceChildren(...events.slice(-20).map(event=>{
        const item=document.createElement('li');
        item.textContent=`${Number(event.time).toFixed(2)} s · ${event.message}`;
        return item;
      }));
      list.scrollTop=list.scrollHeight;
    }

    followNode(node) {
      if (!node) return;
      const id = node.kind === 'process'
        ? `process:${node.id}:${node.variables?.find(variable=>variable.type==='pressure')?.id||node.variables?.[0]?.id}`
        : `card:${node.id}`;
      if (this.sources().some(source => source.id === id)) {
        this.selectedId = id;
        this.renderEvents();
        this.draw();
      }
    }

    setRunning(running) {
      const status = this.root.querySelector('#response-run-state');
      status.textContent = running ? 'Simulando' : this.elapsed > 0 ? 'Pausada' : 'Listo para simular';
      status.classList.toggle('running', running);
    }

    record(time, deferDraw=false) {
      const second = Number(time);
      if (!Number.isFinite(second) || second < 0) return;
      if (this.lastTime !== null && second < this.lastTime - 1e-6) this.history.clear();
      this.elapsed = second;
      this.lastTime = second;
      for (const source of this.sources()) {
        const reading = source.read();
        const value = reading?.on !== undefined ? Number(reading.on) : Number(reading?.value);
        const valid = reading != null && Number.isFinite(value);
        const points = this.history.get(source.id) || [];
        const point = {time:second, value:valid ? value : null, unit:reading?.unit || source.unit};
        if (points.length && Math.abs(points[points.length - 1].time - second) < 1e-6) points[points.length - 1] = point;
        else points.push(point);
        if (points.length > MAX_POINTS) points.shift();
        this.history.set(source.id, points);
      }
      if(!deferDraw)this.render();
    }

    render() {
      const sources = this.sources();
      const previousId = this.selectedId;
      if (!sources.some(source => source.id === this.selectedId)) this.selectedId = sources[0]?.id || null;
      const signature = sources.map(source => `${source.id}\u001f${source.label}\u001f${source.unit}`).join('\u001e');
      if (signature !== this.catalogSignature) {
        this.catalogSignature = signature;
        this.picker.replaceChildren(...sources.map(source => {
          const option = document.createElement('option');
          option.value = source.id;
          option.textContent = `${source.label} · ${source.unit}`;
          return option;
        }));
      }
      if (previousId !== this.selectedId || this.picker.value !== this.selectedId) this.picker.value = this.selectedId || '';
      this.renderEvents();
      this.draw(sources);
    }

    draw(sources = this.sources()) {
      if(this.compare&&this.comparisonSources().length){
        this.root.classList.add('comparison-mode');
        this.drawComparison();
        return;
      }
      this.root.classList.remove('comparison-mode');
      const source = sources.find(item => item.id === this.selectedId);
      const points = this.history.get(this.selectedId) || [];
      const usable = points.filter(point => point.value !== null && point.unit === source?.unit);
      const current = usable.at(-1);
      const first = usable[0];
      const format = value => Number(value).toLocaleString('es-VE', {maximumFractionDigits:1});
      this.root.querySelector('#response-current').textContent = current ? `${source?.binary ? current.value ? 'ON' : 'OFF' : format(current.value)}${source?.binary ? '' : ` ${source.unit}`}` : '—';
      this.root.querySelector('#response-change').textContent = first && current && !source?.binary
        ? `${current.value - first.value >= 0 ? '+' : ''}${format(current.value - first.value)} ${source.unit}` : '—';
      this.root.querySelector('#response-time').textContent = `${format(this.elapsed)} s`;
      const target = !source?.binary && Number.isFinite(source?.target) ? source.target : null;
      const targetLegend = this.root.querySelector('#response-target-legend');
      targetLegend.hidden = target === null;
      if (target !== null) targetLegend.textContent = `Meta de tendencia: ${format(target)} ${source.unit}`;

      const viewportWidth = Math.max(480, this.scroller.clientWidth);
      const left = 56, right = 22, top = 18, bottom = 164;
      const firstTime = points[0]?.time ?? 0;
      const lastTime = Math.max(this.elapsed, points.at(-1)?.time ?? 0);
      const span = Math.max(1, lastTime - firstTime);
      const width = Math.max(viewportWidth, left + right + span * 20);
      const values = usable.map(point => point.value);
      if (target !== null) values.push(target);
      let min = values.length ? Math.min(...values) : 0;
      let max = values.length ? Math.max(...values) : 100;
      if (source?.binary) { min = 0; max = 1; }
      else if (source?.unit === '%') { min = 0; max = 100; }
      else if (source?.unit === 'mA') { min = 0; max = Math.max(20, max * 1.1); }
      else {
        const padding = Math.max((max - min) * .12, Math.abs(max || min) * .08, 1);
        min -= padding;
        max += padding;
        if (['Pa','kPa','bar','psi','m³/h','L/min','m³/s','m','cm'].includes(source?.unit)) min = Math.max(0, min);
      }
      const x = time => left + (time - firstTime) * 20;
      const y = value => bottom - (value - min) / (max - min) * (bottom - top);
      const parts = [];
      for (let i = 0; i <= 4; i++) {
        const value = min + (max - min) * i / 4;
        const yy = y(value);
        parts.push(`<line class="response-grid" x1="${left}" y1="${yy}" x2="${width-right}" y2="${yy}"/><text class="response-axis-label" x="${left-9}" y="${yy+4}" text-anchor="end">${source?.binary ? i === 0 ? 'OFF' : i === 4 ? 'ON' : '' : format(value)}</text>`);
      }
      const visibleSpan = Math.max(span, (width - left - right) / 20);
      const tick = visibleSpan <= 45 ? 5 : visibleSpan <= 90 ? 10 : visibleSpan <= 240 ? 30 : visibleSpan <= 900 ? 60 : 120;
      const startTick = Math.ceil(firstTime / tick) * tick;
      for (let time = startTick; time <= firstTime + visibleSpan + .001; time += tick) {
        const xx = x(time);
        parts.push(`<line class="response-grid response-grid-vertical" x1="${xx}" y1="${top}" x2="${xx}" y2="${bottom}"/><text class="response-axis-label" x="${xx}" y="${bottom+18}" text-anchor="middle">${format(time)}</text>`);
      }
      parts.push(`<line class="response-axis" x1="${left}" y1="${bottom}" x2="${width-right}" y2="${bottom}"/>`);
      if (target !== null) parts.push(`<line class="response-target-line" x1="${left}" y1="${y(target)}" x2="${width-right}" y2="${y(target)}"/>`);
      for(const event of this.visibleEvents().filter(item=>item.time>=firstTime&&item.time<=lastTime)){
        const message=String(event.message).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
        parts.push(`<line class="response-event-line" x1="${x(event.time)}" y1="${top}" x2="${x(event.time)}" y2="${bottom}"><title>${message}</title></line><circle class="response-event-point" cx="${x(event.time)}" cy="${top}" r="3"><title>${message}</title></circle>`);
      }
      let segment = [];
      for (const point of points) {
        if (point.value === null || point.unit !== source?.unit) {
          if (segment.length > 1) parts.push(`<polyline class="response-data-line" points="${segment.join(' ')}"/>`);
          segment = [];
        } else segment.push(`${x(point.time)},${y(point.value)}`);
      }
      if (segment.length > 1) parts.push(`<polyline class="response-data-line" points="${segment.join(' ')}"/>`);
      if (current) parts.push(`<circle class="response-point" cx="${x(current.time)}" cy="${y(current.value)}" r="4"/>`);
      if (!usable.length) parts.push(`<text class="response-empty-label" x="${width/2}" y="${(top+bottom)/2}" text-anchor="middle">${source ? 'Sin lectura de esta señal' : 'Añade un componente para comenzar'}</text>`);
      else if (usable.length === 1) parts.push(`<text class="response-empty-label" x="${width/2}" y="${top+22}" text-anchor="middle">Simula para ver la curva</text>`);
      const atEnd = this.scroller.scrollLeft + this.scroller.clientWidth >= this.scroller.scrollWidth - 45;
      this.plot.setAttribute('viewBox', `0 0 ${width} 190`);
      this.plot.setAttribute('width', String(width));
      this.plot.setAttribute('height', '190');
      this.plot.setAttribute('aria-label', source ? `Respuesta de ${source.label}, ${source.unit}, durante ${format(this.elapsed)} segundos` : 'Sin señal seleccionada');
      this.plot.innerHTML = parts.join('');
      if (atEnd) this.scroller.scrollLeft = this.scroller.scrollWidth;
    }

    drawComparison() {
      const series=this.comparisonSources();
      const palette=['#087a5d','#108ab2','#155be6','#cf7921'];
      const left=92,right=20,band=52,top=11,bottom=series.length*band+20;
      const times=series.flatMap(source=>(this.history.get(source.id)||[]).map(point=>point.time));
      const firstTime=times.length?Math.min(...times):0;
      const lastTime=Math.max(this.elapsed,times.length?Math.max(...times):0);
      const span=Math.max(1,lastTime-firstTime);
      const width=Math.max(this.scroller.clientWidth||480,left+right+span*20);
      const x=time=>left+(time-firstTime)*20;
      const fmt=value=>Number(value).toLocaleString('es-VE',{maximumFractionDigits:1});
      const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
      const parts=[];
      const tick=span<=45?5:span<=90?10:span<=240?30:span<=900?60:120;
      for(let time=Math.ceil(firstTime/tick)*tick;time<=firstTime+(width-left-right)/20+.001;time+=tick){
        const xx=x(time);
        parts.push(`<line class="response-grid response-grid-vertical" x1="${xx}" y1="${top}" x2="${xx}" y2="${bottom-21}"/><text class="response-axis-label" x="${xx}" y="${bottom-2}" text-anchor="middle">${fmt(time)}</text>`);
      }
      for(const event of this.visibleEvents().filter(item=>item.time>=firstTime&&item.time<=lastTime)){
        const message=String(event.message).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
        parts.push(`<line class="response-event-line" x1="${x(event.time)}" y1="${top}" x2="${x(event.time)}" y2="${bottom-21}"><title>${message}</title></line><circle class="response-event-point" cx="${x(event.time)}" cy="${top}" r="3"><title>${message}</title></circle>`);
      }
      const summaries=[];
      series.forEach((source,index)=>{
        const color=palette[index%palette.length];
        const points=this.history.get(source.id)||[];
        const usable=points.filter(point=>point.value!==null&&point.unit===source.unit);
        const values=usable.map(point=>point.value);
        let min=0,max=100;
        if(source.unit==='mA'){min=4;max=20;}
        else if(source.unit==='%'){min=0;max=100;}
        else if(values.length){
          min=Math.min(0,...values);
          max=Math.max(...values,Number(source.scaleMax)||0);
          if(max<=min)max=min+1;
        }
        const yTop=top+index*band,yBottom=yTop+32;
        const y=value=>yBottom-(value-min)/(max-min)*(yBottom-yTop);
        parts.push(`<rect x="${left}" y="${yTop}" width="${width-left-right}" height="${yBottom-yTop}" fill="none" class="comparison-band"/>`);
        parts.push(`<text x="8" y="${yTop+12}" class="comparison-title" fill="${color}">${esc(source.label.split(' · ')[0])}</text><text x="8" y="${yTop+26}" class="comparison-unit">${esc(source.unit)}</text>`);
        parts.push(`<text x="${left-7}" y="${yTop+4}" text-anchor="end" class="response-axis-label">${fmt(max)}</text><text x="${left-7}" y="${yBottom+3}" text-anchor="end" class="response-axis-label">${fmt(min)}</text>`);
        let segment=[];
        const flush=()=>{if(segment.length>1)parts.push(`<polyline class="comparison-line" stroke="${color}" points="${segment.join(' ')}"/>`);segment=[];};
        for(const point of points){
          if(point.value===null||point.unit!==source.unit){flush();continue;}
          segment.push(`${x(point.time)},${Math.max(yTop,Math.min(yBottom,y(point.value)))}`);
        }
        flush();
        const current=usable.at(-1);
        if(current)parts.push(`<circle cx="${x(current.time)}" cy="${Math.max(yTop,Math.min(yBottom,y(current.value)))}" r="3" fill="${color}"/>`);
        else parts.push(`<text x="${left+12}" y="${yTop+27}" class="response-empty-label">Sin señal</text>`);
        summaries.push(`<span style="--series-color:${color}"><b>${esc(source.label)}</b><strong>${current?`${fmt(current.value)} ${esc(source.unit)}`:'—'}</strong></span>`);
      });
      parts.push(`<text x="${width-right}" y="${bottom-2}" text-anchor="end" class="response-axis-label">Tiempo (s)</text>`);
      const atEnd=this.scroller.scrollLeft+this.scroller.clientWidth>=this.scroller.scrollWidth-45;
      this.plot.setAttribute('viewBox',`0 0 ${width} ${bottom}`);
      this.plot.setAttribute('width',String(width));this.plot.setAttribute('height',String(bottom));
      this.plot.setAttribute('aria-label',`Comparación temporal de ${series.map(item=>item.label+' '+item.unit).join(', ')}`);
      this.plot.innerHTML=parts.join('');
      this.root.querySelector('#comparison-values').innerHTML=summaries.join('');
      this.root.querySelector('#response-time').textContent=`${fmt(this.elapsed)} s`;
      if(atEnd)this.scroller.scrollLeft=this.scroller.scrollWidth;
    }
  }

  globalThis.InstrumentaResponse = {ResponseChart};
})();
