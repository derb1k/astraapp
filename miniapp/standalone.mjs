// Bundle the same UI and food data without Telegram, server credentials or external requests.
import { build } from 'vite';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { searchReference } from './server/dist/data/foods.js';
const bundle = await build({
  mode: 'standalone',
  build: { write: false, modulePreload: false, rollupOptions: { output: { inlineDynamicImports: true } } },
});
const js = bundle.output.find((f) => f.type === 'chunk').code;
const css = bundle.output.find((f) => f.fileName.endsWith('.css')).source;
function inline(s) {
  return s.replace(/url\((["']?)(\/(?:assets|pet)\/[\w.-]+)\1\)/g, (_, quote, path) => {
    const mime = path.endsWith('.woff2') ? 'font/woff2' : path.endsWith('.webp') ? 'image/webp' : 'image/png';
    return 'url(data:' + mime + ';base64,' + readFileSync('public' + path).toString('base64') + ')';
  });
}
const data = JSON.stringify(searchReference('', 10000)).replaceAll('<', '\\u003c');
const template = readFileSync('index.html', 'utf8').replace(/<script.*?<\/script>/g, '');
const license = readFileSync('public/assets/Manrope-LICENSE.txt', 'utf8');
const html = template
  .replace('</head>', () => '<style>' + inline(css.replaceAll('../assets/', '/assets/')) + '</style></head>')
  .replace(
    '</body>',
    () =>
      '<script>window.sampleFoods=' +
      data +
      '</script><script type="module">' +
      inline(js).replace(/<\/script/gi, '<\\/script') +
      '</script><!-- ' +
      license +
      ' --></body>',
  );
mkdirSync('dist', { recursive: true });
writeFileSync('dist/FoodiePet.html', html);
