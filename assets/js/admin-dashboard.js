(function () {
  "use strict";

  var state = {
    participants: [],
    filtered: [],
    currentPage: 1,
    pageSize: 20,
    filterStatus: "all",
    filterCat: "all",
    search: "",
    currentDetail: null,
    currentProofBlob: null,
    adminEmail: "",
    adminInitial: "A",
    adminId: null
  };

  var $ = function (id) { return document.getElementById(id); };
  var elLoading = $("loadingState");
  var elError   = $("errorState");
  var elErrorText = $("errorStateText");
  var elEmpty   = $("emptyState");
  var elTable   = $("tableWrap");
  var elTbody   = $("participantTbody");
  var elSearch  = $("searchInput");
  var elRefresh = $("refreshButton");
  var elRetry   = $("retryLoadButton");
  var elPrev    = $("prevPage");
  var elNext    = $("nextPage");
  var elPageInfo= $("pageInfo");
  var elPagin   = $("pagination");
  var elLogout  = $("logoutButton");
  var elAdminEmail = $("adminEmail");
  var elAdminAvatar = $("adminAvatar");
  var elModal   = $("detailModal");
  var elModalClose = $("modalClose");
  var elLightbox = $("lightbox");
  var elLightboxClose = $("lightboxClose");
  var elToast   = $("toast");

  var toastTimer = null;
  function toast(msg, isError) {
    elToast.textContent = msg;
    elToast.classList.toggle("error", !!isError);
    elToast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      elToast.classList.remove("show");
    }, 3200);
  }

  function rupiah(n) {
    n = Number(n) || 0;
    return "Rp " + n.toLocaleString("id-ID");
  }
  function formatDate(iso) {
    if (!iso) return "—";
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return "—";
      return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
    } catch (e) { return "—"; }
  }
  function formatDateTime(iso) {
    if (!iso) return "—";
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return "—";
      return d.toLocaleString("id-ID", {
        day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit"
      });
    } catch (e) { return "—"; }
  }
  function escapeHtml(s) {
    if (s === null || s === undefined) return "—";
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function statusLabel(s) {
    if (s === "verified") return "Berhasil";
    if (s === "rejected") return "Ditolak";
    if (s === "pending")  return "Menunggu";
    if (s === "unpaid")   return "Belum Bayar";
    return s || "—";
  }

  // ============ SESSION & ROLE GUARD ============
  async function guardAccess() {
    if (!window.supabaseClient) {
      redirectLogin("denied", "Sistem belum dikonfigurasi.");
      return false;
    }
    var { data, error } = await window.supabaseClient.auth.getSession();
    if (error || !data || !data.session) {
      redirectLogin("expired");
      return false;
    }
    state.adminId = data.session.user.id;
    var { data: prof, error: pErr } = await window.supabaseClient
      .from("profiles")
      .select("role, email")
      .eq("id", data.session.user.id)
      .maybeSingle();

    if (pErr || !prof || prof.role !== "admin") {
      console.warn("[dashboard] akses ditolak:", pErr && pErr.message);
      await window.supabaseClient.auth.signOut();
      redirectLogin("denied");
      return false;
    }
    state.adminEmail = prof.email || data.session.user.email || "admin";
    state.adminInitial = (state.adminEmail[0] || "A").toUpperCase();
    return true;
  }

  function redirectLogin(reason, message) {
    var url = "admin.html?";
    if (reason === "expired") url += "expired=1";
    else if (reason === "denied") url += "denied=1";
    else url += "logout=1";
    if (message) console.warn("[dashboard]", message);
    window.location.replace(url);
  }

  function listenAuthChanges() {
    if (!window.supabaseClient) return;
    window.supabaseClient.auth.onAuthStateChange(function (event, session) {
      if ((event === "SIGNED_OUT" || event === "USER_UPDATED" || event === "TOKEN_REFRESHED") && !session) {
        redirectLogin("expired");
      }
    });
  }

  // ============ LOAD PARTICIPANTS ============
  window.loadParticipants = async function () {
    showState("loading");
    try {
      var { data, error } = await window.supabaseClient
        .from("participants")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) {
        console.error("[dashboard] load error:", error.message);
        elErrorText.textContent = "Gagal memuat data peserta: " + friendlyError(error);
        showState("error");
        return;
      }
      state.participants = data || [];
      applyFilters();
      renderStats();
      showState(state.filtered.length ? "table" : "empty");
    } catch (e) {
      console.error("[dashboard] load exception:", e);
      elErrorText.textContent = "Terjadi kesalahan saat memuat data.";
      showState("error");
    }
  };

  function friendlyError(err) {
    var m = (err && err.message) ? err.message : "";
    if (/permission|policy|rls|42501/i.test(m)) {
      return "akses ditolak. Akun Anda mungkin bukan admin, atau jalankan supabase/fix-schema.sql di SQL Editor.";
    }
    if (/network|fetch/i.test(m)) return "koneksi bermasalah. Periksa jaringan Anda.";
    return m || "silakan coba lagi.";
  }

  // ============ FILTERS ============
  function applyFilters() {
    var f = state.filterStatus, c = state.filterCat, s = state.search.trim().toLowerCase();
    state.filtered = state.participants.filter(function (p) {
      if (f !== "all" && p.payment_status !== f) return false;
      if (c !== "all" && p.kategori !== c) return false;
      if (s) {
        var hay = [
          p.nama, p.email, p.whatsapp, p.referensi, p.kota, p.kategori,
          p.nomor_registrasi
        ].map(function (x) { return (x || "").toString().toLowerCase(); }).join(" | ");
        if (hay.indexOf(s) === -1) return false;
      }
      return true;
    });
    state.currentPage = 1;
    renderTable();
  }

  // ============ RENDER STATS ============
  function renderStats() {
    var all = state.participants;
    $("statTotal").textContent = all.length;
    var verifiedCount = countByStatus(all, "verified");
    var verifiedAmount = all
      .filter(function (p) { return p.payment_status === "verified"; })
      .reduce(function (sum, p) { return sum + (Number(p.harga) || 0); }, 0);
    $("statVerified").textContent = verifiedCount;
    $("statVerifiedAmount").textContent = rupiah(verifiedAmount);
    $("statPending").textContent  = countByStatus(all, "pending");
    $("statRejected").textContent = countByStatus(all, "rejected");
    $("statUnpaid").textContent   = countByStatus(all, "unpaid");
  }
  function countByStatus(arr, s) {
    return arr.filter(function (p) { return p.payment_status === s; }).length;
  }

  // ============ RENDER TABLE ============
  function renderTable() {
    var arr = state.filtered;
    var total = arr.length;
    var totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    if (state.currentPage > totalPages) state.currentPage = totalPages;
    if (state.currentPage < 1) state.currentPage = 1;
    var start = (state.currentPage - 1) * state.pageSize;
    var page = arr.slice(start, start + state.pageSize);

    if (total === 0) {
      elTbody.innerHTML = "";
      elTable.style.display = "none";
      elPagin.style.display = "none";
      elEmpty.style.display = "block";
      return;
    }
    elEmpty.style.display = "none";
    elTable.style.display = "block";

    var html = "";
    page.forEach(function (p, idx) {
      var num = start + idx + 1;
      var cat = escapeHtml(p.kategori || "-");
      var hasProof = !!p.payment_proof_path;
      var regNo = escapeHtml(p.nomor_registrasi || "—");
      html += '<tr data-id="' + p.id + '">' +
        '<td data-label="#" class="cell-num">' + num + '</td>' +
        '<td data-label="Nama" class="cell-name-cell">' +
          '<div class="cell-name">' + escapeHtml(p.nama) + '</div>' +
          '<div class="cell-email">' + escapeHtml(p.email) + '</div>' +
        '</td>' +
        '<td data-label="No. Registrasi" class="cell-regno">' + regNo + '</td>' +
        '<td data-label="Kategori"><span class="cat-badge cat-' + cat + '">' + cat + '</span></td>' +
        '<td data-label="WhatsApp">' + escapeHtml(p.whatsapp || "—") + '</td>' +
        '<td data-label="Total">' + rupiah(p.harga) + '</td>' +
        '<td data-label="Bukti Bayar">' +
          '<span class="proof-indicator ' + (hasProof ? "has-proof" : "") + '">' +
            '<span class="proof-dot"></span>' +
            (hasProof ? "Tersedia" : "Tidak ada") +
          '</span>' +
        '</td>' +
        '<td data-label="Status"><span class="status-pill ' + p.payment_status + '">' + statusLabel(p.payment_status) + '</span></td>' +
        '<td data-label="Aksi" class="cell-action-cell">' +
          '<button class="btn-action" data-action="detail" data-id="' + p.id + '">Detail</button>' +
        '</td>' +
      '</tr>';
    });
    elTbody.innerHTML = html;

    if (total > state.pageSize) {
      elPagin.style.display = "flex";
      elPrev.disabled = state.currentPage <= 1;
      elNext.disabled = state.currentPage >= totalPages;
      elPageInfo.textContent = state.currentPage + " / " + totalPages;
    } else {
      elPagin.style.display = "none";
    }
  }

  // ============ STATE SWITCH ============
  function showState(name) {
    elLoading.style.display = "none";
    elError.style.display   = "none";
    elEmpty.style.display   = "none";
    elTable.style.display   = "none";
    elPagin.style.display   = "none";
    if (name === "loading") elLoading.style.display = "block";
    if (name === "error")   elError.style.display = "block";
    if (name === "empty")   elEmpty.style.display = "block";
    if (name === "table")   { elTable.style.display = "block"; }
  }

  // ============ DETAIL MODAL ============
  async function openDetail(id) {
    var p = state.participants.find(function (x) { return x.id === id; });
    if (!p) return;
    state.currentDetail = p;
    state.currentProofBlob = null;

    $("modalTitle").textContent = p.nama || "Peserta";
    $("modalRegNo").textContent = p.nomor_registrasi || "tanpa nomor";
    $("modalStatus").innerHTML = '<span class="status-pill ' + p.payment_status + '">' + statusLabel(p.payment_status) + '</span>';
    $("modalCategory").textContent = p.kategori || "—";
    $("modalRegistered").textContent = "Terdaftar " + formatDateTime(p.created_at);
    $("modalEmail").textContent = p.email || "—";
    $("modalWhatsapp").textContent = p.whatsapp || "—";
    $("modalGender").textContent = p.gender || "—";
    $("modalBirth").textContent = formatDate(p.tanggal_lahir);
    $("modalNat").textContent = p.kewarganegaraan || "—";
    $("modalCity").textContent = p.kota || "—";
    $("modalAddress").textContent = p.alamat || "—";
    $("modalJersey").textContent = p.jersey || "—";
    $("modalTotal").textContent = rupiah(p.harga);
    $("modalRef").textContent = p.referensi || "—";

    // Reset status buttons
    document.querySelectorAll(".btn-status").forEach(function (b) {
      b.classList.remove("active");
      b.disabled = false;
    });
    var activeBtn = document.querySelector('.btn-status[data-status="' + p.payment_status + '"]');
    if (activeBtn) activeBtn.classList.add("active");
    $("statusNote").textContent = "";
    $("adminNote").value = p.admin_note || "";
    $("adminNote").classList.remove("invalid");

    // Reset proof
    $("proofImage").style.display = "none";
    $("proofError").style.display = "none";
    $("downloadProof").style.display = "none";
    $("zoomProof").style.display = "none";
    $("downloadProof").disabled = false;
    $("proofPlaceholder").style.display = "block";
    $("proofPlaceholder").textContent = "Memuat bukti pembayaran…";

    elModal.classList.add("show");
    document.body.style.overflow = "hidden";

    await loadProofImage(p);
  }

  function closeModal() {
    elModal.classList.remove("show");
    document.body.style.overflow = "";
    state.currentDetail = null;
    state.currentProofBlob = null;
    var img = $("proofImage");
    if (img.dataset.objectUrl) {
      URL.revokeObjectURL(img.dataset.objectUrl);
      delete img.dataset.objectUrl;
    }
    $("lightboxImage").src = "";
  }

  // ============ LOAD PROOF (SIGNED URL + BLOB) ============
  async function loadProofImage(p) {
    if (!p.payment_proof_path) {
      $("proofPlaceholder").style.display = "none";
      $("proofError").style.display = "block";
      $("proofError").textContent = "Peserta belum mengunggah bukti pembayaran (status: Belum Membayar).";
      return;
    }

    // Path tersimpan sebagai "payment-proofs/<nama-file>"; ambil nama filenya.
    var parts = String(p.payment_proof_path).split("/");
    var fileName = parts[parts.length - 1];

    try {
      var { data, error } = await window.supabaseClient
        .storage
        .from("payment-proofs")
        .createSignedUrl(fileName, 300); // 5 menit

      if (error || !data || !data.signedUrl) {
        console.warn("[proof] signed url error:", error && error.message);
        $("proofPlaceholder").style.display = "none";
        $("proofError").style.display = "block";
        $("proofError").textContent =
          "Gagal membuat tautan bukti pembayaran: " +
          (window.explainSupabaseError ? window.explainSupabaseError(error) : "kesalahan tidak diketahui.");
        return;
      }

      // Fetch sebagai blob: gambar tampil via ObjectURL dan blob dipakai
      // untuk tombol Unduh (tanpa mengekspos signed URL di DOM).
      var resp = await fetch(data.signedUrl);
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      var blob = await resp.blob();
      state.currentProofBlob = blob;

      var url = URL.createObjectURL(blob);
      var img = $("proofImage");
      img.src = url;
      img.dataset.objectUrl = url;
      img.style.display = "block";
      $("proofPlaceholder").style.display = "none";
      $("downloadProof").style.display = "inline-flex";
      $("zoomProof").style.display = "inline-flex";
      $("downloadProof").onclick = function () { downloadProof(p, blob); };
      $("zoomProof").onclick = function () { openLightbox(p, blob); };
    } catch (e) {
      console.warn("[proof] fetch exception:", e);
      $("proofPlaceholder").style.display = "none";
      $("proofError").style.display = "block";
      $("proofError").textContent = "Bukti pembayaran tidak dapat dimuat (jaringan atau izin bermasalah).";
    }
  }

  function downloadProof(p, blob) {
    try {
      var ext = "jpg";
      var fn = (p.payment_proof_path || "").split(".").pop();
      if (fn && /^[a-z0-9]{1,5}$/i.test(fn)) ext = fn.toLowerCase();
      var regNo = (p.nomor_registrasi || "peserta").replace(/[^\w-]/g, "");
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "bukti-bayar-" + regNo + "." + ext;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
      toast("Bukti pembayaran diunduh.");
    } catch (e) {
      toast("Gagal mengunduh bukti pembayaran.", true);
    }
  }

  // ============ LIGHTBOX (ZOOM) ============
  function openLightbox(p, blob) {
    var url = URL.createObjectURL(blob);
    $("lightboxImage").src = url;
    elLightbox.classList.add("show");
    elLightbox.setAttribute("aria-hidden", "false");
  }
  function closeLightbox() {
    $("lightboxImage").src = "";
    elLightbox.classList.remove("show");
    elLightbox.setAttribute("aria-hidden", "true");
  }

  // ============ CHANGE PAYMENT STATUS ============
  async function changeStatus(newStatus) {
    var p = state.currentDetail;
    if (!p) return;
    if (p.payment_status === newStatus) {
      $("statusNote").textContent = "Status saat ini sudah: " + statusLabel(newStatus) + ".";
      return;
    }

    var note = $("adminNote").value.trim();
    if (newStatus === "rejected" && !note) {
      $("adminNote").classList.add("invalid");
      $("statusNote").textContent = "Catatan wajib diisi saat menolak bukti pembayaran.";
      toast("Isi catatan penolakan terlebih dahulu.", true);
      return;
    }

    document.querySelectorAll(".btn-status").forEach(function (b) { b.disabled = true; });
    $("statusNote").textContent = "Memperbarui status…";

    try {
      var updates = {
        payment_status: newStatus,
        updated_at: new Date().toISOString()
      };
      if (newStatus === "verified") {
        updates.admin_note = note || p.admin_note || null;
        updates.verified_at = new Date().toISOString();
        updates.verified_by = state.adminId;
      } else if (newStatus === "rejected") {
        updates.admin_note = note;
        updates.verified_at = new Date().toISOString();
        updates.verified_by = state.adminId;
      } else { // pending (dikembalikan ke menunggu)
        updates.admin_note = note || null;
        updates.verified_at = null;
        updates.verified_by = null;
      }

      var { error } = await window.supabaseClient
        .from("participants")
        .update(updates)
        .eq("id", p.id);

      if (error) {
        console.error("[status] update error:", error.message);
        $("statusNote").textContent = "Gagal memperbarui status: " + friendlyError(error);
        document.querySelectorAll(".btn-status").forEach(function (b) { b.disabled = false; });
        toast("Gagal mengubah status pembayaran.", true);
        return;
      }

      // Perbarui state lokal + tabel + stats
      p.payment_status = newStatus;
      p.admin_note = updates.admin_note || null;
      p.verified_at = updates.verified_at;
      p.verified_by = updates.verified_by;

      document.querySelectorAll(".btn-status").forEach(function (b) {
        b.classList.remove("active");
        b.disabled = false;
      });
      var activeBtn = document.querySelector('.btn-status[data-status="' + newStatus + '"]');
      if (activeBtn) activeBtn.classList.add("active");
      $("modalStatus").innerHTML = '<span class="status-pill ' + newStatus + '">' + statusLabel(newStatus) + '</span>';
      $("statusNote").textContent = "Status diperbarui menjadi: " + statusLabel(newStatus) +
        (newStatus === "rejected" ? " (catatan tersimpan untuk peserta)" : ".");
      toast(newStatus === "rejected"
        ? "Pembayaran ditolak dengan catatan."
        : "Status pembayaran diperbarui: " + statusLabel(newStatus) + ".");
      renderTable();
      renderStats();
    } catch (e) {
      console.error("[status] exception:", e);
      $("statusNote").textContent = "Terjadi kesalahan saat memperbarui status.";
      document.querySelectorAll(".btn-status").forEach(function (b) { b.disabled = false; });
      toast("Gagal mengubah status pembayaran.", true);
    }
  }

  // ============ LOGOUT ============
  async function doLogout() {
    try {
      await window.supabaseClient.auth.signOut();
    } catch (e) {}
    redirectLogin("logout");
  }

  // ============ EVENT BINDINGS ============
  function bindEvents() {
    var searchTimer = null;
    elSearch.addEventListener("input", function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        state.search = elSearch.value;
        applyFilters();
        if (state.filtered.length === 0) showState("empty");
        else showState("table");
      }, 250);
    });

    elRefresh.addEventListener("click", function () {
      elRefresh.classList.add("loading");
      elRefresh.disabled = true;
      loadParticipants().finally(function () {
        elRefresh.classList.remove("loading");
        elRefresh.disabled = false;
      });
    });
    elRetry.addEventListener("click", function () { loadParticipants(); });

    document.querySelectorAll('input[name="filterStatus"]').forEach(function (r) {
      r.addEventListener("change", function () {
        state.filterStatus = r.value;
        applyFilters();
        showState(state.filtered.length ? "table" : "empty");
      });
    });
    document.querySelectorAll('input[name="filterCat"]').forEach(function (r) {
      r.addEventListener("change", function () {
        state.filterCat = r.value;
        applyFilters();
        showState(state.filtered.length ? "table" : "empty");
      });
    });

    elPrev.addEventListener("click", function () {
      if (state.currentPage > 1) { state.currentPage--; renderTable(); }
    });
    elNext.addEventListener("click", function () {
      var totalPages = Math.max(1, Math.ceil(state.filtered.length / state.pageSize));
      if (state.currentPage < totalPages) { state.currentPage++; renderTable(); }
    });

    elTbody.addEventListener("click", function (e) {
      var btn = e.target.closest('[data-action="detail"]');
      if (btn) {
        e.stopPropagation();
        openDetail(btn.getAttribute("data-id"));
        return;
      }
      var tr = e.target.closest("tr[data-id]");
      if (tr) openDetail(tr.getAttribute("data-id"));
    });

    elModalClose.addEventListener("click", closeModal);
    elModal.addEventListener("click", function (e) {
      if (e.target === elModal) closeModal();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (elLightbox.classList.contains("show")) { closeLightbox(); return; }
        if (elModal.classList.contains("show")) closeModal();
      }
    });
    elLightbox.addEventListener("click", function (e) {
      if (e.target === elLightbox) closeLightbox();
    });
    elLightboxClose.addEventListener("click", closeLightbox);

    document.querySelectorAll(".btn-status").forEach(function (b) {
      b.addEventListener("click", function () {
        changeStatus(b.getAttribute("data-status"));
      });
    });

    elLogout.addEventListener("click", doLogout);
  }

  // ============ INIT ============
  async function init() {
    bindEvents();
    var ok = await guardAccess();
    if (!ok) return;
    elAdminEmail.textContent = state.adminEmail;
    elAdminAvatar.textContent = state.adminInitial;
    listenAuthChanges();
    await loadParticipants();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
