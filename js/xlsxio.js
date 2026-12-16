/*
 * 流式 xlsx 读写（基于 fflate）
 *  - 读：直接解析 zip 中央目录，按 sheet 边解压边逐行解析，不把整张表的 XML 读进内存
 *        → 不受浏览器字符串长度限制，可读几百 MB 的 xlsx
 *  - 写：边生成边压缩，超过 100 万行自动分 sheet
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('fflate'));
  else root.XlsxIO = factory(root.fflate);
})(typeof self !== 'undefined' ? self : this, function (fflate) {
  'use strict';
  const td = () => new TextDecoder('utf-8');

  // ---------- zip 目录 ----------
  async function readSlice(file, start, end) { return new Uint8Array(await file.slice(start, end).arrayBuffer()); }
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216;
  const u64 = (b, o) => u32(b, o) + u32(b, o + 4) * 4294967296;

  async function listEntries(file) {
    const size = file.size, tail = Math.min(size, 65557);
    const b = await readSlice(file, size - tail, size);
    let e = -1;
    for (let i = b.length - 22; i >= 0; i--) if (u32(b, i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('不是有效的 xlsx 文件');
    let cdSize = u32(b, e + 12), cdOff = u32(b, e + 16);
    if (cdOff === 0xffffffff || cdSize === 0xffffffff) { // zip64
      const loc = e - 20;
      if (loc >= 0 && u32(b, loc) === 0x07064b50) {
        const z = await readSlice(file, u64(b, loc + 8), u64(b, loc + 8) + 56);
        cdSize = u64(z, 40); cdOff = u64(z, 48);
      }
    }
    const cd = await readSlice(file, cdOff, cdOff + cdSize);
    const out = {}; let p = 0;
    while (p + 46 <= cd.length && u32(cd, p) === 0x02014b50) {
      const method = u16(cd, p + 10), nl = u16(cd, p + 28), el = u16(cd, p + 30), cl = u16(cd, p + 32);
      let comp = u32(cd, p + 20), unc = u32(cd, p + 24), off = u32(cd, p + 42);
      const name = td().decode(cd.subarray(p + 46, p + 46 + nl));
      let x = p + 46 + nl; const xe = x + el;
      while (x + 4 <= xe) { // zip64 扩展字段
        const id = u16(cd, x), sz = u16(cd, x + 2); let q = x + 4;
        if (id === 1) { if (unc === 0xffffffff) { unc = u64(cd, q); q += 8; } if (comp === 0xffffffff) { comp = u64(cd, q); q += 8; } if (off === 0xffffffff) { off = u64(cd, q); } }
        x += 4 + sz;
      }
      out[name] = { name, method, comp, unc, off };
      p += 46 + nl + el + cl;
    }
    return out;
  }

  /** 流式解压某个条目，按块回调已解码的文本 */
  async function streamEntry(file, ent, onText, onBytes) {
    const lh = await readSlice(file, ent.off, ent.off + 30);
    const start = ent.off + 30 + u16(lh, 26) + u16(lh, 28);
    const dec = td();
    const reader = file.slice(start, start + ent.comp).stream().getReader();
    let pending = [];
    const sink = (chunk, final) => { const t = dec.decode(chunk, { stream: !final }); if (t) pending.push(t); };
    const inf = ent.method === 8 ? new fflate.Inflate(sink) : null;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (inf) inf.push(value, false); else sink(value, false);
      if (onBytes) onBytes(value.length);
      if (pending.length) { const t = pending.join(''); pending = []; onText(t, false); }
    }
    if (inf) inf.push(new Uint8Array(0), true); else sink(new Uint8Array(0), true);
    onText(pending.join(''), true);
  }
  async function entryText(file, ent) { let s = ''; await streamEntry(file, ent, (t) => (s += t)); return s; }

  // ---------- XML 工具 ----------
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const unesc = (s) => (s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e] || m)));
  const colIdx = (ref) => { let n = 0; for (let i = 0; i < ref.length; i++) { const c = ref.charCodeAt(i); if (c < 65 || c > 90) break; n = n * 26 + c - 64; } return n - 1; };
  const textOf = (xml) => { let s = '', m; const re = /<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g; while ((m = re.exec(xml))) if (m[1]) s += m[1]; return unesc(s); };

  /**
   * 读取所有 sheet
   * opts.onRow(sheetName, rowArray)  每行回调（返回 false 可丢弃该行）
   * opts.onProgress(done, total, sheetName)
   */
  async function read(file, opts = {}) {
    const ents = await listEntries(file);
    const wbE = ents['xl/workbook.xml']; if (!wbE) throw new Error('缺少 workbook.xml');
    const wb = await entryText(file, wbE);
    const relsE = ents['xl/_rels/workbook.xml.rels'];
    const rels = relsE ? await entryText(file, relsE) : '';
    const target = {}; let m;
    const reRel = /<Relationship\b[^>]*>/g;
    while ((m = reRel.exec(rels))) {
      const id = /\bId="([^"]+)"/.exec(m[0]), t = /\bTarget="([^"]+)"/.exec(m[0]);
      if (id && t) target[id[1]] = t[1].replace(/^\//, '').replace(/^(?!xl\/)/, 'xl/');
    }
    const sheets = []; const reSh = /<sheet\b[^>]*>/g;
    while ((m = reSh.exec(wb))) {
      const name = /\bname="([^"]*)"/.exec(m[0]), rid = /\br:id="([^"]+)"/.exec(m[0]) || /\bid="([^"]+)"/.exec(m[0]);
      const path = rid && target[rid[1]];
      if (name && path && ents[path]) sheets.push({ name: unesc(name[1]), ent: ents[path] });
    }
    // 共享字符串
    const ss = [];
    const ssE = ents['xl/sharedStrings.xml'];
    const total = sheets.reduce((a, s) => a + s.ent.comp, 0) + (ssE ? ssE.comp : 0);
    let doneBytes = 0;
    const prog = (n, name) => { doneBytes += n; if (opts.onProgress) opts.onProgress(doneBytes, total, name); };
    if (ssE) {
      let buf = '';
      await streamEntry(file, ssE, (t, fin) => {
        buf += t; const end = fin ? buf.length : buf.lastIndexOf('</si>') + 5;
        if (end < 5) return;
        const seg = buf.slice(0, end); buf = buf.slice(end);
        const re = /<si>([\s\S]*?)<\/si>|<si\/>/g; let q;
        while ((q = re.exec(seg))) ss.push(q[1] ? textOf(q[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')) : '');
      }, (n) => prog(n, '共享字符串'));
    }
    // 短字符串驻留：重复值共用一个字符串对象
    // 正则截出的子串会引用整块 XML（V8 sliced string），必须复制成独立字符串才能释放原块
    const te = new TextEncoder(), tdc = new TextDecoder();
    const own = (v) => (v.length < 13 ? v : tdc.decode(te.encode(v)));
    const pool = new Map();
    const intern = (v) => { if (v.length > 48) return own(v); let x = pool.get(v); if (x === undefined) { x = own(v); if (pool.size < 300000) pool.set(x, x); } return x; };

    const result = [];
    for (const sh of sheets) {
      const rows = []; let buf = '';
      const reRow = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;
      const reC = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      const parseRows = (seg) => {
        reRow.lastIndex = 0; let r;
        while ((r = reRow.exec(seg))) {
          const arr = []; const body = r[1];
          if (body) {
            reC.lastIndex = 0; let c, pos = 0;
            while ((c = reC.exec(body))) {
              const at = c[1], inner = c[2];
              const ref = /\br="([A-Z]+)\d*"/.exec(at); const ci = ref ? colIdx(ref[1]) : pos; pos = ci + 1;
              if (!inner) continue;
              const tm = /\bt="(\w+)"/.exec(at), t = tm ? tm[1] : 'n';
              let v;
              if (t === 'inlineStr') v = textOf(inner);
              else {
                const vm = /<v>([\s\S]*?)<\/v>/.exec(inner); if (!vm) continue;
                if (t === 's') v = ss[+vm[1]];
                else if (t === 'b') v = vm[1] === '1';
                else if (t === 'str' || t === 'e') v = unesc(vm[1]);
                else { const num = +vm[1]; v = Number.isNaN(num) ? vm[1] : num; }
              }
              if (v === '' || v === undefined) continue;
              arr[ci] = v;
            }
          }
          // 先让调用方裁剪（丢掉重复的长文本），再把剩下的字符串复制/驻留
          if (opts.onRow && opts.onRow(sh.name, arr, own) === false) continue;
          for (let j = 0; j < arr.length; j++) if (typeof arr[j] === 'string') arr[j] = intern(arr[j]);
          rows.push(arr);
        }
      };
      await streamEntry(file, sh.ent, (t, fin) => {
        buf += t;
        const end = fin ? buf.length : buf.lastIndexOf('</row>') + 6;
        if (end < 6) return;
        parseRows(buf.slice(0, end)); buf = buf.slice(end);
      }, (n) => prog(n, sh.name));
      result.push({ name: sh.name, rows });
    }
    return result;
  }

  // ---------- 写 ----------
  const MAX_ROWS = 1000000;
  const xesc = (s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const colName = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

  /**
   * sheets: [{ name, count, row(i) -> array }]（第 0 行通常是表头）
   * 返回 Blob
   */
  async function write(sheets, onProgress) {
    const parts = []; let err = null;
    const zip = new fflate.Zip((e, chunk) => { if (e) err = e; else parts.push(chunk); });
    const enc = new TextEncoder();
    const addText = (name, text) => { const f = new fflate.ZipDeflate(name, { level: 1 }); zip.add(f); f.push(enc.encode(text), true); };
    // 超过行数上限拆分
    const list = [];
    for (const s of sheets) {
      if (s.count <= MAX_ROWS) { list.push(s); continue; }
      const head = s.row(0);
      for (let k = 0, from = 1; from < s.count; k++, from += MAX_ROWS - 1) {
        const f0 = from, n = Math.min(MAX_ROWS - 1, s.count - from);
        list.push({ name: `${s.name.slice(0, 28)}_${k + 1}`, count: n + 1, row: (i) => (i === 0 ? head : s.row(f0 + i - 1)) });
      }
    }
    const totalRows = list.reduce((a, s) => a + s.count, 0); let done = 0;
    for (let si = 0; si < list.length; si++) {
      const s = list[si];
      const f = new fflate.ZipDeflate(`xl/worksheets/sheet${si + 1}.xml`, { level: 1 }); zip.add(f);
      f.push(enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'), false);
      let batch = [];
      for (let i = 0; i < s.count; i++) {
        const r = s.row(i) || [];
        let x = `<row r="${i + 1}">`;
        for (let j = 0; j < r.length; j++) {
          const v = r[j]; if (v === undefined || v === null || v === '') continue;
          const ref = colName(j) + (i + 1);
          if (typeof v === 'number' && Number.isFinite(v)) x += `<c r="${ref}"><v>${v}</v></c>`;
          else x += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xesc(String(v))}</t></is></c>`;
        }
        batch.push(x + '</row>');
        if (batch.length >= 2000) {
          f.push(enc.encode(batch.join('')), false); batch = []; done += 2000;
          if (onProgress) { onProgress(done, totalRows); await new Promise((r) => setTimeout(r, 0)); }
          if (err) throw err;
        }
      }
      f.push(enc.encode(batch.join('') + '</sheetData></worksheet>'), true);
      done += batch.length;
    }
    const names = list.map((s, i) => `<sheet name="${xesc(s.name.replace(/[\\/?*[\]:]/g, '_').slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
    addText('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
    addText('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    addText('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names}</sheets></workbook>`);
    addText('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
    addText('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
    zip.end();
    if (err) throw err;
    return new Blob(parts, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  return { read, write, listEntries };
});
