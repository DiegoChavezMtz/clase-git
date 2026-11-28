/* ==========================================================================
   Motor de Git simulado (todo en memoria, sin servidor)
   Mundo = carpetas en ~ + "la nube" (repos remotos por URL)
   ========================================================================== */
(function () {
  'use strict';

  const SEED_URL = 'https://github.com/devquest/proyecto.git';

  /* ---------- utilidades ---------- */
  const copy = (o) => JSON.parse(JSON.stringify(o));

  function hash(str) {
    let out = '';
    for (let k = 0; k < 5; k++) {
      let h1 = 0xdeadbeef ^ k, h2 = 0x41c6ce57 ^ (k * 7919);
      const s = str + '#' + k;
      for (let i = 0; i < s.length; i++) {
        const ch = s.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      out += (h1 >>> 0).toString(16).padStart(8, '0');
    }
    return out;
  }

  function tokenize(line) {
    const re = /"([^"]*)"|“([^”]*)”|'([^']*)'|(>>|>)|([^\s"'“>]+)/g;
    const t = [];
    let m;
    while ((m = re.exec(line))) {
      if (m[1] !== undefined) t.push({ v: m[1], q: true });
      else if (m[2] !== undefined) t.push({ v: m[2], q: true });
      else if (m[3] !== undefined) t.push({ v: m[3], q: true });
      else if (m[4] !== undefined) t.push({ v: m[4], op: true });
      else t.push({ v: m[5] });
    }
    return t;
  }

  function splitChain(line) {
    // separa por && respetando comillas
    const parts = [];
    let cur = '', q = null;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === q || (q === '“' && c === '”')) q = null; cur += c; continue; }
      if (c === '"' || c === "'" || c === '“') { q = c; cur += c; continue; }
      if (c === '&' && line[i + 1] === '&') { parts.push(cur.trim()); cur = ''; i++; continue; }
      cur += c;
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts;
  }

  // las llaves del usuario se protegen para no confundirse con el marcado de colores
  const esc = (s) => String(s).replace(/\{/g, '\u0001').replace(/\}/g, '\u0002');

  function fmtDate(ts) {
    const d = new Date(ts);
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const p = (n) => String(n).padStart(2, '0');
    return `${days[d.getDay()]} ${mon[d.getMonth()]} ${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} ${d.getFullYear()}`;
  }

  function diffTrees(a, b) {
    const r = { added: [], modified: [], deleted: [] };
    for (const f of Object.keys(b)) {
      if (!(f in a)) r.added.push(f);
      else if (a[f] !== b[f]) r.modified.push(f);
    }
    for (const f of Object.keys(a)) if (!(f in b)) r.deleted.push(f);
    return r;
  }
  const isEmptyDiff = (d) => !d.added.length && !d.modified.length && !d.deleted.length;

  function lineDiff(a, b) {
    const A = a ? a.replace(/\n$/, '').split('\n') : [];
    const B = b ? b.replace(/\n$/, '').split('\n') : [];
    const n = A.length, m = B.length;
    const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { out.push(' ' + A[i]); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) out.push('-' + A[i++]);
      else out.push('+' + B[j++]);
    }
    while (i < n) out.push('-' + A[i++]);
    while (j < m) out.push('+' + B[j++]);
    return out;
  }

  /* ---------- repositorio ---------- */
  function newRepo() {
    return {
      commits: {},
      branches: {},
      head: { type: 'branch', name: 'master' },
      index: {},
      remotes: {},
      remoteRefs: {},
      merging: null,
    };
  }

  /* ======================================================================= */
  class World {
    constructor() {
      this.listeners = [];
      this.reset(true);
    }

    on(fn) { this.listeners.push(fn); }
    emit(type, detail = {}) { this.listeners.forEach((fn) => fn({ type, ...detail })); }

    reset(silent) {
      this.seq = 0;
      this.editCount = 0;
      this.config = { name: 'Dev', email: 'dev@devquest.io' };
      this.dirs = {
        'carpeta-a': { files: { 'notas.txt': 'Ideas para el proyecto\n' }, repo: null },
        'carpeta-b': {
          files: {
            'index.html': '<h1>Hola Git</h1>\n',
            'style.css': 'h1 { color: purple; }\n',
            'app.js': 'console.log("hola");\n',
          },
          repo: null,
        },
        'carpeta-c': { files: { 'foto.png': '[imagen]\n' }, repo: null },
      };
      this.cwd = 'carpeta-b';
      this.cloud = {};
      this.seedCloud();
      if (!silent) this.emit('reset');
    }

    seedCloud() {
      const remote = { commits: {}, branches: {} };
      const t1 = { 'README.md': '# Proyecto DevQuest\n' };
      const c1 = this.makeCommit(remote, { msg: 'Commit inicial', parents: [], tree: t1, branch: 'master', author: { name: 'Ana', email: 'ana@devquest.io' } });
      const t2 = { ...t1, 'index.html': '<h1>DevQuest</h1>\n' };
      const c2 = this.makeCommit(remote, { msg: 'Agrega página principal', parents: [c1], tree: t2, branch: 'master', author: { name: 'Luis', email: 'luis@devquest.io' } });
      const t3 = { ...t2, 'style.css': 'body { background: #d3edea; }\n' };
      const c3 = this.makeCommit(remote, { msg: 'Agrega estilos', parents: [c2], tree: t3, branch: 'master', author: { name: 'Ana', email: 'ana@devquest.io' } });
      remote.branches.master = c3;
      this.cloud[SEED_URL] = remote;
    }

    makeCommit(store, { msg, parents, tree, branch, author }) {
      this.seq++;
      const ts = Date.now() + this.seq;
      const h = hash(msg + parents.join(',') + JSON.stringify(tree) + ts + Math.random());
      store.commits[h] = { hash: h, msg, parents, tree: copy(tree), branch, author: author || { ...this.config }, ts, seq: this.seq };
      return h;
    }

    /* ---------- consultas ---------- */
    get dir() { return this.cwd ? this.dirs[this.cwd] : null; }
    get repo() { return this.dir ? this.dir.repo : null; }

    headHash(repo = this.repo) {
      if (!repo) return null;
      return repo.head.type === 'branch' ? repo.branches[repo.head.name] || null : repo.head.hash;
    }
    headTree(repo = this.repo) {
      const h = this.headHash(repo);
      return h ? repo.commits[h].tree : {};
    }
    currentBranch(repo = this.repo) {
      return repo && repo.head.type === 'branch' ? repo.head.name : null;
    }

    ancestors(repo, h) {
      const seen = new Set();
      const stack = h ? [h] : [];
      while (stack.length) {
        const x = stack.pop();
        if (seen.has(x) || !repo.commits[x]) continue;
        seen.add(x);
        repo.commits[x].parents.forEach((p) => stack.push(p));
      }
      return seen;
    }
    isAncestor(repo, a, b) { return this.ancestors(repo, b).has(a); }
    mergeBase(repo, a, b) {
      const A = this.ancestors(repo, a);
      const B = [...this.ancestors(repo, b)].filter((x) => A.has(x));
      B.sort((x, y) => repo.commits[y].seq - repo.commits[x].seq);
      return B[0] || null;
    }

    resolve(repo, ref) {
      if (!ref) return null;
      let m = ref.match(/^(.*?)(~(\d*))$/);
      if (m) {
        let h = this.resolve(repo, m[1] || 'HEAD');
        let n = m[3] === '' ? 1 : parseInt(m[3], 10);
        while (h && n-- > 0) h = repo.commits[h].parents[0] || null;
        return h;
      }
      if (ref === 'HEAD') return this.headHash(repo);
      if (repo.branches[ref] !== undefined) return repo.branches[ref];
      if (repo.remoteRefs[ref]) return repo.remoteRefs[ref];
      if (/^[0-9a-f]{4,40}$/i.test(ref)) {
        const hits = Object.keys(repo.commits).filter((h) => h.startsWith(ref.toLowerCase()));
        if (hits.length === 1) return hits[0];
      }
      return null;
    }

    status(repo = this.repo, dir = this.dir) {
      const head = this.headTree(repo);
      const staged = diffTrees(head, repo.index);
      const work = dir.files;
      const unstaged = { modified: [], deleted: [] };
      const untracked = [];
      for (const f of Object.keys(repo.index)) {
        if (!(f in work)) unstaged.deleted.push(f);
        else if (work[f] !== repo.index[f]) unstaged.modified.push(f);
      }
      for (const f of Object.keys(work)) if (!(f in repo.index)) untracked.push(f);
      return { staged, unstaged, untracked };
    }

    isClean(repo = this.repo) {
      const s = this.status(repo);
      return isEmptyDiff(s.staged) && !s.unstaged.modified.length && !s.unstaged.deleted.length;
    }

    /* ---------- ejecución ---------- */
    exec(line) {
      this.buf = [];
      this.clearFlag = false;
      const parts = splitChain(line);
      for (const p of parts) {
        const ok = this.execOne(p);
        if (ok === false) break;
      }
      return { lines: this.buf, clear: this.clearFlag };
    }

    out(s = '') { this.buf.push(s); }
    err(s) { this.buf.push('{red}' + s + '{/}'); return false; }
    tip(s) { this.buf.push('{tip}💡 ' + s + '{/}'); return false; }

    execOne(line) {
      if (!line.trim()) return true;
      const toks = tokenize(line);
      const redirIdx = toks.findIndex((t) => t.op);
      const cmd = toks[0].v;
      const args = toks.slice(1).map((t) => t.v);

      if (cmd === 'echo') return this.cmdEcho(toks);

      switch (cmd) {
        case 'help': return this.cmdHelp();
        case 'clear': case 'cls': this.clearFlag = true; this.buf = []; return true;
        case 'pwd': this.out('/home/dev' + (this.cwd ? '/' + this.cwd : '')); return true;
        case 'whoami': this.out(this.config.name); return true;
        case 'ls': return this.cmdLs(args);
        case 'cd': return this.cmdCd(args[0]);
        case 'mkdir': return this.cmdMkdir(args);
        case 'touch': return this.cmdTouch(args);
        case 'cat': return this.cmdCat(args);
        case 'rm': return this.cmdRm(args);
        case 'edit': case 'nano': case 'code': case 'vim': return this.cmdEdit(args);
        case 'companero': case 'compañero': return this.cmdTeammate();
        case 'reiniciar': case 'reset-demo':
          this.reset(); this.clearFlag = true; this.buf = [];
          this.out('{green}✔ Mundo reiniciado. Estás en ~/carpeta-b{/}');
          return true;
        case 'git': return this.git(args, redirIdx);
        default:
          if (redirIdx >= 0) return this.err(`bash: ${cmd}: comando no encontrado`);
          return this.err(`bash: ${cmd}: comando no encontrado. Escribe {/}{yellow}help{/}{red} para ver los comandos.`);
      }
    }

    cmdHelp() {
      const L = [
        '{title}COMANDOS DISPONIBLES{/}',
        '{dim}── Archivos ─────────────────────────────{/}',
        '  {cyan}ls{/} [-a]              lista archivos',
        '  {cyan}cd{/} <carpeta> | ..    cambia de carpeta',
        '  {cyan}mkdir{/} <nombre>       crea una carpeta en ~',
        '  {cyan}touch{/} <archivo>      crea un archivo vacío',
        '  {cyan}echo{/} "txt" > archivo escribe ( >> agrega )',
        '  {cyan}edit{/} <archivo>       simula editar (agrega una línea)',
        '  {cyan}cat{/} / {cyan}rm{/} <archivo>',
        '{dim}── Git ──────────────────────────────────{/}',
        '  {yellow}git init{/}             {yellow}git status{/}        {yellow}git add{/} <archivo|.>',
        '  {yellow}git commit -m "msg"{/}  {yellow}git log{/} [--oneline] {yellow}git diff{/} [--staged]',
        '  {yellow}git branch{/} [nombre]  {yellow}git checkout{/} <rama|hash> [-b]',
        '  {yellow}git switch{/} [-c] rama {yellow}git merge{/} <rama>  {yellow}git restore{/} [--staged]',
        '  {yellow}git remote add origin URL{/}   {yellow}git remote -v{/}',
        '  {yellow}git push origin master{/}      {yellow}git pull origin master{/}',
        '  {yellow}git clone URL{/}               {yellow}git config user.name "Tu nombre"{/}',
        '{dim}── Extras ───────────────────────────────{/}',
        '  {cyan}companero{/}            un compañero sube un commit a origin',
        '  {cyan}clear{/}  ·  {cyan}reiniciar{/}  ·  ↑↓ historial  ·  Tab autocompleta',
        '  {cyan}&&{/} encadena comandos:  {dim}edit app.js && git commit -am "v2"{/}',
        `{dim}Repo de prueba en la nube: ${SEED_URL}{/}`,
      ];
      L.forEach((l) => this.out(l));
      return true;
    }

    needDir() {
      if (!this.cwd) return this.err('Estás en ~ (home). Entra a una carpeta:  cd carpeta-b');
      return true;
    }

    cmdLs(args) {
      const all = args.includes('-a') || args.includes('-la') || args.includes('-al');
      if (!this.cwd) {
        const names = Object.keys(this.dirs).map((n) => (this.dirs[n].repo ? `{orange}${n}/{/}` : `{blue}${n}/{/}`));
        this.out(names.join('   '));
        return true;
      }
      const files = Object.keys(this.dir.files).sort();
      const items = [];
      if (all) items.push('{dim}.{/}', '{dim}..{/}');
      if (all && this.repo) items.push('{orange}.git/{/}');
      files.forEach((f) => items.push(f));
      this.out(items.length ? items.join('   ') : '{dim}(carpeta vacía){/}');
      if (all && this.repo) this.tip('La carpeta oculta .git es donde Git guarda todo el historial.');
      return true;
    }

    cmdCd(target) {
      if (!target || target === '~' || target === '/home/dev' || target === '..' || target === '../') {
        if (target === '..' && !this.cwd) return true;
        this.cwd = null; this.emit('cd'); return true;
      }
      const name = target.replace(/^~\//, '').replace(/^\.\.\//, '').replace(/\/$/, '');
      if (this.cwd && !target.startsWith('~') && !target.startsWith('..')) {
        return this.err(`cd: ${target}: No existe el directorio (en este simulador las carpetas viven en ~)`);
      }
      if (!this.dirs[name]) return this.err(`cd: ${target}: No existe el archivo o el directorio`);
      this.cwd = name;
      this.emit('cd');
      return true;
    }

    cmdMkdir(args) {
      const n = args[0];
      if (!n) return this.err('mkdir: falta un operando');
      if (this.cwd) return this.err('En este simulador crea carpetas desde ~ :  cd ~ && mkdir ' + n);
      if (this.dirs[n]) return this.err(`mkdir: ${n}: El archivo ya existe`);
      this.dirs[n] = { files: {}, repo: null };
      this.emit('mkdir');
      return true;
    }

    cmdTouch(args) {
      if (this.needDir() === false) return false;
      if (!args.length) return this.err('touch: falta un operando');
      args.forEach((f) => { if (!(f in this.dir.files)) this.dir.files[f] = ''; });
      this.emit('fs');
      return true;
    }

    cmdEcho(toks) {
      const opIdx = toks.findIndex((t) => t.op);
      const text = toks.slice(1, opIdx < 0 ? undefined : opIdx).map((t) => t.v).join(' ');
      if (opIdx < 0) { this.out(esc(text)); return true; }
      if (this.needDir() === false) return false;
      const file = toks[opIdx + 1] && toks[opIdx + 1].v;
      if (!file) return this.err('bash: error de sintaxis cerca de `newline\'');
      const f = this.dir.files;
      if (toks[opIdx].v === '>>') f[file] = (f[file] || '') + text + '\n';
      else f[file] = text + '\n';
      this.emit('fs');
      return true;
    }

    cmdCat(args) {
      if (this.needDir() === false) return false;
      for (const a of args) {
        if (!(a in this.dir.files)) return this.err(`cat: ${a}: No existe el archivo`);
        this.dir.files[a].replace(/\n$/, '').split('\n').forEach((l) => this.out(esc(l)));
      }
      return true;
    }

    cmdRm(args) {
      if (this.needDir() === false) return false;
      const files = args.filter((a) => !a.startsWith('-'));
      if (!files.length) return this.err('rm: falta un operando');
      for (const a of files) {
        if (!(a in this.dir.files)) return this.err(`rm: ${a}: No existe el archivo`);
        delete this.dir.files[a];
      }
      this.emit('fs');
      return true;
    }

    cmdEdit(args) {
      if (this.needDir() === false) return false;
      const f = args[0];
      if (!f) return this.err('edit: indica un archivo, ej. edit index.html');
      this.editCount++;
      const ext = f.split('.').pop();
      const line = {
        html: `<p>Cambio #${this.editCount}</p>`,
        css: `.cambio-${this.editCount} { color: red; }`,
        js: `// cambio #${this.editCount}`,
      }[ext] || `Cambio #${this.editCount}`;
      const existed = f in this.dir.files;
      this.dir.files[f] = (this.dir.files[f] || '') + line + '\n';
      this.out(`{dim}✎ ${existed ? 'Editaste' : 'Creaste'} ${f}: + ${esc(line)}{/}`);
      this.emit('fs');
      return true;
    }

    cmdTeammate() {
      const repo = this.repo;
      if (!repo || !repo.remotes.origin) return this.err('Primero conecta un remoto:  git remote add origin URL  y haz  git push origin master');
      const remote = this.cloud[repo.remotes.origin];
      if (!remote || !remote.branches.master) return this.err('El remoto aún no tiene la rama master. Haz  git push origin master  primero.');
      const tip = remote.branches.master;
      const tree = copy(remote.commits[tip].tree);
      const n = Object.keys(remote.commits).length;
      tree['companero.txt'] = (tree['companero.txt'] || '') + `Aporte #${n} de Ana\n`;
      const h = this.makeCommit(remote, { msg: `Ana: aporte #${n}`, parents: [tip], tree, branch: 'master', author: { name: 'Ana', email: 'ana@devquest.io' } });
      remote.branches.master = h;
      this.out(`{magenta}👩‍💻 Ana hizo push a origin/master:{/} {yellow}${h.slice(0, 7)}{/} Ana: aporte #${n}`);
      this.tip('Tu copia local está atrasada. Tráete los cambios con  git pull origin master');
      this.emit('teammate', { hash: h });
      return true;
    }

    /* ================================ GIT ================================ */
    git(args) {
      const sub = args[0];
      const rest = args.slice(1);
      if (!sub || sub === 'help' || sub === '--help') {
        this.out('uso: git <comando> [<args>]   ·   escribe {yellow}help{/} para ver la lista');
        return true;
      }
      if (sub === '--version' || sub === 'version') { this.out('git version 2.47.0 (DevQuest)'); return true; }
      if (sub === 'config') return this.gitConfig(rest);
      if (sub === 'clone') return this.gitClone(rest);
      if (this.needDir() === false) return false;
      if (sub === 'init') return this.gitInit();
      if (!this.repo) return this.err('fatal: no es un repositorio git (ni ninguno de los directorios superiores): .git') || this.tip('Ejecuta  git init  para convertir esta carpeta en un repositorio.');

      const map = {
        status: this.gitStatus, add: this.gitAdd, commit: this.gitCommit, log: this.gitLog,
        branch: this.gitBranch, checkout: this.gitCheckout, switch: this.gitSwitch, merge: this.gitMerge,
        remote: this.gitRemote, push: this.gitPush, pull: this.gitPull, fetch: this.gitFetch,
        diff: this.gitDiff, restore: this.gitRestore, reset: this.gitReset, show: this.gitShow,
      };
      if (!map[sub]) return this.err(`git: '${sub}' no es un comando de git. Mira 'help'.`);
      return map[sub].call(this, rest);
    }

    gitConfig(a) {
      const vals = a.filter((x) => !x.startsWith('--'));
      const key = vals[0], val = vals[1];
      if (!key) return this.err('uso: git config user.name "Tu nombre"');
      const k = key === 'user.name' ? 'name' : key === 'user.email' ? 'email' : null;
      if (!k) return this.err(`error: clave no soportada: ${key}`);
      if (val === undefined) { this.out(this.config[k]); return true; }
      this.config[k] = val;
      return true;
    }

    gitInit() {
      if (this.repo) { this.out(`Reinitialized existing Git repository in /home/dev/${this.cwd}/.git/`); return true; }
      this.dir.repo = newRepo();
      this.out(`Initialized empty Git repository in /home/dev/${this.cwd}/.git/`);
      this.tip(`¡${this.cwd} ahora es un repositorio! Git solo controla lo que está dentro de esta carpeta.`);
      this.emit('init', { dir: this.cwd });
      return true;
    }

    gitStatus() {
      const repo = this.repo;
      const s = this.status();
      const br = this.currentBranch();
      if (br) this.out(`On branch ${br}`);
      else this.out(`{red}HEAD detached at ${this.headHash().slice(0, 7)}{/}`);
      if (repo.merging) this.out(`{yellow}You have unmerged paths. (fix conflicts and run "git commit"){/}`);
      if (br && repo.remotes.origin && repo.remoteRefs['origin/' + br]) {
        const L = this.headHash(), R = repo.remoteRefs['origin/' + br];
        if (L === R) this.out(`Your branch is up to date with 'origin/${br}'.`);
        else if (this.isAncestor(repo, R, L)) this.out(`Your branch is ahead of 'origin/${br}'.`);
        else if (this.isAncestor(repo, L, R)) this.out(`Your branch is behind 'origin/${br}'.`);
      }
      if (!this.headHash()) this.out('\nNo commits yet');
      let any = false;
      if (!isEmptyDiff(s.staged)) {
        any = true;
        this.out('\nChanges to be committed:');
        this.out('  {dim}(use "git restore --staged <file>..." to unstage){/}');
        s.staged.added.forEach((f) => this.out(`\t{green}new file:   ${f}{/}`));
        s.staged.modified.forEach((f) => this.out(`\t{green}modified:   ${f}{/}`));
        s.staged.deleted.forEach((f) => this.out(`\t{green}deleted:    ${f}{/}`));
      }
      if (s.unstaged.modified.length || s.unstaged.deleted.length) {
        any = true;
        this.out('\nChanges not staged for commit:');
        this.out('  {dim}(use "git add <file>..." to update what will be committed){/}');
        s.unstaged.modified.forEach((f) => this.out(`\t{red}modified:   ${f}{/}`));
        s.unstaged.deleted.forEach((f) => this.out(`\t{red}deleted:    ${f}{/}`));
      }
      if (s.untracked.length) {
        any = true;
        this.out('\nUntracked files:');
        this.out('  {dim}(use "git add <file>..." to include in what will be committed){/}');
        s.untracked.forEach((f) => this.out(`\t{red}${f}{/}`));
      }
      if (!any) this.out('\nnothing to commit, working tree clean');
      if (s.untracked.length || s.unstaged.modified.length) this.tip('Rojo = Working Area. Usa  git add .  para pasarlos al Staging Area.');
      else if (!isEmptyDiff(s.staged)) this.tip('Verde = Staging Area. Usa  git commit -m "mensaje"  para tomar la snapshot.');
      return true;
    }

    gitAdd(a) {
      const repo = this.repo, work = this.dir.files;
      if (!a.length) return this.err('Nothing specified, nothing added.') || this.tip('Prueba  git add .  para agregar todo.');
      const before = copy(repo.index);
      for (const p of a) {
        if (p === '.' || p === '-A' || p === '--all' || p === '*') {
          repo.index = copy(work);
        } else if (p in work) {
          repo.index[p] = work[p];
        } else if (p in repo.index) {
          delete repo.index[p];
        } else {
          return this.err(`fatal: pathspec '${p}' did not match any files`);
        }
      }
      const changed = diffTrees(before, repo.index);
      const files = [...changed.added, ...changed.modified, ...changed.deleted];
      if (repo.merging) {
        Object.keys(repo.index).forEach((f) => { if (/^<<<<<<< /m.test(repo.index[f])) this.out(`{yellow}⚠ ${f} aún tiene marcas de conflicto{/}`); });
      }
      if (files.length) this.tip(`${files.length} archivo(s) pasaron al Staging Area: ${files.join(', ')}`);
      else this.out('{dim}(sin cambios nuevos que agregar){/}');
      this.emit('add', { files });
      return true;
    }

    gitCommit(a) {
      const repo = this.repo;
      let msg = null, all = false;
      for (let i = 0; i < a.length; i++) {
        const x = a[i];
        if (x === '-m' || x === '--message') msg = a[++i];
        else if (x === '-am' || x === '-a' && a[i + 1] === '-m') { all = true; if (x === '-am') msg = a[++i]; }
        else if (x === '-a' || x === '--all') all = true;
        else if (/^-m./.test(x)) msg = x.slice(2);
      }
      if (all) {
        Object.keys(repo.index).forEach((f) => {
          if (f in this.dir.files) repo.index[f] = this.dir.files[f];
          else delete repo.index[f];
        });
      }
      if (msg === null || msg === undefined) {
        return this.err('Aborting commit due to empty commit message.') || this.tip('Usa  git commit -m "mensaje de confirmación"');
      }
      const staged = diffTrees(this.headTree(), repo.index);
      if (isEmptyDiff(staged) && !repo.merging) {
        const s = this.status();
        this.out(`On branch ${this.currentBranch() || 'HEAD'}`);
        if (s.untracked.length || s.unstaged.modified.length) {
          this.out('{red}no changes added to commit (use "git add"){/}');
          this.tip('El Staging Area está vacío. Primero  git add .');
        } else this.out('nothing to commit, working tree clean');
        return false;
      }
      const conflicted = Object.keys(repo.index).filter((f) => /^<<<<<<< /m.test(repo.index[f]));
      if (conflicted.length) return this.err(`error: Committing is not possible because you have unmerged files: ${conflicted.join(', ')}`);
      const parents = [this.headHash()].filter(Boolean);
      if (repo.merging) parents.push(repo.merging.theirs);
      const br = this.currentBranch();
      const h = this.makeCommit(repo, { msg, parents, tree: repo.index, branch: br || this.branchOf(repo, parents[0]) || 'HEAD' });
      const root = !parents.length;
      if (br) repo.branches[br] = h;
      else repo.head = { type: 'detached', hash: h };
      const wasMerge = !!repo.merging;
      repo.merging = null;
      const n = staged.added.length + staged.modified.length + staged.deleted.length;
      this.out(`[${br || 'detached HEAD'}${root ? ' (root-commit)' : ''} {yellow}${h.slice(0, 7)}{/}] ${esc(msg)}`);
      this.out(` ${n} file${n === 1 ? '' : 's'} changed`);
      staged.added.forEach((f) => this.out(` create mode 100644 ${f}`));
      this.tip(`📸 Snapshot guardada con el id ${h.slice(0, 7)}… Tu repo tiene ${Object.keys(repo.commits).length} commit(s).`);
      this.emit('commit', { hash: h, merge: wasMerge });
      return true;
    }

    branchOf(repo, h) {
      return h && repo.commits[h] ? repo.commits[h].branch : null;
    }

    decorations(repo, h) {
      const d = [];
      const hh = this.headHash(repo);
      const br = this.currentBranch(repo);
      if (h === hh && !br) d.push('{cyan}HEAD{/}');
      Object.keys(repo.branches).forEach((b) => {
        if (repo.branches[b] === h) d.push(b === br ? `{cyan}HEAD -> {/}{green}${b}{/}` : `{green}${b}{/}`);
      });
      Object.keys(repo.remoteRefs).forEach((r) => { if (repo.remoteRefs[r] === h) d.push(`{red}${r}{/}`); });
      return d.length ? `{yellow}({/}${d.join('{yellow}, {/}')}{yellow}){/} ` : '';
    }

    gitLog(a) {
      const repo = this.repo;
      const oneline = a.includes('--oneline');
      const allRefs = a.includes('--all');
      const start = this.headHash();
      if (!start && !allRefs) return this.err(`fatal: your current branch '${this.currentBranch()}' does not have any commits yet`);
      let set = this.ancestors(repo, start);
      if (allRefs) {
        Object.values(repo.branches).forEach((b) => this.ancestors(repo, b).forEach((x) => set.add(x)));
        Object.values(repo.remoteRefs).forEach((b) => this.ancestors(repo, b).forEach((x) => set.add(x)));
      }
      const list = [...set].map((h) => repo.commits[h]).sort((x, y) => y.seq - x.seq);
      const nIdx = a.findIndex((x) => /^-\d+$/.test(x));
      const lim = nIdx >= 0 ? parseInt(a[nIdx].slice(1), 10) : Infinity;
      list.slice(0, lim).forEach((c, i) => {
        const g = a.includes('--graph') ? '{red}*{/} ' : '';
        if (oneline) this.out(`${g}{yellow}${c.hash.slice(0, 7)}{/} ${this.decorations(repo, c.hash)}${esc(c.msg)}`);
        else {
          if (i) this.out('');
          this.out(`${g}{yellow}commit ${c.hash}{/} ${this.decorations(repo, c.hash)}`);
          if (c.parents.length > 1) this.out(`Merge: ${c.parents.map((p) => p.slice(0, 7)).join(' ')}`);
          this.out(`Author: ${esc(c.author.name)} <${c.author.email}>`);
          this.out(`Date:   ${fmtDate(c.ts)}`);
          this.out('');
          this.out(`    ${esc(c.msg)}`);
        }
      });
      if (!oneline) this.tip('Cada commit tiene un hash único. Puedes regresar a uno con  git checkout <hash>');
      return true;
    }

    gitShow(a) {
      const repo = this.repo;
      const h = this.resolve(repo, a[0] || 'HEAD');
      if (!h) return this.err(`fatal: ambiguous argument '${a[0]}': unknown revision`);
      const c = repo.commits[h];
      this.out(`{yellow}commit ${c.hash}{/} ${this.decorations(repo, h)}`);
      this.out(`Author: ${esc(c.author.name)} <${c.author.email}>`);
      this.out(`Date:   ${fmtDate(c.ts)}\n`);
      this.out(`    ${esc(c.msg)}\n`);
      this.out('{dim}Snapshot:{/} ' + Object.keys(c.tree).join('  '));
      return true;
    }

    gitBranch(a) {
      const repo = this.repo;
      const del = a.findIndex((x) => x === '-d' || x === '-D' || x === '--delete');
      if (del >= 0) {
        const n = a[del + 1];
        if (!repo.branches[n] && repo.branches[n] !== null) return this.err(`error: branch '${n}' not found.`);
        if (n === this.currentBranch()) return this.err(`error: Cannot delete branch '${n}' checked out`);
        const h = repo.branches[n];
        delete repo.branches[n];
        this.out(`Deleted branch ${n} (was ${String(h).slice(0, 7)}).`);
        this.emit('branch');
        return true;
      }
      const names = a.filter((x) => !x.startsWith('-'));
      if (!names.length) {
        const br = this.currentBranch();
        if (!br) this.out(`* {green}(HEAD detached at ${this.headHash().slice(0, 7)}){/}`);
        const list = Object.keys(repo.branches).filter((b) => repo.branches[b]);
        if (!list.length && br) { this.out(`* {green}${br}{/}`); return true; }
        list.sort().forEach((b) => this.out(b === br ? `* {green}${b}{/}` : `  ${b}`));
        if (a.includes('-a') || a.includes('-r')) Object.keys(repo.remoteRefs).forEach((r) => this.out(`  {red}remotes/${r}{/}`));
        return true;
      }
      const n = names[0];
      if (!this.headHash()) return this.err(`fatal: Not a valid object name: '${this.currentBranch()}'.`) || this.tip('Necesitas al menos un commit antes de crear ramas.');
      if (repo.branches[n]) return this.err(`fatal: A branch named '${n}' already exists.`);
      const at = names[1] ? this.resolve(repo, names[1]) : this.headHash();
      if (!at) return this.err(`fatal: Not a valid object name: '${names[1]}'.`);
      repo.branches[n] = at;
      this.tip(`Rama "${n}" creada: es solo un puntero al commit ${at.slice(0, 7)}. Cámbiate con  git checkout ${n}`);
      this.emit('branch', { name: n });
      return true;
    }

    moveTo(repo, target, headSpec) {
      // actualiza HEAD, index y working tree conservando archivos sin seguimiento
      const s = this.status();
      const untracked = {};
      s.untracked.forEach((f) => (untracked[f] = this.dir.files[f]));
      const tree = target ? repo.commits[target].tree : {};
      repo.head = headSpec;
      repo.index = copy(tree);
      this.dir.files = { ...copy(tree), ...untracked };
    }

    gitCheckout(a) {
      const repo = this.repo;
      if (a[0] === '--' || (a.length && a.every((x) => x in this.dir.files || x in repo.index) && !repo.branches[a[0]] && !this.resolve(repo, a[0]))) {
        return this.gitRestore(a.filter((x) => x !== '--'));
      }
      const bi = a.findIndex((x) => x === '-b' || x === '-B');
      if (bi >= 0) {
        const n = a[bi + 1];
        if (!n) return this.err("error: switch `b' requires a value");
        if (repo.branches[n] && a[bi] === '-b') return this.err(`fatal: A branch named '${n}' already exists.`);
        const at = this.headHash();
        if (!at) { repo.head = { type: 'branch', name: n }; this.out(`Switched to a new branch '${n}'`); this.emit('checkout'); return true; }
        repo.branches[n] = at;
        repo.head = { type: 'branch', name: n };
        this.out(`Switched to a new branch '${n}'`);
        this.emit('branch', { name: n });
        this.emit('checkout', { branch: n });
        return true;
      }
      const ref = a.find((x) => !x.startsWith('-'));
      if (!ref) return this.err('uso: git checkout <rama|hash>');
      return this.switchTo(ref);
    }

    gitSwitch(a) {
      const repo = this.repo;
      const ci = a.findIndex((x) => x === '-c' || x === '--create');
      if (ci >= 0) return this.gitCheckout(['-b', a[ci + 1]]);
      const ref = a.find((x) => !x.startsWith('-'));
      if (!ref) return this.err('fatal: missing branch or commit argument');
      if (!repo.branches[ref] && !repo.remoteRefs['origin/' + ref]) return this.err(`fatal: invalid reference: ${ref}`);
      return this.switchTo(ref);
    }

    switchTo(ref) {
      const repo = this.repo;
      let isBranch = repo.branches[ref] !== undefined;
      // rama remota sin rama local → crear tracking
      if (!isBranch && repo.remoteRefs['origin/' + ref]) {
        repo.branches[ref] = repo.remoteRefs['origin/' + ref];
        isBranch = true;
        this.out(`branch '${ref}' set up to track 'origin/${ref}'.`);
      }
      const target = isBranch ? repo.branches[ref] : this.resolve(repo, ref);
      if (!isBranch && !target) return this.err(`error: pathspec '${ref}' did not match any file(s) known to git`);
      if (isBranch && ref === this.currentBranch()) { this.out(`Already on '${ref}'`); return true; }
      if (!this.isClean() && target !== this.headHash()) {
        this.err('error: Your local changes to the following files would be overwritten by checkout.');
        this.out('Please commit your changes or stash them before you switch branches.');
        this.tip('Haz commit de tus cambios antes de cambiar de rama o de versión.');
        return false;
      }
      if (isBranch) {
        this.moveTo(repo, target, { type: 'branch', name: ref });
        this.out(`Switched to branch '${ref}'`);
        this.tip(`HEAD ahora apunta a la rama ${ref}. Tus archivos reflejan su último commit.`);
        this.emit('checkout', { branch: ref });
      } else {
        this.moveTo(repo, target, { type: 'detached', hash: target });
        this.out(`Note: switching to '${ref}'.\n`);
        this.out("You are in {yellow}'detached HEAD'{/} state. You can look around, make experimental");
        this.out('changes and commit them.\n');
        this.out(`HEAD is now at {yellow}${target.slice(0, 7)}{/} ${esc(repo.commits[target].msg)}`);
        this.tip('⏪ ¡Viajaste en el tiempo! Tus archivos están como en ese commit. Vuelve con  git checkout master');
        this.emit('checkout', { detached: target });
      }
      return true;
    }

    gitMerge(a) {
      const repo = this.repo;
      if (a.includes('--abort')) {
        if (!repo.merging) return this.err('fatal: There is no merge to abort (MERGE_HEAD missing).');
        repo.merging = null;
        this.moveTo(repo, this.headHash(), repo.head);
        this.out('Merge abortado.');
        this.emit('merge-abort');
        return true;
      }
      const ref = a.find((x) => !x.startsWith('-'));
      if (!ref) return this.err('uso: git merge <rama>');
      const theirs = this.resolve(repo, ref);
      if (!theirs) return this.err(`merge: ${ref} - not something we can merge`);
      const ours = this.headHash();
      if (!this.isClean()) return this.err('error: Your local changes would be overwritten by merge. Commit them first.');
      if (!ours) {
        this.moveTo(repo, theirs, repo.head);
        repo.branches[this.currentBranch()] = theirs;
        this.out(`Fast-forward`);
        this.emit('merge', { ff: true });
        return true;
      }
      if (this.isAncestor(repo, theirs, ours)) { this.out('Already up to date.'); return true; }
      const br = this.currentBranch();
      if (this.isAncestor(repo, ours, theirs)) {
        this.out(`Updating ${ours.slice(0, 7)}..${theirs.slice(0, 7)}`);
        this.out('Fast-forward');
        const d = diffTrees(repo.commits[ours].tree, repo.commits[theirs].tree);
        [...d.added, ...d.modified, ...d.deleted].forEach((f) => this.out(` ${f} | {green}+{/}{red}-{/}`));
        if (br) repo.branches[br] = theirs;
        this.moveTo(repo, theirs, br ? { type: 'branch', name: br } : { type: 'detached', hash: theirs });
        this.tip(`Fast-forward: ${br} solo avanzó su puntero hasta ${ref}.`);
        this.emit('merge', { ff: true, from: ref });
        return true;
      }
      // fusión de 3 vías
      const base = this.mergeBase(repo, ours, theirs);
      const B = base ? repo.commits[base].tree : {};
      const O = repo.commits[ours].tree, T = repo.commits[theirs].tree;
      const files = new Set([...Object.keys(B), ...Object.keys(O), ...Object.keys(T)]);
      const result = {};
      const conflicts = [];
      files.forEach((f) => {
        const b = B[f], o = O[f], t = T[f];
        if (o === t) { if (o !== undefined) result[f] = o; }
        else if (o === b) { if (t !== undefined) result[f] = t; }
        else if (t === b) { if (o !== undefined) result[f] = o; }
        else {
          conflicts.push(f);
          result[f] = `<<<<<<< HEAD\n${o || ''}=======\n${t || ''}>>>>>>> ${ref}\n`;
        }
      });
      if (conflicts.length) {
        repo.merging = { theirs, name: ref };
        this.dir.files = { ...this.dir.files, ...result };
        const clean = {};
        Object.keys(result).forEach((f) => { if (!conflicts.includes(f)) clean[f] = result[f]; });
        repo.index = { ...O, ...clean };
        conflicts.forEach((f) => this.out(`Auto-merging ${f}\n{red}CONFLICT (content): Merge conflict in ${f}{/}`));
        this.out('Automatic merge failed; fix conflicts and then commit the result.');
        this.tip(`💣 ¡Conflicto! Los dos editaron lo mismo. Revisa con  cat ${conflicts[0]} , corrige (echo "..." > ${conflicts[0]}), luego  git add . && git commit -m "Resuelve conflicto"`);
        this.emit('conflict', { files: conflicts });
        return false;
      }
      repo.index = copy(result);
      this.dir.files = { ...this.dir.files, ...copy(result) };
      Object.keys(O).forEach((f) => { if (!(f in result)) delete this.dir.files[f]; });
      const msg = `Merge branch '${ref}'${br && br !== 'master' ? ' into ' + br : ''}`;
      const h = this.makeCommit(repo, { msg, parents: [ours, theirs], tree: result, branch: br || 'HEAD' });
      if (br) repo.branches[br] = h; else repo.head = { type: 'detached', hash: h };
      this.out("Merge made by the 'ort' strategy.");
      const d = diffTrees(O, result);
      [...d.added, ...d.modified, ...d.deleted].forEach((f) => this.out(` ${f} | {green}+{/}`));
      this.tip(`🔀 Se creó un commit de merge (${h.slice(0, 7)}) que une ${br} con ${ref}.`);
      this.emit('merge', { hash: h, from: ref });
      return true;
    }

    gitDiff(a) {
      const repo = this.repo;
      const staged = a.includes('--staged') || a.includes('--cached');
      const from = staged ? this.headTree() : repo.index;
      const to = staged ? repo.index : this.dir.files;
      const files = new Set([...Object.keys(from), ...Object.keys(to)]);
      let any = false;
      files.forEach((f) => {
        if (!staged && !(f in repo.index)) return; // untracked no aparecen
        if (from[f] === to[f]) return;
        any = true;
        this.out(`{title}diff --git a/${f} b/${f}{/}`);
        this.out(`{dim}--- ${f in from ? 'a/' + f : '/dev/null'}{/}`);
        this.out(`{dim}+++ ${f in to ? 'b/' + f : '/dev/null'}{/}`);
        lineDiff(from[f], to[f]).forEach((l) => {
          if (l[0] === '+') this.out(`{green}${esc(l)}{/}`);
          else if (l[0] === '-') this.out(`{red}${esc(l)}{/}`);
          else this.out(`{dim}${esc(l)}{/}`);
        });
      });
      if (!any) this.out(`{dim}(sin diferencias${staged ? ' en el staging' : ' sin preparar'}){/}`);
      return true;
    }

    gitRestore(a) {
      const repo = this.repo;
      const staged = a.includes('--staged') || a.includes('-S');
      const files = a.filter((x) => !x.startsWith('-'));
      if (!files.length) return this.err('fatal: you must specify path(s) to restore');
      const head = this.headTree();
      for (let f of files) {
        const list = f === '.' ? Object.keys({ ...repo.index, ...this.dir.files }) : [f];
        for (const x of list) {
          if (staged) {
            if (x in head) repo.index[x] = head[x]; else delete repo.index[x];
          } else {
            if (x in repo.index) this.dir.files[x] = repo.index[x];
            else if (f !== '.') return this.err(`error: pathspec '${x}' did not match any file(s) known to git`);
          }
        }
      }
      this.tip(staged ? 'Saqué esos archivos del Staging Area (siguen modificados en tu Working Area).' : 'Descarté los cambios: el archivo volvió a como estaba en el Staging/último commit.');
      this.emit('restore');
      return true;
    }

    gitReset(a) {
      const repo = this.repo;
      const hard = a.includes('--hard');
      const ref = a.find((x) => !x.startsWith('-'));
      const target = ref ? this.resolve(repo, ref) : this.headHash();
      if (ref && !target && (ref in repo.index || ref in this.dir.files)) return this.gitRestore(['--staged', ref]);
      if (!target) return this.err(`fatal: ambiguous argument '${ref}'`);
      const br = this.currentBranch();
      if (br) repo.branches[br] = target; else repo.head = { type: 'detached', hash: target };
      repo.index = copy(repo.commits[target].tree);
      if (hard) {
        this.dir.files = copy(repo.commits[target].tree);
        this.out(`HEAD is now at {yellow}${target.slice(0, 7)}{/} ${esc(repo.commits[target].msg)}`);
      } else this.out('Unstaged changes after reset.');
      this.emit('reset-ref');
      return true;
    }

    gitRemote(a) {
      const repo = this.repo;
      if (!a.length || a[0] === '-v') {
        Object.entries(repo.remotes).forEach(([n, u]) => {
          if (a[0] === '-v') { this.out(`${n}\t${u} (fetch)`); this.out(`${n}\t${u} (push)`); }
          else this.out(n);
        });
        if (!Object.keys(repo.remotes).length) this.out('{dim}(sin remotos){/}');
        return true;
      }
      if (a[0] === 'add') {
        const [, name, url] = a;
        if (!name || !url) return this.err('uso: git remote add <nombre> <url>');
        if (repo.remotes[name]) return this.err(`error: remote ${name} already exists.`);
        repo.remotes[name] = url;
        this.tip(`"${name}" ahora es un alias para ${url}. Ya puedes hacer  git push ${name} ${this.currentBranch() || 'master'}`);
        this.emit('remote', { name, url });
        return true;
      }
      if (a[0] === 'remove' || a[0] === 'rm') {
        if (!repo.remotes[a[1]]) return this.err(`error: No such remote: '${a[1]}'`);
        delete repo.remotes[a[1]];
        Object.keys(repo.remoteRefs).forEach((r) => { if (r.startsWith(a[1] + '/')) delete repo.remoteRefs[r]; });
        this.emit('remote');
        return true;
      }
      return this.err(`error: subcomando desconocido: ${a[0]}`);
    }

    copyCommits(from, to, tip) {
      const seen = this.ancestors(from, tip);
      let n = 0;
      seen.forEach((h) => { if (!to.commits[h]) { to.commits[h] = copy(from.commits[h]); n++; } });
      return n;
    }

    gitPush(a) {
      const repo = this.repo;
      const pos = a.filter((x) => !x.startsWith('-'));
      const name = pos[0] || 'origin';
      const br = pos[1] || this.currentBranch();
      const url = repo.remotes[name];
      if (!url) {
        this.err(`fatal: '${name}' does not appear to be a git repository`);
        this.tip('Primero conecta el remoto:  git remote add origin URL');
        return false;
      }
      if (!br) return this.err('fatal: You are not currently on a branch.');
      const local = repo.branches[br];
      if (!local) return this.err(`error: src refspec ${br} does not match any`) || this.tip('Necesitas al menos un commit en esa rama antes de hacer push.');
      let remote = this.cloud[url];
      const created = !remote;
      if (!remote) remote = this.cloud[url] = { commits: {}, branches: {} };
      const rtip = remote.branches[br];
      if (rtip && rtip !== local && !this.isAncestor({ commits: { ...remote.commits, ...repo.commits } }, rtip, local)) {
        this.out(`To ${url}`);
        this.out(`{red} ! [rejected]        ${br} -> ${br} (fetch first){/}`);
        this.err(`error: failed to push some refs to '${url}'`);
        this.tip('El remoto tiene commits que tú no tienes. Primero  git pull origin ' + br);
        return false;
      }
      if (rtip === local) { this.out('Everything up-to-date'); return true; }
      const n = this.copyCommits(repo, remote, local);
      remote.branches[br] = local;
      repo.remoteRefs[`${name}/${br}`] = local;
      if (created) this.out('{dim}remote: Repositorio creado en la nube ☁{/}');
      this.out(`Enumerating objects: ${n * 3}, done.`);
      this.out(`Writing objects: 100% (${n * 3}/${n * 3}), done.`);
      this.out(`To ${url}`);
      this.out(rtip ? `   ${rtip.slice(0, 7)}..${local.slice(0, 7)}  ${br} -> ${br}` : ` * [new branch]      ${br} -> ${br}`);
      this.tip(`☁ Subiste ${n} commit(s) a ${name}/${br}. Ahora tu equipo puede verlos.`);
      this.emit('push', { remote: name, branch: br, count: n });
      return true;
    }

    fetchInto(repo, name) {
      const url = repo.remotes[name];
      const remote = this.cloud[url];
      if (!remote) return null;
      let n = 0;
      Object.entries(remote.branches).forEach(([b, h]) => {
        n += this.copyCommits(remote, repo, h);
        repo.remoteRefs[`${name}/${b}`] = h;
      });
      return n;
    }

    gitFetch(a) {
      const repo = this.repo;
      const name = a.find((x) => !x.startsWith('-')) || 'origin';
      if (!repo.remotes[name]) return this.err(`fatal: '${name}' does not appear to be a git repository`);
      const n = this.fetchInto(repo, name);
      if (n === null) return this.err(`fatal: repository '${repo.remotes[name]}' not found`);
      this.out(n ? `From ${repo.remotes[name]}\n   ${n} objeto(s) nuevos` : '{dim}(nada nuevo){/}');
      this.emit('fetch');
      return true;
    }

    gitPull(a) {
      const repo = this.repo;
      const pos = a.filter((x) => !x.startsWith('-'));
      const name = pos[0] || 'origin';
      const br = pos[1] || this.currentBranch() || 'master';
      if (!repo.remotes[name]) {
        this.err(`fatal: '${name}' does not appear to be a git repository`);
        this.tip('Primero conecta el remoto:  git remote add origin URL');
        return false;
      }
      const n = this.fetchInto(repo, name);
      if (n === null) return this.err(`fatal: repository '${repo.remotes[name]}' not found`);
      const rref = `${name}/${br}`;
      if (!repo.remoteRefs[rref]) return this.err(`fatal: couldn't find remote ref ${br}`);
      this.out(`From ${repo.remotes[name]}`);
      this.out(` * branch            ${br}       -> FETCH_HEAD`);
      const before = this.headHash();
      const ok = this.gitMergeQuiet(rref);
      const after = this.headHash();
      if (ok !== false) {
        if (before === after) this.tip('Ya tenías todo lo del remoto.');
        else this.tip(`⬇ Trajiste los cambios de ${rref} y se fusionaron con tu rama.`);
        this.emit('pull', { remote: name, branch: br, changed: before !== after });
      }
      return ok;
    }

    gitMergeQuiet(ref) {
      const buf = this.buf;
      const r = this.gitMerge([ref]);
      return r;
    }

    gitClone(a) {
      const url = a.find((x) => !x.startsWith('-'));
      if (!url) return this.err('fatal: You must specify a repository to clone.');
      const remote = this.cloud[url];
      const name = a.filter((x) => !x.startsWith('-'))[1] || url.replace(/\/$/, '').split('/').pop().replace(/\.git$/, '');
      if (!remote) {
        this.out(`Cloning into '${name}'...`);
        this.err(`fatal: repository '${url}' not found`);
        this.tip(`Prueba con el repo de ejemplo: git clone ${SEED_URL}`);
        return false;
      }
      if (this.cwd) {
        this.err(`En este simulador clona desde ~ :  cd ~ && git clone ${url}`);
        return false;
      }
      if (this.dirs[name]) return this.err(`fatal: destination path '${name}' already exists and is not an empty directory.`);
      const repo = newRepo();
      repo.remotes.origin = url;
      Object.entries(remote.branches).forEach(([b, h]) => {
        this.copyCommits(remote, repo, h);
        repo.remoteRefs[`origin/${b}`] = h;
      });
      const def = remote.branches.master ? 'master' : Object.keys(remote.branches)[0];
      const files = {};
      if (def) {
        repo.branches[def] = remote.branches[def];
        repo.head = { type: 'branch', name: def };
        repo.index = copy(repo.commits[repo.branches[def]].tree);
        Object.assign(files, copy(repo.index));
      }
      this.dirs[name] = { files, repo };
      const n = Object.keys(repo.commits).length;
      this.out(`Cloning into '${name}'...`);
      this.out(`remote: Enumerating objects: ${n * 3}, done.`);
      this.out(`Receiving objects: 100% (${n * 3}/${n * 3}), done.`);
      this.tip(`📥 Se descargó el repo completo (${n} commits) en ~/${name}. Entra con  cd ${name}`);
      this.emit('clone', { dir: name, url });
      return true;
    }

    /* ---------- autocompletado ---------- */
    completions(line) {
      const toks = line.split(/\s+/);
      const last = toks[toks.length - 1];
      let pool = [];
      if (toks.length === 1) pool = ['git', 'ls', 'cd', 'cat', 'echo', 'touch', 'edit', 'rm', 'mkdir', 'clear', 'help', 'pwd', 'companero', 'reiniciar'];
      else if (toks[0] === 'git' && toks.length === 2) pool = ['init', 'status', 'add', 'commit', 'log', 'branch', 'checkout', 'switch', 'merge', 'remote', 'push', 'pull', 'fetch', 'clone', 'diff', 'restore', 'reset', 'show', 'config'];
      else if (toks[0] === 'cd') pool = Object.keys(this.dirs).concat(['..', '~']);
      else {
        if (this.dir) pool = pool.concat(Object.keys(this.dir.files));
        if (this.repo) pool = pool.concat(Object.keys(this.repo.branches), Object.keys(this.repo.remotes), Object.keys(this.repo.remoteRefs));
        if (toks[0] === 'git' && toks[1] === 'remote' && toks.length === 3) pool = ['add', '-v', 'remove'];
      }
      return [...new Set(pool)].filter((p) => p.startsWith(last));
    }
  }

  window.GitWorld = World;
  window.GIT_SEED_URL = SEED_URL;
})();
