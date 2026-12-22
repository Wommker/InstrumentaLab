(() => {
  'use strict';

  class PanelLayout {
    constructor(shell) {
      this.shell = shell;
      this.key = 'instrumentalab.panel-widths.v1';
      this.visibilityKey = 'instrumentalab.panel-visibility.v1';
      this.minimum = {sidebar:190, inspector:280};
      this.maximum = {sidebar:420, inspector:640};
      this.collapsed = {sidebar:false, inspector:true};
      try {
        const saved = JSON.parse(localStorage.getItem(this.visibilityKey));
        for (const name of Object.keys(this.collapsed)) {
          if (typeof saved?.[name] === 'boolean') this.collapsed[name] = saved[name];
        }
      } catch { /* Keep the uncluttered default layout. */ }
      this.toggles = {
        sidebar:shell.querySelector('#toggle-library'),
        inspector:shell.querySelector('#toggle-inspector')
      };
      const style = getComputedStyle(shell);
      this.defaults = Object.fromEntries(['sidebar','inspector'].map(name =>
        [name, parseFloat(style.getPropertyValue(`--${name}`))]));
      this.widths = {...this.defaults};
      try {
        const saved = JSON.parse(localStorage.getItem(this.key));
        for (const name of Object.keys(this.widths)) {
          if (Number.isFinite(saved?.[name])) this.widths[name] = saved[name];
        }
      } catch { /* Layout remains usable without storage. */ }
      this.handles = [...shell.querySelectorAll('[data-resize]')];
      this.handles.forEach(handle => this.bind(handle));
      for (const [name,button] of Object.entries(this.toggles)) {
        button.addEventListener('click', () => this.setCollapsed(name,!this.collapsed[name]));
      }
      new ResizeObserver(() => this.apply()).observe(shell);
      this.apply();
      this.applyVisibility();
    }

    setCollapsed(name, collapsed) {
      if (!(name in this.collapsed) || this.collapsed[name] === collapsed) return;
      this.collapsed[name] = collapsed;
      this.applyVisibility();
      try { localStorage.setItem(this.visibilityKey,JSON.stringify(this.collapsed)); }
      catch { /* The panel remains usable without saving the preference. */ }
    }

    applyVisibility() {
      for (const [name,closed] of Object.entries(this.collapsed)) {
        const panel=this.shell.querySelector(name==='sidebar'?'#library-panel':'#inspector');
        const handle=this.shell.querySelector(`[data-resize="${name}"]`);
        const button=this.toggles[name];
        const label=name==='sidebar'?'símbolos':'propiedades';
        const focusWasInside=closed&&panel.contains(document.activeElement);
        this.shell.classList.toggle(name==='sidebar'?'library-collapsed':'inspector-collapsed',closed);
        panel.inert=closed;
        handle.inert=closed;
        if (closed) panel.setAttribute('aria-hidden','true');
        else panel.removeAttribute('aria-hidden');
        button.setAttribute('aria-expanded',String(!closed));
        button.setAttribute('aria-label',`${closed?'Mostrar':'Minimizar'} ${label}`);
        button.title=`${closed?'Mostrar':'Minimizar'} ${label}`;
        if (focusWasInside) button.focus();
      }
    }

    available() {
      const style=getComputedStyle(this.shell);
      return Math.max(470, this.shell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 16 - 240);
    }

    apply() {
      for (const name of Object.keys(this.widths)) {
        this.widths[name] = Math.max(this.minimum[name], Math.min(this.maximum[name], this.widths[name]));
      }
      let excess = this.widths.sidebar + this.widths.inspector - this.available();
      for (const name of ['sidebar','inspector']) {
        const reduction = Math.max(0, Math.min(excess, this.widths[name] - this.minimum[name]));
        this.widths[name] -= reduction;
        excess -= reduction;
      }
      for (const handle of this.handles) {
        const name = handle.dataset.resize;
        const other = name === 'sidebar' ? 'inspector' : 'sidebar';
        this.shell.style.setProperty(`--${name}`, `${this.widths[name]}px`);
        handle.setAttribute('aria-valuemin', this.minimum[name]);
        handle.setAttribute('aria-valuemax', Math.floor(Math.min(this.maximum[name], this.available() - this.widths[other])));
        handle.setAttribute('aria-valuenow', Math.round(this.widths[name]));
        handle.setAttribute('aria-valuetext', `${Math.round(this.widths[name])} píxeles`);
      }
    }

    set(name, value) {
      const other = name === 'sidebar' ? 'inspector' : 'sidebar';
      this.widths[name] = Math.max(this.minimum[name], Math.min(value, this.maximum[name], this.available() - this.widths[other]));
      this.apply();
    }

    save() {
      try { localStorage.setItem(this.key, JSON.stringify(this.widths)); } catch { /* Optional preference. */ }
    }

    bind(handle) {
      const name = handle.dataset.resize;
      const direction = name === 'sidebar' ? 1 : -1;
      let drag = null;
      handle.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        event.preventDefault();
        handle.focus();
        drag = {x:event.clientX, width:this.widths[name], pointer:event.pointerId};
        handle.setPointerCapture(event.pointerId);
        document.body.classList.add('resizing-panels');
      });
      handle.addEventListener('pointermove', event => {
        if (drag && event.pointerId === drag.pointer) this.set(name, drag.width + direction * (event.clientX - drag.x));
      });
      const finish = () => {
        if (!drag) return;
        drag = null;
        document.body.classList.remove('resizing-panels');
        this.save();
      };
      handle.addEventListener('pointerup', finish);
      handle.addEventListener('pointercancel', finish);
      handle.addEventListener('lostpointercapture', finish);
      handle.addEventListener('dblclick', () => { this.set(name, this.defaults[name]); this.save(); });
      handle.addEventListener('keydown', event => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        event.preventDefault();
        const value = event.key === 'Home' ? this.minimum[name] : event.key === 'End' ? this.maximum[name]
          : this.widths[name] + direction * (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 40 : 10);
        this.set(name, value);
        this.save();
      });
    }
  }

  const panels=new PanelLayout(document.querySelector('.app-shell'));
  globalThis.InstrumentaPanels={
    expand:name=>panels.setCollapsed(name,false),
    collapse:name=>panels.setCollapsed(name,true),
    isCollapsed:name=>Boolean(panels.collapsed[name])
  };
})();
