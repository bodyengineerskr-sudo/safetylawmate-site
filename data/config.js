/* 안전법규메이트(SafetyLawMate) — 사이트 설정
 * - 현재는 100% 로컬 전용($0) MVP입니다. 외부 서버로 데이터를 보내지 않습니다.
 * - Supabase 연동은 아래 빈 스텁에 URL/KEY를 채운 뒤에만 켜도록 설계했습니다.
 *   (SUPABASE_URL 이 빈 문자열이면 앱은 localStorage(sc_*)에만 저장합니다.)
 */
window.SC_CONFIG = {
  BRAND_NAME: "안전법규메이트",
  BRAND_NAME_EN: "SafetyLawMate",
  AS_OF: "2026-12-27",

  /* Supabase 스텁 — 지금은 비어 있음 (브라우저 로컬 저장만 사용) */
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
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
  CONCIERGE_LABEL: ""
};
