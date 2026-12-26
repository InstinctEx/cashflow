import { useCallback, useEffect, useMemo, useState } from 'react';
import { FixtureLedgerProvider } from './data/fixtureProvider';
import { checkLocalActualHealth, LocalActualApiProvider } from './data/localApiProvider';
import { formatMonthFull } from './domain/calendar';
import { formatCents, formatDeltaPercent, splitCentsDisplay } from './domain/format';
import { buildMonthDashboardView } from './domain/ledger';
import type {
  AccountBalanceSummary,
  CategorySpendingRow,
  ClassifiedEntry,
  GroupSpendingRow,
  InsightItem,
  LedgerSnapshot,
  MerchantSpendingRow,
  RecurringBillItem,
  WeekdaySpendingRow,
  YearMonth,
} from './domain/types';
import { AccountsStrip } from './components/AccountsStrip';
import { DailyPulseCard } from './components/DailyPulseCard';
import { DetailSheet, type SheetPayload } from './components/DetailSheet';
import {
  AlertCircleIcon,
  CashflowMark,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  MoonIcon,
  ShieldCheckIcon,
  SunIcon,
  TransferIcon,
} from './components/Icons';
import { RecurringRadar } from './components/RecurringRadar';
import { SimpleView } from './components/SimpleView';
import { SixMonthChart } from './components/SixMonthChart';
import { SpendingBreakdown } from './components/SpendingBreakdown';
import { SpendingLeaks } from './components/SpendingLeaks';
import { SpendingPaceChart } from './components/SpendingPaceChart';
import { WeekdayRhythm } from './components/WeekdayRhythm';
import { YearInReview } from './components/YearInReview';

const fixtureProvider = new FixtureLedgerProvider();
const localActualProvider = new LocalActualApiProvider();

type DataSourceMode = 'fixture' | 'actual';
type ViewScope = 'simple' | 'dashboard' | 'year';
type ResolvedScheme = 'light' | 'dark';

const LIGHT_CANVAS = '#EAEFF5';
const DARK_CANVAS = '#0B0D12';

function getUrlForcedSource(): DataSourceMode | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const s = params.get('source');
    return s === 'fixture' || s === 'actual' ? s : null;
  } catch {
    return null;
  }
}

function getInitialViewScope(): ViewScope {
  try {
    const params = new URLSearchParams(window.location.search);
    const v = params.get('view');
    if (v === 'simple' || v === 'dashboard' || v === 'year') return v;
    const saved = localStorage.getItem('cashflow-view-scope');
    if (saved === 'simple' || saved === 'dashboard' || saved === 'year') return saved;
  } catch {
    // Ignore storage denial
  }
  return 'simple';
}

function getStoredProtectedSavings(): number {
  try {
    const raw = localStorage.getItem('cashflow-protected-savings');
    if (!raw) return 0;
    const parsed = Number(raw);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function getStoredSourcePreference(): DataSourceMode | null {
  try {
    const val = localStorage.getItem('cashflow-data-source');
    return val === 'fixture' || val === 'actual' ? val : null;
  } catch {
    return null;
  }
}

function saveSourcePreference(mode: DataSourceMode) {
  try {
    localStorage.setItem('cashflow-data-source', mode);
  } catch {
    // Ignore storage denial
  }
}

function getSystemScheme(): ResolvedScheme {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getInitialStoredScheme(): ResolvedScheme | null {
  try {
    const val = localStorage.getItem('cashflow-color-scheme');
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function applySchemeToHead(stored: ResolvedScheme | null) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', stored ?? 'light dark');
  }

  const lightTag = document.querySelector('meta[name="theme-color"][media*="light"]');
  const darkTag = document.querySelector('meta[name="theme-color"][media*="dark"]');

  if (stored === null) {
    lightTag?.setAttribute('content', LIGHT_CANVAS);
    darkTag?.setAttribute('content', DARK_CANVAS);
  } else {
    const hex = stored === 'dark' ? DARK_CANVAS : LIGHT_CANVAS;
    lightTag?.setAttribute('content', hex);
    darkTag?.setAttribute('content', hex);
  }
}

export function App() {
  const [snapshot, setSnapshot] = useState<LedgerSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [actualAvailable, setActualAvailable] = useState(false);
  const [actualSourceLabel, setActualSourceLabel] = useState('Actual');
  const [sourceMode, setSourceMode] = useState<DataSourceMode>(
    () => getUrlForcedSource() ?? getStoredSourcePreference() ?? 'fixture',
  );
  const [viewScope, setViewScope] = useState<ViewScope>(getInitialViewScope);
  const [protectedSavingsCents, setProtectedSavingsCents] = useState<number>(
    getStoredProtectedSavings,
  );
  const [isSwitchingSource, setIsSwitchingSource] = useState(false);

  const handleChangeViewScope = (next: ViewScope) => {
    setViewScope(next);
    try {
      localStorage.setItem('cashflow-view-scope', next);
    } catch {
      // Ignore storage denial
    }
  };

  const handleChangeProtectedSavings = (cents: number) => {
    const clean = Math.max(0, Math.round(cents));
    setProtectedSavingsCents(clean);
    try {
      localStorage.setItem('cashflow-protected-savings', String(clean));
    } catch {
      // Ignore storage denial
    }
  };
  const [isRefreshingActual, setIsRefreshingActual] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState<YearMonth | undefined>(undefined);
  const [sheet, setSheet] = useState<SheetPayload | null>(null);
  const [privacyMode, setPrivacyMode] = useState(false);
  const [storedScheme, setStoredScheme] = useState<ResolvedScheme | null>(getInitialStoredScheme);
  const [systemScheme, setSystemScheme] = useState<ResolvedScheme>(getSystemScheme);

  const probeLocalAdapter = useCallback(async (switchOnSuccess: boolean) => {
    const health = await checkLocalActualHealth();
    const isUp = Boolean(health?.ok);
    setActualAvailable(isUp);
    if (health?.sourceLabel) {
      setActualSourceLabel(health.sourceLabel);
    }
    if (isUp && switchOnSuccess) {
      saveSourcePreference('actual');
      setSourceMode('actual');
      setSheet(null);
    }
    return isUp;
  }, []);

  // Auto-detect local Actual Budget copy on startup; defaults to Actual unless pinned to Fixture
  useEffect(() => {
    let active = true;
    const urlForced = getUrlForcedSource();
    const savedPref = getStoredSourcePreference();
    checkLocalActualHealth().then((health) => {
      if (!active) return;
      if (health?.ok) {
        setActualAvailable(true);
        if (health.sourceLabel) {
          setActualSourceLabel(health.sourceLabel);
        }
        if (urlForced !== 'fixture' && savedPref !== 'fixture') {
          setSourceMode('actual');
        }
      } else if (urlForced !== 'fixture' && savedPref === 'actual') {
        setSourceMode('fixture');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoadError(null);
    setIsSwitchingSource(true);
    const activeProvider = sourceMode === 'actual' ? localActualProvider : fixtureProvider;
    activeProvider
      .getSnapshot()
      .then((data) => {
        if (active) {
          setSnapshot(data);
          setSelectedMonth(undefined);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load ledger snapshot.');
        }
      })
      .finally(() => {
        if (active) setIsSwitchingSource(false);
      });
    return () => {
      active = false;
    };
  }, [sourceMode, retryCount]);

  const openActualConnectSheet = () => {
    setSheet({
      title: 'Actual Budget Not Found',
      summary:
        'Could not locate a local Actual budget folder in ~/Documents/Actual. Export a local copy or set CASHFLOW_ACTUAL_SOURCE.',
      entries: [],
      setupCommand:
        'cd ~/Documents/VibeCoded/cashflow && npm run dev',
      onRetryConnection: () => {
        void probeLocalAdapter(true);
      },
    });
  };

  const handleToggleDataSource = async () => {
    if (sourceMode === 'actual') {
      saveSourcePreference('fixture');
      setSourceMode('fixture');
      return;
    }
    const isUp = await probeLocalAdapter(true);
    if (!isUp) {
      openActualConnectSheet();
    }
  };

  const handleRefreshActual = () => {
    if (sourceMode !== 'actual' || isRefreshingActual) return;
    setIsRefreshingActual(true);
    localActualProvider
      .getSnapshot({ refresh: true })
      .then((data) => {
        setSnapshot(data);
      })
      .catch((err: unknown) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to refresh local Actual copy.');
      })
      .finally(() => {
        setIsRefreshingActual(false);
      });
  };

  useEffect(() => {
    applySchemeToHead(storedScheme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onMediaChange = (e: MediaQueryListEvent) => {
      setSystemScheme(e.matches ? 'dark' : 'light');
      applySchemeToHead(storedScheme);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'cashflow-color-scheme') {
        const next = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : null;
        setStoredScheme(next);
        applySchemeToHead(next);
      }
    };
    mq.addEventListener('change', onMediaChange);
    window.addEventListener('storage', onStorage);
    return () => {
      mq.removeEventListener('change', onMediaChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [storedScheme]);

  const resolvedScheme: ResolvedScheme = storedScheme ?? systemScheme;

  const handleToggleScheme = () => {
    const target: ResolvedScheme = resolvedScheme === 'dark' ? 'light' : 'dark';
    const currentSys = getSystemScheme();
    const nextStored = target === currentSys ? null : target;
    try {
      if (nextStored === null) {
        localStorage.removeItem('cashflow-color-scheme');
      } else {
        localStorage.setItem('cashflow-color-scheme', nextStored);
      }
    } catch {
      // Ignore storage denial while still applying in-memory override
    }
    setStoredScheme(nextStored);
    applySchemeToHead(nextStored);
  };

  const view = useMemo(() => {
    if (!snapshot) return null;
    return buildMonthDashboardView(snapshot, selectedMonth, { protectedSavingsCents });
  }, [snapshot, selectedMonth, protectedSavingsCents]);

  const monthIndex = view ? view.availableMonths.indexOf(view.selectedMonth) : -1;
  const canGoPrev = view !== null && monthIndex >= 0 && monthIndex < view.availableMonths.length - 1;
  const canGoNext = view !== null && monthIndex > 0;

  const goPrevMonth = useCallback(() => {
    if (!view) return;
    const prev = view.availableMonths[monthIndex + 1];
    if (prev) setSelectedMonth(prev);
  }, [view, monthIndex]);

  const goNextMonth = useCallback(() => {
    if (!view) return;
    const next = view.availableMonths[monthIndex - 1];
    if (next) setSelectedMonth(next);
  }, [view, monthIndex]);

  // macOS power-user keyboard shortcuts: [ previous month, ] next month
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (sheet !== null || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '[' && canGoPrev) {
        e.preventDefault();
        goPrevMonth();
      } else if (e.key === ']' && canGoNext) {
        e.preventDefault();
        goNextMonth();
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        setPrivacyMode((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sheet, canGoPrev, canGoNext, goPrevMonth, goNextMonth]);

  if (loadError) {
    return (
      <main className="app-shell">
        <section className="error-panel glass-card" role="alert">
          <h1 className="panel-title">Couldn’t load Cashflow</h1>
          <p className="insight-reason">{loadError}</p>
          <button
            type="button"
            className="retry-btn"
            onClick={() => setRetryCount((c) => c + 1)}
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  if (!snapshot || !view) {
    return (
      <main className="app-shell" aria-busy="true" aria-label="Loading Cashflow">
        <div className="skeleton-bar glass-capsule" />
        <div className="metrics-grid">
          <div className="skeleton-card glass-card" />
          <div className="skeleton-card glass-card" />
          <div className="skeleton-card glass-card" />
        </div>
        <div className="workspace-grid">
          <div className="skeleton-panel glass-card" />
          <div className="skeleton-panel glass-card" />
        </div>
      </main>
    );
  }

  const {
    comparison,
    sixMonthSeries,
    insights,
    flags,
    categoryBreakdown,
    groupBreakdown,
    topMerchants,
    smallLeaks,
    accountBalances,
    spendingPace,
    weekdayRhythm,
    recurring,
    dailyPulse,
    yearReview,
    availableMonths,
    allEntriesById,
  } = view;
  const { current, previous } = comparison;

  const isViewingCurrentMonth = view.selectedMonth === view.currentLocalMonth;

  const openMetricSheet = (kind: 'net' | 'income' | 'expense') => {
    const monthName = formatMonthFull(view.selectedMonth);
    const entries = current.entries
      .filter((item) => {
        if (kind === 'income') return item.bucket === 'income';
        if (kind === 'expense') return item.bucket === 'expense' || item.bucket === 'refund';
        return item.bucket === 'income' || item.bucket === 'expense' || item.bucket === 'refund';
      })
      .sort((a, b) => (a.entry.localDate < b.entry.localDate ? 1 : -1));

    const titles: Record<typeof kind, string> = {
      net: `All cash flow in ${monthName}`,
      income: `Money in for ${monthName}`,
      expense: `Money out for ${monthName}`,
    };

    const summaries: Record<typeof kind, string> = {
      net: `${entries.length} in-scope income, expense, and refund entries. Internal transfers and credit-card repayments excluded.`,
      income: `${entries.length} inflow transaction${entries.length === 1 ? '' : 's'} counted toward Money in.`,
      expense: `${entries.length} expense and refund entries counted toward Money out.`,
    };

    setSheet({
      title: titles[kind],
      summary: summaries[kind],
      entries,
    });
  };

  const openEntriesByIdSheet = (title: string, summary: string, entryIds: string[]) => {
    const entries: ClassifiedEntry[] = entryIds
      .map((id) => allEntriesById[id])
      .filter((item): item is ClassifiedEntry => Boolean(item))
      .sort((a, b) => (a.entry.localDate < b.entry.localDate ? 1 : -1));
    setSheet({ title, summary, entries });
  };

  const openCategorySheet = (row: CategorySpendingRow) => {
    openEntriesByIdSheet(
      row.categoryName,
      `${row.txCount} ${row.txCount === 1 ? 'entry' : 'entries'} in ${row.groupName} (${row.sharePct}% of Money out in ${formatMonthFull(view.selectedMonth)}).`,
      row.entryIds,
    );
  };

  const openGroupSheet = (group: GroupSpendingRow) => {
    openEntriesByIdSheet(
      group.groupName,
      `${group.sharePct}% of Money out across ${formatMonthFull(view.selectedMonth)}.`,
      group.entryIds,
    );
  };

  const openMerchantSheet = (merchant: MerchantSpendingRow) => {
    openEntriesByIdSheet(
      merchant.merchantName,
      `${merchant.visitCount} ${merchant.visitCount === 1 ? 'charge' : 'charges'} averaging ${formatCents(merchant.avgCents)} in ${formatMonthFull(view.selectedMonth)}.`,
      merchant.entryIds,
    );
  };

  const openSmallLeaksSheet = () => {
    openEntriesByIdSheet(
      `Quiet buys under ${formatCents(smallLeaks.thresholdCents, { compact: true })}`,
      `${smallLeaks.count} individual purchases totaling ${formatCents(smallLeaks.totalCents)} (${smallLeaks.sharePct}% of Money out).`,
      smallLeaks.entryIds,
    );
  };

  const openAccountSheet = (acc: AccountBalanceSummary) => {
    openEntriesByIdSheet(
      acc.accountName,
      `Running balance ${formatCents(acc.balanceCents)} through ${formatMonthFull(view.selectedMonth)} (${acc.monthEntryIds.length} ${acc.monthEntryIds.length === 1 ? 'entry' : 'entries'} this month).`,
      acc.monthEntryIds,
    );
  };

  const openWeekdaySheet = (row: WeekdaySpendingRow) => {
    openEntriesByIdSheet(
      `${row.fullLabel} spending`,
      `${row.txCount} ${row.txCount === 1 ? 'purchase' : 'purchases'} totaling ${formatCents(row.totalCents)} (${row.sharePct}% of spend in ${formatMonthFull(view.selectedMonth)}).`,
      row.entryIds,
    );
  };

  const openRecurringSheet = (item: RecurringBillItem) => {
    openEntriesByIdSheet(
      item.payee,
      `Detected across ${item.monthsSeen} recent months (${formatCents(item.typicalAmountCents)} typical · ${formatCents(item.annualizedCents, { compact: true })}/yr).`,
      item.historyEntryIds,
    );
  };

  const openInsightSheet = (insight: InsightItem) => {
    const entries: ClassifiedEntry[] = insight.supportingEntryIds
      .map((id) => allEntriesById[id])
      .filter((item): item is ClassifiedEntry => Boolean(item))
      .sort((a, b) => (a.entry.localDate < b.entry.localDate ? 1 : -1));

    setSheet({
      title: insight.title,
      summary: insight.detailSummary,
      entries,
    });
  };

  const openCrossScopeSheet = () => {
    const crossEntries = current.entries
      .filter((item) => item.bucket === 'cross_scope_transfer')
      .sort((a, b) => (a.entry.localDate < b.entry.localDate ? 1 : -1));

    setSheet({
      title: 'Transfers across scope',
      summary: `Moved between in-scope accounts and off-budget accounts in ${formatMonthFull(view.selectedMonth)}. Excluded from income and expenses.`,
      entries: crossEntries,
    });
  };

  const openDataHealthSheet = () => {
    const entryIds = Array.from(new Set(flags.flatMap((f) => f.supportingEntryIds)));
    const entries = entryIds
      .map((id) => allEntriesById[id])
      .filter((item): item is ClassifiedEntry => Boolean(item));

    setSheet({
      title: flags.length > 0 ? 'Data checks' : 'Ledger health',
      summary:
        flags.length > 0
          ? 'Review flagged or stale records in Actual Budget before treating totals as final.'
          : 'All in-scope accounts, splits, and transfer pairs reconciled cleanly.',
      flags,
      entries,
    });
  };

  const moneyInPct = formatDeltaPercent(current.moneyInCents, previous.moneyInCents);
  const moneyOutPct = formatDeltaPercent(current.moneyOutCents, previous.moneyOutCents);
  const netTone = current.netCashflowCents >= 0 ? 'positive' : 'negative';

  const netDisplay = splitCentsDisplay(current.netCashflowCents, { signed: true });
  const inDisplay = splitCentsDisplay(current.moneyInCents);
  const outDisplay = splitCentsDisplay(current.moneyOutCents);

  const hasCrossScope = current.crossScopeInCents > 0 || current.crossScopeOutCents > 0;
  const retentionRatio =
    current.moneyInCents > 0 && current.netCashflowCents > 0
      ? Math.min(1, current.netCashflowCents / current.moneyInCents)
      : 0;
  const retentionPct = Math.round(retentionRatio * 100);

  const scopeClipPath =
    viewScope === 'simple'
      ? 'inset(0 66.67% 0 0 round 999px)'
      : viewScope === 'dashboard'
        ? 'inset(0 33.33% 0 33.33% round 999px)'
        : 'inset(0 0 0 66.67% round 999px)';

  return (
    <div className="app-shell" data-privacy={privacyMode ? 'true' : 'false'}>
      {/* Functional Layer: Separated iOS 26 Floating Liquid Glass Capsules */}
      <header className="ios-nav">
        <div className="brand-cluster glass-capsule">
          <span className="brand-mark">
            <CashflowMark size={16} />
          </span>
          <span className="brand-name">Cashflow</span>
        </div>

        <div className="month-switcher glass-capsule" role="group" aria-label="Month selector">
          <button
            type="button"
            className="icon-btn"
            aria-label="Previous month (shortcut [)"
            title="Previous month ([)"
            disabled={!canGoPrev}
            onClick={goPrevMonth}
          >
            <ChevronLeftIcon />
          </button>

          <div className="month-select-wrap">
            <span className="month-select-display" aria-hidden="true">
              <span>{formatMonthFull(view.selectedMonth)}</span>
              <ChevronDownIcon />
            </span>
            <select
              className="month-select"
              aria-label="Select month"
              value={view.selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value as YearMonth)}
            >
              {availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthFull(ym)}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            className="icon-btn"
            aria-label="Next month (shortcut ])"
            title="Next month (])"
            disabled={!canGoNext}
            onClick={goNextMonth}
          >
            <ChevronRightIcon />
          </button>
        </div>

        <div className="header-actions glass-capsule">
          <button
            type="button"
            className="status-btn"
            data-has-flags={flags.length > 0 ? 'true' : 'false'}
            onClick={openDataHealthSheet}
            aria-label={
              flags.length > 0
                ? `${flags.length} data health flag${flags.length === 1 ? '' : 's'} to review`
                : 'Ledger data health is clear'
            }
          >
            {flags.length > 0 ? <AlertCircleIcon /> : <ShieldCheckIcon />}
            <span>{flags.length > 0 ? `${flags.length} check${flags.length === 1 ? '' : 's'}` : 'Clean'}</span>
          </button>

          <button
            type="button"
            className="theme-btn"
            onClick={() => setPrivacyMode((p) => !p)}
            aria-pressed={privacyMode}
            aria-label={privacyMode ? 'Show euro balances (shortcut P)' : 'Hide euro balances (shortcut P)'}
            title={privacyMode ? 'Show balances (P)' : 'Privacy shield (P)'}
          >
            {privacyMode ? <EyeOffIcon /> : <EyeIcon />}
          </button>

          <button
            type="button"
            className="theme-btn"
            onClick={handleToggleScheme}
            aria-label={resolvedScheme === 'dark' ? 'Switch to light appearance' : 'Switch to dark appearance'}
            title={storedScheme ? `Appearance: ${resolvedScheme}` : `Following system (${resolvedScheme})`}
          >
            {resolvedScheme === 'dark' ? <SunIcon /> : <MoonIcon />}
            <span className="theme-label">{resolvedScheme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      {/* Content Layer: Calm, High-Legibility Cashflow Overview */}
      <main className="app-main">
        <h1 className="sr-only">Cashflow overview for {formatMonthFull(view.selectedMonth)}</h1>

        <div className="context-row">
          <div className="context-left">
            <div className="view-scope-switch glass-capsule" role="group" aria-label="View mode">
              <button
                type="button"
                className="scope-tab-btn"
                aria-pressed={viewScope === 'simple'}
                onClick={() => handleChangeViewScope('simple')}
              >
                Simple
              </button>
              <button
                type="button"
                className="scope-tab-btn"
                aria-pressed={viewScope === 'dashboard'}
                onClick={() => handleChangeViewScope('dashboard')}
              >
                Dashboard
              </button>
              <button
                type="button"
                className="scope-tab-btn"
                aria-pressed={viewScope === 'year'}
                onClick={() => handleChangeViewScope('year')}
              >
                {yearReview.year}
              </button>

              {/* Clipped active-state twin for synchronized text + glass thumb glide */}
              <div
                className="scope-active-overlay"
                style={{ clipPath: scopeClipPath }}
                aria-hidden="true"
              >
                <span className="scope-tab-label">Simple</span>
                <span className="scope-tab-label">Dashboard</span>
                <span className="scope-tab-label">{yearReview.year}</span>
              </div>
            </div>
            <p className="context-period">
              {viewScope === 'year'
                ? `${yearReview.year} Year in Review (${yearReview.monthsActive} active months)`
                : comparison.comparisonLabel}
            </p>
            {viewScope !== 'year' && !isViewingCurrentMonth && (
              <button
                type="button"
                className="jump-today-btn"
                onClick={() => setSelectedMonth(view.currentLocalMonth)}
              >
                Current month
              </button>
            )}
          </div>

          {viewScope === 'dashboard' && (
            <div className="context-right">
              <button
                type="button"
                className="scope-pill-btn glass-capsule"
                onClick={() => openMetricSheet('net')}
              >
                <span>All transactions</span>
                <ChevronRightIcon size={14} />
              </button>

              <button
                type="button"
                className="scope-pill-btn glass-capsule"
                onClick={openCrossScopeSheet}
                disabled={!hasCrossScope}
              >
                <span className="scope-pill-icon">
                  <TransferIcon size={14} />
                </span>
                <span>
                  Off-budget transfers{' '}
                  <strong className="tabular sensitive-amount">
                    {hasCrossScope
                      ? formatCents(current.crossScopeNetCents, { signed: true })
                      : formatCents(0)}
                  </strong>
                </span>
                {hasCrossScope && <ChevronRightIcon size={14} />}
              </button>
            </div>
          )}
        </div>

        {viewScope === 'simple' ? (
          <SimpleView
            selectedMonth={view.selectedMonth}
            pulse={dailyPulse}
            monthOutCents={current.moneyOutCents}
            monthInCents={current.moneyInCents}
            protectedSavingsCents={protectedSavingsCents}
            onChangeProtectedSavings={handleChangeProtectedSavings}
            onInspectToday={() =>
              openEntriesByIdSheet(
                dailyPulse.isCurrentMonth ? 'Spent today' : 'Day spending',
                `${dailyPulse.todayEntryIds.length} ${dailyPulse.todayEntryIds.length === 1 ? 'entry' : 'entries'} on ${dailyPulse.weekEndDate}.`,
                dailyPulse.todayEntryIds,
              )
            }
            onInspectWeek={() =>
              openEntriesByIdSheet(
                dailyPulse.isCurrentMonth ? 'Spent this week' : 'Final week spending',
                `${dailyPulse.weekEntryIds.length} entries from ${dailyPulse.weekStartDate} to ${dailyPulse.weekEndDate}.`,
                dailyPulse.weekEntryIds,
              )
            }
            onInspectMonth={() => openMetricSheet('expense')}
            onOpenDashboard={() => handleChangeViewScope('dashboard')}
          />
        ) : viewScope === 'year' ? (
          <YearInReview
            yearReview={yearReview}
            onJumpToMonth={(ym) => {
              setSelectedMonth(ym);
              handleChangeViewScope('dashboard');
            }}
            onInspectCategory={(row) =>
              openEntriesByIdSheet(
                `${row.categoryName} (${yearReview.year})`,
                `${row.txCount} entries totaling ${formatCents(row.currentCents)} (${row.sharePct}% of ${yearReview.year} spend).`,
                row.entryIds,
              )
            }
            onInspectMerchant={(m) =>
              openEntriesByIdSheet(
                `${m.merchantName} (${yearReview.year})`,
                `${m.visitCount} visits averaging ${formatCents(m.avgCents)} in ${yearReview.year}.`,
                m.entryIds,
              )
            }
          />
        ) : (
          <div className="dashboard-enter">
            {/* Everyday Financial Pulse: Liquid Cash + Safe to Spend + Today / Week / Month */}
            <DailyPulseCard
              pulse={dailyPulse}
              monthOutCents={current.moneyOutCents}
              onInspectToday={() =>
                openEntriesByIdSheet(
                  dailyPulse.isCurrentMonth ? 'Spent today' : 'Day spending',
                  `${dailyPulse.todayEntryIds.length} ${dailyPulse.todayEntryIds.length === 1 ? 'entry' : 'entries'} on ${dailyPulse.weekEndDate}.`,
                  dailyPulse.todayEntryIds,
                )
              }
              onInspectWeek={() =>
                openEntriesByIdSheet(
                  dailyPulse.isCurrentMonth ? 'Spent this week' : 'Final week spending',
                  `${dailyPulse.weekEntryIds.length} entries from ${dailyPulse.weekStartDate} to ${dailyPulse.weekEndDate}.`,
                  dailyPulse.weekEntryIds,
                )
              }
              onInspectMonth={() => openMetricSheet('expense')}
            />

        {/* Clickable Liquid Glass Cashflow Trio */}
        <section className="metrics-grid" aria-label="Monthly cash flow summary">
          <button
            type="button"
            className="metric-card metric-card-hero glass-card"
            data-tone={netTone}
            onClick={() => openMetricSheet('net')}
          >
            <div className="metric-card-header">
              <span className="metric-label">Net cash flow</span>
              <span className="metric-chevron" aria-hidden="true">
                <ChevronRightIcon size={15} />
              </span>
            </div>
            <p className="metric-value tabular sensitive-amount" data-tone={netTone}>
              {netDisplay.major}
              <span className="metric-cents">{netDisplay.minor}</span>
            </p>
            <div className="metric-foot tabular">
              <span
                className="delta-pill sensitive-amount"
                data-tone={comparison.netDeltaCents >= 0 ? 'good' : 'warn'}
              >
                {formatCents(comparison.netDeltaCents, { signed: true })}
              </span>
              <span>vs. prior period</span>
            </div>
            {current.moneyInCents > 0 && (
              <div className="retention-meter" aria-label={`${retentionPct}% of income retained`}>
                <span className="retention-track" aria-hidden="true">
                  <span
                    className="retention-fill"
                    style={{ transform: `scaleX(${retentionRatio})` }}
                  />
                </span>
                <span className="retention-label tabular">{retentionPct}% retained</span>
              </div>
            )}
          </button>

          <button
            type="button"
            className="metric-card glass-card"
            onClick={() => openMetricSheet('income')}
          >
            <div className="metric-card-header">
              <span className="metric-label">Money in</span>
              <span className="metric-chevron" aria-hidden="true">
                <ChevronRightIcon size={15} />
              </span>
            </div>
            <p className="metric-value tabular sensitive-amount">
              {inDisplay.major}
              <span className="metric-cents">{inDisplay.minor}</span>
            </p>
            <div className="metric-foot tabular">
              {moneyInPct ? (
                <span
                  className="delta-pill"
                  data-tone={comparison.moneyInDeltaCents >= 0 ? 'good' : 'warn'}
                >
                  {moneyInPct}
                </span>
              ) : null}
              <span className="sensitive-amount">
                {formatCents(comparison.moneyInDeltaCents, { signed: true })} vs. prior
              </span>
            </div>
          </button>

          <button
            type="button"
            className="metric-card glass-card"
            onClick={() => openMetricSheet('expense')}
          >
            <div className="metric-card-header">
              <span className="metric-label">Money out</span>
              <span className="metric-chevron" aria-hidden="true">
                <ChevronRightIcon size={15} />
              </span>
            </div>
            <p className="metric-value tabular sensitive-amount">
              {outDisplay.major}
              <span className="metric-cents">{outDisplay.minor}</span>
            </p>
            <div className="metric-foot tabular">
              {moneyOutPct ? (
                <span
                  className="delta-pill"
                  data-tone={comparison.moneyOutDeltaCents <= 0 ? 'good' : 'warn'}
                >
                  {moneyOutPct}
                </span>
              ) : null}
              <span className="sensitive-amount">
                {formatCents(comparison.moneyOutDeltaCents, { signed: true })} vs. prior
              </span>
            </div>
            {current.refundsCents > 0 && (
              <p className="metric-subnote tabular sensitive-amount">
                Includes {formatCents(current.refundsCents)} refund credit
              </p>
            )}
          </button>
        </section>

        {/* Liquid Accounts Strip */}
        <AccountsStrip accounts={accountBalances} onInspectAccount={openAccountSheet} />

        {/* Chart + Flattened "Worth a look" Insights */}
        <div className="workspace-grid">
          <SixMonthChart
            points={sixMonthSeries}
            selectedMonth={view.selectedMonth}
            onSelectMonth={setSelectedMonth}
          />

          <section className="panel glass-card" aria-labelledby="insights-heading">
            <div className="panel-header">
              <h2 id="insights-heading" className="panel-title">
                Worth a look
              </h2>
            </div>

            {insights.length > 0 ? (
              <div className="insights-list">
                {insights.map((insight) => (
                  <button
                    key={insight.id}
                    type="button"
                    className="insight-row"
                    onClick={() => openInsightSheet(insight)}
                  >
                    <div className="insight-top">
                      <h3 className="insight-title">{insight.title}</h3>
                      <span className="insight-badge tabular" data-tone={insight.tone}>
                        {insight.metricBadge}
                      </span>
                    </div>
                    <p className="insight-reason sensitive-amount">{insight.reason}</p>
                    <span className="insight-foot">
                      <span>
                        {insight.supportingEntryIds.length} transaction
                        {insight.supportingEntryIds.length === 1 ? '' : 's'}
                      </span>
                      <ChevronRightIcon size={14} />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="empty-insights">
                Spending and income are tracking steadily against your prior period. Nothing
                unusual to flag in {formatMonthFull(view.selectedMonth)}.
              </p>
            )}
          </section>
        </div>

        {/* Band 3: Cumulative Spending Pace + Day-of-Week Behavioral Rhythm */}
        <div className="workspace-grid">
          <SpendingPaceChart
            pace={spendingPace}
            selectedMonth={view.selectedMonth}
            previousMonth={previous.month}
          />
          <WeekdayRhythm rhythm={weekdayRhythm} onInspectWeekday={openWeekdaySheet} />
        </div>

        {/* Band 4: Where Your Money Goes + Where It Adds Up */}
        <div className="breakdown-grid">
          <SpendingBreakdown
            categories={categoryBreakdown}
            groups={groupBreakdown}
            onInspectCategory={openCategorySheet}
            onInspectGroup={openGroupSheet}
          />
          <SpendingLeaks
            merchants={topMerchants}
            smallLeaks={smallLeaks}
            onInspectMerchant={openMerchantSheet}
            onInspectSmallLeaks={openSmallLeaksSheet}
          />
        </div>

        {/* Band 5: Recurring Bills & Subscriptions Radar */}
        <RecurringRadar recurring={recurring} onInspectRecurring={openRecurringSheet} />
          </div>
        )}
      </main>

      <footer className="app-footer">
        <div className="footer-left">
          <span>Read-only local view</span>
          <div className="source-switch" role="group" aria-label="Ledger data source">
            <button
              type="button"
              className="source-switch-btn"
              data-active={sourceMode === 'fixture' ? 'true' : 'false'}
              disabled={isSwitchingSource}
              onClick={() => {
                saveSourcePreference('fixture');
                setSourceMode('fixture');
              }}
            >
              Fixture
            </button>
            <button
              type="button"
              className="source-switch-btn"
              data-active={sourceMode === 'actual' ? 'true' : 'false'}
              disabled={isSwitchingSource}
              title={actualAvailable ? `Switch to ${actualSourceLabel} (read-only local copy)` : 'Connect local Actual copy'}
              onClick={() => void handleToggleDataSource()}
            >
              {isSwitchingSource && sourceMode === 'actual' ? 'Loading…' : 'Actual'}
            </button>
          </div>
          {sourceMode === 'actual' && (
            <button
              type="button"
              className="footer-action-btn"
              disabled={isRefreshingActual}
              onClick={handleRefreshActual}
            >
              {isRefreshingActual ? 'Reloading…' : 'Reload copy'}
            </button>
          )}
        </div>
        <span>
          Internal transfers &amp; card repayments excluded, {snapshot.timezone} EUR cents
        </span>
      </footer>

      <DetailSheet payload={sheet} onClose={() => setSheet(null)} />
    </div>
  );
}
