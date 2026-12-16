/**
 * AI 추천율 추적 + 기준선 (2026-12-04)
 *
 * 고객마다 **질문 세트를 한 번 고정**하고(기본 30개) 매달 같은 질문을 AI 답변 엔진에 물어
 * "우리 가게가 답에 나오는 비율(추천율)"을 잰다. 첫 측정이 기준선이 되고 이후는 기준선 대비로 말한다.
 * 세트를 바꾸면 이전 달과 비교할 수 없으므로 세트 교체는 force 로만 되고 버전이 올라간다.
 *
 * 테이블(없으면 자동 생성):
 *   ai_prompt_sets  작업당 1행 — 질문 목록·가게 이름(별칭)·도메인·버전
 *   ai_runs         작업 × 달 × 엔진 1행 — 질문별 결과(나왔나·몇 번째·출처에 우리 도메인)·추천율
 *   job_baselines   작업 × 종류(ai·grid·gsc·places…) 1행 — 처음 값만 남는다(force 없이는 덮어쓰지 않음)
 *
 * 엔진: 키가 있는 것만 돈다 — claude(ANTHROPIC_API_KEY, 웹 검색) · openai(OPENAI_API_KEY) · perplexity(PERPLEXITY_API_KEY) · gemini(GEMINI_API_KEY)
 * 답변 원문은 저장하지 않는다 — 질문·나옴 여부·순서·함께 추천된 이름 상위·출처 호스트만.
 * 로컬 테스트: --binding AIVIS_MOCK='{"*":"1. **New Optix** …"}' (질문 문자열 또는 * → 답변)
 */
import { claude, textOf } from './tools/_shared.js';

export const AIVIS_DEFAULT_N = 30;
const MAX_PROMPTS = 40;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ai_prompt_sets (
    job_id INTEGER PRIMARY KEY,
    version INTEGER DEFAULT 1,
    names TEXT,
    domain TEXT,
    prompts TEXT,
    meta TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS ai_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER,
    period TEXT,
    engine TEXT,
    set_version INTEGER,
    data TEXT,
    done INTEGER DEFAULT 0,
    total INTEGER DEFAULT 0,
    hits INTEGER DEFAULT 0,
    rate REAL,
    complete INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(job_id, period, engine)
  )`,
  `CREATE TABLE IF NOT EXISTS job_baselines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER,
    kind TEXT,
    data TEXT,
    captured_at TEXT DEFAULT (datetime('now')),
    UNIQUE(job_id, kind)
  )`,
];
let ready = false;
export async function ensureAivisSchema(db) {
  if (ready) return;
  for (const s of SCHEMA) await db.prepare(s).run();
  ready = true;
}

/* ---------- 질문 세트 ---------- */

const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const list = (v) => (Array.isArray(v) ? v : String(v || '').split('|')).map((s) => clip(s, 80)).filter(Boolean);

/**
 * 가게 정보로 고정 질문 세트를 만든다(결정적 — 같은 입력이면 같은 질문).
 * 가게 이름은 질문에 넣지 않는다: "이름을 모르는 손님이 물었을 때 나오는가"를 재는 것이라서.
 *   category 업종(한국어) · category_en 업종(영어) · city · state · near 인근 도시들 · services 서비스(한국어) · services_en · lang ko|en|ko-en
 */
export function buildPromptSet(p, n) {
  const N = Math.max(6, Math.min(MAX_PROMPTS, Number(n) || AIVIS_DEFAULT_N));
  const city = clip(p.city, 60); const st = clip(p.state, 20);
  const cat = clip(p.category, 60); const catEn = clip(p.category_en, 60) || cat;
  if (!city || !cat) throw new Error('city 와 category 가 필요합니다');
  const near = list(p.near).slice(0, 3);
  const svc = list(p.services).slice(0, 6); const svcEn = list(p.services_en).slice(0, 6);
  const lang = ['ko', 'en', 'ko-en'].includes(p.lang) ? p.lang : 'ko-en';
  const place = st ? `${city}, ${st}` : city;
  const a = /^[aeiou]/i.test(catEn) ? 'an' : 'a';
  const ko = [
    `${city}에서 괜찮은 ${cat} 추천해 줘. 몇 군데 골라서 이유도 알려줘.`,
    `${city} ${cat} 어디가 제일 좋아?`,
    `${city} 근처 한인 ${cat} 추천해 줘.`,
    `${city}에서 한국어로 상담되는 ${cat} 있어?`,
    `${city} ${cat} 중에 리뷰 좋은 곳 알려줘.`,
    `${city}에서 가격 괜찮고 친절한 ${cat} 어디야?`,
    `${city}에서 처음 가 볼 만한 ${cat} 세 곳만 골라 줘.`,
    ...svc.map((s) => `${city}에서 ${s} 잘하는 곳 추천해 줘.`),
    ...near.map((c) => `${c} 근처 ${cat} 추천해 줘.`),
    ...svc.slice(0, 3).map((s) => `${city} 근처에서 ${s} 하려면 어디가 좋아?`),
    `${city}에서 주말에도 여는 ${cat} 있어?`,
    `${city}에서 오래된 믿을 만한 ${cat} 어디야?`,
  ];
  const en = [
    `Can you recommend a good ${catEn} in ${place}? Give me your top picks.`,
    `What is the best ${catEn} in ${place}?`,
    `Best Korean-speaking ${catEn} near ${place}?`,
    `Which ${catEn} in ${city} has the best reviews?`,
    `Affordable and friendly ${catEn} in ${place}?`,
    `Top 3 ${catEn} options in ${city} for a first-time visitor?`,
    ...svcEn.map((s) => `Where can I get ${s} in ${place}?`),
    ...near.map((c) => `Recommend ${a} ${catEn} near ${c}${st ? ', ' + st : ''}.`),
    ...svcEn.slice(0, 3).map((s) => `Who is best for ${s} near ${city}?`),
    `Is there ${a} ${catEn} in ${city} open on weekends?`,
    `Most trusted long-running ${catEn} in ${place}?`,
  ];
  let pool;
  if (lang === 'ko') pool = ko; else if (lang === 'en') pool = en;
  else { pool = []; for (let i = 0; i < Math.max(ko.length, en.length); i++) { if (ko[i]) pool.push(ko[i]); if (en[i]) pool.push(en[i]); } }
  const seen = new Set(); const out = [];
  for (const q of pool) { if (!seen.has(q)) { seen.add(q); out.push(q); } if (out.length >= N) break; }
  return out;
}

export async function getSet(db, jobId) {
  await ensureAivisSchema(db);
  const r = await db.prepare(`SELECT * FROM ai_prompt_sets WHERE job_id = ?`).bind(jobId).first();
  if (!r) return null;
  return { job_id: r.job_id, version: r.version, names: JSON.parse(r.names || '[]'), domain: r.domain || '', prompts: JSON.parse(r.prompts || '[]'), meta: JSON.parse(r.meta || '{}'), created_at: r.created_at, updated_at: r.updated_at };
}

/** 세트 저장. 이미 있으면 force 일 때만 바꾸고 버전을 올린다(이전 달과 비교가 끊긴다는 뜻). */
export async function saveSet(db, jobId, body) {
  await ensureAivisSchema(db);
  const names = list(body.names).slice(0, 6);
  if (!names.length || names.some((x) => norm(x).length < 2)) throw new Error('names(가게 이름·별칭, 2자 이상)가 필요합니다');
  let prompts = Array.isArray(body.prompts) ? body.prompts.map((q) => clip(q, 300)).filter((q) => q.length >= 6) : null;
  if (!prompts || !prompts.length) prompts = buildPromptSet(body.profile || body, body.n);
  prompts = [...new Set(prompts)].slice(0, MAX_PROMPTS);
  if (prompts.length < 6) throw new Error('질문이 6개 이상이어야 합니다');
  const hit = prompts.find((q) => names.some((x) => norm(q).includes(norm(x))));
  if (hit) throw new Error('질문에 가게 이름을 넣지 않습니다(이름을 모르는 손님 기준): ' + hit.slice(0, 60));
  const domain = clip(body.domain, 120).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  const meta = JSON.stringify(body.profile || {}).slice(0, 4000);
  const cur = await db.prepare(`SELECT version FROM ai_prompt_sets WHERE job_id = ?`).bind(jobId).first();
  if (cur && !body.force) return { saved: false, reason: '이미 고정된 세트가 있습니다 — 바꾸면 이전 달과 비교할 수 없습니다. 정말 바꾸려면 force', set: await getSet(db, jobId) };
  const version = cur ? Number(cur.version || 1) + 1 : 1;
  await db.prepare(`INSERT INTO ai_prompt_sets (job_id, version, names, domain, prompts, meta) VALUES (?,?,?,?,?,?)
    ON CONFLICT(job_id) DO UPDATE SET version = excluded.version, names = excluded.names, domain = excluded.domain, prompts = excluded.prompts, meta = excluded.meta, updated_at = datetime('now')`)
    .bind(jobId, version, JSON.stringify(names), domain, JSON.stringify(prompts), meta).run();
  if (cur) await db.prepare(`DELETE FROM job_baselines WHERE job_id = ? AND kind = 'ai'`).bind(jobId).run(); // 새 세트 = 새 기준선
  return { saved: true, version, count: prompts.length, set: await getSet(db, jobId) };
}

/* ---------- 엔진 ---------- */

const SYS = 'You are a helpful local search assistant. Use web search to find current, real businesses and recommend up to 5 as a numbered list with one-line reasons. Answer in the same language as the question. Do not invent businesses.';

async function askClaude(env, q) {
  const body = { max_tokens: 1200, system: SYS, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 2, user_location: { type: 'approximate', country: 'US' } }], messages: [{ role: 'user', content: q }] };
  let resp = await claude(env, body);
  if (resp.stop_reason === 'pause_turn') resp = await claude(env, { ...body, messages: [...body.messages, { role: 'assistant', content: resp.content }] });
  const sources = [];
  (resp.content || []).forEach((b) => { if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) b.content.forEach((r) => { if (r.url) sources.push(r.url); }); });
  return { answer: textOf(resp), sources };
}
async function postJson(url, headers, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return r.json();
}
async function askOpenAI(env, q) {
  const j = await postJson('https://api.openai.com/v1/responses', { authorization: 'Bearer ' + env.OPENAI_API_KEY },
    { model: env.OPENAI_MODEL || 'gpt-4o-mini', instructions: SYS, input: q, tools: [{ type: 'web_search_preview' }] });
  let answer = ''; const sources = [];
  (j.output || []).forEach((o) => (o.content || []).forEach((c) => { if (c.text) answer += c.text + '\n'; (c.annotations || []).forEach((a) => { if (a.url) sources.push(a.url); }); }));
  return { answer: answer.trim(), sources };
}
async function askPerplexity(env, q) {
  const j = await postJson('https://api.perplexity.ai/chat/completions', { authorization: 'Bearer ' + env.PERPLEXITY_API_KEY },
    { model: env.PERPLEXITY_MODEL || 'sonar', messages: [{ role: 'system', content: SYS }, { role: 'user', content: q }] });
  const sources = (j.citations || []).concat((j.search_results || []).map((s) => s.url)).filter(Boolean);
  return { answer: ((j.choices || [])[0]?.message?.content || '').trim(), sources };
}
async function askGemini(env, q) {
  const model = env.GEMINI_MODEL || 'gemini-2.5-flash';
  const j = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { 'x-goog-api-key': env.GEMINI_API_KEY },
    { systemInstruction: { parts: [{ text: SYS }] }, contents: [{ role: 'user', parts: [{ text: q }] }], tools: [{ google_search: {} }] });
  const c = (j.candidates || [])[0] || {};
  const sources = ((c.groundingMetadata || {}).groundingChunks || []).map((g) => g.web && (g.web.title || g.web.uri)).filter(Boolean);
  return { answer: ((c.content || {}).parts || []).map((p) => p.text || '').join('').trim(), sources };
}
const ENGINES = {
  claude: { label: 'Claude', key: 'ANTHROPIC_API_KEY', ask: askClaude },
  openai: { label: 'ChatGPT', key: 'OPENAI_API_KEY', ask: askOpenAI },
  perplexity: { label: 'Perplexity', key: 'PERPLEXITY_API_KEY', ask: askPerplexity },
  gemini: { label: 'Gemini', key: 'GEMINI_API_KEY', ask: askGemini },
};
export const engineLabel = (e) => (ENGINES[e] || {}).label || e;
export function availableEngines(env) {
  if (env.AIVIS_MOCK) return ['claude'];
  return Object.keys(ENGINES).filter((e) => env[ENGINES[e].key]);
}
async function ask(env, engine, q) {
  if (env.AIVIS_MOCK) { const m = JSON.parse(env.AIVIS_MOCK); return { answer: String(m[q] ?? m['*'] ?? ''), sources: m.sources || [] }; }
  return ENGINES[engine].ask(env, q);
}

/* ---------- 채점 ---------- */

export function norm(s) { return String(s || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, ''); }
const host = (u) => { try { return new URL(/^https?:/.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };

/** 답변에서 추천된 이름 후보 — 굵게(**…**) 또는 번호·불릿 줄의 머리. 근사치(어떤 가게가 대신 추천되는지 보는 용도). */
export function pickNames(answer) {
  const out = []; const seen = new Set();
  const push = (s) => { const t = String(s || '').replace(/[*_`#\[\]]/g, '').replace(/\(.*?\)/g, '').trim().replace(/[:：\-–—,.]+$/, '').trim(); const k = norm(t); if (k.length >= 2 && t.length <= 60 && !seen.has(k)) { seen.add(k); out.push(t); } };
  String(answer || '').split('\n').forEach((line) => {
    const m = line.match(/^\s*(?:\d+[.)]|[-*•])\s+(.*)$/);
    if (!m) return;
    const b = m[1].match(/\*\*(.+?)\*\*/);
    push(b ? b[1] : m[1].split(/\s[-–—:：]\s|:\s|：/)[0]);
  });
  return out.slice(0, 8);
}

export function scoreAnswer(answer, sources, names, domain) {
  const a = norm(answer); const keys = names.map(norm).filter((k) => k.length >= 2);
  const mentioned = keys.some((k) => a.includes(k));
  const picks = pickNames(answer);
  let pos = 0;
  if (mentioned) { const i = picks.findIndex((p) => keys.some((k) => norm(p).includes(k) || k.includes(norm(p)))); pos = i >= 0 ? i + 1 : 0; }
  const hosts = [...new Set((sources || []).map(host).filter(Boolean))].slice(0, 8);
  const cited = !!domain && (hosts.some((h) => h === domain || h.endsWith('.' + domain)) || norm(answer).includes(norm(domain)));
  const others = picks.filter((p) => !keys.some((k) => norm(p).includes(k) || k.includes(norm(p)))).slice(0, 5);
  return { m: mentioned ? 1 : 0, pos, cited: cited ? 1 : 0, others, hosts, empty: a.length < 20 ? 1 : 0 };
}

/* ---------- 측정 ---------- */

const thisPeriod = () => new Date().toISOString().slice(0, 7);

/**
 * 질문 세트의 일부(from 부터 n개)를 한 엔진에 묻고 그 달 행에 합친다. 한 요청이 오래 걸리지 않게 호출하는 쪽(aivis.js)이 나눠 부른다.
 * 이미 답을 받은 질문은 건너뛴다(같은 달 재실행은 이어서 하기). redo 면 그 범위를 다시 묻는다.
 */
export async function runBatch(db, env, jobId, { period, engine, from, n, redo } = {}) {
  const set = await getSet(db, jobId);
  if (!set) throw new Error('질문 세트가 없습니다 — 먼저 set');
  const engines = availableEngines(env);
  const eng = engine || engines[0];
  if (!eng || !engines.includes(eng)) throw new Error('쓸 수 있는 엔진이 없습니다(' + (engine || 'ANTHROPIC_API_KEY 없음') + ') — 가능: ' + (engines.join(', ') || '없음'));
  const per = /^\d{4}-\d{2}$/.test(String(period || '')) ? period : thisPeriod();
  const row = await db.prepare(`SELECT * FROM ai_runs WHERE job_id = ? AND period = ? AND engine = ?`).bind(jobId, per, eng).first();
  let results = row && Number(row.set_version) === set.version ? JSON.parse(row.data || '{}').results || [] : [];
  const start = Math.max(0, Number(from) || 0); const count = Math.max(1, Math.min(4, Number(n) || 3));
  const idx = []; for (let i = start; i < Math.min(set.prompts.length, start + count); i++) if (redo || !results[i] || results[i].err) idx.push(i);
  await Promise.all(idx.map(async (i) => {
    try { const r = await ask(env, eng, set.prompts[i]); results[i] = { q: set.prompts[i], ...scoreAnswer(r.answer, r.sources, set.names, set.domain) }; }
    catch (e) { results[i] = { q: set.prompts[i], err: String(e.message || e).slice(0, 80) }; }
  }));
  const ok = results.filter((r) => r && !r.err);
  const hits = ok.filter((r) => r.m).length; const done = ok.length; const total = set.prompts.length;
  const complete = done >= total ? 1 : 0; const rate = done ? Math.round((hits / done) * 1000) / 10 : null;
  await db.prepare(`INSERT INTO ai_runs (job_id, period, engine, set_version, data, done, total, hits, rate, complete) VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(job_id, period, engine) DO UPDATE SET set_version = excluded.set_version, data = excluded.data, done = excluded.done, total = excluded.total, hits = excluded.hits, rate = excluded.rate, complete = excluded.complete, updated_at = datetime('now')`)
    .bind(jobId, per, eng, set.version, JSON.stringify({ results }), done, total, hits, rate, complete).run();
  let baseline = false;
  if (complete) baseline = (await saveBaseline(db, jobId, 'ai', { period: per, engine: eng, set_version: set.version, rate, hits, total })).saved;
  return { period: per, engine: eng, asked: idx.length, done, total, hits, rate, complete: !!complete, baseline, errors: results.filter((r) => r && r.err).length, next: complete ? null : Math.min(total, start + count) };
}

/* ---------- 기준선 ---------- */

/** 처음 값만 남긴다. force 면 덮어쓴다. kind: ai · grid · gsc · places · ga4 … (영문 소문자) */
export async function saveBaseline(db, jobId, kind, data, force) {
  await ensureAivisSchema(db);
  const k = String(kind || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
  if (!k) throw new Error('kind 가 필요합니다');
  const text = JSON.stringify(data || {});
  if (text.length > 60000) throw new Error('기준선 데이터가 너무 큽니다(60KB)');
  const cur = await db.prepare(`SELECT id FROM job_baselines WHERE job_id = ? AND kind = ?`).bind(jobId, k).first();
  if (cur && !force) return { saved: false, kind: k };
  await db.prepare(`INSERT INTO job_baselines (job_id, kind, data) VALUES (?,?,?) ON CONFLICT(job_id, kind) DO UPDATE SET data = excluded.data, captured_at = datetime('now')`).bind(jobId, k, text).run();
  return { saved: true, kind: k };
}
export async function getBaselines(db, jobId) {
  await ensureAivisSchema(db);
  const rows = (await db.prepare(`SELECT kind, data, captured_at FROM job_baselines WHERE job_id = ? ORDER BY kind`).bind(jobId).all()).results || [];
  return rows.map((r) => ({ kind: r.kind, captured_at: r.captured_at, data: JSON.parse(r.data || '{}') }));
}

/* ---------- 요약 (관리자·리포트 공용) ---------- */

export async function aivisSummary(db, jobId) {
  const set = await getSet(db, jobId);
  const rows = set ? (await db.prepare(`SELECT period, engine, set_version, data, done, total, hits, rate, complete, updated_at FROM ai_runs WHERE job_id = ? ORDER BY period, engine`).bind(jobId).all()).results || [] : [];
  const base = (await getBaselines(db, jobId)).find((b) => b.kind === 'ai') || null;
  const cur = rows.filter((r) => set && Number(r.set_version) === set.version);
  const periods = [...new Set(cur.map((r) => r.period))];
  const byPeriod = periods.map((p) => {
    const rs = cur.filter((r) => r.period === p);
    const done = rs.reduce((a, r) => a + r.done, 0); const hits = rs.reduce((a, r) => a + r.hits, 0);
    return { period: p, rate: done ? Math.round((hits / done) * 1000) / 10 : null, hits, done, complete: rs.every((r) => r.complete), engines: rs.map((r) => ({ engine: r.engine, label: engineLabel(r.engine), rate: r.rate, hits: r.hits, done: r.done, total: r.total, complete: !!r.complete })) };
  });
  const last = byPeriod[byPeriod.length - 1] || null;
  let detail = null;
  if (last) {
    const rs = cur.filter((r) => r.period === last.period);
    const results = rs.flatMap((r) => (JSON.parse(r.data || '{}').results || []).filter((x) => x && !x.err).map((x) => ({ ...x, engine: r.engine })));
    const cnt = {}; const disp = {};
    results.forEach((x) => (x.others || []).forEach((o) => { const k = norm(o); cnt[k] = (cnt[k] || 0) + 1; disp[k] = disp[k] || o; }));
    const hcnt = {}; results.forEach((x) => (x.hosts || []).forEach((h) => { hcnt[h] = (hcnt[h] || 0) + 1; }));
    const posd = results.filter((x) => x.m && x.pos).map((x) => x.pos);
    detail = {
      rivals: Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]).slice(0, 8).map((k) => ({ name: disp[k], n: cnt[k] })),
      sources: Object.keys(hcnt).sort((a, b) => hcnt[b] - hcnt[a]).slice(0, 10).map((h) => ({ host: h, n: hcnt[h] })),
      avg_pos: posd.length ? Math.round((posd.reduce((a, b) => a + b, 0) / posd.length) * 10) / 10 : null,
      cited: results.filter((x) => x.cited).length,
      missed: results.filter((x) => !x.m).map((x) => x.q).filter((q, i, a) => a.indexOf(q) === i).slice(0, 12),
      won: results.filter((x) => x.m).map((x) => x.q).filter((q, i, a) => a.indexOf(q) === i).slice(0, 12),
    };
  }
  const baseRate = base ? base.data.rate : null;
  return { set: set ? { version: set.version, count: set.prompts.length, names: set.names, domain: set.domain, prompts: set.prompts, created_at: set.created_at } : null, baseline: base, periods: byPeriod, last, delta: last && baseRate != null && last.rate != null && base.data.period !== last.period ? Math.round((last.rate - baseRate) * 10) / 10 : null, detail };
}

/** 월간 리포트(report.json)에 그대로 넣는 조각 — kpi 1개 + checks(엔진별) + lines(월별 추천율). 숫자는 전부 측정값. */
export function aivisReportParts(s) {
  if (!s || !s.last) return null;
  const pct = (v) => (v == null ? '–' : (Number.isInteger(v) ? v : v.toFixed(1)) + '%');
  const done = s.periods.filter((p) => p.rate != null);
  const kpi = { label: 'AI 추천율', value: pct(s.last.rate), delta: s.delta != null && s.delta !== 0 ? (s.delta > 0 ? '+' : '') + s.delta + '%p' : '', note: `질문 ${s.last.done}번 중 ${s.last.hits}번 등장`, good: s.delta == null ? undefined : s.delta >= 0, trend: done.slice(-6).map((p) => p.rate) };
  const checks = s.last.engines.map((e) => ({ label: e.label, state: e.rate >= 50 ? 'ok' : e.rate > 0 ? 'part' : 'no', note: `${e.done}개 질문 중 ${e.hits}번 추천 (${pct(e.rate)})` }));
  const lines = done.length >= 2 ? { labels: done.slice(-6).map((p) => Number(p.period.slice(5)) + '월'), series: [{ label: 'AI 추천율(%)', values: done.slice(-6).map((p) => p.rate) }] } : null;
  const notes = `AI 추천율 = 가게 이름을 넣지 않은 같은 질문 ${s.set.count}개를 매달 ${s.last.engines.map((e) => e.label).join('·')}에 물어 답에 우리 가게가 나온 비율. 기준선 ${s.baseline ? s.baseline.data.period + ' ' + pct(s.baseline.data.rate) : '이번 달'}. AI 답은 물을 때마다 조금씩 달라 ±몇 %p 는 오차입니다.`;
  return { kpi, checks, lines, notes };
}
