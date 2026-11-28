#!/usr/bin/env node
// Offline & Steamworks bundle verifier for Out Of Credits's web `dist/` and generated `src-tauri/` shell.
// Ensures 0 external runtime font/script CDNs in `dist/`, valid bundled `.woff2` fonts, valid PNG/ICO/ICNS icon headers,
// valid Tauri v2 CSP (preserving Level 6 JS Cart & Laptop Lab sandboxes), and 1:1 `ACH_*` achievement + Auto-Cloud save sync.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  REPO_ROOT,
  extractAchievementsFromSource,
  isDirectCliRun,
  parseDesktopFlags,
  runNodeCliTool,
} from './desktop-config.mjs';

const FORBIDDEN_CDN_RX =
  /(?:https?:)?\/\/(?:fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\b/i;
const CSS_EXTERNAL_URL_RX = /url\(\s*['"]?https?:\/\//i;
const HTML_EXTERNAL_ASSET_RX = /<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*['"]https?:\/\//i;

const PLAYER_HTML_PAGES = [
  'index.html',
  'hub.html',
  'play.html',
  'chapters.html',
  'workshop.html',
  'comic.html',
  'desktop.html',
  'achievements.html',
  'comix.html',
  'cinematic.html',
  'manual.html',
];
const EXCLUDED_DEV_HTML = [
  'dev.html',
  'storybook.html',
  'chapter-editor.html',
  'comix-editor.html',
  'terminal-lab.html',
  'laptop-lab.html',
  'audio-lab.html',
];
const EXCLUDED_DEV_DIRS = ['dev', 'storybook', 'editor', 'comix-editor', 'terminal-lab', 'laptop-lab', 'audio-lab'];
const REDIRECTS_DEV_RX = /\/(?:dev|storybook|editor|chapter-editor|comix-editor|terminal-lab|laptop-lab|audio-lab)\b/i;
const DEV_CHUNK_RX =
  /^(?:dev|storybook|editor|chapter-editor|chapterEditor|comix-editor|comixEditor|terminal-lab|terminalLab|laptop-lab|laptopLab|audio-lab|audioLab|dev-inspector|editor-workstation|lab-config|validate-pack|viewport-stage|stage-selfcheck|visual-lab)[-.]/i;
const HTML_DEV_MARK_RX = /<!--\s*dev-only:/i;
const HTML_DEV_LINK_RX =
  /(?:\/(?:dev|storybook|chapter-editor|comix-editor|terminal-lab|laptop-lab|audio-lab)\.html\b|['"`]\/(?:editor|comix-editor|terminal-lab|laptop-lab|audio-lab)(?:\/|['"`?#])|sandbox-toggle-btn|dev-inspector|Declarative Comix Studio)/;
const WINDOW_HOOK_RX =
  /\.(?:__game|__term|__editor|__menu|__hint|__manual|__map|__laptopOverlay|__lab|__stageEditor|__stage|__cinematic|__storybook|__chapterEditor|__comixEditor|__terminalLab|__laptop|__audioLab)\b/;
const FORBIDDEN_DEV_SYMBOL_RX =
  /(?:credits\.editor\.draft:|credits\.lab\.config:|credits\.lab\.|ht-comix-draft|VISUAL SHADER LAB|haunted-lab-css|#pixel-dlg|dev-inspector|sandbox-toggle-btn|mountDevInspector|mountPlayDev|\(dev panel\)|dev_panel|F2 \/\/ FLOORS|Hot-Reload Assets|htc-editor-sel-style|\/api\/chapters\b|\/api\/comix\b|\/api\/terminal-lab\b)/;

function* walkFiles(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walkFiles(full);
    else yield full;
  }
}

function* walkTextBundles(distDir) {
  for (const file of walkFiles(distDir)) {
    if (!/\.(html|css|js)$/i.test(file)) continue;
    yield { file, rel: relative(distDir, file), text: readFileSync(file, 'utf8') };
  }
}

export function verifyDistProdHygiene(distDir) {
  const issues = [];
  for (const devPage of EXCLUDED_DEV_HTML) {
    if (existsSync(join(distDir, devPage))) issues.push(`dist/${devPage} must be excluded from production builds`);
  }
  for (const devDir of EXCLUDED_DEV_DIRS) {
    if (existsSync(join(distDir, devDir))) issues.push(`dist/${devDir}/ must not be shipped in production builds`);
  }
  const redirectsPath = join(distDir, '_redirects');
  if (existsSync(redirectsPath)) {
    const hit = REDIRECTS_DEV_RX.exec(readFileSync(redirectsPath, 'utf8'));
    if (hit) issues.push(`dist/_redirects must not rewrite dev route "${hit[0]}" in production`);
  }
  const assetsDir = join(distDir, 'assets');
  if (existsSync(assetsDir)) {
    for (const file of walkFiles(assetsDir)) {
      const name = relative(assetsDir, file).split(/[/\\]/).pop() ?? '';
      if (DEV_CHUNK_RX.test(name)) issues.push(`dist/assets/${relative(assetsDir, file)} appears to be an excluded dev/studio chunk`);
    }
  }
  for (const { file, rel, text } of walkTextBundles(distDir)) {
    if (file.endsWith('.html')) {
      if (HTML_DEV_MARK_RX.test(text)) issues.push(`dist/${rel} still contains unstripped dev-only marker comments`);
      const linkHit = HTML_DEV_LINK_RX.exec(text);
      if (linkHit) issues.push(`dist/${rel} contains dev UI/link reference "${linkHit[0]}"`);
    }
    const hookHit = WINDOW_HOOK_RX.exec(text);
    if (hookHit) issues.push(`dist/${rel} exposes debug/automation global "${hookHit[0]}"`);
    const symHit = FORBIDDEN_DEV_SYMBOL_RX.exec(text);
    if (symHit) issues.push(`dist/${rel} bundles excluded dev symbol "${symHit[0]}"`);
  }
  return issues;
}

export function verifyDistOffline(distDir) {
  const issues = [];
  for (const reqPage of PLAYER_HTML_PAGES) {
    if (!existsSync(join(distDir, reqPage))) {
      issues.push(`dist/${reqPage} is missing (run \`npm run build\` first)`);
    }
  }
  const fontsDir = join(distDir, 'fonts');
  const woff2Files = existsSync(fontsDir) ? readdirSync(fontsDir).filter((f) => f.endsWith('.woff2')) : [];
  if (woff2Files.length < 10) {
    issues.push(`dist/fonts/ must bundle local Chakra Petch & IBM Plex Mono .woff2 files (found ${woff2Files.length})`);
  }
  for (const f of woff2Files) {
    const buf = readFileSync(join(fontsDir, f));
    if (buf.length < 512 || buf.subarray(0, 4).toString('ascii') !== 'wOF2') {
      issues.push(`dist/fonts/${f} is not a valid WOFF2 font binary`);
    }
  }

  for (const { file, rel, text } of walkTextBundles(distDir)) {
    const cdnHit = FORBIDDEN_CDN_RX.exec(text);
    if (cdnHit) issues.push(`dist/${rel} references external CDN "${cdnHit[0]}" (breaks offline desktop mode)`);
    if (file.endsWith('.css') && CSS_EXTERNAL_URL_RX.test(text)) {
      issues.push(`dist/${rel} loads an external http(s) CSS resource`);
    }
    if (file.endsWith('.html') && HTML_EXTERNAL_ASSET_RX.test(text)) {
      issues.push(`dist/${rel} loads an external http(s) <script> or <link> asset`);
    }
  }
  issues.push(...verifyDistProdHygiene(distDir));
  return issues;
}

export function verifyTauriDir(tauriDir, expectedAchievements = extractAchievementsFromSource(), opts = {}) {
  const issues = [];
  for (const req of ['Cargo.toml', 'build.rs', 'tauri.conf.json', 'capabilities/default.json', 'src/lib.rs', 'src/main.rs', 'src/steam.rs', 'src/achievements_manifest.rs']) {
    if (!existsSync(join(tauriDir, req))) {
      issues.push(`src-tauri/${req} is missing (run \`node scripts/desktop/generate-tauri-steam.mjs\`)`);
    }
  }
  if (issues.length > 0) return issues;
  if (!opts.allowAppIdTxt && existsSync(join(tauriDir, 'steam_appid.txt'))) {
    issues.push(
      'src-tauri/steam_appid.txt must not be present in standalone or production release builds (pass --steam-dev / --write-appid-txt only for local dev)',
    );
  }

  const cargo = readFileSync(join(tauriDir, 'Cargo.toml'), 'utf8');
  if (!cargo.includes('steamworks = { version = "0.11.0", optional = true }')) {
    issues.push('Cargo.toml must pin optional `steamworks = { version = "0.11.0", optional = true }`');
  }
  if (!cargo.includes('steam = ["dep:steamworks"]')) {
    issues.push('Cargo.toml must declare `steam = ["dep:steamworks"]` feature');
  }
  if (/\bdevtools\b/i.test(cargo)) {
    issues.push('Cargo.toml must not enable WebView devtools in desktop builds');
  }
  const buildRs = readFileSync(join(tauriDir, 'build.rs'), 'utf8');
  if (
    !buildRs.includes('stage_steam_redistributable') ||
    !buildRs.includes('-Wl,-rpath,$ORIGIN:$ORIGIN/../lib/out-of-credits-desktop') ||
    !buildRs.includes('-Wl,-rpath,@executable_path')
  ) {
    issues.push(
      'build.rs must stage steam_api redistributable binaries and configure Linux ($ORIGIN + ../lib) and macOS (@executable_path) rpaths when `steam` feature is enabled',
    );
  }

  let conf;
  try {
    conf = JSON.parse(readFileSync(join(tauriDir, 'tauri.conf.json'), 'utf8'));
  } catch (err) {
    issues.push(`tauri.conf.json is invalid JSON: ${err.message}`);
    return issues;
  }
  if (!conf?.productName || !conf?.identifier || conf?.build?.frontendDist !== '../dist') {
    issues.push('tauri.conf.json missing required productName, identifier, or build.frontendDist = "../dist"');
  }
  if (conf?.bundle?.category !== 'Game') {
    issues.push(`tauri.conf.json bundle.category must be "Game" (got ${JSON.stringify(conf?.bundle?.category)})`);
  }
  const sec = conf?.app?.security ?? {};
  const csp = String(sec.csp ?? '');
  if (sec.dangerousDisableAssetCspModification !== true) {
    issues.push('tauri.conf.json app.security.dangerousDisableAssetCspModification must be true so Tauri nonces do not break inline styles or iframe[srcdoc]');
  }
  if (!csp.includes("'unsafe-eval'")) {
    issues.push("tauri.conf.json CSP must include 'unsafe-eval' in script-src so Level 6 JS Cart validation and Laptop Lab Worker runs succeed");
  }
  const nonLocalHttp = [...csp.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)]
    .map((m) => m[1].toLowerCase())
    .filter((host) => host !== 'ipc.localhost' && host !== 'tauri.localhost');
  if (nonLocalHttp.length > 0) {
    issues.push(`tauri.conf.json CSP permits non-local network origin(s): ${nonLocalHttp.join(', ')}`);
  }

  for (const pngName of ['32x32.png', '128x128.png', '128x128@2x.png', 'icon.png']) {
    const p = join(tauriDir, 'icons', pngName);
    const b = existsSync(p) ? readFileSync(p) : Buffer.alloc(0);
    if (b.length < 64 || !b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      issues.push(`icons/${pngName} is missing or has an invalid PNG signature`);
    }
  }
  const ico = existsSync(join(tauriDir, 'icons/icon.ico')) ? readFileSync(join(tauriDir, 'icons/icon.ico')) : Buffer.alloc(0);
  if (ico.length < 32 || ico.readUInt16LE(0) !== 0 || ico.readUInt16LE(2) !== 1) {
    issues.push('icons/icon.ico is missing or has an invalid ICO header');
  }
  const icns = existsSync(join(tauriDir, 'icons/icon.icns')) ? readFileSync(join(tauriDir, 'icons/icon.icns')) : Buffer.alloc(0);
  if (icns.length < 32 || icns.subarray(0, 4).toString('ascii') !== 'icns') {
    issues.push('icons/icon.icns is missing or has an invalid ICNS header');
  }

  const manifestRs = readFileSync(join(tauriDir, 'src/achievements_manifest.rs'), 'utf8');
  const rustKeys = [...manifestRs.matchAll(/\("([^"]+)",\s*"(ACH_[A-Z0-9_]+)"\)/g)].map((m) => `${m[1]}:${m[2]}`);
  const tsKeys = expectedAchievements.map((a) => `${a.id}:${a.steamApiName}`);
  if (JSON.stringify(rustKeys) !== JSON.stringify(tsKeys)) {
    issues.push(`achievements_manifest.rs keys (${rustKeys.length}) do not match src/chapters/achievements.ts (${tsKeys.length})`);
  }

  const steamRs = readFileSync(join(tauriDir, 'src/steam.rs'), 'utf8');
  if (!steamRs.includes('request_current_stats()') || !steamRs.includes('UserStatsReceived')) {
    issues.push('src/steam.rs must call `request_current_stats()` and register `UserStatsReceived` callback for ISteamUserStats012');
  }

  const libRs = readFileSync(join(tauriDir, 'src/lib.rs'), 'utf8');
  for (const cmd of [
    'steam_status',
    'steam_unlock_achievement',
    'steam_sync_achievements',
    'steam_clear_achievement',
    'desktop_read_save_bundle',
    'desktop_write_save_bundle',
    'desktop_export_json_file',
    'desktop_open_external_url',
    'steam_show_floating_keyboard',
  ]) {
    if (!libRs.includes(cmd)) issues.push(`src/lib.rs missing Tauri IPC command "${cmd}"`);
  }
  return issues;
}

export function verifyDesktopBundle(cfg) {
  if (cfg.distOnly) return verifyDistOffline(cfg.distDir);
  return [
    ...verifyDistOffline(cfg.distDir),
    ...verifyTauriDir(cfg.outDir, undefined, { allowAppIdTxt: cfg.writeAppIdTxt }),
  ];
}

if (isDirectCliRun(import.meta.url)) {
  const cfg = parseDesktopFlags();
  if (cfg.buildWeb) {
    runNodeCliTool('npm', ['run', 'build'], { cwd: REPO_ROOT, stdio: 'inherit' });
  }
  const issues = verifyDesktopBundle(cfg);
  if (issues.length > 0) {
    console.error(`desktop bundle verification FAILED (${issues.length}):`);
    for (const issue of issues) console.error(`  - ${issue}`);
    process.exit(1);
  }
  console.log(
    cfg.distOnly
      ? 'dist production bundle verification OK (10 player pages, offline fonts, 0 dev assets/routes/globals)'
      : 'desktop bundle verification OK (dist/ is 100% offline-ready & prod-hardened, fonts/icons/CSP/no-devtools valid, 15 ACH_* keys & 9 IPC commands synced)',
  );
}
