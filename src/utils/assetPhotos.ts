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
  // Computers, Laptops & Servers
  {
    id: 'dell-optiplex',
    photoPath: '/assets/hardware/dell-optiplex.png',
    label: 'Dell OptiPlex Desktop',
    serialPatterns: [/^DL-?70\d{2}/i, /^DL-?30\d{2}/i, /^DL-?50\d{2}/i, /^DL-?90\d{2}/i],
    textPatterns: [
      /\boptip?lex\b/i,
      /\boptiflex\b/i,
      /\bdell\b.*\b(d144|3080|3090|sff|desktop|workstation|tower)\b/i,
    ],
  },
  {
    id: 'dell-g5',
    photoPath: '/assets/hardware/dell-g5.jpg',
    label: 'Dell G5 Gaming Laptop',
    textPatterns: [/\bdell\b.*\bg5\b/i],
  },
  {
    id: 'dell-latitude',
    photoPath: '/assets/hardware/dell-latitude.jpg',
    label: 'Dell Latitude Laptop',
    serialPatterns: [/^DL-?LAT/i],
    textPatterns: [/\b(dell\s+latitude|latitude\s+\d{4})\b/i],
  },
  {
    id: 'acer-nitro5',
    photoPath: '/assets/hardware/acer-nitro5.jpg',
    label: 'Acer Nitro Gaming Laptop',
    textPatterns: [/\bnitro\s*5\b/i, /\bacer\b.*\bnitro\b/i],
  },
  {
    id: 'acer-aspire3',
    photoPath: '/assets/hardware/acer-aspire3.jpg',
    label: 'Acer Aspire 3 Laptop',
    textPatterns: [/\baspire\s*3\b/i, /\bacer\b.*\baspire\b/i],
  },
  {
    id: 'lenovo-ideapad-gaming',
    photoPath: '/assets/hardware/lenovo-ideapad-gaming.jpg',
    label: 'Lenovo IdeaPad Gaming Laptop',
    textPatterns: [/\bideapad\s*gaming\b/i],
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

  // Monitors & CCTV
  {
    id: 'hikvision-monitor',
    photoPath: '/assets/hardware/hikvision-monitor.jpg',
    label: 'Hikvision DS-D5022F2 Monitor',
    textPatterns: [/\bds-?d5022f/i, /\bhikvision\b.*\bmonitor\b/i],
  },
  {
    id: 'hikvision-cctv',
    photoPath: '/assets/hardware/hikvision-cctv.jpg',
    label: 'Hikvision DS-2CE16D0T Bullet Camera',
    textPatterns: [/\bds-?2ce16d0t\b/i, /\bhikvision\b.*\bcctv\b/i, /\bcctv\s*camera\b.*\bhikvision\b/i],
  },
  {
    id: 'aoc-e970swnl',
    photoPath: '/assets/hardware/aoc-e970swnl.jpg',
    label: 'AOC E970SWNL LED Monitor',
    textPatterns: [/\be970swnl?\b/i, /\baoc\b.*\bmonitor\b/i],
  },
  {
    id: 'dell-monitor',
    photoPath: '/assets/hardware/dell-monitor.jpg',
    label: 'Dell LCD Monitor',
    serialPatterns: [/^CN-?0[A-Z0-9]+/i],
    textPatterns: [/\bdell\b.*\b(monitor|dell24|e2\d{3}h|p2\d{3}h|u2\d{3}|lcd|ips)\b/i, /\be2222h\b/i],
  },
  {
    id: 'hp-monitor',
    photoPath: '/assets/hardware/hp-monitor.jpg',
    label: 'HP ProDisplay P231 Monitor',
    textPatterns: [/\bhp\b.*\b(monitor|p231|p22|elitedisplay|prodisplay|pro\s*display|lcd)\b/i],
  },

  // Printers & Barcode Scanners
  {
    id: 'epson-l121',
    photoPath: '/assets/hardware/epson-l121.jpg',
    label: 'Epson EcoTank L121 Printer',
    textPatterns: [/\bepson\b.*\bl12[01]\b/i, /\bl12[01]\b/i],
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
      /\b2d-?6800\b/i,
      /\bbarcode\s*scanner\b/i,
      /\b(zebra|honeywell|symbol|speed)\b.*\bscanner\b/i,
    ],
  },

  // Networking (Ruijie, Ubiquiti, TP-Link, Tenda, MikroTik)
  {
    id: 'ruijie-rap2260',
    photoPath: '/assets/hardware/ruijie-rap2260.jpg',
    label: 'Ruijie Reyee RAP2260(G) Wi-Fi 6 AP',
    textPatterns: [/\brap\s*2260\b/i, /\breyee\s*ap\b/i, /\bruijie\b.*\bap\b/i],
  },
  {
    id: 'ruijie-eg210gp',
    photoPath: '/assets/hardware/ruijie-eg210gp.jpg',
    label: 'Ruijie Reyee EG210G-P Gateway',
    textPatterns: [/\beg210[0g]-?p/i, /\best100\b/i, /\bew3000/i],
  },
  {
    id: 'ruijie-es224gc',
    photoPath: '/assets/hardware/ruijie-es224gc.jpg',
    label: 'Ruijie Reyee ES224GC Managed Switch',
    textPatterns: [/\bes2(05|16|24)gc/i, /\bnbs3100/i],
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
    id: 'tp-link-sg1024d',
    photoPath: '/assets/hardware/tp-link-sg1024d.jpg',
    label: 'TP-Link Gigabit Switch',
    textPatterns: [/\btl-?sg\s*10(24|16)[d0]?\b/i, /\bsg1024\b/i, /\bsg1016\b/i],
  },
  {
    id: 'tp-link-wr840n',
    photoPath: '/assets/hardware/tp-link-wr840n.jpg',
    label: 'TP-Link TL-WR840N Wireless Router',
    textPatterns: [/\btl-?wr[8b]40n\b/i],
  },
  {
    id: 'tp-link-router',
    photoPath: '/assets/hardware/tp-link-router.jpg',
    label: 'TP-Link Wireless Router',
    serialPatterns: [/^TPL-/i],
    textPatterns: [/\btp-?link\b.*\b(router|archer|ax\d+|wr\d+)\b/i],
  },
  {
    id: 'tenda-w18e',
    photoPath: '/assets/hardware/tenda-w18e.jpg',
    label: 'Tenda W18E Enterprise Router',
    textPatterns: [/\bw18e\b/i],
  },
  {
    id: 'tenda-router',
    photoPath: '/assets/hardware/tenda-router.jpg',
    label: 'Tenda Wireless Router',
    serialPatterns: [/^D53AC8/i, /^2207747/i],
    textPatterns: [/\btenda\b.*\b(router|w15e|ac\d+|n301|f\d+)\b/i, /\bw15e\b/i],
  },
  {
    id: 'mikrotik-router',
    photoPath: '/assets/hardware/mikrotik-router.jpg',
    label: 'MikroTik RouterBoard',
    serialPatterns: [/^RB\d{3}/i, /^CRS\d{3}/i],
    textPatterns: [/\bmikrotik\b/i, /\brouterboard\b/i, /\brb951\b/i, /\bhap\b/i],
  },

  // UPS & Power
  {
    id: 'prolink-ups',
    photoPath: '/assets/hardware/prolink-ups.jpg',
    label: 'Prolink PRO700SFC UPS',
    textPatterns: [/\bpro700sfc\b/i, /\bprolink\b.*\bups\b/i],
  },
  {
    id: 'apc-ups',
    photoPath: '/assets/hardware/apc-ups.jpg',
    label: 'APC Back-UPS Battery Backup',
    serialPatterns: [/^APC-?B[XR]/i, /^3B\d{2}/i, /^4B\d{2}/i],
    textPatterns: [/\bback-?ups\b/i, /\bsmart-?ups\b/i, /\bapc\b.*\bups\b/i, /\bapc\s+bx\d+/i],
  },

  // Keyboards & Mice (Specific models BEFORE generic rules!)
  {
    id: 'a4tech-fgk10',
    photoPath: '/assets/hardware/a4tech-fgk10.jpg',
    label: 'A4Tech FSTYLER FGK10 Wireless Keyboard',
    textPatterns: [/\bfgk-?10\b/i, /\bfgk-?01\b/i],
  },
  {
    id: 'a4tech-krs83',
    photoPath: '/assets/hardware/a4tech-krs83.jpg',
    label: 'A4Tech KRS-83 Wired Keyboard',
    textPatterns: [/\bkrs-?83\b/i],
  },
  {
    id: 'a4tech-kk3',
    photoPath: '/assets/hardware/a4tech-kk3.jpg',
    label: 'A4Tech KK-3 Keyboard',
    textPatterns: [/\bkk-?3\b/i, /\bgk-?3\b/i],
  },
  {
    id: 'a4tech-fg10',
    photoPath: '/assets/hardware/a4tech-fg10.jpg',
    label: 'A4Tech FSTYLER FG10 Wireless Mouse',
    textPatterns: [/\bfg-?10s?\b/i],
  },
  {
    id: 'logitech-m350',
    photoPath: '/assets/hardware/logitech-m350.jpg',
    label: 'Logitech Pebble M350 Wireless Mouse',
    textPatterns: [/\bm350s?\b/i, /\bpebble\b.*\bmouse\b/i, /\bmouse\b.*\bpebble\b/i],
  },
  {
    id: 'a4tech-op330',
    photoPath: '/assets/hardware/a4tech-op330.jpg',
    label: 'A4Tech OP-330 Wired Mouse',
    serialPatterns: [/^OP-?330/i],
    textPatterns: [/\bop-?330\b/i],
  },
  {
    id: 'wireless-mouse',
    photoPath: '/assets/hardware/wireless-mouse.jpg',
    label: 'A4Tech G3-200N Wireless Mouse',
    textPatterns: [
      /\bg3-?200n?s?\b/i,
      /\bg3-?330n?s?\b/i,
      /\bwireless\b.*\bmouse\b/i,
      /\bmouse\b.*\bwireless\b/i,
    ],
  },
  {
    id: 'a4tech-mouse',
    photoPath: '/assets/hardware/a4tech-mouse.jpg',
    label: 'A4Tech OP-720 Wired Mouse',
    serialPatterns: [/J16576/i, /^OP-?720/i],
    textPatterns: [/\bop-?720\b/i, /\ba4tech\b.*\bmouse\b/i],
  },
  {
    id: 'logitech-mouse',
    photoPath: '/assets/hardware/logitech-mouse.jpg',
    label: 'Logitech Optical Mouse',
    textPatterns: [/\blogitech\b.*\bmouse\b/i, /\bb100\b/i, /\bm90\b/i],
  },

  // Storage & Memory
  {
    id: 'kingston-nv2',
    photoPath: '/assets/hardware/kingston-nv2.jpg',
    label: 'Kingston NV2/NV3 M.2 NVMe SSD',
    textPatterns: [/\bnv[m]?[23]\b/i, /\bnvme\s*m\.?2\b/i, /\bkingston\b.*\bnvme\b/i],
  },
  {
    id: 'kingston-a400',
    photoPath: '/assets/hardware/kingston-a400.jpg',
    label: 'Kingston A400 SATA SSD',
    textPatterns: [/\ba400\b/i, /\bkc600\b/i, /\bsuv400\b/i, /\bkingston\b.*\bssd\b/i],
  },
  {
    id: 'seagate-barracuda',
    photoPath: '/assets/hardware/seagate-barracuda.jpg',
    label: 'Seagate BarraCuda 3.5" HDD',
    textPatterns: [/\bbarracuda\b/i, /\bst(500|1000|2000)(dm|vx)\d+/i, /\b1000dm010\b/i, /\bseagate\b.*\bhdd\b/i],
  },
  {
    id: 'wd-blue-hdd',
    photoPath: '/assets/hardware/wd-blue-hdd.jpg',
    label: 'WD Blue 3.5" SATA HDD',
    textPatterns: [
      /\bwd\s*blue\b/i,
      /\bwd(5000|101|102|10sp|105p)/i,
      /\bwestern\s*digital\b.*\bhdd\b/i,
      /\bwd\b.*\bhdd\b/i,
    ],
  },
  {
    id: 'kingston-ram',
    photoPath: '/assets/hardware/kingston-ram.jpg',
    label: 'DDR4 Desktop Memory RAM',
    textPatterns: [
      /\bddr[34]\b.*\bram\b/i,
      /\bhyper\s*x\b/i,
      /\btforce\b/i,
      /\bvulcanz\b/i,
      /\bkimtigo\b/i,
      /\bkingston\b.*\bddr[34]\b/i,
      /\bsodimm\b/i,
    ],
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
    const isEmptyOrNa = !current || current.toUpperCase() === 'N/A';
    const isBuiltInHardware = current.startsWith('/assets/hardware/');

    if (isEmptyOrNa || isBuiltInHardware) {
      const resolved = matchHardwarePhotoLocally(asset);
      if (resolved.matched && resolved.photoUrl !== current) {
        changed = true;
        return {
          ...asset,
          photoUrl: resolved.photoUrl,
        };
      }
      if (!current) {
        changed = true;
        return {
          ...asset,
          photoUrl: 'N/A',
        };
      }
    }
    return asset;
  });
  return { assets: next, changed };
}
