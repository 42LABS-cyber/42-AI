# 42 AI WhatsApp MD service

This is a separate, persistent Node.js service. It is not a Vercel serverless function.

## Deploy on Railway

1. Create a Railway project from this GitHub repository.
2. Set the service root directory to `/whatsapp-bot`.
3. Add a persistent volume mounted at `/data` (the WhatsApp linked-device credentials are stored under `/data/auth`).
4. Set these service variables:
   - `BOT_CONTROL_TOKEN`: a long random secret (32+ random bytes).
   - `BOT_DATA_DIR=/data/auth`
   - `IGNORE_GROUPS=true`
   - `AI_BASE_URL=https://api.openai.com/v1` (or your compatible provider endpoint)
   - `AI_API_KEY`: a provider API key, stored only in Railway variables.
   - `AI_MODEL`: the exact model ID supported by that provider.
   - `AI_SYSTEM_PROMPT`: optional instructions for 42 AI.
   - `ALLOWED_NUMBERS`: optional comma-separated allow-list; leave empty to accept direct messages from anyone.
5. Deploy and copy the service's HTTPS public URL.
6. Open the 42 AI Admin Control Center → WhatsApp Bot. Enter the service URL and the exact `BOT_CONTROL_TOKEN`, then connect.
7. Enter the phone number in international format, digits only (Zimbabwe: 2637XXXXXXXX), and generate the pairing code.
8. On the phone: WhatsApp → Linked devices → Link a device → Link with phone number instead. Enter the code shown in Admin.

## Important

- Keep the Railway volume attached. Without persistent storage, a restart can lose the linked-device session.
- Never commit `BOT_CONTROL_TOKEN`, provider API keys, or the contents of `/data/auth` to GitHub.
- The bot uses an unofficial WhatsApp Web multi-device library. This is not the official WhatsApp Business Platform; automation may be restricted by WhatsApp and is not guaranteed.
- Use a dedicated number you control, not your primary personal account. Do not use the bot for bulk or unsolicited messaging.
- The default configuration ignores groups. Set `ALLOWED_NUMBERS` to restrict which direct-message senders receive responses.
- AI replies use an OpenAI-compatible `/chat/completions` endpoint. The AI provider key must be configured on the persistent service; the existing 42 AI provider vault is not automatically shared with this service.
- Health check: `GET /health`. Admin API requires `Authorization: Bearer <BOT_CONTROL_TOKEN>`.
