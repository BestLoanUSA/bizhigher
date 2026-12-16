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
 *
 * 대본에서 바로 만들기 (2026-12-09) — 루틴이 쓰는 경로. 편집표를 손으로 쓰지 않는다:
 *   node automation/ai-runner/studio.js formats                                   # 스토리 포맷 목록(장면 순서·재료·주의)
 *   node automation/ai-runner/studio.js brief --script scripts.json --out brief.md # 고객이 읽는 기획안(sv-1)
 *   node automation/ai-runner/studio.js build --script scripts.json --pick A --out a.mp4   # 내레이션·음악·효과음 생성 → 말 길이에 맞춘 편집표 → 렌더(sv-2)
 * 대본(scripts.json = 대본 배열, 파일 경로는 대본 파일 기준):
 *   { key:"A", format:"mistakes3", title, lang:"ko|en", accent, ink, rate?(말 빠르기 1~1.3, 기본 1.15), width?, height?,
 *     music:"음악 분위기를 영어 한 줄로"(만든다) | {file:"a.mp3"},
 *     beats:[{ vo:"내레이션 한 줄", caption:"자막 | 줄바꿈 *강조*" | captions:[…최대 3 — 한 줄 말에 컷 여러 개],
 *              photo | photos:[…] | clip:"a.mp4", focus:[가로 0~1, 세로 0~1](볼 곳), zoom:"in|out|none",
 *              badge, tone:"bad|good", sub, stamp:{text, sub?, label?}, pos:"top|mid|bottom", dur?(말 없는 컷 길이) }],
 *     end:{ vo?, name, tagline?, lines:[전화, 주소], cta?, logo?, bg?, fg?, btn?, btnFg? } }
 *   첫 beat 가 훅(가운데 큰 자막·어둡게). 비용(추정): 내레이션 줄당 몇 센트 + 음악 1곡 + 음성 확인 → 편당 $0.5 안팎, 렌더 2~3분.
 *   출력 warnings = 음성 인식이 대본과 다르게 들은 줄(발음 뭉개짐 후보) — 결과물 self-check 에 그대로 적는다.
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
/* ---------- 대본 → 편집표 (build) ---------- */
const FAL = 'https://fal.run/';
const sh = (cmd, a) => execFileSync(cmd, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const hash = (s) => require('crypto').createHash('md5').update(s).digest('hex').slice(0, 10);
const durOf = (f) => Number(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]));
const sizeOf = (f) => sh('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', f]).split('x').map(Number);
async function fal(model, body) {
  if (!process.env.FAL_KEY) throw new Error('FAL_KEY 가 없습니다');
  for (let i = 0; ; i++) {
    const r = await fetch(FAL + model, { method: 'POST', headers: { Authorization: 'Key ' + process.env.FAL_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    if (i >= 3 || !/concurrent|rate|timeout|temporar/i.test(JSON.stringify(j))) throw new Error(model + ' ' + r.status + ' ' + JSON.stringify(j).slice(0, 160));
    await new Promise((s) => setTimeout(s, 4000 * (i + 1)));
  }
}
async function save(url, file) { fs.writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer())); }
async function pool(items, n, fn) { const q = items.slice(); await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }
const plain = (s) => String(s || '').replace(/[*|]/g, ' ').replace(/\s+/g, ' ').trim();
const letters = (s) => String(s || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
function similar(a, b) { // 글자 2-gram 겹침(0~1) — 내레이션이 대본대로 들리는지 거친 확인
  a = letters(a); b = letters(b); if (!a || !b) return 0; const g = (s) => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const A = g(a), B = g(b); let hit = 0; for (const [k, v] of A) hit += Math.min(v, B.get(k) || 0); return (2 * hit) / (Math.max(1, a.length - 1) + Math.max(1, b.length - 1));
}
/** 사진에서 화면 비율(W:H)에 맞는 잘라내기 사각형 두 개(시작 → 끝). focus = 볼 곳(0~1), zoom in|out|none */
function rects(w, h, W, H, focus, zoom) {
  const ar = W / H; const full = w / h > ar ? [h * ar, h] : [w, w / ar];
  const [fx, fy] = focus || [0.5, 0.45];
  const box = (k) => { const cw = full[0] * k, ch = full[1] * k; const x = Math.max(0, Math.min(w - cw, w * fx - cw / 2)), y = Math.max(0, Math.min(h - ch, h * fy - ch / 2)); return [x, y, cw, ch].map((v) => Math.round(v * 100) / 100); };
  const wide = box(1), tight = box(0.8);
  return zoom === 'none' ? [wide, wide] : zoom === 'out' ? [tight, wide] : [wide, tight];
}
/**
 * 대본(script.json) → 내레이션·음악·효과음을 만들고 컷 길이를 말 길이에 맞춘 편집표(edl.json) → 렌더.
 * 대본 형식은 이 파일 머리말 "대본" 참고. 만든 소리는 --work 폴더에 남아 다시 돌리면 재사용한다(같은 문장은 다시 만들지 않는다).
 */
async function build() {
  const file = path.resolve(opt('script', 'script.json')); const base = path.dirname(file);
  let s = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(s)) { const k = opt('pick'); s = s.find((x) => String(x.key) === String(k)) || (k ? null : s[0]); if (!s) throw new Error('--pick ' + k + ' 인 대본이 없습니다'); }
  const work = path.resolve(opt('work', path.join(base, 'studio-' + (s.key || 'a')))); fs.mkdirSync(path.join(work, 'vo'), { recursive: true });
  const rel = (abs) => path.relative(work, abs); const src = (p) => { const abs = path.resolve(base, p); if (!fs.existsSync(abs)) throw new Error('재료 파일 없음: ' + p); return abs; };
  const W = Number(s.width) || 1080, H = Number(s.height) || 1920; const lang = s.lang === 'en' ? 'en' : 'ko'; const rate = Math.max(1, Math.min(1.3, Number(s.rate) || 1.15));
  const beats = (s.beats || []).filter(Boolean); if (beats.length < 2) throw new Error('beats 가 2개 이상 필요합니다'); if (!s.end || !s.end.name) throw new Error('end.name(가게 이름)이 필요합니다');
  // 1) 내레이션 — 줄마다 따로(말 길이로 컷 길이를 정한다)
  const lines = [...beats, s.end].filter((b) => b.vo); const warn = [];
  await pool(lines, 3, async (b) => {
    const f = path.join(work, 'vo', hash(lang + '|' + (s.voice || '') + '|' + b.vo) + '.mp3');
    if (!fs.existsSync(f)) { const j = await fal('fal-ai/elevenlabs/tts/eleven-v3', { text: b.vo, language_code: lang, ...(s.voice ? { voice: s.voice } : {}) }); if (!j.audio || !j.audio.url) throw new Error('내레이션 실패: ' + b.vo.slice(0, 30)); await save(j.audio.url, f); }
    b._vo = f; b._len = durOf(f) / rate;
  });
  if (!args.includes('--no-check')) await pool(lines, 3, async (b) => { // 대본대로 들리는지(음성 인식으로 간접 확인 — 사람 귀를 대신하지는 못한다)
    try { const j = await fal('fal-ai/whisper', { audio_url: 'data:audio/mpeg;base64,' + fs.readFileSync(b._vo).toString('base64'), task: 'transcribe', language: lang, chunk_level: 'segment' }); const heard = j.text || (j.chunks || []).map((c) => c.text).join(' '); const sim = similar(b.vo, heard); if (sim < 0.72) warn.push({ line: b.vo, heard: heard.trim(), match: Math.round(sim * 100) / 100 }); }
    catch (e) { warn.push({ line: b.vo, heard: '(확인 실패: ' + String(e.message).slice(0, 60) + ')', match: null }); }
  });
  // 2) 컷 배치
  const sfx = (n) => rel(path.join(VIDEO_DIR, 'sfx', n + '.wav')); const GAP = 0.25, LEAD = 0.12;
  const shots = [], sounds = [], duck = []; let t = 0;
  beats.forEach((b, bi) => {
    const len = Math.max(b.vo ? b._len + GAP : 0, Number(b.dur) || 0) || 2;
    const caps = (b.captions && b.captions.length ? b.captions : [b.caption || '']).slice(0, 3); const media = (b.photos && b.photos.length ? b.photos : [b.clip || b.photo]).filter(Boolean);
    if (!media.length) throw new Error(`beats[${bi}] 에 photo·photos·clip 중 하나가 필요합니다`);
    const n = Math.max(caps.length, b.clip ? 1 : media.length > 1 ? Math.min(media.length, 3) : 1); const wts = Array.from({ length: n }, (_, i) => Math.max(4, plain(caps[Math.min(i, caps.length - 1)]).length)); const sum = wts.reduce((a, c) => a + c, 0);
    let at = t;
    for (let i = 0; i < n; i++) {
      const dur = (len * wts[i]) / sum; const m = src(media[Math.min(i, media.length - 1)]); const isVid = !!b.clip || /\.(mp4|mov|webm)$/i.test(m);
      const shot = { src: rel(m), at: +at.toFixed(3), dur: +dur.toFixed(3), caption: caps[Math.min(i, caps.length - 1)] || undefined, pos: b.pos || (bi === 0 ? 'mid' : undefined), capSize: b.capSize || (bi === 0 ? 116 : 104), flash: bi > 0 || i > 0 || undefined, dim: b.dim != null ? b.dim : bi === 0 ? 0.45 : undefined, badge: b.badge, tone: b.tone, sub: i === n - 1 ? b.sub : undefined };
      if (isVid) shot.video = true; else { const [w, h] = sizeOf(m); const [r0, r1] = rects(w, h, W, H, (b.focuses && b.focuses[i]) || b.focus, b.zoom || ((bi + i) % 2 ? 'out' : 'in')); shot.rect = r0; shot.rectTo = r1; shot.size = [w, h]; }
      if (b.stamp && i === n - 1) shot.stamp = { at: +Math.min(dur * 0.45, 1.2).toFixed(2), ...b.stamp };
      Object.keys(shot).forEach((k) => shot[k] === undefined && delete shot[k]); shots.push(shot); at += dur;
    }
    if (b.vo) { sounds.push({ src: rel(b._vo), at: +(t + LEAD).toFixed(3), rate }); duck.push([+(t + LEAD).toFixed(3), +(t + LEAD + b._len).toFixed(3)]); }
    if (bi === 0) sounds.push({ src: sfx('impact'), at: 0, volume: 0.5 });
    else sounds.push({ src: sfx(b.tone === 'bad' ? 'buzz' : b.tone === 'good' ? 'ding' : 'whoosh'), at: +Math.max(0, t - 0.05).toFixed(3), volume: b.tone ? 0.45 : 0.3 });
    if (b.stamp) sounds.push({ src: sfx('stamp'), at: +(t + len - (len * wts[n - 1]) / sum + Math.min(((len * wts[n - 1]) / sum) * 0.45, 1.2)).toFixed(3), volume: 0.6 });
    t += len;
  });
  // 3) 엔드카드
  const e = s.end; const endLen = Math.max(3.2, e.vo ? e._len + 0.9 : 0); const endAt = +t.toFixed(3);
  if (e.vo) { sounds.push({ src: rel(e._vo), at: +(t + 0.3).toFixed(3), rate }); duck.push([+(t + 0.3).toFixed(3), +(t + 0.3 + e._len).toFixed(3)]); }
  sounds.push({ src: sfx('whoosh'), at: +Math.max(0, t - 0.1).toFixed(3), volume: 0.35 });
  const total = +(t + endLen).toFixed(2);
  // 4) 음악 — 글이면 만들고(길이에 맞춰), 파일이면 그대로
  let music; const mu = s.music;
  if (mu && typeof mu === 'object' && mu.file) music = src(mu.file);
  else if (typeof mu === 'string' && mu.trim() && !args.includes('--no-music')) {
    const f = path.join(work, 'music-' + hash(mu + '|' + Math.ceil(total / 5)) + '.mp3');
    if (!fs.existsSync(f)) { try { const ms = Math.ceil(total + 3) * 1000; const j = await fal('fal-ai/elevenlabs/music', { prompt: mu + ', instrumental, no vocals', music_length_ms: ms }); const u = (j.audio && j.audio.url) || (j.audio_file && j.audio_file.url) || j.audio_url; if (u) await save(u, f); } catch (er) { warn.push({ line: '(음악)', heard: String(er.message).slice(0, 80), match: null }); } }
    if (fs.existsSync(f)) music = f;
  }
  const edl = { accent: s.accent || '#0A4DF5', ink: s.ink || '#14202b', total, width: W, height: H, shots, sounds,
    ...(music ? { music: { src: rel(music), volume: 0.42, duckTo: 0.14, duck } } : {}),
    end: { at: endAt, name: e.name, tagline: e.tagline, lines: e.lines || [], cta: e.cta, bg: e.bg, fg: e.fg, btn: e.btn, btnFg: e.btnFg, ...(e.logo ? { logo: rel(src(e.logo)) } : {}) } };
  const edlFile = path.join(work, 'edl.json'); fs.writeFileSync(edlFile, JSON.stringify(edl, null, 1));
  const out = path.resolve(opt('out', path.join(work, (s.key || 'a') + '.mp4')));
  const info = { key: s.key, format: s.format, title: s.title, edl: edlFile, seconds: total, shots: shots.length, narration: lines.length, music: !!music, warnings: warn };
  if (args.includes('--no-render')) { console.log(JSON.stringify(info, null, 1)); return; }
  process.argv.push('--edl', edlFile); args.push('--edl', edlFile, '--out', out);
  await render(); console.log(JSON.stringify({ ...info, out }, null, 1));
}

/* ---------- 스토리 포맷 목록·기획안 ---------- */
const FORMATS = [
  { key: 'strengths', n: 1, name: '강점 나열', need: '사진 5장+', beats: '질문 훅 → 강점마다 한 컷(badge "01"~"06", caption + sub) → 엔드카드', note: '강점은 사이트·질문지에 있는 것만' },
  { key: 'mistakes3', n: 7, name: '흔한 실수 3가지', need: '사진 3장+ · 업종 지식', beats: '"이 3가지 모르면 손해" 훅 → [실수 n(tone bad, badge "실수 n") → 해결(tone good, badge "해결")] × 3 → 엔드카드', note: '업계에서 통하는 사실만, 수치 보장 없이' },
  { key: 'symptom', n: 13, name: '증상 → 처방 (서비스·메뉴 소개)', need: '서비스·메뉴 목록 + 사진 또는 상황 이미지', beats: '"하나라도 해당되면" 훅 → [증상 한 줄(pos top, badge "증상 n") + stamp(서비스 이름·한 줄)] × 4~6 → 반전 한 줄 → 엔드카드', note: '공감하는 선에서. 병원·치과는 질환을 증상으로 쓰지 않는다' },
  { key: 'count', n: 2, name: '숫자로 보여주기', need: '종류가 많은 진열·메뉴 사진 4장+', beats: '숫자 훅 → 진열 확대 컷 연속(짧게, 컷마다 종류 이름) → 큰 숫자 한 줄 → 엔드카드', note: '숫자는 사이트·질문지 값만' },
  { key: 'qa', n: 9, name: '손님이 자주 묻는 질문', need: '사진 3장+ · 자주 받는 질문', beats: '"제일 많이 듣는 질문" 훅 → [질문(badge "Q") → 답(tone good, badge "A")] × 3 → 엔드카드', note: '답은 질문지·사이트 FAQ 에 있는 것만' },
  { key: 'offer', n: 10, name: '이번 달 소식·혜택', need: '사진 3장+ · 혜택과 종료일', beats: '혜택 한 줄 훅 → 무엇을·누구에게·언제까지 3컷 → 엔드카드(cta 에 기간)', note: '혜택·기간은 고객이 준 것만. 없으면 이 포맷을 쓰지 않는다' },
];
function formats() { console.log(FORMATS.map((f) => `${f.key} (#${f.n}) ${f.name}\n  재료: ${f.need}\n  장면: ${f.beats}\n  주의: ${f.note}`).join('\n\n')); }
/** 대본 묶음(scripts.json 배열) → 고객이 읽는 기획안(마크다운) + 선택지 없이 승인만 받는다 */
function brief() {
  const list = [].concat(JSON.parse(fs.readFileSync(path.resolve(opt('script', 'scripts.json')), 'utf8')));
  const md = ['이번 달 숏폼 기획안입니다. 아래 이야기 흐름대로 영상을 만듭니다 — 고치고 싶은 문장이 있으면 [수정 요청]에 적어 주세요.', ''];
  list.forEach((s, i) => {
    const f = FORMATS.find((x) => x.key === s.format); const sec = Math.round((s.beats || []).concat(s.end || {}).reduce((a, b) => a + (b.vo ? plain(b.vo).length / (s.lang === 'en' ? 15 : 6.2) + 0.3 : Number(b.dur) || 2), 0));
    md.push(`## ${i + 1}편 — ${s.title || ''}`, `형식: ${f ? f.name : s.format} · 약 ${sec}초 · ${s.lang === 'en' ? '영어' : '한국어'} 내레이션`, '');
    (s.beats || []).forEach((b, k) => md.push(`${k + 1}. ${b.badge ? '[' + b.badge + '] ' : ''}${b.vo ? '“' + b.vo + '”' : plain(b.caption || (b.captions || []).join(' '))}${b.stamp ? ' → **' + b.stamp.text + '**' : ''}`));
    if (s.end) md.push(`${(s.beats || []).length + 1}. 마무리: ${s.end.vo ? '“' + s.end.vo + '” ' : ''}${[s.end.name, s.end.tagline, ...(s.end.lines || [])].filter(Boolean).join(' · ')}`, '');
  });
  const out = opt('out'); if (out) fs.writeFileSync(path.resolve(out), md.join('\n')); console.log(md.join('\n'));
}
const CMD = { render, build, formats: async () => formats(), brief: async () => brief() };
if (CMD[args[0]]) CMD[args[0]]().catch((e) => { console.error(e.message || e); process.exit(1); });
else { console.error('사용법: studio.js formats | brief --script scripts.json [--out brief.md] | build --script scripts.json [--pick A] [--work dir] [--out a.mp4] [--no-render] [--no-check] [--no-music] | render --edl edl.json --out ad.mp4'); process.exit(1); }
