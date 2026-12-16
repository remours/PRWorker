# Panduan Pakai Rhythm Studio (Bahasa Indonesia — Ramah Pemula)

**Rhythm Studio** adalah aplikasi kontrol lokal resmi untuk **PR.Social Worker API v1**.
Kalau **Rhythm Extension** (ekstensi IG) bekerja langsung di halaman web PR.Social untuk 1 akun browser, **Rhythm Studio** seperti mesin studio pusat: kamu cukup menaruh 1 kunci API PR.Social (`prsa_...`) lalu bisa menghubungkan banyak akun Instagram sekaligus (hingga 500 akun), mengatur batas aman per jam/per hari, dan memantau penghasilan secara otomatis di laptop/PC maupun HP Android.

> Video panduan lengkap juga tersedia di repo ini: [`docs/rhythm-studio-guide.mp4`](./docs/rhythm-studio-guide.mp4) (dengan subtitle [`docs/rhythm-studio-guide.en.srt`](./docs/rhythm-studio-guide.en.srt)).

---

## Bagian 1 — Cara Pakai di Laptop / PC (Windows, macOS, Linux)

### Langkah 1: Siapkan Bahan Utama
1. **Node.js versi 20 ke atas**: unduh di [https://nodejs.org](https://nodejs.org) (pilih tombol **LTS**), lalu install seperti aplikasi biasa (*Next → Next → Finish*).
   - Video YouTube: [Cara Install Node.js & NPM di Windows — WAGONEPC](https://www.youtube.com/watch?v=fz0L7uB0ROQ)
2. **Git** *(opsional, jika mau pakai `git clone` dan `git pull`)*: unduh di [https://git-scm.com/downloads](https://git-scm.com/downloads).
   - Video YouTube: [Cara Install Git di Windows & Clone Repo — Develobe Academy](https://www.youtube.com/watch?v=3gM7q_gBuHY)
3. **Google Chrome** atau **Microsoft Edge**: pastikan sudah terpasang di laptop.
4. **Kunci API PR.Social**: buka [https://pr.social/worker/key](https://pr.social/worker/key), lalu salin kode yang diawali `prsa_...` (simpan baik-baik, jangan dibagikan ke orang lain).

### Langkah 2: Unduh & Buka Folder Rhythm Studio
> **Penting untuk pengguna Windows:** jangan taruh folder di dalam **OneDrive** (karena sinkronisasi OneDrive sering mengunci file database SQLite). Taruh di folder luar yang sederhana seperti `C:\rhythm-studio`, dan pastikan terminal dibuka di **folder utama** yang langsung berisi `package.json` (**bukan** di subfolder `apps`).

- **Cara A (Pakai `.zip`):** unduh file `rhythm-studio-v1.0.0.zip` terbaru lalu ekstrak ke `C:\rhythm-studio`. Cek keaslian di PowerShell dengan `Get-FileHash -Algorithm SHA256 .\rhythm-studio-v1.0.0.zip`.
- **Cara B (Pakai Git):**
  ```powershell
  cd C:\
  git clone https://github.com/patihrz/rhythm-studio.git
  cd rhythm-studio
  ```

### Langkah 3: Pasang & Nyalakan Aplikasi
Buka **PowerShell** / **CMD** (Windows) atau **Terminal** (macOS/Linux) di folder utama `rhythm-studio`, lalu jalankan berurutan:

- **Windows PowerShell:**
  ```powershell
  npm install
  Copy-Item .env.example apps/backend/.env
  npm run generate --workspace=apps/backend
  npm run migrate
  npm run dev
  ```
- **Windows CMD:** ganti baris ke-2 menjadi `copy .env.example apps\backend\.env`.
- **macOS / Linux:** ganti baris ke-2 menjadi `cp .env.example apps/backend/.env`.

Tunggu sebentar sampai terminal menampilkan backend aktif di port `3000` dan frontend di **`http://localhost:5173`**. Jangan tutup jendela terminal ini selama bot berjalan.

> Untuk menyalakan ulang di hari berikutnya, cukup masuk ke folder `rhythm-studio` dan jalankan `npm run dev`. Untuk menghentikan bot, tekan `Ctrl + C`.

### Langkah 4: Hubungkan API Key & Akun Instagram Pertama
1. Buka browser Chrome/Edge lalu kunjungi: **`http://localhost:5173`**
2. Masuk ke menu **API Manager**:
   - Tempel kunci `prsa_...` milikmu.
   - Pastikan **Simulator Mock** dalam posisi **Mati (OFF)** supaya memakai server PR.Social asli.
   - Klik **Simpan konfigurasi**, lalu klik **Uji koneksi langsung** sampai muncul keterangan berhasil (*Connected*).
3. Masuk ke menu **Akun IG**:
   - Klik **+ Tautkan akun**, masukkan username IG kamu (misal `@username_ig`), lalu kirim. *(Daftar akun Worker API bisa kamu cek juga di [`https://pr.social/worker/accounts`](https://pr.social/worker/accounts), terpisah dari halaman task web manual `pr.social/tasks`.)*
   - Login akun IG tersebut dengan klik **Login browser** (lalu login IG di jendela Chrome/Edge yang terbuka) **atau** tempel cookie lewat **Impor cookie** sampai status berubah menjadi **Sudah login**.
   - Akun IG baru wajib melewati tahap konfirmasi PR.Social sebelum mulai mendapat order. Klik **Cek konfirmasi** dan pastikan worker berjalan hingga kolom **Konfirmasi** berubah menjadi **Terkonfirmasi**.
4. Masuk ke menu **Layanan**, klik **Sinkronisasi layanan** agar daftar **Follow on Instagram** dan **Like on Instagram** masuk.
5. Masuk ke menu **Worker & Batas**, atur batas aman per jam/per hari sesuai kenyamananmu, klik **Simpan semua pengaturan**, lalu klik **Mulai bot**.

Selesai! Kamu bisa memantau order di menu **Order API** dan grafik pendapatan di **Dashboard** (bisa juga pilih tema **Terang** atau **Gelap Hijau Hutan** di menu **Pengaturan**).

### Cara Update ke Versi Terbaru (Jika Memakai `git clone`)
Matikan terminal dulu (`Ctrl + C`), lalu di folder utama `rhythm-studio` jalankan:
```powershell
git pull origin main
npm install
npm run generate --workspace=apps/backend
npm run migrate
npm run dev
```

---

## Bagian 2 — Cara Pakai di HP Android (Termux Ubuntu + Lemur / Quetta)

Mesin database backend Rhythm Studio (**Prisma**) membutuhkan sistem Linux standar (`glibc`), sehingga **tidak bisa dijalankan langsung di shell Termux native Android** (`Prisma detected unknown OS "android"`). Solusinya sangat mudah dan **tanpa root**: kita pasang **Ubuntu (`proot-distro`) di dalam Termux**, lalu memakai ekstensi pendamping (`extension/`) di browser **Lemur** atau **Quetta**.

### Metode 1: Jalan Penuh di 1 HP Android (Termux Ubuntu + Lemur / Quetta)

#### A. Install Termux dari F-Droid (Wajib, Bukan Play Store)
1. Unduh dan pasang **Termux** versi terbaru dari **[F-Droid](https://f-droid.org/packages/com.termux/)** *(versi Play Store sudah usang)*.
   - Video YouTube: [Cara Install Termux di Android yang Benar — Android Project](https://www.youtube.com/watch?v=UHoEtk7pXQY)
2. Pasang browser **Lemur Browser** *(sangat disarankan untuk memuat ekstensi lokal via Developer Mode)* atau **Quetta Browser** dari Play Store.

#### B. Pasang Ubuntu (`proot-distro`) di Termux
Buka **Termux**, jalankan perintah berikut satu per satu:
```bash
termux-setup-storage
pkg update -y && pkg upgrade -y
pkg install proot-distro -y
proot-distro install ubuntu
proot-distro login ubuntu
```
*(Saat muncul pop-up izin penyimpanan Android ketuk **Izinkan**. Jika di terminal muncul `[Y/n]` atau `(Y/I/N/O/D/Z)?`, ketik `y` lalu **Enter**. Pastikan sisa memori internal HP minimal 1 GB.)*

> **Jika muncul error `failed download` saat `proot-distro install ubuntu`:**
> Jalankan `proot-distro clear-cache` lalu ulangi `proot-distro install ubuntu`. Jika masih gagal karena ukuran file/jaringan, pakai **Debian** yang lebih ringan (langkah `apt` dan Node.js di bawah tetap sama persis):
> ```bash
> proot-distro clear-cache
> proot-distro install debian
> proot-distro login debian
> ```

#### C. Install Node.js 20, Git, dan Rhythm Studio di Dalam Ubuntu
Setelah prompt berubah menjadi `root@localhost:~#` (berarti sudah di dalam Ubuntu), jalankan:
```bash
apt update && apt install -y curl git openssl ca-certificates
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs
```
Lalu unduh dan siapkan Rhythm Studio:
```bash
cd ~
git clone https://github.com/patihrz/rhythm-studio.git
cd rhythm-studio
npm install
cp .env.example apps/backend/.env
npm run generate --workspace=apps/backend
npm run migrate
```
Salin folder `extension/` ke penyimpanan **Download** HP agar mudah dipilih dari browser:
```bash
mkdir -p /sdcard/Download/rhythm-extension
cp -r ~/rhythm-studio/extension/* /sdcard/Download/rhythm-extension/
```

#### D. Jalankan Server Rhythm Studio di Ubuntu Termux
Masih di dalam Ubuntu (`~/rhythm-studio`), jalankan:
```bash
npm run dev:backend &
npm run dev:frontend
```
*(Tarik bar notifikasi HP → pada notifikasi **Termux**, tekan **Acquire wakelock**, dan ubah pengaturan baterai Termux ke **Tidak dibatasi / Unrestricted** agar tidak dimatikan sistem Android).*

> **Untuk menyalakan lagi di hari berikutnya (Termux):**
> Buka Termux → ketik `proot-distro login ubuntu` → `cd ~/rhythm-studio` → `npm run dev:backend &` → `npm run dev:frontend`.
> *(Untuk mematikan server: tekan `Ctrl + C`, lalu jalankan `pkill -f node`.)*

#### E. Pasang Ekstensi Pendamping di Lemur / Quetta Browser
- Video panduan pasang ekstensi di Android: [Cara Instal Extensions Chrome di HP Android — Salam Tekno Tv](https://www.youtube.com/watch?v=kLrnX73ubTI) | [Lemur Browser Guide — Pro Support](https://www.youtube.com/watch?v=j2BoBT5u_eU)

1. Buka **Lemur Browser** (atau **Quetta**) → masuk menu **Extensions / Ekstensi** → nyalakan **Developer mode**.
2. Pilih **Load / Muat ekstensi lokal** → pilih folder **`Download/rhythm-extension`** *(atau jadikan `.zip` bila browser meminta file zip)*.
3. Buka tab baru → login ke **`https://www.instagram.com`** dengan akun IG yang ingin dipakai.
4. Buka tab lain ke **`http://localhost:5173`**:
   - **API Manager**: masukkan kunci `prsa_...` → matikan **Simulator Mock** → Simpan → Uji koneksi.
   - **Akun IG**: **+ Tautkan akun** sesuai username IG yang login.
   - **Layanan**: klik **Sinkronisasi layanan**.
   - **Worker & Batas**: pada **Mode eksekusi browser**, pilih **`extension`** → Simpan semua pengaturan.
5. Ketuk ikon ekstensi **Rhythm Studio Companion** di browser untuk memastikan status **Connected** ke `localhost:3000`, lalu kembali ke tab `http://localhost:5173` dan klik **Mulai bot**.

---

### Metode 2: HP Hanya untuk Pantau & Kontrol (Bot Jalan di PC / VPS)
Kalau kamu sudah menyalakan Rhythm Studio di Laptop/PC atau VPS:
1. Hubungkan HP (Android atau iPhone/iPad) dan Laptop ke **Wi-Fi yang sama** (atau pakai **Tailscale / Cloudflare Tunnel** jika dari luar rumah).
2. Buka browser HP ke `http://<IP-LAPTOP>:5173`.
3. Kamu bisa **Mulai / Jeda / Stop worker**, cek akun, dan lihat grafik real-time langsung dari HP sementara proses beratnya berjalan aman di Laptop/PC.

---

## Pertanyaan Umum & Troubleshooting (FAQ)

- **`[vite] http proxy error ... ECONNREFUSED` di terminal PC/HP?**
  Frontend (`5173`) sudah hidup, tetapi backend (`3000`) belum aktif atau crash. Jalankan `npm run dev:backend` untuk melihat pesan error detailnya (biasanya lupa menyalin `apps/backend/.env` atau belum `generate` / `migrate`).
- **Error `@prisma/client did not initialize yet`?**
  Pastikan terminal berada di folder utama `rhythm-studio` (bukan subfolder `apps`), lalu jalankan:
  ```bash
  npm run generate --workspace=apps/backend
  npm run migrate
  ```
- **Error `Could not parse schema engine response ... "/data/data" is not valid JSON` di Termux?**
  Kamu menjalankan perintahnya di shell Termux native, bukan di dalam Ubuntu `proot-distro`. Ikuti **Bagian 2 (Langkah B & C)** untuk masuk `proot-distro login ubuntu` terlebih dahulu.
- **Error `Waiting for cache lock ... lock-frontend` saat `pkg install` di Termux?**
  Ada proses `pkg`/`apt` lama yang masih berjalan. Tekan `Ctrl + C`, jalankan `pkill -f apt && pkill -f dpkg && dpkg --configure -a`, lalu ulangi perintah `pkg install`.
- **Error `failed download` saat `proot-distro install ubuntu` di Termux?**
  Biasanya cache unduhan terpotong atau koneksi tidak stabil. Pastikan sisa memori minimal 1 GB, lalu jalankan `pkg update -y && pkg upgrade -y`, `proot-distro clear-cache`, lalu coba ulang `proot-distro install ubuntu` atau pakai Debian yang lebih ringan (`proot-distro install debian` lalu `proot-distro login debian`).
- **Kenapa akun IG sudah ditautkan & "Sudah login" tapi masih 0 task?**
  1. Cek di [`https://pr.social/worker/accounts`](https://pr.social/worker/accounts) apakah akun bertatus aktif (bukan `unlinked`).
  2. Pastikan kolom **Konfirmasi** bukan masih **Menunggu** — klik **Cek konfirmasi** pada akun tersebut, pastikan **Layanan** sudah disinkronkan, dan worker dalam kondisi **Berjalan**.
- **Kenapa saat test koneksi di API Manager gagal?**
  Pastikan kunci `prsa_...` disalin utuh tanpa spasi dari `https://pr.social/worker/key`, dan tombol **Simulator Mock** dalam keadaan mati.
- **Apakah aman memakai banyak akun sekaligus?**
  Atur angka **Maks / jam** dan **Jeda** di menu **Worker & Batas** secara wajar (default bawaan 12 follow/jam sudah konservatif). Jangan membagikan file `apps/backend/.env` maupun database `.db` ke siapa pun.
