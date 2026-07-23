let codeReader = null;
let listBarangCache = [];

document.addEventListener('DOMContentLoaded', () => {
  loadBarang();
  loadTransaksi();
});

// Switch Tab Menu
function switchTab(tab) {
  document.getElementById('tab-stok').classList.toggle('hidden', tab !== 'stok');
  document.getElementById('tab-scan').classList.toggle('hidden', tab !== 'scan');
  if (tab !== 'scan') {
    stopScanner();
  }
}

// Fetch & Render Daftar Barang + Populasi Dropdown Manual
async function loadBarang() {
  try {
    const res = await fetch('/api/barang');
    if (!res.ok) throw new Error('Gagal memuat data');
    
    listBarangCache = await res.json();
    const tbody = document.getElementById('tabel-barang');
    const selectManual = document.getElementById('select-barang-manual');

    // 1. Render Tabel Stok
    if (listBarangCache.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="p-4 text-center text-gray-400">Belum ada data barang. Silakan tambah barang baru.</td></tr>`;
    } else {
      tbody.innerHTML = listBarangCache.map(b => `
        <tr class="border-b hover:bg-gray-50">
          <td class="p-3 font-mono font-bold text-gray-800">${b.code}</td>
          <td class="p-3 text-gray-700">${b.nama}</td>
          <td class="p-3"><span class="px-2.5 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-semibold">${b.stok}</span></td>
          <td class="p-3">
            <img src="/api/barcode/${encodeURIComponent(b.code)}" alt="barcode" class="h-10 cursor-pointer border p-1 bg-white rounded hover:opacity-80 transition" onclick="window.open('/api/barcode/${encodeURIComponent(b.code)}')" title="Klik untuk cetak">
          </td>
        </tr>
      `).join('');
    }

    // 2. Render Options Dropdown Input Manual
    selectManual.innerHTML = `<option value="">-- Atau Pilih Barang dari Daftar --</option>` + 
      listBarangCache.map(b => `<option value="${b.code}">${b.nama} (${b.code}) - Stok: ${b.stok}</option>`).join('');

  } catch (err) {
    console.error('Error loadBarang:', err);
  }
}

// Handler saat barang dipilih dari Dropdown Manual
function pilihBarangManual(selectElement) {
  const code = selectElement.value;
  if (code) {
    document.getElementById('tx-code').value = code;
  }
}

// Fetch & Render Riwayat Transaksi
async function loadTransaksi() {
  try {
    const res = await fetch('/api/transaksi');
    const data = await res.json();
    const tbody = document.getElementById('tabel-transaksi');

    if (data.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="p-4 text-center text-gray-400">Belum ada riwayat transaksi.</td></tr>`;
      return;
    }

    tbody.innerHTML = data.map(t => `
      <tr class="border-b text-sm hover:bg-gray-50">
        <td class="p-3 text-gray-500">${new Date(t.tanggal).toLocaleString('id-ID')}</td>
        <td class="p-3 font-medium text-gray-800">${t.nama} <span class="text-xs text-gray-400">(${t.code})</span></td>
        <td class="p-3 text-gray-700">${t.peminjam}</td>
        <td class="p-3">
          <span class="px-2 py-1 text-xs font-bold rounded ${t.tipe === 'PINJAM' ? 'bg-red-100 text-red-600' : 'bg-green-100 text-green-600'}">
            ${t.tipe}
          </span>
        </td>
        <td class="p-3 font-semibold">${t.jumlah}</td>
      </tr>
    `).join('');
  } catch (err) {
    console.error('Error loadTransaksi:', err);
  }
}

// Submit Form Tambah Barang
document.getElementById('form-barang').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = document.getElementById('code').value;
  const nama = document.getElementById('nama').value;
  const stok = document.getElementById('stok').value;

  const res = await fetch('/api/barang', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, nama, stok: parseInt(stok) })
  });

  const data = await res.json();
  if (res.ok) {
    alert('✅ Barang berhasil disimpan!');
    e.target.reset();
    loadBarang();
  } else {
    alert('⚠️ Gagal: ' + (data.error || 'Terjadi kesalahan'));
  }
});

// Submit Form Import PDF
document.getElementById('form-pdf').addEventListener('submit', async (e) => {
  e.preventDefault();
  const formData = new FormData();
  formData.append('pdf', document.getElementById('pdf-file').files[0]);

  const res = await fetch('/api/import-pdf', { method: 'POST', body: formData });
  const data = await res.json();
  alert(data.message || data.error);
  if (res.ok) {
    e.target.reset();
    loadBarang();
  }
});

// Submit Form Transaksi (Pinjam / Kembali)
document.getElementById('form-transaksi').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    code: document.getElementById('tx-code').value,
    peminjam: document.getElementById('tx-peminjam').value,
    jumlah: document.getElementById('tx-jumlah').value,
    tipe: document.getElementById('tx-tipe').value
  };

  const res = await fetch('/api/transaksi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  const data = await res.json();
  if (res.ok) {
    alert('🎉 ' + data.message);
    document.getElementById('tx-code').value = '';
    document.getElementById('tx-peminjam').value = '';
    document.getElementById('select-barang-manual').value = '';
    loadBarang();
    loadTransaksi();
  } else {
    alert('⚠️ Gagal: ' + data.error);
  }
});

// --- PERBAIKAN FITUR SCANNER KAMERA ---
async function startScanner() {
  const statusEl = document.getElementById('scan-status');
  statusEl.innerText = 'Membuka kamera...';

  try {
    if (!codeReader) {
      codeReader = new ZXing.BrowserMultiFormatReader();
    }

    // Minta akses kamera belakang (environment) atau kamera bawaan
    const videoInputDevices = await codeReader.listVideoInputDevices();
    if (videoInputDevices.length === 0) {
      alert('Tidak ada kamera yang terdeteksi di perangkat ini.');
      statusEl.innerText = 'Kamera tidak ditemukan';
      return;
    }

    // Gunakan kamera belakang jika di HP, atau kamera pertama jika di PC
    let selectedDeviceId = videoInputDevices[0].deviceId;
    for (let device of videoInputDevices) {
      if (/back|rear|belakang/i.test(device.label)) {
        selectedDeviceId = device.deviceId;
        break;
      }
    }

    statusEl.innerText = 'Kamera aktif - Arahkan ke barcode';

    codeReader.decodeFromVideoDevice(selectedDeviceId, 'video-preview', (result, err) => {
      if (result) {
        document.getElementById('tx-code').value = result.text;
        
        // Pilih otomatis item di dropdown manual jika kodenya cocok
        document.getElementById('select-barang-manual').value = result.text;

        statusEl.innerText = '✅ Barcode terdeteksi: ' + result.text;

        // Beri efek getar singkat jika di HP
        if (navigator.vibrate) navigator.vibrate(200);
      }
    });

  } catch (err) {
    console.error('Gagal membuka kamera:', err);
    statusEl.innerText = 'Error akses kamera';
    alert('Gagal membuka kamera. Pastikan memberikan izin kamera (Permission) di browser Anda atau gunakan HTTPS jika membuka dari IP HP.');
  }
}

function stopScanner() {
  if (codeReader) {
    codeReader.reset();
    document.getElementById('scan-status').innerText = 'Kamera dimatikan';
  }
}