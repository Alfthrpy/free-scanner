# Pindai Berkas

Scanner dokumen gratis yang jalan langsung di browser, cocok untuk menyiapkan berkas CPNS (ijazah, transkrip, KTP, surat). Hasil foto dibuat rapi seperti hasil mesin scanner, lalu bisa disimpan jadi PDF atau JPG dengan batas ukuran tertentu.

Versi online: https://pindai-berkas.pages.dev

Semua proses terjadi di perangkat pengguna. Foto dan file tidak diunggah ke server mana pun.

## Fitur

- Deteksi tepi kertas otomatis, bisa digeser manual dengan kaca pembesar. Layar atur tepi menjelaskan masalahnya secara spesifik: kertas terpotong tepi foto, sisi yang tidak pasti (digaris merah putus-putus), atau tepi kurang yakin.
- Cek kejelasan foto sebelum disimpan: buram, ada pantulan cahaya, terlalu gelap, dan teks yang tampak menyamping (saran putar). Peringatannya tidak memblokir; halaman yang tetap dipakai diberi lencana "Agak buram" di daftar.
- Meluruskan foto yang miring atau condong (koreksi perspektif), dengan pilihan ukuran kertas: A4, F4/Folio, KTP, pas foto.
- Mode hasil: Ajaib (latar putih bersih, bayangan hilang), Warna (untuk KTP dan dokumen berwarna), Abu-abu, Hitam putih, Asli.
- Pengatur ketajaman dan tebal tinta.
- Impor PDF atau gambar yang sudah ada, lalu gabung jadi satu PDF.
- Pilih halaman mana yang mau disimpan, jadi satu kumpulan scan bisa dipecah jadi beberapa file.
- Kompres otomatis ke batas ukuran (misalnya 200 KB, 500 KB, 1 MB). Halaman hitam putih disimpan 1-bit supaya kecil tapi tetap tajam.
- Bisa dipasang sebagai aplikasi (PWA) dan halaman tersimpan di perangkat.

## Tampilan

Tampilan mengikuti kanvas desain "Pindai Berkas": latar netral, satu aksen biru tinta, status selalu berupa kata dan ikon (bukan warna saja), target sentuh minimal 44 px, aksi utama di bawah. Token ada di awal `app/style.css`. Font Schibsted Grotesk dan IBM Plex Mono (SIL OFL 1.1) disajikan dari `app/fonts/`, jadi tidak butuh internet.

Hasil unduhan menampilkan vonis ukuran terhadap batas: Aman (sampai 85% batas), Mepet, atau Melebihi batas, lengkap dengan bilah ukuran per halaman.

## Struktur

```
app/      Situs statis, siap dipasang apa adanya
  index.html, style.css
  app.js      Alur layar: daftar halaman, atur tepi, edit
  core.js     Deteksi tepi, koreksi perspektif, pengolahan gambar
  worker.js   Menjalankan core.js di Web Worker
  import.js   Impor PDF dan gambar (pdf.js dimuat dari CDN saat dibutuhkan)
  export.js   Pembuat PDF/JPG dan kompres ke batas ukuran
  select.js   Pilihan halaman yang disimpan
  ui.js       Pilihan batas ukuran, petunjuk mode, tombol navigasi
  sw.js, manifest.webmanifest, ikon
tools/    Skrip uji akurasi deteksi tepi dan kompresi
sampel/   Contoh foto dan PDF untuk dicoba
```

## Menjalankan di komputer sendiri

Tidak perlu build. Cukup sajikan folder `app` lewat server statis apa saja, misalnya:

```
cd app
python3 -m http.server 8080
```

Lalu buka http://localhost:8080. Kamera di HP butuh HTTPS, jadi untuk mencoba dari HP pakai versi yang sudah dipasang di Cloudflare Pages.

## Pasang di Cloudflare Pages

Dengan Wrangler:

```
npx wrangler pages project create pindai-berkas --production-branch main
npx wrangler pages deploy app --project-name pindai-berkas
```

Atau lewat dashboard Cloudflare: Workers & Pages, Create, Pages, sambungkan repo ini. Isi build command dengan kosong dan build output directory dengan `app`.

## Uji akurasi

Butuh Node.js serta Python 3 dengan numpy dan Pillow.

```
python3 tools/gen.py test/in      # buat foto uji sintetis beserta posisi sudut sebenarnya
node tools/run.js test/in test/out magic,color,bw
```

Kasus sulit (meja putih, kertas terpotong, dua dokumen, pantulan, tangan menutup sudut) dan penilaian kejelasan foto:

```
python3 tools/gen_hard.py test/hard
node tools/qa.js test/hard
```

Batas yang diketahui: ambang buram dikalibrasi dengan foto sintetis dan sampel di `sampel/`, jadi perlu dicek dengan foto HP asli. Deteksi putaran 180° sengaja tidak ada: tebakannya tanpa OCR tidak andal (salah pada font sans lebar dan teks huruf kapital).

`run.js` mencetak selisih sudut hasil deteksi terhadap posisi sebenarnya untuk tiap foto, dan menyimpan hasil olahan tiap mode di folder keluaran.

