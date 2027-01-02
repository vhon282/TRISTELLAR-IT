export type AssetCategory =
  | 'Computer'
  | 'Laptop'
  | 'Server'
  | 'Printer'
  | 'Monitor & Display'
  | 'Networking'
  | 'Power & UPS'
  | 'Storage & Memory'
  | 'Security & CCTV'
  | 'Cables & Adapters'
  | 'Peripherals'
  | 'Tools'
  | 'Consumables';
export type BranchLocation = 'Conchu' | 'Main' | 'Bacoor' | 'Amaya' | 'Jack Building';
export type AssetCondition = 'GOOD' | 'FAIR' | 'POOR' | 'BAD';
export type OperationalStatus =
  | 'OPERATIONAL'
  | 'DEGRADED'
  | 'DOWN'
  | 'MAINTENANCE'
  | 'RETIRED';

export type Quarter = 'Q1' | 'Q2' | 'Q3' | 'Q4';
export type Technician = 'Mac' | 'Francis' | 'Vhon';
export type MaintenanceStatus = 'Done' | 'Pending';

export interface Asset {
  id: string;
  equipmentName: string;
  assetCode: string;
  serialNumber: string;
  category: AssetCategory;
  brand: string;
  model: string;
  specification: string;
  branchLocation: BranchLocation | string;
  assignedTo: string;
  condition: AssetCondition;
  operationalStatus: OperationalStatus;
  lastMaintenanceDate: string;
  notes: string;
  photoUrl?: string;
  custodyStatus?: CustodyStatus;
  checkedOutTo?: string;
  checkedOutDepartment?: string;
  checkedOutAt?: string;
  expectedReturnDate?: string;
  checkoutNotes?: string;
  checkoutSignature?: string;
  custodyHistory?: CustodyEvent[];
}

export type CustodyStatus = 'available' | 'checked_out';
export type CustodyAction = 'checkout' | 'checkin' | 'transfer';

export interface CustodyEvent {
  id: string;
  action: CustodyAction;
  assignedTo: string;
  department: string;
  expectedReturnDate?: string;
  notes?: string;
  signatureDataUrl?: string;
  operatorName: string;
  timestamp: string;
  bundleCode?: string;
  fromBranch?: string;
  toBranch?: string;
}

export type AuditItemStatus = 'pending' | 'found' | 'wrong_location' | 'missing';

export interface AuditRecord {
  assetId: string;
  assetCode: string;
  equipmentName: string;
  expectedBranch: string;
  observedBranch?: string;
  status: AuditItemStatus;
  notes?: string;
  checkedAt: string;
  checkedBy: string;
}

export interface AuditSession {
  id: string;
  name: string;
  branchScope: string;
  createdAt: string;
  completedAt?: string;
  operatorName: string;
  records: Record<string, AuditRecord>;
}

export interface SoftwareLicense {
  id: string;
  softwareName: string;
  vendor?: string;
  licenseKey: string;
  totalSeats: number;
  usedSeats: number;
  assignedUsers: string[];
  renewalDate: string;
  cost?: string;
  notes?: string;
  updatedAt: string;
}

export interface ConsumableItem {
  id: string;
  name: string;
  category: string;
  quantity: number;
  minThreshold: number;
  unit: string;
  branchLocation: string;
  notes?: string;
  updatedAt: string;
}

export type ChecklistSection =
  | 'GENERAL MAINTENANCE'
  | 'SECURITY MAINTENANCE'
  | 'HARDWARE MAINTENANCE'
  | 'SOFTWARE MAINTENANCE';

export interface MaintenanceChecklistItem {
  itemNo?: number;
  section?: ChecklistSection;
  label: string;
  note?: string;
  checked: boolean;
  remarks?: string;
}

export interface MaintenanceTask {
  id: string;
  assetId: string;
  assetCode: string;
  equipmentName: string;
  branchLocation: string;
  seqNumber?: string;
  formCode?: string;
  description?: string;
  incharge?: string;
  position?: string;
  department?: string;
  quarter: Quarter;
  year: number;
  technician: Technician;
  scheduledDate: string;
  endDate?: string;
  excludedDates?: string[];
  actualDate: string;
  status: MaintenanceStatus;
  checklistItems: MaintenanceChecklistItem[];
  remarks: string;
  resultCondition: AssetCondition;
  setAssetStatusTo: OperationalStatus;
}

export interface SparePartRequest {
  id: string;
  item: string;
  type: string;
  description: string;
  requestQuantity: number;
  stockLeft: number;
  isUrgent: boolean;
  fromJack: boolean;
  notes?: string;
}

export type DisposalStatus = 'For Disposal' | 'Defective' | 'Keep' | 'Disposed';

export interface DisposalKeepItem {
  id: string;
  model: string;
  brand: string;
  status: DisposalStatus;
  fromBranch: string;
  assetTag: string;
  turnoverDate: string;
  department: string;
  equipmentType: string;
  endBranch: string;
  assortedItem: string;
  qty: number;
  area: string;
  isUnrepairable?: boolean;
  defectiveSince?: string;
  trashedAt?: string;
  trashReason?: string;
  autoTrashed?: boolean;
}

export interface AnyDeskEntry {
  id: string;
  anydeskId: string;
  serverOrPcName: string;
  branchDescription: string;
  categoryStatus: string;
  isFavorite: boolean;
}

export interface CctvEntry {
  id: string;
  branch: string;
  cameraNo: string;
  ipAddress: string;
  locationArea: string;
  statusNotes: string;
}

export type RadioDepartment =
  | 'PRES'
  | 'COO'
  | 'EXE'
  | 'Dispatch OM'
  | 'Procurement'
  | 'Sales'
  | 'Marketing'
  | 'IT'
  | 'Warehouse'
  | 'Mechanic';

export interface RadioEntry {
  id: string;
  personnelOrUnit: string;
  departmentRole: RadioDepartment | string;
  callsign: string;
  channelNo: string;
  notes: string;
}

export interface WifiAuthorizedDevice {
  id: string;
  employeeName: string;
  allowedQty: number;
  deviceBreakdown: string;
  department?: string;
}

export type VoucherDeviceType =
  | 'Company Laptop'
  | 'Company Phone'
  | 'Personal Phone'
  | 'Tablet'
  | 'Guest Device';
export type VoucherStatus = 'Used' | 'Available' | 'Expired';

export interface WifiVoucher {
  id: string;
  date: string;
  voucherCode: string;
  employeeName: string;
  employeeNumber: string;
  deviceType: VoucherDeviceType;
  status: VoucherStatus;
  userGroup?: string;
  portalStatus?: string;
  period?: string;
  alias?: string;
  branchLocation?: string;
  department?: string;
  phoneNumber?: string;
  submittedAt?: string;
  createdAt?: string;
  activatedAt?: string;
  expiredAt?: string;
  devices?: string;
  macBinding?: string;
  trafficUsed?: string;
}

export interface WifiVoucherSubmission {
  id: string;
  voucherCode: string;
  fullName: string;
  employeeNumber: string;
  userGroup: 'Employee' | 'GUEST';
  department: string;
  branchLocation: string;
  deviceType: VoucherDeviceType;
  alias: string;
  phoneNumber: string;
  macAddress?: string;
  submittedAt: string;
}

export type ChatChannel =
  | 'general-it'
  | 'branch-support'
  | 'maintenance-ops'
  | 'parts-procurement';

export interface TeamChatMessage {
  id: string;
  channel: ChatChannel;
  sender: string;
  senderRole?: string;
  content: string;
  assetCode?: string;
  branchLocation?: string;
  createdAt: string;
}

export type NoteCategory =
  | 'Handover'
  | 'Runbook'
  | 'Incident'
  | 'Maintenance'
  | 'Config';

export interface ItNote {
  id: string;
  title: string;
  content: string;
  category: NoteCategory;
  branchLocation: string;
  assetCode?: string;
  author: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarActivity {
  id: string;
  title: string;
  branchLocation: string;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  excludedDates?: string[];
  assignedTo: string;
  notes?: string;
  createdAt: string;
  createdBy?: string;
}

export interface OnlinePresenceUser {
  clientId: string;
  userName: string;
  role: string;
}

export interface HelpdeskMonthRow {
  month: string;
  doneResolved: number;
  pending: number;
  onGoing: number;
}

export interface HelpdeskPersonnelCount {
  id: string;
  name: string;
  count: number;
}

export interface HelpdeskYearReport {
  year: number;
  months: HelpdeskMonthRow[];
  personnels: HelpdeskPersonnelCount[];
}

export type HelpdeskTicketStatus = 'PENDING' | 'ON-GOING' | 'DONE / RESOLVED';

export interface HelpdeskTicket {
  id: string;
  ticketNo: number;
  date: string;
  branchLocation: string;
  department: string;
  description: string;
  notedBy: string;
  dateStart: string;
  dateFinish: string;
  attendedBy: string;
  detailsOfNarration: string;
  solution: string;
  classification: string;
  category: string;
  natureOfWork: string;
  remarks: string;
  status: HelpdeskTicketStatus;
  cost: string;
}

export type GoogleSheetTargetModule =
  | 'helpdesk'
  | 'maintenance'
  | 'assets'
  | 'comms'
  | 'dashboard';

export interface GoogleSheetLink {
  id: string;
  label: string;
  url: string;
  moduleTarget: GoogleSheetTargetModule;
  description?: string;
  isDefault?: boolean;
  autoSyncEnabled?: boolean;
  csvUrl?: string;
  lastSyncedAt?: string;
  lastSyncSummary?: string;
}

export type BundleAccessoryCategory =
  | 'Keyboard'
  | 'Mouse'
  | 'Monitor'
  | 'UPS'
  | 'Audio / Webcam'
  | 'Cable / Adapter'
  | 'Other';

export interface BundleRegistryItem {
  assetId: string;
  assetCode: string;
  equipmentName: string;
  category: AssetCategory;
  serialNumber: string;
  brandModel: string;
}

export interface BundleAccessoryItem {
  id: string;
  name: string;
  category: BundleAccessoryCategory | string;
  quantity: number;
  brandModel?: string;
  serialNumber?: string;
}

export interface AssetBundle {
  id: string;
  bundleCode: string;
  bundleName: string;
  assigneeName: string;
  department?: string;
  branchLocation: string;
  issuedDate: string;
  registryAssets: BundleRegistryItem[];
  accessories: BundleAccessoryItem[];
  notes?: string;
  updatedAt: string;
  custodyStatus?: CustodyStatus;
  checkedOutAt?: string;
  expectedReturnDate?: string;
  checkoutNotes?: string;
  checkoutSignature?: string;
  custodyHistory?: CustodyEvent[];
}

export interface CmmsDatabase {
  version: number;
  updatedAt: string;
  assets: Asset[];
  maintenanceTasks: MaintenanceTask[];
  spareParts: SparePartRequest[];
  disposalItems: DisposalKeepItem[];
  anydeskEntries: AnyDeskEntry[];
  cctvEntries: CctvEntry[];
  radioEntries: RadioEntry[];
  wifiAuthorizedDevices: WifiAuthorizedDevice[];
  wifiVouchers: WifiVoucher[];
  helpdeskReports: HelpdeskYearReport[];
  helpdeskTickets: HelpdeskTicket[];
  googleSheetLinks: GoogleSheetLink[];
  assetBundles: AssetBundle[];
  itNotes?: ItNote[];
  calendarActivities?: CalendarActivity[];
  softwareLicenses?: SoftwareLicense[];
  consumables?: ConsumableItem[];
  auditSessions?: AuditSession[];
}

export type ActiveModule =
  | 'dashboard'
  | 'ai-office'
  | 'assets'
  | 'maintenance'
  | 'parts'
  | 'licenses'
  | 'comms'
  | 'team'
  | 'helpdesk'
  | 'calendar';

export interface GlobalSearchResult {
  id: string;
  module: ActiveModule;
  subTab?: string;
  title: string;
  subtitle: string;
  code?: string;
}

export type MaintenanceResetMode = 'rollover' | 'reset-pending' | 'clear';

export interface MaintenanceResetPayload {
  mode: MaintenanceResetMode;
  sourceYear: 'ALL' | 'FROM_ASSETS' | number;
  targetYear: number;
  keepHistory: boolean;
  resetAssetLastPmDate: boolean;
}

export type DeltaSeverity = 'critical' | 'warning' | 'info';
export type DeltaStatus = 'unacknowledged' | 'acknowledged' | 'resolved';

export interface CmmsDelta {
  id: string;
  sourceKey: string;
  sourceTable: string;
  sourceId: string;
  category: string;
  severity: DeltaSeverity;
  title: string;
  summary: string;
  status: DeltaStatus;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  payload?: Record<string, unknown>;
  detectedAt: string;
  updatedAt: string;
}

export interface MonitorSyncResponse {
  synced: boolean;
  skippedGemini: boolean;
  deltasFound: number;
  upserted: number;
  previousWatermark: string;
  lastCheckedAt: string;
  message?: string;
}

export interface MonitorState {
  id: string;
  lastCheckedAt: string;
  lastSyncStatus: string;
  lastDeltaCount: number;
  lastError?: string;
  updatedAt: string;
}

export type StationLiveStatus = 'Idle' | 'New Deltas' | 'Needs Triage';

export interface MonitorStationSnapshot {
  id: string;
  name: string;
  role: string;
  sourceTables: string[];
  status: StationLiveStatus;
  unacknowledgedCount: number;
  criticalOrWarningCount: number;
  resolvedCount: number;
  totalCount: number;
  latestDelta: CmmsDelta | null;
  lastActivityAt: string | null;
}

export type AgentChatId =
  | 'all'
  | 'assets-fleet'
  | 'preventive-maint'
  | 'helpdesk-triage'
  | 'parts-disposal'
  | 'wifi-portal'
  | 'comms-handover';

export type AgentChatRole = 'user' | 'model';

export interface AgentExecutedAction {
  tool: string;
  summary: string;
  affectedCount: number;
  items?: string[];
}

export type AgentErrorCategory =
  | 'auth'
  | 'routing'
  | 'transient_model'
  | 'quota'
  | 'tool_execution'
  | 'data_integrity'
  | 'configuration'
  | 'unknown';

export interface AgentSelfRepairReport {
  repaired: boolean;
  errorCategory: AgentErrorCategory;
  originalError: string;
  diagnosis: string;
  fixApplied: string;
  checksRun: string[];
}

export interface AgentChatTiming {
  totalMs: number;
  serverTotalMs?: number;
  authMs?: number;
  contextMs?: number;
  llmMs?: number;
  steps?: number;
  modelUsed?: string;
  transport?: 'express' | 'edge';
}

export interface AgentChatAttachment {
  id: string;
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  dataBase64: string;
  previewUrl?: string;
  sizeBytes?: number;
}

export interface AgentChatMessage {
  id: string;
  role: AgentChatRole;
  text: string;
  timestamp: string;
  agentId: AgentChatId;
  error?: boolean;
  actions?: AgentExecutedAction[];
  selfRepair?: AgentSelfRepairReport;
  timing?: AgentChatTiming;
  attachments?: AgentChatAttachment[];
}

export interface AgentChatResponse {
  ok: boolean;
  agentId: AgentChatId;
  agentName: string;
  reply: string;
  answeredAt: string;
  actions?: AgentExecutedAction[];
  authorized?: boolean;
  selfRepair?: AgentSelfRepairReport;
  timing?: AgentChatTiming;
}
