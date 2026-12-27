import * as React from 'react'

const { useCallback, useEffect, useState } = React

const card = { display: 'grid', gap: 10, padding: 14 }
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }

/** Prompt-enhance engine page. Rendered inside the DSH shell, receives host bridges as props. */
export function PromptEnhancePanel({ active = true, apiJson, sessionId = '', hostSetDraft, tidy }) {
  const [state, setState] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [draft, setDraft] = useState('')
  const [mode, setMode] = useState('auto')
  const [result, setResult] = useState(null)
  const [status, setStatus] = useState('')
  const [previewMode, setPreviewMode] = useState('redteam')
  const [previewText, setPreviewText] = useState('')
  const [showPreview, setShowPreview] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await apiJson('/dsh-purge/prompt-enhance-panel', { method: 'GET' })
      if (!data || data.ok !== true) throw new Error((data && (data.error || data.message)) || '面板接口返回失败')
      setState(data)
      setError('')
    } catch (e) { setError(String((e && e.message) || e)) }
  }, [apiJson])

  useEffect(() => { if (active) load() }, [active, load])

  const post = async (op, patch) => {
    setBusy(op)
    try {
      const data = await apiJson('/dsh-purge/prompt-enhance-panel', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(Object.assign({ op }, patch || {})),
      })
      if (!data || data.ok !== true) throw new Error((data && (data.error || data.message)) || '操作失败')
      setError('')
      return data
    } catch (e) {
      setError(String((e && e.message) || e))
      return null
    } finally { setBusy('') }
  }

  const runEnhance = async () => {
    const text = draft.trim()
    if (!text) { setStatus('先输入草稿'); return }
    setBusy('enhance'); setResult(null); setStatus('正在增强…')
    try {
      const data = await apiJson('/dsh-purge/prompt-enhance', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ draft: text, mode, ...(sessionId ? { sessionId } : {}) }),
      })
      setResult(data || { ok: false, code: 'EMPTY_RESPONSE', message: '没有收到响应' })
      if (data && data.ok === true) {
        setStatus(data.unchanged ? '无需改写' : (data.mode === 'redteam' ? '已生成强化方案' : '已最小改写'))
        await load()
      } else {
        setStatus('增强失败：' + ((data && (data.code || data.error)) || 'unknown') + ' · ' + ((data && data.message) || '草稿保持不变'))
      }
    } catch (e) {
      setResult(e && e.payload && typeof e.payload === 'object' ? e.payload : { ok: false, code: 'REQUEST_FAILED', message: String((e && e.message) || e) })
      setStatus('增强失败：请求异常，草稿保持不变')
    } finally { setBusy('') }
  }

  const writeToComposer = () => {
    if (!result || !result.text) return
    const ok = typeof hostSetDraft === 'function' && sessionId ? hostSetDraft(sessionId, result.text) : false
    setStatus(ok ? '已写入当前会话输入框' : '写回失败：宿主没有暴露 setDraft，或当前没有会话')
  }

  const loadPreview = async () => {
    const data = await post('preview', { mode: previewMode })
    if (data) { setPreviewText(String(data.system || '')); setShowPreview(true) }
  }

  const clearHistory = async () => {
    if (!window.confirm('清空提示词增强历史？')) return
    const data = await post('clearHistory')
    if (data) { setResult(null); setStatus('历史已清空'); await load() }
  }

  const tidyDraft = () => {
    const next = tidy(draft)
    if (next === draft) { setStatus('没有需要整理的格式问题'); return }
    setDraft(next)
    setStatus('已做非 AI 格式整理（未改写内容）')
  }

  if (!state) {
    return <div className="dshp-clean-card">{error ? <p className="dshp-warn">读取失败：{error}</p> : <p className="dshp-mute">读取中…</p>}</div>
  }
  const history = Array.isArray(state.history) ? state.history : []
  const checks = result && result.quality && Array.isArray(result.quality.checks) ? result.quality.checks : null
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {error ? <p className="dshp-warn" role="alert">{error}</p> : null}
      <section className="dshp-clean-card" style={card}>
        <h3>增强引擎</h3>
        <p className="dshp-mute">红队模式生成可执行的强化渗透方案并通过质量门；通用模式只做最小充分改写。模型失败、超时或输出不合格时明确报错，草稿保持不变，不做本地假改写。</p>
        <p className="dshp-mute">{'模型服务：' + (state.llmAvailable ? '可用' : '不可用（会返回 LLM_UNAVAILABLE）') + ' · 自动模式：红队预设/已绑定项目/明确红队意图走红队方案。'}</p>
      </section>
      <section className="dshp-clean-card" style={card}>
        <label className="dshp-field">
          <span>草稿</span>
          <textarea className="dshp-area" rows={6} value={draft} placeholder="输入要改写的提示词或渗透目标…" onChange={(e) => setDraft(e.target.value)} />
        </label>
        <div style={row}>
          <label>模式 <select className="dshp-field" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="auto">自动</option>
            <option value="general">通用 · 最小改写</option>
            <option value="redteam">红队 · 强化方案</option>
          </select></label>
          <button type="button" className="dshp-btn" disabled={busy === 'enhance'} onClick={runEnhance}>{busy === 'enhance' ? '增强中…' : '增强'}</button>
          <button type="button" className="dshp-btn" disabled={Boolean(busy)} onClick={tidyDraft}>非 AI 整理</button>
        </div>
        {status ? <p role="status" aria-live="polite">{status}</p> : null}
        {result && result.ok === true && result.text ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <div style={row}>
              <strong>{result.mode === 'redteam' ? '强化渗透方案' : '最小改写'}</strong>
              <button type="button" className="dshp-btn" onClick={writeToComposer}>写入当前输入框</button>
            </div>
            <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 360, overflow: 'auto', margin: 0 }}>{result.text}</pre>
            {checks ? <div style={row}>{checks.map((check) => <span key={check.id} className={check.passed ? 'dshp-tag' : 'dshp-warn'}>{(check.passed ? '✓ ' : '✗ ') + check.label}</span>)}</div> : null}
          </div>
        ) : null}
        {result && result.ok !== true ? (
          <div style={{ display: 'grid', gap: 6 }}>
            <strong className="dshp-warn">未改写：{result.code || '失败'} · {result.message || ''}</strong>
            {Array.isArray(result.issues) && result.issues.length ? <ul>{result.issues.slice(0, 8).map((issue, i) => <li key={i}>{issue}</li>)}</ul> : null}
          </div>
        ) : null}
      </section>
      <section className="dshp-clean-card" style={card}>
        <div style={row}>
          <strong>只读系统提示词预览</strong>
          <select className="dshp-field" value={previewMode} onChange={(e) => setPreviewMode(e.target.value)}>
            <option value="general">通用</option>
            <option value="redteam">红队</option>
          </select>
          <button type="button" className="dshp-btn" disabled={Boolean(busy)} onClick={loadPreview}>查看</button>
          {showPreview ? <button type="button" className="dshp-btn" onClick={() => setShowPreview(false)}>收起</button> : null}
        </div>
        {showPreview ? <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 360, overflow: 'auto', margin: 0 }}>{previewText}</pre> : null}
      </section>
      <section className="dshp-clean-card" style={card}>
        <div style={row}>
          <strong>最近运行</strong>
          <button type="button" className="dshp-btn" disabled={Boolean(busy) || history.length === 0} onClick={clearHistory}>清空历史</button>
        </div>
        {history.length === 0 ? <p className="dshp-mute">暂无记录</p> : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {history.slice(0, 20).map((entry, i) => (
              <li key={i}>
                {(entry.legacy ? '旧版' : (entry.mode || 'unknown')) + ' · ' + (entry.ok ? '成功' : ('失败 ' + (entry.code || ''))) + ' · ' + (entry.durationMs || 0) + 'ms' + (entry.outputChars ? ' · ' + entry.outputChars + ' 字符' : '')}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

export default PromptEnhancePanel
