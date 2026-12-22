(() => {
  'use strict';
  const paths = {
    process:'M5 5h14v14H5z M5 13c4-4 10 4 14 0 M9 2v3 M15 19v3',
    variable:'M3 12h4l3-7 4 14 3-7h4',
    instrument:'M5 17a8 8 0 1 1 14 0 M12 13l4-5 M8 19h8',
    controller:'M3 6h6m4 0h8M3 12h12m4 0h2M3 18h3m4 0h11 M9 3v6m6 0v6M6 15v6',
    final:'M3 7l9 5-9 5V7zm18 0l-9 5 9 5V7zM12 12V4m-4 0h8',
    folder:'M3 7V4h6l2 3h10v13H3V7z',
    search:'M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    connection:'M8 8H5a4 4 0 0 0 0 8h3m8-8h3a4 4 0 0 1 0 8h-3M7 12h10',
    test:'M9 3h6m-5 0v6l-6 10a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2L14 9V3M7 15h10',
    edit:'M14 5l5 5 M3 21l5-1L21 7l-5-5L3 15v6z',
    check:'M4 12l5 5L20 6',
    chevron:'M6 9l6 6 6-6',
    close:'M6 6l12 12M6 18L18 6',
    play:'M7 4l14 8-14 8V4z',
    reset:'M3 10a9 9 0 1 1 2 8M3 4v6h6',
    download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
    upload:'M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5',
    expand:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5',
    switch:'M5 17h14M5 7h14 M8 4v6m8 4v6',
    fill:'M4 4v16h16V4M4 13h16M8 9h3m-3 8h3',
    arrow:'M4 12h16m-6-6 6 6-6 6',
    plus:'M12 5v14M5 12h14'
  };
  const aliases = {object:'process',inventory:'variable',source:'connection',measure:'instrument',calibration:'controller',logic:'controller',response:'variable',valve:'final',actions:'arrow',identity:'edit',connections:'connection',parameters:'controller',appearance:'edit',fluid:'connection'};
  function icon(name) {
    const path = paths[aliases[name] || name] || paths.controller;
    return `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  }
  globalThis.InstrumentaIcons = {icon};
  document.querySelectorAll('[data-ui-icon]').forEach(element => { element.innerHTML = icon(element.dataset.uiIcon); });
})();
