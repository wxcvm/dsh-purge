/**
 * 统一 JSON 响应（上游 dsh-purge-safe `lib/send-json.js`，Apache-2.0）。
 * 保留 `onFlushed` 回调：调用方要在响应真正写完后再释放资源时用得上。
 */
export function sendJson(response, status, payload, onFlushed) {
  response.writeHead(status, {
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(payload), () => {
    if (typeof onFlushed === "function") onFlushed();
  });
}
