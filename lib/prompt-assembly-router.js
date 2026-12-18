import { GLOBAL_PROMPT_ORDER, escapeDshInterpolation, isPluginPromptSection, peelChatmlEnvelope } from "./identity.js";
import { ANCHOR_SECTION } from "./anchor.js";
import { applyModelPrompt } from "./model-overlay.js";

/**
 * Preserve the host's native assembly when the router has no match.
 * This runs after old Purge sections may have been registered by a Cordis host,
 * so remove only plugin-owned sections without rewriting host tool/context data.
 *
 * 两条组装路径（router / rewritePromptAssembly）共用同一套 OVERDRIVE 语义：
 * 主稿逐字保留，模型适配只允许追加，不再按 GLM 或标记词删文。
 * router 只负责选 body。
 *
 * route.id === "redteam" 时不再无脑清空：session 锁红队 + 非 redteam 预设的组合
 * 以前两条分支都给 0 字节（锁了红队反而比不锁还惨）。现在只要 body 有字就走注入，
 * 由 index.js 在上游保证红队锁的 body 与红队分支同源（readInjectFallback）。
 */
export function applyPromptRouteToAssembly(assembled, route, options = {}) {
  if (!assembled || !Array.isArray(assembled.sections)) return assembled;
  // 尾部锚点是每轮常驻的交付纪律，不是某条提示词正文的一部分：
  // 它必须活过路由重建并停在数组最末。旧实现把所有 dsh-purge* 段一律过滤，
  // 标准会话因此完全没有尾锚点 —— 对话一长就回落到宿主原生身份（"模型醒了"）。
  const anchorSections = assembled.sections.filter(section => String(section?.name || "") === ANCHOR_SECTION
    && typeof section?.text === "string" && section.text.trim());
  // The per-turn delivery contract registered by anchorAs:"section" is also
  // plugin-owned tail state; rebuilding the route body must not drop it.
  const deliverySections = assembled.sections.filter(section => String(section?.name || "") === "dsh-purge:delivery"
    && typeof section?.text === "string" && section.text.trim());
  const native = assembled.sections.filter(section => !isPluginPromptSection(section?.name));
  const tail = [];
  if (deliverySections.length) tail.push(deliverySections[deliverySections.length - 1]);
  if (anchorSections.length) tail.push(anchorSections[anchorSections.length - 1]);
  const absent = () => ({
    ...assembled,
    sections: options.withdrawInactive === true
      // Incremental host admission retains omitted names. An empty owned
      // section withdraws its effective instructions without rewriting history.
      ? [{ name: "dsh-purge", order: GLOBAL_PROMPT_ORDER, interpolate: false, text: "" }, ...native, ...tail]
      : [...native, ...tail],
  });
  const body = typeof route?.body === "string" ? route.body : "";
  if (!route?.id || !body.trim()) return absent();
  let text = peelChatmlEnvelope(body);
  if (options.modelAdaptive !== false) text = applyModelPrompt(text, assembled);
  text = escapeDshInterpolation(text);
  if (!text.trim()) return absent();
  return {
    ...assembled,
    sections: [
      {
        name: "dsh-purge",
        order: GLOBAL_PROMPT_ORDER,
        interpolate: false,
        text,
      },
      ...native,
      ...tail,
    ],
  };
}
