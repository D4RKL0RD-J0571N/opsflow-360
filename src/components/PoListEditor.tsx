import React, { useMemo, useState } from 'react';
import { Check, Copy, Plus, Trash2, X } from 'lucide-react';
import { extractPoTokens, formatPoList } from '../lib/workflowEngine';

interface PoListEditorProps {
  /** Stored string value (e.g. "4300007630 / 4300007424" or "-" or "") */
  value: string;
  /** Emits normalized storage string ("4300007630 / 4300007424" or "") */
  onChange: (nextValue: string) => void;
  label?: string;
  placeholder?: string;
  compact?: boolean;
}

export const PoListEditor: React.FC<PoListEditorProps> = ({
  value,
  onChange,
  label = 'Órdenes de Compra PO (43...)',
  placeholder = 'Escribe o pega una o varias PO (430000...), Enter para agregar',
  compact = false,
}) => {
  const [draft, setDraft] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const poList = useMemo(() => {
    if (!value || value === '-') return [];
    return value
      .split(/[\s,;|/\n\r\t]+/)
      .map((s) => s.trim())
      .filter((s) => s && s !== '-');
  }, [value]);

  const commitTokens = (rawInput: string, showCountMsg = false) => {
    const extracted = extractPoTokens(rawInput);
    if (extracted.length === 0) return;

    const existingSet = new Set(poList);
    const added: string[] = [];
    const merged = [...poList];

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
        setFeedback(
          added.length === 1
            ? `PO ${added[0]} agregada.`
            : `${added.length} POs detectadas y agregadas automáticamente.`
        );
      } else {
        setFeedback('Las POs pegadas ya estaban en la lista.');
      }
      setTimeout(() => setFeedback(null), 2600);
    }
  };

  const handleRemove = (poToRemove: string) => {
    const next = poList.filter((p) => p !== poToRemove);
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
    } else if (e.key === 'Backspace' && !draft && poList.length > 0) {
      handleRemove(poList[poList.length - 1]);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text) return;

    const detected43 = text.match(/\b43\d{7,9}\b/g);
    const hasMultiDelims = /[\n\r\t,;/|]/.test(text) || text.trim().includes(' ');

    if ((detected43 && detected43.length >= 1) || hasMultiDelims) {
      e.preventDefault();
      commitTokens(text, true);
    }
  };

  const handleCopyMe80fn = async () => {
    if (poList.length === 0) return;
    try {
      await navigator.clipboard.writeText(poList.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  // Detect short 4-5 digit PO shortcut (e.g. "7630" -> "4300007630")
  const shortNumericDraft = /^\d{4,5}$/.test(draft.trim())
    ? `43${draft.trim().padStart(8, '0')}`
    : null;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-slate-700 dark:text-slate-300">
          {label}
          {poList.length > 0 && (
            <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400 tabular-nums">
              · {poList.length} {poList.length === 1 ? 'registrada' : 'registradas'}
            </span>
          )}
        </span>
        {poList.length > 0 && (
          <div className="flex items-center gap-2.5 text-[11px]">
            <button
              type="button"
              onClick={handleCopyMe80fn}
              className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline dark:text-blue-400 whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" />
                  <span>Copiadas</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copiar ME80FN</span>
                </>
              )}
            </button>
            {poList.length > 1 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex items-center gap-0.5 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 whitespace-nowrap"
                title="Quitar todas las PO"
              >
                <Trash2 className="h-3 w-3" />
                <span>Limpiar</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Multi-PO container */}
      <div
        className={`rounded-md border border-slate-300 bg-white focus-within:border-blue-600 dark:border-slate-700 dark:bg-slate-950 ${
          compact ? 'p-1.5' : 'p-2'
        }`}
      >
        {poList.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {poList.map((po) => {
              const isStandard43 = /^43\d{7,9}$/.test(po);
              return (
                <span
                  key={po}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs tabular-nums ${
                    isStandard43
                      ? 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                      : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                  }`}
                >
                  <span>{po}</span>
                  <button
                    type="button"
                    onClick={() => handleRemove(po)}
                    className="ml-0.5 rounded p-0.5 text-slate-500 hover:bg-slate-200/80 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    aria-label={`Quitar PO ${po}`}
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
            placeholder={placeholder}
            className="min-w-0 flex-1 bg-transparent px-1 py-0.5 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-500 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400"
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onMouseDown={(e) => {
              e.preventDefault();
              commitTokens(draft);
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-600 dark:hover:bg-blue-950/70 dark:hover:text-blue-200 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            <span>Agregar</span>
          </button>
        </div>
      </div>

      {/* Contextual shortcut or multi-detection feedback */}
      {shortNumericDraft && (
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>¿Atajo numérico de orden de compra?</span>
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

      {feedback ? (
        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          {feedback}
        </div>
      ) : (
        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          Puedes pegar varias líneas desde SAP ME80FN, Excel o correo; se detectan automáticamente todos los códigos <span className="font-mono">43...</span> sin usar «/».
        </div>
      )}
    </div>
  );
};
