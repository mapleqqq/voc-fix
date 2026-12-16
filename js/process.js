/*
 * VOC 打标数据修复 —— 核心处理逻辑（纯函数，浏览器与 Node 通用）
 *
 * 问题：原始导出里，同一条帖子(Id)的同一个标签被拆成多行，
 *       一行只有「品牌」，一行只有「型号」，一行只有「三级品类」……
 * 处理：按 Id + 标签 分组 → 合并为「帖子 × 型号(无型号则品牌) × 标签」一行
 *       → 用型号库补空值（原数据优先）→ 删除全空列 → 导出
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VOCFix = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SEP = /[；;]/;
  // 标签相关列：决定「哪一个标签」
  const TAG_COLS = ['标签树', '一级标签', '二级标签', '三级标签', '四级标签', '标签情感', '标签意图', '全局标签'];
  // 被拆散到不同行的「商品维度」列
  const ENTITY_COLS = ['本竞品', '二级品类', '三级品类', '价格带', '品牌', '型号', '型号简写'];
  // 型号库可补全的列
  const LIB_COLS = ['品牌', '一级品类', '二级品类', '三级品类', '价格带'];
  const EMPTY = new Set(['', 'nan', 'none', 'null', 'undefined']);
  const ZERO = new Set(['0', '0.0', '0.00']);

  const norm = (v) => (v === null || v === undefined ? '' : String(v)).replace(/[​-‏﻿]/g, '').trim();
  const isEmpty = (v) => EMPTY.has(norm(v).toLowerCase());
  const split = (v) => norm(v).split(SEP).map(norm).filter(Boolean);
  const uniq = (arr) => [...new Set(arr)];
  const prefix = (s) => norm(s).split('/')[0];

  /** 型号库：rows 为对象数组，至少含「型号」「品牌」 */
  function buildLibrary(rows) {
    const map = new Map();
    const duplicates = [];
    for (const r of rows || []) {
      const model = norm(r['型号']);
      if (!model) continue;
      const rec = {};
      LIB_COLS.forEach((c) => (rec[c] = norm(r[c])));
      if (map.has(model)) { duplicates.push(model); continue; } // 重复型号保留第一条
      map.set(model, rec);
    }
    return { map, duplicates: uniq(duplicates) };
  }

  /** 在二维数组中定位表头行（含 Id 和 型号 的那一行） */
  function findHeader(aoa) {
    for (let i = 0; i < Math.min(aoa.length, 30); i++) {
      const row = (aoa[i] || []).map(norm);
      if (row.includes('Id') && row.includes('型号')) return i;
    }
    throw new Error('没有找到表头行（需要同时包含「Id」和「型号」列）');
  }

  /**
   * 主处理函数
   * @param aoa   sheet 的二维数组（含表头前的筛选条件行）
   * @param lib   buildLibrary() 的结果
   * @param opts  { ownBrand: '韶音/Shokz' }
   */
  function processSheet(aoa, lib, opts = {}) {
    const ownBrand = norm(opts.ownBrand || '韶音/Shokz');
    const libMap = (lib && lib.map) || new Map();

    const h = findHeader(aoa);
    const preface = aoa.slice(0, h).map((r) => norm((r || [])[0])).filter(Boolean);
    // 表头去重：重复列名加 _2、_3
    const seen = {};
    const header = (aoa[h] || []).map((c) => {
      let n = norm(c) || '未命名列';
      seen[n] = (seen[n] || 0) + 1;
      return seen[n] > 1 ? `${n}_${seen[n]}` : n;
    });
    // 输入行保持为数组（不转对象，省内存）；用列下标取值
    const rows = [];
    for (let i = h + 1; i < aoa.length; i++) { const r = aoa[i]; if (r && r.some((v) => !isEmpty(v))) rows.push(r); }
    const ci = {}; header.forEach((c, i) => { if (!(c in ci)) ci[c] = i; });
    const g = (r, c) => { const v = r[ci[c]]; return v === undefined || v === null ? '' : v; };

    const has = (c) => header.includes(c);
    const tagCols = TAG_COLS.filter(has);
    const entCols = ENTITY_COLS.filter(has);
    const postCols = header.filter((c) => !tagCols.includes(c) && !entCols.includes(c));
    if (!has('Id')) throw new Error('缺少 Id 列');

    // ---- 1. 按 Id 分组 ----
    const byId = new Map();
    rows.forEach((r, i) => {
      const id = norm(g(r, 'Id')) || `__row${i}`;
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(r);
    });

    const firstVal = (list, col) => {
      for (const r of list) { const v = g(r, col); if (!isEmpty(v)) return v; }
      return '';
    };
    const valsOf = (list, col) => uniq(list.flatMap((r) => split(g(r, col))));
    const joined = (list, col) => uniq(list.map((r) => norm(g(r, col))).filter((v) => !isEmpty(v)));

    const out = [];
    const stats = { filled: {}, unmatched: {}, multiModelPosts: 0, noEntityRows: 0 };
    const fill = (col) => (stats.filled[col] = (stats.filled[col] || 0) + 1);

    for (const [id, list] of byId) {
      // 帖子级字段：整个 Id 内取第一个非空值
      // 帖子级字段只存一份，各输出行通过原型共享（大数据量时省内存）
      const post = {};
      postCols.forEach((c) => { const v = firstVal(list, c); if (v !== '') post[c] = v; });

      // ---- 2. Id 内按标签分组 ----
      const byTag = new Map();
      for (const r of list) {
        const key = tagCols.map((c) => norm(g(r, c))).join('\u0001');
        if (!byTag.has(key)) byTag.set(key, []);
        byTag.get(key).push(r);
      }
      const idModels = valsOf(list, '型号');
      const idBrands = valsOf(list, '品牌');
      if (idModels.length > 1) stats.multiModelPosts++;

      for (const [, grp] of byTag) {
        let models = valsOf(grp, '型号');
        let brands = valsOf(grp, '品牌');
        if (!models.length && !brands.length) { models = idModels; brands = idBrands; } // 兜底：用帖子级
        const tag = {};
        tagCols.forEach((c) => (tag[c] = firstVal(grp, c)));
        // 原数据中各商品列的取值（可能为多值）
        const orig = {};
        entCols.concat(['一级品类']).forEach((c) => (orig[c] = joined(grp, c)));
        const origOf = (c) => (orig[c] && orig[c].length ? orig[c] : joined(list, c)); // 标签组内没有就看整个帖子

        // 实体列表：有型号按型号拆，否则按品牌拆
        const entities = models.length
          ? models.map((m) => ({ model: m }))
          : brands.length ? brands.map((b) => ({ brand: b })) : [{}];
        const single = entities.length === 1;
        if (!models.length && !brands.length) stats.noEntityRows++;

        for (const e of entities) {
          const row = Object.assign(Object.create(post), tag);
          const libRec = e.model ? libMap.get(e.model) : null;
          if (e.model && !libRec) stats.unmatched[e.model] = (stats.unmatched[e.model] || 0) + 1;

          // 原数据优先：仅当原值唯一且本组只有一个实体时，原值才明确属于该实体
          const pick = (col, libVal) => {
            const o = origOf(col);
            const oneVal = o.length === 1 && !SEP.test(o[0]);
            if (single && oneVal) return o[0];
            if (libVal) { fill(col); return libVal; }
            return single ? o.join('；') : '';
          };

          // 型号 / 品牌
          if (has('型号')) row['型号'] = e.model || '';
          let brand;
          if (e.brand) brand = e.brand;
          else {
            const ob = origOf('品牌').flatMap(split);
            if (single && ob.length === 1) brand = ob[0];
            else if (libRec && libRec['品牌']) { brand = libRec['品牌']; fill('品牌'); }
            else brand = ob.find((b) => prefix(b) === prefix(e.model)) || (ob.length === 1 ? ob[0] : '');
          }
          if (has('品牌')) row['品牌'] = brand;

          ['一级品类', '二级品类', '三级品类', '价格带'].forEach((c) => {
            if (has(c)) row[c] = pick(c, libRec ? libRec[c] : '');
          });
          if (has('型号简写')) {
            const o = origOf('型号简写');
            row['型号简写'] = single && o.length === 1 ? o[0] : '';
          }
          if (has('本竞品')) {
            const o = origOf('本竞品');
            if (single && o.length === 1 && !SEP.test(o[0])) row['本竞品'] = o[0];
            else if (brand) { row['本竞品'] = split(brand).includes(ownBrand) ? '本品' : '竞品'; fill('本竞品'); }
            else row['本竞品'] = '';
          }
          out.push(row);
        }
      }
    }

    // ---- 3. 去重：同一帖子 + 型号/品牌 + 标签 只保留一行 ----
    const dedupKey = (r) => [r['Id'], r['品牌'], r['型号']].concat(tagCols.map((c) => r[c])).map(norm).join('\u0001');
    const seenKey = new Set();
    const result = out.filter((r) => (seenKey.has(dedupKey(r)) ? false : (seenKey.add(dedupKey(r)), true)));

    // ---- 4. 空列识别 ----
    const { emptyCols, zeroCols } = findEmpty(header, result);

    return {
      header,
      rows: result,
      emptyCols,
      zeroCols,
      preface,
      report: {
        rawRows: rows.length,
        posts: byId.size,
        outRows: result.length,
        multiModelPosts: stats.multiModelPosts,
        noEntityRows: stats.noEntityRows,
        filled: stats.filled,
        unmatched: Object.entries(stats.unmatched).sort((a, b) => b[1] - a[1]),
        libDuplicates: (lib && lib.duplicates) || [],
      },
    };
  }

  /**
   * 读表时的行裁剪器（流式读取用）：同一 Id 第二次出现时，只保留标签/商品维度列，
   * 帖子级的长文本（标题、内容、链接…）只存第一份。处理结果与不裁剪完全一致。
   */
  function makeCompactor() {
    const st = {};
    return (sheet, arr, own) => {
      let S = st[sheet] || (st[sheet] = { n: 0, keep: null, idCol: -1, seen: new Set() });
      S.n++;
      if (!S.keep) {
        const row = arr.map(norm);
        if (S.n <= 30 && row.includes('Id') && row.includes('型号')) {
          S.idCol = row.indexOf('Id');
          const k = new Set(['Id', '一级品类', ...TAG_COLS, ...ENTITY_COLS]);
          S.keep = row.map((c) => k.has(c));
        }
        return true;
      }
      const id = arr[S.idCol];
      if (id === undefined || id === '') return true;
      // 存 Id 前先复制，否则会通过子串引用把整块 XML 留在内存里
      if (!S.seen.has(id)) { S.seen.add(typeof id === 'string' && own ? own(id) : id); return true; }
      for (let j = 0; j < arr.length; j++) if (arr[j] !== undefined && !S.keep[j]) delete arr[j];
      return true;
    };
  }

  /** 空列识别：全空 / 全为 0 */
  function findEmpty(header, rows) {
    const emptyCols = [], zeroCols = [];
    header.forEach((c) => {
      let allEmpty = true, allZero = true;
      for (const r of rows) {
        const v = norm(r[c]).toLowerCase();
        if (EMPTY.has(v)) continue;
        allEmpty = false;
        if (!ZERO.has(v)) { allZero = false; break; }
      }
      if (allEmpty) emptyCols.push(c); else if (allZero) zeroCols.push(c);
    });
    return { emptyCols, zeroCols };
  }

  /** 生成导出用的表：主表 + 处理报告 */
  function buildOutput(res, dropCols) {
    const drop = new Set(dropCols || []);
    const cols = res.header.filter((c) => !drop.has(c));
    const main = [cols].concat(res.rows.map((r) => cols.map((c) => r[c])));
    const R = res.report;
    const rep = [
      ['项目', '值'],
      ['原始行数', R.rawRows],
      ['帖子数（Id 去重）', R.posts],
      ['修订后行数', R.outRows],
      ['一帖多型号的帖子数', R.multiModelPosts],
      ['无品牌无型号的行数', R.noEntityRows],
      ['删除的列', [...drop].join('、') || '无'],
      ...(R.tagFormat ? [['识别的数据格式', R.tagFormat], ['标签字典匹配', `${R.tagMatched} / ${R.tagTotal} 行`], ['已废弃标签行数', R.tagDeprecated]] : []),
      [],
      ['型号库补全的字段', '补全次数'],
      ...Object.entries(R.filled),
      [],
      ['型号库中未匹配到的型号', '出现次数'],
      ...(R.unmatched.length ? R.unmatched : [['无', '']]),
      [],
      ...(R.tagUnmatched && R.tagUnmatched.length ? [[], ['标签字典中未匹配到的标签', '出现次数'], ...R.tagUnmatched] : []),
      ...(R.tagConflict && R.tagConflict.length ? [[], ['标签情感与字典不一致（AI 打标修正候选）', '行数'], ...R.tagConflict] : []),
      ['型号库重复型号（取第一条）', R.libDuplicates.join('、') || '无'],
      [],
      ['原始筛选条件'],
      ...res.preface.map((p) => [p]),
    ];
    return { main, report: rep };
  }

  return { buildLibrary, findHeader, processSheet, buildOutput, findEmpty, makeCompactor, norm, split };
});
