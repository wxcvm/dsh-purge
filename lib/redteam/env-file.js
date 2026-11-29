/**
 * `.env` 解析：只做"把一段文本读成键值对"，不碰文件系统。
 *
 * 为什么单独一个文件：这段逻辑原本内联在 `redteam_preflight` 的读盘循环里，
 * 于是它同时承担了"读文件"和"解析格式"两件事，谁都没法单独测。
 * 抽出来以后，格式规则（认 `export`、剥行内注释、去引号）可以被单测钉住——
 * 这三条都是踩过坑的：不认 `export` 会把 `export FOFA_KEY=xxx` 读成空，
 * 不剥行内 `#` 会把注释当成 key 的一部分，请求直接 401。
 */

/** 一行 `KEY=value`，允许 `export ` 前缀与前后空白。 */
const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

/**
 * 解析 `.env` 文本。
 * @param {string} text
 * @returns {{ key: string, value: string }[]} 按出现顺序；空值行被丢弃。
 */
export function parseEnvText(text) {
  const rows = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = ENV_LINE.exec(line);
    if (match === null) continue;
    const key = match[1];
    let raw = match[2].trim();
    // 引号包起来的值里 `#` 是内容，不是注释。
    if (!/^["']/.test(raw)) raw = raw.replace(/\s+#.*$/, '');
    const value = raw.replace(/^["']|["']$/g, '').trim();
    if (value === '') continue;
    rows.push({ key, value });
  }
  return rows;
}

/**
 * 把解析结果并入目标环境：已有非空值不覆盖（进程环境优先于 `.env`）。
 * @param {Record<string, string>} env 会被就地修改
 * @param {{ key: string, value: string }[]} rows
 * @returns {string[]} 本次真正写入的 key
 */
export function mergeEnvRows(env, rows) {
  const written = [];
  for (const { key, value } of rows) {
    if (env[key] === undefined || env[key] === '') {
      env[key] = value;
      written.push(key);
    }
  }
  return written;
}
