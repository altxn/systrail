// Receipt-only overrides. The dashboard continues to use its existing theme.
export const RECEIPT_CSS = `
  :root {
    --page: 1080px; --pad: 32px; --bg: #fff; --text: #142320; --title: #102b24;
    --muted: #506360; --link: #106346; --ring: #006b49; --border: #d4e1db;
    --subtle: #f3f8f5; --ghost: #eaf3ee; --code: #e6f0ea; --selection: #bfebd7;
    --wash: #e5f5ed; --amber: #985000; --amber-fill: #ffc45d; --amber-ink: #513005;
    --signal: #146a47; --routine: #37836f; --other: #63749b; --ignored: #6d7775; --review: #a96000;
  }
  :root[data-theme="dark"] {
    --bg: #101917; --card: #162320; --text: #eff7f3; --title: #f2fcf7;
    --muted: #b1c5be; --link: #93e8be; --ring: #84e8bb; --border: #344942;
    --subtle: #192a25; --ghost: #223930; --code: #263c35; --selection: #275644;
    --wash: #163b30; --amber: #ffd28c; --signal: #88e5b5;
    --routine: #74c6ac; --other: #aab9ed; --ignored: #acb4b0; --review: #ffbb50;
  }
  html { scroll-padding-top: 84px; scrollbar-color: var(--muted) var(--bg); }
  body { font-variant-numeric: tabular-nums; }
  .bar { background: var(--bg); border-bottom: 0; backdrop-filter: none; }
  .bar-inner { grid-template-columns: auto minmax(0,1fr) auto; padding: 12px var(--pad); }
  .bar-content { grid-column: auto; grid-row: auto; }
  .bar .brand, .bar .file-menu > summary, .tools .btn.icon { min-height: 44px; }
  .bar .brand .wordmark { height: 22px; }
  .tools .btn.icon { width: 44px; }
  .receipt-label { color: var(--muted); font-size: 15px; padding-left: 16px; border-left: 1px solid var(--border); }
  .tools .file-menu button { min-height: 44px; }
  .settings-panel { max-width: calc(100vw - 48px); max-height: calc(100dvh - 90px); overflow: auto; }
  .settings-panel:has(input:focus-visible) .seg label:has(input:focus-visible) { outline: 2px solid var(--ring); }
  .ignore-feedback { flex-wrap: wrap; }
  .ignore-feedback [role=status] { flex: 1 1 170px; }
  main { max-width: var(--page); padding: 0 var(--pad) 32px; margin: auto; overflow-wrap: anywhere; }
  main [hidden] { display: none !important; }
  main :is(button,summary,a):focus-visible { outline: 3px solid var(--ring); outline-offset: 2px; }
  summary { display: flex; align-items: center; cursor: pointer; min-height: 44px; }
  main summary:hover, .ignore-record:hover, .manage-ignored:hover { background: var(--subtle); }
  h2 { font-size: 21px; font-weight: 680; letter-spacing: -.022em; }
  .verdict {
    display: flex; justify-content: space-between; align-items: center; gap: 36px;
    background: var(--wash); box-shadow: 0 0 0 100vmax var(--wash);
    clip-path: inset(0 -100vmax); padding: 38px 0;
  }
  .verdict-text { min-width: 0; }
  .verdict h1 { display: flex; align-items: center; gap: 15px; font-size: 46px; font-weight: 680; letter-spacing: -.04em; line-height: 1.12; }
  .verdict p { max-width: 54ch; margin-top: 12px; font-size: 18px; color: var(--text); text-wrap: balance; }
  .verdict .caveat { color: var(--muted); font-size: 14px; margin-top: 8px; }
  .caveat a { margin-left: 4px; font-weight: 600; }
  .marker { display: inline-grid; flex: none; place-items: center; width: 38px; height: 38px; font-size: 25px; letter-spacing: 0; border-radius: 50%; background: var(--muted); color: var(--bg); }
  [data-state="attention"] .marker { background: var(--amber-fill); color: var(--amber-ink); }
  [data-state="clean"] .marker { background: var(--signal); }
  .marker svg { width: 24px; height: 24px; stroke-width: 3; }
  .distribution { flex: 0 0 39%; min-width: 0; }
  .legend, .segments, .review-status, .session-line { display: flex; align-items: center; gap: 12px; }
  .legend, .session-line { justify-content: space-between; }
  .sum { font-size: 18px; }
  .legend { flex-wrap: wrap; gap: 6px 10px; }
  .segments { gap: 3px; margin: 12px 0; }
  .segments span { height: 13px; min-width: 3px; background: var(--part); }
  .segments span:first-child { border-radius: 3px 0 0 3px; }
  .segments span:last-child { border-radius: 0 3px 3px 0; }
  .segments span:only-child { border-radius: 3px; }
  .legend { font-size: 14px; }
  .legend span::before { content: ''; display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 6px; background: var(--part); }
  .part-review { --part: var(--review); }
  .part-routine { --part: var(--routine); }
  .part-other { --part: var(--other); }
  .part-ignored { --part: var(--ignored); }
  .decision-section { margin-top: 32px; }
  .decision-section h2 { margin-bottom: 8px; }
  .row-info { color: var(--muted); font-size: 14px; font-weight: 450; }
  .decision, .other, .more-review { border-bottom: 1px solid var(--border); }
  .open-decision, .other > summary { padding: 15px 2px; gap: 18px; }
  .open-decision::before, .other > summary::before { display: none; }
  .open-decision > svg, .other > summary svg { width: 18px; height: 18px; color: var(--muted); transition: transform .18s ease-out; }
  details[open] > .open-decision svg, .other[open] > summary svg { transform: rotate(90deg); }
  .row-copy, .row-info { display: grid; gap: 2px; min-width: 0; }
  .row-copy strong { font-size: 17px; letter-spacing: -.012em; font-weight: 650; }
  .row-copy > span { color: var(--muted); font-size: 15px; }
  .row-info { flex: none; margin-left: auto; justify-items: end; white-space: nowrap; }
  .priority, .skipped { color: var(--amber); font-weight: 580; }
  .other > summary { font-weight: 550; padding-block: 12px; }
  .other > summary svg { margin-left: auto; }
  .other .decision { margin-left: 20px; }
  .other .decision:last-child { border-bottom: none; }
  .decision-detail { padding: 16px 24px; background: var(--subtle); font-size: 15px; }
  .decision-detail > p, .group-undo p { max-width: 78ch; margin: 5px 0; }
  .decision-detail strong { margin-right: 6px; }
  .decision-detail summary { font-weight: 600; color: var(--link); }
  .sources ul, .missing { list-style: none; margin: 0; padding: 0; }
  .sources li { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: 1px solid var(--border); }
  .sources a { min-width: 0; padding: 11px 0; }
  .ignore-record, .manage-ignored { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; text-align: left; padding: 6px; font: inherit; font-size: 14px; color: var(--link); cursor: pointer; border: 0; background: none; text-decoration: underline; text-underline-offset: 4px; overflow-wrap: anywhere; }
  .sources .ignore-record { flex: none; }
  .cmd { display: flex; align-items: flex-start; gap: 8px; background: var(--code); padding: 10px; margin: 12px 0; border-radius: 6px; }
  .cmd pre { flex: 1; min-width: 0; margin: 0; padding: 10px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .cmd .copy { flex: none; min-height: 44px; }
  #no-automatic-undo { font-size: 14px; color: var(--muted); margin-top: 6px; }
  .missing { margin-bottom: 12px; }
  .review-status { margin: 20px 0; }
  .review-status small { font-size: 14px; color: var(--muted); }
  #solve { background: var(--text); color: var(--bg); white-space: nowrap; border-color: transparent; }
  #solve:hover { background: var(--link); }
  #solve:disabled { opacity: 1; background: var(--subtle); color: var(--muted); border-color: var(--border); }
  .tamper { color: var(--high); margin-top: 20px; }
  .session-details { margin-top: 32px; padding: 24px 0 15px; border-top: 1px solid var(--border); }
  .session-line { position: relative; flex-wrap: wrap; gap: 0 18px; margin-top: 6px; }
  .session-line details:not([open]) .facts { display: none; }
  .session-line details[open] { flex-basis: 100%; }
  .context, .context-agent { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 20px; min-width: 0; font-size: 15px; }
  .context-agent { gap: 7px; }
  .context .proj { padding: 0; border: 0; height: auto; font-size: 15px; }
  .context .proj span { overflow-wrap: anywhere; white-space: normal; }
  .session-details h2, .trust h2 { font-size: 17px; }
  .session-details summary, .coverage summary { font-size: 14px; color: var(--link); }
  .trust { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0,1fr); gap: 6%; padding: 20px 0; border-top: 1px solid var(--border); font-size: 15px; }
  .trust p { margin-top: 5px; }
  .skipped { display: flex; align-items: baseline; gap: 7px; font-size: 14px; font-weight: 450; }
  .skipped .ui-icon { align-self: flex-start; margin-top: 3px; }
  .raw-records { border-block: 1px solid var(--border); }
  .raw-records > summary { font-weight: 600; padding-block: 7px; }
  .raw-records .card { padding: 0; border: none; box-shadow: none; }
  .raw-records .area, .folded > details { padding: 10px 0; }
  .area > .card-head h2, .folded h2 { font-size: 16px; }
  .area > .card-head { flex-wrap: wrap; }
  .area .solve-area { margin-left: auto; }
  .finding, .timeline li { padding: 14px 0; border-top: 1px solid var(--border); }
  .finding:target, .timeline li:target { background: var(--target); }
  .finding-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
  .finding-head h3 { flex: 1 1 60%; min-width: 0; }
  .item-number, .observation-label, .meaning, .fact dt { color: var(--muted); font-size: 14px; }
  .finding .ignore { margin-left: auto; }
  ol.findings, .timeline ol { list-style: none; margin: 8px 0 0; padding: 0; }
  .facts, .timeline li { display: grid; grid-template-columns: 108px minmax(0,1fr); gap: 5px 14px; margin: 10px 0; }
  .fact { display: contents; }
  .fact dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .cause-tip dt { display: flex; gap: 6px; align-items: baseline; }
  mark { background: var(--selection); color: inherit; }
  .timeline code { white-space: pre-wrap; }
  .timeline .badge { white-space: normal; height: auto; }
  @media (max-width: 920px) {
    .verdict { display: block; padding: 28px 0; }
    .distribution { max-width: 520px; margin-top: 24px; }
    .verdict h1 { font-size: 38px; }
  }
  @media (max-width: 680px) {
    :root { --pad: 20px; }
    .bar-inner { padding-block: 7px; gap: 6px; }
    .bar-content { display: none; }
    .bar-inner { grid-template-columns: 1fr auto; }
    .bar .brand .wordmark { height: 20px; }
    .bar .file-menu > div { right: -38px; }
    .verdict h1 { font-size: 31px; gap: 10px; }
    .marker { width: 28px; height: 28px; font-size: 19px; }
    .marker svg { width: 19px; height: 19px; }
    .verdict p { font-size: 16px; }
    .sum { font-size: 16px; }
    .legend, .row-info { font-size: 13px; }
    .legend { gap: 6px 10px; }
    .segments { margin: 9px 0; }
    .segments span { height: 11px; }
    h2 { font-size: 19px; }
    .decision-section { margin-top: 24px; }
    .open-decision { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 5px 10px; }
    .row-info { grid-row: 2; display: flex; margin-left: 0; gap: 12px; }
    .open-decision > svg { grid-column: 2; grid-row: 1 / span 2; }
    .row-copy strong { font-size: 16px; }
    .decision-detail { padding: 12px; }
    .other .decision { margin-left: 8px; }
    .review-status, .cmd { flex-wrap: wrap; }
    .cmd pre { flex-basis: 100%; padding: 3px; }
    .session-line { display: block; }
    .context { margin-top: 14px; }
    .trust { grid-template-columns: minmax(0,1fr); gap: 18px; }
    .facts, .timeline li { grid-template-columns: minmax(0,1fr); }
    .fact dd { margin-bottom: 6px; }
    .bar .ignore-feedback, .ignore-feedback { left: 12px; right: 12px; max-width: none; }
  }
  @media (prefers-reduced-motion: reduce) { .open-decision > svg, .other > summary svg { transition: none; } }
  @media print {
    :root[data-theme] { --bg: white; --wash: white; --card: white; --text: #101917; --title: #101917; --subtle: #fff; --muted: #374840; --code: #eee; --link: #164838; --review: #a96000; --routine: #37836f; --other: #63749b; --ignored: #6d7775; --amber: #7c3e00; --signal: #116b42; --border: #aab9b2; color-scheme: light; }
    main { padding: 0; }
    button, .review-status, .open-decision svg, .other > summary svg, summary::before { display: none !important; }
    .marker, .legend, .segments { print-color-adjust: exact; }
    .group-undo:not([open]) { display: none; }
    .verdict { display: block; clip-path: none; box-shadow: none; padding: 0; }
    .verdict h1 { font-size: 30px; }
    .decision-detail, .finding-content { padding: 0; }
    .finding, .sources li, .decision, .timeline li { break-inside: avoid; }
    summary, .card-head, h2 { break-after: avoid; }
    .trust, .session-line { display: block; }
    .storage { margin-top: 16px; }
  }
`;
