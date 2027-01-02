import {
  Asset,
  AssetCategory,
  AssetCondition,
  OperationalStatus,
} from '../types/cmms';
import { matchHardwarePhotoLocally } from '../utils/assetPhotos';
import { classifyAssetCategory } from '../utils/assetCategorizer';

type ConchuSheetStatus = 'deployed' | 'available' | 'Defective';

interface ConchuRawRow {
  id: string;
  assetCode: string;
  equipmentName: string;
  category: AssetCategory;
  status: ConchuSheetStatus;
  brand: string;
  model: string;
  serialNumber: string;
  specification: string;
  assignedTo?: string;
  notes?: string;
}

function mapStatusFields(status: ConchuSheetStatus): {
  condition: AssetCondition;
  operationalStatus: OperationalStatus;
  statusNote: string;
} {
  if (status === 'Defective') {
    return {
      condition: 'BAD',
      operationalStatus: 'DOWN',
      statusNote: 'Deployment Status: Defective',
    };
  }
  return {
    condition: 'GOOD',
    operationalStatus: 'OPERATIONAL',
    statusNote:
      status === 'deployed'
        ? 'Deployment Status: Deployed'
        : 'Deployment Status: Available',
  };
}

function buildConchuAsset(row: ConchuRawRow): Asset {
  const { condition, operationalStatus, statusNote } = mapStatusFields(row.status);
  const locationAssigned = row.assignedTo
    ? `Cattaleya Building · ${row.assignedTo}`
    : 'Cattaleya Building';
  const noteParts = [
    'Location: Conchu (Cattaleya Building)',
    statusNote,
    row.notes || '',
  ].filter(Boolean);

  const draft: Asset = {
    id: row.id,
    equipmentName: row.equipmentName,
    assetCode: row.assetCode,
    serialNumber: row.serialNumber || 'N/A',
    category: classifyAssetCategory(
      {
        equipmentName: row.equipmentName,
        assetCode: row.assetCode,
        brand: row.brand || 'N/A',
        model: row.model || 'N/A',
        specification: row.specification,
        category: row.category,
      },
      row.category
    ).category,
    brand: row.brand || 'N/A',
    model: row.model || 'N/A',
    specification: row.specification,
    branchLocation: 'Conchu',
    assignedTo: locationAssigned,
    condition,
    operationalStatus,
    lastMaintenanceDate: '',
    notes: noteParts.join(' · '),
    photoUrl: 'N/A',
  };

  return {
    ...draft,
    photoUrl: matchHardwarePhotoLocally(draft).photoUrl,
  };
}

const CONCHU_CATTALEYA_ROWS: ConchuRawRow[] = [
  {
    id: 'cat-00197-01',
    assetCode: '00197-01',
    equipmentName: 'Wireless Keyboard',
    category: 'Peripherals',
    status: 'deployed',
    brand: 'A4Tech',
    model: 'FGK10',
    serialNumber: 'N/A',
    specification: 'Wireless Keyboard · Qty: 1',
  },
  {
    id: 'cat-00437-01',
    assetCode: '00437-01',
    equipmentName: 'Wireless Keyboard',
    category: 'Peripherals',
    status: 'deployed',
    brand: 'A4Tech',
    model: 'FGK10',
    serialNumber: 'N/A',
    specification: 'Wireless Keyboard · Qty: 1',
  },
  {
    id: 'cat-00154-01',
    assetCode: '00154-01',
    equipmentName: 'Wired Keyboard',
    category: 'Peripherals',
    status: 'available',
    brand: 'A4Tech',
    model: 'KRS-83',
    serialNumber: 'N/A',
    specification: 'Wired USB Keyboard · Qty: 1',
  },
  {
    id: 'cat-rtr-01',
    assetCode: 'CAT-RTR-01',
    equipmentName: 'Router',
    category: 'Peripherals',
    status: 'available',
    brand: 'TP-Link',
    model: 'Archer C Series',
    serialNumber: 'N/A',
    specification: 'Dual-Band Wireless Router · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-prj-01',
    assetCode: 'CAT-PRJ-01',
    equipmentName: 'Projector',
    category: 'Peripherals',
    status: 'available',
    brand: 'Acer',
    model: 'DSV1301',
    serialNumber: 'N/A',
    specification: 'DLP Projector · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-old-2in1',
    assetCode: 'OLD-2IN1-100',
    equipmentName: '2-in-1 100 Computer',
    category: 'Computer',
    status: 'Defective',
    brand: 'N/A',
    model: 'N/A',
    serialNumber: 'N/A',
    specification: '2-in-1 100 Computer · Qty: 1',
    notes: 'Original sheet tag: OLD ASSET CODE (TTC...)',
  },
  {
    id: 'cat-00462-01',
    assetCode: '00462-01',
    equipmentName: 'Micro Computer',
    category: 'Computer',
    status: 'Defective',
    brand: 'Dell',
    model: 'OptiPlex 30 Series Micro',
    serialNumber: 'N/A',
    specification: 'Micro Desktop Computer · Qty: 1',
  },
  {
    id: 'cat-acc-dp',
    assetCode: 'CAT-ACC-DP',
    equipmentName: 'DisplayPort Cable',
    category: 'Peripherals',
    status: 'available',
    brand: 'N/A',
    model: 'DisplayPort Cable',
    serialNumber: 'N/A',
    specification: 'DisplayPort Cable · Qty: 7 pcs',
    notes: 'Untagged stock batch (7 pcs)',
  },
  {
    id: 'cat-acc-prnusb',
    assetCode: 'CAT-ACC-PRNUSB',
    equipmentName: 'Printer USB Cable',
    category: 'Peripherals',
    status: 'available',
    brand: 'N/A',
    model: 'Printer USB Cable',
    serialNumber: 'N/A',
    specification: 'USB-A to USB-B Printer Cable · Qty: 2 pcs',
    notes: 'Untagged stock batch (2 pcs)',
  },
  {
    id: 'cat-acc-prnpwr',
    assetCode: 'CAT-ACC-PRNPWR',
    equipmentName: 'Printer Power Cable',
    category: 'Peripherals',
    status: 'available',
    brand: 'N/A',
    model: 'Printer Power Cable',
    serialNumber: 'N/A',
    specification: 'AC Printer Power Cord · Qty: 6 pcs',
    notes: 'Untagged stock batch (6 pcs)',
  },
  {
    id: 'cat-acc-vga',
    assetCode: 'CAT-ACC-VGA',
    equipmentName: 'VGA Cable',
    category: 'Peripherals',
    status: 'available',
    brand: 'N/A',
    model: 'VGA Cable',
    serialNumber: 'N/A',
    specification: 'D-Sub 15-Pin VGA Cable · Qty: 4 pcs',
    notes: 'Untagged stock batch (4 pcs)',
  },
  {
    id: 'cat-acc-pwrcord',
    assetCode: 'CAT-ACC-PWRCORD',
    equipmentName: 'Power Cord',
    category: 'Peripherals',
    status: 'available',
    brand: 'N/A',
    model: 'AC Power Cord',
    serialNumber: 'N/A',
    specification: 'Standard AC Power Cord · Qty: 3 pcs',
    notes: 'Untagged stock batch (3 pcs)',
  },
  {
    id: 'cat-pwr-ads26',
    assetCode: 'CAT-PWR-ADS26',
    equipmentName: '12V Power Cord / Adapter',
    category: 'Peripherals',
    status: 'available',
    brand: 'Generic',
    model: 'ADS-26FSG-12',
    serialNumber: 'N/A',
    specification: '12V DC Power Adapter · Qty: 1 pc',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-pwr-tpl12v',
    assetCode: 'CAT-PWR-TPL12V',
    equipmentName: '12V Power Cord / Adapter',
    category: 'Peripherals',
    status: 'available',
    brand: 'TP-Link',
    model: 'T120100-2B1',
    serialNumber: 'N/A',
    specification: '12V 1A TP-Link Power Adapter · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-pwr-12vac',
    assetCode: 'CAT-PWR-12VAC',
    equipmentName: '12V AC Adapter',
    category: 'Peripherals',
    status: 'available',
    brand: 'N/A',
    model: '12V AC Adapter',
    serialNumber: 'N/A',
    specification: '12V AC/DC Power Adapter · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-00475-01',
    assetCode: '00475-01',
    equipmentName: '12V AC Adapter',
    category: 'Peripherals',
    status: 'available',
    brand: 'Kingster',
    model: '1250',
    serialNumber: 'N/A',
    specification: '12V AC Adapter · Qty: 1',
  },
  {
    id: 'cat-pwr-dc615',
    assetCode: 'CAT-PWR-DC615',
    equipmentName: '12V AC Adapter',
    category: 'Peripherals',
    status: 'available',
    brand: 'Generic',
    model: 'DC-615-1240',
    serialNumber: 'N/A',
    specification: '12V AC/DC Adapter · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-00367-01',
    assetCode: '00367-01',
    equipmentName: 'NVMe 8GB / Storage Module',
    category: 'Peripherals',
    status: 'deployed',
    brand: 'HP',
    model: 'PC4 26666',
    serialNumber: 'N/A',
    specification: '8GB PC4-2666 / Storage Component · Unit 1',
  },
  {
    id: 'cat-00365-01',
    assetCode: '00365-01',
    equipmentName: 'NVMe 8GB / Storage Module',
    category: 'Peripherals',
    status: 'deployed',
    brand: 'HP',
    model: 'PC4 26666',
    serialNumber: 'N/A',
    specification: '8GB PC4-2666 / Storage Component · Unit 2',
  },
  {
    id: 'cat-00364-01',
    assetCode: '00364-01',
    equipmentName: 'NVMe 8GB / Storage Module',
    category: 'Peripherals',
    status: 'deployed',
    brand: 'HP',
    model: 'PC4 26666',
    serialNumber: 'N/A',
    specification: '8GB PC4-2666 / Storage Component · Unit 3',
  },
  {
    id: 'cat-00363-01',
    assetCode: '00363-01',
    equipmentName: 'NVMe 8GB / Storage Module',
    category: 'Peripherals',
    status: 'deployed',
    brand: 'HP',
    model: 'PC4 26666',
    serialNumber: 'N/A',
    specification: '8GB PC4-2666 / Storage Component · Unit 4',
  },
  {
    id: 'cat-pwr-9v',
    assetCode: 'CAT-PWR-9V',
    equipmentName: '9V Power Cord / Adapter',
    category: 'Peripherals',
    status: 'available',
    brand: 'Phihong',
    model: 'PSA15R-090P',
    serialNumber: 'N/A',
    specification: '9V Power Adapter · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-mse-01',
    assetCode: 'CAT-MSE-01',
    equipmentName: 'Wired Mouse',
    category: 'Peripherals',
    status: 'available',
    brand: 'N/A',
    model: 'N/A',
    serialNumber: 'N/A',
    specification: 'Wired Optical Mouse · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-mse-02',
    assetCode: 'CAT-MSE-02',
    equipmentName: 'Wired Mouse',
    category: 'Peripherals',
    status: 'available',
    brand: 'A4Tech',
    model: 'OP-720',
    serialNumber: 'N/A',
    specification: 'Wired Optical Mouse · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-mse-op330',
    assetCode: 'CAT-MSE-OP330',
    equipmentName: 'Wired Mouse',
    category: 'Peripherals',
    status: 'available',
    brand: 'A4Tech',
    model: 'OP-330',
    serialNumber: 'N/A',
    specification: 'Wired Optical Mouse · Qty: 1',
    notes: 'Sheet row marker: s',
  },
  {
    id: 'cat-adp-vgadvi',
    assetCode: 'CAT-ADP-VGADVI',
    equipmentName: 'VGA to DVI Adapter',
    category: 'Peripherals',
    status: 'available',
    brand: 'N/A',
    model: 'VGA to DVI Adapter',
    serialNumber: 'N/A',
    specification: 'Display Video Adapter · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-adp-hdmidp',
    assetCode: 'CAT-ADP-HDMIDP',
    equipmentName: 'HDMI to DisplayPort Adapter',
    category: 'Peripherals',
    status: 'available',
    brand: 'N/A',
    model: 'HDMI to DisplayPort',
    serialNumber: 'N/A',
    specification: 'Display Video Adapter · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-adp-vgahdmi',
    assetCode: 'CAT-ADP-VGAHDMI',
    equipmentName: 'VGA to HDMI Adapter',
    category: 'Peripherals',
    status: 'available',
    brand: 'N/A',
    model: 'VGA to HDMI Adapter',
    serialNumber: 'N/A',
    specification: 'Display Video Adapter · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-old-mse-op720',
    assetCode: 'OLD-MSE-OP720',
    equipmentName: 'Wired Mouse',
    category: 'Peripherals',
    status: 'available',
    brand: 'A4Tech',
    model: 'OP-720',
    serialNumber: 'N/A',
    specification: 'Wired Optical Mouse · Qty: 1',
    notes: 'Original sheet tag: OLD ASSET',
  },
  {
    id: 'cat-adp-usbsata',
    assetCode: 'CAT-ADP-USBSATA',
    equipmentName: 'USB to SATA Adapter',
    category: 'Peripherals',
    status: 'available',
    brand: 'N/A',
    model: 'USB to SATA Adapter',
    serialNumber: 'N/A',
    specification: 'USB to SATA Drive Bridge Adapter · Qty: 1',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-00131-01',
    assetCode: '00131-01',
    equipmentName: 'Desktop Set',
    category: 'Computer',
    status: 'available',
    brand: 'N/A',
    model: 'Desktop Set',
    serialNumber: 'N/A',
    specification: 'Complete Desktop Workstation Set · Qty: 1 set',
  },
  {
    id: 'cat-00258-01',
    assetCode: '00258-01',
    equipmentName: 'Desktop Set',
    category: 'Computer',
    status: 'Defective',
    brand: 'N/A',
    model: 'Desktop Set',
    serialNumber: 'N/A',
    specification: 'Complete Desktop Workstation Set · Qty: 1 set',
  },
  {
    id: 'cat-dsk-01',
    assetCode: 'CAT-DSK-01',
    equipmentName: 'Desktop Set',
    category: 'Computer',
    status: 'Defective',
    brand: 'N/A',
    model: 'Desktop Set',
    serialNumber: 'N/A',
    specification: 'Complete Desktop Workstation Set · Qty: 1 set',
    notes: 'Untagged in Cattaleya inventory sheet',
  },
  {
    id: 'cat-00237-01',
    assetCode: '00237-01',
    equipmentName: 'Printer',
    category: 'Printer',
    status: 'available',
    brand: 'Epson',
    model: 'L120',
    serialNumber: 'N/A',
    specification: 'EcoTank Single-Function Inkjet Printer · Qty: 1',
  },
  {
    id: 'cat-00261-01',
    assetCode: '00261-01',
    equipmentName: 'Back Up Power / UPS',
    category: 'Peripherals',
    status: 'Defective',
    brand: 'Fortress',
    model: 'UPS-800M',
    serialNumber: 'N/A',
    specification: '800VA Backup Power UPS · Qty: 1',
  },
  {
    id: 'cat-00150-01',
    assetCode: '00150-01',
    equipmentName: 'Back Up Power / UPS',
    category: 'Peripherals',
    status: 'Defective',
    brand: 'Fortress',
    model: 'UPS-800M',
    serialNumber: 'N/A',
    specification: '800VA Backup Power UPS · Qty: 1',
  },
  {
    id: 'cat-00459-01',
    assetCode: '00459-01',
    equipmentName: 'Micro Computer',
    category: 'Computer',
    status: 'available',
    brand: 'Dell',
    model: 'OptiPlex 3090 Micro',
    serialNumber: 'N/A',
    specification: 'OptiPlex 3090 Micro Form Factor PC · Qty: 1',
  },
  {
    id: 'cat-00449-01',
    assetCode: '00449-01',
    equipmentName: 'Monitor',
    category: 'Peripherals',
    status: 'Defective',
    brand: 'Dell',
    model: 'P2222H',
    serialNumber: 'N/A',
    specification: '21.5" Full HD IPS Monitor · Qty: 1',
  },
  {
    id: 'cat-00394-01',
    assetCode: '00394-01',
    equipmentName: 'Monitor',
    category: 'Peripherals',
    status: 'Defective',
    brand: 'Possidon',
    model: 'PSD1900S',
    serialNumber: 'N/A',
    specification: '19" LED Monitor · Qty: 1',
  },
  {
    id: 'cat-00128-01',
    assetCode: '00128-01',
    equipmentName: 'Monitor',
    category: 'Peripherals',
    status: 'available',
    brand: 'AOC',
    model: 'E970SWNL',
    serialNumber: 'N/A',
    specification: '18.5" Widescreen LED Monitor · Qty: 1',
  },
  {
    id: 'cat-00223-01',
    assetCode: '00223-01',
    equipmentName: 'Monitor',
    category: 'Peripherals',
    status: 'available',
    brand: 'AOC',
    model: 'E970SWNL',
    serialNumber: 'N/A',
    specification: '18.5" Widescreen LED Monitor · Qty: 1',
  },
  {
    id: 'cat-00541-01',
    assetCode: '00541-01',
    equipmentName: 'Monitor',
    category: 'Peripherals',
    status: 'available',
    brand: 'Hikvision',
    model: 'DS-D5022F-2-2V2',
    serialNumber: 'N/A',
    specification: '21.5" Full HD LED Monitor · Qty: 1',
  },
  {
    id: 'cat-00216-01',
    assetCode: '00216-01',
    equipmentName: 'Monitor 22"',
    category: 'Peripherals',
    status: 'available',
    brand: 'Dell',
    model: 'P2219H',
    serialNumber: 'N/A',
    specification: '21.5" UltraSharp/P-Series IPS Monitor · Qty: 1',
  },
  {
    id: 'cat-00545-01',
    assetCode: '00545-01',
    equipmentName: 'Desktop Computer',
    category: 'Computer',
    status: 'deployed',
    brand: 'N/A',
    model: 'Desktop Computer',
    serialNumber: 'N/A',
    specification: 'IT Server Workstation Desktop · Qty: 1',
    assignedTo: 'IT Server',
  },
  {
    id: 'cat-00250-01',
    assetCode: '00250-01',
    equipmentName: 'Monitor',
    category: 'Peripherals',
    status: 'deployed',
    brand: 'HP',
    model: 'P231',
    serialNumber: 'N/A',
    specification: '23" LED Monitor · Qty: 1',
    assignedTo: 'IT Server',
  },
  {
    id: 'cat-00156-01',
    assetCode: '00156-01',
    equipmentName: 'Desktop Computer',
    category: 'Computer',
    status: 'deployed',
    brand: 'N/A',
    model: 'Desktop Computer',
    serialNumber: 'N/A',
    specification: 'IT Server Workstation Desktop · Qty: 1',
    assignedTo: 'IT Server',
  },
  {
    id: 'cat-00540-01',
    assetCode: '00540-01',
    equipmentName: 'Back Up Power / UPS Tower',
    category: 'Peripherals',
    status: 'deployed',
    brand: 'AWD',
    model: 'UPS Tower',
    serialNumber: 'N/A',
    specification: 'Tower UPS Backup Power Unit · Qty: 1',
    assignedTo: 'IT Server',
  },
  {
    id: 'cat-00159-01',
    assetCode: '00159-01',
    equipmentName: 'ISP Router',
    category: 'Peripherals',
    status: 'deployed',
    brand: 'Huawei',
    model: 'ISP Router',
    serialNumber: 'N/A',
    specification: 'ISP Fiber Gateway Router · Qty: 1',
    assignedTo: 'IT Server',
  },
  {
    id: 'cat-00517-01',
    assetCode: '00517-01',
    equipmentName: 'Wireless Mouse',
    category: 'Peripherals',
    status: 'deployed',
    brand: 'A4Tech',
    model: 'G3-200N',
    serialNumber: 'N/A',
    specification: '2.4GHz Wireless Optical Mouse · Qty: 1',
    assignedTo: 'CCTV',
  },
  {
    id: 'cat-00516-01',
    assetCode: '00516-01',
    equipmentName: 'Wireless Mouse',
    category: 'Peripherals',
    status: 'deployed',
    brand: 'A4Tech',
    model: 'G3-200N',
    serialNumber: 'N/A',
    specification: '2.4GHz Wireless Optical Mouse · Qty: 1',
    assignedTo: 'CCTV',
  },
];

export const CONCHU_CATTALEYA_ASSETS: Asset[] = CONCHU_CATTALEYA_ROWS.map(buildConchuAsset);

interface TopologyRawNode {
  id: string;
  assetCode: string;
  equipmentName: string;
  brand: string;
  model: string;
  serialNumber: string;
  specification: string;
  branchLocation: 'Main' | 'Conchu';
  assignedTo: string;
  notes: string;
  condition?: Asset['condition'];
  operationalStatus?: Asset['operationalStatus'];
}

function buildTopologyAsset(node: TopologyRawNode): Asset {
  const draft: Asset = {
    id: node.id,
    equipmentName: node.equipmentName,
    assetCode: node.assetCode,
    serialNumber: node.serialNumber || 'N/A',
    category: classifyAssetCategory(
      {
        equipmentName: node.equipmentName,
        assetCode: node.assetCode,
        brand: node.brand,
        model: node.model,
        specification: node.specification,
      },
      'Networking'
    ).category,
    brand: node.brand,
    model: node.model,
    specification: node.specification,
    branchLocation: node.branchLocation,
    assignedTo: node.assignedTo,
    condition: node.condition ?? 'GOOD',
    operationalStatus: node.operationalStatus ?? 'OPERATIONAL',
    lastMaintenanceDate: '',
    notes: node.notes,
    photoUrl: 'N/A',
  };
  return {
    ...draft,
    photoUrl: matchHardwarePhotoLocally(draft).photoUrl,
  };
}

const NETWORK_TOPOLOGY_NODES: TopologyRawNode[] = [
  // SITE 01 · JACK HQ (3F / GF)
  {
    id: 'net-jack-rtr-01',
    assetCode: 'NET-JACK-RTR-01',
    equipmentName: 'H1QC0R9002681',
    brand: 'Ruijie',
    model: 'EG2100-P',
    serialNumber: 'H1QC0R9002681',
    specification: 'Ruijie Managed Core Router / Gateway · WAN Gi0/0-0 · Downlink Gi0/2-4 -> Switch_3F_1 (P24)',
    branchLocation: 'Main',
    assignedTo: 'Jack HQ · Core Rack',
    notes: 'Network Topology · Site 01: Jack HQ · Core ISP Gateway Router',
  },
  {
    id: 'net-jack-sw3f-01',
    assetCode: 'NET-JACK-SW3F-01',
    equipmentName: 'Switch_3F_1',
    brand: 'Ruijie',
    model: 'ES224GC',
    serialNumber: 'N/A',
    specification: '24-Port Gigabit Cloud Managed Switch · Uplink P24<-Gi0/2-4 · P9->groundfloor · P23->POE_3F_AP',
    branchLocation: 'Main',
    assignedTo: 'Jack HQ · 3F',
    notes: 'Network Topology · Site 01: Jack HQ · 3rd Floor Distribution Switch',
  },
  {
    id: 'net-jack-swgf-01',
    assetCode: 'NET-JACK-SWGF-01',
    equipmentName: 'groundfloor',
    brand: 'Ruijie',
    model: 'ES216GC',
    serialNumber: 'N/A',
    specification: '16-Port Gigabit Cloud Managed Switch · Uplink P13<-Switch_3F_1 (P9) · Downlink P15->POE_AP_1F',
    branchLocation: 'Main',
    assignedTo: 'Jack HQ · Ground Floor',
    notes: 'Network Topology · Site 01: Jack HQ · Ground Floor Switch',
  },
  {
    id: 'net-jack-poe3f-01',
    assetCode: 'NET-JACK-POE3F-01',
    equipmentName: 'POE_3F_AP',
    brand: 'Ruijie',
    model: 'ES205GC-P',
    serialNumber: 'N/A',
    specification: '5-Port Gigabit PoE+ Managed Switch · Uplink P5<-Switch_3F_1 (P23) · P2-3->APGroup (3F)',
    branchLocation: 'Main',
    assignedTo: 'Jack HQ · 3F',
    notes: 'Network Topology · Site 01: Jack HQ · 3F AP PoE Switch',
  },
  {
    id: 'net-jack-poe1f-01',
    assetCode: 'NET-JACK-POE1F-01',
    equipmentName: 'POE_AP_1F',
    brand: 'Ruijie',
    model: 'ES205GC-P',
    serialNumber: 'N/A',
    specification: '5-Port Gigabit PoE+ Managed Switch · Uplink P5<-groundfloor (P15) · P1-2->APGroup (1F)',
    branchLocation: 'Main',
    assignedTo: 'Jack HQ · 1F',
    notes: 'Network Topology · Site 01: Jack HQ · 1F AP PoE Switch',
  },
  {
    id: 'net-jack-ap3f-01',
    assetCode: 'NET-JACK-AP3F-01',
    equipmentName: 'APGroup (3F)',
    brand: 'Ruijie Reyee',
    model: 'Reyee AP (2x Group)',
    serialNumber: 'N/A',
    specification: 'Wireless Access Point Group (2x APs) · Uplink WAN<-POE_3F_AP (P2-3)',
    branchLocation: 'Main',
    assignedTo: 'Jack HQ · 3F',
    notes: 'Network Topology · Site 01: Jack HQ · 3rd Floor Wi-Fi AP Group (2 units)',
  },
  {
    id: 'net-jack-ap1f-01',
    assetCode: 'NET-JACK-AP1F-01',
    equipmentName: 'APGroup (1F)',
    brand: 'Ruijie Reyee',
    model: 'Reyee AP (2x Group)',
    serialNumber: 'N/A',
    specification: 'Wireless Access Point Group (2x APs) · Uplink WAN<-POE_AP_1F (P1-2)',
    branchLocation: 'Main',
    assignedTo: 'Jack HQ · 1F',
    notes: 'Network Topology · Site 01: Jack HQ · 1st Floor Wi-Fi AP Group (2 units)',
  },

  // SITE 02 · TANZA MAIN
  {
    id: 'net-tnz-gw-01',
    assetCode: 'NET-TNZ-GW-01',
    equipmentName: 'Gateway_Main',
    brand: 'Ruijie',
    model: 'EG2100-P',
    serialNumber: 'N/A',
    specification: 'Core Gateway Router · WAN Gi0/0-0 ISP · Gi0/2-2->H1V41DQ00250C · Gi0/2-6->AP 2nd Floor',
    branchLocation: 'Main',
    assignedTo: 'Tanza Main · Server Rack',
    notes: 'Network Topology · Site 02: Tanza Main · Primary ISP Gateway',
  },
  {
    id: 'net-tnz-rtr-01',
    assetCode: 'NET-TNZ-RTR-01',
    equipmentName: 'H1V41DQ00250C',
    brand: 'Ruijie',
    model: 'EG210G-P-V3',
    serialNumber: 'H1V41DQ00250C',
    specification: 'PoE Cloud Managed Router · Uplink LAN7/WAN<-Gateway_Main (Gi0/2-2) · Downlink LAN1->AP 1st Floor',
    branchLocation: 'Main',
    assignedTo: 'Tanza Main · 1st Floor',
    notes: 'Network Topology · Site 02: Tanza Main · Sub-Gateway Router',
  },
  {
    id: 'net-tnz-ap2f-01',
    assetCode: 'NET-TNZ-AP2F-01',
    equipmentName: 'AP 2nd Floor',
    brand: 'Ruijie Reyee',
    model: 'RAP2260(G)',
    serialNumber: 'N/A',
    specification: 'Wi-Fi 6 Ceiling Access Point · Uplink WAN<-Gateway_Main (Gi0/2-6)',
    branchLocation: 'Main',
    assignedTo: 'Tanza Main · 2nd Floor',
    notes: 'Network Topology · Site 02: Tanza Main · 2nd Floor Ceiling AP',
  },
  {
    id: 'net-tnz-ap1f-01',
    assetCode: 'NET-TNZ-AP1F-01',
    equipmentName: 'AP 1st Floor',
    brand: 'Ruijie Reyee',
    model: 'RAP2260(G)',
    serialNumber: 'N/A',
    specification: 'Wi-Fi 6 Ceiling Access Point · Uplink WAN<-H1V41DQ00250C (LAN1)',
    branchLocation: 'Main',
    assignedTo: 'Tanza Main · 1st Floor',
    notes: 'Network Topology · Site 02: Tanza Main · 1st Floor Ceiling AP',
  },

  // SITE 03 · CATTALEYA WAREHOUSE (CONCHU)
  {
    id: 'net-cat-gw-01',
    assetCode: 'NET-CAT-GW-01',
    equipmentName: 'AP_Manager',
    brand: 'Ruijie',
    model: 'EG210G-P',
    serialNumber: 'N/A',
    specification:
      'Cloud Managed PoE Gateway & AP Manager · WAN ISP · LAN7/WAN->G1S0A13018853 (Gi15) · LAN3->APnearServerRoom · LAN4->AP2 · LAN0->AP4 · LAN2->Ap001 · LAN1->AP Dispatch',
    branchLocation: 'Conchu',
    assignedTo: 'Cattaleya Building · Warehouse Network Core',
    notes: 'Location: Conchu (Cattaleya Building) · Network Topology · Site 03: Cattaleya Warehouse · Core Gateway',
  },
  {
    id: 'net-cat-sw1-01',
    assetCode: 'NET-CAT-SW1-01',
    equipmentName: 'G1S0A13018853',
    brand: 'Ruijie',
    model: 'NBS3100-24GT4SFP-V2',
    serialNumber: 'G1S0A13018853',
    specification: '24-Port GbE + 4-SFP L2 Managed Switch · Uplink Gi15<-AP_Manager · Gi4->G1 · Gi22->G1T06U3006528',
    branchLocation: 'Conchu',
    assignedTo: 'Cattaleya Building · Warehouse Network Core',
    notes: 'Location: Conchu (Cattaleya Building) · Network Topology · Site 03: Cattaleya Warehouse · Core Distribution Switch',
  },
  {
    id: 'net-cat-ap-srv-01',
    assetCode: 'NET-CAT-AP-SRV',
    equipmentName: 'APnearServerRoom',
    brand: 'Ruijie Reyee',
    model: 'RAP2260(G)',
    serialNumber: 'N/A',
    specification: 'Wi-Fi 6 Ceiling Access Point · Uplink WAN<-AP_Manager (LAN3)',
    branchLocation: 'Conchu',
    assignedTo: 'Cattaleya Building · Near Server Room',
    notes: 'Location: Conchu (Cattaleya Building) · Network Topology · Site 03: Cattaleya Warehouse · Active AP (LAN3)',
  },
  {
    id: 'net-cat-ap2-01',
    assetCode: 'NET-CAT-AP-02',
    equipmentName: 'AP2',
    brand: 'Ruijie Reyee',
    model: 'RAP2260(G)',
    serialNumber: 'N/A',
    specification: 'Wi-Fi 6 Ceiling Access Point · Uplink WAN<-AP_Manager (LAN4 · Offline/Standby Link)',
    branchLocation: 'Conchu',
    assignedTo: 'Cattaleya Building · Warehouse Wi-Fi (AP2)',
    notes: 'Location: Conchu (Cattaleya Building) · Network Topology · Site 03: Cattaleya Warehouse · Standby / Offline Link on LAN4',
    condition: 'FAIR',
    operationalStatus: 'DOWN',
  },
  {
    id: 'net-cat-ap4-01',
    assetCode: 'NET-CAT-AP-04',
    equipmentName: 'AP4',
    brand: 'Ruijie Reyee',
    model: 'RAP2260(G)',
    serialNumber: 'N/A',
    specification: 'Wi-Fi 6 Ceiling Access Point · Uplink WAN<-AP_Manager (LAN0)',
    branchLocation: 'Conchu',
    assignedTo: 'Cattaleya Building · Warehouse Wi-Fi (AP4)',
    notes: 'Location: Conchu (Cattaleya Building) · Network Topology · Site 03: Cattaleya Warehouse · Active AP (LAN0)',
  },
  {
    id: 'net-cat-ap001-01',
    assetCode: 'NET-CAT-AP-001',
    equipmentName: 'Ap001',
    brand: 'Ruijie Reyee',
    model: 'RAP2260(G)',
    serialNumber: 'N/A',
    specification: 'Wi-Fi 6 Ceiling Access Point · Uplink WAN<-AP_Manager (LAN2)',
    branchLocation: 'Conchu',
    assignedTo: 'Cattaleya Building · Warehouse Wi-Fi (Ap001)',
    notes: 'Location: Conchu (Cattaleya Building) · Network Topology · Site 03: Cattaleya Warehouse · Active AP (LAN2)',
  },
  {
    id: 'net-cat-ap-disp-01',
    assetCode: 'NET-CAT-AP-DISP',
    equipmentName: 'AP Dispatch',
    brand: 'Ruijie Reyee',
    model: 'RAP2260(G)',
    serialNumber: 'N/A',
    specification: 'Wi-Fi 6 Ceiling Access Point · Uplink WAN<-AP_Manager (LAN1)',
    branchLocation: 'Conchu',
    assignedTo: 'Cattaleya Building · Dispatch Area',
    notes: 'Location: Conchu (Cattaleya Building) · Network Topology · Site 03: Cattaleya Warehouse · Active AP (LAN1)',
  },
  {
    id: 'net-cat-g1-01',
    assetCode: 'NET-CAT-G1-01',
    equipmentName: 'G1',
    brand: 'Ruijie',
    model: 'EW3000GX-PRO',
    serialNumber: 'N/A',
    specification: 'AX3000 Wi-Fi 6 Dual-Band Gigabit Router · Uplink WAN<-G1S0A13018853 (Gi4)',
    branchLocation: 'Conchu',
    assignedTo: 'Cattaleya Building · Warehouse Office',
    notes: 'Location: Conchu (Cattaleya Building) · Network Topology · Site 03: Cattaleya Warehouse · Wi-Fi 6 Router',
  },
  {
    id: 'net-cat-sw2-01',
    assetCode: 'NET-CAT-SW2-01',
    equipmentName: 'G1T06U3006528',
    brand: 'Ruijie',
    model: 'ES224GC-V2',
    serialNumber: 'G1T06U3006528',
    specification: '24-Port Gigabit Cloud Managed Switch · Uplink P1<-G1S0A13018853 (Gi22) · P15->G1UA1JL027004 (LAN2)',
    branchLocation: 'Conchu',
    assignedTo: 'Cattaleya Building · Warehouse Distribution',
    notes: 'Location: Conchu (Cattaleya Building) · Network Topology · Site 03: Cattaleya Warehouse · Access Switch',
  },
  {
    id: 'net-cat-brtx-01',
    assetCode: 'NET-CAT-BRTX-01',
    equipmentName: 'G1UA1JL027004',
    brand: 'Ruijie Reyee',
    model: 'EST100-E',
    serialNumber: 'G1UA1JL027004',
    specification: 'Point-to-Point Wireless Bridge (TX) · LAN2<-G1T06U3006528 (P15) · Bridge RF->G1UA1JN009589',
    branchLocation: 'Conchu',
    assignedTo: 'Cattaleya Building · Warehouse PtP TX',
    notes: 'Location: Conchu (Cattaleya Building) · Network Topology · Site 03: Cattaleya Warehouse · PtP Bridge TX (300Mbps)',
  },
  {
    id: 'net-cat-brrx-01',
    assetCode: 'NET-CAT-BRRX-01',
    equipmentName: 'G1UA1JN009589',
    brand: 'Ruijie Reyee',
    model: 'EST100-E',
    serialNumber: 'G1UA1JN009589',
    specification: 'Point-to-Point Wireless Bridge (RX) · Bridge RF<-G1UA1JL027004 (WAN)',
    branchLocation: 'Conchu',
    assignedTo: 'Cattaleya Building · Warehouse PtP RX',
    notes: 'Location: Conchu (Cattaleya Building) · Network Topology · Site 03: Cattaleya Warehouse · PtP Bridge RX (300Mbps)',
  },
];

export const NETWORK_TOPOLOGY_ASSETS: Asset[] =
  NETWORK_TOPOLOGY_NODES.map(buildTopologyAsset);

function normalizeKey(value?: string | null): string {
  return String(value || '')
    .replace(/\s+/g, '')
    .toUpperCase();
}

function normalizeLabel(value?: string | null): string {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

function isCustomUploadedPhoto(photoUrl?: string): boolean {
  const val = String(photoUrl || '').trim();
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(val) || /^https?:\/\//i.test(val);
}

function hasFieldDiff(a: Asset, b: Asset): boolean {
  return (
    a.equipmentName !== b.equipmentName ||
    a.assetCode !== b.assetCode ||
    a.serialNumber !== b.serialNumber ||
    a.category !== b.category ||
    a.brand !== b.brand ||
    a.model !== b.model ||
    a.specification !== b.specification ||
    a.branchLocation !== b.branchLocation ||
    a.assignedTo !== b.assignedTo ||
    a.condition !== b.condition ||
    a.operationalStatus !== b.operationalStatus ||
    a.notes !== b.notes ||
    (a.photoUrl || 'N/A') !== (b.photoUrl || 'N/A')
  );
}

export function mergeConchuAndTopologyAssets(existingAssets: Asset[]): {
  assets: Asset[];
  addedCount: number;
  updatedCount: number;
  changed: boolean;
} {
  const next = existingAssets.map((item) => ({ ...item }));
  let addedCount = 0;
  let updatedCount = 0;

  const findIndexByAssetCode = (code: string): number => {
    const target = normalizeKey(code);
    if (!target || target === 'N/A') return -1;
    return next.findIndex((item) => normalizeKey(item.assetCode) === target);
  };

  // 1. Cross-reference and upsert Conchu (Cattaleya Building) assets by Asset Code
  for (const incoming of CONCHU_CATTALEYA_ASSETS) {
    let idx = findIndexByAssetCode(incoming.assetCode);
    if (idx === -1) {
      idx = next.findIndex((item) => item.id === incoming.id);
    }

    if (idx >= 0) {
      const existing = next[idx];
      const merged: Asset = {
        ...existing,
        equipmentName: incoming.equipmentName,
        assetCode: incoming.assetCode,
        serialNumber:
          incoming.serialNumber && incoming.serialNumber !== 'N/A'
            ? incoming.serialNumber
            : 'N/A',
        category: incoming.category,
        brand: incoming.brand,
        model: incoming.model,
        specification: incoming.specification,
        branchLocation: 'Conchu',
        assignedTo: incoming.assignedTo,
        condition: incoming.condition,
        operationalStatus: incoming.operationalStatus,
        notes: incoming.notes,
        photoUrl: isCustomUploadedPhoto(existing.photoUrl)
          ? existing.photoUrl
          : incoming.photoUrl,
      };
      if (hasFieldDiff(existing, merged)) {
        next[idx] = merged;
        updatedCount++;
      }
    } else {
      next.push({ ...incoming });
      addedCount++;
    }
  }

  // Remove legacy collapsed Cattaleya APGroup placeholder when expanding to 5 individual AP assets
  for (let i = next.length - 1; i >= 0; i -= 1) {
    if (
      next[i].id === 'net-cat-apgrp-01' ||
      normalizeKey(next[i].assetCode) === 'NET-CAT-APGRP-01'
    ) {
      next.splice(i, 1);
      updatedCount++;
    }
  }

  // 2. Cross-reference and upsert all 22 Network Topology devices
  for (const topo of NETWORK_TOPOLOGY_ASSETS) {
    const topoCodeKey = normalizeKey(topo.assetCode);
    const topoSerialKey = normalizeKey(topo.serialNumber);
    const topoNameKey = normalizeLabel(topo.equipmentName);
    const topoModelKey = normalizeLabel(topo.model);

    let idx = next.findIndex((item) => {
      if (topoCodeKey && normalizeKey(item.assetCode) === topoCodeKey) return true;
      if (item.id === topo.id) return true;
      if (
        topoSerialKey &&
        topoSerialKey !== 'N/A' &&
        (normalizeKey(item.serialNumber) === topoSerialKey ||
          normalizeKey(item.assetCode) === topoSerialKey)
      ) {
        return true;
      }
      if (
        topoNameKey &&
        topoModelKey &&
        normalizeLabel(item.equipmentName) === topoNameKey &&
        normalizeLabel(item.model) === topoModelKey
      ) {
        return true;
      }
      return false;
    });

    if (idx >= 0) {
      const existing = next[idx];
      const keepExistingCode =
        Boolean(existing.assetCode?.trim()) &&
        normalizeKey(existing.assetCode) !== topoCodeKey &&
        !normalizeKey(existing.assetCode).startsWith('NET-');

      const merged: Asset = {
        ...existing,
        equipmentName: topo.equipmentName,
        assetCode: keepExistingCode ? existing.assetCode : topo.assetCode,
        serialNumber:
          topo.serialNumber && topo.serialNumber !== 'N/A'
            ? topo.serialNumber
            : existing.serialNumber || 'N/A',
        category: topo.category,
        brand: topo.brand,
        model: topo.model,
        specification: topo.specification,
        branchLocation: topo.branchLocation,
        assignedTo: topo.assignedTo,
        condition: topo.condition,
        operationalStatus: topo.operationalStatus,
        notes: topo.notes,
        photoUrl: isCustomUploadedPhoto(existing.photoUrl)
          ? existing.photoUrl
          : topo.photoUrl,
      };
      if (hasFieldDiff(existing, merged)) {
        next[idx] = merged;
        updatedCount++;
      }
    } else {
      next.push({ ...topo });
      addedCount++;
    }
  }

  return {
    assets: next,
    addedCount,
    updatedCount,
    changed: addedCount > 0 || updatedCount > 0,
  };
}
