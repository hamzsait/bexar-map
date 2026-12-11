/*!
 * SAISD board election results by precinct — https://github.com/hamzsait/bexar-map (SAISD/)
 *
 * Embed with:
 *   <div id="saisd-root"></div>
 *   <script src="https://hamzsait.github.io/bexar-map/SAISD/saisd.js"></script>
 * Optional on the div: data-year="2023" (default: latest), data-title="...", data-header="off".
 *
 * Data: saisd-data.json next to this file (built by scripts/build-saisd.py).
 * Same state rules as the main map: one canvas for precincts, one highlighted
 * precinct at a time, and switching year/race rebuilds the layer from scratch.
 */
(function () {
  var LEAFLET_CSS = { href: "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", integrity: "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" };
  var LEAFLET_JS  = { src:  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",  integrity: "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" };

  var me = document.currentScript || (function () { var s = document.getElementsByTagName("script"); return s[s.length - 1]; })();
  var HERE = me && me.src ? me.src.replace(/\/[^\/]*$/, "") : ".";
  function here(p) { return HERE.replace(/\/$/, "") + "/" + p; }

  var root = document.getElementById("saisd-root") || (function () {
    var d = document.createElement("div"); d.id = "saisd-root"; me.parentNode.insertBefore(d, me); return d;
  })();
  if (root.getAttribute("data-sd-loaded")) return;
  root.setAttribute("data-sd-loaded", "1");

  var INK = "#1a1a1a", RED = "#ec1f27", RED_DARK = "#c4161d", MUTED = "#666666";
  // Candidate colors by finish (winner first). Red is reserved for the brand/outlines.
  var CAND_COLORS = ["#1d4ed8", "#f59e0b", "#059669", "#7c3aed"], TIE = "#8a8a8a";

  var CSS = [
    "#sd-wrap { font-family: inherit; color:#fff; background:" + RED + "; border-radius:20px; padding:18px; box-sizing:border-box; width:100%; line-height:1.35; text-align:left; }",
    "#sd-wrap *, #sd-wrap *::before, #sd-wrap *::after { box-sizing:border-box; }",
    "#sd-wrap .sd-header { display:flex; align-items:center; gap:16px; margin:0 0 16px; }",
    "#sd-wrap .sd-logo { flex:0 0 88px; width:88px; height:88px; border-radius:50%; background:#fff; display:flex; align-items:center; justify-content:center; box-shadow:0 2px 8px rgba(0,0,0,.18); }",
    "#sd-wrap .sd-logo img { width:70px; height:auto; display:block; margin:0; }",
    "#sd-wrap .sd-title { font-size:26px; font-weight:800; letter-spacing:-.01em; line-height:1.15; text-transform:uppercase; color:#fff; }",
    "#sd-wrap .sd-sub { font-size:14px; font-weight:500; margin-top:3px; color:#fff; }",
    "#sd-wrap .sd-row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin:0 0 10px; }",
    "#sd-wrap .sd-label { font-size:13px; font-weight:700; text-transform:uppercase; letter-spacing:.05em; margin-right:4px; min-width:52px; color:#fff; }",
    "#sd-wrap .sd-tab { margin:0; -webkit-appearance:none; appearance:none; text-transform:none; font-family:inherit; line-height:1.2; padding:9px 18px; border-radius:999px; font-size:14px; font-weight:600; letter-spacing:0; cursor:pointer; background:#fff; color:" + INK + "; border:2px solid " + INK + "; }",
    "#sd-wrap .sd-tab.active { background:" + INK + "; color:#fff; }",
    "#sd-wrap .sd-tab small { font-weight:500; opacity:.75; margin-left:4px; }",
    // page-level section tabs (one panel per section; deep-linkable by URL hash)
    "#sd-wrap .sd-ptabs { display:flex; flex-wrap:wrap; gap:4px; padding:5px; margin:0 0 16px; background:" + INK + "; border-radius:18px; }",
    "#sd-wrap .sd-ptab { flex:1 1 auto; margin:0; -webkit-appearance:none; appearance:none; font-family:inherit; font-size:16px; font-weight:800; letter-spacing:0; text-transform:none; line-height:1.2; padding:11px 18px; border:0; border-radius:13px; background:transparent; color:#fff; cursor:pointer; white-space:nowrap; text-align:center; }",
    "#sd-wrap .sd-ptab:hover { background:rgba(255,255,255,.16); }",
    "#sd-wrap .sd-ptab[aria-selected=\"true\"] { background:#fff; color:" + INK + "; cursor:default; }",
    "#sd-wrap .sd-ptab:focus { outline:none; }",
    "#sd-wrap .sd-ptab:focus-visible { outline:3px solid #fff; outline-offset:2px; }",
    "#sd-wrap .sd-panel[hidden] { display:none !important; }",
    "#sd-wrap .sd-panel > :first-child { margin-top:0; }",
    "#sd-wrap .sd-loading { margin:0; font-size:14px; color:" + MUTED + "; }",
    "#sd-card { background:#fff; color:" + INK + "; border-radius:14px; padding:12px 14px; margin:0 0 12px; font-size:15px; }",
    "#sd-card .sd-races { display:flex; gap:10px; flex-wrap:wrap; }",
    "#sd-card .sd-race { flex:1 1 260px; border:2px solid " + INK + "; border-radius:14px; padding:10px 12px; }",
    "#sd-card .sd-race.clickable { cursor:pointer; } #sd-card .sd-race.clickable:hover { background:#fdeceb; }",
    "#sd-card .sd-kicker { font-size:12px; font-weight:700; letter-spacing:.05em; text-transform:uppercase; color:" + RED_DARK + "; margin-bottom:4px; }",
    "#sd-card .sd-cand { display:flex; align-items:center; gap:8px; margin:3px 0; font-size:14px; }",
    "#sd-card .sd-sw { flex:0 0 12px; width:12px; height:12px; border-radius:3px; }",
    "#sd-card .sd-name { flex:1 1 auto; min-width:0; }",
    "#sd-card .sd-num { font-variant-numeric:tabular-nums; white-space:nowrap; color:" + MUTED + "; }",
    "#sd-card .sd-bar { height:6px; border-radius:3px; background:#eee; margin:0 0 4px 20px; overflow:hidden; }",
    "#sd-card .sd-bar span { display:block; height:100%; }",
    "#sd-card .sd-note { font-size:12.5px; color:" + MUTED + "; margin-top:8px; }",
    "#sd-card .sd-note a { color:" + INK + "; }",
    "#sd-map { height:600px; width:100%; border-radius:16px; overflow:hidden; background:#f2f2f2; border:3px solid #fff; }",
    "#sd-map.leaflet-container { font: 13px/1.4 Roboto, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif; }",
    "#sd-map.leaflet-container:focus:not(:focus-visible) { outline:none; }",
    "#sd-map .leaflet-tile-pane { filter: grayscale(1) contrast(.9) brightness(1.06); }",
    "#sd-map .sd-tip { background:#fff; color:" + INK + "; border:2px solid " + INK + "; border-radius:10px; padding:8px 10px; box-shadow:0 4px 12px rgba(0,0,0,.2); min-width:190px; }",
    "#sd-map .sd-tip::before { display:none; }",
    "#sd-map .sd-tip .sd-cand { display:flex; gap:6px; align-items:center; font-size:12.5px; margin:2px 0; }",
    "#sd-map .sd-tip .sd-sw { width:10px; height:10px; border-radius:2px; flex:0 0 10px; }",
    "#sd-map .sd-tip .sd-v { margin-left:auto; padding-left:10px; font-variant-numeric:tabular-nums; }",
    "#sd-map .sd-dlabel { background:" + INK + "; color:#fff; border:0; border-radius:999px; padding:2px 8px; font-weight:700; font-size:12px; box-shadow:none; }",
    "#sd-map .sd-dlabel::before { display:none; }",
    "#sd-map .sd-legend { background:#fff; color:" + INK + "; padding:8px 12px; border-radius:10px; border:2px solid " + INK + "; line-height:1.6; font-size:12.5px; max-width:240px; }",
    "#sd-map .sd-legend .sd-sw { display:inline-block; width:12px; height:12px; border-radius:3px; vertical-align:-1px; margin-right:6px; }",
    "#sd-map .sd-ramp { display:flex; height:8px; border-radius:4px; overflow:hidden; margin:3px 0 1px; }",
    "#sd-map .sd-ramp span { flex:1; }",
    "#sd-map .leaflet-control-attribution { font-size:10.5px; }",
    // drop-off chart (roles: --sd-s1 mayor, --sd-s2 council, --sd-s3 trustee; text stays in ink tokens)
    "#sd-rolloff { --sd-s1:#2a78d6; --sd-s2:#eb6834; --sd-s3:#1baf7a; background:#fff; color:" + INK + "; border-radius:14px; padding:16px 16px 12px; margin:12px 0 0; }",
    "#sd-rolloff:empty { display:none; }",
    "#sd-rolloff h3 { margin:0; font-size:19px; font-weight:800; line-height:1.2; color:" + INK + "; text-transform:none; letter-spacing:0; }",
    "#sd-rolloff .sd-ro-sub { font-size:13.5px; color:" + MUTED + "; margin:3px 0 10px; }",
    "#sd-rolloff .sd-ro-legend { display:flex; flex-wrap:wrap; gap:6px 16px; font-size:13px; margin:0 0 6px; }",
    "#sd-rolloff .sd-ro-legend span { display:inline-flex; align-items:center; gap:6px; }",
    "#sd-rolloff .sd-ro-legend i { width:12px; height:12px; border-radius:3px; display:inline-block; }",
    "#sd-rolloff .sd-ro-plot { position:relative; }",
    "#sd-rolloff svg { display:block; width:100%; height:auto; overflow:visible; }",
    "#sd-rolloff svg text { font-family:inherit; fill:" + MUTED + "; }",
    "#sd-rolloff svg .sd-ro-val { fill:" + INK + "; font-weight:700; }",
    "#sd-rolloff svg .sd-ro-year { fill:" + INK + "; font-weight:600; }",
    "#sd-rolloff svg .sd-ro-grp { cursor:default; }",
    "#sd-rolloff svg .sd-ro-grp .sd-ro-band { fill:transparent; }",
    "#sd-rolloff svg .sd-ro-grp:hover .sd-ro-band, #sd-rolloff svg .sd-ro-grp:focus .sd-ro-band { fill:rgba(0,0,0,.045); }",
    "#sd-rolloff svg .sd-ro-grp:focus { outline:none; }",
    "#sd-rolloff .sd-ro-tip { position:absolute; z-index:5; pointer-events:none; background:#fff; color:" + INK + "; border:2px solid " + INK + "; border-radius:10px; padding:8px 10px; font-size:12.5px; line-height:1.45; box-shadow:0 4px 12px rgba(0,0,0,.2); min-width:200px; }",
    "#sd-rolloff .sd-ro-tip[hidden] { display:none; }",
    "#sd-rolloff .sd-ro-tip .r { display:flex; align-items:center; gap:6px; }",
    "#sd-rolloff .sd-ro-tip .r i { width:10px; height:10px; border-radius:2px; flex:0 0 10px; }",
    "#sd-rolloff .sd-ro-tip .r b { margin-left:auto; padding-left:12px; font-variant-numeric:tabular-nums; }",
    "#sd-rolloff .sd-ro-take { font-size:14.5px; margin:10px 0 4px; }",
    "#sd-rolloff .sd-ro-note { font-size:12.5px; color:" + MUTED + "; margin:4px 0 0; }",
    "#sd-rolloff .sd-ro-toggle { margin:8px 0 0; -webkit-appearance:none; appearance:none; font-family:inherit; font-size:13px; font-weight:600; text-transform:none; letter-spacing:0; line-height:1.2; padding:6px 14px; border-radius:999px; background:#fff; color:" + INK + "; border:2px solid " + INK + "; cursor:pointer; }",
    "#sd-rolloff .sd-ro-toggle:hover { background:#fdeceb; }",
    "#sd-rolloff .sd-ro-tablewrap { overflow-x:auto; margin-top:10px; }",
    "#sd-rolloff table { border-collapse:collapse; width:100%; font-size:13px; font-variant-numeric:tabular-nums; }",
    "#sd-rolloff th, #sd-rolloff td { padding:5px 8px; text-align:right; border-bottom:1px solid #e5e5e5; white-space:nowrap; background:none; color:" + INK + "; }",
    "#sd-rolloff th { font-weight:700; border-bottom:2px solid " + INK + "; }",
    "#sd-rolloff th:first-child, #sd-rolloff td:first-child { text-align:left; }",
    "#sd-rolloff tr.pooled td { font-weight:700; }",
    // district demographics section (roles: --sd-r1..5 Hispanic, white, Black, Asian, other; --sd-bar single-series bars)
    "#sd-demo { --sd-r1:#257de0; --sd-r2:#00b894; --sd-r3:#f2a600; --sd-r4:#ee7fac; --sd-r5:#6a4ce2; --sd-bar:#257de0; background:#fff; color:" + INK + "; border-radius:14px; padding:16px 16px 12px; margin:12px 0 0; position:relative; }",
    "#sd-demo:empty { display:none; }",
    "#sd-demo h3 { margin:0; font-size:19px; font-weight:800; line-height:1.2; color:" + INK + "; text-transform:none; letter-spacing:0; }",
    "#sd-demo h4 { margin:16px 0 2px; font-size:16px; font-weight:800; line-height:1.25; color:" + INK + "; text-transform:none; letter-spacing:0; }",
    "#sd-demo .sd-d-sub { font-size:13.5px; color:" + MUTED + "; margin:3px 0 10px; }",
    "#sd-demo .sd-d-top { display:flex; flex-wrap:wrap-reverse; gap:12px 16px; align-items:flex-start; }",
    "#sd-demo .sd-d-main { flex:1 1 340px; min-width:0; }",
    "#sd-demo .sd-d-loc { flex:0 0 190px; margin:0 auto; }",
    "#sd-demo .sd-d-loc svg { display:block; width:100%; height:auto; }",
    "#sd-demo .sd-d-loc path { fill:#e9e9e9; stroke:#fff; stroke-width:1.5; vector-effect:non-scaling-stroke; transition:fill .12s; }",
    "#sd-demo .sd-d-loc path.on { fill:" + RED + "; }",
    "#sd-demo .sd-d-loc text { font-family:inherit; font-size:12px; font-weight:800; fill:" + INK + "; pointer-events:none; }",
    "#sd-demo .sd-d-loc .cap { font-size:11.5px; color:" + MUTED + "; text-align:center; margin-top:2px; }",
    "#sd-demo .sd-d-tabs { display:flex; flex-wrap:wrap; gap:6px; margin:0 0 8px; }",
    "#sd-demo .sd-d-tab { margin:0; -webkit-appearance:none; appearance:none; font-family:inherit; font-size:13px; font-weight:600; text-transform:none; letter-spacing:0; line-height:1.2; padding:6px 14px; border-radius:999px; background:#fff; color:" + INK + "; border:2px solid " + INK + "; cursor:pointer; }",
    "#sd-demo .sd-d-tab:hover { background:#fdeceb; } #sd-demo .sd-d-tab.active { background:" + INK + "; color:#fff; }",
    "#sd-demo .sd-d-legend { display:flex; flex-wrap:wrap; gap:6px 14px; font-size:13px; margin:0 0 6px; }",
    "#sd-demo .sd-d-legend span { display:inline-flex; align-items:center; gap:6px; }",
    "#sd-demo .sd-d-legend i { width:12px; height:12px; border-radius:3px; display:inline-block; }",
    "#sd-demo .sd-d-row { display:flex; align-items:center; gap:10px; padding:3px 6px; border-radius:8px; font-size:14px; }",
    "#sd-demo .sd-d-row.hl, #sd-demo .sd-d-row:hover { background:#f4f4f4; }",
    "#sd-demo .sd-d-row.sep { margin-top:8px; border-top:1px solid #e5e5e5; padding-top:7px; border-radius:0 0 8px 8px; }",
    "#sd-demo .sd-d-name { flex:0 0 92px; font-weight:600; white-space:nowrap; }",
    "#sd-demo .sd-d-seg { flex:1 1 auto; display:flex; height:22px; min-width:0; gap:2px; }",
    "#sd-demo .sd-d-seg span { display:flex; align-items:center; justify-content:center; height:100%; font-size:11.5px; font-weight:700; font-variant-numeric:tabular-nums; white-space:nowrap; min-width:0; }",
    "#sd-demo .sd-d-seg span:first-child { border-radius:4px 0 0 4px; } #sd-demo .sd-d-seg span:last-child { border-radius:0 4px 4px 0; }",
    "#sd-demo .sd-d-cnt { flex:0 0 64px; text-align:right; font-size:12.5px; color:" + MUTED + "; font-variant-numeric:tabular-nums; }",
    "#sd-demo .sd-d-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap:10px; margin-top:6px; }",
    "#sd-demo .sd-d-card { border:2px solid " + INK + "; border-radius:12px; padding:9px 11px 8px; }",
    "#sd-demo .sd-d-card b.t { display:block; font-size:13.5px; line-height:1.25; margin-bottom:6px; }",
    "#sd-demo .sd-d-bars { display:grid; grid-template-columns:22px 1fr 54px; column-gap:6px; row-gap:3px; align-items:center; position:relative; font-size:12.5px; }",
    "#sd-demo .sd-d-bars .l { font-weight:700; }",
    "#sd-demo .sd-d-bars .v { text-align:right; font-variant-numeric:tabular-nums; }",
    "#sd-demo .sd-d-bars .tr { height:12px; position:relative; }",
    "#sd-demo .sd-d-bars .tr span { display:block; height:100%; background:var(--sd-bar); border-radius:0 4px 4px 0; min-width:1px; }",
    "#sd-demo .sd-d-bars .hit { display:contents; }",
    "#sd-demo .sd-d-bars .hit.hl > *, #sd-demo .sd-d-bars .hit:hover > * { background:#f1f1f1; }",
    "#sd-demo .sd-d-bars .ref { grid-column:2; grid-row:1 / span 7; position:relative; height:100%; pointer-events:none; }",
    "#sd-demo .sd-d-bars .ref i { position:absolute; top:-2px; bottom:-2px; border-left:2px dashed " + INK + "; opacity:.7; }",
    "#sd-demo .sd-d-card .cap { font-size:11.5px; color:" + MUTED + "; margin-top:5px; }",
    "#sd-demo .sd-d-tip { position:absolute; z-index:6; pointer-events:none; background:#fff; color:" + INK + "; border:2px solid " + INK + "; border-radius:10px; padding:8px 10px; font-size:12.5px; line-height:1.45; box-shadow:0 4px 12px rgba(0,0,0,.2); min-width:200px; max-width:290px; }",
    "#sd-demo .sd-d-tip[hidden] { display:none; }",
    "#sd-demo .sd-d-tip .r { display:flex; align-items:center; gap:6px; }",
    "#sd-demo .sd-d-tip .r i { width:10px; height:10px; border-radius:2px; flex:0 0 10px; }",
    "#sd-demo .sd-d-tip .r b { margin-left:auto; padding-left:12px; font-variant-numeric:tabular-nums; }",
    "#sd-demo .sd-d-note { font-size:12.5px; color:" + MUTED + "; margin:10px 0 0; }",
    "#sd-demo .sd-d-toggle { margin:10px 0 0; -webkit-appearance:none; appearance:none; font-family:inherit; font-size:13px; font-weight:600; text-transform:none; letter-spacing:0; line-height:1.2; padding:6px 14px; border-radius:999px; background:#fff; color:" + INK + "; border:2px solid " + INK + "; cursor:pointer; }",
    "#sd-demo .sd-d-toggle:hover { background:#fdeceb; }",
    "#sd-demo .sd-d-tablewrap { overflow-x:auto; margin-top:10px; }",
    "#sd-demo table { border-collapse:collapse; width:100%; font-size:13px; font-variant-numeric:tabular-nums; }",
    "#sd-demo th, #sd-demo td { padding:5px 8px; text-align:right; border-bottom:1px solid #e5e5e5; white-space:nowrap; background:none; color:" + INK + "; }",
    "#sd-demo th { font-weight:700; border-bottom:2px solid " + INK + "; }",
    "#sd-demo th:first-child, #sd-demo td:first-child { text-align:left; }",
    "#sd-demo td small { color:" + MUTED + "; }",
    "@media (max-width:620px) {",
    "  #sd-demo .sd-d-name { flex-basis:72px; font-size:13px; }",
    "  #sd-demo .sd-d-cnt { display:none; }",
    "}",
    // May 2025 turnout subsection, appended inside the demographics tab after #sd-demo (hidden while empty)
    "#sd-turnout { background:#fff; color:" + INK + "; border-radius:14px; padding:16px 16px 12px; margin:12px 0 0; position:relative; }",
    "#sd-turnout:empty { display:none; }",
    // roles: --sd-reg registered voters (palette slot 1), --sd-vot voted (slot 2); validated as an adjacent pair
    "#sd-turnout { --sd-reg:#257de0; --sd-vot:#f47230; }",
    "#sd-turnout h3 { margin:0; font-size:19px; font-weight:800; line-height:1.2; color:" + INK + "; text-transform:none; letter-spacing:0; }",
    "#sd-turnout .sd-t-sub { font-size:13.5px; color:" + MUTED + "; margin:3px 0 10px; }",
    "#sd-turnout .sd-t-tabs { display:flex; flex-wrap:wrap; gap:6px; margin:0 0 10px; }",
    "#sd-turnout .sd-t-tab { margin:0; -webkit-appearance:none; appearance:none; font-family:inherit; font-size:13px; font-weight:600; text-transform:none; letter-spacing:0; line-height:1.2; padding:6px 14px; border-radius:999px; background:#fff; color:" + INK + "; border:2px solid " + INK + "; cursor:pointer; }",
    "#sd-turnout .sd-t-tab:hover { background:#fdeceb; } #sd-turnout .sd-t-tab.active { background:" + INK + "; color:#fff; }",
    "#sd-turnout .sd-t-kpis { display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin:0 0 10px; }",
    "#sd-turnout .sd-t-kpi { border:2px solid " + INK + "; border-radius:12px; padding:8px 11px; }",
    "#sd-turnout .sd-t-kpi .k { font-size:12.5px; color:" + MUTED + "; }",
    "#sd-turnout .sd-t-kpi .n { font-size:24px; font-weight:800; line-height:1.15; margin:2px 0 1px; }",
    "#sd-turnout .sd-t-kpi .n small { font-size:14px; font-weight:600; color:" + MUTED + "; }",
    "#sd-turnout .sd-t-kpi .s { font-size:12px; color:" + MUTED + "; }",
    "#sd-turnout .sd-t-legend { display:flex; flex-wrap:wrap; gap:6px 16px; font-size:13px; margin:0 0 6px; }",
    "#sd-turnout .sd-t-legend span { display:inline-flex; align-items:center; gap:6px; }",
    "#sd-turnout .sd-t-legend i { width:12px; height:12px; border-radius:3px; display:inline-block; }",
    "#sd-turnout .sd-t-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap:10px; }",
    "#sd-turnout .sd-t-card { border:2px solid " + INK + "; border-radius:12px; padding:9px 11px 8px; min-width:0; }",
    "#sd-turnout .sd-t-card.wide { grid-column:1 / -1; }",
    "#sd-turnout .sd-t-card b.t { display:block; font-size:13.5px; line-height:1.25; margin-bottom:6px; }",
    "#sd-turnout .sd-t-card .cap { font-size:11.5px; color:" + MUTED + "; margin-top:6px; }",
    "#sd-turnout .sd-t-row { display:grid; grid-template-columns:var(--sd-lw, 74px) minmax(0, 1fr); column-gap:8px; align-items:center; padding:3px 4px; border-radius:6px; cursor:default; outline:none; }",
    "#sd-turnout .sd-t-row + .sd-t-row { margin-top:2px; }",
    "#sd-turnout .sd-t-row:hover, #sd-turnout .sd-t-row:focus-visible, #sd-turnout .sd-t-row.hl { background:#f1f1f1; }",
    "#sd-turnout .sd-t-row .l { font-size:12.5px; font-weight:700; line-height:1.2; }",
    "#sd-turnout .sd-t-row .l small { display:block; font-weight:500; font-size:11px; color:" + MUTED + "; }",
    "#sd-turnout .sd-t-bars { display:flex; flex-direction:column; gap:2px; min-width:0; position:relative; }",
    "#sd-turnout .sd-t-bar { display:flex; align-items:center; gap:5px; height:12px; min-width:0; }",
    "#sd-turnout .sd-t-bar i { display:block; height:100%; border-radius:0 4px 4px 0; flex:0 0 auto; }",
    "#sd-turnout .sd-t-bar span { font-size:11.5px; line-height:1; font-variant-numeric:tabular-nums; white-space:nowrap; color:" + INK + "; }",
    "#sd-turnout .sd-t-bar span.m { color:" + MUTED + "; }",
    "#sd-turnout .sd-t-bar.one { height:14px; }",
    "#sd-turnout .sd-t-ref { position:absolute; top:-3px; bottom:-3px; border-left:2px solid " + INK + "; opacity:.55; pointer-events:none; }",
    "#sd-turnout .sd-t-tip { position:absolute; z-index:6; pointer-events:none; background:#fff; color:" + INK + "; border:2px solid " + INK + "; border-radius:10px; padding:8px 10px; font-size:12.5px; line-height:1.45; box-shadow:0 4px 12px rgba(0,0,0,.2); min-width:210px; max-width:300px; }",
    "#sd-turnout .sd-t-tip[hidden] { display:none; }",
    "#sd-turnout .sd-t-tip .r { display:flex; align-items:center; gap:6px; }",
    "#sd-turnout .sd-t-tip .r i { width:12px; height:3px; border-radius:2px; flex:0 0 12px; }",
    "#sd-turnout .sd-t-tip .r b { margin-left:auto; padding-left:12px; font-variant-numeric:tabular-nums; }",
    "#sd-turnout .sd-t-tip .d { color:" + MUTED + "; margin-top:4px; }",
    "#sd-turnout .sd-t-note { font-size:12.5px; color:" + MUTED + "; margin:10px 0 0; }",
    "#sd-turnout details.sd-t-note summary { cursor:pointer; font-weight:600; color:" + INK + "; }",
    "#sd-turnout details.sd-t-note ul { margin:6px 0 0; padding-left:18px; } #sd-turnout details.sd-t-note li { margin:3px 0; }",
    "#sd-turnout .sd-t-toggle { margin:10px 0 0; -webkit-appearance:none; appearance:none; font-family:inherit; font-size:13px; font-weight:600; text-transform:none; letter-spacing:0; line-height:1.2; padding:6px 14px; border-radius:999px; background:#fff; color:" + INK + "; border:2px solid " + INK + "; cursor:pointer; }",
    "#sd-turnout .sd-t-toggle:hover { background:#fdeceb; }",
    "#sd-turnout .sd-t-tablewrap { overflow-x:auto; margin-top:10px; }",
    "#sd-turnout table { border-collapse:collapse; width:100%; font-size:13px; font-variant-numeric:tabular-nums; }",
    "#sd-turnout th, #sd-turnout td { padding:5px 8px; text-align:right; border-bottom:1px solid #e5e5e5; white-space:nowrap; background:none; color:" + INK + "; }",
    "#sd-turnout th { font-weight:700; border-bottom:2px solid " + INK + "; }",
    "#sd-turnout th:first-child, #sd-turnout td:first-child { text-align:left; }",
    "#sd-turnout td.h { font-weight:800; background:#f6f6f6; }",
    "#sd-turnout td small { color:" + MUTED + "; }",
    "@media (max-width:520px) {",
    "  #sd-turnout .sd-t-kpis { grid-template-columns:1fr 1fr; }",
    "  #sd-turnout .sd-t-kpi .n { font-size:21px; }",
    "}",
    // campaign money section (roles: --sd-pac PACs & committees, --sd-ind individuals/businesses/other)
    "#sd-fin { --sd-pac:#6a4ce2; --sd-ind:#eb6834; background:#fff; color:" + INK + "; border-radius:14px; padding:16px 16px 12px; margin:12px 0 0; }",
    "#sd-fin:empty { display:none; }",
    "#sd-fin h3 { margin:0; font-size:19px; font-weight:800; line-height:1.2; color:" + INK + "; text-transform:none; letter-spacing:0; }",
    "#sd-fin h4 { margin:0; font-size:16px; font-weight:800; line-height:1.25; color:" + INK + "; text-transform:none; letter-spacing:0; }",
    "#sd-fin .sd-f-sub { font-size:13.5px; color:" + MUTED + "; margin:3px 0 10px; }",
    "#sd-fin .sd-f-tabs { display:flex; flex-wrap:wrap; gap:6px; margin:0 0 10px; }",
    "#sd-fin .sd-f-tab { margin:0; -webkit-appearance:none; appearance:none; font-family:inherit; font-size:13px; font-weight:600; text-transform:none; letter-spacing:0; line-height:1.2; padding:6px 14px; border-radius:999px; background:#fff; color:" + INK + "; border:2px solid " + INK + "; cursor:pointer; }",
    "#sd-fin .sd-f-tab:hover { background:#fdeceb; } #sd-fin .sd-f-tab.active { background:" + INK + "; color:#fff; }",
    "#sd-fin .sd-f-legend { display:flex; flex-wrap:wrap; gap:6px 16px; font-size:13px; margin:0 0 8px; }",
    "#sd-fin .sd-f-legend span { display:inline-flex; align-items:center; gap:6px; }",
    "#sd-fin .sd-f-legend i { width:12px; height:12px; border-radius:3px; display:inline-block; }",
    "#sd-fin .sd-f-legend i.miss { background:repeating-linear-gradient(135deg,#bdbdbd 0 2px,#fff 2px 5px); border:1px solid #bdbdbd; }",
    "#sd-fin .sd-f-race { margin:10px 0 0; }",
    "#sd-fin .sd-f-kicker { font-size:12px; font-weight:700; letter-spacing:.05em; text-transform:uppercase; color:" + RED_DARK + "; margin:0 0 2px; }",
    "#sd-fin .sd-f-row { display:flex; align-items:center; gap:10px; width:100%; margin:0; padding:5px 6px; border:0; border-radius:8px; background:none; color:" + INK + "; font-family:inherit; font-size:14px; font-weight:400; text-transform:none; letter-spacing:0; line-height:1.25; text-align:left; cursor:pointer; -webkit-appearance:none; appearance:none; }",
    "#sd-fin .sd-f-row:hover, #sd-fin .sd-f-row:focus-visible { background:#f4f4f4; outline:none; }",
    "#sd-fin .sd-f-row.sel { background:#fdeceb; box-shadow:inset 3px 0 0 " + RED + "; }",
    "#sd-fin .sd-f-row[disabled] { cursor:default; background:none; box-shadow:none; }",
    "#sd-fin .sd-f-name { flex:0 0 34%; min-width:0; overflow-wrap:anywhere; }",
    "#sd-fin .sd-f-name small { display:inline-block; color:" + MUTED + "; font-size:12px; margin-left:4px; white-space:nowrap; }",
    "#sd-fin .sd-f-track { flex:1 1 auto; display:flex; height:14px; min-width:0; }",
    "#sd-fin .sd-f-track span { display:block; height:100%; }",
    "#sd-fin .sd-f-track span + span { margin-left:2px; }",
    "#sd-fin .sd-f-track span:last-child { border-radius:0 4px 4px 0; }",
    "#sd-fin .sd-f-val { flex:0 0 auto; min-width:76px; text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; font-weight:700; }",
    "#sd-fin .sd-f-val small { display:block; font-weight:400; font-size:11.5px; color:" + MUTED + "; }",
    "#sd-fin .sd-f-none { font-size:12.5px; color:" + MUTED + "; font-style:italic; flex:1 1 auto; }",
    "#sd-fin .sd-f-detail { border-top:2px solid " + INK + "; margin:14px 0 0; padding:12px 0 0; }",
    "#sd-fin .sd-f-stats { font-size:13.5px; color:" + MUTED + "; margin:3px 0 8px; }",
    "#sd-fin .sd-f-stats b { color:" + INK + "; }",
    "#sd-fin .sd-f-plot { position:relative; }",
    "#sd-fin svg { display:block; width:100%; height:auto; overflow:visible; }",
    "#sd-fin svg text { font-family:inherit; fill:" + MUTED + "; }",
    "#sd-fin svg .sd-f-yr { fill:" + INK + "; font-weight:600; }",
    "#sd-fin svg .sd-f-el { fill:" + INK + "; font-weight:700; }",
    "#sd-fin svg .sd-f-grp .sd-f-band { fill:transparent; }",
    "#sd-fin svg .sd-f-grp:hover .sd-f-band, #sd-fin svg .sd-f-grp:focus .sd-f-band { fill:rgba(0,0,0,.05); }",
    "#sd-fin svg .sd-f-grp:focus { outline:none; }",
    "#sd-fin .sd-f-tip { position:absolute; z-index:5; pointer-events:none; background:#fff; color:" + INK + "; border:2px solid " + INK + "; border-radius:10px; padding:8px 10px; font-size:12.5px; line-height:1.45; box-shadow:0 4px 12px rgba(0,0,0,.2); min-width:210px; max-width:280px; }",
    "#sd-fin .sd-f-tip[hidden] { display:none; }",
    "#sd-fin .sd-f-tip .r { display:flex; align-items:center; gap:6px; }",
    "#sd-fin .sd-f-tip .r i { width:10px; height:10px; border-radius:2px; flex:0 0 10px; }",
    "#sd-fin .sd-f-tip .r b { margin-left:auto; padding-left:12px; font-variant-numeric:tabular-nums; }",
    "#sd-fin .sd-f-tip .d { color:" + MUTED + "; margin-top:4px; }",
    "#sd-fin .sd-f-top { margin:10px 0 0; font-size:13.5px; }",
    "#sd-fin .sd-f-top ol { margin:4px 0 0; padding:0 0 0 20px; }",
    "#sd-fin .sd-f-top li { margin:2px 0; }",
    "#sd-fin .sd-f-top li b { font-variant-numeric:tabular-nums; }",
    "#sd-fin .sd-f-pac { display:inline-block; font-size:10.5px; font-weight:700; letter-spacing:.04em; color:#fff; background:var(--sd-pac); border-radius:4px; padding:0 5px; margin-left:5px; vertical-align:1px; }",
    "#sd-fin .sd-f-note { font-size:12.5px; color:" + MUTED + "; margin:8px 0 0; }",
    "#sd-fin .sd-f-toggle { margin:8px 0 0; -webkit-appearance:none; appearance:none; font-family:inherit; font-size:13px; font-weight:600; text-transform:none; letter-spacing:0; line-height:1.2; padding:6px 14px; border-radius:999px; background:#fff; color:" + INK + "; border:2px solid " + INK + "; cursor:pointer; }",
    "#sd-fin .sd-f-toggle:hover { background:#fdeceb; }",
    "#sd-fin .sd-f-tablewrap { overflow-x:auto; margin-top:10px; }",
    "#sd-fin table { border-collapse:collapse; width:100%; font-size:13px; font-variant-numeric:tabular-nums; }",
    "#sd-fin th, #sd-fin td { padding:5px 8px; text-align:right; border-bottom:1px solid #e5e5e5; white-space:nowrap; background:none; color:" + INK + "; }",
    "#sd-fin th { font-weight:700; border-bottom:2px solid " + INK + "; }",
    "#sd-fin th:first-child, #sd-fin td:first-child { text-align:left; }",
    "@media (max-width:520px) {",
    "  #sd-fin .sd-f-name { flex-basis:40%; font-size:13px; }",
    "  #sd-fin .sd-f-val { min-width:64px; font-size:13px; }",
    "}",
    "@media (max-width:520px) {",
    "  #sd-wrap { padding:14px; border-radius:16px; }",
    "  #sd-wrap .sd-title { font-size:19px; }",
    "  #sd-wrap .sd-logo { flex-basis:64px; width:64px; height:64px; } #sd-wrap .sd-logo img { width:50px; }",
    "  #sd-wrap .sd-label { flex-basis:100%; }",
    "  #sd-map { height:440px; }",
    "  #sd-map .sd-legend { font-size:11px; padding:5px 8px; max-width:170px; }",
    "}",
    "@media (max-width:640px) {",
    "  #sd-wrap .sd-ptabs { display:grid; grid-template-columns:1fr 1fr; margin-bottom:14px; }",
    "  #sd-wrap .sd-ptab { font-size:15px; padding:10px 8px; white-space:normal; }",
    "}"
  ].join("\n");
  var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);

  var TITLE = (root.getAttribute("data-title") || "SAISD Board Elections").replace(/[<>&"]/g, "");
  var header = root.getAttribute("data-header") === "off" ? "" :
    '<div class="sd-header"><span class="sd-logo"><img src="' + here("../sa-dsa-logo.png") + '" alt="San Antonio DSA" /></span>' +
    '<div><div class="sd-title">' + TITLE + '</div><div class="sd-sub">San Antonio ISD trustee races, 2017&ndash;2025</div></div></div>';

  // ---- Page sections, one tab each. The id is the URL hash (#demographics etc.); the results tab
  // uses the map's own view hash (#2025, #2021-d7), with #results as an alias. Unknown hash = results.
  var TABS = [
    { id: "results", label: "Election results", aliases: ["map"] },
    { id: "demographics", label: "Residents &amp; voters", aliases: ["demo", "people", "turnout", "voters"] },
    { id: "dropoff", label: "Ballot drop-off", aliases: ["rolloff", "drop-off"] },
    { id: "money", label: "Campaign money", aliases: ["finance", "fin"] }
  ];
  function panelHtml(id, inner, on) {
    return '<div class="sd-panel" id="sd-panel-' + id + '" role="tabpanel" aria-labelledby="sd-ptab-' + id + '"' + (on ? "" : " hidden") + ">" + inner + "</div>";
  }
  root.innerHTML = '<div id="sd-wrap">' + header +
    '<div class="sd-ptabs" role="tablist" aria-label="Sections">' + TABS.map(function (t, i) {
      return '<button type="button" class="sd-ptab" role="tab" id="sd-ptab-' + t.id + '" aria-controls="sd-panel-' + t.id + '" data-tab="' + t.id + '"' +
        ' aria-selected="' + (i ? "false" : "true") + '" tabindex="' + (i ? "-1" : "0") + '">' + t.label + "</button>";
    }).join("") + "</div>" +
    panelHtml("results",
      '<div class="sd-row" role="tablist" aria-label="Election year"><span class="sd-label">Year</span><span id="sd-years" style="display:contents"></span></div>' +
      '<div class="sd-row" role="tablist" aria-label="Race"><span class="sd-label">Race</span><span id="sd-races" style="display:contents"></span></div>' +
      '<div id="sd-card" role="status" aria-live="polite">Loading results&hellip;</div><div id="sd-map"></div>', true) +
    // #sd-turnout: hook for the May 2025 turnout subsection (who voted); hidden while empty
    panelHtml("demographics", '<div id="sd-demo"></div><div id="sd-turnout"></div>') +
    panelHtml("dropoff", '<div id="sd-rolloff"></div>') +
    panelHtml("money", '<div id="sd-fin"></div>') +
    "</div>";

  var activeTab = null, firstShow = {}, everyShow = {}, seen = {};
  var mapHash = null, setMapView = null; // filled in by start() once the results are loaded
  // Run fn the first time a tab's panel is visible (now, if it already has been). Sections render
  // here so they measure their real width, not the 0px of a hidden panel.
  function onFirstShow(id, fn) { if (seen[id]) fn(); else (firstShow[id] = firstShow[id] || []).push(fn); }
  // Run fn every time a tab's panel is shown (after it's visible).
  function onShow(id, fn) { (everyShow[id] = everyShow[id] || []).push(fn); }
  function tabFromHash(h) {
    h = String(h || "").replace(/^#/, "").toLowerCase();
    for (var i = 0; i < TABS.length; i++) if (h === TABS[i].id || TABS[i].aliases.indexOf(h) !== -1) return TABS[i].id;
    return "results";
  }
  function hashFor(id) { return id === "results" ? (mapHash ? mapHash() : "#results") : "#" + id; }
  function showTab(id) {
    if (id === activeTab) return;
    activeTab = id;
    TABS.forEach(function (t) {
      var on = t.id === id, b = document.getElementById("sd-ptab-" + t.id);
      b.setAttribute("aria-selected", on ? "true" : "false"); b.tabIndex = on ? 0 : -1;
      document.getElementById("sd-panel-" + t.id).hidden = !on;
    });
    var first = !seen[id]; seen[id] = true;
    if (first) (firstShow[id] || []).splice(0).forEach(function (fn) { fn(); });
    (everyShow[id] || []).forEach(function (fn) { fn(); });
  }
  // user picked a tab: show it and add a history entry, so Back returns to the previous tab
  function selectTab(id) {
    if (id === activeTab) return;
    showTab(id);
    var h = hashFor(id);
    if (location.hash !== h) { try { history.pushState(null, "", h); } catch (e) {} }
  }
  function syncFromHash() {
    var id = tabFromHash(location.hash);
    showTab(id);
    if (id === "results" && setMapView) setMapView(location.hash);
  }
  var tabBtns = Array.prototype.slice.call(root.querySelectorAll(".sd-ptab"));
  tabBtns.forEach(function (b, i) {
    b.addEventListener("click", function () { selectTab(b.getAttribute("data-tab")); });
    b.addEventListener("keydown", function (e) {
      var k = e.key, n = tabBtns.length, j = null;
      if (k === "ArrowRight" || k === "ArrowDown") j = (i + 1) % n;
      else if (k === "ArrowLeft" || k === "ArrowUp") j = (i - 1 + n) % n;
      else if (k === "Home") j = 0;
      else if (k === "End") j = n - 1;
      if (j === null) return;
      e.preventDefault();
      tabBtns[j].focus();
      selectTab(tabBtns[j].getAttribute("data-tab"));
    });
  });
  window.addEventListener("popstate", syncFromHash);
  window.addEventListener("hashchange", syncFromHash);
  // a section whose data didn't load says so, instead of leaving its tab blank
  function failed(box, what) { box.innerHTML = '<p class="sd-loading">The ' + what + " didn&rsquo;t load. Please refresh the page.</p>"; }

  function loadLeaflet(cb) {
    if (!document.querySelector('link[href="' + LEAFLET_CSS.href + '"]')) {
      var l = document.createElement("link"); l.rel = "stylesheet"; l.href = LEAFLET_CSS.href;
      l.integrity = LEAFLET_CSS.integrity; l.crossOrigin = ""; document.head.appendChild(l);
    }
    if (window.L && L.geoJSON) return cb();
    var s = document.createElement("script"); s.src = LEAFLET_JS.src; s.integrity = LEAFLET_JS.integrity;
    s.crossOrigin = ""; s.onload = cb;
    s.onerror = function () { document.getElementById("sd-card").innerHTML = "Map library failed to load. Please refresh the page."; };
    document.head.appendChild(s);
  }

  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fmt(n) { return n.toLocaleString(); }
  function pct(a, b) { return b ? (100 * a / b).toFixed(1) + "%" : "&ndash;"; }
  function fmtDate(iso) {
    var d = new Date(iso + "T12:00:00");
    return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  }
  // Fill strength from the winner's margin in that precinct (0 = tie, 50+ points = darkest),
  // faded for precincts with very few votes so a 3-vote precinct doesn't look like a landslide.
  var FEW_VOTES = 25;
  function shade(margin, votes) {
    var s = 0.18 + 0.67 * Math.min(1, Math.max(0, margin) / 0.5);
    return votes == null || votes >= FEW_VOTES ? s : Math.max(0.12, s * (0.35 + 0.65 * votes / FEW_VOTES));
  }

function start() {
  var $ = function (id) { return document.getElementById(id); };
  var card = $("sd-card");
  var map = L.map("sd-map", { scrollWheelZoom: false, zoomSnap: 0.25 }).setView([29.42, -98.49], 12);
  map.attributionControl.setPrefix(false);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &middot; Results: Bexar County Elections &middot; Precincts: Texas Legislative Council, VEST'
  }).addTo(map);

  var DATA = null, year = null, race = "all";
  var precinctLayer = null, districtLayer = L.layerGroup().addTo(map), saisdLayer = null, legend = null, hovered = null, boundsAll = null;

  function unhighlight() { if (hovered) { precinctLayer.resetStyle(hovered); hovered.closeTooltip(); hovered = null; } }
  function highlight(layer) {
    if (hovered === layer) return;
    unhighlight(); hovered = layer;
    layer.setStyle({ weight: 3, color: INK, opacity: 1 });
    layer.bringToFront();
  }
  map.on("click", unhighlight);
  map.getContainer().addEventListener("mouseleave", unhighlight);
  // In a hidden tab the map is 0px wide, so fitting there would pick a nonsense zoom:
  // remember the bounds and fit once the map has a size again.
  var pendingFit = null;
  function fit(b, pad) {
    if (map.getContainer().clientWidth) { pendingFit = null; map.fitBounds(b, { padding: [pad, pad], animate: false }); }
    else pendingFit = [b, pad];
  }
  function onResize() {
    if (!map.getContainer().clientWidth) return;
    map.invalidateSize();
    if (pendingFit) fit(pendingFit[0], pendingFit[1]);
  }
  if (window.ResizeObserver) new ResizeObserver(onResize).observe($("sd-map"));
  onShow("results", onResize);
  mapHash = function () { return DATA ? "#" + year + (race === "all" ? "" : "-d" + race) : "#results"; };
  // Back/Forward or an edited hash like #2021-d7 while the map is loaded
  setMapView = function (h) {
    if (!DATA) return;
    var y = parseInt((h.match(/(\d{4})/) || [])[1], 10), r = (h.match(/[-\/]d(\d)/i) || [])[1];
    r = r ? parseInt(r, 10) : "all";
    if (DATA.elections.some(function (e) { return e.year === y; }) && (y !== year || r !== race)) selectYear(y, r);
  };

  fetch(here("saisd-data.json")).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    DATA = d;
    saisdLayer = L.geoJSON(d.saisd, { style: { color: INK, weight: 2.5, dashArray: "6 5", fill: true, fillColor: RED, fillOpacity: 0.04 }, interactive: false }).addTo(map);
    boundsAll = saisdLayer.getBounds();
    fit(boundsAll, 10);
    var years = d.elections.map(function (e) { return e.year; });
    var want = parseInt(root.getAttribute("data-year"), 10);
    var hashYear = parseInt((location.hash.match(/(\d{4})/) || [])[1], 10);
    var hashRace = (location.hash.match(/[-\/]d(\d)/i) || [])[1];
    year = years.indexOf(hashYear) !== -1 ? hashYear : years.indexOf(want) !== -1 ? want : years[years.length - 1];
    $("sd-years").innerHTML = years.map(function (y) {
      return '<button type="button" class="sd-tab" role="tab" data-year="' + y + '">' + y + "</button>";
    }).join("");
    Array.prototype.forEach.call(document.querySelectorAll("#sd-years .sd-tab"), function (b) {
      b.addEventListener("click", function () { selectYear(parseInt(b.getAttribute("data-year"), 10), "all"); });
    });
    selectYear(year, hashRace ? parseInt(hashRace, 10) : "all");
  }).catch(function (e) {
    console.error("SAISD map:", e);
    card.innerHTML = '<span style="color:' + RED_DARK + '">The results didn&rsquo;t load. Please refresh the page.</span>';
  });

  function election() { for (var i = 0; i < DATA.elections.length; i++) if (DATA.elections[i].year === year) return DATA.elections[i]; }

  function selectYear(y, r) {
    year = y;
    var el = election();
    Array.prototype.forEach.call(document.querySelectorAll("#sd-years .sd-tab"), function (b) {
      var on = parseInt(b.getAttribute("data-year"), 10) === y;
      b.classList.toggle("active", on); b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $("sd-races").innerHTML = '<button type="button" class="sd-tab" role="tab" data-race="all">All races</button>' +
      el.races.map(function (rc) { return '<button type="button" class="sd-tab" role="tab" data-race="' + rc.district + '">District ' + rc.district + "</button>"; }).join("");
    Array.prototype.forEach.call(document.querySelectorAll("#sd-races .sd-tab"), function (b) {
      b.addEventListener("click", function () { var v = b.getAttribute("data-race"); selectRace(v === "all" ? "all" : parseInt(v, 10)); });
    });
    var ok = r === "all" || el.races.some(function (rc) { return rc.district === r; });
    selectRace(ok ? r : "all");
  }

  function selectRace(r) {
    race = r;
    Array.prototype.forEach.call(document.querySelectorAll("#sd-races .sd-tab"), function (b) {
      var on = b.getAttribute("data-race") === String(r);
      b.classList.toggle("active", on); b.setAttribute("aria-selected", on ? "true" : "false");
    });
    // the map's view is the results tab's hash; leave the URL alone while another tab is showing
    if (activeTab === "results") { try { history.replaceState(null, "", mapHash()); } catch (e) {} }
    draw();
  }

  // ---- map + card ----
  function draw() {
    var el = election(), races = race === "all" ? el.races : el.races.filter(function (rc) { return rc.district === race; });
    hovered = null;
    if (precinctLayer) map.removeLayer(precinctLayer);
    districtLayer.clearLayers();
    if (legend) map.removeControl(legend);

    var geo = {};
    [el.vintage].concat(Object.keys(DATA.vintages)).forEach(function (v) {
      (DATA.vintages[v] ? DATA.vintages[v].features : []).forEach(function (f) { if (!(f.properties.p in geo)) geo[f.properties.p] = f.geometry; });
    });
    // Prefer the election's own vintage, then any other vintage (fallback precincts).
    var own = {}; (DATA.vintages[el.vintage].features).forEach(function (f) { own[f.properties.p] = f.geometry; });

    // One feature per precinct. A precinct split between two races (rare) is drawn once, colored by
    // the race with more votes there; its tooltip lists both.
    var byPct = {};
    races.forEach(function (rc) {
      Object.keys(rc.precincts).forEach(function (p) { (byPct[p] = byPct[p] || []).push(rc); });
    });
    var feats = [];
    Object.keys(byPct).forEach(function (p) {
      var g = own[p] || geo[p];
      if (!g) return;
      var list = byPct[p].slice().sort(function (a, b) { return total(b.precincts[p]) - total(a.precincts[p]); });
      feats.push({ type: "Feature", properties: { p: p, races: list }, geometry: g });
    });

    precinctLayer = L.geoJSON({ type: "FeatureCollection", features: feats }, {
      renderer: L.canvas({ padding: 0.5, tolerance: 0 }),
      style: function (f) {
        var rc = f.properties.races[0], v = rc.precincts[f.properties.p], t = total(v);
        if (!t) return { color: "#999", weight: 0.8, opacity: 0.7, fillColor: "#bbb", fillOpacity: 0.25 };
        var lead = leader(v, rc.candidates.length);
        if (lead.tie) return { color: "#fff", weight: 0.8, opacity: 0.9, fillColor: TIE, fillOpacity: 0.45 };
        return { color: "#fff", weight: 0.8, opacity: 0.9, fillColor: CAND_COLORS[lead.i] || "#888", fillOpacity: shade(lead.margin, t) };
      },
      onEachFeature: function (f, layer) {
        layer.bindTooltip(tipHtml(f.properties.p, f.properties.races), { sticky: true, className: "sd-tip", direction: "top", opacity: 1 });
        layer.on({
          mouseover: function (e) { highlight(e.target); },
          mouseout: function (e) { if (hovered === e.target) unhighlight(); },
          click: function (e) { L.DomEvent.stopPropagation(e); highlight(e.target); e.target.openTooltip(e.latlng); }
        });
      }
    }).addTo(map);

    // District outlines: union of each race's precincts, built in scripts/build-saisd.py
    // (approximate — SAISD doesn't publish district GIS).
    races.forEach(function (rc) {
      var fs = feats.filter(function (f) { return f.properties.races.indexOf(rc) !== -1; });
      if (!fs.length) return;
      var lyr = L.geoJSON(rc.outline, { style: { color: INK, weight: 3, opacity: 0.9, fill: false }, interactive: false }).addTo(districtLayer);
      var b = lyr.getBounds();
      // label at the precinct with the most votes, so it lands inside the district
      var best = fs.reduce(function (a, f) { return total(rc.precincts[f.properties.p]) > total(rc.precincts[a.properties.p]) ? f : a; });
      var c = L.geoJSON(best).getBounds().getCenter();
      L.tooltip({ permanent: true, direction: "center", className: "sd-dlabel", interactive: false })
        .setLatLng(c).setContent("D" + rc.district).addTo(districtLayer);
      rc._bounds = b;
    });

    var fitTo = race === "all" ? boundsAll : (races[0] && races[0]._bounds) || boundsAll;
    fit(fitTo, 16);

    legend = L.control({ position: "bottomleft" });
    legend.onAdd = function () {
      var d = L.DomUtil.create("div", "sd-legend");
      var ramp = '<div class="sd-ramp">' + [0, 0.1, 0.2, 0.3, 0.4, 0.5].map(function (m) {
        return '<span style="background:' + CAND_COLORS[0] + ';opacity:' + shade(m) + '"></span>';
      }).join("") + '</div><div style="display:flex;justify-content:space-between;font-size:11px;color:' + MUTED + '"><span>close</span><span>won by 50+ pts</span></div>';
      if (race === "all") {
        d.innerHTML = "<strong>Color = precinct leader</strong><br>" +
          '<span class="sd-sw" style="background:' + CAND_COLORS[0] + '"></span>Race winner<br>' +
          '<span class="sd-sw" style="background:' + CAND_COLORS[1] + '"></span>Runner-up' +
          (el.races.some(function (rc) { return rc.candidates.length > 2; }) ? '<br><span class="sd-sw" style="background:' + CAND_COLORS[2] + '"></span>3rd place' : "") +
          ramp + extraLegend() + '<div style="margin-top:4px"><span class="sd-sw" style="background:none;border:2px dashed ' + INK + ';width:14px;height:10px"></span>SAISD boundary</div>';
      } else {
        var rc = races[0];
        d.innerHTML = "<strong>District " + rc.district + ", " + year + "</strong><br>" + rc.candidates.map(function (c, i) {
          return '<span class="sd-sw" style="background:' + CAND_COLORS[i] + '"></span>' + esc(c);
        }).join("<br>") + ramp + extraLegend();
      }
      return d;
    };
    legend.addTo(map);

    renderCard(el, races);
  }

  function extraLegend() {
    return '<div style="margin-top:4px;font-size:11.5px"><span class="sd-sw" style="background:' + TIE + ';opacity:.6"></span>Tie' +
      ' &nbsp;&middot;&nbsp; fainter = under ' + FEW_VOTES + " votes</div>";
  }
  function total(v) { var t = 0; for (var i = 0; i < v.length - 2; i++) t += v[i]; return t; }
  function leader(v, n) {
    var best = -1, bi = 0, second = -1;
    for (var i = 0; i < n; i++) { if (v[i] > best) { second = best; best = v[i]; bi = i; } else if (v[i] > second) second = v[i]; }
    var t = total(v);
    return { i: bi, tie: best === second, margin: t ? (best - Math.max(second, 0)) / t : 0 };
  }

  function tipHtml(p, list) {
    return list.map(function (rc, k) {
      var v = rc.precincts[p], t = total(v);
      return (k ? '<hr style="border:0;border-top:1px solid #ddd;margin:6px 0">' : "") +
        "<strong>Precinct " + esc(p) + "</strong> &middot; District " + rc.district +
        rc.candidates.map(function (c, i) {
          return '<div class="sd-cand"><span class="sd-sw" style="background:' + CAND_COLORS[i] + '"></span>' + esc(c) +
            '<span class="sd-v">' + fmt(v[i]) + " &middot; " + pct(v[i], t) + "</span></div>";
        }).join("") +
        '<div style="font-size:11.5px;color:' + MUTED + ';margin-top:3px">' + fmt(t) + " votes in this race" +
        (v[v.length - 2] ? " &middot; " + fmt(v[v.length - 2]) + " left it blank" : "") + "</div>";
    }).join("");
  }

  function renderCard(el, races) {
    var boxes = races.map(function (rc) {
      var t = rc.totals.reduce(function (a, b) { return a + b; }, 0);
      return '<div class="sd-race' + (race === "all" ? " clickable" : "") + '" data-d="' + rc.district + '">' +
        '<div class="sd-kicker">District ' + rc.district + " &middot; " + Object.keys(rc.precincts).length + " precincts</div>" +
        rc.candidates.map(function (c, i) {
          return '<div class="sd-cand"><span class="sd-sw" style="background:' + CAND_COLORS[i] + '"></span><span class="sd-name">' +
            (i === 0 ? "<strong>" + esc(c) + " &#10003;</strong>" : esc(c)) + '</span><span class="sd-num">' + fmt(rc.totals[i]) + " &middot; " + pct(rc.totals[i], t) + "</span></div>" +
            '<div class="sd-bar"><span style="width:' + (t ? 100 * rc.totals[i] / t : 0) + "%;background:" + CAND_COLORS[i] + '"></span></div>';
        }).join("") + "</div>";
    }).join("");
    var notes = [];
    notes.push(fmtDate(el.date) + " &middot; official results: <a href=\"" + el.source + '" target="_blank" rel="noopener">Bexar County Elections</a>.');
    if (el.uncontested && el.uncontested.length) notes.push("Also up this year but unopposed (no election held): District " + el.uncontested.join(" and ") + ".");
    notes.push(el.year < 2023
      ? "Trustee districts as drawn before SAISD&rsquo;s 2022 redistricting."
      : "Trustee districts as redrawn by SAISD in 2022.");
    if (el.unmapped.length) notes.push("Not on the map (no published boundary): precinct " + el.unmapped.join(", ") + " &mdash; its votes are included in the totals.");
    notes.push("Precincts are drawn with the boundaries in use at that election, clipped to the SAISD line; district outlines are approximate (built from the precincts that voted in each race).");
    card.innerHTML = '<div class="sd-races">' + boxes + "</div><div class=\"sd-note\">" + notes.join(" ") + "</div>";
    if (race === "all") {
      Array.prototype.forEach.call(card.querySelectorAll(".sd-race.clickable"), function (b) {
        b.addEventListener("click", function () { selectRace(parseInt(b.getAttribute("data-d"), 10)); });
      });
    }
  }
}

  // ---- Drop-off chart: share of ballots left blank for mayor / city council / SAISD trustee ----
  // Independent of the map. Data: saisd-rolloff.json (scripts/saisd-rolloff/).
  function rolloff() {
    var box = document.getElementById("sd-rolloff");
    box.innerHTML = '<p class="sd-loading">Loading&hellip;</p>';
    var SERIES = [["mayor", "Mayor", "--sd-s1"], ["council", "City council", "--sd-s2"], ["trustee", "SAISD trustee", "--sd-s3"]];
    fetch(here("saisd-rolloff.json")).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (rows) {
      var pooled = rows.filter(function (r) { return r.district === "ALL"; });
      var drops = pooled.map(function (r) { return r.matched.drop; });
      var lo = Math.round(Math.min.apply(null, drops)), hi = Math.round(Math.max.apply(null, drops));
      box.innerHTML =
        "<h3>How many voters skip the school board race?</h3>" +
        '<div class="sd-ro-sub">Share of ballots left blank in each race, in the precincts that voted for SAISD trustee</div>' +
        '<div class="sd-ro-legend">' + SERIES.map(function (s) { return '<span><i style="background:var(' + s[2] + ')"></i>' + s[1] + "</span>"; }).join("") + "</div>" +
        '<div class="sd-ro-plot"><div class="sd-ro-svg"></div><div class="sd-ro-tip" hidden></div></div>' +
        '<div class="sd-ro-take">In every election, about <strong>' + lo + "&ndash;" + hi + " of every 100 people who voted for mayor</strong> in these precincts cast no vote for SAISD trustee.</div>" +
        '<div class="sd-ro-note">Blank rate = ballots that had the race on them but left it unmarked. The vote-count comparison uses precincts where all three races were on the same ballots. ' +
        'Source: Bexar County Elections official precinct reports.</div>' +
        '<button type="button" class="sd-ro-toggle" aria-expanded="false">Show table</button><div class="sd-ro-tablewrap" hidden></div>';

      var svgBox = box.querySelector(".sd-ro-svg"), tip = box.querySelector(".sd-ro-tip"), plot = box.querySelector(".sd-ro-plot");
      function draw() {
        var W = Math.max(280, Math.round(plot.clientWidth)), H = W < 520 ? 240 : 280;
        var m = { t: 22, r: 8, b: 30, l: 38 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
        var max = 15, ticks = [0, 5, 10, 15];
        var y = function (v) { return m.t + ih - ih * v / max; };
        var gw = iw / pooled.length, bw = Math.min(34, Math.floor((gw * 0.72 - 4) / 3)), gap = 2;
        var fs = W < 520 ? 10.5 : 12;
        var out = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Share of ballots left blank for mayor, city council and SAISD trustee, by election year">';
        ticks.forEach(function (t) {
          out += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(t) + '" y2="' + y(t) + '" stroke="' + (t ? "#e8e8e8" : "#9a9a9a") + '" stroke-width="1"/>' +
            '<text x="' + (m.l - 6) + '" y="' + (y(t) + 4) + '" text-anchor="end" font-size="' + fs + '">' + t + "%</text>";
        });
        pooled.forEach(function (r, gi) {
          var cx = m.l + gw * gi + gw / 2, x0 = cx - (3 * bw + 2 * gap) / 2;
          out += '<g class="sd-ro-grp" tabindex="0" data-i="' + gi + '"><rect class="sd-ro-band" x="' + (m.l + gw * gi + 2) + '" y="' + m.t + '" width="' + (gw - 4) + '" height="' + (ih + 2) + '" rx="6"/>';
          SERIES.forEach(function (s, si) {
            var v = r[s[0]], bx = x0 + si * (bw + gap), by = y(v), bh = Math.max(1, y(0) - by), rad = Math.min(4, bw / 2, bh);
            // rounded top, square at the baseline
            out += '<path d="M' + bx + "," + y(0) + "V" + (by + rad) + "Q" + bx + "," + by + " " + (bx + rad) + "," + by + "H" + (bx + bw - rad) + "Q" + (bx + bw) + "," + by + " " + (bx + bw) + "," + (by + rad) + "V" + y(0) + 'Z" fill="var(' + s[2] + ')"/>';
            if (s[0] === "trustee") out += '<text class="sd-ro-val" x="' + (bx + bw / 2) + '" y="' + (by - 5) + '" text-anchor="middle" font-size="' + fs + '">' + v.toFixed(1) + "%</text>";
          });
          out += '<text class="sd-ro-year" x="' + cx + '" y="' + (H - 9) + '" text-anchor="middle" font-size="' + (fs + 1) + '">' + r.year + "</text></g>";
        });
        svgBox.innerHTML = out + "</svg>";
        Array.prototype.forEach.call(svgBox.querySelectorAll(".sd-ro-grp"), function (g) {
          var r = pooled[+g.getAttribute("data-i")];
          function show() {
            tip.innerHTML = "<strong>May " + r.year + "</strong> &middot; left blank" +
              SERIES.map(function (s) { return '<div class="r"><i style="background:var(' + s[2] + ')"></i>' + s[1] + "<b>" + r[s[0]].toFixed(1) + "%</b></div>"; }).join("") +
              '<div style="margin-top:5px;color:' + MUTED + '">Votes on the same ballots:<br>mayor ' + fmt(r.matched.mayor) + " &rarr; council " + fmt(r.matched.council) +
              " &rarr; trustee " + fmt(r.matched.trustee) + " (&minus;" + r.matched.drop.toFixed(1) + "%)</div>";
            tip.hidden = false;
            var gb = g.getBoundingClientRect(), pb = plot.getBoundingClientRect(), tw = tip.offsetWidth;
            // beside the group (right if it fits, else left); on narrow screens, above the plot
            var right = gb.right - pb.left + 8, left = gb.left - pb.left - tw - 8;
            if (right + tw <= pb.width) { tip.style.left = right + "px"; tip.style.top = "8px"; }
            else if (left >= 0) { tip.style.left = left + "px"; tip.style.top = "8px"; }
            else { tip.style.left = Math.max(0, Math.min(pb.width - tw, gb.left - pb.left + gb.width / 2 - tw / 2)) + "px"; tip.style.top = (-tip.offsetHeight - 4) + "px"; }
          }
          function hide() { tip.hidden = true; }
          g.addEventListener("mouseenter", show); g.addEventListener("mouseleave", hide);
          g.addEventListener("focus", show); g.addEventListener("blur", hide);
          g.addEventListener("click", show);
        });
      }
      draw();
      if (window.ResizeObserver) new ResizeObserver(function () { if (!plot.clientWidth) return; tip.hidden = true; draw(); }).observe(plot);

      // table view (all districts + pooled)
      var tw = box.querySelector(".sd-ro-tablewrap"), btn = box.querySelector(".sd-ro-toggle");
      tw.innerHTML = "<table><thead><tr><th>Election</th><th>Mayor blank</th><th>Council blank</th><th>Trustee blank</th><th>Mayor votes</th><th>Council votes</th><th>Trustee votes</th><th>Mayor&rarr;trustee</th></tr></thead><tbody>" +
        rows.map(function (r) {
          return '<tr class="' + (r.district === "ALL" ? "pooled" : "") + '"><td>' + r.year + " " + (r.district === "ALL" ? "all races" : "District " + r.district) + "</td><td>" +
            r.mayor.toFixed(1) + "%</td><td>" + r.council.toFixed(1) + "%</td><td>" + r.trustee.toFixed(1) + "%</td><td>" + fmt(r.matched.mayor) + "</td><td>" +
            fmt(r.matched.council) + "</td><td>" + fmt(r.matched.trustee) + "</td><td>&minus;" + r.matched.drop.toFixed(1) + "%</td></tr>";
        }).join("") + "</tbody></table>";
      btn.addEventListener("click", function () {
        tw.hidden = !tw.hidden; btn.textContent = tw.hidden ? "Show table" : "Hide table"; btn.setAttribute("aria-expanded", tw.hidden ? "false" : "true");
      });
    }).catch(function (e) { console.error("SAISD drop-off chart:", e); failed(box, "drop-off chart"); });
  }
  onFirstShow("dropoff", rolloff);

  // ---- District demographics: Census data for the current trustee districts ----
  // Independent of the map. Data: saisd-demographics.json (scripts/build-saisd-demographics.py).
  function demographics() {
    var box = document.getElementById("sd-demo");
    box.innerHTML = '<p class="sd-loading">Loading&hellip;</p>';
    var RACE = ["--sd-r1", "--sd-r2", "--sd-r3", "--sd-r4", "--sd-r5"], RACE_INK = ["#fff", INK, INK, INK, "#fff"];
    var METRICS = [
      ["median_income", "Median household income", "money"],
      ["poverty", "People living in poverty", "pct"],
      ["bachelors", "Adults 25+ with a bachelor&rsquo;s degree", "pct"],
      ["renters", "Households that rent their home", "pct"],
      ["rent_burden", "Renters spending 30%+ of income on rent", "pct"],
      ["limited_english", "Limited-English households", "pct", "No one 14 or older speaks English very well"],
      ["under18", "Residents under 18", "pct", "2020 Census count"],
      ["age65", "Residents 65 and older", "pct"]
    ];
    function name(id) { return id === "SAISD" ? "All SAISD" : id === "Bexar" ? "Bexar County" : "District " + id; }
    function val(a, k) { var v = a[k]; return v == null ? null : typeof v === "number" ? v : v[0]; }
    function moe(a, k) { var v = a[k]; return v && typeof v !== "number" ? v[1] : null; }
    function show(k, v) { return v == null ? "&ndash;" : k === "median_income" ? "$" + (v / 1000).toFixed(1) + "k" : v.toFixed(v >= 10 ? 0 : 1) + "%"; }
    function full(k, v) { return v == null ? "&ndash;" : k === "median_income" ? "$" + fmt(Math.round(v / 100) * 100) : v.toFixed(1) + "%"; }

    fetch(here("saisd-demographics.json")).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (D) {
      var A = {}; D.areas.forEach(function (a) { A[a.id] = a; });
      var dists = D.areas.filter(function (a) { return /^\d$/.test(a.id); });
      var rows = dists.concat([A.SAISD, A.Bexar]);
      var mode = "pop";

      // locator map of the official districts
      var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      function eachPt(g, fn) { (g.type === "Polygon" ? [g.coordinates] : g.coordinates).forEach(function (poly) { poly.forEach(function (ring) { ring.forEach(fn); }); }); }
      Object.keys(D.outlines).forEach(function (d) { eachPt(D.outlines[d], function (p) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }); });
      var kx = Math.cos((minY + maxY) / 2 * Math.PI / 180), W = 190, sc = W / ((maxX - minX) * kx), H = Math.ceil((maxY - minY) * sc);
      function px(p) { return ((p[0] - minX) * kx * sc).toFixed(1) + "," + ((maxY - p[1]) * sc).toFixed(1); }
      var loc = '<svg viewBox="-2 -2 ' + (W + 4) + " " + (H + 4) + '" role="img" aria-label="Map of SAISD&rsquo;s seven trustee districts">' +
        Object.keys(D.outlines).sort().map(function (d) {
          var g = D.outlines[d], path = "";
          (g.type === "Polygon" ? [g.coordinates] : g.coordinates).forEach(function (poly) { poly.forEach(function (ring) { path += "M" + ring.map(px).join("L") + "Z"; }); });
          return '<path data-d="' + d + '" d="' + path + '"/>';
        }).join("") +
        Object.keys(D.labels).map(function (d) { var p = px(D.labels[d]).split(","); return '<text x="' + p[0] + '" y="' + (+p[1] + 4) + '" text-anchor="middle">' + d + "</text>"; }).join("") + "</svg>";

      box.innerHTML =
        "<h3>Who lives in each district?</h3>" +
        '<div class="sd-d-sub">Census data for SAISD&rsquo;s seven trustee districts as redrawn in 2022 (in use since the May 2023 election), with all of SAISD and Bexar County for comparison.</div>' +
        '<div class="sd-d-top"><div class="sd-d-main">' +
        '<h4 style="margin-top:0">Race and ethnicity</h4>' +
        '<div class="sd-d-tabs" role="tablist" aria-label="Population"><button type="button" class="sd-d-tab" role="tab" data-m="pop">All residents</button>' +
        '<button type="button" class="sd-d-tab" role="tab" data-m="cvap">Eligible voters (citizens 18+)</button></div>' +
        '<div class="sd-d-legend">' + D.race_labels.map(function (l, i) { return '<span><i style="background:var(' + RACE[i] + ')"></i>' + esc(l) + "</span>"; }).join("") + "</div>" +
        '<div class="sd-d-race"></div></div>' +
        '<div class="sd-d-loc">' + loc + '<div class="cap">Trustee districts (SAISD map)</div></div></div>' +
        "<h4>Neighborhood snapshot</h4>" +
        '<div class="sd-d-sub" style="margin-bottom:4px">Bars are districts 1&ndash;7; the dashed line is SAISD overall. Hover for the margin of error.</div>' +
        '<div class="sd-d-grid"></div>' +
        '<button type="button" class="sd-d-toggle" aria-expanded="false">Show table</button><div class="sd-d-tablewrap" hidden></div>' +
        '<div class="sd-d-note">Race and ethnicity: White, Black, Asian and other are non-Hispanic; Hispanic or Latino is any race. ' +
        "All residents: 2020 Census counts. Eligible voters: Census citizen voting-age population estimates, 2020&ndash;2024. " +
        "Everything else: American Community Survey 2019&ndash;2023 five-year estimates. Survey figures are split from census block groups into districts by population, so each comes with a margin of error of a few points (90% confidence). Treat small gaps between districts as ties. " +
        "District lines: SAISD&rsquo;s published trustee district map. The 2017&ndash;2021 elections used older lines that SAISD hasn&rsquo;t published, so these figures describe the current districts only.</div>" +
        '<div class="sd-d-tip" hidden></div>';

      var tip = box.querySelector(".sd-d-tip"), raceBox = box.querySelector(".sd-d-race");
      function hl(d) {
        Array.prototype.forEach.call(box.querySelectorAll("[data-d]"), function (el) {
          var on = d != null && el.getAttribute("data-d") === d;
          if (el.tagName.toLowerCase() === "path") el.classList.toggle("on", on); else el.classList.toggle("hl", on);
        });
      }
      function place(el) {
        if (!el.getBoundingClientRect().width && el.children.length > 1) el = el.children[1]; // display:contents rows: anchor to the bar
        var b = el.getBoundingClientRect(), r = box.getBoundingClientRect(), tw = tip.offsetWidth;
        var left = Math.min(Math.max(8, b.left - r.left + b.width / 2 - tw / 2), r.width - tw - 8);
        var top = b.bottom - r.top + 6;
        tip.style.left = left + "px"; tip.style.top = top + "px";
      }
      function hover(el, d, html) {
        el.addEventListener("mouseenter", function () { hl(d); tip.innerHTML = html(); tip.hidden = false; place(el); });
        el.addEventListener("mouseleave", function () { hl(null); tip.hidden = true; });
        el.addEventListener("click", function () { hl(d); tip.innerHTML = html(); tip.hidden = false; place(el); });
      }

      function shares(a) {
        if (mode === "pop") return a.race_pop.map(function (n) { return [100 * n / a.pop, null]; });
        return a.race_cvap.map(function (x) { return x ? [x[0], x[1]] : [0, null]; });
      }
      function drawRace() {
        Array.prototype.forEach.call(box.querySelectorAll(".sd-d-tab"), function (b) {
          var on = b.getAttribute("data-m") === mode; b.classList.toggle("active", on); b.setAttribute("aria-selected", on ? "true" : "false");
        });
        raceBox.innerHTML = rows.map(function (a, i) {
          var s = shares(a);
          return '<div class="sd-d-row' + (i === dists.length ? " sep" : "") + '"' + (/^\d$/.test(a.id) ? ' data-d="' + a.id + '"' : "") + ' data-i="' + i + '">' +
            '<span class="sd-d-name">' + name(a.id) + '</span><span class="sd-d-seg">' +
            s.map(function (x, k) { return x[0] > 0 ? '<span data-k="' + k + '" style="flex:' + x[0].toFixed(2) + " 1 0;background:var(" + RACE[k] + ");color:" + RACE_INK[k] + '"></span>' : ""; }).join("") +
            '</span><span class="sd-d-cnt">' + (mode === "pop" ? fmt(a.pop) : fmt(a.cvap[0])) + "</span></div>";
        }).join("") + '<div class="sd-d-row" style="padding-top:0"><span class="sd-d-name"></span><span style="flex:1 1 auto"></span><span class="sd-d-cnt" style="font-size:11px">' + (mode === "pop" ? "people" : "eligible") + "</span></div>";
        labelSegments();
        Array.prototype.forEach.call(raceBox.querySelectorAll(".sd-d-row[data-i]"), function (row) {
          var a = rows[+row.getAttribute("data-i")];
          hover(row, /^\d$/.test(a.id) ? a.id : null, function () {
            var s = shares(a);
            return "<strong>" + name(a.id) + "</strong> &middot; " + (mode === "pop" ? fmt(a.pop) + " residents (2020)" : fmt(a.cvap[0]) + " &plusmn;" + fmt(a.cvap[1]) + " eligible voters") +
              D.race_labels.map(function (l, k) {
                return '<div class="r"><i style="background:var(' + RACE[k] + ')"></i>' + esc(l) + "<b>" + s[k][0].toFixed(1) + "%" + (s[k][1] != null ? " &plusmn;" + s[k][1].toFixed(1) : "") + "</b></div>";
              }).join("");
          });
        });
      }
      // a percent goes inside a segment only when it fits
      function labelSegments() {
        Array.prototype.forEach.call(raceBox.querySelectorAll(".sd-d-seg span"), function (sp) {
          var row = rows[+sp.parentNode.parentNode.getAttribute("data-i")], v = shares(row)[+sp.getAttribute("data-k")][0];
          sp.textContent = sp.getBoundingClientRect().width >= 34 ? Math.round(v) + "%" : "";
        });
      }
      Array.prototype.forEach.call(box.querySelectorAll(".sd-d-tab"), function (b) {
        b.addEventListener("click", function () { mode = b.getAttribute("data-m"); drawRace(); });
      });
      drawRace();
      if (window.ResizeObserver) new ResizeObserver(function () { if (raceBox.clientWidth) labelSegments(); }).observe(raceBox);

      // snapshot cards: one metric each, districts 1-7 as bars, SAISD as a dashed reference line
      var grid = box.querySelector(".sd-d-grid");
      grid.innerHTML = METRICS.map(function (m) {
        var k = m[0], max = 0;
        rows.forEach(function (a) { max = Math.max(max, val(a, k) || 0); });
        max *= 1.05;
        var ref = val(A.SAISD, k);
        return '<div class="sd-d-card"><b class="t">' + m[1] + '</b><div class="sd-d-bars">' +
          dists.map(function (a, i) {
            var v = val(a, k), gr = "grid-row:" + (i + 1) + ";";
            return '<span class="hit" data-d="' + a.id + '" data-k="' + k + '"><span class="l" style="' + gr + 'grid-column:1">' + a.id + '</span><span class="tr" style="' + gr + 'grid-column:2"><span style="width:' + (100 * (v || 0) / max).toFixed(1) + '%"></span></span><span class="v" style="' + gr + 'grid-column:3">' + show(k, v) + "</span></span>";
          }).join("") +
          '<span class="ref"><i style="left:' + (100 * ref / max).toFixed(1) + '%"></i></span></div>' +
          '<div class="cap">SAISD ' + full(k, ref) + " &middot; Bexar County " + full(k, val(A.Bexar, k)) + (m[3] ? " &middot; " + m[3] : "") + "</div></div>";
      }).join("");
      Array.prototype.forEach.call(grid.querySelectorAll(".hit"), function (h) {
        var d = h.getAttribute("data-d"), k = h.getAttribute("data-k"), m = METRICS.filter(function (x) { return x[0] === k; })[0];
        hover(h, d, function () {
          var a = A[d], e = moe(a, k);
          return "<strong>District " + d + "</strong> &middot; " + m[1] +
            '<div class="r">District ' + d + "<b>" + full(k, val(a, k)) + (e != null ? " &plusmn;" + e.toFixed(1) : "") + "</b></div>" +
            '<div class="r">All SAISD<b>' + full(k, val(A.SAISD, k)) + "</b></div>" +
            '<div class="r">Bexar County<b>' + full(k, val(A.Bexar, k)) + "</b></div>" +
            (k === "median_income" ? '<div style="color:' + MUTED + ';margin-top:3px">Estimated from income brackets.</div>' : "");
        });
      });
      Array.prototype.forEach.call(box.querySelectorAll(".sd-d-loc path"), function (p) {
        var d = p.getAttribute("data-d");
        p.addEventListener("mouseenter", function () { hl(d); }); p.addEventListener("mouseleave", function () { hl(null); });
      });

      // table view: every number, with margins of error
      var tw = box.querySelector(".sd-d-tablewrap"), btn = box.querySelector(".sd-d-toggle");
      var cell = function (a, k) { var e = moe(a, k); return full(k, val(a, k)) + (e != null ? " <small>&plusmn;" + e.toFixed(1) + "</small>" : ""); };
      tw.innerHTML = "<table><thead><tr><th></th>" + rows.map(function (a) { return "<th>" + name(a.id).replace("District ", "D") + "</th>"; }).join("") + "</tr></thead><tbody>" +
        "<tr><td>Residents (2020)</td>" + rows.map(function (a) { return "<td>" + fmt(a.pop) + "</td>"; }).join("") + "</tr>" +
        "<tr><td>Eligible voters</td>" + rows.map(function (a) { return "<td>" + fmt(a.cvap[0]) + " <small>&plusmn;" + fmt(a.cvap[1]) + "</small></td>"; }).join("") + "</tr>" +
        D.race_labels.map(function (l, i) { return "<tr><td>" + esc(l) + ", residents</td>" + rows.map(function (a) { return "<td>" + (100 * a.race_pop[i] / a.pop).toFixed(1) + "%</td>"; }).join("") + "</tr>"; }).join("") +
        D.race_labels.map(function (l, i) { return "<tr><td>" + esc(l) + ", eligible voters</td>" + rows.map(function (a) { var x = a.race_cvap[i]; return "<td>" + (x ? x[0].toFixed(1) + "% <small>&plusmn;" + x[1].toFixed(1) + "</small>" : "&ndash;") + "</td>"; }).join("") + "</tr>"; }).join("") +
        METRICS.map(function (m) { return "<tr><td>" + m[1] + "</td>" + rows.map(function (a) { return "<td>" + cell(a, m[0]) + "</td>"; }).join("") + "</tr>"; }).join("") +
        "</tbody></table>";
      btn.addEventListener("click", function () {
        tw.hidden = !tw.hidden; btn.textContent = tw.hidden ? "Show table" : "Hide table"; btn.setAttribute("aria-expanded", tw.hidden ? "false" : "true");
      });
    }).catch(function (e) { console.error("SAISD demographics:", e); failed(box, "district data"); });
  }
  onFirstShow("demographics", demographics);
  // ---- Who voted in May 2025: voters vs. registered voters, per trustee district ----
  // Independent of the map. Data: saisd-turnout.json (scripts/build-saisd-turnout.py). District totals only.
  function turnout() {
    var box = document.getElementById("sd-turnout");
    box.innerHTML = '<p class="sd-loading">Loading&hellip;</p>';
    var SER = [["registered", "Registered voters", "--sd-reg"], ["voted", "Voted May 3, 2025", "--sd-vot"]];
    function name(id) { return id === "SAISD" ? "All SAISD" : "District " + id; }
    function p0(x) { return x == null ? "&ndash;" : Math.round(x) + "%"; }
    function p1(x) { return x == null ? "&ndash;" : x.toFixed(1) + "%"; }
    function c(x) { return x ? x[1] : null; }                 // [count, share] -> share (null if suppressed)
    function n(x) { return x ? fmt(x[0]) : "fewer than 10"; }
    var BALLOT = { contested: "trustee race on the ballot", uncontested: "trustee seat uncontested, not on the ballot", "not up": "no trustee seat up" };

    fetch(here("saisd-turnout.json")).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (T) {
      var A = {}; T.areas.forEach(function (a) { A[a.id] = a; });
      var ids = ["SAISD"].concat(T.areas.filter(function (a) { return /^\d$/.test(a.id); }).map(function (a) { return a.id; }));
      var sel = "SAISD";

      box.innerHTML =
        "<h3>Who voted in May 2025?</h3>" +
        '<div class="sd-t-sub">People who voted in the May 3, 2025 joint city and school election, compared with all registered voters in the same trustee district. ' +
        "Only Districts 1 and 3 had a trustee race; everywhere else the ballot was the San Antonio mayor and council races and an Alamo Colleges proposition.</div>" +
        '<div class="sd-t-tabs" role="tablist" aria-label="District">' + ids.map(function (id) {
          return '<button type="button" class="sd-t-tab" role="tab" data-id="' + id + '">' + (id === "SAISD" ? "All SAISD" : "D" + id) + "</button>";
        }).join("") + "</div>" +
        '<div class="sd-t-kpis"></div>' +
        '<div class="sd-t-legend">' + SER.map(function (s) { return '<span><i style="background:var(' + s[2] + ')"></i>' + s[1] + "</span>"; }).join("") + "</div>" +
        '<div class="sd-t-grid"></div>' +
        '<button type="button" class="sd-t-toggle" aria-expanded="false">Show table</button><div class="sd-t-tablewrap" hidden></div>' +
        '<div class="sd-t-note">Voters are matched by voter ID from Bexar County&rsquo;s public May 2025 voter rosters to the county&rsquo;s 2026 voter lists, which supply age and gender; ' +
        "the 1% who had left the rolls can&rsquo;t be matched and are left out. <b>Spanish surname (county flag)</b> is the county&rsquo;s surname flag on each voter record. It is not race, and it undercounts Hispanic voters. " +
        "Groups of fewer than 10 people are left blank. District lines: SAISD&rsquo;s 2022 trustee district map.</div>" +
        '<details class="sd-t-note"><summary>How these numbers were made</summary><ul>' + T.notes.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul></details>" +
        '<div class="sd-t-tip" hidden></div>';

      var tip = box.querySelector(".sd-t-tip"), grid = box.querySelector(".sd-t-grid"), kpis = box.querySelector(".sd-t-kpis");
      function place(el) {
        var b = el.getBoundingClientRect(), r = box.getBoundingClientRect(), tw = tip.offsetWidth;
        tip.style.left = Math.min(Math.max(8, b.left - r.left + b.width / 2 - tw / 2), r.width - tw - 8) + "px";
        tip.style.top = (b.bottom - r.top + 6) + "px";
      }
      function hover(el, html) {
        function on() { tip.innerHTML = html(); tip.hidden = false; place(el); }
        function off() { tip.hidden = true; }
        el.addEventListener("mouseenter", on); el.addEventListener("mouseleave", off);
        el.addEventListener("focus", on); el.addEventListener("blur", off); el.addEventListener("click", on);
      }
      function trow(label, value, key) { return '<div class="r">' + (key ? '<i style="background:var(' + key + ')"></i>' : "") + label + "<b>" + value + "</b></div>"; }
      // one bar; the value goes at the tip of the voted bar only (selective labels; the rest is in tooltip + table)
      function bar(x, max, key, lab, cls) {
        var w = x == null ? 0 : 100 * x / max;
        return '<div class="sd-t-bar' + (cls || "") + '"><i style="width:calc(' + w.toFixed(2) + "% - " + (lab ? 40 * w / 100 : 0).toFixed(1) + "px);background:var(" + key + ')"></i>' +
          (lab ? "<span>" + lab(x) + "</span>" : x == null ? '<span class="m">&ndash;</span>' : "") + "</div>";
      }
      function pair(label, reg, vot, max, i) {
        return '<div class="sd-t-row" tabindex="0" data-i="' + i + '"><span class="l">' + label + "</span>" +
          '<div class="sd-t-bars">' + bar(reg, max, "--sd-reg") + bar(vot, max, "--sd-vot", p0) + "</div></div>";
      }

      function draw() {
        var a = A[sel], ma = a.median_age;
        Array.prototype.forEach.call(box.querySelectorAll(".sd-t-tab"), function (b) {
          var on = b.getAttribute("data-id") === sel; b.classList.toggle("active", on); b.setAttribute("aria-selected", on ? "true" : "false");
        });
        kpis.innerHTML =
          '<div class="sd-t-kpi"><div class="k">Turnout</div><div class="n">' + p1(a.turnout) + '</div><div class="s">' + fmt(a.voted) + " voters, " + fmt(a.registered) + " registered</div></div>" +
          '<div class="sd-t-kpi"><div class="k">Median age</div><div class="n">' + (ma.voted == null ? "&ndash;" : ma.voted) + " <small>vs " + (ma.registered == null ? "&ndash;" : ma.registered) + '</small></div><div class="s">voters vs registered</div></div>' +
          '<div class="sd-t-kpi"><div class="k">65 and older</div><div class="n">' + p0(c(a.age.voted[3])) + " <small>vs " + p0(c(a.age.registered[3])) + '</small></div><div class="s">of voters vs registered</div></div>' +
          '<div class="sd-t-kpi"><div class="k">Spanish surname (county flag)</div><div class="n">' + p0(c(a.surname.voted)) + " <small>vs " + p0(c(a.surname.registered)) + '</small></div><div class="s">of voters vs registered</div></div>';

        function mx(list) { var m = 5; list.forEach(function (x) { if (x) m = Math.max(m, x[1]); }); return m * 1.04; }
        var ageMax = mx(a.age.registered.concat(a.age.voted)), gMax = mx(a.gender.registered.concat(a.gender.voted)), mMax = mx(a.method);
        var tMax = 5; ids.forEach(function (id) { tMax = Math.max(tMax, A[id].turnout || 0); }); tMax *= 1.04;

        grid.innerHTML =
          '<div class="sd-t-card" data-c="age"><b class="t">Age on election day</b>' +
          T.age_labels.map(function (l, i) { return pair(esc(l), c(a.age.registered[i]), c(a.age.voted[i]), ageMax, i); }).join("") +
          '<div class="cap">Share of each group. Hover for turnout by age and the adult population (Census).</div></div>' +
          '<div class="sd-t-card" data-c="gender" style="--sd-lw:96px"><b class="t">Gender on the voter record</b>' +
          T.gender_labels.map(function (l, i) { return pair(esc(l), c(a.gender.registered[i]), c(a.gender.voted[i]), gMax, i); }).join("") +
          '<div class="cap">Women are ' + p1(a.gender.adults_women && a.gender.adults_women[0]) + " of all adults here (Census estimate).</div></div>" +
          '<div class="sd-t-card" data-c="surname" style="--sd-lw:96px"><b class="t">Spanish surname (county flag)</b>' +
          pair("Flagged", c(a.surname.registered), c(a.surname.voted), 100, 0) +
          '<div class="cap">The county&rsquo;s surname flag, not race. It misses many Hispanic voters (often married women), so it runs below the Census estimate of Hispanic eligible voters here (' +
          p0(a.surname.hispanic_cvap && a.surname.hispanic_cvap[0]) + "). Compare voters with registrants, not with that figure.</div></div>" +
          '<div class="sd-t-card" data-c="method" style="--sd-lw:96px"><b class="t">How they voted</b>' +
          T.method_labels.map(function (l, i) {
            return '<div class="sd-t-row" tabindex="0" data-i="' + i + '"><span class="l">' + esc(l) + '</span><div class="sd-t-bars">' + bar(c(a.method[i]), mMax, "--sd-vot", p0, " one") + "</div></div>";
          }).join("") + '<div class="cap">Share of voters.</div></div>' +
          '<div class="sd-t-card wide" data-c="turnout" style="--sd-lw:96px"><b class="t">Turnout by district</b>' +
          ids.slice(1).concat(["SAISD"]).map(function (id) {
            return '<div class="sd-t-row' + (id === sel ? " hl" : "") + '" tabindex="0" data-id="' + id + '"' + (id === "SAISD" ? ' style="margin-top:6px;border-top:1px solid #e5e5e5;border-radius:0 0 6px 6px"' : "") + ">" +
              '<span class="l">' + name(id) + (A[id].ballot === "contested" ? "<small>trustee race</small>" : "") + "</span>" +
              '<div class="sd-t-bars">' + bar(A[id].turnout, tMax, "--sd-vot", p1, " one") + "</div></div>";
          }).join("") +
          '<div class="cap">Share of registered voters who voted. Districts 1 and 3 had a contested trustee race; the rest voted only in the city and Alamo Colleges contests. Click a district to show it above.</div></div>';

        function rows(card, fn) { Array.prototype.forEach.call(grid.querySelectorAll('[data-c="' + card + '"] .sd-t-row'), fn); }
        rows("age", function (row) {
          var i = +row.getAttribute("data-i");
          hover(row, function () {
            var ad = a.age.adults[i];
            return "<strong>Age " + esc(T.age_labels[i]) + "</strong> &middot; " + name(sel) +
              trow(SER[1][1], p1(c(a.age.voted[i])) + " &middot; " + n(a.age.voted[i]), SER[1][2]) +
              trow(SER[0][1], p1(c(a.age.registered[i])) + " &middot; " + n(a.age.registered[i]), SER[0][2]) +
              trow("All adults (Census)", ad ? ad[0].toFixed(1) + "% &plusmn;" + ad[1].toFixed(1) : "&ndash;") +
              '<div class="d">' + (a.age.turnout[i] == null ? "Turnout not shown (small group)." : p1(a.age.turnout[i]) + " of registered voters this age voted.") + "</div>";
          });
        });
        rows("gender", function (row) {
          var i = +row.getAttribute("data-i");
          hover(row, function () {
            return "<strong>" + esc(T.gender_labels[i]) + "</strong> &middot; " + name(sel) +
              trow(SER[1][1], p1(c(a.gender.voted[i])) + " &middot; " + n(a.gender.voted[i]), SER[1][2]) +
              trow(SER[0][1], p1(c(a.gender.registered[i])) + " &middot; " + n(a.gender.registered[i]), SER[0][2]) +
              '<div class="d">' + (a.gender.turnout[i] == null ? "Turnout not shown (small group)." : p1(a.gender.turnout[i]) + " of this group voted.") + "</div>";
          });
        });
        rows("surname", function (row) {
          hover(row, function () {
            var s = a.surname;
            return "<strong>Spanish surname (county flag)</strong> &middot; " + name(sel) +
              trow(SER[1][1], p1(c(s.voted)) + " &middot; " + n(s.voted), SER[1][2]) +
              trow(SER[0][1], p1(c(s.registered)) + " &middot; " + n(s.registered), SER[0][2]) +
              '<div class="d">Turnout: ' + p1(s.turnout[0]) + " of flagged registrants voted, " + p1(s.turnout[1]) + " of the rest.</div>";
          });
        });
        rows("method", function (row) {
          var i = +row.getAttribute("data-i");
          hover(row, function () { return "<strong>" + esc(T.method_labels[i]) + "</strong> &middot; " + name(sel) + trow("Share of voters", p1(c(a.method[i])) + " &middot; " + n(a.method[i]), "--sd-vot"); });
        });
        rows("turnout", function (row) {
          var id = row.getAttribute("data-id"), d = A[id];
          hover(row, function () {
            return "<strong>" + name(id) + "</strong>" + (id === "SAISD" ? "" : " &middot; " + BALLOT[d.ballot]) +
              trow("Turnout", p1(d.turnout), "--sd-vot") + trow("Voted", fmt(d.voted)) + trow("Registered", fmt(d.registered)) +
              trow("Voters per 100 eligible adults", d.voted_per_100_cvap == null ? "&ndash;" : d.voted_per_100_cvap.toFixed(1));
          });
          row.addEventListener("click", function () { if (id !== sel) { sel = id; tip.hidden = true; draw(); } });
        });
      }
      Array.prototype.forEach.call(box.querySelectorAll(".sd-t-tab"), function (b) {
        b.addEventListener("click", function () { sel = b.getAttribute("data-id"); tip.hidden = true; draw(); });
      });
      draw();

      // table view: every published number, all areas
      var tw = box.querySelector(".sd-t-tablewrap"), btn = box.querySelector(".sd-t-toggle");
      function cells(f) { return ids.map(function (id) { return "<td>" + f(A[id]) + "</td>"; }).join(""); }
      function cnt(x) { return x ? fmt(x[0]) + " <small>" + x[1].toFixed(1) + "%</small>" : "&ndash;"; }
      function moe(x) { return x ? x[0].toFixed(1) + "% <small>&plusmn;" + x[1].toFixed(1) + "</small>" : "&ndash;"; }
      function head(t) { return '<tr><td class="h" colspan="' + (ids.length + 1) + '">' + t + "</td></tr>"; }
      function line(t, f) { return "<tr><td>" + t + "</td>" + cells(f) + "</tr>"; }
      function group(t, labels, f) { return head(t) + labels.map(function (l, i) { return line(esc(l), function (a) { return f(a, i); }); }).join(""); }
      tw.innerHTML = "<table><thead><tr><th></th>" + ids.map(function (id) { return "<th>" + (id === "SAISD" ? "All SAISD" : "D" + id) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        line("Registered voters", function (a) { return fmt(a.registered); }) +
        line("Voted May 3, 2025", function (a) { return fmt(a.voted); }) +
        line("Turnout", function (a) { return p1(a.turnout); }) +
        line("Voters per 100 eligible adults", function (a) { return a.voted_per_100_cvap == null ? "&ndash;" : a.voted_per_100_cvap.toFixed(1); }) +
        line("Trustee race on the ballot", function (a) { return a.id === "SAISD" ? "D1, D3" : a.ballot === "contested" ? "yes" : "no"; }) +
        line("Median age, voters", function (a) { return a.median_age.voted == null ? "&ndash;" : a.median_age.voted; }) +
        line("Median age, registered", function (a) { return a.median_age.registered == null ? "&ndash;" : a.median_age.registered; }) +
        group("Age, voters", T.age_labels, function (a, i) { return cnt(a.age.voted[i]); }) +
        group("Age, registered voters", T.age_labels, function (a, i) { return cnt(a.age.registered[i]); }) +
        group("Age, all adults (Census estimate)", T.age_labels, function (a, i) { return moe(a.age.adults[i]); }) +
        group("Turnout by age", T.age_labels, function (a, i) { return p1(a.age.turnout[i]); }) +
        group("Gender, voters", T.gender_labels, function (a, i) { return cnt(a.gender.voted[i]); }) +
        group("Gender, registered voters", T.gender_labels, function (a, i) { return cnt(a.gender.registered[i]); }) +
        line("Women, all adults (Census estimate)", function (a) { return moe(a.gender.adults_women); }) +
        head("Spanish surname (county flag)") +
        line("Voters", function (a) { return cnt(a.surname.voted); }) +
        line("Registered voters", function (a) { return cnt(a.surname.registered); }) +
        line("Turnout, flagged / not flagged", function (a) { return p1(a.surname.turnout[0]) + " / " + p1(a.surname.turnout[1]); }) +
        line("Hispanic eligible voters (Census estimate)", function (a) { return moe(a.surname.hispanic_cvap); }) +
        group("How they voted", T.method_labels, function (a, i) { return cnt(a.method[i]); }) +
        head("Matching") +
        line("2025 roster voters placed here", function (a) { return fmt(a.match.roster_voters); }) +
        line("Matched to the 2026 voter lists", function (a) { return p1(a.match.rate); }) +
        line("Official trustee-race ballots", function (a) { return a.official_trustee_ballots ? fmt(a.official_trustee_ballots) : "&ndash;"; }) +
        "</tbody></table>";
      btn.addEventListener("click", function () {
        tw.hidden = !tw.hidden; btn.textContent = tw.hidden ? "Show table" : "Hide table"; btn.setAttribute("aria-expanded", tw.hidden ? "false" : "true");
      });
    }).catch(function (e) { console.error("SAISD turnout:", e); failed(box, "turnout data"); });
  }
  onFirstShow("demographics", turnout);

  // ---- Campaign money: itemized contributions per candidate, by race and over time ----
  // Independent of the map. Data: saisd-finance.json (saisd_finance repo: export_web.py).
  function finance() {
    var box = document.getElementById("sd-fin");
    box.innerHTML = '<p class="sd-loading">Loading&hellip;</p>';
    var SRC = [["pac", "PACs &amp; political committees", "--sd-pac"], ["other", "Individuals, businesses &amp; other", "--sd-ind"]];
    function money(n) { return "$" + Math.round(n).toLocaleString(); }
    function short(n) { return n >= 1000 ? "$" + (n / 1000).toFixed(n >= 10000 || n % 1000 === 0 ? 0 : 1) + "k" : "$" + Math.round(n); }
    function half(b) { return (b[1] === 1 ? "Jan&ndash;Jun " : "Jul&ndash;Dec ") + b[0]; }

    fetch(here("saisd-finance.json")).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (D) {
      var byId = {}; D.candidates.forEach(function (c) { byId[c.id] = c; });
      var view = "all", sel = D.candidates[0].id;
      // which ballots each filer appeared on (from the election results)
      var ran = {};
      D.elections.forEach(function (e) {
        e.races.forEach(function (rc) {
          rc.candidates.forEach(function (p) { if (p.id) (ran[p.id] = ran[p.id] || []).push({ year: e.year, won: p.won, district: rc.district }); });
        });
      });
      // half-year bins of the run-up to a May election: Jul two years before through Jun of the election year
      function windowBins(y) {
        var out = {};
        D.bins.forEach(function (b, i) { if ((b[0] === y - 2 && b[1] === 2) || b[0] === y - 1 || (b[0] === y && b[1] === 1)) out[i] = 1; });
        return out;
      }
      function sumBins(c, bins) {
        var s = { pac: 0, other: 0, n: 0, reported: false, missing: false };
        c.series.forEach(function (p) { if (bins[p[0]]) { s.pac += p[1]; s.other += p[2]; s.n += p[3]; s.reported = true; } });
        c.missing.forEach(function (i) { if (bins[i]) s.missing = true; });
        return s;
      }

      var years = D.elections.map(function (e) { return e.year; });
      box.innerHTML =
        "<h3>Who&rsquo;s funding SAISD trustee campaigns?</h3>" +
        '<div class="sd-f-sub">Contributions listed on the campaign finance reports candidates filed with SAISD, ' + half(D.bins[0]).replace(/^Jul&ndash;Dec /, "July ") +
        " &ndash; " + half(D.bins[D.bins.length - 1]).replace(/^Jan&ndash;Jun /, "June ") + '. Pick a candidate to see their money over time.</div>' +
        '<div class="sd-f-tabs" role="tablist" aria-label="Campaign money view"><button type="button" class="sd-f-tab" role="tab" data-v="all">All candidates</button>' +
        years.map(function (y) { return '<button type="button" class="sd-f-tab" role="tab" data-v="' + y + '">' + y + " races</button>"; }).join("") + "</div>" +
        '<div class="sd-f-legend">' + SRC.map(function (s) { return '<span><i style="background:var(' + s[2] + ')"></i>' + s[1] + "</span>"; }).join("") + "</div>" +
        '<div class="sd-f-rank"></div>' +
        '<div class="sd-f-detail"><h4></h4><div class="sd-f-stats"></div>' +
        '<div class="sd-f-legend">' + SRC.map(function (s) { return '<span><i style="background:var(' + s[2] + ')"></i>' + s[1] + "</span>"; }).join("") +
        '<span><i class="miss"></i>Report not posted by SAISD</span></div>' +
        '<div class="sd-f-plot"><div class="sd-f-svg"></div><div class="sd-f-tip" hidden></div></div>' +
        '<div class="sd-f-top"></div>' +
        '<button type="button" class="sd-f-toggle" aria-expanded="false">Show table</button><div class="sd-f-tablewrap" hidden></div></div>' +
        '<div class="sd-f-note">Amounts are the itemized contributions (cash and in-kind) on each report, by the date of the gift. ' +
        "Small gifts a filer didn&rsquo;t itemize appear only as a lump sum on the cover sheet and aren&rsquo;t charted. " +
        "Amended reports replace the originals. &ldquo;PACs &amp; political committees&rdquo; covers groups such as the San Antonio Alliance PAC, San Antonio Kids First and Leadership for Educational Equity. " +
        "Some reports were never posted on SAISD&rsquo;s site, including every May 2019 pre-election report, so those campaigns look smaller than they were. " +
        'Source: <a href="https://www.saisd.net/page/campaign-finance-reports" target="_blank" rel="noopener" style="color:' + INK + '">SAISD campaign finance reports</a>, transcribed by hand and double-checked.</div>';

      var rank = box.querySelector(".sd-f-rank");
      Array.prototype.forEach.call(box.querySelectorAll(".sd-f-tab"), function (b) {
        b.addEventListener("click", function () { var v = b.getAttribute("data-v"); setView(v === "all" ? "all" : parseInt(v, 10)); });
      });

      function bar(pac, other, max) {
        var w = function (v) { return max ? (100 * v / max) : 0; };
        return '<span class="sd-f-track">' + (pac > 0 ? '<span style="width:' + w(pac) + '%;background:var(--sd-pac)"></span>' : "") +
          (other > 0 ? '<span style="width:' + w(other) + '%;background:var(--sd-ind)"></span>' : "") + "</span>";
      }
      function row(id, nameHtml, pac, other, max, valHtml) {
        return '<button type="button" class="sd-f-row' + (id === sel ? " sel" : "") + '" data-id="' + id + '" aria-pressed="' + (id === sel) + '">' +
          '<span class="sd-f-name">' + nameHtml + "</span>" + bar(pac, other, max) + '<span class="sd-f-val">' + valHtml + "</span></button>";
      }

      function setView(v) {
        view = v;
        Array.prototype.forEach.call(box.querySelectorAll(".sd-f-tab"), function (b) {
          var on = b.getAttribute("data-v") === String(v);
          b.classList.toggle("active", on); b.setAttribute("aria-selected", on ? "true" : "false");
        });
        var html = "", first = null;
        if (v === "all") {
          var withMoney = D.candidates.filter(function (c) { return c.total > 0; });
          var max = withMoney[0].total;
          first = withMoney[0].id;
          html = withMoney.map(function (c) {
            return row(c.id, esc(c.name) + "<small>D" + c.district + "</small>", c.pac, c.total - c.pac, max, money(c.total));
          }).join("");
          var zero = D.candidates.filter(function (c) { return c.total === 0 && c.posted > 0; }).map(function (c) { return esc(c.name); });
          var none = D.candidates.filter(function (c) { return c.posted === 0; }).map(function (c) { return esc(c.name); });
          html += '<div class="sd-f-note">Totals cover every report each candidate filed, July 2014 &ndash; June 2026, across all their campaigns.' +
            (zero.length ? " Filed reports but listed no contributions: " + zero.join(", ") + "." : "") +
            (none.length ? " Ran in 2019, but SAISD hasn&rsquo;t posted any of their reports: " + none.join(", ") + "." : "") + "</div>";
        } else {
          var el = D.elections.filter(function (e) { return e.year === v; })[0], bins = windowBins(v);
          var sums = {}, max2 = 0;
          el.races.forEach(function (rc) {
            rc.candidates.forEach(function (p) {
              if (!p.id) return;
              var s = sums[p.id] = sumBins(byId[p.id], bins);
              max2 = Math.max(max2, s.pac + s.other);
            });
          });
          var dagger = false;
          html = el.races.map(function (rc) {
            return '<div class="sd-f-race"><div class="sd-f-kicker">District ' + rc.district + "</div>" + rc.candidates.map(function (p) {
              var nm = (p.won ? "<strong>" + esc(p.name) + " &#10003;</strong>" : esc(p.name)) + "<small>" + fmt(p.votes) + " votes</small>";
              if (!p.id) return '<button type="button" class="sd-f-row" disabled><span class="sd-f-name">' + nm + '</span><span class="sd-f-none">No reports on SAISD&rsquo;s site</span></button>';
              var s = sums[p.id];
              if (!first) first = p.id;
              if (!s.reported) return row(p.id, nm, 0, 0, max2, "") .replace('<span class="sd-f-track"></span>', '<span class="sd-f-none">Reports not posted by SAISD</span>');
              if (s.missing) dagger = true;
              return row(p.id, nm, s.pac, s.other, max2, money(s.pac + s.other) + (s.missing ? "&dagger;" : ""));
            }).join("") + "</div>";
          }).join("");
          html += '<div class="sd-f-note">Money raised July ' + (v - 2) + " &ndash; June " + v + ", the run-up to the May " + v + " election. &#10003; = winner." +
            (dagger ? " &dagger; Some of this candidate&rsquo;s reports for the period were never posted, so the real total is higher." : "") +
            (el.uncontested.length ? " District " + el.uncontested.join(" and ") + (el.uncontested.length > 1 ? " were" : " was") + " also up, unopposed." : "") + "</div>";
        }
        rank.innerHTML = html;
        Array.prototype.forEach.call(rank.querySelectorAll(".sd-f-row:not([disabled])"), function (b) {
          b.addEventListener("click", function () { select(b.getAttribute("data-id")); });
        });
        // keep the selected candidate if they're in this view, else the view's top row
        if (!rank.querySelector('.sd-f-row[data-id="' + sel + '"]') && first) select(first); else select(sel);
      }

      function select(id) {
        sel = id;
        Array.prototype.forEach.call(rank.querySelectorAll(".sd-f-row"), function (b) {
          var on = b.getAttribute("data-id") === id;
          b.classList.toggle("sel", on); b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        detail();
      }

      var plot = box.querySelector(".sd-f-plot"), svgBox = box.querySelector(".sd-f-svg"), tip = box.querySelector(".sd-f-tip");
      function detail() {
        var c = byId[sel];
        box.querySelector(".sd-f-detail h4").innerHTML = esc(c.name) + ' <span style="font-weight:600;color:' + MUTED + '">&middot; District ' + c.district + "</span>";
        var races = (ran[c.id] || []).map(function (r) { return (r.won ? "won " : "lost ") + r.year; });
        box.querySelector(".sd-f-stats").innerHTML = c.posted
          ? "<b>" + money(c.total) + "</b> raised in " + fmt(c.gifts) + " itemized gifts &middot; <b>" + Math.round(c.total ? 100 * c.pac / c.total : 0) + "%</b> from PACs" +
            (c.inkind ? " &middot; " + money(c.inkind) + " in-kind" : "") + " &middot; " + c.posted + " report" + (c.posted === 1 ? "" : "s") + " posted" +
            (c.missing_reports ? ", " + c.missing_reports + " missing" : "") + (races.length ? " &middot; " + races.join(", ") : "")
          : "SAISD hasn&rsquo;t posted any of this candidate&rsquo;s reports." + (races.length ? " &middot; " + races.join(", ") : "");
        draw();
        var top = box.querySelector(".sd-f-top");
        top.innerHTML = c.top.length ? "<strong>Biggest donors</strong> (all reports, gifts of $250 or more in total)<ol>" + c.top.map(function (t) {
          return "<li>" + esc(t[0]) + (t[2] ? '<span class="sd-f-pac">PAC</span>' : "") + " &mdash; <b>" + money(t[1]) + "</b></li>";
        }).join("") + "</ol>" : "";
        var tw = box.querySelector(".sd-f-tablewrap");
        tw.innerHTML = "<table><thead><tr><th>Period</th><th>PACs</th><th>Individuals &amp; other</th><th>Total</th><th>Gifts</th></tr></thead><tbody>" +
          c.series.filter(function (p) { return p[3] > 0; }).map(function (p) {
            return "<tr><td>" + half(D.bins[p[0]]) + "</td><td>" + money(p[1]) + "</td><td>" + money(p[2]) + "</td><td>" + money(p[1] + p[2]) + "</td><td>" + p[3] + "</td></tr>";
          }).join("") + (c.missing.length ? '<tr><td colspan="5" style="text-align:left;color:' + MUTED + '">Not posted: reports covering ' + c.missing.map(function (i) { return half(D.bins[i]); }).join(", ") + "</td></tr>" : "") +
          "</tbody></table>";
      }

      function draw() {
        var c = byId[sel], n = D.bins.length;
        var W = Math.max(280, Math.round(plot.clientWidth)), H = W < 520 ? 230 : 260;
        var m = { t: 24, r: 6, b: 30, l: 46 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
        var peak = 0; c.series.forEach(function (p) { peak = Math.max(peak, p[1] + p[2]); });
        var step = [500, 1000, 2500, 5000, 10000, 20000, 25000, 50000].filter(function (s) { return peak / s <= 4; })[0] || 100000;
        var max = Math.max(step, Math.ceil(peak / step) * step), ticks = [];
        for (var t = 0; t <= max; t += step) ticks.push(t);
        var y = function (v) { return m.t + ih - ih * v / max; };
        var gw = iw / n, bw = Math.max(4, Math.min(26, gw * 0.7)), fs = W < 520 ? 10.5 : 12;
        var pts = {}; c.series.forEach(function (p) { pts[p[0]] = p; });
        var miss = {}; c.missing.forEach(function (i) { miss[i] = 1; });
        var out = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Money raised by ' + esc(c.name) + ' per half-year, split by PACs and individuals">' +
          '<defs><pattern id="sd-f-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#fff"/><rect width="2" height="5" fill="#cfcfcf"/></pattern></defs>';
        ticks.forEach(function (t) {
          out += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(t) + '" y2="' + y(t) + '" stroke="' + (t ? "#e8e8e8" : "#9a9a9a") + '" stroke-width="1"/>' +
            '<text x="' + (m.l - 6) + '" y="' + (y(t) + 4) + '" text-anchor="end" font-size="' + fs + '">' + short(t) + "</text>";
        });
        // election markers for the races this candidate ran in (May = the Jan-Jun bin)
        (ran[c.id] || []).forEach(function (r) {
          var i = -1; D.bins.forEach(function (b, k) { if (b[0] === r.year && b[1] === 1) i = k; });
          if (i < 0) return;
          var x = m.l + gw * i + gw / 2;
          out += '<line x1="' + x + '" x2="' + x + '" y1="' + (m.t - 6) + '" y2="' + y(0) + '" stroke="' + INK + '" stroke-width="1" stroke-dasharray="3 3" opacity=".55"/>' +
            '<text class="sd-f-el" x="' + x + '" y="' + (m.t - 10) + '" text-anchor="' + (i > n - 3 ? "end" : i < 2 ? "start" : "middle") + '" font-size="' + fs + '">' + (r.won ? "Won " : "Lost ") + r.year + "</text>";
        });
        for (var i = 0; i < n; i++) {
          var p = pts[i], x0 = m.l + gw * i + (gw - bw) / 2;
          out += '<g class="sd-f-grp" tabindex="0" data-i="' + i + '"><rect class="sd-f-band" x="' + (m.l + gw * i) + '" y="' + m.t + '" width="' + gw + '" height="' + (ih + 2) + '" rx="3"/>';
          if (miss[i] && !(p && p[3])) out += '<rect x="' + x0 + '" y="' + y(max * 0.35) + '" width="' + bw + '" height="' + (y(0) - y(max * 0.35)) + '" fill="url(#sd-f-hatch)" stroke="#bdbdbd" stroke-width="1"/>';
          if (p && p[1] + p[2] > 0) {
            var segs = [[p[1], "--sd-pac"], [p[2], "--sd-ind"]].filter(function (s) { return s[0] > 0; }), base = 0;
            segs.forEach(function (s, k) {
              var top = k === segs.length - 1;
              var yb = y(base) - (k ? 2 : 0), yt = Math.min(yb - 1, y(base + s[0])), rad = top ? Math.min(4, bw / 2, yb - yt) : 0;
              out += '<path d="M' + x0 + "," + yb + "V" + (yt + rad) + "Q" + x0 + "," + yt + " " + (x0 + rad) + "," + yt + "H" + (x0 + bw - rad) + "Q" + (x0 + bw) + "," + yt + " " + (x0 + bw) + "," + (yt + rad) + "V" + yb + 'Z" fill="var(' + s[1] + ')"/>';
              base += s[0];
            });
          }
          out += "</g>";
          // year label centered under that year's bins (every other year on phones), tick at each year start
          var b = D.bins[i], nb = D.bins[i + 1], pb = D.bins[i - 1];
          if (b[1] === 1 && i > 0) out += '<line x1="' + (m.l + gw * i) + '" x2="' + (m.l + gw * i) + '" y1="' + y(0) + '" y2="' + (y(0) + 5) + '" stroke="#9a9a9a" stroke-width="1"/>';
          if ((!pb || pb[0] !== b[0]) && (W >= 520 || b[0] % 2 === 0)) {
            var span = nb && nb[0] === b[0] ? 2 : 1;
            out += '<text class="sd-f-yr" x="' + (m.l + gw * (i + span / 2)) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="' + (fs + 0.5) + '">' + (span === 1 && W < 700 ? "&rsquo;" + String(b[0]).slice(2) : b[0]) + "</text>";
          }
        }
        svgBox.innerHTML = out + "</svg>";
        Array.prototype.forEach.call(svgBox.querySelectorAll(".sd-f-grp"), function (g) {
          var i = +g.getAttribute("data-i"), p = pts[i];
          function show() {
            var h = "<strong>" + half(D.bins[i]) + "</strong>";
            if (p && p[3]) {
              h += SRC.map(function (s, k) { return '<div class="r"><i style="background:var(' + s[2] + ')"></i>' + s[1].replace(" &amp; political committees", "").replace(", businesses &amp; other", " &amp; other") + "<b>" + money(p[1 + k]) + "</b></div>"; }).join("") +
                '<div class="r" style="border-top:1px solid #ddd;margin-top:3px;padding-top:3px">Total<b>' + money(p[1] + p[2]) + "</b></div>" +
                '<div class="d">' + p[3] + " gift" + (p[3] === 1 ? "" : "s") + (p[4] ? " &middot; " + money(p[4]) + " in-kind" : "") + "</div>" +
                (p[5].length ? '<div class="d">Top: ' + p[5].map(function (t) { return esc(t[0]) + " " + short(t[1]); }).join("; ") + "</div>" : "");
            } else if (miss[i]) h += '<div class="d">SAISD didn&rsquo;t post this candidate&rsquo;s report for this period.</div>';
            else if (p) h += '<div class="d">Reported no itemized contributions.</div>';
            else h += '<div class="d">No report filed for this period.</div>';
            tip.innerHTML = h; tip.hidden = false;
            var gb = g.getBoundingClientRect(), pb = plot.getBoundingClientRect(), tw = tip.offsetWidth;
            var right = gb.right - pb.left + 6, left = gb.left - pb.left - tw - 6;
            tip.style.top = "0px";
            tip.style.left = (right + tw <= pb.width ? right : left >= 0 ? left : Math.max(0, pb.width - tw)) + "px";
          }
          function hide() { tip.hidden = true; }
          g.addEventListener("mouseenter", show); g.addEventListener("mouseleave", hide);
          g.addEventListener("focus", show); g.addEventListener("blur", hide);
          g.addEventListener("click", show);
        });
      }

      var btn = box.querySelector(".sd-f-toggle"), tw = box.querySelector(".sd-f-tablewrap");
      btn.addEventListener("click", function () {
        tw.hidden = !tw.hidden; btn.textContent = tw.hidden ? "Show table" : "Hide table"; btn.setAttribute("aria-expanded", tw.hidden ? "false" : "true");
      });
      setView("all");
      if (window.ResizeObserver) new ResizeObserver(function () { if (!plot.clientWidth) return; tip.hidden = true; draw(); }).observe(plot);
    }).catch(function (e) { console.error("SAISD campaign money:", e); failed(box, "campaign money data"); });
  }
  onFirstShow("money", finance);

  onFirstShow("results", function () { loadLeaflet(start); });

  // open the tab named in the URL (default: results); sections load the first time their tab opens
  syncFromHash();
})();
