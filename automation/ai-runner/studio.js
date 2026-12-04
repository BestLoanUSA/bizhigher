#!/usr/bin/env node
/**
 * studio.js — 편집표(EDL) 한 장으로 숏폼 광고를 렌더한다 (Remotion 컴포지션 "Studio", automation/video/src/Studio.tsx)
 *
 *   node automation/ai-runner/studio.js render --edl edl.json --out ad.mp4
 *
 * 편집표(시간은 초, 파일 경로는 편집표 파일 기준 상대 경로):
 *   { accent, ink, total, width?, height?,          — 기본 1080×1920. 가로 배너는 1920×1080 (rect 도 16:9 로)
 *     shots:  [{ src, at, dur, video?, rect:[x,y,w,h], rectTo?, size:[w,h], caption?, pos?, capSize?, flash?, dim?, rate?, startFrom? }],
 *       — 사진 컷은 rect(원본 픽셀, 9:16) → rectTo 로 카메라가 움직인다. caption 의 *별표* 는 강조색
 *     ticks:  [{ at, n, label }], counterLabel, counterEnd:{ at, until, text, sub }   — 숫자 카운터(선택)
 *     sounds: [{ src, at, volume?, rate? }]                                         — 내레이션·효과음
 *     music:  { src, volume, duckTo, duck:[[시작,끝],…] }                           — 내레이션 구간은 음악을 낮춘다
 *     end:    { at, logo?, name, tagline?, lines:[전화, 주소…], cta?, bg?, fg?, btn?, btnFg? } }
 * 지어내지 않는다: 브랜드·숫자·기간은 고객 사이트·질문지에 있는 값만. 가격표·사람 얼굴은 rect 로 피해 자른다.
 */
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const VIDEO_DIR = path.join(__dirname, '../video');
const args = process.argv.slice(2); const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
function chromeBin() { const c = [process.env.REMOTION_CHROME, process.env.PLAYWRIGHT_CHROMIUM].filter(Boolean); try { for (const d of fs.readdirSync('/opt/pw-browsers')) if (/^chromium-\d+$/.test(d)) c.push(`/opt/pw-browsers/${d}/chrome-linux/chrome`); } catch {} return c.find((b) => fs.existsSync(b)) || ''; }
async function ensureFont() {
  const f = path.join(VIDEO_DIR, 'public/NotoSansKR.ttf'); if (fs.existsSync(f) && fs.statSync(f).size > 1e6) return 'NotoSansKR.ttf';
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); const r = await fetch('https://raw.githubusercontent.com/notofonts/noto-cjk/main/Sans/Variable/TTF/Subset/NotoSansKR-VF.ttf'); if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); if (b.length > 1e6) { fs.writeFileSync(f, b); return 'NotoSansKR.ttf'; } } } catch {}
  return '';
}
async function render() {
  const edlFile = path.resolve(opt('edl', 'edl.json')); const out = path.resolve(opt('out', 'ad.mp4')); const base = path.dirname(edlFile);
  const p = JSON.parse(fs.readFileSync(edlFile, 'utf8'));
  if (!fs.existsSync(path.join(VIDEO_DIR, 'node_modules/remotion'))) execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: VIDEO_DIR, stdio: ['ignore', 'ignore', 'inherit'] });
  const run = '_run-' + Date.now().toString(36); const dir = path.join(VIDEO_DIR, 'public', run); fs.mkdirSync(dir, { recursive: true });
  try {
    const seen = {}; let n = 0;
    const put = (src) => { if (!src) return src; if (seen[src]) return seen[src]; const abs = path.resolve(base, src); if (!fs.existsSync(abs)) throw new Error('재료 파일 없음: ' + src); const name = (n++) + path.extname(abs); fs.copyFileSync(abs, path.join(dir, name)); return (seen[src] = run + '/' + name); };
    for (const s of p.shots || []) s.src = put(s.src);
    for (const a of p.sounds || []) a.src = put(a.src);
    if (p.music) p.music.src = put(p.music.src);
    if (p.end && p.end.logo) p.end.logo = put(p.end.logo);
    p.font = await ensureFont();
    const propsFile = path.join(dir, 'props.json'); fs.writeFileSync(propsFile, JSON.stringify(p));
    const argv = ['render', 'src/index.ts', 'Studio', out, '--props=' + propsFile, '--codec=h264', '--crf=' + opt('crf', '18'), '--concurrency=' + opt('concurrency', '2'), '--log=error'];
    const chrome = chromeBin(); if (chrome) argv.push('--browser-executable=' + chrome, '--chrome-mode=chrome-for-testing');
    execFileSync(path.join(VIDEO_DIR, 'node_modules/.bin/remotion'), argv, { cwd: VIDEO_DIR, stdio: ['ignore', 'ignore', 'inherit'], timeout: 20 * 60 * 1000 });
    console.log(JSON.stringify({ out, seconds: p.total, shots: (p.shots || []).length, sounds: (p.sounds || []).length, bytes: fs.statSync(out).size }));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
if (args[0] === 'render') render().catch((e) => { console.error(e.message || e); process.exit(1); });
else { console.error('사용법: studio.js render --edl edl.json --out ad.mp4'); process.exit(1); }
