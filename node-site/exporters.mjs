// Report exporters: PDF, Word (.docx), Excel (.xlsx) and CSV — no external dependencies.
// All exporters render the same "document model":
//   { title, subtitle, meta: [[label, value]...], sections: [{ title, columns: [{ label, width, type }], rows: [[...]], totals? }] }
// Column types: 'text' | 'money' | 'int' | 'date'
import zlib from 'node:zlib';
import fs from 'node:fs';

// ---------------------------------------------------------------- ZIP (for xlsx / docx)
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function zip(files) {
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals = []; const centrals = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const comp = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(dosTime, 10); lh.writeUInt16LE(dosDate, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, name, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(dosTime, 12); ch.writeUInt16LE(dosDate, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += lh.length + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

// ---------------------------------------------------------------- helpers
const xml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const fmtMoney = (n) => (n == null || n === '' ? '' : (n < 0 ? '-$' : '$') + Math.abs(Number(n)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmtDate = (v) => (v ? new Date(v).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
export const cellText = (v, type) => (type === 'money' ? fmtMoney(v) : type === 'date' ? fmtDate(v) : type === 'int' ? (v == null ? '' : String(v)) : String(v ?? ''));

export const MONEY_KEYS = new Set(['Ticket sales','Platform fees','Service fees (buyers)','Total collected','Avg order','Refunded amount']);
const isMoneyKey = (k) => MONEY_KEYS.has(k);

// ---------------------------------------------------------------- CSV
export function toCsv(model) {
  const q = (x) => { const s = String(x ?? ''); const safe = /^[=+\-@]/.test(s) ? "'" + s : s; return /[",\r\n]/.test(safe) || safe !== s ? `"${safe.replace(/"/g, '""')}"` : safe; };
  const out = [[model.title], [model.subtitle], []];
  for (const [k, v] of model.meta || []) out.push([k, isMoneyKey(k) ? Number(v).toFixed(2) : v]);
  for (const s of model.sections) {
    out.push([], [s.title], s.columns.map((c) => c.label));
    for (const r of s.rows) out.push(r.map((v, i) => (s.columns[i].type === 'money' ? (v === '' || v == null ? '' : Number(v).toFixed(2)) : cellText(v, s.columns[i].type))));
    if (s.totals) out.push(s.totals.map((v, i) => (s.columns[i].type === 'money' && v !== '' ? Number(v).toFixed(2) : v ?? '')));
  }
  return '\ufeff' + out.map((r) => r.map(q).join(',')).join('\r\n');
}

// ---------------------------------------------------------------- XLSX
function colName(i) { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
function excelDate(v) {
  const d = new Date(v);
  if (isNaN(d)) return null;
  return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) / 86400000) + 25569;
}
export function toXlsx(model) {
  // styles: 0 normal, 1 header, 2 money, 3 total-text, 4 total-money, 5 title, 6 subtitle, 7 date, 8 int, 9 total-int, 10 meta label
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="mmm d, yyyy h:mm AM/PM"/></numFmts>
<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="18"/><color rgb="FF376EB8"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF376EB8"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF9CA3AF"/></top><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="11">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>
<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="1" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  const sheets = [];
  const usedNames = new Set();
  const sheetName = (t) => {
    let n = t.replace(/[\[\]:*?/\\]/g, '').replace(/[^\x20-\x7E\u00A0-\uFFFF]/g, '').replace(/[\u{1F000}-\u{1FFFF}\u2600-\u27BF]/gu, '').trim().slice(0, 31) || 'Sheet';
    let k = 2, base = n; while (usedNames.has(n.toLowerCase())) n = (base.slice(0, 28) + ' ' + k++);
    usedNames.add(n.toLowerCase()); return n;
  };
  const str = (ref, v, s = 0) => `<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  const num = (ref, v, s) => `<c r="${ref}" s="${s}"><v>${Number(v)}</v></c>`;

  // Summary sheet
  {
    const rows = [`<row r="1">${str('A1', model.title, 5)}</row>`, `<row r="2">${str('A2', model.subtitle, 6)}</row>`];
    let r = 4;
    for (const [k, v] of model.meta || []) {
      const isMoney = typeof v === 'number' && isMoneyKey(k);
      rows.push(`<row r="${r}">${str('A' + r, k, 10)}${typeof v === 'number' ? num('B' + r, v, isMoney ? 2 : 8) : str('B' + r, v)}</row>`);
      r++;
    }
    sheets.push({ name: sheetName('Summary'), xml: `<cols><col min="1" max="1" width="34" customWidth="1"/><col min="2" max="2" width="48" customWidth="1"/></cols><sheetData>${rows.join('')}</sheetData>` });
  }

  for (const sec of model.sections) {
    const cols = sec.columns;
    const head = 4;
    const rows = [`<row r="1">${str('A1', sec.title, 5)}</row>`, `<row r="2">${str('A2', model.subtitle, 6)}</row>`];
    rows.push(`<row r="${head}" ht="20" customHeight="1">${cols.map((c, i) => str(colName(i) + head, c.label, 1)).join('')}</row>`);
    let r = head + 1;
    for (const row of sec.rows) {
      rows.push(`<row r="${r}">${row.map((v, i) => {
        const ref = colName(i) + r, t = cols[i].type;
        if (v === '' || v == null) return '';
        if (t === 'money') return num(ref, v, 2);
        if (t === 'int') return num(ref, v, 8);
        if (t === 'date') { const d = excelDate(v); return d == null ? str(ref, v) : num(ref, d, 7); }
        return str(ref, v);
      }).join('')}</row>`);
      r++;
    }
    if (sec.totals) {
      rows.push(`<row r="${r}">${sec.totals.map((v, i) => {
        const ref = colName(i) + r, t = cols[i].type;
        if (v === '' || v == null) return `<c r="${ref}" s="3"/>`;
        if (t === 'money') return num(ref, v, 4);
        if (t === 'int' && typeof v === 'number') return num(ref, v, 9);
        return str(ref, v, 3);
      }).join('')}</row>`);
    }
    const last = colName(cols.length - 1);
    const lastData = Math.max(head, head + sec.rows.length);
    sheets.push({
      name: sheetName(sec.sheet || sec.title),
      xml: `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
        + `<cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(8, Math.min(60, (c.width || 12) * 1.15)).toFixed(1)}" customWidth="1"/>`).join('')}</cols>`
        + `<sheetData>${rows.join('')}</sheetData>`
        + (sec.rows.length ? `<autoFilter ref="A${head}:${last}${lastData}"/>` : ''),
    });
  }

  const ws = (body) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${body}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  // pageSetup with fitTo requires sheetPr fitToPage; keep simple and valid:
  const wsFixed = (body) => ws(body).replace('<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>', '<pageSetup orientation="landscape"/>');
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(model.title)}</dc:title><dc:creator>TicketJunkies.com</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created></cp:coreProperties>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: styles },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: wsFixed(s.xml) })),
  ];
  return zip(files);
}

// ---------------------------------------------------------------- DOCX
export function toDocx(model) {
  const run = (text, { b = false, sz = 18, color = '', i = false } = {}) =>
    `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${b ? '<w:b/>' : ''}${i ? '<w:i/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${xml(text)}</w:t></w:r>`;
  const para = (runs, { after = 80, before = 0, align = '', keepNext = false } = {}) =>
    `<w:p><w:pPr>${keepNext ? '<w:keepNext/>' : ''}<w:spacing w:before="${before}" w:after="${after}"/>${align ? `<w:jc w:val="${align}"/>` : ''}</w:pPr>${runs}</w:p>`;
  const PAGE_W = 15840 - 1440; // landscape letter minus 0.5" margins (twips)
  const borders = '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="D5D9E0"/><w:left w:val="single" w:sz="4" w:color="D5D9E0"/><w:bottom w:val="single" w:sz="4" w:color="D5D9E0"/><w:right w:val="single" w:sz="4" w:color="D5D9E0"/><w:insideH w:val="single" w:sz="4" w:color="E5E7EB"/><w:insideV w:val="single" w:sz="4" w:color="E5E7EB"/></w:tblBorders>';
  const table = (cols, rows, totals) => {
    const total = cols.reduce((a, c) => a + (c.width || 12), 0);
    const widths = cols.map((c) => Math.floor(((c.width || 12) / total) * PAGE_W));
    const cell = (text, w, { header = false, shade = '', bold = false, right = false } = {}) =>
      `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${shade}"/>` : ''}<w:tcMar><w:top w:w="40" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/></w:tcMar></w:tcPr>`
      + `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/>${right ? '<w:jc w:val="right"/>' : ''}</w:pPr>${String(text).split('\n').map((ln, k) => (k ? '<w:r><w:br/></w:r>' : '') + run(ln, { b: header || bold, sz: 15, color: header ? 'FFFFFF' : '' })).join('')}</w:p></w:tc>`;
    const head = `<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>${cols.map((c, i) => cell(c.label, widths[i], { header: true, shade: '376EB8', right: c.type === 'money' || c.type === 'int' })).join('')}</w:tr>`;
    const body = rows.map((r, ri) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((v, i) => cell(cellText(v, cols[i].type), widths[i], { shade: ri % 2 ? 'F6F7FB' : '', right: cols[i].type === 'money' || cols[i].type === 'int' })).join('')}</w:tr>`).join('');
    const tot = totals ? `<w:tr>${totals.map((v, i) => cell(v === '' || v == null ? '' : cellText(v, cols[i].type), widths[i], { bold: true, shade: 'EEF2F7', right: cols[i].type === 'money' || cols[i].type === 'int' })).join('')}</w:tr>` : '';
    return `<w:tbl><w:tblPr><w:tblW w:w="${PAGE_W}" w:type="dxa"/>${borders}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="70" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${head}${body}${tot}</w:tbl>`;
  };
  const brand = run('TICKET', { b: true, sz: 30, color: '84D65F' }) + run('JUNK', { b: true, sz: 30, color: '376EB8' }) + run('IES', { b: true, sz: 30, color: 'EB742A' }) + run('.COM', { b: true, sz: 30, color: '376EB8' });
  let body = para(brand, { after: 60 })
    + para(run(model.title, { b: true, sz: 36 }), { after: 40 })
    + para(run(model.subtitle, { i: true, sz: 18, color: '6B7280' }), { after: 200 });
  if (model.meta?.length) {
    body += para(run('Summary', { b: true, sz: 24, color: '376EB8' }), { before: 120, after: 80, keepNext: true });
    body += table([{ label: 'Measure', width: 30 }, { label: 'Value', width: 50 }], model.meta.map(([k, v]) => [k, typeof v === 'number' && isMoneyKey(k) ? fmtMoney(v) : String(v)]));
  }
  for (const s of model.sections) {
    body += para(run(s.title, { b: true, sz: 24, color: '376EB8' }), { before: 280, after: 80, keepNext: true });
    body += s.rows.length ? table(s.columns, s.rows, s.totals) : para(run('No data for this period.', { i: true, color: '6B7280' }));
  }
  body += para(run(`Generated by TicketJunkies.com \u00b7 ${fmtDate(new Date())}`, { i: true, sz: 14, color: '9AA3B2' }), { before: 300 });
  const sect = '<w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr>';
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}${sect}</w:body></w:document>`;
  return zip([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(model.title)}</dc:title><dc:creator>TicketJunkies.com</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created></cp:coreProperties>` },
    { name: 'word/document.xml', data: doc },
  ]);
}

// ---------------------------------------------------------------- PDF
// Helvetica glyph widths (per 1000 em) for ASCII 32..126
const HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const WIN = { '\u2022': 0x95, '\u2013': 0x96, '\u2014': 0x97, '\u2018': 0x91, '\u2019': 0x92, '\u201c': 0x93, '\u201d': 0x94, '\u2026': 0x85, '\u20ac': 0x80, '\u2122': 0x99, '\u2713': 0x76 };
function winAnsi(s) {
  const out = [];
  for (const ch of String(s ?? '')) {
    const c = ch.codePointAt(0);
    if (WIN[ch] != null && ch !== '\u2713') out.push(WIN[ch]);
    else if (ch === '\u2713') out.push(0x2b); // ✓ → +
    else if (c === 10 || c === 13 || c === 9) out.push(32);
    else if (c >= 32 && c <= 126) out.push(c);
    else if (c >= 160 && c <= 255) out.push(c);
    else if (c > 0xffff || (c >= 0x2600 && c <= 0x27bf) || c === 0xfe0f) continue; // emoji
    else out.push(0x3f);
  }
  return Buffer.from(out);
}
const glyphW = (b, bold) => (b >= 32 && b <= 126 ? HW[b - 32] : b === 0x95 ? 350 : b === 0x97 ? 1000 : b === 0x96 ? 556 : 556) * (bold ? 1.06 : 1);
const textW = (buf, size, bold) => { let w = 0; for (const b of buf) w += glyphW(b, bold); return (w * size) / 1000; };
const pdfStr = (buf) => '(' + [...buf].map((b) => (b === 0x28 || b === 0x29 || b === 0x5c ? '\\' + String.fromCharCode(b) : b < 32 || b > 126 ? '\\' + b.toString(8).padStart(3, '0') : String.fromCharCode(b))).join('') + ')';

function wrap(text, width, size, bold, maxLines = 3) {
  const buf = winAnsi(text);
  if (textW(buf, size, bold) <= width) return [buf];
  const words = buf.toString('latin1').split(/ +/);
  const lines = []; let cur = '';
  const fits = (s) => textW(Buffer.from(s, 'latin1'), size, bold) <= width;
  for (let w of words) {
    while (!fits(w) && w.length > 1) { // break very long words
      let k = w.length; while (k > 1 && !fits((cur ? cur + ' ' : '') + w.slice(0, k))) k--;
      if (k <= 1 && cur) { lines.push(cur); cur = ''; continue; }
      lines.push((cur ? cur + ' ' : '') + w.slice(0, k)); cur = ''; w = w.slice(k);
    }
    const t = cur ? cur + ' ' + w : w;
    if (fits(t)) cur = t; else { if (cur) lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const keep = lines.slice(0, maxLines);
    let last = keep[maxLines - 1];
    while (last.length && !fits(last + '...')) last = last.slice(0, -1);
    keep[maxLines - 1] = last + '...';
    return keep.map((l) => Buffer.from(l, 'latin1'));
  }
  return lines.map((l) => Buffer.from(l, 'latin1'));
}

export function toPdf(model) {
  const W = 792, H = 612, M = 34, CW = W - 2 * M;
  const pages = []; let ops = []; let y = 0;
  const rgb = (hex) => [0, 2, 4].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const text = (x, yy, buf, size, bold = false, color = '1B1F2A') => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${x.toFixed(2)} ${yy.toFixed(2)} Td ${pdfStr(buf)} Tj ET`);
  const rect = (x, yy, w, h, color) => ops.push(`${rgb(color)} rg ${x.toFixed(2)} ${yy.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  const line = (x1, y1, x2, y2, color = 'E5E7EB', w = 0.5) => ops.push(`${rgb(color)} RG ${w} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  const newPage = () => {
    if (ops.length) pages.push(ops);
    ops = [];
    // header band
    let x = M;
    for (const [t, c] of [['TICKET', '84D65F'], ['JUNK', '376EB8'], ['IES', 'EB742A'], ['.COM', '376EB8']]) { const b = winAnsi(t); text(x, H - M - 12, b, 13, true, c); x += textW(b, 13, true); }
    const sub = winAnsi(model.title); text(W - M - textW(sub, 8, false), H - M - 10, sub, 8, false, '6B7280');
    line(M, H - M - 20, W - M, H - M - 20, 'EB742A', 1.2);
    y = H - M - 34;
  };
  const ensure = (h) => { if (y - h < M + 18) { newPage(); return true; } return false; };

  newPage();
  text(M, y - 16, winAnsi(model.title), 18, true); y -= 24;
  text(M, y - 9, winAnsi(model.subtitle), 9, false, '6B7280'); y -= 22;

  // summary grid (4 per row)
  if (model.meta?.length) {
    const boxW = (CW - 3 * 8) / 4, boxH = 38;
    model.meta.forEach(([k, v], i) => {
      if (i % 4 === 0) { ensure(boxH + 8); if (i) y -= boxH + 8; }
      const x = M + (i % 4) * (boxW + 8);
      rect(x, y - boxH, boxW, boxH, 'F2F4F8');
      rect(x, y - 2.5, boxW, 2.5, ['376EB8', '84D65F', 'EB742A', '376EB8'][i % 4]);
      text(x + 8, y - 14, winAnsi(k), 7.5, false, '6B7280');
      const val = typeof v === 'number' && isMoneyKey(k) ? fmtMoney(v) : String(v);
      text(x + 8, y - 30, wrap(val, boxW - 16, 12, true, 1)[0], 12, true);
    });
    y -= boxH + 18;
  }

  const FS = 7.2, LH = 9, PAD = 3;
  for (const sec of model.sections) {
    const total = sec.columns.reduce((a, c) => a + (c.width || 12), 0);
    const widths = sec.columns.map((c) => ((c.width || 12) / total) * CW);
    const drawHead = () => {
      const hl = sec.columns.map((c, i) => wrap(c.label, widths[i] - 2 * PAD, FS, true, 2));
      const hh = Math.max(...hl.map((l) => l.length)) * LH + 2 * PAD;
      rect(M, y - hh, CW, hh, '376EB8');
      let x = M;
      hl.forEach((ls, i) => {
        const right = sec.columns[i].type === 'money' || sec.columns[i].type === 'int';
        ls.forEach((b, k) => text(right ? x + widths[i] - PAD - textW(b, FS, true) : x + PAD, y - PAD - (k + 1) * LH + 2, b, FS, true, 'FFFFFF'));
        x += widths[i];
      });
      y -= hh;
    };
    ensure(46);
    text(M, y - 12, winAnsi(sec.title), 12, true, '376EB8'); y -= 18;
    if (!sec.rows.length) { text(M, y - 9, winAnsi('No data for this period.'), 8.5, false, '6B7280'); y -= 22; continue; }
    drawHead();
    const all = sec.rows.map((r) => ({ r, total: false })).concat(sec.totals ? [{ r: sec.totals, total: true }] : []);
    all.forEach(({ r, total: isTot }, ri) => {
      const cells = r.map((v, i) => wrap(v === '' || v == null ? '' : cellText(v, sec.columns[i].type), widths[i] - 2 * PAD, FS, isTot, 3));
      const rh = Math.max(1, ...cells.map((l) => l.length)) * LH + 2 * PAD;
      if (ensure(rh)) { text(M, y - 10, winAnsi(sec.title + ' (continued)'), 9, true, '376EB8'); y -= 16; drawHead(); }
      if (isTot) rect(M, y - rh, CW, rh, 'EEF2F7');
      else if (ri % 2) rect(M, y - rh, CW, rh, 'F7F8FB');
      let x = M;
      cells.forEach((ls, i) => {
        const right = sec.columns[i].type === 'money' || sec.columns[i].type === 'int';
        ls.forEach((b, k) => text(right ? x + widths[i] - PAD - textW(b, FS, isTot) : x + PAD, y - PAD - (k + 1) * LH + 2, b, FS, isTot));
        x += widths[i];
      });
      y -= rh;
      line(M, y, M + CW, y);
    });
    y -= 16;
  }
  pages.push(ops);

  // assemble PDF
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const catalog = add(null); const pagesObj = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const info = add(`<< /Title ${pdfStr(winAnsi(model.title))} /Producer (TicketJunkies.com) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}) >>`);
  const kids = [];
  pages.forEach((p, i) => {
    const footer = [`BT /F1 7 Tf ${rgb('9AA3B2')} rg ${M} ${M - 14} Td ${pdfStr(winAnsi('TicketJunkies.com  \u00b7  ' + fmtDate(new Date())))} Tj ET`];
    const pg = winAnsi(`Page ${i + 1} of ${pages.length}`);
    footer.push(`BT /F1 7 Tf ${rgb('9AA3B2')} rg ${(W - M - textW(pg, 7)).toFixed(2)} ${M - 14} Td ${pdfStr(pg)} Tj ET`);
    const content = Buffer.from([...p, ...footer].join('\n'), 'latin1');
    const deflated = zlib.deflateSync(content);
    const cs = add({ stream: deflated, dict: `<< /Length ${deflated.length} /Filter /FlateDecode >>` });
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${cs} 0 R >>`));
  });
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let pos = chunks[0].length; const xref = [];
  objs.forEach((o, i) => {
    xref.push(pos);
    let b;
    if (o && o.stream) b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${o.dict}\nstream\n`, 'latin1'), o.stream, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    else b = Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1');
    chunks.push(b); pos += b.length;
  });
  const xr = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${xref.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  chunks.push(Buffer.from(xr, 'latin1'));
  return Buffer.concat(chunks);
}

// ---------------------------------------------------------------- TICKET PDF (one ticket per page, vector QR)
// order: { id, buyerName, tickets[{code, tierName, price, checkedIn}], comp, status }
// ev:    { title, startsAt, endsAt, venue, address, city }
// qrMatrix: function(text) -> boolean[][]
// design: 'classic' | 'flyer' | 'night' | 'minimal' (Admin Panel → Ticket Designs)
// flyer:  { data, width, height, comps } from jpegInfo() — the event flyer as a JPEG on this server, or null

// v3.0.14: the TicketJunkies logo in the middle of every QR code (same square as qr.mjs → qrLogoBox)
let QR_LOGO = null;
function qrLogoPdf() {
  if (QR_LOGO === null) {
    try {
      const j = JSON.parse(fs.readFileSync(new URL('./qr-logo.json', import.meta.url), 'utf8')); const raw = zlib.inflateSync(Buffer.from(j.rgba, 'base64'));
      const rgb = Buffer.alloc(j.w * j.h * 3), al = Buffer.alloc(j.w * j.h);
      for (let i = 0; i < j.w * j.h; i++) { rgb[i * 3] = raw[i * 4]; rgb[i * 3 + 1] = raw[i * 4 + 1]; rgb[i * 3 + 2] = raw[i * 4 + 2]; al[i] = raw[i * 4 + 3]; }
      QR_LOGO = { w: j.w, h: j.h, rgb: zlib.deflateSync(rgb), alpha: zlib.deflateSync(al) };
    } catch { QR_LOGO = false; }
  }
  return QR_LOGO || null;
}
function qrLogoBoxOf(m) { if (!m || m.ecl !== 'H' || !qrLogoPdf()) return null; const n = m.length; let s = Math.round(n * 0.24); if ((n - s) % 2) s++; return { x: (n - s) / 2, y: (n - s) / 2, s, pad: 0.45 }; }
const inBox = (b, c, r) => !!b && c >= b.x && c < b.x + b.s && r >= b.y && r < b.y + b.s;
/** PDF objects for the logo: returns the image object number (with soft mask) or 0 */
function addQrLogo(add) { const L = qrLogoPdf(); if (!L) return 0; const a = add({ stream: L.alpha, dict: `<< /Type /XObject /Subtype /Image /Width ${L.w} /Height ${L.h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${L.alpha.length} >>` }); return add({ stream: L.rgb, dict: `<< /Type /XObject /Subtype /Image /Width ${L.w} /Height ${L.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask ${a} 0 R /Length ${L.rgb.length} >>` }); }

/** Width, height and colour components of a JPEG (from its SOF marker), or null when it isn't a usable baseline/progressive JPEG. */
export function jpegInfo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { i += 2; continue; }
    if (m === 0xd9 || m === 0xda) break;
    const len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (i + 10 > buf.length) return null;
      const bits = buf[i + 4], height = buf.readUInt16BE(i + 5), width = buf.readUInt16BE(i + 7), comps = buf[i + 9];
      if (bits !== 8 || !width || !height || ![1, 3, 4].includes(comps)) return null;
      return { data: buf, width, height, comps };
    }
    i += 2 + len;
  }
  return null;
}

export function ticketsPdf(order, ev, qrMatrix, { site = '', design = 'classic', flyer = null } = {}) {
  let usedQL = false;
  const W = 612, H = 792;
  const D = ['classic', 'flyer', 'night', 'minimal'].includes(design) ? design : 'classic';
  const img = flyer && flyer.data && flyer.width > 0 && flyer.height > 0 && [1, 3, 4].includes(flyer.comps) ? flyer : null;
  const rgb = (hex) => [0, 2, 4].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const f2 = (n) => Number(n).toFixed(2);
  const fmtWhen = (v) => (v ? new Date(v).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const night = D === 'night', minimal = D === 'minimal';
  const C = night ? { title: 'FFFFFF', tier: '84D65F', when: 'C9D1DC', where: '9AA3B2', code: '84D65F', label: '8B95A5', value: 'FFFFFF', rule: '2A3140' }
    : minimal ? { title: '111111', tier: '6B7280', when: '374151', where: '6B7280', code: '376EB8', label: '9AA3B2', value: '111111', rule: 'E5E7EB' }
    : { title: '1B1F2A', tier: 'EB742A', when: '374151', where: '6B7280', code: '376EB8', label: '9AA3B2', value: '1B1F2A', rule: 'E5E7EB' };
  const pages = order.tickets.map((t, idx) => {
    const ops = [];
    const text = (x, y, s, size, bold = false, color = '1B1F2A') => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${x.toFixed(2)} ${y.toFixed(2)} Td ${pdfStr(winAnsi(s))} Tj ET`);
    const center = (y, s, size, bold, color, x0 = 0, w = W) => { const b = winAnsi(s); text(x0 + (w - textW(b, size, bold)) / 2, y, s, size, bold, color); };
    const rect = (x, y, w, h, color) => ops.push(`${rgb(color)} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
    const rrect = (x, y, w, h, r) => {
      const k = r * 0.5523;
      return `${f2(x + r)} ${f2(y)} m ${f2(x + w - r)} ${f2(y)} l ${f2(x + w - r + k)} ${f2(y)} ${f2(x + w)} ${f2(y + r - k)} ${f2(x + w)} ${f2(y + r)} c `
        + `${f2(x + w)} ${f2(y + h - r)} l ${f2(x + w)} ${f2(y + h - r + k)} ${f2(x + w - r + k)} ${f2(y + h)} ${f2(x + w - r)} ${f2(y + h)} c `
        + `${f2(x + r)} ${f2(y + h)} l ${f2(x + r - k)} ${f2(y + h)} ${f2(x)} ${f2(y + h - r + k)} ${f2(x)} ${f2(y + h - r)} c `
        + `${f2(x)} ${f2(y + r)} l ${f2(x)} ${f2(y + r - k)} ${f2(x + r - k)} ${f2(y)} ${f2(x + r)} ${f2(y)} c h`;
    };
    const fillRR = (x, y, w, h, r, color) => ops.push(`${rgb(color)} rg ${rrect(x, y, w, h, r)} f`);
    // The flyer, scaled to fit its box with its shape kept (never stretched), optionally with rounded corners
    const drawFlyer = (bx, by, bw, bh, radius = 0) => {
      const s = Math.min(bw / img.width, bh / img.height);
      const w = img.width * s, h = img.height * s, x = bx + (bw - w) / 2, y = by + (bh - h) / 2;
      ops.push(`q ${radius ? rrect(x, y, w, h, radius) + ' W n ' : ''}${f2(w)} 0 0 ${f2(h)} ${f2(x)} ${f2(y)} cm /Im1 Do Q`);
    };
    const brand = (x, y, size, parts) => { let bx = x; for (const [s, c] of parts) { text(bx, y, s, size, true, c); bx += textW(winAnsi(s), size, true); } };
    const brandW = (size, parts) => parts.reduce((a, [s]) => a + textW(winAnsi(s), size, true), 0);
    const BRAND = [['TICKET', '84D65F'], ['JUNK', '6FA0E6'], ['IES', 'EB742A'], ['.COM', '6FA0E6']];
    const tn = `Ticket ${idx + 1} of ${order.tickets.length}`;
    const tnW = (size) => textW(winAnsi(tn), size, false);
    const cx = 56, cw = W - 112, top = H - 56;
    const bottom = img ? 70 : top - 600;
    let y;
    if (D === 'classic') {
      ops.push(`${rgb('EB742A')} RG 2 w [6 4] 0 d ${cx} ${bottom} ${cw} ${top - bottom} re S [] 0 d`);
      rect(cx, top - 70, cw, 70, '1B1F2A');
      brand(cx + 24, top - 44, 22, BRAND);
      text(cx + cw - 24 - tnW(11), top - 41, tn, 11, false, 'CFD5DF');
      y = top - 70;
      if (img) { rect(cx, y - 146, cw, 146, '2A303D'); drawFlyer(cx + 24, y - 138, cw - 48, 130, 6); y -= 146; }
      y -= 28;
    } else if (D === 'flyer') {
      ops.push(`${rgb('D1D5DB')} RG 1 w ${cx} ${bottom} ${cw} ${top - bottom} re S`);
      if (img) {
        const bh = Math.min(200, (cw * img.height) / img.width);
        rect(cx, top - bh, cw, bh, '1B1F2A');
        drawFlyer(cx, top - bh, cw, bh);
        y = top - bh;
        brand(cx + 20, y - 18, 10, [['TICKET', '3E7F22'], ['JUNK', '376EB8'], ['IES', 'EB742A'], ['.COM', '376EB8']]);
        text(cx + cw - 20 - tnW(9), y - 17, tn, 9, false, '6B7280');
        ops.push(`${rgb('E5E7EB')} RG 0.75 w ${cx} ${f2(y - 28)} m ${cx + cw} ${f2(y - 28)} l S`);
        y -= 40;
      } else {
        rect(cx, top - 56, cw, 56, 'EB742A');
        const parts = [['TICKETJUNKIES.COM', 'FFFFFF']];
        brand(cx + (cw - brandW(20, parts)) / 2, top - 36, 20, parts);
        text(cx + cw - 16 - tnW(9), top - 50, tn, 9, false, 'FDE7D8');
        y = top - 56 - 26;
      }
    } else if (night) {
      fillRR(cx, bottom, cw, top - bottom, 18, '12161F');
      brand(cx + 24, top - 34, 16, [['TICKET', '84D65F'], ['JUNKIES.COM', 'FFFFFF']]);
      text(cx + cw - 24 - tnW(10), top - 33, tn, 10, false, '9AA3B2');
      y = top - 50;
      if (img) { const bh = Math.min(150, ((cw - 48) * img.height) / img.width); drawFlyer(cx + 24, y - bh, cw - 48, bh, 12); y -= bh; }
      y -= 26;
    } else {
      ops.push(`${rgb('D1D5DB')} RG 0.75 w ${cx} ${bottom} ${cw} ${top - bottom} re S`);
      text(cx + 24, top - 30, 'TICKETJUNKIES.COM', 10, true, '111111');
      text(cx + cw - 24 - tnW(9), top - 30, tn, 9, false, '6B7280');
      y = top - 42;
      if (img) { const bw = 200, bh = Math.min(112, (bw * img.height) / img.width); drawFlyer(cx + (cw - bw) / 2, y - bh, bw, bh, 4); y -= bh + 4; }
      y -= 22;
    }
    // tier
    center(y - 14, String(t.tierName || 'Admission').toUpperCase(), minimal ? 11 : 14, true, C.tier, cx, cw); y -= 26;
    if (t.seat && t.seatId) { center(y - 10, ('SEAT: ' + t.seat).slice(0, 70), 12, true, C.title, cx, cw); y -= 20; }
    // title (wrapped, max 2 lines)
    for (const l of wrap(ev.title || 'Event', cw - 60, 24, true, 2)) { center(y - 22, l.toString('latin1'), 24, true, C.title, cx, cw); y -= 30; }
    center(y - 24, fmtWhen(ev.startsAt), 12.5, false, C.when, cx, cw); y -= 18;
    center(y - 24, [ev.venue, ev.address, ev.city].filter(Boolean).join(', ').slice(0, 90), 11.5, false, C.where, cx, cw); y -= 18;
    y -= night ? 40 : 38;
    // QR (as big as the room allows)
    const m = qrMatrix(t.code); const n = m.length;
    const size = Math.max(140, Math.min(minimal ? 220 : 250, y - (bottom + (night ? 146 : 130))));
    const mod = size / (n + 8);
    const qx = (W - size) / 2, qy = y - size;
    if (night) fillRR(qx - 12, qy - 12, size + 24, size + 24, 12, 'FFFFFF'); else rect(qx, qy, size, size, 'FFFFFF');
    ops.push(`${rgb('000000')} rg`);
    const lb = qrLogoBoxOf(m);
    m.forEach((row, r) => row.forEach((dark, c) => { if (dark && !inBox(lb, c, r)) ops.push(`${(qx + (c + 4) * mod).toFixed(2)} ${(qy + size - (r + 5) * mod).toFixed(2)} ${(mod + 0.05).toFixed(2)} ${(mod + 0.05).toFixed(2)} re`); }));
    ops.push('f');
    if (lb) { const ls = (lb.s - lb.pad * 2) * mod; ops.push(`q ${ls.toFixed(2)} 0 0 ${ls.toFixed(2)} ${(qx + (4 + lb.x + lb.pad) * mod).toFixed(2)} ${(qy + size - (4 + lb.y + lb.pad) * mod - ls).toFixed(2)} cm /QL Do Q`); usedQL = true; }
    // code
    const codeY = qy - (night ? 42 : 34);
    const cb = winAnsi(t.code); ops.push(`BT /F3 22 Tf ${rgb(C.code)} rg ${((W - cb.length * 13.2) / 2).toFixed(2)} ${codeY} Td ${pdfStr(cb)} Tj ET`);
    // details
    ops.push(`${rgb(C.rule)} RG 1 w ${cx + 30} ${codeY - 22} m ${cx + cw - 30} ${codeY - 22} l S`);
    const details = [['Attendee', t.holderName || order.buyerName], ['Order #', order.id.slice(-8).toUpperCase()], ['Price', order.comp ? 'Complimentary' : (t.price ? `$${Number(t.price).toFixed(2)}` : 'Free')]];
    const colW = (cw - 60) / 3;
    details.forEach(([k, v], i) => { const x0 = cx + 30 + i * colW; center(codeY - 44, k.toUpperCase(), 8.5, true, C.label, x0, colW); center(codeY - 60, String(v).slice(0, 28), 12, true, C.value, x0, colW); });
    if (order.status === 'refunded') { center(codeY - 90, 'REFUNDED - THIS TICKET IS NOT VALID', 13, true, night ? 'FF6B6B' : 'C62828', cx, cw); }
    else if (t.checkedIn) { center(codeY - 90, 'Already checked in', 11, true, night ? '84D65F' : '3E7F22', cx, cw); }
    // footer
    center(bottom - 26, 'Show this QR code at the door - on your phone or printed. Each ticket admits one person and can be scanned once.', 9, false, '6B7280');
    if (site) center(bottom - 40, `Your tickets are always in your dashboard: ${site}/#/tickets`, 9, false, '6B7280');
    return ops.join('\n');
  });

  const objs = []; const add = (s) => { objs.push(s); return objs.length; };
  const catalog = add(null); const pagesObj = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2b = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const f3 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');
  const info = add(`<< /Title ${pdfStr(winAnsi('Tickets - ' + (ev.title || '')))} /Producer (TicketJunkies.com) >>`);
  // the flyer is stored once and shared by every page
  const ql = usedQL ? addQrLogo(add) : 0;
  const im = img ? add({ stream: img.data, dict: `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /${img.comps === 1 ? 'DeviceGray' : img.comps === 4 ? 'DeviceCMYK' : 'DeviceRGB'}${img.comps === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : ''} /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.data.length} >>` }) : 0;
  const kids = pages.map((content) => {
    const d = zlib.deflateSync(Buffer.from(content, 'latin1'));
    const cs = add({ stream: d, dict: `<< /Length ${d.length} /Filter /FlateDecode >>` });
    return add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2b} 0 R /F3 ${f3} 0 R >>${im || ql ? ` /XObject <<${im ? ` /Im1 ${im} 0 R` : ''}${ql ? ` /QL ${ql} 0 R` : ''} >>` : ''} >> /Contents ${cs} 0 R >>`);
  });
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]; let pos = chunks[0].length; const xref = [];
  objs.forEach((o, i) => {
    xref.push(pos);
    const b = o && o.stream ? Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${o.dict}\nstream\n`, 'latin1'), o.stream, Buffer.from('\nendstream\nendobj\n', 'latin1')]) : Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1');
    chunks.push(b); pos += b.length;
  });
  chunks.push(Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${xref.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(chunks);
}

// ---------------------------------------------------------------- PRINTED TICKETS SHEET (Letter, 2 columns x 5 rows)
// tickets: [{ code, no, tierName, price, seat }]   ev: { title, startsAt, venue, address, city }
// design:  { mainColor, textColor, accent, stubColor, stubText, bgShade (0-80), promoter, extra, show: { promoter, event, when, where, tier, seat, price, extra } }
// bg: jpegInfo() of the background graphic (left section only) or null.  meta: { proof, ref, total }
export const PRINT_SHEET = { W: 612, H: 792, MX: 24, MY: 28, GX: 12, GY: 8, COLS: 2, ROWS: 5, STUB: 84 };
let PRINT_LOGO;
function printLogo() {
  if (PRINT_LOGO === undefined) {
    try { const j = JSON.parse(fs.readFileSync(new URL('./print-logo.json', import.meta.url), 'utf8')); PRINT_LOGO = { w: j.w, h: j.h, rgb: Buffer.from(j.rgb, 'base64'), alpha: Buffer.from(j.alpha, 'base64') }; }
    catch { PRINT_LOGO = null; }
  }
  return PRINT_LOGO;
}
export function printSheetPdf(tickets, ev, design, qrMatrix, bg = null, meta = {}) {
  let usedQL = false;
  const logo = printLogo();
  const { W, H, MX, MY, GX, GY, COLS, ROWS, STUB } = PRINT_SHEET;
  const TW = (W - 2 * MX - (COLS - 1) * GX) / COLS, TH = (H - 2 * MY - (ROWS - 1) * GY) / ROWS, MW = TW - STUB;
  const img = bg && bg.data && bg.width > 0 && bg.height > 0 && [1, 3, 4].includes(bg.comps) ? bg : null;
  const hex = (v, d) => (/^#?[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).replace('#', '').toUpperCase() : d);
  const D = design || {};
  const show = D.show || {};
  const on = (k) => show[k] !== false;
  const C = { main: hex(D.mainColor, '1B1F2A'), text: hex(D.textColor, 'FFFFFF'), accent: hex(D.accent, 'EB742A'), stub: hex(D.stubColor, 'FFFFFF'), stubText: hex(D.stubText, '1B1F2A') };
  const shade = Math.max(0, Math.min(80, Number(D.bgShade) || 0)) / 100;
  const rgb = (h) => [0, 2, 4].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const f2 = (n) => Number(n).toFixed(2);
  const fmtWhen = (v) => (v ? new Date(v).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const money = (n) => (Number(n) > 0 ? '$' + Number(n).toFixed(2) : 'FREE');
  const fit = (s, maxW, size, bold) => { let b = winAnsi(String(s || '')); if (textW(b, size, bold) <= maxW) return b; let t = b.toString('latin1'); while (t.length > 1 && textW(Buffer.from(t + '...', 'latin1'), size, bold) > maxW) t = t.slice(0, -1); return Buffer.from(t.trimEnd() + '...', 'latin1'); };
  const where = [ev.venue, ev.address, ev.city].filter(Boolean).join(', ');
  const whenText = fmtWhen(ev.startsAt);
  // Designer layers (design.mode === 'custom'): drawn bottom to top, clipped to the left part of each ticket
  const custom = D.mode === 'custom' && Array.isArray(D.items);
  const items = custom ? D.items.filter((it) => it && !it.hidden) : [];
  const imgs = new Map(); let imN = 3;
  for (const it of items) if (it.type === 'image' && !imgs.has(it.src)) { const j = meta.images && meta.images[it.src]; if (j && j.data && j.width > 0 && j.height > 0 && [1, 3, 4].includes(j.comps)) imgs.set(it.src, { name: 'Im' + imN++, w: j.width, h: j.height, info: j }); }
  const alphas = [...new Set(items.filter((it) => it.type === 'box').map((it) => Math.round(Number(it.opacity == null ? 100 : it.opacity))).filter((a) => a > 0 && a < 100))];
  const evDate = ev.startsAt ? new Date(ev.startsAt) : null;
  const fillText = (s, t) => {
    const map = { event: ev.title || '', when: whenText, where, venue: ev.venue || '', address: ev.address || '', city: ev.city || '',
      date: evDate ? evDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '',
      time: evDate ? evDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '',
      tier: t.tierName || '', price: money(t.price), seat: t.seat || '', number: String(t.no).padStart(4, '0') };
    return String(s == null ? '' : s).replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
  };
  const perPage = COLS * ROWS;
  const pages = [];
  for (let p = 0; p < Math.max(1, Math.ceil(tickets.length / perPage)); p++) {
    const ops = [];
    const txt = (x, y, buf, size, bold, color, font) => ops.push(`BT /${font || (bold ? 'F2' : 'F1')} ${size} Tf ${rgb(color)} rg ${f2(x)} ${f2(y)} Td ${pdfStr(buf)} Tj ET`);
    const rect = (x, y, w, h, color) => ops.push(`${rgb(color)} rg ${f2(x)} ${f2(y)} ${f2(w)} ${f2(h)} re f`);
    const circle = (cx, cy, r, color) => { const k = r * 0.5523; ops.push(`${rgb(color)} rg ${f2(cx + r)} ${f2(cy)} m ${f2(cx + r)} ${f2(cy + k)} ${f2(cx + k)} ${f2(cy + r)} ${f2(cx)} ${f2(cy + r)} c ${f2(cx - k)} ${f2(cy + r)} ${f2(cx - r)} ${f2(cy + k)} ${f2(cx - r)} ${f2(cy)} c ${f2(cx - r)} ${f2(cy - k)} ${f2(cx - k)} ${f2(cy - r)} ${f2(cx)} ${f2(cy - r)} c ${f2(cx + k)} ${f2(cy - r)} ${f2(cx + r)} ${f2(cy - k)} ${f2(cx + r)} ${f2(cy)} c f`); };
    // (v2.0.92: replaced by full cut lines across the page, drawn after the tickets. Kept for reference.)
    const cutMarks = (x, y, col, row, i, n) => {
      const k = []; const L = (a, b, c, d) => k.push(`${f2(a)} ${f2(b)} m ${f2(c)} ${f2(d)} l`);
      const lo = col === 0 ? [x - 3, 4] : [x - 1, x - GX / 2], ro = col === COLS - 1 ? [x + TW + 3, W - 4] : i + 1 >= n ? [x + TW + 3, x + TW + 21] : [x + TW + 1, x + TW + GX / 2];
      const to = row === 0 ? [y + TH + 3, H - 4] : [y + TH + 1, y + TH + GY / 2], bo = row === ROWS - 1 ? [y - 3, 16] : i + COLS >= n ? [y - 3, Math.max(16, y - 21)] : [y - 1, y - GY / 2];
      for (const yy of [y, y + TH]) { L(lo[0], yy, lo[1], yy); L(ro[0], yy, ro[1], yy); }
      for (const xx of [x, x + TW]) { L(xx, to[0], xx, to[1]); L(xx, bo[0], xx, bo[1]); }
      ops.push(`q 0 0 0 RG 0.5 w [] 0 d ${k.join(' ')} S Q`);
    };
    const slice = tickets.slice(p * perPage, (p + 1) * perPage);
    slice.forEach((t, i) => {
      const col = i % COLS, row = Math.floor(i / COLS);
      const x = MX + col * (TW + GX), y = H - MY - (row + 1) * TH - row * GY;
      // ---- left: background colour, graphic (cover-fit, clipped to this section), darkening
      rect(x, y, MW, TH, C.main);
      if (img) {
        const s = Math.max(MW / img.width, TH / img.height);
        const w = img.width * s, h = img.height * s;
        ops.push(`q ${f2(x)} ${f2(y)} ${f2(MW)} ${f2(TH)} re W n ${f2(w)} 0 0 ${f2(h)} ${f2(x + (MW - w) / 2)} ${f2(y + (TH - h) / 2)} cm /Im1 Do Q`);
        if (shade > 0) ops.push(`q /GS1 gs 0 0 0 rg ${f2(x)} ${f2(y)} ${f2(MW)} ${f2(TH)} re f Q`);
      }
      if (custom) {
        ops.push(`q ${f2(x)} ${f2(y)} ${f2(MW)} ${f2(TH)} re W n`);
        for (const it of items) {
          const iw = Number(it.w) || 0, ih = Number(it.h) || 0, bx = x + (Number(it.x) || 0), top = y + TH - (Number(it.y) || 0), by0 = top - ih;
          if (it.type === 'box') {
            const a = Math.round(Number(it.opacity == null ? 100 : it.opacity)); if (a <= 0) continue;
            if (a < 100) ops.push(`q /GA${a} gs`);
            rect(bx, by0, iw, ih, hex(it.color, '000000'));
            if (a < 100) ops.push('Q');
          } else if (it.type === 'image' || it.type === 'logo') {
            const im = it.type === 'logo' ? (logo ? { name: 'Im2', w: logo.w, h: logo.h } : null) : imgs.get(it.src);
            if (!im) continue;
            const s = it.type === 'logo' || it.fit === 'contain' ? Math.min(iw / im.w, ih / im.h) : Math.max(iw / im.w, ih / im.h);
            const w = im.w * s, h = im.h * s;
            ops.push(`q ${f2(bx)} ${f2(by0)} ${f2(iw)} ${f2(ih)} re W n ${f2(w)} 0 0 ${f2(h)} ${f2(bx + (iw - w) / 2)} ${f2(by0 + (ih - h) / 2)} cm /${im.name} Do Q`);
          } else if (it.type === 'text') {
            let s = fillText(it.text, t); if (it.caps) s = s.toUpperCase();
            const size = Number(it.size) || 10, bold = !!it.bold, font = bold ? (it.italic ? 'F5' : 'F2') : (it.italic ? 'F4' : 'F1');
            const lines = [];
            for (const para of s.split('\n')) { const p2 = para.replace(/\s+/g, ' ').trim(); if (!p2) lines.push(null); else lines.push(...wrap(p2, iw, size, bold, 400)); }
            ops.push(`q ${f2(bx)} ${f2(by0)} ${f2(iw)} ${f2(ih)} re W n`);
            lines.forEach((l, k) => {
              if (!l || !l.length) return;
              const lw = textW(l, size, bold);
              const lx = it.align === 'center' ? bx + (iw - lw) / 2 : it.align === 'right' ? bx + iw - lw : bx;
              txt(lx, top - size * 0.947 - k * size * 1.2, l, +size.toFixed(2), bold, hex(it.color, 'FFFFFF'), font);
            });
            ops.push('Q');
          }
        }
        ops.push('Q');
      } else {
      // ---- left: the ticket details
      const px = x + 11, pw = MW - 22;
      // bottom-right: TicketJunkies logo, ticket number above it, then ticket type + price above that
      let by = y + 11;
      { let yb = y + 6;
        if (logo && on('logo')) { const lh = 9, lw = lh * logo.w / logo.h; ops.push(`q ${f2(lw)} 0 0 ${f2(lh)} ${f2(x + MW - 11 - lw)} ${f2(yb)} cm /Im2 Do Q`); yb += lh + 4; }
        if (on('number')) { const nb = winAnsi('TICKET NO. ' + String(t.no).padStart(4, '0')); txt(x + MW - 11 - textW(nb, 7, true), yb + 1, nb, 7, true, C.text); yb += 12; }
        by = Math.max(by, yb + 1); }
      // top text: nothing is cut off. Long title / location / extra line wrap to 2 lines; everything shrinks a little until it fits above the bottom row.
      const floor = by + ((on('price') || on('tier') || on('seat')) ? 15 : 4);
      let plan = null;
      for (const s of [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65]) {
        const out = []; let ty = y + TH - 17, last = ty;
        const put = (buf, size, bold, color, lh) => { out.push([ty, buf, size, bold, color]); last = ty; ty -= lh; };
        if (on('promoter') && D.promoter) put(fit(String(D.promoter).toUpperCase(), pw, 6.8 * s, true), 6.8 * s, true, C.accent, 15 * s); else ty -= 3;
        if (on('event')) { for (const l of wrap(ev.title || 'Event', pw, 12.5 * s, true, 2)) put(l, 12.5 * s, true, C.text, 14 * s); ty -= 1; }
        if (on('when') && whenText) put(fit(whenText, pw, 7.4 * s, false), 7.4 * s, false, C.text, 10 * s);
        if (on('where') && where) { const ls = wrap(where, pw, 7 * s, false, 2); ls.forEach((l, i) => put(l, 7 * s, false, C.text, i === ls.length - 1 ? 10 * s : 8.6 * s)); }
        if (on('extra') && D.extra) { const ls = wrap(String(D.extra), pw, 6.8 * s, false, 2); ls.forEach((l, i) => put(l, 6.8 * s, false, C.text, i === ls.length - 1 ? 10 * s : 8.4 * s)); }
        plan = out;
        if (last >= floor) break;
      }
      for (const [ly, buf, size, bold, color] of plan) txt(px, ly, buf, +size.toFixed(2), bold, color);
      const priceB = on('price') ? winAnsi(money(t.price)) : null;
      const priceW = priceB ? textW(priceB, 11, true) : 0;
      if (priceB) txt(x + MW - 11 - priceW, by, priceB, 11, true, C.accent);
      const leftW = pw - (priceB ? priceW + 8 : 0);
      const bits = [on('tier') ? String(t.tierName || '').toUpperCase() : '', on('seat') && t.seat ? t.seat : ''].filter(Boolean);
      if (bits.length) txt(px, by, fit(bits.join('  \u00b7  '), leftW, 8, true), 8, true, C.text);
      }
      // ---- right: stub
      const sx = x + MW;
      rect(sx, y, STUB, TH, C.stub);
      const ac = winAnsi('ADMIT ONE');
      txt(sx + (STUB - textW(ac, 6.5, true)) / 2, y + TH - 14, ac, 6.5, true, C.stubText);
      const m = qrMatrix(t.code); const n = m.length; const qs = 58; const mod = qs / (n + 4);
      const qx = sx + (STUB - qs) / 2, qy = y + TH - 22 - qs;
      rect(qx, qy, qs, qs, 'FFFFFF');
      const dots = [];
      const lb = qrLogoBoxOf(m);
      m.forEach((r, ri) => r.forEach((dark, ci) => { if (dark && !inBox(lb, ci, ri)) dots.push(`${f2(qx + (ci + 2) * mod)} ${f2(qy + qs - (ri + 3) * mod)} ${f2(mod + 0.04)} ${f2(mod + 0.04)} re`); }));
      ops.push(`${rgb('000000')} rg ${dots.join(' ')} f`);
      if (lb) { const ls = (lb.s - lb.pad * 2) * mod; ops.push(`q ${f2(ls)} 0 0 ${f2(ls)} ${f2(qx + (2 + lb.x + lb.pad) * mod)} ${f2(qy + qs - (2 + lb.y + lb.pad) * mod - ls)} cm /QL Do Q`); usedQL = true; }
      const cb = winAnsi(t.code);
      txt(sx + (STUB - cb.length * 4.5) / 2, qy - 10, cb, 7.5, true, C.stubText, 'F3');
      const nb = winAnsi('No. ' + String(t.no).padStart(4, '0'));
      txt(sx + (STUB - textW(nb, 7, true)) / 2, qy - 20, nb, 7, true, C.stubText);
      if (t.seat) { const sb = fit(t.seat, STUB - 10, 6.5, false); txt(sx + (STUB - textW(sb, 6.5, false)) / 2, qy - 29, sb, 6.5, false, C.stubText); }
      // ---- tear line + notches, cut guide
      ops.push(`${rgb('9AA3B2')} RG 0.8 w [2.2 2.2] 0 d ${f2(sx)} ${f2(y + 5)} m ${f2(sx)} ${f2(y + TH - 5)} l S [] 0 d`);
      circle(sx, y + TH, 4.2, 'FFFFFF'); circle(sx, y, 4.2, 'FFFFFF');
      // black border on the ticket (the cut lines below run along it)
      ops.push(`q 0 0 0 RG 0.9 w [] 0 d ${f2(x)} ${f2(y)} ${f2(TW)} ${f2(TH)} re S Q`);
      if (meta.proof) {
        const pb = winAnsi('PROOF');
        ops.push(`q 1 0 0 1 ${f2(sx + STUB / 2)} ${f2(qy + qs / 2)} cm 0.8 0.5 -0.5 0.8 0 0 cm BT /F2 15 Tf 0.86 0.15 0.15 rg ${f2(-textW(pb, 15, true) / 2)} -5 Td ${pdfStr(pb)} Tj ET Q`);
      }
    });
    // cut lines: solid black, from one edge of the page to the other, along the top and bottom of every row and the sides of every column
    if (slice.length) {
      const rows = Math.ceil(slice.length / COLS), cols = Math.min(COLS, slice.length), k = [];
      for (let r = 0; r < rows; r++) { const yb = H - MY - (r + 1) * TH - r * GY; for (const yy of [yb, yb + TH]) k.push(`4 ${f2(yy)} m ${f2(W - 4)} ${f2(yy)} l`); }
      for (let c = 0; c < cols; c++) { const xl = MX + c * (TW + GX); for (const xx of [xl, xl + TW]) k.push(`${f2(xx)} 16 m ${f2(xx)} ${f2(H - 4)} l`); }
      ops.push(`q 0 0 0 RG 0.9 w [] 0 d ${k.join(' ')} S Q`);
    }
    const off = Number(meta.offset) || 0;
    const first = off + p * perPage + 1, last = off + p * perPage + slice.length;
    const n4 = (x) => String(x).padStart(4, '0');
    const nos = slice.length && slice[0].no && slice[slice.length - 1].no ? `ticket no. ${n4(slice[0].no)}-${n4(slice[slice.length - 1].no)}  \u00b7  ${meta.total || tickets.length} in this batch` : `tickets ${first}-${last} of ${meta.total || tickets.length}`;
    const foot = winAnsi(`Cut along the black lines  \u00b7  ${meta.proof ? 'PROOF - sample codes, not valid for entry' : 'TicketJunkies.com printed tickets'}  \u00b7  ${ev.title || ''}  \u00b7  ${nos}${meta.ref ? '  \u00b7  ' + meta.ref : ''}`);
    txt(MX, 5, fit(foot.toString('latin1'), W - 2 * MX, 7, false), 7, false, '6B7280');
    pages.push(ops.join('\n'));
  }
  const objs = []; const add = (s) => { objs.push(s); return objs.length; };
  const catalog = add(null); const pagesObj = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2b = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const f3 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');
  const gs = add(`<< /Type /ExtGState /ca ${shade.toFixed(2)} >>`);
  const f4 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');
  const f5 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-BoldOblique /Encoding /WinAnsiEncoding >>');
  const gas = alphas.map((a) => ` /GA${a} ${add(`<< /Type /ExtGState /ca ${(a / 100).toFixed(2)} >>`)} 0 R`).join('');
  const ims = [...imgs.values()].map((m) => { const j = m.info; return ` /${m.name} ${add({ stream: j.data, dict: `<< /Type /XObject /Subtype /Image /Width ${j.width} /Height ${j.height} /ColorSpace /${j.comps === 1 ? 'DeviceGray' : j.comps === 4 ? 'DeviceCMYK' : 'DeviceRGB'}${j.comps === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : ''} /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.data.length} >>` })} 0 R`; }).join('');
  const info = add(`<< /Title ${pdfStr(winAnsi('Printed tickets - ' + (ev.title || '')))} /Producer (TicketJunkies.com) >>`);
  const lg = logo ? add({ stream: logo.alpha, dict: `<< /Type /XObject /Subtype /Image /Width ${logo.w} /Height ${logo.h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${logo.alpha.length} >>` }) : 0;
  const ql = usedQL ? addQrLogo(add) : 0;
  const lgi = logo ? add({ stream: logo.rgb, dict: `<< /Type /XObject /Subtype /Image /Width ${logo.w} /Height ${logo.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask ${lg} 0 R /Length ${logo.rgb.length} >>` }) : 0;
  const im = img ? add({ stream: img.data, dict: `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /${img.comps === 1 ? 'DeviceGray' : img.comps === 4 ? 'DeviceCMYK' : 'DeviceRGB'}${img.comps === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : ''} /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.data.length} >>` }) : 0;
  const kids = pages.map((content) => {
    const d = zlib.deflateSync(Buffer.from(content, 'latin1'));
    const cs = add({ stream: d, dict: `<< /Length ${d.length} /Filter /FlateDecode >>` });
    return add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2b} 0 R /F3 ${f3} 0 R /F4 ${f4} 0 R /F5 ${f5} 0 R >> /ExtGState << /GS1 ${gs} 0 R${gas} >>${im || lgi || ims || ql ? ` /XObject <<${im ? ` /Im1 ${im} 0 R` : ''}${lgi ? ` /Im2 ${lgi} 0 R` : ''}${ql ? ` /QL ${ql} 0 R` : ''}${ims} >>` : ''} >> /Contents ${cs} 0 R >>`);
  });
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]; let pos = chunks[0].length; const xref = [];
  objs.forEach((o, i) => {
    xref.push(pos);
    const b = o && o.stream ? Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${o.dict}\nstream\n`, 'latin1'), o.stream, Buffer.from('\nendstream\nendobj\n', 'latin1')]) : Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1');
    chunks.push(b); pos += b.length;
  });
  chunks.push(Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${xref.map((q) => String(q).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(chunks);
}
