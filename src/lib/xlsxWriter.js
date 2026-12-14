// كاتب ملفات Excel صغير للقوالب: اتجاه من اليمين لليسار، صف عناوين محمي،
// قوائم منسدلة وتحقق من الأرقام. (SheetJS المجاني لا يكتب التحقق ولا قفل الخلايا)
import { zipSync, strToU8 } from 'fflate';

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// أنماط الخلايا
export const STYLE = { DEFAULT: 0, HEADER: 1, INPUT: 2, LOCKED: 3 };

export function xmlEscape(s) {
  return String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function colName(i) {
  let s = '';
  i += 1;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

function cellXml(ref, value, style) {
  const s = style ? ` s="${style}"` : '';
  if (value === null || value === undefined || value === '') return `<c r="${ref}"${s}/>`;
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"${s}><v>${value}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
}

/**
 * sheet = {
 *   name, rows: [[...]], widths: [n...], hidden: bool,
 *   inputCols: [colIndex...]   // أعمدة يمكن الكتابة فيها (غير مقفلة)
 *   protect: bool              // قفل الورقة (الأعمدة غير المدخلة والعناوين مقفلة)
 *   maxRows: n                 // عدد الصفوف الفارغة المسموح بها للإدخال (للقالب الفارغ)
 *   validations: [{ col, type:'list', list:[...] } | { col, type:'custom', formula:(ref)=>string, error }]
 * }
 */
function sheetXml(sheet) {
  const rows = sheet.rows || [];
  const ncols = Math.max(1, ...rows.map((r) => r.length), (sheet.widths || []).length);
  const inputCols = new Set(sheet.inputCols || []);
  const lastRow = Math.max(rows.length, sheet.maxRows || 0);

  let cols = '';
  for (let c = 0; c < ncols; c++) {
    const w = (sheet.widths || [])[c] || 14;
    const style = inputCols.has(c) ? ` style="${STYLE.INPUT}"` : '';
    cols += `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"${style}/>`;
  }

  let data = '';
  rows.forEach((row, r) => {
    let cells = '';
    for (let c = 0; c < ncols; c++) {
      const v = row[c];
      let style;
      if (r === 0) style = STYLE.HEADER;
      else style = inputCols.has(c) ? STYLE.INPUT : STYLE.LOCKED;
      cells += cellXml(`${colName(c)}${r + 1}`, v, style);
    }
    data += `<row r="${r + 1}"${r === 0 ? ` ht="${sheet.headerHeight || 30}" customHeight="1"` : ''}>${cells}</row>`;
  });
  // صفوف فارغة قابلة للكتابة (حتى لا نعتمد على نمط العمود الافتراضي)
  if (inputCols.size) {
    for (let r = rows.length; r < lastRow; r++) {
      let cells = '';
      for (let c = 0; c < ncols; c++) if (inputCols.has(c)) cells += `<c r="${colName(c)}${r + 1}" s="${STYLE.INPUT}"/>`;
      data += `<row r="${r + 1}">${cells}</row>`;
    }
  }

  const views =
    `<sheetViews><sheetView rightToLeft="1" workbookViewId="0"${sheet.hidden ? '' : ' tabSelected="1"'}>` +
    `<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>` +
    `<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>`;

  const protection = sheet.protect
    ? '<sheetProtection sheet="1" objects="1" scenarios="1" formatColumns="0" formatRows="0" autoFilter="0"/>'
    : '';

  let dv = '';
  const vals = sheet.validations || [];
  if (vals.length && lastRow >= 2) {
    dv = `<dataValidations count="${vals.length}">`;
    for (const v of vals) {
      const L = colName(v.col);
      const sqref = `${L}2:${L}${lastRow}`;
      const err = xmlEscape(v.error || 'القيمة غير صحيحة');
      if (v.type === 'list') {
        const list = v.list.map((x) => String(x).replace(/"/g, '""').replace(/,/g, '،')).join(',');
        dv +=
          `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" ` +
          `errorStyle="${v.errorStyle || 'stop'}" errorTitle="خطأ" error="${err}" sqref="${sqref}">` +
          `<formula1>${xmlEscape(`"${list}"`)}</formula1></dataValidation>`;
      } else {
        dv +=
          `<dataValidation type="custom" allowBlank="1" showErrorMessage="1" ` +
          `errorStyle="${v.errorStyle || 'warning'}" errorTitle="تنبيه" error="${err}" sqref="${sqref}">` +
          `<formula1>${xmlEscape(v.formula(`${L}2`))}</formula1></dataValidation>`;
      }
    }
    dv += '</dataValidations>';
  }

  const dim = `A1:${colName(ncols - 1)}${Math.max(1, rows.length)}`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="${NS}" xmlns:r="${NS_R}">` +
    `<dimension ref="${dim}"/>${views}<sheetFormatPr defaultRowHeight="18"/>` +
    `<cols>${cols}</cols><sheetData>${data}</sheetData>${protection}${dv}` +
    `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>` +
    `</worksheet>`
  );
}

const STYLES_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
  `<styleSheet xmlns="${NS}">` +
  `<fonts count="2"><font><sz val="12"/><name val="Arial"/></font><font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts>` +
  `<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FF1F6F5C"/><bgColor indexed="64"/></patternFill></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FFFFFDE7"/><bgColor indexed="64"/></patternFill></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FFF1F3F4"/><bgColor indexed="64"/></patternFill></fill></fills>` +
  `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>` +
  `<border><left style="thin"><color rgb="FFBDBDBD"/></left><right style="thin"><color rgb="FFBDBDBD"/></right>` +
  `<top style="thin"><color rgb="FFBDBDBD"/></top><bottom style="thin"><color rgb="FFBDBDBD"/></bottom><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="4">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">` +
  `<alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/><protection locked="1"/></xf>` +
  `<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">` +
  `<alignment horizontal="center" vertical="center" readingOrder="2"/><protection locked="0"/></xf>` +
  `<xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1" applyProtection="1">` +
  `<alignment horizontal="right" vertical="center" readingOrder="2"/><protection locked="1"/></xf>` +
  `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
  `</styleSheet>`;

/** بناء ملف xlsx وإرجاعه كـ Uint8Array */
export function buildXlsx(sheets) {
  const files = {};
  const sheetEntries = sheets
    .map(
      (s, i) =>
        `<sheet name="${xmlEscape(s.name.slice(0, 31))}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`,
    )
    .join('');
  files['[Content_Types].xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join('') +
      `</Types>`,
  );
  files['_rels/.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="${NS_R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  files['xl/workbook.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<workbook xmlns="${NS}" xmlns:r="${NS_R}"><bookViews><workbookView activeTab="0"/></bookViews>` +
      `<sheets>${sheetEntries}</sheets></workbook>`,
  );
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="${NS_R}/styles" Target="styles.xml"/>` +
      `</Relationships>`,
  );
  files['xl/styles.xml'] = strToU8(STYLES_XML);
  sheets.forEach((s, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s));
  });
  return zipSync(files, { level: 6 });
}
