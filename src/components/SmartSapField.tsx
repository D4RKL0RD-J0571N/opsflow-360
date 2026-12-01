import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ClipboardPaste, Copy, Link2, Plus, Sparkles, Trash2, X } from 'lucide-react';
import {
  extractAllSapFieldsFromText,
  extractEwmTokens,
  extractHuTokens,
  extractPedido41Tokens,
  extractRelatedContainerCodes,
  extractSapSingleToken,
  extractVl31nTokens,
  formatPoList,
  parseSapDeliveryLinks,
  sanitizePairedSapList,
  serializeSapDeliveryLinks,
  SmartSapFieldKind,
} from '../lib/workflowEngine';

interface SmartSapFieldProps {
  kind: SmartSapFieldKind;
  label: string;
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
}

const FIELD_META: Record<
  SmartSapFieldKind,
  {
    defaultPlaceholder: string;
    shortPrefix?: string;
    shortTargetLen?: number;
    validate: (val: string) => { state: 'empty' | 'ok' | 'warn'; hint: string };
  }
> = {
  pedido41: {
    defaultPlaceholder: '4100002350 (o escribe últimos 4 díg.)',
    shortPrefix: '41',
    shortTargetLen: 10,
    validate: (val) => {
      if (!val || val === '-') return { state: 'empty', hint: '' };
      if (/^41\d{8}$/.test(val)) return { state: 'ok', hint: 'Pedido 41 válido' };
      if (/^41\d{7,9}$/.test(val)) return { state: 'ok', hint: `${val.length} díg.` };
      return { state: 'warn', hint: 'Esperado 410000... (10 díg.)' };
    },
  },
  vl31n: {
    defaultPlaceholder: '180061190 (o últimos 5 díg.)',
    shortPrefix: '18',
    shortTargetLen: 9,
    validate: (val) => {
      if (!val || val === '-') return { state: 'empty', hint: '' };
      if (/^18\d{7,8}$/.test(val)) return { state: 'ok', hint: 'VL31N válida' };
      return { state: 'warn', hint: 'Esperado 1800... (9–10 díg.)' };
    },
  },
  ewm: {
    defaultPlaceholder: '41650',
    validate: (val) => {
      if (!val || val === '-') return { state: 'empty', hint: '' };
      if (/^\d{4,7}$/.test(val)) return { state: 'ok', hint: 'Tarea EWM' };
      return { state: 'warn', hint: 'Usualmente 5 dígitos' };
    },
  },
  hu: {
    defaultPlaceholder: '112345678005845999 (18 dígitos)',
    validate: (val) => {
      if (!val || val === '-') return { state: 'empty', hint: '' };
      if (/[eE][+-]?\d+/.test(val)) {
        return { state: 'warn', hint: 'Notación científica (E+17)' };
      }
      const len = val.replace(/\D/g, '').length;
      if (/^\d{18}$/.test(val)) return { state: 'ok', hint: '18/18 díg.' };
      return { state: 'warn', hint: `${len}/18 díg.` };
    },
  },
};

export const SmartSapField: React.FC<SmartSapFieldProps> = ({
  kind,
  label,
  value,
  onChange,
  placeholder,
}) => {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const meta = FIELD_META[kind];
  const displayValue = value === '-' ? '' : value;
  const validation = meta.validate(displayValue.trim());

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback((prev) => (prev === msg ? null : prev)), 2400);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (!pasted) return;
    const res = extractSapSingleToken(pasted, kind);
    if (res.warning) {
      e.preventDefault();
      showTempFeedback(res.warning);
      return;
    }
    if (res.extracted && res.value) {
      e.preventDefault();
      onChange(res.value);
      showTempFeedback(`Extraído automáticamente: ${res.value}`);
    }
  };

  const handleBlur = () => {
    if (!displayValue.trim()) return;
    const res = extractSapSingleToken(displayValue, kind);
    if (!res.warning && res.extracted && res.value) {
      onChange(res.value);
    }
  };

  const handleCopy = async () => {
    if (!displayValue.trim()) return;
    try {
      await navigator.clipboard.writeText(displayValue.trim());
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Ignore clipboard failure
    }
  };

  // Short-code completion shortcut (e.g. "2350" -> "4100002350", "61190" -> "180061190")
  const shortSuggestion = useMemo(() => {
    if (!meta.shortPrefix || !meta.shortTargetLen) return null;
    const clean = displayValue.trim();
    if (!/^\d{4,6}$/.test(clean)) return null;
    if (clean.startsWith(meta.shortPrefix)) return null;
    const bodyLen = meta.shortTargetLen - meta.shortPrefix.length;
    if (clean.length > bodyLen) return null;
    return `${meta.shortPrefix}${clean.padStart(bodyLen, '0')}`;
  }, [displayValue, meta.shortPrefix, meta.shortTargetLen]);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-slate-700 dark:text-slate-300">
          {label}
        </span>
        {validation.hint && (
          <span
            className={`font-mono text-[10px] font-medium tabular-nums ${
              validation.state === 'ok'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {validation.hint}
          </span>
        )}
      </div>

      <div className="flex items-center rounded-md border border-slate-300 bg-white focus-within:border-blue-600 dark:border-slate-700 dark:bg-slate-950">
        <input
          type="text"
          value={displayValue}
          onChange={(e) => onChange(e.target.value)}
          onPaste={handlePaste}
          onBlur={handleBlur}
          placeholder={placeholder || meta.defaultPlaceholder}
          className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-500 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400 tabular-nums"
        />
        {displayValue && (
          <div className="flex items-center gap-0.5 pr-1.5">
            <button
              type="button"
              onClick={handleCopy}
              title={`Copiar ${label}`}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label={`Copiar ${label}`}
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-600" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onChange('')}
              title={`Limpiar ${label}`}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-red-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-red-400"
              aria-label={`Limpiar ${label}`}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {shortSuggestion && (
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>¿Completar código SAP?</span>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onChange(shortSuggestion);
              showTempFeedback(`Completado a ${shortSuggestion}`);
            }}
            className="font-mono font-semibold text-blue-700 hover:underline dark:text-blue-400"
          >
            Usar {shortSuggestion}
          </button>
        </div>
      )}

      {feedback && (
        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          {feedback}
        </div>
      )}
    </div>
  );
};

interface Pedido41ListEditorProps {
  /** Stored string value (e.g. "4100002350" or "4100002350 / 4100002351" or "-" or "") */
  value: string;
  /** Emits normalized storage string ("4100002350 / 4100002351" or "") */
  onChange: (nextValue: string) => void;
  label?: string;
  placeholder?: string;
  compact?: boolean;
}

/**
 * Multi-value smart editor for Pedido Nacionalización (41...):
 * effortless when entering a single 41 code (normal case) and supports adding
 * multiple 41 codes without manual '/' separators (matching PoListEditor UX).
 */
export const Pedido41ListEditor: React.FC<Pedido41ListEditorProps> = ({
  value,
  onChange,
  label = 'Pedido Nac. (41...)',
  placeholder = '4100002350 (o últimos 4 díg., Enter para agregar otro)',
  compact = false,
}) => {
  const [draft, setDraft] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const pedidoList = useMemo(() => {
    if (!value || value === '-') return [];
    return value
      .split(/[\s,;|/\n\r\t]+/)
      .map((s) => s.trim())
      .filter((s) => s && s !== '-');
  }, [value]);

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback((prev) => (prev === msg ? null : prev)), 2500);
  };

  const commitTokens = (rawInput: string, showCountMsg = false) => {
    const extracted = extractPedido41Tokens(rawInput);
    if (extracted.length === 0) return;

    const existingSet = new Set(pedidoList);
    const added: string[] = [];
    const merged = [...pedidoList];

    for (const tok of extracted) {
      if (!existingSet.has(tok)) {
        existingSet.add(tok);
        merged.push(tok);
        added.push(tok);
      }
    }

    onChange(merged.length > 0 ? formatPoList(merged) : '');
    setDraft('');

    if (showCountMsg || added.length > 1) {
      if (added.length > 0) {
        showTempFeedback(
          added.length === 1
            ? `Pedido ${added[0]} agregado.`
            : `${added.length} pedidos 41... detectados y agregados automáticamente.`
        );
      } else {
        showTempFeedback('Los pedidos 41... pegados ya estaban en la lista.');
      }
    }
  };

  const handleRemove = (codeToRemove: string) => {
    const next = pedidoList.filter((p) => p !== codeToRemove);
    onChange(next.length > 0 ? formatPoList(next) : '');
  };

  const handleClearAll = () => {
    onChange('');
    setDraft('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      e.key === 'Enter' ||
      e.key === ',' ||
      e.key === ';' ||
      e.key === '/' ||
      e.key === 'Tab'
    ) {
      if (draft.trim()) {
        e.preventDefault();
        commitTokens(draft);
      }
    } else if (e.key === 'Backspace' && !draft && pedidoList.length > 0) {
      handleRemove(pedidoList[pedidoList.length - 1]);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text) return;
    const detected41 = text.match(/\b41\d{7,9}\b/g);
    const hasMultiDelims = /[\n\r\t,;/|]/.test(text) || text.trim().includes(' ');
    if ((detected41 && detected41.length >= 1) || hasMultiDelims) {
      e.preventDefault();
      commitTokens(text, true);
    }
  };

  const handleCopy = async () => {
    if (pedidoList.length === 0) return;
    try {
      await navigator.clipboard.writeText(pedidoList.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  // Short 4-5 digit shortcut (e.g. "2350" -> "4100002350")
  const cleanDraft = draft.trim();
  const shortNumericDraft =
    /^\d{4,6}$/.test(cleanDraft) && !cleanDraft.startsWith('41')
      ? `41${cleanDraft.padStart(8, '0')}`
      : null;

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-slate-700 dark:text-slate-300">
          {label}
          {pedidoList.length > 0 && (
            <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400 tabular-nums">
              · {pedidoList.length} {pedidoList.length === 1 ? 'código' : 'códigos'}
            </span>
          )}
        </span>
        {pedidoList.length > 0 && (
          <div className="flex items-center gap-2.5 text-[11px]">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>{pedidoList.length > 1 ? 'Copiar lista' : 'Copiar'}</span>
                </>
              )}
            </button>
            {pedidoList.length > 1 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex items-center gap-0.5 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 whitespace-nowrap"
                title="Quitar todos los pedidos 41..."
              >
                <Trash2 className="h-3 w-3" />
                <span>Limpiar</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div
        className={`rounded-md border border-slate-300 bg-white focus-within:border-blue-600 dark:border-slate-700 dark:bg-slate-950 ${
          compact ? 'p-1.5' : 'p-2'
        }`}
      >
        {pedidoList.length > 0 && (
          <div className="mb-1.5 flex flex-wrap gap-1.5">
            {pedidoList.map((code) => {
              const isStandard41 = /^41\d{7,9}$/.test(code);
              return (
                <span
                  key={code}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs tabular-nums ${
                    isStandard41
                      ? 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                      : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                  }`}
                >
                  <span>{code}</span>
                  <button
                    type="button"
                    onClick={() => handleRemove(code)}
                    className="ml-0.5 rounded p-0.5 text-slate-500 hover:bg-slate-200/80 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    aria-label={`Quitar Pedido ${code}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onBlur={() => {
              if (draft.trim()) commitTokens(draft);
            }}
            placeholder={
              pedidoList.length > 0
                ? 'Agregar otro 41... (opcional, Enter)'
                : placeholder
            }
            className="min-w-0 flex-1 bg-transparent px-1 py-0.5 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-500 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400 tabular-nums"
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onMouseDown={(e) => {
              e.preventDefault();
              commitTokens(draft);
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-600 dark:hover:bg-blue-950/70 dark:hover:text-blue-200 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            <span>Agregar</span>
          </button>
        </div>
      </div>

      {shortNumericDraft && (
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>¿Completar código 41...?</span>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              commitTokens(shortNumericDraft, true);
            }}
            className="font-mono font-semibold text-blue-700 hover:underline dark:text-blue-400"
          >
            Agregar como {shortNumericDraft}
          </button>
        </div>
      )}

      {feedback && (
        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          {feedback}
        </div>
      )}
    </div>
  );
};

interface EntregaVl31nListEditorProps {
  /** Stored string value (e.g. "180061513" or "180061513 / 180061514" or "-" or "") */
  value: string;
  /** Emits normalized storage string ("180061513 / 180061514" or "") */
  onChange: (nextValue: string) => void;
  label?: string;
  placeholder?: string;
  compact?: boolean;
}

/**
 * Multi-value smart editor for Entrega Entrante VL31N (18...):
 * supports single delivery (common case) and multiple deliveries (e.g. 1 per Pedido 41...)
 * with chip UX, paste detection, and 5-digit autocomplete.
 */
export const EntregaVl31nListEditor: React.FC<EntregaVl31nListEditorProps> = ({
  value,
  onChange,
  label = 'Entrega VL31N (18...)',
  placeholder = '180061513 (o últimos 5 díg., Enter para agregar otra)',
  compact = false,
}) => {
  const [draft, setDraft] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const deliveryList = useMemo(() => {
    if (!value || value === '-') return [];
    return value
      .split(/[\s,;|/\n\r\t]+/)
      .map((s) => s.trim())
      .filter((s) => s && s !== '-');
  }, [value]);

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback((prev) => (prev === msg ? null : prev)), 2500);
  };

  const commitTokens = (rawInput: string, showCountMsg = false) => {
    const extracted = extractVl31nTokens(rawInput);
    if (extracted.length === 0) return;

    const existingSet = new Set(deliveryList);
    const added: string[] = [];
    const merged = [...deliveryList];

    for (const tok of extracted) {
      if (!existingSet.has(tok)) {
        existingSet.add(tok);
        merged.push(tok);
        added.push(tok);
      }
    }

    onChange(merged.length > 0 ? formatPoList(merged) : '');
    setDraft('');

    if (showCountMsg || added.length > 1) {
      if (added.length > 0) {
        showTempFeedback(
          added.length === 1
            ? `Entrega ${added[0]} agregada.`
            : `${added.length} entregas 18... detectadas y agregadas automáticamente.`
        );
      } else {
        showTempFeedback('Las entregas 18... pegadas ya estaban en la lista.');
      }
    }
  };

  const handleRemove = (codeToRemove: string) => {
    const next = deliveryList.filter((d) => d !== codeToRemove);
    onChange(next.length > 0 ? formatPoList(next) : '');
  };

  const handleClearAll = () => {
    onChange('');
    setDraft('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      e.key === 'Enter' ||
      e.key === ',' ||
      e.key === ';' ||
      e.key === '/' ||
      e.key === 'Tab'
    ) {
      if (draft.trim()) {
        e.preventDefault();
        commitTokens(draft);
      }
    } else if (e.key === 'Backspace' && !draft && deliveryList.length > 0) {
      handleRemove(deliveryList[deliveryList.length - 1]);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text) return;
    const detected18 = text.match(/\b18\d{7,9}\b/g);
    const hasMultiDelims = /[\n\r\t,;/|]/.test(text) || text.trim().includes(' ');
    if ((detected18 && detected18.length >= 1) || hasMultiDelims) {
      e.preventDefault();
      commitTokens(text, true);
    }
  };

  const handleCopy = async () => {
    if (deliveryList.length === 0) return;
    try {
      await navigator.clipboard.writeText(deliveryList.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  // Short 5-6 digit shortcut (e.g. "61513" -> "180061513")
  const cleanDraft = draft.trim();
  const shortNumericDraft =
    /^\d{5,6}$/.test(cleanDraft) && !cleanDraft.startsWith('18')
      ? `18${cleanDraft.padStart(7, '0')}`
      : null;

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-slate-700 dark:text-slate-300">
          {label}
          {deliveryList.length > 0 && (
            <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400 tabular-nums">
              · {deliveryList.length} {deliveryList.length === 1 ? 'entrega' : 'entregas'}
            </span>
          )}
        </span>
        {deliveryList.length > 0 && (
          <div className="flex items-center gap-2.5 text-[11px]">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>{deliveryList.length > 1 ? 'Copiar lista' : 'Copiar'}</span>
                </>
              )}
            </button>
            {deliveryList.length > 1 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex items-center gap-0.5 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 whitespace-nowrap"
                title="Quitar todas las entregas 18..."
              >
                <Trash2 className="h-3 w-3" />
                <span>Limpiar</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div
        className={`rounded-md border border-slate-300 bg-white focus-within:border-blue-600 dark:border-slate-700 dark:bg-slate-950 ${
          compact ? 'p-1.5' : 'p-2'
        }`}
      >
        {deliveryList.length > 0 && (
          <div className="mb-1.5 flex flex-wrap gap-1.5">
            {deliveryList.map((code) => {
              const isStandard18 = /^18\d{7,9}$/.test(code);
              return (
                <span
                  key={code}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs tabular-nums ${
                    isStandard18
                      ? 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                      : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                  }`}
                >
                  <span>{code}</span>
                  <button
                    type="button"
                    onClick={() => handleRemove(code)}
                    className="ml-0.5 rounded p-0.5 text-slate-500 hover:bg-slate-200/80 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    aria-label={`Quitar Entrega ${code}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onBlur={() => {
              if (draft.trim()) commitTokens(draft);
            }}
            placeholder={
              deliveryList.length > 0
                ? 'Agregar otra 18... (opcional, Enter)'
                : placeholder
            }
            className="min-w-0 flex-1 bg-transparent px-1 py-0.5 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-500 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400 tabular-nums"
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onMouseDown={(e) => {
              e.preventDefault();
              commitTokens(draft);
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-600 dark:hover:bg-blue-950/70 dark:hover:text-blue-200 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            <span>Agregar</span>
          </button>
        </div>
      </div>

      {shortNumericDraft && (
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>¿Completar entrega 18...?</span>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              commitTokens(shortNumericDraft, true);
            }}
            className="font-mono font-semibold text-blue-700 hover:underline dark:text-blue-400"
          >
            Agregar como {shortNumericDraft}
          </button>
        </div>
      )}

      {feedback && (
        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          {feedback}
        </div>
      )}
    </div>
  );
};

interface DocEwmListEditorProps {
  /** Stored string value (e.g. "41740" or "41740 / 41741" or "-" or "") */
  value: string;
  /** Emits normalized storage string ("41740 / 41741" or "") */
  onChange: (nextValue: string) => void;
  label?: string;
  placeholder?: string;
  compact?: boolean;
}

/**
 * Multi-value smart editor for Doc. Entrega / Tarea Almacén EWM (e.g. 41740):
 * supports single or multiple EWM task numbers (e.g. 1 per VL31N delivery).
 */
export const DocEwmListEditor: React.FC<DocEwmListEditorProps> = ({
  value,
  onChange,
  label = 'Tarea Alm. EWM (41...)',
  placeholder = 'Ej. 41740 (Enter para agregar otra)',
  compact = false,
}) => {
  const [draft, setDraft] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const ewmList = useMemo(() => {
    if (!value || value === '-') return [];
    return value
      .split(/[\s,;|/\n\r\t]+/)
      .map((s) => s.trim())
      .filter((s) => s && s !== '-');
  }, [value]);

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback((prev) => (prev === msg ? null : prev)), 2500);
  };

  const commitTokens = (rawInput: string, showCountMsg = false) => {
    const extracted = extractEwmTokens(rawInput);
    if (extracted.length === 0) return;

    const existingSet = new Set(ewmList);
    const added: string[] = [];
    const merged = [...ewmList];

    for (const tok of extracted) {
      if (!existingSet.has(tok)) {
        existingSet.add(tok);
        merged.push(tok);
        added.push(tok);
      }
    }

    onChange(merged.length > 0 ? formatPoList(merged) : '');
    setDraft('');

    if (showCountMsg || added.length > 1) {
      if (added.length > 0) {
        showTempFeedback(
          added.length === 1
            ? `Doc. EWM ${added[0]} agregado.`
            : `${added.length} docs EWM detectados y agregados automáticamente.`
        );
      } else {
        showTempFeedback('Los docs EWM pegados ya estaban en la lista.');
      }
    }
  };

  const handleRemove = (codeToRemove: string) => {
    const next = ewmList.filter((d) => d !== codeToRemove);
    onChange(next.length > 0 ? formatPoList(next) : '');
  };

  const handleClearAll = () => {
    onChange('');
    setDraft('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      e.key === 'Enter' ||
      e.key === ',' ||
      e.key === ';' ||
      e.key === '/' ||
      e.key === 'Tab'
    ) {
      if (draft.trim()) {
        e.preventDefault();
        commitTokens(draft);
      }
    } else if (e.key === 'Backspace' && !draft && ewmList.length > 0) {
      handleRemove(ewmList[ewmList.length - 1]);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text) return;
    const hasMultiDelims = /[\n\r\t,;/|]/.test(text) || text.trim().includes(' ');
    const hasDigits = /\d{4,8}/.test(text);
    if (hasMultiDelims || hasDigits) {
      e.preventDefault();
      commitTokens(text, true);
    }
  };

  const handleCopy = async () => {
    if (ewmList.length === 0) return;
    try {
      await navigator.clipboard.writeText(ewmList.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-slate-700 dark:text-slate-300">
          {label}
          {ewmList.length > 0 && (
            <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400 tabular-nums">
              · {ewmList.length} {ewmList.length === 1 ? 'doc' : 'docs'}
            </span>
          )}
        </span>
        {ewmList.length > 0 && (
          <div className="flex items-center gap-2.5 text-[11px]">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>{ewmList.length > 1 ? 'Copiar lista' : 'Copiar'}</span>
                </>
              )}
            </button>
            {ewmList.length > 1 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex items-center gap-0.5 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 whitespace-nowrap"
                title="Quitar todos los docs EWM"
              >
                <Trash2 className="h-3 w-3" />
                <span>Limpiar</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div
        className={`rounded-md border border-slate-300 bg-white focus-within:border-blue-600 dark:border-slate-700 dark:bg-slate-950 ${
          compact ? 'p-1.5' : 'p-2'
        }`}
      >
        {ewmList.length > 0 && (
          <div className="mb-1.5 flex flex-wrap gap-1.5">
            {ewmList.map((code) => {
              const isStandardEwm = /^\d{4,8}$/.test(code);
              return (
                <span
                  key={code}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs tabular-nums ${
                    isStandardEwm
                      ? 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                      : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                  }`}
                >
                  <span>{code}</span>
                  <button
                    type="button"
                    onClick={() => handleRemove(code)}
                    className="ml-0.5 rounded p-0.5 text-slate-500 hover:bg-slate-200/80 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    aria-label={`Quitar Doc. EWM ${code}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onBlur={() => {
              if (draft.trim()) commitTokens(draft);
            }}
            placeholder={
              ewmList.length > 0
                ? 'Agregar otro EWM... (opcional, Enter)'
                : placeholder
            }
            className="min-w-0 flex-1 bg-transparent px-1 py-0.5 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-500 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400 tabular-nums"
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onMouseDown={(e) => {
              e.preventDefault();
              commitTokens(draft);
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-600 dark:hover:bg-blue-950/70 dark:hover:text-blue-200 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            <span>Agregar</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          {feedback}
        </div>
      )}
    </div>
  );
};

interface SapDeliveriesEditorProps {
  entregaVl31n: string;
  docEntregaEwm: string;
  hu: string;
  pedidoNac?: string;
  onChange: (nextVl31n: string, nextEwm: string, nextHu: string) => void;
  compact?: boolean;
}

interface DeliveryRowState {
  id: string;
  vl31n: string;
  ewm: string;
  hu: string;
}

/**
 * Linked 1-to-1-to-1 editor for Entregas Entrantes VL31N (18...) <-> Docs EWM (41740...) <-> UM / HU (18 dígitos):
 * every EWM document and 18-digit HU stays explicitly bound to its corresponding 18... delivery
 * (and hints the matching Pedido 41... when a container has 2+ Pedidos 41).
 */
export const SapDeliveriesEditor: React.FC<SapDeliveriesEditorProps> = ({
  entregaVl31n,
  docEntregaEwm,
  hu,
  pedidoNac,
  onChange,
  compact = false,
}) => {
  const rowSeqRef = useRef(1);
  const makeRow = (vl31n = '', ewm = '', huVal = ''): DeliveryRowState => ({
    id: `deliv-${rowSeqRef.current++}`,
    vl31n,
    ewm,
    hu: huVal,
  });

  const buildRowsFromProps = (
    vl: string,
    ewm: string,
    huStr: string
  ): DeliveryRowState[] => {
    const parsed = parseSapDeliveryLinks(vl, ewm, huStr);
    if (parsed.length === 0) return [makeRow('', '', '')];
    return parsed.map((p) => makeRow(p.vl31n, p.ewm, p.hu));
  };

  const [rows, setRows] = useState<DeliveryRowState[]>(() =>
    buildRowsFromProps(entregaVl31n, docEntregaEwm, hu)
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [huSciWarning, setHuSciWarning] = useState<string | null>(null);

  const pedido41List = useMemo(() => {
    if (!pedidoNac || pedidoNac === '-') return [];
    return pedidoNac
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s && s !== '-');
  }, [pedidoNac]);

  // Sync external updates (e.g. SmartSapBlockPaste or switching container)
  useEffect(() => {
    const currentSerialized = serializeSapDeliveryLinks(rows);
    const incomingVl = sanitizePairedSapList(entregaVl31n);
    const incomingEwm = sanitizePairedSapList(docEntregaEwm);
    const incomingHu = sanitizePairedSapList(hu);
    if (
      currentSerialized.entregaVl31n !== incomingVl ||
      currentSerialized.docEntregaEwm !== incomingEwm ||
      currentSerialized.hu !== incomingHu
    ) {
      setRows(buildRowsFromProps(entregaVl31n, docEntregaEwm, hu));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entregaVl31n, docEntregaEwm, hu]);

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback((prev) => (prev === msg ? null : prev)), 2500);
  };

  const emitRows = (nextRows: DeliveryRowState[]) => {
    const safeRows = nextRows.length > 0 ? nextRows : [makeRow('', '', '')];
    setRows(safeRows);
    const serialized = serializeSapDeliveryLinks(safeRows);
    onChange(
      serialized.entregaVl31n === '-' ? '' : serialized.entregaVl31n,
      serialized.docEntregaEwm === '-' ? '' : serialized.docEntregaEwm,
      serialized.hu === '-' ? '' : serialized.hu
    );
  };

  const handleRowFieldChange = (
    idx: number,
    field: 'vl31n' | 'ewm' | 'hu',
    rawVal: string
  ) => {
    if (field === 'hu') {
      setHuSciWarning(
        /[eE][+-]?\d+/.test(rawVal)
          ? 'Detectada notación científica de Excel (E+17). Copia el HU directo desde SAP EWM (18 dígitos).'
          : null
      );
    }
    const next = rows.map((r, i) => (i === idx ? { ...r, [field]: rawVal } : r));
    emitRows(next);
  };

  const handleRowPaste = (
    idx: number,
    field: 'vl31n' | 'ewm' | 'hu',
    e: React.ClipboardEvent<HTMLInputElement>
  ) => {
    const text = e.clipboardData.getData('text');
    if (!text) return;

    let tokens: string[] = [];
    if (field === 'vl31n') {
      tokens = extractVl31nTokens(text);
    } else if (field === 'ewm') {
      tokens = extractEwmTokens(text);
    } else {
      const res = extractHuTokens(text);
      if (res.scientificWarning) {
        setHuSciWarning(
          'Detectada notación científica de Excel (E+17). Copia el HU directo desde SAP EWM (18 dígitos).'
        );
      } else {
        setHuSciWarning(null);
      }
      tokens = res.tokens;
    }
    if (tokens.length === 0) return;

    e.preventDefault();
    const next = [...rows];
    tokens.forEach((tok, offset) => {
      const targetIdx = idx + offset;
      if (targetIdx < next.length) {
        next[targetIdx] = { ...next[targetIdx], [field]: tok };
      } else {
        next.push(
          field === 'vl31n'
            ? makeRow(tok, '', '')
            : field === 'ewm'
              ? makeRow('', tok, '')
              : makeRow('', '', tok)
        );
      }
    });
    emitRows(next);
    if (tokens.length > 1) {
      showTempFeedback(
        field === 'vl31n'
          ? `${tokens.length} entregas 18... distribuidas en filas vinculadas.`
          : field === 'ewm'
            ? `${tokens.length} docs EWM distribuidos en filas vinculadas.`
            : `${tokens.length} HUs (18 díg.) distribuidos en filas vinculadas.`
      );
    }
  };

  const handleAddRow = () => {
    setRows((prev) => [...prev, makeRow('', '', '')]);
  };

  const handleRemoveRow = (idx: number) => {
    if (rows.length <= 1) {
      emitRows([makeRow('', '', '')]);
      return;
    }
    const next = rows.filter((_, i) => i !== idx);
    emitRows(next);
  };

  const activeCount = rows.filter(
    (r) => r.vl31n.trim() || r.ewm.trim() || r.hu.trim()
  ).length;
  const nextUnpairedPedido41 =
    pedido41List.length > rows.length ? pedido41List[rows.length] : null;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
          <span>Entregas VL31N (18...) · Docs EWM · UM / HU</span>
          {activeCount > 1 && (
            <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400 tabular-nums">
              · {activeCount} vinculadas
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={handleAddRow}
          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-blue-400 dark:hover:border-blue-600 dark:hover:bg-blue-950/60 whitespace-nowrap"
        >
          <Plus className="h-3 w-3" />
          <span>
            {nextUnpairedPedido41
              ? `Agregar entrega (${nextUnpairedPedido41})`
              : 'Agregar entrega (18 + EWM + HU)'}
          </span>
        </button>
      </div>

      <div className="space-y-2">
        {rows.map((row, idx) => {
          const linked41 = pedido41List[idx];
          const cleanVl = row.vl31n.trim();
          const shortVlSuggestion =
            /^\d{5,6}$/.test(cleanVl) && !cleanVl.startsWith('18')
              ? `18${cleanVl.padStart(7, '0')}`
              : null;
          const isVlNonStandard =
            Boolean(cleanVl) && !/^18\d{7,9}$/.test(cleanVl) && !shortVlSuggestion;
          const cleanEwm = row.ewm.trim();
          const isEwmNonStandard = Boolean(cleanEwm) && !/^\d{4,8}$/.test(cleanEwm);
          const cleanHu = row.hu.trim();
          const isHuExact18 = /^\d{18}$/.test(cleanHu);
          const isHuNonStandard = Boolean(cleanHu) && !isHuExact18;

          return (
            <div
              key={row.id}
              className={`rounded-md border border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/50 ${
                compact ? 'p-2' : 'p-2.5'
              }`}
            >
              {(rows.length > 1 || linked41) && (
                <div className="mb-1.5 flex items-center justify-between gap-2 text-[10.5px]">
                  <div className="flex items-center gap-1.5 font-mono text-slate-500 dark:text-slate-400">
                    <Link2 className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Entrega #{idx + 1}
                    </span>
                    {linked41 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Pedido {linked41}</span>
                      </>
                    )}
                  </div>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(idx)}
                      className="inline-flex items-center gap-0.5 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
                      title={`Quitar entrega #${idx + 1}`}
                    >
                      <X className="h-3 w-3" />
                      <span>Quitar</span>
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                    Entrega VL31N (18...)
                  </span>
                  <input
                    type="text"
                    value={row.vl31n}
                    onChange={(e) => handleRowFieldChange(idx, 'vl31n', e.target.value)}
                    onPaste={(e) => handleRowPaste(idx, 'vl31n', e)}
                    placeholder="180061513"
                    className={`mt-0.5 w-full rounded-md border bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-500 focus:border-blue-600 focus:outline-none dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400 tabular-nums ${
                      isVlNonStandard
                        ? 'border-amber-400 dark:border-amber-700'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                </label>

                <label className="block">
                  <span className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                    Doc. Entrega / Tarea EWM
                  </span>
                  <input
                    type="text"
                    value={row.ewm}
                    onChange={(e) => handleRowFieldChange(idx, 'ewm', e.target.value)}
                    onPaste={(e) => handleRowPaste(idx, 'ewm', e)}
                    placeholder="41740"
                    className={`mt-0.5 w-full rounded-md border bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-500 focus:border-blue-600 focus:outline-none dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400 tabular-nums ${
                      isEwmNonStandard
                        ? 'border-amber-400 dark:border-amber-700'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                </label>

                <label className="block sm:col-span-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                      Unidad Manipulación UM / HU (18 dígitos)
                    </span>
                    {cleanHu && (
                      <span
                        className={`font-mono text-[10px] tabular-nums ${
                          isHuExact18
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {cleanHu.length}/18 díg.
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={row.hu}
                    onChange={(e) => handleRowFieldChange(idx, 'hu', e.target.value)}
                    onPaste={(e) => handleRowPaste(idx, 'hu', e)}
                    placeholder="112345678005879503"
                    className={`mt-0.5 w-full rounded-md border bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-500 focus:border-blue-600 focus:outline-none dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400 tabular-nums ${
                      isHuNonStandard
                        ? 'border-amber-400 dark:border-amber-700'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                </label>
              </div>

              {shortVlSuggestion && (
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>¿Completar entrega 18...?</span>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleRowFieldChange(idx, 'vl31n', shortVlSuggestion);
                    }}
                    className="font-mono font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Completar {shortVlSuggestion}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {huSciWarning && (
        <div className="text-[11px] font-medium text-red-600 dark:text-red-400">
          {huSciWarning}
        </div>
      )}

      {feedback && (
        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          {feedback}
        </div>
      )}
    </div>
  );
};

interface RelatedContainersEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  label?: string;
  placeholder?: string;
}

export const RelatedContainersEditor: React.FC<RelatedContainersEditorProps> = ({
  value,
  onChange,
  label = 'Contenedores relacionados (Parte B / -2)',
  placeholder = 'Ej. 201-2 o IMP-201-2 (Enter para agregar)',
}) => {
  const [draft, setDraft] = useState('');

  const codeList = useMemo(() => {
    if (!value || value === '-') return [];
    return value
      .split(/[\s,;|/\n\r\t]+/)
      .map((s) => s.trim())
      .filter((s) => s && s !== '-');
  }, [value]);

  const commitInput = (raw: string) => {
    const extracted = extractRelatedContainerCodes(raw);
    if (extracted.length === 0) return;
    const merged = Array.from(new Set([...codeList, ...extracted]));
    onChange(merged.length > 0 ? formatPoList(merged) : '');
    setDraft('');
  };

  const handleRemove = (code: string) => {
    const next = codeList.filter((c) => c !== code);
    onChange(next.length > 0 ? formatPoList(next) : '');
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-700 dark:text-slate-300">
          {label}
          {codeList.length > 0 && (
            <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400 tabular-nums">
              · {codeList.length}
            </span>
          )}
        </span>
      </div>

      <div className="rounded-md border border-slate-300 bg-white p-1.5 focus-within:border-blue-600 dark:border-slate-700 dark:bg-slate-950">
        {codeList.length > 0 && (
          <div className="mb-1.5 flex flex-wrap gap-1.5">
            {codeList.map((code) => (
              <span
                key={code}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <span>{code}</span>
                <button
                  type="button"
                  onClick={() => handleRemove(code)}
                  className="ml-0.5 rounded p-0.5 text-slate-500 hover:bg-slate-200/80 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  aria-label={`Quitar ${code}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' ||
                e.key === ',' ||
                e.key === ';' ||
                e.key === '/' ||
                e.key === 'Tab'
              ) {
                if (draft.trim()) {
                  e.preventDefault();
                  commitInput(draft);
                }
              } else if (e.key === 'Backspace' && !draft && codeList.length > 0) {
                handleRemove(codeList[codeList.length - 1]);
              }
            }}
            onPaste={(e) => {
              const txt = e.clipboardData.getData('text');
              if (txt && /[\s,;|/\n\r\t]/.test(txt.trim())) {
                e.preventDefault();
                commitInput(txt);
              }
            }}
            onBlur={() => {
              if (draft.trim()) commitInput(draft);
            }}
            placeholder={placeholder}
            className="min-w-0 flex-1 bg-transparent px-1 py-0.5 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-500 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400"
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onMouseDown={(e) => {
              e.preventDefault();
              commitInput(draft);
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-600 dark:hover:bg-blue-950/70 dark:hover:text-blue-200 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            <span>Agregar</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface SmartSapBlockPasteProps {
  onDetected: (fields: {
    pos: string[];
    pedidos41: string[];
    pedidoNac?: string;
    entregasVl31n: string[];
    entregaVl31n?: string;
    docsEwm: string[];
    docEntregaEwm?: string;
    hus: string[];
    hu?: string;
  }) => void;
}

/**
 * Compact 1-click multi-field SAP smart-paste bar:
 * paste any SAP line, Excel row, or Teams/WhatsApp message and auto-fill PO(s), 41..., VL31N (18...), EWM, and HU(s).
 */
export const SmartSapBlockPaste: React.FC<SmartSapBlockPasteProps> = ({
  onDetected,
}) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  const applyExtraction = (raw: string) => {
    const res = extractAllSapFieldsFromText(raw);
    if (res.detectedCount === 0) {
      setStatus('No se detectaron códigos SAP (43..., 41..., 18..., EWM o HU de 18 díg.).');
      return;
    }
    onDetected(res);
    const parts: string[] = [];
    if (res.pos.length > 0) parts.push(`${res.pos.length} PO`);
    if (res.pedidos41.length > 0) {
      parts.push(
        res.pedidos41.length === 1 ? 'Pedido 41' : `${res.pedidos41.length} Pedidos 41`
      );
    }
    if (res.entregasVl31n.length > 0) {
      parts.push(
        res.entregasVl31n.length === 1
          ? 'VL31N'
          : `${res.entregasVl31n.length} Entregas VL31N`
      );
    }
    if (res.docsEwm.length > 0) {
      parts.push(
        res.docsEwm.length === 1 ? 'EWM' : `${res.docsEwm.length} Docs EWM`
      );
    }
    if (res.hus.length > 0) {
      parts.push(res.hus.length === 1 ? 'HU 18d' : `${res.hus.length} HUs 18d`);
    }
    setStatus(`Auto-completado: ${parts.join(' · ')}`);
    setText('');
    setTimeout(() => {
      setOpen(false);
      setStatus(null);
    }, 1800);
  };

  return (
    <div className="rounded-md border border-blue-200/80 bg-blue-50/50 px-3 py-2 dark:border-blue-900/60 dark:bg-blue-950/30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-blue-900 dark:text-blue-200">
          <Sparkles className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
          <span>Pegado inteligente SAP (auto-detecta 43, 41, 18, EWM y HU)</span>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            setStatus(null);
          }}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
        >
          <ClipboardPaste className="h-3 w-3" />
          <span>{open ? 'Cerrar' : 'Pegar bloque SAP'}</span>
        </button>
      </div>

      {open && (
        <div className="mt-2 space-y-1.5">
          <textarea
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text');
              if (pasted) {
                e.preventDefault();
                setText(pasted);
                applyExtraction(pasted);
              }
            }}
            placeholder="Pega aquí una fila de Excel, correo o mensaje de SAP (ej. PO 4300007630, Ped 4100002350, VL31N 180061190, EWM 41650, HU 112345678005845999)..."
            className="w-full rounded border border-blue-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none dark:border-blue-900 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-600 dark:text-slate-400">
              {status || 'Al pegar, los campos se distribuyen automáticamente.'}
            </span>
            <button
              type="button"
              disabled={!text.trim()}
              onClick={() => applyExtraction(text)}
              className="rounded bg-blue-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap"
            >
              Detectar campos
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
