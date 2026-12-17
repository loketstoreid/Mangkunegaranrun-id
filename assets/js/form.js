
(function () {
  "use strict";

  var EVENT_DATE = "2027-04-18";
  var SERVICE_FEE = 5000;
  var MAX_PROOF_BYTES = 5 * 1024 * 1024;
  var ALLOWED_MIME = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
  var ALLOWED_EXT = ["jpg", "jpeg", "png", "webp"];

  var PRICES = {
    "5K": { minimumAge: 12, price: 350000 },
    "10K": { minimumAge: 14, price: 450000 },
    "21K": { minimumAge: 16, price: 650000 }
  };

  var proofFile = null;
  var submitting = false;
  var lastSubmitAt = 0;
  var loadingStartedAt = 0;
  var loadingTimer = null;
  var LOADING_DURATION_MS = 180000;

  var form = document.getElementById("registrationForm");
  var loadingScreen = document.getElementById("loadingScreen");
  var loadingStatus = document.getElementById("loadingStatus");
  var loadingProgress = document.getElementById("loadingProgress");
  var confirmButton = document.getElementById("confirmButton");
  var formAlert = document.getElementById("formAlert");
  var formAlertMsg = document.getElementById("formAlertMsg");

  function $(id) {
    return document.getElementById(id);
  }

  function rupiah(value) {
    return "Rp " + new Intl.NumberFormat("id-ID", {
      maximumFractionDigits: 0
    }).format(value);
  }

  function getValue(name) {
    var el = form.elements[name];
    return el ? String(el.value).trim() : "";
  }

  function showFormError(msg) {
    formAlertMsg.textContent = msg;
    formAlert.classList.add("show");
    if (loadingScreen) loadingScreen.classList.remove("active");
  }

  function hideFormError() {
    formAlert.classList.remove("show");
  }

  function toast(msg) {
    var region = $("toast-region");
    if (!region) return;

    var t = document.createElement("div");
    t.className = "pointer-events-auto bg-text text-white text-sm rounded-xl px-4 py-3 shadow-lg max-w-xs";
    t.textContent = msg;
    region.appendChild(t);

    setTimeout(function () {
      t.style.transition = "opacity .3s";
      t.style.opacity = "0";
      setTimeout(function () {
        t.remove();
      }, 300);
    }, 3200);
  }

  function setFieldError(name, msg) {
    var input = form.elements[name] || $(name);
    var err = $("err-" + name);

    if (input && input.classList) {
      if (msg) input.classList.add("invalid");
      else input.classList.remove("invalid");
    }

    if (err) {
      err.textContent = msg || "";
      err.classList.toggle("show", !!msg);
    }
  }

  function clearAllFieldErrors() {
    document.querySelectorAll(".field-error").forEach(function (el) {
      el.classList.remove("show");
      el.textContent = "";
    });

    document.querySelectorAll(".rp-input").forEach(function (el) {
      el.classList.remove("invalid");
    });
  }

  (function initSizeChart() {
    var modal = $("sizeChartModal");
    var openBtn = $("openSizeChart");
    var closeBtn = $("closeSizeChart");

    if (!modal || !openBtn) return;

    function open() {
      modal.classList.add("open");
      modal.setAttribute("aria-hidden", "false");
      document.body.classList.add("modal-open");
      if (closeBtn) closeBtn.focus();
    }

    function close() {
      modal.classList.remove("open");
      modal.setAttribute("aria-hidden", "true");
      document.body.classList.remove("modal-open");
      openBtn.focus();
    }

    openBtn.addEventListener("click", open);

    if (closeBtn) {
      closeBtn.addEventListener("click", close);
    }

    modal.addEventListener("click", function (e) {
      if (e.target === modal) close();
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal.classList.contains("open")) {
        close();
      }
    });
  })();

  function calculateAge(birthDate, eventDate) {
    var birth = new Date(birthDate + "T00:00:00");
    var event = new Date(eventDate + "T00:00:00");

    if (isNaN(birth.getTime()) || birth > event) return -1;

    var age = event.getFullYear() - birth.getFullYear();
    var m = birth.getMonth() - event.getMonth();

    if (m > 0 || (m === 0 && event.getDate() < birth.getDate())) {
      age--;
    }

    return age;
  }

  function getSelectedCategory() {
    var radio = form.querySelector('input[name="kategori"]:checked');
    return radio ? radio.value : "";
  }

  function validWhatsapp(v) {
    var digits = v.replace(/[^\d+]/g, "");
    return /^(\+62|62|0)8\d{7,12}$/.test(digits);
  }

  function normalizeWhatsapp(v) {
    return v.replace(/[^\d+]/g, "");
  }

  function validateStep(step) {
    clearAllFieldErrors();
    var ok = true;

    if (step === 1) {
      var nama = getValue("nama");

      if (!nama || nama.length < 3) {
        setFieldError("nama", "Nama lengkap wajib diisi (minimal 3 huruf).");
        ok = false;
      }

      var email = getValue("email").toLowerCase();

      if (!email) {
        setFieldError("email", "Email wajib diisi.");
        ok = false;
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        setFieldError("email", "Format email tidak valid.");
        ok = false;
      }

      var wa = normalizeWhatsapp(getValue("whatsapp"));

      if (!wa) {
        setFieldError("whatsapp", "Nomor WhatsApp wajib diisi.");
        ok = false;
      } else if (!validWhatsapp(wa)) {
        setFieldError("whatsapp", "Nomor WhatsApp tidak valid. Contoh: 081234567890");
        ok = false;
      }

      if (!getValue("gender")) {
        setFieldError("gender", "Pilih jenis kelamin.");
        ok = false;
      }

      if (!getValue("tanggal_lahir")) {
        setFieldError("tanggal_lahir", "Tanggal lahir wajib diisi.");
        ok = false;
      }

      if (!getValue("kewarganegaraan")) {
        setFieldError("kewarganegaraan", "Pilih kewarganegaraan.");
        ok = false;
      }

      if (!getValue("kota")) {
        setFieldError("kota", "Kota domisili wajib diisi.");
        ok = false;
      }

      if (!getValue("alamat")) {
        setFieldError("alamat", "Alamat lengkap wajib diisi.");
        ok = false;
      }

      if (!getValue("jersey")) {
        setFieldError("jersey", "Pilih ukuran jersey.");
        ok = false;
      }
    }

    if (step === 2) {
      var category = getSelectedCategory();

      if (!category) {
        setFieldError("kategori", "Silakan pilih kategori perlombaan.");
        ok = false;
      }

      var birthDate = getValue("tanggal_lahir");

      if (category && birthDate && PRICES[category]) {
        var age = calculateAge(birthDate, EVENT_DATE);
        var minimum = PRICES[category].minimumAge;

        if (age < minimum) {
          setFieldError(
            "kategori",
            "Usia Anda (" + age + " tahun) belum memenuhi syarat kategori " +
            category + " (minimal " + minimum +
            " tahun pada 18 April 2027)."
          );
          ok = false;
        }
      }

      if (!getValue("referensi")) {
        setFieldError("referensi", "Nomor referensi pembayaran wajib diisi.");
        ok = false;
      }

      if (!proofFile) {
        setFieldError("paymentProof", "Silakan unggah bukti pembayaran.");
        ok = false;
      }
    }

    if (step === 3) {
      if (
        !$("agreeData").checked ||
        !$("agreeTerms").checked ||
        !$("agreeHealth").checked
      ) {
        showFormError("Mohon setujui seluruh pernyataan sebelum melanjutkan.");
        ok = false;
      }
    }

    return ok;
  }

  window.updatePrice = updatePrice;

  function updatePrice() {
    var category = getSelectedCategory();
    var price = category && PRICES[category] ? PRICES[category].price : 0;
    var total = price + SERVICE_FEE;

    $("selectedCategory").textContent = category || "-";
    $("basePrice").textContent = category ? rupiah(price) : "Rp0";
    $("totalPrice").textContent = category ? rupiah(total) : "Rp0";

    if (category && PRICES[category]) {
      $("ageNotice").textContent =
        "Kategori " + category + " mensyaratkan usia minimal " +
        PRICES[category].minimumAge +
        " tahun pada tanggal pelaksanaan lomba (18 April 2027). " +
        "Biaya pendaftaran " + rupiah(price) +
        " + biaya layanan " + rupiah(SERVICE_FEE) +
        " = total " + rupiah(total) + ".";
    }
  }

  function showStep(step) {
    document.querySelectorAll(".step").forEach(function (section, index) {
      section.classList.toggle("active", index + 1 === step);
    });

    $("stepLabel").textContent = "LANGKAH 0" + step + " / 03";

    for (var i = 1; i <= 3; i++) {
      $("bar" + i).classList.toggle("active", i <= step);
    }

    if (step === 3) populateReview();

    var progress = document.querySelector(".rp-progress");
    if (progress) {
      window.scrollTo({
        top: progress.offsetTop - 120,
        behavior: "smooth"
      });
    }
  }

  window.nextStep = function (step) {
    if (validateStep(step)) showStep(step + 1);
  };

  window.prevStep = function (step) {
    showStep(step - 1);
  };

  function sniffExtension(fileName) {
    var m = String(fileName).toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : "";
  }

  function checkImageSignature(file) {
    return new Promise(function (resolve) {
      var reader = new FileReader();

      reader.onload = function (e) {
        var arr = new Uint8Array(e.target.result, 0, 12);

        if (
          arr[0] === 0xFF &&
          arr[1] === 0xD8 &&
          arr[2] === 0xFF
        ) return resolve("jpeg");

        if (
          arr[0] === 0x89 &&
          arr[1] === 0x50 &&
          arr[2] === 0x4E &&
          arr[3] === 0x47
        ) return resolve("png");

        if (
          arr[0] === 0x52 &&
          arr[1] === 0x49 &&
          arr[2] === 0x46 &&
          arr[3] === 0x46 &&
          arr[8] === 0x57 &&
          arr[9] === 0x45 &&
          arr[10] === 0x42 &&
          arr[11] === 0x50
        ) return resolve("webp");

        resolve(null);
      };

      reader.onerror = function () {
        resolve(null);
      };

      reader.readAsArrayBuffer(file.slice(0, 12));
    });
  }

  $("paymentProof").addEventListener("change", async function () {
    var file = this.files && this.files[0];
    var preview = $("proofPreview");

    proofFile = null;
    preview.style.display = "none";
    setFieldError("paymentProof", "");

    if (!file) return;

    var ext = sniffExtension(file.name);
    var mimeOk = ALLOWED_MIME.indexOf(file.type) !== -1;
    var extOk = ALLOWED_EXT.indexOf(ext) !== -1;

    if (!mimeOk || !extOk) {
      setFieldError(
        "paymentProof",
        "Format file harus JPG, JPEG, PNG, atau WEBP."
      );
      this.value = "";
      return;
    }

    if (file.size > MAX_PROOF_BYTES) {
      setFieldError(
        "paymentProof",
        "Ukuran file maksimal 5 MB (file Anda " +
        (file.size / 1024 / 1024).toFixed(1) + " MB)."
      );
      this.value = "";
      return;
    }

    if (file.size < 1024) {
      setFieldError(
        "paymentProof",
        "File terlalu kecil / mungkin rusak."
      );
      this.value = "";
      return;
    }

    var signature = await checkImageSignature(file);

    if (!signature) {
      setFieldError(
        "paymentProof",
        "Isi file bukan gambar yang valid (deteksi header file gagal)."
      );
      this.value = "";
      return;
    }

    proofFile = file;

    var reader = new FileReader();

    reader.onload = function (event) {
      preview.src = event.target.result;
      preview.style.display = "block";
    };

    reader.readAsDataURL(file);
  });

  function populateReview() {
    var category = getSelectedCategory();
    var price = category && PRICES[category] ? PRICES[category].price : 0;

    var fields = {
      reviewName: "nama",
      reviewEmail: "email",
      reviewWhatsapp: "whatsapp",
      reviewGender: "gender",
      reviewBirth: "tanggal_lahir",
      reviewNationality: "kewarganegaraan",
      reviewCity: "kota",
      reviewAddress: "alamat",
      reviewJersey: "jersey",
      reviewReference: "referensi"
    };

    Object.keys(fields).forEach(function (elementId) {
      $(elementId).textContent = getValue(fields[elementId]) || "-";
    });

    $("reviewCategory").textContent = category || "-";
    $("reviewBase").textContent = category ? rupiah(price) : "-";
    $("reviewTotal").textContent = category
      ? rupiah(price + SERVICE_FEE)
      : "-";

    $("reviewProof").textContent = proofFile
      ? proofFile.name + " (" +
        (proofFile.size / 1024 / 1024).toFixed(2) + " MB)"
      : "Belum diunggah";
  }

  function setLoadingStatus(msg, pct) {
    if (loadingStatus) loadingStatus.textContent = msg;

    if (loadingProgress && typeof pct === "number") {
      loadingProgress.style.width =
        Math.min(100, Math.max(0, pct)) + "%";
    }
  }

  function startCinematicLoading() {
    loadingStartedAt = Date.now();
    if (loadingScreen) loadingScreen.classList.add("active");
    document.body.style.overflow = "hidden";
    setLoadingStatus("Menghubungkan ke server…", 1);

    var messages = [
      "Mengamankan data pendaftaran…",
      "Memvalidasi informasi peserta…",
      "Menyiapkan konfirmasi pendaftaran…",
      "Menyelesaikan proses dengan aman…"
    ];

    if (loadingTimer) clearInterval(loadingTimer);
    loadingTimer = setInterval(function () {
      var elapsed = Date.now() - loadingStartedAt;
      var progress = Math.min(99, Math.floor(elapsed / LOADING_DURATION_MS * 99));
      var messageIndex = Math.min(messages.length - 1, Math.floor(elapsed / 30000));
      setLoadingStatus(messages[messageIndex], progress);
    }, 500);
  }

  function waitForCinematicLoading() {
    var remaining = Math.max(0, LOADING_DURATION_MS - (Date.now() - loadingStartedAt));
    return new Promise(function (resolve) {
      setTimeout(function () {
        if (loadingTimer) clearInterval(loadingTimer);
        loadingTimer = null;
        setLoadingStatus("Pendaftaran berhasil! Mengalihkan halaman…", 100);
        resolve();
      }, remaining);
    });
  }

  function generateProofObjectName() {
    var rand = Date.now().toString(36) + "-" +
      Math.random().toString(36).slice(2, 10);

    var ext = sniffExtension(proofFile.name) || "jpg";

    return "proofs/proof-" + rand + "." + ext;
  }

  async function uploadProof() {
    if (!proofFile) return null;

    var objectName = generateProofObjectName();

    setLoadingStatus("Mengunggah bukti pembayaran…", 45);

    var result = await window.supabaseClient
      .storage
      .from("payment-proofs")
      .upload(objectName, proofFile, {
        cacheControl: "3600",
        upsert: false,
        contentType: proofFile.type || "application/octet-stream"
      });

    if (result.error) {
      console.error("[Supabase] Gagal upload bukti:", result.error);

      var detail = typeof window.explainSupabaseError === "function"
        ? window.explainSupabaseError(result.error)
        : (result.error.message || "Kesalahan Storage tidak diketahui.");

      throw new Error(
        "Gagal mengunggah bukti pembayaran: " + detail
      );
    }

    return objectName;
  }

  async function insertParticipant(proofPath) {
    var category = getSelectedCategory();
    var total = PRICES[category].price + SERVICE_FEE;

    var row = {
      nama: getValue("nama"),
      email: getValue("email").toLowerCase(),
      whatsapp: normalizeWhatsapp(getValue("whatsapp")),
      gender: getValue("gender"),
      tanggal_lahir: getValue("tanggal_lahir") || null,
      kewarganegaraan: getValue("kewarganegaraan"),
      kota: getValue("kota"),
      alamat: getValue("alamat"),
      jersey: getValue("jersey"),
      kategori: category,
      referensi: getValue("referensi"),
      harga: total,
      payment_proof_path: proofPath
        ? "payment-proofs/" + proofPath
        : null,
      payment_status: proofPath ? "pending" : "unpaid"
    };

    setLoadingStatus("Menyimpan data pendaftaran…", 75);

    var res = await window.supabaseClient.rpc(
      "register_participant",
      {
        p_participant: row
      }
    );

    if (res.error) {
      console.error(
        "[Supabase] RPC register_participant gagal:",
        res.error
      );

      var detail = typeof window.explainSupabaseError === "function"
        ? window.explainSupabaseError(res.error)
        : (res.error.message || "Kesalahan database tidak diketahui.");

      throw new Error(
        "Gagal menyimpan data pendaftaran: " + detail
      );
    }

    var result = res.data;

    if (Array.isArray(result)) result = result[0];

    if (typeof result === "string") {
      try {
        result = JSON.parse(result);
      } catch (_) {}
    }

    if (!result || !result.id || !result.nomor_registrasi) {
      console.error(
        "[Supabase] Respons RPC tidak lengkap:",
        res.data
      );

      throw new Error(
        "Pendaftaran belum mendapat nomor registrasi. " +
        "Periksa fungsi register_participant di Supabase."
      );
    }

    return result;
  }

  async function submitRegistration() {
    hideFormError();

    submitting = true;
    confirmButton.disabled = true;

    confirmButton.insertAdjacentHTML(
      "afterbegin",
      '<span class="btn-spinner"></span>'
    );

    startCinematicLoading();

    try {
      if (!window.supabaseClient) {
        throw new Error(
          "Sistem belum siap (konfigurasi Supabase tidak termuat). Muat ulang halaman."
        );
      }

      var proofPath = await uploadProof();
      var participant = await insertParticipant(proofPath);

      setLoadingStatus("Pendaftaran tersimpan ✓", 99);

      var category = getSelectedCategory();

      var success = {
        rowId: participant.id,
        registrationNo: participant.nomor_registrasi,
        nama: getValue("nama"),
        email: getValue("email").toLowerCase(),
        whatsapp: normalizeWhatsapp(getValue("whatsapp")),
        category: category,
        jersey: getValue("jersey"),
        city: getValue("kota"),
        birth: getValue("tanggal_lahir"),
        ageAtEvent: calculateAge(
          getValue("tanggal_lahir"),
          EVENT_DATE
        ),
        reference: getValue("referensi"),
        total: PRICES[category].price + SERVICE_FEE,
        proofUploaded: !!proofPath,
        savedAt: new Date().toISOString()
      };

      sessionStorage.setItem(
        "mnrunRegistrationSuccess",
        JSON.stringify(success)
      );

      await waitForCinematicLoading();
      window.location.replace("success.html");

      return true;

    } catch (error) {
      var message = error && error.message
        ? error.message
        : "Terjadi kesalahan.";

      console.error("[form] submit gagal:", error);
      if (loadingTimer) clearInterval(loadingTimer);
      loadingTimer = null;
      document.body.style.overflow = "";

      showFormError(
        message +
        " Data Anda belum tersimpan — silakan coba lagi. " +
        "Jika masih gagal, hubungi panitia dan lampirkan tangkapan pesan ini."
      );

      toast("Pendaftaran gagal tersimpan. Lihat pesan di atas.");

      submitting = false;
      confirmButton.disabled = false;

      var spinner = confirmButton.querySelector(".btn-spinner");
      if (spinner) spinner.remove();

      return false;
    }
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();

    if (submitting) return;
    if (Date.now() - lastSubmitAt < 1500) return;
    if (!validateStep(3)) return;

    lastSubmitAt = Date.now();
    submitRegistration();
  });

  (function preselectCategoryFromUrl() {
    var requested = new URLSearchParams(
      window.location.search
    ).get("category");

    if (["5K", "10K", "21K"].indexOf(requested) !== -1) {
      var radio = form.querySelector(
        'input[name="kategori"][value="' + requested + '"]'
      );

      if (radio) {
        radio.checked = true;
        updatePrice();
      }
    }
  })();

  form.elements["tanggal_lahir"].addEventListener(
    "change",
    function () {
      if (getSelectedCategory()) updatePrice();
    }
  );

  updatePrice();
})();
