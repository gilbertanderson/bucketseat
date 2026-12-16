import { execSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const FAST = process.argv.includes('--fast');
const OUT_DIR = 'docs/screenshots';
const PREVIEW_URL = 'http://127.0.0.1:4173/bucketseat/';

function run(cmd, label) {
  const t0 = Date.now();
  console.log(`\n▶ ${label}: ${cmd}`);
  execSync(cmd, { stdio: 'inherit', env: process.env });
  console.log(`✓ ${label} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}

async function waitForServer(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until preview server listens
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function writeContactSheet(outDir) {
  let branch = 'local';
  let sha = 'working-tree';
  try {
    branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8' }).trim();
    sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    // ignore if git metadata unavailable
  }

  const shots = [
    { file: '01-desktop-2d-finder-light.jpg', title: 'Desktop 2D Finder (Light Editorial)', meta: '1440×900 · Zero initial WebGL' },
    { file: '02-desktop-map-view.jpg', title: 'Desktop Interactive Venue Map', meta: '1440×900 · Self-hosted SVG pins' },
    { file: '03-desktop-split-3d-studio.jpg', title: 'Desktop 70/30 Split 3D Cinema Studio', meta: '1440×900 · Volumetric beam, optical telemetry & A/B score delta' },
    { file: '04-desktop-concert-3d-arena.jpg', title: 'Desktop Full-Scale 3D Concert Hall', meta: '1440×900 · Khruangbin stage + SeatGeek CTA' },
    { file: '05-mobile-hud-finder.jpg', title: 'Mobile Translucent HUD Finder', meta: '390×844 · Touch frosted glass' },
    { file: '06-mobile-split-3d-hud.jpg', title: 'Mobile Split 3D Studio + Horizon Dock', meta: '390×844 · Telemetry, Dollhouse & Enter VR/MR' },
    { file: '07-meta-vr-glasses-800x500.jpg', title: 'Meta VR Glasses Spatial Window + 1:20 Dollhouse', meta: '800×500 · Official Horizon OS layout + cutaway diorama' },
  ];

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>BucketSeat Visual Feedback Contact Sheet</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      font-family: Inter, system-ui, -apple-system, sans-serif;
      background: #141720;
      color: #eef1f6;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 12px;
      padding-bottom: 18px;
      margin-bottom: 24px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.14);
    }
    h1 { margin: 0; font-size: 22px; letter-spacing: -0.02em; }
    .meta { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12.5px; color: #b7c2d6; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
      gap: 20px;
    }
    figure {
      margin: 0;
      background: #1c1f26;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 18px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    figure img {
      width: 100%;
      height: auto;
      display: block;
      background: #0d0f16;
    }
    figcaption {
      padding: 12px 16px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    figcaption strong { font-size: 14px; color: #eef1f6; }
    figcaption span { font-size: 12px; color: #a7b4ca; }
  </style>
</head>
<body>
  <header>
    <h1>BucketSeat · Visual Feedback Contact Sheet</h1>
    <div class="meta">${branch} @ ${sha} · ${new Date().toISOString()}</div>
  </header>
  <main class="grid">
    ${shots
      .map(
        (s) => `    <figure>
      <a href="./${s.file}" target="_blank" rel="noreferrer"><img src="./${s.file}" alt="${s.title}" /></a>
      <figcaption><strong>${s.title}</strong><span>${s.meta}</span></figcaption>
    </figure>`,
      )
      .join('\n')}
  </main>
</body>
</html>
`;

  const target = resolve(outDir, 'contact-sheet.html');
  writeFileSync(target, html, 'utf8');
  console.log(`✓ Generated visual contact sheet: ${target}`);
}

const started = Date.now();
if (!FAST) {
  run('npm run design2code:check', 'Design2Code token parity');
  run('npm run typecheck', 'TypeScript typecheck');
  run('npm test', 'Vitest unit & static guardrails');
  run('npm run build', 'Production build');
  run('npm run build-storybook', 'Storybook static build');
  run('npm run test:e2e', 'Playwright E2E + Storybook + Guardrails');
} else {
  run('npm run typecheck', 'TypeScript typecheck (fast)');
  run('npm run build', 'Production build (fast)');
  run('npm run test:guardrails', 'Playwright guardrails (fast)');
}

console.log('\n▶ Starting vite preview for 7-shot visual capture...');
const preview = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
  stdio: 'ignore',
  env: process.env,
});

try {
  await waitForServer(PREVIEW_URL);
  run(`node scripts/capture-pr-screenshots.mjs ${OUT_DIR}`, 'Capture 7 multi-device & Meta VR Glasses screenshots');
  run('node scripts/screenshot.mjs', 'Capture Projects-card screenshot');
  writeContactSheet(OUT_DIR);
} finally {
  preview.kill('SIGTERM');
}

console.log(`\n✅ Visual feedback loop complete in ${((Date.now() - started) / 1000).toFixed(1)}s`);
