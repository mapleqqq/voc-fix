/*
 * 标签字典：识别数据格式，统一到「全局标签」，并挂上 5 套标签树
 *   A 产品维度标签树（一/二/三级，三级 = 全局标签）
 *   B 用研-产品力标签树（一/二/三/四级，四级 = 全局标签）
 *   C 只有全局标签
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VOCTags = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const s = (v) => (v === null || v === undefined ? '' : String(v)).replace(/[​-‏﻿]/g, '').trim();
  // 统一后新增的列（顺序即导出顺序）
  const TREE_COLS = ['产品维度一级', '产品维度二级', '产品力一级', '产品力二级', '产品力三级',
    '场景一级', '场景二级', '场景三级', '用研场景一级', '用研场景二级', '用研场景三级', '品牌一级', '品牌二级'];
  // 标签视角：每个视角的层级
  const VIEWS = {
    产品维度: ['产品维度一级', '产品维度二级', '全局标签'],
    产品力: ['产品力一级', '产品力二级', '产品力三级', '全局标签'],
    场景: ['场景一级', '场景二级', '场景三级', '全局标签'],
    用研场景: ['用研场景一级', '用研场景二级', '用研场景三级', '全局标签'],
    品牌: ['品牌一级', '品牌二级', '全局标签'],
  };
  // 模糊键：去掉括号内容与空白、统一全半角斜杠
  const fuzzy = (t) => s(t).replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, '').replace(/／/g, '/').toLowerCase();

  function buildDict(rows) {
    const map = new Map(), fz = new Map();
    for (const r of rows || []) {
      const k = s(r['全局标签']); if (!k || map.has(k)) continue;
      const rec = { 情感: s(r['情感']), 废弃: r['废弃'] ? 1 : 0 };
      TREE_COLS.forEach((c) => { const v = s(r[c]); if (v && v !== '0') rec[c] = v; });
      map.set(k, rec);
      const f = fuzzy(k); if (!fz.has(f)) fz.set(f, k);
    }
    return { map, fz };
  }
  function lookup(dict, t) {
    t = s(t); if (!t) return null;
    if (dict.map.has(t)) return { key: t, rec: dict.map.get(t), fuzzy: false };
    const k = dict.fz.get(fuzzy(t));
    return k ? { key: k, rec: dict.map.get(k), fuzzy: true } : null;
  }

  /** 解析上传的标签字典（支持原始多表头格式：上一行是「xx标签树」分组名） */
  function parseDictSheet(aoa) {
    const h = aoa.findIndex((r) => (r || []).some((c) => s(c) === '全局标签') && (r || []).some((c) => s(c) === '情感'));
    if (h < 0) throw new Error('标签字典需包含「全局标签」「情感」列');
    const head = aoa[h].map(s);
    // 分组名：向上找最近一行带「标签树」字样的，按列向右延续
    let group = new Array(head.length).fill('');
    for (let k = h - 1; k >= 0 && k >= h - 3; k--) {
      const row = (aoa[k] || []).map(s);
      if (!row.some((c) => /标签树/.test(c))) continue;
      let cur = '';
      group = head.map((_, i) => (row[i] ? (cur = row[i]) : cur));
      break;
    }
    const tree = (g) => (/用研.*场景/.test(g) ? '用研场景' : /产品力/.test(g) ? '产品力' : /场景/.test(g) ? '场景' : /品牌/.test(g) ? '品牌' : /产品维度/.test(g) ? '产品维度' : '');
    const cols = head.map((c, i) => {
      if (['全局标签', '情感', 'index'].includes(c)) return c;
      const t = tree(group[i]); return t && /^[一二三]级$/.test(c) ? t + c : (TREE_COLS.includes(c) ? c : '');
    });
    return aoa.slice(h + 1).map((r) => {
      const o = {};
      cols.forEach((c, i) => { if (c) o[c] = s(r[i]); });
      if (o.index === '删除') o['废弃'] = 1;
      return o;
    }).filter((o) => o['全局标签']);
  }

  /**
   * 给处理结果挂标签树。res 为 VOCFix.processSheet 的结果（会被原地修改）
   */
  function enrich(res, dict) {
    const has = (c) => res.header.includes(c);
    const hasVal = (c) => has(c) && res.rows.some((r) => s(r[c]));
    // 识别格式
    let fmt, src;
    if (hasVal('四级标签')) { fmt = '用研-产品力标签树（四级）'; src = ['四级标签', '全局标签', '三级标签']; }
    else if (hasVal('三级标签')) { fmt = '产品维度标签树（三级）'; src = ['三级标签', '全局标签']; }
    else if (hasVal('全局标签')) { fmt = '全局标签（无标签树）'; src = ['全局标签']; }
    else { fmt = '无标签数据'; src = []; }

    const unmatched = new Map();
    let total = 0, matched = 0, deprecated = 0, conflictRows = 0;
    const conflict = new Map();
    for (const r of res.rows) {
      let raw = '';
      for (const c of src) { if (s(r[c])) { raw = s(r[c]); break; } }
      TREE_COLS.forEach((c) => (r[c] = ''));
      r['标签已废弃'] = '';
      if (!raw) { r['全局标签'] = ''; continue; }
      total++;
      const hit = lookup(dict, raw);
      if (!hit) { r['全局标签'] = raw; unmatched.set(raw, (unmatched.get(raw) || 0) + 1); continue; }
      matched++;
      r['全局标签'] = hit.key;
      TREE_COLS.forEach((c) => (r[c] = hit.rec[c] || ''));
      // 情感以标签字典为准：打标情感与字典不一致时纠正，原值留在「原始标签情感」
      const want = hit.rec.情感, got = s(r['标签情感']);
      if (want && !got) r['标签情感'] = want;
      else if (want && got !== want) {
        const k = `${hit.key}｜打成${got}→纠正为${want}`; conflict.set(k, (conflict.get(k) || 0) + 1); conflictRows++;
        r['原始标签情感'] = got; r['标签情感'] = want;
      }
      if (hit.rec.废弃) { r['标签已废弃'] = '是'; deprecated++; }
    }
    // 纠正情感后，同一帖子 + 型号 + 标签可能出现两行（原来正负各打了一次），合并为一行
    let merged = 0;
    if (conflictRows) {
      const seen = new Set();
      res.rows = res.rows.filter((r) => {
        if (!r['全局标签']) return true;
        const k = [r['Id'], r['品牌'], r['型号'], r['全局标签']].map(s).join('\u0001');
        if (seen.has(k)) { merged++; return false; }
        seen.add(k); return true;
      });
      res.report.outRows = res.rows.length;
    }
    // 新列插到「标签情感」后面
    const add = ['全局标签', ...(conflictRows ? ['原始标签情感'] : []), ...TREE_COLS, '标签已废弃'].filter((c) => !has(c) || c === '全局标签');
    let header = res.header.filter((c) => !add.includes(c));
    const at = header.indexOf('标签情感') >= 0 ? header.indexOf('标签情感') + 1 : header.length;
    header.splice(at, 0, ...add);
    res.header = header;
    const views = Object.keys(VIEWS).filter((v) => res.rows.some((r) => r[VIEWS[v][0]]));
    Object.assign(res.report, {
      tagConflictRows: conflictRows, tagConflict: [...conflict].sort((a, b) => b[1] - a[1]), tagMerged: merged,
      tagFormat: fmt, tagTotal: total, tagMatched: matched, tagDeprecated: deprecated,
      tagUnmatched: [...unmatched].sort((a, b) => b[1] - a[1]), tagViews: views,
      defaultView: fmt.startsWith('用研') ? '产品力' : (views.includes('产品维度') ? '产品维度' : views[0]),
    });
    return res;
  }

  const sentOf = (dict, t) => { const h = lookup(dict, t); return h ? h.rec.情感 : ''; };
  return { TREE_COLS, VIEWS, buildDict, parseDictSheet, enrich, lookup, sentOf };
});
