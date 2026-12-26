import { useEffect, useMemo, useRef, useState } from 'react';
import { formatLocalDateShort } from '../domain/calendar';
import { formatCents } from '../domain/format';
import type { ClassifiedEntry, DataQualityFlag } from '../domain/types';
import { CloseIcon, ShieldCheckIcon } from './Icons';

export interface SheetPayload {
  title: string;
  summary: string;
  entries: ClassifiedEntry[];
  flags?: DataQualityFlag[];
  setupCommand?: string;
  onRetryConnection?: () => void;
}

interface DetailSheetProps {
  payload: SheetPayload | null;
  onClose: () => void;
}

const SWIPE_DISMISS_PX = 96;
const FLICK_VELOCITY_PX_MS = 0.11;

export function DetailSheet({ payload, onClose }: DetailSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState('');

  // Pointer-capture drag-to-dismiss state (mobile bottom sheet)
  const dragStateRef = useRef<{
    activePointerId: number | null;
    startY: number;
    startTime: number;
    currentY: number;
  }>({
    activePointerId: null,
    startY: 0,
    startTime: 0,
    currentY: 0,
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (payload && !dialog.open) {
      setQuery('');
      if (sheetRef.current) {
        sheetRef.current.style.transform = '';
        sheetRef.current.style.transition = '';
      }
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      sheetRef.current?.focus({ preventScroll: true });
    } else if (!payload && dialog.open) {
      dialog.close();
    }
  }, [payload]);

  // Fallback light-dismiss for Safari where <dialog closedby="any"> is unsupported
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutsideSheet = (e: PointerEvent): boolean => {
      const sheet = sheetRef.current;
      if (!sheet) return false;
      const r = sheet.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutsideSheet(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutsideSheet(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  // Mobile swipe-down-to-dismiss with pointer capture, upward damping, and velocity flick
  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (window.innerWidth > 640) return;
    if ((e.target as HTMLElement).closest('button')) return;
    if (dragStateRef.current.activePointerId !== null) return; // Multi-touch guard

    const sheet = sheetRef.current;
    if (!sheet) return;

    dragStateRef.current = {
      activePointerId: e.pointerId,
      startY: e.clientY,
      startTime: Date.now(),
      currentY: 0,
    };
    sheet.style.transition = 'none';
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (drag.activePointerId !== e.pointerId) return;
    const sheet = sheetRef.current;
    if (!sheet) return;

    const rawDy = e.clientY - drag.startY;
    // Damping past upper boundary (friction, not a hard wall)
    const dampedDy = rawDy < 0 ? -Math.sqrt(Math.abs(rawDy)) * 2.4 : rawDy;
    drag.currentY = dampedDy;
    sheet.style.transform = `translateY(${dampedDy}px)`;
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (drag.activePointerId !== e.pointerId) return;
    drag.activePointerId = null;

    const sheet = sheetRef.current;
    if (!sheet) return;

    const elapsed = Math.max(1, Date.now() - drag.startTime);
    const velocity = drag.currentY / elapsed;

    if (drag.currentY >= SWIPE_DISMISS_PX || velocity > FLICK_VELOCITY_PX_MS) {
      sheet.style.transition = 'transform 220ms var(--ease-drawer), opacity 180ms var(--ease-out)';
      sheet.style.transform = 'translateY(100%)';
      window.setTimeout(() => {
        dialogRef.current?.close();
      }, 170);
    } else {
      sheet.style.transition = 'transform 260ms var(--ease-drawer)';
      sheet.style.transform = 'translateY(0)';
    }
  };

  const filteredEntries = useMemo(() => {
    if (!payload) return [];
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return payload.entries;
    return payload.entries.filter(({ entry }) => {
      return (
        entry.payee.toLowerCase().includes(trimmed) ||
        entry.categoryName.toLowerCase().includes(trimmed) ||
        entry.accountName.toLowerCase().includes(trimmed) ||
        (entry.memo?.toLowerCase().includes(trimmed) ?? false)
      );
    });
  }, [payload, query]);

  const totalNetCents = filteredEntries.reduce((sum, item) => sum + item.entry.amountCents, 0);

  const isEmpty =
    payload !== null &&
    !payload.setupCommand &&
    (!payload.flags || payload.flags.length === 0) &&
    payload.entries.length === 0;

  const showSearch = payload !== null && payload.entries.length > 5;

  return (
    <dialog
      ref={dialogRef}
      className="inspector-dialog"
      closedby="any"
      aria-labelledby="inspector-sheet-title"
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = '';
        }
        onClose();
        previousFocusRef.current?.focus({ preventScroll: true });
      }}
    >
      {payload && (
        <div ref={sheetRef} tabIndex={-1} className="inspector-sheet">
          <div
            className="sheet-drag-zone"
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            onPointerCancel={handleDragEnd}
          >
            <div className="sheet-grabber" aria-hidden="true" />
            <div className="sheet-header">
              <div className="sheet-header-text">
                <h2 id="inspector-sheet-title" className="sheet-title">
                  {payload.title}
                </h2>
                <p className="sheet-summary">{payload.summary}</p>
              </div>
              <button
                type="button"
                className="sheet-close"
                aria-label="Close detail sheet"
                onClick={() => dialogRef.current?.close()}
              >
                <CloseIcon />
              </button>
            </div>
          </div>

          {showSearch && (
            <div className="sheet-search-wrap">
              <input
                type="search"
                className="sheet-search-input"
                placeholder="Filter by payee, category, account, or note…"
                aria-label="Filter transactions"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}

          <div className="sheet-body">
            {payload.setupCommand && (
              <div className="setup-card">
                <p className="flag-card-detail">
                  Run the read-only adapter locally on <code>127.0.0.1:5174</code> against a local
                  Actual backup or copy (zero writes, zero sync calls):
                </p>
                <pre className="setup-code">
                  <code>{payload.setupCommand}</code>
                </pre>
                {payload.onRetryConnection && (
                  <button
                    type="button"
                    className="retry-btn"
                    onClick={payload.onRetryConnection}
                  >
                    Re-check local adapter
                  </button>
                )}
              </div>
            )}

            {isEmpty && (
              <div className="sheet-empty-state">
                <span className="sheet-empty-icon">
                  <ShieldCheckIcon size={18} />
                </span>
                <span>No flagged records or transactions to review.</span>
              </div>
            )}

            {payload.flags && payload.flags.length > 0 && (
              <>
                {payload.flags.map((flag) => (
                  <div key={flag.id} className="flag-card" data-severity={flag.severity}>
                    <h3 className="flag-card-title">{flag.title}</h3>
                    <p className="flag-card-detail">{flag.detail}</p>
                  </div>
                ))}
              </>
            )}

            {payload.entries.length > 0 && filteredEntries.length === 0 && (
              <div className="sheet-empty-state">
                <span>No transactions match “{query}”.</span>
              </div>
            )}

            {filteredEntries.length > 0 && (
              <ul className="tx-list">
                {filteredEntries.map((item) => {
                  const { entry, bucket } = item;
                  const isPositive = entry.amountCents > 0;
                  return (
                    <li key={entry.id} className="tx-row">
                      <div className="tx-main">
                        <span className="tx-payee">{entry.payee}</span>
                        <div className="tx-meta">
                          <span>{formatLocalDateShort(entry.localDate)}</span>
                          <span className="tx-tag">{entry.accountName}</span>
                          {!entry.payeeMissing && (
                            <span className="tx-tag">{entry.categoryName}</span>
                          )}
                          {entry.payeeMissing && <span className="tx-tag">No payee</span>}
                          {entry.isSplitChild && <span className="tx-tag">Split</span>}
                          {bucket === 'refund' && (
                            <span className="tx-tag" data-kind="refund">
                              Refund
                            </span>
                          )}
                          {bucket === 'cross_scope_transfer' && (
                            <span className="tx-tag">Cross-scope</span>
                          )}
                        </div>
                        {entry.memo && <span className="tx-memo">{entry.memo}</span>}
                      </div>
                      <span
                        className="tx-amount tabular sensitive-amount"
                        data-sign={isPositive ? 'positive' : 'negative'}
                      >
                        {formatCents(entry.amountCents, { signed: true })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="sheet-footer">
            <span>
              {showSearch && query.trim()
                ? `${filteredEntries.length} of ${payload.entries.length} matching`
                : 'Read-only view from Actual ledger'}
            </span>
            {filteredEntries.length > 0 && (
              <strong className="tabular sensitive-amount">
                Total {formatCents(totalNetCents, { signed: true })}
              </strong>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
