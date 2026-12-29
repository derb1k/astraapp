// Bundle the prototype for review on a device without a server or a build tool.
import { readFileSync } from 'node:fs'

const read = (file, encoding = 'utf8') => readFileSync(new URL(file, import.meta.url), encoding)
const styles = read('style.css').replace(/url\(["']?(assets\/[\w.-]+)["']?\)/g, (_, file) => {
  const type = file.endsWith('.woff2') ? 'font/woff2' : 'image/webp'
  return 'url(data:' + type + ';base64,' + read(file, 'base64') + ')'
})
const script = ['icons.js', 'app.js'].map((file) => read(file)).join('\n;\n')
const html = read('index.html')
  .replace(/<link rel="stylesheet".+>/, () => '<style>' + styles + '</style>')
  .replace(/\s*<script defer.+<\/script>/g, '')
  .replace('</body>', () => '<script>\n' + script + '\n</script>\n</body>')
process.stdout.write(html + '\n<!--\n' + read('assets/Manrope-LICENSE.txt') + '\n-->\n')
