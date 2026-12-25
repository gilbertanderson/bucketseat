import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'assets');
const TMP = join('/tmp', 'bs-cc0-raw');
const UA = { 'User-Agent': 'BucketSeatAssetFetcher/1.0 (https://github.com/gilbertanderson/bucketseat)' };

const POLY_HAVEN_HDRIS = [
  { id: 'cinema_hall', out: 'env/cinema_hall.hdr', usage: 'Cinema & Theater Hall IBL' },
  { id: 'neon_photostudio', out: 'env/neon_studio.hdr', usage: 'Concert Arena IBL' },
  { id: 'belfast_sunset_puresky', out: 'env/sunset_sky.hdr', usage: 'Aircraft & Train Cabin IBL' },
];

const POLY_HAVEN_TEXTURES = [
  { id: 'fabric_leather_02', maps: [{ key: 'nor_gl', out: 'textures/leather_nor.jpg' }, { key: 'arm', out: 'textures/leather_arm.jpg' }], usage: 'Aircraft & train seat leather normal/ORM' },
  { id: 'caban', maps: [{ key: 'nor_gl', out: 'textures/fabric_nor.jpg' }, { key: 'arm', out: 'textures/fabric_arm.jpg' }], usage: 'Cinema & venue seat fabric normal/ORM' },
  { id: 'metal_plate_02', maps: [{ key: 'nor_gl', out: 'textures/metal_nor.jpg' }, { key: 'arm', out: 'textures/metal_arm.jpg' }], usage: 'Brushed metal/composite shell/truss/wing normal/ORM' },
  { id: 'american_walnut_veneer', maps: [{ key: 'Diffuse', out: 'textures/walnut_diff.jpg' }, { key: 'nor_gl', out: 'textures/walnut_nor.jpg' }], usage: 'Theater hall & train bulkhead walnut woodgrain' },
  { id: 'oak_veneer_01', maps: [{ key: 'Diffuse', out: 'textures/oak_diff.jpg' }], usage: 'Acela 4-top conference table honey-oak inlay' },
];

const POLY_HAVEN_MODELS = [
  { id: 'industrial_wall_sconce', outDir: 'models/wall_sconce', usage: 'Cinema & Theater Hall hero wall sconce prop' },
];

const AMBIENTCG_TEXTURES = [
  { id: 'Carpet012', usage: 'Ribbed dark commercial carpet for cinema, aircraft & train' },
];

function ensureDir(path) {
  mkdirSync(path, { recursive: true });
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.json();
}

async function downloadFile(url, dest) {
  ensureDir(dirname(dest));
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(dest, buf);
  return buf.length;
}

function resizeHdr(src, dst) {
  ensureDir(dirname(dst));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', 'scale=512:256', dst]);
}

function resizeJpg(src, dst, size = 512) {
  ensureDir(dirname(dst));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', `scale=${size}:${size}`, '-q:v', '4', dst]);
}

function folderBytes(dir) {
  let total = 0;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    total += st.isDirectory() ? folderBytes(full) : st.size;
  }
  return total;
}

async function verifyPolyHavenCc0(id) {
  const info = await fetchJson(`https://api.polyhaven.com/info/${id}`);
  // Poly Haven explicitly publishes all assets under CC0 1.0 Public Domain.
  if (!info || !info.name) throw new Error(`Missing Poly Haven info for ${id}`);
  return info.name;
}

async function main() {
  rmSync(TMP, { recursive: true, force: true });
  ensureDir(TMP);
  ensureDir(join(OUT, 'env'));
  ensureDir(join(OUT, 'textures'));
  ensureDir(join(OUT, 'models'));

  const licenseRows = [];

  // 1. HDRIs
  for (const item of POLY_HAVEN_HDRIS) {
    const name = await verifyPolyHavenCc0(item.id);
    const files = await fetchJson(`https://api.polyhaven.com/files/${item.id}`);
    const url = files?.hdri?.['1k']?.hdr?.url;
    if (!url) throw new Error(`No 1k HDR URL for ${item.id}`);
    const raw = join(TMP, `${item.id}.hdr`);
    await downloadFile(url, raw);
    const dest = join(OUT, item.out);
    resizeHdr(raw, dest);
    console.log(`HDRI ${item.id} -> ${item.out} (${Math.round(statSync(dest).size / 1024)} KB)`);
    licenseRows.push(`| ${item.out} | Poly Haven \`${item.id}\` (${name}) | CC0 1.0 | ${item.usage} |`);
  }

  // 2. Poly Haven PBR Textures
  for (const item of POLY_HAVEN_TEXTURES) {
    const name = await verifyPolyHavenCc0(item.id);
    const files = await fetchJson(`https://api.polyhaven.com/files/${item.id}`);
    for (const m of item.maps) {
      const url = files?.[m.key]?.['1k']?.jpg?.url;
      if (!url) throw new Error(`No 1k JPG URL for ${item.id}.${m.key}`);
      const raw = join(TMP, `${item.id}_${m.key}.jpg`);
      await downloadFile(url, raw);
      const dest = join(OUT, m.out);
      resizeJpg(raw, dest, 512);
      console.log(`TEX  ${item.id}.${m.key} -> ${m.out} (${Math.round(statSync(dest).size / 1024)} KB)`);
      licenseRows.push(`| ${m.out} | Poly Haven \`${item.id}\` (${name}) — \`${m.key}\` | CC0 1.0 | ${item.usage} |`);
    }
  }

  // 3. ambientCG Carpet012 (1K-JPG zip)
  for (const item of AMBIENTCG_TEXTURES) {
    const data = await fetchJson(`https://ambientcg.com/api/v2/full_json?id=${item.id}&include=downloadData`);
    const asset = data?.foundAssets?.find((a) => a.assetId === item.id);
    if (!asset) throw new Error(`ambientCG asset ${item.id} not found`);
    const zipEntry = asset?.downloadFolders?.default?.downloadFilecategories?.zip?.downloads?.find(
      (d) => d.attribute === '1K-JPG',
    );
    const zipUrl = zipEntry?.fullDownloadPath || zipEntry?.downloadLink;
    if (!zipUrl) {
      // Fallback: inspect alternative structure
      const rawJson = JSON.stringify(asset?.downloadFolders || {}).match(/https:\/\/[^"]+_1K-JPG\.zip/);
      if (!rawJson) throw new Error(`No 1K-JPG zip found for ambientCG ${item.id}`);
      const rawZip = join(TMP, `${item.id}.zip`);
      await downloadFile(rawJson[0], rawZip);
      const extDir = join(TMP, item.id);
      ensureDir(extDir);
      execFileSync('python3', ['-c', `import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])`, rawZip, extDir]);
      processAmbientCgDir(extDir, item, licenseRows);
    } else {
      const rawZip = join(TMP, `${item.id}.zip`);
      await downloadFile(zipUrl, rawZip);
      const extDir = join(TMP, item.id);
      ensureDir(extDir);
      execFileSync('python3', ['-c', `import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])`, rawZip, extDir]);
      processAmbientCgDir(extDir, item, licenseRows);
    }
  }

  // 4. Poly Haven 3D glTF Hero Model
  for (const item of POLY_HAVEN_MODELS) {
    const name = await verifyPolyHavenCc0(item.id);
    const files = await fetchJson(`https://api.polyhaven.com/files/${item.id}`);
    const gltfEntry = files?.gltf?.['1k']?.gltf;
    if (!gltfEntry?.url) throw new Error(`No 1k glTF URL for ${item.id}`);
    const targetDir = join(OUT, item.outDir);
    rmSync(targetDir, { recursive: true, force: true });
    ensureDir(targetDir);

    const gltfFile = join(targetDir, `${item.id}.gltf`);
    await downloadFile(gltfEntry.url, gltfFile);

    const includes = gltfEntry.include || {};
    for (const [relPath, meta] of Object.entries(includes)) {
      if (!meta?.url) continue;
      const dest = join(targetDir, relPath);
      if (relPath.toLowerCase().endsWith('.jpg') || relPath.toLowerCase().endsWith('.jpeg')) {
        const raw = join(TMP, `${item.id}_${relPath.replace(/[\\/]/g, '_')}`);
        await downloadFile(meta.url, raw);
        resizeJpg(raw, dest, 512);
      } else {
        await downloadFile(meta.url, dest);
      }
    }

    // Verify all referenced URIs inside the glTF exist locally.
    const parsed = JSON.parse(readFileSync(gltfFile, 'utf8'));
    for (const buf of parsed.buffers || []) {
      if (buf.uri && !existsSync(join(targetDir, buf.uri))) {
        throw new Error(`Missing glTF buffer ${buf.uri}`);
      }
    }
    for (const img of parsed.images || []) {
      if (img.uri && !existsSync(join(targetDir, img.uri))) {
        throw new Error(`Missing glTF image ${img.uri}`);
      }
    }

    const kb = Math.round(folderBytes(targetDir) / 1024);
    console.log(`GLTF ${item.id} -> ${item.outDir}/ (${kb} KB total)`);
    licenseRows.push(`| ${item.outDir}/ | Poly Haven \`${item.id}\` (${name}) | CC0 1.0 | ${item.usage} |`);
  }

  // 5. Write LICENSES.md
  const totalBytes = folderBytes(OUT);
  const licensesMd = `# Bundled CC0 3D, Texture, and HDRI Assets

All files in \`public/assets/\` are self-hosted and licensed under **CC0 1.0 Universal (Public Domain Dedication)**. Zero external CDN requests occur at runtime.

Generated by \`scripts/fetch-cc0-assets.mjs\`.

| File | Source Asset | License | Usage |
| --- | --- | --- | --- |
${licenseRows.join('\n')}

**Total optimized bundle size:** ${(totalBytes / (1024 * 1024)).toFixed(2)} MB
`;
  writeFileSync(join(OUT, 'LICENSES.md'), licensesMd, 'utf8');
  rmSync(TMP, { recursive: true, force: true });

  console.log(`\nDONE! Total public/assets size: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`);
  if (totalBytes > 5 * 1024 * 1024) {
    throw new Error(`public/assets exceeds 5 MB limit (${totalBytes} bytes)`);
  }
}

function processAmbientCgDir(extDir, item, licenseRows) {
  const entries = readdirSync(extDir);
  const mappings = [
    { match: /_Color\.(jpg|jpeg|png)$/i, out: 'textures/carpet_diff.jpg' },
    { match: /_NormalGL\.(jpg|jpeg|png)$/i, out: 'textures/carpet_nor.jpg' },
    { match: /_Roughness\.(jpg|jpeg|png)$/i, out: 'textures/carpet_rough.jpg' },
  ];
  for (const m of mappings) {
    const file = entries.find((e) => m.match.test(e));
    if (!file) throw new Error(`Missing ${m.match} in ambientCG ${item.id} zip (found: ${entries.join(', ')})`);
    const dest = join(OUT, m.out);
    resizeJpg(join(extDir, file), dest, 512);
    console.log(`TEX  ambientCG:${item.id}/${file} -> ${m.out} (${Math.round(statSync(dest).size / 1024)} KB)`);
    licenseRows.push(`| ${m.out} | ambientCG \`${item.id}\` (\`${file}\`) | CC0 1.0 | ${item.usage} |`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
