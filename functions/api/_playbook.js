/**
 * 서비스 플레이북 — 상품별 작업 단계와 "지금 얼마나 자동화되는가"의 단일 소스.
 * 관리자 페이지의 작업 파이프라인(job_tasks)과 플레이북 탭, docs/automation-map-ko.md 가 이 파일에서 나온다.
 *
 * 단계 필드
 *   k      단계 키 (서비스 slug + 순번)
 *   t      제목
 *   ph     단계: onboarding(고객 입력·접근 권한) · setup(셋업 1회) · monthly · weekly · daily
 *   who    지금 누가 하나 — auto: 끝까지 자동 / ai: AI 생성 → David 검수 / david: David 손 / customer: 고객 대기 / blocked: 현재 막힘
 *   min    1회당 David 실투입(분). ai 는 검수 시간, david 는 작업 시간
 *   verify true 면 David 검증 필수(고객에게 나가기 전)
 *   block  막힌 이유 / 병목 설명
 *   next   무엇이 되면 자동화되나
 *
 * 레벨 정의는 CLAUDE.md §12·§15 와 같다: 고객 자동 발송 금지, 낮은 별점 자동 답글 금지, 브라우저 자동화·CAPTCHA 우회 금지.
 */

export const WHO = {
  auto: { label: '자동', icon: '🟢', desc: '사람 손 없이 끝까지 돈다' },
  ai: { label: 'AI+검수', icon: '🟡', desc: 'AI가 만들고 David가 보고 승인' },
  david: { label: 'David 수동', icon: '🔵', desc: '지금은 David가 직접 한다' },
  customer: { label: '고객 대기', icon: '🟠', desc: '고객이 주거나 승인해야 진행' },
  blocked: { label: '막힘', icon: '🔴', desc: '외부 승인·API·결정이 필요해 멈춰 있다' },
};
export const PHASES = [
  ['onboarding', '온보딩 — 고객 입력·접근 권한'],
  ['setup', '셋업 — 첫 1~2개월'],
  ['monthly', '월간 운영'],
  ['weekly', '주간 운영'],
  ['daily', '일간 운영'],
];

const S = (k, t, ph, who, min, extra = {}) => ({ k, t, ph, who, min, verify: !!extra.verify, block: extra.block || '', next: extra.next || '' });

/* ---------- 공통 온보딩 (모든 유료 주문) ---------- */
export const COMMON_ONBOARDING = [
  S('ob-1', 'Stripe 결제 → 주문·작업 자동 생성 + 이메일 알림', 'onboarding', 'auto', 0),
  S('ob-2', '질문지 제출 → 작업에 자동 연결, 마감일 계산', 'onboarding', 'customer', 0, { block: '고객이 질문지를 안 쓰면 여기서 멈춘다. 3일 무응답 시 리마인더 초안 자동 생성 예정' }),
  S('ob-3', '고객 프로필(customer_profiles) 생성·갱신 — NAP·업종·경쟁사·키워드·브랜드 톤', 'onboarding', 'ai', 5, { verify: true }),
  S('ob-4', '고객 자료 수령 — 로고·매장 사진 10장+·메뉴/가격표·브랜드 색', 'onboarding', 'customer', 5, { block: '사진이 없으면 소재·게시물·웹사이트 품질이 급락. 가장 흔한 지연 원인', next: '/portal/{token} 업로드 페이지 + 자동 리마인더' }),
  S('ob-5', '킥오프 안내 메일 — 180일 일정·필요 권한 목록·승인 방식(월 1회, 무응답 시 승인 간주)', 'onboarding', 'ai', 5, { verify: true, block: 'Gmail 초안까지만, 발송은 David(§12)' }),
];

/* ---------- 서비스별 ---------- */
export const PLAYBOOK = {
  'google-profile-optimization': {
    name: '구글 프로필 최적화', steps: [
      S('gpo-2', '경쟁사 3곳 갭 분석 — 카테고리·속성·리뷰 속도(90일)·게시물 활동 (Places API)', 'setup', 'auto', 0, { block: '루틴이 places.js로 평점·리뷰 수·최근 리뷰 날짜·카테고리·웹사이트 유무를 뽑는다. 속성 상세·게시물 활동은 API에 없어 수동 보강 10분' }),
      S('gpo-3', '콘텐츠 팩 — 카테고리 교정안·설명 750자(한/영)·서비스 20개·자주 묻는 질문 10개의 답(설명·서비스·속성에 녹임, 구글 Q&A 는 2025-12 부터 사라지고 Ask Maps 가 프로필·리뷰·웹사이트로 답한다)·첫 게시물 4건', 'setup', 'ai', 20, { verify: true }),
      S('gpo-1', 'GBP 관리자 초대 — 사장님이 hello@bizhigher.com 을 관리자로 추가', 'onboarding', 'customer', 5, { block: '소유자만 초대 가능. 안내문 automation/gbp/docs/owner-invite-ko.md' }),
      S('gpo-4', 'Before 스크린샷 → 프로필에 적용 → After 스크린샷', 'setup', 'david', 30, { block: 'GBP API 승인 전엔 손으로 입력', next: 'GBP API 승인(재신청: BestLoanUSA 재인증 후 david@ 또는 BizHigher 프로필 60일) → 설명·서비스·속성 자동 반영' }),
      S('gpo-5', 'Before/After 리포트 PDF + 4주 후 성과 리포트 리마인더', 'setup', 'ai', 5, { verify: true }),
    ],
  },
  'review-qr-kit': {
    name: '리뷰 QR 키트', steps: [
      S('qr-1', 'place_id 확인 → 리뷰 링크 생성 → QR 생성·스캔 테스트', 'setup', 'auto', 0),
      S('qr-2', '리뷰 QR 시안 3종 — A 사진 콜라주 · B 네이비·골드 세리프 · C 미니멀+도형 (creative.js print --preview) → 고객이 하나 고른다', 'setup', 'auto', 2, { verify: true, block: '루틴이 질문지 place_id·상호·사진·브랜드 색으로 룩 3종 시안(텐트+포스터)을 만들어 선택지(options)와 함께 올린다. David 는 문구·QR 확인 후 승인 → "고객에게 묶음 보내기" → 고객이 고객 페이지에서 선택(7일 무응답이면 사이트 스타일로 자동)' }),
      S('qr-2b', '고객이 시안을 고른다 — 고객 페이지 [이 디자인으로 진행] (무응답 7일 → 사이트 스타일로 자동 선택)', 'setup', 'customer', 0),
      S('qr-3', '선택한 룩으로 전체 키트 제작 — 테이블텐트·포스터·카운터 카드·스티커·모바일 PNG 300dpi + 인쇄용 PDF(재단선·접는 선) + 인쇄 가이드 → 고객 전달', 'setup', 'auto', 2, { verify: true, block: '루틴이 qr-2b 의 "[고객 선택]"을 읽어 creative.js print --look 으로 만든다(비용 0). David 는 QR 스캔 1회·오탈자 확인' }),
    ],
  },
  'local-listing-setup': {
    name: '로컬 등록 셋업', steps: [
      S('lls-1', '디렉토리 마스터 목록(등록 URL·인증 방식·자동화 가능 여부) 확정', 'setup', 'auto', 0, { block: 'docs/listings-master-30-ko.md(2026-10-21) 기준. 업종별 추가 디렉토리는 루틴이 보강해 lls-3 NAP 문서에 붙인다' }),
      S('lls-2', '고객 전용 인증 이메일 지정 — {slug}-listings@bizhigher.com (bizhigher.com catch-all 이 David 메일로 전달 — 따로 만들 것 없음, 2026-11-03)', 'setup', 'auto', 0),
      S('lls-3', 'NAP 표준 문서·설명문·카테고리·사진 세트 준비', 'setup', 'ai', 5, { verify: true }),
      S('lls-4', 'Bing Places — GBP 가져오기', 'setup', 'david', 10),
      S('lls-5', 'Apple Business Connect — 등록·인증', 'setup', 'david', 20, { block: '인증 까다로움, 온보딩 초반에 시작' }),
      S('lls-6', '핵심 30곳 등록 — David + Claude in Chrome 보조 입력(곳당 약 5분, 전화·엽서 인증은 고객과 10분 통화로 몰아서) · 나머지는 일회성 시티에이션 빌더 발주(lls-3 의 발주 CSV, 곳당 $2~3 영구)', 'setup', 'david', 165, { block: '추정치 — 실측 1~2곳 필요(§19-11). 브라우저 자동화·CAPTCHA 우회 금지, 사람이 화면을 보는 보조 입력만(§15)', next: '2026-10-15 결정 ④ 반영(2026-11-03): 120곳 전수 수작업 600분 → 핵심 30곳 보조 입력 + 빌더 발주' }),
      S('lls-7', '등록 완료 리포트(링크 목록) → Drive → Gmail 초안', 'setup', 'auto', 3, { verify: true }),
    ],
  },
  'analytics-setup': {
    name: '판매 추적·애널리틱스 셋업', steps: [
      S('an-2', 'GA4 속성·전환 이벤트(전화·예약·문의·길찾기) 설계 + 질문지의 구글 계정 선택에 따라 셋업 계획(고객 계정 10분 통화 / BizHigher 계정 / 기존 초대) — docs/analytics-setup-ko.md', 'setup', 'ai', 10, { verify: true }),
      S('an-1', '웹사이트 관리자 접근(WordPress/Wix/Squarespace 등) 또는 BizHigher 제작 사이트 확인', 'onboarding', 'customer', 0, { block: '외부 사이트면 로그인·플러그인 권한 필요' }),
      S('an-3', 'GA4 속성 생성(고객 계정 또는 BizHigher 계정, Claude in Chrome 보조) + 태그 설치 — BizHigher 제작 사이트면 스펙 analytics.ga4 패치로 자동(전환 이벤트 4종 포함), 외부 사이트면 수동 + 서비스 계정 뷰어 추가', 'setup', 'david', 30, { next: 'GTM 템플릿화(§19-6) → 외부 사이트도 스니펫 1개로' }),
      S('an-4', 'Search Console 속성 추가·검증(BizHigher 사이트는 스펙 analytics.gsc_verification 메타 태그로) + 서비스 계정 사용자 추가 + 전환 테스트', 'setup', 'david', 15, { next: 'Site Verification API 로 검증 자동화' }),
    ],
  },
  'ads-setup': {
    name: '광고 셋업', steps: [
      S('ads-2', '캠페인 설계안 + Google Ads Editor 가져오기 CSV(캠페인·광고그룹·키워드·제외어·RSA 광고) + Meta 캠페인 설정표 + 자동 규칙 표(docs/ad-rules-ko.md 12개 중 업종에 맞는 것, 고객 예산으로 환산)', 'setup', 'ai', 15, { verify: true, block: '설계 전에 같은 업종 학습 메모(runner.js learnings --industry)를 읽는다 — 먹힌 키워드·훅·CPA 범위' }),
      S('ads-1', 'BizHigher MCC 아래 고객 Google Ads 계정 생성 + 고객 카드 등록(결제 프로필은 고객 명의) · Meta는 Business Manager 파트너 권한', 'onboarding', 'customer', 10, { block: '결정(2026-10-15): MCC 방식. 광고비는 고객 카드로 직접 결제(상품 정책). Meta는 비즈니스 인증 선행' }),
      S('ads-3', 'Google Ads — Ads Editor 로 CSV 가져오기 → 검토 → 게시 + 전환 연결 + 자동 규칙 세트 심기(BH-01~11, docs/ad-rules-ko.md)', 'setup', 'david', 35, { block: 'CSV 가져오기 15분 + 전환 연결 10분 + 규칙 8개 10분. 구축을 손으로 하면 90분', next: 'Google Ads API 개발자 토큰(기본 액세스) + MCC → 일시정지 상태로 자동 생성, 알림 규칙은 ads.js propose 로' }),
      S('ads-4', 'Meta — 설정표대로 캠페인 복제·픽셀 연결 + 자동화된 규칙 세트 심기(docs/ad-rules-ko.md 메타 항목 6개)', 'setup', 'david', 50, { block: 'Meta 마케팅 API는 앱 심사 6~8주(§15) → 당분간 수동. 설정표·카피·소재는 ads-2·ac-3 산출물 재사용. 규칙은 Ads Manager 자동화된 규칙(계정당 250개)', next: 'Meta 앱 심사 통과' }),
      S('ads-5', '전환 테스트 완료 리포트 + 업종 학습 메모 1줄(runner.js learn)', 'setup', 'ai', 5, { verify: true }),
    ],
  },
  'local-landing-pack': {
    name: '지역 랜딩페이지 5개', steps: [
      S('llp-1', '도시 목록 제안 — 가게 위치·질문지 기준 5곳(기존 페이지 제외), David 확인. 고객 수정은 킥오프 답장·고객 페이지로 (2026-11-03: 고객 승인 대기가 지역 페이지 전체를 막아 AI 제안으로 바꿈)', 'setup', 'ai', 5, { verify: true }),
      S('llp-2', '도시별 페이지 작성 — 타이틀·메타·H1·지역 컨텍스트(실제 랜드마크 확인)·FAQ 3개+스키마·내부 링크 맵', 'setup', 'ai', 20, { verify: true, block: '도시 간 중복률 검사(doorway 방지)는 자동' }),
      S('llp-3', '적용 — BizHigher 제작 사이트면 sites.js areas(중복 검사 → 스펙 areas 패치) → 다음 배포에 areas/{도시}/ 페이지·홈 지역 칩·푸터 링크·사이트맵 자동, 외부 사이트면 HTML 전달', 'setup', 'auto', 0, { block: '외부 사이트는 고객이 올려야 함 → 고객 대기' }),
      S('llp-4', '자동 QA(qa.js: 360/768/1280 스크린샷·속도·링크·폼) + 사이트맵 갱신 + 구글 등록 가이드', 'setup', 'auto', 5, { verify: true }),
    ],
  },
  'website': {
    name: '웹사이트 제작', steps: [
      S('web-1', '웹사이트 질문지(도메인·참고 사이트·페이지·기능) + 사진·로고', 'onboarding', 'customer', 0, { block: '월 분납 플랜은 2회차 납부 후 착수(§4)' }),
      S('web-2', '사이트 생성 — 질문지·사진·Places 공개 정보로 스펙 JSON 작성(sites.js spec) → 빌드·배포(sites.js build/deploy) → 임시 주소 {slug}.sites.bizhigher.com 검증 + 스타일 시안 3종(sites.js styles → 고객이 고른다)', 'setup', 'ai', 15, { verify: true, block: '맞춤형(예약·주문)은 외부 툴 연동이 수동' }),
      S('web-2b', '고객이 사이트 스타일을 고른다 — 고객 페이지에서 시안 3종(지금 스타일 + 어울리는 2종, sites.js styles) 중 [이 디자인으로 진행]. 고르면 스펙 theme.style 이 바로 바뀌고 다음 루틴 실행에 재배포 (무응답 7일 → 지금 스타일)', 'setup', 'customer', 0),
      S('web-4', '자동 QA 리포트(qa.js: 360/768/1280 스크린샷·속도·링크·폼) → David 검토 → 수정 1회 반영 → 인도', 'setup', 'ai', 10, { verify: true, block: '리포트의 "수정할 것"이 비면 인도. 수정은 cp-2 경로' }),
      S('web-3', '도메인 연결 — 고객이 CNAME → bizhigher-sites.pages.dev 로 바꾸면 관리자 "웹사이트 → 연결"(색인 허용). 안내문은 web-2 결과물에', 'setup', 'customer', 15, { block: '고객이 DNS를 못 만지면 David가 원격 안내 30분' }),
    ],
  },
  'gbp-posting': {
    name: '포스팅 관리 3채널 (주 2회)', steps: [
      S('post-2', '월간 캘린더 8건 초안 — 주제·캡션 한/영·CTA·사진 촬영 가이드', 'monthly', 'ai', 15, { verify: true }),
      S('post-3', '고객 캘린더 승인 (월 1회, 기한 내 무응답 시 승인 간주 — 2026-10-15 확정)', 'monthly', 'customer', 0, { block: '약관 문구 작성 필요(§19-12)', next: '/portal 승인 페이지 + 무응답 자동 승인' }),
      S('post-4', '이미지 제작 — 고객 사진 + 템플릿 조판 (한글 텍스트는 PIL 오버레이)', 'weekly', 'auto', 0, { block: '루틴이 fal.ai 배경 + 한글 조판(creative.js)으로 제작, 검증 큐에서 확인. 고객 사진 있으면 그걸 배경으로 — 없으면 생성 이미지라 품질 편차' }),
      S('post-1', 'IG·FB 페이지 접근 — Meta Business Suite 파트너 권한 또는 예약 툴 연결', 'onboarding', 'customer', 10, { block: 'Meta API 없이도 Business Suite 예약 발행은 가능. 고객이 파트너 추가해야 함' }),
      S('post-5', 'GBP 게시 — 주 2회', 'weekly', 'david', 10, { block: 'GBP API 신청 거절(2026-10-07). 지금은 앱에서 붙여넣기 또는 Publer류 예약 툴($10~30/월)', next: 'GBP API 재신청 통과 → 완전 자동' }),
      S('post-6', 'IG·FB 게시 — 주 2회', 'weekly', 'david', 10, { block: 'Meta API 앱 심사 전 → Business Suite 예약 발행 수동', next: '예약 툴 도입 시 GBP와 함께 한 번에 예약' }),
      S('post-7', '월간 게시·조회 리포트', 'monthly', 'david', 10, { block: 'GBP 인사이트는 API 없이 화면 캡처', next: 'GBP API' }),
    ],
  },
  'review-reply': {
    name: '리뷰 답글 관리', steps: [
      S('rr-1', '미답글 백로그 일괄 처리 + 답글 톤 확인', 'setup', 'ai', 15, { verify: true }),
      S('rr-2', '새 리뷰 감지 — 코드가 매일 Places 공개 리뷰(최대 5개)를 읽어 새 리뷰마다 "답글 ★n" 단계(rr-live)를 자동 생성. 이 단계는 확인만 하고 완료', 'daily', 'auto', 0, { next: 'GBP API 승인 → 전체 리뷰·자동 게시' }),
      S('rr-3', '분류 — 별 4~5 일반 = AUTO / 별 1~3 또는 환불·위생·법적·직원 언급 = HUMAN (코드: rr-live 제목에 "⚠ 사람 승인 필요")', 'daily', 'auto', 0),
      S('rr-4', '답글 초안 — rr-live 단계마다 AI가 리뷰어 언어로 2~4문장 (대가·보상 약속 금지, HIPAA 표현 금지). 이 단계는 확인만 하고 완료', 'daily', 'auto', 0),
      S('rr-5', 'HUMAN 등급 승인 — rr-live 검증 큐에서 24시간 내', 'daily', 'david', 3, { verify: true }),
      S('rr-6', '게시 — rr-live 검증 큐에서 답글을 GBP에 붙여넣고 "승인"(= 게시했음). 리뷰당 2분', 'daily', 'david', 2, { next: 'GBP API → AUTO 등급은 승인 없이 자동 게시, HUMAN은 승인 후 자동 게시' }),
      S('rr-7', '월간 리뷰 요약 리포트', 'monthly', 'ai', 5, { verify: true }),
    ],
  },
  'ad-creative-pack': {
    name: '광고 소재 (Premium 20장/월)', steps: [
      S('ac-1', '크리에이티브 브리프 — 컨셉 3방향, 시즌·프로모션 반영(월 1회)', 'monthly', 'ai', 5, { verify: true }),
      S('ac-2', '카피 — 헤드라인 5·본문 2·CTA 한/영, 광고 정책 검사', 'monthly', 'auto', 0),
      S('ac-3', '이미지 — 매장 실사진 합성(배경 제거) 또는 생성, 1:1·9:16·1.91:1 규격, 수량 30~50% 여유', 'monthly', 'auto', 0, { block: '루틴이 fal.ai(FAL_KEY) 배경 생성 + 한글 조판으로 3규격 제작, 검증 큐에서 확인. 매장 실사진 합성은 David 세션' }),
      S('ac-4', '자동 선별 — creative.js precheck 로 ac-3 세트 점수화(글자 면적·대비·9:16 안전 영역·노출) → 상위 3세트를 ac-5 선택지로 (David 큐레이션 대체, 2026-11-03)', 'monthly', 'auto', 0),
      S('ac-5', '세트별 소재 묶음 + 카피 문서 + 업로드 가이드 → David 가 세트 3개를 한 번 보고 승인 → 고객이 세트를 고른다(선택지 = ac-3 세트 3개, 고객 페이지) · 사전 점검 점수로 기본 선택', 'monthly', 'auto', 3, { verify: true, block: '루틴이 creative.js precheck(글자 면적·대비·안전 영역·노출)로 세트 3개를 점수화해 1위를 기본 선택으로 options 에 붙여 올린다. 고객이 고르면 deliverables.choice 에 기록 — David 가 ads-3 구축 때 그 세트를 쓴다' }),
    ],
  },
  'local-listing-care': {
    name: '로컬 등록 관리 (+5곳/월)', steps: [
      S('llc-1', '신규 디렉토리 5곳 등록', 'monthly', 'david', 60, { block: 'local-listing-setup 과 같은 병목(인증·CAPTCHA)' }),
      S('llc-2', '정보 변경 시 전체 디렉토리 일괄 반영 · 분기 점검(깨진 링크)', 'monthly', 'david', 20, { next: '등록 목록 DB + 링크 상태 크롤링 자동' }),
    ],
  },
  'care-plan': {
    name: '웹사이트 케어', steps: [
      S('cp-1', '콘텐츠 수정 월 2회 — 고객 요청 접수', 'monthly', 'customer', 0),
      S('cp-2', '수정 반영·배포 — BizHigher 제작 사이트면 자동 빌드', 'monthly', 'ai', 10, { verify: true, block: '외부 사이트면 수동' }),
      S('cp-3', '백업·장애 모니터링·속도·보안 업데이트', 'monthly', 'auto', 0, { block: 'Cloudflare Pages 기본 제공. 외부 호스팅은 범위 밖' }),
    ],
  },
  'gbp-care': {
    name: '구글 프로필 월간 관리', steps: [
      S('gc-1', '프로필 변경 감시(주간) — places.js watch: 고객이 확인한 상호·전화·웹사이트·주소·카테고리·영업시간과 지금 구글에 보이는 값 비교. 같으면 바로 완료, 다르면 검증 큐(⚠ 변경 감지)', 'weekly', 'auto', 0, { block: '구글 자동 수정·남의 수정 제안이 프로필을 바꾸는 일이 흔하다. 기준값은 gpo-4 적용 뒤 places.js lookup 결과(고객 자신의 정보)' }),
      S('gc-2', '이번 달 프로필 관리안 — 올릴 사진 5장(creative.js photos 로 선별·보정, 외관·내부·제품·팀 골고루) · 다음 달 공휴일 특별 영업시간 확인 질문 · 새 서비스·메뉴·속성 · Ask Maps 대비(리뷰·문의에 자주 나온 질문의 답이 프로필·웹사이트에 있는지)', 'monthly', 'ai', 5, { verify: true, block: '고객은 고객 페이지 답변 칸으로 영업시간 질문에 답한다' }),
      S('gc-3', '경쟁사 스팸 점검 — places.js spam(주인 키워드 1~2개): 상호 키워드 나열·괄호 키워드·홍보 문구·같은 호수 중복. 지난달에 없던 후보만', 'monthly', 'ai', 3, { verify: true, block: '규칙으로 고른 후보일 뿐 — 실제 간판 상호면 스팸이 아니다' }),
      S('gc-4', 'GBP 반영 — 사진 업로드·특별 영업시간·서비스·속성 + 확인한 스팸은 수정 제안 또는 Business Redressal Complaint Form 신고', 'monthly', 'david', 15, { block: 'GBP API 거절(2026-10-07) → 손으로', next: 'GBP API 승인 → 사진·영업시간·서비스 자동 반영, 신고만 손으로' }),
    ],
  },
  'monthly-report': {
    name: '월간 성과 리포트', steps: [
      S('mr-1', '데이터 수집 — 우리 비콘 통계(sites.js stats, 항상) + GA4·GSC(analytics.js both, 서비스 계정이 뷰어로 추가된 경우)', 'monthly', 'auto', 0, { block: '서비스 계정 미추가면 GA4·GSC 칸은 리포트의 담당자 확인 칸으로' }),
      S('mr-6', '지도 순위 그리드 — places.js grid(주인 키워드 2~3개, 반경 2마일 7×7, 지난달 JSON 을 --prev 로) → 평균 순위·3위 안 지점·전월 대비를 mr-4 리포트 첫 장에. 근사치 문구 필수', 'monthly', 'auto', 0, { block: '지점 검색은 Places IDs Only(구글 기준 무료). 키워드는 seo.keywords → 없으면 ob-3 프로필 키워드' }),
      S('mr-2', '데이터 수집 — GBP 인사이트(조회·전화·길찾기)·리뷰', 'monthly', 'david', 10, { block: 'GBP API 거절 → 화면 캡처', next: 'GBP API' }),
      S('mr-3', '데이터 수집 — 광고 성과(구글·메타)', 'monthly', 'david', 10, { next: 'Google Ads API 토큰 / Meta 앱 심사' }),
      S('mr-4', '리포트 PDF 생성 — 숫자·전월 대비·다음 달 제안', 'monthly', 'ai', 10, { verify: true }),
      S('mr-5', '고객에게 묶음 보내기 — 월간 리포트(관리자 "고객에게 묶음 보내기" 1번, §12-3)', 'monthly', 'david', 2),
    ],
  },
  'seo-aio': {
    // 2026-11-04 David 결정: bizhigher.com 자체 SEO 루프(키워드 지도·검색 데이터로 기존 페이지 개선·색인 확인·자동 점검)를 고객 SEO 에도 넣는다
    name: 'SEO/AIO 관리 (Premium 블로그 4편)', steps: [
      S('seo-11', '키워드 지도 — 페이지마다 주인 키워드 1개(서비스·지역·블로그), 겹치면 합치거나 각도를 나눈다 → 사이트 스펙 seo.keywords 에 저장. 새 주제·지역 페이지는 지도에 없는 키워드만', 'setup', 'ai', 10, { verify: true }),
      S('seo-3', '월 주제 캘린더 초안(키워드 리서치·키워드 지도에 없는 것만) — 고객 페이지에 [이대로 진행]/[수정 요청]', 'monthly', 'ai', 10, { verify: true }),
      S('seo-3b', '고객 캘린더 승인 (고객 페이지, 7일 무응답 승인 간주)', 'monthly', 'customer', 0),
      S('seo-4', '블로그 4편 집필 — 1,200~1,800자·메타·FAQ 스키마·대표 이미지 (규제 업종 표현 검사)', 'monthly', 'ai', 30, { verify: true }),
      S('seo-5', '발행 — 발행 전 자동 SEO 점검(sites.js seocheck) 막는 위반 0 확인 → BizHigher 제작 사이트는 자동, 외부 사이트는 docx+html 전달', 'monthly', 'auto', 0, { block: '외부 사이트(WordPress 등)는 고객 또는 David가 올림' }),
      S('seo-1', 'Search Console·GA4 접근 — 고객 계정이면 hello@bizhigher.com 과 서비스 계정 초대, 없으면 an-3·an-4 로 만든다 (docs/analytics-setup-ko.md)', 'onboarding', 'customer', 5),
      S('seo-2', '온보딩 분석 — 2페이지 키워드(11~20위·100임프레션+) 전수 발굴·교정 문구', 'setup', 'ai', 20, { verify: true, next: 'GSC API로 데이터 수집 자동' }),
      S('seo-10', '색인 확인(주간) — 사이트맵 URL 을 Search Console URL 검사 API 로(analytics.js index) → 색인 안 된 페이지·사유. 2주 넘게 안 되면 seo-9 개선 대상', 'weekly', 'auto', 0),
      S('seo-9', '검색 데이터로 기존 페이지 개선(월간) — GSC 지난 28일 노출 많고 순위 4~20·CTR 낮음·하락 페이지 3~5개의 제목·설명·H1·FAQ·본문 보강 → David 승인 → sites.js patch(외부 사이트는 수정안 전달)', 'monthly', 'ai', 10, { verify: true }),
      S('seo-6', '자동 SEO 점검(월간·발행 때마다) — sites.js seocheck: 제목·설명 누락·중복·길이, H1 1개, canonical·noindex, 사이트맵, 스키마, 고아 페이지, 얇은 글, 키워드 지도 겹침', 'monthly', 'auto', 0),
      S('seo-8', '분기별 지역 랜딩페이지 1개 추가 — BizHigher 사이트면 sites.js areas 로 기존 areas 에 1곳 추가(키워드 지도에 없는 도시만)', 'monthly', 'ai', 10, { verify: true }),
      S('seo-7', 'AI 추천율 측정 — 고정 질문 30개(가게 이름 없이)를 매달 같은 AI 엔진에 묻고 답에 우리 가게가 나온 비율·기준선 대비·대신 추천된 가게·못 나온 질문을 낸다(aivis.js set → run → show). 첫 달은 세트 고정 + 기준선', 'monthly', 'auto', 0, { block: '엔진은 서버에 키가 있는 것만(기본 Claude 웹 검색). ChatGPT·Perplexity·Gemini 는 키를 넣으면 같이 돈다', next: 'OPENAI_API_KEY·PERPLEXITY_API_KEY·GEMINI_API_KEY' }),
    ],
  },
  'shortform-video': {
    name: '숏폼 영상 (Premium 4편/월)', steps: [
      S('sv-1', '월초 기획안 4편 — 스토리 포맷을 편마다 골라(studio.js formats) 내레이션 대본까지 쓴다(studio.js brief, docs/shortform-playbook-ko.md §6) — 고객 페이지에 [이대로 진행]/[수정 요청]', 'monthly', 'ai', 10, { verify: true }),
      S('sv-1b', '고객 기획안 승인 (고객 페이지, 7일 무응답 승인 간주)', 'monthly', 'customer', 0),
      S('sv-2', '영상 생성 — 승인된 대본 그대로 내레이션·음악·효과음을 만들고 말 길이에 맞춰 컷을 편집한 20~35초 완성본(studio.js build, 릴스·틱톡·쇼츠 9:16) — David 는 검증 큐에서 내레이션 발음(귀로)·자막 오탈자·사진이 말과 맞는지를 본다. Studio 가 안 되면 템플릿 영상(creative.js promo)', 'monthly', 'auto', 5, { verify: true, block: '루틴이 fal.ai 이미지→영상(Kling 2.1, 편당 약 $0.25~0.5)으로 클립을 만들고(creative.js video) 기획안 자막·로고·CTA 를 Playwright+ffmpeg 로 얹는다(creative.js caption). 사이트 스펙이 있는 고객은 creative.js promo 로 훅→서비스→왜 우리→엔드카드 20초 완성본도 렌더(비용 0). 음악은 고객이 준 mp3 가 있을 때만', next: '메뉴 리빌·비포/애프터 템플릿, 배경음악 라이브러리(저작권 프리) 자동 선택' }),
      S('sv-2b', '고객이 먼저 올릴 영상을 고른다 — 고객 페이지에서 완성본을 재생해 보고 [이 영상으로 진행] (무응답 7일 → 추천 표시된 것). 선택은 sv-3·sv-4 메모에 "[고객 선택]"으로', 'monthly', 'customer', 0),
      S('sv-3', '확인 완료 — 영상은 sv-2 검증 큐에서 David 가 이미 봤고 고객이 골랐다(중복 확인 제거, 2026-11-03). 재편집은 sv-2 수정 요청으로', 'monthly', 'auto', 0),
      S('sv-4', '게시 — 릴스·틱톡·쇼츠', 'monthly', 'david', 20, { block: '세 플랫폼 모두 앱 심사 없이는 API 게시 불가', next: '예약 툴(Publer·Later류)로 한 번에 예약' }),
    ],
  },
  'ads-management': {
    name: '광고 운영 2채널', steps: [
      S('am-1', '캠페인 구축 (광고 셋업 선행)', 'setup', 'david', 60, { next: 'Google Ads API' }),
      S('am-2', '주간 최적화 — 자동 규칙 알림 확인·제안 승인 + 입찰·소재 교체 (구글)', 'weekly', 'david', 30, { block: '안전장치·CTR 급락·예산 이동은 플랫폼 자동 규칙(docs/ad-rules-ko.md)이 처리, David 는 알림 규칙(제외 키워드·품질점수)만 판단. Google Ads API 토큰 전', next: '기본 액세스 토큰 → ads.js report/propose/apply: 제안을 검증 큐로, 승인 시 API 적용(5분)' }),
      S('am-3', '주간 최적화 — 메타', 'weekly', 'david', 30, { block: 'Meta API 앱 심사 전', next: 'Meta 앱 심사' }),
      S('am-5', '월간 성과 리포트 + 개선 제안 + 업종 학습 메모 1줄(runner.js learn)', 'monthly', 'ai', 15, { verify: true }),
      S('am-4', '광고비 티어 상한 모니터링 (2개월 연속 초과 시 상위 티어 7일 전 안내)', 'monthly', 'david', 5, { next: 'API 연결 후 자동' }),
    ],
  },
};

/* ---------- 패키지 → 서비스 구성 ---------- */
const PKG = {
  'local-starter': { monthly: ['gbp-posting', 'gbp-care', 'review-reply', 'ad-creative-pack', 'local-listing-care', 'care-plan', 'monthly-report'] },
  'local-growth': { monthly: ['gbp-posting', 'gbp-care', 'review-reply', 'ad-creative-pack', 'local-listing-care', 'care-plan', 'monthly-report', 'seo-aio', 'shortform-video'] },
  'local-premium': { monthly: ['gbp-posting', 'gbp-care', 'review-reply', 'ad-creative-pack', 'local-listing-care', 'care-plan', 'monthly-report', 'seo-aio', 'shortform-video', 'ads-management'] },
};
// 셋업 선물 (data/services.json setupGifts 와 같은 구성) — six: 6개월 이상, annual: 12개월(선결제·분납)에 추가
const GIFTS = {
  'local-starter': { six: ['google-profile-optimization', 'review-qr-kit', 'local-listing-setup'], annual: ['local-landing-pack', 'website'] },
  'local-growth': { six: ['google-profile-optimization', 'review-qr-kit', 'local-listing-setup', 'analytics-setup'], annual: ['local-landing-pack', 'website'] },
  'local-premium': { six: ['google-profile-optimization', 'review-qr-kit', 'local-listing-setup', 'analytics-setup', 'ads-setup'], annual: ['local-landing-pack', 'website'] },
};

/** slug(서비스 또는 패키지-기간) → 적용할 서비스 slug 목록 */
/* 승인·완료 시 "결과물 · 발송" 목록(고객 전달)에 올라가는 단계 — 나머지는 내부 작업물이라 올리지 않는다 (2026-10-21: 매 단계마다 초안 메일이 가던 문제) */
// llp-4·web-4(자동 QA)는 내부 점검표라 고객에게 보내지 않는다 — 2026-11-03 데모에서 Lighthouse 점수·템플릿 결함 목록이 고객 페이지에 그대로 갔다. 사이트는 고객 페이지 '내 웹사이트' 카드로 본다
export const DELIVER_KEYS = new Set(['sv-1', 'ob-5', 'gpo-5', 'qr-2', 'qr-3', 'lls-7', 'ads-5', 'post-2', 'post-7', 'rr-7', 'ac-5', 'cp-2', 'mr-4', 'gc-2', 'seo-3', 'seo-4', 'seo-8', 'sv-2', 'am-5', 'llc-2']);

/* 고객 승인이 필요한 결과물 — 고객 페이지에 [승인]/[수정 요청] 버튼이 붙고, 승인하면 같은 서비스의 다음 고객 차례 단계가 완료된다 */
/** 결과물 종류 — 관리자 "AI가 했음"에서 완성물(고객 전달·업로드용)과 내부 작업·계획을 나눈다 (2026-10-27 David 요청)
 *  media 이미지·영상·인쇄물 · text 글·본문·답글 · site 사이트·페이지·링크 · report 리포트·전달 묶음 · plan 파일 대신 기획안만 올라온 것(David 가 파일을 만들어야 함) · internal 프로필·분석·설계·설정 */
export const OUTPUT_KIND = {
  'ac-3': 'media', 'post-4': 'media', 'sv-2': 'media', 'qr-2': 'media', 'qr-3': 'media',
  'gpo-3': 'text', 'gc-2': 'text', 'llp-2': 'text', 'seo-4': 'text', 'post-2': 'text', 'rr-1': 'text', 'rr-live': 'text', 'ac-2': 'text', 'lls-3': 'text', 'ob-5': 'text', 'seo-3': 'text', 'sv-1': 'text',
  'web-2': 'site', 'web-4': 'site', 'seo-9': 'site', 'llp-3': 'site', 'llp-4': 'site', 'cp-2': 'site', 'seo-5': 'site', 'seo-8': 'site',
  'gpo-5': 'report', 'gc-1': 'report', 'gc-3': 'report', 'mr-6': 'report', 'lls-7': 'report', 'ads-5': 'report', 'post-7': 'report', 'rr-7': 'report', 'ac-5': 'report', 'mr-4': 'report', 'am-5': 'report', 'llc-2': 'report',
};
export const OUTPUT_LABEL = { media: '이미지·영상', text: '글·본문', site: '사이트·링크', report: '리포트·전달', plan: '파일 대기(기획안)', internal: '내부 작업' };
const PLAN_RE = /\[David 세션에서|파일 미제작|기획안만|파일\/데이터 작업 필요|이미지 작업 필요|영상 작업 필요/;
const MEDIA_RE = /https?:\/\/\S+\.(?:jpe?g|png|webp|gif|mp4|webm|pdf)(?:[?#]\S*)?/i;
const SITE_RE = /https?:\/\/(?:[a-z0-9-]+\.)*(?:sites\.bizhigher\.com|bizhigher-sites\.pages\.dev|bizhigher\.com\/c\/)/i;
/** 단계 1개의 결과물 종류. 실제 결과물(이미지·영상·사이트 주소)이 있으면 키 매핑보다 그것을 우선 */
export function outputKind(t) {
  const text = String(t.result_text || ''); const url = String(t.result_url || '');
  // 루틴이 파일 대신 기획안만 올린 단계(규칙 d) — 파일이 있는 것처럼 보이면 안 된다. David 가 만들 것 목록
  if (!MEDIA_RE.test(url) && !MEDIA_RE.test(text) && (PLAN_RE.test(text.slice(0, 300)) || PLAN_RE.test(String(t.self_check || '')))) return 'plan';
  if (t.result_kind === 'images' || t.result_kind === 'video' || MEDIA_RE.test(url) || MEDIA_RE.test(text)) return 'media';
  if (t.result_kind === 'link' || t.result_kind === 'html' || SITE_RE.test(url) || SITE_RE.test(text)) return 'site';
  if (OUTPUT_KIND[t.key]) return OUTPUT_KIND[t.key];
  return DELIVER_KEYS.has(t.key) ? 'report' : 'internal';
}

export const APPROVAL_KEYS = new Set(['post-2', 'seo-3', 'sv-1', 'ac-5', 'sv-2', 'qr-2', 'web-2']); // qr-2·web-2·sv-2·ac-5 = 고객이 고르는 승인(선택지 카드). 선택지가 붙은 결과물은 이 목록과 무관하게 승인(선택)이 필요하다

export function servicesFor(slug) {
  if (!slug) return [];
  const m = /^(local-(?:starter|growth|premium))(?:-(monthly|six|annual|installment))?$/.exec(slug);
  if (m) {
    const [, pkg, period = 'monthly'] = m;
    const g = GIFTS[pkg];
    const gifts = period === 'monthly' ? [] : period === 'six' ? g.six : [...g.six, ...g.annual];
    return [...gifts, ...PKG[pkg].monthly];
  }
  return PLAYBOOK[slug] ? [slug] : [];
}

// 플랜별 수량 차이 — 같은 단계지만 분량·David 시간이 다르다
const TIER = {
  'local-starter': { listings: 30, listMin: 150, creatives: 10, curateMin: 8, blogs: 0, videos: 0 },
  'local-growth': { listings: 60, listMin: 300, creatives: 10, curateMin: 8, blogs: 2, videos: 2 },
  'local-premium': { listings: 120, listMin: 600, creatives: 20, curateMin: 15, blogs: 4, videos: 4 },
};
function tierize(step, svc, tier) {
  if (!tier) return step;
  const t = { ...step };
  // 로컬 등록: 핵심 30곳 보조 입력(곳당 약 5분) + 나머지는 시티에이션 빌더 발주 15분 (2026-10-15 결정 ④)
  if (t.k === 'lls-6') { const rest = Math.max(0, tier.listings - 30); t.min = 150 + (rest ? 15 : 0); t.t = t.t.replace('나머지는', rest ? `나머지 ${rest}곳은` : '나머지는(없음)'); }
  if (t.k === 'seo-4') { t.t = t.t.replace('블로그 4편', `블로그 ${tier.blogs}편`); t.min = Math.round(7.5 * tier.blogs); }
  if (t.k === 'sv-1' || t.k === 'sv-2' || t.k === 'sv-4') { t.t = t.t.replace('4편', `${tier.videos}편`); t.min = Math.round((t.min / 4) * tier.videos); }
  return t;
}
function tierName(svc, tier) {
  if (!tier) return PLAYBOOK[svc].name;
  if (svc === 'local-listing-setup') return `로컬 등록 셋업 ${tier.listings}곳`;
  if (svc === 'ad-creative-pack') return `광고 소재 ${tier.creatives}장/월`;
  if (svc === 'seo-aio') return `SEO/AIO 관리 (블로그 ${tier.blogs}편)`;
  if (svc === 'shortform-video') return `숏폼 영상 ${tier.videos}편/월`;
  return PLAYBOOK[svc].name;
}

/** 작업에 넣을 단계 목록 (공통 온보딩 + 서비스별), sort 순서 포함 */
export function tasksFor(slug) {
  const out = [];
  let sort = 0;
  const m = /^(local-(?:starter|growth|premium))/.exec(slug || '');
  const tier = m ? TIER[m[1]] : null;
  for (const s of COMMON_ONBOARDING) out.push({ ...s, service: 'common', serviceName: '공통 온보딩', sort: sort++ });
  for (const svc of servicesFor(slug)) {
    const p = PLAYBOOK[svc];
    for (const s of p.steps) out.push({ ...tierize(s, svc, tier), service: svc, serviceName: tierName(svc, tier), sort: sort++ });
  }
  return out;
}

/** 요약 — 레벨별 개수, David 분(셋업 1회 / 월간 반복), 병목 */
export function summarize(tasks) {
  const by = { auto: 0, ai: 0, david: 0, customer: 0, blocked: 0 };
  let setupMin = 0, monthMin = 0, verify = 0;
  const bottlenecks = [];
  for (const t of tasks) {
    by[t.who] = (by[t.who] || 0) + 1;
    if (t.verify) verify++;
    const per = t.min || 0;
    if (t.ph === 'onboarding' || t.ph === 'setup') setupMin += per;
    else if (t.ph === 'monthly') monthMin += per;
    else if (t.ph === 'weekly') monthMin += per * 4.3;
    else if (t.ph === 'daily') monthMin += per * 22;
    if (t.who === 'blocked' || (t.who === 'david' && per >= 60) || (t.who === 'customer' && t.block)) bottlenecks.push(t);
  }
  const total = tasks.length || 1;
  return { by, total: tasks.length, verify, setupMin: Math.round(setupMin), monthMin: Math.round(monthMin), autoPct: Math.round(((by.auto + by.ai) / total) * 100), bottlenecks };
}

/** 고객에게 보이는 결과물 제목 — 단계 제목은 내부 작업 설명(“무응답 시 승인 간주”, “→ Drive → Gmail 초안” 등)이라 고객 페이지·묶음 메일에서는 이걸 쓴다 (2026-11-03 데모) */
export const CUSTOMER_TITLE = {
  'ob-5': '시작 안내 — 180일 일정과 준비할 것',
  'gpo-5': '구글 프로필 정리 전·후 리포트',
  'qr-2': '리뷰 QR 인쇄물 — 디자인 고르기',
  'qr-3': '리뷰 QR 인쇄물 — 인쇄용 파일',
  'lls-7': '로컬 등록 완료 리포트',
  'ads-5': '광고 전환 테스트 리포트',
  'llp-4': '지역 페이지 점검 결과',
  'web-4': '웹사이트 점검 결과',
  'post-2': '이번 달 게시물 캘린더',
  'post-7': '이번 달 게시물 리포트',
  'rr-7': '이번 달 리뷰 요약',
  'ac-5': '광고 소재 — 먼저 쓸 세트 고르기',
  'cp-2': '웹사이트 수정 반영',
  'mr-4': '월간 리포트',
  'gc-2': '이번 달 구글 프로필 관리 — 확인해 주실 것',
  'seo-3': '이번 달 블로그 주제',
  'seo-4': '이번 달 블로그 글',
  'seo-8': '새 지역 페이지',
  'sv-1': '이번 달 숏폼 영상 기획안',
  'sv-2': '숏폼 영상 — 먼저 올릴 영상 고르기',
  'am-5': '광고 성과 리포트',
  'llc-2': '로컬 등록 점검 리포트',
  'web-2': '웹사이트 시안 — 스타일 고르기',
  // 사장님 차례 단계(실시간 리포트 "다음 할 일"·사장님 페이지) — 내부 단계 이름 대신 (2026-11-07)
  'ob-2': '질문지 작성', 'ob-4': '가게 사진·로고 보내기', 'gpo-1': '구글 프로필 관리자 초대', 'post-1': '인스타·페이스북 파트너 추가',
  'an-1': '웹사이트 관리자 권한 주기', 'seo-1': '서치콘솔·애널리틱스 권한 주기', 'ads-1': '광고 계정 결제 카드 등록',
  'post-3': '이번 달 게시물 캘린더 확인', 'seo-3b': '블로그 주제 확인', 'sv-1b': '숏폼 영상 기획안 확인', 'sv-2b': '먼저 올릴 숏폼 영상 고르기',
  'qr-2b': '리뷰 QR 디자인 고르기', 'web-2b': '웹사이트 스타일 고르기', 'web-3': '웹사이트 도메인 연결',
};
export function customerTitle(key, title) {
  if (key && CUSTOMER_TITLE[key]) return CUSTOMER_TITLE[key];
  return String(title || '').split(/ — | → /)[0].replace(/\s*\([^)]*\)\s*$/, '').trim() || String(title || '');
}
