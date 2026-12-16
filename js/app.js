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
  $('own').onchange = () => aoa && run();

  function load(file) {
    fileName = file.name.replace(/\.[^.]+$/, '');
    msg('msg1', '读取中…');
    busy(true, `正在解析 ${file.name}（${(file.size / 1048576).toFixed(1)} MB）…`);
    const t0 = performance.now();
    readBook(file).then((wb) => {
      aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: true });
      msg('msg1', `已读取：${file.name}（工作表「${wb.SheetNames[0]}」，用时 ${((performance.now() - t0) / 1000).toFixed(1)} 秒）`, 'ok');
      run(); busy(false);
    }).catch((err) => { busy(false); msg('msg1', '读取失败：' + err.message, 'err'); });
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
      libLabel(f.name);
      if (aoa) run();
    }).catch((err) => msg('msg1', '型号库读取失败：' + err.message, 'err'));
  };
  $('libDown').onclick = () => {
    const cols = ['品牌','型号','一级品类','二级品类','三级品类','价格带'];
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
      if (aoa) run();
    }).catch((err) => msg('msg1', '标签字典读取失败：' + err.message, 'err'));
    e.target.value = '';
  };
  $('dictDown').onclick = () => {
    const cols = ['全局标签', '情感', ...VOCTags.TREE_COLS, '废弃'];
    App.exportSheets([['标签字典', [cols].concat(dictRows.map((r) => cols.map((c) => (c === '废弃' ? (r[c] ? '是' : '') : r[c] || ''))))]], '标签字典');
  };

  // ---- 处理 ----
  function run() {
    try {
      res = VOCFix.processSheet(aoa, lib, { ownBrand: $('own').value });
      VOCTags.enrich(res, dict);
      Object.assign(res, VOCFix.findEmpty(res.header, res.rows));
    } catch (err) { msg('msg1', err.message, 'err'); return; }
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
    if (R.tagConflictRows) warn.push(`${R.tagConflictRows} 行标签情感与字典定义不一致（${R.tagConflict.length} 种），例如 ${R.tagConflict.slice(0, 3).map(([k, n]) => `${k}(${n})`).join('、')}，可作为 AI 打标修正候选，明细见导出的「处理报告」`);
    if (R.noEntityRows) warn.push(`${R.noEntityRows} 行原数据就没有品牌和型号，已原样保留`);
    msg('msg2', warn.join('；'), warn.length ? 'warn' : '');
    const cand = res.emptyCols.map((c) => [c, '全空']).concat(res.zeroCols.map((c) => [c, '全为 0']));
    $('emptyN').textContent = `（${cand.length}）`;
    $('cols').innerHTML = cand.map(([c, t]) =>
      `<label><input type="checkbox" value="${App.esc(c)}" ${t === '全空' ? 'checked' : ''}> ${App.esc(c)}${t === '全为 0' ? '（全为 0）' : ''}</label>`).join('') || '<span>没有空列</span>';
    $('cols').onchange = preview;
    preview();
    $('s2').classList.remove('hidden'); $('s3').classList.remove('hidden');
    $('fileTag').textContent = `${fileName} · ${R.outRows} 行 · ${R.posts} 条消息`;
    listeners.forEach((fn) => fn(res));
  }

  const dropCols = () => [...$('cols').querySelectorAll('input:checked')].map((i) => i.value);
  function preview() {
    const out = VOCFix.buildOutput(res, dropCols()).main;
    $('tbl').innerHTML = '<tr>' + out[0].map((c) => `<th class="${KEY_COLS.includes(c) ? 'key' : ''}">${App.esc(c)}</th>`).join('') + '</tr>' +
      out.slice(1, 51).map((r) => '<tr>' + r.map((v) => `<td title="${App.esc(v)}">${App.esc(v)}</td>`).join('') + '</tr>').join('');
  }
  $('dl').onclick = () => {
    const out = VOCFix.buildOutput(res, dropCols());
    App.exportSheets([['修订数据', out.main], ['处理报告', out.report]], `${fileName || 'VOC'}-修订`);
  };
})();
