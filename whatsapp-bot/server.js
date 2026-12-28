import "dotenv/config";
import express from "express";
import pino from "pino";
import fs from "node:fs";
import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from "@whiskeysockets/baileys";

const app = express();
const origins = new Set(["https://42-ai-admin.vercel.app", "https://42-ai.vercel.app"]);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && origins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: "32kb" }));

const PORT = Number(process.env.PORT || 3000);
const TOKEN = process.env.BOT_CONTROL_TOKEN || "";
const DATA = process.env.BOT_DATA_DIR || "./auth";
const log = pino({ level: "info" });
let sock = null, connected = false, connecting = false, pairingCode = null, lastError = null, reconnectTimer = null;
const digits = value => String(value || "").split("").filter(ch => ch >= "0" && ch <= "9").join("");
const allowed = new Set((process.env.ALLOWED_NUMBERS || "").split(",").map(digits).filter(Boolean));
const authHeader = (req, res, next) => {
  if (!TOKEN || req.get("authorization") !== "Bearer " + TOKEN) return res.status(401).json({ error: "Unauthorized" });
  next();
};

app.get("/health", (_req, res) => res.json({ ok: true, service: "42-ai-whatsapp-bot" }));
app.use("/api", authHeader);
app.get("/api/status", (_req, res) => res.json({
  connected, connecting, pairingCode: pairingCode || null, lastError,
  phone: sock?.user?.id?.split(":")[0] || null
}));
app.post("/api/pair", async (req, res) => {
  try {
    const phone = digits(req.body?.phone);
    if (phone.length < 8 || phone.length > 15) return res.status(400).json({ error: "Enter a valid international phone number, digits only." });
    if (connected) return res.status(409).json({ error: "A WhatsApp account is already connected. Disconnect it first." });
    await startSocket(phone);
    return res.json({ ok: true, message: "Pairing requested. Refresh status in a few seconds." });
  } catch (e) {
    lastError = e.message;
    connecting = false;
    return res.status(500).json({ error: e.message });
  }
});
app.post("/api/disconnect", async (_req, res) => {
  try {
    clearTimeout(reconnectTimer);
    if (sock) { await sock.logout().catch(() => {}); sock.end(undefined); }
    sock = null; connected = false; pairingCode = null; connecting = false;
    fs.rmSync(DATA, { recursive: true, force: true });
    return res.json({ ok: true });
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

async function askAI(message) {
  const key = process.env.AI_API_KEY;
  let base = process.env.AI_BASE_URL || "https://api.openai.com/v1";
  if (base.endsWith("/")) base = base.slice(0, -1);
  const model = process.env.AI_MODEL || "gpt-4o-mini";
  if (!key) return "42 AI is connected, but its AI reply provider has not been configured on the bot service yet.";
  const response = await fetch(base + "/chat/completions", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: process.env.AI_SYSTEM_PROMPT || "You are 42 AI, a helpful assistant." },
        { role: "user", content: message }
      ],
      temperature: 0.6
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || "AI provider request failed");
  return data.choices?.[0]?.message?.content || "I couldn't generate a response just now.";
}

async function startSocket(phone) {
  if (connecting) return;
  connecting = true; lastError = null;
  fs.mkdirSync(DATA, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(DATA);
  let version;
  try { ({ version } = await fetchLatestBaileysVersion()); } catch {}
  sock = makeWASocket({
    auth: state, logger: log.child({ level: "silent" }),
    ...(version ? { version } : {}),
    printQRInTerminal: false, browser: ["42 AI", "Chrome", "1.0.0"],
    markOnlineOnConnect: false, syncFullHistory: false
  });
  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", async update => {
    const { connection, lastDisconnect } = update;
    if (connection === "open") {
      connected = true; connecting = false; pairingCode = null; lastError = null;
      log.info("WhatsApp connected");
    }
    if (connection === "close") {
      connected = false; connecting = false;
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) {
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => startSocket().catch(e => { lastError = e.message; }), 3000);
      } else {
        lastError = "WhatsApp session logged out. Disconnect and pair again.";
      }
    }
  });
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const message of messages) {
      try {
        if (!message.message || message.key.fromMe) continue;
        const jid = message.key.remoteJid || "";
        if (jid.endsWith("@g.us") && process.env.IGNORE_GROUPS !== "false") continue;
        if (jid === "status@broadcast") continue;
        const number = digits(jid.split("@")[0].split(":")[0]);
        if (allowed.size && !allowed.has(number)) continue;
        const text = message.message.conversation || message.message.extendedTextMessage?.text || message.message.imageMessage?.caption || "";
        if (!text.trim()) continue;
        const answer = await askAI(text.slice(0, 12000));
        await sock.sendMessage(jid, { text: String(answer).slice(0, 4000) });
      } catch (e) { log.error({ err: e }, "message handler failed"); }
    }
  });
  if (phone && !state.creds.registered) {
    await new Promise(resolve => setTimeout(resolve, 1200));
    pairingCode = await sock.requestPairingCode(phone);
  }
}

app.listen(PORT, "0.0.0.0", () => log.info({ port: PORT }, "42 AI WhatsApp service ready"));
