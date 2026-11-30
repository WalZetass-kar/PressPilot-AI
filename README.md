# PressPilot AI — AI Personal Media Publisher & Digital Newsroom

PressPilot AI adalah aplikasi web full-stack untuk riset sumber publik, pengelolaan **Personal Knowledge Base**, penulisan dan audit artikel multi-sudut pandang, penemuan media publikasi terklasifikasi, **Approval Center** wajib berbasis hash kriptografis, integrasi konektor API resmi, pemantauan SEO yang transparan, dan **AI Virtual Office 3D** berbasis Three.js yang tersinkronisasi real-time dengan tugas backend.

## Arsitektur Microservices Modular

```text
├── server.ts                                 # Express + HTTP + WebSocket (/ws/events) + Vite middleware (Port 3000)
├── server/
│   ├── gateway.ts                            # API Gateway (/api/v1/*) dengan validasi Zod & auth middleware
│   ├── core/
│   │   ├── auth.ts                           # Verifikasi RS256 Firebase ID Token (Google X.509 certs + email_verified)
│   │   ├── security.ts                       # Vault AES-256-GCM, SHA-256 hash, SSRF guard, path confinement, PII detector, rate limiter
│   │   └── eventBus.ts                       # WebSocket real-time event broadcaster terautentikasi
│   └── services/
│       ├── ai-orchestrator/                  # Gemini SDK client (server-only) & concurrency-limited async taskQueue
│       ├── agents/                           # 8 specialised AI Agents (CEO, Researcher, Journalist, Editor, Fact Checker, Media Relations, Legal Reviewer, Data Analyst)
│       ├── knowledge/                        # Private storage, DOCX/TXT/MD parser, Gemini multimodal OCR (PDF/JPG/PNG), SSRF-safe URL ingestion
│       ├── connectors/                       # Modular Connector Engine (WordPress REST API v2, DEV.to Forem API, Google Blogger API v3, Manual Package)
│       ├── approval/                         # Server-enforced Approval Gate (versionHash + payloadHash binding, invalidation on edit, idempotency)
│       ├── seo/                              # SSRF-safe URL HTTP/canonical/robots inspector, Sitemap XML generator, honest GSC config check
│       └── virtual-office/                   # Real-time state machine 9 AI Agents across 10 newsroom rooms
├── src/
│   ├── context/PressPilotContext.tsx         # Auth, live Firestore listeners, WebSocket sync, starter verified media directory
│   ├── lib/                                  # Firebase client SDK, Bearer API client, Firestore CRUD store
│   └── components/
│       ├── virtual-office/                   # Three.js PBR 3D Virtual Office (procedural textures, 10 rooms, 9 humanoid agents, 2D fallback)
│       └── views/                            # 10 editorial dashboard modules (Overview, AI Workspace, Knowledge Base, Article Studio, Media Discovery, Approval Center, Publications, SEO, Integrations, Settings)
├── firebase-blueprint.json                   # Skema entitas & jalur Cloud Firestore
├── firestore.rules                           # Aturan keamanan Firestore multi-tenant terverifikasi ESLint
└── security_spec.md                          # Invarian keamanan & daftar uji Dirty Dozen
```

## Prinsip Keamanan & Integritas Editorial

1. **Truth-First & Anti-Halusinasi**: Setiap artikel merujuk pada fakta di Personal Knowledge Base atau sumber publik terverifikasi. Fakta tanpa bukti ditandai `unverified`.
2. **Approval Mode Wajib (`approval_required`)**: Baik `firestore.rules` maupun `server/services/approval/approvalService.ts` menolak pengiriman publikasi yang belum memiliki keputusan `approved` yang cocok dengan SHA-256 `versionHash` dan `payloadHash`. Mengedit artikel otomatis membatalkan persetujuan sebelumnya.
3. **Kredensial Terenkripsi Server-Side**: Kunci API Gemini (`GEMINI_API_KEY`) hanya berjalan di server. Kredensial konektor publikasi (WordPress Application Password, DEV API Key, Blogger OAuth Token) dienkripsi menggunakan AES-256-GCM di memori server dan tidak pernah disimpan di Firestore atau browser.
4. **Klasifikasi Media & SEO Jujur**: Platform tanpa API resmi selalu diklasifikasikan sebagai manual/editorial submission (`autoPublishSupported: false`). Pemeriksaan URL memisahkan status `published` (HTTP 200) dari `indexed` (hanya dikonfirmasi melalui Google Search Console API resmi).
5. **Pertahanan SSRF, Path Traversal & Prompt Injection**: Seluruh URL publik melewati resolusi DNS dan pemblokiran IP privat/loopback/metadata (`assertSafePublicUrl`), unggahan file dikurung dalam direktori `.private_storage`, dan konten eksternal disanitasi sebelum masuk ke prompt LLM.

## Konfigurasi Lingkungan

Salin `.env.example` menjadi `.env` (atau gunakan panel Secrets pada lingkungan hosting):

- `GEMINI_API_KEY` — Kunci API Gemini (server-side only).
- `APP_URL` — URL publik aplikasi.
- `ENCRYPTION_KEY` — Kunci 32-byte (opsional, otomatis diturunkan untuk enkripsi AES-256-GCM vault konektor).
- `MAX_UPLOAD_SIZE_MB` — Batas ukuran file unggahan (default `25`).
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` — Opsional jika ingin menghubungkan Google Search Console API.

## Menjalankan & Mem-build

```bash
# Instalasi dependensi
npm install

# Menjalankan server development (Express + WebSocket + Vite pada port 3000)
npm run dev

# Validasi TypeScript & lint keamanan Firestore Rules
npm run lint
npx eslint firestore.rules

# Build produksi & jalankan server produksi
npm run build
npm start
```
