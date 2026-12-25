// PDF to Word, Excel, PowerPoint, Markdown, web page, text, CSV and pictures.
import { strToU8, zipSync } from 'fflate';
import { withDoc, withPage, eachObject, objBounds, renderPage, pageInfo, TYPE } from './pdfium.js';
import { readAll, layoutOf, headingScale, linesOf } from './text.js';
import { rectToView } from '../lib/geometry.js';
import { parsePages } from './core.js';
import { env } from './env.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const pack = (o) => zipSync(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])), { level: 6 });
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
const rels = (list) => `${XML}<Relationships xmlns="${PR}">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
const types = (list) => `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>${list.map(([p, t]) => `<Override PartName="${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`).join('')}</Types>`;

async function pictures(m, d, i) {
  const raw = withPage(m, d, i, (page) => {
    const info = pageInfo(m, page), out = [];
    eachObject(m, page, (o) => {
      if (m.FPDFPageObj_GetType(o) !== TYPE.image) return;
      const b = objBounds(m, o); if (!b) return;
      const v = rectToView(info, b);
      if (v[2] - v[0] < 12 || v[3] - v[1] < 12) return;
      const bmp = m.FPDFImageObj_GetRenderedBitmap(d, page, o); if (!bmp) return;
      const w = m.FPDFBitmap_GetWidth(bmp), h = m.FPDFBitmap_GetHeight(bmp), st = m.FPDFBitmap_GetStride(bmp), fmt = m.FPDFBitmap_GetFormat(bmp), p = m.FPDFBitmap_GetBuffer(bmp), heap = m.u8(), n = fmt === 1 ? 1 : fmt === 2 ? 3 : 4, data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = p + y * st + x * n, t = (y * w + x) * 4; if (n === 1) { data[t] = data[t + 1] = data[t + 2] = heap[s]; data[t + 3] = 255; } else { data[t] = heap[s + 2]; data[t + 1] = heap[s + 1]; data[t + 2] = heap[s]; data[t + 3] = fmt === 4 ? heap[s + 3] : 255; } }
      m.FPDFBitmap_Destroy(bmp);
      if (w && h) out.push({ v, px: { w, h, data } });
    });
    return out.reverse();
  });
  const done = [];
  for (const r of raw) done.push({ type: 'picture', v: r.v, w: r.px.w, h: r.px.h, bytes: (await env.encode(r.px, 'image/png', 1, Math.min(1, 1800 / Math.max(r.px.w, r.px.h)))).bytes });
  return done;
}
async function read(bytes, pages, withPics) {
  return withDoc(bytes, async (m, d) => {
    const list = parsePages(pages, m.FPDF_GetPageCount(d)), ps = (await readAll(m, d, list)).filter(Boolean), level = headingScale(ps), out = [];
    for (const [k, p] of ps.entries()) {
      env.progress(k / ps.length);
      const pics = withPics ? await pictures(m, d, list[k]) : [];
      out.push({ ...p, index: list[k], level, blocks: [...layoutOf(p), ...pics].sort((a, b) => a.v[1] - b.v[1]) });
    }
    if (!out.some((p) => p.blocks.length)) throw new Error('No readable text was found. For scans, run “Read scanned text” first.');
    return out;
  });
}

const HI = /[\u0900-\u097f]/;
export async function docx(bytes, { pages } = {}) {
  const ps = await read(bytes, pages, true), media = {}, rel = [['rId1', 'styles', 'styles.xml'], ['rId2', 'numbering', 'numbering.xml']];
  const run = (t, s, plain) => `<w:r><w:rPr>${HI.test(t) ? '<w:rFonts w:ascii="Mangal" w:hAnsi="Mangal" w:cs="Mangal"/>' : ''}${s.bold && !plain ? '<w:b/><w:bCs/>' : ''}${s.italic ? '<w:i/><w:iCs/>' : ''}${s.color && s.color !== '#000000' ? `<w:color w:val="${s.color.slice(1)}"/>` : ''}${plain ? '' : `<w:sz w:val="${Math.round(s.size * 2)}"/><w:szCs w:val="${Math.round(s.size * 2)}"/>`}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  const runs = (b, plain) => {
    const parts = [];
    b.lines.forEach((l, k) => l.words.forEach((w, i) => { const sp = (i && !w.glue) || (k && !i) ? ' ' : '', last = parts.at(-1), same = last && ['bold', 'italic', 'color'].every((q) => last.s[q] === w.st[q]) && Math.abs(last.s.size - w.st.size) < 0.6; if (same) last.t += sp + w.t; else parts.push({ t: sp + w.t, s: w.st }); }));
    return parts.map((x) => run(x.t, x.s, plain)).join('');
  };
  let pic = 0;
  const body = ps.map((p, n) => {
    const left = Math.min(...p.blocks.map((b) => b.v[0])), right = Math.max(...p.blocks.map((b) => b.v[2]));
    const xml = p.blocks.map((b) => {
      if (b.type === 'table') { const w = Math.floor(9000 / b.rows[0].length); return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>${b.rows[0].map(() => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${b.rows.map((r) => `<w:tr>${r.map((c) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr><w:p>${run(c, { size: b.st.size })}</w:p></w:tc>`).join('')}</w:tr>`).join('')}</w:tbl><w:p/>`; }
      if (b.type === 'picture') {
        const id = ++pic, cx = Math.round(Math.min(b.v[2] - b.v[0], 480) * 12700), cy = Math.round(cx * ((b.v[3] - b.v[1]) / (b.v[2] - b.v[0])));
        media[`word/media/image${id}.png`] = b.bytes; rel.push([`rImg${id}`, 'image', `media/image${id}.png`]);
        return `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rImg${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
      }
      const lv = p.level(b), bullet = /^[•▪◦]\s*/.test(b.text), mid = Math.abs((b.v[0] + b.v[2]) / 2 - p.w / 2) < 6 && b.v[0] > left + 30 && b.v[2] < right - 30;
      let r = runs(b, !!lv); if (bullet) r = r.replace(/(<w:t[^>]*>)[•▪◦]\s*/, '$1');
      return `<w:p><w:pPr>${lv ? `<w:pStyle w:val="Heading${lv}"/>` : ''}${bullet ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}${mid ? '<w:jc w:val="center"/>' : ''}</w:pPr>${r}</w:p>`;
    }).join('');
    return xml + (n < ps.length - 1 ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : '');
  }).join('');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', tw = (v) => Math.round(v * 20);
  const head = (n, sz) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  const side = '<w:top w:val="single" w:sz="4" w:color="999999"/><w:left w:val="single" w:sz="4" w:color="999999"/><w:bottom w:val="single" w:sz="4" w:color="999999"/><w:right w:val="single" w:sz="4" w:color="999999"/><w:insideH w:val="single" w:sz="4" w:color="999999"/><w:insideV w:val="single" w:sz="4" w:color="999999"/>';
  return pack({
    '[Content_Types].xml': types([['/word/document.xml', 'wordprocessingml.document.main'], ['/word/styles.xml', 'wordprocessingml.styles'], ['/word/numbering.xml', 'wordprocessingml.numbering']]),
    '_rels/.rels': rels([['rId1', 'officeDocument', 'word/document.xml']]), 'word/_rels/document.xml.rels': rels(rel),
    'word/styles.xml': `${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Mangal"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${head(1, 36)}${head(2, 28)}${head(3, 24)}<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>${side}</w:tblBorders></w:tblPr></w:style></w:styles>`,
    'word/numbering.xml': `${XML}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    'word/document.xml': `${XML}<w:document ${W} xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="${tw(ps[0].w)}" w:h="${tw(ps[0].h)}"${ps[0].w > ps[0].h ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    ...media,
  });
}

const colName = (i) => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
const gridOf = (p, onlyTables) => p.blocks.flatMap((b) => (b.type === 'table' ? [...b.rows, []] : onlyTables || b.type !== 'text' ? [] : b.lines.map((l) => [l.text])));
export async function xlsx(bytes, { pages } = {}) {
  const ps = await read(bytes, pages, false), tables = ps.some((p) => p.blocks.some((b) => b.type === 'table'));
  const sheets = ps.map((p) => ({ name: `Page ${p.index + 1}`, rows: gridOf(p, tables) })).filter((s) => s.rows.length);
  const cell = (v, r, c) => {
    const ref = `${colName(c)}${r + 1}`, n = String(v).replace(/[₹$,\s]/g, '');
    if (/^-?(0|[1-9]\d{0,13})(\.\d+)?$/.test(n) && !/^\d{1,2}\s\d/.test(v)) return `<c r="${ref}"><v>${n}</v></c>`; // long IDs and leading zeros stay text
    return v === '' ? '' : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  };
  const M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  return pack({
    '[Content_Types].xml': types([['/xl/workbook.xml', 'spreadsheetml.sheet.main'], ...sheets.map((_, i) => [`/xl/worksheets/sheet${i + 1}.xml`, 'spreadsheetml.worksheet'])]),
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]), 'xl/_rels/workbook.xml.rels': rels(sheets.map((_, i) => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`])),
    'xl/workbook.xml': `${XML}<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    ...Object.fromEntries(sheets.map((s, i) => {
      const w = []; s.rows.forEach((r) => r.length > 1 && r.forEach((v, c) => { w[c] = Math.min(60, Math.max(w[c] || 9, String(v).length + 2)); }));
      return [`xl/worksheets/sheet${i + 1}.xml`, `${XML}<worksheet xmlns="${M}">${w.length ? `<cols>${Array.from(w, (v, c) => `<col min="${c + 1}" max="${c + 1}" width="${v || 9}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${s.rows.map((r, k) => `<row r="${k + 1}">${r.map((v, c) => cell(v, k, c)).join('')}</row>`).join('')}</sheetData></worksheet>`];
    })),
  });
}
export async function pptx(bytes, { pages, exact = false } = {}) {
  const ps = exact ? await withDoc(bytes, async (m, d) => { const list = parsePages(pages, m.FPDF_GetPageCount(d)), o = []; for (const i of list) { const px = renderPage(m, d, i, 2); o.push({ w: px.w / 2, h: px.h / 2, blocks: [{ type: 'picture', v: [0, 0, px.w / 2, px.h / 2], bytes: (await env.encode(px, 'image/jpeg', 0.85)).bytes, ext: 'jpeg' }] }); } return o; }) : await read(bytes, pages, true);
  const E = (v) => Math.round(v * 12700), A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"', P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"', ns = `${A} xmlns:r="${R}" ${P}`;
  const files = {}, empty = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  let pic = 0;
  ps.forEach((p, i) => {
    const rl = [['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']]; let id = 2;
    const pos = (v, x = 0) => `<a:xfrm><a:off x="${E(v[0])}" y="${E(v[1])}"/><a:ext cx="${E(v[2] - v[0] + x)}" cy="${E(v[3] - v[1])}"/></a:xfrm>`;
    const tx = (t, s) => `<a:r><a:rPr lang="${HI.test(t) ? 'hi-IN' : 'en-IN'}" sz="${Math.max(100, Math.round(s.size * 100))}"${s.bold ? ' b="1"' : ''}${s.italic ? ' i="1"' : ''}><a:solidFill><a:srgbClr val="${(s.color || '#000000').slice(1)}"/></a:solidFill></a:rPr><a:t>${esc(t)}</a:t></a:r>`;
    const shapes = p.blocks.map((b) => {
      const n = id++;
      if (b.type === 'picture') { const k = ++pic, ext = b.ext || 'png'; files[`ppt/media/image${k}.${ext}`] = b.bytes; rl.push([`rImg${k}`, 'image', `../media/image${k}.${ext}`]); return { z: 0, x: `<p:pic><p:nvPicPr><p:cNvPr id="${n}" name="Picture ${n}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rImg${k}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${pos(b.v)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>` }; }
      if (b.type === 'table') { const cw = E((b.v[2] - b.v[0]) / b.rows[0].length), rh = E((b.v[3] - b.v[1]) / b.rows.length); return { z: 1, x: `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${n}" name="Table ${n}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${E(b.v[0])}" y="${E(b.v[1])}"/><a:ext cx="${E(b.v[2] - b.v[0])}" cy="${E(b.v[3] - b.v[1])}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>${b.rows[0].map(() => `<a:gridCol w="${cw}"/>`).join('')}</a:tblGrid>${b.rows.map((r) => `<a:tr h="${rh}">${r.map((c) => `<a:tc><a:txBody><a:bodyPr/><a:p>${c ? tx(c, b.st) : ''}</a:p></a:txBody><a:tcPr/></a:tc>`).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>` }; }
      return { z: 1, x: `<p:sp><p:nvSpPr><p:cNvPr id="${n}" name="Text ${n}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${pos(b.v, 14)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"/><a:p>${tx(b.text, b.st)}</a:p></p:txBody></p:sp>` };
    }).sort((a, b) => a.z - b.z).map((s) => s.x).join('');
    files[`ppt/slides/slide${i + 1}.xml`] = `${XML}<p:sld ${ns}><p:cSld><p:spTree>${empty}${shapes}</p:spTree></p:cSld></p:sld>`;
    files[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = rels(rl);
  });
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', ln = `<a:ln w="9525">${fill}</a:ln>`, fx = '<a:effectStyle><a:effectLst/></a:effectStyle>', c = (n, v) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`;
  return pack({
    '[Content_Types].xml': types([['/ppt/presentation.xml', 'presentationml.presentation.main'], ['/ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster'], ['/ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout'], ['/ppt/theme/theme1.xml', 'theme'], ...ps.map((_, i) => [`/ppt/slides/slide${i + 1}.xml`, 'presentationml.slide'])]),
    '_rels/.rels': rels([['rId1', 'officeDocument', 'ppt/presentation.xml']]),
    'ppt/_rels/presentation.xml.rels': rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...ps.map((_, i) => [`rId${i + 2}`, 'slide', `slides/slide${i + 1}.xml`])]),
    'ppt/presentation.xml': `${XML}<p:presentation ${ns}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${ps.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${E(ps[0].w)}" cy="${E(ps[0].h)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    'ppt/slideMasters/slideMaster1.xml': `${XML}<p:sldMaster ${ns}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${empty}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]),
    'ppt/slideLayouts/slideLayout1.xml': `${XML}<p:sldLayout ${ns} type="blank"><p:cSld name="Blank"><p:spTree>${empty}</p:spTree></p:cSld></p:sldLayout>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
    'ppt/theme/theme1.xml': `${XML}<a:theme ${A} name="Plain"><a:themeElements><a:clrScheme name="Plain">${c('dk1', '000000')}${c('lt1', 'FFFFFF')}${c('dk2', '2B2118')}${c('lt2', 'FFFAF0')}${c('accent1', 'E8930C')}${c('accent2', '1F6F5C')}${c('accent3', 'C22F1F')}${c('accent4', '3A5BA0')}${c('accent5', '8A5A9E')}${c('accent6', '6B5A48')}${c('hlink', '0563C1')}${c('folHlink', '954F72')}</a:clrScheme><a:fontScheme name="Plain"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface="Mangal"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface="Mangal"/></a:minorFont></a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${ln.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${fx.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
    ...files,
  });
}
const cellMd = (c) => String(c).replace(/\|/g, '\\|');
export const md = async (bytes, { pages } = {}) => strToU8((await read(bytes, pages, false)).map((p) => p.blocks.map((b) => (b.type === 'table' ? [b.rows[0], b.rows[0].map(() => '---'), ...b.rows.slice(1)].map((r) => `| ${r.map(cellMd).join(' | ')} |`).join('\n') : (p.level(b) ? `${'#'.repeat(p.level(b))} ` : '') + b.text.replace(/^[•▪◦]\s*/, '- '))).join('\n\n')).join('\n\n'));
export const txt = async (bytes, { pages } = {}) => strToU8((await read(bytes, pages, false)).map((p) => linesOf(p.words).map((l) => l.text).join('\n')).join('\n\n'));
export const html = async (bytes, { pages } = {}) => strToU8(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Document</title><style>body{font:17px/1.6 system-ui,sans-serif;max-width:44rem;margin:2rem auto;padding:0 1rem}table{border-collapse:collapse}td{border:1px solid #bbb;padding:.3rem .6rem}img{max-width:100%}</style></head><body>${(await read(bytes, pages, true)).map((p) => p.blocks.map((b) => (b.type === 'table' ? `<table>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>` : b.type === 'picture' ? `<p><img alt="" src="data:image/png;base64,${b64(b.bytes)}"></p>` : p.level(b) ? `<h${p.level(b)}>${esc(b.text)}</h${p.level(b)}>` : `<p>${esc(b.text)}</p>`)).join('\n')).join('\n<hr>\n')}</body></html>`);
const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
// A leading =, +, - or @ would run as a formula when the CSV is opened in Excel.
const csvCell = (c) => { c = String(c ?? ''); if (/^[=+\-@]/.test(c) && !/^-?[\d.,]+$/.test(c)) c = `'${c}`; return /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c; };
export const toCsv = (rows) => strToU8(`\ufeff${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}`);
export const csv = async (bytes, { pages } = {}) => { const rows = (await read(bytes, pages, false)).flatMap((p) => gridOf(p, true)); if (!rows.length) throw new Error('No tables were found in this file.'); return toCsv(rows); };
export const pics = (bytes, { pages, dpi = 150, type = 'png' } = {}) => withDoc(bytes, async (m, d) => {
  const out = [];
  for (const i of parsePages(pages, m.FPDF_GetPageCount(d))) out.push({ name: `Page ${i + 1}.${type === 'png' ? 'png' : 'jpg'}`, bytes: (await env.encode(renderPage(m, d, i, +dpi / 72), type === 'png' ? 'image/png' : 'image/jpeg', 0.88)).bytes });
  return out;
});
export const reader = async (bytes, { pages } = {}) => (await read(bytes, pages, false)).map((p) => ({ page: p.index, blocks: p.blocks.map((b) => (b.type === 'table' ? { table: b.rows } : { level: p.level(b), text: b.text })) }));
