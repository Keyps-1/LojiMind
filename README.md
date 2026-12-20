# LojiMind Foto

Telefon için, Lightroom Mobile tarzında **gerçek zamanlı fotoğraf düzenleme uygulaması**.
Tarayıcıda çalışan bir PWA'dır: telefonda açıp **“Ana Ekrana Ekle”** ile uygulama gibi kurulur, çevrimdışı çalışır.
Tüm işleme WebGL ile cihazın GPU'sunda yapılır; fotoğraflar hiçbir sunucuya gönderilmez (IndexedDB'de cihazda saklanır).

## Özellikler

| Bölüm | İçerik |
|---|---|
| **Öneriler** | Fotoğraf analizi (parlaklık, kontrast, patlamış vurgular / gömülmüş gölgeler, beyaz dengesi kayması, doygunluk, baskın renkler, sahne algılama: gökyüzü, doğa, ten/portre, düşük ışık, pus, HDR) → gerekçeli **hızlı düzeltmeler** (tek dokunuşla ya da “Tümünü uygula”) ve bu fotoğrafa özel **önerilen görünümler** (Dengeli, Dramatik gökyüzü, Canlı doğa, Doğal portre, Gece aydınlatma, HDR, sinematik, pastel, fotoğrafa göre karıştırılmış S&B) |
| **Sihirli Sil (YZ)** | Silmek istediğiniz nesneye **dokunun**: yapay zeka (SlimSAM / Segment Anything) nesnenin sınırlarını otomatik bulur; “Ekle / Çıkar” dokunuşlarıyla seçimi düzeltin, “Seçili nesneyi sil”e basın. Boşluk üretken YZ modeli (MI-GAN) ile sahneye uygun şekilde yeniden çizilir; düz yüzeylerde (gökyüzü, duvar) otomatik olarak doku yöntemine geçilir. Modeller cihazda çalışır, fotoğraf hiçbir sunucuya gönderilmez |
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

Derleme adımı yoktur; uygulama düz HTML/CSS/JS dosyalarından oluşur ve herhangi bir statik sunucuyla çalışır.

### 1) Bilgisayarda denemek

```bash
git clone https://github.com/Keyps-1/LojiMind.git
cd LojiMind
python3 -m http.server 8080      # veya: npx serve .
```

Tarayıcıda **http://localhost:8080** adresini açın (Chrome / Edge / Safari / Firefox).
Telefon görünümü için geliştirici araçlarında (F12) cihaz modunu açabilirsiniz.

**Windows:** klasördeki **`baslat.bat`** dosyasına çift tıklayın; Python (`py`) ya da Node.js ile sunucuyu başlatıp tarayıcıyı açar.
Elle başlatmak için `python3` yerine `py -m http.server 8080` yazın (Windows'ta komutun adı genelde `py`dir).

> `index.html` dosyasını doğrudan çift tıklayarak (`file://`) açmayın; modüller ve worker'lar bir sunucu gerektirir.

### 2) Telefona kurmak (önerilen: GitHub Pages, ücretsiz HTTPS)

1. GitHub'da depoya gidin → **Settings → Pages**.
2. **Source: Deploy from a branch**, dal olarak kodun bulunduğu dalı (ör. `main`) ve klasör olarak **/ (root)** seçip kaydedin.
3. Birkaç dakika sonra adres hazır olur: **https://keyps-1.github.io/LojiMind/**
4. Bu adresi telefonda açın:
   - **iPhone (Safari):** Paylaş ⬆️ → **Ana Ekrana Ekle**
   - **Android (Chrome):** ⋮ menü → **Uygulamayı yükle / Ana ekrana ekle**
5. Artık uygulama simgesinden tam ekran açılır ve çevrimdışı çalışır.

Netlify, Vercel veya Cloudflare Pages'e klasörü sürükleyip bırakmak da aynı sonucu verir. Telefonun HTTPS ile açması önemlidir:
yerel ağdaki `http://192.168.x.x:8080` adresi açılır ama tarayıcılar orada çevrimdışı önbelleğe ve “ana ekrana ekle”ye izin vermez.

### Yapay zeka modelleri hakkında

- “Sihirli seçim” ilk kullanıldığında modeller bir kez indirilir: nesne seçme ~14 MB + doldurma ~28 MB + çalışma zamanı ~15 MB.
  İlerleme ekranda gösterilir; sonrasında tarayıcı önbelleğinden açılır ve **internet olmadan** çalışır.
- Kaynaklar: `cdn.jsdelivr.net` (ONNX Runtime Web) ve `huggingface.co` (Xenova/slimsam-77-uniform, andraniksargsyan/migan).
- İnternet yoksa ya da model yüklenemezse silme işlemi otomatik olarak cihaz içi doku yöntemine geçer.
- “Yapay zeka ile doldur” anahtarı kapatılırsa hiçbir model indirilmez (fırça + doku yöntemi).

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
js/ai.js, ai-worker.js  YZ: SlimSAM nesne seçimi + MI-GAN üretken doldurma (ONNX Runtime Web)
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
