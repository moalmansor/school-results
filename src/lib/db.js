// الوصول إلى قاعدة البيانات (للمشرفين)
import { supabase } from './supabase.js';
import { generateUniqueCodes } from './codes.js';

/** جلب كل الصفوف على دفعات (Supabase يعيد 1000 صف كحد أقصى في كل طلب) */
export async function fetchAll(build, pageSize = 1000) {
  const out = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build().range(from, from + pageSize - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < pageSize) break;
  }
  return out;
}

export async function q(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}

/** بيانات مرجعية: الإعدادات، السنوات، الفصول، المواد، أنماط الصفوف */
export const ref = { loaded: false };

export async function loadRef(force = false) {
  if (ref.loaded && !force) return ref;
  const [settings, years, terms, subjects, gradeSubjects, gradeSettings] = await Promise.all([
    q(supabase.from('settings').select('*').eq('id', 1).maybeSingle()),
    q(supabase.from('academic_years').select('*').order('name', { ascending: false })),
    q(supabase.from('terms').select('*').order('sort_order').order('id')),
    q(supabase.from('subjects').select('*').order('sort_order').order('id')),
    q(supabase.from('grade_subjects').select('*')),
    q(supabase.from('grade_settings').select('*').order('grade')),
  ]);
  Object.assign(ref, {
    loaded: true,
    settings: settings || { school_name: '', sections: ['أ', 'ب', 'ج'], complement_max: 2, absent_is_fail: true },
    years,
    terms,
    subjects,
    gradeSubjects,
    modes: Object.fromEntries(gradeSettings.map((g) => [g.grade, g.grading_mode])),
  });
  ref.currentYear = years.find((y) => y.is_current) || years[0] || null;
  return ref;
}

export function subjectsForGrade(grade) {
  const ids = new Set(ref.gradeSubjects.filter((g) => g.grade === Number(grade)).map((g) => g.subject_id));
  return ref.subjects.filter((s) => ids.has(s.id));
}

export function rulesFromSettings() {
  return { complement_max: ref.settings.complement_max, absent_is_fail: ref.settings.absent_is_fail };
}

export async function logActivity(action, details = '') {
  await supabase.from('activity_log').insert({ action, details: String(details).slice(0, 1000) });
}

/** توليد رموز جديدة مع التأكد من عدم وجودها في قاعدة البيانات */
export async function uniqueCodes(count) {
  const result = [];
  const local = new Set();
  while (result.length < count) {
    const batch = generateUniqueCodes(Math.min(300, count - result.length), local);
    const existing = await q(supabase.from('students').select('code').in('code', batch));
    const taken = new Set(existing.map((r) => r.code));
    for (const c of batch) {
      local.add(c);
      if (!taken.has(c)) result.push(c);
    }
  }
  return result;
}

/** طلاب سنة/صف (مع بيانات الطالب) */
export async function loadEnrollments({ yearId, grade = null, section = null, activeOnly = false }) {
  const rows = await fetchAll(() => {
    let b = supabase
      .from('enrollments')
      .select('id, year_id, grade, section, student:students!inner(id, full_name, code, status, student_number)')
      .eq('year_id', yearId)
      .order('id');
    if (grade) b = b.eq('grade', grade);
    if (section) b = b.eq('section', section);
    if (activeOnly) b = b.eq('student.status', 'active');
    return b;
  });
  return rows.sort(
    (a, b) => a.grade - b.grade || String(a.section || '').localeCompare(String(b.section || ''), 'ar') || a.student.full_name.localeCompare(b.student.full_name, 'ar'),
  );
}

/** الدرجات لمجموعة تسجيلات في فصل */
export async function loadResults(enrollmentIds, termIds) {
  const out = [];
  const ids = [...enrollmentIds];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const rows = await fetchAll(() =>
      supabase.from('results').select('*').in('enrollment_id', chunk).in('term_id', termIds).order('enrollment_id').order('subject_id'),
    );
    out.push(...rows);
  }
  return out;
}

export async function loadExtras(enrollmentIds, termId) {
  const out = [];
  const ids = [...enrollmentIds];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    out.push(...(await q(supabase.from('term_extras').select('*').in('enrollment_id', chunk).eq('term_id', termId))));
  }
  return out;
}

/** حفظ دفعات الدرجات (إدراج أو تحديث) */
export async function upsertResults(rows) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from('results').upsert(rows.slice(i, i + 500), { onConflict: 'enrollment_id,term_id,subject_id' });
    if (error) throw error;
  }
}

export async function upsertExtras(rows) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from('term_extras').upsert(rows.slice(i, i + 500), { onConflict: 'enrollment_id,term_id' });
    if (error) throw error;
  }
}

export async function deleteResults(keys) {
  for (const k of keys) {
    const { error } = await supabase
      .from('results')
      .delete()
      .eq('enrollment_id', k.enrollment_id)
      .eq('term_id', k.term_id)
      .eq('subject_id', k.subject_id);
    if (error) throw error;
  }
}

/** تحويل صف درجة من قاعدة البيانات إلى شكل يناسب الحساب */
export function toCalcSubject(subject, r) {
  return {
    id: subject.id,
    name: subject.name,
    max: Number(subject.max_mark),
    pass: Number(subject.pass_mark),
    mark: r && r.mark !== null ? Number(r.mark) : null,
    grade: r ? r.grade_text : null,
    absent: r ? r.absent : false,
  };
}
