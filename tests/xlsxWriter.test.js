import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { unzipSync, strFromU8 } from 'fflate';
import { buildXlsx, colName } from '../src/lib/xlsxWriter.js';

describe('كاتب ملفات Excel', () => {
  const sheets = [
    {
      name: 'الطلاب',
      rows: [['اسم الطالب', 'الصف', 'ملاحظة'], ['أحمد & علي', 1, null]],
      inputCols: [0, 1],
      protect: true,
      maxRows: 100,
      validations: [
        { col: 1, type: 'list', list: ['الصف الأول', 'الصف الثاني'] },
        { col: 2, type: 'custom', formula: (r) => `OR(ISNUMBER(${r}),${r}="غائب")` },
      ],
    },
    { name: 'معلومات', rows: [['المفتاح', 'القيمة'], ['grade', 3]], hidden: true },
  ];

  it('يمكن قراءته بـ SheetJS بنفس القيم', () => {
    const wb = XLSX.read(buildXlsx(sheets), { type: 'array' });
    expect(wb.SheetNames).toEqual(['الطلاب', 'معلومات']);
    const rows = XLSX.utils.sheet_to_json(wb.Sheets['الطلاب'], { header: 1 });
    expect(rows[0]).toEqual(['اسم الطالب', 'الصف', 'ملاحظة']);
    expect(rows[1].slice(0, 2)).toEqual(['أحمد & علي', 1]);
    const meta = XLSX.utils.sheet_to_json(wb.Sheets['معلومات'], { header: 1 });
    expect(meta[1]).toEqual(['grade', 3]);
  });

  it('يحتوي على الحماية والقوائم المنسدلة واتجاه اليمين لليسار', () => {
    const files = unzipSync(buildXlsx(sheets));
    const xml = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(xml).toContain('rightToLeft="1"');
    expect(xml).toContain('<sheetProtection sheet="1"');
    expect(xml).toContain('type="list"');
    expect(xml).toContain('sqref="B2:B100"');
    expect(xml).toContain('&quot;الصف الأول,الصف الثاني&quot;');
    expect(xml).toContain('OR(ISNUMBER(C2),C2=&quot;غائب&quot;)');
    // الترتيب الصحيح حسب مواصفات OOXML
    expect(xml.indexOf('<sheetData>')).toBeLessThan(xml.indexOf('<sheetProtection'));
    expect(xml.indexOf('<sheetProtection')).toBeLessThan(xml.indexOf('<dataValidations'));
    expect(xml.indexOf('<dataValidations')).toBeLessThan(xml.indexOf('<pageMargins'));
    expect(strFromU8(files['xl/workbook.xml'])).toContain('state="hidden"');
  });

  it('أسماء الأعمدة', () => {
    expect(colName(0)).toBe('A');
    expect(colName(25)).toBe('Z');
    expect(colName(26)).toBe('AA');
  });
});

describe('الصفوف الفارغة في القالب', () => {
  it('تُكتب خلايا فارغة غير مقفلة حتى maxRows', () => {
    const files = unzipSync(buildXlsx([{ name: 'S', rows: [['a', 'b']], inputCols: [0], protect: true, maxRows: 5 }]));
    const xml = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(xml).toContain('<c r="A5" s="2"/>');
    expect(xml).not.toContain('<c r="B5"');
    const wb = XLSX.read(buildXlsx([{ name: 'S', rows: [['a', 'b']], inputCols: [0], protect: true, maxRows: 5 }]), { type: 'array' });
    expect(XLSX.utils.sheet_to_json(wb.Sheets.S, { header: 1, blankrows: false })).toEqual([['a', 'b']]);
  });
});
