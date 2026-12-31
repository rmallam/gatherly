import React, { useState, useEffect, useRef, useId } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import confetti from 'canvas-confetti';
import {
    Sparkles,
    Volume2,
    VolumeX,
    Share2,
    Copy,
    Trophy,
    Play,
    Pause,
    Square,
    RotateCw,
    Plus,
    Trash2,
    Users,
    CheckCircle2,
    ShieldCheck,
    Link2,
} from 'lucide-react';
import API_URL from '../config/api';
import { getGroupInviteUrl, getPersonalInviteUrl } from '../utils/inviteThemes';
import './PartyGamesArena.css';

const DEFAULT_PRIZES = [
    { key: 'early_five', label: '⚡ Early Five' },
    { key: 'top_line', label: '⬆️ Top Line' },
    { key: 'middle_line', label: '➡️ Middle Line' },
    { key: 'bottom_line', label: '⬇️ Bottom Line' },
    { key: 'four_corners', label: '📐 Four Corners' },
    { key: 'full_house', label: '👑 Full House' },
];

const WHEEL_COLORS = [
    '#ec4899',
    '#8b5cf6',
    '#f59e0b',
    '#10b981',
    '#06b6d4',
    '#f97316',
    '#6366f1',
    '#14b8a6',
];

function fireGameConfetti() {
    try {
        if (
            typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ) {
            return;
        }
        confetti({ particleCount: 75, spread: 70, origin: { y: 0.65 } });
    } catch {
        // Ignore in headless environments
    }
}

const NativeTTS = registerPlugin('NativeTTS');

function copyTextWithFallback(text) {
    if (!text) return false;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
    }
    if (typeof document !== 'undefined') {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            ta.style.pointerEvents = 'none';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            return true;
        } catch {
            return Boolean(navigator?.clipboard?.writeText);
        }
    }
    return false;
}

function playFallbackChime() {
    try {
        const AudioCtx =
            typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(660, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
        gain.gain.setValueAtTime(0.14, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.26);
        setTimeout(() => ctx.close?.().catch?.(() => {}), 350);
    } catch {
        // Ignore audio context restrictions
    }
}

function speakAnnouncement(text, enabled) {
    if (!enabled || !text) return;
    const cleanText = String(text).trim();
    if (!cleanText) return;

    // 1. Native Android/iOS Capacitor TTS bridge (works reliably in Android WebView & over Bluetooth!)
    if (Capacitor.isNativePlatform()) {
        NativeTTS.speak({ text: cleanText, rate: 0.96, pitch: 1.04 }).catch(() => {
            playFallbackChime();
        });
        return;
    }

    // 2. Standard Web Speech API (Chrome, Safari, Edge, Firefox)
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
            window.speechSynthesis.cancel();
            window.speechSynthesis.resume?.();
            const utter = new SpeechSynthesisUtterance(cleanText);
            utter.rate = 0.96;
            utter.pitch = 1.04;
            window.speechSynthesis.speak(utter);
            return;
        } catch {
            // Fall through to chime
        }
    }

    // 3. Fallback pleasant chime if embedded browser lacks speech synthesis
    playFallbackChime();
}

function getTambolaPrizeProgress(ticket, marked = [], calledNumbers = [], prizeKey) {
    if (!Array.isArray(ticket) || ticket.length !== 3) {
        return { markedCount: 0, requiredCount: 5, isReady: false };
    }
    const calledSet = new Set((calledNumbers || []).map((n) => Number(n)));
    const markedSet = new Set((marked || []).map((n) => Number(n)));
    const isValidMark = (n) => calledSet.has(n) && markedSet.has(n);
    const rowNums = (r) => (ticket[r] || []).filter((n) => Number.isInteger(n));
    const allNums = [...rowNums(0), ...rowNums(1), ...rowNums(2)];

    if (prizeKey === 'early_five') {
        const hits = allNums.filter(isValidMark).length;
        return {
            markedCount: Math.min(5, hits),
            requiredCount: 5,
            isReady: hits >= 5,
        };
    }

    let targets = [];
    if (prizeKey === 'top_line') targets = rowNums(0);
    else if (prizeKey === 'middle_line') targets = rowNums(1);
    else if (prizeKey === 'bottom_line') targets = rowNums(2);
    else if (prizeKey === 'four_corners') {
        const top = rowNums(0);
        const bottom = rowNums(2);
        targets = [top[0], top[top.length - 1], bottom[0], bottom[bottom.length - 1]].filter((n) =>
            Number.isInteger(n)
        );
    } else if (prizeKey === 'full_house') {
        targets = allNums;
    }

    const markedCount = targets.filter(isValidMark).length;
    const requiredCount = targets.length;
    return {
        markedCount,
        requiredCount,
        isReady: requiredCount > 0 && markedCount >= requiredCount,
    };
}

/**
 * Live Interactive Party Games Hub & Zero-Login Guest Arena
 * - mode="host": Host game launcher & live caller controller (Tambola, Trivia, Lucky Wheel)
 * - mode="guest": Zero-login guest ticket/controller embedded directly on PublicInvitation
 */
const PartyGamesArena = ({
    event,
    mode = 'guest',
    isTabVisible = true,
    embeddedInTab = false,
    guest = null,
    guestToken = null,
    theme = null,
    onRequireRsvp = null,
    onGuestIdentified = null,
    onLiveGameChange = null,
}) => {
    const uid = useId();
    const isHost = mode === 'host';

    const [games, setGames] = useState([]);
    const [activeGameId, setActiveGameId] = useState(null);
    const [catalog, setCatalog] = useState({ triviaPacks: [], tambolaPrizes: DEFAULT_PRIZES });
    const [loading, setLoading] = useState(true);
    const [busyAction, setBusyAction] = useState(false);
    const [bannerMsg, setBannerMsg] = useState('');
    const [errorMsg, setErrorMsg] = useState('');
    const [ticketHint, setTicketHint] = useState('');
    const [rejectedCellNum, setRejectedCellNum] = useState(null);
    const [claimCooldownSec, setClaimCooldownSec] = useState(0);
    const [copiedLink, setCopiedLink] = useState(false);
    const [copiedGuestLinkId, setCopiedGuestLinkId] = useState(null);
    const [quickJoinName, setQuickJoinName] = useState('');

    // Host launcher state
    const [launcherTab, setLauncherTab] = useState('tambola'); // 'tambola' | 'trivia' | 'wheel'
    const [selectedPrizes, setSelectedPrizes] = useState(DEFAULT_PRIZES.map((p) => p.key));
    const [selectedPackId, setSelectedPackId] = useState('emoji_decoder_party');
    const [triviaTeamMode, setTriviaTeamMode] = useState('kids_vs_parents'); // 'solo' | 'kids_vs_parents'
    const [triviaQuestions, setTriviaQuestions] = useState([]);
    const [aiTopic, setAiTopic] = useState('');
    const [aiDrafting, setAiDrafting] = useState(false);

    // 30-second $0 Birthday Star Quick-Fill Quiz Personalizer state
    const defaultStarName = (() => {
        const rawTitle = String(event?.title || '').trim();
        if (!rawTitle) return '';
        const firstWord = rawTitle.split(/\s+/)[0].replace(/['’]s$/i, '').replace(/[^a-zA-Z]/g, '');
        return firstWord.length >= 2 && !/^(party|birthday|event|celebration)$/i.test(firstWord)
            ? firstWord
            : '';
    })();
    const [starProfile, setStarProfile] = useState({
        name: defaultStarName,
        age: '10',
        sport: 'Soccer',
        food: 'Pizza',
        hero: 'Lionel Messi',
        superpower: 'Super Speed',
    });
    const [wheelMode, setWheelMode] = useState('guests'); // 'guests' | 'dares'
    const [removeWinnerOnSpin, setRemoveWinnerOnSpin] = useState(true);
    const [customWheelText, setCustomWheelText] = useState('');

    // Host live caller helpers
    const [voiceEnabled, setVoiceEnabled] = useState(isHost);
    const [autoCall, setAutoCall] = useState(false);

    // Track last announced numbers/spins/claims so SSE updates trigger voice/confetti exactly once
    const hydratedGameIdRef = useRef(null);
    const lastSpokenNumberRef = useRef(null);
    const lastClaimKeyRef = useRef(null);
    const lastSpinIdRef = useRef(null);
    const sseConnectedRef = useRef(false);
    const [wheelRotation, setWheelRotation] = useState(0);
    const [isWheelSpinning, setIsWheelSpinning] = useState(false);

    const accentColor = theme?.accent || '#818cf8';
    const buttonBg = theme?.buttonBg || 'linear-gradient(135deg, #6366f1, #8b5cf6)';
    const buttonText = theme?.buttonText || '#ffffff';
    const borderColor = theme?.cardBorder || 'rgba(255, 255, 255, 0.14)';
    const primaryText = theme?.textPrimary || '#f8fafc';
    const secondaryText = theme?.textSecondary || '#94a3b8';

    const liveGame = games.find((g) => g.status === 'live' || g.status === 'lobby') || null;
    const pausedGames = games.filter((g) => g.status === 'paused');

    const activeGame = isHost
        ? liveGame
        : games.find((g) => g.id === activeGameId && g.status !== 'finished') ||
          liveGame ||
          pausedGames[0] ||
          games.find(
              (g) =>
                  g.status === 'finished' &&
                  g.updatedAt &&
                  Date.now() - new Date(g.updatedAt).getTime() < 20 * 60 * 1000
          ) ||
          null;

    const getRequestHeaders = (json = false) => {
        const headers = json ? { 'Content-Type': 'application/json' } : {};
        if (isHost) {
            const jwt = typeof window !== 'undefined' ? window.localStorage?.getItem?.('token') : null;
            if (jwt) headers.Authorization = `Bearer ${jwt}`;
        } else if (guestToken) {
            headers['x-guest-token'] = guestToken;
        }
        return headers;
    };

    const fetchGamesSnapshot = async (overrideGuestId = null, overrideToken = null) => {
        if (!event?.id) return;
        try {
            const gId = overrideGuestId || guest?.id || null;
            const gTok = overrideToken || guestToken || null;
            const qs = !isHost && gId ? `?guestId=${encodeURIComponent(gId)}` : '';
            const headers = getRequestHeaders(false);
            if (!isHost && gTok) {
                headers['x-guest-token'] = gTok;
            }
            const res = await fetch(
                `${API_URL}/public/events/${encodeURIComponent(event.id)}/games${qs}`,
                {
                    credentials: 'include',
                    headers,
                }
            );
            if (!res.ok) return;
            const data = await res.json();
            if (Array.isArray(data.games)) {
                setGames(data.games);
                setActiveGameId(data.activeGameId || null);
            }
        } catch {
            // Ignore transient mobile network blips
        } finally {
            setLoading(false);
        }
    };

    // Load built-in free catalog for Host launcher
    useEffect(() => {
        if (!isHost) return;
        let cancelled = false;
        (async () => {
            try {
                const res = await fetch(`${API_URL}/games/catalog`);
                if (!res.ok || cancelled) return;
                const data = await res.json();
                setCatalog({
                    tambolaPrizes: data.tambolaPrizes || DEFAULT_PRIZES,
                    triviaPacks: data.triviaPacks || [],
                    wheelDares: data.wheelDares || [],
                });
                if (data.triviaPacks?.length > 0) {
                    setSelectedPackId(data.triviaPacks[0].id);
                    setTriviaQuestions(data.triviaPacks[0].questions || []);
                }
            } catch {
                // Ignore catalog fetch error
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isHost]);

    // Initial load + Real-Time SSE stream subscription (merges SSE state directly to avoid N^2 Wi-Fi GET storms!)
    useEffect(() => {
        if (!event?.id) return;
        fetchGamesSnapshot();

        let es = null;
        if (typeof EventSource !== 'undefined') {
            try {
                es = new EventSource(
                    `${API_URL}/public/events/${encodeURIComponent(event.id)}/games/stream`
                );
                es.onopen = () => {
                    sseConnectedRef.current = true;
                };
                es.onerror = () => {
                    sseConnectedRef.current = false;
                };
                es.addEventListener('games_update', (ev) => {
                    try {
                        const incoming = JSON.parse(ev.data);
                        if (!Array.isArray(incoming?.games)) {
                            fetchGamesSnapshot();
                            return;
                        }
                        let needsPersonalHydration = false;
                        setGames((prevGames) =>
                            incoming.games.map((incGame) => {
                                const prev = prevGames.find((p) => p.id === incGame.id);
                                if (!prev) {
                                    if (isHost || (guest?.id && guestToken)) {
                                        needsPersonalHydration = true;
                                    }
                                    return incGame;
                                }
                                // Preserve Host correctIndex on Trivia questions
                                let mergedState = incGame.state;
                                if (
                                    isHost &&
                                    incGame.gameType === 'trivia' &&
                                    Array.isArray(prev.state?.questions) &&
                                    Array.isArray(incGame.state?.questions)
                                ) {
                                    mergedState = {
                                        ...incGame.state,
                                        questions: incGame.state.questions.map((q, idx) => ({
                                            ...q,
                                            correctIndex:
                                                q.correctIndex ??
                                                prev.state.questions[idx]?.correctIndex,
                                        })),
                                    };
                                }
                                // If Trivia transitioned to revealed, refresh once so guest's personal tallied score hydrates
                                if (
                                    !isHost &&
                                    incGame.gameType === 'trivia' &&
                                    prev.state?.questionStatus !== 'revealed' &&
                                    incGame.state?.questionStatus === 'revealed' &&
                                    prev.myPlayer
                                ) {
                                    needsPersonalHydration = true;
                                }
                    // preserve Host correctIndex + Guest myPlayer across SSE broadcasts
                                return {
                                    ...incGame,
                                    state: mergedState,
                                    ...(prev.myPlayer
                                        ? {
                                              myPlayer: {
                                                  ...prev.myPlayer,
                                                  ...(incGame.myPlayer || {}),
                                              },
                                          }
                                        : {}),
                                };
                            })
                        );
                        setActiveGameId(incoming.activeGameId || null);
                        if (needsPersonalHydration) {
                            fetchGamesSnapshot();
                        }
                    } catch {
                        fetchGamesSnapshot();
                    }
                });
            } catch {
                es = null;
            }
        }

        // Gentle fallback poll only when SSE isn't active and tab is visible
        const pollTimer = setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                return;
            }
            if (!sseConnectedRef.current) {
                fetchGamesSnapshot();
            }
        }, 15000);

        return () => {
            sseConnectedRef.current = false;
            clearInterval(pollTimer);
            if (es) es.close();
        };
    }, [event?.id, guest?.id, guestToken]);

    // Keep Host screen awake while calling a live game
    useEffect(() => {
        if (!isHost || activeGame?.status !== 'live') return;
        let wakeLockSentinel = null;
        if (typeof navigator !== 'undefined' && navigator.wakeLock?.request) {
            navigator.wakeLock
                .request('screen')
                .then((s) => {
                    wakeLockSentinel = s;
                })
                .catch(() => {});
        }
        return () => {
            wakeLockSentinel?.release?.().catch?.(() => {});
        };
    }, [isHost, activeGame?.id, activeGame?.status]);

    // React to live Tambola calls, Prize Claims, and Wheel Spins (including #1 draw & #1 prize win!)
    useEffect(() => {
        if (!activeGame) return;

        // Record baseline snapshot on initial mount of this game ID so tab switches don't replay old events,
        // while still announcing the very 1st number & 1st prize win drawn during a live session!
        const isFirstHydrationForGame = hydratedGameIdRef.current !== activeGame.id;
        if (isFirstHydrationForGame) {
            hydratedGameIdRef.current = activeGame.id;
            lastSpokenNumberRef.current = activeGame.state?.lastNumber
                ? `${activeGame.id}:${activeGame.state.lastNumber}`
                : `${activeGame.id}:init`;
            lastClaimKeyRef.current = activeGame.state?.lastClaimEvent?.claimedAt || 'init';
            lastSpinIdRef.current = activeGame.state?.lastSpin?.spinId || 'init';
            return;
        }

        if (activeGame.gameType === 'tambola') {
            const lastNum = activeGame.state?.lastNumber;
            const callout = activeGame.state?.lastCallout;
            if (lastNum && lastSpokenNumberRef.current !== `${activeGame.id}:${lastNum}`) {
                lastSpokenNumberRef.current = `${activeGame.id}:${lastNum}`;
                if (isHost && voiceEnabled) {
                    speakAnnouncement(`${callout || `Number ${lastNum}`}`, true);
                }
            }

            const claimEv = activeGame.state?.lastClaimEvent;
            if (claimEv?.claimedAt && lastClaimKeyRef.current !== claimEv.claimedAt) {
                lastClaimKeyRef.current = claimEv.claimedAt;
                setAutoCall(false);
                fireGameConfetti();
                setBannerMsg(`🏆 ${claimEv.winnerName} won ${claimEv.prizeLabel} — Game Paused!`);
                if (isHost && voiceEnabled) {
                    const numsSpoken = Array.isArray(claimEv.verifiedNumbers)
                        ? `Verified numbers: ${claimEv.verifiedNumbers.join(', ')}.`
                        : '';
                    speakAnnouncement(
                        `Hold the game! ${claimEv.winnerName} has claimed ${claimEv.prizeLabel.replace(/[^\w\s]/g, '')}! ${numsSpoken} Game paused!`,
                        true
                    );
                }
            }
        }

        if (activeGame.gameType === 'wheel') {
            const spin = activeGame.state?.lastSpin;
            const segments = activeGame.state?.segments || [];
            if (spin?.spinId && lastSpinIdRef.current !== spin.spinId && segments.length > 0) {
                lastSpinIdRef.current = spin.spinId;
                setIsWheelSpinning(true);
                const sliceAngle = 360 / segments.length;
                const targetAngle = 360 - (spin.winnerIndex * sliceAngle + sliceAngle / 2);
                setWheelRotation((prev) => {
                    const nextBase = prev + 1440; // 4 full dramatic spins
                    const mod = nextBase % 360;
                    return nextBase + ((targetAngle - mod + 360) % 360);
                });
                setTimeout(() => {
                    setIsWheelSpinning(false);
                    fireGameConfetti();
                    if (isHost && voiceEnabled) {
                        speakAnnouncement(
                            `Winner: ${spin.winnerLabel.replace(/[^\w\s!?.,'-]/g, '')}`,
                            true
                        );
                    }
                }, 3000);
            }
        }
    }, [
        activeGame?.id,
        activeGame?.updatedAt,
        activeGame?.state?.lastNumber,
        activeGame?.state?.lastClaimEvent?.claimedAt,
        activeGame?.state?.lastSpin?.spinId,
    ]);

    // Optional hands-free 8s Tambola Auto-Caller for Host (resets timer on manual draws & stops at 90!)
    const calledCount = activeGame?.state?.calledNumbers?.length || 0;
    useEffect(() => {
        if (
            !isHost ||
            !autoCall ||
            busyAction ||
            !activeGame ||
            activeGame.gameType !== 'tambola' ||
            activeGame.status !== 'live' ||
            activeGame.state?.isPaused ||
            calledCount >= 90
        ) {
            if (autoCall && calledCount >= 90) {
                setAutoCall(false);
            }
            return;
        }
        const timer = setTimeout(() => {
            handleHostAction('draw_number');
        }, 8000);
        return () => clearTimeout(timer);
    }, [isHost, autoCall, busyAction, activeGame?.id, activeGame?.status, activeGame?.state?.isPaused, calledCount]);

    const handleHostAction = async (action, targetGameId = activeGame?.id, extraBody = {}) => {
        if (!targetGameId) return;
        setBusyAction(true);
        setErrorMsg('');
        try {
            if (
                action === 'finish' ||
                action === 'delete' ||
                action === 'shelve_game' ||
                action === 'pause_game'
            ) {
                setAutoCall(false);
            }
            const res = await fetch(
                `${API_URL}/events/${encodeURIComponent(event.id)}/games/${encodeURIComponent(targetGameId)}/action`,
                {
                    method: 'POST',
                    headers: getRequestHeaders(true),
                    body: JSON.stringify({ action, ...extraBody }),
                }
            );
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Action failed');
            // Speak immediately from tap response on draw_number so mobile audio policies never mute it!
            if (
                action === 'draw_number' &&
                data.game?.state?.lastNumber &&
                isHost &&
                voiceEnabled
            ) {
                const numKey = `${data.game.id}:${data.game.state.lastNumber}`;
                if (lastSpokenNumberRef.current !== numKey) {
                    lastSpokenNumberRef.current = numKey;
                    speakAnnouncement(
                        data.game.state.lastCallout || `Number ${data.game.state.lastNumber}`,
                        true
                    );
                }
            }
            if (
                action === 'next_question' &&
                data.game?.status === 'finished' &&
                data.game?.state?.teamMode === 'kids_vs_parents'
            ) {
                fireGameConfetti();
                const st = data.game.state.teamStandings;
                const winText =
                    st?.leader === 'kids'
                        ? 'Quiz complete! Team Kids win the Kids versus Parents Showdown!'
                        : st?.leader === 'parents'
                          ? 'Quiz complete! Team Parents win the Kids versus Parents Showdown!'
                          : 'Quiz complete! It is an epic tie between Team Kids and Team Parents!';
                setBannerMsg(`🏆 ${winText}`);
                if (isHost && voiceEnabled) {
                    speakAnnouncement(winText, true);
                }
            }
            if (action === 'shelve_game' && data.game) {
                setBannerMsg(
                    `⏸️ Paused & saved ${data.game.title}! All tickets and scores are intact — switch to another game or tap Resume anytime.`
                );
            } else if (action === 'resume_game' && data.game) {
                setLauncherTab(data.game.gameType);
                setBannerMsg(
                    `▶️ Resumed ${data.game.title}! All tickets & scores are right where you left off.`
                );
            }
            await fetchGamesSnapshot();
        } catch (err) {
            setErrorMsg(err.message);
        } finally {
            setBusyAction(false);
        }
    };

    // Auto-clear transient status/error banners and ticket hints so old errors never clutter the game screen
    useEffect(() => {
        if (!bannerMsg) return undefined;
        const t = setTimeout(() => setBannerMsg(''), 4800);
        return () => clearTimeout(t);
    }, [bannerMsg]);

    useEffect(() => {
        if (!errorMsg) return undefined;
        const t = setTimeout(() => setErrorMsg(''), 4800);
        return () => clearTimeout(t);
    }, [errorMsg]);

    useEffect(() => {
        if (!ticketHint) return undefined;
        const t = setTimeout(() => setTicketHint(''), 2600);
        return () => clearTimeout(t);
    }, [ticketHint]);

    useEffect(() => {
        if (rejectedCellNum === null) return undefined;
        const t = setTimeout(() => setRejectedCellNum(null), 650);
        return () => clearTimeout(t);
    }, [rejectedCellNum]);

    useEffect(() => {
        if (claimCooldownSec <= 0) return undefined;
        const hasTimer = claimCooldownSec > 0;
        if (!hasTimer) return undefined;
        const t = setInterval(() => {
            setClaimCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => clearInterval(t);
    }, [claimCooldownSec > 0]);

    // Notify parent invitation tabs whenever a game goes live or pauses so the Games tab badge stays live
    useEffect(() => {
        if (typeof onLiveGameChange !== 'function') return;
        onLiveGameChange({
            hasLiveGame: Boolean(liveGame),
            hasPausedGame: pausedGames.length > 0,
            activeTitle: liveGame?.title || pausedGames[0]?.title || null,
            playerCount: liveGame?.playerCount || 0,
            status: liveGame?.status || (pausedGames.length > 0 ? 'paused' : null),
        });
    }, [
        onLiveGameChange,
        liveGame?.id,
        liveGame?.status,
        liveGame?.title,
        liveGame?.playerCount,
        pausedGames.length,
    ]);

    // Auto-pause auto-caller (and pause live Tambola) if Host navigates away from the Games tab in EventDetailsTabs
    useEffect(() => {
        if (!isHost || isTabVisible) return;
        setAutoCall(false);
        if (liveGame?.gameType === 'tambola' && !liveGame?.state?.isPaused) {
            handleHostAction('pause_game', liveGame.id, {
                reason: 'Paused while host switched tabs — ready to resume!',
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isHost, isTabVisible]);

    // Keep pre-party public invitations completely clean when no game has been started yet,
    // while keeping recently finished games visible for 20 minutes so guests see the Winner Podium!
    const recentlyFinished =
        activeGame?.status === 'finished' &&
        activeGame?.updatedAt &&
        Date.now() - new Date(activeGame.updatedAt).getTime() < 20 * 60 * 1000;
    const hasVisibleGuestGame = Boolean(
        activeGame &&
            (activeGame.status === 'live' ||
                activeGame.status === 'lobby' ||
                activeGame.status === 'paused' ||
                recentlyFinished ||
                activeGame.myPlayer)
    );
    const urlWantsGames =
        typeof window !== 'undefined' && window.location?.hash === '#games';

    if (!isHost && !hasVisibleGuestGame && !urlWantsGames && !embeddedInTab) {
        return null;
    }

    const handleBuildBirthdayStarQuestions = () => {
        const star = (starProfile.name || 'the Birthday Star').trim();
        const ageNum = parseInt(starProfile.age || '10', 10) || 10;
        const sport = (starProfile.sport || 'Soccer').trim();
        const food = (starProfile.food || 'Pizza').trim();
        const hero = (starProfile.hero || 'Lionel Messi').trim();
        const power = (starProfile.superpower || 'Super Speed').trim();

        const makeOptions = (correctVal, decoys, targetSlot) => {
            const cleanDecoys = decoys
                .filter((d) => d.toLowerCase() !== correctVal.toLowerCase())
                .slice(0, 3);
            while (cleanDecoys.length < 3) {
                cleanDecoys.push(`Surprise Choice ${cleanDecoys.length + 1}`);
            }
            const opts = [...cleanDecoys];
            const slot = targetSlot % 4;
            opts.splice(slot, 0, correctVal);
            return { options: opts, correctIndex: slot };
        };

        const q1 = makeOptions(food, ['Biryani', 'Tacos', 'Burgers & Fries', 'Pasta'], 1);
        const q2 = makeOptions(sport, ['Cricket', 'Basketball', 'Swimming', 'Tennis'], 2);
        const q3 = makeOptions(hero, ['Spider-Man', 'Iron Man', 'Cristiano Ronaldo', 'Mario'], 0);
        const q4 = makeOptions(power, ['Invisibility', 'Flying', 'Time Travel', 'Teleportation'], 3);
        const q5 = makeOptions(
            `${ageNum} years old!`,
            [`${Math.max(1, ageNum - 1)} years old`, `${ageNum + 1} years old`, `${ageNum + 2} years old`],
            2
        );
        const q6 = makeOptions(
            'Playing games & celebrating with everyone here!',
            ['Doing extra homework', 'Waking up at 5 AM', 'Cleaning the garage'],
            1
        );

        const built = [
            { question: `🍕 What is ${star}'s absolute favorite food or party treat?`, ...q1 },
            { question: `⚽ Which sport or hobby could ${star} enjoy all day long?`, ...q2 },
            { question: `🌟 Who is ${star}'s favorite hero, player, or character?`, ...q3 },
            { question: `⚡ If ${star} could pick ONE superpower right now, what would it be?`, ...q4 },
            { question: `🎂 What big birthday milestone is ${star} celebrating?`, ...q5 },
            { question: `🎉 What is ${star} most excited about today?`, ...q6 },
        ];

        setSelectedPackId('birthday_star_template');
        setTriviaQuestions(built);
        setBannerMsg(`🎂 Personalized 6 questions all about ${star}! Review below or launch right away ($0).`);
    };

    const handleSelectTriviaPack = (packId) => {
        setSelectedPackId(packId);
        const found = catalog.triviaPacks.find((p) => p.id === packId);
        if (found) {
            setTriviaQuestions(found.questions.map((q) => ({ ...q, options: [...q.options] })));
        }
    };

    const handleAiDraftTrivia = async () => {
        setAiDrafting(true);
        setErrorMsg('');
        setBannerMsg('');
        try {
            const res = await fetch(
                `${API_URL}/events/${encodeURIComponent(event.id)}/games/ai-trivia`,
                {
                    method: 'POST',
                    headers: getRequestHeaders(true),
                    body: JSON.stringify({
                        topic: aiTopic.trim() || event.title,
                        count: 6,
                    }),
                }
            );
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not draft quiz questions');
            setSelectedPackId('custom');
            setTriviaQuestions(data.questions || []);
            setBannerMsg(
                `✨ Drafted ${data.questions?.length || 6} custom trivia questions! (${data.aiTriviaCredits?.remaining ?? 0} free AI drafts left)`
            );
        } catch (err) {
            setErrorMsg(err.message);
        } finally {
            setAiDrafting(false);
        }
    };

    const handleSwitchLauncherTab = (nextTab) => {
        setLauncherTab(nextTab);
        if (isHost && liveGame && liveGame.gameType !== nextTab) {
            setAutoCall(false);
            if (liveGame.gameType === 'tambola' && !liveGame.state?.isPaused) {
                handleHostAction('pause_game', liveGame.id, {
                    reason: 'Paused while host checks another game — ready to resume!',
                });
            }
        }
    };

    const handleLaunchGame = async (gameType) => {
        const existingSameType = games.find(
            (g) =>
                g.gameType === gameType &&
                (g.status === 'paused' || g.status === 'live' || g.status === 'lobby')
        );
        if (existingSameType && typeof window !== 'undefined') {
            const ok = window.confirm(
                `You already have an unfinished "${existingSameType.title}" round in progress.\n\nStart a brand-new round and close the unfinished one? (Tap Cancel to keep or resume your unfinished game instead.)`
            );
            if (!ok) return;
        }

        const previousDifferentLive =
            liveGame && liveGame.gameType !== gameType ? liveGame : null;

        setBusyAction(true);
        setErrorMsg('');
        setBannerMsg('');
        setAutoCall(false);
        try {
            let config = {
                ...(existingSameType ? { replacePausedOfSameType: true } : {}),
            };
            if (gameType === 'tambola') {
                config = { ...config, enabledPrizes: selectedPrizes };
            } else if (gameType === 'trivia') {
                config = {
                    ...config,
                    packId: selectedPackId,
                    teamMode: triviaTeamMode,
                    questions: triviaQuestions,
                };
            } else if (gameType === 'wheel') {
                const customLines = customWheelText
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean);
                config = {
                    ...config,
                    wheelMode,
                    removeWinnerOnSpin,
                    ...(customLines.length >= 2 ? { segments: customLines } : {}),
                };
            }

            const res = await fetch(`${API_URL}/events/${encodeURIComponent(event.id)}/games`, {
                method: 'POST',
                headers: getRequestHeaders(true),
                body: JSON.stringify({ gameType, config }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not launch game');
            await fetchGamesSnapshot();
            setBannerMsg(
                previousDifferentLive
                    ? `⏸️ Paused & saved "${previousDifferentLive.title}" — "${data.game?.title || 'New game'}" is now LIVE! You can resume ${previousDifferentLive.title} anytime.`
                    : '🎲 Game is LIVE! Guests can play right now from your invite link.'
            );
        } catch (err) {
            setErrorMsg(err.message);
        } finally {
            setBusyAction(false);
        }
    };

    const ensureGuestReady = () => {
        const guestStatus =
            guest?.rsvp_status ||
            (guest?.rsvp === true ? 'going' : guest?.rsvp === false ? 'declined' : null);
        if (!guest?.id || !guestToken || guestStatus === 'declined') {
            setErrorMsg(
                'Tap "Going" and enter your name above first (takes 5 seconds!) so we can deal your personal game ticket.'
            );
            onRequireRsvp?.();
            return false;
        }
        return true;
    };

    const handleGuestJoin = async (explicitGuest = null, explicitToken = null) => {
        const gObj = explicitGuest || guest;
        const gTok = explicitToken || guestToken;
        if (!activeGame) return;
        if (!explicitGuest && !ensureGuestReady()) return;
        setBusyAction(true);
        setErrorMsg('');
        setBannerMsg('');
        try {
            const headers = getRequestHeaders(true);
            if (gTok) headers['x-guest-token'] = gTok;
            const res = await fetch(
                `${API_URL}/public/events/${encodeURIComponent(event.id)}/games/${encodeURIComponent(activeGame.id)}/join`,
                {
                    method: 'POST',
                    credentials: 'include',
                    headers,
                    body: JSON.stringify({ guestId: gObj.id, guestToken: gTok }),
                }
            );
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not join game');
            await fetchGamesSnapshot(gObj.id, gTok);
            setBannerMsg("🎟️ You're in! Your ticket is saved to this phone.");
        } catch (err) {
            setErrorMsg(err.message);
        } finally {
            setBusyAction(false);
        }
    };

    const handleQuickIdentifyAndJoin = async (e) => {
        e.preventDefault();
        const trimmed = quickJoinName.trim();
        if (!trimmed) {
            setErrorMsg('Please enter your name to play.');
            return;
        }
        setBusyAction(true);
        setErrorMsg('');
        setBannerMsg('');
        try {
            const rsvpRes = await fetch(
                `${API_URL}/public/events/${encodeURIComponent(event.id)}/rsvp`,
                {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        name: trimmed,
                        response: 'going',
                    }),
                }
            );
            const rsvpData = await rsvpRes.json();
            if (!rsvpRes.ok) {
                throw new Error(rsvpData.error || 'Could not confirm your name');
            }
            const identifiedGuest = rsvpData.guest;
            const identifiedToken = rsvpData.guestToken;
            onGuestIdentified?.(identifiedGuest, identifiedToken);

            if (activeGame && activeGame.gameType === 'tambola') {
                await handleGuestJoin(identifiedGuest, identifiedToken);
            } else {
                await fetchGamesSnapshot(identifiedGuest.id, identifiedToken);
                setBannerMsg(
                    rsvpData.reusedExistingGuest
                        ? `👋 Welcome back, ${identifiedGuest.name}! Reconnected to your profile.`
                        : `🎉 You're in, ${identifiedGuest.name}!`
                );
            }
        } catch (err) {
            setErrorMsg(err.message);
        } finally {
            setBusyAction(false);
        }
    };

    const handleGuestToggleMark = async (num) => {
        if (!activeGame || !guest?.id || !guestToken) return;
        const alreadyMarked = (activeGame.myPlayer?.marked || []).includes(num);
        const calledSet = new Set(
            (activeGame.state?.calledNumbers || []).map((n) => Number(n))
        );
        if (!alreadyMarked && !calledSet.has(Number(num))) {
            setRejectedCellNum(num);
            setTicketHint(`👀 ${num} hasn't been called yet! Listen for the caller.`);
            return;
        }
        setTicketHint('');
        try {
            const res = await fetch(
                `${API_URL}/public/events/${encodeURIComponent(event.id)}/games/${encodeURIComponent(activeGame.id)}/mark`,
                {
                    method: 'POST',
                    credentials: 'include',
                    headers: getRequestHeaders(true),
                    body: JSON.stringify({ guestId: guest.id, guestToken, number: num }),
                }
            );
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                setGames((prev) =>
                    prev.map((g) =>
                        g.id === activeGame.id && g.myPlayer
                            ? { ...g, myPlayer: { ...g.myPlayer, marked: data.marked } }
                            : g
                    )
                );
            } else if (data?.code === 'NUMBER_NOT_CALLED') {
                setRejectedCellNum(num);
                setTicketHint(
                    data.error || `👀 ${num} hasn't been called yet! Listen for the caller.`
                );
            }
        } catch {
            // Ignore transient mark failure
        }
    };

    const handleGuestClaimPrize = async (prizeKey) => {
        if (!activeGame || !ensureGuestReady()) return;
        if (claimCooldownSec > 0) {
            setTicketHint(
                `⏳ Bogey cooldown: wait ${claimCooldownSec}s and mark your called numbers first!`
            );
            return;
        }
        setBusyAction(true);
        setErrorMsg('');
        setBannerMsg('');
        try {
            const res = await fetch(
                `${API_URL}/public/events/${encodeURIComponent(event.id)}/games/${encodeURIComponent(activeGame.id)}/claim`,
                {
                    method: 'POST',
                    credentials: 'include',
                    headers: getRequestHeaders(true),
                    body: JSON.stringify({ guestId: guest.id, guestToken, prizeKey }),
                }
            );
            const data = await res.json();
            if (res.status === 429 && data?.code === 'BOGEY_COOLDOWN') {
                const cd = Number(data.cooldownSeconds) || 12;
                setClaimCooldownSec(cd);
                setTicketHint(data.error || `⏳ Wait ${cd}s before claiming again!`);
                return;
            }
            if (!res.ok) throw new Error(data.error || 'Claim check failed');
            if (data.valid) {
                fireGameConfetti();
                setTicketHint('');
                setBannerMsg(data.message || '🎉 Prize claimed!');
                await fetchGamesSnapshot();
            } else {
                if (data.code === 'NUMBERS_NOT_MARKED') {
                    setTicketHint(
                        data.message ||
                            '✏️ Tap & mark your called numbers green on your ticket before claiming!'
                    );
                } else {
                    const cd = Number(data.cooldownSeconds) || 12;
                    setClaimCooldownSec(cd);
                    setErrorMsg(
                        data.message || 'Not quite yet — listen for your numbers and mark them first!'
                    );
                }
            }
        } catch (err) {
            setErrorMsg(err.message);
        } finally {
            setBusyAction(false);
        }
    };

    const handleGuestPickTeam = async (teamChoice) => {
        if (!activeGame || !ensureGuestReady()) return;
        setBusyAction(true);
        setErrorMsg('');
        try {
            const res = await fetch(
                `${API_URL}/public/events/${encodeURIComponent(event.id)}/games/${encodeURIComponent(activeGame.id)}/team`,
                {
                    method: 'POST',
                    credentials: 'include',
                    headers: getRequestHeaders(true),
                    body: JSON.stringify({ guestId: guest.id, guestToken, team: teamChoice }),
                }
            );
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not join team');
            if (data.game) {
                setGames((prev) => prev.map((g) => (g.id === data.game.id ? data.game : g)));
            } else {
                await fetchGamesSnapshot();
            }
            setBannerMsg(
                teamChoice === 'kids'
                    ? '🧒 You joined TEAM KIDS! Let’s beat the parents!'
                    : '🧑 You joined TEAM PARENTS! Show the kids how it’s done!'
            );
        } catch (err) {
            setErrorMsg(err.message);
        } finally {
            setBusyAction(false);
        }
    };

    const handleGuestTriviaAnswer = async (choiceIndex) => {
        if (!activeGame || !ensureGuestReady()) return;
        if (
            activeGame.state?.teamMode === 'kids_vs_parents' &&
            !activeGame.myPlayer?.team
        ) {
            setErrorMsg('Tap 🧒 Team Kids or 🧑 Team Parents right above first so your points count for your team!');
            return;
        }
        setBusyAction(true);
        setErrorMsg('');
        try {
            const res = await fetch(
                `${API_URL}/public/events/${encodeURIComponent(event.id)}/games/${encodeURIComponent(activeGame.id)}/answer`,
                {
                    method: 'POST',
                    credentials: 'include',
                    headers: getRequestHeaders(true),
                    body: JSON.stringify({
                        guestId: guest.id,
                        guestToken,
                        choiceIndex,
                        team: activeGame.myPlayer?.team || undefined,
                    }),
                }
            );
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not submit answer');
            await fetchGamesSnapshot();
        } catch (err) {
            setErrorMsg(err.message);
        } finally {
            setBusyAction(false);
        }
    };

    const gameRoomUrl = `${getGroupInviteUrl(event?.id)}#games`;

    const handleShareGameWhatsApp = () => {
        const gameName = activeGame?.title || 'Live Party Games (Tambola & Trivia!)';
        const msg = `🎲 We're playing *${gameName}* live right now! Tap our invite link on your phone to join instantly (no app install or login needed):\n👉 ${gameRoomUrl}`;
        const link = document.createElement('a');
        link.href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const handleCopyGameLink = () => {
        copyTextWithFallback(gameRoomUrl);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
    };

    // Render SVG Wheel Disc
    const renderWheelSvg = (segments = []) => {
        const items = segments.length > 0 ? segments : ['Spin Ready'];
        const count = items.length;
        const cx = 150;
        const cy = 150;
        const r = 144;

        return (
            <div className="lucky-wheel-stage">
                <div className="lucky-wheel-pointer" />
                <svg
                    viewBox="0 0 300 300"
                    className="lucky-wheel-disc"
                    style={{ transform: `rotate(${wheelRotation}deg)` }}
                    aria-label="Party Lucky Wheel"
                >
                    {items.map((label, idx) => {
                        const startDeg = (idx * 360) / count - 90;
                        const endDeg = ((idx + 1) * 360) / count - 90;
                        const startRad = (startDeg * Math.PI) / 180;
                        const endRad = (endDeg * Math.PI) / 180;
                        const x1 = cx + r * Math.cos(startRad);
                        const y1 = cy + r * Math.sin(startRad);
                        const x2 = cx + r * Math.cos(endRad);
                        const y2 = cy + r * Math.sin(endRad);
                        const largeArc = 360 / count > 180 ? 1 : 0;
                        const midDeg = (startDeg + endDeg) / 2;
                        const shortLabel =
                            String(label).length > 16
                                ? `${String(label).slice(0, 15)}…`
                                : String(label);

                        return (
                            <g key={`${label}-${idx}`}>
                                <path
                                    d={
                                        count === 1
                                            ? `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`
                                            : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`
                                    }
                                    fill={WHEEL_COLORS[idx % WHEEL_COLORS.length]}
                                    stroke="rgba(255,255,255,0.3)"
                                    strokeWidth="1.5"
                                />
                                <text
                                    x={cx + r * 0.6}
                                    y={cy}
                                    fill="#ffffff"
                                    fontSize={count > 12 ? '9' : '11'}
                                    fontWeight="800"
                                    textAnchor="middle"
                                    dominantBaseline="middle"
                                    transform={`rotate(${midDeg}, ${cx}, ${cy})`}
                                >
                                    {shortLabel}
                                </text>
                            </g>
                        );
                    })}
                    <circle cx={cx} cy={cy} r="22" fill="#0f172a" stroke="#facc15" strokeWidth="4" />
                    <text
                        x={cx}
                        y={cy + 1}
                        fill="#facc15"
                        fontSize="14"
                        fontWeight="900"
                        textAnchor="middle"
                        dominantBaseline="middle"
                    >
                        ★
                    </text>
                </svg>
            </div>
        );
    };

    return (
        <section
            className={`party-games-wrap ${!isHost ? 'public-invite-glass-card' : ''}`}
            id="games"
            style={
                !isHost
                    ? {
                          background: theme?.cardBg || 'rgba(17, 13, 38, 0.82)',
                          border: `1px solid ${borderColor}`,
                          color: primaryText,
                          fontFamily: theme?.bodyFont || 'inherit',
                      }
                    : undefined
            }
        >
            <div className="party-games-header">
                <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <h3
                            style={{
                                margin: 0,
                                fontSize: isHost ? '1.15rem' : '1.05rem',
                                fontWeight: 800,
                                color: primaryText,
                            }}
                        >
                            🎲 {isHost ? 'Live Party Games Console' : activeGame?.title || 'Live Party Games'}
                        </h3>
                        {activeGame?.status === 'live' && (
                            <span className="party-games-live-pill">
                                <span className="party-games-live-dot" /> Live • {activeGame.playerCount || 0} Playing
                            </span>
                        )}
                    </div>
                    <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: secondaryText }}>
                        {isHost
                            ? 'Zero paper, zero app downloads for guests, $0 to play — everyone joins right from your WhatsApp invite link!'
                            : 'Play live right here on your phone — zero app download or login needed!'}
                    </p>
                </div>

                {isHost && (
                    <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <button
                            type="button"
                            onClick={handleCopyGameLink}
                            style={{
                                minHeight: 38,
                                padding: '0.4rem 0.75rem',
                                borderRadius: 10,
                                border: '1px solid rgba(255,255,255,0.16)',
                                background: 'rgba(15, 23, 42, 0.6)',
                                color: '#e2e8f0',
                                fontWeight: 700,
                                fontSize: '0.78rem',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                            }}
                        >
                            <Copy size={13} /> {copiedLink ? 'Copied!' : 'Copy Link'}
                        </button>
                        <button
                            type="button"
                            onClick={handleShareGameWhatsApp}
                            style={{
                                minHeight: 38,
                                padding: '0.4rem 0.85rem',
                                borderRadius: 10,
                                border: 'none',
                                background: '#25D366',
                                color: '#052e16',
                                fontWeight: 800,
                                fontSize: '0.78rem',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                            }}
                        >
                            <Share2 size={14} /> Invite Room on WhatsApp
                        </button>
                    </div>
                )}
            </div>

            {/* Host Per-Guest 1-Tap Personal Game Links (Zero typing on guest's phone!) */}
            {isHost && Array.isArray(event?.guests) && event.guests.length > 0 && (
                <details
                    style={{
                        padding: '0.6rem 0.85rem',
                        borderRadius: 12,
                        background: 'rgba(99, 102, 241, 0.09)',
                        border: '1px solid rgba(129, 140, 248, 0.26)',
                    }}
                >
                    <summary
                        style={{
                            fontSize: '0.8rem',
                            fontWeight: 800,
                            color: '#a5b4fc',
                            cursor: 'pointer',
                        }}
                    >
                        🔗 Personal 1-Tap Game Links per Guest ({event.guests.length} guests — pre-signed in!)
                    </summary>
                    <p
                        style={{
                            margin: '0.35rem 0 0.55rem',
                            fontSize: '0.75rem',
                            color: '#94a3b8',
                            lineHeight: 1.4,
                        }}
                    >
                        Send a guest their personal link so they never have to type their name — even if they switch browsers:
                    </p>
                    <div
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.4rem',
                            maxHeight: 220,
                            overflowY: 'auto',
                        }}
                    >
                        {event.guests.map((g) => {
                            const personalGameUrl = `${getPersonalInviteUrl(event.id, g.id)}#games`;
                            const isCopied = copiedGuestLinkId === g.id;
                            return (
                                <div
                                    key={g.id}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 8,
                                        padding: '0.4rem 0.55rem',
                                        borderRadius: 9,
                                        background: 'rgba(15, 23, 42, 0.55)',
                                        fontSize: '0.8rem',
                                    }}
                                >
                                    <span
                                        style={{
                                            fontWeight: 700,
                                            color: '#f8fafc',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                        }}
                                    >
                                        {g.name}
                                    </span>
                                    <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                copyTextWithFallback(personalGameUrl);
                                                setCopiedGuestLinkId(g.id);
                                                setTimeout(() => setCopiedGuestLinkId(null), 1800);
                                            }}
                                            style={{
                                                minHeight: 30,
                                                padding: '0 0.55rem',
                                                borderRadius: 7,
                                                border: '1px solid rgba(255,255,255,0.16)',
                                                background: 'rgba(255,255,255,0.08)',
                                                color: '#e2e8f0',
                                                fontSize: '0.73rem',
                                                fontWeight: 700,
                                                cursor: 'pointer',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 4,
                                            }}
                                        >
                                            <Link2 size={12} /> {isCopied ? 'Copied!' : 'Copy Link'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const firstName = String(g.name || 'there').split(' ')[0];
                                                const msg = `🎲 Hi ${firstName}! Tap your personal 1-tap link to join our live party game right now (already signed in as you!):\n👉 ${personalGameUrl}`;
                                                const cleanPhone = String(g.phone || '').replace(/\D/g, '');
                                                const wa = cleanPhone
                                                    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
                                                    : `https://wa.me/?text=${encodeURIComponent(msg)}`;
                                                window.open(wa, '_blank', 'noopener,noreferrer');
                                            }}
                                            style={{
                                                minHeight: 30,
                                                padding: '0 0.55rem',
                                                borderRadius: 7,
                                                border: 'none',
                                                background: '#25D366',
                                                color: '#052e16',
                                                fontSize: '0.73rem',
                                                fontWeight: 800,
                                                cursor: 'pointer',
                                            }}
                                        >
                                            WhatsApp
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </details>
            )}

            {bannerMsg && (
                <div
                    role="status"
                    style={{
                        padding: '0.6rem 0.85rem',
                        borderRadius: 12,
                        background: 'rgba(16, 185, 129, 0.16)',
                        border: '1px solid rgba(16, 185, 129, 0.4)',
                        color: theme?.isLight ? '#065f46' : '#a7f3d0',
                        fontSize: '0.84rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                    }}
                >
                    <span>{bannerMsg}</span>
                    <button
                        type="button"
                        aria-label="Dismiss status message"
                        onClick={() => setBannerMsg('')}
                        style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'inherit',
                            fontSize: '1.1rem',
                            fontWeight: 800,
                            lineHeight: 1,
                            cursor: 'pointer',
                            padding: '2px 4px',
                            opacity: 0.8,
                        }}
                    >
                        ×
                    </button>
                </div>
            )}

            {errorMsg && (
                <div
                    role="alert"
                    style={{
                        padding: '0.6rem 0.85rem',
                        borderRadius: 12,
                        background: 'rgba(239, 68, 68, 0.15)',
                        border: '1px solid rgba(239, 68, 68, 0.42)',
                        color: theme?.isLight ? '#991b1b' : '#fecaca',
                        fontSize: '0.84rem',
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                    }}
                >
                    <span>{errorMsg}</span>
                    <button
                        type="button"
                        aria-label="Dismiss alert message"
                        onClick={() => setErrorMsg('')}
                        style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'inherit',
                            fontSize: '1.1rem',
                            fontWeight: 800,
                            lineHeight: 1,
                            cursor: 'pointer',
                            padding: '2px 4px',
                            opacity: 0.8,
                        }}
                    >
                        ×
                    </button>
                </div>
            )}

            {/* Calm Pre-Game Waiting Card when Guest opens the Games Tab before Host launches a round */}
            {!isHost && !hasVisibleGuestGame && (
                <div
                    style={{
                        padding: '1.1rem 1rem',
                        borderRadius: 16,
                        background: 'rgba(128, 128, 128, 0.1)',
                        border: `1px dashed ${borderColor}`,
                        textAlign: 'center',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '0.55rem',
                    }}
                >
                    <div style={{ fontSize: '1.65rem' }}>🎟️ ⚡ 🎡</div>
                    <div style={{ fontSize: '0.96rem', fontWeight: 800, color: primaryText }}>
                        Waiting for the Host to Start a Game
                    </div>
                    <p
                        style={{
                            margin: 0,
                            fontSize: '0.82rem',
                            color: secondaryText,
                            maxWidth: '34ch',
                            lineHeight: 1.5,
                        }}
                    >
                        As soon as the host launches <strong>Live Tambola</strong>,{' '}
                        <strong>Kids vs. Parents Quiz</strong>, or the <strong>Lucky Wheel</strong>, your game ticket will appear right here automatically!
                    </p>
                </div>
            )}

            {/* ================================================================ */}
            {/* HOST UNFINISHED / PAUSED GAMES SHELF (1-Tap Resume!)             */}
            {/* ================================================================ */}
            {isHost && pausedGames.length > 0 && (
                <div
                    style={{
                        padding: '0.85rem 0.95rem',
                        borderRadius: 15,
                        background: 'rgba(245, 158, 11, 0.12)',
                        border: '1.5px solid rgba(245, 158, 11, 0.45)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.6rem',
                    }}
                >
                    <div
                        style={{
                            fontSize: '0.76rem',
                            fontWeight: 900,
                            letterSpacing: '0.06em',
                            textTransform: 'uppercase',
                            color: '#fcd34d',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                        }}
                    >
                        <Pause size={14} /> Unfinished Games Paused ({pausedGames.length}) — Tickets &amp; Scores Saved
                    </div>

                    {pausedGames.map((pg) => {
                        const progressText =
                            pg.gameType === 'tambola'
                                ? `${pg.state?.calledNumbers?.length || 0}/90 called • ${pg.playerCount || 0} tickets saved`
                                : pg.gameType === 'trivia'
                                  ? `Q${Math.min((pg.state?.currentQuestionIndex ?? 0) + 1, pg.state?.totalQuestions || 1)}/${pg.state?.totalQuestions || 0} • ${pg.playerCount || 0} players`
                                  : `${pg.state?.segments?.length || 0} wheel slices`;
                        return (
                            <div
                                key={pg.id}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    flexWrap: 'wrap',
                                    gap: '0.55rem',
                                    padding: '0.6rem 0.75rem',
                                    borderRadius: 12,
                                    background: 'rgba(15, 23, 42, 0.65)',
                                    border: '1px solid rgba(255,255,255,0.1)',
                                }}
                            >
                                <div>
                                    <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#f8fafc' }}>
                                        {pg.title}
                                    </div>
                                    <div style={{ fontSize: '0.75rem', color: '#cbd5e1' }}>
                                        ⏸️ {progressText}
                                    </div>
                                </div>
                                <div style={{ display: 'flex', gap: '0.45rem', flexShrink: 0 }}>
                                    <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() => handleHostAction('resume_game', pg.id)}
                                        style={{
                                            minHeight: 36,
                                            padding: '0 0.85rem',
                                            borderRadius: 9,
                                            border: 'none',
                                            background: 'linear-gradient(135deg, #10b981, #059669)',
                                            color: '#ffffff',
                                            fontSize: '0.78rem',
                                            fontWeight: 800,
                                            cursor: 'pointer',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: 5,
                                        }}
                                    >
                                        <Play size={13} /> Resume Game
                                    </button>
                                    <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() => handleHostAction('finish', pg.id)}
                                        style={{
                                            minHeight: 36,
                                            padding: '0 0.65rem',
                                            borderRadius: 9,
                                            border: '1px solid rgba(239, 68, 68, 0.35)',
                                            background: 'rgba(239, 68, 68, 0.12)',
                                            color: '#fca5a5',
                                            fontSize: '0.75rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                        }}
                                    >
                                        End
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* ================================================================ */}
            {/* ACTIVE LIVE GAME CONTROLLER (HOST OR GUEST)                      */}
            {/* ================================================================ */}
            {activeGame && activeGame.status !== 'finished' && (
                <div
                    style={{
                        padding: '1rem',
                        borderRadius: 18,
                        border: `1.5px solid ${accentColor}`,
                        background: theme?.isLight
                            ? 'rgba(255, 255, 255, 0.78)'
                            : 'rgba(12, 16, 34, 0.72)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.9rem',
                    }}
                >
                    {/* ---------------- 1. TAMBOLA / HOUSIE ---------------- */}
                    {activeGame.gameType === 'tambola' && (
                        <>
                            {/* ROOM-WIDE PRIZE VERIFICATION & PAUSE SPOTLIGHT BANNER (Shown on EVERY screen!) */}
                            {(activeGame.state?.activeAnnouncement || activeGame.state?.isPaused) && (() => {
                                const ann = activeGame.state?.activeAnnouncement;
                                return (
                                    <div
                                        role="alert"
                                        style={{
                                            padding: '0.95rem 1rem',
                                            borderRadius: 16,
                                            background: ann
                                                ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.22), rgba(245, 158, 11, 0.18))'
                                                : 'rgba(245, 158, 11, 0.16)',
                                            border: ann
                                                ? '2px solid #10b981'
                                                : '1.5px solid rgba(245, 158, 11, 0.55)',
                                            boxShadow: '0 10px 28px rgba(0, 0, 0, 0.24)',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '0.6rem',
                                        }}
                                    >
                                        <div
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                flexWrap: 'wrap',
                                                gap: 6,
                                            }}
                                        >
                                            <span
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: 5,
                                                    padding: '3px 9px',
                                                    borderRadius: 999,
                                                    background: 'rgba(15, 23, 42, 0.72)',
                                                    color: ann ? '#34d399' : '#fde68a',
                                                    fontSize: '0.7rem',
                                                    fontWeight: 900,
                                                    letterSpacing: '0.06em',
                                                    textTransform: 'uppercase',
                                                }}
                                            >
                                                <ShieldCheck size={13} />
                                                {activeGame.state?.isPaused
                                                    ? '⏸️ Game Paused • Auto-Verified by HostEze'
                                                    : '✅ Final Prize Verified'}
                                            </span>
                                        </div>

                                        {ann ? (
                                            <>
                                                <div
                                                    style={{
                                                        fontSize: '1.08rem',
                                                        fontWeight: 900,
                                                        color: primaryText,
                                                        lineHeight: 1.3,
                                                    }}
                                                >
                                                    🏆 {ann.winnerName} finished {ann.prizeLabel}!
                                                </div>

                                                {Array.isArray(ann.verifiedNumbers) &&
                                                    ann.verifiedNumbers.length > 0 && (
                                                        <div>
                                                            <div
                                                                style={{
                                                                    fontSize: '0.76rem',
                                                                    fontWeight: 700,
                                                                    color: secondaryText,
                                                                    marginBottom: 6,
                                                                }}
                                                            >
                                                                Ticket automatically checked against{' '}
                                                                {ann.totalCalledAtWin ||
                                                                    activeGame.state?.calledNumbers?.length ||
                                                                    0}{' '}
                                                                called numbers:
                                                            </div>
                                                            <div
                                                                style={{
                                                                    display: 'flex',
                                                                    flexWrap: 'wrap',
                                                                    gap: 6,
                                                                }}
                                                            >
                                                                {ann.verifiedNumbers.map((num) => (
                                                                    <span
                                                                        key={num}
                                                                        style={{
                                                                            display: 'inline-flex',
                                                                            alignItems: 'center',
                                                                            gap: 4,
                                                                            padding: '4px 9px',
                                                                            borderRadius: 9,
                                                                            background: '#10b981',
                                                                            color: '#052e16',
                                                                            fontWeight: 900,
                                                                            fontSize: '0.82rem',
                                                                        }}
                                                                    >
                                                                        ✓ {num}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                            </>
                                        ) : (
                                            <div
                                                style={{
                                                    fontSize: '0.95rem',
                                                    fontWeight: 800,
                                                    color: primaryText,
                                                }}
                                            >
                                                ⏸️ {activeGame.state?.pauseReason || 'Game paused by Host'}
                                            </div>
                                        )}

                                        {isHost && activeGame.state?.isPaused ? (
                                            <button
                                                type="button"
                                                disabled={busyAction}
                                                onClick={() => handleHostAction('resume_game')}
                                                style={{
                                                    minHeight: 44,
                                                    borderRadius: 11,
                                                    border: 'none',
                                                    background: 'linear-gradient(135deg, #10b981, #059669)',
                                                    color: '#ffffff',
                                                    fontWeight: 900,
                                                    fontSize: '0.88rem',
                                                    cursor: 'pointer',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    gap: 7,
                                                }}
                                            >
                                                <Play size={15} /> Celebrate Done — Resume Calling Numbers
                                            </button>
                                        ) : (
                                            activeGame.state?.isPaused && (
                                                <div
                                                    style={{
                                                        fontSize: '0.79rem',
                                                        fontWeight: 700,
                                                        color: secondaryText,
                                                    }}
                                                >
                                                    🎉 Calling is paused while the room celebrates — host will resume shortly!
                                                </div>
                                            )
                                        )}
                                    </div>
                                );
                            })()}

                            {/* Live Called Number Banner */}
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    flexWrap: 'wrap',
                                    gap: '0.75rem',
                                    padding: '0.75rem 0.9rem',
                                    borderRadius: 14,
                                    background: 'rgba(245, 158, 11, 0.14)',
                                    border: '1px solid rgba(245, 158, 11, 0.35)',
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                    <div
                                        style={{
                                            width: 54,
                                            height: 54,
                                            borderRadius: '50%',
                                            background: 'linear-gradient(135deg, #f59e0b, #ea580c)',
                                            color: '#ffffff',
                                            fontWeight: 900,
                                            fontSize: '1.45rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            boxShadow: '0 6px 18px rgba(245, 158, 11, 0.35)',
                                            flexShrink: 0,
                                        }}
                                    >
                                        {activeGame.state?.lastNumber || '—'}
                                    </div>
                                    <div>
                                        <div
                                            style={{
                                                fontSize: '0.72rem',
                                                fontWeight: 800,
                                                textTransform: 'uppercase',
                                                letterSpacing: '0.06em',
                                                color: '#f59e0b',
                                            }}
                                        >
                                            {activeGame.state?.calledNumbers?.length || 0} / 90 Numbers Called
                                        </div>
                                        <div style={{ fontSize: '0.96rem', fontWeight: 800, color: primaryText }}>
                                            {activeGame.state?.lastCallout || 'Waiting for first number…'}
                                        </div>
                                    </div>
                                </div>

                                {/* Recent 6 numbers */}
                                {activeGame.state?.calledNumbers?.length > 1 && (
                                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                                        {activeGame.state.calledNumbers
                                            .slice(-7, -1)
                                            .reverse()
                                            .map((n) => (
                                                <span
                                                    key={n}
                                                    style={{
                                                        padding: '3px 8px',
                                                        borderRadius: 999,
                                                        background: 'rgba(128,128,128,0.2)',
                                                        fontSize: '0.76rem',
                                                        fontWeight: 700,
                                                        color: primaryText,
                                                    }}
                                                >
                                                    {n}
                                                </span>
                                            ))}
                                    </div>
                                )}
                            </div>

                            {isHost ? (
                                <>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem' }}>
                                        <button
                                            type="button"
                                            disabled={
                                                busyAction ||
                                                Boolean(activeGame.state?.isPaused) ||
                                                (activeGame.state?.calledNumbers?.length || 0) >= 90
                                            }
                                            onClick={() => handleHostAction('draw_number')}
                                            style={{
                                                flex: '2 1 180px',
                                                minHeight: 48,
                                                borderRadius: 13,
                                                border: 'none',
                                                background: activeGame.state?.isPaused
                                                    ? 'rgba(148, 163, 184, 0.25)'
                                                    : 'linear-gradient(135deg, #f59e0b, #ea580c)',
                                                color: '#ffffff',
                                                fontWeight: 900,
                                                fontSize: '0.95rem',
                                                cursor: activeGame.state?.isPaused ? 'not-allowed' : 'pointer',
                                                opacity: activeGame.state?.isPaused ? 0.65 : 1,
                                            }}
                                        >
                                            {activeGame.state?.isPaused
                                                ? '⏸️ Calling Paused'
                                                : '🎱 Call Next Number'}
                                        </button>

                                        <button
                                            type="button"
                                            disabled={busyAction}
                                            onClick={() => {
                                                setAutoCall(false);
                                                handleHostAction(
                                                    activeGame.state?.isPaused
                                                        ? 'resume_game'
                                                        : 'pause_game'
                                                );
                                            }}
                                            style={{
                                                minHeight: 48,
                                                padding: '0 0.85rem',
                                                borderRadius: 13,
                                                border: activeGame.state?.isPaused
                                                    ? '1.5px solid #10b981'
                                                    : '1px solid rgba(245, 158, 11, 0.45)',
                                                background: activeGame.state?.isPaused
                                                    ? 'rgba(16, 185, 129, 0.24)'
                                                    : 'rgba(245, 158, 11, 0.16)',
                                                color: activeGame.state?.isPaused ? '#6ee7b7' : '#fde68a',
                                                fontWeight: 800,
                                                fontSize: '0.8rem',
                                                cursor: 'pointer',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 6,
                                            }}
                                        >
                                            {activeGame.state?.isPaused ? (
                                                <>
                                                    <Play size={15} /> Resume
                                                </>
                                            ) : (
                                                <>
                                                    <Pause size={15} /> Pause
                                                </>
                                            )}
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => setVoiceEnabled((v) => !v)}
                                            style={{
                                                minHeight: 48,
                                                padding: '0 0.85rem',
                                                borderRadius: 13,
                                                border: '1px solid rgba(255,255,255,0.18)',
                                                background: voiceEnabled
                                                    ? 'rgba(99, 102, 241, 0.25)'
                                                    : 'rgba(15,23,42,0.5)',
                                                color: '#e2e8f0',
                                                fontWeight: 700,
                                                fontSize: '0.8rem',
                                                cursor: 'pointer',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 6,
                                            }}
                                        >
                                            {voiceEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
                                            {voiceEnabled ? 'Voice ON' : 'Voice Muted'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setAutoCall((a) => !a)}
                                            style={{
                                                minHeight: 48,
                                                padding: '0 0.85rem',
                                                borderRadius: 13,
                                                border: '1px solid rgba(255,255,255,0.18)',
                                                background: autoCall
                                                    ? 'rgba(16, 185, 129, 0.25)'
                                                    : 'rgba(15,23,42,0.5)',
                                                color: '#e2e8f0',
                                                fontWeight: 700,
                                                fontSize: '0.8rem',
                                                cursor: 'pointer',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 6,
                                            }}
                                        >
                                            {autoCall ? <Square size={14} /> : <Play size={14} />}
                                            {autoCall ? 'Stop Auto (8s)' : 'Auto-Call (8s)'}
                                        </button>
                                    </div>

                                    {/* Live Prize Status Strip */}
                                    <div className="tambola-prizes-grid">
                                        {DEFAULT_PRIZES.filter((p) =>
                                            (activeGame.state?.enabledPrizes || []).includes(p.key)
                                        ).map((p) => {
                                            const won = activeGame.state?.prizes?.[p.key];
                                            return (
                                                <div
                                                    key={p.key}
                                                    style={{
                                                        padding: '0.5rem 0.65rem',
                                                        borderRadius: 11,
                                                        background: won
                                                            ? 'rgba(16, 185, 129, 0.16)'
                                                            : 'rgba(255,255,255,0.05)',
                                                        border: `1px solid ${
                                                            won
                                                                ? 'rgba(16, 185, 129, 0.45)'
                                                                : 'rgba(255,255,255,0.1)'
                                                        }`,
                                                        fontSize: '0.78rem',
                                                    }}
                                                >
                                                    <div style={{ fontWeight: 800, color: '#f8fafc' }}>
                                                        {p.label}
                                                    </div>
                                                    <div
                                                        style={{
                                                            color: won ? '#34d399' : '#94a3b8',
                                                            fontWeight: 700,
                                                            fontSize: '0.73rem',
                                                        }}
                                                    >
                                                        {won ? `🏆 ${won.winnerName}` : 'Up for grabs'}
                                                    </div>
                                                    {won?.verifiedNumbers?.length > 0 && (
                                                        <div
                                                            style={{
                                                                color: '#a7f3d0',
                                                                fontSize: '0.68rem',
                                                                marginTop: 2,
                                                            }}
                                                        >
                                                            ✓ {won.verifiedNumbers.join(', ')}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {/* 1..90 Master Board */}
                                    <details open>
                                        <summary
                                            style={{
                                                fontSize: '0.78rem',
                                                fontWeight: 700,
                                                color: '#cbd5e1',
                                                cursor: 'pointer',
                                                marginBottom: '0.45rem',
                                            }}
                                        >
                                            1–90 Tambola Caller Board
                                        </summary>
                                        <div className="tambola-master-board">
                                            {Array.from({ length: 90 }, (_, idx) => idx + 1).map((n) => {
                                                const isCalled = (
                                                    activeGame.state?.calledNumbers || []
                                                ).includes(n);
                                                const isLatest = activeGame.state?.lastNumber === n;
                                                return (
                                                    <div
                                                        key={n}
                                                        className={`tambola-board-num ${
                                                            isCalled ? 'is-called' : ''
                                                        } ${isLatest ? 'is-latest' : ''}`}
                                                    >
                                                        {n}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </details>
                                </>
                            ) : !guest?.id || !guestToken ? (
                                <form
                                    onSubmit={handleQuickIdentifyAndJoin}
                                    style={{
                                        padding: '0.85rem',
                                        borderRadius: 14,
                                        background: 'rgba(128, 128, 128, 0.12)',
                                        border: `1px solid ${borderColor}`,
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '0.55rem',
                                    }}
                                >
                                    <label
                                        htmlFor={`${uid}-quick-name`}
                                        style={{
                                            fontSize: '0.82rem',
                                            fontWeight: 800,
                                            color: primaryText,
                                        }}
                                    >
                                        👋 Enter your name to get (or rejoin) your Tambola ticket
                                    </label>
                                    <div style={{ fontSize: '0.74rem', color: secondaryText, lineHeight: 1.35 }}>
                                        Already RSVP&apos;d or played earlier? Type your same name — we&apos;ll reconnect your existing ticket without adding a duplicate guest!
                                    </div>
                                    <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                                        <input
                                            id={`${uid}-quick-name`}
                                            type="text"
                                            required
                                            autoComplete="name"
                                            placeholder="Your Name (e.g. Priya Sharma)"
                                            value={quickJoinName}
                                            onChange={(e) => setQuickJoinName(e.target.value)}
                                            style={{
                                                flex: '1 1 170px',
                                                minHeight: 44,
                                                padding: '0.5rem 0.75rem',
                                                borderRadius: 11,
                                                border: `1px solid ${borderColor}`,
                                                background: theme?.isLight
                                                    ? '#ffffff'
                                                    : 'rgba(9, 13, 28, 0.8)',
                                                color: primaryText,
                                                font: 'inherit',
                                                fontSize: '0.92rem',
                                            }}
                                        />
                                        <button
                                            type="submit"
                                            disabled={busyAction}
                                            style={{
                                                minHeight: 44,
                                                padding: '0 1rem',
                                                borderRadius: 11,
                                                border: 'none',
                                                background: buttonBg,
                                                color: buttonText,
                                                fontWeight: 900,
                                                fontSize: '0.88rem',
                                                cursor: 'pointer',
                                            }}
                                        >
                                            {busyAction ? 'Joining…' : '🎟️ Get My Ticket'}
                                        </button>
                                    </div>
                                </form>
                            ) : !activeGame.myPlayer?.ticket ? (
                                <button
                                    type="button"
                                    disabled={busyAction}
                                    onClick={() => handleGuestJoin()}
                                    style={{
                                        minHeight: 50,
                                        borderRadius: 14,
                                        border: 'none',
                                        background: buttonBg,
                                        color: buttonText,
                                        fontWeight: 900,
                                        fontSize: '0.98rem',
                                        cursor: 'pointer',
                                    }}
                                >
                                    {busyAction
                                        ? 'Dealing Your Ticket…'
                                        : `🎟️ Get My Tambola Ticket (${guest.name})`}
                                </button>
                            ) : (
                                <>
                                    {/* Guest's Personal 3x9 Interactive Tambola Ticket */}
                                    <div className="tambola-ticket-card">
                                        <div
                                            style={{
                                                display: 'flex',
                                                justifyContent: 'space-between',
                                                alignItems: 'center',
                                                flexWrap: 'wrap',
                                                gap: 4,
                                                marginBottom: '0.5rem',
                                                fontSize: '0.75rem',
                                                color: '#fde68a',
                                                fontWeight: 800,
                                            }}
                                        >
                                            <span>🎟️ {activeGame.myPlayer.displayName}&apos;s Ticket</span>
                                            <span>Listen &amp; tap called numbers</span>
                                        </div>

                                        {ticketHint && (
                                            <div
                                                role="status"
                                                aria-live="polite"
                                                style={{
                                                    marginBottom: '0.5rem',
                                                    padding: '0.4rem 0.65rem',
                                                    borderRadius: 10,
                                                    background: 'rgba(245, 158, 11, 0.2)',
                                                    border: '1px solid rgba(251, 191, 36, 0.5)',
                                                    color: '#fef3c7',
                                                    fontSize: '0.76rem',
                                                    fontWeight: 700,
                                                    textAlign: 'center',
                                                }}
                                            >
                                                {ticketHint}
                                            </div>
                                        )}

                                        <div className="tambola-ticket-grid">
                                            {activeGame.myPlayer.ticket.map((row, rIdx) =>
                                                row.map((val, cIdx) => {
                                                    if (val === null) {
                                                        return (
                                                            <div
                                                                key={`${rIdx}-${cIdx}`}
                                                                className="tambola-cell tambola-cell-empty"
                                                            />
                                                        );
                                                    }
                                                    const isMarked = (
                                                        activeGame.myPlayer.marked || []
                                                    ).includes(val);
                                                    const isRejected = rejectedCellNum === val;
                                                    return (
                                                        <button
                                                            key={`${rIdx}-${cIdx}`}
                                                            type="button"
                                                            onClick={() => handleGuestToggleMark(val)}
                                                            aria-pressed={isMarked}
                                                            className={`tambola-cell tambola-cell-num ${
                                                                isMarked ? 'tambola-cell-marked' : ''
                                                            } ${isRejected ? 'tambola-cell-rejected' : ''}`}
                                                        >
                                                            {val}
                                                        </button>
                                                    );
                                                })
                                            )}
                                        </div>
                                    </div>

                                    {/* 1-Tap Auto-Verified Prize Claim Buttons */}
                                    <div>
                                        <div
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                flexWrap: 'wrap',
                                                gap: 6,
                                                fontSize: '0.75rem',
                                                fontWeight: 800,
                                                color: secondaryText,
                                                marginBottom: '0.4rem',
                                                textTransform: 'uppercase',
                                                letterSpacing: '0.05em',
                                            }}
                                        >
                                            <span>Mark called numbers green, then claim:</span>
                                            {claimCooldownSec > 0 && (
                                                <span style={{ color: '#f87171', fontWeight: 900 }}>
                                                    ⏳ Bogey cooldown: {claimCooldownSec}s
                                                </span>
                                            )}
                                        </div>
                                        <div className="tambola-prizes-grid">
                                            {DEFAULT_PRIZES.filter((p) =>
                                                (activeGame.state?.enabledPrizes || []).includes(p.key)
                                            ).map((p) => {
                                                const won = activeGame.state?.prizes?.[p.key];
                                                const prog = getTambolaPrizeProgress(
                                                    activeGame.myPlayer.ticket,
                                                    activeGame.myPlayer.marked,
                                                    activeGame.state?.calledNumbers,
                                                    p.key
                                                );
                                                const isReady = !won && prog.isReady;
                                                const isCooldown = !won && claimCooldownSec > 0;
                                                return (
                                                    <button
                                                        key={p.key}
                                                        type="button"
                                                        disabled={
                                                            Boolean(won) ||
                                                            busyAction ||
                                                            isCooldown
                                                        }
                                                        onClick={() => handleGuestClaimPrize(p.key)}
                                                        className={
                                                            isReady ? 'tambola-prize-btn-ready' : ''
                                                        }
                                                        style={{
                                                            minHeight: 46,
                                                            padding: '0.45rem 0.6rem',
                                                            borderRadius: 11,
                                                            border: `1.5px solid ${
                                                                won
                                                                    ? 'rgba(16, 185, 129, 0.45)'
                                                                    : isReady
                                                                      ? '#10b981'
                                                                      : borderColor
                                                            }`,
                                                            background: won
                                                                ? 'rgba(16, 185, 129, 0.16)'
                                                                : isReady
                                                                  ? 'rgba(16, 185, 129, 0.2)'
                                                                  : 'rgba(128,128,128,0.14)',
                                                            color: primaryText,
                                                            fontWeight: 800,
                                                            fontSize: '0.78rem',
                                                            cursor:
                                                                won || isCooldown
                                                                    ? 'not-allowed'
                                                                    : 'pointer',
                                                            opacity: isCooldown ? 0.62 : 1,
                                                            textAlign: 'left',
                                                        }}
                                                    >
                                                        <div>{p.label}</div>
                                                        <div
                                                            style={{
                                                                fontSize: '0.7rem',
                                                                color: won
                                                                    ? '#10b981'
                                                                    : isCooldown
                                                                      ? '#f87171'
                                                                      : isReady
                                                                        ? '#34d399'
                                                                        : secondaryText,
                                                            }}
                                                        >
                                                            {won
                                                                ? `🏆 ${won.winnerName}`
                                                                : isCooldown
                                                                  ? `⏳ Wait ${claimCooldownSec}s`
                                                                  : isReady
                                                                    ? '✨ Ready — Tap to Claim!'
                                                                    : `${prog.markedCount}/${prog.requiredCount} marked`}
                                                        </div>
                                                        {won?.verifiedNumbers?.length > 0 && (
                                                            <div
                                                                style={{
                                                                    fontSize: '0.66rem',
                                                                    opacity: 0.85,
                                                                    marginTop: 2,
                                                                }}
                                                            >
                                                                ✓ {won.verifiedNumbers.join(', ')}
                                                            </div>
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </>
                            )}
                        </>
                    )}

                    {/* Guest Paused Notice for Trivia / Wheel when Host temporarily paused the round */}
                    {!isHost &&
                        activeGame.gameType !== 'tambola' &&
                        (activeGame.status === 'paused' || activeGame.state?.isPaused) && (
                            <div
                                role="status"
                                style={{
                                    padding: '0.7rem 0.9rem',
                                    borderRadius: 12,
                                    background: 'rgba(245, 158, 11, 0.16)',
                                    border: '1px solid rgba(245, 158, 11, 0.48)',
                                    fontSize: '0.82rem',
                                    fontWeight: 700,
                                    color: primaryText,
                                    textAlign: 'center',
                                }}
                            >
                                ⏸️ {activeGame.state?.pauseReason || 'Game paused by Host — your score & progress are saved!'}
                            </div>
                        )}

                    {/* ---------------- 2. LIVE PARTY TRIVIA ---------------- */}
                    {activeGame.gameType === 'trivia' && (() => {
                        const qIdx = activeGame.state?.currentQuestionIndex ?? 0;
                        const totalQ = activeGame.state?.totalQuestions || 0;
                        const qObj = (activeGame.state?.questions || [])[qIdx];
                        const qStatus = activeGame.state?.questionStatus || 'open';
                        const isKidsVsParents = activeGame.state?.teamMode === 'kids_vs_parents';
                        const standings = activeGame.state?.teamStandings || null;
                        const myTeam = activeGame.myPlayer?.team || null;
                        const myAnswerObj =
                            activeGame.myPlayer?.marked &&
                            typeof activeGame.myPlayer.marked === 'object'
                                ? activeGame.myPlayer.marked[String(qIdx)]
                                : null;

                        const kidsAvg = standings?.kids?.avgScore || 0;
                        const parentsAvg = standings?.parents?.avgScore || 0;
                        const totalAvgSum = kidsAvg + parentsAvg;
                        const kidsBarPct =
                            totalAvgSum > 0 ? Math.max(12, Math.min(88, Math.round((kidsAvg / totalAvgSum) * 100))) : 50;

                        return (
                            <>
                                {/* LIVE KIDS VS. PARENTS TUG-OF-WAR SCOREBOARD */}
                                {isKidsVsParents && (
                                    <div
                                        style={{
                                            padding: '0.75rem 0.85rem',
                                            borderRadius: 14,
                                            background:
                                                'linear-gradient(135deg, rgba(236, 72, 153, 0.16), rgba(99, 102, 241, 0.16))',
                                            border: '1.5px solid rgba(244, 114, 182, 0.4)',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '0.5rem',
                                        }}
                                    >
                                        <div
                                            style={{
                                                display: 'flex',
                                                justifyContent: 'space-between',
                                                alignItems: 'center',
                                                gap: 8,
                                                flexWrap: 'wrap',
                                            }}
                                        >
                                            <div>
                                                <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#f472b6' }}>
                                                    🧒 TEAM KIDS ({standings?.kids?.playerCount || 0})
                                                </div>
                                                <div style={{ fontSize: '1.05rem', fontWeight: 900, color: primaryText }}>
                                                    {kidsAvg} <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>avg pts</span>
                                                </div>
                                            </div>

                                            <div
                                                style={{
                                                    padding: '3px 10px',
                                                    borderRadius: 999,
                                                    background: 'rgba(15, 23, 42, 0.72)',
                                                    fontSize: '0.72rem',
                                                    fontWeight: 900,
                                                    color: '#fde047',
                                                    textAlign: 'center',
                                                }}
                                            >
                                                {standings?.leader === 'kids'
                                                    ? `🔥 Kids Lead +${standings.leadMargin}!`
                                                    : standings?.leader === 'parents'
                                                      ? `🔥 Parents Lead +${standings.leadMargin}!`
                                                      : '⚡ Neck & Neck!'}
                                            </div>

                                            <div style={{ textAlign: 'right' }}>
                                                <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#818cf8' }}>
                                                    🧑 TEAM PARENTS ({standings?.parents?.playerCount || 0})
                                                </div>
                                                <div style={{ fontSize: '1.05rem', fontWeight: 900, color: primaryText }}>
                                                    {parentsAvg} <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>avg pts</span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Tug-of-war split bar */}
                                        <div
                                            style={{
                                                display: 'flex',
                                                height: 9,
                                                borderRadius: 999,
                                                overflow: 'hidden',
                                                background: 'rgba(15, 23, 42, 0.6)',
                                            }}
                                        >
                                            <div
                                                style={{
                                                    width: `${kidsBarPct}%`,
                                                    background: 'linear-gradient(90deg, #ec4899, #f59e0b)',
                                                    transition: 'width 0.4s ease',
                                                }}
                                            />
                                            <div
                                                style={{
                                                    width: `${100 - kidsBarPct}%`,
                                                    background: 'linear-gradient(90deg, #6366f1, #38bdf8)',
                                                    transition: 'width 0.4s ease',
                                                }}
                                            />
                                        </div>
                                    </div>
                                )}

                                <div
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        fontSize: '0.78rem',
                                        fontWeight: 800,
                                        color: accentColor,
                                    }}
                                >
                                    <span>
                                        Question {Math.min(qIdx + 1, totalQ)} of {totalQ}
                                    </span>
                                    {!isHost && activeGame.myPlayer && (
                                        <span>⭐ Your Score: {activeGame.myPlayer.score || 0} pts</span>
                                    )}
                                </div>

                                {!isHost && (!guest?.id || !guestToken) && (
                                    <form
                                        onSubmit={handleQuickIdentifyAndJoin}
                                        style={{
                                            padding: '0.75rem',
                                            borderRadius: 12,
                                            background: 'rgba(128, 128, 128, 0.12)',
                                            border: `1px solid ${borderColor}`,
                                            display: 'flex',
                                            gap: '0.45rem',
                                            flexWrap: 'wrap',
                                        }}
                                    >
                                        <input
                                            type="text"
                                            required
                                            autoComplete="name"
                                            aria-label="Your name to play trivia"
                                            placeholder="Enter your name to lock answers…"
                                            value={quickJoinName}
                                            onChange={(e) => setQuickJoinName(e.target.value)}
                                            style={{
                                                flex: '1 1 170px',
                                                minHeight: 42,
                                                padding: '0.45rem 0.7rem',
                                                borderRadius: 10,
                                                border: `1px solid ${borderColor}`,
                                                background: theme?.isLight
                                                    ? '#ffffff'
                                                    : 'rgba(9, 13, 28, 0.8)',
                                                color: primaryText,
                                                fontSize: '0.88rem',
                                            }}
                                        />
                                        <button
                                            type="submit"
                                            disabled={busyAction}
                                            style={{
                                                minHeight: 42,
                                                padding: '0 0.9rem',
                                                borderRadius: 10,
                                                border: 'none',
                                                background: buttonBg,
                                                color: buttonText,
                                                fontWeight: 800,
                                                fontSize: '0.84rem',
                                                cursor: 'pointer',
                                            }}
                                        >
                                            {busyAction ? 'Joining…' : 'Join Quiz'}
                                        </button>
                                    </form>
                                )}

                                {/* Zero-Pressure 1-Tap Kids vs Parents Team Selector for Guests */}
                                {!isHost && isKidsVsParents && guest?.id && guestToken && (
                                    !myTeam ? (
                                        <div
                                            style={{
                                                padding: '0.75rem',
                                                borderRadius: 13,
                                                background: 'rgba(128,128,128,0.12)',
                                                border: `1.5px dashed ${accentColor}`,
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '0.5rem',
                                            }}
                                        >
                                            <div style={{ fontSize: '0.82rem', fontWeight: 800, color: primaryText, textAlign: 'center' }}>
                                                ⚡ Pick Your Team Side (1 Phone per Family or Kid is Great!):
                                            </div>
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                                                <button
                                                    type="button"
                                                    disabled={busyAction}
                                                    onClick={() => handleGuestPickTeam('kids')}
                                                    style={{
                                                        minHeight: 46,
                                                        borderRadius: 11,
                                                        border: 'none',
                                                        background: 'linear-gradient(135deg, #ec4899, #f59e0b)',
                                                        color: '#ffffff',
                                                        fontWeight: 900,
                                                        fontSize: '0.86rem',
                                                        cursor: 'pointer',
                                                    }}
                                                >
                                                    🧒 Team Kids
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={busyAction}
                                                    onClick={() => handleGuestPickTeam('parents')}
                                                    style={{
                                                        minHeight: 46,
                                                        borderRadius: 11,
                                                        border: 'none',
                                                        background: 'linear-gradient(135deg, #6366f1, #0ea5e9)',
                                                        color: '#ffffff',
                                                        fontWeight: 900,
                                                        fontSize: '0.86rem',
                                                        cursor: 'pointer',
                                                    }}
                                                >
                                                    🧑 Team Parents
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                padding: '0.4rem 0.7rem',
                                                borderRadius: 10,
                                                background: 'rgba(128,128,128,0.12)',
                                                fontSize: '0.78rem',
                                                fontWeight: 800,
                                            }}
                                        >
                                            <span>
                                                Playing for{' '}
                                                <strong style={{ color: myTeam === 'kids' ? '#f472b6' : '#818cf8' }}>
                                                    {myTeam === 'kids' ? '🧒 TEAM KIDS' : '🧑 TEAM PARENTS'}
                                                </strong>
                                            </span>
                                            <button
                                                type="button"
                                                disabled={busyAction}
                                                onClick={() =>
                                                    handleGuestPickTeam(myTeam === 'kids' ? 'parents' : 'kids')
                                                }
                                                style={{
                                                    background: 'transparent',
                                                    border: 'none',
                                                    color: secondaryText,
                                                    textDecoration: 'underline',
                                                    fontSize: '0.73rem',
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                Switch to {myTeam === 'kids' ? 'Parents' : 'Kids'}
                                            </button>
                                        </div>
                                    )
                                )}

                                {qObj && (
                                    <>
                                        <div
                                            style={{
                                                fontSize: '1.05rem',
                                                fontWeight: 800,
                                                color: primaryText,
                                                lineHeight: 1.35,
                                            }}
                                        >
                                            {qObj.question}
                                        </div>

                                        <div className="trivia-options-grid">
                                            {(qObj.options || []).map((opt, idx) => {
                                                const letter = ['A', 'B', 'C', 'D'][idx] || '?';
                                                const isMyChoice = myAnswerObj?.choiceIndex === idx;
                                                const isRevealed = qStatus === 'revealed' || isHost;
                                                const isCorrect =
                                                    isRevealed && qObj.correctIndex === idx;

                                                let bg = 'rgba(128, 128, 128, 0.14)';
                                                let bdr = borderColor;
                                                if (qStatus === 'revealed') {
                                                    if (isCorrect) {
                                                        bg = 'rgba(16, 185, 129, 0.25)';
                                                        bdr = '#10b981';
                                                    } else if (isMyChoice) {
                                                        bg = 'rgba(239, 68, 68, 0.22)';
                                                        bdr = '#ef4444';
                                                    }
                                                } else if (isMyChoice) {
                                                    bg = 'rgba(99, 102, 241, 0.28)';
                                                    bdr = accentColor;
                                                }

                                                return (
                                                    <button
                                                        key={idx}
                                                        type="button"
                                                        disabled={
                                                            isHost ||
                                                            qStatus !== 'open' ||
                                                            Boolean(myAnswerObj) ||
                                                            busyAction
                                                        }
                                                        onClick={() => handleGuestTriviaAnswer(idx)}
                                                        className="trivia-option-btn"
                                                        style={{
                                                            background: bg,
                                                            border: `1.5px solid ${bdr}`,
                                                            color: primaryText,
                                                        }}
                                                    >
                                                        <span
                                                            style={{
                                                                width: 26,
                                                                height: 26,
                                                                borderRadius: 8,
                                                                background: 'rgba(0,0,0,0.25)',
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'center',
                                                                fontSize: '0.78rem',
                                                                flexShrink: 0,
                                                            }}
                                                        >
                                                            {letter}
                                                        </span>
                                                        <span style={{ flex: 1 }}>{opt}</span>
                                                        {qStatus === 'revealed' && isCorrect && (
                                                            <CheckCircle2
                                                                size={18}
                                                                style={{ color: '#10b981', flexShrink: 0 }}
                                                            />
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        {!isHost && myAnswerObj && qStatus === 'open' && (
                                            <div
                                                style={{
                                                    fontSize: '0.82rem',
                                                    fontWeight: 700,
                                                    color: accentColor,
                                                    textAlign: 'center',
                                                }}
                                            >
                                                🔒 Answer locked! Waiting for host to reveal…
                                            </div>
                                        )}
                                    </>
                                )}

                                {isHost && (
                                    <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
                                        {qStatus === 'open' ? (
                                            <button
                                                type="button"
                                                disabled={busyAction}
                                                onClick={() => handleHostAction('reveal_answer')}
                                                style={{
                                                    flex: 1,
                                                    minHeight: 46,
                                                    borderRadius: 12,
                                                    border: 'none',
                                                    background: 'linear-gradient(135deg, #10b981, #059669)',
                                                    color: '#ffffff',
                                                    fontWeight: 800,
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                👀 Reveal Answer &amp; Update Scores
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                disabled={busyAction}
                                                onClick={() => handleHostAction('next_question')}
                                                style={{
                                                    flex: 1,
                                                    minHeight: 46,
                                                    borderRadius: 12,
                                                    border: 'none',
                                                    background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                                                    color: '#ffffff',
                                                    fontWeight: 800,
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                {qIdx + 1 >= totalQ
                                                    ? '🏁 Finish Quiz & Crown Winner'
                                                    : '➡️ Next Question'}
                                            </button>
                                        )}
                                    </div>
                                )}

                                {/* Top 5 Live Leaderboard */}
                                {activeGame.leaderboard?.length > 0 && (
                                    <div
                                        style={{
                                            padding: '0.65rem 0.8rem',
                                            borderRadius: 12,
                                            background: 'rgba(128,128,128,0.1)',
                                        }}
                                    >
                                        <div
                                            style={{
                                                fontSize: '0.75rem',
                                                fontWeight: 800,
                                                color: accentColor,
                                                marginBottom: '0.35rem',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: 5,
                                            }}
                                        >
                                            <Trophy size={14} /> Live Party Leaderboard
                                        </div>
                                        {activeGame.leaderboard.slice(0, 5).map((p, idx) => (
                                            <div
                                                key={p.playerKey}
                                                style={{
                                                    display: 'flex',
                                                    justifyContent: 'space-between',
                                                    fontSize: '0.82rem',
                                                    padding: '2px 0',
                                                    color: primaryText,
                                                    fontWeight: idx === 0 ? 800 : 600,
                                                }}
                                            >
                                                <span>
                                                    {idx === 0 ? '🥇 ' : idx === 1 ? '🥈 ' : idx === 2 ? '🥉 ' : `${idx + 1}. `}
                                                    {p.team === 'kids' ? '🧒 ' : p.team === 'parents' ? '🧑 ' : ''}
                                                    {p.displayName}
                                                </span>
                                                <span>{p.score} pts</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </>
                        );
                    })()}

                    {/* ---------------- 3. LUCKY WHEEL / DARE SPINNER ---------------- */}
                    {activeGame.gameType === 'wheel' && (
                        <div style={{ textAlign: 'center' }}>
                            {renderWheelSvg(activeGame.state?.segments || [])}

                            {activeGame.state?.lastSpin && !isWheelSpinning && (
                                <div
                                    style={{
                                        margin: '0.75rem auto 0',
                                        padding: '0.7rem 0.95rem',
                                        borderRadius: 14,
                                        background: 'rgba(250, 204, 21, 0.16)',
                                        border: '1px solid rgba(250, 204, 21, 0.45)',
                                    }}
                                >
                                    <div
                                        style={{
                                            fontSize: '0.72rem',
                                            fontWeight: 800,
                                            textTransform: 'uppercase',
                                            color: '#facc15',
                                        }}
                                    >
                                        🎉 Wheel Landed On
                                    </div>
                                    <div
                                        style={{
                                            fontSize: '1.1rem',
                                            fontWeight: 900,
                                            color: primaryText,
                                            marginTop: 2,
                                        }}
                                    >
                                        {activeGame.state.lastSpin.winnerLabel}
                                    </div>
                                </div>
                            )}
                            {isWheelSpinning && (
                                <div
                                    style={{
                                        marginTop: '0.75rem',
                                        fontSize: '0.88rem',
                                        fontWeight: 800,
                                        color: '#facc15',
                                    }}
                                >
                                    🎡 Spinning the wheel…
                                </div>
                            )}

                            {isHost && (
                                <button
                                    type="button"
                                    disabled={busyAction}
                                    onClick={() => handleHostAction('spin_wheel')}
                                    style={{
                                        marginTop: '0.85rem',
                                        width: '100%',
                                        minHeight: 48,
                                        borderRadius: 13,
                                        border: 'none',
                                        background: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
                                        color: '#ffffff',
                                        fontWeight: 900,
                                        fontSize: '0.96rem',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: 8,
                                    }}
                                >
                                    <RotateCw size={17} /> Spin the Wheel!
                                </button>
                            )}
                        </div>
                    )}

                    {/* Host Pause-to-Switch & End Round Controls */}
                    {isHost && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                            <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => handleHostAction('shelve_game')}
                                style={{
                                    minHeight: 36,
                                    padding: '0.35rem 0.75rem',
                                    borderRadius: 9,
                                    border: '1px solid rgba(245, 158, 11, 0.45)',
                                    background: 'rgba(245, 158, 11, 0.15)',
                                    color: '#fde68a',
                                    fontSize: '0.76rem',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                }}
                            >
                                <Pause size={13} /> Pause &amp; Switch Game
                            </button>

                            <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => handleHostAction('finish')}
                                style={{
                                    minHeight: 36,
                                    padding: '0.35rem 0.75rem',
                                    borderRadius: 9,
                                    border: '1px solid rgba(239, 68, 68, 0.38)',
                                    background: 'rgba(239, 68, 68, 0.12)',
                                    color: '#fca5a5',
                                    fontSize: '0.76rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                }}
                            >
                                End Current Game
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* Finished Game Podium Summary for Guests */}
            {!isHost && activeGame && activeGame.status === 'finished' && (
                <div
                    style={{
                        padding: '0.95rem',
                        borderRadius: 16,
                        border: `1px solid ${borderColor}`,
                        background: 'rgba(128,128,128,0.1)',
                        textAlign: 'center',
                    }}
                >
                    <div style={{ fontWeight: 800, color: primaryText, marginBottom: '0.35rem' }}>
                        🏁 {activeGame.title} — Round Complete!
                    </div>
                    {activeGame.state?.teamMode === 'kids_vs_parents' &&
                        activeGame.state?.teamStandings && (
                            <div
                                style={{
                                    fontSize: '0.92rem',
                                    fontWeight: 900,
                                    color: '#fde047',
                                    marginBottom: '0.35rem',
                                }}
                            >
                                {activeGame.state.teamStandings.leader === 'kids'
                                    ? `🏆 TEAM KIDS WIN! (${activeGame.state.teamStandings.kids.avgScore} vs ${activeGame.state.teamStandings.parents.avgScore} avg pts)`
                                    : activeGame.state.teamStandings.leader === 'parents'
                                      ? `🏆 TEAM PARENTS WIN! (${activeGame.state.teamStandings.parents.avgScore} vs ${activeGame.state.teamStandings.kids.avgScore} avg pts)`
                                      : `🤝 EPIC TIE! (${activeGame.state.teamStandings.kids.avgScore} avg pts each)`}
                            </div>
                        )}
                    {activeGame.leaderboard?.length > 0 && (
                        <div style={{ fontSize: '0.84rem', color: secondaryText }}>
                            Top Winners:{' '}
                            {activeGame.leaderboard
                                .slice(0, 3)
                                .map((p, i) => `${['🥇', '🥈', '🥉'][i]} ${p.displayName}`)
                                .join('  •  ')}
                        </div>
                    )}
                </div>
            )}

            {/* ================================================================ */}
            {/* HOST GAME LAUNCHER TABS ($0 TAMBOLA, TRIVIA PACKS & LUCKY WHEEL) */}
            {/* ================================================================ */}
            {isHost && (
                <div>
                    <div
                        role="tablist"
                        aria-label="Choose a party game to host"
                        className="party-games-tablist"
                    >
                        {[
                            { id: 'tambola', label: '🎟️ Tambola ($0)' },
                            { id: 'trivia', label: '🧠 Trivia Quiz' },
                            { id: 'wheel', label: '🎡 Lucky Wheel ($0)' },
                        ].map((t) => {
                            const hasPaused = pausedGames.some((pg) => pg.gameType === t.id);
                            return (
                                <button
                                    key={t.id}
                                    id={`${uid}-tab-${t.id}`}
                                    type="button"
                                    role="tab"
                                    aria-selected={launcherTab === t.id}
                                    className="party-games-tab"
                                    onClick={() => handleSwitchLauncherTab(t.id)}
                                >
                                    {t.label}
                                    {hasPaused ? ' ⏸️' : ''}
                                </button>
                            );
                        })}
                    </div>

                    {liveGame && liveGame.gameType !== launcherTab && (
                        <div
                            style={{
                                marginBottom: '0.6rem',
                                padding: '0.55rem 0.75rem',
                                borderRadius: 10,
                                background: 'rgba(16, 185, 129, 0.12)',
                                border: '1px solid rgba(16, 185, 129, 0.35)',
                                color: '#a7f3d0',
                                fontSize: '0.77rem',
                                fontWeight: 700,
                            }}
                        >
                            💡 Starting a game here will keep your unfinished <strong>{liveGame.title}</strong> paused &amp; saved so you can resume all tickets anytime!
                        </div>
                    )}

                    {/* Panel 1: Tambola Setup */}
                    <div
                        role="tabpanel"
                        aria-labelledby={`${uid}-tab-tambola`}
                        hidden={launcherTab !== 'tambola'}
                    >
                        <div className="party-games-panel-inner">
                            {pausedGames
                                .filter((pg) => pg.gameType === 'tambola')
                                .map((pg) => (
                                    <button
                                        key={pg.id}
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() => handleHostAction('resume_game', pg.id)}
                                        style={{
                                            minHeight: 46,
                                            borderRadius: 12,
                                            border: 'none',
                                            background: 'linear-gradient(135deg, #10b981, #059669)',
                                            color: '#ffffff',
                                            fontWeight: 900,
                                            fontSize: '0.88rem',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        ▶️ Resume Unfinished Tambola ({pg.state?.calledNumbers?.length || 0}/90 called • {pg.playerCount || 0} tickets)
                                    </button>
                                ))}
                            <div style={{ fontSize: '0.83rem', color: '#cbd5e1', lineHeight: 1.45 }}>
                                Every guest gets an authentic <strong>3×9 Indian Tambola ticket</strong> on their phone. Prizes are auto-verified instantly — zero paper, pens, or bogey disputes!
                            </div>
                            <div className="tambola-prizes-grid">
                                {DEFAULT_PRIZES.map((p) => {
                                    const checked = selectedPrizes.includes(p.key);
                                    return (
                                        <label
                                            key={p.key}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: 7,
                                                padding: '0.45rem 0.6rem',
                                                borderRadius: 10,
                                                background: 'rgba(255,255,255,0.05)',
                                                border: '1px solid rgba(255,255,255,0.1)',
                                                fontSize: '0.78rem',
                                                color: '#e2e8f0',
                                                cursor: 'pointer',
                                            }}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={(e) => {
                                                    if (e.target.checked) {
                                                        setSelectedPrizes([...selectedPrizes, p.key]);
                                                    } else if (selectedPrizes.length > 1) {
                                                        setSelectedPrizes(
                                                            selectedPrizes.filter((k) => k !== p.key)
                                                        );
                                                    }
                                                }}
                                            />
                                            <span>{p.label}</span>
                                        </label>
                                    );
                                })}
                            </div>
                            <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => handleLaunchGame('tambola')}
                                style={{
                                    minHeight: 46,
                                    borderRadius: 12,
                                    border: 'none',
                                    background: 'linear-gradient(135deg, #f59e0b, #d97706)',
                                    color: '#1c0903',
                                    fontWeight: 900,
                                    fontSize: '0.9rem',
                                    cursor: 'pointer',
                                }}
                            >
                                🎟️ Start New Live Tambola Round
                            </button>
                        </div>
                    </div>

                    {/* Panel 2: Trivia Setup */}
                    <div
                        role="tabpanel"
                        aria-labelledby={`${uid}-tab-trivia`}
                        hidden={launcherTab !== 'trivia'}
                    >
                        <div className="party-games-panel-inner">
                            {pausedGames
                                .filter((pg) => pg.gameType === 'trivia')
                                .map((pg) => (
                                    <button
                                        key={pg.id}
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() => handleHostAction('resume_game', pg.id)}
                                        style={{
                                            minHeight: 46,
                                            borderRadius: 12,
                                            border: 'none',
                                            background: 'linear-gradient(135deg, #10b981, #059669)',
                                            color: '#ffffff',
                                            fontWeight: 900,
                                            fontSize: '0.88rem',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        ▶️ Resume Unfinished Quiz (Q{Math.min((pg.state?.currentQuestionIndex ?? 0) + 1, pg.state?.totalQuestions || 1)}/{pg.state?.totalQuestions || 0} • {pg.playerCount || 0} players)
                                    </button>
                                ))}
                            <div>
                                <label
                                    htmlFor={`${uid}-pack`}
                                    style={{
                                        display: 'block',
                                        fontSize: '0.78rem',
                                        fontWeight: 700,
                                        color: '#cbd5e1',
                                        marginBottom: 5,
                                    }}
                                >
                                    Pick a Built-In Free Quiz Pack ($0)
                                </label>
                                <select
                                    id={`${uid}-pack`}
                                    value={selectedPackId}
                                    onChange={(e) => handleSelectTriviaPack(e.target.value)}
                                    style={{
                                        width: '100%',
                                        minHeight: 42,
                                        padding: '0.45rem 0.7rem',
                                        borderRadius: 10,
                                        border: '1px solid rgba(255,255,255,0.18)',
                                        background: '#0f172a',
                                        color: '#f8fafc',
                                        font: 'inherit',
                                        fontSize: '0.85rem',
                                    }}
                                >
                                    {catalog.triviaPacks.map((p) => (
                                        <option key={p.id} value={p.id}>
                                            {p.name} ({p.questionCount} Qs — Free)
                                        </option>
                                    ))}
                                    <option value="custom">✏️ Custom / AI-Drafted Quiz</option>
                                </select>
                            </div>

                            {/* Kids vs. Parents Battle Mode vs Solo Leaderboard Toggle */}
                            <div>
                                <div
                                    style={{
                                        fontSize: '0.76rem',
                                        fontWeight: 700,
                                        color: '#cbd5e1',
                                        marginBottom: 5,
                                    }}
                                >
                                    Play Style (Zero awkward pairing — 1 phone per family friendly!)
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem' }}>
                                    <button
                                        type="button"
                                        onClick={() => setTriviaTeamMode('kids_vs_parents')}
                                        style={{
                                            minHeight: 42,
                                            padding: '0.4rem 0.6rem',
                                            borderRadius: 10,
                                            border:
                                                triviaTeamMode === 'kids_vs_parents'
                                                    ? '1.5px solid #f472b6'
                                                    : '1px solid rgba(255,255,255,0.14)',
                                            background:
                                                triviaTeamMode === 'kids_vs_parents'
                                                    ? 'linear-gradient(135deg, rgba(236,72,153,0.24), rgba(99,102,241,0.24))'
                                                    : 'rgba(255,255,255,0.04)',
                                            color: '#f8fafc',
                                            fontWeight: 800,
                                            fontSize: '0.78rem',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        ⚡ Kids vs. Parents
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setTriviaTeamMode('solo')}
                                        style={{
                                            minHeight: 42,
                                            padding: '0.4rem 0.6rem',
                                            borderRadius: 10,
                                            border:
                                                triviaTeamMode === 'solo'
                                                    ? '1.5px solid #818cf8'
                                                    : '1px solid rgba(255,255,255,0.14)',
                                            background:
                                                triviaTeamMode === 'solo'
                                                    ? 'rgba(99, 102, 241, 0.22)'
                                                    : 'rgba(255,255,255,0.04)',
                                            color: '#f8fafc',
                                            fontWeight: 800,
                                            fontSize: '0.78rem',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        🏆 Everyone Solo
                                    </button>
                                </div>
                            </div>

                            {/* 🎂 30-Second Birthday Star Quick-Fill Builder ($0, Zero AI Credits Needed!) */}
                            {selectedPackId === 'birthday_star_template' && (
                                <div
                                    style={{
                                        padding: '0.75rem',
                                        borderRadius: 12,
                                        background: 'rgba(245, 158, 11, 0.1)',
                                        border: '1px solid rgba(245, 158, 11, 0.35)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '0.5rem',
                                    }}
                                >
                                    <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#fde68a' }}>
                                        🎂 30-Second Birthday Star Personalizer ($0)
                                    </div>
                                    <div
                                        style={{
                                            display: 'grid',
                                            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                                            gap: '0.45rem',
                                        }}
                                    >
                                        <input
                                            type="text"
                                            aria-label="Birthday Star Name"
                                            placeholder="Star's Name (e.g. Avy)"
                                            value={starProfile.name}
                                            onChange={(e) =>
                                                setStarProfile({ ...starProfile, name: e.target.value })
                                            }
                                            style={{
                                                minHeight: 36,
                                                padding: '4px 8px',
                                                borderRadius: 8,
                                                border: '1px solid rgba(255,255,255,0.16)',
                                                background: '#0f172a',
                                                color: '#f8fafc',
                                                fontSize: '0.78rem',
                                            }}
                                        />
                                        <input
                                            type="text"
                                            aria-label="Turning Age"
                                            placeholder="Turning Age (e.g. 10)"
                                            value={starProfile.age}
                                            onChange={(e) =>
                                                setStarProfile({ ...starProfile, age: e.target.value })
                                            }
                                            style={{
                                                minHeight: 36,
                                                padding: '4px 8px',
                                                borderRadius: 8,
                                                border: '1px solid rgba(255,255,255,0.16)',
                                                background: '#0f172a',
                                                color: '#f8fafc',
                                                fontSize: '0.78rem',
                                            }}
                                        />
                                        <input
                                            type="text"
                                            aria-label="Favorite Sport or Hobby"
                                            placeholder="Fav Sport/Hobby (Soccer)"
                                            value={starProfile.sport}
                                            onChange={(e) =>
                                                setStarProfile({ ...starProfile, sport: e.target.value })
                                            }
                                            style={{
                                                minHeight: 36,
                                                padding: '4px 8px',
                                                borderRadius: 8,
                                                border: '1px solid rgba(255,255,255,0.16)',
                                                background: '#0f172a',
                                                color: '#f8fafc',
                                                fontSize: '0.78rem',
                                            }}
                                        />
                                        <input
                                            type="text"
                                            aria-label="Favorite Food"
                                            placeholder="Fav Food (Pizza)"
                                            value={starProfile.food}
                                            onChange={(e) =>
                                                setStarProfile({ ...starProfile, food: e.target.value })
                                            }
                                            style={{
                                                minHeight: 36,
                                                padding: '4px 8px',
                                                borderRadius: 8,
                                                border: '1px solid rgba(255,255,255,0.16)',
                                                background: '#0f172a',
                                                color: '#f8fafc',
                                                fontSize: '0.78rem',
                                            }}
                                        />
                                        <input
                                            type="text"
                                            aria-label="Favorite Hero or Player"
                                            placeholder="Fav Hero/Player (Messi)"
                                            value={starProfile.hero}
                                            onChange={(e) =>
                                                setStarProfile({ ...starProfile, hero: e.target.value })
                                            }
                                            style={{
                                                minHeight: 36,
                                                padding: '4px 8px',
                                                borderRadius: 8,
                                                border: '1px solid rgba(255,255,255,0.16)',
                                                background: '#0f172a',
                                                color: '#f8fafc',
                                                fontSize: '0.78rem',
                                            }}
                                        />
                                        <input
                                            type="text"
                                            aria-label="Dream Superpower"
                                            placeholder="Superpower (Super Speed)"
                                            value={starProfile.superpower}
                                            onChange={(e) =>
                                                setStarProfile({ ...starProfile, superpower: e.target.value })
                                            }
                                            style={{
                                                minHeight: 36,
                                                padding: '4px 8px',
                                                borderRadius: 8,
                                                border: '1px solid rgba(255,255,255,0.16)',
                                                background: '#0f172a',
                                                color: '#f8fafc',
                                                fontSize: '0.78rem',
                                            }}
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleBuildBirthdayStarQuestions}
                                        style={{
                                            minHeight: 38,
                                            borderRadius: 9,
                                            border: 'none',
                                            background: 'linear-gradient(135deg, #f59e0b, #d97706)',
                                            color: '#1c0903',
                                            fontWeight: 900,
                                            fontSize: '0.8rem',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        ✨ Personalize 6 Birthday Questions
                                    </button>
                                </div>
                            )}

                            {/* Optional 1-Tap AI Custom Topic Drafter */}
                            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                                <input
                                    type="text"
                                    aria-label="Custom AI trivia topic"
                                    placeholder="Optional custom topic (e.g. Avy's 10th Soccer Trivia)"
                                    value={aiTopic}
                                    onChange={(e) => setAiTopic(e.target.value)}
                                    style={{
                                        flex: '1 1 190px',
                                        minHeight: 40,
                                        padding: '0.4rem 0.7rem',
                                        borderRadius: 10,
                                        border: '1px solid rgba(255,255,255,0.16)',
                                        background: 'rgba(15,23,42,0.8)',
                                        color: '#f8fafc',
                                        fontSize: '0.83rem',
                                    }}
                                />
                                <button
                                    type="button"
                                    disabled={aiDrafting}
                                    onClick={handleAiDraftTrivia}
                                    style={{
                                        minHeight: 40,
                                        padding: '0.4rem 0.8rem',
                                        borderRadius: 10,
                                        border: '1px solid rgba(168, 85, 247, 0.45)',
                                        background: 'rgba(168, 85, 247, 0.2)',
                                        color: '#e9d5ff',
                                        fontWeight: 800,
                                        fontSize: '0.8rem',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 5,
                                    }}
                                >
                                    <Sparkles size={14} />
                                    {aiDrafting ? 'Drafting…' : 'AI Draft 6 Qs'}
                                </button>
                            </div>

                            {/* Quick Question Editor */}
                            <details>
                                <summary
                                    style={{
                                        fontSize: '0.78rem',
                                        fontWeight: 700,
                                        color: '#a5b4fc',
                                        cursor: 'pointer',
                                    }}
                                >
                                    ✏️ View / Customize Questions ({triviaQuestions.length} ready)
                                </summary>
                                <div
                                    style={{
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '0.6rem',
                                        marginTop: '0.6rem',
                                        maxHeight: 260,
                                        overflowY: 'auto',
                                    }}
                                >
                                    {triviaQuestions.map((q, qi) => (
                                        <div
                                            key={qi}
                                            style={{
                                                padding: '0.55rem',
                                                borderRadius: 10,
                                                background: 'rgba(255,255,255,0.04)',
                                                border: '1px solid rgba(255,255,255,0.1)',
                                            }}
                                        >
                                            <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                                                <input
                                                    type="text"
                                                    value={q.question}
                                                    onChange={(e) => {
                                                        const next = [...triviaQuestions];
                                                        next[qi] = { ...next[qi], question: e.target.value };
                                                        setTriviaQuestions(next);
                                                    }}
                                                    style={{
                                                        flex: 1,
                                                        padding: '5px 8px',
                                                        borderRadius: 7,
                                                        border: '1px solid rgba(255,255,255,0.14)',
                                                        background: '#0f172a',
                                                        color: '#f8fafc',
                                                        fontSize: '0.8rem',
                                                    }}
                                                />
                                                {triviaQuestions.length > 1 && (
                                                    <button
                                                        type="button"
                                                        aria-label="Remove question"
                                                        onClick={() =>
                                                            setTriviaQuestions(
                                                                triviaQuestions.filter((_, idx) => idx !== qi)
                                                            )
                                                        }
                                                        style={{
                                                            background: 'transparent',
                                                            border: 'none',
                                                            color: '#f87171',
                                                            cursor: 'pointer',
                                                        }}
                                                    >
                                                        <Trash2 size={15} />
                                                    </button>
                                                )}
                                            </div>
                                            <div
                                                style={{
                                                    display: 'grid',
                                                    gridTemplateColumns: '1fr 1fr',
                                                    gap: 4,
                                                }}
                                            >
                                                {(q.options || []).map((opt, oi) => (
                                                    <label
                                                        key={oi}
                                                        style={{
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: 4,
                                                            fontSize: '0.75rem',
                                                        }}
                                                    >
                                                        <input
                                                            type="radio"
                                                            name={`correct-${uid}-${qi}`}
                                                            checked={q.correctIndex === oi}
                                                            onChange={() => {
                                                                const next = [...triviaQuestions];
                                                                next[qi] = { ...next[qi], correctIndex: oi };
                                                                setTriviaQuestions(next);
                                                            }}
                                                        />
                                                        <input
                                                            type="text"
                                                            value={opt}
                                                            onChange={(e) => {
                                                                const next = [...triviaQuestions];
                                                                const nextOpts = [...next[qi].options];
                                                                nextOpts[oi] = e.target.value;
                                                                next[qi] = { ...next[qi], options: nextOpts };
                                                                setTriviaQuestions(next);
                                                            }}
                                                            style={{
                                                                width: '100%',
                                                                padding: '3px 6px',
                                                                borderRadius: 6,
                                                                border: '1px solid rgba(255,255,255,0.12)',
                                                                background: '#0f172a',
                                                                color: '#e2e8f0',
                                                                fontSize: '0.75rem',
                                                            }}
                                                        />
                                                    </label>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setTriviaQuestions([
                                                ...triviaQuestions,
                                                {
                                                    question: "What is the birthday star's favorite food?",
                                                    options: ['Pizza', 'Pasta', 'Tacos', 'Biryani'],
                                                    correctIndex: 0,
                                                },
                                            ])
                                        }
                                        style={{
                                            minHeight: 36,
                                            borderRadius: 8,
                                            border: '1px dashed rgba(255,255,255,0.22)',
                                            background: 'transparent',
                                            color: '#cbd5e1',
                                            fontSize: '0.78rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: 5,
                                        }}
                                    >
                                        <Plus size={14} /> Add Personal Question
                                    </button>
                                </div>
                            </details>

                            <button
                                type="button"
                                disabled={busyAction || triviaQuestions.length === 0}
                                onClick={() => handleLaunchGame('trivia')}
                                style={{
                                    minHeight: 46,
                                    borderRadius: 12,
                                    border: 'none',
                                    background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                                    color: '#ffffff',
                                    fontWeight: 900,
                                    fontSize: '0.9rem',
                                    cursor: 'pointer',
                                }}
                            >
                                🧠 Launch Live Party Trivia
                            </button>
                        </div>
                    </div>

                    {/* Panel 3: Lucky Wheel Setup */}
                    <div
                        role="tabpanel"
                        aria-labelledby={`${uid}-tab-wheel`}
                        hidden={launcherTab !== 'wheel'}
                    >
                        <div className="party-games-panel-inner">
                            {pausedGames
                                .filter((pg) => pg.gameType === 'wheel')
                                .map((pg) => (
                                    <button
                                        key={pg.id}
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() => handleHostAction('resume_game', pg.id)}
                                        style={{
                                            minHeight: 46,
                                            borderRadius: 12,
                                            border: 'none',
                                            background: 'linear-gradient(135deg, #10b981, #059669)',
                                            color: '#ffffff',
                                            fontWeight: 900,
                                            fontSize: '0.88rem',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        ▶️ Resume Unfinished Lucky Wheel ({pg.state?.segments?.length || 0} slices left)
                                    </button>
                                ))}
                            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                <button
                                    type="button"
                                    onClick={() => setWheelMode('guests')}
                                    style={{
                                        flex: 1,
                                        minHeight: 40,
                                        borderRadius: 10,
                                        border:
                                            wheelMode === 'guests'
                                                ? '1.5px solid #ec4899'
                                                : '1px solid rgba(255,255,255,0.14)',
                                        background:
                                            wheelMode === 'guests'
                                                ? 'rgba(236, 72, 153, 0.2)'
                                                : 'rgba(255,255,255,0.04)',
                                        color: '#f8fafc',
                                        fontWeight: 700,
                                        fontSize: '0.8rem',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <Users size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                                    RSVP Guests Raffle
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setWheelMode('dares')}
                                    style={{
                                        flex: 1,
                                        minHeight: 40,
                                        borderRadius: 10,
                                        border:
                                            wheelMode === 'dares'
                                                ? '1.5px solid #ec4899'
                                                : '1px solid rgba(255,255,255,0.14)',
                                        background:
                                            wheelMode === 'dares'
                                                ? 'rgba(236, 72, 153, 0.2)'
                                                : 'rgba(255,255,255,0.04)',
                                        color: '#f8fafc',
                                        fontWeight: 700,
                                        fontSize: '0.8rem',
                                        cursor: 'pointer',
                                    }}
                                >
                                    🕺 Fun Party Dares
                                </button>
                            </div>

                            <label
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    fontSize: '0.8rem',
                                    color: '#cbd5e1',
                                    cursor: 'pointer',
                                }}
                            >
                                <input
                                    type="checkbox"
                                    checked={removeWinnerOnSpin}
                                    onChange={(e) => setRemoveWinnerOnSpin(e.target.checked)}
                                />
                                <span>Remove winner before next spin (great for multiple prizes)</span>
                            </label>

                            <textarea
                                rows={2}
                                placeholder="Optional: custom wheel items (one per line — leave blank to auto-use RSVP'd guests or built-in dares)"
                                value={customWheelText}
                                onChange={(e) => setCustomWheelText(e.target.value)}
                                style={{
                                    width: '100%',
                                    padding: '0.5rem 0.7rem',
                                    borderRadius: 10,
                                    border: '1px solid rgba(255,255,255,0.15)',
                                    background: '#0f172a',
                                    color: '#f8fafc',
                                    fontSize: '0.8rem',
                                    resize: 'vertical',
                                }}
                            />

                            <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => handleLaunchGame('wheel')}
                                style={{
                                    minHeight: 46,
                                    borderRadius: 12,
                                    border: 'none',
                                    background: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
                                    color: '#ffffff',
                                    fontWeight: 900,
                                    fontSize: '0.9rem',
                                    cursor: 'pointer',
                                }}
                            >
                                🎡 Open Live Lucky Wheel
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {loading && isHost && games.length === 0 && (
                <div style={{ fontSize: '0.8rem', color: secondaryText }}>Loading games studio…</div>
            )}
        </section>
    );
};

export default PartyGamesArena;
