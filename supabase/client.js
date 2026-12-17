(function () {
  "use strict";

  if (!window.SUPABASE_CONFIG) {
    console.error("[Supabase] config.js belum dimuat. Pastikan urutan <script> benar.");
    return;
  }

  if (!window.supabase || typeof window.supabase.createClient !== "function") {
    console.error("[Supabase] assets/vendor/js/supabase.min.js belum dimuat.");
    return;
  }

  var cfg = window.SUPABASE_CONFIG;
  if (!cfg.url || /YOUR-PROJECT-REF/i.test(cfg.url)) {
    console.warn("[Supabase] URL belum dikonfigurasi. Isi supabase/config.js terlebih dahulu.");
  }
  if (!cfg.anonKey || /YOUR-ANON/i.test(cfg.anonKey)) {
    console.warn("[Supabase] Anon Key belum dikonfigurasi. Isi supabase/config.js terlebih dahulu.");
  }

  window.supabaseClient = window.supabase.createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });

  window.explainSupabaseError = function (error) {
    if (!error) return "Kesalahan tidak diketahui.";
    var message = String(error.message || error.error_description || error.msg || "");
    var code = error.code || error.error_code || "";

    if (code === "42501" || /permission denied for table/i.test(message)) {
      return "Database menolak operasi (izin RLS/GRANT belum lengkap). " +
        "Jalankan ulang supabase/fix-schema.sql di SQL Editor Supabase.";
    }
    if (/duplicate key|unique.*constraint/i.test(message)) {
      return "Nomor registrasi/email sudah terdaftar. Gunakan email lain.";
    }
    if (/network|fetch|Failed to fetch|timeout/i.test(message)) {
      return "Koneksi ke server gagal. Periksa jaringan Anda lalu coba lagi.";
    }
    if (/JWT|token|expired/i.test(message)) {
      return "Sesi berakhir. Muat ulang halaman lalu login kembali.";
    }
    if (/Bucket not found|bucket/i.test(message)) {
      return "Bucket storage 'payment-proofs' belum ada. Jalankan supabase/schema.sql.";
    }
    if (/row-level security|new row violates/i.test(message)) {
      return "Akses ditolak oleh kebijakan keamanan database.";
    }
    if (/Invalid login credentials/i.test(message)) {
      return "Email atau password salah.";
    }
    return message || "Terjadi kesalahan pada server.";
  };
})();
