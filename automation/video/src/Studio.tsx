/**
 * Studio — 편집표(EDL)로 그리는 숏폼 광고. 템플릿에 가게를 끼우지 않고, 감독(루틴)이 재료를 보고 쓴 컷 목록을 그대로 렌더한다.
 * 컷 = 사진의 일부를 확대한 화면(rect → rectTo 로 카메라가 움직인다) 또는 영상 클립. 그 위에 단어 팝 자막·카운터·내레이션·효과음·음악.
 * 편집표 형식과 실행은 automation/ai-runner/studio.js 머리말. 시간 단위는 전부 초.
 */
import React from 'react';
import { AbsoluteFill, Audio, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig, interpolate, spring, Easing } from 'remotion';
import { KineticCaption, Flash, FONT } from './Kinetic';
import { useFont } from './Promo';

export const STUDIO_FPS = 30;
type Rect = [number, number, number, number]; // 원본 사진 픽셀 x, y, w, h (9:16)
type Shot = { src?: string; video?: boolean; at: number; dur: number; rect?: Rect; rectTo?: Rect; size?: [number, number]; caption?: string; pos?: 'top' | 'mid' | 'bottom'; capSize?: number; flash?: boolean; dim?: number; badge?: string; sub?: string; tone?: 'bad' | 'good'; stamp?: { at: number; text: string; sub?: string; label?: string }; rate?: number; startFrom?: number };
type Tick = { at: number; n: number; label?: string };
type Sound = { src: string; at: number; volume?: number; rate?: number };
export type StudioProps = {
  font?: string; accent: string; ink: string; total: number; width?: number; height?: number; // 가로 배너는 1920×1080 (rect 도 16:9 로)
  shots: Shot[]; ticks?: Tick[]; counterLabel?: string; counterEnd?: { at: number; until: number; text: string; sub?: string };
  sounds?: Sound[]; music?: { src: string; volume?: number; duckTo?: number; duck?: [number, number][] };
  end?: { at: number; logo?: string; name: string; tagline?: string; lines?: string[]; cta?: string; bg?: string; fg?: string; btn?: string; btnFg?: string };
};
export const studioSize = (p: StudioProps) => ({ width: p.width || 1080, height: p.height || 1920 });
export const studioDuration = (p: StudioProps) => Math.round((p.total || 20) * STUDIO_FPS);

const Still: React.FC<{ s: Shot }> = ({ s }) => {
  const frame = useCurrentFrame(); const { durationInFrames, width, height } = useVideoConfig();
  const [sw, sh] = s.size || [1500, 2000]; const a = s.rect || [0, 0, sw, (sw * height) / width]; const b = s.rectTo || a;
  const t = interpolate(frame, [0, durationInFrames], [0, 1], { easing: Easing.out(Easing.cubic), extrapolateRight: 'clamp' });
  const r = a.map((v, i) => v + (b[i] - v) * t); const k = width / r[2];
  return <img src={staticFile(s.src!)} style={{ position: 'absolute', width: sw * k, height: sh * k, left: -r[0] * k, top: -r[1] * k + (height - r[3] * k) / 2, maxWidth: 'none' }} />;
};

/** 번호 배지(왼쪽 위) — 나열형 영상에서 지금 몇 번째인지 */
/** 도장 — 장면 중간(at 초)에 쾅 찍히는 '처방' 카드. 증상 → 처방 포맷용 */
const Stamp: React.FC<{ st: { at: number; text: string; sub?: string; label?: string }; accent: string; ink: string }> = ({ st, accent, ink }) => {
  const frame = useCurrentFrame(); const { fps, width, height } = useVideoConfig(); const wide = width > height; const f = frame - st.at * fps; if (f < 0) return null;
  const s = spring({ frame: f, fps, config: { damping: 11, stiffness: 240, mass: 0.7 } });
  return (
    <div style={{ position: 'absolute', left: 50, right: 50, bottom: wide ? 90 : 300, textAlign: 'center', zIndex: 13 }}>
      <div style={{ display: 'inline-block', fontFamily: FONT, background: '#fff', border: `10px solid ${accent}`, borderRadius: 30, padding: '26px 44px 30px', transform: `scale(${2.4 - 1.4 * s}) rotate(${-4 + (1 - s) * -10}deg)`, opacity: Math.min(1, s * 1.6), boxShadow: '0 22px 60px rgba(0,0,0,.5)' }}>
        {st.label ? <div style={{ fontSize: 44, fontWeight: 900, color: accent, letterSpacing: '0.12em', marginBottom: 6 }}>{st.label}</div> : null}
        <div style={{ fontSize: st.text.length > 9 ? 88 : 108, fontWeight: 900, color: ink, letterSpacing: '-0.03em', lineHeight: 1.1, wordBreak: 'keep-all' }}>{st.text}</div>
        {st.sub ? <div style={{ fontSize: 48, fontWeight: 700, color: ink, opacity: 0.8, marginTop: 10, wordBreak: 'keep-all' }}>{st.sub}</div> : null}
      </div>
    </div>
  );
};
/** tone: bad = 실수 장면(빨간 배지·색 빠진 화면), good = 해결 장면(초록 배지) */
const TONE = { bad: { bg: '#d64545', fg: '#fff' }, good: { bg: '#1f8a5f', fg: '#fff' } };
const Badge: React.FC<{ text: string; accent: string; ink: string; tone?: 'bad' | 'good' }> = ({ text, accent, ink, tone }) => {
  const frame = useCurrentFrame(); const { fps, width, height } = useVideoConfig(); const wide = width > height; const s = spring({ frame, fps, config: { damping: 10, stiffness: 220, mass: 0.6 } });
  return <div style={{ position: 'absolute', top: wide ? 56 : 150, left: wide ? 70 : 60, zIndex: 12, fontFamily: FONT, fontSize: wide ? 96 : 120, fontWeight: 900, lineHeight: 1, letterSpacing: '-0.04em', color: tone ? TONE[tone].fg : ink, background: tone ? TONE[tone].bg : accent, padding: '18px 34px 22px', borderRadius: 28, transform: `scale(${0.6 + 0.4 * s}) rotate(${(1 - s) * -8}deg)`, transformOrigin: 'left top', boxShadow: '0 12px 36px rgba(0,0,0,.45)' }}>{text}</div>;
};
/** 자막 아래 보조 줄(작은 알약) */
const Sub: React.FC<{ text: string; accent: string; ink: string }> = ({ text, accent, ink }) => {
  const frame = useCurrentFrame(); const { fps, width, height } = useVideoConfig(); const wide = width > height; const s = spring({ frame: frame - 16, fps, config: { damping: 15, stiffness: 120 } });
  return <div style={{ position: 'absolute', left: 40, right: 40, bottom: wide ? 70 : 290, textAlign: 'center', zIndex: 11, opacity: s, transform: `translateY(${(1 - s) * 30}px)` }}><span style={{ display: 'inline-block', fontFamily: FONT, fontSize: wide ? 44 : 50, fontWeight: 800, color: '#fff', background: ink, border: `4px solid ${accent}`, padding: '12px 30px', borderRadius: 999 }}>{text}</span></div>;
};

const Counter: React.FC<{ p: StudioProps }> = ({ p }) => {
  const frame = useCurrentFrame(); const { fps, width, height } = useVideoConfig(); const wide = width > height; const ticks = p.ticks || [];
  const cur = [...ticks].reverse().find((t) => frame >= t.at * fps); if (!cur) return null;
  const last = ticks[ticks.length - 1]; const endAt = p.counterEnd ? p.counterEnd.at : last.at + 0.6; if (frame >= endAt * fps) return null;
  const s = spring({ frame: frame - cur.at * fps, fps, config: { damping: 9, stiffness: 260, mass: 0.5 } });
  return (
    <>
      <div style={{ position: 'absolute', top: wide ? 56 : 150, left: wide ? 70 : 60, fontFamily: FONT, color: '#fff', zIndex: 12, display: 'flex', alignItems: 'flex-end', gap: 18, textShadow: `0 6px 26px rgba(0,0,0,.6)` }}>
        <div style={{ fontSize: wide ? 190 : 230, fontWeight: 900, lineHeight: 0.9, letterSpacing: '-0.05em', color: p.accent, transform: `scale(${0.72 + 0.28 * s})`, transformOrigin: 'left bottom', WebkitTextStroke: `10px ${p.ink}`, paintOrder: 'stroke fill' as any }}>{String(cur.n).padStart(2, '0')}</div>
        {p.counterLabel ? <div style={{ fontSize: 46, fontWeight: 800, paddingBottom: 18, background: p.ink, padding: '8px 20px', borderRadius: 12, marginBottom: 14 }}>{p.counterLabel}</div> : null}
      </div>
      {cur.label ? (
        <div style={{ position: 'absolute', left: 40, right: 40, bottom: wide ? 110 : 330, textAlign: 'center', zIndex: 12 }}>
          <span style={{ display: 'inline-block', fontFamily: FONT, fontSize: cur.label.length > 11 ? 92 : 118, fontWeight: 900, letterSpacing: '-0.02em', color: p.ink, background: '#fff', padding: '14px 40px', borderRadius: 18, transform: `scale(${0.8 + 0.2 * s}) rotate(${(1 - s) * -3}deg)`, boxShadow: `0 14px 40px rgba(0,0,0,.45), 0 0 0 8px ${p.accent}` }}>{cur.label}</span>
        </div>
      ) : null}
    </>
  );
};

const Big: React.FC<{ p: StudioProps }> = ({ p }) => {
  const frame = useCurrentFrame(); const { fps, width, height } = useVideoConfig(); const wide = width > height; const c = p.counterEnd; if (!c) return null;
  const f = frame - c.at * fps; if (f < 0 || frame >= c.until * fps) return null;
  const s = spring({ frame: f, fps, config: { damping: 10, stiffness: 200, mass: 0.7 } });
  return (
    <div style={{ position: 'absolute', top: wide ? 150 : 170, left: 0, right: 0, textAlign: 'center', fontFamily: FONT, zIndex: 12 }}>
      <div style={{ fontSize: wide ? 520 : 420, fontWeight: 900, lineHeight: 0.92, letterSpacing: '-0.05em', color: p.accent, transform: `scale(${1.5 - 0.5 * s})`, opacity: Math.min(1, s * 1.4), WebkitTextStroke: `14px ${p.ink}`, paintOrder: 'stroke fill' as any }}>{c.text}</div>
      {c.sub ? <div style={{ display: 'inline-block', marginTop: 6, fontSize: wide ? 72 : 60, fontWeight: 900, color: '#fff', background: p.ink, padding: '10px 30px', borderRadius: 14, opacity: s }}>{c.sub}</div> : null}
    </div>
  );
};

const End: React.FC<{ p: StudioProps }> = ({ p }) => {
  const frame = useCurrentFrame(); const { fps, width, height } = useVideoConfig(); const wide = width > height; const e = p.end!;
  const bg = e.bg || p.ink; const fg = e.fg || '#fff'; const btn = e.btn || p.accent; const btnFg = e.btnFg || p.ink; const line = e.bg ? fg : p.accent;
  const sp = (d: number) => spring({ frame: frame - d, fps, config: { damping: 16, stiffness: 110 } });
  const up = (d: number): React.CSSProperties => ({ opacity: sp(d), transform: `translateY(${(1 - sp(d)) * 50}px)` });
  const logo = e.logo ? <img src={staticFile(e.logo)} style={{ width: wide ? 300 : 330, height: wide ? 300 : 330, borderRadius: 74, transform: `scale(${sp(0)})`, boxShadow: `0 18px 50px rgba(0,0,0,.25)` }} /> : null;
  const info = (
    <>
      {(e.lines || []).map((l, i) => <div key={i} style={{ fontSize: i === 0 ? (wide ? 104 : 118) : (wide ? 50 : 54), fontWeight: i === 0 ? 900 : 600, lineHeight: 1.35, opacity: i === 0 ? 1 : 0.86, ...up(16 + i * 5) }}>{l}</div>)}
      {e.cta ? <div style={{ display: 'inline-block', marginTop: wide ? 44 : 76, fontSize: wide ? 64 : 76, fontWeight: 900, color: btnFg, background: btn, padding: wide ? '24px 60px' : '30px 70px', borderRadius: 999, transform: `scale(${sp(34)})` }}>{e.cta}</div> : null}
    </>
  );
  const glow = <AbsoluteFill style={{ background: e.bg ? 'radial-gradient(circle at 50% 30%, rgba(255,255,255,.28) 0%, transparent 60%)' : `radial-gradient(circle at 50% 34%, ${p.accent}33 0%, transparent 55%)` }} />;
  if (wide) return ( // 가로: 왼쪽 로고·이름·한 줄, 오른쪽 전화·주소·버튼
    <AbsoluteFill style={{ background: bg, fontFamily: FONT, color: fg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 110, padding: '0 110px' }}>
      {glow}
      <div style={{ textAlign: 'center', flex: '0 0 auto', maxWidth: 820 }}>
        {logo}
        <div style={{ fontSize: 150, fontWeight: 900, letterSpacing: '-0.03em', marginTop: 30, lineHeight: 1.05, ...up(5) }}>{e.name}</div>
        {e.tagline ? <div style={{ fontSize: 50, fontWeight: 800, marginTop: 16, lineHeight: 1.25, opacity: 0.9, ...up(10) }}>{e.tagline}</div> : null}
      </div>
      <div style={{ width: 6, height: 420, background: line, opacity: 0.5, borderRadius: 3, transform: `scaleY(${sp(14)})` }} />
      <div style={{ textAlign: 'left', flex: '0 0 auto' }}>{info}</div>
    </AbsoluteFill>
  );
  return (
    <AbsoluteFill style={{ background: bg, fontFamily: FONT, color: fg, alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 70 }}>
      {glow}
      {logo}
      <div style={{ fontSize: 176, fontWeight: 900, letterSpacing: '-0.03em', marginTop: 50, ...up(5) }}>{e.name}</div>
      {e.tagline ? <div style={{ fontSize: 72, fontWeight: 800, color: e.bg ? fg : p.accent, marginTop: 16, ...up(10) }}>{e.tagline}</div> : null}
      <div style={{ width: 120, height: 6, background: line, borderRadius: 3, margin: '50px 0 44px', transform: `scaleX(${sp(14)})` }} />
      {info}
    </AbsoluteFill>
  );
};

export const Studio: React.FC<StudioProps> = (p) => {
  useFont(p.font); const { fps, width, height } = useVideoConfig(); const wide = width > height; const F = (s: number) => Math.round(s * fps);
  const cuts = p.shots.filter((s) => s.flash).map((s) => F(s.at));
  const m = p.music;
  return (
    <AbsoluteFill style={{ background: p.ink }}>
      {p.shots.map((s, i) => (
        <Sequence key={i} from={F(s.at)} durationInFrames={F(s.dur)}>
          <AbsoluteFill style={{ overflow: 'hidden', background: '#000' }}>
            <AbsoluteFill style={{ filter: s.tone === 'bad' ? 'grayscale(0.8) brightness(0.72)' : undefined }}>{s.video ? <OffthreadVideo src={staticFile(s.src!)} muted playbackRate={s.rate || 1} startFrom={F(s.startFrom || 0)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Still s={s} />}</AbsoluteFill>
            <AbsoluteFill style={{ background: `linear-gradient(180deg, rgba(0,0,0,${(s.dim ?? 0.3) * 0.7}) 0%, rgba(0,0,0,0) 30%, rgba(0,0,0,0) 52%, rgba(0,0,0,${(s.dim ?? 0.3) + 0.3}) 100%)` }} />
            {s.stamp ? <Stamp st={s.stamp} accent={p.accent} ink={p.ink} /> : null}
            {s.badge ? <Badge text={s.badge} accent={p.accent} ink={p.ink} tone={s.tone} /> : null}
            {s.sub ? <Sub text={s.sub} accent={p.accent} ink={p.ink} /> : null}
            {s.caption ? <KineticCaption text={s.caption} at={3} accent={p.accent} pos={s.pos || 'bottom'} lift={wide ? (s.sub ? -130 : -190) : s.pos === 'top' ? (s.badge ? 130 : 0) : s.sub ? 130 : 0} size={s.capSize || 104} stagger={5} /> : null}
          </AbsoluteFill>
        </Sequence>
      ))}
      <Counter p={p} />
      <Big p={p} />
      <Flash cuts={cuts} strength={0.5} />
      {p.end ? <Sequence from={F(p.end.at)}><End p={p} /></Sequence> : null}
      {(p.sounds || []).map((a, i) => <Sequence key={'a' + i} from={F(a.at)}><Audio src={staticFile(a.src)} volume={a.volume ?? 1} playbackRate={a.rate || 1} /></Sequence>)}
      {m ? <Audio src={staticFile(m.src)} volume={(f) => { const t = f / fps; const hi = m.volume ?? 0.5; const lo = m.duckTo ?? 0.16; const ducked = (m.duck || []).some(([a, b]) => t >= a - 0.15 && t <= b + 0.15); const fade = interpolate(t, [p.total - 1.2, p.total], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }); return (ducked ? lo : hi) * fade; }} /> : null}
    </AbsoluteFill>
  );
};
