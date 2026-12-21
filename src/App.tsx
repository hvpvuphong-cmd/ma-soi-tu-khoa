import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { EliminationRevealModal } from './components/EliminationRevealModal';
import { SoundToggleButton } from './components/SoundToggleButton';
import { gameReducer } from './core/gameReducer';
import { loadGameState, saveGameState } from './core/storage';
import type { GameConfig, Phase } from './core/types';
import {
  loadPermanentUsedPairs,
  mergeUniqueUsedPairs,
  recordPermanentUsedPair,
} from './core/usedPairsStorage';
import { DiscussScreen } from './pages/DiscussScreen';
import { DistributeScreen } from './pages/DistributeScreen';
import { OnlineRoomScreen } from './pages/OnlineRoomScreen';
import { ResultScreen } from './pages/ResultScreen';
import { SetupScreen } from './pages/SetupScreen';
import { VoteScreen } from './pages/VoteScreen';
import { onlineRoomController } from './services/onlineRoomClient';
import {
  countRemainingFallbackPairs,
  countUnusedCachedPairs,
  getPairServiceSnapshot,
  prefetchIfNeeded,
  selectWordPairInstant,
  subscribePairService,
  type PairSourceMode,
} from './services/pairService';
import { soundEngine } from './services/soundService';

const PROTECTED_PHASES: readonly Phase[] = [
  'DISTRIBUTING',
  'DISCUSSING',
  'VOTING',
];

export function App() {
  const [state, dispatch] = useReducer(gameReducer, undefined, () =>
    loadGameState(),
  );
  const [pairSourceMode, setPairSourceMode] = useState<PairSourceMode>(
    () => getPairServiceSnapshot().mode,
  );
  const [appMode, setAppMode] = useState<'LOCAL' | 'ONLINE'>(() =>
    onlineRoomController.getState().snapshot ? 'ONLINE' : 'LOCAL',
  );
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const hasHistoryGuardRef = useRef(false);

  // Điều phối Âm thanh tự động cho chế độ 1 máy chuyền tay:
  // - Công bố vai trò: 'reveal' (cao trào kịch tính nhất)
  // - Phòng Bình Chọn: 'voting' (nhạc trống trận kịch tính)
  // - Lúc đang chơi theo lượt & phát từ: 'silent' (KHÔNG phát nhạc nền lúc chơi)
  // - Màn hình chính & Kết quả: 'lobby'
  useEffect(() => {
    if (appMode !== 'LOCAL') return;
    if (state.recentElimination) {
      soundEngine.setScene('reveal');
      return;
    }
    if (state.phase === 'VOTING') {
      soundEngine.setScene('voting');
      return;
    }
    if (state.phase === 'DISCUSSING' || state.phase === 'DISTRIBUTING') {
      soundEngine.setScene('silent');
      return;
    }
    soundEngine.setScene('lobby');
  }, [appMode, state.phase, state.recentElimination]);

  useEffect(() => {
    saveGameState(state);
  }, [state]);

  // Khóa vĩnh viễn cặp từ trên thiết bị ngay khoảnh khắc ván chơi chạm trạng thái kết thúc (RESULT)
  useEffect(() => {
    if (state.phase === 'RESULT' && state.currentPair) {
      recordPermanentUsedPair(
        state.currentPair.wordA,
        state.currentPair.wordB,
      );
    }
  }, [state.phase, state.currentPair]);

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

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [
    state.phase,
    state.distributeIndex,
    state.roundNumber,
    state.turnCursor,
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
    if (state.currentPair) {
      recordPermanentUsedPair(
        state.currentPair.wordA,
        state.currentPair.wordB,
      );
    }
    dispatch({ type: 'RECORD_USED_PAIR' });
    const allExcluded = mergeUniqueUsedPairs(
      state.usedPairs,
      loadPermanentUsedPairs(),
    );
    void prefetchIfNeeded({
      cachedPairs: state.cachedPairs,
      usedPairs: allExcluded,
      theme: state.config.theme,
      difficulty: state.config.difficulty,
      onPairsFetched: (pairs) =>
        dispatch({ type: 'APPEND_CACHED_PAIRS', pairs }),
    });
  }, [
    state.currentPair,
    state.cachedPairs,
    state.usedPairs,
    state.config.theme,
    state.config.difficulty,
  ]);

  const allDeviceExcludedPairs = mergeUniqueUsedPairs(
    state.usedPairs,
    loadPermanentUsedPairs(),
  );

  const unusedAiPairsCount = countUnusedCachedPairs(
    state.cachedPairs,
    allDeviceExcludedPairs,
    state.config.theme,
    state.config.difficulty,
  );

  const fallbackStats = countRemainingFallbackPairs(allDeviceExcludedPairs);

  return (
    <div className="w-full overflow-x-hidden bg-slate-950 text-slate-50 antialiased">
      <main className="safe-mobile-shell mx-auto w-full max-w-md">
        {appMode === 'ONLINE' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-2xl border border-slate-800/90 bg-slate-900/75 px-3.5 py-1.5">
              <span className="text-sm font-extrabold tracking-tight text-slate-200">
                Ma Sói Online
              </span>
              <SoundToggleButton />
            </div>
            <OnlineRoomScreen
              onBackToLocalMode={() => {
                onlineRoomController.leaveRoom();
                setAppMode('LOCAL');
              }}
            />
          </div>
        ) : (
          <>
            {state.phase !== 'SETUP' && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-slate-800/90 bg-slate-900/75 px-3 py-1.5">
                <SoundToggleButton />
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
                  className="flex min-h-[48px] items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-extrabold text-rose-200 transition-colors hover:bg-rose-500/25 active:scale-[0.99]"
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
                onContinue={() => {
                  soundEngine.playSfx('tap');
                  dispatch({ type: 'ACKNOWLEDGE_ELIMINATION' });
                }}
              />
            ) : (
              <>
                {state.phase === 'SETUP' && (
                  <SetupScreen
                    config={state.config}
                    unusedAiPairsCount={unusedAiPairsCount}
                    remainingFallbackCount={fallbackStats.remaining}
                    totalFallbackCount={fallbackStats.total}
                    pairSourceMode={pairSourceMode}
                    onSetPlayerNames={handleSetPlayerNames}
                    onUpdateConfig={handleUpdateConfig}
                    onStartGame={() => {
                      soundEngine.playSfx('tap');
                      handleStartGame();
                    }}
                    onOpenOnlineMode={() => {
                      soundEngine.playSfx('tap');
                      setAppMode('ONLINE');
                    }}
                  />
                )}

                {state.phase === 'DISTRIBUTING' && (
                  <DistributeScreen
                    players={state.players}
                    distributeIndex={state.distributeIndex}
                    onMarkWordSeen={() => {
                      soundEngine.playSfx('reveal_card');
                      dispatch({ type: 'MARK_WORD_SEEN' });
                    }}
                    onNextDistribute={() => {
                      soundEngine.playSfx('tap');
                      dispatch({ type: 'NEXT_DISTRIBUTE' });
                    }}
                  />
                )}

                {state.phase === 'DISCUSSING' && (
                  <DiscussScreen
                    players={state.players}
                    roundNumber={state.roundNumber}
                    firstSpeakerId={state.firstSpeakerId}
                    onStartVoting={() => {
                      soundEngine.playSfx('tap');
                      dispatch({ type: 'START_VOTING' });
                    }}
                  />
                )}

                {state.phase === 'VOTING' && (
                  <VoteScreen
                    players={state.players}
                    roundNumber={state.roundNumber}
                    onEliminatePlayer={(playerId) => {
                      soundEngine.playSfx('role_boom');
                      dispatch({ type: 'ELIMINATE_PLAYER', playerId });
                    }}
                    onCancelVoting={() => {
                      soundEngine.playSfx('tap');
                      dispatch({ type: 'CANCEL_VOTING' });
                    }}
                  />
                )}

                {state.phase === 'RESULT' && state.winner && (
                  <ResultScreen
                    winner={state.winner}
                    winReason={state.winReason}
                    pair={state.currentPair}
                    players={state.players}
                    onRecordUsedAndPrefetch={() => {
                      soundEngine.playSfx('victory');
                      handleRecordUsedAndPrefetch();
                    }}
                    onPlayAgainSameNames={() =>
                      dispatch({ type: 'RESET_TO_SETUP' })
                    }
                  />
                )}
              </>
            )}
          </>
        )}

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
