/* 统计分析页 */
(function () {
  const $ = (id) => document.getElementById(id);
  const App = window.VOCApp, S = window.VOCStats, esc = App.esc;
  const lv = () => (S.VIEWS[st.tagView] || ['全局标签']).filter((c) => st.ds.cols[c]);
  const mainFilters = () => ['月份', '平台', '本竞品', '三级品类', '品牌', '型号', ...lv().filter((c) => c !== '全局标签').slice(0, 2), '标签情感'];
  const lvName = (c) => c.replace(/^(产品维度|产品力|用研场景|场景|品牌)/, '');
  const TIME_DIMS = ['月份', '周', '日期'];
  const fmt = (n) => (n >= 10000 ? (n / 10000).toFixed(n >= 100000 ? 0 : 1) + '万' : Math.round(n).toLocaleString());
  const pct = (a, b) => (b ? (a / b * 100).toFixed(1) + '%' : '-');

  const st = {
    ds: null, idx: null, k: null, filters: {}, kw: '', metric: 'msg', view: 'overview',
    trendBy: '月份', dim: '型号', dimSort: null, tagLevel: '全局标签', tagSent: '', tagTop: 50,
    xRow: '型号', xCol: '全局标签', xMode: 'val', xTop: 15, tables: {}, showEmpty: false,
    tagView: '产品维度', idSet: null, idLabel: '',
  };
  const val = (r) => (st.metric === 'msg' ? r.msg : r.tag);
  const mName = () => (st.metric === 'msg' ? '消息数' : '标签量');

  // ---------- 数据接入 ----------
  App.onData((res) => {
    st.ds = S.build(res.rows, res.header); st.filters = {}; st.kw = ''; $('kw').value = ''; st.idSet = null;
    st.tagView = st.ds.views.includes(res.report.defaultView) ? res.report.defaultView : (st.ds.views[0] || '');
    $('tagView').innerHTML = st.ds.views.map((v) => `<option ${v === st.tagView ? 'selected' : ''}>${v}</option>`).join('') || '<option>无</option>';
    st.tagLevel = lv()[0] || '全局标签'; st.xCol = st.tagLevel;
    API.emit('data');
    const has = (d) => st.ds.cols[d];
    if (!has(st.dim)) st.dim = st.ds.dims[0];
    if (!has('月份')) st.trendBy = st.ds.dims.find((d) => TIME_DIMS.includes(d)) || '月份';
    // 只有一个月的数据时，趋势默认按日
    if (has('月份') && has('日期') && st.ds.cols['月份'].dict.filter(Boolean).length < 2) st.trendBy = '日期';
    $('statsEmpty').classList.add('hidden'); $('statsBody').classList.remove('hidden');
    renderFilterBar(); refresh();
  });
  $('statsUpload').onclick = App.upload;

  // ---------- 筛选栏 ----------
  function renderFilterBar() {
    const dims = mainFilters().filter((d) => st.ds.cols[d]);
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
      if (!set.size) continue;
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
    // 切换视角：清掉旧视角的标签筛选
    (S.VIEWS[st.tagView] || []).forEach((c) => { if (c !== '全局标签') delete st.filters[c]; });
    st.tagView = e.target.value; st.tagLevel = lv()[0]; st.xCol = lv()[0]; st.dimSort = null;
    renderFilterBar(); refresh();
  };
  $('metric').onclick = (e) => {
    const m = e.target.dataset.m; if (!m) return;
    st.metric = m; st.dimSort = null;
    $('metric').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
    refresh();
  };
  $('showEmpty').onchange = (e) => { st.showEmpty = e.target.checked; refresh(); };
  $('vtabs').onclick = (e) => { const v = e.target.dataset.v; if (v) showView(v); };
  function showView(v) {
    st.view = v;
    $('vtabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    document.querySelectorAll('.view').forEach((s) => s.classList.toggle('hidden', s.id !== 'v-' + v));
    refresh();
  }

  let _all; const allIdx = () => (_all && _all.ds === st.ds ? _all.idx : (_all = { ds: st.ds, idx: S.filter(st.ds, {}, '') }).idx);

  // ---------- 主刷新 ----------
  function refresh() {
    const t0 = performance.now();
    st.idx = S.filter(st.ds, st.filters, st.kw, st.idSet);
    st.detailN = 200;
    st.k = S.kpis(st.ds, st.idx);
    renderKpis();
    VIEWS_R[st.view]();
    $('speed').textContent = `命中 ${st.idx.length.toLocaleString()} 行 · 计算 ${(performance.now() - t0).toFixed(1)} ms`;
  }

  function renderKpis() {
    const k = st.k, tot = k.sent.正面 + k.sent.中性 + k.sent.负面;
    const all = S.kpis(st.ds, allIdx());
    $('kpis').innerHTML = [
      ['消息数', fmt(k.msg), `占全部 ${pct(k.msg, all.msg)}`],
      ['标签量', fmt(k.tag), `平均每条消息 ${(k.msg ? k.tag / k.msg : 0).toFixed(1)} 个`],
      ['正面占比', pct(k.sent.正面, tot), `正面标签 ${fmt(k.sent.正面)}`],
      ['负面占比', pct(k.sent.负面, tot), `负面标签 ${fmt(k.sent.负面)}`],
      ['涉及型号', fmt(k.models), `涉及品牌 ${fmt(k.brands)} 个`],
    ].map(([l, n, d]) => `<div class="kpi"><div class="l">${l}</div><div class="n">${n}</div><div class="d">${d}</div></div>`).join('');
  }

  // ---------- 通用组件 ----------
  const head = (id, title, sub, extra = '') =>
    `<div class="ph"><h3>${title}</h3><span class="sub2">${sub || ''}</span><div class="acts">${extra}
      <button class="act-btn" data-copy="${id}">复制</button><button class="act-btn" data-xls="${id}">导出</button></div></div>`;
  function bindActs(root) {
    root.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = () => App.copyTSV(st.tables[b.dataset.copy].aoa)));
    root.querySelectorAll('[data-xls]').forEach((b) => (b.onclick = () => {
      const t = st.tables[b.dataset.xls]; App.exportSheets([[t.name, t.aoa]], `${App.fileName || 'VOC'}-${t.name}`);
    }));
  }
  const sentTrack = (r, w) => { // w: 0~1 总长度
    const tot = r.posT + r.neuT + r.negT;
    if (st.metric === 'msg' || !tot) return `<div class="track" style="width:${w * 100}%"><div class="seg-f f-acc" style="flex:1"></div></div>`;
    return `<div class="track" style="width:${w * 100}%">` +
      [['pos', r.posT], ['neu', r.neuT], ['neg', r.negT]].filter(([, v]) => v).map(([c, v]) => `<div class="seg-f f-${c}" style="flex:${v}"></div>`).join('') + '</div>';
  };
  const tipOf = (r) => `${esc(r.key)}<br>消息数 ${fmt(r.msg)}（${pct(r.msg, st.k.msg)}）<br>标签量 ${fmt(r.tag)}<br>正面 ${fmt(r.posT)} · 中性 ${fmt(r.neuT)} · 负面 ${fmt(r.negT)}`;
  const legend = () => (st.metric === 'tag'
    ? `<div class="legend"><span><i style="background:var(--pos)"></i>正面</span><span><i style="background:var(--neu)"></i>中性</span><span><i style="background:var(--neg)"></i>负面</span></div>` : '');

  function barPanel(id, title, dim, rows, top, sub) {
    rows = rows.slice().sort((a, b) => val(b) - val(a));
    const shown = rows.slice(0, top), max = Math.max(1, ...shown.map(val));
    st.tables[id] = { name: title, aoa: [[dim, '消息数', '消息占比', '标签量', '正面标签', '中性标签', '负面标签']]
      .concat(rows.map((r) => [r.key, r.msg, pct(r.msg, st.k.msg), r.tag, r.posT, r.neuT, r.negT])) };
    return `<div class="panel">${head(id, title, sub || `按${mName()} · 共 ${rows.length} 项`)}
      <div class="bars">${shown.map((r) => `<div class="bar-row" data-f="${dim}" data-v="${esc(r.raw)}" data-tip="${tipOf(r)}">
        <div class="k">${esc(r.key)}</div><div>${sentTrack(r, val(r) / max)}</div>
        <div class="v">${fmt(val(r))}<i>${st.metric === 'msg' ? pct(r.msg, st.k.msg) : ''}</i></div></div>`).join('') || '<div class="hint">无数据</div>'}</div></div>`;
  }
  function bindDrill(root) {
    root.querySelectorAll('[data-f]').forEach((el) => (el.onclick = () => addFilter(el.dataset.f, el.dataset.v)));
  }

  // ---------- 总览 ----------
  function renderOverview() {
    const ds = st.ds, idx = st.idx, has = (d) => ds.cols[d];
    const tdims = TIME_DIMS.filter(has);
    let html = '';
    if (tdims.length) {
      const rows = S.byDim(ds, idx, st.trendBy).filter((r) => r.raw);
      rows.sort((a, b) => a.raw.localeCompare(b.raw));
      st.tables.trend = { name: '趋势-' + st.trendBy, aoa: [[st.trendBy, '消息数', '标签量', '正面标签', '中性标签', '负面标签', '负面率']]
        .concat(rows.map((r) => [r.key, r.msg, r.tag, r.posT, r.neuT, r.negT, pct(r.negT, r.posT + r.neuT + r.negT)])) };
      const sel = `<div class="seg" id="trendBy">${tdims.map((d) => `<button data-t="${d}" class="${d === st.trendBy ? 'on' : ''}">按${d === '日期' ? '日' : d === '月份' ? '月' : '周'}</button>`).join('')}</div>`;
      html += `<div class="panel">${head('trend', '声量趋势', `按${mName()}`, legend() + sel)}${trendSvg(rows)}</div>`;
    }
    const lv3 = '全局标签', l1 = lv()[0];
    // 负面面板跟随情感筛选：筛选里不含负面时不强行显示负面
    const sf = st.filters['标签情感'], negOk = !sf || sf.has('负面');
    const negRows = has('标签情感') && negOk ? S.byDim(ds, S.filter(ds, Object.assign({}, st.filters, { 标签情感: new Set(['负面']) }), st.kw, st.idSet), lv3) : [];
    html += '<div class="g2">' +
      (has('平台') ? barPanel('p_plat', '平台分布', '平台', S.byDim(ds, idx, '平台'), 10) : '') +
      (has('三级品类') ? barPanel('p_cat', '品类分布', '三级品类', S.byDim(ds, idx, '三级品类').filter((r) => r.raw), 10) : '') +
      (has('型号') ? barPanel('p_model', '型号 Top 10', '型号', S.byDim(ds, idx, '型号').filter((r) => r.raw), 10) : '') +
      (has('品牌') ? barPanel('p_brand', '品牌 Top 10', '品牌', S.byDim(ds, idx, '品牌').filter((r) => r.raw), 10) : '') +
      (l1 && l1 !== '全局标签' ? barPanel('p_tag1', `${l1} Top 10`, l1, S.byDim(ds, idx, l1).filter((r) => r.raw), 10, `${st.tagView}视角 · 按${mName()}`) : '') +
      (has('标签情感') ? barPanel('p_neg', '负面标签 Top 10', lv3, negRows.filter((r) => r.raw), 10, negOk ? '质量关注 · 仅负面全局标签' : '当前「标签情感」筛选不含负面') : '') +
      '</div>';
    const v = $('v-overview'); v.innerHTML = html;
    bindActs(v); bindDrill(v);
    const tb = $('trendBy'); if (tb) tb.onclick = (e) => { if (e.target.dataset.t) { st.trendBy = e.target.dataset.t; refresh(); } };
    v.querySelectorAll('.bar-row[data-f="' + lv3 + '"]').forEach((el) => { if (el.closest('.panel').querySelector('[data-copy="p_neg"]')) el.onclick = () => { st.filters['标签情感'] = new Set(['负面']); addFilter(lv3, el.dataset.v); }; });
    v.querySelectorAll('.hit').forEach((el) => (el.onclick = () => addFilter(st.trendBy, el.dataset.v)));
  }

  function trendSvg(rows) {
    if (!rows.length) return '<div class="hint">无时间数据</div>';
    const W = 1300, H = 240, L = 44, R = 10, T = 14, B = 28;
    const tag = st.metric === 'tag';
    const max = Math.max(1, ...rows.map(val));
    const nice = (m) => { const p = Math.pow(10, Math.floor(Math.log10(m))); return Math.ceil(m / p / (m / p > 5 ? 2 : 1)) * p * (m / p > 5 ? 2 : 1); };
    const top = nice(max), sy = (v) => T + (H - T - B) * (1 - v / top);
    const bw = (W - L - R) / rows.length, w = Math.min(48, bw * 0.62);
    let g = '';
    for (let i = 0; i <= 4; i++) { const v = top * i / 4, y = sy(v); g += `<line class="gl" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="ax" x="${L - 6}" y="${y + 4}" text-anchor="end">${fmt(v)}</text>`; }
    const every = Math.ceil(rows.length / 16);
    rows.forEach((r, i) => {
      const x = L + bw * i + (bw - w) / 2;
      if (tag) {
        let y0 = sy(0); const segs = [['var(--neg)', r.negT], ['var(--neu)', r.neuT], ['var(--pos)', r.posT]].filter(([, v]) => v);
        const other = r.tag - r.posT - r.neuT - r.negT; if (other > 0) segs.unshift(['#9aa0a6', other]);
        segs.forEach(([c, v], j) => {
          const h = (H - T - B) * v / top, y = y0 - h;
          const last = j === segs.length - 1;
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
    return `<svg class="trend" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${g}</svg>`;
  }

  // ---------- 维度分析 ----------
  function sortable(id, cols, rows, defKey) {
    const key = st.dimSort && st.dimSort.id === id ? st.dimSort : { id, k: defKey, d: -1 };
    rows.sort((a, b) => (typeof a[key.k] === 'string' ? a[key.k].localeCompare(b[key.k]) : a[key.k] - b[key.k]) * key.d);
    return { key, th: cols.map(([k, n, cls]) => `<th class="${cls || ''} ${k === key.k ? 'sorted' : ''}" data-sort="${k}">${n}${k === key.k ? (key.d < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('') };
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
    const rows = dimRows(st.dim, st.idx);
    const defKey = st.metric;
    const { th } = sortable('dim', [['key', st.dim], ['msg', '消息数', 'r'], ['share', '消息占比', 'r'], ['tag', '标签量', 'r'],
      ['posT', '正面', 'r'], ['neuT', '中性', 'r'], ['negT', '负面', 'r'], ['negRate', '负面率', 'r'], ['', '情感构成']], rows, defKey);
    const max = Math.max(1, ...rows.map(val));
    st.tables.dim = { name: '维度分析-' + st.dim, aoa: [[st.dim, '消息数', '消息占比', '标签量', '正面', '中性', '负面', '负面率']]
      .concat(rows.map((r) => [r.key, r.msg, pct(r.msg, st.k.msg), r.tag, r.posT, r.neuT, r.negT, (r.negRate * 100).toFixed(1) + '%'])) };
    const opts = st.ds.dims.map((d) => `<option ${d === st.dim ? 'selected' : ''}>${d}</option>`).join('');
    const v = $('v-dim');
    v.innerHTML = `<div class="panel">${head('dim', '维度分析', `共 ${rows.length} 项 · 点击名称加入筛选`, `<select id="dimSel">${opts}</select>`)}
      <div class="scroll"><table class="vt"><thead><tr>${th}</tr></thead><tbody>${rows.map((r) => `<tr>
        <td class="k" data-f="${st.dim}" data-v="${esc(r.raw)}" title="${esc(r.key)}">${esc(r.key)}</td>
        <td class="r"><div class="minibar" style="justify-content:flex-end"><div class="track" style="width:${val(r) / max * 80}px;flex:none;min-width:0">${st.metric === 'msg' ? '<div class="seg-f f-acc" style="flex:1"></div>' : ''}</div>${fmt(r.msg)}</div></td>
        <td class="r">${pct(r.msg, st.k.msg)}</td><td class="r">${fmt(r.tag)}</td>
        <td class="r">${fmt(r.posT)}</td><td class="r">${fmt(r.neuT)}</td><td class="r">${fmt(r.negT)}</td>
        <td class="r ${r.negRate >= 0.3 && r.negT >= 3 ? 'neg-hi' : ''}">${(r.negRate * 100).toFixed(1)}%</td><td>${sentCell(r)}</td></tr>`).join('')}</tbody></table></div></div>`;
    $('dimSel').onchange = (e) => { st.dim = e.target.value; st.dimSort = null; refresh(); };
    bindActs(v); bindDrill(v); bindSort(v, 'dim', defKey);
  }

  // ---------- 标签排行 ----------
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
    const shown = rows.slice(0, st.tagTop);
    st.tables.tag = { name: '标签排行-' + st.tagLevel + (st.tagSent ? '-' + st.tagSent : ''), aoa: [['排名', st.tagLevel, '上级标签', '消息数', '提及率', '标签量', '正面', '中性', '负面', '负面率']]
      .concat(rows.map((r, i) => [i + 1, r.key, r.path, r.msg, pct(r.msg, st.k.msg), r.tag, r.posT, r.neuT, r.negT, (r.negRate * 100).toFixed(1) + '%'])) };
    const lvSel = `<div class="seg" id="tagLv">${levels.map((l) => `<button data-l="${l}" class="${l === st.tagLevel ? 'on' : ''}">${l === '全局标签' ? '全局' : lvName(l)}</button>`).join('')}</div>`;
    const sSel = `<div class="seg" id="tagS">${['', '正面', '中性', '负面'].map((s) => `<button data-s="${s}" class="${s === st.tagSent ? 'on' : ''}">${s || '全部'}</button>`).join('')}</div>`;
    const topSel = `<select id="tagTop">${[20, 50, 100, 1000].map((n) => `<option value="${n}" ${n === st.tagTop ? 'selected' : ''}>${n === 1000 ? '全部' : 'Top ' + n}</option>`).join('')}</select>`;
    const v = $('v-tag');
    v.innerHTML = `<div class="panel">${head('tag', `标签排行 · ${st.tagView}`, `提及率 = 提及该标签的消息数 / 筛选后消息数 · 点击标签下钻`, lvSel + sSel + topSel)}
      <div class="scroll"><table class="vt"><thead><tr>${th}</tr></thead><tbody>${shown.map((r, i) => `<tr>
        <td class="rank">${i + 1}</td><td class="k" data-tagv="${esc(r.raw)}" title="${esc(r.key)}">${esc(r.key)}</td><td class="path">${esc(r.path)}</td>
        <td class="r">${fmt(r.msg)}</td><td class="r">${pct(r.msg, st.k.msg)}</td><td class="r">${fmt(r.tag)}</td>
        <td class="r ${r.negRate >= 0.3 && r.negT >= 3 ? 'neg-hi' : ''}">${(r.negRate * 100).toFixed(1)}%</td><td style="width:200px">${sentCell(r)}</td></tr>`).join('') || '<tr><td colspan="8" class="hint">无数据</td></tr>'}</tbody></table></div></div>`;
    $('tagLv').onclick = (e) => { if (e.target.dataset.l) { st.tagLevel = e.target.dataset.l; st.dimSort = null; refresh(); } };
    $('tagS').onclick = (e) => { if (e.target.dataset.s !== undefined) { st.tagSent = e.target.dataset.s; refresh(); } };
    $('tagTop').onchange = (e) => { st.tagTop = +e.target.value; refresh(); };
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
    const rIdx = [...A.dict.keys()].filter((a) => rowT[M][a] && (st.showEmpty || A.dict[a])).sort((a, b) => rowT[M][b] - rowT[M][a]).slice(0, 200);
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
    let max = 0; rIdx.forEach((a) => cIdx.forEach((b) => (max = Math.max(max, disp(a, b)))));
    const show = (n) => (st.xMode === 'val' ? fmt(n) : (n * 100).toFixed(1) + '%');
    const ramp = ['#f4f8fe', '#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
    const color = (n) => { if (!n) return ''; const t = Math.min(1, n / (max || 1)); const i = Math.min(ramp.length - 1, Math.ceil(t * (ramp.length - 1))); return `background:${ramp[i]};color:${i >= 4 ? '#fff' : 'var(--text)'}`; };
    const nm = (d, c) => d.dict[c] || '(空)';
    const unit = st.xMode === 'val' ? mName() : st.xMode === 'row' ? '行占比' : '列占比';
    st.tables.cross = { name: `交叉-${st.xRow}x${st.xCol}`, aoa: [[`${st.xRow} \\ ${st.xCol}（${unit}）`].concat(cIdx.map((b) => nm(B, b)), ['合计'])]
      .concat(rIdx.map((a) => [nm(A, a)].concat(cIdx.map((b) => st.xMode === 'val' ? cellV(a, b) : show(disp(a, b))), [rowT[M][a]]))) };
    v.innerHTML = `<div class="panel">${head('cross', '交叉透视', `${unit} · 行 ${rIdx.length} × 列 ${cIdx.length}${totalCols > cIdx.length ? '（共 ' + totalCols + ' 列）' : ''} · 点击单元格同时筛选两个维度`, ctrls)}
      <div class="xwrap"><table class="xt"><thead><tr><th class="rh">${st.xRow} \\ ${st.xCol}</th>${cIdx.map((b) => `<th title="${esc(nm(B, b))}">${esc(nm(B, b))}</th>`).join('')}<th class="tot">合计</th></tr></thead>
      <tbody>${rIdx.map((a) => `<tr><td class="rh" title="${esc(nm(A, a))}">${esc(nm(A, a))}</td>${cIdx.map((b) => {
        const d = disp(a, b);
        return `<td style="${color(d)}" data-a="${esc(A.dict[a])}" data-b="${esc(B.dict[b])}" data-tip="${esc(nm(A, a))} × ${esc(nm(B, b))}<br>${mName()} ${fmt(cellV(a, b))}<br>行占比 ${pct(cellV(a, b), rowT[M][a])} · 列占比 ${pct(cellV(a, b), colT[M][b])}">${d ? show(d) : ''}</td>`;
      }).join('')}<td class="tot">${fmt(rowT[M][a])}</td></tr>`).join('')}</tbody></table></div></div>`;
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

  // ---------- 原声明细 ----------
  function detailData() {
    const ds = st.ds, by = new Map();
    for (let k = 0; k < st.idx.length; k++) {
      const i = st.idx[k], r = ds.rows[i], id = ds.id.codes[i];
      let o = by.get(id);
      if (!o) by.set(id, (o = { r, models: new Set(), tags: new Map() }));
      if (r['型号']) o.models.add(r['型号']);
      const t = r['全局标签'] || r['三级标签'] || r['二级标签'] || r['一级标签'];
      if (t) o.tags.set(t, r['标签情感'] || '');
    }
    return [...by.values()].sort((a, b) => String(b.r['发布时间']).localeCompare(String(a.r['发布时间'])));
  }
  function renderDetail() {
    const list = detailData(), N = st.detailN || 200, shown = list.slice(0, N);
    st.tables.detail = { name: '原声明细', aoa: [['Id', '发布时间', '平台', '品牌', '型号', '标题', '消息内容', '标签（情感）', '消息情感', '点赞数', '评论数', '链接']]
      .concat(list.map((o) => [o.r['Id'], o.r['发布时间'], o.r['平台'], o.r['品牌'], [...o.models].join('；'), o.r['标题'], o.r['消息内容'],
        [...o.tags].map(([t, s]) => `${t}(${s})`).join('；'), o.r['消息情感'], o.r['点赞数'], o.r['评论数'], o.r['链接']])) };
    // 关键词高亮
    const kw = st.kw ? st.kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
    const hl = (t) => { const e = esc(t); return kw ? e.replace(new RegExp(kw, 'gi'), (m) => `<mark>${m}</mark>`) : e; };
    const all = !!st.expandAll;
    const toggle = `<div class="seg" id="expAll"><button data-e="0" class="${all ? '' : 'on'}">摘要</button><button data-e="1" class="${all ? 'on' : ''}">全部展开</button></div>`;
    const v = $('v-detail');
    v.innerHTML = `<div class="panel">${head('detail', '原声明细', `共 ${list.length.toLocaleString()} 条消息${list.length > N ? `，显示最新 ${N} 条，导出为全部` : ''}`, toggle)}
      <div class="vlist">${shown.map((o, i) => `<div class="vitem" data-i="${i}">
        <div class="vmeta"><span>${esc(o.r['发布时间'])}</span><span>${esc(o.r['平台'])}</span>${o.r['消息类型'] ? `<span>${esc(o.r['消息类型'])}</span>` : ''}<b>${esc([...o.models].join('、') || o.r['品牌'])}</b><span>${esc(o.r['用户名'])}</span>
          ${o.r['点赞数'] !== '' && o.r['点赞数'] !== undefined ? `<span>赞 ${esc(o.r['点赞数'])}</span>` : ''}
          <span class="vops"><button class="link vcopy" title="复制标题、正文、链接">复制原文</button>${o.r['链接'] ? `<a href="${esc(o.r['链接'])}" target="_blank" rel="noopener" title="原帖可能已删除，正文以本页为准">原文 ↗</a>` : ''}</span></div>
        ${o.r['标题'] ? `<div class="vtitle">${hl(o.r['标题'])}</div>` : ''}<div class="vtext ${all ? '' : 'clamp'}">${hl(o.r['消息内容'])}</div>
        <button class="link vmore hidden">展开全文 ▾</button>
        <div class="vtags">${[...o.tags].map(([t, s]) => `<span class="vtag ${s === '正面' ? 'p' : s === '负面' ? 'n' : ''}">${esc(t)}</span>`).join('')}</div></div>`).join('') || '<div class="hint">无数据</div>'}</div>
      ${list.length > N ? `<div style="text-align:center;margin-top:12px"><button class="mini" id="moreDetail">再显示 200 条（还有 ${(list.length - N).toLocaleString()} 条）</button></div>` : ''}</div>`;
    // 只有被截断的才显示「展开全文」
    v.querySelectorAll('.vitem').forEach((it) => {
      const tx = it.querySelector('.vtext'), btn = it.querySelector('.vmore');
      if (tx.classList.contains('clamp') && tx.scrollHeight > tx.clientHeight + 2) btn.classList.remove('hidden');
      btn.onclick = () => { const c = tx.classList.toggle('clamp'); btn.textContent = c ? '展开全文 ▾' : '收起 ▴'; };
      it.querySelector('.vcopy').onclick = () => {
        const o = shown[+it.dataset.i];
        const text = [o.r['标题'], o.r['消息内容'], `—— ${o.r['用户名'] || ''} ${o.r['发布时间'] || ''} ${o.r['平台'] || ''}`, o.r['链接']].filter(Boolean).join('\n');
        const done = () => App.toast('已复制原文');
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done)); else fallbackCopy(text, done);
      };
    });
    $('expAll').onclick = (e) => { if (e.target.dataset.e !== undefined) { st.expandAll = e.target.dataset.e === '1'; renderDetail(); } };
    const more = $('moreDetail'); if (more) more.onclick = () => { st.detailN = N + 200; renderDetail(); };
    bindActs(v);
  }
  function fallbackCopy(text, done) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }

  // ---------- 导出全部 ----------
  $('exportAll').onclick = () => {
    const keep = st.view; const sheets = [];
    const cond = [['筛选条件', '值'], ['口径', mName()], ['标签视角', st.tagView]].concat(Object.entries(st.filters).map(([d, s]) => [d, [...s].join('；')]));
    if (st.kw) cond.push(['关键词', st.kw]);
    if (st.idSet) cond.push(['帖子关联', st.idLabel]);
    cond.push(['命中消息数', st.k.msg], ['命中标签量', st.k.tag]);
    sheets.push(['筛选条件', cond]);
    st.tables = {};
    for (const vw of Object.keys(VIEWS_R)) { st.view = vw; VIEWS_R[vw](); }
    st.view = keep; VIEWS_R[keep]();
    [...new Set(Object.values(st.tables))].forEach((t) => sheets.push([t.name, t.aoa]));
    App.exportSheets(sheets, `${App.fileName || 'VOC'}-统计`);
    App.toast('已导出 ' + sheets.length + ' 个工作表');
  };

  // ---------- 视图注册 & 对外接口（洞察模块用） ----------
  const VIEWS_R = { overview: renderOverview, dim: renderDim, tag: renderTag, cross: renderCross, detail: renderDetail };
  const handlers = {};
  const API = window.VOCStatsUI = {
    st, S, esc, fmt, pct, head, bindActs, lv, lvName, mName, refresh, renderFilterBar, showView,
    register(name, fn) { VIEWS_R[name] = fn; },
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
    emit(ev) { (handlers[ev] || []).forEach((f) => f()); },
    baseIdx(omit) { // 当前筛选去掉若干维度后的命中行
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
