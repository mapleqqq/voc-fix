/* 洞察模块：问题优先级矩阵 / 型号体检 + 本竞品对标 / 场景 × 问题关联 */
(function () {
  const U = window.VOCStatsUI, App = window.VOCApp;
  const { st, S, esc, fmt, pct, head, bindActs } = U;
  const $ = (id) => document.getElementById(id);
  const NEG = 'var(--neg)', POS = 'var(--pos)';
  const opt = (list, cur) => list.map((v) => { const [val, name] = Array.isArray(v) ? v : [v, v]; return `<option value="${esc(val)}" ${String(val) === String(cur) ? 'selected' : ''}>${esc(name)}</option>`; }).join('');
  const nsr = (p, n) => (p + n ? Math.round((p - n) / (p + n) * 100) : null);
  const nsrTxt = (p, n, min = 5) => (p + n < min ? '<span class="muted">样本少</span>' : nsr(p, n));
  const cfg = { mLevel: null, mMin: 10, card: { a: null, b: null, level: null }, sc: { type: '使用场景', level: '场景三级', issue: '全局标签', min: 5 } };
  U.on('data', () => { cfg.mLevel = null; cfg.card = { a: null, b: null, level: null }; });

  /* ===================== 1. 问题优先级矩阵 ===================== */
  U.register('matrix', function () {
    const ds = st.ds, v = $('v-matrix');
    const levels = U.lv().filter((c) => c !== '全局标签');
    if (!levels.length) { v.innerHTML = '<div class="panel hint">当前视角没有层级标签</div>'; return; }
    // 默认：产品力用二级，其余用一级（叶子标签的情感是固定的，算不出负面率）
    if (!levels.includes(cfg.mLevel)) cfg.mLevel = st.tagView === '产品力' && levels[1] ? levels[1] : levels[0];
    const L = cfg.mLevel;
    const allRows = S.byDim(ds, st.idx, L).filter((r) => r.raw).map((r) => {
      const t = r.posT + r.neuT + r.negT;
      return Object.assign(r, { t, nr: t ? r.negT / t : 0 });
    }).filter((r) => r.t);
    const rows = allRows.filter((r) => r.msg >= cfg.mMin);
    // 基准线：x = 消息数中位数，y = 本层级整体负面率（只算当前视角内的标签，不含场景等中性标签）
    const sumT = allRows.reduce((a, r) => a + r.t, 0), sumN = allRows.reduce((a, r) => a + r.negT, 0);
    const yMid = sumT ? sumN / sumT : 0;
    const xs = rows.map((r) => r.msg).sort((a, b) => a - b), xMid = xs.length ? xs[Math.floor(xs.length / 2)] : 1;
    const quad = (r) => (r.nr >= yMid ? (r.msg >= xMid ? '优先改进' : '潜在风险') : (r.msg >= xMid ? '核心优势' : '观察'));
    const QC = { 优先改进: NEG, 潜在风险: '#e8833a', 核心优势: POS, 观察: '#9aa0a6' };
    rows.forEach((r) => (r.q = quad(r)));

    // 每个维度下的主要负面全局标签
    const col = ds.cols[L], gl = ds.cols['全局标签'], se = ds.cols['标签情感'];
    const negC = se ? se.index.get('负面') : undefined, top = new Map();
    if (gl && negC !== undefined) for (let j = 0; j < st.idx.length; j++) {
      const i = st.idx[j]; if (se.codes[i] !== negC) continue;
      const a = col.codes[i]; let m = top.get(a); if (!m) top.set(a, (m = new Map()));
      m.set(gl.codes[i], (m.get(gl.codes[i]) || 0) + 1);
    }
    const topNeg = (raw) => { const m = top.get(col.index.get(raw)); return m ? [...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, n]) => `${gl.dict[c]}(${n})`).join('、') : ''; };

    const order = ['优先改进', '潜在风险', '核心优势', '观察'];
    const sorted = rows.slice().sort((a, b) => order.indexOf(a.q) - order.indexOf(b.q) || b.negT - a.negT);
    st.tables.matrix = { name: `优先级矩阵-${L}`, aoa: [['象限', L, '消息数', '标签量', '负面标签量', '负面率', '主要负面标签']]
      .concat(sorted.map((r) => [r.q, r.key, r.msg, r.t, r.negT, (r.nr * 100).toFixed(1) + '%', topNeg(r.raw)])) };

    const ctrls = `<select id="mLevel">${opt(levels.map((l) => [l, U.lvName(l)]), L)}</select>
      <select id="mMin">${opt([[3, '≥3 条消息'], [5, '≥5 条'], [10, '≥10 条'], [20, '≥20 条'], [50, '≥50 条']], cfg.mMin)}</select>`;
    const cnt = order.map((q) => `<span><i style="background:${QC[q]}"></i>${q} ${rows.filter((r) => r.q === q).length}</span>`).join('');
    const pri = sorted.filter((r) => r.q === '优先改进');
    st.concl = pri.length ? `「优先改进」象限有 <b>${pri.length}</b> 个${esc(U.lvLabel(L))}：${pri.slice(0, 4).map((r) => `「${esc(r.key)}」`).join('')}${pri.length > 4 ? ' 等' : ''}——声量高且负面率高于整体 ${(yMid * 100).toFixed(1)}%`
      : `没有同时满足「声量高于中位数」和「负面率高于整体」的${esc(U.lvLabel(L))}`;
    const tRows = U.pageSlice('matrix_t', sorted, 15);
    v.innerHTML = `<div class="panel">${head('matrix', `问题优先级矩阵 · ${st.tagView}${U.lvName(L)}`, `横轴声量（消息数，对数刻度），纵轴负面率；虚线 = 声量中位数 ${xMid} / 本层级整体负面率 ${(yMid * 100).toFixed(1)}%`, ctrls)}
      <div class="legend" style="margin:0 0 6px">${cnt}<span style="margin-left:auto">气泡大小 = 负面标签量 · 点击气泡加入筛选</span></div>
      ${rows.length ? scatter(rows, xMid, yMid, QC) : '<div class="hint">没有达到最小消息数的维度，调低门槛试试</div>'}</div>
      <div class="panel">${head('matrix_t', '象限明细', '按象限 → 负面标签量排序')}
      <table class="vt"><thead><tr><th>象限</th><th>${esc(U.lvName(L))}</th><th class="r">消息数</th><th class="r">负面标签量</th><th class="r">负面率</th><th>主要负面标签</th></tr></thead><tbody>
      ${tRows.map((r) => `<tr><td><span class="qtag" style="--c:${QC[r.q]}">${r.q}</span></td><td class="k" data-f="${esc(L)}" data-v="${esc(r.raw)}">${esc(r.key)}</td>
        <td class="r">${fmt(r.msg)}</td><td class="r">${fmt(r.negT)}</td><td class="r ${r.q === '优先改进' ? 'neg-hi' : ''}">${(r.nr * 100).toFixed(1)}%</td><td class="path" style="white-space:normal">${esc(topNeg(r.raw))}</td></tr>`).join('')}
      </tbody></table>${U.pagerHtml('matrix_t', sorted.length, 15)}</div>`;
    st.tables.matrix_t = st.tables.matrix;
    $('mLevel').onchange = (e) => { cfg.mLevel = e.target.value; U.refresh(); };
    $('mMin').onchange = (e) => { cfg.mMin = +e.target.value; U.refresh(); };
    v.querySelectorAll('[data-f]').forEach((el) => (el.onclick = () => U.addFilter(el.dataset.f, el.dataset.v)));
    bindActs(v);
  });

  function scatter(rows, xMid, yMid, QC) {
    const W = 1300, H = 440, L = 54, R = 20, T = 16, B = 34;
    const xMin = Math.max(1, Math.min(...rows.map((r) => r.msg)) * 0.8), xMax = Math.max(...rows.map((r) => r.msg)) * 1.25;
    const lx = (x) => L + (W - L - R) * (Math.log10(x) - Math.log10(xMin)) / (Math.log10(xMax) - Math.log10(xMin) || 1);
    const yMax = Math.min(1, Math.max(yMid * 2.2, ...rows.map((r) => r.nr)) * 1.08 || 0.1);
    const ly = (y) => T + (H - T - B) * (1 - y / yMax);
    const maxN = Math.max(1, ...rows.map((r) => r.negT)), rad = (n) => 4 + 14 * Math.sqrt(n / maxN);
    let g = '';
    // 优先改进象限底色
    g += `<rect x="${lx(xMid)}" y="${T}" width="${W - R - lx(xMid)}" height="${ly(yMid) - T}" fill="#ec4647" opacity=".05"/>`;
    for (let i = 0; i <= 4; i++) { const y = yMax * i / 4; g += `<line class="gl" x1="${L}" x2="${W - R}" y1="${ly(y)}" y2="${ly(y)}"/><text class="ax" x="${L - 6}" y="${ly(y) + 4}" text-anchor="end">${(y * 100).toFixed(0)}%</text>`; }
    const ticks = []; for (let p = 1; p <= xMax * 10; p *= 10) [1, 2, 5].forEach((m) => { const t = p * m; if (t >= xMin && t <= xMax) ticks.push(t); });
    ticks.forEach((t) => (g += `<text class="ax" x="${lx(t)}" y="${H - 12}" text-anchor="middle">${fmt(t)}</text>`));
    g += `<line x1="${lx(xMid)}" x2="${lx(xMid)}" y1="${T}" y2="${H - B}" stroke="#9aa0a6" stroke-dasharray="4 4"/>`;
    g += `<line x1="${L}" x2="${W - R}" y1="${ly(yMid)}" y2="${ly(yMid)}" stroke="#9aa0a6" stroke-dasharray="4 4"/>`;
    const ql = (x, y, t, a) => `<text x="${x}" y="${y}" text-anchor="${a}" class="qlab">${t}</text>`;
    g += ql(W - R - 6, T + 16, '优先改进', 'end') + ql(L + 6, T + 16, '潜在风险', 'start') + ql(W - R - 6, H - B - 8, '核心优势', 'end') + ql(L + 6, H - B - 8, '观察', 'start');
    // 气泡：大的先画
    const sorted = rows.slice().sort((a, b) => b.negT - a.negT);
    sorted.slice().reverse().forEach((r) => {
      g += `<circle cx="${lx(r.msg)}" cy="${ly(r.nr)}" r="${rad(r.negT)}" fill="${QC[r.q]}" fill-opacity=".72" stroke="#fff" stroke-width="2" style="cursor:pointer"
data-v="${esc(r.raw)}" data-tip="<b>${esc(r.key)}</b>（${r.q}）<br>消息数 ${fmt(r.msg)} · 标签量 ${fmt(r.t)}<br>负面 ${fmt(r.negT)} · 负面率 ${(r.nr * 100).toFixed(1)}%"/>`;
    });
    // 标签：只标风险象限里负面最多的，避免重叠
    const placed = [];
    const pri = { 优先改进: 0, 潜在风险: 1, 核心优势: 2, 观察: 3 };
    sorted.slice().sort((a, b) => pri[a.q] - pri[b.q] || b.negT - a.negT).forEach((r) => {
      const w = r.key.length * 12 + 4; let x = lx(r.msg) + rad(r.negT) + 4; const y = ly(r.nr) + 4;
      if (x + w > W - R) x = lx(r.msg) - rad(r.negT) - 4 - w; // 右边放不下就放左边
      if (placed.some((p) => Math.abs(p.y - y) < 14 && x < p.x + p.w && p.x < x + w)) return;
      placed.push({ x, y, w });
      g += `<text x="${x}" y="${y}" class="plab ${r.q === '观察' ? 'dim' : ''}">${esc(r.key)}</text>`;
    });
    return `<svg class="mx" viewBox="0 0 ${W} ${H}">${g}</svg>`;
  }

  /* ===================== 2. 型号体检 + 本竞品对标 ===================== */
  U.register('model', function () {
    const ds = st.ds, v = $('v-model');
    if (!ds.cols['型号']) { v.innerHTML = '<div class="panel hint">数据里没有型号</div>'; return; }
    // 体检不受型号/品牌/本竞品筛选影响，其余筛选照常
    const base = U.baseIdx(['型号', '品牌', '本竞品']);
    const models = S.byDim(ds, base, '型号').filter((r) => r.raw).sort((a, b) => b.msg - a.msg);
    if (!models.length) { v.innerHTML = '<div class="panel hint">筛选范围内没有型号</div>'; return; }
    const own = document.getElementById('own').value || '韶音/Shokz';
    const isOwn = (m) => m.startsWith(own.split('/')[0]);
    const c = cfg.card;
    if (!models.some((m) => m.raw === c.a)) c.a = models[0].raw;
    if (c.b === null || (c.b && !c.b.startsWith('@') && !models.some((m) => m.raw === c.b))) {
      const comp = models.find((m) => !isOwn(m.raw)); c.b = comp ? comp.raw : '';
    }
    const views = U.lv().filter((x) => x !== '全局标签');
    const pl = ['产品力二级', '产品力一级'].find((x) => ds.cols[x] && ds.cols[x].dict.some(Boolean));
    const levelOpts = [...new Set([...(pl ? [pl] : []), ...views])];
    if (!levelOpts.includes(c.level)) c.level = levelOpts[0];

    const entity = (key) => {
      if (!key) return null;
      if (key === '@comp') return { name: '竞品整体', idx: S.filter(ds, Object.assign({}, st.filters, { 型号: undefined, 品牌: undefined, 本竞品: new Set(['竞品']) }), st.kw, st.idSet) };
      if (key === '@own') return { name: '本品整体', idx: S.filter(ds, Object.assign({}, st.filters, { 型号: undefined, 品牌: undefined, 本竞品: new Set(['本品']) }), st.kw, st.idSet) };
      return { name: key, idx: S.filter(ds, Object.assign({}, st.filters, { 品牌: undefined, 本竞品: undefined, 型号: new Set([key]) }), st.kw, st.idSet) };
    };
    const A = entity(c.a), Bn = entity(c.b);
    const prof = (E) => {
      const k = S.kpis(ds, E.idx);
      const g = S.byDim(ds, E.idx, '全局标签').filter((r) => r.raw);
      // 按字典定义的情感归类（数据里同一标签可能被打成不同情感）
      const by = (sent) => g.filter((r) => App.tagSent(r.raw) === sent).sort((a, b) => b.msg - a.msg).slice(0, 6);
      const scen = (type) => {
        if (!ds.cols['场景一级']) return [];
        const rows = S.byDim(ds, E.idx, '全局标签').filter((r) => r.raw && sceneType(r.raw) === type);
        return rows.sort((a, b) => b.msg - a.msg).slice(0, 6);
      };
      const lvRows = c.level ? S.byDim(ds, E.idx, c.level).filter((r) => r.raw) : [];
      return { k, m: S.msgTotals(ds, E.idx), pos: by('正面'), neg: by('负面'), scene: scen('使用场景'), people: scen('人群画像'), lv: lvRows, nsr: nsr(k.sent.正面, k.sent.负面) };
    };
    const typeMap = {}; if (ds.cols['场景一级']) for (const r of ds.rows) if (r['场景一级']) typeMap[r['全局标签']] = r['场景一级'];
    const sceneType = (t) => typeMap[t] || '';
    const PA = prof(A), PB = Bn ? prof(Bn) : null;

    const list = (title, rows, E, color) => `<div class="mc-sec"><div class="mc-h">${title}</div>${rows.length ? rows.map((r) =>
      `<div class="mc-row"><span class="k" title="${esc(r.key)}">${esc(r.key)}</span><span class="mbar"><i style="width:${Math.min(100, r.msg / Math.max(1, E.k.msg) * 100 * 3)}%;background:${color}"></i></span><span class="v">${fmt(r.msg)}<em>${pct(r.msg, E.k.msg)}</em></span></div>`).join('') : '<div class="hint">无</div>'}</div>`;
    const card = (E, P, side) => `<div class="mc ${side}">
      <div class="mc-top"><div><div class="mc-name">${esc(E.name)}</div><div class="hint" style="margin:0">${isOwn(E.name) || E.name === '本品整体' ? '本品' : '竞品'}</div></div>
        <div class="mc-nsr"><b>${P.m.n ? U.net(P.m.net) : '-'}</b><span>净好评值（好评率 − 差评率）</span></div></div>
      <div class="mc-kpi"><div><b>${fmt(P.m.n)}</b>消息数</div><div><b>${U.p1(P.m.good)}%</b>好评率</div><div><b class="${P.m.neg ? 'neg-hi' : ''}">${U.p1(P.m.bad)}%</b>差评率</div><div><b>${P.nsr === null ? '-' : P.nsr}</b>标签 NSR</div></div>
      <div class="mc-grid">${list('优势 Top', P.pos, P, POS)}${list('痛点 Top', P.neg, P, NEG)}${ds.cols['场景一级'] ? list('使用场景 Top', P.scene, P, '#7c8a9a') + list('人群 Top', P.people, P, '#7c8a9a') : ''}</div></div>`;

    // 对标表
    const keys = new Map();
    PA.lv.forEach((r) => keys.set(r.raw, { key: r.key, a: r })); if (PB) PB.lv.forEach((r) => { const o = keys.get(r.raw) || { key: r.key }; o.b = r; keys.set(r.raw, o); });
    const comp = [...keys.values()].map((o) => {
      const a = o.a || { msg: 0, posT: 0, negT: 0 }, b = o.b || { msg: 0, posT: 0, negT: 0 };
      return { key: o.key, aR: a.msg / Math.max(1, PA.k.msg), aN: nsr(a.posT, a.negT), aS: a.posT + a.negT, bR: PB ? b.msg / Math.max(1, PB.k.msg) : 0, bN: PB ? nsr(b.posT, b.negT) : null, bS: b.posT + b.negT };
    }).sort((x, y) => y.aR + y.bR - (x.aR + x.bR));
    const MIN = 5;
    st.tables.model_card = { name: `型号体检-${A.name}`.slice(0, 31), aoa: [['项目', A.name].concat(PB ? [Bn.name] : [])]
      .concat([['消息数', PA.m.n].concat(PB ? [PB.m.n] : []), ['好评率', U.p1(PA.m.good) + '%'].concat(PB ? [U.p1(PB.m.good) + '%'] : []), ['差评率', U.p1(PA.m.bad) + '%'].concat(PB ? [U.p1(PB.m.bad) + '%'] : []),
        ['净好评值', U.net(PA.m.net)].concat(PB ? [U.net(PB.m.net)] : []), ['标签量', PA.k.tag].concat(PB ? [PB.k.tag] : []), ['标签 NSR', PA.nsr].concat(PB ? [PB.nsr] : [])])
      .concat([[]], [['优势 Top']], PA.pos.map((r, i) => [r.key, r.msg].concat(PB && PB.pos[i] ? [PB.pos[i].key + ' ' + PB.pos[i].msg] : [])))
      .concat([[]], [['痛点 Top']], PA.neg.map((r, i) => [r.key, r.msg].concat(PB && PB.neg[i] ? [PB.neg[i].key + ' ' + PB.neg[i].msg] : []))) };
    st.tables.model_cmp = { name: '本竞品对标', aoa: [[c.level, `${A.name} 提及率`, `${A.name} NSR`].concat(PB ? [`${Bn.name} 提及率`, `${Bn.name} NSR`, 'NSR 差'] : [])]
      .concat(comp.map((r) => [r.key, (r.aR * 100).toFixed(1) + '%', r.aS >= MIN ? r.aN : '样本少'].concat(PB ? [(r.bR * 100).toFixed(1) + '%', r.bS >= MIN ? r.bN : '样本少', r.aS >= MIN && r.bS >= MIN ? r.aN - r.bN : ''] : []))) };

    const mOpts = models.map((m) => [m.raw, `${m.key}（${m.msg}）`]);
    const ctrls = `<select id="mcA">${opt(mOpts, c.a)}</select> 对比 <select id="mcB">${opt([['', '（不对比）'], ['@comp', '（竞品整体）'], ['@own', '（本品整体）'], ...mOpts], c.b)}</select>`;
    const maxR = Math.max(0.01, ...comp.map((r) => Math.max(r.aR, r.bR)));
    const worse = PB ? comp.filter((r) => r.aS >= MIN && r.bS >= MIN && r.aN - r.bN < 0).sort((x, y) => (x.aN - x.bN) - (y.aN - y.bN)) : [];
    st.concl = `「${esc(A.name)}」净好评值 <b>${U.net(PA.m.net)}</b>（好评率 ${U.p1(PA.m.good)}%，差评率 ${U.p1(PA.m.bad)}%，N=${fmt(PA.m.n)}）` +
      (PB ? `；对比「${esc(Bn.name)}」${U.net(PB.m.net)}${worse.length ? `，NSR 落后最多的是「${esc(worse[0].key)}」（${worse[0].aN - worse[0].bN}）` : ''}` : '');
    const cRows = U.pageSlice('model_cmp', comp, 15);
    const diffBar = (r) => {
      if (!PB || r.aS < MIN || r.bS < MIN) return '<span class="muted">-</span>';
      const d = r.aN - r.bN, w = Math.min(50, Math.abs(d) / 2);
      return `<div class="dv"><span class="dv-mid"></span><i style="${d >= 0 ? `left:50%;width:${w}%;background:${POS}` : `right:50%;width:${w}%;background:${NEG}`}"></i></div><span class="dv-n ${d < 0 ? 'neg-hi' : ''}">${d > 0 ? '+' : ''}${d}</span>`;
    };
    v.innerHTML = `<div class="panel">${head('model_card', '型号体检', '净好评值按消息算；标签 NSR = (正面 − 负面) / (正面 + 负面) 标签量；不受型号/品牌/本竞品筛选影响', ctrls)}
      <div class="mc-wrap ${PB ? 'two' : ''}">${card(A, PA, 'a')}${PB ? card(Bn, PB, 'b') : ''}</div></div>
      <div class="panel">${head('model_cmp', `本竞品对标 · 按${U.lvName(c.level)}`, `提及率 = 提到该维度的消息 / 该型号消息数；正负面合计 < ${MIN} 显示样本少`, `<select id="mcLv">${opt(levelOpts.map((l) => [l, l]), c.level)}</select>`)}
      <table class="vt"><thead><tr><th>${esc(c.level)}</th>
        <th class="r">${esc(A.name)} 提及率</th><th class="r">NSR</th>${PB ? `<th class="r">${esc(Bn.name)} 提及率</th><th class="r">NSR</th><th style="width:220px">NSR 差（左边${esc(A.name)}更差 / 右边更好）</th>` : ''}</tr></thead><tbody>
      ${cRows.map((r) => `<tr><td>${esc(r.key)}</td>
        <td class="r"><div class="minibar" style="justify-content:flex-end"><div class="track" style="width:${r.aR / maxR * 70}px;flex:none;min-width:0"><div class="seg-f f-acc" style="flex:1"></div></div>${(r.aR * 100).toFixed(1)}%</div></td>
        <td class="r">${r.aS >= MIN ? r.aN : '<span class="muted">样本少</span>'}</td>
        ${PB ? `<td class="r"><div class="minibar" style="justify-content:flex-end"><div class="track" style="width:${r.bR / maxR * 70}px;flex:none;min-width:0"><div class="seg-f" style="flex:1;background:#7c8a9a"></div></div>${(r.bR * 100).toFixed(1)}%</div></td>
        <td class="r">${r.bS >= MIN ? r.bN : '<span class="muted">样本少</span>'}</td><td><div class="dvw">${diffBar(r)}</div></td>` : ''}</tr>`).join('')}
      </tbody></table>${U.pagerHtml('model_cmp', comp.length, 15)}</div>`;
    $('mcA').onchange = (e) => { c.a = e.target.value; U.refresh(); };
    $('mcB').onchange = (e) => { c.b = e.target.value; U.refresh(); };
    $('mcLv').onchange = (e) => { c.level = e.target.value; U.refresh(); };
    bindActs(v);
  });

  /* ===================== 3. 场景 × 问题关联 ===================== */
  function sceneCalc(c) {
    const ds = st.ds, t1 = ds.cols['场景一级'], se = ds.cols['标签情感'];
    if (!t1 || !t1.dict.some(Boolean) || !se) return null;
    const types = t1.dict.filter(Boolean);
    if (!types.includes(c.type)) c.type = types.includes('使用场景') ? '使用场景' : types[0];
    const issues = ['全局标签', '产品力三级', '产品力二级', '产品维度二级', '产品维度一级'].filter((x) => ds.cols[x] && ds.cols[x].dict.some(Boolean));
    if (!issues.includes(c.issue)) c.issue = issues[0];
    const tc = t1.index.get(c.type), neg = se.index.get('负面');
    const co = S.cooccur(ds, st.idx, c.level, c.issue, (i) => t1.codes[i] === tc, (i) => se.codes[i] === neg);
    const { B, N, nA, nB, both } = co, pairs = [];
    both.forEach((n, key) => {
      const a = Math.floor(key / B.dict.length), b = key % B.dict.length;
      const pB = nB[b] / N, pBA = n / nA[a];
      pairs.push({ a, b, n, nA: nA[a], nB: nB[b], pBA, pB, lift: pB ? pBA / pB : 0 });
    });
    const sigPairs = pairs.filter((p) => p.n >= c.min).sort((x, y) => y.lift - x.lift || y.n - x.n);
    // 结论用：提升度 ≥ 1.5 里，比预期多出来的帖子最多的组合（避免只靠极少帖子撑起的高倍数）
    const best = sigPairs.filter((p) => p.lift >= 1.5).map((p) => Object.assign(p, { ex: p.n - p.nA * p.pB })).sort((x, y) => y.ex - x.ex)[0] || null;
    return { types, issues, co, pairs, sigPairs, best };
  }
  U.topLift = function () {
    const r = sceneCalc(Object.assign({}, cfg.sc, { min: 5 }));
    if (!r) return null;
    const p = r.best;
    return p ? `「${esc(r.co.A.dict[p.a])}」场景下更容易出现「${esc(r.co.B.dict[p.b])}」：出现率 ${(p.pBA * 100).toFixed(1)}%，是整体的 <b>${p.lift.toFixed(1)}</b> 倍（${p.n} 帖）` : null;
  };
  U.register('scene', function () {
    const ds = st.ds, v = $('v-scene'), c = cfg.sc;
    const r = sceneCalc(c);
    if (!r) {
      v.innerHTML = `<div class="panel"><div class="empty-t" style="font-size:15px">当前数据没有场景标签</div><div class="hint">场景关联需要「全局标签」型数据（含场景、人群、用途等中性标签），例如 203748 这类导出。</div></div>`; return;
    }
    const { types, issues, co, pairs, sigPairs } = r, { A, B, N, nA, nB } = co;
    const lvls = ['场景二级', '场景三级', '全局标签'];
    const ok = (p) => p.n >= c.min;
    const topA = [...nA.keys()].filter((a) => nA[a] && A.dict[a]).sort((x, y) => nA[y] - nA[x]).slice(0, 14);
    const topB = [...nB.keys()].filter((b) => nB[b] && B.dict[b]).sort((x, y) => nB[y] - nB[x]).slice(0, 14);
    const pm = new Map(pairs.map((p) => [p.a * B.dict.length + p.b, p]));
    const ramp = ['#fdecec', '#f9c6c5', '#f39b99', '#ec6c6b', '#d94544', '#b52e2d'];
    const cell = (p) => {
      if (!p) return '<td class="x0"></td>';
      const tip = `${esc(A.dict[p.a])} × ${esc(B.dict[p.b])}<br>同时提到 ${p.n} 帖（场景帖 ${p.nA}）<br>场景内出现率 ${(p.pBA * 100).toFixed(1)}% · 整体 ${(p.pB * 100).toFixed(1)}%<br>提升度 ×${p.lift.toFixed(1)}`;
      if (!ok(p)) return `<td class="x0 small" data-a="${esc(A.dict[p.a])}" data-b="${esc(B.dict[p.b])}" data-tip="${tip}<br><i>样本少</i>">${p.n}</td>`;
      const i = p.lift < 1.2 ? -1 : Math.min(ramp.length - 1, Math.floor(Math.log2(p.lift) * 1.6));
      return `<td data-a="${esc(A.dict[p.a])}" data-b="${esc(B.dict[p.b])}" data-tip="${tip}" style="${i >= 0 ? `background:${ramp[i]};color:${i >= 3 ? '#fff' : 'var(--text)'}` : ''}">×${p.lift.toFixed(1)}</td>`;
    };
    st.tables.scene_pairs = { name: '场景问题关联', aoa: [[`${c.type}（${c.level}）`, `问题（${c.issue}，负面）`, '同现帖子', '场景帖子', '场景内出现率', '整体出现率', '提升度']]
      .concat(sigPairs.map((p) => [A.dict[p.a], B.dict[p.b], p.n, p.nA, (p.pBA * 100).toFixed(1) + '%', (p.pB * 100).toFixed(1) + '%', +p.lift.toFixed(2)])) };
    st.tables.scene_mx = { name: '场景问题矩阵', aoa: [['场景 \\ 问题'].concat(topB.map((b) => B.dict[b]))]
      .concat(topA.map((a) => [A.dict[a]].concat(topB.map((b) => { const p = pm.get(a * B.dict.length + b); return p ? +p.lift.toFixed(2) : ''; })))) };
    const t0 = r.best;
    st.concl = t0 ? `最值得关注的关联：「${esc(A.dict[t0.a])}」×「${esc(B.dict[t0.b])}」，该场景下问题出现率 ${(t0.pBA * 100).toFixed(1)}%，是整体的 <b>${t0.lift.toFixed(1)}</b> 倍（${t0.n} 帖）`
      : `当前门槛下没有明显高于整体的场景 × 问题组合（同现 ≥ ${c.min} 帖）`;
    const ctrls = `<select id="scT">${opt(types, c.type)}</select><select id="scL">${opt(lvls.map((l) => [l, l === '全局标签' ? '场景明细' : l.replace('场景', '')]), c.level)}</select>
      × <select id="scI">${opt(issues.map((l) => [l, l === '全局标签' ? '负面全局标签' : '负面' + l]), c.issue)}</select>
      <select id="scM">${opt([[3, '同现≥3'], [5, '同现≥5'], [10, '同现≥10']], c.min)}</select>`;
    const pRows = U.pageSlice('scene_pairs', sigPairs, 15);
    v.innerHTML = `<div class="panel">${head('scene_mx', '场景 × 问题关联', `帖子级共现，提升度 = 场景内问题出现率 / 整体出现率；>1 说明该场景下更容易出现该问题 · 基于 ${fmt(N)} 条消息`, ctrls)}
      <div class="xwrap"><table class="xt sc"><thead><tr><th class="rh">场景 \\ 问题</th>${topB.map((b) => `<th title="${esc(B.dict[b])}"><span class="vth">${esc(B.dict[b])}</span><em>${nB[b]}</em></th>`).join('')}</tr></thead>
      <tbody>${topA.map((a) => `<tr><td class="rh" title="${esc(A.dict[a])}">${esc(A.dict[a])} <em class="muted">${nA[a]}</em></td>${topB.map((b) => cell(pm.get(a * B.dict.length + b))).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="hint">行列都按帖子数取 Top 14；灰色小字 = 同现帖子数不足门槛，只显示帖子数。点击单元格查看对应原声。</div></div>
      <div class="panel">${head('scene_pairs', '最显著的关联', `同现 ≥ ${c.min} 帖，按提升度排序`)}
      <table class="vt"><thead><tr><th>场景</th><th>问题</th><th class="r">同现帖子</th><th class="r">场景内出现率</th><th class="r">整体出现率</th><th class="r">提升度</th><th></th></tr></thead><tbody>
      ${pRows.map((p) => `<tr><td>${esc(A.dict[p.a])}</td><td>${esc(B.dict[p.b])}</td><td class="r">${p.n}</td><td class="r">${(p.pBA * 100).toFixed(1)}%</td><td class="r">${(p.pB * 100).toFixed(1)}%</td>
        <td class="r ${p.lift >= 2 ? 'neg-hi' : ''}">×${p.lift.toFixed(1)}</td><td><button class="act-btn" data-a="${esc(A.dict[p.a])}" data-b="${esc(B.dict[p.b])}">看原声</button></td></tr>`).join('') || '<tr><td colspan="7" class="hint">没有达到门槛的组合</td></tr>'}
      </tbody></table>${U.pagerHtml('scene_pairs', sigPairs.length, 15)}</div>`;
    $('scT').onchange = (e) => { c.type = e.target.value; U.refresh(); };
    $('scL').onchange = (e) => { c.level = e.target.value; U.refresh(); };
    $('scI').onchange = (e) => { c.issue = e.target.value; U.refresh(); };
    $('scM').onchange = (e) => { c.min = +e.target.value; U.refresh(); };
    v.querySelectorAll('[data-a][data-b]').forEach((el) => (el.onclick = () => {
      const ids = S.idsWith(ds, st.idx, c.level, el.dataset.a, c.issue, el.dataset.b);
      U.setIdFilter(ids, `${el.dataset.a} × ${el.dataset.b}`);
    }));
    bindActs(v);
  });

  // 矩阵气泡点击
  document.addEventListener('click', (e) => {
    const c = e.target.closest && e.target.closest('svg.mx circle[data-v]');
    if (c) U.addFilter(cfg.mLevel, c.dataset.v);
  });
})();
