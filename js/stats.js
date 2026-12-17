/*
 * VOC 统计引擎 —— 列式编码 + 类型化数组，十万行级别毫秒出数
 * 口径：
 *   消息数 = 筛选后 Id 去重
 *   标签量 = 筛选后带标签的行数（一行 = 帖子 × 型号 × 标签）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VOCStats = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 可统计 / 可筛选的维度（存在才启用）
  const TREE = ['产品维度一级', '产品维度二级', '产品力一级', '产品力二级', '产品力三级',
    '场景一级', '场景二级', '场景三级', '用研场景一级', '用研场景二级', '用研场景三级', '品牌一级', '品牌二级'];
  const VIEWS = {
    产品维度: ['产品维度一级', '产品维度二级', '全局标签'],
    产品力: ['产品力一级', '产品力二级', '产品力三级', '全局标签'],
    场景: ['场景一级', '场景二级', '场景三级', '全局标签'],
    用研场景: ['用研场景一级', '用研场景二级', '用研场景三级', '全局标签'],
    品牌: ['品牌一级', '品牌二级', '全局标签'],
  };
  const DIMS = ['月份', '周', '日期', '平台', '本竞品', '国家', '购买渠道', '一级品类', '二级品类', '三级品类', '价格带', '品牌', '型号',
    ...TREE, '全局标签', '标签情感', '原始标签情感', '消息情感', '消息类型'];
  const SENTI = ['正面', '中性', '负面'];
  const s = (v) => (v === null || v === undefined ? '' : String(v)).trim();

  function toMonth(v) {
    if (typeof v === 'number' && v > 20000 && v < 80000) { // Excel 日期序列号
      const d = new Date(Math.round((v - 25569) * 86400000));
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    }
    const m = s(v).match(/(\d{4})[-/.年](\d{1,2})/);
    return m ? `${m[1]}-${m[2].padStart(2, '0')}` : '';
  }

  function toDate(v) {
    if (typeof v === 'number' && v > 20000 && v < 80000) {
      const d = new Date(Math.round((v - 25569) * 86400000));
      return d.toISOString().slice(0, 10);
    }
    const m = s(v).match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
  }
  function toWeek(v) { // 以周一为起点，标记为「MM-DD周」
    const d = toDate(v); if (!d) return '';
    const t = new Date(d + 'T00:00:00Z'); const wd = (t.getUTCDay() + 6) % 7;
    t.setUTCDate(t.getUTCDate() - wd);
    return t.toISOString().slice(0, 10) + ' 周';
  }

  /** 把行对象数组编码成列式数据集 */
  function build(rows, header) {
    const n = rows.length;
    const ds = { n, cols: {}, dims: [], rows };
    const encode = (name, getter) => {
      const dict = [], index = new Map(), codes = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        const v = getter(rows[i]);
        let c = index.get(v);
        if (c === undefined) { c = dict.length; dict.push(v); index.set(v, c); }
        codes[i] = c;
      }
      return { name, dict, codes, index };
    };
    const hdr = new Set(header || (rows.length ? Object.keys(rows[0]) : []));
    const has = (c) => hdr.has(c);
    ds.id = encode('Id', (r) => s(r['Id']));
    for (const d of DIMS) {
      if (d === '月份' || d === '周' || d === '日期') {
        const f = d === '月份' ? toMonth : d === '周' ? toWeek : toDate;
        if (has('发布时间')) ds.cols[d] = encode(d, (r) => f(r['发布时间']));
      }
      else if (has(d)) ds.cols[d] = encode(d, (r) => s(r[d]));
      if (ds.cols[d]) ds.dims.push(d);
    }
    // 是否带标签（统一后以全局标签为准）
    const tagCol = has('全局标签') ? '全局标签' : has('三级标签') ? '三级标签' : has('一级标签') ? '一级标签' : null;
    ds.tagged = new Uint8Array(n);
    if (tagCol) for (let i = 0; i < n; i++) ds.tagged[i] = s(rows[i][tagCol]) ? 1 : 0;
    // 时间字典排序后重编码，保证趋势按时间
    for (const tk of ['月份', '周', '日期']) {
      if (!ds.cols[tk]) continue;
      const c = ds.cols[tk];
      const order = c.dict.map((v, i) => i).sort((a, b) => (c.dict[a] || '9999').localeCompare(c.dict[b] || '9999'));
      const remap = new Int32Array(order.length); order.forEach((old, nw) => (remap[old] = nw));
      c.dict = order.map((o) => c.dict[o]);
      for (let i = 0; i < n; i++) c.codes[i] = remap[c.codes[i]];
      c.index = new Map(c.dict.map((v, i) => [v, i]));
    }
    // 标签上级路径（按视角）：parent[视角][层级|值] = 上级路径
    ds.parent = {};
    for (const [v, lv] of Object.entries(VIEWS)) {
      const P = (ds.parent[v] = {});
      if (!has(lv[0])) continue;
      for (const r of rows) for (let j = 1; j < lv.length; j++) {
        const k = lv[j] + '|' + s(r[lv[j]]);
        if (s(r[lv[j]]) && !(k in P)) P[k] = lv.slice(0, j).map((c) => s(r[c])).filter(Boolean).join(' / ');
      }
    }
    ds.views = Object.keys(VIEWS).filter((v) => ds.cols[VIEWS[v][0]] && ds.cols[VIEWS[v][0]].dict.some(Boolean));
    // Id → 行（CSR），用于帖子级共现
    const nId = ds.id.dict.length, cnt = new Int32Array(nId + 1);
    for (let i = 0; i < n; i++) cnt[ds.id.codes[i] + 1]++;
    for (let k = 0; k < nId; k++) cnt[k + 1] += cnt[k];
    const pos = cnt.slice(0, nId), rowsById = new Int32Array(n);
    for (let i = 0; i < n; i++) rowsById[pos[ds.id.codes[i]]++] = i;
    ds.idStart = cnt; ds.rowsById = rowsById;

    // 消息级情感（好评率/差评率用）：优先用「消息情感」列，没有就按标签推算
    const sent = new Int8Array(nId); // 1 正面 / -1 负面 / 0 中性、混合
    let filled = 0;
    if (has('消息情感')) for (let id = 0; id < nId; id++) {
      const v = s(rows[rowsById[cnt[id]]]['消息情感']);
      if (v) filled++;
      sent[id] = v === '正面' ? 1 : v === '负面' ? -1 : 0;
    }
    ds.msgSentSrc = '消息情感';
    if (filled < nId * 0.5) {
      ds.msgSentSrc = '标签推算';
      for (let id = 0; id < nId; id++) {
        let p = false, q = false;
        for (let k = cnt[id]; k < cnt[id + 1]; k++) { const e = s(rows[rowsById[k]]['标签情感']); if (e === '正面') p = true; else if (e === '负面') q = true; }
        sent[id] = p && !q ? 1 : q && !p ? -1 : 0;
      }
    }
    ds.msgSent = sent;
    // 互动量（取帖子第一行）：总互动量，没有就点赞+评论+转发+收藏
    const num = (v) => { const x = +String(v === undefined ? '' : v).replace(/,/g, ''); return Number.isFinite(x) ? x : 0; };
    const inter = new Float64Array(nId);
    const icols = has('总互动量') ? ['总互动量'] : ['点赞数', '评论数', '转发数', '收藏数'].filter(has);
    ds.hasInter = icols.length > 0;
    if (ds.hasInter) for (let id = 0; id < nId; id++) { const r = rows[rowsById[cnt[id]]]; let t = 0; for (const c of icols) t += num(r[c]); inter[id] = t; }
    ds.inter = inter;
    return ds;
  }

  /**
   * 筛选 → 返回命中行下标 Int32Array
   * filters: { 维度: Set<值> }，keyword: 在标题/内容中搜索
   */
  function filter(ds, filters, keyword, idSet) {
    const active = Object.entries(filters || {})
      .filter(([d, set]) => set && set.size && ds.cols[d])
      .map(([d, set]) => {
        const col = ds.cols[d], ok = new Uint8Array(col.dict.length);
        set.forEach((v) => { const c = col.index.get(v); if (c !== undefined) ok[c] = 1; });
        return [col.codes, ok];
      });
    const kw = s(keyword).toLowerCase();
    const out = new Int32Array(ds.n); let k = 0;
    outer: for (let i = 0; i < ds.n; i++) {
      for (let j = 0; j < active.length; j++) if (!active[j][1][active[j][0][i]]) continue outer;
      if (idSet && !idSet.has(ds.id.codes[i])) continue;
      if (kw) {
        const r = ds.rows[i];
        if (!(s(r['标题']) + ' ' + s(r['消息内容']) + ' ' + s(r['翻译后的内容标题']) + ' ' + s(r['翻译后的结果'])).toLowerCase().includes(kw)) continue;
      }
      out[k++] = i;
    }
    return out.subarray(0, k);
  }

  /** 计数器：按组统计 消息数（Id 去重）与 标签量 */
  function counter(ds, idx, groupFn, nGroups) {
    const nId = ds.id.dict.length;
    const msg = new Float64Array(nGroups), tag = new Float64Array(nGroups);
    const seen = new Set();
    const ids = ds.id.codes, tg = ds.tagged;
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k], g = groupFn(i);
      if (g < 0) continue;
      if (tg[i]) tag[g]++;
      const key = g * nId + ids[i];
      if (!seen.has(key)) { seen.add(key); msg[g]++; }
    }
    return { msg, tag };
  }

  /** 汇总 KPI */
  function kpis(ds, idx) {
    const ids = new Set(); let tags = 0;
    const st = ds.cols['标签情感'];
    const sent = { 正面: 0, 中性: 0, 负面: 0 };
    const models = new Set(), brands = new Set();
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      ids.add(ds.id.codes[i]);
      if (ds.tagged[i]) { tags++; if (st) { const v = st.dict[st.codes[i]]; if (v in sent) sent[v]++; } }
      if (ds.cols['型号']) { const v = ds.cols['型号'].dict[ds.cols['型号'].codes[i]]; if (v) models.add(v); }
      if (ds.cols['品牌']) { const v = ds.cols['品牌'].dict[ds.cols['品牌'].codes[i]]; if (v) brands.add(v); }
    }
    return { msg: ids.size, tag: tags, sent, models: models.size, brands: brands.size };
  }

  /** 单维度分布 + 情感拆分 */
  function byDim(ds, idx, dim) {
    const col = ds.cols[dim]; if (!col) return [];
    const st = ds.cols['标签情感'];
    const G = col.dict.length;
    const base = counter(ds, idx, (i) => col.codes[i], G);
    const sent = SENTI.map((v) => {
      const c = st ? st.index.get(v) : undefined;
      if (c === undefined) return null;
      return counter(ds, idx, (i) => (st.codes[i] === c ? col.codes[i] : -1), G);
    });
    const z = { msg: new Float64Array(G), tag: new Float64Array(G) };
    sent.forEach((x, j) => { if (!x) sent[j] = z; });
    const rows = [];
    for (let g = 0; g < G; g++) {
      if (!base.msg[g] && !base.tag[g]) continue;
      rows.push({ key: col.dict[g] || '(空)', raw: col.dict[g], msg: base.msg[g], tag: base.tag[g],
        pos: sent[0].msg[g], neu: sent[1].msg[g], neg: sent[2].msg[g],
        posT: sent[0].tag[g], neuT: sent[1].tag[g], negT: sent[2].tag[g] });
    }
    return rows;
  }

  /** 交叉透视 */
  function cross(ds, idx, rowDim, colDim) {
    const A = ds.cols[rowDim], B = ds.cols[colDim]; if (!A || !B) return null;
    const nB = B.dict.length;
    const cell = counter(ds, idx, (i) => A.codes[i] * nB + B.codes[i], A.dict.length * nB);
    const rowT = counter(ds, idx, (i) => A.codes[i], A.dict.length);
    const colT = counter(ds, idx, (i) => B.codes[i], nB);
    return { A, B, nB, cell, rowT, colT };
  }

  /** 明细（消息去重） */
  function details(ds, idx, limit = 200) {
    const seen = new Set(), out = [];
    for (let k = 0; k < idx.length && out.length < limit; k++) {
      const i = idx[k], id = ds.id.codes[i];
      if (seen.has(id)) continue; seen.add(id);
      out.push(ds.rows[i]);
    }
    let total = seen.size;
    for (let k = 0; k < idx.length; k++) seen.add(ds.id.codes[idx[k]]);
    total = seen.size;
    return { list: out, total };
  }

  /**
   * 帖子级共现：在 idx 命中的帖子里（取帖子全部行），统计 A 维度值 × B 维度值 同时出现的帖子数
   * aOk / bOk: (行下标) => 是否计入；返回 lift = P(B|A) / P(B)
   */
  function cooccur(ds, idx, dimA, dimB, aOk, bOk) {
    const A = ds.cols[dimA], B = ds.cols[dimB]; if (!A || !B) return null;
    const ids = new Set(); for (let k = 0; k < idx.length; k++) ids.add(ds.id.codes[idx[k]]);
    const nA = new Float64Array(A.dict.length), nB = new Float64Array(B.dict.length), both = new Map();
    const sa = new Set(), sb = new Set();
    for (const id of ids) {
      sa.clear(); sb.clear();
      for (let p = ds.idStart[id]; p < ds.idStart[id + 1]; p++) {
        const i = ds.rowsById[p];
        if (A.codes[i] !== undefined && A.dict[A.codes[i]] && (!aOk || aOk(i))) sa.add(A.codes[i]);
        if (B.dict[B.codes[i]] && (!bOk || bOk(i))) sb.add(B.codes[i]);
      }
      sa.forEach((a) => nA[a]++); sb.forEach((b) => nB[b]++);
      sa.forEach((a) => sb.forEach((b) => { const key = a * B.dict.length + b; both.set(key, (both.get(key) || 0) + 1); }));
    }
    return { A, B, N: ids.size, nA, nB, both };
  }
  /** 帖子级：同时含 A=a 与 B=b 的帖子 Id 集合 */
  function idsWith(ds, idx, dimA, a, dimB, b) {
    const A = ds.cols[dimA], B = ds.cols[dimB], ca = A.index.get(a), cb = B.index.get(b);
    const ids = new Set(); for (let k = 0; k < idx.length; k++) ids.add(ds.id.codes[idx[k]]);
    const out = new Set();
    for (const id of ids) {
      let ha = false, hb = false;
      for (let p = ds.idStart[id]; p < ds.idStart[id + 1]; p++) { const i = ds.rowsById[p]; if (A.codes[i] === ca) ha = true; if (B.codes[i] === cb) hb = true; }
      if (ha && hb) out.add(id);
    }
    return out;
  }

  /** 命中行涉及的帖子 Id 集合 */
  function idsOf(ds, idx) { const out = new Set(); for (let k = 0; k < idx.length; k++) out.add(ds.id.codes[idx[k]]); return out; }

  /** 消息级汇总：消息数、好评（正面消息）、差评（负面消息） */
  function msgTotals(ds, idx) {
    const ids = idsOf(ds, idx); let pos = 0, neg = 0;
    ids.forEach((id) => { const v = ds.msgSent[id]; if (v > 0) pos++; else if (v < 0) neg++; });
    const n = ids.size;
    return { n, pos, neg, good: n ? pos / n : 0, bad: n ? neg / n : 0, net: n ? (pos - neg) / n : 0 };
  }

  /** 按维度的消息级汇总（每组 Id 去重） */
  function msgBy(ds, idx, dim, rowOk) {
    const col = ds.cols[dim]; if (!col) return [];
    const nId = ds.id.dict.length, G = col.dict.length;
    const n = new Float64Array(G), pos = new Float64Array(G), neg = new Float64Array(G), seen = new Set();
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k]; if (rowOk && !rowOk(i)) continue;
      const g = col.codes[i], id = ds.id.codes[i], key = g * nId + id;
      if (seen.has(key)) continue; seen.add(key);
      n[g]++; const v = ds.msgSent[id]; if (v > 0) pos[g]++; else if (v < 0) neg[g]++;
    }
    const out = [];
    for (let g = 0; g < G; g++) if (n[g]) out.push({ key: col.dict[g] || '(空)', raw: col.dict[g], n: n[g], pos: pos[g], neg: neg[g],
      good: pos[g] / n[g], bad: neg[g] / n[g], net: (pos[g] - neg[g]) / n[g] });
    return out;
  }

  return { DIMS, TREE, VIEWS, SENTI, build, filter, kpis, byDim, cross, details, cooccur, idsWith, idsOf, msgTotals, msgBy, toMonth, toDate, toWeek };
});
