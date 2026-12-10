// لوحة الإدارة: تسجيل الدخول، التحقق من الصلاحية، والقائمة
import { supabase } from '../../lib/supabase.js';
import { loadRef, ref } from '../../lib/db.js';
import { esc, toast, errorText, busy, $ } from '../../lib/ui.js';
import { navigate } from '../../lib/router.js';

const PAGES = {
  '': { title: 'لوحة التحكم', load: () => import('./dashboard.js') },
  settings: { title: 'الإعدادات', load: () => import('./settings.js') },
  subjects: { title: 'المواد', load: () => import('./subjects.js') },
  students: { title: 'الطلاب', load: () => import('./students.js') },
  codes: { title: 'الرموز', load: () => import('./codes.js') },
  results: { title: 'الدرجات', load: () => import('./results.js') },
  'second-round': { title: 'الدور الثاني', load: () => import('./secondRound.js') },
  publish: { title: 'النشر', load: () => import('./publish.js') },
  promote: { title: 'ترحيل الطلاب', load: () => import('./promote.js'), hidden: true },
  slips: { title: 'بطاقات الرموز', load: () => import('./slips.js'), hidden: true },
  backup: { title: 'نسخة احتياطية', load: () => import('./backup.js') },
};

let adminCache = null; // { userId, ok }

async function isAdmin(userId) {
  if (adminCache && adminCache.userId === userId) return adminCache.ok;
  const { data, error } = await supabase.rpc('is_admin');
  if (error) throw error;
  adminCache = { userId, ok: !!data };
  return adminCache.ok;
}

export function siteBaseUrl() {
  const custom = (ref.settings && ref.settings.site_url) || '';
  if (custom) return custom.replace(/#.*$/, '').replace(/\/?$/, '/');
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

export async function renderAdmin(app, sub, params) {
  document.title = 'لوحة الإدارة — نتائج الطلاب';
  if (sub === 'forgot') return renderForgot(app);
  if (sub === 'reset') return renderReset(app);

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return renderLogin(app, params);

  if (!(await isAdmin(session.user.id))) {
    app.innerHTML = `<div class="container narrow"><div class="card">
      <h1>غير مصرح</h1>
      <div class="alert alert-error">هذا الحساب (${esc(session.user.email)}) ليس مشرفاً. اطلب من مسؤول النظام إضافته إلى جدول المشرفين.</div>
      <button class="btn" id="logout">تسجيل الخروج</button></div></div>`;
    $('#logout').onclick = logout;
    return;
  }

  const page = PAGES[sub];
  if (!page) return navigate('admin');

  await loadRef(true);
  const s = ref.settings;
  app.innerHTML = `
    <header class="topbar no-print"><div class="container">
      <a class="brand" href="#/admin">${s.logo ? `<img src="${esc(s.logo)}" alt="">` : '🎓'} <span>${esc(s.school_name || 'لوحة الإدارة')}</span></a>
      <div class="actions"><span class="who">${esc(session.user.email)}</span>
        <a class="btn btn-light btn-sm" href="#/" target="_blank">صفحة الأهل</a>
        <button class="btn btn-light btn-sm" id="logout">خروج</button></div>
    </div></header>
    <nav class="nav no-print"><div class="container">
      ${Object.entries(PAGES)
        .filter(([, p]) => !p.hidden)
        .map(([k, p]) => `<a href="#/admin${k ? '/' + k : ''}" class="${k === sub ? 'active' : ''}">${p.title}</a>`)
        .join('')}
    </div></nav>
    <main class="container" id="page"><div class="loading">جارٍ التحميل…</div></main>`;
  $('#logout').onclick = logout;
  document.title = `${page.title} — ${s.school_name || 'لوحة الإدارة'}`;
  const mod = await page.load();
  await mod.render($('#page'), params);
}

async function logout() {
  await supabase.auth.signOut();
  adminCache = null;
  navigate('admin');
}

function shell(app, inner) {
  app.innerHTML = `<div class="container narrow" style="padding-top:2rem">${inner}
    <p class="center small"><a href="#/">← العودة إلى صفحة النتائج</a></p></div>`;
}

function renderLogin(app, params) {
  shell(
    app,
    `<div class="card">
      <h1>🔐 دخول الإدارة</h1>
      ${params.get('link') === 'expired' ? '<div class="alert alert-warn">رابط البريد غير صالح أو منتهي الصلاحية. اطلب رابطاً جديداً.</div>' : ''}
      <form id="f">
        <div class="field"><label for="email">البريد الإلكتروني</label><input id="email" type="email" class="ltr" autocomplete="username" required></div>
        <div class="field"><label for="pw">كلمة المرور</label><input id="pw" type="password" class="ltr" autocomplete="current-password" required></div>
        <button class="btn btn-block btn-lg" id="go">دخول</button>
      </form>
      <p class="center" style="margin-top:1rem"><a href="#/admin/forgot">نسيت كلمة المرور؟</a></p>
    </div>`,
  );
  $('#f').onsubmit = (e) => {
    e.preventDefault();
    busy($('#go'), async () => {
      const { error } = await supabase.auth.signInWithPassword({ email: $('#email').value.trim(), password: $('#pw').value });
      if (error) return toast(errorText(error), 'error');
      navigate('admin');
    });
  };
}

function renderForgot(app) {
  shell(
    app,
    `<div class="card">
      <h1>نسيت كلمة المرور</h1>
      <p class="muted">أدخل بريدك الإلكتروني وسنرسل لك رابطاً لتعيين كلمة مرور جديدة.</p>
      <form id="f">
        <div class="field"><label for="email">البريد الإلكتروني</label><input id="email" type="email" class="ltr" required></div>
        <button class="btn btn-block" id="go">إرسال رابط الاستعادة</button>
      </form>
      <div id="msg"></div>
      <p class="center" style="margin-top:1rem"><a href="#/admin">العودة لتسجيل الدخول</a></p>
    </div>`,
  );
  $('#f').onsubmit = (e) => {
    e.preventDefault();
    busy($('#go'), async () => {
      const redirectTo = location.origin + location.pathname;
      const { error } = await supabase.auth.resetPasswordForEmail($('#email').value.trim(), { redirectTo });
      if (error) return toast(errorText(error), 'error');
      $('#msg').innerHTML = '<div class="alert alert-ok">إذا كان البريد مسجلاً لدينا فستصلك رسالة خلال دقائق. افتح الرابط من نفس هذا المتصفح أو أي متصفح آخر.</div>';
    });
  };
}

async function renderReset(app) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    shell(app, `<div class="card"><h1>تعيين كلمة مرور جديدة</h1><div class="alert alert-warn">الرابط غير صالح أو منتهي الصلاحية.</div><a class="btn" href="#/admin/forgot">طلب رابط جديد</a></div>`);
    return;
  }
  shell(
    app,
    `<div class="card">
      <h1>تعيين كلمة مرور جديدة</h1>
      <p class="muted ltr">${esc(session.user.email)}</p>
      <form id="f">
        <div class="field"><label for="p1">كلمة المرور الجديدة (8 أحرف على الأقل)</label><input id="p1" type="password" class="ltr" minlength="8" autocomplete="new-password" required></div>
        <div class="field"><label for="p2">تأكيد كلمة المرور</label><input id="p2" type="password" class="ltr" minlength="8" autocomplete="new-password" required></div>
        <button class="btn btn-block" id="go">حفظ كلمة المرور</button>
      </form>
    </div>`,
  );
  $('#f').onsubmit = (e) => {
    e.preventDefault();
    if ($('#p1').value !== $('#p2').value) return toast('كلمتا المرور غير متطابقتين', 'error');
    busy($('#go'), async () => {
      const { error } = await supabase.auth.updateUser({ password: $('#p1').value });
      if (error) return toast(errorText(error), 'error');
      toast('تم تغيير كلمة المرور بنجاح');
      navigate('admin');
    });
  };
}
