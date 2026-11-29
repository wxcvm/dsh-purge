/**
 * 并发名额的"挂起"状态。
 *
 * 问题：执行智能体回报 `waiting` / `blocked`（在等人给 key / VPS / 范围确认）时，
 * 它仍然占着并发名额。三个名额全被"等 key 的智能体"占住之后，主会话再派新活会被
 * 闸门直接拒绝 —— 明明没人在干活，却显示满了。
 *
 * 做法：这类回报把子会话挂起（park），占用统计里把它扣掉；回报 `ready` / `failed` /
 * `interrupted` 或子会话结束时解除挂起。挂起只影响"占几个名额"这一个数字，
 * 不改变运行状态、不结束会话、不发消息。
 *
 * 为什么单独一个文件：工具层写、面板层读，两边必须共用同一份 Map，
 * 否则会出现"工具说还有名额、面板说满了"。这里只放状态，零 host 依赖。
 */

/** 根会话 id → Set<子会话 id> */
const parked = new Map();

/** 挂起一个子会话；重复调用幂等。 */
export function parkAgent(rootId, childId) {
  if (rootId === undefined || rootId === null || childId === undefined || childId === null) return false;
  const key = String(rootId);
  const child = String(childId);
  let set = parked.get(key);
  if (!set) parked.set(key, set = new Set());
  if (set.has(child)) return false;
  set.add(child);
  return true;
}

/** 解除挂起；返回是否真的解除过。 */
export function unparkAgent(rootId, childId) {
  if (rootId === undefined || rootId === null || childId === undefined || childId === null) return false;
  const key = String(rootId);
  const set = parked.get(key);
  if (!set) return false;
  const removed = set.delete(String(childId));
  if (set.size === 0) parked.delete(key);
  return removed;
}

export function isParked(rootId, childId) {
  if (rootId === undefined || rootId === null || childId === undefined || childId === null) return false;
  return parked.get(String(rootId))?.has(String(childId)) === true;
}

/** 某个根会话当前挂起的子会话 id 列表（稳定顺序，便于测试与展示）。 */
export function parkedChildren(rootId) {
  if (rootId === undefined || rootId === null) return [];
  return [...(parked.get(String(rootId)) ?? [])].sort();
}

export function parkedCount(rootId) {
  return parkedChildren(rootId).length;
}

/** 清空某个根会话的挂起（释放全部名额时用）。 */
export function clearParked(rootId) {
  if (rootId === undefined || rootId === null) return 0;
  const key = String(rootId);
  const size = parked.get(key)?.size ?? 0;
  parked.delete(key);
  return size;
}

/** 测试用：清空全部。 */
export function resetParked() {
  parked.clear();
}

/** 哪些回报状态算"在等人"——只有这两种让出名额。 */
export const PARKING_STATUSES = Object.freeze(['waiting', 'blocked']);

export function statusParksSlot(status) {
  return PARKING_STATUSES.includes(String(status ?? '').trim().toLowerCase());
}
