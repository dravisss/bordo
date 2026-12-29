// Quadros da vila: os painéis visuais do Bordo desenhados em pergaminho. Cada marca do gráfico abre o que ela representa.
// sessoes = SessionHistogram30d · memoria = CalendarHeatmap120d · ambiente = EnvironmentHealthVisual · projeto = ProjectPortfolioCard + kanban
import * as THREE from 'three';
import { lerp, rng } from '../kit.js';
import { corExata } from '../acabamento.js';

/** `vivas`: áreas em que o Bordo desenha a interface de verdade sobre o papel; aqui só fica o papel. */
export function fazTelas({ lugares, vivas }) {
  const { PLACES, TOOL, board, postGeo } = lugares;
  const W = 1200,
    H = 825,
    BG = '#f3e6c6',
    INK = '#3a291d',
    SOFT = '#74604b',
    LINE = '#dcc99d',
    SUNK = '#e6d5ac',
    HOT = '#b8562f',
    GREEN = '#3f8069',
    GOLD = '#c98d2b',
    BLUE = '#4b86a8';
  const PAL = [GREEN, '#cf6a45', GOLD, BLUE, '#8a75b8', '#8b7b67'],
    SANS = '-apple-system,Inter,sans-serif',
    TOP = 176,
    ROW = 104,
    VIEW = H - TOP - 28;
  const KIND = {
      imagem: 'Imagens',
      documento: 'Documentos',
      web: 'Páginas',
      commit: 'Commit',
      registro: 'Registro',
      audio: 'Áudio',
      video: 'Vídeo',
      code: 'Código',
    },
    KC = { imagem: '#cf6a45', documento: GOLD, web: BLUE, audio: '#8a75b8', video: GREEN };
  const day = (s) =>
      s ? s.slice(8, 10) + '/' + s.slice(5, 7) + (s.length > 11 ? ' ' + s.slice(11, 16) : '') : '',
    pl = (n, a, b) => `${n} ${n === 1 ? a : b}`,
    num = (v) => String(v).replace('.', ',');
  const back = (at, n) => {
    const d = new Date(at.slice(0, 10) + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  };
  function fit(x, s, w) {
    if (x.measureText(s).width <= w) return s;
    let a = 0,
      b = s.length;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      x.measureText(s.slice(0, m) + '…').width <= w ? (a = m) : (b = m - 1);
    }
    return s.slice(0, a).trimEnd() + '…';
  }
  function wrap(x, s, w, max) {
    const out = [];
    let l = '';
    for (const k of s.split(' ')) {
      if (x.measureText(l + k).width > w && l) {
        out.push(l.trim());
        l = '';
      }
      l += k + ' ';
    }
    out.push(l.trim());
    if (out.length > max) {
      out.length = max;
      out[max - 1] = fit(x, out[max - 1] + ' …', w);
    }
    return out.map((q) => fit(x, q, w));
  }

  function rowsOf(id, d) {
    if (id === 'sessoes')
      return d.sessions.map((s) => ({
        t: s.title || 'Sessão sem título',
        m: `${s.tool}  ·  ${day(s.at)}${s.model ? '  ·  ' + s.model : ''}`,
        c: TOOL[s.tool],
        k: s.tool,
        day: s.at.slice(0, 10),
        body: s.summary || 'Sem resumo gravado no Bordo.',
        ref: { tipo: 'sessao', id: s.uid },
      }));
    if (id === 'entregas')
      return d.deliver.map((s) => ({
        t: s.name,
        m: `${KIND[s.kind] || s.kind}  ·  ${day(s.at)}`,
        c: KC[s.kind],
        k: s.kind,
        img: s.thumb,
        body: s.path,
        ref: { tipo: 'entrega', id: s.path },
      }));
    if (id === 'arquivos')
      return d.files.map((s) => ({
        t: s.name + (s.dir ? '/' : ''),
        m: `${s.dir ? pl(s.n, 'item', 'itens') : 'Arquivo'}  ·  ${day(s.at)}`,
        c: s.dir ? GOLD : SOFT,
        n: s.dir ? s.n : 0,
        day: s.at.slice(0, 10),
        body: s.dir
          ? `Pasta na raiz do projeto, com ${pl(s.n, 'item', 'itens')}.`
          : 'Arquivo na raiz do projeto.',
        ref: s.dir ? null : { tipo: 'arquivo', id: s.path },
      }));
    if (id === 'ambiente')
      return [
        ...d.procs.map((p) => ({
          t: p.name + (p.ports.length ? `  :${p.ports.join(', :')}` : ''),
          m: `Processo ${p.pid}  ·  ${num(p.mem)} MiB  ·  ${num(p.cpu)}% CPU`,
          c: HOT,
          k: 'proc',
          v: +p.mem,
          body: 'Processo local ligado à pasta do projeto.',
        })),
        ...d.trees.map((t) => ({
          t: t.branch || 'sem branch',
          m: `Worktree${t.main ? ' principal' : ''}${t.orphan ? '  ·  órfã' : ''}`,
          c: t.orphan ? HOT : t.main ? GOLD : GREEN,
          k: 'tree',
          body: t.name,
        })),
      ];
    if (id === 'projeto')
      return d.tasks.map((t) => {
        const k = /done|complet|conclu/.test(t.status)
          ? 2
          : /doing|progress|andamento/.test(t.status)
            ? 1
            : 0;
        return {
          t: t.title,
          m: ['Aberta', 'Em andamento', 'Concluída'][k],
          c: [GOLD, HOT, GREEN][k],
          k,
          body: '',
          ref: { tipo: 'tarefa', id: t.id },
        };
      });
    return d.memory.map((s) => ({
      t: s.title,
      m: `${KIND[s.kind]}  ·  ${day(s.at)}`,
      c: s.kind === 'commit' ? GREEN : HOT,
      k: s.kind,
      day: s.at.slice(0, 10),
      body: s.title,
    }));
  }
  /** Mapa de áreas: divide sempre pelo lado maior, metade do peso para cada lado. */
  function areas(list, x, y, w, h, out = []) {
    if (!list.length) return out;
    if (list.length === 1) {
      out.push([list[0], x, y, w, h]);
      return out;
    }
    const sum = list.reduce((a, r) => a + r[1], 0);
    let a = 0,
      i = 0;
    while (i < list.length - 1 && (a + list[i][1] / 2 < sum / 2 || !i)) a += list[i++][1];
    const f = a / sum;
    if (w >= h) {
      areas(list.slice(0, i), x, y, w * f, h, out);
      areas(list.slice(i), x + w * f, y, w * (1 - f), h, out);
    } else {
      areas(list.slice(0, i), x, y, w, h * f, out);
      areas(list.slice(i), x, y + h * f, w, h * (1 - f), out);
    }
    return out;
  }

  const totais = (d, id) =>
    ({
      sessoes: d.total.sessions,
      entregas: d.total.deliver,
      arquivos: d.total.files,
      ambiente: d.total.env,
      memoria: d.total.memory,
      projeto: d.total.tasks,
    })[id];

  class Screen {
    /** Dados novos do Bordo, sem sair do que a pessoa está vendo. */
    troca(d) {
      this.d = d;
      this.rows = rowsOf(this.id, d);
      this.total = totais(d, this.id);
      this.scroll = Math.min(this.scroll, this.max());
      this.hover = -1;
      this.draw();
    }
    constructor(id, data, M, scene) {
      const p = PLACES[id];
      Object.assign(this, {
        id,
        p,
        d: data,
        rows: rowsOf(id, data),
        view: 'dash',
        filter: null,
        item: null,
        scroll: 0,
        hover: -1,
        hot: [],
        k: 0,
        want: 0,
        imgs: {},
        viva: !!vivas?.includes(id),
      });
      this.total = totais(data, id);
      this.cv = document.createElement('canvas');
      this.cv.width = W;
      this.cv.height = H;
      this.x = this.cv.getContext('2d');
      this.tex = new THREE.CanvasTexture(this.cv);
      this.tex.colorSpace = THREE.SRGBColorSpace;
      this.tex.anisotropy = 8;
      this.mat = corExata(new THREE.MeshBasicMaterial({ map: this.tex }));
      this.g = board(M);
      this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.825), this.mat);
      this.mesh.position.z = 0.032;
      this.mesh.userData.screen = this;
      this.g.add(this.mesh);
      this.home = new THREE.Vector3(p.x, p.y + 1.3, p.z);
      const f = p.frente ?? 0.5;
      this.far = this.home.clone().add(new THREE.Vector3(Math.sin(p.rot) * f, 0.95, Math.cos(p.rot) * f));
      this.g.rotation.y = p.rot;
      scene.add(this.g);
      this.post = new THREE.Mesh(postGeo(), M.wood);
      this.post.castShadow = true;
      scene.add(this.post);
      this.draw();
    }
    // --- pincéis
    txt(s, x, y, px = 28, c = SOFT, f = SANS, al = 'left') {
      const q = this.x;
      q.fillStyle = c;
      q.font = `${px}px ${f}`;
      q.textAlign = al;
      q.fillText(s, x, y);
      q.textAlign = 'left';
    }
    box(x, y, w, h, c, r = 6) {
      const q = this.x;
      q.fillStyle = c;
      q.beginPath();
      q.roundRect(x, y, Math.max(0, w), Math.max(0, h), r);
      q.fill();
    }
    spot(x, y, w, h, tip, act) {
      const i = this.hot.push({ x, y, w, h, tip, act }) - 1;
      return i === this.hover;
    }
    ring(x, y, w, h, r = 8) {
      const q = this.x;
      q.strokeStyle = INK;
      q.lineWidth = 5;
      q.beginPath();
      q.roundRect(x - 4, y - 4, w + 8, h + 8, r);
      q.stroke();
    }
    img(src) {
      const im = (this.imgs[src] ||= Object.assign(new Image(), {
        src,
        onload: () => {
          this.draw();
          this.onload?.();
        },
      }));
      return im.complete && im.width ? im : null;
    }
    share(parts, x, y, w, h, big) {
      const sum = parts.reduce((a, p) => a + p.v, 0) || 1;
      let px = x;
      parts.forEach((p) => {
        const pw = (p.v / sum) * w;
        this.box(px, y, pw - 5, h, p.c, 8);
        if (!big && this.spot(px, y, pw - 5, h, p.tip, p.act)) this.ring(px, y, pw - 5, h);
        px += pw;
      });
      if (big) return;
      px = x;
      parts.forEach((p) => {
        this.box(px, y + h + 26, 18, 18, p.c, 9);
        this.txt(p.n, px + 28, y + h + 43, 26, INK);
        px += this.x.measureText(p.n).width + 66;
      });
    }
    // --- navegação: painel → lista → item
    list(filter, name) {
      this.view = 'list';
      this.filter = filter;
      this.fname = name;
      this.scroll = 0;
      this.hover = -1;
      this.draw();
    }
    show(r) {
      if (r.ref && this.abre) return this.abre(r.ref);
      this.from = this.view;
      this.view = 'item';
      this.item = r;
      this.hover = -1;
      this.draw();
    }
    back() {
      if (this.view === 'dash') return false;
      this.view = this.view === 'item' && this.from === 'list' ? 'list' : 'dash';
      this.hover = -1;
      this.draw();
      return true;
    }
    get shown() {
      return this.filter ? this.rows.filter(this.filter) : this.rows;
    }
    max() {
      return this.view === 'list' ? Math.max(0, this.shown.length * ROW - VIEW) : 0;
    }

    draw() {
      const x = this.x,
        big = !this.want;
      this.hot = [];
      x.textBaseline = 'alphabetic';
      x.fillStyle = BG;
      x.fillRect(0, 0, W, H);
      if (this.viva && !big) {
        this.papel();
        this.tex.needsUpdate = true;
        return;
      }
      if (this.view === 'item' && !big) this.drawItem();
      else if (this.view === 'list' && !big) this.drawList();
      else {
        this.txt(this.p.n, 56, big ? 128 : 96, big ? 96 : 58, INK, 'Georgia');
        const area = big ? [56, 180, W - 112, H - 236] : [56, 178, W - 112, H - 214];
        if (big)
          this.txt(
            String(this.id === 'ambiente' ? this.d.procs.length : this.total),
            W - 56,
            128,
            110,
            HOT,
            'Georgia',
            'right',
          );
        else if (this.rows.length) {
          const on = this.spot(W - 206, 44, 150, 62, 'Ver tudo em lista', () => this.list(null));
          this.box(W - 206, 44, 150, 62, on ? INK : SUNK, 12);
          this.txt('Lista', W - 131, 84, 28, on ? BG : INK, SANS, 'center');
        }
        this[this.id](...area, big);
        const h = this.hot[this.hover];
        if (!big) this.txt(fit(x, h ? h.tip : this.sub, 880), 56, 140, 28, h ? INK : SOFT);
      }
      this.tex.needsUpdate = true;
    }
    /** Papel feito à mão: fibras e bordas um pouco mais queimadas. */
    papel() {
      const x = this.x,
        r = rng(41);
      for (let i = 0; i < 900; i++) {
        const a = r() * W,
          b = r() * H,
          l = 6 + r() * 26,
          t = (r() - 0.5) * 0.9;
        x.strokeStyle = r() < 0.5 ? 'rgba(140,104,52,.055)' : 'rgba(255,252,240,.22)';
        x.lineWidth = 0.6 + r() * 1.2;
        x.beginPath();
        x.moveTo(a, b);
        x.quadraticCurveTo(a + l * 0.5, b + t * l, a + l, b + t * l * 0.4);
        x.stroke();
      }
      const g = x.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, W * 0.64);
      g.addColorStop(0, 'rgba(176,124,58,0)');
      g.addColorStop(1, 'rgba(176,124,58,.2)');
      x.fillStyle = g;
      x.fillRect(0, 0, W, H);
    }
    drawList() {
      const x = this.x,
        R = this.shown,
        i0 = Math.floor(this.scroll / ROW),
        n = Math.min(R.length, i0 + 8);
      x.save();
      x.beginPath();
      x.rect(0, TOP, W, VIEW);
      x.clip();
      for (let i = 0; i < R.length; i++) {
        const r = R[i],
          y = TOP + i * ROW - this.scroll;
        const on = this.spot(32, y, W - 82, ROW, r.t + '. ' + r.m, () => this.show(r));
        if (i < i0 || i >= n) continue;
        if (on) this.box(32, y, W - 82, ROW - 4, SUNK, 10);
        if (r.img && this.img(r.img)) this.cover(this.img(r.img), 44, y + 14, 92, 72);
        else this.box(62, y + 20, 14, 62, r.c || SOFT, 7);
        const tx = r.img ? 156 : 104;
        x.font = `36px ${SANS}`;
        this.txt(fit(x, r.t, W - tx - 100), tx, y + 48, 36, INK);
        x.font = `27px ${SANS}`;
        this.txt(fit(x, r.m, W - tx - 100), tx, y + 84, 27);
      }
      x.restore();
      this.txt(this.p.n, 56, 96, 58, INK, 'Georgia');
      this.txt(
        `‹  Painel    ${this.fname ? this.fname + '  ·  ' : ''}${pl(R.length, 'registro', 'registros')}`,
        56,
        142,
        29,
      );
      this.spot(40, 108, 190, 52, 'Voltar ao painel', () => this.back());
      const m = this.max();
      if (m) {
        const h = (VIEW * VIEW) / (R.length * ROW);
        this.box(W - 30, TOP + ((VIEW - h) * this.scroll) / m, 9, h, '#b99a68', 4);
      }
    }
    drawItem() {
      const x = this.x,
        r = this.item;
      this.spot(0, 0, W, H, 'Voltar', () => this.back());
      this.txt(`‹  ${this.from === 'list' ? 'Lista' : 'Painel'}`, 56, 72, 30);
      const im = r.img && this.img(r.img);
      const tw = im ? 470 : W - 112;
      x.font = '50px Georgia';
      const L = wrap(x, r.t, tw, im ? 4 : 6);
      L.forEach((l, i) => this.txt(l, 56, 156 + i * 62, 50, INK, 'Georgia'));
      let y = 164 + L.length * 62;
      this.txt(r.m, 56, y, 29, r.c || SOFT);
      y += 34;
      this.box(56, y, 90, 6, r.c || LINE, 3);
      y += 62;
      if (r.body && r.body !== r.t) {
        x.font = `31px ${SANS}`;
        wrap(x, im ? r.body.replace(/\//g, '/ ') : r.body, tw, 7).forEach((l, i) =>
          this.txt(l, 56, y + i * 44, 31, INK),
        );
      }
      if (im) {
        const k = Math.min(570 / im.width, 690 / im.height),
          w = im.width * k,
          h = im.height * k;
        this.box(1150 - w - 12, 70, w + 24, h + 24, '#fffaf0', 4);
        x.drawImage(im, 1150 - w, 82, w, h);
      }
    }
    cover(im, x, y, w, h) {
      const a = im.width / im.height,
        b = w / h,
        sw = a > b ? im.height * b : im.width,
        sh = a > b ? im.height : im.width / b;
      this.x.save();
      this.x.beginPath();
      this.x.roundRect(x, y, w, h, 6);
      this.x.clip();
      this.x.drawImage(im, (im.width - sw) / 2, 0, sw, sh, x, y, w, h);
      this.x.restore();
    }

    // --- painéis
    sessoes(X, Y, w, h, big) {
      const N = 30,
        by = {},
        tools = Object.keys(TOOL);
      this.rows.forEach((r) => ((by[r.day] ||= {})[r.k] = (by[r.day][r.k] || 0) + 1));
      const D = Array.from({ length: N }, (_, i) => {
          const k = back(this.d.at, N - 1 - i);
          return { k, c: by[k] || {}, n: Object.values(by[k] || {}).reduce((a, b) => a + b, 0) };
        }),
        max = Math.max(1, ...D.map((q) => q.n)),
        ch = big ? h : h - 160,
        x0 = big ? X : X + 44,
        cw = (w - (big ? 0 : 44)) / N;
      this.sub = `Ritmo de 30 dias  ·  ${D.reduce((a, q) => a + q.n, 0)} de ${this.total} sessões`;
      if (!big) {
        this.txt(String(max), X + 28, Y + 20, 24, SOFT, SANS, 'right');
        this.txt('0', X + 28, Y + ch, 24, SOFT, SANS, 'right');
      }
      this.box(x0, Y + ch, cw * N, 4, LINE, 2);
      D.forEach((q, i) => {
        let y = Y + ch - 4;
        const bx = x0 + i * cw;
        this.box(bx + 3, Y + ch - 10, cw - 6, 6, SUNK, 3);
        tools.forEach((t) => {
          if (!q.c[t]) return;
          const bh = Math.max(12, (q.c[t] / max) * (ch - 14));
          y -= bh;
          this.box(bx + 3, y, cw - 6, bh - 3, TOOL[t], 5);
        });
        if (
          !big &&
          q.n &&
          this.spot(bx, Y, cw, ch, `${day(q.k)}: ${pl(q.n, 'sessão', 'sessões')}`, () =>
            this.list((r) => r.day === q.k, day(q.k)),
          )
        )
          this.ring(bx + 3, y, cw - 6, Y + ch - y - 4);
      });
      if (!big) {
        [0, 10, 20].forEach((i) => this.txt(day(D[i].k), x0 + i * cw, Y + ch + 36, 24));
        this.txt('Hoje', X + w, Y + ch + 36, 24, INK, SANS, 'right');
        this.share(
          tools
            .filter((t) => this.d.harness[t])
            .map((t) => ({
              n: `${t} ${this.d.harness[t]}`,
              v: this.d.harness[t],
              c: TOOL[t],
              tip: `${t}: ${pl(this.d.harness[t], 'sessão', 'sessões')}`,
              act: () => this.list((r) => r.k === t, t),
            })),
          X,
          Y + ch + 64,
          w,
          30,
        );
      }
    }
    memoria(X, Y, w, h, big) {
      const N = 119,
        map = {};
      this.rows.forEach((r) => (map[r.day] = (map[r.day] || 0) + 1));
      const first = new Date(back(this.d.at, N) + 'T12:00:00Z').getUTCDay(),
        cols = Math.ceil((N + 1 + first) / 7),
        lx = big ? 0 : 66,
        s = Math.min((w - lx) / cols, (h - (big ? 0 : 130)) / 7),
        max = Math.max(1, ...Object.values(map)),
        y0 = Y + (big ? 0 : 34);
      let lm = '';
      const seen = Object.entries(map)
        .filter(([k]) => k >= back(this.d.at, N))
        .reduce((a, [, v]) => a + v, 0);
      this.sub = `Calendário de 120 dias  ·  ${seen} de ${this.total} registros`;
      if (!big) ['Seg', 'Qua', 'Sex'].forEach((n, i) => this.txt(n, X, y0 + s * (i * 2 + 1.66), 24));
      for (let i = 0; i <= N; i++) {
        const k = back(this.d.at, N - i),
          q = i + first,
          cx = X + lx + Math.floor(q / 7) * s,
          cy = y0 + (q % 7) * s,
          n = map[k] || 0;
        if (!big && k.slice(0, 7) !== lm) {
          if (i === 0 ? k.slice(8) <= '18' : true)
            this.txt(
              ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][
                +k.slice(5, 7) - 1
              ],
              cx,
              Y + 20,
              24,
            );
          lm = k.slice(0, 7);
        }
        this.box(cx + 2, cy + 2, s - 5, s - 5, SUNK, 8);
        if (n) {
          this.x.globalAlpha = 0.3 + 0.7 * Math.sqrt(n / max);
          this.box(cx + 2, cy + 2, s - 5, s - 5, GREEN, 8);
          this.x.globalAlpha = 1;
          if (
            !big &&
            this.spot(cx, cy, s, s, `${day(k)}: ${pl(n, 'registro', 'registros')}`, () =>
              this.list((r) => r.day === k, day(k)),
            )
          )
            this.ring(cx + 2, cy + 2, s - 5, s - 5);
        }
      }
      if (!big) {
        const c = this.rows.filter((r) => r.k === 'commit').length;
        this.share(
          [
            ['Commits', 'commit', c, GREEN],
            ['Registros', 'registro', this.rows.length - c, HOT],
          ]
            .filter((q) => q[2])
            .map(([n, k, v, col]) => ({
              n: `${n} ${v}`,
              v,
              c: col,
              tip: `${n}: ${v}`,
              act: () => this.list((r) => r.k === k, n),
            })),
          X,
          Y + h - 76,
          w,
          26,
        );
      }
    }
    entregas(X, Y, w, h, big) {
      const pics = this.rows.filter((r) => r.img).slice(0, 6),
        kinds = {};
      this.rows.forEach((r) => (kinds[r.k] = (kinds[r.k] || 0) + 1));
      this.sub = `${pl(this.total, 'entrega encontrada', 'entregas encontradas')} no projeto`;
      const gh = big ? h : h - 100,
        cw = w / 3,
        ch = gh / 2;
      pics.forEach((r, i) => {
        const cx = X + (i % 3) * cw + 6,
          cy = Y + Math.floor(i / 3) * ch + 6,
          im = this.img(r.img);
        this.box(cx, cy, cw - 12, ch - 14, '#fffaf0', 4);
        if (im) this.cover(im, cx + 10, cy + 10, cw - 32, ch - 34);
        if (!big && this.spot(cx, cy, cw - 12, ch - 14, r.t, () => this.show(r)))
          this.ring(cx, cy, cw - 12, ch - 14);
      });
      if (!pics.length)
        this.txt(this.rows.length ? 'Sem imagens entre as entregas' : 'Nenhuma entrega ainda', X, Y + 60, 32);
      if (!big)
        this.share(
          Object.entries(kinds).map(([k, v]) => ({
            n: `${KIND[k] || k} ${v}`,
            v,
            c: KC[k] || SOFT,
            tip: `${KIND[k] || k}: ${v}`,
            act: () => this.list((r) => r.k === k, KIND[k] || k),
          })),
          X,
          Y + h - 76,
          w,
          26,
        );
    }
    arquivos(X, Y, w, h, big) {
      this.sub = 'Pastas e arquivos da raiz  ·  área = itens, cor = mexido há pouco';
      if (!this.rows.length) {
        this.sub = '';
        this.txt(this.d.semArquivos, X, Y + 60, big ? 56 : 32);
      }
      const L = this.rows.map((r) => [r, Math.sqrt(r.n || 0) + 1.1]).sort((a, b) => b[1] - a[1]);
      areas(L, X, Y, w, h).forEach(([[r], x, y, aw, ah]) => {
        const age = (Date.parse(this.d.at.slice(0, 10)) - Date.parse(r.day)) / 864e5;
        this.box(x + 3, y + 3, aw - 6, ah - 6, age <= 7 ? '#d98a5c' : age <= 14 ? '#e3b46c' : '#dcc99d', 10);
        if (big) return;
        this.x.font = `${ah > 90 && aw > 170 ? 32 : 22}px ${SANS}`;
        const px = ah > 90 && aw > 170 ? 32 : 22;
        if (ah > 34) this.txt(fit(this.x, r.t, aw - 30), x + 18, y + px + 14, px, INK);
        if (r.n && ah > 110)
          this.txt(String(r.n), x + 18, y + ah - 22, Math.min(74, ah * 0.4), INK, 'Georgia');
        if (this.spot(x + 3, y + 3, aw - 6, ah - 6, `${r.t}  ${r.m}`, () => this.show(r)))
          this.ring(x + 5, y + 5, aw - 10, ah - 10, 10);
      });
    }
    ambiente(X, Y, w, h, big) {
      const q = this.x,
        d = this.d.disk,
        f = d.total_gb ? d.free_gb / d.total_gb : 0,
        R = big ? 205 : 140,
        cx = X + R + 20,
        cy = Y + R + (big ? 40 : 14),
        P = this.rows.filter((r) => r.k === 'proc'),
        T = this.rows.filter((r) => r.k === 'tree'),
        ram = P.reduce((a, r) => a + r.v, 0);
      this.sub = `${pl(P.length, 'processo', 'processos')}  ·  ${num(ram.toFixed(1))} MiB  ·  ${pl(T.length, 'worktree', 'worktrees')}`;
      q.lineCap = 'round';
      q.lineWidth = big ? 56 : 34;
      q.strokeStyle = SUNK;
      q.beginPath();
      q.arc(cx, cy, R - 24, 0, 7);
      q.stroke();
      q.strokeStyle = d.free_gb < 25 ? GOLD : GREEN;
      q.beginPath();
      q.arc(cx, cy, R - 24, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2);
      q.stroke();
      this.txt(
        String(Math.round(d.free_gb)),
        cx,
        cy + (big ? 34 : 18),
        big ? 110 : 76,
        INK,
        'Georgia',
        'center',
      );
      if (!big) this.txt('GiB livres', cx, cy + 54, 24, SOFT, SANS, 'center');
      const bx = X + R * 2 + 80,
        bw = X + w - bx,
        bh = big ? 90 : 46;
      let px = bx;
      if (!big) this.txt('Memória por processo', bx, Y + 26, 28, INK);
      P.forEach((r, i) => {
        const pw = (r.v / (ram || 1)) * bw;
        this.box(px, Y + 48, pw - 5, bh, PAL[i % 6], 10);
        if (!big && this.spot(px, Y + 48, pw - 5, bh, `${r.t}  ·  ${r.m}`, () => this.show(r)))
          this.ring(px, Y + 48, pw - 5, bh);
        px += pw;
      });
      if (!P.length) this.txt('Nenhum processo agora', bx, Y + 80, 28);
      if (!big)
        P.slice(0, 6).forEach((r, i) => {
          const lx = bx + ((i % 2) * bw) / 2,
            ly = Y + 142 + Math.floor(i / 2) * 46;
          this.box(lx, ly - 18, 18, 18, PAL[i % 6], 9);
          q.font = `26px ${SANS}`;
          this.txt(fit(q, `${r.t}  ${num(r.v)}`, bw / 2 - 46), lx + 30, ly, 26, INK);
        });
      const ty = big ? Y + 200 : Y + 366,
        tx = big ? bx : X,
        tw = big ? bw : w,
        cols = big ? 4 : 3,
        rh = big ? 92 : 58;
      if (!big) this.txt('Worktrees', X, ty - 20, 28, INK);
      T.slice(0, cols * (big ? 4 : 4)).forEach((r, i) => {
        const cw = tw / cols,
          x = tx + (i % cols) * cw,
          y = ty + Math.floor(i / cols) * rh;
        this.box(x, y, cw - 10, rh - 10, big ? r.c : SUNK, 10);
        if (big) return;
        this.box(x + 16, y + 15, 18, 18, r.c, 9);
        q.font = `25px ${SANS}`;
        this.txt(fit(q, r.t, cw - 74), x + 48, y + 33, 25, INK);
        if (this.spot(x, y, cw - 10, rh - 10, `${r.t}  ·  ${r.m}`, () => this.show(r)))
          this.ring(x, y, cw - 10, rh - 10);
      });
    }
    projeto(X, Y, w, h, big) {
      const q = this.x,
        d14 = this.d.days.slice(0, 14).reverse(),
        max = Math.max(1, ...d14),
        sh = big ? h * 0.42 : 150,
        K = [0, 1, 2].map((k) => this.rows.filter((r) => r.k === k));
      this.sub = `Atividade de 14 dias  ·  ${pl(this.total, 'tarefa a fazer', 'tarefas a fazer')}`;
      const pt = (i) => [X + (i / 13) * w, Y + sh - (d14[i] / max) * (sh - 16)];
      q.beginPath();
      q.moveTo(X, Y + sh);
      d14.forEach((_, i) => q.lineTo(...pt(i)));
      q.lineTo(X + w, Y + sh);
      q.fillStyle = '#a9c4a8';
      q.fill();
      q.beginPath();
      d14.forEach((_, i) => q[i ? 'lineTo' : 'moveTo'](...pt(i)));
      q.strokeStyle = GREEN;
      q.lineWidth = big ? 14 : 6;
      q.lineJoin = 'round';
      q.stroke();
      if (!big)
        d14.forEach((n, i) => {
          if (
            this.spot(
              X + ((i - 0.5) / 13) * w,
              Y,
              w / 13,
              sh,
              `${day(back(this.d.at, 13 - i))}: ${pl(n, 'sessão', 'sessões')}`,
              () => {},
            )
          ) {
            q.beginPath();
            q.arc(...pt(i), 11, 0, 7);
            q.fillStyle = INK;
            q.fill();
          }
        });
      const y0 = Y + sh + (big ? 40 : 74);
      let kx = X;
      ['Abertas', 'Fazendo', 'Feitas'].forEach((n, k) => {
        const cw = w * [0.56, 0.19, 0.25][k],
          x = kx;
        kx += cw;
        this.box(x, y0, cw - 16, Y + h - y0, SUNK, 12);
        if (!big) {
          this.txt(n, x + 4, y0 - 18, 28, INK);
          this.txt(String(K[k].length), x + cw - 24, y0 - 18, 28, SOFT, SANS, 'right');
        }
        const nc = [3, 2, 4][k],
          s = (cw - 40) / nc,
          nh = Math.min(big ? 90 : 88, (Y + h - y0 - 16) / Math.max(1, Math.ceil(K[k].length / nc)));
        K[k].forEach((r, i) => {
          const nx = x + 12 + (i % nc) * s,
            ny = y0 + 10 + Math.floor(i / nc) * nh;
          this.box(nx, ny, s - 8, nh - 8, ['#ecc067', '#e39a72', '#a5c6a4'][k], 4);
          if (big) return;
          if (k < 2) {
            q.font = `21px ${SANS}`;
            wrap(q, r.t, s - 28, Math.floor((nh - 14) / 24)).forEach((l, j) =>
              this.txt(l, nx + 10, ny + 26 + j * 24, 21, INK),
            );
          }
          if (this.spot(nx, ny, s - 8, nh - 8, r.t, () => this.show(r))) this.ring(nx, ny, s - 8, nh - 8, 4);
        });
      });
    }

    // --- entrada
    at(uv) {
      const px = uv.x * W,
        py = (1 - uv.y) * H;
      if (this.view === 'list' && py < TOP && py > 160) return -1;
      for (let i = this.hot.length - 1; i >= 0; i--) {
        const h = this.hot[i];
        if (
          px >= h.x &&
          px <= h.x + h.w &&
          py >= h.y &&
          py <= h.y + h.h &&
          (this.view !== 'list' || (h.y < TOP && py < TOP) || py >= TOP)
        )
          return i;
      }
      return -1;
    }
    move(uv) {
      const h = this.at(uv);
      if (h !== this.hover) {
        this.hover = h;
        this.draw();
      }
      return h >= 0;
    }
    click(uv) {
      this.hover = this.at(uv);
      this.enter();
    }
    enter() {
      const h = this.hot[this.hover];
      if (h) h.act();
    }
    arrow(dir) {
      const n = this.hot.length;
      if (!n) return;
      this.hover = (this.hover + dir + n) % n;
      if (this.view === 'list') {
        const y = this.hover * ROW;
        if (this.hover < this.shown.length) {
          if (y < this.scroll) this.scroll = y;
          if (y + ROW > this.scroll + VIEW) this.scroll = Math.min(this.max(), y + ROW - VIEW);
        }
      }
      this.draw();
    }
    wheel(dy) {
      this.scroll = Math.min(this.max(), Math.max(0, this.scroll + dy));
      this.draw();
    }
    get speak() {
      const h = this.hot[this.hover];
      return this.view === 'item'
        ? `${this.item.t}. ${this.item.m}. ${this.item.body}`
        : `${this.p.n}. ${h ? h.tip : (this.view === 'list' ? `Lista com ${pl(this.shown.length, 'item', 'itens')}` : this.sub) + '. Setas percorrem o painel, Enter abre, Esc volta.'}`;
    }
    /** Em foco o quadro enche a tela e pede o dobro de definição; longe, a metade da memória basta. */
    define(r) {
      if (this.cv.width === W * r) return;
      this.cv.width = W * r;
      this.cv.height = H * r;
      this.x.setTransform(r, 0, 0, r, 0, 0);
      this.tex.dispose();
    }
    focus(v) {
      this.define(v ? 2 : 1);
      this.want = v ? 1 : 0;
      this.view = 'dash';
      this.filter = null;
      this.hover = -1;
      this.draw();
    }
    step(dt) {
      const d = this.want - this.k;
      if (Math.abs(d) < 0.002) {
        if (this.k !== this.want || !this.set) {
          this.k = this.want;
          this.pose();
          this.set = 1;
        }
        return false;
      }
      this.k += d * Math.min(1, dt * 5);
      this.pose();
      return true;
    }
    pose() {
      this.g.position.lerpVectors(this.home, this.far, this.k);
      this.g.scale.setScalar(lerp(1.32, 2.1, this.k));
      const b = this.p.y - 0.15,
        t = this.g.position.y,
        r = this.p.rot;
      this.post.position.set(
        this.g.position.x - Math.sin(r) * 0.12,
        (b + t) / 2,
        this.g.position.z - Math.cos(r) * 0.12,
      );
      this.post.scale.y = t - b;
    }
  }

  return { rowsOf, Screen };
}
