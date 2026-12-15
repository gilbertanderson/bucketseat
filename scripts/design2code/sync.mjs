// design2code sync for BucketSeat.
//
//   node scripts/design2code/sync.mjs           regenerate src/design/* from the tokens
//   node scripts/design2code/sync.mjs --check   fail if the output is stale (CI)
//   node scripts/design2code/sync.mjs --pull    fetch the latest shared tokens first, then regenerate
//
// Inputs:
//   design/tokens.json      Gilbert Anderson's shared design system tokens (W3C Design Tokens format), a copy of
//                           gilbertanderson.github.io/design-sync/tokens.json. Do not edit here: change the shared
//                           file (or, once it is the source, the Figma file) and run --pull. design/tokens.lock.json
//                           records which upstream commit the copy came from.
//   design/tokens.app.json  BucketSeat's own tokens (availability statuses, source pills) as aliases into the shared
//                           tokens, so they follow the design system automatically.
// Output, produced by design2code's own generators (scripts/design2code/skill.mjs), the same files every app in the
// design system gets:
//   src/design/generated/theme.mui.ts + theme.mui.json   MUI theme options, light and dark, as plain objects
//   src/design/theme.css                                 CSS custom properties, light and dark
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateMuiTheme, generateCss } from './skill.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const TOKENS = join(ROOT, 'design/tokens.json');
const APP_TOKENS = join(ROOT, 'design/tokens.app.json');
const LOCK = join(ROOT, 'design/tokens.lock.json');

const UPSTREAM = { repo: 'gilbertanderson/gilbertanderson.github.io', path: 'design-sync/tokens.json', ref: 'master' };

async function pull() {
  const raw = `https://raw.githubusercontent.com/${UPSTREAM.repo}/${UPSTREAM.ref}/${UPSTREAM.path}`;
  const res = await fetch(raw);
  if (!res.ok) throw new Error(`Could not fetch ${raw}: HTTP ${res.status}`);
  const text = await res.text();
  JSON.parse(text); // refuse to write anything that is not JSON
  let commit = null;
  try {
    const api = await fetch(`https://api.github.com/repos/${UPSTREAM.repo}/commits?path=${UPSTREAM.path}&sha=${UPSTREAM.ref}&per_page=1`);
    if (api.ok) commit = (await api.json())[0]?.sha ?? null;
  } catch { /* the commit is a nice-to-have */ }
  writeFileSync(TOKENS, text);
  writeFileSync(LOCK, JSON.stringify({ ...UPSTREAM, commit, pulledAt: new Date().toISOString() }, null, 2) + '\n');
  console.log(`design2code: pulled shared tokens${commit ? ` at ${commit.slice(0, 7)}` : ''}`);
}

const args = process.argv.slice(2);
const check = args.includes('--check');
if (args.includes('--pull')) await pull();

const tokens = JSON.parse(readFileSync(TOKENS, 'utf8'));
const appTokens = JSON.parse(readFileSync(APP_TOKENS, 'utf8'));

const stack = (names) => names.map((n) => (/\s/.test(n) ? `"${n}"` : n)).join(', ');
const px = (d) => `${d.$value.value}${d.$value.unit}`;

/** Resolve a W3C alias like {color.<scheme>.ok-ink} against the shared tokens for one scheme. */
function resolveAlias(value, scheme) {
  const m = typeof value === 'string' && value.match(/^\{(.+)\}$/);
  if (!m) return value;
  const path = m[1].replace('<scheme>', scheme).split('.');
  let node = tokens;
  for (const key of path) {
    node = node?.[key];
    if (node === undefined) throw new Error(`design/tokens.app.json: ${value} does not exist in design/tokens.json`);
  }
  return resolveAlias(node.$value, scheme);
}

/** Flatten the app tokens to [cssName, value] pairs for one scheme. */
function appVars(scheme) {
  const out = [];
  const walk = (node, prefix) => {
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$')) continue;
      const name = `${prefix}-${key}`;
      if (child && typeof child === 'object' && '$value' in child) out.push([name, resolveAlias(child.$value, scheme)]);
      else if (child && typeof child === 'object') walk(child, name);
    }
  };
  walk(appTokens, '-');
  return out;
}

// Below matches design-sync/sync.mjs in the shared repo, so BucketSeat's theme is identical to every other app's.
function schemeColors(c, mode) {
  const tone = (key) => ({ main: c[`${key}-ink`].$value, contrast: c['accent-ink'].$value });
  return {
    primary: {
      ...(mode === 'light' ? { main: c.accent.$value } : { main: c.accent.$value, contrast: c['accent-ink'].$value }),
      hover: c['primary-hover'].$value,
      hoverContrast: c['primary-hover-ink'].$value,
    },
    secondary: { main: c.warm.$value },
    success: tone('ok'),
    error: tone('bad'),
    warning: tone('warn'),
    info: tone('info'),
    background: { default: c.bg.$value, paper: c.surface.$value },
    text: { primary: c.ink.$value, secondary: c.muted.$value },
    divider: c.line.$value,
    action: { hover: c.hover.$value },
  };
}

const display = stack(tokens.font.display.$value);
const mono = stack(tokens.font.mono.$value);
const typography = {
  fontFamily: stack(tokens.font.text.$value),
  variants: {
    h1: { fontFamily: display, fontWeight: 600, lineHeight: '0.98', letterSpacing: '-0.035em' },
    h2: { fontFamily: display, fontSize: '44px', fontWeight: 600, lineHeight: '1.06', letterSpacing: '-0.03em' },
    h3: { fontFamily: display, fontSize: '26px', fontWeight: 600, lineHeight: '1.2', letterSpacing: '-0.015em' },
    h4: { fontFamily: display, fontSize: '32px', fontWeight: 600, lineHeight: '1.1', letterSpacing: '-0.02em' },
    h5: { fontFamily: display, fontSize: '22.4px', fontWeight: 600, lineHeight: '1.2', letterSpacing: '-0.02em' },
    subtitle1: { fontSize: '18.4px', lineHeight: '1.6' },
    body1: { fontSize: '17px', lineHeight: '1.6' },
    button: { fontSize: '15.2px', fontWeight: 600 },
    overline: { fontFamily: mono, fontSize: '12.48px', fontWeight: 500, lineHeight: '1.6', letterSpacing: '0.08em' },
  },
};

const light = { colors: schemeColors(tokens.color.light, 'light'), typography };
const dark = { colors: schemeColors(tokens.color.dark, 'dark'), typography };
const header = '// Generated by scripts/design2code/sync.mjs with design2code from design/tokens.json. Do not edit by hand.\n';

function muiFile() {
  const strip = (src) => src.replace(/^import .*$/m, '').replace(/export const theme = createTheme\(themeOptions\);/g, '').replace(/export default theme;/g, '');
  const plain = (src, suffix) => strip(src).replace(/: ThemeOptions =/g, ' =').replace(/export const themeOptions/g, `export const themeOptions${suffix}`);
  return `${header}// MUI theme options (light and dark) as plain objects, so an app that does not depend on MUI can
// still read them. Pass them to MUI's createTheme, or read the values directly.


${plain(generateMuiTheme(light).ts, 'Light')}
${plain(generateMuiTheme(dark).ts, 'Dark')}`;
}

function cssFile() {
  const cssLight = generateCss(light).replace('/* theme.css - CSS Custom Properties */', '/* theme.css - CSS custom properties, generated by design2code from design/tokens.json and design/tokens.app.json. Do not edit by hand. */');
  const darkShared = generateCss(dark).split('\n').filter((l) => l.startsWith('  --color-'));
  const darkApp = appVars('dark').map(([n, v]) => `  ${n}: ${v};`);
  const darkLines = [...darkShared, ...darkApp].map((l) => '  ' + l).join('\n');
  const extra = `\n  /* Not MUI palette groups: the design system's other tokens */\n  --font-display: ${display};\n  --font-mono: ${mono};\n  --radius-sm: ${px(tokens.radius.sm)};\n  --radius-lg: ${px(tokens.radius.lg)};\n  --size-touch: ${px(tokens.size.touch)};\n  --size-cta: ${px(tokens.size.cta)};\n  --focus-width: ${px(tokens.focus.width)};\n  --focus-offset: ${px(tokens.focus.offset)};\n  --motion-ease: cubic-bezier(${tokens.motion.ease.$value.join(', ')});\n` +
    ['fast', 'base', 'slow', 'fade', 'rise', 'ambient', 'stagger'].map((k) => `  --motion-${k}: ${px(tokens.motion[k])};`).join('\n') + '\n' +
    `\n  /* BucketSeat tokens (design/tokens.app.json) */\n` + appVars('light').map(([n, v]) => `  ${n}: ${v};`).join('\n') + '\n';
  const css = cssLight.replace(/\n}\n?$/, `${extra}}\n`) +
    `\n@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]):not([data-mui-color-scheme="light"]) {\n${darkLines}\n  }\n}\n:root[data-theme="dark"], :root[data-mui-color-scheme="dark"] {\n${darkLines.replace(/^  /gm, '')}\n}\n`;
  return css.replace(/--color-primary-hoverContrast/g, '--color-primary-hover-contrast');
}

const outputs = {
  [join(ROOT, 'src/design/generated/theme.mui.ts')]: muiFile(),
  [join(ROOT, 'src/design/generated/theme.mui.json')]: JSON.stringify({ light: JSON.parse(generateMuiTheme(light).json), dark: JSON.parse(generateMuiTheme(dark).json) }, null, 2) + '\n',
  [join(ROOT, 'src/design/theme.css')]: cssFile(),
};

let stale = 0;
for (const [path, content] of Object.entries(outputs)) {
  const old = existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (old !== content) {
    stale++;
    if (check) console.error(`stale: ${path}`);
    else { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, content); }
  }
}
if (check && stale) { console.error('Run: npm run design2code'); process.exit(1); }
console.log(check ? 'design2code output is up to date' : `design2code: wrote ${stale} file(s)`);
