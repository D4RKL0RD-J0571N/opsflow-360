import * as XLSX from 'xlsx';
import { ContainerRecord, RadarEstado } from '../types/operations';
import { parseRadarNumber, sanitizeSapField } from './workflowEngine';

export interface RadarColumnMapping {
  codeCol: number;
  poCol: number;
  pedido41Col: number;
  pendingCol: number;
  totalCol: number;
  receivedCol: number;
  bultosCol: number;
  etaCol: number;
  statusCol: number;
  relatedCol: number;
  refCol: number;
}

export interface RadarSheetDataset {
  sheetName: string;
  matrix: unknown[][];
  headerRowIndex: number; // -1 if no header detected
  headers: string[];
  sampleValues: string[]; // First 1-2 distinct non-empty formatted samples per column
  suggestedMapping: RadarColumnMapping;
  estimatedContainerMatches: number;
}

export interface RadarWorkbookParseResult {
  sheetNames: string[];
  selectedSheetName: string;
  sheets: Record<string, RadarSheetDataset>;
}

export interface ParsedRadarRow {
  rowNumber: number;
  rawIdentifier: string;
  normalizedCode: string;
  poRef: string;
  pedidoNacRef: string;
  unidadesPendientes: number;
  unidadesTotal: number | null;
  unidadesRecibidas: number | null;
  bultosPendientes: number | null;
  eta: string;
  rawStatus: string;
  estadoSugerido: RadarEstado;
  relacionados: string;
  referencia: string;
}

export interface RadarMatchResult {
  radarRow: ParsedRadarRow;
  matchedContainer: ContainerRecord | null;
  matchReason: 'IMP' | 'IMP_BASE' | 'PO' | 'PEDIDO_41' | null;
}

export interface AggregatedContainerMatch {
  container: ContainerRecord;
  matchReason: 'IMP' | 'IMP_BASE' | 'PO' | 'PEDIDO_41';
  matchedLinesCount: number;
  pendingLinesCount: number;
  matchedRawIdentifiers: string[];
  unidadesPendientes: number;
  unidadesTotal: number | null;
  unidadesRecibidas: number | null;
  bultosPendientes: number | null;
  eta: string;
  estadoSugerido: RadarEstado;
  relacionados: string;
  referencia: string;
}

export interface AggregatedUnmatchedGroup {
  key: string;
  displayCode: string;
  isValidImportCode: boolean;
  linesCount: number;
  unidadesPendientes: number;
  unidadesTotal: number | null;
  bultosPendientes: number | null;
  poRef: string;
  pedidoNacRef: string;
  eta: string;
  estadoSugerido: RadarEstado;
  relacionados: string;
  referencia: string;
}

/**
 * Strict date parser for Radar ETA cells.
 * NEVER falls back to today's date when the cell is non-date text.
 */
export function parseOptionalRadarDate(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'number') {
    // Valid Excel serial dates between ~1995 (34700) and ~2064 (65000)
    if (Number.isFinite(raw) && raw >= 34700 && raw <= 65000) {
      const epoch = Date.UTC(1899, 11, 30);
      const d = new Date(epoch + Math.round(raw) * 86400000);
      if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    }
    return '';
  }

  const str = String(raw).trim();
  if (!str || str === '-' || str.length > 30) return '';

  // ISO YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 2000 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = dmy[3].length === 2 ? Number(`20${dmy[3]}`) : Number(dmy[3]);
    if (year >= 2000 && year <= 2099 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Numeric string representing Excel serial date
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (num >= 34700 && num <= 65000) {
      const epoch = Date.UTC(1899, 11, 30);
      const d = new Date(epoch + Math.round(num) * 86400000);
      if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    }
  }

  return '';
}

export function formatRadarPreviewCell(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 40000 && raw <= 55000) {
    // Format likely Excel serial date (2009..2050) for readable preview
    const iso = parseOptionalRadarDate(raw);
    if (iso) return iso;
  }
  const str = String(raw).replace(/\s+/g, ' ').trim();
  return str.length > 28 ? `${str.slice(0, 27)}…` : str;
}

function normalizeHeaderText(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Extracts a genuine container / import code (IMP-XXX or IMP-XXX-1/2).
 * Rejects SKU codes like "202-0451", years like "2026", decimals, POs (43...), or Pedidos (41...).
 */
export function extractRadarImportCode(
  raw: string,
  allowBareNumber: boolean
): string {
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed || trimmed === '-') return '';

  // Reject POs (43...), Pedidos (41...), Entregas (18...), HUs, and decimals
  if (/^(43|41|18)\d{6,}/.test(trimmed)) return '';
  if (/^\d{7,}$/.test(trimmed)) return '';
  if (/^\d+[.,]\d+$/.test(trimmed)) return '';

  // 1. Explicit IMP or CONT prefix anywhere in string (e.g. "IMP-201-1", "IMP 291", "IMP202")
  const explicitImp = trimmed.match(
    /\b(?:IMP|CONT)[-\s_#]*(\d{2,4})(?:[-\s_]?([1-9]\d?))?\b/
  );
  if (explicitImp) {
    const baseNum = explicitImp[1];
    const splitNum = explicitImp[2];
    if (splitNum && Number(splitNum) <= 20) {
      return `IMP-${baseNum}-${splitNum}`;
    }
    return `IMP-${baseNum}`;
  }

  // 2. Bare import number ONLY when the column is known to be a Container/Import column
  // Accepts "202", "#202", "291-1", "305-2" (split suffix 1..20, NEVER SKU suffixes like "202-0451" or years "2026")
  if (allowBareNumber) {
    const bareMatch = trimmed.match(/^#?(\d{2,3})(?:-([1-9]\d?))?$/);
    if (bareMatch) {
      const baseNum = bareMatch[1];
      const splitNum = bareMatch[2];
      if (splitNum && Number(splitNum) <= 20) {
        return `IMP-${baseNum}-${splitNum}`;
      }
      if (!splitNum) {
        return `IMP-${baseNum}`;
      }
    }
  }

  return '';
}

function isClosedStatusText(rawStatus: string): boolean {
  const s = normalizeHeaderText(rawStatus);
  return (
    s.includes('cerrad') ||
    s.includes('anulad') ||
    s.includes('cancelad') ||
    s.includes('liquidad') ||
    s.includes('complet') ||
    s.includes('conciliad') ||
    s.includes('0 dif')
  );
}

function inferRadarEstado(rawStatus: string, pendingUnits: number): RadarEstado {
  const s = normalizeHeaderText(rawStatus);
  if (isClosedStatusText(rawStatus)) {
    return pendingUnits > 0
      ? 'Con Saldo Pendiente (Radar)'
      : s.includes('conciliad') || s.includes('0 dif')
        ? 'Conciliado 0 Dif (Radar)'
        : 'Sin Saldos (Completo)';
  }
  if (s.includes('muelle') || s.includes('descarga') || s.includes('bodega')) {
    return pendingUnits > 0
      ? 'En Muelle / Descarga Parte B'
      : 'Sin Saldos (Completo)';
  }
  if (
    s.includes('parte b') ||
    s.includes('arribo') ||
    s.includes('transito') ||
    s.includes('puerto') ||
    s.includes('embarc') ||
    s.includes('agua') ||
    s.includes('naviera')
  ) {
    return 'Pendiente Arribo Parte B';
  }
  return pendingUnits > 0
    ? 'Con Saldo Pendiente (Radar)'
    : 'Sin Saldos (Completo)';
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  if (delimiter === '\t') return line.split('\t').map((c) => c.trim());
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function detectDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 8).join('\n');
  if (sample.includes('\t')) return '\t';
  if (sample.includes(';')) return ';';
  if (sample.includes('|')) return '|';
  return ',';
}

function isSkuLikeHeader(h: string): boolean {
  return (
    h.includes('sku') ||
    h.includes('articulo') ||
    h.includes('material') ||
    h.includes('item') ||
    h.includes('producto') ||
    h.includes('descrip') ||
    h.includes('marca') ||
    h.includes('proveedor') ||
    h.includes('factura') ||
    h.includes('cod.') ||
    h === 'codigo'
  );
}

function scoreHeaderRow(row: unknown[]): number {
  let score = 0;
  let numericDataCells = 0;
  let textCells = 0;

  const keywords = [
    'contenedor',
    'import',
    'embarque',
    'ubicacion',
    'saldo',
    'pendiente',
    'faltante',
    'bulto',
    'eta',
    'arribo',
    'llegada',
    'estado',
    'estatus',
    'status',
    'parte b',
    'orden',
    'factura',
    'pedido',
    'recib',
    'observ',
    'radar',
    'unidad',
    'cant',
    'proveedor',
    'naviera',
  ];

  const matched = new Set<string>();
  for (const rawCell of row) {
    if (rawCell === null || rawCell === undefined || String(rawCell).trim() === '') {
      continue;
    }
    // Penalize rows that contain raw numeric data / Excel dates / decimals (e.g. 46136, 68.48)
    if (typeof rawCell === 'number') {
      numericDataCells++;
      continue;
    }
    const cell = normalizeHeaderText(rawCell);
    if (/^\d+([.,]\d+)?$/.test(cell)) {
      numericDataCells++;
      continue;
    }
    textCells++;

    if (
      cell === 'imp' ||
      cell === 'po' ||
      cell === 'oc' ||
      cell === 'bl' ||
      cell === 'und' ||
      cell === 'unds' ||
      cell === 'qty'
    ) {
      matched.add(cell);
      score += 3;
      continue;
    }
    for (const kw of keywords) {
      if (cell.includes(kw) && !matched.has(kw)) {
        matched.add(kw);
        score += 3;
        break;
      }
    }
  }

  if (textCells < 2) return 0;
  // Strong penalty when numeric/date data cells sit on the same row (like a sub-table row with 46136 / 68.48)
  score -= numericDataCells * 3;
  return score;
}

/**
 * Unmerges vertical/horizontal Excel merged cells so grouped Radar rows
 * (where IMP-XXX / Container / ETA spans several PO or invoice lines) inherit their parent values.
 */
function sheetToUnmergedMatrix(ws: XLSX.WorkSheet): unknown[][] {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: true,
    defval: '',
  });
  const merges = ws['!merges'] || [];
  for (const m of merges) {
    const startRow = m.s.r;
    const endRow = Math.min(m.e.r, rows.length - 1);
    const startCol = m.s.c;
    const endCol = m.e.c;
    const topLeftVal = rows[startRow]?.[startCol];
    if (topLeftVal === undefined || topLeftVal === null || String(topLeftVal).trim() === '') {
      continue;
    }
    // Only propagate modest merges (<= 80 rows, <= 3 cols) to avoid copying giant banner titles down
    if (endRow - startRow > 80 || endCol - startCol > 3) continue;
    for (let r = startRow; r <= endRow; r++) {
      if (!rows[r]) rows[r] = [];
      for (let c = startCol; c <= endCol; c++) {
        const existing = rows[r][c];
        if (existing === undefined || existing === null || String(existing).trim() === '') {
          rows[r][c] = topLeftVal;
        }
      }
    }
  }
  return rows;
}

function computeColumnSamples(
  matrix: unknown[][],
  headerRowIndex: number,
  maxCols: number
): string[] {
  const start = headerRowIndex >= 0 ? headerRowIndex + 1 : 0;
  const end = Math.min(matrix.length, start + 150);
  const samples: string[] = [];

  for (let c = 0; c < maxCols; c++) {
    const vals: string[] = [];
    for (let r = start; r < end && vals.length < 2; r++) {
      const formatted = formatRadarPreviewCell(matrix[r]?.[c]);
      if (formatted && formatted !== '-' && !vals.includes(formatted)) {
        vals.push(formatted);
      }
    }
    samples.push(vals.join(', '));
  }
  return samples;
}

export function detectColumnsForHeaderRow(
  matrix: unknown[][],
  headerRowIndex: number,
  knownContainers: ContainerRecord[] = []
): RadarColumnMapping {
  const mapping: RadarColumnMapping = {
    codeCol: -1,
    poCol: -1,
    pedido41Col: -1,
    pendingCol: -1,
    totalCol: -1,
    receivedCol: -1,
    bultosCol: -1,
    etaCol: -1,
    statusCol: -1,
    relatedCol: -1,
    refCol: -1,
  };

  const dataStart = headerRowIndex >= 0 ? headerRowIndex + 1 : 0;
  const sampleRows = matrix.slice(dataStart, dataStart + 350);
  const maxCols = Math.max(
    headerRowIndex >= 0 ? (matrix[headerRowIndex]?.length || 0) : 0,
    ...sampleRows.slice(0, 60).map((r) => r?.length || 0),
    0
  );

  // 1. Header-based detection
  if (headerRowIndex >= 0) {
    const headerCells = (matrix[headerRowIndex] || []).map(normalizeHeaderText);
    headerCells.forEach((h, i) => {
      if (!h) return;
      const skuish = isSkuLikeHeader(h);

      if (
        mapping.codeCol === -1 &&
        !skuish &&
        (h.includes('contenedor') ||
          h.includes('importac') ||
          h === 'imp' ||
          h === 'no. imp' ||
          h === 'n imp' ||
          h === '# imp' ||
          h.includes('ubicac') ||
          h.includes('embarque') ||
          h.includes('carpeta'))
      ) {
        mapping.codeCol = i;
      } else if (
        mapping.poCol === -1 &&
        (h === 'po' ||
          h === 'p.o.' ||
          h === 'oc' ||
          h === 'o/c' ||
          h.includes('po ') ||
          h.includes(' po') ||
          h.includes('orden') ||
          h.includes('compra') ||
          h.includes('4300'))
      ) {
        mapping.poCol = i;
      } else if (
        mapping.pedido41Col === -1 &&
        (h.includes('4100') ||
          h.includes('nacionaliz') ||
          h.includes('pedido nac') ||
          h === 'pedido 41')
      ) {
        mapping.pedido41Col = i;
      } else if (
        mapping.pendingCol === -1 &&
        !h.includes('bulto') &&
        !h.includes('caja') &&
        !h.includes('valor') &&
        !h.includes('monto') &&
        !h.includes('costo') &&
        !h.includes('usd') &&
        !h.includes('$') &&
        (h.includes('pend') ||
          h.includes('saldo') ||
          h.includes('falt') ||
          h.includes('por recib') ||
          h.includes('abiert'))
      ) {
        mapping.pendingCol = i;
      } else if (
        mapping.bultosCol === -1 &&
        (h.includes('bulto') || h.includes('caja') || h.includes('carton'))
      ) {
        mapping.bultosCol = i;
      } else if (
        mapping.receivedCol === -1 &&
        !h.includes('valor') &&
        !h.includes('monto') &&
        (h.includes('recib') || h.includes('ingres') || h.includes('descarg'))
      ) {
        mapping.receivedCol = i;
      } else if (
        mapping.totalCol === -1 &&
        !h.includes('valor') &&
        !h.includes('monto') &&
        !h.includes('costo') &&
        (h === 'und' ||
          h === 'unds' ||
          h === 'uds' ||
          h === 'qty' ||
          h.includes('unidad') ||
          h.includes('total') ||
          h.includes('declar') ||
          h.includes('ordenad') ||
          h.includes('facturad') ||
          h.includes('cantidad'))
      ) {
        mapping.totalCol = i;
      } else if (
        mapping.etaCol === -1 &&
        (h.includes('eta') ||
          h.includes('arribo') ||
          h.includes('llegada') ||
          h.includes('fecha'))
      ) {
        mapping.etaCol = i;
      } else if (
        mapping.statusCol === -1 &&
        (h.includes('estado') ||
          h.includes('estatus') ||
          h.includes('status') ||
          h.includes('parte b') ||
          h.includes('situacion'))
      ) {
        mapping.statusCol = i;
      } else if (
        mapping.relatedCol === -1 &&
        (h.includes('relac') || h.includes('hermano') || h.includes('compañ'))
      ) {
        mapping.relatedCol = i;
      } else if (
        mapping.refCol === -1 &&
        (h.includes('ref') ||
          h.includes('obs') ||
          h.includes('nota') ||
          h.includes('coment') ||
          h.includes('factura') ||
          h.includes('bl') ||
          h.includes('radar'))
      ) {
        mapping.refCol = i;
      }
    });
  }

  // 2. Data-value sniffing across up to 350 rows — matching against known containers/POs!
  const knownContainerSet = new Set(
    knownContainers.map((c) => c.contenedor.trim().toUpperCase())
  );
  const knownBaseSet = new Set(
    knownContainers
      .map((c) => getSplitBase(c.contenedor))
      .filter((b): b is string => Boolean(b))
  );
  const knownPoSet = new Set(
    knownContainers.flatMap((c) => c.po.match(/\b43\d{6,10}\b/g) || [])
  );
  const known41Set = new Set(
    knownContainers.flatMap((c) => c.pedidoNac.match(/\b41\d{6,10}\b/g) || [])
  );

  let bestImpCol = -1;
  let bestImpScore = 0;
  let bestPoCol = -1;
  let bestPoScore = 0;
  let best41Col = -1;
  let best41Score = 0;
  let bestStatusCol = -1;
  let bestStatusHits = 0;
  let bestDateCol = -1;
  let bestDateHits = 0;

  for (let col = 0; col < maxCols; col++) {
    let impScore = 0;
    let poScore = 0;
    let p41Score = 0;
    let statusHits = 0;
    let dateHits = 0;

    for (const row of sampleRows) {
      const raw = row?.[col];
      if (raw === null || raw === undefined || String(raw).trim() === '') continue;
      const val = String(raw).trim().toUpperCase();

      // Check explicit IMP-XXX match
      const impCode = extractRadarImportCode(val, false);
      if (impCode) {
        impScore += 2;
        if (knownContainerSet.has(impCode)) impScore += 8;
        else {
          const base = getSplitBase(impCode);
          if (base && knownBaseSet.has(base)) impScore += 5;
        }
      }

      // Check PO 43...
      const poTokens = val.match(/\b43\d{6,10}\b/g);
      if (poTokens) {
        poScore += 2;
        if (poTokens.some((t) => knownPoSet.has(t))) poScore += 10;
      }

      // Check Pedido 41...
      const p41Tokens = val.match(/\b41\d{6,10}\b/g);
      if (p41Tokens) {
        p41Score += 2;
        if (p41Tokens.some((t) => known41Set.has(t))) p41Score += 10;
      }

      // Check status words (CERRADO, PENDIENTE, TRANSITO, EN MUELLE, ABIERTO)
      if (
        /^(CERRADO|PENDIENTE|ABIERTO|EN TR[AÁ]NSITO|TR[AÁ]NSITO|EN PUERTO|EN MUELLE|DESCARGA|PARTE B|RECIBIDO|COMPLETO|CONCILIADO)/.test(
          val
        )
      ) {
        statusHits++;
      }

      // Check genuine dates
      if (parseOptionalRadarDate(raw)) {
        dateHits++;
      }
    }

    if (impScore > bestImpScore) {
      bestImpScore = impScore;
      bestImpCol = col;
    }
    if (poScore > bestPoScore) {
      bestPoScore = poScore;
      bestPoCol = col;
    }
    if (p41Score > best41Score) {
      best41Score = p41Score;
      best41Col = col;
    }
    if (statusHits > bestStatusHits) {
      bestStatusHits = statusHits;
      bestStatusCol = col;
    }
    if (dateHits > bestDateHits) {
      bestDateHits = dateHits;
      bestDateCol = col;
    }
  }

  if (bestImpCol >= 0 && bestImpScore >= 2) {
    mapping.codeCol = bestImpCol;
  }
  if (bestPoCol >= 0 && bestPoScore >= 2 && mapping.poCol === -1) {
    mapping.poCol = bestPoCol;
  }
  if (best41Col >= 0 && best41Score >= 2 && mapping.pedido41Col === -1) {
    mapping.pedido41Col = best41Col;
  }
  if (bestStatusCol >= 0 && bestStatusHits >= 3 && mapping.statusCol === -1) {
    mapping.statusCol = bestStatusCol;
  }
  if (bestDateCol >= 0 && bestDateHits >= 3 && mapping.etaCol === -1) {
    mapping.etaCol = bestDateCol;
  }

  // If no explicit "Pendientes/Saldo" column exists, but we found `E: und` (totalCol), promote it to pendingCol
  // when there's no `receivedCol` (open rows carry pending units; CERRADO rows evaluate to 0).
  if (mapping.pendingCol === -1 && mapping.totalCol >= 0 && mapping.receivedCol === -1) {
    mapping.pendingCol = mapping.totalCol;
  }

  // 3. Positional fallback ONLY when there was NO header row at all (e.g. quick pasted TSV)
  if (headerRowIndex === -1 && mapping.codeCol === -1 && mapping.poCol === -1) {
    mapping.codeCol = 0;
    if (maxCols >= 2) mapping.pendingCol = 1;
    if (maxCols >= 3) mapping.etaCol = 2;
    if (maxCols >= 4) mapping.statusCol = 3;
    if (maxCols >= 5) mapping.refCol = 4;
  }

  return mapping;
}

export function buildSheetDataset(
  sheetName: string,
  rawMatrix: unknown[][],
  knownContainers: ContainerRecord[] = [],
  forcedHeaderRowIndex?: number
): RadarSheetDataset {
  const nonEmpty = rawMatrix.filter(
    (row) => row && row.some((cell) => String(cell ?? '').trim() !== '')
  );

  // Scan first 25 non-empty rows for the highest-scoring header row
  let headerRowIndex = forcedHeaderRowIndex ?? -1;
  if (forcedHeaderRowIndex === undefined) {
    let bestScore = 0;
    const scanLimit = Math.min(25, nonEmpty.length);
    for (let i = 0; i < scanLimit; i++) {
      const score = scoreHeaderRow(nonEmpty[i]);
      if (score > bestScore && score >= 5) {
        bestScore = score;
        headerRowIndex = i;
      }
    }
  }

  const maxCols = Math.max(
    ...nonEmpty.slice(0, 60).map((r) => r?.length || 0),
    0
  );

  const headers: string[] = [];
  for (let c = 0; c < maxCols; c++) {
    const colLetter = XLSX.utils.encode_col(c);
    const label =
      headerRowIndex >= 0
        ? formatRadarPreviewCell(nonEmpty[headerRowIndex]?.[c])
        : '';
    headers.push(label ? `${colLetter}: ${label}` : `Col ${colLetter}`);
  }

  const sampleValues = computeColumnSamples(nonEmpty, headerRowIndex, maxCols);
  const suggestedMapping = detectColumnsForHeaderRow(
    nonEmpty,
    headerRowIndex,
    knownContainers
  );

  let estimatedContainerMatches = 0;
  if (knownContainers.length > 0 && nonEmpty.length > 0) {
    const tempDs: RadarSheetDataset = {
      sheetName,
      matrix: nonEmpty,
      headerRowIndex,
      headers,
      sampleValues,
      suggestedMapping,
      estimatedContainerMatches: 0,
    };
    const rows = extractRadarRowsWithMapping(tempDs, suggestedMapping);
    const matched = matchRadarRowsToContainers(rows, knownContainers);
    const uniqueIds = new Set(
      matched
        .filter((m) => m.matchedContainer !== null)
        .map((m) => m.matchedContainer!.id)
    );
    estimatedContainerMatches = uniqueIds.size;
  }

  return {
    sheetName,
    matrix: nonEmpty,
    headerRowIndex,
    headers,
    sampleValues,
    suggestedMapping,
    estimatedContainerMatches,
  };
}

export function extractRadarRowsWithMapping(
  dataset: RadarSheetDataset,
  mapping: RadarColumnMapping
): ParsedRadarRow[] {
  const startIdx = dataset.headerRowIndex >= 0 ? dataset.headerRowIndex + 1 : 0;
  const dataRows = dataset.matrix.slice(startIdx);
  const parsed: ParsedRadarRow[] = [];

  const codeHeader =
    mapping.codeCol >= 0
      ? normalizeHeaderText(dataset.headers[mapping.codeCol] || '')
      : '';
  const allowBareNumber =
    !isSkuLikeHeader(codeHeader) &&
    (dataset.headerRowIndex === -1 ||
      codeHeader.includes('imp') ||
      codeHeader.includes('contenedor') ||
      codeHeader.includes('embarque') ||
      codeHeader.includes('carpeta') ||
      codeHeader.includes('ubicac'));

  dataRows.forEach((row, idx) => {
    const getCell = (col: number) =>
      col >= 0 && col < row.length ? row[col] : '';

    const rawCode = mapping.codeCol >= 0 ? String(getCell(mapping.codeCol) ?? '').trim() : '';
    const rawPo = mapping.poCol >= 0 ? String(getCell(mapping.poCol) ?? '').trim() : '';
    const raw41 = mapping.pedido41Col >= 0 ? String(getCell(mapping.pedido41Col) ?? '').trim() : '';

    // Skip totals/summary rows
    const rawUpper = rawCode.toUpperCase();
    if (
      rawUpper === 'TOTAL' ||
      rawUpper.startsWith('TOTAL ') ||
      rawUpper.startsWith('SUBTOTAL') ||
      rawUpper.startsWith('RESUMEN')
    ) {
      return;
    }

    if (!rawCode && !rawPo && !raw41) return;

    const poMatchesInCode = rawCode.match(/\b43\d{6,10}\b/g);
    const p41MatchesInCode = rawCode.match(/\b41\d{6,10}\b/g);

    const normalizedCode = extractRadarImportCode(rawCode, allowBareNumber);
    const poRef = rawPo || (poMatchesInCode ? poMatchesInCode.join(' / ') : '');
    const pedidoNacRef =
      raw41 || (p41MatchesInCode ? p41MatchesInCode.join(' / ') : '');

    const explicitPending =
      mapping.pendingCol >= 0 ? parseRadarNumber(getCell(mapping.pendingCol)) : null;
    const totalNum =
      mapping.totalCol >= 0 ? parseRadarNumber(getCell(mapping.totalCol)) : null;
    const receivedNum =
      mapping.receivedCol >= 0 ? parseRadarNumber(getCell(mapping.receivedCol)) : null;
    const bultosNum =
      mapping.bultosCol >= 0 ? parseRadarNumber(getCell(mapping.bultosCol)) : null;

    const rawStatus =
      mapping.statusCol >= 0 ? String(getCell(mapping.statusCol) ?? '').trim() : '';
    const isClosedRow = isClosedStatusText(rawStatus);

    let finalPending = 0;
    if (isClosedRow && mapping.pendingCol === mapping.totalCol) {
      // When units column is total units (`E: und`) and row is marked CERRADO, open balance is 0
      finalPending = 0;
    } else if (explicitPending !== null) {
      finalPending = explicitPending;
    } else if (totalNum !== null && receivedNum !== null) {
      finalPending = Math.max(0, totalNum - receivedNum);
    } else if (totalNum !== null && !isClosedRow) {
      finalPending = totalNum;
    }

    const eta =
      mapping.etaCol >= 0 ? parseOptionalRadarDate(getCell(mapping.etaCol)) : '';
    const related =
      mapping.relatedCol >= 0
        ? sanitizeSapField(String(getCell(mapping.relatedCol) ?? ''), true)
        : '';
    const ref =
      mapping.refCol >= 0 ? String(getCell(mapping.refCol) ?? '').trim() : '';

    parsed.push({
      rowNumber: startIdx + idx + 1,
      rawIdentifier: rawCode || poRef || pedidoNacRef,
      normalizedCode,
      poRef,
      pedidoNacRef,
      unidadesPendientes: finalPending,
      unidadesTotal: totalNum,
      unidadesRecibidas: receivedNum,
      bultosPendientes: bultosNum,
      eta,
      rawStatus,
      estadoSugerido: inferRadarEstado(rawStatus, finalPending),
      relacionados: related === '-' ? '' : related,
      referencia: ref,
    });
  });

  return parsed;
}

export function parseRadarTextToDataset(
  text: string,
  knownContainers: ContainerRecord[] = []
): RadarWorkbookParseResult {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const delim = detectDelimiter(lines);
  const matrix = lines.map((l) => splitDelimitedLine(l, delim));
  const ds = buildSheetDataset('Tabla pegada', matrix, knownContainers);
  return {
    sheetNames: ['Tabla pegada'],
    selectedSheetName: 'Tabla pegada',
    sheets: { 'Tabla pegada': ds },
  };
}

export async function parseRadarWorkbookDataset(
  file: File,
  knownContainers: ContainerRecord[] = []
): Promise<RadarWorkbookParseResult> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', raw: true });
  const sheets: Record<string, RadarSheetDataset> = {};

  let bestSheetName = wb.SheetNames[0] || '';
  let bestSheetScore = -1;

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const rows = sheetToUnmergedMatrix(ws);
    const ds = buildSheetDataset(name, rows, knownContainers);
    sheets[name] = ds;

    const nameNorm = normalizeHeaderText(name);
    let score = ds.estimatedContainerMatches * 25;
    if (ds.headerRowIndex >= 0) score += 8;
    if (ds.suggestedMapping.codeCol >= 0) score += 6;
    if (ds.suggestedMapping.poCol >= 0) score += 4;
    if (ds.suggestedMapping.pendingCol >= 0) score += 4;
    if (nameNorm.includes('radar') || nameNorm.includes('saldo') || nameNorm.includes('pend')) {
      score += 5;
    }
    if (ds.matrix.length <= 1) score = -1;

    if (score > bestSheetScore) {
      bestSheetScore = score;
      bestSheetName = name;
    }
  }

  return {
    sheetNames: wb.SheetNames,
    selectedSheetName: bestSheetName,
    sheets,
  };
}

export function parseRadarPastedText(text: string): ParsedRadarRow[] {
  const wb = parseRadarTextToDataset(text);
  const ds = wb.sheets[wb.selectedSheetName];
  return ds ? extractRadarRowsWithMapping(ds, ds.suggestedMapping) : [];
}

export async function parseRadarWorkbookFile(
  file: File
): Promise<ParsedRadarRow[]> {
  const wb = await parseRadarWorkbookDataset(file);
  const ds = wb.sheets[wb.selectedSheetName];
  return ds ? extractRadarRowsWithMapping(ds, ds.suggestedMapping) : [];
}

function getSplitBase(code: string): string | null {
  const m = code.trim().toUpperCase().match(/^(IMP-\d{2,4})(?:-([1-9]\d?))?$/);
  if (!m) return null;
  if (m[2] && Number(m[2]) > 20) return null;
  return m[1];
}

export function matchRadarRowsToContainers(
  radarRows: ParsedRadarRow[],
  containers: ContainerRecord[]
): RadarMatchResult[] {
  return radarRows.map((row) => {
    // 1. Exact IMP match
    if (row.normalizedCode) {
      const exact = containers.find(
        (c) => c.contenedor.trim().toUpperCase() === row.normalizedCode
      );
      if (exact) {
        return { radarRow: row, matchedContainer: exact, matchReason: 'IMP' };
      }

      // 2. Base IMP match ONLY for genuine split-shipment codes (IMP-201 <-> IMP-201-1)
      const baseQuery = getSplitBase(row.normalizedCode);
      if (baseQuery) {
        const baseMatch = containers.find(
          (c) => getSplitBase(c.contenedor) === baseQuery
        );
        if (baseMatch) {
          return {
            radarRow: row,
            matchedContainer: baseMatch,
            matchReason: 'IMP_BASE',
          };
        }
      }
    }

    // 3. PO 43... match
    if (row.poRef) {
      const poTokens = row.poRef.match(/\b43\d{6,10}\b/g) || [];
      if (poTokens.length > 0) {
        const poMatch = containers.find((c) =>
          poTokens.some((tok) => c.po.includes(tok))
        );
        if (poMatch) {
          return { radarRow: row, matchedContainer: poMatch, matchReason: 'PO' };
        }
      }
    }

    // 4. Pedido Nac. 41... match
    if (row.pedidoNacRef) {
      const p41Tokens = row.pedidoNacRef.match(/\b41\d{6,10}\b/g) || [];
      if (p41Tokens.length > 0) {
        const p41Match = containers.find((c) =>
          p41Tokens.some((tok) => c.pedidoNac.includes(tok))
        );
        if (p41Match) {
          return {
            radarRow: row,
            matchedContainer: p41Match,
            matchReason: 'PEDIDO_41',
          };
        }
      }
    }

    return { radarRow: row, matchedContainer: null, matchReason: null };
  });
}

const MATCH_PRIORITY: Record<'IMP' | 'IMP_BASE' | 'PO' | 'PEDIDO_41', number> = {
  IMP: 1,
  IMP_BASE: 2,
  PO: 3,
  PEDIDO_41: 4,
};

export function aggregateRadarMatches(
  results: RadarMatchResult[]
): {
  matchedContainers: AggregatedContainerMatch[];
  unmatchedGroups: AggregatedUnmatchedGroup[];
} {
  const containerMap = new Map<
    string,
    {
      container: ContainerRecord;
      matchReason: 'IMP' | 'IMP_BASE' | 'PO' | 'PEDIDO_41';
      rows: ParsedRadarRow[];
    }
  >();

  const unmatchedMap = new Map<string, ParsedRadarRow[]>();

  for (const res of results) {
    if (res.matchedContainer && res.matchReason) {
      const id = res.matchedContainer.id;
      const existing = containerMap.get(id);
      if (existing) {
        existing.rows.push(res.radarRow);
        if (MATCH_PRIORITY[res.matchReason] < MATCH_PRIORITY[existing.matchReason]) {
          existing.matchReason = res.matchReason;
        }
      } else {
        containerMap.set(id, {
          container: res.matchedContainer,
          matchReason: res.matchReason,
          rows: [res.radarRow],
        });
      }
    } else {
      const key =
        res.radarRow.normalizedCode ||
        res.radarRow.poRef ||
        res.radarRow.pedidoNacRef ||
        res.radarRow.rawIdentifier;
      if (!key) continue;
      const list = unmatchedMap.get(key) || [];
      list.push(res.radarRow);
      unmatchedMap.set(key, list);
    }
  }

  const matchedContainers: AggregatedContainerMatch[] = [];
  for (const { container, matchReason, rows } of containerMap.values()) {
    const pendingSum = rows.reduce((acc, r) => acc + r.unidadesPendientes, 0);
    const pendingLines = rows.filter((r) => r.unidadesPendientes > 0);

    const hasTotal = rows.some((r) => r.unidadesTotal !== null);
    const totalSum = hasTotal
      ? rows.reduce((acc, r) => acc + (r.unidadesTotal ?? 0), 0)
      : null;

    const hasRecib = rows.some((r) => r.unidadesRecibidas !== null);
    const recibSum = hasRecib
      ? rows.reduce((acc, r) => acc + (r.unidadesRecibidas ?? 0), 0)
      : null;

    const hasBultos = rows.some((r) => r.bultosPendientes !== null);
    const bultosSum = hasBultos
      ? rows.reduce((acc, r) => acc + (r.bultosPendientes ?? 0), 0)
      : null;

    const candidateEtas = (pendingLines.length > 0 ? pendingLines : rows)
      .map((r) => r.eta)
      .filter(Boolean)
      .sort();
    const eta = candidateEtas[0] || '';

    const uniqueRel = Array.from(
      new Set(
        rows
          .flatMap((r) => r.relacionados.split('/').map((s) => s.trim()))
          .filter((s) => s && s !== '-')
      )
    ).join(' / ');

    const uniqueRefs = Array.from(
      new Set(
        (pendingLines.length > 0 ? pendingLines : rows)
          .map((r) => r.referencia.trim())
          .filter(Boolean)
      )
    )
      .slice(0, 2)
      .join(' · ');

    const uniqueRawIds = Array.from(
      new Set(rows.map((r) => r.rawIdentifier).filter(Boolean))
    ).slice(0, 3);

    const statusSource =
      pendingLines.find((r) => r.rawStatus)?.rawStatus ||
      rows.find((r) => r.rawStatus)?.rawStatus ||
      '';
    const estadoSugerido = inferRadarEstado(statusSource, pendingSum);

    matchedContainers.push({
      container,
      matchReason,
      matchedLinesCount: rows.length,
      pendingLinesCount: pendingLines.length,
      matchedRawIdentifiers: uniqueRawIds,
      unidadesPendientes: pendingSum,
      unidadesTotal: totalSum,
      unidadesRecibidas: recibSum,
      bultosPendientes: bultosSum,
      eta,
      estadoSugerido,
      relacionados: uniqueRel,
      referencia: uniqueRefs,
    });
  }

  matchedContainers.sort(
    (a, b) =>
      b.unidadesPendientes - a.unidadesPendientes ||
      a.container.numero - b.container.numero
  );

  const unmatchedGroups: AggregatedUnmatchedGroup[] = [];
  for (const [key, rows] of unmatchedMap.entries()) {
    const first = rows[0];
    const pendingSum = rows.reduce((acc, r) => acc + r.unidadesPendientes, 0);
    const hasTotal = rows.some((r) => r.unidadesTotal !== null);
    const totalSum = hasTotal
      ? rows.reduce((acc, r) => acc + (r.unidadesTotal ?? 0), 0)
      : null;
    const hasBultos = rows.some((r) => r.bultosPendientes !== null);
    const bultosSum = hasBultos
      ? rows.reduce((acc, r) => acc + (r.bultosPendientes ?? 0), 0)
      : null;

    const candidateEtas = rows
      .map((r) => r.eta)
      .filter(Boolean)
      .sort();

    const uniqueRel = Array.from(
      new Set(
        rows
          .flatMap((r) => r.relacionados.split('/').map((s) => s.trim()))
          .filter((s) => s && s !== '-')
      )
    ).join(' / ');

    const uniqueRef = Array.from(
      new Set(rows.map((r) => r.referencia.trim()).filter(Boolean))
    )
      .slice(0, 2)
      .join(' · ');

    const isValidImportCode = Boolean(first.normalizedCode);
    const statusSource = rows.find((r) => r.rawStatus)?.rawStatus || '';

    unmatchedGroups.push({
      key,
      displayCode: first.normalizedCode || first.rawIdentifier,
      isValidImportCode,
      linesCount: rows.length,
      unidadesPendientes: pendingSum,
      unidadesTotal: totalSum,
      bultosPendientes: bultosSum,
      poRef: Array.from(new Set(rows.map((r) => r.poRef).filter(Boolean)))
        .slice(0, 4)
        .join(' / '),
      pedidoNacRef: Array.from(new Set(rows.map((r) => r.pedidoNacRef).filter(Boolean)))
        .slice(0, 2)
        .join(' / '),
      eta: candidateEtas[0] || '',
      estadoSugerido: inferRadarEstado(statusSource, pendingSum),
      relacionados: uniqueRel,
      referencia: uniqueRef,
    });
  }

  unmatchedGroups.sort(
    (a, b) =>
      Number(b.isValidImportCode) - Number(a.isValidImportCode) ||
      b.unidadesPendientes - a.unidadesPendientes
  );

  return { matchedContainers, unmatchedGroups };
}
