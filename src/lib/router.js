export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const i = raw.indexOf('?');
  const path = (i >= 0 ? raw.slice(0, i) : raw).replace(/\/+$/, '');
  const params = new URLSearchParams(i >= 0 ? raw.slice(i + 1) : '');
  return { path, params };
}

export function navigate(path) {
  const target = '#/' + path;
  if (location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = target;
}
