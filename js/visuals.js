/* ==========================================================================
   Visualizaciones en vivo del estado de Git
   ========================================================================== */
(function () {
  'use strict';

  const SP = 'assets/sprites/';
  const LANE_COLORS = ['#7ed321', '#29b6f6', '#8e44ad', '#e53935', '#ffd600', '#5b3a5e', '#ff8a00'];
  const h = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const short = (x) => (x ? x.slice(0, 7) : '');
  const prettyDir = (n) => (/^carpeta-([a-z])$/.test(n) ? 'Carpeta ' + n.slice(-1).toUpperCase() : n);
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- animación: un objeto vuela de A a B ---------- */
  function fly(fromEl, toEl, sprite = 'gem.png', size = 38) {
    if (!fromEl || !toEl || reduceMotion()) return;
    const a = fromEl.getBoundingClientRect();
    const b = toEl.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const img = document.createElement('img');
    img.src = SP + sprite;
    img.className = 'flyer';
    img.style.width = size + 'px';
    document.body.appendChild(img);
    const x0 = a.left + a.width / 2 - size / 2, y0 = a.top + a.height / 2 - size / 2;
    const x1 = b.left + b.width / 2 - size / 2, y1 = b.top + b.height / 2 - size / 2;
    const lift = Math.min(y0, y1) - 70;
    const anim = img.animate(
      [
        { transform: `translate(${x0}px, ${y0}px) scale(.6)`, opacity: 0 },
        { transform: `translate(${x0}px, ${y0}px) scale(1)`, opacity: 1, offset: 0.1 },
        { transform: `translate(${(x0 + x1) / 2}px, ${lift}px) scale(1.25) rotate(180deg)`, offset: 0.55 },
        { transform: `translate(${x1}px, ${y1}px) scale(1) rotate(360deg)`, opacity: 1, offset: 0.92 },
        { transform: `translate(${x1}px, ${y1}px) scale(.4)`, opacity: 0 },
      ],
      { duration: 950, easing: 'cubic-bezier(.3,.7,.4,1)' }
    );
    anim.onfinish = () => {
      img.remove();
      toEl.classList.remove('hit');
      void toEl.offsetWidth;
      toEl.classList.add('hit');
    };
  }

  /* ======================= CARPETAS EN ~ ======================= */
  function renderFolders(el, w) {
    const names = Object.keys(w.dirs);
    el.innerHTML = `
      <div class="home-path">/home/dev ${w.cwd ? '<span>→ estás en ~/' + h(w.cwd) + '</span>' : '<span>→ estás en ~</span>'}</div>
      <div class="home">
        ${names.map((n) => {
          const d = w.dirs[n];
          const git = !!d.repo;
          const here = w.cwd === n;
          const files = Object.keys(d.files);
          return `<button class="dir ${git ? 'is-git' : ''} ${here ? 'here' : ''}" data-dir="${h(n)}" title="cd ~/${h(n)}">
            ${here ? `<img class="me" src="${SP}charBoy.png" alt="Tú">` : ''}
            <img class="dir-img" src="${SP}${git ? 'gitFolder' : 'folder'}.png" alt="">
            <span class="dir-name">${h(prettyDir(n))}</span>
            <span class="dir-files">${files.length ? files.slice(0, 4).map(h).join(' · ') + (files.length > 4 ? ' …' : '') : 'vacía'}</span>
            <span class="dir-tag">${git ? '.git ✓' : 'sin git'}</span>
          </button>`;
        }).join('')}
      </div>`;
  }

  /* ======================= WORKING / STAGING / REPO ======================= */
  function renderAreas(el, w) {
    const dir = w.dir;
    const repo = w.repo;
    let work = [], stage = [], commits = [];
    let note = '';
    if (!dir) {
      note = 'Estás en ~. Entra a una carpeta:  cd carpeta-b';
    } else if (!repo) {
      work = Object.keys(dir.files).map((f) => ({ f, s: '?', c: 'u' }));
      note = `${prettyDir(w.cwd)} aún no es un repositorio → git init`;
    } else {
      const st = w.status();
      const tracked = Object.keys(repo.index);
      Object.keys(dir.files).forEach((f) => {
        if (st.untracked.includes(f)) work.push({ f, s: 'U', c: 'u' });
        else if (st.unstaged.modified.includes(f)) work.push({ f, s: 'M', c: 'm' });
        else if (tracked.includes(f)) work.push({ f, s: '✓', c: 'ok' });
      });
      st.unstaged.deleted.forEach((f) => work.push({ f, s: 'D', c: 'd' }));
      st.staged.added.forEach((f) => stage.push({ f, s: 'A', c: 'a' }));
      st.staged.modified.forEach((f) => stage.push({ f, s: 'M', c: 'a' }));
      st.staged.deleted.forEach((f) => stage.push({ f, s: 'D', c: 'd' }));
      const head = w.headHash();
      if (head) {
        let x = head, i = 0;
        while (x && i < 4) { commits.push(repo.commits[x]); x = repo.commits[x].parents[0]; i++; }
      }
    }
    const li = (arr, empty) => (arr.length ? arr.map((o) => `<li class="f-${o.c}"><b>${o.s}</b>${h(o.f)}</li>`).join('') : `<li class="empty">${empty}</li>`);
    el.innerHTML = `
      <div class="areas">
        <div class="area" data-area="work">
          <img class="area-block" src="${SP}blockWork.png" alt="">
          <h4>WORKING<br>AREA</h4>
          <ul>${li(work, 'sin archivos')}</ul>
        </div>
        <img class="area-arrow" src="${SP}arrowGreen.png" alt="">
        <div class="area" data-area="stage">
          <img class="area-block" src="${SP}blockStage.png" alt="">
          <h4>STAGING<br>AREA</h4>
          <ul>${li(stage, repo ? 'vacía' : '—')}</ul>
        </div>
        <img class="area-arrow" src="${SP}arrowGreen.png" alt="">
        <div class="area" data-area="repo">
          <img class="area-block" src="${SP}blockRepo.png" alt="">
          <h4>REPO</h4>
          <ul>${commits.length ? commits.map((c, i) => `<li class="f-c ${i === 0 ? 'top' : ''}"><b>${short(c.hash)}</b>${h(c.msg)}</li>`).join('') : `<li class="empty">${repo ? 'sin commits' : 'sin .git'}</li>`}</ul>
        </div>
      </div>
      ${note ? `<p class="live-note">💡 ${h(note)}</p>` : '<p class="live-legend"><b class="u">U</b> nuevo sin seguimiento · <b class="m">M</b> modificado · <b class="a">A</b> preparado · <b class="ok">✓</b> sin cambios</p>'}`;
  }

  /* ======================= GRAFO DE COMMITS ======================= */
  function renderGraph(el, w) {
    const repo = w.repo;
    if (!w.dir) { el.innerHTML = `<p class="live-note">💡 Estás en ~. Entra a una carpeta:  cd carpeta-b</p>`; return; }
    if (!repo) { el.innerHTML = `<p class="live-note">💡 ${h(prettyDir(w.cwd))} aún no es un repositorio. Empieza con  git init</p>`; return; }
    const list = Object.values(repo.commits).sort((a, b) => a.seq - b.seq);
    if (!list.length) {
      el.innerHTML = `<p class="live-note">💡 Aún no hay commits. Prueba: git add . y git commit -m "Primera versión"</p>`;
      return;
    }
    // carriles por rama de origen
    const lanes = [];
    const laneOf = (b) => {
      const name = b || 'HEAD';
      let i = lanes.indexOf(name);
      if (i < 0) { lanes.push(name); i = lanes.length - 1; }
      return i;
    };
    if (list.some((c) => c.branch === 'master')) laneOf('master');
    list.forEach((c) => laneOf(c.branch));

    const dx = 78, dy = 66, padL = 104, padT = 58;
    const pos = {};
    list.forEach((c, i) => { pos[c.hash] = { x: padL + i * dx, y: padT + laneOf(c.branch) * dy, lane: laneOf(c.branch) }; });
    const W = padL + (list.length - 1) * dx + 140;
    const H = padT + lanes.length * dy + 10;

    const seen = el._seen || new Set();
    const edges = [], nodes = [], labels = [];

    list.forEach((c) => {
      const p1 = pos[c.hash];
      c.parents.forEach((p, idx) => {
        const p0 = pos[p];
        if (!p0) return;
        const { x: x0, y: y0 } = p0, { x: x1, y: y1 } = p1;
        if (y0 === y1) { edges.push(`<path d="M${x0} ${y0} L${x1} ${y1}" />`); return; }
        const r = Math.min(16, Math.abs(y1 - y0) / 2, Math.abs(x1 - x0) / 2);
        const sy = y1 > y0 ? 1 : -1;
        if (idx === 0 && y1 > y0) {
          // nueva rama: baja desde el commit padre y luego sigue a la derecha
          edges.push(`<path d="M${x0} ${y0} L${x0} ${y1 - sy * r} Q${x0} ${y1} ${x0 + r} ${y1} L${x1} ${y1}" />`);
        } else {
          // merge (u otra unión): avanza por su carril y entra en vertical al commit
          edges.push(`<path d="M${x0} ${y0} L${x1 - r} ${y0} Q${x1} ${y0} ${x1} ${y0 + sy * r} L${x1} ${y1}" />`);
        }
      });
    });

    lanes.forEach((name, i) => {
      labels.push(`<text class="lane" x="6" y="${padT + i * dy + 4}" fill="${LANE_COLORS[i % LANE_COLORS.length]}">${h(name === 'HEAD' ? '(detached)' : name).toUpperCase().slice(0, 9)}</text>`);
    });

    const headH = w.headHash();
    const curBr = w.currentBranch();
    list.forEach((c) => {
      const p = pos[c.hash];
      const col = LANE_COLORS[p.lane % LANE_COLORS.length];
      const isNew = !seen.has(c.hash);
      const isHead = c.hash === headH;
      nodes.push(`<g class="node ${isNew ? 'new' : ''} ${isHead ? 'head' : ''}" transform="translate(${p.x} ${p.y})">
        <title>${h(short(c.hash))} · ${h(c.msg)} — ${h(c.author.name)}</title>
        ${isHead ? '<circle class="halo" r="21" />' : ''}
        <circle r="14" fill="${col}" />
        ${c.parents.length > 1 ? '<circle r="5" class="merge-dot" />' : ''}
        <text class="hash" y="31">${short(c.hash)}</text>
      </g>`);
    });

    // etiquetas de ramas (apiladas sobre el commit)
    const stack = {};
    const tag = (hash, text, cls) => {
      const p = pos[hash];
      if (!p) return;
      const k = (stack[hash] = (stack[hash] || 0) + 1);
      const y = p.y - 22 - k * 17;
      const wTxt = text.length * 6.6 + 12;
      labels.push(`<g class="ref ${cls}" transform="translate(${p.x - wTxt / 2} ${y})"><rect width="${wTxt}" height="15" rx="2" /><text x="${wTxt / 2}" y="11">${h(text)}</text></g>`);
    };
    Object.entries(repo.branches).forEach(([b, x]) => { if (x) tag(x, (b === curBr ? 'HEAD → ' : '') + b, b === curBr ? 'cur' : 'br'); });
    if (!curBr && headH) tag(headH, 'HEAD', 'det');
    Object.entries(repo.remoteRefs).forEach(([r, x]) => tag(x, r, 'rem'));

    const maxStack = Math.max(0, ...Object.values(stack));
    const topPad = Math.max(0, maxStack * 17 + 30 - padT);

    el.innerHTML = `
      <div class="graph-wrap">
        <svg class="live-graph" width="${W}" height="${H + topPad}" viewBox="0 ${-topPad} ${W} ${H + topPad}">
          <g class="edges">${edges.join('')}</g>
          ${nodes.join('')}
          ${labels.join('')}
        </svg>
      </div>
      <p class="live-legend">${list.length} commit(s) · ${Object.keys(repo.branches).filter((b) => repo.branches[b]).length} rama(s) · HEAD en <b>${h(curBr || short(headH) + ' (detached)')}</b></p>`;
    list.forEach((c) => seen.add(c.hash));
    el._seen = seen;
    const wrap = el.querySelector('.graph-wrap');
    wrap.scrollLeft = wrap.scrollWidth;
  }

  /* ======================= LOCAL ↔ REMOTO ======================= */
  function renderRemote(el, w) {
    const repo = w.repo;
    if (!w.dir) { el.innerHTML = `<p class="live-note">💡 Estás en ~. Entra a una carpeta:  cd carpeta-b</p>`; return; }
    if (!repo) { el.innerHTML = `<p class="live-note">💡 ${h(prettyDir(w.cwd))} aún no es un repositorio. Empieza con  git init  y haz un commit.</p>`; return; }
    const url = repo.remotes.origin;
    const cloud = url ? w.cloud[url] : null;
    const lb = Object.entries(repo.branches).filter(([, x]) => x);
    const rb = cloud ? Object.entries(cloud.branches) : [];
    const nLocal = Object.keys(repo.commits).length;
    const nRemote = cloud ? Object.keys(cloud.commits).length : 0;
    let sync = '';
    const br = w.currentBranch();
    if (url && br && cloud && cloud.branches[br]) {
      const L = repo.branches[br], R = cloud.branches[br];
      const merged = { commits: { ...cloud.commits, ...repo.commits } };
      if (L === R) sync = '<span class="ok">✔ sincronizado</span>';
      else if (w.isAncestor(merged, R, L)) sync = '<span class="warn">⬆ tienes commits por subir (push)</span>';
      else if (w.isAncestor(merged, L, R)) sync = '<span class="warn">⬇ hay commits nuevos en la nube (pull)</span>';
      else sync = '<span class="bad">⚠ historias divergentes (pull y luego push)</span>';
    } else if (url) sync = '<span class="warn">la nube aún no tiene esta rama → push</span>';

    el.innerHTML = `
      <div class="remote">
        <div class="side local" data-side="local">
          <img class="side-img" src="${SP}gitFolder.png" alt="">
          <h4>LOCAL · ~/${h(w.cwd)}</h4>
          <ul>${lb.length ? lb.map(([b, x]) => `<li><b>${h(b)}</b> → ${short(x)} <small>${h(repo.commits[x].msg)}</small></li>`).join('') : '<li class="empty">sin commits</li>'}</ul>
          <p class="count">${nLocal} commit(s)</p>
        </div>
        <div class="wire ${url ? 'on' : ''}">
          <span class="wire-name">${url ? 'origin' : 'sin remoto'}</span>
          <img class="w-up" src="${SP}arrowBlue.png" alt="">
          ${sync ? `<div class="sync">${sync}</div>` : ''}
        </div>
        <div class="side cloud ${url ? '' : 'off'}" data-side="cloud">
          <img class="side-img" src="${SP}cloudBig.png" alt="">
          <h4 title="${h(url || '')}">${url ? h(url.replace(/^https?:\/\//, '')) : 'REMOTO (nube)'}</h4>
          <ul>${!url ? '<li class="empty">git remote add origin URL</li>' : rb.length ? rb.map(([b, x]) => `<li><b>${h(b)}</b> → ${short(x)} <small>${h(cloud.commits[x].msg)}</small></li>`).join('') : '<li class="empty">vacío · haz push</li>'}</ul>
          <p class="count">${url ? nRemote + ' commit(s)' : ''}</p>
        </div>
      </div>`;
  }

  const RENDER = { folders: renderFolders, areas: renderAreas, graph: renderGraph, remote: renderRemote };

  function render(el, world) {
    const fn = RENDER[el.dataset.live];
    if (fn) fn(el, world);
  }

  /* animaciones según el evento */
  function animate(el, ev) {
    const kind = el.dataset.live;
    const q = (s) => el.querySelector(s);
    if (kind === 'areas') {
      if (ev.type === 'add' && ev.files && ev.files.length) fly(q('[data-area="work"] .area-block'), q('[data-area="stage"] .area-block'));
      if (ev.type === 'commit') fly(q('[data-area="stage"] .area-block'), q('[data-area="repo"] .area-block'));
      if (ev.type === 'restore' || (ev.type === 'checkout' && ev.detached)) fly(q('[data-area="repo"] .area-block'), q('[data-area="work"] .area-block'));
    }
    if (kind === 'remote') {
      if (ev.type === 'push') fly(q('[data-side="local"] .side-img'), q('[data-side="cloud"] .side-img'));
      if (ev.type === 'pull' || ev.type === 'fetch') fly(q('[data-side="cloud"] .side-img'), q('[data-side="local"] .side-img'));
      if (ev.type === 'teammate') { const c = q('[data-side="cloud"] .side-img'); if (c) { c.classList.remove('hit'); void c.offsetWidth; c.classList.add('hit'); } }
    }
    if (kind === 'folders') {
      if (ev.type === 'init' || ev.type === 'clone') {
        const d = el.querySelector(`[data-dir="${ev.dir}"]`);
        if (d) d.classList.add('just');
      }
    }
  }

  window.Visuals = { render, animate, fly };
})();
