/**
 * 联机后端入口占位（Cloudflare Pages Functions）。
 *
 * 这个目录不参与静态构建，Cloudflare 会把它识别为「同域名的后端」：
 *   functions/api/health.js  →  https://<你的域名>/api/health
 *
 * 以后做联机时，在这里加文件即可，和前端同一次 push、同一条链接一起上线：
 *   functions/api/room/create.js   → POST /api/room/create
 *   functions/api/ws.js            → WebSocket 房间（需配合 Durable Objects / KV / D1）
 *
 * 只部署静态站（GitHub Pages / Netlify 纯静态）时，这个目录会被忽略，不影响游戏运行。
 */
export async function onRequestGet() {
  const body = JSON.stringify({
    ok: true,
    service: 'ring-arena',
    time: new Date().toISOString(),
    hint: '后端已就绪，可在此扩展联机逻辑',
  });
  return new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
