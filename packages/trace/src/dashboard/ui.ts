/**
 * Trace dashboard SPA — inline HTML served at basePath.
 * Full REST API registered under basePath/api/*.
 */
const BRAND_SVG = `<svg width="120" height="120" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="zt-trace-brand" x1="15" y1="15" x2="85" y2="85" gradientUnits="userSpaceOnUse">
      <stop stop-color="#38bdf8" />
      <stop offset="1" stop-color="#22c55e" />
    </linearGradient>
  </defs>
  <path
    d="M50 8L18 22V46C18 66.2 32 84.1 50 92C68 84.1 82 66.2 82 46V22L50 8Z"
    stroke="url(#zt-trace-brand)"
    stroke-width="6"
    stroke-linejoin="round"
  />
  <path
    d="M34 54H42L46 44L52 62L58 50H66"
    stroke="white"
    stroke-width="8"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <circle cx="34" cy="54" r="2.8" fill="white" fill-opacity="0.7" />
  <circle cx="66" cy="50" r="2.8" fill="white" fill-opacity="0.7" />
  <path
    d="M30 28H70"
    stroke="white"
    stroke-opacity="0.12"
    stroke-width="3"
    stroke-linecap="round"
  />
</svg>`;

const SUN_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2.2M12 19.8V22M4.93 4.93l1.56 1.56M17.51 17.51l1.56 1.56M2 12h2.2M19.8 12H22M4.93 19.07l1.56-1.56M17.51 6.49l1.56-1.56"></path></svg>`;

const MOON_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path></svg>`;

const COPY_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`;
const DISCLOSURE_ICON = `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4l6 6-6 6"></path></svg>`;

const JSON_HIGHLIGHT_PATTERN = String.raw`("(?:\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*")(?=\s*:)|(\s*:)|("(?:\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*")|\btrue\b|\bfalse\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+\-]?\d+)?`;
const SQL_HIGHLIGHT_PATTERN = String.raw`(\/\*[\s\S]*?\*\/|--.*$|'(?:''|[^'])*'|\x60[^\x60]+\x60|\b(?:select|from|where|insert|into|values|update|delete|join|left|right|inner|outer|on|and|or|limit|order|by|group|having|as|distinct|null|is|in|like|set|case|when|then|else|end|returning|union|all)\b|-?\d+(?:\.\d+)?)`;

const encodeSvgDataUri = (svg: string): string => {
  const compactSvg = svg.replaceAll(/>\s+</g, '><').trim();
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(compactSvg)}`;
};

const DASHBOARD_DOCUMENT = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark light">
  <title>__TRACE_TITLE__</title>
  <link rel="icon" type="image/svg+xml" href="__TRACE_FAVICON__">
  <script>
    (function(){
      const KEY = 'zintrust-trace-theme';
      let theme = 'dark';
      try {
        const stored = window.localStorage.getItem(KEY);
        if (stored === 'light' || stored === 'dark') theme = stored;
        else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) theme = 'light';
      } catch {}
      document.documentElement.dataset.theme = theme;
    })();
  </script>
  <style>
    :root{--bg:#0b1220;--surface:rgba(15,23,42,.82);--surface-strong:#13233b;--surface-soft:rgba(15,23,42,.56);--line:rgba(148,163,184,.18);--text:#e5edf8;--muted:#94a3b8;--accent:#38bdf8;--accent-strong:#0ea5e9;--success:#22c55e;--danger:#ef4444;--warn:#f59e0b;--code-bg:#06101f;--code-border:rgba(56,189,248,.14);--shadow:0 24px 70px rgba(2,8,23,.35);--font:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;--mono:'SF Mono',SFMono-Regular,Menlo,Monaco,Consolas,'Liberation Mono',monospace;--radius:18px}
    html[data-theme='light']{--bg:#f4f6fb;--surface:rgba(255,255,255,.94);--surface-strong:#ffffff;--surface-soft:rgba(255,255,255,.8);--line:#dde4ef;--text:#172033;--muted:#6d7890;--accent:#2563eb;--accent-strong:#1d4ed8;--success:#16a34a;--danger:#dc2626;--warn:#b45309;--code-bg:#f7fbff;--code-border:#d7e1ee;--shadow:0 20px 60px rgba(15,23,42,.08)}
    *{box-sizing:border-box}html,body{margin:0;min-height:100%}body{min-height:100vh;background:linear-gradient(180deg,rgba(56,189,248,.1),transparent 220px),var(--bg);font-family:var(--font);color:var(--text)}button,input,select{font:inherit}
    .layout{display:grid;grid-template-columns:300px minmax(0,1fr);min-height:100vh}.sidebar{padding:26px 18px 22px;background:var(--surface-soft);backdrop-filter:blur(14px);border-right:1px solid var(--line);position:sticky;top:0;height:100vh;overflow:auto;z-index:2}.brand-row{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:4px 10px 22px}.brand{display:flex;align-items:center;gap:12px;min-width:0}.brand-mark{width:44px;height:44px;border-radius:14px;border:1px solid rgba(56,189,248,.22);background:linear-gradient(180deg,rgba(56,189,248,.16),rgba(34,197,94,.12));display:grid;place-items:center;flex:none}.brand-mark svg{width:28px;height:28px;display:block}.brand-copy h1{margin:0;font-size:1.42rem;line-height:1.08}.brand-copy p{margin:4px 0 0;color:var(--muted);font-size:.92rem}.sidebar-status{margin:0 10px 18px;padding:12px 14px;border-radius:14px;border:1px solid var(--line);background:var(--surface);color:var(--muted);line-height:1.5}.sidebar-status strong{display:block;color:var(--text);font-size:.95rem;margin-bottom:4px}.sidebar-group{padding:0 8px;margin-top:8px}.sidebar-label{margin:0 0 10px;font-size:.74rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}.nav-button{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;border:none;border-radius:14px;padding:12px 14px;background:transparent;color:var(--muted);cursor:pointer;transition:background .16s ease,color .16s ease,box-shadow .16s ease;position:relative;z-index:1}.nav-button:hover,.nav-button:focus-visible{background:rgba(56,189,248,.1);color:var(--text);outline:none}.nav-button.active{background:rgba(56,189,248,.14);color:var(--text);box-shadow:inset 0 0 0 1px rgba(56,189,248,.22)}.nav-button+.nav-button{margin-top:6px}.nav-title{font-weight:700}.nav-meta{font-size:.8rem;opacity:.75}.icon-button{width:42px;height:42px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:var(--text);display:grid;place-items:center;cursor:pointer;transition:border-color .16s ease,transform .16s ease,color .16s ease}.icon-button:hover,.icon-button:focus-visible{border-color:rgba(56,189,248,.4);color:var(--accent);transform:translateY(-1px);outline:none}.icon-button svg{width:18px;height:18px;display:block}
    .main{padding:28px;min-width:0}.shell{max-width:1320px;margin:0 auto;display:grid;gap:18px}
    .panel{border-radius:var(--radius);border:1px solid var(--line);background:var(--surface);box-shadow:var(--shadow);backdrop-filter:blur(16px)}.stats-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:16px;margin-bottom:18px}.stat-card{padding:20px;position:relative;overflow:hidden}.stat-card::after{content:'';position:absolute;right:-18px;bottom:-26px;width:92px;height:92px;border-radius:28px;background:linear-gradient(135deg,rgba(56,189,248,.16),rgba(34,197,94,.08));transform:rotate(18deg)}.stat-label{font-size:.74rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);font-weight:800;margin-bottom:12px}.stat-value{font-size:2.25rem;font-weight:800;line-height:1}.stat-meta{margin-top:10px;color:var(--muted);font-size:.9rem}.content-grid{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(320px,.95fr);gap:18px}.side-stack{display:grid;gap:18px}.shell>*,.content-grid>*,.side-stack>*{min-width:0}
    .section-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:22px 24px 16px}.section-head h3{margin:0;font-size:1.04rem}.section-head p{margin:6px 0 0;color:var(--muted);font-size:.92rem}.toolbar{display:flex;flex-wrap:wrap;gap:10px;padding:0 24px 18px}.control,.toolbar input,.toolbar select{height:44px;border-radius:13px;border:1px solid var(--line);background:var(--surface-strong);color:var(--text);padding:0 14px;min-width:0}.toolbar input,.toolbar select{flex:1 1 180px}.toolbar input::placeholder{color:var(--muted)}.btn{height:44px;border:none;border-radius:13px;padding:0 16px;cursor:pointer;font-weight:800}.btn-primary{background:linear-gradient(135deg,var(--accent-strong),var(--accent));color:#fff}.btn-danger{background:rgba(239,68,68,.12);color:var(--danger);border:1px solid rgba(239,68,68,.18)}.btn-ghost{background:var(--surface-soft);color:var(--text);border:1px solid var(--line)}
    .table-wrap{overflow:auto;padding:0 12px 12px}.table-wrap table{width:100%;border-collapse:separate;border-spacing:0;min-width:880px}th{padding:14px;color:var(--muted);font-size:.74rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;text-align:left;border-bottom:1px solid var(--line)}td{padding:15px 14px;border-bottom:1px solid var(--line);vertical-align:top}.row-button{cursor:pointer}.row-button:hover td{background:rgba(56,189,248,.05)}.summary{font-size:.93rem;font-weight:700;line-height:1.4;color:var(--text);overflow-wrap:anywhere;word-break:break-word}.summary-sub{margin-top:6px;color:var(--muted);font-size:.82rem;line-height:1.4;overflow-wrap:anywhere;word-break:break-word}.mono{font-family:var(--mono);overflow-wrap:anywhere;word-break:break-word}.empty{padding:44px 24px;color:var(--muted);line-height:1.65;text-align:center}.pagination{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 24px 24px;color:var(--muted);flex-wrap:wrap}.pagination-controls{display:flex;gap:8px}.pagination button{height:40px;min-width:92px;padding:0 14px;border-radius:12px;border:1px solid var(--line);background:var(--surface-strong);color:var(--text);cursor:pointer}.pagination button:disabled{opacity:.45;cursor:not-allowed}
    .activity-list{list-style:none;margin:0;padding:0 24px 24px}.activity-item{padding:14px 0;border-top:1px solid var(--line)}.activity-item:first-child{border-top:none}.activity-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.activity-time{color:var(--muted);font-size:.85rem}.activity-summary{margin-top:8px;color:var(--text);line-height:1.48}.back-link{display:inline-flex;align-items:center;gap:8px;margin:0 0 14px;color:var(--accent);font-weight:800;cursor:pointer}.detail-card{padding:24px}.detail-meta{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0 20px;color:var(--muted);font-size:.9rem;overflow-wrap:anywhere}.detail-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}.detail-stack{display:grid;gap:16px;margin-top:18px}.detail-box{padding:16px;border-radius:16px;background:var(--surface-soft);border:1px solid var(--line)}.detail-box h4{margin:0 0 10px;font-size:.92rem}.detail-box dl{margin:0;display:grid;gap:8px}.detail-box dt{font-size:.76rem;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);font-weight:800}.detail-box dd{margin:0;color:var(--text);line-height:1.45;overflow-wrap:anywhere}.trace-tabs{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0 16px}.trace-tab{border:none;border-radius:12px;padding:10px 12px;background:transparent;color:var(--muted);cursor:pointer;box-shadow:inset 0 0 0 1px var(--line);font-weight:800}.trace-tab.active{background:rgba(56,189,248,.12);color:var(--text);box-shadow:inset 0 0 0 1px rgba(56,189,248,.28)}.trace-panel{display:grid;gap:14px}.trace-item{padding:18px;border-radius:16px;background:var(--surface-soft);border:1px solid var(--line)}.trace-item-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.trace-item-summary{margin-top:10px;display:grid;gap:10px}.trace-note{color:var(--muted);line-height:1.6}.trace-disclosure{padding:0;overflow:hidden}.trace-disclosure[open]{padding-bottom:18px}.trace-disclosure .trace-item-summary{margin-top:0}.trace-disclosure-body{display:grid;gap:12px;padding:0 18px}.trace-summary{list-style:none;cursor:pointer;padding:18px}.trace-summary::-webkit-details-marker{display:none}.trace-summary-main{display:grid;gap:10px;min-width:0;flex:1}.trace-summary-copy{display:grid;gap:6px;min-width:0}.trace-summary-copy .summary,.trace-summary-copy .summary-sub{display:block;overflow-wrap:anywhere}.trace-disclosure-body .summary-sub{overflow-wrap:anywhere}
    .tag{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:rgba(56,189,248,.12);color:#bae6fd;font-size:.78rem;font-weight:800;margin:0 6px 6px 0;border:1px solid rgba(56,189,248,.18);text-decoration:none}button.tag{cursor:pointer}html[data-theme='light'] .tag{color:#075985}.tag.failed{background:rgba(239,68,68,.14);color:#fecaca;border-color:rgba(239,68,68,.2)}html[data-theme='light'] .tag.failed{color:#b91c1c}.tag.not_found{background:rgba(245,158,11,.12);color:#fde68a;border-color:rgba(245,158,11,.18)}html[data-theme='light'] .tag.not_found{color:#92400e}.tag.slow{background:rgba(245,158,11,.12);color:#fde68a;border-color:rgba(245,158,11,.18)}html[data-theme='light'] .tag.slow{color:#92400e}.row-entry-link{color:inherit;text-decoration:none;display:block;min-width:0}.row-entry-link:hover{color:var(--accent)}.back-link{text-decoration:none}.type-pill,.status-pill{display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:999px;font-size:.74rem;font-weight:900;text-transform:uppercase;letter-spacing:.08em;border:1px solid transparent}.pill-request{background:rgba(56,189,248,.14);color:#93c5fd}.pill-request.method-get{background:rgba(34,197,94,.16);color:#bbf7d0}.pill-request.method-post{background:rgba(59,130,246,.16);color:#bfdbfe}.pill-request.method-other{background:rgba(245,158,11,.16);color:#fde68a}.pill-query{background:rgba(34,197,94,.12);color:#86efac}.pill-exception{background:rgba(239,68,68,.14);color:#fecaca}.pill-log{background:rgba(168,85,247,.14);color:#ddd6fe}.pill-job,.pill-batch{background:rgba(245,158,11,.14);color:#fde68a}.pill-cache{background:rgba(20,184,166,.12);color:#99f6e4}.pill-schedule,.pill-command{background:rgba(14,165,233,.14);color:#bae6fd}.pill-mail,.pill-notification{background:rgba(236,72,153,.14);color:#fbcfe8}.pill-auth{background:rgba(148,163,184,.16);color:#e2e8f0}.pill-event,.pill-model{background:rgba(74,222,128,.14);color:#bbf7d0}.pill-redis{background:rgba(239,68,68,.12);color:#fecaca}.pill-gate{background:rgba(99,102,241,.14);color:#c7d2fe}.pill-middleware{background:rgba(45,212,191,.12);color:#ccfbf1}.pill-dump,.pill-view{background:rgba(148,163,184,.14);color:#e2e8f0}.pill-client-request{background:rgba(59,130,246,.14);color:#bfdbfe}.status-pill{white-space:nowrap}.status-pill.status-2xx{background:rgba(34,197,94,.16);color:#bbf7d0;border-color:rgba(34,197,94,.24)}.status-pill.status-4xx{background:rgba(245,158,11,.16);color:#fde68a;border-color:rgba(245,158,11,.24)}.status-pill.status-5xx{background:rgba(239,68,68,.16);color:#fecaca;border-color:rgba(239,68,68,.24)}.status-pill.status-other{background:rgba(148,163,184,.14);color:#e2e8f0;border-color:rgba(148,163,184,.2)}html[data-theme='light'] .pill-request{color:#1d4ed8}html[data-theme='light'] .pill-request.method-get{color:#166534}html[data-theme='light'] .pill-request.method-post{color:#1d4ed8}html[data-theme='light'] .pill-request.method-other{color:#92400e}html[data-theme='light'] .pill-query{color:#166534}html[data-theme='light'] .pill-exception{color:#b91c1c}html[data-theme='light'] .pill-log{color:#6d28d9}html[data-theme='light'] .pill-job,html[data-theme='light'] .pill-batch{color:#92400e}html[data-theme='light'] .pill-cache{color:#115e59}html[data-theme='light'] .pill-schedule,html[data-theme='light'] .pill-command{color:#0c4a6e}html[data-theme='light'] .pill-mail,html[data-theme='light'] .pill-notification{color:#9d174d}html[data-theme='light'] .pill-auth,html[data-theme='light'] .pill-dump,html[data-theme='light'] .pill-view{color:#334155}html[data-theme='light'] .pill-event,html[data-theme='light'] .pill-model{color:#166534}html[data-theme='light'] .pill-redis{color:#991b1b}html[data-theme='light'] .pill-gate{color:#3730a3}html[data-theme='light'] .pill-middleware{color:#155e75}html[data-theme='light'] .pill-client-request{color:#1d4ed8}html[data-theme='light'] .status-pill.status-2xx{color:#166534}html[data-theme='light'] .status-pill.status-4xx{color:#92400e}html[data-theme='light'] .status-pill.status-5xx{color:#b91c1c}html[data-theme='light'] .status-pill.status-other{color:#334155}
    .monitoring-wrap{padding:0 24px 24px}.tag-list{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:18px}.tag-item{display:inline-flex;align-items:center;gap:10px;padding:10px 14px;border-radius:999px;border:1px solid var(--line);background:var(--surface-strong)}.tag-remove{border:none;background:rgba(239,68,68,.14);color:var(--danger);border-radius:999px;width:24px;height:24px;cursor:pointer;font-size:1rem;line-height:1}.helper-text{color:var(--muted);line-height:1.6}.search-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:0 24px 18px}.search-bar input[type=search]{flex:1 1 240px;height:44px;border-radius:13px;border:1px solid var(--line);background:var(--surface-strong);color:var(--text);padding:0 14px;min-width:0}.search-bar input[type=search]::placeholder{color:var(--muted)}.search-fields{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.search-label{color:var(--muted);font-size:.82rem;font-weight:700;margin-right:4px}.search-field{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:999px;border:1px solid var(--line);background:var(--surface-soft);color:var(--text);font-size:.86rem;cursor:pointer;user-select:none}.search-field input{margin:0;accent-color:var(--accent)}.detail-card .search-bar{padding:0 0 16px}
    .duration-chip{display:inline-flex;align-items:center;padding:5px 9px;border-radius:999px;border:1px solid transparent;font-size:.8rem;font-weight:700;color:var(--text);white-space:nowrap}.duration-chip.vfast{background:rgba(34,197,94,.14);border-color:rgba(34,197,94,.28);color:#bbf7d0}.duration-chip.fast{background:rgba(56,189,248,.12);border-color:rgba(56,189,248,.24);color:#bae6fd}.duration-chip.slow{background:rgba(245,158,11,.12);border-color:rgba(245,158,11,.22);color:#fde68a}.duration-chip.vslow{background:rgba(239,68,68,.14);border-color:rgba(239,68,68,.24);color:#fecaca}html[data-theme='light'] .duration-chip.vfast{color:#166534}html[data-theme='light'] .duration-chip.fast{color:#1d4ed8}html[data-theme='light'] .duration-chip.slow{color:#92400e}html[data-theme='light'] .duration-chip.vslow{color:#b91c1c}
    .code-card{border-radius:16px;border:1px solid var(--code-border);background:var(--surface-soft);overflow:hidden}.code-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border-bottom:1px solid var(--line)}.code-label{font-size:.76rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);font-weight:800}.copy-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:38px;height:38px;border-radius:12px;border:1px solid var(--line);background:var(--surface-strong);color:var(--text);cursor:pointer;transition:border-color .16s ease,color .16s ease}.copy-button:hover{border-color:rgba(56,189,248,.35);color:var(--accent)}.copy-button[data-copied='true']{color:var(--success);border-color:rgba(34,197,94,.28)}.copy-button svg{width:16px;height:16px;display:block}.code-block{margin:0;padding:18px 20px;background:var(--code-bg);color:#dbeafe;border:0;overflow:auto;white-space:pre;line-height:1.72;font-family:var(--mono);font-size:.92rem}.code-block.wrap{white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}.code-block code{font-family:inherit}.html-preview-wrap{padding:14px;background:var(--surface-strong);border-top:1px solid var(--line)}.html-preview{display:block;width:100%;min-height:320px;border:1px solid var(--line);border-radius:14px;background:#fff}.code-toolbar-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.code-tabs{display:flex;align-items:center;gap:4px;padding:4px;border-radius:12px;border:1px solid var(--line);background:var(--surface-strong)}.code-tab{border:none;border-radius:9px;padding:8px 12px;background:transparent;color:var(--muted);cursor:pointer;font-weight:800;font-size:.76rem;letter-spacing:.04em}.code-tab:hover{color:var(--text)}.code-tab.active{background:rgba(56,189,248,.14);color:var(--text);box-shadow:inset 0 0 0 1px rgba(56,189,248,.24)}.html-preview-panel[hidden]{display:none}.tok-key{color:#93c5fd}.tok-string{color:#86efac}.tok-number{color:#f9a8d4}.tok-boolean{color:#facc15}.tok-null{color:#fb7185}.tok-punctuation{color:#94a3b8}.tok-sql-keyword{color:#f472b6;font-weight:700}.tok-sql-identifier{color:#93c5fd}.tok-sql-string{color:#86efac}.tok-sql-number{color:#facc15}.tok-sql-comment{color:#64748b;font-style:italic}html[data-theme='light'] .code-block{color:#0f172a}html[data-theme='light'] .tok-key{color:#1d4ed8}html[data-theme='light'] .tok-string{color:#15803d}html[data-theme='light'] .tok-number{color:#c026d3}html[data-theme='light'] .tok-boolean{color:#b45309}html[data-theme='light'] .tok-null{color:#dc2626}html[data-theme='light'] .tok-punctuation{color:#64748b}html[data-theme='light'] .tok-sql-keyword{color:#db2777}html[data-theme='light'] .tok-sql-identifier{color:#2563eb}html[data-theme='light'] .tok-sql-string{color:#15803d}html[data-theme='light'] .tok-sql-number{color:#b45309}html[data-theme='light'] .tok-sql-comment{color:#6b7280}
    @media (max-width:1120px){.content-grid{grid-template-columns:1fr}}@media (max-width:920px){.layout{grid-template-columns:1fr}.sidebar{position:static;height:auto;border-right:none;border-bottom:1px solid var(--line);padding:20px 16px 18px}.brand-row{padding:0 0 16px}.sidebar-status{margin:0 0 16px}.sidebar-group{padding:0}.main{padding:20px}}@media (max-width:760px){.main{padding:16px}.shell{gap:14px}.stat-value{font-size:1.9rem}.section-head{flex-direction:column;align-items:stretch}.section-head .btn{width:100%}.toolbar{display:grid;grid-template-columns:1fr;padding-left:18px;padding-right:18px}.toolbar .btn,.toolbar input,.toolbar select{width:100%;flex:none}.pagination{padding-left:18px;padding-right:18px}.pagination,.pagination-controls{width:100%}.pagination-controls{justify-content:space-between}.pagination button{flex:1 1 0}.detail-meta{display:grid;gap:8px}.trace-tabs{flex-wrap:nowrap;overflow:auto;padding-bottom:4px}.trace-tab{white-space:nowrap}.code-toolbar{flex-wrap:wrap}.copy-button{width:100%}.html-preview{min-height:220px}.table-wrap{padding:0 14px 14px;overflow:visible}.table-wrap table{min-width:0;border-spacing:0}.table-wrap thead{display:none}.table-wrap tbody{display:grid;gap:12px}.table-wrap tr{display:block;border:1px solid var(--line);border-radius:16px;background:var(--surface-soft);overflow:hidden}.table-wrap td{display:grid;grid-template-columns:minmax(84px,108px) minmax(0,1fr);gap:10px;align-items:start;padding:12px 14px;border-bottom:1px solid var(--line)}.table-wrap td::before{content:attr(data-label);font-size:.72rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}.table-wrap td:last-child{border-bottom:none}.table-wrap td[data-label='Summary'],.table-wrap td[data-label='Tags']{grid-template-columns:1fr}.table-wrap td[data-label='Summary']::before,.table-wrap td[data-label='Tags']::before{margin-bottom:2px}.row-button:hover td{background:transparent}.row-button:hover{box-shadow:inset 0 0 0 1px rgba(56,189,248,.18)}}@media (max-width:640px){.stats-grid{grid-template-columns:1fr}.detail-card{padding:18px}.toolbar,.section-head,.activity-list,.monitoring-wrap,.search-bar{padding-left:18px;padding-right:18px}.brand-row{align-items:stretch;gap:14px;padding:0 0 14px}.brand{width:100%;align-items:flex-start}.brand-copy{min-width:0}.brand-copy h1{font-size:1.18rem;line-height:1.12}.brand-copy p{font-size:.82rem;overflow-wrap:anywhere}.icon-button{align-self:flex-end}.sidebar-status{padding:12px}.nav-button{padding:11px 12px}.nav-title{font-size:.95rem}.nav-meta{font-size:.72rem}}@media (max-width:480px){.brand-row{flex-direction:column}.icon-button{align-self:flex-start}.nav-button{align-items:flex-start;flex-direction:column}.nav-meta{font-size:.7rem}}
    .activity-summary{overflow-wrap:anywhere;word-break:break-word}
  </style>
</head>
<body>
  <div class="layout">
    <aside class="sidebar">
      <div class="brand-row">
        <div class="brand">
          <div class="brand-mark">__TRACE_LOGO__</div>
          <div class="brand-copy">
            <h1>ZinTrust Trace</h1>
            <p class="mono">__TRACE_PROJECT_NAME__</p>
          </div>
        </div>
        <button type="button" class="icon-button" id="theme-toggle" aria-label="Toggle theme"></button>
      </div>
      <div class="sidebar-status">
        <strong id="page-title">Runtime overview</strong>
        <span id="page-subtitle">Recent trace activity and trace filters.</span>
      </div>
      <div class="sidebar-group">
        <p class="sidebar-label">Navigation</p>
        <button type="button" class="nav-button active" data-page="overview"><span class="nav-title">Overview</span><span class="nav-meta">Summary</span></button>
        <button type="button" class="nav-button" data-page="entries"><span class="nav-title">Entries</span><span class="nav-meta">Events</span></button>
        <button type="button" class="nav-button" data-page="monitoring"><span class="nav-title">Monitoring</span><span class="nav-meta">Tags</span></button>
      </div>
      <div class="sidebar-group">
        <p class="sidebar-label">Streams</p>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="request"><span class="nav-title">Requests</span><span class="nav-meta">HTTP</span></button>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="query"><span class="nav-title">Queries</span><span class="nav-meta">SQL</span></button>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="job"><span class="nav-title">Jobs</span><span class="nav-meta">Queue</span></button>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="exception"><span class="nav-title">Exceptions</span><span class="nav-meta">Errors</span></button>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="log"><span class="nav-title">Logs</span><span class="nav-meta">App</span></button>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="cache"><span class="nav-title">Cache</span><span class="nav-meta">Store</span></button>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="client_request"><span class="nav-title">Http Client</span><span class="nav-meta">Outbound</span></button>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="redis"><span class="nav-title">Redis</span><span class="nav-meta">Command</span></button>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="notification"><span class="nav-title">Notifications</span><span class="nav-meta">Alerts</span></button>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="model"><span class="nav-title">Models</span><span class="nav-meta">ORM</span></button>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="schedule"><span class="nav-title">Schedule</span><span class="nav-meta">Tasks</span></button>
        <button type="button" class="nav-button" data-action="type-shortcut" data-type="mail"><span class="nav-title">Mail</span><span class="nav-meta">Outbound</span></button>
      </div>
    </aside>
    <main class="main">
      <div class="shell">
        <div id="main"></div>
      </div>
    </main>
  </div>
  <script>
  (function(){
    const BASE = __TRACE_BASE_PATH_JSON__;
    const API = BASE + '/api';
    const THEME_KEY = 'zintrust-trace-theme';
    const SUN_ICON = __TRACE_SUN_ICON__;
    const MOON_ICON = __TRACE_MOON_ICON__;
    const COPY_ICON = __TRACE_COPY_ICON__;
    const DISCLOSURE_ICON = __TRACE_DISCLOSURE_ICON__;
    const JSON_HIGHLIGHT_PATTERN = new RegExp(__TRACE_JSON_REGEX__, 'g');
    const SQL_HIGHLIGHT_PATTERN = new RegExp(__TRACE_SQL_REGEX__, 'gim');
    const ENTRY_TYPES = ['request','query','exception','log','job','cache','schedule','mail','auth','event','model','notification','redis','gate','middleware','command','batch','dump','view','client_request'];
    const PAGE_COPY = {
      overview: { title: 'Runtime overview', subtitle: 'Recent trace activity and trace filters.' },
      entries: { title: 'Entry explorer', subtitle: 'Filter by type, tag, or batch.' },
      monitoring: { title: 'Monitoring tags', subtitle: 'Pinned tags for trace pivots.' }
    };

    const normalizeBasePath = (value) => String(value || '').replace(/[/]+$/, '') || '';
    const BASE_PATH = normalizeBasePath(BASE);

    const relativeDashboardPath = () => {
      let path = String(window.location.pathname || '/');
      if (BASE_PATH !== '' && (path === BASE_PATH || path.startsWith(BASE_PATH + '/'))) {
        path = path.slice(BASE_PATH.length) || '/';
      }
      path = path.replace(/[/]+$/, '');
      return path === '' ? '/' : path;
    };

    const SEARCH_MAX_LENGTH = 200;
    // Mirrors TRACE_SEARCH_FIELDS in types.ts; the dashboard is a static template, so the ids are duplicated here.
    const SEARCH_FIELD_OPTIONS = Object.freeze([
      { id: 'request', label: 'Request' },
      { id: 'response', label: 'Response' },
      { id: 'headers', label: 'Headers' },
      { id: 'url', label: 'URL' },
      { id: 'error', label: 'Error' },
      { id: 'sql', label: 'SQL' },
      { id: 'meta', label: 'Meta' }
    ]);
    const parseSearchFields = (raw) => String(raw || '')
      .split(',')
      .map((field) => field.trim())
      .filter((field, index, list) => SEARCH_FIELD_OPTIONS.some((option) => option.id === field) && list.indexOf(field) === index);

    const searchBarHtml = (scope, search, placeholder) => {
      const current = search || {};
      const selected = Array.isArray(current.fields) ? current.fields : [];
      const fieldsHtml = scope === 'monitoring' ? '' : [
        '<div class="search-fields" role="group" aria-label="Search in">',
        '<span class="search-label">Search in (all when none selected)</span>',
        SEARCH_FIELD_OPTIONS.map((option) => '<label class="search-field"><input type="checkbox" name="field" value="' + option.id + '"' + (selected.indexOf(option.id) !== -1 ? ' checked' : '') + '>' + option.label + '</label>').join(''),
        '</div>'
      ].join('');
      return [
        '<form class="search-bar" role="search" data-search-form="' + scope + '">',
        '<input type="search" name="q" maxlength="' + SEARCH_MAX_LENGTH + '" placeholder="' + escapeHtml(placeholder) + '" aria-label="' + escapeHtml(placeholder) + '" value="' + escapeHtml(current.q || '') + '">',
        fieldsHtml,
        '<button type="submit" class="btn btn-primary">Search</button>',
        scope === 'entries' && current.q ? '<button type="button" class="btn btn-ghost" data-action="clear-search">Reset search</button>' : '',
        '</form>'
      ].join('');
    };

    const parseLocation = () => {
      const search = new URLSearchParams(window.location.search);
      const segments = relativeDashboardPath().split('/').filter(Boolean);
      const entriesPage = Number.parseInt(search.get('entriesPage') || '1', 10);
      let page = 'overview';
      let detailUuid = '';
      let detailTab = search.get('tab') || 'summary';

      if (segments[0] === 'entries') {
        page = 'entries';
        if (typeof segments[1] === 'string' && segments[1].trim() !== '') {
          try {
            detailUuid = decodeURIComponent(segments[1]);
          } catch {
            detailUuid = segments[1];
          }
        }
      } else if (segments[0] === 'monitoring') {
        page = 'monitoring';
      } else {
        const queryPage = search.get('page');
        if (queryPage && Object.hasOwn(PAGE_COPY, queryPage)) {
          page = queryPage;
        }
        const queryUuid = search.get('uuid') || search.get('entry');
        if (typeof queryUuid === 'string' && queryUuid.trim() !== '') {
          page = 'entries';
          detailUuid = queryUuid.trim();
        }
      }

      if (detailTab.trim() === '') detailTab = 'summary';

      return {
        page,
        entriesPage: Number.isFinite(entriesPage) && entriesPage > 0 ? entriesPage : 1,
        entriesFilter: {
          type: search.get('type') || '',
          tag: search.get('tag') || '',
          batchId: search.get('batchId') || '',
          q: (search.get('q') || '').trim().slice(0, SEARCH_MAX_LENGTH),
          fields: parseSearchFields(search.get('fields'))
        },
        detailUuid,
        detail: null,
        detailBatch: null,
        detailTab,
        detailSearch: {
          q: (search.get('batchSearch') || '').trim().slice(0, SEARCH_MAX_LENGTH),
          fields: parseSearchFields(search.get('batchFields'))
        },
        monitoringQuery: ''
      };
    };

    const createInitialState = () => parseLocation();

    let state = createInitialState();
    let lastSyncedUrl = '';

    const DETAIL_BATCH_PAGE_SIZE = 10;
    const DETAIL_BATCH_SCOPE_BY_TAB = Object.freeze({
      queries: { type: 'query' },
      middleware: { type: 'middleware' },
      models: { type: 'model' },
      logs: { type: 'log' },
      exceptions: { type: 'exception' },
      http: { type: 'client_request' },
      cache: { type: 'cache' },
      other: { scope: 'other' }
    });
    const DETAIL_BATCH_COUNT_TYPES = Object.freeze({
      queries: 'query',
      middleware: 'middleware',
      models: 'model',
      logs: 'log',
      exceptions: 'exception',
      http: 'client_request',
      cache: 'cache'
    });
    const DETAIL_BATCH_OTHER_EXCLUDED_TYPES = ['request','query','middleware','model','log','exception','client_request','cache'];

    let copySequence = 0;
    const copyPayloads = new Map();

    const updateThemeButton = () => {
      const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
      const toggle = document.getElementById('theme-toggle');
      if (toggle) {
        toggle.innerHTML = theme === 'dark' ? SUN_ICON : MOON_ICON;
        toggle.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
      }
    };

    const setTheme = (theme) => {
      document.documentElement.dataset.theme = theme;
      try { window.localStorage.setItem(THEME_KEY, theme); } catch {}
      updateThemeButton();
    };

    const setPageCopy = (page) => {
      const copy = PAGE_COPY[page] || PAGE_COPY.overview;
      const title = document.getElementById('page-title');
      const subtitle = document.getElementById('page-subtitle');
      if (title) title.textContent = copy.title;
      if (subtitle) subtitle.textContent = copy.subtitle;
    };

    const activeEntryShortcut = () => state.page === 'entries' && state.entriesFilter.type !== '' ? state.entriesFilter.type : '';

    const escapeHtml = (value) => String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

    const looksLikeHtml = (value) => /<!doctype\b|<\/?[a-z][a-z0-9:-]*(?:\s[^<>]*)?\/?>/i.test(String(value || ''));
      const looksLikeFlattenedHtml = (value) => {
        const source = String(value || '');
        if (source.trim() === '' || looksLikeHtml(source)) return false;
        return /(\n|^)\s*(?:body|table|td|div)\s*\{|(\n|^)\s*\.[a-z][\w-]*\s*\{|(\n|^)\s*@media\b/i.test(source);
      };

    const api = async (path, opts) => {
      const response = await fetch(API + path, opts);
      if (!response.ok) {
        const errorBody = await response.json().catch(() => ({}));
        throw new Error(errorBody.error || response.statusText);
      }
      return response.json();
    };

    const requestMethodClass = (entry) => {
      if (!entry || entry.type !== 'request') return '';
      const method = String(entry.content && entry.content.method || '').toUpperCase();
      if (method === 'GET') return ' method-get';
      if (method === 'POST') return ' method-post';
      return ' method-other';
    };

    const normalizeMethodLabel = (value) => {
      const method = String(value || '').trim().toUpperCase();
      if (method === '') return 'Request';
      return method.charAt(0) + method.slice(1).toLowerCase();
    };

    const entryTypeLabel = (entry) => {
      if (entry && entry.type === 'request') {
        return normalizeMethodLabel(entry.content && entry.content.method);
      }
      return String(entry && entry.type || '');
    };

    const typeClass = (entryOrType, maybeEntry) => {
      const entry = maybeEntry || (typeof entryOrType === 'object' ? entryOrType : null);
      const type = entry && entry.type ? entry.type : entryOrType;
      return 'type-pill pill-' + String(type || '').replace(/_/g, '-') + requestMethodClass(entry);
    };

    const statusToneClass = (value) => {
      const status = Number(value);
      if (!Number.isFinite(status)) return 'status-other';
      if (status >= 500 && status < 600) return 'status-5xx';
      if (status >= 400 && status < 500) return 'status-4xx';
      if (status >= 200 && status < 300) return 'status-2xx';
      return 'status-other';
    };

    const statusBadgeHtml = (value) => {
      const status = Number(value);
      if (!Number.isFinite(status)) return '';
      return '<span class="status-pill ' + statusToneClass(status) + '">' + escapeHtml(String(status)) + '</span>';
    };

    const timeSince = (value) => {
      const createdAt = Number(value);
      if (!Number.isFinite(createdAt)) return 'Unknown';
      const seconds = Math.max(0, Math.floor((Date.now() - createdAt) / 1000));
      if (seconds < 60) return seconds + 's ago';
      if (seconds < 3600) return Math.floor(seconds / 60) + 'm ago';
      if (seconds < 86400) return Math.floor(seconds / 3600) + 'h ago';
      return Math.floor(seconds / 86400) + 'd ago';
    };

    const formatDuration = (value) => {
      const duration = Number(value);
      if (!Number.isFinite(duration) || duration < 0) return '-';
      if (duration === 0) return '0 ms';
      if (duration < 10) {
        const fixed = duration.toFixed(2);
        const compact = fixed.endsWith('.00') ? fixed.slice(0, -3) : fixed.endsWith('0') ? fixed.slice(0, -1) : fixed;
        return compact + ' ms';
      }
      if (duration < 100) {
        const fixed = duration.toFixed(1);
        return (fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed) + ' ms';
      }
      return Math.round(duration) + ' ms';
    };

    const getEntryDuration = (entry) => {
      const content = entry && entry.content ? entry.content : {};
      const primary = Number(content.duration);
      if (Number.isFinite(primary)) return primary;
      const fallback = Number(content.time);
      return Number.isFinite(fallback) ? fallback : null;
    };

    const getDurationTone = (duration) => {
      if (!Number.isFinite(duration) || duration < 0) return '';
      if (duration < 25) return 'vfast';
      if (duration < 150) return 'fast';
      if (duration < 600) return 'slow';
      return 'vslow';
    };

    const durationHtml = (entry) => {
      const duration = getEntryDuration(entry);
      if (duration === null) return '<span class="activity-time">-</span>';
      const tone = getDurationTone(duration);
      const toneLabel = tone === 'vfast' ? 'VFast' : tone === 'fast' ? 'Fast' : tone === 'slow' ? 'Slow' : 'VSlow';
      return '<span class="duration-chip ' + tone + '" title="' + toneLabel + '">' + escapeHtml(formatDuration(duration)) + '</span>';
    };

    const appendEntriesFilterParams = (search, filter, entriesPage) => {
      if (filter && filter.type) search.set('type', String(filter.type));
      if (filter && filter.tag) search.set('tag', String(filter.tag));
      if (filter && filter.batchId) search.set('batchId', String(filter.batchId));
      if (filter && filter.q) search.set('q', String(filter.q));
      if (filter && Array.isArray(filter.fields) && filter.fields.length > 0) search.set('fields', filter.fields.join(','));
      if (Number.isFinite(entriesPage) && entriesPage > 1) search.set('entriesPage', String(entriesPage));
    };

    const buildEntriesHref = (params = {}) => {
      const search = new URLSearchParams();
      appendEntriesFilterParams(search, {
        type: params.type || '',
        tag: params.tag || '',
        batchId: params.batchId || '',
        q: params.q || '',
        fields: params.fields || []
      }, params.entriesPage);
      const qs = search.toString();
      return BASE_PATH + '/entries' + (qs === '' ? '' : '?' + qs);
    };

    const buildDetailHref = (uuid, tab, detailSearch) => {
      const search = new URLSearchParams();
      if (tab && tab !== 'summary') search.set('tab', String(tab));
      if (detailSearch && detailSearch.q) {
        search.set('batchSearch', String(detailSearch.q));
        if (Array.isArray(detailSearch.fields) && detailSearch.fields.length > 0) {
          search.set('batchFields', detailSearch.fields.join(','));
        }
      }
      const qs = search.toString();
      return BASE_PATH + '/entries/' + encodeURIComponent(String(uuid || '')) + (qs === '' ? '' : '?' + qs);
    };

    const buildUrlFromState = () => {
      const detailUuid = state.detail && state.detail.uuid ? state.detail.uuid : state.detailUuid;
      if (detailUuid) {
        return buildDetailHref(detailUuid, state.detailTab, state.detailSearch);
      }
      if (state.page === 'entries') {
        return buildEntriesHref({
          type: state.entriesFilter.type,
          tag: state.entriesFilter.tag,
          batchId: state.entriesFilter.batchId,
          q: state.entriesFilter.q,
          fields: state.entriesFilter.fields,
          entriesPage: state.entriesPage
        });
      }
      if (state.page === 'monitoring') return BASE_PATH + '/monitoring';
      return BASE_PATH || '/';
    };

    const tagsHtml = (tags) => (tags || []).map((tag) => {
      const css = tag === 'failed' ? 'tag failed' : tag === 'not_found' ? 'tag not_found' : tag === 'slow' ? 'tag slow' : 'tag';
      const href = buildEntriesHref({ tag });
      return '<a class="' + css + '" data-action="filter-tag" data-tag="' + escapeHtml(tag) + '" href="' + escapeHtml(href) + '">' + escapeHtml(tag) + '</a>';
    }).join('');

    const syncUrl = (mode = 'replace') => {
      const nextUrl = buildUrlFromState();
      if (nextUrl === lastSyncedUrl && mode !== 'push') return;
      lastSyncedUrl = nextUrl;
      if (mode === 'push') window.history.pushState(null, '', nextUrl);
      else window.history.replaceState(null, '', nextUrl);
    };

    const batchSnippet = (batchId) => {
      const raw = String(batchId || '');
      return raw === '' ? '-' : escapeHtml(raw.slice(0, 8));
    };

    const createDetailBatchState = (payload, scope = '', loading = false) => ({
      counts: payload && typeof payload.counts === 'object' && payload.counts !== null ? payload.counts : {},
      entries: payload && Array.isArray(payload.entries) ? payload.entries : [],
      total: payload && Number.isFinite(Number(payload.total)) ? Number(payload.total) : 0,
      page: payload && Number.isFinite(Number(payload.page)) && Number(payload.page) > 0 ? Number(payload.page) : 1,
      perPage: payload && Number.isFinite(Number(payload.perPage)) && Number(payload.perPage) > 0 ? Number(payload.perPage) : DETAIL_BATCH_PAGE_SIZE,
      scope,
      loading
    });

    const detailBatchState = () => {
      const detailBatch = state.detailBatch;
      if (!detailBatch || typeof detailBatch !== 'object' || Array.isArray(detailBatch)) {
        return createDetailBatchState(null);
      }
      return createDetailBatchState(detailBatch, typeof detailBatch.scope === 'string' ? detailBatch.scope : '', detailBatch.loading === true);
    };

    const batchEntries = () => detailBatchState().entries;
    const batchCounts = () => detailBatchState().counts;
    const batchCount = (type) => {
      const raw = batchCounts()[type];
      return Number.isFinite(Number(raw)) ? Number(raw) : 0;
    };
    const otherBatchCount = () => Object.entries(batchCounts()).reduce((sum, pair) => {
      return DETAIL_BATCH_OTHER_EXCLUDED_TYPES.includes(pair[0]) ? sum : sum + Number(pair[1] || 0);
    }, 0);
    const resolveDetailBatchQuery = (tab) => DETAIL_BATCH_SCOPE_BY_TAB[tab] || null;
    const resolveDetailBatchCount = (tab) => {
      if (tab === 'other') return otherBatchCount();
      const type = DETAIL_BATCH_COUNT_TYPES[tab];
      return typeof type === 'string' ? batchCount(type) : 0;
    };
    const hasRequestTrace = () => Boolean(state.detail && state.detail.type === 'request');

    const prettyJson = (value) => {
      try {
        return JSON.stringify(value ?? {}, null, 2) ?? '{}';
      } catch {
        return String(value ?? '');
      }
    };

    const registerCopyPayload = (text) => {
      const id = 'copy-' + (++copySequence);
      copyPayloads.set(id, text);
      return id;
    };

    const renderCodeCard = (label, rawText, highlightedHtml, languageClass, options = {}) => {
      const copyId = registerCopyPayload(rawText);
      const wrapClass = options.wrap === true ? ' wrap' : '';
      return [
        '<section class="code-card">',
        '<div class="code-toolbar">',
        '<span class="code-label">' + escapeHtml(label) + '</span>',
        '<button type="button" class="copy-button" data-action="copy-code" data-copy-id="' + escapeHtml(copyId) + '" title="Copy ' + escapeHtml(label) + '">',
        COPY_ICON,
        '</button>',
        '</div>',
        '<pre class="code-block ' + escapeHtml(languageClass) + wrapClass + '"><code>' + highlightedHtml + '</code></pre>',
        '</section>'
      ].join('');
    };

    const renderTextCard = (label, value) => {
      const source = String(value ?? '');
      return renderCodeCard(label, source, escapeHtml(source), 'language-text', { wrap: true });
    };

    const renderHtmlPreview = (label, html) => {
      const source = String(html ?? '');
      const copyId = registerCopyPayload(source);
      const panelId = 'html-panel-' + copyId;
      const tabButton = (tab, text, active) =>
        '<button type="button" class="code-tab' + (active ? ' active' : '') + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" data-action="html-preview-tab" data-tab="' + tab + '">' + text + '</button>';
      return [
        '<section class="code-card" data-html-card="' + escapeHtml(panelId) + '">',
        '<div class="code-toolbar">',
        '<span class="code-label">' + escapeHtml(label) + '</span>',
        '<div class="code-toolbar-actions">',
        '<div class="code-tabs" role="tablist">',
        tabButton('preview', 'Preview', true),
        tabButton('raw', 'Raw HTML', false),
        '</div>',
        '<button type="button" class="copy-button" data-action="copy-code" data-copy-id="' + escapeHtml(copyId) + '" title="Copy ' + escapeHtml(label) + '">',
        COPY_ICON,
        '</button>',
        '</div>',
        '</div>',
        '<div class="html-preview-panel" data-panel="preview">',
        '<div class="html-preview-wrap"><iframe class="html-preview" sandbox="allow-same-origin" srcdoc="' + escapeHtml(source) + '"></iframe></div>',
        '</div>',
        '<div class="html-preview-panel" data-panel="raw" hidden>',
        '<pre class="code-block language-html wrap"><code>' + escapeHtml(source) + '</code></pre>',
        '</div>',
        '</section>'
      ].join('');
    };

    const highlightJson = (value, label = 'JSON') => {
      const source = prettyJson(value);
      let output = '';
      let lastIndex = 0;

      for (const match of source.matchAll(JSON_HIGHLIGHT_PATTERN)) {
        const index = match.index ?? 0;
        output += escapeHtml(source.slice(lastIndex, index));
        const token = match[0];
        if (match[1]) output += '<span class="tok-key">' + escapeHtml(match[1]) + '</span>';
        else if (match[2]) output += '<span class="tok-punctuation">' + escapeHtml(match[2]) + '</span>';
        else if (token === 'true' || token === 'false') output += '<span class="tok-boolean">' + token + '</span>';
        else if (token === 'null') output += '<span class="tok-null">null</span>';
        else if (/^"/.test(token)) output += '<span class="tok-string">' + escapeHtml(token) + '</span>';
        else output += '<span class="tok-number">' + escapeHtml(token) + '</span>';
        lastIndex = index + token.length;
      }

      output += escapeHtml(source.slice(lastIndex));
      return renderCodeCard(label, source, output, 'language-json', { wrap: true });
    };

    const highlightSql = (sql) => {
      const source = String(sql || '');
      let output = '';
      let lastIndex = 0;

      for (const match of source.matchAll(SQL_HIGHLIGHT_PATTERN)) {
        const index = match.index ?? 0;
        const token = match[0];
        output += escapeHtml(source.slice(lastIndex, index));

        if (token.startsWith('/*') || token.startsWith('--')) output += '<span class="tok-sql-comment">' + escapeHtml(token) + '</span>';
        else if (token.startsWith("'")) output += '<span class="tok-sql-string">' + escapeHtml(token) + '</span>';
        else if (token.codePointAt(0) === 96) output += '<span class="tok-sql-identifier">' + escapeHtml(token) + '</span>';
        else {
          const numericIndex = token.startsWith('-') ? 1 : 0;
          const numericChar = token.charAt(numericIndex);
          if (numericChar >= '0' && numericChar <= '9') output += '<span class="tok-sql-number">' + escapeHtml(token) + '</span>';
          else output += '<span class="tok-sql-keyword">' + escapeHtml(token) + '</span>';
        }

        lastIndex = index + token.length;
      }

      output += escapeHtml(source.slice(lastIndex));
      return renderCodeCard('SQL', source, output, 'language-sql');
    };

    const detailJson = (value, label = 'JSON') => highlightJson(value ?? {}, label);

    const renderPayload = (label, value, options = {}) => {
      if (value === undefined) return '<p class="trace-note">No ' + escapeHtml(label.toLowerCase()) + ' was captured.</p>';
      if (typeof value === 'string') {
        if (options.asHtml === true || looksLikeHtml(value)) {
          return renderHtmlPreview(label, value);
        }
        return ((/html/i.test(label) && looksLikeFlattenedHtml(value))
          ? '<p class="trace-note">HTML preview unavailable. The captured payload is plain text, so markup was stripped before trace capture.</p>'
          : '') + renderTextCard(label, value);
      }
      return detailJson(value, label);
    };

    const entrySummaryText = (entry) => {
      const content = entry && entry.content ? entry.content : {};
      if (entry.type === 'request') return [content.responseStatus || '', content.uri || ''].filter(Boolean).join(' ');
      if (entry.type === 'query') return String(content.sql || '').slice(0, 160);
      if (entry.type === 'exception') return [content.class || '', content.message || ''].filter(Boolean).join(': ');
      if (entry.type === 'log') return '[' + String(content.level || 'log') + '] ' + String(content.message || '').slice(0, 160);
      if (entry.type === 'job') return [content.name || '', content.status || 'queued'].filter(Boolean).join(' · ');
      if (entry.type === 'cache') return [content.operation || '', content.key || '', content.payloadLogged ? '' : '(payload off)'].filter(Boolean).join(' ');
      if (entry.type === 'schedule') return [content.name || '', content.status || 'ran'].filter(Boolean).join(' · ');
      if (entry.type === 'mail') return ['To ' + (content.to || 'unknown'), content.subject || 'No subject'].join(' · ');
      if (entry.type === 'auth') return [content.event || 'auth', content.userId ? '#' + content.userId : ''].filter(Boolean).join(' ');
      if (entry.type === 'event') return String(content.name || 'event');
      if (entry.type === 'model') return [content.action || '', content.model || ''].filter(Boolean).join(' ');
      if (entry.type === 'notification') return [content.notification || '', content.message || (content.channels || []).join(', ')].filter(Boolean).join(' -> ');
      if (entry.type === 'redis') return String(content.command || 'redis');
      if (entry.type === 'gate') return [content.ability || '', content.result || ''].filter(Boolean).join(' · ');
      if (entry.type === 'middleware') return [content.name || '', content.event || ''].filter(Boolean).join(' · ');
      if (entry.type === 'command') return [content.name || '', content.exitCode !== undefined ? 'exit=' + content.exitCode : ''].filter(Boolean).join(' ');
      if (entry.type === 'batch') return [content.name || '', 'processed ' + (content.processed || 0) + '/' + (content.total || 0)].join(' · ');
      if (entry.type === 'view') return String(content.template || 'view');
      if (entry.type === 'client_request') return [content.method || '', content.url || '', content.responseStatus ? '[' + content.responseStatus + ']' : content.error ? '[failed]' : ''].filter(Boolean).join(' ');
      return JSON.stringify(content).slice(0, 160);
    };

    const entrySummaryHtml = (entry) => {
      const content = entry && entry.content ? entry.content : {};
      if (entry.type === 'request') {
        return '<div class="summary">' + statusBadgeHtml(content.responseStatus) + ' <span class="mono">' + escapeHtml(content.uri || '') + '</span></div><div class="summary-sub">Incoming request</div>';
      }
      if (entry.type === 'client_request') {
        const clientParts = [
          content.method ? '<span class="mono">' + escapeHtml(content.method) + '</span>' : '',
          content.url ? '<span class="mono">' + escapeHtml(content.url) + '</span>' : '',
          statusBadgeHtml(content.responseStatus) || (content.error ? '<span class="status-pill status-5xx">Failed</span>' : '')
        ].filter(Boolean).join(' ');
        return '<div class="summary">' + clientParts + '</div><div class="summary-sub">Outbound HTTP call</div>';
      }

      const summary = escapeHtml(entrySummaryText(entry) || 'No summary available');
      const secondary = [
        entry.type === 'request' ? 'Incoming request' : '',
        entry.type === 'query' ? 'Database query' : '',
        entry.type === 'exception' ? 'Unhandled error' : '',
        entry.type === 'client_request' ? 'Outbound HTTP call' : ''
      ].find(Boolean) || 'Trace record';
      return '<div class="summary">' + summary + '</div><div class="summary-sub">' + escapeHtml(secondary) + '</div>';
    };

    const entrySummaryInlineHtml = (entry) => {
      const summary = escapeHtml(entrySummaryText(entry) || 'No summary available');
      const secondary = [
        entry.type === 'request' ? 'Incoming request' : '',
        entry.type === 'query' ? 'Database query' : '',
        entry.type === 'exception' ? 'Unhandled error' : '',
        entry.type === 'client_request' ? 'Outbound HTTP call' : ''
      ].find(Boolean) || 'Trace record';
      return '<span class="summary">' + summary + '</span><span class="summary-sub">' + escapeHtml(secondary) + '</span>';
    };

    const entryRowHtml = (entry, includeBatch) => {
      const detailHref = buildDetailHref(entry.uuid);
      const linkOpen = '<a class="row-entry-link" href="' + escapeHtml(detailHref) + '" data-action="show-detail" data-uuid="' + escapeHtml(entry.uuid) + '">';
      const linkClose = '</a>';
      return '<tr class="row-button">'
        + '<td data-label="Type">' + linkOpen + '<span class="' + typeClass(entry) + '">' + escapeHtml(entryTypeLabel(entry)) + '</span>' + linkClose + '</td>'
        + '<td data-label="Summary">' + linkOpen + entrySummaryHtml(entry) + linkClose + '</td>'
        + '<td data-label="Tags">' + tagsHtml(entry.tags) + '</td>'
        + '<td data-label="Duration">' + durationHtml(entry) + '</td>'
        + (includeBatch ? '<td data-label="Batch" class="mono">' + batchSnippet(entry.batchId) + '</td>' : '')
        + '<td data-label="Happened" class="activity-time">' + escapeHtml(timeSince(entry.createdAt)) + '</td>'
        + '</tr>';
    };

    const renderMetricBox = (title, items) => {
      return [
        '<section class="detail-box">',
        '<h4>' + escapeHtml(title) + '</h4>',
        '<dl>',
        items.map((item) => '<dt>' + escapeHtml(item.label) + '</dt><dd>' + item.value + '</dd>').join(''),
        '</dl>',
        '</section>'
      ].join('');
    };

    const renderEntryBody = (entry) => {
      const content = entry && entry.content ? entry.content : {};

      if (entry.type === 'query') {
        return [
          '<div class="detail-grid">',
          renderMetricBox('Query', [
            { label: 'Connection', value: escapeHtml(content.connection || 'default') },
            { label: 'Duration', value: escapeHtml(formatDuration(getEntryDuration(entry))) },
            { label: 'Slow', value: escapeHtml(content.slow ? 'Yes' : 'No') },
            { label: 'Bindings', value: escapeHtml(content.bindingsIncluded === false ? 'Hidden' : 'Included') },
            { label: 'Hash', value: '<span class="mono">' + escapeHtml(content.hash || '') + '</span>' }
          ]),
          renderMetricBox('Runtime', [
            { label: 'Hostname', value: escapeHtml(content.hostname || '') },
            { label: 'Batch', value: '<span class="mono">' + escapeHtml(entry.batchId || '-') + '</span>' }
          ]),
          '</div>',
          highlightSql(content.sql || ''),
          content.bindingsIncluded === false ? '<p class="trace-note">SQL bindings were hidden for this entry.</p>' : (Array.isArray(content.bindings) ? detailJson(content.bindings, 'Bindings Json') : '')
        ].join('');
      }

      if (entry.type === 'log') {
        return [
          '<div class="detail-grid">',
          renderMetricBox('Log', [
            { label: 'Level', value: escapeHtml(content.level || '') },
            { label: 'Hostname', value: escapeHtml(content.hostname || '') }
          ]),
          renderMetricBox('Message', [
            { label: 'Text', value: escapeHtml(content.message || '') }
          ]),
          '</div>',
          content.context ? detailJson(content.context) : '<p class="trace-note">No log context was captured for this entry.</p>'
        ].join('');
      }

      if (entry.type === 'exception') {
        return [
          '<div class="detail-grid">',
          renderMetricBox('Exception', [
            { label: 'Class', value: escapeHtml(content.class || '') },
            { label: 'Message', value: escapeHtml(content.message || '') },
            { label: 'File', value: '<span class="mono">' + escapeHtml(content.file || '') + '</span>' },
            { label: 'Line', value: escapeHtml(content.line || '') }
          ]),
          renderMetricBox('Runtime', [
            { label: 'Hostname', value: escapeHtml(content.hostname || '') },
            { label: 'User', value: escapeHtml(content.userId || 'Anonymous') },
            { label: 'Occurrences', value: escapeHtml(content.occurrences || 1) }
          ]),
          '</div>',
          detailJson({ trace: content.trace || [], linePreview: content.linePreview || {} })
        ].join('');
      }

      if (entry.type === 'client_request') {
        return [
          '<div class="detail-grid">',
          renderMetricBox('Request', [
            { label: 'Method', value: escapeHtml(content.method || '') },
            { label: 'URL', value: '<span class="mono">' + escapeHtml(content.url || '') + '</span>' },
            { label: 'Status', value: statusBadgeHtml(content.responseStatus) || escapeHtml(content.error ? 'Failed' : 'Pending') },
            { label: 'Duration', value: escapeHtml(formatDuration(getEntryDuration(entry))) }
          ]),
          renderMetricBox('Runtime', [
            { label: 'Hostname', value: escapeHtml(content.hostname || '') },
            { label: 'Batch', value: '<span class="mono">' + escapeHtml(entry.batchId || '-') + '</span>' },
            { label: 'Error', value: escapeHtml(content.error || '-') }
          ]),
          '</div>',
          '<div class="detail-stack">',
          detailJson(content.requestHeaders || {}, 'Request Header Json'),
          renderPayload('Request Body', content.requestBody),
          detailJson(content.responseHeaders || {}, 'Response Header Json'),
          renderPayload('Response Body', content.responseBody),
          '</div>'
        ].join('');
      }

      if (entry.type === 'cache') {
        return [
          '<div class="detail-grid">',
          renderMetricBox('Cache', [
            { label: 'Operation', value: escapeHtml(content.operation || '') },
            { label: 'Key', value: '<span class="mono">' + escapeHtml(content.key || '') + '</span>' },
            { label: 'Store', value: escapeHtml(content.store || 'default') },
            { label: 'Hit', value: escapeHtml(content.hit === undefined ? '-' : (content.hit ? 'Yes' : 'No')) },
            { label: 'Payload', value: escapeHtml(content.payloadLogged ? 'Captured' : 'Disabled') },
            { label: 'TTL', value: escapeHtml(content.ttl === undefined ? '-' : String(content.ttl)) },
            { label: 'Duration', value: escapeHtml(formatDuration(getEntryDuration(entry))) }
          ]),
          renderMetricBox('Runtime', [
            { label: 'Hostname', value: escapeHtml(content.hostname || '') },
            { label: 'Batch', value: '<span class="mono">' + escapeHtml(entry.batchId || '-') + '</span>' }
          ]),
          '</div>',
          content.payloadLogged ? renderPayload('Cache Payload', content.payload) : '<p class="trace-note">Cache payload logging is disabled. Set TRACE_CACHE_PAYLOADS=true to include values.</p>'
        ].join('');
      }

      if (entry.type === 'mail') {
        return [
          '<div class="detail-grid">',
          renderMetricBox('Mail', [
            { label: 'To', value: escapeHtml(content.to || '') },
            { label: 'Subject', value: escapeHtml(content.subject || '') },
            { label: 'Template', value: escapeHtml(content.template || '-') },
            { label: 'Hostname', value: escapeHtml(content.hostname || '') }
          ]),
          '</div>',
          '<div class="detail-stack">',
          renderPayload('Mail Html', content.html, { asHtml: true }),
          renderPayload('Mail Text', content.text),
          '</div>'
        ].join('');
      }

      if (entry.type === 'notification') {
        return [
          '<div class="detail-grid">',
          renderMetricBox('Notification', [
            { label: 'Notification', value: escapeHtml(content.notification || '') },
            { label: 'Channels', value: escapeHtml((content.channels || []).join(', ') || '-') },
            { label: 'Recipient', value: escapeHtml(content.notifiable || '-') },
            { label: 'Hostname', value: escapeHtml(content.hostname || '') }
          ]),
          '</div>',
          '<div class="detail-stack">',
          renderPayload('Message', content.message),
          content.payload === undefined ? '<p class="trace-note">No additional notification payload was captured.</p>' : detailJson(content.payload, 'Notification Payload Json'),
          '</div>'
        ].join('');
      }

      return detailJson(content);
    };

    const renderTraceItems = (entries, options = {}) => {
      if (entries.length === 0) return '<p class="trace-note">No related entries captured.</p>';

      const collapsible = options.collapsible !== false;
      const isInitiallyOpen = options.collapsed === false;

      return '<div class="trace-panel">' + entries.map((entry) => {
        if (collapsible) {
          return [
            '<details class="trace-item trace-disclosure"' + (isInitiallyOpen ? ' open' : '') + '>',
            '<summary class="trace-item-head trace-summary">',
            '<span class="trace-summary-icon">' + DISCLOSURE_ICON + '</span>',
            '<span class="trace-summary-main">',
            '<span><span class="' + typeClass(entry) + '">' + escapeHtml(entryTypeLabel(entry)) + '</span></span>',
            '<span class="trace-summary-copy">' + entrySummaryInlineHtml(entry) + '</span>',
            '</span>',
            '<span class="activity-head">' + durationHtml(entry) + '<span class="activity-time">' + escapeHtml(timeSince(entry.createdAt)) + '</span></span>',
            '</summary>',
            '<div class="trace-disclosure-body">',
            '<div>' + tagsHtml(entry.tags) + '</div>',
            renderEntryBody(entry),
            '</div>',
            '</details>'
          ].join('');
        }

        return [
          '<section class="trace-item">',
          '<div class="trace-item-head">',
          '<div>',
          '<span class="' + typeClass(entry) + '">' + escapeHtml(entryTypeLabel(entry)) + '</span>',
          '</div>',
          '<div class="activity-head">' + durationHtml(entry) + '<span class="activity-time">' + escapeHtml(timeSince(entry.createdAt)) + '</span></div>',
          '</div>',
          '<div class="trace-item-summary">',
          entrySummaryHtml(entry),
          '<div>' + tagsHtml(entry.tags) + '</div>',
          renderEntryBody(entry),
          '</div>',
          '</section>'
        ].join('');
      }).join('') + '</div>';
    };

    const renderDetailBatchPanel = (tab) => {
      const detailBatch = detailBatchState();
      const count = resolveDetailBatchCount(tab);
      if (detailBatch.loading && detailBatch.scope === tab) {
        return '<p class="trace-note">Loading related entries...</p>';
      }
      if (count === 0) {
        return '<p class="trace-note">No related entries captured.</p>';
      }
      if (detailBatch.scope !== tab) {
        return '<p class="trace-note">Open this tab to load the first page of related entries.</p>';
      }

      const totalPages = Math.max(1, Math.ceil(detailBatch.total / Math.max(1, detailBatch.perPage)));

      return [
        renderTraceItems(batchEntries()),
        '<div class="pagination"><span>Page ' + escapeHtml(detailBatch.page) + ' of ' + escapeHtml(totalPages) + ' · ' + escapeHtml(detailBatch.total) + ' related entries</span><div class="pagination-controls"><button type="button" data-action="detail-batch-prev"' + (detailBatch.page <= 1 ? ' disabled' : '') + '>Previous</button><button type="button" data-action="detail-batch-next"' + (detailBatch.page >= totalPages ? ' disabled' : '') + '>Next</button></div></div>'
      ].join('');
    };

    const renderRequestTrace = (main) => {
      const entry = state.detail;
      const content = entry && entry.content ? entry.content : {};
      const traceTabs = [
        { id: 'summary', label: 'Summary' },
        { id: 'payload', label: 'Payload' },
        { id: 'headers', label: 'Headers' },
        { id: 'response', label: 'Response' },
        { id: 'queries', label: 'Queries', count: resolveDetailBatchCount('queries') },
        { id: 'middleware', label: 'Middleware', count: resolveDetailBatchCount('middleware') },
        { id: 'models', label: 'Models', count: resolveDetailBatchCount('models') },
        { id: 'logs', label: 'Logs', count: resolveDetailBatchCount('logs') },
        { id: 'exceptions', label: 'Exceptions', count: resolveDetailBatchCount('exceptions') },
        { id: 'http', label: 'HTTP', count: resolveDetailBatchCount('http') },
        { id: 'cache', label: 'Cache', count: resolveDetailBatchCount('cache') },
        { id: 'other', label: 'Other', count: resolveDetailBatchCount('other') }
      ];
      const currentTab = traceTabs.some((tab) => tab.id === state.detailTab) ? state.detailTab : 'summary';
      const panels = {
        summary: [
          '<div class="detail-grid">',
          renderMetricBox('Request', [
            { label: 'Method', value: escapeHtml(content.method || '') },
            { label: 'Path', value: '<span class="mono">' + escapeHtml(content.uri || '') + '</span>' },
            { label: 'Status', value: escapeHtml(content.responseStatus || '') },
            { label: 'Duration', value: escapeHtml(formatDuration(getEntryDuration(entry))) }
          ]),
          renderMetricBox('Runtime', [
            { label: 'Hostname', value: escapeHtml(content.hostname || '') },
            { label: 'User', value: escapeHtml(content.userId || 'Anonymous') },
            { label: 'Memory', value: escapeHtml(content.memory === null || content.memory === undefined ? 'Unavailable' : String(content.memory)) },
            { label: 'Batch', value: '<span class="mono">' + escapeHtml(entry.batchId || '') + '</span>' }
          ]),
          renderMetricBox('Tags', [
            { label: 'Values', value: tagsHtml(entry.tags) || '<span class="activity-time">-</span>' }
          ]),
          renderMetricBox('Route middleware', [
            { label: 'Attached', value: escapeHtml(Array.isArray(content.middleware) && content.middleware.length > 0 ? content.middleware.join(', ') : 'None') }
          ]),
          '</div>'
        ].join(''),
        payload: detailJson(content.payload || {}, 'Payload Json'),
        headers: '<div class="detail-stack">' + detailJson(content.headers || {}, 'Request Header Json') + detailJson(content.responseHeaders || {}, 'Response Header Json') + '</div>',
        response: '<div class="detail-stack"><div class="detail-grid">' + renderMetricBox('Status', [{ label: 'Response status', value: statusBadgeHtml(content.responseStatus) || escapeHtml(content.responseStatus || '') }, { label: 'Duration', value: escapeHtml(formatDuration(getEntryDuration(entry))) }]) + '</div>' + (content.responseBody === undefined ? '<p class="trace-note">No response body was captured for this request.</p>' : detailJson(content.responseBody, 'Response Body Json')) + detailJson(content.responseHeaders || {}, 'Response Header Json') + '</div>',
        queries: renderDetailBatchPanel('queries'),
        middleware: renderDetailBatchPanel('middleware'),
        models: renderDetailBatchPanel('models'),
        logs: renderDetailBatchPanel('logs'),
        exceptions: renderDetailBatchPanel('exceptions'),
        http: renderDetailBatchPanel('http'),
        cache: renderDetailBatchPanel('cache'),
        other: renderDetailBatchPanel('other')
      };

      main.innerHTML = [
        '<a class="back-link" href="' + escapeHtml(buildEntriesHref({ type: state.entriesFilter.type, tag: state.entriesFilter.tag, batchId: state.entriesFilter.batchId, q: state.entriesFilter.q, fields: state.entriesFilter.fields, entriesPage: state.entriesPage })) + '" data-action="close-detail"><- Back to entries</a>',
        '<section class="panel detail-card">',
        '<div>' + (entry.type === 'request'
          ? '<span class="' + typeClass(entry) + '">' + escapeHtml(entryTypeLabel(entry)) + '</span> ' + statusBadgeHtml(content.responseStatus) + ' <span class="mono">' + escapeHtml(content.uri || '') + '</span> ' + tagsHtml(entry.tags)
          : '<span class="' + typeClass(entry) + '">' + escapeHtml(entryTypeLabel(entry)) + '</span> ' + tagsHtml(entry.tags)) + '</div>',
        '<div class="detail-meta"><span>UUID <span class="mono">' + escapeHtml(entry.uuid) + '</span></span><span>Batch <span class="mono">' + escapeHtml(entry.batchId || '-') + '</span></span><span>' + durationHtml(entry) + '</span><span>' + escapeHtml(new Date(Number(entry.createdAt)).toISOString()) + '</span></div>',
        '<div class="trace-tabs">',
        traceTabs.map((tab) => '<button type="button" class="trace-tab' + (tab.id === currentTab ? ' active' : '') + '" data-action="detail-tab" data-tab="' + escapeHtml(tab.id) + '">' + escapeHtml(tab.label) + (tab.count !== undefined ? ' (' + escapeHtml(tab.count) + ')' : '') + '</button>').join(''),
        '</div>',
        resolveDetailBatchQuery(currentTab)
          ? searchBarHtml('request', state.detailSearch, 'Search related entries')
          : searchBarHtml('detail-global', state.entriesFilter, 'Search all trace entries'),
        panels[currentTab] || panels.summary,
        '</section>'
      ].join('');
    };

    const statsCardsHtml = (stats) => {
      const total = Object.values(stats).reduce((sum, value) => sum + Number(value || 0), 0);
      const cards = [{ label: 'Total entries', value: total, meta: 'Stored trace entries.' }]
        .concat(Object.entries(stats).filter((pair) => Number(pair[1]) > 0).map((pair) => ({ label: pair[0], value: Number(pair[1]), meta: pair[0] === 'query' ? 'Captured queries.' : 'Captured ' + pair[0] + '.' })));
      return '<div class="stats-grid">' + cards.map((card) => '<section class="panel stat-card"><div class="stat-label">' + escapeHtml(card.label) + '</div><div class="stat-value">' + escapeHtml(card.value) + '</div><div class="stat-meta">' + escapeHtml(card.meta) + '</div></section>').join('') + '</div>';
    };

    const renderOverview = async (main) => {
      main.innerHTML = '<div class="panel empty">Loading trace overview...</div>';
      try {
        const results = await Promise.all([api('/stats'), api('/entries?perPage=8&page=1')]);
        const stats = results[0].stats;
        const recent = results[1];
        const recentRows = recent.data || [];
        const recentTable = recentRows.length === 0
          ? '<div class="empty">No trace entries recorded.</div>'
          : '<div class="table-wrap"><table><thead><tr><th>Type</th><th>Summary</th><th>Tags</th><th>Duration</th><th>Happened</th></tr></thead><tbody>' + recentRows.map((entry) => entryRowHtml(entry, false)).join('') + '</tbody></table></div>';
        const activityList = recentRows.length === 0
          ? '<div class="empty">No recent activity.</div>'
          : '<ul class="activity-list">' + recentRows.slice(0, 5).map((entry) => '<li class="activity-item"><div class="activity-head"><span class="' + typeClass(entry) + '">' + escapeHtml(entryTypeLabel(entry)) + '</span>' + durationHtml(entry) + '<span class="activity-time">' + escapeHtml(timeSince(entry.createdAt)) + '</span></div><div class="activity-summary">' + escapeHtml(entrySummaryText(entry)) + '</div></li>').join('') + '</ul>';

        main.innerHTML = [
          statsCardsHtml(stats),
          searchBarHtml('overview', { q: '', fields: [] }, 'Search trace data, then choose where to look'),
          '<div class="content-grid">',
          '<section class="panel">',
          '<div class="section-head"><div><h3>Recent entries</h3><p>Latest captured records.</p></div><button type="button" class="btn btn-primary" data-action="go-page" data-page="entries">Open entries</button></div>',
          recentTable,
          '</section>',
          '<div class="side-stack">',
          '<section class="panel">',
          '<div class="section-head"><div><h3>Actions</h3><p>Trace maintenance.</p></div></div>',
          '<div class="toolbar"><button type="button" class="btn btn-danger" data-action="clear-all">Clear entries</button><button type="button" class="btn btn-ghost" data-action="go-page" data-page="monitoring">Manage tags</button></div>',
          '</section>',
          '<section class="panel">',
          '<div class="section-head"><div><h3>Recent activity</h3><p>Latest captured events.</p></div></div>',
          activityList,
          '</section>',
          '</div>',
          '</div>'
        ].join('');
      } catch (error) {
        main.innerHTML = '<div class="panel empty">Error loading overview: ' + escapeHtml(error.message) + '</div>';
      }
    };

    const renderEntries = async (main) => {
      if (state.detail) {
        renderDetail(main);
        return;
      }

      main.innerHTML = '<div class="panel empty">Loading entries...</div>';
      try {
        const qs = new URLSearchParams({ page: String(state.entriesPage), perPage: '50' });
        if (state.entriesFilter.type) qs.set('type', state.entriesFilter.type);
        if (state.entriesFilter.tag) qs.set('tag', state.entriesFilter.tag);
        if (state.entriesFilter.batchId) qs.set('batchId', state.entriesFilter.batchId);
        if (state.entriesFilter.q) {
          qs.set('search', state.entriesFilter.q);
          if (state.entriesFilter.fields.length > 0) qs.set('searchFields', state.entriesFilter.fields.join(','));
        }

        const response = await api('/entries?' + qs.toString());
        const data = response.data || [];
        const total = Number(response.total || 0);
        const perPage = Number(response.perPage || 50);
        const totalPages = Math.max(1, Math.ceil(total / perPage));
        const rows = data.map((entry) => entryRowHtml(entry, true)).join('');

        main.innerHTML = [
          '<section class="panel">',
          '<div class="section-head"><div><h3>Entries</h3><p>Filter by type, tag, or batch.</p></div></div>',
          searchBarHtml('entries', state.entriesFilter, 'Search trace data'),
          '<div class="toolbar">',
          '<select id="f-type"><option value="">All types</option>' + ENTRY_TYPES.map((type) => '<option value="' + escapeHtml(type) + '"' + (state.entriesFilter.type === type ? ' selected' : '') + '>' + escapeHtml(type) + '</option>').join('') + '</select>',
          '<input id="f-tag" type="text" placeholder="Tag" value="' + escapeHtml(state.entriesFilter.tag) + '">',
          '<input id="f-batch" type="text" placeholder="Batch ID" value="' + escapeHtml(state.entriesFilter.batchId) + '">',
          '<button type="button" class="btn btn-ghost" data-action="clear-filters">Reset</button>',
          '</div>',
          data.length === 0 ? '<div class="empty">No entries match the current filter.</div>' : '<div class="table-wrap"><table><thead><tr><th>Type</th><th>Summary</th><th>Tags</th><th>Duration</th><th>Batch</th><th>Happened</th></tr></thead><tbody>' + rows + '</tbody></table></div>',
          '<div class="pagination"><span>Page ' + escapeHtml(state.entriesPage) + ' of ' + escapeHtml(totalPages) + ' · ' + escapeHtml(total) + ' total entries</span><div class="pagination-controls"><button type="button" data-action="page-prev"' + (state.entriesPage <= 1 ? ' disabled' : '') + '>Previous</button><button type="button" data-action="page-next"' + (state.entriesPage >= totalPages ? ' disabled' : '') + '>Next</button></div></div>',
          '</section>'
        ].join('');
      } catch (error) {
        const resetHtml = state.entriesFilter.q ? '<div><button type="button" class="btn btn-ghost" data-action="clear-search">Reset search</button></div>' : '';
        main.innerHTML = '<div class="panel empty">Error loading entries: ' + escapeHtml(error.message) + resetHtml + '</div>';
      }
    };

    const renderDetail = (main) => {
      if (!state.detail) {
        state = { ...state, detail: null, detailBatch: null, detailTab: 'summary' };
        renderEntries(main);
        return;
      }

      if (hasRequestTrace()) {
        renderRequestTrace(main);
        return;
      }

      const entry = state.detail;
      main.innerHTML = [
        '<a class="back-link" href="' + escapeHtml(buildEntriesHref({ type: state.entriesFilter.type, tag: state.entriesFilter.tag, batchId: state.entriesFilter.batchId, q: state.entriesFilter.q, fields: state.entriesFilter.fields, entriesPage: state.entriesPage })) + '" data-action="close-detail"><- Back to entries</a>',
        '<section class="panel detail-card">',
        searchBarHtml('detail-global', state.entriesFilter, 'Search all trace entries'),
        '<div><span class="' + typeClass(entry) + '">' + escapeHtml(entry.type) + '</span> ' + tagsHtml(entry.tags) + '</div>',
        '<div class="detail-meta"><span>UUID <span class="mono">' + escapeHtml(entry.uuid) + '</span></span><span>Batch <span class="mono">' + escapeHtml(entry.batchId || '-') + '</span></span><span>' + durationHtml(entry) + '</span><span>' + escapeHtml(new Date(Number(entry.createdAt)).toISOString()) + '</span></div>',
        '<div class="detail-stack">',
        renderEntryBody(entry),
        '</div>',
        '</section>'
      ].join('');
    };

    const renderMonitoring = async (main) => {
      main.innerHTML = '<div class="panel empty">Loading monitoring tags...</div>';
      try {
        const result = await api('/monitoring');
        const tags = result.tags || [];
        const monitoredQuery = String(state.monitoringQuery || '').toLowerCase();
        const visibleTags = tags.filter((tag) => String(tag).toLowerCase().indexOf(monitoredQuery) !== -1);
        main.innerHTML = [
          '<section class="panel">',
          '<div class="section-head"><div><h3>Monitoring tags</h3><p>Save the tags you filter by often so they stay one click away.</p></div></div>',
          searchBarHtml('monitoring', { q: state.monitoringQuery, fields: [] }, 'Search monitored tags'),
          '<div class="monitoring-wrap">',
          '<div class="tag-list">',
          tags.length === 0 ? '<span class="helper-text">No tags monitored yet. Add tags like auth, checkout, queue:emails, or nightly-sync to pin them here.</span>' : visibleTags.length === 0 ? '<span class="helper-text">No monitored tags match "' + escapeHtml(state.monitoringQuery) + '".</span>' : visibleTags.map((tag) => '<span class="tag-item"><a class="tag mono" data-action="filter-tag" data-tag="' + escapeHtml(tag) + '" href="' + escapeHtml(buildEntriesHref({ tag })) + '">' + escapeHtml(tag) + '</a><button type="button" class="tag-remove" data-action="remove-tag" data-tag="' + escapeHtml(tag) + '">x</button></span>').join(''),
          '</div>',
          '<p class="helper-text">Click a saved tag to filter the entries list by that exact tag. Because each tag is a real link, you can also open it in a new tab. Removing a saved tag only removes the shortcut here; it does not delete any trace entries.</p>',
          '<div class="toolbar" style="padding:0;margin-top:8px">',
          '<input id="new-tag" class="control" type="text" placeholder="Add tag, for example checkout">',
          '<button type="button" class="btn btn-primary" data-action="add-tag">Add tag</button>',
          '</div>',
          '</div>',
          '</section>'
        ].join('');
      } catch (error) {
        main.innerHTML = '<div class="panel empty">Error loading monitoring tags: ' + escapeHtml(error.message) + '</div>';
      }
    };

    const render = async (options = {}) => {
      const main = document.getElementById('main');
      if (!main) return;

      setPageCopy(state.page);
      updateThemeButton();
      const activeShortcut = activeEntryShortcut();
      document.querySelectorAll('[data-page]').forEach((button) => {
        button.classList.toggle('active', button.getAttribute('data-page') === state.page);
      });
      document.querySelectorAll('[data-action="type-shortcut"]').forEach((button) => {
        button.classList.toggle('active', button.getAttribute('data-type') === activeShortcut);
      });

      if (!options.skipSync) syncUrl(options.historyMode || 'replace');

      if (state.page === 'overview') await renderOverview(main);
      if (state.page === 'entries') await renderEntries(main);
      if (state.page === 'monitoring') await renderMonitoring(main);
    };

    const setPage = (page) => {
      state = { ...state, page, entriesPage: 1, detail: null, detailUuid: '', detailBatch: null, detailTab: 'summary' };
      syncUrl('push');
      render({ skipSync: true });
    };

    const setTypeShortcut = (type) => {
      state = { ...state, page: 'entries', detail: null, detailUuid: '', detailBatch: null, detailTab: 'summary', entriesPage: 1, entriesFilter: { ...state.entriesFilter, type } };
      syncUrl('push');
      render({ skipSync: true });
    };

    const filterByTag = (tag) => {
      state = { ...state, page: 'entries', detail: null, detailUuid: '', detailBatch: null, detailTab: 'summary', entriesPage: 1, entriesFilter: { ...state.entriesFilter, tag, batchId: '' } };
      syncUrl('push');
      render({ skipSync: true });
    };

    const syncFilters = () => {
      const typeInput = document.getElementById('f-type');
      const tagInput = document.getElementById('f-tag');
      const batchInput = document.getElementById('f-batch');
      state = {
        ...state,
        entriesPage: 1,
        entriesFilter: {
          type: typeInput && 'value' in typeInput ? String(typeInput.value || '') : '',
          tag: tagInput && 'value' in tagInput ? String(tagInput.value || '') : '',
          batchId: batchInput && 'value' in batchInput ? String(batchInput.value || '') : '',
          q: state.entriesFilter.q,
          fields: state.entriesFilter.fields
        }
      };
      render();
    };

    const readSearchForm = (form) => {
      const input = form.querySelector('input[name="q"]');
      const boxes = Array.from(form.querySelectorAll('input[name="field"]:checked'));
      return {
        q: input && 'value' in input ? String(input.value || '').trim().slice(0, SEARCH_MAX_LENGTH) : '',
        fields: parseSearchFields(boxes.map((box) => String(box.value || '')).join(','))
      };
    };

    const applySearch = (scope, search) => {
      if (scope === 'request') {
        state = { ...state, detailSearch: search };
        syncUrl('push');
        loadDetailBatchTab(state.detailTab, 1);
        return;
      }
      if (scope === 'monitoring') {
        state = { ...state, monitoringQuery: search.q };
        render();
        return;
      }
      if (scope === 'overview') {
        state = { ...state, page: 'entries', detail: null, detailUuid: '', detailBatch: null, detailTab: 'summary', entriesPage: 1, entriesFilter: { type: '', tag: '', batchId: '', q: search.q, fields: search.fields } };
        syncUrl('push');
        render({ skipSync: true });
        return;
      }
      if (scope === 'detail-global') {
        state = {
          ...state,
          page: 'entries',
          detail: null,
          detailUuid: '',
          detailBatch: null,
          detailTab: 'summary',
          entriesPage: 1,
          entriesFilter: { type: '', tag: '', batchId: '', q: search.q, fields: search.fields }
        };
        syncUrl('push');
        render({ skipSync: true });
        return;
      }
      state = { ...state, entriesPage: 1, entriesFilter: { ...state.entriesFilter, q: search.q, fields: search.fields } };
      syncUrl('push');
      render({ skipSync: true });
    };

    const clearAll = async () => {
      if (!window.confirm('Delete all trace entries?')) return;
      try {
        await api('/entries', { method: 'DELETE' });
        state = { ...state, detail: null, detailUuid: '', detailBatch: null, detailTab: 'summary', entriesPage: 1 };
        syncUrl('push');
        render({ skipSync: true });
      } catch (error) {
        window.alert(error.message);
      }
    };

    const showDetail = async (uuid, options = {}) => {
      const nextTab = options.tab || 'summary';
      const historyMode = options.historyMode || 'push';
      try {
        const detailResult = await api('/entries/' + encodeURIComponent(uuid));
        const entry = detailResult.entry;
        let detailBatch = null;
        if (entry.type === 'request' && entry.batchId) {
          const batch = await api('/batch/' + encodeURIComponent(entry.batchId) + '?countsOnly=true');
          detailBatch = createDetailBatchState(batch);
        }
        state = {
          ...state,
          detail: entry,
          detailUuid: entry.uuid || uuid,
          detailBatch,
          detailTab: nextTab,
          detailSearch: options.search || { q: '', fields: [] },
          page: 'entries'
        };
        syncUrl(historyMode);
        if (entry.type === 'request' && entry.batchId && resolveDetailBatchQuery(nextTab)) {
          await loadDetailBatchTab(nextTab, 1);
          return;
        }
        render({ skipSync: true });
      } catch (error) {
        window.alert(error.message);
      }
    };

    const closeDetail = (historyMode = 'push') => {
      state = { ...state, detail: null, detailUuid: '', detailBatch: null, detailTab: 'summary', page: 'entries' };
      syncUrl(historyMode);
      render({ skipSync: true });
    };

    const applyLocationState = async (historyMode = 'replace') => {
      const next = parseLocation();
      state = {
        ...state,
        page: next.page,
        entriesPage: next.entriesPage,
        entriesFilter: next.entriesFilter,
        detailUuid: next.detailUuid,
        detailTab: next.detailTab,
        detailSearch: next.detailSearch,
        detail: next.detailUuid && state.detail && state.detail.uuid === next.detailUuid ? state.detail : null,
        detailBatch: next.detailUuid && state.detail && state.detail.uuid === next.detailUuid ? state.detailBatch : null
      };
      if (next.detailUuid) {
        if (!state.detail || state.detail.uuid !== next.detailUuid) {
          await showDetail(next.detailUuid, {
            tab: next.detailTab,
            historyMode,
            search: next.detailSearch
          });
          return;
        }
        if (
          state.detail.type === 'request' &&
          state.detail.batchId &&
          resolveDetailBatchQuery(next.detailTab)
        ) {
          await loadDetailBatchTab(next.detailTab, 1);
          return;
        }
      }
      syncUrl(historyMode);
      render({ skipSync: true });
    };

    const loadDetailBatchTab = async (tab, page = 1) => {
      const detail = state.detail;
      if (!detail || detail.type !== 'request' || !detail.batchId) return;

      const query = resolveDetailBatchQuery(tab);
      if (!query) {
        state = { ...state, detailTab: tab };
        render();
        return;
      }

      const previous = detailBatchState();
      state = {
        ...state,
        detailTab: tab,
        detailBatch: {
          ...previous,
          scope: tab,
          page,
          perPage: DETAIL_BATCH_PAGE_SIZE,
          loading: true,
        },
      };
      render();

      try {
        const qs = new URLSearchParams({ page: String(page), perPage: String(DETAIL_BATCH_PAGE_SIZE) });
        if (query.type) qs.set('type', query.type);
        if (query.scope) qs.set('scope', query.scope);
        const search = state.detailSearch || { q: '', fields: [] };
        if (search.q) qs.set('search', search.q);
        if (search.q && search.fields.length > 0) qs.set('searchFields', search.fields.join(','));
        const batch = await api('/batch/' + encodeURIComponent(detail.batchId) + '?' + qs.toString());
        state = {
          ...state,
          detailTab: tab,
          detailBatch: createDetailBatchState(batch, tab, false),
          page: 'entries'
        };
        render();
      } catch (error) {
        state = {
          ...state,
          detailTab: tab,
          detailBatch: { ...previous, loading: false }
        };
        render();
        window.alert(error.message);
      }
    };

    const addTag = async () => {
      const input = document.getElementById('new-tag');
      const value = input && 'value' in input ? String(input.value || '').trim() : '';
      if (value === '') return;
      try {
        await api('/monitoring/' + encodeURIComponent(value), { method: 'POST' });
        render();
      } catch (error) {
        window.alert(error.message);
      }
    };

    const removeTag = async (tag) => {
      try {
        await api('/monitoring/' + encodeURIComponent(tag), { method: 'DELETE' });
        render();
      } catch (error) {
        window.alert(error.message);
      }
    };

    const copyText = async (text) => {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return;
      }

      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'absolute';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    };

    const copyCode = async (copyId, button) => {
      const payload = copyPayloads.get(copyId);
      if (typeof payload !== 'string') return;
      try {
        await copyText(payload);
        if (button instanceof HTMLElement) {
          button.dataset.copied = 'true';
          window.setTimeout(() => {
            if (button.dataset.copied === 'true') delete button.dataset.copied;
          }, 1200);
        }
      } catch (error) {
        window.alert(error.message || 'Failed to copy block');
      }
    };

    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target.closest('[data-action],[data-page],#theme-toggle') : null;
      if (!target) return;

      if (target.id === 'theme-toggle') {
        setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
        return;
      }

      if (target.hasAttribute('data-page') && !target.hasAttribute('data-action')) {
        setPage(String(target.getAttribute('data-page') || 'overview'));
        return;
      }

      const action = target.getAttribute('data-action');
      if (action === 'go-page') { setPage(String(target.getAttribute('data-page') || 'overview')); return; }
      if (action === 'type-shortcut') { setTypeShortcut(String(target.getAttribute('data-type') || '')); return; }
      if (action === 'filter-tag') {
        if (target instanceof HTMLAnchorElement && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)) return;
        event.preventDefault();
        filterByTag(String(target.getAttribute('data-tag') || ''));
        return;
      }
      if (action === 'detail-tab') {
        const tab = String(target.getAttribute('data-tab') || 'summary');
        if (Object.hasOwn(DETAIL_BATCH_SCOPE_BY_TAB, tab)) {
          loadDetailBatchTab(tab, 1);
          return;
        }
        state = { ...state, detailTab: tab };
        syncUrl('replace');
        render({ skipSync: true });
        return;
      }
      if (action === 'clear-all') { clearAll(); return; }
      if (action === 'show-detail') {
        if (target instanceof HTMLAnchorElement && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)) return;
        event.preventDefault();
        showDetail(String(target.getAttribute('data-uuid') || ''));
        return;
      }
      if (action === 'close-detail') {
        if (target instanceof HTMLAnchorElement && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)) return;
        event.preventDefault();
        closeDetail('push');
        return;
      }
      if (action === 'detail-batch-prev' || action === 'detail-batch-next') {
        const detailBatch = detailBatchState();
        const nextPage = action === 'detail-batch-prev' ? Math.max(1, detailBatch.page - 1) : detailBatch.page + 1;
        if (detailBatch.scope !== '') {
          loadDetailBatchTab(detailBatch.scope, nextPage);
        }
        return;
      }
      if (action === 'page-prev') { state = { ...state, entriesPage: Math.max(1, state.entriesPage - 1) }; render(); return; }
      if (action === 'page-next') { state = { ...state, entriesPage: state.entriesPage + 1 }; render(); return; }
      if (action === 'clear-filters') { state = { ...state, detail: null, detailUuid: '', detailBatch: null, detailTab: 'summary', entriesPage: 1, entriesFilter: { type: '', tag: '', batchId: '', q: '', fields: [] } }; syncUrl('push'); render({ skipSync: true }); return; }
      if (action === 'clear-search') { state = { ...state, entriesPage: 1, entriesFilter: { ...state.entriesFilter, q: '', fields: [] } }; syncUrl('push'); render({ skipSync: true }); return; }
      if (action === 'add-tag') { addTag(); return; }
      if (action === 'remove-tag') { removeTag(String(target.getAttribute('data-tag') || '')); return; }
      if (action === 'html-preview-tab') {
        const card = target.closest('[data-html-card]');
        if (card) {
          const tab = String(target.getAttribute('data-tab') || 'preview');
          card.querySelectorAll('[data-action="html-preview-tab"]').forEach((button) => {
            const active = button.getAttribute('data-tab') === tab;
            button.classList.toggle('active', active);
            button.setAttribute('aria-selected', active ? 'true' : 'false');
          });
          card.querySelectorAll('[data-panel]').forEach((panel) => {
            panel.hidden = panel.getAttribute('data-panel') !== tab;
          });
        }
        return;
      }
      if (action === 'copy-code') { copyCode(String(target.getAttribute('data-copy-id') || ''), target); }
    });

    document.addEventListener('input', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.id === 'f-tag' || target.id === 'f-batch') syncFilters();
    });

    document.addEventListener('change', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.id === 'f-type') syncFilters();
    });

    document.addEventListener('submit', (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const scope = form.getAttribute('data-search-form');
      if (!scope) return;
      event.preventDefault();
      applySearch(scope, readSearchForm(form));
    });

    window.addEventListener('popstate', () => {
      applyLocationState('replace');
    });

    if (state.detailUuid) {
      showDetail(state.detailUuid, {
        tab: state.detailTab,
        historyMode: 'replace',
        search: state.detailSearch
      });
    } else {
      lastSyncedUrl = buildUrlFromState();
      render({ skipSync: true });
    }
  })();
  </script>
</body>
</html>`;

const buildDashboardHtml = (basePath: string, projectName?: string): string => {
  const resolvedProjectName = projectName && projectName.trim() !== '' ? projectName : 'ZinTrust';
  const resolvedTitle = `ZinTrust Trace - ${resolvedProjectName}`;

  return DASHBOARD_DOCUMENT.replace('__TRACE_FAVICON__', encodeSvgDataUri(BRAND_SVG))
    .replace('__TRACE_TITLE__', resolvedTitle)
    .replace('__TRACE_LOGO__', BRAND_SVG)
    .replaceAll('__TRACE_PROJECT_NAME__', resolvedProjectName)
    .replace('__TRACE_SUN_ICON__', JSON.stringify(SUN_ICON))
    .replace('__TRACE_MOON_ICON__', JSON.stringify(MOON_ICON))
    .replace('__TRACE_COPY_ICON__', JSON.stringify(COPY_ICON))
    .replace('__TRACE_DISCLOSURE_ICON__', JSON.stringify(DISCLOSURE_ICON))
    .replace('__TRACE_JSON_REGEX__', JSON.stringify(JSON_HIGHLIGHT_PATTERN))
    .replace('__TRACE_SQL_REGEX__', JSON.stringify(SQL_HIGHLIGHT_PATTERN))
    .replace('__TRACE_BASE_PATH_LABEL__', basePath)
    .replace('__TRACE_BASE_PATH_JSON__', JSON.stringify(basePath));
};

export { buildDashboardHtml };
