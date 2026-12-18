/**
 * Общая библиотека: ввод, расчёты пяти критериев, SVG-графики, шаблон страниц.
 * Подключается на каждой странице: <script src="lib.js"></script>
 * Данные хранятся в localStorage браузера и общие для всех страниц сайта.
 */
(function (root) {
  'use strict';

  const EPS = 1e-9;
  const STORAGE_KEY = 'risk_input_v1';

  /* ---------- Вспомогательные функции ---------- */

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /** Число в русском формате (запятая, без лишних нулей). */
  function num(x, d) {
    if (d === undefined) d = 2;
    let s = Number(x).toFixed(d);
    if (s.indexOf('.') !== -1) s = s.replace(/0+$/, '').replace(/\.$/, '');
    if (s === '-0' || s === '') s = '0';
    return s.replace('.', ',');
  }

  /** Отрицательные числа в скобках — для подстановки в формулы. */
  function paren(v) {
    return v < 0 ? '(' + num(v) + ')' : num(v);
  }

  function bestIdx(values, max) {
    if (max === undefined) max = true;
    const target = max ? Math.max.apply(null, values) : Math.min.apply(null, values);
    const res = [];
    values.forEach(function (v, i) {
      if (Math.abs(v - target) < EPS) res.push(i);
    });
    return res;
  }

  function names(idx, labels) {
    return idx.map(function (i) { return labels[i]; }).join(' / ');
  }

  const sum = function (arr) { return arr.reduce(function (s, v) { return s + v; }, 0); };
  const maxOf = function (arr) { return Math.max.apply(null, arr); };
  const minOf = function (arr) { return Math.min.apply(null, arr); };

  /* ---------- Ввод данных (localStorage) ---------- */

  function defaults() {
    return {
      labels: 'Малое производство\nСреднее производство\nКрупное производство\nПроизводство по заказам',
      matrix: '40 50 60\n20 70 90\n-30 60 130\n30 40 100',
      probs: '0,3 0,5 0,2',
      lambda: '0,4'
    };
  }

  let memory = null; // запасной вариант, если localStorage недоступен

  function getInput() {
    let saved = null;
    try {
      const raw = root.localStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (e) { saved = memory; }
    if (!saved) saved = memory;
    return Object.assign(defaults(), saved || {});
  }

  function setInput(obj) {
    const merged = Object.assign(getInput(), obj);
    memory = merged;
    try { root.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged)); } catch (e) { /* ignore */ }
  }

  function resetInput() {
    memory = null;
    try { root.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
  }

  const NUM_RE = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

  function toNumber(cell) {
    const c = cell.replace(',', '.');
    if (!NUM_RE.test(c)) return null;
    return parseFloat(c);
  }

  function parseMatrix(text) {
    const matrix = [];
    text.trim().split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      const row = line.split(/[\s;]+/).map(function (cell) {
        const v = toNumber(cell);
        if (v === null) throw new Error('Нечисловое значение в матрице: «' + cell + '».');
        return v;
      });
      matrix.push(row);
    });
    if (matrix.length < 2) throw new Error('Нужно минимум две стратегии (две строки матрицы).');
    const m = matrix[0].length;
    if (m < 2) throw new Error('Нужно минимум два состояния природы (два столбца).');
    matrix.forEach(function (row, i) {
      if (row.length !== m) {
        throw new Error('В строке ' + (i + 1) + ': ожидалось чисел — ' + m + ', получено — ' + row.length + '.');
      }
    });
    return matrix;
  }

  function parseProbs(text, m) {
    const parts = text.trim().split(/[\s;]+/).filter(Boolean);
    if (parts.length !== m) {
      throw new Error('Вероятностей должно быть ' + m + ' (по числу состояний), получено ' + parts.length + '.');
    }
    const p = parts.map(function (x) {
      const v = toNumber(x);
      if (v === null || v < 0) throw new Error('Недопустимая вероятность: «' + x + '».');
      return v;
    });
    if (sum(p) <= 0) throw new Error('Сумма вероятностей должна быть больше нуля.');
    return p;
  }

  /** Разбирает ввод и считает все критерии. */
  function model() {
    const inp = getInput();
    const M = { in: inp, error: null, notice: null };
    try {
      const a = parseMatrix(inp.matrix);
      const n = a.length;
      const m = a[0].length;

      const given = inp.labels.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
      const short = [];
      const full = [];
      for (let i = 0; i < n; i++) {
        short.push('A' + (i + 1));
        full.push('A' + (i + 1) + ' · ' + (given[i] || 'стратегия ' + (i + 1)));
      }

      let p = parseProbs(inp.probs, m);
      const s = sum(p);
      if (Math.abs(s - 1) > 1e-6) {
        M.notice = 'Сумма вероятностей равна ' + num(s, 4) + ' — вероятности нормированы к 1.';
        p = p.map(function (x) { return x / s; });
      }

      const lam = toNumber(String(inp.lambda).trim());
      if (lam === null || lam < 0 || lam > 1) throw new Error('Коэффициент λ должен быть числом от 0 до 1.');

      Object.assign(M, { a: a, n: n, m: m, labels: full, short: short, p: p, lambda: lam, res: solve(a, p, lam) });
    } catch (e) {
      M.error = e.message;
    }
    return M;
  }

  /* ---------- Расчёты критериев ---------- */

  function hurwicz(row, lambda) {
    return lambda * maxOf(row) + (1 - lambda) * minOf(row);
  }

  function solve(a, p, lambda) {
    const m = a[0].length;
    const wald = a.map(minOf);
    const laplace = a.map(function (r) { return sum(r) / m; });
    const bayes = a.map(function (r) {
      return r.reduce(function (s, v, j) { return s + p[j] * v; }, 0);
    });
    const colMax = [];
    for (let j = 0; j < m; j++) colMax.push(maxOf(a.map(function (r) { return r[j]; })));
    const regret = a.map(function (r) { return r.map(function (v, j) { return colMax[j] - v; }); });
    const savage = regret.map(maxOf);
    const hur = a.map(function (r) { return hurwicz(r, lambda); });

    return {
      wald:    { title: 'Вальда',  url: 'wald.html',    values: wald,    best: bestIdx(wald),          color: '#2563eb' },
      laplace: { title: 'Лапласа', url: 'laplace.html', values: laplace, best: bestIdx(laplace),       color: '#16a34a' },
      bayes:   { title: 'Байеса',  url: 'bayes.html',   values: bayes,   best: bestIdx(bayes),         color: '#7c3aed' },
      savage:  { title: 'Сэвиджа', url: 'savage.html',  values: savage,  best: bestIdx(savage, false), color: '#d97706' },
      hurwicz: { title: 'Гурвица', url: 'hurwicz.html', values: hur,     best: bestIdx(hur),           color: '#dc2626' },
      colMax: colMax,
      regret: regret
    };
  }

  /** Диапазоны λ, где оптимальна каждая стратегия (сетка 0,001). */
  function hurwiczRanges(a, labels) {
    const ranges = [];
    let prevKey = null;
    let start = 0;
    for (let k = 0; k <= 1000; k++) {
      const lam = k / 1000;
      const key = bestIdx(a.map(function (r) { return hurwicz(r, lam); })).join(',');
      if (key !== prevKey) {
        if (prevKey !== null) ranges.push([start, lam, prevKey]);
        prevKey = key;
        start = lam;
      }
    }
    ranges.push([start, 1, prevKey]);
    return ranges.map(function (r) {
      return { from: r[0], to: r[1], names: names(r[2].split(',').map(Number), labels) };
    });
  }

  /* ---------- SVG-визуализации ---------- */

  function heatColor(t) {
    t = Math.max(0, Math.min(1, t));
    return 'hsl(' + Math.round(130 * t) + ', 65%, 78%)'; // 0 = красный, 1 = зелёный
  }

  function barChart(labels, values, best, color) {
    const w = 520, rowH = 30, left = 150, right = 60;
    const h = values.length * rowH + 16;
    const lo = Math.min(0, minOf(values));
    let hi = Math.max(0, maxOf(values));
    if (hi - lo < EPS) hi = lo + 1;
    const scale = (w - left - right) / (hi - lo);
    const x0 = left + (0 - lo) * scale;

    let svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img" class="chart">';
    svg += '<line x1="' + x0 + '" y1="4" x2="' + x0 + '" y2="' + (h - 4) + '" class="axisline" />';
    values.forEach(function (v, i) {
      const y = 8 + i * rowH;
      const barW = Math.abs(v) * scale;
      const x = v >= 0 ? x0 : x0 - barW;
      const isBest = best.indexOf(i) !== -1;
      const fill = isBest ? color : '#c9ced6';
      svg += '<text x="' + (left - 8) + '" y="' + (y + 15) + '" text-anchor="end" class="lbl' + (isBest ? ' win' : '') + '">' + esc(labels[i]) + '</text>';
      svg += '<rect x="' + x.toFixed(2) + '" y="' + y + '" width="' + Math.max(barW, 1).toFixed(2) + '" height="20" rx="3" fill="' + fill + '" />';
      const tx = v >= 0 ? x0 + barW + 6 : x0 + 6;
      svg += '<text x="' + tx.toFixed(2) + '" y="' + (y + 15) + '" class="val' + (isBest ? ' win' : '') + '">' + num(v) + (isBest ? ' ★' : '') + '</text>';
    });
    return svg + '</svg>';
  }

  function palette() {
    return ['#2563eb', '#16a34a', '#dc2626', '#d97706', '#7c3aed', '#0891b2', '#be185d', '#4b5563'];
  }

  function lineChart(a, lambda) {
    const pal = palette();
    const w = 680, h = 360, l = 52, r = 20, t = 20, b = 44;
    const all = [];
    a.forEach(function (row) { all.push(hurwicz(row, 0), hurwicz(row, 1)); });
    let lo = minOf(all);
    let hi = maxOf(all);
    const pad = (hi - lo) * 0.08 || 1;
    lo -= pad;
    hi += pad;
    const X = function (x) { return l + x * (w - l - r); };
    const Y = function (y) { return t + (hi - y) / (hi - lo) * (h - t - b); };

    let svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img" class="chart">';
    for (let k = 0; k <= 5; k++) {
      const lx = k / 5;
      svg += '<line x1="' + X(lx) + '" y1="' + t + '" x2="' + X(lx) + '" y2="' + (h - b) + '" class="grid" />';
      svg += '<text x="' + X(lx) + '" y="' + (h - b + 18) + '" text-anchor="middle" class="ax">' + num(lx, 1) + '</text>';
    }
    const rough = (hi - lo) / 5;
    const mag = Math.pow(10, Math.floor(Math.log10(rough)));
    let tick = rough;
    [1, 2, 2.5, 5, 10].some(function (c) {
      if (c * mag >= rough) { tick = c * mag; return true; }
      return false;
    });
    for (let v = Math.ceil(lo / tick) * tick; v <= hi + EPS; v += tick) {
      svg += '<line x1="' + l + '" y1="' + Y(v) + '" x2="' + (w - r) + '" y2="' + Y(v) + '" class="grid" />';
      svg += '<text x="' + (l - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end" class="ax">' + num(v, 1) + '</text>';
    }
    svg += '<text x="' + (l + (w - l - r) / 2) + '" y="' + (h - 6) + '" text-anchor="middle" class="ax">λ — коэффициент склонности к риску</text>';

    a.forEach(function (row, i) {
      const c = pal[i % pal.length];
      svg += '<line x1="' + X(0) + '" y1="' + Y(hurwicz(row, 0)) + '" x2="' + X(1) + '" y2="' + Y(hurwicz(row, 1)) + '" stroke="' + c + '" stroke-width="2.5" />';
      svg += '<circle cx="' + X(lambda) + '" cy="' + Y(hurwicz(row, lambda)) + '" r="4" fill="' + c + '" />';
    });
    svg += '<line x1="' + X(lambda) + '" y1="' + t + '" x2="' + X(lambda) + '" y2="' + (h - b) + '" class="curlam" />';
    svg += '<text x="' + (X(lambda) + 5) + '" y="' + (t + 12) + '" class="ax">λ = ' + num(lambda, 2) + '</text>';
    return svg + '</svg>';
  }

  /* ---------- HTML-блоки и шаблон страниц ---------- */

  function navItems() {
    return [
      ['index.html', 'Главная'],
      ['wald.html', 'Вальд'],
      ['laplace.html', 'Лаплас'],
      ['bayes.html', 'Байес'],
      ['savage.html', 'Сэвидж'],
      ['hurwicz.html', 'Гурвиц']
    ];
  }

  function navHtml(active) {
    return '<nav>' + navItems().map(function (it) {
      return '<a href="' + it[0] + '"' + (it[0] === active ? ' class="active"' : '') + '>' + esc(it[1]) + '</a>';
    }).join('') + '</nav>';
  }

  /** Таблица исходной платёжной матрицы. */
  function payoffTable(M, heat) {
    if (heat === undefined) heat = true;
    const flat = [].concat.apply([], M.a);
    const vmin = minOf(flat), vmax = maxOf(flat);
    let html = '<div class="scroll"><table class="heat"><tr><th class="name">Стратегия</th>';
    for (let j = 0; j < M.m; j++) {
      html += '<th>S' + (j + 1) + '<br><small>p = ' + num(M.p[j], 3) + '</small></th>';
    }
    html += '</tr>';
    M.a.forEach(function (row, i) {
      html += '<tr><td class="name">' + esc(M.labels[i]) + '</td>';
      row.forEach(function (v) {
        const t = vmax > vmin ? (v - vmin) / (vmax - vmin) : 0.5;
        html += '<td class="cell"' + (heat ? ' style="background:' + heatColor(t) + '"' : '') + '>' + num(v) + '</td>';
      });
      html += '</tr>';
    });
    return html + '</table></div>';
  }

  function resultBox(M, key, valueText) {
    const c = M.res[key];
    return '<div class="result"><span>Выбор по критерию ' + esc(c.title) + ':</span> <span class="pill">' +
      esc(names(c.best, M.labels)) + '</span> <span class="muted">' + valueText + '</span></div>';
  }

  function errorBox(msg) {
    return '<div class="err"><strong>Ошибка исходных данных:</strong> ' + esc(msg) +
      ' <a href="index.html">Исправить на главной</a></div>';
  }

  /**
   * Отрисовывает страницу: меню, затем build(M) в блок #app.
   * after(M, rerender) вызывается после вставки разметки (для обработчиков).
   */
  function mount(active, build, after) {
    const nav = document.getElementById('nav');
    const app = document.getElementById('app');
    if (nav) nav.innerHTML = navHtml(active);
    function render() {
      const M = model();
      if (M.error) { app.innerHTML = errorBox(M.error); return; }
      app.innerHTML = (M.notice ? '<div class="note">' + esc(M.notice) + '</div>' : '') + build(M);
      if (after) after(M, render);
    }
    render();
  }

  const api = {
    EPS: EPS, esc: esc, num: num, paren: paren, bestIdx: bestIdx, names: names,
    defaults: defaults, getInput: getInput, setInput: setInput, resetInput: resetInput,
    parseMatrix: parseMatrix, parseProbs: parseProbs, model: model, hurwicz: hurwicz, solve: solve,
    hurwiczRanges: hurwiczRanges, heatColor: heatColor, barChart: barChart, lineChart: lineChart,
    palette: palette, navHtml: navHtml, payoffTable: payoffTable, resultBox: resultBox,
    errorBox: errorBox, mount: mount
  };

  root.Risk = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
