import { useCallback, useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header, type AppView } from './components/Header';
import { JudgesView, type ActiveJudgeSession } from './components/JudgesView';
import { StandingsView } from './components/StandingsView';
import {
  JUDGES,
  averagesEqual,
  buildRowsFromAverages,
  computeStandingsFromScores,
  isPermissionDeniedError,
  isQuotaError,
  sortStandingRows,
  type DecryptedJudgeBallot,
  type EncryptedBallotData,
  type JudgeId,
  type OrganizerConfigData,
  type SettingsStateData,
  type StandingsPublicData,
} from './lib/constants';
import {
  createOrganizerKeyBundle,
  decryptScoresForOrganizer,
  encryptScoresForOrganizer,
  importOrganizerPublicKey,
  unlockOrganizerPrivateKey,
} from './lib/crypto';
import { OperationType, db, handleFirestoreError, testConnection } from './lib/firebase';

function getInitialTheme(): boolean {
  try {
    const saved = localStorage.getItem('hof-theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // Ignore storage access errors
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

function getHashView(): AppView {
  return window.location.hash === '#judges' ? 'judges' : 'home';
}

function TabulationApp() {
  const [view, setView] = useState<AppView>(getHashView);
  const [isDark, setIsDark] = useState<boolean>(getInitialTheme);

  const [offline, setOffline] = useState(false);
  const [quotaError, setQuotaError] = useState(false);

  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsState, setSettingsState] = useState<SettingsStateData | null>(null);
  const [publicStandings, setPublicStandings] = useState<StandingsPublicData | null>(null);

  const [organizerConfigLoaded, setOrganizerConfigLoaded] = useState(false);
  const [organizerConfig, setOrganizerConfig] = useState<OrganizerConfigData | null>(null);
  const [organizerPrivateKey, setOrganizerPrivateKey] = useState<CryptoKey | null>(null);
  const [showOrganizerModal, setShowOrganizerModal] = useState(false);
  const [organizerAuthBusy, setOrganizerAuthBusy] = useState(false);
  const [organizerAuthError, setOrganizerAuthError] = useState<string | null>(null);

  const [judgeSession, setJudgeSession] = useState<ActiveJudgeSession | null>(null);
  const [decryptedBallots, setDecryptedBallots] = useState<
    Partial<Record<JudgeId, DecryptedJudgeBallot>>
  >({});

  const [actionBusy, setActionBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const isOrganizerUnlocked = Boolean(organizerPrivateKey);
  const revealed = Boolean(settingsState?.revealed);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('hof-theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage access errors
    }
  }, [isDark]);

  useEffect(() => {
    const onHashChange = () => setView(getHashView());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((next: AppView) => {
    window.location.hash = next === 'judges' ? 'judges' : 'home';
    setView(next);
  }, []);

  useEffect(() => {
    void testConnection().then((ok) => {
      if (!ok) setOffline(true);
    });
  }, []);

  // Listen to organizer/config (immutable create-once password verifier & RSA public key)
  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, 'organizer', 'config'),
      (snap) => {
        setOrganizerConfig(snap.exists() ? (snap.data() as OrganizerConfigData) : null);
        setOrganizerConfigLoaded(true);
      },
      (error) => {
        setOrganizerConfigLoaded(true);
        if (isQuotaError(error)) setQuotaError(true);
      }
    );
    return unsubscribe;
  }, []);

  // Public listener for settings/state
  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, 'settings', 'state'),
      (snap) => {
        setOffline(false);
        setSettingsState(snap.exists() ? (snap.data() as SettingsStateData) : null);
        setSettingsLoaded(true);
      },
      (error) => {
        setSettingsLoaded(true);
        if (isQuotaError(error)) {
          setQuotaError(true);
        } else if (isPermissionDeniedError(error)) {
          try {
            handleFirestoreError(error, OperationType.GET, 'settings/state');
          } catch {
            // Diagnostics logged
          }
        } else {
          setOffline(true);
        }
      }
    );
    return unsubscribe;
  }, []);

  // Public standings listener: only attach when revealed === true
  useEffect(() => {
    if (!revealed) {
      setPublicStandings(null);
      return;
    }
    const unsubscribe = onSnapshot(
      doc(db, 'standings', 'public'),
      (snap) => {
        setPublicStandings(snap.exists() ? (snap.data() as StandingsPublicData) : null);
      },
      (error) => {
        if (isQuotaError(error)) {
          setQuotaError(true);
        } else if (!isPermissionDeniedError(error)) {
          console.error('Standings subscription error:', error);
        }
      }
    );
    return unsubscribe;
  }, [revealed]);

  // Organizer-only live decryption of the 4 individual judge ballots (targeted doc listeners, no list queries)
  useEffect(() => {
    if (!organizerPrivateKey) {
      setDecryptedBallots({});
      return;
    }

    const unsubscribers = JUDGES.map((judge) =>
      onSnapshot(
        doc(db, 'scores', judge.id),
        (snap) => {
          if (!snap.exists()) {
            setDecryptedBallots((prev) => {
              const next = { ...prev };
              delete next[judge.id];
              return next;
            });
            return;
          }
          const data = snap.data() as EncryptedBallotData;
          decryptScoresForOrganizer(
            {
              organizerCipher: data.organizerCipher,
              organizerIv: data.organizerIv,
              organizerWrappedKey: data.organizerWrappedKey,
            },
            organizerPrivateKey
          )
            .then((scores) => {
              setDecryptedBallots((prev) => ({
                ...prev,
                [judge.id]: {
                  judgeId: judge.id,
                  judgeName: judge.name,
                  scores,
                  submittedCount: Object.keys(scores).length,
                },
              }));
            })
            .catch((err) => {
              console.error(`Failed to decrypt ballot for ${judge.id}:`, err);
            });
        },
        (error) => {
          if (isQuotaError(error)) setQuotaError(true);
        }
      )
    );

    return () => {
      for (const unsub of unsubscribers) unsub();
    };
  }, [organizerPrivateKey]);

  const adminComputed = useMemo(
    () => computeStandingsFromScores(decryptedBallots),
    [decryptedBallots]
  );

  const displayedRows = useMemo(() => {
    if (isOrganizerUnlocked) {
      return sortStandingRows(adminComputed.rows);
    }
    if (revealed && publicStandings?.averages) {
      return sortStandingRows(buildRowsFromAverages(publicStandings.averages));
    }
    return buildRowsFromAverages({});
  }, [isOrganizerUnlocked, adminComputed.rows, revealed, publicStandings]);

  const displayedJudgedCount = isOrganizerUnlocked
    ? adminComputed.judgedCount
    : settingsState?.judgedCount ?? 0;

  const hasUnpublishedChanges = useMemo(() => {
    if (!isOrganizerUnlocked || !revealed) return false;
    const published = publicStandings?.averages ?? {};
    const publishedCount = publicStandings?.judgedCount ?? 0;
    return (
      !averagesEqual(adminComputed.averages, published) ||
      adminComputed.judgedCount !== publishedCount
    );
  }, [isOrganizerUnlocked, revealed, publicStandings, adminComputed]);

  const handleSetupOrganizer = useCallback(async (password: string) => {
    setOrganizerAuthBusy(true);
    setOrganizerAuthError(null);
    try {
      const bundle = await createOrganizerKeyBundle(password);
      const configDoc: OrganizerConfigData = {
        salt: bundle.salt,
        verifier: bundle.verifier,
        publicKeySpki: bundle.publicKeySpki,
        wrappedPrivateKey: bundle.wrappedPrivateKey,
        wrapIv: bundle.wrapIv,
        createdAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'organizer', 'config'), configDoc);
      setOrganizerPrivateKey(bundle.privateKey);
      setShowOrganizerModal(false);
    } catch (error) {
      if (isQuotaError(error)) {
        setOrganizerAuthError('Daily database limit reached.');
      } else if (isPermissionDeniedError(error)) {
        setOrganizerAuthError(
          'An organizer password has already been set. Reload the page and enter it to log in.'
        );
      } else {
        setOrganizerAuthError('Could not save organizer setup. Please try again.');
      }
    } finally {
      setOrganizerAuthBusy(false);
    }
  }, []);

  const handleUnlockOrganizer = useCallback(
    async (password: string) => {
      if (!organizerConfig) return;
      setOrganizerAuthBusy(true);
      setOrganizerAuthError(null);
      try {
        const key = await unlockOrganizerPrivateKey(password, organizerConfig);
        if (!key) {
          setOrganizerAuthError('Organizer password is incorrect.');
          return;
        }
        setOrganizerPrivateKey(key);
        setShowOrganizerModal(false);
      } catch {
        setOrganizerAuthError('Could not verify organizer password in this browser.');
      } finally {
        setOrganizerAuthBusy(false);
      }
    },
    [organizerConfig]
  );

  const handleLockOrganizer = useCallback(() => {
    setOrganizerPrivateKey(null);
    setDecryptedBallots({});
    setActionMessage(null);
    setActionError(null);
    setOrganizerAuthError(null);
  }, []);

  const writeStateAndStandings = useCallback(
    async (nextRevealed: boolean, successLabel: string) => {
      if (!isOrganizerUnlocked) return;
      setActionBusy(true);
      setActionError(null);
      setActionMessage(null);
      try {
        const { averages, judgedCount } = computeStandingsFromScores(decryptedBallots);
        const batch = writeBatch(db);
        batch.set(doc(db, 'settings', 'state'), {
          revealed: nextRevealed,
          judgedCount,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'standings', 'public'), {
          revealed: nextRevealed,
          judgedCount,
          averages: nextRevealed ? averages : {},
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        setActionMessage(successLabel);
      } catch (error) {
        if (isQuotaError(error)) {
          setQuotaError(true);
          setActionError('Daily database limit reached.');
        } else {
          setActionError('Could not update standings visibility. Please try again.');
          try {
            handleFirestoreError(error, OperationType.WRITE, 'settings/state');
          } catch {
            // Diagnostics logged
          }
        }
      } finally {
        setActionBusy(false);
      }
    },
    [isOrganizerUnlocked, decryptedBallots]
  );

  const handleToggleReveal = useCallback(() => {
    const next = !revealed;
    void writeStateAndStandings(
      next,
      next ? 'Scores are now visible to everyone.' : 'Scores are now hidden from visitors.'
    );
  }, [revealed, writeStateAndStandings]);

  const handlePublishLatest = useCallback(() => {
    void writeStateAndStandings(true, 'Public standings updated with the latest scores.');
  }, [writeStateAndStandings]);

  const handleClearJudgeScores = useCallback(
    async (judgeId: JudgeId) => {
      if (!isOrganizerUnlocked || !organizerConfig) return;
      const judge = JUDGES.find((j) => j.id === judgeId);
      if (!judge) return;
      setActionBusy(true);
      setActionError(null);
      setActionMessage(null);
      try {
        const orgPubKey = await importOrganizerPublicKey(organizerConfig.publicKeySpki);
        const orgEnc = await encryptScoresForOrganizer({}, orgPubKey);
        const cleared: EncryptedBallotData = {
          judgeId: judge.id,
          judgeName: judge.name,
          judgeCipher: '',
          judgeIv: '',
          judgeSalt: '',
          organizerCipher: orgEnc.organizerCipher,
          organizerIv: orgEnc.organizerIv,
          organizerWrappedKey: orgEnc.organizerWrappedKey,
          submittedCount: 0,
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'scores', judgeId), cleared);
        setActionMessage(`Cleared saved scores for ${judge.name}.`);
      } catch (error) {
        setActionError('Could not clear scores.');
        try {
          handleFirestoreError(error, OperationType.WRITE, `scores/${judgeId}`);
        } catch {
          // Diagnostics logged
        }
      } finally {
        setActionBusy(false);
      }
    },
    [isOrganizerUnlocked, organizerConfig]
  );

  const handleOpenOrganizer = useCallback(() => {
    setOrganizerAuthError(null);
    setShowOrganizerModal(true);
    navigate('home');
  }, [navigate]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--hof-page)] text-[var(--hof-ink)]">
      <Header
        view={view}
        onNavigate={navigate}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        isOrganizerUnlocked={isOrganizerUnlocked}
        onOpenOrganizer={handleOpenOrganizer}
        onLockOrganizer={handleLockOrganizer}
      />

      <main className="w-full max-w-[1040px] mx-auto px-3 sm:px-4 py-5 pb-12 flex-1">
        {view === 'home' ? (
          <StandingsView
            loading={!settingsLoaded}
            offline={offline}
            quotaError={quotaError}
            revealed={revealed}
            isOrganizerUnlocked={isOrganizerUnlocked}
            showOrganizerModal={showOrganizerModal}
            onCloseOrganizerModal={() => {
              setShowOrganizerModal(false);
              setOrganizerAuthError(null);
            }}
            organizerConfigLoaded={organizerConfigLoaded}
            organizerConfig={organizerConfig}
            organizerAuthBusy={organizerAuthBusy}
            organizerAuthError={organizerAuthError}
            onSetupOrganizer={handleSetupOrganizer}
            onUnlockOrganizer={handleUnlockOrganizer}
            judgedCount={displayedJudgedCount}
            rows={displayedRows}
            hasUnpublishedChanges={hasUnpublishedChanges}
            actionBusy={actionBusy}
            actionMessage={actionMessage}
            actionError={actionError}
            decryptedBallots={decryptedBallots}
            onToggleReveal={handleToggleReveal}
            onPublishLatest={handlePublishLatest}
            onClearJudgeScores={handleClearJudgeScores}
          />
        ) : (
          <JudgesView
            organizerConfigLoaded={organizerConfigLoaded}
            organizerConfig={organizerConfig}
            session={judgeSession}
            onSessionChange={setJudgeSession}
            onOpenOrganizerSetup={handleOpenOrganizer}
          />
        )}
      </main>

      <footer className="max-w-[1040px] w-full mx-auto px-4 pb-6 text-center text-xs font-normal text-[var(--hof-mute)]">
        HOF–All Star · House of Floptropica · 1st Edition
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <TabulationApp />
    </ErrorBoundary>
  );
}
