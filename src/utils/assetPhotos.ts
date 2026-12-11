export interface AssetPhotoInput {
  serialNumber?: string;
  brand?: string;
  model?: string;
  equipmentName?: string;
  specification?: string;
  category?: string;
  notes?: string;
}

export interface AssetPhotoResolution {
  photoUrl: string;
  matched: boolean;
  matchedBy: string;
}

interface CatalogRule {
  id: string;
  photoPath: string;
  label: string;
  serialPatterns?: RegExp[];
  textPatterns: RegExp[];
}

const HARDWARE_PHOTO_CATALOG: CatalogRule[] = [
  {
    id: 'dell-optiplex',
    photoPath: '/assets/hardware/dell-optiplex.png',
    label: 'Dell OptiPlex Desktop',
    serialPatterns: [/^DL-?70\d{2}/i, /^DL-?30\d{2}/i, /^DL-?50\d{2}/i, /^DL-?90\d{2}/i],
    textPatterns: [/\boptiplex\b/i, /\bdell\b.*\b(sff|desktop|workstation|tower)\b/i],
  },
  {
    id: 'dell-latitude',
    photoPath: '/assets/hardware/dell-latitude.jpg',
    label: 'Dell Latitude Laptop',
    serialPatterns: [/^DL-?LAT/i],
    textPatterns: [/\b(dell\s+latitude|latitude\s+\d{4})\b/i],
  },
  {
    id: 'lenovo-thinkpad',
    photoPath: '/assets/hardware/thinkpad-x1.jpg',
    label: 'Lenovo ThinkPad Ultrabook',
    serialPatterns: [/^LNV-?X1/i, /^PF\d[A-Z0-9]{5,}/i],
    textPatterns: [/\bthinkpad\b/i, /\bx1\s*carbon\b/i, /\blenovo\b.*\b(laptop|ultrabook|notebook)\b/i],
  },
  {
    id: 'hp-prodesk',
    photoPath: '/assets/hardware/hp-prodesk.jpg',
    label: 'HP ProDesk Desktop',
    serialPatterns: [/^HP-?PD\d+/i, /^HP-?ED\d+/i],
    textPatterns: [/\bprodesk\b/i, /\belitedesk\b/i, /\bhp\b.*\b(desk\s*pc|desktop|workstation|sff)\b/i],
  },
  {
    id: 'hpe-proliant',
    photoPath: '/assets/hardware/hpe-proliant.jpg',
    label: 'HPE ProLiant Server',
    serialPatterns: [/^HPE-?ML\d+/i, /^HPE-?DL\d+/i, /^MXQ\d+/i],
    textPatterns: [/\bproliant\b/i, /\bhpe\b.*\bserver\b/i, /\bml350\b/i, /\bdl3[68]0\b/i],
  },
  {
    id: 'hp-laserjet',
    photoPath: '/assets/hardware/hp-laserjet.jpg',
    label: 'HP LaserJet Pro Printer',
    serialPatterns: [/^VNB\d[A-Z0-9]+/i, /^CNB\d[A-Z0-9]+/i, /^PHB\d[A-Z0-9]+/i],
    textPatterns: [/\blaserjet\b/i, /\bm404\b/i, /\bm406\b/i, /\bm402\b/i, /\bhp\b.*\bprinter\b/i],
  },
  {
    id: 'epson-dotmatrix',
    photoPath: '/assets/hardware/epson-lq.jpg',
    label: 'Epson LQ Dot Matrix Printer',
    serialPatterns: [/^EPS-?LQ/i],
    textPatterns: [/\blq-?\d{3,4}\b/i, /\bepson\b.*\bdot\s*matrix\b/i, /\bdot\s*matrix\b/i],
  },
  {
    id: 'brother-mfc',
    photoPath: '/assets/hardware/brother-mfc.jpg',
    label: 'Brother MFC Multifunction Printer',
    serialPatterns: [/^BR-?MFC/i, /^U6\d{4,}/i],
    textPatterns: [/\bmfc-?[lj]\d+/i, /\bbrother\b.*\b(mfc|dcp|hl|printer|multifunction)\b/i],
  },
  {
    id: 'zebra-barcode-scanner',
    photoPath: '/assets/hardware/barcode-scanner.jpg',
    label: '2D Handheld Barcode Scanner',
    serialPatterns: [/^ZBR-?DS/i, /^DS2208/i, /^LI2208/i, /^LS2208/i],
    textPatterns: [
      /\bds2208\b/i,
      /\bbarcode\s*scanner\b/i,
      /\b(zebra|honeywell|symbol)\b.*\bscanner\b/i,
    ],
  },
  {
    id: 'ubiquiti-switch',
    photoPath: '/assets/hardware/unifi-switch.jpg',
    label: 'Ubiquiti UniFi Switch',
    serialPatterns: [/^UBNT-?USW/i, /^USW-?\d+/i],
    textPatterns: [/\bunifi\s*switch\b/i, /\busw-?\d+/i, /\bubiquiti\b.*\bswitch\b/i],
  },
  {
    id: 'ubiquiti-ap',
    photoPath: '/assets/hardware/unifi-ap.jpg',
    label: 'Ubiquiti UniFi Access Point',
    serialPatterns: [/^UBNT-?UAP/i, /^UAP-?/i],
    textPatterns: [/\bunifi\s*(ap|access\s*point|u6|ac)\b/i, /\buap-?[a-z0-9]+/i],
  },
  {
    id: 'apc-ups',
    photoPath: '/assets/hardware/apc-ups.jpg',
    label: 'APC Back-UPS Battery Backup',
    serialPatterns: [/^APC-?B[XR]/i, /^3B\d{2}/i, /^4B\d{2}/i],
    textPatterns: [/\bback-?ups\b/i, /\bsmart-?ups\b/i, /\bapc\b.*\bups\b/i, /\bapc\s+bx\d+/i],
  },
  {
    id: 'tenda-router',
    photoPath: '/assets/hardware/tenda-router.jpg',
    label: 'Tenda Wireless Router',
    serialPatterns: [/^D53AC8/i, /^2207747/i],
    textPatterns: [/\btenda\b.*\b(router|w15e|ac\d+|n301|f\d+)\b/i, /\bw15e\b/i],
  },
  {
    id: 'tp-link-router',
    photoPath: '/assets/hardware/tp-link-router.jpg',
    label: 'TP-Link Wireless Router',
    serialPatterns: [/^TPL-/i],
    textPatterns: [/\btp-?link\b.*\b(router|archer|ax\d+|wr\d+)\b/i],
  },
  {
    id: 'mikrotik-router',
    photoPath: '/assets/hardware/mikrotik-router.jpg',
    label: 'MikroTik RouterBoard',
    serialPatterns: [/^RB\d{3}/i, /^CRS\d{3}/i],
    textPatterns: [/\bmikrotik\b/i, /\brouterboard\b/i, /\brb951\b/i, /\bhap\b/i],
  },
  {
    id: 'dell-monitor',
    photoPath: '/assets/hardware/dell-monitor.jpg',
    label: 'Dell LCD Monitor',
    serialPatterns: [/^CN-?0[A-Z0-9]+/i],
    textPatterns: [/\bdell\b.*\b(monitor|e2\d{3}h|p2\d{3}h|u2\d{3}|lcd|ips)\b/i, /\be2222h\b/i],
  },
  {
    id: 'hp-monitor',
    photoPath: '/assets/hardware/hp-monitor.jpg',
    label: 'HP LCD Monitor',
    textPatterns: [/\bhp\b.*\b(monitor|p231|p22|elitedisplay|prodisplay|lcd)\b/i],
  },
  {
    id: 'wireless-mouse',
    photoPath: '/assets/hardware/wireless-mouse.jpg',
    label: 'Wireless Optical Mouse',
    textPatterns: [/\bwireless\b.*\bmouse\b/i],
  },
  {
    id: 'a4tech-mouse',
    photoPath: '/assets/hardware/a4tech-mouse.jpg',
    label: 'A4Tech Wired Optical Mouse',
    serialPatterns: [/J16576/i, /^OP-?720/i, /^OP-?330/i],
    textPatterns: [/\ba4tech\b.*\b(mouse|op-?\d+)\b/i, /\bop-?720\b/i, /\bop-?330\b/i],
  },
  {
    id: 'logitech-mouse',
    photoPath: '/assets/hardware/logitech-mouse.jpg',
    label: 'Logitech Optical Mouse',
    textPatterns: [/\blogitech\b.*\bmouse\b/i, /\bb100\b/i, /\bm90\b/i],
  },
];

export function matchHardwarePhotoLocally(
  input: AssetPhotoInput
): AssetPhotoResolution {
  const serial = String(input.serialNumber || '').trim();
  const combinedText = [
    input.brand,
    input.model,
    input.equipmentName,
    input.specification,
    input.notes,
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  if (serial) {
    for (const rule of HARDWARE_PHOTO_CATALOG) {
      if (rule.serialPatterns?.some((rx) => rx.test(serial))) {
        return {
          photoUrl: rule.photoPath,
          matched: true,
          matchedBy: `Serial (${rule.label})`,
        };
      }
    }
  }

  if (combinedText) {
    for (const rule of HARDWARE_PHOTO_CATALOG) {
      if (rule.textPatterns.some((rx) => rx.test(combinedText))) {
        return {
          photoUrl: rule.photoPath,
          matched: true,
          matchedBy: `Description (${rule.label})`,
        };
      }
    }
  }

  return {
    photoUrl: 'N/A',
    matched: false,
    matchedBy: 'No verified product photo',
  };
}

export function isValidAssetPhotoValue(value?: string | null): boolean {
  const clean = String(value || '').trim();
  if (!clean || clean.toUpperCase() === 'N/A') return false;
  if (clean.startsWith('/assets/')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(clean)) return true;
  if (/^https?:\/\//i.test(clean)) return true;
  return false;
}

export function normalizeAssetPhotoValue(value?: string | null): string {
  const clean = String(value || '').trim();
  if (!clean || clean.toUpperCase() === 'N/A') return 'N/A';
  if (isValidAssetPhotoValue(clean)) return clean;
  return 'N/A';
}

export function resolveAssetPhotoDisplayUrl(value?: string | null): string | null {
  const clean = String(value || '').trim();
  if (!clean || clean.toUpperCase() === 'N/A') return null;

  if (clean.startsWith('/assets/')) {
    const baseUrl =
      typeof import.meta !== 'undefined' &&
      typeof import.meta.env?.BASE_URL === 'string'
        ? import.meta.env.BASE_URL
        : '/';
    const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    return `${normalizedBase}${clean.slice(1)}`;
  }

  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(clean)) {
    return clean;
  }

  if (/^https?:\/\//i.test(clean)) {
    return clean;
  }

  return null;
}

export function applyDefaultPhotoMatchesToAssets<
  T extends AssetPhotoInput & { photoUrl?: string },
>(assets: T[]): { assets: T[]; changed: boolean } {
  let changed = false;
  const next = assets.map((asset) => {
    const current = String(asset.photoUrl || '').trim();
    if (current) {
      return asset;
    }
    const resolved = matchHardwarePhotoLocally(asset);
    changed = true;
    return {
      ...asset,
      photoUrl: resolved.photoUrl,
    };
  });
  return { assets: next, changed };
}
