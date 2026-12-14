// عناصر مشتركة لصفحات الإدارة
import { ref } from '../../lib/db.js';
import { GRADES, gradeName } from '../../lib/arabic.js';
import { esc, options, $ } from '../../lib/ui.js';

const STORE = 'school-results:admin-selection';

export function lastSelection() {
  try {
    return JSON.parse(sessionStorage.getItem(STORE)) || {};
  } catch {
    return {};
  }
}

/**
 * شريط اختيار السنة/الصف/الشعبة/الفصل
 * opts: { grade, section, term, termKinds: ['regular','final'] , allGrades }
 */
export function selectorBar(root, opts, onChange) {
  const last = lastSelection();
  const yearId = last.year && ref.years.some((y) => y.id === last.year) ? last.year : ref.currentYear?.id;
  const terms = ref.terms.filter((t) => !opts.termKinds || opts.termKinds.includes(t.kind));
  const termId = last.term && terms.some((t) => t.id === last.term) ? last.term : terms[0]?.id;
  root.innerHTML = `<div class="grid">
    <div class="field"><label>السنة الدراسية</label><select id="sel-year">${options(ref.years, yearId)}</select></div>
    ${opts.grade !== false ? `<div class="field"><label>الصف</label><select id="sel-grade">${opts.allGrades ? '<option value="">كل الصفوف</option>' : ''}${options(GRADES.map((g) => ({ id: g, name: gradeName(g) })), opts.allGrades ? last.gradeAll ?? '' : last.grade || 1)}</select></div>` : ''}
    ${opts.section ? `<div class="field"><label>الشعبة</label><select id="sel-section"><option value="">كل الشعب</option>${options(ref.settings.sections || [], last.section || '')}</select></div>` : ''}
    ${opts.term ? `<div class="field" style="min-width:280px"><label>الفصل</label><select id="sel-term">${options(terms, termId)}</select></div>` : ''}
  </div>`;
  const read = () => {
    const v = {
      yearId: Number($('#sel-year', root).value) || null,
      grade: $('#sel-grade', root) ? Number($('#sel-grade', root).value) || null : null,
      section: $('#sel-section', root) ? $('#sel-section', root).value || null : null,
      termId: $('#sel-term', root) ? Number($('#sel-term', root).value) || null : null,
    };
    v.year = ref.years.find((y) => y.id === v.yearId) || null;
    v.term = ref.terms.find((t) => t.id === v.termId) || null;
    const store = { ...lastSelection(), year: v.yearId, section: v.section };
    if (opts.allGrades) store.gradeAll = v.grade || '';
    else if (v.grade) store.grade = v.grade;
    if (v.termId) store.term = v.termId;
    sessionStorage.setItem(STORE, JSON.stringify(store));
    return v;
  };
  root.querySelectorAll('select').forEach((s) => (s.onchange = () => onChange(read())));
  return read;
}

export function noYearsMessage() {
  return `<div class="alert alert-warn">لا توجد سنة دراسية. أضف سنة من <a href="#/admin/settings">الإعدادات</a> أولاً.</div>`;
}

export function modeLabel(mode) {
  return mode === 'descriptive' ? 'تقييم وصفي (ممتاز، جيد جداً…)' : 'درجات رقمية';
}

export function resultBadge(r) {
  if (!r) return '<span class="badge badge-muted">غير مكتملة</span>';
  const cls = r === 'ناجح' ? 'badge-ok' : r === 'راسب' ? 'badge-bad' : 'badge-warn';
  return `<span class="badge ${cls}">${esc(r)}</span>`;
}
