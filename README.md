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
| **9 oyun modu (P15)** — OYNA → mod ekranı: Classic, Chaos (2–3 gizli ebe), Brawl Royale (tek / Bo3 / Bo5), Team Betrayal (2v2–5v5), Speed, Power-Up (5 güç), Random Madness (13 tur kuralı), Tournament (3/5/10 maç, podyum), Infection; hepsi aynı sunucu-otoriter motorda, botlu / pratik / davet linkiyle → [docs/P15-GAME-MODES.md](docs/P15-GAME-MODES.md) | ✅ test edildi |
| **Gerçek zamanlı serbest hareket:** WASD / oklar, çapraz hareket (normalize), Shift sprint (1,5×, 3 sn stamina), akıcı ivmelenme | ✅ |
| Client-side prediction + server reconciliation, 20 Hz sabit tick, input sequence numaraları | ✅ |
| Hız/teleport hilesi engeli: istemci sadece input gönderir, sunucu gerçek zamandan hızlı input uygulamaz | ✅ test edildi |
| Gizli ebe, görünmez hareket, ebenin fareyle hedef seçimi, eş zamanlı reveal, blok yıkımı, destek tabanlı elenme | ✅ |
| State machine: `LOBBY → COUNTDOWN → ROLE_ASSIGNMENT (gözlem) → MOVEMENT → FREEZE → REVEAL → DANGER → COLLAPSE → ROUND_RESULT → NEXT_ROUND / FINAL_COUNTDOWN → FINAL_DUEL → FINAL_RESULT / GAME_OVER` | ✅ |
| **Final Düellosu:** son iki oyuncu aynı blokta ve o bloktan yürüyerek ulaşılabilecek başka sağlam blok yoksa (haritada başka, ulaşılamayan bloklar olabilir) ebe/hedef yok; 3-2-1-SAVAŞ, 30 sn itme düellosu (PC: `SPACE`, mobil: büyük **İT** butonu), rakibi bloktan iten anında kazanır, süre bitince geçerli basışı fazla olan, eşitlikte berabere; basışlar sunucuda sabit 200 ms pencerelerde sayılır (en fazla 15/sn, klavye = dokunmatik) | ✅ test edildi |
| **Kenarlardan düşme** oda ayarı (varsayılan açık): kapalıyken haritanın dış kenarında görünmez bariyer (kayarak durma); yıkılan bloklar, iç boşluklar ve küçülme yine düşürür | ✅ test edildi |
| **Ağırlıklı rastgele ebe seçimi:** uzun süre ebe olmayanın şansı artar (en fazla 6×), aynı oyuncu en fazla 2 tur üst üste; round-robin değil → [docs/DESTROYER-SELECTION.md](docs/DESTROYER-SELECTION.md) | ✅ |
| **Esnek saldırı sistemi:** saldırının blok sayısı bir **üst sınırdır** (ikili: 1–2, üçlü: 1–3, kare: 1–4, artı: 1–5 blok); yalnız kalmış blok ve kısmen yıkılmış alanlar hedeflenebilir, ebe `Z`/`X` (veya `−`/`+`, mobilde − / + butonları) ile daha az blok seçebilir; arayüzde *SALDIRI KAPASİTESİ* ve *SEÇİLEN BLOK n/k*; önizleme = sunucunun kabul ettiği = yok edilen bloklar; `R` döndürme korunur | ✅ test edildi |
| **Dünya izleri:** her dünyaya özgü hareket izi (çim, köz, kırağı, neon piksel, kum, yıldız tozu); duruyorken yok, yürürken az, sprintte çok; gizli fazda yalnızca kendi izin; ayarlardan kapatılabilir | ✅ |
| **Mobil Kontroller 2.0:** sağda büyük yüzen joystick (hassasiyet ayarı, bırakınca anında durma), solda sprint + döndürme, ebe bloklara doğrudan dokunur (joystick basılıyken bile), yatay ekran için sade HUD | ✅ test edildi |
| **Saldırı şekilleri** (deneysel, oda ayarı): Single, Double, Triple, Square, Cross, Diagonal — tür herkese açık, yer + `R` ile dönüş gizli; hover önizleme, geçersiz yerleşim uyarısı, tekrar tıklayınca taşıma, isteğe bağlı son 2 sn hedef kilidi | ✅ |
| **Dinamik tur süresi** (`GameBalanceConfig`): 7–10 oyuncu 12 sn, 4–6 → 9 sn, 2–3 → 6 sn; tıkanan maç, dar alan ve geç maç süreyi kısaltır | ✅ |
| **Sudden Death:** tıkanan turlardan/5 dk'dan sonra; uyarı, 5 sn turlar, büyük saldırılar, bir tur önceden turuncu ile duyurulan kenar küçülmesi, final düellosunda orta boy saldırılar; sert maç sonu limiti | ✅ |
| Reveal sekansı: FREEZE → REVEAL → DANGER (kırmızı yanıp sönme, kalp atışı) → COLLAPSE (çatlama, parçalanma, toz, kontrollü sarsıntı) → düşüş → tur sonucu mesajları | ✅ |
| Kamera: kalan platformu çerçeveler (küçüldükçe yakınlaşır), hareket ederken oyuncuya kayar, kontrollü tekerlek/buton zoom, isteğe bağlı sinematik efektler | ✅ |
| Bot profilleri (Aggressive/Defensive/Trickster/Camper/Survivor/Unpredictable) + Kolay/Normal/Zor; yalnızca public bilgi | ✅ |
| Grafik: Low/Medium/High/Ultra, gölge/parçacık/kamera efekti anahtarları, FPS sayacı | ✅ |
| Maç sonu: süre, tur sayısı, hayatta kalınan tur, elemeler, ebe olma, yıkılan blok, kendi saldırısında düşme; izleyici modu: tur geçmişi | ✅ |
| Denge simülatörü: `npm run simulate` (gerçek motor, sanal saat) → [docs/BALANCE-REPORT.md](docs/BALANCE-REPORT.md) | ✅ |
| **Destruction Effect Engine:** 11 yıkım efekti (Klasik Patlama, Yıldırım, Meteor, Kara Delik, Buz Kırılması, Lazer, Glitch, Zemin Çöküşü, Boşluk Portalı, Lav, Enerji) — sunucu tur başına efekt + seed seçer (tekrarsız rotasyon), REVEAL'de herkese aynı efekt; kırılma anı tüm efektlerde ve kalite seviyelerinde aynı → [docs/POLISH.md](docs/POLISH.md) | ✅ |
| Ses motoru: master/müzik/ortam/arayüz/karakter/yıkım/anons kanalları, limiter, ses önceliklendirme, her efekte özgü katmanlı ses, geçişli dinamik müzik (menü, lobi, maç başı, tur, son saniyeler, reveal gerilimi, son iki, ani ölüm, zafer, yenilgi) | ✅ |
| Karakter animasyonları (nefes, yürüme/koşu/sprint, eğilme, dönüş, donma, belirme, panik, düşme, zafer), arena tanıtımı, sinematik reveal, zafer konfetisi | ✅ |
| Duyuru sistemi (öncelikli), sunucu doğrulamalı anlar (Kıl Payı, Son Saniye Kaçışı, Çifte/Üçlü Eleme, Son İki…), bağlamsal ipuçları, Reduced Motion / Reduced Flashing | ✅ |
| Polish Lab (yalnızca geliştirme): `npm run dev` → `/?lab` — tüm efektler, reveal, zafer, ses, müzik, animasyon, kalite, FPS/draw call/parçacık/temizlik kontrolü; Final Düellosu, izler, kenardan düşme, hedefleme, ebe simülasyonu, mobil kontrol önizlemesi | ✅ |
| Gizlilik ağ seviyesinde: hareket sırasında başkalarının konumu, rolü ve hedef **hiçbir istemciye gönderilmez** | ✅ test edildi |
| Oda sistemi: oluştur, 6 haneli kodla katıl, davet linki, açık oda listesi, özel oda, Quick Play, hazır, ayrıl, oda sahibi devri | ✅ |
| Oda ayarları: maks. oyuncu, harita / rastgele, harita boyutu (Otomatik/5–8), hareket süresi, yürüme hızı, sprint aç/kapa, gizlilik, sudden-death, kenarlardan düşme, botlar | ✅ |
| 30 sn yeniden bağlanma, zamanlayıcı durmaz, sayfa yenileyince odaya geri dönüş | ✅ |
| 6 dünya: Grass, Lava, Frozen, Cyber, Desert, Space (her birinin palet, gökyüzü, ışık, deniz, parçacık, ortam sesi, düzen verisi) | ✅ |
| Blok karakterler: bekleme, yürüme, koşma, sprint (öne eğilme), yumuşak dönüş, düşme, zafer animasyonları | ✅ |
| İzometrik kamera, yakınlaştırma, döndürme (sağ tık / iki parmak / ⟲⟳ / Q-E) | ✅ |
| PC: WASD + Shift (kamera açısına göre) · Mobil: sağda joystick + solda sprint · Ebe: fare/dokunma ile hedef · Final: SPACE / İT | ✅ |
| Pratik modu: 1–9 bot, tamamen tarayıcıda, aynı oyun motoru; botlar da serbest hareket eder ve sprint atar | ✅ |
| Türkçe / İngilizce arayüz, geçilebilir öğretici, Nasıl Oynanır | ✅ |
| Özgün sentezlenmiş müzik ve efektler (Web Audio), ses seviyeleri, autoplay uyumlu | ✅ |
| Rate limiting, Zod payload doğrulama, CORS, isim kontrolü, reconnect token, idempotent mesajlar | ✅ |
| Vitest (305 test) + Playwright (29 E2E + 3 isteğe bağlı profil, bağımsız browser context'leri) + isteğe bağlı performans profili (`npm run profile`) | ✅ |
| GitHub Actions: CI + GitHub Pages deploy · Render blueprint | ✅ |
| **Party Royale demo** (veritabanısız, yalnızca bu tarayıcıda) → [docs/PARTY-ROYALE.md](docs/PARTY-ROYALE.md) | ✅ demo |
| Avatar Studio: canlı 3D karakter, 22 slot (ten, saç, saç rengi, yüz, üst, alt, ayakkabı, şapka, gözlük, maske, sırt, kanat, 25 kostüm (yeni: **Zümrüt Druid** — kendine özel büyü ile yok etme efektiyle), yürüme/koşma/itme, iz, rakip yok etme efekti, zafer, emote, unvan, banner), 360° döndürme, ön izleme, presetler | ✅ |
| Item Shop + Locker: kategori, arama, nadirlik, fiyat sıralama, günün ürünleri, paketler, favoriler, koleksiyonlar; **demo Block Coins** (başlangıç 10.000, gerçek para yok) | ✅ demo |
| **80 Rakip Yok Etme Efekti (Kill Effects)** + Zümrüt Druid'e özel **Emerald Spirit** (kostümle gelir) (8 koleksiyon × 10, her biri kendi animasyonu/parçacıkları/sesi; tembel yükleme): **senin elediğin rakiplerde** oynar — eleme sunucuda atfedilir (saldırı → yok edicinin efekti, Final Düellosu → kazananın efekti; kenardan düşme, kendi bloğunu vurma, daralma, güvenilir atfedilemeyen Blok Kapışması → standart düşüş) — 11 blok yıkım efektinden bağımsız → [docs/PERSONAL-EFFECTS.md](docs/PERSONAL-EFFECTS.md) | ✅ |
| **Zafer Seremonisi:** maç sonu sonuç ekranından önce 4,3–5,3 sn'lik ayrı sunum (kazanana odak, ŞAMPİYON + isim, kuşanılmış zafer animasyonu + sesi, sonra sonuçlar); 12 zafer animasyonu tam oynar, yerel "Geç", erken rövanş başkalarının seremonisini kesmez → [docs/PARTY-ROYALE.md](docs/PARTY-ROYALE.md) | ✅ |
| Kozmetikler multiplayer'da senkron; sunucu id/slot/kombinasyon/boyut doğrular (sahiplik veritabanısız doğrulanamaz) | ✅ test edildi |
| XP, seviye ödülleri, günlük/haftalık görevler, 15 kademeli başarım, koleksiyon ödülleri, maç sonu coin/XP ekranı, kutlama animasyonları, öne çıkan anlar | ✅ demo |
| Oyun tarzı ana menü (3D karakter, seviye, coin), profil (istatistik, rekor, geçmiş), lobide unvan/banner, davet paylaşımı, hızlı rövanş | ✅ |

Hesap gerekmez; takma ad ve demo profil (coin, ürünler, ilerleme) tarayıcıda saklanır. Lisanslı asset, ücretli API veya veritabanı kullanılmaz.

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

1. **Gözlem (2 sn):** Herkes birbirinin başlangıç yerini görür; kimse hareket edemez. Bu turun **saldırı türü**
   (ör. *Single Strike*) herkese açıktır. Biri gizlice ebe olur (aynı oyuncu tekrar ebe olabilir).
2. **Gizli serbest hareket (dinamik süre, 6–12 sn):** Diğer oyuncular tamamen görünmez olur. WASD ile istediğin kadar
   yürü, `Shift` ile sprint at. Kenardan ya da boşluğa yürürsen düşersin ama bunu tur sonuna kadar kimse öğrenmez.
3. **Ebe saldırısını yerleştirir:** hareket ederken fareyle önizler, `R` ile döndürür, tıklayarak yerleştirir,
   tekrar tıklayarak taşır. Yerleşim sadece ebenin ekranında görünür. Seçmezse sunucu rastgele yerleştirir.
4. **FREEZE → REVEAL:** süre biter, herkes donar; ardından herkes gerçek son konumunda belirir.
5. **DANGER → COLLAPSE:** hedef bloklar kırmızı yanıp söner, sonra çatlayıp düşer. Altında blok kalmayan herkes düşer
   (ebe dahil). Komşu bloğa hâlâ basan kurtulur. Yıkılan bloklar geri gelmez.
6. **Sudden Death:** maç tıkanırsa turlar kısalır, saldırılar büyür ve platformun kenarı **bir tur önceden turuncu ile
   duyurularak** küçülür. Son kalan kazanır; kalanların hepsi aynı anda düşerse **beraberlik**.
7. **Final Düellosu:** son iki oyuncu aynı blokta kalır ve o bloktan yürüyerek başka sağlam bloğa ulaşamazsa
   (haritanın başka yerlerinde blok olsa bile) normal tur başlamaz; gizli hareket bitince bekleyen saldırıdan önce de
   kontrol edilir. 3-2-1-SAVAŞ!
   ardından 30 saniye boyunca `SPACE`'e (mobilde **İT** butonuna) tek tek basarak rakibini kenara itersin. Rakibini
   bloktan düşüren anında kazanır; süre biterse geçerli basışı fazla olan kazanır, eşitse berabere. Basılı tutmak işe
   yaramaz; saniyede 15'ten fazla basış sayılmaz.

**Kontroller:**
- PC: `WASD`/oklar basılı tut = hareket · `Shift` = sprint · ebe: fareyle önizle, `R` = döndür, tıkla = yerleştir/taşı · `Q`/`E` veya sağ tık sürükle = kamerayı döndür · tekerlek veya ＋/－ = yakınlaştır.
- Mobil: sağ alttaki joystick (başparmağın değdiği yerde belirir) = hareket · sol alttaki ⚡ = sprint · ebe: bloğa dokun, ↻ = döndür, − / + = daha az / çok blok · Final: büyük **İT** butonu.
- Ebe (PC): tık = yerleştir · `R` = döndür · `Z` / `X` (veya `−` / `+`) = daha az / çok blok (`Q`/`E` kamerayı döndürmeye devam eder).
- Final Düellosu (PC): `SPACE` = it (her basış bir kez sayılır).

Tüm denge değerleri (hızlar 2,2 / 2,7 / 3,2 blok/sn, sprint 1,5×, 3 sn stamina, tur süreleri, faz süreleri,
saldırı ağırlıkları, Sudden Death eşikleri, maç limitleri) tek bir yerde: `packages/shared/src/balance.ts` → `GameBalanceConfig`.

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
docs/       ARCHITECTURE.md · SECURITY.md · TEST-REPORT.md · BALANCE-REPORT.md · GAMEPLAY-REFINEMENT.md · DESTROYER-SELECTION.md
tools/      simulate.ts (bot-only denge simülatörü)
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

Son çalıştırma ([docs/TEST-REPORT.md](docs/TEST-REPORT.md), 2026-12-20, Zümrüt Druid): **Vitest 326/326 ✅**, Playwright 32 test (+3 isteğe bağlı profil testi): tek tam koşuda **32/32 ✅**; production build ✅ (Polish Lab üretim paketinde yok). 80 Rakip Yok Etme Efektinin hepsi ve 12 zafer seremonisinin hepsi gerçek oyun sahnesinde test edildi.
Yeni kapsam: çok bloklu hedefleme (her yön, tam blok sayısı, 300 rastgele haritada >10 000 çift), Kenarlardan düşme (gerçek
istemcilerle tahmin = sunucu), ağırlıklı ebe seçimi (100 000 seçim × 7 oyuncu sayısı), Mobil Kontroller 2.0 (iki telefon,
çoklu dokunma ile hedefleme), Final Düellosu (birim + 4 gerçek istemciyle ağ testi: sınır, tekrar/eskimiş mesaj, yeniden
bağlanma, beraberlik), dünya izleri (6 dünya). Denge: 3000 bot maçı → [docs/BALANCE-REPORT.md](docs/BALANCE-REPORT.md)
(bot simülasyonu gerçek oyuncu testinin yerini tutmaz). Ayrıntılar: [docs/GAMEPLAY-REFINEMENT.md](docs/GAMEPLAY-REFINEMENT.md).

---

## 🎵 Varlıklar ve lisanslar

Projede **hiçbir dış ses, görsel, model veya font dosyası yoktur.** Tüm sesler ve müzik Web Audio ile
çalışma anında sentezlenir; tüm doku, model ve efektler prosedüreldir; yazı tipi sistem font yığınıdır.
Lisanslanması gereken bir varlık bulunmamaktadır.

## 🔭 Genişletme

- `packages/shared/src/maps.ts` içine yeni dünya veya düzen ekleyin; motor değişmeden çalışır.
- Özel bloklar: `Board`'a blok tipi alanı + `rules.ts` içinde etkisi.
- Kalıcılık / yatay ölçek: `RoomManager` arayüzü küçük tutuldu; Redis adaptörü + Socket.IO Redis adapter ile çoklu instance.

---

## English summary

Block Betrayal is a real-time 3D multiplayer party game for 2–10 players (React, Three.js/R3F, Zustand, Node.js,
Express, Socket.IO). Each round a hidden **destroyer** secretly places a publicly announced attack shape (classic single
block by default; Double/Triple/Square/Cross/Diagonal as an experimental option, rotate with R) while everyone moves
freely and invisibly with WASD (Shift to sprint) for a dynamic 6–12 s. Then FREEZE → REVEAL → DANGER → COLLAPSE:
everyone appears at their true position and whoever stands on a destroyed block falls — including the destroyer.
Stalled matches enter Sudden Death (shorter rounds, bigger attacks, an announced shrinking platform). If 2–10
players end up stranded together on one block (no other block reachable), a server-authoritative **Block Brawl**
decides it: everyone alive there → the **Final Showdown** for the title; others still alive elsewhere → a short local
brawl whose survivor stays in the match (SPACE / big PUSH button, presses counted in fixed server windows, max 15/s;
ring → weakest falls each interval → the classic duel at two). Details: [docs/BLOCK-BRAWL.md](docs/BLOCK-BRAWL.md). **Nine game modes** share the same engine (Classic, Chaos,
Brawl Royale, Team Betrayal, Speed, Power-Up, Random Madness, Tournament, Infection) →
[docs/P15-GAME-MODES.md](docs/P15-GAME-MODES.md). Rooms can turn **Edge Falling** off
(invisible barrier on the outer edge); the destroyer is drawn by **weighted random** (max 2 rounds in a row); attacks are
always exact-size; worlds have speed-based movement **trails**; mobile has a right-thumb joystick and left sprint. Movement is
server-authoritative (inputs only, prediction + reconciliation) and no live position or target is ever sent early.
All tuning lives in `GameBalanceConfig`; `npm run simulate` plays thousands of bot matches on the real engine.

```bash
npm install && npm run dev        # http://localhost:5173/block-betrayal/
npm test && npm run test:e2e      # Vitest + Playwright
```

Deploy: backend via `render.yaml` (Render Blueprint), frontend via GitHub Actions to GitHub Pages with the
repository variable `VITE_SERVER_URL`. All art and audio are procedurally generated — no licensed assets.
