# Rhythm Studio User Guide (Plain-English Beginner Guide)

**Rhythm Studio** is a local control dashboard and automation engine built for the official **PR.Social Worker API v1**.
Whereas a single-browser extension works inside the PR.Social website for one session, **Rhythm Studio** lets you paste one `prsa_...` API key, link up to **500 Instagram accounts**, set per-hour and per-day safety limits, and monitor live earnings from your Windows/macOS/Linux computer or Android device.

> A Full HD video walkthrough is included in this repository at [`docs/rhythm-studio-guide.mp4`](./docs/rhythm-studio-guide.mp4) with English captions at [`docs/rhythm-studio-guide.en.srt`](./docs/rhythm-studio-guide.en.srt).

---

## Part 1 — Using Rhythm Studio on Desktop (Windows, macOS, Linux)

### Step 1: What You Need First
1. **Node.js 20 or newer**: download from [https://nodejs.org](https://nodejs.org) (choose **LTS**) and install with default options.
2. **Git** *(optional, required if you want `git clone` and `git pull`)*: download from [https://git-scm.com/downloads](https://git-scm.com/downloads).
3. **Google Chrome** or **Microsoft Edge** installed on your computer.
4. **Your PR.Social API Key**: open [https://pr.social/worker/key](https://pr.social/worker/key) and copy the token starting with `prsa_...` (keep this private!).

### Step 2: Download & Open the Folder
> **Important on Windows:** Avoid placing the folder inside **OneDrive** (OneDrive syncing can lock SQLite files). Extract to a clean local path like `C:\rhythm-studio`, and make sure your terminal is opened in the **root folder** containing `package.json` (**not** inside the `apps` subfolder).

- **Option A (ZIP archive):** download the latest `rhythm-studio-v1.0.0.zip` and extract it to `C:\rhythm-studio`. *(Verify checksum in PowerShell: `Get-FileHash -Algorithm SHA256 .\rhythm-studio-v1.0.0.zip`.)*
- **Option B (Git):**
  ```powershell
  cd C:\
  git clone https://github.com/patihrz/rhythm-studio.git
  cd rhythm-studio
  ```

### Step 3: Install Packages & Start Locally
Open **PowerShell** / **CMD** (Windows) or **Terminal** (macOS/Linux) inside the root `rhythm-studio` folder and run:

- **Windows PowerShell:**
  ```powershell
  npm install
  Copy-Item .env.example apps/backend/.env
  npm run generate --workspace=apps/backend
  npm run migrate
  npm run dev
  ```
- **Windows CMD:** replace line 2 with `copy .env.example apps\backend\.env`.
- **macOS / Linux:** replace line 2 with `cp .env.example apps/backend/.env`.

Wait until the terminal shows the backend running on port `3000` and the dashboard on **`http://localhost:5173`**. Keep this terminal window open while the worker runs.

> To start again on future days, open a terminal in `rhythm-studio` and run `npm run dev` (press `Ctrl + C` to stop).

### Step 4: Connect Your API Key & Start Your First Tasks
1. Open Chrome or Edge and visit **`http://localhost:5173`**.
2. Go to **API Manager**:
   - Paste your `prsa_...` API key.
   - Make sure **Offline Simulator Mode** is turned **OFF**.
   - Click **Save configuration**, then click **Test live connection** to confirm it says **Connected**.
3. Go to **IG Accounts**:
   - Click **+ Link accounts** and add your Instagram username(s) (for example `@your_ig_handle`). *(API accounts live under [`https://pr.social/worker/accounts`](https://pr.social/worker/accounts), which is separate from the manual web task page `pr.social/tasks`.)*
   - Sign in by clicking **Browser login** (log into Instagram in the Chrome/Edge window that opens) **or** paste session cookies using **Import cookies** until status says **Logged in**.
   - New Instagram accounts must complete PR.Social confirmation before receiving orders. Click **Check confirmation** and keep the worker running until the **Confirmation** column changes to **Confirmed**.
4. Go to **Services** and click **Sync services** to load active **Follow on Instagram** and **Like on Instagram** jobs.
5. Go to **Worker & Quotas**, verify your hourly/daily limits and pacing delays, click **Save all settings**, and press **Start worker**.

You can track pulled/settled jobs under **API Orders**, view live charts on **Dashboard**, and switch between Light and Dark Forest themes under **Settings**.

### Updating to the Latest Version (`git clone` installs)
Stop the running terminal (`Ctrl + C`), then in the root `rhythm-studio` folder run:
```powershell
git pull origin main
npm install
npm run generate --workspace=apps/backend
npm run migrate
npm run dev
```

---

## Part 2 — Using Rhythm Studio on Android (Termux Ubuntu + Lemur / Quetta)

Prisma's SQLite engine requires standard Linux (`glibc`) binaries and **cannot run directly in native Android Termux** (`Prisma detected unknown OS "android"`). The reliable, root-free way on Android is running Rhythm Studio inside **Ubuntu via `proot-distro` in Termux**, paired with the **Rhythm Studio Companion extension (`extension/`)** inside **Lemur** or **Quetta Browser**.

### Method 1: Run Directly on Your Android Phone

#### A. Install Termux (from F-Droid, NOT Google Play)
1. Install **Termux** from **[F-Droid](https://f-droid.org/packages/com.termux/)** *(the Google Play build is outdated)*.
2. Install **Lemur Browser** *(recommended for loading unpacked local extensions in Developer Mode)* or **Quetta Browser** from Google Play.

#### B. Install Ubuntu (`proot-distro`) inside Termux
Open **Termux** and run:
```bash
termux-setup-storage
pkg update -y && pkg upgrade -y
pkg install proot-distro -y
proot-distro install ubuntu
proot-distro login ubuntu
```
*(Tap **Allow** when Android asks for storage permission, and type `y` + Enter if prompted by `pkg`. Make sure your phone has at least 1 GB of free internal storage.)*

> **If `proot-distro install ubuntu` fails with `failed download`:**
> Clear the partial cache and retry, or install **Debian** instead (smaller & lighter download; all `apt`, Node.js, and Prisma commands below work identically):
> ```bash
> proot-distro clear-cache
> proot-distro install debian
> proot-distro login debian
> ```

#### C. Install Node.js 20, Git, and Rhythm Studio inside Ubuntu
Once the prompt shows `root@localhost:~#`, run:
```bash
apt update && apt install -y curl git openssl ca-certificates
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs
```
Then clone and initialize Rhythm Studio:
```bash
cd ~
git clone https://github.com/patihrz/rhythm-studio.git
cd rhythm-studio
npm install
cp .env.example apps/backend/.env
npm run generate --workspace=apps/backend
npm run migrate
```
Copy `extension/` to your phone's **Download** folder so the mobile browser can pick it up easily:
```bash
mkdir -p /sdcard/Download/rhythm-extension
cp -r ~/rhythm-studio/extension/* /sdcard/Download/rhythm-extension/
```

#### D. Start the Server inside Ubuntu Termux
Inside Ubuntu (`~/rhythm-studio`), run:
```bash
npm run dev:backend &
npm run dev:frontend
```
*(In Android's Termux notification shade, tap **Acquire wakelock** and set Termux battery optimization to **Unrestricted** so Android does not kill the server in the background.)*

> **To start again next time:** open Termux → `proot-distro login ubuntu` → `cd ~/rhythm-studio` → `npm run dev:backend &` → `npm run dev:frontend`. *(To stop: `Ctrl + C` then `pkill -f node`.)*

#### E. Load the Companion Extension in Lemur / Quetta
- Video walkthroughs: [Lemur Browser Extensions Guide](https://www.youtube.com/watch?v=j2BoBT5u_eU) | [Quetta Browser Extensions Guide](https://www.youtube.com/watch?v=7b9DHwffgj4)

1. Open **Lemur Browser** (or **Quetta**) → **Extensions** → enable **Developer mode** → load **`Download/rhythm-extension`** *(or zip that folder if the browser asks for a `.zip` file)*.
2. Open a tab and sign into **`https://www.instagram.com`** with the account you want to use.
3. Open another tab to **`http://localhost:5173`**:
   - Paste your `prsa_...` key in **API Manager**, disable Mock Mode, save, and test connection.
   - Link your Instagram handle in **IG Accounts**.
   - Sync services under **Services**.
   - In **Worker & Quotas**, switch **Browser execution mode** to **`extension`**, save settings, confirm **Rhythm Companion** shows **Connected** to `localhost:3000`, and click **Start worker**.

---

### Method 2: Remote Control from Android / iPhone (Engine on PC or VPS)
If Rhythm Studio is running on your home PC or a VPS:
1. Connect your phone and PC to the **same Wi-Fi** (or use **Tailscale / Cloudflare Tunnel** remotely).
2. Open `http://<PC-IP>:5173` on your phone browser (Safari/Chrome) to start, pause, stop, or inspect orders and quotas anytime.

---

## Beginner FAQ & Troubleshooting

- **`[vite] http proxy error ... ECONNREFUSED`?**
  The frontend (`5173`) is up, but the backend (`3000`) is not running or crashed. Run `npm run dev:backend` from the repository root to inspect the exact backend error (usually a missing `apps/backend/.env` or uninitialized Prisma client).
- **`@prisma/client did not initialize yet`?**
  Make sure your terminal is in the root `rhythm-studio` folder (not `apps/`), then run:
  ```bash
  npm run generate --workspace=apps/backend
  npm run migrate
  ```
- **`Could not parse schema engine response ... "/data/data" is not valid JSON` on Termux?**
  You ran Prisma directly inside native Termux instead of inside `proot-distro` Ubuntu. Follow **Part 2 (Steps B & C)** to enter `proot-distro login ubuntu` first.
- **`Waiting for cache lock ... lock-frontend` in Termux?**
  Another `pkg`/`apt` process is still open. Press `Ctrl + C`, run `pkill -f apt && pkill -f dpkg && dpkg --configure -a`, then re-run `pkg install`.
- **`failed download` during `proot-distro install ubuntu` in Termux?**
  Usually caused by an interrupted download or corrupted cache. Ensure at least 1 GB free storage, run `pkg update -y && pkg upgrade -y` and `proot-distro clear-cache`, then retry `proot-distro install ubuntu` — or switch to the lighter Debian container (`proot-distro install debian` then `proot-distro login debian`).
- **Why does the worker pull 0 orders even though my IG account says Logged in?**
  1. Check [`https://pr.social/worker/accounts`](https://pr.social/worker/accounts) to verify the handle is linked (not `unlinked`).
  2. Make sure **Confirmation** is **Confirmed** (click **Check confirmation**, ensure **Services** are synced, and start the worker).
- **Why does Test live connection fail?**
  Double-check that your full `prsa_...` key from `https://pr.social/worker/key` has no extra spaces and **Offline Simulator Mode** is turned OFF.
- **Keep secrets safe:** Never share your `apps/backend/.env`, `dev.db`, or real `prsa_...` key with anyone.
