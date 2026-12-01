# 🧱 Block Betrayal

> **Trust nobody. Choose your path. Survive.**

Boşlukta asılı voxel platformlarda geçen, 2–10 kişilik, gerçek zamanlı **3D multiplayer survival party game**.
Her tur hayatta kalanlardan biri gizlice **ebe (Destroyer)** olur. Herkes 12 saniye boyunca **WASD ile özgürce ve
görünmez şekilde** hareket eder; ebe bu sırada fareyle yok edeceği bloğu seçer. Süre bitince herkes gerçek konumunda
belirir, hedef blok parçalanır ve üstündeki herkes — ebe dahil — düşer. Son kalan kazanır.

🎮 **Oyna:** <https://efeberkcetinbas.github.io/block-betrayal/> · 🖥️ Sunucu: <https://block-betrayal-server.onrender.com/health>

*English summary at the bottom.*

---

## ✨ Özellikler

| Alan | Durum |
| --- | --- |
| Server-authoritative multiplayer (Node.js + Express + Socket.IO) | ✅ |
| **Gerçek zamanlı serbest hareket:** WASD / oklar, çapraz hareket (normalize), Shift sprint (1,5×, 3 sn stamina), akıcı ivmelenme | ✅ |
| Client-side prediction + server reconciliation, 20 Hz sabit tick, input sequence numaraları | ✅ |
| Hız/teleport hilesi engeli: istemci sadece input gönderir, sunucu gerçek zamandan hızlı input uygulamaz | ✅ test edildi |
| Gizli ebe, görünmez hareket, ebenin fareyle hedef seçimi, eş zamanlı reveal, blok yıkımı, destek tabanlı elenme | ✅ |
| State machine: `LOBBY → COUNTDOWN → ROLE_ASSIGNMENT → MOVEMENT → REVEAL → DESTRUCTION → ELIMINATION → ROUND_RESULT → NEXT_ROUND / GAME_OVER` | ✅ |
| Gizlilik ağ seviyesinde: hareket sırasında başkalarının konumu, rolü ve hedef **hiçbir istemciye gönderilmez** | ✅ test edildi |
| Oda sistemi: oluştur, 6 haneli kodla katıl, davet linki, açık oda listesi, özel oda, Quick Play, hazır, ayrıl, oda sahibi devri | ✅ |
| Oda ayarları: maks. oyuncu, harita / rastgele, harita boyutu (Otomatik/5–8), hareket süresi, yürüme hızı, sprint aç/kapa, gizlilik, sudden-death, botlar | ✅ |
| 30 sn yeniden bağlanma, zamanlayıcı durmaz, sayfa yenileyince odaya geri dönüş | ✅ |
| 6 dünya: Grass, Lava, Frozen, Cyber, Desert, Space (her birinin palet, gökyüzü, ışık, deniz, parçacık, ortam sesi, düzen verisi) | ✅ |
| Blok karakterler: bekleme, yürüme, koşma, sprint (öne eğilme), yumuşak dönüş, düşme, zafer animasyonları | ✅ |
| İzometrik kamera, yakınlaştırma, döndürme (sağ tık / iki parmak / ⟲⟳ / Q-E) | ✅ |
| PC: WASD + Shift (kamera açısına göre) · Mobil: sanal joystick + sprint butonu · Ebe: fare/dokunma ile hedef | ✅ |
| Pratik modu: 1–9 bot, tamamen tarayıcıda, aynı oyun motoru; botlar da serbest hareket eder ve sprint atar | ✅ |
| Türkçe / İngilizce arayüz, geçilebilir öğretici, Nasıl Oynanır | ✅ |
| Özgün sentezlenmiş müzik ve efektler (Web Audio), ses seviyeleri, autoplay uyumlu | ✅ |
| Rate limiting, Zod payload doğrulama, CORS, isim kontrolü, reconnect token, idempotent mesajlar | ✅ |
| Vitest (49 test) + Playwright (6 E2E, bağımsız browser context'leri) | ✅ |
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

1. **Başlangıç + gizli rol (≈3 sn):** Herkes birbirinin başlangıç yerini kısa süre görür. Hayatta kalanlardan biri
   rastgele ebe olur: ebe ekranında *YOU ARE THE DESTROYER*, diğerlerinde *CHOOSE YOUR PATH* yazar.
2. **Gizli serbest hareket (varsayılan 12 sn):** Diğer oyuncular tamamen görünmez olur. Karakterini WASD ile
   istediğin kadar blok yürüt, `Shift` ile sprint at (stamina sınırlı). Kenardan ya da bir boşluğa yürürsen düşersin,
   ama bunu tur sonuna kadar kimse öğrenmez.
3. **Ebe hedef seçer:** Hareket ederken fareyle (mobilde dokunarak) yok edeceği bloğu seçer ve süre bitene kadar
   değiştirebilir. Kırmızı işaret sadece ebenin ekranında görünür.
4. **REVEAL!** Süre biter, hareketler sunucuda kilitlenir ve herkes gerçek son konumunda belirir. Kimse kaçamaz.
5. **Yıkım:** ~1 sn sonra hedef blok kırmızı parlar, çatlar ve düşer. Ayağının altında artık blok kalmayan herkes
   düşer (ebe dahil). Komşu bloğa hâlâ basan kurtulur. Yıkılan bloklar geri gelmez.
6. Son kalan kazanır; herkes aynı turda düşerse **beraberlik**.

**Kontroller:**
- PC: `WASD`/oklar basılı tut = hareket · `Shift` = sprint · ebe: bloğa tıkla = hedef · `Q`/`E` veya sağ tık sürükle = kamerayı döndür · tekerlek = yakınlaştır.
- Mobil: sol alttaki joystick = hareket · ⚡ butonu = sprint · ebe: bloğa dokun · iki parmak = döndür/yakınlaştır.

Hızlar (yürüme 2,0 / 2,6 / 3,2 blok/sn, sprint 1,5×, 3 sn stamina, yenilenme) tek bir yerden yönetilir:
`packages/shared/src/movement.ts` → `MOVE_CONFIG`.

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

**Hareket modeli:** istemci 20 Hz'de yalnızca input gönderir (`{seq, yön, sprint}`); sunucu aynı deterministik
`stepMovement` fonksiyonuyla gerçek konumu hesaplar ve her oyuncuya **sadece kendi** konumunu (+ son işlenen seq)
gönderir; istemci kendi karakterini anında tahmin eder ve sunucu cevabıyla uzlaştırır.

**Güvenlik modeli** özetle: ebenin kimliği, hedefler ve herkesin canlı konumu yalnızca sunucu belleğinde durur;
`StateSerializer` faz kapılı public state üretir, private state ve hareket anlık görüntüleri yalnızca ilgili oyuncunun kanalına gider.
Ayrıntılar: [docs/SECURITY.md](docs/SECURITY.md).

---

## 🧪 Test sonuçları

Son çalıştırma ([docs/TEST-REPORT.md](docs/TEST-REPORT.md)): **Vitest 49/49 ✅**, **Playwright 6/6 ✅**, production build ✅.
Kapsam: WASD ile kesintisiz hareket, sınırsız adım, çapraz hız, sprint/stamina, platformdan ve yıkılmış bloğa düşme,
gizli konumların ağdan sızmaması, süre sonunda kilit, doğru konumlarda reveal, ebenin kendi hedefinde düşmesi,
çoklu elenme, beraberlik, hız/teleport hilesi, 2 ve 10 gerçek oyuncu, 11. oyuncu reddi, yeniden bağlanma,
spectator güvenliği, mobil joystick, CORS, rate limit.

---

## 🔭 Genişletme

- `packages/shared/src/maps.ts` içine yeni dünya veya düzen ekleyin; motor değişmeden çalışır.
- Özel bloklar: `Board`'a blok tipi alanı + `rules.ts` içinde etkisi.
- Kalıcılık / yatay ölçek: `RoomManager` arayüzü küçük tutuldu; Redis adaptörü + Socket.IO Redis adapter ile çoklu instance.

---

## English summary

Block Betrayal is a real-time 3D multiplayer party game for 2–10 players (React, Three.js/R3F, Zustand, Node.js,
Express, Socket.IO). Each round a hidden **destroyer** secretly clicks one block to destroy while everyone moves
freely and invisibly with WASD (Shift to sprint, limited stamina) for 12 seconds. When time is up everyone appears at
their true position and whoever stands on the target falls — including the destroyer. Movement is server-authoritative
(inputs only, client-side prediction + reconciliation) and nobody's live position is ever sent to other clients.

```bash
npm install && npm run dev        # http://localhost:5173/block-betrayal/
npm test && npm run test:e2e      # Vitest + Playwright
```

Deploy: backend via `render.yaml` (Render Blueprint), frontend via GitHub Actions to GitHub Pages with the
repository variable `VITE_SERVER_URL`. All art and audio are procedurally generated — no licensed assets.
