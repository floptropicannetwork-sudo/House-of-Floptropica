import { useMemo, useState, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  EyeOff,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  CANDIDATES,
  JUDGES,
  TOP_CUTOFF,
  formatScore,
  type DecryptedJudgeBallot,
  type JudgeId,
  type OrganizerConfigData,
  type StandingRow,
} from '../lib/constants';

interface StandingsViewProps {
  loading: boolean;
  offline: boolean;
  quotaError: boolean;
  revealed: boolean;
  isOrganizerUnlocked: boolean;
  showOrganizerModal: boolean;
  onCloseOrganizerModal: () => void;
  organizerConfigLoaded: boolean;
  organizerConfig: OrganizerConfigData | null;
  organizerAuthBusy: boolean;
  organizerAuthError: string | null;
  onSetupOrganizer: (password: string) => void;
  onUnlockOrganizer: (password: string) => void;
  judgedCount: number;
  rows: StandingRow[];
  hasUnpublishedChanges: boolean;
  actionBusy: boolean;
  actionMessage: string | null;
  actionError: string | null;
  decryptedBallots: Partial<Record<JudgeId, DecryptedJudgeBallot>>;
  onToggleReveal: () => void;
  onPublishLatest: () => void;
  onClearJudgeScores: (judgeId: JudgeId) => void;
}

export function StandingsView({
  loading,
  offline,
  quotaError,
  revealed,
  isOrganizerUnlocked,
  showOrganizerModal,
  onCloseOrganizerModal,
  organizerConfigLoaded,
  organizerConfig,
  organizerAuthBusy,
  organizerAuthError,
  onSetupOrganizer,
  onUnlockOrganizer,
  judgedCount,
  rows,
  hasUnpublishedChanges,
  actionBusy,
  actionMessage,
  actionError,
  decryptedBallots,
  onToggleReveal,
  onPublishLatest,
  onClearJudgeScores,
}: StandingsViewProps) {
  const [query, setQuery] = useState('');
  const [showJudgesPanel, setShowJudgesPanel] = useState(false);
  const [confirmClearId, setConfirmClearId] = useState<JudgeId | null>(null);
  const [inspectJudgeId, setInspectJudgeId] = useState<JudgeId | null>(null);

  const [orgPassword, setOrgPassword] = useState('');
  const [orgPasswordConfirm, setOrgPasswordConfirm] = useState('');
  const [localFormError, setLocalFormError] = useState('');

  const seeScores = revealed || isOrganizerUnlocked;

  const rankedRows = useMemo(() => {
    return rows.map((row, idx) => ({
      ...row,
      rank: seeScores && row.overall !== null ? idx + 1 : null,
      tier:
        revealed && row.overall !== null
          ? idx < TOP_CUTOFF
            ? 'top'
            : 'unplaced'
          : isOrganizerUnlocked && !revealed && row.overall !== null
            ? idx < TOP_CUTOFF
              ? 'preview-top'
              : 'preview-unplaced'
            : 'hidden',
    }));
  }, [rows, seeScores, revealed, isOrganizerUnlocked]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rankedRows;
    return rankedRows.filter(
      (r) =>
        r.candidate.name.toLowerCase().includes(q) ||
        r.candidate.region.toLowerCase().includes(q)
    );
  }, [rankedRows, query]);

  const handleOrganizerSubmit = (e: FormEvent) => {
    e.preventDefault();
    setLocalFormError('');
    if (!organizerConfig) {
      if (orgPassword.length < 8) {
        setLocalFormError('Choose a password with at least 8 characters.');
        return;
      }
      if (orgPassword !== orgPasswordConfirm) {
        setLocalFormError('Passwords do not match.');
        return;
      }
      const pw = orgPassword;
      setOrgPassword('');
      setOrgPasswordConfirm('');
      onSetupOrganizer(pw);
    } else {
      if (!orgPassword) {
        setLocalFormError('Enter the organizer password.');
        return;
      }
      const pw = orgPassword;
      setOrgPassword('');
      onUnlockOrganizer(pw);
    }
  };

  const handleDownloadCsv = () => {
    const headers = ['Rank', 'Candidate', 'Representing', 'Overall Score', 'Placement'];
    const lines = [
      headers.join(','),
      ...rankedRows.map((row) => {
        const rankStr = row.rank !== null ? String(row.rank) : '';
        const scoreStr =
          seeScores && row.overall !== null ? formatScore(row.overall) : 'Not available';
        const placement =
          seeScores && row.overall !== null && row.rank !== null
            ? row.rank <= TOP_CUTOFF
              ? `Top ${TOP_CUTOFF}`
              : 'Unplaced'
            : '';
        return [
          rankStr,
          `"${row.candidate.name.replace(/"/g, '""')}"`,
          `"${row.candidate.region.replace(/"/g, '""')}"`,
          scoreStr,
          placement,
        ].join(',');
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hof-all-star-standings.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const inspectedJudge = inspectJudgeId
    ? JUDGES.find((j) => j.id === inspectJudgeId) ?? null
    : null;
  const inspectedBallot = inspectJudgeId ? decryptedBallots[inspectJudgeId] : undefined;

  return (
    <section aria-label="Current standing">
      <div className="bg-[var(--hof-navy)] text-white text-center font-extrabold tracking-[0.04em] text-[clamp(16px,2.4vw,21px)] py-2.5 px-3">
        CURRENT STANDING
      </div>

      {offline && (
        <div
          role="alert"
          className="mt-3 p-3 bg-[var(--hof-paper)] border border-[var(--hof-warn)] text-[var(--hof-warn)] text-sm font-semibold"
        >
          Unable to reach the live database right now. Check your connection and reload the page.
        </div>
      )}

      {quotaError && (
        <div
          role="alert"
          className="mt-3 p-3 bg-[var(--hof-paper)] border border-[var(--hof-warn)] text-[var(--hof-warn)] text-sm font-semibold"
        >
          Daily database usage limit reached. Live updates will resume when quota resets at midnight Pacific time.
        </div>
      )}

      {!isOrganizerUnlocked && showOrganizerModal && (
        <div className="mt-3 bg-[var(--hof-paper)] border border-[var(--hof-line)] p-4">
          <div className="flex items-start justify-between gap-3 mb-2">
            <div>
              <h2 className="text-sm font-bold text-[var(--hof-ink)] m-0">
                {!organizerConfigLoaded
                  ? 'Organizer access'
                  : organizerConfig
                    ? 'Organizer log in'
                    : 'Set up organizer password'}
              </h2>
              <p className="text-[13px] font-normal text-[var(--hof-mute)] mt-1 mb-0">
                {!organizerConfigLoaded
                  ? 'Loading organizer configuration…'
                  : organizerConfig
                    ? 'Enter your organizer password to preview hidden scores and control when results are revealed.'
                    : 'Create your one-time organizer password. It locks the organizer controls and encrypts judge scores so visitors cannot peek before reveal.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onCloseOrganizerModal}
              aria-label="Close organizer panel"
              className="p-1.5 text-[var(--hof-mute)] hover:text-[var(--hof-ink)] cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {organizerConfigLoaded && (
            <form onSubmit={handleOrganizerSubmit} className="mt-3 max-w-sm space-y-3" noValidate>
              <div>
                <label
                  htmlFor="org-pw"
                  className="block text-xs font-bold text-[var(--hof-ink)] mb-1"
                >
                  {organizerConfig ? 'Organizer password' : 'New organizer password (min 8 characters)'}
                </label>
                <input
                  id="org-pw"
                  type="password"
                  autoComplete="off"
                  value={orgPassword}
                  onChange={(e) => setOrgPassword(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 text-sm font-medium bg-[var(--hof-paper)] text-[var(--hof-ink)] border border-[var(--hof-line)] rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-1"
                />
              </div>

              {!organizerConfig && (
                <div>
                  <label
                    htmlFor="org-pw-confirm"
                    className="block text-xs font-bold text-[var(--hof-ink)] mb-1"
                  >
                    Confirm password
                  </label>
                  <input
                    id="org-pw-confirm"
                    type="password"
                    autoComplete="off"
                    value={orgPasswordConfirm}
                    onChange={(e) => setOrgPasswordConfirm(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 text-sm font-medium bg-[var(--hof-paper)] text-[var(--hof-ink)] border border-[var(--hof-line)] rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-1"
                  />
                </div>
              )}

              {(localFormError || organizerAuthError) && (
                <p role="alert" className="text-[13px] font-semibold text-[var(--hof-warn)] m-0">
                  {localFormError || organizerAuthError}
                </p>
              )}

              <button
                type="submit"
                disabled={organizerAuthBusy}
                className="min-h-[40px] px-4 py-2 text-sm font-bold bg-[var(--hof-navy)] text-white rounded-sm hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
              >
                {organizerAuthBusy
                  ? organizerConfig
                    ? 'Unlocking…'
                    : 'Saving…'
                  : organizerConfig
                    ? 'Unlock controls'
                    : 'Save organizer password'}
              </button>
            </form>
          )}
        </div>
      )}

      {isOrganizerUnlocked && (
        <div className="mt-3 bg-[var(--hof-paper)] border border-[var(--hof-line)] p-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold text-[var(--hof-ink)] m-0">
                Organizer controls
              </h2>
              <p className="text-[13px] font-normal text-[var(--hof-mute)] mt-1 mb-0 leading-relaxed">
                {judgedCount} of {JUDGES.length} judges have entered scores. Scores are currently{' '}
                <strong className="font-semibold text-[var(--hof-ink)]">
                  {revealed ? 'visible to everyone' : 'hidden from visitors'}
                </strong>
                .{!revealed && ' You can still see them below.'}
              </p>
              {revealed && hasUnpublishedChanges && (
                <p className="text-[13px] font-semibold text-[var(--hof-warn)] mt-1.5 mb-0">
                  New judge scores were saved after the last publish. Publish latest standings to update the public table.
                </p>
              )}
              {actionMessage && (
                <p role="status" className="text-[13px] font-semibold text-[var(--hof-mute)] mt-1.5 mb-0">
                  {actionMessage}
                </p>
              )}
              {actionError && (
                <p role="alert" className="text-[13px] font-semibold text-[var(--hof-warn)] mt-1.5 mb-0">
                  {actionError}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {revealed && hasUnpublishedChanges && (
                <button
                  type="button"
                  onClick={onPublishLatest}
                  disabled={actionBusy}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-sm font-bold bg-[var(--hof-gold)] text-[var(--hof-gold-ink)] rounded-sm hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Update public standings</span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleReveal}
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-sm font-bold bg-[var(--hof-navy)] text-white rounded-sm hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
              >
                {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>
                  {actionBusy
                    ? 'Updating…'
                    : revealed
                      ? 'Hide scores'
                      : 'Show scores'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleDownloadCsv}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-sm font-bold bg-transparent text-[var(--hof-ink)] border border-[var(--hof-line)] rounded-sm hover:bg-[var(--hof-surface-subtle)] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>

              <button
                type="button"
                onClick={() => setShowJudgesPanel((v) => !v)}
                aria-expanded={showJudgesPanel}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-sm font-bold bg-transparent text-[var(--hof-ink)] border border-[var(--hof-line)] rounded-sm hover:bg-[var(--hof-surface-subtle)] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
              >
                <span>Judges</span>
                {showJudgesPanel ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {showJudgesPanel && (
            <div className="mt-4 pt-4 border-t border-[var(--hof-line)] overflow-x-auto">
              <table className="w-full min-w-[460px] border-collapse text-sm">
                <thead>
                  <tr className="text-left text-xs text-[var(--hof-mute)] font-semibold border-b border-[var(--hof-line)]">
                    <th className="py-2 pr-3 font-semibold">Judge</th>
                    <th className="py-2 px-3 text-right font-semibold">Scored</th>
                    <th className="py-2 pl-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {JUDGES.map((judge) => {
                    const ballot = decryptedBallots[judge.id];
                    const count = ballot ? Object.keys(ballot.scores || {}).length : 0;
                    const confirmingClear = confirmClearId === judge.id;

                    return (
                      <tr
                        key={judge.id}
                        className="border-b border-[var(--hof-line)]/50 last:border-b-0"
                      >
                        <td className="py-2.5 pr-3 font-semibold text-[var(--hof-ink)]">
                          {judge.name}
                        </td>
                        <td className="py-2.5 px-3 text-right font-score text-[var(--hof-ink)] whitespace-nowrap">
                          {count} / {CANDIDATES.length}
                        </td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <button
                              type="button"
                              onClick={() =>
                                setInspectJudgeId((cur) => (cur === judge.id ? null : judge.id))
                              }
                              className="px-2.5 py-1 text-xs font-bold border border-[var(--hof-line)] text-[var(--hof-ink)] rounded-sm hover:bg-[var(--hof-surface-subtle)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
                            >
                              {inspectJudgeId === judge.id ? 'Hide scores' : 'View scores'}
                            </button>

                            {count > 0 && (
                              confirmingClear ? (
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() => {
                                    setConfirmClearId(null);
                                    onClearJudgeScores(judge.id);
                                  }}
                                  className="px-2.5 py-1 text-xs font-bold bg-[var(--hof-warn)] text-white rounded-sm hover:opacity-90 cursor-pointer disabled:opacity-60"
                                >
                                  Confirm clear
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmClearId(judge.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold border border-[var(--hof-line)] text-[var(--hof-warn)] rounded-sm hover:bg-[var(--hof-surface-subtle)] cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Clear</span>
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {inspectedJudge && (
                <div className="mt-4 pt-3 border-t border-[var(--hof-line)]">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="text-xs font-bold text-[var(--hof-ink)] m-0">
                      Scores from {inspectedJudge.name}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setInspectJudgeId(null)}
                      className="text-xs font-semibold text-[var(--hof-mute)] hover:text-[var(--hof-ink)] cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1.5 text-xs">
                    {CANDIDATES.map((c) => {
                      const val = inspectedBallot?.scores?.[c.id];
                      return (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-2 py-1 border-b border-[var(--hof-line)]/40"
                        >
                          <span className="truncate font-medium text-[var(--hof-ink)]">
                            {c.name}
                          </span>
                          <span className="font-score font-bold text-[var(--hof-ink)] shrink-0">
                            {typeof val === 'number' ? formatScore(val) : '–'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mt-3 mb-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="text-[13px] text-[var(--hof-mute)] font-normal flex flex-wrap items-center gap-2">
          <span>{CANDIDATES.length} candidates</span>
          <span aria-hidden="true">·</span>
          <span>
            {judgedCount} of {JUDGES.length} judges scored
          </span>
          <span aria-hidden="true">·</span>
          <span>{revealed ? 'Scores revealed' : 'Scores hidden'}</span>
        </div>

        <label className="relative flex items-center w-full sm:w-64">
          <span className="sr-only">Filter candidates or regions</span>
          <Search className="w-3.5 h-3.5 text-[var(--hof-mute)] absolute left-2.5 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter candidate or region"
            className="w-full min-h-[38px] pl-8 pr-3 py-1.5 text-[13px] font-medium bg-[var(--hof-paper)] text-[var(--hof-ink)] placeholder:text-[var(--hof-mute)] border border-[var(--hof-line)] rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-1"
          />
        </label>
      </div>

      <div className="overflow-x-auto border border-[var(--hof-line)] bg-[var(--hof-paper)]">
        <table className="w-full min-w-[540px] border-collapse">
          <thead>
            <tr className="bg-[var(--hof-blue)] text-white text-[13px]">
              <th className="py-2.5 px-2 text-center w-16 font-bold">Rank</th>
              <th className="py-2.5 px-3 text-left font-bold">Candidate</th>
              <th className="py-2.5 px-3 text-left font-bold">Representing</th>
              {revealed && (
                <th className="py-2.5 px-3 text-left font-bold w-28">Standing</th>
              )}
              <th className="py-2.5 px-3 text-right font-bold">Overall score</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <tr key={i} className="border-b border-[var(--hof-line)]/60">
                  <td className="py-2.5 px-2 text-center">
                    <div className="h-4 w-6 mx-auto bg-[var(--hof-cell)] animate-pulse rounded-xs" />
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="h-4 w-36 bg-[var(--hof-cell)] animate-pulse rounded-xs" />
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="h-4 w-24 bg-[var(--hof-cell)] animate-pulse rounded-xs" />
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <div className="h-4 w-32 ml-auto bg-[var(--hof-cell)] animate-pulse rounded-xs" />
                  </td>
                </tr>
              ))
            ) : filteredRows.length === 0 ? (
              <tr>
                <td
                  colSpan={revealed ? 5 : 4}
                  className="py-8 px-4 text-center text-sm font-normal text-[var(--hof-mute)]"
                >
                  No candidates match “{query}”.
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                const rowBg =
                  row.tier === 'top'
                    ? 'bg-[var(--hof-green)] text-[var(--hof-green-ink)]'
                    : row.tier === 'unplaced'
                      ? 'bg-[var(--hof-red)] text-[var(--hof-red-ink)]'
                      : 'bg-[var(--hof-paper)] text-[var(--hof-ink)]';

                return (
                  <tr
                    key={row.candidate.id}
                    className={`${rowBg} border-b border-[var(--hof-line)] last:border-b-0 transition-colors`}
                  >
                    <td className="py-2.5 px-2 text-center font-extrabold text-[15px] font-score">
                      {row.rank !== null ? row.rank : '–'}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-sm">
                      {row.candidate.name}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-sm opacity-90">
                      {row.candidate.region}
                    </td>
                    {revealed && (
                      <td className="py-2.5 px-3 text-xs font-bold whitespace-nowrap">
                        {row.rank !== null
                          ? row.rank <= TOP_CUTOFF
                            ? `Top ${TOP_CUTOFF}`
                            : 'Unplaced'
                          : '—'}
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {seeScores && row.overall !== null ? (
                        <span className="font-score font-bold text-sm">
                          {formatScore(row.overall)}
                          {isOrganizerUnlocked && !revealed && (
                            <span className="font-sans text-xs font-semibold text-[var(--hof-mute)] ml-1.5">
                              (hidden)
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="italic font-medium text-[13px] text-[var(--hof-mute)]">
                          Score is not yet available
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {revealed && (
        <div className="mt-3 space-y-1.5">
          <div className="flex flex-wrap gap-3 text-xs font-semibold">
            <span className="px-2.5 py-1 bg-[var(--hof-green)] text-[var(--hof-green-ink)] border border-[var(--hof-line)]">
              Green = top {TOP_CUTOFF}
            </span>
            <span className="px-2.5 py-1 bg-[var(--hof-red)] text-[var(--hof-red-ink)] border border-[var(--hof-line)]">
              Red = unplaced
            </span>
          </div>
          <p className="text-[13px] font-normal text-[var(--hof-mute)] m-0">
            Overall score is the average of the scores given by the judges.
          </p>
        </div>
      )}

      {!revealed && !isOrganizerUnlocked && (
        <p className="mt-3 text-[13px] font-normal text-[var(--hof-mute)]">
          Scores and rankings are hidden until the organizer reveals them. This page updates automatically when scores go live.
        </p>
      )}
    </section>
  );
}
