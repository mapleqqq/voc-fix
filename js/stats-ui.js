/* 统计分析页：框架（侧边栏分页、筛选栏、分页组件）+ 核心小结 / 声量分布 / 维度分析 / 标签排行 / 交叉透视 / 原声明细 */
(function () {
  const $ = (id) => document.getElementById(id);
  const App = window.VOCApp, S = window.VOCStats, esc = App.esc;
  const lv = () => (S.VIEWS[st.tagView] || ['全局标签']).filter((c) => st.ds.cols[c]);
  const mainFilters = () => ['月份', '国家', '平台', '本竞品', '三级品类', '品牌', '型号', ...lv().filter((c) => c !== '全局标签').slice(0, 2), '标签情感'];
  const lvName = (c) => (c === '全局标签' ? '全局标签' : c.replace(/^(产品维度|产品力|用研场景|场景|品牌)/, ''));
  const lvLabel = (c) => (c === '全局标签' ? '全局标签' : lvName(c) + '标签');
  const TIME_DIMS = ['月份', '周', '日期'];
  const fmt = (n) => (Math.abs(n) >= 10000 ? (n / 10000).toFixed(Math.abs(n) >= 100000 ? 0 : 1) + '万' : Math.round(n).toLocaleString());
  const pct = (a, b) => (b ? (a / b * 100).toFixed(1) + '%' : '-');
  const p1 = (x) => (x * 100).toFixed(1);
  const net = (x) => Math.round(x * 100); // 净好评值按百分点取整显示

  // 侧边栏：分组 → 页
  const NAV = [
    ['概览', [['summary', '核心小结'], ['dist', '声量分布']]],
    ['问题洞察', [['pareto', '帕累托分析'], ['matrix', '优先级矩阵'], ['funnel', '问题漏斗'], ['change', '异动对比'], ['safety', '安全事件']]],
    ['产品对比', [['line', '产品线对比'], ['model', '型号体检'], ['senti', '情感对比']]],
    ['用户洞察', [['tagnet', '标签关联'], ['scene', '场景关联'], ['persona', '人群画像']]],
    ['明细与报表', [['topn', '型号好差评 Top10'], ['dim', '维度分析'], ['tag', '标签排行'], ['cross', '交叉透视'], ['detail', '原声明细']]],
  ];
  const PAGES = NAV.flatMap(([g, items]) => items.map(([id, name]) => ({ id, name, g })));

  const st = {
    ds: null, idx: null, k: null, filters: {}, kw: '', metric: 'msg', view: 'summary',
    trendBy: '月份', dim: '型号', dimSort: null, tagLevel: '全局标签', tagSent: '',
    xRow: '型号', xCol: '全局标签', xMode: 'val', xTop: 15, tables: {}, showEmpty: false,
    tagView: '产品维度', idSet: null, idLabel: '', pg: {}, concl: '', distBy: null,
  };
  const val = (r) => (st.metric === 'msg' ? r.msg : r.tag);
  const mName = () => (st.metric === 'msg' ? '消息数' : '标签量');

  // ---------- 数据接入 ----------
  App.onData((res) => {
    st.ds = S.build(res.rows, res.header); st.filters = {}; st.kw = ''; $('kw').value = ''; st.idSet = null; st.distBy = null;
    st.tagView = st.ds.views.includes(res.report.defaultView) ? res.report.defaultView : (st.ds.views[0] || '');
    $('tagView').innerHTML = st.ds.views.map((v) => `<option ${v === st.tagView ? 'selected' : ''}>${v}</option>`).join('') || '<option>无</option>';
    st.tagLevel = lv()[0] || '全局标签'; st.xCol = st.tagLevel;
    _all = null;
    API.emit('data');
    const has = (d) => st.ds.cols[d];
    if (!has(st.dim)) st.dim = st.ds.dims[0];
    if (!has('月份')) st.trendBy = st.ds.dims.find((d) => TIME_DIMS.includes(d)) || '月份';
    if (has('月份') && has('日期') && st.ds.cols['月份'].dict.filter(Boolean).length < 2) st.trendBy = '日期';
    $('statsEmpty').classList.add('hidden'); $('statsBody').classList.remove('hidden');
    renderNav(); renderFilterBar(); refresh();
  });
  $('statsUpload').onclick = App.upload;

  // ---------- 侧边栏 ----------
  function renderNav() {
    $('snav').innerHTML = `<div class="snav-in">${NAV.map(([g, items]) => `<div class="snav-g">${g}</div>` +
      items.map(([id, name]) => `<button class="snav-i ${id === st.view ? 'on' : ''}" data-v="${id}">${name}</button>`).join('')).join('')}
      <div class="snav-foot"><div class="speed" id="speed"></div><button class="btn-dark" id="exportAll">导出全部统计</button>
      <div class="hint" style="margin-top:6px">口径：消息数 = Id 去重（净人数）；${esc(st.ds.msgSentSrc === '消息情感' ? '好评率 / 差评率按「消息情感」' : '好评率 / 差评率按标签情感推算')}</div></div></div>`;
    $('snav').onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) showView(b.dataset.v); };
    $('exportAll').onclick = exportAll;
  }
  function showView(v) {
    if (!VIEWS_R[v]) return;
    st.view = v;
    document.querySelectorAll('.snav-i').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    document.querySelectorAll('.view').forEach((s) => s.classList.toggle('hidden', s.id !== 'v-' + v));
    refresh();
    window.scrollTo(0, 0);
  }

  // ---------- 筛选栏 ----------
  function renderFilterBar() {
    const dims = mainFilters().filter((d) => st.ds.cols[d] && (st.ds.cols[d].dict.filter(Boolean).length > 1 || (st.filters[d] && st.filters[d].size)));
    const more = st.ds.dims.filter((d) => !dims.includes(d));
    $('filters').innerHTML = dims.map((d) => {
      const n = st.filters[d] ? st.filters[d].size : 0;
      return `<button class="fbtn ${n ? 'act' : ''}" data-d="${d}">${d}${n ? ' · ' + n : ''}</button>`;
    }).join('') + (more.length ? `<button class="fbtn ${more.some((d) => st.filters[d] && st.filters[d].size) ? 'act' : ''}" data-more="1">更多</button>` : '');
    $('filters').querySelectorAll('.fbtn').forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      b.dataset.more ? openMore(b, more) : openPop(b, b.dataset.d);
    }));
    const chips = [];
    for (const [d, set] of Object.entries(st.filters)) {
      if (!set || !set.size) continue;
      const vals = [...set];
      chips.push(`<span class="chip"><b>${d}</b>${esc(vals.slice(0, 3).map((v) => v || '(空)').join('、'))}${vals.length > 3 ? ` 等${vals.length}项` : ''}<button data-d="${d}" title="移除">×</button></span>`);
    }
    if (st.kw) chips.push(`<span class="chip"><b>关键词</b>${esc(st.kw)}<button data-kw="1">×</button></span>`);
    if (st.idSet) chips.push(`<span class="chip"><b>帖子关联</b>${esc(st.idLabel)}（${st.idSet.size} 条）<button data-ids="1">×</button></span>`);
    $('chips').innerHTML = chips.join('');
    $('chips').querySelectorAll('button').forEach((b) => (b.onclick = () => {
      if (b.dataset.kw) { st.kw = ''; $('kw').value = ''; } else if (b.dataset.ids) { st.idSet = null; } else delete st.filters[b.dataset.d];
      renderFilterBar(); refresh();
    }));
  }

  const pop = $('pop');
  const place = (anchor) => {
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.min(r.left, innerWidth - 300) + 'px'; pop.style.top = r.bottom + 6 + 'px';
    pop.classList.remove('hidden');
  };
  function openMore(anchor, dims) {
    pop.innerHTML = '<div class="list">' + dims.map((d) => {
      const n = st.filters[d] ? st.filters[d].size : 0;
      return `<label data-d="${d}"><span>${d}</span><em>${n ? '已选 ' + n : ''}</em></label>`;
    }).join('') + '</div>';
    place(anchor);
    pop.querySelectorAll('label').forEach((l) => (l.onclick = (e) => { e.stopPropagation(); openPop(anchor, l.dataset.d); }));
  }
  function openPop(anchor, dim) {
    const rows = S.byDim(st.ds, allIdx(), dim);
    if (TIME_DIMS.includes(dim)) rows.sort((a, b) => b.key.localeCompare(a.key)); else rows.sort((a, b) => b.msg - a.msg);
    const sel = new Set(st.filters[dim] || []);
    const draw = (q) => {
      const list = rows.filter((r) => !q || r.key.toLowerCase().includes(q)).slice(0, 400);
      pop.querySelector('.list').innerHTML = list.map((r) =>
        `<label><input type="checkbox" value="${esc(r.raw)}" ${sel.has(r.raw) ? 'checked' : ''}><span title="${esc(r.key)}">${esc(r.key)}</span><em>${fmt(r.msg)}</em></label>`).join('') || '<div class="hint">无匹配</div>';
    };
    pop.innerHTML = `<input class="q" placeholder="搜索${dim}"><div class="list"></div>
      <div class="ops"><span><button class="link" data-a="all">全选</button><button class="link" data-a="none">清空</button></span><button class="mini" data-a="ok">确定</button></div>`;
    draw('');
    place(anchor);
    const q = pop.querySelector('.q'); q.focus();
    q.oninput = () => draw(q.value.trim().toLowerCase());
    pop.querySelector('.list').onchange = (e) => { e.target.checked ? sel.add(e.target.value) : sel.delete(e.target.value); };
    pop.querySelector('.ops').onclick = (e) => {
      const a = e.target.dataset.a; if (!a) return;
      if (a === 'all') pop.querySelectorAll('.list input').forEach((i) => { i.checked = true; sel.add(i.value); });
      if (a === 'none') { sel.clear(); pop.querySelectorAll('.list input').forEach((i) => (i.checked = false)); }
      if (a === 'ok') { setFilter(dim, sel); pop.classList.add('hidden'); }
    };
  }
  document.addEventListener('click', (e) => { if (!pop.contains(e.target)) pop.classList.add('hidden'); });
  function setFilter(dim, vals) {
    const set = new Set(vals);
    if (set.size) st.filters[dim] = set; else delete st.filters[dim];
    renderFilterBar(); refresh();
  }
  const addFilter = (dim, v) => setFilter(dim, [v]);

  let kwT; $('kw').oninput = () => { clearTimeout(kwT); kwT = setTimeout(() => { st.kw = $('kw').value.trim(); renderFilterBar(); refresh(); }, 250); };
  $('reset').onclick = () => { st.filters = {}; st.kw = ''; $('kw').value = ''; st.idSet = null; renderFilterBar(); refresh(); };
  $('tagView').onchange = (e) => {
    (S.VIEWS[st.tagView] || []).forEach((c) => { if (c !== '全局标签') delete st.filters[c]; });
    st.tagView = e.target.value; st.tagLevel = lv()[0]; st.xCol = lv()[0]; st.dimSort = null;
    API.emit('view');
    renderFilterBar(); refresh();
  };
  $('metric').onclick = (e) => {
    const m = e.target.dataset.m; if (!m) return;
    st.metric = m; st.dimSort = null;
    $('metric').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
    refresh();
  };
  $('showEmpty').onchange = (e) => { st.showEmpty = e.target.checked; refresh(); };

  let _all; const allIdx = () => (_all && _all.ds === st.ds ? _all.idx : (_all = { ds: st.ds, idx: S.filter(st.ds, {}, '') }).idx);

  // ---------- 主刷新：重算命中 → 渲染当前页 ----------
  function refresh() {
    const t0 = performance.now();
    st.idx = S.filter(st.ds, st.filters, st.kw, st.idSet);
    st.k = S.kpis(st.ds, st.idx);
    st.m = S.msgTotals(st.ds, st.idx);
    st.pg = {};
    renderPage();
    const sp = $('speed'); if (sp) sp.textContent = `命中 ${st.m.n.toLocaleString()} 条消息 · ${st.idx.length.toLocaleString()} 行 · ${(performance.now() - t0).toFixed(0)} ms`;
  }
  // 只重画当前页（翻页时用，不重算筛选）
  function renderPage() {
    st.concl = '';
    const sec = $('v-' + st.view);
    try { VIEWS_R[st.view](); }
    catch (err) { console.error(err); sec.innerHTML = `<div class="panel hint">这一页出错了：${esc(err.message)}</div>`; }
    decorate(sec);
  }
  function decorate(sec) {
    const i = PAGES.findIndex((p) => p.id === st.view), p = PAGES[i] || { name: '', g: '' };
    sec.insertAdjacentHTML('afterbegin', `<div class="pg-head"><div class="pg-crumb">${p.g}</div><h1>${p.name}</h1>${st.concl ? `<p class="pg-concl">${st.concl}</p>` : ''}</div>`);
    const prev = PAGES[i - 1], next = PAGES[i + 1];
    sec.insertAdjacentHTML('beforeend', `<div class="pg-foot">${prev ? `<button data-go="${prev.id}">‹ ${prev.name}</button>` : '<span></span>'}
      <span class="pg-no">${i + 1} / ${PAGES.length}</span>${next ? `<button data-go="${next.id}">${next.name} ›</button>` : '<span></span>'}</div>`);
    sec.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => showView(b.dataset.go)));
    sec.querySelectorAll('[data-goto]').forEach((b) => (b.onclick = () => showView(b.dataset.goto)));
  }

  // ---------- 分页组件 ----------
  function pageSlice(id, arr, size) {
    const pages = Math.max(1, Math.ceil(arr.length / size));
    const cur = Math.min(st.pg[id] || 0, pages - 1); st.pg[id] = cur;
    return arr.slice(cur * size, (cur + 1) * size);
  }
  function pagerHtml(id, total, size) {
    const pages = Math.ceil(total / size); if (pages <= 1) return '';
    const cur = st.pg[id] || 0, nums = new Set([0, pages - 1, cur - 1, cur, cur + 1, cur - 2, cur + 2].filter((x) => x >= 0 && x < pages));
    const arr = [...nums].sort((a, b) => a - b); let html = '', last = -1;
    for (const x of arr) { if (x - last > 1) html += '<span class="pg-gap">…</span>'; html += `<button class="${x === cur ? 'on' : ''}" data-pgid="${id}" data-pg="${x}">${x + 1}</button>`; last = x; }
    return `<div class="pager"><button data-pgid="${id}" data-pg="${Math.max(0, cur - 1)}" ${cur === 0 ? 'disabled' : ''}>‹</button>${html}<button data-pgid="${id}" data-pg="${Math.min(pages - 1, cur + 1)}" ${cur === pages - 1 ? 'disabled' : ''}>›</button>
      <span class="pg-info">共 ${total.toLocaleString()} 条，每页 ${size} 条</span></div>`;
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-pgid]'); if (!b || b.disabled) return;
    st.pg[b.dataset.pgid] = +b.dataset.pg;
    const keep = st.pg; renderPage(); st.pg = keep;
    const anchor = document.querySelector(`[data-pgid="${b.dataset.pgid}"]`);
    if (anchor) { const panel = anchor.closest('.panel'); if (panel && panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ block: 'start' }); }
  });

  // ---------- 通用组件 ----------
  const head = (id, title, sub, extra = '') =>
    `<div class="ph"><h3>${title}</h3><span class="sub2">${sub || ''}</span><div class="acts">${extra}
      ${id ? `<button class="act-btn" data-copy="${id}">复制</button><button class="act-btn" data-xls="${id}">导出</button>` : ''}</div></div>`;
  function bindActs(root) {
    root.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = () => { const t = st.tables[b.dataset.copy]; if (t) App.copyTSV(t.aoa); }));
    root.querySelectorAll('[data-xls]').forEach((b) => (b.onclick = () => {
      const t = st.tables[b.dataset.xls]; if (t) App.exportSheets([[t.name, t.aoa]], `${App.fileName || 'VOC'}-${t.name}`);
    }));
  }
  const sentTrack = (r, w) => {
    const tot = r.posT + r.neuT + r.negT;
    if (st.metric === 'msg' || !tot) return `<div class="track" style="width:${w * 100}%"><div class="seg-f f-acc" style="flex:1"></div></div>`;
    return `<div class="track" style="width:${w * 100}%">` +
      [['pos', r.posT], ['neu', r.neuT], ['neg', r.negT]].filter(([, v]) => v).map(([c, v]) => `<div class="seg-f f-${c}" style="flex:${v}"></div>`).join('') + '</div>';
  };
  const tipOf = (r) => `${esc(r.key)}<br>消息数 ${fmt(r.msg)}（${pct(r.msg, st.k.msg)}）<br>标签量 ${fmt(r.tag)}<br>正面 ${fmt(r.posT)} · 中性 ${fmt(r.neuT)} · 负面 ${fmt(r.negT)}`;
  const legend = () => (st.metric === 'tag'
    ? `<div class="legend"><span><i style="background:var(--pos)"></i>正面</span><span><i style="background:var(--neu)"></i>中性</span><span><i style="background:var(--neg)"></i>负面</span></div>` : '');

  // 排名条形卡片；只有 1 项时改成数字卡片（一根柱子没有比较意义）
  function barPanel(id, title, dim, rows, top, sub) {
    rows = rows.slice().sort((a, b) => val(b) - val(a));
    st.tables[id] = { name: title, aoa: [[dim, '消息数', '消息占比', '标签量', '正面标签', '中性标签', '负面标签']]
      .concat(rows.map((r) => [r.key, r.msg, pct(r.msg, st.k.msg), r.tag, r.posT, r.neuT, r.negT])) };
    if (rows.length === 1) {
      const r = rows[0];
      return `<div class="panel">${head(id, title, '只有 1 项')}<div class="tile1"><div class="t1-k">${esc(r.key)}</div><div class="t1-v">${fmt(val(r))}</div><div class="t1-d">${mName()} · 占全部 ${pct(r.msg, st.k.msg)}</div></div></div>`;
    }
    const shown = rows.slice(0, top), max = Math.max(1, ...shown.map(val));
    return `<div class="panel">${head(id, title, sub || `按${mName()} · 共 ${rows.length} 项`)}
      <div class="bars">${shown.map((r) => `<div class="bar-row" data-f="${dim}" data-v="${esc(r.raw)}" data-tip="${tipOf(r)}">
        <div class="k">${esc(r.key)}</div><div>${sentTrack(r, val(r) / max)}</div>
        <div class="v">${fmt(val(r))}<i>${st.metric === 'msg' ? pct(r.msg, st.k.msg) : ''}</i></div></div>`).join('') || '<div class="hint">无数据</div>'}</div></div>`;
  }
  function bindDrill(root) {
    root.querySelectorAll('[data-f]').forEach((el) => (el.onclick = () => addFilter(el.dataset.f, el.dataset.v)));
  }

  // ---------- 周期（环比） ----------
  // 只选了一个月时，和数据里的上一个月比较
  function prevPeriod() {
    const f = st.filters['月份'], col = st.ds.cols['月份'];
    if (!col || !f || f.size !== 1) return null;
    const cur = [...f][0], months = col.dict.filter(Boolean).sort(), i = months.indexOf(cur);
    if (i <= 0) return null;
    const prev = months[i - 1];
    const idx = S.filter(st.ds, Object.assign({}, st.filters, { 月份: new Set([prev]) }), st.kw, st.idSet);
    return { cur, prev, idx, m: S.msgTotals(st.ds, idx), k: S.kpis(st.ds, idx) };
  }
  // 变化标记：kind = 'rel'（相对 %）| 'pp'（百分点）；good = 上升是好事吗
  function delta(now, before, kind, good) {
    if (before === undefined || before === null) return '';
    let d, txt;
    if (kind === 'rel') { if (!before) return ''; d = (now - before) / before; txt = `${d >= 0 ? '+' : ''}${(d * 100).toFixed(0)}%`; }
    else { d = (now - before) * 100; txt = `${d >= 0 ? '+' : ''}${d.toFixed(1)}pp`; }
    if (Math.abs(d) < 1e-9) return `<span class="dl">持平</span>`;
    const cls = good === null ? '' : (d > 0) === good ? 'up-good' : 'up-bad';
    return `<span class="dl ${cls}">${d > 0 ? '▲' : '▼'} ${txt}</span>`;
  }

  // ---------- 核心小结 ----------
  function findings() {
    const ds = st.ds, out = [], m = st.m;
    out.push({ t: `共 <b>${fmt(m.n)}</b> 条消息，好评率 <b>${p1(m.good)}%</b>、差评率 <b>${p1(m.bad)}%</b>，净好评值 <b>${net(m.net)}</b>`, go: 'dist' });
    // 负面集中度
    const lvl = lv().filter((c) => c !== '全局标签')[1] || lv()[0];
    if (lvl && ds.cols['标签情感']) {
      const sf = st.filters['标签情感'];
      if (!sf || sf.has('负面')) {
        const rows = S.byDim(ds, S.filter(ds, Object.assign({}, st.filters, { 标签情感: new Set(['负面']) }), st.kw, st.idSet), lvl).filter((r) => r.raw).sort((a, b) => b.msg - a.msg);
        const tot = rows.reduce((a, r) => a + r.msg, 0);
        if (tot) {
          let c = 0, k = 0; for (const r of rows) { c += r.msg; k++; if (c / tot >= 0.8) break; }
          out.push({ t: `负面问题较集中：前 <b>${k}</b> 个${esc(lvLabel(lvl))}（共 ${rows.length} 个）贡献 80% 负面提及，最多的是「${esc(rows[0].key)}」（${p1(rows[0].msg / tot)}%）`, go: 'pareto' });
        }
      }
    }
    // 型号离群
    if (ds.cols['型号']) {
      const rows = S.msgBy(ds, st.idx, '型号').filter((r) => r.raw && r.n >= Math.max(20, m.n * 0.01));
      if (rows.length >= 2) {
        const lo = rows.slice().sort((a, b) => a.net - b.net)[0];
        if (lo.net < m.net - 0.1) out.push({ t: `「${esc(lo.key)}」净好评值 <b>${net(lo.net)}</b>，明显低于整体 ${net(m.net)}（差评率 ${p1(lo.bad)}%，N=${fmt(lo.n)}）`, go: 'line' });
      }
    }
    // 环比上升最多的负面问题
    const ch = API.topChange && API.topChange();
    if (ch) out.push({ t: ch, go: 'change' });
    // 安全事件
    const sf = API.safetySummary && API.safetySummary();
    if (sf) out.push({ t: sf, go: 'safety' });
    // 场景关联
    const sc = API.topLift && API.topLift();
    if (sc) out.push({ t: sc, go: 'scene' });
    return out;
  }

  function renderSummary() {
    const ds = st.ds, m = st.m, k = st.k, pv = prevPeriod();
    const tiles = [
      ['消息数', fmt(m.n), pv ? delta(m.n, pv.m.n, 'rel', null) : `占全部 ${pct(m.n, S.msgTotals(ds, allIdx()).n)}`],
      ['标签量', fmt(k.tag), pv ? delta(k.tag, pv.k.tag, 'rel', null) : `每条消息 ${(m.n ? k.tag / m.n : 0).toFixed(1)} 个`],
      ['好评率', p1(m.good) + '%', pv ? delta(m.good, pv.m.good, 'pp', true) : `正面消息 ${fmt(m.pos)}`],
      ['差评率', p1(m.bad) + '%', pv ? delta(m.bad, pv.m.bad, 'pp', false) : `负面消息 ${fmt(m.neg)}`],
      ['净好评值', net(m.net), pv ? delta(m.net, pv.m.net, 'pp', true) : '好评率 − 差评率'],
      ['涉及型号', fmt(k.models), `品牌 ${fmt(k.brands)} 个`],
    ];
    const hint = pv ? `环比：${esc(pv.cur)} 对比 ${esc(pv.prev)}` : (ds.cols['月份'] && ds.cols['月份'].dict.filter(Boolean).length > 1 ? '在筛选栏只选一个月份，可查看环比' : '');
    const fs = findings();
    // 本品 vs 竞品
    let ovc = '';
    if (ds.cols['本竞品']) {
      const rows = S.msgBy(ds, st.idx, '本竞品').filter((r) => r.raw);
      if (rows.length > 1) {
        st.tables.s_own = { name: '本品与竞品', aoa: [['本竞品', '消息数', '好评率', '差评率', '净好评值']].concat(rows.map((r) => [r.key, r.n, p1(r.good) + '%', p1(r.bad) + '%', net(r.net)])) };
        ovc = `<div class="panel">${head('s_own', '本品与竞品', '消息级口径')}<table class="vt"><thead><tr><th></th><th class="r">消息数</th><th class="r">好评率</th><th class="r">差评率</th><th class="r">净好评值</th></tr></thead>
          <tbody>${rows.map((r) => `<tr><td class="k" data-f="本竞品" data-v="${esc(r.raw)}">${esc(r.key)}</td><td class="r">${fmt(r.n)}</td><td class="r">${p1(r.good)}%</td><td class="r">${p1(r.bad)}%</td><td class="r"><b>${net(r.net)}</b></td></tr>`).join('')}</tbody></table></div>`;
      }
    }
    const tdims = TIME_DIMS.filter((d) => ds.cols[d]);
    let trend = '';
    if (tdims.length) {
      const rows = S.byDim(ds, st.idx, st.trendBy).filter((r) => r.raw).sort((a, b) => a.raw.localeCompare(b.raw));
      st.tables.trend = { name: '趋势-' + st.trendBy, aoa: [[st.trendBy, '消息数', '标签量', '正面标签', '中性标签', '负面标签']].concat(rows.map((r) => [r.key, r.msg, r.tag, r.posT, r.neuT, r.negT])) };
      const sel = `<div class="seg" id="trendBy">${tdims.map((d) => `<button data-t="${d}" class="${d === st.trendBy ? 'on' : ''}">按${d === '日期' ? '日' : d === '月份' ? '月' : '周'}</button>`).join('')}</div>`;
      trend = `<div class="panel">${head('trend', '声量趋势', `按${mName()} · 点击柱子筛选该时段`, legend() + sel)}${trendSvg(rows)}</div>`;
    }
    $('v-summary').innerHTML = `<div class="kpis6">${tiles.map(([l, n, d]) => `<div class="kpi"><div class="l">${l}</div><div class="n">${n}</div><div class="d">${d}</div></div>`).join('')}</div>
      ${hint ? `<div class="hint" style="margin:-6px 0 12px">${hint}</div>` : ''}
      <div class="panel finds"><div class="ph"><h3>关键发现</h3><span class="sub2">根据当前筛选自动生成，点击查看对应页面</span></div>
        <ol>${fs.map((f) => `<li>${f.t}<button class="link go" data-goto="${f.go}">查看 ›</button></li>`).join('')}</ol></div>
      ${trend}${ovc}`;
    const v = $('v-summary'); bindActs(v); bindDrill(v);
    const tb = $('trendBy'); if (tb) tb.onclick = (e) => { if (e.target.dataset.t) { st.trendBy = e.target.dataset.t; refresh(); } };
    v.querySelectorAll('.hit').forEach((el) => (el.onclick = () => addFilter(st.trendBy, el.dataset.v)));
  }

  function trendSvg(rows) {
    if (!rows.length) return '<div class="hint">无时间数据</div>';
    const W = 1100, H = 230, L = 44, R = 10, T = 14, B = 28;
    const tag = st.metric === 'tag';
    const max = Math.max(1, ...rows.map(val));
    const nice = (m) => { const p = Math.pow(10, Math.floor(Math.log10(m))); return Math.ceil(m / p / (m / p > 5 ? 2 : 1)) * p * (m / p > 5 ? 2 : 1); };
    const top = nice(max), sy = (v) => T + (H - T - B) * (1 - v / top);
    const bw = (W - L - R) / rows.length, w = Math.min(44, bw * 0.62);
    let g = '';
    for (let i = 0; i <= 4; i++) { const v = top * i / 4, y = sy(v); g += `<line class="gl" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="ax" x="${L - 6}" y="${y + 4}" text-anchor="end">${fmt(v)}</text>`; }
    const every = Math.ceil(rows.length / 16);
    rows.forEach((r, i) => {
      const x = L + bw * i + (bw - w) / 2;
      if (tag) {
        let y0 = sy(0); const segs = [['var(--neg)', r.negT], ['var(--neu)', r.neuT], ['var(--pos)', r.posT]].filter(([, v]) => v);
        const other = r.tag - r.posT - r.neuT - r.negT; if (other > 0) segs.unshift(['#9aa0a6', other]);
        segs.forEach(([c, v], j) => {
          const h = (H - T - B) * v / top, y = y0 - h, last = j === segs.length - 1;
          g += last ? `<path d="M${x},${y0} V${y + 4} Q${x},${y} ${x + 4},${y} H${x + w - 4} Q${x + w},${y} ${x + w},${y + 4} V${y0} Z" fill="${c}"/>`
            : `<rect x="${x}" y="${y}" width="${w}" height="${Math.max(0, h - 2)}" fill="${c}"/>`;
          y0 = y;
        });
      } else {
        const y = sy(r.msg), h = sy(0) - y;
        g += h > 4 ? `<path d="M${x},${sy(0)} V${y + 4} Q${x},${y} ${x + 4},${y} H${x + w - 4} Q${x + w},${y} ${x + w},${y + 4} V${sy(0)} Z" fill="var(--accent)"/>` : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="var(--accent)"/>`;
      }
      if (rows.length <= 20) g += `<text class="ax" x="${x + w / 2}" y="${sy(val(r)) - 4}" text-anchor="middle" style="fill:var(--muted)">${fmt(val(r))}</text>`;
      if (i % every === 0) g += `<text class="ax" x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${esc(st.trendBy === '月份' ? r.key : r.key.replace(/^\d{4}-/, '').replace(' 周', '周'))}</text>`;
      g += `<rect class="hit" x="${L + bw * i}" y="${T}" width="${bw}" height="${H - T - B}" data-v="${esc(r.raw)}" data-tip="${tipOf(r)}"/>`;
    });
    return `<svg class="trend" viewBox="0 0 ${W} ${H}">${g}</svg>`;
  }

  // ---------- 声量分布 ----------
  function renderDist() {
    const ds = st.ds, idx = st.idx, has = (d) => ds.cols[d] && ds.cols[d].dict.some(Boolean), pv = prevPeriod();
    const groupDims = ['国家', '平台', '购买渠道', '三级品类', '本竞品'].filter((d) => has(d) && S.msgBy(ds, idx, d).filter((r) => r.raw).length > 1);
    if (!groupDims.includes(st.distBy)) st.distBy = groupDims[0] || null;
    let cards = '';
    if (st.distBy) {
      const D = st.distBy;
      const rows = S.msgBy(ds, idx, D).filter((r) => r.raw).sort((a, b) => b.n - a.n);
      const prevRows = pv ? new Map(S.msgBy(ds, pv.idx, D).map((r) => [r.raw, r])) : null;
      const shown = pageSlice('distcards', rows, 8);
      const detail = shown.map((r) => {
        const sub = S.filter(ds, Object.assign({}, st.filters, { [D]: new Set([r.raw]) }), st.kw, st.idSet);
        const top = ds.cols['型号'] ? S.msgBy(ds, sub, '型号').filter((x) => x.raw).sort((a, b) => b.n - a.n).slice(0, 3) : [];
        return { r, top, p: prevRows && prevRows.get(r.raw) };
      });
      st.tables.gcards = { name: `分组概览-${D}`, aoa: [[D, '消息数', '占比', '好评率', '差评率', '净好评值', 'Top3 型号']].concat(rows.map((r) => [r.key, r.n, pct(r.n, st.m.n), p1(r.good) + '%', p1(r.bad) + '%', net(r.net), ''])) };
      const sel = `<div class="seg" id="distBy">${groupDims.map((d) => `<button data-d="${d}" class="${d === D ? 'on' : ''}">${d}</button>`).join('')}</div>`;
      cards = `<div class="panel">${head('gcards', `分组概览 · 按${D}`, '消息级口径；点击标题加入筛选', sel)}
        <div class="gcards">${detail.map(({ r, top, p }) => `<div class="gcard">
          <div class="gc-h" data-f="${D}" data-v="${esc(r.raw)}">${esc(r.key)}</div>
          <div class="gc-n">${fmt(r.n)}<span>${pct(r.n, st.m.n)}</span>${p ? delta(r.n, p.n, 'rel', null) : ''}</div>
          <div class="gc-r"><div><em>好评率</em><b>${p1(r.good)}%</b>${p ? delta(r.good, p.good, 'pp', true) : ''}</div><div><em>差评率</em><b>${p1(r.bad)}%</b>${p ? delta(r.bad, p.bad, 'pp', false) : ''}</div></div>
          ${top.length ? `<div class="gc-t"><em>声量 Top 型号</em>${top.map((x) => `<div><span>${esc(x.key)}</span><i>${pct(x.n, r.n)}</i></div>`).join('')}</div>` : ''}
        </div>`).join('')}</div>${pagerHtml('distcards', rows.length, 8)}</div>`;
    }
    st.concl = st.distBy ? (() => { const rows = S.msgBy(ds, idx, st.distBy).filter((r) => r.raw).sort((a, b) => b.n - a.n); return `${esc(st.distBy)}「${esc(rows[0].key)}」声量最高，占 ${pct(rows[0].n, st.m.n)}；共 ${rows.length} 个${esc(st.distBy)}`; })() : '';
    $('v-dist').innerHTML = cards + '<div class="g2">' +
      (has('型号') ? barPanel('p_model', '型号 Top 10', '型号', S.byDim(ds, idx, '型号').filter((r) => r.raw), 10) : '') +
      (has('品牌') ? barPanel('p_brand', '品牌 Top 10', '品牌', S.byDim(ds, idx, '品牌').filter((r) => r.raw), 10) : '') +
      (has('三级品类') && st.distBy !== '三级品类' ? barPanel('p_cat', '品类分布', '三级品类', S.byDim(ds, idx, '三级品类').filter((r) => r.raw), 10) : '') +
      (has('平台') && st.distBy !== '平台' ? barPanel('p_plat', '平台分布', '平台', S.byDim(ds, idx, '平台').filter((r) => r.raw), 10) : '') +
      (has('国家') && st.distBy !== '国家' && S.byDim(ds, idx, '国家').filter((r) => r.raw).length > 1 ? barPanel('p_cty', '国家分布', '国家', S.byDim(ds, idx, '国家').filter((r) => r.raw), 10) : '') +
      '</div>';
    const v = $('v-dist'); bindActs(v); bindDrill(v);
    const db = $('distBy'); if (db) db.onclick = (e) => { if (e.target.dataset.d) { st.distBy = e.target.dataset.d; refresh(); } };
  }

  // ---------- 维度分析（分页表） ----------
  function sortable(id, cols, rows, defKey) {
    const key = st.dimSort && st.dimSort.id === id ? st.dimSort : { id, k: defKey, d: -1 };
    rows.sort((a, b) => (typeof a[key.k] === 'string' ? a[key.k].localeCompare(b[key.k]) : a[key.k] - b[key.k]) * key.d);
    return { key, th: cols.map(([k, n, cls]) => `<th class="${cls || ''} ${k === key.k ? 'sorted' : ''}" ${k ? `data-sort="${k}"` : ''}>${n}${k === key.k ? (key.d < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('') };
  }
  function bindSort(root, id, defKey) {
    root.querySelectorAll('[data-sort]').forEach((th) => (th.onclick = () => {
      const k = th.dataset.sort, cur = st.dimSort && st.dimSort.id === id ? st.dimSort : { k: defKey, d: -1 };
      st.dimSort = { id, k, d: cur.k === k ? -cur.d : -1 }; refresh();
    }));
  }
  const sentCell = (r) => { const t = r.posT + r.neuT + r.negT; return `<div class="minibar"><div class="track">${t ? [['pos', r.posT], ['neu', r.neuT], ['neg', r.negT]].filter(([, v]) => v).map(([c, v]) => `<div class="seg-f f-${c}" style="flex:${v}"></div>`).join('') : '<div class="seg-f" style="flex:1;background:var(--line2)"></div>'}</div></div>`; };
  function dimRows(dim, idx) {
    return S.byDim(st.ds, idx, dim).filter((r) => st.showEmpty || r.raw).map((r) => Object.assign(r, { share: st.k.msg ? r.msg / st.k.msg : 0, negRate: (r.posT + r.neuT + r.negT) ? r.negT / (r.posT + r.neuT + r.negT) : 0 }));
  }

  function renderDim() {
    const rows = dimRows(st.dim, st.idx), defKey = st.metric;
    const { th } = sortable('dim', [['key', st.dim], ['msg', '消息数', 'r'], ['share', '消息占比', 'r'], ['tag', '标签量', 'r'],
      ['posT', '正面', 'r'], ['neuT', '中性', 'r'], ['negT', '负面', 'r'], ['negRate', '负面率', 'r'], ['', '情感构成']], rows, defKey);
    const max = Math.max(1, ...rows.map(val));
    st.tables.dim = { name: '维度分析-' + st.dim, aoa: [[st.dim, '消息数', '消息占比', '标签量', '正面', '中性', '负面', '负面率']]
      .concat(rows.map((r) => [r.key, r.msg, pct(r.msg, st.k.msg), r.tag, r.posT, r.neuT, r.negT, (r.negRate * 100).toFixed(1) + '%'])) };
    const opts = st.ds.dims.map((d) => `<option ${d === st.dim ? 'selected' : ''}>${d}</option>`).join('');
    const shown = pageSlice('dim', rows, 20);
    if (rows.length) st.concl = `按${esc(st.dim)}共 ${rows.length} 项，${esc(rows[0].key)} 排第一（${fmt(val(rows[0]))}）`;
    const v = $('v-dim');
    v.innerHTML = `<div class="panel">${head('dim', '维度分析', `共 ${rows.length} 项 · 点击名称加入筛选 · 点表头排序`, `<select id="dimSel">${opts}</select>`)}
      <table class="vt"><thead><tr>${th}</tr></thead><tbody>${shown.map((r) => `<tr>
        <td class="k" data-f="${st.dim}" data-v="${esc(r.raw)}" title="${esc(r.key)}">${esc(r.key)}</td>
        <td class="r"><div class="minibar" style="justify-content:flex-end"><div class="track" style="width:${val(r) / max * 80}px;flex:none;min-width:0">${st.metric === 'msg' ? '<div class="seg-f f-acc" style="flex:1"></div>' : ''}</div>${fmt(r.msg)}</div></td>
        <td class="r">${pct(r.msg, st.k.msg)}</td><td class="r">${fmt(r.tag)}</td>
        <td class="r">${fmt(r.posT)}</td><td class="r">${fmt(r.neuT)}</td><td class="r">${fmt(r.negT)}</td>
        <td class="r ${r.negRate >= 0.3 && r.negT >= 3 ? 'neg-hi' : ''}">${(r.negRate * 100).toFixed(1)}%</td><td>${sentCell(r)}</td></tr>`).join('') || '<tr><td colspan="9" class="hint">无数据</td></tr>'}</tbody></table>
      ${pagerHtml('dim', rows.length, 20)}</div>`;
    $('dimSel').onchange = (e) => { st.dim = e.target.value; st.dimSort = null; refresh(); };
    bindActs(v); bindDrill(v); bindSort(v, 'dim', defKey);
  }

  // ---------- 标签排行（分页表） ----------
  function renderTag() {
    const levels = lv();
    if (!levels.includes(st.tagLevel)) st.tagLevel = levels[0];
    let idx = st.idx;
    if (st.tagSent) {
      const sf = st.filters['标签情感'];
      idx = sf && !sf.has(st.tagSent) ? new Int32Array(0) : S.filter(st.ds, Object.assign({}, st.filters, { 标签情感: new Set([st.tagSent]) }), st.kw, st.idSet);
    }
    const rows = dimRows(st.tagLevel, idx).filter((r) => r.raw);
    rows.forEach((r) => (r.path = (st.ds.parent[st.tagView] || {})[st.tagLevel + '|' + r.raw] || ''));
    const { th } = sortable('tag', [['', '#'], ['key', st.tagLevel], ['path', '上级标签'], ['msg', '消息数', 'r'], ['share', '提及率', 'r'], ['tag', '标签量', 'r'], ['negRate', '负面率', 'r'], ['', '情感构成']], rows, st.metric);
    st.tables.tag = { name: '标签排行-' + st.tagLevel + (st.tagSent ? '-' + st.tagSent : ''), aoa: [['排名', st.tagLevel, '上级标签', '消息数', '提及率', '标签量', '正面', '中性', '负面', '负面率']]
      .concat(rows.map((r, i) => [i + 1, r.key, r.path, r.msg, pct(r.msg, st.k.msg), r.tag, r.posT, r.neuT, r.negT, (r.negRate * 100).toFixed(1) + '%'])) };
    const lvSel = `<div class="seg" id="tagLv">${levels.map((l) => `<button data-l="${l}" class="${l === st.tagLevel ? 'on' : ''}">${l === '全局标签' ? '全局' : lvName(l)}</button>`).join('')}</div>`;
    const sSel = `<div class="seg" id="tagS">${['', '正面', '中性', '负面'].map((s) => `<button data-s="${s}" class="${s === st.tagSent ? 'on' : ''}">${s || '全部'}</button>`).join('')}</div>`;
    const shown = pageSlice('tag', rows, 20), off = (st.pg.tag || 0) * 20;
    if (rows.length) st.concl = `${esc(st.tagView)}视角 · ${esc(lvName(st.tagLevel))}共 ${rows.length} 个，提及率最高的是「${esc(rows[0].key)}」（${pct(rows[0].msg, st.k.msg)}）`;
    const v = $('v-tag');
    v.innerHTML = `<div class="panel">${head('tag', `标签排行 · ${st.tagView}`, '提及率 = 提及该标签的消息数 / 筛选后消息数 · 点击标签下钻', lvSel + sSel)}
      <table class="vt"><thead><tr>${th}</tr></thead><tbody>${shown.map((r, i) => `<tr>
        <td class="rank">${off + i + 1}</td><td class="k" data-tagv="${esc(r.raw)}" title="${esc(r.key)}">${esc(r.key)}</td><td class="path">${esc(r.path)}</td>
        <td class="r">${fmt(r.msg)}</td><td class="r">${pct(r.msg, st.k.msg)}</td><td class="r">${fmt(r.tag)}</td>
        <td class="r ${r.negRate >= 0.3 && r.negT >= 3 ? 'neg-hi' : ''}">${(r.negRate * 100).toFixed(1)}%</td><td style="width:200px">${sentCell(r)}</td></tr>`).join('') || '<tr><td colspan="8" class="hint">无数据</td></tr>'}</tbody></table>
      ${pagerHtml('tag', rows.length, 20)}</div>`;
    $('tagLv').onclick = (e) => { if (e.target.dataset.l) { st.tagLevel = e.target.dataset.l; st.dimSort = null; refresh(); } };
    $('tagS').onclick = (e) => { if (e.target.dataset.s !== undefined) { st.tagSent = e.target.dataset.s; refresh(); } };
    v.querySelectorAll('[data-tagv]').forEach((el) => (el.onclick = () => {
      const i = levels.indexOf(st.tagLevel);
      st.filters[st.tagLevel] = new Set([el.dataset.tagv]);
      if (i < levels.length - 1) st.tagLevel = levels[i + 1];
      renderFilterBar(); refresh();
    }));
    bindActs(v); bindSort(v, 'tag', st.metric);
  }

  // ---------- 交叉透视 ----------
  function renderCross() {
    const ds = st.ds, x = S.cross(ds, st.idx, st.xRow, st.xCol);
    const v = $('v-cross');
    const sel = (id, cur) => `<select id="${id}">${ds.dims.map((d) => `<option ${d === cur ? 'selected' : ''}>${d}</option>`).join('')}</select>`;
    const ctrls = `行 ${sel('xRow', st.xRow)} × 列 ${sel('xCol', st.xCol)}
      <div class="seg" id="xMode">${[['val', '数值'], ['row', '行占比'], ['col', '列占比']].map(([k, n]) => `<button data-x="${k}" class="${k === st.xMode ? 'on' : ''}">${n}</button>`).join('')}</div>
      <select id="xTop">${[10, 15, 30, 100].map((n) => `<option value="${n}" ${n === st.xTop ? 'selected' : ''}>列 Top ${n}</option>`).join('')}</select>`;
    if (!x) { v.innerHTML = '<div class="panel">缺少维度</div>'; return; }
    const M = st.metric, { A, B, nB, cell, rowT, colT } = x;
    const allR = [...A.dict.keys()].filter((a) => rowT[M][a] && (st.showEmpty || A.dict[a])).sort((a, b) => rowT[M][b] - rowT[M][a]);
    const rIdx = pageSlice('cross', allR, 25);
    let cIdx = [...B.dict.keys()].filter((b) => colT[M][b] && (st.showEmpty || B.dict[b]));
    if (TIME_DIMS.includes(st.xCol)) cIdx.sort((a, b) => B.dict[a].localeCompare(B.dict[b])); else cIdx.sort((a, b) => colT[M][b] - colT[M][a]);
    const totalCols = cIdx.length; cIdx = cIdx.slice(0, st.xTop);
    const cellV = (a, b) => cell[M][a * nB + b];
    const disp = (a, b) => {
      const c = cellV(a, b);
      if (st.xMode === 'row') return rowT[M][a] ? c / rowT[M][a] : 0;
      if (st.xMode === 'col') return colT[M][b] ? c / colT[M][b] : 0;
      return c;
    };
    let max = 0; allR.forEach((a) => cIdx.forEach((b) => (max = Math.max(max, disp(a, b)))));
    const show = (n) => (st.xMode === 'val' ? fmt(n) : (n * 100).toFixed(1) + '%');
    const ramp = ['#f4f8fe', '#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
    const color = (n) => { if (!n) return ''; const t = Math.min(1, n / (max || 1)); const i = Math.min(ramp.length - 1, Math.ceil(t * (ramp.length - 1))); return `background:${ramp[i]};color:${i >= 4 ? '#fff' : 'var(--text)'}`; };
    const nm = (d, c) => d.dict[c] || '(空)';
    const unit = st.xMode === 'val' ? mName() : st.xMode === 'row' ? '行占比' : '列占比';
    st.tables.cross = { name: `交叉-${st.xRow}x${st.xCol}`, aoa: [[`${st.xRow} \\ ${st.xCol}（${unit}）`].concat(cIdx.map((b) => nm(B, b)), ['合计'])]
      .concat(allR.map((a) => [nm(A, a)].concat(cIdx.map((b) => st.xMode === 'val' ? cellV(a, b) : show(disp(a, b))), [rowT[M][a]]))) };
    st.concl = `${esc(st.xRow)} × ${esc(st.xCol)}：${allR.length} 行 × ${totalCols} 列，颜色越深数值越大`;
    v.innerHTML = `<div class="panel">${head('cross', '交叉透视', `${unit} · 点击单元格同时筛选两个维度${totalCols > cIdx.length ? ` · 列只显示前 ${cIdx.length} 个（共 ${totalCols} 个）` : ''}`, ctrls)}
      <div class="xwrap"><table class="xt"><thead><tr><th class="rh">${st.xRow} \\ ${st.xCol}</th>${cIdx.map((b) => `<th title="${esc(nm(B, b))}">${esc(nm(B, b))}</th>`).join('')}<th class="tot">合计</th></tr></thead>
      <tbody>${rIdx.map((a) => `<tr><td class="rh" title="${esc(nm(A, a))}">${esc(nm(A, a))}</td>${cIdx.map((b) => {
        const d = disp(a, b);
        return `<td style="${color(d)}" data-a="${esc(A.dict[a])}" data-b="${esc(B.dict[b])}" data-tip="${esc(nm(A, a))} × ${esc(nm(B, b))}<br>${mName()} ${fmt(cellV(a, b))}<br>行占比 ${pct(cellV(a, b), rowT[M][a])} · 列占比 ${pct(cellV(a, b), colT[M][b])}">${d ? show(d) : ''}</td>`;
      }).join('')}<td class="tot">${fmt(rowT[M][a])}</td></tr>`).join('')}</tbody></table></div>${pagerHtml('cross', allR.length, 25)}</div>`;
    $('xRow').onchange = (e) => { st.xRow = e.target.value; refresh(); };
    $('xCol').onchange = (e) => { st.xCol = e.target.value; refresh(); };
    $('xMode').onclick = (e) => { if (e.target.dataset.x) { st.xMode = e.target.dataset.x; refresh(); } };
    $('xTop').onchange = (e) => { st.xTop = +e.target.value; refresh(); };
    v.querySelectorAll('td[data-a]').forEach((td) => (td.onclick = () => {
      st.filters[st.xRow] = new Set([td.dataset.a]); st.filters[st.xCol] = new Set([td.dataset.b]);
      renderFilterBar(); refresh();
    }));
    bindActs(v);
  }

  // ---------- 原声明细（分页） ----------
  let _dd = null;
  function detailData(idx) {
    // 翻页时命中行不变，复用上次结果
    if (!idx && _dd && _dd.idx === st.idx && _dd.ds === st.ds) return _dd.list;
    const full = !idx, ds = st.ds, by = new Map();
    idx = idx || st.idx;
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k], r = ds.rows[i], id = ds.id.codes[i];
      let o = by.get(id);
      if (!o) by.set(id, (o = { r, id, models: new Set(), tags: new Map() }));
      if (r['型号']) o.models.add(r['型号']);
      const t = r['全局标签'] || r['三级标签'] || r['二级标签'] || r['一级标签'];
      if (t) o.tags.set(t, r['标签情感'] || '');
    }
    const list = [...by.values()].sort((a, b) => String(b.r['发布时间']).localeCompare(String(a.r['发布时间'])));
    if (full) _dd = { idx: st.idx, ds: st.ds, list };
    return list;
  }
  // 抖音等平台的标题就是正文（去掉换行），标题和正文重复时不再显示标题
  const squash = (t) => String(t || '').replace(/[\s\u3000]+/g, '');
  function showTitle(r) {
    const t = squash(r['标题']), c = squash(r['消息内容']);
    if (!t) return false;
    if (!c) return true;
    return !(c.startsWith(t) || t.startsWith(c) || (t.length > 30 && c.includes(t.slice(0, 30))));
  }
  // ---------- 海外原声翻译 ----------
  // 优先用导出里自带的「翻译后的内容标题 / 翻译后的结果 / 翻译后的ASR」；没有时可用浏览器本地翻译（Chrome 新版，数据不出本机）
  const cjk = (t) => { const x = String(t || '').replace(/[\s\d\p{P}\p{S}]/gu, ''); if (!x) return true; const n = (x.match(/[\u4e00-\u9fff]/g) || []).length; return n / x.length > 0.3; };
  const isZh = (r) => { const l = String(r['消息语种'] || ''); if (l) return /中|zh|chinese/i.test(l); return cjk(r['标题']) && cjk(r['消息内容']); };
  function trOf(r) {
    if (isZh(r)) return null;
    const t = String(r['翻译后的内容标题'] || '').trim(), c = String(r['翻译后的结果'] || r['翻译后的ASR'] || '').trim();
    const same = (a, b) => squash(a) === squash(b);
    return { title: t && !same(t, r['标题']) ? t : '', text: c && !same(c, r['消息内容']) ? c : '' };
  }
  const localTr = {}; // Id → 本地翻译结果
  const canLocal = () => typeof self.Translator !== 'undefined' && typeof self.LanguageDetector !== 'undefined';
  async function translateLocal(text) {
    const det = await self.LanguageDetector.create(), [best] = await det.detect(text);
    const src = best && best.detectedLanguage && best.detectedLanguage !== 'und' ? best.detectedLanguage : 'en';
    if (src.startsWith('zh')) return text;
    const tr = await self.Translator.create({ sourceLanguage: src, targetLanguage: 'zh' });
    return tr.translate(text);
  }
  // 原声列表（详情页与安全事件页共用）
  function voiceList(list, pgId, size, opts = {}) {
    const shown = pageSlice(pgId, list, size), all = !!st.expandAll;
    const kw = st.kw ? st.kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
    const hl = (t) => { const e = esc(t); return kw ? e.replace(new RegExp(kw, 'gi'), (m) => `<mark>${m}</mark>`) : e; };
    const mark = opts.mark || (() => false);
    return `<div class="vlist" data-vl="${pgId}">${shown.map((o, i) => `<div class="vitem" data-i="${i}">
        <div class="vmeta"><span>${esc(o.r['发布时间'])}</span><span>${esc(o.r['平台'])}</span>${o.r['消息语种'] && !isZh(o.r) ? `<span>${esc(o.r['消息语种'])}</span>` : ''}${o.r['国家'] ? `<span>${esc(o.r['国家'])}</span>` : ''}${o.r['消息类型'] ? `<span>${esc(o.r['消息类型'])}</span>` : ''}<b>${esc([...o.models].join('、') || o.r['品牌'] || '')}</b><span>${esc(o.r['用户名'])}</span>
          ${st.ds.hasInter ? `<span>互动 ${fmt(st.ds.inter[o.id])}</span>` : ''}
          <span class="vops"><button class="link vcopy" title="复制标题、正文、链接">复制原文</button>${o.r['链接'] ? `<a href="${esc(o.r['链接'])}" target="_blank" rel="noopener" title="原帖可能已删除，正文以本页为准">原文 ↗</a>` : ''}</span></div>
        ${(() => {
          const tr = trOf(o.r), lt = localTr[o.r['Id']], mode = st.lang || 'both';
          const trT = tr && tr.title, trC = tr && (tr.text || lt);
          const orig = `${showTitle(o.r) ? `<div class="vtitle">${hl(o.r['标题'])}</div>` : ''}<div class="vtext ${all ? '' : 'clamp'}">${hl(o.r['消息内容'])}</div>`;
          if (!tr) return orig;
          if (!trT && !trC) return orig + (canLocal() ? `<button class="link vtr" data-tr="${i}">翻译成中文（本地）</button>` : '<span class="muted">无译文</span>');
          const trans = `<div class="vtrans"><em>译文${lt && !tr.text ? '（本地翻译）' : ''}</em>${trT ? `<div class="vtitle">${hl(trT)}</div>` : ''}${trC ? `<div class="vtext ${all ? '' : 'clamp'}">${hl(trC)}</div>` : ''}</div>`;
          if (mode === 'tr') return trans;
          if (mode === 'orig') return orig;
          return orig + trans;
        })()}
        <button class="link vmore hidden">展开全文 ▾</button>
        <div class="vtags">${[...o.tags].map(([t, s]) => `<span class="vtag ${s === '正面' ? 'p' : s === '负面' ? 'n' : ''} ${mark(t) ? 'hl' : ''}">${esc(t)}</span>`).join('')}</div></div>`).join('') || '<div class="hint">无数据</div>'}</div>
      ${pagerHtml(pgId, list.length, size)}`;
  }
  function bindVoices(root, list, pgId, size) {
    const off = (st.pg[pgId] || 0) * size;
    root.querySelectorAll(`[data-vl="${pgId}"] .vitem`).forEach((it) => {
      const txs = [...it.querySelectorAll('.vtext')], btn = it.querySelector('.vmore');
      if (txs.some((tx) => tx.classList.contains('clamp') && tx.scrollHeight > tx.clientHeight + 2)) btn.classList.remove('hidden');
      btn.onclick = () => { let c = true; txs.forEach((tx) => (c = tx.classList.toggle('clamp'))); btn.textContent = c ? '展开全文 ▾' : '收起 ▴'; };
      const tb = it.querySelector('.vtr');
      if (tb) tb.onclick = async () => {
        const o = list[off + +it.dataset.i]; tb.textContent = '翻译中…（首次需下载语言包）'; tb.disabled = true;
        try { localTr[o.r['Id']] = await translateLocal([o.r['标题'], o.r['消息内容']].filter(Boolean).join('\n')); const keep = st.pg; renderPage(); st.pg = keep; }
        catch (e) { tb.textContent = '本地翻译不可用：' + e.message; }
      };
      it.querySelector('.vcopy').onclick = () => {
        const o = list[off + +it.dataset.i];
        const tr = trOf(o.r), trText = tr ? [tr.title, tr.text || localTr[o.r['Id']]].filter(Boolean).join('\n') : '';
        const text = [showTitle(o.r) ? o.r['标题'] : '', o.r['消息内容'], trText ? '【译文】' + trText : '', `—— ${o.r['用户名'] || ''} ${o.r['发布时间'] || ''} ${o.r['平台'] || ''}`, o.r['链接']].filter(Boolean).join('\n');
        const done = () => App.toast('已复制原文');
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done)); else fallbackCopy(text, done);
      };
    });
  }
  const detailTable = (list) => [['Id', '发布时间', '平台', '国家', '品牌', '型号', '标题', '消息内容', '消息语种', '译文标题', '译文', '标签（情感）', '消息情感', '互动量', '链接']]
    .concat(list.map((o) => [o.r['Id'], o.r['发布时间'], o.r['平台'], o.r['国家'], o.r['品牌'], [...o.models].join('；'), o.r['标题'], o.r['消息内容'],
      o.r['消息语种'] || '', (trOf(o.r) || {}).title || '', ((t) => (t ? t.text || localTr[o.r['Id']] || '' : ''))(trOf(o.r)),
      [...o.tags].map(([t, s]) => `${t}(${s})`).join('；'), o.r['消息情感'], st.ds.hasInter ? st.ds.inter[o.id] : '', o.r['链接']]));
  function renderDetail() {
    const list = detailData(), all = !!st.expandAll;
    st.tables.detail = { name: '原声明细', aoa: detailTable(list) };
    const anyTr = list.some((o) => !isZh(o.r));
    const lang = anyTr ? `<div class="seg" id="langSel">${[['both', '原文+译文'], ['tr', '只看译文'], ['orig', '只看原文']].map(([k, n]) => `<button data-l="${k}" class="${(st.lang || 'both') === k ? 'on' : ''}">${n}</button>`).join('')}</div>` : '';
    const toggle = lang + `<div class="seg" id="expAll"><button data-e="0" class="${all ? '' : 'on'}">摘要</button><button data-e="1" class="${all ? 'on' : ''}">全部展开</button></div>`;
    st.concl = `共 ${list.length.toLocaleString()} 条消息，按发布时间倒序；导出为全部消息`;
    const v = $('v-detail');
    v.innerHTML = `<div class="panel">${head('detail', '原声明细', '每页 20 条 · 原帖删除也能看到全文', toggle)}${voiceList(list, 'detail', 20)}</div>`;
    bindVoices(v, list, 'detail', 20);
    if ($('langSel')) $('langSel').onclick = (e) => { if (e.target.dataset.l) { st.lang = e.target.dataset.l; const keep = st.pg; renderPage(); st.pg = keep; } };
    $('expAll').onclick = (e) => { if (e.target.dataset.e !== undefined) { st.expandAll = e.target.dataset.e === '1'; const keep = st.pg; renderPage(); st.pg = keep; } };
    bindActs(v);
  }
  function fallbackCopy(text, done) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }

  // ---------- 导出全部 ----------
  function exportAll() {
    const keep = st.view, keepPg = st.pg, sheets = [];
    const cond = [['筛选条件', '值'], ['口径', mName()], ['标签视角', st.tagView], ['好评率口径', st.ds.msgSentSrc]].concat(Object.entries(st.filters).map(([d, s]) => [d, [...s].join('；')]));
    if (st.kw) cond.push(['关键词', st.kw]);
    if (st.idSet) cond.push(['帖子关联', st.idLabel]);
    cond.push(['命中消息数', st.m.n], ['命中标签量', st.k.tag]);
    sheets.push(['筛选条件', cond]);
    App.busy && App.busy(true, '正在汇总所有页面…');
    setTimeout(() => {
      try {
        st.tables = {};
        for (const p of PAGES) { if (!VIEWS_R[p.id]) continue; st.view = p.id; try { VIEWS_R[p.id](); } catch (e) { console.error(e); } }
        st.view = keep; st.pg = keepPg; renderPage();
        [...new Set(Object.values(st.tables))].forEach((t) => sheets.push([t.name, t.aoa]));
        App.exportSheets(sheets, `${App.fileName || 'VOC'}-统计`);
        App.toast('已导出 ' + sheets.length + ' 个工作表');
      } finally { App.busy && App.busy(false); }
    }, 30);
  }

  // ---------- 视图注册 & 对外接口 ----------
  const VIEWS_R = { summary: renderSummary, dist: renderDist, dim: renderDim, tag: renderTag, cross: renderCross, detail: renderDetail };
  const handlers = {};
  const API = window.VOCStatsUI = {
    st, S, esc, fmt, pct, p1, net, head, bindActs, bindDrill, lv, lvName, lvLabel, mName, refresh, renderPage, renderFilterBar, showView,
    pageSlice, pagerHtml, delta, prevPeriod, barPanel, detailData, detailTable, voiceList, bindVoices, allIdx: () => allIdx(),
    register(name, fn) { VIEWS_R[name] = fn; },
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
    emit(ev) { (handlers[ev] || []).forEach((f) => f()); },
    baseIdx(omit) {
      const f = Object.assign({}, st.filters); (omit || []).forEach((d) => delete f[d]);
      return S.filter(st.ds, f, st.kw, st.idSet);
    },
    setIdFilter(ids, label) { st.idSet = ids; st.idLabel = label; renderFilterBar(); showView('detail'); },
    addFilter, setFilter,
  };

  // ---------- 悬浮提示 ----------
  const tip = $('tip');
  document.addEventListener('mousemove', (e) => {
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (!el) { tip.classList.remove('on'); return; }
    tip.innerHTML = el.dataset.tip; tip.classList.add('on');
    const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8), y = e.clientY + 16 + tip.offsetHeight > innerHeight ? e.clientY - tip.offsetHeight - 10 : e.clientY + 16;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  });
})();
