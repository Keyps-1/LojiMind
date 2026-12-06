# LojiMind Foto

Telefon için, Lightroom Mobile tarzında **gerçek zamanlı fotoğraf düzenleme uygulaması**.
Tarayıcıda çalışan bir PWA'dır: telefonda açıp **“Ana Ekrana Ekle”** ile uygulama gibi kurulur, çevrimdışı çalışır.
Tüm işleme WebGL ile cihazın GPU'sunda yapılır; fotoğraflar hiçbir sunucuya gönderilmez (IndexedDB'de cihazda saklanır).

## Özellikler

| Bölüm | İçerik |
|---|---|
| **Öneriler** | Fotoğraf analizi (parlaklık, kontrast, patlamış vurgular / gömülmüş gölgeler, beyaz dengesi kayması, doygunluk, baskın renkler, sahne algılama: gökyüzü, doğa, ten/portre, düşük ışık, pus, HDR) → gerekçeli **hızlı düzeltmeler** (tek dokunuşla ya da “Tümünü uygula”) ve bu fotoğrafa özel **önerilen görünümler** (Dengeli, Dramatik gökyüzü, Canlı doğa, Doğal portre, Gece aydınlatma, HDR, sinematik, pastel, fotoğrafa göre karıştırılmış S&B) |
| **Akıllı Sil** | Nesneyi parmakla boyayın; alan çevresindeki doku ve renklerle otomatik doldurulur (çok ölçekli PatchMatch içerik duyarlı doldurma, Web Worker'da). Tahribatsızdır: geri alınabilir ve dışa aktarmada tam çözünürlükte yeniden hesaplanır |
| **Kütüphane** | Çoklu fotoğraf içe aktarma, düzenlenmiş küçük resimler, toplu seçim → sil / ayarları yapıştır / sıfırla |
| **Hazır Ayarlar** | 20 yerleşik ayar (Sinematik, Portre, Vintage, Siyah & Beyaz, Doğa, Şehir), canlı önizleme küçük resimleri, **Miktar** kaydırıcısı (%0–200), kendi ayarlarınızı kaydetme |
| **Kırp** | Serbest / Orijinal / 1:1 / 4:5 / 5:4 / 3:2 / 2:3 / 16:9 / 9:16, 90° döndürme, yatay-dikey çevirme, ±45° düzeltme (otomatik doldurma) |
| **Maskeleme** | 4'e kadar radyal ve doğrusal degrade maske; pozlama, kontrast, vurgular, gölgeler, sıcaklık, renk tonu, doygunluk, netlik; ters çevirme, maske alanını gösterme |
| **Otomatik** | Histograma göre otomatik pozlama / ton / beyaz dengesi |
| **Işık** | Pozlama, Kontrast, Vurgular, Gölgeler, Beyazlar, Siyahlar |
| **Renk** | Sıcaklık, Renk tonu, Canlılık, Doygunluk · 8 kanallı **HSL karıştırıcı** · **Renk derecelendirme** (Gölgeler / Orta tonlar / Vurgular / Genel çarkları, Denge) |
| **Eğri** | RGB + Kırmızı/Yeşil/Mavi ton eğrileri, histogram arka planı |
| **Efektler** | Doku, Netlik, Puslanmayı gider, Vinyet (miktar/orta nokta/geçiş), Gren (miktar/boyut) |
| **Ayrıntı** | Keskinleştirme, Gürültü azaltma (kenar korumalı) |
| **Genel** | Geri al / yinele, basılı tutarak önce-sonra, canlı RGB histogram, iki parmakla yakınlaştırma & çift dokunuş, ayarları kopyala/yapıştır, otomatik kaydetme |
| **Dışa aktar** | Tam çözünürlük / 2048 / 1080 px, JPEG (kalite) veya PNG, paylaşım menüsü veya indirme |

İpucu: Herhangi bir kaydırıcının etiketine **çift dokunmak** onu varsayılana döndürür.

## Çalıştırma

Derleme adımı yoktur; dosyaları herhangi bir statik sunucuyla yayınlamanız yeterli:

```bash
python3 -m http.server 8080
# veya
npx serve .
```

Ardından `http://localhost:8080` adresini açın. Telefona kurmak için siteyi HTTPS üzerinden yayınlayın
(GitHub Pages, Netlify, Vercel vb.) ve tarayıcı menüsünden **Ana Ekrana Ekle**'yi seçin.

## Yapı

```
index.html            Uygulama iskeleti
css/app.css           Koyu, mobil öncelikli arayüz
js/app.js             Kütüphane, düzenleyici, geçmiş, yakınlaştırma, dışa aktarma
js/renderer.js        WebGL işleme motoru (tek geçişli fragment shader)
js/panels.js          Düzenleme panelleri
js/settings.js        Ayar modeli, hazır ayarlar, otomatik ton
js/analyze.js         Görüntü analizi ve akıllı öneriler
js/heal.js            Akıllı silme: koordinat dönüşümü, maske, worker yönetimi
js/inpaint-worker.js  Çok ölçekli PatchMatch içerik duyarlı doldurma
js/crop.js            Kırpma katmanı
js/masks.js           Maske katmanı
js/curve.js           Monoton kübik ton eğrisi → LUT
js/db.js              IndexedDB depolama
sw.js                 Çevrimdışı önbellek (service worker)
```

## İşleme sırası

Akıllı silme (kaynak görüntüde) → gürültü azaltma → keskinleştirme/doku → (maske ağırlıkları) → beyaz dengesi → puslanmayı gider → pozlama →
vurgular/gölgeler/beyazlar/siyahlar → kontrast → netlik → ton eğrisi → HSL → renk derecelendirme →
canlılık/doygunluk → vinyet → gren. Düzenlemeler tahribatsızdır; orijinal dosya hiç değiştirilmez.

## Yerel (native) uygulama

Uygulama mağazası sürümü gerekirse aynı kod [Capacitor](https://capacitorjs.com/) ile Android/iOS projesine sarılabilir.
