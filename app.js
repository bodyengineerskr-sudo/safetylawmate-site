/* ==========================================================================
   안전법규메이트 (SafetyLawMate) — app.js (v1.2)
   · 문의·입점 신청 제출 시 localStorage(sc_*)에 먼저 백업한 뒤 Supabase REST(safe_leads · safe_partners)로 POST
   · 전송 실패 시에만 "이 브라우저에만 임시 저장"으로 정직하게 안내 · 계산·진단·체크리스트·테마는 localStorage 전용
   · GA4는 gtag.js + 측정 ID(CONFIG.GA4_MEASUREMENT_ID)만 사용 · PII는 이벤트 파라미터로 보내지 않음
   · 데이터: window.SC_RULES (data/compliance_rules_2026_2027.js)
   ========================================================================== */
(function () {
  'use strict';

  var RULES = window.SC_RULES || {};
  var CONFIG = window.SC_CONFIG || {};
  var SB_URL = String(CONFIG.SUPABASE_URL || '').replace(/\/+$/, '');
  var SB_KEY = CONFIG.SUPABASE_ANON_KEY || '';
  var GA4_ID = CONFIG.GA4_MEASUREMENT_ID || '';
  var MSG_OK = '접수 완료 · 서버에 안전하게 저장되었습니다';
  var MSG_LOCAL = '임시 저장됨 · 서버 전송에 실패해 이 브라우저에만 저장되었습니다 (다시 시도 가능)';
  var HOLIDAYS = RULES.holidays_2026_2028 || {};
  var COVERAGE = RULES.holiday_coverage || { min: '2026-01-01', max: '2028-12-31' };
  var KEYS = {
    THEME: 'sc_theme',
    LEADS: 'sc_leads',
    PARTNER: 'sc_partner_draft',
    RISK: 'sc_risk_check'
  };

  /* ---------------- utils ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isoToUTC(iso) {
    var p = String(iso).split('-').map(Number);
    return Date.UTC(p[0], p[1] - 1, p[2]);
  }
  function fromUTCDate(u) {
    var d = new Date(u);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function addDaysIso(iso, n) { return fromUTCDate(isoToUTC(iso) + n * 86400000); }
  function diffDays(aIso, bIso) { return Math.round((isoToUTC(bIso) - isoToUTC(aIso)) / 86400000); }
  function weekday(iso) { return new Date(isoToUTC(iso)).getUTCDay(); }
  var WD_KO = ['일', '월', '화', '수', '목', '금', '토'];
  function fmtDateKo(iso) { return iso + ' (' + WD_KO[weekday(iso)] + ')'; }
  function kstTodayIso() {
    var now = new Date();
    var k = new Date(now.getTime() + (now.getTimezoneOffset() + 540) * 60000);
    return k.getFullYear() + '-' + pad2(k.getMonth() + 1) + '-' + pad2(k.getDate());
  }
  function addMonthsIso(iso, n) {
    var p = iso.split('-').map(Number);
    var first = new Date(Date.UTC(p[0], p[1] - 1 + n, 1));
    var lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    var dd = Math.min(p[2], lastDay);
    return first.getUTCFullYear() + '-' + pad2(first.getUTCMonth() + 1) + '-' + pad2(dd);
  }
  function manwon(krw) {
    var m = Math.round(Number(krw) / 10000);
    return m.toLocaleString('ko-KR') + '만 원';
  }
  function numText(n) { return Number(n).toLocaleString('ko-KR'); }
  function isISODate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(isoToUTC(s)); }
  function hasDateRange(startIso, endIso) { return isoToUTC(startIso) <= isoToUTC(endIso); }

  function copyToClipboard(text, box) {
    if (box) { try { box.focus(); box.select(); } catch (e) {} }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () {
        return legacyCopy(box);
      });
    }
    return Promise.resolve(legacyCopy(box));
  }
  function legacyCopy(box) {
    try {
      if (box) { box.focus(); box.select(); return document.execCommand('copy'); }
      var ta = document.createElement('textarea');
      ta.value = '';
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }
  function downloadJSON(filename, data) {
    try {
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename; a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 300);
      return true;
    } catch (e) { return false; }
  }
  function readStore(key, fallback) {
    try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
  }
  function writeStore(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
  }

  /* ---------------- v1.2 GA4 이벤트 · Supabase 실연동 도우미 ---------------- */
  function trackEvent(name, params) {
    try {
      if (typeof window.gtag !== 'function') return;
      var p = {};
      if (params) {
        for (var k in params) {
          if (Object.prototype.hasOwnProperty.call(params, k)) p[k] = params[k];
        }
      }
      if (GA4_ID) p.send_to = GA4_ID;
      window.gtag('event', name, p);
    } catch (e) {}
  }

  function sbConfigured() { return !!(SB_URL && SB_KEY); }

  function sbInsert(table, payload) {
    if (!sbConfigured()) return Promise.resolve({ ok: false, status: 0, skipped: true });
    return fetch(SB_URL + '/rest/v1/' + table, {
      method: 'POST',
      headers: {
        'apikey': SB_KEY,
        'Authorization': 'Bearer ' + SB_KEY,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify(payload)
    }).then(function (res) {
      var ok = res.status === 201 || res.status === 200 || res.status === 204;
      return { ok: ok, status: res.status };
    }).catch(function () {
      return { ok: false, status: 0 };
    });
  }

  function setConnBadge(mode) {
    var el = document.getElementById('conn-badge');
    if (!el) return;
    var live = mode !== 'local' && sbConfigured();
    el.textContent = live ? '서버 연결됨 · Supabase' : '로컬 임시 저장';
    el.className = 'conn-badge' + (live ? '' : ' is-local');
    el.setAttribute('data-state', live ? 'live' : 'local');
  }

  function initConnBadge() {
    var tools = document.querySelector('.header-tools');
    if (!tools) return;
    var el = document.getElementById('conn-badge');
    if (!el) {
      el = document.createElement('span');
      el.id = 'conn-badge';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.title = sbConfigured()
        ? '문의·입점 신청은 Supabase 서버에 안전하게 접수됩니다. 전송 실패 시에만 이 브라우저에 임시 저장됩니다.'
        : '서버 미연결 · 이 브라우저에만 임시 저장됩니다.';
      tools.insertBefore(el, tools.firstChild);
    }
    setConnBadge(sbConfigured() ? 'live' : 'local');
  }

  function initOutboundTracking() {
    document.addEventListener('click', function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (href.indexOf('tel:') === 0) {
        trackEvent('tel_click', { link_scope: a.closest('#help') ? 'help' : 'page' });
      } else if (/^https?:\/\//i.test(href) && a.getAttribute('target') === '_blank') {
        var host = '';
        try { host = new URL(href).hostname; } catch (e) {}
        trackEvent('portal_click', { domain: host });
      }
    });
  }

  /* ---------------- theme ---------------- */
  function applyTheme(theme) {
    var t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    var btn = $('#theme-toggle');
    if (btn) {
      btn.textContent = t === 'dark' ? '☀️' : '🌙';
      btn.setAttribute('aria-pressed', t === 'dark' ? 'true' : 'false');
      btn.setAttribute('aria-label', t === 'dark' ? '밝은 테마로 전환' : '다크모드로 전환');
      btn.title = t === 'dark' ? '밝은 테마로 전환' : '다크모드로 전환';
    }
  }
  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem(KEYS.THEME); } catch (e) {}
    applyTheme(saved === 'dark' ? 'dark' : 'light');
    var btn = $('#theme-toggle');
    if (btn) {
      btn.addEventListener('click', function () {
        var cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        var next = cur === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem(KEYS.THEME, next); } catch (e) {}
        applyTheme(next);
      });
    }
  }

  /* ---------------- nav active ---------------- */
  function initNav() {
    var page = document.body.getAttribute('data-page') || '';
    $$('.nav-link').forEach(function (a) {
      var isActive = a.getAttribute('data-nav') === page;
      a.classList.toggle('is-active', isActive);
      if (isActive) a.setAttribute('aria-current', 'page');
    });
  }

  /* ---------------- D-Day (2027.01.01 위험성평가 과태료) ----------------
     · 기준일 2027-01-01T00:00:00+09:00 (KST 오늘 날짜로 계산)
     · 2027-01-01 전: D-n / 당일: 시행일(오늘 시행) / 2027-01-01~03-31: 시행 중 · 특별지도 / 2027-04-01~: 상시 시행 */
  function riskDday(todayIso) {
    var t1 = '2027-01-01', gEnd = '2027-03-31';
    var t = todayIso || kstTodayIso();
    if (t < t1) {
      var d = diffDays(t, t1);
      return { phase: 'before', days: d, label: 'D-' + d, short: 'D-' + d, main: '2027.01.01 위험성평가 과태료 시행' };
    }
    if (t === t1) {
      return { phase: 'day0', days: 0, label: '시행일', short: '오늘 시행', main: '2027.01.01 위험성평가 과태료 시행일 · 오늘 시행' };
    }
    if (t <= gEnd) {
      var g = diffDays(t, gEnd);
      return { phase: 'guidance', days: g, label: '시행 중 · 특별지도', short: '시행 중 · 특별지도', main: '시행 중 · 특별지도기간 운영 (2027.01.01~03.31)' };
    }
    return { phase: 'enforced', days: 0, label: '상시 시행', short: '상시 시행', main: '위험성평가 과태료 상시 시행' };
  }
  function phase2Days(todayIso) { return diffDays(todayIso || kstTodayIso(), '2028-01-01'); }
  function initDday() {
    var today = kstTodayIso();
    var d = riskDday(today);
    var badge = $('#dday-badge');
    if (badge) {
      badge.textContent = d.label;
      badge.classList.toggle('is-guidance', d.phase === 'guidance' || d.phase === 'day0');
      badge.classList.toggle('is-enforced', d.phase === 'enforced');
    }
    var sub = $('#dday-sub');
    if (sub) {
      var p2 = phase2Days(today);
      if (p2 > 0) {
        if (d.phase === 'before') {
          sub.textContent = '50인 이상 사업장 기준 · 특별지도기간 2027.01.01~03.31 · 50인 미만은 2028.01.01까지 유예 (D-' + p2 + ')';
        } else if (d.phase === 'day0') {
          sub.textContent = '2027.01.01 오늘 시행 · 특별지도기간 2027.01.01~03.31 · 50인 미만은 2028.01.01까지 유예 (D-' + p2 + ')';
        } else if (d.phase === 'guidance') {
          sub.textContent = '시행 중 · 특별지도기간 2027.01.01~03.31 운영 중 · 50인 미만은 2028.01.01까지 유예 (D-' + p2 + ')';
        } else {
          sub.textContent = '50인 이상 상시 시행 중 · 50인 미만은 2028.01.01까지 유예 (D-' + p2 + ')';
        }
      } else if (d.phase === 'before') {
        sub.textContent = '50인 이상 사업장 기준 · 특별지도기간 2027.01.01~03.31';
      } else {
        sub.textContent = '50인 이상·50인 미만 모두 시행 중 · 특별지도기간 종료';
      }
    }
    var notice = $('#top-notice-dday');
    if (notice) notice.textContent = d.label;
    var rBadge = $('#risk-dday-badge');
    if (rBadge) {
      rBadge.textContent = d.label;
      rBadge.classList.toggle('is-guidance', d.phase === 'guidance' || d.phase === 'day0');
      rBadge.classList.toggle('is-enforced', d.phase === 'enforced');
    }
    var rText = $('#risk-dday-text');
    if (rText) rText.textContent = d.main + ' · 오늘 ' + fmtDateKo(today);
    var todayLabel = $('#fire-today-label');
    if (todayLabel) todayLabel.textContent = fmtDateKo(today);
  }

  /* ---------------- 소방 자체점검 15일 보고 계산 ---------------- */
  function isWeekend(iso) { var w = weekday(iso); return w === 0 || w === 6; }
  function addBusinessDays(startIso, n, holidays) {
    var cur = startIso, count = 0, guard = 0, skipped = [];
    while (count < n && guard < 5000) {
      cur = addDaysIso(cur, 1); guard++;
      if (isWeekend(cur)) continue;
      if (holidays && holidays[cur]) { skipped.push({ date: cur, name: holidays[cur] }); continue; }
      count++;
    }
    return { date: cur, count: count, skipped: skipped };
  }
  function calcFire(endIso, todayIso) {
    var today = todayIso || kstTodayIso();
    var daysOwner = (RULES.fire && RULES.fire.manager_to_owner_days) || 10;
    var daysReport = (RULES.fire && RULES.fire.report_days) || 15;
    var owner = addBusinessDays(endIso, daysOwner, HOLIDAYS);
    var report = addBusinessDays(endIso, daysReport, HOLIDAYS);
    var deadline = report.date;
    var overdue = diffDays(deadline, today); // > 0 이면 기한 경과
    var remain = diffDays(today, deadline);   // >= 0 이면 남은 일수
    var bracket = 'none', fine = 0, label = '기한 이내';
    if (overdue > 0) {
      if (overdue < 10) { bracket = 'under10'; fine = 500000; label = '10일 미만 지연'; }
      else if (today < addMonthsIso(deadline, 1)) { bracket = 'under1m'; fine = 1000000; label = '10일 이상 1개월 미만 지연'; }
      else { bracket = 'over1m'; fine = 2000000; label = '1개월 이상 지연 또는 미보고'; }
    }
    var outOfCoverage = endIso < COVERAGE.min || deadline > COVERAGE.max;
    return {
      endIso: endIso, ownerDate: owner.date, reportDate: deadline,
      ownerSkipped: owner.skipped, skipped: report.skipped,
      overdue: overdue, remain: remain, bracket: bracket, fine: fine, label: label,
      outOfCoverage: outOfCoverage, today: today
    };
  }
  function skippedText(list) {
    if (!list || !list.length) return '해당 기간에 제외된 공휴일은 없습니다 (토·일요일 제외).';
    return list.map(function (h) { return fmtDateKo(h.date) + ' ' + h.name; }).join(' · ');
  }
  function initFireCalc() {
    var form = $('#fire-form');
    if (!form) return;
    var input = $('#fire-end');
    var err = $('#fire-error');
    var res = $('#fire-result');
    function run() {
      var v = (input.value || '').trim();
      if (err) { err.hidden = true; err.textContent = ''; }
      if (!isISODate(v)) {
        if (err) { err.textContent = '점검 종료일을 날짜 형식(YYYY-MM-DD)으로 선택하세요.'; err.hidden = false; }
        if (res) res.hidden = true;
        return;
      }
      var r = calcFire(v, kstTodayIso());
      if (res) res.hidden = false;
      var dl = $('#fire-deadline'); if (dl) dl.textContent = fmtDateKo(r.reportDate);
      var od = $('#fire-owner-deadline'); if (od) od.textContent = fmtDateKo(r.ownerDate);
      var st = $('#fire-status');
      var stWrap = $('#fire-status-card');
      if (st) st.textContent = r.overdue > 0 ? ('기한 경과 ' + r.overdue + '일') : (r.remain === 0 ? '오늘이 마감일 (D-DAY)' : '기한까지 ' + r.remain + '일 남음');
      if (stWrap) {
        stWrap.classList.remove('is-good', 'is-warn', 'is-bad');
        stWrap.classList.add(r.overdue > 0 ? 'is-bad' : (r.remain <= 7 ? 'is-warn' : 'is-good'));
      }
      var dlCard = $('#fire-deadline-card');
      if (dlCard) {
        dlCard.classList.remove('is-good', 'is-warn', 'is-bad');
        dlCard.classList.add(r.overdue > 0 ? 'is-bad' : (r.remain <= 7 ? 'is-warn' : 'is-good'));
      }
      var ft = $('#fire-fine');
      if (ft) ft.textContent = r.overdue > 0 ? (r.label + ' — ' + manwon(r.fine)) : '기한 이내 — 지연 과태료 없음';
      var fineCard = $('#fire-fine-card');
      if (fineCard) {
        fineCard.classList.remove('is-good', 'is-warn', 'is-bad');
        fineCard.classList.add(r.overdue > 0 ? 'is-bad' : 'is-good');
      }
      var fs = $('#fire-fine-sub');
      if (fs) fs.textContent = r.overdue > 0 ? '지연 보고 기간은 법정 보고기한 다음 날부터 기산한 참고치입니다.' : '기한 안에 보고하면 지연 과태료는 부과되지 않습니다.';
      var ex = $('#fire-excluded'); if (ex) ex.textContent = skippedText(r.skipped);
      var cov = $('#fire-coverage-note');
      if (cov) cov.hidden = !r.outOfCoverage;
      $$('#fire-fine-table tbody tr').forEach(function (tr) {
        var b = tr.getAttribute('data-bracket');
        tr.classList.toggle('is-active', r.overdue > 0 && b === r.bracket);
      });
      var upd = $('#fire-updated'); if (upd) upd.textContent = '오늘 ' + fmtDateKo(r.today) + ' 기준';
      trackEvent('calc_complete', { tool: 'fire_report' });
    }
    form.addEventListener('submit', function (e) { e.preventDefault(); run(); });
    input.addEventListener('change', run);
    var reset = $('#fire-reset');
    if (reset) reset.addEventListener('click', function () {
      input.value = '';
      if (res) res.hidden = true;
      if (err) { err.hidden = true; err.textContent = ''; }
      $$('#fire-fine-table tbody tr').forEach(function (tr) { tr.classList.remove('is-active'); });
    });
  }

  /* ---------------- 전기안전관리 대행 가능 용량 ---------------- */
  function calcElectric(v) {
    var th = (RULES.electric && RULES.electric.agency_thresholds_kw) || { '수전설비': 1000, '발전기': 500, '태양광': 1000, '연료전지': 250 };
    var combinedLimit = (RULES.electric && RULES.electric.agency_combined_threshold_kw) || 2500;
    var requiredKw = (RULES.electric && RULES.electric.manager_required_kw) || 75;
    var entries = [
      { key: 'sub', label: '수전설비', value: v.sub, limit: th['수전설비'] },
      { key: 'gen', label: '발전기', value: v.gen, limit: th['발전기'] },
      { key: 'solar', label: '태양광', value: v.solar, limit: th['태양광'] },
      { key: 'fuel', label: '연료전지', value: v.fuel, limit: th['연료전지'] }
    ];
    var active = entries.filter(function (e) { return e.value > 0; });
    if (!active.length) return { empty: true };
    var lines = active.map(function (e) {
      return { key: e.key, label: e.label, value: e.value, limit: e.limit, ok: e.value < e.limit };
    });
    var total = entries.reduce(function (s, e) { return s + e.value; }, 0);
    var combinedChecked = active.length >= 2;
    var combinedOk = combinedChecked ? total < combinedLimit : true;
    var eligible = lines.every(function (l) { return l.ok; }) && combinedOk;
    var below75 = v.sub > 0 && v.sub < requiredKw;
    return {
      empty: false, lines: lines, total: total, combinedChecked: combinedChecked,
      combinedOk: combinedOk, combinedLimit: combinedLimit, eligible: eligible,
      below75: below75, requiredKw: requiredKw
    };
  }
  function initElectricCalc() {
    var form = $('#el-form');
    if (!form) return;
    var res = $('#el-result');
    var err = $('#el-error');
    function val(id) { var el = $(id); var n = el ? Number(el.value) : 0; return isFinite(n) && n > 0 ? n : 0; }
    function run() {
      if (err) { err.hidden = true; err.textContent = ''; }
      var v = { sub: val('#el-sub'), gen: val('#el-gen'), solar: val('#el-solar'), fuel: val('#el-fuel') };
      var r = calcElectric(v);
      if (res) res.hidden = false;
      var verdict = $('#el-verdict'), vsub = $('#el-verdict-sub'), lines = $('#el-lines'), note = $('#el-note');
      if (verdict) verdict.className = 'verdict';
      if (r.empty) {
        if (verdict) { verdict.textContent = '용량을 입력하세요'; verdict.classList.add('is-warn'); }
        if (vsub) vsub.textContent = '수전설비·발전기·태양광·연료전지 중 1개 이상 입력하면 대행 가능 여부를 계산합니다.';
        if (lines) lines.innerHTML = '';
        if (note) note.textContent = '';
        return;
      }
      if (verdict) {
        verdict.textContent = r.eligible ? '대행 가능 규모' : '대행 불가 — 전기안전관리자 직접 선임 필요';
        verdict.classList.add(r.eligible ? 'is-good' : 'is-bad');
      }
      if (vsub) vsub.textContent = r.eligible
        ? '등록된 전기안전관리대행사업자와 비교해 보세요. 계약 전 등록증 확인은 필수입니다.'
        : '아래 기준을 초과한 항목이 있습니다. 일반 전기안전관리자 직접 선임 대상 여부를 확인하세요.';
      if (lines) {
        var html = r.lines.map(function (l) {
          return '<li class="check-row ' + (l.ok ? 'is-ok' : 'is-ng') + '" data-key="' + l.key + '">' +
            '<span>' + esc(l.label) + ' <strong>' + numText(l.value) + 'kW</strong> <span class="hint">(기준 ' + numText(l.limit) + 'kW 미만)</span></span>' +
            '<span class="' + (l.ok ? 'ok' : 'ng') + '">' + (l.ok ? '✓ 기준 이내' : '✗ 기준 초과') + '</span></li>';
        }).join('');
        if (r.combinedChecked) {
          html += '<li class="check-row ' + (r.combinedOk ? 'is-ok' : 'is-ng') + '" data-key="total">' +
            '<span>둘 이상 합계 <strong>' + numText(r.total) + 'kW</strong> <span class="hint">(기준 ' + numText(r.combinedLimit) + 'kW 미만)</span></span>' +
            '<span class="' + (r.combinedOk ? 'ok' : 'ng') + '">' + (r.combinedOk ? '✓ 기준 이내' : '✗ 기준 초과') + '</span></li>';
        }
        lines.innerHTML = html;
      }
      if (note) {
        var parts = [];
        if (r.below75) parts.push('수전설비 ' + numText(v.sub) + 'kW는 전기안전관리자 선임 의무 기준(' + numText(r.requiredKw) + 'kW) 미만입니다. 발전설비가 있으면 별도로 확인하세요.');
        if (r.combinedChecked) parts.push('둘 이상의 설비를 설치한 경우 합계 ' + numText(r.combinedLimit) + 'kW 미만이어야 대행이 가능합니다.');
        note.textContent = parts.join(' ');
      }
      trackEvent('calc_complete', { tool: 'electric_capacity' });
    }
    form.addEventListener('submit', function (e) { e.preventDefault(); run(); });
    var reset = $('#el-reset');
    if (reset) reset.addEventListener('click', function () {
      ['#el-sub', '#el-gen', '#el-solar', '#el-fuel'].forEach(function (id) { var el = $(id); if (el) el.value = ''; });
      if (res) res.hidden = true;
    });
  }

  /* ---------------- 10초 통합진단 ---------------- */
  var INDUSTRY_LABEL = {
    manufacturing: '제조업', construction: '건설업', wholesale: '도소매·유통',
    food: '음식·숙박', service: '사무·서비스', logistics: '물류·창고', other: '기타'
  };
  var DOMAIN_TO_ITEM = { risk: 'risk', fire: 'fire', electric: 'electric', cert: 'cert', waste: 'waste' };

  function evaluateWorkplace(inp, todayIso) {
    var red = [], yellow = [], green = [];
    var industry = inp.industry, workers = inp.workers, area = inp.area, owned = inp.owned, capacity = inp.capacity;
    var dday = riskDday(todayIso);
    var ownedLabel = owned === 'own' ? '자가' : '임차';

    /* 1) 위험성평가 */
    if (workers >= 50) {
      red.push({
        domain: 'risk',
        title: '위험성평가 과태료 시행 대상 (50인 이상)',
        body: '2027-01-01부터 과태료가 부과됩니다. 미실시 최대 1,000만 원 · 근로자 참여 위반 최대 500만 원 · 결과·일정 미공유 최대 500만 원 · 기록·보존 미이행 최대 300만 원.',
        extra: '특별지도기간 2027-01-01~03-31: 명백한 불이행도 원칙적으로 시정기간을 먼저 부여하고 불응 시 과태료. 중대재해 발생 사업장 등은 즉시 부과. 2027-01-01 이전 위반은 소급 부과 없음.' +
          (industry === 'construction' ? ' 건설업은 공사금액 50억 원 이상 기준입니다.' : ''),
        fine: '최대 1,000만 원', tag: dday.label, href: 'risk-assessment-2027.html'
      });
    } else if (workers >= 5) {
      yellow.push({
        domain: 'risk',
        title: '위험성평가 과태료는 2028-01-01까지 유예 (50인 미만)',
        body: '다만 중대재해처벌법은 5인 이상 50인 미만 사업장에도 2024-01-27부터 확대 적용 중입니다. 의무 불이행 시 경영책임자 1년 이상 징역 또는 10억 원 이하 벌금, 법인 50억 원 이하 벌금.',
        extra: '형식적 서류만 있는 위험성평가는 인정되지 않습니다.' +
          (industry === 'construction' ? ' 건설업은 공사금액 50억 원 이상이면 근로자 수와 무관하게 2027-01-01 시행 대상 — 공사금액을 확인하세요.' : ''),
        fine: '2028-01-01 시행', href: 'risk-assessment-2027.html'
      });
    } else {
      green.push({
        domain: 'risk',
        title: '위험성평가 과태료 유예 대상 (5인 미만)',
        body: '상시근로자 50인 미만 사업장은 2028-01-01까지 과태료가 유예됩니다. 5인 미만은 중대재해처벌법 적용 대상도 아닙니다.',
        extra: '무재해를 위해 간단한 위험요인 기록은 권장합니다.',
        fine: '2028-01-01 시행', href: 'risk-assessment-2027.html'
      });
    }

    /* 2) 소방 자체점검 */
    if (area >= 5000) {
      red.push({
        domain: 'fire',
        title: '소방 자체점검 — 종합점검 대상 가능성 (연면적 5,000㎡ 이상)',
        body: '스프링클러·물분무등소화설비가 설치된 연면적 5,000㎡ 이상 특정소방대상물은 종합점검(연 1회 이상) 대상입니다. 자체점검 미실시는 1년 이하 징역 또는 1천만 원 이하 벌금.',
        extra: '점검 종료일부터 15일 이내(토요일·공휴일 제외) 결과 보고. 10일 미만 지연 50만 원 · 10일~1개월 미만 100만 원 · 1개월 이상·미보고 200만 원 · 거짓 보고 300만 원.',
        fine: '미실시 1년 이하 징역·1천만 원 이하 벌금', href: 'fire-electric.html#fire-calc'
      });
    } else {
      yellow.push({
        domain: 'fire',
        title: '소방 자체점검 결과, 종료일부터 15일 이내 보고',
        body: '자체점검을 마치면 종료일부터 15일 이내(토요일·공휴일 제외)에 관할 소방서에 결과를 보고해야 합니다. 다중이용업소는 연면적 2,000㎡ 이상이면 종합점검 대상 여부를 확인하세요.',
        extra: '지연 보고 10일 미만 50만 원 · 10일~1개월 미만 100만 원 · 1개월 이상·미보고 200만 원 · 거짓 보고 300만 원. 점검기록표 미기록·미게시 1차 100만·2차 200만·3차 300만 원.',
        fine: '최대 300만 원', href: 'fire-electric.html#fire-calc'
      });
    }

    /* 3) 전기안전관리 */
    if (capacity >= 1000) {
      red.push({
        domain: 'electric',
        title: '전기안전관리 대행 불가 규모 — 직접 선임 필요',
        body: '수전설비 ' + numText(capacity) + 'kW는 대행 가능 기준(1,000kW 미만)을 초과합니다. 전기안전관리자를 직접 선임해야 합니다. 미선임 시 500만 원 이하 벌금, 미신고 시 100만 원 이하 과태료.',
        extra: '발전기 500kW·태양광 1,000kW·연료전지 250kW·둘 이상 합계 2,500kW 미만 요건을 함께 확인하세요.',
        fine: '미선임 500만 원 이하 벌금', href: 'fire-electric.html#electric-calc'
      });
    } else if (capacity >= 75) {
      green.push({
        domain: 'electric',
        title: '전기안전관리 대행 가능 규모 — 비교로 절감',
        body: '수전설비 ' + numText(capacity) + 'kW는 대행 가능 기준(1,000kW 미만) 이내입니다. 등록된 전기안전관리대행사업자 비교로 월 고정비를 점검해 보세요.',
        extra: '대행계약 전 등록증 확인 필수. 신고 누락 시 100만 원 이하 과태료.',
        fine: '대행 가능', href: 'fire-electric.html#electric-calc'
      });
    } else if (capacity > 0) {
      green.push({
        domain: 'electric',
        title: '수전설비 75kW 미만 — 선임 의무 기준 미만',
        body: '수전설비 ' + numText(capacity) + 'kW는 전기안전관리자 선임 의무 기준(75kW) 미만입니다. 발전설비(발전기·태양광·연료전지)가 있으면 요건을 함께 확인하세요.',
        fine: '의무 기준 미만', href: 'fire-electric.html#electric-calc'
      });
    } else {
      green.push({
        domain: 'electric',
        title: '수전용량 0kW — 전기안전관리 해당 없음',
        body: '수전용량이 0이면 전기안전관리 대행 비교 대상이 아닙니다. 실제 수전설비가 있다면 수전용량을 입력해 다시 진단하세요.',
        fine: '해당 없음', href: 'fire-electric.html#electric-calc'
      });
    }

    /* 4) 인증·환경 */
    if (industry === 'food') {
      yellow.push({
        domain: 'cert',
        title: 'HACCP 의무 적용 여부 확인',
        body: '의무 적용 품목이거나 연매출 100억 원 이상이면 HACCP 의무 대상이 될 수 있습니다. 미준수 시 행정처분 및 3년 이하 징역·3천만 원 이하 벌금 조항을 확인하세요.',
        fine: '3년 이하 징역·3천만 원 이하 벌금 조항', href: 'index.html?item=cert#inquiry'
      });
    } else if (industry === 'manufacturing') {
      yellow.push({
        domain: 'cert',
        title: 'KC 안전인증·안전확인·공급자적합성확인 구분 확인',
        body: '취급 제품군에 따라 안전인증·안전확인·공급자적합성확인이 나뉩니다. 제품군별로 절차와 비용이 달라 단일 금액으로 단정할 수 없습니다.',
        fine: '제품군별 구분', href: 'index.html?item=cert#inquiry'
      });
    } else if (industry === 'service' || industry === 'other') {
      green.push({
        domain: 'cert',
        title: '인증·폐기물 의무 가능성 낮음',
        body: '현재 업종에서는 HACCP·KC 등 인증 의무 해당 가능성이 낮습니다. 취급 품목·매출 규모에 따라 달라질 수 있어 필요한 항목만 확인하세요.',
        fine: '해당 가능성 낮음', href: 'index.html?item=cert#inquiry'
      });
    }
    if (['manufacturing', 'construction', 'logistics', 'wholesale'].indexOf(industry) >= 0) {
      yellow.push({
        domain: 'waste',
        title: '사업장 폐기물 처리 — 허가·신고 업체 위탁 확인',
        body: '사업장 폐기물은 허가·신고된 처리업체에 위탁해야 합니다. 재활용·소각·매립 방식별로 위탁 단가와 처리 실적을 비교하세요.',
        fine: '허가·신고 확인', href: 'index.html?item=waste#inquiry'
      });
    }

    /* 5) 무료 지원 (항상 그린) */
    green.unshift({
      domain: 'support',
      title: '무료 지원 우선 확인 — 산업안전 대진단 1544-1133',
      body: '안전보건공단이 운영하는 무료 안전보건 컨설팅을 먼저 이용하세요. 비용 없이 사업장 위험요인과 이행 항목을 점검받을 수 있습니다.',
      fine: '무료', href: 'legal.html#support'
    });

    /* 비어 있는 카드 fallback */
    if (!red.length) {
      red.push({
        domain: 'info', fallback: true,
        title: '즉시 과태료 위험이 높은 항목은 없습니다',
        body: '현재 입력 조건에서는 2027-01-01 시행 위험성평가 과태료 대상(50인 이상)이나 전기 대행 불가 규모에 해당하지 않습니다. 입력값이 실제와 다르면 결과가 달라질 수 있으니 무료 대진단(1544-1133)으로 한 번 더 확인하세요.',
        fine: '해당 없음', href: 'legal.html#support'
      });
    }
    if (!yellow.length) {
      yellow.push({
        domain: 'info', fallback: true,
        title: '추가로 확인이 필요한 항목은 없습니다',
        body: '현재 입력 조건에서는 주의 단계 항목이 감지되지 않았습니다. 시행 전 준비 체크리스트를 참고하세요.',
        fine: '해당 없음', href: 'risk-assessment-2027.html'
      });
    }

    var topDomain = 'other';
    var pick = null;
    for (var i = 0; i < red.length && !pick; i++) if (!red[i].fallback) pick = red[i];
    for (var j = 0; j < yellow.length && !pick; j++) if (!yellow[j].fallback) pick = yellow[j];
    if (!pick) for (var k = 0; k < green.length && !pick; k++) if (green[k].domain !== 'support') pick = green[k];
    if (pick && DOMAIN_TO_ITEM[pick.domain]) topDomain = DOMAIN_TO_ITEM[pick.domain];

    var summary = INDUSTRY_LABEL[industry] + ' · 상시근로자 ' + numText(workers) + '인 · 연면적 ' + numText(area) + '㎡ (' + ownedLabel + ' 건물) · 수전용량 ' + numText(capacity) + 'kW';
    return {
      red: red, yellow: yellow, green: green, summary: summary, topDomain: topDomain,
      dday: dday, input: { industry: industry, workers: workers, area: area, owned: owned, capacity: capacity, ownedLabel: ownedLabel }
    };
  }

  function renderRiskItems(items) {
    return items.map(function (it) {
      return '<li class="risk-item" data-domain="' + esc(it.domain) + '"' + (it.fallback ? ' data-fallback="1"' : '') + '>' +
        '<strong class="risk-item-title">' + esc(it.title) + '</strong>' +
        '<p>' + esc(it.body) + '</p>' +
        (it.extra ? '<p class="risk-extra">' + esc(it.extra) + '</p>' : '') +
        '<div class="risk-item-foot"><span class="risk-fine">' + esc(it.fine) + '</span>' +
        (it.tag ? '<span class="hint">' + esc(it.tag) + '</span>' : '') +
        '<a class="risk-link" href="' + esc(it.href) + '">자세히 →</a></div></li>';
    }).join('');
  }
  function renderRiskCard(level, el, items) {
    if (!el) return;
    var meta = {
      red: { badge: '긴급 · 레드', head: '지금 바로 확인', lead: '과태료·처벌 위험이 바로 걸리는 항목입니다.' },
      yellow: { badge: '주의 · 옐로우', head: '시행 전 준비', lead: '지금 준비해 두면 여유 있는 항목입니다.' },
      green: { badge: '절약 · 그린', head: '무료 지원·비용 절감', lead: '비용 없이 먼저 챙길 수 있는 항목입니다.' }
    }[level];
    el.innerHTML = '<div class="risk-head">' +
      '<span class="risk-badge">' + esc(meta.badge) + '</span>' +
      '<h3>' + esc(meta.head) + '</h3>' +
      '<p class="risk-lead">' + esc(meta.lead) + '</p></div>' +
      '<ul class="risk-items">' + renderRiskItems(items) + '</ul>';
  }
  function diagnosisSummaryText(res) {
    function line(label, arr) {
      return '· ' + label + ': ' + arr.map(function (i) { return i.title + ' [' + i.fine + ']'; }).join(' / ');
    }
    var lines = ['[안전법규메이트 법정의무 10초 진단]'];
    lines.push('· 조건: ' + res.summary);
    lines.push(line('긴급(레드)', res.red));
    lines.push(line('주의(옐로우)', res.yellow));
    lines.push(line('절약(그린)', res.green));
    lines.push('· 무료 지원: 산업안전 대진단 1544-1133');
    lines.push('※ 법령 요약 참고치이며 법률 자문이 아닙니다. 최종 확인: 관할 행정기관 및 등록 대행업체.');
    return lines.join('\n');
  }

  var lastDiagnosis = null;
  var lastDiagnosisText = '';
  function initDiagnosis() {
    var form = $('#diag-form');
    if (!form) return;
    var err = $('#diag-error');
    var result = $('#diag-result');
    var copyBox = $('#diag-copy-box');
    var copyStatus = $('#diag-copy-status');

    function readInputs() {
      var industry = $('#diag-industry').value;
      var wRaw = $('#diag-workers').value.trim();
      var aRaw = $('#diag-area').value.trim();
      var cRaw = $('#diag-capacity').value.trim();
      var ownedEl = $('input[name="diag-owned"]:checked');
      var owned = ownedEl ? ownedEl.value : 'own';
      var workers = wRaw === '' ? NaN : Number(wRaw);
      var area = aRaw === '' ? NaN : Number(aRaw);
      var capacity = cRaw === '' ? NaN : Number(cRaw);
      var problems = [];
      if (!industry) problems.push('업종을 선택하세요');
      if (wRaw === '' || !isFinite(workers) || workers < 0) problems.push('상시근로자 수를 0 이상 숫자로 입력하세요');
      if (aRaw === '' || !isFinite(area) || area < 0) problems.push('연면적을 0 이상 숫자로 입력하세요');
      if (cRaw === '' || !isFinite(capacity) || capacity < 0) problems.push('수전용량을 0 이상 숫자로 입력하세요');
      return { industry: industry, workers: workers, area: area, owned: owned, capacity: capacity, problems: problems };
    }
    function run() {
      var inp = readInputs();
      if (err) { err.hidden = true; err.textContent = ''; }
      if (inp.problems.length) {
        if (err) { err.textContent = inp.problems.join(' · '); err.hidden = false; }
        if (result) result.hidden = true;
        return;
      }
      var res = evaluateWorkplace(inp, kstTodayIso());
      lastDiagnosis = res;
      lastDiagnosisText = diagnosisSummaryText(res);
      if (result) result.hidden = false;
      var sum = $('#diag-summary');
      if (sum) sum.textContent = '진단 조건 — ' + res.summary;
      renderRiskCard('red', $('#risk-red'), res.red);
      renderRiskCard('yellow', $('#risk-yellow'), res.yellow);
      renderRiskCard('green', $('#risk-green'), res.green);
      if (copyBox) copyBox.value = lastDiagnosisText;
      if (copyStatus) copyStatus.textContent = '';
      // 문의 폼의 '가장 급한 항목' 자동 선택
      var inqItem = $('#inq-item');
      if (inqItem && res.topDomain) inqItem.value = res.topDomain;
      var diagHint = $('#inq-diag-hint');
      if (diagHint) { diagHint.textContent = '진단 조건이 문의 요약에 함께 저장됩니다: ' + res.summary; diagHint.hidden = false; }
      trackEvent('diag_complete', { tool: 'workplace_diag', industry: res.input.industry, workers_band: res.input.workers >= 50 ? '50plus' : (res.input.workers >= 5 ? '5to49' : 'under5') });
      if (result && result.scrollIntoView) {
        try { result.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
      }
    }
    form.addEventListener('submit', function (e) { e.preventDefault(); run(); });
    var reset = $('#diag-reset');
    if (reset) reset.addEventListener('click', function () {
      form.reset();
      if (result) result.hidden = true;
      if (err) { err.hidden = true; err.textContent = ''; }
      lastDiagnosis = null; lastDiagnosisText = '';
    });
    var copyBtn = $('#diag-copy');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      if (!lastDiagnosisText) { if (copyStatus) copyStatus.textContent = '먼저 진단을 실행하세요.'; return; }
      if (copyBox) copyBox.hidden = false;
      copyToClipboard(lastDiagnosisText, copyBox).then(function (ok) {
        if (copyStatus) copyStatus.textContent = ok ? '진단 요약을 복사했습니다.' : '복사가 막혔습니다. 아래 요약 상자를 직접 선택해 복사하세요.';
      });
    });
    var toInq = $('#diag-to-inquiry');
    if (toInq) toInq.addEventListener('click', function () {
      var inq = $('#inquiry');
      if (inq && inq.scrollIntoView) { try { inq.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} }
      var contact = $('#inq-contact');
      if (contact) { try { contact.focus({ preventScroll: true }); } catch (e) {} }
    });
  }

  /* ---------------- 3문항 견적 문의 ---------------- */
  var ITEM_LABEL = {
    risk: '위험성평가 과태료', fire: '소방 자체점검·15일 보고', electric: '전기안전관리 대행',
    cert: 'HACCP·ISO·KC 인증', waste: '사업장 폐기물 처리', other: '기타'
  };
  var ITEM_ALIAS = { safety: 'risk', haccp: 'cert', iso: 'cert', kc: 'cert' };
  function leadSummaryText(lead) {
    var lines = ['[안전법규메이트 문의 요약]'];
    lines.push('· 가장 급한 항목: ' + (ITEM_LABEL[lead.item] || lead.item));
    lines.push('· 사업장 지역: ' + lead.region);
    lines.push('· 연락처: ' + lead.contact);
    if (lead.diag) lines.push('· 진단 조건: ' + lead.diag);
    lines.push('· 저장 시각: ' + lead.created_at.replace('T', ' ').slice(0, 16) + ' (KST 기준 아님·브라우저 시각)');
    if (lead.serverState === 'ok') lines.push('※ 이 문의는 서버(Supabase)에 안전하게 접수·저장되었습니다.');
    else if (lead.serverState === 'local') lines.push('※ 서버 전송에 실패해 이 브라우저(localStorage)에만 임시 저장되었습니다. 다시 시도할 수 있습니다.');
    else lines.push('※ 이 문의는 이 브라우저(localStorage)에 먼저 백업 저장되었습니다.');
    return lines.join('\n');
  }
  function initInquiry() {
    var form = $('#inq-form');
    if (!form) return;
    var err = $('#inq-error');
    var result = $('#inq-result');
    var summary = $('#inq-summary');
    var status = $('#inq-copy-status');
    var mainStatus = $('#inq-status');
    var countEl = $('#inq-count');

    function getAll() { var v = readStore(KEYS.LEADS, []); return Array.isArray(v) ? v : []; }
    function saveLead(lead) {
      var all = getAll();
      for (var i = 0; i < all.length; i++) if (all[i].id === lead.id) { all[i] = lead; writeStore(KEYS.LEADS, all); return; }
    }
    function showResult(lead) {
      if (!result) return;
      result.hidden = false;
      if (summary) summary.value = leadSummaryText(lead);
      var n = getAll().length;
      if (countEl) countEl.textContent = '저장된 문의 ' + n + '건 (이 브라우저에 백업 저장됨)';
    }
    // URL ?item= 프리필 (타일·진단 CTA에서 이동)
    try {
      var params = new URLSearchParams(window.location.search);
      var item = params.get('item');
      if (item) {
        var norm = ITEM_ALIAS[item] || item;
        var sel = $('#inq-item');
        if (sel && ITEM_LABEL[norm]) sel.value = norm;
      }
    } catch (e) {}

    var leads = getAll();
    if (leads.length) showResult(leads[leads.length - 1]);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (err) { err.hidden = true; err.textContent = ''; }
      var item = $('#inq-item').value;
      var region = $('#inq-region').value;
      var contact = ($('#inq-contact').value || '').trim();
      var consent = $('#inq-consent').checked;
      var problems = [];
      if (!ITEM_LABEL[item]) problems.push('가장 급한 항목을 선택하세요');
      if (!region) problems.push('사업장 지역을 선택하세요');
      if (contact.length < 4) problems.push('연락처를 입력하세요 (전화번호 또는 이메일)');
      if (!consent) problems.push('로컬 저장 동의에 체크하세요');
      if (problems.length) {
        if (err) { err.textContent = problems.join(' · '); err.hidden = false; }
        return;
      }
      var lead = {
        id: 'L' + Date.now(),
        created_at: new Date().toISOString(),
        item: item, item_label: ITEM_LABEL[item],
        region: region, contact: contact, consent: true,
        diag: lastDiagnosis ? lastDiagnosis.summary : '',
        source: 'inquiry_form',
        serverState: 'pending'
      };
      var arr = getAll(); arr.push(lead);
      var ok = writeStore(KEYS.LEADS, arr);
      if (!ok) { if (err) { err.textContent = '브라우저 저장에 실패했습니다. 저장 공간을 확인하세요.'; err.hidden = false; } return; }
      showResult(lead);
      if (status) status.textContent = '';
      if (mainStatus) mainStatus.textContent = '서버로 전송 중입니다…';
      var submitBtn = $('#inq-submit');
      if (submitBtn) submitBtn.disabled = true;

      var payload = {
        item: item,
        item_label: String(ITEM_LABEL[item] || '').slice(0, 60),
        region: String(region).slice(0, 60),
        contact: contact.slice(0, 100),
        diag: lead.diag ? lead.diag.slice(0, 500) : null,
        consent: true,
        source: 'inquiry_form',
        status: 'new'
      };
      sbInsert(CONFIG.TABLE_LEADS || 'safe_leads', payload).then(function (r) {
        if (submitBtn) submitBtn.disabled = false;
        lead.serverState = r.ok ? 'ok' : 'local';
        saveLead(lead);
        showResult(lead);
        if (r.ok) {
          if (mainStatus) mainStatus.textContent = MSG_OK;
          if (err) { err.hidden = true; err.textContent = ''; }
          setConnBadge('live');
        } else {
          if (mainStatus) mainStatus.textContent = MSG_LOCAL;
          if (err) { err.textContent = MSG_LOCAL; err.hidden = false; }
          setConnBadge('local');
        }
        trackEvent('lead_submit', { form: 'safe_leads', result: r.ok ? 'server' : (sbConfigured() ? 'fallback' : 'local') });
      });
    });
    var reset = $('#inq-reset');
    if (reset) reset.addEventListener('click', function () {
      form.reset();
      if (err) { err.hidden = true; err.textContent = ''; }
      if (status) status.textContent = '';
    });
    var copyBtn = $('#inq-copy');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      if (!summary || !summary.value) return;
      copyToClipboard(summary.value, summary).then(function (ok) {
        if (status) status.textContent = ok ? '문의 요약을 복사했습니다.' : '복사가 막혔습니다. 요약 상자를 직접 선택해 복사하세요.';
      });
    });
    var dl = $('#inq-download');
    if (dl) dl.addEventListener('click', function () {
      var ok = downloadJSON('safetylawmate_inquiries.json', getAll());
      if (status) status.textContent = ok ? '저장된 문의 JSON을 내려받았습니다.' : '다운로드를 시작하지 못했습니다.';
    });
    var clear = $('#inq-clear');
    if (clear) clear.addEventListener('click', function () {
      try { localStorage.removeItem(KEYS.LEADS); } catch (e) {}
      if (result) result.hidden = true;
      if (summary) summary.value = '';
      if (status) status.textContent = '저장된 문의를 모두 삭제했습니다.';
      if (err) { err.hidden = true; err.textContent = ''; }
    });
  }

  /* ---------------- 위험성평가 체크리스트 8항목 ---------------- */
  function initRiskCheck() {
    var form = $('#risk-check-form');
    if (!form) return;
    var boxes = $$('input[name="risk-item"]', form);
    var bar = $('#risk-progress-fill');
    var text = $('#risk-progress-text');
    var status = $('#risk-check-status');
    var box = $('#risk-check-box');
    function save() {
      var obj = {};
      boxes.forEach(function (b) {
        obj[b.value] = b.checked;
        var li = b.closest('.chk-item');
        if (li) li.classList.toggle('is-done', b.checked);
      });
      writeStore(KEYS.RISK, obj);
      var done = boxes.filter(function (b) { return b.checked; }).length;
      if (text) text.textContent = done + ' / ' + boxes.length + ' 항목 완료';
      if (bar) bar.style.width = Math.round((done / boxes.length) * 100) + '%';
      var pbar = $('#risk-progress-bar');
      if (pbar) pbar.setAttribute('aria-valuenow', String(done));
      return { obj: obj, done: done };
    }
    var saved = readStore(KEYS.RISK, {});
    boxes.forEach(function (b) { b.checked = !!(saved && saved[b.value]); });
    save();
    boxes.forEach(function (b) { b.addEventListener('change', function () { save(); if (status) status.textContent = ''; }); });
    var reset = $('#risk-check-reset');
    if (reset) reset.addEventListener('click', function () {
      boxes.forEach(function (b) { b.checked = false; });
      try { localStorage.removeItem(KEYS.RISK); } catch (e) {}
      save();
      if (status) status.textContent = '체크리스트를 초기화했습니다.';
    });
    var copyBtn = $('#risk-check-copy');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      var s = save();
      var lines = ['[안전법규메이트 위험성평가 체크리스트]'];
      boxes.forEach(function (b) {
        var label = b.closest('.chk-item').querySelector('.chk-item-title').textContent.trim();
        lines.push((b.checked ? '☑ ' : '☐ ') + label);
      });
      lines.push('완료: ' + s.done + ' / ' + boxes.length);
      var txt = lines.join('\n');
      if (box) { box.hidden = false; box.value = txt; }
      copyToClipboard(txt, box).then(function (ok) {
        if (status) status.textContent = ok ? '체크리스트 요약을 복사했습니다.' : '복사가 막혔습니다. 아래 요약 상자를 직접 선택해 복사하세요.';
      });
    });
  }

  /* ---------------- 대행업체 입점 초안 ---------------- */
  function initPartnerDraft() {
    var form = $('#pd-form');
    if (!form) return;
    var err = $('#pd-error');
    var res = $('#pd-result');
    var summary = $('#pd-summary');
    var status = $('#pd-status');
    var FIELD_LABEL = {
      fire: '소방시설관리업', electric: '전기안전관리대행', safety: '위험성평가·안전보건',
      haccp: 'HACCP', iso: 'ISO', kc: 'KC', waste: '사업장 폐기물', other: '기타'
    };
    function summaryText(d) {
      var lines = ['[안전법규메이트 입점 신청 초안]'];
      lines.push('· 업체명: ' + d.name);
      lines.push('· 사업자등록번호: ' + d.bizno);
      if (d.ceo) lines.push('· 대표자: ' + d.ceo);
      lines.push('· 전문 분야: ' + d.fields.map(function (f) { return FIELD_LABEL[f] || f; }).join(', '));
      lines.push('· 활동 지역: ' + d.region);
      lines.push('· 담당자 연락처: ' + d.contact);
      if (d.intro) lines.push('· 소개·실적: ' + d.intro);
      lines.push('· 확인 서류 제출 동의: ' + (d.agree ? '동의함 (사업자등록증·면허·등록증 제출)' : '미동의'));
      lines.push('· 저장 시각: ' + d.created_at.replace('T', ' ').slice(0, 16));
      if (d.serverState === 'ok') lines.push('※ 이 입점 신청은 서버(Supabase)에 안전하게 접수·저장되었습니다.');
      else if (d.serverState === 'local') lines.push('※ 서버 전송에 실패해 이 브라우저(localStorage)에만 임시 저장되었습니다. 다시 시도할 수 있습니다.');
      else lines.push('※ 이 초안은 이 브라우저(localStorage)에 먼저 백업 저장되었습니다.');
      return lines.join('\n');
    }
    function show(d) {
      if (!res) return;
      res.hidden = false;
      if (summary) summary.value = summaryText(d);
    }
    var saved = readStore(KEYS.PARTNER, null);
    if (saved && typeof saved === 'object' && saved.name) {
      show(saved);
      // 저장된 초안을 폼에 복원
      if ($('#pd-name')) $('#pd-name').value = saved.name || '';
      if ($('#pd-bizno')) $('#pd-bizno').value = saved.bizno || '';
      if ($('#pd-ceo')) $('#pd-ceo').value = saved.ceo || '';
      if ($('#pd-region') && saved.region) $('#pd-region').value = saved.region;
      if ($('#pd-contact')) $('#pd-contact').value = saved.contact || '';
      if ($('#pd-intro')) $('#pd-intro').value = saved.intro || '';
      $$('input[name="pd-field"]').forEach(function (c) { c.checked = (saved.fields || []).indexOf(c.value) >= 0; });
      if ($('#pd-agree')) $('#pd-agree').checked = !!saved.agree;
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (err) { err.hidden = true; err.textContent = ''; }
      var name = ($('#pd-name').value || '').trim();
      var biznoRaw = ($('#pd-bizno').value || '').trim();
      var biznoDigits = biznoRaw.replace(/[^0-9]/g, '');
      var ceo = ($('#pd-ceo').value || '').trim();
      var fields = $$('input[name="pd-field"]:checked').map(function (c) { return c.value; });
      var region = $('#pd-region').value;
      var contact = ($('#pd-contact').value || '').trim();
      var intro = ($('#pd-intro').value || '').trim();
      var agree = $('#pd-agree').checked;
      var problems = [];
      if (name.length < 2) problems.push('업체명을 입력하세요');
      if (biznoDigits.length !== 10) problems.push('사업자등록번호 10자리를 입력하세요');
      if (!fields.length) problems.push('전문 분야를 1개 이상 선택하세요');
      if (!region) problems.push('활동 지역을 선택하세요');
      if (contact.length < 4) problems.push('담당자 연락처를 입력하세요');
      if (!agree) problems.push('확인 서류 제출 동의에 체크하세요');
      if (problems.length) {
        if (err) { err.textContent = problems.join(' · '); err.hidden = false; }
        return;
      }
      var d = {
        id: 'P' + Date.now(),
        created_at: new Date().toISOString(),
        name: name,
        bizno: biznoDigits.replace(/(\d{3})(\d{2})(\d{5})/, '$1-$2-$3'),
        ceo: ceo, fields: fields, region: region, contact: contact, intro: intro, agree: true,
        serverState: 'pending'
      };
      var ok = writeStore(KEYS.PARTNER, d);
      if (!ok) { if (err) { err.textContent = '브라우저 저장에 실패했습니다.'; err.hidden = false; } return; }
      show(d);
      if (status) status.textContent = '서버로 전송 중입니다…';
      var pbtn = $('#pd-submit');
      if (pbtn) pbtn.disabled = true;

      var payload = {
        name: name.slice(0, 80),
        bizno: biznoDigits.slice(0, 20),
        ceo: ceo ? ceo.slice(0, 60) : null,
        fields: fields.slice(0, 8),
        region: String(region).slice(0, 60),
        contact: contact.slice(0, 100),
        intro: intro ? intro.slice(0, 1000) : null,
        doc_agreed: true,
        license_verified: false,
        status: 'pending'
      };
      sbInsert(CONFIG.TABLE_PARTNERS || 'safe_partners', payload).then(function (r) {
        if (pbtn) pbtn.disabled = false;
        d.serverState = r.ok ? 'ok' : 'local';
        writeStore(KEYS.PARTNER, d);
        show(d);
        if (r.ok) {
          if (status) status.textContent = MSG_OK;
          if (err) { err.hidden = true; err.textContent = ''; }
          setConnBadge('live');
        } else {
          if (status) status.textContent = MSG_LOCAL;
          if (err) { err.textContent = MSG_LOCAL; err.hidden = false; }
          setConnBadge('local');
        }
        trackEvent('partner_submit', { form: 'safe_partners', result: r.ok ? 'server' : (sbConfigured() ? 'fallback' : 'local') });
      });
    });
    var copyBtn = $('#pd-copy');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      if (!summary || !summary.value) return;
      copyToClipboard(summary.value, summary).then(function (ok) {
        if (status) status.textContent = ok ? '입점 초안을 복사했습니다.' : '복사가 막혔습니다. 초안 상자를 직접 선택해 복사하세요.';
      });
    });
    var dl = $('#pd-download');
    if (dl) dl.addEventListener('click', function () {
      var d = readStore(KEYS.PARTNER, null);
      if (!d) { if (status) status.textContent = '먼저 입점 신청 초안을 저장하세요.'; return; }
      var ok = downloadJSON('safetylawmate_partner_draft.json', d);
      if (status) status.textContent = ok ? '입점 초안 JSON을 내려받았습니다.' : '다운로드를 시작하지 못했습니다.';
    });
    var clear = $('#pd-clear');
    if (clear) clear.addEventListener('click', function () {
      try { localStorage.removeItem(KEYS.PARTNER); } catch (e) {}
      form.reset();
      if (res) res.hidden = true;
      if (status) status.textContent = '저장된 입점 초안을 삭제했습니다.';
    });
  }

  /* ---------------- 개인정보(로컬) 삭제 ---------------- */
  function initPrivacyClear() {
    var btn = $('#privacy-clear');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var removed = 0;
      try {
        var keys = [];
        for (var i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
        keys.forEach(function (k) {
          if (k && k.indexOf('sc_') === 0) { localStorage.removeItem(k); removed++; }
        });
      } catch (e) {}
      var st = $('#privacy-status');
      if (st) st.textContent = '이 브라우저에 저장된 안전법규메이트 데이터 ' + removed + '건을 삭제했습니다.';
      applyTheme('light');
    });
  }

  /* ---------------- v1.1 바로 해결: 통화 질문 복사·체크 ---------------- */
  function initHelpCenter() {
    var root = document.getElementById('help');
    if (!root) return;
    var statusEl = document.getElementById('help-copy-status');
    var countEl = document.getElementById('help-check-count');
    var qEls = $$('.help-q', root);
    function qText(q) {
      var t = q.querySelector('.help-q-text');
      return t ? t.textContent.replace(/\s+/g, ' ').trim() : '';
    }
    function allText() {
      return qEls.map(function (q, i) { return (i + 1) + '. ' + qText(q); }).join('\n');
    }
    function setStatus(msg) { if (statusEl) statusEl.textContent = msg; }
    function flash(btn, msg) {
      setStatus(msg);
      if (!btn) return;
      if (!btn.getAttribute('data-label')) btn.setAttribute('data-label', btn.textContent);
      btn.textContent = '복사됨 ✓';
      window.setTimeout(function () {
        btn.textContent = btn.getAttribute('data-label');
      }, 1500);
    }
    function onCopy(text, btn, okMsg) {
      copyToClipboard(text, null).then(function (ok) {
        if (ok) flash(btn, okMsg);
        else setStatus('복사가 차단되었어요. 질문을 길게 눌러 직접 복사해 주세요.');
      });
    }
    $$('.help-q-copy', root).forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        var q = btn.closest ? btn.closest('.help-q') : null;
        onCopy(q ? qText(q) : '', btn, '질문 1개를 복사했습니다.');
        trackEvent('help_copy_question', { question_index: idx + 1 });
      });
    });
    var allBtn = document.getElementById('help-copy-all');
    if (allBtn) {
      allBtn.addEventListener('click', function () {
        onCopy(allText(), allBtn, '3질문 전체를 복사했습니다.');
        trackEvent('help_copy_all', { question_count: qEls.length });
      });
    }
    var checks = $$('.help-q-check', root);
    function updateCount() {
      var n = 0;
      checks.forEach(function (c) {
        if (c.checked) n += 1;
        var li = c.closest ? c.closest('.help-q') : null;
        if (li) li.classList.toggle('is-checked', !!c.checked);
      });
      if (countEl) countEl.textContent = n + ' / ' + checks.length;
    }
    checks.forEach(function (c) { c.addEventListener('change', updateCount); });
    updateCount();
  }

  /* ---------------- boot ---------------- */
  function boot() {
    initConnBadge();
    initOutboundTracking();
    initTheme();
    initNav();
    initDday();
    initDiagnosis();
    initInquiry();
    initRiskCheck();
    initFireCalc();
    initElectricCalc();
    initPartnerDraft();
    initPrivacyClear();
    initHelpCenter();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* 테스트·디버그용 공개 API (읽기 전용 계산 함수) */
  window.SCApp = {
    kstTodayIso: kstTodayIso,
    riskDday: riskDday,
    addBusinessDays: addBusinessDays,
    calcFire: calcFire,
    calcElectric: calcElectric,
    evaluateWorkplace: evaluateWorkplace,
    addMonthsIso: addMonthsIso,
    manwon: manwon
  };
})();
