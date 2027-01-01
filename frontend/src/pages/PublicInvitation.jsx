import React, { useState, useEffect, useId, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation, Link } from 'react-router-dom';
import confetti from 'canvas-confetti';
import { useApp } from '../context/AppContext';
import { FEATURES } from '../config/features';
import GalleryTab from '../components/tabs/GalleryTab';
import PartyPhotoAlbum from '../components/PartyPhotoAlbum';
import PartyGamesArena from '../components/PartyGamesArena';
import QRGenerator from '../components/QRGenerator';
import API_URL from '../config/api';
import {
    getInviteTheme,
    parseLocalEventDate,
    formatEventTimeRange,
    buildGoogleCalendarUrl,
    downloadIcsCalendarFile,
} from '../utils/inviteThemes';
import {
    KID_AGE_GROUPS,
    SPECIAL_DIET_TAGS,
    getGuestPartySplit,
} from '../utils/guestBreakdownUtils';
import {
    Calendar,
    Clock,
    MapPin,
    Loader,
    ArrowLeft,
    Sparkles,
    Image as ImageIcon,
    X,
    Music,
    Utensils,
    Users,
    Download,
    CheckCircle2,
    Edit3,
    Camera,
} from 'lucide-react';
import './PublicInvitation.css';

const DIETARY_PRESETS = SPECIAL_DIET_TAGS;

const PARTICLE_SLOTS = [
    { top: '7%', left: '8%', delay: '0s' },
    { top: '14%', right: '9%', delay: '1.8s' },
    { top: '38%', left: '5%', delay: '3.2s' },
    { top: '52%', right: '7%', delay: '0.9s' },
    { top: '76%', left: '10%', delay: '2.5s' },
    { top: '84%', right: '11%', delay: '4.1s' },
];

function getVenue(event) {
    if (!event) return null;
    const v = event.venue || event.data?.venue || null;
    const name = (v?.name || '').trim();
    const rawAddress = (v?.address || event.location || '').trim();
    const parts = rawAddress.split(',').map((p) => p.trim()).filter(Boolean);
    const address = parts
        .filter((part, idx) => idx === 0 || part.toLowerCase() !== parts[idx - 1].toLowerCase())
        .join(', ');
    if (!name && !address) return null;
    if (name && address.toLowerCase().startsWith(name.toLowerCase())) return { name: '', address };
    return { name, address };
}

function fireCelebrationConfetti() {
    try {
        if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            return;
        }
        confetti({
            particleCount: 70,
            spread: 68,
            origin: { y: 0.65 },
        });
    } catch {
        // Ignore in headless/jsdom environments
    }
}

function resolveInviteTabFromHash(hash) {
    const clean = String(hash || '').toLowerCase();
    if (clean === '#games' || clean === '#game') return 'games';
    if (clean === '#photos' || clean === '#photo') return 'photos';
    if (clean === '#guests' || clean === '#whos-coming') return 'guests';
    return 'rsvp';
}

const PublicInvitation = () => {
    const { id } = useParams();
    const [searchParams, setSearchParams] = useSearchParams();
    const location = useLocation();
    const urlGuestId = searchParams.get('guest');
    const uid = useId();
    const rsvpSectionRef = useRef(null);
    const tabButtonRefs = useRef({});

    const navigate = useNavigate();
    const { fetchPublicEvent, submitPublicRSVP } = useApp();

    const [activeTab, setActiveTab] = useState(() =>
        resolveInviteTabFromHash(
            location?.hash || (typeof window !== 'undefined' ? window.location.hash : '')
        )
    );
    const [liveGameInfo, setLiveGameInfo] = useState({
        hasLiveGame: false,
        hasPausedGame: false,
        activeTitle: null,
        playerCount: 0,
        status: null,
    });

    const selectInviteTab = useCallback((nextTabId) => {
        setActiveTab(nextTabId);
        if (typeof window !== 'undefined' && window.history?.replaceState) {
            const url = new URL(window.location.href);
            url.hash = nextTabId === 'rsvp' ? '' : `#${nextTabId}`;
            window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
        }
    }, []);

    useEffect(() => {
        if (location?.hash) {
            setActiveTab(resolveInviteTabFromHash(location.hash));
        }
    }, [location?.hash]);

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const onHashChange = () => {
            setActiveTab(resolveInviteTabFromHash(window.location.hash));
        };
        window.addEventListener('hashchange', onHashChange);
        return () => window.removeEventListener('hashchange', onHashChange);
    }, []);

    const [event, setEvent] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [guest, setGuest] = useState(null);
    const [guestToken, setGuestToken] = useState(null);
    const [showGallery, setShowGallery] = useState(false);

    // Interactive RSVP form state (Adults + Kids + Kids Age Groups + Veg/Non-Veg + Allergies)
    const [selectedChoice, setSelectedChoice] = useState(null); // 'going' | 'maybe' | 'declined'
    const [guestName, setGuestName] = useState('');
    const [guestPhone, setGuestPhone] = useState('');
    const [adultsCount, setAdultsCount] = useState(1);
    const [kidsCount, setKidsCount] = useState(0);
    const [kidsAges, setKidsAges] = useState([]); // Array of age bracket keys ('0-4' | '5-9' | '10-13' | '14-17')
    const [foodMode, setFoodMode] = useState(''); // '' | 'veg' | 'non_veg' | 'mixed'
    const [vegCount, setVegCount] = useState(1);
    const [dietary, setDietary] = useState('None');
    const [guestNote, setGuestNote] = useState('');
    const [songRequest, setSongRequest] = useState('');
    const [bringingItem, setBringingItem] = useState('');

    const partySize = Math.max(1, adultsCount + kidsCount);

    const updateKidsCountWithAges = (nextKids) => {
        const clamped = Math.min(10, Math.max(0, nextKids));
        setKidsCount(clamped);
        setKidsAges((prev) => {
            if (clamped === 0) return [];
            const next = prev.slice(0, clamped);
            while (next.length < clamped) {
                next.push(next[next.length - 1] || '5-9');
            }
            return next;
        });
        const nextTotal = adultsCount + clamped;
        if (foodMode === 'veg') {
            setVegCount(nextTotal);
        } else if (foodMode === 'non_veg') {
            setVegCount(0);
        } else if (foodMode === 'mixed') {
            setVegCount((v) => Math.min(nextTotal, Math.max(0, v)));
        }
    };

    const updateAdultsCountWithFood = (nextAdults) => {
        const clamped = Math.min(15, Math.max(1, nextAdults));
        setAdultsCount(clamped);
        const nextTotal = clamped + kidsCount;
        if (foodMode === 'veg') {
            setVegCount(nextTotal);
        } else if (foodMode === 'non_veg') {
            setVegCount(0);
        } else if (foodMode === 'mixed') {
            setVegCount((v) => Math.min(nextTotal, Math.max(0, v)));
        }
    };

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [feedbackBanner, setFeedbackBanner] = useState('');
    const [formError, setFormError] = useState('');
    const [editingExtras, setEditingExtras] = useState(false);
    const [forceNewGuest, setForceNewGuest] = useState(false);

    useEffect(() => {
        if (!feedbackBanner) return undefined;
        const t = setTimeout(() => setFeedbackBanner(''), 5500);
        return () => clearTimeout(t);
    }, [feedbackBanner]);

    useEffect(() => {
        if (!formError) return undefined;
        const t = setTimeout(() => setFormError(''), 5500);
        return () => clearTimeout(t);
    }, [formError]);

    const storageKey = `hosteze_rsvp_guest_${id}`;
    const tokenStorageKey = `hosteze_rsvp_token_${id}`;

    useEffect(() => {
        loadEvent();
    }, [id, urlGuestId]);

    const hydrateGuestForm = (g) => {
        if (!g) return;
        const resolvedStatus =
            g.rsvp_status || (g.rsvp === true ? 'going' : g.rsvp === false ? 'declined' : null);
        const split = getGuestPartySplit(g);
        setSelectedChoice(resolvedStatus);
        setGuestName(g.name || '');
        setGuestPhone(g.phone || '');
        setAdultsCount(Math.max(1, split.adults || 1));
        setKidsCount(Math.max(0, split.kids || 0));
        setKidsAges(
            split.kids > 0
                ? Array.from({ length: split.kids }, (_, idx) => split.kidsAges[idx] || '5-9')
                : []
        );
        if (split.hasFoodSplit) {
            if (split.veg === split.total && split.nonVeg === 0) {
                setFoodMode('veg');
                setVegCount(split.total);
            } else if (split.nonVeg === split.total && split.veg === 0) {
                setFoodMode('non_veg');
                setVegCount(0);
            } else {
                setFoodMode('mixed');
                setVegCount(split.veg);
            }
        } else {
            setFoodMode('');
            setVegCount(1);
        }
        setDietary(split.specialDiet || 'None');
        setGuestNote(g.guest_note || '');
        setSongRequest(g.song_request || '');
        setBringingItem(g.bringing_item || '');
    };

    const loadEvent = async () => {
        try {
            let effectiveGuestId = urlGuestId;
            if (typeof window !== 'undefined') {
                if (!effectiveGuestId) {
                    effectiveGuestId = window.localStorage?.getItem?.(storageKey) || null;
                }
                const cachedToken = window.localStorage?.getItem?.(tokenStorageKey) || null;
                if (cachedToken) {
                    setGuestToken(cachedToken);
                }
            }

            const eventData = await fetchPublicEvent(id, effectiveGuestId);
            setEvent(eventData);

            if (eventData.guestToken) {
                setGuestToken(eventData.guestToken);
                if (typeof window !== 'undefined') {
                    window.localStorage?.setItem?.(tokenStorageKey, eventData.guestToken);
                }
            }

            if (eventData.currentUserGuest) {
                setGuest(eventData.currentUserGuest);
                hydrateGuestForm(eventData.currentUserGuest);
                if (typeof window !== 'undefined' && eventData.currentUserGuest.id) {
                    window.localStorage?.setItem?.(storageKey, eventData.currentUserGuest.id);
                }
            }
        } catch (err) {
            setError('Event not found');
        } finally {
            setLoading(false);
        }
    };

    const submitRsvpPayload = async (choiceOverride = null) => {
        const activeChoice = choiceOverride || selectedChoice;
        if (!activeChoice) return;

        const qrEnabled = Boolean(
            (event?.inviteDesign || event?.data?.inviteDesign)?.guestPerks?.enableQrPass
        );
        const trimmedName = (guestName || guest?.name || '').trim();
        if (!guest && !trimmedName) {
            setFormError(
                qrEnabled
                    ? 'Please enter your name to claim your RSVP & QR pass.'
                    : 'Please enter your name to confirm your RSVP.'
            );
            return;
        }

        setIsSubmitting(true);
        setFormError('');
        try {
            const isDeclined = activeChoice === 'declined';
            const computedVeg =
                isDeclined || !foodMode
                    ? undefined
                    : foodMode === 'veg'
                      ? partySize
                      : foodMode === 'non_veg'
                        ? 0
                        : Math.min(partySize, Math.max(0, vegCount));
            const computedNonVeg =
                isDeclined || !foodMode ? undefined : Math.max(0, partySize - (computedVeg || 0));

            const foodLabel =
                foodMode === 'veg'
                    ? 'Vegetarian'
                    : foodMode === 'non_veg'
                      ? 'Non-Veg'
                      : foodMode === 'mixed'
                        ? `${computedVeg} Veg, ${computedNonVeg} Non-Veg`
                        : '';
            const specialLabel = dietary && dietary !== 'None' ? dietary : '';
            const combinedDietary =
                [foodLabel, specialLabel].filter(Boolean).join(' • ') || null;

            const payload = {
                guestId: !forceNewGuest && guest?.id && guestToken ? guest.id : undefined,
                guestToken: !forceNewGuest && guest?.id && guestToken ? guestToken : undefined,
                forceNewGuest: forceNewGuest || undefined,
                name: trimmedName || guest?.name,
                phone: guestPhone.trim() || guest?.phone || undefined,
                response: activeChoice,
                partySize: isDeclined ? 1 : partySize,
                adultsCount: isDeclined ? 1 : adultsCount,
                kidsCount: isDeclined ? 0 : kidsCount,
                kidsAges: isDeclined || kidsCount === 0 ? [] : kidsAges.slice(0, kidsCount),
                foodPreference: isDeclined ? undefined : foodMode || undefined,
                vegCount: computedVeg,
                nonVegCount: computedNonVeg,
                dietaryRestrictions: isDeclined ? null : combinedDietary,
                note: guestNote.trim() || null,
                songRequest: songRequest.trim() || null,
                bringingItem: bringingItem.trim() || null,
            };

            const res = await submitPublicRSVP(id, payload);
            if (res?.guestToken) {
                setGuestToken(res.guestToken);
                if (typeof window !== 'undefined') {
                    window.localStorage?.setItem?.(tokenStorageKey, res.guestToken);
                }
            }
            const savedGuest = res?.guest || {
                ...(guest || {}),
                id: guest?.id || Date.now().toString(),
                name: payload.name,
                phone: payload.phone,
                rsvp: activeChoice === 'going' ? true : activeChoice === 'declined' ? false : null,
                rsvp_status: activeChoice,
                expected_party_size: payload.partySize,
                adults_count: payload.adultsCount,
                kids_count: payload.kidsCount,
                kids_ages: payload.kidsAges,
                veg_count: payload.vegCount ?? null,
                non_veg_count: payload.nonVegCount ?? null,
                dietary_restrictions: payload.dietaryRestrictions,
                guest_note: payload.note,
                song_request: payload.songRequest,
                bringing_item: payload.bringingItem,
            };

            setGuest(savedGuest);
            hydrateGuestForm(savedGuest);
            setEditingExtras(false);
            setForceNewGuest(false);

            if (typeof window !== 'undefined' && savedGuest.id) {
                window.localStorage?.setItem?.(storageKey, savedGuest.id);
                if (!urlGuestId || forceNewGuest) {
                    const currentHash = window.location.hash || '';
                    navigate(`/invite/${id}?guest=${encodeURIComponent(savedGuest.id)}${currentHash}`, {
                        replace: true,
                    });
                }
            }

            if (activeChoice === 'going') {
                fireCelebrationConfetti();
                setFeedbackBanner(
                    qrEnabled
                        ? "🎉 You're on the list! Your check-in QR pass is ready below."
                        : "🎉 You're on the list! Can't wait to celebrate with you."
                );
            } else if (activeChoice === 'maybe') {
                setFeedbackBanner("✨ Marked as Maybe! Update anytime from this link.");
            } else {
                setFeedbackBanner("Thanks for letting the host know! Changed your mind? Update anytime.");
            }

            // Refresh live social proof counts & playlist
            const refreshed = await fetchPublicEvent(id, savedGuest.id).catch(() => null);
            if (refreshed) {
                setEvent(refreshed);
                if (refreshed.guestToken) {
                    setGuestToken(refreshed.guestToken);
                    if (typeof window !== 'undefined') {
                        window.localStorage?.setItem?.(tokenStorageKey, refreshed.guestToken);
                    }
                }
            }
        } catch (err) {
            setFormError(err.message || 'Could not save RSVP. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleChoiceClick = async (choice) => {
        setSelectedChoice(choice);
        setFormError('');
        // If this is a pre-invited guest link (?guest=...) who already has a name, 1-tap saves immediately!
        if (guest?.id && guest?.name && !editingExtras) {
            await submitRsvpPayload(choice);
        }
    };

    const handleFormSubmit = async (e) => {
        e.preventDefault();
        await submitRsvpPayload();
    };

    const handleExtrasQuickSave = async (e) => {
        e.preventDefault();
        if (!guest?.id) return;
        setIsSubmitting(true);
        setFormError('');
        try {
            const headers = { 'Content-Type': 'application/json' };
            if (guestToken) {
                headers['x-guest-token'] = guestToken;
            }
            const computedVeg = !foodMode
                ? null
                : foodMode === 'veg'
                  ? partySize
                  : foodMode === 'non_veg'
                    ? 0
                    : Math.min(partySize, Math.max(0, vegCount));
            const computedNonVeg = !foodMode
                ? null
                : Math.max(0, partySize - (computedVeg || 0));
            const foodLabel =
                foodMode === 'veg'
                    ? 'Vegetarian'
                    : foodMode === 'non_veg'
                      ? 'Non-Veg'
                      : foodMode === 'mixed'
                        ? `${computedVeg} Veg, ${computedNonVeg} Non-Veg`
                        : '';
            const specialLabel = dietary && dietary !== 'None' ? dietary : '';
            const combinedDietary =
                [foodLabel, specialLabel].filter(Boolean).join(' • ') || null;

            const res = await fetch(`${API_URL}/public/events/${id}/guests/${guest.id}/extras`, {
                method: 'PATCH',
                credentials: 'include',
                headers,
                body: JSON.stringify({
                    guestToken: guestToken || undefined,
                    partySize,
                    adultsCount,
                    kidsCount,
                    kidsAges: kidsCount > 0 ? kidsAges.slice(0, kidsCount) : [],
                    foodPreference: foodMode || 'unspecified',
                    vegCount: computedVeg,
                    nonVegCount: computedNonVeg,
                    dietaryRestrictions: combinedDietary,
                    note: guestNote.trim() || null,
                    songRequest: songRequest.trim() || null,
                    bringingItem: bringingItem.trim() || null,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to save preferences');

            setGuest(data.guest);
            setEditingExtras(false);
            setFeedbackBanner('✨ Preferences & party perks updated!');
            const refreshed = await fetchPublicEvent(id, guest.id).catch(() => null);
            if (refreshed) setEvent(refreshed);
        } catch (err) {
            setFormError(err.message);
        } finally {
            setIsSubmitting(false);
        }
    };

    if (loading) {
        return (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', background: '#090618' }}>
                <Loader size={44} style={{ color: '#a855f7', animation: 'spin 1s linear infinite' }} />
            </div>
        );
    }

    if (error && !event) {
        return (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: '2rem', textAlign: 'center', background: 'var(--bg-primary)' }}>
                <h1 style={{ fontSize: '1.875rem', fontWeight: 700, marginBottom: '0.75rem', color: 'var(--text-primary)' }}>Invitation Not Found</h1>
                <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>{error}</p>
                <button type="button" onClick={() => navigate('/')} className="btn btn-primary">
                    <ArrowLeft size={16} /> Go Home
                </button>
            </div>
        );
    }

    const design = event.inviteDesign || event.data?.inviteDesign || {};
    const theme = getInviteTheme(design.themeId);
    const perks = {
        allowOpenRsvp: design.guestPerks?.allowOpenRsvp !== false,
        askDietary: design.guestPerks?.askDietary !== false,
        enableSongRequests: design.guestPerks?.enableSongRequests !== false,
        enablePotluck: Boolean(design.guestPerks?.enablePotluck),
        showGuestWall: design.guestPerks?.showGuestWall !== false,
        enablePhotoWall: design.guestPerks?.enablePhotoWall !== false,
        enableQrPass: Boolean(design.guestPerks?.enableQrPass),
    };

    const venue = getVenue(event);
    const emojis = design.floatingEmojis?.length ? design.floatingEmojis : theme.emojis;
    const hasBackdrop = Boolean(design.backdropUrl);
    const socialProof = event.socialProof || {
        goingCount: 0,
        maybeCount: 0,
        attendees: [],
        playlist: [],
        potluckList: [],
    };

    const currentStatus =
        guest?.rsvp_status ||
        (guest?.rsvp === true ? 'going' : guest?.rsvp === false ? 'declined' : null);
    const hasCompletedRsvp = Boolean(guest?.id && currentStatus);

    const cardSurfaceStyle = {
        background: theme.cardBg,
        border: `1px solid ${theme.cardBorder}`,
        color: theme.textPrimary,
        fontFamily: theme.bodyFont,
    };

    const inputStyle = {
        background: theme.isLight ? 'rgba(255,255,255,0.95)' : 'rgba(9, 13, 28, 0.72)',
        border: `1px solid ${theme.cardBorder}`,
        color: theme.textPrimary,
    };

    const photoCount = Array.isArray(event.partyPhotos) ? event.partyPhotos.length : 0;
    const inviteTabs = [
        {
            id: 'rsvp',
            label: '✉️ RSVP',
            badge:
                hasCompletedRsvp && currentStatus === 'going'
                    ? '✓'
                    : hasCompletedRsvp && currentStatus === 'maybe'
                      ? '?'
                      : null,
        },
        {
            id: 'games',
            label: '🎲 Games',
            isLive: liveGameInfo.hasLiveGame,
            badge: !liveGameInfo.hasLiveGame && liveGameInfo.hasPausedGame ? '⏸️' : null,
        },
        ...(perks.showGuestWall
            ? [
                  {
                      id: 'guests',
                      label: "👥 Who's Coming",
                      badge:
                          socialProof.goingCount > 0 ? String(socialProof.goingCount) : null,
                  },
              ]
            : []),
        ...(perks.enablePhotoWall
            ? [
                  {
                      id: 'photos',
                      label: '📸 Photos',
                      badge: photoCount > 0 ? String(photoCount) : null,
                  },
              ]
            : []),
    ];

    const resolvedActiveTab = inviteTabs.some((t) => t.id === activeTab) ? activeTab : 'rsvp';

    const handleInviteTabKeyDown = (e) => {
        const idx = inviteTabs.findIndex((t) => t.id === resolvedActiveTab);
        if (idx < 0) return;
        let nextIdx = -1;
        if (e.key === 'ArrowRight') {
            nextIdx = (idx + 1) % inviteTabs.length;
        } else if (e.key === 'ArrowLeft') {
            nextIdx = (idx - 1 + inviteTabs.length) % inviteTabs.length;
        } else if (e.key === 'Home') {
            nextIdx = 0;
        } else if (e.key === 'End') {
            nextIdx = inviteTabs.length - 1;
        }
        if (nextIdx >= 0) {
            e.preventDefault();
            const nextTab = inviteTabs[nextIdx];
            selectInviteTab(nextTab.id);
            const btn = tabButtonRefs.current[nextTab.id];
            btn?.focus?.();
            btn?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        }
    };

    const renderPartyAndFoodControls = (idPrefix) => {
        const nonVegCount = Math.max(0, partySize - vegCount);
        return (
            <>
                {/* Adults & Kids Split Steppers */}
                <div className="public-invite-field">
                    <div
                        style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: 4,
                        }}
                    >
                        <label htmlFor={`${uid}-${idPrefix}-adults`}>
                            Who&apos;s Coming? (Adults &amp; Kids)
                        </label>
                        <span
                            style={{
                                fontSize: '0.75rem',
                                fontWeight: 800,
                                color: theme.accent,
                            }}
                        >
                            Total: {partySize} {partySize === 1 ? 'Guest' : 'Guests'}
                        </span>
                    </div>

                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                            gap: '0.6rem',
                        }}
                    >
                        {/* Adults Stepper */}
                        <div
                            style={{
                                padding: '0.55rem 0.65rem',
                                borderRadius: 12,
                                border: `1px solid ${theme.cardBorder}`,
                                background: 'rgba(128,128,128,0.1)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 6,
                            }}
                        >
                            <div style={{ fontSize: '0.75rem', fontWeight: 700, opacity: 0.9 }}>
                                🧑 Adults
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                                <button
                                    type="button"
                                    aria-label="Decrease party size"
                                    onClick={() => updateAdultsCountWithFood(adultsCount - 1)}
                                    style={{
                                        width: 38,
                                        height: 38,
                                        borderRadius: 10,
                                        border: `1px solid ${theme.cardBorder}`,
                                        background: 'rgba(128,128,128,0.16)',
                                        color: theme.textPrimary,
                                        fontSize: '1.1rem',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    −
                                </button>
                                <span
                                    id={`${uid}-${idPrefix}-adults`}
                                    style={{ fontSize: '1rem', fontWeight: 800 }}
                                >
                                    {adultsCount}
                                </span>
                                <button
                                    type="button"
                                    aria-label="Increase party size"
                                    onClick={() => updateAdultsCountWithFood(adultsCount + 1)}
                                    style={{
                                        width: 38,
                                        height: 38,
                                        borderRadius: 10,
                                        border: `1px solid ${theme.cardBorder}`,
                                        background: 'rgba(128,128,128,0.16)',
                                        color: theme.textPrimary,
                                        fontSize: '1.1rem',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    +
                                </button>
                            </div>
                        </div>

                        {/* Kids Stepper */}
                        <div
                            style={{
                                padding: '0.55rem 0.65rem',
                                borderRadius: 12,
                                border: `1px solid ${theme.cardBorder}`,
                                background: 'rgba(128,128,128,0.1)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 6,
                            }}
                        >
                            <div style={{ fontSize: '0.75rem', fontWeight: 700, opacity: 0.9 }}>
                                🧒 Kids
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                                <button
                                    type="button"
                                    aria-label="Decrease kids count"
                                    onClick={() => updateKidsCountWithAges(kidsCount - 1)}
                                    style={{
                                        width: 38,
                                        height: 38,
                                        borderRadius: 10,
                                        border: `1px solid ${theme.cardBorder}`,
                                        background: 'rgba(128,128,128,0.16)',
                                        color: theme.textPrimary,
                                        fontSize: '1.1rem',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    −
                                </button>
                                <span
                                    id={`${uid}-${idPrefix}-kids`}
                                    style={{ fontSize: '1rem', fontWeight: 800 }}
                                >
                                    {kidsCount}
                                </span>
                                <button
                                    type="button"
                                    aria-label="Increase kids count"
                                    onClick={() => updateKidsCountWithAges(kidsCount + 1)}
                                    style={{
                                        width: 38,
                                        height: 38,
                                        borderRadius: 10,
                                        border: `1px solid ${theme.cardBorder}`,
                                        background: 'rgba(128,128,128,0.16)',
                                        color: theme.textPrimary,
                                        fontSize: '1.1rem',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    +
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Kids Age Group Picker (Revealed smoothly whenever kidsCount > 0) */}
                {kidsCount > 0 && (
                    <div
                        className="public-invite-field"
                        style={{
                            padding: '0.65rem 0.75rem',
                            borderRadius: 12,
                            background: 'rgba(128,128,128,0.09)',
                            border: `1px solid ${theme.cardBorder}`,
                        }}
                    >
                        <label style={{ marginBottom: 6 }}>
                            🧒 {kidsCount === 1 ? "Kid's Age Group" : 'Kids Age Groups'} (helps host plan snacks &amp; games!)
                        </label>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            {Array.from({ length: kidsCount }, (_, kidIdx) => {
                                const selectedAge = kidsAges[kidIdx] || '5-9';
                                return (
                                    <div
                                        key={kidIdx}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            flexWrap: 'wrap',
                                            gap: '0.35rem',
                                        }}
                                    >
                                        {kidsCount > 1 && (
                                            <span
                                                style={{
                                                    fontSize: '0.74rem',
                                                    fontWeight: 800,
                                                    minWidth: 44,
                                                    color: theme.accent,
                                                }}
                                            >
                                                Kid {kidIdx + 1}:
                                            </span>
                                        )}
                                        {KID_AGE_GROUPS.map((ag) => {
                                            const active = selectedAge === ag.key;
                                            return (
                                                <button
                                                    key={ag.key}
                                                    type="button"
                                                    aria-label={
                                                        kidsCount === 1
                                                            ? `Kid age ${ag.shortLabel}`
                                                            : `Kid ${kidIdx + 1} age ${ag.shortLabel}`
                                                    }
                                                    aria-pressed={active}
                                                    onClick={() =>
                                                        setKidsAges((prev) => {
                                                            const next = Array.from(
                                                                { length: kidsCount },
                                                                (_, i) => prev[i] || '5-9'
                                                            );
                                                            next[kidIdx] = ag.key;
                                                            return next;
                                                        })
                                                    }
                                                    className="dietary-chip"
                                                    style={{
                                                        padding: '0.32rem 0.62rem',
                                                        fontSize: '0.75rem',
                                                        background: active
                                                            ? theme.buttonBg
                                                            : 'rgba(128,128,128,0.15)',
                                                        color: active
                                                            ? theme.buttonText
                                                            : theme.textPrimary,
                                                        border: `1px solid ${theme.cardBorder}`,
                                                    }}
                                                >
                                                    {ag.emoji} {ag.shortLabel}
                                                </button>
                                            );
                                        })}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Veg / Non-Veg Food Split + Optional Special Dietary / Allergy Chips */}
                {perks.askDietary && (
                    <>
                        <div className="public-invite-field">
                            <label>🍽️ Food Preference (Veg / Non-Veg)</label>
                            <div className="dietary-chip-row">
                                <button
                                    type="button"
                                    aria-label="Vegetarian"
                                    onClick={() => {
                                        setFoodMode('veg');
                                        setVegCount(partySize);
                                    }}
                                    className="dietary-chip"
                                    style={{
                                        background:
                                            foodMode === 'veg'
                                                ? 'linear-gradient(135deg, #10b981, #059669)'
                                                : 'rgba(128,128,128,0.15)',
                                        color: foodMode === 'veg' ? '#ffffff' : theme.textPrimary,
                                        border: `1px solid ${
                                            foodMode === 'veg' ? '#10b981' : theme.cardBorder
                                        }`,
                                    }}
                                >
                                    🌿 Vegetarian
                                </button>

                                <button
                                    type="button"
                                    aria-label="Non-Veg"
                                    onClick={() => {
                                        setFoodMode('non_veg');
                                        setVegCount(0);
                                    }}
                                    className="dietary-chip"
                                    style={{
                                        background:
                                            foodMode === 'non_veg'
                                                ? 'linear-gradient(135deg, #f97316, #ea580c)'
                                                : 'rgba(128,128,128,0.15)',
                                        color:
                                            foodMode === 'non_veg' ? '#ffffff' : theme.textPrimary,
                                        border: `1px solid ${
                                            foodMode === 'non_veg' ? '#f97316' : theme.cardBorder
                                        }`,
                                    }}
                                >
                                    🍗 Non-Veg
                                </button>

                                {partySize > 1 && (
                                    <button
                                        type="button"
                                        aria-label="Both Veg and Non-Veg"
                                        onClick={() => {
                                            if (foodMode !== 'mixed') {
                                                setVegCount(
                                                    Math.max(1, Math.floor(partySize / 2))
                                                );
                                            }
                                            setFoodMode('mixed');
                                        }}
                                        className="dietary-chip"
                                        style={{
                                            background:
                                                foodMode === 'mixed'
                                                    ? theme.buttonBg
                                                    : 'rgba(128,128,128,0.15)',
                                            color:
                                                foodMode === 'mixed'
                                                    ? theme.buttonText
                                                    : theme.textPrimary,
                                            border: `1px solid ${theme.cardBorder}`,
                                        }}
                                    >
                                        🍽️ Both (Split)
                                    </button>
                                )}
                            </div>

                            {foodMode === 'mixed' && partySize > 1 && (
                                <div
                                    style={{
                                        marginTop: '0.45rem',
                                        padding: '0.55rem 0.75rem',
                                        borderRadius: 11,
                                        background: 'rgba(128,128,128,0.12)',
                                        border: `1px solid ${theme.cardBorder}`,
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        flexWrap: 'wrap',
                                        gap: 8,
                                        fontSize: '0.82rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <span>🌿 Veg:</span>
                                        <button
                                            type="button"
                                            aria-label="Decrease veg count"
                                            onClick={() =>
                                                setVegCount((v) => Math.max(1, v - 1))
                                            }
                                            style={{
                                                width: 30,
                                                height: 30,
                                                borderRadius: 8,
                                                border: `1px solid ${theme.cardBorder}`,
                                                background: 'rgba(128,128,128,0.2)',
                                                color: theme.textPrimary,
                                                fontWeight: 800,
                                                cursor: 'pointer',
                                            }}
                                        >
                                            −
                                        </button>
                                        <span style={{ minWidth: 16, textAlign: 'center' }}>
                                            {vegCount}
                                        </span>
                                        <button
                                            type="button"
                                            aria-label="Increase veg count"
                                            onClick={() =>
                                                setVegCount((v) => Math.min(partySize - 1, v + 1))
                                            }
                                            style={{
                                                width: 30,
                                                height: 30,
                                                borderRadius: 8,
                                                border: `1px solid ${theme.cardBorder}`,
                                                background: 'rgba(128,128,128,0.2)',
                                                color: theme.textPrimary,
                                                fontWeight: 800,
                                                cursor: 'pointer',
                                            }}
                                        >
                                            +
                                        </button>
                                    </div>
                                    <div>🍗 Non-Veg: {nonVegCount}</div>
                                </div>
                            )}
                        </div>

                        <div className="public-invite-field">
                            <label>🥗 Allergies / Special Diet (Optional)</label>
                            <div className="dietary-chip-row">
                                {DIETARY_PRESETS.map((opt) => (
                                    <button
                                        key={opt}
                                        type="button"
                                        onClick={() => setDietary(opt)}
                                        className="dietary-chip"
                                        style={{
                                            background:
                                                dietary === opt
                                                    ? theme.buttonBg
                                                    : 'rgba(128,128,128,0.15)',
                                            color:
                                                dietary === opt
                                                    ? theme.buttonText
                                                    : theme.textPrimary,
                                            border: `1px solid ${theme.cardBorder}`,
                                        }}
                                    >
                                        {opt}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </>
                )}
            </>
        );
    };

    return (
        <div
            className="public-invite-shell"
            style={{
                background: theme.pageBg,
                color: theme.textPrimary,
                fontFamily: theme.bodyFont,
            }}
        >
            {/* Floating Ambient Theme Particles */}
            <div className="public-invite-ambient" aria-hidden="true">
                {PARTICLE_SLOTS.map((slot, idx) => (
                    <span
                        key={idx}
                        className="public-invite-particle"
                        style={{
                            top: slot.top,
                            left: slot.left,
                            right: slot.right,
                            animationDelay: slot.delay,
                        }}
                    >
                        {emojis[idx % emojis.length]}
                    </span>
                ))}
            </div>

            <div className="public-invite-container">
                {/* 1. HERO INVITATION POSTER CARD */}
                <header
                    className="public-invite-hero"
                    style={{
                        background: hasBackdrop
                            ? `url(${design.backdropUrl}) center / cover no-repeat`
                            : theme.cardBg,
                        border: `1.5px solid ${theme.cardBorder}`,
                    }}
                >
                    {hasBackdrop && <div className="public-invite-hero-scrim" />}

                    <div style={{ position: 'relative', zIndex: 1 }}>
                        <div style={{ fontSize: '1.6rem', letterSpacing: '0.4rem', marginBottom: '0.6rem' }}>
                            {emojis.slice(0, 3).join(' ')}
                        </div>

                        <div
                            style={{
                                fontSize: '0.75rem',
                                fontWeight: 800,
                                letterSpacing: '0.2em',
                                textTransform: 'uppercase',
                                color: theme.accent,
                                marginBottom: '0.65rem',
                            }}
                        >
                            {design.supertitle || "YOU'RE INVITED"}
                        </div>

                        <h1
                            style={{
                                fontFamily: theme.headlineFont,
                                fontSize: 'clamp(1.9rem, 6vw, 2.55rem)',
                                fontWeight: 800,
                                lineHeight: 1.12,
                                margin: '0 0 0.75rem',
                                color: hasBackdrop ? '#ffffff' : theme.textPrimary,
                            }}
                        >
                            {design.headline || event.title}
                        </h1>

                        {event.user_name && (
                            <div
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.35rem',
                                    padding: '0.3rem 0.85rem',
                                    borderRadius: 999,
                                    background: hasBackdrop
                                        ? 'rgba(255,255,255,0.14)'
                                        : 'rgba(128,128,128,0.14)',
                                    color: hasBackdrop ? '#f8fafc' : theme.textSecondary,
                                    fontSize: '0.8rem',
                                    fontWeight: 600,
                                    marginBottom: '0.9rem',
                                }}
                            >
                                Hosted by <strong>{event.user_name}</strong>
                            </div>
                        )}

                        {guest?.name && (
                            <p
                                style={{
                                    fontSize: '0.95rem',
                                    fontWeight: 600,
                                    margin: '0 0 0.75rem',
                                    color: hasBackdrop ? '#fef3c7' : theme.accent,
                                }}
                            >
                                Personal Invite for {guest.name} 👋
                            </p>
                        )}

                        {(design.message || event.description) && (
                            <p
                                style={{
                                    fontSize: '0.94rem',
                                    lineHeight: 1.6,
                                    margin: '0 auto 1.1rem',
                                    maxWidth: '38ch',
                                    color: hasBackdrop ? '#e2e8f0' : theme.textSecondary,
                                }}
                            >
                                {design.message || event.description}
                            </p>
                        )}

                        {/* Vibe / Dress Code Badges */}
                        {(design.dressCode || design.vibeTag) && (
                            <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                                {design.dressCode && (
                                    <span
                                        style={{
                                            padding: '0.35rem 0.8rem',
                                            borderRadius: 999,
                                            fontSize: '0.78rem',
                                            fontWeight: 700,
                                            background: 'rgba(0,0,0,0.32)',
                                            border: `1px solid ${theme.cardBorder}`,
                                            color: hasBackdrop ? '#fff' : theme.textPrimary,
                                        }}
                                    >
                                        👗 {design.dressCode}
                                    </span>
                                )}
                                {design.vibeTag && (
                                    <span
                                        style={{
                                            padding: '0.35rem 0.8rem',
                                            borderRadius: 999,
                                            fontSize: '0.78rem',
                                            fontWeight: 700,
                                            background: 'rgba(0,0,0,0.32)',
                                            border: `1px solid ${theme.cardBorder}`,
                                            color: theme.accent,
                                        }}
                                    >
                                        ✨ {design.vibeTag}
                                    </span>
                                )}
                            </div>
                        )}
                    </div>
                </header>

                {/* STICKY ACCESSIBLE INVITATION TABS (RSVP • Games • Who's Coming • Photos) */}
                <div
                    className="public-invite-tablist-shell"
                    style={{
                        background: theme.cardBg,
                        border: `1px solid ${theme.cardBorder}`,
                        color: theme.textPrimary,
                        '--invite-tab-accent': theme.accent,
                    }}
                >
                    <div
                        role="tablist"
                        aria-label="Invitation sections"
                        className="public-invite-tablist"
                        onKeyDown={handleInviteTabKeyDown}
                    >
                        {inviteTabs.map((tab) => {
                            const selected = resolvedActiveTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    ref={(el) => {
                                        tabButtonRefs.current[tab.id] = el;
                                    }}
                                    id={`${uid}-tab-${tab.id}`}
                                    type="button"
                                    role="tab"
                                    aria-selected={selected}
                                    aria-controls={`${uid}-panel-${tab.id}`}
                                    tabIndex={selected ? 0 : -1}
                                    className="public-invite-tab"
                                    style={{
                                        color: selected ? theme.accent : theme.textPrimary,
                                    }}
                                    onClick={() => selectInviteTab(tab.id)}
                                >
                                    <span>{tab.label}</span>
                                    {tab.isLive && (
                                        <span className="public-invite-tab-live-pill">
                                            <span className="public-invite-tab-live-dot" />
                                            LIVE
                                        </span>
                                    )}
                                    {tab.badge && (
                                        <span className="public-invite-tab-badge">{tab.badge}</span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* ============================================================== */}
                {/* TAB PANEL 1: RSVP, WHEN & WHERE + OPTIONAL DOOR QR PASS        */}
                {/* ============================================================== */}
                <div
                    id={`${uid}-panel-rsvp`}
                    role="tabpanel"
                    aria-labelledby={`${uid}-tab-rsvp`}
                    hidden={resolvedActiveTab !== 'rsvp'}
                >
                    <div className="public-invite-tabpanel-inner">
                        {liveGameInfo.hasLiveGame && (
                            <button
                                type="button"
                                onClick={() => selectInviteTab('games')}
                                style={{
                                    width: '100%',
                                    minHeight: 48,
                                    padding: '0.65rem 1rem',
                                    borderRadius: 16,
                                    border: '1.5px solid #10b981',
                                    background:
                                        'linear-gradient(135deg, rgba(16, 185, 129, 0.24), rgba(99, 102, 241, 0.22))',
                                    color: theme.textPrimary,
                                    font: 'inherit',
                                    fontSize: '0.86rem',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                    boxShadow: '0 10px 24px rgba(16, 185, 129, 0.2)',
                                }}
                            >
                                <span>
                                    🎲 {liveGameInfo.activeTitle || 'Live Party Game'} is LIVE now!
                                </span>
                                <span style={{ color: '#34d399', whiteSpace: 'nowrap' }}>
                                    Play Now →
                                </span>
                            </button>
                        )}

                {/* 2. WHEN & WHERE + 1-TAP GUEST UTILITY PILLS */}
                <section className="public-invite-glass-card" style={cardSurfaceStyle}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', marginBottom: '1.1rem' }}>
                        {event.date && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
                                <div
                                    style={{
                                        width: 42,
                                        height: 42,
                                        borderRadius: 12,
                                        background: 'rgba(128,128,128,0.16)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        flexShrink: 0,
                                    }}
                                >
                                    <Calendar size={20} style={{ color: theme.accent }} />
                                </div>
                                <div>
                                    <div style={{ fontSize: '0.74rem', opacity: 0.72, fontWeight: 600 }}>WHEN</div>
                                    <div style={{ fontSize: '0.96rem', fontWeight: 700 }}>
                                        {(parseLocalEventDate(event.date) || new Date(event.date)).toLocaleDateString('en-US', {
                                            weekday: 'long',
                                            month: 'short',
                                            day: 'numeric',
                                            year: 'numeric',
                                        })}
                                        {formatEventTimeRange(event) && (
                                            <span> • {formatEventTimeRange(event)}</span>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        {venue && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
                                <div
                                    style={{
                                        width: 42,
                                        height: 42,
                                        borderRadius: 12,
                                        background: 'rgba(128,128,128,0.16)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        flexShrink: 0,
                                    }}
                                >
                                    <MapPin size={20} style={{ color: theme.accent }} />
                                </div>
                                <div style={{ flex: 1 }}>
                                    <div style={{ fontSize: '0.74rem', opacity: 0.72, fontWeight: 600 }}>WHERE</div>
                                    {venue.name && (
                                        <div style={{ fontSize: '0.96rem', fontWeight: 700 }}>{venue.name}</div>
                                    )}
                                    {venue.address && (
                                        <div style={{ fontSize: '0.85rem', opacity: 0.88 }}>{venue.address}</div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* 1-Tap Guest Utility Actions */}
                    <div className="public-utility-grid">
                        <a
                            href={buildGoogleCalendarUrl(event)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="public-utility-pill"
                            style={{
                                background: 'rgba(128,128,128,0.15)',
                                border: `1px solid ${theme.cardBorder}`,
                                color: theme.textPrimary,
                            }}
                        >
                            <Calendar size={16} style={{ color: theme.accent }} /> Google Calendar
                        </a>

                        <button
                            type="button"
                            onClick={() => downloadIcsCalendarFile(event)}
                            className="public-utility-pill"
                            style={{
                                background: 'rgba(128,128,128,0.15)',
                                border: `1px solid ${theme.cardBorder}`,
                                color: theme.textPrimary,
                            }}
                        >
                            <Clock size={16} style={{ color: theme.accent }} /> Apple / .ics
                        </button>

                        {venue?.address && (
                            <a
                                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.address)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="public-utility-pill"
                                style={{
                                    background: 'rgba(128,128,128,0.15)',
                                    border: `1px solid ${theme.cardBorder}`,
                                    color: theme.textPrimary,
                                }}
                            >
                                <MapPin size={16} style={{ color: theme.accent }} /> Open in Maps
                            </a>
                        )}

                        <a
                            href={`${API_URL}/public/events/${event.id}/poster.png?download=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="public-utility-pill"
                            style={{
                                background: 'rgba(128,128,128,0.15)',
                                border: `1px solid ${theme.cardBorder}`,
                                color: theme.textPrimary,
                                gridColumn: venue?.address || perks.enablePhotoWall ? 'auto' : 'span 2',
                            }}
                        >
                            <Download size={16} style={{ color: theme.accent }} /> Save Invite Card
                        </a>

                        {perks.enablePhotoWall && (
                            <button
                                type="button"
                                onClick={() => selectInviteTab('photos')}
                                className="public-utility-pill"
                                style={{
                                    background: 'rgba(128,128,128,0.15)',
                                    border: `1px solid ${theme.cardBorder}`,
                                    color: theme.textPrimary,
                                    font: 'inherit',
                                    gridColumn: venue?.address ? 'span 2' : 'auto',
                                }}
                            >
                                <Camera size={16} style={{ color: theme.accent }} /> Party Photos
                                {event.partyPhotos?.length > 0 ? ` (${event.partyPhotos.length})` : ''}
                            </button>
                        )}
                    </div>
                </section>

                {/* 3. FRICTIONLESS 10-SECOND RSVP & PREFERENCES CARD */}
                <section ref={rsvpSectionRef} className="public-invite-glass-card" style={cardSurfaceStyle}>
                    <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
                        <h2 style={{ fontSize: '1.15rem', fontWeight: 800, margin: '0 0 0.3rem' }}>
                            {hasCompletedRsvp ? 'Your RSVP Status' : 'Will you be joining us?'}
                        </h2>
                        <p style={{ fontSize: '0.84rem', margin: 0, color: theme.textSecondary }}>
                            {hasCompletedRsvp
                                ? currentStatus === 'going'
                                    ? `Welcome back, ${guest.name} — confirmed for ${guest.expected_party_size || 1} guest${(guest.expected_party_size || 1) > 1 ? 's' : ''}! 🎉`
                                    : currentStatus === 'maybe'
                                      ? `Welcome back, ${guest.name} — marked as Maybe 🤔`
                                      : `Hi ${guest.name} — you let the host know you can't make it.`
                                : 'No app download or login needed — RSVP in 10 seconds.'}
                        </p>
                        {hasCompletedRsvp && (
                            <button
                                type="button"
                                onClick={() => {
                                    setGuest(null);
                                    setGuestToken(null);
                                    setForceNewGuest(true);
                                    setEditingExtras(false);
                                    setSelectedChoice('going');
                                    setGuestName('');
                                    setGuestPhone('');
                                    setAdultsCount(1);
                                    setKidsCount(0);
                                    setKidsAges([]);
                                    setFoodMode('');
                                    setVegCount(1);
                                    setDietary('None');
                                    setGuestNote('');
                                    setSongRequest('');
                                    setBringingItem('');
                                    setFeedbackBanner('');
                                    setFormError('');
                                }}
                                style={{
                                    marginTop: '0.35rem',
                                    background: 'transparent',
                                    border: 'none',
                                    color: theme.textSecondary,
                                    fontSize: '0.74rem',
                                    textDecoration: 'underline',
                                    cursor: 'pointer',
                                    opacity: 0.85,
                                }}
                            >
                                Not {guest.name}? RSVP for someone else on this phone
                            </button>
                        )}
                    </div>

                    {feedbackBanner && (
                        <div
                            role="status"
                            aria-live="polite"
                            style={{
                                padding: '0.65rem 0.9rem',
                                borderRadius: 12,
                                marginBottom: '0.9rem',
                                background: 'rgba(16, 185, 129, 0.18)',
                                border: '1px solid rgba(16, 185, 129, 0.45)',
                                fontSize: '0.84rem',
                                fontWeight: 700,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                            }}
                        >
                            <span>{feedbackBanner}</span>
                            <button
                                type="button"
                                aria-label="Dismiss confirmation"
                                onClick={() => setFeedbackBanner('')}
                                style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'inherit',
                                    fontSize: '1.1rem',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    lineHeight: 1,
                                }}
                            >
                                ×
                            </button>
                        </div>
                    )}

                    {formError && (
                        <div
                            role="alert"
                            style={{
                                padding: '0.65rem 0.9rem',
                                borderRadius: 12,
                                marginBottom: '0.9rem',
                                background: 'rgba(239, 68, 68, 0.18)',
                                border: '1px solid rgba(239, 68, 68, 0.45)',
                                color: '#fecaca',
                                fontSize: '0.84rem',
                                fontWeight: 600,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                            }}
                        >
                            <span>{formError}</span>
                            <button
                                type="button"
                                aria-label="Dismiss error"
                                onClick={() => setFormError('')}
                                style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'inherit',
                                    fontSize: '1.1rem',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    lineHeight: 1,
                                }}
                            >
                                ×
                            </button>
                        </div>
                    )}

                    {/* 3 RSVP Choice Pills */}
                    <div className="public-rsvp-choices" role="group" aria-label="Choose RSVP response">
                        <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleChoiceClick('going')}
                            className="public-rsvp-choice-btn"
                            style={{
                                background:
                                    selectedChoice === 'going'
                                        ? theme.buttonBg
                                        : 'rgba(128, 128, 128, 0.16)',
                                color:
                                    selectedChoice === 'going' ? theme.buttonText : theme.textPrimary,
                                border:
                                    selectedChoice === 'going'
                                        ? 'none'
                                        : `1.5px solid ${theme.cardBorder}`,
                            }}
                        >
                            <span>🎉 Going</span>
                        </button>

                        <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleChoiceClick('maybe')}
                            className="public-rsvp-choice-btn"
                            style={{
                                background:
                                    selectedChoice === 'maybe'
                                        ? 'linear-gradient(135deg, #f59e0b, #d97706)'
                                        : 'rgba(128, 128, 128, 0.16)',
                                color: selectedChoice === 'maybe' ? '#1c0a00' : theme.textPrimary,
                                border:
                                    selectedChoice === 'maybe'
                                        ? 'none'
                                        : `1.5px solid ${theme.cardBorder}`,
                            }}
                        >
                            <span>🤔 Maybe</span>
                        </button>

                        <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleChoiceClick('declined')}
                            className="public-rsvp-choice-btn"
                            style={{
                                background:
                                    selectedChoice === 'declined'
                                        ? '#ef4444'
                                        : 'rgba(128, 128, 128, 0.16)',
                                color: selectedChoice === 'declined' ? '#ffffff' : theme.textPrimary,
                                border:
                                    selectedChoice === 'declined'
                                        ? 'none'
                                        : `1.5px solid ${theme.cardBorder}`,
                            }}
                        >
                            <span>Can&apos;t Go</span>
                        </button>
                    </div>

                    {!guest && selectedChoice && !perks.allowOpenRsvp && (
                        <div
                            role="status"
                            style={{
                                marginTop: '0.95rem',
                                padding: '0.8rem 0.95rem',
                                borderRadius: 12,
                                background: 'rgba(128, 128, 128, 0.14)',
                                border: `1px solid ${theme.cardBorder}`,
                                fontSize: '0.84rem',
                                textAlign: 'center',
                                color: theme.textSecondary,
                                lineHeight: 1.5,
                            }}
                        >
                            🔒 This is a private guest-list invitation. Please open the personal invite link sent directly to you by the host to confirm your RSVP.
                        </div>
                    )}

                    {/* Open-Link Self-RSVP Form (when visitor doesn't have a ticket yet) */}
                    {!guest && selectedChoice && perks.allowOpenRsvp && (
                        <form
                            onSubmit={handleFormSubmit}
                            style={{
                                marginTop: '1.1rem',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.85rem',
                            }}
                        >
                            <div className="public-invite-field">
                                <label htmlFor={`${uid}-name`}>Your Name *</label>
                                <input
                                    id={`${uid}-name`}
                                    name="name"
                                    type="text"
                                    required
                                    autoComplete="name"
                                    enterKeyHint="next"
                                    placeholder="e.g. Priya Sharma"
                                    className="public-invite-input"
                                    style={inputStyle}
                                    value={guestName}
                                    onChange={(e) => setGuestName(e.target.value)}
                                />
                            </div>

                            <div className="public-invite-field">
                                <label htmlFor={`${uid}-phone`}>
                                    Mobile / WhatsApp (Optional — for event updates)
                                </label>
                                <input
                                    id={`${uid}-phone`}
                                    name="phone"
                                    type="tel"
                                    inputMode="tel"
                                    autoComplete="tel"
                                    enterKeyHint="next"
                                    placeholder="+61 412 345 678"
                                    className="public-invite-input"
                                    style={inputStyle}
                                    value={guestPhone}
                                    onChange={(e) => setGuestPhone(e.target.value)}
                                />
                            </div>

                            {selectedChoice !== 'declined' && (
                                <>
                                    {renderPartyAndFoodControls('rsvp')}

                                    {perks.enableSongRequests && (
                                        <div className="public-invite-field">
                                            <label htmlFor={`${uid}-song`}>
                                                🎵 Suggest a Song for the Party Playlist
                                            </label>
                                            <input
                                                id={`${uid}-song`}
                                                name="songRequest"
                                                type="text"
                                                placeholder="e.g. Uptown Funk — Bruno Mars"
                                                className="public-invite-input"
                                                style={inputStyle}
                                                value={songRequest}
                                                onChange={(e) => setSongRequest(e.target.value)}
                                            />
                                        </div>
                                    )}

                                    {perks.enablePotluck && (
                                        <div className="public-invite-field">
                                            <label htmlFor={`${uid}-potluck`}>
                                                🍲 Bringing Something to Share? (Optional)
                                            </label>
                                            <input
                                                id={`${uid}-potluck`}
                                                name="bringingItem"
                                                type="text"
                                                placeholder="e.g. Homemade Tiramisu, Sparkling Wine"
                                                className="public-invite-input"
                                                style={inputStyle}
                                                value={bringingItem}
                                                onChange={(e) => setBringingItem(e.target.value)}
                                            />
                                        </div>
                                    )}
                                </>
                            )}

                            <div className="public-invite-field">
                                <label htmlFor={`${uid}-note`}>💬 Note for the Host (Optional)</label>
                                <input
                                    id={`${uid}-note`}
                                    name="note"
                                    type="text"
                                    placeholder="Can't wait to celebrate with you! 🥳"
                                    className="public-invite-input"
                                    style={inputStyle}
                                    value={guestNote}
                                    onChange={(e) => setGuestNote(e.target.value)}
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={isSubmitting}
                                style={{
                                    minHeight: 52,
                                    borderRadius: 14,
                                    border: 'none',
                                    background: theme.buttonBg,
                                    color: theme.buttonText,
                                    fontWeight: 800,
                                    fontSize: '1rem',
                                    cursor: isSubmitting ? 'wait' : 'pointer',
                                    marginTop: '0.25rem',
                                }}
                            >
                                {isSubmitting
                                    ? 'Confirming...'
                                    : selectedChoice === 'going'
                                      ? perks.enableQrPass
                                          ? 'Confirm RSVP & Get QR Pass 🎉'
                                          : 'Confirm My RSVP 🎉'
                                      : 'Save My Response'}
                            </button>
                        </form>
                    )}

                    {/* Quick Perks Drawer for Already-Identified / Confirmed Guests */}
                    {guest && currentStatus !== 'declined' && (
                        <div style={{ marginTop: '0.9rem' }}>
                            {!editingExtras ? (
                                <button
                                    type="button"
                                    onClick={() => setEditingExtras(true)}
                                    style={{
                                        width: '100%',
                                        minHeight: 44,
                                        borderRadius: 12,
                                        border: `1px dashed ${theme.cardBorder}`,
                                        background: 'rgba(128,128,128,0.1)',
                                        color: theme.textPrimary,
                                        fontSize: '0.83rem',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: '0.4rem',
                                    }}
                                >
                                    <Edit3 size={15} style={{ color: theme.accent }} />
                                    {guest.song_request || guest.dietary_restrictions || (guest.expected_party_size || 1) > 1
                                        ? 'Edit Adults/Kids, Veg/Non-Veg, Song or Note'
                                        : 'Add Family/Kids, Veg/Non-Veg or Request a Song 🎵'}
                                </button>
                            ) : (
                                <form
                                    onSubmit={handleExtrasQuickSave}
                                    style={{
                                        marginTop: '0.6rem',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '0.75rem',
                                        paddingTop: '0.75rem',
                                        borderTop: `1px solid ${theme.cardBorder}`,
                                    }}
                                >
                                    {renderPartyAndFoodControls('edit')}

                                    {perks.enableSongRequests && (
                                        <div className="public-invite-field">
                                            <label htmlFor={`${uid}-edit-song`}>🎵 Song Request</label>
                                            <input
                                                id={`${uid}-edit-song`}
                                                type="text"
                                                placeholder="What track gets you on the dancefloor?"
                                                className="public-invite-input"
                                                style={inputStyle}
                                                value={songRequest}
                                                onChange={(e) => setSongRequest(e.target.value)}
                                            />
                                        </div>
                                    )}

                                    {perks.enablePotluck && (
                                        <div className="public-invite-field">
                                            <label htmlFor={`${uid}-edit-potluck`}>🍲 Bringing Something?</label>
                                            <input
                                                id={`${uid}-edit-potluck`}
                                                type="text"
                                                placeholder="e.g. Brownies, Guacamole"
                                                className="public-invite-input"
                                                style={inputStyle}
                                                value={bringingItem}
                                                onChange={(e) => setBringingItem(e.target.value)}
                                            />
                                        </div>
                                    )}

                                    <div className="public-invite-field">
                                        <label htmlFor={`${uid}-edit-note`}>💬 Hype Note</label>
                                        <input
                                            id={`${uid}-edit-note`}
                                            type="text"
                                            placeholder="Say something to the host & guests!"
                                            className="public-invite-input"
                                            style={inputStyle}
                                            value={guestNote}
                                            onChange={(e) => setGuestNote(e.target.value)}
                                        />
                                    </div>

                                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                                        <button
                                            type="button"
                                            onClick={() => setEditingExtras(false)}
                                            style={{
                                                flex: 1,
                                                minHeight: 46,
                                                borderRadius: 12,
                                                border: `1px solid ${theme.cardBorder}`,
                                                background: 'transparent',
                                                color: theme.textPrimary,
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                            }}
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={isSubmitting}
                                            style={{
                                                flex: 2,
                                                minHeight: 46,
                                                borderRadius: 12,
                                                border: 'none',
                                                background: theme.buttonBg,
                                                color: theme.buttonText,
                                                fontWeight: 800,
                                                cursor: 'pointer',
                                            }}
                                        >
                                            {isSubmitting ? 'Saving...' : 'Save Perks ✨'}
                                        </button>
                                    </div>
                                </form>
                            )}
                        </div>
                    )}
                </section>

                {/* 4. OPTIONAL DOOR CHECK-IN QR PASS (Only rendered when host enables enableQrPass) */}
                {perks.enableQrPass && guest && currentStatus !== 'declined' && (
                    <section className="public-invite-glass-card" style={{ ...cardSurfaceStyle, textAlign: 'center' }}>
                        <div
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.4rem',
                                fontSize: '0.8rem',
                                fontWeight: 800,
                                color: theme.accent,
                                textTransform: 'uppercase',
                                letterSpacing: '0.08em',
                                marginBottom: '0.75rem',
                            }}
                        >
                            <CheckCircle2 size={16} /> Door Check-In Pass
                        </div>
                        <div style={{ maxWidth: 330, margin: '0 auto' }}>
                            <QRGenerator
                                payload={{ e: event.id, g: guest.id }}
                                name={`${guest.name}${(guest.expected_party_size || 1) > 1 ? ` (+${guest.expected_party_size - 1})` : ''}`}
                                eventTitle={event.title}
                                phoneNumber={guest.phone || guestPhone || undefined}
                                theme={theme}
                            />
                        </div>
                    </section>
                )}

                {/* Optional Gallery Button */}
                {FEATURES.GALLERY_TAB && (
                    <button
                        type="button"
                        onClick={() => setShowGallery(true)}
                        className="btn"
                        style={{
                            width: '100%',
                            justifyContent: 'center',
                            background: theme.buttonBg,
                            color: theme.buttonText,
                            border: 'none',
                            padding: '12px',
                            borderRadius: '14px',
                            fontWeight: 700,
                        }}
                    >
                        <ImageIcon size={20} /> View Event Gallery
                    </button>
                )}
                    </div>
                </div>

                {/* ============================================================== */}
                {/* TAB PANEL 2: LIVE PARTY GAMES ARENA                            */}
                {/* ============================================================== */}
                <div
                    id={`${uid}-panel-games`}
                    role="tabpanel"
                    aria-labelledby={`${uid}-tab-games`}
                    hidden={resolvedActiveTab !== 'games'}
                >
                    <div className="public-invite-tabpanel-inner">
                        <PartyGamesArena
                            event={event}
                            mode="guest"
                            embeddedInTab={true}
                            isTabVisible={resolvedActiveTab === 'games'}
                            guest={guest}
                            guestToken={guestToken}
                            theme={theme}
                            onLiveGameChange={setLiveGameInfo}
                            onGuestIdentified={(identifiedGuest, identifiedToken) => {
                                if (!identifiedGuest) return;
                                setGuest(identifiedGuest);
                                hydrateGuestForm(identifiedGuest);
                                setForceNewGuest(false);
                                if (identifiedToken) {
                                    setGuestToken(identifiedToken);
                                }
                                if (typeof window !== 'undefined' && identifiedGuest.id) {
                                    window.localStorage?.setItem?.(storageKey, identifiedGuest.id);
                                    if (identifiedToken) {
                                        window.localStorage?.setItem?.(
                                            tokenStorageKey,
                                            identifiedToken
                                        );
                                    }
                                    navigate(
                                        `/invite/${id}?guest=${encodeURIComponent(identifiedGuest.id)}#games`,
                                        { replace: true }
                                    );
                                }
                            }}
                            onRequireRsvp={() => {
                                selectInviteTab('rsvp');
                                if (!selectedChoice) {
                                    setSelectedChoice('going');
                                }
                                setTimeout(() => {
                                    rsvpSectionRef.current?.scrollIntoView?.({
                                        behavior: 'smooth',
                                        block: 'center',
                                    });
                                }, 40);
                            }}
                        />
                    </div>
                </div>

                {/* ============================================================== */}
                {/* TAB PANEL 3: WHO'S COMING, GUEST WALL, PLAYLIST & POTLUCK      */}
                {/* ============================================================== */}
                {perks.showGuestWall && (
                    <div
                        id={`${uid}-panel-guests`}
                        role="tabpanel"
                        aria-labelledby={`${uid}-tab-guests`}
                        hidden={resolvedActiveTab !== 'guests'}
                    >
                        <div className="public-invite-tabpanel-inner">
                            <section className="public-invite-glass-card" style={cardSurfaceStyle}>
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        marginBottom: '0.85rem',
                                    }}
                                >
                                    <h3
                                        style={{
                                            margin: 0,
                                            fontSize: '0.98rem',
                                            fontWeight: 800,
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.45rem',
                                        }}
                                    >
                                        <Users size={18} style={{ color: theme.accent }} /> Who&apos;s Coming
                                    </h3>
                                    <span
                                        style={{
                                            fontSize: '0.82rem',
                                            fontWeight: 700,
                                            color: theme.accent,
                                        }}
                                    >
                                        {socialProof.goingCount} Going
                                        {socialProof.maybeCount > 0
                                            ? ` • ${socialProof.maybeCount} Maybe`
                                            : ''}
                                    </span>
                                </div>

                                {socialProof.goingCount === 0 &&
                                socialProof.maybeCount === 0 &&
                                (!socialProof.playlist || socialProof.playlist.length === 0) &&
                                (!socialProof.potluckList ||
                                    socialProof.potluckList.length === 0) ? (
                                    <div
                                        style={{
                                            padding: '0.95rem',
                                            borderRadius: 14,
                                            background: 'rgba(128, 128, 128, 0.1)',
                                            textAlign: 'center',
                                            fontSize: '0.85rem',
                                            color: theme.textSecondary,
                                        }}
                                    >
                                        <div style={{ fontSize: '1.35rem', marginBottom: 6 }}>
                                            🥳
                                        </div>
                                        Be the first to RSVP Going, leave a hype note, or request a party song!
                                    </div>
                                ) : (
                                    <>
                                        {socialProof.attendees?.length > 0 && (
                                            <div
                                                className="attendee-avatar-strip"
                                                style={{ marginBottom: '0.85rem' }}
                                            >
                                                {socialProof.attendees.slice(0, 16).map((att) => (
                                                    <div
                                                        key={att.id}
                                                        title={`${att.displayName}${att.partySize > 1 ? ` (+${att.partySize - 1})` : ''}`}
                                                        style={{
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            gap: '0.4rem',
                                                            padding:
                                                                '0.25rem 0.65rem 0.25rem 0.3rem',
                                                            borderRadius: 999,
                                                            background:
                                                                'rgba(128,128,128,0.16)',
                                                            border: `1px solid ${theme.cardBorder}`,
                                                            fontSize: '0.78rem',
                                                            fontWeight: 600,
                                                        }}
                                                    >
                                                        <span
                                                            className="attendee-avatar"
                                                            style={{
                                                                width: 26,
                                                                height: 26,
                                                                fontSize: '0.68rem',
                                                                background: theme.buttonBg,
                                                                color: theme.buttonText,
                                                            }}
                                                        >
                                                            {att.initials}
                                                        </span>
                                                        <span>
                                                            {att.displayName}
                                                            {att.partySize > 1
                                                                ? ` +${att.partySize - 1}`
                                                                : ''}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        {/* Hype Comments */}
                                        {socialProof.attendees?.some((a) => a.note) && (
                                            <div
                                                style={{
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    gap: '0.45rem',
                                                    marginBottom: '0.85rem',
                                                }}
                                            >
                                                {socialProof.attendees
                                                    .filter((a) => a.note)
                                                    .slice(0, 8)
                                                    .map((a) => (
                                                        <div
                                                            key={`${a.id}-note`}
                                                            style={{
                                                                padding: '0.55rem 0.75rem',
                                                                borderRadius: 12,
                                                                background:
                                                                    'rgba(128,128,128,0.12)',
                                                                fontSize: '0.83rem',
                                                            }}
                                                        >
                                                            <strong>{a.displayName}:</strong>{' '}
                                                            &ldquo;{a.note}&rdquo;
                                                        </div>
                                                    ))}
                                            </div>
                                        )}

                                        {/* Crowd Song Requests */}
                                        {socialProof.playlist?.length > 0 && (
                                            <div style={{ marginTop: '0.75rem' }}>
                                                <div
                                                    style={{
                                                        fontSize: '0.78rem',
                                                        fontWeight: 800,
                                                        textTransform: 'uppercase',
                                                        letterSpacing: '0.06em',
                                                        color: theme.accent,
                                                        marginBottom: '0.45rem',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '0.35rem',
                                                    }}
                                                >
                                                    <Music size={14} /> Guest Song Requests
                                                </div>
                                                <div
                                                    style={{
                                                        display: 'flex',
                                                        flexWrap: 'wrap',
                                                        gap: '0.4rem',
                                                    }}
                                                >
                                                    {socialProof.playlist.map((item, idx) => (
                                                        <span
                                                            key={idx}
                                                            style={{
                                                                padding: '0.3rem 0.65rem',
                                                                borderRadius: 999,
                                                                background:
                                                                    'rgba(128,128,128,0.14)',
                                                                fontSize: '0.78rem',
                                                            }}
                                                        >
                                                            🎵 {item.song}{' '}
                                                            <span style={{ opacity: 0.7 }}>
                                                                ({item.by})
                                                            </span>
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {/* Potluck Board */}
                                        {socialProof.potluckList?.length > 0 && (
                                            <div style={{ marginTop: '0.85rem' }}>
                                                <div
                                                    style={{
                                                        fontSize: '0.78rem',
                                                        fontWeight: 800,
                                                        textTransform: 'uppercase',
                                                        letterSpacing: '0.06em',
                                                        color: theme.accent,
                                                        marginBottom: '0.45rem',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '0.35rem',
                                                    }}
                                                >
                                                    <Utensils size={14} /> Potluck Table
                                                </div>
                                                <div
                                                    style={{
                                                        display: 'flex',
                                                        flexWrap: 'wrap',
                                                        gap: '0.4rem',
                                                    }}
                                                >
                                                    {socialProof.potluckList.map((item, idx) => (
                                                        <span
                                                            key={idx}
                                                            style={{
                                                                padding: '0.3rem 0.65rem',
                                                                borderRadius: 999,
                                                                background:
                                                                    'rgba(128,128,128,0.14)',
                                                                fontSize: '0.78rem',
                                                            }}
                                                        >
                                                            🍲 {item.item}{' '}
                                                            <span style={{ opacity: 0.7 }}>
                                                                ({item.by})
                                                            </span>
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </section>
                        </div>
                    </div>
                )}

                {/* ============================================================== */}
                {/* TAB PANEL 4: ZERO-LOGIN SHARED PARTY PHOTO ALBUM               */}
                {/* ============================================================== */}
                {perks.enablePhotoWall && (
                    <div
                        id={`${uid}-panel-photos`}
                        role="tabpanel"
                        aria-labelledby={`${uid}-tab-photos`}
                        hidden={resolvedActiveTab !== 'photos'}
                    >
                        <div className="public-invite-tabpanel-inner">
                            <section className="public-invite-glass-card" style={cardSurfaceStyle}>
                                <PartyPhotoAlbum
                                    event={event}
                                    mode="guest"
                                    guest={guest}
                                    guestToken={guestToken}
                                    initialPhotos={
                                        Array.isArray(event.partyPhotos)
                                            ? event.partyPhotos
                                            : null
                                    }
                                    theme={theme}
                                    onRequireRsvp={() => {
                                        selectInviteTab('rsvp');
                                        if (!selectedChoice) {
                                            setSelectedChoice('going');
                                        }
                                        setTimeout(() => {
                                            rsvpSectionRef.current?.scrollIntoView?.({
                                                behavior: 'smooth',
                                                block: 'center',
                                            });
                                        }, 40);
                                    }}
                                />
                            </section>
                        </div>
                    </div>
                )}

                {showGallery && (
                    <div
                        style={{
                            position: 'fixed',
                            inset: 0,
                            zIndex: 9999,
                            background: '#0f172a',
                            display: 'flex',
                            flexDirection: 'column',
                        }}
                    >
                        <button
                            type="button"
                            onClick={() => setShowGallery(false)}
                            aria-label="Close gallery"
                            style={{
                                position: 'absolute',
                                top: 'max(16px, env(safe-area-inset-top))',
                                right: '20px',
                                zIndex: 10000,
                                background: 'rgba(0,0,0,0.4)',
                                border: '1px solid rgba(255,255,255,0.2)',
                                borderRadius: '50%',
                                width: '44px',
                                height: '44px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                color: 'white',
                            }}
                        >
                            <X size={24} />
                        </button>
                        <div style={{ height: '80px', flexShrink: 0 }} />
                        <div style={{ flexGrow: 1, overflowY: 'auto', padding: '0 20px 40px' }}>
                            <GalleryTab event={event} />
                        </div>
                    </div>
                )}

                {/* 6. PEAK-DOPAMINE POST-RSVP VIRAL GROWTH HOOK */}
                <aside
                    className="public-invite-glass-card"
                    style={{
                        ...cardSurfaceStyle,
                        textAlign: 'center',
                        border: hasCompletedRsvp
                            ? `1.5px solid ${theme.accent}`
                            : `1px solid ${theme.cardBorder}`,
                    }}
                >
                    <div
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            fontSize: '0.96rem',
                            fontWeight: 800,
                            marginBottom: '0.3rem',
                        }}
                    >
                        <Sparkles size={17} style={{ color: theme.accent }} />
                        Loved this interactive invite &amp; photo album?
                    </div>
                    <p
                        style={{
                            fontSize: '0.83rem',
                            color: theme.textSecondary,
                            margin: '0 auto 0.95rem',
                            maxWidth: '38ch',
                            lineHeight: 1.5,
                        }}
                    >
                        Design an AI-styled invite in 10 seconds, collect RSVPs, dietary needs &amp; shared party photos on one WhatsApp link — free on <strong>HostEze</strong>.
                    </p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0.55rem' }}>
                        <a
                            href="https://play.google.com/store/apps/details?id=com.hosteze.app&referrer=utm_source%3Dviral_invite%26utm_medium%3Dguest_pass%26utm_campaign%3Dpost_rsvp"
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                minHeight: 44,
                                padding: '0.55rem 1.1rem',
                                borderRadius: 12,
                                background: theme.buttonBg,
                                color: theme.buttonText,
                                fontWeight: 800,
                                fontSize: '0.85rem',
                                textDecoration: 'none',
                            }}
                        >
                            Get HostEze on Google Play
                        </a>
                        <Link
                            to="/signup"
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                minHeight: 44,
                                padding: '0.55rem 1rem',
                                borderRadius: 12,
                                border: `1px solid ${theme.cardBorder}`,
                                background: 'rgba(128,128,128,0.14)',
                                color: theme.textPrimary,
                                fontWeight: 700,
                                fontSize: '0.84rem',
                                textDecoration: 'none',
                            }}
                        >
                            Create Free Web Invite ↗
                        </Link>
                    </div>
                </aside>

                <footer style={{ textAlign: 'center', opacity: 0.72, fontSize: '0.75rem', marginTop: '0.25rem' }}>
                    Crafted with Host<i>Eze</i> ✨
                </footer>
            </div>

            <style>{`
                @keyframes spin {
                    to { transform: rotate(360deg); }
                }
            `}</style>
        </div>
    );
};

export default PublicInvitation;
