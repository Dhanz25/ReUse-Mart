const fs = require('fs');
const path = require('path');

const SETTINGS_FILE = path.join(__dirname, 'settings.json');

const DEFAULT_SETTINGS = {
  appName: 'ReUse Market',
  adminEmail: 'admin@reusemarket.id',
  ongkirPerKm: 3000,
  freeKm: 3,
  requireEmailVerification: true,
  manualSellerApproval: true,
  maintenanceMode: false,
  maintenanceMessage: 'Platform sedang dalam pemeliharaan sistem terjadwal. Kami akan segera kembali melayani Anda.'
};

function getSettings() {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) {
      fs.writeFileSync(SETTINGS_FILE, JSON.stringify(DEFAULT_SETTINGS, null, 2), 'utf8');
      return { ...DEFAULT_SETTINGS };
    }
    const raw = fs.readFileSync(SETTINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch (err) {
    return { ...DEFAULT_SETTINGS };
  }
}

function updateSettings(patch) {
  const current = getSettings();
  const next = { ...current };

  if (patch.appName !== undefined && String(patch.appName).trim()) {
    next.appName = String(patch.appName).trim();
  }
  if (patch.adminEmail !== undefined && String(patch.adminEmail).trim()) {
    next.adminEmail = String(patch.adminEmail).trim();
  }
  if (patch.ongkirPerKm !== undefined && !Number.isNaN(Number(patch.ongkirPerKm))) {
    next.ongkirPerKm = Math.max(0, parseInt(patch.ongkirPerKm, 10));
  }
  if (patch.freeKm !== undefined && !Number.isNaN(Number(patch.freeKm))) {
    next.freeKm = Math.max(0, parseInt(patch.freeKm, 10));
  }
  if (patch.requireEmailVerification !== undefined) {
    next.requireEmailVerification = Boolean(patch.requireEmailVerification);
  }
  if (patch.manualSellerApproval !== undefined) {
    next.manualSellerApproval = Boolean(patch.manualSellerApproval);
  }
  if (patch.maintenanceMode !== undefined) {
    next.maintenanceMode = Boolean(patch.maintenanceMode);
  }
  if (patch.maintenanceMessage !== undefined && String(patch.maintenanceMessage).trim()) {
    next.maintenanceMessage = String(patch.maintenanceMessage).trim();
  }

  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

module.exports = { DEFAULT_SETTINGS, getSettings, updateSettings };
