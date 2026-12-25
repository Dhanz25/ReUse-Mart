const fs = require('fs');
const path = require('path');

const SETTINGS_FILE = path.join(__dirname, 'settings.json');

const DEFAULT_SETTINGS = {
  appName: 'ReUse Market',
  adminEmail: 'admin@reusemarket.id',
  ongkirPerKm: 3000,
  freeKm: 3,
  commissionPercent: 5,
  buyerServiceFee: 0,
  escrowBankProvider: 'BCA',
  escrowBankNumber: '8801081234567890',
  escrowBankHolder: 'ReUse Market Indonesia (Rekber)',
  escrowEwalletProvider: 'DANA',
  escrowEwalletNumber: '081234567890',
  escrowEwalletHolder: 'ReUse Market Indonesia (Rekber)',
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
  if (patch.commissionPercent !== undefined && !Number.isNaN(Number(patch.commissionPercent))) {
    next.commissionPercent = Math.max(0, Math.min(50, Number(patch.commissionPercent)));
  }
  if (patch.buyerServiceFee !== undefined && !Number.isNaN(Number(patch.buyerServiceFee))) {
    next.buyerServiceFee = Math.max(0, parseInt(patch.buyerServiceFee, 10));
  }
  if (patch.escrowBankProvider !== undefined && String(patch.escrowBankProvider).trim()) {
    next.escrowBankProvider = String(patch.escrowBankProvider).trim();
  }
  if (patch.escrowBankNumber !== undefined && String(patch.escrowBankNumber).trim()) {
    next.escrowBankNumber = String(patch.escrowBankNumber).trim();
  }
  if (patch.escrowBankHolder !== undefined && String(patch.escrowBankHolder).trim()) {
    next.escrowBankHolder = String(patch.escrowBankHolder).trim();
  }
  if (patch.escrowEwalletProvider !== undefined && String(patch.escrowEwalletProvider).trim()) {
    next.escrowEwalletProvider = String(patch.escrowEwalletProvider).trim();
  }
  if (patch.escrowEwalletNumber !== undefined && String(patch.escrowEwalletNumber).trim()) {
    next.escrowEwalletNumber = String(patch.escrowEwalletNumber).trim();
  }
  if (patch.escrowEwalletHolder !== undefined && String(patch.escrowEwalletHolder).trim()) {
    next.escrowEwalletHolder = String(patch.escrowEwalletHolder).trim();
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
