import { useEffect, useRef, useState, type FormEvent } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Check, Save } from 'lucide-react';
import {
  CANDIDATES,
  JUDGES,
  cleanScores,
  isQuotaError,
  sha256Hex,
  type EncryptedBallotData,
  type JudgeInfo,
  type OrganizerConfigData,
  type ScoreMap,
} from '../lib/constants';
import {
  decryptScoresForJudge,
  encryptScoresForJudge,
  encryptScoresForOrganizer,
  importOrganizerPublicKey,
} from '../lib/crypto';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';

export interface ActiveJudgeSession {
  judge: JudgeInfo;
  password: string;
}

interface JudgesViewProps {
  organizerConfigLoaded: boolean;
  organizerConfig: OrganizerConfigData | null;
  session: ActiveJudgeSession | null;
  onSessionChange: (next: ActiveJudgeSession | null) => void;
  onOpenOrganizerSetup: () => void;
}

export function JudgesView({
  organizerConfigLoaded,
  organizerConfig,
  session,
  onSessionChange,
  onOpenOrganizerSetup,
}: JudgesViewProps) {
  const [nameInput, setNameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({});
  const [invalidIds, setInvalidIds] = useState<Set<string>>(new Set());
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [saveStatus, setSaveStatus] = useState<string>('');
  const [isDirty, setIsDirty] = useState(false);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scoresRef = useRef<ScoreMap>({});
  const sessionRef = useRef<ActiveJudgeSession | null>(session);
  const organizerPubKeyRef = useRef<CryptoKey | null>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    let cancelled = false;
    if (!organizerConfig?.publicKeySpki) {
      organizerPubKeyRef.current = null;
      return;
    }
    importOrganizerPublicKey(organizerConfig.publicKeySpki)
      .then((key) => {
        if (!cancelled) organizerPubKeyRef.current = key;
      })
      .catch(() => {
        if (!cancelled) organizerPubKeyRef.current = null;
      });
    return () => {
      cancelled = true;
    };
  }, [organizerConfig?.publicKeySpki]);

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    if (!session) {
      setLoadState('idle');
      setDraftInputs({});
      setInvalidIds(new Set());
      scoresRef.current = {};
      setSaveStatus('');
      setIsDirty(false);
      return;
    }

    let cancelled = false;
    setLoadState('loading');
    setSaveStatus('Loading your scores…');

    getDoc(doc(db, 'scores', session.judge.id))
      .then(async (snap) => {
        if (cancelled) return;
        let loaded: ScoreMap = {};
        if (snap.exists()) {
          const data = snap.data() as EncryptedBallotData;
          if (data.judgeCipher && data.judgeIv && data.judgeSalt) {
            try {
              loaded = await decryptScoresForJudge(
                {
                  judgeCipher: data.judgeCipher,
                  judgeIv: data.judgeIv,
                  judgeSalt: data.judgeSalt,
                },
                session.password
              );
            } catch {
              loaded = {};
            }
          }
        }
        if (cancelled) return;
        scoresRef.current = loaded;
        const inputs: Record<string, string> = {};
        for (const c of CANDIDATES) {
          inputs[c.id] = typeof loaded[c.id] === 'number' ? String(loaded[c.id]) : '';
        }
        setDraftInputs(inputs);
        setInvalidIds(new Set());
        setIsDirty(false);
        setLoadState('ready');
        setSaveStatus(organizerConfig ? 'Ready.' : 'Waiting for organizer setup.');
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadState('error');
        if (isQuotaError(err)) {
          setSaveStatus('Daily database limit reached. Please try again tomorrow.');
        } else {
          setSaveStatus('Could not load your scores. Reload the page and try again.');
        }
      });

    return () => {
      cancelled = true;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [session?.judge.id, session?.password, Boolean(organizerConfig)]);

  const persistScores = async (activeSession: ActiveJudgeSession, scoresToSave: ScoreMap) => {
    if (!organizerConfig) {
      setSaveStatus('Ask the organizer to set up their password first.');
      return;
    }

    const clean = cleanScores(scoresToSave);
    const path = `scores/${activeSession.judge.id}`;
    setSaveStatus('Saving…');

    try {
      const orgKey =
        organizerPubKeyRef.current ||
        (await importOrganizerPublicKey(organizerConfig.publicKeySpki));
      organizerPubKeyRef.current = orgKey;

      const [judgeEnc, orgEnc] = await Promise.all([
        encryptScoresForJudge(clean, activeSession.password),
        encryptScoresForOrganizer(clean, orgKey),
      ]);

      const payload: EncryptedBallotData = {
        judgeId: activeSession.judge.id,
        judgeName: activeSession.judge.name,
        judgeCipher: judgeEnc.judgeCipher,
        judgeIv: judgeEnc.judgeIv,
        judgeSalt: judgeEnc.judgeSalt,
        organizerCipher: orgEnc.organizerCipher,
        organizerIv: orgEnc.organizerIv,
        organizerWrappedKey: orgEnc.organizerWrappedKey,
        submittedCount: Object.keys(clean).length,
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'scores', activeSession.judge.id), payload);
      if (sessionRef.current?.judge.id === activeSession.judge.id) {
        setIsDirty(false);
        setSaveStatus('Saved.');
      }
    } catch (err) {
      if (sessionRef.current?.judge.id !== activeSession.judge.id) return;
      if (isQuotaError(err)) {
        setSaveStatus('Daily database limit reached. Scores could not be saved.');
      } else {
        setSaveStatus('Could not save right now. Check your connection and try again.');
        try {
          handleFirestoreError(err, OperationType.WRITE, path);
        } catch {
          // Structured error logged
        }
      }
    }
  };

  const handleScoreChange = (candidateId: string, rawValue: string) => {
    setDraftInputs((prev) => ({ ...prev, [candidateId]: rawValue }));

    const trimmed = rawValue.trim().replace(',', '.');
    const nextScores = { ...scoresRef.current };
    const nextInvalid = new Set(invalidIds);

    if (trimmed === '') {
      delete nextScores[candidateId];
      nextInvalid.delete(candidateId);
    } else {
      const num = Number(trimmed);
      if (!Number.isFinite(num) || num < 0 || num > 100) {
        nextInvalid.add(candidateId);
        setInvalidIds(nextInvalid);
        setSaveStatus('Enter a score from 0 to 100.');
        return;
      }
      nextScores[candidateId] = Math.round(num * 10000) / 10000;
      nextInvalid.delete(candidateId);
    }

    setInvalidIds(nextInvalid);
    scoresRef.current = nextScores;
    setIsDirty(true);
    setSaveStatus('Unsaved changes…');

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const current = sessionRef.current;
    if (current && organizerConfig) {
      saveTimerRef.current = setTimeout(() => {
        void persistScores(current, scoresRef.current);
      }, 1200);
    }
  };

  const handleSaveNow = () => {
    if (invalidIds.size > 0) {
      setSaveStatus('Fix highlighted scores (0 to 100) before saving.');
      return;
    }
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (session) {
      void persistScores(session, scoresRef.current);
    }
  };

  const handleJudgeLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError('');

    const normalizedName = nameInput.trim().toLowerCase();
    const matched = JUDGES.find((j) => j.name.toLowerCase() === normalizedName);

    setLoginBusy(true);
    try {
      let ok = false;
      try {
        const digest = await sha256Hex(passwordInput);
        ok = Boolean(matched && digest === matched.hash);
      } catch {
        setLoginError('Login is not supported in this browser.');
        return;
      }

      if (!ok || !matched) {
        setLoginError('Name or password is incorrect.');
        return;
      }

      const enteredPassword = passwordInput;
      setNameInput('');
      setPasswordInput('');
      onSessionChange({ judge: matched, password: enteredPassword });
    } finally {
      setLoginBusy(false);
    }
  };

  const scoredCount = CANDIDATES.filter(
    (c) => typeof scoresRef.current[c.id] === 'number'
  ).length;
  const inputsDisabled = loadState !== 'ready' || !organizerConfig;

  return (
    <section aria-label="Judges’ tabulation">
      <div className="bg-[var(--hof-navy)] text-white text-center font-extrabold tracking-[0.04em] text-[clamp(16px,2.4vw,21px)] py-2.5 px-3">
        JUDGES’ TABULATION
      </div>

      {!session ? (
        <form
          onSubmit={handleJudgeLogin}
          noValidate
          className="mt-5 max-w-[380px] mx-auto bg-[var(--hof-paper)] border border-[var(--hof-line)] p-6"
        >
          <p className="text-[13px] font-normal text-[var(--hof-mute)] mt-0 mb-3">
            Log in to enter your scores.
          </p>

          <label htmlFor="ln" className="block text-sm font-bold text-[var(--hof-ink)] mt-3 mb-1">
            Name
          </label>
          <input
            id="ln"
            type="text"
            autoComplete="off"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            className="w-full min-h-[42px] px-3 py-2 text-sm font-medium bg-[var(--hof-paper)] text-[var(--hof-ink)] border border-[var(--hof-line)] rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-1"
          />

          <label htmlFor="lp" className="block text-sm font-bold text-[var(--hof-ink)] mt-3 mb-1">
            Password
          </label>
          <input
            id="lp"
            type="password"
            autoComplete="off"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            className="w-full min-h-[42px] px-3 py-2 text-sm font-medium bg-[var(--hof-paper)] text-[var(--hof-ink)] border border-[var(--hof-line)] rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-1"
          />

          {loginError && (
            <div role="alert" className="mt-3 text-[13px] font-semibold text-[var(--hof-warn)]">
              {loginError}
            </div>
          )}

          <button
            type="submit"
            disabled={loginBusy}
            className="mt-4 min-h-[42px] px-5 py-2 text-sm font-bold bg-[var(--hof-navy)] text-white rounded-sm hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
          >
            {loginBusy ? 'Logging in…' : 'Log in'}
          </button>
        </form>
      ) : (
        <div className="mt-3">
          {organizerConfigLoaded && !organizerConfig && (
            <div
              role="alert"
              className="mb-3 p-4 bg-[var(--hof-paper)] border border-[var(--hof-warn)] flex flex-wrap items-center justify-between gap-3"
            >
              <p className="text-[13px] font-semibold text-[var(--hof-warn)] m-0">
                Before saving scores, ask the organizer to complete the one-time Organizer password setup so all ballots stay private until revealed.
              </p>
              <button
                type="button"
                onClick={onOpenOrganizerSetup}
                className="min-h-[38px] px-3.5 py-1.5 text-xs font-bold bg-[var(--hof-navy)] text-white rounded-sm hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
              >
                Open Organizer setup
              </button>
            </div>
          )}

          <div className="bg-[var(--hof-paper)] border border-[var(--hof-line)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-[var(--hof-ink)]">
                Logged in as <strong className="font-extrabold">{session.judge.name}</strong>
              </div>
              <div
                role="status"
                aria-live="polite"
                className="text-[13px] font-normal text-[var(--hof-mute)] mt-1 flex flex-wrap items-center gap-2"
              >
                <span className="font-score font-semibold text-[var(--hof-ink)]">
                  {scoredCount} / {CANDIDATES.length} scored
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  {saveStatus === 'Saved.' && (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  )}
                  {saveStatus}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSaveNow}
                disabled={inputsDisabled || saveStatus === 'Saving…'}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 text-sm font-bold bg-[var(--hof-navy)] text-white rounded-sm hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save now</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (saveTimerRef.current) {
                    clearTimeout(saveTimerRef.current);
                    saveTimerRef.current = null;
                  }
                  onSessionChange(null);
                }}
                className="min-h-[40px] px-4 py-2 text-sm font-bold bg-transparent text-[var(--hof-ink)] border border-[var(--hof-line)] rounded-sm hover:bg-[var(--hof-surface-subtle)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
              >
                Log out
              </button>
            </div>
          </div>

          <p className="text-[13px] font-normal text-[var(--hof-mute)] my-3">
            Enter a score from 0 to 100 for each candidate. Decimals are fine. Scores save automatically.
          </p>

          <div className="overflow-x-auto border border-[var(--hof-line)] bg-[var(--hof-paper)]">
            <table className="w-full min-w-[480px] border-collapse">
              <thead>
                <tr className="bg-[var(--hof-blue)] text-white text-[13px]">
                  <th className="py-2.5 px-3 text-left font-bold">Candidate</th>
                  <th className="py-2.5 px-3 text-left font-bold">Representing</th>
                  <th className="py-2.5 px-3 text-right font-bold w-36">Your score</th>
                </tr>
              </thead>
              <tbody>
                {CANDIDATES.map((c) => {
                  const invalid = invalidIds.has(c.id);
                  return (
                    <tr
                      key={c.id}
                      className="border-b border-[var(--hof-line)] last:border-b-0"
                    >
                      <td className="py-2.5 px-3 font-semibold text-sm text-[var(--hof-ink)]">
                        {c.name}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-sm text-[var(--hof-mute)]">
                        {c.region}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={draftInputs[c.id] ?? ''}
                          onChange={(e) => handleScoreChange(c.id, e.target.value)}
                          onBlur={() => {
                            if (
                              isDirty &&
                              invalidIds.size === 0 &&
                              session &&
                              organizerConfig
                            ) {
                              if (saveTimerRef.current) {
                                clearTimeout(saveTimerRef.current);
                                saveTimerRef.current = null;
                              }
                              void persistScores(session, scoresRef.current);
                            }
                          }}
                          disabled={inputsDisabled}
                          aria-label={`Score for ${c.name}`}
                          aria-invalid={invalid}
                          placeholder="0–100"
                          className={`w-28 min-h-[38px] px-2.5 py-1.5 text-center text-sm font-score font-semibold bg-[var(--hof-paper)] text-[var(--hof-ink)] rounded-sm border transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-1 ${
                            invalid
                              ? 'border-[var(--hof-warn)] text-[var(--hof-warn)]'
                              : 'border-[var(--hof-line)]'
                          }`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
