// Host catalog metadata for the currently selected conversation family.
export function projectSessionRelationships(snapshot, currentId) {
  const records = new Map();
  if (!Array.isArray(snapshot?.ids) || !snapshot.byId || typeof snapshot.byId !== "object") {
    return { phase: "unavailable", rows: [] };
  }
  if (snapshot.phase === "pending") return { phase: "pending", rows: [] };

  const children = new Map();
  for (const id of snapshot.ids) {
    if (typeof id !== "string" || !id || records.has(id) || !Object.hasOwn(snapshot.byId, id)) continue;
    const row = snapshot.byId[id];
    if (!row || typeof row !== "object") continue;
    // The host also attaches a parent to ordinary forks. Only subagent records establish this relation.
    const parentId = row.origin === "subagent" && typeof row.parentId === "string" && row.parentId !== id
      ? row.parentId : null;
    records.set(id, {
      id, parentId,
      title: typeof row.title === "string" ? row.title.trim().slice(0, 150) : "",
      status: row.running === true ? "running" : row.running === false ? "idle" : "unknown",
      updatedAt: Number.isFinite(row.updatedAt) && row.updatedAt > 0 ? row.updatedAt : null,
    });
    if (parentId) {
      if (!children.has(parentId)) children.set(parentId, []);
      children.get(parentId).push(id);
    }
  }

  if (!records.has(currentId)) return { phase: "empty", rows: [] };
  const ancestry = new Set([currentId]);
  let root = records.get(currentId);
  while (records.has(root.parentId) && !ancestry.has(root.parentId)) {
    root = records.get(root.parentId);
    ancestry.add(root.id);
  }

  const pending = [{ id: root.id, depth: 0 }];
  const seen = new Set();
  const rows = [];
  while (pending.length) {
    const { id, depth } = pending.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push({ ...records.get(id), depth, current: id === currentId });
    const next = children.get(id) ?? [];
    for (let index = next.length - 1; index >= 0; index--) pending.push({ id: next[index], depth: depth + 1 });
  }
  return { phase: "ready", rows };
}

const SESSION_RELATIONSHIP_CSS = `
.dshp-session-map{display:grid;gap:12px}
.dshp-session-map h3,.dshp-session-map h4{margin:0;color:var(--dshp-ink)}
.dshp-session-map-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.dshp-session-map-toolbar .dshp-field{min-width:0;max-width:100%;color:var(--dshp-ink)}
.dshp-session-map-grid{display:grid;align-items:start;gap:12px;
  grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))}
.dshp-session-map-list{min-width:0;max-height: min(56vh,530px);overflow:auto;overscroll-behavior:contain;
  padding:8px;border:1px solid var(--dshp-line);border-radius:8px}
.dshp-session-map-list ol{list-style:none;padding:0;margin:0}
.dshp-session-map-list li{margin:4px 0;padding-inline-start:calc(min(var(--session-depth),8)*.85rem)}
.dshp-session-map-node{display:flex;justify-content:space-between;gap:8px;text-align:left;width:100%;
  padding:7px 9px;border:1px solid var(--dshp-line);border-radius:7px;color:var(--dshp-ink);
  background:var(--dshp-paper);font:inherit;cursor:pointer}
.dshp-session-map-node span:first-child{overflow-wrap:anywhere;min-width:0}
.dshp-session-map-node small{color:var(--dshp-mute);white-space:nowrap}
.dshp-session-map-node[aria-pressed="true"]{background:var(--dshp-accent-soft);border-color:var(--dshp-accent)}
.dshp-session-map :is(button,input,select):focus-visible{outline:2px solid var(--dshp-accent);outline-offset:2px}
.dshp-session-map-detail{min-width:0;overflow-wrap:anywhere}
.dshp-session-map-detail dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:5px 9px}
.dshp-session-map-detail dt{color:var(--dshp-mute)}
.dshp-session-map-detail dd{margin:0}
.dshp-session-map-dialog{box-sizing:border-box;width:calc(100vw - 28px);height:calc(100vh - 28px);
  max-width:none;max-height:none;padding:16px;overflow:auto;border:1px solid var(--dshp-line);
  border-radius:12px;background:var(--dsw-alias-bg-layer-1);color:var(--dshp-ink);color-scheme:inherit}
.dshp-session-map-dialog::backdrop{background:#10182788}
`;

function SessionRelationshipsPanel({ sessions, selection, getCurrentId, maskHistory }) {
  const read = () => {
    try {
      return projectSessionRelationships(sessions?.list?.getSnapshot?.(), getCurrentId(sessions));
    } catch { return { phase: "unavailable", rows: [] }; }
  };
  const [graph, setGraph] = useState(read);
  const [paused, setPaused] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(null);
  const [zoom, setZoom] = useState(100);
  const [expanded, setExpanded] = useState(false);
  const listRef = useRef(null);
  const dialogRef = useRef(null);
  const expandButton = useRef(null);
  const restoreFocus = useRef(false);
  const pendingRefresh = useRef(false);

  useEffect(() => {
    if (paused) return;
    const sync = () => setGraph(read());
    const offList = sessions?.list?.subscribe?.(sync);
    const offSelection = selection?.subscribe?.(sync);
    sync();
    return () => {
      offList?.();
      offSelection?.();
    };
  }, [sessions, selection, paused]);

  useLayoutEffect(() => {
    if (expanded) {
      try { dialogRef.current.showModal(); }
      catch {
        setNotice("当前宿主未能展开关系图。");
        setExpanded(false);
      }
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      expandButton.current?.focus();
    }
  }, [expanded]);

  const refresh = async () => {
    if (pendingRefresh.current || typeof sessions?.refresh !== "function") return;
    pendingRefresh.current = true;
    setRefreshing(true);
    setNotice("");
    try {
      await sessions.refresh();
      setGraph(read());
    } catch { setNotice("宿主会话目录刷新失败，仍显示最近已读取的记录。"); }
    finally {
      pendingRefresh.current = false;
      setRefreshing(false);
    }
  };
  const button = (label, onClick, props = {}) => h("button", {
    type: "button", className: "dshp-clean-filter", onClick, ...props,
  }, label);
  const status = { running: "运行中", idle: "未运行", unknown: "状态未知" };
  const names = new Map(graph.rows.map((row, index) => [
    row.id, (!maskHistory && row.title) || (row.current ? "当前会话" : "会话 " + (index + 1)),
  ]));
  const selected = graph.rows.find((row) => row.id === selectedId) ?? graph.rows.find((row) => row.current);
  const parent = graph.rows.find((row) => row.id === selected?.parentId);
  const children = graph.rows.filter((row) => row.parentId === selected?.id);
  const term = query.trim().toLowerCase();
  const rows = graph.rows.filter((row) => (filter === "all" || row.status === filter) &&
    (!term || names.get(row.id).toLowerCase().includes(term)));
  const locate = () => {
    const node = listRef.current?.querySelector('button[aria-pressed="true"]');
    node?.focus();
    node?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const fit = () => {
    setZoom(100);
    listRef.current?.scrollTo({ left: 0, top: 0 });
  };
  const body = h("div", { className: "dshp-session-map" },
    h("h3", null, "会话关系"),
    h("div", { className: "dshp-session-map-toolbar", role: "group", "aria-label": "会话关系操作" },
      button(refreshing ? "读取中…" : "手动刷新", refresh, { disabled: refreshing || typeof sessions?.refresh !== "function" }),
      button(paused ? "继续自动刷新" : "暂停自动刷新", () => setPaused(!paused)),
      button(expanded ? "退出全屏" : "全屏地图", () => {
        if (expanded) {
          dialogRef.current?.close();
          setExpanded(false);
        } else {
          restoreFocus.current = true;
          setExpanded(true);
        }
      }, { ref: expanded ? null : expandButton })),
    notice ? h("p", { role: "status" }, notice) : null,
    graph.phase !== "ready" ? h("p", { role: "status" }, {
      unavailable: "当前宿主未提供可用的会话目录。",
      pending: "正在等待宿主会话目录。",
      empty: "打开一条宿主会话后即可在这里查看它的关系。",
    }[graph.phase]) : h("div", null,
      h("div", { className: "dshp-session-map-toolbar" },
        h("input", { className: "dshp-field", type: "search", "aria-label": "查找会话", placeholder: "查找会话",
          value: query, onChange: (event) => setQuery(event.target.value) }),
        h("select", { className: "dshp-field", "aria-label": "会话状态", value: filter,
          onChange: (event) => setFilter(event.target.value) },
          h("option", { value: "all" }, "全部状态"),
          Object.entries(status).map(([id, label]) => h("option", { key: id, value: id }, label))),
        button("−", () => setZoom(zoom - 10), { "aria-label": "缩小关系图", disabled: zoom <= 70 }),
        h("span", null, zoom + "%"),
        button("+", () => setZoom(zoom + 10), { "aria-label": "放大关系图", disabled: zoom >= 150 }),
        button("适应", fit),
        button("定位所选", locate, { disabled: !rows.some((row) => row.id === selected?.id) }),
        button("重置布局", () => { setQuery(""); setFilter("all"); setSelectedId(null); fit(); })),
      h("div", { className: "dshp-session-map-grid" },
        h("div", { className: "dshp-session-map-list", ref: listRef, "aria-label": "会话列表" },
          rows.length ? h("ol", { style: { zoom: zoom + "%" } }, rows.map((row) =>
            h("li", { key: row.id, style: { "--session-depth": row.depth } },
              h("button", { type: "button", className: "dshp-session-map-node",
                "aria-pressed": selected?.id === row.id, onClick: () => setSelectedId(row.id) },
                h("span", null, names.get(row.id)), h("small", null, status[row.status])))))
            : h("p", { role: "status" }, "没有符合筛选条件的会话。")),
        selected ? h("aside", { className: "dshp-session-map-detail", "aria-label": "所选会话详情" },
          h("h4", null, names.get(selected.id)),
          h("dl", null,
            h("dt", null, "宿主状态"), h("dd", null, status[selected.status]),
            h("dt", null, "目录更新时间"), h("dd", null, selected.updatedAt
              ? new Date(selected.updatedAt).toLocaleString("zh-CN") : "未知"),
            h("dt", null, "上级会话"), h("dd", null, parent
              ? button(names.get(parent.id), () => setSelectedId(parent.id)) : selected.parentId ? "目录中缺失" : "无"),
            h("dt", null, "直接子会话"), h("dd", null, children.length))) : null)));
  return h("section", { className: "dshp-panel", "aria-label": "会话关系诊断" },
    h("style", null, SESSION_RELATIONSHIP_CSS),
    expanded ? h("dialog", { ref: dialogRef, className: "dshp-session-map-dialog",
      "aria-label": "会话关系全屏地图", onClose: () => setExpanded(false) }, body) : body);
}
