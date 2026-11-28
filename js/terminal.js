/* ==========================================================================
   Terminal interactiva
   ========================================================================== */
(function () {
  'use strict';

  const COLORS = ['red', 'green', 'yellow', 'cyan', 'blue', 'magenta', 'orange', 'dim', 'tip', 'title'];

  function render(markup) {
    let s = String(markup)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    // {color}texto{/}
    s = s.replace(/\{(\w+)\}([\s\S]*?)\{\/\}/g, (m, c, t) => (COLORS.includes(c) ? `<span class="t-${c}">${t}</span>` : t));
    s = s.replace(/\{\/\}/g, '');
    return s.replace(/\u0001/g, '{').replace(/\u0002/g, '}');
  }

  class Terminal {
    constructor(root, world) {
      this.root = root;
      this.world = world;
      this.history = [];
      this.hIdx = 0;
      this.busy = false;
      this.listeners = [];

      root.innerHTML = `
        <div class="term-bar">
          <span class="dot r"></span><span class="dot y"></span><span class="dot g"></span>
          <span class="term-title">dev@devquest — bash</span>
          <button class="term-btn" data-act="smaller" title="Letra más chica">A−</button>
          <button class="term-btn" data-act="bigger" title="Letra más grande">A+</button>
          <button class="term-btn" data-act="clear" title="Limpiar (Ctrl+L)">limpiar</button>
        </div>
        <div class="term-out" aria-live="polite"></div>
        <form class="term-line" autocomplete="off">
          <label class="prompt"></label>
          <input class="term-input" spellcheck="false" autocapitalize="off" aria-label="Escribe un comando" />
        </form>`;
      this.out = root.querySelector('.term-out');
      this.input = root.querySelector('.term-input');
      this.promptEl = root.querySelector('.prompt');
      this.form = root.querySelector('.term-line');

      this.form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (this.busy) return;
        const v = this.input.value;
        this.input.value = '';
        this.exec(v);
      });
      this.input.addEventListener('keydown', (e) => this.onKey(e));
      root.querySelector('[data-act="clear"]').addEventListener('click', () => { this.clear(); this.focus(); });
      let size = 16;
      try { size = parseFloat(localStorage.getItem('dq-term-size')) || 16; } catch (e) { /* nada */ }
      const applySize = () => {
        document.documentElement.style.setProperty('--term-size', size + 'px');
        try { localStorage.setItem('dq-term-size', String(size)); } catch (e) { /* nada */ }
        this.scroll();
      };
      applySize();
      root.querySelector('[data-act="smaller"]').addEventListener('click', () => { size = Math.max(12, size - 1); applySize(); });
      root.querySelector('[data-act="bigger"]').addEventListener('click', () => { size = Math.min(26, size + 1); applySize(); });
      this.out.addEventListener('click', () => { if (!window.getSelection().toString()) this.focus(); });

      this.updatePrompt();
      this.welcome();
    }

    onExec(fn) { this.listeners.push(fn); }

    welcome() {
      this.printLines([
        '{title}▓▓ DEVQUEST · GIT ▓▓{/}',
        '{dim}Terminal de práctica: todo ocurre en tu navegador, no se toca tu computadora.{/}',
        '',
        'Escribe {yellow}help{/} para ver los comandos o pulsa los botones {cyan}$ …{/} de cada diapositiva.',
        'Estás en {cyan}~/carpeta-b{/}.',
        '',
      ]);
    }

    promptHTML() {
      const w = this.world;
      const path = w.cwd ? '~/' + w.cwd : '~';
      let br = '';
      if (w.repo) {
        const b = w.currentBranch();
        br = b ? ` <span class="p-branch">(${b})</span>` : ` <span class="p-detached">(${w.headHash() ? w.headHash().slice(0, 7) : '?'}…)</span>`;
      }
      return `<span class="p-user">dev@devquest</span> <span class="p-path">${path}</span>${br} <span class="p-sign">$</span>`;
    }

    updatePrompt() { this.promptEl.innerHTML = this.promptHTML(); }

    printLines(lines) {
      const frag = document.createDocumentFragment();
      lines.forEach((l) => {
        String(l).split('\n').forEach((part) => {
          const d = document.createElement('div');
          d.className = 'line';
          d.innerHTML = render(part) || '&nbsp;';
          frag.appendChild(d);
        });
      });
      this.out.appendChild(frag);
      this.scroll();
    }

    scroll() { this.out.scrollTop = this.out.scrollHeight; }
    clear() { this.out.innerHTML = ''; }
    focus() { this.input.focus({ preventScroll: true }); }

    exec(cmd) {
      const echo = document.createElement('div');
      echo.className = 'line cmd';
      echo.innerHTML = `${this.promptHTML()} ${render(cmd.replace(/\{/g, '\u0001').replace(/\}/g, '\u0002'))}`;
      this.out.appendChild(echo);
      if (cmd.trim()) {
        if (this.history[this.history.length - 1] !== cmd) this.history.push(cmd);
      }
      this.hIdx = this.history.length;
      const res = this.world.exec(cmd);
      if (res.clear) this.clear();
      if (res.lines.length) this.printLines(res.lines);
      this.updatePrompt();
      this.scroll();
      this.listeners.forEach((fn) => fn(cmd));
    }

    /** Escribe un comando letra por letra y lo ejecuta */
    type(cmd) {
      if (this.busy) return Promise.resolve();
      this.busy = true;
      this.input.value = '';
      this.root.classList.add('typing');
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const delay = reduce ? 0 : Math.max(12, Math.min(38, 900 / cmd.length));
      return new Promise((resolve) => {
        let i = 0;
        const step = () => {
          if (i <= cmd.length) {
            this.input.value = cmd.slice(0, i++);
            setTimeout(step, delay);
          } else {
            setTimeout(() => {
              this.input.value = '';
              this.busy = false;
              this.root.classList.remove('typing');
              this.exec(cmd);
              resolve();
            }, reduce ? 0 : 160);
          }
        };
        step();
      });
    }

    onKey(e) {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (this.hIdx > 0) this.input.value = this.history[--this.hIdx];
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (this.hIdx < this.history.length - 1) this.input.value = this.history[++this.hIdx];
        else { this.hIdx = this.history.length; this.input.value = ''; }
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const v = this.input.value;
        const opts = this.world.completions(v);
        if (opts.length === 1) {
          this.input.value = v.replace(/\S*$/, opts[0]) + ' ';
        } else if (opts.length > 1) {
          // prefijo común
          let p = opts[0];
          opts.forEach((o) => { while (!o.startsWith(p)) p = p.slice(0, -1); });
          this.input.value = v.replace(/\S*$/, p);
          this.printLines([`{dim}${opts.join('   ')}{/}`]);
        }
      } else if ((e.key === 'l' || e.key === 'L') && e.ctrlKey) {
        e.preventDefault();
        this.clear();
      } else if ((e.key === 'c' || e.key === 'C') && e.ctrlKey && !window.getSelection().toString()) {
        e.preventDefault();
        this.printLines([`${this.promptHTML().replace(/<[^>]+>/g, '')} ${this.input.value}^C`]);
        this.input.value = '';
      }
    }
  }

  window.Terminal = Terminal;
})();
