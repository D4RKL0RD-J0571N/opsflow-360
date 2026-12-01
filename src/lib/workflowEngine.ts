import {
  AgingBucketMetric,
  ContainerRecord,
  DashboardAnalytics,
  DashboardMetrics,
  EstadoMaestro,
  EstadoMaestroBucket,
  FIELD_LABELS,
  HygieneIssue,
  RadarEstado,
  SaludoOption,
  SapDocCoverageItem,
  StageBottleneckInfo,
  StageFunnelMetric,
  WeeklyThroughputPoint,
} from '../types/operations';

const FORBIDDEN_SUMMARY_WORDS = [
  'FALTANTE',
  'SOBRANTE',
  'DAÑADO',
  'TOTAL',
  'BULTO',
  'VALOR',
  'NCR',
  'RESUMEN',
];

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getFechaCreacion(
  c: Pick<ContainerRecord, 'fechaCreacion' | 'fechaAct'>
): string {
  if (c.fechaCreacion && /^\d{4}-\d{2}-\d{2}$/.test(c.fechaCreacion.trim())) {
    return c.fechaCreacion.trim();
  }
  return c.fechaAct || getTodayIso();
}

export function extractDateOnly(raw: string): string {
  const trimmed = (raw || '').trim();
  const match = trimmed.match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : trimmed;
}

export function getDefaultSaludo(): SaludoOption {
  const hour = new Date().getHours();
  return hour < 12 ? 'Buenos días' : 'Buenas tardes';
}

/**
 * ReconcileAI Import ID hardening: normalizes container ID to IMP-XXX
 * and rejects summary words accidentally pasted from spreadsheets.
 */
export function normalizeContainerId(raw: string): {
  normalized: string;
  error?: string;
} {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '-');
  if (!cleaned) {
    return { normalized: '', error: 'Ingresa un código de contenedor (ej. IMP-245).' };
  }
  if (FORBIDDEN_SUMMARY_WORDS.some((w) => cleaned.includes(w))) {
    return {
      normalized: cleaned,
      error: 'El identificador no puede ser una etiqueta de resumen (Faltante, Total, NCR, etc.).',
    };
  }
  const normalized = cleaned.startsWith('IMP-')
    ? cleaned
    : /^\d/.test(cleaned)
      ? `IMP-${cleaned}`
      : cleaned;
  return { normalized };
}

/**
 * ReconcileAI Validador SAP: cleans pasted SAP numbers, preserves 18-digit HUs,
 * avoids scientific notation, normalizes slash-separated PO lists.
 */
export function sanitizeSapField(raw: string, allowSlashList = false): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return '-';
  if (allowSlashList) {
    const tokens = trimmed
      .split(/[\s,;|/\n\t]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    return tokens.length > 0 ? Array.from(new Set(tokens)).join(' / ') : '-';
  }
  return trimmed.replace(/[\r\n\t]+/g, ' ').trim();
}

/**
 * Extracts one or more SAP Purchase Order numbers (43...) from pasted tables,
 * emails, ME80FN columns, or delimiter-separated strings without requiring '/'.
 */
export function extractPoTokens(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return [];

  // 1. Prefer strict SAP 43... pattern detection anywhere in pasted text/table
  const sap43Matches = trimmed.match(/\b43\d{7,9}\b/g);
  if (sap43Matches && sap43Matches.length > 0) {
    return Array.from(new Set(sap43Matches));
  }

  // 2. Fallback: split by any whitespace, newline, comma, semicolon, slash, or pipe
  const parts = trimmed
    .split(/[\s,;|/\n\r\t]+/)
    .map((p) => p.replace(/[^a-zA-Z0-9-]/g, '').trim())
    .filter((p) => p && p !== '-');

  return Array.from(new Set(parts));
}

export function extractPedido41Tokens(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return [];

  // 1. Prefer strict SAP 41... pattern detection anywhere in pasted text/table
  const sap41Matches = trimmed.match(/\b41\d{7,9}\b/g);
  if (sap41Matches && sap41Matches.length > 0) {
    return Array.from(new Set(sap41Matches));
  }

  // 2. Fallback: split by any whitespace, newline, comma, semicolon, slash, or pipe
  const parts = trimmed
    .split(/[\s,;|/\n\r\t]+/)
    .map((p) => p.replace(/[^a-zA-Z0-9-]/g, '').trim())
    .filter((p) => p && p !== '-');

  return Array.from(new Set(parts));
}

export function extractVl31nTokens(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return [];

  // 1. Prefer strict SAP 18... inbound delivery pattern detection anywhere in pasted text/table
  const sap18Matches = trimmed.match(/\b18\d{7,9}\b/g);
  if (sap18Matches && sap18Matches.length > 0) {
    return Array.from(new Set(sap18Matches));
  }

  // 2. Fallback: split by any whitespace, newline, comma, semicolon, slash, or pipe
  const parts = trimmed
    .split(/[\s,;|/\n\r\t]+/)
    .map((p) => p.replace(/[^a-zA-Z0-9-]/g, '').trim())
    .filter((p) => p && p !== '-');

  return Array.from(new Set(parts));
}

export function extractEwmTokens(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return [];

  // 1. Prefer labeled EWM/Tarea tokens if explicitly present
  const labeledMatches: string[] = [];
  const labeledRegex =
    /(?:EWM|TAREA(?:\s+ALM\.?)?|DOC\.?\s*ENT(?:REGA)?)\s*[:#-]?\s*(\d{4,8})\b/gi;
  let m: RegExpExecArray | null;
  while ((m = labeledRegex.exec(trimmed)) !== null) {
    if (m[1]) labeledMatches.push(m[1]);
  }
  if (labeledMatches.length > 0) {
    return Array.from(new Set(labeledMatches));
  }

  // 2. Split by whitespace, newline, comma, semicolon, slash, or pipe and clean digits/alphanumeric
  const parts = trimmed
    .split(/[\s,;|/\n\r\t]+/)
    .map((p) => p.replace(/[^a-zA-Z0-9-]/g, '').trim())
    .filter((p) => p && p !== '-');

  return Array.from(new Set(parts));
}

export function extractHuTokens(raw: string): {
  tokens: string[];
  scientificWarning: boolean;
} {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') {
    return { tokens: [], scientificWarning: false };
  }
  const scientificWarning = /[eE][+-]?\d+/.test(trimmed);

  // Prefer strict 18-digit HU matches anywhere in pasted text
  const exact18 = trimmed.match(/\b\d{18}\b/g);
  if (exact18 && exact18.length > 0) {
    return { tokens: Array.from(new Set(exact18)), scientificWarning };
  }

  const parts = trimmed
    .split(/[\s,;|/\n\r\t]+/)
    .map((p) => p.trim())
    .filter((p) => p && p !== '-');

  return { tokens: Array.from(new Set(parts)), scientificWarning };
}

export interface SapDeliveryLink {
  vl31n: string;
  ewm: string;
  hu: string;
  pedido41?: string;
}

/**
 * Normalizes a slash-separated SAP list while preserving positional '-' placeholders
 * used to keep 1-to-1-to-1 alignment between VL31N (18...), Doc EWM (41740...), and HU/UM (18 digits).
 */
export function sanitizePairedSapList(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === '-') return '-';
  const parts = trimmed
    .split('/')
    .map((p) => p.replace(/[\r\n\t]+/g, ' ').trim())
    .map((p) => (p === '' || p === '-' ? '-' : p));
  const hasRealValue = parts.some((p) => p !== '-');
  if (!hasRealValue) return '-';
  if (parts.length === 1) return parts[0];
  return parts.join(' / ');
}

/**
 * Parses aligned VL31N (18...), Doc. EWM (41740...), and HU/UM (18 digits) slash-separated fields
 * into linked 1-to-1-to-1 rows, optionally associating each row with the corresponding Pedido 41...
 */
export function parseSapDeliveryLinks(
  entregaVl31n?: string,
  docEntregaEwm?: string,
  hu?: string,
  pedidoNac?: string
): SapDeliveryLink[] {
  const splitAligned = (raw?: string): string[] => {
    const t = (raw || '').trim();
    if (!t || t === '-') return [];
    const tokens = t.split('/').map((s) => {
      const clean = s.trim();
      return clean === '-' ? '' : clean;
    });
    return tokens.some(Boolean) ? tokens : [];
  };

  const vlList = splitAligned(entregaVl31n);
  const ewmList = splitAligned(docEntregaEwm);
  const huList = splitAligned(hu);
  const p41List =
    pedidoNac && pedidoNac !== '-'
      ? pedidoNac
          .split('/')
          .map((s) => s.trim())
          .filter((s) => s && s !== '-')
      : [];

  const count = Math.max(vlList.length, ewmList.length, huList.length);
  const links: SapDeliveryLink[] = [];
  for (let i = 0; i < count; i++) {
    const vl31n = vlList[i] || '';
    const ewm = ewmList[i] || '';
    const huVal = huList[i] || '';
    if (!vl31n && !ewm && !huVal) continue;
    links.push({
      vl31n,
      ewm,
      hu: huVal,
      pedido41: p41List[i],
    });
  }
  return links;
}

/**
 * Serializes linked VL31N (18...) <-> Doc. EWM <-> HU/UM rows back into aligned slash-separated
 * strings compatible with Google Sheets (Cols F, G & H) and Excel exports.
 */
export function serializeSapDeliveryLinks(
  links: Array<{ vl31n: string; ewm: string; hu: string }>
): { entregaVl31n: string; docEntregaEwm: string; hu: string } {
  const cleaned = links
    .map((row) => ({
      vl31n: (row.vl31n || '').trim() === '-' ? '' : (row.vl31n || '').trim(),
      ewm: (row.ewm || '').trim() === '-' ? '' : (row.ewm || '').trim(),
      hu: (row.hu || '').trim() === '-' ? '' : (row.hu || '').trim(),
    }))
    .filter((row) => row.vl31n || row.ewm || row.hu);

  if (cleaned.length === 0) {
    return { entregaVl31n: '-', docEntregaEwm: '-', hu: '-' };
  }
  if (cleaned.length === 1) {
    return {
      entregaVl31n: cleaned[0].vl31n || '-',
      docEntregaEwm: cleaned[0].ewm || '-',
      hu: cleaned[0].hu || '-',
    };
  }

  const hasAnyVl = cleaned.some((r) => Boolean(r.vl31n));
  const hasAnyEwm = cleaned.some((r) => Boolean(r.ewm));
  const hasAnyHu = cleaned.some((r) => Boolean(r.hu));
  return {
    entregaVl31n: hasAnyVl ? cleaned.map((r) => r.vl31n || '-').join(' / ') : '-',
    docEntregaEwm: hasAnyEwm ? cleaned.map((r) => r.ewm || '-').join(' / ') : '-',
    hu: hasAnyHu ? cleaned.map((r) => r.hu || '-').join(' / ') : '-',
  };
}

/**
 * Merges newly pasted/detected VL31N, EWM, and HU tokens into existing linked rows
 * without duplicating codes already present.
 */
export function mergeDetectedDeliveries(
  prevVl31n: string | undefined,
  prevEwm: string | undefined,
  prevHu: string | undefined,
  detectedVls: string[],
  detectedEwms: string[],
  detectedHus: string[]
): { entregaVl31n: string; docEntregaEwm: string; hu: string } {
  const rows = parseSapDeliveryLinks(prevVl31n, prevEwm, prevHu).map((r) => ({
    vl31n: r.vl31n,
    ewm: r.ewm,
    hu: r.hu,
  }));

  const existingVls = new Set(rows.map((r) => r.vl31n).filter(Boolean));
  const existingEwms = new Set(rows.map((r) => r.ewm).filter(Boolean));
  const existingHus = new Set(rows.map((r) => r.hu).filter(Boolean));

  const newVls = detectedVls.filter((v) => v && !existingVls.has(v));
  const newEwms = detectedEwms.filter((e) => e && !existingEwms.has(e));
  const newHus = detectedHus.filter((h) => h && !existingHus.has(h));

  // First fill any open slots in existing rows before appending new paired rows
  let vlIdx = 0;
  let ewmIdx = 0;
  let huIdx = 0;
  for (const row of rows) {
    if (!row.vl31n && vlIdx < newVls.length) {
      row.vl31n = newVls[vlIdx++];
    }
    if (!row.ewm && ewmIdx < newEwms.length) {
      row.ewm = newEwms[ewmIdx++];
    }
    if (!row.hu && huIdx < newHus.length) {
      row.hu = newHus[huIdx++];
    }
  }

  const remaining = Math.max(
    newVls.length - vlIdx,
    newEwms.length - ewmIdx,
    newHus.length - huIdx
  );
  for (let i = 0; i < remaining; i++) {
    rows.push({
      vl31n: newVls[vlIdx + i] || '',
      ewm: newEwms[ewmIdx + i] || '',
      hu: newHus[huIdx + i] || '',
    });
  }

  return serializeSapDeliveryLinks(rows);
}

export function formatPoList(poList: string[]): string {
  const clean = Array.from(
    new Set(poList.map((p) => p.trim()).filter((p) => p && p !== '-'))
  );
  return clean.length > 0 ? clean.join(' / ') : '-';
}

export type SmartSapFieldKind = 'pedido41' | 'vl31n' | 'ewm' | 'hu';

/**
 * Extracts and cleans a single SAP document token from pasted text, Excel cells,
 * emails, or SAP status messages.
 */
export function extractSapSingleToken(
  raw: string,
  kind: SmartSapFieldKind
): { value: string; warning?: string; extracted: boolean } {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return { value: '', extracted: false };

  if (kind === 'hu') {
    if (/[eE][+-]?\d+/.test(trimmed)) {
      return {
        value: trimmed,
        warning:
          'Detectada notación científica de Excel (E+17). Copia el HU directo desde SAP EWM (18 dígitos).',
        extracted: false,
      };
    }
    const exact18 = trimmed.match(/\b\d{18}\b/);
    if (exact18) return { value: exact18[0], extracted: exact18[0] !== trimmed };
    const digits = trimmed.replace(/\D/g, '');
    return {
      value: digits || trimmed,
      extracted: Boolean(digits && digits !== trimmed),
    };
  }

  if (kind === 'pedido41') {
    const match41 = trimmed.match(/\b41\d{7,9}\b/);
    if (match41) return { value: match41[0], extracted: match41[0] !== trimmed };
    const digits = trimmed.replace(/\D/g, '');
    return { value: digits || trimmed, extracted: Boolean(digits && digits !== trimmed) };
  }

  if (kind === 'vl31n') {
    const match18 = trimmed.match(/\b18\d{7,9}\b/);
    if (match18) return { value: match18[0], extracted: match18[0] !== trimmed };
    const digits = trimmed.replace(/\D/g, '');
    return { value: digits || trimmed, extracted: Boolean(digits && digits !== trimmed) };
  }

  // ewm (Tarea Almacén / Doc. Entrega EWM: typically 4–7 digits, e.g. 41650)
  const labeledEwm = trimmed.match(/(?:EWM|TAREA|DOC\.?\s*ENT(?:REGA)?)\s*[:#-]?\s*(\d{4,8})/i);
  if (labeledEwm) return { value: labeledEwm[1], extracted: true };
  const digits = trimmed.replace(/\D/g, '');
  return { value: digits || trimmed, extracted: Boolean(digits && digits !== trimmed) };
}

/**
 * Extracts one or more related container codes (e.g. IMP-201-2, 201-3) from pasted text.
 */
export function extractRelatedContainerCodes(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return [];
  const parts = trimmed
    .split(/[\s,;|/\n\r\t]+/)
    .map((p) => p.trim())
    .filter((p) => p && p !== '-');
  const out: string[] = [];
  for (const part of parts) {
    const { normalized, error } = normalizeContainerId(part);
    if (!error && normalized && !out.includes(normalized)) {
      out.push(normalized);
    }
  }
  return out;
}

/**
 * Multi-field smart extractor: given a pasted SAP/Excel/Teams/WhatsApp text block,
 * simultaneously detects POs (43...), Pedido Nac. (41...), VL31N (18...), EWM task, and 18-digit HU.
 */
export function extractAllSapFieldsFromText(raw: string): {
  pos: string[];
  pedidos41: string[];
  pedidoNac?: string;
  entregasVl31n: string[];
  entregaVl31n?: string;
  docsEwm: string[];
  docEntregaEwm?: string;
  hus: string[];
  hu?: string;
  detectedCount: number;
} {
  const text = raw.trim();
  if (!text) {
    return {
      pos: [],
      pedidos41: [],
      entregasVl31n: [],
      docsEwm: [],
      hus: [],
      detectedCount: 0,
    };
  }

  const pos = Array.from(new Set(text.match(/\b43\d{7,9}\b/g) || []));
  const pedidos41 = Array.from(new Set(text.match(/\b41\d{7,9}\b/g) || []));
  const pedidoNac = pedidos41.length > 0 ? formatPoList(pedidos41) : undefined;
  const entregasVl31n = Array.from(new Set(text.match(/\b18\d{7,9}\b/g) || []));
  const entregaVl31n =
    entregasVl31n.length > 0 ? formatPoList(entregasVl31n) : undefined;
  const hus = Array.from(new Set(text.match(/\b\d{18}\b/g) || []));
  const hu = hus.length > 0 ? formatPoList(hus) : undefined;

  // EWM task(s): prefer explicit labels, else standalone 5-digit numbers not part of other matched codes
  const labeledEwm: string[] = [];
  const ewmLabelRegex =
    /(?:EWM|TAREA(?:\s+ALM\.?)?|DOC\.?\s*EWM)\s*[:#-]?\s*(\d{4,7})\b/gi;
  let ewmMatch: RegExpExecArray | null;
  while ((ewmMatch = ewmLabelRegex.exec(text)) !== null) {
    if (ewmMatch[1]) labeledEwm.push(ewmMatch[1]);
  }
  const docsEwm =
    labeledEwm.length > 0
      ? Array.from(new Set(labeledEwm))
      : Array.from(new Set(text.match(/\b[1-9]\d{4}\b/g) || []));
  const docEntregaEwm = docsEwm.length > 0 ? formatPoList(docsEwm) : undefined;

  let detectedCount = 0;
  if (pos.length > 0) detectedCount++;
  if (pedidos41.length > 0) detectedCount++;
  if (entregasVl31n.length > 0) detectedCount++;
  if (docsEwm.length > 0) detectedCount++;
  if (hus.length > 0) detectedCount++;

  return {
    pos,
    pedidos41,
    pedidoNac,
    entregasVl31n,
    entregaVl31n,
    docsEwm,
    docEntregaEwm,
    hus,
    hu,
    detectedCount,
  };
}

/**
 * Exact formula replica of Column O (Estado Maestro Actual) in the master workbook.
 */
export function computeEstadoMaestro(
  c: Pick<
    ContainerRecord,
    's2IngresoSap' | 's4ControlCalidad' | 's5CierreRecepcion' | 's6CierreDespacho'
  >
): EstadoMaestro {
  if (c.s6CierreDespacho === 'Cierre Despacho Listo') {
    return '7. Cierre Total (Recep + Desp)';
  }
  if (c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)') {
    return '6. Recepción Cerrada (Listo Recep.)';
  }
  if (c.s5CierreRecepcion === 'Discrepancia / NCR (40...)') {
    return '6. Recepción Cerrada con NCR';
  }
  if (c.s5CierreRecepcion === 'Parcial / Pendiente Parte B') {
    return '6. Recepción Parcial (Pend. Parte B)';
  }
  if (c.s4ControlCalidad.toLowerCase().includes('revisión')) {
    return '5. En Auditoría Control Calidad';
  }
  if (c.s5CierreRecepcion === 'Pausa sin Control Calidad') {
    return '4. Pausa sin CC (Montado a Ciegas)';
  }
  if (c.s2IngresoSap === 'Listo y Notificado') {
    return '3. Ingresado SAP (Espera Cierre)';
  }
  if (c.s2IngresoSap === 'Pendiente Ingreso SAP') {
    return '2. Doc SAP Listo (Pend. Ingreso)';
  }
  return '1. En Cola Conteo a Ciegas';
}

/**
 * Exact formula replica of Column R (Notificación Automática SAP).
 */
export function computeSapNotification(
  c: Pick<ContainerRecord, 'contenedor' | 'entregaVl31n' | 'saludo'>
): string {
  const vl = (c.entregaVl31n || '').trim();
  if (!vl || vl === '-') return '-';
  const greeting = c.saludo && c.saludo !== '-' ? c.saludo : getDefaultSaludo();
  const code = c.contenedor.replace(/^IMP-/i, '');
  return `${greeting}, Se informa que el ingreso a nivel de sistema del Contenedor ${code}, quedo listo.`;
}

/**
 * Days elapsed since Fecha Act. (clamped at 0 for future dates).
 */
export function computeAgingDays(fechaAct: string, referenceIso?: string): number {
  if (!fechaAct) return 0;
  const refStr = referenceIso || getTodayIso();
  const start = new Date(`${fechaAct}T00:00:00`);
  const end = new Date(`${refStr}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  const diffMs = end.getTime() - start.getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

export function isPausedWithoutCc(c: ContainerRecord): boolean {
  return (
    c.s5CierreRecepcion === 'Pausa sin Control Calidad' ||
    (c.s4ControlCalidad === 'Sin CC (Espera Muelle)' &&
      c.s5CierreRecepcion !== 'Cuadrado (0 Diferencias)')
  );
}

export function getRadarEstado(c: ContainerRecord): RadarEstado {
  return c.radarEstado || 'Sin Saldos (Completo)';
}

export function isUnshippedShortage(c: ContainerRecord): boolean {
  return getRadarEstado(c) === 'Faltante No Entregado (NCR / Reclamo)';
}

export function isBalanceSettled(estado: RadarEstado): boolean {
  return (
    estado === 'Sin Saldos (Completo)' ||
    estado === 'Conciliado 0 Dif (Radar)' ||
    estado === 'NCR / Nota de Crédito Aplicada'
  );
}

export function hasPendingRadarBalance(c: ContainerRecord): boolean {
  const estado = getRadarEstado(c);
  if (
    estado === 'Con Saldo Pendiente (Radar)' ||
    estado === 'Pendiente Arribo Parte B' ||
    estado === 'En Muelle / Descarga Parte B' ||
    estado === 'Faltante No Entregado (NCR / Reclamo)'
  ) {
    return true;
  }
  if (isBalanceSettled(estado)) return false;
  return (c.radarUnidadesPendientes ?? 0) > 0;
}

export function isRadarEtaOverdue(
  c: ContainerRecord,
  referenceIso?: string
): boolean {
  if (!hasPendingRadarBalance(c)) return false;
  if (isUnshippedShortage(c)) return false;
  if (!c.radarEta || !/^\d{4}-\d{2}-\d{2}$/.test(c.radarEta)) return false;
  const today = referenceIso || getTodayIso();
  return c.radarEta < today;
}

export function isSplitContainerCode(code: string): boolean {
  return /-[1-9]$/.test(code.trim().toUpperCase());
}

export function isDoubleContainerCode(code: string): boolean {
  return /-\d{2,4}$/.test(code.trim().toUpperCase());
}

export function parseRadarNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : null;
  }
  const str = String(raw).trim();
  if (!str || str === '-') return null;
  // Remove currency/unit suffixes, normalize thousand separators (1,250 or 1.250)
  const cleaned = str.replace(/[^\d.,-]/g, '');
  if (!cleaned) return null;
  let normalized = cleaned;
  if (/^\d{1,3}([.,]\d{3})+$/.test(cleaned)) {
    normalized = cleaned.replace(/[.,]/g, '');
  } else {
    normalized = cleaned.replace(/,/g, '.');
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : null;
}

export function computeFieldDiff(
  before: ContainerRecord,
  after: Partial<ContainerRecord>
): Array<{ field: string; label: string; from: string; to: string }> {
  const trackedKeys: Array<keyof ContainerRecord> = [
    'contenedor',
    'fechaCreacion',
    'fechaAct',
    'po',
    'pedidoNac',
    'entregaVl31n',
    'docEntregaEwm',
    'hu',
    's1Aduana',
    's2IngresoSap',
    's3MontajeCiegas',
    's4ControlCalidad',
    's5CierreRecepcion',
    's6CierreDespacho',
    'observaciones',
    'saludo',
    'notas',
    'radarEstado',
    'radarUnidadesTotal',
    'radarUnidadesRecibidas',
    'radarUnidadesPendientes',
    'radarBultosPendientes',
    'radarEta',
    'radarRelacionados',
    'radarReferencia',
  ];
  const diffs: Array<{ field: string; label: string; from: string; to: string }> = [];
  for (const key of trackedKeys) {
    if (key in after && after[key] !== undefined) {
      const prev = String(before[key] ?? '');
      const next = String(after[key] ?? '');
      if (prev !== next) {
        diffs.push({
          field: key,
          label: FIELD_LABELS[key] || key,
          from: prev || '—',
          to: next || '—',
        });
      }
    }
  }
  return diffs;
}

export function getSuggestedQuickAction(c: ContainerRecord): {
  label: string;
  milestone:
    | 'ingreso_sap'
    | 'montaje_ciegas'
    | 'control_calidad'
    | 'cierre_recepcion'
    | 'despacho_tiendas'
    | 'radar_saldo';
  tone: 'blue' | 'amber' | 'emerald' | 'slate';
} | null {
  if (c.s6CierreDespacho === 'Cierre Despacho Listo') {
    return null;
  }
  if (
    c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)' ||
    c.s5CierreRecepcion === 'Discrepancia / NCR (40...)'
  ) {
    return {
      label:
        c.s6CierreDespacho === 'Bloqueado por Recepción'
          ? 'Liberar Mov 641'
          : 'Cerrar Despacho',
      milestone: 'despacho_tiendas',
      tone: c.s5CierreRecepcion === 'Discrepancia / NCR (40...)' ? 'amber' : 'emerald',
    };
  }
  if (c.s5CierreRecepcion === 'Parcial / Pendiente Parte B') {
    return {
      label: 'Actualizar Parte B',
      milestone: 'radar_saldo',
      tone: 'amber',
    };
  }
  if (c.s4ControlCalidad === 'Sin CC (Espera Muelle)') {
    if (c.s2IngresoSap !== 'Listo y Notificado') {
      return {
        label: 'Registrar SAP',
        milestone: 'ingreso_sap',
        tone: 'blue',
      };
    }
    if (c.s3MontajeCiegas === 'Pendiente' || c.s3MontajeCiegas === 'En Cola A Ciegas') {
      return {
        label: 'Montar a Ciegas',
        milestone: 'montaje_ciegas',
        tone: 'slate',
      };
    }
    return {
      label: 'Registrar CC',
      milestone: 'control_calidad',
      tone: 'amber',
    };
  }
  if (c.s4ControlCalidad === 'Pendiente Revisión Final CC') {
    return {
      label: 'Aprobar CC',
      milestone: 'control_calidad',
      tone: 'amber',
    };
  }
  return {
    label: 'Cerrar Mov 101',
    milestone: 'cierre_recepcion',
    tone: 'blue',
  };
}

export function analyzeHygiene(containers: ContainerRecord[]): HygieneIssue[] {
  const issues: HygieneIssue[] = [];

  // 1. Duplicate Container IDs
  const byCode = new Map<string, ContainerRecord[]>();
  for (const c of containers) {
    const key = c.contenedor.trim().toUpperCase();
    const list = byCode.get(key) || [];
    list.push(c);
    byCode.set(key, list);
  }
  for (const [code, group] of byCode.entries()) {
    if (group.length > 1) {
      issues.push({
        id: `dup-${code}`,
        type: 'DUPLICATE_ID',
        severity: 'critical',
        title: `Contenedor duplicado: ${code} (${group.length} filas)`,
        description: `Aparece en las filas #${group.map((g) => g.numero).join(' y #')}. Una fila conserva datos SAP/HU y otra las POs/Factura.`,
        containerIds: group.map((g) => g.id),
        containerLabel: code,
        suggestedActionLabel: 'Fusionar duplicados',
      });
    }
  }

  // 2. Reception closed (Mov 101) but Dispatch (Mov 641) still locked
  const lockedClosed = containers.filter(
    (c) =>
      c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)' &&
      c.s6CierreDespacho === 'Bloqueado por Recepción'
  );
  if (lockedClosed.length > 0) {
    issues.push({
      id: 'locked-dispatch-batch',
      type: 'CLOSED_STILL_BLOCKED_DISPATCH',
      severity: 'warning',
      title: `${lockedClosed.length} contenedores cerrados en Mov 101 siguen bloqueados para Mov 641`,
      description: `Recepción cuadrada (0 diferencias), pero Etapa 6 permanece en "Bloqueado por Recepción": ${lockedClosed
        .map((c) => c.contenedor)
        .join(', ')}.`,
      containerIds: lockedClosed.map((c) => c.id),
      containerLabel: `${lockedClosed.length} contenedores`,
      suggestedActionLabel: 'Desbloquear todos a Pre-Cableado 80%',
    });
  }

  // 3. Status vs Observations conflicts
  for (const c of containers) {
    const obsLower = (c.observaciones || '').toLowerCase();
    const mentionsClosed =
      obsLower.includes('cierre de contenedor completado') ||
      obsLower.includes('carpeta con facturas');

    if (mentionsClosed && c.s5CierreRecepcion !== 'Cuadrado (0 Diferencias)') {
      issues.push({
        id: `conflict-closed-${c.id}`,
        type: 'NOTES_STAGE_CONFLICT',
        severity: 'critical',
        title: `Conflicto notas vs. estado en ${c.contenedor}`,
        description: `Observaciones indica "Cierre de contenedor completado", pero Etapa 4 es "${c.s4ControlCalidad}" y Etapa 5 es "${c.s5CierreRecepcion}".`,
        containerIds: [c.id],
        containerLabel: c.contenedor,
        suggestedActionLabel: 'Alinear a Recepción Cerrada',
      });
    } else if (
      c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)' &&
      c.s1Aduana === 'Pendiente Docs'
    ) {
      issues.push({
        id: `conflict-dua-${c.id}`,
        type: 'NOTES_STAGE_CONFLICT',
        severity: 'warning',
        title: `${c.contenedor} cuadrado en Mov 101 pero DUA dice "Pendiente Docs"`,
        description: `Etapa 5 ya está en "Cuadrado (0 Diferencias)", pero Etapa 1 (Aduana y DUA) sigue marcada como pendiente.`,
        containerIds: [c.id],
        containerLabel: c.contenedor,
        suggestedActionLabel: 'Marcar DUA y Docs Listos',
      });
    }
  }

  // 4. SAP notified without VL31N / HU reference (active non-closed containers)
  const missingSap = containers.filter(
    (c) =>
      c.s2IngresoSap === 'Listo y Notificado' &&
      c.s5CierreRecepcion !== 'Cuadrado (0 Diferencias)' &&
      (c.entregaVl31n === '-' || !c.entregaVl31n || c.hu === '-' || !c.hu)
  );
  if (missingSap.length > 0) {
    issues.push({
      id: 'missing-sap-docs',
      type: 'MISSING_SAP_DOCS',
      severity: 'warning',
      title: `${missingSap.length} contenedores en "Listo y Notificado" sin Entrega 18... o HU`,
      description: `No tienen registrada la entrega VL31N ni HU de 18 dígitos para generar la notificación SAP: ${missingSap
        .slice(0, 6)
        .map((c) => c.contenedor)
        .join(', ')}${missingSap.length > 6 ? '...' : ''}.`,
      containerIds: missingSap.map((c) => c.id),
      containerLabel: `${missingSap.length} contenedores`,
      suggestedActionLabel: 'Revisar en Bitácora',
    });
  }

  // 5. Closed Mov 101 containers that still have active pending units / Parte B on Radar
  const closedWithRadar = containers.filter(
    (c) =>
      c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)' &&
      hasPendingRadarBalance(c)
  );
  for (const c of closedWithRadar) {
    const units = c.radarUnidadesPendientes ?? 0;
    issues.push({
      id: `radar-closed-${c.id}`,
      type: 'CLOSED_WITH_PENDING_RADAR',
      severity: 'critical',
      title: `${c.contenedor} figura "Cuadrado (Mov 101)" pero mantiene saldo pendiente en Radar`,
      description: `Estado Radar: "${getRadarEstado(c)}"${
        units > 0 ? ` con ${units.toLocaleString('es-CR')} unidades pendientes` : ''
      }. Revisa si corresponde a "Parcial / Pendiente Parte B" o si ya se concilió en 0.`,
      containerIds: [c.id],
      containerLabel: c.contenedor,
      suggestedActionLabel: 'Marcar Parcial / Parte B',
    });
  }

  // 6. Overdue Radar ETA
  const overdueEta = containers.filter((c) => isRadarEtaOverdue(c));
  if (overdueEta.length > 0) {
    issues.push({
      id: 'radar-overdue-eta',
      type: 'OVERDUE_RADAR_ETA',
      severity: 'warning',
      title: `${overdueEta.length} saldo(s) en Radar con ETA vencida`,
      description: `Fecha estimada de arribo superada sin conciliar: ${overdueEta
        .map((c) => `${c.contenedor} (ETA ${c.radarEta})`)
        .join(', ')}.`,
      containerIds: overdueEta.map((c) => c.id),
      containerLabel: `${overdueEta.length} contenedores`,
      suggestedActionLabel: 'Ver Saldos Radar',
    });
  }

  // 7. Split-numbered containers (-1) without verified Radar/Parte B status
  const unverifiedSplits = containers.filter(
    (c) =>
      isSplitContainerCode(c.contenedor) &&
      !c.radarEstado &&
      !c.radarRelacionados
  );
  if (unverifiedSplits.length > 0) {
    issues.push({
      id: 'radar-unverified-splits',
      type: 'SPLIT_SUFFIX_WITHOUT_RADAR',
      severity: 'warning',
      title: `${unverifiedSplits.length} contenedores fraccionados (-1) sin referencia de Radar / Parte B`,
      description: `Por su sufijo fraccionado conviene confirmar si tienen unidades o Parte B pendientes en el Radar: ${unverifiedSplits
        .map((c) => c.contenedor)
        .join(', ')}.`,
      containerIds: unverifiedSplits.map((c) => c.id),
      containerLabel: `${unverifiedSplits.length} contenedores`,
      suggestedActionLabel: 'Revisar en Bitácora',
    });
  }

  return issues;
}

export function computeDashboardMetrics(
  containers: ContainerRecord[]
): DashboardMetrics {
  const totalRows = containers.length;
  const uniqueSet = new Set(containers.map((c) => c.contenedor.trim().toUpperCase()));
  const uniqueCount = uniqueSet.size;
  const duplicateGroupCount = totalRows - uniqueCount;

  const s1Done = containers.filter((c) => c.s1Aduana === 'DUA y Docs Listos').length;
  const s2Done = containers.filter((c) => c.s2IngresoSap === 'Listo y Notificado').length;
  const s3Done = containers.filter((c) => c.s3MontajeCiegas.startsWith('Listo')).length;
  const s4Done = containers.filter((c) => c.s4ControlCalidad === 'CC Aprobado (ZDescarga)').length;
  const s5Done = containers.filter((c) => c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)').length;
  const s6Done = containers.filter((c) => c.s6CierreDespacho === 'Cierre Despacho Listo').length;

  const pct = (done: number, total: number) =>
    total > 0 ? Math.round((done / total) * 100) : 0;

  const s1Pct = pct(s1Done, totalRows);
  const s2Pct = pct(s2Done, totalRows);
  const s3Pct = pct(s3Done, totalRows);
  const s4Pct = pct(s4Done, totalRows);
  const s5Pct = pct(s5Done, totalRows);
  const s6Pct = pct(s6Done, totalRows);

  const funnel: StageFunnelMetric[] = [
    {
      stageNumber: 1,
      key: 's1Aduana',
      label: '1. Aduana, DUA y Radar',
      shortLabel: 'Aduana y DUA',
      sopRef: 'SOP-IMP-01',
      total: totalRows,
      completed: s1Done,
      pending: totalRows - s1Done,
      percent: s1Pct,
      dropFromPrev: 0,
    },
    {
      stageNumber: 2,
      key: 's2IngresoSap',
      label: '2. Ingreso SAP / EWM (VL31N & RFUI)',
      shortLabel: 'Ingreso SAP',
      sopRef: 'SOP-IMP-03',
      total: totalRows,
      completed: s2Done,
      pending: totalRows - s2Done,
      percent: s2Pct,
      dropFromPrev: s2Pct - s1Pct,
    },
    {
      stageNumber: 3,
      key: 's3MontajeCiegas',
      label: '3. Montaje a Ciegas (Doc. Proveedor)',
      shortLabel: 'Montaje a Ciegas',
      sopRef: 'SOP-IMP-04',
      total: totalRows,
      completed: s3Done,
      pending: totalRows - s3Done,
      percent: s3Pct,
      dropFromPrev: s3Pct - s2Pct,
    },
    {
      stageNumber: 4,
      key: 's4ControlCalidad',
      label: '4. Control Calidad Muelle (ZDescarga)',
      shortLabel: 'Control Calidad',
      sopRef: 'SOP-IMP-04',
      total: totalRows,
      completed: s4Done,
      pending: totalRows - s4Done,
      percent: s4Pct,
      dropFromPrev: s4Pct - s3Pct,
    },
    {
      stageNumber: 5,
      key: 's5CierreRecepcion',
      label: '5. Cierre Recepción 3-Way (Mov 101)',
      shortLabel: 'Cierre Mov 101',
      sopRef: 'SOP-IMP-05',
      total: totalRows,
      completed: s5Done,
      pending: totalRows - s5Done,
      percent: s5Pct,
      dropFromPrev: s5Pct - s4Pct,
    },
    {
      stageNumber: 6,
      key: 's6CierreDespacho',
      label: '6. Cierre Despacho Tiendas (Mov 641)',
      shortLabel: 'Cierre Mov 641',
      sopRef: 'SOP-IMP-06',
      total: totalRows,
      completed: s6Done,
      pending: totalRows - s6Done,
      percent: s6Pct,
      dropFromPrev: s6Pct - s5Pct,
    },
  ];

  const totalStageSlots = totalRows * 6;
  const totalCompletedSlots = s1Done + s2Done + s3Done + s4Done + s5Done + s6Done;

  const pausedList = containers.filter(
    (c) => c.s5CierreRecepcion === 'Pausa sin Control Calidad'
  );
  const agedPausedCritical = pausedList.filter(
    (c) => computeAgingDays(c.fechaAct) > 14
  ).length;
  const agedPausedWarning = pausedList.filter((c) => {
    const d = computeAgingDays(c.fechaAct);
    return d >= 7 && d <= 14;
  }).length;

  const inCcReview = containers.filter((c) =>
    c.s4ControlCalidad.toLowerCase().includes('revisión')
  ).length;

  const lockedDespiteClosed = containers.filter(
    (c) =>
      c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)' &&
      c.s6CierreDespacho === 'Bloqueado por Recepción'
  ).length;

  const unlockedForDispatch = containers.filter(
    (c) =>
      c.s6CierreDespacho === 'Pre-Cableado 80% (Listo Mov 641)' ||
      c.s6CierreDespacho === 'En Distribución Tiendas'
  ).length;

  const pendingNotifications = containers.filter(
    (c) => c.entregaVl31n && c.entregaVl31n !== '-' && !c.notificadoEn
  ).length;

  const pendingRadarList = containers.filter((c) => hasPendingRadarBalance(c));
  const containersWithPendingRadar = pendingRadarList.length;
  const totalPendingRadarUnits = pendingRadarList.reduce(
    (sum, c) => sum + Math.max(0, c.radarUnidadesPendientes ?? 0),
    0
  );
  const overdueRadarEtaCount = pendingRadarList.filter((c) =>
    isRadarEtaOverdue(c)
  ).length;

  return {
    totalRows,
    uniqueCount,
    duplicateGroupCount,
    sapReady: s2Done,
    sapPending: totalRows - s2Done,
    montajeReady: s3Done,
    montajeQueue: totalRows - s3Done,
    pausedWithoutCc: pausedList.length,
    agedPausedCritical,
    agedPausedWarning,
    inCcReview,
    closedRecep: s5Done,
    closedDesp: s6Done,
    unlockedForDispatch,
    lockedDespiteClosed,
    pendingNotifications,
    containersWithPendingRadar,
    totalPendingRadarUnits,
    overdueRadarEtaCount,
    globalPortfolioPercent: pct(totalCompletedSlots, totalStageSlots),
    funnel,
  };
}

const SHORT_MONTHS_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

function getWeekStartIso(isoDate: string): {
  weekKey: string;
  label: string;
  rangeLabel: string;
} | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  // Monday as start of operational week
  const day = d.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diffToMon);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const y = monday.getFullYear();
  const m = String(monday.getMonth() + 1).padStart(2, '0');
  const dd = String(monday.getDate()).padStart(2, '0');
  const weekKey = `${y}-${m}-${dd}`;

  const monLabel = `${monday.getDate()} ${SHORT_MONTHS_ES[monday.getMonth()]}`;
  const sunLabel = `${sunday.getDate()} ${SHORT_MONTHS_ES[sunday.getMonth()]}`;
  return {
    weekKey,
    label: monLabel,
    rangeLabel: `${monLabel} – ${sunLabel}`,
  };
}

const ESTADO_META: Array<{
  estado: EstadoMaestro;
  shortLabel: string;
  level: number;
  tone: EstadoMaestroBucket['tone'];
}> = [
  {
    estado: '7. Cierre Total (Recep + Desp)',
    shortLabel: '7. Cierre Total (101 + 641)',
    level: 7,
    tone: 'emerald',
  },
  {
    estado: '6. Recepción Cerrada (Listo Recep.)',
    shortLabel: '6. Recepción Cerrada (Mov 101)',
    level: 6,
    tone: 'blue',
  },
  {
    estado: '6. Recepción Cerrada con NCR',
    shortLabel: '6. Cerrada con NCR (40...)',
    level: 6,
    tone: 'red',
  },
  {
    estado: '6. Recepción Parcial (Pend. Parte B)',
    shortLabel: '6. Parcial / Pend. Parte B',
    level: 6,
    tone: 'amber',
  },
  {
    estado: '5. En Auditoría Control Calidad',
    shortLabel: '5. Revisión Final CC',
    level: 5,
    tone: 'amber',
  },
  {
    estado: '4. Pausa sin CC (Montado a Ciegas)',
    shortLabel: '4. Pausa sin CC (Muelle)',
    level: 4,
    tone: 'red',
  },
  {
    estado: '3. Ingresado SAP (Espera Cierre)',
    shortLabel: '3. Ingresado SAP (Cola Cierre)',
    level: 3,
    tone: 'slate',
  },
  {
    estado: '2. Doc SAP Listo (Pend. Ingreso)',
    shortLabel: '2. Pendiente Ingreso SAP',
    level: 2,
    tone: 'slate',
  },
  {
    estado: '1. En Cola Conteo a Ciegas',
    shortLabel: '1. En Cola Conteo a Ciegas',
    level: 1,
    tone: 'slate',
  },
];

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }
  return sorted[mid];
}

export function computeDashboardAnalytics(
  containers: ContainerRecord[],
  referenceIso?: string
): DashboardAnalytics {
  const total = containers.length;
  const pct = (n: number, denom: number) =>
    denom > 0 ? Math.round((n / denom) * 100) : 0;

  const baseMetrics = computeDashboardMetrics(containers);
  const recepClosureRate = pct(baseMetrics.closedRecep, total);
  const despClosureRate = pct(baseMetrics.closedDesp, total);

  const activeOpenList = containers.filter(
    (c) => c.s6CierreDespacho !== 'Cierre Despacho Listo'
  );
  const activeInPipeline = activeOpenList.length;

  // True CC blockade (captures both explicit "Pausa sin Control Calidad" and Stage 4 "Sin CC" still pending closure)
  const blockedWithoutCcList = containers.filter((c) => isPausedWithoutCc(c));
  const sinCcPendingClosure = blockedWithoutCcList.filter(
    (c) => c.s5CierreRecepcion !== 'Pausa sin Control Calidad'
  ).length;

  const blockedCcWithDays = blockedWithoutCcList
    .map((c) => ({
      contenedor: c.contenedor,
      days: computeAgingDays(c.fechaAct, referenceIso),
    }))
    .sort((a, b) => b.days - a.days);

  const agedWithoutCcCritical = blockedCcWithDays.filter((x) => x.days > 14).length;
  const agedWithoutCcWarning = blockedCcWithDays.filter(
    (x) => x.days >= 7 && x.days <= 14
  ).length;
  const agedWithoutCcRecent = blockedCcWithDays.filter((x) => x.days < 7).length;
  const avgAgingWithoutCc =
    blockedCcWithDays.length > 0
      ? Math.round(
          blockedCcWithDays.reduce((s, x) => s + x.days, 0) /
            blockedCcWithDays.length
        )
      : 0;
  const maxAgingWithoutCc = blockedCcWithDays[0]?.days ?? 0;
  const oldestWithoutCcCode = blockedCcWithDays[0]?.contenedor ?? null;

  // Aging SLA across all active (non-closed-total) containers
  const activeDays = activeOpenList.map((c) =>
    computeAgingDays(c.fechaAct, referenceIso)
  );
  const activeCritical = activeDays.filter((d) => d > 14).length;
  const activeWarning = activeDays.filter((d) => d >= 7 && d <= 14).length;
  const activeRecent = activeDays.filter((d) => d < 7).length;
  const avgAgingActive =
    activeDays.length > 0
      ? Math.round(activeDays.reduce((s, d) => s + d, 0) / activeDays.length)
      : 0;
  const medianAgingActive = computeMedian(activeDays);
  const maxAgingActive = activeDays.length > 0 ? Math.max(...activeDays) : 0;

  const agingBuckets: AgingBucketMetric[] = [
    {
      key: 'recent_6',
      label: '0–6 días',
      sublabel: 'Reciente / En SLA',
      count: activeRecent,
      percent: pct(activeRecent, activeOpenList.length),
      tone: 'emerald',
    },
    {
      key: 'warning_7_14',
      label: '7–14 días',
      sublabel: 'Alerta / Seguimiento CC',
      count: activeWarning,
      percent: pct(activeWarning, activeOpenList.length),
      tone: 'amber',
    },
    {
      key: 'critical_14',
      label: '>14 días',
      sublabel: 'Crítico / Escalar Muelle',
      count: activeCritical,
      percent: pct(activeCritical, activeOpenList.length),
      tone: 'red',
    },
  ];

  // Exposure separation (Manual v1.5 §5.6 & §7.1): Parte B / Radar vs NCR (40...)
  const ncrList = containers.filter(
    (c) =>
      isUnshippedShortage(c) ||
      c.s5CierreRecepcion === 'Discrepancia / NCR (40...)' ||
      getRadarEstado(c) === 'NCR / Nota de Crédito Aplicada'
  );
  const ncrUnits = ncrList.reduce(
    (sum, c) =>
      sum +
      (getRadarEstado(c) === 'NCR / Nota de Crédito Aplicada'
        ? 0
        : Math.max(0, c.radarUnidadesPendientes ?? 0)),
    0
  );
  const ncrBultos = ncrList.reduce(
    (sum, c) =>
      sum +
      (getRadarEstado(c) === 'NCR / Nota de Crédito Aplicada'
        ? 0
        : Math.max(0, c.radarBultosPendientes ?? 0)),
    0
  );

  const parteBList = containers.filter((c) => {
    const st = getRadarEstado(c);
    return (
      st === 'Con Saldo Pendiente (Radar)' ||
      st === 'Pendiente Arribo Parte B' ||
      st === 'En Muelle / Descarga Parte B' ||
      c.s5CierreRecepcion === 'Parcial / Pendiente Parte B'
    );
  });
  const parteBUnits = parteBList.reduce(
    (sum, c) => sum + Math.max(0, c.radarUnidadesPendientes ?? 0),
    0
  );
  const parteBOverdueCount = parteBList.filter((c) =>
    isRadarEtaOverdue(c, referenceIso)
  ).length;
  const reconciledRadarCount = containers.filter(
    (c) => getRadarEstado(c) === 'Conciliado 0 Dif (Radar)'
  ).length;

  // Container topology & SAP document completeness
  let splitContainersCount = 0;
  let doubleContainersCount = 0;
  let singleContainersCount = 0;

  const uniquePoSet = new Set<string>();
  const unique41Set = new Set<string>();
  let withPoCount = 0;
  let multiPoContainersCount = 0;
  let with41Count = 0;
  let multi41ContainersCount = 0;
  let withVl31nCount = 0;
  let withEwmCount = 0;
  let withValidHuCount = 0;
  let invalidHuCount = 0;
  let fullSapChainCount = 0;
  let totalPoOccurrences = 0;

  for (const c of containers) {
    if (isSplitContainerCode(c.contenedor)) {
      splitContainersCount++;
    } else if (isDoubleContainerCode(c.contenedor)) {
      doubleContainersCount++;
    } else {
      singleContainersCount++;
    }

    const pos = extractPoTokens(c.po);
    if (pos.length > 0) {
      withPoCount++;
      totalPoOccurrences += pos.length;
      if (pos.length > 1) multiPoContainersCount++;
      pos.forEach((p) => uniquePoSet.add(p));
    }

    const p41s = extractPedido41Tokens(c.pedidoNac);
    if (p41s.length > 0) {
      with41Count++;
      if (p41s.length > 1) multi41ContainersCount++;
      p41s.forEach((p) => unique41Set.add(p));
    }

    const vls = extractVl31nTokens(c.entregaVl31n);
    const hasVl = vls.length > 0;
    if (hasVl) withVl31nCount++;

    const ewms = extractEwmTokens(c.docEntregaEwm);
    const hasEwm = ewms.length > 0;
    if (hasEwm) withEwmCount++;

    const huRes = extractHuTokens(c.hu);
    const hasAnyHu = huRes.tokens.length > 0;
    const allHuValid18 =
      hasAnyHu &&
      !huRes.scientificWarning &&
      huRes.tokens.every((t) => /^\d{18}$/.test(t));
    if (allHuValid18) {
      withValidHuCount++;
    } else if (hasAnyHu) {
      invalidHuCount++;
    }

    if (pos.length > 0 && p41s.length > 0 && hasVl && hasEwm && allHuValid18) {
      fullSapChainCount++;
    }
  }

  const avgPosPerContainer =
    withPoCount > 0 ? Math.round((totalPoOccurrences / withPoCount) * 10) / 10 : 0;
  const fullSapChainPercent = pct(fullSapChainCount, total);

  const sapDocCoverage: SapDocCoverageItem[] = [
    {
      key: 'po',
      label: 'Orden de Compra',
      codeHint: 'PO 43...',
      presentCount: withPoCount,
      missingCount: total - withPoCount,
      percent: pct(withPoCount, total),
      extraStat: `${uniquePoSet.size} POs únicas`,
      missingFilterTarget: 'missing_po',
    },
    {
      key: 'pedidoNac',
      label: 'Pedido Nacionalización',
      codeHint: 'Ped. 41...',
      presentCount: with41Count,
      missingCount: total - with41Count,
      percent: pct(with41Count, total),
      extraStat:
        multi41ContainersCount > 0
          ? `${unique41Set.size} docs · ${multi41ContainersCount} multi-41`
          : `${unique41Set.size} docs`,
    },
    {
      key: 'vl31n',
      label: 'Entrega Entrante',
      codeHint: 'VL31N 18...',
      presentCount: withVl31nCount,
      missingCount: total - withVl31nCount,
      percent: pct(withVl31nCount, total),
      missingFilterTarget: 'missing_vl31n',
    },
    {
      key: 'ewm',
      label: 'Doc. Entrega EWM',
      codeHint: 'PRDI / RFUI',
      presentCount: withEwmCount,
      missingCount: total - withEwmCount,
      percent: pct(withEwmCount, total),
    },
    {
      key: 'hu',
      label: 'Unidad Manipulación',
      codeHint: 'HU 18 díg.',
      presentCount: withValidHuCount,
      missingCount: total - withValidHuCount,
      percent: pct(withValidHuCount, total),
      extraStat:
        invalidHuCount > 0
          ? `${invalidHuCount} con formato inválido`
          : '100% formato 18 díg.',
      missingFilterTarget: 'missing_hu',
    },
    {
      key: 'fullChain',
      label: 'Trazabilidad 5/5',
      codeHint: '43+41+18+EWM+HU',
      presentCount: fullSapChainCount,
      missingCount: total - fullSapChainCount,
      percent: fullSapChainPercent,
    },
  ];

  // Automatic Bottleneck Detection across sequential stages (2->3, 3->4, 4->5, 5->6)
  // Prefer the largest drop among stages 2..6 (exclude Stage 1->2 which can be positive when SAP is entered before DUA docs)
  let bottleneck: StageBottleneckInfo | null = null;
  for (let i = 1; i < baseMetrics.funnel.length; i++) {
    const prev = baseMetrics.funnel[i - 1];
    const curr = baseMetrics.funnel[i];
    const drop = prev.percent - curr.percent;
    if (drop > 0 && (!bottleneck || drop > bottleneck.dropPoints)) {
      bottleneck = {
        fromStageShort: prev.shortLabel,
        toStageShort: curr.shortLabel,
        targetStageKey: curr.key,
        dropPoints: drop,
        stalledCount: Math.max(0, prev.completed - curr.completed),
      };
    }
  }

  // Estado Maestro distribution (all 9 canonical states)
  const estadoMap = new Map<EstadoMaestro, number>();
  for (const c of containers) {
    const est = computeEstadoMaestro(c);
    estadoMap.set(est, (estadoMap.get(est) || 0) + 1);
  }
  const estadoDistribution: EstadoMaestroBucket[] = ESTADO_META.map((meta) => {
    const count = estadoMap.get(meta.estado) || 0;
    return {
      estado: meta.estado,
      shortLabel: meta.shortLabel,
      level: meta.level,
      count,
      percent: pct(count, total),
      tone: meta.tone,
    };
  });

  // Weekly activity timeline grouped by Monday-Sunday of fechaAct
  const weekBuckets = new Map<
    string,
    {
      weekKey: string;
      label: string;
      rangeLabel: string;
      total: number;
      closed101: number;
      inProgress: number;
      containers: string[];
    }
  >();
  for (const c of containers) {
    const wk = getWeekStartIso(c.fechaAct);
    if (!wk) continue;
    const existing = weekBuckets.get(wk.weekKey) || {
      weekKey: wk.weekKey,
      label: wk.label,
      rangeLabel: wk.rangeLabel,
      total: 0,
      closed101: 0,
      inProgress: 0,
      containers: [],
    };
    existing.total += 1;
    if (c.s5CierreRecepcion === 'Cuadrado (0 Diferencias)') {
      existing.closed101 += 1;
    } else {
      existing.inProgress += 1;
    }
    existing.containers.push(c.contenedor);
    weekBuckets.set(wk.weekKey, existing);
  }
  const weeklyTimeline: WeeklyThroughputPoint[] = Array.from(
    weekBuckets.values()
  )
    .sort((a, b) => a.weekKey.localeCompare(b.weekKey))
    .slice(-8);

  return {
    recepClosureRate,
    despClosureRate,
    activeInPipeline,
    blockedWithoutCcTotal: blockedWithoutCcList.length,
    sinCcPendingClosure,
    agedWithoutCcCritical,
    agedWithoutCcWarning,
    agedWithoutCcRecent,
    avgAgingWithoutCc,
    maxAgingWithoutCc,
    oldestWithoutCcCode,
    activeOpenCount: activeOpenList.length,
    avgAgingActive,
    medianAgingActive,
    maxAgingActive,
    agingBuckets,
    parteBCasesCount: parteBList.length,
    parteBUnits,
    parteBOverdueCount,
    ncrCasesCount: ncrList.length,
    ncrUnits,
    ncrBultos,
    reconciledRadarCount,
    singleContainersCount,
    splitContainersCount,
    doubleContainersCount,
    totalUniquePos: uniquePoSet.size,
    totalUniquePedidos41: unique41Set.size,
    multiPoContainersCount,
    multi41ContainersCount,
    avgPosPerContainer,
    invalidHuCount,
    fullSapChainCount,
    fullSapChainPercent,
    bottleneck,
    estadoDistribution,
    sapDocCoverage,
    weeklyTimeline,
  };
}
