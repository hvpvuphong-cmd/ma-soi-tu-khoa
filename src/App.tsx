import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { EliminationRevealModal } from './components/EliminationRevealModal';
import { gameReducer } from './core/gameReducer';
import { loadGameState, saveGameState } from './core/storage';
import type { GameConfig, Phase } from './core/types';
import { DiscussScreen } from './pages/DiscussScreen';
import { DistributeScreen } from './pages/DistributeScreen';
import { ResultScreen } from './pages/ResultScreen';
import { SetupScreen } from './pages/SetupScreen';
import { VoteScreen } from './pages/VoteScreen';
import { WhiteGuessScreen } from './pages/WhiteGuessScreen';
import {
  countUnusedCachedPairs,
  getPairServiceSnapshot,
  prefetchIfNeeded,
  selectWordPairInstant,
  subscribePairService,
  type PairSourceMode,
} from './services/pairService';

const PROTECTED_PHASES: readonly Phase[] = [
  'DISTRIBUTING',
  'DISCUSSING',
  'VOTING',
  'WHITE_GUESS',
];

export function App() {
  const [state, dispatch] = useReducer(gameReducer, undefined, () =>
    loadGameState(),
  );
  const [pairSourceMode, setPairSourceMode] = useState<PairSourceMode>(
    () => getPairServiceSnapshot().mode,
  );
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const hasHistoryGuardRef = useRef(false);

  // Đồng bộ trạng thái vào localStorage mỗi khi thay đổi
  useEffect(() => {
    saveGameState(state);
  }, [state]);

  // Lắng nghe trạng thái kho từ AI / ngoại tuyến
  useEffect(() => {
    const unsub = subscribePairService((snap) => {
      setPairSourceMode(snap.mode);
    });

    const handleOnline = () => {
      void prefetchIfNeeded({
        cachedPairs: state.cachedPairs,
        usedPairs: state.usedPairs,
        theme: state.config.theme,
        difficulty: state.config.difficulty,
        onPairsFetched: (pairs) =>
          dispatch({ type: 'APPEND_CACHED_PAIRS', pairs }),
      });
    };
    const handleOffline = () => {
      setPairSourceMode('offline_fallback');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      unsub();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [
    state.cachedPairs,
    state.usedPairs,
    state.config.theme,
    state.config.difficulty,
  ]);

  // Tự nạp nền từ khóa AI khi đang ở màn hình SETUP và kho còn < 2 cặp
  useEffect(() => {
    if (state.phase !== 'SETUP') return;
    void prefetchIfNeeded({
      cachedPairs: state.cachedPairs,
      usedPairs: state.usedPairs,
      theme: state.config.theme,
      difficulty: state.config.difficulty,
      onPairsFetched: (pairs) =>
        dispatch({ type: 'APPEND_CACHED_PAIRS', pairs }),
    });
  }, [
    state.phase,
    state.config.theme,
    state.config.difficulty,
    state.cachedPairs,
    state.usedPairs,
  ]);

  // Chặn vuốt / nhấn nút Back quay lại màn hình phát từ cũ (TC-03)
  useEffect(() => {
    const isProtected = PROTECTED_PHASES.includes(state.phase);
    const currentUrl = window.location.pathname + window.location.search;

    if (isProtected) {
      if (!hasHistoryGuardRef.current) {
        window.history.replaceState(
          { masoiGuard: 'base', phase: state.phase },
          '',
          currentUrl,
        );
        window.history.pushState(
          {
            masoiGuard: 'lock',
            phase: state.phase,
            distributeIndex: state.distributeIndex,
            roundNumber: state.roundNumber,
          },
          '',
          currentUrl,
        );
        hasHistoryGuardRef.current = true;
      } else {
        window.history.replaceState(
          {
            masoiGuard: 'lock',
            phase: state.phase,
            distributeIndex: state.distributeIndex,
            roundNumber: state.roundNumber,
          },
          '',
          currentUrl,
        );
      }
    } else {
      hasHistoryGuardRef.current = false;
      window.history.replaceState({ phase: state.phase }, '', currentUrl);
    }

    const handlePopState = () => {
      if (PROTECTED_PHASES.includes(state.phase)) {
        window.history.pushState(
          {
            masoiGuard: 'lock',
            phase: state.phase,
            distributeIndex: state.distributeIndex,
            roundNumber: state.roundNumber,
          },
          '',
          window.location.pathname + window.location.search,
        );
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [state.phase, state.distributeIndex, state.roundNumber]);

  // Cảnh báo beforeunload khi ván đang diễn ra
  useEffect(() => {
    if (!PROTECTED_PHASES.includes(state.phase)) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [state.phase]);

  // Cuộn lên đầu trang khi chuyển pha hoặc đổi lượt chuyền máy (tương thích mọi bản iOS Safari & Android)
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [
    state.phase,
    state.distributeIndex,
    state.roundNumber,
    state.recentElimination,
  ]);

  const handleSetPlayerNames = useCallback((names: string[]) => {
    dispatch({ type: 'SET_PLAYER_NAMES', names });
  }, []);

  const handleUpdateConfig = useCallback((patch: Partial<GameConfig>) => {
    dispatch({ type: 'UPDATE_CONFIG', patch });
  }, []);

  const handleStartGame = useCallback(() => {
    const { pair } = selectWordPairInstant({
      cachedPairs: state.cachedPairs,
      usedPairs: state.usedPairs,
      theme: state.config.theme,
      difficulty: state.config.difficulty,
    });
    dispatch({ type: 'START_GAME', pair });
  }, [
    state.cachedPairs,
    state.usedPairs,
    state.config.theme,
    state.config.difficulty,
  ]);

  const handleRecordUsedAndPrefetch = useCallback(() => {
    dispatch({ type: 'RECORD_USED_PAIR' });
    void prefetchIfNeeded({
      cachedPairs: state.cachedPairs,
      usedPairs: state.usedPairs,
      theme: state.config.theme,
      difficulty: state.config.difficulty,
      onPairsFetched: (pairs) =>
        dispatch({ type: 'APPEND_CACHED_PAIRS', pairs }),
    });
  }, [
    state.cachedPairs,
    state.usedPairs,
    state.config.theme,
    state.config.difficulty,
  ]);

  const unusedAiPairsCount = countUnusedCachedPairs(
    state.cachedPairs,
    state.usedPairs,
    state.config.theme,
    state.config.difficulty,
  );

  const pendingWhitePlayer =
    state.players.find((p) => p.id === state.pendingEliminatedId) ?? null;

  return (
    <div className="w-full overflow-x-hidden bg-slate-950 text-slate-50 antialiased">
      <main className="safe-mobile-shell mx-auto w-full max-w-md">
        {state.phase !== 'SETUP' && (
          <div className="mb-3 flex items-center justify-between rounded-2xl border border-slate-800/90 bg-slate-900/75 px-3.5 py-1.5">
            <span className="text-sm font-extrabold tracking-tight text-slate-200">
              Ma Sói Từ Khóa
            </span>
            <button
              type="button"
              data-testid="exit-to-setup-button"
              onClick={() => {
                if (state.phase === 'RESULT' && !state.recentElimination) {
                  dispatch({ type: 'RESET_TO_SETUP' });
                } else {
                  setShowExitConfirm(true);
                }
              }}
              className="flex min-h-[48px] items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 text-xs font-extrabold text-rose-200 transition-colors hover:bg-rose-500/25 active:scale-[0.99]"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
                aria-hidden="true"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" x2="9" y1="12" y2="12" />
              </svg>
              <span>Kết thúc & Thoát</span>
            </button>
          </div>
        )}

        {state.recentElimination ? (
          <EliminationRevealModal
            reveal={state.recentElimination}
            nextPhase={state.phase}
            nextRoundNumber={state.roundNumber}
            whiteGuessTrigger={state.whiteGuessTrigger}
            onContinue={() => dispatch({ type: 'ACKNOWLEDGE_ELIMINATION' })}
          />
        ) : (
          <>
            {state.phase === 'SETUP' && (
              <SetupScreen
                config={state.config}
                unusedAiPairsCount={unusedAiPairsCount}
                pairSourceMode={pairSourceMode}
                onSetPlayerNames={handleSetPlayerNames}
                onUpdateConfig={handleUpdateConfig}
                onStartGame={handleStartGame}
              />
            )}

            {state.phase === 'DISTRIBUTING' && (
              <DistributeScreen
                players={state.players}
                distributeIndex={state.distributeIndex}
                onMarkWordSeen={() => dispatch({ type: 'MARK_WORD_SEEN' })}
                onNextDistribute={() => dispatch({ type: 'NEXT_DISTRIBUTE' })}
              />
            )}

            {state.phase === 'DISCUSSING' && (
              <DiscussScreen
                players={state.players}
                roundNumber={state.roundNumber}
                firstSpeakerId={state.firstSpeakerId}
                onStartVoting={() => dispatch({ type: 'START_VOTING' })}
              />
            )}

            {state.phase === 'VOTING' && (
              <VoteScreen
                players={state.players}
                roundNumber={state.roundNumber}
                onEliminatePlayer={(playerId) =>
                  dispatch({ type: 'ELIMINATE_PLAYER', playerId })
                }
                onCancelVoting={() => dispatch({ type: 'CANCEL_VOTING' })}
              />
            )}

            {state.phase === 'WHITE_GUESS' && state.whiteGuessTrigger && (
              <WhiteGuessScreen
                whitePlayer={pendingWhitePlayer}
                trigger={state.whiteGuessTrigger}
                onResolveGuess={(isCorrect) =>
                  dispatch({ type: 'RESOLVE_WHITE_GUESS', isCorrect })
                }
              />
            )}

            {state.phase === 'RESULT' && state.winner && (
              <ResultScreen
                winner={state.winner}
                winReason={state.winReason}
                pair={state.currentPair}
                players={state.players}
                onRecordUsedAndPrefetch={handleRecordUsedAndPrefetch}
                onPlayAgainSameNames={() =>
                  dispatch({ type: 'RESET_TO_SETUP' })
                }
              />
            )}
          </>
        )}

        {/* Hộp thoại xác nhận kết thúc màn chơi và quay về giao diện chính */}
        {showExitConfirm && state.phase !== 'SETUP' && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="exit-game-dialog-title"
            data-testid="exit-confirm-dialog"
            className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-4 backdrop-blur-xs sm:items-center"
          >
            <div className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
              <div className="space-y-1.5 text-center">
                <span className="inline-block rounded-full border border-rose-400/40 bg-rose-500/15 px-3 py-1 text-xs font-bold text-rose-200">
                  Kết thúc màn chơi
                </span>
                <h2
                  id="exit-game-dialog-title"
                  className="text-xl font-extrabold text-slate-50"
                >
                  Quay về giao diện chính?
                </h2>
                <p className="text-xs leading-relaxed text-slate-300">
                  Ván chơi hiện tại sẽ kết thúc ngay lập tức. Danh sách tên
                  người chơi vẫn được giữ nguyên để bạn bắt đầu ván mới nhanh
                  chóng.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="cancel-exit-game"
                  onClick={() => setShowExitConfirm(false)}
                  className="min-h-[50px] rounded-xl border border-slate-700 bg-slate-800 px-4 text-sm font-bold text-slate-200"
                >
                  Chơi tiếp
                </button>
                <button
                  type="button"
                  data-testid="confirm-exit-game"
                  onClick={() => {
                    setShowExitConfirm(false);
                    dispatch({ type: 'RESET_TO_SETUP' });
                  }}
                  className="min-h-[50px] rounded-xl bg-rose-500 px-4 text-sm font-extrabold text-white hover:bg-rose-400"
                >
                  Thoát ván
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
