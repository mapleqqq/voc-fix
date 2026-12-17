/* 数据修复页 + 页面切换 + 公共工具 */
(function () {
  const $ = (id) => document.getElementById(id);
  const KEY_COLS = ['本竞品','国家','购买渠道','一级品类','二级品类','三级品类','价格带','品牌','型号','全局标签','标签情感','产品维度一级','产品维度二级','产品力一级','产品力二级','产品力三级','场景一级','场景二级','场景三级','用研场景一级','用研场景二级','用研场景三级','品牌一级','品牌二级'];
  let libRows = window.VOC_MODELS || [];
  let lib = VOCFix.buildLibrary(libRows);
  let aoa = null, res = null, fileName = '';
  let dictRows = window.VOC_TAGS || [];
  let dict = VOCTags.buildDict(dictRows);
  const listeners = [];

  // ---- 公共工具 ----
  const App = window.VOCApp = {
    onData: (fn) => listeners.push(fn),
    get res() { return res; },
    get fileName() { return fileName; },
    tagSent: (t) => VOCTags.sentOf(dict, t),
    upload: () => $('file').click(),
    esc: (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 1600); },
    copyTSV(aoa) {
      const text = aoa.map((r) => r.map((v) => String(v ?? '').replace(/[\t\n\r]+/g, ' ')).join('\t')).join('\n');
      const fallback = () => { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); };
      (navigator.clipboard ? navigator.clipboard.writeText(text).catch(fallback) : Promise.resolve(fallback()))
        .then(() => App.toast('已复制，可直接粘贴到 Excel'));
    },
    exportSheets(sheets, name) {
      const wb = XLSX.utils.book_new();
      const used = new Set();
      sheets.forEach(([n, a]) => {
        let name = n.replace(/[\\/?*[\]:]/g, '_').slice(0, 31), k = 2;
        while (used.has(name)) name = n.replace(/[\\/?*[\]:]/g, '_').slice(0, 28) + '_' + k++;
        used.add(name); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(a), name);
      });
      XLSX.writeFile(wb, name + '.xlsx');
    },
    page(p) {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('on', b.dataset.page === p));
      $('page-fix').classList.toggle('hidden', p !== 'fix');
      $('page-stats').classList.toggle('hidden', p !== 'stats');
      window.scrollTo(0, 0);
    },
  };
  document.querySelectorAll('.tab-btn').forEach((b) => (b.onclick = () => App.page(b.dataset.page)));
  $('goStats').onclick = () => App.page('stats');

  const msg = (id, text, cls) => { $(id).className = 'msg ' + (cls || ''); $(id).textContent = text; };
  const libLabel = (src) => { $('libInfo').textContent = `${src}（${lib.map.size} 个型号）`; };
  libLabel('内置');
  const dictLabel = (src) => { $('dictInfo').textContent = `${src}（${dict.map.size} 个全局标签）`; };
  dictLabel('内置');
  const readBook = (file) => file.arrayBuffer()
    .then((buf) => new Promise((ok) => setTimeout(() => ok(buf), 40))) // 先让「解析中」渲染出来
    .then((buf) => XLSX.read(buf, { type: 'array', dense: true, cellText: false, cellNF: false, cellHTML: false }));
  const busy = (on, text) => { $('busy').classList.toggle('hidden', !on); if (text) $('busyT').textContent = text; };
  App.busy = busy;

  // ---- 上传 ----
  const drop = $('drop');
  drop.onclick = () => $('file').click();
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('on'); };
  drop.ondragleave = () => drop.classList.remove('on');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('on'); if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); };
  $('file').onchange = (e) => { if (e.target.files[0]) load(e.target.files[0]); e.target.value = ''; };
  $('own').onchange = () => srcFile && rerun();
  async function rerun() { try { await ensureAoa(); await run(); } catch (err) { msg('msg1', err.message, 'err'); } busy(false); }

  // ---- 读取：所有 sheet → 识别数据 sheet → 同结构合并 / 不同结构分组 ----
  const BIG = 300000; // 超过这么多行时不在内存里保留原始数据，需要重算时重新读文件
  let srcFile = null, groups = [], groupIdx = 0, skipped = [];
  const wait = () => new Promise((r) => setTimeout(r, 30));

  async function readSheets(file, onlySheets) {
    const isXlsx = /\.xlsx$/i.test(file.name) && window.XlsxIO && window.fflate;
    if (isXlsx) {
      const comp = VOCFix.makeCompactor();
      const pct = (d, t, n) => busy(true, `正在读取「${n}」… ${Math.floor(d / t * 100)}%`);
      return XlsxIO.read(file, {
        onRow: (sh, arr, own) => (onlySheets && !onlySheets.includes(sh) ? false : comp(sh, arr, own)),
        onProgress: (() => { let last = 0; return (d, t, n) => { const now = Date.now(); if (now - last > 200) { last = now; pct(d, t, n); } }; })(),
      });
    }
    const wb = await readBook(file); // .xls / .csv 走 SheetJS
    return wb.SheetNames.filter((n) => !onlySheets || onlySheets.includes(n))
      .map((n) => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: true }) }));
  }

  function groupSheets(sheets) {
    const map = new Map(); skipped = [];
    for (const sh of sheets) {
      let h;
      try { h = VOCFix.findHeader(sh.rows); } catch (e) { skipped.push(sh.name); continue; }
      const sig = sh.rows[h].map((c) => VOCFix.norm(c)).join('|');
      if (!map.has(sig)) map.set(sig, []);
      map.get(sig).push({ name: sh.name, rows: sh.rows, h, n: sh.rows.length - h - 1 });
    }
    return [...map.values()].map((list) => ({
      sheets: list.map((x) => x.name), counts: list.map((x) => x.n), list,
      label: list.length > 1 ? `${list[0].name} 等 ${list.length} 个 sheet（已合并）` : list[0].name,
    }));
  }

  // 同结构的多个 sheet 合并成一份，加「来源sheet」列
  function mergeGroup(g) {
    if (g.merged) return g.merged;
    if (g.list.length === 1) return (g.merged = g.list[0].rows);
    const first = g.list[0], base = first.rows, hl = base[first.h].length;
    base[first.h][hl] = '来源sheet';
    for (let i = first.h + 1; i < base.length; i++) if (base[i]) base[i][hl] = first.name;
    for (const x of g.list.slice(1)) {
      for (let i = x.h + 1; i < x.rows.length; i++) { const r = x.rows[i]; if (r) { r[hl] = x.name; base.push(r); } }
      x.rows = null;
    }
    return (g.merged = base);
  }

  async function load(file) {
    fileName = file.name.replace(/\.[^.]+$/, ''); srcFile = file; groupIdx = 0;
    msg('msg1', '读取中…');
    busy(true, `正在读取 ${file.name}（${(file.size / 1048576).toFixed(1)} MB）…`); await wait();
    const t0 = performance.now();
    try {
      const sheets = await readSheets(file);
      groups = groupSheets(sheets);
      if (!groups.length) throw new Error('没有找到数据 sheet（需要含「Id」「型号」列的表头）');
      const total = groups.reduce((a, g) => a + g.counts.reduce((x, y) => x + y, 0), 0);
      // 数据量大时只保留当前分组，其余分组切换时再读
      if (total > BIG) groups.forEach((g, i) => { if (i) g.list = null; });
      aoa = mergeGroup(groups[0]);
      renderGroups();
      msg('msg1', `已读取：${file.name}，用时 ${((performance.now() - t0) / 1000).toFixed(1)} 秒`, 'ok');
      await run();
    } catch (err) { msg('msg1', '读取失败：' + err.message, 'err'); }
    busy(false);
  }

  function renderGroups() {
    const info = groups.map((g, i) => `${g.sheets.map((n, k) => `${App.esc(n)}（${g.counts[k].toLocaleString()} 行）`).join(' + ')}`);
    let html = groups.length > 1
      ? `数据分组：<select id="grpSel">${groups.map((g, i) => `<option value="${i}" ${i === groupIdx ? 'selected' : ''}>${App.esc(g.label)}</option>`).join('')}</select> <span class="hint">结构不同的 sheet 分开分析</span>`
      : `数据 sheet：${info[0]}${groups[0].sheets.length > 1 ? ' · 结构相同，已合并并加了「来源sheet」列' : ''}`;
    if (skipped.length) html += ` · 已跳过非数据 sheet：${skipped.map(App.esc).join('、')}`;
    $('sheets').innerHTML = html;
    $('sheets').classList.remove('hidden');
    const sel = $('grpSel');
    if (sel) sel.onchange = async () => {
      groupIdx = +sel.value; busy(true, '切换数据分组…'); await wait();
      try {
        const g = groups[groupIdx];
        if (!g.list && !g.merged) { const sh = await readSheets(srcFile, g.sheets); g.list = groupSheets(sh)[0].list; }
        aoa = mergeGroup(g); await run();
      } catch (err) { msg('msg1', err.message, 'err'); }
      busy(false);
    };
  }

  // 需要重算时如果原始数据已释放，就重新读当前分组
  async function ensureAoa() {
    if (aoa) return;
    const g = groups[groupIdx];
    busy(true, '重新读取原始数据…'); await wait();
    const sh = await readSheets(srcFile, g.sheets);
    g.list = groupSheets(sh)[0].list; g.merged = null; aoa = mergeGroup(g);
  }

  // ---- 型号库 ----
  $('libUp').onclick = () => $('libFile').click();
  $('libFile').onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    readBook(f).then((wb) => {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      const h = rows.findIndex((r) => r.some((c) => VOCFix.norm(c).startsWith('型号')) && r.some((c) => VOCFix.norm(c) === '品牌'));
      if (h < 0) throw new Error('型号库需包含「品牌」「型号」列');
      const head = rows[h].map((c) => { c = VOCFix.norm(c); return c.startsWith('型号') ? '型号' : c; });
      libRows = rows.slice(h + 1).map((r) => Object.fromEntries(head.map((c, i) => [c, r[i]])));
      lib = VOCFix.buildLibrary(libRows);
      libLabel(f.name + '，仅本次临时使用');
      if (srcFile) rerun();
    }).catch((err) => msg('msg1', '型号库读取失败：' + err.message, 'err'));
  };
  $('libDown').onclick = () => {
    const cols = ['品牌','型号','别名','一级品类','二级品类','三级品类','价格带'];
    App.exportSheets([['型号库', [cols].concat(libRows.map((r) => cols.map((c) => r[c] || '')))]], '型号库');
  };

  // ---- 标签字典 ----
  $('dictUp').onclick = () => $('dictFile').click();
  $('dictFile').onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    readBook(f).then((wb) => {
      // 优先找名字里带「标签树」的工作表，否则第一个
      const name = wb.SheetNames.find((n) => /标签树|全局标签/.test(n)) || wb.SheetNames[0];
      const rows = VOCTags.parseDictSheet(XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' }));
      if (!rows.length) throw new Error('没有读到标签');
      dictRows = rows; dict = VOCTags.buildDict(rows); dictLabel(f.name);
      if (srcFile) rerun();
    }).catch((err) => msg('msg1', '标签字典读取失败：' + err.message, 'err'));
    e.target.value = '';
  };
  $('dictDown').onclick = () => {
    const cols = ['全局标签', '情感', ...VOCTags.TREE_COLS, '废弃'];
    App.exportSheets([['标签字典', [cols].concat(dictRows.map((r) => cols.map((c) => (c === '废弃' ? (r[c] ? '是' : '') : r[c] || ''))))]], '标签字典');
  };

  // ---- 处理 ----
  async function run() {
    busy(true, '正在合并、补全与识别标签…'); await wait();
    const rowsIn = aoa.length;
    try {
      res = VOCFix.processSheet(aoa, lib, { ownBrand: $('own').value });
      if (rowsIn > BIG) { aoa = null; const g = groups[groupIdx]; if (g) { g.merged = null; g.list = null; } } // 大数据量：释放原始数据
      busy(true, '正在挂标签树…'); await wait();
      VOCTags.enrich(res, dict);
      Object.assign(res, VOCFix.findEmpty(res.header, res.rows));
    } catch (err) { msg('msg1', err.message, 'err'); busy(false); return; }
    const R = res.report;
    $('fmt').innerHTML = `<b>${App.esc(R.tagFormat)}</b>已按全局标签挂上标签树：${R.tagViews.join('、') || '无'} · 字典匹配 ${R.tagMatched}/${R.tagTotal} 行` +
      (R.tagDeprecated ? ` · ${R.tagDeprecated} 行是已废弃标签` : '');
    $('fixKpis').innerHTML = [
      [R.rawRows + ' → ' + R.outRows, '原始行数 → 修订后行数'], [R.posts, '帖子数'],
      [res.emptyCols.length + res.zeroCols.length, '空列'], [R.unmatched.length, '型号库未匹配型号'],
    ].map(([n, l]) => `<div class="kpi"><div class="n">${n}</div><div class="l">${l}</div></div>`).join('');
    const warn = [];
    if (R.unmatched.length) warn.push('未匹配：' + R.unmatched.map(([m, n]) => `${m}(${n})`).join('、') + ' —— 这些行的空值无法补全，可更新型号库后重新上传');
    if (R.tagUnmatched.length) warn.push('标签字典未匹配：' + R.tagUnmatched.slice(0, 10).map(([m, n]) => `${m}(${n})`).join('、') + (R.tagUnmatched.length > 10 ? ` 等 ${R.tagUnmatched.length} 个` : ''));
    if (R.tagConflictRows) warn.push(`已按标签字典纠正 ${R.tagConflictRows.toLocaleString()} 行标签情感（${R.tagConflict.length} 种），例如 ${R.tagConflict.slice(0, 3).map(([k, n]) => `${k}(${n})`).join('、')}；原值保留在「原始标签情感」列，明细见导出的「处理报告」`);
    if (R.noEntityRows) warn.push(`${R.noEntityRows} 行原数据就没有品牌和型号，已原样保留`);
    msg('msg2', warn.join('；'), warn.length ? 'warn' : '');
    const cand = res.emptyCols.map((c) => [c, '全空']).concat(res.zeroCols.map((c) => [c, '全为 0']));
    $('emptyN').textContent = `（${cand.length}）`;
    $('cols').innerHTML = cand.map(([c, t]) =>
      `<label><input type="checkbox" value="${App.esc(c)}" ${t === '全空' ? 'checked' : ''}> ${App.esc(c)}${t === '全为 0' ? '（全为 0）' : ''}</label>`).join('') || '<span>没有空列</span>';
    $('cols').onchange = preview;
    preview();
    $('s2').classList.remove('hidden'); $('s3').classList.remove('hidden');
    $('fileTag').textContent = `${fileName}${groups.length > 1 ? ' · ' + groups[groupIdx].label : ''} · ${R.outRows.toLocaleString()} 行 · ${R.posts.toLocaleString()} 条消息`;
    busy(true, '正在建立统计索引…'); await wait();
    listeners.forEach((fn) => fn(res));
    busy(false);
  }

  const dropCols = () => [...$('cols').querySelectorAll('input:checked')].map((i) => i.value);
  function preview() {
    const out = VOCFix.buildOutput(res, dropCols()).main;
    $('tbl').innerHTML = '<tr>' + out[0].map((c) => `<th class="${KEY_COLS.includes(c) ? 'key' : ''}">${App.esc(c)}</th>`).join('') + '</tr>' +
      out.slice(1, 51).map((r) => '<tr>' + r.map((v) => `<td title="${App.esc(v)}">${App.esc(v)}</td>`).join('') + '</tr>').join('');
  }
  // 导出：流式写 xlsx，几十万行也不会撑爆内存
  $('dl').onclick = async () => {
    const drop = new Set(dropCols());
    const cols = res.header.filter((c) => !drop.has(c));
    const report = VOCFix.buildOutput(Object.assign({}, res, { rows: [] }), [...drop]).report;
    if (groups.length) report.push([], ['数据 sheet', groups[groupIdx].sheets.join('、')]);
    busy(true, '正在生成文件…'); await wait();
    try {
      const blob = await XlsxIO.write([
        { name: '修订数据', count: res.rows.length + 1, row: (i) => (i === 0 ? cols : cols.map((c) => res.rows[i - 1][c])) },
        { name: '处理报告', count: report.length, row: (i) => report[i] },
      ], (d, t) => busy(true, `正在生成文件… ${Math.floor(d / t * 100)}%`));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `${fileName || 'VOC'}-修订.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch (err) { msg('msg1', '导出失败：' + err.message, 'err'); }
    busy(false);
  };
})();
