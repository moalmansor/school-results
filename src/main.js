import '@fontsource/cairo/400.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import './styles.css';
import { supabase, configError } from './lib/supabase.js';
import { esc } from './lib/ui.js';
import { parseHash, navigate } from './lib/router.js';

const app = document.getElementById('app');

let routing = 0;
async function route() {
  const my = ++routing;
  if (configError) {
    app.innerHTML = `<div class="container narrow"><div class="card"><h1>⚠️ إعداد غير مكتمل</h1><div class="alert alert-error">${esc(configError)}</div></div></div>`;
    return;
  }
  const { path, params } = parseHash();
  try {
    if (path === '' || path === 'r' || path.startsWith('r/')) {
      const { renderParent } = await import('./pages/parent.js');
      if (my !== routing) return;
      const code = path.startsWith('r/') ? decodeURIComponent(path.slice(2)) : params.get('c') || new URLSearchParams(location.search).get('c');
      await renderParent(app, code);
    } else if (path === 'admin' || path.startsWith('admin/')) {
      const { renderAdmin } = await import('./pages/admin/index.js');
      if (my !== routing) return;
      await renderAdmin(app, path.slice(6), params);
    } else {
      navigate('');
    }
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div class="container narrow"><div class="card"><h1>حدث خطأ</h1><div class="alert alert-error">${esc(err.message || err)}</div><a class="btn" href="#/">العودة</a></div></div>`;
  }
}

async function boot() {
  if (!configError) {
    // روابط البريد (استعادة كلمة المرور) تضع الرموز في الجزء # من الرابط
    const h = location.hash;
    if (/access_token=|error_description=|error_code=/.test(h)) {
      const isRecovery = /type=recovery/.test(h);
      const hasError = /error_description=|error_code=/.test(h);
      await supabase.auth.getSession();
      const target = hasError ? '#/admin?link=expired' : isRecovery ? '#/admin/reset' : '#/admin';
      history.replaceState(null, '', location.pathname + location.search + target);
    }
    supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') navigate('admin/reset');
    });
  }
  window.addEventListener('hashchange', route);
  route();
}

boot();
