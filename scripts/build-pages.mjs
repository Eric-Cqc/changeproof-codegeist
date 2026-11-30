import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'dist-pages');

await fs.rm(OUT, { recursive: true, force: true });
await fs.mkdir(OUT, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(ROOT, 'scripts/pages-fetch-bridge.js')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  outfile: path.join(OUT, 'pages-bridge.js'),
  alias: {
    'node:crypto': path.join(ROOT, 'scripts/browser-crypto-shim.js')
  }
});

await fs.copyFile(path.join(ROOT, 'static/ui/styles.css'), path.join(OUT, 'styles.css'));
await fs.copyFile(path.join(ROOT, 'static/ui/app.js'), path.join(OUT, 'app.js'));
let html = await fs.readFile(path.join(ROOT, 'static/ui/index.html'), 'utf8');
html = html
  .replace('href="/styles.css"', 'href="./styles.css"')
  .replace(
    '<script type="module" src="/app.js"></script>',
    '<script src="./pages-bridge.js"></script>\n    <script type="module" src="./app.js"></script>'
  )
  .replace(
    'LOCAL UNAUTHENTICATED SANDBOX · NOT CONNECTED TO ATLASSIAN CLOUD',
    'LIVE BROWSER SANDBOX (GITHUB PAGES) · REAL ENGINE, SIMULATED ATLASSIAN FIXTURES'
  );
await fs.writeFile(path.join(OUT, 'index.html'), html, 'utf8');
console.log('Built live GitHub Pages judge bundle at dist-pages/');
