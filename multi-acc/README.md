# Rhythm Studio — Official PR.Social Worker API v1 Automation

Local-first web dashboard, SQLite order queue, and multi-account Playwright + Companion Extension worker built for **[PR.Social Worker API v1](https://api.pr.social/api/v1)**.

- **Panduan Pemula (Bahasa Indonesia):** [GUIDE-ID.md](./GUIDE-ID.md) *(PC/Laptop + Android via Termux Ubuntu + Lemur/Quetta)*
- **Beginner Guide (English):** [GUIDE-EN.md](./GUIDE-EN.md) *(Desktop + Android via Termux Ubuntu + Lemur/Quetta)*
- **Video Walkthrough (1080p MP4 + English SRT):** [`docs/rhythm-studio-guide.mp4`](./docs/rhythm-studio-guide.mp4) · [`docs/rhythm-studio-guide.en.srt`](./docs/rhythm-studio-guide.en.srt)

---

## Highlights

- **PR.Social Worker API v1 Integration**: Supports `/services`, `/accounts/add`, `/accounts`, `/getOrders`, `/getOrder`, `/report`, `/ignore`, `/cancel`, `/health`.
- **Up to 500 Instagram Accounts**: Bulk link handles, sign in via Playwright Chrome/Edge or import session cookies, monitor confirmations, and view per-account server & local limits.
- **Safety Guardrails**: Configurable parallel concurrency, hourly/daily Follow and Like caps, human-like randomized delays, 10-minute assignment TTL auto-ignore margin, and automatic `Try Again Later` cooldown protection.
- **Three Execution Modes**: `hybrid`, `playwright` (Desktop Chrome/Edge), and `extension` (works with [`extension/`](./extension) on Desktop Chrome/Edge or Android Lemur/Quetta + Termux `proot-distro` Ubuntu).
- **Organic Light & Dark Forest UI**: React 18 + Tailwind CSS with Indonesian / English (`ID / EN`) toggle and secret-redacted CSV audit logs.

---

## Quick Start (Desktop)

```powershell
git clone https://github.com/patihrz/rhythm-studio.git
cd rhythm-studio
npm install
Copy-Item .env.example apps/backend/.env
npm run generate --workspace=apps/backend
npm run migrate
npm run dev
```

*(On Windows, keep the folder outside OneDrive — e.g. `C:\rhythm-studio` — and run commands from the repository root where `package.json` lives.)*

Open **`http://localhost:5173`** in your browser, paste your API key from [`pr.social/worker/key`](https://pr.social/worker/key) in **API Manager**, link and sign into your Instagram account(s) under **IG Accounts**, sync services, and press **Start worker**.

For complete step-by-step instructions for beginners (including **Android via Termux `proot-distro` Ubuntu + Lemur/Quetta** and update commands), read **[GUIDE-ID.md](./GUIDE-ID.md)** or **[GUIDE-EN.md](./GUIDE-EN.md)**.
