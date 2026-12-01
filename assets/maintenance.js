(function () {
  const API_BASE = (window.location.protocol === 'http:' || window.location.protocol === 'https:') && window.location.port === '3000'
    ? '/api'
    : 'http://127.0.0.1:3000/api';

  const OVERLAY_ID = 'reuse-maintenance-overlay';

  function escapeText(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showMaintenanceScreen(settings) {
    let overlay = document.getElementById(OVERLAY_ID);
    const appName = escapeText(settings.appName || 'ReUse Market');
    const msg = escapeText(settings.maintenanceMessage || 'Platform sedang dalam pemeliharaan sistem terjadwal. Silakan kembali beberapa saat lagi.');
    const email = escapeText(settings.adminEmail || 'admin@reusemarket.id');

    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:linear-gradient(135deg,#071318 0%,#0b252c 55%,#09111a 100%);color:#f8fafc;display:flex;align-items:center;justify-content:center;padding:24px;font-family:Inter,system-ui,sans-serif;';
      document.body.appendChild(overlay);
    }

    document.body.style.overflow = 'hidden';
    overlay.innerHTML = `
      <div style="max-width:460px;width:100%;background:rgba(15,23,42,0.88);border:1px solid rgba(45,212,191,0.28);border-radius:24px;padding:32px;text-align:center;box-shadow:0 25px 60px rgba(0,0,0,0.55);backdrop-filter:blur(12px);">
        <div style="width:64px;height:64px;margin:0 auto 18px;border-radius:18px;background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);display:flex;align-items:center;justify-content:center;font-size:28px;">
          🛠️
        </div>
        <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(245,158,11,0.16);color:#fbbf24;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:12px;">
          Mode Maintenance Aktif
        </span>
        <h1 style="font-size:22px;font-weight:800;margin:0 0 10px;color:#ffffff;">${appName} Sedang Pemeliharaan</h1>
        <p style="font-size:13px;line-height:1.6;color:#cbd5e1;margin:0 0 20px;">${msg}</p>
        <div style="padding:12px 14px;border-radius:14px;background:rgba(30,41,59,0.85);border:1px solid rgba(148,163,184,0.2);font-size:12px;color:#94a3b8;margin-bottom:20px;">
          Butuh bantuan? Hubungi admin di <strong style="color:#5eead4;">${email}</strong>
        </div>
        <button id="btn-retry-maintenance" type="button" style="width:100%;padding:12px 18px;border:none;border-radius:14px;background:linear-gradient(135deg,#0d9488,#10b981);color:#ffffff;font-weight:700;font-size:13px;cursor:pointer;">
          Coba Muat Ulang Halaman
        </button>
      </div>
    `;

    const retryBtn = document.getElementById('btn-retry-maintenance');
    if (retryBtn) {
      retryBtn.onclick = function () {
        checkMaintenanceStatus(true);
      };
    }
  }

  function hideMaintenanceScreen() {
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay) {
      overlay.remove();
      document.body.style.overflow = '';
    }
  }

  async function checkMaintenanceStatus(reloadIfRecovered) {
    try {
      const res = await fetch(API_BASE + '/settings', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      const settings = json.data || {};
      window.__REUSE_SETTINGS__ = settings;
      if (settings.maintenanceMode) {
        showMaintenanceScreen(settings);
      } else {
        const hadOverlay = Boolean(document.getElementById(OVERLAY_ID));
        hideMaintenanceScreen();
        if (reloadIfRecovered && hadOverlay) {
          window.location.reload();
        }
      }
    } catch (err) {
      // Ignore network errors silently when server is offline
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      checkMaintenanceStatus(false);
    });
  } else {
    checkMaintenanceStatus(false);
  }

  window.addEventListener('focus', function () {
    checkMaintenanceStatus(false);
  });

  setInterval(function () {
    checkMaintenanceStatus(false);
  }, 10000);
})();
