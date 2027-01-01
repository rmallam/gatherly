import React, { useState, useEffect, useRef, useId } from 'react';
import {
    X,
    Sparkles,
    Wand2,
    Copy,
    CheckCircle2,
    Image as ImageIcon,
    ExternalLink,
    Download,
    Share2,
    RotateCcw,
    Calendar,
    Clock,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useApp } from '../context/AppContext';
import API_URL from '../config/api';
import {
    INVITE_THEMES,
    getInviteTheme,
    getGroupInviteUrl,
    formatCleanVenueLine,
    parseLocalEventDate,
    formatTime12Hour,
    toTimeInputValue,
    formatEventTimeRange,
} from '../utils/inviteThemes';
import {
    preloadBackdropImage,
    renderInvitePosterSync,
    shareInvitePosterAndLink,
} from '../utils/invitePosterShare';
import './GenerateInviteModal.css';

const TONE_OPTIONS = ['Casual', 'Fun', 'Formal', 'Humorous'];

function toStudioDateInput(rawDate) {
    if (!rawDate) return '';
    const str = String(rawDate);
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
        return str.slice(0, 10);
    }
    const parsed = parseLocalEventDate(rawDate);
    if (!parsed) return '';
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

async function copyTextRobust(text) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // Fallback below for mobile WebViews or post-gesture contexts
    }
    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
    } catch {
        return false;
    }
}

const GenerateInviteModal = ({ isOpen, onClose, event, onInviteGenerated }) => {
    const { token: authToken } = useAuth();
    const { fetchEvents } = useApp();
    const dialogRef = useRef(null);
    const uid = useId();

    const token = authToken || (typeof window !== 'undefined' ? window.localStorage?.getItem?.('token') : null);
    const existingDesign = event?.inviteDesign || event?.data?.inviteDesign || {};

    const [tone, setTone] = useState(existingDesign.tone || 'Casual');
    const [vibePrompt, setVibePrompt] = useState(existingDesign.themePrompt || '');
    const [themeId, setThemeId] = useState(existingDesign.themeId || 'midnight-neon');
    const [supertitle, setSupertitle] = useState(existingDesign.supertitle || "YOU'RE INVITED");
    const [headline, setHeadline] = useState(existingDesign.headline || event?.title || '');
    const [message, setMessage] = useState(
        existingDesign.message ||
            'Join us for an unforgettable celebration! Tap below to RSVP in seconds — we cannot wait to celebrate with you.'
    );
    const [dressCode, setDressCode] = useState(existingDesign.dressCode || '');
    const [vibeTag, setVibeTag] = useState(existingDesign.vibeTag || '');
    const [whatsappBlurb, setWhatsappBlurb] = useState(existingDesign.whatsappBlurb || '');
    const [backdropUrl, setBackdropUrl] = useState(existingDesign.backdropUrl || null);
    const [floatingEmojis, setFloatingEmojis] = useState(existingDesign.floatingEmojis || null);
    const [studioDate, setStudioDate] = useState(() => toStudioDateInput(event?.date));
    const [studioTime24, setStudioTime24] = useState(() =>
        toTimeInputValue(
            event?.time24 || event?.data?.time24,
            event?.time || event?.data?.time
        )
    );
    const [studioEndTime24, setStudioEndTime24] = useState(() =>
        toTimeInputValue(
            event?.endTime24 || event?.data?.endTime24,
            event?.endTime || event?.data?.endTime
        )
    );
    const [guestPerks, setGuestPerks] = useState({
        allowOpenRsvp: existingDesign.guestPerks?.allowOpenRsvp !== false,
        askDietary: existingDesign.guestPerks?.askDietary !== false,
        enableSongRequests: existingDesign.guestPerks?.enableSongRequests !== false,
        enablePotluck: Boolean(existingDesign.guestPerks?.enablePotluck),
        showGuestWall: existingDesign.guestPerks?.showGuestWall !== false,
        enablePhotoWall: existingDesign.guestPerks?.enablePhotoWall !== false,
        enableQrPass: Boolean(existingDesign.guestPerks?.enableQrPass),
    });

    const [sharedBackdrops, setSharedBackdrops] = useState([]);
    const [aiArtCredits, setAiArtCredits] = useState(null);
    const [isStyling, setIsStyling] = useState(false);
    const [isGeneratingArt, setIsGeneratingArt] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [copiedLink, setCopiedLink] = useState(false);
    const [statusMessage, setStatusMessage] = useState('');
    const [errorMessage, setErrorMessage] = useState('');

    useEffect(() => {
        if (!isOpen || !event) return;
        const d = event.inviteDesign || event.data?.inviteDesign || {};
        setTone(d.tone || 'Casual');
        setVibePrompt(d.themePrompt || '');
        setThemeId(d.themeId || 'midnight-neon');
        setSupertitle(d.supertitle || "YOU'RE INVITED");
        setHeadline(d.headline || event.title || '');
        setMessage(
            d.message ||
                'Join us for an unforgettable celebration! Tap below to RSVP in seconds — we cannot wait to celebrate with you.'
        );
        setDressCode(d.dressCode || '');
        setVibeTag(d.vibeTag || '');
        setWhatsappBlurb(d.whatsappBlurb || '');
        setBackdropUrl(d.backdropUrl || null);
        setFloatingEmojis(d.floatingEmojis || null);
        setStudioDate(toStudioDateInput(event.date));
        setStudioTime24(
            toTimeInputValue(
                event.time24 || event.data?.time24,
                event.time || event.data?.time
            )
        );
        setStudioEndTime24(
            toTimeInputValue(
                event.endTime24 || event.data?.endTime24,
                event.endTime || event.data?.endTime
            )
        );
        setGuestPerks({
            allowOpenRsvp: d.guestPerks?.allowOpenRsvp !== false,
            askDietary: d.guestPerks?.askDietary !== false,
            enableSongRequests: d.guestPerks?.enableSongRequests !== false,
            enablePotluck: Boolean(d.guestPerks?.enablePotluck),
            showGuestWall: d.guestPerks?.showGuestWall !== false,
            enablePhotoWall: d.guestPerks?.enablePhotoWall !== false,
            enableQrPass: Boolean(d.guestPerks?.enableQrPass),
        });
        setStatusMessage('');
        setErrorMessage('');
    }, [isOpen, event?.id]);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (isOpen && event) {
            if (!dialog.open) {
                dialog.showModal();
            }
        } else if (dialog.open) {
            dialog.close();
        }
    }, [isOpen, event]);

    useEffect(() => {
        if (!isOpen || !token) return;
        let cancelled = false;
        fetch(`${API_URL}/invites/themes`, {
            headers: { Authorization: `Bearer ${token}` },
        })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (!cancelled && data?.sharedBackdrops) {
                    setSharedBackdrops(data.sharedBackdrops);
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [isOpen, token]);

    const backdropImgRef = useRef(null);
    useEffect(() => {
        if (!backdropUrl) {
            backdropImgRef.current = null;
            return;
        }
        let cancelled = false;
        preloadBackdropImage(backdropUrl).then((img) => {
            if (!cancelled) {
                backdropImgRef.current = img;
            }
        });
        return () => {
            cancelled = true;
        };
    }, [backdropUrl]);

    if (!event) return null;

    const activeTheme = getInviteTheme(themeId);
    const groupInviteUrl = getGroupInviteUrl(event.id);
    const previewEmojis = floatingEmojis || activeTheme.emojis;
    const cleanVenueText = formatCleanVenueLine(event);

    const formattedStudioStart = formatTime12Hour(studioTime24);
    const formattedStudioEnd = studioTime24 ? formatTime12Hour(studioEndTime24) : '';
    const liveEventSchedule = {
        date: studioDate || '',
        time: formattedStudioStart || '',
        time24: studioTime24 || '',
        endTime: formattedStudioEnd || '',
        endTime24: studioTime24 && studioEndTime24 ? studioEndTime24 : '',
    };
    const previewEventWithSchedule = {
        ...event,
        date: studioDate || event.date,
        time: liveEventSchedule.time,
        time24: liveEventSchedule.time24,
        endTime: liveEventSchedule.endTime,
        endTime24: liveEventSchedule.endTime24,
    };
    const previewTimeRange = formatEventTimeRange(previewEventWithSchedule);

    const buildCurrentDesignPayload = () => ({
        themeId,
        tone,
        themePrompt: vibePrompt,
        supertitle,
        headline: headline || event.title,
        message,
        dressCode,
        vibeTag: vibeTag || activeTheme.name,
        whatsappBlurb,
        backdropUrl,
        floatingEmojis: previewEmojis,
        guestPerks,
    });

    const applyServerDesign = (design) => {
        if (!design) return;
        if (design.themeId) setThemeId(design.themeId);
        if (design.supertitle) setSupertitle(design.supertitle);
        if (design.headline) setHeadline(design.headline);
        if (design.message) setMessage(design.message);
        if (design.dressCode !== undefined) setDressCode(design.dressCode || '');
        if (design.vibeTag !== undefined) setVibeTag(design.vibeTag || '');
        if (design.whatsappBlurb !== undefined) setWhatsappBlurb(design.whatsappBlurb || '');
        if (design.backdropUrl !== undefined) setBackdropUrl(design.backdropUrl);
        if (design.floatingEmojis) setFloatingEmojis(design.floatingEmojis);
        if (design.guestPerks) setGuestPerks((prev) => ({ ...prev, ...design.guestPerks }));
    };

    const handleMagicStyle = async () => {
        setIsStyling(true);
        setErrorMessage('');
        setStatusMessage('');
        try {
            const res = await fetch(`${API_URL}/events/${event.id}/ai-invite-design`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    tone,
                    theme: vibePrompt,
                    autoSave: true,
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Failed to generate AI invite style');

            applyServerDesign(data.inviteDesign);
            if (data.aiArtCredits) setAiArtCredits(data.aiArtCredits);
            setStatusMessage('✨ AI styled your theme, copy & guest perks!');
            fetchEvents?.();
        } catch (err) {
            setErrorMessage(err.message);
        } finally {
            setIsStyling(false);
        }
    };

    const handleGenerateCustomArt = async (cachedBackdropId = null) => {
        setIsGeneratingArt(true);
        setErrorMessage('');
        setStatusMessage('');
        try {
            const res = await fetch(`${API_URL}/events/${event.id}/ai-invite-backdrop`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    tone,
                    theme: vibePrompt || activeTheme.name,
                    themeId,
                    cachedBackdropId,
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                if (data.aiArtCredits) setAiArtCredits(data.aiArtCredits);
                throw new Error(data.message || data.error || 'Could not generate custom artwork');
            }

            applyServerDesign(data.inviteDesign);
            if (data.aiArtCredits) setAiArtCredits(data.aiArtCredits);
            setStatusMessage(
                cachedBackdropId
                    ? '🎨 Community backdrop applied (0 credits used)!'
                    : '🎨 Custom AI backdrop generated & saved!'
            );
            fetchEvents?.();
        } catch (err) {
            setErrorMessage(err.message);
        } finally {
            setIsGeneratingArt(false);
        }
    };

    const persistDesign = async ({ silent = false } = {}) => {
        if (!silent) {
            setIsSaving(true);
            setErrorMessage('');
        }
        try {
            const payload = buildCurrentDesignPayload();
            const res = await fetch(`${API_URL}/events/${event.id}/invite-design`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    inviteDesign: payload,
                    eventSchedule: liveEventSchedule,
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Failed to save invite design');

            fetchEvents?.();
            if (onInviteGenerated) {
                onInviteGenerated(data.inviteDesign);
            }
            return data.inviteDesign;
        } catch (err) {
            if (!silent) throw err;
            console.warn('Background design save skipped:', err.message);
            return buildCurrentDesignPayload();
        } finally {
            if (!silent) setIsSaving(false);
        }
    };

    const handleSaveOnly = async () => {
        try {
            await persistDesign();
            setStatusMessage('✓ Invite saved! Every guest link now uses this design.');
        } catch (err) {
            setErrorMessage(err.message);
        }
    };

    // Execute copy immediately inside the user tap gesture (never blocked by network latency)
    const handleCopyGroupLink = async () => {
        setErrorMessage('');
        const copied = await copyTextRobust(groupInviteUrl);
        if (copied) {
            setCopiedLink(true);
            setStatusMessage('🔗 Group RSVP link copied! Paste it into any WhatsApp group.');
            setTimeout(() => setCopiedLink(false), 2500);
        } else {
            setErrorMessage(`Copy link manually: ${groupInviteUrl}`);
        }
        persistDesign({ silent: true });
    };

    // Shares BOTH the 900x1200 Poster Image AND the RSVP message + link synchronously inside the tap gesture
    const handleShareWhatsAppGroup = async () => {
        setErrorMessage('');
        const currentDesign = buildCurrentDesignPayload();
        const eventWithDesign = { ...previewEventWithSchedule, inviteDesign: currentDesign };
        const prebuiltPoster = renderInvitePosterSync(eventWithDesign, backdropImgRef.current);

        // Save latest tweaks silently in parallel so transient user-gesture activation is never lost
        persistDesign({ silent: true });

        const result = await shareInvitePosterAndLink({
            event: eventWithDesign,
            inviteUrl: groupInviteUrl,
            prebuiltPoster,
        });
        if (result.mode === 'desktop-download-and-wa') {
            setStatusMessage('📥 Poster PNG downloaded & WhatsApp opened — attach the poster image to your message!');
        }
    };

    const handleDownloadPoster = async () => {
        setErrorMessage('');
        const currentDesign = buildCurrentDesignPayload();
        const eventWithDesign = { ...previewEventWithSchedule, inviteDesign: currentDesign };
        const localPoster = renderInvitePosterSync(eventWithDesign, backdropImgRef.current);

        persistDesign({ silent: true });

        const link = document.createElement('a');
        if (localPoster?.dataUrl) {
            link.href = localPoster.dataUrl;
            link.download = localPoster.filename || 'hosteze-invite-poster.png';
        } else {
            link.href = `${API_URL}/public/events/${event.id}/poster.png?download=1&v=${Date.now()}`;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.download = 'hosteze-invite-poster.png';
        }
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setStatusMessage('📥 Invite poster PNG downloaded!');
    };

    const parsedPreviewDate = parseLocalEventDate(previewEventWithSchedule.date);
    const formattedPreviewDate = parsedPreviewDate
        ? parsedPreviewDate.toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
          })
        : 'Date TBD';

    return (
        <dialog
            ref={dialogRef}
            className="invite-studio-dialog"
            aria-labelledby={`${uid}-studio-title`}
            onClose={onClose}
            onClick={(e) => {
                if (e.target === dialogRef.current) {
                    onClose();
                }
            }}
        >
            {/* Studio Header */}
            <div className="invite-studio-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0, flex: 1 }}>
                    <div
                        style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            background: 'linear-gradient(135deg, #6366f1, #ec4899)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                        }}
                    >
                        <Sparkles size={17} color="#fff" />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                        <h1
                            id={`${uid}-studio-title`}
                            style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700, color: '#f8fafc', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                        >
                            AI Invite Studio
                        </h1>
                        <p style={{ margin: 0, fontSize: '0.72rem', color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            Themed RSVP page + WhatsApp poster
                        </p>
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}>
                    <a
                        href={`/invite/${event.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            padding: '0.42rem 0.65rem',
                            borderRadius: 10,
                            fontSize: '0.76rem',
                            fontWeight: 600,
                            color: '#cbd5e1',
                            background: 'rgba(255,255,255,0.07)',
                            textDecoration: 'none',
                        }}
                    >
                        Preview <ExternalLink size={13} />
                    </a>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close AI Invite Studio"
                        style={{
                            width: 36,
                            height: 36,
                            borderRadius: 10,
                            border: 'none',
                            background: 'rgba(255,255,255,0.06)',
                            color: '#cbd5e1',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        <X size={19} />
                    </button>
                </div>
            </div>

            {/* Studio Split Workspace */}
            <div className="invite-studio-body">
                {/*Status / Error Banner right at top of scroll view so mobile users always see feedback */}
                {(statusMessage || errorMessage) && (
                    <div
                        role="status"
                        aria-live="polite"
                        style={{
                            gridColumn: '1 / -1',
                            padding: '0.65rem 0.9rem',
                            borderRadius: 12,
                            fontSize: '0.83rem',
                            fontWeight: 600,
                            background: errorMessage
                                ? 'rgba(239, 68, 68, 0.16)'
                                : 'rgba(16, 185, 129, 0.16)',
                            border: `1px solid ${
                                errorMessage ? 'rgba(239, 68, 68, 0.4)' : 'rgba(16, 185, 129, 0.4)'
                            }`,
                            color: errorMessage ? '#fca5a5' : '#6ee7b7',
                        }}
                    >
                        {errorMessage || statusMessage}
                    </div>
                )}

                {/* LEFT: Live Poster & Interactive Guest Page Preview */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                    <div
                        className="invite-preview-card"
                        style={{
                            background: backdropUrl
                                ? `url(${backdropUrl}) center / cover no-repeat`
                                : activeTheme.pageBg,
                            border: `1.5px solid ${activeTheme.cardBorder}`,
                            color: backdropUrl ? '#ffffff' : activeTheme.textPrimary,
                            fontFamily: activeTheme.bodyFont,
                        }}
                    >
                        {backdropUrl && <div className="invite-preview-scrim" />}

                        <div style={{ position: 'relative', zIndex: 1 }}>
                            <div style={{ fontSize: '1.2rem', letterSpacing: '0.3rem', marginBottom: '0.35rem' }}>
                                {previewEmojis.slice(0, 3).join(' ')}
                            </div>
                            <div
                                style={{
                                    fontSize: '0.68rem',
                                    fontWeight: 700,
                                    letterSpacing: '0.18em',
                                    textTransform: 'uppercase',
                                    color: activeTheme.accent,
                                }}
                            >
                                {supertitle || "YOU'RE INVITED"}
                            </div>
                        </div>

                        <div style={{ position: 'relative', zIndex: 1 }}>
                            <h2
                                style={{
                                    fontFamily: activeTheme.headlineFont,
                                    fontSize: '1.65rem',
                                    fontWeight: 800,
                                    lineHeight: 1.15,
                                    margin: '0 0 0.5rem',
                                    color: backdropUrl ? '#ffffff' : activeTheme.textPrimary,
                                }}
                            >
                                {headline || event.title}
                            </h2>
                            <p
                                style={{
                                    fontSize: '0.83rem',
                                    lineHeight: 1.45,
                                    margin: '0 auto 0.75rem',
                                    maxWidth: '32ch',
                                    color: backdropUrl ? '#e2e8f0' : activeTheme.textSecondary,
                                }}
                            >
                                {message}
                            </p>

                            <div
                                style={{
                                    display: 'inline-flex',
                                    flexDirection: 'column',
                                    gap: '0.2rem',
                                    padding: '0.55rem 0.9rem',
                                    borderRadius: 13,
                                    background: backdropUrl
                                        ? 'rgba(15, 23, 42, 0.72)'
                                        : activeTheme.cardBg,
                                    border: `1px solid ${activeTheme.cardBorder}`,
                                    fontSize: '0.78rem',
                                    maxWidth: '100%',
                                }}
                            >
                                <strong>
                                    📅 {formattedPreviewDate}
                                    {previewTimeRange ? ` • ${previewTimeRange}` : ''}
                                </strong>
                                {cleanVenueText && (
                                    <span style={{ opacity: 0.9 }}>📍 {cleanVenueText}</span>
                                )}
                                {dressCode && (
                                    <span style={{ color: activeTheme.accent, fontWeight: 600 }}>
                                        👗 {dressCode}
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Simulated Guest Buttons */}
                        <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.35rem' }}>
                                <span
                                    style={{
                                        padding: '0.45rem 0.3rem',
                                        borderRadius: 9,
                                        background: activeTheme.buttonBg,
                                        color: activeTheme.buttonText,
                                        fontSize: '0.74rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    Going 🎉
                                </span>
                                <span
                                    style={{
                                        padding: '0.45rem 0.3rem',
                                        borderRadius: 9,
                                        background: 'rgba(255,255,255,0.14)',
                                        fontSize: '0.74rem',
                                        fontWeight: 600,
                                    }}
                                >
                                    Maybe 🤔
                                </span>
                                <span
                                    style={{
                                        padding: '0.45rem 0.3rem',
                                        borderRadius: 9,
                                        background: 'rgba(255,255,255,0.1)',
                                        fontSize: '0.74rem',
                                        fontWeight: 600,
                                    }}
                                >
                                    No
                                </span>
                            </div>
                            <div style={{ fontSize: '0.68rem', opacity: 0.82 }}>
                                {[
                                    guestPerks.allowOpenRsvp && '10s Group RSVP',
                                    guestPerks.enableSongRequests && '🎵 Song Requests',
                                    guestPerks.enablePotluck && '🍲 Potluck',
                                    guestPerks.enablePhotoWall !== false && '📸 Party Photos',
                                    guestPerks.enableQrPass && '🎟️ Door QR Pass',
                                ]
                                    .filter(Boolean)
                                    .join(' • ')}
                            </div>
                        </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button
                            type="button"
                            onClick={handleDownloadPoster}
                            style={{
                                flex: 1,
                                minHeight: 40,
                                borderRadius: 10,
                                border: '1px solid rgba(255,255,255,0.14)',
                                background: 'rgba(30,41,59,0.7)',
                                color: '#e2e8f0',
                                fontSize: '0.79rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '0.4rem',
                            }}
                        >
                            <Download size={14} /> Download Poster PNG
                        </button>
                        {backdropUrl && (
                            <button
                                type="button"
                                onClick={() => setBackdropUrl(null)}
                                title="Switch back to clean vector theme"
                                style={{
                                    minHeight: 40,
                                    padding: '0 0.7rem',
                                    borderRadius: 10,
                                    border: '1px solid rgba(255,255,255,0.14)',
                                    background: 'rgba(30,41,59,0.7)',
                                    color: '#cbd5e1',
                                    fontSize: '0.78rem',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.35rem',
                                }}
                            >
                                <RotateCcw size={13} /> Vector
                            </button>
                        )}
                    </div>
                </div>

                {/* RIGHT: AI Magic Controls, Theme Gallery & Guest Perks */}
                <div className="invite-studio-controls">
                    {/* 0. Quick Event Date, Start Time & End Time (Synced to Invite & Calendar) */}
                    <fieldset className="invite-fieldset">
                        <legend>📅 Event Date &amp; Time (Invite Card &amp; Calendar)</legend>
                        <div
                            style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))',
                                gap: '0.55rem',
                            }}
                        >
                            <div>
                                <label
                                    htmlFor={`${uid}-studio-date`}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        fontSize: '0.75rem',
                                        color: '#cbd5e1',
                                        marginBottom: 4,
                                        fontWeight: 600,
                                    }}
                                >
                                    <Calendar size={13} /> Date
                                </label>
                                <input
                                    id={`${uid}-studio-date`}
                                    name="eventDate"
                                    type="date"
                                    className="invite-studio-input"
                                    style={{ colorScheme: 'dark' }}
                                    value={studioDate}
                                    onChange={(e) => setStudioDate(e.target.value)}
                                />
                            </div>
                            <div>
                                <label
                                    htmlFor={`${uid}-studio-start-time`}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        fontSize: '0.75rem',
                                        color: '#cbd5e1',
                                        marginBottom: 4,
                                        fontWeight: 600,
                                    }}
                                >
                                    <Clock size={13} /> Start Time
                                </label>
                                <input
                                    id={`${uid}-studio-start-time`}
                                    name="eventStartTime"
                                    type="time"
                                    className="invite-studio-input"
                                    style={{ colorScheme: 'dark' }}
                                    value={studioTime24}
                                    onChange={(e) => setStudioTime24(e.target.value)}
                                />
                            </div>
                            <div>
                                <label
                                    htmlFor={`${uid}-studio-end-time`}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        fontSize: '0.75rem',
                                        color: '#cbd5e1',
                                        marginBottom: 4,
                                        fontWeight: 600,
                                    }}
                                >
                                    <Clock size={13} /> End Time
                                </label>
                                <input
                                    id={`${uid}-studio-end-time`}
                                    name="eventEndTime"
                                    type="time"
                                    className="invite-studio-input"
                                    style={{ colorScheme: 'dark' }}
                                    value={studioEndTime24}
                                    onChange={(e) => setStudioEndTime24(e.target.value)}
                                />
                            </div>
                        </div>
                    </fieldset>

                    {/* 1. AI Magic Copy & Theme Styler */}
                    <fieldset className="invite-fieldset">
                        <legend>1. Describe Your Vibe (AI Auto-Styles Copy &amp; Theme)</legend>

                        <div style={{ marginBottom: '0.55rem' }}>
                            <label
                                htmlFor={`${uid}-vibe-input`}
                                style={{
                                    display: 'block',
                                    fontSize: '0.78rem',
                                    color: '#cbd5e1',
                                    marginBottom: '0.25rem',
                                    fontWeight: 600,
                                }}
                            >
                                Event Vibe or Theme Prompt
                            </label>
                            <input
                                id={`${uid}-vibe-input`}
                                name="vibePrompt"
                                type="text"
                                className="invite-studio-input"
                                value={vibePrompt}
                                onChange={(e) => setVibePrompt(e.target.value)}
                                placeholder="e.g. Rooftop sunset spritz, Diwali gold, Kids safari..."
                            />
                        </div>

                        <div className="invite-tone-radios" role="radiogroup" aria-label="Invitation tone">
                            {TONE_OPTIONS.map((t) => {
                                const radioId = `${uid}-tone-${t}`;
                                return (
                                    <div key={t} className="invite-tone-option">
                                        <input
                                            id={radioId}
                                            type="radio"
                                            name="inviteTone"
                                            value={t}
                                            checked={tone === t}
                                            onChange={() => setTone(t)}
                                        />
                                        <label htmlFor={radioId}>{t}</label>
                                    </div>
                                );
                            })}
                        </div>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.65rem' }}>
                            <button
                                type="button"
                                onClick={handleMagicStyle}
                                disabled={isStyling}
                                style={{
                                    flex: '1 1 180px',
                                    minHeight: 44,
                                    padding: '0.6rem 0.9rem',
                                    borderRadius: 11,
                                    border: 'none',
                                    background: 'linear-gradient(135deg, #6366f1, #a855f7)',
                                    color: '#fff',
                                    fontWeight: 700,
                                    fontSize: '0.85rem',
                                    cursor: isStyling ? 'wait' : 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '0.4rem',
                                }}
                            >
                                <Wand2 size={16} />
                                {isStyling ? 'Styling Magic...' : '✨ Magic Style Copy & Theme (Free)'}
                            </button>

                            <button
                                type="button"
                                onClick={() => handleGenerateCustomArt(null)}
                                disabled={isGeneratingArt}
                                style={{
                                    flex: '1 1 170px',
                                    minHeight: 44,
                                    padding: '0.6rem 0.85rem',
                                    borderRadius: 11,
                                    border: '1px solid rgba(236, 72, 153, 0.45)',
                                    background: 'rgba(236, 72, 153, 0.14)',
                                    color: '#fbcfe8',
                                    fontWeight: 700,
                                    fontSize: '0.82rem',
                                    cursor: isGeneratingArt ? 'wait' : 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '0.35rem',
                                }}
                            >
                                <ImageIcon size={15} />
                                {isGeneratingArt
                                    ? 'Painting Backdrop...'
                                    : `🎨 Custom AI Art${
                                          aiArtCredits ? ` (${aiArtCredits.remaining} left)` : ''
                                      }`}
                            </button>
                        </div>
                    </fieldset>

                    {/* 2. Instant Designer Themes */}
                    <fieldset className="invite-fieldset">
                        <legend>2. Designer Themes (Instant &amp; Unlimited)</legend>
                        <div className="invite-theme-grid">
                            {INVITE_THEMES.map((t) => (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => {
                                        setThemeId(t.id);
                                        setFloatingEmojis(t.emojis);
                                    }}
                                    className={`invite-theme-swatch ${themeId === t.id ? 'is-selected' : ''}`}
                                >
                                    <span
                                        aria-hidden="true"
                                        style={{
                                            width: '100%',
                                            height: 20,
                                            borderRadius: 6,
                                            background: t.swatch,
                                            display: 'block',
                                        }}
                                    />
                                    <span style={{ fontSize: '0.76rem', fontWeight: 700, lineHeight: 1.15 }}>
                                        {t.emojis[0]} {t.name}
                                    </span>
                                </button>
                            ))}
                        </div>

                        {sharedBackdrops.length > 0 && (
                            <div style={{ marginTop: '0.7rem' }}>
                                <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginBottom: '0.35rem', fontWeight: 600 }}>
                                    Trending AI Artworks (Free — 0 credits):
                                </div>
                                <div style={{ display: 'flex', gap: '0.45rem', overflowX: 'auto', paddingBottom: '0.2rem' }}>
                                    {sharedBackdrops.slice(0, 8).map((sb) => (
                                        <button
                                            key={sb.id}
                                            type="button"
                                            onClick={() => handleGenerateCustomArt(sb.id)}
                                            title={`Apply ${sb.label}`}
                                            style={{
                                                width: 60,
                                                height: 72,
                                                flexShrink: 0,
                                                borderRadius: 10,
                                                border:
                                                    backdropUrl === sb.image_data
                                                        ? '2px solid #a855f7'
                                                        : '1px solid rgba(255,255,255,0.18)',
                                                background: `url(${sb.image_data}) center / cover no-repeat`,
                                                cursor: 'pointer',
                                            }}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}
                    </fieldset>

                    {/* 3. Guest Interactive Perks */}
                    <fieldset className="invite-fieldset">
                        <legend>3. Interactive Guest Perks</legend>
                        <div className="invite-perk-grid">
                            <label className="invite-perk-label">
                                <input
                                    type="checkbox"
                                    checked={guestPerks.allowOpenRsvp}
                                    onChange={(e) =>
                                        setGuestPerks({ ...guestPerks, allowOpenRsvp: e.target.checked })
                                    }
                                />
                                <span>Open WhatsApp Group RSVP (+1s)</span>
                            </label>
                            <label className="invite-perk-label">
                                <input
                                    type="checkbox"
                                    checked={guestPerks.askDietary}
                                    onChange={(e) =>
                                        setGuestPerks({ ...guestPerks, askDietary: e.target.checked })
                                    }
                                />
                                <span>🥗 Collect Dietary Preferences</span>
                            </label>
                            <label className="invite-perk-label">
                                <input
                                    type="checkbox"
                                    checked={guestPerks.enableSongRequests}
                                    onChange={(e) =>
                                        setGuestPerks({
                                            ...guestPerks,
                                            enableSongRequests: e.target.checked,
                                        })
                                    }
                                />
                                <span>🎵 Party Song Requests</span>
                            </label>
                            <label className="invite-perk-label">
                                <input
                                    type="checkbox"
                                    checked={guestPerks.enablePotluck}
                                    onChange={(e) =>
                                        setGuestPerks({ ...guestPerks, enablePotluck: e.target.checked })
                                    }
                                />
                                <span>🍲 Potluck ("What I'm Bringing")</span>
                            </label>
                            <label className="invite-perk-label">
                                <input
                                    type="checkbox"
                                    checked={guestPerks.enablePhotoWall !== false}
                                    onChange={(e) =>
                                        setGuestPerks({ ...guestPerks, enablePhotoWall: e.target.checked })
                                    }
                                />
                                <span>📸 Shared Party Photo Album</span>
                            </label>
                            <label className="invite-perk-label">
                                <input
                                    type="checkbox"
                                    checked={Boolean(guestPerks.enableQrPass)}
                                    onChange={(e) =>
                                        setGuestPerks({ ...guestPerks, enableQrPass: e.target.checked })
                                    }
                                />
                                <span>🎟️ Door Check-In QR Pass (Ticketed / Venue Events)</span>
                            </label>
                        </div>
                    </fieldset>

                    {/* 4. Fine-Tune Copy */}
                    <details className="invite-fieldset" style={{ cursor: 'pointer' }}>
                        <summary style={{ fontSize: '0.8rem', fontWeight: 700, color: '#cbd5e1' }}>
                            ✏️ Fine-Tune Headline, Note &amp; Dress Code
                        </summary>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.7rem' }}>
                            <div>
                                <label
                                    htmlFor={`${uid}-headline`}
                                    style={{ display: 'block', fontSize: '0.76rem', color: '#94a3b8', marginBottom: 4 }}
                                >
                                    Poster Headline
                                </label>
                                <input
                                    id={`${uid}-headline`}
                                    type="text"
                                    className="invite-studio-input"
                                    value={headline}
                                    onChange={(e) => setHeadline(e.target.value)}
                                />
                            </div>
                            <div>
                                <label
                                    htmlFor={`${uid}-dress`}
                                    style={{ display: 'block', fontSize: '0.76rem', color: '#94a3b8', marginBottom: 4 }}
                                >
                                    Dress Code / Vibe Pill (Optional)
                                </label>
                                <input
                                    id={`${uid}-dress`}
                                    type="text"
                                    className="invite-studio-input"
                                    value={dressCode}
                                    onChange={(e) => setDressCode(e.target.value)}
                                    placeholder="e.g. Festive Gold, Smart Casual, Poolside Chic"
                                />
                            </div>
                            <div>
                                <label
                                    htmlFor={`${uid}-msg`}
                                    style={{ display: 'block', fontSize: '0.76rem', color: '#94a3b8', marginBottom: 4 }}
                                >
                                    Invitation Note
                                </label>
                                <textarea
                                    id={`${uid}-msg`}
                                    rows={3}
                                    className="invite-studio-input"
                                    style={{ minHeight: 72, resize: 'vertical' }}
                                    value={message}
                                    onChange={(e) => setMessage(e.target.value)}
                                />
                            </div>
                        </div>
                    </details>
                </div>
            </div>

            {/* Responsive Mobile-Safe Footer Bar */}
            <div className="invite-studio-footer">
                <button
                    type="button"
                    onClick={handleSaveOnly}
                    disabled={isSaving}
                    style={{
                        minHeight: 42,
                        padding: '0.5rem 0.7rem',
                        borderRadius: 11,
                        border: '1px solid rgba(255,255,255,0.16)',
                        background: 'rgba(30,41,59,0.85)',
                        color: '#e2e8f0',
                        fontWeight: 600,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        minWidth: 0,
                    }}
                >
                    {isSaving ? 'Saving...' : 'Save Design'}
                </button>

                <button
                    type="button"
                    onClick={handleCopyGroupLink}
                    style={{
                        minHeight: 42,
                        padding: '0.5rem 0.7rem',
                        borderRadius: 11,
                        border: '1px solid rgba(99, 102, 241, 0.45)',
                        background: 'rgba(99, 102, 241, 0.18)',
                        color: '#c7d2fe',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.35rem',
                        minWidth: 0,
                    }}
                >
                    {copiedLink ? <CheckCircle2 size={15} color="#34d399" /> : <Copy size={15} />}
                    {copiedLink ? 'Copied!' : 'Copy Group Link'}
                </button>

                <button
                    type="button"
                    onClick={handleShareWhatsAppGroup}
                    className="invite-studio-whatsapp-btn"
                    style={{
                        minHeight: 44,
                        padding: '0.55rem 0.95rem',
                        borderRadius: 11,
                        border: 'none',
                        background: '#25D366',
                        color: '#052e16',
                        fontWeight: 800,
                        fontSize: '0.86rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.4rem',
                        minWidth: 0,
                    }}
                >
                    <Share2 size={16} /> Share on WhatsApp
                </button>
            </div>
        </dialog>
    );
};

export default GenerateInviteModal;
