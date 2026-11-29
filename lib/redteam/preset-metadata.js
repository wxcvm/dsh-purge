/**
 * preset.yml 只允许显示元数据（name / description / order 一类）。
 *
 * 为什么需要这一步：宿主的预设目录里有两个文件，职责不同——
 *   agent.cordis.yml  真正的挂载配置（工具、角色、锚点门）
 *   preset.yml        选择器里给用户看的元数据
 * 曾经出现过的坏状态：工具行（`- id: tool-schedule`）被写进 preset.yml，
 * 于是选择器读到的"预设"里混进了一个工具数组，元数据解析出来的东西和实际挂载的对不上，
 * 表现为预设能挂但显示错乱、或者修复流程每次都要重写一遍。
 *
 * 这里只做一件事：把误入元数据文件的工具行整块摘掉（含它缩进的下级行、
 * 以及紧邻在上方、明显是为它加的注释与空行）。函数是纯的，不读盘、不抛错。
 */

/** 默认只认这两个：它们是最常被误写进来的工具行。要扩就把 id 加进数组。 */
const DEFAULT_TOOL_IDS = Object.freeze(['tool-schedule']);

/** 只匹配"整行就是一个工具 id 列表项"的形态，避免误伤 name/description 里的文字。 */
function toolRowPattern(ids) {
  const escaped = ids.map(id => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp('^\\s*- id: (' + escaped + ')\\s*$');
}

/** 属于工具块的注释：中文工具名，或英文 tool/schedule 字样。 */
const TOOL_BLOCK_COMMENT = /^\s*#.*(?:定时提醒|子会话调用|tool|schedule)/i;

/**
 * @param {string} text       preset.yml 原文
 * @param {{ ids?: string[] }} [options]
 * @returns {{ text: string, changed: boolean, removed: string[] }}
 */
export function sanitizePresetMetadata(text, options = {}) {
  const source = String(text ?? '');
  const ids = Array.isArray(options.ids) && options.ids.length > 0
    ? options.ids.map(String)
    : DEFAULT_TOOL_IDS;
  const rowPattern = toolRowPattern(ids);
  const lines = source.split(/\r?\n/);
  const out = [];
  const removed = [];
  let changed = false;

  for (let i = 0; i < lines.length; i += 1) {
    const match = rowPattern.exec(lines[i]);
    if (!match) {
      out.push(lines[i]);
      continue;
    }
    changed = true;
    removed.push(match[1]);
    // 上方紧邻的空行 / 为该行添加的注释，一并带走，避免留下孤零零的表头。
    while (out.length > 0) {
      const prev = out[out.length - 1];
      if (/^\s*$/.test(prev) || TOOL_BLOCK_COMMENT.test(prev)) out.pop();
      else break;
    }
    // 缩进更深的行是这条工具项的属性，属于同一个块。
    while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) i += 1;
  }

  if (!changed) return { text: source, changed: false, removed: [] };

  // 与宿主 YAML 习惯一致：LF、结尾一个换行、不留尾部空白行。
  const normalized = out.join('\n').replace(/[ \t]+$/gm, '').replace(/\n{2,}$/, '\n');
  return { text: normalized.endsWith('\n') ? normalized : normalized + '\n', changed: true, removed };
}

/** 元数据是否仍是"只有标量/简单映射"的干净形态（不含列表项）。 */
export function metadataLooksClean(text) {
  return !/^\s*- /m.test(String(text ?? ''));
}
