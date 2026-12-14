// التحقق من ملفات Excel قبل الحفظ (دوال نقية قابلة للاختبار)
import { normalizeArabic, parseGrade, toWesternDigits, gradeName } from './arabic.js';
import { parseMarkCell } from './calc.js';

export const STUDENT_HEADERS = ['اسم الطالب', 'الصف', 'الشعبة', 'السنة الدراسية', 'رقم الطالب'];
export const RESULT_FIXED_HEADERS = ['المعرف', 'اسم الطالب', 'الشعبة'];
export const EXTRA_HEADERS = { days: 'أيام الغياب', note: 'ملاحظة المعلم' };
export const SECOND_ROUND_HEADERS = ['المعرف', 'اسم الطالب', 'الشعبة', 'المادة', 'الدرجة العظمى', 'الدرجة'];

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const isEmptyRow = (row) => !row || row.every((c) => str(c) === '');

/** إيجاد أعمدة العناوين المطلوبة في الصف الأول */
export function mapHeaders(headerRow, wanted) {
  const map = {};
  (headerRow || []).forEach((h, i) => {
    const n = normalizeArabic(h);
    for (const w of wanted) if (normalizeArabic(w) === n && map[w] === undefined) map[w] = i;
  });
  return map;
}

export function normalizeYearName(v) {
  return toWesternDigits(str(v)).replace(/\s+/g, '').replace(/[\/\\_–—]/g, '-');
}

/**
 * التحقق من ملف الطلاب
 * rows: مصفوفة صفوف (الصف الأول عناوين). firstRow: رقم صف العناوين في Excel (عادة 1)
 * ctx: { years:[{id,name}], currentYearId, sections:[...], existing:[{full_name, year_id, grade, student_number}] }
 */
export function validateStudentRows(rows, ctx, firstRow = 1) {
  const errors = [];
  const valid = [];
  if (!rows || rows.length === 0) return { valid, errors: [{ row: firstRow, message: 'الملف فارغ' }] };

  const cols = mapHeaders(rows[0], STUDENT_HEADERS);
  for (const req of ['اسم الطالب', 'الصف']) {
    if (cols[req] === undefined) errors.push({ row: firstRow, message: `لا يوجد عمود "${req}" في الصف الأول` });
  }
  if (errors.length) return { valid, errors };

  const yearsByName = new Map((ctx.years || []).map((y) => [normalizeYearName(y.name), y]));
  const sections = (ctx.sections || []).map((s) => str(s));
  const sectionByNorm = new Map(sections.map((s) => [normalizeArabic(s), s]));

  const existingKeys = new Map();
  const existingNumbers = new Set();
  for (const s of ctx.existing || []) {
    existingKeys.set(`${s.year_id}|${s.grade}|${normalizeArabic(s.full_name)}`, true);
    if (str(s.student_number)) existingNumbers.add(toWesternDigits(str(s.student_number)));
  }
  const seenKeys = new Map();
  const seenNumbers = new Map();
  const get = (row, h) => (cols[h] === undefined ? null : row[cols[h]]);

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (isEmptyRow(row)) continue;
    const rowNo = firstRow + i;
    const rowErrors = [];

    const name = str(get(row, 'اسم الطالب')).replace(/\s+/g, ' ');
    if (!name) rowErrors.push('اسم الطالب فارغ');

    const gradeRaw = get(row, 'الصف');
    const grade = parseGrade(gradeRaw);
    if (!grade) rowErrors.push(str(gradeRaw) ? `الصف غير صحيح: "${str(gradeRaw)}" (من الأول إلى السادس)` : 'الصف فارغ');

    let section = str(get(row, 'الشعبة'));
    if (section) {
      if (sections.length && !sectionByNorm.has(normalizeArabic(section))) {
        rowErrors.push(`الشعبة غير معروفة: "${section}" (المسموح: ${sections.join('، ')})`);
      } else if (sectionByNorm.has(normalizeArabic(section))) {
        section = sectionByNorm.get(normalizeArabic(section));
      }
    }

    const yearRaw = str(get(row, 'السنة الدراسية'));
    let year = null;
    if (yearRaw) {
      year = yearsByName.get(normalizeYearName(yearRaw));
      if (!year) rowErrors.push(`السنة الدراسية غير موجودة: "${yearRaw}" (أضفها أولاً من الإعدادات)`);
    } else {
      year = (ctx.years || []).find((y) => y.id === ctx.currentYearId);
      if (!year) rowErrors.push('السنة الدراسية فارغة ولا توجد سنة حالية');
    }

    const number = toWesternDigits(str(get(row, 'رقم الطالب')));
    if (number) {
      if (existingNumbers.has(number)) rowErrors.push(`رقم الطالب ${number} موجود مسبقاً في النظام`);
      else if (seenNumbers.has(number)) rowErrors.push(`رقم الطالب ${number} مكرر مع الصف ${seenNumbers.get(number)}`);
      else seenNumbers.set(number, rowNo);
    }

    if (name && grade && year) {
      const key = `${year.id}|${grade}|${normalizeArabic(name)}`;
      if (existingKeys.has(key)) rowErrors.push(`الطالب "${name}" موجود مسبقاً في ${gradeName(grade)} لنفس السنة`);
      else if (seenKeys.has(key)) rowErrors.push(`الطالب "${name}" مكرر مع الصف ${seenKeys.get(key)}`);
      else seenKeys.set(key, rowNo);
    }

    if (rowErrors.length) rowErrors.forEach((m) => errors.push({ row: rowNo, message: m }));
    else valid.push({ row: rowNo, full_name: name, grade, section: section || null, year_id: year.id, year_name: year.name, student_number: number || null });
  }
  if (!valid.length && !errors.length) errors.push({ row: firstRow + 1, message: 'لا توجد بيانات طلاب في الملف' });
  return { valid, errors };
}

/**
 * التحقق من ملف الدرجات
 * ctx: { mode, subjects:[{id,name,max_mark}], students: Map(enrollment_id → {name}), extras: {days:bool, note:bool} }
 * يُرجع: { updates:[{enrollment_id, subject_id, mark, grade_text, absent}], extras:[{enrollment_id, days_absent, teacher_note}], errors }
 */
export function validateResultRows(rows, ctx, firstRow = 1) {
  const errors = [];
  const updates = [];
  const extras = [];
  if (!rows || rows.length === 0) return { updates, extras, errors: [{ row: firstRow, message: 'الملف فارغ' }] };

  const header = rows[0] || [];
  const idCol = header.findIndex((h) => normalizeArabic(h) === normalizeArabic('المعرف'));
  if (idCol < 0) return { updates, extras, errors: [{ row: firstRow, message: 'لا يوجد عمود "المعرف" — استخدم القالب الذي ينزّله النظام' }] };

  const fixed = new Set([...RESULT_FIXED_HEADERS, EXTRA_HEADERS.days, EXTRA_HEADERS.note].map(normalizeArabic));
  const subjectByName = new Map(ctx.subjects.map((s) => [normalizeArabic(s.name), s]));
  const subjectCols = [];
  let daysCol = -1;
  let noteCol = -1;
  header.forEach((h, i) => {
    const n = normalizeArabic(h);
    if (!n) return;
    if (n === normalizeArabic(EXTRA_HEADERS.days)) daysCol = i;
    else if (n === normalizeArabic(EXTRA_HEADERS.note)) noteCol = i;
    else if (fixed.has(n)) return;
    else {
      // رأس العمود: "المادة" أو "المادة <سطر جديد> اسم الامتحان"
      const [subjPart, ...rest] = str(h).split(/\r?\n| \| /);
      const examPart = rest.join(' ').trim();
      const subject = subjectByName.get(normalizeArabic(subjPart));
      if (!subject) errors.push({ row: firstRow, message: `مادة غير معروفة لهذا الصف: "${str(h).replace(/\s+/g, ' ')}"` });
      else if (examPart && ctx.termName && normalizeArabic(examPart) !== normalizeArabic(ctx.termName))
        errors.push({ row: firstRow, message: `عمود "${subject.name}" خاص بامتحان آخر: "${examPart}"، بينما الامتحان المختار هو "${ctx.termName}". اختر الامتحان الصحيح أعلاه أو ارفع الملف الصحيح.` });
      else subjectCols.push({ col: i, subject });
    }
  });
  if (!subjectCols.length && daysCol < 0 && noteCol < 0) errors.push({ row: firstRow, message: 'لا توجد أعمدة مواد في الملف' });

  const seen = new Map();
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (isEmptyRow(row)) continue;
    const rowNo = firstRow + i;
    const idRaw = toWesternDigits(str(row[idCol]));
    const id = /^\d+$/.test(idRaw) ? Number(idRaw) : null;
    if (!id || !ctx.students.has(id)) {
      errors.push({ row: rowNo, message: `طالب غير معروف (المعرف: "${idRaw || 'فارغ'}") — لا تغيّر عمود المعرف` });
      continue;
    }
    if (seen.has(id)) {
      errors.push({ row: rowNo, message: `الطالب مكرر مع الصف ${seen.get(id)}` });
      continue;
    }
    seen.set(id, rowNo);
    const studentName = ctx.students.get(id).name;
    for (const { col, subject } of subjectCols) {
      const r = parseMarkCell(row[col], ctx.mode, subject.max_mark);
      if (r.empty) continue;
      if (r.error) {
        errors.push({ row: rowNo, message: `${studentName} — ${subject.name}: ${r.error}` });
        continue;
      }
      updates.push({
        enrollment_id: id,
        subject_id: subject.id,
        mark: r.mark ?? null,
        grade_text: r.grade ?? null,
        absent: !!r.absent,
      });
    }
    if (daysCol >= 0 || noteCol >= 0) {
      const daysRaw = daysCol >= 0 ? toWesternDigits(str(row[daysCol])) : '';
      const note = noteCol >= 0 ? str(row[noteCol]) : '';
      let days = null;
      if (daysRaw) {
        if (!/^\d+$/.test(daysRaw)) {
          errors.push({ row: rowNo, message: `${studentName} — أيام الغياب غير صحيحة: "${daysRaw}"` });
          continue;
        }
        days = Number(daysRaw);
      }
      if (daysRaw || note) extras.push({ enrollment_id: id, days_absent: days, teacher_note: note || null });
    }
  }
  return { updates, extras, errors };
}

/**
 * التحقق من ملف الدور الثاني (كل صف = طالب + مادة)
 * ctx: { mode, subjects:[{id,name,max_mark}], students: Map(enrollment_id → {name, subjects:Set(subject_id)}) }
 */
export function validateSecondRoundRows(rows, ctx, firstRow = 1) {
  const errors = [];
  const updates = [];
  if (!rows || rows.length === 0) return { updates, errors: [{ row: firstRow, message: 'الملف فارغ' }] };
  const cols = mapHeaders(rows[0], SECOND_ROUND_HEADERS);
  for (const req of ['المعرف', 'المادة', 'الدرجة']) {
    if (cols[req] === undefined) errors.push({ row: firstRow, message: `لا يوجد عمود "${req}" — استخدم قالب الدور الثاني` });
  }
  if (errors.length) return { updates, errors };
  const subjectByName = new Map(ctx.subjects.map((s) => [normalizeArabic(s.name), s]));
  const seen = new Map();
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (isEmptyRow(row)) continue;
    const rowNo = firstRow + i;
    const idRaw = toWesternDigits(str(row[cols['المعرف']]));
    const id = /^\d+$/.test(idRaw) ? Number(idRaw) : null;
    const st = id ? ctx.students.get(id) : null;
    if (!st) {
      errors.push({ row: rowNo, message: `طالب غير معروف أو غير مكمل (المعرف: "${idRaw || 'فارغ'}")` });
      continue;
    }
    const subj = subjectByName.get(normalizeArabic(row[cols['المادة']]));
    if (!subj) {
      errors.push({ row: rowNo, message: `${st.name}: مادة غير معروفة "${str(row[cols['المادة']])}"` });
      continue;
    }
    if (st.subjects && !st.subjects.has(subj.id)) {
      errors.push({ row: rowNo, message: `${st.name}: مادة ${subj.name} ليست من مواد الدور الثاني لهذا الطالب` });
      continue;
    }
    const key = `${id}|${subj.id}`;
    if (seen.has(key)) {
      errors.push({ row: rowNo, message: `${st.name} — ${subj.name}: مكرر مع الصف ${seen.get(key)}` });
      continue;
    }
    seen.set(key, rowNo);
    const r = parseMarkCell(row[cols['الدرجة']], ctx.mode, subj.max_mark);
    if (r.empty) continue;
    if (r.error) {
      errors.push({ row: rowNo, message: `${st.name} — ${subj.name}: ${r.error}` });
      continue;
    }
    updates.push({ enrollment_id: id, subject_id: subj.id, mark: r.mark ?? null, grade_text: r.grade ?? null, absent: !!r.absent });
  }
  return { updates, errors };
}
