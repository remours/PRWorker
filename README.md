# PRWorker

Repositori pribadi untuk otomatisasi tugas **PR.Social** yang terdiri dari dua bot dalam satu proyek:

- **`single-acc/` (Auto Task)** — Ekstensi browser Manifest V3 untuk mengerjakan task web `pr.social/tasks` (1 akun per platform: **Instagram, TikTok, X/Twitter, dan SoundCloud**).
- **`multi-acc/` (Auto Task Multi-Acc)** — Dashboard lokal + engine Playwright untuk menjalankan banyak akun **Instagram** sekaligus lewat **PR.Social Worker API v1** (`api.pr.social/api/v1`) tanpa perlu membuka web `pr.social/tasks`.

---

## Struktur Folder

```text
PRWorker/
├── single-acc/    # Ekstensi Chrome/Edge (Auto Task: IG, TikTok, X, SoundCloud)
├── multi-acc/     # Auto Task Multi-Acc (Backend + Dashboard + Playwright Worker)
├── setup.bat      # Instalasi & persiapan awal (cukup 1x di awal)
├── start.bat      # Menyalakan Multi-Acc harian
├── update.bat     # Menarik update terbaru dari GitHub
├── uninstall.bat  # Uninstall bot saja atau uninstall full (+ Node.js & Git)
└── .gitignore     # Melindungi .env, database SQLite, dan sesi/cookie login
```

---

## Kebutuhan Awal

- **Windows 10 / 11**
- **Microsoft Edge** atau **Google Chrome**
- **Git** — [git-scm.com/downloads](https://git-scm.com/downloads)
- **Node.js LTS (v20+)** — [nodejs.org](https://nodejs.org) *(bisa juga dipasang otomatis lewat `setup.bat` menggunakan `winget`)*

> **Penting:** Simpan folder `PRWorker` di luar OneDrive/Google Drive (misalnya `C:\PRWorker`) supaya file database SQLite tidak terkunci (`EPERM`).

---

## Cara Pasang (1x di Awal)

### 1. Clone Repositori
Buka **CMD / PowerShell**, lalu jalankan:
```bat
cd C:\
git clone https://github.com/remours/PRWorker.git
```

### 2. Jalankan Instalasi Awal (`setup.bat`)
Buka folder `C:\PRWorker` lalu klik 2x **`setup.bat`** dan pilih mode yang diinginkan:
- **`[1] Single-Acc saja`** — ringan, **tanpa perlu instal Node.js/npm/database**. Skrip mengecek kelengkapan ekstensi, menyalin path `single-acc` ke clipboard, dan bisa langsung membuka `edge://extensions`.
- **`[2] Keduanya (Single-Acc + Multi-Acc)`** — mengecek/memasang **Node.js LTS v20+** dan **Git**, menjalankan `npm install`, membuat `multi-acc\apps\backend\.env` dari `.env.example`, serta menjalankan `prisma generate` dan `prisma migrate`.

### 3. Pasang Ekstensi (`single-acc`)
1. Buka `edge://extensions` (atau `chrome://extensions`).
2. Aktifkan **Developer mode** (Mode pengembang).
3. Klik **Load unpacked**, lalu pilih (atau paste) folder `C:\PRWorker\single-acc`.
4. Login ke `pr.social`, Instagram, TikTok, X, dan SoundCloud di profil browser yang sama.

---

## Cara Menjalankan Harian

- **Single-Acc:** Buka tab `https://pr.social/tasks`, klik ikon **Auto Task** di toolbar browser, atur platform & kuota Follow per jam, lalu klik **Mulai Bot**.
- **Multi-Acc:** Klik 2x **`start.bat`**, lalu buka **`http://localhost:5173`**:
  1. **API Manager** → tempel API Key `prsa_...` dari `pr.social/worker/key`, pastikan **Simulator Mock = OFF**, simpan & uji koneksi.
  2. **Akun IG** → tautkan akun IG publik *(gunakan akun IG berbeda dari yang sudah ditautkan di web `pr.social/tasks`)*, lalu login lewat browser atau import cookies dan tunggu status **Terkonfirmasi**.
  3. **Layanan & Worker** → klik **Sinkronisasi layanan**, atur batas aman & concurrency (`1–2` untuk RAM 8 GB), lalu klik **Mulai bot**.

---

## Cara Update dari GitHub

Jika ada pembaruan kode dari laptop utama:
1. Matikan `start.bat` jika sedang berjalan (`Ctrl + C` → `Y`).
2. Klik 2x **`update.bat`** (otomatis `git pull origin main`, `npm install`, `generate`, dan `migrate` tanpa menghapus `.env`, database, atau cookie login).
3. Untuk **`single-acc`**, buka `edge://extensions` lalu klik tombol **Reload (↻)** pada ekstensi **Auto Task**.
4. Nyalakan lagi **`start.bat`** untuk **`multi-acc`**.

---

## Cara Uninstall

Klik 2x **`uninstall.bat`** lalu pilih:
- **[1] Uninstall Bot Saja** — menghapus `node_modules`, build, database `dev.db`, `.env`, cookie/profil IG (`data/`), shortcut Startup, serta opsi hapus folder `PRWorker` *(Node.js & Git tetap terpasang)*.
- **[2] Uninstall Full** — melakukan semua pembersihan bot + menghapus cache npm serta meng-uninstall **Node.js** dan **Git**.

*(Untuk `single-acc`, hapus manual lewat `edge://extensions` → **Remove** pada Auto Task.)*

---

## Catatan Keamanan & Optimasi

- File sensitif (`.env`, `*.db*`, `data/`, `node_modules/`) dikecualikan di `.gitignore` agar tidak pernah ter-upload ke GitHub.
- `multi-acc` sudah dikonfigurasi dengan **SQLite WAL mode** (lebih tahan mati listrik mendadak) dan batas default **`WORKER_CONCURRENCY=1` / `WORKER_MAX_CONTEXTS=2`** agar ringan di laptop RAM 8 GB.
