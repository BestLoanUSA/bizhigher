# SEO 변경 기록

머지된 SEO 변경마다 한 줄. 전략 루틴이 머지 4~6주 뒤 "판정"을 채운다
(✅ 효과 / ➖ 변화 없음 / ❌ 역효과 + 근거). 원자료는 `seo-data` 의 `metrics/bizhigher/`. 여기에는 방향과 대략의 크기만 적는다(예: "클릭 +40%").

블로그 발행·업그레이드(블로그 루틴 2개)는 `content/blog-calendar.md`·`content/blog-upgrade-queue.md` 에 기록되므로 여기 적지 않는다.
단, SEO 루프가 큐에 넣어 나온 글·보강은 그 큐 PR 을 한 줄로 남긴다.

| 머지일 | backlog | PR | 바뀐 URL | 변경 | 기준선 | 판정 |
|---|---|---|---|---|---|---|
| (머지 후) | 0단계 · M-01 | — | 없음 (llms.txt 에 패키지 URL 3줄 추가, 리드 폼 숨은 필드) | seo/ 디렉터리, `scripts/seo-check.js`, CI 2개, 리드 source 추적, SEO 루틴 2개 | GSC 2026-10-02~10-29 노출 64 · 클릭 0 · 색인 68/84 (seo-data 2026-11-01) | 대상 아님 |
| 2026-11-02 | I-01 | — | /service/local-listing-care/ · /tools/nap-check/ · /service/google-profile-optimization/ · /service/review-qr-kit/ | 문맥 링크 3개 + 블로그 링크 큐 2편 | 색인 68/84, unknown 6, discovered 5 (2026-11-01) | ❌ 4주(11-29): 색인 71/97, unknown 7 · discovered 14 — 목표(unknown 0·discovered 3 이하)와 반대 방향. 대상 서비스 3곳·/tools/review-calc 5주째 미색인. 문맥 링크만으로는 부족 → I-04·D-04(색인 요청) |
| 2026-11-03 | K-01 | — | /tools/local-rank/ · (큐) /blog/near-me-search-ranking/ · /blog/not-showing-on-google/ | 가이드 깊이 보강 + FAQ 5개 + 블로그 링크 큐 2편 | "구글 지도 순위 체크" 류 평균 순위 48~74, 클릭 0 (2026-11-01) | ➖ 4주(11-29): '구글 지도 순위 체크' 51위·노출 17, '구글지도순위체크' 52위·17, 페이지 평균 50위·노출 52 — 48~74위대에서 약간 위로, 노출 소폭 증가, 클릭 0. 1페이지와는 거리가 멀다 |
| 2026-12-16 | K-02 | #137 | 없음 (seo/keyword-map.yaml 만) | 키워드 묶음 20곳 각도 분리 — 같은 키워드 25→1 | 두 묶음에 같은 키워드 25 · owner 제목에 키워드 없음 26 (2026-11-02) | |
| (머지 후) | I-04 | #174 | /service/*/ (관련 가이드 영역 — seo-aio·review-reply·local-listing-care 등) | 서비스 페이지 관련 가이드: 카드 3장 + 나머지 관련 글 제목 목록, local-listing-care 는 local-listing-setup 글 표시 | 색인 69/90 · Discovered 13 · unknown 3 (index-latest 2026-11-15) | |
| (머지 후) | K-03 | #176 | /pricing/ | 비용 질문 FAQ 5개 + FAQPage 스키마 | FAQPage 없음 · /pricing/ 28일 노출 11 · 평균 52.5위 · 클릭 0 (2026-12-20 스냅샷) | |
| (머지 후) | K-04 | #177 | /tools/review-reply/ | 별점별 3단계 표 · 한/영 답글 예시 3쌍 · 금지 목록 2줄 · FAQ 1개 추가(총 5개) | 노출 10 · 평균 6.3위 · 클릭 0 (2026-11-08) | |
