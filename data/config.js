/* 안전법규메이트(SafetyLawMate) — 사이트 설정
 * - Supabase(mate-ops · ap-northeast-2 서울 리전) 실연동: 공개 publishable(anon) 키만 사용합니다.
 *   (service_role 등 비밀 키는 절대 넣지 않습니다. 테이블 RLS: anon INSERT 전용 · SELECT/UPDATE/DELETE 차단)
 * - 3문항 문의·입점 신청 제출 시 localStorage(sc_leads · sc_partner_draft)에 먼저 백업한 뒤
 *   Supabase REST(/rest/v1/safe_leads · safe_partners)로 POST 합니다. 전송 실패 시에만
 *   "이 브라우저에만 임시 저장"으로 정직하게 안내합니다.
 * - GA4는 GTM 컨테이너 없이 순수 gtag.js + 측정 ID만 사용합니다.
 */
window.SC_CONFIG = {
  BRAND_NAME: "안전법규메이트",
  BRAND_NAME_EN: "SafetyLawMate",
  AS_OF: "2026-12-27",

  /* Supabase (공개 publishable 키만) */
  SUPABASE_URL: "https://vkoolmpxemsuraadizkq.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_09CYo3B8iT6VTXELsK7REw_N5H-4msf",
  GA4_MEASUREMENT_ID: "G-B1J8ZC8K2L",
  TABLE_LEADS: "safe_leads",
  TABLE_PARTNERS: "safe_partners",

  /* 로컬 저장 키는 모두 sc_ 접두사만 사용 */
  STORAGE_PREFIX: "sc_",
  LOCAL_KEYS: {
    THEME: "sc_theme",
    LEADS: "sc_leads",
    PARTNER_DRAFT: "sc_partner_draft",
    RISK_CHECK: "sc_risk_check"
  },

  FREE_SUPPORT: {
    NAME: "산업안전 대진단",
    PHONE: "1544-1133",
    ORG: "안전보건공단"
  },

  /* 수동 연결(컨시어지) 외부 연락처 슬롯 — 지금은 비워 둠(화면 미노출 · 추후 확장용) */
  CONCIERGE_CHANNEL_URL: "",
  CONCIERGE_LABEL: "",

  /* v1.3 내 주변 3곳 — 정식 입점 업체 슬롯(현재 빈 배열 · 화면에 안내 문구 미노출)
     · 형식: [{ code: "기관코드", name: "기관명", match: "이름 포함 문자열" }] 중 하나로 매칭되면
       카드 배지가 '정식 입점'으로 바뀌고 거리순보다 우선 정렬됩니다. */
  PARTNERS_LOCAL: []
};
