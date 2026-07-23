const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const multer = require('multer');
const pdfParse = require('pdf-parse');
const bwipjs = require('bwip-js');
const path = require('path');
const fs = require('fs');

const app = express();
const upload = multer({ dest: 'uploads/' });

app.use(express.json());
app.use(express.static('public'));

// --- INITIALIZE DATABASE ---
const db = new sqlite3.Database('./database.db', (err) => {
  if (err) console.error('Error db:', err.message);
  else console.log('Database SQLite terhubung.');
});

db.serialize(() => {
  // Tabel Barang
  db.run(`CREATE TABLE IF NOT EXISTS barang (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    nama TEXT,
    stok INTEGER
  )`);

  // Tabel Transaksi Peminjaman/Pengembalian
  db.run(`CREATE TABLE IF NOT EXISTS transaksi (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    barang_id INTEGER,
    peminjam TEXT,
    tipe TEXT,
    jumlah INTEGER,
    tanggal DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(barang_id) REFERENCES barang(id)
  )`);
});

// --- API ENDPOINTS ---

// 1. Get Semua Barang
app.get('/api/barang', (req, res) => {
  db.all('SELECT * FROM barang ORDER BY id DESC', [], (err, rows) => {
    if (err) {
      console.error('Error GET /api/barang:', err.message);
      return res.status(500).json({ error: err.message });
    }
    res.json(rows || []);
  });
});

// 2. Tambah Barang Manual
app.post('/api/barang', (req, res) => {
  let { code, nama, stok } = req.body;

  if (!code || !nama || stok === undefined || stok === '') {
    return res.status(400).json({ error: 'Semua kolom (Kode, Nama, Stok) wajib diisi!' });
  }

  const stokNumber = parseInt(stok, 10);
  if (isNaN(stokNumber)) {
    return res.status(400).json({ error: 'Stok harus berupa angka!' });
  }

  db.run(
    'INSERT INTO barang (code, nama, stok) VALUES (?, ?, ?)',
    [code.trim(), nama.trim(), stokNumber],
    function (err) {
      if (err) {
        console.error('Error INSERT /api/barang:', err.message);
        return res.status(400).json({ error: 'Kode barang sudah ada atau database error!' });
      }
      res.json({ id: this.lastID, code, nama, stok: stokNumber });
    }
  );
});

// 3. Generate Barcode Image (PNG)
app.get('/api/barcode/:code', (req, res) => {
  bwipjs.toBuffer(
    {
      bcid: 'code128',
      text: req.params.code,
      scale: 3,
      height: 10,
      includetext: true,
      textxalign: 'center',
    },
    (err, png) => {
      if (err) return res.status(500).send(err);
      res.type('png').send(png);
    }
  );
});

// 4. Import Data dari PDF
app.post('/api/import-pdf', upload.single('pdf'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'File PDF wajib diunggah' });

  try {
    const dataBuffer = fs.readFileSync(req.file.path);
    const pdfData = await pdfParse(dataBuffer);
    
    const lines = pdfData.text.split('\n');
    let imported = 0;

    const stmt = db.prepare('INSERT OR REPLACE INTO barang (code, nama, stok) VALUES (?, ?, ?)');
    
    for (let line of lines) {
      const parts = line.split(',').map((s) => s.trim());
      if (parts.length >= 3 && parts[0] && !isNaN(parts[2])) {
        stmt.run(parts[0], parts[1], parseInt(parts[2]));
        imported++;
      }
    }
    stmt.finalize();

    fs.unlinkSync(req.file.path);
    res.json({ message: `Berhasil mengimpor ${imported} barang dari PDF` });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memproses file PDF: ' + err.message });
  }
});

// 5. Proses Peminjaman / Pengembalian (Scan Barcode)
app.post('/api/transaksi', (req, res) => {
  const { code, peminjam, tipe, jumlah } = req.body;
  const qty = parseInt(jumlah) || 1;

  db.get('SELECT * FROM barang WHERE code = ?', [code], (err, barang) => {
    if (err || !barang) return res.status(404).json({ error: 'Barang tidak ditemukan!' });

    if (tipe === 'PINJAM' && barang.stok < qty) {
      return res.status(400).json({ error: 'Stok barang tidak mencukupi!' });
    }

    const newStok = tipe === 'PINJAM' ? barang.stok - qty : barang.stok + qty;

    db.run('UPDATE barang SET stok = ? WHERE id = ?', [newStok, barang.id], (err) => {
      if (err) return res.status(500).json({ error: err.message });

      db.run(
        'INSERT INTO transaksi (barang_id, peminjam, tipe, jumlah) VALUES (?, ?, ?, ?)',
        [barang.id, peminjam, tipe, qty],
        function () {
          res.json({ message: `Transaksi ${tipe} berhasil!`, stokBaru: newStok });
        }
      );
    });
  });
});

// 6. Get Riwayat Transaksi
app.get('/api/transaksi', (req, res) => {
  const sql = `
    SELECT t.id, b.nama, b.code, t.peminjam, t.tipe, t.jumlah, t.tanggal 
    FROM transaksi t 
    JOIN barang b ON t.barang_id = b.id 
    ORDER BY t.id DESC LIMIT 20`;
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server berjalan di http://localhost:${PORT}`));