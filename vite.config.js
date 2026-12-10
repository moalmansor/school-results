import { defineConfig } from 'vite';

// اسم المستودع على GitHub — يجب أن يطابق رابط GitHub Pages
export default defineConfig({
  base: '/school-results/',
  build: { outDir: 'dist', sourcemap: false },
  test: { environment: 'node' },
});
