#!/usr/bin/env node
/**
 * AI 추천율 추적 — 고정 질문 세트를 매달 같은 AI 엔진에 묻고 "답에 우리 가게가 나온 비율"을 잰다 (2026-12-04)
 * 측정은 서버(functions/api/_aivis.js)가 한다 — 이 스크립트는 관리자 API 를 나눠 부르고 결과를 정리할 뿐(Node 18+, 의존성 없음).
 *
 *   node automation/ai-runner/aivis.js set --job 28 --names "New Optix|뉴옵틱스" --domain newoptix.com \
 *        --city "Garden Grove" --state CA --category 안경점 --category-en "optical shop" \
 *        --services "누진다초점 렌즈|선글라스 도수|안경테 피팅" --services-en "progressive lenses|prescription sunglasses|eyeglass fitting" \
 *        --near "Westminster|Anaheim" [--lang ko-en|ko|en] [--n 30]
 *       # 질문 세트를 한 번 고정한다(가게 이름은 질문에 넣지 않는다). 이미 있으면 바꾸지 않는다 — 바꾸면 이전 달과 비교가 끊긴다(--force 는 David 지시가 있을 때만)
 *   node automation/ai-runner/aivis.js set --job 28 --names "…" --file prompts.json     # 직접 쓴 질문 배열(["…", …] 6~40개)
 *   node automation/ai-runner/aivis.js run --job 28 [--period 2026-12] [--engine claude|openai|perplexity|gemini] [--redo]
 *       # 서버에 키가 있는 엔진 전부(또는 --engine 하나)에 세트를 3개씩 나눠 묻는다. 중간에 끊겨도 같은 명령으로 이어서 한다. 첫 완료 측정 = 기준선
 *   node automation/ai-runner/aivis.js show --job 28 [--json] [--out dir]
 *       # 추천율·기준선 대비·대신 추천된 가게·못 나온 질문·자주 인용된 출처(마크다운). --out 이면 aivis.md + aivis-report.json(리포트 kpi·checks·lines 조각)
 *   node automation/ai-runner/aivis.js baseline --job 28 --kind grid --file grid.json [--force]   # 다른 기준선(지도 순위 grid · 검색 데이터 gsc · Places 공개 값 places)
 *   node automation/ai-runner/aivis.js baselines --job 28
 *
 * 환경변수: BIZHIGHER_ADMIN_PASSWORD (필수), BIZHIGHER_ADMIN_URL (기본 https://bizhigher.com)
 * 비용(추정): Claude 웹 검색 질문당 약 $0.02~0.04 → 30개 세트 한 번에 $1 안팎. 다른 엔진은 각자 요금.
 */
const fs = require('fs');
const path = require('path');
const BASE = (process.env.BIZHIGHER_ADMIN_URL || 'https://bizhigher.com').replace(/\/$/, '');
const PW = (process.env.BIZHIGHER_ADMIN_PASSWORD || '').trim().replace(/^(["'])(.*)\1$/s, '$2');
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i > -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const has = (k) => args.includes('--' + k);

let cookie;
async function api(p, body) {
  if (!cookie) {
    if (!PW) throw new Error('BIZHIGHER_ADMIN_PASSWORD 가 없습니다');
    const r = await fetch(BASE + '/admin/login', { method: 'POST', body: new URLSearchParams({ password: PW }), redirect: 'manual' });
    cookie = (r.headers.get('set-cookie') || '').split(';')[0];
    if (!cookie.startsWith('bh_admin=')) throw new Error(`로그인 실패 (${r.status})`);
  }
  const r = await fetch(BASE + '/admin/api/' + p, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ ok: false, error: 'bad json ' + r.status }));
  if (!j.ok) throw new Error(p + ': ' + j.error);
  return j;
}
const pct = (v) => (v == null ? '–' : v + '%');

function markdown(s) {
  if (!s.set) return 'AI 추천율: 질문 세트가 아직 없습니다 — aivis.js set 먼저.';
  const L = [];
  L.push(`# AI 추천율 — 질문 ${s.set.count}개 고정 세트 v${s.set.version}`);
  L.push(`가게 이름으로 세는 말: ${s.set.names.join(' · ')}${s.set.domain ? ' · 도메인 ' + s.set.domain : ''}`);
  if (!s.last) { L.push('', '아직 측정이 없습니다 — aivis.js run.'); return L.join('\n'); }
  L.push('', `## ${s.last.period} 추천율 ${pct(s.last.rate)} (${s.last.hits}/${s.last.done})${s.last.complete ? '' : ' — 측정 중(미완료)'}`);
  if (s.baseline) L.push(`기준선 ${s.baseline.data.period}: ${pct(s.baseline.data.rate)}${s.delta != null ? ` → 지금 ${s.delta > 0 ? '+' : ''}${s.delta}%p` : ' (이번 달이 기준선)'}`);
  L.push('', '| 엔진 | 추천율 | 등장 | 질문 |', '|---|---|---|---|');
  s.last.engines.forEach((e) => L.push(`| ${e.label} | ${pct(e.rate)} | ${e.hits} | ${e.done}/${e.total} |`));
  if (s.periods.length > 1) { L.push('', '## 월별', '| 달 | 추천율 |', '|---|---|'); s.periods.forEach((p) => L.push(`| ${p.period} | ${pct(p.rate)} |`)); }
  const d = s.detail || {};
  if (d.avg_pos) L.push('', `나올 때 평균 ${d.avg_pos}번째로 추천됨 · 우리 도메인이 출처·답에 나온 질문 ${d.cited}개`);
  if (d.rivals && d.rivals.length) { L.push('', '## 대신 추천된 가게(자주 나온 순, 근사치)'); d.rivals.forEach((r) => L.push(`- ${r.name} — ${r.n}번`)); }
  if (d.sources && d.sources.length) { L.push('', '## AI 가 자주 본 출처 — 여기에 우리 가게 정보가 있어야 한다'); d.sources.forEach((r) => L.push(`- ${r.host} — ${r.n}번`)); }
  if (d.missed && d.missed.length) { L.push('', '## 우리 가게가 안 나온 질문(다음 달 콘텐츠·등록 과제)'); d.missed.forEach((q) => L.push(`- ${q}`)); }
  if (d.won && d.won.length) { L.push('', '## 나온 질문'); d.won.forEach((q) => L.push(`- ${q}`)); }
  L.push('', '> 측정 기준: 가게 이름을 넣지 않은 같은 질문을 매달 같은 엔진에 묻는다. AI 답은 물을 때마다 조금씩 달라 ±몇 %p 는 오차다. 실제 ChatGPT·Gemini 앱은 개인화로 다를 수 있다(API 답 기준 근사치).');
  return L.join('\n');
}

(async () => {
  const job = Number(opt('job'));
  if (!job) throw new Error('--job N 이 필요합니다');
  if (cmd === 'set') {
    const body = { action: 'set', names: opt('names'), domain: opt('domain', ''), force: has('force'), n: Number(opt('n', 0)) || undefined };
    if (opt('file')) body.prompts = JSON.parse(fs.readFileSync(opt('file'), 'utf8'));
    body.profile = { city: opt('city'), state: opt('state', ''), category: opt('category'), category_en: opt('category-en', ''), services: opt('services', ''), services_en: opt('services-en', ''), near: opt('near', ''), lang: opt('lang', 'ko-en') };
    const r = await api(`jobs/${job}/ai-visibility`, body);
    console.log(r.saved ? `질문 세트 고정: ${r.count}개 (v${r.version})` : `바꾸지 않음 — ${r.reason}`);
    (r.set.prompts || []).forEach((q, i) => console.log(`${String(i + 1).padStart(2)}. ${q}`));
    return;
  }
  if (cmd === 'run') {
    const s = await api(`jobs/${job}/ai-visibility`);
    if (!s.set) throw new Error('질문 세트가 없습니다 — aivis.js set 먼저');
    const engines = opt('engine') ? [opt('engine')] : s.engines;
    if (!engines.length) throw new Error('서버에 AI 엔진 키가 없습니다(ANTHROPIC_API_KEY 등)');
    for (const engine of engines) {
      let from = 0; let guard = 0; let r;
      do {
        r = await api(`jobs/${job}/ai-visibility`, { action: 'run', engine, period: opt('period'), from, n: 3, redo: has('redo') });
        process.stderr.write(`  ${engine} ${r.done}/${r.total}${r.errors ? ' (오류 ' + r.errors + ')' : ''}\n`);
        from += 3;
      } while (from < r.total && ++guard < 40);
      if (!r.complete && r.errors) { // 오류 난 질문만 한 번 더
        for (let f = 0; f < r.total; f += 3) r = await api(`jobs/${job}/ai-visibility`, { action: 'run', engine, period: opt('period'), from: f, n: 3 });
      }
      console.log(`${engine} ${r.period}: 추천율 ${pct(r.rate)} (${r.hits}/${r.done}${r.complete ? '' : ', 미완료 — 다시 run'})${r.baseline ? ' — 기준선으로 저장' : ''}`);
    }
    return;
  }
  if (cmd === 'show') {
    const s = await api(`jobs/${job}/ai-visibility`);
    const md = markdown(s);
    if (opt('out')) {
      fs.mkdirSync(opt('out'), { recursive: true });
      fs.writeFileSync(path.join(opt('out'), 'aivis.md'), md);
      fs.writeFileSync(path.join(opt('out'), 'aivis-report.json'), JSON.stringify(s.report || {}, null, 1));
    }
    console.log(has('json') ? JSON.stringify(s, null, 1) : md);
    return;
  }
  if (cmd === 'baseline') {
    const kind = opt('kind'), file = opt('file');
    if (!kind || !file) throw new Error('--kind grid|gsc|places --file data.json 이 필요합니다');
    const r = await api(`jobs/${job}/baseline`, { kind, data: JSON.parse(fs.readFileSync(file, 'utf8')), force: has('force') });
    console.log(r.saved ? `기준선 저장: ${r.kind}` : `이미 있음: ${r.kind} (처음 값을 유지 — 바꾸려면 --force)`);
    return;
  }
  if (cmd === 'baselines') { console.log(JSON.stringify((await api(`jobs/${job}/baseline`)).baselines, null, 1)); return; }
  throw new Error('명령: set | run | show | baseline | baselines');
})().catch((e) => { console.error('aivis: ' + e.message); process.exit(1); });
