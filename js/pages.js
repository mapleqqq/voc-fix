/* 洞察页：帕累托 / 问题漏斗 / 异动对比 / 安全事件 / 产品线对比 / 情感对比 / 人群画像 / 型号好差评 Top10 */
(function () {
  const U = window.VOCStatsUI, App = window.VOCApp;
  const { st, S, esc, fmt, pct, p1, net, head, bindActs, bindDrill } = U;
  const $ = (id) => document.getElementById(id);
  const NEG = '#ec4647', POS = '#257de0', GRAY = '#b8bcc4';
  const opt = (list, cur) => list.map((v) => { const [val, name] = Array.isArray(v) ? v : [v, v]; return `<option value="${esc(val)}" ${String(val) === String(cur) ? 'selected' : ''}>${esc(name)}</option>`; }).join('');
  const seg = (id, list, cur) => `<div class="seg" id="${id}">${list.map(([v, n]) => `<button data-v="${esc(v)}" class="${String(v) === String(cur) ? 'on' : ''}">${esc(n)}</button>`).join('')}</div>`;
  const onSeg = (id, fn) => { const el = $(id); if (el) el.onclick = (e) => { const b = e.target.closest('button'); if (b && b.dataset.v !== undefined) fn(b.dataset.v); }; };
  const onSel = (id, fn) => { const el = $(id); if (el) el.onchange = (e) => fn(e.target.value); };
  const has = (d) => st.ds.cols[d] && st.ds.cols[d].dict.some(Boolean);
  const nDict = (d) => (st.ds.cols[d] ? st.ds.cols[d].dict.filter(Boolean).length : 0);
  const pathOf = (L, raw) => (st.ds.parent[st.tagView] || {})[L + '|' + raw] || '';
  const mins = [[5, 'N ≥ 5'], [10, 'N ≥ 10'], [20, 'N ≥ 20'], [50, 'N ≥ 50'], [100, 'N ≥ 100']];

  const cfg = {}, cache = { half: null, mask: null };
  const resetCfg = () => Object.assign(cfg, {
    p: { level: null, sent: '负面' },
    n: { level: null, anchor: null, sent: '', sort: 'rate', min: 3 },
    f: { focus: null, by: '本竞品' },
    c: { unit: null, a: null, b: null, level: null, sent: '负面', min: 3 },
    l: { cat: null, min: 20 },
    s: { dim: '型号', sort: 'bad', min: 20 },
    pp: { group: null },
    t: { level: null, side: '', min: 20 },
  });
  resetCfg();
  U.on('data', () => {
    resetCfg(); cache.half = null; cache.mask = null;
    // 样本门槛随数据量自适应：小数据集也能看到对比
    const n = st.ds.id.dict.length, m = n >= 3000 ? 20 : n >= 1000 ? 10 : 5;
    cfg.l.min = cfg.s.min = cfg.t.min = m;
  });
  U.on('view', () => { cfg.n.level = null; cfg.n.anchor = null; cfg.p.level = null; cfg.c.level = null; cfg.t.level = null; cfg.f.focus = null; });

  // ---------- 小工具 ----------
  function pick(idx, fn) { const out = new Int32Array(idx.length); let n = 0; for (let k = 0; k < idx.length; k++) if (fn(idx[k])) out[n++] = idx[k]; return out.subarray(0, n); }
  // 当前筛选 + 覆盖（Set 替换该维度，null 去掉该维度）；情感覆盖与已选情感冲突时返回空
  function sub(over = {}, omit = []) {
    const f = Object.assign({}, st.filters);
    omit.forEach((d) => delete f[d]);
    for (const [d, v] of Object.entries(over)) {
      if (v === null) { delete f[d]; continue; }
      if (d === '标签情感' && st.filters['标签情感'] && ![...v].some((x) => st.filters['标签情感'].has(x))) return new Int32Array(0);
      f[d] = v;
    }
    return S.filter(st.ds, f, st.kw, st.idSet);
  }
  function defLevel() { const L = U.lv(), g = L.filter((c) => c !== '全局标签'); return g[1] || g[0] || L[0]; }
  const sentCode = (s) => (st.ds.cols['标签情感'] ? st.ds.cols['标签情感'].index.get(s) : undefined);
  // 型号 → 本竞品
  function ownOf(idx) {
    const ds = st.ds, mc = ds.cols['型号'], oc = ds.cols['本竞品'], out = new Map();
    if (mc && oc) for (let k = 0; k < idx.length; k++) { const i = idx[k], m = mc.dict[mc.codes[i]]; if (m && !out.has(m)) out.set(m, oc.dict[oc.codes[i]] || ''); }
    return out;
  }
  // 一批帖子里，某层级标签（可限定情感）的提及帖子数 Top
  function topFor(ids, level, sent, n) {
    const ds = st.ds, lc = ds.cols[level], sc = sent ? sentCode(sent) : null, se = ds.cols['标签情感'];
    if (!lc || (sent && sc === undefined)) return [];
    const nId = ds.id.dict.length, seen = new Set(), cnt = new Map();
    for (let k = 0; k < st.idx.length; k++) {
      const i = st.idx[k], id = ds.id.codes[i];
      if (!ids.has(id) || (sent && se.codes[i] !== sc)) continue;
      const l = lc.codes[i]; if (!lc.dict[l]) continue;
      const key = l * nId + id; if (seen.has(key)) continue; seen.add(key);
      cnt.set(l, (cnt.get(l) || 0) + 1);
    }
    return [...cnt].sort((a, b) => b[1] - a[1]).slice(0, n).map(([l, c]) => ({ key: lc.dict[l], n: c }));
  }
  const viewIds = (idx, label) => U.setIdFilter(S.idsOf(st.ds, idx), label);
  const ppTxt = (d) => (Math.abs(d) < 0.0005 ? '0.0pp' : `${d > 0 ? '+' : ''}${p1(d)}pp`);

  /* ===================== 帕累托分析 ===================== */
  U.register('pareto', function () {
    const ds = st.ds, v = $('v-pareto'), c = cfg.p, levels = U.lv();
    if (!levels.includes(c.level)) c.level = defLevel();
    const L = c.level, sent = c.sent, col = ds.cols[L];
    const idx = sent ? sub({ 标签情感: new Set([sent]) }) : st.idx;
    const rows = S.byDim(ds, idx, L).filter((r) => r.raw).sort((a, b) => b.msg - a.msg || a.key.localeCompare(b.key));
    const tot = rows.reduce((a, r) => a + r.msg, 0);
    let cum = 0, vital = 0;
    rows.forEach((r) => {
      const before = tot ? cum / tot : 0; cum += r.msg;
      r.share = tot ? r.msg / tot : 0; r.cum = tot ? cum / tot : 0;
      r.cls = before < 0.8 ? 'a' : before < 0.95 ? 'b' : 'c'; if (r.cls === 'a') vital++;
      r.path = pathOf(L, r.raw);
    });
    const sName = sent || '全部', color = sent === '负面' ? NEG : POS, clsName = { a: '关键少数', b: '次要', c: '长尾' };
    st.tables.pareto = { name: `帕累托-${U.lvName(L)}-${sName}`, aoa: [['排名', L, '上级标签', '提及消息数', '占比', '累计占比', '分类']]
      .concat(rows.map((r, i) => [i + 1, r.key, r.path, r.msg, p1(r.share) + '%', p1(r.cum) + '%', clsName[r.cls]])) };
    if (rows.length) st.concl = `前 <b>${vital}</b> 个${esc(U.lvLabel(L))}（共 ${rows.length} 个）贡献了 80% 的${sent || ''}提及：${rows.slice(0, Math.min(vital, 4)).map((r) => `「${esc(r.key)}」`).join('')}${vital > 4 ? ' 等' : ''}`;
    const ctrls = seg('pLv', levels.map((l) => [l, U.lvName(l)]), L) + seg('pS', [['负面', '负面'], ['正面', '正面'], ['', '全部']], sent);
    let chart = '<div class="hint">当前筛选下没有' + esc(sName === '全部' ? '' : sName) + '标签</div>';
    if (rows.length) {
      const N = Math.min(rows.length, Math.max(20, Math.min(30, vital + 1))), shown = rows.slice(0, N);
      const W = 1100, H = 340, Lm = 46, Rm = 44, T = 18, B = 96;
      const bw = (W - Lm - Rm) / N, w = Math.min(40, bw * 0.64), x = (i) => Lm + bw * i, y = (p) => T + (H - T - B) * (1 - p);
      let g = '';
      for (let i = 0; i <= 4; i++) { const p = i / 4; g += `<line class="gl" x1="${Lm}" x2="${W - Rm}" y1="${y(p)}" y2="${y(p)}"/><text class="ax" x="${Lm - 6}" y="${y(p) + 4}" text-anchor="end">${p * 100}%</text>`; }
      g += `<line x1="${Lm}" x2="${W - Rm}" y1="${y(0.8)}" y2="${y(0.8)}" stroke="#191919" stroke-dasharray="5 4" opacity=".5"/><text class="ax" x="${W - Rm + 4}" y="${y(0.8) + 4}" style="fill:#191919">80%</text>`;
      shown.forEach((r, i) => {
        const bx = x(i) + (bw - w) / 2, by = y(r.share), h = y(0) - by, fill = r.cls === 'a' ? color : GRAY;
        g += h > 5 ? `<path d="M${bx},${y(0)} V${by + 4} Q${bx},${by} ${bx + 4},${by} H${bx + w - 4} Q${bx + w},${by} ${bx + w},${by + 4} V${y(0)} Z" fill="${fill}"/>` : `<rect x="${bx}" y="${by}" width="${w}" height="${Math.max(1, h)}" fill="${fill}"/>`;
        if (i < 3 && i > 0) g += `<text class="ax" x="${bx + w / 2}" y="${by - 5}" text-anchor="middle" style="fill:#666">${p1(r.share)}%</text>`;
        const lab = r.key.length > 8 ? r.key.slice(0, 7) + '…' : r.key;
        g += `<text class="lab" transform="translate(${bx + w / 2 + 4},${y(0) + 12}) rotate(-38)" text-anchor="end">${esc(lab)}</text>`;
      });
      const pts = shown.map((r, i) => [x(i) + bw / 2, y(r.cum)]);
      g += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#191919" stroke-width="2" stroke-linejoin="round"/>`;
      pts.forEach(([px, py]) => (g += `<circle cx="${px}" cy="${py}" r="3.5" fill="#191919" stroke="#fff" stroke-width="1.5"/>`));
      const cross = shown.findIndex((r) => r.cum >= 0.8), lastI = N - 1;
      [0, cross, lastI].filter((i, j, a) => i >= 0 && a.indexOf(i) === j).forEach((i) => {
        g += `<text class="ax" x="${pts[i][0]}" y="${pts[i][1] - 9}" text-anchor="middle" style="fill:#191919;font-weight:600">${p1(shown[i].cum)}%</text>`;
      });
      const hw = Math.min(bw, w + 40);
      shown.forEach((r, i) => (g += `<rect class="hit" x="${x(i) + (bw - hw) / 2}" y="${T}" width="${hw}" height="${H - T - B + 4}" data-pi="${i}" data-tip="<b>${esc(r.key)}</b>${r.path ? '<br>' + esc(r.path) : ''}<br>提及消息 ${fmt(r.msg)} · 占比 ${p1(r.share)}%<br>累计占比 ${p1(r.cum)}%<br><i>点击查看原声</i>"/>`));
      const few = rows.length < 4 ? `<div class="callout" style="margin:0 0 10px">当前只有 ${rows.length} 个${esc(U.lvLabel(L))}，帕累托看不出集中度。试试切换到更细的层级${levels.filter((l) => l !== L).length ? '（右上角「' + esc(U.lvName(levels[levels.length - 1])) + '」）' : ''}，或放宽筛选。</div>` : '';
      chart = few + `<div class="legend" style="margin:0 0 4px"><span><i style="background:${color}"></i>关键少数（累计到 80% 的项）</span><span><i style="background:${GRAY}"></i>其余</span><span><i style="background:#191919;height:2px;vertical-align:3px"></i>累计占比</span><span style="margin-left:auto">柱子与折线共用左侧百分比刻度</span></div>
        <svg class="ch" viewBox="0 0 ${W} ${H}">${g}</svg>${rows.length > N ? `<div class="note">图中显示前 ${N} 项；其余 ${rows.length - N} 项合计占 ${p1(1 - shown[N - 1].cum)}%，见下表</div>` : ''}`;
    }
    const tRows = U.pageSlice('pareto', rows, 15), off = (st.pg.pareto || 0) * 15;
    v.innerHTML = `<div class="panel">${head('', `帕累托图 · ${esc(st.tagView)}${esc(U.lvName(L))}`, `占比 = 该项提及消息数 / 全部${esc(sent || '')}提及消息数（一条消息可提到多项）`, ctrls)}${chart}</div>
      <div class="panel">${head('pareto', '明细', '按提及消息数排序 · 点击「看原声」查看')}
      <table class="vt"><thead><tr><th>#</th><th>${esc(U.lvName(L))}</th><th>上级标签</th><th class="r">提及消息数</th><th class="r">占比</th><th class="r">累计占比</th><th>分类</th><th></th></tr></thead><tbody>
      ${tRows.map((r, i) => `<tr><td class="rank">${off + i + 1}</td><td>${esc(r.key)}</td><td class="path">${esc(r.path)}</td><td class="r">${fmt(r.msg)}</td><td class="r">${p1(r.share)}%</td>
        <td class="r"><div class="cumbar"><span class="tk"><i style="width:${r.cum * 100}%"></i><em></em></span>${p1(r.cum)}%</div></td>
        <td><span class="cls ${r.cls === 'a' ? (sent === '负面' ? 'a' : 'pa') : r.cls}">${clsName[r.cls]}</span></td><td><button class="act-btn" data-raw="${esc(r.raw)}">看原声</button></td></tr>`).join('') || '<tr><td colspan="8" class="hint">无数据</td></tr>'}
      </tbody></table>${U.pagerHtml('pareto', rows.length, 15)}</div>`;
    const show = (raw) => { const code = col.index.get(raw); viewIds(pick(idx, (i) => col.codes[i] === code), `${raw}${sent ? '（' + sent + '）' : ''}`); };
    v.querySelectorAll('[data-pi]').forEach((el) => (el.onclick = () => show(rows[+el.dataset.pi].raw)));
    v.querySelectorAll('[data-raw]').forEach((el) => (el.onclick = () => show(el.dataset.raw)));
    onSeg('pLv', (x) => { c.level = x; U.refresh(); });
    onSeg('pS', (x) => { c.sent = x; U.refresh(); });
    bindActs(v);
  });

  /* ===================== 问题漏斗 ===================== */
  U.register('funnel', function () {
    const ds = st.ds, v = $('v-funnel'), c = cfg.f;
    const P1 = st.tagView === '产品力' && has('产品力一级') ? '产品力一级' : has('产品维度一级') ? '产品维度一级' : has('产品力一级') ? '产品力一级' : null;
    if (!P1) { v.innerHTML = '<div class="panel hint">需要产品维度或产品力标签树才能做问题漏斗</div>'; return; }
    const se = ds.cols['标签情感'], negC = sentCode('负面'), pc = ds.cols[P1], mc = ds.cols['型号'];
    const hasModel = has('型号'), nId = ds.id.dict.length;
    const negRows = se && negC !== undefined ? pick(st.idx, (i) => se.codes[i] === negC && pc.dict[pc.codes[i]]) : new Int32Array(0);
    const cats = S.byDim(ds, negRows, P1).filter((r) => r.raw).sort((a, b) => b.msg - a.msg);
    if (!cats.some((r) => r.raw === c.focus)) c.focus = (cats.find((r) => r.raw === '品质可靠性') || cats[0] || {}).raw || null;
    const focusC = c.focus ? pc.index.get(c.focus) : -1;
    const rowFlag = (i) => {
      let f = 1;
      if (!hasModel || mc.dict[mc.codes[i]]) f |= 2;
      const p = pc.codes[i];
      if (pc.dict[p]) { f |= 4; if (se && se.codes[i] === negC) { f |= 8; if (p === focusC) f |= 16; } }
      return f;
    };
    const flag = new Uint8Array(nId);
    for (let k = 0; k < st.idx.length; k++) { const i = st.idx[k]; flag[ds.id.codes[i]] |= rowFlag(i); }
    const hi = () => true;
    const stages = [
      { k: '全部消息', d: '筛选范围内的全部原声（Id 去重）', m: 1 },
      hasModel && { k: '提及具体型号', d: '能对应到具体型号的原声', m: 3 },
      { k: '含产品体验标签', d: `带「${P1.replace('一级', '')}」标签树的标签`, m: hasModel ? 7 : 5 },
      { k: '含负面体验', d: '至少一个产品体验标签为负面', m: hasModel ? 15 : 13 },
      c.focus && { k: `负面 · ${c.focus}`, d: `负面标签属于「${c.focus}」`, m: hasModel ? 31 : 29 },
    ].filter(Boolean);
    stages.forEach((s) => (s.n = 0));
    for (let id = 0; id < nId; id++) { const f = flag[id]; if (!f) continue; for (const s of stages) if ((f & s.m) === s.m && (!s.hi || hi(id))) s.n++; }
    const max = stages[0].n || 1, ramp = ['#d6e7fc', '#a9cdf8', '#6aabf1', '#338ced', '#1f6fcf', '#17549f'];
    const S3 = stages.find((s) => s.k === '含产品体验标签'), S4 = stages.find((s) => s.k === '含负面体验'), S5 = c.focus ? stages[stages.length - 1] : null;
    st.concl = `${fmt(max)} 条原声中，${fmt(S3.n)} 条谈到产品体验，其中 <b>${pct(S4.n, S3.n)}</b> 含负面体验${S5 ? `；负面属于「${esc(c.focus)}」的有 ${fmt(S5.n)} 条` : ''}`;
    st.tables.funnel = { name: '问题漏斗', aoa: [['阶段', '说明', '消息数', '占上一步', '占全部']].concat(stages.map((s, i) => [s.k, s.d, s.n, i ? pct(s.n, stages[i - 1].n) : '', pct(s.n, max)])) };
    // 漏斗图：每段上沿 = 本步消息数、下沿 = 下一步消息数（真实比例），末段收尖；左侧标出占上一步比例，右侧虚线引出说明
    const PAL = ['#eaa21f', '#3b6fd8', '#7aa7f5', '#1f9688', '#e8684a']; // 已过色板校验：相邻段色觉障碍下也可区分
    const DARK_TXT = { '#eaa21f': 1, '#7aa7f5': 1 };
    const W = 1100, cx = 400, maxW = 500, sh = 78, T = 12, lx = 730;
    const H = T + stages.length * sh + 16;
    const wOf = (n) => (n ? Math.max(2, n / max * maxW) : 0);
    const shade = (hex, k) => { const v = parseInt(hex.slice(1), 16), ch = [v >> 16, (v >> 8) & 255, v & 255].map((x) => Math.round(k > 0 ? x + (255 - x) * k : x * (1 + k))); return '#' + ch.map((x) => x.toString(16).padStart(2, '0')).join(''); };
    let defs = '<filter id="fnSh" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="6" stdDeviation="7" flood-color="#1f3c78" flood-opacity=".14"/></filter>', body = '', side = '';
    stages.forEach((s, i) => {
      const y0 = T + i * sh, y1 = y0 + sh, ym = y0 + sh / 2, top = wOf(s.n), last = i === stages.length - 1;
      const bot = last ? 0 : wOf(stages[i + 1].n), col = PAL[i % PAL.length], mid = (top + bot) / 2;
      defs += `<linearGradient id="fnG${i}" x1="0" x2="1"><stop offset="0" stop-color="${shade(col, -0.1)}"/><stop offset=".5" stop-color="${shade(col, 0.14)}"/><stop offset="1" stop-color="${shade(col, -0.1)}"/></linearGradient>`;
      body += last
        ? `<path d="M${cx - top / 2},${y0} L${cx + top / 2},${y0} L${cx + 3},${y1 - 6} Q${cx},${y1} ${cx - 3},${y1 - 6} Z" fill="url(#fnG${i})" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>`
        : `<path d="M${cx - top / 2},${y0} L${cx + top / 2},${y0} L${cx + bot / 2},${y1} L${cx - bot / 2},${y1} Z" fill="url(#fnG${i})" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>`;
      if (mid > 110) body += `<text x="${cx}" y="${ym + 7}" text-anchor="middle" style="font-size:19px;font-weight:700;fill:${DARK_TXT[col] ? '#1f2a3a' : '#fff'}">${fmt(s.n)}</text>`;
      // 右侧说明
      const ex = cx + mid / 2 + 10;
      side += `<line x1="${ex}" x2="${lx - 18}" y1="${ym}" y2="${ym}" stroke="#d5dae1" stroke-dasharray="3 4"/><circle cx="${lx - 14}" cy="${ym}" r="3" fill="${col}"/>`;
      side += `<rect x="${lx}" y="${ym - 25}" width="4" height="50" rx="2" fill="${col}"/>`;
      side += `<text x="${lx + 14}" y="${ym - 6}" style="font-size:14px;font-weight:600;fill:#191919">${esc(s.k)}<tspan dx="12" style="font-size:20px;font-weight:700">${fmt(s.n)}</tspan></text>`;
      side += `<text x="${lx + 14}" y="${ym + 14}" style="font-size:12px;fill:#666">占全部 ${pct(s.n, max)}<tspan dx="8" style="fill:#999">${esc(s.d)}</tspan></text>`;
      // 左侧：占上一步
      if (i) {
        const edge = cx - top / 2 - 10, px = 58, py = y0;
        side += `<line x1="${px + 44}" x2="${edge}" y1="${py}" y2="${py}" stroke="#d5dae1" stroke-dasharray="2 3"/>`;
        side += `<rect x="${px - 44}" y="${py - 13}" width="88" height="26" rx="13" fill="#f2f5fa" stroke="#e1e6ee"/><text x="${px}" y="${py + 4.5}" text-anchor="middle" style="font-size:12px;fill:#4a5568">↓ ${pct(s.n, stages[i - 1].n)}</text>`;
      }
      side += `<rect class="hit" x="${cx - maxW / 2}" y="${y0}" width="${W - (cx - maxW / 2)}" height="${sh}" ${i ? `data-st="${i}"` : ''} data-tip="<b>${esc(s.k)}</b>：${fmt(s.n)} 条${i ? `<br>占上一步 ${pct(s.n, stages[i - 1].n)} · 占全部 ${pct(s.n, max)}<br><i>点击查看原声</i>` : ''}"/>`;
    });
    const fun = `<svg class="ch" viewBox="0 0 ${W} ${H}"><defs>${defs}</defs><g filter="url(#fnSh)">${body}</g>${side}</svg>
      <div class="legend" style="margin-top:4px"><span>左侧胶囊 = 占上一步的比例</span><span>右侧 = 这一步的消息数、占全部的比例</span></div>`;
    // 分组对比
    const byOpts = ['本竞品', '三级品类', '平台', '国家', '价格带', '购买渠道'].filter((d) => nDict(d) >= 2);
    if (!byOpts.includes(c.by)) c.by = byOpts[0] || null;
    let grp = '';
    if (c.by) {
      const gc = ds.cols[c.by], G = gc.dict.length, arr = G * nId <= 2e7;
      const gf = arr ? new Uint8Array(G * nId) : new Map();
      for (let k = 0; k < st.idx.length; k++) {
        const i = st.idx[k], key = gc.codes[i] * nId + ds.id.codes[i], f = rowFlag(i);
        if (arr) gf[key] |= f; else gf.set(key, (gf.get(key) || 0) | f);
      }
      const cnt = Array.from({ length: G }, () => stages.map(() => 0));
      const add = (key, f) => { if (!f) return; const g = Math.floor(key / nId), id = key - g * nId; stages.forEach((s, j) => { if ((f & s.m) === s.m && (!s.hi || hi(id))) cnt[g][j]++; }); };
      if (arr) { for (let key = 0; key < gf.length; key++) if (gf[key]) add(key, gf[key]); } else gf.forEach((f, key) => add(key, f));
      const j3 = stages.indexOf(S3), j4 = stages.indexOf(S4), j5 = S5 ? stages.indexOf(S5) : -1;
      const rows = cnt.map((r, g) => ({ key: gc.dict[g] || '(空)', raw: gc.dict[g], r })).filter((x) => x.r[0] && x.raw).sort((a, b) => b.r[0] - a.r[0]);
      st.tables.funnel_g = { name: `漏斗分组-${c.by}`, aoa: [[c.by].concat(stages.map((s) => s.k), ['负面体验占比'], S5 ? [`${c.focus}占比`] : [])]
        .concat(rows.map((x) => [x.key].concat(x.r, [pct(x.r[j4], x.r[j3])], S5 ? [pct(x.r[j5], x.r[j3])] : []))) };
      const shown = U.pageSlice('funnel_g', rows, 10);
      grp = `<div class="panel">${head('funnel_g', '分组对比', '负面体验占比 = 含负面体验 / 含产品体验标签', `<select id="fBy">${opt(byOpts, c.by)}</select>`)}
        <table class="vt"><thead><tr><th>${esc(c.by)}</th>${stages.map((s) => `<th class="r">${esc(s.k)}</th>`).join('')}<th class="r">负面体验占比</th>${S5 ? `<th class="r">${esc(c.focus)}占比</th>` : ''}</tr></thead><tbody>
        ${shown.map((x) => `<tr><td class="k" data-f="${esc(c.by)}" data-v="${esc(x.raw)}">${esc(x.key)}</td>${x.r.map((n) => `<td class="r">${fmt(n)}</td>`).join('')}
          <td class="r"><b>${pct(x.r[j4], x.r[j3])}</b></td>${S5 ? `<td class="r">${pct(x.r[j5], x.r[j3])}</td>` : ''}</tr>`).join('')}</tbody></table>${U.pagerHtml('funnel_g', rows.length, 10)}</div>`;
    }
    v.innerHTML = `<div class="panel">${head('funnel', '问题漏斗', '每一步都是上一步的子集，宽度按真实数量比例', cats.length ? `聚焦问题 <select id="fFocus">${opt(cats.map((r) => [r.raw, `${r.key}（${r.msg}）`]), c.focus)}</select>` : '')}${fun}
      <div class="note">每段上沿宽度 = 这一步的消息数，下沿 = 下一步的消息数，按真实比例画。「产品体验标签」按${esc(P1.replace('一级', ''))}标签树判断，场景、人群等中性标签不算；切换顶部「标签视角」为产品力可改用产品力口径。</div></div>${grp}`;
    v.querySelectorAll('[data-st]').forEach((el) => {
      const j = +el.dataset.st; if (!j) return;
      el.onclick = () => {
        const s = stages[j], ids = new Set();
        for (let id = 0; id < nId; id++) { const f = flag[id]; if (f && (f & s.m) === s.m && (!s.hi || hi(id))) ids.add(id); }
        U.setIdFilter(ids, `漏斗：${s.k}`);
      };
    });
    onSel('fFocus', (x) => { c.focus = x; U.refresh(); });
    onSel('fBy', (x) => { c.by = x; U.refresh(); });
    bindActs(v); bindDrill(v);
  });

  /* ===================== 异动对比 ===================== */
  function periodCol(unit) {
    const ds = st.ds;
    if (unit !== '半月') return ds.cols[unit];
    if (cache.half && cache.half.ds === ds) return cache.half.col;
    const dc = ds.cols['日期']; if (!dc) return null;
    const dict = [], index = new Map(), map = new Int32Array(dc.dict.length);
    dc.dict.forEach((d, j) => {
      const m = /^(\d{4}-\d{2})-(\d{2})/.exec(d || ''), key = m ? `${m[1]} ${+m[2] <= 15 ? '上半月' : '下半月'}` : '';
      if (!index.has(key)) { index.set(key, dict.length); dict.push(key); }
      map[j] = index.get(key);
    });
    const codes = new Int32Array(dc.codes.length); for (let i = 0; i < codes.length; i++) codes[i] = map[dc.codes[i]];
    cache.half = { ds, col: { dict, index, codes } };
    return cache.half.col;
  }
  function changeCalc(o) {
    const ds = st.ds, base = U.baseIdx(['月份', '周', '日期']);
    const avail = (unit) => {
      const col = periodCol(unit); if (!col) return [];
      const seen = new Uint8Array(col.dict.length); for (let k = 0; k < base.length; k++) seen[col.codes[base[k]]] = 1;
      return col.dict.filter((d, j) => d && seen[j]).sort();
    };
    const units = ['月份', '半月', '周'].filter((u) => (u === '半月' ? ds.cols['日期'] : ds.cols[u]) && avail(u).length >= 2);
    if (!units.length) return null;
    const fm = st.filters['月份'];
    let unit = units.includes(o.unit) ? o.unit : null;
    if (!unit) unit = fm && fm.size === 1 && units.includes('月份') ? '月份' : units[0];
    const periods = avail(unit);
    let a = o.a, b = o.b;
    if (!periods.includes(b) || !periods.includes(a) || a === b) {
      const want = unit === '月份' && fm && fm.size === 1 ? [...fm][0] : null;
      const bi = want && periods.indexOf(want) > 0 ? periods.indexOf(want) : periods.length - 1;
      b = periods[bi]; a = periods[bi - 1];
    }
    const col = periodCol(unit), ca = col.index.get(a), cb = col.index.get(b);
    const idxA = pick(base, (i) => col.codes[i] === ca), idxB = pick(base, (i) => col.codes[i] === cb);
    const mA = S.msgTotals(ds, idxA), mB = S.msgTotals(ds, idxB);
    const se = ds.cols['标签情感'], sc = o.sent ? sentCode(o.sent) : null;
    const ok = (i) => !o.sent || (se && se.codes[i] === sc);
    const L = o.level, rA = S.byDim(ds, pick(idxA, ok), L), rB = S.byDim(ds, pick(idxB, ok), L);
    const m = new Map();
    rA.forEach((r) => r.raw && m.set(r.raw, { key: r.key, raw: r.raw, a: r.msg, b: 0 }));
    rB.forEach((r) => { if (!r.raw) return; const x = m.get(r.raw) || { key: r.key, raw: r.raw, a: 0, b: 0 }; x.b = r.msg; m.set(r.raw, x); });
    const rows = [...m.values()].map((x) => Object.assign(x, { ra: mA.n ? x.a / mA.n : 0, rb: mB.n ? x.b / mB.n : 0 }))
      .map((x) => Object.assign(x, { d: x.rb - x.ra })).filter((x) => Math.max(x.a, x.b) >= o.min).sort((p, q) => q.d - p.d);
    return { unit, units, periods, a, b, mA, mB, rows, L };
  }
  U.topChange = function () {
    if (!st.ds.cols['标签情感']) return null;
    const r = changeCalc({ unit: null, a: null, b: null, level: defLevel(), sent: '负面', min: 3 });
    if (!r || !r.rows.length || r.rows[0].d < 0.005) return null;
    const x = r.rows[0];
    return `${esc(r.b)} 对比 ${esc(r.a)}，负面提及率上升最多的是「${esc(x.key)}」：${p1(x.ra)}% → <b>${p1(x.rb)}%</b>（+${p1(x.d)}pp）`;
  };
  U.register('change', function () {
    const ds = st.ds, v = $('v-change'), c = cfg.c, levels = U.lv();
    if (!levels.includes(c.level)) c.level = defLevel();
    const r = changeCalc(c);
    if (!r) { v.innerHTML = `<div class="panel"><div class="empty-t" style="font-size:15px">数据只有一个时间段</div><div class="hint">异动对比需要至少两个月、两个半月或两周的数据；本页不受顶部时间筛选影响。</div></div>`; return; }
    c.unit = r.unit; c.a = r.a; c.b = r.b;
    const { mA, mB, rows } = r, sent = c.sent;
    const goodUp = sent === '正面';
    const dir = (d) => (Math.abs(d) < 1e-9 ? '' : (d > 0) === goodUp ? 'good' : 'bad');
    const tone = (d) => (sent === '' ? '#191919' : dir(d) === 'bad' ? NEG : POS);
    const up = rows.filter((x) => x.d > 0).slice(0, 8), dn = rows.filter((x) => x.d < 0).sort((p, q) => p.d - q.d).slice(0, 7);
    const chartRows = up.concat(dn.reverse());
    const flagOf = (x) => (x.a === 0 && x.b > 0 ? ['new', '新出现'] : x.b === 0 ? ['', '本期未提及'] : Math.abs(x.d) >= 0.01 ? [dir(x.d) === 'bad' ? 'up' : 'dn', x.d > 0 ? '上升' : '下降'] : ['', '']);
    st.tables.change = { name: `异动-${r.a}vs${r.b}`.slice(0, 31), aoa: [[U.lvName(c.level), '上级标签', `${r.a} 消息数`, `${r.a} 提及率`, `${r.b} 消息数`, `${r.b} 提及率`, '变化(pp)', '标记']]
      .concat(rows.map((x) => [x.key, pathOf(c.level, x.raw), x.a, p1(x.ra) + '%', x.b, p1(x.rb) + '%', +(x.d * 100).toFixed(2), flagOf(x)[1]])) };
    const top = rows[0] && rows[0].d > 0 ? rows[0] : null;
    st.concl = `${esc(r.b)} 对比 ${esc(r.a)}：差评率 ${p1(mA.bad)}% → <b>${p1(mB.bad)}%</b>（${mB.bad >= mA.bad ? '+' : ''}${p1(mB.bad - mA.bad)}pp）` +
      (top ? `；${esc(sent || '')}提及率上升最多的是「${esc(top.key)}」（${p1(top.ra)}% → ${p1(top.rb)}%）` : '');
    const tile = (l, a, b, d) => `<div class="kpi"><div class="l">${l}</div><div class="n">${b}</div><div class="d">${esc(r.a)}：${a} ${d}</div></div>`;
    const kv = `<div class="kv2">
      ${tile('消息数', fmt(mA.n), fmt(mB.n), U.delta(mB.n, mA.n, 'rel', null) || '持平')}
      ${tile('好评率', p1(mA.good) + '%', p1(mB.good) + '%', U.delta(mB.good, mA.good, 'pp', true) || '持平')}
      ${tile('差评率', p1(mA.bad) + '%', p1(mB.bad) + '%', U.delta(mB.bad, mA.bad, 'pp', false) || '持平')}
      ${tile('净好评值', net(mA.net), net(mB.net), U.delta(mB.net, mA.net, 'pp', true) || '持平')}</div>`;
    // 哑铃图
    let chart = '<div class="hint">没有达到门槛的变化</div>';
    if (chartRows.length) {
      const W = 1100, rowH = 28, Lm = 230, Rm = 90, T = 26, H = T + chartRows.length * rowH + 8;
      const mx = Math.max(0.001, ...chartRows.map((x) => Math.max(x.ra, x.rb))) * 1.08, sx = (p) => Lm + (W - Lm - Rm) * p / mx;
      let g = '';
      const step = mx > 0.4 ? 0.1 : mx > 0.2 ? 0.05 : mx > 0.08 ? 0.02 : mx > 0.04 ? 0.01 : 0.005;
      for (let t = 0; t <= mx; t += step) g += `<line class="gl" x1="${sx(t)}" x2="${sx(t)}" y1="${T - 6}" y2="${H - 4}"/><text class="ax" x="${sx(t)}" y="${T - 12}" text-anchor="middle">${+(t * 100).toFixed(1)}%</text>`;
      chartRows.forEach((x, i) => {
        const y = T + i * rowH + rowH / 2, xa = sx(x.ra), xb = sx(x.rb), col = tone(x.d);
        if (i === up.length && up.length) g += `<line x1="0" x2="${W}" y1="${y - rowH / 2}" y2="${y - rowH / 2}" stroke="#e4e7ec"/>`;
        g += `<text class="lab" x="${Lm - 12}" y="${y + 4}" text-anchor="end">${esc(x.key.length > 16 ? x.key.slice(0, 15) + '…' : x.key)}</text>`;
        g += `<line x1="${xa}" x2="${xb}" y1="${y}" y2="${y}" stroke="${col}" stroke-width="2" opacity=".45"/>`;
        g += `<circle cx="${xa}" cy="${y}" r="5" fill="#fff" stroke="#9aa0a6" stroke-width="2"/><circle cx="${xb}" cy="${y}" r="6" fill="${col}" stroke="#fff" stroke-width="2"/>`;
        g += `<text class="ax" x="${W - 8}" y="${y + 4}" text-anchor="end" style="fill:#191919;font-weight:600">${ppTxt(x.d)}</text>`;
        g += `<rect class="hit" x="0" y="${y - rowH / 2}" width="${W}" height="${rowH}" data-tip="<b>${esc(x.key)}</b><br>${esc(r.a)}：${fmt(x.a)} 条 · ${p1(x.ra)}%<br>${esc(r.b)}：${fmt(x.b)} 条 · ${p1(x.rb)}%<br>变化 ${ppTxt(x.d)}"/>`;
      });
      const few = rows.length < 4 ? `<div class="callout" style="margin:0 0 10px">当前只有 ${rows.length} 个${esc(U.lvLabel(L))}，帕累托看不出集中度。试试切换到更细的层级${levels.filter((l) => l !== L).length ? '（右上角「' + esc(U.lvName(levels[levels.length - 1])) + '」）' : ''}，或放宽筛选。</div>` : '';
      chart = few + `<div class="legend" style="margin:0 0 4px"><span><i style="background:#fff;border:2px solid #9aa0a6;border-radius:50%"></i>基期 ${esc(r.a)}</span><span><i style="background:${sent ? NEG : '#191919'};border-radius:50%"></i>本期 ${esc(r.b)}${sent ? '（红 = 变差）' : ''}</span>${sent ? `<span><i style="background:${POS};border-radius:50%"></i>本期（蓝 = 变好）</span>` : ''}<span style="margin-left:auto">横轴 = 提及率（提到该标签的消息 / 当期消息数），不受声量大小影响</span></div>
        <svg class="ch" viewBox="0 0 ${W} ${H}">${g}</svg>`;
    }
    const unitName = { 月份: '按月', 半月: '按半月', 周: '按周' };
    const ctrls = `${seg('cU', r.units.map((u) => [u, unitName[u]]), r.unit)}<select id="cA">${opt(r.periods, r.a)}</select> → <select id="cB">${opt(r.periods, r.b)}</select>`;
    const ctrl2 = seg('cLv', levels.map((l) => [l, U.lvName(l)]), c.level) + seg('cS', [['负面', '负面'], ['正面', '正面'], ['', '全部']], sent) + `<select id="cMin">${opt([[3, '≥3 条'], [5, '≥5 条'], [10, '≥10 条'], [20, '≥20 条']], c.min)}</select>`;
    const shown = U.pageSlice('change', rows, 15);
    v.innerHTML = `<div class="panel">${head('', '对比周期', '本页不受顶部时间筛选影响，在这里选基期和本期', ctrls)}${kv}</div>
      <div class="panel">${head('', `变化最大的${esc(sent || '')}${esc(U.lvName(c.level))}`, `上升 Top ${up.length} · 下降 Top ${dn.length} · 两期中任一期 ≥ ${c.min} 条`, ctrl2)}${chart}</div>
      <div class="panel">${head('change', '全部变化', '按变化从上升到下降排序')}
      <table class="vt"><thead><tr><th>${esc(U.lvName(c.level))}</th><th>上级标签</th><th class="r">${esc(r.a)}</th><th class="r">提及率</th><th class="r">${esc(r.b)}</th><th class="r">提及率</th><th class="r">变化</th><th>标记</th></tr></thead><tbody>
      ${shown.map((x) => { const f = flagOf(x); return `<tr><td>${esc(x.key)}</td><td class="path">${esc(pathOf(c.level, x.raw))}</td><td class="r">${fmt(x.a)}</td><td class="r">${p1(x.ra)}%</td><td class="r">${fmt(x.b)}</td><td class="r">${p1(x.rb)}%</td>
        <td class="r" style="font-weight:600">${ppTxt(x.d)}</td><td>${f[1] ? `<span class="flag ${f[0]}">${f[1]}</span>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="8" class="hint">无数据</td></tr>'}
      </tbody></table>${U.pagerHtml('change', rows.length, 15)}</div>`;
    onSeg('cU', (x) => { c.unit = x; c.a = c.b = null; U.refresh(); });
    onSel('cA', (x) => { c.a = x; U.refresh(); });
    onSel('cB', (x) => { c.b = x; U.refresh(); });
    onSeg('cLv', (x) => { c.level = x; U.refresh(); });
    onSeg('cS', (x) => { c.sent = x; U.refresh(); });
    onSel('cMin', (x) => { c.min = +x; U.refresh(); });
    bindActs(v);
  });

  /* ===================== 安全事件 ===================== */
  function safetyCalc() {
    const ds = st.ds, c1 = ds.cols['产品维度一级'], se = ds.cols['标签情感'];
    if (!c1 || !se) return null;
    const sc = c1.index.get('安全'), nc = sentCode('负面');
    const idx = sc === undefined || nc === undefined ? new Int32Array(0) : pick(st.idx, (i) => c1.codes[i] === sc && se.codes[i] === nc);
    return { idx, ids: S.idsOf(ds, idx) };
  }
  U.safetySummary = function () {
    const sf = safetyCalc(); if (!sf || !sf.ids.size) return null;
    const tops = S.byDim(st.ds, sf.idx, '全局标签').filter((r) => r.raw).sort((a, b) => b.msg - a.msg).slice(0, 3).map((r) => `${esc(r.key)} ${r.msg}`).join('、');
    return `发现 <b>${sf.ids.size}</b> 条安全相关负面原声（${tops}），建议逐条核实`;
  };
  U.register('safety', function () {
    const ds = st.ds, v = $('v-safety'), sf = safetyCalc();
    const def = '口径：标签树「产品维度一级 = 安全」且情感为负面，包括过敏、划伤、听力损伤、头疼头晕、漏电、漏液、冒烟、起火、爆炸、鼓包等。';
    if (!sf) { v.innerHTML = `<div class="panel hint">需要产品维度标签树才能识别安全事件。${def}</div>`; return; }
    if (!sf.ids.size) {
      st.concl = '当前筛选范围内没有安全相关的负面原声';
      v.innerHTML = `<div class="panel"><div class="tile1"><div class="t1-k">安全相关负面原声</div><div class="t1-v">0</div><div class="t1-d">${def}</div></div></div>`; return;
    }
    const tagRows = S.byDim(ds, sf.idx, '全局标签').filter((r) => r.raw).sort((a, b) => b.msg - a.msg);
    const modelRows = has('型号') ? S.byDim(ds, sf.idx, '型号').filter((r) => r.raw) : [];
    const tagSet = new Set(tagRows.map((r) => r.raw));
    const all = pick(st.idx, (i) => sf.ids.has(ds.id.codes[i]));
    const list = U.detailData(all).sort((a, b) => (ds.inter[b.id] || 0) - (ds.inter[a.id] || 0) || String(b.r['发布时间']).localeCompare(String(a.r['发布时间'])));
    let hiN = 0;
    if (ds.hasInter) {
      const vals = S.idsOf(ds, st.idx); const arr = []; vals.forEach((id) => arr.push(ds.inter[id])); arr.sort((a, b) => a - b);
      const thr = Math.max(1, arr[Math.floor(arr.length * 0.9)] || 0); sf.ids.forEach((id) => { if (ds.inter[id] >= thr) hiN++; });
    }
    const own = ownOf(sf.idx), ownN = [...own.values()].filter((x) => x === '本品').length;
    st.concl = `共 <b>${sf.ids.size}</b> 条安全相关负面原声，最多的是「${esc(tagRows[0].key)}」（${tagRows[0].msg} 条）${modelRows.length ? `，涉及 ${modelRows.length} 个型号（本品 ${ownN} 个）` : ''}`;
    st.tables.safety = { name: '安全事件原声', aoa: U.detailTable(list) };
    const tiles = [['安全相关负面原声', fmt(sf.ids.size), `占全部消息 ${pct(sf.ids.size, st.m.n)}`], ['安全问题类型', tagRows.length, tagRows.slice(0, 2).map((r) => r.key).join('、')],
      ['涉及型号', modelRows.length || '-', ownN ? `其中本品 ${ownN} 个` : '本品无'], ['高互动帖', ds.hasInter ? hiN : '-', ds.hasInter ? '互动量前 10%' : '数据无互动量']];
    v.innerHTML = `<div class="stats3">${tiles.map(([l, n, d]) => `<div class="kpi"><div class="l">${l}</div><div class="n" ${l === '安全相关负面原声' ? 'style="color:var(--neg)"' : ''}>${n}</div><div class="d">${esc(String(d))}</div></div>`).join('')}</div>
      <div class="g2">${U.barPanel('sf_tag', '安全问题分布', '全局标签', tagRows, 10)}${modelRows.length ? U.barPanel('sf_model', '涉及型号', '型号', modelRows, 10) : '<div></div>'}</div>
      <div class="panel">${head('safety', '安全原声', '按互动量从高到低 · 红框 = 安全标签 · 原帖删除也能看到全文')}${U.voiceList(list, 'safety', 10, { mark: (t) => tagSet.has(t) })}<div class="note">${def}</div></div>`;
    U.bindVoices(v, list, 'safety', 10);
    bindActs(v); bindDrill(v);
  });

  /* ===================== 产品线对比 ===================== */
  U.register('line', function () {
    const ds = st.ds, v = $('v-line'), c = cfg.l;
    if (!has('型号') || !has('三级品类')) { v.innerHTML = '<div class="panel hint">需要「三级品类」和「型号」两列</div>'; return; }
    const omit = ['三级品类', '型号', '品牌', '本竞品'], base = U.baseIdx(omit);
    const cats = S.msgBy(ds, base, '三级品类').filter((r) => r.raw).sort((a, b) => b.n - a.n);
    if (!cats.length) { v.innerHTML = '<div class="panel hint">筛选范围内没有品类</div>'; return; }
    const fc = st.filters['三级品类'];
    if (!cats.some((r) => r.raw === c.cat)) c.cat = fc && fc.size === 1 && cats.some((r) => r.raw === [...fc][0]) ? [...fc][0] : cats[0].raw;
    const cc = ds.cols['三级品类'], code = cc.index.get(c.cat);
    const idxC = pick(base, (i) => cc.codes[i] === code);
    const all = S.msgTotals(ds, idxC), own = ownOf(idxC);
    const allModels = S.msgBy(ds, idxC, '型号').filter((r) => r.raw);
    const models = allModels.filter((r) => r.n >= c.min).sort((a, b) => b.net - a.net);
    const sides = new Map(S.msgBy(ds, idxC, '本竞品').map((r) => [r.raw, r]));
    // 上期（只选了一个月份时）
    const pv = U.prevPeriod(); let prev = null;
    if (pv) {
      const pidx = sub({ 月份: new Set([pv.prev]) }, omit);
      prev = new Map(S.msgBy(ds, pick(pidx, (i) => cc.codes[i] === code), '型号').filter((r) => r.raw && r.n >= Math.max(5, c.min / 2)).map((r) => [r.raw, r]));
    }
    const vals = models.map((r) => r.net).concat([all.net], prev ? [...prev.values()].map((r) => r.net) : []);
    const lo = Math.min(0, Math.floor(Math.min(...vals) * 5) / 5), hi = Math.max(0.2, Math.ceil(Math.max(...vals) * 5) / 5);
    const pos = (x) => ((x - lo) / (hi - lo)) * 100;
    const ownTag = (m) => own.get(m) === '本品';
    const sideTxt = (k) => { const r = sides.get(k); return r ? `${net(r.net)}（N=${fmt(r.n)}）` : '-'; };
    const best = models[0], worst = models[models.length - 1];
    st.concl = `「${esc(c.cat)}」：品类整体净好评值 <b>${net(all.net)}</b>，本品 ${sideTxt('本品')}，竞品 ${sideTxt('竞品')}` +
      (models.length > 1 ? `；最高「${esc(best.key)}」${net(best.net)}，最低「${esc(worst.key)}」${net(worst.net)}` : '');
    st.tables.line = { name: `产品线-${c.cat}`.slice(0, 31), aoa: [['型号', '本竞品', '消息数', '好评率', '差评率', '净好评值'].concat(prev ? ['上期净好评值', '变化'] : [])]
      .concat(allModels.sort((a, b) => b.net - a.net).map((r) => { const p = prev && prev.get(r.raw); return [r.key, own.get(r.raw) || '', r.n, p1(r.good) + '%', p1(r.bad) + '%', net(r.net)].concat(prev ? [p ? net(p.net) : '', p ? net(r.net) - net(p.net) : ''] : []); })) };
    const shown = U.pageSlice('line', models, 15);
    const ticks = []; for (let t = Math.ceil(lo * 5) / 5; t <= hi + 1e-9; t += 0.2) ticks.push(+t.toFixed(1));
    const row = (r) => {
      const o = ownTag(r.raw), p = prev && prev.get(r.raw), x0 = pos(0), x1 = pos(r.net);
      return `<div class="nl-r" data-tip="<b>${esc(r.key)}</b>（${o ? '本品' : '竞品'}）<br>消息数 ${fmt(r.n)}<br>好评率 ${p1(r.good)}% · 差评率 ${p1(r.bad)}%<br>净好评值 ${net(r.net)}${p ? `<br>上期 ${net(p.net)}` : ''}">
        <span class="nl-k" data-f="型号" data-v="${esc(r.raw)}">${esc(r.key)}${o ? '<em class="own">本品</em>' : ''}</span>
        <span class="nl-t"><i class="z" style="left:${x0}%"></i><i class="ref" style="left:${pos(all.net)}%"></i>
          <i class="bar" style="left:${Math.min(x0, x1)}%;width:${Math.abs(x1 - x0)}%;background:${o ? POS : GRAY};border-radius:${r.net >= 0 ? '0 4px 4px 0' : '4px 0 0 4px'}"></i>
          ${p ? `<i class="pv" style="left:${pos(p.net)}%"></i>` : ''}</span>
        <span><b>${net(r.net)}</b></span><span>${p1(r.good)}%</span><span>${p1(r.bad)}%</span><span>${fmt(r.n)}</span><span>${p ? U.delta(r.net, p.net, 'pp', true).replace('pp', '') : '<span class="muted">-</span>'}</span></div>`;
    };
    const ctrls = `<select id="lCat">${opt(cats.map((r) => [r.raw, `${r.key}（${fmt(r.n)}）`]), c.cat)}</select><select id="lMin">${opt(mins, c.min)}</select>`;
    v.innerHTML = `<div class="panel">${head('line', '净好评值对比', `${models.length} / ${allModels.length} 款型号达到样本门槛`, ctrls)}
      <div class="legend" style="margin:0 0 8px"><span><i style="background:${POS}"></i>本品</span><span><i style="background:${GRAY}"></i>竞品</span><span><i style="background:none;border-left:2px dashed #191919;width:2px;border-radius:0"></i>品类整体 ${net(all.net)}</span>${prev ? `<span><i style="background:#fff;border:1.5px solid #191919;width:5px;border-radius:2px"></i>上期（${esc(pv.prev)}）</span>` : ''}</div>
      <div class="nl-h"><span>型号</span><span></span><span>净好评值</span><span>好评率</span><span>差评率</span><span>消息数</span><span>${prev ? '较上期' : '环比'}</span></div>
      ${shown.map(row).join('') || '<div class="hint">没有达到样本门槛的型号，调低门槛试试</div>'}
      <div class="nl-h" style="border:0;padding-top:4px"><span></span><span class="nl-axis">${ticks.map((t) => `<span style="left:${pos(t)}%">${Math.round(t * 100)}</span>`).join('')}</span><span></span><span></span><span></span><span></span><span></span></div>
      ${U.pagerHtml('line', models.length, 15)}<div class="note">净好评值 = 好评率 − 差评率（消息级，×100）。本页不受品类、型号、品牌、本竞品筛选影响，用右上角选择品类。${prev ? '' : '在顶部筛选只选一个月份，可显示上期对比。'}</div></div>`;
    onSel('lCat', (x) => { c.cat = x; U.refresh(); });
    onSel('lMin', (x) => { c.min = +x; U.refresh(); });
    bindActs(v); bindDrill(v);
  });

  /* ===================== 情感对比 ===================== */
  U.register('senti', function () {
    const ds = st.ds, v = $('v-senti'), c = cfg.s;
    const dims = ['型号', '品牌', '三级品类', '二级品类', '平台', '国家', '本竞品', '价格带', '购买渠道', '月份', '周'].filter((d) => nDict(d) >= 2);
    if (!dims.length) { v.innerHTML = '<div class="panel hint">没有可对比的维度</div>'; return; }
    if (!dims.includes(c.dim)) c.dim = dims[0];
    const time = ['月份', '周'].includes(c.dim);
    let rows = S.msgBy(ds, st.idx, c.dim).filter((r) => r.raw && r.n >= c.min);
    const key = { bad: (r) => -r.bad, good: (r) => -r.good, net: (r) => -r.net, n: (r) => -r.n }[c.sort];
    rows.sort(time ? (a, b) => a.raw.localeCompare(b.raw) : (a, b) => key(a) - key(b) || b.n - a.n);
    st.tables.senti = { name: `情感对比-${c.dim}`, aoa: [[c.dim, '消息数', '好评（正面消息）', '中性/混合', '差评（负面消息）', '好评率', '差评率', '净好评值']]
      .concat(rows.map((r) => [r.key, r.n, r.pos, r.n - r.pos - r.neg, r.neg, p1(r.good) + '%', p1(r.bad) + '%', net(r.net)])) };
    if (rows.length > 1) {
      const wb = rows.slice().sort((a, b) => b.bad - a.bad)[0], bg = rows.slice().sort((a, b) => b.good - a.good)[0];
      st.concl = `按${esc(c.dim)}（N ≥ ${c.min}）：` + (wb.bad > 0 ? `差评率最高「${esc(wb.key)}」<b>${p1(wb.bad)}%</b>，` : '各项都没有差评消息，') + `好评率最高「${esc(bg.key)}」<b>${p1(bg.good)}%</b>`;
    }
    const shown = U.pageSlice('senti', rows, 15);
    const bar = (r) => {
      const nh = (1 - r.good - r.bad) / 2;
      const seg2 = (l, w, bg, rad, extra = '') => (w > 0 ? `<i style="left:${l}%;width:${w}%;background:${bg};border-radius:${rad};${extra}"></i>` : '');
      return seg2(50 - (nh + r.bad) * 50, r.bad * 50, NEG, '4px 0 0 4px', 'border-right:2px solid #fff') + seg2(50 - nh * 50, nh * 50, '#c9ccd1', '0') +
        seg2(50, nh * 50, '#c9ccd1', '0') + seg2(50 + nh * 50, r.good * 50, POS, '0 4px 4px 0', 'border-left:2px solid #fff') + '<span class="mid"></span>';
    };
    const ctrls = `<select id="sDim">${opt(dims, c.dim)}</select>${time ? '' : `<select id="sSort">${opt([['bad', '按差评率'], ['good', '按好评率'], ['net', '按净好评值'], ['n', '按声量']], c.sort)}</select>`}<select id="sMin">${opt(mins, c.min)}</select>`;
    v.innerHTML = `<div class="panel">${head('senti', '好评 / 差评构成', `消息级口径（${esc(ds.msgSentSrc)}）· 以中性为中线：左边差评、右边好评 · 共 ${rows.length} 项`, ctrls)}
      <div class="legend" style="margin:0 0 8px"><span><i style="background:${NEG}"></i>差评（负面消息）</span><span><i style="background:#c9ccd1"></i>中性 / 混合</span><span><i style="background:${POS}"></i>好评（正面消息）</span></div>
      <div class="dvs-h"><span>${esc(c.dim)}</span><span class="r">差评率</span><span style="text-align:center">← 差评 · 好评 →</span><span>好评率</span><span class="r">消息数</span><span class="r">净好评值</span></div>
      ${shown.map((r) => `<div class="dvs-r" data-tip="<b>${esc(r.key)}</b><br>消息数 ${fmt(r.n)}<br>好评 ${fmt(r.pos)}（${p1(r.good)}%）<br>中性/混合 ${fmt(r.n - r.pos - r.neg)}<br>差评 ${fmt(r.neg)}（${p1(r.bad)}%）">
        <span class="k" data-f="${esc(c.dim)}" data-v="${esc(r.raw)}">${esc(r.key)}</span><span class="nv">${p1(r.bad)}%</span><span class="dvs-t">${bar(r)}</span><span class="pv2">${p1(r.good)}%</span><span class="r">${fmt(r.n)}</span><span class="r"><b>${net(r.net)}</b></span></div>`).join('') || '<div class="hint">没有达到样本门槛的项</div>'}
      ${U.pagerHtml('senti', rows.length, 15)}</div>`;
    onSel('sDim', (x) => { c.dim = x; U.refresh(); });
    onSel('sSort', (x) => { c.sort = x; U.refresh(); });
    onSel('sMin', (x) => { c.min = +x; U.refresh(); });
    bindActs(v); bindDrill(v);
  });

  /* ===================== 人群画像 ===================== */
  U.register('persona', function () {
    const ds = st.ds, v = $('v-persona'), c = cfg.pp;
    const t1 = ds.cols['场景一级'], t3 = ds.cols['场景三级'], gl = ds.cols['全局标签'];
    const empty = (t) => { v.innerHTML = `<div class="panel"><div class="empty-t" style="font-size:15px">${t}</div><div class="hint">人群画像来自场景标签树里的「人群画像」类标签（用户身份、购买对象、购买目的、生命周期），全局标签型数据才有。</div></div>`; };
    if (!t1 || !t3 || !gl || !t1.index.has('人群画像')) return empty('当前数据没有人群标签');
    const pc = t1.index.get('人群画像'), pRows = pick(st.idx, (i) => t1.codes[i] === pc);
    if (!pRows.length) return empty('当前筛选范围内没有人群标签');
    const groups = S.msgBy(ds, pRows, '场景三级').filter((r) => r.raw).sort((a, b) => b.n - a.n);
    if (!groups.some((g) => g.raw === c.group)) c.group = (groups.find((g) => g.raw === '用户身份' && g.n >= 10) || groups[0]).raw;
    const gc = t3.index.get(c.group), gRows = pick(pRows, (i) => t3.codes[i] === gc);
    const personas = S.msgBy(ds, gRows, '全局标签').filter((r) => r.raw).sort((a, b) => b.n - a.n);
    const nId = ds.id.dict.length, N = st.m.n || 1;
    // 帖子 → 人群
    const pid = new Map();
    for (let k = 0; k < gRows.length; k++) { const i = gRows[k], id = ds.id.codes[i]; let s = pid.get(id); if (!s) pid.set(id, (s = new Set())); s.add(gl.codes[i]); }
    // 每个人群最突出的痛点（负面产品标签，按提升度）
    const L2 = ['产品维度二级', '产品力二级'].find(has) || '全局标签', lc = ds.cols[L2], se = ds.cols['标签情感'], negC = sentCode('负面'), nL = lc.dict.length;
    const issueN = new Map(), pi = new Map(), s1 = new Set(), s2 = new Set();
    if (se && negC !== undefined) for (let k = 0; k < st.idx.length; k++) {
      const i = st.idx[k]; if (se.codes[i] !== negC) continue;
      const l = lc.codes[i]; if (!lc.dict[l]) continue;
      const id = ds.id.codes[i], k1 = l * nId + id;
      if (!s1.has(k1)) { s1.add(k1); issueN.set(l, (issueN.get(l) || 0) + 1); }
      const ps = pid.get(id); if (!ps) continue;
      for (const p of ps) { const k2 = (p * nL + l) * nId + id; if (s2.has(k2)) continue; s2.add(k2); const kk = p * nL + l; pi.set(kk, (pi.get(kk) || 0) + 1); }
    }
    const pn = new Map(personas.map((r) => [gl.index.get(r.raw), r]));
    pi.forEach((cnt, kk) => {
      const p = Math.floor(kk / nL), l = kk - p * nL, r = pn.get(p); if (!r || cnt < 2) return;
      const rate = cnt / r.n, lift = rate / ((issueN.get(l) || 1) / N);
      if (!r.pain || cnt > r.pain.cnt || (cnt === r.pain.cnt && lift > r.pain.lift)) r.pain = { key: lc.dict[l], cnt, rate, lift };
    });
    st.tables.persona = { name: `人群画像-${c.group}`, aoa: [['人群', '提及消息', '占全部消息', '好评率', '差评率', '净好评值', `最常提到的负面（${L2}）`, '提及率', '提升度']]
      .concat(personas.map((r) => [r.key, r.n, pct(r.n, N), p1(r.good) + '%', p1(r.bad) + '%', net(r.net), r.pain ? r.pain.key : '', r.pain ? p1(r.pain.rate) + '%' : '', r.pain ? +r.pain.lift.toFixed(2) : ''])) };
    const big = personas.filter((r) => r.n >= 10), low = big.slice().sort((a, b) => a.net - b.net)[0];
    st.concl = `「${esc(c.group)}」里提及最多的是「${esc(personas[0].key)}」（${fmt(personas[0].n)} 条，占全部 ${pct(personas[0].n, N)}）` +
      (low && big.length > 1 ? (low.raw === personas[0].raw ? `，也是净好评值最低的人群（${net(low.net)}）` : `；净好评值最低的是「${esc(low.key)}」（${net(low.net)}，N=${low.n}）`) : '');
    // 生命周期：转入 / 流失
    let callout = '';
    const lcRows = t3.index.has('生命周期') ? pick(pRows, (i) => t3.codes[i] === t3.index.get('生命周期')) : new Int32Array(0);
    if (lcRows.length) {
      const idsOf = (tag) => { const tc = gl.index.get(tag); return tc === undefined ? new Set() : S.idsOf(ds, pick(lcRows, (i) => gl.codes[i] === tc)); };
      const out = idsOf('转用竞品用户'), inn = idsOf('竞品转入用户'), parts = [];
      if (out.size) parts.push(`<b>流失信号</b>：${out.size} 条提到转用竞品，主要不满：${topFor(out, '全局标签', '负面', 3).map((x) => `${esc(x.key)}（${x.n}）`).join('、') || '原声未打负面标签'} <button class="link go" data-ids="out">看原声 ›</button>`);
      if (inn.size) parts.push(`<b>转入</b>：${inn.size} 条提到从竞品转来，主要认可：${topFor(inn, '全局标签', '正面', 3).map((x) => `${esc(x.key)}（${x.n}）`).join('、') || '原声未打正面标签'} <button class="link go" data-ids="in">看原声 ›</button>`);
      if (parts.length) callout = `<div class="callout">${parts.join('<br>')}</div>`;
      cache.lc = { out, inn };
    }
    // 人群 × 型号
    let heat = '';
    const mc = ds.cols['型号'];
    if (has('型号')) {
      const pm = new Map(), seen = new Set(), mN = new Map();
      for (let k = 0; k < st.idx.length; k++) {
        const i = st.idx[k], id = ds.id.codes[i], ps = pid.get(id); if (!ps) continue;
        const m = mc.codes[i]; if (!mc.dict[m]) continue;
        for (const p of ps) { const key = (p * mc.dict.length + m) * nId + id; if (seen.has(key)) continue; seen.add(key); const kk = p * mc.dict.length + m; pm.set(kk, (pm.get(kk) || 0) + 1); }
        const k3 = -1 - (m * nId + id); if (!seen.has(k3)) { seen.add(k3); mN.set(m, (mN.get(m) || 0) + 1); }
      }
      const topM = [...mN].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([m]) => m), ownM = ownOf(st.idx);
      const rowsP = personas.slice(0, 12);
      const cell = (p, m) => pm.get(gl.index.get(p.raw) * mc.dict.length + m) || 0;
      let mx = 0; rowsP.forEach((p) => topM.forEach((m) => (mx = Math.max(mx, cell(p, m) / p.n))));
      const ramp = ['#f4f8fe', '#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac'];
      const color = (x) => { if (!x) return ''; const j = Math.min(ramp.length - 1, Math.ceil(x / (mx || 1) * (ramp.length - 1))); return `background:${ramp[j]};color:${j >= 4 ? '#fff' : 'var(--text)'}`; };
      st.tables.persona_m = { name: '人群x型号', aoa: [['人群 \\ 型号（行占比）'].concat(topM.map((m) => mc.dict[m]))].concat(rowsP.map((p) => [p.key].concat(topM.map((m) => pct(cell(p, m), p.n))))) };
      heat = topM.length ? `<div class="panel">${head('persona_m', '人群 × 型号', '行占比 = 该人群原声中提到该型号的比例 · 点击格子看原声')}
        <div class="xwrap"><table class="xt pp"><thead><tr><th class="rh">人群 \\ 型号</th>${topM.map((m) => `<th title="${esc(mc.dict[m])}">${esc(ownM.get(mc.dict[m]) === '本品' ? mc.dict[m].replace(/^[^/]+\//, '') : mc.dict[m])}</th>`).join('')}</tr></thead>
        <tbody>${rowsP.map((p) => `<tr><td class="rh">${esc(p.key)} <em class="muted">${p.n}</em></td>${topM.map((m) => { const n = cell(p, m), x = n / p.n; return `<td style="${color(x)}" data-p="${esc(p.raw)}" data-m="${esc(mc.dict[m])}" data-tip="${esc(p.key)} × ${esc(mc.dict[m])}<br>${n} 条 · 占该人群 ${pct(n, p.n)}">${n ? p1(x) + '%' : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div></div>` : '';
    }
    const shown = U.pageSlice('persona', personas, 12), maxN = Math.max(1, ...personas.map((r) => r.n));
    v.innerHTML = `${callout}<div class="panel">${head('persona', '人群分布与口碑', `提及率按消息数（Id 去重）· 痛点 = 该人群最常提到的负面${esc(U.lvName(L2))}，提升度 = 该人群提及率 / 整体提及率`, `<select id="ppG">${opt(groups.map((g) => [g.raw, `${g.key}（${fmt(g.n)}）`]), c.group)}</select>`)}
      <table class="vt"><thead><tr><th>人群</th><th class="r">提及消息</th><th class="r">好评率</th><th class="r">差评率</th><th class="r">净好评值</th><th>最常提到的负面</th><th></th></tr></thead><tbody>
      ${shown.map((r) => `<tr><td>${esc(r.key)}</td><td class="r"><div class="minibar" style="justify-content:flex-end"><div class="track" style="width:${r.n / maxN * 80}px;flex:none;min-width:0"><div class="seg-f f-acc" style="flex:1"></div></div>${fmt(r.n)}</div></td>
        <td class="r">${p1(r.good)}%</td><td class="r">${p1(r.bad)}%</td><td class="r"><b>${net(r.net)}</b></td>
        <td>${r.pain ? `${esc(r.pain.key)} <span class="muted">${p1(r.pain.rate)}% · ×${r.pain.lift.toFixed(1)}</span>` : '<span class="muted">-</span>'}</td><td><button class="act-btn" data-pp="${esc(r.raw)}">看原声</button></td></tr>`).join('')}
      </tbody></table>${U.pagerHtml('persona', personas.length, 12)}</div>${heat}`;
    const idsFor = (raw) => { const code = gl.index.get(raw); return S.idsOf(ds, pick(gRows, (i) => gl.codes[i] === code)); };
    v.querySelectorAll('[data-pp]').forEach((el) => (el.onclick = () => U.setIdFilter(idsFor(el.dataset.pp), `人群：${el.dataset.pp}`)));
    v.querySelectorAll('td[data-p]').forEach((el) => (el.onclick = () => {
      const ids = idsFor(el.dataset.p), mcode = mc.index.get(el.dataset.m), out = new Set();
      for (let k = 0; k < st.idx.length; k++) { const i = st.idx[k], id = ds.id.codes[i]; if (mc.codes[i] === mcode && ids.has(id)) out.add(id); }
      U.setIdFilter(out, `${el.dataset.p} × ${el.dataset.m}`);
    }));
    v.querySelectorAll('[data-ids]').forEach((el) => (el.onclick = () => U.setIdFilter(el.dataset.ids === 'out' ? cache.lc.out : cache.lc.inn, el.dataset.ids === 'out' ? '转用竞品用户' : '竞品转入用户')));
    onSel('ppG', (x) => { c.group = x; U.refresh(); });
    bindActs(v);
  });

  /* ===================== 标签关联 ===================== */
  // 情感色：图谱底色是蓝色，正面改用青绿，和负面红、中性灰区分开
  const SENT_COL = { 正面: '#00b894', 负面: NEG, 中性: '#9aa0a6' };
  const textW = (t) => [...t].reduce((a, ch) => a + (/[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? 12 : 6.8), 0);
  // 关联词图谱：中心 = 锚点；离中心越近 = 同现越多（相关性强）；圆点大小 = 该标签整体提及量（热度）；颜色 = 情感
  function bubbleMap(anchor, nA, items) {
    const W = 1100, H = 540, cx = W / 2, cy = H / 2, R0 = 66, rMin = R0 + 52, rMax = cx - 56, ymax = cy - 22;
    const maxN = Math.max(1, ...items.map((r) => r.n)), maxAll = Math.max(1, ...items.map((r) => r.nAll));
    const P = items.map((r, i) => {
      const rad = rMin + Math.pow(1 - r.n / maxN, 0.8) * (rMax - rMin), th = i * 2.39996323 + 0.4;
      const lab = r.key.length > 12 ? r.key.slice(0, 11) + '…' : r.key, sz = 3.5 + 8.5 * Math.sqrt(r.nAll / maxAll);
      const p = { r, rad, x: cx + rad * Math.cos(th), y: cy + rad * Math.sin(th), s: sz, lab, hw: Math.max(textW(lab) / 2, sz) + 4 };
      if (Math.abs(p.y - cy) > ymax) { const sy = Math.sign(p.y - cy), sx = Math.sign(p.x - cx) || 1; p.y = cy + sy * ymax; p.x = cx + sx * Math.sqrt(Math.max(0, rad * rad - ymax * ymax)); }
      return p;
    });
    // 坐标轴文字（强 · 相关性 · 弱），作为固定障碍
    const axis = [], ax = (x, t) => axis.push({ x, t, hw: textW(t) / 2 + 8 });
    [-1, 1].forEach((sd) => { ax(cx + sd * (R0 + 34), '强'); ax(cx + sd * (rMin + rMax) / 2, '相关性'); ax(cx + sd * (rMax + 18), '弱'); });
    const box = (p) => [p.x - p.hw, p.y - p.s - 3, p.x + p.hw, p.y + p.s + 17];
    for (let it = 0; it < 500; it++) {
      let moved = false;
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
        const A = box(P[i]), B = box(P[j]), ox = Math.min(A[2], B[2]) - Math.max(A[0], B[0]), oy = Math.min(A[3], B[3]) - Math.max(A[1], B[1]);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox < oy) { const d = ox / 2 + 0.5, sg = Math.sign(P[j].x - P[i].x) || 1; P[i].x -= d * sg; P[j].x += d * sg; }
        else { const d = oy / 2 + 0.5, sg = Math.sign(P[j].y - P[i].y) || 1; P[i].y -= d * sg; P[j].y += d * sg; }
      }
      for (const p of P) {
        for (const a of axis) { // 避开坐标轴文字
          const A = box(p), ox = Math.min(A[2], a.x + a.hw) - Math.max(A[0], a.x - a.hw), oy = Math.min(A[3], cy + 9) - Math.max(A[1], cy - 9);
          if (ox > 0 && oy > 0) { moved = true; p.y += (p.y + 7 >= cy ? 1 : -1) * (oy + 1); }
        }
        let dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy) || 1;
        const lo = Math.max(R0 + 18 + p.s, p.rad - 34), hi = p.rad + 34;
        if (d < lo || d > hi) { const k = (d < lo ? lo : hi) / d; p.x = cx + dx * k; p.y = cy + dy * k; }
        p.y = Math.max(cy - ymax, Math.min(cy + ymax - 12, p.y)); p.x = Math.max(p.hw + 6, Math.min(W - p.hw - 6, p.x));
      }
      if (!moved && it > 20) break;
    }
    let g = `<defs><clipPath id="tnClip"><rect x="0" y="0" width="${W}" height="${H}" rx="16"/></clipPath>
      <filter id="tnGlow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="4" stdDeviation="8" flood-color="#257de0" flood-opacity=".35"/></filter></defs>
      <g clip-path="url(#tnClip)"><circle cx="${cx}" cy="${cy}" r="${cx - 8}" fill="#f4f8fe"/><circle cx="${cx}" cy="${cy}" r="${(rMin + rMax) / 2 + 40}" fill="#ecf3fd"/><circle cx="${cx}" cy="${cy}" r="${rMin + 90}" fill="#e3edfc"/></g>`;
    // 坐标轴：虚线 + 强 / 相关性 / 弱
    [-1, 1].forEach((sd) => {
      const pts = axis.filter((a) => Math.sign(a.x - cx) === sd).sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx));
      let from = cx + sd * (R0 + 8);
      pts.forEach((a) => { const to = a.x - sd * a.hw; g += `<line x1="${from}" x2="${to}" y1="${cy}" y2="${cy}" stroke="#b7cdf2" stroke-dasharray="3 4"/>`; from = a.x + sd * a.hw; g += `<text x="${a.x}" y="${cy + 4}" text-anchor="middle" style="font-size:12px;fill:#6b9ae8">${a.t}</text>`; });
    });
    // 中心
    const nm = anchor.length > 6 ? [anchor.slice(0, Math.ceil(anchor.length / 2)), anchor.slice(Math.ceil(anchor.length / 2))] : [anchor];
    g += `<circle cx="${cx}" cy="${cy}" r="${R0}" fill="#257de0" filter="url(#tnGlow)"/>`;
    nm.forEach((t, i) => (g += `<text x="${cx}" y="${cy - (nm.length - 1) * 9 + i * 18 - 2}" text-anchor="middle" style="font-size:${nm.length > 1 ? 14 : 16}px;font-weight:700;fill:#fff">${esc(t)}</text>`));
    g += `<text x="${cx}" y="${cy + (nm.length > 1 ? 30 : 20)}" text-anchor="middle" style="font-size:11.5px;fill:#fff;opacity:.85">${fmt(nA)} 条</text>`;
    // 标签点
    P.forEach((p) => {
      const r = p.r;
      g += `<g class="tn-n" data-a="${esc(r.raw)}" data-tip="<b>${esc(r.key)}</b><br>同现 ${fmt(r.n)} 条 · 占 ${p1(r.rate)}%<br>整体提及 ${fmt(r.nAll)} 条 · 提升度 ×${r.lift.toFixed(1)}<br><i>点击：以它为中心</i>">
        <rect x="${p.x - p.hw}" y="${p.y - p.s - 3}" width="${p.hw * 2}" height="${p.s * 2 + 20}" fill="transparent"/>
        <circle cx="${p.x}" cy="${p.y}" r="${p.s}" fill="${SENT_COL[r.sent] || SENT_COL.中性}" stroke="#fff" stroke-width="1.5"/>
        <text x="${p.x}" y="${p.y + p.s + 14}" text-anchor="middle" class="tn-lab">${esc(p.lab)}</text></g>`;
    });
    return `<svg class="ch tn-svg" viewBox="0 0 ${W} ${H}">${g}</svg>`;
  }
  U.register('tagnet', function () {
    const ds = st.ds, v = $('v-tagnet'), c = cfg.n, levels = U.lv();
    if (!levels.includes(c.level)) c.level = levels.includes('全局标签') ? '全局标签' : levels[levels.length - 1];
    const L = c.level, lc = ds.cols[L], se = ds.cols['标签情感'], nId = ds.id.dict.length, N = st.m.n || 1;
    const all = S.byDim(ds, st.idx, L).filter((r) => r.raw).sort((a, b) => b.msg - a.msg);
    if (!all.length) { v.innerHTML = '<div class="panel hint">当前筛选范围内没有标签</div>'; return; }
    if (!all.some((r) => r.raw === c.anchor)) {
      const negC = sentCode('负面');
      const neg = se && negC !== undefined ? S.byDim(ds, pick(st.idx, (i) => se.codes[i] === negC), L).filter((r) => r.raw).sort((a, b) => b.msg - a.msg) : [];
      c.anchor = (neg[0] || all[0]).raw;
    }
    const ac = lc.index.get(c.anchor);
    // 提到锚点标签的帖子
    const inA = new Uint8Array(nId); let nA = 0;
    for (let k = 0; k < st.idx.length; k++) { const i = st.idx[k]; if (lc.codes[i] === ac) { const id = ds.id.codes[i]; if (!inA[id]) { inA[id] = 1; nA++; } } }
    // 这些帖子里的其他标签
    const sc = c.sent ? sentCode(c.sent) : null, cnt = new Map(), seen = new Set(), perId = new Map();
    for (let k = 0; k < st.idx.length; k++) {
      const i = st.idx[k], id = ds.id.codes[i]; if (!inA[id]) continue;
      const l = lc.codes[i]; if (l === ac || !lc.dict[l]) continue;
      if (c.sent && (!se || se.codes[i] !== sc)) continue;
      let o = cnt.get(l); if (!o) cnt.set(l, (o = { n: 0, pos: 0, neg: 0, neu: 0 }));
      const sv = se ? se.dict[se.codes[i]] : ''; if (sv === '正面') o.pos++; else if (sv === '负面') o.neg++; else o.neu++;
      const key = l * nId + id; if (seen.has(key)) continue; seen.add(key); o.n++;
      let arr = perId.get(id); if (!arr) perId.set(id, (arr = [])); arr.push(l);
    }
    const base = new Map(all.map((r) => [lc.index.get(r.raw), r.msg]));
    const sentOf = (l, o) => {
      if (L === '全局标签' && App.tagSent) { const t = App.tagSent(lc.dict[l]); if (t) return t; }
      return o.neg > o.pos && o.neg >= o.neu ? '负面' : o.pos > o.neg && o.pos >= o.neu ? '正面' : '中性';
    };
    let rows = [...cnt].map(([l, o]) => {
      const nAll = base.get(l) || o.n, rate = o.n / nA, lift = rate / (nAll / N);
      return { l, raw: lc.dict[l], key: lc.dict[l], n: o.n, rate, lift, nAll, ex: o.n - nA * (nAll / N), sent: sentOf(l, o), path: pathOf(L, lc.dict[l]) };
    }).filter((r) => r.n >= c.min);
    rows.sort(c.sort === 'lift' ? (a, b) => b.lift - a.lift || b.n - a.n : (a, b) => b.n - a.n || b.lift - a.lift);
    const aSent = L === '全局标签' && App.tagSent ? App.tagSent(c.anchor) : '';
    st.tables.tagnet = { name: `标签关联-${c.anchor}`.slice(0, 31), aoa: [['锚点标签', c.anchor, '提到它的评论数', nA], [], [L, '上级标签', '情感', '同现评论数', '占锚点评论', '整体提及率', '提升度']]
      .concat(rows.map((r) => [r.key, r.path, r.sent, r.n, p1(r.rate) + '%', p1(r.nAll / N) + '%', +r.lift.toFixed(2)])) };
    const byN = rows.slice().sort((a, b) => b.n - a.n), hot = rows.filter((r) => r.n >= Math.max(c.min, 5) && r.lift >= 1.5).sort((a, b) => b.ex - a.ex)[0];
    st.concl = `提到「${esc(c.anchor)}」的 <b>${fmt(nA)}</b> 条评论里，最常一起出现的是${byN.slice(0, 2).map((r) => `「${esc(r.key)}」（${p1(r.rate)}%）`).join('、') || '（无）'}` +
      (hot ? `；比整体明显更常出现的是「${esc(hot.key)}」（整体的 ${hot.lift.toFixed(1)} 倍）` : '');
    // ---- 关联排名（两栏，每页 20 个）
    const shown = U.pageSlice('tagnet', rows, 20), off = (st.pg.tagnet || 0) * 20, mx = Math.max(0.05, ...rows.map((r) => r.rate));
    const row = (r, k) => `<div class="tn-r" data-l="${r.l}" data-tip="<b>${esc(r.key)}</b>${r.path ? '<br>' + esc(r.path) : ''}<br>同现 ${fmt(r.n)} 条 · 占 ${p1(r.rate)}%<br>整体提及率 ${p1(r.nAll / N)}% · 提升度 ×${r.lift.toFixed(1)}<br><i>点击查看这些评论</i>">
        <span class="i ${k < 3 ? 'm' + k : ''}">${k + 1}</span><span class="k">${esc(r.key)}</span>
        <span class="tn-b"><i style="width:${r.rate / mx * 100}%;background:${SENT_COL[r.sent] || SENT_COL.中性}"></i></span>
        <span class="v">${p1(r.rate)}%</span><span class="lf ${r.lift >= 1.5 ? 'hi' : ''}">×${r.lift.toFixed(1)}</span></div>`;
    const rank = shown.length ? `<div class="tn-rank"><div>${shown.slice(0, 10).map((r, j) => row(r, off + j)).join('')}</div><div>${shown.slice(10).map((r, j) => row(r, off + 10 + j)).join('')}</div></div>${U.pagerHtml('tagnet', rows.length, 20)}`
      : '<div class="hint">没有达到门槛的同现标签</div>';
    // ---- 关联图谱
    const top = byN.slice(0, 24);
    const map = top.length ? bubbleMap(c.anchor, nA, top) : '<div class="hint">没有同现标签</div>';
    const list = all.slice(0, 3000);
    const ctrls = `<input id="tnQ" class="tn-q" list="tnList" value="${esc(c.anchor)}" placeholder="输入或选择标签"><datalist id="tnList">${list.map((r) => `<option value="${esc(r.raw)}">${fmt(r.msg)} 条</option>`).join('')}</datalist>` +
      seg('tnLv', levels.map((l) => [l, U.lvName(l)]), L) + seg('tnS', [['', '全部'], ['负面', '负面'], ['正面', '正面'], ['中性', '中性']], c.sent);
    const dot = (col, r) => `<i style="display:inline-block;width:${r * 2}px;height:${r * 2}px;border-radius:50%;background:${col};margin:0 3px;vertical-align:middle"></i>`;
    const legend = `<div class="tn-leg"><span>情感：${dot(NEG, 4)}负面 ${dot(SENT_COL.正面, 4)}正面 ${dot(SENT_COL.中性, 4)}中性 / 场景</span>
      <span>热度：${dot('#c3cad4', 2.5)}${dot('#c3cad4', 4)}${dot('#c3cad4', 6)}</span><span>相关性：强 ${dot('#9cc0f2', 3)}${dot('#c8dcf8', 3)}${dot('#e3edfc', 3)} 弱</span></div>`;
    const tip = `<div class="tn-tip"><span>💡 提到「<b>${esc(c.anchor)}</b>」的 ${fmt(nA)} 条评论（占全部 ${pct(nA, N)}）也常提到${byN.slice(0, 3).map((r) => `「<a data-a="${esc(r.raw)}">${esc(r.key)}</a>」`).join('') || '（无）'}${hot ? `，其中「<a data-a="${esc(hot.raw)}">${esc(hot.key)}</a>」比整体高出 ${hot.lift.toFixed(1)} 倍` : ''}</span>
      <button class="act-btn" id="tnVoice">看这些原声</button></div>`;
    v.innerHTML = `<div class="panel">${head('', '标签关联', `选一个标签作为中心${aSent ? ' · 该标签情感：' + aSent : ''}`, ctrls)}${tip}
        <div class="ph" style="margin:14px 0 6px"><h3>关联图谱</h3><span class="sub2">离中心越近同现越多 · 点圆点换成以它为中心</span>${legend}</div>${map}</div>
      <div class="panel">${head('tagnet', '关联排名', `${rows.length} 个同现标签 · 占比 = 同现评论 / 提到中心标签的评论；×倍数 = 提升度（占比 / 整体提及率）`,
        seg('tnSort', [['rate', '按关联度'], ['lift', '按提升度']], c.sort) + `<select id="tnMin">${opt([[2, '≥2 条'], [3, '≥3 条'], [5, '≥5 条'], [10, '≥10 条'], [20, '≥20 条']], c.min)}</select>`)}${rank}</div>`;
    v.querySelectorAll('.tn-tip a[data-a]').forEach((el) => (el.onclick = () => { if (el.dataset.a && lc.index.has(el.dataset.a)) { c.anchor = el.dataset.a; U.refresh(); } }));
    const setAnchor = (x) => { if (x && lc.index.has(x)) { c.anchor = x; U.refresh(); } };
    const q = $('tnQ'); q.onchange = () => setAnchor(q.value.trim()); q.onkeydown = (e) => { if (e.key === 'Enter') setAnchor(q.value.trim()); };
    v.querySelectorAll('.tn-n').forEach((el) => (el.onclick = () => setAnchor(el.dataset.a)));
    v.querySelectorAll('.tn-r').forEach((el) => (el.onclick = () => {
      const l = +el.dataset.l, ids = new Set();
      for (let k = 0; k < st.idx.length; k++) { const i = st.idx[k], id = ds.id.codes[i]; if (inA[id] && lc.codes[i] === l && (!c.sent || se.codes[i] === sc)) ids.add(id); }
      U.setIdFilter(ids, `${c.anchor} + ${lc.dict[l]}`);
    }));
    $('tnVoice').onclick = () => { const ids = new Set(); for (let id = 0; id < nId; id++) if (inA[id]) ids.add(id); U.setIdFilter(ids, `提到：${c.anchor}`); };
    onSeg('tnLv', (x) => { c.level = x; c.anchor = null; U.refresh(); });
    onSeg('tnS', (x) => { c.sent = x; U.refresh(); });
    onSeg('tnSort', (x) => { c.sort = x; U.refresh(); });
    onSel('tnMin', (x) => { c.min = +x; U.refresh(); });
    bindActs(v);
  });

  /* ===================== 型号好差评 Top10 ===================== */
  U.register('topn', function () {
    const ds = st.ds, v = $('v-topn'), c = cfg.t, levels = U.lv();
    if (!has('型号')) { v.innerHTML = '<div class="panel hint">数据里没有型号</div>'; return; }
    if (!levels.includes(c.level)) c.level = defLevel();
    const L = c.level, lc = ds.cols[L], mc = ds.cols['型号'], se = ds.cols['标签情感'];
    const own = ownOf(st.idx);
    let models = S.msgBy(ds, st.idx, '型号').filter((r) => r.raw && r.n >= c.min);
    if (c.side) models = models.filter((r) => (own.get(r.raw) || '竞品') === c.side);
    models.sort((a, b) => b.n - a.n);
    // 一次遍历：型号 × 情感 × 标签 的提及消息数（Id 去重）
    const pC = sentCode('正面'), nC = sentCode('负面'), nL = lc.dict.length, nId = ds.id.dict.length;
    const want = new Map(models.map((r, j) => [mc.index.get(r.raw), j])), seen = new Set();
    const cnt = models.map(() => [new Map(), new Map()]);
    if (se) for (let k = 0; k < st.idx.length; k++) {
      const i = st.idx[k], j = want.get(mc.codes[i]); if (j === undefined) continue;
      const s = se.codes[i], si = s === pC ? 0 : s === nC ? 1 : -1; if (si < 0) continue;
      const l = lc.codes[i]; if (!lc.dict[l]) continue;
      const key = ((j * 2 + si) * nL + l) * nId + ds.id.codes[i]; if (seen.has(key)) continue; seen.add(key);
      cnt[j][si].set(l, (cnt[j][si].get(l) || 0) + 1);
    }
    const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([l, x]) => ({ key: lc.dict[l], n: x, rate: x / n }));
    const T = models.map((r, j) => ({ r, pos: top(cnt[j][0], r.n), neg: top(cnt[j][1], r.n) }));
    let worst = null; T.forEach((t) => { const x = t.neg[0]; if (x && (!worst || x.rate > worst.x.rate)) worst = { t, x }; });
    st.concl = `共 ${models.length} 个型号（消息数 ≥ ${c.min}）` + (worst ? `；单项差评提及率最高的是「${esc(worst.t.r.key)}」的「${esc(worst.x.key)}」（${p1(worst.x.rate)}%）` : '');
    const aoa = [['型号', '本竞品', '消息数', '好评率', '差评率', '净好评值', '类型', '排名', L, '提及消息数', '提及率']];
    T.forEach((t) => [['好评', t.pos], ['差评', t.neg]].forEach(([k, list]) => list.forEach((x, i) => aoa.push([t.r.key, own.get(t.r.raw) || '', t.r.n, p1(t.r.good) + '%', p1(t.r.bad) + '%', net(t.r.net), k, i + 1, x.key, x.n, p1(x.rate) + '%']))));
    st.tables.topn = { name: `好差评Top10-${U.lvName(L)}`.slice(0, 31), aoa };
    const shown = U.pageSlice('topn', T, 4);
    const list = (rows, color) => { const mx = Math.max(0.1, ...rows.map((x) => x.rate)); return rows.map((x, i) => `<div class="tc-row" data-tip="${esc(x.key)}<br>${x.n} 条 · 提及率 ${p1(x.rate)}%"><span class="i">${i + 1}</span><span class="k">${esc(x.key)}</span><span class="mbar"><i style="width:${x.rate / mx * 100}%;background:${color}"></i></span><span class="v">${p1(x.rate)}%</span></div>`).join('') || '<div class="hint" style="margin:0">无</div>'; };
    const card = (t) => { const o = own.get(t.r.raw) === '本品'; return `<div class="tcard"><div class="tc-top"><b>${esc(t.r.key)}</b><span class="${o ? 'own' : 'comp'}">${o ? '本品' : '竞品'}</span>
      <em>N=${fmt(t.r.n)} · 好评率 ${p1(t.r.good)}% · 差评率 ${p1(t.r.bad)}% · 净好评值 ${net(t.r.net)}</em></div>
      <div class="tc-cols"><div><div class="tc-h p">好评 Top10</div>${list(t.pos, POS)}</div><div><div class="tc-h n">差评 Top10</div>${list(t.neg, NEG)}</div></div></div>`; };
    const ctrls = seg('tLv', levels.map((l) => [l, U.lvName(l)]), L) + seg('tSide', [['', '全部'], ['本品', '本品'], ['竞品', '竞品']], c.side) + `<select id="tMin">${opt(mins, c.min)}</select>`;
    v.innerHTML = `<div class="panel">${head('topn', `型号好差评 Top10 · ${esc(st.tagView)}${esc(U.lvName(L))}`, '提及率 = 提到该标签的消息数 / 该型号消息数（净人数占比）· 每页 4 个型号，按声量排序 · 导出为全部型号', ctrls)}
      <div class="tcards">${shown.map(card).join('') || '<div class="hint">没有达到样本门槛的型号</div>'}</div>${U.pagerHtml('topn', T.length, 4)}</div>`;
    onSeg('tLv', (x) => { c.level = x; U.refresh(); });
    onSeg('tSide', (x) => { c.side = x; U.refresh(); });
    onSel('tMin', (x) => { c.min = +x; U.refresh(); });
    bindActs(v);
  });
})();
