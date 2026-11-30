# 🧱 Block Betrayal

> **Trust nobody. Choose your path. Survive.**

Boşlukta asılı voxel platformlarda geçen, 2–10 kişilik, gerçek zamanlı **3D multiplayer survival party game**.
Her tur hayatta kalanlardan biri gizlice **ebe (Destroyer)** olur ve bir bloğu yok eder. Herkes rotasını gizlice
planlar; tüm hareketler aynı anda açığa çıkar; hedef bloktaki herkes — ebe dahil — aşağı düşer. Son kalan kazanır.

🎮 **Oyna:** <https://efeberkcetinbas.github.io/block-betrayal/> · 🖥️ Sunucu: <https://block-betrayal-server.onrender.com/health>

*English summary at the bottom.*

---

## ✨ Özellikler

| Alan | Durum |
| --- | --- |
| Server-authoritative multiplayer (Node.js + Express + Socket.IO) | ✅ |
| Gizli ebe, gizli rota planlama, eş zamanlı reveal, blok yıkımı, elenme | ✅ |
| State machine: `LOBBY → COUNTDOWN → ROLE_ASSIGNMENT → PLANNING → LOCKED → REVEAL → DESTRUCTION → ELIMINATION → ROUND_RESULT → NEXT_ROUND / GAME_OVER` | ✅ |
| Public / private state ayrımı (gizli bilgi yetkisiz istemciye **hiç gönderilmez**) | ✅ test edildi |
| Oda sistemi: oluştur, 6 haneli kodla katıl, davet linki, açık oda listesi, özel oda, Quick Play, hazır, ayrıl, oda sahibi devri | ✅ |
| Oda ayarları: maks. oyuncu, harita / rastgele, harita boyutu (Otomatik/5–8), tur süresi, maks. hareket, gizlilik, sudden-death, botlar | ✅ |
| 30 sn yeniden bağlanma, zamanlayıcı durmaz, sayfa yenileyince odaya geri dönüş | ✅ |
| 6 dünya: Grass, Lava, Frozen, Cyber, Desert, Space (her birinin palet, gökyüzü, ışık, deniz, parçacık, ortam sesi, düzen verisi) | ✅ |
| Blok karakterler: yürüme, bekleme, düşme, zafer animasyonları; isim etiketleri | ✅ |
| İzometrik kamera, yakınlaştırma, döndürme (sağ tık / iki parmak / ⟲⟳ / Q-E) | ✅ |
| PC: WASD / ok tuşları / fare · Mobil: bloğa dokunma + sanal yön tuşları | ✅ |
| Pratik modu: 1–9 bot, tamamen tarayıcıda, aynı oyun motoru | ✅ |
| Türkçe / İngilizce arayüz, geçilebilir öğretici, Nasıl Oynanır | ✅ |
| Özgün sentezlenmiş müzik ve efektler (Web Audio), ses seviyeleri, autoplay uyumlu | ✅ |
| Rate limiting, Zod payload doğrulama, CORS, isim kontrolü, reconnect token, idempotent mesajlar | ✅ |
| Vitest (42 test) + Playwright (6 E2E, bağımsız browser context'leri) | ✅ |
| GitHub Actions: CI + GitHub Pages deploy · Render blueprint | ✅ |

Hesap gerekmez; takma ad tarayıcıda saklanır. Lisanslı asset, ücretli API veya veritabanı kullanılmaz.

---

## 🚀 Yerelde çalıştırma (Windows / macOS / Linux)

Gereksinim: **Node.js 20+** (önerilen 22) ve npm.

```bash
npm install
npm run dev
```

- İstemci: <http://localhost:5173/block-betrayal/>
- Sunucu: <http://localhost:3001/health>

Aynı odada test etmek için ikinci bir tarayıcı sekmesi / gizli pencere açın (her sekme ayrı oyuncudur).
Aynı Wi-Fi'deki telefonla test: `npm run dev` çıktısındaki `Network:` adresini telefonda açın
(geliştirme modunda sunucu LAN adreslerine CORS izni verir).

### Komutlar

| Komut | Açıklama |
| --- | --- |
| `npm run dev` | Sunucu + istemci (hot reload) |
| `npm run build` | Sunucuyu `apps/server/dist`, istemciyi `apps/client/dist` içine derler |
| `npm start` | Derlenmiş sunucuyu çalıştırır (`PORT` ortam değişkeni) |
| `npm run typecheck` | Tüm paketlerde TypeScript kontrolü |
| `npm test` | Vitest: kurallar + gerçek Socket.IO istemcileriyle multiplayer entegrasyon testleri |
| `npm run test:e2e` | Playwright: production build'e karşı bağımsız browser context'leri |
| `npm run test:all` | Hepsi |

> Playwright tarayıcısı ilk seferde `npx playwright install chromium` ile kurulur. Önceden kurulu bir Chromium
> kullanmak için `PW_CHROMIUM_PATH` ortam değişkenini ayarlayın.

---

## 🌍 Yayınlama

İstemci ve sunucu birbirinden bağımsız yayınlanır. **Mevcut `efeberkcetinbas.github.io` ana siteniz etkilenmez**:
oyun ayrı bir `block-betrayal` repository'sinden `https://efeberkcetinbas.github.io/block-betrayal/` adresinde yayınlanır.

### 1) GitHub repository

```bash
git remote add origin https://github.com/efeberkcetinbas/block-betrayal.git
git push -u origin main
```
(veya GitHub CLI ile: `gh repo create block-betrayal --public --source . --push`)

### 2) Backend: Render

1. <https://dashboard.render.com> → **New → Blueprint** → `block-betrayal` repository'sini seçin.
   `render.yaml` otomatik okunur (Node, free plan, `npm ci --include=dev && npm run build:server`, `npm start`, health check `/health`).
2. Deploy bitince servis adresini kopyalayın, örn. `https://block-betrayal-server.onrender.com`.
3. Kontrol: `https://<servis>.onrender.com/health` → `{"ok":true,...}`.
4. (İsteğe bağlı) Başka bir origin'den bağlanacaksanız `ALLOWED_ORIGINS` değişkenine ekleyin (virgülle ayrılmış).

> Ücretsiz Render servisleri boşta uykuya geçer; ilk bağlantı 30–60 sn sürebilir. İstemci bu durumda
> "Sunucu uyanıyor olabilir" bilgisini gösterir.

### 3) Frontend: GitHub Pages

1. Repository → **Settings → Secrets and variables → Actions → Variables** → **New repository variable**
   `VITE_SERVER_URL` = Render adresiniz (sonunda `/` olmadan).
2. Repository → **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. `main`'e her push'ta `.github/workflows/deploy-pages.yml` çalışır; Actions sekmesinden **Run workflow** ile elle de başlatabilirsiniz.
4. Oyun: <https://efeberkcetinbas.github.io/block-betrayal/>

Davet linkleri `?room=KOD` biçimindedir; statik hosting'de 404 vermez. Ayrıca build `404.html` kopyası üretir.
`VITE_SERVER_URL` olmadan yapılan build'de çevrimiçi modlar "sunucu ayarlanmamış" uyarısı verir, Pratik modu çalışır.
Test amaçlı farklı bir backend: `...?server=https://baska-sunucu.example.com`.

---

## 🎮 Nasıl oynanır

1. **Gizli rol:** Her tur hayatta kalanlardan biri rastgele ebe olur. Ebe ekranında *YOU ARE THE DESTROYER*,
   diğerlerinde *CHOOSE YOUR PATH* görünür. Ebe hiçbir şekilde diğerlerinden ayırt edilemez.
2. **Planlama (varsayılan 12 sn):** En fazla 4 hareket (ileri/geri/sağ/sol). Kendi rotanız dışında kimsenin rotasını göremezsiniz.
   Ebe ayrıca 🎯 **Hedef** modunda yok edilecek bloğu seçer (kendi rotası üzerindeki bloğu da seçebilir).
3. **HAZIR:** Planınız sunucuda kilitlenir. Herkes hazırsa süre beklenmez.
4. **3… 2… 1… REVEAL!** Tüm hareketler eş zamanlı oynar, ardından hedef blok çatlar, titrer ve parçalanır.
5. Hedef blokta **duran** herkes düşer (ebe dahil). Üzerinden geçip başka yerde duran düşmez. Yıkılan bloklar geri gelmez.
6. Son kalan kazanır; herkes aynı turda düşerse **beraberlik**.

**Kontroller** — PC: `WASD`/oklar veya bloğa tıklama · `Backspace` geri al · `C` temizle · `T` hedef modu ·
`Enter` HAZIR · sağ tık sürükle döndür · tekerlek yakınlaştır · `Q`/`E` 90° döndür.
Mobil: bloğa dokun veya yön tuşları · iki parmak döndür/yakınlaştır.

---

## 🏗️ Mimari

```
apps/
  client/   React + Vite + React Three Fiber + Zustand (GitHub Pages)
  server/   Node.js + Express + Socket.IO (Render)
packages/
  shared/   Tipler, kurallar, network event sözleşmeleri, Zod şemaları, dünyalar ve OYUN MOTORU
tests/
  integration/  Vitest + gerçek socket.io-client istemcileri
  e2e/          Playwright, bağımsız browser context'leri
docs/       ARCHITECTURE.md · SECURITY.md · TEST-REPORT.md
```

Sorumluluklar ayrı modüllerde: `GameEngine` (state machine + tek yetkili zamanlayıcı), `RoundManager`,
`RoleManager`, `MapManager`, `BotManager`, `StateSerializer` (`packages/shared/src/engine`) ve sunucuda
`RoomManager`, `PlayerManager`, `RateLimiter` (`apps/server/src`). Oyun kuralları UI bileşenlerinde değil,
saf fonksiyonlar olarak `packages/shared/src/rules.ts` içindedir. Ayrıntılar: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**Güvenlik modeli** özetle: ebenin kimliği, hedefler ve diğer oyuncuların planları yalnızca sunucu belleğinde durur;
`StateSerializer` faz kapılı public state üretir, private state yalnızca ilgili oyuncunun kanalına gider.
Ayrıntılar: [docs/SECURITY.md](docs/SECURITY.md).

---

## 🧪 Test sonuçları

Son çalıştırma ([docs/TEST-REPORT.md](docs/TEST-REPORT.md)): **Vitest 42/42 ✅**, **Playwright 6/6 ✅**, production build ✅.
Kapsam: 2 ve 10 gerçek istemci, 11. oyuncu reddi, eşzamanlı odalar, tek ebe, rol/rota/hedef sızıntısı,
spectator güvenliği, normal oyuncunun hedef seçememesi, hareket sınırı, yıkılmış bloktan geçememe, geçersiz rota/hedef,
kilitli plan, senkron geri sayım, herkes hazırken erken başlama, elenmeler, ebenin kendi hedefinde düşmesi,
aynı blokta çoklu elenme, kalıcı yıkım, kazanan, beraberlik, yeniden bağlanma, rematch, mobil görünüm, CORS, rate limit.

---

## 🔭 Genişletme

- `packages/shared/src/maps.ts` içine yeni dünya veya düzen ekleyin; motor değişmeden çalışır.
- Özel bloklar: `Board`'a blok tipi alanı + `rules.ts` içinde etkisi.
- Kalıcılık / yatay ölçek: `RoomManager` arayüzü küçük tutuldu; Redis adaptörü + Socket.IO Redis adapter ile çoklu instance.

---

## English summary

Block Betrayal is a real-time 3D multiplayer party game for 2–10 players (React, Three.js/R3F, Zustand, Node.js,
Express, Socket.IO). Each round a hidden **destroyer** picks one block to destroy while everyone secretly plans up
to four moves; all moves are revealed simultaneously and whoever stands on the target falls — including the destroyer.
The server is authoritative and never sends secret information to unauthorized clients.

```bash
npm install && npm run dev        # http://localhost:5173/block-betrayal/
npm test && npm run test:e2e      # Vitest + Playwright
```

Deploy: backend via `render.yaml` (Render Blueprint), frontend via GitHub Actions to GitHub Pages with the
repository variable `VITE_SERVER_URL`. All art and audio are procedurally generated — no licensed assets.
