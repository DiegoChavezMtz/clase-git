/* ==========================================================================
   Presentación: navegación, pasos, pistas, misiones y XP
   ========================================================================== */
(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const world = new window.GitWorld();
  const term = new window.Terminal($('#terminal'), world);

  const slides = $$('.slide');
  let cur = 0;

  /* ======================= AJUSTE A PANTALLA ======================= */
  // Cada diapositiva se diseña a un ancho fijo y se escala para llenar el escenario.
  slides.forEach((s) => {
    const inner = $('.slide-inner', s);
    if (!inner || $('.fit', inner)) return;
    const f = document.createElement('div');
    f.className = 'fit';
    while (inner.firstChild) f.appendChild(inner.firstChild);
    inner.appendChild(f);
  });

  let userZoom = 1;
  try { userZoom = parseFloat(localStorage.getItem('dq-zoom')) || 1; } catch (e) { /* sin almacenamiento */ }

  function fit() {
    const s = slides[cur];
    const inner = s && $('.slide-inner', s);
    const f = inner && $('.fit', inner);
    if (!f) return;
    const stage = $('#stage');
    const dock = $('.dock');
    const W = stage.clientWidth, H = stage.clientHeight;
    if (W < 600) { f.classList.add('fluid'); inner.style.padding = ''; return; }
    f.classList.remove('fluid');
    const padX = Math.round(W * 0.04);
    const padTop = Math.round(H * 0.04);
    const padBot = Math.max(Math.round(H * 0.04), (dock.offsetHeight || 0) + 34);
    inner.style.padding = `${padTop}px ${padX}px ${padBot}px`;
    const availW = W - padX * 2, availH = H - padTop - padBot;
    // ancho real ocupado por el contenido (los hijos se centran y encogen a su contenido)
    f.style.transform = 'none';
    // offsetWidth ignora las animaciones CSS; los SVG no lo tienen, así que se miden con su caja
    const w = Math.max(360, ...[...f.children].map((c) => (c instanceof SVGElement ? c.getBoundingClientRect().width : c.offsetWidth) || 0));
    const h = f.offsetHeight;
    if (!w || !h) return;
    const k = Math.min(availW / w, availH / h, 2.3) * userZoom;
    f.style.transform = `scale(${k.toFixed(4)})`;
  }
  let fitQueued = false;
  const queueFit = () => {
    if (fitQueued) return;
    fitQueued = true;
    requestAnimationFrame(() => { fitQueued = false; fit(); });
  };
  const ro = new ResizeObserver(queueFit);
  ro.observe($('#stage'));
  ro.observe($('.dock'));
  $$('.fit').forEach((f) => ro.observe(f));
  window.addEventListener('resize', queueFit);
  $$('img').forEach((img) => { if (!img.complete) img.addEventListener('load', queueFit, { once: true }); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueFit);

  function setZoom(z) {
    userZoom = Math.max(0.6, Math.min(1.5, Math.round(z * 10) / 10));
    try { localStorage.setItem('dq-zoom', String(userZoom)); } catch (e) { /* nada */ }
    fit();
    const t = $('#zoomTip');
    t.textContent = `Zoom ${Math.round(userZoom * 100)}%`;
    t.classList.add('on');
    clearTimeout(setZoom.t);
    setZoom.t = setTimeout(() => t.classList.remove('on'), 1100);
  }

  /* ======================= PISTAS (comandos clicables) ======================= */
  function resolveHint(cmd) {
    let ok = true;
    const out = cmd.replace(/\{(\w+)\}/g, (m, k) => {
      if (k === 'seed') return window.GIT_SEED_URL;
      if (/^hash\d$/.test(k)) {
        const r = world.repo;
        if (!r) { ok = false; return '<hash>'; }
        const list = Object.values(r.commits).sort((a, b) => a.seq - b.seq);
        const c = list[parseInt(k.slice(4), 10) - 1];
        if (!c) { ok = false; return '<hash>'; }
        return c.hash.slice(0, 7);
      }
      return m;
    });
    return { cmd: out, ok };
  }

  function renderHints() {
    const box = $('#hints');
    const raw = slides[cur].dataset.hints;
    if (!raw) { box.innerHTML = ''; box.hidden = true; return; }
    box.hidden = false;
    const list = raw.split('|');
    box.innerHTML = `<span class="h-label">PRUEBA ▸</span>` + list.map((c, i) => {
      const label = resolveHint(c).cmd;
      return `<button class="chip" data-i="${i}" title="Escribir en la terminal">${label.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</button>`;
    }).join('');
    $$('.chip', box).forEach((b) => b.addEventListener('click', () => {
      const { cmd, ok } = resolveHint(list[+b.dataset.i]);
      showTerminal(true);
      if (ok) term.type(cmd);
      else {
        term.input.value = cmd;
        term.focus();
        term.printLines(['{dim}Necesitas commits para usar un hash. Edita el comando o haz commits primero.{/}']);
      }
    }));
  }

  /* ======================= VISUALES EN VIVO ======================= */
  function refreshLive(ev) {
    $$('[data-live]', slides[cur]).forEach((el) => {
      window.Visuals.render(el, world);
      if (ev) requestAnimationFrame(() => window.Visuals.animate(el, ev));
    });
    // las pistas con {hash} dependen del repo
    if ((slides[cur].dataset.hints || '').includes('{hash')) renderHints();
  }

  let lastEvents = [];
  world.on((ev) => { lastEvents.push(ev); });
  term.onExec(() => {
    const evs = lastEvents;
    lastEvents = [];
    // si la diapositiva tiene pestañas y el comando era de git → mostrar "en vivo"
    if (evs.length) $$('[data-tabs]', slides[cur]).forEach((t) => setTab(t.parentElement, 'live'));
    if (!evs.length) refreshLive(null);
    else {
      refreshLive(null);
      evs.forEach((e) => $$('[data-live]', slides[cur]).forEach((el) => requestAnimationFrame(() => window.Visuals.animate(el, e))));
    }
  });

  /* clic en una carpeta → cd */
  document.addEventListener('click', (e) => {
    const d = e.target.closest('.dir[data-dir]');
    if (d) { showTerminal(true); term.type(`cd ~/${d.dataset.dir}`); }
  });

  /* ======================= PESTAÑAS ======================= */
  function setTab(scope, name) {
    $$('[data-tabs] button', scope).forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    $$('.tab-panel', scope).forEach((p) => p.classList.toggle('on', p.dataset.panel === name));
    if (name === 'live') $$('.tab-panel.on [data-live]', scope).forEach((el) => window.Visuals.render(el, world));
  }
  $$('[data-tabs]').forEach((t) => t.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) setTab(t.parentElement, b.dataset.tab);
  }));

  /* ======================= MÁQUINA DE ESCRIBIR ======================= */
  $$('.typewrite').forEach((p) => { p.dataset.full = p.textContent; });
  let twTimer = null;
  function typewrite(slide) {
    clearInterval(twTimer);
    const p = $('.typewrite', slide);
    if (!p) return;
    const full = p.dataset.full;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { p.textContent = full; return; }
    let i = 0;
    p.textContent = '';
    p.classList.add('typing');
    twTimer = setInterval(() => {
      i += 2;
      p.textContent = full.slice(0, i);
      if (i >= full.length) { clearInterval(twTimer); p.classList.remove('typing'); }
    }, 22);
  }

  /* ======================= NAVEGACIÓN ======================= */
  const stepsOf = (s) => $$('.step', s);

  function go(n, opts = {}) {
    n = Math.max(0, Math.min(slides.length - 1, n));
    const dir = n >= cur ? 1 : -1;
    slides.forEach((s, i) => {
      s.classList.toggle('active', i === n);
      s.classList.toggle('before', i < n);
      s.setAttribute('aria-hidden', i === n ? 'false' : 'true');
      if ('inert' in s) s.inert = i !== n;
    });
    const s = slides[n];
    // pasos: al retroceder se muestran todos
    stepsOf(s).forEach((st) => st.classList.toggle('on', !!opts.allSteps));
    s.dataset.dir = dir;
    cur = n;
    // reinicia animaciones CSS de la diapositiva
    s.classList.remove('play'); void s.offsetWidth; s.classList.add('play');
    $('#counter').textContent = `${n + 1} / ${slides.length}`;
    $('#hudTitle').textContent = s.dataset.title || '';
    $$('#progress i').forEach((b, i) => b.classList.toggle('on', i <= n));
    $$('#indexList li').forEach((li, i) => li.classList.toggle('cur', i === n));
    $$('[data-tabs]', s).forEach((t) => setTab(t.parentElement, 'ex'));
    refreshLive(null);
    renderHints();
    typewrite(s);
    fit();
    if (!opts.noHash) history.replaceState(null, '', '#' + (n + 1));
  }

  function next() {
    const hidden = stepsOf(slides[cur]).filter((s) => !s.classList.contains('on'));
    if (hidden.length) { hidden[0].classList.add('on'); return; }
    if (cur < slides.length - 1) go(cur + 1);
  }
  function prev() {
    const shown = stepsOf(slides[cur]).filter((s) => s.classList.contains('on'));
    if (shown.length) { shown[shown.length - 1].classList.remove('on'); return; }
    if (cur > 0) go(cur - 1, { allSteps: true });
  }

  $('#btnNext').addEventListener('click', next);
  $('#btnPrev').addEventListener('click', prev);

  // clic en el escenario (fuera de controles) avanza pasos
  $('#stage').addEventListener('click', (e) => {
    if (e.target.closest('button, a, .live, .dock, .tabs, input, svg.live-graph, .graph-wrap')) return;
    if (window.getSelection().toString()) return;
    if (document.activeElement === term.input) { term.input.blur(); return; }
  });

  /* barra de progreso + índice */
  $('#progress').innerHTML = slides.map((s, i) => `<i title="${i + 1}. ${s.dataset.title || ''}" data-i="${i}"></i>`).join('');
  $('#progress').addEventListener('click', (e) => { const b = e.target.closest('i'); if (b) go(+b.dataset.i); });
  $('#indexList').innerHTML = slides.map((s, i) => `<li data-i="${i}">${s.dataset.title || 'Diapositiva ' + (i + 1)}</li>`).join('');
  $('#indexList').addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) { go(+li.dataset.i); toggleIndex(false); } });
  function toggleIndex(force) {
    const p = $('#indexPanel');
    p.hidden = force === undefined ? !p.hidden : !force;
  }
  $('#btnIndex').addEventListener('click', () => toggleIndex());
  $('#btnIndexClose').addEventListener('click', () => toggleIndex(false));
  $('#indexPanel').addEventListener('click', (e) => { if (e.target.id === 'indexPanel') toggleIndex(false); });

  /* terminal visible/oculta */
  function showTerminal(show) {
    const app = $('#app');
    const hidden = app.classList.contains('no-term');
    const want = show === undefined ? hidden : show;
    app.classList.toggle('no-term', !want);
    $('#btnTerm').classList.toggle('on', want);
    try { localStorage.setItem('dq-term', want ? '1' : '0'); } catch (e) { /* sin almacenamiento */ }
    if (want) setTimeout(() => term.focus(), 50);
    setTimeout(fit, 380);
  }
  $('#btnTerm').addEventListener('click', () => showTerminal());
  $('#btnFull').addEventListener('click', toggleFull);
  function toggleFull() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.();
  }

  /* teclado */
  document.addEventListener('keydown', (e) => {
    const inTerm = document.activeElement === term.input;
    if (e.key === 'Escape') {
      if (!$('#indexPanel').hidden) return toggleIndex(false);
      if (inTerm) { term.input.blur(); return; }
    }
    if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      return e.key === 'ArrowRight' ? next() : prev();
    }
    if (e.key === 'PageDown') { e.preventDefault(); return next(); }
    if (e.key === 'PageUp') { e.preventDefault(); return prev(); }
    if (inTerm || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest && e.target.closest('input, textarea')) return;
    switch (e.key) {
      case 'ArrowRight': case ' ': case 'Enter': e.preventDefault(); next(); break;
      case 'ArrowLeft': e.preventDefault(); prev(); break;
      case 'Home': go(0); break;
      case 'End': go(slides.length - 1); break;
      case 't': case 'T': showTerminal(); break;
      case 'f': case 'F': toggleFull(); break;
      case 'i': case 'I': toggleIndex(); break;
      case '`': case '>': e.preventDefault(); showTerminal(true); break;
      case '+': case '=': setZoom(userZoom + 0.1); break;
      case '-': case '_': setZoom(userZoom - 0.1); break;
      case '0': setZoom(1); break;
    }
  });

  /* swipe en pantallas táctiles */
  let tx = null;
  $('#stage').addEventListener('touchstart', (e) => { tx = e.touches[0].clientX; }, { passive: true });
  $('#stage').addEventListener('touchend', (e) => {
    if (tx === null) return;
    const d = e.changedTouches[0].clientX - tx;
    if (Math.abs(d) > 60) (d < 0 ? next : prev)();
    tx = null;
  });

  /* arranque */
  let termPref = null;
  try { termPref = localStorage.getItem('dq-term'); } catch (e) { /* nada */ }
  if (termPref === '0') { $('#app').classList.add('no-term'); } else $('#btnTerm').classList.add('on');
  const start = parseInt((location.hash || '').slice(1), 10);
  go(Number.isFinite(start) ? start - 1 : 0, { noHash: true });
  window.addEventListener('hashchange', () => {
    const n = parseInt(location.hash.slice(1), 10);
    if (Number.isFinite(n) && n - 1 !== cur) go(n - 1, { noHash: true });
  });

  // depuración desde la consola
  window.DQ = { world, term, go };
})();
