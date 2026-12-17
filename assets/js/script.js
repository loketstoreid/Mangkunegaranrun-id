(function () {
  'use strict';

  function initScrollSpy() {
    const links = Array.from(document.querySelectorAll('.anchor-nav-link'));
    if (links.length === 0) return;

    const sections = links
      .map(function (link) {
        var id = link.getAttribute('data-anchor');
        return id ? document.getElementById(id) : null;
      })
      .filter(Boolean);

    if (sections.length === 0) return;

    const observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          const id = entry.target.id;
          links.forEach(function (link) {
            link.classList.toggle('active', link.getAttribute('data-anchor') === id);
          });
        }
      });
    }, {

      rootMargin: '-120px 0px -65% 0px',
      threshold: 0
    });

    sections.forEach(function (section) { observer.observe(section); });
  }

  function openMobileMenu() {
    const menu = document.getElementById('menu-mobile');
    if (!menu) return;
    menu.classList.add('open');
    menu.setAttribute('aria-hidden', 'false');
    const btn = document.getElementById('btn-menu-mobile');
    if (btn) { btn.setAttribute('aria-expanded', 'true'); }
    document.body.style.overflow = 'hidden';
  }
  function closeMobileMenu() {
    const menu = document.getElementById('menu-mobile');
    if (!menu) return;
    menu.classList.remove('open');
    menu.setAttribute('aria-hidden', 'true');
    const btn = document.getElementById('btn-menu-mobile');
    if (btn) { btn.setAttribute('aria-expanded', 'false'); }
    document.body.style.overflow = '';
  }
  window.closeMobileMenu = closeMobileMenu;

  function initMobileMenu() {
    const btn = document.getElementById('btn-menu-mobile');
    if (btn) btn.addEventListener('click', openMobileMenu);

    const links = document.querySelectorAll('#menu-mobile a');
    links.forEach(function (a) { a.addEventListener('click', closeMobileMenu); });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeMobileMenu();
    });
  }

  function initPhotoDialog() {
    const dialog = document.getElementById('photo-dialog');
    const opener = document.getElementById('btn-open-photo');
    const closer = document.getElementById('btn-close-photo');
    if (!dialog || !opener) return;

    opener.addEventListener('click', function () {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
      document.body.style.overflow = 'hidden';
    });

    if (closer) {
      closer.addEventListener('click', function () {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
        document.body.style.overflow = '';
      });
    }

    dialog.addEventListener('click', function (e) {
      if (e.target === dialog) {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
        document.body.style.overflow = '';
      }
    });
  }

  function showToast(message) {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const toast = document.createElement('div');
    toast.className = 'pointer-events-auto bg-text text-white text-sm rounded-xl px-4 py-3 shadow-lg animate-fadeIn max-w-xs';
    toast.textContent = message;
    region.appendChild(toast);
    setTimeout(function () {
      toast.style.transition = 'opacity 0.3s';
      toast.style.opacity = '0';
      setTimeout(function () { toast.remove(); }, 300);
    }, 2400);
  }

  function buildShareMenu(menuEl) {
    if (!menuEl || menuEl.childElementCount > 0) return;
    const items = [
      { label: 'Salin tautan', icon: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>' },
      { label: 'Bagikan via WhatsApp', icon: '<path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21"/><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1Z"/>' },
      { label: 'Bagikan via Email', icon: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>' },
    ];
    items.forEach(function (item) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="size-4 text-brand">' + item.icon + '</svg><span>' + item.label + '</span>';
      btn.addEventListener('click', function () {
        handleShareAction(item.label);
        closeAllShareMenus();
      });
      menuEl.appendChild(btn);
    });
  }

  function handleShareAction(label) {
    const url = window.location.href;
    const title = document.title;
    if (label === 'Salin tautan') {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(function () {
          showToast('Tautan disalin ke clipboard');
        }).catch(function () { fallbackCopy(url); });
      } else { fallbackCopy(url); }
    } else if (label === 'Bagikan via WhatsApp') {
      window.open('https://wa.me/?text=' + encodeURIComponent(title + ' ' + url), '_blank', 'noopener');
    } else if (label === 'Bagikan via Email') {
      window.location.href = 'mailto:?subject=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(url);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast('Tautan disalin ke clipboard'); }
    catch (e) { showToast('Tidak dapat menyalin otomatis'); }
    document.body.removeChild(ta);
  }

  function closeAllShareMenus() {
    document.querySelectorAll('.share-menu.open').forEach(function (m) { m.classList.remove('open'); });
  }

  function initShareButton() {
    const configs = [
      { btnId: 'btn-share-desktop', menuId: 'share-menu-desktop' },
      { btnId: 'btn-share-mobile',  menuId: 'share-menu-mobile'  },
    ];
    configs.forEach(function (cfg) {
      const btn = document.getElementById(cfg.btnId);
      const menu = document.getElementById(cfg.menuId);
      if (!btn || !menu) return;
      buildShareMenu(menu);
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        const wasOpen = menu.classList.contains('open');
        closeAllShareMenus();
        if (!wasOpen) menu.classList.add('open');
      });
    });

    document.addEventListener('click', function (e) {
      if (!e.target.closest('.share-menu') && !e.target.closest('[id^="btn-share-"]')) {
        closeAllShareMenus();
      }
    });

    document.querySelectorAll('[id^="btn-share-"]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        if (e.metaKey || e.ctrlKey) {
          if (navigator.share) {
            navigator.share({ title: document.title, url: window.location.href }).catch(function () {});
          }
        }
      }, true);
    });
  }

  function initMobileCTABar() {
    const bar = document.getElementById('mobile-cta-bar');
    if (!bar) return;
    let triggered = false;
    function onScroll() {
      if (window.innerWidth >= 1024) return;
      const y = window.scrollY;
      if (!triggered && y > 220) {
        bar.classList.add('visible');
        bar.setAttribute('aria-hidden', 'false');
        triggered = true;
      } else if (triggered && y <= 220) {
        bar.classList.remove('visible');
        bar.setAttribute('aria-hidden', 'true');
        triggered = false;
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  function initInviteButton() {
    const desktop = document.getElementById('btn-invite-desktop');
    const mobile = document.getElementById('btn-invite-mobile');
    [desktop, mobile].forEach(function (btn) {
      if (!btn) return;
      btn.addEventListener('click', function () {
        showToast('Kode undangan dapat dimasukkan saat halaman registrasi dibuka. Event saat ini telah habis terjual.');
      });
    });
  }

  function initSmoothAnchor() {
    document.querySelectorAll('a[href^="#"]').forEach(function (a) {
      const href = a.getAttribute('href');
      if (!href || href === '#' || href.length < 2) return;
      a.addEventListener('click', function (e) {
        const target = document.querySelector(href);
        if (!target) return;
        e.preventDefault();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initScrollSpy();
    initMobileMenu();
    initPhotoDialog();
    initShareButton();
    initMobileCTABar();
    initInviteButton();
    initSmoothAnchor();
  });
})();
