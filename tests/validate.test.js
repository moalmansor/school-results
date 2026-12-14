import { describe, it, expect } from 'vitest';
import { validateStudentRows, validateResultRows, validateSecondRoundRows } from '../src/lib/validate.js';

const H = ['اسم الطالب', 'الصف', 'الشعبة', 'السنة الدراسية', 'رقم الطالب']; // ملف قديم فيه عمود الرقم: يُتجاهل
const ctx = {
  years: [{ id: 1, name: '2025-2026' }, { id: 2, name: '2026-2027' }],
  currentYearId: 1,
  sections: ['أ', 'ب', 'ج'],
  existing: [{ full_name: 'سارة أحمد', year_id: 1, grade: 2, student_number: '500' }],
};

describe('التحقق من ملف الطلاب', () => {
  it('يقبل الصفوف الصحيحة ويستخدم السنة الحالية عند الفراغ', () => {
    const { valid, errors } = validateStudentRows(
      [H, ['أحمد علي', 'الصف الأول', 'أ', '2025-2026', '101'], ['زينب', '٢', 'ب', '', ''], [null, null, null, null, null]],
      ctx,
    );
    expect(errors).toEqual([]);
    expect(valid).toHaveLength(2);
    expect(valid[1]).toMatchObject({ full_name: 'زينب', grade: 2, section: 'ب', year_id: 1, row: 3 });
  });

  it('يكشف الاسم الفارغ والصف الخاطئ والشعبة والسنة غير الموجودة مع أرقام الصفوف', () => {
    const { valid, errors } = validateStudentRows(
      [H, ['', '1', 'أ', '', ''], ['علي', 'السابع', '', '', ''], ['حسن', '3', 'هـ', '', ''], ['كريم', '4', '', '2019-2020', '']],
      ctx,
    );
    expect(valid).toHaveLength(0);
    expect(errors.find((e) => e.row === 2).message).toContain('اسم الطالب فارغ');
    expect(errors.find((e) => e.row === 3).message).toContain('الصف غير صحيح');
    expect(errors.find((e) => e.row === 4).message).toContain('الشعبة غير معروفة');
    expect(errors.find((e) => e.row === 5).message).toContain('السنة الدراسية غير موجودة');
  });

  it('يكشف التكرار داخل الملف ومع قاعدة البيانات (مع توحيد الكتابة العربية)', () => {
    const { errors } = validateStudentRows(
      [H, ['أحمد علي', '1', '', '', '7'], ['احمد علي', '1', '', '', ''], ['سارة احمد', '2', '', '', ''], ['محمد', '1', '', '', '٧'], ['ليلى', '1', '', '', '500']],
      ctx,
    );
    const msgs = errors.map((e) => `${e.row}:${e.message}`).join('\n');
    expect(msgs).toContain('3:الطالب "احمد علي" مكرر مع الصف 2');
    expect(msgs).toContain('4:الطالب "سارة احمد" موجود مسبقاً');
    // رقم الطالب في الملف يُتجاهل: النظام يعطي الرقم تلقائياً
    expect(msgs).not.toContain('رقم الطالب');
  });

  it('نفس الاسم في صف مختلف ليس تكراراً', () => {
    const { errors } = validateStudentRows([H, ['أحمد', '1', '', '', ''], ['أحمد', '2', '', '', '']], ctx);
    expect(errors).toEqual([]);
  });

  it('يرفض ملفاً بدون أعمدة مطلوبة', () => {
    const { errors } = validateStudentRows([['الاسم', 'شيء']], ctx);
    expect(errors[0].message).toContain('اسم الطالب');
  });

  it('السنة بصيغ مختلفة (أرقام عربية وشرطة مائلة)', () => {
    const { valid, errors } = validateStudentRows([H, ['أحمد', '1', '', '٢٠٢٦/٢٠٢٧', '']], ctx);
    expect(errors).toEqual([]);
    expect(valid[0].year_id).toBe(2);
  });
});

const subjects = [
  { id: 10, name: 'الرياضيات', max_mark: 100 },
  { id: 11, name: 'اللغة العربية', max_mark: 50 },
];
const students = new Map([[1, { name: 'أحمد' }], [2, { name: 'زينب' }]]);

describe('التحقق من ملف الدرجات', () => {
  const RH = ['المعرف', 'اسم الطالب', 'الشعبة', 'الرياضيات', 'اللغة العربية'];
  it('يقبل الدرجات الصحيحة (مع الأرقام العربية وغائب) ويتجاهل الخلايا الفارغة', () => {
    const { updates, errors } = validateResultRows(
      [RH, [1, 'أحمد', 'أ', 90, '٤٥'], ['٢', 'زينب', 'ب', 'غائب', null]],
      { mode: 'numeric', subjects, students },
    );
    expect(errors).toEqual([]);
    expect(updates).toEqual([
      { enrollment_id: 1, subject_id: 10, mark: 90, grade_text: null, absent: false },
      { enrollment_id: 1, subject_id: 11, mark: 45, grade_text: null, absent: false },
      { enrollment_id: 2, subject_id: 10, mark: null, grade_text: null, absent: true },
    ]);
  });

  it('يكشف الدرجة خارج المدى والطالب غير المعروف والمادة غير المعروفة', () => {
    const { errors } = validateResultRows(
      [[...RH, 'الفيزياء'], [1, 'أحمد', '', 90, 60, 1], [99, 'مجهول', '', 50, 20, ''], [1, 'أحمد', '', 1, 1, '']],
      { mode: 'numeric', subjects, students },
    );
    const msgs = errors.map((e) => `${e.row}:${e.message}`).join('\n');
    expect(msgs).toContain('1:مادة غير معروفة لهذا الصف: "الفيزياء"');
    expect(msgs).toContain('2:أحمد — اللغة العربية: الدرجة 60 خارج المدى (0 – 50)');
    expect(msgs).toContain('3:طالب غير معروف');
    expect(msgs).toContain('4:الطالب مكرر مع الصف 2');
  });

  it('التقييم الوصفي', () => {
    const { updates, errors } = validateResultRows(
      [RH, [1, 'أحمد', '', 'ممتاز', 'جيد جدا'], [2, 'زينب', '', 95, '']],
      { mode: 'descriptive', subjects, students },
    );
    expect(updates[1].grade_text).toBe('جيد جداً');
    expect(errors).toHaveLength(1);
    expect(errors[0].row).toBe(3);
  });

  it('أيام الغياب وملاحظة المعلم', () => {
    const { extras, errors } = validateResultRows(
      [[...RH, 'أيام الغياب', 'ملاحظة المعلم'], [1, 'أحمد', '', 90, 40, '٣', 'ممتاز'], [2, 'زينب', '', '', '', 'كثير', '']],
      { mode: 'numeric', subjects, students },
    );
    expect(extras[0]).toEqual({ enrollment_id: 1, days_absent: 3, teacher_note: 'ممتاز' });
    expect(errors[0].message).toContain('أيام الغياب غير صحيحة');
  });
});

describe('التحقق من ملف الدور الثاني', () => {
  const SH = ['المعرف', 'اسم الطالب', 'الشعبة', 'المادة', 'الدرجة العظمى', 'الدرجة'];
  const st = new Map([[1, { name: 'أحمد', subjects: new Set([10]) }]]);
  it('يقبل مواد الدور الثاني فقط', () => {
    const { updates, errors } = validateSecondRoundRows(
      [SH, [1, 'أحمد', '', 'الرياضيات', 100, 70], [1, 'أحمد', '', 'اللغة العربية', 50, 30], [2, 'زينب', '', 'الرياضيات', 100, 70]],
      { mode: 'numeric', subjects, students: st },
    );
    expect(updates).toEqual([{ enrollment_id: 1, subject_id: 10, mark: 70, grade_text: null, absent: false }]);
    expect(errors.map((e) => e.row)).toEqual([3, 4]);
  });
});

describe('results template headers with exam name', () => {
  const subjects = [{ id: 1, name: 'اللغة العربية', max_mark: 100 }];
  const students = new Map([[7, { name: 'أحمد' }]]);
  const ctx = { mode: 'numeric', subjects, students, termName: 'الفصل الأول — الامتحان الأول' };
  it('accepts subject + matching exam name', () => {
    const r = validateResultRows([['المعرف', 'اسم الطالب', 'الشعبة', 'اللغة العربية\nالفصل الأول — الامتحان الأول'], [7, 'أحمد', 'أ', 80]], ctx);
    expect(r.errors).toEqual([]);
    expect(r.updates[0].mark).toBe(80);
  });
  it('rejects a column from another exam', () => {
    const r = validateResultRows([['المعرف', 'اسم الطالب', 'الشعبة', 'اللغة العربية\nالفصل الأول — الامتحان الثاني'], [7, 'أحمد', 'أ', 80]], ctx);
    expect(r.errors[0].message).toContain('خاص بامتحان آخر');
  });
  it('still accepts old templates with subject name only', () => {
    expect(validateResultRows([['المعرف', 'اسم الطالب', 'الشعبة', 'اللغة العربية'], [7, 'أحمد', 'أ', 80]], ctx).errors).toEqual([]);
  });
});

describe('رقم الطالب تلقائي', () => {
  it('لا يأخذ رقم الطالب من الملف', () => {
    const { valid, errors } = validateStudentRows([H, ['ليلى', '1', '', '', '500']], { years: [{ id: 1, name: '2025-2026' }], currentYearId: 1, sections: [], existing: [] });
    expect(errors).toEqual([]);
    expect(valid[0].student_number).toBeUndefined();
  });
});
