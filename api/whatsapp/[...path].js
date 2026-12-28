export default async function handler(req, res) {
  const base = (process.env.WHATSAPP_BOT_URL || "").replace(/\\/+$/, "");
  const token = process.env.WHATSAPP_BOT_CONTROL_TOKEN || "";
  if (!base || !token) return res.status(503).json({ error: "42 AI pairing gateway is not configured yet." });

  // Vercel catch-all params can be absent on some rewrites; fall back to the request URL.
  let parts = Array.isArray(req.query?.path)
    ? req.query.path
    : (typeof req.query?.path === "string" ? [req.query.path] : []);
  if (!parts.length) {
    const pathname = new URL(req.url || "/", "https://42-ai.vercel.app").pathname;
    const suffix = pathname.replace(/^\\/api\\/whatsapp\\/?/, "");
    parts = suffix ? suffix.split("/").filter(Boolean) : [];
  }
  const route = "/" + parts.map(part => decodeURIComponent(String(part))).join("/");
  const allowed = new Set(["/health", "/api/status", "/api/pair", "/api/disconnect"]);
  if (!allowed.has(route)) return res.status(404).json({ error: "Unknown pairing endpoint.", receivedPath: route });
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });

  try {
    const upstream = await fetch(base + route, {
      method: req.method,
      headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
      ...(req.method === "POST" ? { body: JSON.stringify(req.body || {}) } : {})
    });
    const body = await upstream.text();
    res.status(upstream.status).setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json");
    return res.send(body);
  } catch {
    return res.status(502).json({ error: "Could not reach the 42 AI WhatsApp service. The bot backend may still be deploying." });
  }
}
