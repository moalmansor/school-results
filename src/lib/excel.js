// ملفات Excel: القوالب (بالكاتب الداخلي) والقراءة والتصدير (SheetJS)
import * as XLSX from 'xlsx';
import { buildXlsx } from './xlsxWriter.js';
import { GRADE_NAMES, gradeName } from './arabic.js';
import { DESCRIPTIVE_GRADES, ABSENT } from './calc.js';
import { STUDENT_HEADERS, EXTRA_HEADERS, SECOND_ROUND_HEADERS } from './validate.js';
import { downloadBlob } from './ui.js';
import { STATUS_LABELS } from './ui.js';

export const META_SHEET = 'معلومات';

function metaSheet(meta) {
  return { name: META_SHEET, hidden: true, rows: [['المفتاح', 'القيمة'], ...Object.entries(meta).map(([k, v]) => [k, v ?? ''])] };
}

// أسماء الملفات بأحرف لاتينية فقط: بعض المتصفحات تستبدل الأسماء العربية بكلمة "download" بدون امتداد
function safeName(s) {
  return String(s).replace(/[^A-Za-z0-9-]+/g, '_').replace(/^_+|_+$/g, '');
}

function markValidation(col, subject, mode) {
  if (mode === 'descriptive') {
    return { col, type: 'list', list: [...DESCRIPTIVE_GRADES, ABSENT], error: `اختر من القائمة: ${DESCRIPTIVE_GRADES.join('، ')}، ${ABSENT}` };
  }
  const max = Number(subject.max_mark);
  return {
    col,
    type: 'custom',
    formula: (r) => `OR(AND(ISNUMBER(${r}),${r}>=0,${r}<=${max}),${r}="${ABSENT}")`,
    error: `أدخل رقماً من 0 إلى ${max} أو كلمة "${ABSENT}"`,
  };
}

/** قالب استيراد الطلاب */
export function downloadStudentsTemplate({ years, sections, currentYear }) {
  const yearNames = years.map((y) => y.name);
  const validations = [
    { col: 1, type: 'list', list: GRADE_NAMES.slice(1), error: 'اختر الصف من القائمة' },
    { col: 3, type: 'list', list: yearNames, error: 'اختر السنة الدراسية من القائمة' },
  ];
  if (sections.length) validations.push({ col: 2, type: 'list', list: sections, error: `اختر الشعبة من القائمة: ${sections.join('، ')}` });
  const bytes = buildXlsx([
    {
      name: 'الطلاب',
      rows: [STUDENT_HEADERS],
      widths: [34, 16, 10, 16, 14],
      inputCols: [0, 1, 2, 3, 4],
      protect: true,
      maxRows: 1000,
      validations,
    },
    {
      name: 'تعليمات',
      rows: [
        ['تعليمات تعبئة ملف الطلاب'],
        ['1. اكتب اسم الطالب الكامل في العمود الأول (إلزامي).'],
        ['2. اختر الصف من القائمة المنسدلة (إلزامي).'],
        [`3. الشعبة اختيارية (${sections.join('، ') || 'بدون'}).`],
        [`4. السنة الدراسية: إذا تُركت فارغة تُستخدم السنة الحالية (${currentYear ? currentYear.name : '—'}).`],
        ['5. رقم الطالب اختياري: إذا تُرك فارغاً يعطي النظام الطالب رقماً فريداً تلقائياً. إذا كتبته فيجب ألا يتكرر.'],
        ['6. لا تغيّر صف العناوين. احفظ الملف ثم ارفعه من صفحة الطلاب.'],
      ],
      widths: [90],
    },
  ]);
  downloadBlob(bytes, 'students-template.xlsx');
}

/** اسم إنكليزي قصير للامتحان في اسم الملف (مثل sem1-exam2, midyear, final-try1) */
const PART_SLUG = { s1: 'sem1-exam', s2: 'sem2-exam', final: 'final-try' };
function termSlug(term) {
  if (term.final_part === 'mid') return 'midyear';
  const ord = [/(الأول|الأولى)$/, /(الثاني|الثانية)$/, /(الثالث|الثالثة)$/].findIndex((re) => re.test(String(term.name).trim()));
  if (PART_SLUG[term.final_part] && ord >= 0) return PART_SLUG[term.final_part] + (ord + 1);
  return `term${term.id}`;
}

/**
 * قالب الدرجات: الطلاب صفوف والمواد أعمدة
 * enrollments: [{id, section, student:{full_name}}], results: Map(`${enr}|${subj}` → row), extrasMap: Map(enr → row)
 */
export function downloadResultsTemplate({ year, grade, term, section, mode, subjects, enrollments, results, extrasMap, showDays, showNote }) {
  // اسم المادة + اسم الامتحان في رأس كل عمود، حتى لا يُخلط ملف امتحان بآخر
  const header = ['المعرف', 'اسم الطالب', 'الشعبة', ...subjects.map((s) => `${s.name}\n${term.name}`)];
  if (showDays) header.push(EXTRA_HEADERS.days);
  if (showNote) header.push(EXTRA_HEADERS.note);
  const rows = [header];
  for (const e of enrollments) {
    const row = [e.id, e.student.full_name, e.section || ''];
    for (const s of subjects) {
      const r = results.get(`${e.id}|${s.id}`);
      row.push(!r ? null : r.absent ? ABSENT : mode === 'descriptive' ? r.grade_text : r.mark === null ? null : Number(r.mark));
    }
    const x = extrasMap.get(e.id);
    if (showDays) row.push(x && x.days_absent !== null ? x.days_absent : null);
    if (showNote) row.push(x ? x.teacher_note : null);
    rows.push(row);
  }
  const inputCols = [];
  const validations = [];
  subjects.forEach((s, i) => {
    inputCols.push(3 + i);
    validations.push(markValidation(3 + i, s, mode));
  });
  let c = 3 + subjects.length;
  if (showDays) {
    inputCols.push(c);
    validations.push({ col: c, type: 'custom', formula: (r) => `AND(ISNUMBER(${r}),${r}>=0,${r}=INT(${r}))`, error: 'أدخل عدد أيام (رقم صحيح)' });
    c++;
  }
  if (showNote) inputCols.push(c);
  const bytes = buildXlsx([
    {
      name: 'الدرجات',
      rows,
      widths: [9, 32, 8, ...subjects.map(() => 22), 12, 40],
      headerHeight: 48,
      inputCols,
      protect: true,
      maxRows: rows.length,
      validations,
    },
    metaSheet({ type: 'results', year_id: year.id, grade, term_id: term.id, section: section || '', mode }),
  ]);
  downloadBlob(bytes, `results_grade${grade}_${termSlug(term)}_${safeName(year.name)}.xlsx`);
}

/** قالب الدور الثاني: صف لكل (طالب × مادة راسب فيها) */
export function downloadSecondRoundTemplate({ year, grade, term, mode, items }) {
  const rows = [SECOND_ROUND_HEADERS];
  for (const it of items) {
    const r = it.current;
    rows.push([
      it.enrollment.id,
      it.enrollment.student.full_name,
      it.enrollment.section || '',
      it.subject.name,
      mode === 'descriptive' ? '' : Number(it.subject.max_mark),
      !r ? null : r.absent ? ABSENT : mode === 'descriptive' ? r.grade_text : r.mark === null ? null : Number(r.mark),
    ]);
  }
  const validations = [];
  if (mode === 'descriptive') validations.push(markValidation(5, null, mode));
  else validations.push({ col: 5, type: 'custom', formula: (r) => `OR(AND(ISNUMBER(${r}),${r}>=0,${r}<=E${r.slice(1)}),${r}="${ABSENT}")`, error: `أدخل رقماً من 0 إلى الدرجة العظمى أو كلمة "${ABSENT}"` });
  const bytes = buildXlsx([
    { name: 'الدور الثاني', rows, widths: [9, 32, 8, 22, 14, 12], inputCols: [5], protect: true, maxRows: rows.length, validations },
    metaSheet({ type: 'second_round', year_id: year.id, grade, term_id: term.id, mode }),
  ]);
  downloadBlob(bytes, `second-round_grade${grade}_${safeName(year.name)}.xlsx`);
}

/** قراءة ملف مرفوع */
export async function readWorkbook(file) {
  const buf = await file.arrayBuffer();
  return XLSX.read(buf, { type: 'array' });
}

/** صفوف الورقة الأولى المرئية (أو الورقة المسماة) مع رقم أول صف */
export function sheetRows(wb, preferred) {
  let name = preferred && wb.SheetNames.includes(preferred) ? preferred : null;
  if (!name) {
    const hidden = new Set((wb.Workbook?.Sheets || []).filter((s) => s.Hidden).map((s) => s.name));
    name = wb.SheetNames.find((n) => !hidden.has(n) && n !== META_SHEET) || wb.SheetNames[0];
  }
  const ws = wb.Sheets[name];
  if (!ws || !ws['!ref']) return { rows: [], firstRow: 1 };
  const range = XLSX.utils.decode_range(ws['!ref']);
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true, blankrows: true });
  // نجعل الأعمدة تبدأ من A حتى لو بدأ النطاق بعد ذلك
  const pad = range.s.c;
  return { rows: pad ? rows.map((r) => [...Array(pad).fill(null), ...r]) : rows, firstRow: range.s.r + 1 };
}

export function readMeta(wb) {
  const ws = wb.Sheets[META_SHEET];
  if (!ws) return null;
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
  const meta = {};
  for (const [k, v] of rows.slice(1)) if (k) meta[k] = v;
  return meta;
}

/** تصدير جداول عادية بـ SheetJS (اتجاه من اليمين لليسار) */
export function exportSheets(sheets, filename) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    ws['!cols'] = (s.widths || s.rows[0].map(() => 16)).map((w) => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  wb.Workbook = { Views: [{ RTL: true }] };
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  downloadBlob(out, filename);
}

export function exportCodes(enrollments, yearName, grade) {
  const rows = [['اسم الطالب', 'الصف', 'الشعبة', 'رقم الطالب', 'الرمز', 'الحالة']];
  for (const e of enrollments) {
    rows.push([e.student.full_name, gradeName(e.grade), e.section || '', e.student.student_number || '', e.student.code, STATUS_LABELS[e.student.status] || '']);
  }
  exportSheets([{ name: 'الرموز', rows, widths: [34, 14, 8, 12, 14, 10] }], `codes_${grade ? 'grade' + grade : 'all'}_${safeName(yearName)}.xlsx`);
}
