// Shared look for the receipt and the dashboard, in the style of shadcn/ui but in plain
// CSS: neutral zinc greys, 1 px borders, soft shadows, the DM Sans font. Colour is kept for
// things that need attention (medium and high impact, a cause nobody explains, a skipped
// check); everything else is neutral. All text has at least 4.5:1 contrast against the
// surface it sits on, in both themes. Text buttons are 44 px high; icon buttons 44 x 44 px.
import { icon, iconSprite, disclosureMask } from './icons.js';
import { readFileSync } from 'node:fs';

// DM Sans (SIL Open Font License, see src/fonts/OFL.txt), Latin only, built into each page so
// a receipt looks the same when it is mailed or opened offline. Other scripts fall back to
// the system font.
const FONT = readFileSync(new URL('./fonts/dm-sans-latin.woff2', import.meta.url)).toString('base64');

export const THEME_CSS = `
  /* ${readFileSync(new URL('./fonts/OFL.txt', import.meta.url), 'utf8')} */
  @font-face { font-family: "DM Sans"; font-style: normal; font-weight: 100 1000; font-display: swap; src: url(data:font/woff2;base64,${FONT}) format("woff2"); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }
  :root {
    --bg: #ffffff; --card: #ffffff; --subtle: #fafafa; --hover: #fafafa; --text: #09090b; --title: #09090b; --muted: #64646c; --border: #e4e4e7;
    --code: #f4f4f5; --link: #09090b; --ring: #71717a; --high: #b91c1c; --high-bg: #fef2f2; --medium: #a14a07; --attention-bg: #fff7e6;
    --target: #fff7e6; --selection: #e4e4e7; --ghost: #f4f4f5; --logo-tile: #14181d; --logo-paper: #ffffff;
    --shadow-xs: 0 1px 2px 0 rgba(0, 0, 0, .05); --shadow-sm: 0 1px 3px 0 rgba(0, 0, 0, .08), 0 1px 2px -1px rgba(0, 0, 0, .08); --shadow-md: 0 8px 24px -4px rgba(0, 0, 0, .12), 0 2px 6px -2px rgba(0, 0, 0, .08);
    color-scheme: light;
  }
  :root[data-theme="dark"] {
    --bg: #09090b; --card: #111113; --subtle: #18181b; --hover: #18181b; --text: #dcdce0; --title: #b3b3b3; --muted: #a1a1aa; --border: #27272a;
    --code: #27272a; --link: #dcdce0; --ring: #a1a1aa; --high: #f87171; --high-bg: #3a1d1f; --medium: #fbbf24; --attention-bg: #33290f;
    --target: #2a2412; --selection: #3f3f46; --ghost: #27272a; --logo-tile: #f2f4f7; --logo-paper: #14181d;
    --shadow-xs: none; --shadow-sm: none; --shadow-md: 0 8px 24px -4px rgba(0, 0, 0, .6);
    color-scheme: dark;
  }
  /* Browser surfaces follow the palette: selection, caret, focus ring, link underline, numbers. */
  ::selection { background: var(--selection); color: var(--text); }
  input, textarea { caret-color: var(--text); }
  a { text-underline-offset: 0.22em; text-decoration-thickness: 1px; }
  :focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
  .num, .count, .time, time { font-variant-numeric: tabular-nums; }
`;

// One type scale for both pages: 24 page title, 18 card title, 16 body and item titles,
// 14 metadata, 12 small labels and badges. Weights: 400 text, 500 controls and badges,
// 600 titles. Labels sit in a muted colour in a fixed left column so values line up.
export const FOLDER = icon('folder');

export const DECISION_CSS = `
  :root { --page: 1056px; }
  :root[data-theme="dark"] { --bg: #141414; --card: #1b1b1b; --subtle: #212121; --border: #393939; --code: #202020; --text: #e2e2df; --title: #f2f2ef; --muted: #aaa9a7; }
  .decision-section h2 .ui-icon, #undo-summary h2 .ui-icon, .grp .ui-icon { width: 18px; height: 18px; color: var(--muted); }
  .decision-section h2 .ui-icon, #undo-summary h2 .ui-icon { margin-right: 8px; vertical-align: -.09em; }
  .grp .ui-icon { align-self: center; }
  .verdict { padding-bottom: 24px; border-bottom: 2px solid var(--text); }
  .verdict h1 { font-size: clamp(30px, 3vw, 44px); line-height: 1.12; font-weight: 500; letter-spacing: -.045em; }
  .verdict-context { margin: 8px 0 0; font-size: 17px; color: var(--muted); }
`;

export const BASE_CSS = `
  .proj { justify-self: start; display: inline-flex; align-items: center; gap: 6px; max-width: 100%; height: 26px; padding: 0 8px; border: 1px solid var(--border); border-radius: 6px; font-size: 14px; font-weight: 500; color: var(--text); white-space: nowrap; }
  .proj svg { width: 14px; height: 14px; flex: none; color: var(--muted); }
  .proj span { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  * { box-sizing: border-box; }
  body { font: 16px/1.55 "DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--bg); color: var(--text); margin: 0; -webkit-font-smoothing: antialiased; }
  h1, h2, h3 { margin: 0; font-weight: 600; text-wrap: balance; color: var(--title); }
  h1 { font-size: 24px; line-height: 1.25; letter-spacing: -0.025em; }
  h2 { font-size: 18px; line-height: 1.35; letter-spacing: -0.01em; }
  h3 { font-size: 16px; line-height: 1.45; }
  p { margin: 0; text-wrap: pretty; }
  a { color: var(--link); }
  strong, b { font-weight: 600; }
  code, pre, .mono { font-family: ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace; font-size: 14px; }
  .meta { font-size: 14px; color: var(--muted); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  /* Top bar: navigation on the left, the page's actions as icon buttons on the right. */
  .bar { position: sticky; top: 0; z-index: 10; background: color-mix(in srgb, var(--bg) 92%, transparent); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); border-bottom: 1px solid var(--border); }
  html { scrollbar-gutter: stable; }
  .bar-inner { display: grid; grid-template-columns: auto minmax(0,1fr) auto; align-items: center; gap: 8px 16px; max-width: var(--page); margin: 0 auto; padding: 8px 16px; }
  .bar-content { min-width: 0; }
  .bar .brand { height: 36px; }
  .file-menu { position: relative; font-size: 14px; }
  .file-menu > summary { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 10px; cursor: pointer; list-style: none; }
  .file-menu > summary::-webkit-details-marker { display: none; }
  .icon-symbols { position: absolute; width: 0; height: 0; overflow: hidden; pointer-events: none; }
  .ui-icon { display: inline-block; flex: none; vertical-align: -.16em; }
  summary { list-style: none; }
  summary::-webkit-details-marker { display: none; }
  summary::before, .open-decision::before {
    content: ''; display: inline-block; flex: none; width: 14px; height: 14px; margin-right: 6px;
    background-color: currentColor; mask: ${disclosureMask} center / contain no-repeat; vertical-align: -.14em;
  }
  details[open] > summary::before, .open-decision[aria-expanded="true"]::before { transform: rotate(90deg); }
  .file-menu > summary::before { order: 1; margin: 0; transform: rotate(90deg); }
  .file-menu[open] > summary::before { transform: rotate(-90deg); }
  .file-menu > div { position: absolute; right: 0; top: 100%; z-index: 12; display: grid; min-width: 180px; padding: 4px; background: var(--card); border: 1px solid var(--border); }
  .tools .file-menu button { justify-content: flex-start; height: 36px; min-height: 36px; padding: 0 10px; font-size: 14px; }
  @media (max-width: 900px) {
    .bar { position: static; }
    .bar-inner { grid-template-columns: 1fr auto; }
    .bar-content { grid-column: 1 / -1; grid-row: 2; }
  }
  .tools { display: flex; align-items: center; gap: 0; flex: none; }
  .tools .btn.icon { width: 36px; height: 36px; min-height: 36px; }
  .brand { display: flex; align-items: center; gap: 8px; margin: 0; flex: none; font-size: 16px; font-weight: 600; letter-spacing: -0.01em; color: var(--text); text-decoration: none; }
  .brand svg { width: 24px; height: 24px; flex: none; }
  .brand svg.wordmark { width: auto; height: 19px; margin-top: 2px; }
  /* One badge: impact, counts, warnings and states all share its height and type. */
  .badge { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px; border-radius: 6px; font-size: 12px; font-weight: 500; line-height: 1; white-space: nowrap; background: var(--code); color: var(--text); }
  .badge svg { width: 12px; height: 12px; }
  .badge .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .badge.high { background: var(--high-bg); color: var(--high); }
  .badge.medium, .badge.warn { background: var(--attention-bg); color: var(--medium); }
  .badge.count { min-width: 22px; justify-content: center; padding: 0 6px; font-variant-numeric: tabular-nums; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; box-shadow: var(--shadow-sm); }
  .card-head { display: flex; align-items: center; gap: 8px; }
  .card-head h2 { min-width: 0; }
  .card-head > .end { margin-left: auto; }
  footer { margin: 32px auto 0; color: var(--muted); font-size: 14px; text-align: center; max-width: 70ch; }
  @media print { .bar { display: none !important; } .card { box-shadow: none; } }
`;

// The Systrail logo (a receipt with a check), drawn with the theme's colours.
export const LOGO = '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="var(--logo-tile)"/><path d="M17 13h28v35l-4.67-3-4.66 3-4.67-3-4.67 3-4.66-3L17 48z" fill="var(--logo-paper)"/><path d="M23 22h16M23 29h16M23 36h9" stroke="var(--logo-tile)" stroke-width="3" stroke-linecap="round"/><circle cx="46" cy="46" r="10.5" fill="#22a559" stroke="var(--logo-tile)" stroke-width="3.5"/><path d="M41.3 46.2l3.1 3.1 6.1-6.3" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// "Systrail" in Bricolage Grotesque (weight 750, as in the README), as one path so the
// pages need no extra font for it.
export const WORDMARK = '<svg class="wordmark" viewBox="31 -727 3312 893" aria-hidden="true"><path fill="currentColor" d="M310 14Q243 14 191-1Q139-15 103-43Q67-71 49-111Q31-152 31-204L170-240Q171-194 190-164Q210-135 243-122Q277-108 318-108Q355-108 381-117Q408-126 422-142Q437-158 437-178Q437-203 418-219Q399-235 366-246Q333-257 291-268Q245-279 201-293Q156-308 120-330Q83-351 62-386Q40-421 40-474Q40-536 71-581Q103-625 161-650Q219-674 297-674Q378-674 438-648Q498-623 531-575Q564-526 561-458L422-429Q422-460 414-483Q406-506 390-522Q373-538 349-546Q325-554 294-554Q259-554 235-545Q211-536 198-521Q186-505 186-485Q186-461 205-446Q224-430 257-419Q290-409 333-398Q376-387 420-373Q464-359 502-337Q539-314 562-277Q585-241 585-184Q585-121 552-77Q518-32 457-9Q395 14 310 14ZM831 166Q797 166 759 160Q720 154 684 141Q648 128 620 108L658-37Q693-3 739 12Q784 27 824 27Q876 27 911 7Q945-14 962-55Q980-96 981-155L984-247L969-247Q964-178 943-135Q921-91 886-71Q851-50 804-50Q747-50 709-79Q671-108 652-166Q633-224 633-310L633-527L785-527L785-348Q785-260 804-220Q824-180 865-180Q887-180 904-192Q921-203 933-226Q945-249 951-282Q957-316 957-360L957-527L1109-527L1109-149Q1109-93 1099-44Q1088 4 1067 43Q1045 81 1012 109Q979 137 934 151Q889 166 831 166ZM1405 14Q1352 14 1308 4Q1264-7 1231-28Q1199-49 1180-83Q1162-116 1161-162L1288-188Q1291-159 1306-138Q1321-118 1348-107Q1374-96 1412-96Q1449-96 1473-108Q1497-120 1497-146Q1497-161 1486-171Q1475-181 1451-189Q1427-196 1388-205Q1343-216 1303-228Q1263-239 1232-257Q1202-275 1185-303Q1167-331 1167-373Q1167-425 1195-462Q1223-499 1274-520Q1325-541 1394-541Q1457-541 1508-522Q1559-504 1590-465Q1621-427 1622-366L1494-342Q1494-370 1481-389Q1468-409 1444-419Q1421-429 1390-429Q1352-429 1331-416Q1310-403 1310-381Q1310-364 1323-353Q1336-342 1363-334Q1389-327 1427-318Q1464-311 1501-300Q1539-290 1570-272Q1602-254 1621-225Q1640-196 1640-150Q1640-100 1613-63Q1585-26 1533-6Q1480 14 1405 14ZM1893 12Q1802 12 1759-35Q1715-82 1715-182L1715-407L1650-407L1651-513L1675-513Q1723-517 1744-540Q1765-563 1770-611L1776-645L1864-645L1864-527L1990-527L1990-403L1864-403L1864-193Q1864-156 1882-140Q1900-124 1930-124Q1946-124 1963-128Q1979-132 1992-140L1992-3Q1961 7 1936 9Q1912 12 1893 12ZM2047 0L2047-269L2047-527L2177-527L2176-326L2189-326Q2196-404 2214-451Q2232-497 2263-518Q2293-539 2335-539Q2349-539 2364-535Q2380-532 2397-525L2390-358Q2370-368 2351-373Q2331-378 2315-378Q2279-378 2254-360Q2229-341 2216-306Q2202-270 2200-218L2200 0L2047 0ZM2556 14Q2514 14 2479-1Q2444-17 2423-49Q2402-81 2402-132Q2402-179 2420-209Q2438-239 2470-257Q2502-275 2544-286Q2585-296 2632-304Q2676-312 2700-317Q2723-323 2733-331Q2743-340 2743-357Q2743-386 2721-404Q2700-421 2661-421Q2636-421 2613-412Q2590-403 2574-383Q2559-362 2556-327L2420-349Q2425-403 2446-440Q2468-476 2503-499Q2537-521 2579-531Q2621-541 2666-541Q2743-541 2793-513Q2843-486 2868-432Q2892-379 2892-299L2892-208Q2892-174 2893-139Q2894-104 2895-69Q2896-35 2897 0L2763 0Q2762-32 2761-68Q2760-103 2759-142L2748-142Q2740-99 2714-64Q2688-28 2648-7Q2608 14 2556 14ZM2620-97Q2638-97 2659-104Q2679-111 2697-126Q2715-141 2728-164Q2740-188 2744-221L2743-267L2768-268Q2756-255 2735-247Q2714-239 2690-235Q2666-231 2641-226Q2617-221 2597-214Q2577-206 2565-193Q2552-180 2552-157Q2552-129 2572-113Q2591-97 2620-97ZM2962 0L2962-527L3115-527L3115 0L2962 0ZM3038-581Q2994-581 2971-600Q2947-619 2947-654Q2947-690 2971-709Q2994-727 3038-727Q3083-727 3106-709Q3130-690 3130-654Q3130-619 3106-600Q3083-581 3038-581ZM3191 0L3191-705L3343-705L3343 0L3191 0Z"/></svg>';

export const BUTTON_CSS = `
  .btn { font: inherit; font-size: 14px; font-weight: 500; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 0 16px; border: 1px solid var(--border); border-radius: 8px; background: var(--card); color: var(--text); cursor: pointer; white-space: nowrap; box-shadow: var(--shadow-xs); transition: background-color 120ms ease-out, color 120ms ease-out; }
  .btn svg { flex: none; }
  .btn.icon { width: 44px; height: 44px; padding: 0; line-height: 0; }
  .btn:hover { background: var(--ghost); }
  .btn:active { background: var(--code); }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .btn.ghost { border-color: transparent; background: transparent; color: var(--muted); box-shadow: none; }
  .btn.ghost:hover { background: var(--ghost); color: var(--text); }
  .btn.ghost.done { color: var(--text); }
  .tools .btn svg { width: 18px; height: 18px; }
  .toolbar { display: flex; gap: 8px; align-items: flex-start; }
  /* Text buttons in one group share the width of the longest label. */
  .btn-group { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; }
  @media (prefers-reduced-motion: reduce) { .btn { transition: none; } }
  @media (max-width: 640px) {
    .toolbar { width: 100%; }
    .btn-group { grid-auto-flow: row; flex: 1; }
    .btn-group .btn { width: 100%; }
  }
`;

// Date format, chosen in the top bar and remembered in this browser. Times are written
// into the page as <time datetime="..." data-t="datetime|time"> and formatted here, so
// the choice applies to the receipt and the dashboard alike.
export const DATE_FORMATS = [
  ['auto', 'Automatic (browser language)'],
  ['dmy', '31.12.2026 23:59'],
  ['mdy', '12/31/2026 11:59 PM'],
  ['ymd', '2026-12-31 23:59'],
];

// Settings: one gear button at the top right opens a small panel with the theme and the
// date format. Both are remembered in this browser and shared by every Systrail page.
export const DATE_CSS = `
  .settings { position: relative; }
  .settings-panel { position: absolute; right: 0; top: calc(100% + 8px); z-index: 20; width: 296px; display: grid; gap: 16px; padding: 16px; background: var(--card); border: 1px solid var(--border); border-radius: 12px; box-shadow: var(--shadow-md); }
  .settings-panel { max-width: calc(100vw - 32px); max-height: calc(100dvh - 72px); overflow: auto; }
  .settings-panel:has(.ignored-settings[open]) { width: 380px; }
  .ignored-settings { min-width: 0; border-top: 1px solid var(--border); padding-top: 8px; }
  .ignored-settings > summary { display: flex; align-items: center; gap: 8px; height: 36px; font-weight: 500; font-size: 14px; cursor: pointer; }
  #ignored-count { margin-left: auto; color: var(--muted); }
  #ignored-list { list-style: none; margin: 8px 0 0; padding: 0; }
  #ignored-list li { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 8px; border-top: 1px solid var(--border); padding: 8px 0; font-size: 14px; overflow-wrap: anywhere; }
  #ignored-list small { display: block; color: var(--muted); }
  #ignored-list button, .ignore-feedback button { min-height: 36px; padding: 0 10px; }
  .ignore-feedback { position: fixed; z-index: 25; bottom: 20px; right: 20px; max-width: min(460px,calc(100vw - 40px)); display: flex; align-items: center; gap: 10px; padding: 12px 14px; border: 1px solid var(--ring); border-radius: 8px; background: var(--card); color: var(--text); box-shadow: var(--shadow-md); font-size: 14px; }
  .ignore-feedback[hidden], .ignore-feedback button[hidden] { display: none; }
  .ignore-feedback [role=status] { min-width: 0; overflow-wrap: anywhere; }
  .ignore-feedback [role=status] span { display: block; color: var(--muted); max-height: 5em; overflow: auto; }
  @media print { .ignore-feedback { display: none !important; } }
  .settings-panel[hidden] { display: none; }
  .settings-panel .set-label { display: block; margin: 0 0 8px; padding: 0; font-size: 14px; color: var(--muted); }
  .settings-panel fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
  .seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 3px; border-radius: 10px; background: var(--code); }
  .seg label { position: relative; }
  .seg input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
  .seg span { display: flex; align-items: center; justify-content: center; height: 36px; border-radius: 7px; font-size: 14px; font-weight: 500; color: var(--muted); }
  .seg input:checked + span { background: var(--bg); color: var(--text); box-shadow: var(--shadow-sm); border: 1px solid var(--border); }
  .seg input:hover + span { color: var(--text); }
  .seg input:focus-visible + span { outline: 2px solid var(--ring); outline-offset: 2px; }
  .settings-panel select { font: inherit; font-size: 14px; height: 44px; width: 100%; padding: 0 12px; border: 1px solid var(--border); border-radius: 8px; background: transparent; color: var(--text); cursor: pointer; box-shadow: var(--shadow-xs); }
  .settings-panel select option { background: var(--card); color: var(--text); }
  .settings-panel select:hover { background: var(--hover); }
`;

export function siteHeader({ dashboardHref, content, actions = '', menuLabel, menuItems }) {
  const brand = dashboardHref
    ? `<a class="brand" href="${dashboardHref}" title="All sessions" aria-label="Systrail · All sessions">${WORDMARK}</a>`
    : `<span class="brand">${WORDMARK}<span class="sr">Systrail</span></span>`;
  return `${iconSprite}<header class="bar"><div class="bar-inner">${brand}
    <div class="bar-content">${content}</div>
    <div class="tools">${actions}<details class="file-menu"><summary>${menuLabel}</summary><div>${menuItems}</div></details>${settingsMenu()}</div>
  </div></header>
  <aside class="ignore-feedback" id="ignore-feedback" hidden>
    <div id="ignore-message" role="status" aria-live="polite" aria-atomic="true"><strong></strong><span></span></div>
    <button class="btn" type="button" id="undo-ignore" aria-describedby="ignore-message">${icon('undo-2')}Undo</button><button class="btn ghost" type="button" id="dismiss-ignore" aria-label="Dismiss notification">${icon('x')}</button>
  </aside>`;
}

function settingsMenu() {
  return `<div class="settings">
    <button type="button" class="btn icon ghost" id="settings" title="Settings" aria-label="Settings" aria-expanded="false" aria-controls="settings-panel">${icon('settings')}</button>
    <div class="settings-panel" id="settings-panel" role="dialog" aria-label="Settings" hidden>
      <fieldset><legend class="set-label">Theme</legend><div class="seg">${[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([value, label]) => `<label><input type="radio" name="theme" value="${value}"><span>${label}</span></label>`).join('')}</div></fieldset>
      <label><span class="set-label">Date and time</span><select id="datefmt">${DATE_FORMATS.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></label>
      <details class="ignored-settings" id="ignored-settings">
        <summary>Ignored changes <span id="ignored-count">0</span></summary>
        <p class="meta">Saved in this browser. Stop ignoring a change to show it in matching sessions again.</p>
        <ul id="ignored-list"></ul><p class="meta" id="ignored-empty">No ignored changes.</p>
      </details>
    </div>
  </div>`;
}

// Runs in <head> before the page draws, so a saved theme does not flash.
export const THEME_HEAD = `<script>
  (function () {
    var saved = null;
    try { saved = localStorage.getItem('systrail-theme'); } catch (e) {}
    saved = saved || document.documentElement.dataset.defaultTheme;
    var dark = saved === 'dark' || saved === 'light' ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  })();
</script>`;

export const SETTINGS_SCRIPT = `
  (function () {
    var THEME_KEY = 'systrail-theme';
    var button = document.getElementById('settings'), panel = document.getElementById('settings-panel');
    if (!button || !panel) return;
    var media = window.matchMedia('(prefers-color-scheme: dark)');
    function choice() { var v = null; try { v = localStorage.getItem(THEME_KEY); } catch (e) {} return v || document.documentElement.dataset.defaultTheme || 'system'; }
    function applyTheme() {
      var c = choice();
      document.documentElement.dataset.theme = (c === 'system' ? media.matches : c === 'dark') ? 'dark' : 'light';
      panel.querySelectorAll('input[name="theme"]').forEach(function (r) { r.checked = r.value === c; });
    }
    panel.querySelectorAll('input[name="theme"]').forEach(function (r) {
      r.addEventListener('change', function () {
        try { localStorage.setItem(THEME_KEY, r.value); } catch (e) {}
        applyTheme();
      });
    });
    if (media.addEventListener) media.addEventListener('change', applyTheme);
    window.addEventListener('storage', function (e) { if (e.key === THEME_KEY) applyTheme(); });
    applyTheme();
    function setOpen(open) {
      panel.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
    }
    const fileMenu = document.querySelector('.file-menu');
    button.addEventListener('click', function () { setOpen(panel.hidden); });
    document.addEventListener('click', function (e) { if (!fileMenu.contains(e.target) || e.target.closest('.file-menu button')) fileMenu.open = false; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && fileMenu.open) { fileMenu.open = false; fileMenu.querySelector('summary').focus(); } });
    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-manage-ignored]')) {
        setOpen(true);
        const rules = document.getElementById('ignored-settings');
        rules.open = true;
        rules.querySelector('summary').focus();
      } else if (!panel.hidden && !e.composedPath().includes(panel) && !e.composedPath().includes(button)) {
        setOpen(false);
      }
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { setOpen(false); button.focus(); } });
  })();
`;

export const DATE_SCRIPT = `
  var DATE_KEY = 'systrail-date';
  function dateFormat() { try { return localStorage.getItem(DATE_KEY) || 'auto'; } catch (e) { return 'auto'; } }
  function pad2(n) { return String(n).padStart(2, '0'); }
  // kind "time" is a clock time with seconds (commands); "datetime" is a date and a time;
  // "short" leaves out what is plain from today: only the time today, no year this year.
  function formatTime(iso, kind) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var fmt = dateFormat(), now = new Date();
    var today = kind === 'short' && d.toDateString() === now.toDateString();
    var thisYear = kind === 'short' && d.getFullYear() === now.getFullYear();
    if (fmt === 'auto') {
      if (kind === 'time') return d.toLocaleTimeString(undefined, { timeStyle: 'medium' });
      if (today) return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      if (thisYear) return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      if (kind === 'short') return d.toLocaleDateString(undefined, { dateStyle: 'medium' });
      return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    }
    var h = d.getHours(), m = pad2(d.getMinutes()), s = kind === 'time' ? ':' + pad2(d.getSeconds()) : '';
    var clock = fmt === 'mdy' ? ((h % 12) || 12) + ':' + m + s + (h < 12 ? ' AM' : ' PM') : pad2(h) + ':' + m + s;
    if (kind === 'time' || today) return clock;
    var date = fmt === 'dmy' ? pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + d.getFullYear()
      : fmt === 'mdy' ? (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear()
      : d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    if (thisYear) {
      var day = fmt === 'dmy' ? pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.'
        : fmt === 'mdy' ? (d.getMonth() + 1) + '/' + d.getDate()
        : pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
      return day + ' ' + clock;
    }
    return kind === 'short' ? date : date + ' ' + clock;
  }
  function applyDates() {
    document.querySelectorAll('time[data-t]').forEach(function (t) {
      var text = formatTime(t.getAttribute('datetime'), t.dataset.t);
      if (text) t.textContent = text;
      if (t.dataset.t === 'short') t.title = formatTime(t.getAttribute('datetime'), 'datetime');
    });
  }
  function setupDates(onChange) {
    var select = document.getElementById('datefmt');
    if (select) {
      select.value = dateFormat();
      select.addEventListener('change', function () {
        try { localStorage.setItem(DATE_KEY, select.value); } catch (e) {}
        applyDates();
        if (onChange) onChange();
      });
    }
    window.addEventListener('storage', function (e) {
      if (e.key !== DATE_KEY) return;
      if (select) select.value = dateFormat();
      applyDates();
      if (onChange) onChange();
    });
    applyDates();
  }
`;

// "Solved": the user has looked at a session's changes and dealt with them. The pages are
// plain files that cannot write to disk, so the mark is kept in this browser (localStorage,
// shared by the receipt and the dashboard) and never leaves it.
export const SOLVED_SCRIPT = `
  var SOLVED_KEY = 'systrail-solved';
  function solvedMap() { try { return JSON.parse(localStorage.getItem(SOLVED_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function isSolved(id) { return Boolean(solvedMap()[id]); }
  function setSolved(id, on) {
    var map = solvedMap();
    if (on) map[id] = new Date().toISOString(); else delete map[id];
    try { localStorage.setItem(SOLVED_KEY, JSON.stringify(map)); } catch (e) {}
  }
`;

// The solved mark on one area or one dashboard row: a 44 x 44 button holding a 28 px box
// that fills in when solved.
export const CHECK_BOX = `<span class="check-box" aria-hidden="true">${icon('check')}</span>`;
export const SOLVED_CSS = `
  .btn.box-btn, .btn.box-btn:hover, .btn.box-btn:active, .btn.box-btn[aria-pressed="true"] { background: transparent; border-color: transparent; }
  .check-box { display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; border: 1px solid var(--border); border-radius: 6px; color: var(--muted); background: var(--card); box-shadow: var(--shadow-xs); }
  .check-box svg { width: 14px; height: 14px; }
  .box-btn:hover .check-box { border-color: var(--ring); color: var(--text); }
  .box-btn[aria-pressed="true"] .check-box { background: var(--text); border-color: var(--text); color: var(--card); }
  .solve { gap: 8px; }
  .solve[aria-pressed="true"] { border-color: transparent; background: var(--code); color: var(--text); }
  .solve svg { width: 16px; height: 16px; }
`;

// "Ignore": hide one kind of low or medium impact change (the same item in the same place,
// for example VS Code updating itself) from every receipt and the dashboard. High impact
// changes can never be ignored. Like "solved", the list lives in this browser only.
export const IGNORE_TIP = 'Ignore this in every receipt, now and in the future: the same item in the same place is moved to "Ignored" and no longer counts on the dashboard. Only for low and medium impact. Manage saved rules in Settings → Ignored changes.';

export const IGNORE_SCRIPT = `
  var IGNORE_KEY = 'systrail-ignore';
  function ignoreMap() {
    try {
      var entries = JSON.parse(localStorage.getItem(IGNORE_KEY));
      return entries && typeof entries === 'object' && !Array.isArray(entries) ? entries : {};
    } catch (e) { return {}; }
  }
  function isIgnored(key) { return Boolean(ignoreMap()[key]); }
  function setIgnored(key, title, on) {
    var map = ignoreMap();
    if (on) map[key] = { title: title, at: new Date().toISOString() }; else delete map[key];
    try { localStorage.setItem(IGNORE_KEY, JSON.stringify(map)); }
    catch (e) { return false; }
    window.dispatchEvent(new Event('systrail-ignore-change'));
    return true;
  }

  var ignoredRules = document.getElementById('ignored-list');
  var ignoreNotice = document.getElementById('ignore-feedback');
  var undoIgnore = document.getElementById('undo-ignore');
  var lastIgnoreSource;
  function renderIgnoreList() {
    const entries = Object.entries(ignoreMap()).sort((a, b) => String(b[1]?.at || '').localeCompare(String(a[1]?.at || '')));
    document.getElementById('ignored-count').textContent = entries.length;
    document.getElementById('ignored-empty').hidden = entries.length > 0;
    ignoredRules.replaceChildren();
    for (const [key, entry] of entries) {
      const parts = key.split('|');
      const title = String(entry?.title || parts.slice(2).join('|') || key);
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = title;
      const scope = document.createElement('small');
      scope.textContent = key.startsWith('file-pattern|') ? 'Pattern · new verified status files only' : parts.slice(0, 2).filter(Boolean).join(' · ');
      name.append(scope);
      const restore = document.createElement('button');
      restore.type = 'button'; restore.className = 'btn';
      restore.innerHTML = ${JSON.stringify(icon('eye'))};
      restore.append('Stop ignoring');
      restore.setAttribute('aria-label', 'Stop ignoring ' + title);
      restore.addEventListener('click', function () {
        changeIgnore(key, title, false);
        (ignoredRules.querySelector('button') || document.querySelector('#ignored-settings summary')).focus({preventScroll:true});
      });
      li.append(name, restore);
      ignoredRules.append(li);
    }
  }

  function changeIgnore(key, title, on) {
    const source = document.activeElement;
    const saved = setIgnored(key, title, on);
    ignoreNotice.hidden = false;
    undoIgnore.hidden = !saved || !on;
    undoIgnore.dataset.key = key;
    undoIgnore.dataset.title = title;
    ignoreNotice.querySelector('strong').textContent = saved ? (on ? 'Ignored in this browser' : 'Change restored') : 'Could not save this preference';
    ignoreNotice.querySelector('[role=status] span').textContent = saved ? title : 'Check that this page can use browser storage.';
    if (saved && on) {
      lastIgnoreSource = source;
      if (!source.isConnected || !source.getClientRects().length) undoIgnore.focus({preventScroll:true});
    }
  }
  undoIgnore.addEventListener('click', function () {
    changeIgnore(undoIgnore.dataset.key, undoIgnore.dataset.title, false);
    const target = lastIgnoreSource?.getClientRects().length ? lastIgnoreSource : document.getElementById('dismiss-ignore');
    target.focus({preventScroll:true});
  });
  document.getElementById('dismiss-ignore').addEventListener('click', function () {
    ignoreNotice.hidden = true;
    (lastIgnoreSource?.getClientRects().length ? lastIgnoreSource : document.getElementById('settings')).focus({preventScroll:true});
  });
  window.addEventListener('systrail-ignore-change', renderIgnoreList);
  function syncIgnoreRules() {
    if (!undoIgnore.hidden && !isIgnored(undoIgnore.dataset.key)) ignoreNotice.hidden = true;
    window.dispatchEvent(new Event('systrail-ignore-change'));
  }
  window.addEventListener('storage', function (e) { if (e.key === IGNORE_KEY || e.key === null) syncIgnoreRules(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) syncIgnoreRules(); });
  renderIgnoreList();
`;

// The same key in Node (receipt, dashboard data) and in the page: area, place and item.
export const ignoreKey = (area, row) => `${area}|${row.group ?? ''}|${row.name}`;
