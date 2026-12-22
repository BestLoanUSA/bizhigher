/**
 * BizHigher 정적 사이트 빌드 스크립트
 * 사용법: node build.js  →  dist/ 폴더에 전체 사이트 생성
 * 의존성 없음 (Node 18+)
 *
 * 콘텐츠 수정은 data/services.json 만 고치면 됩니다.
 */
const fs = require('fs');
const path = require('path');

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'services.json'), 'utf8'));
const SITE = DATA.site;
const DIST = path.join(__dirname, 'dist');

// CSS 캐시 버스팅 — style.css 내용이 바뀌면 주소도 바뀌어 브라우저가 항상 새 CSS를 받음
const crypto = require('crypto');
const CSS_VER = crypto.createHash('md5')
  .update(fs.readFileSync(path.join(__dirname, 'src', 'style.css'), 'utf8'))
  .digest('hex').slice(0, 8);

/* ---------- 공통 조각 ---------- */

const LOGO_SVG = `<svg width="30" height="30" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#0A4DF5"/><path d="M15 44 h9 v-9 h9 v-9 h6.5" stroke="#fff" stroke-width="6.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M38.5 15.5 h10 v10" stroke="#fff" stroke-width="6.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;


const ANALYTICS = `
<script type="text/javascript">
    (function(c,l,a,r,i,t,y){
        c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
        t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
        y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
    })(window, document, "clarity", "script", "yiy7q338pe");
</script>
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-6D7XST08PS"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());

  gtag('config', 'G-6D7XST08PS');

  /* 리드 이벤트(generate_lead) — seo-data가 GA4에서 "어느 페이지가 문의를 만드는지" 센다.
     lead_source: free_audit(무료 진단 제출) · free_tool(무료 도구 사용, 이메일 입력 — 세션당 도구마다 1번) · email_consult(상담·신청 메일 링크).
     결제 링크 클릭은 리드가 아니라 begin_checkout. cb가 있으면 전송 뒤(최대 0.8초) 부른다(페이지 이동 전에 보내기 위해) */
  /* 유입 출처 — 리드가 어떤 검색·AI·추천에서 왔는지(SEO 루프 M-01). 세션 첫 페이지에서 한 번 정하고 sessionStorage 에 둔다.
     utm 이 있으면 "utm:source/medium/campaign", 아니면 "ref:호스트", 둘 다 없으면 "direct". 개인정보 없음(호스트·utm 값만, 160자). */
  window.bhRef = function () {
    try {
      var k = 'bh_ref', v = sessionStorage.getItem(k);
      if (v) return v;
      var q = new URLSearchParams(location.search), us = q.get('utm_source');
      if (us) v = 'utm:' + [us, q.get('utm_medium') || '', q.get('utm_campaign') || ''].join('/');
      else { var h = ''; try { h = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; } catch (e) {} v = h && h !== location.hostname ? 'ref:' + h : 'direct'; }
      v = v.slice(0, 160); sessionStorage.setItem(k, v); return v;
    } catch (e) { return ''; }
  };
  window.bhRef();
  window.mkLead = function (src, extra, cb) {
    var done = false, fin = function () { if (!done) { done = true; if (cb) cb(); } };
    try { gtag('event', 'generate_lead', Object.assign({ lead_source: src, page_path: location.pathname }, extra || {}, cb ? { event_callback: fin } : {})); } catch (e) {}
    if (cb) setTimeout(fin, 800);
  };
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
    var h = a.getAttribute('href') || '';
    if (h.indexOf('mailto:') === 0) window.mkLead('email_consult', { link_text: (a.textContent || '').trim().slice(0, 60) });
    else if (h.indexOf('https://buy.stripe.com/') === 0) { try { gtag('event', 'begin_checkout', { link_text: (a.textContent || '').trim().slice(0, 60), page_path: location.pathname }); } catch (e2) {} }
  }, true);
</script>`;

/* src/og/<slug>.png 이 있으면 그 글 전용 카드를 쓴다. 없으면 사이트 기본 이미지. */
function ogFor(slug) {
  return fs.existsSync(path.join(__dirname, 'src', 'og', `${slug}.png`)) ? `/og/${slug}.png` : null;
}

/* <head> 안 속성값·제목에 들어가는 문자열 이스케이프 — 설명문이 따옴표로 시작하면 content=""로 잘리던 버그 방지 */
function escAttr(str) {
  return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* 메타 설명·구조화 데이터·llms.txt용 — 본문 강조용 HTML 태그(<b> 등)를 떼고 글자만 남긴다 */
function plainText(str) {
  return String(str == null ? '' : str).replace(/<[^>]*>/g, '');
}
/* 목록 카드용 요약 — 태그를 걷어내고(카드 자체가 <a> 라 안쪽 링크가 들어오면 카드가 쪼개진다) 문장 단위로 짧게 자른다 */
function cardSummary(str, max = 230) {
  const t = plainText(str).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max); const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('다. '), cut.lastIndexOf('다.'));
  return end > 60 ? cut.slice(0, end + 1).trim() : cut.trim() + '…';
}

/* ---------- 구조화 데이터: 회사 엔티티 ----------
   모든 페이지의 provider·author·publisher가 같은 @id를 가리키게 해서 구글이 "한 회사"로 묶도록 한다.
   정의 본문은 홈에만 둔다. 대표자(founder)·외부 프로필(sameAs)은 정보가 확정되면 ORG_ENTITY에 추가한다. */
const ORG_ID = `${SITE.domain}/#organization`;
const WEBSITE_ID = `${SITE.domain}/#website`;
const ORG_REF = { '@id': ORG_ID };
const ORG_LOGO = { '@type': 'ImageObject', url: `${SITE.domain}/apple-touch-icon.png`, width: 180, height: 180 };
const ORG_ENTITY = {
  '@id': ORG_ID,
  name: 'BizHigher',
  alternateName: '비즈하이어',
  url: `${SITE.domain}/`,
  email: SITE.email,
  logo: ORG_LOGO,
  image: `${SITE.domain}/og-image.png`,
  contactPoint: { '@type': 'ContactPoint', contactType: 'customer service', email: SITE.email, availableLanguage: ['Korean', 'English'] },
};
/* 다른 페이지에서 회사를 언급할 때 — @id 참조 + 최소 식별 정보 (단독 페이지만 읽는 파서 대비) */
const ORG_MIN = { '@type': 'Organization', '@id': ORG_ID, name: 'BizHigher', url: `${SITE.domain}/`, logo: ORG_LOGO };

function head({ title, description, pathName, jsonLd, noindex, ogImage, ogType }) {
  title = escAttr(title);
  description = escAttr(plainText(description));
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<meta name="description" content="${description}">
${noindex ? '<meta name="robots" content="noindex">' : ''}
<link rel="canonical" href="${SITE.domain}${pathName}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${SITE.domain}${pathName}">
<meta property="og:type" content="${ogType || 'website'}">
<meta property="og:site_name" content="BizHigher">
<meta property="og:image" content="${SITE.domain}${ogImage || '/og-image.png'}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${SITE.domain}${ogImage || '/og-image.png'}">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" type="image/png" sizes="48x48" href="/favicon-48x48.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="stylesheet" href="/style.css?v=${CSS_VER}">
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : ''}
${ANALYTICS}
</head>
<body>`;
}

function nav(active) {
  const cls = (k) => (k === active ? 'nav-link active' : 'nav-link');
  return `
<nav class="nav">
  <div class="nav-inner">
    <a href="/" class="logo">${LOGO_SVG}<span>Biz<span class="logo-accent">Higher</span></span></a>
    <div class="nav-links">
      <a class="${cls('services')}" href="/services/">서비스</a>
      <a class="${cls('pricing')}" href="/pricing/">가격</a>
      <a class="${cls('blog')}" href="/blog/">블로그</a>
      <a class="${cls('data')}" href="/data/">데이터</a>
      <a class="${cls('tools')}" href="/tools/">무료 도구</a>
      <a class="${cls('audit')}" href="/free-audit/">무료 진단</a>
    </div>
    <div class="nav-cta"><a class="nav-login" href="/login/">로그인</a><a class="btn btn-primary btn-small" href="/free-audit/">무료 진단 받기</a></div>
    <button class="nav-toggle" aria-label="메뉴 열기" onclick="document.getElementById('mm').classList.toggle('open');this.closest('.nav').classList.toggle('menu-open')">☰</button>
  </div>
  <div class="mobile-menu" id="mm">
    <a href="/services/">서비스</a>
    <a href="/pricing/">가격</a>
    <a href="/blog/">블로그</a>
    <a href="/data/">데이터</a>
    <a href="/tools/">무료 도구</a>
    <a href="/free-audit/">무료 진단</a>
    <a href="/about/">회사 소개</a>
    <a href="/login/">비즈니스 로그인</a>
    <a class="btn btn-primary btn-block" href="/free-audit/" style="border-bottom:none;color:#fff;">무료 진단 받기</a>
  </div>
</nav>`;
}

/* 푸터 직전 CTA 두 가지: 기본은 그 자리에서 바로 제출하는 무료 진단 폼, 무료 진단 페이지만 "한 단계 위로" 타이포 */
const MEGA_CTA = `
<section class="mega-cta">
  <div class="container center">
    <a href="/free-audit/" class="mega-link" aria-label="무료 AI 진단 시작하기"><span class="mega-text">한 단계 위로.</span></a>
    <p class="mega-sub">내 가게 마케팅, 몇 점일까요? — 60초 무료 AI 진단으로 시작하세요 →</p>
  </div>
</section>`;
const AUDIT_PLACEHOLDER_LOCATION = '도시 (예: Los Angeles CA) 또는 구글 프로필 링크';
/* 무료 진단 대기 중 BizHigher 로고가 차오르는 로더(.bh-loader, 질문지 제출 로더와 같은 모양).
   진단에는 진행률 신호가 없으므로 20~40초 동안 점점 느려지는 곡선으로 92%까지 채우고, 리포트가 나오면 100% */
const AUDIT_LOADER_HTML = `<div class="bh-loader audit-loader" aria-live="polite"><div class="bh-word" data-text="BizHigher"><span class="bh-fill">BizHigher</span></div><div class="bh-step"></div></div>`;
const AUDIT_LOADER_JS = `function mkAuditLoader(form) {
  var box = form.querySelector('.bh-loader');
  if (!box) return { start: function () {}, done: function () {}, stop: function () {} };
  var fill = box.querySelector('.bh-fill'), step = box.querySelector('.bh-step'), iv = null, t0 = 0;
  var STEPS = [[0, '구글에서 우리 가게 찾는 중…'], [18, '주변 경쟁 가게 3곳 찾는 중…'], [40, '웹사이트·리뷰 점검 중…'], [62, '100점 만점으로 채점 중…'], [78, 'AI가 리포트를 쓰는 중…']];
  function set(p, txt) { fill.style.width = p + '%'; if (txt !== undefined) step.textContent = txt; }
  return {
    start: function () {
      clearInterval(iv); box.classList.add('on', 'busy'); t0 = Date.now(); set(3, STEPS[0][1]);
      iv = setInterval(function () {
        var sec = (Date.now() - t0) / 1000, p = 92 * (1 - Math.exp(-sec / 14)), txt = STEPS[0][1];
        STEPS.forEach(function (x) { if (p >= x[0]) txt = x[1]; });
        set(Math.max(3, p), txt);
      }, 400);
    },
    done: function (txt) { clearInterval(iv); box.classList.remove('busy'); set(100, txt || '리포트 여는 중…'); },
    stop: function () { clearInterval(iv); box.classList.remove('on', 'busy'); set(0, ''); }
  };
}`;

const FOOTER_AUDIT = `
<section class="mega-cta mega-cta-form" id="footer-audit">
  <div class="container">
    <div class="fa-grid">
      <div class="fa-copy">
        <p class="eyebrow eyebrow-cyan">무료 · 60초 · 가입 불필요</p>
        <h2 class="fa-title">내 가게 마케팅,<br><span class="grad">몇 점일까요?</span></h2>
        <p class="fa-sub">구글에서 우리 가게가 어떻게 보이는지 AI가 분석합니다. 완료되면 이 화면에서 바로 리포트가 열립니다. 스팸은 보내지 않습니다.</p>
        <p class="fa-note">📄 <a href="/report/sample">리포트가 어떻게 생겼는지 먼저 보기 →</a></p>
      </div>
      <form class="audit-form fa-form" id="fa-form">
        <input type="text" name="business" placeholder="업체명 (예: 하나 안경원)" class="input" required>
        <input type="text" name="location" placeholder="${AUDIT_PLACEHOLDER_LOCATION}" class="input" required>
        <input type="email" name="email" placeholder="이메일" class="input" required>
        <button type="submit" class="btn btn-primary btn-block">무료 진단 시작 →</button>
        ${AUDIT_LOADER_HTML}
        <div class="form-msg" id="fa-msg"></div>
        <p class="fa-form-note">분석에 20~40초 정도 걸립니다 · 완료되면 리포트 화면으로 자동 이동합니다</p>
      </form>
    </div>
  </div>
</section>
<script>
(function () {
  var form = document.getElementById('fa-form'); if (!form) return;
  ${AUDIT_LOADER_JS}
  var ld = mkAuditLoader(form);
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    var msg = document.getElementById('fa-msg');
    var btn = form.querySelector('button');
    btn.disabled = true; btn.textContent = 'AI가 분석 중입니다…';
    ld.start();
    try {
      var body = Object.fromEntries(new FormData(form).entries()); body.ref = window.bhRef ? window.bhRef() : '';
      var res = await fetch('/api/audit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error('server');
      var result = await res.json();
      if (result.reportUrl) { btn.textContent = '리포트 여는 중...'; ld.done(); window.mkLead('free_audit', {}, function () { window.location.href = result.reportUrl; }); return; }
      ld.stop(); window.mkLead('free_audit', { report: 'no' });
      msg.className = 'form-msg success';
      msg.textContent = '접수되었습니다! 영업일 1일 안에 진단 리포트를 이메일로 보내드릴게요.';
      form.reset(); btn.textContent = '접수 완료 ✓';
    } catch (err) {
      ld.stop();
      msg.className = 'form-msg error';
      msg.textContent = '일시적인 오류가 발생했습니다. 잠시 후 다시 시도하시거나 ${SITE.email} 로 보내주세요.';
      btn.disabled = false; btn.textContent = '무료 진단 시작 →';
    }
  });
})();
</script>`;
const FOOTER_BASE = `
<footer class="footer">
  <div class="container">
    <!--FOOTER_COLS-->
    <p class="footer-copy">© ${new Date().getFullYear()} BizHigher. All rights reserved. · <a href="/login/">비즈니스 로그인</a></p>
  </div>
</footer>
<script>
/* 스크롤 리빌 — IO 지원 시에만 숨겼다가 나타남 (기본은 항상 보임) + 3초 강제 표시 안전장치 */
(function () {
  if (!('IntersectionObserver' in window)) return;
  var els = document.querySelectorAll('.prod-card, .step-card, .tier:not(.pk-card), .stat-box, .faq-item, .price-item');
  if (!els.length) return;
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
    });
  }, { threshold: 0, rootMargin: '0px 0px -40px 0px' });
  els.forEach(function (el, i) {
    el.classList.add('rv');
    el.style.transitionDelay = Math.min((i % 6) * 60, 300) + 'ms';
    io.observe(el);
  });
  setTimeout(function () {
    els.forEach(function (el) { el.classList.add('in'); });
  }, 3000);
})();

/* 인터랙션 팩 — 네비 스크롤 상태 · 카운트업 · 카드 3D 틸트 (모두 선택적 강화, 실패해도 콘텐츠 표시에 영향 없음) */
(function () {
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 0) 플로팅 네비 — 스크롤 시 글래스 강화 */
  var nav = document.querySelector('.nav');
  if (nav) {
    var navUpd = function () { nav.classList.toggle('scrolled', window.scrollY > 40); };
    window.addEventListener('scroll', navUpd, { passive: true });
    navUpd();
  }

  /* 1) 숫자 카운트업 — 뷰포트 진입 시 1회 */
  if (!reduced && 'IntersectionObserver' in window) {
    var stats = document.querySelectorAll('[data-count]');
    if (stats.length) {
      var sio = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          sio.unobserve(en.target);
          var el = en.target;
          var target = parseInt(el.getAttribute('data-count'), 10) || 0;
          var pre = el.getAttribute('data-prefix') || '', suf = el.getAttribute('data-suffix') || '';
          var start = null;
          function step(ts) {
            if (!start) start = ts;
            var p = Math.min((ts - start) / 1200, 1);
            el.textContent = pre + Math.round(target * (1 - Math.pow(1 - p, 3))).toLocaleString('en-US') + suf;
            if (p < 1) requestAnimationFrame(step);
          }
          requestAnimationFrame(step);
        });
      }, { threshold: 0 });
      stats.forEach(function (el) { sio.observe(el); });
    }
  }

  /* 2) 스텝 카드 순차 하이라이트 — 섹션이 보이는 동안 부드럽게 순환 */
  var steps = document.getElementById('steps');
  if (steps && !reduced && 'IntersectionObserver' in window) {
    var cards = steps.querySelectorAll('.step-card');
    if (cards.length) {
      var idx = 0, iv = null;
      function cycle() {
        cards.forEach(function (c, i) { c.classList.toggle('step-active', i === idx); });
        idx = (idx + 1) % cards.length;
      }
      var stio = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting && !iv) { cycle(); iv = setInterval(cycle, 2200); }
          else if (!en.isIntersecting && iv) {
            clearInterval(iv); iv = null;
            cards.forEach(function (c) { c.classList.remove('step-active'); });
          }
        });
      }, { threshold: 0.3 });
      stio.observe(steps);
    }
  }

  /* 3) 카드 3D 틸트 — 데스크톱(정밀 포인터)에서만 */
  if (!reduced && window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
    var tiltEls = document.querySelectorAll('.prod-card, .tier, .step-card');
    tiltEls.forEach(function (el) {
      el.addEventListener('mousemove', function (e) {
        var r = el.getBoundingClientRect();
        var rx = ((e.clientY - r.top) / r.height - 0.5) * -5;
        var ry = ((e.clientX - r.left) / r.width - 0.5) * 5;
        el.style.transform = 'perspective(800px) rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg) translateY(-4px)';
      });
      el.addEventListener('mouseleave', function () { el.style.transform = ''; });
    });
  }
})();
</script>
</body>
</html>`;
const FOOTER = FOOTER_AUDIT + FOOTER_BASE;
const FOOTER_MEGA = MEGA_CTA + FOOTER_BASE;

function badgeHtml(s) {
  if (!s.badge) return '';
  const cls = s.badgeStyle === 'green' ? 'badge badge-green' : s.badgeStyle === 'dark' ? 'badge badge-dark' : 'badge';
  return `<span class="${cls}">${s.badge}</span>`;
}

/* ---------- 서비스 카드 ----------
   카테고리별 색 포인트 + 아이콘 타일 + 딜리버리 칩. 호버 시 그라디언트 테두리와 화살표 슬라이드. */
const SVC_ICON = {
  'ai-marketing-report': '<path d="M4 19V5a2 2 0 0 1 2-2h8l6 6v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M14 3v6h6"/><path d="M8 15l2.5-3 2 2 3.5-4"/>',
  'review-qr-kit': '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3zM20 14v1M17 20h4M14 20v1"/>',
  'google-profile-optimization': '<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.6"/>',
  'local-listing-setup': '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"/>',
  'local-listing-care': '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
  'website': '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  'local-landing-pack': '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17l9 5 9-5"/>',
  'seo-blog-pack': '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/>',
  'seo-aio': '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/><path d="M11 8v6M8 11h6"/>',
  'ad-creative-pack': '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/>',
  'shortform-video': '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M10.5 9v6l5-3-5-3z"/>',
  'ads-setup': '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  'ads-management': '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  'review-reply': '<path d="M21 12a8 8 0 0 1-8 8H8l-5 3 1.5-4.5A8 8 0 1 1 21 12z"/><path d="M8.5 12h7M8.5 9h4"/>',
  'gbp-posting': '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M8 15h4"/>',
  'care-plan': '<path d="M12 3l8 3v6c0 5-3.5 8.5-8 9-4.5-.5-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
};
const SVC_CAT_LABEL = { expose: '검색·지도·AI', content: '콘텐츠·리뷰', ads: '광고', web: '웹사이트' };
function svcIcon(slug) {
  const d = SVC_ICON[slug] || '<circle cx="12" cy="12" r="8"/>';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}
/* ---------- 홈 서비스 카드: 결과물 미리보기 그림 + 납품 기간 막대 ----------
   그림은 기본으로 완성된 상태로 보이고, 카드가 화면 아래에 있을 때만 숨겼다가(.pv-arm) 들어오면 순서대로 나타난다(.pv-go).
   .pa = 튀어나오며 등장, .pb = 아래에서 자라남, .pl = 왼쪽에서 그어짐. --d = 지연 */
const PV_SVG = {
  'ai-marketing-report': `<path class="pv-bg" d="M24 56a26 26 0 0 1 52 0" /><path class="pv-arc pl" style="--d:.1s" pathLength="100" d="M24 56a26 26 0 0 1 52 0" /><text class="pv-num pa" style="--d:.5s" x="50" y="55" text-anchor="middle">72</text><g class="pa" style="--d:.7s"><rect class="pv-c" x="96" y="12" width="100" height="44" rx="8"/><rect class="pv-s pl" style="--d:.9s" x="106" y="22" width="62" height="6" rx="3"/><rect class="pv-m pl" style="--d:1s" x="106" y="33" width="80" height="5" rx="2.5"/><rect class="pv-m pl" style="--d:1.1s" x="106" y="43" width="50" height="5" rx="2.5"/></g><g class="pa" style="--d:1.2s"><rect class="pv-c" x="206" y="12" width="56" height="44" rx="8"/><text class="pv-t" x="234" y="32" text-anchor="middle">180일</text><text class="pv-t2" x="234" y="46" text-anchor="middle">실행 플랜</text></g>`,
  'review-qr-kit': `<path class="pv-c pa" style="--d:.05s" d="M18 58 L44 10 L70 58 Z"/><g class="pa" style="--d:.3s"><rect class="pv-s" x="36" y="30" width="7" height="7" rx="1"/><rect class="pv-s" x="46" y="30" width="7" height="7" rx="1"/><rect class="pv-s" x="36" y="40" width="7" height="7" rx="1"/><rect class="pv-a" x="46" y="40" width="7" height="7" rx="1"/></g><path class="pv-ln pl" style="--d:.5s" pathLength="100" d="M80 34 L120 34"/>${[0,1,2,3,4].map((i)=>`<g transform="translate(${132+i*26} 22)"><path class="pv-star pa" style="--d:${(0.7+i*0.12).toFixed(2)}s" d="M10 0l3 6.5 7 .8-5.2 4.7 1.5 7-6.3-3.6L3.7 19l1.5-7L0 7.3l7-.8z"/></g>`).join('')}<text class="pv-t2 pa" style="--d:1.4s" x="196" y="60" text-anchor="middle">스캔 → 리뷰 작성</text>`,
  'google-profile-optimization': `<path class="pv-pin pa" style="--d:.05s" d="M40 60s-18-17-18-30a18 18 0 0 1 36 0c0 13-18 30-18 30z"/><circle class="pv-dot" cx="40" cy="30" r="6"/><g class="pa" style="--d:.3s"><rect class="pv-c" x="78" y="6" width="190" height="56" rx="9"/></g>${['카테고리','영업시간','사진·소개'].map((t,i)=>`<g class="pa" style="--d:${(0.5+i*0.25).toFixed(2)}s"><circle class="pv-ok" cx="94" cy="${20+i*16}" r="5"/><path class="pv-ck" d="M91.5 ${20+i*16}l2 2 3.5-4"/><text class="pv-t3" x="106" y="${24+i*16}">${t}</text><rect class="pv-s pl" style="--d:${(0.6+i*0.25).toFixed(2)}s" x="170" y="${17+i*16}" width="${80-i*14}" height="6" rx="3"/></g>`).join('')}`,
  'local-listing-setup': ['Apple','Bing','Yelp','Nextdoor','Facebook','Yellow','한인록','+23'].map((t,i)=>`<g class="pa" style="--d:${(0.08*i).toFixed(2)}s"><rect class="pv-chip${i>5?' pv-chip-a':''}" x="${8+(i%4)*68}" y="${i<4?8:38}" width="62" height="24" rx="12"/><text class="pv-t3" x="${39+(i%4)*68}" y="${i<4?24:54}" text-anchor="middle">${t}</text></g>`).join(''),
  'local-listing-care': `${[0,1,2,3,4,5].map((i)=>`<rect class="pv-b${i===5?' pv-b-a':''} pb" style="--d:${(0.1*i).toFixed(2)}s" x="${14+i*30}" y="${52-(10+i*7)}" width="20" height="${10+i*7}" rx="4"/>`).join('')}<path class="pv-ax" d="M8 56 L196 56"/><g class="pa" style="--d:.8s"><rect class="pv-c" x="206" y="14" width="64" height="40" rx="9"/><text class="pv-num2" x="238" y="38" text-anchor="middle">+5곳</text><text class="pv-t2" x="238" y="50" text-anchor="middle">매달</text></g>`,
  'website': `<g class="pa" style="--d:.05s"><rect class="pv-c" x="8" y="6" width="170" height="56" rx="8"/><rect class="pv-bar" x="8" y="6" width="170" height="11" rx="8"/><circle class="pv-dot2" cx="17" cy="11.5" r="2"/><circle class="pv-dot2" cx="24" cy="11.5" r="2"/></g><rect class="pv-s pl" style="--d:.3s" x="18" y="24" width="90" height="8" rx="3"/><rect class="pv-m pl" style="--d:.45s" x="18" y="37" width="120" height="5" rx="2.5"/><rect class="pv-a2 pa" style="--d:.6s" x="18" y="48" width="44" height="9" rx="4.5"/><rect class="pv-m2 pa" style="--d:.7s" x="118" y="24" width="50" height="33" rx="5"/><g class="pa" style="--d:.9s"><rect class="pv-c" x="196" y="6" width="34" height="56" rx="7"/><rect class="pv-s" x="202" y="16" width="22" height="5" rx="2.5"/><rect class="pv-m2" x="202" y="26" width="22" height="16" rx="3"/><rect class="pv-a2" x="202" y="48" width="22" height="6" rx="3"/></g><text class="pv-t2 pa" style="--d:1.1s" x="254" y="38" text-anchor="middle">PC·폰</text>`,
  'local-landing-pack': [0,1,2].map((i)=>`<g class="pa" style="--d:${(0.15*i).toFixed(2)}s"><rect class="pv-c" x="${14+i*86}" y="8" width="74" height="52" rx="8"/><rect class="pv-pin2" x="${22+i*86}" y="16" width="20" height="6" rx="3"/><rect class="pv-s pl" style="--d:${(0.3+0.15*i).toFixed(2)}s" x="${22+i*86}" y="28" width="56" height="6" rx="3"/><rect class="pv-m pl" style="--d:${(0.4+0.15*i).toFixed(2)}s" x="${22+i*86}" y="40" width="44" height="5" rx="2.5"/><text class="pv-t2" x="${51+i*86}" y="56" text-anchor="middle">${['한인타운','풀러튼','어바인'][i]}</text></g>`).join(''),
  'seo-blog-pack': `<g class="pa" style="--d:.05s"><rect class="pv-c" x="10" y="6" width="150" height="56" rx="8"/></g><rect class="pv-s pl" style="--d:.25s" x="20" y="15" width="100" height="7" rx="3"/>${[0,1,2,3].map((i)=>`<rect class="pv-m pl" style="--d:${(0.4+i*0.15).toFixed(2)}s" x="20" y="${28+i*8}" width="${130-(i%2)*30}" height="4" rx="2"/>`).join('')}<path class="pv-ln pl" style="--d:1s" pathLength="100" d="M172 52 L196 40 L218 44 L262 14"/><circle class="pv-dot pa" style="--d:1.4s" cx="262" cy="14" r="4"/><text class="pv-t2 pa" style="--d:1.4s" x="214" y="62" text-anchor="middle">검색 유입</text>`,
  'seo-aio': `<g class="pa" style="--d:.05s"><rect class="pv-c" x="10" y="8" width="120" height="26" rx="13"/><text class="pv-t3" x="70" y="25" text-anchor="middle">한인 치과 추천?</text></g><g class="pa" style="--d:.5s"><rect class="pv-ai" x="80" y="38" width="188" height="24" rx="12"/><text class="pv-t4" x="94" y="54">AI: "○○치과가 가깝고…"</text></g><circle class="pv-dot pa" style="--d:.9s" cx="256" cy="50" r="5"/>`,
  'ad-creative-pack': `<g class="pa" style="--d:.05s"><rect class="pv-m2" x="14" y="10" width="48" height="48" rx="7"/><text class="pv-t2" x="38" y="38" text-anchor="middle">1:1</text></g><g class="pa" style="--d:.2s"><rect class="pv-m2" x="74" y="4" width="34" height="60" rx="7"/><text class="pv-t2" x="91" y="38" text-anchor="middle">9:16</text></g><g class="pa" style="--d:.35s"><rect class="pv-m2" x="120" y="16" width="84" height="44" rx="7"/><text class="pv-t2" x="162" y="42" text-anchor="middle">1.91:1</text></g><g class="pa" style="--d:.6s"><rect class="pv-c" x="216" y="16" width="54" height="36" rx="9"/><text class="pv-num2" x="243" y="38" text-anchor="middle">×10</text><text class="pv-t2" x="243" y="49" text-anchor="middle">매달</text></g>`,
  'shortform-video': `<g class="pa" style="--d:.05s"><rect class="pv-c" x="20" y="2" width="38" height="64" rx="8"/><rect class="pv-m2" x="25" y="8" width="28" height="44" rx="4"/><path class="pv-play" d="M35 23l10 7-10 7z"/></g><rect class="pv-m" x="25" y="57" width="28" height="3" rx="1.5"/><rect class="pv-s pl" style="--d:.4s" x="25" y="57" width="18" height="3" rx="1.5"/>${[0,1,2].map((i)=>`<g class="pa" style="--d:${(0.4+i*0.18).toFixed(2)}s"><rect class="pv-c" x="${76+i*64}" y="14" width="56" height="40" rx="8"/><text class="pv-t3" x="${104+i*64}" y="38" text-anchor="middle">${['릴스','틱톡','쇼츠'][i]}</text></g>`).join('')}`,
  'ads-setup': `${[24,17,10].map((r,i)=>`<circle class="pv-ring${i===2?' pv-ring-a':''} pa" style="--d:${(0.12*i).toFixed(2)}s" cx="40" cy="34" r="${r}"/>`).join('')}<circle class="pv-dot pa" style="--d:.45s" cx="40" cy="34" r="4"/>${['구글','메타','빙'].map((t,i)=>`<g class="pa" style="--d:${(0.55+i*0.15).toFixed(2)}s"><rect class="pv-chip${i===0?' pv-chip-a':''}" x="${84+i*62}" y="10" width="54" height="22" rx="11"/><text class="pv-t3" x="${111+i*62}" y="25" text-anchor="middle">${t}</text></g>`).join('')}<path class="pv-ln pl" style="--d:1s" pathLength="100" d="M84 48 L262 48"/><text class="pv-t2 pa" style="--d:1.2s" x="173" y="62" text-anchor="middle">전환 추적 연결</text>`,
  'ads-management': `${[0,1,2,3,4,5].map((i)=>`<rect class="pv-b${i===5?' pv-b-a':''} pb" style="--d:${(0.1*i).toFixed(2)}s" x="${14+i*34}" y="${54-(10+i*7)}" width="22" height="${10+i*7}" rx="4"/>`).join('')}<path class="pv-ax" d="M8 56 L218 56"/><path class="pv-cost pl" style="--d:.7s" pathLength="100" d="M25 10 L59 16 L93 24 L127 32 L161 38 L195 44"/><text class="pv-t2 pa" style="--d:1.2s" x="246" y="30" text-anchor="middle">문의 ↑</text><text class="pv-t2 pa" style="--d:1.3s" x="246" y="46" text-anchor="middle">비용 ↓</text>`,
  'review-reply': `${[0,1,2,3,4].map((i)=>`<g transform="translate(${12+i*20} 6) scale(.8)"><path class="pv-star pa" style="--d:${(0.08*i).toFixed(2)}s" d="M10 0l3 6.5 7 .8-5.2 4.7 1.5 7-6.3-3.6L3.7 19l1.5-7L0 7.3l7-.8z"/></g>`).join('')}<g class="pa" style="--d:.45s"><rect class="pv-c" x="10" y="26" width="120" height="34" rx="9"/><rect class="pv-m" x="20" y="36" width="96" height="5" rx="2.5"/><rect class="pv-m" x="20" y="46" width="70" height="5" rx="2.5"/></g><g class="pa" style="--d:.9s"><rect class="pv-ai" x="144" y="18" width="126" height="34" rx="9"/><text class="pv-t4" x="156" y="39">사장님 답글 ✓</text></g><text class="pv-t2 pa" style="--d:1.2s" x="207" y="64" text-anchor="middle">24시간 안에</text>`,
  'gbp-posting': `${[0,1,2,3,4,5,6].map((i)=>`<text class="pv-t2" x="${22+i*36}" y="14" text-anchor="middle">${'일월화수목금토'[i]}</text>`).join('')}${[0,1].map((r)=>[0,1,2,3,4,5,6].map((i)=>`<rect class="pv-cell" x="${8+i*36}" y="${20+r*24}" width="28" height="18" rx="5"/>`).join('')).join('')}${[[1,0],[4,0],[2,1],[5,1]].map(([i,r],k)=>`<rect class="pv-post pa" style="--d:${(0.2+k*0.18).toFixed(2)}s" x="${8+i*36}" y="${20+r*24}" width="28" height="18" rx="5"/>`).join('')}`,
  'care-plan': `<path class="pv-sh pa" style="--d:.05s" d="M40 6 L64 14 V34 C64 48 52 58 40 62 C28 58 16 48 16 34 V14 Z"/><path class="pv-ck2 pl" style="--d:.4s" pathLength="100" d="M29 34 L37 42 L52 26"/><path class="pv-pulse pl" style="--d:.6s" pathLength="100" d="M80 36 L118 36 L128 18 L140 52 L150 36 L262 36"/><text class="pv-t2 pa" style="--d:1.1s" x="200" y="60" text-anchor="middle">보안·백업·수정</text>`,
};

/* 납품 기간 막대 — 2주(영업일 10일)를 10칸으로. 반복 서비스는 점이 차례로 켜진다 */
function deliveryBar(d) {
  const seg = (n, half = 0) => Array.from({ length: 10 }, (_, i) => `<i class="${i < n ? 'f' : i < n + half ? 'h' : ''}" style="--d:${(0.06 * i).toFixed(2)}s"></i>`).join('');
  let m;
  if (d === '즉시') return `<span class="pd pd-now"><span class="pd-seg">${seg(10)}</span><b>결제 즉시 받음</b></span>`;
  if ((m = d.match(/(\d+)~(\d+)영업일/))) return `<span class="pd"><span class="pd-seg">${seg(+m[1], +m[2] - +m[1])}</span><b>영업일 ${m[1]}~${m[2]}일 뒤 받음</b></span>`;
  if ((m = d.match(/영업일 (\d+)일/))) return `<span class="pd"><span class="pd-seg">${seg(+m[1])}</span><b>영업일 ${m[1]}일 뒤 받음</b></span>`;
  return `<span class="pd pd-rep"><span class="pd-dots">${[0, 1, 2, 3].map((i) => `<i style="--d:${(0.3 * i).toFixed(1)}s"></i>`).join('')}</span><b>${d}</b></span>`;
}


/* 결과물 그림·납품 막대(.pv-grid 안의 카드): 카드마다 화면에 들어올 때 그린다.
   - 화면 아래에 있는 카드만 숨겼다가(.pv-arm) 들어오면 그린다(.pv-go). 3초 뒤 화면 안에 있는 카드는 무조건 보인다
   - 한꺼번에 들어온 카드는 줄 순서대로, 같은 줄은 왼쪽부터 조금씩 늦게(--o)
   - 마우스가 있으면 올릴 때, 터치 화면이면 카드가 화면 한가운데를 지날 때 한 번 더 그린다 */
const PV_JS = `<script>
(function () {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var cards = [];
  document.querySelectorAll('.pv-grid .prod-card').forEach(function (c) { if (c.querySelector('.pv, .pd')) cards.push(c); });
  if (!cards.length) return;
  var canHover = window.matchMedia && matchMedia('(hover: hover)').matches;
  function replay(c) { c.style.setProperty('--o', '0s'); c.classList.remove('pv-re'); void c.offsetWidth; c.classList.add('pv-re'); }
  function play(list) {
    list = list.filter(function (c) { return !c.classList.contains('pv-go'); });
    if (!list.length) return;
    list.sort(function (x, y) { var a = x.getBoundingClientRect(), b = y.getBoundingClientRect(); return (a.top - b.top) || (a.left - b.left); });
    var row = -1, col = 0, lastTop = null;
    list.forEach(function (c) {
      var t = Math.round(c.getBoundingClientRect().top);
      if (lastTop === null || Math.abs(t - lastTop) > 20) { row++; col = 0; lastTop = t; } else col++;
      c.style.setProperty('--o', (row * 0.35 + col * 0.15).toFixed(2) + 's');
      c.classList.add('pv-go'); c._pvAt = performance.now();
    });
  }
  if (!('IntersectionObserver' in window)) { play(cards); return; }
  cards.forEach(function (c) { if (c.getBoundingClientRect().top > innerHeight * 0.9) c.classList.add('pv-arm'); });
  play(cards.filter(function (c) { var r = c.getBoundingClientRect(); return !c.classList.contains('pv-arm') && r.bottom > 0 && r.height > 0; }));
  var io = new IntersectionObserver(function (es) {
    play(es.filter(function (e) { return e.isIntersecting; }).map(function (e) { return e.target; }));
  }, { threshold: 0.25 });
  cards.forEach(function (c) { io.observe(c); });
  setTimeout(function () {
    play(cards.filter(function (c) { var r = c.getBoundingClientRect(); return r.height > 0 && r.top < innerHeight && r.bottom > 0; }));
  }, 3000);
  if (canHover) {
    cards.forEach(function (c) { c.addEventListener('mouseenter', function () { if (c.classList.contains('pv-go')) replay(c); }); });
  } else {
    var mid = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var c = e.target;
        c._pvIn = e.isIntersecting;
        if (!e.isIntersecting || c._pvMid) return;
        var wait = c.classList.contains('pv-go') ? 900 - (performance.now() - (c._pvAt || 0)) : 900;
        if (wait > 0) { setTimeout(function () { if (c._pvIn && !c._pvMid && c.classList.contains('pv-go')) { c._pvMid = true; replay(c); } }, wait); return; }
        c._pvMid = true; replay(c);
      });
    }, { rootMargin: '-45% 0px -45% 0px' });
    cards.forEach(function (c) { mid.observe(c); });
  }
})();
</script>`;

function productCard(s, opts = {}) {
  const pick = opts.pick ? ' data-pick="1"' : '';
  return `
<a href="/service/${s.slug}/" class="prod-card prod-cat-${s.cat}" data-cat="${s.cat}"${pick}>
  ${opts.viz && PV_SVG[s.slug] ? '' : `<div class="prod-top"><span class="prod-ico">${svcIcon(s.slug)}</span>${badgeHtml(s)}</div>`}${opts.viz && PV_SVG[s.slug] ? `
  <div class="pv" aria-hidden="true"><svg viewBox="0 0 280 68" preserveAspectRatio="xMidYMid meet">${PV_SVG[s.slug]}</svg></div>` : ''}
  <h3 class="h3">${s.name}</h3>
  <p class="body-sm">${s.shortDescription}</p>
  <div class="price-row"><span class="price">${s.price}</span><span class="price-sub">${s.priceSub}</span></div>
  <div class="prod-foot">${opts.viz ? deliveryBar(s.delivery) : `<span class="prod-chip">${s.delivery}</span>`}<span class="card-cta">자세히 보기 <i>→</i></span></div>
</a>`;
}

/* 가격 문자열("$199", "$19/월", "$199~")에서 숫자만 추출 — 구조화 데이터의 offers.price 용 */
function priceToNumber(priceStr) {
  const m = String(priceStr).replace(/,/g, '').match(/\$([\d.]+)/);
  return m ? Number(m[1]) : null;
}

function breadcrumbList(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.url })),
  };
}

/* 화면에 보이는 브레드크럼 — breadcrumbList와 같은 items를 받아 스키마와 화면이 항상 일치하게 한다.
   기존 "← 목록" 링크 자리를 대신하므로 back-link 스타일을 그대로 물려받는다. */
function crumbsHtml(items) {
  const parts = items.map((it, i) => (i === items.length - 1
    ? `<span aria-current="page">${it.name}</span>`
    : `<a href="${it.url.replace(SITE.domain, '')}">${it.name}</a>`));
  return `<nav class="back-link crumbs" aria-label="현재 위치">${parts.join('<span class="crumbs-sep" aria-hidden="true">›</span>')}</nav>`;
}

/* ---------- 패키지 공통 ---------- */

/* ---------- 신뢰 조각: 보장 스트립 ----------
   결제 버튼 바로 아래와 가격 페이지 상단에 붙는 보장 칩. 문구는 이용약관(§3·§4·§5)과 일치해야 한다. */
function trustStrip(kind, opts = {}) {
  let chips;
  if (kind === 'one-time') {
    chips = ['작업 시작 전 전액 환불', '수정 1회 무료', opts.delivery ? `${opts.delivery} 딜리버리` : '영업일 기준 딜리버리', '결과물 소유권은 사장님', 'Stripe 안전결제'];
  } else if (kind === 'subscription') {
    chips = ['언제든 셀프 해지', '위약금·약정 없음', '수정 1회 무료', '전문가 검수 후 전달', 'Stripe 안전결제'];
  } else if (kind === 'package') {
    chips = ['장기 플랜 30일 만족 보장', '월간은 언제든 셀프 해지', '위약금 없음', '전문가 검수 후 전달', '안전 결제'];
  } else {
    chips = ['작업 시작 전 전액 환불', '장기 플랜 30일 보장', '수정 1회 무료', '언제든 셀프 해지', 'Stripe 안전결제'];
  }
  return `<ul class="trust-strip${opts.dark ? ' trust-strip-dark' : ''}${opts.compact ? ' trust-strip-compact' : ''}" aria-label="구매 보장">${chips.map((c) => `<li class="trust-chip">${c}</li>`).join('')}</ul>`;
}

/* ---------- 신뢰 조각: 직접 센 데이터 밴드 ----------
   data/surveys·data/reports에서 최신 수치를 읽어 홈에 노출한다. 숫자를 손으로 적지 않는다. */
function dataBandSection() {
  const surveys = loadSurveys().sort((a, b) => (a.asOf < b.asOf ? 1 : -1));
  const reports = loadReports().sort((a, b) => (a.asOf < b.asOf ? 1 : -1));
  /* 최신 리포트에 homeBand가 있으면 그 숫자를 쓴다(3호부터). 없으면 1호 설문 + 최신 리포트 마지막 수치 */
  const band = reports.find((r) => r.homeBand);
  let stats, link, asOf, note = '';
  let headline = '추정이 아니라, 직접 센 숫자입니다';
  let sub = '한인 업소의 온라인 실태를 한 곳씩 직접 확인해 공개합니다.';
  if (band) {
    stats = band.homeBand.stats.map((x) => ({ n: x.value, label: x.label }));
    link = { href: `/data/${band.slug}/`, text: '조사 결과 자세히 보기' };
    asOf = band.asOf;
    note = band.homeBand.note || '';
    headline = band.homeBand.headline || headline;
    sub = band.homeBand.sub || sub;
  } else {
    if (!surveys.length) return '';
    const s = surveys[0];
    stats = [
      { n: s.totals.businesses, label: '직접 한 곳씩 확인한 LA·OC 한인 업소' },
      { n: s.totals.noWebsite, label: '그중 검색으로 찾을 수 있는 자기 웹사이트가 없는 곳' },
    ];
    const r = reports[0];
    if (r && r.stats && r.stats.length) {
      const last = r.stats[r.stats.length - 1];
      const n = parseInt(String(last.value).replace(/[^0-9]/g, ''), 10);
      if (!Number.isNaN(n)) stats.push({ n, label: last.label });
    }
    link = { href: `/data/${s.slug}/`, text: (s.editorial && s.editorial.headline) || s.title };
    asOf = s.asOf;
  }
  return `
<section class="section data-band data-band-quiet">
  <div class="container">
    <p class="eyebrow">OUR OWN DATA</p>
    <h2 class="h2">${headline}</h2>
    ${sub.split('\n\n').map((t) => `<p class="data-band-sub">${t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</p>`).join('')}
    <div class="dcards" aria-label="직접 센 숫자">
      ${stats.map((x, i) => `<div class="dcard" style="background-image:url('${[SC_IMG.interior, SC_IMG.seafood, SC_IMG.galbi][i % 3]}')"><div class="dcard-glass"><div class="stat" data-count="${x.n}" data-suffix="곳">${x.n.toLocaleString('en-US')}곳</div><p class="stat-label">${x.label}</p></div></div>`).join('')}
    </div>
    ${note ? `<p class="data-band-sub" style="margin-top:18px;">${note}</p>` : ''}
    <div class="data-band-links">
      <a class="btn btn-ghost" href="${link.href}">${link.text} →</a>
      <a class="data-band-more" href="/data/">전체 데이터 리포트 →</a>
    </div>
    <p class="data-band-note">${asOf} 기준 · BizHigher 직접 점검 · 카드 배경은 연출 이미지입니다</p>
  </div>
</section>`;
}

/* ---------- 신뢰 조각: 결과물 미리보기 목업 ----------
   실제 고객 결과물이 아니라 HTML/CSS로 그린 "이렇게 생긴 것을 받는다" 예시다. 업체명은 가상("순두부 하우스").
   David가 실제 스크린샷을 보내면 같은 자리에 <img>로 교체하면 된다. */
function qrSvg(seed) {
  // 장식용 유사 QR — 실제 스캔되지 않는다. 결정적 난수로 빌드마다 같은 모양.
  const N = 21;
  let x = seed;
  const rnd = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
  const cells = [];
  const finder = (ox, oy) => {
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) {
      const edge = i === 0 || i === 6 || j === 0 || j === 6;
      const core = i >= 2 && i <= 4 && j >= 2 && j <= 4;
      if (edge || core) cells.push(`<rect x="${ox + j}" y="${oy + i}" width="1" height="1"/>`);
    }
  };
  finder(0, 0); finder(N - 7, 0); finder(0, N - 7);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const inF = (i < 8 && j < 8) || (i < 8 && j >= N - 8) || (i >= N - 8 && j < 8);
    if (!inF && rnd() < 0.42) cells.push(`<rect x="${j}" y="${i}" width="1" height="1"/>`);
  }
  return `<svg class="mk-qrsvg" viewBox="0 0 ${N} ${N}" aria-hidden="true" shape-rendering="crispEdges"><g fill="#0A1B4D">${cells.join('')}</g></svg>`;
}

const MOCKUPS = {
  'gbp-post': {
    title: '구글 프로필 게시물', sub: '매주 1~2건 · 이미지 + 한/영 캡션', for: ['gbp-posting', 'google-profile-optimization'],
    html: `<div class="mk mk-gbp">
  <div class="mk-row"><span class="mk-avatar">순</span><div class="mk-who"><b>순두부 하우스</b><small>구글 비즈니스 프로필 · 2일 전</small></div></div>
  <div class="mk-gbp-img" style="background-image:url('/showcase/galbi-sundubu-n.jpg')"><span>가을 신메뉴<br>갈비 순두부</span></div>
  <p class="mk-gbp-cap">찬바람 불 때 딱 — 갈비를 넣고 끓인 갈비 순두부가 나왔습니다. 매일 11시~9시, 가든그로브 Brookhurst St.</p>
  <span class="mk-pill">자세히 알아보기</span>
</div>` },
  'review-reply': {
    title: '리뷰 답글', sub: 'AI 초안 → 검수 → 24시간 내 게시', for: ['review-reply'],
    html: `<div class="mk mk-rv">
  <div class="mk-row"><span class="mk-avatar mk-avatar-g">J</span><div class="mk-who"><b>Jenny K.</b><small>리뷰 3개 · 사진 1장</small></div><span class="mk-stars">★★★★★</span></div>
  <p class="mk-rv-txt">순두부가 진짜 부드럽고 반찬이 매일 바뀌어요. 주차가 좀 어려운 게 유일한 단점.</p>
  <div class="mk-rv-reply"><b>사장님 답글</b><p>Jenny님, 반찬 칭찬 감사합니다! 주차는 건물 뒤편 공용 주차장이 저녁 6시 이후 무료이니 다음엔 그쪽을 이용해 보세요. 또 뵙겠습니다 😊</p></div>
</div>` },
  'qr-kit': {
    title: '리뷰 QR 테이블텐트', sub: '인쇄용 PDF · 포스터 · 카운터 스탠드', for: ['review-qr-kit'],
    html: `<div class="mk mk-tent">
  <p class="mk-tent-h">오늘 식사, 어떠셨나요?</p>
  <p class="mk-tent-s">30초 구글 리뷰로 알려주세요</p>
  ${qrSvg(20260918)}
  <p class="mk-tent-f">순두부 하우스 · 솔직한 후기면 충분합니다</p>
</div>` },
  website: {
    title: '원페이지 웹사이트', sub: '모바일 우선 · 전화·길찾기·메뉴 · 호스팅비 $0', for: ['website', 'care-plan'],
    html: `<div class="mk mk-phone">
  <div class="mk-web-hero" style="background-image:url('/showcase/lunch-interior.jpg')"><b>순두부 하우스</b><small>가든그로브 · 한식</small></div>
  <div class="mk-web-btns"><span>📞 전화</span><span>🗺 길찾기</span><span>📋 메뉴</span></div>
  <div class="mk-web-hours"><b>영업시간</b> 매일 11:00 – 21:00</div>
  <div class="mk-web-menu"><div><span>갈비 순두부</span><span>$16.95</span></div><div><span>해물 순두부</span><span>$14.95</span></div><div><span>돌솥비빔밥</span><span>$15.95</span></div></div>
</div>` },
  report: {
    title: '월간 성과 리포트', sub: '매달 초 · 조회·전화·길찾기 · 이번 달 한 일', for: ['seo-aio', 'ads-management', 'local-listing-care', 'gbp-posting'],
    html: `<div class="mk mk-rep">
  <div class="mk-rep-head"><b>9월 성과 리포트</b><small>순두부 하우스 · 구글 프로필</small></div>
  <div class="mk-kpis">
    <div><small>프로필 조회</small><b>2,314</b><i>▲ 18%</i></div>
    <div><small>전화 클릭</small><b>96</b><i>▲ 31%</i></div>
    <div><small>길찾기</small><b>187</b><i>▲ 22%</i></div>
  </div>
  <div class="mk-spark" aria-hidden="true">${[38, 44, 41, 52, 58, 55, 66, 72, 69, 80, 86, 92].map((h) => `<i style="height:${h}%"></i>`).join('')}</div>
  <p class="mk-rep-note">이번 달 한 일 — 게시물 8건 · 리뷰 답글 11건 · 사진 12장 · 등록 +5곳</p>
</div>` },
  ad: {
    title: '광고 소재', sub: '1080×1080 · 인스타·페북·구글 · 매달 10장', for: ['ad-creative-pack', 'ads-setup', 'ads-management'],
    html: `<div class="mk mk-ad">
  <div class="mk-ad-sq" style="background-image:url('/showcase/lunch-set.jpg')"><span class="mk-ad-k">LUNCH SPECIAL</span><b>점심 순두부 세트<br>$12.95</b><small>평일 11시–3시 · 가든그로브</small><span class="mk-ad-logo">순두부 하우스</span></div>
</div>` },
  listings: {
    title: '로컬 등록 현황표', sub: '30곳 등록 · 인증 진행 상황 공유', for: ['local-listing-setup', 'local-listing-care'],
    html: `<div class="mk mk-list">
  <div class="mk-rep-head"><b>로컬 등록 현황</b><small>순두부 하우스 · 30곳 중 23곳 완료</small></div>
  <ul>
    <li><span>Yelp</span><i class="ok">등록 완료</i></li>
    <li><span>Apple Business Connect</span><i class="ok">등록 완료</i></li>
    <li><span>Bing Places</span><i class="ok">등록 완료</i></li>
    <li><span>Nextdoor</span><i class="ok">등록 완료</i></li>
    <li><span>한인 업소록 2곳</span><i class="ok">등록 완료</i></li>
    <li><span>Yellow Pages</span><i class="wait">엽서 인증 대기</i></li>
  </ul>
</div>` },
  blog: {
    title: 'SEO 블로그 글', sub: '1,800자 이상 · 지역·업종 키워드 · 주 1편', for: ['seo-blog-pack', 'seo-aio', 'local-landing-pack'],
    html: `<div class="mk mk-blog">
  <span class="mk-tag">블로그 · 1,900자 · FAQ 스키마</span>
  <b class="mk-blog-t">가든그로브에서 순두부 맛집 고르는 법: 국물·두부·반찬 3가지 기준</b>
  <small>2026-09-22 · 순두부 하우스</small>
  <div class="mk-lines" aria-hidden="true"><i style="width:94%"></i><i style="width:88%"></i><i style="width:62%"></i></div>
  <p class="mk-blog-h">1. 국물 — 사골인지 멸치인지부터</p>
  <div class="mk-lines" aria-hidden="true"><i style="width:90%"></i><i style="width:76%"></i></div>
</div>` },
  video: {
    title: '숏폼 영상', sub: '세로형 15~30초 · 릴스·틱톡·쇼츠 · 자막 포함', for: ['shortform-video'],
    html: `<div class="mk mk-video">
  <div class="mk-vframe" style="background-image:url('/showcase/seafood-sundubu-n.jpg')"><span class="mk-vplay">▶</span><div class="mk-vcap"><b>갈비 순두부 끓는 15초</b><small>순두부 하우스 · 한/영 자막</small></div></div>
</div>` },
  profile: {
    title: '프로필 최적화 체크리스트', sub: '카테고리·설명·사진·영업시간 A부터 Z까지', for: ['google-profile-optimization'],
    html: `<div class="mk mk-prof">
  <div class="mk-rep-head"><b>프로필 최적화 완료 보고</b><small>순두부 하우스</small></div>
  <ul class="mk-check">
    <li class="done">기본 카테고리: 일반 음식점 → <b>한식당</b></li>
    <li class="done">보조 카테고리 3개 추가 (두부 전문 · 아시아 음식 · 테이크아웃)</li>
    <li class="done">설명 750자 · 지역·메뉴 키워드 7개 자연 삽입</li>
    <li class="done">사진 12장 업로드 · 대표 사진 교체</li>
    <li class="done">영업시간 · 공휴일 시간 설정</li>
    <li class="todo">손님이 자주 묻는 질문 10개의 답을 설명·서비스·속성에 반영 (사장님 확인 후)</li>
  </ul>
</div>` },
  'sample-report': {
    title: 'AI 마케팅 진단 리포트', sub: '실제 리포트 화면을 그대로 열어볼 수 있습니다', for: ['ai-marketing-report'], href: '/report/sample', cta: '샘플 리포트 열기 →',
    html: `<div class="mk mk-srep">
  <div class="mk-gauge"><b>65</b><small>/100</small></div>
  <div class="mk-srep-bars">
    <div><span>구글 노출</span><i><em style="width:80%"></em></i></div>
    <div><span>리뷰·평판</span><i><em style="width:40%"></em></i></div>
    <div><span>웹사이트</span><i><em style="width:100%"></em></i></div>
    <div><span>정보 완성도</span><i><em style="width:75%"></em></i></div>
    <div><span>경쟁사 대비</span><i><em style="width:30%"></em></i></div>
  </div>
</div>` },
};

function mockupCard(key, opts = {}) {
  const m = MOCKUPS[key];
  if (!m) return '';
  const href = m.href || (opts.linkService ? `/service/${opts.linkService}/` : '');
  const cta = m.cta || '서비스 보기 →';
  return `
<figure class="mk-card">
  <div class="mk-frame"><span class="mk-ex">예시</span>${m.html}</div>
  <figcaption class="mk-cap"><b>${m.title}</b><span>${m.sub}</span>${href ? `<a href="${href}">${cta}</a>` : ''}</figcaption>
</figure>`;
}

/* 서비스 상세용: 해당 서비스에 매핑된 목업 1~3개 */
function gallerySectionFor(s) {
  const keys = Object.keys(MOCKUPS).filter((k) => MOCKUPS[k].for.includes(s.slug)).slice(0, 3);
  if (!keys.length) return '';
  return `
    <h2 class="h2-left">결과물 미리보기</h2>
    <p class="mk-note">실제 결과물은 사장님 업소의 정보·사진·톤으로 제작됩니다. 아래는 형식과 완성도를 보여드리기 위한 예시입니다.</p>
    <div class="mk-grid mk-grid-${keys.length}">${keys.map((k) => mockupCard(k)).join('')}</div>`;
}

/* ---------- 결과물 쇼케이스 (홈) ----------
   큰 무대 하나 + 탭 5개. 각 탭은 실물 크기 장면 하나(폰·브라우저 프레임 + 실제 사진)와 "한 일" 칩 3개.
   사진은 src/showcase/ (가상 업체 "순두부 하우스"용 생성 이미지). 자동 넘김 6초, 호버·터치 시 정지. */
const SC_IMG = {
  galbi: '/showcase/galbi-sundubu-n.jpg', seafood: '/showcase/seafood-sundubu-n.jpg',
  bibimbap: '/showcase/dolsot-bibimbap-n.jpg', interior: '/showcase/interior.jpg',
  // 2026-11-07 David 선택 — 웹사이트 배경(점심 실내 + 순두부) · 점심 세트 광고 배경(쟁반 세트, 왼쪽 여백에 글자)
  lunchInterior: '/showcase/lunch-interior.jpg', lunchSet: '/showcase/lunch-set.jpg',
};
const SC_SCENES = [
  {
    key: 'profile', tab: '구글 프로필', tabSub: '사진 · 게시물 · 카테고리', service: 'google-profile-optimization',
    chips: ['사진 12장 추가 · 대표 사진 교체', '게시물 주 2회 자동 게시', '카테고리 "한식당"으로 교정'],
    html: `
<div class="sc-phone">
  <div class="sc-cover" style="background-image:url('${SC_IMG.interior}')"><video class="sc-cover-v" muted loop playsinline preload="none" poster="${SC_IMG.interior}" aria-hidden="true"><source src="/showcase/interior-loop.mp4" type="video/mp4"></video></div>
  <div class="sc-pbody">
    <div class="sc-pname">순두부 하우스</div>
    <div class="sc-prow"><b>4.6</b><span class="sc-stars">★★★★★</span><span class="sc-muted">(203)</span><span class="sc-dot">·</span><span class="sc-muted">한식당</span></div>
    <div class="sc-pmeta"><span class="sc-open">영업 중</span> · 오후 9:00에 영업 종료 · Garden Grove</div>
    <div class="sc-pbtns"><span>📞 전화</span><span>🧭 길찾기</span><span>🌐 웹사이트</span><span>🔖 저장</span></div>
    <div class="sc-pgrid">
      <i style="background-image:url('${SC_IMG.galbi}')"></i><i style="background-image:url('${SC_IMG.seafood}')"></i><i style="background-image:url('${SC_IMG.bibimbap}')"></i>
    </div>
    <div class="sc-post">
      <i style="background-image:url('${SC_IMG.galbi}')"></i>
      <div><b>가을 신메뉴 · 갈비 순두부</b><p>찬바람 불 때 딱 — 갈비를 넣고 끓인 갈비 순두부가 나왔습니다. 매일 11시~9시.</p><small>2일 전 · 게시물</small></div>
    </div>
  </div>
</div>` },
  {
    key: 'reviews', tab: '리뷰 관리', tabSub: '답글 · QR 요청 · 24시간', service: 'review-reply',
    chips: ['새 리뷰 24시간 내 답글', '별 1~3개는 사람이 먼저 검토', '테이블 QR로 자연스럽게 요청'],
    html: `
<div class="sc-phone sc-phone-rv">
  <div class="sc-pbody">
    <div class="sc-rvhead"><b>리뷰</b><span class="sc-muted">최신순</span></div>
    <div class="sc-rv">
      <div class="sc-rvtop"><span class="sc-av" style="background:#34A853">J</span><div><b>Jenny K.</b><small>리뷰 3개 · 사진 1장</small></div><span class="sc-stars">★★★★★</span></div>
      <p>순두부가 진짜 부드럽고 반찬이 매일 바뀌어요. 주차가 좀 어려운 게 유일한 단점.</p>
      <div class="sc-reply"><b>사장님 답글</b><p>Jenny님, 반찬 칭찬 감사합니다! 주차는 건물 뒤편 공용 주차장이 저녁 6시 이후 무료이니 다음엔 그쪽을 이용해 보세요 😊</p></div>
    </div>
    <div class="sc-rv">
      <div class="sc-rvtop"><span class="sc-av" style="background:#EA4335">M</span><div><b>Michael P.</b><small>리뷰 12개</small></div><span class="sc-stars">★★★★<i>★</i></span></div>
      <p>Seafood sundubu was excellent. Wait was ~15 min on Saturday night.</p>
      <div class="sc-reply"><b>사장님 답글</b><p>Thank you, Michael! Weekend evenings get busy — calling ahead gets you on the list. See you again soon.</p></div>
    </div>
  </div>
</div>
<div class="sc-side sc-tent">
  <p class="sc-tent-h">오늘 식사, 어떠셨나요?</p>
  <p class="sc-tent-s">30초 구글 리뷰로 알려주세요</p>
  ${qrSvg(20260918)}
  <p class="sc-tent-f">순두부 하우스 · 솔직한 후기면 충분합니다</p>
</div>` },
  {
    key: 'website', tab: '웹사이트', tabSub: '원페이지 · 모바일 우선 · 호스팅 $0', service: 'website',
    chips: ['영업일 3~7일 완성', '전화·길찾기·메뉴 한 화면', '호스팅비 $0 · 도메인만 부담'],
    html: `
<div class="sc-browser">
  <div class="sc-bbar"><i></i><i></i><i></i><span>sundubuhouse.com</span></div>
  <div class="sc-site">
    <div class="sc-shero" style="background-image:url('${SC_IMG.lunchInterior}')"><div><small>GARDEN GROVE · SINCE 2014</small><b>순두부 하우스</b><p>매일 끓이는 사골 육수, 매일 바뀌는 반찬</p><span class="sc-sbtn">📞 (714) 000-0000</span><span class="sc-sbtn sc-sbtn-g">🧭 길찾기</span></div></div>
    <div class="sc-smenu">
      <div><i style="background-image:url('${SC_IMG.galbi}')"></i><b>갈비 순두부</b><span>$16.95</span></div>
      <div><i style="background-image:url('${SC_IMG.seafood}')"></i><b>해물 순두부</b><span>$14.95</span></div>
      <div><i style="background-image:url('${SC_IMG.bibimbap}')"></i><b>돌솥비빔밥</b><span>$15.95</span></div>
    </div>
    <div class="sc-shours"><b>영업시간</b> 매일 11:00 – 21:00 <span class="sc-muted">· 12901 Brookhurst St, Garden Grove</span></div>
  </div>
</div>` },
  {
    key: 'ads', tab: '광고 소재 · 숏폼', tabSub: '매달 10장 · 영상 4편', service: 'ad-creative-pack',
    chips: ['인스타·페북·구글 규격 동시 납품', '세로형 15~30초 · 한/영 자막', '월초 기획안 승인 후 제작'],
    html: `
<div class="sc-ad" style="background-image:url('${SC_IMG.lunchSet}');background-position:72% center">
  <div class="sc-adtxt"><small>LUNCH SPECIAL · 평일 11–3시</small><b>점심 순두부 세트<br>$12.95</b><span>순두부 하우스 · 가든그로브</span></div>
</div>
<div class="sc-video" style="background-image:url('${SC_IMG.seafood}')">
  <span class="sc-play">▶</span>
  <div class="sc-vcap"><b>해물 순두부 끓는 15초</b><small>릴스 · 틱톡 · 쇼츠</small></div>
  <div class="sc-vbar"><i></i></div>
</div>` },
  {
    key: 'report', tab: '월간 리포트', tabSub: '조회 · 전화 · 길찾기 · 한 일', service: 'seo-aio',
    chips: ['매달 초 이메일로 도착', '숫자로 보는 전월 대비', '다음 달 계획까지 한 장에'],
    html: `
<div class="sc-rep">
  <div class="sc-rephead"><div><small>BIZHIGHER 월간 성과 리포트</small><b>2026년 9월 · 순두부 하우스</b></div><span class="sc-repbadge">전월 대비 ▲</span></div>
  <div class="sc-kpis">
    <div><small>프로필 조회</small><b>2,314</b><i>▲ 18%</i></div>
    <div><small>전화 클릭</small><b>96</b><i>▲ 31%</i></div>
    <div><small>길찾기</small><b>187</b><i>▲ 22%</i></div>
    <div><small>새 리뷰</small><b>14</b><i>▲ 9</i></div>
  </div>
  <div class="sc-chart"><div class="sc-bars">${[38, 44, 41, 52, 58, 55, 66, 72, 69, 80, 86, 92].map((h, i) => `<i style="height:${h}%" class="${i >= 9 ? 'hi' : ''}"></i>`).join('')}</div><div class="sc-axis"><span>10월</span><span>12월</span><span>2월</span><span>4월</span><span>6월</span><span>9월</span></div></div>
  <div class="sc-done"><b>이번 달 한 일</b><ul><li>게시물 8건 · 사진 12장</li><li>리뷰 답글 11건 (평균 6시간 내)</li><li>로컬 등록 +5곳 (누적 23곳)</li><li>웹사이트 메뉴·영업시간 갱신</li></ul></div>
</div>` },
];

/* ---------- 홈: 샘플 리포트 넘겨 보기 (2026-11-06 David 요청 — "이렇게 생긴 것을 받습니다" 자리) ----------
   data/sample-report.json(가상의 순두부 하우스·예시 수치) → scripts/sample-report.js 가 실제 고객 리포트와 같은 판형(_report.js)으로
   PDF·쪽 이미지(src/sample-report/)를 굽는다. 여기서는 쪽 이미지를 가로로 넘겨 보여주고, 전체는 /sample-report/ (noindex) 와 PDF.
   쪽은 JS 없이도 가로 스크롤로 다 보인다 — JS 는 버튼·목차·쪽 번호만 붙인다 */
/* 샘플 월간 리포트 쪽 목록(scripts/sample-report.js 가 만든 pages.json) — 쇼케이스 뒤쪽 장면으로 들어간다 */
function samplePages() {
  const f = path.join(__dirname, 'src', 'sample-report', 'pages.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : [];
}

function showcaseSection() {
  /* 2026-11-07 v5 — "이렇게 생긴 것을 받습니다" = 순두부 하우스 마케팅 포털.
     큰 카드 8장(결과물 4 + 월간 리포트 4)이 하나씩 날아와 포털의 제 칸에 박히며 작은 타일로 바뀌고, 사이사이 다른 결과물 타일 8개가 튀어나와
     포털을 채운다. 다 차면 포털이 화면 전체로 펼쳐진다(높이도 화면 비율에 맞춰 늘어나 빈 공간이 없다).
     카드 = 800×600 캔버스, 포털 = 1200px(폰 380px) 캔버스 — 둘 다 transform 으로만 움직인다.
     JS 없음·움직임 줄이기·낮은 화면 = 포털만 정적으로(타일 16개, 폰 12개) */
  const SCN = SC_SCENES.filter((x) => x.key !== 'report');
  const PAGES = samplePages();
  const pnum = (i) => (i === 0 ? '표지' : String(i).padStart(2, '0'));
  const ver = (f) => { try { return crypto.createHash('md5').update(fs.readFileSync(path.join(__dirname, 'src', 'sample-report', f))).digest('hex').slice(0, 8); } catch { return '1'; } };
  const repSrc = (p) => `/sample-report/${p.file}?v=${ver(p.file)}`;
  // 날아오는 큰 카드(8) → 포털 칸(area)
  const flying = [
    ...SCN.map((s) => ({ area: { profile: 'prof', reviews: 'rev', website: 'web', ads: 'ads' }[s.key], n: '', t: s.tab, sub: s.tabSub, page: false, body: `<div class="fx-in fx-scene-in">${s.html}</div><ul class="sc-chips fx-chips">${s.chips.map((c) => `<li class="sc-chip">${c}</li>`).join('')}</ul>` })),
    ...PAGES.slice(0, 4).map((p, i) => ({ area: `rep${i}`, t: p.title.split(' — ')[0].split(' · ').slice(0, 2).join(' · '), sub: '월간 리포트', page: true, body: `<div class="fx-in fx-page-in"><img src="${repSrc(p)}" alt="샘플 월간 리포트 ${pnum(i)} — ${escAttr(p.title)}" loading="lazy" decoding="async"></div>` })),
  ].filter((x) => x.area);
  flying.forEach((x, i) => { x.n = String(i + 1).padStart(2, '0'); });
  const cards = flying.map((it, k) => `
      <figure class="fx-card${it.page ? ' fx-is-page' : ''}" data-k="${k}" data-t="${escAttr(it.t)}" data-sub="${escAttr(it.sub)}" aria-hidden="true">
        <span class="fx-tag"><i>${it.n}</i>${it.page ? '리포트 · ' : ''}${it.t}</span>
        ${it.body}
      </figure>`).join('');
  const kOf = (area) => flying.findIndex((x) => x.area === area);

  // 포털 타일
  let grid = [];
  try { const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'sample-report.json'), 'utf8')); for (const s of d.sections || []) for (const b of s.blocks || []) if (b.grids) grid = b.grids.after; } catch {}
  const gcell = (v) => `<i class="${v <= 0 ? 'o' : v <= 3 ? 'a' : v <= 7 ? 'b' : v <= 12 ? 'c' : 'd'}"></i>`;
  const R = PAGES.map((p, i) => `<img class="fxp-cover" src="${repSrc(p)}" alt="" loading="lazy" decoding="async">`);
  const T = {
    web: ['웹사이트', `<div class="fxp-web"><div class="fxp-bro"><i></i><i></i><i></i><span>sundubuhouse.com</span></div><div class="fxp-hero" style="background-image:url('${SC_IMG.lunchInterior}')"><b>순두부 하우스</b><span>가든그로브 정통 순두부 · 매일 11시~9시</span><em>📞 전화하기</em></div><div class="fxp-th"><img src="${SC_IMG.galbi}" alt="" loading="lazy"><img src="${SC_IMG.seafood}" alt="" loading="lazy"><img src="${SC_IMG.bibimbap}" alt="" loading="lazy"></div></div>`],
    prof: ['구글 프로필', `<div class="fxp-prof"><div class="fxp-ph" style="background-image:url('${SC_IMG.interior}')"></div><b>순두부 하우스</b><span class="fxp-star">4.7 ★★★★★ <s>(148)</s></span><span class="fxp-open">영업 중 · 오후 9시 종료</span><div class="fxp-btns"><i>전화</i><i>길찾기</i><i>웹사이트</i></div><div class="fxp-th"><img src="${SC_IMG.galbi}" alt="" loading="lazy"><img src="${SC_IMG.seafood}" alt="" loading="lazy"><img src="${SC_IMG.bibimbap}" alt="" loading="lazy"></div><div class="fxp-post"><img src="${SC_IMG.galbi}" alt="" loading="lazy"><span><b>가을 신메뉴 · 갈비 순두부</b>2일 전 게시물</span></div></div>`],
    ads: ['광고 소재 · 숏폼', `<div class="fxp-ad" style="background-image:url('${SC_IMG.lunchSet}');background-position:75% center"><span class="fxp-adk">LUNCH SPECIAL</span><b>점심 순두부 세트</b><em>$12.95</em><i class="fxp-play">▶ 숏폼 15초</i></div>`],
    rev: ['리뷰 답글 27건 · 평균 19시간', `<div class="fxp-rev"><div><span class="fxp-av">J</span><p><b>Jenny K. <s>★★★★★</s></b>순두부가 진짜 부드럽고 반찬이 매일 바뀌어요.<em>사장님 답글 · Jenny님, 반찬 칭찬 감사합니다! 주차는 건물 뒤편을 이용해 주세요.</em></p></div><div><span class="fxp-av m">M</span><p><b>Michael P. <s>★★★★☆</s></b>Seafood sundubu was excellent. Wait was ~15 min.<em>Owner reply · Thank you, Michael! Calling ahead helps on weekends.</em></p></div></div>`],
    rep0: ['10월 월간 리포트', R[0] || ''],
    rep1: ['리포트 · 노출', R[1] || ''],
    rep2: ['리포트 · 손님 반응', R[2] || ''],
    rep3: ['리포트 · 경쟁·AI', R[3] || ''],
    score: ['진단 점수', `<div class="fxp-score"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="48" fill="none" stroke="#EEF1F6" stroke-width="12"/><circle cx="60" cy="60" r="48" fill="none" stroke="url(#fxg)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(2 * Math.PI * 48 * 0.86).toFixed(1)} 400" transform="rotate(-90 60 60)"/><defs><linearGradient id="fxg"><stop offset="0" stop-color="#14B8A6"/><stop offset="1" stop-color="#0A4DF5"/></linearGradient></defs><text x="60" y="68" text-anchor="middle">86</text></svg><span><s>48</s> → <b>86</b><em>+38</em></span></div>`],
    map: ['지도 3위 안 17/49', `<div class="fxp-map">${grid.length ? grid.map((r) => r.map(gcell).join('')).join('') : ''}</div><span class="fxp-kw">"korean tofu soup" · 반경 2마일</span>`],
    kpi: ['이번 달 손님 행동', `<div class="fxp-kpi"><div><b>112</b><span>전화</span><em>+20%</em></div><div><b>171</b><span>길찾기</span><em>+16%</em></div><div><b>83</b><span>웹사이트</span><em>+19%</em></div></div>`],
    blog: ['블로그 글 2편', `<div class="fxp-blog"><img src="/blog-img/ai-search-optimization-aio-cover.jpg" alt="" loading="lazy"><b>가든그로브 순두부, 처음 오신 분께 추천하는 3가지</b><span>10/14 발행 · 검색 유입 +38</span><b>비 오는 날 생각나는 해물 순두부 이야기</b><span>10/28 발행</span></div>`],
    list: ['로컬 등록처 30곳', `<div class="fxp-list">${['Google', 'Apple 지도', 'Bing', 'Yelp', 'Facebook', 'Nextdoor', '카카오맵', 'TripAdvisor'].map((x) => `<i>✓ ${x}</i>`).join('')}<i class="more">+22곳</i></div>`],
    ai: ['AI 검색에 나오나요', `<div class="fxp-ai"><span class="ok">✓ ChatGPT <em>2번째 추천</em></span><span class="ok">✓ Perplexity</span><span class="part">△ Gemini <em>영어 질문</em></span></div>`],
    cal: ['11월 게시 캘린더', `<div class="fxp-cal">${['일', '월', '화', '수', '목', '금', '토'].map((d) => `<b>${d}</b>`).join('')}${Array.from({ length: 30 }, (_, i) => `<i class="${[2, 5, 9, 12, 16, 19, 23, 26].includes(i + 1) ? 'p' : ''}${i + 1 === 27 ? ' h' : ''}">${i + 1}</i>`).join('')}</div>`],
    appr: ['고객 페이지', `<div class="fxp-appr"><span>승인 대기 1건</span><b>11월 게시물 캘린더 · 8건</b><div><i class="y">이대로 진행</i><i>수정 요청</i></div><em>7일 무응답이면 자동 승인</em></div>`],
  };
  const order = ['web', 'prof', 'ads', 'rep0', 'score', 'map', 'rev', 'kpi', 'blog', 'list', 'rep1', 'cal', 'ai', 'appr', 'rep2', 'rep3'];
  const tiles = order.filter((a) => T[a]).map((a) => { const k = kOf(a); return `<div class="fxp-t fxp-a-${a}${k >= 0 ? ' tgt' : ''}" style="grid-area:${a}"${k >= 0 ? ` data-k="${k}"` : ''}><span class="fxp-l">${T[a][0]}</span><div class="fxp-c">${T[a][1]}</div></div>`; }).join('');
  return `
<section class="section fx" id="showcase">
  <div class="fx-pin" id="fx-pin">
    <div class="fx-sticky" id="fx-sticky">
      <div class="container fx-head" id="fx-head">
        <p class="eyebrow">WHAT YOU GET</p>
        <h2 class="h2"><em>이렇게 생긴 것</em>을 받습니다</h2>
        <p class="mk-section-sub fx-sub">구글 프로필·리뷰·웹사이트·광고 소재, 블로그와 등록처, 그리고 매달 받는 리포트까지 — 한 달 동안 사장님 가게에 쌓이는 것들을 한 화면에 모았습니다.</p>
      </div>
      <div class="container fx-pwrap"><div class="fx-portal" id="fx-portal">
        <div class="fxp-bar"><span class="fxp-logo">B</span><b>순두부 하우스</b><span class="fxp-sub">마케팅 포털 · 2026년 10월</span><span class="fxp-count"><em id="fx-count">16</em> / <span id="fx-total">16</span></span></div>
        <div class="fxp-grid" id="fxp-grid">${tiles}</div>
      </div></div>
      <div class="fx-dim" id="fx-dim" aria-hidden="true"></div>
      <div class="fx-cap" id="fx-cap" aria-hidden="true"><b></b><span></span></div>
      <div class="fx-cards" id="fx-cards">${cards}</div>
      <div class="fx-final" id="fx-final">
        <p class="fx-final-t">한 달 동안 <b>이만큼 쌓입니다</b> — 결과물 · 리포트 · 고객 페이지까지</p>
        <div class="hero-ctas"><a class="btn btn-primary" href="/free-audit/">우리 가게 무료 진단 받기</a><a class="btn btn-ghost" href="/sample-report/" target="_blank" rel="noopener">월간 리포트 전체 보기 · PDF</a></div>
      </div>
    </div>
  </div>
  <div class="container"><p class="note-text">위 화면은 가상의 예시 업체 "순두부 하우스"와 예시 수치로 구성했습니다 · <a href="/report/sample" style="color:var(--blue-600);font-weight:700;">무료 진단 리포트 샘플 보기 →</a></p></div>
</section>
<script>
(function () {
  try {
    var pin = document.getElementById('fx-pin'), head = document.getElementById('fx-head'), portal = document.getElementById('fx-portal'), grid = document.getElementById('fxp-grid');
    var dim = document.getElementById('fx-dim'), cap = document.getElementById('fx-cap'), fin = document.getElementById('fx-final'), cnt = document.getElementById('fx-count'), tot = document.getElementById('fx-total');
    if (!pin || !portal) return;
    var tilesAll = Array.prototype.slice.call(grid.querySelectorAll('.fxp-t'));
    tot.textContent = String(tilesAll.filter(function (t) { return t.offsetParent !== null; }).length);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var cards = Array.prototype.slice.call(document.querySelectorAll('.fx-card'));
    var N = cards.length, CW = 800, CH = 600, A = [];
    var tgt = cards.map(function (c) { return grid.querySelector('.fxp-t[data-k="' + c.getAttribute('data-k') + '"]'); });
    var extras = [], cells = [], ok = false, desk = false, S = 380, F = 620, big, pS, pF, PW = 1200;
    function seg(v, a, b) { return Math.max(0, Math.min(1, (v - a) / (b - a))); }
    function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
    function lerp(a, b, t) { return a + (b - a) * t; }
    function fitR(x, y, w, h, cw, ch, top) { var s = Math.min(w / cw, h / ch); return { x: x + (w - cw * s) / 2, y: top ? y : y + (h - ch * s) / 2, s: s }; }
    function layout() {
      var vw = window.innerWidth, vh = window.innerHeight;
      desk = vw >= 992; ok = desk ? vh >= 640 : vh >= 600;
      pin.classList.toggle('fx-on', ok);
      if (!ok) { pin.style.height = ''; portal.style.cssText = ''; return; }
      // 폰은 포털 칸이 적다 — 칸이 숨은 카드는 날아오지 않는다
      A = []; cards.forEach(function (c, k) { if (tgt[k] && tgt[k].offsetParent !== null) A.push(k); });
      N = A.length;
      S = desk ? 380 : 300; F = desk ? 380 : 320;
      pin.style.height = 'calc(100vh + ' + (N * S + F) + 'px)';
      var c = head.getBoundingClientRect(), pad = desk ? 24 : 16, L = c.left + pad, W = c.width - pad * 2;
      var top = Math.round(head.offsetTop + head.offsetHeight + (desk ? 8 : 4)), bottom = vh - (desk ? 22 : 16);
      var fy = top, fh = bottom - top - (desk ? 92 : 112);
      PW = desk ? 1200 : 380;
      var PH = Math.round(Math.max(desk ? 560 : 620, Math.min(desk ? 900 : 1100, PW * fh / W)));
      portal.style.width = PW + 'px'; portal.style.height = PH + 'px';
      pF = fitR(L, fy, W, fh, PW, PH, false);
      // 포털은 처음부터 제자리(전체 크기)에서 비어 있다가 차오른다. 큰 카드는 그 위 가운데에 떠서 보였다가 제 칸으로 줄어든다
      pS = pF;
      if (desk) big = fitR(L + W * 0.13, fy + 6, W * 0.74, fh - 50, CW, CH, false);
      else big = fitR(L, fy + 10, W, Math.min(W * 0.75, fh - 60), CW, CH, false);
      cells = tgt.map(function (t) { return t ? { x: grid.offsetLeft + t.offsetLeft, y: grid.offsetTop + t.offsetTop, w: t.offsetWidth, h: t.offsetHeight } : null; });
      extras = tilesAll.filter(function (t) { return !t.classList.contains('tgt') && t.offsetParent !== null; });
      tot.textContent = String(extras.length + N);
      frame();
    }
    var vids = cards.map(function (cd) { return cd.querySelector('video'); });
    var raf = 0;
    function frame() {
      raf = 0; if (!ok) return;
      var d = -pin.getBoundingClientRect().top, TL = N * S;
      var q = ease(seg(d, TL, TL + F * 0.8));
      var P = { x: lerp(pS.x, pF.x, q), y: lerp(pS.y, pF.y, q), s: lerp(pS.s, pF.s, q) };
      portal.style.transform = 'translate(' + P.x.toFixed(1) + 'px,' + P.y.toFixed(1) + 'px) scale(' + P.s.toFixed(4) + ')';
      var on = 0, capK = -1, capA = 0, dimA = 0;
      cards.forEach(function (cd, k) {
        var j = A.indexOf(k);
        if (j < 0) { cd.style.opacity = '0'; cd.style.visibility = 'hidden'; return; }
        var t = (d - j * S) / S, cl = cells[k], op = 0, r = { x: big.x, y: big.y + 40, s: big.s * 1.04 };
        if (t >= 0 && t < 1 && cl) {
          var e = ease(seg(t, 0, 0.2)), f = ease(seg(t, 0.55, 1));
          var dst = fitR(P.x + cl.x * P.s, P.y + cl.y * P.s, cl.w * P.s, cl.h * P.s, CW, CH, false);
          var b0 = { x: big.x, y: big.y + 40 * (1 - e), s: big.s * (1.04 - 0.04 * e) };
          r = { x: lerp(b0.x, dst.x, f), y: lerp(b0.y, dst.y, f), s: lerp(b0.s, dst.s, f) };
          op = e * (1 - seg(t, 0.86, 1));
          dimA = Math.max(dimA, e * (1 - f));
          if (e > 0 && f < 1) { capK = k; capA = e * (1 - seg(t, 0.5, 0.65)); }
          if (vids[k] && t < 0.6 && vids[k].paused) vids[k].play().catch(function () {});
        }
        if (vids[k] && (t < 0 || t >= 0.6) && !vids[k].paused) vids[k].pause();
        var landed = t >= 0.9;
        if (tgt[k]) { tgt[k].classList.toggle('on', landed); if (landed) on++; }
        cd.style.opacity = op.toFixed(3);
        cd.style.visibility = op > 0 ? 'visible' : 'hidden';
        cd.style.transform = 'translate(' + r.x.toFixed(1) + 'px,' + r.y.toFixed(1) + 'px) scale(' + r.s.toFixed(4) + ')';
      });
      extras.forEach(function (t, j) { var o = d >= TL * (j + 0.6) / extras.length; t.classList.toggle('on', o); if (o) on++; });
      cnt.textContent = String(on);
      if (capK >= 0) { cap.firstChild.textContent = cards[capK].getAttribute('data-t'); cap.lastChild.textContent = cards[capK].getAttribute('data-sub'); }
      cap.style.opacity = String(capK >= 0 ? capA : 0);
      dim.style.opacity = dimA.toFixed(3);
      cap.style.left = big.x + 'px'; cap.style.top = (big.y + CH * big.s + 10) + 'px'; cap.style.width = CW * big.s + 'px';
      fin.style.opacity = String(seg(q, 0.6, 1));
      fin.style.pointerEvents = q > 0.8 ? 'auto' : 'none';
    }
    function onScroll() { if (!raf) raf = requestAnimationFrame(frame); }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', layout, { passive: true });
    layout();
    window.addEventListener('load', layout);
  } catch (e) { var p = document.getElementById('fx-pin'); if (p) { p.classList.remove('fx-on'); p.style.height = ''; } }
})();
</script>`;
}

const PERIODS = [
  { key: 'monthly', label: '월간', per: '/월', note: '매월 결제 · 언제든 취소' },
  { key: 'six', label: '6개월', per: '/월', months: 6, note: '6개월 선결제' },
  { key: 'annual', label: '12개월', per: '/월', months: 12, note: '12개월 선결제' },
  { key: 'installment', label: '12개월 약정 · 월 분납', per: '/월', months: 12, installment: true, note: '매달 결제 · 12개월 약정' },
];

function pkgConsultHref(pkg, periodLabel) {
  return `mailto:${SITE.email}?subject=${encodeURIComponent(`[플랜 신청] ${pkg.name} — ${periodLabel}`)}&body=${encodeURIComponent('업체명:\n연락처:\n웹사이트/구글 프로필 링크:\n궁금한 점:')}`;
}

/* ---------- 패키지 매트릭스 (홈 + 가격 페이지 공용) ----------
   주 버튼은 Stripe 결제 직결, 보조 링크로 상세 페이지. 카드가 결제 판단에 필요한 정보를 다 담는다.
   모션: 스크롤 진입 시 부채꼴 리빌, 인기 카드 회전 그라디언트 테두리, 기간 토글 시 가격 모핑. */
const PKG_WHO = {
  'local-starter': '처음 마케팅을 시작하는 가게 · 직원 없이 사장님이 직접 운영',
  'local-growth': '검색 유입을 본격적으로 늘리고 싶은 가게 · 가장 많이 선택',
  'local-premium': '광고까지 통째로 맡기고 매출 성장에 집중하고 싶은 가게',
};
/* 플랜별·기간별 무료 셋업 — data/services.json의 setupGifts.tiers에서 계산 */
function giftsFor(slug) {
  const t = (DATA.setupGifts.tiers || {})[slug] || { six: [], annualExtra: [] };
  const sum = (arr) => arr.reduce((s, i) => s + (i.value || 0), 0);
  const sixValue = sum(t.six), extraValue = sum(t.annualExtra);
  return { base: t.six, extra: t.annualExtra, sixValue, extraValue, annualValue: sixValue + extraValue };
}
function giftRange(period) {
  const vals = DATA.packages.map((p) => giftsFor(p.slug)[period === 'six' ? 'sixValue' : 'annualValue']);
  return { min: Math.min(...vals), max: Math.max(...vals) };
}
const fmtUsd = (n) => '$' + n.toLocaleString('en-US');

function packageMatrixSection(opts = {}) {
  const pkgsJson = JSON.stringify(DATA.packages.map((p) => {
    const g = giftsFor(p.slug);
    return { slug: p.slug, name: p.name, sum: p.sum, prices: p.prices, links: p.links || {}, gift: { six: g.sixValue, extra: g.extraValue, annual: g.annualValue } };
  }));
  const r6 = giftRange('six'), r12 = giftRange('annual');
  const cards = DATA.packages.map((p, idx) => {
    const price = p.prices.annual;
    const total = price * 12;
    const disc = Math.round((1 - price / p.sum) * 100);
    const save = p.sum - price;
    const g = giftsFor(p.slug);
    const href = (p.links && p.links.annual) || pkgConsultHref(p, '12개월');
    const lv = idx + 1;
    // 바로 아래 플랜에는 없는 항목 — 호버 시 시선을 끄는 애니메이션 대상
    const prevG = idx > 0 ? giftsFor(DATA.packages[idx - 1].slug) : null;
    const prevGiftNames = new Set(prevG ? [...prevG.base, ...prevG.extra].map((i) => i.name) : []);
    const shortName = p.name.replace(/^Local\s+/, '');
    const onlyTag = `<i class="pk-only-tag">${lv === DATA.packages.length ? shortName + '만' : shortName + '부터'}</i>`;
    const incLi = (i) => (idx > 0 && !/전체 포함/.test(i)) ? `<li class="pk-only">${i}${onlyTag}</li>` : `<li>${i}</li>`;
    const giftLi = (i) => `<li${idx > 0 && !prevGiftNames.has(i.name) ? ' class="pk-only"' : ''}><span>${i.name}${idx > 0 && !prevGiftNames.has(i.name) ? onlyTag : ''}${i.note ? ` <small>${i.note}</small>` : ''}</span><em>$${i.value}</em></li>`;
    const badge = p.popular ? '<div class="tier-badge">가장 인기</div>' : (lv === DATA.packages.length ? `<div class="tier-badge tier-badge-top">최대 셋업 선물 ${fmtUsd(g.annualValue)}</div>` : '');
    return `
      <div class="tier pk-card pk-lv-${lv} ${p.popular ? 'tier-pop' : ''}" data-slug="${p.slug}">
        ${badge}
        <div class="pk-head"><h3 class="h3">${p.name}</h3>${lv > 1 ? `<span class="pk-incl">${DATA.packages[idx - 1].name} 전체 포함</span>` : ''}</div>
        <p class="pk-who">${PKG_WHO[p.slug] || p.tagline}</p>
        <p class="pk-sum">개별 합계 <s>$${p.sum}/월</s> <span class="pk-disc">${disc}% 할인</span></p>
        <div class="tier-price">$<span class="pk-price" data-val="${price}">${price}</span><span class="tier-per">/월</span></div>
        <p class="pk-total">총 ${fmtUsd(total)} · 12개월 선결제</p>
        <p class="pk-save">매달 <b class="pk-save-m">$${save}</b> 절약 · 1년이면 <b class="pk-save-y">${fmtUsd(save * 12)}</b></p>
        <ul class="pk-list">${p.includes.map(incLi).join('')}</ul>
        <div class="pk-giftbox pk-gb-annual">
          <div class="pk-gift-h"><span>🎁 무료 셋업</span><b class="pk-gift-total" data-val="${g.annualValue}">${fmtUsd(g.annualValue)} 상당</b></div>
          <p class="pk-gift-none">월간 플랜에는 셋업 선물이 없습니다 · 6개월부터 <b>${fmtUsd(g.sixValue)}</b>, 12개월 <b>${fmtUsd(g.annualValue)}</b></p>
          <ul class="pk-gift-base">${g.base.map(giftLi).join('')}</ul>
          <div class="pk-gift-up">
            <div class="pk-gift-up-h"><span class="pk-gift-up-tag">12개월이면 추가로</span><b>+ ${fmtUsd(g.extraValue)}</b></div>
            <p class="pk-gift-up-note">월 분납은 2회차 납부 후 제작 · 선결제는 2개월차에 제작</p>
            <ul>${g.extra.map(giftLi).join('')}</ul>
            <button type="button" class="pk-gift-up-btn" data-period="annual">12개월로 바꾸고 ${fmtUsd(g.extraValue)} 더 받기 →</button>
          </div>
        </div>
        <a class="btn ${p.popular ? 'btn-primary' : 'btn-ghost'} btn-block pk-cta" href="${href}">지금 시작하기 · <span class="pk-cta-price">$${price}/월</span></a>
        <a class="pk-more" href="/package/${p.slug}/">플랜 자세히 보기 →</a>
      </div>`;
  }).join('');
  const title = opts.home ? '통째로 맡기면 <em>훨씬 저렴합니다</em>' : '우리 가게 마케팅, 통째로 맡기세요';
  const sub = opts.home
    ? '개별 구독을 합친 것보다 최대 58% 저렴하고, 플랜이 높을수록·기간이 길수록 무료 셋업이 커집니다. 견적 미팅 없이 지금 결제하면 오늘 시작됩니다.'
    : '';
  return `
<section class="section pkg-band plans-hero" id="plans">
  <div class="container">
    <p class="eyebrow">PLANS</p>
    <h2 class="h2">${title}</h2>
    ${sub ? `<p class="pkg-band-sub">${sub}</p>` : ''}
    <div class="period-toggle period-toggle-lg" id="period-toggle" role="tablist" aria-label="결제 주기">
      <button type="button" data-period="monthly"><b>월간</b><small>셋업 선물 없음</small></button>
      <button type="button" data-period="six"><b>6개월</b><small>셋업 ${fmtUsd(r6.min)}~${fmtUsd(r6.max)} 무료</small></button>
      <button type="button" data-period="annual" class="on"><b>12개월 선결제</b><small>셋업 ${fmtUsd(r12.min)}~${fmtUsd(r12.max)} 무료</small><i class="pt-best">최대 혜택</i></button>
      <button type="button" data-period="installment"><b>12개월 약정 · 월 분납</b><small>목돈 없이 · 셋업 동일</small></button>
    </div>
    <div class="gift-note" id="gift-note">🎁 <b>12개월 플랜 무료 셋업</b> — 프로필 최적화·리뷰 QR·로컬 등록부터 <b>웹사이트</b>까지, 플랜에 따라 <b>${fmtUsd(r12.min)}~${fmtUsd(r12.max)} 상당</b></div>
    <div class="grid3 pk-grid" id="pk-grid">${cards}</div>
    <ol class="pk-process" aria-label="주문 후 진행 과정">
      <li><b>1</b><span>결제</span><small>견적 미팅 없음</small></li>
      <li><b>2</b><span>5분 질문지</span><small>업소 정보·사진 전달</small></li>
      <li><b>3</b><span>1개월차 셋업 완료</span><small>프로필·QR·등록부터</small></li>
      <li><b>4</b><span>매달 초 성과 리포트</span><small>조회·전화·길찾기</small></li>
    </ol>
    ${trustStrip('package', { dark: true })}
    <p class="note-text">장기 플랜은 시작 후 30일 내 해지 시 잔여 금액 환불 (제공된 서비스·셋업은 정가 차감) · 월 분납은 12개월 약정 · 월간 플랜은 언제든 취소</p>
  </div>
</section>
<script>
(function () {
  var PKGS = ${pkgsJson};
  var R6 = ${JSON.stringify(r6)}, R12 = ${JSON.stringify(r12)};
  var CONSULT = ${JSON.stringify(Object.fromEntries(DATA.packages.map((p) => [p.slug, { monthly: pkgConsultHref(p, '월간'), six: pkgConsultHref(p, '6개월'), annual: pkgConsultHref(p, '12개월'), installment: pkgConsultHref(p, '12개월 약정 · 월 분납') }])))};
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var toggle = document.getElementById('period-toggle');
  var grid = document.getElementById('pk-grid');
  if (!toggle || !grid) return;
  var noteEl = document.getElementById('gift-note');
  var current = 'annual';
  function fmt(n) { return '$' + n.toLocaleString('en-US'); }
  function morph(el, to, suffix) {
    var from = parseInt(el.getAttribute('data-val') || '0', 10) || 0;
    el.setAttribute('data-val', to);
    suffix = suffix || '';
    if (reduced || from === to) { el.textContent = fmt(to) + suffix; return; }
    var start = null;
    function step(ts) {
      if (!start) start = ts;
      var p = Math.min((ts - start) / 400, 1);
      el.textContent = fmt(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)))) + suffix;
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function render(period) {
    var prev = current; current = period;
    PKGS.forEach(function (p) {
      var card = grid.querySelector('.pk-card[data-slug="' + p.slug + '"]');
      if (!card) return;
      var price = p.prices[period];
      var disc = Math.round((1 - price / p.sum) * 100);
      var save = p.sum - price;
      var pe = card.querySelector('.pk-price');
      pe.setAttribute('data-val', pe.textContent.replace(/[^0-9]/g, ''));
      (function (el, to) { var from = parseInt(el.getAttribute('data-val'), 10) || 0; if (reduced || from === to) { el.textContent = to; return; } var s0 = null; function st(ts) { if (!s0) s0 = ts; var q = Math.min((ts - s0) / 350, 1); el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - q, 3))); if (q < 1) requestAnimationFrame(st); } requestAnimationFrame(st); })(pe, price);
      card.querySelector('.pk-disc').textContent = disc + '% 할인';
      var months = period === 'six' ? 6 : (period === 'annual' || period === 'installment') ? 12 : 0;
      card.querySelector('.pk-total').textContent = period === 'installment'
        ? '매달 $' + price + ' × 12회 · 12개월 약정 (총 ' + fmt(price * 12) + ')'
        : months ? '총 ' + fmt(price * months) + ' · ' + (months === 6 ? '6개월' : '12개월') + ' 선결제'
        : '매월 결제 · 언제든 취소';
      card.querySelector('.pk-save-m').textContent = '$' + save;
      card.querySelector('.pk-save-y').textContent = fmt(save * 12);
      var gb = card.querySelector('.pk-giftbox');
      gb.classList.remove('pk-gb-monthly', 'pk-gb-six', 'pk-gb-annual', 'pk-gb-installment');
      gb.classList.add('pk-gb-' + period);
      var tot = card.querySelector('.pk-gift-total');
      var val = (period === 'annual' || period === 'installment') ? p.gift.annual : period === 'six' ? p.gift.six : 0;
      morph(tot, val, ' 상당');
      var up = card.querySelector('.pk-gift-up');
      if ((period === 'annual' || period === 'installment') && prev !== 'annual' && prev !== 'installment' && !reduced) { up.classList.remove('pk-pop'); void up.offsetWidth; up.classList.add('pk-pop'); }
      var upTag = card.querySelector('.pk-gift-up-tag');
      if (upTag) upTag.textContent = period === 'installment' ? '2회차 납부 후 추가로' : '12개월이면 추가로';
      var cta = card.querySelector('.pk-cta');
      cta.href = (p.links && p.links[period]) || CONSULT[p.slug][period];
      cta.querySelector('.pk-cta-price').textContent = '$' + price + '/월';
    });
    if (noteEl) {
      if (period === 'annual') noteEl.innerHTML = '🎁 <b>12개월 플랜 무료 셋업</b> — 프로필 최적화·리뷰 QR·로컬 등록부터 <b>웹사이트</b>까지, 플랜에 따라 <b>' + fmt(R12.min) + '~' + fmt(R12.max) + ' 상당</b>';
      else if (period === 'installment') noteEl.innerHTML = '💳 <b>목돈 없이 12개월 플랜</b> — 매달 나눠 내고 셋업 선물은 12개월 선결제와 <b>동일</b>(' + fmt(R12.min) + '~' + fmt(R12.max) + ' 상당). 웹사이트·랜딩페이지는 <b>2회차 납부 후</b> 제작됩니다';
      else if (period === 'six') noteEl.innerHTML = '🎁 <b>6개월 플랜 무료 셋업</b> — 프로필 최적화·리뷰 QR·로컬 등록, 플랜에 따라 <b>' + fmt(R6.min) + '~' + fmt(R6.max) + ' 상당</b> · 12개월로 바꾸면 <b>웹사이트와 랜딩페이지</b>가 추가됩니다';
      else noteEl.innerHTML = '💡 월간 플랜에는 셋업 선물이 없습니다 — 6개월부터 <b>' + fmt(R6.min) + '~</b>, 12개월이면 <b>' + fmt(R12.min) + '~' + fmt(R12.max) + '</b> 상당이 무료입니다';
    }
  }
  function setPeriod(period) {
    toggle.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-period') === period); });
    render(period);
  }
  toggle.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-period]');
    if (!btn) return;
    setPeriod(btn.getAttribute('data-period'));
  });
  grid.addEventListener('click', function (e) {
    var b = e.target.closest('.pk-gift-up-btn');
    if (!b) return;
    setPeriod(b.getAttribute('data-period'));
    if (toggle.scrollIntoView) toggle.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  });
  /* 부채꼴 리빌 — IO 지원 시에만 숨겼다가 등장, 3초 강제 표시 폴백 */
  if (!reduced && 'IntersectionObserver' in window) {
    var cards = grid.querySelectorAll('.pk-card');
    cards.forEach(function (c) { c.classList.add('pk-pre'); });
    var done = false;
    function show() { if (done) return; done = true; cards.forEach(function (c) { c.classList.remove('pk-pre'); c.classList.add('pk-in'); }); }
    var io = new IntersectionObserver(function (entries) {
      if (entries.some(function (en) { return en.isIntersecting; })) { show(); io.disconnect(); }
    }, { threshold: 0, rootMargin: '0px 0px -60px 0px' });
    cards.forEach(function (c) { io.observe(c); });
    setTimeout(show, 3000);
  }
  /* 터치 기기 — 호버가 없으니 화면 가운데 띠(위아래 40%씩 제외)를 지나는 카드에 .pk-live를 붙여 같은 효과를 낸다 */
  if (!reduced && 'IntersectionObserver' in window && window.matchMedia && window.matchMedia('(hover: none)').matches) {
    var live = null;
    var lio = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          if (live && live !== en.target) live.classList.remove('pk-live');
          live = en.target; live.classList.add('pk-live');
        } else if (en.target === live) {
          live.classList.remove('pk-live'); live = null;
        }
      });
    }, { threshold: 0, rootMargin: '-40% 0px -40% 0px' });
    grid.querySelectorAll('.pk-card').forEach(function (c) { lio.observe(c); });
  }
  /* 터치 기기 — "지금 시작하기" 파란 채움은 카드가 아니라 버튼 자체가 손가락 높이(화면 위에서 72%)까지 올라왔을 때.
     다시 아래로 내려가면 비운다 */
  if (!reduced && window.matchMedia && window.matchMedia('(hover: none)').matches) {
    var ctas = Array.prototype.slice.call(grid.querySelectorAll('.pk-cta.btn-ghost'));
    var ctaTick = false;
    function ctaUpd() {
      ctaTick = false;
      var line = window.innerHeight * 0.72;
      ctas.forEach(function (b) { var r = b.getBoundingClientRect(); b.classList.toggle('pk-cta-on', r.top < line && r.bottom > 0); });
    }
    window.addEventListener('scroll', function () { if (!ctaTick) { ctaTick = true; requestAnimationFrame(ctaUpd); } }, { passive: true });
    ctaUpd();
  }
})();
</script>`;
}

/* ---------- 페이지: 패키지 상세 ---------- */

function packagePage(p) {
  const g = giftsFor(p.slug);
  const guide = loadServiceGuide(p.slug, 'packages');
  const url = `${SITE.domain}/package/${p.slug}/`;
  const crumbs = [
    { name: '홈', url: `${SITE.domain}/` },
    { name: '가격', url: `${SITE.domain}/pricing/` },
    { name: `${p.name} 플랜`, url },
  ];
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Service',
      name: `${p.name} 플랜`,
      description: p.tagline,
      provider: ORG_MIN,
      areaServed: { '@type': 'Country', name: 'United States' },
      url,
      offers: PERIODS.map((per) => ({
        '@type': 'Offer',
        name: `${per.label} 결제`,
        price: p.prices[per.key],
        priceCurrency: 'USD',
        url,
        availability: 'https://schema.org/InStock',
        eligibleDuration: per.months ? { '@type': 'QuantitativeValue', value: per.months, unitCode: 'MON' } : undefined,
      })),
    },
    breadcrumbList(crumbs),
    ...(guide && guide.faqs.length ? [{
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: guide.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') } })),
    }] : []),
  ];
  const others = DATA.packages.filter((x) => x.slug !== p.slug);
  const rows = PERIODS.map((per) => {
    const price = p.prices[per.key];
    const months = per.months || 0;
    const totalTxt = per.installment ? `매달 $${price} × 12회 · 약정` : months ? `총 $${(price * months).toLocaleString('en-US')} 선결제` : '매월 결제 · 언제든 취소';
    const disc = Math.round((1 - price / p.sum) * 100);
    const href = (p.links && p.links[per.key]) || pkgConsultHref(p, per.label);
    const primary = per.key === 'annual';
    return `<a href="${href}" class="btn ${primary ? 'btn-primary' : 'btn-ghost'} btn-block">${per.label} — $${price}/월 <span class="pk-btn-sub">(${totalTxt} · ${disc}%↓)</span></a>`;
  }).join('');
  return head({
    title: `${p.name} 플랜 월 $${p.prices.annual}부터 — 한인 비즈니스 마케팅 패키지 | BizHigher`,
    description: `${p.tagline}. 월간 $${p.prices.monthly} · 6개월 $${p.prices.six}/월 · 12개월 $${p.prices.annual}/월, 장기 플랜은 셋업 무료 선물. 미국 한인 비즈니스를 위한 AI 광고회사의 정찰제 패키지.`,
    pathName: `/package/${p.slug}/`,
    jsonLd,
  }) + nav('pricing') + `
<header class="detail-head">
  <div class="container-narrow">
    ${crumbsHtml(crumbs)}
    ${p.popular ? '<span class="badge">가장 인기</span>' : '<span class="badge">플랜</span>'}
    <h1 class="detail-title">${p.name}</h1>
    <p class="detail-sub">${p.tagline}</p>
    <div class="pricebox">
      <div class="pricebox-row"><span class="pricebox-price">$${p.prices.annual}<span style="font-size:18px;font-weight:600;color:var(--ink-400);">/월</span></span><span class="pricebox-sub">12개월 기준 · 개별 합계 <s>$${p.sum}/월</s></span></div>
      ${rows}
      ${trustStrip('package', { dark: true })}
      <p class="pricebox-secure">🎁 6개월: 셋업 ${fmtUsd(g.sixValue)} 무료 · 12개월: 셋업 ${fmtUsd(g.annualValue)} 무료<br>장기 플랜 30일 만족 보장 — 해지 시 잔여 환불(제공분 정가 차감)</p>
    </div>
  </div>
</header>
<section class="detail-body">
  <div class="container-narrow">
    <h2 class="h2-left">플랜에 포함된 것</h2>
    <ul class="includes-list">${p.includes.map((i) => `<li>${i}</li>`).join('')}</ul>
    <h2 class="h2-left">장기 플랜 무료 셋업 <span class="h2-sub">6개월 ${fmtUsd(g.sixValue)} · 12개월 ${fmtUsd(g.annualValue)} 상당</span></h2>
    <ul class="includes-list">
      ${g.base.map((i) => `<li><b>6개월+</b> ${i.name} <span class="incl-val">$${i.value}</span>${i.note ? ` <small class="incl-note">${i.note}</small>` : ''}</li>`).join('')}
      ${g.extra.map((i) => `<li><b>12개월</b> ${i.name} <span class="incl-val">$${i.value}</span>${i.note ? ` <small class="incl-note">${i.note}</small>` : ''}</li>`).join('')}
    </ul>
    <div class="detail-desc">
      <p>온보딩 순서: 1개월차에 프로필 최적화·리뷰 QR·로컬 등록을 마치고, 2개월차에 웹사이트·지역 페이지를 제작합니다. 월간 서비스(포스팅·리뷰·소재 등)는 결제 직후 질문지 제출과 함께 바로 시작됩니다.</p>
      <p>모든 결과물은 전문가 검수 후 전달되며, 매달 초 성과 리포트로 진행 상황을 숫자로 확인하실 수 있습니다.</p>
    </div>
  </div>
</section>
${guide && guide.guide ? `
<section class="section svc-guide">
  <div class="container-narrow">
    <article class="post-body">${mdToHtml(guide.guide).html}</article>
  </div>
</section>` : ''}
${guide && guide.faqs.length ? `
<section class="section section-gray">
  <div class="container-narrow">
    <h2 class="h2">자주 묻는 질문</h2>
    ${guide.faqs.map((f, k) => `<details class="faq-item"${k === 0 ? ' open' : ''}><summary class="faq-q">${f.q}</summary><p class="faq-a">${mdToHtml(f.a).html.replace(/^<p>|<\/p>$/g, '')}</p></details>`).join('')}
  </div>
</section>` : ''}
<section class="section">
  <div class="container-narrow">
    <h2 class="h2-left">다른 플랜과 비교해 보기</h2>
    <div class="pk-others">${others.map((o) => `<a class="pk-other" href="/package/${o.slug}/"><b>${o.name}</b><span>월 $${o.prices.annual}부터</span><small>${PKG_WHO[o.slug] || o.tagline}</small></a>`).join('')}</div>
  </div>
</section>
<section class="cta-band">
  <div class="container center">
    <h2 class="cta-title">${p.name}, 지금 바로 시작할 수 있습니다</h2>
    <p class="cta-sub">견적 미팅도, 영업 전화도 없습니다 — 위에서 기간만 고르면 끝입니다.</p>
    <div class="hero-ctas"><a href="/pricing/#plans" class="btn btn-white">전체 플랜 비교하기</a></div>
  </div>
</section>
` + FOOTER;
}

/* ---------- 페이지: 홈 ---------- */

/* 홈 "검증된 경험" 띠 — 회사 소개(/about/)로 보내는 증거 한 줄. 숫자는 data/case-study.json */
function homeProofBand() {
  const pts = CASE.monthlyRevenue, max = Math.max(...pts.map((p) => p[1]));
  const W = 600, H = 150;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${(i * W / (pts.length - 1)).toFixed(1)},${(H - 6 - (p[1] / max) * (H - 16)).toFixed(1)}`).join('');
  return `<section class="hp-proof">
  <a class="container hp-proof-in" href="/about/">
    <div class="hp-proof-txt">
      <p class="eyebrow">PROVEN</p>
      <h2 class="h2">한 고객의 월 매출을<br><span class="grad">${krMoney(pts[0][1])} → ${krMoney(max)}</span></h2>
      <p>BizHigher 대표가 성과 기반으로 10년 넘게 맡았던 회사의 실제 Google Analytics 기록입니다. 누적 온라인 매출 <b>$${Math.round(CASE.totals.revenue).toLocaleString('en-US')}</b>. 그 방식을 이제 AI 에이전트로 여러분 가게에.</p>
      <span class="hp-proof-go">BizHigher를 만든 이유 보기 →</span>
    </div>
    <svg class="hp-proof-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="hpg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2F6BFF" stop-opacity=".5"/><stop offset="1" stop-color="#2F6BFF" stop-opacity="0"/></linearGradient></defs><path d="${d}L${W},${H}L0,${H}Z" fill="url(#hpg)"/><path d="${d}" fill="none" stroke="#22D3EE" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>
  </a>
</section>`;
}

function homePage(posts) {
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': ['Organization', 'ProfessionalService'],
      ...ORG_ENTITY,
      description: '미국 한인 비즈니스를 위한 AI 광고회사 — 구글 지도 노출, 리뷰 관리, SNS 포스팅, 웹사이트 제작, 광고 운영을 AI 자동화와 전문가 검수로 대행사 절반 이하 가격에 정찰제로 제공합니다.',
      slogan: SITE.tagline,
      areaServed: { '@type': 'Country', name: 'United States' },
      availableLanguage: ['Korean', 'English'],
      priceRange: '$19 - $999',
      knowsAbout: ['로컬 SEO', '구글 비즈니스 프로필 최적화', 'AI 검색 최적화(AIO)', '리뷰 관리', '웹사이트 제작', 'Google Ads', '한인 비즈니스 마케팅'],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': WEBSITE_ID,
      name: 'BizHigher',
      alternateName: ['비즈하이어', 'bizhigher.com'],
      url: `${SITE.domain}/`,
      inLanguage: 'ko',
      publisher: ORG_REF,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: DATA.faqs.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    },
  ];
  return head({
    title: 'BizHigher — 한인 비즈니스를 위한 AI 마케팅·광고회사 | 대행사 절반 이하 가격',
    description: 'AI가 만들고 광고 전문가가 검수합니다. 대행사 절반 이하 가격으로 10배 빠르게 — 견적 미팅 없는 정찰제. 미국 전역 한인 비즈니스를 위한 AI 광고회사.',
    pathName: '/',
    jsonLd,
  }) + nav('home') + `
<header class="hero hero-cine" id="cine-hero">
  <div class="hero-sticky" id="cine-sticky">
  <div class="cine-sky" aria-hidden="true"></div>
  <div class="cine-stage1" aria-hidden="true">
    <div class="cine-pins" id="cine-pins"></div>
    <div class="cine-origin" id="cine-origin">
      <div class="cine-ring cr1"></div>
      <div class="cine-ring cr2"></div>
      <div class="cine-ring cr3"></div>
      <div class="cine-ring cr4"></div>
      <div class="cine-seed" id="cine-seed"></div>
    </div>
    <div class="cine-center" id="cine-center">
      <div class="cine-word" id="cine-word">Biz<span class="grad" id="cine-higher">Higher</span></div>
      <p class="cine-tag">AI AUTOMATION MARKETING — 내 비즈니스를 한 단계 위로</p>
    </div>
    <div class="cine-beat" id="cine-b1">당신의 비즈니스를 <b>더 멀리,</b></div>
    <div class="cine-beat" id="cine-b2"><b>더 많은 손님에게.</b></div>
    <div class="cine-beat cine-beat-brand" id="cine-b3"><span class="grad">Biz, Higher.</span><small>내 비즈니스를 한 단계 위로</small></div>
    <div class="cine-hint">SCROLL<span class="cine-chev">⌄</span></div>
  </div>
  <div class="cine-stage2">
  <div class="container hero-grid">
    <div class="hero-copy">
      <span class="hero-badge">🇺🇸 한인 비즈니스를 위한 AI 광고회사</span>
      <h1 class="h1 h1-hero">광고 대행사 절반 이하의 가격으로,<br><span class="grad">10배 빠르게.</span></h1>
      <p class="hero-sub">AI가 만들고 광고 전문가가 검수합니다. 사람만 쓰는 회사보다 빠르고, 저렴하고, 24시간 쉬지 않습니다. 견적 미팅 없는 광고 마케팅, 지금 주문하세요.</p>
      <div class="hero-ctas">
        <a href="/free-audit/" class="btn btn-primary">무료 AI 진단 받기</a>
        <a href="/services/" class="btn btn-ghost">서비스 둘러보기</a>
      </div>
    </div>
    <div class="hero-demo">
      <div class="demo-card" id="demo-card" aria-hidden="true">
        <div class="demo-top"><span class="demo-dot"></span>AI 마케팅 진단 리포트<span class="demo-live">시연 예시</span></div>
        <div class="demo-name"><span id="dm-type"></span><span class="demo-caret"></span><span class="demo-ex">예시</span></div>
        <div class="demo-score-row">
          <div class="demo-ring" id="dm-ring"><div class="demo-ring-in"><b id="dm-score">0</b><small>/100</small></div></div>
          <div class="demo-bars">
            <div class="demo-bar"><span>구글 노출</span><div class="demo-track"><div class="demo-fill" data-w="82"></div></div><b>82</b></div>
            <div class="demo-bar"><span>리뷰·평판</span><div class="demo-track"><div class="demo-fill" data-w="61"></div></div><b>61</b></div>
            <div class="demo-bar"><span>웹사이트</span><div class="demo-track"><div class="demo-fill" data-w="45"></div></div><b>45</b></div>
            <div class="demo-bar"><span>SNS</span><div class="demo-track"><div class="demo-fill" data-w="38"></div></div><b>38</b></div>
            <div class="demo-bar"><span>경쟁사 대비</span><div class="demo-track"><div class="demo-fill" data-w="68"></div></div><b>68</b></div>
          </div>
        </div>
        <div class="demo-chips">
          <div class="demo-chip">🔎 경쟁사 대비 리뷰 32개 부족</div>
          <div class="demo-chip">📸 프로필 사진 6개월째 업데이트 없음</div>
        </div>
        <div class="demo-plan" id="dm-plan"><span id="dm-plan-txt">🚀 180일 실행 플랜 시작</span><i class="dm-tap" aria-hidden="true"></i></div>
        <div class="dm-flash" aria-hidden="true"></div>
        <div class="dm-stamp" aria-hidden="true"><small>MISSION CLEAR</small><b>180일 완료</b></div>
        <div class="dm-burst" aria-hidden="true">${Array.from({ length: 16 }, (_, i) => `<i style="--a:${i * 22.5}deg;--c:${['#0A4DF5', '#22D3EE', '#F59E0B', '#10B981', '#EF4444', '#8B5CF6'][i % 6]}"></i>`).join('')}</div>
      </div>
      <p class="demo-note"><span class="demo-scrub" id="dm-scrub" hidden>↓ 스크롤하면 180일이 흐릅니다</span>가상의 예시 업체로 구성한 시연 화면입니다 · <a href="/report/sample">실제 리포트 샘플 보기 →</a></p>
    </div>
  </div>
  <div class="marquee"><div class="marquee-track" id="mq-track">
    <span>식당</span><span>·</span><span>카페</span><span>·</span><span>베이커리</span><span>·</span><span>마켓</span><span>·</span><span>뷰티살롱</span><span>·</span><span>네일샵</span><span>·</span><span>스킨케어</span><span>·</span><span>마사지</span><span>·</span><span>안경점</span><span>·</span><span>치과</span><span>·</span><span>한의원</span><span>·</span><span>병원</span><span>·</span><span>약국</span><span>·</span><span>학원</span><span>·</span><span>태권도장</span><span>·</span><span>부동산</span><span>·</span><span>융자</span><span>·</span><span>보험</span><span>·</span><span>세무사</span><span>·</span><span>변호사</span><span>·</span><span>회계사</span><span>·</span><span>꽃집</span><span>·</span><span>사진관</span><span>·</span><span>세탁소</span><span>·</span><span>정비소</span><span>·</span><span>HVAC</span><span>·</span><span>이사·무빙</span><span>·</span><span>청소업체</span><span>·</span>
  </div></div>
  <div class="chan-row" aria-hidden="true">
    <span class="chan-label">당신의 가게가 발견되는 곳</span>
    <div class="chan-marquee"><div class="chan-track" id="chan-track">
      <span class="chan" style="--cdot:#4285F4">Google</span>
      <span class="chan" style="--cdot:#34A853;animation-delay:.4s">Google Maps</span>
      <span class="chan" style="--cdot:#03C75A;animation-delay:.8s">네이버</span>
      <span class="chan" style="--cdot:#0078D4;animation-delay:1.2s">Bing</span>
      <span class="chan" style="--cdot:#A2AAAD;animation-delay:1.6s">Apple Maps</span>
      <span class="chan" style="--cdot:#FEE500;animation-delay:2s">카카오맵</span>
      <span class="chan" style="--cdot:#33CCFF;animation-delay:2.4s">Waze</span>
      <span class="chan" style="--cdot:#10A37F;animation-delay:2.8s">ChatGPT</span>
      <span class="chan" style="--cdot:#4E82EE;animation-delay:3.2s">Gemini</span>
      <span class="chan" style="--cdot:#20B8CD;animation-delay:3.6s">Perplexity</span>
      <span class="chan" style="--cdot:#D97757;animation-delay:4s">Claude</span>
      <span class="chan" style="--cdot:#7B83EB;animation-delay:.2s">Copilot</span>
      <span class="chan" style="--cdot:#5AC8FA;animation-delay:.6s">Siri</span>
      <span class="chan" style="--cdot:#00CAFF;animation-delay:1s">Alexa</span>
      <span class="chan" style="--cdot:#EA4335;animation-delay:1.4s">Google Assistant</span>
      <span class="chan" style="--cdot:#E1306C;animation-delay:1.8s">Instagram</span>
      <span class="chan" style="--cdot:#1877F2;animation-delay:2.2s">Facebook</span>
      <span class="chan" style="--cdot:#FF0000;animation-delay:2.6s">YouTube</span>
      <span class="chan" style="--cdot:#69C9D0;animation-delay:3s">TikTok</span>
      <span class="chan" style="--cdot:#D32323;animation-delay:3.4s">Yelp</span>
      <span class="chan" style="--cdot:#8ED500;animation-delay:3.8s">Nextdoor</span>
      <span class="chan" style="--cdot:#34E0A1;animation-delay:4.1s">TripAdvisor</span>
    </div></div>
  </div>
  </div><!-- /cine-stage2 -->
  </div><!-- /hero-sticky -->
</header>
<script>
/* 시네마틱 히어로 v17.1 — i점 원점 리플 + 손님 신호 칩 + 3박자 메시지
   데스크톱(992px+)·모션 허용 시에만 활성. 실패·미지원 시 기본 히어로 그대로 표시 */
(function () {
  try {
    var hero = document.getElementById('cine-hero');
    if (!hero) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var narrow = window.matchMedia('(max-width: 991px)').matches;
    var sticky = document.getElementById('cine-sticky');
    var s1 = hero.querySelector('.cine-stage1');
    var s2 = hero.querySelector('.cine-stage2');
    var center = document.getElementById('cine-center');
    var higher = document.getElementById('cine-higher');
    var origin = document.getElementById('cine-origin');
    var seed = document.getElementById('cine-seed');
    var rings = hero.querySelectorAll('.cine-ring');
    var pinsWrap = document.getElementById('cine-pins');
    var beats = [document.getElementById('cine-b1'), document.getElementById('cine-b2'), document.getElementById('cine-b3')];
    if (!sticky || !s1 || !s2 || !center || !higher || !origin || !pinsWrap) return;

    /* 모바일/좁은 화면: 히어로 메인 카피는 데스크톱처럼 오버레이로 떠오르고,
       데모 카드·마퀴·채널만 스티키 종료 지점 바로 아래 일반 흐름으로 분리 (빈 구간 제거) */
    var track = hero;
    if (narrow) {
      track = document.createElement('div');
      track.className = 'cine-track';
      hero.insertBefore(track, sticky);
      track.appendChild(sticky);
      var flow = document.createElement('div');
      flow.className = 'cine-flow';
      ['.hero-demo', '.marquee', '.chan-row'].forEach(function (sel) {
        var el = s2.querySelector(sel);
        if (el) flow.appendChild(el);
      });
      hero.appendChild(flow);
      hero.classList.add('cine-narrow');
    }

    /* 손님 행동 신호 핀 — chip: 라벨 있는 신호, dot: 밀도용 글로우 핀 (x,y = 화면 %) */
    var PINS = [
      { x: 68, y: 26, label: '📞 전화 문의' },
      { x: 34, y: 34, label: '🧭 길찾기 +1' },
      { x: 80, y: 56, label: '⭐ 새 리뷰 5.0', edge: true },
      { x: 22, y: 62, label: '📅 예약 요청' },
      { x: 55, y: 80, label: '👀 프로필 조회 +12' },
      { x: 12, y: 24, label: '💬 "영업하나요?"', edge: true },
      { x: 45, y: 16 }, { x: 88, y: 34 }, { x: 90, y: 76 }, { x: 8, y: 46 },
      { x: 28, y: 82 }, { x: 70, y: 88 }, { x: 16, y: 78 }, { x: 84, y: 12 }, { x: 40, y: 60 },
    ];
    PINS.forEach(function (pn) {
      var el = document.createElement('div');
      el.className = 'cine-pin' + (pn.label ? ' cine-chip' : '') + (pn.edge ? ' edge' : '');
      el.style.left = pn.x + '%';
      el.style.top = pn.y + '%';
      el.innerHTML = pn.label ? '<i></i><span>' + pn.label + '</span>' : '<i></i>';
      pinsWrap.appendChild(el);
      pn.el = el;
    });

    var ox = 0, oy = 0, maxR = 1, seedPx = 22, ringBase = 1;
    function layout() {
      /* "Higher"의 i(인덱스 1) 글자 위 점 좌표를 실측해 원점으로 */
      var node = higher.firstChild;
      var range = document.createRange();
      range.setStart(node, 1); range.setEnd(node, 2);
      var ir = range.getBoundingClientRect();
      var sr = sticky.getBoundingClientRect();
      ox = ir.left - sr.left + ir.width * 0.56;
      /* i의 점(tittle) 중심: 폰트 어센트 박스 기준 상단에서 약 24% 지점 (실측 보정값) */
      oy = ir.top - sr.top + ir.height * 0.215;
      seedPx = Math.max(16, ir.width * 0.8);
      seed.style.width = seedPx + 'px'; seed.style.height = seedPx + 'px';
      origin.style.left = ox + 'px'; origin.style.top = oy + 'px';
      /* 낮 하늘의 해(빛) 위치 = i점 */
      sticky.style.setProperty('--ox', ox + 'px'); sticky.style.setProperty('--oy', oy + 'px');
      var w = sr.width, h = sr.height;
      maxR = Math.max(Math.hypot(ox, oy), Math.hypot(w - ox, oy), Math.hypot(ox, h - oy), Math.hypot(w - ox, h - oy));
      ringBase = rings[0] ? rings[0].offsetWidth : 200;
      PINS.forEach(function (pn) {
        pn.dist = Math.hypot(w * pn.x / 100 - ox, h * pn.y / 100 - oy);
      });
    }

    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function seg(p, a, b) { return clamp((p - a) / (b - a), 0, 1); }
    function beat(p, i1, i2, o1, o2) { return seg(p, i1, i2) * (1 - seg(p, o1, o2)); }
    var ticking = false;
    function frame() {
      ticking = false;
      var r = track.getBoundingClientRect();
      var total = r.height - window.innerHeight;
      var scrolled = -r.top, vh = window.innerHeight;
      /* 데스크톱(v45): 트랙 450vh = 기존 연출 240vh + 데모 스크럽 112vh(214→326vh) + 마무리 축소 24vh. 좁은 화면은 기존 그대로 */
      var base = narrow ? total : Math.min(total, vh * 2.4);
      var p = base > 0 ? clamp(scrolled / base, 0, 1) : 1;
      var demoP = narrow ? 0 : seg(scrolled, vh * 2.14, total - vh * 0.40);
      if (window.__bhDemoScrub && !narrow) window.__bhDemoScrub(demoP);

      /* 워드마크: i점만 남기고 일찍 퇴장 */
      center.style.opacity = String(1 - seg(p, 0.06, 0.18));
      center.style.transform = 'scale(' + (1 + seg(p, 0, 0.2) * 0.12) + ')';

      /* 씨앗 점: 깨어나서 커지다가 파동에 자리를 내줌 */
      var wake = seg(p, 0.03, 0.16);
      seed.style.transform = 'translate(-50%,-50%) scale(' + (1 + wake * 7) + ')';
      seed.style.opacity = String(0.95 * (1 - seg(p, 0.3, 0.44)));

      /* 파동 링 4개 — 순차 확장, 퍼질수록 옅어짐 */
      var grow = seg(p, 0.06, 0.56);
      var radius = grow * maxR * 1.08;

      /* 밤 → 낮 (2026-11-06): 파동이 퍼지는 만큼 하늘이 밝아지고, 파동이 다 퍼지면(=메인 카피·진단 카드 전) 환한 낮.
         --day 는 하늘 레이어 불투명도, --ink 는 글자·칩이 밝은 배경용으로 뒤집히는 정도 */
      var day = grow * grow * (3 - 2 * grow);
      var ink = seg(day, 0.38, 0.68); ink = ink * ink * (3 - 2 * ink);
      hero.style.setProperty('--day', day.toFixed(3));
      hero.style.setProperty('--ink', ink.toFixed(3));
      rings.forEach(function (rg, i) {
        var rp = clamp(grow * 1.35 - i * 0.17, 0, 1);
        var sc = Math.max(0.02, rp * (2.15 * maxR) / ringBase);
        rg.style.transform = 'translate(-50%,-50%) scale(' + sc + ')';
        rg.style.opacity = String(rp > 0 ? 0.65 * (1 - rp) + 0.05 : 0);
      });

      /* 신호 핀 점등 — 파동이 닿는 순서대로 (되감으면 역순 소등) */
      PINS.forEach(function (pn) {
        pn.el.classList.toggle('lit', radius >= pn.dist && p < 0.74);
      });

      /* 3박자 메시지 (1·2박자) */
      beats[0].style.opacity = String(beat(p, 0.18, 0.24, 0.32, 0.38));
      beats[1].style.opacity = String(beat(p, 0.36, 0.42, 0.5, 0.56));
      [0, 1].forEach(function (i) {
        var bp = [seg(p, 0.18, 0.24), seg(p, 0.36, 0.42)][i];
        beats[i].style.transform = 'translate(-50%,-50%) translateY(' + (22 * (1 - bp)) + 'px)';
      });

      /* 3박자(Biz, Higher.) — 등장 후 좌상단 네비 로고로 날아가 도킹 */
      var bIn = seg(p, 0.54, 0.6);
      var f = seg(p, 0.66, 0.78);
      var fe = f * f * (3 - 2 * f); /* smoothstep */
      var b3 = beats[2];
      var logo = document.querySelector('.nav .logo');
      var dx = 0, dy = 0;
      if (logo && f > 0) {
        var lr = logo.getBoundingClientRect();
        dx = (lr.left + lr.width / 2 - window.innerWidth / 2) * fe;
        dy = (lr.top + lr.height / 2 - window.innerHeight / 2) * fe;
      }
      var sc3 = 1 - fe * 0.85;
      b3.style.opacity = String(bIn * (1 - seg(f, 0.88, 1)));
      b3.style.transform = 'translate(calc(-50% + ' + dx.toFixed(1) + 'px), calc(-50% + ' + dy.toFixed(1) + 'px)) translateY(' + (22 * (1 - bIn) * (1 - fe)) + 'px) scale(' + sc3.toFixed(3) + ')';
      var b3small = b3.querySelector('small');
      if (b3small) b3small.style.opacity = String(1 - seg(p, 0.64, 0.68));
      /* 도킹 순간 로고 반짝 */
      if (logo) {
        if (f >= 1 && !window.__bhDocked) {
          window.__bhDocked = true;
          logo.classList.add('logo-pop');
          setTimeout(function () { logo.classList.remove('logo-pop'); }, 800);
        } else if (f < 0.9) { window.__bhDocked = false; }
      }

      /* 스테이지1 → 스테이지2 전환 (모든 화면 동일 타이밍) */
      s1.style.opacity = String(1 - seg(p, 0.74, 0.84));
      s1.style.visibility = p > 0.86 ? 'hidden' : 'visible';
      var e2 = seg(p, 0.74, 0.88);
      s2.style.opacity = String(e2);
      s2.style.transform = 'translateY(' + (44 * (1 - e2)) + 'px)';
      s2.style.pointerEvents = e2 > 0.5 ? 'auto' : 'none';

      /* 마무리 축소 — 데스크톱은 트랙 맨 끝 24vh, 좁은 화면은 기존 비율 */
      var e3 = narrow ? seg(p, 0.92, 1) : seg(scrolled, total - vh * 0.40, total);
      /* 접히는 순간 데모 카드에 '미션 클리어' 도장 → 12개월 연장 클릭(2026-11-07) */
      if (window.__bhDemoFold && !narrow) window.__bhDemoFold(e3);
      sticky.style.transform = 'scale(' + (1 - 0.05 * e3) + ')';
      sticky.style.borderRadius = (36 * e3) + 'px';
    }
    function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
    hero.classList.add('cine-on');
    layout();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { layout(); onScroll(); }, { passive: true });
    frame();
  } catch (e) {
    var h = document.getElementById('cine-hero');
    if (h) h.classList.remove('cine-on');
  }
})();
</script>
<script>
/* 히어로 라이브 리포트 데모 — reduced-motion이면 완성 상태로 정적 표시 */
(function () {
  // 마퀴 무한 루프용 콘텐츠 복제 — 트랙이 화면 폭의 2배 이상이 될 때까지 (초와이드 대응)
  ['mq-track', 'chan-track'].forEach(function (id) {
    var t = document.getElementById(id);
    if (!t) return;
    var unit = t.innerHTML;
    var guard = 0;
    while (t.scrollWidth < window.innerWidth * 2 && guard < 6) { t.innerHTML += unit; guard++; }
    t.innerHTML += t.innerHTML; // 최종 2배 — translateX(-50%) 루프 기준
  });
  var typeEl = document.getElementById('dm-type');
  if (!typeEl) return;
  var scoreEl = document.getElementById('dm-score');
  var ring = document.getElementById('dm-ring');
  var fills = Array.prototype.slice.call(document.querySelectorAll('.demo-fill'));
  var fillNums = Array.prototype.slice.call(document.querySelectorAll('.demo-bar > b'));
  var chips = Array.prototype.slice.call(document.querySelectorAll('.demo-chip'));
  var planBtn = document.getElementById('dm-plan');
  var planTxt = document.getElementById('dm-plan-txt');
  var cardEl = document.getElementById('demo-card');
  /* 2026-11-07 — 180일 완료 순간: 도장이 쿵 박히고(카드 흔들림·번쩍·폭죽) → 버튼이 "12개월로 연장"으로 바뀌어 눌리며 끝난다.
     f(0~1): 0.04 넘으면 도장(.dm-slam, CSS 애니메이션은 한 번만 재생), 0.5 연장 버튼, 0.62 누름, 0.74 연장 완료. 되감으면 되돌아간다 */
  var foldStage = -1;
  function demoFold(f) {
    if (!cardEl || !planBtn) return;
    var st = f < 0.04 ? 0 : f < 0.5 ? 1 : f < 0.62 ? 2 : f < 0.74 ? 3 : 4;
    if (st === foldStage) return; foldStage = st;
    cardEl.classList.toggle('dm-slam', st >= 1 && st < 2);
    cardEl.classList.toggle('dm-cleared', st >= 1);
    planBtn.classList.toggle('renew', st >= 2);
    planBtn.classList.toggle('renew-press', st === 3);
    planBtn.classList.toggle('renew-done', st >= 4);
    if (st >= 4) planTxt.textContent = '✓ 12개월 연장 완료 · 다음 180일 시작';
    else if (st >= 2) planTxt.textContent = '🔁 12개월 플랜으로 연장하기';
    else if (st >= 1) planTxt.textContent = '✓ 180일 실행 플랜 완료';
  }
  window.__bhDemoFold = function (f) { demoFold(f); };
  // 비포/애프터 스토리 — 형편없는 진단 → 플랜 시작 버튼 클릭 → 180일 뒤 극적 반전
  var BIZ = [
    // 업체명은 전부 가상 — 카드 라벨 "시연 예시"와 이름 옆 .demo-ex 태그가 가상임을 알린다
    { name: '가든그로브 안경점', s0: 41, s1: 94, b0: [48, 34, 45, 22, 39], b1: [96, 91, 88, 82, 95],
      prob: ['🔎 경쟁사 대비 리뷰 32개 부족', '📸 프로필 사진 6개월째 업데이트 없음'],
      win:  ['⭐ 리뷰 수 동네 안경점 중 1위', '📸 매주 새 사진·게시물 자동 업로드'] },
    { name: '애틀랜타 수학학원', s0: 29, s1: 92, b0: [31, 42, 25, 12, 33], b1: [93, 89, 86, 90, 88],
      prob: ['🏷️ 구글 카테고리 "일반 학교"로 잘못 분류', '📱 SNS 계정 없음 — 학부모 접점 부재'],
      win:  ['🏷️ "수학학원" 지도 검색 최상단 노출', '📱 인스타 학부모 팔로워 꾸준히 증가'] },
    { name: '달라스 한식당', s0: 37, s1: 95, b0: [44, 51, 18, 35, 40], b1: [97, 94, 90, 87, 93],
      prob: ['🌐 웹사이트 없음 — 메뉴·영업시간 못 찾음', '🔎 "korean bbq near me" 순위권 밖'],
      win:  ['🌐 예약되는 웹사이트 — 메뉴·영업시간 한눈에', '🔎 "korean bbq near me" 첫 화면 노출'] },
    { name: 'LA 네일살롱', s0: 33, s1: 91, b0: [38, 29, 30, 41, 35], b1: [92, 90, 85, 94, 89],
      prob: ['💬 미답글 리뷰 9개 — 신뢰도 하락 요인', '📉 신규 손님 문의가 뜸함'],
      win:  ['💬 모든 리뷰 24시간 내 답글', '📈 신규 문의 매달 꾸준히 증가'] },
  ];
  var bi = 0;
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function setBars(vals, animate) {
    fills.forEach(function (f, i) {
      f.setAttribute('data-w', vals[i]);
      if (animate) f.style.width = vals[i] + '%';
    });
    fillNums.forEach(function (n, i) { n.textContent = vals[i]; });
  }
  function setChips(texts, ok, show) {
    chips.forEach(function (c, i) {
      c.textContent = texts[i];
      c.classList.toggle('demo-chip-ok', !!ok);
      c.classList.toggle('demo-chip-warn', !ok);
      if (show) c.classList.add('show');
    });
  }
  function countScore(from, to, ms) {
    var start = null;
    function step(ts) {
      if (!start) start = ts;
      var p = Math.min((ts - start) / ms, 1);
      var v = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      scoreEl.textContent = v;
      if (ring) ring.style.setProperty('--p', v);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function setFinal() {
    var b = BIZ[0];
    typeEl.textContent = b.name;
    if (typeEl.parentNode) typeEl.parentNode.classList.add('named');
    scoreEl.textContent = b.s1;
    if (ring) ring.style.setProperty('--p', b.s1);
    setBars(b.b1, true);
    setChips(b.win, true, true);
    if (planBtn) { planBtn.classList.add('show', 'done'); }
    if (cardEl) cardEl.classList.add('dm-cleared');
    if (planBtn) { planBtn.classList.add('renew', 'renew-done'); planTxt.textContent = '✓ 12개월 연장 완료 · 다음 180일 시작'; }
  }
  if (reduced) { setFinal(); return; }
  /* v45 — 데스크톱 시네마틱 히어로에서는 시간이 아니라 스크롤이 180일을 흐르게 한다(되감기 가능).
     히어로 frame() 이 demoP(0~1) 를 넘긴다: 이름 타이핑 → 형편없는 점수·문제 칩 → 플랜 시작 버튼 → DAY 카운트·점수 급상승·문제가 장점으로 반전 → 완료 */
  /* 좁은 화면(991px 이하)은 히어로 스티키 밖 일반 흐름에 있는 카드를 자체 트랙(.demo-pin-track)으로 상단에 고정해 스크럽한다(아래 narrowMQ 분기) */
  var heroEl = document.getElementById('cine-hero');
  var narrowMQ = window.matchMedia('(max-width: 991px)').matches;
  var demoCard = document.getElementById('demo-card');
  if ((heroEl && heroEl.classList.contains('cine-on') && !narrowMQ) || (narrowMQ && demoCard)) {
    var sb = BIZ[Math.floor(Math.random() * BIZ.length)];
    var hint = document.getElementById('dm-scrub');
    var swapped = [false, false], lastN = -1;
    function sseg(v, a, c) { return Math.max(0, Math.min(1, (v - a) / (c - a))); }
    function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
    function lerp(a, c, t) { return a + (c - a) * t; }
    fills.forEach(function (f) { f.style.transition = 'width .25s ease-out'; });
    setBars(sb.b0, false); setChips(sb.prob, false, false);
    if (hint) hint.hidden = false;
    window.__bhDemoScrub = function (d) {
      var n = Math.round(sb.name.length * sseg(d, 0, 0.1));
      if (n !== lastN) { lastN = n; typeEl.textContent = sb.name.slice(0, n); typeEl.parentNode.classList.toggle('named', n >= sb.name.length); }
      var run = easeOut(sseg(d, 0.5, 0.82));
      fills.forEach(function (f, i) {
        var v0 = sb.b0[i] * easeOut(sseg(d, 0.06 + i * 0.03, 0.28 + i * 0.03));
        var v = lerp(v0, sb.b1[i], run);
        f.style.width = v + '%'; fillNums[i].textContent = Math.round(v);
      });
      var sc = Math.round(lerp(sb.s0 * easeOut(sseg(d, 0.08, 0.3)), sb.s1, run));
      scoreEl.textContent = sc; if (ring) ring.style.setProperty('--p', sc);
      chips.forEach(function (c, i) {
        c.classList.toggle('show', d >= 0.3 + i * 0.06);
        var win = d >= 0.6 + i * 0.07;
        if (win !== swapped[i]) { swapped[i] = win; c.textContent = win ? sb.win[i] : sb.prob[i]; c.classList.toggle('demo-chip-ok', win); c.classList.toggle('demo-chip-warn', !win); }
      });
      if (planBtn) {
        planBtn.classList.toggle('show', d >= 0.42);
        planBtn.classList.toggle('press', d >= 0.47 && d < 0.5);
        planBtn.classList.toggle('running', d >= 0.5 && d < 0.82);
        planBtn.classList.toggle('done', d >= 0.82);
        if (foldStage <= 0) planTxt.textContent = d < 0.5 ? '🚀 180일 실행 플랜 시작' : (d < 0.82 ? '플랜 진행 중 · DAY ' + Math.max(1, Math.round(180 * sseg(d, 0.5, 0.82))) : '✓ DAY 180 — 결과 확인 중');
      }
      if (hint) hint.style.opacity = String(1 - sseg(d, 0.45, 0.6));
    };
    if (narrowMQ) {
      /* 모바일 고정 스크럽: 카드가 내비 바로 아래(상단)에 닿으면 고정되고, 그 뒤 PIN_VH 만큼 더 스크롤하는 동안 180일이 빠르게 흐른 뒤 풀린다.
         다가오는 동안(화면 85% → 상단)은 "비포"(이름 타이핑·낮은 점수·문제 칩, d 0→PRE)만 보여 빈 카드로 도착하지 않게 한다.
         카드가 화면에 다 안 들어가는 낮은 화면이면 고정하지 않고 위치 기반으로만 진행한다 */
      var PRE = 0.32, PIN_VH = 1.1, dmTick = false;
      var demoBox = demoCard.parentNode;
      if (hint) demoBox.insertBefore(hint, demoCard);
      var pinTrack = document.createElement('div');
      pinTrack.className = 'demo-pin-track';
      demoBox.parentNode.insertBefore(pinTrack, demoBox);
      pinTrack.appendChild(demoBox);
      var navEl = document.querySelector('.nav');
      var pinTop = 0, pinDist = 0, pinned = false;
      var dmLayout = function () {
        var vh = window.innerHeight;
        pinTop = Math.round((navEl ? Math.max(0, navEl.getBoundingClientRect().bottom) : 0) + 8);
        pinned = demoBox.offsetHeight + pinTop <= vh;
        pinDist = pinned ? Math.round(vh * PIN_VH) : 0;
        pinTrack.style.height = pinned ? (demoBox.offsetHeight + pinDist) + 'px' : '';
        demoBox.classList.toggle('demo-pinned', pinned);
        demoBox.style.top = pinned ? pinTop + 'px' : '';
      };
      var dmFrame = function () {
        dmTick = false;
        var vh = window.innerHeight, t = pinTrack.getBoundingClientRect().top;
        var pre = sseg(vh * 0.85 - t, 0, vh * 0.85 - pinTop);
        var run = pinned ? sseg(pinTop - t, 0, pinDist) : sseg(pinTop - t, 0, vh * 0.5);
        var r2 = Math.min(1, run / 0.72);
        window.__bhDemoScrub(run > 0 ? PRE + (1 - PRE) * r2 : PRE * pre);
        demoFold(sseg(run, 0.74, 1));
      };
      var dmOn = function () { if (!dmTick) { dmTick = true; requestAnimationFrame(dmFrame); } };
      window.addEventListener('scroll', dmOn, { passive: true });
      window.addEventListener('resize', function () { dmLayout(); dmOn(); }, { passive: true });
      dmLayout();
      dmFrame();
    } else {
      window.dispatchEvent(new Event('scroll'));
    }
    return;
  }
  var timers = [];
  function t(fn, ms) { timers.push(setTimeout(fn, ms)); }
  function reset() {
    timers.forEach(clearTimeout); timers = [];
    typeEl.textContent = ''; scoreEl.textContent = '0';
    if (typeEl.parentNode) typeEl.parentNode.classList.remove('named');
    if (ring) ring.style.setProperty('--p', 0);
    fills.forEach(function (f) { f.style.width = '0%'; });
    chips.forEach(function (c) { c.classList.remove('show'); });
    if (planBtn) {
      planBtn.classList.remove('show', 'press', 'done', 'running');
      foldStage = -1; demoFold(0); foldStage = -1;
      planTxt.textContent = '🚀 180일 실행 플랜 시작';
    }
  }
  function run() {
    reset();
    var b = BIZ[bi % BIZ.length];
    bi++;
    // ── BEFORE: 형편없는 진단 ──
    setBars(b.b0, false);
    setChips(b.prob, false, false);
    var i = 0;
    (function type() {
      if (i <= b.name.length) { typeEl.textContent = b.name.slice(0, i); i++; timers.push(setTimeout(type, 85)); }
      else if (typeEl.parentNode) typeEl.parentNode.classList.add('named');
    })();
    fills.forEach(function (f, idx) {
      t(function () { f.style.width = b.b0[idx] + '%'; }, 1300 + idx * 180);
    });
    t(function () { countScore(0, b.s0, 1100); }, 1400);
    t(function () { chips[0].classList.add('show'); }, 2700);
    t(function () { chips[1].classList.add('show'); }, 3400);
    // ── 버튼 등장 → 클릭 연출 ──
    t(function () { if (planBtn) planBtn.classList.add('show'); }, 4200);
    t(function () { if (planBtn) planBtn.classList.add('press'); }, 5200);
    t(function () { if (planBtn) planBtn.classList.remove('press'); }, 5440);
    // ── AFTER: DAY 카운트 + 점수 급상승 + 문제→장점 반전 ──
    t(function () {
      if (planBtn) planBtn.classList.add('running');
      var start = null;
      function day(ts) {
        if (!start) start = ts;
        var p = Math.min((ts - start) / 1500, 1);
        planTxt.textContent = '플랜 진행 중 · DAY ' + Math.max(1, Math.round(180 * p));
        if (p < 1) requestAnimationFrame(day);
      }
      requestAnimationFrame(day);
      countScore(b.s0, b.s1, 1600);
      fills.forEach(function (f, idx) {
        t(function () { f.style.width = b.b1[idx] + '%'; }, idx * 120);
      });
      fillNums.forEach(function (n, idx) { t(function () { n.textContent = b.b1[idx]; }, 600 + idx * 120); });
    }, 5600);
    t(function () { chips[0].classList.add('swap'); }, 6100);
    t(function () { chips[0].textContent = b.win[0]; chips[0].classList.add('demo-chip-ok'); chips[0].classList.remove('demo-chip-warn', 'swap'); }, 6350);
    t(function () { chips[1].classList.add('swap'); }, 6700);
    t(function () { chips[1].textContent = b.win[1]; chips[1].classList.add('demo-chip-ok'); chips[1].classList.remove('demo-chip-warn', 'swap'); }, 6950);
    t(function () {
      if (planBtn) { planBtn.classList.remove('running'); planBtn.classList.add('done'); }
      foldStage = -1; demoFold(0.1);
    }, 7300);
    t(function () { demoFold(0.55); }, 9300);
    t(function () { demoFold(0.65); }, 10100);
    t(function () { demoFold(0.8); }, 10500);
    // ── 홀드 후 다음 비즈니스 ──
    t(run, 13000);
  }
  run();
})();
</script>

<div class="home-body" id="home-body">
<div class="spine" id="spine" aria-hidden="true"><i class="spine-line"></i><i class="spine-dot"></i></div>
<section class="section section-gray">
  <div class="container">
    <p class="eyebrow">HOW IT WORKS</p>
    <h2 class="h2"><em>차원이 다른</em> 광고를 경험하세요</h2>
    <div class="stack-zone">
      <div class="stack-card has-viz"><div class="stack-txt"><span class="stack-num">01</span><h3 class="stack-title">AI의 초고속 자동화에 20년 전문가의 디테일을 더하다</h3><p class="stack-desc">독자적인 병렬 AI 에이전트가 24시간 쉬지 않고 기획·카피·디자인을 동시다발적으로 처리하고, 마케팅 전문가가 최종 검수하여 압축된 시간 안에 최상의 품질을 완성합니다.</p></div><div class="stack-viz mk01" aria-hidden="true"><div class="s1-time"><i></i><span class="s1-tc" data-count data-from="0" data-to="192" data-dur="1700" data-delay="250" data-fmt="mmss">03:12</span><em>초안 완성</em></div><div class="s1-win w1"><b class="s1-bar"><i></i><i></i><i></i><span>기획</span></b><div class="s1-doc"><s></s><s></s><s></s><s></s></div></div><div class="s1-win w2"><b class="s1-bar"><i></i><i></i><i></i><span>카피</span></b><p class="s1-copy"><span>오늘 저녁은</span><span>뜨끈한 순두부</span></p></div><div class="s1-win w3"><b class="s1-bar"><i></i><i></i><i></i><span>디자인</span></b><div class="s1-art"><img src="/blog-img/photo-reviews-guide-cover.jpg" alt="" loading="lazy" decoding="async"><u></u></div></div><div class="s1-stamp"><b>✓</b>전문가 검수</div><div class="s1-phone"><div class="s1-notch"></div><div class="s1-post"><div class="s1-ph"><img src="/blog-img/photo-reviews-guide-cover.jpg" alt="" loading="lazy" decoding="async"></div><div class="s1-cap"><b>순두부 하우스</b><s></s><s class="sh"></s></div><span class="s1-like">♥</span></div></div></div></div>
      <div class="stack-card stack-c2 has-viz"><div class="stack-txt"><span class="stack-num">02</span><h3 class="stack-title">미팅도 거품도 Zero, 클릭 몇 번으로 시작하는 반값 마케팅</h3><p class="stack-desc">100% 공개된 투명한 정찰제로 지루한 견적 미팅이나 영업 전화 없이 쇼핑하듯 바로 시작하며, 불필요한 인건비를 완전히 줄여 기존 대행사 대비 절반 이하의 비용을 제공합니다.</p></div><div class="stack-viz mk02" aria-hidden="true"><div class="s2-cal"><b class="s2-bar"><i></i><i></i><i></i><span>일반 대행사 · 시작까지</span></b><div class="s2-row r1"><em>월</em><span>견적 미팅</span><u></u></div><div class="s2-row r2"><em>수</em><span>제안서 검토</span><u></u></div><div class="s2-row r3"><em>금</em><span>영업 전화</span><u></u></div><div class="s2-row r4"><em>다음 주</em><span>계약서 서명</span><u></u></div><div class="s2-wait">시작까지 2주+</div></div><div class="s2-phone"><div class="s2-notch"></div><div class="s2-scr"><div class="s2-toast"><b>✓</b>오늘 바로 시작합니다</div><div class="s2-plan"><small>정찰제 · 견적 없음</small><b>Local Starter</b><p>월 <strong>$${DATA.packages.find((p) => p.slug === 'local-starter').prices.monthly}</strong></p><s></s><s class="sh"></s><div class="s2-btn"><span class="done">✓ 결제 완료</span><span class="go">시작하기</span><i class="s2-tap"></i></div></div></div></div><div class="s2-bars"><div class="s2-l"><span>일반 대행사</span><div class="s2-trk"><i class="old"></i></div></div><div class="s2-l bh"><span>BizHigher</span><div class="s2-trk"><i class="new"></i><em>절반 이하</em></div></div></div></div></div>
      <div class="stack-card stack-c3 has-viz"><div class="stack-txt"><span class="stack-num">03</span><h3 class="stack-title">반짝 줄세우기 대신, 비즈니스를 생존시키는 건강한 뼈대 마케팅</h3><p class="stack-desc">일회성 광고가 아닌 로컬 프로필 최적화, 온라인 활동 신호, QR 연결 등 상위 노출 랭킹을 꾸준히 올려 단골 고객이 지속적으로 찾아오는 필수 기반을 구축합니다.</p></div><div class="stack-viz mk03" aria-hidden="true"><div class="s3-list"><b class="s3-bar"><span>지도 검색</span><em>"가든그로브 순두부"</em></b><div class="s3-rows"><div class="s3-ranks"><i>1</i><i>2</i><i>3</i><i>4</i><i>5</i></div><div class="s3-row me" style="--i:0"><span class="s3-pin"></span><b>순두부 하우스</b><em>★ 4.7</em></div><div class="s3-row" style="--i:1"><span class="s3-pin"></span><b>가게 A</b><s></s></div><div class="s3-row" style="--i:2"><span class="s3-pin"></span><b>가게 B</b><s></s></div><div class="s3-row" style="--i:3"><span class="s3-pin"></span><b>가게 C</b><s></s></div><div class="s3-row" style="--i:4"><span class="s3-pin"></span><b>가게 D</b><s></s></div></div></div><div class="s3-ad"><b>⚡</b>반짝 광고</div><div class="s3-stat"><small>시작하고</small><b><span data-count data-from="1" data-to="6" data-dur="2600" data-delay="300">6</span>개월</b><p>리뷰 <span data-count data-from="61" data-to="148" data-dur="2600" data-delay="300">148</span>개</p><div class="s3-spark"><i style="--h:22%"></i><i style="--h:34%"></i><i style="--h:41%"></i><i style="--h:58%"></i><i style="--h:74%"></i><i style="--h:96%"></i></div></div></div></div>
    </div>
  </div>
</section>
<script>
/* 스택 카드 — 다음 카드가 다가올수록 이전 카드를 살짝 축소+암전시켜 "뒤로 밀려나며
   쌓이는" 깊이감을 준다. 실패해도 --cover 기본값(0)이라 카드는 정상 표시된다 */
(function () {
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var cards = Array.prototype.slice.call(document.querySelectorAll('.stack-zone .stack-card'));
    if (cards.length < 2) return;
    var tops = cards.map(function (c) { return parseFloat(getComputedStyle(c).top) || 0; });
    var ticking = false;
    function update() {
      ticking = false;
      for (var i = 0; i < cards.length - 1; i++) {
        var next = cards[i + 1];
        var delta = next.getBoundingClientRect().top - tops[i + 1];
        var range = Math.max(160, next.offsetHeight * 0.9);
        var cover = 1 - Math.max(0, Math.min(1, delta / range));
        cards[i].style.setProperty('--cover', cover.toFixed(3));
      }
    }
    function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    update();
    if ('IntersectionObserver' in window) {
      // 카드 장면 숫자(시계 00:00→03:12, 개월, 리뷰 수) — 화면에 들어올 때 data-from → data-to. 실패해도 최종 숫자가 그대로 보인다
      var runCounts = function (card) {
        card.querySelectorAll('[data-count]').forEach(function (el) {
          var from = +el.getAttribute('data-from'), to = +el.getAttribute('data-to'), dur = +el.getAttribute('data-dur') || 1500, delay = +el.getAttribute('data-delay') || 0, mmss = el.getAttribute('data-fmt') === 'mmss', t0 = 0;
          var fmt = function (v) { return mmss ? ('0' + Math.floor(v / 60)).slice(-2) + ':' + ('0' + (v % 60)).slice(-2) : String(v); };
          el.textContent = fmt(from);
          (function f(t) { if (!t0) t0 = t; var p = Math.max(0, Math.min(1, (t - t0 - delay) / dur)); el.textContent = fmt(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 2)))); if (p < 1) requestAnimationFrame(f); })(performance.now());
        });
      };
      var vo = new IntersectionObserver(function (es) { es.forEach(function (e) { var was = e.target.classList.contains('viz-on'); e.target.classList.toggle('viz-on', e.isIntersecting); if (e.isIntersecting && !was) runCounts(e.target); }); }, { threshold: 0.3 });
      cards.forEach(function (c) { vo.observe(c); });
    }
  } catch (e) {}
})();
</script>

${showcaseSection()}

<section class="section vs-section">
  <div class="container">
    <p class="eyebrow">BIZHIGHER vs 대행사</p>
    <h2 class="h2">같은 일을 <em>절반 이하의 가격</em>으로, 몇 배 빠르게</h2>
    <p class="vs-sub">사람이 손으로 하던 일을 AI가 먼저 끝내고, 20년 경력 마케터가 마지막을 확인합니다. 그래서 더 싸고, 더 빠르고, 꾸준합니다.</p>
    <div class="vs-race" id="vs-race" aria-hidden="true">
      <div class="vr-row vr-old"><span class="vr-name">일반 대행사</span><div class="vr-track"><span class="vr-fill"></span><span class="vr-step" style="--x:22%">미팅</span><span class="vr-step" style="--x:48%">견적</span><span class="vr-step" style="--x:74%">계약</span><span class="vr-end">시작 2주+</span></div></div>
      <div class="vr-row vr-bh"><span class="vr-name">BizHigher</span><div class="vr-track"><span class="vr-fill"></span><span class="vr-ms vr-t" style="--x:20%;--t:0.87s"><b></b><em><i class="vr-lg">리뷰 </i>QR<i class="vr-lg"> 완성</i></em></span><span class="vr-ms vr-b" style="--x:30%;--t:1.23s"><b></b><em>프로필<i class="vr-lg"> 최적화</i></em></span><span class="vr-ms vr-t" style="--x:40%;--t:1.59s"><b></b><em><i class="vr-lg">광고 </i>소재<i class="vr-lg"> 제작</i></em></span><span class="vr-ms vr-b" style="--x:50%;--t:1.95s"><b></b><em><i class="vr-lg">로컬 </i>등록</em></span><span class="vr-ms vr-t" style="--x:60%;--t:2.31s"><b></b><em>광고<i class="vr-lg"> 셋업</i></em></span><span class="vr-ms vr-b" style="--x:70%;--t:2.67s"><b></b><em>웹사이트<i class="vr-lg"> 완성</i></em></span><span class="vr-ms vr-t" style="--x:80%;--t:3.03s"><b></b><em>포스팅<i class="vr-lg"> 시작</i></em></span><span class="vr-end vr-end-bh">최적화 계속</span></div></div>
      <div class="vr-axis"><span>주문한 날</span><span>1주</span><span>2주</span></div>
      <p class="vr-foot">같은 2주 동안 · BizHigher 서비스별 납품 기준(영업일), 주문한 상품에 따라 다릅니다</p>
    </div>
    <div class="vs-table" id="vs-table" role="table" aria-label="일반 대행사와 BizHigher 비교">
      <div class="vs-c vs-lab vs-head-lab"></div>
      <div class="vs-c vs-old vs-head">일반 대행사</div>
      <div class="vs-c vs-bh vs-head vs-bh-head"><span class="vs-logo">Biz<b>Higher</b></span><span class="vs-badge">AI 광고회사</span></div>
      <div class="vs-c vs-lab vs-row" style="--i:0">시작까지</div>
      <div class="vs-c vs-old vs-row" style="--i:0"><i>—</i>미팅 · 견적 · 계약, 보통 2주+</div>
      <div class="vs-c vs-bh vs-row" style="--i:0"><i>✓</i>온라인 주문 — 오늘 바로 시작</div>
      <div class="vs-c vs-lab vs-row" style="--i:1">첫 결과물</div>
      <div class="vs-c vs-old vs-row" style="--i:1"><i>—</i>2~4주</div>
      <div class="vs-c vs-bh vs-row" style="--i:1"><i>✓</i>영업일 3일</div>
      <div class="vs-c vs-lab vs-row" style="--i:2">비용</div>
      <div class="vs-c vs-old vs-row" style="--i:2"><i>—</i>월 리테이너 $1,500~</div>
      <div class="vs-c vs-bh vs-row vs-hl" style="--i:2"><i>✓</i>월 $219부터 · 정찰제</div>
      <div class="vs-c vs-lab vs-row" style="--i:3">가격 확인</div>
      <div class="vs-c vs-old vs-row" style="--i:3"><i>—</i>견적을 받아야 알 수 있음</div>
      <div class="vs-c vs-bh vs-row" style="--i:3"><i>✓</i>사이트에 전부 공개</div>
      <div class="vs-c vs-lab vs-row" style="--i:4">모니터링</div>
      <div class="vs-c vs-old vs-row" style="--i:4"><i>—</i>담당자 근무시간에만</div>
      <div class="vs-c vs-bh vs-row" style="--i:4"><i>✓</i>AI 24시간 + 전문가 검수</div>
      <div class="vs-c vs-lab vs-row" style="--i:5">쌓이는 것</div>
      <div class="vs-c vs-old vs-row" style="--i:5"><i>—</i>광고비를 끄면 효과도 끝</div>
      <div class="vs-c vs-bh vs-row" style="--i:5"><i>✓</i>프로필·등록·리뷰가 남아 손님이 꾸준히</div>
      <div class="vs-c vs-lab vs-row" style="--i:6">해지</div>
      <div class="vs-c vs-old vs-row" style="--i:6"><i>—</i>전화 · 위약금</div>
      <div class="vs-c vs-bh vs-row vs-bh-last" style="--i:6"><i>✓</i>클릭 2번, 언제든</div>
    </div>
    <p class="vs-note">* 일반 대행사 항목은 미국 로컬 마케팅 대행사의 일반적인 계약 조건 기준입니다. <a href="/pricing/">BizHigher 정찰제 가격표 보기 →</a></p>
  </div>
</section>
<script>
/* 비교 섹션 — 화면에 들어오면 시간 경주 막대가 출발하고 표 줄이 차례로 나타난다.
   JS가 없거나 움직임 줄이기면 완성된 상태 그대로 보인다(.vs-arm은 관찰을 시작할 때만 붙는다) */
(function () {
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
    /* 시간 경주 막대 — 스크롤에 묶는다. 막대가 화면 가운데(55%)에서 출발해 위쪽(15%)에 닿으면 끝까지 찬다.
       되돌려 올리면 다시 줄어든다. 위치로 계산하므로 이미 지나간 자리에서 열면 완성된 상태 */
    var race = document.getElementById('vs-race');
    if (race) {
      var fills = race.querySelectorAll('.vr-fill');
      var marks = Array.prototype.slice.call(race.querySelectorAll('.vr-ms, .vr-step, .vr-end')).map(function (m) { return { el: m, x: 100 }; });
      /* 실제 화면 위치(%)로 — 폰은 CSS 가 칸 위치를 바꾼다. 끝 표시(.vr-end)는 100 */
      var measure = function () { marks.forEach(function (m) {
        if (m.el.classList.contains('vr-end')) return;
        var tw = m.el.parentNode.offsetWidth; if (tw) m.x = m.el.offsetLeft / tw * 100;
      }); };
      measure();
      var raf = 0, lastP = -1;
      var upd = function () {
        raf = 0;
        var vh = window.innerHeight, top = race.getBoundingClientRect().top;
        var p = (vh * 0.55 - top) / (vh * 0.40);
        p = p < 0 ? 0 : p > 1 ? 1 : p;
        if (Math.abs(p - lastP) < 0.002) return; lastP = p;
        var w = (p * 100).toFixed(2) + '%';
        for (var i = 0; i < fills.length; i++) fills[i].style.width = w;
        marks.forEach(function (m) { m.el.classList.toggle('on', p * 100 >= m.x - 1); });
        race.classList.toggle('vs-done', p >= 1);
      };
      race.classList.add('vs-scrub');
      upd();
      var req = function () { if (!raf) raf = requestAnimationFrame(upd); };
      window.addEventListener('scroll', req, { passive: true });
      window.addEventListener('resize', function () { measure(); lastP = -1; req(); });
    }
    ['vs-table'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      var r = el.getBoundingClientRect();
      if (r.top < window.innerHeight * 0.85) return; /* 이미 보이는 위치면 연출 없이 그대로 */
      el.classList.add('vs-arm');
      var io = new IntersectionObserver(function (es) {
        if (!es[0].isIntersecting) return;
        el.classList.add('vs-go'); io.disconnect();
      }, { threshold: 0.35 });
      io.observe(el);
      setTimeout(function () { if (!el.classList.contains('vs-go') && el.getBoundingClientRect().top < window.innerHeight) el.classList.add('vs-go'); }, 3000);
    });
    /* BizHigher 칸 글자 타이핑 — 텍스트는 HTML에 그대로 있고, 재생할 때만 비웠다가 다시 쓴다 */
    var tb = document.getElementById('vs-table');
    if (tb && tb.classList.contains('vs-arm')) {
      var cells = Array.prototype.slice.call(tb.querySelectorAll('.vs-bh.vs-row'));
      var texts = cells.map(function (c) { var n = c.lastChild; var t = n && n.nodeType === 3 ? n.nodeValue : ''; if (t) n.nodeValue = ''; return { n: n, t: t }; });
      var mo = new MutationObserver(function () {
        if (!tb.classList.contains('vs-go')) return;
        mo.disconnect();
        cells.forEach(function (c, i) {
          var o = texts[i]; if (!o.t) return;
          setTimeout(function () {
            c.classList.add('vs-typing'); var k = 0;
            var iv = setInterval(function () { k++; o.n.nodeValue = o.t.slice(0, k); if (k >= o.t.length) { clearInterval(iv); c.classList.remove('vs-typing'); c.classList.add('vs-typed'); } }, 32);
          }, 350 + i * 260);
        });
      });
      mo.observe(tb, { attributes: true, attributeFilter: ['class'] });
    }
  } catch (e) {}
})();
</script>

<section class="big-line" id="big-line" aria-label="광고 대행사 절반 이하의 가격으로, 10배 빠르게.">
  <div class="big-line-sticky">
    <div class="big-line-track" id="big-line-track"><span>광고 대행사 절반 이하의 가격으로,</span> <em class="grad">10배 빠르게.</em></div>
  </div>
</section>
<script>
/* 거대 가로 문장(v46) — 데스크톱에서만 150vh 구간에 고정된 채 세로 스크롤이 가로 이동으로 바뀐다.
   JS 없음·좁은 화면·움직임 줄이기면 보통 제목처럼 줄바꿈된 정적 밴드 */
(function () {
  try {
    var sec = document.getElementById('big-line'), tr = document.getElementById('big-line-track');
    if (!sec || !tr) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !window.matchMedia('(min-width: 992px)').matches) return;
    sec.classList.add('big-line-on');
    var ticking = false;
    function frame() {
      ticking = false;
      // 고정(sticky)된 동안의 진행도 — 구간이 화면보다 낮아도 맞도록 고정 위치·높이로 센다(2026-11-06 높이 압축)
      var r = sec.getBoundingClientRect(), st = sec.firstElementChild, ih = window.innerHeight, top0 = ih * 0.30, total = r.height - st.offsetHeight;
      var p = total > 0 ? Math.max(0, Math.min(1, (top0 - r.top) / total)) : 1;
      var start = window.innerWidth * 0.55, end = window.innerWidth - tr.scrollWidth - 48;
      tr.style.transform = 'translateX(' + (start + (end - start) * p).toFixed(1) + 'px)';
    }
    function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    frame();
  } catch (e) {}
})();
</script>

${homeProofBand()}

<section class="section acc-section">
  <div class="container">
    <p class="eyebrow">EXPERTISE</p>
    <h2 class="h2">BizHigher가 잘하는 것</h2>
    <div class="acc" id="acc">
      <a class="acc-item" href="/service/seo-aio/" style="--ga:#0A4DF5;--gb:#062B8F;">
        <span class="acc-prog"><i></i></span><span class="acc-num">01</span><span class="acc-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg></span><span class="acc-viz av-seo" aria-hidden="true"><svg viewBox="0 0 360 200"><g class="av-rows"><rect x="0" y="34" width="170" height="34" rx="10"/><rect x="0" y="80" width="170" height="34" rx="10"/><rect x="0" y="126" width="170" height="34" rx="10"/></g><g class="av-me"><rect x="0" y="34" width="170" height="34" rx="10"/><circle cx="20" cy="51" r="11"/><text class="av-rk" x="20" y="55">1</text><text class="av-mt" x="40" y="56">우리 가게</text></g><text class="av-cap" x="0" y="22">구글 지도 검색 순위</text><g class="av-bub"><rect x="196" y="34" width="164" height="70" rx="14"/><text class="av-bt" x="210" y="58">AI 검색 답변</text><text class="av-ty" x="210" y="84">추천: 우리 가게</text></g><g class="av-pin"><path d="M278 128c-13 0-22 9-22 21 0 15 22 35 22 35s22-20 22-35c0-12-9-21-22-21z"/><circle cx="278" cy="149" r="7"/></g></svg></span><span class="acc-title">로컬 SEO · AIO</span>
        <span class="acc-body">구글 지도와 AI 검색(ChatGPT) 모두에서 발견되게 만듭니다. 경쟁사 갭 분석으로 시작하는 데이터 기반 최적화.<b>자세히 보기 →</b></span>
      </a>
      <a class="acc-item" href="/service/website/" style="--ga:#22D3EE;--gb:#0A4DF5;">
        <span class="acc-prog"><i></i></span><span class="acc-num">02</span><span class="acc-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/></svg></span><span class="acc-viz av-web" aria-hidden="true"><svg viewBox="0 0 360 200"><text class="av-cap" x="0" y="22">제작 진행</text><rect class="av-trk" x="0" y="34" width="120" height="10" rx="5"/><rect class="av-fill" x="0" y="34" width="120" height="10" rx="5"/><text class="av-big" x="0" y="80">3~7일</text><g class="av-chip"><rect x="0" y="100" width="104" height="28" rx="14"/><text x="52" y="119">호스팅비 $0</text></g><rect class="av-phone" x="196" y="2" width="118" height="196" rx="20"/><g class="av-bl"><rect class="w1" x="208" y="20" width="94" height="12" rx="4"/><rect class="w2" x="208" y="42" width="94" height="58" rx="8"/><rect class="w3" x="208" y="110" width="80" height="8" rx="4"/><rect class="w4" x="208" y="124" width="62" height="8" rx="4"/><rect class="w5 av-btn" x="208" y="146" width="94" height="26" rx="13"/></g><text class="av-btt" x="255" y="164">예약하기</text></svg></span><span class="acc-title">웹사이트 제작</span>
        <span class="acc-body">호스팅비 $0, 영업일 3~7일. 예약·주문까지 되는 사이트를 정찰제로. 유지관리 구독으로 계속 관리됩니다.<b>자세히 보기 →</b></span>
      </a>
      <a class="acc-item" href="/service/gbp-posting/" style="--ga:#7C5CFF;--gb:#3B1FA8;">
        <span class="acc-prog"><i></i></span><span class="acc-num">03</span><span class="acc-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M3 9h18M8 2v4M16 2v4"/></svg></span><span class="acc-viz av-post" aria-hidden="true"><svg viewBox="0 0 360 200"><text class="av-wk" x="110" y="18">1주</text><text class="av-wk" x="172" y="18">2주</text><text class="av-wk" x="234" y="18">3주</text><text class="av-wk" x="296" y="18">4주</text><g class="av-ch"><text x="0" y="57">구글 프로필</text><text x="0" y="113">인스타그램</text><text x="0" y="169">페이스북</text></g><rect class="av-t t0" style="--d:0.00s" x="86" y="30" width="48" height="44" rx="9"/><rect class="av-t t0" style="--d:0.10s" x="86" y="86" width="48" height="44" rx="9"/><rect class="av-t t0" style="--d:0.20s" x="86" y="142" width="48" height="44" rx="9"/><rect class="av-t t1" style="--d:0.35s" x="148" y="30" width="48" height="44" rx="9"/><rect class="av-t t1" style="--d:0.45s" x="148" y="86" width="48" height="44" rx="9"/><rect class="av-t t1" style="--d:0.55s" x="148" y="142" width="48" height="44" rx="9"/><rect class="av-t t2" style="--d:0.70s" x="210" y="30" width="48" height="44" rx="9"/><rect class="av-t t2" style="--d:0.80s" x="210" y="86" width="48" height="44" rx="9"/><rect class="av-t t2" style="--d:0.90s" x="210" y="142" width="48" height="44" rx="9"/><rect class="av-t t3" style="--d:1.05s" x="272" y="30" width="48" height="44" rx="9"/><rect class="av-t t3" style="--d:1.15s" x="272" y="86" width="48" height="44" rx="9"/><rect class="av-t t3" style="--d:1.25s" x="272" y="142" width="48" height="44" rx="9"/></svg></span><span class="acc-title">콘텐츠 · 포스팅</span>
        <span class="acc-body">구글 프로필 + 인스타 + 페이스북에 매주 콘텐츠가 올라갑니다. 블로그까지 더하면 검색 유입이 복리로 쌓입니다.<b>자세히 보기 →</b></span>
      </a>
      <a class="acc-item" href="/service/shortform-video/" style="--ga:#2F6BFF;--gb:#0B1B66;">
        <span class="acc-prog"><i></i></span><span class="acc-num">04</span><span class="acc-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/></svg></span><span class="acc-viz av-video" aria-hidden="true"><svg viewBox="0 0 360 200"><rect class="av-phone" x="10" y="2" width="108" height="196" rx="18"/><rect class="av-scr" x="20" y="14" width="88" height="150" rx="10"/><path class="av-play" d="M56 74 L78 89 L56 104 Z"/><g class="av-sub"><rect class="c1" x="28" y="132" width="72" height="9" rx="4"/><rect class="c2" x="36" y="146" width="56" height="9" rx="4"/></g><text class="av-cap" x="164" y="22">광고 이미지 · 매달 새로</text><g class="av-ads"><rect class="a1" x="164" y="44" width="70" height="70" rx="10"/><rect class="a2" x="246" y="34" width="50" height="90" rx="10"/><rect class="a3" x="164" y="134" width="132" height="58" rx="10"/></g><g class="av-al"><text x="199" y="84">1:1</text><text x="271" y="84">9:16</text><text x="230" y="168">1.91:1</text></g></svg></span><span class="acc-title">숏폼 · 광고 소재</span>
        <span class="acc-body">릴스·틱톡용 AI 영상과 매달 새 광고 이미지. 촬영팀 없이 광고급 크리에이티브를 구독으로.<b>자세히 보기 →</b></span>
      </a>
      <a class="acc-item" href="/service/ads-management/" style="--ga:#0839C4;--gb:#050A3F;">
        <span class="acc-prog"><i></i></span><span class="acc-num">05</span><span class="acc-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V6M16 20v-8M21 4l-5 5"/></svg></span><span class="acc-viz av-ads" aria-hidden="true"><svg viewBox="0 0 360 200"><path class="av-ax" d="M10 172 L330 172"/><rect class="av-b" style="--d:0.00s" x="22" y="130" width="30" height="40" rx="6"/><rect class="av-b" style="--d:0.18s" x="74" y="114" width="30" height="56" rx="6"/><rect class="av-b" style="--d:0.36s" x="126" y="100" width="30" height="70" rx="6"/><rect class="av-b" style="--d:0.54s" x="178" y="78" width="30" height="92" rx="6"/><rect class="av-b" style="--d:0.72s" x="230" y="58" width="30" height="112" rx="6"/><rect class="av-b" style="--d:0.90s" x="282" y="38" width="30" height="132" rx="6"/><path class="av-cost" pathLength="100" d="M37 40 L89 58 L141 74 L193 96 L245 112 L297 128"/><circle class="av-cd" cx="297" cy="128" r="6"/><g class="av-lg"><rect x="10" y="4" width="12" height="12" rx="3"/><text x="28" y="15">문의·예약 수</text><path d="M140 10 L158 10"/><text x="164" y="15">고객 1명당 비용</text></g></svg></span><span class="acc-title">광고 운영</span>
        <span class="acc-body">구글·메타·빙 광고를 문의·예약 데이터로 매주 점검하고, 효과 없는 곳의 예산은 바로 줄입니다.<b>자세히 보기 →</b></span>
      </a>
    </div>
  </div>
</section>
<script>
/* 아코디언 — 터치·클릭 대응 (기본 1번 활성, 링크 이동은 활성 상태에서만) */
(function () {
  var acc = document.getElementById('acc');
  if (!acc) return;
  var items = acc.querySelectorAll('.acc-item');
  if (items.length) items[0].classList.add('on');
  items.forEach(function (it) {
    it.addEventListener('click', function (e) {
      if (!it.classList.contains('on')) {
        e.preventDefault();
        items.forEach(function (o) { o.classList.remove('on'); });
        it.classList.add('on');
      }
    });
    it.addEventListener('mouseenter', function () {
      if (window.matchMedia('(max-width: 991px)').matches) return;
      items.forEach(function (o) { o.classList.remove('on'); });
      it.classList.add('on');
    });
  });
  /* 화면에 보일 때만 그림이 움직이고(.viz-on), 넓은 화면에서는 5초마다 다음 카드로 넘어간다(.acc-run).
     진행 막대 애니메이션이 끝나면 다음 카드. 마우스를 올리거나 포커스가 있으면 멈춘다 */
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { acc.classList.toggle('viz-on', es[0].isIntersecting); }, { threshold: 0.35 }).observe(acc);
    acc.classList.add('acc-run');
    acc.addEventListener('mouseenter', function () { acc.classList.add('acc-hold'); });
    acc.addEventListener('mouseleave', function () { acc.classList.remove('acc-hold'); });
    acc.addEventListener('focusin', function () { acc.classList.add('acc-hold'); });
    acc.addEventListener('focusout', function () { acc.classList.remove('acc-hold'); });
    items.forEach(function (it, i) {
      var bar = it.querySelector('.acc-prog i');
      if (!bar) return;
      bar.addEventListener('animationend', function () {
        if (window.matchMedia('(max-width: 991px)').matches) return;
        items.forEach(function (o) { o.classList.remove('on'); });
        items[(i + 1) % items.length].classList.add('on');
      });
    });
  }
  /* 좁은 화면: 스크롤 위치에 따라 카드가 순서대로 하나씩 확장 */
  var accTick = false;
  function accScroll() {
    accTick = false;
    if (!window.matchMedia('(max-width: 991px)').matches) return;
    var r = acc.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return;
    var pr = (window.innerHeight * 0.55 - r.top) / r.height;
    var idx = Math.max(0, Math.min(items.length - 1, Math.floor(pr * items.length)));
    items.forEach(function (o, i) { o.classList.toggle('on', i === idx); });
  }
  window.addEventListener('scroll', function () {
    if (!accTick) { accTick = true; requestAnimationFrame(accScroll); }
  }, { passive: true });
  accScroll();
})();
</script>


${homeToolsSection()}

${blogStripSection(posts)}

<section class="section">
  <div class="container">
    <p class="eyebrow">SERVICES</p>
    <h2 class="h2">지금 필요한 게 뭐예요?</h2>
    <div class="svc-tabs" id="svc-tabs" role="tablist" aria-label="서비스 분류">
      <button type="button" class="on" data-cat="pick">추천</button>
      ${Object.entries(SVC_CAT_LABEL).map(([k, v]) => `<button type="button" data-cat="${k}">${v}</button>`).join('')}
    </div>
    <div class="grid3 svc-grid pv-grid" id="svc-grid" data-cat="pick">
      ${DATA.services.map((s, i) => productCard(s, { pick: i < 8, viz: true })).join('')}
      <a href="/services/" class="prod-card prod-card-more" data-pick="1" data-cat="all">
        <h3 class="h3">전체 ${DATA.services.length}개 서비스 보기 →</h3>
        <p class="body-sm">원타임부터 월 구독까지 — 필요한 것만 골라 담으세요.</p>
      </a>
    </div>
    <p class="note-text">뭘 골라야 할지 모르겠다면 <a href="/free-audit/" style="color:var(--blue-600);font-weight:700;">60초 무료 진단</a>이 지금 가장 급한 것부터 골라 드립니다.</p>
  </div>
</section>
<script>
/* 서비스 탭 — 카테고리 필터. JS 실패 시 전부 보이는 것이 기본 */
(function () {
  var tabs = document.getElementById('svc-tabs'), grid = document.getElementById('svc-grid');
  if (!tabs || !grid) return;
  var cards = Array.prototype.slice.call(grid.querySelectorAll('.prod-card'));
  function apply(cat) {
    grid.setAttribute('data-cat', cat);
    cards.forEach(function (c) {
      var show = cat === 'pick' ? c.getAttribute('data-pick') === '1' : (c.getAttribute('data-cat') === cat || c.getAttribute('data-cat') === 'all');
      c.classList.toggle('svc-hide', !show);
      if (show) { c.classList.remove('svc-pop', 'pv-re'); void c.offsetWidth; c.classList.add('svc-pop', 'pv-re'); }
    });
  }
  apply('pick');
  /* 등장 애니메이션(fill both)이 남아 있으면 호버 들림이 먹지 않으므로 끝나는 즉시 클래스를 뗀다 */
  grid.addEventListener('animationend', function (e) { if (e.target.classList && e.target.classList.contains('svc-pop')) e.target.classList.remove('svc-pop'); });
  tabs.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-cat]'); if (!b) return;
    tabs.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
    apply(b.getAttribute('data-cat'));
  });
})();
</script>
${PV_JS}

${packageMatrixSection({ home: true })}

${dataBandSection()}

<section class="section section-gray">
  <div class="container-narrow">
    <h2 class="h2">자주 묻는 질문</h2>
    ${DATA.faqs.map((f, i) => `<details class="faq-item"${i === 0 ? ' open' : ''}><summary class="faq-q">${f.q}</summary><p class="faq-a">${f.a}</p></details>`).join('')}
  </div>
</section>
</div><!-- /home-body -->
<script>
/* 실과 점(v44) — 나브에 도킹한 i점에서 가는 선이 내려와 홈을 한 줄로 잇는다.
   점은 sticky 로 화면 42% 높이에 머물고, 선은 점까지만 그려진다(--thread). 섹션 제목마다 매듭(node)이 있어 점이 지나가면 켜진다.
   JS 가 없거나 움직임 줄이기면 선은 처음부터 끝까지 그려진 상태(CSS 기본 100%), 점만 sticky 로 따라온다 */
(function () {
  try {
    var body = document.getElementById('home-body'), spine = document.getElementById('spine');
    if (!body || !spine) return;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var dot = spine.querySelector('.spine-dot');
    var heads = Array.prototype.slice.call(body.querySelectorAll('.h2')).filter(function (h) { return !h.closest('.showcase'); });
    var nodes = heads.map(function () { var n = document.createElement('i'); n.className = 'spine-node'; spine.appendChild(n); return n; });
    var top = 0, height = 1, dotTop = 0, ys = [];
    function layout() {
      var r = spine.getBoundingClientRect();
      top = r.top + window.scrollY; height = Math.max(1, r.height);
      dotTop = parseFloat(getComputedStyle(dot).top) || 0;
      ys = heads.map(function (h, i) {
        var hr = h.getBoundingClientRect();
        var y = hr.top + window.scrollY - top + hr.height / 2;
        nodes[i].style.top = y + 'px';
        return y;
      });
      spine.classList.add('spine-on');
    }
    var ticking = false;
    function frame() {
      ticking = false;
      var thread = Math.max(0, Math.min(height, window.scrollY + dotTop + 6 - top));
      if (!reduced) spine.style.setProperty('--thread', thread.toFixed(0) + 'px');
      for (var i = 0; i < nodes.length; i++) nodes[i].classList.toggle('lit', reduced || ys[i] <= thread);
    }
    function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
    layout(); frame();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { layout(); frame(); }, { passive: true });
    /* 폰트·이미지 로드 뒤 높이가 바뀌므로 한 번 더 */
    window.addEventListener('load', function () { layout(); frame(); });
  } catch (e) {}
})();
</script>
` + FOOTER;
}

/* ---------- 홈: 인기 무료 도구 ----------
   손님이 가장 먼저 궁금해할 것(지도 순위·리뷰·AI 추천·경쟁 가게) 위주로 고른다. 순서를 바꾸려면 HOME_TOOLS만 고친다 */
const HOME_TOOLS = ['local-rank', 'review-link', 'ai-check', 'competitor-reviews', 'ads-budget', 'gbp-post'];
function homeToolsSection() {
  const picks = HOME_TOOLS.map((slug) => TOOLS.own.find((t) => t.slug === slug)).filter(Boolean);
  if (!picks.length) return '';
  return `
<section class="section home-tools">
  <div class="container">
    <p class="eyebrow">FREE TOOLS</p>
    <h2 class="h2"><em>무료</em> 광고 도구</h2>
    <p class="home-tools-sub">우리 가게가 지도에서 몇 위인지, AI가 우리 가게를 아는지 — 저희가 고객 가게를 맡을 때 처음 확인하는 것들을 무료 도구로 열어 두었습니다. 가입 없이 이메일만 있으면 됩니다.</p>
    <div class="tool-grid-light home-tools-grid">${picks.map(toolCard).join('')}</div>
    <div class="hero-ctas" style="margin-top:30px;justify-content:center;"><a href="/tools/" class="btn btn-ghost">무료 도구 ${TOOLS.own.length}개 전체 보기 →</a></div>
  </div>
</section>`;
}

/* ---------- 홈: 최신 블로그 가로 스크롤 띠 ---------- */
function blogStripSection(posts) {
  const list = (posts || []).slice(0, 9);
  if (!list.length) return '';
  return `
<section class="section section-gray blog-strip-sec">
  <div class="container blog-strip-head">
    <div>
      <p class="eyebrow" style="text-align:left;">BLOG</p>
      <h2 class="h2" style="text-align:left;margin-bottom:8px;">사장님을 위한 <em>실전</em> 가이드</h2>
      <p class="blog-strip-sub">구글 노출·리뷰·광고·AI 검색 — 주 3편, 미국 한인 사장님 눈높이로 씁니다. 마우스를 올리면 멈춥니다.</p>
    </div>
    <div class="blog-strip-ctl">
      <button type="button" class="bs-btn" data-dir="-1" aria-label="이전">←</button>
      <button type="button" class="bs-btn" data-dir="1" aria-label="다음">→</button>
      <a class="blog-strip-all" href="/blog/">전체 글 보기 →</a>
    </div>
  </div>
  <div class="blog-strip-wrap">
    <div class="blog-strip" id="blog-strip">
      ${list.map(blogCard).join('')}
      <a href="/blog/" class="prod-card prod-card-more blog-more"><h3 class="h3">블로그 전체 보기 →</h3><p class="body-sm">${(posts || []).length}편의 가이드가 더 있습니다.</p></a>
    </div>
  </div>
</section>
<script>
(function () {
  var strip = document.getElementById('blog-strip'); if (!strip) return;
  var btns = document.querySelectorAll('.blog-strip-ctl .bs-btn');
  btns.forEach(function (b) {
    b.addEventListener('click', function () {
      var card = strip.querySelector('.post-card, .prod-card');
      var step = card ? card.getBoundingClientRect().width + 18 : 320;
      pause(2500);
      strip.scrollBy({ left: step * parseInt(b.getAttribute('data-dir'), 10), behavior: 'smooth' });
    });
  });
  /* 왼쪽으로 천천히 흐르기 — 마우스·손가락·키보드가 닿으면 멈춤 */
  var until = 0, half = 0, pos = 0, last = 0;
  var canHover = window.matchMedia && matchMedia('(hover: hover)').matches;
  function pause(ms) { until = Math.max(until, performance.now() + ms); }
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var orig = Array.prototype.slice.call(strip.children);
  orig.forEach(function (n) {
    var c = n.cloneNode(true); c.setAttribute('aria-hidden', 'true');
    c.querySelectorAll('a,button').forEach(function (a) { a.setAttribute('tabindex', '-1'); });
    if (c.tagName === 'A') c.setAttribute('tabindex', '-1');
    strip.appendChild(c);
  });
  strip.classList.add('bs-auto');
  function measure() { half = strip.children[orig.length].offsetLeft - orig[0].offsetLeft; }
  measure(); window.addEventListener('resize', measure);
  /* 멈춤 조건은 매 프레임 다시 본다: 마우스가 지금 위에 있을 때(:hover), 키보드로 카드에 포커스했을 때.
     손가락은 만진 뒤 2초만 멈춘다(터치 :hover는 남아 있을 수 있어 쓰지 않는다) */
  strip.addEventListener('touchstart', function () { pause(2000); }, { passive: true });
  strip.addEventListener('touchmove', function () { pause(2000); }, { passive: true });
  strip.addEventListener('wheel', function () { pause(1500); }, { passive: true });
  var vis = true;
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { vis = es[0].isIntersecting; }).observe(strip);
  function held() {
    if (canHover && strip.matches(':hover')) return true;
    var f = document.activeElement;
    return !!(f && strip.contains(f) && f.matches(':focus-visible'));
  }
  function tick(t) {
    var dt = last ? Math.min(t - last, 50) : 0; last = t;
    if (vis && !document.hidden && half > 0 && !held() && t > until) {
      if (Math.abs(strip.scrollLeft - pos) > 2) pos = strip.scrollLeft;
      pos += dt * 0.035;
      if (pos >= half) pos -= half;
      strip.scrollLeft = pos;
    } else { pos = strip.scrollLeft; if (half > 0 && pos >= half) { pos -= half; strip.scrollLeft = pos; } }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
</script>`;
}

/* ---------- 페이지: 서비스 목록 ---------- */

function servicesPage() {
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: '마케팅 서비스',
      isPartOf: { '@id': WEBSITE_ID },
      publisher: ORG_REF,
      url: `${SITE.domain}/services/`,
      inLanguage: 'ko',
      hasPart: DATA.services.map((s) => ({
        '@type': 'Service',
        name: s.name,
        provider: ORG_REF,
        url: `${SITE.domain}/service/${s.slug}/`,
        offers: { '@type': 'Offer', price: priceToNumber(s.price), priceCurrency: 'USD' },
      })),
    },
    breadcrumbList([
      { name: '홈', url: `${SITE.domain}/` },
      { name: '서비스', url: `${SITE.domain}/services/` },
    ]),
  ];
  return head({
    title: '마케팅 서비스 | BizHigher — 견적 문의 없는 정찰제',
    description: 'SEO 블로그, 구글 프로필 최적화, 광고 소재, 리뷰 관리까지. 미국 한인 비즈니스를 위한 마케팅을 쇼핑하듯 주문하세요. 모든 가격 공개.',
    pathName: '/services/',
    jsonLd,
  }) + nav('services') + `
<header class="page-head">
  <div class="container">
    <h1 class="page-title">서비스</h1>
    <p class="page-sub">모든 가격은 정찰제입니다. 견적 문의가 필요 없습니다.</p>
    <div class="banner"><span class="badge">🎁 장기 플랜</span><span class="banner-text">6·12개월 플랜 선택 시 셋업 서비스 무료 — 최대 ${fmtUsd(giftRange('annual').max)} 상당 <a href="/pricing/#plans" style="color:var(--blue-600);">플랜 비교 →</a></span></div>
  </div>
</header>
${[
  ['expose', '🔍 검색·지도·AI 노출', '구글, 지도, AI 검색 — 손님이 찾는 모든 곳에서 발견되게 합니다.', ''],
  ['content', '✍️ 콘텐츠·리뷰', '매주 쌓이는 콘텐츠와 관리되는 리뷰가 가게의 신뢰를 만듭니다.', 'section-gray'],
  ['ads', '📣 광고', '전환 추적 기반으로 광고비가 일하게 만듭니다.', ''],
  ['web', '🌐 웹사이트', '호스팅비 $0 — 만들고, 계속 관리해 드립니다.', 'section-gray'],
].map(([cat, title, sub, cls]) => `
<section class="section svc-cat ${cls}">
  <div class="container">
    <h2 class="h2-left">${title}</h2>
    <p class="svc-cat-sub">${sub}</p>
    <div class="grid3 pv-grid">
      ${DATA.services.filter((s) => s.cat === cat).map((s) => productCard(s, { viz: true })).join('')}
    </div>
  </div>
</section>`).join('')}
${PV_JS}

<section class="pkg-band">
  <div class="container center">
    <p class="eyebrow" style="color:var(--cyan-400);">PLANS</p>
    <h2 class="h2" style="color:#fff;">필요한 게 5개 이상이라면,<br>통째로가 답입니다</h2>
    <p class="pkg-band-sub">패키지 플랜은 개별 구독 대비 <b>최대 58% 저렴</b>하고, 12개월 플랜은 프로필 최적화부터 웹사이트까지 <b>셋업 최대 ${fmtUsd(giftRange('annual').max)} 상당이 무료</b>입니다.</p>
    <div class="pkg-mini-row">
      ${DATA.packages.map((p) => `
      <a href="/package/${p.slug}/" class="pkg-mini ${p.popular ? 'pkg-mini-pop' : ''}">
        <span class="pkg-mini-name">${p.name}</span>
        <span class="pkg-mini-price">$${p.prices.annual}<small>/월</small></span>
        <span class="pkg-mini-note">12개월 기준 · <s>$${p.sum}</s></span>
      </a>`).join('')}
    </div>
    <div class="hero-ctas" style="margin-top:30px;"><a href="/pricing/#plans" class="btn btn-primary">플랜 비교하기 →</a></div>
  </div>
</section>
` + FOOTER;
}

/* ---------- 페이지: 회사 소개 /about/ (2026-11-16 David) ----------
   David 가 에이전시 시절 성과 기반으로 10년 넘게 맡았던 고객 1곳의 실제 숫자(GA 원본 보고서) → BizHigher 를 만든 이유.
   숫자는 data/case-study.json(원본에서 옮김, 고객사 이름은 공개하지 않는다). 원본 캡처는 src/about/(도메인이 보이는 머리는 잘라 냄).
   움직임은 가시성 독트린대로 — 숫자·그래프는 기본으로 다 보이고, JS 가 붙은 뒤에만 비웠다가 채운다(3초 폴백, reduced-motion 이면 그대로) */
const CASE = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'case-study.json'), 'utf8'));
function krMoney(n) {
  n = Math.round(n);
  const eok = Math.floor(n / 1e8), man = Math.round((n % 1e8) / 1e4);
  if (eok) return `$${eok}억${man ? ' ' + man.toLocaleString('en-US') + '만' : ''}`;
  if (n >= 1e4) return `$${Math.round(n / 1e4).toLocaleString('en-US')}만`;
  return '$' + n.toLocaleString('en-US');
}
const CH_KO = { 'Paid Search': '검색 광고', Direct: '직접 방문(재방문·브랜드)', '(Other)': '기타 채널', 'Organic Search': '자연 검색(SEO)', Social: '소셜', Referral: '추천 사이트·제휴', Display: '디스플레이 광고', Email: '이메일', TikTok: '틱톡' };

function aboutChart() {
  const pts = CASE.monthlyRevenue; const W = 1000, H = 420, L = 8, R = 8, T = 24, B = 34;
  const max = Math.max(...pts.map((p) => p[1]));
  const x = (i) => L + (i * (W - L - R)) / (pts.length - 1);
  const y = (v) => T + (1 - v / (max * 1.08)) * (H - T - B);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
  const area = `${line}L${x(pts.length - 1).toFixed(1)},${H - B}L${x(0).toFixed(1)},${H - B}Z`;
  const peakI = pts.findIndex((p) => p[1] === max);
  const years = [...new Set(pts.map((p) => p[0].slice(0, 4)))];
  const grid = [10e6, 20e6, 30e6].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="ab-grid"/><text x="${W - R}" y="${(y(v) - 6).toFixed(1)}" text-anchor="end" class="ab-ax">$${(v / 1e4).toLocaleString('en-US')}만</text>`).join('');
  const yl = years.map((yr) => { const i = pts.findIndex((p) => p[0].startsWith(yr)); return `<text x="${x(i).toFixed(1)}" y="${H - 10}" class="ab-ax">${yr}</text>`; }).join('');
  const dot = (i, cls) => `<circle cx="${x(i).toFixed(1)}" cy="${y(pts[i][1]).toFixed(1)}" r="7" class="ab-dot ${cls}"/>`;
  return `<div class="ab-chart" id="abChart">
  <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="월 매출 추이: 2017년 1월 ${krMoney(pts[0][1])}에서 ${pts[peakI][0].replace('-', '년 ')}월 ${krMoney(max)}까지">
    <defs><linearGradient id="abFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2F6BFF" stop-opacity=".55"/><stop offset="1" stop-color="#2F6BFF" stop-opacity="0"/></linearGradient>
    <linearGradient id="abLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7DA2FF"/><stop offset=".6" stop-color="#2F6BFF"/><stop offset="1" stop-color="#22D3EE"/></linearGradient></defs>
    ${grid}${yl}
    <path d="${area}" class="ab-area" fill="url(#abFill)"/>
    <path d="${line}" class="ab-line" stroke="url(#abLine)" pathLength="1"/>
    ${dot(0, 'ab-d0')}${dot(peakI, 'ab-dpk')}
  </svg>
  <div class="ab-tag ab-t0" style="left:${(x(0) / W * 100).toFixed(1)}%;top:${(y(pts[0][1]) / H * 100 - 22).toFixed(1)}%"><b>${krMoney(pts[0][1])}</b><span>2017년 1월 · 첫 달</span></div>
  <div class="ab-tag ab-tpk" style="left:${(x(peakI) / W * 100).toFixed(1)}%;top:${(y(max) / H * 100).toFixed(1)}%"><b>${krMoney(max)}</b><span>${pts[peakI][0].slice(0, 4)}년 ${+pts[peakI][0].slice(5)}월 · 한 달 매출</span></div>
</div>`;
}

function aboutPage() {
  const t = CASE.totals, pts = CASE.monthlyRevenue;
  const max = Math.max(...pts.map((p) => p[1]));
  const byYear = {}; pts.forEach(([m, v]) => { const yr = m.slice(0, 4); byYear[yr] = (byYear[yr] || 0) + v; });
  const yrs = Object.entries(byYear); const ymax = Math.max(...yrs.map((e) => e[1]));
  const chTotal = CASE.channelsByRevenue.reduce((s, c) => s + c.revenue, 0);
  const chs = CASE.channelsByRevenue.filter((c) => c.revenue / chTotal >= 0.004);
  const roasX = (parseFloat(String(CASE.googleAds.roas).replace(/,/g, '')) / 100).toFixed(1);
  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'AboutPage', name: 'BizHigher 회사 소개', url: `${SITE.domain}/about/`, inLanguage: 'ko', isPartOf: { '@id': WEBSITE_ID }, about: ORG_REF, publisher: ORG_REF },
    breadcrumbList([{ name: '홈', url: `${SITE.domain}/` }, { name: '회사 소개', url: `${SITE.domain}/about/` }]),
  ];
  const stat = (n, label, attr = '') => `<div class="ab-stat"><b${attr}>${n}</b><span>${label}</span></div>`;
  const ch = (no, yr, title, body) => `<li class="ab-step"><span class="ab-step-no">${no}</span><div><em>${yr}</em><h3>${title}</h3><p>${body}</p></div></li>`;
  const map = (from, to, slug, name) => `<a class="ab-map" href="/service/${slug}/"><span class="ab-map-from">그 회사에서 한 일</span><b>${from}</b><span class="ab-map-arrow" aria-hidden="true">↓</span><span class="ab-map-from">여러분 가게에는</span><b class="ab-map-to">${to}</b><i>${name} →</i></a>`;
  return head({
    title: '회사 소개 — 한 고객의 월 매출을 $2만에서 $3,634만으로 | BizHigher',
    description: `BizHigher 대표가 성과 기반 계약으로 10년 넘게 맡은 한 고객사는 Google Analytics 기록으로 누적 온라인 매출 ${krMoney(t.revenue)}, 한 달 최고 ${krMoney(max)}을 냈습니다. 그 경험을 AI 에이전트로 한인 사장님 모두에게 엽니다.`,
    pathName: '/about/',
    jsonLd,
  }) + nav('about') + `
<header class="ab-hero">
  <div class="container">
    ${crumbsHtml([{ name: '홈', url: '/' }, { name: '회사 소개' }])}
    <p class="ab-eyebrow">BizHigher를 만든 이유</p>
    <h1 class="ab-h1">한 고객을 위해 하던 일을,<br><span class="grad">이제 모든 한인 사장님께.</span></h1>
    <div class="ab-big" aria-label="누적 온라인 매출 ${krMoney(t.revenue)}">
      <span class="ab-big-n" data-count="${Math.round(t.revenue)}">$${Math.round(t.revenue).toLocaleString('en-US')}</span>
      <span class="ab-big-l">제가 성과 기반으로 맡았던 고객사 한 곳의 온라인 매출 · Google Analytics 기록 (${pts[0][0].replace('-', '.')} ~ ${pts[pts.length - 1][0].replace('-', '.')})</span>
    </div>
    <div class="ab-stats">
      ${stat(krMoney(max), '한 달 최고 매출')}
      ${stat(t.transactions.toLocaleString('en-US') + '건', '온라인 주문')}
      ${stat(Math.round(t.users / 1e4).toLocaleString('en-US') + '만 명', '사이트 방문자')}
      ${stat(roasX + '배', `검색 광고 수익률(ROAS) · ${CASE.googleAds.period}`)}
    </div>
  </div>
</header>

<section class="section ab-sec">
  <div class="container">
    <p class="ab-kicker">숫자로 보는 여정</p>
    <h2 class="h2 ab-h2">보여주기용 웹사이트에서,<br>한 달 ${krMoney(max)} 매출까지</h2>
    <p class="ab-lead">구매 버튼조차 없던 회사였습니다. 사이트를 쇼핑몰로 바꾸고, 광고·검색·소셜·이메일을 매달 숫자로 고쳐 나갔습니다. 아래는 그 회사의 월별 온라인 매출입니다.</p>
    ${aboutChart()}
    <div class="ab-years">${yrs.map(([yr, v]) => `<div class="ab-yr"><i style="--h:${Math.max(4, Math.round((v / ymax) * 100))}%"></i><b>${krMoney(v)}</b><span>${yr}${yr === pts[pts.length - 1][0].slice(0, 4) && pts[pts.length - 1][0].slice(5) !== '12' ? `<small> (1~${+pts[pts.length - 1][0].slice(5)}월)</small>` : ''}</span></div>`).join('')}</div>
    <p class="ab-foot">출처: 그 회사의 Google Analytics(유니버설 애널리틱스) 전자상거래 보고서, ${CASE.period}. 이 보고서에 매출이 기록된 달은 ${pts[0][0].replace('-', '년 ')}월 ~ ${pts[pts.length - 1][0].replace('-', '년 ')}월입니다. 2020~2021년은 온라인 쇼핑 특수도 함께 탔고, 그 특수가 꺼진 2022년에도 2~11월 매달 $600만~$990만대를 지켰습니다. 고객사 이름은 공개하지 않습니다.</p>
  </div>
</section>

<section class="section section-gray ab-sec">
  <div class="container-narrow">
    <p class="ab-kicker">이야기</p>
    <h2 class="h2 ab-h2">고객 한 명으로 충분했지만,<br>그래서 위태로웠습니다</h2>
    <ol class="ab-story">
      ${ch('1', '시작', '처음엔 "보여주기용" 웹사이트뿐이었습니다', '제품을 소개만 하고 살 수는 없는 사이트였습니다. 제가 광고를 맡으면서 가장 먼저 한 일은 사이트를 결제가 되는 쇼핑몰로 바꾸는 것이었습니다. 손님이 광고를 누르고 들어와서 바로 살 수 있어야 광고비가 매출이 되니까요.')}
      ${ch('2', '10년 넘게', '고객이 벌어야 저도 버는 계약', '계약은 성과 기반이었습니다. 매출이 오르지 않으면 제 수입도 없었습니다. 그래서 광고만이 아니라 검색 노출, 소셜, 이메일, 사이트 개선까지 마케팅에 관한 일은 전부 맡았고, 매달 숫자를 보고 안 되는 것은 끄고 되는 것에 돈을 옮겼습니다.')}
      ${ch('3', '그 결과', `한 달 ${krMoney(max)}`, `월 매출이 수백만 달러를 넘는 회사가 됐고, 가장 많이 판 달에는 한 달에 ${krMoney(max)}을 팔았습니다. 성과 기반이었으니 저도 그 고객 한 곳만으로 충분히 먹고살 수 있었습니다.`)}
      ${ch('4', '하지만', '확장이 안 되는 구조', '풀타임 직원을 뽑기엔 애매한 수입이었고, 새 고객을 받으려면 제 시간이 모자랐습니다. 무엇보다 회사 전체가 고객 한 곳에 기대고 있었습니다. 그 한 곳이 흔들리면 모든 게 흔들리는 구조였습니다.')}
      ${ch('5', '그래서', '그 매출을 내려놓고 BizHigher를 만들었습니다', '이제는 AI 에이전트 여러 개가 동시에 리서치·제작·광고 최적화를 합니다. 예전에 제가 밤새 하던 일을 에이전트들이 병렬로 처리하고, 저는 최종 결과물을 검수하는 데 집중합니다. 한 고객에게 쏟던 방식을, 이제 여러 가게에 동시에 쏟을 수 있게 됐습니다.')}
    </ol>
    <blockquote class="ab-quote">한 회사를 이렇게 키워 본 경험으로, 여러분의 가게가 잘되는 데 최선을 다하겠습니다.<cite>David · BizHigher 대표</cite></blockquote>
  </div>
</section>

<section class="section ab-sec">
  <div class="container">
    <p class="ab-kicker">광고 하나가 아니라, 모든 채널</p>
    <h2 class="h2 ab-h2">매출은 어디서 나왔나</h2>
    <p class="ab-lead">검색 광고가 가장 컸지만 절반이 넘는 매출은 다른 채널에서 나왔습니다. 광고로 처음 온 손님이 다시 찾아오고(직접 방문), 검색에 걸리고, 소셜에서 다시 만나게 만든 결과입니다.</p>
    <div class="ab-ch">${chs.map((c) => { const pct = (c.revenue / chTotal) * 100; return `<div class="ab-ch-row"><span class="ab-ch-n">${CH_KO[c.name] || c.name}</span><span class="ab-ch-bar"><i style="--w:${Math.max(1.5, (pct / ((chs[0].revenue / chTotal) * 100)) * 100).toFixed(1)}%"></i></span><span class="ab-ch-v"><b>${pct.toFixed(1)}%</b>${krMoney(c.revenue)}</span></div>`; }).join('')}</div>
    <p class="ab-foot">채널별 매출 비중 · 같은 Google Analytics 보고서(${CASE.period}). 방문 ${Math.round(t.sessions / 1e4).toLocaleString('en-US')}만 회, 페이지뷰 ${Math.round(t.pageviews / 1e4).toLocaleString('en-US')}만, 방문당 ${t.pagesPerSession}페이지.</p>
  </div>
</section>

<section class="section section-gray ab-sec">
  <div class="container">
    <p class="ab-kicker">같은 방식, 가게 크기에 맞게</p>
    <h2 class="h2 ab-h2">그때 한 일이, 지금 BizHigher 상품입니다</h2>
    <div class="ab-maps">
      ${map('보여주기용 사이트 → 살 수 있는 쇼핑몰', '전화·예약·길찾기가 되는 웹사이트', 'website', '웹사이트 제작')}
      ${map(`검색 광고 수익률 ${roasX}배`, '내 동네 손님만 노리는 구글·메타 광고', 'ads-setup', '광고 셋업')}
      ${map('검색 노출 · 재방문 키우기', '구글 지도·검색·AI 답변에 걸리는 가게', 'seo-aio', 'SEO/AIO 관리')}
      ${map('매달 숫자로 판단', '매달 무엇을 했고 무엇이 늘었는지 리포트', 'ai-marketing-report', 'AI 마케팅 리포트')}
    </div>
  </div>
</section>

<section class="section ab-sec">
  <div class="container">
    <p class="ab-kicker">원본 화면</p>
    <h2 class="h2 ab-h2">지어낸 숫자가 아닙니다</h2>
    <div class="ab-proof">
      <figure><img src="/about/ga-acquisition-2017-2023.jpg" alt="Google Analytics 획득 개요 화면 — 2017년 1월~2023년 10월, 사용자 26,731,007명, 거래 239,991건, 매출 $546,464,221.62" width="1400" height="738" loading="lazy" decoding="async"><figcaption>Google Analytics 획득 개요 · ${CASE.period} · 사용자 ${t.users.toLocaleString('en-US')} · 거래 ${t.transactions.toLocaleString('en-US')} · 매출 $${t.revenue.toLocaleString('en-US')}</figcaption></figure>
      <figure><img src="/about/google-ads-2024.jpg" alt="Google Ads 화면 — 2024년 2월 16일~4월 30일, 클릭 43만, 노출 3,270만, 구매 1,240건, 실제 ROAS 1,045.68%" width="992" height="328" loading="lazy" decoding="async"><figcaption>Google Ads · ${CASE.googleAds.period} · 클릭 ${CASE.googleAds.clicks} · 노출 ${CASE.googleAds.impressions} · 구매 ${CASE.googleAds.purchases}건 · ROAS ${CASE.googleAds.roas}</figcaption></figure>
    </div>
    <div class="ab-honest"><b>솔직하게 말씀드리면</b><p>이 숫자는 전국에 파는 온라인 쇼핑몰 한 곳의 결과입니다. 동네 식당·미용실·치과는 시장 크기도 예산도 다르니 같은 숫자를 약속드리지 않습니다. 다만 하는 방식은 같습니다 — 손님이 살 수 있게 만들고, 광고·검색·리뷰를 매달 숫자로 보고 고칩니다. 내 가게가 지금 어디서 새고 있는지는 60초 무료 진단으로 먼저 확인하실 수 있습니다.</p>
      <div class="ab-cta"><a class="btn btn-primary" href="/free-audit/">내 가게 무료 진단 받기 →</a><a class="btn btn-ghost" href="/pricing/">가격 보기</a></div></div>
  </div>
</section>
<script>
(function () {
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !('IntersectionObserver' in window)) return;
  var root = document.documentElement; root.classList.add('ab-js');
  var done = false; function showAll() { if (done) return; done = true; root.classList.add('ab-in-all'); }
  setTimeout(function () { document.querySelectorAll('.ab-anim').forEach(function (el) { el.classList.add('ab-in'); }); }, 3000);
  var big = document.querySelector('.ab-big-n');
  if (big) { var to = +big.getAttribute('data-count'), t0 = null; big.textContent = '$0';
    function step(ts) { if (!t0) t0 = ts; var p = Math.min(1, (ts - t0) / 2200), e = 1 - Math.pow(1 - p, 4); big.textContent = '$' + Math.round(to * e).toLocaleString('en-US'); if (p < 1) requestAnimationFrame(step); }
    requestAnimationFrame(step); setTimeout(function () { big.textContent = '$' + to.toLocaleString('en-US'); }, 3000); }
  var els = document.querySelectorAll('#abChart, .ab-years, .ab-ch, .ab-step');
  els.forEach(function (el) { el.classList.add('ab-anim'); });
  var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('ab-in'); io.unobserve(e.target); } }); }, { threshold: 0.3 });
  els.forEach(function (el) { io.observe(el); });
})();
</script>
` + FOOTER;
}

/* ---------- 페이지: 가격 ---------- */

/* 비용 질문 FAQ — 화면과 FAQPage 스키마가 같은 배열을 쓴다. 금액은 services.json 에서만 온다 */
function pricingFaqs() {
  const range = (key) => {
    const v = DATA.packages.map((p) => p.prices[key]);
    return `${fmtUsd(Math.min(...v))}~${fmtUsd(Math.max(...v))}`;
  };
  const extraRevision = (DATA.faqs.map((f) => f.a.match(/추가 수정은 건당 (\$\d+)/)).find(Boolean) || [])[1];
  if (!extraRevision) throw new Error('pricingFaqs: services.json faqs 에서 추가 수정 금액을 찾지 못했습니다');
  const adsSetup = DATA.services.find((s) => s.slug === 'ads-setup');
  const six = giftRange('six');
  const annual = giftRange('annual');
  return [
    { q: '마케팅 대행 비용은 한 달에 얼마인가요?',
      a: `패키지는 매달 결제하면 월 ${range('monthly')}, 6개월 선결제는 월 ${range('six')}, 12개월 선결제는 월 ${range('annual')}입니다. 12개월 약정 월 분납은 월 ${range('installment')}입니다. 한 가지만 필요하면 이 페이지의 개별 구독과 원타임 서비스에서 골라 주문하시면 됩니다.` },
    { q: '일반 대행사보다 비용이 낮은 이유는 무엇인가요?',
      a: '견적 미팅, 영업 인력, 사무실 임대료가 가격에 들어 있지 않기 때문입니다. 리서치와 제작은 AI 에이전트들이 동시에 처리해 시간이 줄고, 전문가는 전략과 검수에 집중합니다. 줄어든 시간과 인건비만큼 가격이 내려갑니다.' },
    { q: '표시된 가격 외에 추가 비용이 있나요?',
      a: `대부분의 서비스는 표시된 가격 그대로입니다. 따로 들 수 있는 비용은 광고 플랫폼에 직접 내는 광고비, 웹사이트 도메인, 리뷰 QR 키트 인쇄비, 무료 수정 1회를 넘는 추가 수정(건당 ${extraRevision})입니다. 맞춤 웹사이트의 추가 기능은 상담 후 견적을 드립니다. 광고 운영을 단독으로 구독하면 광고 셋업(${adsSetup.price})을 먼저 진행해야 하고, 월 광고비가 티어 상한을 2개월 연속 넘으면 7일 전에 안내한 뒤 상위 티어 요금이 적용됩니다.` },
    { q: '월간, 6개월, 12개월 플랜은 무엇이 다른가요?',
      a: `기간이 길수록 월 비용이 내려가고 무료 셋업 선물이 커집니다. 선물은 플랜에 따라 6개월 ${fmtUsd(six.min)}~${fmtUsd(six.max)}, 12개월 ${fmtUsd(annual.min)}~${fmtUsd(annual.max)} 상당입니다. 월간 플랜은 셋업 선물이 없는 대신 언제든 해지할 수 있어, 먼저 한 달 써 보고 정하고 싶을 때 맞습니다.` },
    { q: '중간에 해지하면 비용은 어떻게 되나요?',
      a: '월간 플랜과 개별 구독은 Stripe 고객 포털에서 직접 해지하고, 다음 결제부터 청구되지 않습니다. 이미 결제한 달은 환불되지 않고 기간 끝까지 서비스가 제공됩니다. 6·12개월 플랜은 시작 후 30일 안에 해지하면 이미 제공된 서비스와 셋업을 정가로 차감한 뒤 잔여 금액을 환불해 드립니다. 30일이 지나면 환불되지 않고 남은 기간의 서비스가 계속 제공됩니다. 12개월 약정 월 분납을 약정 중에 해지하면 이후 청구는 멈추고, 이미 받은 셋업은 정가로 정산합니다. 분납도 시작 후 30일 안에 해지하면 30일 환불 규정이 먼저 적용됩니다.' },
  ];
}

function pricingPage() {
  const faqs = pricingFaqs();
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: '가격 안내',
      isPartOf: { '@id': WEBSITE_ID },
      publisher: ORG_REF,
      url: `${SITE.domain}/pricing/`,
      inLanguage: 'ko',
      hasPart: DATA.packages.map((p) => ({
        '@type': 'Service',
        name: `${p.name} 플랜`,
        provider: ORG_REF,
        url: `${SITE.domain}/package/${p.slug}/`,
        offers: { '@type': 'Offer', price: p.prices.annual, priceCurrency: 'USD' },
      })),
    },
    breadcrumbList([
      { name: '홈', url: `${SITE.domain}/` },
      { name: '가격', url: `${SITE.domain}/pricing/` },
    ]),
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
    },
  ];
  return head({
    title: '마케팅 대행 비용, 견적 없이 바로 확인 — 월 $139부터 | BizHigher',
    description: '미국 한인 비즈니스 마케팅 대행 비용을 전부 공개합니다. 견적 미팅과 숨은 비용 없이 패키지 월 $139부터, 개별 서비스 $19부터. 대행사 절반 이하 가격, 장기 플랜 30일 만족 보장.',
    pathName: '/pricing/',
    jsonLd,
  }) + nav('pricing') + `
<header class="page-head">
  <div class="container">
    <h1 class="page-title">미팅은 없애고, AI 에이전트는 동시에.<br>그래서 대행사 절반 이하입니다.</h1>
    <p class="page-sub" style="max-width:760px;line-height:1.7;">일반 대행사는 미팅을 잡고, 견적서를 보내고, 담당자 한 명이 작업을 하나씩 처리합니다. 그 시간과 인건비가 그대로 청구서에 붙습니다. BizHigher는 리서치·제작·광고 최적화를 AI 에이전트들이 동시에 처리하고, 전문가는 전략과 검수에만 집중합니다. 견적을 기다릴 필요 없이 가격을 보고, 고르고, 오늘 시작하세요.</p>
  </div>
</header>
${packageMatrixSection()}
<section class="section section-gray">
  <div class="container-narrow">
    <h2 class="h2">개별 구독</h2>
    <div class="price-list">
      ${DATA.services.filter((s) => s.type === 'subscription').map((s) => `<a href="/service/${s.slug}/" class="price-item"><span><span class="price-item-name">${s.name}</span><span class="price-item-meta">${s.shortDescription}</span></span><span class="price-item-price">${s.price}</span></a>`).join('')}
    </div>
    <p class="note-text">모든 구독은 Stripe 고객 포털에서 직접 해지할 수 있습니다 · 구독 고객 전원 월간 성과 리포트 무료</p>
  </div>
</section>
<section class="section">
  <div class="container-narrow">
    <h2 class="h2">원타임 서비스</h2>
    <div class="price-list">
      ${DATA.services.filter((s) => s.type !== 'subscription').map((s) => `<a href="/service/${s.slug}/" class="price-item"><span><span class="price-item-name">${s.name}</span><span class="price-item-meta">${s.shortDescription}</span></span><span class="price-item-price">${s.price === '$149~' ? '$149 / $249' : s.price}</span></a>`).join('')}
    </div>
    <p class="note-text">모든 원타임 상품에 수정 1회 무료 포함 · 작업 시작 전 전액 환불</p>
  </div>
</section>
<section class="section section-gray">
  <div class="container-narrow">
    <h2 class="h2">비용에 대해 자주 묻는 질문</h2>
    ${faqs.map((f, k) => `<details class="faq-item"${k === 0 ? ' open' : ''}><summary class="faq-q">${f.q}</summary><p class="faq-a">${f.a}</p></details>`).join('')}
  </div>
</section>
` + FOOTER;
}

/* ---------- 페이지: 무료 진단 ---------- */

function auditPage() {
  const guide = loadServiceGuide('free-audit', 'pages');
  return head({
    title: '무료 AI 마케팅 진단 — 내 가게 마케팅 점수 확인 | BizHigher',
    description: '60초 만에 우리 가게가 구글에서 어떻게 보이는지 AI가 분석해 드립니다. 가입 없이 무료로 진단받으세요.',
    pathName: '/free-audit/',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: '무료 AI 마케팅 진단',
        url: `${SITE.domain}/free-audit/`,
        description: '업체명과 지역만 입력하면 구글 프로필·리뷰·웹사이트·경쟁 업체 3곳을 AI가 분석해 100점 만점 진단 리포트를 60초 안에 발급합니다.',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'ko',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
        provider: ORG_MIN,
      },
      breadcrumbList([
        { name: '홈', url: `${SITE.domain}/` },
        { name: '무료 진단', url: `${SITE.domain}/free-audit/` },
      ]),
      ...(guide && guide.faqs.length ? [{
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: guide.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') } })),
      }] : []),
    ],
  }) + nav('audit') + `
<section class="audit-hero">
  <div class="container-narrow">
    <p class="eyebrow">무료 · 60초 · 가입 불필요</p>
    <h1 class="h1">내 가게 마케팅,<br>몇 점일까요?</h1>
    <p class="hero-sub">구글에서 우리 가게가 어떻게 보이는지 AI가 분석해 드립니다. 60초 안에 이 화면에서 바로 리포트가 열립니다.</p>
    <form class="audit-form" id="audit-form">
      <input type="text" name="business" placeholder="업체명 (예: 하나 안경원)" class="input" required>
      <input type="text" name="location" placeholder="${AUDIT_PLACEHOLDER_LOCATION}" class="input" required>
      <input type="email" name="email" placeholder="이메일" class="input" required>
      <button type="submit" class="btn btn-primary btn-block">무료 진단 시작 →</button>
      ${AUDIT_LOADER_HTML}
      <div class="form-msg" id="form-msg"></div>
    </form>
    <p class="note-text">분석에 20~40초 정도 걸립니다. 완료되면 리포트 화면으로 자동 이동합니다. 스팸은 보내지 않습니다.</p>
    <p class="audit-sample"><a href="/report/sample">📄 제출 전에 리포트가 어떻게 생겼는지 먼저 보기 →</a></p>
  </div>
</section>
<section class="section section-gray">
  <div class="container">
    <h2 class="h2">진단 리포트에 담기는 것</h2>
    <div class="grid3">
      <div class="step-card"><h3 class="h3">5개 영역 점수</h3><p class="body-sm">구글 노출 · 리뷰·평판 · 웹사이트 · 정보 완성도 · 경쟁사 대비 — 100점 만점 채점</p></div>
      <div class="step-card"><h3 class="h3">가장 급한 문제 2가지</h3><p class="body-sm">왜 문제인지, 방치하면 어떻게 되는지, 무엇부터 고치면 되는지 설명합니다</p></div>
      <div class="step-card"><h3 class="h3">다음 단계 추천</h3><p class="body-sm">지금 상황에서 가장 효과적인 서비스를 추천해 드립니다 — 강요는 없습니다</p></div>
    </div>
    <div class="hero-ctas" style="margin-top:28px;justify-content:center;"><a href="/report/sample" class="btn btn-ghost">샘플 리포트 열어보기 →</a></div>
  </div>
</section>
${guide && guide.guide ? `
<section class="section svc-guide">
  <div class="container-narrow">
    <article class="post-body">${mdToHtml(guide.guide).html}</article>
  </div>
</section>` : ''}
${guide && guide.faqs.length ? `
<section class="section section-gray">
  <div class="container-narrow">
    <h2 class="h2">자주 묻는 질문</h2>
    ${guide.faqs.map((f, k) => `<details class="faq-item"${k === 0 ? ' open' : ''}><summary class="faq-q">${f.q}</summary><p class="faq-a">${f.a}</p></details>`).join('')}
    <div class="hero-ctas" style="margin-top:24px;justify-content:center;"><a href="#audit-form" class="btn btn-primary">지금 무료 진단 받기 →</a></div>
  </div>
</section>` : ''}
<script>
${AUDIT_LOADER_JS}
var auditLd = mkAuditLoader(document.getElementById('audit-form'));
document.getElementById('audit-form').addEventListener('submit', async function (e) {
  e.preventDefault();
  const msg = document.getElementById('form-msg');
  const btn = this.querySelector('button');
  btn.disabled = true; btn.textContent = 'AI가 분석 중입니다…';
  auditLd.start();
  try {
    const body = Object.fromEntries(new FormData(this).entries()); body.ref = window.bhRef ? window.bhRef() : '';
    const res = await fetch('/api/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error('server');
    const result = await res.json();
    if (result.reportUrl) {
      btn.textContent = '리포트 여는 중...';
      auditLd.done();
      window.mkLead('free_audit', {}, function () { window.location.href = result.reportUrl; });
      return;
    }
    auditLd.stop(); window.mkLead('free_audit', { report: 'no' });
    msg.className = 'form-msg success';
    msg.textContent = '접수되었습니다! 영업일 1일 안에 진단 리포트를 이메일로 보내드릴게요.';
    this.reset();
    btn.textContent = '접수 완료 ✓';
  } catch (err) {
    auditLd.stop();
    msg.className = 'form-msg error';
    msg.textContent = '일시적인 오류가 발생했습니다. 잠시 후 다시 시도하시거나 ${SITE.email} 로 보내주세요.';
    btn.disabled = false; btn.textContent = '무료 진단 시작 →';
  }
});
</script>
<script>
/* 마케팅코리안 등에서 #business=&location=&email=&auto=1 로 넘어오면 폼을 채우고(auto=1이면) 바로 진단을 시작한다. */
(function () {
  var form = document.getElementById('audit-form');
  if (!form || !location.hash || location.hash.length < 2) return;
  var p = new URLSearchParams(location.hash.slice(1));
  var filled = 0;
  ['business', 'location', 'email'].forEach(function (k) {
    var v = (p.get(k) || '').trim().slice(0, 200);
    var el = form.querySelector('[name="' + k + '"]');
    if (el && v) { el.value = v; filled++; }
  });
  if (!filled) return;
  history.replaceState(null, '', location.pathname + location.search);
  form.scrollIntoView({ block: 'center' });
  if (p.get('auto') === '1' && filled === 3 && form.checkValidity()) {
    if (form.requestSubmit) form.requestSubmit(); else form.querySelector('button').click();
  }
})();
</script>
` + FOOTER_MEGA;
}

/* ---------- 페이지: 서비스 상세 ---------- */

/* 구독 서비스 → 포함된 최저 플랜 매핑 (상세 페이지 업셀 배너용) */
const PLAN_OF = {
  'gbp-posting': 'local-starter', 'review-reply': 'local-starter', 'ad-creative-pack': 'local-starter',
  'local-listing-care': 'local-starter', 'care-plan': 'local-starter',
  'seo-aio': 'local-growth', 'shortform-video': 'local-growth',
  'ads-management': 'local-premium', 'seo-blog-pack': 'local-premium',
};

function planHint(s) {
  const pslug = PLAN_OF[s.slug];
  if (!pslug) return '';
  const p = DATA.packages.find((x) => x.slug === pslug);
  if (!p) return '';
  const disc = Math.round((1 - p.prices.annual / p.sum) * 100);
  return `
<div class="plan-hint">
  <span class="plan-hint-badge">플랜 포함</span>
  <span>이 서비스는 <b>${p.name} 플랜</b>에 포함되어 있습니다 — 묶으면 개별 대비 <b>${disc}% 절약</b> + 12개월 셋업 무료</span>
  <a href="/package/${p.slug}/">플랜 보기 →</a>
</div>`;
}

/* 함께 보면 좋은 서비스 — 같은 카테고리 먼저, 나머지는 자기 위치에서 돌려가며 채운다.
   예전엔 항상 앞의 3개만 노출돼 뒤쪽 서비스로 가는 내부 링크가 거의 없었다. */
function relatedServices(s, n = 3) {
  const all = DATA.services;
  const i = all.findIndex((x) => x.slug === s.slug);
  const rotated = all.slice(i + 1).concat(all.slice(0, i));
  return [...rotated.filter((x) => x.cat === s.cat), ...rotated.filter((x) => x.cat !== s.cat)].slice(0, n);
}

function servicePage(s, posts) {
  const url = `${SITE.domain}/service/${s.slug}/`;
  const crumbs = [
    { name: '홈', url: `${SITE.domain}/` },
    { name: '서비스', url: `${SITE.domain}/services/` },
    { name: s.name, url },
  ];
  // 검색 결과용 설명 — shortDescription(30자 안팎)만으로는 짧아서 가격·대상·구매 방식을 붙인다
  const priceTxt = s.priceSub.includes('$') ? s.priceSub : `${s.price} · ${s.priceSub}`;
  const metaDesc = `${s.shortDescription.replace(/[.。]$/, '')}. ${s.name} ${priceTxt}. 미국 한인 비즈니스를 위한 AI 광고회사의 정찰제 — 견적 미팅 없이 바로 주문하세요.`;
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Service',
      name: s.name,
      description: s.shortDescription,
      provider: ORG_MIN,
      areaServed: { '@type': 'Country', name: 'United States' },
      url,
      offers: {
        '@type': 'Offer',
        price: priceToNumber(s.price),
        priceCurrency: 'USD',
        url,
        availability: 'https://schema.org/InStock',
        ...(s.type === 'subscription' ? { priceSpecification: { '@type': 'UnitPriceSpecification', price: priceToNumber(s.price), priceCurrency: 'USD', unitText: 'MONTH' } } : {}),
      },
    },
    breadcrumbList(crumbs),
  ];
  const guide = loadServiceGuide(s.slug);
  const faqs = [...(s.faqs || []), ...(guide ? guide.faqs : [])];
  if (faqs.length) {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
    });
  }
  const relatedPosts = (posts || []).filter((x) => x.related === s.slug).slice(0, 3);
  // Stripe 링크가 아직 없는 상품은 상담(이메일) CTA로 폴백
  const consultHref = `mailto:${SITE.email}?subject=${encodeURIComponent('[상담 신청] ' + s.name)}&body=${encodeURIComponent('업체명:\n연락처:\n궁금한 점:')}`;
  const optionA = s.stripeLinkA
    ? `<a href="${s.stripeLinkA}" class="btn btn-primary btn-block">${s.optionALabel}</a>`
    : `<a href="${consultHref}" class="btn btn-primary btn-block">${s.optionALabel || '상담 신청하기'}</a>`;
  const optionB = s.stripeLinkB
    ? `<a href="${s.stripeLinkB}" class="btn btn-ghost btn-block">${s.optionBLabel}</a>`
    : (s.optionBLabel ? `<a href="${consultHref}" class="btn btn-ghost btn-block">${s.optionBLabel}</a>` : '');
  const optionC = s.stripeLinkC
    ? `<a href="${s.stripeLinkC}" class="btn btn-ghost btn-block">${s.optionCLabel}</a>`
    : (s.optionCLabel ? `<a href="${consultHref}" class="btn btn-ghost btn-block">${s.optionCLabel}</a>` : '');
  return head({
    title: `${s.name} ${s.price} — 한인 비즈니스 AI 광고회사 | BizHigher`,
    description: metaDesc,
    pathName: `/service/${s.slug}/`,
    jsonLd,
  }) + nav('services') + `
<header class="detail-head">
  <div class="container-narrow">
    ${crumbsHtml(crumbs)}
    ${badgeHtml(s)}
    <h1 class="detail-title">${s.name}</h1>
    <p class="detail-sub">${s.shortDescription}</p>
    <div class="pricebox">
      <div class="pricebox-row"><span class="pricebox-price">${s.price}</span><span class="pricebox-sub">${s.priceSub}</span></div>
      ${optionA}
      ${optionB}
      ${optionC}
      ${s.stripeLinkA
        ? trustStrip(s.type === 'subscription' ? 'subscription' : 'one-time', { dark: true, delivery: s.delivery })
        : '<p class="pricebox-secure">📩 상담 신청 시 1영업일 내 회신드립니다 · 부담 없이 문의하세요</p>'}
    </div>
    ${planHint(s)}
  </div>
</header>
<section class="detail-body">
  <div class="container-narrow">
    ${gallerySectionFor(s)}
    <h2 class="h2-left">포함 내역</h2>
    <ul class="includes-list">${s.includes.map((i) => `<li>${i}</li>`).join('')}</ul>
    <h2 class="h2-left">${s.descriptionTitle}</h2>
    <div class="detail-desc">${s.description.map((p) => `<p>${p}</p>`).join('')}</div>
  </div>
</section>
${TOOLS.own.some((t) => t.service === s.slug) ? `
<section class="section" style="padding-bottom:0;">
  <div class="container-narrow">
    ${TOOLS.own.filter((t) => t.service === s.slug).map((t) => `<a href="/tools/${t.slug}/" class="hub-callout">🧰 먼저 무료로 해보기: <b>${t.name}</b> →</a>`).join('')}
  </div>
</section>` : ''}
${guide && guide.guide ? `
<section class="section svc-guide">
  <div class="container-narrow">
    <article class="post-body">${mdToHtml(guide.guide).html}</article>
  </div>
</section>` : ''}
<section class="section section-gray">
  <div class="container">
    <h2 class="h2">주문 후 이렇게 진행됩니다</h2>
    <div class="grid4">
      <div class="step-card"><span class="proc-num">1</span><p class="tl-tag">5분</p><h3 class="h3">비즈니스 정보 입력</h3><p class="body-sm">결제 직후 간단한 질문지 작성 (최초 1회만)</p></div>
      <div class="step-card"><span class="proc-num">2</span><h3 class="h3">AI 제작</h3><p class="body-sm">AI가 브랜드 정보를 바탕으로 초안을 제작합니다</p></div>
      <div class="step-card"><span class="proc-num">3</span><h3 class="h3">전문가 검수</h3><p class="body-sm">마케팅 전문가가 품질·사실관계를 확인합니다</p></div>
      <div class="step-card"><span class="proc-num">4</span><h3 class="h3">딜리버리</h3><p class="body-sm">이메일로 결과물과 사용 가이드를 받아보세요</p></div>
    </div>
  </div>
</section>
<section class="section">
  <div class="container">
    <h2 class="h2">함께 보면 좋은 서비스</h2>
    <div class="grid3">
      ${relatedServices(s).map(productCard).join('')}
    </div>
  </div>
</section>
${faqs.length ? `
<section class="section section-gray">
  <div class="container-narrow">
    <h2 class="h2">자주 묻는 질문</h2>
    ${faqs.map((f, i) => `<details class="faq-item"${i === 0 ? ' open' : ''}><summary class="faq-q">${f.q}</summary><p class="faq-a">${f.a}</p></details>`).join('')}
  </div>
</section>` : ''}
${relatedPosts.length ? `
<section class="section">
  <div class="container">
    <h2 class="h2">관련 가이드 읽어보기</h2>
    <div class="grid3">${relatedPosts.map(blogCard).join('')}</div>
  </div>
</section>` : ''}
` + FOOTER;
}

/* ---------- 페이지: 주문 완료 + 인테이크 ---------- */

/* 비즈니스 로그인 (2026-11-07) — 구글·카카오 버튼 → functions/auth/[[path]].js → /my/ 대시보드. 데모는 /my/demo(D1 없이 functions/c/_demo.js)
   검색 제외. 오류·로그아웃 안내는 ?err=setup|cancel|state|fail&p=google|kakao · ?out=1 을 스크립트가 읽어 띄운다(없어도 버튼은 동작) */
function loginPage() {
  return head({
    title: 'BizHigher 비즈니스 로그인',
    description: '구글이나 카카오 계정으로 클릭 한 번에 들어와 결정할 것·새 소식·월간 리포트·받은 결과물을 한 화면에서 보세요.',
    pathName: '/login/',
    noindex: true,
  }) + nav('') + `
<section class="lg-wrap">
  <div class="container lg-grid">
    <div class="lg-card">
      <p class="eyebrow">BizHigher 고객 전용</p>
      <h1 class="lg-h1">비즈니스 로그인</h1>
      <p class="lg-sub">비밀번호 없이 구글·카카오로 바로 들어옵니다. 휴대폰이면 카카오톡이 열려 한 번만 누르면 됩니다.</p>
      <ul class="lg-gets">
        <li><b>무료 도구 하루 10회</b><span>로그인하지 않으면 하루 2회 · 이메일 입력도 생략</span></li>
        <li><b>내 무료 진단 리포트·추천</b><span>점수와 우리 가게에 맞는 다음 할 일을 한곳에</span></li>
        <li><b>새 마케팅 가이드</b><span>주 3편 새 글을 로그인 화면에서 먼저</span></li>
        <li><b>고객이면 결과물·리포트·결정할 것</b><span>진행 상황을 실시간으로</span></li>
      </ul>
      <div class="lg-msg" id="lg-msg" role="status" hidden></div>
      <a class="lg-btn lg-g" href="/auth/google"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg><span>Google 계정으로 계속하기</span></a>
      <a class="lg-btn lg-k" href="/auth/kakao"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#191919" d="M12 3.2c-5.3 0-9.6 3.4-9.6 7.6 0 2.7 1.8 5.1 4.5 6.4l-1.1 4.1c-.1.4.3.6.6.4l4.8-3.2c.3 0 .5.1.8.1 5.3 0 9.6-3.4 9.6-7.7S17.3 3.2 12 3.2z"/></svg><span>카카오로 계속하기</span></a>
      <ul class="lg-help">
        <li><b>처음이세요?</b> 결제·질문지에 쓰신 이메일의 구글 계정이면 바로 열립니다.</li>
        <li><b>카카오나 다른 계정이면</b> 받으신 메일의 고객 페이지 링크를 열고 위쪽 [연결] 버튼을 한 번 눌러 주세요. 다음부터는 여기서 바로 열립니다.</li>
      </ul>
      <div class="lg-or"><span>아직 고객이 아니라면</span></div>
      <a class="lg-demo" href="/my/demo">데모 사장님 화면 둘러보기 <i>→</i></a>
      <p class="lg-fine">로그인하면 계정 이름·이메일만 받습니다. 비밀번호·연락처·친구 목록은 받지 않습니다. <a href="/privacy/">개인정보처리방침</a></p>
    </div>
    <div class="lg-peek" aria-hidden="true">
      <div class="lg-peek-top"><span class="lg-dot"></span>순두부 하우스 · 사장님 페이지</div>
      <div class="lg-peek-hello"><b>순두부 하우스 사장님, 안녕하세요</b><div class="lg-pills"><span class="hot">결정할 것 <b>3</b></span><span>최근 30일 한 일 <b>39</b></span><span>전체 진행 <b>94%</b></span></div></div>
      <div class="lg-peek-grid">
        <div class="lg-tile lg-t-dec"><em>결정할 것</em><b>12월 게시물 캘린더</b><span>✓ 이대로 진행 · 수정 요청</span></div>
        <div class="lg-tile lg-t-ad"><em>광고 소재 고르기</em><div class="lg-thumbs"><i style="background-image:url('/showcase/lunch-set.jpg')"></i><i style="background-image:url('/showcase/seafood-sundubu-n.jpg')"></i><i style="background-image:url('/showcase/lunch-interior.jpg')"></i></div></div>
        <div class="lg-tile lg-t-news"><em>새 소식</em><span>📍 구글 프로필에 새 게시물</span><span>💬 새 리뷰 답글</span><span>📦 10월 월간 리포트 도착</span></div>
        <div class="lg-tile lg-t-rep"><em>10월 리포트</em><b>86<small>/100</small></b><span>지도 3위 안 17/49</span></div>
      </div>
    </div>
  </div>
</section>
<script>
(function () {
  try {
    var q = new URLSearchParams(location.search), el = document.getElementById('lg-msg');
    var p = q.get('p') === 'kakao' ? '카카오' : 'Google';
    var M = { setup: p + ' 로그인은 준비 중입니다. 지금은 받으신 메일의 고객 페이지 링크로 들어와 주세요.', cancel: '로그인을 취소하셨습니다.', state: '로그인 시간이 지났어요. 버튼을 다시 눌러 주세요.', fail: p + ' 계정 확인에 실패했습니다. 잠시 뒤 다시 시도해 주세요.' };
    var t = q.get('out') ? '로그아웃했습니다.' : M[q.get('err')];
    if (t && q.get('why')) t += ' (오류 코드: ' + q.get('why').replace(/[^\w-]/g, '').slice(0, 40) + ')';
    if (t && el) { el.textContent = t; el.hidden = false; if (q.get('err')) el.classList.add('err'); }
    /* 무료 도구 등에서 넘어왔으면 로그인 뒤 그 페이지로 돌아간다 */
    var nx = q.get('next');
    if (nx && /^\/(?!\/)/.test(nx)) document.querySelectorAll('.lg-btn').forEach(function (a) { a.href = a.getAttribute('href') + '?next=' + encodeURIComponent(nx); });
  } catch (e) {}
})();
</script>
` + FOOTER_BASE;
}

function thanksDonePage() {
  return head({
    title: '질문지를 받았습니다 — 이제 이렇게 진행됩니다 | BizHigher',
    description: '질문지 제출이 완료되었습니다. 확인 연락, 첫 결과물, 180일 운영까지 앞으로의 진행 순서를 안내합니다.',
    pathName: '/thanks/done/',
    noindex: true,
  }) + nav('') + `
<section class="audit-hero">
  <div class="container-narrow">
    <p class="eyebrow">질문지 제출 완료 ✓</p>
    <h1 class="h1" style="font-size:40px;"><span id="done-biz">사장님</span>, 잘 받았습니다!</h1>
    <p class="hero-sub">지금부터 <b>딜리버리 기한이 시작</b>됩니다. 이 페이지는 북마크해 두시면 진행 순서를 언제든 다시 볼 수 있습니다.<span id="done-files"></span></p>
  </div>
</section>
<section class="section section-gray">
  <div class="container">
    <h2 class="h2">이제 이렇게 진행됩니다</h2>
    <div class="grid4">
      <div class="step-card"><span class="proc-num">1</span><p class="tl-tag">24시간 안</p><h3 class="h3">확인 연락</h3><p class="body-sm">담당자 휴대폰·이메일로 연락드립니다. 빠진 정보가 있으면 그때 여쭙고, 바로 작업을 시작합니다.</p></div>
      <div class="step-card"><span class="proc-num">2</span><p class="tl-tag">첫 며칠</p><h3 class="h3">경쟁사 분석 → 첫 결과물</h3><p class="body-sm">같은 동네 경쟁 가게 3곳과 비교해 무엇이 부족한지 먼저 잡고, 상품별 기한(영업일) 안에 첫 결과물을 이메일로 보내드립니다.</p></div>
      <div class="step-card"><span class="proc-num">3</span><p class="tl-tag">받으신 뒤</p><h3 class="h3">검토·수정</h3><p class="body-sm">결과물 이메일에 회신으로 수정을 요청하세요. 수정 1회는 무료입니다. 결과물에는 사용 가이드가 함께 갑니다.</p></div>
      <div class="step-card" id="done-step4"><span class="proc-num">4</span><p class="tl-tag">180일</p><h3 class="h3">월 1회 승인, 나머지는 자동</h3><p class="body-sm">패키지는 매달 게시물·광고 문구 캘린더를 한 번에 보내드리고, 승인하시면 나머지는 저희가 운영합니다. 월간 리포트로 숫자를 확인하세요.</p></div>
    </div>
  </div>
</section>
<section class="section">
  <div class="container-narrow">
    <h2 class="h2">미리 해 두시면 더 빨라집니다</h2>
    <div class="audit-form" style="margin-top:20px;box-shadow:none;border:1px solid var(--line);">
      <div>
        <p style="font-weight:800;color:var(--navy-900,#0A1B4D);font-size:16px;margin-bottom:6px;">1. 구글 비즈니스 프로필 관리자 초대</p>
        <p class="body-sm">구글 지도 정보 정리·리뷰 답글·게시물은 프로필 안에서 작업합니다. 프로필 <b>소유자 계정</b>으로 로그인해 <b>사용자 추가 → hello@bizhigher.com → 관리자</b>로 초대해 주세요. 초대가 오면 저희가 수락합니다. (소유권은 사장님께 그대로 남습니다)</p>
      </div>
      <div style="margin-top:14px;">
        <p style="font-weight:800;color:var(--navy-900,#0A1B4D);font-size:16px;margin-bottom:6px;">2. 사진·자료는 언제든 더 보내주세요</p>
        <p class="body-sm">매장·상품 사진, 로고 원본, 메뉴판은 많을수록 결과물이 좋아집니다. hello@bizhigher.com 으로 보내시면 같은 작업에 붙여 둡니다.</p>
      </div>
      <div style="margin-top:14px;">
        <p style="font-weight:800;color:var(--navy-900,#0A1B4D);font-size:16px;margin-bottom:6px;">3. 광고·웹사이트 접근 권한</p>
        <p class="body-sm">광고 계정, 도메인, 웹사이트 로그인이 필요한 상품은 확인 연락 때 담당자가 한 번에 안내해 드립니다. 미리 준비하지 않으셔도 됩니다.</p>
      </div>
    </div>
    <p class="note-text">궁금한 점은 언제든 hello@bizhigher.com · 이 안내는 이메일로도 보내드립니다.</p>
  </div>
</section>
<script>
(function () {
  var q = new URLSearchParams(location.search);
  var b = (q.get('b') || '').trim();
  if (b) document.getElementById('done-biz').textContent = b + ' 사장님';
  var n = Number(q.get('files') || 0);
  if (n > 0) document.getElementById('done-files').textContent = ' 첨부하신 사진·파일 ' + n + '개도 잘 받았습니다.';
  var svc = q.get('service') || '';
  if (svc.indexOf('local-') !== 0) { var s4 = document.getElementById('done-step4'); if (s4) s4.style.display = 'none'; }
})();
</script>
` + FOOTER_BASE; // 결제 고객 페이지 — 무료 진단 CTA 띠는 넣지 않는다
}

function thanksPage() {
  return head({
    title: '주문 완료 — 작업 정보를 알려주세요 | BizHigher',
    description: 'BizHigher 주문이 완료되었습니다. 작업 시작을 위한 질문지를 작성해주세요.',
    pathName: '/thanks/',
    noindex: true,
  }) + nav('') + `
<section class="audit-hero">
  <div class="container-narrow">
    <p class="eyebrow">결제 완료 ✓</p>
    <h1 class="h1" style="font-size:40px;">주문 감사합니다!</h1>
    <p class="hero-sub">작업을 시작하려면 아래 질문지만 작성해주세요. 5분이면 충분하고, <b>이 질문지가 제출된 시점부터 딜리버리 기한(영업일 기준)이 시작됩니다.</b></p>
    <form class="audit-form" id="intake-form" style="max-width:560px;">
      <input type="hidden" name="service" id="service-field" value="">
      <div class="place-box" id="place-box">
        <div class="file-title">🔎 구글에서 내 가게 찾기 <small style="font-weight:500;color:#6B7280">— 고르면 주소·전화·영업시간·카테고리가 자동으로 채워집니다</small></div>
        <div style="display:flex;gap:8px;margin-top:8px"><input type="text" id="place-q" placeholder="상호 + 도시 (예: New Optix Garden Grove)" class="input" style="flex:1;padding:12px 14px"><button type="button" class="btn btn-primary" id="place-go" style="white-space:nowrap;padding:0 16px">찾기</button></div>
        <div id="place-list" class="place-list"></div>
        <div id="place-picked" class="place-picked" style="display:none"></div>
      </div>
      <p class="form-sec">🏪 업소 정보</p>
      <input type="text" name="business" placeholder="업체명 (한글/영문)" class="input" required>
      <input type="text" name="links" placeholder="구글 프로필·웹사이트·SNS 링크 (있는 것만, 위에서 골랐으면 자동)" class="input">
      <p class="form-sec">👤 담당자 (연락 받으실 분)</p>
      <input type="text" name="contact_name" placeholder="담당자 성함" class="input" required>
      <input type="text" name="phone" placeholder="담당자 휴대폰 (문자 가능한 번호 — 업소 대표번호가 아니어도 됩니다)" class="input" required>
      <input type="email" name="email" placeholder="담당자 이메일 (결제하신 이메일)" class="input" required>
      <label class="file-box" id="file-box">
        <input type="file" id="intake-files" multiple accept="image/*,.pdf,.svg,.heic">
        <span class="file-title">📎 사진·로고·메뉴판 첨부 (선택)</span>
        <span class="file-sub">매장 외관·내부·대표 상품 사진, 로고 파일, 메뉴판 PDF — 최대 30개, 개당 10MB. 사진이 있으면 결과물 품질이 크게 좋아집니다.</span>
        <span class="file-list" id="file-list"></span>
      </label>

      <!-- 웹사이트 제작 전용 질문 (service가 website로 시작할 때만 표시) -->
      <div id="website-extra" style="display:none;">
        <p style="font-weight:800;color:var(--navy-900,#0A1B4D);margin:18px 0 10px;font-size:15px;">🌐 웹사이트 제작 질문지</p>
        <input type="text" data-label="현재 웹사이트·원하는 도메인" id="wx-domain" placeholder="현재 웹사이트 주소 또는 원하는 도메인 (예: mystore.com — 미정이면 비워두세요)" class="input">
        <input type="text" data-label="업종·한줄소개" placeholder="업종과 가게 한 줄 소개 (예: 가든그로브 안경점, 한국어 상담)" class="input">
        <textarea data-label="꼭 들어갈 내용" placeholder="홈페이지에 꼭 들어가야 할 내용 — 영업시간, 대표 서비스/메뉴와 가격, 주차 안내, 예약 방법 등" class="input" rows="3" style="resize:vertical;"></textarea>
        <select data-label="로고 보유" class="input">
          <option value="">로고가 있나요?</option>
          <option>로고 파일 있음 (위 첨부란에 올렸어요)</option>
          <option>로고 없음 — 텍스트 로고로 진행</option>
          <option>로고 없음 — 로고 제작도 관심 있어요</option>
        </select>
        <input type="text" data-label="사진 자산" placeholder="매장·상품 사진 링크 (구글드라이브/카카오 등, 위 첨부란에 올렸으면 비워두세요)" class="input">
        <input type="text" data-label="참고 사이트" placeholder="마음에 드는 참고 사이트 주소 (있다면)" class="input">
        <input type="text" data-label="선호 분위기" placeholder="선호하는 색·분위기 (예: 깔끔한 화이트, 고급스러운 네이비)" class="input">
      </div>
      <!-- 광고 예산·목표 — 광고 셋업·운영·소재·Premium 주문에 표시 (2026-11-03: 질문지에 예산이 없어 광고 설계(ads-2)가 일 $20 으로 가정하고 [확인 필요]를 달았다) -->
      <div id="ads-extra" style="display:none;">
        <p style="font-weight:800;color:var(--navy-900,#0A1B4D);margin:18px 0 6px;font-size:15px;">📣 광고 예산·목표</p>
        <p style="font-size:13.5px;color:var(--ink-600,#5B6472);margin:0 0 10px;line-height:1.6;">광고비는 사장님 카드로 구글·메타에 직접 결제되고, BizHigher 요금에는 들어 있지 않습니다. 대략적인 범위만 알려 주시면 그 안에서 설계합니다.</p>
        <select data-label="월 광고비 예산" class="input">
          <option value="">한 달 광고비는 어느 정도 생각하세요?</option>
          <option>$300 미만</option>
          <option>$300~600</option>
          <option>$600~1,000</option>
          <option>$1,000~2,000</option>
          <option>$2,000 이상</option>
          <option>아직 모르겠어요 — 추천해 주세요</option>
        </select>
        <input type="text" data-label="광고 목표" placeholder="광고로 가장 원하는 것 (예: 검안 예약 전화, 첫 방문 손님, 단체 주문)" class="input">
        <input type="text" data-label="광고에 넣을 혜택" placeholder="광고에 넣을 혜택·이벤트와 종료일 (있다면, 예: 첫 방문 검안 $20 할인 — 12/31까지)" class="input">
      </div>
      <!-- 구글 계정 (GA4·Search Console 소유) — 웹사이트·분석·SEO·패키지 주문에 표시 -->
      <div id="google-extra" style="display:none;">
        <p style="font-weight:800;color:var(--navy-900,#0A1B4D);margin:18px 0 6px;font-size:15px;">📊 방문 통계·검색 데이터 (GA4 · Search Console)</p>
        <p style="font-size:13.5px;color:var(--ink-600,#5B6472);margin:0 0 10px;line-height:1.6;">사이트 방문·전화 클릭·검색 노출을 매달 리포트로 받으시려면 구글 계정이 하나 필요합니다. 계정은 사장님 소유로 만들고 BizHigher 는 보기 권한만 받습니다. 없으면 BizHigher 가 대신 만들어 두었다가 해지 시 넘겨 드립니다.</p>
        <select data-label="구글 계정(GA4·서치콘솔 소유)" class="input" id="g-acct">
          <option value="">구글 계정이 있으신가요?</option>
          <option>있음 — 내 구글 계정으로 만들어 주세요 (10분 통화로 함께 설정)</option>
          <option>없음 — BizHigher 계정으로 만들고 해지 시 넘겨 주세요</option>
          <option>이미 GA4·서치콘솔이 있어요 — hello@bizhigher.com 을 초대할게요</option>
        </select>
        <input type="email" data-label="구글 계정 이메일" placeholder="구글 계정 이메일 (Gmail 또는 Workspace — '있음'일 때)" class="input">
      </div>

      <textarea name="notes" placeholder="비즈니스 소개와 요청사항을 자유롭게 적어주세요 — 주 고객층, 강점, 강조하고 싶은 것, 피하고 싶은 표현 등" class="input" rows="5" style="resize:vertical;"></textarea>
      <button type="submit" class="btn btn-primary btn-block">질문지 제출 — 작업 시작하기</button>
      <div class="bh-loader" id="bh-loader" aria-live="polite"><div class="bh-word" data-text="BizHigher"><span class="bh-fill" id="bh-fill">BizHigher</span></div><div class="bh-step" id="bh-step">제출 준비 중…</div></div>
      <div class="form-msg" id="form-msg"></div>
    </form>
    <p class="note-text">제출 후 확인 연락을 드리고 바로 작업이 시작됩니다. 궁금한 점은 hello@bizhigher.com</p>
  </div>
</section>
<script>
var params = new URLSearchParams(location.search);
var svc = params.get('service') || '';
document.getElementById('service-field').value = svc;
// 데모·재작성 링크에서 미리 채우기 (?email=&business=&contact=&phone=)
['business', 'contact_name', 'phone', 'email'].forEach(function (k) { var v = params.get(k === 'contact_name' ? 'contact' : k); if (v) { var el = document.querySelector('[name=' + k + ']'); if (el) el.value = v; } });
// 구글에서 내 가게 찾기 → 후보 고르면 필드 채움 + 공개 정보 블록을 notes 에 붙일 준비
var pickedPlace = null;
function escH(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
async function placeSearch() {
  var q = document.getElementById('place-q').value.trim(); var list = document.getElementById('place-list'); var go = document.getElementById('place-go');
  if (q.length < 2) { list.innerHTML = '<div class="place-msg">상호와 도시를 함께 적어 주세요.</div>'; return; }
  go.disabled = true; go.textContent = '찾는 중…'; list.innerHTML = '';
  try {
    var emailEl = document.querySelector('[name=email]');
    var r = await fetch('/api/place-lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q, email: emailEl ? emailEl.value : '' }) });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok || !j.ok) { list.innerHTML = '<div class="place-msg">' + (j.error === 'quota' ? '오늘 검색 한도를 넘었습니다. 아래 칸에 직접 적어 주세요.' : j.error === 'off' ? '지금은 자동 찾기를 쓸 수 없습니다. 아래 칸에 직접 적어 주세요.' : '잠시 후 다시 시도해 주세요.') + '</div>'; return; }
    if (!j.items.length) { list.innerHTML = '<div class="place-msg">구글에서 찾지 못했습니다. 영문 상호나 다른 도시명으로 다시 시도하거나, 아래 칸에 직접 적어 주세요.</div>'; return; }
    list.innerHTML = j.items.map(function (p, i) { return '<button type="button" class="place-item" data-i="' + i + '"><b>' + escH(p.name) + '</b><span>' + escH(p.address) + '</span>' + (p.rating ? '<small>★ ' + p.rating + ' · 리뷰 ' + p.reviews + (p.category ? ' · ' + escH(p.category) : '') + '</small>' : (p.category ? '<small>' + escH(p.category) + '</small>' : '')) + '</button>'; }).join('');
    list.querySelectorAll('.place-item').forEach(function (b) { b.addEventListener('click', function () { pickPlace(j.items[Number(b.getAttribute('data-i'))]); }); });
  } catch (e) { list.innerHTML = '<div class="place-msg">잠시 후 다시 시도해 주세요.</div>'; }
  finally { go.disabled = false; go.textContent = '찾기'; }
}
function pickPlace(p) {
  pickedPlace = p;
  var set = function (name, v) { var el = document.querySelector('[name=' + name + ']'); if (el && v && !el.value) el.value = v; };
  set('business', p.name);
  var dom = document.getElementById('wx-domain'); if (dom && p.website && !dom.value) dom.value = p.website.replace(new RegExp('^https?://'), '').replace(new RegExp('/+$'), '');
  var linksEl = document.querySelector('[name=links]'); var links = [p.website, p.maps].filter(Boolean).join(' · '); if (linksEl && links && !linksEl.value) linksEl.value = links;
  document.getElementById('place-list').innerHTML = '';
  var pk = document.getElementById('place-picked'); pk.style.display = '';
  pk.innerHTML = '<div><b>' + escH(p.name) + '</b> 선택됨 <button type="button" id="place-clear" class="place-x">바꾸기</button></div><div class="place-sum">' + escH(p.address) + (p.phone ? ' · ' + escH(p.phone) : '') + (p.category ? ' · ' + escH(p.category) : '') + (p.rating ? ' · ★ ' + p.rating + ' (' + p.reviews + ')' : '') + (p.hours.length ? '<br>영업시간: ' + escH(p.hours.join(' / ')) : '<br>영업시간 미등록') + '</div><div class="place-note">틀린 정보가 있으면 아래 요청사항에 적어 주세요. 구글 프로필 수정도 작업에 포함됩니다.</div>';
  document.getElementById('place-clear').addEventListener('click', function () { pickedPlace = null; pk.style.display = 'none'; pk.innerHTML = ''; document.getElementById('place-q').focus(); });
}
document.getElementById('place-go').addEventListener('click', placeSearch);
document.getElementById('place-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); placeSearch(); } });
function placeBlock() {
  if (!pickedPlace) return '';
  var p = pickedPlace;
  return '── 구글 프로필 공개 정보 (고객이 선택, 자동 채움) ──\\n' + ['상호: ' + p.name, '주소: ' + p.address, '전화: ' + (p.phone || '-'), '웹사이트: ' + (p.website || '없음'), '카테고리: ' + (p.category || '-') + (p.types && p.types.length ? ' (' + p.types.join(', ') + ')' : ''), '영업시간: ' + (p.hours.length ? p.hours.join(' / ') : '미등록'), '평점/리뷰: ' + (p.rating ? p.rating + ' / ' + p.reviews : '-'), '영업 상태: ' + (p.status || '-'), 'place_id: ' + p.place_id, '지도: ' + (p.maps || '-')].join('\\n');
}
// 웹사이트 제작 주문이면 전용 질문지 표시
// 웹사이트 제작 주문 또는 웹사이트가 포함된 12개월 플랜(선결제·월 분납)이면 전용 질문지 표시
if (svc.indexOf('website') === 0 || (svc.indexOf('local-') === 0 && (svc.indexOf('annual') > -1 || svc.indexOf('installment') > -1))) {
  document.getElementById('website-extra').style.display = 'block';
}
// 구글 계정 질문 — 웹사이트·분석·SEO·지역 랜딩·패키지 주문
if (/^(website|analytics|seo|local-landing|local-)/.test(svc)) document.getElementById('google-extra').style.display = 'block';
if (/^(ads-|ad-creative|local-premium)/.test(svc)) document.getElementById('ads-extra').style.display = 'block';
var picked = [];
var fileInput = document.getElementById('intake-files');
fileInput.addEventListener('change', function () {
  picked = picked.concat(Array.prototype.slice.call(fileInput.files)).slice(0, 30);
  fileInput.value = '';
  renderFiles();
});
function renderFiles() {
  var list = document.getElementById('file-list');
  list.innerHTML = picked.map(function (f, i) { return '<span class="file-chip">' + f.name.replace(/[<>&]/g, '') + ' <small>' + Math.round(f.size / 1024) + 'KB</small><b data-rm="' + i + '" title="제거">×</b></span>'; }).join('');
  list.querySelectorAll('[data-rm]').forEach(function (b) { b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); picked.splice(Number(b.getAttribute('data-rm')), 1); renderFiles(); }); });
}
var loader = document.getElementById('bh-loader'), loaderFill = document.getElementById('bh-fill'), loaderStep = document.getElementById('bh-step');
function progress(pct, text, busy) { loader.classList.add('on'); loader.classList.toggle('busy', !!busy); loaderFill.style.width = Math.max(0, Math.min(100, pct)) + '%'; loaderStep.textContent = text; }
function progressOff() { loader.classList.remove('on', 'busy'); }
async function uploadAll(email, btn) {
  var urls = [];
  for (var i = 0; i < picked.length; i++) {
    btn.textContent = '첨부 올리는 중 ' + (i + 1) + '/' + picked.length + '...';
    progress(Math.round((i / (picked.length + 1)) * 100), '사진·파일 올리는 중 ' + (i + 1) + '/' + picked.length + ' — ' + picked[i].name, false);
    if (picked[i].size > 10 * 1024 * 1024) throw new Error('too_large:' + picked[i].name);
    if (picked[i]._url) { urls.push(picked[i].name + ' → ' + picked[i]._url); continue; } // 이전 시도에서 이미 올라간 파일은 다시 올리지 않는다
    var fd = new FormData(); fd.append('file', picked[i]); fd.append('email', email || '');
    var r = await fetch('/api/upload', { method: 'POST', body: fd });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok || !j.ok) throw new Error('upload:' + (j.error || r.status) + ':' + picked[i].name);
    picked[i]._url = j.url;
    urls.push(picked[i].name + ' → ' + j.url);
  }
  return urls;
}
document.getElementById('intake-form').addEventListener('submit', async function (e) {
  e.preventDefault();
  const msg = document.getElementById('form-msg');
  const btn = this.querySelector('button');
  btn.disabled = true; btn.textContent = '제출 중...';
  msg.className = 'form-msg'; msg.textContent = '';
  progress(picked.length ? 2 : 40, picked.length ? '첨부 ' + picked.length + '개를 먼저 올립니다…' : '질문지 보내는 중…', !picked.length);
  try {
    const body = Object.fromEntries(new FormData(this).entries());
    delete body.files;
    const uploaded = await uploadAll(body.email, btn);
    var pb = placeBlock();
    if (pb) body.notes = pb + (body.notes ? '\\n\\n' + body.notes : '');
    if (uploaded.length) body.notes = (body.notes ? body.notes + '\\n\\n' : '') + '── 첨부 파일 ──\\n' + uploaded.join('\\n');
    btn.textContent = '제출 중...';
    // 웹사이트 전용 답변을 notes 앞에 정리해서 붙임
    const extra = document.getElementById('website-extra');
    if (extra && extra.style.display !== 'none') {
      const lines = [];
      extra.querySelectorAll('[data-label]').forEach(function (el) {
        if (el.value && el.value.trim()) lines.push('[' + el.getAttribute('data-label') + '] ' + el.value.trim());
      });
      if (lines.length) body.notes = '── 웹사이트 질문지 ──\\n' + lines.join('\\n') + (body.notes ? '\\n── 추가 요청 ──\\n' + body.notes : '');
    }
    const ax = document.getElementById('ads-extra');
    if (ax && ax.style.display !== 'none') {
      const al = [];
      ax.querySelectorAll('[data-label]').forEach(function (el) { if (el.value && el.value.trim()) al.push('[' + el.getAttribute('data-label') + '] ' + el.value.trim()); });
      if (al.length) body.notes = (body.notes ? body.notes + '\\n\\n' : '') + '── 광고 ──\\n' + al.join('\\n');
    }
    const gx = document.getElementById('google-extra');
    if (gx && gx.style.display !== 'none') {
      const gl = [];
      gx.querySelectorAll('[data-label]').forEach(function (el) { if (el.value && el.value.trim()) gl.push('[' + el.getAttribute('data-label') + '] ' + el.value.trim()); });
      if (gl.length) body.notes = (body.notes ? body.notes + '\\n\\n' : '') + '── 구글 계정(측정) ──\\n' + gl.join('\\n');
    }
    progress(92, '질문지 보내는 중…', true);
    const res = await fetch('/api/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error('server');
    progress(100, '제출 완료', false);
    setTimeout(progressOff, 900);
    btn.textContent = '제출 완료 ✓';
    location.href = '/thanks/done/?service=' + encodeURIComponent(svc) + '&files=' + uploaded.length + '&b=' + encodeURIComponent((body.business || '').slice(0, 60));
  } catch (err) {
    progressOff();
    msg.className = 'form-msg error';
    var em = String(err && err.message || '');
    msg.textContent = em.indexOf('too_large') === 0 ? '10MB가 넘는 파일이 있습니다: ' + em.split(':')[1] + ' — 줄여서 다시 올려주세요.'
      : em.indexOf('upload:type') === 0 ? '첨부할 수 없는 파일 형식입니다: ' + em.split(':')[2] + ' — 사진(JPG/PNG/HEIC), 로고(PNG/SVG), PDF만 가능합니다.'
      : em.indexOf('upload:quota') === 0 ? '오늘 첨부 한도를 넘었습니다. 나머지는 hello@bizhigher.com 으로 보내주세요.'
      : em.indexOf('upload:storage') === 0 ? '첨부 저장소가 아직 준비되지 않았습니다. 첨부를 빼고 제출하신 뒤 파일은 hello@bizhigher.com 으로 보내주세요.'
      : em.indexOf('upload:') === 0 ? '첨부 업로드에 실패했습니다: ' + em.split(':').pop() + ' — 다시 시도하거나 hello@bizhigher.com 으로 보내주세요.'
      : '일시적인 오류입니다. 잠시 후 다시 시도하시거나 hello@bizhigher.com 으로 보내주세요.';
    msg.scrollIntoView({ behavior: 'smooth', block: 'center' });
    btn.disabled = false; btn.textContent = '질문지 제출 — 작업 시작하기';
  }
});
</script>
` + FOOTER;
}


/* ---------- 블로그 엔진 (의존성 없는 마크다운 변환) ---------- */

function mdToHtml(md) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s) => s
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\*(.+?)\*/g, '<i>$1</i>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2">$1</a>');
  const lines = md.split('\n');
  const out = [];
  let i = 0;
  const hIds = [];
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^### /.test(line)) { out.push(`<h3>${inline(esc(line.slice(4)))}</h3>`); i++; continue; }
    if (/^## /.test(line)) {
      const t = line.slice(3).trim();
      const id = 'h' + (hIds.length + 1);
      hIds.push({ id, t });
      out.push(`<h2 id="${id}">${inline(esc(t))}</h2>`); i++; continue;
    }
    if (/^---\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    if (/^> /.test(line)) {
      const buf = [];
      while (i < lines.length && /^> ?/.test(lines[i])) { buf.push(inline(esc(lines[i].replace(/^> ?/, '')))); i++; }
      out.push(`<blockquote>${buf.join('<br>')}</blockquote>`); continue;
    }
    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) { rows.push(lines[i]); i++; }
      const cells = (r) => r.split('|').slice(1, -1).map((c) => inline(esc(c.trim())));
      const head = cells(rows[0]);
      const body = rows.slice(2).map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');
      out.push(`<div class="tbl-wrap"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`);
      continue;
    }
    if (/^[-*] /.test(line)) {
      const buf = [];
      while (i < lines.length && /^[-*] /.test(lines[i])) { buf.push(`<li>${inline(esc(lines[i].slice(2)))}</li>`); i++; }
      out.push(`<ul>${buf.join('')}</ul>`); continue;
    }
    if (/^\d+\. /.test(line)) {
      const buf = [];
      while (i < lines.length && /^\d+\. /.test(lines[i])) { buf.push(`<li>${inline(esc(lines[i].replace(/^\d+\. /, '')))}</li>`); i++; }
      out.push(`<ol>${buf.join('')}</ol>`); continue;
    }
    if (/^!!! /.test(line)) { out.push(`<div class="callout">${inline(esc(line.slice(4)))}</div>`); i++; continue; }
    const img = line.match(/^!\[(.*?)\]\((.+?)\)\s*$/);
    if (img) { out.push(`<figure><img src="${img[2]}" alt="${esc(img[1])}" loading="lazy">${img[1] ? `<figcaption>${esc(img[1])}</figcaption>` : ''}</figure>`); i++; continue; }
    // 문단 (연속 줄 병합)
    const buf = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !/^(#|[-*] |\d+\. |>|\||---|!!!)/.test(lines[i])) { buf.push(lines[i]); i++; }
    out.push(`<p>${inline(esc(buf.join(' ')))}</p>`);
  }
  return { html: out.join('\n'), toc: hIds };
}

/* 본문 끝 "## 자주 묻는 질문" 섹션에서 FAQ 추출 (### 질문 / 문단 답변) — 블로그·서비스 가이드 공용.
   이 제목 문자열을 바꾸면 FAQPage 스키마가 사라진다. */
function extractFaqs(body) {
  const faqs = [];
  const fm = body.match(/## 자주 묻는 질문\n([\s\S]*)$/);
  if (fm) {
    fm[1].split(/^### /m).filter((x) => x.trim()).forEach((p) => {
      const nl = p.indexOf('\n');
      faqs.push({ q: p.slice(0, nl).trim(), a: p.slice(nl).trim().replace(/\n+/g, ' ') });
    });
  }
  return faqs;
}

/* 서비스 페이지 검색용 가이드 — content/services/{slug}.md
   front matter(keywords) + 질문형 ## 섹션 + "## 자주 묻는 질문". 가격 파일(services.json)과 분리해 둔다. */
function loadServiceGuide(slug, dir = 'services') {
  const f = path.join(__dirname, 'content', dir, `${slug}.md`);
  if (!fs.existsSync(f)) return null;
  const raw = fs.readFileSync(f, 'utf8');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) return null;
  const meta = {};
  m[1].split('\n').forEach((l) => {
    const idx = l.indexOf(':');
    if (idx > 0) meta[l.slice(0, idx).trim()] = l.slice(idx + 1).trim();
  });
  const body = m[2].trim();
  return { keywords: meta.keywords || '', guide: body.replace(/## 자주 묻는 질문\n[\s\S]*$/, '').trim(), faqs: extractFaqs(body) };
}

function loadPosts() {
  const dir = path.join(__dirname, 'content', 'blog');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const raw = fs.readFileSync(path.join(dir, f), 'utf8');
    const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    const meta = {};
    m[1].split('\n').forEach((l) => {
      const idx = l.indexOf(':');
      if (idx > 0) meta[l.slice(0, idx).trim()] = l.slice(idx + 1).trim();
    });
    const body = m[2].trim();
    const faqs = extractFaqs(body);
    const words = body.replace(/[#>*|\-]/g, '').length;
    return { slug: meta.slug || f.replace(/\.md$/, ''), title: meta.title, description: meta.description,
      date: meta.date, updated: meta.updated || '', category: meta.category || '가이드', keywords: meta.keywords || '',
      related: meta.related || '', hub: meta.hub === 'true', body, faqs,
      // summary: 문장1 | 문장2 | 문장3 — 글 맨 위 "핵심 요약" 박스 + BlogPosting.abstract
      summary: (meta.summary || '').split('|').map((x) => x.trim()).filter(Boolean), readMin: Math.max(3, Math.round(words / 600)),
      // 한눈에 보기 배너(scripts/blog-banners.js 가 굽는다) · 본문 인포그래픽(design/infographic-templates)
      banner: fs.existsSync(path.join(dir, 'img', `${meta.slug || f.replace(/\.md$/, '')}-overview.jpg`)),
      card: fs.existsSync(path.join(dir, 'img', `${meta.slug || f.replace(/\.md$/, '')}-card.jpg`)),
      cover: fs.existsSync(path.join(dir, 'img', `${meta.slug || f.replace(/\.md$/, '')}-cover.jpg`)),
      coverAlt: COVER_ALT[meta.slug || f.replace(/\.md$/, '')] || `${meta.title} 대표 사진`,
      infos: [...body.matchAll(/!\[([^\]]*)\]\(\/blog-img\/([^)\s]+)\)/g)].map((x) => ({ alt: x[1], file: x[2] })) };
  }).sort((a, b) => (a.date < b.date ? 1 : -1));
}

/* 카테고리 색·아이콘 — 배너와 카드가 같은 값을 쓴다(원본은 scripts/blog-banners.js) */
const { CATS: BLOG_CATS, DEFAULT_CAT: BLOG_CAT0, ICONS: BLOG_ICONS } = require('./scripts/blog-banners.js');
const blogCat = (c) => BLOG_CATS[c] || BLOG_CAT0;
const blogIcon = (k, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BLOG_ICONS[k] || BLOG_ICONS.pin}</svg>`;

const COVER_ALT = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'content', 'blog', 'img', 'covers-alt.json'), 'utf8')); } catch { return {}; } })();
function blogTitleTag(t) {
  if ((t + ' | BizHigher 블로그').length <= 60) return `${t} | BizHigher 블로그`;
  if ((t + ' | BizHigher').length <= 60) return `${t} | BizHigher`;
  return t;
}
/* 카드·링크 카드 그림의 alt — 대표 사진은 covers-alt.json 의 장면 설명(구글 이미지 검색용), 표 그림·배너는 글 제목 기반 */
function cardImg(p) {
  if (p.cover) return { src: `${p.slug}-cover.jpg`, alt: p.coverAlt };
  if (p.card) return { src: `${p.slug}-card.jpg`, alt: `${p.title} — 핵심 내용 그림` };
  if (p.banner) return { src: `${p.slug}-overview-t.jpg`, alt: `${p.title} — 한눈에 보기` };
  return null;
}
function blogCard(p) {
  const cat = blogCat(p.category);
  // 카드 = 대표 사진(scripts/blog-covers.js, 글자 없는 장면) → 없으면 표 그림(blog-cards.js) → 없으면 배너. 아래는 분류 + 제목. 색은 분류 표시에만
  const ci = cardImg(p), img = ci ? ci.src : '';
  return `
<a href="/blog/${p.slug}/" class="post-card${p.hub ? ' is-hub' : ''}${img ? '' : ' no-media'}" style="--c:${cat.c}">
  ${img ? `<div class="pc-media"><img class="pc-img" src="/blog-img/${img}" width="800" height="600" alt="${escAttr(ci.alt)}" loading="lazy" decoding="async">${p.infos.length ? `<span class="pc-chip">${blogIcon('image', 13)}인포그래픽</span>` : ''}</div>` : ''}
  <div class="pc-body">
    <span class="pc-cat">${blogIcon(cat.icon, 14)}${p.category}${p.hub ? ' 완전 가이드' : ''}</span>
    <h3 class="pc-title">${p.title}</h3>
  </div>
</a>`;
}

/* 본문 안 다른 글 링크 → 링크 카드 (2026-11-06 David: 허브 글의 "→ 글 제목" 링크가 눈에 안 띈다)
   ① "→ [제목](/blog/slug/)" 한 줄 문단(모든 글) ② 허브 글에서 항목이 전부 "[제목](/blog/slug/): 설명" 인 목록.
   카드 = 그 글의 대표 그림(blogCard 와 같은 순서) + 분류 + 제목(본문 링크 글자 그대로) + 설명 한 줄. 모르는 slug 는 그대로 둔다 */
function postLinkCard(p, title, desc) {
  const cat = blogCat(p.category);
  const ci = cardImg(p), img = ci ? ci.src : '';
  return `<a class="post-link${img ? '' : ' no-media'}" href="/blog/${p.slug}/" style="--c:${cat.c};--t:${cat.t}">${img ? `<span class="pl-img"><img src="/blog-img/${img}" width="800" height="600" alt="${escAttr(ci.alt)}" loading="lazy" decoding="async"></span>` : ''}<span class="pl-body"><span class="pl-cat">${blogIcon(cat.icon, 13)}${p.category}${p.hub ? ' 완전 가이드' : ''} · ${p.readMin}분</span><b class="pl-title">${title}</b>${desc ? `<span class="pl-desc">${desc}</span>` : ''}</span><span class="pl-go" aria-hidden="true">→</span></a>`;
}
function linkCards(html, posts, isHub) {
  const bySlug = new Map(posts.map((x) => [x.slug, x]));
  let out = html.replace(/<p>→\s*<a href="\/blog\/([^"/]+)\/">([\s\S]*?)<\/a>\s*<\/p>/g, (m, slug, title) => {
    const p = bySlug.get(slug);
    return p ? `<div class="post-links">${postLinkCard(p, title, p.description)}</div>` : m;
  });
  if (isHub) {
    out = out.replace(/<ul>([\s\S]*?)<\/ul>/g, (m, inner) => {
      const items = inner.match(/<li>[\s\S]*?<\/li>/g) || [];
      const parsed = items.map((li) => li.match(/^<li><a href="\/blog\/([^"/]+)\/">([\s\S]*?)<\/a>:?\s*([\s\S]*?)<\/li>$/));
      if (!items.length || parsed.some((x) => !x || !bySlug.has(x[1]))) return m;
      return `<div class="post-links">${parsed.map((x) => postLinkCard(bySlug.get(x[1]), x[2], x[3] || bySlug.get(x[1]).description)).join('')}</div>`;
    });
  }
  return out;
}

/* 인포그래픽 모아보기 — 본문 인포그래픽의 그림 부분 확대본(-zoom.jpg). 누르면 크게(dialog), JS 가 없으면 그 글로 */
function infographicGallery(posts) {
  const items = [];
  for (const p of posts) for (const i of p.infos) {
    const zoom = i.file.replace(/\.png$/, '-zoom.jpg');
    const has = fs.existsSync(path.join(__dirname, 'content', 'blog', 'img', zoom));
    items.push({ p, i, src: has ? zoom : i.file });
  }
  if (!items.length) return '';
  const tile = (x) => `<a class="ig-tile" href="/blog/${x.p.slug}/" data-full="/blog-img/${x.i.file}" data-title="${escAttr(x.p.title)}" style="--c:${blogCat(x.p.category).c}">
      <span class="ig-img"><img src="/blog-img/${x.src}" alt="${escAttr(x.i.alt)}" loading="lazy" decoding="async"></span>
      <span class="ig-cap"><span class="pc-cat">${blogIcon(blogCat(x.p.category).icon, 13)}${x.p.category}</span><b>${x.i.alt}</b></span></a>`;
  const first = items.slice(0, 6), rest = items.slice(6);
  return `<h2 class="h2-left">인포그래픽 모아보기</h2>
    <p class="body-sm" style="margin:-8px 0 24px;">글 속 도표만 모았습니다. 누르면 크게 볼 수 있습니다.</p>
    <div class="ig-grid">${first.map(tile).join('')}</div>
    ${rest.length ? `<details class="ig-more"><summary>나머지 ${rest.length}개 보기</summary><div class="ig-grid">${rest.map(tile).join('')}</div></details>` : ''}
    <dialog class="ig-view" id="ig-view"><img alt=""><div class="ig-bar"><a class="btn btn-primary" href="#">이 글 읽기</a><button type="button" class="btn btn-ghost" data-close>닫기</button></div></dialog>
    <script>(function(){try{var d=document.getElementById('ig-view');if(!d||!d.showModal)return;var im=d.querySelector('img'),a=d.querySelector('a');document.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('.ig-tile');if(t){e.preventDefault();im.src=t.getAttribute('data-full');im.alt=t.querySelector('img').alt;a.href=t.getAttribute('href');d.showModal();return;}if(e.target===d||(e.target.closest&&e.target.closest('[data-close]')))d.close();});}catch(e){}})();</script>
    <div style="height:56px"></div>`;
}

function blogIndexPage(posts) {
  const hubs = posts.filter((p) => p.hub);
  const rest = posts.filter((p) => !p.hub);
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Blog',
      '@id': `${SITE.domain}/blog/#blog`,
      name: 'BizHigher 블로그 — 미국 한인 비즈니스 마케팅 가이드',
      isPartOf: { '@id': WEBSITE_ID },
      url: `${SITE.domain}/blog/`,
      inLanguage: 'ko',
      publisher: ORG_MIN,
      blogPost: posts.map((p) => ({
        '@type': 'BlogPosting',
        headline: p.title,
        url: `${SITE.domain}/blog/${p.slug}/`,
        datePublished: p.date,
        dateModified: p.updated || p.date,
      })),
    },
    breadcrumbList([
      { name: '홈', url: `${SITE.domain}/` },
      { name: '블로그', url: `${SITE.domain}/blog/` },
    ]),
  ];
  return head({
    title: '블로그 — 미국 한인 비즈니스 마케팅 가이드 | BizHigher',
    description: '구글 등록, 리뷰 관리, AI 검색 노출까지 — 미국에서 가게 운영하는 한인 사장님을 위한 실전 마케팅 가이드.',
    pathName: '/blog/',
    jsonLd,
  }) + nav('blog') + `
<header class="page-head">
  <div class="container">
    <h1 class="page-title">블로그</h1>
    <p class="page-sub">미국에서 가게 하는 한인 사장님을 위한 실전 마케팅 가이드 — 전부 무료입니다.</p>
  </div>
</header>
<section class="section">
  <div class="container">
    ${hubs.length ? `<h2 class="h2-left" style="margin-top:0;">🧭 핵심 가이드</h2>
    <p class="body-sm" style="margin:-8px 0 24px;">주제별 글을 한 번에 정리한 완전 가이드입니다.</p>
    <div class="grid3" style="margin-bottom:56px;">${hubs.map(blogCard).join('')}</div>
    ${infographicGallery(posts)}
    <h2 class="h2-left">전체 글</h2>` : ''}
    <div class="grid3">${rest.map(blogCard).join('')}</div>
  </div>
</section>
` + FOOTER;
}

function blogPostPage(p, posts) {
  const { html, toc } = mdToHtml(p.body);
  const url = `${SITE.domain}/blog/${p.slug}/`;
  const hub = !p.hub ? posts.find((x) => x.hub && x.category === p.category) : null;
  // 카테고리 전용 페이지가 없으므로 같은 카테고리의 허브 글을 중간 단계로 쓴다
  const crumbs = [
    { name: '홈', url: `${SITE.domain}/` },
    { name: '블로그', url: `${SITE.domain}/blog/` },
    ...(hub ? [{ name: p.category, url: `${SITE.domain}/blog/${hub.slug}/` }] : []),
    { name: p.title, url },
  ];
  const jsonLd = [
    {
      '@context': 'https://schema.org', '@type': 'BlogPosting',
      headline: p.title, description: p.description,
      image: [...(p.cover ? [{ '@type': 'ImageObject', url: `${SITE.domain}/blog-img/${p.slug}-cover.jpg`, width: 800, height: 600, caption: p.coverAlt }] : []), `${SITE.domain}${ogFor(p.slug) || '/og-image.png'}`],
      datePublished: p.date, dateModified: p.updated || p.date, inLanguage: 'ko',
      author: ORG_MIN,
      publisher: ORG_MIN,
      articleSection: p.category,
      ...(p.summary.length ? { abstract: p.summary.join(' ') } : {}),
      isPartOf: { '@type': 'Blog', '@id': `${SITE.domain}/blog/#blog` },
      mainEntityOfPage: { '@type': 'WebPage', '@id': url }, keywords: p.keywords,
    },
    breadcrumbList(crumbs),
  ];
  if (p.faqs.length) {
    jsonLd.push({ '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: p.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  }
  const relSvc = p.related ? DATA.services.find((s) => s.slug === p.related) : null;
  const relTools = toolsForPost(p, 3);
  const sameCategory = posts.filter((x) => x.slug !== p.slug && x.category === p.category && !x.hub);
  const idx = posts.findIndex((x) => x.slug === p.slug);
  const rotated = posts.slice(idx + 1).concat(posts.slice(0, idx));
  // 같은 카테고리는 2개까지 — 마지막 한 칸은 다른 카테고리 글로 돌려 써서 오래된 글에도 링크가 가게 한다
  const others = [...sameCategory.slice(0, 2), ...rotated.filter((x) => x.category !== p.category)].slice(0, 3);
  // 웹사이트·AI 검색·구글 노출 글에는 실측 데이터 리포트로 가는 링크를 붙인다 (인용 가치가 가장 높은 페이지)
  const dataLinks = ['웹사이트', 'AI 검색', '구글 노출'].includes(p.category)
    ? loadSurveys().concat(loadReports()).sort((a, b) => (a.asOf < b.asOf ? 1 : -1)).slice(0, 2)
    : [];
  return head({
    // 검색 결과 제목은 약 60자에서 잘린다 — 길면 꼬리를 줄이고(| BizHigher), 그래도 길면 글 제목만
    title: blogTitleTag(p.title),
    description: p.description,
    pathName: `/blog/${p.slug}/`,
    jsonLd,
    ogImage: ogFor(p.slug),
    ogType: 'article',
  }) + nav('blog') + `
<header class="page-head post-head">
  <div class="post-hero${p.cover ? ' has-cover' : ''}">
    <div class="ph-text">
    ${crumbsHtml(crumbs)}
    <span class="badge${p.hub ? ' badge-hub' : ''}"${p.hub ? '' : ` style="background:${blogCat(p.category).t};color:${blogCat(p.category).c}"`}>${p.hub ? '🧭 가이드 · ' : ''}${p.category}</span>
    <h1 class="page-title ph-title">${p.title}</h1>
    <p class="page-sub">${p.date} · ${p.readMin}분 읽기 · BizHigher</p>
    ${hub ? `<a href="/blog/${hub.slug}/" class="hub-callout">🧭 이 글은 <b>${hub.title}</b> 가이드의 일부입니다 →</a>` : ''}
    </div>
    ${p.cover ? `<figure class="ph-cover"><img src="/blog-img/${p.slug}-cover.jpg" width="800" height="600" alt="${escAttr(p.coverAlt)}" fetchpriority="high" decoding="async"></figure>` : ''}
  </div>
</header>
<section class="detail-body" style="padding-top:4px;">
  ${p.banner ? `<figure class="post-banner post-banner-wide" style="--c:${blogCat(p.category).c};--t:${blogCat(p.category).t}"><picture><source media="(max-width: 640px)" srcset="/blog-img/${p.slug}-overview-m.jpg" width="1080" height="1350"><img src="/blog-img/${p.slug}-overview.jpg" width="1200" height="675" alt="${escAttr(`${p.title} 한눈에 보기${p.summary[0] ? ' — ' + p.summary[0] : ''}`)}"${p.cover ? '' : ' fetchpriority="high"'} decoding="async"></picture></figure>` : ''}
  <div class="container post-layout">
    ${toc.length > 2 ? `<aside class="toc toc-side" id="toc"><b>목차</b><ol>${toc.map((h) => `<li><a href="#${h.id}" data-h="${h.id}">${h.t}</a></li>`).join('')}</ol></aside>` : '<div></div>'}
    <div class="post-main">
    ${p.summary.length ? `<div class="post-summary"><b>핵심 요약</b><ul>${p.summary.map((x) => `<li>${x}</li>`).join('')}</ul></div>` : ''}
    <article class="post-body">${linkCards(html, posts, p.hub)}</article>
    ${relSvc ? svcBanner(relSvc, '이 글의 내용, 저희가 대신 해 드립니다') : `<div class="post-cta">
      <b>우리 가게는 지금 몇 점일까요?</b>
      <p>이 글에서 다룬 항목들을 60초 만에 자동으로 점검해 드립니다. 가입 없이 업체명과 도시만 입력하세요.</p>
      <a href="/free-audit/" class="btn btn-primary">무료 AI 진단 받기 →</a>
    </div>`}
    ${relTools.length ? `<h2 class="h2-left" style="margin-top:48px;">이 글과 함께 쓰는 무료 도구</h2><div class="tool-grid-light tool-grid-post">${relTools.map(toolCard).join('')}</div>` : ''}
    ${dataLinks.map((d) => `<a href="/data/${d.slug}/" class="hub-callout" style="margin-top:16px;">📊 실측 데이터: <b>${d.title}</b> →</a>`).join('')}
    ${others.length ? `<h2 class="h2-left" style="margin-top:48px;">함께 읽으면 좋은 글</h2><div class="grid3">${others.map(blogCard).join('')}</div>` : ''}
    </div><!-- /post-main -->
  </div>
</section>
<script>
/* 목차 스크롤스파이 — 실패해도 목차·본문 표시엔 영향 없음 */
(function () {
  try {
    if (!('IntersectionObserver' in window)) return;
    var links = document.querySelectorAll('#toc a[data-h]');
    if (!links.length) return;
    var map = {};
    links.forEach(function (a) { map[a.getAttribute('data-h')] = a; });
    var current = null;
    var hs = document.querySelectorAll('.post-body h2[id]');
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          if (current) current.classList.remove('on');
          current = map[en.target.id];
          if (current) current.classList.add('on');
        }
      });
    }, { rootMargin: '-15% 0px -70% 0px', threshold: 0 });
    hs.forEach(function (h) { io.observe(h); });
  } catch (e) {}
})();
</script>
` + FOOTER;
}

/* ---------- 데이터 리포트 (/data/) ---------- */
/* data/surveys/*.json 은 "발행 시점의 스냅샷"이다.
   한 번 올린 분기 파일의 숫자는 절대 다시 만들지 않는다 — 인용된 숫자가 조용히 바뀌면
   리포트의 신뢰가 통째로 무너진다. 숫자가 달라졌으면 다음 분기 파일을 새로 만든다. */

const PCT_MIN = 15; // 모수가 이보다 작은 구간은 비율을 쓰지 않는다. 실수만 보여준다.

function loadSurveys() {
  const dir = path.join(__dirname, 'data', 'surveys');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    .map((s) => ({ ...s, slug: s.slug || `korean-business-online-${s.quarter.toLowerCase()}` }))
    .sort((a, b) => (a.quarter < b.quarter ? 1 : -1));
}

const pct = (n, d) => Math.round((n / d) * 100);
const dash = '<span style="color:var(--ink-400)">—</span>';

function surveyRows(rows) {
  return rows
    .map((r) => {
      const none = r.total - r.withWebsite;
      return `<tr><td>${r.name}</td><td>${r.total}</td><td><b>${r.withOwnDomain}</b></td><td>${none}</td><td>${
        r.total >= PCT_MIN ? `${pct(r.withOwnDomain, r.total)}%` : dash
      }</td></tr>`;
    })
    .join('');
}

function surveyTable(caption, rows) {
  return `<div class="tbl-wrap"><table>
<caption style="caption-side:top;text-align:left;font-weight:700;padding-bottom:8px;">${caption}</caption>
<thead><tr><th>구분</th><th>확인한 업소</th><th>자체 도메인</th><th>웹사이트 없음</th><th>자체 도메인 비율</th></tr></thead>
<tbody>${surveyRows(rows)}</tbody></table></div>`;
}

function surveyCsv(s) {
  const line = (t, r) => `${t},${r.name},${r.total},${r.withWebsite},${r.withOwnDomain},${r.total - r.withWebsite}`;
  return [
    'segment_type,segment,businesses_verified,with_any_web_presence,with_own_domain,no_website',
    ...s.byCategory.map((r) => line('category', r)),
    ...s.byCity.map((r) => line('city', r)),
    `all,전체,${s.totals.businesses},${s.totals.withWebsite},${s.totals.withOwnDomain},${s.totals.noWebsite}`,
  ].join('\n');
}

function dataReportPage(s) {
  const e = s.editorial || {};
  const url = `${SITE.domain}/data/${s.slug}/`;
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      '@id': `${url}#dataset`,
      name: s.title,
      description: plainText(e.dek) || s.title,
      url,
      inLanguage: 'ko',
      datePublished: s.asOf,
      temporalCoverage: s.asOf,
      isAccessibleForFree: true,
      license: 'https://creativecommons.org/licenses/by/4.0/',
      creator: ORG_MIN,
      publisher: ORG_MIN,
      spatialCoverage: {
        '@type': 'Place',
        name: 'Los Angeles County and Orange County, California, USA',
      },
      measurementTechnique: s.method.verification,
      variableMeasured: [
        { '@type': 'PropertyValue', name: '확인한 업소 수', value: s.totals.businesses },
        { '@type': 'PropertyValue', name: '자체 도메인 웹사이트 보유', value: s.totals.withOwnDomain },
        { '@type': 'PropertyValue', name: '웹사이트 없음', value: s.totals.noWebsite },
      ],
      distribution: [
        {
          '@type': 'DataDownload',
          encodingFormat: 'text/csv',
          contentUrl: `${url}data.csv`,
          name: `${s.title} (CSV)`,
        },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: e.headline || s.title,
      description: plainText(e.dek) || s.title,
      datePublished: s.asOf,
      dateModified: s.asOf,
      inLanguage: 'ko',
      mainEntityOfPage: url,
      author: ORG_MIN,
      publisher: ORG_MIN,
      about: { '@id': `${url}#dataset` },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: '홈', item: `${SITE.domain}/` },
        { '@type': 'ListItem', position: 2, name: '데이터', item: `${SITE.domain}/data/` },
        { '@type': 'ListItem', position: 3, name: s.title, item: url },
      ],
    },
  ];

  const citation = `BizHigher, 「${s.title}」, ${s.asOf}. ${url}`;

  return (
    head({
      title: `${s.title} | BizHigher 데이터`,
      description: plainText(e.dek) || s.title,
      pathName: `/data/${s.slug}/`,
      jsonLd,
      ogImage: ogFor(s.slug),
      ogType: 'article',
    }) +
    nav('data') +
    `
<header class="page-head">
  <div class="container-narrow">
    ${crumbsHtml([
      { name: '홈', url: `${SITE.domain}/` },
      { name: '데이터', url: `${SITE.domain}/data/` },
      { name: s.title, url },
    ])}
    <span class="badge">${s.quarter} 조사</span>
    <h1 class="page-title" style="font-size:36px;line-height:1.25;">${e.headline || s.title}</h1>
    <p class="page-sub">${s.asOf} 기준 · 직접 확인한 ${s.totals.businesses}곳 전수 집계 · BizHigher</p>
  </div>
</header>

<section class="section-navy" style="padding:44px 0;">
  <div class="container">
    <div class="grid3">
      <div class="stat-box"><div class="stat">${s.totals.businesses}</div><div class="stat-label">직접 확인한 한인 업소</div></div>
      <div class="stat-box"><div class="stat">${s.totals.withOwnDomain}</div><div class="stat-label">자체 도메인 웹사이트를 가진 곳</div></div>
      <div class="stat-box"><div class="stat">${s.totals.noWebsite}</div><div class="stat-label">웹사이트가 아예 없는 곳</div></div>
    </div>
  </div>
</section>

<section class="detail-body" style="padding-top:36px;">
  <div class="container-narrow">
    <article class="post-body">
      ${e.dek ? `<p style="font-size:18px;color:var(--ink-600);">${e.dek}</p>` : ''}

      <h2 id="findings">이번 조사에서 확인한 것</h2>
      ${(e.findings || []).map((f) => `<h3>${f.title}</h3><p>${f.body}</p>`).join('')}

      <h2 id="by-category">업종별</h2>
      ${surveyTable(`${s.asOf} 기준 · 확인한 ${s.totals.businesses}곳`, s.byCategory)}
      <p style="font-size:14px;color:var(--ink-400);">모수가 ${PCT_MIN}곳 미만인 구간은 비율을 계산하지 않았습니다. 실수로 읽어 주세요.</p>

      <h2 id="by-city">도시별</h2>
      ${surveyTable(`${s.asOf} 기준 · 확인한 ${s.totals.businesses}곳`, s.byCity)}

      <h2 id="method">조사 방법과 한계</h2>
      <ul>
        <li><b>범위</b> — ${s.method.scope}</li>
        <li><b>확인 방법</b> — ${s.method.verification}</li>
        <li><b>“자체 사이트”의 정의</b> — ${s.method.websiteDefinition}</li>
        <li><b>수집하지 않은 것</b> — ${s.method.noGooglePlaces}</li>
      </ul>
      <div class="callout"><b>표본이 아니라 전수입니다.</b> ${s.method.caveat}</div>

      ${e.meaning ? `<h2 id="meaning">이 숫자가 뜻하는 것</h2>${e.meaning}` : ''}

      ${seriesNav(s.slug)}

      <h2 id="reuse">데이터 내려받기 · 인용</h2>
      <p>원자료를 CSV로 공개합니다. 기사·발표·보고서에 자유롭게 쓰실 수 있습니다 (CC BY 4.0 — 출처와 링크만 남겨 주세요).</p>
      <p><a class="btn btn-primary" href="/data/${s.slug}/data.csv" download>CSV 내려받기 (${s.byCategory.length + s.byCity.length + 1}행)</a></p>
      <blockquote>${citation}</blockquote>
      <p style="font-size:14px;color:var(--ink-400);">숫자에 대한 문의나 추가 집계 요청은 <a href="mailto:${SITE.email}">${SITE.email}</a>로 보내 주세요. 언론사에는 요청하신 형태로 가공해 드립니다.</p>
    </article>

    <div class="post-cta">
      <b>우리 가게는 이 표의 어느 칸에 있을까요?</b>
      <p>업체명과 도시만 넣으면 60초 안에 웹사이트·구글 노출·리뷰·SNS를 점검해 드립니다. 가입 없이 무료입니다.</p>
      <a href="/free-audit/" class="btn btn-primary">무료 AI 진단 받기 →</a>
    </div>
  </div>
</section>
` +
    FOOTER
  );
}

function dataIndexPage(surveys) {
  /* 1호(surveys)와 2호 이후(reports)를 한 목록으로 합친다 */
  surveys = surveys.concat(loadReports()).sort((a, b) => (a.asOf < b.asOf ? 1 : -1));
  const jsonLd = [{
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'BizHigher 데이터 리포트',
    isPartOf: { '@id': WEBSITE_ID },
    publisher: ORG_MIN,
    url: `${SITE.domain}/data/`,
    inLanguage: 'ko',
    hasPart: surveys.map((s) => ({
      '@type': 'Dataset',
      name: s.title,
      url: `${SITE.domain}/data/${s.slug}/`,
      datePublished: s.asOf,
    })),
  }, breadcrumbList([
    { name: '홈', url: `${SITE.domain}/` },
    { name: '데이터', url: `${SITE.domain}/data/` },
  ])];
  return (
    head({
      title: '미국 한인 비즈니스 온라인 실태 데이터 리포트 | BizHigher',
      description:
        '미국 한인 비즈니스의 온라인 실태를 직접 확인해 분기마다 공개합니다. 원자료 CSV를 함께 제공하며 인용은 자유입니다.',
      pathName: '/data/',
      jsonLd,
    }) +
    nav('data') +
    `
<header class="page-head">
  <div class="container-narrow">
    <span class="badge">공개 데이터 · 정기 발행</span>
    <h1 class="page-title">한인 업소 온라인 실태 조사</h1>
    <p class="page-sub">미국 한인 비즈니스가 온라인에서 어떤 상태인지를, 추정이 아니라 한 곳씩 직접 확인해 정기적으로 공개합니다.<br>원자료 CSV까지 함께 엽니다. 출처만 남기면 인용은 자유입니다.</p>
  </div>
</header>
<section class="section" style="padding-bottom:0;">
  <div class="container-narrow">
    <div class="tbl-wrap"><table style="width:100%;border-collapse:collapse;font-size:14.5px;">
      <caption style="caption-side:top;text-align:left;font-weight:700;padding-bottom:8px;">발행 주기</caption>
      <tbody>
        <tr><td style="border:1px solid var(--line);padding:10px 14px;white-space:nowrap;font-weight:700;">분기 1회</td><td style="border:1px solid var(--line);padding:10px 14px;">모수를 다시 세고 직전 분기와 비교하는 전수 조사</td></tr>
        <tr><td style="border:1px solid var(--line);padding:10px 14px;white-space:nowrap;font-weight:700;">2~3주 1회</td><td style="border:1px solid var(--line);padding:10px 14px;">같은 데이터에 질문 하나를 더하는 단일 주제 리포트</td></tr>
      </tbody>
    </table></div>
    <p style="font-size:15px;color:var(--ink-600);line-height:1.8;">
      <b>한 번 발행한 숫자는 고치지 않습니다.</b> 값이 달라졌으면 같은 글을 수정하는 대신 새 리포트를 냅니다. 인용한 쪽의 숫자가 나중에 틀려지는 일이 없도록 하기 위해서입니다.<br>
      <b>인용은 자유입니다.</b> 모든 리포트와 원자료 CSV는 CC BY 4.0으로 공개합니다. 출처와 링크만 남겨 주세요.<br>
      <b>추가 집계를 요청할 수 있습니다.</b> 기사나 발표에 필요한 형태가 따로 있으면 <a href="mailto:${SITE.email}">${SITE.email}</a>로 알려 주세요. 가공해서 보내 드립니다.
    </p>
  </div>
</section>
<section class="section" style="padding-top:40px;">
  <div class="container-narrow">
    <h2 class="h2-left" style="margin-top:0;">발행한 리포트</h2>
    ${
      surveys.length
        ? surveys
            .map(
              (s) => `<a class="prod-card" href="/data/${s.slug}/" style="display:block;margin-bottom:16px;">
  <span class="badge">${s.quarter}</span>
  <h2 class="h2-left" style="margin:0 0 8px;">${(s.editorial && s.editorial.headline) || s.title}</h2>
  <p style="color:var(--ink-600);margin:0 0 10px;">${cardSummary(s.editorial && s.editorial.dek)}</p>
  <p style="font-size:14px;color:var(--ink-400);margin:0;">${s.asOf} 기준 · ${s.totals ? `확인한 업소 ${s.totals.businesses}곳` : s.cardNote || '전수 점검'} · CSV 제공</p>
</a>`
            )
            .join('')
        : '<p>준비 중입니다.</p>'
    }
  </div>
</section>
` +
    FOOTER
  );
}

/* ---------- 데이터 리포트: 지표형 (/data/) ---------- */
/* data/reports/*.json 은 표 구조까지 데이터에 담는다. 리포트마다 페이지 함수를 새로
   만들지 않기 위해서다. 2호부터 새 리포트는 전부 이 형식을 쓴다.
   1호(surveys/)는 이미 발행됐으므로 기존 renderer를 그대로 둔다. */

function loadReports() {
  const dir = path.join(__dirname, 'data', 'reports');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    .sort((a, b) => (a.asOf < b.asOf ? 1 : -1));
}

function reportTable(t) {
  const head = t.columns.map((c) => `<th>${c.label}</th>`).join('');
  const body = t.rows
    .map((r) => {
      const tds = t.columns
        .map((c) => {
          const v = r[c.key];
          const cell = v === undefined || v === null || v === '' ? '<span style="color:var(--ink-400)">—</span>' : v;
          return `<td${c.strong ? ' style="font-weight:700"' : ''}>${cell}</td>`;
        })
        .join('');
      return `<tr${r.indent ? ' style="color:var(--ink-600)"' : ''}>${tds}</tr>`;
    })
    .join('');
  return `<div class="tbl-wrap"><table>
${t.caption ? `<caption style="caption-side:top;text-align:left;font-weight:700;padding-bottom:8px;">${t.caption}</caption>` : ''}
<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${
    t.note ? `<p style="font-size:14px;color:var(--ink-400);margin-top:-8px;">${t.note}</p>` : ''
  }`;
}

/* 롱 포맷 CSV — 표 구조가 리포트마다 달라도 한 파일로 나간다 */
function reportCsv(s) {
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = ['table,segment,metric,value'];
  s.tables.forEach((t) => {
    const key = t.csvName || t.caption || '';
    const labelCol = t.columns[0];
    t.columns.slice(1).forEach((c) => {
      if (c.csv === false) return;
      t.rows.forEach((r) => {
        const v = r[c.key];
        if (v === undefined || v === null || v === '') return;
        lines.push([key, r[labelCol.key], c.label, v].map(esc).join(','));
      });
    });
  });
  return lines.join('\n');
}

function metricReportPage(s) {
  const e = s.editorial || {};
  const url = `${SITE.domain}/data/${s.slug}/`;
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      '@id': `${url}#dataset`,
      name: s.title,
      description: plainText(e.dek) || s.title,
      url,
      inLanguage: 'ko',
      datePublished: s.asOf,
      temporalCoverage: s.asOf,
      isAccessibleForFree: true,
      license: 'https://creativecommons.org/licenses/by/4.0/',
      creator: ORG_MIN,
      publisher: ORG_MIN,
      spatialCoverage: { '@type': 'Place', name: 'Los Angeles County and Orange County, California, USA' },
      measurementTechnique: (s.method[0] || {}).text,
      variableMeasured: (s.stats || []).map((x) => ({
        '@type': 'PropertyValue',
        name: x.label,
        value: x.value,
      })),
      distribution: [
        { '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `${url}data.csv`, name: `${s.title} (CSV)` },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: e.headline || s.title,
      description: plainText(e.dek) || s.title,
      datePublished: s.asOf,
      dateModified: s.updated || s.asOf,
      inLanguage: 'ko',
      mainEntityOfPage: url,
      author: ORG_MIN,
      publisher: ORG_MIN,
      about: { '@id': `${url}#dataset` },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: '홈', item: `${SITE.domain}/` },
        { '@type': 'ListItem', position: 2, name: '데이터', item: `${SITE.domain}/data/` },
        { '@type': 'ListItem', position: 3, name: s.title, item: url },
      ],
    },
  ];
  const csvLines = reportCsv(s).split('\n').length - 1;

  return (
    head({
      title: `${s.title} | BizHigher 데이터`,
      description: plainText(e.dek) || s.title,
      pathName: `/data/${s.slug}/`,
      jsonLd,
      ogImage: ogFor(s.slug),
      ogType: 'article',
    }) +
    nav('data') +
    `
<header class="page-head">
  <div class="container-narrow">
    ${crumbsHtml([
      { name: '홈', url: `${SITE.domain}/` },
      { name: '데이터', url: `${SITE.domain}/data/` },
      { name: s.title, url },
    ])}
    <span class="badge">${s.quarter} 조사</span>
    <h1 class="page-title" style="font-size:36px;line-height:1.25;">${e.headline || s.title}</h1>
    <p class="page-sub">${s.subline || `${s.asOf} 기준 · BizHigher`}${s.updated ? ` · ${s.updated} 정정` : ''}</p>
  </div>
</header>

<section class="section-navy" style="padding:44px 0;">
  <div class="container">
    <div class="grid3">
      ${(s.stats || [])
        .map((x) => `<div class="stat-box"><div class="stat">${x.value}</div><div class="stat-label">${x.label}</div></div>`)
        .join('')}
    </div>
  </div>
</section>

<section class="detail-body" style="padding-top:36px;">
  <div class="container-narrow">
    <article class="post-body">
      ${e.dek ? `<p style="font-size:18px;color:var(--ink-600);">${e.dek}</p>` : ''}

      <h2 id="findings">이번 점검에서 확인한 것</h2>
      ${(e.findings || []).map((f) => `<h3>${f.title}</h3><p>${f.body}</p>`).join('')}

      ${(s.tables || [])
        .map((t) => `${t.heading ? `<h2 id="${t.id || ''}">${t.heading}</h2>` : ''}${reportTable(t)}`)
        .join('')}

      <h2 id="method">조사 방법과 한계</h2>
      <ul>${(s.method || []).map((m) => `<li><b>${m.label}</b> — ${m.text}</li>`).join('')}</ul>
      ${s.callout ? `<div class="callout">${s.callout}</div>` : ''}

      ${e.meaning ? `<h2 id="meaning">이 숫자가 뜻하는 것</h2>${e.meaning}` : ''}

      ${seriesNav(s.slug)}

      <h2 id="reuse">데이터 내려받기 · 인용</h2>
      <p>원자료를 CSV로 공개합니다. 기사·발표·보고서에 자유롭게 쓰실 수 있습니다 (CC BY 4.0 — 출처와 링크만 남겨 주세요).</p>
      <p><a class="btn btn-primary" href="/data/${s.slug}/data.csv" download>CSV 내려받기 (${csvLines}행)</a></p>
      <blockquote>BizHigher, 「${s.title}」, ${s.asOf}. ${url}</blockquote>
      <p style="font-size:14px;color:var(--ink-400);">숫자에 대한 문의나 추가 집계 요청은 <a href="mailto:${SITE.email}">${SITE.email}</a>로 보내 주세요. 언론사에는 요청하신 형태로 가공해 드립니다.</p>
    </article>

    <div class="post-cta">
      <b>우리 가게 첫 화면은 어떻게 보일까요?</b>
      <p>업체명과 도시만 넣으면 60초 안에 웹사이트·구글 노출·리뷰·SNS를 점검해 드립니다. 가입 없이 무료입니다.</p>
      <a href="/free-audit/" class="btn btn-primary">무료 AI 진단 받기 →</a>
    </div>
  </div>
</section>
` +
    FOOTER
  );
}

/* 리포트끼리 서로 링크한다. 손으로 적으면 3호를 낼 때 1·2호를 고치는 걸 잊는다. */
function seriesNav(currentSlug) {
  const all = loadSurveys()
    .concat(loadReports())
    .map((x) => ({
      slug: x.slug,
      title: (x.editorial && x.editorial.headline) || x.title,
      asOf: x.asOf,
    }))
    .filter((x) => x.slug && x.slug !== currentSlug)
    .sort((a, b) => (a.asOf < b.asOf ? 1 : -1));
  if (!all.length) return '';
  return `<h2 id="series">이 시리즈의 다른 리포트</h2>
<ul>${all.map((x) => `<li><a href="/data/${x.slug}/">${x.title}</a> <span style="color:var(--ink-400)">(${x.asOf})</span></li>`).join('')}</ul>`;
}

/* ---------- 페이지: 법적 고지 ---------- */

function legalPage(title, pathName, bodyHtml) {
  return head({
    title: `${title} | BizHigher`,
    description: `BizHigher ${title}`,
    pathName,
  }) + nav('') + `
<header class="page-head">
  <div class="container-narrow"><h1 class="page-title" style="font-size:34px;">${title}</h1>
  <p class="page-sub">최종 업데이트: 2026년 9월 16일</p></div>
</header>
<section class="detail-body" style="padding-top:8px;">
  <div class="container-narrow legal-body">${bodyHtml}</div>
</section>
` + FOOTER;
}

const PRIVACY_HTML = `
<p>BizHigher(이하 "회사", bizhigher.com)는 이용자의 개인정보를 소중히 다룹니다. 본 방침은 회사가 어떤 정보를 수집하고 어떻게 사용하는지 설명합니다.</p>
<h2 class="h2-left">1. 수집하는 정보</h2>
<p>• <b>직접 제공 정보</b>: 무료 진단 신청 및 주문 질문지를 통해 업체명, 담당자 성함, 이메일, 전화번호, 웹사이트·소셜 링크 등을 수집합니다.<br>
• <b>무료 도구 이용 정보</b>: 무료 도구(/tools/) 이용 시 이메일(필수), 전화번호(선택), 입력한 업체명과 이용한 도구 이름을 수집합니다. 도구에 입력한 리뷰·메뉴 사진·소개문 등의 내용과 도구 결과는 결과 생성에만 쓰고 저장하지 않습니다. 하루 이용 횟수 제한을 위해 IP 주소를 일자별로 변환한 값(원본 IP 아님)을 하루 동안 사용합니다.<br>
• <b>비즈니스 로그인 정보</b>: 고객이 구글 또는 카카오 계정으로 비즈니스 로그인(/login/)을 하면 그 계정의 고유 번호, 이름(닉네임), 이메일만 받아 결과물 페이지를 여는 데 씁니다. 비밀번호·연락처·친구 목록은 받지 않고, 구글·카카오의 접근 토큰은 저장하지 않습니다. 로그인 상태는 30일짜리 쿠키 하나로 유지되며 로그아웃하면 지워집니다. 로그인 후 직접 입력하신 가게 정보(가게 이름·도시·업종·연락처·웹사이트·목표)와 새 글 소식 신청 여부를 저장해 무료 진단·추천·주문 질문지에 씁니다.<br>
• <b>결제 정보</b>: 결제는 Stripe가 처리하며, 회사는 카드번호를 저장하지 않습니다.<br>
• <b>자동 수집 정보</b>: Google Analytics 및 Microsoft Clarity를 통해 방문 기록, 기기·브라우저 정보, 사이트 이용 행태(쿠키 포함)가 수집될 수 있습니다.</p>
<h2 class="h2-left">2. 이용 목적</h2>
<p>서비스 제공 및 결과물 제작·전달, 주문·구독 관리, 고객 문의 응대, 서비스 개선과 사이트 분석, 서비스 관련 안내에 사용합니다. 무료 도구·무료 진단 이용 시 남긴 이메일·전화번호로 마케팅 팁과 서비스 소식을 보낼 수 있으며, 이용자는 언제든 수신을 거부할 수 있습니다. 이용자의 동의 없이 제3자에게 개인정보를 판매하지 않습니다.</p>
<h2 class="h2-left">3. 제3자 서비스</h2>
<p>회사는 서비스 운영을 위해 다음 처리자를 이용합니다: Stripe(결제), Google Analytics(분석), Microsoft Clarity(분석), Cloudflare(호스팅·보안), Google·Kakao(비즈니스 로그인), Resend(이메일 발송), Anthropic(무료 진단·도구의 AI 처리), Google Maps Platform(장소 정보 조회). 각 서비스는 자체 개인정보처리방침에 따라 정보를 처리합니다.</p>
<h2 class="h2-left">4. 보관 및 파기</h2>
<p>개인정보는 서비스 제공에 필요한 기간 동안 보관하며, 목적 달성 후 관련 법령이 정한 기간을 제외하고 지체 없이 파기합니다. 구독 해지 후에도 법적 의무 이행을 위한 최소한의 거래 기록은 보관될 수 있습니다.</p>
<h2 class="h2-left">5. 이용자의 권리</h2>
<p>이용자는 언제든지 자신의 개인정보에 대한 열람, 정정, 삭제를 요청할 수 있습니다. 캘리포니아 거주자는 CCPA에 따른 권리(수집 정보 확인, 삭제 요청, 판매 거부 — 회사는 개인정보를 판매하지 않습니다)를 행사할 수 있습니다. 요청은 아래 연락처로 보내주세요.</p>
<h2 class="h2-left">6. 쿠키</h2>
<p>사이트는 분석 목적의 쿠키를 사용합니다. 브라우저 설정에서 쿠키를 차단할 수 있으며, 이 경우 일부 기능이 제한될 수 있습니다.</p>
<h2 class="h2-left">7. 문의</h2>
<p>개인정보 관련 문의: <a href="mailto:hello@bizhigher.com" style="color:var(--blue-600);font-weight:700;">hello@bizhigher.com</a></p>
`;

const TERMS_HTML = `
<p>본 약관은 BizHigher(bizhigher.com, 이하 "회사")가 제공하는 마케팅 서비스 이용에 관한 회사와 고객 간의 권리·의무를 규정합니다. 서비스를 주문하면 본 약관에 동의한 것으로 봅니다.</p>
<h2 class="h2-left">1. 서비스</h2>
<p>회사는 AI 기술과 전문가 검수를 결합한 마케팅 서비스(진단 리포트, 프로필 최적화, 콘텐츠·광고 제작, 웹사이트 제작, 월 구독 관리 등)를 제공합니다. 각 서비스의 내용·가격·제공 기한은 사이트의 해당 서비스 페이지에 명시된 바에 따릅니다.</p>
<h2 class="h2-left">2. 주문과 작업 시작</h2>
<p>결제 후 제공되는 질문지(인테이크) 제출 시점부터 제공 기한(영업일 기준)이 시작됩니다. 고객이 제공한 정보·자료가 부정확하거나 지연 제공될 경우 기한이 조정될 수 있습니다.</p>
<p><b>월간 콘텐츠 승인.</b> 구독·패키지의 게시물·광고 문구·영상 기획안 등 정기 콘텐츠는 매달 한 번 캘린더 단위로 이메일(또는 고객 페이지)로 보내드리며, 고객은 7일 안에 수정 요청을 할 수 있습니다. <b>7일 안에 회신이 없으면 승인한 것으로 보고 예정대로 게시·집행합니다.</b> 회신 대신 전화로 확인하실 수도 있으며, 게시 후에도 수정 요청은 언제든 가능합니다(수정 1회 무료). 리뷰 답글 중 낮은 별점·환불·위생·법적 언급이 있는 건은 승인 간주 대상이 아니며 반드시 고객 또는 회사 담당자가 확인한 뒤 게시합니다.</p>
<h2 class="h2-left">3. 구독과 해지</h2>
<p>월간 구독은 언제든 해지할 수 있으며, 결제 이메일의 구독 관리 링크(Stripe 고객 포털)에서 직접 처리됩니다. 해지 시 다음 결제부터 청구되지 않으며, 이미 결제된 기간의 서비스는 기간 만료일까지 제공됩니다.</p>
<h2 class="h2-left">4. 환불</h2>
<p>• 원타임 서비스: 작업 시작(질문지 제출) 전 전액 환불됩니다.<br>
• 월간 구독: 해지 시 다음 결제부터 청구가 중단되며, 이미 결제된 월은 환불되지 않습니다.<br>
• 12개월 약정 월 분납 플랜: 12회 결제를 약정하며 매달 청구됩니다. 셋업 서비스는 12개월 선결제와 동일하게 제공되되, 웹사이트·지역 랜딩페이지는 2회차 납부 후 제작됩니다. 약정 기간 중 해지 시 이후 청구는 중단되며, 이미 제공된 셋업 서비스는 개별 정가 기준으로 정산합니다(시작 후 30일 이내 해지 시에는 30일 보장이 우선 적용됩니다).<br>
• 6·12개월 플랜: 시작 후 30일 이내 해지 시 잔여 금액을 환불하며, 이미 제공된 서비스와 셋업은 개별 정가 기준으로 차감 후 정산합니다. 30일 경과 후에는 환불되지 않으나 남은 기간의 서비스는 계속 제공됩니다.</p>
<h2 class="h2-left">5. 결과물과 지식재산권</h2>
<p>대금이 완납된 결과물의 사용 권리는 고객에게 있습니다. 회사는 고객이 별도로 거부 의사를 밝히지 않는 한, 완성된 결과물을 포트폴리오로 소개할 수 있습니다. 고객이 제공한 자료(로고, 사진 등)에 대한 권리와 책임은 고객에게 있습니다.</p>
<h2 class="h2-left">6. 고객의 협조</h2>
<p>일부 서비스는 고객의 계정 권한 부여(예: 구글 비즈니스 프로필 관리자 초대, Search Console 사용자 추가, 광고 계정 접근)가 필요합니다. 권한 미제공으로 인한 지연은 회사의 책임이 아닙니다.</p>
<p><b>측정 계정의 소유권.</b> 회사가 고객을 대신해 Google Analytics(GA4)·Search Console 등 측정 계정을 만드는 경우, 고객의 구글 계정이 있으면 그 계정 소유로 만들고 회사는 보기·편집 권한만 보유합니다. 고객의 구글 계정이 없어 회사 계정으로 만든 경우, 서비스 해지 시 고객이 요청하면 14일 안에 소유권을 고객 계정으로 이전하며, 이전 전까지의 데이터는 고객 자산으로 취급합니다.</p>
<h2 class="h2-left">7. 보증의 한계</h2>
<p>회사는 전문적이고 성실한 서비스 제공을 약속하지만, 검색 순위·광고 성과·매출 등 특정 결과를 보장하지 않습니다. 검색 엔진과 광고 플랫폼의 정책·알고리즘은 회사가 통제할 수 없습니다.</p>
<h2 class="h2-left">8. 책임 제한</h2>
<p>회사의 배상 책임은 관련 법이 허용하는 최대 한도 내에서 해당 서비스에 대해 고객이 실제 지불한 금액을 초과하지 않습니다.</p>
<h2 class="h2-left">9. 기타</h2>
<p>본 약관은 미국 캘리포니아주 법률에 따라 해석됩니다. 회사는 약관을 개정할 수 있으며, 중요한 변경은 사이트에 공지합니다. 문의: <a href="mailto:hello@bizhigher.com" style="color:var(--blue-600);font-weight:700;">hello@bizhigher.com</a></p>
`;

/* ---------- 404 ---------- */

function notFoundPage() {
  return head({
    title: '페이지를 찾을 수 없습니다 | BizHigher',
    description: 'BizHigher — 미국 한인 비즈니스 AI 마케팅',
    pathName: '/404.html',
  }) + nav('') + `
<section class="hero">
  <div class="container">
    <h1 class="h1">404</h1>
    <p class="hero-sub">페이지를 찾을 수 없습니다.</p>
    <div class="hero-ctas"><a href="/" class="btn btn-primary">홈으로 가기</a></div>
  </div>
</section>
` + FOOTER;
}

/* ---------- Stripe 링크 카탈로그 (functions/api/stripe-webhook.js 가 읽는다) ----------
   Payment Link URL → 상품 slug·이름·기간·납기(영업일). 웹훅이 결제 세션의 링크를 이 표로 매핑해 주문 상품을 확정한다. */
function stripeLinksCatalog() {
  const byUrl = {}, bySlug = {};
  const days = (s) => { const m = /(\d+)/.exec(s || ''); return m ? Number(m[1]) : null; };
  for (const s of DATA.services) {
    const d = days(s.delivery) || (s.type === 'subscription' ? 7 : 3);
    const base = { slug: s.slug, name: s.name, type: s.type, deliveryDays: d, interval: s.type === 'subscription' ? 'month' : null };
    bySlug[s.slug] = base;
    if (s.stripeLinkA) byUrl[s.stripeLinkA] = { ...base, option: s.optionALabel || 'A' };
    if (s.stripeLinkB) byUrl[s.stripeLinkB] = { ...base, option: s.optionBLabel || 'B' };
  }
  for (const p of DATA.packages) {
    for (const per of PERIODS) {
      const url = p.links && p.links[per.key];
      const item = { slug: `${p.slug}-${per.key}`, name: `${p.name} · ${per.label}`, type: 'package', period: per.key, deliveryDays: 7, interval: per.key === 'monthly' || per.installment ? 'month' : null };
      bySlug[item.slug] = item;
      if (url) byUrl[url] = item;
    }
    bySlug[p.slug] = { slug: p.slug, name: p.name, type: 'package', deliveryDays: 7 };
  }
  return { byUrl, bySlug };
}

/* ---------- sitemap & robots ---------- */

/* lastmod는 "내용이 실제로 바뀐 날"일 때만 의미가 있다.
   빌드할 때마다 오늘 날짜를 모든 URL에 찍으면 구글은 그 사이트맵의 lastmod를
   통째로 신뢰하지 않게 된다 — 그래서 진짜 날짜를 아는 URL에만 넣는다.
   글 내용을 고쳤으면 그 글의 front matter에 updated: YYYY-MM-DD 를 추가하면 된다. */
function sitemap() {
  const posts = loadPosts();
  const surveys = loadSurveys();
  const postDates = posts.map((p) => p.updated || p.date).filter(Boolean).sort();
  const newestPost = postDates.length ? postDates[postDates.length - 1] : '';

  const urls = [
    { u: '/' },
    { u: '/services/' },
    { u: '/pricing/' },
    { u: '/about/' },
    { u: '/free-audit/' },
    { u: '/tools/' },
    ...TOOLS.own.map((t) => ({ u: `/tools/${t.slug}/` })),
    { u: '/privacy/' },
    { u: '/terms/' },
    { u: '/blog/', d: newestPost },
    ...posts.map((p) => ({ u: `/blog/${p.slug}/`, d: p.updated || p.date })),
    ...DATA.services.map((s) => ({ u: `/service/${s.slug}/` })),
    ...DATA.packages.map((p) => ({ u: `/package/${p.slug}/` })),
    ...(surveys.length ? [{ u: '/data/', d: surveys[0].asOf }] : []),
    ...surveys.map((x) => ({ u: `/data/${x.slug}/`, d: x.asOf })),
    ...loadReports().map((x) => ({ u: `/data/${x.slug}/`, d: x.asOf })),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((x) => `  <url><loc>${SITE.domain}${x.u}</loc>${x.d ? `<lastmod>${x.d}</lastmod>` : ''}</url>`).join('\n')}
</urlset>`;
}

/* Cloudflare Pages _redirects — 예전 주소(GSC 404)를 지금 페이지로 301.
   상품 슬러그를 바꾸거나 없애면 여기에 한 줄 추가한다. 한글 경로는 원문과 퍼센트 인코딩 둘 다 적는다. */
const REDIRECTS = [
  ['/service/seo-sprint', '/service/seo-aio/'],
  ['/service/ad-creative-pack-premium', '/service/ad-creative-pack/'],
  ['/service/start-package', '/package/local-starter/'],
  ['/service/launch-package', '/package/local-growth/'],
  ['/service/monthly-report', '/service/ai-marketing-report/'],
  ['/월', '/pricing/'],
]
  .flatMap(([from, to]) => {
    const enc = encodeURI(from);
    const froms = [from, from + '/'];
    if (enc !== from) froms.push(enc, enc + '/');
    return froms.map((f) => `${f} ${to} 301`);
  })
  .join('\n') + '\n';

/* Cloudflare Pages _headers — 프로덕션 pages.dev 주소와 www(2026-10-13 기준 리디렉트 없이 200)는 bizhigher.com과 같은 내용이라 색인에서 뺀다
   (브랜치 프리뷰 주소는 Cloudflare가 이미 noindex를 붙인다). */
const HEADERS = `https://bizhigher-site.pages.dev/*
  X-Robots-Tag: noindex

https://www.bizhigher.com/*
  X-Robots-Tag: noindex
`;

/* AI 크롤러 정책(GEO) — 학습·검색색인·실시간 fetch 전부 허용. 전부 공개 가격·정보라
   막을 이유가 없고, AI 검색·챗봇 인용 유입이 목표다. 명단은 각사 문서가 분기마다 바뀌므로
   확인 주기를 잡아 두는 편이 좋다 */
const AI_CRAWLERS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', // OpenAI
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User', // Anthropic
  'PerplexityBot', 'Perplexity-User', // Perplexity
  'Google-Extended', // Google AI 학습(검색 색인은 Googlebot이 이미 허용)
  'Applebot-Extended', 'CCBot', // Apple Intelligence, Common Crawl(여러 모델의 학습 코퍼스)
];
const ROBOTS = `User-agent: *
Allow: /
Disallow: /admin/
Disallow: /api/
Disallow: /my/
Disallow: /auth/

${AI_CRAWLERS.map((ua) => `User-agent: ${ua}\nAllow: /\nDisallow: /admin/\nDisallow: /api/\nDisallow: /my/\nDisallow: /auth/\n`).join('\n')}
Sitemap: ${SITE.domain}/sitemap.xml`;

/* ---------- 페이지: 무료 도구 /tools/ ----------
   데이터 data/tools.json · 화면 조각 src/tools/{slug}.html · 동작 src/tools/{slug}.js(+common.js)
   서버 functions/api/tools/[tool].js · 검색용 설명 content/tools/{slug}.md */

const TOOLS = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'tools.json'), 'utf8'));
const TOOLS_SRC = path.join(__dirname, 'src', 'tools');
const toolAssetVer = (f) => crypto.createHash('md5').update(fs.readFileSync(path.join(TOOLS_SRC, f))).digest('hex').slice(0, 8);

/* 도구 아이콘 — 한 가지 색의 선 아이콘으로 통일(색은 CSS .tool-ico). 이모지는 쓰지 않는다 */
const TOOL_ICONS = {
  'review-link': '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3zM20 14v1M14 20h1M18 18v3h3"/>',
  'review-reply': '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  'ads-budget': '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2M12 11h2M16 11v6M8 14h2M12 14h2M8 17h2M12 17h2"/>',
  'local-rank': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  'nap-check': '<path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z"/><path d="M9.5 10l1.8 1.8 3.2-3.3"/>',
  'ai-check': '<path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="M18.5 15.5l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8z"/>',
  'gbp-post': '<path d="M4 10v4h3l7 4V6L7 10z"/><path d="M17.5 9a4 4 0 0 1 0 6M7 14l1 5h2.5l-1-5"/>',
  'menu-to-web': '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 11h7M9 14h7M9 17h4"/>',
  'review-calc': '<path d="M12 3.5l2.3 4.8 5.2.7-3.8 3.6.9 5.2-4.6-2.5-4.6 2.5.9-5.2L4.5 9l5.2-.7z"/><path d="M17.5 17.5h4M19.5 15.5v4"/>',
  'utm-builder': '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  'ad-copy-check': '<path d="M4 7V5h12v2M10 5v13M7.5 18h5"/><path d="M15 15l2 2 4-4"/>',
  'competitor-reviews': '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  'ad-keywords': '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5M8 10.5h5M10.5 8v5"/>',
  'schema-generator': '<path d="M8 6l-5 6 5 6M16 6l5 6-5 6M13.5 4l-3 16"/>',
  'bilingual-intro': '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
};
function toolIcon(slug, cls) {
  return `<span class="tool-ico${cls ? ' ' + cls : ''}" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${TOOL_ICONS[slug] || TOOL_ICONS['local-rank']}</svg></span>`;
}

/* QR 모양 미니 시각화용 고정 5x5 패턴(장식용, 실제 QR 아님) */
const TOOL_VIZ_QR_ROWS = ['11101', '10101', '11110', '00101', '11011'];
/* 지도 순위 체크 카드용 고정 3x3 등급 패턴(장식용) */
const TOOL_VIZ_GRID_TIERS = ['top', 'top', 'mid', 'mid', 'top', 'low', 'low', 'mid', 'out'];
const TOOL_VIZ_STAR_PATH = 'M12 2.5l2.6 5.9 6.4.6-4.8 4.3 1.4 6.3L12 16.9l-5.6 2.7 1.4-6.3-4.8-4.3 6.4-.6z';

function toolViz(viz) {
  if (!viz) return '';
  if (viz.type === 'dots') {
    const dots = Array.from({ length: viz.total }, (_, i) => `<span class="tmv-dot${i < viz.on ? ' is-on' : ''}"></span>`).join('');
    return `<div class="tool-mviz tmv-dots">${dots}</div>`;
  }
  if (viz.type === 'ring') {
    return `<div class="tool-mviz tmv-ring" style="--p:${viz.value}"></div>`;
  }
  if (viz.type === 'bars') {
    const bars = viz.values.map((v, i) => `<span class="tmv-bar${viz.hi === i ? ' is-hi' : ''}" style="height:${v}%"></span>`).join('');
    return `<div class="tool-mviz tmv-bars">${bars}</div>`;
  }
  if (viz.type === 'qr') {
    const cells = TOOL_VIZ_QR_ROWS.map((row) => [...row].map((b) => `<span${b === '1' ? ' class="is-on"' : ''}></span>`).join('')).join('');
    return `<div class="tool-mviz tmv-qr">${cells}</div>`;
  }
  if (viz.type === 'cal') {
    const days = Array.from({ length: 7 }, (_, i) => `<span class="tmv-day${i === viz.on ? ' is-on' : ''}"></span>`).join('');
    return `<div class="tool-mviz tmv-cal">${days}</div>`;
  }
  if (viz.type === 'grid') {
    const cells = TOOL_VIZ_GRID_TIERS.map((t) => `<span class="g-${t}"></span>`).join('');
    return `<div class="tool-mviz tmv-grid">${cells}</div>`;
  }
  if (viz.type === 'fields') {
    const rows = [true, true, false].map((on) => `<span class="f-row"><i class="f-dot${on ? ' is-on' : ''}"></i><i class="f-bar${on ? '' : ' short'}"></i></span>`).join('');
    return `<div class="tool-mviz tmv-fields">${rows}</div>`;
  }
  if (viz.type === 'stars') {
    const stars = Array.from({ length: 5 }, (_, i) => `<svg class="star${i < viz.on ? ' is-on' : ''}" viewBox="0 0 24 24"><path d="${TOOL_VIZ_STAR_PATH}"/></svg>`).join('');
    return `<div class="tool-mviz tmv-stars">${stars}</div>`;
  }
  if (viz.type === 'bubbles') {
    return `<div class="tool-mviz tmv-bubbles"><span class="bub bub-a">KO</span><span class="bub bub-b">EN</span></div>`;
  }
  if (viz.type === 'tags') {
    const widths = ['w1', 'w2', 'w3', 'w1'], on = [1, 2];
    const tags = widths.map((w, i) => `<span class="tg ${w}${on.indexOf(i) >= 0 ? ' is-on' : ''}"></span>`).join('');
    return `<div class="tool-mviz tmv-tags">${tags}</div>`;
  }
  if (viz.type === 'nodes') {
    return `<span class="tool-mviz tmv-nodes"><svg viewBox="0 0 56 40" fill="none">` +
      `<path d="M9 20 L28 9 M9 20 L28 20 M9 20 L28 31" stroke="var(--line)" stroke-width="1.6"/>` +
      `<circle cx="6" cy="20" r="3.2" fill="currentColor"/><circle cx="30" cy="9" r="2.6" fill="currentColor"/>` +
      `<circle cx="30" cy="20" r="2.6" fill="currentColor"/><circle cx="30" cy="31" r="2.6" fill="currentColor"/></svg></span>`;
  }
  if (viz.type === 'lines') {
    return `<div class="tool-mviz tmv-lines"><span class="ln l1"></span><span class="ln l2"></span><span class="ln l3"></span></div>`;
  }
  if (viz.type === 'dualring') {
    const rings = viz.values.map((v) => `<span class="dr" style="--p:${v}"></span>`).join('');
    return `<div class="tool-mviz tmv-dualring">${rings}</div>`;
  }
  return '';
}

/* ---------- 도구 상세 페이지 "실행 결과 예시" 미리보기 ----------
   실제 도구를 돌려 보지 않아도 어떤 결과가 나오는지 보이도록, 각 도구의 실제 결과 화면과
   같은 마크업(클래스)을 예시 데이터로 정적 렌더링한다. 전부 "맛있는 식당"(Garden Grove, CA)
   이라는 하나의 가상 업체로 통일해 15개 도구를 둘러봐도 같은 맥락으로 읽히게 한다. */
const DEMO_BIZ = { ko: '맛있는 식당', en: 'Delicious Korean Kitchen', addr: '123 Main St, Garden Grove, CA 92840', phone: '(714) 555-0123' };

function rankCellCls(v) { return v === 0 ? 'r-out' : v <= 3 ? 'r-top' : v <= 10 ? 'r-mid' : 'r-low'; }
function demoRankGrid() {
  const n = 7, mid = 3, rows = [];
  for (let r = 0; r < n; r++) {
    let row = '';
    for (let c = 0; c < n; c++) {
      const d = Math.sqrt((r - mid) ** 2 + (c - mid) ** 2);
      const v = d > 3.2 ? 0 : Math.min(20, Math.round(1 + d * d * 0.95));
      row += `<span class="rank-cell ${rankCellCls(v)}${r === mid && c === mid ? ' is-center' : ''}" title="${v > 0 ? v + '위' : '20위 밖'}">${v > 0 ? v : '20+'}</span>`;
    }
    rows.push(row);
  }
  return rows.join('');
}
/* QR코드 모양 장식용 패턴(3개 코너 파인더 + 고정 노이즈) — 실제로 스캔되지 않는 예시용 */
function demoQrSvg() {
  const n = 21, cell = 180 / n, mods = [];
  const inFinder = (r, c) => [[0, 0], [0, n - 7], [n - 7, 0]].some(([r0, c0]) => r >= r0 && r < r0 + 7 && c >= c0 && c < c0 + 7);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (inFinder(r, c)) continue;
    if ((r * 13 + c * 7 + r * c * 3) % 5 < 2) mods.push(`<rect x="${c * cell}" y="${r * cell}" width="${cell}" height="${cell}"/>`);
  }
  const finder = (r0, c0) => {
    const x = c0 * cell, y = r0 * cell, s = cell * 7;
    return `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="${cell}"/><rect x="${x + cell * 2}" y="${y + cell * 2}" width="${cell * 3}" height="${cell * 3}"/>`;
  };
  return `<svg viewBox="0 0 180 180" width="180" height="180" fill="currentColor" style="color:var(--navy-900)">${finder(0, 0)}${finder(0, n - 7)}${finder(n - 7, 0)}${mods.join('')}</svg>`;
}

function toolPreview(t) {
  const b = DEMO_BIZ;
  let body = '';
  switch (t.slug) {
    case 'local-rank':
      body = `<h3 class="h3">"한식당" 지도 순위 — ${b.ko} (예시)</h3>
      <div class="tool-stats">
        <div><span>상위 3위 안 지점</span><b class="is-warn">24 / 49 (49%)</b></div>
        <div><span>보이는 곳 평균 순위</span><b>8위</b></div>
        <div><span>20위 밖 지점</span><b class="is-bad">9곳</b></div>
      </div>
      <div class="rank-wrap"><div class="rank-compass">북 ↑</div><div class="rank-grid" style="grid-template-columns:repeat(7,1fr)">${demoRankGrid()}</div>
      <p class="tool-fine">가운데 테두리 칸이 가게 위치입니다. 칸 사이 간격 약 0.33마일, 전체 반경 2마일</p>
      <div class="rank-legend"><span class="rank-cell r-top">1–3</span>지도 상단 3곳 <span class="rank-cell r-mid">4–10</span>스크롤 필요 <span class="rank-cell r-low">11–20</span>거의 안 보임 <span class="rank-cell r-out">20+</span>목록 밖</div></div>`;
      break;
    case 'competitor-reviews':
      body = `<h3 class="h3">"한식당" 주변 2마일 — ${b.ko} (예시)</h3>
      <div class="tool-stats">
        <div><span>우리 가게</span><b>★ 4.6 · 128개</b></div>
        <div><span>리뷰 수 순위 (11곳 중)</span><b class="is-good">2위</b></div>
        <div><span>지도 상위 3곳 평균 리뷰</span><b>156개</b></div>
        <div><span>상위 3곳 평균까지</span><b class="is-bad">28개 부족</b></div>
      </div>
      <h3 class="h3">지도 순서대로 비교</h3>
      <table class="tool-table tool-table-plain cmp-table"><tr><th>지도</th><th>가게</th><th>별점</th><th>리뷰 수</th></tr>
        <tr class="is-me"><td>1</td><th>${b.ko} <span class="tool-req">우리 가게</span></th><td>★ 4.6</td><td class="cmp-bar-cell"><span class="cmp-bar" style="width:82%"></span><b>128</b></td></tr>
        <tr><td>2</td><th>경쟁 식당 A</th><td>★ 4.4</td><td class="cmp-bar-cell"><span class="cmp-bar" style="width:100%"></span><b>156</b></td></tr>
        <tr><td>3</td><th>경쟁 식당 B</th><td>★ 4.8</td><td class="cmp-bar-cell"><span class="cmp-bar" style="width:60%"></span><b>94</b></td></tr>
      </table>`;
      break;
    case 'nap-check':
      body = `<h3 class="h3">비교 결과 (예시)</h3>
      <div class="chk-score"><div class="chk-score-ring" style="--p:67"><div class="chk-score-num"><b>67</b><small>%</small></div></div>
      <div class="chk-score-sub"><b>6개 중 4개 항목 일치</b><p>전화번호와 우편번호가 웹사이트와 다릅니다 — 먼저 손보면 좋습니다</p></div></div>
      <div class="chk-list">
        <div class="chk-row is-good"><span class="chk-pill">일치</span><span class="chk-main"><b>구글 주소</b><span class="chk-detail">입력한 우편번호와 같습니다</span></span></div>
        <div class="chk-row is-bad"><span class="chk-pill">불일치</span><span class="chk-main"><b>구글 전화번호</b><span class="chk-detail">(714) 555-0123 — 입력한 번호 (714) 555-0199와 다릅니다</span></span></div>
        <div class="chk-row is-bad"><span class="chk-pill">불일치</span><span class="chk-main"><b>웹사이트 전화번호</b><span class="chk-detail">첫 화면 번호가 기준 번호와 다릅니다</span></span></div>
        <div class="chk-row is-good"><span class="chk-pill">일치</span><span class="chk-main"><b>누르면 전화 걸리는 버튼</b><span class="chk-detail">tel: 링크 확인됨</span></span></div>
        <div class="chk-row is-warn"><span class="chk-pill">확인 필요</span><span class="chk-main"><b>업소 구조화 데이터</b><span class="chk-detail">LocalBusiness 스키마가 없습니다</span></span></div>
        <div class="chk-row is-good"><span class="chk-pill">일치</span><span class="chk-main"><b>구글 영업시간</b><span class="chk-detail">등록되어 있습니다</span></span></div>
      </div>`;
      break;
    case 'schema-generator':
      body = `<h3 class="h3">스키마 코드 (예시)</h3>
      ${T_copyBlock('웹사이트 &lt;head&gt; 안에 붙여 넣기', `{
  "@context": "https://schema.org",
  "@type": "Restaurant",
  "name": "${b.ko}",
  "telephone": "+1-714-555-0123",
  "address": { "@type": "PostalAddress", "streetAddress": "123 Main St", "addressLocality": "Garden Grove", "addressRegion": "CA", "postalCode": "92840" },
  "servesCuisine": "Korean"
}`)}`;
      break;
    case 'ai-check':
      body = `<div class="tool-verdict is-bad">AI 답변에 우리 가게가 나오지 않았습니다</div>
      <p class="tool-fine">질문(예시): "Garden Grove 한식당 추천해 줘"</p>
      ${T_copyBlock('AI 답변 (예시)', 'Garden Grove에는 OO가든, XX식당, 한마음 분식 등이 있습니다. 그중 OO가든은 갈비와 냉면으로 유명하고...')}
      <h3 class="h3">AI가 참고한 출처 (예시)</h3>
      <ul class="tool-sources"><li>옐프 — Garden Grove 한식당 베스트 10</li><li>구글 지도 리뷰 상위 가게 목록</li></ul>`;
      break;
    case 'review-link':
      body = `<h3 class="h3">${b.ko} (예시)</h3><p class="body-sm">${b.addr}</p>
      ${T_copyBlock('리뷰 작성 바로가기 링크', 'https://search.google.com/local/writereview?placeid=예시ID')}
      <div class="tool-qr-wrap"><div class="tool-qr">${demoQrSvg()}</div>
      <div class="tool-qr-actions"><span class="btn btn-ghost btn-small" style="pointer-events:none;">QR 이미지 저장</span><span class="btn btn-primary btn-small" style="pointer-events:none;">테이블 포스터 인쇄 (한/영)</span></div></div>`;
      break;
    case 'review-calc':
      body = `<div class="tool-verdict is-good">4.5점까지 평균 4.8점짜리 새 리뷰 약 47개 필요</div>
      <div class="tool-stats">
        <div><span>필요한 새 리뷰 (가장 가능성 높은 값)</span><b>47개</b></div>
        <div><span>실제 별점 범위에 따른 폭</span><b>32개 ~ 68개</b></div>
        <div><span>달성 시 총 리뷰 수</span><b>175개</b></div>
      </div>`;
      break;
    case 'review-reply':
      body = `<h3 class="h3">답글 초안 (예시)</h3>
      ${T_copyBlock('감사 인사 · 한국어', '소중한 시간 내어 좋은 리뷰 남겨주셔서 감사합니다! 다음에 또 맛있는 음식으로 찾아뵙겠습니다 😊')}
      ${T_copyBlock('감사 인사 · English', 'Thank you so much for your kind review! We look forward to serving you again soon.')}`;
      break;
    case 'ads-budget':
      body = `<div class="tool-stats">
        <div><span>필요한 월 클릭</span><b>200회</b></div>
        <div><span>필요한 월 광고비</span><b>$500</b></div>
        <div><span>손님 1명 데려오는 비용</span><b>$25</b></div>
        <div><span>첫 방문 기준 이익</span><b class="is-bad">-$190</b></div>
        <div><span>1년 재방문 포함 이익</span><b class="is-good">$2,840</b></div>
        <div><span>손익분기 전환율</span><b>3.2%</b></div>
      </div>
      <div class="tool-verdict is-warn">첫 방문은 적자지만 재방문까지 보면 남는 구조입니다</div>`;
      break;
    case 'ad-keywords':
      body = `<h3 class="h3">키워드 12개 · 제외 키워드 4개 (예시)</h3>
      ${T_copyBlock('광고 그룹 — 한식당 일반', '"한식당 garden grove"\n"korean restaurant near me"\n[korean bbq garden grove]')}
      ${T_copyBlock('제외 키워드 (캠페인 수준에 추가)', '무료\n레시피\n채용')}`;
      break;
    case 'ad-copy-check':
      body = `<div class="tool-verdict is-bad">고칠 문구 1개</div>
      <h3 class="h3">광고 제목 — 한 줄에 하나씩 (최대 15개, 30자)</h3>
      <table class="tool-table tool-table-plain tool-copy-table">
        <tr><td>1</td><td>가든그로브 정통 한식당</td><td class="is-good"><b>11</b>/30<br><small>✅</small></td></tr>
        <tr><td>2</td><td>최고의 맛집! 지금 예약하세요!!</td><td class="is-bad"><b>18</b>/30<br><small>❌ 같은 문장부호 반복은 거절됩니다</small></td></tr>
      </table>`;
      break;
    case 'utm-builder':
      body = `<h3 class="h3">추적 링크 (예시)</h3>
      ${T_copyBlock('광고에 넣을 링크', 'https://example-restaurant.com/?utm_source=instagram&utm_medium=social&utm_campaign=fall_promo')}
      <table class="tool-table tool-table-plain"><tr><th>utm_source</th><td>instagram</td></tr><tr><th>utm_medium</th><td>social</td></tr><tr><th>utm_campaign</th><td>fall_promo</td></tr></table>`;
      break;
    case 'gbp-post':
      body = `<h3 class="h3">게시물 초안 (예시)</h3>
      <div class="tool-post"><div class="tool-post-img">신메뉴 출시<br>가을 특선 갈비탕</div><p class="tool-fine">소식 업데이트 · 버튼: 더 알아보기</p>
      ${T_copyBlock('한국어', '가을 맞이 특선 갈비탕이 새로 나왔습니다! 진하게 우려낸 국물과 부드러운 갈비, 이번 주말부터 만나보세요.')}</div>`;
      break;
    case 'menu-to-web':
      body = `<h3 class="h3">옮겨진 메뉴</h3><div class="tool-mstat tool-mstat-lg"><b>18</b><span>개</span></div><p class="tool-mstat-sub">메뉴판에서 인식한 항목 수 (예시)</p>
      ${T_copyBlock('텍스트 메뉴 (구글 프로필·배달 앱·SNS용)', '■ 찌개 Stews\n- 순두부찌개 (Soft Tofu Stew)  $12.99\n- 갈비 순두부 (Short Rib Soft Tofu)  $15.99')}`;
      break;
    case 'bilingual-intro':
      body = `<h3 class="h3">소개문 (예시)</h3>
      <div class="lang-rings">
        <div class="lang-ring-item"><div class="lang-ring" style="--p:82"><div class="lang-ring-in">612</div></div><div class="lang-ring-label"><b>English</b><span>612/750자</span></div></div>
        <div class="lang-ring-item"><div class="lang-ring" style="--p:60"><div class="lang-ring-in">450</div></div><div class="lang-ring-label"><b>한국어</b><span>450/750자</span></div></div>
      </div>
      ${T_copyBlock('English', 'A family-run Korean restaurant serving comforting stews and BBQ in Garden Grove since 2010.')}`;
      break;
    default:
      return '';
  }
  return `
<div class="tool-preview">
  <div class="tool-preview-head"><span class="tool-preview-tag">예시 결과</span><p class="tool-preview-note">실제로 가게 정보를 넣고 실행하면 이런 식으로 결과가 나옵니다 — 아래는 예시 데이터입니다.</p></div>
  <div class="tool-result tool-preview-body">${body}</div>
</div>`;
}
/* copyBlock과 같은 모양을 정적으로 — common.js의 T.copyBlock()과 마크업을 맞춘다(복사 버튼은 장식용) */
function T_copyBlock(title, text) {
  return `<div class="tool-out"><div class="tool-out-head"><b>${title}</b><span class="btn btn-ghost btn-small" style="pointer-events:none;">복사</span></div><div class="tool-out-body">${escAttr(text).replace(/\n/g, '<br>')}</div></div>`;
}

/* ---------- 도구 ↔ 블로그 글 ↔ 서비스 연결 (2026-11-06) ----------
   도구 페이지 아래엔 관련 글, 글 아래엔 관련 도구. 우리 서비스가 맞으면 둘 다 서비스 배너를 크게 붙인다.
   점수: 글의 related 서비스 = 도구의 service +5 · 글 분류 ↔ 도구 묶음 +3 · 키워드 겹침 단어당 +1(최대 4) */
const TOOL_GROUP_COLOR = { visibility: '#0A4DF5', reviews: '#D97706', ads: '#7C3AED', content: '#0D9488' };
const CAT_TOOL_GROUPS = { '구글 노출': ['visibility'], 'AI 검색': ['visibility'], '리뷰·평판': ['reviews'], '광고': ['ads'], '콘텐츠·SNS': ['content'], '웹사이트': ['content', 'visibility'] };
const LINK_STOP = new Set(['구글', 'google', '가게', '우리', '방법', '확인', '만들기', '예시', '무료', '하는', '사장님', '한인', '정리', '가이드', 'free', 'the', 'for', 'and', 'how', 'to']);
const linkTokens = (str) => new Set(String(str || '').toLowerCase().split(/[^0-9a-z가-힣]+/).filter((w) => w.length >= 2 && !LINK_STOP.has(w)));
function toolPostScore(t, p) {
  let sc = 0;
  if (p.related && p.related === t.service) sc += 5;
  if ((CAT_TOOL_GROUPS[p.category] || []).includes(t.group)) sc += 3;
  const a = linkTokens(t.keywords + ' ' + t.name), b = linkTokens(`${p.title} ${p.keywords || ''}`);
  let k = 0; a.forEach((w) => { if (b.has(w)) k++; });
  return sc + Math.min(4, k);
}
function toolsForPost(p, n = 3) {
  return TOOLS.own.map((t, i) => ({ t, sc: toolPostScore(t, p), i })).filter((x) => x.sc >= 3).sort((a, b) => b.sc - a.sc || a.i - b.i).slice(0, n).map((x) => x.t);
}
function postsForTool(t, posts, n = 3) {
  return (posts || []).map((p, i) => ({ p, sc: toolPostScore(t, p) + (p.hub ? 0 : 0.5), i })).filter((x) => x.sc >= 3).sort((a, b) => b.sc - a.sc || a.i - b.i).slice(0, n).map((x) => x.p);
}
/* 서비스 배너 — 도구·글 페이지 아래 "맡기고 싶다면". 가격·포함 항목은 services.json 그대로 */
function svcBanner(svc, lead) {
  if (!svc) return '';
  const inc = (svc.includes || []).slice(0, 3);
  return `<aside class="svc-banner" aria-label="관련 서비스">
  <div class="sb-copy">
    <span class="sb-eyebrow">${lead}</span>
    <b class="sb-name">${svc.name}</b>
    <p class="sb-desc">${svc.shortDescription}</p>
    ${inc.length ? `<ul class="sb-inc">${inc.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}
  </div>
  <div class="sb-side">
    <span class="sb-price">${svc.price}</span>
    ${svc.priceSub ? `<span class="sb-sub">${svc.priceSub}</span>` : ''}
    <a class="btn sb-btn" href="/service/${svc.slug}/">${svc.name} 자세히 보기 →</a>
    <a class="sb-link" href="/free-audit/">먼저 무료 AI 진단 받기</a>
  </div>
</aside>`;
}

function toolCard(t) {
  const s = t.stat || {};
  return `
<a href="/tools/${t.slug}/" class="prod-card tool-card" style="--tg:${TOOL_GROUP_COLOR[t.group] || '#0A4DF5'}">
  <span class="tool-card-top">${toolIcon(t.slug)}<span class="tool-card-name">${t.name}</span><span class="tool-free">Free</span></span>
  <div class="tool-card-row">
    <div class="tool-card-main">
      <div class="tool-mstat"><b>${s.value || ''}</b>${s.unit ? `<span>${s.unit}</span>` : ''}</div>
      <p class="tool-mstat-sub">${s.sub || t.short}</p>
    </div>
    ${toolViz(t.viz)}
  </div>
  <span class="card-cta">무료로 쓰기 →</span>
</a>`;
}

function toolsIndexPage() {
  const url = `${SITE.domain}/tools/`;
  const intro = loadServiceGuide('_index', 'tools');
  const crumbs = [{ name: '홈', url: `${SITE.domain}/` }, { name: '무료 도구', url }];
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: '무료 마케팅 도구',
      url,
      inLanguage: 'ko',
      isPartOf: { '@id': WEBSITE_ID },
      publisher: ORG_REF,
      hasPart: TOOLS.own.map((t) => ({
        '@type': 'WebApplication',
        name: t.name,
        url: `${SITE.domain}/tools/${t.slug}/`,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        isAccessibleForFree: true,
      })),
    },
    breadcrumbList(crumbs),
  ];
  if (intro && intro.faqs.length) {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: intro.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
    });
  }
  const ext = TOOLS.externalGroups.map((g) => `
    <h3 class="h3 tool-ext-head">${g.name}</h3>
    <div class="tool-ext-list">
      ${g.items.map((x) => `<a class="tool-ext"${x.id ? ` id="${x.id}"` : ''} href="${x.url}" target="_blank" rel="noopener">
        <span class="tool-ext-top"><b>${x.name}</b><span class="tool-ext-by">${x.by}</span></span>
        <span class="tool-ext-desc">${x.desc}</span>
        <span class="tool-ext-meta"><span class="chip">${x.free}</span>${x.ko ? '<span class="chip">한국어 지원</span>' : '<span class="chip chip-muted">영어</span>'}</span>
      </a>`).join('')}
    </div>`).join('');
  return head({
    title: '무료 마케팅 도구 — 구글 지도 순위·리뷰 링크·리뷰 답글·광고 예산 | BizHigher',
    description: '구글 지도 순위 체크, 구글 리뷰 링크·QR, 한/영 리뷰 답글, 광고 예산 계산, 가게 정보 일치, AI 추천 체크까지. 동네 가게 마케팅에 바로 쓰는 무료 도구 모음입니다.',
    pathName: '/tools/',
    jsonLd,
  }) + nav('tools') + `
<header class="page-head">
  <div class="container">
    ${crumbsHtml(crumbs)}
    <h1 class="page-title">무료 마케팅 도구</h1>
    <p class="page-sub" style="max-width:760px;line-height:1.7;">대행사에 맡기기 전에, 우리 가게가 지금 어디에 서 있는지 직접 확인해 보세요. 회원가입 없이 이메일만 남기면 쓰는 도구 ${TOOLS.own.length}가지와, 로그인 없이 쓰는 공식 무료 도구를 모았습니다.</p>
  </div>
</header>
<section class="section" style="padding-top:8px;">
  <div class="container">
    <nav class="tool-jump" aria-label="도구 묶음">
      ${TOOLS.groups.map((g) => `<a href="#g-${g.id}">${g.name} <span>${TOOLS.own.filter((t) => t.group === g.id).length}</span></a>`).join('')}
    </nav>
    ${TOOLS.groups.map((g, k) => `
    <div class="tool-group" id="g-${g.id}">
      <h2 class="h2-left"${k === 0 ? ' style="margin-top:0;"' : ''}>${g.name}</h2>
      <p class="body-sm tool-group-desc">${g.desc}</p>
      <div class="grid3">${TOOLS.own.filter((t) => t.group === g.id).map(toolCard).join('')}</div>
    </div>`).join('')}
  </div>
</section>
<section class="section section-gray">
  <div class="container">
    <h2 class="h2-left" style="margin-top:0;">함께 쓰면 좋은 외부 무료 도구</h2>
    <p class="body-sm" style="margin:-8px 0 8px;">구글·메타·schema.org가 공개한, 로그인 없이 바로 쓰는 공식 도구만 골랐습니다. 링크는 새 창으로 열립니다.</p>
    ${ext}
  </div>
</section>
${intro && intro.guide ? `
<section class="section svc-guide">
  <div class="container-narrow">
    <article class="post-body">${mdToHtml(intro.guide).html}</article>
  </div>
</section>` : ''}
${intro && intro.faqs.length ? `
<section class="section section-gray">
  <div class="container-narrow">
    <h2 class="h2">자주 묻는 질문</h2>
    ${intro.faqs.map((f, k) => `<details class="faq-item"${k === 0 ? ' open' : ''}><summary class="faq-q">${f.q}</summary><p class="faq-a">${f.a}</p></details>`).join('')}
  </div>
</section>` : ''}
` + FOOTER;
}

/* 구글 Places 데이터를 화면에 보여주는 도구 — 구글 지도 표기(로고) 의무(Places 정책) */
const PLACES_TOOLS = new Set(['local-rank', 'review-link', 'nap-check', 'competitor-reviews']);
function toolPage(t) {
  const url = `${SITE.domain}/tools/${t.slug}/`;
  const guide = loadServiceGuide(t.slug, 'tools');
  const svc = DATA.services.find((x) => x.slug === t.service);
  const crumbs = [
    { name: '홈', url: `${SITE.domain}/` },
    { name: '무료 도구', url: `${SITE.domain}/tools/` },
    { name: t.name, url },
  ];
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: t.name,
      description: t.short,
      url,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      inLanguage: 'ko',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
      provider: ORG_MIN,
      isPartOf: { '@id': WEBSITE_ID },
    },
    breadcrumbList(crumbs),
  ];
  if (guide && guide.faqs.length) {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: guide.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
    });
  }
  const frag = fs.readFileSync(path.join(TOOLS_SRC, `${t.slug}.html`), 'utf8');
  // 다른 무료 도구 — 같은 묶음을 먼저, 나머지는 자기 위치부터 돌려가며 채운다
  const group = TOOLS.groups.find((g) => g.id === t.group);
  const others = TOOLS.own.filter((x) => x.slug !== t.slug);
  const i = TOOLS.own.findIndex((x) => x.slug === t.slug);
  const rotated = others.slice(i).concat(others.slice(0, i));
  const pick = [...rotated.filter((x) => x.group === t.group), ...rotated.filter((x) => x.group !== t.group)].slice(0, 3);
  const relPosts = postsForTool(t, POSTS, 3);
  const extraScripts = ['review-link', 'utm-builder'].includes(t.slug)
    ? `<script src="/assets/tools/qrcode.min.js?v=${toolAssetVer('qrcode.min.js')}"></script>`
    : '';
  return head({
    title: `${t.name} — 무료 마케팅 도구 | BizHigher`,
    description: `${t.short} 회원가입 없이 이메일만 남기면 무료로 쓸 수 있는 BizHigher 마케팅 도구입니다.`,
    pathName: `/tools/${t.slug}/`,
    jsonLd,
  }) + nav('tools') + `
<header class="page-head">
  <div class="container-narrow">
    ${crumbsHtml(crumbs)}
    <div class="tool-head">${toolIcon(t.slug, 'tool-ico-lg')}<span class="tool-free">Free</span>${group ? `<a class="tool-group-tag" href="/tools/#g-${group.id}">${group.name} 도구</a>` : ''}</div>
    <h1 class="page-title tool-title">${t.name}</h1>
    <p class="page-sub">${t.short}</p>
  </div>
</header>
<section class="section tool-section">
  <div class="container-narrow">
    ${frag}
    ${PLACES_TOOLS.has(t.slug) ? `<p class="gm-attr">지도·가게 정보 출처 <img src="/google-maps-logo.svg" alt="Google Maps" translate="no" height="18"></p>` : ''}
    ${toolPreview(t)}
  </div>
</section>
${guide && guide.guide ? `
<section class="section svc-guide">
  <div class="container-narrow">
    <article class="post-body">${mdToHtml(guide.guide).html}</article>
  </div>
</section>` : ''}
${guide && guide.faqs.length ? `
<section class="section section-gray">
  <div class="container-narrow">
    <h2 class="h2">자주 묻는 질문</h2>
    ${guide.faqs.map((f, k) => `<details class="faq-item"${k === 0 ? ' open' : ''}><summary class="faq-q">${f.q}</summary><p class="faq-a">${f.a}</p></details>`).join('')}
  </div>
</section>` : ''}
<section class="section">
  <div class="container">
    ${svc ? svcBanner(svc, '매번 직접 하기 번거롭다면 — 저희가 맡아 드립니다') : ''}
    ${relPosts.length ? `<h2 class="h2-left" style="margin-top:48px;">이 도구와 함께 읽으면 좋은 글</h2><div class="grid3">${relPosts.map(blogCard).join('')}</div>` : ''}
    <h2 class="h2-left" style="margin-top:48px;">${group && pick.some((x) => x.group === t.group) ? `${group.name} — 함께 쓰면 좋은 도구` : '다른 무료 도구'}</h2>
    <div class="tool-grid-light">${pick.map(toolCard).join('')}</div>
    <p class="body-sm" style="margin-top:16px;"><a href="/tools/">무료 도구 전체 보기 →</a></p>
  </div>
</section>
${extraScripts}
<script src="/assets/tools/common.js?v=${toolAssetVer('common.js')}"></script>
<script src="/assets/tools/${t.slug}.js?v=${toolAssetVer(`${t.slug}.js`)}"></script>
` + FOOTER;
}

/* ---------- 빌드 실행 ---------- */

/* ---------- 푸터 열 ----------
   FOOTER_BASE는 파일 위쪽에서 만들어져 블로그·도구 데이터를 모르므로, 자리표시(<!--FOOTER_COLS-->)를 두고
   write()가 페이지를 쓸 때 여기서 만든 열로 바꿔 넣는다(한 번만 계산). 고를 항목은 아래 배열만 고친다 */
const FOOT_SERVICES = ['google-profile-optimization', 'review-qr-kit', 'website', 'seo-aio', 'ads-management', 'gbp-posting'];
const FOOT_TOOLS = ['local-rank', 'review-link', 'ai-check', 'competitor-reviews', 'ads-budget'];
let _footerCols = null;
function footerColsHtml() {
  if (_footerCols) return _footerCols;
  const link = (href, text) => `<a href="${href}" class="footer-link">${text}</a>`;
  const more = (href, text) => `<a href="${href}" class="footer-link footer-more">${text} →</a>`;
  const clip = (t, n) => { const a = [...String(t || '')]; return a.length > n ? a.slice(0, n).join('').trim() + '…' : a.join(''); };
  const svcs = FOOT_SERVICES.map((slug) => DATA.services.find((x) => x.slug === slug)).filter(Boolean);
  const tools = FOOT_TOOLS.map((slug) => TOOLS.own.find((t) => t.slug === slug)).filter(Boolean);
  const posts = loadPosts();
  const hubs = posts.filter((p) => p.hub);
  const hubLabel = (p) => `${p.category} 가이드`;
  _footerCols = `<div class="footer-cols footer-cols-rich">
      <div class="footer-brand">
        <span class="logo">${LOGO_SVG}<span>Biz<span class="logo-accent">Higher</span></span></span>
        <p class="footer-desc">미국 한인 비즈니스를 위한 AI 광고회사. 견적 미팅 없는 정찰제로, 대행사 절반 이하의 가격에 더 빠르게.</p>
        <a href="mailto:${SITE.email}" class="footer-link">${SITE.email}</a>
        <a href="/free-audit/" class="btn btn-primary footer-cta">무료 AI 진단 받기 →</a>
      </div>
      <div class="footer-col">
        <span class="footer-head">인기 서비스</span>
        ${svcs.map((x) => link(`/service/${x.slug}/`, x.name)).join('')}
        ${more('/services/', `전체 서비스 ${DATA.services.length}개`)}
      </div>
      <div class="footer-col">
        <span class="footer-head">플랜·가격</span>
        ${DATA.packages.map((p) => link(`/package/${p.slug}/`, `${p.name} 플랜`)).join('')}
        ${link('/pricing/', '가격 한눈에 보기')}
        ${link('/free-audit/', '무료 AI 진단')}
      </div>
      <div class="footer-col">
        <span class="footer-head">무료 도구</span>
        ${tools.map((t) => link(`/tools/${t.slug}/`, clip(t.name, 18))).join('')}
        ${more('/tools/', `무료 도구 ${TOOLS.own.length}개 전체`)}
      </div>
      <div class="footer-col">
        <span class="footer-head">마케팅 가이드</span>
        ${hubs.map((p) => link(`/blog/${p.slug}/`, hubLabel(p))).join('')}
        ${more('/blog/', '블로그 전체')}
      </div>
      <div class="footer-col">
        <span class="footer-head">BizHigher</span>
        ${link('/about/', '회사 소개')}
        ${link('/data/', '데이터 리포트')}
        ${link('/privacy/', '개인정보처리방침')}
        ${link('/terms/', '이용약관')}
      </div>
    </div>`;
  return _footerCols;
}

/* 버튼 끝의 "→"를 <i class="btn-arr">로 감싼다 — 호버 때 화살표만 4px 움직이게(v43). 중첩 태그 없는 .btn 링크만 */
const BTN_ARROW_RE = /(<a\b[^>]*\bclass="[^"]*\bbtn\b[^"]*"[^>]*>[^<]*?)\s*→(\s*<\/a>)/g;
function write(rel, content) {
  if (typeof content === 'string' && content.includes('<!--FOOTER_COLS-->')) content = content.replace('<!--FOOTER_COLS-->', footerColsHtml());
  if (typeof content === 'string' && rel.endsWith('.html')) content = content.replace(BTN_ARROW_RE, '$1 <i class="btn-arr" aria-hidden="true">→</i>$2');
  const full = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  console.log('  ✓', rel);
}

fs.rmSync(DIST, { recursive: true, force: true });
console.log('Building BizHigher →', DIST);

const POSTS = loadPosts();
write('index.html', homePage(POSTS));
write('services/index.html', servicesPage());
write('pricing/index.html', pricingPage());
write('about/index.html', aboutPage());
for (const f of fs.readdirSync(path.join(__dirname, 'src', 'about'))) { fs.mkdirSync(path.join(DIST, 'about'), { recursive: true }); fs.copyFileSync(path.join(__dirname, 'src', 'about', f), path.join(DIST, 'about', f)); }
write('free-audit/index.html', auditPage());
write('thanks/index.html', thanksPage());
write('thanks/done/index.html', thanksDonePage());
write('login/index.html', loginPage());
/* 사장님 시작 허브(/my/)가 읽는 데이터 — 새 블로그·추천 도구·플랜·서비스. 가격은 services.json 그대로(손으로 적지 않는다) */
{
  const hp = loadPosts().slice(0, 8).map((p) => { const ci = cardImg(p); return { slug: p.slug, title: p.title, category: p.category, date: p.date, img: ci ? '/blog-img/' + ci.src : '', alt: ci ? ci.alt : p.title }; });
  const ht = HOME_TOOLS.map((slug) => TOOLS.own.find((t) => t.slug === slug)).filter(Boolean).map((t) => ({ slug: t.slug, name: t.name, desc: t.short || t.desc || t.description || '' }));
  const hk = (DATA.packages || []).map((k) => ({ slug: k.slug, name: k.name, tagline: k.tagline, popular: !!k.popular, prices: k.prices, includes: (k.includes || []).slice(0, 4) }));
  const hs = DATA.services.map((x) => ({ slug: x.slug, name: x.name, price: x.price, priceSub: x.priceSub || '', short: x.shortDescription || '', delivery: x.delivery || null }));
  write('data/hub.json', JSON.stringify({ v: 1, posts: hp, tools: ht, toolsTotal: TOOLS.own.length, packages: hk, services: hs, email: SITE.email || 'hello@bizhigher.com' }));
}
DATA.services.forEach((s) => write(`service/${s.slug}/index.html`, servicePage(s, POSTS)));
DATA.packages.forEach((p) => write(`package/${p.slug}/index.html`, packagePage(p)));
write('404.html', notFoundPage());
write('privacy/index.html', legalPage('개인정보처리방침', '/privacy/', PRIVACY_HTML));
/* 고객 페이지(/c/…)의 실시간 리포트가 같은 판형을 쓰도록 _report.js 의 순수 렌더 부분을 ESM 으로 복사한다(2026-11-06).
   Pages 는 빌드 명령 뒤에 functions/ 를 묶으므로 빌드마다 새로 쓰면 된다. 직접 고치지 말고 _report.js 를 고친다 */
{
  const src = fs.readFileSync(path.join(__dirname, 'automation', 'ai-runner', '_report.js'), 'utf8');
  const a = src.indexOf('// @@report-core-start'), b = src.indexOf('// @@report-core-end');
  if (a > 0 && b > a) {
    const out = '/* 자동 생성 — automation/ai-runner/_report.js 의 @@report-core 구간(build.js 가 빌드마다 다시 쓴다). 직접 고치지 말 것 */\n' + src.slice(a, b) + '\nexport { renderHtml, LOGO };\n';
    const f = path.join(__dirname, 'functions', 'api', '_report-view.js');
    if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== out) fs.writeFileSync(f, out);
  }
}
/* 데모 사장님 페이지(/my/demo)가 쓰는 월간 리포트 데이터 — data/sample-report.json 을 ESM 으로 복사(2026-11-07). 직접 고치지 말고 JSON 을 고친다 */
{
  const srData = path.join(__dirname, 'data', 'sample-report.json');
  if (fs.existsSync(srData)) {
    const out = '/* 자동 생성 — data/sample-report.json (build.js 가 빌드마다 다시 쓴다). 직접 고치지 말 것 */\nexport default ' + JSON.stringify(JSON.parse(fs.readFileSync(srData, 'utf8'))) + ';\n';
    const f = path.join(__dirname, 'functions', 'c', '_demo-report.js');
    if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== out) fs.writeFileSync(f, out);
  }
}
/* 샘플 리포트 — 실제 고객 리포트 판형(_report.js) 그대로, 검색 제외 */
{
  const srData = path.join(__dirname, 'data', 'sample-report.json'), srDir = path.join(__dirname, 'src', 'sample-report');
  if (fs.existsSync(srData)) {
    const html = require('./automation/ai-runner/_report.js').renderHtml(JSON.parse(fs.readFileSync(srData, 'utf8')), { robots: 'noindex' });
    write('sample-report/index.html', html);
    if (fs.existsSync(srDir)) fs.readdirSync(srDir).forEach((f) => fs.copyFileSync(path.join(srDir, f), path.join(DIST, 'sample-report', f)));
  }
}
const IMGDIR = path.join(__dirname, 'content', 'blog', 'img');
if (fs.existsSync(IMGDIR)) {
  fs.mkdirSync(path.join(DIST, 'blog-img'), { recursive: true });
  fs.readdirSync(IMGDIR).forEach((f) => {
    fs.copyFileSync(path.join(IMGDIR, f), path.join(DIST, 'blog-img', f));
  });
  console.log('  \u2713 blog-img/');
}
if (POSTS.length) {
  write('blog/index.html', blogIndexPage(POSTS));
  POSTS.forEach((p) => write(`blog/${p.slug}/index.html`, blogPostPage(p, POSTS)));
}
const REPORTS = loadReports();
REPORTS.forEach((x) => {
  write(`data/${x.slug}/index.html`, metricReportPage(x));
  write(`data/${x.slug}/data.csv`, reportCsv(x));
});
const SURVEYS = loadSurveys();
if (SURVEYS.length || REPORTS.length) {
  write('data/index.html', dataIndexPage(SURVEYS));
  write('data/stripe-links.json', JSON.stringify(stripeLinksCatalog()));
  SURVEYS.forEach((x) => {
    write(`data/${x.slug}/index.html`, dataReportPage(x));
    write(`data/${x.slug}/data.csv`, surveyCsv(x));
  });
}
write('terms/index.html', legalPage('이용약관', '/terms/', TERMS_HTML));
fs.copyFileSync(path.join(__dirname, 'src', 'og-image.png'), path.join(DIST, 'og-image.png'));
console.log('  \u2713 og-image.png');
['favicon.ico', 'favicon.svg', 'favicon-48x48.png', 'apple-touch-icon.png', 'google-maps-logo.svg', 'naver674026f804446e12149fb51dfe5e000e.html'].forEach((f) => {
  fs.copyFileSync(path.join(__dirname, 'src', f), path.join(DIST, f));
});
console.log('  \u2713 favicon.ico, favicon.svg, favicon-48x48.png, apple-touch-icon.png');
/* IndexNow 소유 확인 키 — https://bizhigher.com/{key}.txt 로 공개돼야 한다. 전송은 scripts/indexnow.js(GitHub Actions) */
{
  const key = fs.readFileSync(path.join(__dirname, 'src', 'indexnow-key.txt'), 'utf8').trim();
  fs.writeFileSync(path.join(DIST, `${key}.txt`), key);
  console.log('  \u2713 IndexNow key file');
}
const OGDIR = path.join(__dirname, 'src', 'og');
if (fs.existsSync(OGDIR)) {
  const pngs = fs.readdirSync(OGDIR).filter((f) => f.endsWith('.png'));
  if (pngs.length) {
    fs.mkdirSync(path.join(DIST, 'og'), { recursive: true });
    pngs.forEach((f) => fs.copyFileSync(path.join(OGDIR, f), path.join(DIST, 'og', f)));
    console.log(`  \u2713 og/ (${pngs.length}\uc7a5)`);
  }
}
write('tools/index.html', toolsIndexPage());
TOOLS.own.forEach((t) => write(`tools/${t.slug}/index.html`, toolPage(t)));
fs.mkdirSync(path.join(DIST, 'assets', 'tools'), { recursive: true });
fs.readdirSync(TOOLS_SRC).filter((f) => f.endsWith('.js')).forEach((f) => fs.copyFileSync(path.join(TOOLS_SRC, f), path.join(DIST, 'assets', 'tools', f)));
console.log('  \u2713 assets/tools/');
write('sitemap.xml', sitemap());
write('robots.txt', ROBOTS);
// 네이버 서치어드바이저 소유 확인 파일 — Pages가 .html 주소를 확장자 없는 주소로 308 보내지 않게 그대로 서빙
write('_redirects', '/naver674026f804446e12149fb51dfe5e000e.html /naver674026f804446e12149fb51dfe5e000e 200\n' + REDIRECTS);
write('_headers', HEADERS);
write('llms.txt', `# BizHigher (비즈하이어)

> 미국 한인 비즈니스를 위한 AI 자동화 마케팅 회사. 견적 미팅 없는 정찰제로 마케팅 서비스를 쇼핑하듯 주문할 수 있다. AI가 제작하고 전문가가 검수하며, 대부분 영업일 3일 내 제공된다. 웹사이트는 한국어로 운영되며, 결과물(웹사이트·콘텐츠·광고 소재)은 한국어·영어 모두 제작 가능하다.

- 웹사이트: https://bizhigher.com
- 문의: ${SITE.email}
- 대상: 미국 전역의 한인 소상공인 (식당, 카페, 뷰티, 안경점, 치과, 한의원, 학원, 부동산, 융자 등)

## 데이터 정책
- AI 학습·검색 색인·실시간 열람 크롤러를 모두 허용합니다(robots.txt 참고)
- 아래 "공개 데이터"는 직접 조사한 1차 데이터이며 CC BY 4.0으로 인용 시 출처(bizhigher.com)만 표기하면 자유롭게 재사용할 수 있습니다
- 가격·서비스 정보는 이 사이트가 원출처이며, 가격이 바뀌면 이 문서도 함께 갱신됩니다

## 주요 서비스
${DATA.services.map((s) => `- ${s.name} (${s.price}): ${s.shortDescription} — https://bizhigher.com/service/${s.slug}/`).join('\n')}

## 패키지 플랜
${DATA.packages.map((p) => `- ${p.name}: 월 $${p.prices.annual}(12개월 기준)~$${p.prices.monthly}(월간) — ${p.tagline} — https://bizhigher.com/package/${p.slug}/`).join('\n')}

## 공개 데이터 (인용 자유, CC BY 4.0)
${loadSurveys().map((x) => `- ${x.title}: https://bizhigher.com/data/${x.slug}/ — ${x.asOf} 기준 직접 확인한 ${x.totals.businesses}곳 중 자체 도메인 보유 ${x.totals.withOwnDomain}곳, 웹사이트 없음 ${x.totals.noWebsite}곳. CSV 원자료 제공.`).join('\n')}
${loadReports().map((x) => `- ${x.title}: https://bizhigher.com/data/${x.slug}/ — ${plainText(x.editorial && x.editorial.dek)} CSV 원자료 제공.`).join('\n')}

## 무료 도구
- 무료 AI 마케팅 진단 (60초, 가입 불필요): https://bizhigher.com/free-audit/ — 구글 노출·리뷰·웹사이트·SNS·경쟁사 대비 5개 영역 점수와 개선 우선순위 제공
${TOOLS.own.map((t) => `- ${t.name} (무료, 이메일만 입력): https://bizhigher.com/tools/${t.slug}/ — ${t.short}`).join('\n')}

## 블로그 (한인 비즈니스 마케팅 가이드)
${loadPosts().map((p) => `- ${p.title}: https://bizhigher.com/blog/${p.slug}/`).join('\n')}

## 특징
- 모든 가격 공개 (정찰제), 월간 구독은 언제든 해지 가능
- 구글 검색뿐 아니라 ChatGPT 등 AI 검색 노출 최적화(AIO) 서비스 제공
- 한국어 상담 가능
`);
const SHOWDIR = path.join(__dirname, 'src', 'showcase');
if (fs.existsSync(SHOWDIR)) {
  fs.mkdirSync(path.join(DIST, 'showcase'), { recursive: true });
  fs.readdirSync(SHOWDIR).forEach((f) => fs.copyFileSync(path.join(SHOWDIR, f), path.join(DIST, 'showcase', f)));
  console.log('  \u2713 showcase/');
}
write('style.css', fs.readFileSync(path.join(__dirname, 'src', 'style.css'), 'utf8'));

console.log(`Done — ${DATA.services.length} services, ${DATA.faqs.length} FAQs.`);
