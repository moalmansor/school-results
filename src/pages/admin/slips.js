// صفحة بطاقات الرموز للطباعة (مع رمز QR)
import QRCode from 'qrcode';
import { ref, loadEnrollments } from '../../lib/db.js';
import { gradeName } from '../../lib/arabic.js';
import { esc, $ } from '../../lib/ui.js';
import { siteBaseUrl } from './index.js';

export async function render(el, params) {
  const yearId = Number(params.get('year')) || ref.currentYear?.id;
  const grade = Number(params.get('grade')) || null;
  const section = params.get('section') || null;
  const year = ref.years.find((y) => y.id === yearId);
  if (!year) {
    el.innerHTML = '<div class="alert alert-error">السنة غير موجودة</div>';
    return;
  }
  const list = await loadEnrollments({ yearId, grade, section, activeOnly: true });
  const base = siteBaseUrl();
  const s = ref.settings;
  el.innerHTML = `
    <div class="no-print card">
      <h1>🖨️ بطاقات الرموز</h1>
      <p><bdi dir="ltr">${esc(year.name)}</bdi> — ${grade ? esc(gradeName(grade)) : 'كل الصفوف'}${section ? ' — شعبة ' + esc(section) : ''} — ${list.length} بطاقة (الطلاب الفعّالون فقط)</p>
      <div class="actions"><button class="btn" id="print">🖨️ طباعة</button><a class="btn btn-light" href="#/admin/codes">رجوع</a></div>
      <p class="muted small">نصيحة: اختر "بدون هوامش للرأس والتذييل" في إعدادات الطباعة، ثم قصّ البطاقات على الخط المنقّط.</p>
    </div>
    <div class="slips" id="slips">${list.length ? '<div class="loading">جارٍ إنشاء رموز QR…</div>' : '<p class="muted">لا يوجد طلاب.</p>'}</div>`;
  $('#print').onclick = () => window.print();
  if (!list.length) return;

  const cards = await Promise.all(
    list.map(async (e) => {
      const url = `${base}#/r/${e.student.code}`;
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 220, errorCorrectionLevel: 'M' });
      return `<div class="slip">
        <div class="info">
          <div class="school">${s.logo ? `<img src="${esc(s.logo)}" alt="">` : '🎓'} ${esc(s.school_name)}</div>
          <div class="name">${esc(e.student.full_name)}</div>
          <div class="muted small">${esc(gradeName(e.grade))}${e.section ? ' — ' + esc(e.section) : ''} · <bdi dir="ltr">${esc(year.name)}</bdi></div>
          <div class="small" style="margin-top:.3rem">رمز الطالب:</div>
          <div class="code">${esc(e.student.code)}</div>
          <div class="url">${esc(base)}</div>
        </div>
        <img class="qr" src="${qr}" alt="QR">
        <div class="slip-note">تنبيه: النتيجة المعروضة على الموقع لا تُعدّ وثيقة رسمية.<br>يرجى مراجعة المدرسة لاستلام النتيجة الرسمية.</div>
      </div>`;
    }),
  );
  $('#slips').innerHTML = cards.join('');
}
