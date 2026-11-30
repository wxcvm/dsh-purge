/**
 * RedTeam 控制台 —— 浏览器半侧（手写 bundle）
 *
 * 格式与外壳的模块加载器一致：window.__ModuleLoader__.load({ id, factory })。
 * 源文件由 scripts/build-client.mjs 抽成工厂片段，嵌进根目录 client.js（id: dsh-purge）。
 * 本文件不再作为独立浏览器模块加载；id 仅作源码占位，便于 build 脚本定位 factory。
 * 基座外无依赖：只用平台 seed 里的 react 与 ctx.slots。
 */
window.__ModuleLoader__.load({
  id: 'dsh-purge',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement

    /* Inline SVG navigation stays in the actual DSH React panel: no image mockup,
       external icon font, runtime fetch, or second disconnected console. */
    const RT_NAV_PATHS = {
      overview: ['M3 3h8v8H3z', 'M13 3h8v5h-8z', 'M13 10h8v11h-8z', 'M3 13h8v8H3z'],
      assets: ['M12 3v5', 'M5 13l5-3', 'M19 13l-5-3', 'M5 13v6h6', 'M19 13v6h-6', 'M12 8a2 2 0 1 0 0 4a2 2 0 1 0 0-4'],
      'scan-history': ['M12 7v5l3 2', 'M21 12a9 9 0 1 1-3-6.7', 'M21 3v6h-6'],
      findings: ['M12 2l8 4v6c0 5-3.5 8-8 10c-4.5-2-8-5-8-10V6z', 'M9 12l2 2 4-4'],
      chain: ['M5 5h5v5H5z', 'M14 14h5v5h-5z', 'M10 7h4a3 3 0 0 1 3 3v4', 'M7 10v7h7'],
      scores: ['M8 3h8v8a4 4 0 0 1-8 0z', 'M8 5H4v3a4 4 0 0 0 4 4', 'M16 5h4v3a4 4 0 0 1-4 4', 'M12 15v4', 'M8 21h8'],
      sessions: ['M3 5h18v14H3z', 'M7 10l3 2-3 2', 'M12 15h5'],
      intel: ['M12 2v4', 'M12 18v4', 'M2 12h4', 'M18 12h4', 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8', 'M12 12l6-6'],
      'knowledge-center': ['M4 4h7v16H4z', 'M13 4h7v16h-7z', 'M6 8h3', 'M15 8h3'],
      'local-search': ['M11 3a8 8 0 1 0 0 16a8 8 0 1 0 0-16', 'M17 17l4 4', 'M8 11h6', 'M11 8v6'],
      artex: ['M12 2l9 5-9 5-9-5z', 'M3 12l9 5 9-5', 'M3 17l9 5 9-5'],
      guide: ['M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1z', 'M12 6c3-2 6-2 9-1v14c-3-1-6-1-9 1z'],
      env: ['M12 3v3', 'M12 18v3', 'M3 12h3', 'M18 12h3', 'M5.6 5.6l2.1 2.1', 'M16.3 16.3l2.1 2.1', 'M18.4 5.6l-2.1 2.1', 'M7.7 16.3l-2.1 2.1', 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6'],
      skills: ['M8 6l-5 6 5 6', 'M16 6l5 6-5 6', 'M14 4l-4 16'],
      agents: ['M9 9a3 3 0 1 0 0-6a3 3 0 1 0 0 6', 'M16 9a3 3 0 1 0 0-6a3 3 0 1 0 0 6', 'M3 20v-4a6 6 0 0 1 12 0v4', 'M16 13a5 5 0 0 1 5 5v2'],
      report: ['M6 2h8l5 5v15H6z', 'M14 2v5h5', 'M9 12h7', 'M9 16h7'],
    }
    function activeWorkbenchTab(tab) {
      switch (tab) {
        case 'skills': return 'knowledge-center'
        case 'superagent': // Legacy saved tab; no separate page.
        case 'antiforensics': // Legacy standalone cleanup workflow; now an agent role/tool.
        case 'prompts': return 'agents'
        case 'artex': // Legacy standalone page; complete integration now lives in Environment.
        case 'low-impact': // Legacy saved tab; privacy settings now live under Environment.
        case 'local-search':
        case 'knowledge': return 'env'
        default: return tab
      }
    }
    function RtNavIcon(props) {
      return h('svg', { className: 'rt-nav-icon', viewBox: '0 0 24 24',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.7,
        strokeLinecap: 'round', strokeLinejoin: 'round', focusable: 'false',
        'aria-hidden': 'true' },
      (RT_NAV_PATHS[props.tab] || RT_NAV_PATHS.overview).map((d, i) =>
        h('path', { d, key: i })))
    }


    /*
     * 作战台自己是一块浮动窗：position:fixed，用 left/top/width/height 放。
     * 不给官方 frame 加 padding，不改官方输入框的宽度。嵌在清洗面板里时走 .rt-embedded。
     */
    const CSS = `
.rt-dock{position:fixed;top:12px;right:12px;z-index:20;display:flex;flex-direction:column;box-sizing:border-box;
  --rt-glass:blur(18px) saturate(1.35);--rt-ease:cubic-bezier(.22,1,.36,1);
  --rt-paper:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fffcf7) 46%,transparent);
  --rt-paper-2:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#f3f0e8) 38%,transparent);
  --rt-well:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 32%,transparent);
  --rt-fill:color-mix(in srgb,var(--dsw-alias-brand-primary,#6dbf8c) 14%,transparent);
  --rt-line:color-mix(in srgb,var(--dsw-alias-brand-primary,#6d8f78) 34%,transparent);
  --rt-line-2:color-mix(in srgb,var(--dsw-alias-brand-primary,#6d8f78) 50%,transparent);
  --rt-hi:color-mix(in srgb,#fff 42%,transparent);
  --rt-ink:var(--dsw-alias-label-primary,#16140f);
  --rt-mute:color-mix(in srgb,var(--dsw-alias-label-primary,#16140f) 72%,var(--dsw-alias-label-secondary,#5c564c));
  --rt-accent:var(--dsw-alias-brand-primary,#3d8f68);
  --rt-ok:#2f6b4f;--rt-warn:#8a5a12;--rt-bad:#9a3434;
  background:var(--rt-paper);
  backdrop-filter:var(--rt-glass);-webkit-backdrop-filter:var(--rt-glass);
  border:1px solid var(--rt-line);
  border-radius:12px;
  box-shadow:inset 0 1px 0 var(--rt-hi),0 16px 40px color-mix(in srgb,#000 16%,transparent);
  pointer-events:auto;color:var(--rt-ink);font-family:inherit;font-size:13px;line-height:1.5}
.rt-dock.rt-embedded{position:relative;inset:auto;width:100%;height:100%;max-width:none;border:0;border-radius:0;box-shadow:none;background:transparent!important;backdrop-filter:none;-webkit-backdrop-filter:none}
.rt-grip,.rt-resize-r,.rt-resize-b,.rt-resize-c{position:absolute;z-index:3;touch-action:none}
.rt-grip{left:-3px;top:0;bottom:0;width:8px;cursor:ew-resize;background:transparent}
.rt-resize-r{right:-3px;top:0;bottom:14px;width:8px;cursor:ew-resize}
.rt-resize-b{left:8px;right:14px;bottom:-3px;height:8px;cursor:ns-resize}
.rt-resize-c{right:0;bottom:0;width:16px;height:16px;cursor:nwse-resize}
.rt-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.rt-title{font-weight:600;font-size:14px;display:flex;align-items:center;gap:6px;white-space:nowrap}
.rt-dot{width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-brand-primary)}
.rt-spacer{flex:1}
.rt-btn{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:inherit;
  border-radius:6px;padding:3px 9px;font-size:12px;cursor:pointer;font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;white-space:nowrap;-webkit-text-fill-color:currentColor;overflow:visible}
.rt-btn:hover{border-color:var(--dsw-alias-border-l2)}
.rt-btn-primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:#fff;-webkit-text-fill-color:#fff}
.rt-btn-primary:hover{opacity:.9}
.rt-btn:disabled{opacity:.5;cursor:default}
.rt-tabs{display:flex;flex-wrap:wrap;gap:2px;padding:6px 12px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}
.rt-tab{padding:8px 10px 7px;border-radius:0;cursor:pointer;font-size:12.5px;color:var(--dsw-alias-label-secondary);
  display:inline-flex;align-items:center;gap:5px;border-bottom:2px solid transparent;margin-bottom:-1px;background:transparent}
.rt-tab:hover{color:var(--dsw-alias-label-primary)}
.rt-tab.on{color:var(--dsw-alias-label-primary);background:transparent;font-weight:600;border-bottom-color:var(--dsw-alias-brand-primary,#6dbf8c)}
/* 未读红点：该页签有新内容（新资产/新漏洞/新得分/新步骤…），点开看过就消失 */
.rt-tab-dot{width:7px;height:7px;border-radius:50%;background:#ef4444;flex:none;
  box-shadow:0 0 0 2px color-mix(in srgb, #ef4444 22%, transparent)}
.rt-body{flex:1;min-height:0;display:flex;flex-direction:column}
.rt-split{flex:1;min-height:0;display:flex}
.rt-side{width:200px;flex:none;border-right:1px solid var(--dsw-alias-border-l1);overflow:auto;padding:8px}
.rt-asset-filters{flex:1 1 100%;min-width:0}
.rt-asset-filters>summary{cursor:pointer;width:fit-content;color:var(--rt-ink)}
.rt-asset-filter-fields{display:flex;flex-wrap:wrap;gap:8px;padding:8px 0 2px}
.rt-asset-detail-header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
@container(max-width:760px){
  .rt-asset-layout{flex-direction:column}
  .rt-asset-layout>.rt-side{width:auto;max-height:150px;border-right:0;border-bottom:1px solid var(--rt-line)}
}
.rt-main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.rt-seg{padding:7px 8px;border-radius:6px;cursor:pointer;margin-bottom:4px;border:1px solid transparent}
.rt-seg:hover{background:var(--dsw-alias-bg-layer-2)}
.rt-seg.on{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-brand-primary)}
.rt-seg-cidr{font-family:ui-monospace,Menlo,monospace;font-size:12.5px}
.rt-seg-meta{font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:2px}
.rt-run-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin:0 0 12px}
.rt-run-metric{display:flex;flex-direction:column;gap:3px;align-items:flex-start;text-align:left;cursor:pointer;
  background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);color:inherit;
  padding:12px 14px;border-radius:9px;font:inherit}
.rt-run-metric:hover{border-color:var(--dsw-alias-brand-primary)}
.rt-run-metric[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary);background:var(--rt-fill)}
.rt-run-metric b{font-size:21px;line-height:1.2}
.rt-run-metric span{font-size:12px;color:var(--dsw-alias-label-secondary)}
.rt-run-card{margin-bottom:8px;padding:0!important;overflow:hidden}
.rt-run-header{display:flex;align-items:center;gap:8px;padding:8px 12px;flex-wrap:wrap}
.rt-run-toggle{display:flex;gap:10px;align-items:center;flex:1 1 270px;min-width:0;
  background:none;border:0;color:inherit;text-align:left;font:inherit;padding:4px;cursor:pointer}
.rt-run-toggle:focus-visible,.rt-run-metric:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.rt-run-chevron{color:var(--dsw-alias-label-secondary);font-size:14px}
.rt-run-title{display:flex;flex-direction:column;gap:4px;min-width:0}
.rt-run-title b{font-size:12.5px;overflow-wrap:anywhere}
.rt-run-title small{color:var(--dsw-alias-label-secondary);font-size:11px}
.rt-run-detail{display:grid;gap:7px;padding:12px 16px;border-top:1px solid var(--dsw-alias-border-l1);font-size:12px}
.rt-run-check{padding:4px 12px 8px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.rt-run-next{padding:8px;background:var(--dsw-alias-bg-layer-2);border-radius:6px}
.rt-run-timeline{display:grid;gap:0;margin:6px 0 10px;padding:2px 0 2px 4px}
.rt-run-step{position:relative;display:grid;grid-template-columns:16px minmax(0,1fr);gap:8px;padding:0 0 14px}
.rt-run-step:not(:last-child)::before{content:"";position:absolute;left:6px;top:12px;bottom:0;border-left:1px solid var(--dsw-alias-border-l1)}
.rt-run-step-dot{width:11px;height:11px;box-sizing:border-box;border:2px solid var(--dsw-alias-brand-primary);
  border-radius:50%;background:var(--dsw-alias-bg-layer-1);margin-top:3px}
.rt-run-step-diagnostic .rt-run-step-dot{border-color:#e9a24b}
.rt-run-step-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px}
.rt-run-step-head b{font-size:12px}
.rt-run-step-head span,.rt-run-step-desc,.rt-run-meta{color:var(--dsw-alias-label-secondary);font-size:11px}
.rt-run-step-desc{margin-top:3px;line-height:1.6}
.rt-run-diagnostics{display:grid;gap:6px}
.rt-run-raw{margin:6px 0;padding:10px;max-height:240px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;
  background:var(--dsw-alias-bg-layer-2);border-radius:6px;color:var(--dsw-alias-label-primary);font-size:11px}
.rt-run-preview{display:grid;justify-items:start;gap:3px}
.rt-toolbar{display:flex;gap:6px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);flex-wrap:wrap;align-items:center}
.rt-input{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);color:inherit;
  border-radius:6px;padding:4px 8px;font-size:12px;font-family:inherit;outline:none;min-width:0}
.rt-input:focus{border-color:var(--dsw-alias-brand-primary)}
.rt-input option,.rt-eng-select option{background:var(--dsw-alias-bg-layer-1,#1c1c1c);color:var(--dsw-alias-label-primary,#f2f2f2)}
.rt-eng-select{color:var(--dsw-alias-label-primary,#f2f2f2);background:var(--dsw-alias-bg-layer-2,#2a2a2a)}
.rt-table{flex:1;overflow:auto}
.rt-row{display:grid;grid-template-columns:150px 74px 104px 1.15fr 1fr;gap:8px;padding:6px 10px;
  border-bottom:1px solid var(--dsw-alias-border-l1);align-items:center;cursor:pointer;font-size:12.5px}
.rt-row:hover{background:var(--dsw-alias-bg-layer-2)}
.rt-row.head{cursor:default;color:var(--dsw-alias-label-secondary);font-size:11.5px;font-weight:600;position:sticky;top:0;
  background:var(--dsw-alias-bg-layer-1);z-index:1}
.rt-row.head:hover{background:var(--dsw-alias-bg-layer-1)}
.rt-mono{font-family:ui-monospace,Menlo,monospace}
.rt-tag{display:inline-block;padding:0 5px;border-radius:4px;font-size:11px;margin-right:4px;
  border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.rt-tag-passive{color:#8b5cf6;border-color:#8b5cf655;background:#8b5cf61a}
.rt-tag-active{color:#f59e0b;border-color:#f59e0b55;background:#f59e0b1a}
.rt-tag-live{color:#10b981;border-color:#10b98155;background:#10b9811a}
.rt-tag-warn{color:#ef4444;border-color:#ef444455;background:#ef44441a}
/* 纪律提示条：不满足交付要求（非冰蝎/哥斯拉马、没有 suo5 隧道）时顶在区块最上方 */
.rt-hint{border-radius:6px;padding:7px 9px;margin-bottom:8px;font-size:11.5px;line-height:1.6;
  border:1px dashed #ef444488;background:#ef44440f;color:var(--dsw-alias-label-primary)}
.rt-hint b{color:#ef4444}
/* 中性提示条：信息性说明，不要用红色警示样式 */
.rt-note{border-radius:6px;padding:7px 9px;margin-bottom:8px;font-size:11.5px;line-height:1.6;
  border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-l2,#00000008)}
.rt-tag-dead{color:var(--dsw-alias-label-secondary)}
.rt-expand{grid-column:1/-1;padding:8px 4px 10px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.rt-kv{display:flex;gap:8px;margin-bottom:3px;align-items:baseline}
.rt-kv b{color:var(--dsw-alias-label-primary);font-weight:600;min-width:64px;flex:none}
/* 图谱视图已移除（见 AssetsTab：资产关系由「域名维度」与 redteam_attack_path 工具承担） */
.rt-pane{flex:1;min-height:0;overflow:auto;padding:12px}
.rt-card{border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1,#444) 75%,transparent);border-radius:8px;padding:10px;margin-bottom:10px;
  background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#2a2a2a) 48%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.rt-card h4{margin:0 0 6px;font-size:13px}
.rt-textarea{width:100%;min-height:260px;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);
  color:inherit;border-radius:6px;padding:8px;font-size:12.5px;font-family:ui-monospace,Menlo,monospace;
  line-height:1.6;resize:vertical;outline:none;box-sizing:border-box}
.rt-textarea:focus{border-color:var(--dsw-alias-brand-primary)}
.rt-list{width:210px;flex:none;border-right:1px solid var(--dsw-alias-border-l1);overflow:auto;padding:8px}
.rt-item{padding:7px 8px;border-radius:6px;cursor:pointer;margin-bottom:4px;border:1px solid transparent}
.rt-item:hover{background:var(--dsw-alias-bg-layer-2)}
.rt-item.on{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-brand-primary)}
.rt-item-name{font-weight:600;font-size:12.5px}
.rt-item-desc{font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:2px;
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rt-empty{padding:24px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12.5px}
.rt-err{color:var(--dsw-alias-state-error-primary);font-size:12px;padding:6px 10px}
.rt-foot{padding:8px 12px;border-top:1px solid var(--dsw-alias-border-l1);font-size:11px;
  color:var(--dsw-alias-label-secondary);display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.rt-icon-btn{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;border:1px solid var(--dsw-alias-border-l1);
  background:transparent;color:inherit;border-radius:6px;padding:6px 8px;cursor:pointer;font-family:inherit;font-size:12.5px}
.rt-icon-btn:hover{background:var(--dsw-alias-bg-layer-2)}
.rt-icon-btn.on{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.rt-hbtn{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:inherit;border-radius:6px;
  padding:2px 8px;font-size:12px;cursor:pointer;font-family:inherit;display:flex;align-items:center;gap:5px}
.rt-hbtn:hover{background:var(--dsw-alias-bg-layer-2)}
.rt-hbtn.on{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.rt-test{display:inline-block;padding:0 5px;border-radius:4px;font-size:11px;white-space:nowrap;
  border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}
.rt-test-testing{color:#f59e0b;border-color:#f59e0b55;background:#f59e0b1a}
.rt-test-tested{color:#10b981;border-color:#10b98155;background:#10b9811a}
.rt-test-blocked{color:#fff;background:#ef4444;border-color:#ef4444}
.rt-test-abandoned{color:#94a3b8;border-color:#94a3b855;background:#94a3b81a}
.rt-test-no_surface{color:#6366f1;border-color:#6366f155;background:#6366f11a}
.rt-scope-testing{color:#5b21b6;background:#ddd6fe}
.rt-pri{display:inline-block;padding:0 6px;border-radius:4px;font-size:11px;font-weight:600;white-space:nowrap}
.rt-pri-high{color:#fff;background:#ef4444}
.rt-pri-medium{color:#fff;background:#f59e0b}
.rt-pri-low{color:#fff;background:#94a3b8}
.rt-score-row{display:grid;grid-template-columns:16px 62px minmax(0,1fr) 116px 66px;gap:8px;padding:7px 10px;
  border-bottom:1px solid var(--dsw-alias-border-l1);align-items:center;font-size:12.5px;cursor:pointer}
.rt-score-row:hover{background:var(--dsw-alias-bg-layer-2)}
.rt-score-row.head{cursor:default;color:var(--dsw-alias-label-secondary);font-size:11.5px;font-weight:600;
  position:sticky;top:0;background:var(--dsw-alias-bg-layer-1);z-index:1}
.rt-score-detail{grid-column:1/-1;padding:8px 4px 10px;font-size:12px;color:var(--dsw-alias-label-secondary)}
/* 得分目标按合并版的 8 个类别分组：类别头 + 组内按分值升序 */
.rt-score-group{display:flex;align-items:center;gap:8px;padding:7px 10px 5px;margin-top:2px;
  font-size:12px;font-weight:600;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2)}
.rt-score-group:first-child{border-top:none}
.rt-score-group .rt-sg-sub{font-weight:400;font-size:11px;color:var(--dsw-alias-label-secondary)}
/* ── 会话与入口：每张卡片分「标题行 / 关键事实 / 可用命令 / 备注」四段，避免一行糊在一起 ── */
.rt-sess-facts{display:flex;flex-direction:column;gap:2px;margin-top:5px}
.rt-sess-fact{display:flex;gap:6px;font-size:11.5px;line-height:1.5}
.rt-sess-fact>b{flex:none;min-width:62px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.rt-sess-fact>span{min-width:0;overflow-wrap:anywhere}
.rt-sess-cmd{margin-top:6px}
.rt-sess-cmd>b{display:block;font-size:11px;color:var(--dsw-alias-label-secondary);margin-bottom:3px;font-weight:600}
.rt-sess-fold{margin-top:6px;font-size:11.5px}
.rt-sess-fold>summary{cursor:pointer;color:var(--dsw-alias-label-secondary);user-select:none}
.rt-sess-fold>summary:hover{color:var(--dsw-alias-label-primary)}
.rt-score-row .rt-scope{font-size:10.5px;color:var(--dsw-alias-label-secondary)}
.rt-score-form{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px}
.rt-score-form input,.rt-score-form select{width:100%;box-sizing:border-box}
.rt-vrow{display:grid;grid-template-columns:62px minmax(0,1fr) 132px 108px 74px 52px;gap:8px;padding:6px 10px;
  border-bottom:1px solid var(--dsw-alias-border-l1);align-items:center;font-size:12.5px;cursor:pointer}
.rt-vrow:hover{background:var(--dsw-alias-bg-layer-2)}
.rt-vrow.head{cursor:default;color:var(--dsw-alias-label-secondary);font-size:11.5px;font-weight:600;
  position:sticky;top:0;background:var(--dsw-alias-bg-layer-1);z-index:1}
.rt-vdetail{grid-column:1/-1;padding:8px 4px 10px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.rt-vdetail .rt-kv{margin-bottom:4px}
.rt-actions{display:flex;gap:6px;margin-top:6px}
.rt-section{padding:8px 10px 2px;font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.rt-link{color:var(--dsw-alias-brand-primary);text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rt-link:hover{text-decoration:underline}
.rt-full{position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;
  --rt-glass:blur(18px) saturate(1.35);--rt-ease:cubic-bezier(.22,1,.36,1);
  --rt-paper:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fffcf7) 46%,transparent);
  --rt-paper-2:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#f3f0e8) 38%,transparent);
  --rt-well:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 32%,transparent);
  --rt-fill:color-mix(in srgb,var(--dsw-alias-brand-primary,#6dbf8c) 14%,transparent);
  --rt-line:color-mix(in srgb,var(--dsw-alias-brand-primary,#6d8f78) 34%,transparent);
  --rt-hi:color-mix(in srgb,#fff 42%,transparent);
  --rt-ink:var(--dsw-alias-label-primary,#16140f);
  --rt-mute:color-mix(in srgb,var(--dsw-alias-label-primary,#16140f) 72%,var(--dsw-alias-label-secondary,#5c564c));
  --rt-accent:var(--dsw-alias-brand-primary,#3d8f68);
  --rt-ok:#2f6b4f;--rt-warn:#8a5a12;--rt-bad:#9a3434;
  background:var(--rt-paper);color:var(--rt-ink);font-family:inherit;font-size:13px;line-height:1.5;
  backdrop-filter:var(--rt-glass);-webkit-backdrop-filter:var(--rt-glass);
  border:1px solid var(--rt-line);box-shadow:inset 0 1px 0 var(--rt-hi)}
.rt-full .rt-head{padding:12px 18px}
.rt-full .rt-tabs{padding:10px 18px 0;gap:6px;flex-wrap:wrap}
.rt-full .rt-side{width:260px}
.rt-full .rt-list{width:280px}
.rt-full .rt-row{grid-template-columns:190px 90px 130px 1.4fr 1.2fr}
.rt-full .rt-vrow{grid-template-columns:80px minmax(0,1.6fr) 200px 150px 90px 64px}
.rt-full .rt-pane{padding:18px}
.rt-full .rt-textarea{min-height:60vh}
.rt-full .rt-foot{padding:10px 18px;font-size:12px}
.rt-full .rt-body{max-width:1400px;width:100%;margin:0 auto;flex:1;min-height:0;display:flex;flex-direction:column}
.rt-chain{flex:1;overflow:auto;padding:10px 12px}
.rt-step{display:flex;gap:10px;padding:8px 6px;border-left:2px solid var(--dsw-alias-border-l1);margin-left:6px}
.rt-step:last-child{border-left-color:transparent}
.rt-step-dot{width:22px;height:22px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;
  font-size:11px;font-weight:700;color:#fff;background:#64748b;margin-left:-13px}
.rt-step-body{min-width:0}
.rt-step-title{font-weight:600;font-size:13px}
.rt-step-meta{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-top:2px;word-break:break-word}
.rt-stage-recon{background:#6366f1}
.rt-stage-vuln{background:#f59e0b}
.rt-stage-exploit{background:#ef4444}
.rt-stage-access{background:#10b981}
.rt-stage-pivot{background:#8b5cf6}
.rt-stage-data{background:#0ea5e9}
.rt-stage-other{background:#64748b}
.rt-step-head{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap}
.rt-step-time{font-size:11px;color:var(--dsw-alias-label-secondary);margin-left:auto;white-space:nowrap}
.rt-step-detail{font-size:12px;margin-top:5px;white-space:pre-wrap;word-break:break-word;
  border-left:2px solid var(--dsw-alias-border-l1);padding:2px 0 2px 9px;line-height:1.6}
.rt-chip{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;padding:1px 7px;border-radius:5px;
  border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);margin:4px 5px 0 0;max-width:100%}
.rt-chip>i{font-style:normal;color:var(--dsw-alias-label-secondary);font-size:10.5px}
.rt-chip>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:420px}
.rt-stage-tag{display:inline-block;padding:0 6px;border-radius:4px;font-size:11px;color:#fff;font-weight:600}
.rt-st-recon{background:#6366f1}.rt-st-vuln{background:#f59e0b}.rt-st-exploit{background:#ef4444}
.rt-st-access{background:#10b981}.rt-st-pivot{background:#8b5cf6}.rt-st-data{background:#0ea5e9}.rt-st-other{background:#64748b}
.rt-sev{display:inline-block;padding:0 6px;border-radius:4px;font-size:11px;font-weight:600;border:1px solid transparent}
.rt-sev-critical{color:#fff;background:#b91c1c}.rt-sev-high{color:#fff;background:#ef4444}
.rt-sev-medium{color:#7c2d12;background:#fdba74}.rt-sev-low{color:#1e3a8a;background:#bfdbfe}
.rt-sev-info{color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l1)}
.rt-dot-on{display:inline-block;width:7px;height:7px;border-radius:50%;background:#10b981;box-shadow:0 0 0 3px #10b98133}
.rt-dot-off{display:inline-block;width:7px;height:7px;border-radius:50%;background:#ef4444;box-shadow:0 0 0 3px #ef444433}
.rt-dot-unk{display:inline-block;width:7px;height:7px;border-radius:50%;background:#94a3b8;box-shadow:0 0 0 3px #94a3b833}
.rt-sess-grid{display:grid;grid-template-columns:1fr;gap:8px;padding:10px 12px}
.rt-sess{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:9px 10px;background:var(--dsw-alias-bg-layer-2)}
.rt-sess-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.rt-sess-title{font-weight:600;font-size:12.5px;font-family:ui-monospace,Menlo,monospace;word-break:break-all}
.rt-sess-sub{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-top:3px;word-break:break-word}
.rt-code{font-family:ui-monospace,Menlo,monospace;font-size:11px;background:var(--dsw-alias-bg-base);
  border:1px solid var(--dsw-alias-border-l1);border-radius:4px;padding:1px 5px;cursor:pointer;word-break:break-all}
.rt-code:hover{border-color:var(--dsw-alias-brand-primary)}
.rt-evi{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;overflow:hidden;margin-top:8px}
.rt-evi-head{display:flex;align-items:center;gap:8px;padding:5px 9px;background:var(--dsw-alias-bg-layer-2);
  font-size:11.5px;font-weight:600;border-bottom:1px solid var(--dsw-alias-border-l1)}
.rt-evi-body{margin:0;padding:9px 11px;font-family:ui-monospace,Menlo,monospace;font-size:11.5px;line-height:1.6;
  white-space:pre-wrap;word-break:break-word;max-height:340px;overflow:auto;background:var(--dsw-alias-bg-base)}
.rt-evi-body.req{max-height:220px}
.rt-hl-req{color:#10b981;font-weight:600}
.rt-hl-res{color:#0ea5e9;font-weight:600}
.rt-gain{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;padding:2px 8px;border-radius:12px;
  color:#065f46;background:#a7f3d0;border:1px solid #10b98155}
.rt-total{font-size:20px;font-weight:700;font-family:ui-monospace,Menlo,monospace}
.rt-sidehead{padding:7px 8px 2px;font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary);
  display:flex;align-items:center;gap:5px}
.rt-sidehead-btn{cursor:pointer;outline:none;padding:6px 6px 5px;border-radius:5px;user-select:none}
.rt-sidehead-btn:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}
.rt-sidehead-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.rt-scope{display:inline-block;padding:0 4px;border-radius:3px;font-size:10px;font-weight:700;line-height:15px;flex:none}
.rt-scope-internal{color:#0e7490;background:#a5f3fc}
.rt-scope-external{color:#9a3412;background:#fed7aa}
.rt-hits{display:flex;flex-direction:column;gap:6px;margin-top:7px}
.rt-hit{border:1px solid var(--dsw-alias-border-l1);border-left:3px solid #10b981;border-radius:6px;
  padding:7px 9px;background:var(--dsw-alias-bg-layer-2)}
.rt-hit-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.rt-hit-idx{width:16px;height:16px;border-radius:50%;background:#10b981;color:#fff;font-size:10.5px;font-weight:700;
  display:inline-flex;align-items:center;justify-content:center;flex:none}
.rt-hit-target{font-family:ui-monospace,Menlo,monospace;font-weight:600;font-size:12px;word-break:break-all}
.rt-hit-time{margin-left:auto;font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.rt-hit-evi{font-family:ui-monospace,Menlo,monospace;font-size:11.5px;line-height:1.65;white-space:pre-wrap;word-break:break-word;
  background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);border-radius:5px;padding:6px 8px;margin-top:5px}
.rt-hit-note{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-top:4px}
.rt-cred{border:1px solid var(--dsw-alias-border-l1);border-left:3px solid #f59e0b;border-radius:6px;
  padding:8px 10px;background:var(--dsw-alias-bg-layer-2);margin-bottom:7px}
.rt-cred-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.rt-cred-host{font-family:ui-monospace,Menlo,monospace;font-weight:600;font-size:12.5px;word-break:break-all}
.rt-secret{font-family:ui-monospace,Menlo,monospace;font-size:12.5px;line-height:1.6;background:#fef3c7;color:#78350f;
  border:1px solid #f59e0b66;border-radius:5px;padding:6px 9px;margin-top:6px;white-space:pre-wrap;word-break:break-all;
  user-select:all;cursor:text}
.rt-secret-none{font-family:ui-monospace,Menlo,monospace;font-size:11.5px;color:var(--dsw-alias-state-error-primary);
  border:1px dashed var(--dsw-alias-state-error-primary);border-radius:5px;padding:5px 9px;margin-top:6px}
.rt-cred-meta{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-top:5px;word-break:break-word}
.rt-stage-score{background:#10b981}
.rt-counted{font-family:ui-monospace,Menlo,monospace;font-size:12px;font-weight:700;color:#065f46;background:#a7f3d0;border:1px solid #10b98155;border-radius:9px;padding:0 7px}
.rt-scorepts{font-size:11.5px;font-weight:700;color:#065f46;background:#a7f3d0;border:1px solid #10b98155;
  border-radius:10px;padding:0 7px;white-space:nowrap}
.rt-livebar{display:flex;align-items:center;gap:7px;padding:7px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);
  background:var(--dsw-alias-bg-layer-2);flex-wrap:wrap}
.rt-live-dot{width:8px;height:8px;border-radius:50%;background:#10b981;flex:none;animation:rt-pulse 1.6s ease-in-out infinite}
.rt-live-dot.idle{background:#94a3b8;animation:none}
@keyframes rt-pulse{0%,100%{opacity:1;box-shadow:0 0 0 0 #10b98166}50%{opacity:.5;box-shadow:0 0 0 5px #10b98100}}
.rt-live-body{padding:8px 12px 2px;max-height:44vh;overflow:auto}
.rt-atest{border:1px solid var(--dsw-alias-border-l1);border-left:3px solid #10b981;border-radius:6px;
  padding:7px 10px;background:var(--dsw-alias-bg-layer-2);margin-bottom:6px}
.rt-atest.past{border-left-color:#94a3b8;opacity:.85}
.rt-atest-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.rt-atest-ip{font-family:ui-monospace,Menlo,monospace;font-weight:600;font-size:12.5px;word-break:break-all}
.rt-atest-meta{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-top:3px;word-break:break-word}
.rt-atest-notes{font-family:ui-monospace,Menlo,monospace;font-size:11px;line-height:1.6;white-space:pre-wrap;
  word-break:break-word;background:var(--dsw-alias-bg-base);border-radius:4px;padding:5px 7px;margin-top:4px;max-height:76px;overflow:auto}
.rt-concl{display:flex;align-items:center;gap:4px;padding:6px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);
  background:var(--dsw-alias-bg-layer-2);flex-wrap:wrap}
.rt-concl-i{display:inline-flex;align-items:baseline;gap:4px;padding:2px 8px;border-radius:6px;cursor:pointer;
  border:1px solid transparent}
.rt-concl-i:hover{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.rt-concl-i.on{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1)}
.rt-concl-i b{font-family:ui-monospace,Menlo,monospace;font-size:14px;font-weight:700}
.rt-concl-i>span{color:var(--dsw-alias-label-secondary);font-size:11.5px}
.rt-more{color:var(--dsw-alias-brand-primary);font-size:11.5px;cursor:pointer;user-select:none;margin-top:4px;display:inline-block}
.rt-more:hover{text-decoration:underline}
.rt-subtabs{display:flex;gap:4px;padding:6px 10px 0;border-bottom:1px solid var(--dsw-alias-border-l1);align-items:center}
.rt-subtab{padding:4px 10px;border-radius:6px 6px 0 0;cursor:pointer;font-size:12px;color:var(--dsw-alias-label-secondary)}
.rt-subtab.on{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);font-weight:600}
.rt-sevbar{width:3px;border-radius:2px;align-self:stretch;flex:none;margin-right:2px}
/* ── 折叠层次体系 ─────────────────────────────────────────────────────────────
   L1 折叠头 .rt-sec   ：通栏、无圆角无边框、左色条、深底 —— 永远是"扁"的
   L2 内容卡 .rt-atest/.rt-hit/.rt-cred/.rt-evi：内缩、有边框、圆角 —— 立起来
   L3 详情/长文本 .rt-clip-body / .rt-evi-body ：无边框、最浅、等宽
   L4 子项容器 .rt-sec-body：左缩进 + 竖引导线，表明"属于上面那个头"
   ──────────────────────────────────────────────────────────────────────────── */
.rt-sec-wrap{margin:0}
.rt-sec{display:flex;align-items:center;gap:8px;padding:7px 12px 7px 9px;cursor:pointer;
  background:var(--dsw-alias-bg-layer-2);border-left:3px solid var(--dsw-alias-border-l2);
  border-top:1px solid var(--dsw-alias-border-l1);user-select:none;outline:none}
.rt-sec:hover{background:var(--dsw-alias-bg-layer-1)}
.rt-sec:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.rt-sec.flat{cursor:default}
.rt-sec.flat:hover{background:var(--dsw-alias-bg-layer-2)}
.rt-sec-caret{flex:none;width:11px;font-size:10px;color:var(--dsw-alias-label-secondary);text-align:center}
.rt-sec-title{font-weight:600;font-size:13px;white-space:nowrap}
.rt-sec-count{font-size:11.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.rt-sec-sub{font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rt-sec-right{margin-left:auto;font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;flex:none}
.rt-sec.t-stage{border-left-color:#8b5cf6}
.rt-sec.t-target{border-left-color:#0ea5e9}
.rt-sec.t-folder{border-left-color:#64748b}
.rt-sec.t-test{border-left-color:#10b981}
.rt-sec.t-queue{border-left-color:#f59e0b}
.rt-sec.t-past{border-left-color:#94a3b8}
.rt-sec-body{margin-left:12px;border-left:1px solid var(--dsw-alias-border-l1);padding:7px 0 3px 10px}
.rt-sec-body>.rt-atest:last-child,.rt-sec-body>.rt-hit:last-child{margin-bottom:2px}
/* 长文本折叠（L3）：默认预览 2 行并渐隐，展开后限高滚动 */
.rt-clip{margin-top:6px}
.rt-clip-head{display:flex;align-items:center;gap:6px}
.rt-clip-label{font-size:11px;color:var(--dsw-alias-label-secondary);font-weight:600}
.rt-clip-body{font-family:ui-monospace,Menlo,monospace;font-size:11.5px;line-height:1.65;white-space:pre-wrap;
  word-break:break-word;background:var(--dsw-alias-bg-base);border-radius:5px;padding:6px 8px;margin-top:3px}
.rt-clip:not(.open) .rt-clip-body{max-height:46px;overflow:hidden;
  -webkit-mask-image:linear-gradient(180deg,#000 55%,transparent);mask-image:linear-gradient(180deg,#000 55%,transparent)}
.rt-clip.open .rt-clip-body{max-height:340px;overflow:auto}
.rt-flow{padding:10px 12px 16px}
.rt-flow-start,.rt-flow-end{font-size:11.5px;color:var(--dsw-alias-label-secondary);padding:4px 0}
.rt-flow-end{font-weight:600;color:var(--dsw-alias-label-primary)}
.rt-flow-link{display:flex;align-items:center;gap:8px;padding:3px 0 3px 10px}
.rt-flow-arrow{color:var(--dsw-alias-border-l2);font-size:11px;flex:none}
.rt-flow-action{font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rt-flow-action.inferred{opacity:.7;font-style:italic}
.rt-flow-node{border:1px solid var(--dsw-alias-border-l1);border-left:3px solid #10b981;border-radius:8px;
  padding:8px 11px;background:var(--dsw-alias-bg-layer-2);cursor:pointer;outline:none}
.rt-flow-node:hover{border-color:var(--dsw-alias-border-l2)}
.rt-flow-node:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.rt-flow-node.overflow{border-left-color:#94a3b8;opacity:.75}
.rt-flow-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.rt-flow-idx{width:18px;height:18px;border-radius:50%;background:#10b981;color:#fff;font-size:11px;font-weight:700;
  display:inline-flex;align-items:center;justify-content:center;flex:none}
.rt-flow-node.overflow .rt-flow-idx{background:#94a3b8}
.rt-flow-name{font-weight:600;font-size:13px}
.rt-flow-pts{margin-left:auto;font-family:ui-monospace,Menlo,monospace;font-size:12.5px;font-weight:700;color:#065f46;
  background:#a7f3d0;border:1px solid #10b98155;border-radius:10px;padding:0 8px;white-space:nowrap}
.rt-flow-pts.off{color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l1)}
.rt-flow-times{font-size:11px;color:var(--dsw-alias-label-secondary)}
.rt-flow-target{font-family:ui-monospace,Menlo,monospace;font-size:11.5px;margin-top:4px;word-break:break-all;
  color:var(--dsw-alias-label-secondary)}
.rt-flow-gain{font-size:12px;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rt-flow-detail{margin-top:7px;padding-top:7px;border-top:1px dashed var(--dsw-alias-border-l1)}
.rt-hflow-wrap{flex:1;min-height:0;display:flex;flex-direction:column;overflow:auto}
.rt-hflow{display:flex;align-items:center;gap:0;padding:16px 12px;overflow-x:auto;flex-wrap:nowrap}
.rt-hflow-item{display:flex;align-items:center;flex:none}
.rt-hflow-start,.rt-hflow-end{font-size:11.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;padding:0 4px}
.rt-hflow-end{font-weight:600;color:var(--dsw-alias-label-primary)}
.rt-hflow-arrow{color:var(--dsw-alias-border-l2);padding:0 5px;font-size:13px;flex:none}
.rt-hflow-node{display:flex;align-items:center;gap:5px;border:1px solid var(--dsw-alias-border-l1);
  border-left:3px solid #10b981;border-radius:7px;padding:5px 8px;background:var(--dsw-alias-bg-layer-2);
  cursor:pointer;white-space:nowrap;outline:none}
.rt-hflow-node:hover{border-color:var(--dsw-alias-border-l2)}
.rt-hflow-node:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.rt-hflow-node.overflow{border-left-color:#94a3b8;opacity:.72}
.rt-hflow-node.open{border-color:var(--dsw-alias-brand-primary)}
.rt-hflow-pts{font-family:ui-monospace,Menlo,monospace;font-size:11.5px;font-weight:700;color:#065f46;background:#a7f3d0;
  border-radius:8px;padding:0 6px}
.rt-hflow-node.overflow .rt-hflow-pts{color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1)}
.rt-hflow-name{font-size:11.5px}
.rt-hflow-n{font-size:10.5px;color:var(--dsw-alias-label-secondary)}
.rt-rep-list{padding:10px 12px 14px}
.rt-rep-tools{display:flex;gap:6px;justify-content:flex-end;margin-bottom:8px}
.rt-rep{border:1px solid var(--dsw-alias-border-l1);border-left:3px solid #10b981;border-radius:8px;
  padding:9px 11px;margin-bottom:10px;background:var(--dsw-alias-bg-layer-2)}
.rt-rep-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.rt-rep-idx{font-size:15px;color:#10b981;font-weight:700;flex:none}
.rt-rep-name{font-weight:600;font-size:13px}
.rt-rep-meta{font-size:12px;margin-top:4px;color:var(--dsw-alias-label-secondary);word-break:break-word}
.rt-rep-meta b{color:var(--dsw-alias-label-primary);font-weight:600;margin-right:2px}
.rt-rep-missing{font-size:11.5px;color:var(--dsw-alias-state-error-primary);margin-top:6px;
  border:1px dashed var(--dsw-alias-state-error-primary);border-radius:5px;padding:5px 8px}
.rt-rep-req{margin-top:7px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;overflow:hidden}
.rt-rep-req-head{display:flex;align-items:center;gap:7px;padding:4px 8px;font-size:11.5px;font-weight:600;
  background:var(--dsw-alias-bg-layer-1);border-bottom:1px solid var(--dsw-alias-border-l1)}
.rt-rep-http{margin:0;padding:8px 10px;font-family:ui-monospace,Menlo,monospace;font-size:11.5px;line-height:1.6;white-space:pre-wrap;word-break:break-word;max-height:240px;overflow:auto;background:var(--dsw-alias-bg-base)}
/* ── 报告里的「这一步怎么来的」：动作步骤 / 命令 / 凭据 / 隧道 ───────────── */
.rt-rep-trace{margin-top:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;padding:8px 10px;
  background:var(--dsw-alias-bg-base)}
.rt-rep-trace-head{display:flex;align-items:center;gap:7px;margin-bottom:5px}
.rt-rep-trace-title{font-weight:600;font-size:12.5px}
.rt-rep-trace-how{font-size:12px;color:var(--dsw-alias-label-secondary);margin-bottom:6px}
.rt-rep-step{border-left:2px solid var(--dsw-alias-border-l1);padding:2px 0 6px 9px;margin-bottom:6px}
.rt-rep-step-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.rt-rep-step-no{width:17px;height:17px;border-radius:50%;background:var(--dsw-alias-brand-primary);color:#fff;
  font-size:10.5px;display:flex;align-items:center;justify-content:center;flex:none}
.rt-rep-step-title{font-weight:600;font-size:12.5px}
.rt-rep-step-detail{font-size:12px;color:var(--dsw-alias-label-secondary);margin-top:2px}
.rt-rep-step-cmd{font-size:11.5px;margin-top:4px;display:flex;gap:6px;align-items:flex-start;flex-wrap:wrap}
.rt-rep-step-cmd .rt-mono{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);
  border-radius:5px;padding:2px 6px;word-break:break-all}
.rt-rep-step-result{font-size:11.5px;margin-top:3px;word-break:break-word}
.rt-rep-src{margin-top:6px;padding-top:6px;border-top:1px dashed var(--dsw-alias-border-l1)}
.rt-rep-src-title{font-weight:600;font-size:12px;margin-bottom:3px}
/* ── 全链路攻击路径图 ─────────────────────────────────────────────── */
.rt-ap{padding:10px 12px 18px;overflow:auto}
.rt-ap-stage{margin-bottom:2px}
.rt-ap-head{display:flex;align-items:center;gap:8px;padding:7px 10px;background:var(--dsw-alias-bg-layer-2);
  border-left:4px solid #64748b;border-top:1px solid var(--dsw-alias-border-l1);border-radius:6px 6px 0 0}
.rt-ap-no{width:20px;height:20px;border-radius:5px;color:#fff;font-size:11px;font-weight:700;flex:none;
  display:inline-flex;align-items:center;justify-content:center}
.rt-ap-name{font-weight:700;font-size:13.5px}
.rt-ap-en{font-size:10px;color:var(--dsw-alias-label-secondary);letter-spacing:.3px}
.rt-ap-phase{font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.rt-ap-goal{display:flex;align-items:baseline;gap:8px;padding:6px 10px 6px 9px;font-size:12px;
  border-left:4px solid #64748b;background:var(--dsw-alias-bg-layer-1)}
.rt-ap-goal-tag{font-size:10.5px;font-weight:700;border:1px solid;border-radius:4px;padding:0 5px;white-space:nowrap;flex:none}
.rt-ap-result{padding:7px 10px 3px;border-left:4px solid transparent}
.rt-ap-result-head{display:flex;align-items:center;gap:8px;margin-bottom:5px;flex-wrap:wrap}
.rt-ap-pts{font-family:ui-monospace,Menlo,monospace;font-size:11.5px;font-weight:700;color:#065f46;background:#a7f3d0;
  border:1px solid #10b98155;border-radius:10px;padding:0 7px;white-space:nowrap}
.rt-ap-pts.off{color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l1)}
/* 按服务封顶/自建而不计分的命中：分值标灰（+0），避免看着像又加了分 */
.rt-ap-pts.uncounted{color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l1)}
.rt-ap-nth{font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.rt-ap-hit{border:1px solid var(--dsw-alias-border-l1);border-left:3px solid #10b981;border-radius:6px;
  padding:6px 9px;margin-bottom:5px;background:var(--dsw-alias-bg-layer-2);cursor:pointer;outline:none}
.rt-ap-hit:hover{border-color:var(--dsw-alias-border-l2)}
.rt-ap-hit:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.rt-ap-hit.overflow{border-left-color:#94a3b8;opacity:.75}
.rt-ap-hit-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.rt-ap-hit-name{font-weight:600;font-size:12.5px}
.rt-ap-hit-target{font-family:ui-monospace,Menlo,monospace;font-size:11px;color:var(--dsw-alias-label-secondary);
  margin-left:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:46%}
.rt-ap-act{font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:3px}
.rt-ap-act.inferred{font-style:italic;opacity:.75}
.rt-ap-none{font-size:11.5px;color:var(--dsw-alias-label-secondary);padding:2px 0 4px}
.rt-ap-trans{display:flex;align-items:center;gap:7px;padding:2px 0 2px 14px}
.rt-ap-trans-t{font-size:11px;color:var(--dsw-alias-label-secondary)}
/* 横向路径图 */
.rt-ap-h{display:flex;align-items:stretch;padding:10px 12px 14px;overflow-x:auto;flex:1;min-height:0}
.rt-ap-col{display:flex;align-items:stretch;flex:none}
.rt-ap-col-arrow{align-self:center;color:var(--dsw-alias-border-l2);padding:0 6px;font-size:12px;flex:none}
.rt-hcol{width:228px;display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l1);
  border-top:3px solid #64748b;border-radius:7px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.rt-hcol-goal{font-size:11px;color:var(--dsw-alias-label-secondary);padding:5px 8px;line-height:1.45;
  border-bottom:1px solid var(--dsw-alias-border-l1);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rt-hcol-body{padding:6px 8px;flex:1;min-height:0;overflow:auto}
.rt-hcol-hit{display:flex;align-items:center;gap:5px;font-size:11px;margin-bottom:3px}
.rt-hcol-hit.off{opacity:.6}
.rt-hcol-pts{font-family:ui-monospace,Menlo,monospace;font-size:10.5px;font-weight:700;color:#065f46;background:#a7f3d0;
  border-radius:7px;padding:0 5px;flex:none}
.rt-hcol-hit.off .rt-hcol-pts{color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2)}
.rt-hcol-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rt-hcol-none{font-size:11px;color:var(--dsw-alias-label-secondary)}
.rt-hcol-secs{display:flex;flex-wrap:wrap;gap:3px;margin-top:6px}
.rt-hcol-sec{font-size:10px;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1);
  border-radius:4px;padding:0 4px}
.rt-hcol-attck{font-family:ui-monospace,Menlo,monospace;font-size:9.5px;color:var(--dsw-alias-label-secondary);
  padding:4px 8px;border-top:1px solid var(--dsw-alias-border-l1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rt-ap-cum{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.rt-ap-sub{font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary);margin:6px 0 3px}
.rt-ap-assets,.rt-ap-tunnels{display:flex;flex-direction:column;gap:3px}
.rt-ap-asset{display:flex;align-items:center;gap:6px;font-size:11.5px;padding:3px 6px;border-radius:5px;
  background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1)}
.rt-ap-tunnel{display:flex;align-items:center;gap:6px;font-size:11.5px;padding:4px 7px;border-radius:5px;
  background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-left:3px solid #f59e0b}
.rt-hcol-sub{font-size:10.5px;color:var(--dsw-alias-label-secondary);margin-bottom:2px;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:flex;gap:5px;align-items:center}
.rt-hcol-sub.off{opacity:.6}
.rt-hit-row{display:flex;flex-wrap:wrap;align-items:center;gap:2px 7px;font-size:11.5px;padding:4px 7px;border-radius:5px;
  background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);margin-bottom:3px}
/* 资产与内容都自适应换行：长域名/长口令/长结果一律换行显示，不截断成省略号 */
.rt-hit-asset{font-family:ui-monospace,Menlo,monospace;font-weight:600;flex:0 1 auto;max-width:100%;
  overflow-wrap:anywhere;word-break:break-word}
.rt-hit-txt{flex:1 1 100%;color:var(--dsw-alias-label-primary);line-height:1.55;
  white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}
.rt-hit-txt.none{color:var(--dsw-alias-state-error-primary)}
.rt-hit-row .rt-hit-time{flex:none;margin-left:auto}
/* 自己注册/自建的账号：留痕但不计分，整行压暗 */
.rt-hit-row.self-created{opacity:.72;border-left:3px solid #ef444488}
/* 同一资产同一端口的重复账号/库权限：服务已拿满，不计分（只作留痕） */
.rt-hit-row.service-capped{opacity:.72;border-left:3px solid #f59e0b88}
.rt-hit-row.service-capped .rt-hit-idx{background:#f59e0b}
.rt-rep-group{margin-bottom:14px}
.rt-rep-stage{display:flex;align-items:center;gap:8px;padding:7px 10px;margin-bottom:7px;
  background:var(--dsw-alias-bg-layer-2);border-left:4px solid #64748b;border-radius:6px;
  cursor:pointer;outline:none;user-select:none}
.rt-rep-stage:hover{background:var(--dsw-alias-bg-layer-1)}
.rt-rep-stage:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.rt-rep-no{width:20px;height:20px;border-radius:5px;color:#fff;font-size:11px;font-weight:700;flex:none;
  display:inline-flex;align-items:center;justify-content:center}
.rt-rep-stage-name{font-weight:700;font-size:13px}
.rt-rep-stage-n{font-size:11px;color:var(--dsw-alias-label-secondary)}
/* 折叠后仍要能一眼看到"这一阶段拿了多少分"，所以分数留在头上 */
.rt-rep-pts{font-size:11px;font-weight:600;padding:1px 6px;border-radius:5px;border:1px solid transparent;flex:none}
.rt-rep-body{padding-left:6px}
/* ── 知识库（POC/EXP） ──────────────────────────────────────────── */
.rt-kb-filter{display:flex;align-items:center;gap:7px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1)}
/* 知识库归类总览：一行标签，点一下按该类筛选 */
.rt-kb-cats{display:flex;flex-wrap:wrap;gap:6px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1)}
/* 知识库分组标题（按归类分组时每组一条） */
.rt-kb-cat{display:flex;align-items:center;gap:7px;padding:7px 10px;background:var(--dsw-alias-bg-layer-2);
  border-bottom:1px solid var(--dsw-alias-border-l1);position:sticky;top:0;z-index:1}
.rt-kb-cat-name{font-weight:600;font-size:12.5px}
/* 技能可用性徽章（技能库页签） */
.rt-avail{display:inline-block;padding:0 5px;border-radius:4px;font-size:10.5px;white-space:nowrap;
  border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}
.rt-avail-available{color:#10b981;border-color:#10b98155;background:#10b9811a}
.rt-avail-broken{color:#ef4444;border-color:#ef444455;background:#ef44441a}
.rt-avail-unknown{color:#94a3b8;border-color:#94a3b855;background:#94a3b81a}
/* 版本 / 更新弹窗 */
.rt-modal{position:fixed;inset:0;z-index:200;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center}
.rt-modal-box{width:min(560px,92vw);max-height:80vh;overflow:auto;background:var(--dsw-alias-bg-layer-1);
  border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:14px 16px;font-size:12.5px;line-height:1.7;
  box-shadow:0 18px 48px rgba(0,0,0,.35);color:var(--dsw-alias-label-primary)}
.rt-modal-box .rt-kv b{min-width:76px}
.rt-kb-check{display:flex;align-items:center;gap:5px;font-size:11.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;cursor:pointer}
.rt-kb{border:1px solid var(--dsw-alias-border-l1);border-radius:7px;margin:0 0 8px;overflow:hidden;
  background:var(--dsw-alias-bg-layer-2)}
.rt-kb.open{border-color:var(--dsw-alias-brand-primary)}
.rt-kb-head{display:flex;align-items:center;gap:7px;padding:7px 9px;cursor:pointer;outline:none;flex-wrap:wrap}
.rt-kb-head:hover{background:var(--dsw-alias-bg-layer-1)}
.rt-kb-head:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.rt-kb-title{font-weight:600;font-size:12.5px;overflow-wrap:anywhere}
.rt-kb-kind{font-size:10px;font-weight:700;letter-spacing:.4px;padding:1px 5px;border-radius:4px;
  color:#fff;background:#64748b;flex:none}
.rt-kb-kind.k-exp{background:#ef4444}
.rt-kb-kind.k-poc{background:#f59e0b}
.rt-kb-kind.k-template{background:#8b5cf6}
.rt-kb-kind.k-script{background:#0ea5e9}
.rt-kb-kind.k-payload{background:#10b981}
.rt-kb-sub{font-size:11px;color:var(--dsw-alias-label-secondary);padding:0 9px 7px;overflow-wrap:anywhere}
.rt-kb-body{padding:0 9px 9px}
.rt-kb-actions{display:flex;gap:6px;margin:7px 0}
.rt-kb-body .rt-kv span{overflow-wrap:anywhere;word-break:break-word}
/* 本机 nuclei 模板命中：路径要能完整看到（复制成命令直接跑） */
.rt-kb-tpl{margin-top:12px;border-top:1px dashed var(--dsw-alias-border-l1);padding-top:8px}
.rt-kb-tpl-row{display:flex;align-items:center;gap:7px;font-size:11.5px;padding:3px 7px;border-radius:5px;
  background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);margin-bottom:3px}
.rt-kb-tpl-path{flex:0 1 auto;font-weight:600;overflow-wrap:anywhere}
.rt-kb-tpl-name{flex:1 1 auto;min-width:0;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.rt-md{flex:1;overflow:auto;margin:0;padding:14px 16px;font-family:ui-monospace,Menlo,monospace;font-size:12.5px;
  line-height:1.65;white-space:pre-wrap;word-break:break-word;background:var(--dsw-alias-bg-base)}
.rt-weblink{display:block;font-size:11.5px;margin-top:1px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rt-shots{margin:8px 0 4px;padding:7px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;
  background:var(--dsw-alias-bg-layer-1)}
.rt-shots-head{display:flex;align-items:baseline;gap:8px;font-size:11.5px;margin-bottom:6px}
.rt-shots-n{color:var(--dsw-alias-label-secondary)}
.rt-shot-row{display:flex;gap:8px;flex-wrap:wrap}
.rt-shot{display:flex;flex-direction:column;gap:3px;max-width:220px}
.rt-shot-thumb{border:1px solid var(--dsw-alias-border-l1);border-radius:5px;background:#0b1020;
  object-fit:contain;display:block;width:auto;max-width:216px}
.rt-shot-loading{display:flex;align-items:center;justify-content:center;width:150px;font-size:11px;
  color:var(--dsw-alias-label-secondary)}
.rt-shot-cap{display:flex;align-items:center;gap:5px;font-size:10.5px;overflow-wrap:anywhere}
.rt-shot-label{color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:170px}
.rt-shot-zoom{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.82);display:flex;flex-direction:column;
  align-items:center;justify-content:center;gap:10px;cursor:zoom-out;padding:18px}
.rt-shot-zoom img{max-width:96vw;max-height:86vh;border-radius:6px;box-shadow:0 18px 48px rgba(0,0,0,.5)}
.rt-shot-zoom-cap{color:#e5e7eb;font-size:12px;text-align:center;max-width:90vw;overflow-wrap:anywhere}
body[data-ds-dark-theme] .rt-dock,body[data-ds-dark-theme] .rt-full,
.dshp-dock[data-theme="dusk"] .rt-dock,.dshp-dock[data-theme="dusk"] .rt-full{
  --rt-paper:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#1c1e24) 42%,transparent);
  --rt-paper-2:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#1c1e24) 34%,transparent);
  --rt-well:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#1c1e24) 26%,transparent);
  --rt-hi:color-mix(in srgb,#fff 10%,transparent);
  --rt-ink:var(--dsw-alias-label-primary,#f4f1ea);
  --rt-mute:color-mix(in srgb,var(--dsw-alias-label-primary,#f4f1ea) 78%,var(--dsw-alias-label-secondary,#c9c3b8));
  --rt-line:color-mix(in srgb,var(--dsw-alias-brand-primary,#6dbf8c) 32%,transparent);
  --rt-ok:#8fd0a8;--rt-warn:#e4c48a;--rt-bad:#f0b4b4;
  box-shadow:inset 0 1px 0 var(--rt-hi),0 16px 40px color-mix(in srgb,#000 28%,transparent)}
.rt-card,.rt-sess,.rt-hit,.rt-cred,.rt-evi,.rt-kb,.rt-rep,.rt-flow-node,.rt-hflow-node,.rt-atest,.rt-hcol,.rt-ap-hit,.rt-rep-req,.rt-rep-trace,.rt-shots,.rt-modal-box{
  background:var(--rt-paper)!important;border-color:var(--rt-line)!important;color:var(--rt-ink);
  backdrop-filter:var(--rt-glass);-webkit-backdrop-filter:var(--rt-glass);box-shadow:inset 0 1px 0 var(--rt-hi)}
.rt-score-group,.rt-sec,.rt-kb-cat,.rt-evi-head,.rt-rep-req-head,.rt-ap-head,.rt-ap-goal,.rt-rep-stage{
  background:var(--rt-paper-2)!important;border-color:var(--rt-line)!important;color:var(--rt-ink)}
.rt-head,.rt-tabs,.rt-toolbar,.rt-foot,.rt-side,.rt-list,.rt-pane,.rt-livebar,.rt-concl,.rt-subtabs,.rt-kb-filter,.rt-kb-cats,.rt-body,.rt-table,.rt-main{
  background:transparent!important;box-shadow:none}
.rt-row.head,.rt-score-row.head,.rt-vrow.head{
  background:var(--rt-paper)!important;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.rt-row:hover,.rt-vrow:hover,.rt-score-row:hover,.rt-item:hover,.rt-item.on,.rt-seg:hover,.rt-seg.on,.rt-icon-btn:hover,.rt-hbtn:hover,.rt-kb-head:hover,.rt-sidehead-btn:hover,.rt-sec:hover,.rt-rep-stage:hover,.rt-concl-i:hover,.rt-concl-i.on{
  background:var(--rt-fill)!important}
.rt-btn,.rt-icon-btn,.rt-hbtn,.rt-input,.rt-eng-select,.rt-textarea,.rt-chip,.rt-code,.rt-hit-evi,.rt-atest-notes,.rt-clip-body,.rt-evi-body,.rt-rep-http,.rt-md,.rt-kb-tpl-row,.rt-hit-row,.rt-ap-asset,.rt-ap-tunnel{
  background:var(--rt-well)!important;border-color:var(--rt-line)!important;color:var(--rt-ink)!important;
  backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.rt-btn{border-radius:8px;transition:transform 500ms var(--rt-ease),opacity 300ms var(--rt-ease)}
.rt-btn:hover:not(:disabled){transform:translateY(-1px);border-color:var(--rt-accent)}
.rt-btn:active:not(:disabled){transform:scale(.98)}
.rt-btn:focus-visible,.rt-input:focus-visible,.rt-tab:focus-visible,.rt-icon-btn:focus-visible,.rt-hbtn:focus-visible{
  outline:2px solid var(--rt-accent);outline-offset:2px}
.rt-btn-primary,.rt-btn-primary:hover:not(:disabled){background:var(--rt-accent)!important;border-color:var(--rt-accent)!important;color:#fff!important;backdrop-filter:none}
.rt-input option,.rt-eng-select option{background:var(--dsw-alias-bg-layer-1,#fff);color:var(--rt-ink)}
body[data-ds-dark-theme] .rt-input option,body[data-ds-dark-theme] .rt-eng-select option,.dshp-dock[data-theme="dusk"] .rt-input option,.dshp-dock[data-theme="dusk"] .rt-eng-select option{background:#1b1d22;color:#f4f1ea}
.rt-pri-high,.rt-test-blocked,.rt-sev-critical,.rt-sev-high{color:var(--rt-bad)!important;background:color-mix(in srgb,var(--rt-bad) 16%,transparent)!important;border:1px solid color-mix(in srgb,var(--rt-bad) 40%,var(--rt-line))!important}
.rt-pri-medium,.rt-test-testing,.rt-tag-active{color:var(--rt-warn)!important;background:color-mix(in srgb,var(--rt-warn) 16%,transparent)!important;border:1px solid color-mix(in srgb,var(--rt-warn) 40%,var(--rt-line))!important}
.rt-pri-low{color:var(--rt-mute)!important;background:var(--rt-paper-2)!important;border:1px solid var(--rt-line)!important}
.rt-gain,.rt-counted,.rt-scorepts,.rt-flow-pts,.rt-hflow-pts,.rt-hcol-pts,.rt-ap-pts{color:var(--rt-ok)!important;background:color-mix(in srgb,var(--rt-ok) 16%,transparent)!important;border:1px solid color-mix(in srgb,var(--rt-ok) 38%,var(--rt-line))!important}
.rt-secret{color:var(--rt-warn)!important;background:color-mix(in srgb,var(--rt-warn) 14%,transparent)!important;border-color:color-mix(in srgb,var(--rt-warn) 40%,var(--rt-line))!important}
.rt-scope-internal{color:#0e7490;background:color-mix(in srgb,#06b6d4 16%,transparent);border:1px solid color-mix(in srgb,#06b6d4 32%,transparent)}
.rt-scope-external{color:var(--rt-warn);background:color-mix(in srgb,var(--rt-warn) 16%,transparent);border:1px solid color-mix(in srgb,var(--rt-warn) 32%,transparent)}
.rt-scope-testing{color:#5b21b6;background:color-mix(in srgb,#8b5cf6 16%,transparent);border:1px solid color-mix(in srgb,#8b5cf6 32%,transparent)}
body[data-ds-dark-theme] .rt-scope-internal,.dshp-dock[data-theme="dusk"] .rt-scope-internal{color:#67e8f9}
body[data-ds-dark-theme] .rt-scope-testing,.dshp-dock[data-theme="dusk"] .rt-scope-testing{color:#c4b5fd}
.rt-modal-box{border-radius:16px;backdrop-filter:blur(22px) saturate(1.4);-webkit-backdrop-filter:blur(22px) saturate(1.4);
  box-shadow:inset 0 1px 0 var(--rt-hi),0 16px 40px color-mix(in srgb,#000 28%,transparent)}
.rt-flow-action.inferred,.rt-ap-act.inferred{font-style:normal}
@media (prefers-reduced-motion:reduce){.rt-btn,.rt-live-dot{transition:opacity 300ms var(--rt-ease);animation:none;transform:none}}
.rt-head,.rt-toolbar,.rt-foot,.rt-livebar,.rt-concl{padding:8px 12px}
.rt-tabs,.rt-subtabs{gap:8px;padding:0 12px}
.rt-tab{padding:8px 12px;gap:4px}
.rt-pane,.rt-chain,.rt-sess-grid,.rt-flow,.rt-ap,.rt-rep-list,.rt-live-body{padding:12px}
.rt-side,.rt-list{width:192px;padding:8px;box-sizing:border-box}
.rt-seg,.rt-item{padding:8px;border-radius:8px;margin-bottom:4px}
.rt-card{padding:12px;margin-bottom:12px;border-radius:8px}
.rt-card h4{margin:0 0 8px}
.rt-btn{padding:4px 12px;border-radius:8px;font-size:12px;line-height:20px}
.rt-input,.rt-eng-select{padding:4px 12px;border-radius:8px;min-height:32px;box-sizing:border-box}
.rt-textarea{padding:8px 12px;border-radius:8px}
.rt-row,.rt-score-row,.rt-vrow{padding:8px 12px;gap:8px}
.rt-row{grid-template-columns:minmax(96px,1.1fr) minmax(56px,72px) minmax(64px,96px) minmax(0,1.2fr) minmax(0,1fr)}
.rt-toolbar{gap:8px}
.rt-hint{padding:8px 12px;margin-bottom:8px;border-radius:8px}
.rt-empty,.rt-err{padding:8px 12px}
.rt-empty{padding:24px 12px}
.rt-sess{padding:12px;border-radius:8px}
.rt-sess-grid{gap:12px}
.rt-expand,.rt-score-detail,.rt-vdetail{padding:8px 12px 12px}
.rt-section{padding:8px 12px 4px}
.rt-full .rt-head{padding:12px 16px}
.rt-full .rt-tabs{padding:0 16px;gap:8px}
.rt-full .rt-pane,.rt-full .rt-chain,.rt-full .rt-sess-grid{padding:16px}
.rt-full .rt-foot,.rt-full .rt-toolbar,.rt-full .rt-livebar,.rt-full .rt-concl{padding:8px 16px}
.rt-full .rt-side{width:240px}
.rt-full .rt-list{width:256px}
.rt-full .rt-row{grid-template-columns:minmax(0,1.2fr) minmax(64px,90px) minmax(80px,130px) minmax(0,1.4fr) minmax(0,1.2fr)}

/* Ops 工作区：统一导航、重点数据与窄屏布局（沿用宿主主题变量） */
.rt-tabs{flex-wrap:nowrap;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin;gap:12px;min-height:48px;align-items:stretch}
.rt-tab-group{display:flex;align-items:center;gap:3px;flex:none}
.rt-tab-group-title{font-size:11px;color:var(--rt-mute);padding:8px 6px;white-space:nowrap;letter-spacing:.06em;appearance:none;background:none;border:0;cursor:pointer;font-family:inherit}
.rt-tab-group-title:hover,.rt-tab-group-title:focus-visible{color:var(--rt-accent);background:var(--rt-fill);border-radius:6px}
.rt-tab-group-title:focus-visible{outline:2px solid var(--rt-accent);outline-offset:-2px}
.rt-tab-group-title[aria-pressed="true"]{color:var(--rt-ink);background:var(--rt-fill);border-radius:6px}
.rt-compact-sections{display:none;grid-template-columns:repeat(3,minmax(0,1fr));
  gap:6px;padding:8px 12px;border-bottom:1px solid var(--rt-line)}
.rt-compact-sections>.rt-btn{white-space:normal;min-height:34px}
.rt-compact-sections>.rt-btn[aria-pressed="true"]{border-color:var(--rt-accent)!important}
.rt-tab{appearance:none;border:0;border-bottom:2px solid transparent;border-radius:0;background:transparent;white-space:nowrap;flex:none;min-height:42px;font:inherit;font-size:12px;padding:8px 10px}
.rt-tab.on{border-bottom-color:var(--rt-accent);background:var(--rt-fill)}
.rt-tab:focus-visible{outline:2px solid var(--rt-accent);outline-offset:-3px}
.rt-overview{display:flex;flex-direction:column;gap:12px}
.rt-ops-hero{padding:18px 20px;border:1px solid var(--rt-line);border-radius:14px;background:linear-gradient(120deg,var(--rt-fill),var(--rt-well));display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.rt-ops-eyebrow{font-size:10.5px;font-weight:650;letter-spacing:.12em;color:var(--rt-accent);text-transform:uppercase}
.rt-ops-hero h2{font-size:19px;line-height:1.35;margin:4px 0 5px;overflow-wrap:anywhere}
.rt-ops-hero p{font-size:12px;color:var(--rt-mute);margin:0;max-width:640px}
.rt-ops-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.rt-ops-metric{appearance:none;display:flex;flex-direction:column;align-items:flex-start;gap:5px;text-align:left;min-width:0;min-height:112px;padding:14px;border:1px solid var(--rt-line);border-radius:12px;background:var(--rt-paper);color:var(--rt-ink);cursor:pointer;font:inherit}
.rt-ops-metric:hover{border-color:var(--rt-accent);background:var(--rt-fill)}
.rt-ops-metric:focus-visible,.rt-ops-step:focus-visible{outline:2px solid var(--rt-accent);outline-offset:2px}
.rt-ops-metric-label{font-size:11.5px;color:var(--rt-mute)}
.rt-ops-metric-value{font-size:26px;line-height:1.1;font-weight:700;font-variant-numeric:tabular-nums}
.rt-ops-metric-hint{font-size:11px;color:var(--rt-mute);white-space:normal;overflow-wrap:anywhere}
.rt-ops-grid{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(240px,1fr);gap:12px}
.rt-ops-section{border:1px solid var(--rt-line);border-radius:12px;background:var(--rt-paper);padding:15px;min-width:0}
.rt-ops-section-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px}
.rt-ops-section h3{margin:0;font-size:13px;font-weight:650}
.rt-ops-task-line{display:flex;flex-direction:column;gap:3px;margin-top:9px;padding:9px 10px;border:1px solid var(--rt-line);border-radius:8px;font-size:11.5px;overflow-wrap:anywhere}
.rt-ops-task-line strong{font-size:12px;font-weight:650}
.rt-ops-task-line span{color:var(--rt-mute)}
.rt-ops-subtle{font-size:11.5px;color:var(--rt-mute);line-height:1.65}
.rt-ops-progress{height:8px;border-radius:999px;background:var(--rt-well);overflow:hidden;margin:12px 0 10px}
.rt-ops-progress span{display:block;height:100%;background:var(--rt-accent);border-radius:inherit;transition:width .25s ease}
.rt-ops-actions{display:flex;align-items:center;flex-wrap:wrap;gap:7px;margin-top:10px}
.rt-ops-stages{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.rt-ops-step{appearance:none;display:flex;align-items:center;gap:8px;min-width:0;text-align:left;padding:10px;border:1px solid var(--rt-line);border-radius:9px;background:var(--rt-well);color:var(--rt-ink);font:inherit;cursor:pointer}
.rt-ops-step:hover{border-color:var(--rt-accent);background:var(--rt-fill)}
.rt-ops-step-num{display:flex;align-items:center;justify-content:center;flex:none;width:27px;height:27px;border-radius:8px;background:var(--rt-fill);font-size:11px;font-weight:700;color:var(--rt-accent)}
.rt-ops-step-label{font-size:11.5px;line-height:1.35;overflow-wrap:anywhere}
.rt-guide-doc{box-sizing:border-box;max-height:60vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:12.5px/1.8 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;padding:14px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2)}
.rt-pagination{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 12px;border-top:1px solid var(--dsw-alias-border-l1);font-size:12px;background:var(--dsw-alias-bg-layer-1)}
.rt-intel-results{min-width:0;max-width:100%;overflow-x:auto}
.rt-intel-results .rt-table{width:100%;min-width:620px}
@media(max-width:880px){.rt-ops-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.rt-ops-grid{grid-template-columns:minmax(0,1fr)}.rt-ops-stages{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:540px){.rt-tabs{gap:6px;padding:0 8px}.rt-tab-group-title{display:none}.rt-overview{padding:10px}.rt-ops-hero{padding:14px}.rt-ops-hero h2{font-size:17px}.rt-ops-metric{padding:11px;min-height:100px}.rt-ops-metric-value{font-size:23px}.rt-ops-stages{grid-template-columns:repeat(2,minmax(0,1fr))}.rt-ops-section{padding:12px}}
@media(prefers-reduced-motion:reduce){.rt-ops-progress span{transition:none}}

/* Real operation-console layout. Full view is dark by choice and does not
   alter DSH's global variables or the host-themed compact dock. */
.rt-nav-icon{width:17px;height:17px;flex:none;display:inline-block;vertical-align:middle}
.rt-tab-label{min-width:0}
.rt-full{display:grid!important;grid-template-columns:224px minmax(0,1fr);
  grid-template-rows:68px minmax(0,1fr) 44px;min-width:0;overflow:hidden;
  background:#0c1422!important;color:#e5eefb!important;
  --dsw-alias-bg-base:#0c1422;--dsw-alias-bg-layer-1:#101d30;
  --dsw-alias-bg-layer-2:#192a40;--dsw-alias-bg-l2:#192a40;
  --dsw-alias-label-primary:#e5eefb;--dsw-alias-label-secondary:#98acc8;
  --dsw-alias-brand-primary:#6dafff;--dsw-alias-border-l1:#30435d;
  --dsw-alias-border-l2:#506789;--dsw-alias-state-error-primary:#ff8e92;
  --rt-paper:#15243a;--rt-paper-2:#1c2d44;--rt-well:#101e32;
  --rt-fill:#223d61;--rt-line:#304663;--rt-line-2:#5278aa;
  --rt-hi:#ffffff12;--rt-ink:#e5eefb;--rt-mute:#a2b5cf;
  --rt-accent:#78b6ff;--rt-ok:#58d2a0;--rt-warn:#f5bd6b;--rt-bad:#ff8999;
  --rt-glass:none}
.rt-full .rt-head{grid-column:1/-1;grid-row:1;min-width:0;padding:12px 24px;
  background:#101c2d!important;border-bottom:1px solid #2a3e59;box-shadow:0 1px 0 #fff1}
.rt-full .rt-title{font-size:15px;letter-spacing:.02em}
.rt-full .rt-tabs{grid-column:1;grid-row:2;display:flex;flex-direction:column;
  align-items:stretch;gap:8px;padding:19px 11px!important;min-height:0;min-width:0;
  overflow-x:hidden;overflow-y:auto;background:#0e1a2b!important;
  border-right:1px solid #30435d;border-bottom:0;overscroll-behavior:contain}
.rt-full .rt-tabs::before{content:'PURGE  /  CONTROL';display:block;padding:0 13px 10px;
  color:#7d99bb;font-size:10px;font-weight:700;letter-spacing:.17em}
.rt-full .rt-tab-group{width:100%;display:flex;flex-direction:column;align-items:stretch;gap:2px;
  padding:0 0 10px;border-bottom:1px solid #283b52}
.rt-full .rt-tab-group:last-child{border-bottom:0}
.rt-full .rt-tab-group-title{display:block;text-align:left;font-weight:700;
  padding:8px 12px 5px;color:#7894b4;letter-spacing:.12em;font-size:10px}
.rt-full .rt-tab{display:flex;align-items:center;justify-content:flex-start;gap:11px;
  width:100%;min-height:39px;padding:9px 12px;border:1px solid transparent;
  border-radius:9px;text-align:left;font-size:12.5px;color:#aabed8}
.rt-full .rt-tab:hover{color:#f0f6ff;background:#1b3049}
.rt-full .rt-tab.on{color:#eaf4ff;border-color:#325782;
  border-bottom-color:#325782;background:#213a58;font-weight:700}
.rt-full .rt-tab.on .rt-nav-icon{color:#89c5ff}
.rt-full .rt-tab-dot{margin-left:auto}
.rt-full .rt-body{grid-column:2;grid-row:2;min-width:0;min-height:0;
  max-width:none;width:auto;margin:0;background:#0c1422!important}
.rt-full .rt-foot{grid-column:1/-1;grid-row:3;min-width:0;padding:8px 20px!important;
  border-top:1px solid #30435d;background:#101c2d!important;color:#99adc8;
  white-space:nowrap;overflow-x:auto}
.rt-full .rt-main{min-width:0}
.rt-full .rt-toolbar{padding:14px 22px!important;background:#101d30!important;
  border-bottom:1px solid #2e425e;gap:10px}
.rt-full .rt-toolbar>b{font-size:15px}
.rt-full .rt-pane{padding:20px 22px}
.rt-full .rt-card{border-radius:13px;padding:17px;box-shadow:0 3px 14px #0002}
.rt-full .rt-card h4{font-size:13px;color:#eef5ff;margin-bottom:10px}
.rt-full .rt-tag{border-radius:999px;padding:2px 9px}
.rt-full .rt-btn{min-height:31px;border-radius:8px}
.rt-full .rt-btn-primary{background:#3777d0!important;border-color:#5496eb!important}
.rt-full .rt-privacy-pane,.rt-full .rt-survey-pane{display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-content:start}
.rt-full .rt-privacy-pane>.rt-card,.rt-full .rt-survey-pane>.rt-card{margin-bottom:0;min-width:0}
.rt-full .rt-privacy-pane>.rt-card:first-of-type{grid-column:1/-1}
.rt-full .rt-privacy-pane>.rt-err,.rt-full .rt-survey-pane>.rt-err,
.rt-full .rt-privacy-pane>.rt-empty,.rt-full .rt-survey-pane>.rt-empty{grid-column:1/-1}
.rt-status-pill{display:inline-flex;align-items:center;gap:6px;margin:0 8px 5px 0;
  padding:3px 9px;border-radius:999px;border:1px solid currentColor;
  font-size:10px;letter-spacing:.02em;white-space:nowrap}
.rt-status-pill::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}
.rt-status-protected{color:#47c899;background:#153e36}
.rt-status-available{color:#89bafe;background:#1b3754}
.rt-status-limitations{color:#f7bd75;background:#44321d}
.rt-dock .rt-status-pill{font-weight:600}
.rt-dock.rt-embedded .rt-tab{white-space:nowrap}
.rt-dock .rt-privacy-pane .rt-card,.rt-dock .rt-survey-pane .rt-card{min-width:0}
.rt-dock{container-type:inline-size}
@container(max-width:700px){
  .rt-ops-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}
  .rt-ops-grid{grid-template-columns:minmax(0,1fr)}
  .rt-ops-stages{grid-template-columns:repeat(2,minmax(0,1fr))}
  .rt-split{flex-direction:column}
  .rt-side,.rt-list{width:auto;max-height:170px;flex:none;border-right:0;
    border-bottom:1px solid var(--rt-line)}
  .rt-main{min-height:0;flex:1}
  .rt-card,.rt-ops-section{overflow-wrap:anywhere}
}
@container(max-width:420px){
  .rt-ops-metrics{grid-template-columns:minmax(0,1fr)}
  .rt-ops-hero{padding:12px}
  .rt-ops-hero h2{font-size:16px}
  .rt-ops-stages{grid-template-columns:minmax(0,1fr)}
  .rt-tab-group-title{display:none}
  .rt-toolbar{padding:7px}
}
@media(max-width:990px){
  .rt-full{grid-template-columns:minmax(0,1fr);
    grid-template-rows:58px auto minmax(0,1fr) 44px}
  .rt-full .rt-head{grid-column:1;grid-row:1;padding:8px 14px}
  .rt-full .rt-tabs{grid-column:1;grid-row:2;flex-direction:row;align-items:center;
    gap:12px;min-height:50px;padding:5px 12px!important;
    overflow-x:auto;overflow-y:hidden;border-right:0;border-bottom:1px solid #30435d}
  .rt-full .rt-tabs::before,.rt-full .rt-tab-group-title{display:none}
  .rt-full .rt-tab-group{flex-direction:row;width:auto;align-items:center;gap:4px;
    padding:0;border-bottom:0;flex:none}
  .rt-full .rt-tab{min-height:37px;width:auto;padding:7px 9px;white-space:nowrap}
  .rt-full .rt-body{grid-column:1;grid-row:3}
  .rt-full .rt-foot{grid-column:1;grid-row:4}
}
@media(max-width:700px){
  .rt-full .rt-head{gap:7px;flex-wrap:wrap;align-content:center}
  .rt-full .rt-toolbar{padding:10px 12px!important}
  .rt-full .rt-pane{padding:12px}
  .rt-full .rt-privacy-pane,.rt-full .rt-survey-pane{grid-template-columns:minmax(0,1fr);gap:10px}
  .rt-full .rt-privacy-pane>.rt-card:first-of-type{grid-column:auto}
  .rt-full .rt-card{padding:12px}
  .rt-full .rt-tab{font-size:11.5px}
}

/* Embedded Dock navigation responds to the Dock width, not browser viewport.
   The exact same tabs and handlers remain; compact mode is a native select. */
.rt-compact-nav{display:none;align-items:center;gap:10px;min-width:0;
  padding:9px 12px;border-bottom:1px solid var(--rt-line);
  background:var(--rt-paper-2);font-size:12px;color:var(--rt-mute)}
.rt-compact-nav>span{flex:none;font-weight:600}
.rt-compact-nav-select{min-width:0;flex:1;max-width:100%;box-sizing:border-box;
  border:1px solid var(--rt-line);border-radius:8px;padding:7px 10px;
  font:inherit;font-size:12px;background:var(--rt-well);color:var(--rt-ink);
  color-scheme:inherit}
.rt-compact-nav-select:focus-visible{outline:2px solid var(--rt-accent);outline-offset:2px}
@container(max-width:1100px){
  .rt-embedded>.rt-tabs{display:none!important}
  .rt-embedded>.rt-compact-nav{display:flex!important}
  .rt-embedded>.rt-compact-sections{display:grid}
  .rt-embedded>.rt-head{flex-wrap:wrap;gap:7px;min-height:0}
  .rt-embedded>.rt-head .rt-eng-select{min-width:0!important;flex:1 1 180px!important}
  .rt-embedded .rt-privacy-pane,.rt-embedded .rt-survey-pane{display:grid;
    grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-content:start}
  .rt-embedded .rt-privacy-pane>.rt-card,.rt-embedded .rt-survey-pane>.rt-card{min-width:0;margin-bottom:0}
  .rt-embedded .rt-privacy-pane>.rt-card:first-of-type{grid-column:1/-1}
  .rt-embedded .rt-privacy-pane>.rt-err,.rt-embedded .rt-survey-pane>.rt-err{grid-column:1/-1}
}
@container(max-width:720px){
  .rt-embedded .rt-privacy-pane,.rt-embedded .rt-survey-pane{grid-template-columns:minmax(0,1fr);gap:10px}
  .rt-embedded .rt-privacy-pane>.rt-card:first-of-type{grid-column:auto}
  .rt-embedded>.rt-head .rt-eng-select{flex-basis:100%!important}
}

/* Embedded environment paint stability: one scroller, no GPU blur layers. */
.rt-dock.rt-embedded .rt-env-main{
  overflow:hidden!important;min-height:0;background:#101b2b!important;
  --rt-glass:none;--rt-paper:#18283d;--rt-well:#122238;
}
/* Native selects paint while surrounding text/cards vanish on affected Windows
   Chromium builds. Remove the remaining input/button blur layers as well as
   card blur; the standalone .rt-full already uses the same flat surfaces. */
.rt-dock.rt-embedded .rt-env-main,
.rt-dock.rt-embedded .rt-env-main *{
  backdrop-filter:none!important;-webkit-backdrop-filter:none!important;
}
.rt-dock.rt-embedded .rt-env-main>.rt-pane{
  flex:1 1 auto;min-height:0;overflow-x:hidden!important;overflow-y:auto!important;
  overscroll-behavior:contain;background:#101b2b!important;
}
.rt-dock.rt-embedded .rt-env-main .rt-card{
  background:#18283d!important;border-color:#31455e!important;box-shadow:none!important;
}
.rt-dock.rt-embedded .rt-env-main .rt-input,
.rt-dock.rt-embedded .rt-env-main .rt-eng-select,
.rt-dock.rt-embedded .rt-env-main .rt-textarea{
  background:#122238!important;
}

.rt-env-main .rt-env-status,.rt-env-main .rt-env-tabs{gap:6px 8px}
.rt-env-main .rt-env-tabs .rt-btn:not(.rt-btn-primary),.rt-env-main .rt-env-more>summary{
  background:transparent;border-color:transparent;color:var(--rt-mute,var(--dsw-alias-label-secondary))
}
.rt-env-main .rt-env-tabs .rt-btn:not(.rt-btn-primary):hover,.rt-env-main .rt-env-more>summary:hover{
  border-color:var(--rt-line,var(--dsw-alias-border-l1))
}
.rt-env-more>summary{display:list-item;list-style-position:inside}
.rt-env-more[open]{flex-basis:100%}
.rt-env-more>div,.rt-env-actions{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px}
.rt-env-more>div{padding:6px 0 2px}
.rt-env-check-heading{display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:6px 12px}
.rt-env-check-heading h4{margin:0}
.rt-env-check{padding:13px 15px}
.rt-env-meta{font-size:12px;line-height:1.55;color:var(--rt-mute,var(--dsw-alias-label-secondary));overflow-wrap:anywhere}
.rt-env-check p{margin:6px 0}
.rt-env-issues{list-style:none;padding:0;margin:9px 0}
.rt-env-issues li{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 12px;padding:6px 0}
.rt-env-extra{border-top:1px solid var(--dsw-alias-border-l1);padding-top:8px;margin-top:10px}
.rt-env-extra>summary{cursor:pointer;font-size:12px;color:var(--rt-mute,var(--dsw-alias-label-secondary))}
.rt-env-extra>summary:focus-visible,.rt-env-more>summary:focus-visible{outline:2px solid var(--rt-accent);outline-offset:2px}
.rt-env-counts{margin:8px 0 0}
.rt-env-counts .rt-btn{white-space:normal;text-align:left}

/* Full-screen paint stability + comfortable reading density.
 * The full console already has opaque dark surfaces: nested backdrop blur on
 * dozens of scrollable cards/inputs allocates extra compositor surfaces and
 * can cause blank/white raster tiles in Chromium hardware acceleration.
 * Keep this scoped to the full window; leave the embedded dock untouched.
 */
.rt-full{
  --rt-paper:#18283d;--rt-paper-2:#203149;--rt-well:#122238;
  --rt-fill:#273e5a;--rt-line:#344961;--rt-line-2:#526b89;
  --rt-ink:#e0eaf6;--rt-mute:#b3c3d7;
  --dsw-alias-label-primary:#e0eaf6;
  --dsw-alias-label-secondary:#b3c3d7;
}
.rt-full .rt-body,.rt-full .rt-main,.rt-full .rt-pane{
  background:#101b2b!important;
}
.rt-full .rt-pane{
  line-height:1.6;overscroll-behavior:contain;
  scrollbar-color:#49617c #101b2b;scrollbar-width:thin;
}
.rt-full .rt-card,.rt-full .rt-ops-section,
.rt-full .rt-input,.rt-full .rt-textarea,.rt-full .rt-eng-select,
.rt-full .rt-btn,.rt-full .rt-icon-btn,.rt-full .rt-hbtn,
.rt-full .rt-row.head,.rt-full .rt-score-row.head,.rt-full .rt-vrow.head{
  backdrop-filter:none!important;-webkit-backdrop-filter:none!important;
}
.rt-full .rt-card{
  background:#18283d!important;border-color:#31455e!important;
  box-shadow:none!important;padding:16px;margin-bottom:12px;
  line-height:1.6;
}
.rt-full .rt-card h4{
  font-size:14px;line-height:1.45;letter-spacing:.01em;
  color:#e4edf8;margin-bottom:9px;
}
.rt-full .rt-card .rt-foot{
  color:#b3c3d7;font-size:12px;line-height:1.65;
}
.rt-full .rt-input,.rt-full .rt-textarea,.rt-full .rt-eng-select{
  background:#122238!important;border-color:#3a5069!important;
  color:#e0eaf6!important;font-size:13px;line-height:1.5;
}
.rt-full .rt-input:focus-visible,.rt-full .rt-textarea:focus-visible,
.rt-full .rt-eng-select:focus-visible{
  border-color:#7cb4ed!important;
}
.rt-full .rt-btn,.rt-full .rt-hbtn,.rt-full .rt-icon-btn{
  transition:background-color 120ms ease,border-color 120ms ease,
    color 120ms ease!important;
}
.rt-full .rt-btn:hover:not(:disabled){transform:none}
.rt-full .rt-btn:active:not(:disabled){transform:none}
.rt-full .rt-pane .rt-err{overflow-wrap:anywhere}
@media(max-width:700px){
  .rt-full .rt-card{padding:13px}
}

/* Shared page surfaces for reviewing saved records. */
.rt-main.rt-reading-page{container:rt-reading / inline-size;overflow-x:hidden;overflow-y:auto}
.rt-reading-header{display:grid;gap:10px;flex:none;min-width:0;padding:14px 18px;
  background:var(--rt-paper);border-bottom:1px solid var(--rt-line)}
.rt-reading-title{margin:0;color:var(--rt-ink);font-size:18px;line-height:1.35;font-weight:650;overflow-wrap:anywhere}
.rt-reading-actions,.rt-report-summary{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.rt-reading-actions .rt-btn,.rt-report-summary .rt-tag{max-width:100%;white-space:normal;overflow-wrap:anywhere}
.rt-reading-page>.rt-reading-content{min-width:0;min-height:140px;overflow:auto;overscroll-behavior:contain}
.rt-reading-content:focus-visible{outline:2px solid var(--rt-accent);outline-offset:-2px}
.rt-reading-page .rt-note,.rt-reading-page .rt-err{overflow-wrap:anywhere}
.rt-reading-page>.rt-reading-message{margin:8px 14px 0;padding:8px 10px}
.rt-report-page>.rt-reading-content{flex:1 0 140px}

.rt-findings-tools .rt-concl{flex-wrap:wrap;border-bottom:0;padding:0}
.rt-findings-tools .rt-toolbar{padding:8px 0 0;min-width:0;border-bottom:0}
.rt-findings-tools .rt-input{min-width:0;max-width:100%;box-sizing:border-box}
.rt-findings-tools .rt-findings-query{flex:1 1 215px}
.rt-findings-tools>.rt-note{margin:0;padding:8px 0 0}
.rt-findings-page>.rt-subtabs{min-width:0;flex-wrap:wrap}
.rt-finding-list>:is(.rt-vrow.head,.rt-vrow[role="button"]){min-width:630px;box-sizing:border-box}
.rt-finding-list .rt-vrow[aria-expanded="true"]{background:var(--rt-fill)}
.rt-finding-list .rt-vrow[role="button"]:focus-visible{outline:2px solid var(--rt-accent);outline-offset:-2px}
.rt-saved-evidence{display:grid;gap:8px;min-width:0;margin:12px 0;padding:12px;
  border:1px solid var(--rt-line);border-radius:9px;background:var(--rt-paper)}
.rt-saved-evidence>h3{font-size:13px;color:var(--rt-ink);margin:0}
.rt-saved-evidence .rt-kv>span{min-width:0;overflow-wrap:anywhere}
.rt-saved-evidence .rt-evi{min-width:0;margin-top:0}
.rt-saved-evidence .rt-evi-head{flex-wrap:wrap;overflow-wrap:anywhere}

.rt-review-board{container:rt-review / inline-size;min-width:0}
.rt-review-board>.rt-reading-header{padding:4px 0 12px;margin-bottom:12px;background:transparent}
.rt-review-grid{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:12px}
.rt-review-grid>*{min-width:0;scroll-margin-block-start:12px}
.rt-review-grid :is(.rt-input,.rt-textarea){max-width:100%;box-sizing:border-box}
.rt-review-grid :is(.rt-note,.rt-err){overflow-wrap:anywhere}
.rt-review-grid :focus-visible{outline-offset:2px}
.rt-review-queue{display:grid;gap:8px;min-width:0}
.rt-review-queue>.rt-toolbar{padding-inline:0;min-width:0}
.rt-review-queue label{min-width:0}
.rt-review-card-header{display:flex;align-items:baseline;flex-wrap:wrap;justify-content:space-between;gap:6px;min-width:0}
.rt-review-card-header h4{margin:0}
.rt-review-record{display:grid;gap:8px;min-width:0;margin-bottom:0;overflow-wrap:anywhere}
.rt-review-record :is(p,ul){margin:0}
.rt-review-record p,.rt-review-record time{color:var(--rt-mute)}
@container rt-review (min-width:960px){
  .rt-review-grid{grid-template-columns:minmax(290px,2fr) minmax(440px,3fr)}
}
@container rt-reading (max-width:620px){
  .rt-reading-header{padding:12px}
  .rt-reading-title{font-size:16px}
  .rt-findings-tools .rt-toolbar{padding-inline:0!important}
  .rt-findings-tools .rt-findings-query{flex-basis:100%}
}
`    /* ---------------------------------------------------------- 桥接与状态 */
    /** 是否在「全面浏览」独立窗口里（URL hash 标记，复用同一套界面代码）。 */
    const isFullWindow = () => {
      try { return String(window.location.hash || '') === '#redteam-full' } catch { return false }
    }

    const pageControls = (total, page, size, setPage) => {
      const count = Math.max(0, Number(total) || 0)
      const pages = Math.max(1, Math.ceil(count / size))
      const current = Math.min(page, pages - 1)
      return h('div', { className: 'rt-pagination' },
        h('span', null, count ? (current * size + 1) + '–' + Math.min(count, (current + 1) * size) + ' / ' + count + ' 条' : '共 0 条'),
        h('div', { className: 'rt-spacer' }),
        h('button', { type: 'button', className: 'rt-btn', disabled: current === 0,
          onClick: () => setPage((p) => Math.max(0, p - 1)) }, '上一页'),
        h('span', null, '第 ' + (current + 1) + ' / ' + pages + ' 页'),
        h('button', { type: 'button', className: 'rt-btn', disabled: current >= pages - 1,
          onClick: () => setPage((p) => Math.min(pages - 1, p + 1)) }, '下一页'))
    }

    // An operator can use a remote DSH/Purge UI with an explicitly configured
    // bridge token. Keep it only in memory, never in a URL or localStorage.
    let bridgeToken = ''
    let bridgeTokenDialog = null
    const askBridgeToken = () => {
      if (bridgeTokenDialog) return bridgeTokenDialog
      bridgeTokenDialog = new Promise((resolve) => {
        const overlay = document.createElement('div')
        overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483646;display:grid;place-items:center;background:rgba(0,0,0,.56);padding:16px'
        overlay.innerHTML = '<div role="dialog" aria-modal="true" aria-label="Purge 远程访问" style="width:min(420px,100%);padding:22px;border-radius:14px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#222);box-shadow:0 20px 70px #0005;font:14px system-ui"><h3 style="margin:0 0 8px;font-size:17px">Purge 远程访问验证</h3><p style="margin:0 0 14px;line-height:1.6">请输入在 DSH 服务端通过 DSH_PURGE_BRIDGE_TOKEN 设置的访问令牌。令牌仅保留在此页面的内存中。</p><input type="password" aria-label="远程访问令牌" autocomplete="off" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #8888;border-radius:8px;background:transparent;color:inherit"><div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px"><button type="button" data-action="cancel" style="padding:8px 14px">取消</button><button type="button" data-action="submit" style="padding:8px 14px">连接</button></div></div>'
        const input = overlay.querySelector('input')
        const close = (value) => { overlay.remove(); resolve(value) }
        overlay.querySelector('[data-action="cancel"]').onclick = () => close('')
        overlay.querySelector('[data-action="submit"]').onclick = () => close(input.value.trim())
        overlay.addEventListener('keydown', (event) => {
          if (event.key === 'Escape') close('')
          if (event.key === 'Enter') close(input.value.trim())
        })
        document.body.appendChild(overlay)
        input.focus()
      }).finally(() => { bridgeTokenDialog = null })
      return bridgeTokenDialog
    }
    const sendBridgeRequest = async (req, token) => {
      const headers = { 'content-type': 'application/json' }
      if (token) headers['x-dsh-purge-token'] = token
      const res = await fetch('/redteam/api', { method: 'POST', headers, body: JSON.stringify(req) })
      return { status: res.status, data: await res.json() }
    }
    const api = async (req) => {
      const previousToken = bridgeToken
      let reply = await sendBridgeRequest(req, previousToken)
      if (reply.status === 401 && reply.data &&
          (reply.data.error === 'bridge_token_required' || reply.data.error === 'bridge_token_invalid')) {
        if (bridgeToken === previousToken) {
          bridgeToken = await askBridgeToken()
          if (!bridgeToken) return { ok: false, error: '已取消远程访问验证' }
        }
        reply = await sendBridgeRequest(req, bridgeToken)
        if (reply.status === 401) bridgeToken = ''
      }
      if (reply.data && reply.data.error === 'bridge_remote_not_configured') {
        return { ok: false, error: 'Purge 远程管理未启用：请在 DSH 服务端设置 DSH_PURGE_BRIDGE_TOKEN，并通过 HTTPS 或 VPN 访问。' }
      }
      return reply.data
    }

    let ui = { open: true, tab: 'overview' }
    const subs = new Set()
    const setUI = (patch) => {
      ui = Object.assign({}, ui, patch)
      const snap = Object.assign({}, ui)
      for (const f of Array.from(subs)) {
        try { f(snap) } catch { /* ignore subscriber errors */ }
      }
    }
    /* 保留导出。面板尺寸只写在自己的元素上，不再改官方 frame 的宽度。 */
    let dockWidthTag = null
    const setDockWidth = () => {}
    const useUI = () => {
      const [st, setSt] = React.useState(() => Object.assign({}, ui))
      React.useEffect(() => {
        const f = (snap) => setSt(Object.assign({}, snap || ui))
        subs.add(f)
        setSt(Object.assign({}, ui))
        return () => { subs.delete(f) }
      }, [])
      return st
    }

    /* 知识库归类（与 core.js 的 POC_CATEGORIES 一致；面板按它分组） */
    const POC_CAT_NAME = {
      rce: '远程命令执行', deserialization: '反序列化', 'file-upload': '文件上传 getshell',
      sqli: 'SQL 注入', unauthorized: '未授权访问', 'auth-bypass': '认证绕过 / 越权',
      'weak-password': '弱口令 / 爆破', ssrf: 'SSRF', xxe: 'XXE',
      'path-traversal': '目录穿越 / 任意文件读', 'info-leak': '信息泄露',
      privesc: '提权 / 横向', tunnel: '隧道 / 代理', other: '其它',
    }
    const POC_CAT_ORDER = Object.keys(POC_CAT_NAME)
    /* 角色 code → 中文（报告/知识库都要标"谁发现的"） */
    const ROLE_LABEL = {
      plan: '主会话（指挥）', recon: '信息收集', assess: '资产梳理',
      'vuln-scan': '漏洞发现', exploit: '漏洞利用', internal: '内网渗透', forensics: '反取证/反溯源',
    }

    const fmt = (s) => (s ? String(s).replace('T', ' ').slice(0, 16) : '—')
    const shotCache = new Map()
    const shotLoading = new Map()
    const shotSrc = (eng, id) => shotCache.get(eng + ':' + id) || null
    const loadShot = (eng, id) => {
      const key = eng + ':' + id
      if (shotCache.has(key) || shotLoading.has(key)) return
      const p = api({ op: 'shotData', engagement: eng, id: id }).then((r) => {
        shotCache.set(key, r && r.base64 ? 'data:' + (r.mime || 'image/png') + ';base64,' + r.base64 : '')
        shotLoading.delete(key)
        const snap = Object.assign({}, ui)
        for (const f of Array.from(subs)) {
          try { f(snap) } catch { /* ignore subscriber errors */ }
        }
      }).catch(() => { shotLoading.delete(key) })
      shotLoading.set(key, p)
    }
    const SHOT_KIND = { screenshot: '现场截图', card: '记录生成的证据摘录' }
    const ShotImage = ({ eng, shot, height }) => {
      const [zoom, setZoom] = React.useState(false)
      const src = shotSrc(eng, shot.id)
      if (src === null) { loadShot(eng, shot.id); }
      const card = shot.kind === 'card'
      return h('div', { className: 'rt-shot' },
        src === null
          ? h('div', { className: 'rt-shot-thumb rt-shot-loading', style: { height: (height || 96) + 'px' } }, '载入中…')
          : h('img', {
              className: 'rt-shot-thumb', src: src, alt: shot.label || ('证据 ' + shot.id),
              style: { height: (height || 96) + 'px', cursor: 'zoom-in' },
              onClick: () => setZoom(true),
            }),
        h('div', { className: 'rt-shot-cap' },
          h('span', { className: 'rt-tag ' + (card ? 'rt-tag-warn' : 'rt-tag-live'), title: card
            ? '由当日记录生成的证据摘录，不是现场截图 —— 报告里同样会标注'
            : '现场截图' }, SHOT_KIND[shot.kind] || shot.kind || '证据'),
          h('span', { className: 'rt-shot-label', title: shot.label || shot.note || '' },
            shot.label || shot.target || ('#' + shot.id))),
        zoom
          ? h('div', { className: 'rt-shot-zoom', onClick: () => setZoom(false) },
              h('img', { src: src, alt: shot.label || '' }),
              h('div', { className: 'rt-shot-zoom-cap' }, (shot.label || shot.target || '')
                + (card ? '　·　由当日记录生成（非现场截图）' : '')
                + (shot.captured_at ? '　·　' + fmt(shot.captured_at) : '')
                + '　·　点击任意处关闭'))
          : null)
    }
    const ShotStrip = ({ eng, shots, total, title }) => {
      const list = shots || []
      if (list.length === 0) return null
      return h('div', { className: 'rt-shots' },
        h('div', { className: 'rt-shots-head' },
          h('b', null, title || '证据截图'),
          h('span', { className: 'rt-shots-n' }, '显示 ' + list.length + ' 张'
            + (total && total > list.length ? '（该得分点共 ' + total + ' 张，取代表图）' : ''))),
        h('div', { className: 'rt-shot-row' }, list.map((sh) => h(ShotImage, { key: 'sh' + sh.id, eng: eng, shot: sh }))))
    }
    /** 发现时间在列表里只留「月-日 时:分」：整行宽度紧张，完整时间进悬浮提示 */
    const fmtShort = (s) => {
      const t = String(s || '').replace('T', ' ')
      return t.length >= 16 ? t.slice(5, 16) : (t || '—')
    }
    const provLabel = (p) => (p === 'passive' ? '被动' : p === 'active' ? '主动' : '未知')

    /**
     * 给「可点击但不是 <button>」的元素补上键盘可达性，返回可直接展开进 props 的对象。
     *
     * 为什么需要：面板里大量用 div/span 当按钮（表格行、页签、结论条、C 段条目…），
     * 它们鼠标能点、键盘完全够不着 —— 而这类元素此前有 16 处是各写各的，
     * 写法还不一致（有的只有 role、有的漏了 Space 键）。
     * 统一到一个工厂后，新增可点击元素只要 `...clickable(fn, { label })` 就有完整语义。
     *
     * 注意：**不要**用它包真正的 `<button>`（原生按钮自带全部语义）。
     * @param onActivate - 激活回调（鼠标点击 / Enter / Space 都走它）。
     * @param options - `{ label?, expanded? }`：label 进 aria-label，expanded 进 aria-expanded。
     * @returns props 片段：role / tabIndex / onClick / onKeyDown / aria-*
     */
    const clickable = (onActivate, options = {}) => {
      const props = {
        role: 'button',
        tabIndex: 0,
        onClick: onActivate,
        onKeyDown: (e) => {
          /* Enter 与 Space 是按钮的标准激活键；Space 还要阻止页面滚动 */
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onActivate(e)
          }
        },
      }
      if (options.label !== undefined) props['aria-label'] = String(options.label)
      if (options.expanded !== undefined) props['aria-expanded'] = options.expanded ? 'true' : 'false'
      return props
    }

    /**
     * 复制文本到剪贴板，**返回真实的成功与否**。
     *
     * clipboard API 在非安全上下文（http + 非 localhost）、页面失焦、权限被拒时都会
     * 返回被拒绝的 Promise —— 同步 try/catch 抓不到，于是界面会显示"已复制"而剪贴板是空的。
     * 这里 await 真实结果，并在不可用时退回 execCommand('copy')（老浏览器/非安全上下文仍可用）。
     * @param text - 要复制的文本。
     * @returns Promise<boolean>
     */
    const copyText = async (text) => {
      const value = text === undefined || text === null ? '' : String(text)
      if (value === '') return false
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(value)
          return true
        }
      } catch (e) { /* 落到下面的兜底方案 */ }
      /* 兜底：临时 textarea + execCommand —— 非安全上下文里唯一还能用的办法 */
      try {
        const ta = document.createElement('textarea')
        ta.value = value
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.left = '-9999px'
        document.body.appendChild(ta)
        ta.select()
        const okFlag = document.execCommand('copy')
        document.body.removeChild(ta)
        return okFlag === true
      } catch (e) { return false }
    }

    /**
     * 复制并给出**如实**的界面反馈（成功/失败文案统一）。
     * @param text - 要复制的文本。
     * @param label - 成功时提示里显示的名字。
     * @param onResult - 可选回调：`(ok, message) => void`；不传时返回 Promise<boolean>。
     */
    const copyWithFeedback = async (text, label, onResult) => {
      const okFlag = await copyText(text)
      const message = okFlag ? '已复制：' + label : '复制失败（浏览器未授权剪贴板）—— 请手动选中文本复制'
      if (typeof onResult === 'function') onResult(okFlag, message)
      return okFlag
    }

    function ProvTag(props) {
      if (!props.p) return h('span', { className: 'rt-tag' }, '未知')
      return h('span', { className: 'rt-tag rt-tag-' + props.p }, provLabel(props.p))
    }

    const TEST_LABEL = { untested: '未测试', testing: '测试中', tested: '已测试', blocked: '被封禁', abandoned: '已放弃', no_surface: '无攻击面' }
    const PRI_LABEL = { high: '高', medium: '中', low: '低' }

    /** 资产易打性徽章。 */
    function PriTag(props) {
      if (!props.p) return h('span', { className: 'rt-tag' }, '未评')
      return h('span', { className: 'rt-pri rt-pri-' + props.p, title: props.title || '' }, PRI_LABEL[props.p] || props.p)
    }

    /** 资产测试状态徽章。 */
    function TestTag(props) {
      const st = props.s || 'untested'
      return h('span', { className: 'rt-test rt-test-' + st }, TEST_LABEL[st] || st)
    }


    /* 敏感资产情报：只读、按靶标隔离，不读取/展示明文 secret。 */
    // Share only aggregate review counts. No record IDs, locations or credentials.
    function buildSensitiveRemediationSummary(summary, capturedAt) {
      const fields = ['total', 'unreviewed', 'reviewing', 'confirmed', 'falsePositive', 'resolved']
      if (!summary || fields.some((k) => !Number.isSafeInteger(summary[k]) || summary[k] < 0)) return null
      const { total, unreviewed, reviewing, confirmed, falsePositive, resolved } = summary
      if (unreviewed + reviewing + confirmed + falsePositive + resolved !== total) return null
      if (typeof capturedAt !== 'string') return null
      const time = new Date(capturedAt)
      if (!Number.isFinite(time.getTime()) || time.toISOString() !== capturedAt) return null
      return {
        schema: 'purge.remediation-summary.v1', capturedAt,
        counts: { total, pending: unreviewed, reviewing, confirmed, falsePositive, resolved },
      }
    }

    function SensitiveIntelTab(props) {
      const eng = props.engagement
      const masked = !!useTemporaryPrivacy()?.maskAssetResults
      const [category, setCategory] = React.useState('all')
      const [draft, setDraft] = React.useState('')
      const [query, setQuery] = React.useState('')
      const [page, setPage] = React.useState(0)
      const [reviewStatus, setReviewStatus] = React.useState('all')
      const [savingId, setSavingId] = React.useState(null)
      const [notice, setNotice] = React.useState('')
      const [refresh, setRefresh] = React.useState(0)
      const [state, setState] = React.useState({ loading: true, error: '', data: null })
      const limit = 40
      React.useEffect(() => {
        setCategory('all')
        setDraft('')
        setQuery('')
        setReviewStatus('all')
        setNotice('')
        setPage(0)
      }, [eng])
      React.useEffect(() => {
        let live = true
        if (!eng || masked) {
          setState({ loading: false, error: masked ? '临时资产展示保护已开启' : '请先选择靶标', data: null })
          return undefined
        }
        setState({ loading: true, error: '', data: null })
        api({ op: 'sensitiveIntel', engagement: eng, category, status: reviewStatus, query, offset: page * limit, limit })
          .then((r) => {
            if (!live) return
            if (!r || !r.ok || r.engagement !== eng) {
              setState({ loading: false, error: (r && r.error) || '无法读取当前靶标的敏感资产统计', data: null })
              return
            }
            setState({ loading: false, error: '', data: r, capturedAt: new Date().toISOString() })
          }, (e) => {
            if (live) setState({ loading: false, error: String((e && e.message) || e), data: null })
          })
        return () => { live = false }
      }, [eng, masked, category, reviewStatus, query, page, refresh, props.refreshKey])
      const result = !masked && state.data?.engagement === eng ? state.data : null
      const summary = result?.summary || {}
      const shareSummary = buildSensitiveRemediationSummary(result?.summary, state.capturedAt)
      const changeCategory = (id) => { setCategory(id); setPage(0) }
      const applyQuery = () => { setQuery(draft.trim()); setPage(0) }
      const reviewOptions = [
        ['pending', '待研判'], ['reviewing', '研判中'], ['confirmed', '人工确认'],
        ['false_positive', '误报'], ['resolved', '已处置'],
      ]
      const saveSensitiveReview = (item, status) => {
        if (savingId !== null || !eng || masked || !result) return
        setNotice('')
        setSavingId(item.id)
        api({ op: 'sensitiveIntelReview', engagement: eng, credential_id: item.id, status }).then((r) => {
          if (!r?.ok || r.engagement !== eng || r.review?.credential_id !== item.id) {
            setNotice((r && r.error) || '复核状态保存失败')
          } else {
            setRefresh((n) => n + 1)
          }
        }, (e) => setNotice(String((e && e.message) || e))).finally(() => setSavingId(null))
      }
      const exportReviewSummary = () => {
        if (!shareSummary || masked) return
        const url = URL.createObjectURL(new Blob([JSON.stringify(shareSummary, null, 2)], { type: 'application/json' }))
        const link = document.createElement('a')
        link.href = url
        link.download = 'purge-remediation-summary.json'
        document.body.appendChild(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      const exportPageCsv = () => {
        if (!result?.items?.length) return
        // Export only server-redacted records on this page. Neutralize spreadsheet formulas.
        const cell = (value) => {
          const raw = String(value ?? '')
          const safe = /^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(raw) ? "'" + raw : raw
          return '"' + safe.replace(/"/g, '""') + '"'
        }
        const columns = ['ID', '资产ID', '主机', '账号(脱敏)', '类型', '高权限标记', '复核状态', '发现时间', '证据引用存在']
        const data = result.items.map((item) => [
          item.id, item.asset_id ?? '', item.host, item.username, item.secret_type,
          item.high_privilege ? '是' : '否', item.review_status, item.found_at || '',
          item.has_evidence_ref ? '是' : '否',
        ])
        const csv = '\uFEFF' + [columns, ...data].map((line) => line.map(cell).join(',')).join('\r\n')
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
        const link = document.createElement('a')
        link.href = url
        link.download = 'purge-sensitive-intel-redacted-page-' + (page + 1) + '.csv'
        document.body.appendChild(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      const stat = (title, value, explanation) => h('div', {
        className: 'rt-card',
        style: { margin: 0, flex: '1 1 155px', minWidth: 142 },
      },
        h('div', { className: 'rt-foot' }, title),
        h('div', { style: { fontSize: 25, fontWeight: 700, margin: '5px 0' } }, result ? String(value ?? 0) : '—'),
        h('div', { className: 'rt-foot', style: { fontSize: 11 } }, explanation))
      return h('div', { className: 'rt-pane', style: { overflow: 'auto' } },
        h('div', { className: 'rt-card' },
          h('div', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 } },
            h('h3', { style: { margin: 0 } }, '敏感资产情报'),
            h('div', { className: 'rt-spacer' }),
            h('button', { type: 'button', className: 'rt-btn', onClick: props.onBack }, '返回资产列表'),
            h('button', { type: 'button', className: 'rt-btn', disabled: masked, onClick: () => setRefresh((n) => n + 1) }, '刷新'),
            h('button', { type: 'button', className: 'rt-btn', disabled: !shareSummary,
              onClick: exportReviewSummary }, '导出整改摘要（ARTEX）')),
          h('p', { className: 'rt-foot' }, '仅查询当前靶标已有凭据记录，默认不传输明文、密钥原值、证据文件路径或原始请求。不是自动扫描或实时泄露监控。'),
          h('p', { className: 'rt-foot' }, 'ARTEX 摘要仅含本靶标的复核状态计数与读取时间，不含靶标名称、账号、记录明细；手动导入整改工作台，不会联网或写入 ARTEX 发现。')),
        state.error ? h('div', { className: 'rt-err', role: 'alert' }, state.error) : null,
        state.loading ? h('div', { className: 'rt-foot', role: 'status' }, '读取统计中…') : null,
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 } },
          stat('敏感记录', summary.total, '当前靶标凭据表'),
          stat('高权限标记', summary.highPrivilege, '按权限字段判断，不代表高危漏洞'),
          stat('待研判', summary.unreviewed, '还未进行人工复核'),
          stat('研判中', summary.reviewing, '人工正在核查的记录'),
          stat('人工确认', summary.confirmed, '仅确认记录，不代表凭据可用'),
          stat('近 24 小时新增', summary.recent24h, '仅统计有效时间戳'),
          stat('证据引用', summary.evidenceRefs, '存在引用，不等于已核实'),
          stat('关联资产', summary.relatedAssets, '非空资产 ID 去重'),
          stat('已处置', summary.resolved, '已人工标记处置')),
        h('div', { className: 'rt-card' },
          h('h4', null, '按凭据类型归类'),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 8 } },
            h('button', { type: 'button', className: 'rt-btn' + (category === 'all' ? ' rt-btn-primary' : ''),
              onClick: () => changeCategory('all') }, '全部 · ' + (summary.total ?? 0)),
            (result?.categories || []).map((entry) =>
              h('button', { type: 'button', key: entry.id,
                className: 'rt-btn' + (category === entry.id ? ' rt-btn-primary' : ''),
                onClick: () => changeCategory(entry.id),
                title: entry.highPrivilege + ' 条带高权限标记' },
                entry.label + ' · ' + entry.total))),
          h('p', { className: 'rt-foot' }, '严格按保存的 secret_type 分类；模糊或通用密码类型归入“未分类”，不会猜测其用途。')),
        h('div', { className: 'rt-card' },
          h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } },
            h('h4', { style: { margin: '0 8px 0 0' } }, '记录列表'),
            h('input', { className: 'rt-input', style: { flex: '1 1 190px' }, value: draft,
              placeholder: '搜索主机 / 账号 / 凭据类型',
              onChange: (e) => setDraft(e.target.value),
              onKeyDown: (e) => { if (e.key === 'Enter') applyQuery() } }),
            h('button', { type: 'button', className: 'rt-btn', onClick: applyQuery }, '搜索'),
            h('select', { className: 'rt-input', value: reviewStatus, title: '人工复核状态',
              onChange: (e) => { setReviewStatus(e.target.value); setPage(0) } },
              h('option', { value: 'all' }, '全部状态'),
              reviewOptions.map(([id, label]) => h('option', { key: id, value: id }, label))),
            h('button', { type: 'button', className: 'rt-btn', disabled: !result?.items?.length,
              onClick: exportPageCsv }, '导出当前页（脱敏 CSV）')),
          notice ? h('div', { role: 'status', className: 'rt-foot' }, notice) : null,
          h('p', { className: 'rt-foot' },
            result ? ('匹配 ' + result.total + ' 条 · 第 ' + (page + 1) + ' 页') : '尚未取得记录'),
          result && !result.items.length ? h('div', { className: 'rt-empty' }, '当前筛选下没有记录') : null,
          (result?.items || []).map((item) =>
            h('div', { key: item.id, className: 'rt-cred' },
              h('div', { className: 'rt-cred-head' },
                h('span', { className: 'rt-cred-host' }, item.host || '未记录主机'),
                h('span', { className: 'rt-tag' }, item.secret_type || '未知类型'),
                item.high_privilege ? h('span', { className: 'rt-tag', title: '仅为权限文字标记，未经独立核实' }, '高权限·待核实') : null,
                item.asset_id != null ? h('button', { type: 'button', className: 'rt-btn',
                  onClick: () => props.onGotoAsset(item.asset_id) }, '查看资产 #' + item.asset_id) : null),
              h('div', { className: 'rt-foot' },
                '账号：' + (item.username || '未记录') + ' · ' +
                (item.has_secret ? '已存凭据值（隐藏）' : '未存凭据值') + ' · ' +
                (item.has_evidence_ref ? '有证据引用' : '无证据引用') + ' · ' +
                (item.found_at || '时间未记录')),
              h('div', { className: 'rt-foot', title: '以下是同一资产上保存的证据数量，并非该凭据的登录验证结果' },
                '同资产 HTTP 证据：' + (item.related_asset_http_evidence || 0) +
                ' · 同资产数据证明：' + (item.related_asset_data_proofs || 0)),
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 } },
                h('span', { className: 'rt-foot' }, '人工复核状态（不执行登录验证）'),
                h('select', { className: 'rt-input', value: item.review_status || 'pending',
                  disabled: savingId !== null,
                  onChange: (e) => saveSensitiveReview(item, e.target.value) },
                  reviewOptions.map(([id, label]) => h('option', { key: id, value: id }, label))),
                item.reviewed_at ? h('span', { className: 'rt-foot' }, '更新：' + item.reviewed_at) : null))),
          result && result.total > limit ? h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 } },
            h('button', { type: 'button', className: 'rt-btn', disabled: page === 0,
              onClick: () => setPage((p) => Math.max(0, p - 1)) }, '上一页'),
            h('button', { type: 'button', className: 'rt-btn', disabled: (page + 1) * limit >= result.total,
              onClick: () => setPage((p) => p + 1) }, '下一页')) : null))
    }

    /* ---------------------------------------------------------- 资产测绘 */
    function AssetsTab(props) {
      const eng = props.engagement
      const snapshot = props.snapshot
      const refreshKey = props.refreshKey || 0
      const onRefresh = props.onRefresh
      const [view, setView] = React.useState('list')
      const [showSegments, setShowSegments] = React.useState(true)
      const [focusAssetId, setFocusAssetId] = React.useState(props.focusAssetId || null)
      React.useEffect(() => { setFocusAssetId(props.focusAssetId || null) }, [eng, props.focusAssetId])
      const [cidr, setCidr] = React.useState(null)
      const [q, setQ] = React.useState('')
      const [qApplied, setQApplied] = React.useState('')
      const [service, setService] = React.useState('')
      const [port, setPort] = React.useState('')
      const [prov, setProv] = React.useState('')
      const [testStatus, setTestStatus] = React.useState('')
      const [priority, setPriority] = React.useState('')
      const [scope, setScope] = React.useState('')
      const [assetState, setAssetState] = React.useState('')
      const [sort, setSort] = React.useState('priority')
      const [showAll, setShowAll] = React.useState(null)
      const [state, setState] = React.useState({ loading: false, error: null, total: 0, items: [] })
      const [page, setPage] = React.useState(0)
      const pageSize = 100
      const [freshnessPage, setFreshnessPage] = React.useState(0)
      const freshnessPageSize = 100
      const [freshnessFilter, setFreshnessFilter] = React.useState('')
      const [freshnessSourceFilter, setFreshnessSourceFilter] = React.useState('')
      const [freshnessVerificationFilter, setFreshnessVerificationFilter] = React.useState('')
      const [freshnessState, setFreshnessState] = React.useState({
        loading: false, error: null, total: 0, items: [], summary: null,
      })
      React.useEffect(() => { setFreshnessPage(0) }, [eng])
      React.useEffect(() => {
        if (!eng) {
          setFreshnessState({ loading: false, error: null, total: 0, items: [], summary: null })
          return undefined
        }
        let live = true
        setFreshnessState({ loading: true, error: null, total: 0, items: [], summary: null })
        api({
          op: 'assetFreshness', engagement: eng,
          freshness: freshnessFilter || undefined,
          source: freshnessSourceFilter || undefined,
          verification_status: freshnessVerificationFilter || undefined,
          limit: freshnessPageSize, offset: freshnessPage * freshnessPageSize,
        }).then((r) => {
          if (!live) return
          if (!r || r.ok === false) {
            setFreshnessState({ loading: false, error: (r && r.error) || '新鲜度查询失败', total: 0, items: [], summary: null })
            return
          }
          setFreshnessState({
            loading: false, error: null, total: Number(r.total) || 0,
            items: Array.isArray(r.items) ? r.items : [],
            summary: r.summary || null,
          })
        }, (e) => {
          if (live) setFreshnessState({
            loading: false, error: String((e && e.message) || e), total: 0, items: [], summary: null,
          })
        })
        return () => { live = false }
      }, [eng, refreshKey, freshnessPage, freshnessFilter, freshnessSourceFilter, freshnessVerificationFilter])
      const [qualityState, setQualityState] = React.useState({ loading: false, error: null, report: null })
      React.useEffect(() => {
        if (!eng || view !== 'quality') return undefined
        let live = true
        setQualityState({ loading: true, error: null, report: null })
        api({ op: 'dataQuality', engagement: eng }).then((r) => {
          if (!live) return
          if (!r || r.ok === false) {
            setQualityState({ loading: false, error: (r && r.error) || '数据质量检查失败', report: null })
            return
          }
          setQualityState({ loading: false, error: null, report: r })
        }, (e) => {
          if (live) setQualityState({ loading: false, error: String((e && e.message) || e), report: null })
        })
        return () => { live = false }
      }, [eng, view, refreshKey])
      const [graphState, setGraphState] = React.useState({ loading: false, error: null, nodes: [], edges: [] })
      React.useEffect(() => {
        if (!eng || view !== 'graph') return undefined
        if (!cidr) {
          setGraphState({ loading: false, error: null, nodes: [], edges: [] })
          return undefined
        }
        let live = true
        setGraphState({ loading: true, error: null, nodes: [], edges: [] })
        api({ op: 'graph', engagement: eng, cidr, maxNodes: 300 }).then((r) => {
          if (!live) return
          if (!r || r.ok === false) {
            setGraphState({ loading: false, error: (r && r.error) || '关系图谱加载失败', nodes: [], edges: [] })
            return
          }
          setGraphState({
            loading: false, error: null,
            nodes: Array.isArray(r.nodes) ? r.nodes : [],
            edges: Array.isArray(r.edges) ? r.edges : [],
          })
        }, (e) => {
          if (live) setGraphState({ loading: false, error: String((e && e.message) || e), nodes: [], edges: [] })
        })
        return () => { live = false }
      }, [eng, view, cidr, refreshKey])
      const freshnessPane = h('div', { className: 'rt-table' },
        h('div', { className: 'rt-toolbar' },
          h('select', { className: 'rt-input', value: freshnessFilter, onChange: (e) => { setFreshnessFilter(e.target.value); setFreshnessPage(0) } },
            h('option', { value: '' }, '全部新鲜度'),
            h('option', { value: 'fresh' }, '新鲜（≤7 天）'),
            h('option', { value: 'aging' }, '临近过期（8–30 天）'),
            h('option', { value: 'stale' }, '已过期（>30 天）'),
            h('option', { value: 'unknown' }, '时间未知')),
          h('select', { className: 'rt-input', value: freshnessSourceFilter, onChange: (e) => { setFreshnessSourceFilter(e.target.value); setFreshnessPage(0) } },
            h('option', { value: '' }, '全部来源'),
            h('option', { value: 'active' }, '主动发现'),
            h('option', { value: 'passive' }, '被动发现'),
            h('option', { value: 'mixed' }, '混合来源'),
            h('option', { value: 'unknown' }, '来源未知')),
          h('select', { className: 'rt-input', value: freshnessVerificationFilter, onChange: (e) => { setFreshnessVerificationFilter(e.target.value); setFreshnessPage(0) } },
            h('option', { value: '' }, '全部测试状态'),
            h('option', { value: 'untested' }, '未测试'),
            h('option', { value: 'testing' }, '测试中'),
            h('option', { value: 'tested' }, '已测试'),
            h('option', { value: 'blocked' }, '被封禁'),
            h('option', { value: 'abandoned' }, '已放弃'),
            h('option', { value: 'no_surface' }, '无攻击面'),
            h('option', { value: 'unknown' }, '状态未知'))),
        h('div', { className: 'rt-row head', style: { gridTemplateColumns: '1.35fr 1.15fr 105px 85px 105px' } },
          h('span', null, '资产'), h('span', null, '最近观察'), h('span', null, '新鲜度'),
          h('span', null, '来源'), h('span', null, '测试状态')),
        freshnessState.error ? h('div', { className: 'rt-err' }, freshnessState.error) : null,
        freshnessState.loading && !freshnessState.items.length
          ? h('div', { className: 'rt-empty' }, '正在读取本地观察记录…') : null,
        freshnessState.items.map((it) => {
          const freshnessLabel = it.freshness === 'fresh' ? '新鲜'
            : it.freshness === 'aging' ? '临近过期'
              : it.freshness === 'stale' ? '已过期' : '未知'
          const freshnessClass = it.freshness === 'fresh' ? 'rt-tag-live'
            : it.freshness === 'aging' ? 'rt-tag-active'
              : it.freshness === 'stale' ? 'rt-tag-warn' : ''
          const sourceLabel = it.source === 'active' ? '主动'
            : it.source === 'passive' ? '被动'
              : it.source === 'mixed' ? '混合' : '未知'
          const sourceClass = it.source === 'active' ? 'rt-tag-active'
            : it.source === 'passive' ? 'rt-tag-passive' : ''
          const ageLabel = it.age_days === null || it.age_days === undefined
            ? '时间未知' : (it.age_days === 0 ? '今天' : it.age_days + ' 天前')
          const observed = it.timestamp_anomaly ? '时间异常' : fmt(it.last_observed_at)
          const verification = it.verification_status || 'unknown'
          const verificationLabels = {
            tested: '已测试', testing: '测试中', untested: '未测试',
            blocked: '被封禁', abandoned: '已放弃', no_surface: '无攻击面', unknown: '未知',
          }
          return h('div', Object.assign({
            key: 'fresh-' + it.id, className: 'rt-row',
            style: { gridTemplateColumns: '1.35fr 1.15fr 105px 85px 105px', cursor: 'pointer' },
            title: '打开本地资产详情；此处仅展示已保存的观察记录',
          }, clickable(() => { setView('list'); setFocusAssetId(it.id) }, { label: '查看资产 ' + it.ip })),
            h('span', { style: { minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 } },
              h('span', { className: 'rt-mono' }, it.ip || '—'),
              h('span', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)', overflow: 'hidden', textOverflow: 'ellipsis' } },
                it.primary_name || '无主机名')),
            h('span', { title: it.timestamp_anomaly || it.last_observed_at || '没有可用观察时间' },
              observed, h('span', { style: { display: 'block', fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)' } }, ageLabel)),
            h('span', null, h('span', { className: 'rt-tag ' + freshnessClass }, freshnessLabel)),
            h('span', null, h('span', { className: 'rt-tag ' + sourceClass }, sourceLabel)),
            h('span', null, verification === 'unknown'
              ? h('span', { className: 'rt-tag' }, verificationLabels[verification])
              : h(TestTag, { s: verification })))
        }),
        !freshnessState.loading && !freshnessState.error && !freshnessState.items.length
          ? h('div', { className: 'rt-empty' }, '当前靶标没有可展示的资产观察记录') : null)
      const qualityReport = qualityState.report
      const qualityLabels = {
        missingEvidence: '候选漏洞缺少证据',
        confirmedMissingEvidence: '已确认/利用漏洞缺少证据',
        emptyHttpEvidence: 'HTTP 请求与响应均为空',
        unlinkedHttpEvidence: '未关联漏洞的 HTTP 证据',
        confirmedWithoutHttpEvidence: '已确认漏洞缺少 HTTP 证据',
        orphanVulnerabilityAssets: '漏洞关联资产不存在',
        orphanHttpVulnerabilities: 'HTTP 证据关联漏洞不存在',
        orphanHttpAssets: 'HTTP 证据关联资产不存在',
        orphanScreenshotVulnerabilities: '截图关联漏洞不存在',
        orphanScreenshotAssets: '截图关联资产不存在',
        duplicateServiceGroups: '重复服务组',
        duplicateServiceRows: '重复服务多余记录',
        duplicateFingerprintGroups: '重复指纹组',
        duplicateFingerprintRows: '重复指纹多余记录',
        orphanPorts: '孤儿端口',
        orphanServices: '孤儿服务',
        orphanFingerprints: '孤儿指纹',
        orphanAssetNames: '孤儿域名',
      }
      const qualityPreview = qualityReport && qualityReport.preview || {}
      const duplicateServices = Array.isArray(qualityPreview.duplicateServices) ? qualityPreview.duplicateServices : []
      const duplicateFingerprints = Array.isArray(qualityPreview.duplicateFingerprints) ? qualityPreview.duplicateFingerprints : []
      const orphanRecords = qualityPreview.orphanRecords || {}
      const qualityPane = h('div', { className: 'rt-pane', style: { flex: 1, minHeight: 0 } },
        qualityState.error ? h('div', { className: 'rt-err' }, qualityState.error) : null,
        qualityState.loading && !qualityReport ? h('div', { className: 'rt-empty' }, '正在进行本地只读审计…') : null,
        qualityReport && qualityReport.available === false
          ? h('div', { className: 'rt-empty' }, '当前靶标没有可读取的资产库') : null,
        qualityReport && qualityReport.available !== false ? h('div', null,
          h('div', { className: 'rt-card' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('h4', null, '本地数据质量审计'),
              h('span', { className: 'rt-tag ' + (qualityReport.status === 'attention' ? 'rt-tag-warn' : 'rt-tag-live') },
                qualityReport.status === 'attention' ? '需要人工核对' : '未发现元数据问题')),
            h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.6 } },
              '只读检查已保存的元数据、证据完整性和关联关系；不验证漏洞真实性，不合并、不删除、不修复记录。'),
            h('div', { className: 'rt-concl', style: { margin: '8px -10px -10px', borderBottom: 0 } },
              h('span', { className: 'rt-concl-i' }, h('b', null, String((qualityReport.totals && qualityReport.totals.assets) || 0)), h('span', null, '资产')),
              h('span', { className: 'rt-concl-i' }, h('b', null, String((qualityReport.totals && qualityReport.totals.vulnerabilities) || 0)), h('span', null, '漏洞')),
              h('span', { className: 'rt-concl-i' }, h('b', null, String((qualityReport.totals && qualityReport.totals.httpEvidence) || 0)), h('span', null, 'HTTP 证据')),
              h('span', { className: 'rt-concl-i' }, h('b', null, String((qualityReport.totals && qualityReport.totals.screenshots) || 0)), h('span', null, '截图')))),
          h('div', { className: 'rt-card' },
            h('h4', null, '问题计数'),
            (qualityReport.issues || []).length
              ? qualityReport.issues.map((issue) => h('div', { key: issue.code, className: 'rt-kv' },
                  h('b', null, qualityLabels[issue.code] || issue.code),
                  h('span', { className: 'rt-mono' }, String(issue.count))))
              : h('div', { className: 'rt-empty' }, '没有检测到元数据缺件或孤儿关联。')),
          h('div', { className: 'rt-card' },
            h('h4', null, '重复服务预览（最多 20 组）'),
            duplicateServices.length ? duplicateServices.map((item) => h('div', {
              key: 'service-' + item.canonical_candidate_id, className: 'rt-kv',
              style: { alignItems: 'flex-start', padding: '5px 0', borderBottom: '1px solid var(--dsw-alias-border-l1)' },
            },
              h('b', { style: { minWidth: 110 } }, [item.name, item.product, item.version].filter(Boolean).join(' ') || '未命名服务'),
              h('span', null,
                '端口记录 #' + item.port_id + ' · ' + item.record_count + ' 条（多余 ' + item.excess_rows + '）'
                + ' · 候选记录 #' + item.canonical_candidate_id
                + ' · 来源 ' + (item.provenance || '未知') + ' / ' + (item.tool || '未知工具')))
            ) : h('div', { className: 'rt-empty' }, '没有重复服务组。')),
          h('div', { className: 'rt-card' },
            h('h4', null, '重复指纹预览（最多 20 组）'),
            duplicateFingerprints.length ? duplicateFingerprints.map((item) => h('div', {
              key: 'fingerprint-' + item.canonical_candidate_id, className: 'rt-kv',
              style: { alignItems: 'flex-start', padding: '5px 0', borderBottom: '1px solid var(--dsw-alias-border-l1)' },
            },
              h('b', { style: { minWidth: 110 } }, [item.vendor, item.product, item.version].filter(Boolean).join(' ') || item.category || '未分类指纹'),
              h('span', null,
                '资产 #' + item.asset_id + (item.port_id == null ? '' : ' · 端口 #' + item.port_id)
                + ' · ' + item.record_count + ' 条（多余 ' + item.excess_rows + '）'
                + ' · 候选记录 #' + item.canonical_candidate_id
                + ' · 最高置信度 ' + (item.strongest_confidence ?? '未知')))
            ) : h('div', { className: 'rt-empty' }, '没有重复指纹组。')),
          h('div', { className: 'rt-card' },
            h('h4', null, '孤儿关联预览（每类最多 20 条）'),
            ...[
              ['端口', orphanRecords.ports || [], (item) => '#' + item.id + ' · 资产 #' + item.asset_id + ' · ' + item.port + '/' + item.proto],
              ['服务', orphanRecords.services || [], (item) => '#' + item.id + ' · 端口 #' + item.port_id + ' · ' + [item.name, item.product, item.version].filter(Boolean).join(' ')],
              ['指纹', orphanRecords.fingerprints || [], (item) => '#' + item.id + ' · 资产 #' + item.asset_id + ' · 端口 ' + (item.port_id ?? '—') + ' · ' + [item.vendor, item.product, item.version].filter(Boolean).join(' ')],
              ['域名', orphanRecords.assetNames || [], (item) => '#' + item.id + ' · 资产 #' + item.asset_id + ' · ' + item.name + ' (' + item.kind + ')'],
            ].map(([label, items, describe]) => h('div', { key: label, style: { marginTop: 8 } },
              h('div', { style: { fontWeight: 600, marginBottom: 4 } }, label + ' · ' + items.length),
              items.length ? items.map((item) => h('div', { key: label + '-' + item.id, className: 'rt-kv' },
                h('span', { className: 'rt-mono', style: { fontSize: 11 } }, describe(item)))
              ) : h('div', { className: 'rt-foot' }, '无')))),
          h('div', { className: 'rt-note' },
            '安全边界：所有预览均为有限元数据样本，不包含原始指纹证据、凭据、HTTP 请求/响应或截图内容。当前版本只报告问题，不提供自动清理。')
        ) : null)
      const graphNodeMap = new Map(graphState.nodes.map((node) => [node.id, node]))
      const graphRelationLabels = {
        contains: '包含', resolves: '解析到', exposes: '开放', identified_as: '识别为',
        fingerprinted_as: '指纹识别', shares_cert: '共享证书',
      }
      const graphAssets = graphState.nodes.filter((node) => node.kind === 'asset')
      const graphCards = graphAssets.map((asset) => {
        const aliases = graphState.edges
          .filter((edge) => edge.target === asset.id && edge.relation === 'resolves')
          .map((edge) => graphNodeMap.get(edge.source)).filter(Boolean)
        const ports = graphState.edges
          .filter((edge) => edge.source === asset.id && edge.relation === 'exposes')
          .map((edge) => graphNodeMap.get(edge.target)).filter(Boolean)
        return h('div', { key: asset.id, className: 'rt-card' },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('h4', null, asset.label),
            h('span', { className: 'rt-tag' }, asset.meta && asset.meta.segment || '未知网段'),
            h('span', { className: 'rt-tag' }, asset.meta && asset.meta.scope === 'internal' ? '内网' : '外网'),
            h('button', { className: 'rt-btn', type: 'button',
              onClick: () => { setView('list'); setFocusAssetId(Number(String(asset.id).slice(6))) } }, '查看详情')),
          h('div', { className: 'rt-kv' },
            h('b', null, '域名别名'),
            h('span', null, aliases.length ? aliases.map((node) => node.label).join(' · ') : '—')),
          ports.length ? ports.map((portNode) => {
            const services = graphState.edges
              .filter((edge) => edge.source === portNode.id && edge.relation === 'identified_as')
              .map((edge) => graphNodeMap.get(edge.target)).filter(Boolean)
            const fingerprints = graphState.edges
              .filter((edge) => edge.source === portNode.id && edge.relation === 'fingerprinted_as')
              .map((edge) => graphNodeMap.get(edge.target)).filter(Boolean)
            return h('div', {
              key: portNode.id,
              style: { padding: '7px 0 3px', borderTop: '1px solid var(--dsw-alias-border-l1)' },
            },
              h('div', { className: 'rt-kv' },
                h('b', null, '开放端口'),
                h('span', { className: 'rt-mono' }, portNode.label)),
              h('div', { className: 'rt-kv' },
                h('b', null, '服务'),
                h('span', null, services.length ? services.map((node) => node.label).join(' · ') : '—')),
              h('div', { className: 'rt-kv' },
                h('b', null, '产品指纹'),
                h('span', null, fingerprints.length
                  ? fingerprints.map((node) => node.label + (node.meta && node.meta.confidence != null
                    ? '（置信度 ' + Math.round(node.meta.confidence * 100) + '%）' : '')).join(' · ')
                  : '—')))
          }) : h('div', { className: 'rt-foot', style: { marginTop: 6 } }, '没有已记录的开放端口'),
          h('div', { className: 'rt-foot', style: { marginTop: 6 } },
            '最近观察：' + fmt(asset.meta && asset.meta.last_seen) + ' · 资产状态：' + (asset.meta && asset.meta.state || '未知')))
      })
      const graphStructuralRelations = new Set(['contains', 'resolves', 'exposes', 'identified_as', 'fingerprinted_as'])
      const graphExtraEdges = graphState.edges.filter((edge) => !graphStructuralRelations.has(edge.relation))
      const graphPane = h('div', { className: 'rt-pane', style: { flex: 1, minHeight: 0 } },
        !cidr ? h('div', { className: 'rt-note' }, '请先从左侧选择一个 C 段，再打开关系图谱。图谱只读取本地已保存记录，不会发起扫描或网络请求。') : null,
        graphState.loading ? h('div', { className: 'rt-empty' }, '正在读取本地关系…') : null,
        graphState.error ? h('div', { className: 'rt-err' }, graphState.error) : null,
        !graphState.loading && !graphState.error && cidr && graphState.nodes.length
          ? h('div', null,
            h('div', { className: 'rt-card' },
              h('h4', null, '资产关系图谱 · ' + cidr),
              h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)' } },
                graphState.nodes.length + ' 个节点 · ' + graphState.edges.length + ' 条关系 · 仅展示已保存元数据')),
            graphCards,
            graphExtraEdges.length ? h('div', { className: 'rt-card' },
              h('h4', null, '其他已记录关系'),
              graphExtraEdges.map((edge, index) => {
                const from = graphNodeMap.get(edge.source)
                const to = graphNodeMap.get(edge.target)
                return h('div', { key: 'edge-' + index, className: 'rt-kv' },
                  h('span', null, (from && from.label) || edge.source),
                  h('b', null, graphRelationLabels[edge.relation] || edge.relation),
                  h('span', null, (to && to.label) || edge.target),
                  edge.confidence != null ? h('span', { className: 'rt-tag' }, Math.round(edge.confidence * 100) + '%') : null)
              })) : null)
          : null,
        !graphState.loading && !graphState.error && cidr && !graphState.nodes.length
          ? h('div', { className: 'rt-empty' }, '该 C 段没有可展示的资产关系。') : null)
      React.useEffect(() => { setPage(0); setOpenId(null); setDetail(null) },
        [eng, cidr, qApplied, service, port, prov, testStatus, priority, scope, assetState, sort])
      const [domains, setDomains] = React.useState(null)
      const [web, setWeb] = React.useState(null)
      const [openId, setOpenId] = React.useState(null)
      const [detail, setDetail] = React.useState(null)
      React.useEffect(() => {
        if (!eng || !focusAssetId) return
        setView('list')
        setOpenId(focusAssetId)
        setDetail(null)
      }, [eng, focusAssetId])
      React.useEffect(() => {
        if (!eng || openId === null || view !== 'list') return undefined
        let current = true
        setDetail(null)
        api({ op: 'asset', engagement: eng, id: openId }).then((result) => {
          if (!current) return
          setDetail({
            engagement: eng, id: openId, asset: result?.ok ? result.asset : null,
            error: result?.ok && result.asset ? '' : result?.error || '资产详情读取失败',
          })
        }, () => {
          if (current) setDetail({ engagement: eng, id: openId, error: '资产详情读取失败' })
        })
        return () => { current = false }
      }, [eng, openId, view, refreshKey])
      /* 左侧「外网 C 段 / 内网 C 段」两组各自折叠，状态按靶标记住 */
      const sideCollapse = useCollapse('assets-side:' + eng)
      const seq = React.useRef(0)
      const onData = props.onData

      React.useEffect(() => {
        if (!eng) return
        const my = ++seq.current
        setState((s) => Object.assign({}, s, { loading: true, error: null }))
        api({
          op: 'assets', engagement: eng, cidr: cidr || undefined, q: qApplied || undefined,
          asset_id: focusAssetId || undefined,
          service: service || undefined, port: port || undefined,
          provenance: prov || undefined, test_status: testStatus || undefined,
          priority: priority || undefined, scope: scope || undefined,
          state: assetState || undefined, sort: sort, limit: pageSize, offset: page * pageSize,
        }).then((r) => {
          if (my !== seq.current) return
          if (!r || r.ok === false) {
            setState({ loading: false, error: (r && r.error) || '查询失败', total: 0, items: [] })
            return
          }
          setState({ loading: false, error: null, total: r.total, items: r.items || [] })
          /* C 段/统计可能因本轮采集新增：让外层重新拉一次快照，左侧分类立即更新 */
          if (onData) onData()
        }, (e) => {
          if (my === seq.current) setState({ loading: false, error: String((e && e.message) || e), total: 0, items: [] })
        })
      }, [eng, cidr, qApplied, service, port, prov, testStatus, priority, scope, assetState, sort, page, refreshKey, focusAssetId])

      React.useEffect(() => {
        if (!eng || view !== 'domain') return
        setDomains(null)
        api({ op: 'domains', engagement: eng, cidr: cidr || undefined })
          .then((r) => setDomains((r && r.items) || []), () => setDomains([]))
      }, [eng, view, cidr, refreshKey])

      React.useEffect(() => {
        if (!eng || view !== 'web') return
        setWeb(null)
        api({ op: 'web', engagement: eng, cidr: cidr || undefined })
          .then((r) => setWeb((r && r.items) || []), () => setWeb([]))
      }, [eng, view, cidr, refreshKey])


      const toggleRow = (id) => {
        setOpenId(openId === id ? null : id)
        setDetail(null)
      }

      const segs = (snapshot && snapshot.segments) || []

      const sideChildren = []
      sideChildren.push(h('div', Object.assign({
        key: 'all', className: 'rt-seg' + (cidr === null && view !== 'testing' ? ' on' : ''),
      }, clickable(() => { setView('list'); setCidr(null) }, { label: '全部 C 段', expanded: cidr === null && view !== 'testing' })),
        h('div', { className: 'rt-seg-cidr' }, '全部 C 段'),
        h('div', { className: 'rt-seg-meta' }, segs.length + ' 个网段')))
      sideChildren.push(h('div', Object.assign({
        key: 'testing', className: 'rt-seg' + (view === 'testing' ? ' on' : ''),
        title: '正在跑的扫描 / 探测与进度（5 秒自动刷新）',
      }, clickable(() => { setView('testing'); setCidr(null) }, { label: '当前测试', expanded: view === 'testing' })),
        h('div', { className: 'rt-seg-cidr', style: { display: 'flex', alignItems: 'baseline', gap: 5 } },
          h('span', { className: 'rt-scope rt-scope-testing', title: '当前测试（既非内网也非外网）' }, '测'),
          h('span', { style: { flex: 1 } }, '当前测试')),
        h('div', { className: 'rt-seg-meta' }, '正在跑的扫描与探测')))
      /* C 段按内外网分组：先外网（互联网可达，通常是入口）再内网（打进去之后才看得到） */
      const segBlock = (title, list, kind) => {
        /* 外网 / 内网两组各自可折叠（状态按靶标记住），默认展开 */
        const open = sideCollapse.isOpen('scope:' + kind, true)
        const toggle = sideCollapse.toggle('scope:' + kind, true)
        const out = [h('div', {
          key: 'h' + kind, className: 'rt-sidehead rt-sidehead-btn',
          role: 'button', tabIndex: 0, 'aria-expanded': open ? 'true' : 'false',
          title: (open ? '收起本组' : '展开本组') + '（并切回资产列表）',
          onClick: () => { setView('list'); toggle() },
          onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setView('list'); toggle(e) } },
        },
          h('span', { className: 'rt-sec-caret' }, open ? '▾' : '▸'),
          h('span', { className: 'rt-scope rt-scope-' + kind }, kind === 'internal' ? '内网' : '外网'),
          h('span', null, title + ' · ' + list.length + ' 个 C 段'),
          h('span', { className: 'rt-spacer' }),
          h('span', { style: { fontWeight: 400 } }, list.reduce((n, x) => n + (x.assets || 0), 0) + ' 资产'))]
        if (!open) return out
        for (const s of list) {
          /* 一段一行：只给 C 段 + 资产数（端口数不再占位，归属与存活放进悬浮提示） */
          out.push(h('div', Object.assign({
            key: s.cidr, className: 'rt-seg' + (cidr === s.cidr ? ' on' : ''),
            title: (s.org || '未知归属') + ' · 存活 ' + (s.live || 0) + '/' + (s.assets || 0) + ' 台',
          }, clickable(() => { setView('list'); setCidr(s.cidr) },
            { label: '筛选 C 段 ' + s.cidr, expanded: cidr === s.cidr && view !== 'testing' })),
            h('div', { className: 'rt-seg-cidr', style: { display: 'flex', alignItems: 'baseline', gap: 5 } },
              h('span', { className: 'rt-scope rt-scope-' + kind }, kind === 'internal' ? '内' : '外'),
              h('span', { style: { flex: 1 } }, s.cidr),
              h('span', { className: 'rt-seg-meta', style: { margin: 0, whiteSpace: 'nowrap' } },
                s.assets + ' 台'))))
        }
        return out
      }
      const segExternal = segs.filter((x) => x.scope !== 'internal')
      const segInternal = segs.filter((x) => x.scope === 'internal')
      if (segExternal.length) sideChildren.push(...segBlock('外网资产', segExternal, 'external'))
      if (segInternal.length) sideChildren.push(...segBlock('内网资产', segInternal, 'internal'))
      const side = showSegments ? h('aside', { className: 'rt-side', 'aria-label': '网段视图' }, sideChildren) : null

      const filterCount = [service, port, scope, prov, priority, testStatus].filter(Boolean).length
      const toolbar = h('div', { className: 'rt-toolbar' },
        h('input', {
          className: 'rt-input', style: { flex: '1 1 150px' }, placeholder: '搜索 IP / 域名 / 指纹（回车）',
          value: q, onChange: (e) => setQ(e.target.value),
          onKeyDown: (e) => { if (e.key === 'Enter') setQApplied(q) },
        }),
        h('button', { className: 'rt-btn', onClick: () => setQApplied(q) }, '搜索'),
        h('button', {
          type: 'button', className: 'rt-btn', 'aria-expanded': showSegments,
          onClick: () => setShowSegments((visible) => !visible),
        }, showSegments ? '隐藏网段视图' : '网段视图'),
        !showSegments && cidr ? h('span', { className: 'rt-tag' }, cidr) : null,
        h('details', { className: 'rt-asset-filters' },
          h('summary', null, '更多筛选' + (filterCount ? '（' + filterCount + '）' : '')),
          h('div', { className: 'rt-asset-filter-fields' },
            h('input', {
              className: 'rt-input', style: { width: '78px' }, placeholder: '服务', 'aria-label': '按服务筛选',
              value: service, onChange: (e) => setService(e.target.value),
            }),
            h('input', {
              className: 'rt-input', style: { width: '60px' }, placeholder: '端口', 'aria-label': '按端口筛选',
              value: port, onChange: (e) => setPort(e.target.value),
            }),
            h('select', { className: 'rt-input', value: scope, onChange: (e) => setScope(e.target.value) },
              h('option', { value: '' }, '内外网不限'),
              h('option', { value: 'external' }, '仅外网资产'),
              h('option', { value: 'internal' }, '仅内网资产')),
            h('select', { className: 'rt-input', value: prov, onChange: (e) => setProv(e.target.value), title: '按端口来源过滤（列表已不再单列显示，详情里可见）' },
              h('option', { value: '' }, '来源不限'),
              h('option', { value: 'passive' }, '仅被动'),
              h('option', { value: 'active' }, '仅主动')),
            h('select', { className: 'rt-input', value: priority, onChange: (e) => setPriority(e.target.value) },
              h('option', { value: '' }, '易打性不限'),
              h('option', { value: 'high' }, '易打（高）'),
              h('option', { value: 'medium' }, '一般（中）'),
              h('option', { value: 'low' }, '难打（低）')),
            h('select', { className: 'rt-input', value: testStatus, onChange: (e) => setTestStatus(e.target.value) },
              h('option', { value: '' }, '测试状态不限'),
              h('option', { value: 'untested' }, '未测试'),
              h('option', { value: 'testing' }, '测试中'),
              h('option', { value: 'tested' }, '已测试'),
              h('option', { value: 'blocked' }, '被封禁'),
              h('option', { value: 'abandoned' }, '已放弃'),
              h('option', { value: 'no_surface' }, '无攻击面')))),
        h('div', { className: 'rt-spacer' }),
        h('button', { className: 'rt-btn', title: '重新拉取快照与当前视图数据', onClick: () => { if (onRefresh) onRefresh() } }, '刷新'),
        h('button', { className: 'rt-btn' + (view === 'list' ? ' rt-btn-primary' : ''), onClick: () => setView('list') }, '列表'),
        h('button', { className: 'rt-btn' + (view === 'timeline' ? ' rt-btn-primary' : ''), title: '按发现时间看资产（什么时候发现、哪天收了多少）', onClick: () => setView('timeline') }, '发现时间'),
        h('button', { className: 'rt-btn' + (view === 'quality' ? ' rt-btn-primary' : ''), title: '只读检查资产、漏洞、证据与关联记录；不会自动修复', onClick: () => setView('quality') }, '数据质量'),
        h('button', { className: 'rt-btn' + (view === 'freshness' ? ' rt-btn-primary' : ''), title: '按最近一次已保存观察时间查看新鲜度；不代表实时在线', onClick: () => { setFreshnessPage(0); setView('freshness') } }, '新鲜度'),
        h('button', { className: 'rt-btn' + (view === 'domain' ? ' rt-btn-primary' : ''), onClick: () => setView('domain') }, '域名'),
        h('button', { className: 'rt-btn' + (view === 'web' ? ' rt-btn-primary' : ''), onClick: () => setView('web') }, 'Web'),
        h('button', { className: 'rt-btn' + (view === 'graph' ? ' rt-btn-primary' : ''), title: '按所选 C 段查看本地资产、域名、端口、服务与指纹关系', onClick: () => setView('graph') }, '关系图谱'),
        h('button', { className: 'rt-btn' + (view === 'sensitive' ? ' rt-btn-primary' : ''), onClick: () => setView('sensitive') }, '敏感情报'))

      /* ── 结论行：一屏看清家底，数字点一下就是筛选 ───────────────────── */
      const tests = (snapshot && snapshot.tests) || {}
      const snapStats = (snapshot && snapshot.stats) || {}
      const noFilter = !testStatus && !priority && !scope && !prov && !assetState && !cidr
      const conclItem = (key, label, value, active, onClick) => h('span', Object.assign({
        key: key, className: 'rt-concl-i' + (active ? ' on' : ''), title: '点击筛选 / 再点取消',
      }, clickable(onClick, { label: '按「' + label + '」筛选（' + (value || 0) + '）', expanded: active })),
        h('b', null, String(value || 0)), h('span', null, label))
      const toggleTest = (v) => { setTestStatus((cur) => (cur === v ? '' : v)); setAssetState('') }
      const conclusion = h('div', { className: 'rt-concl' },
        conclItem('all', '台资产', snapStats.assets, noFilter, () => {
          setTestStatus(''); setPriority(''); setScope(''); setProv(''); setAssetState(''); setCidr(null)
        }),
        conclItem('live', '存活', snapStats.liveAssets, assetState === 'live', () => { setAssetState((v) => (v === 'live' ? '' : 'live')); setTestStatus('') }),
        conclItem('untested', '待测', tests.untested, testStatus === 'untested', () => toggleTest('untested')),
        conclItem('testing', '测试中', tests.testing, testStatus === 'testing', () => toggleTest('testing')),
        conclItem('tested', '已测', tests.tested, testStatus === 'tested', () => toggleTest('tested')),
        conclItem('giveup', '放弃', (tests.abandoned || 0) + (tests.blocked || 0), testStatus === 'abandoned,blocked', () => toggleTest('abandoned,blocked')),
        h('div', { className: 'rt-spacer' }),
        h('select', {
          className: 'rt-input', value: sort, onChange: (e) => setSort(e.target.value),
          title: '列表排序方式',
        },
          h('option', { value: 'priority' }, '排序：易打性优先'),
          h('option', { value: 'todo' }, '排序：待测优先'),
          h('option', { value: 'discovered' }, '排序：最近发现优先'),
          h('option', { value: 'ports' }, '排序：端口多优先'),
          h('option', { value: 'ip' }, '排序：按 IP')))
      const freshnessCounts = (freshnessState.summary && freshnessState.summary.freshness) || {}
      const sourceCounts = (freshnessState.summary && freshnessState.summary.sources) || {}
      const freshnessChip = (key, label, value) => h('span', Object.assign({
        key: key, className: 'rt-concl-i' + (freshnessFilter === key ? ' on' : ''),
        title: '点击筛选该新鲜度；再次点击清除',
      }, clickable(() => {
        setFreshnessFilter((current) => current === key ? '' : key)
        setFreshnessPage(0)
        setView('freshness')
      }, { label: '按' + label + '筛选资产', expanded: freshnessFilter === key })),
        h('b', null, freshnessState.loading && !freshnessState.summary ? '…' : String(value || 0)),
        h('span', null, label))
      const freshnessStrip = h('div', { className: 'rt-concl', title: '根据本地已保存观察时间计算，不会向目标发起探测' },
        h('span', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', marginRight: 4 } }, '数据新鲜度'),
        freshnessChip('fresh', '新鲜', freshnessCounts.fresh),
        freshnessChip('aging', '临近过期', freshnessCounts.aging),
        freshnessChip('stale', '已过期', freshnessCounts.stale),
        freshnessChip('unknown', '未知', freshnessCounts.unknown),
        h('div', { className: 'rt-spacer' }),
        h('span', { className: 'rt-foot', title: '来源类型与新鲜度、测试状态分开统计' },
          '主动 ' + (sourceCounts.active || 0) + ' · 被动 ' + (sourceCounts.passive || 0)
          + ' · 混合 ' + (sourceCounts.mixed || 0)))

      const head = h('div', { className: 'rt-row head' },
        h('span', null, 'IP'), h('span', null, '易打'), h('span', null, '测试状态'),
        h('span', null, '开放端口 / 服务'), h('span', null, '指纹'))

      const rowNodes = []
      for (const it of state.items) {
        const openPorts = it.ports.filter((p) => p.state === 'open')
        const portText = openPorts.map((p) => p.port + (p.service ? '/' + p.service : '')).join(', ') || '—'
        const fpText = it.fingerprints.map((f) => [f.vendor, f.product, f.version].filter(Boolean).join(' ')).join(' / ') || '—'
        /* 端口最多列 3 个，其余用 +N；主被动来源不再占列，进详情 */
        const shownPorts = openPorts.slice(0, 3).map((p) => p.port + (p.service ? '/' + p.service : '')).join(', ')
        const morePorts = openPorts.length > 3 ? ' +' + (openPorts.length - 3) : ''
        rowNodes.push(h('div', Object.assign({
          key: 'r' + it.id, className: 'rt-row',
        }, clickable(() => toggleRow(it.id), { label: '展开资产 ' + it.ip, expanded: openId === it.id })),
          h('span', { className: 'rt-mono', style: { display: 'flex', alignItems: 'baseline', gap: 4, flexWrap: 'wrap' } },
            h('span', {
              className: 'rt-scope rt-scope-' + (it.scope === 'internal' ? 'internal' : 'external'),
            }, it.scope === 'internal' ? '内' : '外'),
            h('span', {
              title: it.state === 'live' ? '存活' : String(it.state),
              style: {
                width: 7, height: 7, borderRadius: '50%', flex: 'none', marginTop: 4,
                background: it.state === 'live' ? '#10b981' : '#94a3b8',
              },
            }),
            h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, it.ip),
            /* 发现时间挂在 IP 下面一行：IP 列宽度有限，不另开列（列宽一改整表要跟着调） */
            h('span', {
              style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap' },
              title: '发现时间：' + (it.discovered_at ? fmt(it.discovered_at) : '未记录')
                + (it.last_seen ? '\n最近采集：' + fmt(it.last_seen) : ''),
            }, it.discovered_at ? fmtShort(it.discovered_at) : '发现时间未知')),
          h('span', null, h(PriTag, { p: it.priority, title: it.potential || '' })),
          h('span', null, h(TestTag, { s: it.test_status }),
            it.blocked_count ? h('span', { className: 'rt-tag', style: { color: '#ef4444', borderColor: '#ef444455', marginLeft: 4 } }, '封' + it.blocked_count) : null),
          h('span', { title: portText }, (shownPorts || '—') + morePorts),
          h('span', { title: fpText }, fpText.length > 30 ? fpText.slice(0, 30) + '…' : fpText)))

        if (openId !== it.id) continue
        const receipt = detail?.engagement === eng && detail.id === it.id ? detail : null
        const d = receipt?.asset
        const portRows = []
        const fpRows = []
        const obsRows = []
        if (d) {
          for (const p of (d.ports || [])) {
            if (p.state !== 'open') continue
            portRows.push(h('div', { key: 'p' + p.port, className: 'rt-kv' },
              h('b', { className: 'rt-mono' }, p.port + '/' + p.proto),
              h('span', null, [p.service, p.product, p.version].filter(Boolean).join(' ') || '未知服务'),
              p.url ? h('a', { className: 'rt-link', href: p.url, target: '_blank', rel: 'noreferrer', title: p.url }, p.title ? p.title : p.url) : null,
              h(ProvTag, { p: p.provenance })))
          }
          for (const f of (d.fingerprints || [])) {
            fpRows.push(h('div', { key: 'f' + (f.product || '') + (f.version || '') + (f.evidence || ''), className: 'rt-kv' },
              h('b', null, f.category || '—'),
              h('span', null, [f.vendor, f.product, f.version].filter(Boolean).join(' ') + (f.evidence ? '（' + f.evidence + '）' : '')),
              h(ProvTag, { p: f.provenance })))
          }
          for (const o of (d.observations || []).slice(0, 8)) {
            obsRows.push(h('div', { key: 'o' + (o.attr || '') + (o.value || '') + (o.collected_at || ''), className: 'rt-kv' },
              h('b', null, o.attr || '—'),
              h('span', null, (o.value || '') + ' · ' + (o.tool || '未知工具') + ' · ' + fmt(o.collected_at)),
              h(ProvTag, { p: o.provenance })))
          }
        }
        /* 详情分三层：3 行必读 → 「展开全部」后才是溯源、原始记录与备注全文 */
        const all = showAll === it.id
        const noteLines = d && d.test_notes ? d.test_notes.split('\n').filter(Boolean) : []
        const inner = d
          ? h('div', null,
              /* 必读三行 */
              h('div', { className: 'rt-kv' }, h('b', null, '测试'), h('span', null,
                h(TestTag, { s: d.test_status }),
                d.blocked_count ? h('span', { className: 'rt-tag', style: { marginLeft: 6, color: '#ef4444', borderColor: '#ef444455' } }, '被封 ' + d.blocked_count + ' 次') : null,
                h('span', { style: { marginLeft: 8, color: 'var(--dsw-alias-label-secondary)' } },
                  (d.test_updated_at ? fmt(d.test_updated_at) : '未测过') + (d.test_updated_by ? ' · ' + d.test_updated_by : '')))),
              h('div', { className: 'rt-kv' }, h('b', null, '易打性'), h('span', null,
                h(PriTag, { p: d.priority }),
                h('span', { style: { marginLeft: 8 } }, d.potential || '未评估'),
                d.assess_reason ? h('span', { style: { marginLeft: 8, color: 'var(--dsw-alias-label-secondary)' } }, d.assess_reason) : null)),
              h('div', { className: 'rt-kv' }, h('b', null, '攻击面'), h('span', null,
                d.test_surface || (portRows.length ? '未记录（开放端口见下）' : '无开放端口'),
                d.scope ? h('span', { className: 'rt-scope rt-scope-' + (d.scope === 'internal' ? 'internal' : 'external'), style: { marginLeft: 8 } },
                  d.scope === 'internal' ? '内网资产' : '外网资产') : null)),
              h('span', Object.assign({ className: 'rt-more' },
                clickable(() => setShowAll(all ? null : it.id), { label: all ? '收起资产详情' : '展开资产详情', expanded: all })),
                all ? '收起全部 ▲' : '展开全部（端口 · 指纹 · 采集溯源 · 测试记录）▼'),
              all ? h('div', null,
                h('div', { className: 'rt-kv' }, h('b', null, '主机名'), h('span', null, (d.names || []).map((n) => n.name).join(', ') || '—')),
                h('div', { className: 'rt-kv' }, h('b', null, '发现时间'),
                  h('span', { title: '本条资产第一次进入资产库的时刻（重复采集只刷新"最近采集"）' }, fmt(d.discovered_at)),
                  h('b', { style: { minWidth: 0, marginLeft: 8 } }, '最近采集'), h('span', null, fmt(d.last_seen)),
                  h('b', { style: { minWidth: 0, marginLeft: 8 } }, '数据源首见'), h('span', null, fmt(d.first_seen))),
                h('div', { className: 'rt-kv' }, h('b', null, 'C 段'), h('span', null, d.segment_cidr)),
                h('div', { className: 'rt-kv' }, h('b', null, '易打性'), h('span', null,
                  (d.priority || '未评估') + (d.potential ? ' · 预期：' + d.potential : '')
                  + (d.assess_reason ? ' · 依据：' + d.assess_reason : '')
                  + (d.assessed_at ? '（' + fmt(d.assessed_at) + '）' : ''))),
                h('div', { className: 'rt-kv' }, h('b', null, '来源'), h('span', null,
                  '被动端口 ' + (d.passive || 0) + ' · 主动端口 ' + (d.active || 0))),
                h('div', { style: { margin: '6px 0 3px', fontWeight: 600 } }, '开放端口 / 服务'),
                h('div', null, portRows.length ? portRows : '—'),
                h('div', { style: { margin: '6px 0 3px', fontWeight: 600 } }, '指纹'),
                h('div', null, fpRows.length ? fpRows : '—'),
                noteLines.length
                  ? h(Clip, { key: 'notes', label: '测试记录（' + noteLines.length + ' 条）', text: noteLines.join('\n') })
                  : null,
                h('div', { style: { margin: '6px 0 3px', fontWeight: 600 } }, '采集溯源（最近 8 条）'),
                h('div', null, obsRows.length ? obsRows : '—'))
                : null)
          : receipt?.error ? h('div', { className: 'rt-err', role: 'status' }, receipt.error)
            : h('div', null, '加载中…')
        rowNodes.push(h('div', {
          key: 'd' + it.id, className: 'rt-row', 'data-asset-detail': '',
          style: { cursor: 'default', gridTemplateColumns: '1fr' },
        }, h('div', { className: 'rt-expand' },
          h('div', { className: 'rt-asset-detail-header' },
            h('strong', null, '资产详情'),
            h('button', {
              type: 'button', className: 'rt-btn', onClick: (event) => {
                event.currentTarget.closest('[data-asset-detail]')?.previousElementSibling?.focus()
                toggleRow(it.id)
              },
            }, '关闭资产详情')),
          inner)))
      }

      const listPane = h('div', { className: 'rt-table' }, head, rowNodes,
        !state.loading && !state.items.length ? h('div', { className: 'rt-empty' }, '没有匹配的资产') : null)

      /* 域名维度：域名 → 关联资产 */
      const domainPane = h('div', { className: 'rt-table' },
        domains === null ? h('div', { className: 'rt-empty' }, '加载中…')
          : domains.length
          ? domains.map((g) => h('div', { key: g.domain },
              h('div', { className: 'rt-section', style: { padding: '8px 10px 4px' } },
                h('a', { className: 'rt-link', href: 'http://' + g.domain, target: '_blank', rel: 'noreferrer' }, g.domain),
                h('span', { className: 'rt-tag', style: { marginLeft: 8 } }, g.count + ' 个资产')),
              g.assets.map((a) => h('div', {
                key: String(g.domain) + '\u0000' + a.id + '\u0000' + a.ip, className: 'rt-row',
                style: { gridTemplateColumns: '150px 130px 70px 1fr', cursor: 'pointer' },
                onClick: () => { setView('list'); setQ(''); setQApplied(a.ip) },
              },
                h('span', { className: 'rt-mono' }, a.ip),
                h('span', { className: 'rt-mono' }, a.segment),
                h('span', null, h('span', { className: 'rt-tag rt-tag-' + (a.state === 'live' ? 'live' : 'dead') }, a.state === 'live' ? '存活' : a.state)),
                h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, (a.names || []).join(', '))))))
          : h('div', { className: 'rt-empty' }, cidr ? '该 C 段下暂无域名（切换到「全部 C 段」看全量）' : '暂无域名数据（信息收集阶段会写入域名）'))

      /* Web 资产：标题 + 可直接点击的 URL */
      const webPane = h('div', { className: 'rt-table' },
        h('div', { className: 'rt-row head', style: { gridTemplateColumns: '1.6fr 1.2fr 130px 110px' } },
          h('span', null, 'URL（可点击）'), h('span', null, '标题'), h('span', null, '资产'), h('span', null, '服务')),
        (web || []).map((w) => {
          const url = w.url || ('http' + (w.port === 443 || w.port === 8443 || w.port === 9443 ? 's' : '') + '://' + w.ip + (w.port === 80 || w.port === 443 ? '' : ':' + w.port))
          return h('div', {
            key: 'w' + w.port_id, className: 'rt-row',
            style: { gridTemplateColumns: '1.6fr 1.2fr 130px 110px', cursor: 'default' },
          },
            h('a', { className: 'rt-link rt-mono', href: url, target: '_blank', rel: 'noreferrer', title: url }, url),
            h('span', { title: w.title || '' }, w.title || '—'),
            h('span', { className: 'rt-mono' }, w.ip + ' · ' + w.segment_cidr),
            h('span', { style: { fontSize: 11 } }, [w.service, w.product, w.version].filter(Boolean).join(' ')))
        }),
        web === null ? h('div', { className: 'rt-empty' }, '加载中…')
          : (!web.length ? h('div', { className: 'rt-empty' }, cidr ? '该 C 段下暂无 Web 资产' : '暂无 Web 资产（HTTP 探测后会写入 URL 与标题）') : null))



      if (view === 'sensitive') return h(SensitiveIntelTab, {
        key: eng, engagement: eng, refreshKey,
        onBack: () => setView('list'),
        onGotoAsset: (assetId) => { setFocusAssetId(assetId); setView('list') },
      })

      let pane = listPane
      if (view === 'testing') pane = h(TestingTab, { engagement: eng, refreshKey: refreshKey })
      else if (view === 'graph') pane = graphPane
      else if (view === 'freshness') pane = freshnessPane
      else if (view === 'quality') pane = qualityPane
      else if (view === 'domain') pane = domainPane
      else if (view === 'web') pane = webPane
      /* 发现时间视图自带滚动容器，直接放进 rt-main 的 flex 里 */
      else if (view === 'timeline') pane = h(DiscoveryView, { engagement: eng, refreshKey: refreshKey })

      return h('div', { className: 'rt-split rt-asset-layout' }, side,
        h('div', { className: 'rt-main' },
          focusAssetId ? h('div', { className: 'rt-card', role: 'status' },
            '从 ARTEX 定位到 DSH 资产 #' + focusAssetId + '（当前靶标的本地资产）',
            h('button', { className: 'rt-btn', type: 'button',
              onClick: () => setFocusAssetId(null) }, '显示全部资产'),
            h('button', { className: 'rt-btn', type: 'button',
              onClick: () => setUI({ tab: 'artex', focus: null }) }, '返回 ARTEX')) : null,
          view === 'testing' ? null : toolbar,
          conclusion,
          freshnessStrip,
          state.error ? h('div', { className: 'rt-err' }, state.error) : null,
          pane,
          view === 'list' ? pageControls(state.total, page, pageSize, setPage)
            : view === 'freshness' ? pageControls(freshnessState.total, freshnessPage, freshnessPageSize, setFreshnessPage) : null))
    }

    /* ---------------------------------------------------------- 资产发现时间线 */
    /**
     * 资产发现时间线：什么时候发现了什么、哪天收了多少。
     * ⚠️ 这个组件曾在"移除图谱视图"时被连带删掉 —— 删除区间的结束标记选得太宽
     *    （图谱画布的收尾与它挨着），bundle 自检的 "client.js 有资产「发现时间」视图"
     *    因此变红。恢复时把插入点固定成"资产测绘注释块之前"，避免再被别的删除波及。
     */
    function DiscoveryView(props) {
      const eng = props.engagement
      const refreshKey = props.refreshKey || 0
      const [data, setData] = React.useState(null)
      const [err, setErr] = React.useState(null)
      const [day, setDay] = React.useState('')
      React.useEffect(() => {
        if (!eng) return
        setData(null)
        api({ op: 'discoveryTimeline', engagement: eng, limit: 200 })
          .then((r) => { if (!r || r.ok === false) setErr((r && r.error) || '加载失败'); else { setErr(null); setData(r) } },
            (e) => setErr(String((e && e.message) || e)))
      }, [eng, refreshKey])
      if (err) return h('div', { className: 'rt-pane' }, h('div', { className: 'rt-err' }, err))
      if (!data) return h('div', { className: 'rt-empty' }, '加载中…')
      const recent = (data.recent || []).filter((a) => day === '' || String(a.discovered_at || '').slice(0, 10) === day)
      return h('div', { className: 'rt-pane', style: { flex: 1, minHeight: 0 } },
        h('div', { className: 'rt-card' },
          h('h4', null, '资产发现时间线'),
          h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } },
            '共 ' + ((data.span && data.span.total) || 0) + ' 台 · 最早 '
            + (data.span && data.span.first ? fmt(data.span.first) : '—')
            + ' · 最近 ' + (data.span && data.span.last ? fmt(data.span.last) : '—')
            + '（发现时间 = 第一次进入资产库的时刻；重复采集只刷新"最近采集"）')),
        (data.days || []).length === 0 ? h('div', { className: 'rt-empty' }, '还没有资产。') : null,
        h('div', { className: 'rt-card' },
          h('h4', null, '按天统计', day
            ? h('span', Object.assign({ className: 'rt-tag', style: { marginLeft: 6, cursor: 'pointer' } },
                clickable(() => setDay(''), { label: '清除按天筛选：' + day })), '清除筛选：' + day)
            : null),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
            (data.days || []).map((d) => h('div', Object.assign({
              key: d.day, className: 'rt-seg' + (day === d.day ? ' on' : ''), style: { marginBottom: 0, cursor: 'pointer' },
              title: d.day + '：新增 ' + d.assets + ' 台（内网 ' + d.internal + ' / 外网 ' + d.external + '）',
            }, clickable(() => setDay(day === d.day ? '' : d.day),
              { label: '筛选 ' + d.day + ' 发现的资产', expanded: day === d.day })),
              h('div', { className: 'rt-seg-cidr' }, d.day),
              h('div', { className: 'rt-seg-meta' }, d.assets + ' 台 · 内 ' + d.internal + ' / 外 ' + d.external))))),
        h('div', { className: 'rt-card' },
          h('h4', null, day ? day + ' 发现的资产（' + recent.length + '）' : '最近发现的资产（' + recent.length + '）'),
          recent.length === 0 ? h('div', { className: 'rt-empty' }, '这一天没有新增资产。') : null,
          recent.map((a) => h('div', { key: a.id, className: 'rt-kv' },
            h('b', { className: 'rt-mono', style: { minWidth: 110 } },
              h('span', { className: 'rt-scope rt-scope-' + (a.scope === 'internal' ? 'internal' : 'external'), style: { marginRight: 4 } },
                a.scope === 'internal' ? '内' : '外'),
              a.ip),
            h('span', { style: { minWidth: 132, fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)' } },
              a.discovered_at ? fmt(a.discovered_at) : '时间未知'),
            h('span', { style: { flex: 1 } }, (a.primary_name || '—') + (a.open_ports ? ' · ' + a.open_ports + ' 端口' : '')),
            h(PriTag, { p: a.priority })))))
    }

    /* ---------------------------------------------------------- 智能体提示词 */
    function PromptsTab(props) {
      const eng = props.engagement
      const refreshKey = props.refreshKey || 0
      const [roles, setRoles] = React.useState([])
      const [active, setActive] = React.useState(null)
      const [draft, setDraft] = React.useState('')
      const [msg, setMsg] = React.useState(null)
      const [busy, setBusy] = React.useState(false)

      React.useEffect(() => {
        /* 无靶标也允许：服务端回内置默认，不再报 engagement required */
        api(eng ? { op: 'prompts', engagement: eng } : { op: 'prompts' }).then((r) => {
          if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '读取失败' }); return }
          setRoles(r.roles || [])
          if (r.roles && r.roles.length) setActive((cur) => cur || r.roles[0].role)
          if (r.builtin) setMsg({ ok: '当前为内置默认提示词（创建靶标后可按靶标保存修改）' })
        }, (e) => setMsg({ err: String((e && e.message) || e) }))
      }, [eng, refreshKey])

      React.useEffect(() => {
        const r = roles.find((x) => x.role === active)
        if (r) setDraft(r.content || '')
      }, [active, roles])

      const save = () => {
        if (!eng) { setMsg({ err: '请先创建靶标，再保存提示词' }); return }
        setBusy(true)
        setMsg(null)
        api({ op: 'savePrompt', engagement: eng, role: active, content: draft }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '保存失败' }); return }
          setRoles((list) => list.map((x) => (x.role === active
            ? Object.assign({}, x, { content: draft, updated_at: new Date().toISOString() })
            : x)))
          setMsg({ ok: '已保存' })
        }, (e) => { setBusy(false); setMsg({ err: String((e && e.message) || e) }) })
      }

      /* 老靶标的提示词是旧版模板；这里可以把当前角色（或全部）恢复成内置最新版 */
      const reset = (all) => {
        if (!eng) { setMsg({ err: '请先创建靶标，再恢复默认提示词' }); return }
        setBusy(true); setMsg(null)
        api({ op: 'resetPrompts', engagement: eng, role: all ? undefined : active }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '恢复失败' }); return }
          setMsg({ ok: '已恢复内置默认：' + (r.reset || []).join('、') })
          api({ op: 'prompts', engagement: eng }).then((rr) => {
            if (rr && rr.ok) {
              setRoles(rr.roles || [])
              const cur2 = (rr.roles || []).find((x) => x.role === active)
              if (cur2) setDraft(cur2.content || '')
            }
          }, () => {})
        }, (e) => { setBusy(false); setMsg({ err: String((e && e.message) || e) }) })
      }

      const cur = roles.find((x) => x.role === active)
      const items = roles.map((r) => h('div', Object.assign({
        key: r.role, className: 'rt-item' + (active === r.role ? ' on' : ''),
      }, clickable(() => { setActive(r.role); setMsg(null) },
        { label: '查看「' + r.title + '」提示词', expanded: active === r.role })),
        h('div', { className: 'rt-item-name' }, r.title),
        h('div', { className: 'rt-item-desc' }, (r.content || '').replace(/[#*`]/g, '').slice(0, 60) || '（空）')))

      return h('div', { className: 'rt-split' },
        h('div', { className: 'rt-list' }, items),
        h('div', { className: 'rt-main' },
          h('div', { className: 'rt-toolbar' },
            h('span', { style: { fontWeight: 600 } }, cur ? cur.title : '提示词'),
            h('span', { className: 'rt-tag' }, '更新 ' + fmt(cur && cur.updated_at)),
            h('div', { className: 'rt-spacer' }),
            h('button', {
              className: 'rt-btn', disabled: busy || !active, title: '把当前角色恢复成内置最新版提示词',
              onClick: () => reset(false),
            }, '恢复默认为当前'),
            h('button', {
              className: 'rt-btn', disabled: busy, title: '四个角色全部恢复成内置最新版提示词',
              onClick: () => reset(true),
            }, '全部恢复默认'),
            h('button', { className: 'rt-btn rt-btn-primary', disabled: busy || !active, onClick: save }, busy ? '保存中…' : '保存')),
          msg ? h('div', { className: msg.err ? 'rt-err' : 'rt-foot' }, msg.err || msg.ok) : null,
          h('div', { className: 'rt-pane' },
            h('textarea', {
              className: 'rt-textarea', value: draft, spellCheck: false,
              onChange: (e) => setDraft(e.target.value),
              placeholder: '该角色的系统提示词（Markdown）',
            }),
            h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', marginTop: 6 } },
              '保存后写入 agents/' + (active || 'role') + '.md。子会话任务第一行写 redteamRole: recon、assess、vuln-scan、exploit、internal 或 forensics 后，对应文件进入系统提示词。'))))
    }

    /* ---------------------------------------------------------- 技能库（DSH 原生） */
    const skillKnowledgeCategories = { recon: '安全评估', vuln: '安全评估', web: 'Web 安全', identity: 'Web 安全', network: '网络基础', cloud: '工程安全', automation: 'AI 运行时' }
    function SkillsTab(props) {
      const refreshKey = props.refreshKey || 0
      const [items, setItems] = React.useState([])
      const [meta, setMeta] = React.useState({})
      const [err, setErr] = React.useState(null)
      const [q, setQ] = React.useState('')
      const [srcOnly, setSrcOnly] = React.useState(false)
      const [sourceFilter, setSourceFilter] = React.useState('all')
      const [categoryFilter, setCategoryFilter] = React.useState('all')
      const [active, setActive] = React.useState(null)
      const [detail, setDetail] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [brokenOnly, setBrokenOnly] = React.useState(false)
      const [external, setExternal] = React.useState(null)
      const [externalError, setExternalError] = React.useState(null)
      const [externalRequest, setExternalRequest] = React.useState(false)
      const [community, setCommunity] = React.useState(null)
      const [communityError, setCommunityError] = React.useState(null)
      const [communityRequest, setCommunityRequest] = React.useState(false)
      const [communityRemoveArmed, setCommunityRemoveArmed] = React.useState(null)
      const [removeArmed, setRemoveArmed] = React.useState(false)
      const [relatedSkill, setRelatedSkill] = React.useState(null)
      const skillReadSeq = React.useRef(0)
      const sourceProvenanceText = (entry) => {
        if (!entry) return '许可证/版本尚不可读'
        const license = entry.license || ({
          'not-declared': '未声明', unrecognized: '未识别', unavailable: '不可读取',
          updating: '更新中', unknown: '未知',
        }[entry.licenseStatus] || '未知')
        const revision = entry.revision ? entry.revision.slice(0, 12)
          : entry.licenseStatus === 'updating' ? '更新中' : entry.installed ? '未读取' : '未安装'
        return '许可证 ' + license + ' · commit ' + revision
      }
      React.useEffect(() => () => { skillReadSeq.current++ }, [])


      const loadExternal = () => {
        api({ op: 'aboutSecurityStatus' }).then((result) => {
          if (result && result.ok) { setExternal(result); setExternalError(result.error || null) }
          else setExternalError((result && result.error) || '无法读取 AboutSecurity 状态')
        }, (error) => setExternalError(String((error && error.message) || error)))
      }
      const manageExternal = (update) => {
        setExternalRequest(true)
        setExternalError(null)
        api({ op: update ? 'aboutSecurityUpdate' : 'aboutSecurityInstall' }).then((result) => {
          setExternalRequest(false)
          if (result) setExternal(result)
          if (!result || !result.ok) setExternalError((result && result.error) || '操作未能启动')
          else if (!result.busy) load(true)
        }, (error) => { setExternalRequest(false); setExternalError(String((error && error.message) || error)) })
      }
      /* 卸载不可撤销：第一次点只上膛，第二次才发请求；失焦自动撤销上膛 */
      const removeExternal = () => {
        setExternalRequest(true)
        setExternalError(null)
        api({ op: 'aboutSecurityRemove', confirm: true }).then((result) => {
          setExternalRequest(false)
          setRemoveArmed(false)
          if (result) setExternal(result)
          if (!result || result.ok === false) setExternalError((result && result.error) || '卸载失败')
          else load(true)
        }, (error) => { setExternalRequest(false); setRemoveArmed(false); setExternalError(String((error && error.message) || error)) })
      }
      const loadCommunity = () => {
        api({ op: 'communitySkillStatus' }).then((result) => {
          if (result && result.ok) { setCommunity(result); setCommunityError(null) }
          else setCommunityError((result && result.error) || '无法读取社区技能状态')
        }, (error) => setCommunityError(String((error && error.message) || error)))
      }
      const manageCommunity = (pack, update) => {
        setCommunityRequest(true)
        setCommunityError(null)
        api({ op: update ? 'communitySkillUpdate' : 'communitySkillInstall', pack }).then((result) => {
          setCommunityRequest(false)
          if (result && result.packs) setCommunity(result)
          if (!result || !result.ok) setCommunityError((result && result.error) || '社区技能操作未能启动')
          else if (!result.busy) load(true)
        }, (error) => { setCommunityRequest(false); setCommunityError(String((error && error.message) || error)) })
      }
      const removeCommunity = (pack) => {
        setCommunityRequest(true)
        setCommunityError(null)
        api({ op: 'communitySkillRemove', pack, confirm: true }).then((result) => {
          setCommunityRequest(false)
          setCommunityRemoveArmed(null)
          if (result && result.packs) setCommunity(result)
          if (!result || !result.ok) setCommunityError((result && result.error) || '卸载失败')
          else load(true)
        }, (error) => { setCommunityRequest(false); setCommunityRemoveArmed(null); setCommunityError(String((error && error.message) || error)) })
      }
      React.useEffect(() => { loadExternal(); loadCommunity() }, [refreshKey])
      React.useEffect(() => {
        if (!community || !community.busy) return
        const timer = setInterval(() => {
          api({ op: 'communitySkillStatus' }).then((result) => {
            if (!result || !result.ok) { setCommunityError((result && result.error) || '读取失败'); return }
            setCommunity(result)
            if (!result.busy) {
              const failed = (result.packs || []).find((item) => item.phase === 'error')
              if (failed) setCommunityError(failed.label + '：' + failed.error)
              else { setCommunityError(null); load(true) }
            }
          }, (error) => setCommunityError(String((error && error.message) || error)))
        }, 1500)
        return () => clearInterval(timer)
      }, [community && community.busy])
      React.useEffect(() => {
        if (!external || external.busy !== true) return
        const timer = setInterval(() => {
          api({ op: 'aboutSecurityStatus' }).then((result) => {
            if (!result) return
            setExternal(result)
            if (!result.busy) {
              if (result.error) setExternalError(result.error)
              else { setExternalError(null); load(true) }
            }
          }, (error) => setExternalError(String((error && error.message) || error)))
        }, 1500)
        return () => clearInterval(timer)
      }, [external && external.busy])

      /* refresh=true 跳过后端 30 秒可用性缓存（技能正文/环境变量可能刚改过） */
      const load = (force) => {
        setBusy(true)
        api({ op: 'skillCatalog', refresh: force === true }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setErr((r && r.error) || '读取失败'); return }
          setErr(null)
          setMeta(r || {})
          setItems(r.items || [])
        }, (e) => { setBusy(false); setErr(String((e && e.message) || e)) })
      }
      React.useEffect(load, [refreshKey])

      const closeSkill = () => {
        skillReadSeq.current++
        setActive(null)
        setDetail(null)
        setRelatedSkill(null)
        setErr(null)
      }
      const open = (skill) => {
        const name = skill && skill.name
        const key = (skill && skill.library ? skill.library : 'redteam') + ':' + name
        if (active === key) return closeSkill()
        const request = ++skillReadSeq.current
        setActive(key)
        setDetail(null)
        setRelatedSkill(null)
        setErr(null)
        api({ op: 'skillRead', name: name, library: skill.library || 'redteam' }).then((r) => {
          if (request !== skillReadSeq.current) return
          if (r && r.ok) setDetail(r)
          else setErr((r && r.error) || '读取失败')
        }, (e) => {
          if (request === skillReadSeq.current) setErr(String((e && e.message) || e))
        })
      }

      /* Purpose first, source second. Unmatched upstream entries remain 'other'. */
      const categories = [
        { id: 'recon', label: '情报与资产侦察', test: /recon|osint|fofa|shodan|hunter|quake|fingerprint|subdomain|whois|dns|asset|intelligence|情报|侦察|资产|指纹|测绘/i },
        { id: 'vuln', label: '扫描与漏洞分析', test: /scan|nuclei|fuzz|vuln|cve|exploitdb|audit|漏洞|扫描|审计/i },
        { id: 'web', label: 'Web 与 API 安全', test: /web|api|xss|csrf|ssrf|xxe|sql|injection|upload|deserialize|middleware|midware|cms|cors|rce|注入|上传|接口/i },
        { id: 'identity', label: '身份与权限', test: /credential|password|kerberos|ldap|privesc|privilege|auth|lateral|active.directory|提权|凭据|认证|权限/i },
        { id: 'network', label: '内网与网络', test: /intranet|internal|tunnel|frp|suo5|chisel|proxy|network|pivot|socks|内网|隧道|代理/i },
        { id: 'cloud', label: '云与容器', test: /cloud|container|docker|kubernetes|k8s|aws|azure|云安全|容器/i },
        { id: 'automation', label: '自动化与辅助', test: /automation|browser|campaign|planning|workflow|setup|report|evidence|score|coverage|mapping|autopilot|自动化|报告|取证|计划|得分/i },
      ]
      const categoryOf = (item) => {
        const haystack = [item.name, item.description, item.whenToUse].filter(Boolean).join(' ')
        const found = categories.find((c) => c.test.test(haystack))
        return found ? found.id : 'other'
      }
      const needle = q.trim().toLowerCase()
      let filtered = needle
        ? items.filter((s) => (s.name + ' ' + s.description + ' ' + s.whenToUse).toLowerCase().indexOf(needle) >= 0)
        : items
      if (sourceFilter === 'community') filtered = filtered.filter(s => s.name.startsWith('community/') && s.library === 'redteam')
      else if (sourceFilter === 'redteam') filtered = filtered.filter(s => s.library === 'redteam' && !s.name.startsWith('community/'))
      else if (sourceFilter !== 'all') filtered = filtered.filter((s) => (s.library || 'redteam') === sourceFilter)
      if (categoryFilter !== 'all') filtered = filtered.filter((s) => categoryOf(s) === categoryFilter)
      if (srcOnly) filtered = filtered.filter((s) => s.library !== 'official' && s.fromPlugin === true)
      if (brokenOnly) filtered = filtered.filter((s) => s.library !== 'official' && (s.availability === 'broken' || s.availability === 'unknown'))
      /* 目录聚合：一眼看出"这么多技能是哪来的"（本项目/别的插件/自带根…） */
      const dirs = (meta.byDir || []).filter((d) => d.n > 0).slice(0, 6)
      const availSummary = meta.availability ? meta.availability.summary : null
      const needRestart = err !== null && String(err).indexOf('unknown op') >= 0

      const renderSkill = (s) => h('div', Object.assign({
        key: (s.library || 'redteam') + ':' + s.name, className: 'rt-item' + (active === ((s.library || 'redteam') + ':' + s.name) ? ' on' : ''),
      }, clickable(() => open(s), { label: '查看技能 ' + s.name, expanded: active === ((s.library || 'redteam') + ':' + s.name) })),
        h('div', { className: 'rt-item-name' }, s.name.startsWith('community/')
          ? s.name.split('/').slice(2).join('/') : s.name,
          s.modelInvocable === false ? h('span', { className: 'rt-tag', style: { marginLeft: 6 } }, '仅人工') : null,
          s.library === 'official'
            ? h('span', { className: 'rt-tag', style: { marginLeft: 6 }, title: '官方技能目录，不按红队工具路径检查' }, '官方')
            : h('span', {
              className: 'rt-avail rt-avail-' + (s.availability || 'unknown'),
              style: { marginLeft: 6 },
              title: (s.availability === 'available'
                ? '技能正文可以读取；是否已由 DSH 宿主列出请看旁边标记。工具或密钥的缺项见详情。'
                : (s.problems || []).join('\n') || '未知'),
            }, s.availability === 'available' ? '正文可读' : s.availability === 'broken' ? '正文缺失' : '正文未知'),
          s.hostListed === false
            ? h('span', { className: 'rt-tag', style: { marginLeft: 6 },
                title: meta.registryState === 'listed' || meta.registryState === 'no-redteam'
                  ? 'DSH 当前预设的原生技能列表没有该技能' : '宿主状态暂不可查询，不能断言未注册' },
                meta.registryState === 'listed' || meta.registryState === 'no-redteam'
                  ? '未列入宿主' : '待宿主确认')
            : s.hostListed === true
              ? h('span', { className: 'rt-tag', style: { marginLeft: 6 },
                  title: 'DSH 技能服务已在当前红队预设列出此技能；不代表实际执行环境已就绪' }, '宿主已列出')
              : null,
        h('div', { className: 'rt-item-desc' }, s.description || '（无描述）'),
        h('div', { className: 'rt-kb-sub' },
          [s.source ? '来源 ' + s.source : null,
            s.sourceMeta ? '上游 ' + s.sourceMeta.repository + '@' + s.sourceMeta.version
              + ' · ' + (s.sourceMeta.revision ? s.sourceMeta.revision.slice(0, 12) : '未知版本')
              + ' · ' + (s.sourceMeta.license || '许可证未知') + ' · 已适配' : null,
            s.fromPlugin ? '本插件自带' : null,
            s.provider ? s.provider : null,
            s.dir ? s.dir : null].filter(Boolean).join(' · ')),
        (s.problems || []).length > 0 && s.availability !== 'available' && s.library !== 'official'
          ? h('div', { className: 'rt-kb-sub', style: { color: 'var(--dsw-alias-state-warn-primary, #f59e0b)' } },
              '⚠ ' + String(s.problems[0]).slice(0, 60))
          : null))
      const listItems = []
      for (const group of categories.concat([{ id: 'other', label: '其他技能' }])) {
        const rows = filtered.filter((item) => categoryOf(item) === group.id).map(renderSkill)
        if (rows.length === 0) continue
        listItems.push(h('div', { key: 'group-' + group.id, className: 'rt-kb-sub',
          style: { margin: '8px 0 4px', fontWeight: 600 } }, group.label + '（' + rows.length + '）'))
        listItems.push.apply(listItems, rows)
      }

      return h('div', { className: 'rt-split' },
        h('div', { className: 'rt-list' },
          h('input', {
            className: 'rt-input', style: { width: '100%', marginBottom: 8, boxSizing: 'border-box' },
            placeholder: '过滤技能', value: q, onChange: (e) => setQ(e.target.value),
          }),
          h('div', { style: { display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' } },
            h('select', { className: 'rt-input', style: { flex: '1 1 110px', minWidth: 0 },
              value: categoryFilter, 'aria-label': '按功能分类筛选',
              onChange: (e) => setCategoryFilter(e.target.value) },
              h('option', { value: 'all' }, '全部功能'),
              categories.concat([{ id: 'other', label: '其他技能' }]).map((c) =>
                h('option', { key: c.id, value: c.id }, c.label))),
            h('select', { className: 'rt-input', style: { flex: '1 1 90px', minWidth: 0 },
              value: sourceFilter, 'aria-label': '按技能来源筛选',
              onChange: (e) => setSourceFilter(e.target.value) },
              h('option', { value: 'all' }, '全部来源'),
              h('option', { value: 'redteam' }, '内置红队'),
              h('option', { value: 'community' }, '社区技能'),
              h('option', { value: 'aboutsecurity' }, 'AboutSecurity'),
              h('option', { value: 'official' }, 'DSH 官方'))),
          h('label', { className: 'rt-kb-check', style: { display: 'flex', margin: '0 0 6px' } },
            h('input', { type: 'checkbox', checked: srcOnly, onChange: (e) => setSrcOnly(e.target.checked) }),
            '只看本插件自带（' + (meta.fromPlugin || 0) + ' 个）'),
          availSummary && (availSummary.broken > 0 || availSummary.unknown > 0)
            ? h('label', {
                className: 'rt-kb-check', style: { display: 'flex', margin: '0 0 8px' },
                title: '只看有明确缺口（缺 key / 缺本机路径 / 基础设施还是占位符）或判不了可用性的技能',
              },
                h('input', { type: 'checkbox', checked: brokenOnly, onChange: (e) => setBrokenOnly(e.target.checked) }),
                '只看不可用/未知（' + ((availSummary.broken || 0) + (availSummary.unknown || 0)) + ' 个）')
            : null,
          availSummary
            ? h('div', { style: { display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 } },
                h('span', { className: 'rt-avail rt-avail-available' }, '正文可读 ' + (availSummary.available || 0)),
                availSummary.broken > 0 ? h('span', { className: 'rt-avail rt-avail-broken' }, '不可用 ' + availSummary.broken) : null,
                availSummary.unknown > 0 ? h('span', { className: 'rt-avail rt-avail-unknown' }, '未知 ' + availSummary.unknown) : null,
                h('button', { type: 'button', className: 'rt-btn', disabled: busy,
                  'aria-label': '重新检查技能可用性', title: '跳过目录可用性缓存并重新读取',
                  onClick: () => load(true) }, '刷新目录'))
            : null,
          h('details', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 } },
            h('summary', { style: { cursor: 'pointer' } }, '目录来源与检查信息'),
            meta.libraries ? h('p', null, '红队 ' + (meta.libraries.redteam || 0)
              + ' · AboutSecurity ' + (meta.libraries.aboutsecurity || 0)
              + ' · 官方 ' + (meta.libraries.official || 0)) : null,
            typeof meta.fromPlugin === 'number' ? h('p', null, '本插件自带 ' + meta.fromPlugin + ' 个') : null,
            meta.availability?.checked_at ? h('p', null,
              (meta.availability.cached ? '缓存检查时间：' : '检查时间：') + fmt(meta.availability.checked_at)) : null,
            !meta.libraries && !meta.availability?.checked_at ? h('p', null, '尚未读取到目录检查信息。') : null),
          listItems),
        h('div', { className: 'rt-main' },
          h('div', { className: 'rt-toolbar' },
            h('span', { style: { fontWeight: 600 } }, detail ? detail.name : '技能目录'),
            h('div', { className: 'rt-spacer' }),
            active ? h('button', { type: 'button', className: 'rt-btn', onClick: closeSkill }, '返回概览') : null,
            h('button', { className: 'rt-btn', disabled: busy, onClick: () => { load(true); loadExternal(); loadCommunity() } }, busy ? '刷新中…' : '刷新')),
          h('div', { className: 'rt-note', style: { marginBottom: 8 } },
            h('div', { style: { fontWeight: 600, marginBottom: 4 } }, 'AboutSecurity 扩展技能库'),
            h('div', { style: { fontSize: 12, marginBottom: 6 } },
              external
                ? external.busy
                  ? (external.phase === 'updating' ? '正在更新…' : '正在下载技能…')
                  : external.installed ? '本机已安装 · 可检索 ' + external.skills + ' 条技能'
                    : '尚未安装 · 不影响本插件已有技能'
                : '正在读取安装状态…'),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
              external && !external.installed
                ? h('button', { className: 'rt-btn rt-btn-primary', disabled: externalRequest || external.busy,
                    onClick: () => manageExternal(false) }, '从上游安装') : null,
              external && external.installed
                ? h('button', { className: 'rt-btn', disabled: externalRequest || external.busy,
                    onClick: () => manageExternal(true) }, '更新技能') : null,
              external && external.installed
                ? h('button', {
                    className: 'rt-btn',
                    disabled: externalRequest,
                    style: removeArmed ? { color: 'var(--rt-danger, #d33)', borderColor: 'var(--rt-danger, #d33)' } : undefined,
                    title: removeArmed ? '再点一次：删除本机 AboutSecurity 检出（不影响随包技能）' : '卸载 AboutSecurity 检出（不删除随包红队技能）',
                    onBlur: () => setRemoveArmed(false),
                    onClick: () => { if (!removeArmed) { setRemoveArmed(true); return } removeExternal() },
                  }, removeArmed ? '确认卸载' : '卸载') : null,
              h('button', { className: 'rt-btn', disabled: externalRequest, onClick: loadExternal }, '检查状态')),
            h('div', { style: { fontSize: 11, marginTop: 6 } },
              '按需从 wgpsec/AboutSecurity 下载 skills/；宿主支持时自动注册，是否成功以「宿主已列出」标记为准。来源版本与许可证：'
                + sourceProvenanceText(external)
                + (external && external.licenseStatus === 'not-declared' ? '。上游未声明许可证，使用/再分发前请先核实权利。' : '')),
            externalError ? h('div', { className: 'rt-err', style: { marginTop: 6 } }, externalError) : null),
          h('div', { className: 'rt-note', style: { marginBottom: 8 } },
            h('div', { style: { fontWeight: 600, marginBottom: 4 } }, 'Yaklang 社区技能包'),
            h('div', { style: { fontSize: 11, marginBottom: 7 } },
              '仅在点击安装后下载技能；下方显示本地可读数量，不代表 DSH 已注册为原生技能。'),
            (community && community.packs || []).map((pack) =>
              h('div', { key: pack.id, style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '5px 0' } },
                h('span', { style: { flex: '1 1 120px' } }, pack.label + ' · '
                  + (pack.busy ? pack.phase === 'updating' ? '更新中…' : '安装中…'
                    : pack.installed ? pack.skills + ' 条可读' : '未安装')),
                h('span', { style: { flex: '1 1 100%', fontSize: 10, color: 'var(--dsw-alias-label-secondary)' } },
                  sourceProvenanceText(pack)),
                h('button', { className: 'rt-btn', disabled: communityRequest || pack.busy,
                  onClick: () => manageCommunity(pack.id, !!pack.installed) },
                  pack.installed ? '检查更新并拉取' : '安装'),
                pack.installed
                  ? h('button', {
                      className: 'rt-btn', disabled: communityRequest || pack.busy,
                      style: communityRemoveArmed === pack.id ? { color: 'var(--rt-danger, #d33)' } : undefined,
                      onBlur: () => setCommunityRemoveArmed(null),
                      onClick: () => communityRemoveArmed === pack.id ? removeCommunity(pack.id) : setCommunityRemoveArmed(pack.id),
                    }, communityRemoveArmed === pack.id ? '确认卸载' : '卸载') : null,
                pack.error ? h('span', { className: 'rt-err' }, pack.error) : null)),
            !community ? h('span', null, '正在读取社区技能状态…') : null,
            h('button', { className: 'rt-btn', disabled: communityRequest, onClick: loadCommunity }, '刷新状态'),
            communityError ? h('div', { className: 'rt-err', style: { marginTop: 6 } }, communityError) : null),
          err
            ? (needRestart
                ? h('div', { className: 'rt-empty' }, '该模块的宿主代码已更新，需重启一次当前宿主（官方 exe / 社区版 / dsh web）后生效')
                : h('div', { className: 'rt-err' }, err))
            : null,
          meta.registryState && meta.registryState !== 'listed'
            ? h('div', {
                className: (meta.registryState === 'preset-scope-api-missing' || meta.registryState === 'panel-no-agent') ? 'rt-note' : 'rt-hint',
                style: { marginBottom: 8 },
              },
                meta.note || ('宿主注册未确认：' + meta.registryState + '。以下是本地文件清单。'))
            : null,
          detail
            ? h('div', { className: 'rt-pane' },
                h('div', { className: 'rt-kv' }, h('b', null, '描述'), h('span', null, detail.description || '—')),
                h('div', { className: 'rt-kv' }, h('b', null, '何时使用'), h('span', null, detail.whenToUse || '—')),
                h('div', { className: 'rt-kv' }, h('b', null, '来源'), h('span', null, (detail.provider || '—') + ' / ' + (detail.source || '—'))),
                (() => {
                  const s2 = items.find((x) => ((x.library || 'redteam') + ':' + x.name) === active)
                  if (!s2) return null
                  if (s2.library === 'official') {
                    return h('div', { className: 'rt-kv' }, h('b', null, '类型'), h('span', null, '官方技能。由宿主按任务调用，不按红队工具路径检查。'))
                  }
                  const avail = s2.availability || 'unknown'
                  return h('div', null,
                    h('div', { className: 'rt-kv' }, h('b', null, '可用性'),
                      h('span', { className: 'rt-avail rt-avail-' + avail },
                        avail === 'available' ? '正文可读' : avail === 'broken' ? '正文缺失' : '未知（正文读不到）')),
                    (s2.problems || []).length > 0
                      ? h('div', { className: 'rt-kv' }, h('b', null, avail === 'available' ? '未装上的外部工具' : '缺口'),
                          h('span', null, s2.problems.map((x, i) => h('div', { key: 'p' + i }, '· ' + x))))
                      : null,
                    (s2.needs_user || []).length > 0
                      ? h('div', { className: 'rt-kv' }, h('b', null, '需要你提供'),
                          h('span', { style: { color: 'var(--dsw-alias-state-warn-primary, #f59e0b)' } },
                            s2.needs_user.map((x, i) => h('div', { key: 'n' + i }, '· ' + x))))
                      : null)
                })(),
                detail.path ? h('div', { className: 'rt-kv' }, h('b', null, '文件'), h('span', { className: 'rt-mono', style: { wordBreak: 'break-all' } }, detail.path)) : null,
                (() => {
                  const selected = items.find(item => ((item.library || 'redteam') + ':' + item.name) === active)
                  const category = selected && skillKnowledgeCategories[categoryOf(selected)]
                  if (!category) return null
                  return h('div', { className: 'rt-card' }, h('h4', null, '相关内置知识'),
                    h('p', null, '按技能功能分类推荐 · ' + category),
                    h('button', { className: 'rt-btn', type: 'button', 'aria-expanded': relatedSkill === active, onClick: () => setRelatedSkill(relatedSkill === active ? null : active) }, relatedSkill === active ? '收起相关知识' : '查看相关知识'),
                    relatedSkill === active ? h(UnifiedKnowledgeTab, { key: active, initialSource: 'bundled', initialCategory: category }) : null)
                })(),
                h('pre', { className: 'rt-md', style: { border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 6, maxHeight: '52vh' } }, detail.content || '（空）'))
            : h('div', { className: 'rt-pane' },
                h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginBottom: 8 } },
                  meta.registryState === 'listed'
                    ? '技能状态来自 DSH 技能服务；本地文件可读不等于已注册或可调用。'
                    : '下面是本地文件清单；宿主注册状态见上方提示。'),
                availSummary
                  ? h('div', { style: { fontSize: 12, marginBottom: 8, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
                      h('span', { className: 'rt-avail rt-avail-available' }, '正文可读 ' + (availSummary.available || 0)),
                      availSummary.broken > 0 ? h('span', { className: 'rt-avail rt-avail-broken' }, '不可用 ' + availSummary.broken) : null,
                      availSummary.unknown > 0 ? h('span', { className: 'rt-avail rt-avail-unknown' }, '未知 ' + availSummary.unknown) : null,
                      h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } },
                        '（' + (meta.availability && meta.availability.cached ? '缓存于 ' : '检查于 ')
                        + (meta.availability && meta.availability.checked_at ? fmt(meta.availability.checked_at) : '—') + '）'))
                  : null,
                meta.availability && (meta.availability.broken || []).length > 0
                  ? h('div', { className: 'rt-hint' },
                      h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '现在跑不起来的技能：'),
                      meta.availability.broken.slice(0, 12).map((b) => h('div', { key: b.name },
                        '· ' + b.name + (b.problems && b.problems.length ? ' — ' + b.problems[0] : ''))))
                  : null,
                (meta.byDir || []).slice(0, 6).map((d) => h('div', { key: d.key, className: 'rt-mono', style: { fontSize: 11, marginBottom: 2, overflowWrap: 'anywhere' } },
                  d.n + ' 个 · ' + d.key)),
                (meta.byDir || []).length > 6
                  ? h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
                      '…另有 ' + ((meta.byDir || []).length - 6) + ' 个目录（共 ' + items.length + ' 个技能）')
                  : null,
                h('div', { className: 'rt-empty' }, '左侧选择技能查看内容')))
      )
    }

    /* ---------------------------------------------------------- 漏洞战果 */
    const SEV_LABEL = { critical: '严重', high: '高危', medium: '中危', low: '低危', info: '信息' }
    const STATUS_LABEL = { candidate: '待验证', confirmed: '已确认', 'false-positive': '误报', exploited: '已利用', fixed: '已修复' }
    const sevClass = (s) => 'rt-sev rt-sev-' + (SEV_LABEL[s] ? s : 'info')


    /** 目标归并：按「scheme://host:port」聚合，避免带路径的 URL 把分组打散。 */
    function targetKeyOf(v) {
      const t = String(v.target || '').trim()
      if (t !== '') {
        const url = /^([a-z][a-z0-9+.-]*:\/\/[^/?#\s]+)/i.exec(t)
        if (url) return url[1]
        const head = /^([^\s/?#]+)/.exec(t)
        if (head) return head[1]
        return t
      }
      return v.asset_ip || '(未指定目标)'
    }

    /* ---------------------------------------------------------- 证据渲染 */
    /** 把一段原始 HTTP 报文按「请求行/状态行 + 头 + 体」着色，便于人眼扫读。 */
    function HttpBlock(props) {
      const text = String(props.text || '')
      if (!text) return null
      const lines = text.split(/\r?\n/)
      const nodes = lines.map((ln, i) => {
        let cls = null
        if (i === 0 && /^(GET|POST|PUT|DELETE|HEAD|OPTIONS|PATCH|TRACE)\s/.test(ln)) cls = 'rt-hl-req'
        else if (i === 0 && /^HTTP\//.test(ln)) cls = 'rt-hl-res'
        else if (/^[A-Za-z0-9-]+:/.test(ln)) {
          const name = ln.split(':')[0].toLowerCase()
          if (name === 'host' || name === 'cookie' || name === 'authorization' || name === 'content-type') cls = 'rt-hl-req'
        }
        return h('div', { key: 'l' + i, className: cls || undefined }, ln === '' ? '\u00a0' : ln)
      })
      return h('pre', { className: 'rt-evi-body' + (props.compact ? ' req' : '') }, nodes)
    }

    /** 漏洞详情里的证据区：结构化证据文本 + 该漏洞的原始 HTTP 请求/响应记录。 */
    function detailEvidence(v) {
      const evi = String(v.evidence || '').trim()
      const looksHttp = /^(GET|POST|PUT|DELETE|HEAD|OPTIONS|PATCH|HTTP\/)/m.test(evi) || /\n[A-Za-z-]+: /.test(evi)
      const blocks = []
      if (evi) {
        blocks.push(h('div', { key: 'ev', className: 'rt-evi' },
          h('div', { className: 'rt-evi-head' }, '证据摘要',
            h('span', { className: 'rt-tag' }, looksHttp ? '原始报文' : '文本'),
            h('div', { className: 'rt-spacer' }),
            h('button', {
              className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 },
              onClick: (e) => { e.stopPropagation(); copyText(evi) },
            }, '复制')),
          looksHttp ? h(HttpBlock, { text: evi }) : h('pre', { className: 'rt-evi-body' }, evi)))
      }
      const http = v.http_evidence || []
      for (const e of http) {
        blocks.push(h('div', { key: 'h' + e.id, className: 'rt-evi' },
          h('div', { className: 'rt-evi-head' },
            e.label || 'HTTP 证据',
            h('span', { className: 'rt-tag' }, (e.method || '') + ' ' + (e.status === null || e.status === undefined ? '' : e.status)),
            h('div', { className: 'rt-spacer' }),
            h('span', { style: { fontWeight: 400, color: 'var(--dsw-alias-label-secondary)' } }, fmt(e.captured_at || e.created_at))),
          e.request ? h('div', null,
            h('div', { className: 'rt-evi-head', style: { borderTop: 'none' } }, '▸ 请求（可直接粘进 Burp Repeater）'),
            h(HttpBlock, { text: e.request, compact: true })) : null,
          e.response ? h('div', null,
            h('div', { className: 'rt-evi-head' }, '▸ 响应'),
            h(HttpBlock, { text: e.response })) : null,
          e.note ? h('pre', { className: 'rt-evi-body', style: { maxHeight: 80 } }, e.note) : null))
      }
      if (blocks.length === 0) {
        blocks.push(h('div', { key: 'none', className: 'rt-kv' }, h('b', null, '证据'),
          h('span', { style: { color: 'var(--dsw-alias-state-error-primary)' } }, '缺失 —— 未验证/无证据的漏洞不计入报告，请补 redteam_http_evidence_add')))
      }
      return h('section', { key: 'eviwrap', className: 'rt-saved-evidence', 'aria-label': '证据记录' },
        h('h3', null, '证据记录'), blocks)
    }

    function FindingsTab(props) {
      const eng = props.engagement
      const refreshKey = props.refreshKey || 0
      const [sev, setSev] = React.useState('')
      const [status, setStatus] = React.useState('')
      const [evidence, setEvidence] = React.useState('')
      const [gained, setGained] = React.useState('')
      const [q, setQ] = React.useState('')
      const [qApplied, setQApplied] = React.useState('')
      const [focusAssetId, setFocusAssetId] = React.useState(props.focusAssetId || null)
      React.useEffect(() => { setFocusAssetId(props.focusAssetId || null) }, [eng, props.focusAssetId])
      const [state, setState] = React.useState({ loading: false, error: null, total: 0, items: [], stats: null })
      const [page, setPage] = React.useState(0)
      const pageSize = 100
      React.useEffect(() => { setPage(0); setOpenId(null) }, [eng, sev, status, evidence, gained, qApplied, focusAssetId])
      const [creds, setCreds] = React.useState([])
      const [accesses, setAccesses] = React.useState([])
      const [files, setFiles] = React.useState([])
      const [openId, setOpenId] = React.useState(null)
      const [msg, setMsg] = React.useState(null)
      /* 子页签：漏洞 / 凭据 / 访问会话（凭据不再铺在漏洞页底部） */
      const [subTab, setSubTab] = React.useState('vulns')
      /* 默认按目标聚合：322 条平铺没法读，先看"哪台被打下什么" */
      const [grouped, setGrouped] = React.useState(true)
      const collapse = useCollapse('findings:' + eng)
      const loadGeneration = React.useRef(0)

      const load = () => {
        const generation = ++loadGeneration.current
        if (!eng) return
        setState((current) => ({ ...current, loading: true, error: null, items: [], total: 0 }))
        api({
          op: 'vulns', engagement: eng, asset_id: focusAssetId || undefined,
          severity: sev || undefined, status: status || undefined,
          evidence: evidence || undefined, gained: gained || undefined,
          q: qApplied || undefined, limit: pageSize, offset: page * pageSize,
        }).then((r) => {
          if (generation !== loadGeneration.current) return
          if (!r || r.ok === false) {
            setState({ loading: false, error: (r && r.error) || '查询失败', total: 0, items: [], stats: null })
            return
          }
          setState({ loading: false, error: null, total: r.total, items: r.items || [], stats: r.stats || null })
        }, (e) => {
          if (generation === loadGeneration.current) setState({ loading: false, error: String((e && e.message) || e), total: 0, items: [], stats: null })
        })
      }
      React.useEffect(() => {
        load()
        return () => { loadGeneration.current += 1 }
      }, [eng, sev, status, evidence, gained, qApplied, page, refreshKey, focusAssetId])
      React.useEffect(() => {
        if (!eng) { setCreds([]); setAccesses([]); setFiles([]); return }
        let active = true
        api({ op: 'credentials', engagement: eng }).then((r) => { if (active) setCreds((r && r.items) || []) }, () => {})
        api({ op: 'access', engagement: eng }).then((r) => { if (active) setAccesses((r && r.items) || []) }, () => {})
        api({ op: 'attackFiles', engagement: eng }).then((r) => { if (active) setFiles((r && r.items) || []) }, () => {})
        return () => { active = false }
      }, [eng, refreshKey])

      const setVulnStatus = (id, next) => {
        setMsg(null)
        api({ op: 'updateVuln', engagement: eng, id: id, patch: { status: next } }).then((r) => {
          if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '更新失败' }); return }
          setMsg({ ok: '已更新为「' + (STATUS_LABEL[next] || next) + '」' })
          load()
        }, (e) => setMsg({ err: String((e && e.message) || e) }))
      }

      const hasStats = Boolean(state.stats?.bySeverity)
      const stats = hasStats ? state.stats : { bySeverity: {}, byStatus: {} }
      const needRestart = state.error !== null && String(state.error).indexOf('unknown op') >= 0

      const allFiles = (files || []).flatMap((g) => (g.files || []).map((f) => Object.assign({ target: g.target }, f)))
      const filesByVuln = new Map()
      const orphanFiles = []
      for (const f of allFiles) {
        const vid = f.vuln_id === null || f.vuln_id === undefined ? null : Number(f.vuln_id)
        if (vid === null) { orphanFiles.push(f); continue }
        if (!filesByVuln.has(vid)) filesByVuln.set(vid, [])
        filesByVuln.get(vid).push(f)
      }

      /* ── 结论行：只给结论，数字点一下就是筛选 ─────────────────────── */
      const concl = (key, label, value, active, onClick) => {
        const count = hasStats ? String(value || 0) : '—'
        return h('span', Object.assign({
          key: key, className: 'rt-concl-i' + (active ? ' on' : ''), title: '点击筛选 / 再点取消',
        }, clickable(onClick, { label: '按「' + label + '」筛选' + (hasStats ? '（' + count + '）' : ''), expanded: active })),
          h('b', null, count), h('span', null, label))
      }
      const conclusion = h('div', { className: 'rt-concl' },
        concl('conf', '已确认', (stats.byStatus.confirmed || 0), status === 'confirmed', () => setStatus((v) => (v === 'confirmed' ? '' : 'confirmed'))),
        concl('exp', '已利用', (stats.byStatus.exploited || 0), status === 'exploited', () => setStatus((v) => (v === 'exploited' ? '' : 'exploited'))),
        concl('crit', '严重', (stats.bySeverity.critical || 0), sev === 'critical', () => setSev((v) => (v === 'critical' ? '' : 'critical'))),
        concl('high', '高危', (stats.bySeverity.high || 0), sev === 'high', () => setSev((v) => (v === 'high' ? '' : 'high'))),
        concl('med', '中危', (stats.bySeverity.medium || 0), sev === 'medium', () => setSev((v) => (v === 'medium' ? '' : 'medium'))),
        concl('evi', '有证据', (stats.withEvidence || 0), evidence === 'present', () => setEvidence((v) => (v === 'present' ? '' : 'present'))),
        concl('missing-evi', '待补证据', Math.max(0, (stats.total || 0) - (stats.withEvidence || 0)), evidence === 'missing', () => setEvidence((v) => (v === 'missing' ? '' : 'missing'))),
        concl('gain', '拿到权限', (stats.withGained || 0), gained === 'present', () => setGained((v) => (v === 'present' ? '' : 'present'))),
        h('div', { className: 'rt-spacer' }),
        h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
          hasStats ? '共 ' + (stats.targetGroups || 0) + ' 个目标'
            : state.loading ? '正在读取统计…' : '统计暂不可用'))

      const head = h('div', { className: 'rt-vrow head' },
        h('span', null, '等级'), h('span', null, '漏洞 / 编号'), h('span', null, '目标'),
        h('span', null, '拿到什么'), h('span', null, '状态'), h('span', null, '置信'))

      /* 单条漏洞（行 + 展开详情），聚合视图与平铺视图共用 */
      const vulnRows = (v, compact) => {
        const out = []
        const gainedList = String(v.gained || '').split(/[、,;，；]/).map((x) => x.trim()).filter(Boolean)
        const open = openId === v.id
        const hasEvidence = !!String(v.evidence || '').trim() || (v.http_evidence || []).some((e) =>
          !!String(e.request || '').trim() || !!String(e.response || '').trim() || !!String(e.note || '').trim())
        out.push(h('div', {
          key: 'v' + v.id, className: 'rt-vrow', role: 'button', tabIndex: 0,
          'aria-expanded': open,
          style: compact ? { cursor: 'pointer', gridTemplateColumns: '58px minmax(0,1fr) 104px 68px' } : { cursor: 'pointer' },
          onClick: () => setOpenId(open ? null : v.id),
          onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenId(open ? null : v.id) } },
        },
          h('span', null, h('span', { className: sevClass(v.severity) }, SEV_LABEL[v.severity] || v.severity)),
          h('span', { title: v.title || '' }, h('span', { className: 'rt-sec-caret' }, open ? '▾' : '▸'), (v.cve ? v.cve + ' ' : '') + (v.title || '')),
          compact ? null : h('span', { className: 'rt-mono', title: v.target || '' }, v.target || v.asset_ip || '—'),
          h('span', { title: v.gained || '' },
            gainedList.length
              ? h('span', { className: 'rt-gain', style: { maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-block' } }, gainedList[0] + (gainedList.length > 1 ? ' +' + (gainedList.length - 1) : ''))
              : h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, '—')),
          h('span', null,
            h('span', { className: 'rt-tag' }, STATUS_LABEL[v.status] || v.status),
            h('span', { className: 'rt-tag' + (hasEvidence ? '' : ' rt-tag-warn'),
              title: hasEvidence ? '已记录文本或 HTTP 证据' : '尚未记录有效证据',
              style: { marginLeft: 4 } }, hasEvidence ? '有证据' : '待补证据')),
          compact ? null : h('span', null, v.confidence === null || v.confidence === undefined ? '—' : Math.round(v.confidence * 100) + '%')))
        if (openId !== v.id) return out
        out.push(h('div', {
          key: 'vd' + v.id, className: 'rt-vrow',
          style: { cursor: 'default', gridTemplateColumns: '1fr' },
        }, h('div', { className: 'rt-vdetail' },
          h('div', { className: 'rt-kv' }, h('b', null, '拿到什么'),
            gainedList.length
              ? h('span', null, gainedList.map((g, gi) => h('span', { key: 'g' + gi, className: 'rt-gain', style: { marginRight: 6 } }, g)))
              : h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } },
                  '未记录 —— 拿到权限/成果后请用 redteam_vuln_update 补 gained（例：服务器权限、内网隧道、后台管理员账号）')),
          h('div', { className: 'rt-kv' }, h('b', null, '目标'), h('span', { className: 'rt-mono', style: { wordBreak: 'break-all' } }, v.target || '—')),
          h('div', { className: 'rt-kv' }, h('b', null, '资产'), h('span', null, (v.asset_ip || '—') + ' · ' + (v.segment_cidr || ''))),
          h('div', { className: 'rt-kv' }, h('b', null, '来源'), h('span', null, (v.source || '—') + ' · ' + (v.found_by_agent || '—') + ' · ' + fmt(v.found_at))),
          detailEvidence(v),
          (() => {
            const mine = filesByVuln.get(Number(v.id)) || []
            return h('div', { className: 'rt-kv' }, h('b', null, '攻击文件'),
              mine.length
                ? h('span', null, mine.map((f, fi) => h('div', { key: 'af' + fi, style: { marginBottom: 3 } },
                    '· ' + (f.kind ? '[' + f.kind + '] ' : '') + (f.name || '(未命名)')
                    + (f.description ? ' — ' + f.description : ''),
                    h('div', { className: 'rt-mono', style: { fontSize: 11, marginLeft: 12, color: 'var(--dsw-alias-label-secondary)', overflowWrap: 'anywhere' } }, f.path || ''))))
                : h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } },
                    '（无）用 redteam_attack_file_add 把这条漏洞打通的脚本/马/EXP 归档，并带上 vuln_id'))
          })(),
          h('div', { className: 'rt-actions' },
            h('button', { className: 'rt-btn', onClick: (e) => { e.stopPropagation(); setVulnStatus(v.id, 'confirmed') } }, '确认'),
            h('button', { className: 'rt-btn', onClick: (e) => { e.stopPropagation(); setVulnStatus(v.id, 'exploited') } }, '已利用'),
            h('button', { className: 'rt-btn', onClick: (e) => { e.stopPropagation(); setVulnStatus(v.id, 'false-positive') } }, '误报'),
            h('button', { className: 'rt-btn', onClick: (e) => { e.stopPropagation(); setVulnStatus(v.id, 'fixed') } }, '已修复')))))
        return out
      }

      const rows = []
      if (grouped) {
        /* 按目标聚合成组：先看"哪台被打下什么"，再点进去看具体漏洞 */
        const groups = new Map()
        for (const v of state.items) {
          const key = targetKeyOf(v)
          if (!groups.has(key)) groups.set(key, [])
          groups.get(key).push(v)
        }
        const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 }
        const list = Array.from(groups.entries()).map(([key, vs]) => ({
          key,
          vulns: vs,
          top: vs.slice().sort((a, b) => (SEV_RANK[a.severity] ?? 9) - (SEV_RANK[b.severity] ?? 9))[0],
          gained: Array.from(new Set(vs.flatMap((v) => String(v.gained || '').split(/[、,;，；]/).map((x) => x.trim()).filter(Boolean)))),
          exploited: vs.filter((v) => v.status === 'exploited').length,
        })).sort((a, b) => (SEV_RANK[a.top.severity] ?? 9) - (SEV_RANK[b.top.severity] ?? 9) || b.vulns.length - a.vulns.length)
        for (const g of list) {
          const key = 'target:' + g.key
          const defOpen = false
          rows.push(h(Section, {
            key: 'sec:' + g.key, tone: 'target',
            title: g.key,
            count: g.vulns.length + ' 个漏洞',
            sub: [
              SEV_LABEL[g.top.severity] || g.top.severity,
              g.exploited ? '已利用 ' + g.exploited : null,
              g.top.asset_ip && g.top.asset_ip !== g.key ? '资产 ' + g.top.asset_ip : null,
            ].filter(Boolean).join(' · '),
            right: g.gained.length
              ? g.gained.slice(0, 2).join(' / ') + (g.gained.length > 2 ? ' +' + (g.gained.length - 2) : '')
              : '未记录权限',
            open: collapse.isOpen(key, defOpen),
            onToggle: collapse.toggle(key, defOpen),
          }, g.vulns.map((v) => vulnRows(v, true))))
        }
        if (!list.length && !state.loading && !state.error) {
          rows.push(h('div', { key: 'none', className: 'rt-empty' }, '暂无漏洞记录'))
        }
      } else {
        for (const v of state.items) rows.push(...vulnRows(v))
      }

      const toolbar = h('div', { className: 'rt-toolbar', role: 'group', 'aria-label': '筛选漏洞记录' },
        h('input', {
          className: 'rt-input rt-findings-query', 'aria-label': '搜索漏洞记录', placeholder: '搜索标题 / CVE / 目标（回车）',
          value: q, onChange: (e) => setQ(e.target.value),
          onKeyDown: (e) => { if (e.key === 'Enter') setQApplied(q) },
        }),
        h('button', { className: 'rt-btn', onClick: () => setQApplied(q) }, '搜索'),
        h('select', { className: 'rt-input', 'aria-label': '漏洞等级', value: sev, onChange: (e) => setSev(e.target.value) },
          h('option', { value: '' }, '全部等级'),
          h('option', { value: 'critical' }, '严重'),
          h('option', { value: 'high' }, '高危'),
          h('option', { value: 'medium' }, '中危'),
          h('option', { value: 'low' }, '低危'),
          h('option', { value: 'info' }, '信息')),
        h('select', { className: 'rt-input', 'aria-label': '漏洞状态', value: status, onChange: (e) => setStatus(e.target.value) },
          h('option', { value: '' }, '全部状态'),
          h('option', { value: 'candidate' }, '待验证'),
          h('option', { value: 'confirmed' }, '已确认'),
          h('option', { value: 'exploited' }, '已利用'),
          h('option', { value: 'false-positive' }, '误报'),
          h('option', { value: 'fixed' }, '已修复')),
        h('select', { className: 'rt-input', 'aria-label': '证据筛选', value: evidence, onChange: (e) => setEvidence(e.target.value) },
          h('option', { value: '' }, '全部证据'),
          h('option', { value: 'present' }, '有证据'),
          h('option', { value: 'missing' }, '待补证据')),
        (sev || status || evidence || gained || qApplied) ? h('button', {
          className: 'rt-btn', type: 'button',
          onClick: () => { setSev(''); setStatus(''); setEvidence(''); setGained(''); setQ(''); setQApplied('') },
        }, '清除筛选') : null)

      const credSection = h('div', null,
        h('div', { className: 'rt-section' }, '凭据 · ' + creds.length + (creds.length ? '（明文直显，注意屏幕分享/录屏）' : '')),
        creds.length
          ? h('div', { style: { padding: '4px 10px 0' } }, creds.map((c) => h('div', { key: 'c' + c.id, className: 'rt-cred' },
              h('div', { className: 'rt-cred-head' },
                h('span', { className: 'rt-cred-host' }, c.host),
                c.username ? h('span', { className: 'rt-tag' }, c.username) : null,
                h('span', { className: 'rt-tag rt-tag-passive' }, c.secret_type || 'password'),
                c.privilege ? h('span', { className: 'rt-tag rt-tag-active' }, c.privilege) : null,
                h('div', { className: 'rt-spacer' }),
                h('button', {
                  className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 },
                  onClick: (e) => { e.stopPropagation(); copyText(String(c.secret_value || '')) },
                }, '复制')),
              c.secret_value
                ? h('div', { className: 'rt-secret', title: '点击可全选' }, c.secret_value)
                : h('div', { className: 'rt-secret-none' }, '未记明文 —— 请用 redteam_credential_add 的 secret_value 补上，面板才能直显'),
              h('div', { className: 'rt-cred-meta' },
                [c.source ? '来源 ' + c.source : null,
                  c.tool ? '工具 ' + c.tool : null,
                  c.secret_ref ? '证据 ' + c.secret_ref : null,
                  c.found_by_agent ? 'by ' + c.found_by_agent : null,
                  c.found_at ? fmt(c.found_at) : null].filter(Boolean).join(' · ')),
              c.note ? h('div', { className: 'rt-cred-meta' }, '备注：' + c.note) : null)))
          : h('div', { className: 'rt-empty' }, '暂无凭据（拿到口令/密钥/Hash 后用 redteam_credential_add 落库，秒级可复用）'))

      const accessSection = h('div', null,
        h('div', { className: 'rt-section' }, '已获得访问会话 · ' + accesses.length),
        accesses.length
          ? accesses.map((a) => h('div', { key: 'a' + a.id, className: 'rt-vrow', style: { cursor: 'default', gridTemplateColumns: '1fr 110px 80px 80px 1fr' } },
              h('span', { className: 'rt-mono' }, a.host),
              h('span', null, a.username || '—'),
              h('span', null, h('span', { className: 'rt-tag rt-tag-active' }, a.method || '—')),
              h('span', null, a.privilege || '—'),
              h('span', { className: 'rt-mono', title: a.session_ref || '' }, a.session_ref || '—')))
          : h('div', { className: 'rt-empty' }, '暂无'))

      const subTabBtn = (key, label, n) => h('span', Object.assign({
        className: 'rt-subtab' + (subTab === key ? ' on' : ''),
      }, clickable(() => setSubTab(key), { label: label + '（' + n + '）', expanded: subTab === key })),
      label + ' ' + n)

      return h('div', { className: 'rt-main rt-reading-page rt-findings-page' },
        h('header', { className: 'rt-reading-header' },
          h('h2', { className: 'rt-reading-title' }, '漏洞与证据'),
          h('div', { className: 'rt-findings-tools' }, conclusion, toolbar,
            h('div', { className: 'rt-note' }, '统计显示当前靶标全量记录。筛选和分页作用于漏洞列表。'))),
        focusAssetId ? h('div', { className: 'rt-card', role: 'status' },
          '正在查看 DSH 资产 #' + focusAssetId + ' 的本地漏洞记录；不等于 ARTEX 来源漏洞已验证。',
          h('button', { className: 'rt-btn', type: 'button', onClick: () => setFocusAssetId(null) }, '显示全部漏洞'),
          h('button', { className: 'rt-btn', type: 'button', onClick: () => setUI({ tab: 'artex', focus: null }) }, '返回 ARTEX')) : null,
        h('div', { className: 'rt-subtabs' },
          subTabBtn('vulns', '漏洞', state.loading ? '…' : state.error ? '—' : state.total || 0),
          subTabBtn('files', '攻击文件', allFiles.length),
          subTabBtn('creds', '凭据', creds.length),
          subTabBtn('access', '访问会话', accesses.length),
          h('div', { className: 'rt-spacer' }),
          grouped ? h('button', {
            className: 'rt-btn', title: '展开所有目标',
            onClick: () => collapse.setAll((state.items || []).map((v) => 'target:' + targetKeyOf(v)), true),
          }, '全部展开') : null,
          grouped ? h('button', {
            className: 'rt-btn', title: '收起所有目标',
            onClick: () => collapse.setAll((state.items || []).map((v) => 'target:' + targetKeyOf(v)), false),
          }, '全部收起') : null,
          h('button', {
            className: 'rt-btn' + (grouped ? ' rt-btn-primary' : ''),
            title: grouped ? '当前：按目标聚合（先看哪台被打下什么）' : '当前：平铺每条漏洞',
            onClick: () => setGrouped((g) => !g),
          }, grouped ? '按目标聚合' : '平铺列表')),
        msg ? h('div', { className: msg.err ? 'rt-err' : 'rt-foot' }, msg.err || msg.ok) : null,
        state.loading && subTab === 'vulns' ? h('div', { className: 'rt-foot', role: 'status' }, '正在筛选漏洞记录…') : null,
        needRestart ? h('div', { className: 'rt-empty' }, '该模块的宿主代码已更新，需重启一次当前宿主（官方 exe / 社区版 / dsh web）后生效') : null,
        state.error && !needRestart ? h('div', { className: 'rt-err' }, state.error) : null,
        subTab === 'files'
          ? h('div', { className: 'rt-body', style: { overflow: 'auto' } },
              h('div', { className: 'rt-hint', style: { marginBottom: 8 } },
                '攻击文件按靶标目录组织（原「攻击文件」页签）；每条漏洞的关联文件也能在该漏洞详情里直接看到。'
                + (orphanFiles.length ? ' 目前有 ' + orphanFiles.length + ' 个文件没挂 vuln_id，建议补上以便与漏洞对应。' : '')),
              h(AttackFilesTab, { engagement: eng, refreshKey: refreshKey }))
          : subTab === 'creds'
          ? h('div', { className: 'rt-body', style: { overflow: 'auto' } }, credSection)
          : subTab === 'access'
            ? h('div', { className: 'rt-body', style: { overflow: 'auto' } }, accessSection)
            : h('div', { className: 'rt-table rt-reading-content rt-finding-list',
                role: 'region', 'aria-label': '漏洞记录列表', tabIndex: 0, 'aria-busy': state.loading },
              grouped ? null : head, rows,
              !grouped && !state.loading && !state.items.length && !state.error
                ? h('div', { className: 'rt-empty' }, '暂无漏洞记录') : null),
        subTab === 'vulns' ? pageControls(state.total, page, pageSize, setPage) : null)
    }

    /* ---------------------------------------------------------- 攻击链 */
    const STAGE_LABEL = { recon: '信息收集', vuln: '漏洞发现', exploit: '漏洞利用', access: '获得权限', pivot: '内网突破', data: '敏感数据', other: '其他' }

    /* ---------------------------------------------------------- 攻击链（五阶段） */
    /**
     * 按攻击面位置串成一条链：
     * ① 信息收集 → ② 互联网资产权限 → ③ 边界突破 → ④ 内网资产权限 → ⑤ 靶标权限。
     * 每阶段只讲两件事：这一步拿到多少分（累计多少）、涉及的资产/隧道是哪些。
     * A = 竖向链（详细）；B = 横向链（一屏看完）。
     */
    function ChainTab(props) {
      const eng = props.engagement
      const refreshKey = props.refreshKey || 0
      const [data, setData] = React.useState(null)
      const [err, setErr] = React.useState(null)
      const [loading, setLoading] = React.useState(false)
      const [view, setView] = React.useState('A')
      const [openId, setOpenId] = React.useState(null)

      const load = () => {
        if (!eng) return
        setLoading(true)
        api({ op: 'scoreChain', engagement: eng }).then((r) => {
          setLoading(false)
          if (!r || r.ok === false) { setErr((r && r.error) || '读取失败'); return }
          setErr(null); setData(r)
        }, (e) => { setLoading(false); setErr(String((e && e.message) || e)) })
      }
      React.useEffect(load, [eng, refreshKey])

      const stages = (data && data.stages) || []
      const summary = (data && data.summary) || null
      const toggle = (id) => setOpenId((cur) => (cur === id ? null : id))
      const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥']

      /* 单次得分的详情 */
      const hitDetail = (x) => h('div', { className: 'rt-flow-detail' },
        h('div', { className: 'rt-kv' }, h('b', null, '目标'), h('span', { className: 'rt-mono', style: { wordBreak: 'break-all' } }, x.target || '—')),
        x.asset_ip ? h('div', { className: 'rt-kv' }, h('b', null, '资产'), h('span', { className: 'rt-mono' }, x.asset_ip)) : null,
        x.vuln_title ? h('div', { className: 'rt-kv' }, h('b', null, '利用漏洞'), h('span', null, [x.vuln_cve, x.vuln_title].filter(Boolean).join(' '))) : null,
        h('div', { className: 'rt-kv' }, h('b', null, '次数'), h('span', null,
          '同类第 ' + x.nth_of_point + ' 次 · +' + (x.points || 0) + ' 分')),
        h('div', { className: 'rt-kv' }, h('b', null, '记录'), h('span', null, fmt(x.recorded_at) + (x.recorded_by ? ' · ' + x.recorded_by : ''))),
        x.evidence ? h(Clip, { label: '结果与证据', text: x.evidence }) : null)

      const hitRow = (x) => h('div', {
        key: 'h' + x.id,
        className: 'rt-ap-hit' + (openId === x.id ? ' open' : ''),
        role: 'button', tabIndex: 0,
        onClick: () => toggle(x.id),
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(x.id) } },
      },
        h('div', { className: 'rt-ap-hit-head' },
          h('span', { className: 'rt-ap-pts' + (x.counted ? '' : ' uncounted'), title: x.capped_reason || undefined },
            '+' + (x.counted ? (x.points || 0) : 0)),
          h('span', { className: 'rt-ap-hit-name' }, x.point_name),
          x.capped ? h('span', { className: 'rt-tag rt-tag-warn', title: x.capped_reason || '同一资产同一端口只算分值最高的一条' }, '服务已拿满 · 不计分') : null,
          x.nth_of_point > 1 ? h('span', { className: 'rt-ap-nth' }, '第 ' + x.nth_of_point + ' 次') : null,
          h('span', { className: 'rt-ap-hit-target' }, x.target || x.asset_ip || '—')),
        x.action
          ? h('div', { className: 'rt-ap-act' + (x.action_inferred ? ' inferred' : '') },
              '动作：' + (x.action.title || '（未命名步骤）') + (x.action_inferred ? '（推断）' : ''))
          : null,
        openId === x.id ? hitDetail(x) : null)

      /* 资产行（信息收集阶段 / 各阶段涉及资产） */
      const assetRow = (a) => h('div', { key: 'a' + a.id, className: 'rt-ap-asset' },
        h('span', { className: 'rt-scope rt-scope-' + (a.scope === 'internal' ? 'internal' : 'external') },
          a.scope === 'internal' ? '内' : '外'),
        h('span', { className: 'rt-mono', style: { fontWeight: 600 } }, a.ip),
        a.segment_cidr ? h('span', { className: 'rt-ap-nth' }, a.segment_cidr) : null,
        h('span', { className: 'rt-ap-nth' }, '端口 ' + (a.open_ports || 0)),
        a.vulns ? h('span', { className: 'rt-ap-nth' }, '漏洞 ' + a.vulns) : null,
        a.priority ? h('span', { className: 'rt-tag' }, '易打 ' + a.priority) : null,
        h('div', { className: 'rt-spacer' }),
        h('span', { className: 'rt-ap-pts' }, '+' + (a.points || 0) + ' 分'),
        h('span', { className: 'rt-ap-nth' }, (a.hits || 0) + ' 次'))

      /* 攻击链只讲"打到哪了、拿了多少分"：不展示打法要点与工具清单，
         那些是执行细节，混在链路里会淹没得分与资产信息。 */

      /* ── A：竖向攻击链 ─────────────────────────────────────────── */
      const stageA = (st, i) => {
        const isRecon = st.code === 'recon'
        const body = []
        if (isRecon) {
          body.push(h('div', { key: 'at', className: 'rt-ap-sub' }, '拿到分数的资产 · ' + st.assetCount + ' 台'))
          body.push(h('div', { key: 'al', className: 'rt-ap-assets' },
            st.assets.length ? st.assets.map(assetRow) : h('div', { className: 'rt-ap-none' }, '还没有产生得分的资产')))
        } else {
          body.push(h('div', { key: 'ht', className: 'rt-ap-sub' },
            '本阶段命中 ' + st.hits + ' 次' + (st.points ? ' · +' + st.points + ' 分' : '')))
          body.push(h('div', { key: 'hl', className: 'rt-ap-hits' },
            st.items.length ? st.items.map(hitRow) : h('div', { className: 'rt-ap-none' }, '本阶段还没有得分')))
          if (st.code === 'boundary') {
            const selfOnly = (st.tunnels_self_only || []).length
            body.push(h('div', { key: 'tt', className: 'rt-ap-sub' },
              '已标记目标侧的通道 · ' + st.tunnels.length + ' 条' + (selfOnly ? '（另有 ' + selfOnly + ' 条自建代理，仅作连接资源）' : '')))
            if (selfOnly && st.tunnels.length === 0) {
              body.push(h('div', { key: 'tw', className: 'rt-ap-none' },
                '这些代理仍可正常登记和测试连接；当前没有已标记目标侧的通道，不能仅凭自建代理认定已突破目标边界。'))
            }
            body.push(h('div', { key: 'tl', className: 'rt-ap-tunnels' },
              st.tunnels.length
                ? st.tunnels.map((t) => h('div', { key: 't' + t.id, className: 'rt-ap-tunnel' },
                    h('span', { className: 'rt-tag rt-tag-passive' }, t.kind || 'tunnel'),
                    h('span', { className: 'rt-mono', style: { fontWeight: 600 } }, t.listen || '—'),
                    h('span', {
                      className: 'rt-tag ' + (t.status === 'active' ? 'rt-tag-live' : ''),
                      style: t.status === 'active' ? {} : { opacity: .7 },
                    }, t.status === 'active' ? '可用' : (t.status || '未知')),
                    h('span', { className: 'rt-ap-nth', style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } },
                      '可达 ' + (t.reach || '—'))))
                : h('div', { className: 'rt-ap-none' }, '暂无已标记目标侧的通道（其他代理仍可在“入口”页查看）')))
          }
          if (st.assets.length && st.code !== 'boundary') {
            body.push(h('div', { key: 'at', className: 'rt-ap-sub' }, '涉及资产 · ' + st.assetCount + ' 台'))
            body.push(h('div', { key: 'al', className: 'rt-ap-assets' }, st.assets.map(assetRow)))
          }
        }

        return h('div', { key: 'st' + st.code, className: 'rt-ap-stage' },
          h('div', { className: 'rt-ap-head', style: { borderLeftColor: st.color } },
            h('span', { className: 'rt-ap-no', style: { background: st.color } }, CIRCLED[i] || ('0' + (i + 1))),
            h('span', { className: 'rt-ap-name' }, st.name),
            st.subtitle ? h('span', { className: 'rt-ap-en' }, st.subtitle) : null,
            h('div', { className: 'rt-spacer' }),
            st.points > 0 ? h('span', { className: 'rt-ap-pts', style: { background: st.color + '22', color: st.color, borderColor: st.color + '66' } }, '+' + st.points) : null,
            h('span', { className: 'rt-ap-cum' }, '累计 ' + st.cumulative + ' 分')),
          h('div', { className: 'rt-ap-goal', style: { borderLeftColor: st.color } },
            h('span', { className: 'rt-ap-goal-tag', style: { color: st.color, borderColor: st.color + '66' } }, '阶段目标'),
            h('span', null, st.goal)),
          h('div', { className: 'rt-ap-result', style: { borderLeftColor: st.color } }, body),
          i < stages.length - 1
            ? h('div', { className: 'rt-ap-trans' },
                h('span', { className: 'rt-flow-arrow' }, '▼'),
                st.transition ? h('span', { className: 'rt-ap-trans-t' }, st.transition) : null,
                h('span', { className: 'rt-ap-trans-t', style: { marginLeft: 'auto' } }, '累计 ' + st.cumulative + ' 分'))
            : h('div', { className: 'rt-ap-trans' },
                h('span', { className: 'rt-flow-arrow' }, '▼'),
                h('span', { className: 'rt-ap-trans-t' }, '合计 ' + ((summary && summary.points) || 0) + ' 分')))
      }

      /* ── B：横向攻击链（一屏看完） ─────────────────────────────── */
      const stageB = (st, i) => h('div', { key: 'c' + st.code, className: 'rt-ap-col' },
        i > 0 ? h('span', { className: 'rt-ap-col-arrow' }, '▶') : null,
        h('div', { className: 'rt-hcol', style: { borderTopColor: st.color } },
          h('div', { className: 'rt-ap-head', style: { borderLeftColor: st.color, padding: '5px 8px' } },
            h('span', { className: 'rt-ap-no', style: { background: st.color, width: 16, height: 16, fontSize: 10 } }, String(i + 1)),
            h('span', { className: 'rt-ap-name', style: { fontSize: 12 } }, st.name),
            h('div', { className: 'rt-spacer' }),
            h('span', { className: 'rt-ap-cum', style: { fontWeight: 700 } }, st.cumulative)),
          h('div', { className: 'rt-hcol-goal', title: st.goal }, st.goal),
          h('div', { className: 'rt-hcol-body' },
            st.code === 'boundary'
              ? h('div', null,
                  h('div', { className: 'rt-hcol-hit' }, h('span', { className: 'rt-hcol-pts' }, '+' + st.points), h('span', { className: 'rt-hcol-name' }, '隧道 ' + st.tunnels.length + ' 条')),
                  st.tunnels.slice(0, 3).map((t) => h('div', { key: 't' + t.id, className: 'rt-hcol-sub' }, '▸ ' + (t.kind || '') + ' ' + (t.listen || ''))))
              : st.code === 'recon'
                ? h('div', null,
                    h('div', { className: 'rt-hcol-hit' }, h('span', { className: 'rt-hcol-pts' }, st.assetCount), h('span', { className: 'rt-hcol-name' }, '台资产拿到分')),
                    st.assets.slice(0, 6).map((a) => h('div', { key: 'a' + a.id, className: 'rt-hcol-sub', title: a.ip + '  +' + a.points + ' 分' },
                      (a.scope === 'internal' ? '内 ' : '外 ') + a.ip + '  +' + a.points)))
                : h('div', null,
                    h('div', { className: 'rt-hcol-hit' }, h('span', { className: 'rt-hcol-pts' }, '+' + st.points), h('span', { className: 'rt-hcol-name' }, st.hits + ' 次命中')),
                    st.items.slice(0, 6).map((x) => h('div', { key: 'c' + x.id, className: 'rt-hcol-sub', title: x.point_name + '  ' + (x.target || '') },
                      h('span', { className: 'rt-hcol-pts' }, '+' + x.points), h('span', { className: 'rt-hcol-name' }, x.point_name))),
                    st.items.length > 6 ? h('div', { className: 'rt-hcol-none' }, '…另有 ' + (st.items.length - 6) + ' 次') : null,
                    st.assetCount ? h('div', { className: 'rt-hcol-none' }, '涉及 ' + st.assetCount + ' 台资产') : null))))

      return h('div', { className: 'rt-main' },
        h('div', { className: 'rt-toolbar' },
          h('span', { style: { fontWeight: 600 } }, '攻击链'),
          h('span', { className: 'rt-tag', style: { fontSize: 10.5 } }, '信息收集 → 互联网资产权限 → 边界突破 → 内网资产权限 → 靶标权限'),
          summary ? h('span', { className: 'rt-tag rt-tag-live' }, '总分 ' + summary.points + ' 分') : null,
          h('div', { className: 'rt-spacer' }),
          h('button', { className: 'rt-btn' + (view === 'A' ? ' rt-btn-primary' : ''), title: '竖向攻击链：逐阶段向下看细节', onClick: () => setView('A') }, '链路 A'),
          h('button', { className: 'rt-btn' + (view === 'B' ? ' rt-btn-primary' : ''), title: '横向攻击链：一屏看完五个阶段', onClick: () => setView('B') }, '链路 B'),
          h('button', { className: 'rt-btn', disabled: loading, onClick: load }, loading ? '加载中…' : '刷新')),
        err ? h('div', { className: 'rt-err' }, err) : null,
        !stages.length && !err && data !== null
          ? h('div', { className: 'rt-empty' }, '还没有得分记录。拿到成果后用 redteam_score_hit 记分，这条链才会长出来。')
          : view === 'A'
            ? h('div', { className: 'rt-ap' }, stages.map(stageA))
            : h('div', { className: 'rt-ap-h' }, stages.map(stageB)))
    }

    /* ---------------------------------------------------------- 得分复现报告 */
    /**
     * 报告分组兜底：host 只给平铺条目时，用 scoreChain 的阶段信息把条目按攻击链顺序分组。
     * 依据是两边共同的 score_hit id —— scoreChain 的每条 item 都带 stage_code，
     * scoreReport 的每条 item 带同样的 id。这样即使 host 侧版本较旧或阶段行缺失，
     * 报告页也能正常显示，而不是误报"还没有可交付的成果"。
     */
    function groupByStage(reportItems, chain) {
      const byId = new Map((reportItems || []).map((x) => [x.id, x]))
      const groups = []
      const stageList = (chain && chain.stages) || []
      stageList.forEach((st, si) => {
        const items = (st.items || []).map((x) => byId.get(x.id)).filter(Boolean)
        if (items.length === 0) return
        groups.push({ code: st.code, name: st.name, color: st.color || '#64748b',
          ordinal: st.ordinal || si + 1, points: st.points || 0, cumulative: st.cumulative || 0, items })
      })
      /* scoreChain 完全没有阶段信息时，至少把得分归到「其他」，不要让条目凭空消失 */
      const grouped = new Set(groups.reduce((acc, g) => acc.concat(g.items.map((x) => x.id)), []))
      const rest = (reportItems || []).filter((x) => !grouped.has(x.id))
      if (rest.length > 0) {
        groups.push({ code: 'other', name: '其他得分', color: '#64748b', ordinal: groups.length + 1,
          points: rest.reduce((n, x) => n + (x.counted ? x.points : 0), 0),
          cumulative: 0, items: rest })
      }
      return groups
    }

    function ReportTab(props) {
      const eng = props.engagement
      const refreshKey = props.refreshKey || 0
      const [data, setData] = React.useState(null)
      const [err, setErr] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [msg, setMsg] = React.useState(null)
      /* 报告按阶段折叠：默认全开，折叠状态按靶标记住（阶段多时便于逐段交付） */
      const collapse = useCollapse('report:' + eng)

      const load = () => {
        if (!eng) return
        setBusy(true); setMsg(null)
        api({ op: 'scoreReport', engagement: eng }).then((r) => {
          if (!r || r.ok === false) { setBusy(false); setErr((r && r.error) || '生成失败'); return }
          /* 老 host 只给平铺条目、不给阶段分组（或阶段行缺失）：自己按攻击链分组，
             否则报告页会误报"还没有可交付的成果"。分组数据取自 scoreChain。 */
          if ((!r.stages || r.stages.length === 0) && (r.items || []).length > 0) {
            api({ op: 'scoreChain', engagement: eng }).then((c) => {
              setBusy(false); setErr(null); setData(Object.assign({}, r, { stages: groupByStage(r.items, c) }))
            }, () => { setBusy(false); setErr(null); setData(r) })
            return
          }
          setBusy(false); setErr(null); setData(r)
        }, (e) => { setBusy(false); setErr(String((e && e.message) || e)) })
      }
      React.useEffect(load, [eng, refreshKey])

      /* 复制结果必须是真实的：clipboard API 失败时（非安全上下文/失焦/被拒）要如实提示，
         否则用户以为复制成功、粘到 Yakit 里是空的。 */
      const copy = (text, label) => copyWithFeedback(text, label, (okFlag, message) => {
        setMsg(okFlag ? { ok: message } : { err: message })
      })
      const download = (text, label) => {
        try {
          const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = 'report-' + String(label || 'score').replace(/[^\w.\-]/g, '_') + '.md'
          a.click()
          URL.revokeObjectURL(url)
          setMsg({ ok: '已下载：' + label })
        } catch (e) { setMsg({ err: '下载失败：' + ((e && e.message) || e) }) }
      }

      const items = (data && data.items) || []
      const stages = (data && data.stages) || []
      const summary = (data && data.summary) || null
      const mdText = (data && data.markdown) || ''
      const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳']

      /* 每项一条，平铺不折叠：目标 → 拿到什么 → 复现请求（可直接粘进 Yakit）→ 响应 */
      const card = (x) => h('div', { key: 'r' + x.id, className: 'rt-rep' },
        h('div', { className: 'rt-rep-head' },
          h('span', { className: 'rt-rep-idx' }, String(x.seq)),
          h('span', { className: 'rt-rep-name' }, x.point_name),
          h('span', { className: 'rt-flow-pts' }, '+' + x.points + ' 分'),
          x.nth_of_point > 1 ? h('span', { className: 'rt-tag' }, '同类第 ' + x.nth_of_point + ' 次') : null,
          h('div', { className: 'rt-spacer' }),
          h('button', {
            className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 },
            onClick: () => copy((x.requests || []).map((v) => v.request || '').filter(Boolean).join('\n\n'), '第 ' + x.seq + ' 项请求'),
          }, '复制请求')),
        h('div', { className: 'rt-rep-meta' },
          h('span', null, h('b', null, '目标 ')), h('span', { className: 'rt-mono' }, x.target || x.asset_ip || '—')),
        x.gained ? h('div', { className: 'rt-rep-meta' }, h('b', null, '拿到 '), h('span', null, x.gained)) : null,
        x.vuln ? h('div', { className: 'rt-rep-meta' }, h('b', null, '利用漏洞 '),
          h('span', null, [x.vuln.cve, x.vuln.title].filter(Boolean).join(' '))) : null,
        x.evidence ? h('div', { className: 'rt-rep-meta' }, h('b', null, '结果 '),
          h('span', null, String(x.evidence).replace(/\n+/g, ' '))) : null,
        x.recorded_at ? h('div', { className: 'rt-rep-meta' }, h('b', null, '取得时间 '),
          h('span', null, fmt(x.recorded_at) + (x.recorded_by ? '（' + (ROLE_LABEL[x.recorded_by] || x.recorded_by) + '）' : ''))) : null,
        h(ShotStrip, { eng: eng, shots: x.shots, total: x.shot_total, title: '证据截图' }),
        /* ── 复现步骤：动作记录（含实际命令与回显）+ 凭据 + 隧道 + WebShell ─────
           报告的交付价值全在这块：账号密码怎么来的、隧道怎么搭的，用户照着就能复现。 */
        h('details', { className: 'rt-rep-trace', open: x.incomplete === true || (x.steps || []).length === 0 },
          h('summary', { className: 'rt-rep-trace-head', style: { cursor: 'pointer' } },
            h('span', { className: 'rt-rep-trace-title' }, '复现步骤（点击展开）'),
            (x.steps || []).length ? h('span', { className: 'rt-tag' }, (x.steps || []).length + ' 个动作') : null,
            (x.credentials || []).length ? h('span', { className: 'rt-tag' }, (x.credentials || []).length + ' 条凭据') : null,
            (x.tunnels || []).length ? h('span', { className: 'rt-tag' }, (x.tunnels || []).length + ' 条隧道') : null,
            x.incomplete ? h('span', { className: 'rt-tag rt-tag-warn' }, '复现材料待补') : h('span', { className: 'rt-tag rt-tag-live' }, '可复现')),
          h('div', { style: { paddingTop: 6 } },
          x.how ? h('div', { className: 'rt-rep-trace-how' }, x.how) : null,
          (x.steps || []).length === 0
            ? h('div', { className: 'rt-rep-missing' },
                '⚠️ 没有关联的攻击步骤：说不清这一步是怎么做的。请用 redteam_chain_add 补上动作（title / detail / tool / result），记分时也可以带 point_code + evidence 一次完成。')
            : (x.steps || []).map((s, si) => h('div', { key: 's' + s.id, className: 'rt-rep-step' },
                h('div', { className: 'rt-rep-step-head' },
                  h('span', { className: 'rt-rep-step-no' }, String(si + 1)),
                  h('span', { className: 'rt-rep-step-title' }, s.title || '(未命名动作)'),
                  s.agent ? h('span', { className: 'rt-tag' }, ROLE_LABEL[s.agent] || s.agent) : null,
                  s.stage_code ? h('span', { className: 'rt-tag' }, s.stage_code) : null,
                  s.inferred ? h('span', { className: 'rt-tag' }, '按同资产推断') : null,
                  h('div', { className: 'rt-spacer' }),
                  s.recorded_at ? h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, fmt(s.recorded_at)) : null),
                s.detail ? h('div', { className: 'rt-rep-step-detail' }, s.detail) : null,
                h('div', { className: 'rt-rep-step-cmd' },
                  h('b', null, '执行 '),
                  s.tool
                    ? h('span', { className: 'rt-mono' }, s.tool)
                    : h('span', { style: { color: 'var(--dsw-alias-state-warn-primary, #f59e0b)' } }, '未记录实际命令（redteam_chain_add 的 tool）')),
                s.tool ? h('div', { style: { marginTop: 3 } },
                  h('button', {
                    className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 },
                    onClick: () => copy(String(s.tool), '第 ' + (si + 1) + ' 步命令'),
                  }, '复制命令')) : null,
                s.result ? h('div', { className: 'rt-rep-step-result' }, h('b', null, '结果 '), String(s.result).replace(/\n+/g, ' ')) : null,
                s.evidence_ref ? h('div', { className: 'rt-rep-step-result' }, h('b', null, '证据 '), h('span', { className: 'rt-mono' }, s.evidence_ref)) : null)),
          /* 账号密码怎么来的：凭据的来源 + 取得方式 */
          (x.credentials || []).length
            ? h('div', { className: 'rt-rep-src' },
                h('div', { className: 'rt-rep-src-title' }, '拿到的凭据（来源可追溯）'),
                (x.credentials || []).map((c) => h('div', { key: 'c' + c.id, className: 'rt-kv' },
                  h('b', { className: 'rt-mono', style: { minWidth: 120 } }, c.host || '—'),
                  h('span', null, (c.username || '(无用户名)') + ' / ' + (c.secret_type || 'password')
                    + (c.privilege ? ' · 权限 ' + c.privilege : '')
                    + ' · 来源 ' + (c.source || '未标注')
                    + (c.tool ? ' · 取得方式 ' + String(c.tool).replace(/\n+/g, ' ').slice(0, 160) : '')))))
            : null,
          /* 隧道怎么搭的 */
          (x.tunnels || []).length
            ? h('div', { className: 'rt-rep-src' },
                h('div', { className: 'rt-rep-src-title' }, '用到的隧道 / 通道'),
                (x.tunnels || []).map((t) => h('div', { key: 't' + t.id, className: 'rt-kv' },
                  h('b', { className: 'rt-mono', style: { minWidth: 120 } }, (t.kind || 'socks5') + ' ' + (t.listen || '')),
                  h('span', null, '入口 ' + (t.entry || '未登记')
                    + (t.reach ? ' · 可达 ' + t.reach : '')
                    + ' · 目标侧 ' + (t.entry_kind || '未声明')
                    + (t.legit === false ? ' · ⚠️ 不算跨越靶标边界' : '')
                    + (t.status ? ' · ' + t.status : '')
                    + (t.command ? ' · 命令 ' + String(t.command).replace(/\n+/g, ' ').slice(0, 160) : '')))))
            : null,
          (x.webshells || []).length
            ? h('div', { className: 'rt-rep-src' },
                h('div', { className: 'rt-rep-src-title' }, '用到的 WebShell'),
                (x.webshells || []).map((w) => h('div', { key: 'w' + w.id, className: 'rt-kv' },
                  h('b', { className: 'rt-mono', style: { minWidth: 120 } }, w.shell_type || 'shell'),
                  h('span', null, (w.url || '') + (w.pass_key ? ' · 口令/密钥 ' + w.pass_key : '')
                    + (w.privilege ? ' · 权限 ' + w.privilege : '') + (w.status ? ' · ' + w.status : '')))))
            : null,
          (x.gaps || []).length ? h('div', { className: 'rt-rep-missing' }, '⚠️ 复现缺口：' + x.gaps.join('；')) : null),
        (x.requests || []).length === 0
          ? h('div', { className: 'rt-rep-missing' }, '⚠️ 这一项没有原始请求记录，无法直接复现 —— 请用 redteam_http_evidence_add 补上')
          : (x.requests || []).map((r, ri) => h('div', { key: 'q' + ri, className: 'rt-rep-req' },
              h('div', { className: 'rt-rep-req-head' },
                h('span', null, '复现请求 ' + (ri + 1) + (r.source === 'auto' ? '（按目标路径自动匹配，请核对）' : '')),
                h('span', { className: 'rt-tag' }, (r.method || 'GET') + ' ' + (r.status === null || r.status === undefined ? '' : r.status)),
                h('div', { className: 'rt-spacer' }),
                h('button', {
                  className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 },
                  onClick: () => copy(String(r.request || ''), '请求 ' + (ri + 1)),
                }, '复制到 Yakit')),
              h('pre', { className: 'rt-rep-http' }, r.request || ((r.method || 'GET') + ' ' + (r.url || '') + ' HTTP/1.1')),
              r.response ? h('div', null,
                h('div', { className: 'rt-rep-req-head' }, h('span', null, '响应摘要')),
                h('pre', { className: 'rt-rep-http', style: { maxHeight: 160 } }, String(r.response).slice(0, 1600))) : null)),
        x.note ? h('div', { className: 'rt-rep-meta' }, h('b', null, '备注 '), h('span', null, x.note)) : null))

      return h('div', { className: 'rt-main rt-reading-page rt-report-page' },
        h('header', { className: 'rt-reading-header' },
          h('h2', { className: 'rt-reading-title' }, '成果报告'),
          summary ? h('div', { className: 'rt-report-summary', 'aria-label': '报告摘要', role: 'group' },
            h('span', { className: 'rt-tag rt-tag-live' }, '合计 ' + summary.points + ' 分'),
            h('span', { className: 'rt-tag' }, summary.count + ' 项得分'),
            h('span', { className: 'rt-tag' + (summary.missingRequests ? '' : ' rt-tag-live') },
              summary.withRequests + '/' + summary.count + ' 项带原始请求'),
            h('span', {
              className: 'rt-tag' + (summary.incomplete ? ' rt-tag-warn' : ' rt-tag-live'),
              title: '复现链是否完整：有攻击步骤、写了实际命令、关联了漏洞/凭据/隧道',
            }, '可复现 ' + (summary.count - (summary.incomplete || 0)) + '/' + summary.count),
            summary.serviceCappedExcluded
              ? h('span', {
                  className: 'rt-tag rt-tag-warn',
                  title: (summary.serviceCapped || []).map((x) => (x.service || '') + '｜' + (x.point_name || '')).join('\n')
                    || '同一资产同一端口的重复账号/数据库权限命中：服务已拿满，不计分、不进报告',
                }, '同服务已拿满不计分 ' + summary.serviceCappedExcluded)
              : null) : null,
          h('div', { className: 'rt-reading-actions' },
            h('button', { className: 'rt-btn', disabled: busy || !mdText, onClick: () => copy(mdText, '整份报告') }, '复制全文'),
            h('button', { className: 'rt-btn', disabled: busy || !mdText, onClick: () => download(mdText, (data && data.target) || eng) }, '下载 .md'),
            h('button', { className: 'rt-btn', disabled: busy, onClick: load }, busy ? '生成中…' : '重新生成'))),
        msg ? h('div', { className: (msg.err ? 'rt-err' : 'rt-note') + ' rt-reading-message',
          role: msg.err ? 'alert' : 'status' }, msg.err || msg.ok) : null,
        err ? h('div', { className: 'rt-err rt-reading-message', role: 'alert' }, err) : null,
        h('div', { className: 'rt-body rt-reading-content', role: 'region',
          'aria-label': '报告正文', tabIndex: 0, 'aria-busy': busy },
          stages.length
            ? h('div', { className: 'rt-rep-list' },
                h('div', { className: 'rt-rep-tools' },
                  h('button', { className: 'rt-btn', onClick: () => collapse.setAll(stages.map((s) => 'st:' + s.code), true) }, '全部展开'),
                  h('button', { className: 'rt-btn', onClick: () => collapse.setAll(stages.map((s) => 'st:' + s.code), false) }, '全部折叠')),
                stages.map((st) => {
                  const open = collapse.isOpen('st:' + st.code, true)
                  const toggle = collapse.toggle('st:' + st.code, true)
                  return h('div', { key: 'g' + st.code, className: 'rt-rep-group' },
                    h('div', {
                      className: 'rt-rep-stage', role: 'button', tabIndex: 0,
                      style: { borderLeftColor: st.color },
                      'aria-expanded': open ? 'true' : 'false',
                      onClick: toggle,
                      onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(e) } },
                    },
                      h('span', { className: 'rt-sec-caret' }, open ? '▾' : '▸'),
                      h('span', { className: 'rt-rep-no', style: { background: st.color } }, CIRCLED[st.ordinal - 1] || st.ordinal),
                      h('span', { className: 'rt-rep-stage-name' }, st.name),
                      h('span', { className: 'rt-rep-stage-n' }, st.items.length + ' 项'),
                      h('div', { className: 'rt-spacer' }),
                      h('span', { className: 'rt-rep-pts', style: { background: st.color + '22', color: st.color, borderColor: st.color + '66' } },
                        '+' + st.points + ' 分'),
                      h('span', { className: 'rt-ap-cum' }, '累计 ' + st.cumulative + ' 分')),
                    open ? h('div', { className: 'rt-rep-body' }, st.items.map(card)) : null)
                }))
            : (data === null ? (err ? null : h('div', { className: 'rt-empty', role: 'status' },
                  busy ? '正在读取报告…' : '尚未读取报告。'))
                : h('div', { className: 'rt-empty' },
                    h('div', null, '还没有可交付的成果。'),
                    h('div', { style: { marginTop: 6, fontSize: 12 } },
                      '本报告只收录"拿到了分"的成果；没有得分的漏洞不进报告。拿到成果后用 redteam_score_hit 记分（目标资产 + 拿到的东西），并补 redteam_http_evidence_add 以便复现。')))),
        h('div', { className: 'rt-foot' },
          h('span', null, '口径：只收录得分成果，每条附带可粘进 Yakit Repeater 的原始请求')))
    }

    /* ---------------------------------------------------------- 攻击文件 */
    const FILE_KIND = { poc: 'POC', exp: 'EXP', script: '脚本', wordlist: '字典', other: '其他' }

    function AttackFilesTab(props) {
      const eng = props.engagement
      const refreshKey = props.refreshKey || 0
      const [folders, setFolders] = React.useState([])
      const [err, setErr] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const collapse = useCollapse('files:' + eng)
      const [detail, setDetail] = React.useState(null)

      const load = () => {
        if (!eng) return
        setBusy(true)
        api({ op: 'attackFiles', engagement: eng }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setErr((r && r.error) || '读取失败'); return }
          setErr(null)
          setFolders(r.items || [])
        }, (e) => { setBusy(false); setErr(String((e && e.message) || e)) })
      }
      React.useEffect(load, [eng, refreshKey])

      const openFile = (f) => {
        if (detail && detail.id === f.id) { setDetail(null); return }
        setDetail(null)
        api({ op: 'readAttackFile', engagement: eng, id: f.id }).then((r) => {
          if (r && r.ok) setDetail(r)
          else setErr((r && r.error) || '读取失败')
        }, (e) => setErr(String((e && e.message) || e)))
      }

      const rows = []
      for (const folder of folders) {
        const fKey = 'folder:' + folder.folder
        const fileNodes = []
        for (const f of folder.files) {
          fileNodes.push(h('div', {
            key: 'a' + f.id, className: 'rt-vrow', style: { gridTemplateColumns: '18px 1.2fr 60px 1.6fr', cursor: 'pointer' },
            role: 'button', tabIndex: 0,
            onClick: () => openFile(f),
            onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openFile(f) } },
          },
            h('span', { className: 'rt-sec-caret' }, detail && detail.id === f.id ? '▾' : '▸'),
            h('span', { className: 'rt-mono' }, f.name),
            h('span', null, h('span', { className: 'rt-tag rt-tag-active' }, FILE_KIND[f.kind] || f.kind || '—')),
            h('span', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)' }, title: f.description || '' }, f.description || '—')))
          if (!detail || detail.id !== f.id) continue
          fileNodes.push(h('div', {
            key: 'ad' + f.id, className: 'rt-vrow', style: { cursor: 'default', gridTemplateColumns: '1fr' },
          }, h('div', { className: 'rt-vdetail' },
            h('div', { className: 'rt-kv' }, h('b', null, '效果'), h('span', null, detail.evidence || '—')),
            h('div', { className: 'rt-kv' }, h('b', null, '路径'), h('span', { className: 'rt-mono', style: { wordBreak: 'break-all' } }, detail.path)),
            h('div', { className: 'rt-kv' }, h('b', null, '记录'), h('span', null, fmt(detail.created_at) + (detail.created_by ? ' · ' + detail.created_by : ''))),
            h('pre', { className: 'rt-md', style: { border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 6, maxHeight: '40vh', padding: '10px 12px' } }, detail.content || '（空）'))))
        }
        rows.push(h(Section, {
          key: 'sec:' + folder.folder, tone: 'folder', title: folder.folder + '/',
          count: folder.count + ' 个文件',
          open: collapse.isOpen(fKey, true), onToggle: collapse.toggle(fKey, true),
        }, fileNodes.length ? fileNodes : h('div', { className: 'rt-atest-meta' }, '（空）')))
      }

      const total = folders.reduce((n, f) => n + f.count, 0)
      return h('div', { className: 'rt-main' },
        h('div', { className: 'rt-toolbar' },
          h('span', { style: { fontWeight: 600 } }, '攻击文件'),
          h('span', { className: 'rt-tag' }, folders.length + ' 个目标 / ' + total + ' 个文件'),
          h('div', { className: 'rt-spacer' }),
          h('button', { className: 'rt-btn', disabled: busy, onClick: load }, busy ? '刷新中…' : '刷新')),
        err ? h('div', { className: 'rt-err' }, err) : null,
        h('div', { className: 'rt-table' },
          rows,
          !folders.length ? h('div', { className: 'rt-empty' }, '暂无攻击文件（打通的脚本/POC/EXP 会按目标文件夹出现在这里）') : null),
        h('div', { className: 'rt-foot' }, h('span', null, '目录：attack-files/<IP|URL主机|C段>/ ｜ 只收录实际生效的文件')))
    }

    /* ---------------------------------------------------------- 知识库（POC/EXP，全局共享） */
    /**
     * 知识库页：打 Nday/1day 之前先在这里搜。检索框支持 CVE / 组件 / 关键字 / 正文关键词；
     * 命中就展开拿全文（可直接复制去用），没有就说明要去互联网找或自己搓，验证后回填。
     * 这里是**全局**的：不随靶标切换，一个靶标沉淀的通用 POC 后面所有靶标都能用。
     */
    const POC_KIND_LABEL = { poc: 'POC', exp: 'EXP', script: '脚本', template: '模板', payload: '载荷' }
    const POC_SOURCE_LABEL = { web: '互联网', self: '手搓', manual: '人工', 'nuclei-template': 'nuclei 模板', kb: '知识库' }

    function KnowledgeTab(props) {
      const refreshKey = props.refreshKey || 0
      const [data, setData] = React.useState(null)
      const [err, setErr] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [msg, setMsg] = React.useState(null)
      const [q, setQ] = React.useState('')
      const [kind, setKind] = React.useState('')
      const [category, setCategory] = React.useState('')
      const [engagement, setEngagement] = React.useState('')
      const [assetTarget, setAssetTarget] = React.useState('')
      const [grouped, setGrouped] = React.useState(true)
      const [verifiedOnly, setVerifiedOnly] = React.useState(false)
      const [openId, setOpenId] = React.useState(null)
      const [detail, setDetail] = React.useState(null)
      const [detailBusy, setDetailBusy] = React.useState(false)
      const [tplOffset, setTplOffset] = React.useState(0)
      const tplPageSize = 40

      const query = (over) => {
        const extra = over || {}
        const offset = Object.prototype.hasOwnProperty.call(extra, 'templateOffset') ? extra.templateOffset : 0
        setTplOffset(offset)
        const params = Object.assign({
          q: q.trim() || undefined,
          kind: kind || undefined,
          category: category || undefined,
          engagement: engagement || undefined,
          asset_target: assetTarget.trim() || undefined,
          verified: verifiedOnly || undefined,
          templateOffset: offset || 0,
          templateLimit: tplPageSize,
        }, extra)
        setBusy(true); setMsg(null)
        api(Object.assign({ op: 'pocSearch' }, params)).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setErr((r && r.error) || '读取失败'); return }
          setErr(null); setData(r)
        }, (e) => { setBusy(false); setErr(String((e && e.message) || e)) })
      }
      /* 首次进入与刷新键变化时拉全量（检索是显式动作，避免边打字边打接口） */
      React.useEffect(() => { query({ q: undefined, kind: undefined, category: undefined, engagement: undefined, asset_target: undefined, verified: undefined }) }, [refreshKey])

      const open = (id) => {
        if (openId === id) { setOpenId(null); setDetail(null); return }
        setOpenId(id); setDetail(null); setDetailBusy(true)
        api({ op: 'pocGet', id: id }).then((r) => {
          setDetailBusy(false)
          if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '读取失败' }); return }
          setDetail(r)
        }, (e) => { setDetailBusy(false); setMsg({ err: String((e && e.message) || e) }) })
      }

      /* 同报告页：await 真实结果再提示 */
      const copy = (text, label) => copyWithFeedback(text, label, (okFlag, message) => {
        setMsg(okFlag ? { ok: message } : { err: message })
      })
      const useIt = (row) => {
        api({ op: 'pocUse', id: row.id, used_on: '控制台手动标记' }).then(() => {
          setMsg({ ok: '已记一次复用：' + row.title })
          query()
        }, (e) => setMsg({ err: String((e && e.message) || e) }))
      }

      const stats = (data && data.stats) || { total: 0, verified: 0, reused: 0, byKind: [], bySource: [] }
      const items = (data && data.items) || []
      const tpl = (data && data.templates) || { dir: null, total: 0, matched: 0, offset: 0, items: [], byCategory: [] }
      const tplByCat = new Map((tpl.byCategory || []).map((c) => [c.code, c.n || 0]))
      const catShown = (c) => (c.n || 0) + (tplByCat.get(c.code) || 0)
      const tplItems = tpl.items || []
      const tplMatched = tpl.matched != null ? tpl.matched : tpl.total
      const tplStart = Number(tpl.offset) || 0
      const turnTpl = (next) => {
        const offset = Math.max(0, next)
        setTplOffset(offset)
        query({ templateOffset: offset })
      }

      const card = (x) => {
        const isOpen = openId === x.id
        const d = isOpen && detail && detail.id === x.id ? detail : null
        return h('div', { key: 'p' + x.id, className: 'rt-kb' + (isOpen ? ' open' : '') },
          h('div', {
            className: 'rt-kb-head', role: 'button', tabIndex: 0, 'aria-expanded': isOpen ? 'true' : 'false',
            onClick: () => open(x.id),
            onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(x.id) } },
          },
            h('span', { className: 'rt-sec-caret' }, isOpen ? '▾' : '▸'),
            h('span', { className: 'rt-kb-kind k-' + (x.kind || 'poc') }, POC_KIND_LABEL[x.kind] || x.kind || 'POC'),
            h('span', { className: 'rt-kb-title' }, x.title),
            x.cve ? h('span', { className: 'rt-tag rt-tag-passive' }, x.cve) : null,
            x.component ? h('span', { className: 'rt-tag' }, x.component) : null,
            x.verified === 1
              ? h('span', { className: 'rt-tag rt-tag-live' }, '已验证')
              : h('span', { className: 'rt-tag rt-tag-warn' }, '未验证'),
            h('div', { className: 'rt-spacer' }),
            h('span', { className: 'rt-tag' }, POC_SOURCE_LABEL[x.source] || x.source || '—'),
            x.hit_count ? h('span', { className: 'rt-tag' }, '复用 ' + x.hit_count) : null),
          /* 来源行：归类 · 影响版本 · 建立时间 · 来源靶标 · 发现资产 —— 一条知识"什么时候、
             在哪个单位的哪台资产上发现的"一眼可见 */
          h('div', { className: 'rt-kb-sub' },
            [x.category ? '归类 ' + (POC_CAT_NAME[x.category] || x.category) : null,
              x.versions ? '影响版本 ' + x.versions : null,
              x.language || null,
              x.tags || null,
              '建立时间 ' + fmt(x.created_at),
              (x.engagement_name || x.engagement_id) ? '来源靶标 ' + (x.engagement_name || x.engagement_id) : null,
              x.asset_target ? '发现资产 ' + x.asset_target : null,
              x.found_by_agent ? '发现角色 ' + (ROLE_LABEL[x.found_by_agent] || x.found_by_agent) : null,
              x.source_url ? '来源 ' + x.source_url : null].filter(Boolean).join(' · ')),
          isOpen
            ? h('div', { className: 'rt-kb-body' },
                detailBusy && !d ? h('div', { className: 'rt-empty' }, '读取中…') : null,
                d ? h('div', null,
                  d.usage ? h('div', { className: 'rt-kv' }, h('b', null, '用法'), h('span', { className: 'rt-mono' }, d.usage)) : null,
                  d.description ? h('div', { className: 'rt-kv' }, h('b', null, '说明'), h('span', null, d.description)) : null,
                  d.verified_note ? h('div', { className: 'rt-kv' }, h('b', null, '验证证据'), h('span', null, d.verified_note)) : null,
                  d.used_on ? h('div', { className: 'rt-kv' }, h('b', null, '最近使用'), h('span', null, d.used_on)) : null,
                  d.path ? h('div', { className: 'rt-kv' }, h('b', null, '落盘'), h('span', { className: 'rt-mono' }, d.path)) : null,
                  h('div', { className: 'rt-kb-actions' },
                    h('button', { className: 'rt-btn', disabled: !d.content, onClick: () => copy(d.content || '', 'POC 正文') }, '复制正文'),
                    h('button', { className: 'rt-btn', onClick: () => useIt(x) }, '记一次复用'),
                    d.source_url ? h('button', { className: 'rt-btn', onClick: () => copy(d.source_url, '来源链接') }, '复制来源') : null),
                  d.content
                    ? h('pre', { className: 'rt-rep-http' }, d.content.length > 12000 ? d.content.slice(0, 12000) + '\n…（已截断，完整内容见落盘文件）' : d.content)
                    : h('div', { className: 'rt-empty' }, '这条只有元数据，没有正文 —— 拿到正文后用 redteam_poc_update 补上'))
                : null)
            : null)
      }

      return h('div', { className: 'rt-main' },
        h('div', { className: 'rt-toolbar' },
          h('span', { style: { fontWeight: 600 } }, '知识库 · POC / EXP'),
          h('span', { className: 'rt-tag' }, stats.total + ' 条'),
          h('span', { className: 'rt-tag rt-tag-live' }, '已验证 ' + stats.verified),
          h('span', { className: 'rt-tag' }, '累计复用 ' + (stats.reused || 0)),
          (stats.uncategorized || 0) > 0 && (stats.uncategorized || 0) !== stats.total
            ? h('span', { className: 'rt-tag rt-tag-warn', title: '这些条目还没归类：智能体回填时用 redteam_poc_add 的 category 参数标一下' }, '未归类 ' + stats.uncategorized)
            : null,
          tpl.total ? h('span', { className: 'rt-tag rt-tag-passive' }, '本机模板 ' + tpl.total) : null,
          h('div', { className: 'rt-spacer' }),
          h('button', { className: 'rt-btn' + (grouped ? ' rt-btn-primary' : ''), title: '按归类分组显示 / 平铺显示', onClick: () => setGrouped(!grouped) }, grouped ? '按归类分组' : '平铺显示'),
          h('button', { className: 'rt-btn', disabled: busy, onClick: () => query() }, busy ? '检索中…' : '刷新')),
        /* 归类总览：点一下就是按该类筛选，一眼看清"哪类武器攒了多少、哪类还是空的" */
        h('div', { className: 'rt-kb-cats' },
          (stats.byCategory || []).filter((c) => catShown(c) > 0 || POC_CAT_ORDER.includes(c.code)).map((c) => h('span', {
            key: c.code,
            className: 'rt-concl-i' + (category === c.code ? ' on' : ''),
            title: (c.hint || POC_CAT_NAME[c.code] || c.code)
              + ' · 本机模板 ' + (tplByCat.get(c.code) || 0)
              + ' · 知识库 ' + (c.n || 0)
              + (c.verified ? '（已验证 ' + c.verified + '）' : ''),
            onClick: () => {
              const next = category === c.code ? '' : c.code
              setCategory(next)
              query({ category: next || undefined })
            },
          },
            h('b', null, String(catShown(c))),
            h('span', null, (POC_CAT_NAME[c.code] || c.code) + (c.verified ? '（已验证 ' + c.verified + '）' : ''))))),
        h('div', { className: 'rt-kb-filter' },
          h('input', {
            className: 'rt-input', style: { flex: 1, minWidth: 140 }, placeholder: '搜 CVE / 组件 / 关键字（正文也会搜）',
            value: q, onChange: (e) => setQ(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') query() },
          }),
          h('select', { className: 'rt-input', style: { maxWidth: 120 }, value: category, onChange: (e) => { setCategory(e.target.value); query({ category: e.target.value || undefined }) } },
            h('option', { value: '' }, '全部归类'),
            POC_CAT_ORDER.map((k) => h('option', { key: k, value: k }, POC_CAT_NAME[k]))),
          h('select', { className: 'rt-input', style: { maxWidth: 120 }, value: engagement, onChange: (e) => { setEngagement(e.target.value); query({ engagement: e.target.value || undefined }) } },
            h('option', { value: '' }, '全部来源靶标'),
            (stats.byEngagement || []).map((e) => h('option', { key: e.engagement, value: e.engagement }, e.engagement + '（' + e.n + '）'))),
          h('input', {
            className: 'rt-input', style: { width: 120 }, placeholder: '发现资产筛选',
            value: assetTarget, onChange: (e) => setAssetTarget(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') query() },
          }),
          h('select', { className: 'rt-input', style: { maxWidth: 110 }, value: kind, onChange: (e) => { setKind(e.target.value); query({ kind: e.target.value || undefined }) } },
            h('option', { value: '' }, '全部类型'),
            Object.keys(POC_KIND_LABEL).map((k) => h('option', { key: k, value: k }, POC_KIND_LABEL[k]))),
          h('label', { className: 'rt-kb-check' },
            h('input', { type: 'checkbox', checked: verifiedOnly, onChange: (e) => { setVerifiedOnly(e.target.checked); query({ verified: e.target.checked || undefined }) } }),
            '只看已验证'),
          h('button', { className: 'rt-btn rt-btn-primary', onClick: () => query() }, '检索')),
        msg ? h('div', { className: msg.err ? 'rt-err' : 'rt-foot' }, msg.err || msg.ok) : null,
        err ? h('div', { className: 'rt-err' },
          /engagement required|unknown op/i.test(err)
            /* 老 host 还没有知识库接口：讲清怎么恢复，别让人对着 "engagement required" 发懵 */
            ? '知识库接口由 host 侧提供，当前宿主还是旧进程 —— 请完全退出后重新打开（官方 exe / 社区版 / dsh web 任一），再刷新页面。'
            : err) : null,
        !err && data && data.dbPath
          ? h('div', { className: 'rt-foot', style: { marginBottom: 6, fontSize: 11 } },
              '知识库：' + data.dbPath
              + (data.root ? '（根目录 ' + data.root + '）' : ''))
          : null,
        h('div', { className: 'rt-table' },
          (() => {
            if (!grouped) return items.map(card)
            /* 分组渲染：按内置归类顺序，未知归类挂到末尾的「其它」 */
            const buckets = new Map()
            for (const x of items) {
              const code = POC_CAT_NAME[x.category] ? x.category : 'other'
              if (!buckets.has(code)) buckets.set(code, [])
              buckets.get(code).push(x)
            }
            const order = POC_CAT_ORDER.filter((c) => buckets.has(c))
            for (const code of buckets.keys()) if (!order.includes(code)) order.push(code)
            const out = []
            for (const code of order) {
              const list = buckets.get(code)
              out.push(h('div', { key: 'g' + code, className: 'rt-kb-cat' },
                h('span', { className: 'rt-kb-cat-name' }, POC_CAT_NAME[code] || code),
                h('span', { className: 'rt-tag' }, list.length + ' 条'),
                h('span', { className: 'rt-tag rt-tag-live' }, '已验证 ' + list.filter((x) => x.verified === 1).length),
                h('span', { className: 'rt-spacer' }),
                h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
                  '最近建立 ' + fmt(list.map((x) => x.created_at).filter(Boolean).sort().pop()))))
              for (const x of list) out.push(card(x))
            }
            return out
          })(),
          tplItems.length
            ? h('div', { className: 'rt-kb-tpl' },
                h('div', { className: 'rt-ap-sub' },
                  '本机 nuclei 模板 · ' + (tplStart + 1) + '–' + (tplStart + tplItems.length) + ' / ' + tplMatched
                  + '（直接 `nuclei -t <模板路径>`）'),
                tplItems.map((t, i) => h('div', { key: 't' + tplStart + '-' + i, className: 'rt-kb-tpl-row' },
                  h('span', { className: 'rt-tag' }, t.severity || '—'),
                  t.category ? h('span', { className: 'rt-tag' }, POC_CAT_NAME[t.category] || t.category) : null,
                  h('span', { className: 'rt-mono rt-kb-tpl-path', title: t.path }, t.path),
                  h('span', { className: 'rt-kb-tpl-name', title: t.name }, t.name || ''),
                  h('button', {
                    className: 'rt-btn', style: { padding: '0 6px', fontSize: 10.5 },
                    onClick: () => copy('nuclei -t ' + t.path + ' -u <目标>', '模板命令'),
                  }, '复制命令'))),
                h('div', { className: 'rt-kb-actions' },
                  h('button', {
                    className: 'rt-btn', disabled: busy || tplStart <= 0,
                    onClick: () => turnTpl(tplStart - tplPageSize),
                  }, '上一页'),
                  h('button', {
                    className: 'rt-btn', disabled: busy || tplStart + tplItems.length >= tplMatched,
                    onClick: () => turnTpl(tplStart + tplPageSize),
                  }, '下一页')),
                tpl.dir ? h('div', { className: 'rt-foot' }, h('span', null, '模板目录：' + tpl.dir)) : null)
            : null,
          data === null ? h('div', { className: 'rt-empty' }, '加载中…') : null,
          data !== null && !items.length && !tplItems.length
            ? h('div', { className: 'rt-empty' },
                h('div', null,
                  q || kind || verifiedOnly
                    ? '没有命中：换个关键字再试，或去互联网找 / 自己手搓后回填。'
                    : (tpl.total
                      ? ('POC/EXP 库还是空的；本机已有 ' + tpl.total + ' 个 nuclei 模板，但这一页没有列出来。请完全退出后重新打开客户端。')
                      : (tpl.dir
                        ? '知识库还是空的（本机模板目录存在但没有 yaml，请跑 nuclei -update-templates）。'
                        : '知识库还是空的。本机也还没有 nuclei 模板库 —— 在演练机上跑 setup.sh 或 `nuclei -update-templates`，装好后这里会出现「本机模板 N」。'))),
                h('div', { style: { marginTop: 6, fontSize: 12 } },
                  '打 Nday/1day 的标准顺序：① redteam_poc_search 先查这里（顺带搜本机 nuclei 模板库）→ ② 都没有就互联网搜索（web_search / GitHub / ExploitDB / 厂商公告）或自己手搓 → ③ 在真实目标上验证有效后 redteam_poc_add 回填，后面的靶标直接就能用。'),
                data.dbPath ? h('div', { style: { marginTop: 6, fontSize: 11 }, className: 'rt-mono' }, '知识库文件：' + data.dbPath) : null,
                tpl.dir ? h('div', { style: { marginTop: 6, fontSize: 11 }, className: 'rt-mono' }, '模板目录：' + tpl.dir) : null)
            : null),
        h('div', { className: 'rt-foot' },
          h('span', null, '全局共享（跨靶标）｜ 落盘：pocs/<code>/ ｜ 只收录通用可复用的 POC/EXP，靶标专用脚本走「攻击文件」')))
    }

    /* ---------------------------------------------------------- 环境适配（Windows / 非 Kali） */
    /**
     * 借鉴 Z3r0 的「系统配置」思路：路径与密钥进集中配置，不靠 bash/ps1。
     * 落盘 $DSH_HOME/redteam/config.json —— 用户填工具绝对路径或整包搜索目录。
     */
    /* ---------------------------------------------------------- 扫描记录：只读历史与原始输出校验 */
    function ScanHistoryTab(props) {
      const eng = props.engagement
      const refreshKey = props.refreshKey || 0
      const [data, setData] = React.useState(null)
      const [err, setErr] = React.useState('')
      const [status, setStatus] = React.useState('')
      const [kind, setKind] = React.useState('')
      const [attention, setAttention] = React.useState(false)
      const [failures, setFailures] = React.useState(false)
      const [expanded, setExpanded] = React.useState(null)
      const [offset, setOffset] = React.useState(0)
      const [checking, setChecking] = React.useState('')
      const [checks, setChecks] = React.useState({})
      const [previews, setPreviews] = React.useState({})
      const [previewing, setPreviewing] = React.useState('')
      const [savedMaskHistory, setMaskHistory] = React.useState(false)
      const temporary = useTemporaryPrivacy()
      const maskHistory = savedMaskHistory || !!temporary?.maskHistory
      const [reload, setReload] = React.useState(0)
      const checkEng = React.useRef(eng)
      checkEng.current = eng
      React.useEffect(() => { setPreviews({}); setPreviewing('') }, [eng])

      const limit = 15
      React.useEffect(() => { setOffset(0); setExpanded(null); setStatus(''); setKind(''); setAttention(false); setFailures(false) }, [eng])
      React.useEffect(() => {
        let active = true
        api({ op: 'platformConfigGet' }).then((r) => {
          if (active && r && r.config) setMaskHistory(!!(r.config.scanPreferences && r.config.scanPreferences.maskHistory))
        }, () => {})
        return () => { active = false }
      }, [refreshKey])
      React.useEffect(() => {
        let live = true
        setData(null); setErr(''); setChecks({})
        if (!eng) return () => { live = false }
        api({ op: 'scanHistory', engagement: eng, status, kind, attention, failures, offset, limit }).then((r) => {
          if (!live) return
          if (!r || r.ok === false) setErr((r && r.error) || '读取扫描记录失败')
          else setData(r)
        }, (e) => { if (live) setErr(String((e && e.message) || e)) })
        return () => { live = false }
      }, [eng, status, kind, attention, failures, offset, refreshKey, reload])

      const verify = (runId) => {
        if (checking) return
        setChecking(runId)
        const currentEng = eng
        api({ op: 'scanArtifactInspect', engagement: currentEng, run_id: runId }).then((r) => {
          if (checkEng.current !== currentEng) return
          setChecking(''); setChecks((old) => ({ ...old, [runId]: r || { ok: false, error: '无返回结果' } }))
        }, (e) => {
          if (checkEng.current !== currentEng) return
          setChecking(''); setChecks((old) => ({ ...old, [runId]: { ok: false, error: String((e && e.message) || e) } }))
        })
      }
      const previewOutput = (runId) => {
        if (previewing || maskHistory) return
        setPreviewing(runId)
        setPreviews((old) => ({ ...old, [runId]: null }))
        const currentEng = eng
        api({ op: 'scanArtifactPreview', engagement: currentEng, run_id: runId }).then((r) => {
          if (checkEng.current !== currentEng) return
          setPreviewing('')
          setPreviews((old) => ({ ...old, [runId]: r || { ok: false, error: '未收到预览结果' } }))
        }, (e) => {
          if (checkEng.current !== currentEng) return
          setPreviewing('')
          setPreviews((old) => ({ ...old, [runId]: { ok: false, error: String((e && e.message) || e) } }))
        })
      }
      const labels = {
        imported: '已导入', previewed: '仅预览', 'no-findings': '没有发现',
        'import-failed': '导入失败', executed: '已执行',
        timeout: '超时', failed: '执行失败', empty: '输出为空',
      }
      const records = (data && data.items) || []
      const feedback = (data && data.feedback) || null
      const summary = (data && data.summary) || { total: 0, attention: 0, failures: 0, byStatus: {}, byKind: {} }
      const chooseStatus = (next) => { setStatus(next); setAttention(false); setFailures(false); setOffset(0); setExpanded(null) }
      const chooseAttention = () => {
        setStatus('')
        setAttention((current) => !current)
        setFailures(false)
        setOffset(0)
        setExpanded(null)
      }
      const chooseFailures = () => {
        setStatus(''); setAttention(false); setFailures((current) => !current)
        setOffset(0); setExpanded(null)
      }
      const chooseKind = (next) => { setKind(next); setOffset(0); setExpanded(null) }
      const metric = (key, label, count, selected, act) => h('button', {
        key, type: 'button', className: 'rt-run-metric',
        'aria-pressed': selected ? 'true' : 'false', onClick: act,
      }, h('b', null, String(count || 0)), h('span', null, label))
      return h('div', { className: 'rt-main' },
        h('div', { className: 'rt-toolbar' },
          h('span', { style: { fontWeight: 600 } }, '扫描任务 · 运行看板'),
          data ? h('span', { className: 'rt-tag' }, '匹配 ' + data.total + ' / 全部 ' + summary.total) : null,
          h('div', { className: 'rt-spacer' }),
          h('select', { className: 'rt-input', style: { width: 130 },
            'aria-label': '扫描状态', value: status, onChange: (e) => chooseStatus(e.target.value) },
            h('option', { value: '' }, '全部状态'),
            Object.keys(labels).map((key) => h('option', { key, value: key }, labels[key]))),
          h('select', { className: 'rt-input', 'aria-label': '扫描工具',
            value: kind, onChange: (e) => chooseKind(e.target.value) },
            h('option', { value: '' }, '全部工具'),
            h('option', { value: 'nmap' }, 'Nmap'),
            h('option', { value: 'httpx' }, 'httpx')),
          (status || kind || attention || failures) ? h('button', { type: 'button', className: 'rt-btn',
            onClick: () => { chooseStatus(''); chooseKind(''); setAttention(false); setFailures(false) } }, '清除筛选') : null,
          h('button', { className: 'rt-btn', onClick: () => { setOffset(0); setReload((v) => v + 1) } }, '刷新')),
        h('div', { className: 'rt-pane', style: { minHeight: 0 } },
          data ? h('div', { className: 'rt-run-metrics', role: 'group', 'aria-label': '扫描运行概览' },
            metric('all', '全部运行', summary.total, !status && !kind && !attention && !failures,
              () => { chooseStatus(''); chooseKind(''); setAttention(false); setFailures(false) }),
            metric('review', '待复核', summary.attention, attention, chooseAttention),
            metric('imported', '已导入', summary.byStatus.imported || 0, status === 'imported',
              () => chooseStatus(status === 'imported' ? '' : 'imported')),
            metric('failed', '执行及导入失败', summary.failures, failures, chooseFailures),
          ) : null,
          h('div', { className: 'rt-note', style: { fontSize: 12, lineHeight: 1.6 } },
            '这里只读取 redteam_scan_run 保存的真实执行清单；核验输出会重新计算本机文件 SHA-256，不启动网络测试。“已导入”表示写入资产库，不代表漏洞已经验证。'),
          feedback && feedback.total_scans > 0
            ? h('div', { className: 'rt-card', style: { fontSize: 12, lineHeight: 1.6 } },
                h('b', null, '执行反馈：'),
                '历史 ' + feedback.total_scans + ' 次 · 待复核 ' + feedback.pending_review
                  + ' 组 · 重复目标 ' + feedback.repeated_targets + ' 组',
                feedback.recommendation ? h('div', { style: { marginTop: 4 } },
                  '建议先处理：' + feedback.recommendation.title
                    + '（' + feedback.recommendation.kind + ' · ' + (maskHistory ? '目标已隐藏' : feedback.recommendation.target) + '）',
                  h('div', { style: { opacity: 0.8 } }, feedback.recommendation.detail))
                  : null,
                feedback.repeated_targets > 0 ? h('div', { style: { fontSize: 11, opacity: 0.8 } },
                  '同工具同目标已有重复记录；优先核对现有输出，不会禁止手动重测。') : null)
            : null,
          err ? h('div', { className: 'rt-err' }, err) : null,
          data && data.unreadable ? h('div', { className: 'rt-err' },
            data.unreadable + ' 条扫描记录文件无法解析，未计入成功次数') : null,
          !data && !err ? h('div', { className: 'rt-empty' }, '正在读取扫描历史…') : null,
          data && !records.length ? h('div', { className: 'rt-empty' },
            (status || kind || attention || failures) ? '当前筛选下暂无扫描记录' : '还没有通过 redteam_scan_run 生成的执行记录') : null,
          records.map((item) => {
            const check = checks[item.run_id]
            const excerpt = previews[item.run_id]
            const open = expanded === item.run_id
            const trouble = ['timeout', 'failed', 'import-failed', 'empty'].includes(item.status)
            return h('div', { key: item.run_id, className: 'rt-card rt-run-card' },
              h('div', { className: 'rt-run-header' },
                h('button', { className: 'rt-run-toggle', type: 'button',
                  'aria-expanded': open ? 'true' : 'false',
                  onClick: () => setExpanded(open ? null : item.run_id) },
                  h('span', { className: 'rt-run-chevron', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
                  h('span', { className: 'rt-run-title' },
                    h('b', null, (item.kind || '').toUpperCase() + ' · ' + (maskHistory ? '目标已隐藏' : (item.target || '未知目标'))),
                    h('small', null, (item.started_at || '未知时间') + ' · 资产 ' + item.assets + ' / 端口 ' + item.ports + ' / 候选 ' + item.vulns))),
                h('span', { className: 'rt-tag' + (item.status === 'imported' ? ' rt-tag-live' : trouble ? ' rt-tag-warn' : '') },
                  labels[item.status] || item.status || '未知状态'),
                trouble && item.error ? h('span', { className: 'rt-tag rt-tag-warn' }, '有诊断') : null,
                h('button', { className: 'rt-btn', disabled: !!checking, type: 'button',
                  onClick: () => verify(item.run_id) },
                  checking === item.run_id ? '核验中…' : '核验原始输出')),
              check ? h('div', { className: check.status === 'verified' ? 'rt-run-check' : 'rt-err' },
                check.status === 'verified' ? '文件校验通过（哈希与大小一致，不代表发现已复核）'
                  : (maskHistory ? '文件校验未通过，详情已隐藏'
                    : '文件校验未通过：' + (check.error || check.note || check.status || '未知'))) : null,
              open ? h('div', { className: 'rt-run-detail' },
                h('div', null, '任务编号：', h('span', { className: 'rt-mono' }, item.run_id)),
                h('div', null, '执行：' + (item.started_at || '未知') + ' → ' + (item.finished_at || '未记录结束时间')),
                h('div', null, item.execution
                  ? '执行来源：' + (item.execution.environment_id || '未知环境')
                    + ' · ' + (item.execution.tool_id || item.kind)
                    + ' · ' + (item.execution.binary_source || '路径来源未知')
                    + ' · ' + (item.execution.attempted ? '实际调用已发起' : '调用未成功发起')
                  : '执行来源：旧记录未标注，不能据此推断运行环境'),
                h('div', null, '文件大小：' + item.bytes + ' 字节 · ' + (item.ingested ? '已写入资产库' : '未确认导入')),
                item.output_file && !maskHistory ? h('div', { className: 'rt-mono', style: { overflowWrap: 'anywhere' } },
                  '原始输出：' + item.output_file) : null,
                h('div', { className: 'rt-run-timeline', role: 'list', 'aria-label': '真实执行时间线' },
                  (item.timeline || []).map((event) => h('div', {
                    className: 'rt-run-step rt-run-step-' + event.phase, key: event.phase, role: 'listitem',
                  }, h('div', { className: 'rt-run-step-dot', 'aria-hidden': 'true' }),
                    h('div', { className: 'rt-run-step-body' },
                      h('div', { className: 'rt-run-step-head' },
                        h('b', null, event.title),
                        h('span', null, event.at || '阶段时间未单独记录')),
                      h('div', { className: 'rt-run-step-desc' }, event.detail)))),
                ),
                item.duration_ms !== null && item.duration_ms !== undefined
                  ? h('div', { className: 'rt-run-meta' }, '扫描进程耗时：' + (item.duration_ms / 1000).toFixed(1) + ' 秒') : null,
                item.error ? h('div', { className: 'rt-err' }, maskHistory ? '执行有错误，详情已隐藏' : item.error) : null,
                item.stderr ? h('div', { className: 'rt-run-diagnostics' },
                  h('b', null, '标准错误输出'),
                  maskHistory ? h('span', null, '诊断内容已隐藏') :
                    h('pre', { className: 'rt-run-raw' }, item.stderr)) : null,
                item.output_file ? h('div', { className: 'rt-run-preview' },
                  h('button', { type: 'button', className: 'rt-btn',
                    disabled: !!previewing || maskHistory,
                    onClick: () => previewOutput(item.run_id) },
                    previewing === item.run_id ? '读取中…' : excerpt ? (excerpt.ok ? '重新读取输出片段' : '读取失败，重试') : '预览原始输出（前 4 KiB）'),
                  maskHistory ? h('span', { className: 'rt-run-meta' }, '当前已启用历史记录遮蔽') : null,
                  excerpt && !maskHistory ? (excerpt.ok
                    ? h('div', null,
                      h('pre', { className: 'rt-run-raw' }, excerpt.preview || '（输出文件为空）'),
                      h('div', { className: 'rt-run-meta' }, '已读取 ' + excerpt.read_bytes + ' / ' + excerpt.total_bytes
                        + ' 字节' + (excerpt.truncated ? ' · 仅开头片段' : '') + ' · 未进行完整性核验'))
                    : h('div', { className: 'rt-err' }, excerpt.error || '读取失败')) : null,
                ) : null,
                h('div', { className: 'rt-run-next' }, '下一步：' + (item.next || '核对本次执行结果'))
              ) : null)
          }),
          data && data.total > limit
            ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'center', marginTop: 8 } },
                h('button', { className: 'rt-btn', disabled: offset <= 0, onClick: () => setOffset((x) => Math.max(0, x - limit)) }, '上一页'),
                h('span', { style: { fontSize: 12 } }, (offset + 1) + '–' + Math.min(offset + limit, data.total) + ' / ' + data.total),
                h('button', { className: 'rt-btn', disabled: offset + limit >= data.total, onClick: () => setOffset((x) => x + limit) }, '下一页'))
            : null))
    }

    /* ---------------------------------------------------------- 低干扰与隐私：仅限真实扫描偏好，不进行规避监测 */
    // Only compare aggregate observations; never infer routes or connectivity.
    function compareNetworkPrivacy(before, after) {
      if (!before || !after || before.platform !== after.platform) return []
      const rows = []
      const add = (label, previous, current) => rows.push({ label, previous, current,
        state: previous === null || current === null ? 'unknown' : previous === current ? 'same' : 'changed' })
      for (const [group, label, fields] of [
        ['interfaces', '网络地址', ['ipv4', 'ipv6', 'internal']],
        ['dns', 'Node DNS', ['ipv4', 'ipv6', 'other']],
      ]) {
        const count = (s, k) => s[group] && s[group].status === 'observed' && Number.isFinite(s[group][k]) ? s[group][k] : null
        for (const field of fields) add(label + ' ' + field, count(before, field), count(after, field))
      }
      for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY']) {
        const flag = s => {
          const p = (s.proxyEnvironment || []).find(p => p.name === name)
          return p && typeof p.configured === 'boolean' ? p.configured : null
        }
        add(name, flag(before), flag(after))
      }
      return rows
    }

    function networkObservationAdvice(before, after) {
      if (!before || !after || before.platform !== after.platform) return []
      const rows = compareNetworkPrivacy(before, after)
      const changed = rows.filter(row => row.state === 'changed')
      const advice = []
      if (changed.some(row => row.label.startsWith('网络地址 '))) advice.push('网络地址族计数变化：可能是网卡、VPN 或网络切换，请核对当前实际路由。')
      if (changed.some(row => row.label.startsWith('Node DNS '))) advice.push('Node DNS 计数变化：请核对当前解析器、VPN 与 DNS 过滤软件的实际解析路径。')
      if (changed.some(row => /^(HTTP|HTTPS|ALL|NO)_PROXY$/.test(row.label))) advice.push('宿主代理环境变量存在性变化：请确认当前应用使用的代理入口与预期一致。')
      if (rows.some(row => row.state === 'unknown')) advice.push('部分观察不可用，无法判断这些字段是否变化。')
      return advice
    }

    function networkPrivacyReport(before, after) {
      const sanitize = s => {
        if (!s) return null
        const counts = (group, keys) => {
          if (!group || group.status !== 'observed') return { status: 'unknown' }
          return Object.assign({ status: 'observed' }, Object.fromEntries(keys.map(k =>
            [k, Number.isFinite(group[k]) ? group[k] : null])))
        }
        return {
          observedAt: s.observedAt, platform: s.platform,
          interfaces: counts(s.interfaces, ['ipv4', 'ipv6', 'internal']),
          dns: counts(s.dns, ['ipv4', 'ipv6', 'other']),
          proxyEnvironment: ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY'].map(name => {
            const p = (s.proxyEnvironment || []).find(p => p.name === name)
            return { name, configured: p && typeof p.configured === 'boolean' ? p.configured : null }
          }),
          egress: { ipv4: 'not_tested', ipv6: 'not_tested' },
          actualDns: 'not_tested', browserWebRtc: 'not_tested',
        }
      }
      const baseline = sanitize(before), current = sanitize(after)
      return { schemaVersion: 1, scope: 'host_local_snapshot', baseline, current,
        comparison: compareNetworkPrivacy(baseline, current),
        limitations: ['aggregate counts only', 'no actual route or connectivity test', 'no public IP, actual DNS or WebRTC test'] }
    }

    function summarizeServiceLog(text, modifiedAt) {
      const lines = String(text || '').split(/\r?\n/).filter(line => line.trim())
      let errors=0, warnings=0, first=null, last=null
      for (const line of lines) {
        if (/\b(?:error|fatal|panic|critical)\b/i.test(line)) errors++
        else if (/\b(?:warn|warning)\b/i.test(line)) warnings++
        const stamp = line.match(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/)?.[0]
        if (stamp) { if (!first) first=stamp; last=stamp }
      }
      return { lines:lines.length, errors,warnings,first,last,modifiedAt:Number.isFinite(modifiedAt) ? new Date(modifiedAt).toISOString() : null, runtime:'not_tested' }
    }

    function ServiceEvidenceCard() {
      const [expected,setExpected] = React.useState(null)
      const [observed,setObserved] = React.useState(null)
      const [format,setFormat] = React.useState('yaml')
      const [result,setResult] = React.useState(null)
      const [log,setLog] = React.useState(null)
      const [busy,setBusy] = React.useState(false)
      const [error,setError] = React.useState('')
      const run = async fn => {
        setBusy(true);setError('')
        try {await fn()} catch(e){setError(String(e.message || e))} finally{setBusy(false)}
      }
      const pick = setter => e => {setter(e.target.files?.[0] || null);setResult(null)}
      const compare = () => run(async()=>{
        setResult(null)
        if(expected.size+observed.size>4*1024*1024) throw Error('两份配置合计超过 4 MiB，请选用精简脱敏副本')
        const r=await api({op:'serviceConfigReview',format,expected:await expected.text(),observed:await observed.text()})
        if(!r || !r.ok) throw Error(r?.error || '无法比较配置')
        setResult(r)
      })
      const readLog = file => run(async()=>{
        setLog(null)
        if(file.size>8*1024*1024) throw Error('日志超过 8 MiB，请选取一段日志副本')
        setLog(summarizeServiceLog(await file.text(),file.lastModified))
      })
      return h('div',{className:'rt-card',style:{display:'grid',gap:8}},
        h('h4',null,'服务证据与配置核对'),
        h('p',null,'文件与日志只是观测证据，不代表服务正在运行、配置已加载或端到端功能健康。不会启动、重启或修改服务。'),
        h('h4',null,'配置漂移'),
        h('p',null,'选择预期配置和实际取得的配置副本。JSON/YAML 按字段比较；TOML 等可用文本比较。配置交给当前 DSH 宿主解析，远程连接时为远端宿主，请选脱敏文件。'),
        h('label',null,'预期配置 ',h('input',{type:'file',disabled:busy,onChange:pick(setExpected)})),
        h('label',null,'实际配置 ',h('input',{type:'file',disabled:busy,onChange:pick(setObserved)})),
        h('select',{className:'rt-input',value:format,disabled:busy,onChange:e=>{setFormat(e.target.value);setResult(null)}},
          h('option',{value:'yaml'},'YAML'),h('option',{value:'json'},'JSON'),h('option',{value:'text'},'文本（TOML / 其他）')),
        h('button',{className:'rt-btn rt-btn-primary',disabled:busy||!expected||!observed,onClick:compare},'比较配置'),
        result ? h('div',null,
          h('p',null,result.equal?'两份配置在所选比较模式下一致':'发现配置差异'),
          h('p',null,'新增 '+result.counts.added+' · 删除 '+result.counts.removed+' · 变化 '+result.counts.changed),
          (result.paths || []).map((p,i)=>h('div',{key:i,style:{overflowWrap:'anywhere'}},({added:'新增',removed:'删除',changed:'变化'}[p.kind])+' '+(p.path||'/'))),
          result.omitted ? h('p',null,'另有 '+result.omitted+' 项差异未展开') : null,
          h('p',{className:'rt-foot'},result.note)) : null,
        h('h4',null,'服务日志摘要'),
        h('p',null,'日志在浏览器本地读取，按行统计常见英文错误/警告关键词，原文不传给宿主；不等于真实故障次数。'),
        h('input',{type:'file',accept:'.log,.txt',disabled:busy,onChange:e=>{const f=e.target.files?.[0];e.target.value='';if(f)readLog(f)}}),
        log ? h('div',null,
          h('p',null,'非空行 '+log.lines+' · 疑似错误行 '+log.errors+' · 疑似警告行 '+log.warnings),
          h('p',null,'文件修改时间：'+(log.modifiedAt||'未知')),
          h('p',null,'文本首末时间标记：'+(log.first||'未知')+' → '+(log.last||'未知')),
          h('p',{className:'rt-foot'},'运行状态：未检测。文件存在、没有错误关键词或有近期日志均不能证明服务健康。')) : null,
        busy ? h('p',null,'读取中…') : null,
        error ? h('div',{className:'rt-err',role:'alert'},error) : null)
    }

    function ProxyProfileAuditCard() {
      const [result, setResult] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const inspect = async file => {
        setBusy(true); setResult(null); setError('')
        try {
          if (file.size > 1024 * 1024) throw Error('配置文件超过 1 MiB，请选择精简配置')
          const r = await api({ op: 'proxyProfileAudit', text: await file.text() })
          if (!r || !r.ok) throw Error('无法解析所选代理配置')
          setResult(r)
        } catch (e) { setError(String(e.message || e)) }
        finally { setBusy(false) }
      }
      return h('div', { className: 'rt-card', style: { lineHeight: 1.8 } },
        h('h4', null, '代理入口安全检查'),
        h('p', null, '选择 Clash / Mihomo YAML 配置，检查 LAN 监听、入口鉴权、管理控制器与 DNS 配置。配置提交到当前 DSH 宿主解析（远程连接时为远端宿主），不保存、不显示凭据、不探测端口。建议仅选择已脱敏配置。'),
        h('input', { type: 'file', accept: '.yaml,.yml', disabled: busy, onChange: e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) inspect(file) } }),
        busy ? h('p', null, '检查中…') : null,
        error ? h('div', { className: 'rt-err', role: 'alert' }, error) : null,
        result ? h('div', null,
          h('p', null, result.findings.length ? '发现 ' + result.findings.length + ' 项配置风险' : '未发现本检查覆盖的配置风险'),
          result.findings.map(item => h('div', { key: item.id, style: { marginTop: 6 } },
            h('b', null, item.level === 'high' ? '高风险：' : '注意：'), item.message)),
          result.dns ? h('div', { style: { marginTop: 10 } },
            h('h4', null, 'DNS 配置摘要'),
            h('p', null, 'DNS：' + ({enabled:'已启用',disabled:'已禁用',unspecified:'未明确'}[result.dns.state]) + ' · 模式：' + (result.dns.mode === 'unspecified' ? '未明确' : result.dns.mode) + ' · 规则设置：' + ({enabled:'已启用',disabled:'已禁用',unspecified:'未明确'}[result.dns.respectRules])),
            (result.dns.groups || []).map(g => h('div', { key: g.name }, g.name + '：明文 ' + g.plaintext + ' · 加密 ' + g.encrypted + ' · 未知 ' + g.unknown)),
            h('p', { className: 'rt-foot' }, '仅配置分类；实际解析结果、DNS 连接路径及 Fake-IP 映射均未测试。')) : null,
          (result.compatibilityNotes || []).map(note => h('div', { key: note.id, style: { marginTop: 8 } },
            h('b', null, '兼容性提示：'), note.message)),
          h('p', { className: 'rt-ops-subtle' }, result.note)) : null)
    }

    function NetworkPrivacyCard() {
      const [snapshot, setSnapshot] = React.useState(null)
      const [baseline, setBaseline] = React.useState(null)
      const [exportError, setExportError] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const [guide, setGuide] = React.useState(null)
      const [guideOpen, setGuideOpen] = React.useState(false)
      const [guideBusy, setGuideBusy] = React.useState(false)
      const [guideError, setGuideError] = React.useState('')
      const [refreshVersion, setRefreshVersion] = React.useState(0)
      const [watch, setWatch] = React.useState(false)
      const [previous, setPrevious] = React.useState(null)
      const [stale, setStale] = React.useState(false)
      const lastSnapshot = React.useRef(null)
      React.useEffect(() => {
        let live = true, inFlight = false, timer = null
        const schedule = () => {
          if (live && watch && !document.hidden && timer === null) {
            timer = setTimeout(() => { timer = null; read() }, 30000)
          }
        }
        const read = async () => {
          if (!live || inFlight || document.hidden) return
          inFlight = true
          setBusy(true); setError('')
          try {
            const r = await api({ op: 'networkPrivacySnapshot' })
            if (!live) return
            if (!r || r.ok !== true) throw new Error('无法读取本机网络诊断')
            setPrevious(lastSnapshot.current)
            lastSnapshot.current = r
            setSnapshot(r); setStale(false)
          } catch (_) {
            if (live) {
              setError('无法读取本机网络诊断，请确认插件与宿主版本一致。')
              setStale(true)
            }
          } finally {
            inFlight = false
            if (live) { setBusy(false); schedule() }
          }
        }
        const onVisibility = () => {
          if (timer !== null) { clearTimeout(timer); timer = null }
          if (!document.hidden && (watch || !lastSnapshot.current)) read()
        }
        document.addEventListener('visibilitychange', onVisibility)
        read()
        return () => {
          live = false
          if (timer !== null) clearTimeout(timer)
          document.removeEventListener('visibilitychange', onVisibility)
        }
      }, [refreshVersion, watch])
      const refresh = () => setRefreshVersion(v => v + 1)
      const openGuide = async () => {
        if (guideOpen) { setGuideOpen(false); return }
        setGuideOpen(true)
        if (guide || guideBusy) return
        setGuideBusy(true); setGuideError('')
        try {
          const r = await api({ op: 'guideDoc', doc: 'networkPrivacy' })
          if (!r || r.ok !== true || typeof r.content !== 'string') throw new Error('guide unavailable')
          setGuide(r.content)
        } catch (_) { setGuideError('随包指南不可用，请检查安装版本。') }
        finally { setGuideBusy(false) }
      }
      const summary = (name, data, extra) => h('div', { style: { fontSize: 12, marginTop: 6 } },
        name + '：' + (data && data.status === 'observed'
          ? 'IPv4 ' + data.ipv4 + ' · IPv6 ' + data.ipv6 + (extra ? extra(data) : '')
          : '未知（未取得本机观察）'))
      return h('div', { className: 'rt-card', style: { lineHeight: 1.8 } },
        h('h4', null, '网络隐私诊断 · 本机快照'),
        h('div', { style: { fontSize: 12 } }, '进入本页自动读取 DSH 宿主的网络地址族、Node DNS 服务器与代理环境变量存在性，也可手动刷新或开启自动观察。仅调用当前宿主的本地诊断接口，不探测公网、不修改网络配置、不显示地址和密码。'),
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 } },
          h('button', { className: 'rt-btn', type: 'button', disabled: busy, onClick: refresh }, busy ? '读取中…' : '检查本机网络'),
          h('button', { className: 'rt-btn', type: 'button', disabled: busy || !snapshot || stale, onClick: () => setBaseline(snapshot) }, '设为基线'),
          h('button', { className: 'rt-btn', type: 'button', disabled: !baseline || busy, onClick: () => setBaseline(null) }, '清除基线'),
          h('button', { className: 'rt-btn', type: 'button', disabled: busy || !snapshot || stale, onClick: () => {
            setExportError('')
            try {
              const data = networkPrivacyReport(baseline, snapshot)
              const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
              const link = document.createElement('a')
              link.href = url; link.download = 'purge-network-privacy.json'
              document.body.appendChild(link); link.click(); link.remove()
              setTimeout(() => URL.revokeObjectURL(url), 1000)
            } catch (_) { setExportError('无法导出报告，请确认当前宿主支持文件下载。') }
          } }, '导出诊断报告'),
          h('button', { className: 'rt-btn', type: 'button', onClick: openGuide }, guideOpen ? '收起完整指南' : '打开操作指南')),
        h('label', { style: { display: 'block', fontSize: 12, marginTop: 8 } },
          h('input', { type: 'checkbox', checked: watch, disabled: busy, onChange: e => setWatch(e.target.checked) }),
          ' 自动观察（页面可见时每 30 秒检查；离开页面停止）'),
        error ? h('div', { className: 'rt-err' }, error) : null,
        stale && snapshot ? h('div', { style: { fontSize: 12 } }, '本次读取失败，下方为上一次成功快照，不代表当前状态。') : null,
        snapshot ? h('div', null,
          h('div', { style: { fontSize: 12, marginTop: 8 } }, '观察时间：' + snapshot.observedAt + ' · ' + snapshot.platform),
          summary('非内部地址数量（不是网卡数量）', snapshot.interfaces, d => ' · 内部地址 ' + d.internal),
          summary('Node DNS 服务器数量', snapshot.dns, d => ' · 其他 ' + d.other),
          h('div', { style: { fontSize: 12 } }, '代理环境变量：' + snapshot.proxyEnvironment.map(p => p.name + ' ' + (p.configured ? '已设置' : '未设置')).join(' · ')),
          h('div', { style: { fontSize: 12, opacity: 0.85 } }, '真实 IPv4/IPv6 公网出口、实际 DNS 查询路径、浏览器 WebRTC：未测。接口地址、变量存在和解析器设置不等于实际路由或泄漏结论。')) :
          h('div', { style: { fontSize: 12, marginTop: 8 } }, '尚未检查；实际公网出口、DNS 路径和 WebRTC 均未知。'),
        previous && snapshot && !stale ? h('div', { style: { fontSize: 12, marginTop: 10 } },
          h('b', null, '连续快照变化'),
          previous.platform !== snapshot.platform ? h('div', null, '宿主平台不同，无法比较。') : (() => {
            const rows = compareNetworkPrivacy(previous, snapshot)
            const changes = rows.filter(row => row.state === 'changed')
            return h('div', null,
              h('div', null, changes.length ? '观察到 ' + changes.length + ' 项计数或状态变化' : '未观察到计数或状态变化；不代表路由未变化。'),
              changes.map(row => h('div', { key: row.label }, row.label + '：' + String(row.previous) + ' → ' + String(row.current))),
              networkObservationAdvice(previous, snapshot).map(advice => h('div', { key: advice }, advice)))
          })()) : null,
        exportError ? h('div', { className: 'rt-err' }, exportError) : null,
        baseline ? h('div', { style: { fontSize: 12, marginTop: 10 } },
          h('b', null, '基线对比 · ' + baseline.observedAt),
          h('div', { style: { opacity: 0.85 } }, '基线仅保存在当前页面。相同计数不代表地址、路由或连接未变化。'),
          snapshot && baseline.platform !== snapshot.platform ? h('div', null, '宿主平台不同，不能比较。') :
          snapshot ? (() => {
            const rows = compareNetworkPrivacy(baseline, snapshot)
            const fmt = v => v === null ? '未知' : typeof v === 'boolean' ? (v ? '已设置' : '未设置') : String(v)
            return h('div', null,
              h('div', null, '变化 ' + rows.filter(r => r.state === 'changed').length + ' 项 · 未知 ' + rows.filter(r => r.state === 'unknown').length + ' 项'),
              rows.map(r => h('div', { key: r.label }, r.label + '：' + fmt(r.previous) + ' → ' + fmt(r.current)
                + '（' + ({ changed: '变化', same: '相同', unknown: '无法判断' }[r.state]) + '）')))
          })() : h('div', null, '重新检查本机网络后显示对比。')) : null,
        guideOpen ? h('div', { style: { marginTop: 10 } },
          guideError ? h('div', { className: 'rt-err' }, guideError) : null,
          h('pre', { className: 'rt-guide-doc' }, guide || (guideBusy ? '正在读取本地指南…' : ''))) : null)
    }

    // Ephemeral presentation only: never persisted or used as execution input.
    let temporaryPrivacy = null
    const temporaryPrivacyListeners = new Set()
    function temporaryPrivacyForTask(task, policy) {
      if (task !== 'sharing' && task !== 'remote-model') return null
      const locked = Array.isArray(policy?.locked) ? policy.locked : []
      return { task, maskHistory: !locked.includes('maskHistory'), maskAssetResults: !locked.includes('maskAssetResults') }
    }
    function setTemporaryPrivacy(value) {
      temporaryPrivacy = value
      for (const listener of temporaryPrivacyListeners) listener(value)
    }
    function useTemporaryPrivacy() {
      const [value, setValue] = React.useState(temporaryPrivacy)
      React.useEffect(() => {
        temporaryPrivacyListeners.add(setValue)
        setValue(temporaryPrivacy)
        return () => temporaryPrivacyListeners.delete(setValue)
      }, [])
      return value
    }

    function privacyTaskRecommendation(preferences, management, task, protection, protectionStatus) {
      const shared = task === 'sharing' || task === 'remote-model'
      const preset = shared ? 'sharing' : 'recommended'
      const preview = privacyPresetPreview(preferences, management, preset)
      const keys = ['maskHistory', 'maskAssetResults']
      const changes = keys.filter(key => preview.preferences[key] !== preferences[key])
      const reasons = [
        task === 'sharing' ? '共享屏幕或展示报告时，减少会话、资产和路径在界面上的意外暴露。'
          : task === 'remote-model' ? '远程模型场景：建议保护本地界面；发送给 Provider 的请求内容不受展示遮蔽影响。'
          : '日常本地工作：推荐持续保护未锁定的展示项，保留原始记录与扫描参数。',
      ]
      if (management.locked.length) reasons.push('保留 ' + management.locked.length + ' 项手动锁定；锁定为显示的项目不会自动遮蔽。')
      if (protectionStatus !== 'observed' || !protection) {
        reasons.push('本机保护状态尚未确认，不推断网络路径、模型位置或安全性。')
      } else {
        const scope = protection.bridge?.listenerScope
        if (scope === 'all_interfaces' || scope === 'specific_interface') reasons.push('观察到管理接口非回环绑定：建议核对现有认证和防火墙。')
        else if (scope === 'loopback_bound') reasons.push('观察到回环绑定；仍不能据此判断转发路径或远程模型数据流。')
        else reasons.push('管理接口监听范围未确认。')
        if (protection.vault?.enabled === false) reasons.push('未配置凭据加密密钥：建议检查本机凭据存储。')
        if (protection.storageAudit?.available) reasons.push('可按需执行 Windows 存储权限诊断；当前未由推荐功能自动检查。')
      }
      return { preset, preview, changes, reasons }
    }

    function privacyPresetPreview(preferences, management, preset) {
      const keys = ['maskHistory', 'maskAssetResults']
      const locked = keys.filter(key => management.locked.includes(key))
      const policy = { ...management, locked }
      const next = { ...preferences }
      if (preset === 'custom') return { preferences: next, policy }
      policy.mode = preset === 'recommended' ? 'automatic' : 'manual'
      const mask = preset === 'recommended' || preset === 'sharing' || preset === 'low-impact'
      for (const key of keys) if (!locked.includes(key)) next[key] = mask
      // Low-impact is an existing scan preference, changed only by explicit preview/save.
      if (preset === 'low-impact') next.mode = 'low-impact'
      return { preferences: next, policy }
    }

    function LowImpactTab(props) {
      const eng = props.engagement
      const [draft, setDraft] = React.useState(null)
      const [saved, setSaved] = React.useState(null)
      const [management, setManagement] = React.useState({ mode: 'manual', locked: [] })
      const [savedManagement, setSavedManagement] = React.useState({ mode: 'manual', locked: [] })
      const [privacyChanges, setPrivacyChanges] = React.useState([])
      const [privacyTask, setPrivacyTask] = React.useState('local')
      const [history, setHistory] = React.useState(null)
      const [protection, setProtection] = React.useState(null)
      const [protectionStatus, setProtectionStatus] = React.useState('loading')
      const [storageAudit, setStorageAudit] = React.useState(null)
      const [storageBusy, setStorageBusy] = React.useState(false)
      const [artexOverview, setArtexOverview] = React.useState(null)
      const [artexOverviewBusy, setArtexOverviewBusy] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const [message, setMessage] = React.useState('')
      const temporary = useTemporaryPrivacy()
      const defaults = { mode: 'standard', timeoutSeconds: 180, captureDiagnostics: true, maskHistory: false,
        noReverseDns: false, maskAssetResults: false }
      React.useEffect(() => {
        let live = true
        setError(''); setMessage(''); setDraft(null); setSaved(null); setHistory(null)
        setProtection(null); setProtectionStatus('loading'); setPrivacyChanges([])
        api({ op: 'platformConfigGet' }).then((r) => {
          if (!live) return
          if (!r || r.ok === false) { setError((r && r.error) || '无法读取设置'); return }
          const preferences = Object.assign({}, defaults, (r.config && r.config.scanPreferences) || {})
          setSaved(preferences); setDraft(preferences)
          const policy = (r.config && r.config.privacyManagement) || { mode: 'manual', locked: [] }
          setManagement(policy); setSavedManagement(policy)
          setPrivacyChanges(Array.isArray(r.config?.privacyChanges) ? r.config.privacyChanges : [])
        }, (e) => { if (live) setError(String((e && e.message) || e)) })
        api({ op: 'privacyPosture' }).then((r) => {
          if (!live) return
          if (r && r.ok !== false) { setProtection(r); setProtectionStatus('observed') }
          else setProtectionStatus('unavailable')
        }, () => { if (live) setProtectionStatus('unavailable') })
        if (eng) api({ op: 'scanHistory', engagement: eng, limit: 1 }).then((r) => {
          if (live && r && r.ok !== false) setHistory(r)
        }, () => {})
        return () => { live = false }
      }, [eng, props.refreshKey])
      const displayKeys = ['maskHistory', 'maskAssetResults']
      const projectPreferences = (preferences, policy) => {
        const next = { ...preferences }
        if (policy.mode === 'automatic') for (const key of displayKeys) {
          if (!policy.locked.includes(key)) next[key] = true
        }
        return next
      }
      const update = (key, value) => {
        if (management.mode === 'automatic' && displayKeys.includes(key)) {
          setManagement(old => ({ ...old, locked: displayKeys.filter(k => k === key || old.locked.includes(k)) }))
        }
        setDraft(old => old ? { ...old, [key]: value } : old)
      }
      const chooseManagement = mode => {
        const policy = { ...management, mode }
        setManagement(policy)
        setDraft(old => old ? projectPreferences(old, policy) : old)
      }
      const togglePrivacyLock = key => {
        const policy = { ...management, locked: displayKeys.filter(k => k === key ? !management.locked.includes(k) : management.locked.includes(k)) }
        setManagement(policy)
        setDraft(old => old ? projectPreferences(old, policy) : old)
      }
      const dirty = !!(draft && saved && (Object.keys(defaults).some(key => draft[key] !== saved[key])
        || JSON.stringify(management) !== JSON.stringify(savedManagement)))
      const savePreferences = (preferences, automatic = false, policy = management) => {
        if (!preferences || busy) return
        setBusy(true); setError(''); setMessage('')
        const expected = projectPreferences(preferences, policy)
        api({ op: 'platformConfigSave', config: { scanPreferences: expected, privacyManagement: policy } }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setError((r && r.error) || '保存失败'); return }
          if (!r.config || !r.config.scanPreferences || !r.config.privacyManagement) {
            setError('未取得实际保存值，请刷新后确认设置。'); return
          }
          const current = Object.assign({}, defaults, r.config.scanPreferences)
          setSaved(current); setDraft(current)
          setTemporaryPrivacy(null)
          document.dispatchEvent(new Event('dsh-purge-privacy-saved'))
          setPrivacyChanges(Array.isArray(r.config.privacyChanges) ? r.config.privacyChanges : [])
          const currentPolicy = r.config && r.config.privacyManagement
          if (currentPolicy) { setManagement(currentPolicy); setSavedManagement(currentPolicy) }
          const confirmed = !!currentPolicy && currentPolicy.mode === policy.mode
            && JSON.stringify(currentPolicy.locked) === JSON.stringify(policy.locked)
            && Object.keys(defaults).every((key) => current[key] === expected[key])
          if (!confirmed) { setError('服务返回的设置与请求不一致，请检查实际保存值。'); return }
          setMessage(automatic
            ? '已启用自动管理，保留手动锁定项。重新打开扫描记录或测绘中心后生效；扫描参数和原始证据不变。'
            : '已保存。下一次扫描起使用新的执行偏好；界面遮蔽在重新打开相应页面后生效。')
          api({ op: 'privacyPosture' }).then((v) => {
            if (v && v.ok !== false) { setProtection(v); setProtectionStatus('observed') }
            else { setProtection(null); setProtectionStatus('unavailable') }
          }, () => { setProtection(null); setProtectionStatus('unavailable') })
        }, (e) => { setBusy(false); setError(String((e && e.message) || e)) })
      }
      const save = () => savePreferences(draft)
      const previewPrivacyPreset = preset => {
        if (!draft || busy) return
        const preview = privacyPresetPreview(draft, management, preset)
        setManagement(preview.policy)
        setDraft(preview.preferences)
      }
      const recommendation = draft ? privacyTaskRecommendation(draft, management, privacyTask, protection, protectionStatus) : null
      const discardPrivacyDraft = () => {
        if (!saved || busy) return
        setDraft(saved); setManagement(savedManagement); setError(''); setMessage('')
      }
      const changeLabels = { mode: '管理模式', locked: '手动锁定', 'scan.mode': '扫描模式',
        'scan.timeoutSeconds': '扫描超时', 'scan.captureDiagnostics': '诊断记录',
        'scan.maskHistory': '扫描记录遮蔽', 'scan.noReverseDns': '反向 DNS', 'scan.maskAssetResults': '测绘展示遮蔽' }
      const applyPrivacyDefaults = () => {
        if (!saved || busy) return
        savePreferences(saved, true, { ...savedManagement, mode: 'automatic' })
      }
      const runArtexOverview = () => {
        if (artexOverviewBusy) return
        setArtexOverviewBusy(true); setArtexOverview(null)
        api({ op: 'artexPrivacyOverview' }).then((result) => {
          setArtexOverview(result && typeof result.status === 'string' ? result : { ok: false, status: 'unavailable' })
        }, () => setArtexOverview({ ok: false, status: 'unavailable' }))
          .finally(() => setArtexOverviewBusy(false))
      }
      const runStorageAudit = () => {
        if (storageBusy) return
        setStorageBusy(true); setStorageAudit(null)
        api({ op: 'storageAclAudit' }).then((result) => {
          setStorageAudit(result && typeof result.status === 'string'
            ? result : { ok: false, status: 'unavailable' })
        }, () => setStorageAudit({ ok: false, status: 'unavailable' }))
          .finally(() => setStorageBusy(false))
      }
      const checkField = (key, label, description) => h('label', {
        style: { display: 'flex', alignItems: 'flex-start', gap: 10, margin: '12px 0', fontSize: 13 },
      }, h('input', { type: 'checkbox', disabled: busy, checked: !!draft[key],
          onChange: (e) => update(key, !!e.target.checked), style: { marginTop: 3 } }),
      h('span', null, h('b', null, label),
        h('div', { style: { fontSize: 12, opacity: 0.8, marginTop: 4 } }, description)))
      return h(props.embedded ? React.Fragment : 'div', props.embedded ? null : { className: 'rt-main' },
        h('div', { className: 'rt-toolbar' },
          h('b', null, '本机隐私设置'),
          saved ? h('span', { className: 'rt-tag' }, savedManagement.mode === 'automatic' ? '自动管理' : '手动管理') : null,
          h('div', { className: 'rt-spacer' }),
          h('button', { className: 'rt-btn rt-btn-primary', disabled: busy || !draft, onClick: save },
            busy ? '保存中…' : '保存设置')),
        h('div', { className: 'rt-pane rt-privacy-pane', style: { minHeight: 0 } },
          error ? h('div', { className: 'rt-err' }, error) : null,
          message ? h('div', { className: 'rt-card' }, message) : null,
          h('div', { className: 'rt-card', style: { lineHeight: 1.7 } },
            h('h4', null, '能力边界'),
            h('div', { style: { fontSize: 12 } },
              '这里减少不必要的网络请求和本地敏感数据显示，不伪装来源、不规避目标侧监测，也不修改或删除目标的审计记录。网络请求仍可能出现在目标日志中。')),
          draft ? h('div', { className: 'rt-card', style: { lineHeight: 1.7 } },
            h('h4', null, '智能推荐 · 任务场景'),
            h('label', { style: { display: 'block', fontSize: 12, marginBottom: 8 } }, '当前工作场景（仅用于推荐）',
              h('select', { className: 'rt-input', value: privacyTask, disabled: busy,
                onChange: e => setPrivacyTask(e.target.value), style: { display: 'block', width: '100%', marginTop: 5 } },
                h('option', { value: 'local' }, '日常本地工作'),
                h('option', { value: 'sharing' }, '共享屏幕 / 展示报告'),
                h('option', { value: 'remote-model' }, '远程模型 / Provider 服务'))),
            h('div', { style: { fontSize: 12 } }, '推荐：' + (recommendation.preset === 'sharing' ? '隐私优先' : '推荐自动保护')),
            h('div', { style: { fontSize: 12 } }, '预览变更：' + (recommendation.changes.length
              ? recommendation.changes.map(key => key === 'maskHistory' ? '扫描记录及运行诊断' : '测绘与 ARTEX 展示').join('、')
              : '展示值无需改变') + ' · 管理模式：' + (recommendation.preview.policy.mode === 'automatic' ? '自动' : '手动')),
            h('ul', { style: { fontSize: 12, paddingLeft: 20 } },
              recommendation.reasons.map((reason, i) => h('li', { key: i }, reason))),
            h('button', { className: 'rt-btn rt-btn-primary', type: 'button', disabled: busy,
              onClick: () => previewPrivacyPreset(recommendation.preset) }, '预览推荐设置'),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 } },
              h('button', { className: 'rt-btn', type: 'button', disabled: busy || privacyTask === 'local',
                onClick: () => setTemporaryPrivacy(temporaryPrivacyForTask(privacyTask, savedManagement)) }, '启用本次工作区临时遮蔽'),
              temporary ? h('button', { className: 'rt-btn', type: 'button',
                onClick: () => setTemporaryPrivacy(null) }, '结束临时遮蔽') : null),
            temporary ? h('div', { role: 'status', style: { fontSize: 12 } },
              '临时场景：' + (temporary.task === 'sharing' ? '共享屏幕' : '远程模型') + ' · 扫描历史/运行诊断 ' + (temporary.maskHistory ? '额外遮蔽' : '保留已保存值') + ' · ARTEX ' + (temporary.maskAssetResults ? '额外遮蔽' : '保留已保存值')) : null,
            h('div', { style: { fontSize: 12, opacity: 0.8, marginTop: 6 } },
              '切换场景不会保存配置、改变运行中的任务或调用模型；预览后由你确认保存。临时遮蔽仅增加本次工作区的展示保护，保留已保存锁定，结束后恢复保存值；保存新配置会结束临时场景，不覆盖测绘联动操作。')) : null,
          saved ? h('div', { className: 'rt-card', style: { lineHeight: 1.7 } },
            h('h4', null, '智能设置 · 本地隐私'),
            h('div', { style: { fontSize: 12, marginBottom: 8 } }, '五种方案先预览，保存后生效。保留手动锁定；仅低干扰方案额外预览已有扫描模式，不修改代理、DNS、超时或诊断记录。'),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 } },
              h('button', { className: 'rt-btn', type: 'button', disabled: busy || !draft, onClick: () => previewPrivacyPreset('recommended') }, '推荐 · 自动保护'),
              h('button', { className: 'rt-btn', type: 'button', disabled: busy || !draft, onClick: () => previewPrivacyPreset('sharing') }, '隐私优先 · 本地遮蔽'),
              h('button', { className: 'rt-btn', type: 'button', disabled: busy || !draft, onClick: () => previewPrivacyPreset('default') }, '日常模式 · 默认展示'),
              h('button', { className: 'rt-btn', type: 'button', disabled: busy || !draft, onClick: () => previewPrivacyPreset('low-impact') }, '低干扰 · 减少扫描请求'),
              h('button', { className: 'rt-btn', type: 'button', disabled: busy || !draft, onClick: () => previewPrivacyPreset('custom') }, '自定义 · 保留当前值'),
              h('button', { className: 'rt-btn', type: 'button', disabled: busy || !dirty, onClick: discardPrivacyDraft }, '撤销未保存修改')),
            h('label', { style: { display: 'block', fontSize: 12, marginBottom: 8 } },
              '管理模式（保存后持续生效）',
              h('select', { className: 'rt-input', style: { display: 'block', width: '100%', marginTop: 5 },
                disabled: busy, value: management.mode, onChange: e => chooseManagement(e.target.value) },
                h('option', { value: 'manual' }, '手动管理 · 保留现有设置'),
                h('option', { value: 'automatic' }, '自动管理 · 本地展示保护'))),
            management.mode === 'automatic' ? h('div', { style: { fontSize: 12, marginBottom: 8 } },
              '自动开启未锁定的本地展示保护；手动调整会锁定该项，解除锁定后恢复自动值。',
              displayKeys.map(key => h('label', { key, style: { display: 'block', marginTop: 5 } },
                h('input', { type: 'checkbox', disabled: busy, checked: management.locked.includes(key),
                  onChange: () => togglePrivacyLock(key) }),
                ' 保留手动值：' + (key === 'maskHistory' ? '扫描记录' : '测绘中心')))) : null,
            dirty ? h('div', { style: { fontSize: 12, marginBottom: 6 } },
              '待保存：' + (management.mode === 'automatic' ? '自动管理' : '手动管理')
                + ' · 扫描记录 ' + (draft.maskHistory ? '遮蔽' : '显示')
                + ' · 测绘中心 ' + (draft.maskAssetResults ? '遮蔽' : '显示')
                + ' · 扫描模式 ' + (draft.mode === 'low-impact' ? '低干扰' : '标准')
                + ' · 保留锁定 ' + management.locked.length + ' 项') : null,
            h('div', { style: { fontSize: 12 } },
              '一键启用未锁定的扫描记录与测绘中心展示遮蔽，保留手动锁定项、扫描参数、诊断记录和网络配置。不修改原始证据或数据库。'),
            h('div', { style: { fontSize: 12, marginTop: 6 } },
              '已保存：扫描记录 ' + (saved.maskHistory ? '已遮蔽' : '未遮蔽')
                + ' · 测绘中心 ' + (saved.maskAssetResults ? '已遮蔽' : '未遮蔽')),
            h('button', { className: 'rt-btn rt-btn-primary', type: 'button',
              disabled: busy || !draft || dirty
                || (savedManagement.mode === 'automatic'),
              onClick: applyPrivacyDefaults, style: { marginTop: 8 } },
              savedManagement.mode === 'automatic' ? '自动管理已启用' : '自动设置并保存'),
            dirty
              ? h('div', { style: { fontSize: 12 } }, '请先保存手动修改，再使用自动设置。') : null,
            h('div', { style: { fontSize: 12, opacity: 0.8, marginTop: 6 } },
              '自动管理仅管理本地展示设置；不会修改代理、DNS、凭据、权限或运行中的任务。')) : null,
          saved ? h('div', { className: 'rt-card', style: { lineHeight: 1.7 } },
            h('h4', null, '实际生效与最近变更'),
            h('div', { style: { fontSize: 12 } }, '已保存管理模式：' + (savedManagement.mode === 'automatic' ? '自动' : '手动')
              + ' · 手动锁定 ' + savedManagement.locked.length + ' 项'),
            h('div', { style: { fontSize: 12 } }, '扫描记录：' + (saved.maskHistory ? '已启用遮蔽' : '未遮蔽')
              + ' · 测绘中心：' + (saved.maskAssetResults ? '已启用遮蔽' : '未遮蔽')),
            h('div', { style: { fontSize: 12 } }, '重新打开相关页面读取已保存值；不代表原始数据已脱敏。'),
            h('h4', { style: { marginTop: 12 } }, '最近五次配置变更'),
            privacyChanges.length ? privacyChanges.map((entry, index) => h('div', {
              key: entry.at + ':' + index, style: { fontSize: 12, marginTop: 4 } },
              new Date(entry.at).toLocaleString() + ' · ' + entry.keys.map(key => changeLabels[key] || key).join('、')))
              : h('div', { style: { fontSize: 12 } }, '暂无记录（旧版设置不会补记历史）。')) : null,
          draft ? h('div', { className: 'rt-card' },
            h('h4', null, '单次探测设置'),
            h('label', { style: { fontSize: 12, display: 'block', marginBottom: 10 } },
              'Nmap 任务模式',
              h('select', { className: 'rt-input', style: { display: 'block', width: '100%', marginTop: 5 },
                disabled: busy, value: draft.mode, onChange: (e) => update('mode', e.target.value) },
                h('option', { value: 'standard' }, '标准 · 端口 + 服务版本探测'),
                h('option', { value: 'low-impact' }, '低影响 · 只做端口检查，最多重试 1 次'))),
            h('div', { style: { fontSize: 12, opacity: 0.8, marginBottom: 12 } },
              '低影响模式会跳过 Nmap 的 -sV 服务版本探测，减少请求，但服务指纹可能不完整。httpx 保持现有单目标请求参数。'),
            h('label', { style: { fontSize: 12, display: 'block' } },
              '单次扫描执行超时',
              h('select', { className: 'rt-input', style: { display: 'block', width: '100%', marginTop: 5 },
                disabled: busy, value: String(draft.timeoutSeconds),
                onChange: (e) => update('timeoutSeconds', Number(e.target.value)) },
                [30, 60, 120, 180, 300].map((sec) => h('option', { key: sec, value: sec },
                  sec + ' 秒' + (sec === 180 ? '（原始默认）' : ''))))),
            checkField('captureDiagnostics', '保留详细错误诊断',
              '关闭后不保存扫描器 stderr，错误只记录退出状态；原始发现和必要执行证据仍保留。'),
            checkField('maskHistory', '在扫描记录页隐藏目标和本地路径',
              '同时保护清洗台运行诊断的会话标识及导入报告展示；不修改记录或原始证据。'),
            checkField('maskAssetResults', '在测绘中心隐藏资产 IP、域名和详细记录',
              '同时保护 ARTEX 联动页的工具路径及报告详情；只影响展示，不编辑数据库。'),
            checkField('noReverseDns', '减少 Nmap 反向 DNS 查询',
              '对 Nmap 增加 -n，避免扫描过程中的反向 DNS 解析。域名目标仍需要正常的正向解析。'))
            : h('div', { className: 'rt-card' }, '读取设置中…'),
          h('div', { className: 'rt-card', style: { lineHeight: 1.7 } },
            h('h4', null, '智能诊断 · 本机状态'),
            h('div', { style: { fontSize: 12 } },
              protectionStatus === 'loading' ? '正在读取本机保护状态…'
                : protectionStatus === 'unavailable' ? '保护状态读取失败；未检查的项目不代表安全。'
                : '根据当前宿主返回的实际观察给出建议，不进行外部探测。'),
            protection ? h('div', { style: { fontSize: 12, marginTop: 6 } },
              protection.bridge ? h('div', null,
                '管理接口：' + (protection.bridge.listenerScope === 'loopback_bound' ? '观察到回环绑定；仍需确认代理转发'
                  : protection.bridge.listenerScope === 'all_interfaces' || protection.bridge.listenerScope === 'specific_interface'
                    ? '观察到非回环绑定；建议检查现有访问认证及防火墙'
                    : '监听范围未检查；请勿视为已保护')) : null,
              protection.vault ? h('div', null,
                '凭据保护：' + (protection.vault.enabled ? '密钥已配置；请核对下方加密覆盖及完整性'
                  : '未配置加密密钥；建议按需配置并检查已有记录')) : null,
              protection.artex ? h('div', null,
                'ARTEX：' + (protection.artex.state === 'detected' ? '服务已确认；请核对下方只读隐私联动状态'
                  : '未确认运行；使用 ARTEX 时请检查本机服务')) : null,
              protection.storageAudit && protection.storageAudit.available ? h('div', null,
                'Windows 存储：建议按需运行下方 ACL 检查；未自动读取文件权限。') : null) : null),
          props.visible !== false ? h(NetworkPrivacyCard) : null,
          h(ProxyProfileAuditCard),
          h('div', { className: 'rt-card', style: { lineHeight: 1.8 } },
            h('h4', null, 'Windows 存储权限诊断'),
            h('div', { style: { fontSize: 12 } },
              '按需读取 DSH 本机工作区的 NTFS ACL，检查数据库、报告、证据等文件和目录。不修改权限，不读取文件内容。'),
            h('button', { className: 'rt-btn', type: 'button',
              disabled: storageBusy || !protection || !protection.storageAudit || !protection.storageAudit.available,
              onClick: runStorageAudit, style: { marginTop: 8 } },
              storageBusy ? '正在检查…' : '检查存储权限'),
            protection && protection.storageAudit && !protection.storageAudit.available
              ? h('div', { style: { fontSize: 12 } }, '当前宿主不是 Windows，暂不支持 NTFS 检查。') : null,
            storageAudit && storageAudit.ok && storageAudit.counts
              ? h('div', { style: { fontSize: 12, marginTop: 8 } },
                  h('b', null, storageAudit.status === 'partial' ? '部分检查完成（存在未检查项目）' : '本次检查完成'),
                  h('div', null, '已检查：' + storageAudit.counts.inspected
                    + ' · 宽泛读取授权：' + storageAudit.counts.broadRead
                    + ' · 其他账户读取授权：' + storageAudit.counts.otherRead),
                  h('div', null, '启用权限继承：' + storageAudit.counts.inheritanceEnabled),
                  h('div', null, 'ACL 读取失败：' + storageAudit.counts.aclReadErrors
                    + ' · 跳过重解析点：' + storageAudit.counts.skippedReparse
                    + ' · 枚举失败：' + storageAudit.counts.enumerationErrors))
              : storageAudit ? h('div', { className: 'rt-err', style: { marginTop: 8 } },
                  ({ timeout: '检查超时，请通过命令行预览大型工作区。',
                    unsupported: '当前宿主不支持 Windows NTFS 检查。',
                    invalid_response: '审计脚本未返回有效统计。',
                    unavailable: '无法执行存储检查，请确认 PowerShell 与插件脚本可用。'
                  })[storageAudit.status] || '无法读取存储权限结果。') : null,
            h('div', { style: { fontSize: 12, opacity: 0.8 } },
              '统计的是观察到的读取允许规则，不是有效访问权限证明；继承本身不一定是问题。不返回路径、内容或凭据。')),
          protection && protection.vault ? h('div', { className: 'rt-card', style: { lineHeight: 1.8 } },
            h('h4', null, '凭据加密覆盖情况'),
            h('div', { style: { fontSize: 12 } },
              '加密密钥：' + (protection.vault.enabled ? '已配置' : '未配置（不能验证已有密文）')),
            protection.vault.engagement ? [
              h('div', { key: 'project', style: { fontSize: 12 } },
                '统计工作区：' + protection.vault.engagement),
              h('div', { key: 'credential', style: { fontSize: 12 } },
                '凭据 secret_value：加密标记 ' + protection.vault.credential.encrypted
                  + ' · 明文 ' + protection.vault.credential.plaintext),
              h('div', { key: 'webshell', style: { fontSize: 12 } },
                'WebShell pass_key：加密标记 ' + protection.vault.webshell.encrypted
                  + ' · 明文 ' + protection.vault.webshell.plaintext),
              protection.vault.integrity ? h('div', { key: 'integrity', style: { fontSize: 12 } },
                h('b', null, '当前密钥完整性校验'),
                h('div', null, '凭据：已验证 ' + protection.vault.integrity.credential.verified
                  + ' · 失败 ' + protection.vault.integrity.credential.failed
                  + ' · 未校验 ' + protection.vault.integrity.credential.unchecked),
                h('div', null, 'WebShell：已验证 ' + protection.vault.integrity.webshell.verified
                  + ' · 失败 ' + protection.vault.integrity.webshell.failed
                  + ' · 未校验 ' + protection.vault.integrity.webshell.unchecked),
                h('div', { style: { opacity: 0.8 } },
                  '失败表示当前密钥无法认证该密文；可能是密钥不匹配或数据损坏。未校验不代表数据损坏。')) : null,
            ] : h('div', { style: { fontSize: 12 } }, '当前没有可统计的工作区'),
            h('div', { style: { fontSize: 12, opacity: 0.8 } },
              '仅统计当前默认工作区，不显示口令或密钥，也不自动迁移。'
                + ' 加密标记不等于当前密钥能够解密；扫描证据、日志、备份和报告不在统计范围内。')) : null,
          protection && protection.bridge ? h('div', { className: 'rt-card', style: { lineHeight: 1.8 } },
            h('h4', null, 'DSH 管理连接诊断'),
            h('div', { style: { fontSize: 12 } },
              '当前连接本地端点：' + (protection.bridge.acceptedAddress || '未知')
                + ':' + (protection.bridge.acceptedPort || '未知')),
            h('div', { style: { fontSize: 12 } },
              'DSH 服务报告端口：' + (protection.bridge.configuredPort || '未知')),
            h('div', { style: { fontSize: 12, opacity: 0.8 } },
              '这是当前 HTTP 连接实际到达的端点，不是服务器绑定范围。公网可达性、Docker 端口映射和反向代理仍未检测。')) : null,
          protection && protection.artex ? h('div', { className: 'rt-card', style: { lineHeight: 1.8 } },
            h('h4', null, 'ARTEX 本机联动状态'),
            h('div', { style: { fontSize: 12 } }, 'DSH 主机 127.0.0.1:8787：'
              + (protection.artex.state === 'detected' ? '已确认 ARTEX 正在运行'
                : protection.artex.state === 'degraded' ? 'ARTEX 服务异常'
                : protection.artex.state === 'service_candidate' ? '发现候选服务，身份尚未确认'
                : '当前没有发现运行中的 ARTEX')),
            protection.artex.state === 'detected' && protection.artex.version
              ? h('div', { style: { fontSize: 12 } }, '版本：' + protection.artex.version) : null,
            h('div', { style: { fontSize: 12 } }, '隐私联动：'
              + ({
                runtime_observed: '已读取实际 HTTP 监听范围',
                configured_only: '仅有启动配置，尚未观察实际绑定',
                not_configured: '未配置可选只读联动凭据',
                auth_rejected: '只读联动凭据被拒绝',
                unsupported: '当前 ARTEX 不支持只读联动接口',
                invalid_response: '联动状态响应不符合约定',
                unavailable: '联动接口暂时不可用',
                not_inspected: '尚未检测',
              }[protection.artex.privacyExposure] || '尚未检测')),
            protection.artex.privacyScope ? h('div', { style: { fontSize: 12 } },
              'HTTP 监听范围：' + ({
                loopback: '回环接口', all_interfaces: '所有网络接口',
                specific_interface: '指定网络接口', unknown: '未知',
              }[protection.artex.privacyScope] || '未知')
              + (protection.artex.privacySource === 'runtime_listener' ? '（运行时观察）' : '（配置推断）')) : null,
            h('div', { style: { fontSize: 12, opacity: 0.8 } },
              '仅通过本机健康接口及可选只读凭据联动，不共享管理员 JWT、账号或数据库。'
                + ' ARTEX 公网可达性、宿主机端口映射与反向代理仍未检测。'),
            h('button', { className: 'rt-btn', type: 'button',
              onClick: () => setUI({ tab: 'artex' }), style: { marginTop: 8 } },
              '查看 ARTEX 资源与工具')) : null,
          h('div', { className: 'rt-card', style: { lineHeight: 1.8 } },
            h('h4', null, 'ARTEX 隐私总览'),
            h('div', { style: { fontSize: 12 } }, '独立可选凭据，按需读取模型密钥、敏感配置和近期网络活动的汇总，不传输原始地址或密钥。'),
            h('button', { className: 'rt-btn', type: 'button', disabled: artexOverviewBusy,
              onClick: runArtexOverview, style: { marginTop: 8 } }, artexOverviewBusy ? '读取中…' : '检查 ARTEX 隐私总览'),
            artexOverview && artexOverview.ok && artexOverview.summary
              ? h('div', { style: { fontSize: 12, marginTop: 8 } },
                  h('b', null, 'ARTEX 任务网络（模式 B）'),
                  h('div', null, '网络声明：' + (artexOverview.summary.network.mode === 'B'
                    ? artexOverview.summary.network.finalExit === 'matched_expected'
                      ? '模式 B · 预期最终出口 IP 已匹配（逐跳未核验）'
                      : '模式 B · 机场 → VPS1（最终出口未验证）'
                    : artexOverview.summary.network.mode === 'off' ? '未配置隔离 Runner' : '未确认模式 B')),
                  h('div', null, '执行范围：' + (artexOverview.summary.network.scope === 'runner_builtins_intended'
                    ? '仅内置 Runner 工具（配置意图）' : '未报告受控范围')),
                  h('div', null, '出口验证：' + ({
                    not_tested: '未执行',
                    exit_ip_match: '单次出口 IP 与预期匹配',
                    exit_ip_mismatch: '出口 IP 不匹配',
                    probe_failed: '出口探测失败',
                  }[artexOverview.summary.network.verification] || '未知')
                    + ' · 实际出口：' + ({
                      not_tested: '未验证',
                      matches_expected: '匹配预期',
                      mismatch: '不匹配',
                      unavailable: '不可用',
                    }[artexOverview.summary.network.actualEgress] || '未知')
                    + ' · 失败关闭未验证，任务开始前校验未启用；逐跳、DNS/IPv6、模型、MCP、外部浏览器和 Windows 原生任务不在此覆盖范围。'),
                  h('b', null, '模型密钥'),
                  artexOverview.summary.modelKeys.state !== 'complete'
                    ? h('div', null, '数据库不可用，密钥未检查')
                    : h('div', null, '仅密文 ' + artexOverview.summary.modelKeys.encrypted_only
                      + ' · 仅明文 ' + artexOverview.summary.modelKeys.plaintext_only
                      + ' · 混合 ' + artexOverview.summary.modelKeys.mixed
                      + ' · 认证失败 ' + artexOverview.summary.modelKeys.failed
                      + ' · 未校验 ' + artexOverview.summary.modelKeys.unchecked),
                  h('b', null, '敏感配置'),
                  h('div', null, '已检查模型 ' + artexOverview.summary.config.profiles_checked
                    + ' · 需关注 ' + artexOverview.summary.config.findings
                    + ' · 解析不完整 ' + artexOverview.summary.config.incomplete_findings),
                  h('div', null, '模型配置检查：' + ({ complete: '已完成', partial: '部分完成', unavailable: '无法读取', not_inspected: '未检查' }[artexOverview.summary.config.profiles_state] || '未知')),
                  h('div', null, '配置文件：' + ({ readable: '已读取', missing: '不存在', invalid: '格式无效', unreadable: '无法读取', not_inspected: '未检查' }[artexOverview.summary.config.file_state] || '未知')
                    + ' · ' + ({ windows_acl_not_inspected: 'Windows ACL 未检查', group_or_other_read: '存在组或其他用户读取位', no_group_or_other_read: '未发现组或其他用户读取位', not_inspected: '权限未检查' }[artexOverview.summary.config.file_permissions] || '权限未知')),
                  h('b', null, '模型 HTTP 活动'),
                  h('div', null, '累计 ' + artexOverview.summary.outbound.total
                    + ' · 近期 ' + artexOverview.summary.outbound.retained + '/' + artexOverview.summary.outbound.capacity),
                  h('div', null, '近期非 2xx ' + artexOverview.summary.outbound.http_non_2xx
                    + ' · 传输失败 ' + artexOverview.summary.outbound.transport_failures
                    + ' · 超时 ' + artexOverview.summary.outbound.timeouts))
              : artexOverview ? h('div', { style: { fontSize: 12, marginTop: 8 } },
                  ({ not_configured: '未配置独立总览凭据', not_inspected: 'ARTEX 服务尚未确认在线', auth_rejected: '总览凭据被拒绝或旧版不支持', unsupported: '当前 ARTEX 不支持总览接口', invalid_response: '总览响应不符合约定', unavailable: '总览读取失败或超时' }[artexOverview.status] || '无法读取总览')) : null,
            h('div', { style: { fontSize: 12, opacity: 0.8 } }, '未检查不等于安全；HTTP 记录不证明真实网络出口或任务成功。只读诊断不修改配置或发送模型请求。')),
          h('div', { className: 'rt-card' },
            h('h4', null, '保护状态：已保护 / 可启用 / 仍会暴露'),
            protection ? [
              ['protected', '已生效', protection.protected || []],
              ['available', '可启用', protection.available || []],
              ['limitations', '尚不能保护', protection.limitations || []],
            ].map(([key, title, entries]) => h('div', { key, style: { marginTop: 9 } },
              h('b', { style: { fontSize: 12 } }, title + '（' + entries.length + '）'),
              entries.map((item) => h('div', { key: item.id, style: { margin: '5px 0',
                padding: '7px 9px', border: '1px solid var(--dsw-alias-border-l1)',
                borderRadius: 6, fontSize: 12, lineHeight: 1.6 } },
                h('span', { className: 'rt-status-pill rt-status-' + key }, title),
                h('b', null, item.label),
                h('div', { style: { fontSize: 11, opacity: 0.8, marginTop: 4 } }, item.detail)))))
              : h('div', { style: { fontSize: 12 } }, '读取当前真实配置与保护状态中…')),
          h('div', { className: 'rt-card' },
            h('h4', null, '实际生效范围'),
            h('div', { style: { fontSize: 12, lineHeight: 1.8 } },
              saved ? '已保存：' + (saved.mode === 'low-impact' ? '低影响 Nmap' : '标准 Nmap')
                + ' · ' + saved.timeoutSeconds + ' 秒上限 · '
                + (saved.captureDiagnostics ? '保存诊断' : '精简诊断') + ' · '
                + (saved.maskHistory ? '历史界面遮蔽' : '历史界面显示详情')
                + ' · ' + (saved.maskAssetResults ? '资产详情遮蔽' : '资产详情显示')
                + ' · ' + (saved.noReverseDns ? '抑制 Nmap 反向 DNS' : 'Nmap 标准 DNS 行为')
                : '尚未读取已保存配置',
              h('div', null, '本页只显示已保存的设置；尚未保存的修改不会影响扫描。'),
              history ? h('div', null,
                '当前项目已有 ' + history.total + ' 次扫描记录。最近一条：'
                + (history.items && history.items[0]
                  ? history.items[0].kind + ' · ' + history.items[0].status
                  : '暂无记录')) : h('div', null, '选择项目后可查看真实扫描记录数量。'),
              h('div', { style: { opacity: 0.8 } },
                '本地 scan-output 中的原始输出和必要执行清单继续保留，用于核对扫描结果；不会替你删除证据。')))))
    }

    /* ---------------------------------------------------------- 测绘中心：平台总览 + 离线资产检索 */
    let intelSourcesWriteQueue = Promise.resolve()
    function LocalAssetSearchTab(props) {
      const eng = props.engagement
      const [surveyPage, setSurveyPage] = React.useState('overview')
      const surveyPages = [['overview', '总览'], ['sources', '数据源'], ['query', '开始测绘'], ['assets', '本地资产'], ['external', '外部情报与历史'], ['active', '本机测绘']]
      const surveyCard = (id, attrs, ...children) => surveyPage === id ? h('div', attrs, ...children) : null
      const [draft, setDraft] = React.useState('domain="example.org" && port=443')
      const [query, setQuery] = React.useState('')
      const [sort, setSort] = React.useState('discovered')
      const [page, setPage] = React.useState(0)
      const [refresh, setRefresh] = React.useState(0)
      const [result, setResult] = React.useState(null)
      const [error, setError] = React.useState('')
      const [detail, setDetail] = React.useState(null)
      const [detailId, setDetailId] = React.useState(null)
      const [sources, setSources] = React.useState([])
      const [sourceStatus, setSourceStatus] = React.useState({})
      const [chosen, setChosen] = React.useState({ selected: ['local'], preferred: 'local' })
      const [savedSources, setSavedSources] = React.useState(null)
      const [sourceBusy, setSourceBusy] = React.useState(false)
      const [sourceMsg, setSourceMsg] = React.useState('')
      const sourceDraft = React.useRef(chosen)
      const sourceRevision = React.useRef(0)
      const sourceDirty = React.useRef(false)
      // Persist only local survey defaults. Consent to transmit a target is
      // deliberately an ephemeral per-operation checkbox, never a preference.
      const surveyPreferenceKeys = ['useSubfinder', 'includeShodan', 'saveCt', 'saveSubdomains', 'saveDns', 'saveIntel']
      const [surveyPreferences, setSurveyPreferences] = React.useState({
        useSubfinder: false, includeShodan: false, saveCt: false,
        saveSubdomains: false, saveDns: false, saveIntel: false,
      })
      const surveyPreferencesRef = React.useRef(surveyPreferences)
      const savedSurveyPreferences = React.useRef(null)
      const surveyPreferenceRevision = React.useRef(0)
      const [surveyPreferencesReady, setSurveyPreferencesReady] = React.useState(false)
      const [surveyPreferencesBusy, setSurveyPreferencesBusy] = React.useState(false)
      const [surveyPreferencesMessage, setSurveyPreferencesMessage] = React.useState('正在读取测绘偏好…')
      const updateSurveyPreference = (key, checked) => {
        if (!surveyPreferencesReady || surveyPreferencesBusy || !surveyPreferenceKeys.includes(key)) return
        const next = { ...surveyPreferencesRef.current, [key]: !!checked }
        surveyPreferencesRef.current = next
        setSurveyPreferences(next)
        setSurveyPreferencesBusy(true)
        setSurveyPreferencesMessage('正在保存测绘偏好…')
        const revision = ++surveyPreferenceRevision.current
        // Reuse the existing platform-config write queue; unrelated platform
        // selection and survey-preference saves cannot silently race.
        intelSourcesWriteQueue = intelSourcesWriteQueue.then(async () => {
          try {
            const response = await api({ op: 'intelSurveyPreferencesSave', preferences: { [key]: !!checked } })
            if (!response || response.ok !== true || !response.preferences ||
                surveyPreferenceKeys.some(k => typeof response.preferences[k] !== 'boolean') ||
                response.preferences[key] !== !!checked) {
              throw new Error((response && response.error) || '测绘偏好保存回执不一致')
            }
            savedSurveyPreferences.current = response.preferences
            if (revision === surveyPreferenceRevision.current) {
              surveyPreferencesRef.current = response.preferences
              setSurveyPreferences(response.preferences)
              setSurveyPreferencesMessage('测绘偏好已保存；外部查询仍须单次同意。')
            }
          } catch (error) {
            if (revision === surveyPreferenceRevision.current) {
              if (savedSurveyPreferences.current) {
                surveyPreferencesRef.current = savedSurveyPreferences.current
                setSurveyPreferences(savedSurveyPreferences.current)
              }
              setSurveyPreferencesMessage('保存失败，已恢复上次设置：' + String(error?.message || error))
            }
          } finally {
            if (revision === surveyPreferenceRevision.current) setSurveyPreferencesBusy(false)
          }
        })
      }
      const [savedMaskAssets, setMaskAssets] = React.useState(false)
      const temporary = useTemporaryPrivacy()
      const maskAssets = savedMaskAssets || !!temporary?.maskAssetResults
      const [maskSurvey, setMaskSurvey] = React.useState(false)
      const [surveyKind, setSurveyKind] = React.useState('nmap')
      const [surveyTarget, setSurveyTarget] = React.useState('')
      const [surveyPorts, setSurveyPorts] = React.useState('80,443,8080,8443')
      const [surveyCommit, setSurveyCommit] = React.useState(false)
      const [surveyConfirm, setSurveyConfirm] = React.useState(false)
      const [surveyBusy, setSurveyBusy] = React.useState(false)
      const [surveyError, setSurveyError] = React.useState('')
      const [surveyResult, setSurveyResult] = React.useState(null)
      const [inventoryTarget, setInventoryTarget] = React.useState('')
      const [inventoryBusy, setInventoryBusy] = React.useState(false)
      const [inventory, setInventory] = React.useState(null)
      const runInventory = () => {
        if (!eng || !inventoryTarget.trim() || inventoryBusy) return
        setInventoryBusy(true); setInventory(null)
        api({ op: 'scopedIntelInventory', engagement: eng, target: inventoryTarget.trim() }).then(r => {
          setInventoryBusy(false); setInventory(r)
        }, () => { setInventoryBusy(false); setInventory({ error: '读取关联清单失败' }) })
      }
      const [subTarget, setSubTarget] = React.useState('')
      const [subConsent, setSubConsent] = React.useState(false)
      const [subBusy, setSubBusy] = React.useState(false)
      const [subResult, setSubResult] = React.useState(null)
      const runSub = (history = false) => {
        if (!eng || !subTarget.trim() || subBusy || (!history && surveyPreferences.useSubfinder && !subConsent)) return
        setSubBusy(true); setSubResult(null)
        setSubConsent(false) // Consumed for this request, not a standing authorization.
        api({ op: history ? 'scopedSubdomainHistory' : 'scopedSubdomains', engagement: eng,
          target: subTarget.trim(), useSubfinder: surveyPreferences.useSubfinder, confirmExternal: subConsent, commit: surveyPreferences.saveSubdomains }).then(r => {
          setSubBusy(false); setSubResult({ ...r, history })
        }, () => { setSubBusy(false); setSubResult({ error: '子域查询失败' }) })
      }
      const [ctTarget, setCtTarget] = React.useState('')
      const [ctConsent, setCtConsent] = React.useState(false)
      const [ctBusy, setCtBusy] = React.useState(false)
      const [ctResult, setCtResult] = React.useState(null)
      const runCt = (history = false) => {
        if (!eng || !ctTarget.trim() || ctBusy || (!history && !ctConsent)) return
        setCtBusy(true); setCtResult(null)
        setCtConsent(false)
        api({ op: history ? 'scopedCtHistory' : 'scopedCtLookup', engagement: eng,
          target: ctTarget.trim(), confirmExternal: ctConsent, commit: surveyPreferences.saveCt }).then(r => {
          setCtBusy(false); setCtResult({ ...r, history })
        }, () => { setCtBusy(false); setCtResult({ error: 'CT 查询失败' }) })
      }
      const [dnsTarget, setDnsTarget] = React.useState('')
      const [dnsConsent, setDnsConsent] = React.useState(false)
      const [dnsBusy, setDnsBusy] = React.useState(false)
      const [dnsResult, setDnsResult] = React.useState(null)
      const runDns = (history = false) => {
        if (!eng || !dnsTarget.trim() || dnsBusy || (!history && !dnsConsent)) return
        setDnsBusy(true); setDnsResult(null)
        setDnsConsent(false)
        api({ op: history ? 'scopedDnsHistory' : 'scopedDnsLookup', engagement: eng,
          target: dnsTarget.trim(), confirmExternal: dnsConsent, commit: surveyPreferences.saveDns }).then(r => {
          setDnsBusy(false); setDnsResult({ ...r, history })
        }, () => { setDnsBusy(false); setDnsResult({ error: 'DNS 查询失败' }) })
      }
      const [intelTarget, setIntelTarget] = React.useState('')
      const [intelConsent, setIntelConsent] = React.useState(false)
      const [intelBusy, setIntelBusy] = React.useState(false)
      const [intelResult, setIntelResult] = React.useState(null)
      const readIntelHistory = () => {
        if (!eng || !intelTarget.trim() || intelBusy) return
        setIntelBusy(true); setIntelResult(null)
        api({ op: 'scopedIntelHistory', engagement: eng, target: intelTarget.trim() }).then(r => {
          setIntelBusy(false); setIntelResult({ ...r, history: true })
        }, () => { setIntelBusy(false); setIntelResult({ error: '读取历史失败' }) })
      }
      const runIntel = () => {
        if (!eng || !intelConsent || !intelTarget.trim() || intelBusy) return
        setIntelBusy(true); setIntelResult(null)
        setIntelConsent(false)
        const selectedSources = chosen.selected.filter(source => ['internetdb', 'shodan', 'censys'].includes(source))
        api({ op: 'scopedIntelLookup', engagement: eng, target: intelTarget.trim(),
          sources: selectedSources.length ? selectedSources : ['internetdb'],
          confirmExternal: true, commit: surveyPreferences.saveIntel }).then(r => {
          setIntelBusy(false); setIntelResult(r)
          if (r?.imported) setRefresh(n => n + 1)
        }, () => { setIntelBusy(false); setIntelResult({ error: '查询失败' }) })
      }
      const freeSources = [
        { id: 'local', name: '本地资产库', status: 'SQLite · 离线检索', desc: '当前项目的资产、端口、指纹与证据' },
        { id: 'internetdb', name: 'InternetDB', status: '免 Key · 单 IP', desc: '公开历史端口线索' },
        { id: 'ct', name: '证书透明度', status: 'crt.sh · 子域线索', desc: '历史证书名称；需要 *.域名 授权' },
        { id: 'dns', name: 'DNS 查询', status: 'A / AAAA / CNAME', desc: '系统 DNS 解析器' },
      ]
      const [quickSource, setQuickSource] = React.useState('internetdb')
      const [quickTarget, setQuickTarget] = React.useState('')
      const [quickConsent, setQuickConsent] = React.useState(false)
      const [quickBusy, setQuickBusy] = React.useState(false)
      const [quickResponse, setQuickResponse] = React.useState(null)
      const [quickError, setQuickError] = React.useState('')
      const [quickPage, setQuickPage] = React.useState(1)
      const quickRevision = React.useRef(0)
      const [fofaConnection, setFofaConnection] = React.useState(null)
      const [fofaSettings, setFofaSettings] = React.useState(false)
      const [fofaUrl, setFofaUrl] = React.useState('https://fofa.info')
      const [fofaKey, setFofaKey] = React.useState('')
      const [fofaClear, setFofaClear] = React.useState(false)
      const [fofaBusy, setFofaBusy] = React.useState(false)
      const [fofaFeedback, setFofaFeedback] = React.useState('')
      const [fofaTest, setFofaTest] = React.useState(null)
      const fofaDraftChanged = !!fofaKey.trim() || fofaClear ||
        fofaUrl.trim() !== (fofaConnection?.baseUrl || 'https://fofa.info')
      const [censysConnection, setCensysConnection] = React.useState(null)
      const [censysSettings, setCensysSettings] = React.useState(false)
      const [censysPat, setCensysPat] = React.useState('')
      const [censysOrgId, setCensysOrgId] = React.useState('')
      const [censysClearPat, setCensysClearPat] = React.useState(false)
      const [censysClearOrg, setCensysClearOrg] = React.useState(false)
      const [censysBusy, setCensysBusy] = React.useState(false)
      const [censysFeedback, setCensysFeedback] = React.useState('')
      const [censysTest, setCensysTest] = React.useState(null)
      const censysDraftChanged = !!censysPat.trim() || censysClearPat || censysClearOrg ||
        censysOrgId.trim() !== (censysConnection?.organizationId || '')
      React.useEffect(() => {
        let live = true
        api({ op: 'fofaConnectionGet' }).then(r => {
          if (!live) return
          if (r?.ok) { setFofaConnection(r); setFofaUrl(r.baseUrl) }
          else setFofaFeedback(r?.error || 'FOFA 配置读取失败')
        }, () => { if (live) setFofaFeedback('FOFA 配置读取失败') })
        return () => { live = false }
      }, [props.refreshKey])
      React.useEffect(() => {
        let live = true
        api({ op: 'censysConnectionGet' }).then(r => {
          if (!live) return
          if (r?.ok) {
            setCensysConnection(r)
            setCensysOrgId(r.organizationId || '')
          } else setCensysFeedback(r?.error || 'Censys 配置读取失败')
        }, () => { if (live) setCensysFeedback('Censys 配置读取失败') })
        return () => { live = false }
      }, [props.refreshKey])
      React.useEffect(() => {
        quickRevision.current += 1
        setQuickConsent(false); setQuickResponse(null); setQuickError('')
        setQuickBusy(false); setQuickPage(1)
      }, [eng])
      const resetQuick = () => {
        quickRevision.current += 1
        setQuickConsent(false); setQuickResponse(null); setQuickError('')
        setQuickBusy(false); setQuickPage(1)
      }
      const openQuick = id => {
        resetQuick(); setQuickSource(id); setSurveyPage('query')
      }
      const changeFofaPage = next => {
        if (quickBusy || next < 1 || next > 20) return
        quickRevision.current += 1
        setQuickPage(next); setQuickConsent(false); setQuickResponse(null)
        setQuickError('请确认新页码后重新查询')
      }
      const runQuick = () => {
        const target = quickTarget.trim()
        const source = quickSource, pageNumber = quickPage
        if (!eng || quickBusy) return
        if (!target) { setQuickError('请输入已登记目标或本地查询表达式'); return }
        if (quickSource !== 'local' && !quickConsent) {
          setQuickError('请先确认本次外部查询'); return
        }
        const req = quickSource === 'local'
          ? { op: 'localAssetSearch', engagement: eng, query: target, limit: 30 }
          : quickSource === 'fofa'
            ? { op: 'fofaSearch', engagement: eng, target, page: pageNumber, confirmExternal: true }
            : quickSource === 'internetdb'
              ? { op: 'scopedIntelLookup', engagement: eng, target, sources: ['internetdb'],
                confirmExternal: true, commit: false }
              : quickSource === 'censys'
                ? { op: 'scopedIntelLookup', engagement: eng, target, sources: ['censys'],
                  confirmExternal: true, commit: false }
                : { op: quickSource === 'ct' ? 'scopedCtLookup' : 'scopedDnsLookup',
                engagement: eng, target, confirmExternal: true, commit: false }
        const revision = ++quickRevision.current
        setQuickBusy(true); setQuickError(''); setQuickResponse(null); setQuickConsent(false)
        api(req).then(r => {
          if (revision !== quickRevision.current) return
          setQuickBusy(false)
          if (!r?.ok) setQuickError(r?.error || '查询未成功')
          else setQuickResponse({ ...r, quickSource: source })
        }, () => {
          if (revision !== quickRevision.current) return
          setQuickBusy(false); setQuickError('查询失败')
        })
      }
      const saveFofa = () => {
        if (fofaBusy) return
        setFofaBusy(true); setFofaFeedback('正在保存…'); setFofaTest(null)
        api({ op: 'fofaConnectionSave', baseUrl: fofaUrl.trim(),
          ...(fofaKey.trim() ? { key: fofaKey.trim() } : {}),
          ...(fofaClear ? { clearKey: true } : {}) }).then(r => {
          setFofaBusy(false)
          if (!r?.ok) { setFofaFeedback(r?.error || '保存失败'); return }
          setFofaConnection(r); setFofaUrl(r.baseUrl); setFofaKey(''); setFofaClear(false)
          setFofaFeedback('设置已保存，尚未测试连接')
        }, () => { setFofaBusy(false); setFofaFeedback('保存失败') })
      }
      const testFofa = () => {
        if (fofaBusy || !fofaConnection?.configured) return
        setFofaBusy(true); setFofaTest(null)
        api({ op: 'fofaConnectionTest' }).then(r => {
          setFofaBusy(false); setFofaTest(r || { ok: false, error: '没有收到回执' })
        }, () => { setFofaBusy(false); setFofaTest({ ok: false, error: '连接测试失败' }) })
      }
      const saveCensys = () => {
        if (censysBusy || !censysDraftChanged) return
        setCensysBusy(true); setCensysFeedback('正在保存…'); setCensysTest(null)
        const request = {
          ...(censysPat.trim() ? { token: censysPat.trim() } : {}),
          ...(!censysClearOrg && censysOrgId.trim() !== (censysConnection?.organizationId || '')
            ? { organizationId: censysOrgId.trim() } : {}),
          ...(censysClearPat ? { clearToken: true } : {}),
          ...(censysClearOrg ? { clearOrganizationId: true } : {}),
        }
        api({ op: 'censysConnectionSave', ...request }).then(r => {
          setCensysBusy(false)
          if (!r?.ok) { setCensysFeedback(r?.error || '保存失败'); return }
          setCensysConnection(r); setCensysOrgId(r.organizationId || '')
          setCensysPat(''); setCensysClearPat(false); setCensysClearOrg(false)
          setCensysFeedback('设置已保存，尚未测试连接')
        }, () => { setCensysBusy(false); setCensysFeedback('保存失败') })
      }
      const testCensys = () => {
        if (censysBusy || !censysConnection?.configured || censysDraftChanged) return
        setCensysBusy(true); setCensysTest(null)
        api({ op: 'censysConnectionTest' }).then(r => {
          setCensysBusy(false); setCensysTest(r || { ok: false, error: '没有收到回执' })
        }, () => { setCensysBusy(false); setCensysTest({ ok: false, error: '连接测试失败' }) })
      }
      const rows = quickResponse?.quickSource === 'ct' ? quickResponse.names || []
        : quickResponse?.quickSource === 'dns' ? quickResponse.records || []
          : ['internetdb', 'censys'].includes(quickResponse?.quickSource) ? quickResponse.ports || []
            : quickResponse?.items || []
      const formatRow = item => quickResponse.quickSource === 'ct' ? item.name
        : quickResponse.quickSource === 'dns' ? item.type + ' · ' + item.value
          : ['internetdb', 'censys'].includes(quickResponse.quickSource) ? item.port + '/' + item.proto
            : quickResponse.quickSource === 'fofa' ? [item.host, item.ip, item.port,
              item.title, item.product, item.observedAt].filter(Boolean).join(' · ')
              : [item.primary_name, item.ip].filter(Boolean).join(' · ')
      const limit = 30
      React.useEffect(() => {
        setSubConsent(false); setCtConsent(false); setDnsConsent(false); setIntelConsent(false)
        setSurveyConfirm(false)
      }, [eng])
      React.useEffect(() => {
        let live = true
        const revision = sourceRevision.current
        const surveyLoadRevision = surveyPreferenceRevision.current
        intelSourcesWriteQueue.then(() => api({ op: 'intelSourcesGet' })).then((r) => {
          if (!live) return
          if (!r || r.ok !== true || !r.selection) { setSourceMsg((r && r.error) || '读取平台列表失败'); return }
          setSources(Array.isArray(r.intelSources) ? r.intelSources : [])
          setSourceStatus(r.sourceStatus || {})
          setMaskAssets(!!r.maskAssets)
          setMaskSurvey(!!r.maskSurvey)
          // The same authenticated config GET hydrates both independent
          // preference groups; missing fields indicate a stale host bundle.
          if (surveyLoadRevision === surveyPreferenceRevision.current) {
            const loaded = r.surveyPreferences
            if (loaded && surveyPreferenceKeys.every(k => typeof loaded[k] === 'boolean')) {
              savedSurveyPreferences.current = loaded
              surveyPreferencesRef.current = loaded
              setSurveyPreferences(loaded)
              setSurveyPreferencesReady(true)
              setSurveyPreferencesMessage('测绘默认选项已加载；外部提交确认不会保存。')
            } else {
              setSurveyPreferencesReady(false)
              setSurveyPreferencesMessage('当前宿主未提供测绘偏好保存接口，请检查实际加载的插件版本。')
            }
          }
          if (revision !== sourceRevision.current) return
          setSavedSources(r.selection)
          if (sourceDirty.current) return
          sourceDraft.current = r.selection
          setChosen(r.selection)
        }, (e) => { if (live) setSourceMsg(String((e && e.message) || e)) })
        return () => { live = false }
      }, [props.refreshKey])
      const saveSelection = (next) => {
        const revision = ++sourceRevision.current
        sourceDirty.current = true
        sourceDraft.current = next
        setChosen(next); setSourceBusy(true); setSourceMsg('正在保存平台选择…')
        intelSourcesWriteQueue = intelSourcesWriteQueue.then(async () => {
          if (revision !== sourceRevision.current) return
          try {
            const r = await api({ op: 'intelSourcesSave', selection: next })
            if (!r || r.ok !== true || !r.selection ||
                r.selection.preferred !== next.preferred ||
                JSON.stringify(r.selection.selected) !== JSON.stringify(next.selected)) {
              throw new Error((r && r.error) || '保存回执不一致，请重试')
            }
            setSavedSources(r.selection)
            setSourceStatus(r.sourceStatus || {})
            if (revision === sourceRevision.current) {
              sourceDirty.current = false
              setSourceMsg('已保存平台选择；不会自动提交外部查询。')
            }
          } catch (e) {
            if (revision === sourceRevision.current) setSourceMsg('保存失败：' + String((e && e.message) || e))
          } finally {
            if (revision === sourceRevision.current) setSourceBusy(false)
          }
        })
      }
      const toggleSource = (id) => {
        const prev = sourceDraft.current
        const selected = prev.selected.includes(id) ? prev.selected.filter(x => x !== id) : prev.selected.concat(id)
        saveSelection({ selected, preferred: selected.includes(prev.preferred) ? prev.preferred : (selected[0] || 'local') })
      }
      const saveSources = () => saveSelection(sourceDraft.current)
      const activeSources = sources.filter((x) => chosen.selected.includes(x.id))
      const startSurvey = () => {
        if (surveyBusy || !eng) return
        if (!surveyTarget.trim()) { setSurveyError('请输入一个有权限检测的 IP、主机名或 HTTP URL'); return }
        const engagement = eng
        setSurveyBusy(true); setSurveyError(''); setSurveyResult(null)
        setSurveyConfirm(false)
        api({ op: 'localActiveSurvey', engagement, kind: surveyKind,
          target: surveyTarget.trim(), ports: surveyPorts.trim(),
          commit: surveyCommit, confirm: surveyConfirm }).then((r) => {
          setSurveyBusy(false)
          if (!r || r.ok === false) {
            setSurveyError((r && r.error) || '本地测绘执行未成功')
            if (r) setSurveyResult(r)
            return
          }
          setSurveyResult(r)
          if (surveyCommit && r.ingested) setRefresh((n) => n + 1)
        }, (e) => { setSurveyBusy(false); setSurveyError(String((e && e.message) || e)) })
      }
      const examples = [
        ['域名和端口', 'domain="example.org" && port=443'],
        ['网页标题', 'title="登录"'],
        ['服务与产品', 'service="http" || product="nginx"'],
        ['证书线索', 'cert="Example CA"'],
        ['内部资产', '(port=443 || port=8080) && scope=internal'],
      ]
      const search = (value) => {
        const next = String(value === undefined ? draft : value).trim()
        if (!eng) { setError('请先选择靶标'); return }
        if (!next) { setError('请输入搜索表达式'); return }
        setError('')
        setPage(0)
        setDraft(next)
        if (query === next) setRefresh((n) => n + 1)
        else setQuery(next)
      }
      React.useEffect(() => {
        let active = true
        setResult(null); setError(''); setDetail(null); setDetailId(null)
        if (!eng || !query) return () => { active = false }
        api({ op: 'localAssetSearch', engagement: eng, query, sort, limit,
          offset: page * limit }).then((r) => {
          if (!active) return
          if (!r || r.ok === false) setError((r && r.error) || '本地查询失败')
          else setResult(r)
        }, (e) => { if (active) setError(String((e && e.message) || e)) })
        return () => { active = false }
      }, [eng, query, sort, page, refresh, props.refreshKey])
      const inspect = (id) => {
        if (detailId === id) { setDetailId(null); setDetail(null); return }
        const engagement = eng
        setDetailId(id); setDetail(null)
        api({ op: 'asset', engagement, id }).then((r) => {
          if (r && r.ok && r.asset && r.asset.id === id) setDetail(r.asset)
        }, () => {})
      }
      const data = result && result.engagement === eng ? result : null
      const items = (data && data.items) || []
      return h('div', { className: 'rt-main' },
        h('div', { className: 'rt-toolbar' },
          h('b', null, '互联网资产测绘中心'),
          !eng ? h('span', { className: 'rt-tag rt-tag-warn' }, '未选择靶标 · 可管理平台') : null,
          h('span', { className: 'rt-tag rt-tag-live' }, '离线 · SQLite'),
          h('div', { className: 'rt-spacer' }),
          surveyPage === 'assets' ? h('button', { className: 'rt-btn', disabled: !eng, onClick: () => search() }, '刷新资产') : null,
          surveyPage === 'assets' ? h('button', { className: 'rt-btn rt-btn-primary', disabled: !eng,
            onClick: () => search() }, '搜索') : null),
        h('div', { className: 'rt-toolbar', role: 'group', 'aria-label': '测绘中心子页面' },
          surveyPages.map(([id, label]) => h('button', { key: id, type: 'button',
            className: 'rt-btn' + (surveyPage === id ? ' rt-btn-primary' : ''),
            'aria-pressed': surveyPage === id, onClick: () => setSurveyPage(id) }, label))),
        h('div', { className: 'rt-pane rt-survey-pane' },
          !eng && !['overview','sources'].includes(surveyPage) ? h('div', { className: 'rt-card' }, '请先在顶部选择项目，才能查询项目记录。') : null,
          surveyCard('overview', { className: 'rt-card' },
            h('h4', null, '资产测绘'),
            h('div', { className: 'rt-foot' },
              '本地资产、InternetDB、证书透明度和 DNS 查询无需商业 API Key。FOFA 需要配置连接。'),
            h('button', { className: 'rt-btn rt-btn-primary', style: { marginTop: 10 },
              onClick: () => setSurveyPage('query') }, '开始测绘')),
          surveyCard('overview', { className: 'rt-card' },
            h('h4', null, '数据源'),
            h('div', { style: { display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 9 } },
              freeSources.map(x => h('div', { className: 'rt-card', key: x.id, style: { margin: 0 } },
                h('b', null, x.name),
                h('div', { className: 'rt-foot' }, x.status),
                h('div', { style: { fontSize: 12, margin: '8px 0' } }, x.desc),
                h('button', { className: 'rt-btn', onClick: () =>
                  x.id === 'local' ? setSurveyPage('assets') : openQuick(x.id) }, '查询'))))),
          surveyCard('overview', { className: 'rt-card' },
            h('b', null, 'FOFA · ' + (fofaConnection?.configured ? 'Key 已配置（连接未验证）' : 'Key 未配置')),
            h('div', { className: 'rt-foot' }, '通过 FOFA 官方或兼容 API 查询已登记目标。'),
            h('button', { className: 'rt-btn', style: { marginTop: 8 },
              onClick: () => { setSurveyPage('sources'); setFofaSettings(true) } }, 'FOFA 设置')),
          surveyCard('sources', { className: 'rt-card' },
            h('h4', null, '无需 Key'),
            freeSources.map(x => h('div', { key: x.id, style: { display: 'flex', flexWrap: 'wrap',
              gap: 10, alignItems: 'center', padding: '9px 0',
              borderBottom: '1px solid var(--dsw-border, #26334c)' } },
              h('div', { style: { flex: '1 1 220px', fontSize: 12 } },
                h('b', null, x.name), h('div', { className: 'rt-foot' }, x.status + ' · ' + x.desc)),
              h('button', { className: 'rt-btn',
                onClick: () => x.id === 'local' ? setSurveyPage('assets') : openQuick(x.id) }, '查询')))),
          surveyCard('sources', { className: 'rt-card', style: { fontSize: 12 } },
            h('h4', null, '单 IP 被动 API 来源'),
            h('div', { className: 'rt-foot' },
              '勾选后，下面的被动情报查询会调用对应 API。未勾选时使用 InternetDB 免 Key 查询；网站入口不会自动访问。每次外部查询仍需单次确认。'),
            sources.filter(x => ['shodan', 'censys'].includes(x.id)).map(x => h('label', {
              key: x.id, style: { display: 'flex', gap: 9, alignItems: 'flex-start', padding: '9px 0',
                borderBottom: '1px solid var(--dsw-border, #26334c)' },
            },
              h('input', { type: 'checkbox', checked: chosen.selected.includes(x.id), disabled: sourceBusy,
                onChange: () => toggleSource(x.id), style: { marginTop: 3 } }),
              h('div', { style: { flex: 1 } },
                h('b', null, x.name),
                h('div', { className: 'rt-foot' }, (sourceStatus[x.id]?.label || '状态未读取')
                  + ' · ' + (sourceStatus[x.id]?.quota || '额度未检查')),
                h('div', { className: 'rt-foot' }, x.details)))),
            h('div', { className: 'rt-foot', style: { marginTop: 8 } },
              '当前选择：' + (activeSources.filter(x => ['shodan', 'censys'].includes(x.id)).map(x => x.name).join('、') || 'InternetDB 免 Key')),
            sourceMsg ? h('div', { className: sourceMsg.startsWith('保存失败') ? 'rt-err' : 'rt-foot' }, sourceMsg) : null),
          surveyCard('sources', { className: 'rt-card', style: { fontSize: 12 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('h4', { style: { margin: 0 } }, 'FOFA'),
              h('span', { className: 'rt-tag' },
                fofaConnection?.configured ? 'Key 已配置（待测试）' : 'Key 未配置'),
              h('div', { className: 'rt-spacer' }),
              h('button', { className: 'rt-btn', onClick: () => setFofaSettings(v => !v) },
                fofaSettings ? '收起设置' : '设置连接'),
              h('button', { className: 'rt-btn rt-btn-primary',
                disabled: !fofaConnection?.configured, onClick: () => openQuick('fofa') }, '查询')),
            h('div', { className: 'rt-foot' }, '接口地址：' + (fofaConnection?.baseUrl || 'https://fofa.info')),
            fofaSettings ? h('div', { style: { display: 'grid', gap: 9, marginTop: 12 } },
              h('label', null, '接口地址（HTTPS，须兼容 FOFA API）',
                h('input', { className: 'rt-input', style: { width: '100%' }, disabled: fofaBusy,
                  value: fofaUrl, onChange: e => { setFofaUrl(e.target.value); setFofaTest(null); setFofaFeedback('') } })),
              h('label', null, 'FOFA API Key',
                h('input', { type: 'password', autoComplete: 'new-password', className: 'rt-input',
                  style: { width: '100%' }, disabled: fofaBusy, value: fofaKey,
                  placeholder: fofaConnection?.configured ? '留空保留已保存 Key' : '请输入 Key',
                  onChange: e => { setFofaKey(e.target.value); setFofaTest(null); setFofaFeedback('') } })),
              fofaConnection?.configured ? h('label', null,
                h('input', { type: 'checkbox', checked: fofaClear, disabled: fofaBusy,
                  onChange: e => { setFofaClear(e.target.checked); setFofaTest(null) } }), ' 清除已保存 Key') : null,
              h('div', { className: 'rt-foot' }, '更换接口地址需要同时提交该服务的 Key。'),
              h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                h('button', { className: 'rt-btn rt-btn-primary', disabled: fofaBusy,
                  onClick: saveFofa }, fofaBusy ? '处理中…' : '保存配置'),
                h('button', { className: 'rt-btn', disabled: fofaBusy || !fofaConnection?.configured || fofaDraftChanged,
                  onClick: testFofa }, '测试连接')),
              fofaDraftChanged ? h('div', { className: 'rt-foot' }, '保存修改后才能测试当前连接。') : null,
              fofaFeedback ? h('div', { className: 'rt-foot' }, fofaFeedback) : null,
              fofaTest ? h('div', { className: fofaTest.ok ? 'rt-foot' : 'rt-err' },
                fofaTest.ok ? '账户接口连接成功 · ' + fofaTest.testedAt : fofaTest.error) : null) : null),
          surveyCard('sources', { className: 'rt-card', style: { fontSize: 12 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('h4', { style: { margin: 0 } }, 'Censys Platform API v3'),
              h('span', { className: 'rt-tag' }, censysTest?.ok ? '连接已验证' : censysConnection?.storageMode === 'encrypted-local' ? 'PAT 已加密保存（待测试）'
                : censysConnection?.storageMode === 'encrypted-local-locked' ? 'PAT 已保存，但密钥不可用'
                : censysConnection?.storageMode === 'environment' ? 'PAT 来自环境变量'
                  : censysConnection?.storageMode === 'legacy-plaintext' ? '旧版明文 PAT（建议加密迁移）'
                    : censysConnection?.configured ? 'PAT 已配置（待测试）' : 'PAT 未配置'),
              h('div', { className: 'rt-spacer' }),
              h('button', { className: 'rt-btn', onClick: () => setCensysSettings(v => !v) },
                censysSettings ? '收起设置' : '设置连接'),
              h('button', { className: 'rt-btn rt-btn-primary',
                disabled: !censysConnection?.configured, onClick: () => openQuick('censys') }, '单 IP 查询')),
            h('div', { className: 'rt-foot' },
              '官方 API · 单 IP 被动主机查询 · 每次查询消耗 1 credit。连接测试只访问账户额度接口，不执行主机查询。'),
            censysSettings ? h('div', { style: { display: 'grid', gap: 9, marginTop: 12 } },
              h('label', null, 'Personal Access Token（PAT）',
                h('input', { type: 'password', autoComplete: 'new-password', className: 'rt-input',
                  style: { width: '100%' }, disabled: censysBusy, value: censysPat,
                  placeholder: censysConnection?.configured ? '留空保留已保存 PAT' : '请输入 PAT',
                  onChange: e => { setCensysPat(e.target.value); setCensysClearPat(false); setCensysTest(null); setCensysFeedback('') } })),
              h('label', null, 'Organization ID（可选 UUID）',
                h('input', { className: 'rt-input', style: { width: '100%' }, disabled: censysBusy,
                  value: censysOrgId, placeholder: 'Free 用户留空；组织账号可填写 UUID',
                  onChange: e => { setCensysOrgId(e.target.value); setCensysClearOrg(false); setCensysTest(null); setCensysFeedback('') } })),
              censysConnection?.configured && censysConnection?.storageMode !== 'environment' ? h('label', null,
                h('input', { type: 'checkbox', checked: censysClearPat, disabled: censysBusy,
                  onChange: e => { setCensysClearPat(e.target.checked); setCensysTest(null) } }), ' 清除已保存 PAT') : null,
              censysConnection?.organizationConfigured ? h('label', null,
                h('input', { type: 'checkbox', checked: censysClearOrg, disabled: censysBusy,
                  onChange: e => { setCensysClearOrg(e.target.checked); setCensysTest(null) } }), ' 清除已保存 Organization ID') : null,
              h('div', { className: 'rt-foot' },
                '本地 PAT 使用 DSH_PURGE_SECRET_KEY 的 AES-256-GCM 加密保存（需 64 位十六进制密钥）；未配置密钥时可通过进程环境变量 CENSYS_PAT 临时使用；本地加密保存的 PAT 优先于环境变量。PAT 不回显到界面或日志。Starter / Search / Core 组织账号可能需要 API Access 角色。'),
              h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                h('button', { className: 'rt-btn rt-btn-primary', disabled: censysBusy || !censysDraftChanged || (!!censysPat.trim() && !censysConnection?.vaultEnabled),
                  onClick: saveCensys }, censysBusy ? '处理中…' : '保存配置'),
                h('button', { className: 'rt-btn', disabled: censysBusy || !censysConnection?.configured || censysDraftChanged,
                  onClick: testCensys }, '测试连接')),
              censysPat.trim() && !censysConnection?.vaultEnabled ? h('div', { className: 'rt-err' }, '先设置 DSH_PURGE_SECRET_KEY（64 位十六进制字符）才能加密保存 PAT；也可在启动环境中设置 CENSYS_PAT。') : null,
              censysConnection?.credentialError ? h('div', { className: 'rt-err' }, censysConnection.credentialError + '；可以清除旧凭据后重新保存。') : null,
              censysDraftChanged ? h('div', { className: 'rt-foot' }, '保存修改后才能测试当前连接。') : null,
              censysFeedback ? h('div', { className: 'rt-foot' }, censysFeedback) : null,
              censysTest ? h('div', { className: censysTest.ok ? 'rt-foot' : 'rt-err' },
                censysTest.ok ? '账户额度接口连接成功 · ' + censysTest.testedAt + ' · 不消耗查询额度' : censysTest.error) : null) : null),
          surveyCard('query', { className: 'rt-card' },
            h('h4', null, '开始测绘'),
            h('div', { className: 'rt-foot' }, '选择来源，填写当前项目已登记的 IP / 域名或本地检索表达式。'),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 } },
              h('select', { className: 'rt-input', value: quickSource,
                onChange: e => { resetQuick(); setQuickSource(e.target.value) } },
                [...freeSources, { id: 'fofa', name: 'FOFA' }, { id: 'censys', name: 'Censys' }].map(x =>
                  h('option', { key: x.id, value: x.id }, x.name))),
              h('input', { className: 'rt-input', style: { flex: '1 1 250px' },
                value: quickTarget,
                placeholder: quickSource === 'local' ? '例如 domain="example.test"'
                  : ['internetdb', 'censys'].includes(quickSource) ? '已登记范围内的单个 IP' : '已登记的单个域名或 IP',
                onChange: e => { resetQuick(); setQuickTarget(e.target.value) } })),
            quickSource === 'censys' ? h('div', { className: 'rt-foot', style: { marginTop: 8 } },
              'Censys Platform API v3 单 IP 查询会消耗 1 credit；测试连接不消耗查询额度。') : null,
            quickSource !== 'local' ? h('label', { style: { display: 'block', marginTop: 12 } },
              h('input', { type: 'checkbox', checked: quickConsent,
                onChange: e => setQuickConsent(e.target.checked) }),
              ' 确认目标已获授权，同意向所选外部来源提交本次查询') : null,
            h('div', { style: { marginTop: 12, display: 'flex', gap: 8 } },
              h('button', { className: 'rt-btn rt-btn-primary', disabled: !eng || quickBusy,
                onClick: runQuick }, quickBusy ? '正在查询…' : '查询'),
              quickSource === 'fofa' ? h('button', { className: 'rt-btn',
                onClick: () => { setSurveyPage('sources'); setFofaSettings(true) } }, 'FOFA 设置') : null),
            quickSource === 'fofa' ? h('div', { style: { display: 'flex', gap: 8,
              alignItems: 'center', flexWrap: 'wrap', marginTop: 10 } },
              h('button', { className: 'rt-btn', disabled: quickBusy || quickPage <= 1,
                onClick: () => changeFofaPage(quickPage - 1) }, '上一页'),
              h('span', { className: 'rt-foot' }, 'FOFA 第 ' + quickPage + ' 页 / 最多 20 页'),
              h('button', { className: 'rt-btn',
                disabled: quickBusy || quickPage >= 20 ||
                  (quickResponse?.page === quickPage && !quickResponse.hasNext),
                onClick: () => changeFofaPage(quickPage + 1) }, '下一页')) : null,
            quickError ? h('div', { className: 'rt-err' }, quickError) : null,
            quickResponse ? h('div', { style: { marginTop: 12, fontSize: 12 } },
              h('b', null, '本页范围内记录：' + rows.length + (Number.isInteger(quickResponse.total)
                ? ' · 平台返回总数 ' + quickResponse.total : '')),
              h('div', { className: 'rt-foot' }, quickResponse.note || '仅展示本次查询结果。'),
              maskAssets ? h('div', { className: 'rt-foot' }, '资产详情已遮蔽') :
                rows.slice(0, 40).map((row, i) =>
                  h('div', { key: i, style: { padding: '7px 0', overflowWrap: 'anywhere' } }, formatRow(row))),
              !rows.length ? h('div', { className: 'rt-foot' }, '没有符合条件的记录') : null) : null),
          surveyCard('external', { className: 'rt-card', style: { fontSize: 12 } },
            h('b', null, '测绘默认选项'),
            h('div', { className: 'rt-foot' },
              '使用 subfinder 与默认保存结果的勾选会自动保存，刷新后回显；'
              + '向 crt.sh、DNS、第三方工具等外部服务提交目标的授权不会保存，每次操作需明确确认。'),
            h('div', { className: surveyPreferencesMessage.startsWith('保存失败') ? 'rt-err' : 'rt-foot' },
              surveyPreferencesBusy ? '正在保存…' : surveyPreferencesMessage)),
          surveyCard('external', { className: 'rt-card' },
            h('h4', null, '证书透明度 · 子域线索'),
            h('div', { style: { fontSize: 12, marginBottom: 8 } },
              '免费 crt.sh 历史证书查询。需在项目登记 *.域名 授权范围；只保留范围内的具体子域，不访问目标、不验证存活。'),
            h('input', { className: 'rt-input', value: ctTarget, placeholder: '已登记通配范围对应的根域名',
              onChange: e => { setCtTarget(e.target.value); setCtConsent(false); setCtResult(null) } }),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8, fontSize: 12 } },
              h('label', null, h('input', { type: 'checkbox', checked: ctConsent,
                onChange: e => setCtConsent(e.target.checked) }), ' 同意向 crt.sh 提交域名'),
              h('label', null, h('input', { type: 'checkbox', checked: surveyPreferences.saveCt, disabled: !surveyPreferencesReady || surveyPreferencesBusy,
                onChange: e => updateSurveyPreference('saveCt', e.target.checked) }), ' 保存 CT 线索')),
            h('button', { className: 'rt-btn rt-btn-primary', style: { marginTop: 8 },
              disabled: ctBusy || !eng || !ctConsent || !ctTarget.trim(), onClick: () => runCt() },
              ctBusy ? '查询中…' : '查询证书子域'),
            h('button', { className: 'rt-btn', style: { marginTop: 8, marginLeft: 8 },
              disabled: ctBusy || !eng || !ctTarget.trim(), onClick: () => runCt(true) }, '读取 CT 历史'),
            ctResult && (!ctResult.engagement || ctResult.engagement === eng)
              ? h('div', { style: { fontSize: 12, marginTop: 8 } },
                ctResult.error ? h('div', { className: 'rt-err' }, ctResult.error) : null,
                ctResult.ok && ctResult.history ? h('div', null,
                  '本地快照：' + (ctResult.items || []).length + ' 条',
                  (ctResult.items || []).map(item => h('details', { key: item.id },
                    h('summary', null, item.collected_at + ' · ' + item.names.length + ' 个子域'),
                    !maskAssets ? h('div', null, item.names.map(n => h('div', { key: n.name }, n.name))) : null)))
                  : ctResult.ok ? h('div', null,
                    '子域线索：' + (ctResult.names || []).length + (ctResult.truncated ? ' · 已达到结果上限' : '') + ' · ' + (ctResult.imported ? '已保存' : '未保存'),
                    !maskAssets ? h('div', { style: { maxHeight: 280, overflowY: 'auto' } },
                      (ctResult.names || []).map(n => h('div', { key: n.name }, n.name + (n.not_after ? ' · 证书到期 ' + n.not_after : '')))) : null)
                  : null) : null),
          surveyCard('assets', { className: 'rt-card' },
            h('h4', null, '统一资产关联 · 离线清单'),
            h('div', { style: { fontSize: 12, marginBottom: 8 } },
              '关联已保存的 CT、subfinder、DNS 与 IP 被动情报；仅保留授权域名与明确授权 IP。不触网、不验证服务存活，不自动增加资产。'),
            h('input', { className: 'rt-input', value: inventoryTarget, placeholder: '已登记域名或通配范围的根域名',
              onChange: e => { setInventoryTarget(e.target.value); setInventory(null) } }),
            h('button', { className: 'rt-btn rt-btn-primary', style: { marginLeft: 8 },
              disabled: inventoryBusy || !eng || !inventoryTarget.trim(), onClick: runInventory },
              inventoryBusy ? '读取中…' : '生成关联清单'),
            inventory && (!inventory.engagement || inventory.engagement === eng)
              ? h('div', { style: { fontSize: 12, marginTop: 8 } },
                inventory.error ? h('div', { className: 'rt-err' }, inventory.error) : null,
                inventory.ok ? h('div', null,
                  '域名 ' + inventory.names.length + ' · IP ' + inventory.ips.length + ' · 关联 ' + inventory.edges.length,
                  h('div', null, '已排除范围外 DNS 线索：' + inventory.excluded.dns_outside_scope + (inventory.truncated ? ' · 结果达到上限' : '')),
                  !maskAssets ? h('details', null, h('summary', null, '查看关联清单'),
                    h('div', { style: { maxHeight: 300, overflowY: 'auto' } },
                      inventory.names.map(n => h('div', { key: n.name }, n.name + ' · ' + n.evidence.map(e => e.source).join(', '),
                        (n.dns || []).map(r => h('div', { key: r.type + r.value, style: { marginLeft: 12 } }, r.type + ' ' + r.value)))),
                      inventory.ips.map(ip => h('div', { key: ip.ip }, ip.ip + ' · 历史端口 ' + ip.passive_ports.map(p => p.port + '/' + p.proto).join(', '))))) : null,
                  !maskAssets ? h('details', null, h('summary', null, '结构化 JSON（可复制）'),
                    h('textarea', { className: 'rt-textarea', readOnly: true, value: JSON.stringify(inventory, null, 2),
                      style: { width: '100%', minHeight: 140, fontSize: 11 } })) : null) : null) : null),
          surveyCard('assets', { className: 'rt-card' },
            h('h4', null, 'ARTEX 联动'),
            h('p', { className: 'rt-foot' }, '情报同步统一在 ARTEX 联合工作台处理；当前项目及清单目标可直接带入。'),
            h('button', { type: 'button', className: 'rt-btn', onClick: () => setUI({ tab: 'artex', focus: null,
              artexIntel: { engagement: eng, target: inventoryTarget.trim(), revision: Date.now() } }) }, '打开 ARTEX 情报同步')),
          surveyCard('external', { className: 'rt-card' },
            h('h4', null, '统一子域线索 · CT + subfinder'),
            h('div', { style: { fontSize: 12, marginBottom: 8 } },
              '合并已保存 CT 快照，或调用本机已安装的 subfinder 被动数据源。需登记 *.域名；不执行主动探测。点选子域可交给下方 DNS 查询，仍需单独确认。'),
            h('input', { className: 'rt-input', value: subTarget, placeholder: '根域名',
              onChange: e => { setSubTarget(e.target.value); setSubConsent(false); setSubResult(null) } }),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8, fontSize: 12 } },
              h('label', null, h('input', { type: 'checkbox', checked: surveyPreferences.useSubfinder, disabled: !surveyPreferencesReady || surveyPreferencesBusy,
                onChange: e => { updateSurveyPreference('useSubfinder', e.target.checked); setSubConsent(false) } }), ' 使用 subfinder'),
              h('label', null, h('input', { type: 'checkbox', checked: subConsent,
                onChange: e => setSubConsent(e.target.checked) }), ' 同意向工具配置的外部数据源提交域名'),
              h('label', null, h('input', { type: 'checkbox', checked: surveyPreferences.saveSubdomains, disabled: !surveyPreferencesReady || surveyPreferencesBusy,
                onChange: e => updateSurveyPreference('saveSubdomains', e.target.checked) }), ' 保存合并快照')),
            h('button', { className: 'rt-btn rt-btn-primary', style: { marginTop: 8 },
              disabled: subBusy || !eng || !subTarget.trim() || (surveyPreferences.useSubfinder && !subConsent), onClick: () => runSub() },
              subBusy ? '处理中…' : '合并子域线索'),
            h('button', { className: 'rt-btn', style: { marginTop: 8, marginLeft: 8 },
              disabled: subBusy || !eng || !subTarget.trim(), onClick: () => runSub(true) }, '读取合并历史'),
            subResult && (!subResult.engagement || subResult.engagement === eng)
              ? h('div', { style: { fontSize: 12, marginTop: 8 } },
                subResult.error ? h('div', { className: 'rt-err' }, subResult.error) : null,
                subResult.toolStatus ? h('div', null, 'subfinder：' + subResult.toolStatus) : null,
                subResult.history && subResult.ok ? h('div', null, '历史快照：' + (subResult.items || []).length,
                  (subResult.items || []).map(item => h('details', { key: item.id },
                    h('summary', null, item.collected_at + ' · ' + item.names.length + ' 个子域'),
                    !maskAssets ? h('div', null, item.names.map(n => h('div', { key: n.name }, n.name + ' · ' + n.sources.join(', ')))) : null)))
                  : subResult.ok ? h('div', null,
                    '线索：' + (subResult.names || []).length + (subResult.truncated ? ' · 已截断' : '') + ' · ' + (subResult.imported ? '已保存' : '未保存'),
                    !maskAssets ? h('div', { style: { maxHeight: 280, overflowY: 'auto' } },
                      (subResult.names || []).map(n => h('div', { key: n.name },
                        n.name + ' · ' + n.sources.join(', '),
                        h('button', { className: 'rt-btn', style: { marginLeft: 8 }, onClick: () => {
                          setDnsTarget(n.name); setDnsConsent(false); setDnsResult(null)
                        } }, '填入 DNS 核验')))) : null)
                  : null) : null),
          surveyCard('external', { className: 'rt-card' },
            h('h4', null, '免费 DNS 情报 · 单域名'),
            h('div', { style: { fontSize: 12, marginBottom: 8 } },
              '使用系统配置的 DNS 解析器查询 A / AAAA / CNAME，不需要 FOFA Key。解析结果仅作为线索，不会自动扩大项目授权范围或主动扫描解析地址。'),
            h('input', { className: 'rt-input', value: dnsTarget, placeholder: '已登记授权域名',
              onChange: e => { setDnsTarget(e.target.value); setDnsConsent(false); setDnsResult(null) } }),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8, fontSize: 12 } },
              h('label', null, h('input', { type: 'checkbox', checked: dnsConsent,
                onChange: e => setDnsConsent(e.target.checked) }), ' 同意向 DNS 解析器提交域名'),
              h('label', null, h('input', { type: 'checkbox', checked: surveyPreferences.saveDns, disabled: !surveyPreferencesReady || surveyPreferencesBusy,
                onChange: e => updateSurveyPreference('saveDns', e.target.checked) }), ' 保存 DNS 观察')),
            h('button', { className: 'rt-btn rt-btn-primary', style: { marginTop: 8 },
              disabled: dnsBusy || !eng || !dnsConsent || !dnsTarget.trim(), onClick: () => runDns() },
              dnsBusy ? '查询中…' : '查询 DNS 记录'),
            h('button', { className: 'rt-btn', style: { marginTop: 8, marginLeft: 8 },
              disabled: dnsBusy || !eng || !dnsTarget.trim(), onClick: () => runDns(true) }, '读取 DNS 历史'),
            dnsResult && (!dnsResult.engagement || dnsResult.engagement === eng)
              ? h('div', { style: { fontSize: 12, marginTop: 8 } },
                dnsResult.error ? h('div', { className: 'rt-err' }, dnsResult.error) : null,
                dnsResult.history ? h('div', null, '本地历史：' + (dnsResult.items || []).length + ' 条',
                  (dnsResult.items || []).map(item => h('div', { key: item.id },
                    item.collected_at + ' · ' + (maskAssets ? (item.records || []).length + ' 条记录' :
                      (item.records || []).map(r => r.type + ' ' + r.value).join('、')))))
                  : h('div', null, '记录：' + (dnsResult.records || []).length + ' · ' + (dnsResult.imported ? '已保存' : '未保存'),
                    (dnsResult.records || []).map(r => h('div', { key: r.type + r.value },
                      r.type + ' ' + (maskAssets ? '已隐藏' : r.value) + (r.ttl !== undefined ? ' · TTL ' + r.ttl : ''))),
                    (dnsResult.errors || []).map(e => h('div', { key: e.type }, e.type + ': ' + e.code)))) : null),
          surveyCard('external', { className: 'rt-card' },
            h('h4', null, '外部被动情报 · 单 IP'),
            h('div', { style: { fontSize: 12, marginBottom: 8 } },
              '按当前选择调用 InternetDB / Shodan / Censys 的单 IP 被动查询；Censys 每个 IP 消耗 1 credit。仅提交已登记范围内的 IP，不主动探测目标，历史线索不会修改实时端口状态。'),
            h('input', { className: 'rt-input', value: intelTarget, placeholder: '已登记范围内的 IP',
              onChange: e => { setIntelTarget(e.target.value); setIntelConsent(false); setIntelResult(null) } }),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8, fontSize: 12 } },
              h('label', null, h('input', { type: 'checkbox', checked: intelConsent,
                onChange: e => setIntelConsent(e.target.checked) }), ' 同意将该 IP 提交给所选外部平台'),
              h('label', null, h('input', { type: 'checkbox', checked: surveyPreferences.saveIntel, disabled: !surveyPreferencesReady || surveyPreferencesBusy,
                onChange: e => updateSurveyPreference('saveIntel', e.target.checked) }), ' 保存被动情报到本地库')),
            h('button', { className: 'rt-btn rt-btn-primary', style: { marginTop: 8 },
              disabled: intelBusy || !eng || !intelConsent || !intelTarget.trim(), onClick: runIntel },
              intelBusy ? '查询中…' : '查询被动情报'),
            h('button', { className: 'rt-btn', style: { marginTop: 8, marginLeft: 8 },
              disabled: intelBusy || !eng || !intelTarget.trim(), onClick: readIntelHistory }, '读取本地情报历史'),
            intelResult && (!intelResult.engagement || intelResult.engagement === eng)
              ? h('div', { style: { fontSize: 12, marginTop: 8 } },
                intelResult.error ? h('div', { className: 'rt-err' }, intelResult.error) : null,
                (intelResult.errors || []).map(e => h('div', { key: e.source }, e.source + ': ' + e.error)),
                intelResult.history && intelResult.ok ? h('div', null,
                  '本地历史：' + (intelResult.items || []).length + ' 条（不访问外部平台）',
                  (intelResult.items || []).map(item => h('div', { key: item.id, style: { marginTop: 6 } },
                    item.source + ' · ' + item.collected_at + ' · ' + ((item.data?.ports || []).map(p => p.port + '/' + p.proto).join('、') || '无端口线索')))) : null,
                intelResult.ok && !intelResult.history ? h('div', null,
                  '来源：' + (intelResult.results || []).map(r => r.source).join('、') + ' · '
                    + (intelResult.imported ? '已入库' : '仅预览'),
                  h('div', null, '端口线索：' + ((intelResult.ports || []).map(p => p.port + '/' + p.proto + ' (' + p.sources.join(', ') + ')').join('、') || '无')),
                  !maskAssets ? h('div', null, '主机名线索：' + [...new Set((intelResult.results || []).flatMap(r => r.hostnames))].join('、')) : null)
                  : null) : null),
          surveyCard('active', { className: 'rt-card' },
            h('h4', null, '本机主动测绘 · 单目标'),
            h('div', { style: { fontSize: 12, opacity: 0.85, lineHeight: 1.65, marginBottom: 8 } },
              '直接使用本机 Nmap / httpx，不调用 FOFA、Shodan 等厂商。扫描前核对本项目授权范围；未登记范围时需要你明确确认。'
              + ' 可先预览并留存原始记录，或选择将已发现的单目标资产导入本地库。'),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
              h('select', { className: 'rt-input', value: surveyKind,
                onChange: (e) => setSurveyKind(e.target.value), style: { minWidth: 140 } },
                h('option', { value: 'nmap' }, 'Nmap · 端口和服务'),
                h('option', { value: 'httpx' }, 'httpx · Web 服务')),
              h('input', { className: 'rt-input', style: { flex: '1 1 230px' },
                value: surveyTarget, placeholder: surveyKind === 'nmap' ? '单个授权 IP 或域名' : 'https://单个授权目标',
                onChange: (e) => setSurveyTarget(e.target.value) })),
            surveyKind === 'nmap' ? h('label', { style: { display: 'block', fontSize: 12, marginTop: 8 } },
              '端口（仅本次；默认 80,443,8080,8443）',
              h('input', { className: 'rt-input', style: { width: '100%', marginTop: 4 },
                value: surveyPorts, onChange: (e) => setSurveyPorts(e.target.value) })) : null,
            h('div', { style: { display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 10, fontSize: 12 } },
              h('label', null,
                h('input', { type: 'checkbox', checked: surveyCommit,
                  onChange: (e) => setSurveyCommit(e.target.checked) }),
                ' 执行后尝试入库（关闭则仅预览）'),
              h('label', null,
                h('input', { type: 'checkbox', checked: surveyConfirm,
                  onChange: (e) => setSurveyConfirm(e.target.checked) }),
                ' 已核对目标授权（项目未登记范围时必选）')),
            h('button', { className: 'rt-btn rt-btn-primary', style: { marginTop: 10 },
              disabled: surveyBusy || !eng, onClick: startSurvey },
              surveyBusy ? '本机测绘进行中…' : '执行单目标测绘'),
            surveyError ? h('div', { className: 'rt-err' }, surveyError) : null,
            surveyResult ? h('div', { style: { fontSize: 12, marginTop: 9, lineHeight: 1.7 } },
              '结果：' + (surveyResult.status || '未知') + ' · '
                + (surveyCommit ? '入库请求' : '仅预览') + ' · 资产 '
                + (surveyResult.assets || 0) + ' · 端口 ' + (surveyResult.ports || 0),
              surveyResult.output_file
                ? h('div', { style: { overflowWrap: 'anywhere' } },
                    maskSurvey ? '原始文件位置已隐藏' : '已保存原始输出：' + surveyResult.output_file)
                : null,
              h('div', { style: { opacity: 0.8 } },
                '不会因为成功退出就宣称发现已验证；请在「作战 → 扫描记录」检查证据。'))
              : null),
          surveyCard('assets', { className: 'rt-card' },
            h('h4', null, '本地资产组合查询 · 已接通'),
            h('div', { style: { fontSize: 12, lineHeight: 1.7, marginBottom: 9 } },
              '以下查询始终只使用当前项目的 SQLite 资产库，不会对外部平台发起请求。'),
            h('label', { style: { fontSize: 12, display: 'block', marginBottom: 7 } },
              '组合查询：字段=值，可使用 && / || / AND / OR 与括号'),
            h('textarea', { className: 'rt-textarea',
              style: { minHeight: 84, height: 84, resize: 'vertical', fontSize: 12 },
              value: draft, onChange: (e) => setDraft(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); search() }
              } }),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 } },
              examples.map(([label, sample]) => h('button', { key: label, className: 'rt-btn',
                onClick: () => search(sample) }, label))),
            h('div', { style: { marginTop: 9, fontSize: 11, opacity: 0.8 } },
              '可用：domain / host / ip / port / title / banner / url / service / product / app / fingerprint / cert / protocol / scope / source。'
              + ' 不支持未保存的网页正文 body=；证书条件仅检索已保存的证书观察或 TLS 指纹。'),
            h('select', { className: 'rt-input', style: { marginTop: 8, width: 190 },
              value: sort, onChange: (e) => { setSort(e.target.value); setPage(0) } },
              h('option', { value: 'discovered' }, '按发现时间排序'),
              h('option', { value: 'ports' }, '开放端口多优先'),
              h('option', { value: 'ip' }, '按 IP 排序'),
              h('option', { value: 'priority' }, '按已有优先级排序'))),
          surveyPage === 'assets' ? h(React.Fragment, null,
          error ? h('div', { className: 'rt-err' }, error) : null,
          data ? h('div', { className: 'rt-card', style: { fontSize: 12 } },
            '当前项目命中 ' + data.total + ' 项 · 本页 ' + items.length + ' 项。搜索不触网、不触发扫描。')
            : query && !error ? h('div', { className: 'rt-empty' }, '正在查询本地资产库…')
              : h('div', { className: 'rt-empty' }, '填写条件并点击搜索；也可以选择一个示例。'),
          data && items.length === 0 ? h('div', { className: 'rt-empty' }, '没有匹配的已登记资产；不代表互联网中不存在该目标。') : null,
          items.map((item) => h('div', { key: item.id, className: 'rt-card',
            style: { fontSize: 12, lineHeight: 1.65 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('b', null, maskAssets ? '资产标识已隐藏' : (item.primary_name || item.ip)),
              h('span', { className: 'rt-mono', style: { opacity: 0.8 } },
                maskAssets ? 'IP 已隐藏' : item.ip),
              h('span', { className: 'rt-tag' }, item.scope || 'unknown'),
              h('div', { className: 'rt-spacer' }),
              h('button', { className: 'rt-btn', disabled: maskAssets,
                onClick: () => inspect(item.id) },
                detailId === item.id ? '收起详情' : '查看证据详情')),
            h('div', null,
              '开放端口：' + ((item.ports || []).filter((p) => p.state === 'open')
                .map((p) => p.port + (p.service ? '/' + p.service : '')).join(', ') || '无')),
            h('div', { style: { opacity: 0.8 } },
              '指纹：' + ((item.fingerprints || []).map((fp) => [fp.vendor, fp.product, fp.version]
                .filter(Boolean).join(' ')).filter(Boolean).join(' · ') || '未采集')),
            !maskAssets && detailId === item.id ? h('div', { style: { marginTop: 8 } },
              detail && detail.id === item.id
                ? h('div', null,
                    h('div', null, '已登记域名：' + ((detail.names || []).map((n) => n.name).join(', ') || '无')),
                    (detail.ports || []).map((p, i) => h('div', { key: i },
                      p.port + '/' + (p.proto || 'tcp') + ' ' + (p.service || '')
                        + ' ' + (p.product || '') + ' ' + (p.title || ''))),
                    h('div', { style: { opacity: 0.7 } }, '仅展示已有记录；未进行新的资产探测。'))
                : h('div', null, '读取资产详情中…'))
              : null)),
          data && data.total > limit ? h('div', { style: { display: 'flex',
            alignItems: 'center', justifyContent: 'center', gap: 8 } },
            h('button', { className: 'rt-btn', disabled: page === 0,
              onClick: () => setPage((p) => Math.max(0, p - 1)) }, '上一页'),
            h('span', { style: { fontSize: 12 } },
              '第 ' + (page + 1) + ' 页 / 共 ' + Math.ceil(data.total / limit) + ' 页'),
            h('button', { className: 'rt-btn', disabled: (page + 1) * limit >= data.total,
              onClick: () => setPage((p) => p + 1) }, '下一页'))
            : null) : null))
    }

    // Preserve local edits when refreshing or receiving a save acknowledgement.
    function envDraftDelta(before, after) {
      const patch = {}
      for (const key of Object.keys(after || {})) {
        const oldValue = before?.[key], value = after[key]
        if (JSON.stringify(oldValue) === JSON.stringify(value)) continue
        if (value && oldValue && typeof value === 'object' && typeof oldValue === 'object'
            && !Array.isArray(value) && !Array.isArray(oldValue)) {
          patch[key] = envDraftDelta(oldValue, value)
        } else patch[key] = value
      }
      return patch
    }
    function envDraftMerge(base, patch) {
      const next = { ...base }
      for (const [key, value] of Object.entries(patch || {})) {
        next[key] = value && typeof value === 'object' && !Array.isArray(value)
          && next[key] && typeof next[key] === 'object' && !Array.isArray(next[key])
          ? envDraftMerge(next[key], value) : value
      }
      return next
    }

    // Display only evidence actually observed; path presence is not task readiness.
    function envToolReadiness(tool, check) {
      if (!tool.path) return 'missing'
      if (check?.path && check.path !== tool.path) check = null
      if (check?.status === 'runnable' || check?.status === 'probe_verified') return 'verified'
      if (check && ['failed', 'timeout', 'degraded', 'missing'].includes(check.status)) return 'failed'
      return tool.canProbe ? 'unchecked' : 'path-only'
    }
    function envToolSummary(items, checks) {
      const out = { total: 0, located: 0, verified: 0, unchecked: 0, 'path-only': 0, failed: 0, missing: 0 }
      for (const item of items || []) {
        out.total++
        if (item.path) out.located++
        out[envToolReadiness(item, (checks || {})[item.id])]++
      }
      return out
    }

    function envCheckForRevision(check, revision) {
      return check?.ok === true && check.configRevision === revision
        && check.environmentId === 'local' && Array.isArray(check.missingBinDirs) ? check : null
    }

    function KevCatalogCard() {
      const [status, setStatus] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [message, setMessage] = React.useState(null)
      const pending = React.useRef(false)
      const refreshStarted = React.useRef(false)
      React.useEffect(() => {
        let current = true
        api({ op: 'kevCatalogStatus' }).then((result) => {
          if (!current || refreshStarted.current) return
          if (result?.ok) setStatus(result)
          else setMessage({ error: true, text: '无法读取 CISA KEV 缓存状态。' })
        }, () => {
          if (current && !refreshStarted.current) setMessage({ error: true, text: '无法读取 CISA KEV 缓存状态。' })
        })
        return () => { current = false }
      }, [])
      const refresh = async (force) => {
        if (pending.current) return
        pending.current = true
        refreshStarted.current = true
        setBusy(true)
        setMessage(null)
        try {
          const result = await api({ op: 'kevCatalogRefresh', force })
          if (!result?.ok) {
            if (result?.previous?.ok) setStatus(result.previous)
            throw new Error('KEV cache refresh failed')
          }
          setStatus(result)
          setMessage({ text: result.action === 'fresh' ? '缓存仍在保鲜期内。' : 'CISA KEV 缓存已更新。' })
        } catch {
          setMessage({ error: true, text: 'CISA KEV 刷新失败。可稍后重试。' })
        } finally {
          pending.current = false
          setBusy(false)
        }
      }
      return h('section', { className: 'rt-card rt-env-check', 'aria-label': 'CISA KEV 公告缓存' },
        h('h4', null, 'CISA KEV 公告缓存'),
        h('p', { className: 'rt-env-meta' }, status?.available
          ? status.count + ' 条公告 · ' + (status.stale ? '缓存已过保鲜期' : '缓存有效') + ' · 更新于 ' + fmt(status.fetched_at)
          : status ? '未读取到可用缓存。' : message?.error ? '缓存状态未知。' : '正在读取缓存状态…'),
        h('div', { className: 'rt-env-check-heading' },
          h('button', { type: 'button', className: 'rt-btn', disabled: busy, onClick: () => refresh(false) },
            '按保鲜窗口刷新'),
          h('button', { type: 'button', className: 'rt-btn', disabled: busy, onClick: () => refresh(true) },
            '强制重下')),
        busy ? h('p', { role: 'status', className: 'rt-env-meta' }, '正在检查公告缓存…') : null,
        message ? h('p', { role: 'status', className: message.error ? 'rt-err' : 'rt-env-meta' }, message.text) : null)
    }

    function EnvTab(props) {
      const refreshKey = props.refreshKey || 0
      const [section, setSection] = React.useState(props.initialSection || 'summary')
      React.useEffect(() => { if (props.initialSection) setSection(props.initialSection) }, [props.initialSection, props.navigationRevision])
      const sections = [
        ['summary', '环境总览'], ['tools', '工具管理'], ['execution', '执行环境'], ['diagnostics', '诊断与修复'],
        ['network', '网络配置'], ['local-search', '测绘中心'], ['privacy', '本机隐私'], ['artex', 'ARTEX 联动'],
      ]
      const primarySections = sections.slice(0, 4)
      const extraSections = sections.slice(4)
      const activeExtra = extraSections.find(([id]) => id === section)
      const paneRef = React.useRef(null)
      const directoryRef = React.useRef(null)
      const searchDirsRef = React.useRef(null)
      const toolFilterRef = React.useRef(null)
      const pendingFocus = React.useRef(null)
      React.useLayoutEffect(() => {
        if (paneRef.current) paneRef.current.scrollTop = 0
        pendingFocus.current?.current?.focus()
        pendingFocus.current = null
      }, [section])
      const sectionCard = (id, attrs, ...children) => section === id ? h('div', attrs, ...children) : null
      const [data, setData] = React.useState(null)
      const [draft, setDraftState] = React.useState(null)
      const draftRef = React.useRef(null)
      const savedDraftRef = React.useRef(null)
      const configBusyRef = React.useRef(false)
      const refreshQueued = React.useRef(false)
      const evidenceScope = React.useRef({ revision: null })
      const [savedCheck, setSavedCheck] = React.useState(null)
      const [savedCheckBusy, setSavedCheckBusy] = React.useState(false)
      const [runtimeInitBusy, setRuntimeInitBusy] = React.useState(false)
      const setDraft = (update) => {
        const next = typeof update === 'function' ? update(draftRef.current) : update
        draftRef.current = next
        setDraftState(next)
      }
      const dirty = !!draft && Object.keys(envDraftDelta(savedDraftRef.current, draft)).length > 0
      const [err, setErr] = React.useState(null)
      const [msg, setMsg] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [networkCheck, setNetworkCheck] = React.useState({})
      const [networkChecking, setNetworkChecking] = React.useState('')
      const [pluginProxy, setPluginProxy] = React.useState(null)
      const networkGeneration = React.useRef(0)
      const readPluginProxy = async () => {
        const generation = ++networkGeneration.current
        setPluginProxy(null); setNetworkCheck({}); setNetworkChecking('')
        try {
          const r = await api({ op: 'proxyConfigGet' })
          if (generation === networkGeneration.current) {
            setPluginProxy(r || { ok: false, error: '未收到插件代理配置' })
          }
        } catch {
          if (generation === networkGeneration.current) setPluginProxy({ ok: false, error: '无法读取插件代理配置' })
        }
      }
      React.useEffect(() => {
        if (section === 'network') void readPluginProxy()
        return () => { networkGeneration.current += 1 }
      }, [section, refreshKey])

      const runNetworkCheck = async (kind) => {
        if (networkChecking || (kind === 'proxy' && !pluginProxy?.ok)) return
        const generation = networkGeneration.current
        setNetworkChecking(kind)
        setNetworkCheck(prev => ({ ...prev, [kind]: null }))
        try {
          const result = await api(kind === 'proxy'
            ? { op: 'proxyConfigTest', expectedProxyRevision: pluginProxy.proxyRevision }
            : { op: 'environmentNetworkProbe', kind })
          if (generation !== networkGeneration.current) return
          if (result?.code === 'proxy_config_changed' || result?.code === 'proxy_config_unavailable') {
            setPluginProxy({ ok: false, error: result.error })
          }
          setNetworkCheck(prev => ({ ...prev, [kind]: result || { ok: false, error: '未收到检测结果' } }))
        } catch {
          if (generation === networkGeneration.current) {
            setNetworkCheck(prev => ({ ...prev, [kind]: { ok: false, error: '没有收到网络检测结果，请重试。' } }))
          }
        } finally {
          if (generation === networkGeneration.current) setNetworkChecking('')
        }
      }
      // Explicit, plugin-scoped Mode B setup. No TUN or subscription access.
      const emptyModeBVps = () => ({ server: '', port: '443', uuid: '',
        servername: '', publicKey: '', shortId: '' })
      const [flClashLocal, setFlClashLocal] = React.useState(null)
      const [modeBVps1, setModeBVps1] = React.useState(emptyModeBVps)
      const [modeBVps2, setModeBVps2] = React.useState(emptyModeBVps)
      const [modeBUseVps2, setModeBUseVps2] = React.useState(false)
      const [modeBExitIp, setModeBExitIp] = React.useState('')
      const [modeBResult, setModeBResult] = React.useState(null)
      const [modeBBusy, setModeBBusy] = React.useState('')
      const detectFlClash = async () => {
        if (modeBBusy) return
        setModeBBusy('detect')
        setModeBResult(null)
        try {
          const found = await api({ op: 'proxyLocalDiscover' })
          setFlClashLocal(found)
        } catch {
          setFlClashLocal({ ok: false, status: 'discovery_failed' })
        } finally { setModeBBusy('') }
      }
      const modeBVlessNode = (vps) => ({
        type: 'vless', server: vps.server.trim(), port: Number(vps.port),
        uuid: vps.uuid.trim(), tls: true, servername: vps.servername.trim(),
        'reality-opts': { 'public-key': vps.publicKey.trim(), 'short-id': vps.shortId.trim() },
      })
      const saveModeBFromPage = async () => {
        if (modeBBusy) return
        if (!flClashLocal?.found || !flClashLocal?.loopbackListening
            || !flClashLocal?.endpoint || flClashLocal?.requiresAuth) {
          setModeBResult({ ok: false, message: '请先检测可用且无需本地认证的 FlClash 代理端口。' })
          return
        }
        const required = (vps) => vps.server.trim() && vps.port.trim() && vps.uuid.trim()
          && vps.servername.trim() && vps.publicKey.trim()
        if (!required(modeBVps1) || (modeBUseVps2 && !required(modeBVps2))) {
          setModeBResult({ ok: false, message: '请先补齐每台 VPS 的 IP、端口、VLESS UUID、REALITY SNI 与公钥。' })
          return
        }
        setModeBBusy('save')
        setModeBResult(null)
        try {
          const nodes = [flClashLocal.endpoint, modeBVlessNode(modeBVps1)]
          if (modeBUseVps2) nodes.push(modeBVlessNode(modeBVps2))
          const saved = await api({ op: 'proxyProfileSave', profile: {
            kind: 'mihomo-chain', name: 'Purge 模式 B 多跳', nodes,
          } })
          if (!saved?.ok || !saved.savedId) throw new Error(saved?.error || '保存节点失败')
          const selected = await api({ op: 'proxyPoolSave', settings: {
            enabled: true, strictEgress: true, autoConnect: false, activeId: saved.savedId,
          } })
          if (!selected?.ok) throw new Error(selected?.error || '激活节点失败')
          if (modeBUseVps2 && !modeBExitIp.trim()) setModeBExitIp(modeBVps2.server.trim())
          setModeBVps1(v => ({ ...v, uuid: '', publicKey: '', shortId: '' }))
          setModeBVps2(v => ({ ...v, uuid: '', publicKey: '', shortId: '' }))
          setModeBResult({ ok: true, message: '模式 B 已保存并设为插件活动节点；严格出口开启，实际链路尚未验证。' })
        } catch (e) {
          setModeBResult({ ok: false, message: String(e?.message || '模式 B 保存失败') })
        } finally { setModeBBusy('') }
      }
      const verifyModeBFromPage = async () => {
        if (modeBBusy) return
        setModeBBusy('verify')
        setModeBResult(null)
        try {
          const result = await api({ op: 'proxyModeBVerify', expectedExitIp: modeBExitIp.trim() })
          setModeBResult(result?.ok
            ? { ok: true, message: '本次插件请求的出口 IP 与预期 VPS2 匹配；中间跳及全局流量仍未验收。' }
            : { ok: false, message: result?.error || '实际出口未通过验证' })
        } catch {
          setModeBResult({ ok: false, message: '网络请求失败，不能证明出口正确。' })
        } finally { setModeBBusy('') }
      }
      const exportModeBForArtex = async () => {
        if (modeBBusy) return
        if (!window.confirm('将从 Purge 本机私有代理池导出 ARTEX Docker 配置。下载文件包含机场入口及 VPS 代理凭据，必须保存在本机私密位置，切勿提交到 Git。继续导出？')) return
        setModeBBusy('export')
        setModeBResult(null)
        try {
          const result = await api({ op: 'proxyModeBExportArtex' })
          if (!result?.ok || typeof result.yaml !== 'string' || !result.yaml.trim()) {
            throw new Error(result?.error || '当前没有可导出的严格模式 B 链路')
          }
          const blob = new Blob([result.yaml], { type: 'application/yaml;charset=utf-8' })
          const objectUrl = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = objectUrl
          link.download = result.filename || 'config.yaml'
          document.body.appendChild(link)
          link.click()
          link.remove()
          window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
          setModeBResult({
            ok: true,
            message: '已导出 ARTEX Docker 配置（' + result.hopCount + ' 跳，最终节点 ' + result.finalExit + '）。将文件放入 ARTEX/network/mode-b/ 并命名为 config.yaml。FlClash 入口必须允许 Docker host-gateway 访问；若仅监听 127.0.0.1，ARTEX 无法连接。该文件包含凭据，请勿提交 Git。'
          })
        } catch (error) {
          setModeBResult({ ok: false, message: String(error?.message || 'ARTEX 配置导出失败') })
        } finally { setModeBBusy('') }
      }
      const modeBVpsFields = (title, vps, setVps) => h('div', {
        style: { border: '1px solid var(--rt-border,#404550)', borderRadius: 7, padding: 10, marginTop: 8 },
      },
        h('b', null, title),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(175px,1fr))', gap: 8, marginTop: 8 } },
          [['server', 'VPS 公网 IP'], ['port', '代理端口'], ['uuid', 'VLESS UUID'],
            ['servername', 'REALITY SNI'], ['publicKey', 'REALITY 公钥'], ['shortId', 'REALITY short-id']].map(([field, label]) =>
            h('label', { key: field, style: { display: 'block', fontSize: 12 } }, label,
              h('input', { className: 'rt-input', style: { width: '100%', marginTop: 4 },
                type: field === 'uuid' ? 'password' : 'text',
                value: vps[field] || '', autoComplete: 'off',
                onChange: e => setVps(prev => ({ ...prev, [field]: e.target.value })) }))))
      )
      const modeBNetworkCard = () => h('div', { className: 'rt-card' },
        h('h4', null, '模式 B · FlClash 自动入口 → VPS1 → VPS2'),
        h('p', { className: 'rt-foot' },
          '不需要开启 TUN，也不用填写机场订阅。只读取 Windows 已知 FlClash 本地配置和检查 127.0.0.1 监听；不扫描外网，不修改系统代理。'),
        h('button', { className: 'rt-btn', disabled: !!modeBBusy,
          onClick: detectFlClash }, modeBBusy === 'detect' ? '正在检测…' : '检测 FlClash 本地代理'),
        flClashLocal ? h('div', { className: 'rt-foot', style: { marginTop: 7 } },
          flClashLocal.found && flClashLocal.loopbackListening
            ? '候选入口：' + flClashLocal.endpoint.type + '://' + flClashLocal.endpoint.server
              + ':' + flClashLocal.endpoint.port
              + (flClashLocal.requiresAuth ? '（配置含本地认证，暂不能自动填入凭据）' : '（本地端口有监听，身份及上游未验证）')
            : ({
              windows_only: '当前不是 Windows 进程。WSL/Linux 内的 127.0.0.1 不等于 Windows 的 127.0.0.1。',
              config_not_found: '没有找到 FlClash 已知的 Windows 配置文件；不会猜测端口。',
              no_proxy_port: 'FlClash 配置未开启 HTTP/SOCKS 监听；TUN 本身不能代替代理端口。',
              listener_unavailable: '配置有端口，但本机监听未就绪；请在 FlClash 内核运行后再检测。',
            }[flClashLocal.status] || '本地入口未确认。')) : null,
        modeBVpsFields('VPS1 · VLESS + REALITY', modeBVps1, setModeBVps1),
        h('label', { style: { display: 'block', marginTop: 9, fontSize: 12 } },
          h('input', { type: 'checkbox', checked: modeBUseVps2,
            onChange: e => setModeBUseVps2(e.target.checked) }), ' 启用 VPS2（三跳最终出口）'),
        modeBUseVps2 ? modeBVpsFields('VPS2 · VLESS + REALITY', modeBVps2, setModeBVps2) : null,
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 11 } },
          h('button', { className: 'rt-btn rt-btn-primary', disabled: !!modeBBusy,
            onClick: saveModeBFromPage }, modeBBusy === 'save' ? '正在保存…' : '确认入口并保存模式 B')),
        h('p', { className: 'rt-foot' },
          '保存只影响 Purge 插件 HTTP 请求，节点密钥保留在本地私有代理池文件；配置成功不代表三跳连通。HY2 仍可保留在 VPS 上，但此链路当前使用 VLESS TCP 中转。'),
        h('div', { style: { marginTop: 10 } },
          h('label', { style: { fontSize: 12 } }, '预期 VPS2 公网 IPv4（仅三跳验收使用）',
            h('input', { className: 'rt-input', style: { width: '100%', marginTop: 4 },
              placeholder: '填写真实 VPS2 公网 IPv4', value: modeBExitIp,
              onChange: e => setModeBExitIp(e.target.value), autoComplete: 'off' })),
          h('button', { className: 'rt-btn', style: { marginTop: 7 },
            disabled: !!modeBBusy || !modeBExitIp.trim(), onClick: verifyModeBFromPage },
            modeBBusy === 'verify' ? '正在验证…' : '验证插件 VPS2 出口（无需命令）'),
          h('button', { className: 'rt-btn', style: { marginTop: 7 },
            disabled: !!modeBBusy, onClick: exportModeBForArtex },
            modeBBusy === 'export' ? '正在生成配置…' : '导出 ARTEX Docker 配置（包含凭据）')),
        modeBResult ? h('p', { className: modeBResult.ok ? 'rt-foot' : 'rt-note' },
          modeBResult.message) : null,
        h('p', { className: 'rt-foot' },
          '导出只生成 ARTEX 私有 Mihomo 配置，不启动 ARTEX、不修改 Docker/Windows 网络；ARTEX 的隔离执行器仍需单独启动并完成出口验证。导出文件含凭据，绝不可提交仓库。'),
        h('p', { className: 'rt-foot' },
          '范围提示：不能据此认定 Harness 模型、外部 MCP、Windows TUN 或整机 DNS/IPv6 已受到保护。'))
      const [folderPath, setFolderPath] = React.useState('')
      const [toolSearch, setToolSearch] = React.useState('')
      const [toolGroup, setToolGroup] = React.useState('all')
      const [toolStatusFilter, setToolStatusFilter] = React.useState('all')
      const [toolChecks, setToolChecks] = React.useState({})
      const [checkingTool, setCheckingTool] = React.useState(null)
      const [taskId, setTaskId] = React.useState('services')
      const [taskPlan, setTaskPlan] = React.useState(null)
      const [environmentTaskPlan, setEnvironmentTaskPlan] = React.useState(null)
      const [preferredEnvironment, setPreferredEnvironment] = React.useState('local')
      const [environmentTaskBusy, setEnvironmentTaskBusy] = React.useState(false)
      const [taskBusy, setTaskBusy] = React.useState(false)
      const [environmentSnapshot, setEnvironmentSnapshot] = React.useState(null)
      const [environmentBusy, setEnvironmentBusy] = React.useState(false)
      const [environmentError, setEnvironmentError] = React.useState('')
      const [wslSelectedTool, setWslSelectedTool] = React.useState('nmap')
      const [wslChecks, setWslChecks] = React.useState({})
      const [wslChecking, setWslChecking] = React.useState(null)
      const [dockerTool, setDockerTool] = React.useState('nmap')
      const [dockerResults, setDockerResults] = React.useState({})
      const [dockerBusy, setDockerBusy] = React.useState(null)
      const [kaliCheck, setKaliCheck] = React.useState(null)
      const [kaliToolCheck, setKaliToolCheck] = React.useState(null)
      const [kaliProbeResults, setKaliProbeResults] = React.useState({})
      const [kaliBusy, setKaliBusy] = React.useState('')
      const [kaliToolId, setKaliToolId] = React.useState('nmap')
      const [capabilityMatrix, setCapabilityMatrix] = React.useState(null)
      const [matrixBusy, setMatrixBusy] = React.useState(false)
      const [matrixError, setMatrixError] = React.useState('')
      const [matrixGroup, setMatrixGroup] = React.useState('all')
      const [matrixQuery, setMatrixQuery] = React.useState('')
      const [adminProbeBusy, setAdminProbeBusy] = React.useState(false)
      const [adminProbeResult, setAdminProbeResult] = React.useState(null)
      const adminProbeRevision = React.useRef(0)

      const applyDraftFrom = (r, baseline = savedDraftRef.current) => {
        adminProbeRevision.current += 1
        setAdminProbeResult(null)
        const c = (r && r.config) || {}
        const next = {
          platform: c.platform || 'auto',
          toolkitDir: c.toolkitDir || '',
          nucleiTemplatesDir: c.nucleiTemplatesDir || '',
          binDirsText: (c.binDirs || []).join('\n'),
          tools: Object.assign({}, c.tools || {}),
          customTools: Array.isArray(c.customTools) ? c.customTools.map((t) => ({ name: t.name || '', path: t.path || '' })) : [],
          planning: { preferredToolByTask: Object.assign({}, c.planning?.preferredToolByTask || {}) },
          kaliVm: Object.assign({ host: '', user: 'kali', port: 22, identityFile: '' }, c.kaliVm || {}),
          vps: Object.assign({ user: 'ubuntu', domain: '', ipv4: '', ipv6: '', addressMode: 'auto', identityFile: '' }, c.vps || {}),
          vpsAdminRoute: { target: c.vpsAdminRoute?.target || '', jumps: Array.isArray(c.vpsAdminRoute?.jumps) ? [...c.vpsAdminRoute.jumps] : [] },
          // null = preserve; an explicit empty string = clear on save.
          env: { FOFA_KEY: null },
          notes: c.notes || '',
        }
        const edits = baseline && draftRef.current ? envDraftDelta(baseline, draftRef.current) : {}
        const previousToolkit = savedDraftRef.current?.toolkitDir
        savedDraftRef.current = next
        setDraft(envDraftMerge(next, edits))
        setFolderPath(current => !current || current === previousToolkit ? next.toolkitDir : current)
      }

      const resetEvidence = (revision, topologyOnly = false) => {
        evidenceScope.current = { revision }
        if (!topologyOnly) setSavedCheck(null)
        setToolChecks({})
        setEnvironmentSnapshot(null)
        setCapabilityMatrix(null)
        setWslChecks({})
        setDockerResults({})
        setKaliCheck(null)
        setKaliToolCheck(null)
        setKaliProbeResults({})
        setTaskPlan(null)
        setEnvironmentTaskPlan(null)
        setEnvironmentError('')
        setMatrixError('')
      }
      const unavailableConfig = (message) => {
        resetEvidence(null)
        adminProbeRevision.current += 1
        setAdminProbeResult(null)
        setData(null)
        setErr(message)
      }
      const acceptReceipt = (r) => {
        if (!r?.ok || typeof r.configRevision !== 'string') return false
        if (evidenceScope.current.revision !== r.configRevision) resetEvidence(r.configRevision)
        setSavedCheck(envCheckForRevision(r.configCheck, r.configRevision))
        setData(r)
        setErr(null)
        return true
      }
      const readSaved = async () => {
        try {
          const r = await api({ op: 'platformConfigGet' })
          if (acceptReceipt(r)) {
            applyDraftFrom(r)
            return true
          }
          unavailableConfig(r?.error || '读取环境配置失败，请刷新重试。')
        } catch {
          unavailableConfig('读取环境配置失败，请刷新重试。')
        }
        return false
      }
      const transact = async fn => {
        if (configBusyRef.current) return
        configBusyRef.current = true
        setBusy(true); setMsg(null)
        try {
          await fn()
          // A workspace refresh during a save must not disappear behind the write.
          while (refreshQueued.current) {
            refreshQueued.current = false
            await readSaved()
          }
        } finally {
          configBusyRef.current = false
          setBusy(false)
        }
      }
      const load = () => {
        if (configBusyRef.current) { refreshQueued.current = true; return }
        return transact(readSaved)
      }
      React.useEffect(() => { void load(); return () => { refreshQueued.current = false } }, [refreshKey])

      const mutateConfig = (request, onSaved) => transact(async () => {
        const expectedRevision = evidenceScope.current.revision
        if (expectedRevision === null) return
        try {
          const r = await api({ ...request, expectedRevision })
          if (r?.code === 'config_conflict') {
            resetEvidence(null)
            const readBack = await readSaved()
            setMsg({ err: readBack
              ? '另一处已保存新配置，已读回最新配置并保留你的草稿。核对后再次保存。'
              : '另一处已保存新配置。草稿仍在，请刷新后再核对保存。' })
          } else if (r?.code === 'config_unavailable' || r?.code === 'config_readback_failed' || !r) {
            unavailableConfig(r?.error || '无法确认是否写入，请刷新读回后再试。')
          } else if (!acceptReceipt(r)) {
            if (r.ok) unavailableConfig('保存回执缺少配置版本，请刷新读回后再试。')
            else setMsg({ err: r.error || '保存失败' })
          } else {
            onSaved(r)
          }
        } catch {
          unavailableConfig('无法确认是否写入，请刷新读回后再试。')
        }
      })

      const save = () => {
        if (!draftRef.current || !savedDraftRef.current || evidenceScope.current.revision === null) return
        const submitted = draftRef.current
        const toConfig = (draft) => ({
          platform: draft.platform,
          toolkitDir: draft.toolkitDir,
          nucleiTemplatesDir: draft.nucleiTemplatesDir,
          binDirs: String(draft.binDirsText || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean),
          tools: draft.tools,
          customTools: draft.customTools || [],
          planning: draft.planning,
          kaliVm: draft.kaliVm,
          vps: draft.vps,
          vpsAdminRoute: draft.vpsAdminRoute,
          env: draft.env,
          notes: draft.notes,
        })
        const before = toConfig(savedDraftRef.current)
        const after = toConfig(submitted)
        const delta = envDraftDelta(before, after)
        // Only tools/env are merged by key in savePlatformConfig. Other fields
        // (including nested planning/SSH structures) are replaced as a whole.
        const config = Object.fromEntries(Object.keys(delta).map(key =>
          [key, key === 'tools' || key === 'env' ? delta[key] : after[key]]))
        config.envAdaptConfigured = true
        config.envAdaptSkip = false
        return mutateConfig({ op: 'platformConfigSave', config }, (r) => {
          applyDraftFrom(r, submitted)
          setMsg({ ok: '已保存并读回 · ' + (r.config.path || '$DSH_HOME/redteam/config.json') })
        })
      }

      const assignFolder = () => {
        const dir = String(folderPath || (draft && draft.toolkitDir) || '').trim()
        if (!dir) { setMsg({ err: '请先填写工具所在文件夹路径' }); return }
        return mutateConfig({ op: 'platformAssignToolkit', dir }, (r) => {
          applyDraftFrom(r)
          setMsg({
            ok: '已保存并读回：分配了 ' + (r.assignedCount || 0) + ' 个工具'
              + (r.nucleiTemplatesDir ? '，并识别 nuclei-templates' : ''),
          })
        })
      }

      const canObserve = () => !configBusyRef.current && evidenceScope.current.revision !== null
      const observeSaved = async (request, publish, done) => {
        const scope = evidenceScope.current
        try {
          const r = await api({ ...request, expectedRevision: scope.revision })
          if (evidenceScope.current !== scope) return
          if (r?.code === 'config_conflict' || r?.code === 'config_unavailable') {
            unavailableConfig(r.error)
            return
          }
          if (r?.configRevision !== scope.revision) {
            publish({ ok: false, status: 'failed', error: r?.error || '无法确认检测使用的配置，请重试。' })
            return
          }
          publish(r)
        } catch {
          if (evidenceScope.current === scope) publish({ ok: false, status: 'failed', error: '没有收到检测结果，请重试。' })
        } finally { done() }
      }
      const checkSavedConfig = () => {
        if (!canObserve() || savedCheckBusy) return
        setSavedCheckBusy(true)
        setSavedCheck(null)
        return observeSaved({ op: 'platformConfigCheck' }, r => setSavedCheck(!r.ok ? r
          : envCheckForRevision(r, evidenceScope.current.revision) || { ok: false, error: '本机检查明细不完整。' }),
          () => setSavedCheckBusy(false))
      }

      /* 运行时目录：预览只读；落盘必须由用户点按钮（create: true）。 */
      const prepareRuntimeDirsNow = () => {
        if (!canObserve() || busy || savedCheckBusy || runtimeInitBusy) return
        const expectedRevision = evidenceScope.current.revision
        if (expectedRevision === null) return
        setRuntimeInitBusy(true); setMsg(null)
        return api({ op: 'platformRuntimeDirsPrepare', create: true, expectedRevision })
          .then((r) => {
            if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '运行时目录初始化失败' }); return }
            setSavedCheck(r)
            const rd = r.runtimeDirs
            setMsg({ ok: rd && rd.ok
              ? ('运行时目录已就绪：新建 ' + rd.created.length + ' 个，保留 ' + rd.kept.length + ' 个')
              : '运行时目录检查完成' })
          })
          .catch(() => setMsg({ err: '运行时目录初始化失败，请重试。' }))
          .finally(() => setRuntimeInitBusy(false))
      }

      const planForTask = () => {
        if (busy || taskBusy) return
        setTaskBusy(true)
        setTaskPlan(null)
        const scope = evidenceScope.current
        api({ op: 'platformTaskPlan', task: taskId }).then((result) => {
          setTaskBusy(false)
          if (scope !== evidenceScope.current) return
          setTaskPlan(result || { ok: false, error: '工具选择没有返回结果' })
        }, (error) => {
          setTaskBusy(false)
          if (scope !== evidenceScope.current) return
          setTaskPlan({ ok: false, error: String((error && error.message) || error) })
        })
      }
      const planAcrossEnvironments = () => {
        if (busy || environmentTaskBusy) return
        setEnvironmentTaskBusy(true)
        setEnvironmentTaskPlan(null)
        const scope = evidenceScope.current
        api({ op: 'environmentTaskPlan', task: taskId, preferredEnvironmentId: preferredEnvironment })
          .then((result) => {
            setEnvironmentTaskBusy(false)
            if (scope !== evidenceScope.current) return
            setEnvironmentTaskPlan(result || { ok: false, error: '跨环境规划没有返回结果' })
          }, (error) => {
            setEnvironmentTaskBusy(false)
            if (scope !== evidenceScope.current) return
            setEnvironmentTaskPlan({ ok: false, error: String(error?.message || error) })
          })
      }
      const checkTool = (id) => {
        if (!canObserve() || checkingTool) return
        setCheckingTool(id)
        return observeSaved({ op: 'platformToolProbe', id }, r => {
          setToolChecks(prev => ({ ...prev, [id]: r }))
        }, () => setCheckingTool(null))
      }
      const discoverEnvironments = () => {
        if (!canObserve() || environmentBusy || matrixBusy || wslChecking || dockerBusy || kaliBusy) return
        setEnvironmentBusy(true)
        setEnvironmentError('')
        return observeSaved({ op: 'environmentDiscover' }, r => {
          if (!r.ok) { setEnvironmentError(r.error || '环境发现失败'); return }
          resetEvidence(r.configRevision, true)
          setEnvironmentSnapshot(r)
        }, () => setEnvironmentBusy(false))
      }
      const checkWslTool = (distro) => {
        if (!canObserve() || environmentBusy || matrixBusy || wslChecking || dockerBusy) return
        const id = wslSelectedTool
        setWslChecking(distro)
        return observeSaved({ op: 'wslToolProbe', distro, id }, r => {
          setWslChecks(prev => ({ ...prev, [distro + ':' + id]: r }))
        }, () => setWslChecking(null))
      }
      const checkDockerTool = (containerId) => {
        if (!canObserve() || environmentBusy || matrixBusy || dockerBusy || wslChecking) return
        const id = dockerTool
        setDockerBusy(containerId)
        return observeSaved({ op: 'dockerToolProbe', containerId, id }, r => {
          setDockerResults(prev => ({ ...prev, [containerId + ':' + id]: r }))
        }, () => setDockerBusy(null))
      }
      const loadCapabilityMatrix = () => {
        if (!canObserve() || environmentBusy || matrixBusy || wslChecking || dockerBusy || kaliBusy) return
        setMatrixBusy(true); setMatrixError('')
        return observeSaved({ op: 'environmentCapabilityMatrix' }, r => {
          if (!r.ok) { setMatrixError(r.error || '能力矩阵读取失败'); return }
          resetEvidence(r.configRevision, true)
          setCapabilityMatrix(r)
          setEnvironmentSnapshot(r)
        }, () => setMatrixBusy(false))
      }
      const setKaliVmField = (field, value) => setDraft((d) => d ? {
        ...d, kaliVm: Object.assign({}, d.kaliVm, { [field]: value }),
      } : d)
      const inspectKali = () => {
        if (!canObserve() || environmentBusy || matrixBusy || kaliBusy) return
        setKaliBusy('identity'); setKaliCheck(null)
        return observeSaved({ op: 'kaliVmInspect' }, setKaliCheck, () => setKaliBusy(''))
      }
      const probeKaliTool = () => {
        if (!canObserve() || environmentBusy || matrixBusy || kaliBusy) return
        const id = kaliToolId
        setKaliBusy('tool'); setKaliToolCheck(null)
        return observeSaved({ op: 'kaliVmToolProbe', id }, r => {
          setKaliToolCheck(r)
          setKaliProbeResults(prev => ({ ...prev, [id]: r }))
        }, () => setKaliBusy(''))
      }
      const setTool = (id, value) => setDraft((d) => d ? Object.assign({}, d, { tools: Object.assign({}, d.tools, { [id]: value }) }) : d)
      const setEnv = (key, value) => setDraft((d) => d ? Object.assign({}, d, { env: Object.assign({}, d.env, { [key]: value }) }) : d)
      const setVpsField = (key, value) => setDraft((d) => d
        ? { ...d, vps: { ...d.vps, [key]: value } } : d)
      const vpsField = (key, title, example, hint) =>
        h('label', { key, style: { fontSize: 12 } }, title,
          h('input', { className: 'rt-input',
            style: { display: 'block', width: '100%', marginTop: 4 },
            placeholder: example, value: draft?.vps?.[key] || '',
            onChange: (e) => setVpsField(key, e.target.value) }),
          h('div', { className: 'rt-foot', style: { fontSize: 11, marginTop: 3 } }, hint))

      // Management-only route; network checks require a deliberate local action.
      const adminRoute = draft?.vpsAdminRoute || { target: '', jumps: [] }
      const editAdminRoute = (update) => {
        adminProbeRevision.current += 1
        setAdminProbeResult(null)
        setDraft((d) => d ? { ...d, vpsAdminRoute: update(d.vpsAdminRoute) } : d)
      }
      const savedAdminRoute = data?.config?.vpsAdminRoute || { target: '', jumps: [] }
      const routeKey = (route) => JSON.stringify({ target: route.target.trim(), jumps: route.jumps.map((v) => v.trim()) })
      const adminRouteKey = routeKey(adminRoute)
      const adminRouteSaved = adminRouteKey === routeKey(savedAdminRoute)
      const visibleAdminProbe = adminRouteSaved && adminProbeResult?.routeKey === adminRouteKey ? adminProbeResult : null
      const runAdminProbe = async () => {
        if (adminProbeBusy || !adminRouteSaved || !adminValid) return
        setAdminProbeBusy(true)
        setAdminProbeResult(null)
        const revision = ++adminProbeRevision.current
        const publish = (result) => {
          if (adminProbeRevision.current !== revision) return
          setAdminProbeResult({ ...result, routeKey: adminRouteKey })
        }
        try {
          const result = await api({ op: 'vpsAdminProbe' })
          if (result?.target && routeKey(result) !== adminRouteKey) {
            publish({ ok: false, error: '已保存的管理路径发生变化，请刷新配置后重新检测' })
          } else {
            publish(result || { ok: false, error: '未收到检测结果' })
          }
        } catch (error) {
          publish({ ok: false, error: String(error?.message || error) })
        } finally {
          setAdminProbeBusy(false)
        }
      }
      const adminAliases = [...adminRoute.jumps, adminRoute.target].map((value) => value.trim())
      const adminValid = adminRoute.jumps.length <= 4
        && adminAliases.every((value) => /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/.test(value))
        && new Set(adminAliases.map((value) => value.toLowerCase())).size === adminAliases.length
      const moveAdminJump = (index, offset) => editAdminRoute((route) => {
        const jumps = [...route.jumps]
        const next = index + offset
        if (next < 0 || next >= jumps.length) return route
        ;[jumps[index], jumps[next]] = [jumps[next], jumps[index]]
        return { ...route, jumps }
      })
      const adminRouteCard = () => h('div', { className: 'rt-card' },
        h('h4', null, 'SSH 多跳管理路径（独立）'),
        h('p', { className: 'rt-foot' },
          '仅管理自有服务器及授权实验室。填写本机 OpenSSH config 中的 Host 别名，按顺序连接；不改变原 VPS、系统代理或红队工具出口。'),
        h('label', { style: { display: 'block', fontSize: 12 } }, '最终管理服务器 Host 别名',
          h('input', { className: 'rt-input', style: { display: 'block', width: '100%', marginTop: 4 },
            placeholder: 'lab', value: adminRoute.target,
            onChange: (e) => editAdminRoute((route) => ({ ...route, target: e.target.value })) })),
        h('div', { style: { marginTop: 10, fontSize: 12, fontWeight: 600 } }, '跳板顺序（最多 4 个）'),
        adminRoute.jumps.map((alias, index) => h('div', { key: index, style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6, alignItems: 'center' } },
          h('span', { style: { fontSize: 12 } }, String(index + 1) + '.'),
          h('input', { className: 'rt-input', style: { flex: '1 1 140px', minWidth: 0 },
            'aria-label': '跳板 ' + (index + 1), placeholder: 'bastion', value: alias,
            onChange: (e) => editAdminRoute((route) => ({ ...route, jumps: route.jumps.map((value, i) => i === index ? e.target.value : value) })) }),
          h('button', { type: 'button', className: 'rt-btn', disabled: index === 0, onClick: () => moveAdminJump(index, -1), 'aria-label': '上移跳板' }, '↑'),
          h('button', { type: 'button', className: 'rt-btn', disabled: index === adminRoute.jumps.length - 1, onClick: () => moveAdminJump(index, 1), 'aria-label': '下移跳板' }, '↓'),
          h('button', { type: 'button', className: 'rt-btn', onClick: () => editAdminRoute((route) => ({ ...route, jumps: route.jumps.filter((_, i) => i !== index) })) }, '删除'))),
        h('button', { type: 'button', className: 'rt-btn', style: { marginTop: 8 }, disabled: adminRoute.jumps.length >= 4,
          onClick: () => editAdminRoute((route) => ({ ...route, jumps: [...route.jumps, ''] })) }, '+ 添加跳板'),
        h('div', { className: 'rt-foot', style: { marginTop: 10, overflowWrap: 'anywhere' } },
          '路径：本机 → ' + [...adminRoute.jumps.map((value) => value.trim() || '未填写'), adminRoute.target.trim() || '最终服务器'].join(' → ')),
        adminValid ? h('div', { style: { marginTop: 8, fontSize: 12 } },
          h('div', { className: 'rt-foot' }, '配置格式有效。先点击环境适配的保存按钮，再在 Purge 安装目录的本机终端运行以下命令。它读取已保存路径，而非未保存的编辑内容。'),
          h('input', { className: 'rt-input rt-mono', readOnly: true, 'aria-label': '本机 SSH 管理检查命令',
            style: { display: 'block', width: '100%', marginTop: 4 },
            value: 'node scripts/vps-admin-check.mjs --saved',
            onFocus: (e) => e.target.select() }))
          : (adminRoute.target || adminRoute.jumps.length) ? h('div', { className: 'rt-err', style: { marginTop: 8 } },
            '请填写有效且不重复的 SSH Host 别名；最多四个跳板。') : null,
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 10 } },
          h('button', { type: 'button', className: 'rt-btn rt-btn-primary',
            disabled: busy || adminProbeBusy || !adminValid || !adminRouteSaved,
            onClick: runAdminProbe }, adminProbeBusy ? '检测中…' : '检测已保存路径'),
          !adminRouteSaved ? h('span', { className: 'rt-foot' }, '请先保存') : null),
        visibleAdminProbe ? h('div', { className: visibleAdminProbe.ok ? 'rt-foot' : 'rt-err', style: { marginTop: 8, overflowWrap: 'anywhere' } },
          (visibleAdminProbe.target ? '检测路径：' + [...(visibleAdminProbe.jumps || []), visibleAdminProbe.target].join(' → ') + '；' : '')
          + (visibleAdminProbe.ok ? 'SSH 管理连接成功' : '检测失败：' + (visibleAdminProbe.error || '未知错误'))
          + (Number.isFinite(visibleAdminProbe.durationMs) ? ' · ' + visibleAdminProbe.durationMs + ' ms' : '')
          + (visibleAdminProbe.checkedAt ? ' · ' + new Date(visibleAdminProbe.checkedAt).toLocaleString() : '')) : null,
        h('p', { className: 'rt-foot' }, '一键检测需要本机回环管理接口、访问令牌及宿主显式启用。不可用时使用上方终端命令；成功仅代表检测当时的 SSH 路径可用。'))
      
      const addCustomTool = () => setDraft((d) => d ? { ...d, customTools: (d.customTools || []).concat({ name: '', path: '' }) } : d)
      const editCustomTool = (i, key, value) => setDraft((d) => d ? {
        ...d, customTools: (d.customTools || []).map((item, index) =>
          index === i ? { ...item, [key]: value } : item),
      } : d)
      const removeCustomTool = (i) => setDraft((d) => d ? {
        ...d, customTools: (d.customTools || []).filter((_item, index) => index !== i),
      } : d)

      const runtime = (data && data.runtime) || {}
      const adapt = (data && data.adapt) || {}
      const tools = (data && data.tools && data.tools.items) || []
      const found = tools.filter((t) => t.path).length
      const readiness = envToolSummary(tools, toolChecks)
      const editToolSettings = (field) => {
        pendingFocus.current = field
        setSection('tools')
      }
      const showToolStatus = (status) => {
        setToolStatusFilter(status); setToolGroup('all'); setToolSearch('')
        editToolSettings(toolFilterRef)
      }
      // Existing discovery stays authoritative; explicit paths are only pinned on request.
      const suggestedPaths = tools.filter(t => t.path && ['toolkit', 'binDir', 'path', 'artex'].includes(t.source)
        && !String(draft?.tools?.[t.id] || '').trim())
      const fillDetectedPaths = () => {
        setDraft(current => {
          if (!current) return current
          const next = { ...current.tools }
          for (const t of suggestedPaths) {
            if (!String(next[t.id] || '').trim()) next[t.id] = t.path
          }
          return { ...current, tools: next }
        })
        setMsg({ ok: '已填入发现的工具路径草稿；检查后点击保存。' })
        setSection('tools')
      }
      const stalePaths = tools.filter(t => !t.path && t.configured && !String(t.id).startsWith('custom:'))
      const editedToolPath = id => String(draft?.tools?.[id] || '').trim() !== String(data?.config?.tools?.[id] || '').trim()
      const taskProfiles = (data && data.taskProfiles) || []
      const selectedCheck = taskPlan && taskPlan.selected ? toolChecks[taskPlan.selected.id] : null
      const toolGroups = [
        { id: 'recon', title: '侦察与资产发现' },
        { id: 'scan', title: '扫描与漏洞检测' },
        { id: 'web', title: 'Web 与 API' },
        { id: 'internal', title: '内网安全' },
        { id: 'tunnel', title: '网络与隧道' },
        { id: 'identity', title: '身份与权限' },
        { id: 'other', title: '自定义与其他工具' },
      ]
      const sourceLabels = { config: '自定义路径', toolkit: '工具箱', binDir: '搜索目录',
        path: '系统 PATH', artex: 'ARTEX' }
      const filteredTools = tools.filter((t) =>
        (toolGroup === 'all' || t.group === toolGroup)
        && (toolStatusFilter === 'all' || envToolReadiness(t, toolChecks[t.id]) === toolStatusFilter)
        && [t.id, t.label, ...(t.names || [])].join(' ').toLowerCase().includes(toolSearch.trim().toLowerCase()))
      const probeResultForCell = (cell) => {
        const environment = capabilityMatrix && capabilityMatrix.environments.find((item) => item.id === cell.environmentId)
        if (!environment) return null
        if (environment.id === 'local') return toolChecks[cell.toolId] || null
        if (environment.kind === 'wsl') return wslChecks[environment.distro + ':' + cell.toolId] || null
        if (environment.kind === 'docker') return dockerResults[environment.containerId + ':' + cell.toolId] || null
        if (environment.kind === 'ssh') return kaliProbeResults[cell.toolId] || null
        return null
      }
      const matrixCellStatus = (cell) => {
        const probe = probeResultForCell(cell)
        if (!probe) return cell.status
        if (probe.status === 'runnable' || probe.status === 'probe_verified') return 'probe_verified'
        if (probe.status === 'path-only') return 'located'
        if (probe.status === 'missing') return 'missing'
        return 'degraded'
      }
      const matrixStatusLabels = {
        located: '已定位', missing: '未定位', 'not-checked': '未检查',
        probe_verified: '版本已验证', degraded: '验证未通过',
      }
      const defaultToolkit = (data && data.toolkitDir) || '$DSH_HOME/redteam/toolkit'
      const defaultNuclei = (data && data.nucleiTemplatesDir) || (defaultToolkit + '/nuclei-templates')
      const configKnown = !!data?.configRevision && !err
      const checkedTime = r => r?.checkedAt ? ' · ' + new Date(r.checkedAt).toLocaleString() : ''
      const savedStatus = dirty ? '有未保存修改' : !configKnown ? (err ? '读取失败' : '正在读取')
        : data.config.exists ? '已保存' : '使用默认配置'
      const requiresSetup = configKnown && (!data.config.envAdaptConfigured || data.config.envAdaptSkip)
      const hostLabel = runtime.nodePlatform === 'win32' ? 'Windows'
        : runtime.nodePlatform === 'linux' ? (adapt.kali ? 'Kali' : 'Linux') : runtime.nodePlatform || '主机未确认'
      const missingBinDirs = savedCheck?.ok ? savedCheck.missingBinDirs || [] : []
      const badToolkit = savedCheck?.ok && savedCheck.toolkitDirectoryConfigured && !savedCheck.toolkitDirectoryOk
      const configIssues = Number(!!badToolkit) + missingBinDirs.length + stalePaths.length
      const sectionButton = ([id, label]) => h('button', {
        key: id, type: 'button', className: 'rt-btn' + (section === id ? ' rt-btn-primary' : ''),
        'aria-pressed': section === id, onClick: () => setSection(id),
      }, label)

      return h('div', { className: 'rt-main rt-env-main' },
        h('div', { className: 'rt-toolbar rt-env-status' },
          h('span', { style: { fontWeight: 600 } }, '环境中心'),
          data ? h('span', { className: 'rt-tag' }, hostLabel) : null,
          h('div', { className: 'rt-spacer' }),
          h('span', { className: 'rt-tag' + (dirty || err ? ' rt-tag-warn' : ''), role: 'status' }, savedStatus),
          h('button', { type: 'button', className: 'rt-btn', disabled: busy || savedCheckBusy, onClick: load }, busy ? '处理中…' : '刷新本机配置'),
          dirty ? h('button', { type: 'button', className: 'rt-btn', disabled: busy, onClick: () => {
            setDraft(savedDraftRef.current); setMsg({ ok: '已恢复上次保存的配置。' })
          } }, '撤销修改') : null,
          dirty || requiresSetup ? h('button', { type: 'button', className: 'rt-btn rt-btn-primary',
            disabled: busy || !draft || !configKnown, onClick: save },
            dirty ? '保存环境配置' : '确认当前配置') : null),
        h('div', { className: 'rt-toolbar rt-env-tabs', role: 'group', 'aria-label': '环境中心子页面' },
          primarySections.map(sectionButton),
          h('details', { className: 'rt-env-more' },
            h('summary', { className: 'rt-btn' }, '更多设置' + (activeExtra ? ' · ' + activeExtra[1] : '')),
            h('div', null, extraSections.map(sectionButton)))),
        section === 'local-search' ? h(React.Fragment, null,
          h('div', { className: 'rt-foot', style: { padding: '4px 12px' } },
            '测绘偏好在本页单独保存；外部提交同意不持久化。'),
          h(LocalAssetSearchTab, { engagement: props.engagement, refreshKey })) :
        section === 'privacy' ? h(LowImpactTab, { engagement: props.engagement, refreshKey, visible: props.visible !== false, embedded: true }) :
        section === 'artex' ? h(ArtexTab, props.artexProps || { engagement: props.engagement, refreshKey }) :
        h('div', { className: 'rt-pane', ref: paneRef, style: { minHeight: 0 } },
          err ? h('div', { className: 'rt-err', role: 'alert' }, err) : null,
          msg ? h('div', { role: msg.err ? 'alert' : 'status', className: msg.err ? 'rt-err' : 'rt-foot' }, msg.err || msg.ok) : null,
          section === 'diagnostics' ? h(KevCatalogCard, null) : null,
          ['summary', 'diagnostics'].includes(section) ? h('section', { className: 'rt-card rt-env-check', 'aria-label': '本机配置检查' },
            h('div', { className: 'rt-env-check-heading' },
              h('h4', null, '本机配置检查'),
              configKnown && !savedCheck?.ok ? h('button', { type: 'button', className: 'rt-btn',
                disabled: busy || savedCheckBusy, onClick: checkSavedConfig }, savedCheckBusy ? '检查中…' : '检查本机目录') : null),
            h('p', { role: 'status', className: 'rt-env-meta' }, !configKnown
              ? err ? '尚无可用结果；刷新本机配置后重试。' : '正在读取配置与路径…'
              : (configIssues ? '有 ' + configIssues + ' 项已配置路径待处理'
                : savedCheck?.ok ? data.config.exists ? '已保存的配置未发现目录问题' : '已检查默认配置；未设置额外目录'
                  : '已读取配置，目录检查尚未确认')
                + ' · 工具路径 ' + readiness.located + '/' + readiness.total + checkedTime(savedCheck)),
            savedCheck && !savedCheck.ok ? h('p', { className: 'rt-err', role: 'alert' }, savedCheck.error) : null,
            savedCheck && savedCheck.runtimeDirs ? h('div', { style: { marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--dsw-alias-border-l2)', fontSize: 12 } },
              h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                h('span', null, savedCheck.runtimeDirs.ok
                  ? (savedCheck.runtimeDirs.pendingCount > 0
                    ? '运行时数据目录：' + savedCheck.runtimeDirs.pendingCount + ' 个待创建（预览，不自动写盘）'
                    : '运行时数据目录：已全部就绪（' + ((savedCheck.runtimeDirs.plan || []).length) + ' 项）')
                  : ('运行时目录预览异常：' + (savedCheck.runtimeDirs.error || '未知错误'))),
                savedCheck.runtimeDirs.ok && savedCheck.runtimeDirs.pendingCount > 0
                  ? h('button', { type: 'button', className: 'rt-btn',
                    disabled: busy || savedCheckBusy || runtimeInitBusy,
                    onClick: prepareRuntimeDirsNow }, runtimeInitBusy ? '创建中…' : '初始化运行时目录')
                  : null),
              savedCheck.runtimeDirs.ok && Array.isArray(savedCheck.runtimeDirs.plan)
                ? h('div', { className: 'rt-mono', style: { marginTop: 5, fontSize: 11, opacity: 0.82, lineHeight: 1.6 } },
                  savedCheck.runtimeDirs.plan.map((item) =>
                    h('div', { key: item.dir }, (item.exists ? '[已就绪] ' : '[待创建] ') + item.dir)))
                : null) : null,
            dirty ? h('p', { className: 'rt-env-meta' }, '当前检查结果仍基于已保存配置；保存后自动检查。') : null,
            configIssues ? h('ul', { className: 'rt-env-issues' },
              badToolkit ? h('li', null, h('span', null, '已配置的工具箱目录不可用'),
                h('button', { type: 'button', className: 'rt-btn', onClick: () => editToolSettings(directoryRef) }, '编辑工具箱目录')) : null,
              missingBinDirs.length ? h('li', null,
                h('span', { className: 'rt-env-meta' }, '不可用的搜索目录：' + missingBinDirs.join('、')),
                h('button', { type: 'button', className: 'rt-btn', onClick: () => editToolSettings(searchDirsRef) }, '编辑搜索目录')) : null,
              stalePaths.map(t => h('li', { key: t.id },
                h('span', null, t.label + '：已保存的文件路径不可用'),
                editedToolPath(t.id) ? h('span', { className: 'rt-env-meta' }, '草稿已修改，保存后复查')
                  : h('button', { type: 'button', className: 'rt-btn', disabled: busy, onClick: () => {
                    setTool(t.id, ''); setMsg({ ok: '已清空失效路径草稿；保存后恢复自动查找。' })
                  } }, '恢复自动查找')))) : null,
            configKnown ? h('details', { className: 'rt-env-extra' },
              h('summary', null, '路径与版本明细'),
              h('div', { className: 'rt-env-actions rt-env-counts' },
                [['路径已定位', readiness.located, 'all'], ['版本已验证', readiness.verified, 'verified'],
                  ['待验证版本', readiness.unchecked, 'unchecked'], ['仅定位路径', readiness['path-only'], 'path-only'],
                  ['验证未通过', readiness.failed, 'failed'], ['未定位路径', readiness.missing, 'missing']
                ].map(([label, count, filter]) => h('button', { key: filter, type: 'button', className: 'rt-btn',
                  onClick: () => showToolStatus(filter) }, label + ' ' + count))),
              h('p', { className: 'rt-env-meta' },
                '自动检查只读取配置和本机路径，不验证版本或连接执行环境。路径存在、版本命令成功都不等于实际任务成功。')) : null) : null,
        sectionCard('diagnostics', { className: 'rt-card', style: { margin: '0 0 8px', fontSize: 12, lineHeight: 1.6 } },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '跨环境工具能力矩阵'),
          h('div', { style: { fontSize: 11.5, opacity: 0.85, marginBottom: 8 } },
            '对比本机、WSL、Kali SSH 与 Docker 的 23 项内置工具。本机仅定位路径；远端默认未检查。读取矩阵不会自动验证版本或执行任务。'),
          h('button', { type: 'button', className: 'rt-btn rt-btn-primary',
            disabled: !configKnown || busy || environmentBusy || matrixBusy || !!wslChecking || !!dockerBusy || !!kaliBusy,
            onClick: loadCapabilityMatrix },
            matrixBusy ? '正在生成矩阵…' : '生成 / 刷新能力矩阵'),
          matrixError ? h('div', { className: 'rt-err', style: { marginTop: 7 } }, matrixError) : null,
          capabilityMatrix ? h('div', { style: { marginTop: 9 } },
            h('div', { style: { fontSize: 11.5, marginBottom: 8 } },
              '环境 ' + capabilityMatrix.environments.length
              + ' · 内置工具 ' + capabilityMatrix.rows.length
              + ' · 本机定位 ' + capabilityMatrix.summary.localLocated
              + ' · 远端版本检测：按需执行' + checkedTime(capabilityMatrix)),
            h('div', { style: { display: 'flex', gap: 7, marginBottom: 7, flexWrap: 'wrap' } },
              h('input', { className: 'rt-input', style: { flex: '1 1 160px' },
                value: matrixQuery, placeholder: '搜索工具',
                onChange: (e) => setMatrixQuery(e.target.value) }),
              h('select', { className: 'rt-input', style: { flex: '1 1 140px' },
                value: matrixGroup, onChange: (e) => setMatrixGroup(e.target.value) },
                h('option', { value: 'all' }, '全部工具类别'),
                toolGroups.map((group) => h('option', { key: group.id, value: group.id }, group.title)))),
            h('div', { style: { overflowX: 'auto', maxWidth: '100%' }, role: 'region',
              'aria-label': '工具能力矩阵表' },
              h('table', { style: { borderCollapse: 'collapse', fontSize: 11.5, width: '100%' } },
                h('thead', null, h('tr', null,
                  h('th', { style: { textAlign: 'left', padding: 6, minWidth: 105 } }, '工具'),
                  capabilityMatrix.environments.map((environment) =>
                    h('th', { key: environment.id, title: environment.label,
                      style: { textAlign: 'left', padding: 6, minWidth: 110, maxWidth: 175,
                        overflowWrap: 'anywhere' } }, environment.label)))),
                h('tbody', null,
                  capabilityMatrix.rows.filter((row) =>
                    (matrixGroup === 'all' || row.group === matrixGroup)
                    && (row.label + ' ' + row.toolId).toLowerCase().includes(matrixQuery.trim().toLowerCase()))
                    .map((row) => h('tr', { key: row.toolId,
                      style: { borderTop: '1px solid var(--dsw-alias-border-l1)' } },
                      h('th', { scope: 'row', style: { textAlign: 'left', padding: 6 },
                        title: row.dependencyNote || '' }, row.label),
                      row.cells.map((cell) => {
                        const status = matrixCellStatus(cell)
                        const result = probeResultForCell(cell)
                        return h('td', { key: cell.environmentId, style: { padding: 6 },
                          title: result?.version || result?.error || cell.path || (
                            cell.sourceProviderId === 'artex:local' ? 'ARTEX 本机来源' : '未验证工具或依赖') },
                          h('span', { className: 'rt-tag'
                            + (status === 'probe_verified' ? ' rt-tag-live'
                              : status === 'degraded' || status === 'missing' ? ' rt-tag-warn' : '') },
                            matrixStatusLabels[status] || status),
                          cell.sourceProviderId === 'artex:local'
                            ? h('div', { style: { opacity: 0.75, marginTop: 3 } }, 'ARTEX 来源') : null)
                      })))))),
            h('div', { style: { fontSize: 11, opacity: 0.75, marginTop: 8 } },
              '请在执行环境或工具管理页按需验证版本；结果仅保留于当前环境中心。'
              + ' 已定位 ≠ 可运行；版本已验证 ≠ 依赖齐全或任务已执行。ARTEX 是本机来源，不是独立执行环境。'))
            : h('div', { style: { fontSize: 11.5, opacity: 0.7, marginTop: 7 } },
              '尚未生成矩阵；请点击上方按钮进行只读环境发现。')),
        sectionCard('execution', { className: 'rt-card', style: { margin: '0 0 8px', fontSize: 12, lineHeight: 1.65 } },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '执行环境发现 · Windows / WSL / Docker'),
          h('div', { style: { opacity: 0.85, marginBottom: 7 } },
            '只读发现 WSL 发行版和 Docker 当前 context 的运行中容器；不会启动环境或扫描目标。'),
          h('button', {
            type: 'button', className: 'rt-btn',
            disabled: environmentBusy || !!wslChecking, onClick: discoverEnvironments,
          }, environmentBusy ? '正在发现…' : '发现本机、WSL 与 Docker'),
          environmentError ? h('div', { className: 'rt-err', style: { marginTop: 7 } }, environmentError) : null,
          environmentSnapshot ? h('div', { style: { marginTop: 8 } },
            h('div', { style: { marginBottom: 6 } },
              '当前清单：' + (environmentSnapshot.environments || []).length + ' 个环境（仅清单，不代表工具可用）'),
            (environmentSnapshot.environments || []).map((item) =>
              h('div', { key: item.id, style: { marginBottom: 6, paddingBottom: 6,
                borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
                h('span', { style: { fontWeight: 600 } }, item.label),
                h('span', { style: { marginLeft: 8, opacity: 0.75 } },
                  item.kind === 'wsl' ? ((item.state || 'unknown') + ' · WSL ' + (item.wslVersion || '?'))
                    : item.kind === 'ssh' ? 'SSH 已配置 · 未连接'
                      : item.kind === 'docker' ? 'Docker 运行中 · ' + (item.image || '镜像未知')
                      : '当前主机'),
                item.kind === 'wsl' ? h('div', { style: { marginTop: 5 } },
                  h('select', {
                    className: 'rt-input', value: wslSelectedTool, style: { maxWidth: 170, marginRight: 6 },
                    onChange: (e) => setWslSelectedTool(e.target.value),
                  }, tools.filter((t) => t.canProbe).map((t) =>
                    h('option', { key: t.id, value: t.id }, t.label))),
                  h('button', {
                    type: 'button', className: 'rt-btn', disabled: !!wslChecking || environmentBusy,
                    onClick: () => checkWslTool(item.distro),
                  }, wslChecking === item.distro ? '版本检测中…' : '显式验证版本'),
                  wslChecks[item.distro + ':' + wslSelectedTool] ? h('div', {
                    style: { fontSize: 11.5, marginTop: 4, overflowWrap: 'anywhere' },
                  }, (() => {
                    const result = wslChecks[item.distro + ':' + wslSelectedTool]
                    return result.status === 'probe_verified'
                      ? 'WSL 版本命令成功：' + (result.version || '无版本输出')
                      : '未通过版本验证：' + (result.error || result.status)
                  })()) : null)
                  : null)),
            h('div', { style: { fontSize: 11.5, opacity: 0.8, marginTop: 7 } },
              (environmentSnapshot.providers && environmentSnapshot.providers.wsl
                ? environmentSnapshot.providers.wsl.note : '')
              + ' 显式版本检测可能启动已停止的 WSL 发行版；成功也不代表执行过目标任务。'))
            : null),
        sectionCard('diagnostics', { className: 'rt-card', style: { margin: '0 0 8px', fontSize: 12, lineHeight: 1.6 } },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '跨环境状态 · 只读诊断'),
          environmentSnapshot?.topology
            ? h('div', null,
                h('p', { className: 'rt-foot', role: 'status' },
                  '本次发现环境 ' + environmentSnapshot.topology.discoveredEnvironments
                  + ' 个 · 本机工具路径 ' + environmentSnapshot.topology.localLocated
                  + '/' + environmentSnapshot.topology.localTotal),
                h('p', { className: 'rt-foot' },
                  '版本 / 依赖 / 任务执行：本次只读发现均未检查。版本探针结果和实际扫描历史分别查看对应功能。'),
                Object.entries(environmentSnapshot.topology.providers || {}).map(([name, provider]) =>
                  h('div', { className: 'rt-kv', key: name },
                    h('b', null, name + ' · ' + provider.state),
                    h('span', null, provider.note || '未提供说明'))),
                (environmentSnapshot.localDiagnostics?.issues || []).map((item) =>
                  h('p', { key: item.code, className: 'rt-foot' }, item.message)))
            : h('p', { className: 'rt-foot' }, '点击「生成 / 刷新能力矩阵」，查看本机与其他环境的只读发现结果。')),
        sectionCard('tools', { className: 'rt-card', style: { margin: '0 0 8px', fontSize: 12, lineHeight: 1.6 } },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, 'ARTEX · 本机工具来源'),
          environmentSnapshot?.providers?.artex
            ? h('div', null,
                h('p', { className: 'rt-foot', role: 'status' },
                  environmentSnapshot.providers.artex.state === 'located'
                    ? '已发现 ' + environmentSnapshot.providers.artex.toolCount + ' 个 ARTEX 本机工具文件'
                    : '尚未发现可复用的 ARTEX 本机工具文件'),
                (environmentSnapshot.providers.artex.tools || []).map((item) =>
                  h('div', { className: 'rt-kv', key: item.toolId },
                    h('b', null, item.toolId),
                    h('span', { className: 'rt-mono', style: { overflowWrap: 'anywhere' } },
                      item.path))),
                h('p', { className: 'rt-foot' }, environmentSnapshot.providers.artex.note))
            : h('p', { className: 'rt-foot' }, '在「执行环境」中发现环境后，可查看 ARTEX 工具路径来源。'),
        ),
        sectionCard('execution', { className: 'rt-card', style: { margin: '0 0 8px', fontSize: 12, lineHeight: 1.6 } },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, 'Docker · 已运行容器'),
          h('p', { className: 'rt-foot' },
            '使用上方环境发现查看 Docker 当前 context 中的运行容器；只有点击「显式验证版本」才执行容器内的固定版本命令。'),
          environmentSnapshot ? h('div', null,
            (environmentSnapshot.environments || []).filter((item) => item.kind === 'docker').length
              ? (environmentSnapshot.environments || []).filter((item) => item.kind === 'docker').map((item) =>
                h('div', { key: item.id, style: { padding: '6px 0',
                  borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
                  h('b', null, item.label),
                  h('div', { className: 'rt-foot' },
                    (item.image || '镜像未知') + ' · ' + item.containerId.slice(0, 12)),
                  h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 7, marginTop: 5 } },
                    h('select', { className: 'rt-input', value: dockerTool, style: { maxWidth: 180 },
                      onChange: (e) => setDockerTool(e.target.value) },
                      tools.filter((t) => t.canProbe).map((t) =>
                        h('option', { key: t.id, value: t.id }, t.label))),
                    h('button', { type: 'button', className: 'rt-btn',
                      disabled: environmentBusy || !!dockerBusy || !!wslChecking,
                      onClick: () => checkDockerTool(item.containerId) },
                      dockerBusy === item.containerId ? '检测中…' : '显式验证版本')),
                  dockerResults[item.containerId + ':' + dockerTool]
                    ? h('p', { className: 'rt-foot', role: 'status' }, (() => {
                      const result = dockerResults[item.containerId + ':' + dockerTool]
                      return result.status === 'probe_verified'
                        ? '版本命令成功：' + (result.version || '无版本输出')
                        : '版本检测未通过：' + (result.error || result.status)
                    })()) : null))
              : h('p', { className: 'rt-foot' }, '没有发现当前正在运行的容器。'),
            h('p', { className: 'rt-foot' },
              (environmentSnapshot.providers?.docker?.note || 'Docker 状态未返回')))
            : h('p', { className: 'rt-foot' }, '尚未发现 Docker 环境，请先点击上方的发现按钮。')),
        sectionCard('execution', { className: 'rt-card', style: { margin: '0 0 8px', fontSize: 12, lineHeight: 1.6 } },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, 'VMware Kali · SSH 环境'),
          h('div', { style: { opacity: 0.85, marginBottom: 8 } },
            '填写 Kali 虚拟机的 SSH 地址，保存后才能检测。只保存地址、用户、端口与私钥文件路径；不保存密码或私钥内容。'),
          draft && draft.kaliVm ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 } },
            [
              { key: 'host', label: '主机 IP / SSH 别名', hint: '例如 192.168.56.101' },
              { key: 'user', label: 'SSH 用户名', hint: 'kali' },
              { key: 'port', label: '端口', hint: '22' },
              { key: 'identityFile', label: '私钥文件路径（可留空使用 ssh-agent）', hint: '例如 C:\\Users\\me\\.ssh\\id_ed25519' },
            ].map((item) => h('label', { key: item.key, style: { fontSize: 11.5 } },
              item.label,
              h('input', {
                className: 'rt-input',
                style: { display: 'block', width: '100%', marginTop: 3 },
                placeholder: item.hint,
                value: draft.kaliVm[item.key] == null ? '' : String(draft.kaliVm[item.key]),
                onChange: (e) => setKaliVmField(item.key, e.target.value),
              })))) : null,
          h('div', { style: { marginTop: 8, opacity: 0.8, fontSize: 11.5 } },
            '先点击右上角「保存」。首次连接须在终端人工核对 SSH 主机指纹；这里不会自动接受未知指纹。'),
          h('div', { style: { marginTop: 8, display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' } },
            h('button', { type: 'button', className: 'rt-btn', disabled: busy || !!kaliBusy,
              onClick: inspectKali }, kaliBusy === 'identity' ? '连接检测中…' : '检查 SSH / Kali 身份'),
            h('select', {
              className: 'rt-input', style: { maxWidth: 160 }, value: kaliToolId,
              onChange: (e) => { setKaliToolId(e.target.value); setKaliToolCheck(null) },
            }, tools.filter((t) => t.canProbe).map((t) =>
              h('option', { key: t.id, value: t.id }, t.label))),
            h('button', { type: 'button', className: 'rt-btn',
              disabled: busy || !!kaliBusy, onClick: probeKaliTool },
              kaliBusy === 'tool' ? '版本检测中…' : '验证 Kali 工具版本')),
          kaliCheck ? h('div', { style: { marginTop: 7, fontSize: 11.5 } },
            kaliCheck.ok ? '连接成功：' + (kaliCheck.distro && kaliCheck.distro.name || 'Linux')
              + (kaliCheck.state === 'kali-verified' ? ' · Kali 已确认' : ' · 非 Kali Linux')
              : '连接未通过：' + (kaliCheck.error || kaliCheck.state)) : null,
          kaliToolCheck ? h('div', { style: { marginTop: 6, fontSize: 11.5 } },
            kaliToolCheck.status === 'probe_verified'
              ? '远端版本命令成功：' + (kaliToolCheck.version || '无版本输出')
              : '工具版本检测未通过：' + (kaliToolCheck.error || kaliToolCheck.status)) : null,
          h('div', { style: { opacity: 0.75, fontSize: 11.5, marginTop: 7 } },
            '连接检查只读取 /etc/os-release；工具检测仅执行内置版本参数，不运行目标扫描。')),
        sectionCard('tools', { className: 'rt-card', style: { margin: '0 0 8px', fontSize: 12, lineHeight: 1.6 } },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '整包文件夹 → 自动分配工具'),
          h('div', { style: { marginBottom: 8, opacity: 0.9 } },
            '工具都在同一个文件夹（含子目录）时，填路径后点「自动分配」：会写入 toolkitDir，并按文件名匹配 nmap / nuclei / fscan 等填到下方。'),
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
            h('input', {
              className: 'rt-input', style: { flex: 1 },
              placeholder: '例如 D:\\pentest-tools 或 /opt/toolkit',
              value: folderPath,
              onChange: (e) => setFolderPath(e.target.value),
              onKeyDown: (e) => { if (e.key === 'Enter') assignFolder() },
            }),
            h('button', {
              className: 'rt-btn rt-btn-primary', disabled: busy || !configKnown,
              onClick: assignFolder,
            }, busy ? '扫描中…' : '自动分配'))),
        data && data.hint ? sectionCard('summary', { className: 'rt-card', style: { margin: '0 0 8px', fontSize: 12, lineHeight: 1.6 } }, data.hint) : null,
        sectionCard('network', { className: 'rt-card' },
          h('h4', null, '网络配置诊断 · 宿主进程与插件分开'),
          h('div', { className: 'rt-foot' }, '宿主代理环境变量为当前进程的只读快照；调整继承的环境变量后须重启宿主。读取不代表代理、DNS 或公网连接已验证。'),
          data?.egress ? h('div', null,
            h('p', null, (data.egress.http_proxy || data.egress.https_proxy || data.egress.all_proxy)
              ? '检测到代理环境变量；若外部查询失败，请核对代理地址、端口及系统实际路由。'
              : '未检测到 HTTP(S)/ALL_PROXY；系统代理、VPN 或 TUN 仍可能生效。'),
            h('p', null, 'DNS 解析异常时请核对系统 DNS、VPN 与代理 DNS 设置；本页不会更改系统配置。'))
            : h('p', null, '代理配置尚未读取，请刷新。'),
          h('p', { role: 'status' }, !pluginProxy ? '正在读取插件单项代理…' : !pluginProxy.ok
            ? '插件单项代理读取待确认：' + (pluginProxy.error || '请刷新')
            : pluginProxy.config.enabled
              ? '插件单项代理已启用 · ' + pluginProxy.config.protocol + '://' + pluginProxy.config.host + ':' + pluginProxy.config.port
              : '插件单项代理未启用（不代表插件代理池或系统代理的状态）'),
          h('button', { className: 'rt-btn', disabled: busy, onClick: () => {
            void load(); void readPluginProxy()
          } }, '刷新网络配置')),
        sectionCard('network', { className: 'rt-card' },
          h('h4', null, '真实网络检测'),
          h('p', { className: 'rt-foot' }, '按需检测固定站点 api.github.com；DNS 查询发送到 Node 配置的 DNS 服务器，主机直连不使用插件代理（系统 VPN/TUN 仍可能接管）。单项代理测试读取已保存的插件配置，不验证代理池。'),
          [['dns', 'DNS 解析', '检测 DNS'], ['direct', '主机直连 HTTPS', '检测直连'], ['proxy', '插件代理配置', '检测代理']].map(([id, label, action]) => {
            const result = networkCheck[id]
            const stale = ['proxy_config_changed', 'proxy_config_unavailable'].includes(result?.code)
            return h('div', { className: 'rt-kv', key: id },
              h('div', null, h('b', null, label),
                h('div', { className: 'rt-foot' }, networkChecking === id ? '检测中…' : !result ? '尚未检测' :
                  (stale ? '结果已过期' : result.ok ? '成功' : '未通过') + checkedTime(result)
                    + (Number.isFinite(result.latencyMs) ? ' · ' + result.latencyMs + ' ms' : '')
                    + (result.error ? ' · ' + result.error : '')
                    + (result.records ? ' · A ' + result.records.A.count + ' / AAAA ' + result.records.AAAA.count : '')
                    + (result.statusCode ? ' · HTTP ' + result.statusCode : '')),
                result ? h('div', { className: 'rt-foot' },
                  id === 'dns' ? (result.ok ? '至少一个地址族解析成功；不代表 HTTPS 可达。' : '核对系统 DNS、VPN/TUN 与 DNS 代理配置；可继续单独检测 HTTPS。')
                    : id === 'direct' ? (result.ok ? '已收到 HTTPS 响应；HTTP 4xx/5xx 不代表服务健康。' : '核对网络路由、系统代理、TLS 证书与防火墙；若 DNS 正常，重点检查连接路径。')
                    : (result.ok ? '已保存的插件代理通过连接测试；不代表系统代理或整个代理池可用。' : '检查插件代理是否启用、地址端口和认证，并核对直连列表。')) : null),
              h('button', { className: 'rt-btn', disabled: !!networkChecking || (id === 'proxy' && !pluginProxy?.ok),
                onClick: () => runNetworkCheck(id) }, action))
          })),

        section === 'network' ? modeBNetworkCard() : null,
        data && data.egress ? sectionCard('network', { className: 'rt-card', style: { margin: '0 0 8px', fontSize: 12, lineHeight: 1.55 } },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, '出网状态（借鉴 Z3r0 egress，只读）'),
          h('div', { className: 'rt-mono', style: { fontSize: 11 } }, 'HTTP_PROXY=' + (data.egress.http_proxy || '(空)')),
          h('div', { className: 'rt-mono', style: { fontSize: 11 } }, 'HTTPS_PROXY=' + (data.egress.https_proxy || '(空)')),
          h('div', { className: 'rt-mono', style: { fontSize: 11 } }, 'ALL_PROXY=' + (data.egress.all_proxy || '(空)')),
          h('div', { className: 'rt-mono', style: { fontSize: 11 } }, 'NO_PROXY=' + (data.egress.no_proxy || '(空)')),
          h('div', { style: { marginTop: 6, opacity: 0.85 } }, data.egress.note || '')) : null,
        !draft ? h('div', { className: 'rt-empty' }, '加载中…') : h('div', null,
          sectionCard('tools', { className: 'rt-card' },
            h('h4', null, '平台与目录'),
            h('div', { style: { display: 'grid', gap: 8 } },
              h('label', { style: { fontSize: 12 } }, '平台模式',
                h('select', {
                  className: 'rt-input', style: { display: 'block', width: '100%', marginTop: 4 },
                  value: draft.platform,
                  onChange: (e) => setDraft(Object.assign({}, draft, { platform: e.target.value })),
                },
                  h('option', { value: 'auto' }, 'auto（跟随本机，默认）'),
                  h('option', { value: 'windows' }, 'windows'),
                  h('option', { value: 'linux' }, 'linux'))),
              h('label', { style: { fontSize: 12 } }, '工具箱目录 toolkitDir（留空＝默认）',
                h('input', {
                  ref: directoryRef,
                  className: 'rt-input', style: { display: 'block', width: '100%', marginTop: 4 },
                  placeholder: '默认：' + defaultToolkit,
                  value: draft.toolkitDir,
                  onChange: (e) => setDraft(Object.assign({}, draft, { toolkitDir: e.target.value })),
                })),
              h('label', { style: { fontSize: 12 } }, 'nuclei 模板目录（留空＝自动：toolkit/nuclei-templates）',
                h('input', {
                  className: 'rt-input', style: { display: 'block', width: '100%', marginTop: 4 },
                  placeholder: '默认：' + defaultNuclei,
                  value: draft.nucleiTemplatesDir,
                  onChange: (e) => setDraft(Object.assign({}, draft, { nucleiTemplatesDir: e.target.value })),
                })),
              h('label', { style: { fontSize: 12 } }, '工具搜索目录 binDirs（留空＝只搜 toolkit + PATH；每行一个）',
                h('textarea', {
                  ref: searchDirsRef,
                  className: 'rt-input', rows: 4, style: { display: 'block', width: '100%', marginTop: 4, fontFamily: 'var(--dsw-font-mono, monospace)' },
                  placeholder: '可选。例如：' + String.fromCharCode(10) + 'D:\\tools' + String.fromCharCode(10) + 'D:\\pentest-bin',
                  value: draft.binDirsText,
                  onChange: (e) => setDraft(Object.assign({}, draft, { binDirsText: e.target.value })),
                })))),
        sectionCard('network', { className: 'rt-card' },
          h('h4', null, '可选外部测绘资源与 VPS'),
          h('p', { className: 'rt-foot' },
            'FOFA 连接设置在「环境 → 测绘中心 → 数据源」；这里保留原 Key 编辑入口以兼容旧配置。'),
          h('label', { style: { display: 'block', fontSize: 12, marginBottom: 10 } },
            'FOFA API Key（仅 FOFA，可选）',
            h('input', { className: 'rt-input', type: 'password', autoComplete: 'new-password',
              style: { display: 'block', width: '100%', marginTop: 4 },
              value: draft?.env?.FOFA_KEY || '',
              placeholder: data?.config?.fofaKeyConfigured ? '已配置，留空保留；填写新值可替换' : '未配置，可留空',
              onChange: (e) => setEnv('FOFA_KEY', e.target.value || null) })),
          data?.config?.fofaKeyConfigured ? h('button', { type: 'button', className: 'rt-btn', disabled: busy,
            onClick: () => setEnv('FOFA_KEY', draft?.env?.FOFA_KEY === '' ? null : '') },
            draft?.env?.FOFA_KEY === '' ? '已标记清除，点击撤销' : '清除已保存密钥（保存时生效）') : null,
          h('h4', null, 'VPS SSH 登录与网络地址（可选）'),
          h('p', { className: 'rt-foot' },
            'VPS 是公网服务器，用于需要远程连接、测试中转或服务部署的任务。'
            + ' SSH 用户名单独填写；IPv4、IPv6、域名都不包含 root@、协议或端口。'),
          h('div', { style: { display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 } },
            vpsField('user', 'SSH 用户名', 'root 或 ubuntu', '填写服务器真实的 SSH 登录用户。'),
            vpsField('domain', '域名（推荐双栈）', 'vps.example.com',
              '给域名配置 A/AAAA 记录，SSH 可按网络情况选择地址族。'),
            vpsField('ipv4', '公网 IPv4', '192.0.2.10',
              '填纯 IPv4，不写用户、端口或 http://。'),
            vpsField('ipv6', '公网 IPv6', '2001:db8::10',
              '填纯 IPv6，不写方括号或端口。'),
            vpsField('identityFile', 'SSH 私钥文件路径', 'C:\\Users\\me\\.ssh\\id_ed25519',
              '填本机现有私钥的绝对路径；不要粘贴私钥内容。')),
          h('label', { style: { display: 'block', fontSize: 12, marginTop: 10 } },
            '优先使用的地址',
            h('select', { className: 'rt-input',
              style: { display: 'block', width: '100%', marginTop: 4 },
              value: draft?.vps?.addressMode || 'auto',
              onChange: (e) => setVpsField('addressMode', e.target.value) },
              h('option', { value: 'auto' }, '自动（域名 → IPv4 → IPv6）'),
              h('option', { value: 'domain' }, '只使用域名'),
              h('option', { value: 'ipv4' }, '只使用 IPv4'),
              h('option', { value: 'ipv6' }, '只使用 IPv6'))),
          h('p', { className: 'rt-foot' },
            '自动模式只决定优先用哪种地址，不会在两个 IP 之间自动故障切换。'
            + ' 域名配置 A/AAAA 后，可由 SSH 和系统解析器决定 IPv4 / IPv6。'
            + ' 旧 REDTEAM_VPS_HOST / REDTEAM_VPS_KEY 仍兼容；保存后将同步主机、用户名与私钥路径。'),
          h('p', { className: 'rt-foot' },
            '连接检查：PowerShell 运行 Test-Path "私钥路径"，再运行 ssh -i "私钥路径" 用户名@主机。'
            + ' IPv6 URL 格式为 http://[IPv6]:端口，不能把 user@host 直接用于 HTTP。'
            + ' 详见「操作指南 → 多环境作用与 VPS 配置」。')),
          section === 'network' ? adminRouteCard() : null,
          sectionCard('tools', { className: 'rt-card' },
            h('h4', null, '按任务选择工具'),
            h('div', { style: { fontSize: 11.5, opacity: 0.85, marginBottom: 8 } },
              '按本机路径、可版本检测性和已保存的首选工具推荐；先点上方「保存」让新的偏好生效，计划不会运行任何任务。'),
            h('div', { style: { display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap' } },
              h('select', { className: 'rt-input', style: { flex: '1 1 150px' },
                value: taskId, onChange: (e) => { setTaskId(e.target.value); setTaskPlan(null); setEnvironmentTaskPlan(null) } },
                taskProfiles.map((p) => h('option', { key: p.id, value: p.id }, p.label))),
              h('select', {
                className: 'rt-input', style: { flex: '1 1 170px' },
                'aria-label': '当前任务首选工具',
                value: draft?.planning?.preferredToolByTask?.[taskId] || '',
                disabled: !draft,
                onChange: (e) => setDraft((previous) => previous ? {
                  ...previous,
                  planning: {
                    preferredToolByTask: {
                      ...(previous.planning?.preferredToolByTask || {}),
                      [taskId]: e.target.value,
                    },
                  },
                } : previous),
              },
                h('option', { value: '' }, '自动推荐（默认）'),
                (taskProfiles.find((item) => item.id === taskId)?.toolIds || []).map((id) => {
                  const item = tools.find((tool) => tool.id === id)
                  return h('option', { key: id, value: id }, item?.label || id)
                })),
              h('button', { type: 'button', className: 'rt-btn rt-btn-primary',
                disabled: busy || taskBusy || taskProfiles.length === 0,
                onClick: planForTask }, taskBusy ? '匹配中…' : '匹配本机工具')),
            taskPlan ? h('div', { style: { marginTop: 8, fontSize: 12, lineHeight: 1.6 } },
              !taskPlan.ok
                ? h('div', { className: 'rt-err' }, taskPlan.error || '工具匹配失败')
                : h('div', null,
                  h('div', { style: { fontWeight: 600 } },
                    taskPlan.selected ? '推荐：' + taskPlan.selected.label : '没有发现这个任务所需的工具'),
                  taskPlan.selected ? h('p', { className: 'rt-foot' },
                    '评分：' + taskPlan.selected.score + ' · ' + (taskPlan.selected.reasons || []).join('；')) : null,
                  taskPlan.selected ? h('div', { className: 'rt-mono', style: { fontSize: 11, overflowWrap: 'anywhere' } },
                    '来源：' + (sourceLabels[taskPlan.selected.source] || taskPlan.selected.source) + ' · ' + taskPlan.selected.path) : null,
                  h('div', { style: { opacity: 0.8, marginTop: 4 } },
                    (taskPlan.candidates || []).map((c) => c.label + '：' + (c.detected ? '已找到' : '缺失')).join(' / ')),
                  taskPlan.selected && taskPlan.selected.canProbe
                    ? h('button', { type: 'button', className: 'rt-btn',
                        disabled: busy || checkingTool !== null, onClick: () => checkTool(taskPlan.selected.id) },
                        checkingTool === taskPlan.selected.id ? '检测中…' : '验证推荐工具版本')
                    : null,
                  selectedCheck ? h('div', { style: { marginTop: 5 } },
                    selectedCheck.status === 'runnable' ? '本地版本命令成功：' + (selectedCheck.version || '')
                    : selectedCheck.status === 'path-only' ? '仅找到路径，未执行版本验证'
                    : '本地版本验证未通过：' + (selectedCheck.error || selectedCheck.status)) : null,
                  h('div', { style: { opacity: 0.75, fontSize: 11, marginTop: 4 } },
                    '版本验证只检测本机程序，不代表目标测试或任务执行成功。')))
              : null),
          sectionCard('diagnostics', { className: 'rt-card' },
            h('h4', null, '跨环境候选 · 仅使用已观测结果'),
            h('p', { className: 'rt-foot' },
              '先在环境总览一键检测，再按需验证工具版本。这里按实际观察与首选环境排序，不自动启动任务。'),
            h('div', { style: { display: 'flex', gap: 7, flexWrap: 'wrap' } },
              h('select', { className: 'rt-input', 'aria-label': '跨环境任务类型',
                value: taskId, onChange: (e) => { setTaskId(e.target.value); setEnvironmentTaskPlan(null) } },
                taskProfiles.map(t => h('option', { key: t.id, value: t.id }, t.label || t.id))),
              h('select', { className: 'rt-input', 'aria-label': '跨环境首选来源',
                value: preferredEnvironment, onChange: (e) => { setPreferredEnvironment(e.target.value); setEnvironmentTaskPlan(null) } },
                h('option', { value: 'local' }, '首选当前主机'),
                (environmentSnapshot?.environments || []).filter((item) => item.id !== 'local')
                  .map((item) => h('option', { key: item.id, value: item.id }, item.label || item.id))),
              h('button', { type: 'button', className: 'rt-btn', disabled: busy || environmentTaskBusy,
                onClick: planAcrossEnvironments }, environmentTaskBusy ? '规划中…' : '生成跨环境推荐')),
            environmentTaskPlan ? (environmentTaskPlan.ok === false
              ? h('p', { className: 'rt-err', role: 'alert' }, environmentTaskPlan.error || '规划失败')
              : h('div', { style: { fontSize: 12, lineHeight: 1.7 } },
                h('p', { className: 'rt-foot', role: 'status' },
                  environmentTaskPlan.selected
                    ? '推荐：' + environmentTaskPlan.selected.environmentLabel + ' / '
                      + environmentTaskPlan.selected.toolLabel + ' · ' + environmentTaskPlan.selected.status
                      + ' · 分数 ' + environmentTaskPlan.selected.score
                    : '尚没有经过实际观察的可用工具候选；仅发现环境不等于工具可用。'),
                environmentTaskPlan.selected ? h('p', { className: 'rt-foot' },
                  (environmentTaskPlan.selected.reasons || []).join('；')) : null,
                h('details', null,
                  h('summary', null, '查看所有环境候选（' + (environmentTaskPlan.candidates || []).length + '）'),
                  (environmentTaskPlan.candidates || []).map((item) =>
                    h('div', { className: 'rt-kv', key: item.environmentId + ':' + item.toolId },
                      h('b', null, item.toolLabel),
                      h('span', null, item.environmentLabel + ' · ' + item.status + ' · ' + item.score)))),
                h('p', { className: 'rt-foot' }, environmentTaskPlan.note))) : null),
          sectionCard('tools', { className: 'rt-card' },
            h('h4', null, '本机工具目录（' + found + '/' + tools.length + ' 路径已定位）'),
            h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', marginBottom: 8 } },
              '顺序：自定义路径 → DSH 工具箱 → 搜索目录 → PATH → ARTEX。发现文件 ≠ 已验证可运行；版本检测只在你点击时执行，不扫描目标。'),
            h('button', { className: 'rt-btn', disabled: busy || !suggestedPaths.length, onClick: fillDetectedPaths }, '填入已发现路径（' + suggestedPaths.length + '）'),
            h('p', { className: 'rt-foot' }, '显示 ' + filteredTools.length + '/' + tools.length + ' 项；仅对本轮任务需要的工具按需验证版本。'),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 } },
              h('input', {
                className: 'rt-input', style: { flex: '1 1 130px' }, value: toolSearch,
                placeholder: '搜索工具名称', onChange: (e) => setToolSearch(e.target.value),
              }),
              h('select', { className: 'rt-input', style: { flex: '1 1 110px' },
                value: toolGroup, onChange: (e) => setToolGroup(e.target.value) },
                h('option', { value: 'all' }, '全部用途'),
                toolGroups.map((g) => h('option', { key: g.id, value: g.id }, g.title))),
              h('select', { className: 'rt-input', style: { flex: '1 1 110px' },
                ref: toolFilterRef, 'aria-label': '工具验证状态筛选', value: toolStatusFilter,
                onChange: (e) => setToolStatusFilter(e.target.value) },
                [['all', '全部状态'], ['missing', '未定位路径'], ['unchecked', '待验证版本'],
                  ['verified', '版本已验证'], ['failed', '验证未通过'], ['path-only', '仅定位路径']].map(([id, label]) =>
                  h('option', { key: id, value: id }, label)))),
            !filteredTools.length ? h('div', { className: 'rt-empty' }, '该筛选条件下没有工具，可切换“全部状态”查看。') : null,
            toolGroups.map((g) => {
              const rows = filteredTools.filter((t) => (t.group || 'other') === g.id)
              if (!rows.length) return null
              return h('div', { key: 'tools-' + g.id, style: { marginBottom: 10 } },
                h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 7 } },
                  g.title + ' · ' + rows.filter((t) => !!t.path).length + '/' + rows.length),
                rows.map((t) => {
                  const health = toolChecks[t.id]
                  const status = envToolReadiness(t, health)
                  return h('div', { key: t.id, style: { marginBottom: 9, paddingBottom: 7,
                    borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
                    h('div', { style: { display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 } },
                      h('span', { style: { fontWeight: 600, minWidth: 75 } }, t.label || t.id),
                      t.path
                        ? h('span', { className: 'rt-tag'
                          + (status === 'verified' ? ' rt-tag-live' : status === 'failed' ? ' rt-tag-warn' : ''), title: t.path },
                            (sourceLabels[t.source] || t.source) + ' · ' +
                            (status === 'verified' ? '版本已验证' : status === 'failed' ? '验证未通过'
                              : status === 'unchecked' ? '待验证版本' : '仅定位路径'))
                        : h('span', { className: 'rt-tag rt-tag-warn' }, '未定位路径'),
                      t.path && t.canProbe
                        ? h('button', { className: 'rt-btn', type: 'button',
                            disabled: busy || checkingTool !== null,
                            onClick: () => checkTool(t.id) },
                            checkingTool === t.id ? '检测中…' : '验证版本')
                        : null),
                    h('input', {
                      className: 'rt-input', style: { width: '100%' },
                      placeholder: '留空自动找：' + (t.names || []).slice(0, 3).join(' / '),
                      value: (draft.tools && draft.tools[t.id]) || '',
                      onChange: (e) => setTool(t.id, e.target.value),
                    }),
                    t.path ? h('div', { className: 'rt-mono', style: { fontSize: 10.5, marginTop: 2, overflowWrap: 'anywhere', opacity: 0.8 } }, t.path) : null,
                    health
                      ? h('div', { style: { fontSize: 11.5, marginTop: 3 } },
                          health.status === 'runnable' ? '版本命令成功：' + (health.version || '未输出版本')
                          : health.status === 'path-only' ? '路径存在，尚不能验证执行'
                          : '版本验证未通过：' + (health.error || health.status || '未知'))
                      : t.path && !t.canProbe
                        ? h('div', { style: { fontSize: 11, opacity: 0.8, marginTop: 3 } },
                            '该工具尚无可靠的版本探测参数；仅确认了路径')
                        : null)
                }))
            })),
          sectionCard('tools', { className: 'rt-card' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 } },
              h('h4', { style: { margin: 0 } }, '自定义工具'),
              h('div', { className: 'rt-spacer' }),
              h('button', { type: 'button', className: 'rt-btn rt-btn-primary', disabled: busy,
                onClick: addCustomTool }, '添加工具')),
            h('div', { style: { fontSize: 11.5, opacity: 0.85, marginBottom: 8 } },
              '不限于预置的 17 种工具。填写名称和本机可执行文件路径，保存后会出现在上方工具目录；自定义项仅检查路径存在，不会自动执行。'),
            (draft.customTools || []).map((item, i) =>
              h('div', { key: 'custom-form-' + i,
                style: { display: 'flex', gap: 6, marginBottom: 7, alignItems: 'center', flexWrap: 'wrap' } },
                h('input', { className: 'rt-input', style: { flex: '1 1 100px' }, value: item.name || '',
                  placeholder: '工具名称', onChange: (e) => editCustomTool(i, 'name', e.target.value) }),
                h('input', { className: 'rt-input', style: { flex: '2 1 190px' }, value: item.path || '',
                  placeholder: 'D:\\tools\\my-tool.exe 或 /opt/tools/my-tool',
                  onChange: (e) => editCustomTool(i, 'path', e.target.value) }),
                h('button', { type: 'button', className: 'rt-btn', disabled: busy,
                  onClick: () => removeCustomTool(i) }, '移除')))),
          sectionCard('summary', { className: 'rt-card' },
            h('h4', null, '备注'),
            h('textarea', {
              className: 'rt-input', rows: 3, style: { width: '100%' },
              placeholder: '可选。例如：工具来自某某绿色包',
              value: draft.notes,
              onChange: (e) => setDraft(Object.assign({}, draft, { notes: e.target.value })),
            })),
          h('div', { className: 'rt-foot' },
            h('span', null,
              '配置文件：' + ((data && data.config && data.config.path) || '$DSH_HOME/redteam/config.json')
              + ' | 留空字段全部走默认')))))
    }

    /* ---------------------------------------------------------- 得分目标 */
    /* ------------------------------------------------------------ 怎么用 */
    function GuideTab(props) {
      const [pf, setPf] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [msg, setMsg] = React.useState('')
      const [guideOpen, setGuideOpen] = React.useState(false)
      const [guideText, setGuideText] = React.useState('')
      const [guideError, setGuideError] = React.useState('')
      const [runtimeSource, setRuntimeSource] = React.useState(null)
      const [runtimeSourceError, setRuntimeSourceError] = React.useState('')
      const [runtimeSourceBusy, setRuntimeSourceBusy] = React.useState(false)
      const [archiveRows, setArchiveRows] = React.useState(null)
      const [archiveBusy, setArchiveBusy] = React.useState(false)
      const [archiveError, setArchiveError] = React.useState('')
      const loadArchives = () => {
        setArchiveBusy(true); setArchiveError('')
        api({ op: 'listArchivedEngagements' }).then((r) => {
          setArchiveBusy(false)
          if (!r || r.ok === false) { setArchiveError((r && r.error) || '读取归档失败'); return }
          setArchiveRows(r.items || [])
        }, (e) => { setArchiveBusy(false); setArchiveError(String((e && e.message) || e)) })
      }
      const restoreArchive = (item) => {
        if (archiveBusy || !window.confirm('恢复归档靶标「' + item.id + '」？\\n如果当前存在同名靶标，会拒绝覆盖。')) return
        setArchiveBusy(true); setArchiveError('')
        api({ op: 'restoreEngagement', archive: item.archive, confirm: item.archive }).then((r) => {
          setArchiveBusy(false)
          if (!r || r.ok === false) { setArchiveError((r && r.error) || '恢复失败'); return }
          setArchiveRows((rows) => (rows || []).filter((x) => x.archive !== item.archive))
          if (props.onRestored) props.onRestored(r.id)
        }, (e) => { setArchiveBusy(false); setArchiveError(String((e && e.message) || e)) })
      }
      const checkRuntimeSource = () => {
        if (runtimeSourceBusy) return
        setRuntimeSourceBusy(true)
        setRuntimeSourceError('')
        api({ op: 'sourceStatus' }).then((r) => {
          setRuntimeSourceBusy(false)
          if (!r || r.ok === false || !r.source) {
            setRuntimeSourceError((r && r.error) || '读取运行中插件源码状态失败')
            return
          }
          setRuntimeSource(r.source)
        }, (e) => {
          setRuntimeSourceBusy(false)
          setRuntimeSourceError(String((e && e.message) || e))
        })
      }
      React.useEffect(() => {
        if (!guideOpen || guideText) return
        let cancelled = false
        api({ op: 'guideDoc', doc: 'operations' })
          .then((r) => {
            if (cancelled) return
            if (!r || r.ok === false) setGuideError((r && r.error) || '指南读取失败')
            else { setGuideText(r.content || ''); setGuideError('') }
          }, (e) => { if (!cancelled) setGuideError(String((e && e.message) || e)) })
        return () => { cancelled = true }
      }, [guideOpen, guideText])
      const runSkillCheck = () => {
        if (busy) return
        setBusy(true); setMsg('')
        api({ op: 'skillCatalog', refresh: true })
          .then((r) => {
            setBusy(false)
            if (!r || r.ok === false) {
              setPf(null)
              setMsg((r && r.error) || '技能检查失败')
              return
            }
            setPf(r)
          })
          .catch((e) => { setBusy(false); setPf(null); setMsg(String((e && e.message) || e)) })
      }
      const summary = pf && pf.availability && pf.availability.summary
      const missing = pf ? (pf.items || [])
        .filter((s) => s.library !== 'official')
        .flatMap((s) => (s.problems || []).map((problem) => s.name + '：' + problem)) : []
      const steps = [
        '没有靶标时，先在面板里输入单位名称 → 「创建靶标」。',
        '「环境适配」只填写本轮需要的工具；FOFA 与 VPS 是按任务选择的可选资源，不必一次配齐。',
        '派活三种：直接跟 AI 说「打开靶标 X，先做信息收集」／在「智能体」页调配额与角色稿／限定范围只派单个角色。',
        '每轮结束看「资产测绘 / 漏洞战果 / 攻击链」，确认子智能体真的落库（别只听它说拿到了）。',
        '收尾在「报告」页导出 Markdown；「得分目标」页对分并贴证据。',
      ]
      const tabs = [
        ['资产测绘', 'IP / 域名 / 端口 / 指纹，按 C 段分组'],
        ['扫描记录', '查看执行历史、导入数量与原始输出校验'],
        ['环境适配', '工具目录、nuclei 模板、FOFA_KEY、VPS、出口代理'],
        ['智能体', '并发上限（默认 3）+ 六个执行角色 + 指挥的提示词'],
        ['会话隧道', 'WebShell（冰蝎 / 哥斯拉）与 socks5，含连通性检查'],
        ['漏洞战果', '漏洞等级、状态、原始请求、攻击文件'],
        ['攻击链', '五阶段步骤与得分，能看这一步怎么拿到的'],
        ['得分目标', '25 项得分点与截图证据'],
        ['报告', '导出 Markdown（含可复制进 Burp / Yakit 的原始请求）'],
      ]
      return h('div', { className: 'rt-pane' },
        h('div', { className: 'rt-card' },
          h('h4', null, '新手详细操作指南'),
          h('div', { style: { fontSize: 12.5, lineHeight: 1.7 } },
            '从首次打开、创建项目、读懂每个页签，到环境、智能体状态和 Markdown 报告，按步骤讲解。'),
          h('button', { type: 'button', className: 'rt-btn', style: { marginTop: 6 },
            onClick: () => setGuideOpen((v) => !v) },
            guideOpen ? '收起详细指南' : '在当前窗口阅读完整中文指南'),
          guideOpen ? h('div', { style: { marginTop: 8 } },
            guideError ? h('div', { className: 'rt-err' }, guideError) : null,
            h('pre', { className: 'rt-guide-doc' }, guideText || (guideError ? '' : '正在读取本地指南…'))) : null),
        h('div', { className: 'rt-card' },
          h('h4', null, '作战台五步'),
          h('ol', { style: { margin: '6px 0 0 18px', fontSize: 12.5, lineHeight: 1.9 } },
            steps.map((s, i) => h('li', { key: i }, s))),
          h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', marginTop: 8 } },
            '角色顺序：recon 信息收集 → assess 资产梳理 → vuln-scan 漏洞发现 → exploit 利用 → internal 内网 → forensics 反取证/反溯源。'),
        ),
        h('div', { className: 'rt-card' },
          h('h4', null, '本机体检'),
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h('button', { className: 'rt-btn rt-btn-primary', disabled: busy, onClick: runSkillCheck },
              busy ? '检查中…' : '检查技能与宿主注册'),
            summary
              ? h('span', { style: { fontSize: 12 } }, '正文可读 ' + summary.available + ' / ' + summary.total)
              : null,
            pf ? h('span', { style: { fontSize: 12 } },
              pf.registryState === 'listed' ? '宿主已列出 ' + (pf.hostListedCount || 0)
                : '宿主注册未确认（' + (pf.registryState || '未知') + '）') : null),
          missing.length
            ? h('div', { style: { marginTop: 8, fontSize: 12 } },
                h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '还缺：'),
                h('ul', { style: { margin: '0 0 0 18px', lineHeight: 1.8 } }, missing.map((m, i) => h('li', { key: i }, m))))
            : (pf ? h('div', { style: { marginTop: 8, fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } },
                '未发现已读取技能的配置缺项；不等于工具或凭据已可使用。') : null),
          h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', marginTop: 8 } },
            '这是宿主技能目录和文件检查；完整平台能力预检请在 AI 会话调用 redteam_preflight。'),
          msg ? h('div', { className: 'rt-err' }, msg) : null,
        ),
        h('div', { className: 'rt-card' },
          h('h4', null, '运行中插件源码'),
          h('div', { style: { fontSize: 12, marginBottom: 6 } },
            '本地 Git 仓库同步，不等于 DSH 已加载的插件副本同步。这里检查当前宿主实际安装的文件。'),
          h('button', { className: 'rt-btn', disabled: runtimeSourceBusy, onClick: checkRuntimeSource },
            runtimeSourceBusy ? '检查中…' : '检查实际安装副本'),
          runtimeSourceError ? h('div', { className: 'rt-err' }, runtimeSourceError) : null,
          runtimeSource ? h('div', { style: { fontSize: 12, marginTop: 8, lineHeight: 1.7 } },
            h('div', null, '与 GitHub ' + (runtimeSource.reference || 'master') + ' 的关键文件：' + (
              runtimeSource.state === 'match' ? '源码一致'
                : runtimeSource.state === 'different' ? '源码不同'
                  : '无法确认')),
            runtimeSource.installedAt
              ? h('div', { className: 'rt-mono', style: { overflowWrap: 'anywhere' } },
                  '实际插件目录：' + runtimeSource.installedAt)
              : null,
            runtimeSource.state === 'different'
              ? h('div', null, '内容不同：' + (runtimeSource.different || []).join('、'))
              : null,
            runtimeSource.state === 'unknown'
              ? h('div', null, runtimeSource.error || (runtimeSource.unavailable || []).join('、') || '检查不可用')
              : null,
            h('div', { style: { color: 'var(--dsw-alias-label-secondary)' } },
              '只读对比，不修改文件；“源码不同”不代表可以直接覆盖本地定制内容。'))
            : null),
        h('div', { className: 'rt-card' },
          h('h4', null, '已归档靶标'),
          h('div', { style: { fontSize: 12, marginBottom: 8 } },
            '归档会保留完整工作区。恢复前先检查是否已有同名靶标；恢复不会覆盖现有数据。'),
          h('button', { className: 'rt-btn', disabled: archiveBusy, onClick: loadArchives },
            archiveBusy ? '处理中…' : '查看归档'),
          archiveError ? h('div', { className: 'rt-err' }, archiveError) : null,
          archiveRows && !archiveRows.length
            ? h('div', { style: { marginTop: 8, fontSize: 12 } }, '暂无归档')
            : null,
          archiveRows && archiveRows.length
            ? h('div', { style: { marginTop: 8 } },
                archiveRows.map((item) => h('div', { key: item.archive,
                  style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 6 } },
                  h('span', { className: 'rt-mono', style: { overflowWrap: 'anywhere', fontSize: 12 } },
                    item.id + ' · ' + item.archived_at),
                  h('button', { className: 'rt-btn', disabled: archiveBusy, onClick: () => restoreArchive(item) }, '恢复'))))
            : null),
        h('div', { className: 'rt-card' },
          h('h4', null, '页签速查'),
          h('table', { style: { width: '100%', fontSize: 12.5, borderCollapse: 'collapse' } },
            h('tbody', null, tabs.map((row, i) => h('tr', { key: i },
              h('td', { style: { width: 92, fontWeight: 600, padding: '3px 6px 3px 0', verticalAlign: 'top' } }, row[0]),
              h('td', { style: { padding: '3px 0' } }, row[1]))))),
        ),
      )
    }
    function focusAgentReview(node, engagement, section, request) {
      if (!node || !request.current || request.current.engagement !== engagement || request.current.section !== section) return
      request.current = null
      node.focus()
    }

    function AgentReportSummary({ total, onOpen }) {
      const count = Number.isSafeInteger(total) && total >= 0 ? total : null
      return h('section', { className: 'rt-ops-section', 'aria-label': '智能体待阅回报' },
        h('div', { className: 'rt-ops-section-head' }, h('h3', null, '智能体待阅回报')),
        h('p', { className: 'rt-ops-subtle', role: 'status' },
          count === null ? '暂未取得待阅数量。' : count === 0 ? '当前没有待阅回报。' : count + ' 条回报待人工查看。'),
        h('button', { className: 'rt-btn', type: 'button', onClick: onOpen }, '查看智能体回报'))
    }

    function AgentReportReminder({ total, onOpen }) {
      if (!Number.isSafeInteger(total) || total < 1) return null
      return h('button', { className: 'rt-btn', type: 'button', onClick: onOpen,
        'aria-label': '查看 ' + total + ' 条智能体待阅回报' }, '待阅回报 · ' + total)
    }

    /* 概览只读 snapshot，页面跳转不触发扫描或修改。 */
    function OverviewTab(props) {
      const eng = props.engagement
      const snapshot = props.snapshot || {}
      const [brief, setBrief] = React.useState(null)
      const [briefError, setBriefError] = React.useState('')
      React.useEffect(() => {
        let live = true
        setBrief(null)
        setBriefError('')
        if (!eng) return undefined
        api({ op: 'taskBrief', engagement: eng, includeWorkCompletion: true }).then((result) => {
          if (!live) return
          if (!result || result.ok === false) { setBriefError((result && result.error) || '任务摘要不可用'); return }
          setBrief({ ...result, completionScope: { engagement: eng, refreshKey: props.refreshKey } })
        }, (error) => { if (live) setBriefError(String((error && error.message) || error)) })
        return () => { live = false }
      }, [eng, props.refreshKey])
      const s = snapshot.stats || {}
      const t = snapshot.tests || {}
      const goto = props.onGoto || (() => {})
      const count = (n) => Number.isFinite(Number(n)) ? Math.max(0, Number(n)) : 0
      const assets = count(s.assets)
      const live = count(s.liveAssets)
      const vulns = count(s.vulns)
      const tested = count(t.tested)
      const noSurface = count(t.no_surface)
      const reviewed = tested + noSurface
      const testing = count(t.testing)
      const untested = count(t.untested)
      const paused = count(t.blocked) + count(t.abandoned)
      const allTests = reviewed + testing + untested + paused
      const progress = allTests ? Math.round(100 * reviewed / allTests) : 0
      const project = (snapshot.engagement && snapshot.engagement.name) || eng || '当前任务'
      const metric = (label, value, hint, tab) => h('button', {
        type: 'button', className: 'rt-ops-metric', onClick: () => goto(tab),
        title: label + '：进入' + tab,
      },
        h('span', { className: 'rt-ops-metric-label' }, label),
        h('strong', { className: 'rt-ops-metric-value' }, String(value)),
        h('span', { className: 'rt-ops-metric-hint' }, hint))
      if (!eng) return h('div', { className: 'rt-empty' }, '先在上方选择或创建一个测试任务')
      const next = assets === 0
        ? { title: '建立资产基线', detail: '当前还没有资产记录，先从资产清单开始。', tab: 'assets' }
        : vulns > 0
          ? { title: '复核漏洞与证据', detail: '已有 ' + vulns + ' 条漏洞记录，先核对证据与真实计分，再决定是否继续测试。', tab: 'findings' }
          : untested > 0
            ? { title: '查看待测资产', detail: '还有 ' + untested + ' 条待测记录，先核对测试范围与状态。', tab: 'assets' }
            : { title: '查看任务报告', detail: '当前没有待测记录，检查已有成果与报告。', tab: 'report' }
      const taskSuggestion = brief && brief.suggestion ? brief.suggestion : next
      const counts = (brief && brief.counts) || {}
      const scanFeedback = (brief && brief.scan_feedback) || {}
      const completion = brief?.workCompletion
      const allWorkConfirmed = !briefError && brief?.completionScope?.engagement === eng
        && brief?.completionScope?.refreshKey === props.refreshKey && completion?.engagement === eng
        && Number.isSafeInteger(completion.total) && completion.total > 0
        && completion.done === completion.total && testing === 0 && untested === 0 && paused === 0
      const phases = [
        ['01', '资产测绘', 'assets'],
        ['02', '漏洞分析', 'findings'],
        ['03', '入口与会话', 'sessions'],
        ['04', '攻击链复盘', 'chain'],
        ['05', '报告交付', 'report'],
      ]
      return h('div', { className: 'rt-pane rt-overview' },
        h('section', { className: 'rt-ops-hero' },
          h('div', null,
            h('div', { className: 'rt-ops-eyebrow' }, 'OPERATIONS OVERVIEW'),
            h('h2', null, project),
            h('p', null, '任务状态、资产与证据集中查看。下面的快捷入口只切换页面，不会自动运行测试。')),
          h('button', { type: 'button', className: 'rt-btn rt-btn-primary', onClick: () => goto('report') }, '查看报告')),
        h(AgentReportSummary, { total: props.pendingAgentReports, onOpen: props.onOpenReportPage }),
        allWorkConfirmed ? h('section', { className: 'rt-ops-section', role: 'status' },
          h('div', { className: 'rt-ops-section-head' }, h('h3', null, '全部任务已确认完成')),
          h('p', null, '请核对测试报告与审计记录，确认授权环境已恢复。')) : null,
        h('div', { className: 'rt-ops-metrics' },
          metric('资产总数', assets, '存活 ' + live + ' · 查看资产清单', 'assets'),
          metric('漏洞记录', vulns, '进入漏洞与证据', 'findings'),
          metric('已完成复核', reviewed, '已测 ' + tested + ' · 无攻击面 ' + noSurface, 'assets'),
          metric('待测记录', untested, '测试中 ' + testing + ' · 暂停 ' + paused, 'assets')),
        h('div', { className: 'rt-ops-grid' },
          h('section', { className: 'rt-ops-section' },
            h('div', { className: 'rt-ops-section-head' },
              h('h3', null, '执行与阻塞'),
              h('span', { className: 'rt-ops-subtle' }, '根据数据库测试状态显示')),
            briefError ? h('div', { className: 'rt-ops-subtle' }, briefError) : null,
            !brief && !briefError ? h('div', { className: 'rt-ops-subtle' }, '正在读取任务摘要…') : null,
            brief ? h('div', { className: 'rt-ops-subtle' },
              '测试中 ' + testing + ' · 暂停/放弃 ' + (counts.blocked || 0)) : null,
            brief && brief.active.length === 0 ? h('div', { className: 'rt-ops-subtle' }, '当前没有标记为测试中的资产。') : null,
            brief ? brief.active.map((item) => h('div', { key: 'run-' + item.id, className: 'rt-ops-task-line' },
              h('strong', null, '测试中 · asset #' + item.id + ' · ' + item.ip),
              item.surface ? h('span', null, '测试面：' + item.surface) : null,
              item.note ? h('span', null, '记录：' + item.note) : null)) : null,
            brief ? brief.blocked.map((item) => h('div', { key: 'blocked-' + item.id, className: 'rt-ops-task-line' },
              h('strong', null, (item.status === 'abandoned' ? '已放弃' : '已阻塞') + ' · asset #' + item.id + ' · ' + item.ip),
              item.note ? h('span', null, '原因/记录：' + item.note) : h('span', null, '尚未记录阻塞原因'),
              item.surface ? h('span', null, '剩余测试面：' + item.surface) : null)) : null,
            scanFeedback.total_scans > 0 ? h('div', { className: 'rt-ops-subtle' },
              '历史扫描 ' + scanFeedback.total_scans + ' 次 · 待复核 ' + (scanFeedback.pending_review || 0)
              + ' 组 · 重复目标 ' + (scanFeedback.repeated_targets || 0) + ' 组') : null,
            h('div', { className: 'rt-ops-actions' },
              h('button', { className: 'rt-btn', onClick: () => goto('assets') }, '查看全部测试记录'),
              h('button', { className: 'rt-btn', onClick: () => goto('scan-history') }, '扫描历史与反馈'))),
          h('section', { className: 'rt-ops-section' },
            h('div', { className: 'rt-ops-section-head' },
              h('h3', null, '候选证据缺口')),
            brief ? h('div', { className: 'rt-ops-subtle' },
              '有初步证据待核对 ' + (counts.ready || 0) + ' · 缺可复核证据 ' + (counts.needs_evidence || 0)
              + ' · 缺资产关联 ' + (counts.needs_scope || 0) + ' · 暂缓核对 ' + (counts.deferred || 0))
              : h('div', { className: 'rt-ops-subtle' }, '打开此页时读取当前候选记录，不执行扫描。'),
            h('div', { className: 'rt-ops-actions' },
              h('button', { className: 'rt-btn', onClick: () => goto('findings') }, '核对漏洞与证据'))),
          h('section', { className: 'rt-ops-section' },
            h('div', { className: 'rt-ops-section-head' },
              h('h3', null, '测试状态'),
              h('strong', null, allTests ? (progress + '% 已复核') : '尚无测试记录')),
            h('div', {
              className: 'rt-ops-progress', role: 'progressbar',
              'aria-label': '已测试及确认无攻击面资产占全部测试状态记录的比例',
              'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': progress,
            }, h('span', { style: { width: progress + '%' } })),
            h('div', { className: 'rt-ops-subtle' },
              '已测 ' + tested + ' · 无攻击面 ' + noSurface + ' · 测试中 ' + testing + ' · 待测 ' + untested + ' · 暂停/放弃 ' + paused),
            h('div', { className: 'rt-ops-actions' },
              h('button', { className: 'rt-btn', onClick: () => goto('assets') }, '查看测试记录'),
              h('button', { className: 'rt-btn', onClick: () => goto('scores') }, '得分目标'))),
          h('section', { className: 'rt-ops-section' },
            h('div', { className: 'rt-ops-section-head' }, h('h3', null, '建议下一步')),
            h('div', { style: { fontWeight: 650, fontSize: 14, marginBottom: 5 } },
              taskSuggestion.title + (taskSuggestion.target ? ' · ' + taskSuggestion.target : '')),
            h('div', { className: 'rt-ops-subtle' }, taskSuggestion.detail),
            h('div', { className: 'rt-ops-subtle' }, '这是记录核查建议，不等于智能体正在执行的任务，也不代表已得分。'),
            h('div', { className: 'rt-ops-actions' },
              h('button', { className: 'rt-btn rt-btn-primary', onClick: () => goto(taskSuggestion.tab) }, '打开对应页面'),
              h('button', { className: 'rt-btn', onClick: () => goto('intel') }, '检索情报'))),
          h('section', { className: 'rt-ops-section' },
            h('div', { className: 'rt-ops-section-head' }, h('h3', null, '证据与交付提醒')),
            h('div', { style: { fontWeight: 650, fontSize: 13.5, marginBottom: 5 } }, '发现 ≠ 已验证 ≠ 已计分'),
            h('div', { className: 'rt-ops-subtle' },
              '核对目标归属、原始结果与来源步骤。这里展示的是记录数量，不代表漏洞真实有效或已获得分数。'),
            h('div', { className: 'rt-ops-actions' },
              h('button', { className: 'rt-btn', onClick: () => goto('findings') }, '核对漏洞证据'),
              h('button', { className: 'rt-btn', onClick: () => goto('scores') }, '查看实际计分'),
              h('button', { className: 'rt-btn', onClick: () => goto('report') }, '检查报告')))),
        h('section', { className: 'rt-ops-section' },
          h('div', { className: 'rt-ops-section-head' },
            h('h3', null, '工作流入口'),
            h('span', { className: 'rt-ops-subtle' }, '仅供导航，不代表阶段完成')),
          h('div', { className: 'rt-ops-stages' }, phases.map(([number, label, tab]) =>
            h('button', { key: tab, type: 'button', className: 'rt-ops-step', onClick: () => goto(tab) },
              h('span', { className: 'rt-ops-step-num' }, number),
              h('span', { className: 'rt-ops-step-label' }, label))))))
    }

    /* 情报：知识库（POC/EXP）与本机 nuclei 模板检索。数据来自 /redteam/api 的 poc 与 template 两组 op。 */
    function PersonalKnowledgeProvenance({ item }) {
      const source = typeof item.source === 'string' ? item.source.trim() : ''
      let href = ''
      // A source can be a label, a path, or a URL. Never navigate to a non-web
      // reference or a URL with embedded credentials.
      if (/^https?:\/\/[^\s\\]+$/i.test(source)) {
        try {
          const url = new URL(source)
          if (!url.username && !url.password) href = url.href
        } catch { /* Keep unparseable references as text. */ }
      }
      const modified = typeof item.updated_at === 'string' ? new Date(item.updated_at) : null
      return h('div', { className: 'rt-ops-subtle', style: { overflowWrap: 'anywhere' } },
        h('div', null, '记录来源（未自动核验）：',
          href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, source) : (source || '未填写')),
        h('div', null, '本地修改时间：', modified && Number.isFinite(modified.getTime())
          ? h('time', { dateTime: modified.toISOString() }, modified.toLocaleString()) : '未知'))
    }

    function UnifiedKnowledgeTab({ initialSource = 'all', initialCategory = '' } = {}) {
      const labels = { all: '全部来源', bundled: 'Purge 内置知识', personal: '个人资料', cve: 'CVE 索引', redteam: '红队与社区技能', aboutsecurity: 'AboutSecurity', artex: 'ARTEX' }
      const browsableSources = ['bundled', 'personal', 'cve', 'redteam', 'aboutsecurity']
      const [query, setQuery] = React.useState('')
      const [submittedQuery, setSubmittedQuery] = React.useState('')
      const [source, setSource] = React.useState(initialSource)
      const [category, setCategory] = React.useState(initialCategory)
      const [categories, setCategories] = React.useState([])
      const [groups, setGroups] = React.useState([])
      const [detail, setDetail] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const [searched, setSearched] = React.useState(false)
      const seq = React.useRef(0)
      React.useEffect(() => () => { seq.current++ }, [])
      const run = async (req, accept) => {
        const id = ++seq.current
        setBusy(true); setError('')
        try {
          const r = await api(req)
          if (id !== seq.current) return
          if (!r || !r.ok) throw Error(r?.error || '读取失败')
          accept(r)
        } catch (e) { if (id === seq.current) setError(String(e.message || e)) }
        finally { if (id === seq.current) setBusy(false) }
      }
      const search = (selected = source, selectedCategory = category, offset = 0, term = query) => {
        const keyword = term.trim()
        setDetail(null); setGroups([]); setSearched(false); setSubmittedQuery(keyword)
        if (!keyword && !browsableSources.includes(selected)) return
        run({ op: 'knowledgeUnifiedSearch', query: keyword, source: selected, category: selected === 'bundled' ? selectedCategory : '', offset }, r => { setGroups(r.groups); setSearched(true); const built = r.groups.find(g => g.source === 'bundled'); if (built?.categories) setCategories(built.categories) })
      }
      React.useEffect(() => { if (browsableSources.includes(initialSource)) search(initialSource, initialCategory) }, [initialSource, initialCategory])
      const open = (group, item) => {
        setDetail(null)
        run({ op: 'knowledgeUnifiedGet', source: group.source, id: item.id }, r => setDetail(r.item))
      }
      return h('div', { className: 'rt-card', style: { display: 'grid', gap: 8 } },
        h('h4', null, '全库检索'),
        h('p', null, '选择某个知识或技能来源，可留空逐页浏览；全部来源需输入关键词。每页展示最多 20 条。'),
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
          h('input', { className: 'rt-input', placeholder: '输入关键词、产品或 CVE', value: query, disabled: busy, onChange: e => setQuery(e.target.value), onKeyDown: e => { if (e.key === 'Enter' && !busy) search() } }),
          h('select', { className: 'rt-input', value: source, disabled: busy, onChange: e => { setSource(e.target.value); setCategory(''); search(e.target.value, '') } },
            Object.entries(labels).map(([key, label]) => h('option', { key, value: key }, label))),
          source === 'bundled' ? h('select', { className: 'rt-input', 'aria-label': '内置知识分类', value: category, disabled: busy, onChange: e => { setCategory(e.target.value); search('bundled', e.target.value) } },
            h('option', { value: '' }, '全部分类'), categories.map(name => h('option', { key: name, value: name }, name))) : null,
          h('button', { className: 'rt-btn rt-btn-primary', disabled: busy || (!query.trim() && !browsableSources.includes(source)), onClick: () => search() }, busy ? '读取中…' : '搜索')),
        error ? h('div', { className: 'rt-err', role: 'alert' }, error) : null,
        !searched && !busy ? h('div', { className: 'rt-empty' }, (browsableSources.includes(source) ? '正在准备该来源，或点击搜索重新加载' : '输入关键词开始跨来源检索')) : null,
        searched && query.trim() !== submittedQuery ? h('p', { className: 'rt-ops-subtle' }, '下方为上次检索结果；按搜索更新关键词。') : null,
        groups.map(group => h('div', { key: group.source, style: { borderTop: '1px solid var(--rt-line)', paddingTop: 8 } },
          h('h4', null, labels[group.source] + (group.available ? ' · ' + (group.total == null ? '展示 ' + group.items.length : group.total + ' 条') : ' · 不可用')),
          group.error || group.note ? h('p', { className: 'rt-ops-subtle' }, group.error || group.note) : null,
          group.available && !group.items.length ? h('p', null, '无匹配结果') : null,
          group.items.map(item => h('div', { key: item.id, style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '6px 0' } },
            h('button', { className: 'rt-btn', disabled: busy, onClick: () => open(group, item) }, item.title),
            h('span', { className: 'rt-ops-subtle' }, [item.category, item.description].filter(Boolean).join(' · ')))),
          browsableSources.includes(group.source) && source === 'all' && group.hasMore
            ? h('button', { className: 'rt-btn', disabled: busy, onClick: () => {
                setSource(group.source); setCategory(''); setQuery(submittedQuery)
                search(group.source, '', 0, submittedQuery)
              } }, '查看该来源全部匹配') : null,
          browsableSources.includes(group.source) && source === group.source
            ? h('div', { className: 'rt-toolbar' },
              h('button', { className: 'rt-btn', disabled: busy || !group.offset,
                onClick: () => search(group.source, category, Math.max(0, (group.offset || 0) - 20), submittedQuery) }, '上一页'),
              h('span', null, '第 ' + (Math.floor((group.offset || 0) / 20) + 1) + ' 页'),
              h('button', { className: 'rt-btn', disabled: busy || !group.hasMore,
                onClick: () => search(group.source, category, (group.offset || 0) + 20, submittedQuery) }, '下一页')) : null)),
        detail ? h('div', { style: { borderTop: '1px solid var(--rt-line)', paddingTop: 8 } },
          h('h4', null, detail.title),
          h('p', null, '来源：' + labels[detail.origin]
            + (detail.community_source ? ' · ' + detail.community_source : '')
            + (detail.truncated ? ' · 原文显示已截断' : '')),
          detail.origin === 'personal' ? h(PersonalKnowledgeProvenance, { item: detail }) : null,
          detail.source_url ? h('a', { href: detail.source_url, target: '_blank', rel: 'noopener noreferrer' }, '查看原始来源') : null,
          h('button', { className: 'rt-btn', onClick: () => setDetail(null) }, '关闭详情'),
          h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '60vh', overflow: 'auto' } }, detail.body || '无正文'),
          detail.related?.length ? h('div', null, h('h4', null, '相关内置知识'), detail.related.map(item => h('button', { key: item.id, className: 'rt-btn', disabled: busy, onClick: () => open({ source: 'bundled' }, item) }, item.title))) : null) : null)
    }

    function knowledgeCredentialMessage(result) {
      if (!result?.flagged) return ''
      const names = { 'private-key': '私钥', 'identifier': 'UUID / shortId', 'password': '口令', 'token-or-secret': 'Token / Secret', 'credential-url': '含凭据的连接链接' }
      return '检测到疑似敏感资料：' + result.findings.map(f => (names[f.kind] || f.kind) + ' × ' + f.count).join('、') + '。请优先用占位符替换真实凭据；检查不保证发现所有秘密。'
    }

    function SemanticKnowledgeTab() {
      const [state, setState] = React.useState(null)
      const [query, setQuery] = React.useState('')
      const [items, setItems] = React.useState([])
      const [detail, setDetail] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const [searched, setSearched] = React.useState(false)
      const request = async req => {
        const r = await api(req)
        if (!r || !r.ok) throw Error(r?.error || '语义检索失败')
        return r
      }
      const run = async fn => {
        setBusy(true); setError('')
        try { await fn() } catch (e) { setError(String(e.message || e)) } finally { setBusy(false) }
      }
      const refresh = async () => setState(await request({ op: 'knowledgeSemanticStatus' }))
      React.useEffect(() => { run(refresh) }, [])
      const index = ids => run(async () => {
        setItems([]); setSearched(false); setDetail(null)
        for (const id of ids) {
          const warning = knowledgeCredentialMessage(await request({ op: 'knowledgeInspectStored', id }))
          if (warning && !window.confirm(warning + '\n语义索引会把文档正文发送给本机嵌入服务。仍然建立索引？')) continue
          setState(await request({ op: 'knowledgeSemanticIndex', id }))
        }
      })
      const search = () => run(async () => {
        setDetail(null); setItems([]); setSearched(false)
        const r = await request({ op: 'knowledgeSemanticSearch', query })
        setItems(r.items); setSearched(true)
      })
      return h('div', { className: 'rt-card', style: { display: 'grid', gap: 8 } },
        h('h4', null, '本地语义检索'),
        h('p', null, '启动本机 LM Studio 的 Local Server 并加载嵌入模型。仅在手动索引和语义搜索时调用本地接口。'),
        state ? h('div', null,
          h('p', null, '模型：' + state.model + ' · ' + state.endpoint),
          h('p', null, '已索引 ' + state.indexed + ' / ' + state.total + ' 份文档'),
          h('button', { className: 'rt-btn', disabled: busy, onClick: () => run(refresh) }, '刷新状态'),
          state.pending.length ? h('div', null,
            h('button', { className: 'rt-btn rt-btn-primary', disabled: busy, onClick: () => index(state.pending.map(x => x.id)) }, '索引本批未索引文档'),
            state.pending.map(item => h('div', { key: item.id, style: { display: 'flex', gap: 8, marginTop: 4 } },
              h('span', null, item.title), h('button', { className: 'rt-btn', disabled: busy, onClick: () => index([item.id]) }, '建立索引')))) : null) : null,
        h('div', { style: { display: 'flex', gap: 8 } },
          h('input', { className: 'rt-input', value: query, disabled: busy, placeholder: '用自然语言描述想找的资料', onChange: e => setQuery(e.target.value) }),
          h('button', { className: 'rt-btn rt-btn-primary', disabled: busy || !query.trim(), onClick: search }, busy ? '处理中…' : '语义搜索')),
        error ? h('div', { className: 'rt-err', role: 'alert' }, error) : null,
        searched && !items.length ? h('div', { className: 'rt-empty' }, '暂无已索引的结果') : null,
        items.map(item => h('div', { key: item.id, style: { borderTop: '1px solid var(--rt-line)', paddingTop: 8 } },
          h('button', { className: 'rt-btn', disabled: busy, onClick: () => run(async () => setDetail((await request({ op: 'knowledgeGet', id: item.id })).item)) }, item.title),
          h('span', { className: 'rt-ops-subtle' }, ' · 相似度 ' + item.score.toFixed(3)),
          h('p', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, item.snippet))),
        detail ? h('div', null, h('h4', null, detail.title), h('button', { className: 'rt-btn', onClick: () => setDetail(null) }, '关闭正文'),
          h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '60vh', overflow: 'auto' } }, detail.body)) : null)
    }

    function KnowledgeCenterTab({ embeddedLibrary = false } = {}) {
      const [view, setView] = React.useState('personal')
      const [history, setHistory] = React.useState([])
      const [revision, setRevision] = React.useState(null)
      const [importBatch, setImportBatch] = React.useState(null)
      const [notice, setNotice] = React.useState('')
      const [credentialAudit, setCredentialAudit] = React.useState(null)
      const empty = () => ({ title: '', body: '', category: '', tags: '', source: '', favorite: false })
      const [query, setQuery] = React.useState('')
      const [category, setCategory] = React.useState('')
      const [favorites, setFavorites] = React.useState(false)
      const [offset, setOffset] = React.useState(0)
      const [result, setResult] = React.useState({ items: [], total: 0, categories: [] })
      const [draft, setDraft] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const seq = React.useRef(0)
      const refresh = async () => {
        const id = ++seq.current
        try {
          const r = await api({ op: 'knowledgeList', query, category, favorite: favorites, offset })
          if (id !== seq.current) return
          if (!r || !r.ok) throw Error(r?.error || '读取失败')
          setResult(r)
        } catch (e) { if (id === seq.current) setError(String(e.message || e)) }
      }
      React.useEffect(() => { refresh(); return () => { seq.current++ } }, [query, category, favorites, offset])
      const change = (key, value) => setDraft(d => ({ ...d, [key]: value }))
      const run = async (fn) => {
        setBusy(true); setError('')
        try { await fn() } catch (e) { setError(String(e.message || e)) } finally { setBusy(false) }
      }
      const request = async (req) => {
        const r = await api(req)
        if (!r || !r.ok) throw Error(r?.error || '操作失败')
        return r
      }
      const confirmCredentials = async (row, action) => {
        const warning = knowledgeCredentialMessage(await request({ op: 'knowledgeInspect', document: row }))
        return !warning || window.confirm(warning + '\n个人知识与历史、备份和 Agent 引用可能包含原始内容。仍然' + action + '？')
      }
      const auditCredentials = () => run(async () => setCredentialAudit(await request({ op: 'knowledgeCredentialAudit' })))
      const loadHistory = async id => { setHistory((await request({ op: 'knowledgeHistory', id })).items); setRevision(null) }
      const open = (id) => run(async () => {
        const r = await request({ op: 'knowledgeGet', id })
        setDraft({ ...r.item, favorite: !!r.item.favorite })
        await loadHistory(id)
      })
      const newNote = (experience = false) => {
        setHistory([]); setRevision(null)
        setDraft(experience ? { ...empty(), category: '任务经验', body: '## 背景与任务引用\n\n## 已核实的结论\n\n## 证据与来源\n\n## 修复或排错经验\n\n## 尚待确认的问题\n' } : empty())
      }
      const importFiles = files => run(async () => {
        setNotice('')
        const entries = []
        const add = (file, row, skipExactDuplicate = false) => {
          const label = typeof row.title === 'string' && row.title.trim() ? row.title : file
          const payload = { op: 'knowledgeImport', documents: [row] }
          if (skipExactDuplicate) payload.skipExactDuplicate = true
          if (new Blob([JSON.stringify(payload)]).size > 8 * 1024 * 1024) {
            entries.push({ label, file, status: 'failed', message: '文档及历史超出单次请求 8 MiB，请拆分后导入' })
            return
          }
          entries.push({ label, file, status: 'ready', payload, revisions: row.history?.length })
        }
        for (const file of files) {
          try {
            const content = await file.text()
            if (/\.json$/i.test(file.name)) {
              const backup = JSON.parse(content)
              if (backup?.format !== 'purge-knowledge-v1' || !Array.isArray(backup.documents) || !Array.isArray(backup.history)) throw Error('不是 Purge 知识备份')
              if (!backup.documents.length) throw Error('备份没有可导入的文档')
              const history = new Map()
              for (const row of backup.documents) {
                if (!Number.isSafeInteger(row?.id) || row.id < 1 || history.has(row.id)) throw Error('备份文档编号无效或重复，无法对应历史版本')
                history.set(row.id, [])
              }
              for (const old of backup.history) {
                const revisions = history.get(old?.document_id)
                if (!revisions) throw Error('备份中有历史版本找不到对应的文档')
                revisions.push(old)
              }
              for (const row of backup.documents) add(file.name, { ...row, history: history.get(row.id) })
            } else if (/\.(md|txt)$/i.test(file.name)) {
              add(file.name, { title: file.name.replace(/\.(md|txt)$/i, ''), body: content, category: '导入文档', source: file.name }, true)
            } else throw Error('仅支持 Markdown、TXT 或 Purge JSON 备份')
          } catch (e) { entries.push({ label: file.name, status: 'failed', message: String(e.message || e) }) }
        }
        setImportBatch({ entries, done: false })
      })
      const confirmImport = () => run(async () => {
        const entries = []
        for (const entry of importBatch.entries) {
          const { payload, ...result } = entry
          if (!payload) { entries.push(result); continue }
          try {
            if (!await confirmCredentials(payload.documents[0], '导入')) {
              entries.push({ ...result, status: 'cancelled' })
              continue
            }
            const r = await request(payload)
            entries.push({ ...result, status: r.imported ? 'imported' : 'skipped', id: r.ids[0] })
          } catch (e) { entries.push({ ...result, status: 'failed', message: String(e.message || e) }) }
        }
        setImportBatch({ entries, done: true })
        if (entries.some(entry => entry.status === 'imported')) {
          setCredentialAudit(null)
          await refresh()
        }
      })
      const exportBackup = () => run(async () => {
        const audit = await request({ op: 'knowledgeCredentialAudit' })
        setCredentialAudit(audit)
        if ((audit.flagged_documents || audit.flagged_revisions) && !window.confirm('备份包含疑似敏感文档或历史版本，导出的是明文。仍然下载？')) return
        const r = await request({ op: 'knowledgeExport' })
        const url = URL.createObjectURL(new Blob([JSON.stringify(r.backup, null, 2)], { type: 'application/json' }))
        const link = document.createElement('a')
        link.href = url; link.download = 'purge-knowledge-' + new Date().toISOString().slice(0,10) + '.json'
        document.body.appendChild(link); link.click(); link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        setNotice('已生成知识备份下载')
      })
      const restore = () => {
        if (!revision || !window.confirm('恢复这个历史版本？当前内容会保留为新的历史记录。')) return
        run(async () => {
          if (!await confirmCredentials(revision, '恢复')) return
          const r = await request({ op: 'knowledgeRestore', id: draft.id, revision_id: revision.revision_id })
          setCredentialAudit(null)
          setDraft({ ...r.item, favorite: !!r.item.favorite })
          await loadHistory(draft.id); await refresh()
        })
      }
      const save = () => run(async () => {
        if (!await confirmCredentials(draft, '保存')) return
        const r = await request({ ...draft, op: 'knowledgeSave' })
        setCredentialAudit(null)
        setDraft({ ...r.item, favorite: !!r.item.favorite })
        await loadHistory(r.item.id)
        await refresh()
      })
      const remove = () => {
        if (!draft?.id || !window.confirm('删除这条个人知识及其历史版本？请先导出备份。')) return
        run(async () => { await request({ op: 'knowledgeDelete', id: draft.id }); setCredentialAudit(null); setDraft(null); setOffset(0); await refresh() })
      }
      const field = (key, label) => h('label', { style: { display: 'grid', gap: 4 } }, label,
        h('input', { className: 'rt-input', value: draft[key] || '', disabled: busy, onChange: e => change(key, e.target.value) }))
      const importLabels = { ready: '待导入', imported: '已导入', skipped: '完全相同，已跳过', cancelled: '已取消', failed: '未导入' }
      const readyImports = importBatch?.entries.filter(entry => entry.status === 'ready').length ?? 0
      const importSummary = importBatch?.done ? ['imported', 'skipped', 'cancelled', 'failed'].map((status, i) =>
        ['已导入', '跳过', '取消', '失败'][i] + ' ' + importBatch.entries.filter(entry => entry.status === status).length).join(' · ') : ''
      return h('div', { className: 'rt-pane' },
        h('div', { className: 'rt-card', style: { display: 'flex', gap: 8 } },
          h('button', { className: 'rt-btn' + (view === 'personal' ? ' rt-btn-primary' : ''), onClick: () => setView('personal') }, '个人资料'),
          embeddedLibrary ? null : h('button', { className: 'rt-btn' + (view === 'unified' ? ' rt-btn-primary' : ''), onClick: () => setView('unified') }, '全库检索'),
          h('button', { className: 'rt-btn' + (view === 'semantic' ? ' rt-btn-primary' : ''), onClick: () => setView('semantic') }, '语义检索')),
        view === 'semantic' ? h(SemanticKnowledgeTab) : view === 'unified' ? h(UnifiedKnowledgeTab) : h('div', { className: 'rt-card' },
          h('h4', null, '知识库 · 个人资料'),
          h('p', null, '本地保存技术笔记、文档和来源，不依赖 ARTEX 或当前靶标。'),
          h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
            h('input', { className: 'rt-input', placeholder: '搜索标题、正文、标签、来源', value: query, onChange: e => { setQuery(e.target.value); setOffset(0) } }),
            h('select', { className: 'rt-input', value: category, onChange: e => { setCategory(e.target.value); setOffset(0) } },
              h('option', { value: '' }, '全部分类'), result.categories.map(c => h('option', { key: c, value: c }, c))),
            h('label', null, h('input', { type: 'checkbox', checked: favorites, onChange: e => { setFavorites(e.target.checked); setOffset(0) } }), ' 仅收藏'),
            h('button', { className: 'rt-btn rt-btn-primary', disabled: busy, onClick: () => newNote() }, '新建笔记'),
            h('button', { className: 'rt-btn', disabled: busy, onClick: () => newNote(true) }, '收录任务经验'),
            h('button', { className: 'rt-btn', disabled: busy, onClick: exportBackup }, '导出备份'),
            h('button', { className: 'rt-btn', disabled: busy, onClick: auditCredentials }, '检查敏感资料'),
            h('label', { style: { display: 'grid', gap: 4 } }, '导入文件 / 备份',
              h('input', { type: 'file', multiple: true, accept: '.md,.txt,.json', disabled: busy, onChange: e => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length) importFiles(files) } }))),
          importBatch ? h('section', { className: 'rt-card', 'aria-label': '个人资料导入' },
            h('h4', null, importBatch.done ? '导入结果' : '导入预览'),
            h('p', { role: 'status' }, importBatch.done ? importSummary : '待导入 ' + readyImports + ' 条。确认前不会写入；文本重复项在写入时检查。'),
            h('ul', { style: { maxHeight: '16rem', overflow: 'auto', overflowWrap: 'anywhere' } },
              importBatch.entries.map((entry, i) => h('li', { key: i },
                h('strong', null, entry.label),
                ' · ' + [entry.file !== entry.label ? entry.file : '', entry.revisions != null ? '历史 ' + entry.revisions + ' 版' : '',
                  importLabels[entry.status], entry.message].filter(Boolean).join(' · '),
                entry.id ? h('button', { className: 'rt-btn', disabled: busy, onClick: () => open(entry.id) }, '打开 #' + entry.id) : null))),
            h('div', { className: 'rt-toolbar' },
              importBatch.done || !readyImports ? null : h('button', { className: 'rt-btn rt-btn-primary', disabled: busy, onClick: confirmImport }, busy ? '正在导入…' : '确认导入 ' + readyImports + ' 条'),
              h('button', { className: 'rt-btn', disabled: busy, onClick: () => setImportBatch(null) }, importBatch.done || !readyImports ? '关闭' : '取消导入'))) : null,
          credentialAudit ? h('div', { className: 'rt-card', role: 'status' },
            h('p', null, '本地检查：' + credentialAudit.flagged_documents + ' 份疑似敏感文档 / ' + credentialAudit.documents + ' 份；' + credentialAudit.flagged_revisions + ' 个疑似敏感历史版本。'),
            h('p', null, '仅显示条目编号，不显示匹配值；未发现不代表无凭据。'),
            [...new Set([...credentialAudit.document_ids, ...credentialAudit.history_document_ids])].map(id => h('button', { key: id, className: 'rt-btn', disabled: busy, onClick: () => open(id) }, '检查文档 #' + id))) : null,
          notice ? h('p', { role: 'status' }, notice) : null,
          error ? h('div', { className: 'rt-err', role: 'alert' }, error) : null,
          h('p', null, '共 ' + result.total + ' 条'),
          result.items.length ? result.items.map(item => h('div', { key: item.id, style: { display: 'flex', gap: 8, alignItems: 'center', margin: '6px 0' } },
            h('button', { className: 'rt-btn', disabled: busy, onClick: () => open(item.id) }, (item.favorite ? '★ ' : '') + item.title),
            h('span', { className: 'rt-ops-subtle' }, [item.category, item.tags].filter(Boolean).join(' · ')))) : h('div', { className: 'rt-empty' }, '暂无知识条目'),
          h('div', { style: { display: 'flex', gap: 8 } },
            h('button', { className: 'rt-btn', disabled: offset === 0, onClick: () => setOffset(Math.max(0, offset - 50)) }, '上一页'),
            h('button', { className: 'rt-btn', disabled: offset + 50 >= result.total, onClick: () => setOffset(offset + 50) }, '下一页'))),
        view === 'personal' && draft ? h('div', { className: 'rt-card', style: { display: 'grid', gap: 8 } },
          h('h4', null, draft.id ? '编辑知识' : '新建知识'),
          field('title', '标题'), field('category', '分类'), field('tags', '标签（逗号分隔）'), field('source', '来源 / 链接'),
          h('label', null, h('input', { type: 'checkbox', checked: !!draft.favorite, disabled: busy, onChange: e => change('favorite', e.target.checked) }), ' 收藏'),
          h('label', { style: { display: 'grid', gap: 4 } }, '正文（支持 Markdown 原文）',
            h('textarea', { className: 'rt-input', rows: 16, value: draft.body, disabled: busy, onChange: e => change('body', e.target.value), style: { width: '100%', boxSizing: 'border-box' } })),
          h('div', { style: { display: 'flex', gap: 8 } },
            h('button', { className: 'rt-btn rt-btn-primary', disabled: busy || !draft.title.trim(), onClick: save }, '保存'),
            h('button', { className: 'rt-btn', disabled: busy, onClick: () => setDraft(null) }, '关闭'),
            draft.id ? h('button', { className: 'rt-btn', disabled: busy, onClick: remove }, '删除') : null),
          draft.id ? h('div', null, h('h4', null, '历史版本（' + history.length + '）'),
            history.map(old => h('button', { key: old.revision_id, className: 'rt-btn', disabled: busy, onClick: () => run(async () => setRevision((await request({ op: 'knowledgeHistoryGet', id: draft.id, revision_id: old.revision_id })).item)) }, old.title + ' · ' + old.saved_at)),
            revision ? h('div', null, h('h4', null, revision.title), h(PersonalKnowledgeProvenance, { item: revision }),
              h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '40vh', overflow: 'auto' } }, revision.body),
              h('button', { className: 'rt-btn rt-btn-primary', disabled: busy, onClick: restore }, '恢复该版本'),
              h('button', { className: 'rt-btn', onClick: () => setRevision(null) }, '关闭历史')) : null) : null) : null)
    }

    /* Unified library keeps existing catalog and knowledge APIs independent. */
    function LibraryTab({ refreshKey, initialView = 'search' }) {
      const [view, setView] = React.useState(initialView)
      const [visited, setVisited] = React.useState(() => ({ [initialView]: true }))
      const views = [['search', '全库检索'], ['skills', '技能库'], ['knowledge', '知识库']]
      const select = (key) => {
        setVisited(previous => ({ ...previous, [key]: true }))
        setView(key)
      }
      const page = (key, child) => visited[key]
        ? h('div', { key, 'data-library-view': key, hidden: view !== key,
            style: { display: view === key ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0 } }, child)
        : null
      return h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0 } },
        h('div', { className: 'rt-toolbar' },
          h('strong', null, '技能与知识库'),
          h('div', { className: 'rt-spacer' }),
          views.map(([key, label]) => h('button', { key, type: 'button',
            className: 'rt-btn' + (view === key ? ' rt-btn-primary' : ''),
            'aria-pressed': view === key, onClick: () => select(key) }, label))),
        page('search', h('div', { className: 'rt-pane' },
          h('div', { className: 'rt-note', style: { marginBottom: 8 } },
            'Purge 内置知识随安装提供，默认直接展示；选择全部来源可同时检索个人资料、CVE 索引、内置技能、AboutSecurity 与 ARTEX。DSH 官方技能仍可在技能目录查看。'),
          h(UnifiedKnowledgeTab, { initialSource: 'bundled' }))),
        page('skills', h(SkillsTab, { refreshKey })),
        page('knowledge', h(KnowledgeCenterTab, { embeddedLibrary: true })))
    }

    function IntelTab(props) {
      const eng = props.engagement
      const [sub, setSub] = React.useState('kb')
      const [q, setQ] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [err, setErr] = React.useState(null)
      const [kb, setKb] = React.useState(null)
      const [tpl, setTpl] = React.useState(null)
      const [msg, setMsg] = React.useState(null)
      const requestRef = React.useRef(0)

      const run = () => {
        const requestId = ++requestRef.current
        setBusy(true)
        setErr(null)
        const done = (r) => {
          if (requestId !== requestRef.current) return
          if (!r || r.ok === false) { setErr((r && (r.error || r.message)) || '读取失败'); return }
          if (sub === 'kb') setKb(r)
          else setTpl(r)
        }
        const fail = (e) => {
          if (requestId === requestRef.current) setErr(String((e && e.message) || e))
        }
        const p = sub === 'kb'
          ? api({ op: 'pocSearch', q, engagement: eng, limit: 100 })
          : api({ op: 'templateSearch', q, limit: 50 })
        p.then(done, fail).then(() => {
          if (requestId === requestRef.current) setBusy(false)
        })
      }
      React.useEffect(() => {
        run()
        return () => { requestRef.current++ }
      }, [sub, eng, props.refreshKey])

      const usePoc = (code) => {
        api({ op: 'pocUse', id: code, code }).then((r) => {
          setMsg(r && r.ok === false ? ('记录失败：' + (r.error || '')) : ('已记一次复用：' + code))
          run()
        }, (e) => setMsg('记录失败：' + String((e && e.message) || e)))
      }

      const subBtn = (id, label) => h('button', {
        className: 'rt-btn' + (sub === id ? ' rt-btn-primary' : ''),
        onClick: () => setSub(id),
      }, label)

      let body
      if (err) body = h('div', { className: 'rt-err' }, err)
      else if (busy) body = h('div', { className: 'rt-empty' }, '查询中…')
      else if (sub === 'kb') {
        const items = (kb && kb.items) || []
        const stats = (kb && kb.stats) || null
        body = h('div', null,
          stats ? h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 } },
            '知识库 ' + (stats.total || 0) + ' 条，已验证 ' + (stats.verified || 0) + '，复用 ' + (stats.reused || 0)) : null,
          items.length === 0
            ? h('div', { className: 'rt-empty' }, q ? '没有命中' : '知识库还是空的：命中漏洞后用 redteam_poc_add 回填')
            : h('table', { className: 'rt-table' },
                h('thead', null, h('tr', null,
                  h('th', null, '标题'), h('th', null, 'CVE'), h('th', null, '组件'), h('th', null, '验证'), h('th', null, '复用'), h('th', null, ''))),
                h('tbody', null, items.map((x) => h('tr', { key: x.id },
                  h('td', null, x.title || ''),
                  h('td', null, x.cve || '-'),
                  h('td', null, x.component || '-'),
                  h('td', null, x.verified ? '✓' : '-'),
                  h('td', null, String(x.hit_count || 0)),
                  h('td', null, h('button', { className: 'rt-btn', onClick: () => usePoc(x.code || x.id) }, '记一次'))))))
        )
      } else {
        const stats = tpl && tpl.total !== undefined ? tpl : null
        const items = (tpl && tpl.items) || []
        body = h('div', null,
          stats ? h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 } },
            '本机模板 ' + (tpl.total || 0) + ' 条（CVE ' + (tpl.cve || 0) + '），命中 ' + items.length) : null,
          items.length === 0
            ? h('div', { className: 'rt-empty' }, q ? '没有命中，换个组件名或 CVE 编号' : '输入组件名 / CVE 检索 14k 条模板')
            : h('table', { className: 'rt-table' },
                h('thead', null, h('tr', null, h('th', null, '模板'), h('th', null, 'severity'), h('th', null, '路径'), h('th', null, '操作'))),
                h('tbody', null, items.map((t, i) => h('tr', { key: i },
                  h('td', null, t.name || ''),
                  h('td', null, t.severity || '-'),
                  h('td', { style: { fontSize: 11.5 } }, 'nuclei -t ' + (t.path || '')),
                  h('td', null, h('button', { className: 'rt-btn', disabled: !t.path,
                    onClick: () => copyText('nuclei -t ' + t.path).then((ok) => setMsg(ok ? '命令已复制' : '复制失败，请手动复制')),
                  }, '复制'))))))
        )
      }

      return h('div', { className: 'rt-pane' },
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' } },
          subBtn('kb', '知识库'),
          subBtn('tpl', '模板'),
          h('input', {
            className: 'rt-input', style: { flex: '1 1 220px' }, value: q,
            placeholder: sub === 'kb' ? '标题 / CVE / 组件' : 'weblogic / CVE-2017-10271 / tomcat',
            onChange: (e) => setQ(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') run() },
          }),
          h('button', { className: 'rt-btn rt-btn-primary', disabled: busy, onClick: run }, busy ? '查询中…' : '检索')),
        msg ? h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 }, role: 'status' }, msg) : null,
        h('div', { className: 'rt-intel-results' }, body))
    }

    function ScoreTab(props) {
      const eng = props.engagement
      const refreshKey = props.refreshKey || 0
      const [data, setData] = React.useState(null)
      const [err, setErr] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [openId, setOpenId] = React.useState(null)
      const [form, setForm] = React.useState(null)
      const [msg, setMsg] = React.useState(null)

      const load = () => {
        if (!eng) return
        setBusy(true)
        api({ op: 'scores', engagement: eng }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setErr((r && r.error) || '读取失败'); return }
          setErr(null)
          setData(r)
        }, (e) => { setBusy(false); setErr(String((e && e.message) || e)) })
      }
      React.useEffect(load, [eng, refreshKey])

      /* builtin 要一路带到表单：内置得分点的分值/名称/口径由《得分规则》锁定，
         界面必须把输入框置灰并说明原因 —— 以前是「能改、提示已保存、刷新后变回去」，
         用户以为是 bug。 */
      const startEdit = (p) => setForm({
        id: p.id, name: p.name, category: p.category || '', points: p.points,
        description: p.description || '', enabled: p.enabled, builtin: p.builtin === true,
        src: p.src, cap: p.cap, rule: p.rule,
      })
      const startNew = () => { setForm({ name: '', category: '', points: 10, description: '', enabled: true, builtin: false }); setMsg(null) }
      const setField = (k, v) => setForm((f) => Object.assign({}, f, { [k]: v }))

      const save = () => {
        if (!form || !form.name) { setMsg({ err: '名称不能为空' }); return }
        setBusy(true)
        setMsg(null)
        api({ op: 'saveScorePoint', engagement: eng, point: form }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '保存失败' }); return }
          /* overridden === false 表示后端**没有采纳**提交的分值（内置点由规则锁定）。
             这时不能笼统说「已保存」 —— 那句话会让用户以为分值改成功了。 */
          if (r.overridden === false) {
            setMsg({ err: '已保存「启用/停用」。分值未改动：这是随《得分规则》分发的内置得分点，'
              + '分值 / 上限 / 计分口径由规则锁定（同一条规则的上限按组内所有得分点累计，'
              + '单独改分值会让一条命中吃掉整组上限）。要自定义分值时请「+ 新增得分点」。' })
          } else {
            setMsg({ ok: r.note || '已保存' })
          }
          setForm(null)
          load()
        }, (e) => { setBusy(false); setMsg({ err: String((e && e.message) || e) }) })
      }
      const remove = () => {
        if (!form || !form.id) { setForm(null); return }
        setBusy(true)
        setMsg(null)
        api({ op: 'deleteScorePoint', engagement: eng, id: form.id }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '删除失败' }); return }
          setMsg({ ok: '已删除' })
          setForm(null)
          setOpenId(null)
          load()
        }, (e) => { setBusy(false); setMsg({ err: String((e && e.message) || e) }) })
      }

      const summary = (data && data.summary) || { achievedPoints: 0, pointCount: 0, hitPointCount: 0, hitCount: 0, selfCreatedHits: 0, serviceCappedHits: 0 }
      const items = (data && data.items) || []

      /* 按合并版的 8 个类别分组渲染（后端 ruleGroups 已排好序、组内按分值升序）。
         兼容：后端没给 ruleGroups（老 host）时退回平铺。 */
      const groups = (data && data.ruleGroups && data.ruleGroups.length)
        ? data.ruleGroups
        : [{ key: 'all', name: '', capSum: 0, points: 0, counted: 0, tiers: items }]
      const rows = []
      for (const g of groups) {
        if (g.name) {
          rows.push(h('div', { key: 'g-' + g.key, className: 'rt-score-group' },
            h('span', null, g.name),
            h('span', { className: 'rt-sg-sub' },
              g.tiers.length + ' 项'
              + (g.capSum > 0 ? ' · 各项上限合计 ' + g.capSum + ' 分（各项独立，不跨项累加）' : '')),
            h('div', { className: 'rt-spacer' }),
            g.points > 0
              ? h('span', { className: 'rt-tag rt-tag-active' }, '+' + g.points + ' 分')
              : null))
        }
        for (const p of g.tiers) {
        const achieved = p.hits.length > 0
        const open = openId === p.id
        rows.push(h('div', {
          key: 'sp' + p.id, className: 'rt-score-row', role: 'button', tabIndex: 0,
          onClick: () => setOpenId(open ? null : p.id),
          onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenId(open ? null : p.id) } },
        },
          h('span', { className: 'rt-sec-caret' }, open ? '▾' : '▸'),
          h('span', null, h('span', {
            className: achieved ? 'rt-pri rt-pri-high' : 'rt-pri rt-pri-low',
            style: achieved ? {} : { background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-secondary)' },
          }, p.points + '分')),
          h('span', { title: p.description || '' },
            p.name,
            p.tier ? h('span', { className: 'rt-scope' }, '　' + p.tier) : null),
          /* 命中与上限：这一条计入几次、上限用了多少（G3 各项上限独立，到顶就不再累计） */
          h('span', { title: p.capped > 0
            ? '已计入 ' + p.counted + ' 次，另有 ' + p.capped + ' 条因「' + (p.scope_label || '计分口径') + '」或已达上限不计分'
            : (p.scope_label || '') },
            h('span', { className: 'rt-sec-count' }, p.hits.length > 0 ? p.counted + ' 次命中' : '未命中'),
            p.cap > 0
              ? h('span', { className: 'rt-scope' }, '　上限 ' + (p.cap_used === null ? 0 : p.cap_used) + '/' + p.cap)
              : null),
          h('span', { style: { textAlign: 'right' } }, p.earned > 0
            ? h('span', { className: 'rt-tag rt-tag-active' }, '+' + p.earned + ' 分')
            : h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, '—'))))
        if (!open) continue
        /* 命中记录：一行一条 —— 第一行给"序号 + 资产 + 时间 + 复制"，内容另起一行自适应换行 */
        const hitNodes = p.hits.map((hh, hi) => h('div', {
          key: 'h' + hh.id,
          className: 'rt-hit-row' + (hh.self_created ? ' self-created' : '') + (hh.capped ? ' service-capped' : ''),
        },
          h('span', { className: 'rt-hit-idx' }, String(hi + 1)),
          h('span', { className: 'rt-hit-asset', title: hh.target || hh.asset_ip || '' },
            hh.asset_ip || hh.target || '未指定资产'),
          hh.self_created ? h('span', { className: 'rt-tag rt-tag-warn', title: '自己注册/自建的账号不算得分权限，只作过程记录' }, '自建 · 不计分') : null,
          hh.capped ? h('span', {
            className: 'rt-tag rt-tag-warn',
            title: hh.capped_reason || '同一资产同一端口只算分值最高的一条，这条不计分',
          }, '服务已拿满 · 不计分' + (hh.service ? '（' + hh.service + '）' : '')) : null,
          hh.shot_count ? h('span', { className: 'rt-tag', title: '这条命中有证据截图（展开得分点即可看到代表图）' },
            '图 ' + hh.shot_count) : null,
          h('span', { className: 'rt-hit-time' }, fmt(hh.recorded_at)),
          h('button', {
            className: 'rt-btn', style: { padding: '0 5px', fontSize: 10.5 },
            title: '复制这一条',
            onClick: (e) => {
              e.stopPropagation()
              copyText((hh.asset_ip || hh.target || '') + '  ' + (hh.evidence || ''))
            },
          }, '复制'),
          hh.evidence
            ? h('span', { className: 'rt-hit-txt', title: hh.evidence }, String(hh.evidence).replace(/\n+/g, ' '))
            : h('span', { className: 'rt-hit-txt none' }, '未填账号密码/结果')))
        rows.push(h('div', {
          key: 'spd' + p.id, className: 'rt-score-row',
          style: { cursor: 'default', gridTemplateColumns: '1fr' },
        }, h('div', { className: 'rt-score-detail' },
          p.description ? h('div', { className: 'rt-kv' }, h('b', null, '得分条件'), h('span', null, p.description)) : null,
          h('div', { className: 'rt-kv' }, h('b', null, '状态'),
            h('span', null, (p.enabled ? '启用' : '停用') + ' · ' + p.points + ' 分/次 · 命中 ' + p.hits.length +
              ' 次 = ' + p.earned + ' 分' + (p.self_created ? '（另有 ' + p.self_created + ' 次自建不计分）' : '') +
              (p.capped ? '（另有 ' + p.capped + ' 次同服务重复命中不计分）' : ''))),
          p.capped
            ? h('div', { className: 'rt-kv' }, h('b', null, '服务封顶'),
                h('span', null, p.service_summary + '；账号权限与数据库权限按「同资产同端口」只算一次，拿到最高权限账号即该服务拿满'))
            : null,
          p.hits.length
            ? h('div', null,
                h(ShotStrip, { eng: eng, shots: p.shots, total: p.shot_total,
                  title: '证据截图 · ' + (p.shot_total || (p.shots || []).length) + ' 张' }),
                h('div', { className: 'rt-section', style: { padding: '6px 0 0' } },
                  '命中记录 · ' + p.hits.length + '（只记资产与账号密码，详细复现见报告）'),
                h('div', { className: 'rt-hits' }, hitNodes))
            : h('div', { className: 'rt-kv' }, h('b', null, '命中记录'),
                h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } },
                  '还没有 —— 拿下成果后用 redteam_score_hit 记分：写明目标资产 + 拿到的账号密码/权限')),
          h('div', { className: 'rt-actions' },
            h('button', { className: 'rt-btn', onClick: (e) => { e.stopPropagation(); startEdit(p) } }, '编辑')))))
        }
      }

      return h('div', { className: 'rt-main' },
        h('div', { className: 'rt-toolbar' },
          h('span', { style: { fontWeight: 600 } }, '得分目标'),
          /* 只显示已拿下的总分，不显示目标分数、不显示进度条 */
          h('span', { style: { fontSize: 13, color: 'var(--dsw-alias-label-secondary)', marginLeft: 4 } }, '总分'),
          h('span', { className: 'rt-total' }, String(summary.achievedPoints)),
          h('span', { style: { fontSize: 13, color: 'var(--dsw-alias-label-secondary)' } }, '分'),
          h('span', { className: 'rt-tag' }, summary.pointCount + ' 个得分点'),
          h('span', { className: 'rt-tag' }, '命中 ' + summary.countedHits + ' 次'),
          summary.selfCreatedHits
            ? h('span', {
                className: 'rt-tag rt-tag-warn',
                title: '自己注册/自己创建的账号不算得分权限，只作过程记录（不计分、不占上限、不进报告）',
              }, '自建不计分 ' + summary.selfCreatedHits)
            : null,
          summary.serviceCappedHits
            ? h('span', {
                className: 'rt-tag rt-tag-warn',
                title: '账号权限与数据库权限按「同资产同端口」只算一次：该服务已拿满，这些重复命中不计分（只作留痕）',
              }, '服务已拿满不计分 ' + summary.serviceCappedHits)
            : null,
          h('div', { className: 'rt-spacer' }),
          h('button', { className: 'rt-btn', onClick: startNew }, '+ 新增得分点'),
          h('button', { className: 'rt-btn', disabled: busy, onClick: load }, busy ? '刷新中…' : '刷新')),
        msg ? h('div', { className: msg.err ? 'rt-err' : 'rt-foot' }, msg.err || msg.ok) : null,
        err ? h('div', { className: 'rt-err' }, err) : null,
        form ? h('div', { className: 'rt-pane', style: { flex: 'none', borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
          /* 内置得分点（builtin）：分值 / 名称 / 分类由《得分规则》锁定，输入框置灰。
             可改的只有「启用 / 停用」。这样界面上就不会再出现「改完提示已保存、刷新变回去」的困惑。 */
          form.builtin
            ? h('div', { className: 'rt-hint', style: { marginBottom: 8 } },
                h('b', null, '内置得分点（来自《突破入侵类得分规则（合并版）》）'),
                h('div', { style: { marginTop: 3 } },
                  '分值、上限、计分口径与名称由规则锁定 —— 同一条规则的上限按组内所有得分点累计，'
                  + '单独改分值会让一条命中吃掉整组上限。这里可以改「启用 / 停用」；'
                  + '要自定义分值时请返回上一屏点「+ 新增得分点」。'),
                form.src !== null && form.src !== undefined
                  ? h('div', { style: { marginTop: 3, color: 'var(--dsw-alias-label-secondary)' } },
                      '规则原文序号 ' + form.src + (form.rule ? '　·　上限分组 rule=' + form.rule : '')
                      + (form.cap > 0 ? '　·　上限 ' + form.cap + ' 分' : '　·　不设上限'))
                  : null)
            : null,
          h('div', { className: 'rt-score-form' },
            h('input', {
              className: 'rt-input', placeholder: '名称（必填）', value: form.name,
              readOnly: form.builtin === true,
              title: form.builtin ? '内置得分点的名称由规则锁定' : '',
              onChange: (e) => setField('name', e.target.value),
            }),
            h('input', {
              className: 'rt-input', placeholder: '分类，如 账号权限', value: form.category,
              readOnly: form.builtin === true,
              title: form.builtin ? '内置得分点的分类由规则锁定（决定它属于面板哪一组）' : '',
              onChange: (e) => setField('category', e.target.value),
            }),
            h('input', {
              className: 'rt-input', type: 'number', placeholder: '单次分值',
              readOnly: form.builtin === true,
              title: form.builtin
                ? '内置得分点的分值由《得分规则》锁定，不能在这里改'
                : '这一类的单次分值；每命中一次就按这个分值累加（受该条规则上限约束）',
              value: form.points, onChange: (e) => setField('points', Number(e.target.value)),
            }),
            h('select', { className: 'rt-input', value: form.enabled ? '1' : '0', onChange: (e) => setField('enabled', e.target.value === '1') },
              h('option', { value: '1' }, '启用'),
              h('option', { value: '0' }, '停用'))),
          h('input', {
            className: 'rt-input', style: { width: '100%', marginBottom: 6, boxSizing: 'border-box' },
            placeholder: '得分条件说明', value: form.description,
            readOnly: form.builtin === true,
            title: form.builtin ? '内置得分点的条款正文由规则锁定' : '',
            onChange: (e) => setField('description', e.target.value),
          }),
          h('div', { className: 'rt-actions' },
            h('button', { className: 'rt-btn rt-btn-primary', disabled: busy, onClick: save }, '保存'),
          form.id
            ? (form.builtin
                ? h('button', {
                    className: 'rt-btn', disabled: true,
                    title: '内置得分点不能删除：删掉会让面板缺一条规则、报告少一类成果（下次启动还会自动补回来）。要让它不参与计分请改用「停用」。',
                  }, '删除（内置项不可删）')
                : h('button', { className: 'rt-btn', disabled: busy, onClick: remove }, '删除'))
            : null,
            h('button', { className: 'rt-btn', onClick: () => setForm(null) }, '取消'))) : null,
        h('div', { className: 'rt-table' },
          h('div', { className: 'rt-score-row head' },
            h('span', null, ''), h('span', null, '分值'), h('span', null, '得分点（按分值从低到高）'),
            h('span', null, '命中 / 上限'), h('span', { style: { textAlign: 'right' } }, '已得分')),
          rows,
          !items.length ? h('div', { className: 'rt-empty' }, '暂无得分点，点右上角「新增得分点」') : null))
    }

    /* ---------------------------------------------------------- 折叠底座 */
    /**
     * 折叠状态按「页签 + 靶标」持久化到 localStorage，切页签/刷新后保持不变。
     * 只记录用户显式点过的键；没点过的用调用方给的默认值。
     */
    const COLLAPSE_KEY = 'rt-collapse:'
    const collapseLoad = (prefix) => {
      try {
        const raw = window.localStorage.getItem(COLLAPSE_KEY + prefix)
        const parsed = raw ? JSON.parse(raw) : null
        return parsed && typeof parsed === 'object' ? parsed : {}
      } catch (e) { return {} }
    }
    const collapseSave = (prefix, value) => {
      try { window.localStorage.setItem(COLLAPSE_KEY + prefix, JSON.stringify(value)) } catch (e) { /* 隐私模式等 */ }
    }

    /** 一个页签一个 hook：isOpen(key, defaultOpen) / toggle(key, defaultOpen) / setAll(keys, open) */
    function useCollapse(prefix) {
      const [state, setState] = React.useState(() => collapseLoad(prefix))
      React.useEffect(() => { setState(collapseLoad(prefix)) }, [prefix])
      const write = (next) => { collapseSave(prefix, next); setState(next) }
      const isOpen = (key, defaultOpen) => {
        const v = state[key]
        return v === undefined ? defaultOpen !== false : v === true
      }
      const toggle = (key, defaultOpen) => (e) => {
        if (e && e.stopPropagation) e.stopPropagation()
        write(Object.assign({}, state, { [key]: !isOpen(key, defaultOpen) }))
      }
      const setAll = (keys, open) => {
        const next = Object.assign({}, state)
        for (const k of keys) next[k] = open
        write(next)
      }
      return { isOpen: isOpen, toggle: toggle, setAll: setAll }
    }

    /**
     * 统一折叠头（L1）：▾ 固定在最左、标题加粗、计数紧跟、右侧放时间或操作，
     * 内容缩进 12px 并带一条竖引导线。always=true 表示"常显"（不可折叠）。
     */
    function Section(props) {
      const always = props.always === true
      const open = always || props.open === true
      const head = h('div', {
        className: 'rt-sec t-' + (props.tone || 'target') + (always ? ' flat' : ''),
        role: always ? undefined : 'button',
        tabIndex: always ? undefined : 0,
        'aria-expanded': always ? undefined : (open ? 'true' : 'false'),
        onClick: always ? undefined : props.onToggle,
        onKeyDown: always ? undefined : (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (props.onToggle) props.onToggle(e) }
        },
      },
        h('span', { className: 'rt-sec-caret' }, always ? '▍' : (open ? '▾' : '▸')),
        props.title ? h('span', { className: 'rt-sec-title' }, props.title) : null,
        props.count !== undefined && props.count !== null ? h('span', { className: 'rt-sec-count' }, String(props.count)) : null,
        props.sub ? h('span', { className: 'rt-sec-sub' }, props.sub) : null,
        props.right ? h('span', { className: 'rt-sec-right' }, props.right) : null)
      return h('div', { className: 'rt-sec-wrap' }, head,
        open && props.children ? h('div', { className: 'rt-sec-body' }, props.children) : null)
    }

    /** 长文本折叠（L3）：固定预览高度 + 渐隐 + 展开/复制。 */
    function Clip(props) {
      const [open, setOpen] = React.useState(false)
      const text = String(props.text === undefined || props.text === null ? '' : props.text)
      if (text.trim() === '') return null
      return h('div', { className: 'rt-clip' + (open ? ' open' : '') },
        h('div', { className: 'rt-clip-head' },
          props.label ? h('span', { className: 'rt-clip-label' }, props.label) : null,
          h('div', { className: 'rt-spacer' }),
          h('button', {
            className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 },
            onClick: (e) => { e.stopPropagation(); copyText(text) },
          }, '复制'),
          h('button', {
            className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 },
            onClick: (e) => { e.stopPropagation(); setOpen((v) => !v) },
          }, open ? '收起' : '展开')),
        h('div', { className: 'rt-clip-body' }, text))
    }

    /* ---------------------------------------------------------- 当前测试（实时） */
    const TEST_STATUS_LABEL = {
      untested: '未测试', testing: '测试中', tested: '已测试',
      blocked: '被封禁', abandoned: '已放弃', no_surface: '无攻击面',
    }

    /**
     * 当前测试页：agent 正在打哪台、打到哪一步、还有什么在排队。
     * 5 秒轮询自动刷新；三个区块可折叠，其中「正在测」始终完整展开。
     */
    function TestingTab(props) {
      const eng = props.engagement
      const refreshKey = props.refreshKey || 0
      const [data, setData] = React.useState(null)
      const [err, setErr] = React.useState(null)
      const [at, setAt] = React.useState(null)
      const [auto, setAuto] = React.useState(true)
      /* 折叠状态按「页签 + 靶标」记忆；正在测永远常显，不参与折叠 */
      const collapse = useCollapse('testing:' + eng)

      /* 5 秒轮询要有在途守卫：网络慢或后端卡住时，请求会越堆越多、
         而且旧响应回来会覆盖新状态（界面上表现为数字来回跳）。 */
      const inflight = React.useRef(false)
      const seq = React.useRef(0)
      const load = () => {
        if (!eng || inflight.current) return
        inflight.current = true
        const my = ++seq.current
        api({ op: 'activeTests', engagement: eng, limit: 20 }).then((r) => {
          if (my !== seq.current) return          /* 切了靶标：这条已经过期，丢掉 */
          if (!r || r.ok === false) { setErr((r && r.error) || '读取失败'); return }
          setErr(null); setData(r); setAt(new Date())
        }, (e) => { if (my === seq.current) setErr(String((e && e.message) || e)) })
          .finally(() => { if (my === seq.current) inflight.current = false })
      }
      React.useEffect(() => {
        /* 换靶标/刷新时放弃旧在途守卫，否则旧请求晚回来会让轮询永久卡住。 */
        seq.current += 1
        inflight.current = false
        setData(null); setErr(null); setAt(null)
        load()
        return () => { seq.current += 1; inflight.current = false }
      }, [eng, refreshKey])
      React.useEffect(() => {
        if (!eng || !auto) return undefined
        const timer = setInterval(load, 5000)
        return () => clearInterval(timer)
      }, [eng, auto, refreshKey])

      const testing = (data && data.testing) || []
      const recent = (data && data.recent) || []
      const queue = (data && data.queue) || []
      const stats = (data && data.stats) || {}

      /* 一台资产一张卡：一眼看清"打的是谁、打到哪、拿到什么" */
      const card = (a, past) => {
        const chips = []
        chips.push(h('span', { key: 'sc', className: 'rt-scope rt-scope-' + (a.scope === 'internal' ? 'internal' : 'external') },
          a.scope === 'internal' ? '内网' : '外网'))
        if (a.segment_cidr) chips.push(h('span', { key: 'seg', className: 'rt-tag' }, a.segment_cidr))
        if (a.open_ports) chips.push(h('span', { key: 'p', className: 'rt-tag rt-tag-active' }, '开放 ' + a.open_ports + ' 端口'))
        if (a.vulns) chips.push(h('span', { key: 'v', className: 'rt-tag rt-tag-live' }, '已确认漏洞 ' + a.vulns))
        if (a.webshells) chips.push(h('span', { key: 'w', className: 'rt-tag rt-tag-passive' }, 'WebShell ' + a.webshells))
        if (a.tunnels) chips.push(h('span', { key: 't', className: 'rt-tag rt-tag-passive' }, '隧道 ' + a.tunnels))
        if (a.priority) chips.push(h('span', { key: 'pr', className: 'rt-tag' }, '易打 ' + a.priority))
        if (a.blocked_count) chips.push(h('span', { key: 'b', className: 'rt-tag', style: { color: '#ef4444', borderColor: '#ef444455' } }, '被封 ' + a.blocked_count + ' 次'))
        const noteLines = a.test_notes
          ? String(a.test_notes).split('\n').slice(-3).map((l) => (l.length > 240 ? l.slice(0, 240) + ' …' : l))
          : []
        return h('div', { key: 'at' + a.id, className: 'rt-atest' + (past ? ' past' : '') },
          h('div', { className: 'rt-atest-head' },
            past ? null : h('span', { className: 'rt-live-dot' }),
            h('span', { className: 'rt-atest-ip' }, a.ip),
            h('span', { className: 'rt-tag ' + (a.test_status === 'testing' ? 'rt-tag-live' : '') }, TEST_STATUS_LABEL[a.test_status] || a.test_status),
            h('div', { className: 'rt-spacer' }),
            h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
              fmt(a.test_updated_at) + (a.test_updated_by ? ' · ' + a.test_updated_by : ''))),
          chips.length ? h('div', null, chips) : null,
          a.test_surface ? h('div', { className: 'rt-atest-meta' }, '测试面：' + a.test_surface) : null,
          a.potential ? h('div', { className: 'rt-atest-meta' }, '预期得分：' + a.potential) : null,
          noteLines.length ? h(Clip, { label: '测试记录', text: noteLines.join('\n') }) : null)
      }


      const concl = (label, value, tone) => h('span', { key: label, className: 'rt-concl-i', style: { cursor: 'default' } },
        h('b', null, String(value || 0)), h('span', null, label))
      const conclusion = h('div', { className: 'rt-concl' },
        concl('测试中', stats.testing, 'live'),
        concl('待测', stats.untested, ''),
        concl('已测', stats.tested, ''),
        concl('放弃', (stats.abandoned || 0) + (stats.blocked || 0), ''),
        concl('无攻击面', stats.no_surface, ''),
        h('div', { className: 'rt-spacer' }),
        at ? h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
          '更新于 ' + at.toLocaleTimeString('zh-CN', { hour12: false })) : null,
        h('button', {
          className: 'rt-btn', style: { padding: '0 7px', fontSize: 11 }, title: '展开最近动过与待测队列',
          onClick: () => collapse.setAll(['testing:' + eng, 'recent:' + eng, 'queue:' + eng], true),
        }, '全部展开'),
        h('button', {
          className: 'rt-btn', style: { padding: '0 7px', fontSize: 11 }, title: '只留正在测',
          onClick: () => collapse.setAll(['testing:' + eng, 'recent:' + eng, 'queue:' + eng], false),
        }, '全部收起'),
        h('button', {
          className: 'rt-btn' + (auto ? ' rt-btn-primary' : ''), style: { padding: '0 7px', fontSize: 11 },
          title: '每 5 秒自动刷新', onClick: () => setAuto((x) => !x),
        }, auto ? '实时 · 5s' : '已暂停'),
        h('button', { className: 'rt-btn', style: { padding: '0 7px', fontSize: 11 }, onClick: load }, '刷新'))

      const body = []
      /* 正在测：常显，完整展开（不可折叠） */
      body.push(h(Section, {
        key: 'testing', tone: 'test', title: '正在测',
        count: testing.length + ' 台',
        sub: testing.length ? 'agent 正在打这些资产' : 'agent 开始测某台资产后会实时出现在这里',
        open: collapse.isOpen('testing:' + eng, true),
        onToggle: collapse.toggle('testing:' + eng, true),
      }, testing.length
        ? testing.map((a) => card(a, false))
        : h('div', { className: 'rt-atest-meta', style: { paddingBottom: 4 } }, '当前没有资产处于「测试中」')))

      /* 最近动过（默认折叠，可记忆） */
      body.push(h(Section, {
        key: 'recent', tone: 'past', title: '最近动过', count: recent.length + ' 台',
        sub: '已测过的资产',
        open: collapse.isOpen('recent:' + eng, false),
        onToggle: collapse.toggle('recent:' + eng, false),
      }, recent.length ? recent.map((a) => card(a, true)) : h('div', { className: 'rt-atest-meta' }, '暂无')))

      /* 待测队列（默认折叠，可记忆） */
      body.push(h(Section, {
        key: 'queue', tone: 'queue', title: '待测队列',
        count: (data ? (data.untested || 0) : 0) + ' 台',
        sub: '按易打性与端口数排出先打哪几台',
        open: collapse.isOpen('queue:' + eng, false),
        onToggle: collapse.toggle('queue:' + eng, false),
      }, queue.length
        ? queue.map((a) => card(a, true)).concat([
            h('div', { key: 'queueHint', className: 'rt-atest-meta', style: { paddingTop: 4 } },
              '完整清单（含筛选与排序）见「资产测绘」页')])
        : h('div', { className: 'rt-atest-meta' }, '没有待测资产')))

      return h('div', { className: 'rt-main' },
        conclusion,
        err ? h('div', { className: 'rt-err' }, err) : null,
        data === null && !err ? h('div', { className: 'rt-empty' }, '加载中…') : null,
        h('div', { className: 'rt-body', style: { overflow: 'auto' } },
          h('div', { style: { padding: '6px 12px 14px' } }, body)))
    }

    /* ---------------------------------------------------------- 会话与入口（WebShell / 隧道） */
    /**
     * 打内网最容易出的问题：拿到 WebShell 或隧道之后忘了登记，过一会儿就"忘了还有入口可用"。
     * 这个页签把事实库里的 WebShell 与隧道集中展示，带连通状态，并可一键让 host 侧实测。
     */
    function SessionTab(props) {
      const eng = props.engagement
      const refreshKey = props.refreshKey || 0
      const [data, setData] = React.useState(null)
      const [err, setErr] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [msg, setMsg] = React.useState(null)
      const [copied, setCopied] = React.useState(null)

      const load = () => {
        if (!eng) return
        api({ op: 'sessions', engagement: eng }).then((r) => {
          if (!r || r.ok === false) { setErr((r && r.error) || '读取失败'); return }
          setErr(null)
          setData(r)
        }, (e) => setErr(String((e && e.message) || e)))
      }
      React.useEffect(load, [eng, refreshKey])

      const probe = () => {
        setBusy(true); setMsg(null)
        api({ op: 'probeSessions', engagement: eng, timeoutMs: 6000 }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '检测失败' }); load(); return }
          const on = (r.webshells || []).filter((x) => x.status === 'online').length
          const act = (r.tunnels || []).filter((x) => x.status === 'active').length
          setMsg({ ok: '检测完成：WebShell 在线 ' + on + '/' + (r.webshells || []).length + '，隧道可用 ' + act + '/' + (r.tunnels || []).length })
          load()
        }, (e) => { setBusy(false); setMsg({ err: String((e && e.message) || e) }) })
      }

      /* 只有真的写进剪贴板才把按钮点亮成「已复制」；失败时如实报错 */
      const copy = (key, text) => copyWithFeedback(text, text, (okFlag, message) => {
        if (!okFlag) { setMsg({ err: message }); return }
        setCopied(key)
        setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500)
      })

      const markTunnel = (t, status) => {
        setMsg(null)
        api({ op: 'updateTunnel', engagement: eng, id: t.id, patch: { status: status, check_note: '界面手动标记' } })
          .then((r) => {
            if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '更新通道失败' }); return }
            load()
          }, (e) => setMsg({ err: String((e && e.message) || e) }))
      }
      const markShell = (w, status) => {
        setMsg(null)
        api({ op: 'updateWebshell', engagement: eng, id: w.id, patch: { status: status, check_note: '界面手动标记' } })
          .then((r) => {
            if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '更新 WebShell 失败' }); return }
            load()
          }, (e) => setMsg({ err: String((e && e.message) || e) }))
      }

      const sessCollapse = useCollapse('sessions:' + eng)
      const totals = (data && data.totals) || {}
      const shells = (data && data.webshells) || []
      const tunnels = (data && data.tunnels) || []
      const statusDot = (s) => h('span', { className: s === 'online' || s === 'active' ? 'rt-dot-on' : (s === 'unknown' || !s ? 'rt-dot-unk' : 'rt-dot-off') })
      /* 卡片里统一用「标签 + 值」两列，长文本自动换行 —— 比一行点分隔好扫读 */
      const fact = (label, value) => h('div', { className: 'rt-sess-fact' }, h('b', null, label), h('span', null, value))
      /* 会话能否连接看实际检测状态；shell 类型和通道类型都不是强制可用性门槛。 */

      const shellCards = shells.map((w) => h('div', { key: 'w' + w.id, className: 'rt-sess' },
        h('div', { className: 'rt-sess-head' },
          statusDot(w.status),
          h('span', { className: 'rt-sess-title' }, w.url),
          h('span', { className: 'rt-tag rt-tag-active' }, w.shell_type || 'webshell'),
          w.privilege ? h('span', { className: 'rt-tag' }, w.privilege) : null,
          h('div', { className: 'rt-spacer' }),
          copied === 'cmd' + w.id
            ? h('span', { className: 'rt-tag', style: { color: '#10b981' } }, '已复制')
            : h('button', {
                className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 },
                onClick: () => copy('cmd' + w.id, 'curl -s "' + w.url + '"'),
              }, '复制 URL'),
          h('button', {
            className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 },
            onClick: () => markShell(w, 'offline'),
          }, '标记失效')),
        h('div', { className: 'rt-sess-facts' },
          fact('类型', w.shell_type || '未登记类型（请用连通检测确认状态）'),
          w.pass_key ? fact('连接口令', h('span', { className: 'rt-mono' }, w.pass_key)) : null,
          w.asset_ip ? fact('所在资产', w.asset_ip) : null,
          w.privilege ? fact('权限', w.privilege) : null,
          w.secret_ref ? fact('凭据引用', h('span', { className: 'rt-mono' }, w.secret_ref)) : null,
          fact('最后检测', (w.last_check ? fmt(w.last_check) : '未检测')
            + (w.latency_ms !== null && w.latency_ms !== undefined ? '（' + w.latency_ms + 'ms）' : '')),
          w.check_note ? fact('检测说明', w.check_note) : null,
          w.note ? fact('备注', w.note) : null)))

      const tunnelCards = tunnels.map((t) => {
        const proxy = t.listen ? 'socks5://' + t.listen : ''
        const gogoCmd = t.listen ? './gogo -i <内网CIDR> -m ss --ping -p top2,win,db --proxy ' + proxy : ''
        const fscanCmd = t.listen ? './fscan -h <内网CIDR> -np -nobr -nopoc -socks5 ' + t.listen + ' -o intranet.txt' : ''
        return h('div', { key: 't' + t.id, className: 'rt-sess' },
          h('div', { className: 'rt-sess-head' },
            statusDot(t.status),
            h('span', { className: 'rt-sess-title' }, t.listen || '(未填监听地址)'),
            h('span', { className: 'rt-tag rt-tag-passive' }, t.kind || 'tunnel'),
            /* 通道可用性与目标侧证据分开呈现，不能仅凭工具类型判断。 */
            t.legit === true
              ? h('span', { className: 'rt-tag rt-tag-live', title: t.entry_kind_label || '' }, '已标记目标侧')
              : (t.legit === false
                  ? h('span', { className: 'rt-tag', title: '这是可登记、可检测的代理通道；仅凭该代理不能证明目标侧边界突破' }, '仅自建代理')
                  : h('span', { className: 'rt-tag', title: '尚未声明目标侧连接类型；不影响通道连通性检查' }, '边界待核验')),
            t.reach ? h('span', { className: 'rt-tag' }, '可达 ' + t.reach) : null,
            h('div', { className: 'rt-spacer' }),
            h('button', {
              className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 },
              onClick: () => copy('sock' + t.id, t.listen || ''),
            }, copied === 'sock' + t.id ? '已复制' : '复制地址'),
            t.status === 'active'
              ? h('button', { className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 }, onClick: () => markTunnel(t, 'down') }, '标记失效')
              : h('button', { className: 'rt-btn', style: { padding: '0 6px', fontSize: 11 }, onClick: () => markTunnel(t, 'active') }, '标记可用')),
          h('div', { className: 'rt-sess-facts' },
            fact('目标侧入口', t.entry || '未登记'),
            fact('边界证据', t.legit === true
              ? h('span', { className: 'rt-tag rt-tag-live' }, t.entry_kind_label || t.entry_kind || '已标记目标侧')
              : (t.legit === false
                  ? h('span', { className: 'rt-tag' }, '仅自建代理（不证明目标侧突破）')
                  : h('span', { className: 'rt-tag' }, '未声明，待核验'))),
            t.reach ? fact('可达网段', t.reach) : null,
            t.asset_ip ? fact('所在资产', t.asset_ip) : null,
            fact('最后检测', (t.last_check ? fmt(t.last_check) : '未检测')
              + (t.latency_ms !== null && t.latency_ms !== undefined ? '（' + t.latency_ms + 'ms）' : '')),
            t.check_note ? fact('检测说明', t.check_note) : null,
            t.note ? fact('备注', t.note) : null),
          /* 命令默认折叠：卡片首要信息是"这条通道能不能用、通向哪"，命令按需展开 */
          t.command ? h('details', { className: 'rt-sess-fold' },
            h('summary', null, '建立命令（点击展开 / 复制）'),
            h('div', Object.assign({ className: 'rt-code', title: '点击复制' }, clickable(() => copy('c' + t.id, t.command), { label: '复制命令' })),
              copied === 'c' + t.id ? '已复制' : t.command)) : null,
          t.status === 'active' && t.listen
            ? h('details', { className: 'rt-sess-fold' },
                h('summary', null, '走这条隧道扫描（gogo / fscan 命令）'),
                h('div', { className: 'rt-sess-cmd' },
                  h('div', Object.assign({ className: 'rt-code', title: '点击复制' }, clickable(() => copy('g' + t.id, gogoCmd), { label: '复制 gogo 命令' })),
                    copied === 'g' + t.id ? '已复制' : gogoCmd),
                  h('div', Object.assign({ className: 'rt-code', style: { display: 'block', marginTop: 3 }, title: '点击复制' }, clickable(() => copy('f' + t.id, fscanCmd), { label: '复制 fscan 命令' })),
                    copied === 'f' + t.id ? '已复制' : fscanCmd)))
            : null)
      })

      return h('div', { className: 'rt-main' },
        h('div', { className: 'rt-toolbar' },
          h('span', { style: { fontWeight: 600 } }, '会话与入口'),
          h('span', { className: 'rt-tag' }, 'WebShell ' + (totals.webshellsOnline || 0) + '/' + (totals.webshells || 0) + ' 在线'),
          h('span', { className: 'rt-tag' }, '隧道 ' + (totals.tunnelsActive || 0) + '/' + (totals.tunnels || 0) + ' 可用'),
          h('span', { className: 'rt-tag' }, '凭据 ' + (totals.credentials || 0)),
          h('span', { className: 'rt-tag' }, '访问会话 ' + (totals.access || 0)),
          h('div', { className: 'rt-spacer' }),
          h('button', { className: 'rt-btn rt-btn-primary', disabled: busy, onClick: probe }, busy ? '检测中…' : '检测连通性'),
          h('button', { className: 'rt-btn', onClick: load }, '刷新')),
        msg ? h('div', { className: msg.err ? 'rt-err' : 'rt-foot' }, msg.err || msg.ok) : null,
        err ? h('div', { className: 'rt-err' }, err) : null,
        h('div', { className: 'rt-body', style: { overflow: 'auto' } },
          !shells.length && !tunnels.length
            ? h('div', { className: 'rt-empty' },
                h('div', null, '还没有登记任何 WebShell 或隧道。'),
                h('div', { style: { marginTop: 6, fontSize: 12 } },
                  '拿到 WebShell 用 redteam_webshell_add；建好隧道用 redteam_tunnel_add（suo5 / socks5 / ssh -R）；之后智能体用 redteam_sessions 就能看到。'))
            : null,
          h('div', { className: 'rt-kb-sub', style: { padding: '6px 12px' } },
            '通道“可用”取决于连通状态；边界证据单独记录，不以 WebShell 品牌或代理工具类型判定。'),
          h(Section, {
            key: 'webshells', tone: 'queue', title: 'WebShell',
            count: (totals.webshellsOnline || 0) + '/' + (totals.webshells || 0) + ' 在线',
            sub: '已上线的可控入口',
            open: sessCollapse.isOpen('shells', true), onToggle: sessCollapse.toggle('shells', true),
          }, shells.length
            ? h('div', { className: 'rt-sess-grid', style: { padding: 0 } }, shellCards)
            : h('div', { className: 'rt-atest-meta' }, '暂无（拿到 WebShell 后用 redteam_webshell_add 登记）')),
          h(Section, {
            key: 'tunnels', tone: 'test', title: '内网隧道',
            count: (totals.tunnelsActive || 0) + '/' + (totals.tunnels || 0) + ' 可用',
            sub: '可直接给扫描器当代理用',
            open: sessCollapse.isOpen('tunnels', true), onToggle: sessCollapse.toggle('tunnels', true),
          }, tunnels.length
            ? h('div', { className: 'rt-sess-grid', style: { padding: 0 } }, tunnelCards)
            : h('div', { className: 'rt-atest-meta' }, '暂无（建好隧道后用 redteam_tunnel_add 登记）'))))

    }

    /* ---------------------------------------------------------- 错误边界 */
    /**
     * 单个页签渲染出错时只降级该页签，不拖垮整个面板：面板与侧栏按钮保持可用，
     * 用户可一键回到资产测绘。（此前面板整块消失、按钮点不开就是缺了这层保护。）
     */
    class RtBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }
      static getDerivedStateFromError(error) {
        return { error: error }
      }
      componentDidCatch(error) {
        try { console.error('[redteam-ui] 页面渲染出错:', error) } catch (e) { /* ignore */ }
      }
      render() {
        if (this.state.error) {
          const msg = this.state.error && this.state.error.message ? this.state.error.message : String(this.state.error)
          return h('div', { className: 'rt-pane' },
            h('div', { className: 'rt-err' }, '该页面渲染出错：' + msg),
            h('button', {
              className: 'rt-btn',
              onClick: () => { this.setState({ error: null }); setUI({ tab: 'assets' }) },
            }, '回到资产测绘'))
        }
        return this.props.children
      }
    }

    function AgentReports(props) {
      const engagement = props.engagement
      const [queue, setQueue] = React.useState(null)
      const [busy, setBusy] = React.useState(null)
      const [notice, setNotice] = React.useState(null)
      const [statusFilter, setStatusFilter] = React.useState('all')
      const [snapshotOutdated, setSnapshotOutdated] = React.useState(false)
      const active = React.useRef(null)
      const load = async (reportId, pageOffset = queue?.offset ?? 0) => {
        const scope = active.current
        if (!scope || scope.pending) return
        const confirm = reportId !== undefined
        scope.pending = true
        setBusy(confirm ? reportId : 'list')
        setNotice(null)
        try {
          const request = confirm ? { op: 'attentionAck', engagement, report_id: reportId } : { op: 'attention', engagement }
          if (pageOffset) request.offset = pageOffset
          const response = await api(request)
          if (active.current !== scope) return
          if (!response?.ok || response.engagement !== engagement || !Array.isArray(response.items)
            || (confirm && (response.ack?.report_id !== reportId || typeof response.ack.acknowledged !== 'boolean'))) {
            throw new Error('Invalid report response')
          }
          setQueue(response)
          setSnapshotOutdated(false)
          if (confirm) {
            props.onReceipt?.(response)
            setNotice({ text: response.ack.acknowledged
              ? '该回报已标为已阅。' : '这条回报已变化或已阅，列表已刷新。' })
          }
        } catch {
          if (active.current === scope) {
            setSnapshotOutdated(true)
            setNotice({ error: true, text: confirm
              ? '未能确认已阅，请重试或刷新列表。' : '未能读取待阅回报，请重试。' })
          }
        } finally {
          if (active.current === scope) {
            scope.pending = false
            setBusy(null)
          }
        }
      }
      React.useEffect(() => {
        if (!engagement) return
        const scope = { pending: false }
        active.current = scope
        void load(undefined, 0)
        return () => { if (active.current === scope) active.current = null }
      }, [engagement])

      const visible = queue?.engagement === engagement ? queue : null
      const labels = { waiting: '等待回复', blocked: '遇到阻塞', failed: '报告失败',
        ready: '已回报可继续', progress: '进度回报', dropped: '已放弃', unknown: '状态未知' }
      const statusOf = item => Object.hasOwn(labels, item.status) ? item.status : 'unknown'
      const items = visible?.items || []
      const counts = { all: items.length }
      for (const item of items) {
        const status = statusOf(item)
        counts[status] = (counts[status] || 0) + 1
      }
      const shown = statusFilter === 'all' ? items : items.filter(item => statusOf(item) === statusFilter)
      return h('section', {
        className: 'rt-card rt-review-queue',
        'aria-label': '待阅回报', tabIndex: -1, ref: props.onSectionReady,
      },
        h('header', { className: 'rt-review-card-header' },
          h('h4', null, '待阅回报' + (visible ? ' · ' + visible.total : '')),
          engagement ? h('button', { type: 'button', className: 'rt-btn', disabled: busy !== null,
            onClick: () => load() }, busy === 'list' ? '读取回报中…' : '刷新回报') : null),
        h('div', { className: 'rt-note' }, '这里显示智能体上报的状态。标为已阅不会完成任务或改变运行名额。'),
        notice ? h('div', { className: notice.error ? 'rt-err' : 'rt-note', role: notice.error ? 'alert' : 'status' },
          notice.text) : null,
        visible && (snapshotOutdated || busy === 'list')
          ? h('div', { className: 'rt-note', role: 'status' }, busy === 'list'
            ? '正在刷新；下方为上次读取结果。' : '当前显示上次读取结果，尚未确认最新待阅状态。') : null,
        !engagement ? h('div', { className: 'rt-note' }, '选择项目后查看待阅回报。')
          : visible && items.length === 0 ? h('div', { className: 'rt-note' }, visible.total > 0
            ? '没有加载到待阅回报，仍有回报待读取。'
            : snapshotOutdated || busy === 'list' ? '上次读取没有待阅回报。' : '当前没有待阅回报。') : null,
        visible?.truncated ? h('div', { className: 'rt-toolbar' },
          h('span', { className: 'rt-note', role: 'status' }, (visible.offset || 0) + 1 + '–'
            + ((visible.offset || 0) + items.length) + ' / ' + visible.total + ' 条；状态筛选不包括未加载的回报。'),
          h('button', { type: 'button', className: 'rt-btn', disabled: busy !== null || !(visible.offset > 0),
            onClick: () => load(undefined, Math.max(0, visible.offset - visible.limit)) }, '上一页回报'),
          h('button', { type: 'button', className: 'rt-btn', disabled: busy !== null || !visible.has_more,
            onClick: () => load(undefined, visible.offset + visible.limit) }, '下一页回报')) : null,
        items.length > 0 ? h('div', { className: 'rt-toolbar' },
          h('label', null, '按回报状态筛选 ',
            h('select', { className: 'rt-input', value: statusFilter, onChange: e => setStatusFilter(e.target.value) },
              Object.entries({ all: '全部已加载', ...labels }).map(([value, label]) =>
                h('option', { key: value, value }, label + '（' + (counts[value] || 0) + '）')))),
          statusFilter !== 'all' ? h('span', { className: 'rt-note', role: 'status' }, shown.length
            ? '显示 ' + shown.length + ' / ' + items.length + ' 条已加载回报。' : '已加载的回报中没有符合该状态的记录。') : null,
          statusFilter !== 'all' ? h('button', { type: 'button', className: 'rt-btn',
            onClick: () => setStatusFilter('all') }, '清除状态筛选') : null) : null,
        shown.map((item) => {
          const stamp = item.created_at && new Date(item.created_at)
          const time = stamp && Number.isFinite(stamp.getTime())
            ? h('time', { dateTime: item.created_at }, stamp.toLocaleString())
            : '时间未知'
          const masked = props.maskReportOrigin === true
          const sourceId = typeof item.session_id === 'string' && item.session_id.trim() ? item.session_id : null
          const openSource = !masked && sourceId && typeof props.onOpenReportSession === 'function'
            ? () => {
                let result
                try { result = props.onOpenReportSession(sourceId) } catch { /* host navigation failure */ }
                if (result !== 'opened') setNotice({ error: true, text: result === 'archived'
                  ? '来源会话或其所属会话已归档，请在宿主中查看归档状态。'
                  : '当前宿主无法打开这条回报的来源会话，待阅状态未更改。' })
              }
            : null
          return h('article', { key: item.id, className: 'rt-card rt-review-record' },
            h('header', { className: 'rt-review-card-header' },
              h('strong', null, labels[statusOf(item)] + ' · #' + item.id), time),
            h('p', null, masked ? '来源和回报详情暂不显示。' : '来源：' + (sourceId || '未知会话')
              + (item.parent_session ? ' · 归属会话：' + item.parent_session : '')),
            !masked && item.blocked_reason ? h('p', null, '备注：' + item.blocked_reason) : null,
            !masked && item.needs?.length ? h('ul', null, item.needs.map((need, i) => h('li', { key: i },
              need.detail || (need.kind === 'other' ? '需要人工查看' : need.kind)))) : null,
            h('footer', { className: 'rt-reading-actions' },
              openSource ? h('button', { type: 'button', className: 'rt-btn', onClick: openSource,
                'aria-label': '查看回报 #' + item.id + ' 的来源会话' }, '查看来源会话') : null,
              h('button', { type: 'button', className: 'rt-btn', disabled: busy !== null,
                'aria-label': '将回报 #' + item.id + ' 标为已阅', onClick: () => load(item.id) },
                busy === item.id ? '确认中…' : '标为已阅')))
        }))
    }

    /**
     * 持久任务独立于待阅回报与官方 Team 任务；所有变更都需要人工操作。
     * Registry 是当次只读快照，不从“未找到”推断子任务已经中断。
     */
    function WorkItemsPanel(props) {
      const eng = props.engagement
      const masked = props.maskReportOrigin === true
      const [listing, setListing] = React.useState(null)
      const [listRead, setListRead] = React.useState('loading')
      const [detail, setDetail] = React.useState(null)
      const [detailRead, setDetailRead] = React.useState(null)
      const [filter, setFilter] = React.useState('')
      const [search, setSearch] = React.useState('')
      const [offset, setOffset] = React.useState(0)
      const [busy, setBusy] = React.useState('')
      const [notice, setNotice] = React.useState(null)
      const [key, setKey] = React.useState('')
      const [role, setRole] = React.useState('review')
      const [objective, setObjective] = React.useState('')
      const [session, setSession] = React.useState('')
      const [run, setRun] = React.useState('')
      const [outcome, setOutcome] = React.useState('ready')
      const [summary, setSummary] = React.useState('')
      const [hostChecked, setHostChecked] = React.useState(false)
      const [reason, setReason] = React.useState('')
      const active = React.useRef(null)
      const selectedDetail = React.useRef(null)
      const lock = React.useRef(false)
      const reads = React.useRef({ list: 0, detail: 0 })
      const accepts = (scope, kind, request) =>
        active.current === scope && scope?.live && reads.current[kind] === request

      const refresh = async (scope = active.current, page = offset) => {
        if (!eng || !scope?.live) return
        const request = ++reads.current.list
        setListRead('loading')
        try {
          const result = await api({ op: 'workItemReview', engagement: eng, limit: 30,
            offset: page, ...(filter ? { status: filter } : {}) })
          if (!accepts(scope, 'list', request)) return
          if (result?.ok !== true || result.engagement !== eng || !Array.isArray(result.items)) throw Error('任务台账读取失败')
          setListing(result)
          scope.offset = page
          setOffset(page)
          setListRead('ready')
        } catch {
          if (accepts(scope, 'list', request)) setListRead('failed')
        }
      }
      const clearReviewDraft = () => {
        setSession('')
        setRun('')
        setOutcome('ready')
        setHostChecked(false)
        setSummary('')
        setReason('')
      }
      const closeDetail = () => {
        selectedDetail.current = null
        reads.current.detail++
        setDetail(null)
        setDetailRead(null)
        clearReviewDraft()
      }
      const open = async (id, scope = active.current,
        previous = selectedDetail.current?.id === id ? selectedDetail.current.record : null) => {
        if (!eng || masked || !scope?.live) return
        const request = ++reads.current.detail
        selectedDetail.current = { id, record: previous }
        setDetail(null)
        setDetailRead({ phase: 'loading', id })
        if (!previous) clearReviewDraft()
        try {
          const result = await api({ op: 'workItemGet', engagement: eng, task_id: id, include_registry: true })
          if (!accepts(scope, 'detail', request)) return
          if (result?.ok !== true || result.engagement !== eng || result.item?.id !== id) throw Error('读取任务详情失败')
          if (previous && (previous.id !== result.item.id || previous.revision !== result.item.revision
            || previous.assignment?.id !== result.item.assignment?.id
            || previous.assignment?.session_id !== result.item.assignment?.session_id
            || previous.assignment?.run_id !== result.item.assignment?.run_id)) clearReviewDraft()
          selectedDetail.current = { id, record: result.item }
          setDetail(result.item)
          setDetailRead(null)
        } catch {
          if (accepts(scope, 'detail', request)) setDetailRead({ phase: 'failed', id, retained: Boolean(previous) })
        }
      }
      const mutate = async (request, label, selectedId) => {
        const scope = active.current
        if (!eng || masked || !scope?.live || lock.current) return
        const detailBeforeWrite = reads.current.detail
        lock.current = true
        setBusy(label)
        setNotice(null)
        try {
          const result = await api({ ...request, engagement: eng })
          if (active.current !== scope || !scope.live) return
          if (!result || result.ok !== true) throw Error(result?.error || '任务操作失败')
          const unchanged = result.created === false || result.recorded === false || result.assigned === false
            || result.closed === false || result.returned === false
          if (result.created === false) {
            setNotice({ text: '此任务键已有记录，未新增或覆盖。' })
          } else if (unchanged) {
            setNotice({ error: true, text: '操作未更新：' + (result.reason || '状态已变化') + '，请刷新后核对。' })
          } else {
            setNotice({ text: label + '已记录；请核对列表和真实宿主执行状态。' })
          }
          await refresh(scope, scope.offset)
          if (reads.current.detail === detailBeforeWrite && (selectedId || result.item?.id)) {
            const id = selectedId || result.item.id
            // A no-op can leave a draft on the same record; a changed version
            // or run will invalidate it in open() after the authoritative read.
            await open(id, scope, unchanged && detail?.id === id ? detail : null)
          }
        } catch (error) {
          if (active.current === scope && scope.live) setNotice({ error: true, text: error?.message || String(error) })
        } finally {
          lock.current = false
          // Same project may have changed its list filter while this action was pending.
          if (active.current?.live && active.current.engagement === eng) setBusy('')
        }
      }
      const refreshBoard = async (scope = active.current) => {
        const selected = selectedDetail.current
        const listReadback = refresh(scope, scope?.offset ?? 0)
        const detailReadback = selected && !lock.current && !masked ? open(selected.id, scope) : null
        await Promise.all([listReadback, detailReadback])
      }
      React.useEffect(() => {
        if (!eng) return undefined
        const scope = { live: true, engagement: eng, offset: 0 }
        active.current = scope
        setListing(null)
        setOffset(0)
        closeDetail()
        setNotice(null)
        return () => {
          scope.live = false
          if (active.current === scope) active.current = null
        }
      }, [eng, filter])
      React.useEffect(() => {
        // A refresh is not a change of project or list scope. Recheck the
        // selected attempt without clearing a draft for the same exact run.
        void refreshBoard()
      }, [eng, filter, props.refreshKey])

      const visible = listing?.engagement === eng ? listing : null
      // This term is local to the loaded page and must not affect masked rows or counts.
      const query = masked ? '' : search.trim().toLowerCase()
      const rows = query ? visible?.items.filter(item =>
        query.startsWith('#') ? String(item.id) === query.slice(1)
          : String(item.id) === query || [item.task_key, item.role].some(
            value => typeof value === 'string' && value.toLowerCase().includes(query))) : visible?.items
      const statusLabels = { queued: '待关联执行', running: '已登记执行·待核对', waiting: '等待资源／补充',
        ready: '可人工验收', blocked: '阻塞', failed: '失败待处理', interrupted: '已记中断',
        done: '人工验收完成', dropped: '已人工放弃' }
      const taskStatus = item => item.status === 'waiting' && item.assignment?.review_returned_at
        ? '待补充' : statusLabels[item.status] || item.status || '未知'
      const registryLabels = {
        'exact-run-end-observed': '已收到本次 run 的宿主结束事件，仍需结算',
        'session-active-observed': '读取时宿主观测到同 ID 会话在运行；未证实是本次 run',
        'not-in-active-snapshot': '当前完整快照未列出该会话；不能据此认定结束',
        unknown: '宿主注册表不可完整读取，运行状态未知',
      }
      const record = detail
      const current = record?.id && visible?.items?.find(item => item.id === record.id)
      const newerTask = Boolean(current && current.revision > record.revision)
      const assignment = record?.assignment
      const activity = record?.registry_activity
      const nextStep = record?.status === 'running'
        ? (assignment?.host_end_at ? '核对实际产物，再记录本次结算。' : '先打开来源会话核对这次运行；会话状态不能代替结算。')
        : record?.status === 'ready' ? '核对成果，然后确认完成或要求补充。'
        : record?.status === 'waiting' && assignment?.review_returned_at ? '按历史中的补充要求处理，已有新执行时再关联。'
        : null
      const canReassign = record && !newerTask && ['queued', 'waiting', 'blocked', 'failed', 'interrupted'].includes(record.status)
      const canSettle = !newerTask && record?.status === 'running' && assignment
      const settleAllowed = Boolean(canSettle && summary.trim() && (assignment.host_end_at || hostChecked))
      const select = (id) => { if (!masked) void open(id) }

      return h('section', { className: 'rt-card', 'aria-label': '持久任务台账' },
        h('h4', null, '持久任务' + (visible ? ' · ' + visible.total : '')),
        h('p', { className: 'rt-note' }, '任务登记与真实派发是两件事。这里记录人工绑定、执行历史和待确认事项；不会自动启动子智能体或重试。'),
        !eng ? h('p', { className: 'rt-note' }, '选择靶标后查看独立任务台账。') : null,
        eng ? h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
          h('select', { className: 'rt-input', 'aria-label': '筛选任务状态', value: filter,
            onChange: e => {
              if (filter === e.target.value) return
              reads.current.list++
              setListRead('loading'); setFilter(e.target.value); setOffset(0); setListing(null); closeDetail()
            } },
          [['', '全部状态'], ...Object.entries(statusLabels)].map(([value, label]) =>
            h('option', { key: value, value }, label))),
          h('button', { className: 'rt-btn', type: 'button', onClick: () => refreshBoard(), 'aria-label': '刷新持久任务' }, '刷新任务')) : null,
        eng && !masked ? h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 } },
          h('input', { className: 'rt-input', type: 'search', 'aria-label': '搜索本页任务',
            placeholder: '本页任务键、角色或编号', value: search, onChange: e => setSearch(e.target.value) }),
          query ? h('button', { className: 'rt-btn', type: 'button', onClick: () => setSearch('') }, '清除搜索') : null) : null,
        notice && !masked ? h('p', { className: notice.error ? 'rt-err' : 'rt-note', role: notice.error ? 'alert' : 'status' }, notice.text) : null,
        masked ? h('p', { className: 'rt-note' }, '隐私显示已开启，任务内容、来源会话和编辑操作暂时隐藏。') : null,
        eng && listRead !== 'ready' ? h('p', { className: listRead === 'failed' ? 'rt-err' : 'rt-note',
          role: listRead === 'failed' ? 'alert' : 'status' }, listRead === 'failed'
          ? (visible ? '任务台账读取失败；下方为上次成功读取的结果。' : '任务台账读取失败，可刷新重试。')
          : (visible ? '正在读取任务台账；下方为上次成功读取的结果。' : '正在读取任务台账…')) : null,
        visible?.items.length ? h('p', { className: 'rt-note', 'aria-live': 'polite' },
          '第 ' + (offset + 1) + '–' + (offset + visible.items.length) + ' 条 / 共 ' + visible.total + ' 条'
          + (query ? ' · 本页匹配 ' + rows.length + ' 条' : '')) : null,
        visible && visible.items.length === 0 ? h('p', { className: 'rt-note' },
          offset ? '这一页没有记录，可返回上一页。' : filter ? '当前状态下没有登记的持久任务。' : '当前靶标还没有登记持久任务。') : null,
        query && visible?.items.length && !rows.length ? h('p', { className: 'rt-note' },
          '本页没有匹配项。可清除搜索或换页，其他页没有加入搜索。') : null,
        rows?.map(item => h('article', { key: item.id, className: 'rt-card', style: { marginTop: 8, overflowWrap: 'anywhere' } },
          h('strong', null, '#' + item.id + ' · ' + taskStatus(item) + ' · 第 ' + item.attempt + ' 次'),
          !masked ? h('div', null, item.task_key + ' · ' + item.role) : null,
          !masked ? h('div', { className: 'rt-note' }, item.objective) : null,
          item.status === 'running' ? h('div', { className: 'rt-note' },
            registryLabels[item.registry_activity?.state] || '已登记执行，宿主情况待核对') : null,
          !masked ? h('button', { className: 'rt-btn', type: 'button',
            'aria-label': '查看持久任务 #' + item.id, onClick: () => select(item.id) }, '查看历史与操作') : null)),
        visible?.hasMore || (visible && offset > 0) ? h('div', { style: { display: 'flex', gap: 8, marginTop: 8 } },
          h('button', { className: 'rt-btn', disabled: offset === 0, onClick: () => refresh(active.current, Math.max(0, offset - 30)) }, '上一页'),
          h('button', { className: 'rt-btn', disabled: !visible.hasMore, onClick: () => refresh(active.current, offset + 30) }, '下一页')) : null,
        eng && !masked ? h('details', { style: { marginTop: 10 } },
          h('summary', null, '登记新任务（仅入库，不启动）'),
          h('div', { style: { display: 'grid', gap: 6, marginTop: 6 } },
            h('input', { className: 'rt-input', placeholder: '稳定任务键', 'aria-label': '新任务键', value: key, onChange: e => setKey(e.target.value) }),
            h('input', { className: 'rt-input', placeholder: '角色，例如 review', 'aria-label': '新任务角色', value: role, onChange: e => setRole(e.target.value) }),
            h('textarea', { className: 'rt-input', placeholder: '任务目标（不写秘密）', 'aria-label': '新任务目标', value: objective, onChange: e => setObjective(e.target.value) }),
            h('button', { className: 'rt-btn', disabled: Boolean(busy) || !key.trim() || !role.trim() || !objective.trim(),
              onClick: () => mutate({ op: 'workItemCreate', task_key: key, role, objective }, '登记', null) }, '登记任务'))) : null,
        detailRead && !masked ? h('div', { className: 'rt-note' },
          detailRead.phase === 'failed'
            ? h('p', { role: 'alert' }, '任务 #' + detailRead.id + ' 的详情读取失败。',
              detailRead.retained ? ' 草稿暂留；只在读回同一版本和运行后恢复。' : null)
            : h('p', { role: 'status' }, '正在读取任务 #' + detailRead.id + ' 的详情…'),
          detailRead.phase === 'failed' ? h('button', { className: 'rt-btn', type: 'button',
            onClick: () => open(detailRead.id) }, '重试读取详情') : null,
          h('button', { className: 'rt-btn', type: 'button', onClick: closeDetail }, '取消查看')) : null,
        record && !masked ? h('div', { className: 'rt-card', style: { marginTop: 10, overflowWrap: 'anywhere' } },
          h('h4', null, '任务 #' + record.id + ' · ' + taskStatus(record)),
          h('div', null, record.task_key + ' / ' + record.role + ' · ' + record.objective),
          record.last_outcome ? h('p', { className: 'rt-note' }, '最近记录：' + record.last_outcome) : null,
          assignment ? h('div', { className: 'rt-note' },
            '最新绑定：' + assignment.session_id + ' / ' + assignment.run_id + ' · 第 ' + assignment.attempt + ' 次',
            assignment.host_end_at ? ' · 宿主结束事件：' + assignment.host_stop_reason : ' · 尚无精确运行结束事件') : null,
          newerTask ? h('p', { className: 'rt-note', role: 'status' },
            '任务列表已读到更新版本；此处仍是原详情，未套用其他运行的观测。重新读取后再操作。') : null,
          record.status === 'running' ? h('div', { className: 'rt-note' },
            registryLabels[activity?.state] || '仅有持久登记，运行状态未核实',
            workEvidenceTime('状态核对时间', activity?.checked_at),
            activity?.state === 'session-active-observed' && activity.parent_session
              ? h('div', null, '宿主观测到的归属会话：' + activity.parent_session) : null) : null,
          nextStep && !newerTask ? h('p', { className: 'rt-note' }, '下一步：' + nextStep) : null,
          h('h4', null, '历史 · ' + (record.history?.length || 0) + ' 次（最近至多 100 条）'),
          record.history?.length ? record.history.map(at => h('div', { key: at.id, className: 'rt-kv' },
            h('b', null, '第 ' + at.attempt + ' 次 · ' + at.status),
            h('div', null, at.session_id + ' / ' + at.run_id,
              h(WorkAttemptEvidence, { attempt: at, onOpenSession: props.onOpenSession }),
              at.summary ? h('div', null, at.summary) : null,
              at.review_feedback ? h('div', null, '人工要求补充：' + at.review_feedback) : null)))
            : h('p', { className: 'rt-note' }, '尚未绑定任何运行。'),
          canSettle ? h('div', { style: { display: 'grid', gap: 6, marginTop: 10 } },
            h('h4', null, '人工结算当前 run'),
            h('select', { className: 'rt-input', 'aria-label': '结算结果', value: outcome, onChange: e => setOutcome(e.target.value) },
              ['ready', 'waiting', 'blocked', 'failed', 'interrupted'].map(v => h('option', { key: v, value: v }, statusLabels[v]))),
            h('textarea', { className: 'rt-input', 'aria-label': '结算依据', placeholder: '请写入实际核验结果（避免秘密）', value: summary, onChange: e => setSummary(e.target.value) }),
            !assignment.host_end_at ? h('label', null,
              h('input', { type: 'checkbox', checked: hostChecked, onChange: e => setHostChecked(e.target.checked) }),
              ' 我已在宿主外部核对当前 run；理解仅凭任务记录/会话快照不能判断已结束') : null,
            h('button', { className: 'rt-btn', disabled: Boolean(busy) || !settleAllowed,
              onClick: () => mutate({ op: 'workItemReport', task_id: record.id,
                session_id: assignment.session_id, run_id: assignment.run_id, status: outcome, summary, host_checked: !assignment.host_end_at && hostChecked }, '结算', record.id) }, '记录结算')) : null,
          canReassign ? h('div', { style: { display: 'grid', gap: 6, marginTop: 10 } },
            h('h4', null, '关联已有执行 / 重试记录'),
            h('p', { className: 'rt-note' }, '先在 Harness 中实际派发，再填写真实 session_id 和 run_id；本操作不会启动或重启智能体。'),
            h('input', { className: 'rt-input', 'aria-label': '宿主会话 ID', placeholder: '已存在的 session_id', value: session, onChange: e => setSession(e.target.value) }),
            h('input', { className: 'rt-input', 'aria-label': '宿主运行 ID', placeholder: '已存在的 run_id', value: run, onChange: e => setRun(e.target.value) }),
            h('button', { className: 'rt-btn', disabled: Boolean(busy) || !session.trim() || !run.trim(),
              onClick: () => mutate({ op: 'workItemAssign', task_id: record.id, session_id: session, run_id: run }, '绑定', record.id) }, '记录已有执行')) : null,
          !newerTask && (record.status === 'ready' || canReassign) ? h('div', { style: { display: 'grid', gap: 6, marginTop: 10 } },
            h('h4', null, record.status === 'ready' ? '验收结果' : '人工收尾'),
            h('input', { className: 'rt-input', 'aria-label': '收尾依据', placeholder: '写明验收结论、需补充的内容或放弃原因', value: reason, onChange: e => setReason(e.target.value) }),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
              record.status === 'ready' ? h('button', { className: 'rt-btn rt-btn-primary', disabled: Boolean(busy) || !reason.trim(),
                onClick: () => mutate({ op: 'workItemClose', task_id: record.id, expected_revision: record.revision, outcome: 'done', reason }, '确认完成', record.id) }, '确认完成') : null,
              record.status === 'ready' ? h('button', { className: 'rt-btn', disabled: Boolean(busy) || !reason.trim(),
                onClick: () => mutate({ op: 'workItemRequestChanges', task_id: record.id, expected_revision: record.revision, reason }, '要求补充', record.id) }, '要求补充') : null,
              h('button', { className: 'rt-btn', disabled: Boolean(busy) || !reason.trim(),
                onClick: () => mutate({ op: 'workItemClose', task_id: record.id, expected_revision: record.revision, outcome: 'dropped', reason }, '放弃', record.id) }, '放弃任务'))) : null,
          h('button', { className: 'rt-btn', disabled: Boolean(busy),
            onClick: () => open(record.id) }, '重新读取详情'),
          h('button', { className: 'rt-btn', onClick: closeDetail }, '关闭详情')) : null)
    }

    function WorkAttemptEvidence({ attempt, onOpenSession }) {
      const [error, setError] = React.useState('')
      const sessionId = typeof attempt.session_id === 'string' && attempt.session_id.trim() ? attempt.session_id : null
      const open = () => {
        let result
        try { result = onOpenSession(sessionId) } catch { /* No fallback to a different session. */ }
        if (result !== 'opened') setError(result === 'archived'
          ? '来源会话或其所属会话已归档。' : '当前宿主无法打开此来源会话。')
      }
      return h('div', null,
        workEvidenceTime('登记执行', attempt.started_at),
        attempt.host_end_at
          ? h('div', { className: 'rt-note' }, '已观测精确结束事件 · ' + (attempt.host_stop_reason || '原因未知'),
            workEvidenceTime('宿主观测结束', attempt.host_end_at))
          : h('div', { className: 'rt-note' }, '未观测到精确结束事件'),
        workEvidenceTime('记录结算', attempt.finished_at),
        sessionId && typeof onOpenSession === 'function' ? h('button', {
          type: 'button', className: 'rt-btn',
          'aria-label': '查看第 ' + attempt.attempt + ' 次尝试的来源会话',
          title: '只打开保存的会话，不定位单次运行，也不记录核验或结算。',
          onClick: open,
        }, '查看来源会话') : null,
        error ? h('p', { className: 'rt-err', role: 'alert' }, error) : null)
    }

    function workEvidenceTime(label, value) {
      const date = typeof value === 'string' && value ? new Date(value) : null
      return date && Number.isFinite(date.getTime())
        ? h('div', { className: 'rt-note' }, label + '：', h('time', { dateTime: date.toISOString() }, date.toLocaleString()))
        : null
    }

    function AgentReviewSection(props) {
      const eng = props.engagement
      const { refreshKey } = props
      const reports = React.useRef(null)
      const tasks = React.useRef(null)
      return h('section', { className: 'rt-card rt-review-board', 'aria-label': '人工核对与回报' },
        h('header', { className: 'rt-reading-header' },
          h('h3', { className: 'rt-reading-title', tabIndex: -1, ref: props.onPageReady }, '人工核对与回报'),
          eng ? h('div', { className: 'rt-reading-actions' },
            h('button', { type: 'button', className: 'rt-btn', onClick: () => reports.current?.focus() }, '查看待阅回报'),
            h('button', { type: 'button', className: 'rt-btn', onClick: () => tasks.current?.focus() }, '查看持久任务')) : null),
        h('div', { className: 'rt-review-grid' },
          h(AgentReports, { key: 'agent-reports:' + (eng || ''), engagement: eng, onReceipt: props.onReportReceipt,
            onSectionReady: (node) => { reports.current = node; props.onReportSectionReady?.(node) },
            onOpenReportSession: props.onOpenReportSession, maskReportOrigin: props.maskReportOrigin }),
          h('div', { role: 'region', 'aria-label': '持久任务', tabIndex: -1, ref: tasks },
            h(WorkItemsPanel, { key: 'agent-work:' + (eng || ''), engagement: eng, refreshKey,
              onOpenSession: props.onOpenReportSession, maskReportOrigin: props.maskReportOrigin }))))
    }

    /**
     * 智能体页签：并发名额（最多 3 个）+ 六个执行角色 + 指挥与它们的提示词。
     * 主会话派活前先看这里的名额，用户也能一眼看到"现在还能拉起几个智能体"。
     */
    function AgentsTab(props) {
      const eng = props.engagement
      const refreshKey = props.refreshKey || 0
      const [roles, setRoles] = React.useState(null)
      const [err, setErr] = React.useState(null)
      const [concurrency, setConcurrency] = React.useState(null)
      const [busy, setBusy] = React.useState(false)

      const statusRefresh = React.useRef(null)
      const loadRoles = () => {
        setBusy(true)
        api({ op: eng ? 'prompts' : 'bootstrap', engagement: eng || undefined }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setErr((r && r.error) || '读取失败'); return }
          setErr(null)
          if (r.roles) setRoles(r.roles)
        }, (e) => { setBusy(false); setErr(String((e && e.message) || e)) })
      }
      const load = () => {
        loadRoles()
        statusRefresh.current?.()
      }
      React.useEffect(loadRoles, [eng, refreshKey])
      React.useEffect(() => {
        let alive = true
        let inflight = false
        const tick = () => {
          if (!alive || inflight) return
          inflight = true
          api({ op: 'agentsStatus' }).then((r) => {
            if (alive) setConcurrency(r || { ok: false, error: '没有收到智能体状态' })
          }, (e) => {
            if (alive) setConcurrency({ ok: false, error: String((e && e.message) || e) })
          }).finally(() => { inflight = false })
        }
        statusRefresh.current = tick
        tick()
        const timer = setInterval(tick, 5000)
        return () => {
          alive = false
          clearInterval(timer)
          if (statusRefresh.current === tick) statusRefresh.current = null
        }
      }, [eng, refreshKey])

      const used = concurrency && typeof concurrency.used === 'number' ? concurrency.used : null
      const max = concurrency && concurrency.max ? concurrency.max : 3
      const verified = concurrency && concurrency.available === true
      const perRoot = concurrency && Array.isArray(concurrency.per_root) ? concurrency.per_root : []
      const totalRoots = perRoot.length
      const extra = perRoot.reduce((sum, row) => sum + (row.reserved_unobserved || 0), 0)
      const pendingLabel = extra ? ' + 预留 ' + extra : ''
      const occupancy = !verified
        ? (concurrency && concurrency.used_is_lower_bound && used !== null
          ? '至少在跑 ' + used + ' / 剩余未知' : '占用未知')
        : totalRoots === 1
          ? '在跑 ' + used + pendingLabel + ' / 剩余 ' + concurrency.free
          : '在跑 ' + used + pendingLabel + '（跨 ' + totalRoots + ' 个会话，剩余名额按会话计算）'
      return h('div', { className: 'rt-main' },
        h('div', { className: 'rt-toolbar' },
          h('span', { style: { fontWeight: 600 } }, '作战智能体'),
          h('span', { className: 'rt-tag rt-tag-passive' }, '单会话上限 ' + max),
          h('span', { className: 'rt-tag' + (verified && totalRoots === 1 ? ' rt-tag-live' : ' rt-tag-warn') }, occupancy),
          h('div', { className: 'rt-spacer' }),
          h('button', { className: 'rt-btn', disabled: busy, onClick: load }, busy ? '读取中…' : '刷新')),
        h('div', { className: 'rt-pane' },
          err ? h('div', { className: 'rt-err' }, err) : null,
          concurrency && concurrency.ok === false ? h('div', { className: 'rt-err' }, concurrency.error || '智能体状态读取失败') : null,
          h(AgentReviewSection, { engagement: eng, refreshKey, onReportReceipt: props.onReportReceipt,
            onPageReady: props.onPageReady, onReportSectionReady: props.onReportSectionReady,
            onOpenReportSession: props.onOpenReportSession, maskReportOrigin: props.maskReportOrigin }),
          h('div', { className: 'rt-card' },
            h('h4', null, '并发规则（硬约束）'),
            h('div', { style: { fontSize: 12, lineHeight: 1.7 } },
              '· 每个主会话的执行智能体上限为 ' + max + '；不同主会话分别统计，不能把总占用当成单会话名额。',
              h('br'),
              '· **默认一个一个派、按顺序推进**；只有确实互不依赖的活才并行。',
              h('br'),
              '· 每个会话有**自己的靶标绑定**：多会话并行不会把报告写串（子智能体继承父会话的靶标）。')),
          h('div', { className: 'rt-card' },
            h('h4', null, '六个执行角色 + 指挥'),
            h('div', { style: { fontSize: 12, lineHeight: 1.8 } },
              '① 信息收集 `recon` —— 只收集资产，把单位资产收集完整（含边缘与未备案资产）', h('br'),
              '② 资产梳理 `assess` —— 一条一条过，评易打性并全部落库', h('br'),
              '③ 漏洞发现 `vuln-scan` —— 先查库去重 → Nday/1day 优先 → 接口未授权探测', h('br'),
              '④ 漏洞利用 `exploit` —— 先拿服务器权限（冰蝎/哥斯拉马）+ 建 suo5 隧道，再打其它得分项', h('br'),
              '⑤ 内网渗透 `internal` —— 走隧道，依次拉起 ①②③④ 做内网', h('br'),
              '⑥ 反取证/反溯源 `forensics` —— 主会话直接以 `redteamRole: forensics` 委派；先预览，再按确认范围执行并核验逐项回执', h('br'),
              '指挥 `plan` —— 只做计划、派活、汇总、汇报，不动手')),
          h(ConcurrencyCard, { concurrency, onSaved: load }),
          perRoot.length
            ? h('div', { className: 'rt-card' },
                h('h4', null, '各主会话状态 · ' + perRoot.length),
                perRoot.map((entry, index) => {
                  const delegations = Array.isArray(entry.delegations) ? entry.delegations : []
                  const handoffs = Array.isArray(entry.handoffs) ? entry.handoffs : []
                  const taskLines = [
                    ...delegations.map(row => ({
                      key: row.key, label: row.state === 'reserved' ? '已预留 · 未派发' : '已关联运行 · 状态待核对',
                    })),
                    ...handoffs.map(row => ({
                      key: row.key,
                      label: row.stopReason === 'completed' && row.finalMessage === 'present'
                        ? '已结束 · 待核验' : '已结束 · 需关注',
                      detail: '终止原因：' + row.stopReason + ' · 最终回复：' + (
                        row.finalMessage === 'present' ? '已观测' : row.finalMessage === 'empty' ? '空' : '未观测'),
                    })),
                  ]
                  // Keep active delegations visible even when historical handoffs fill the list.
                  const visibleTaskLines = [
                    ...taskLines.slice(0, delegations.length),
                    ...taskLines.slice(delegations.length).slice(-Math.max(0, 12 - delegations.length)).reverse(),
                  ].slice(0, 12)
                  const confirmed = entry.available === true && typeof entry.free === 'number'
                  const count = typeof entry.used === 'number' ? entry.used : null
                  const pending = entry.reserved_unobserved ? ' + 预留 ' + entry.reserved_unobserved : ''
                  const status = confirmed
                    ? '在跑 ' + count + pending + ' / 剩余 ' + entry.free
                    : (count === null ? '运行状态未知' : '至少在跑 ' + count + ' / 剩余未知')
                  return h('div', { key: String(entry.owner || index), className: 'rt-kv' },
                    h('b', { className: 'rt-mono', title: String(entry.owner || '') }, String(entry.owner || '未知会话')),
                    h('span', null,
                      h('span', { className: 'rt-tag' + (confirmed ? ' rt-tag-live' : ' rt-tag-warn') }, status),
                      entry.error
                        ? h('div', { className: 'rt-err', style: { marginTop: 4 } }, String(entry.error))
                        : entry.unknown_children
                          ? h('div', { style: { fontSize: 11, marginTop: 4 } }, '状态不明的子智能体：' + entry.unknown_children)
                          : null,
                      taskLines.length ? h('div', { style: { marginTop: 6, fontSize: 11.5 } },
                        h('div', { style: { fontWeight: 600, marginBottom: 4 } },
                          '最近任务交接 · ' + taskLines.length + ' 条（只读）'),
                        visibleTaskLines.map((row, i) =>
                          h('div', { key: String(row.key) + '-' + i, style: { marginBottom: 4, overflowWrap: 'anywhere' } },
                            h('strong', null, String(row.key)), ' · ' + row.label,
                            row.detail ? h('div', { style: { opacity: 0.75 } }, row.detail) : null)),
                        taskLines.length > 12 ? h('div', null, '仅展示最近 12 条，其他记录可通过智能体状态工具查询。') : null)
                        : null,
                      entry.handoff_storage && entry.handoff_storage !== 'ready'
                        && entry.handoff_storage !== 'not-configured'
                        ? h('div', { className: 'rt-err', style: { marginTop: 4 } },
                            '交接记录存储：' + entry.handoff_storage) : null))
                }))
            : null,
          h('div', { className: 'rt-card' },
            h('h4', null, '角色提示词（按靶标存，可在这里编辑）'),
            h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 } },
              '「智能体提示词」已并入本页；下面是完整编辑器（改完点保存，只影响当前靶标）。'),
            h(PromptsTab, { engagement: eng, refreshKey: refreshKey }))))
    }

    function ConcurrencyCard(props) {
      const info = props.concurrency || {}
      const [draft, setDraft] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [msg, setMsg] = React.useState(null)
      React.useEffect(() => { if (info.max) setDraft(String(info.max)) }, [info.max])

      const limit = info.limit || 10
      const used = typeof info.used === 'number' ? info.used : null
      const remaining = info.available === true && typeof info.free === 'number' ? info.free : null
      const source = info.source === 'settings' ? '面板中设置'
        : info.source === 'env' ? '环境变量 REDTEAM_MAX_AGENTS' : '默认值'
      const n = Number(draft)
      const invalid = !Number.isFinite(n) || Math.floor(n) !== n || n < 1 || n > limit
      const save = () => {
        if (invalid) return
        setBusy(true); setMsg(null)
        api({ op: 'setAgentsMax', max: n }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '保存失败' }); return }
          setMsg({ ok: '已保存：并发上限 ' + r.max + '（立即生效，不用重启）' })
          if (props.onSaved) props.onSaved()
        }, (e) => { setBusy(false); setMsg({ err: String((e && e.message) || e) }) })
      }
      return h('div', { className: 'rt-card' },
        h('h4', null, '并发数量'),
        h('div', { style: { fontSize: 12, lineHeight: 1.8, marginBottom: 8 } },
          '每个主会话**最多几个执行智能体**。当前设置：**' + (info.max || '?') + '**'
          + (used === null ? '（运行状态未知）' : remaining === null
            ? '（已确认在跑 ' + used + '，剩余名额未知或按会话计算）'
            : '（在跑 ' + used + '，剩余 ' + remaining + '）')
          + '，来源：' + source + '。改完**立即生效**，不用重启。'),
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
          h('input', {
            className: 'rt-input', style: { width: 90 }, type: 'number', min: 1, max: limit,
            value: draft, onChange: (e) => setDraft(e.target.value),
          }),
          h('span', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)' } }, '范围 1 – ' + limit),
          h('button', { className: 'rt-btn rt-btn-primary', disabled: busy || invalid, onClick: save },
            busy ? '保存中…' : '保存'),
          msg && msg.err ? h('span', { style: { fontSize: 12, color: 'var(--rt-danger, #d33)' } }, msg.err) : null,
          msg && msg.ok ? h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, msg.ok) : null),
        h('div', { className: 'rt-note', style: { marginTop: 8 } },
          '⚠️ 调大不等于更快：**同一个模型 API Key 的并发/速率上限是共享的**，同时派太多会互相挤占，'
          + '表现为排队等待、超时、返回被截断甚至限流报错 —— 反而让测试结果不稳定（漏测、半途而废）。'
          + '建议从 2–3 开始，只有在确认 Key 的额度足够、任务之间确实互不依赖时才调大。'))
    }

    /**
     * 版本显示 + 自动更新按钮。
     *
     * 行为：挂载时静默查一次最新版本（npm registry），有新版本就把按钮点亮成
     * 「有新版本 vX」；点击弹出确认框（当前版本 / 最新版本 / 安装位置 / 阻塞项），
     * 确认后由 host 侧执行 安装 → 重启 dsh web（页面会断开，重启后刷新即可）。
     */
    function VersionBar(props) {
      const [info, setInfo] = React.useState(null)
      const [err, setErr] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [open, setOpen] = React.useState(false)
      const [msg, setMsg] = React.useState(null)
      const [countdown, setCountdown] = React.useState(0)

      const check = (silent) => {
        if (!silent) setBusy(true)
        api({ op: 'updateCheck' }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) {
            /* 开发态或查不到 registry：只显示当前版本，不报错打扰用户 */
            if (!silent) setErr((r && r.error) || '检查更新失败')
            api({ op: 'version' }).then((v) => { if (v && v.ok !== false) setInfo(v) }, () => {})
            return
          }
          setErr(null)
          setInfo(r)
        }, (e) => {
          setBusy(false)
          if (!silent) setErr(String((e && e.message) || e))
          api({ op: 'version' }).then((v) => { if (v && v.ok !== false) setInfo(v) }, () => {})
        })
      }
      React.useEffect(() => { check(true) }, [])

      const apply = () => {
        setBusy(true)
        setMsg(null)
        api({ op: 'updateApply', target: (info && info.latest) || undefined }).then((r) => {
          setBusy(false)
          if (!r || r.ok === false) { setMsg({ err: (r && r.error) || '更新失败' }); return }
          setMsg({ ok: '已安装 ' + (r.installed || '') + '，正在重启当前宿主…' })
          /* 重启会断开这个页面：倒计时提示用户稍后刷新 */
          setCountdown(6)
          const t = setInterval(() => {
            setCountdown((n) => {
              if (n <= 1) { clearInterval(t); window.location.reload(); return 0 }
              return n - 1
            })
          }, 1000)
        }, (e) => { setBusy(false); setMsg({ err: String((e && e.message) || e) }) })
      }

      const current = info && info.current ? info.current : (info && info.plugin ? info.plugin.version : null)
      const latest = info && info.latest ? info.latest : null
      const hasNew = !!(info && info.updateAvailable)
      const source = info && info.source
      const sourceLabel = (source && source.reference) || 'master'
      const sourceDifferent = !!(source && source.state === 'different')
      const privateBuild = /-wxcvm(?:[.+-]|$)/i.test(String(current || ''))
      const blockers = (info && info.blockers) || []
      const notes = (info && info.notes) || []
      const mode = info && info.install ? info.install.mode : null

      return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
        h('span', {
          className: 'rt-tag' + (hasNew ? ' rt-tag-warn' : ''),
          title: ('当前版本 ' + (current || '未知') + (latest ? '\n最新版本 ' + latest : '')
            + (mode === 'dev' ? '\n安装方式：开发态（源码软链）' : mode === 'package' ? '\n安装方式：包安装' : '')
            + (source && source.state === 'different' ? '\n已安装关键文件与 GitHub ' + sourceLabel + ' 不一致' : source && source.state === 'match' ? '\n已安装关键文件与 GitHub ' + sourceLabel + ' 一致' : '\n无法确认源码是否同步')
            + (info && info.check_error ? '\n版本 Tag 检查失败：' + info.check_error : '')),
        }, 'v' + (current || '?')),
        hasNew || sourceDifferent
          ? h('button', {
              className: 'rt-btn rt-btn-primary', disabled: busy,
              onClick: () => { setOpen(true); setMsg(null) },
              title: sourceDifferent ? '安装关键文件与 GitHub ' + sourceLabel + ' 不一致；查看安装位置与差异' : '发现新版本 ' + latest,
            }, busy ? '检查中…' : (sourceDifferent ? '关键文件与 ' + sourceLabel + ' 不一致' : '有新版本 v' + latest))
          : h('button', {
              className: 'rt-btn', disabled: busy, onClick: () => check(false),
              title: '重新检查 npm 上的最新版本',
            }, busy ? '检查中…' : '检查更新'),
        open
          ? h('div', { className: 'rt-modal', 'aria-hidden': 'true', onClick: () => setOpen(false) },
              h('div', { className: 'rt-modal-box', onClick: (e) => e.stopPropagation() },
                h('h4', { style: { marginTop: 0 } }, '更新 RedTeam 模式'),
                h('div', { className: 'rt-kv' }, h('b', null, '当前版本'), h('span', null, current || '未知')),
                h('div', { className: 'rt-kv' }, h('b', null, '最新版本 Tag'), h('span', null, latest || '未查到')),
                h('div', { className: 'rt-kv' }, h('b', null, '源码状态'), h('span', null,
                  !source ? '未检测' : source.state === 'match' ? '与 GitHub ' + sourceLabel + ' 的关键文件一致'
                    : source.state === 'different' ? '与 GitHub ' + sourceLabel + ' 的关键文件不同' : '无法确认')),
                source && source.installedAt
                  ? h('div', { className: 'rt-kv' }, h('b', null, '实际插件目录'), h('span', { className: 'rt-mono' }, source.installedAt))
                  : null,
                sourceDifferent
                  ? h('div', { className: 'rt-kb-sub' },
                      '内容不同：' + (source.different || []).join('、') + '。这里只对比关键文件与 GitHub ' + sourceLabel + '，不代表可以直接覆盖本地自定义内容。')
                  : null,
                source && source.state === 'unknown'
                  ? h('div', { className: 'rt-kb-sub' }, '源码校验不可用：' + (source.error || (source.unavailable || []).join('、') || '未知原因'))
                  : null,
                h('div', { className: 'rt-kv' }, h('b', null, '安装方式'),
                  h('span', null, mode === 'dev' ? '开发态（源码软链）' : mode === 'package' ? '包安装（' + ((info.install && info.install.packageManager) || 'npm') + '）' : '未知')),
                info && info.install && info.install.dir
                  ? h('div', { className: 'rt-kv' }, h('b', null, '安装位置'), h('span', { className: 'rt-mono' }, info.install.dir))
                  : null,
                blockers.length
                  ? h('div', { className: 'rt-hint' },
                      h('div', { style: { fontWeight: 600, marginBottom: 4 } }, '现在不能更新：'),
                      blockers.map((b, i) => h('div', { key: 'b' + i }, '· ' + b)))
                  : null,
                notes.length
                  ? h('div', { className: 'rt-foot', style: { padding: '4px 0' } }, notes.map((n, i) => h('div', { key: 'n' + i }, n)))
                  : null,
                h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', margin: '8px 0' } },
                  privateBuild
                    ? '当前为 wxcvm fork 构建。请先核对实际插件目录，再从你的仓库更新该安装副本并重启 DSH；此处不支持直接用上游 npm 包覆盖。'
                    : '更新过程：安装新版本 → 自动重启当前宿主。重启前会检查有没有智能体在跑。'),
                msg ? h('div', { className: msg.err ? 'rt-err' : 'rt-foot' }, msg.err || msg.ok) : null,
                countdown > 0
                  ? h('div', { className: 'rt-foot' }, '宿主正在重启，' + countdown + ' 秒后自动刷新页面…')
                  : null,
                h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 } },
                  h('button', { className: 'rt-btn', onClick: () => setOpen(false) }, '关闭'),
                  h('button', {
                    className: 'rt-btn rt-btn-primary',
                    disabled: busy || blockers.length > 0 || mode === 'dev' || privateBuild || !hasNew,
                    title: privateBuild ? '请更新实际安装的 fork 副本，不要用 npm 上游覆盖' : mode === 'dev' ? '开发态安装请用仓库流程升级' : blockers.length ? '先解决上面的阻塞项' : '安装并重启',
                    onClick: apply,
                  }, busy ? '更新中…' : privateBuild ? '请按仓库流程更新' : '一键更新并重启'))))
          : null)
    }

    /* ---------------------------------------------------------- ARTEX 本机工具联动（全局资源页） */
    // Shared by the visible review queue and the explicit agent handoff.
    // Asset and port matches are leads, not independent vulnerability verification.
    function formatArtexReviewAssets(finding, report, matches) {
      if (!matches || !Array.isArray(matches.review_links))
        return 'DSH 对应：尚未比对当前靶标'
      const linked = matches.review_links.find((item) => item.finding_id === finding.finding_id)
      if (!linked) return finding.asset_ids.length
        ? 'DSH 对应：当前核查条目的匹配结果暂缺' : 'DSH 对应：ARTEX 未关联资产'
      if (!linked.links.length) return 'DSH 对应：ARTEX 未关联资产'
      const sourceGroups = Array.isArray(report.match_asset_groups) ? report.match_asset_groups : report.asset_groups || []
      const sourceByID = new Map(sourceGroups.map((item) => [item.asset_id, item]))
      const matchByID = new Map((matches.items || []).map((item) => [item.source_asset_id, item]))
      const compact = (value, limit = 100) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, limit)
      const explain = { ip: 'IP 一致', domain: '域名/别名一致' }
      const candidateLabel = (candidate) => {
        const names = [candidate.primary_name, candidate.ip].filter(Boolean)
        const details = names.map((name) => compact(name)).filter(Boolean).join(' / ')
        const basis = String(candidate.matched_by || '').split('+').map((key) => explain[key] || key).filter(Boolean)
        if (candidate.port_match) basis.push('开放端口一致')
        return 'DSH #' + candidate.dsh_asset_id + (details ? ' ' + details : '')
          + (basis.length ? ' [' + basis.join('、') + ']' : '')
      }
      return 'DSH 对应：' + linked.links.map((link) => {
        const source = sourceByID.get(link.source_asset_id)
        const names = source ? [source.ip, source.domain].filter(Boolean).map((v) => compact(v, 128)) : []
        const label = 'ARTEX #' + link.source_asset_id
          + (names.length ? ' ' + names.join(' / ') : '')
          + (source && source.port ? ' · 端口 ' + source.port : '') + ' → '
        const match = matchByID.get(link.source_asset_id)
        const candidates = match && Array.isArray(match.candidates) ? match.candidates : []
        const details = candidates.slice(0, 5).map(candidateLabel)
        if (!details.length && link.status === 'matched' && link.dsh_asset_id !== null)
          details.push('DSH #' + link.dsh_asset_id)
        const omitted = candidates.length > 5 ? '；另有 ' + (candidates.length - 5) + ' 个候选未列出' : ''
        const truncated = match && match.candidates_truncated ? '；匹配候选有截断' : ''
        const suffix = details.length ? '：' + details.join('、') + omitted + truncated : ''
        if (link.status === 'matched') return label + '单一资产候选（漏洞待核实）' + suffix
        if (link.status === 'ambiguous') return label + '多个资产候选（需判别）' + suffix
        if (link.status === 'host_only') return label + '仅主机候选（服务未确认）' + suffix
        if (link.status === 'unavailable') return label + '来源缺少主机标识'
        if (link.status === 'not_compared') return label + '本次未比对'
        if (link.status === 'unmatched') return label + '本地未发现'
        return label + '匹配状态未知'
      }).join('；')
    }

    function artexEvidenceChanged(finding, saved) {
      return Boolean(saved && saved.evidence_version !== null && saved.evidence_version !== undefined
        && finding.evidence_version !== null && finding.evidence_version !== undefined
        && saved.evidence_version !== finding.evidence_version)
    }

    function summarizeArtexReviewProgress(queue, progress) {
      const saved = new Map((progress && Array.isArray(progress.items) ? progress.items : [])
        .map((item) => [item.source_finding_id, item]))
      const summary = { total: queue.length, recorded: 0, reviewed: 0, needs_evidence: 0, changed: 0 }
      for (const finding of queue) {
        const item = saved.get(finding.finding_id)
        if (!item) continue
        summary.recorded++
        if (item.status === 'reviewed') summary.reviewed++
        if (item.status === 'needs_evidence') summary.needs_evidence++
        if (artexEvidenceChanged(finding, item)) summary.changed++
      }
      return summary
    }

    function ArtexIntelPairingStatus({ config, loading, failed, checking, pairing }) {
      const configured = config?.configured === true
      const status = loading ? '读取中…'
        : configured ? '公司 #' + config.companyId + ' · 本机配置已记录'
        : config?.configured === false ? '未配置独立情报令牌或公司 ID；不影响本机服务检测。'
        : failed ? '配置读取失败，无法确认是否已配对' : '尚未读取配对配置'
      return h('div', { 'aria-live': 'polite' },
        h('div', { className: 'rt-kv' }, h('b', null, 'ARTEX 接收公司'), h('span', null, status)),
        !loading && config?.configured === false
          ? h('p', { className: 'rt-foot' }, '只在情报交接或读取配对公司数据时需要配置。') : null,
        !loading && configured && !pairing ? h('p', { className: 'rt-foot' },
          checking ? '正在核对两端配对…' : '尚未检测两端配对；保存的配置不代表对端已确认。') : null)
    }

    function ArtexIntelPanel(props) {
      const eng = props.engagement
      const [target, setTarget] = React.useState(props.target || '')
      const [config, setConfig] = React.useState(null)
      const [masked, setMasked] = React.useState(null)
      const [configError, setConfigError] = React.useState('')
      const [loading, setLoading] = React.useState(false)
      const [inventory, setInventory] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [consent, setConsent] = React.useState(false)
      const [result, setResult] = React.useState(null)
      const [syncBusy, setSyncBusy] = React.useState(false)
      const [pairing, setPairing] = React.useState(null)
      const [pairBusy, setPairBusy] = React.useState(false)
      const [pairCompany, setPairCompany] = React.useState('')
      const [pairToken, setPairToken] = React.useState('')
      const [pairSaving, setPairSaving] = React.useState(false)
      const savePair = async (clear = false) => {
        if (pairSaving || pairBusy || syncBusy || loading) return
        setPairSaving(true); setPairing(null); setConsent(false); setConfigError('')
        try {
          const r = await api({ op: 'scopedIntelPairingSave', ...(clear ? { clear: true } : { companyId: pairCompany, token: pairToken }) })
          if (!r || r.ok !== true) throw Error(r?.error || '配对配置保存失败')
          setConfig(r); setPairToken(''); setPairCompany(r.companyId ? String(r.companyId) : '')
          props.onPairingChange?.()
          if (!clear) {
            setPairing(await api({ op: 'scopedIntelPairingProbe' }) || { error: '无配对回执' })
          }
        } catch (e) { setConfigError(String(e?.message || e)) }
        finally { setPairSaving(false) }
      }
      const checkPairing = async () => {
        if (pairBusy || !config?.configured) return
        setPairBusy(true); setPairing(null)
        try { setPairing(await api({ op: 'scopedIntelPairingProbe' }) || { error: '无配对回执' }) }
        catch (e) { setPairing({ error: String(e?.message || e) }) }
        finally { setPairBusy(false) }
      }
      const reload = () => {
        props.onPairingChange?.()
        setLoading(true); setConfig(null); setMasked(null); setConsent(false); setConfigError(''); setPairing(null)
        Promise.all([api({ op: 'scopedIntelSyncConfig' }), api({ op: 'intelSourcesGet' })]).then(([c, p]) => {
          if (!c || c.ok !== true || !p || p.ok !== true) throw Error(c?.error || p?.error || '无法读取联动配置')
          setConfig(c); setMasked(!!p.maskAssets)
          setPairCompany(prev => prev || (c.companyId ? String(c.companyId) : ''))
        }).catch(e => setConfigError(String(e?.message || e))).finally(() => setLoading(false))
      }
      React.useEffect(reload, [props.refreshKey])
      const preview = () => {
        if (!eng || !target.trim() || busy || syncBusy) return
        setBusy(true); setInventory(null); setConsent(false); setResult(null)
        api({ op: 'scopedIntelInventory', engagement: eng, target: target.trim() }).then(r => {
          setInventory(r || { ok: false, error: '未收到清单' })
        }, e => setInventory({ ok: false, error: String(e?.message || e) })).finally(() => setBusy(false))
      }
      const ready = !!(eng && inventory?.ok && inventory.engagement === eng &&
        config?.configured && masked === false && !loading && !busy && !pairSaving &&
        (inventory.names.length || inventory.ips.length))
      const sync = async () => {
        if (!ready || !consent || syncBusy) return
        setSyncBusy(true); setConsent(false); setResult(null)
        try {
          const r = await api({ op: 'scopedIntelSync', engagement: eng, target: inventory.target,
            companyId: config.companyId, confirm: true })
          setResult(r || { ok: false, error: '无法确认同步结果' })
        } catch (e) { setResult({ ok: false, error: String(e?.message || e) }) }
        finally { setSyncBusy(false) }
      }
      return h('div', { className: 'rt-card' },
        h('h4', null, 'ARTEX 本机情报同步'),
        h('p', { className: 'rt-foot' }, '将当前项目已保存的授权历史情报传到 ARTEX 公司；不启动扫描，不将历史端口当作实时资产。'),
        h('div', { className: 'rt-kv' }, h('b', null, '当前 Purge 项目'), h('span', null, eng || '尚未选择项目')),
        h(ArtexIntelPairingStatus, { config, loading, failed: !!configError, checking: pairBusy || pairSaving, pairing }),
        h('button', { type: 'button', className: 'rt-btn', disabled: loading || syncBusy || pairBusy || pairSaving, onClick: reload }, '刷新联动配置'),
        h('button', { type: 'button', className: 'rt-btn', disabled: loading || syncBusy || pairBusy || pairSaving || !config?.configured, onClick: checkPairing }, pairBusy ? '检测中…' : '检测真实配对'),
        pairing ? h('p', { className: pairing.ok ? 'rt-foot' : 'rt-err', role: 'status' }, pairing.ok
          ? '两端配对已确认 · 公司 #' + pairing.companyId + ' · ' + pairing.scopeCount + ' 条范围规则（尚未验证本次清单）'
          : pairing.error || '配对未确认') : null,
        configError ? h('p', { className: 'rt-err', role: 'alert' }, configError) : null,
        h('details', { open: !config?.configured || undefined },
          h('summary', null, '配对配置 · ' + (loading ? '读取中'
            : config?.source === 'environment' ? '宿主环境变量'
            : config?.source === 'saved' ? '本机已保存'
            : config?.configured === false ? '未配置' : '状态未知')),
          h('p', { className: 'rt-foot' }, '从 ARTEX 管理端获取独立情报令牌和公司 ID。在这里保存并检测，无需重启 Purge。令牌不会回显。'),
          config?.source === 'environment' ? h('p', { className: 'rt-foot' }, '宿主环境变量优先；请在宿主修改现有配对。') :
            h('div', null,
              h('label', { style: { display: 'block' } }, 'ARTEX 公司 ID',
                h('input', { className: 'rt-input', type: 'text', inputMode: 'numeric', value: pairCompany, disabled: pairSaving || syncBusy || pairBusy,
                  onChange: e => setPairCompany(e.target.value), placeholder: '例如 12' })),
              h('label', { style: { display: 'block', marginTop: 8 } }, '独立情报令牌',
                h('input', { className: 'rt-input', type: 'password', autoComplete: 'off', value: pairToken, disabled: pairSaving || syncBusy || pairBusy,
                  onChange: e => setPairToken(e.target.value), placeholder: '至少 32 字符，不会回显' })),
              h('p', { className: 'rt-foot' }, config?.encrypted ? '已使用 Purge 密钥库加密保存。' : '本机私有配置文件保存；如已设置 Purge 密钥库，则自动加密。'),
              h('button', { type: 'button', className: 'rt-btn rt-btn-primary', disabled: loading || pairSaving || syncBusy || pairBusy || !pairCompany.trim() || !pairToken.trim(),
                onClick: () => savePair() }, pairSaving ? '保存 / 检测中…' : '保存并检测配对'),
              config?.source === 'saved' ? h('button', { type: 'button', className: 'rt-btn', disabled: loading || pairSaving || syncBusy || pairBusy,
                onClick: () => savePair(true) }, '解除本机配对') : null),
          h('p', { className: 'rt-foot' }, '旧版 ARTEX 可在服务端设置 ARTEX_PURGE_INTEL_TOKEN / ARTEX_PURGE_INTEL_COMPANY_ID；两端需一致。')),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 } },
          h('input', { className: 'rt-input', value: target, disabled: busy || syncBusy, placeholder: '已登记域名或通配根域',
            onChange: e => { setTarget(e.target.value); setInventory(null); setConsent(false); setResult(null) } }),
          h('button', { type: 'button', className: 'rt-btn', disabled: !eng || !target.trim() || busy || syncBusy,
            onClick: preview }, busy ? '读取中…' : '生成关联清单')),
        inventory ? inventory.ok ? h('div', { className: 'rt-foot', role: 'status' },
          '域名 ' + inventory.names.length + ' · IP ' + inventory.ips.length + ' · 关联 ' + inventory.edges.length
          + (inventory.truncated ? ' · 已截断' : ''),
          masked === false ? h('details', null, h('summary', null, '查看清单'),
            h('textarea', { className: 'rt-textarea', readOnly: true, value: JSON.stringify(inventory, null, 2),
              style: { width: '100%', minHeight: 140 } })) : null)
          : h('p', { className: 'rt-err', role: 'alert' }, inventory.error || '清单生成失败') : null,
        masked === true ? h('p', { className: 'rt-foot' }, '资产遮蔽开启时不提供直接同步。') : null,
        h('label', { style: { display: 'block', marginTop: 8 } },
          h('input', { type: 'checkbox', checked: consent, disabled: !ready || syncBusy,
            onChange: e => setConsent(e.target.checked) }), ' 确认发送当前项目授权清单至上述公司'),
        h('button', { type: 'button', className: 'rt-btn rt-btn-primary', disabled: !ready || !consent || syncBusy,
          onClick: sync }, syncBusy ? '同步中…' : '同步至 ARTEX'),
        result ? h('p', { className: result.ok ? 'rt-foot' : 'rt-err', role: 'status' },
          result.ok ? '已保存 ARTEX 历史快照 #' + result.snapshotId + ' · 公司 #' + result.companyId
            + ' · 域名 ' + result.names + ' · IP ' + result.ips : result.error || '同步未确认') : null)
    }

    function ArtexProjectOverview(props) {
      const [data, setData] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const [detail, setDetail] = React.useState(null)
      const [detailBusy, setDetailBusy] = React.useState(false)
      const [detailError, setDetailError] = React.useState('')
      const load = async () => {
        if (busy || detailBusy) return
        setBusy(true); setError(''); setData(null); setDetail(null); setDetailError('')
        try {
          const r = await api({ op: 'scopedIntelOverview' })
          if (!r?.ok) throw Error(r?.error || '读取 ARTEX 概览失败')
          setData(r)
        } catch (e) { setError(String(e?.message || e)) }
        finally { setBusy(false) }
      }
      const openDetail = async (kind, opts = {}) => {
        if (!data || busy || detailBusy) return
        setDetailBusy(true); setDetail(null); setDetailError('')
        try {
          const r = await api({ op: 'scopedIntelDetail', kind, companyId: data.companyId, ...opts })
          if (!r?.ok) throw Error(r?.error || '读取 ARTEX 详情失败')
          setDetail({kind, ...r})
        } catch (e) { setDetailError(String(e?.message || e)) }
        finally { setDetailBusy(false) }
      }
      const btn = (label, onClick) => h('button', { type:'button', className:'rt-btn', disabled:busy || detailBusy, onClick }, label)
      const labels = { names:'域名', ips:'IP', edges:'关联关系', port_observations:'历史端口观察', excluded_dns:'排除范围外 DNS', unknown_transport_ports:'未知传输协议端口', ports_without_observation_time:'缺少观察时间的端口', shared_addresses:'共享地址',
        names_with_multiple_sources:'多来源域名', names_without_dns:'未采集 DNS 的域名', names_with_dns_failures:'DNS 查询失败', names_without_retained_address:'无保留地址的域名', ips_without_domain_link:'无域名关联的 IP', ips_without_port_evidence:'无端口证据的 IP' }
      const taskStatus = t => t.queued ? '排队中' : t.paused ? '已暂停' : ({running:'运行中',done:'已完成',failed:'失败',timeout:'超时'}[t.status] || t.status)
      const detailView = detail?.kind === 'task' ? h('div',{className:'rt-card'},
        h('h4',null,detail.task.name || '任务 #'+detail.task.id),
        h('p',{className:'rt-foot'},'任务 #'+detail.task.id+' · '+taskStatus(detail.task)+(detail.task.shared?' · 多公司任务，仅显示基本状态及本公司统计':'')),
        [['创建时间',detail.task.createdAt],['首次运行',detail.task.startedAt],['完成时间',detail.task.completedAt],['公司关联资产',detail.task.assetCount],['可读取发现',detail.task.findingCount]].map(([label,value])=>
          h('div',{key:label,className:'rt-kv'},h('span',null,label),h('b',null,String(value || (value===0?0:'—'))))),
        btn('查看此任务发现',()=>openDetail('findings',{taskId:detail.task.id})),
        btn('刷新任务详情',()=>openDetail('task',{taskId:detail.task.id})),
        btn('关闭详情',()=>setDetail(null))) :
      detail?.kind === 'findings' ? h('div',{className:'rt-card'},
        h('h4',null,detail.taskId?'任务 #'+detail.taskId+' · 发现':'ARTEX 公司发现'),
        h('p',{className:'rt-foot'},'展示关联资产全部归属当前公司的发现；混合公司报告不在此处读取。'),
        detail.items.length?h('div',{style:{maxHeight:340,overflowY:'auto'}},detail.items.map(item=>
          h('div',{key:item.id,className:'rt-kv'},h('div',null,h('b',null,item.name || '发现 #'+item.id),h('div',{className:'rt-foot'},'#'+item.id+' · '+item.severity+' · '+item.status+' · '+item.createdAt)),
            btn(item.hasReport?'阅读报告':'查看发现',()=>openDetail('report',{findingId:item.id}))))):h('p',{className:'rt-foot'},'暂无可读取发现。'),
        btn('返回第一页',()=>openDetail('findings',detail.taskId?{taskId:detail.taskId}:{})),
        detail.nextBefore?btn('下一页',()=>openDetail('findings',{before:detail.nextBefore,...(detail.taskId?{taskId:detail.taskId}:{})})):null,
        btn('关闭详情',()=>setDetail(null))) :
      detail?.kind === 'report' ? h('div',{className:'rt-card'},
        h('h4',null,detail.finding.name || '发现 #'+detail.finding.id),
        h('p',{className:'rt-foot'},'#'+detail.finding.id+' · '+detail.finding.severity+' · '+detail.finding.status+' · '+detail.finding.createdAt),
        h('p',{className:'rt-foot'},'ARTEX 已保存的原始报告文本；不执行其中的内容，也不自动改变核查状态。'),
        detail.report?h('pre',{style:{whiteSpace:'pre-wrap',wordBreak:'break-word',maxHeight:480,overflowY:'auto',fontSize:12}},detail.report):h('p',{className:'rt-foot'},'此发现尚未生成报告。'),
        btn('返回公司发现',()=>openDetail('findings')),
        btn('关闭详情',()=>setDetail(null))) :
      detail?.kind === 'assets' ? h('div', { className:'rt-card' },
        h('h4', null, 'ARTEX 公司资产'),
        h('p', { className:'rt-foot' }, '按公司归属读取每页最多 50 条，不读取认证信息或请求参数。'),
        detail.items.length ? h('div', { style:{maxHeight:340, overflowY:'auto'} }, detail.items.map(a =>
          h('div', { key:a.id, className:'rt-kv' },
            h('div',null, h('b',null,a.domain || a.ip || a.appName || '资产 #'+a.id),
              h('div',{className:'rt-foot'},'#'+a.id+' · '+a.type+(a.serviceType?' · '+a.serviceType:'')+(a.port?' · 端口 '+a.port:''))),
            h('span',{className:'rt-foot'},a.lastSeen)))) : h('p',{className:'rt-foot'},'此页暂无资产。'),
        h('div',{style:{display:'flex',gap:8,flexWrap:'wrap',marginTop:8}},
          btn('返回第一页',()=>openDetail('assets')),
          detail.nextBefore ? btn('下一页',()=>openDetail('assets',{before:detail.nextBefore})) : null,
          btn('关闭详情',()=>setDetail(null)))) :
        detail?.kind === 'snapshot' ? h('div',{className:'rt-card'},
          h('h4',null,'历史快照 #'+detail.snapshotId+' · 分析'),
          h('p',{className:'rt-foot'},detail.analysis.target+' · 历史证据，不代表当前存活资产或已确认漏洞。'+(detail.analysis.truncated?' 原始数据已截断。':'')),
          h('div',{style:{display:'flex',flexWrap:'wrap',gap:8}},Object.entries(labels).filter(([k])=>typeof detail.analysis[k]==='number').map(([k,label])=>
            h('div',{key:k,className:'rt-kv',style:{flex:'1 1 140px'}},h('span',null,label),h('b',null,String(detail.analysis[k]))))),
          Object.entries(labels).filter(([k])=>Array.isArray(detail.analysis[k])&&detail.analysis[k].length).map(([k,label])=>
            h('details',{key:k},h('summary',null,label+'（'+detail.analysis[k].length+'）'),h('div',{style:{maxHeight:180,overflowY:'auto',wordBreak:'break-all'}},detail.analysis[k].map(value=>h('div',{key:value,className:'rt-foot'},value))))),
          btn('关闭详情',()=>setDetail(null))) : null
      return h('div', { className: 'rt-card' },
        h('h4', null, 'ARTEX 公司项目概览'),
        h('p', { className: 'rt-foot' }, '读取已配对公司的真实任务状态、资产归属数量、关联发现及历史情报快照；不会启动任务。'),
        h('button', { type: 'button', className: 'rt-btn rt-btn-primary', disabled: busy || detailBusy, onClick: load }, busy ? '读取中…' : '读取 / 刷新项目数据'),
        error ? h('p', { className: 'rt-err', role: 'alert' }, error) : null,
        data ? h('div', { role: 'status' },
          h('p', { className: 'rt-foot' }, '接收公司 #' + data.companyId + ' · 当前 Purge 项目：' + (props.engagement || '未选择')),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, margin: '8px 0' } },
            [['关联任务', data.taskCount], ['归属资产', data.assetCount], ['资产关联发现', data.linkedFindingCount], ['历史情报快照', data.snapshotCount]].map(([label,value]) =>
              h('div', { key: label, className: 'rt-card', style: { flex: '1 1 120px', margin: 0 } }, h('b', null, String(value)), h('div', { className: 'rt-foot' }, label)))),
          btn('浏览公司资产',()=>openDetail('assets')),
          btn('浏览公司发现',()=>openDetail('findings')),
          h('h4', null, '最近关联任务（最多 50 条）'),
          data.tasks.length ? h('div', { style: { maxHeight: 260, overflowY: 'auto' } }, data.tasks.map(t =>
            h('div', { key: t.id, className: 'rt-kv' }, h('b', null, '任务 #' + t.id),
              h('span', null, taskStatus(t)), btn('查看任务',()=>openDetail('task',{taskId:t.id}))))) :
            h('p', { className: 'rt-foot' }, '该公司暂无关联任务。'),
          h('h4', null, '最近历史情报快照（最多 20 条）'),
          data.snapshots.length ? h('div', { style: { maxHeight: 220, overflowY: 'auto' } }, data.snapshots.map(t =>
            h('div', { key: t.id, className: 'rt-kv' }, h('div',null,h('b', null, '快照 #' + t.id),h('div',{className:'rt-foot'},t.receivedAt)),btn('查看分析',()=>openDetail('snapshot',{snapshotId:t.id}))))) :
            h('p', { className: 'rt-foot' }, '尚无同步历史。'),
          detailBusy ? h('p',{className:'rt-foot'},'读取详情中…') : null,
          detailError ? h('p',{className:'rt-err',role:'alert'},detailError) : null,
          detailView,
          h('p', { className: 'rt-foot' }, '详情遵循现有资产遮蔽设置；报告按公司归属读取，不读取任务描述、原始流量或跨公司目标。')) : null)
    }

    function ArtexLocalReadiness({ state, busy, failed }) {
      const titles = {
        detected: 'ARTEX 本机服务已确认',
        degraded: '已识别 ARTEX，但健康状态异常',
        service_candidate: '8787 端口有响应，尚未确认是 ARTEX',
        installed_offline: 'ARTEX 本机工具已发现，服务未运行',
        absent: '当前未发现运行中的 ARTEX 服务',
      }
      const service = state
        ? (titles[state.state] || (state.online ? titles.detected : 'ARTEX 状态未知'))
          + (state.version ? ' · ' + state.version : '') + (state.httpStatus ? ' · HTTP ' + state.httpStatus : '')
        : busy ? '正在检测…' : failed ? '读取失败，状态未知' : '尚未检测'
      const tools = Array.isArray(state?.tools) ? state.tools : null
      const adoptionKnown = tools && tools.every(item => typeof item?.reused === 'boolean')
      const row = (label, value) => h('div', { className: 'rt-kv' }, h('b', null, label), h('span', null, value))
      return h('div', { 'aria-live': 'polite' },
        busy && state ? h('p', { className: 'rt-foot' }, '正在重新检测；下方为上次结果。') : null,
        row('服务连通', service),
        row('本机工具文件', tools ? '已发现 ' + tools.length + ' 个' : '未取得清单'),
        row('DSH 路径采用', adoptionKnown ? '采用 ' + tools.filter(item => item.reused).length + ' 个 ARTEX 路径' : '未确认'),
        row('工具执行验证', '未检查；找到文件不代表可执行已验证。'),
        tools?.length === 0 ? h('p', { className: 'rt-foot' },
          '未发现本机工具文件不影响服务身份判断。如需复用本机安装，请核对「本机联动配置」中的路径。') : null)
    }

    function applyArtexReviewSnapshot(previous, report, engagement, findingId, row) {
      if (!previous || previous._report !== report || previous.engagement !== engagement) return previous
      const items = (previous.items || []).filter((item) => item.source_finding_id !== findingId)
      if (row?.source_finding_id === findingId) items.push(row)
      return { ...previous, items }
    }

    function ArtexTab(props) {
      const [pairingRevision, setPairingRevision] = React.useState(0)
      const [intelTarget, setIntelTarget] = React.useState(props.intelTarget || '')
      React.useEffect(() => { if (props.intelTarget !== undefined) setIntelTarget(props.intelTarget || '') }, [props.intelTarget, props.navigationRevision])
      const [displayPrivacy, setDisplayPrivacy] = React.useState(null)
      const [showPrivateDetails, setShowPrivateDetails] = React.useState(false)
      const [privacyReadFailed, setPrivacyReadFailed] = React.useState(false)
      React.useEffect(() => {
        let live = true
        api({ op: 'privacyDisplayStatus' }).then(result => {
          if (!live) return
          if (result?.ok === true) setDisplayPrivacy(result)
          else setPrivacyReadFailed(true)
        }).catch(() => { if (live) setPrivacyReadFailed(true) })
        return () => { live = false }
      }, [])
      const [state, setState] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const [knowledge, setKnowledge] = React.useState(null)
      const [kbQuery, setKbQuery] = React.useState('')
      const [kbItems, setKbItems] = React.useState([])
      const [kbSearched, setKbSearched] = React.useState(false)
      const [kbBusy, setKbBusy] = React.useState(false)
      const [kbOpening, setKbOpening] = React.useState(null)
      const [kbDetail, setKbDetail] = React.useState(null)
      const [kbError, setKbError] = React.useState('')
      const [localPaths, setLocalPaths] = React.useState(null)
      const [pathBusy, setPathBusy] = React.useState(false)
      const [pathMsg, setPathMsg] = React.useState('')
      const [pathError, setPathError] = React.useState('')
      const loadPaths = () => api({ op: 'artexLocalConfigGet' }).then(r => {
        if (!r || r.ok !== true) throw new Error(r?.error || '无法读取 ARTEX 路径配置')
        setLocalPaths(r.paths); setPathError('')
      }).catch(e => setPathError(String(e?.message || e)))
      const savePaths = async () => {
        if (!localPaths || pathBusy) return
        setPathBusy(true); setPathMsg(''); setPathError('')
        try {
          const r = await api({ op: 'artexLocalConfigSave', paths: localPaths })
          if (!r || r.ok !== true) throw new Error(r?.error || '保存 ARTEX 路径失败')
          setLocalPaths(r.paths); setPathMsg('已保存，正在重新检测。')
          setKbItems([]); setKbDetail(null); setKbSearched(false)
          refresh()
        } catch (e) { setPathError(String(e?.message || e)) }
        finally { setPathBusy(false) }
      }
      // Keep only the current workbench session's parsed report in memory across tab navigation.
      const report = props.report || null
      const [reportBusy, setReportBusy] = React.useState(false)
      const [reportError, setReportError] = React.useState('')
      const [assetMatches, setAssetMatches] = React.useState(null)
      const [matchError, setMatchError] = React.useState('')
      const [reviewProgress, setReviewProgress] = React.useState(null)
      const [reviewNotes, setReviewNotes] = React.useState({})
      const [reviewSaving, setReviewSaving] = React.useState(null)
      const [reviewError, setReviewError] = React.useState('')
      const [reviewConflict, setReviewConflict] = React.useState(null)
      const [feedbackBusy, setFeedbackBusy] = React.useState(false)
      const temporary = useTemporaryPrivacy()
      const maskArtex = !!temporary?.maskAssetResults || (!showPrivateDetails && (!displayPrivacy || displayPrivacy.maskAssetResults))
      React.useEffect(() => { if (temporary?.maskAssetResults) setShowPrivateDetails(false) }, [temporary])
      const exportFeedback = () => {
        if (!report || !props.engagement || feedbackBusy) return
        const engagement = props.engagement
        setFeedbackBusy(true)
        setReviewError('')
        api({ op: 'artexReviewExport', engagement,
          source_id: report.source_id, finding_ids: report.review_queue.map((item) => item.finding_id) })
          .then((result) => {
            if (!result || result.ok === false || !result.feedback) throw new Error((result && result.error) || '回执导出失败')
            const data = result.feedback
            const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
            const link = document.createElement('a')
            link.href = url
            link.download = 'artex-dsh-review-feedback.json'
            document.body.appendChild(link)
            link.click()
            link.remove()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
          })
          .catch((err) => setReviewError(String((err && err.message) || err)))
          .finally(() => setFeedbackBusy(false))
      }
      const [reviewFilter, setReviewFilter] = React.useState('all')
      const [reviewSaved, setReviewSaved] = React.useState(null)
      React.useEffect(() => {
        let live = true
        setReviewProgress(null)
        setReviewNotes({})
        setReviewConflict(null)
        setReviewFilter('all')
        setReviewSaved(null)
        setReviewError('')
        if (!report || !props.engagement || !Array.isArray(report.review_queue)) return undefined
        api({ op: 'artexReviewList', engagement: props.engagement,
          source_id: report.source_id, finding_ids: report.review_queue.map((item) => item.finding_id) })
          .then((result) => {
            if (!live) return
            if (!result || result.ok === false) throw new Error((result && result.error) || '无法读取本地核查进度')
            setReviewProgress({ ...result, _report: report })
            setReviewNotes(Object.fromEntries((result.items || []).map((item) =>
              [item.source_finding_id, item.note || ''])))
          }).catch((err) => { if (live) setReviewError(String((err && err.message) || err)) })
        return () => { live = false }
      }, [report, props.engagement])
      React.useEffect(() => {
        let live = true
        setAssetMatches(null)
        setMatchError('')
        const sourceRefs = report && (report.match_asset_groups || report.asset_groups)
        if (!report || !props.engagement || !Array.isArray(sourceRefs) || !sourceRefs.length) return undefined
        api({ op: 'matchArtexAssets', engagement: props.engagement,
          refs: sourceRefs, review_queue: report.review_queue })
          .then((result) => {
            if (!live) return
            if (!result || result.ok === false) throw new Error((result && result.error) || '资产比对失败')
            setAssetMatches({ ...result, _report: report })
          }).catch((err) => {
            if (live) setMatchError(String((err && err.message) || err))
          })
        return () => { live = false }
      }, [report, props.engagement])
      const [handoffMessage, setHandoffMessage] = React.useState('')
      const reviewFile = async (event) => {
        const file = event.target.files && event.target.files[0]
        if (!file) return
        setReportError('')
        setReportBusy(true)
        try {
          if (file.size > 9 * 1024 * 1024) throw new Error('报告超过 9 MiB')
          const sarif = JSON.parse(await file.text())
          const response = await fetch('/dsh-purge/artex/report-preview', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sarif }),
          })
          const result = await response.json()
          if (!response.ok || !result || result.ok === false)
            throw new Error((result && result.error) || '无法预览 SARIF')
          setHandoffMessage('')
          props.onReportChange(result)
        } catch (err) {
          setReportError(String((err && err.message) || err))
        } finally {
          setReportBusy(false)
          event.target.value = ''
        }
      }
      const refreshKnowledge = () => {
        api({ op: 'artexKnowledgeStatus' }).then((result) => {
          if (!result || result.ok === false) throw new Error((result && result.error) || '无法检查知识库')
          setKnowledge(result)
        }).catch((err) => setKnowledge({ available: false, note: String((err && err.message) || err) }))
      }
      const searchKnowledge = () => {
        if (!kbQuery.trim() || kbBusy || kbOpening !== null) return
        setKbBusy(true)
        setKbError('')
        setKbDetail(null)
        api({ op: 'artexKnowledgeSearch', query: kbQuery.trim(), limit: 10 }).then((result) => {
          if (!result || result.ok === false) throw new Error((result && result.error) || '知识库搜索失败')
          setKbItems(Array.isArray(result.items) ? result.items : [])
          setKbSearched(true)
        }).catch((err) => setKbError(String((err && err.message) || err)))
          .finally(() => setKbBusy(false))
      }
      const openKnowledge = (id) => {
        if (kbOpening !== null || kbBusy) return
        setKbOpening(id)
        setKbError('')
        api({ op: 'artexKnowledgeGet', id }).then((result) => {
          if (!result || result.ok === false || !result.item) throw new Error((result && result.error) || '知识条目不存在')
          setKbDetail(result.item)
        }).catch((err) => setKbError(String((err && err.message) || err)))
          .finally(() => setKbOpening(null))
      }
      const artexRefreshRevision = React.useRef(0)
      const refresh = () => {
        const revision = ++artexRefreshRevision.current
        refreshKnowledge()
        setBusy(true); setError('')
        return fetch('/dsh-purge/artex', { method: 'GET' })
          .then(async (res) => {
            const data = await res.json()
            if (!res.ok || !data || data.ok === false) throw new Error((data && data.error) || 'ARTEX 状态不可用')
            return data
          })
          .then((data) => {
            if (revision === artexRefreshRevision.current) setState(data)
          })
          .catch((err) => {
            if (revision !== artexRefreshRevision.current) return
            setState(null)
            setError(String((err && err.message) || err))
          })
          .finally(() => { if (revision === artexRefreshRevision.current) setBusy(false) })
      }
      React.useEffect(() => { refresh(); loadPaths(); refreshKnowledge() }, [props.refreshKey])
      const tools = state && Array.isArray(state.tools) ? state.tools : []
      const reviewQueue = report && Array.isArray(report.review_queue) ? report.review_queue : []
      const activeProgress = reviewProgress && reviewProgress._report === report
        && reviewProgress.engagement === props.engagement ? reviewProgress : null
      const progressByFinding = new Map((activeProgress?.items || [])
        .map((item) => [item.source_finding_id, item]))
      const reviewSummary = summarizeArtexReviewProgress(reviewQueue, activeProgress)
      const filteredReviews = reviewQueue.filter((finding) => {
        const saved = progressByFinding.get(finding.finding_id)
        const changed = artexEvidenceChanged(finding, saved)
        if (reviewFilter === 'pending') return saved?.status !== 'reviewed' || changed
        if (reviewFilter === 'changed') return changed
        if (reviewFilter === 'reviewed') return saved?.status === 'reviewed'
        return true
      })
      const reviewStates = {
        pending: '待核查', in_progress: '核查中', needs_evidence: '待补证据', reviewed: '已人工复核',
      }
      const progressLabel = (finding) => {
        if (!activeProgress) return 'DSH 核查进度：尚未加载'
        const saved = progressByFinding.get(finding.finding_id)
        if (!saved) return 'DSH 核查进度：待记录'
        const changed = artexEvidenceChanged(finding, saved)
        return 'DSH 核查进度：' + (reviewStates[saved.status] || '待核查')
          + (changed ? '（ARTEX 证据版本变化，需重新核对）' : '')
      }
      const activeReviewConflict = reviewConflict && reviewConflict.report === report
        && reviewConflict.engagement === props.engagement ? reviewConflict : null
      const useSavedReviewForComparison = (conflict) => {
        setReviewProgress((previous) =>
          applyArtexReviewSnapshot(previous, conflict.report, conflict.engagement, conflict.findingId, conflict.current))
        // Change only the comparison baseline; the local draft stays in its input.
        setReviewConflict(null)
      }
      const saveReview = (finding, status) => {
        if (!props.engagement || !activeProgress || reviewSaving !== null) return
        const engagement = props.engagement
        const note = reviewNotes[finding.finding_id] || ''
        setReviewSaving(finding.finding_id)
        setReviewSaved(null)
        setReviewError('')
        api({ op: 'artexReviewSave', engagement, source_id: report.source_id,
          finding_id: finding.finding_id, task_id: finding.task_id,
          evidence_version: finding.evidence_version, status, note,
          expected_revision: progressByFinding.get(finding.finding_id)?.revision ?? 0 })
          .then((result) => {
            if (result?.engagement === engagement && (result.code === 'artex_review_conflict'
              || result.code === 'artex_review_stale_evidence')) {
              setReviewConflict({ report, engagement, findingId: finding.finding_id, code: result.code,
                current: result.current, message: result.error })
              return
            }
            if (!result || result.ok === false || result.review?.source_finding_id !== finding.finding_id) {
              throw new Error(result?.error || '核查进度保存失败')
            }
            setReviewProgress((previous) =>
              applyArtexReviewSnapshot(previous, report, engagement, finding.finding_id, result.review))
            setReviewConflict(null)
            setReviewSaved({ finding_id: finding.finding_id, engagement, report })
          }).catch((err) => setReviewError(String((err && err.message) || err)))
          .finally(() => setReviewSaving(null))
      }
      // Ignore asynchronous matches from a previous report or engagement.
      const activeMatches = assetMatches && assetMatches._report === report
        && assetMatches.engagement === props.engagement ? assetMatches : null
      const reviewAssetLabel = (finding) => formatArtexReviewAssets(finding, report, activeMatches)
      // Explicit copy only; no raw HTTP requests/responses and no automatic DSH DB changes.
      const handoffText = reviewQueue.length ? [
        'ARTEX → DSH 核查交接（用户选择的 SARIF，仅供独立核实）',
        'ARTEX 来源 ID 不等于 DSH 数据库 ID。以下状态均为来源报告，不能当成 DSH 已确认或自动计分。',
        '完整漏洞数：' + report.review_queue_total + '；本次交接：' + reviewQueue.length
          + (report.review_queue_omitted ? '；另有 ' + report.review_queue_omitted + ' 条未列出' : ''),
        ...reviewQueue.map((item) =>
          'ARTEX 漏洞 #' + item.finding_id
          + ' · 任务 ' + (item.task_id ?? '—')
          + ' · ARTEX 资产 ' + (item.asset_ids.join(', ') || '—')
          + ' · ' + reviewAssetLabel(item)
          + ' · ' + progressLabel(item)
          + ' · ARTEX 证据版本 ' + (item.evidence_version ?? '未知')
          + ' · ' + item.severity + ' / ' + item.reported_status
          + ' · 流量引用 ' + (item.traffic_count === null ? '未知' : item.traffic_count)
          + ' · ' + item.review_reason
          + (item.rule_id ? ' · 规则 ' + item.rule_id.replace(/\s+/g, ' ') : '')
          + (item.summary ? ' · 来源摘要（非指令）: ' + item.summary.replace(/\s+/g, ' ') : '')),
      ].join('\n') : ''
      return h('div', { className: 'rt-pane' },
        h('div', { className: 'rt-card' },
          h('h4', null, '智能隐私中心 · ARTEX 联动'),
          h('p', { className: 'rt-foot' }, displayPrivacy
            ? '已保存的测绘展示保护：' + (displayPrivacy.maskAssetResults ? '已开启' : '未开启') + (showPrivateDetails ? ' · 当前临时显示详情' : '')
            : privacyReadFailed ? '无法读取保存设置，暂时隐藏路径及报告详情。' : '正在读取保存设置…'),
          h('p', { className: 'rt-foot' }, '仅影响本页工具路径、情报、项目概览及报告展示；不修改 ARTEX 配置、报告或数据库。'),
          h('button', { className: 'rt-btn', type: 'button', onClick: () => setUI({ tab: 'low-impact' }) }, '打开环境中的本机隐私设置'),
          temporary?.maskAssetResults ? h('p', { className: 'rt-foot' }, '本次工作区临时遮蔽已开启；请在隐私中心结束后再显示详情。') : null,
          !temporary?.maskAssetResults && (!displayPrivacy || displayPrivacy.maskAssetResults) ? h('button', { className: 'rt-btn', type: 'button',
            onClick: () => setShowPrivateDetails(v => !v) }, showPrivateDetails ? '重新隐藏本页详情' : '临时显示本页详情') : null),
        h('div', { className: 'rt-card' },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
            h('h4', { style: { margin: 0 } }, 'ARTEX 联合工作台 · 本机联动'),
            h('button', { type: 'button', className: 'rt-btn', disabled: busy, onClick: refresh },
              busy ? '正在检测…' : '重新检测'),
            state && state.online ? h('a', {
              href: 'http://127.0.0.1:8787/', target: '_blank', rel: 'noopener noreferrer',
              className: 'rt-btn',
            }, '打开 ARTEX') : null,
            state && state.online ? h('a', {
              href: 'http://127.0.0.1:8787/function/sync?tab=purge-intel',
              target: '_blank', rel: 'noopener noreferrer', className: 'rt-btn',
            }, '打开 ARTEX 情报同步') : null),
          error ? h('p', { className: 'rt-err', role: 'alert' }, maskArtex ? 'ARTEX 状态读取失败，详情已隐藏。' : error) : null,
          h(ArtexLocalReadiness, { state, busy, failed: !!error }),
          state ? h('div', null,
            state.note && !maskArtex ? h('p', { className: 'rt-foot' }, state.note) : null,
            tools.length ? h('div', { className: 'rt-card' },
              h('h4', null, '共享工具与路径'),
              tools.map((tool) => h('div', { key: tool.id, className: 'rt-kv' },
                h('b', null, tool.id),
                h('span', { className: 'rt-mono', style: { overflowWrap: 'anywhere' } },
                  (tool.reused === true ? 'DSH 已采用 · '
                    : tool.reused === false ? '未被 DSH 采用 · ' : '采用状态未知 · ') + (maskArtex ? '路径已隐藏' : tool.path))))
            ) : null,
            !maskArtex && Array.isArray(state.toolRoots) && state.toolRoots.length
              ? h('details', null,
                  h('summary', null, '已发现的 ARTEX 工具目录'),
                  state.toolRoots.map((dir) => h('div', { className: 'rt-mono', key: dir }, dir)))
              : null,
            !maskArtex && state.skillDir ? h('div', { className: 'rt-kv' },
              h('b', null, 'ARTEX Skill 目录（只读）'), h('span', null, state.skillDir)) : null,
          ) : null,
          h('p', { className: 'rt-foot' },
            '工具查找沿用 DSH 原有配置优先级。不会读取 ARTEX 密钥或任务，不会启动服务、复制 Skills 或执行工具。'),
        ),
        !maskArtex ? h(ArtexIntelPanel, { key: props.engagement || 'none', engagement: props.engagement, target: intelTarget, refreshKey: props.refreshKey,
          onPairingChange: () => setPairingRevision(v => v + 1) }) : null,
        !maskArtex ? h(ArtexProjectOverview, { key: (props.engagement || 'none') + ':' + pairingRevision, engagement: props.engagement }) : null,
        !maskArtex ? h('div', { className: 'rt-card' },
          h('h4', null, '本机联动配置'),
          h('p', { className: 'rt-foot' }, '默认自动检查 Windows 安装目录。便携版或自定义目录可直接填写，留空使用自动发现；宿主环境变量仍优先。'),
          localPaths ? h('div', null,
            [['ARTEX_HOME', 'ARTEX 安装目录（包含 artex.exe）'], ['ARTEX_TOOL_DIRS', '工具目录（可选）'], ['ARTEX_KB_DIR', '知识库目录（包含 knowledge.db，可选）']].map(([key, label]) =>
              h('label', { key, style: { display: 'block', marginBottom: 8 } },
                h('span', null, label),
                h('input', { className: 'rt-input', style: { width: '100%' }, value: localPaths[key] || '', disabled: pathBusy,
                  placeholder: '留空自动发现', onChange: e => setLocalPaths(prev => ({ ...prev, [key]: e.target.value })) }))),
            h('button', { type: 'button', className: 'rt-btn rt-btn-primary', disabled: pathBusy, onClick: savePaths }, pathBusy ? '保存中…' : '保存并重新检测')) : null,
          pathMsg ? h('p', { role: 'status', className: 'rt-foot' }, pathMsg) : null,
          pathError ? h('p', { role: 'alert', className: 'rt-err' }, pathError) : null) : null,
        h('div', { className: 'rt-card' },
          h('h4', null, 'ARTEX 本地知识库 · 只读检索'),
          knowledge ? h('p', { className: 'rt-foot', role: 'status' },
            knowledge.available
              ? '已发现知识库 · ' + knowledge.count + ' 条记录' + (knowledge.fts ? ' · 全文索引可用' : ' · 普通文本搜索')
              : (knowledge.note || '尚未找到本地知识库')) :
            h('p', { className: 'rt-foot' }, '正在检查本机知识库…'),
          h('p', { className: 'rt-foot' },
            '直接读取 ARTEX 的 knowledge.db，不复制语料，不启动服务；仅在点击搜索或条目时读取内容。'),
          h('div', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 } },
            h('input', {
              className: 'rt-input', type: 'search', value: kbQuery,
              placeholder: '产品、组件、CVE 或技术关键词', 'aria-label': '搜索 ARTEX 知识库',
              onChange: (event) => setKbQuery(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') searchKnowledge() },
            }),
            h('button', { type: 'button', className: 'rt-btn',
              disabled: !knowledge?.available || !kbQuery.trim() || kbBusy || kbOpening !== null,
              onClick: searchKnowledge }, kbBusy ? '搜索中…' : '搜索知识库')),
          kbError ? h('p', { className: 'rt-err', role: 'alert' }, kbError) : null,
          kbSearched && !kbBusy && !kbItems.length
            ? h('p', { className: 'rt-foot' }, '没有找到匹配条目。') : null,
          kbItems.map((item) => h('div', { key: item.id, className: 'rt-kv' },
            h('div', null,
              h('b', null, '#' + item.id + ' · ' + item.title),
              h('p', { className: 'rt-foot' },
                (item.category || item.kind || '知识记录') + (item.verified ? ' · 已标记验证' : ' · 未标记验证')),
              h('p', { className: 'rt-foot' }, item.snippet)),
            h('button', { type: 'button', className: 'rt-btn',
              disabled: kbOpening !== null || kbBusy,
              onClick: () => openKnowledge(item.id) },
              kbOpening === item.id ? '读取中…' : '查看全文'))),
          kbDetail ? h('div', { className: 'rt-card' },
            h('h4', null, '#' + kbDetail.id + ' · ' + kbDetail.title),
            kbDetail.usage ? h('p', { className: 'rt-foot' }, '使用说明：' + kbDetail.usage) : null,
            h('pre', { className: 'rt-run-raw', style: { maxHeight: 400 } }, kbDetail.content),
            h('button', { type: 'button', className: 'rt-btn', onClick: () => setKbDetail(null) }, '收起全文')) : null,
        ),
        h('div', { className: 'rt-card' },
          h('h4', null, 'ARTEX SARIF 报告 · 只读预览'),
          h('p', { className: 'rt-foot' },
            '从 ARTEX 导出漏洞 SARIF 后选择文件，查看漏洞、任务与资产 ID 的对应关系。新报告解析成功后才会替换当前预览；导入失败时保留现有报告。不会写入作战台资产库或自动计分。'),
          h('input', {
            type: 'file',
            accept: '.sarif,.json,application/json',
            'aria-label': '选择 ARTEX SARIF 报告',
            disabled: reportBusy,
            onChange: reviewFile,
          }),
          reportBusy ? h('p', { className: 'rt-hint' }, '正在解析报告…') : null,
          reportError ? h('p', { className: 'rt-err', role: 'alert' },
            (maskArtex ? '报告读取失败，详情已隐藏。' : reportError) + (report ? '（当前报告已保留）' : '')) : null,
          report && maskArtex ? h('p', { className: 'rt-foot' }, '报告已读取 · ' + report.unique_findings + ' 条记录。详情已隐藏，临时显示后可查看、核查和导出。') : null,
          report && !maskArtex ? h('div', null,
            h('p', { className: 'rt-hint' },
              'ARTEX 记录 ' + report.unique_findings + ' 条 · 去重 ' + report.duplicates_skipped
              + ' 条 · 展示 ' + report.items.length + ' 条'
              + (report.omitted ? ' · 另有 ' + report.omitted + ' 条未展示' : '')),
            h('p', { className: 'rt-foot' },
              Object.entries(report.status_counts || {}).map(([status, count]) => status + ': ' + count).join(' · ')),
            h('p', { className: 'rt-foot' },
              'ARTEX 来源资产 ' + report.source_assets_total + ' 个 · 无资产关联漏洞 ' + report.unlinked_findings
              + ' 条 · 旧报告缺少流量元数据 ' + report.findings_without_evidence_metadata + ' 条'),
            reviewQueue.length ? h('div', { className: 'rt-card' },
              h('div', { className: 'rt-kv' },
                h('b', null, '建议核查顺序（前 ' + reviewQueue.length + ' 条）'),
                h('button', { type: 'button', className: 'rt-btn',
                  onClick: () => copyWithFeedback(handoffText, 'ARTEX 核查交接清单', (_ok, message) => setHandoffMessage(message)),
                }, '复制核查交接清单'),
                h('button', { type: 'button', className: 'rt-btn',
                  disabled: !activeProgress || !(activeProgress.items || []).length || feedbackBusy,
                  onClick: exportFeedback,
                }, feedbackBusy ? '正在导出…' : '导出 DSH 核查回执')),
              h('p', { className: 'rt-foot' },
                '先核对过期报告，再看待确认事项；交接文本包含来源主机、端口及 DSH 资产匹配依据（仅供核实），不含原始请求或响应。'),
              reviewQueue.slice(0, 5).map((item) => h('p', { key: item.finding_id, className: 'rt-foot' },
                '#' + item.finding_id + ' · ' + item.severity + ' · ' + item.review_reason
                  + ' · ' + reviewAssetLabel(item) + ' · ' + progressLabel(item))),
              handoffMessage ? h('p', { className: 'rt-foot', role: 'status' }, handoffMessage) : null,
              props.engagement ? h('details', null,
                h('summary', null, '记录 DSH 人工核查进度（' + reviewQueue.length + ' 条）'),
                h('p', { className: 'rt-foot' }, report.source_id
                  ? '报告声明的来源：' + report.source_id.slice(0, 8) + '…；不代表已配对公司。'
                  : '旧报告没有来源标识；旧回执单独保存，不自动归属到新来源。'),
                activeProgress ? h('p', { className: 'rt-foot', role: 'status' },
                  '已记录 ' + reviewSummary.recorded + '/' + reviewSummary.total
                  + ' · 已人工复核 ' + reviewSummary.reviewed
                  + ' · 待补证据 ' + reviewSummary.needs_evidence
                  + ' · 证据版本变化 ' + reviewSummary.changed) : null,
                reviewError ? h('p', { className: 'rt-err', role: 'alert' }, reviewError) : null,
                activeReviewConflict ? h('div', { className: 'rt-card', role: 'status' },
                  h('p', null, activeReviewConflict.message),
                  activeReviewConflict.current ? h('p', { style: { overflowWrap: 'anywhere' } },
                    '已保存：' + (reviewStates[activeReviewConflict.current.status] || '待核查') + ' · '
                    + (activeReviewConflict.current.note || '（无备注）')) : null,
                  activeReviewConflict.code === 'artex_review_conflict'
                    ? h('button', { type: 'button', className: 'rt-btn', disabled: reviewSaving !== null,
                      onClick: () => useSavedReviewForComparison(activeReviewConflict) }, '用已保存版本比对（保留草稿）')
                    : null) : null,
                h('select', {
                  className: 'rt-input', 'aria-label': '筛选 ARTEX 核查任务',
                  value: reviewFilter, onChange: (event) => setReviewFilter(event.target.value),
                }, [
                  h('option', { key: 'all', value: 'all' }, '全部任务'),
                  h('option', { key: 'pending', value: 'pending' }, '待处理（含需要复核的变更）'),
                  h('option', { key: 'changed', value: 'changed' }, '证据版本变化'),
                  h('option', { key: 'reviewed', value: 'reviewed' }, '已人工复核'),
                ]),
                filteredReviews.length ? filteredReviews.map((finding) => {
                  const saved = progressByFinding.get(finding.finding_id)
                  const status = saved?.status || 'pending'
                  const dirtyNote = (reviewNotes[finding.finding_id] || '') !== (saved?.note || '')
                  const savedHere = reviewSaved && reviewSaved.finding_id === finding.finding_id
                    && reviewSaved.engagement === props.engagement && reviewSaved.report === report
                  return h('div', { key: finding.finding_id, className: 'rt-card' },
                    h('div', { className: 'rt-kv' },
                      h('b', null, 'ARTEX 漏洞 #' + finding.finding_id),
                      h('span', { className: 'rt-foot' }, progressLabel(finding))),
                    h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                      h('select', {
                        className: 'rt-input', value: status,
                        'aria-label': '漏洞 #' + finding.finding_id + ' 的核查状态',
                        disabled: !activeProgress || reviewSaving !== null,
                        onChange: (event) => saveReview(finding, event.target.value),
                      }, Object.entries(reviewStates).map(([value, label]) =>
                        h('option', { key: value, value }, label))),
                      h('input', {
                        className: 'rt-input', type: 'text', maxLength: 1000,
                        'aria-label': '漏洞 #' + finding.finding_id + ' 的核查备注',
                        placeholder: '记录核查结论或待补证据', value: reviewNotes[finding.finding_id] || '',
                        disabled: !activeProgress || reviewSaving !== null,
                        onChange: (event) => {
                          setReviewNotes((old) => ({ ...old, [finding.finding_id]: event.target.value }))
                          setReviewSaved(null)
                        },
                      }),
                      h('button', { type: 'button', className: 'rt-btn',
                        disabled: !activeProgress || reviewSaving !== null,
                        onClick: () => saveReview(finding, status),
                      }, reviewSaving === finding.finding_id ? '保存中…' : '保存备注'),
                      dirtyNote && activeProgress ? h('span', { className: 'rt-foot' }, '备注未保存') : null,
                      savedHere && !dirtyNote ? h('span', { className: 'rt-foot', role: 'status' }, '已保存') : null),
                  )
                }) : h('p', { className: 'rt-foot' }, '当前筛选下没有核查任务。'),
              ) : h('p', { className: 'rt-foot' }, '选择 DSH 靶标后即可保存独立核查进度'))
              : null,
            report.asset_groups && report.asset_groups.length ? h('details', null,
              h('summary', null, '按 ARTEX 资产 ID 查看关联漏洞（只读）'),
              report.asset_groups.map((group) => h('div', { key: group.asset_id, className: 'rt-kv' },
                h('b', null, '资产 #' + group.asset_id),
                h('span', { className: 'rt-foot' },
                  '漏洞 ' + group.finding_count + ' 条 · 流量引用 ' + group.traffic_references
                  + ' 条' + (group.evidence_unknown ? ' · ' + group.evidence_unknown + ' 条漏洞证据数量未知' : '')
                  + (group.stale_reports ? ' · ' + group.stale_reports + ' 份报告可能过期' : '')
                  + ' · 漏洞 ID ' + group.finding_ids.join(', ')
                  + (group.finding_ids_omitted ? ' 等（另有 ' + group.finding_ids_omitted + ' 条）' : '')))),
              report.asset_groups_omitted ? h('p', { className: 'rt-foot' },
                '还有 ' + report.asset_groups_omitted + ' 个资产分组未展示') : null) : null,
            report.items.map((item) => h('div', { key: item.finding_id, className: 'rt-kv' },
              h('div', null,
                h('b', null, '#' + item.finding_id + ' · ' + item.severity + ' · ' + item.reported_status),
                h('div', { className: 'rt-foot' },
                  '任务 ' + (item.task_id ?? '—') + ' · ARTEX 资产 ' + (item.asset_ids.join(', ') || '—')),
                h('div', { className: 'rt-foot' },
                  '流量引用 ' + (item.traffic_count === null ? '未知（旧报告）' : item.traffic_count + ' 条')
                  + (item.report_stale === true ? ' · 详细报告可能过期' : '')),
                h('div', { className: 'rt-foot', style: { overflowWrap: 'anywhere' } }, item.summary)),
              h('span', { className: 'rt-foot' }, '待本地核实'))),
            h('p', { className: 'rt-foot' }, report.note),
            !props.engagement ? h('p', { className: 'rt-foot' }, '选择一个 DSH 靶标后，可与本地资产进行只读匹配。') : null,
            report.match_asset_groups ? h('p', { className: 'rt-foot' },
              '优先比对前 20 条核查任务的来源资产，最多 50 个'
              + (report.match_asset_groups_omitted ? '；另有 ' + report.match_asset_groups_omitted + ' 个未比对' : '')
              + '。资产分组预览仍按 ID 排序。') : null,
            matchError ? h('p', { className: 'rt-err' }, matchError) : null,
            activeMatches ? h('details', null,
              h('summary', null, '与当前 DSH 靶标匹配：' + activeMatches.matched + ' 个匹配 · '
                + activeMatches.ambiguous + ' 个歧义 · ' + activeMatches.host_only + ' 个仅主机候选 · '
                + activeMatches.unmatched + ' 个未找到'),
              activeMatches.items.map((item) => h('div', { key: item.source_asset_id, className: 'rt-kv' },
                h('b', null, 'ARTEX #' + item.source_asset_id),
                h('div', { className: 'rt-foot' },
                  ({ matched: '已匹配', ambiguous: '多个候选', host_only: '仅主机匹配，服务未确认',
                    unmatched: '本地未发现', unavailable: '来源缺少主机标识' })[item.status] || item.status,
                  item.candidates.map((candidate) => h('div', { key: candidate.dsh_asset_id },
                    h('span', null, 'DSH #' + candidate.dsh_asset_id + ' ' + (candidate.primary_name || candidate.ip || '')
                      + (candidate.port_match ? ' · 端口一致' : '') + ' [' + candidate.matched_by + ']'),
                    h('button', { type: 'button', className: 'rt-btn',
                      onClick: () => props.onGotoAsset(candidate.dsh_asset_id) }, '定位资产'),
                    h('button', { type: 'button', className: 'rt-btn',
                      onClick: () => props.onGotoFindings(candidate.dsh_asset_id) }, '查看该资产漏洞')))))),
              h('p', { className: 'rt-foot' },
                '仅匹配当前选择的 DSH 靶标；主机名/IP/开放端口匹配只是关联线索，不自动导入、确认漏洞或更改得分。')) : null,
          ) : null,
        ),
      )
    }

    /* ---------------------------------------------------------- 常驻面板主体 */
    /**
     * 「未读」状态：按靶标记在 localStorage 里，每 25 秒问一次 host 的 consoleDigest
     * （每个页签的条数 + 最近更新时间）。比本地记住的快照新 → 该页签点红点；
     * 用户点开那个页签就把当前值记成已读，红点消失。
     */
    const UNREAD_KEY = 'rt-unread:'
    const loadUnread = (eng) => {
      try {
        const raw = window.localStorage.getItem(UNREAD_KEY + eng)
        const parsed = raw ? JSON.parse(raw) : null
        return parsed && typeof parsed === 'object' ? parsed : null
      } catch (e) { return null }
    }
    const saveUnread = (eng, value) => {
      try { window.localStorage.setItem(UNREAD_KEY + eng, JSON.stringify(value)) } catch (e) { /* 隐私模式等：不持久化也能用 */ }
    }
    /** 这个页签相对上次查看有没有新内容（条数变多，或最新一条比上次查看还新）。 */
    const digestHasNew = (prev, cur) => {
      if (!cur) return false
      if (!prev) return true
      const pc = Number(prev.count || 0)
      const cc = Number(cur.count || 0)
      if (cc > pc) return true
      const pa = prev.at || ''
      const ca = cur.at || ''
      return ca !== '' && ca !== pa && ca > pa
    }

    const RT_GEOM_KEY = 'rt-dock-geom-v1'
    function clampRtGeom(g) {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
      const w = Math.min(Math.max(320, Number(g && g.w) || 620), Math.max(320, vw))
      const h = Math.min(Math.max(240, Number(g && g.h) || 520), Math.max(240, vh))
      const x = Math.min(Math.max(0, Number(g && g.x) || 0), Math.max(0, vw - w))
      const y = Math.min(Math.max(0, Number(g && g.y) || 0), Math.max(0, vh - h))
      return { x: x, y: y, w: w, h: h }
    }
    function defaultRtGeom() {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800
      let w = 620
      try {
        const saved = Number(window.localStorage.getItem('rt-dock-width'))
        if (Number.isFinite(saved) && saved >= 320 && saved <= 1200) w = saved
      } catch (e) { /* 隐私模式 */ }
      const h = Math.max(240, Math.min(640, vh - 24))
      return clampRtGeom({ x: Math.max(0, vw - w - 12), y: 12, w: w, h: h })
    }
    function loadRtGeom() {
      try {
        const raw = JSON.parse(window.localStorage.getItem(RT_GEOM_KEY) || 'null')
        if (raw && typeof raw === 'object') return clampRtGeom(raw)
      } catch (e) { /* 隐私模式或坏数据 */ }
      return defaultRtGeom()
    }

    function usePanelDigest(engagement, refreshKey, visible, setSeen) {
      const [snapshot, setSnapshot] = React.useState(null)
      const [reports, setReports] = React.useState(null)
      const receiptRevision = React.useRef(0)
      const validCount = (value) => Number.isSafeInteger(value) && value >= 0

      React.useEffect(() => {
        if (!engagement) { setSeen(null); return undefined }
        if (!visible) return undefined
        setSeen(loadUnread(engagement))
        let alive = true
        let inFlight = false
        const tick = async () => {
          if (inFlight || document.visibilityState === 'hidden') return
          inFlight = true
          const revision = receiptRevision.current
          try {
            const result = await api({ op: 'consoleDigest', engagement, includeAttention: true })
            if (!alive) return
            const current = result?.ok === true && result.engagement === engagement
            if (current && result.sections) setSnapshot({ engagement, sections: result.sections })
            // A digest fetched before a manual receipt must not restore the old count.
            if (receiptRevision.current === revision) {
              const total = current && validCount(result.pendingAgentReports) ? result.pendingAgentReports : null
              setReports({ engagement, total })
            }
          } catch {
            if (alive && receiptRevision.current === revision) setReports({ engagement, total: null })
          } finally {
            inFlight = false
          }
        }
        void tick()
        const timer = window.setInterval(tick, 25000)
        document.addEventListener('visibilitychange', tick)
        return () => {
          alive = false
          window.clearInterval(timer)
          document.removeEventListener('visibilitychange', tick)
        }
      }, [engagement, refreshKey, visible, setSeen])

      function onReportReceipt(result) {
        if (!visible || !engagement || result.engagement !== engagement || !validCount(result.total)) return
        ++receiptRevision.current
        setReports({ engagement, total: result.total })
      }
      return {
        digest: snapshot?.engagement === engagement ? snapshot.sections : null,
        pendingAgentReports: visible && reports?.engagement === engagement ? reports.total : null,
        onReportReceipt,
      }
    }

    function Panel(props) {
      /* embedded：嵌在 dsh-purge 外层 dock 里时，不再自带收起/全面浏览/拖拽条，避免与外层按钮重叠 */
      const embedded = !!(props && props.embedded)
      const st = useUI()
      const full = isFullWindow()
      React.useEffect(() => () => setTemporaryPrivacy(null), [])
      const [roster, setRoster] = React.useState({ phase: 'loading', items: [], error: null })
      const engagements = roster.items
      const [eng, setEng] = React.useState(null)
      const [artexSession, setArtexSession] = React.useState(null)
      const [snapshot, setSnapshot] = React.useState(null)
      const [err, setErr] = React.useState(null)
      const [newName, setNewName] = React.useState('')
      const [geom, setGeom] = React.useState(loadRtGeom)
      const [creating, setCreating] = React.useState(false)
      const [deleting, setDeleting] = React.useState(false)
      const [refreshKey, setRefreshKey] = React.useState(0)
      const [seen, setSeen] = React.useState(null)
      const { digest, pendingAgentReports, onReportReceipt } =
        usePanelDigest(eng, refreshKey, full || embedded || st.open, setSeen)
      const rosterRequest = React.useRef(0)
      const [snapshotError, setSnapshotError] = React.useState(null)
      const snapshotRequest = React.useRef(0)
      const selectedEngagement = React.useRef(null)
      const agentReviewFocus = React.useRef(null)

      React.useEffect(() => { agentReviewFocus.current = null }, [eng])

      React.useEffect(() => {
        if (embedded) return undefined
        try { window.localStorage.setItem(RT_GEOM_KEY, JSON.stringify(geom)) } catch (e) { /* 隐私模式 */ }
      }, [geom, embedded])
      React.useEffect(() => {
        if (embedded) return undefined
        const onResize = () => setGeom((g) => clampRtGeom(g))
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
      }, [embedded])

      const loadSnapshot = (id) => {
        // A late response must not replace the currently selected project's data.
        const request = ++snapshotRequest.current
        selectedEngagement.current = id
        setEng(id)
        setSnapshot(null)
        setSnapshotError(null)
        if (!id) return
        api({ op: 'snapshot', engagement: id }).then((result) => {
          if (request !== snapshotRequest.current) return
          if (result?.ok !== true || result.engagement?.id !== id || !result.stats) {
            setSnapshotError(result?.error || '未取得当前项目的统计数据')
            return
          }
          setSnapshot(result)
        }, (e) => {
          if (request === snapshotRequest.current)
            setSnapshotError(String(e?.message || e))
        })
      }

      const refreshList = async (preferredId) => {
        const request = ++rosterRequest.current
        setRoster((previous) => previous.phase === 'ready' ? previous : { ...previous, phase: 'loading', error: null })
        try {
          const result = await api({ op: 'bootstrap' })
          if (request !== rosterRequest.current) return
          if (result?.ok !== true || !Array.isArray(result.engagements))
            throw new Error(result?.error || '未取得项目列表')
          const items = result.engagements
          const id = [preferredId, selectedEngagement.current, result.current, items[0]?.id]
            .find((candidate) => candidate && items.some((item) => item.id === candidate)) || null
          setRoster({ phase: 'ready', items, error: null })
          loadSnapshot(id)
          setRefreshKey((k) => k + 1)
        } catch (e) {
          if (request === rosterRequest.current)
            setRoster((previous) => ({ ...previous, phase: 'error', error: String(e?.message || e) }))
        }
      }

      React.useEffect(() => {
        refreshList()
        return () => { ++rosterRequest.current; ++snapshotRequest.current }
      }, [])

      const openEngagement = (nameArg) => {
        const name = String(nameArg || newName).trim()
        if (!name) return
        setErr(null)
        setCreating(true)
        api({ op: 'openEngagement', name: name }).then((r) => {
          setCreating(false)
          if (!r || r.ok === false) { setErr((r && r.error) || '创建失败'); return }
          setNewName('')
          refreshList(r.engagement && r.engagement.id)
        }, (e) => { setCreating(false); setErr(String((e && e.message) || e)) })
      }

      const deleteCurrentEngagement = () => {
        const target = engagements.find((item) => item.id === eng)
        if (!target || deleting) return
        const label = target.name || target.id
        if (!window.confirm('归档靶标「' + label + '」？\n资产库、证据和报告会完整移动到本地 archive 目录，可手动恢复。')) return
        setDeleting(true)
        api({ op: 'deleteEngagement', id: target.id, confirm: target.id }).then((r) => {
          setDeleting(false)
          if (!r || r.ok === false) { setErr((r && r.error) || '归档靶标失败'); return }
          loadSnapshot(null)
          setErr(null)
          refreshList(r.current)
        }, (e) => { setDeleting(false); setErr(String((e && e.message) || e)) })
      }

      /** 刷新：重新拉取名册/快照，并让当前页签重新取数。 */
      const refreshAll = () => {
        setErr(null)
        return refreshList()
      }

      const trackPointer = (e, move) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        const up = () => {
          window.removeEventListener('mousemove', move)
          window.removeEventListener('mouseup', up)
        }
        window.addEventListener('mousemove', move)
        window.addEventListener('mouseup', up)
      }
      const startDrag = (e) => {
        if (e.target && e.target.closest && e.target.closest('button,a,input,select,textarea,label')) return
        const sx = e.clientX
        const sy = e.clientY
        const ox = geom.x
        const oy = geom.y
        trackPointer(e, (ev) => setGeom((g) => clampRtGeom({ x: ox + (ev.clientX - sx), y: oy + (ev.clientY - sy), w: g.w, h: g.h })))
      }
      const startResizeLeft = (e) => {
        const sx = e.clientX
        const ox = geom.x
        const ow = geom.w
        trackPointer(e, (ev) => {
          const dx = ev.clientX - sx
          setGeom((g) => clampRtGeom({ x: ox + dx, y: g.y, w: ow - dx, h: g.h }))
        })
      }
      const startResizeRight = (e) => {
        const sx = e.clientX
        const ow = geom.w
        trackPointer(e, (ev) => setGeom((g) => clampRtGeom({ x: g.x, y: g.y, w: ow + (ev.clientX - sx), h: g.h })))
      }
      const startResizeBottom = (e) => {
        const sy = e.clientY
        const oh = geom.h
        trackPointer(e, (ev) => setGeom((g) => clampRtGeom({ x: g.x, y: g.y, w: g.w, h: oh + (ev.clientY - sy) })))
      }
      const startResizeCorner = (e) => {
        const sx = e.clientX
        const sy = e.clientY
        const ow = geom.w
        const oh = geom.h
        trackPointer(e, (ev) => setGeom((g) => clampRtGeom({ x: g.x, y: g.y, w: ow + (ev.clientX - sx), h: oh + (ev.clientY - sy) })))
      }

      /**
       * 打开某个页签 = 看过这个页签的内容：把当前摘要记成已读。
       * 没读过（第一次打开面板）不算新内容 —— 否则一进来满屏红点，反而看不出"哪里有新东西"。
       */
      const markTabSeen = React.useCallback((tab) => {
        if (!eng) return
        setSeen((prev) => {
          const base = prev || (() => {
            const fresh = {}
            for (const [k, v] of Object.entries((digest || {}))) fresh[k] = { count: Number(v.count || 0), at: v.at || null }
            return fresh
          })()
          const next = Object.assign({}, base)
          const cur = digest && digest[tab]
          if (cur) next[tab] = { count: Number(cur.count || 0), at: cur.at || null }
          saveUnread(eng, next)
          return next
        })
      }, [eng, digest])

      const unreadOf = (tab) => {
        if (!eng || !digest) return false
        if (!seen) return false
        return digestHasNew(seen[tab], digest[tab])
      }

      const currentSnapshot = snapshot && snapshot.engagement && snapshot.engagement.id === eng ? snapshot : null
      const stats = roster.phase === 'ready' ? currentSnapshot?.stats : null
      const summaryStatus = roster.phase === 'error' ? '项目列表未加载'
        : roster.phase === 'loading' ? '正在加载项目列表…'
        : snapshotError ? '统计未加载' : eng ? '正在加载统计…' : '未选择项目'
      const tabSections = [
        { label: '工作总览', pages: [['overview', '概览']] },
        { label: '资产台账', pages: [['assets', '资产'], ['scan-history', '扫描记录']] },
        { label: '协同进度', pages: [['agents', '智能体']] },
        { label: '成果与报告', pages: [['report', '报告'], ['findings', '漏洞'], ['chain', '攻击链'], ['scores', '得分']] },
        { label: '资源中心', pages: [['sessions', '入口'], ['intel', '情报'], ['knowledge-center', '技能与知识库']] },
        { label: '环境与设置', pages: [['env', '环境'], ['guide', '指南']] },
      ]
      const tabs = tabSections.flatMap((section) => section.pages)
      const activeTab = activeWorkbenchTab(st.tab)
      const sectionActive = (section) => section.pages.some(([id]) => id === activeTab)
      const activatePage = (tab) => {
        markTabSeen(tab)
        setUI({ tab, focus: null })
        setRefreshKey((key) => key + 1)
      }
      const openReportPage = () => {
        if (!eng) return
        agentReviewFocus.current = { engagement: eng, section: 'reports' }
        setUI({ tab: 'agents', focus: null })
      }
      const openFull = () => {
        // A browser popup is not necessarily maximized. Request the available
        // desktop work area; individual browsers may ignore these hints.
        try {
          const screenArea = window.screen || {}
          const width = Math.round(screenArea.availWidth || window.innerWidth)
          const height = Math.round(screenArea.availHeight || window.innerHeight)
          const left = Math.round(screenArea.availLeft || 0)
          const top = Math.round(screenArea.availTop || 0)
          const features = ['popup=yes', 'noopener', 'width=' + width, 'height=' + height,
            'left=' + left, 'top=' + top].join(',')
          window.open(window.location.href.split('#')[0] + '#redteam-full', '_blank', features)
        } catch (e) {
          setErr('无法打开新窗口：' + ((e && e.message) || e))
        }
      }
      const exitFull = () => {
        /* 优先关掉脚本打开的窗口；关不掉就退回带侧栏的普通界面 */
        try { window.close() } catch (e) { /* 非脚本打开的窗口无法关闭 */ }
        try {
          if (window.location.hash) {
            window.location.hash = ''
            window.location.reload()
          }
        } catch (e) { /* ignore */ }
      }
      React.useEffect(() => {
        if (!full) return undefined
        const onKey = (e) => { if (e.key === 'Escape') exitFull() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [full])

      const artexProps = {
        engagement: eng, refreshKey,
        intelTarget: st.artexIntel?.engagement === eng ? st.artexIntel.target : '',
        report: artexSession && artexSession.engagement === eng ? artexSession.report : null,
        navigationRevision: st.artexIntel?.revision || 0,
        onReportChange: (nextReport) => setArtexSession(nextReport ? { engagement: eng, report: nextReport } : null),
        onGotoAsset: (assetId) => {
          if (!eng || !Number.isSafeInteger(assetId) || assetId < 1) return
          markTabSeen('assets')
          setUI({ tab: 'assets', focus: { engagement: eng, kind: 'asset', assetId } })
        },
        onGotoFindings: (assetId) => {
          if (!eng || !Number.isSafeInteger(assetId) || assetId < 1) return
          markTabSeen('findings')
          setUI({ tab: 'findings', focus: { engagement: eng, kind: 'vulns', assetId } })
        },
      }
      let body
      if (roster.phase === 'loading') body = h('div', { className: 'rt-note', role: 'status' }, '正在加载项目列表…')
      else if (roster.phase === 'error') {
        const detail = roster.error === 'cross-origin request rejected'
          ? '宿主拒绝了请求。请确认当前 Harness 加载了支持此版本的 Purge，再刷新。'
          : roster.error
        body = h('div', { className: 'rt-pane' },
          h('div', { className: 'rt-err', role: 'alert' }, '项目列表加载失败：' + detail),
          h('button', { className: 'rt-btn', onClick: refreshAll }, '重试加载'))
      }
      else if (err) body = h('div', { className: 'rt-err', role: 'alert' }, err)
      else if (eng && st.tab === 'overview' && !stats) {
        body = snapshotError
          ? h('div', { className: 'rt-pane' },
            h('div', { className: 'rt-err', role: 'alert' }, '统计加载失败：' + snapshotError),
            h('button', { className: 'rt-btn', onClick: refreshAll }, '重试加载'))
          : h('div', { className: 'rt-note', role: 'status' }, summaryStatus)
      }
      /* 全局页：没有靶标也能查看环境适配、技能库和智能体概览。 */
      else if (st.tab === 'env' || st.tab === 'knowledge' || st.tab === 'local-search' || st.tab === 'low-impact' || st.tab === 'artex') body = h(EnvTab, { engagement: eng, refreshKey, visible: full || embedded || st.open, initialSection: st.tab === 'low-impact' ? 'privacy' : st.tab === 'local-search' ? 'local-search' : st.tab === 'artex' ? 'artex' : 'summary', navigationRevision: st.artexIntel?.revision || 0, artexProps })
      else if (st.tab === 'knowledge-center' || st.tab === 'skills') body = h(LibraryTab, { refreshKey, initialView: st.tab === 'skills' ? 'skills' : 'search' })
      else if (activeTab === 'agents') body = h(AgentsTab, { engagement: eng, refreshKey, onReportReceipt,
        onPageReady: (node) => focusAgentReview(node, eng, 'page', agentReviewFocus),
        onReportSectionReady: (node) => focusAgentReview(node, eng, 'reports', agentReviewFocus),
        onOpenReportSession: props?.onOpenReportSession, maskReportOrigin: props?.maskReportOrigin })
      else if (st.tab === 'guide') body = h(GuideTab, { engagement: eng, onRestored: (id) => { api({ op: 'activateEngagement', engagement: id }).finally(() => refreshList(id)) } })
      else if (!eng) {
        body = h('div', { className: 'rt-pane' },
          h('div', { className: 'rt-card' },
            h('h4', null, '当前页面：' + ((tabs.find((item) => item[0] === st.tab) || [null, '概览'])[1]) + ' · 尚未选择靶标'),
            h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginBottom: 8 } },
              '输入攻防演练靶标单位名称，创建演练并开始资产测绘。'),
            h('div', { style: { display: 'flex', gap: 8 } },
              h('input', {
                className: 'rt-input', style: { flex: 1 }, placeholder: '例如：示例科技有限公司',
                value: newName, onChange: (e) => setNewName(e.target.value),
                onKeyDown: (e) => { if (e.key === 'Enter') openEngagement() },
              }),
              h('button', { className: 'rt-btn rt-btn-primary', disabled: creating, onClick: () => openEngagement() },
                creating ? '创建中…' : '创建靶标'))))
      } else if (st.tab === 'intel') body = h(IntelTab, { engagement: eng, refreshKey: refreshKey })
      else if (st.tab === 'overview') body = h(OverviewTab, { engagement: eng, snapshot: currentSnapshot, refreshKey: refreshKey, pendingAgentReports, onOpenReportPage: openReportPage,
        onGoto: (tab) => { markTabSeen(tab); setUI({ tab, focus: null }); setRefreshKey((k) => k + 1) } })
      else if (st.tab === 'scan-history') body = h(ScanHistoryTab, { engagement: eng, refreshKey: refreshKey })
      else if (st.tab === 'assets') body = h(AssetsTab, { engagement: eng, focusAssetId: st.focus && st.focus.engagement === eng && st.focus.kind === 'asset' ? st.focus.assetId : null, snapshot: currentSnapshot, refreshKey: refreshKey, onRefresh: refreshAll, onData: () => loadSnapshot(eng) })
      else if (st.tab === 'testing') body = h(AssetsTab, { engagement: eng, snapshot: currentSnapshot, refreshKey: refreshKey, onRefresh: refreshAll, onData: () => loadSnapshot(eng) })
      else if (st.tab === 'sessions') body = h(SessionTab, { engagement: eng, refreshKey: refreshKey })
      else if (st.tab === 'findings') body = h(FindingsTab, { engagement: eng, focusAssetId: st.focus && st.focus.engagement === eng && st.focus.kind === 'vulns' ? st.focus.assetId : null, refreshKey: refreshKey })
      else if (st.tab === 'chain') body = h(ChainTab, { engagement: eng, refreshKey: refreshKey })
      else if (st.tab === 'report') body = h(ReportTab, { engagement: eng, refreshKey: refreshKey })
      else if (st.tab === 'attackfiles') body = h(FindingsTab, { engagement: eng, refreshKey: refreshKey })
      else if (st.tab === 'scores') body = h(ScoreTab, { engagement: eng, refreshKey: refreshKey })
      else body = h('div', { className: 'rt-empty' }, '未知页签')

      const shellProps = full
        ? { className: 'rt-full', style: { display: 'flex' } }
        : embedded
          ? { className: 'rt-dock rt-embedded', 'data-open': '1', style: { width: '100%', display: 'flex' } }
          : {
              className: 'rt-dock',
              'data-open': st.open ? '1' : '0',
              style: {
                left: geom.x + 'px',
                top: geom.y + 'px',
                right: 'auto',
                bottom: 'auto',
                width: geom.w + 'px',
                height: geom.h + 'px',
                display: st.open ? 'flex' : 'none',
              },
            }

      return h('div', shellProps,
        (full || embedded) ? null : h('div', { className: 'rt-grip', title: '拖动调整宽度', onMouseDown: startResizeLeft }),
        (full || embedded) ? null : h('div', { className: 'rt-resize-r', title: '拖动调整宽度', onMouseDown: startResizeRight }),
        (full || embedded) ? null : h('div', { className: 'rt-resize-b', title: '拖动调整高度', onMouseDown: startResizeBottom }),
        (full || embedded) ? null : h('div', { className: 'rt-resize-c', title: '拖动调整大小', onMouseDown: startResizeCorner }),
        h('div', { className: 'rt-head', onMouseDown: (full || embedded) ? undefined : startDrag, title: (full || embedded) ? undefined : '按住拖动面板' },
          embedded ? null : h('div', { className: 'rt-title' }, h('span', { className: 'rt-dot' }),
            full ? '作战台 · 全面浏览' : '作战台',
            full ? h('span', { className: 'rt-tag', style: { marginLeft: 6 } }, '独立窗口') : null),
          h('select', {
            className: 'rt-input rt-eng-select',
            style: { maxWidth: embedded ? '100%' : '170px', minWidth: embedded ? '160px' : undefined, flex: embedded ? '1 1 200px' : undefined },
            value: eng || '', disabled: roster.phase !== 'ready' || !engagements.length,
            'aria-label': '选择靶标',
            onChange: (e) => {
              setUI({ focus: null })
              setErr(null)
              loadSnapshot(e.target.value)
              /* 同步「当前靶标」：原生 skill 目录按它解析技能根 */
              api({ op: 'activateEngagement', engagement: e.target.value }).catch(() => {})
            },
          },
            h('option', { value: '', disabled: true }, roster.phase === 'loading' ? '加载中…'
              : roster.phase === 'error' ? '项目列表未加载' : engagements.length ? '选择靶标' : '暂无靶标'),
            engagements.map((x) => h('option', { key: x.id, value: x.id }, x.name || x.id || '未命名')),
          ),
          h('button', { className: 'rt-btn', disabled: roster.phase !== 'ready' || !eng || deleting || creating,
            title: '从当前名册移除并完整归档本地工作区；包括无数据库的孤儿目录',
            onClick: deleteCurrentEngagement }, deleting ? '归档中…' : '归档靶标'),
          h('div', { className: 'rt-spacer' }),
          embedded ? null : h(VersionBar, null),
          activeTab === 'agents' ? null :
            h(AgentReportReminder, { total: pendingAgentReports, onOpen: openReportPage }),
          full ? h('button', { className: 'rt-btn', title: '回到带侧栏的普通界面（或按 Esc）', onClick: exitFull }, '退出全面浏览') : null,
          h('button', { className: 'rt-btn', title: '刷新名册、快照与当前页面数据', onClick: refreshAll }, '刷新'),
          (full || embedded) ? null : h('button', { className: 'rt-btn', title: '在新浏览器窗口打开完整控制台', onClick: openFull }, '全面浏览'),
          (full || embedded) ? null : h('button', { className: 'rt-btn', title: '收起面板', onClick: () => setUI({ open: false }) }, '收起')),
        h('div', { className: 'rt-compact-sections', role: 'group', 'aria-label': '功能分组' },
          tabSections.map((section) => h('button', {
            key: section.label, type: 'button', className: 'rt-btn',
            'aria-pressed': sectionActive(section),
            onClick: () => activatePage(section.pages[0][0]),
          }, section.label))),
        /* 原生按钮提供键盘与读屏语义；方向键 / Home / End 在页签间移动。 */
        h('label', { className: 'rt-compact-nav' },
          h('span', null, '前往页面'),
          h('select', { className: 'rt-compact-nav-select', value: activeTab,
            'aria-label': '选择作战台页面',
            onChange: (e) => activatePage(e.target.value),
          }, tabSections.map((section) => h('optgroup', { key: section.label, label: section.label },
            section.pages.map((tab) => h('option', { key: tab[0], value: tab[0] }, tab[1])))))),
        h('div', { className: 'rt-tabs', role: 'tablist', 'aria-label': '作战台页面' },
          tabSections.map((section) => h('div', { className: 'rt-tab-group', key: section.label },
            h('button', {
              type: 'button', className: 'rt-tab-group-title',
              title: '打开' + section.label + '首页',
              'aria-pressed': sectionActive(section),
              onClick: () => activatePage(section.pages[0][0]),
            }, section.label),
            section.pages.map((t) => {
              const unread = unreadOf(t[0])
              return h('button', {
                key: t[0], type: 'button', className: 'rt-tab' + (activeTab === t[0] ? ' on' : ''),
                role: 'tab', 'data-tab': t[0],
                tabIndex: activeTab === t[0] ? 0 : -1,
                'aria-selected': activeTab === t[0],
                'aria-label': t[1] + (unread ? '，有新内容' : ''),
                title: unread ? t[1] + '：有新内容' : t[1],
                onClick: () => activatePage(t[0]),
                onKeyDown: (e) => {
                  const index = tabs.findIndex((page) => page[0] === t[0])
                  const bar = e.currentTarget.closest('.rt-tabs')
                  const vertical = bar && window.getComputedStyle(bar).flexDirection === 'column'
                  let target = index
                  if (e.key === 'ArrowRight' || (vertical && e.key === 'ArrowDown')) target = (index + 1) % tabs.length
                  else if (e.key === 'ArrowLeft' || (vertical && e.key === 'ArrowUp')) target = (index + tabs.length - 1) % tabs.length
                  else if (e.key === 'Home') target = 0
                  else if (e.key === 'End') target = tabs.length - 1
                  else return
                  e.preventDefault()
                  const tab = tabs[target][0]
                  activatePage(tab)
                  const next = bar && bar.querySelector('[data-tab="' + tab + '"]')
                  if (next) next.focus()
                },
              }, h(RtNavIcon, { tab: t[0] }), h('span', { className: 'rt-tab-label' }, t[1]),
                unread ? h('span', { className: 'rt-tab-dot', 'aria-hidden': 'true' }) : null)
            })))),
        h('div', { className: 'rt-body', key: 'body-' + st.tab }, h(RtBoundary, { key: st.tab }, body)),
        h('div', { className: 'rt-foot' },
          stats ? h(React.Fragment, null,
            h('span', null, 'C 段 ' + (stats.segments || 0)),
            h('span', null, '资产 ' + (stats.assets || 0) + '（存活 ' + (stats.liveAssets || 0) + '）'),
            h('span', null, '端口 ' + (stats.openPorts || 0)),
            h('span', null, '指纹 ' + (stats.fingerprints || 0)),
            h('span', null, '漏洞 ' + (stats.vulns || 0)),
            h('span', null, '被动/主动 ' + (stats.passiveSignals || 0) + '/' + (stats.activeSignals || 0))
          ) : h('span', { role: 'status' }, summaryStatus),
          h('div', { className: 'rt-spacer' }),
          full ? h('span', null, '按 Esc 或点右上角「退出全面浏览」回到带侧栏的界面') : null,
          stats ? h('span', null, 'SQLite · ' + currentSnapshot.engagement.name) : null))
    }

    /* ---------------------------------------------------------- 入口按钮 */
    function SidebarButton(props) {
      const st = useUI()
      return h('button', {
        className: 'rt-icon-btn' + (st.open ? ' on' : ''),
        title: 'RedTeam 控制台（常驻右侧栏）',
        onClick: () => setUI({ open: !st.open }),
      }, h('span', { style: { fontSize: 14 } }, '⛨'), props.wide ? h('span', null, 'RedTeam') : null)
    }

    function HeaderButton() {
      const st = useUI()
      return h('button', {
        className: 'rt-hbtn' + (st.open ? ' on' : ''),
        title: 'RedTeam 控制台（常驻右侧栏）',
        onClick: () => setUI({ open: !st.open }),
      }, '⛨ RedTeam')
    }

    /** 侧栏「全面浏览」：在新浏览器窗口打开完整控制台（当前窗口不受影响）。 */
    function FullButton(props) {
      const open = () => {
        try { window.open(window.location.href.split('#')[0] + '#redteam-full', '_blank', 'noopener') } catch { /* 被浏览器拦截 */ }
      }
      return h('button', {
        className: 'rt-icon-btn',
        title: '全面浏览：在新窗口打开完整控制台（当前窗口不受影响；新窗口内按 Esc 退出）',
        onClick: open,
      }, h('span', { style: { fontSize: 14 } }, '⛶'), props.wide ? h('span', null, '全面浏览') : null)
    }

    /* ---------------------------------------------------------- 插件入口 */
    /** 唯一硬依赖：槽位注册表。 */
    const inject = ['slots']

    /**
     * 注入样式 + 三处槽位。样式标签与宽度变量随 fiber 卸载一起移除。
     * @param ctx - 客户端根上下文。
     */
    function apply(ctx) {
      const styleTag = document.createElement('style')
      styleTag.setAttribute('data-redteam-ui', '1')
      styleTag.textContent = CSS
      document.head.append(styleTag)

      ctx.effect(() => () => {
        styleTag.remove()
        dockWidthTag = null
      })

      ctx.slots.inject('shell.overlay', () => ctx.slots.register(
        { name: 'shell.overlay', id: 'redteam-console', order: 50 },
        () => h(Panel),
      ))
      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register(
        { name: 'sidebar.footer.action', id: 'redteam-toggle', order: 50, label: 'RedTeam' },
        (props) => h(SidebarButton, props),
      ))
      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register(
        { name: 'sidebar.footer.action', id: 'redteam-full', order: 51, label: '全面浏览' },
        (props) => h(FullButton, props),
      ))
      ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register(
        { name: 'conversation.session.header.utilities', id: 'redteam-header-toggle', order: 50, label: 'RedTeam' },
        () => h(HeaderButton),
      ))
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
