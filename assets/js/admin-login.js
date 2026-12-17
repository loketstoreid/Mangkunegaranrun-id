(function () {
  "use strict";

  var form        = document.getElementById("loginForm");
  var emailEl     = document.getElementById("email");
  var passEl      = document.getElementById("password");
  var btn         = document.getElementById("loginButton");
  var btnLabel    = document.getElementById("loginLabel");
  var alertError  = document.getElementById("alertError");
  var alertErrMsg = document.getElementById("alertErrorMsg");
  var alertInfo   = document.getElementById("alertInfo");
  var alertInfoMsg= document.getElementById("alertInfoMsg");
  var restoringBar= document.getElementById("restoringBar");

  function showError(msg) {
    alertErrMsg.textContent = msg;
    alertError.classList.add("show");
    alertInfo.classList.remove("show");
  }
  function showInfo(msg) {
    alertInfoMsg.textContent = msg;
    alertInfo.classList.add("show");
    alertError.classList.remove("show");
  }
  function hideAlerts() {
    alertError.classList.remove("show");
    alertInfo.classList.remove("show");
  }
  function setLoading(on) {
    btn.disabled = on;
    if (on) {
      btn.innerHTML = '<span class="spinner"></span> MEMPROSES…';
    } else {
      btn.innerHTML = '<span id="loginLabel">MASUK</span>';
    }
  }

  async function checkExistingSession() {
    if (!window.supabaseClient) return;

    try {
      var { data, error } = await window.supabaseClient.auth.getSession();
      if (error || !data || !data.session) {

        var params = new URLSearchParams(window.location.search);
        if (params.get("expired") === "1") {
          showInfo("Sesi Anda telah berakhir. Silakan login kembali.");
        }
        if (params.get("denied") === "1") {
          showInfo("Akses ditolak. Akun Anda tidak memiliki hak admin.");
        }
        if (params.get("logout") === "1") {
          showInfo("Anda telah keluar. Silakan login kembali untuk melanjutkan.");
        }
        return;
      }

      restoringBar.style.display = "block";
      var isAdmin = await checkAdminRole(data.session.user.id);
      if (isAdmin) {
        window.location.replace("admin-dashboard.html");
        return;
      }

      restoringBar.style.display = "none";
    } catch (e) {
      restoringBar.style.display = "none";
      console.warn("[admin-login] session check error:", e);
    }
  }

  async function checkAdminRole(userId) {
    try {
      var { data, error } = await window.supabaseClient
        .from("profiles")
        .select("role")
        .eq("id", userId)
        .maybeSingle();

      if (error) {
        console.warn("[admin-login] profile query error:", error.message);
        return false;
      }
      if (!data) {

        return false;
      }
      return data.role === "admin";
    } catch (e) {
      console.warn("[admin-login] profile query exception:", e);
      return false;
    }
  }

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    hideAlerts();

    var email = emailEl.value.trim();
    var password = passEl.value;

    if (!email || !password) {
      showError("Email dan password wajib diisi.");
      return;
    }

    if (!window.supabaseClient) {
      showError("Sistem belum siap. Pastikan konfigurasi Supabase telah diisi.");
      return;
    }

    setLoading(true);

    try {

      var { data, error } = await window.supabaseClient.auth.signInWithPassword({
        email: email,
        password: password
      });

      if (error || !data || !data.user) {

        setLoading(false);
        showError("Email atau password salah. Silakan coba lagi.");
        return;
      }

      var isAdmin = await checkAdminRole(data.user.id);

      if (!isAdmin) {

        await window.supabaseClient.auth.signOut();
        setLoading(false);
        showError("Akun tidak memiliki hak akses admin.");
        return;
      }

      btn.innerHTML = '<span class="spinner"></span> MEMBUKA DASHBOARD…';
      window.location.replace("admin-dashboard.html");

    } catch (e) {
      console.error("[admin-login] login exception:", e);
      setLoading(false);
      showError("Terjadi kesalahan. Silakan coba lagi.");
    }
  });

  document.addEventListener("DOMContentLoaded", checkExistingSession);
})();
