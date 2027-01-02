import type { Asset, AssetCategory } from '../types/cmms.ts';

export interface AssetCategoryInput {
  equipmentName?: string;
  assetCode?: string;
  brand?: string;
  model?: string;
  specification?: string;
  notes?: string;
  category?: AssetCategory | string;
}

export interface ClassificationResult {
  category: AssetCategory;
  reason: string;
}

export interface SmartCategoryMove {
  assetId: string;
  assetCode: string;
  equipmentName: string;
  brand: string;
  model: string;
  fromCategory: AssetCategory;
  toCategory: AssetCategory;
  reason: string;
}

export interface SmartCategoryPlan {
  moves: SmartCategoryMove[];
  byCategory: Record<AssetCategory, number>;
  changedCount: number;
  totalAssets: number;
}

export const ALL_ASSET_CATEGORIES: AssetCategory[] = [
  'Computer',
  'Laptop',
  'Server',
  'Printer',
  'Monitor & Display',
  'Networking',
  'Power & UPS',
  'Storage & Memory',
  'Security & CCTV',
  'Cables & Adapters',
  'Peripherals',
  'Tools',
  'Consumables',
];

const VALID_CATEGORY_SET = new Set<string>(ALL_ASSET_CATEGORIES);

export function isValidAssetCategory(value: unknown): value is AssetCategory {
  return typeof value === 'string' && VALID_CATEGORY_SET.has(value);
}

/**
 * Subtle tinted Tailwind badge styles for each category (light + dark mode).
 */
export function getCategoryBadgeClass(category: AssetCategory | string): string {
  switch (category) {
    case 'Computer':
      return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60';
    case 'Laptop':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60';
    case 'Server':
      return 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800/60';
    case 'Printer':
      return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60';
    case 'Monitor & Display':
      return 'bg-cyan-50 text-cyan-800 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800/60';
    case 'Networking':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60';
    case 'Power & UPS':
      return 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800/60';
    case 'Storage & Memory':
      return 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800/60';
    case 'Security & CCTV':
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60';
    case 'Cables & Adapters':
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/60 dark:text-slate-300 dark:border-slate-700';
    case 'Tools':
      return 'bg-lime-50 text-lime-800 border-lime-200 dark:bg-lime-950/40 dark:text-lime-300 dark:border-lime-800/60';
    case 'Consumables':
      return 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800/60';
    case 'Peripherals':
    default:
      return 'bg-stone-100 text-stone-700 border-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700';
  }
}

/**
 * Rule-based smart classifier engineered for real-world IT asset records.
 * Deliberately inspects name, brand, model, assetCode, and specification (and ignores
 * assignedTo so e.g. a Monitor assigned to "IT Server" stays in Monitor & Display).
 */
export function classifyAssetCategory(
  asset: AssetCategoryInput,
  rawCategoryHint?: string
): ClassificationResult {
  const name = (asset.equipmentName || '').toLowerCase().trim();
  const code = (asset.assetCode || '').toLowerCase().trim();
  const brand = (asset.brand || '').toLowerCase().trim();
  const model = (asset.model || '').toLowerCase().trim();
  const spec = (asset.specification || '').toLowerCase().trim();
  const hint = (rawCategoryHint || '').toLowerCase().trim();

  const primary = `${name} ${brand} ${model}`;
  const full = `${name} ${brand} ${model} ${spec}`.replace(/\s+/g, ' ').trim();

  // 1. TOOLS (must precede Cables so "Cable Tester" goes to Tools)
  if (
    /\b(crimping|crimp\s*tool|pliers|cutter|cable\s*tester|tool\s*set|electric\s*blower|screwdriver|multimeter|heat\s*gun|soldering)\b/.test(
      primary
    ) ||
    /\b(cable\s*tester|crimping\s*tool|tool\s*set)\b/.test(full) ||
    hint.includes('tool')
  ) {
    return { category: 'Tools', reason: 'Matched IT tool keyword' };
  }

  // 2. CONSUMABLES (must precede Cables/Networking so RJ45 & tape go here)
  if (
    /\b(rj45|rj-45|electrical\s*tape|thermal\s*paste|surgical\s*gloves|toner\s*cartridge|ink\s*bottle|ink\s*cartridge|drum\s*unit|printer\s*ribbon|zip\s*tie|cable\s*tie)\b/.test(
      full
    ) ||
    hint.includes('consum') ||
    hint.includes('cunsum')
  ) {
    return { category: 'Consumables', reason: 'Matched IT consumable / supply' };
  }

  // 3. CABLES & ADAPTERS (display/power/data cables & passive bridges; NOT AC/Ethernet adapters)
  if (
    /\b(displayport\s*cable|dp\s*cable|printer\s*usb\s*cable|printer\s*power\s*cable|printer\s*cable|vga\s*cable|vga\s*cord|hdmi\s*cable|hmdi\s*cable|charger\s*cable|power\s*cord|power\s*cable|wire\s*extension|extension\s*cord|lan\s*cable|ethernet\s*cable|patch\s*cord|usb\s*cable)\b/.test(
      full
    ) ||
    /\b(vga\s*to\s*dvi|hdmi\s*to\s*displayport|vga\s*to\s*hdmi|dvi\s*to\s*hdmi|usb\s*to\s*sata|hdmi\s*to\s*vga|dp\s*to\s*hdmi|dp\s*to\s*vga)\b/.test(
      full
    ) ||
    (name === 'cable' && !/tester/.test(full)) ||
    code.startsWith('cat-acc-') ||
    code.startsWith('cat-adp-')
  ) {
    // Guard against "12V Power Cord / Adapter" (which is actually a DC power brick)
    if (/\b(12v|9v|5v|19v|24v|ac\/dc|ac\s*adapter|dc\s*adapter|ads-|psa15r|t120100)\b/.test(full)) {
      return { category: 'Power & UPS', reason: 'Matched DC power adapter brick' };
    }
    return { category: 'Cables & Adapters', reason: 'Matched cable, cord, or passive adapter' };
  }

  // 4. SECURITY & CCTV
  if (
    /\b(cctv|biometric|ahd|hdc|hdtvi|glass\s*detector|dvr|nvr|ip\s*camera|bullet\s*camera|dome\s*camera|security\s*camera|access\s*control)\b/.test(
      primary
    ) ||
    /\bcctv\s*camera\b/.test(full)
  ) {
    return { category: 'Security & CCTV', reason: 'Matched CCTV / security hardware' };
  }

  // 5. NETWORKING (check topology prefix & AP names BEFORE Server so "APnearServerRoom" stays Networking!)
  if (
    code.startsWith('net-') ||
    /\b(ruijie|reyee|ubiquiti|unifi|tp-link|tplink|tenda|mikrotik|cisco|meraki|d-link|dlink|netgear|edge\s*core|balancer)\b/.test(
      primary
    ) ||
    /\b(router|modem|access\s*point|apgroup|ap_manager|wireless\s*bridge|ptp\s*bridge|ethernet\s*adapter|network\s*switch|poe\s*switch|managed\s*switch|gigabit\s*switch|switch\s*\/\s*hub|wifi\s*6\s*ceiling|isp\s*router|gateway_main)\b/.test(
      full
    ) ||
    /^ap\s*(\d|dispatch|near|001|1st|2nd|3rd)/i.test(name) ||
    (name === 'switch' && !/switching\s*adapter/.test(full)) ||
    /\bhub\b/.test(name)
  ) {
    // Guard against TP-Link 12V Power Adapter
    if (/\b(12v|9v|power\s*adapter|power\s*cord|ac\s*adapter|t120100|ads-)\b/.test(full)) {
      return { category: 'Power & UPS', reason: 'Matched network device power adapter' };
    }
    return { category: 'Networking', reason: 'Matched router, switch, AP, or network gear' };
  }

  // 6. POWER & UPS (before Printer/Laptop/Computer so "AC Adapter" / "UPS" / "Laptop Charger" land here!)
  if (
    /\b(ups|back\s*up\s*power|backup\s*power|power\s*supply|psu|ac\s*adapter|ac\/dc|ac\s*\/\s*dc|dc\s*adapter|adapter\s*charger|battery\s*charger|switching\s*adapter|travel\s*charger|telephone\s*charger|power\s*inverter|power\s*adapter|adp-\d+|adapter\s*65w|adapter\s*90w|avr|surge\s*protector|pa-1131|chvcm4)\b/.test(
      full
    ) ||
    /\b(12v|9v)\s*(ac|dc)?\s*adapter\b/.test(full) ||
    /\badapters?\b/.test(name) && /\b(volt|watt|\dv|\dw|ac|dc|charger|kingster|delta|phihong)\b/.test(full) ||
    code.startsWith('cat-pwr-')
  ) {
    return { category: 'Power & UPS', reason: 'Matched UPS, PSU, or power adapter' };
  }

  // 7. STORAGE & MEMORY (before Computer/Laptop so "DESKTOP HDD" & "LAPTOP HDD" land here!)
  if (
    /\b(hdd|ssd|nvme|hard\s*drive|hard\s*disk|storage\s*drive|storage\s*module|ddr3|ddr4|ddr5|sodimm|udimm|ram|internal\s*memory|pc4|external\s*dvd|flash\s*drive|wd500|wd10|st1000|st500|hd322|dt01aca|barracuda|panram|potenza|hyper\s*x)\b/.test(
      full
    ) ||
    hint.includes('storage') ||
    hint.includes('internal memory') ||
    hint === 'memory'
  ) {
    // Guard against full servers or desktops that mention "16GB DDR4 / 512GB NVMe SSD" in specs
    const isComponentDriveName = /\b(hdd|ssd|nvme|ram|ddr[345]|hard\s*drive|hard\s*disk|storage\s*drive|storage\s*module|internal\s*memory|external\s*dvd)\b/.test(
      name
    );
    const isFullSystem =
      !isComponentDriveName &&
      (/\b(optiplex|optplex|prodesk|thinkpad|aspire|nitro|ideapad|proliant|poweredge|workstation|desktop\s*(pc|set|computer)|mini\s*pc|micro\s*computer|laptop|ultrabook|notebook|2-in-1|server\s*system|main\s*server|data\s*server|app\s*server|sap\s*server|bis\s*.*server|sub-server|main-server)\b/.test(
        primary
      ) ||
        /^(ttc|exe|fin|sm|op)\s*[-]?\s*\w+/i.test(name) ||
        /\b(marketing|tmc|jmo\s*oriel|op\s*manager)\b/.test(name));
    if (!isFullSystem) {
      return { category: 'Storage & Memory', reason: 'Matched HDD, SSD, NVMe, or RAM module' };
    }
  }

  // 8. SERVER (after Networking/Power/Storage guards; checks name/model/spec only)
  if (
    /\b(server\s*system\s*unit|server\s*cabinet|ser\s*ver\s*cabinet|server\s*box|computer\s*server|data\s*server|app\s*server|sap\s*server|bis\s+main\s+tanza\s+server|main-server|sub-server|proliant|poweredge|rack\s*server|tower\s*server)\b/.test(
      full
    ) ||
    (/\bserver\b/.test(name) && !/\b(monitor|mouse|keyboard|ups|router|switch|apnear)\b/.test(name))
  ) {
    return { category: 'Server', reason: 'Matched server host or server enclosure' };
  }

  // 9. PRINTER
  if (
    /\b(printer|laserjet|ecotank|dot\s*matrix|deskjet|inkjet|officejet|mfc-|lq-310|l120|l121|p1102|m404|m3750|l3750|thermal\s*printer|receipt\s*printer|pos\s*printer)\b/.test(
      primary
    ) ||
    hint.includes('print')
  ) {
    return { category: 'Printer', reason: 'Matched printer model or type' };
  }

  // 10. MONITOR & DISPLAY
  if (
    /\b(tv\s*monitor|monitor|projector|display\s*panel|led\s*monitor|lcd\s*monitor|ips\s*monitor|p2222h|p2219h|p231|e970swnl|psd1900s|ds-d5022|dsv1301|dell24|adhua|dahua\s*tv)\b/.test(
      full
    ) &&
    !/\b(mouse|keyboard|cable|adapter|mount|stand\s*only)\b/.test(name)
  ) {
    return { category: 'Monitor & Display', reason: 'Matched monitor, TV display, or projector' };
  }

  // 11. PERIPHERALS (explicitly catch CPU Fan & Mouse Pad before Computer!)
  if (
    /\b(mouse\s*pad|mousepad|mouse|keyboard|barcode\s*scanner|scanner|microphone|amplifier|telephone|cashier\s*drawer|cpu\s*fan|cooling\s*fan|webcam|headset|speaker|fgk10|fg10|krs-83|op-720|op-330|g3-200n|g3-330n|gk-3|k-516|m350|ds2208|biometric)\b/.test(
      primary
    ) ||
    /\b(cpu\s*fan|mouse\s*pad|wireless\s*keyboard|wired\s*keyboard|wireless\s*mouse|wired\s*mouse)\b/.test(
      full
    )
  ) {
    return { category: 'Peripherals', reason: 'Matched input, audio, or desk peripheral' };
  }

  // 12. LAPTOP
  if (
    /\b(laptop|ultrabook|notebook|thinkpad|aspire\s*3|aspire|nitro\s*5|nitro|ideapad|macbook|latitude|probook|elitebook|zenbook|vivobook|dell\s*g5|gaming\s*laptop|chromebook|pavilion\s*1[3456])\b/.test(
      full
    )
  ) {
    return { category: 'Laptop', reason: 'Matched laptop or ultrabook model' };
  }

  // 13. COMPUTER (desktops, mini PCs, workstations, and department PC tags)
  if (
    /\b(desktop|workstation|mini\s*pc|micro\s*computer|optiplex|optplex|prodesk|2-in-1|all-in-one|system\s*unit|pc\s*3090|intel\s*i[3579]|core\(tm\)\s*i[3579]|core\s*i[3579]|ryzen\s*[3579])\b/.test(
      full
    ) ||
    /\bcpu\b/.test(name) ||
    /\bcomputer\b/.test(name) ||
    /^(ttc|exe|fin|sm|op)\s*[-]?\s*(\d|[a-z]{2}\d|it\s*staff|manager)/i.test(name) ||
    /\b(marketing|tmc|jmo\s*oriel|op\s*manager)\b/.test(name) ||
    hint.includes('computer')
  ) {
    return { category: 'Computer', reason: 'Matched desktop, mini PC, or workstation' };
  }

  // Respect existing valid category if nothing stronger matched
  if (isValidAssetCategory(asset.category)) {
    return { category: asset.category, reason: 'Kept existing category' };
  }

  return { category: 'Peripherals', reason: 'Default peripheral classification' };
}

/**
 * Computes a non-destructive smart reorganization plan across all assets.
 */
export function computeSmartCategoryPlan(assets: Asset[]): SmartCategoryPlan {
  const byCategory: Record<AssetCategory, number> = ALL_ASSET_CATEGORIES.reduce(
    (acc, cat) => {
      acc[cat] = 0;
      return acc;
    },
    {} as Record<AssetCategory, number>
  );

  const moves: SmartCategoryMove[] = [];

  for (const asset of assets) {
    const result = classifyAssetCategory(asset);
    byCategory[result.category] = (byCategory[result.category] || 0) + 1;

    if (asset.category !== result.category) {
      moves.push({
        assetId: asset.id,
        assetCode: asset.assetCode || '—',
        equipmentName: asset.equipmentName || 'Unnamed Asset',
        brand: asset.brand && asset.brand !== 'N/A' ? asset.brand : '',
        model: asset.model && asset.model !== 'N/A' ? asset.model : '',
        fromCategory: isValidAssetCategory(asset.category)
          ? asset.category
          : 'Peripherals',
        toCategory: result.category,
        reason: result.reason,
      });
    }
  }

  return {
    moves,
    byCategory,
    changedCount: moves.length,
    totalAssets: assets.length,
  };
}
