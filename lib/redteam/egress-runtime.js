/**
 * egress 运行时单例。
 *
 * 工具面（tools.js）与界面（client.js）必须看到**同一个** controller，
 * 否则「在面板上关掉」不会影响「智能体发起的请求」。
 *
 * 单例只创建一次；进程退出时若还接管着 harness 的 dispatcher，
 * 这里不做异步清理——`redteam_egress_set action=stop` 是唯一的解除路径，
 * 而 `stop()` 本身幂等。
 */
import { createEgressController } from './egress-controller.js'

let instance = null
let seq = 0
const ring = []

/** 最近的 egress 事件（供面板展示，最多 100 条）。 */
export function egressEvents() {
  return ring.slice()
}

/** 取得（必要时创建）进程级 controller。 */
export function egressRuntime() {
  if (instance !== null) return instance
  instance = createEgressController({
    onEvent: (event) => {
      ring.push({ seq: ++seq, ...event })
      if (ring.length > 100) ring.shift()
    },
  })
  return instance
}

/** 仅测试使用：丢弃单例，让下一次 egressRuntime() 重新创建。 */
export function resetEgressRuntimeForTest() {
  instance = null
  ring.length = 0
  seq = 0
}

export default { egressRuntime, egressEvents, resetEgressRuntimeForTest }
