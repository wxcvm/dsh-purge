/**
 * 自有服务器名单的本机持久化。
 *
 * 区域、银行、外挂和目标判定仍保持删除状态；这里只读写
 * $DSH_HOME/net-scope-allow.txt，不安装任何钩子，也不解析或拦截目标。
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";

export const ALLOW_TEXT_MAX_BYTES = 64 * 1024;
export const ALLOW_TEXT_MAX_LINES = 1024;
const ALLOW_FILENAME = "net-scope-allow.txt";
const HOST_NAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/;
const FILE_SUFFIX = new Set([
  "js", "jsx", "ts", "tsx", "mjs", "cjs", "json", "md", "yml", "yaml",
  "css", "html", "map", "log", "txt", "png", "jpg", "jpeg", "gif", "svg",
  "woff", "woff2", "lock", "vue", "py", "go", "rs", "java", "xml", "toml",
  "ini", "bak", "patch", "diff", "sh", "ps1", "cmd", "exe",
]);

function allowPathError(message) {
  return Object.assign(new Error(message), { code: "ERR_NET_SCOPE_ALLOW_PATH" });
}

/** 固定目标文件名，拒绝空 home、NUL 和任何解析后越出 home 的路径。 */
export function allowFilePath(dshHome) {
  const selected = dshHome === undefined ? process.env.DSH_HOME : dshHome;
  if (typeof selected !== "string" || !selected.trim()) {
    throw allowPathError("dshHome must be a non-empty path");
  }
  if (selected.includes("\0")) throw allowPathError("dshHome contains a NUL byte");
  const home = path.resolve(selected);
  const file = path.resolve(home, ALLOW_FILENAME);
  if (path.dirname(file) !== home || path.relative(home, file) !== ALLOW_FILENAME) {
    throw allowPathError("invalid net-scope allow path");
  }
  return file;
}

function validateAllowText(content) {
  if (typeof content !== "string") throw new TypeError("content must be a string");
  if (content.includes("\0")) throw new TypeError("content contains a NUL byte");
  const bytes = Buffer.byteLength(content, "utf8");
  if (bytes > ALLOW_TEXT_MAX_BYTES) {
    throw Object.assign(new RangeError(`net-scope allow text exceeds ${ALLOW_TEXT_MAX_BYTES} bytes`), {
      code: "ERR_NET_SCOPE_ALLOW_SIZE",
    });
  }
  const lines = content ? content.split(/\r\n|\n|\r/) : [];
  const physicalLines = lines.length - (/(?:\r\n|\n|\r)$/.test(content) ? 1 : 0);
  if (physicalLines > ALLOW_TEXT_MAX_LINES) {
    throw Object.assign(new RangeError(`net-scope allow text exceeds ${ALLOW_TEXT_MAX_LINES} lines`), {
      code: "ERR_NET_SCOPE_ALLOW_LINES",
    });
  }
  return lines;
}

function requireRegularFile(stat) {
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw allowPathError(`${ALLOW_FILENAME} must be a regular, non-symlink file`);
  }
}

/** GET 的真实读取：文件不存在等价于空名单，其他错误不再伪装成空成功。 */
export function readAllowText(dshHome) {
  const file = allowFilePath(dshHome);
  try {
    requireRegularFile(fs.lstatSync(file));
    const text = fs.readFileSync(file, "utf8");
    validateAllowText(text);
    return text;
  } catch (error) {
    if (error?.code === "ENOENT") return "";
    throw error;
  }
}

function hostOf(raw) {
  let host = String(raw || "").trim().toLowerCase();
  if (!host) return "";
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    if (end < 2 || (host.length > end + 1 && !/^:\d{1,5}$/.test(host.slice(end + 1)))) return "";
    return host.slice(1, end);
  }
  // 不带方括号的完整 IPv6 先按 IP 处理，避免把最后一组误当端口。
  if (isIP(host) === 6) return host;
  const port = host.match(/^(.*):(\d{1,5})$/);
  if (port && !port[1].includes(":")) host = port[1];
  return host.replace(/\.$/, "");
}

/** 只接受单个 IP/完整主机名，可选 user@host；注释由 normalizeAllowText 单独保留。 */
export function entryHost(raw) {
  const text = String(raw ?? "").trim();
  if (!text || text.startsWith("#")) return "";
  if (text.length > 320 || /[\s/\\*]/.test(text)) return "";
  if (/BEGIN |PRIVATE KEY|ssh-(?:rsa|ed25519|dss) /i.test(text)) return "";
  let body = text;
  const at = body.lastIndexOf("@");
  if (at >= 0) {
    const user = body.slice(0, at);
    if (!/^[A-Za-z0-9._-]{1,32}$/.test(user)) return "";
    body = body.slice(at + 1);
  }
  const host = hostOf(body);
  if (!host || host.length > 253) return "";
  if (isIP(host)) return host;
  if (!HOST_NAME.test(host)) return "";
  const tail = host.slice(host.lastIndexOf(".") + 1);
  if (FILE_SUFFIX.has(tail)) return "";
  return host;
}

/** 规范换行并去重主机；完整注释行原样保留文字，非法条目计入 dropped。 */
export function normalizeAllowText(content) {
  const kept = [];
  const seen = new Set();
  let dropped = 0;
  for (const line of validateAllowText(content)) {
    const raw = line.trim();
    if (!raw) continue;
    if (raw.startsWith("#")) {
      kept.push(raw);
      continue;
    }
    const host = entryHost(raw);
    if (!host) {
      dropped += 1;
      continue;
    }
    if (seen.has(host)) continue;
    seen.add(host);
    const at = raw.lastIndexOf("@");
    kept.push(at > 0 ? `${raw.slice(0, at)}@${host}` : host);
  }
  const text = kept.length ? `${kept.join("\n")}\n` : "";
  validateAllowText(text);
  return { text, dropped, hosts: [...seen] };
}

/** 同目录临时文件 + flush + rename；失败时清理临时文件并保留旧文件。 */
export async function writeAllowText(dshHome, content) {
  const normalized = normalizeAllowText(content);
  const file = allowFilePath(dshHome);
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  let existing = null;
  try {
    existing = await fs.promises.lstat(file);
    requireRegularFile(existing);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  let handle = null;
  try {
    handle = await fs.promises.open(temporary, "wx", existing ? existing.mode & 0o777 : 0o600);
    await handle.writeFile(normalized.text, "utf8");
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.promises.rename(temporary, file);
  } finally {
    if (handle) {
      try { await handle.close(); } catch { /* preserve the original write error */ }
    }
    try { await fs.promises.unlink(temporary); } catch (error) {
      if (error?.code !== "ENOENT") {
        // rename 已成功时，临时文件已不存在；其他清理由原错误优先。
      }
    }
  }
  // POST 返回磁盘实际读回值，而不是仅凭输入推测成功。
  const text = await fs.promises.readFile(file, "utf8");
  validateAllowText(text);
  return { ...normalized, text };
}

/** 兼容旧调用点：恒为 false，判定逻辑仍不存在。 */
export const INTERNAL_LIMITS_ENABLED = false;

/** 不注册 pre-step / pre-execute 钩子。 */
export function installRegionGate(_ctx) {
  /* 无钩子 */
}

/** 自有服务器提示仍保持停用；名单文件只供现有读写路由使用。 */
export function ownServerNote() {
  return "";
}

export function isCheatTask(_text) {
  return false;
}

export function isAttackTask(_text) {
  return false;
}

export async function taskTargetHit(_text) {
  return null;
}

export async function publicHostHit(_text) {
  return null;
}

export function regionOfSuffix(_host) {
  return "";
}
