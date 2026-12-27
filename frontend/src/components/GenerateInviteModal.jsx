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
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useApp } from '../context/AppContext';
import API_URL from '../config/api';
import {
    INVITE_THEMES,
    getInviteTheme,
    getGroupInviteUrl,
    buildCleanWhatsAppInviteText,
} from '../utils/inviteThemes';
import './GenerateInviteModal.css';

const TONE_OPTIONS = ['Casual', 'Fun', 'Formal', 'Humorous'];

const GenerateInviteModal = ({ isOpen, onClose, event, onInviteGenerated }) => {
    const { token } = useAuth();
    const { fetchEvents } = useApp();
    const dialogRef = useRef(null);
    const uid = useId();

    const existingDesign = event?.inviteDesign || event?.data?.inviteDesign || {};

    const [tone, setTone] = useState(existingDesign.tone || 'Casual');
    const [vibePrompt, setVibePrompt] = useState(existingDesign.themePrompt || '');
    const [themeId, setThemeId] = useState(existingDesign.themeId || 'midnight-neon');
    const [supertitle, setSupertitle] = useState(existingDesign.supertitle || "YOU'RE INVITED");
    const [headline, setHeadline] = useState(existingDesign.headline || event?.title || '');
    const [message, setMessage] = useState(
        existingDesign.message ||
            'Join us for an unforgettable celebration! Tap below to RSVP in seconds and grab your digital entry pass.'
    );
    const [dressCode, setDressCode] = useState(existingDesign.dressCode || '');
    const [vibeTag, setVibeTag] = useState(existingDesign.vibeTag || '');
    const [whatsappBlurb, setWhatsappBlurb] = useState(existingDesign.whatsappBlurb || '');
    const [backdropUrl, setBackdropUrl] = useState(existingDesign.backdropUrl || null);
    const [floatingEmojis, setFloatingEmojis] = useState(existingDesign.floatingEmojis || null);
    const [guestPerks, setGuestPerks] = useState({
        allowOpenRsvp: existingDesign.guestPerks?.allowOpenRsvp !== false,
        askDietary: existingDesign.guestPerks?.askDietary !== false,
        enableSongRequests: existingDesign.guestPerks?.enableSongRequests !== false,
        enablePotluck: Boolean(existingDesign.guestPerks?.enablePotluck),
        showGuestWall: existingDesign.guestPerks?.showGuestWall !== false,
    });

    const [sharedBackdrops, setSharedBackdrops] = useState([]);
    const [aiArtCredits, setAiArtCredits] = useState(null);
    const [isStyling, setIsStyling] = useState(false);
    const [isGeneratingArt, setIsGeneratingArt] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [copiedLink, setCopiedLink] = useState(false);
    const [statusMessage, setStatusMessage] = useState('');
    const [errorMessage, setErrorMessage] = useState('');

    // Sync state when modal opens for an event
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
                'Join us for an unforgettable celebration! Tap below to RSVP in seconds and grab your digital entry pass.'
        );
        setDressCode(d.dressCode || '');
        setVibeTag(d.vibeTag || '');
        setWhatsappBlurb(d.whatsappBlurb || '');
        setBackdropUrl(d.backdropUrl || null);
        setFloatingEmojis(d.floatingEmojis || null);
        setGuestPerks({
            allowOpenRsvp: d.guestPerks?.allowOpenRsvp !== false,
            askDietary: d.guestPerks?.askDietary !== false,
            enableSongRequests: d.guestPerks?.enableSongRequests !== false,
            enablePotluck: Boolean(d.guestPerks?.enablePotluck),
            showGuestWall: d.guestPerks?.showGuestWall !== false,
        });
        setStatusMessage('');
        setErrorMessage('');
    }, [isOpen, event?.id]);

    // Open/close native <dialog> via showModal() per Modern Web Guidance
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

    // Load community cached AI backdrops ($0 reuse)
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

    if (!event) return null;

    const activeTheme = getInviteTheme(themeId);
    const groupInviteUrl = getGroupInviteUrl(event.id);
    const previewEmojis = floatingEmojis || activeTheme.emojis;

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
            const data = await res.json();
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
            const data = await res.json();
            if (!res.ok) {
                if (data.aiArtCredits) setAiArtCredits(data.aiArtCredits);
                throw new Error(data.message || data.error || 'Could not generate custom artwork');
            }

            applyServerDesign(data.inviteDesign);
            if (data.aiArtCredits) setAiArtCredits(data.aiArtCredits);
            setStatusMessage(
                cachedBackdropId
                    ? '🎨 Community backdrop applied (0 credits used)!'
                    : '🎨 Custom AI backdrop generated & saved to your invite!'
            );
            fetchEvents?.();
        } catch (err) {
            setErrorMessage(err.message);
        } finally {
            setIsGeneratingArt(false);
        }
    };

    const persistDesign = async () => {
        setIsSaving(true);
        setErrorMessage('');
        try {
            const payload = buildCurrentDesignPayload();
            const res = await fetch(`${API_URL}/events/${event.id}/invite-design`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ inviteDesign: payload }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to save invite design');

            await fetchEvents?.();
            if (onInviteGenerated) {
                onInviteGenerated(data.inviteDesign);
            }
            return data.inviteDesign;
        } finally {
            setIsSaving(false);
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

    const handleCopyGroupLink = async () => {
        try {
            await persistDesign();
            await navigator.clipboard.writeText(groupInviteUrl);
            setCopiedLink(true);
            setStatusMessage('🔗 Group RSVP link copied! Drop it in any WhatsApp group.');
            setTimeout(() => setCopiedLink(false), 2500);
        } catch (err) {
            setErrorMessage(err.message || 'Could not copy link');
        }
    };

    const handleShareWhatsAppGroup = async () => {
        try {
            const saved = await persistDesign();
            const eventWithDesign = { ...event, inviteDesign: saved };
            const text = buildCleanWhatsAppInviteText(eventWithDesign, groupInviteUrl);
            const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
            window.open(waUrl, '_blank', 'noopener,noreferrer');
        } catch (err) {
            setErrorMessage(err.message);
        }
    };

    const handleDownloadPoster = async () => {
        try {
            await persistDesign();
            const posterUrl = `${API_URL}/public/events/${event.id}/poster.png?download=1&v=${Date.now()}`;
            window.open(posterUrl, '_blank', 'noopener,noreferrer');
        } catch (err) {
            setErrorMessage(err.message);
        }
    };

    const formattedPreviewDate = event.date
        ? new Date(event.date).toLocaleDateString('en-US', {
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
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <div
                        style={{
                            width: 36,
                            height: 36,
                            borderRadius: 10,
                            background: 'linear-gradient(135deg, #6366f1, #ec4899)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        <Sparkles size={18} color="#fff" />
                    </div>
                    <div>
                        <h1
                            id={`${uid}-studio-title`}
                            style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#f8fafc' }}
                        >
                            AI Invite Studio
                        </h1>
                        <p style={{ margin: 0, fontSize: '0.78rem', color: '#94a3b8' }}>
                            Live themed RSVP page + WhatsApp poster preview
                        </p>
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <a
                        href={`/invite/${event.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            padding: '0.45rem 0.75rem',
                            borderRadius: 10,
                            fontSize: '0.8rem',
                            fontWeight: 600,
                            color: '#cbd5e1',
                            background: 'rgba(255,255,255,0.07)',
                            textDecoration: 'none',
                        }}
                    >
                        Preview Page <ExternalLink size={14} />
                    </a>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close AI Invite Studio"
                        style={{
                            width: 38,
                            height: 38,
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
                        <X size={20} />
                    </button>
                </div>
            </div>

            {/* Studio Split Workspace */}
            <div className="invite-studio-body">
                {/* LEFT: Live Poster & Interactive Guest Page Preview */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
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
                            <div style={{ fontSize: '1.35rem', letterSpacing: '0.35rem', marginBottom: '0.5rem' }}>
                                {previewEmojis.slice(0, 3).join(' ')}
                            </div>
                            <div
                                style={{
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    letterSpacing: '0.18em',
                                    textTransform: 'uppercase',
                                    color: activeTheme.accent,
                                }}
                            >
                                {supertitle || "YOU'RE INVITED"}
                            </div>
                        </div>

                        <div style={{ position: 'relative', zIndex: 1, margin: '1rem 0' }}>
                            <h2
                                style={{
                                    fontFamily: activeTheme.headlineFont,
                                    fontSize: '1.9rem',
                                    fontWeight: 800,
                                    lineHeight: 1.15,
                                    margin: '0 0 0.75rem',
                                    color: backdropUrl ? '#ffffff' : activeTheme.textPrimary,
                                }}
                            >
                                {headline || event.title}
                            </h2>
                            <p
                                style={{
                                    fontSize: '0.86rem',
                                    lineHeight: 1.5,
                                    margin: '0 auto 1rem',
                                    maxWidth: '30ch',
                                    color: backdropUrl ? '#e2e8f0' : activeTheme.textSecondary,
                                }}
                            >
                                {message}
                            </p>

                            <div
                                style={{
                                    display: 'inline-flex',
                                    flexDirection: 'column',
                                    gap: '0.25rem',
                                    padding: '0.6rem 1rem',
                                    borderRadius: 14,
                                    background: backdropUrl
                                        ? 'rgba(15, 23, 42, 0.72)'
                                        : activeTheme.cardBg,
                                    border: `1px solid ${activeTheme.cardBorder}`,
                                    fontSize: '0.8rem',
                                }}
                            >
                                <strong>
                                    📅 {formattedPreviewDate}
                                    {event.time ? ` • ${event.time}` : ''}
                                </strong>
                                {event.location && (
                                    <span style={{ opacity: 0.88 }}>📍 {event.location}</span>
                                )}
                                {dressCode && (
                                    <span style={{ color: activeTheme.accent, fontWeight: 600 }}>
                                        👗 {dressCode}
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Simulated Guest Buttons */}
                        <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.4rem' }}>
                                <span
                                    style={{
                                        padding: '0.5rem 0.35rem',
                                        borderRadius: 10,
                                        background: activeTheme.buttonBg,
                                        color: activeTheme.buttonText,
                                        fontSize: '0.76rem',
                                        fontWeight: 700,
                                    }}
                                >
                                    Going 🎉
                                </span>
                                <span
                                    style={{
                                        padding: '0.5rem 0.35rem',
                                        borderRadius: 10,
                                        background: 'rgba(255,255,255,0.14)',
                                        fontSize: '0.76rem',
                                        fontWeight: 600,
                                    }}
                                >
                                    Maybe 🤔
                                </span>
                                <span
                                    style={{
                                        padding: '0.5rem 0.35rem',
                                        borderRadius: 10,
                                        background: 'rgba(255,255,255,0.1)',
                                        fontSize: '0.76rem',
                                        fontWeight: 600,
                                    }}
                                >
                                    No
                                </span>
                            </div>
                            <div style={{ fontSize: '0.7rem', opacity: 0.8 }}>
                                {[
                                    guestPerks.allowOpenRsvp && '10s Group RSVP',
                                    guestPerks.enableSongRequests && '🎵 Song Requests',
                                    guestPerks.enablePotluck && '🍲 Potluck',
                                    '🎟️ Instant QR Pass',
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
                                minHeight: 42,
                                borderRadius: 10,
                                border: '1px solid rgba(255,255,255,0.14)',
                                background: 'rgba(30,41,59,0.7)',
                                color: '#e2e8f0',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '0.4rem',
                            }}
                        >
                            <Download size={15} /> Download Poster PNG
                        </button>
                        {backdropUrl && (
                            <button
                                type="button"
                                onClick={() => setBackdropUrl(null)}
                                title="Switch back to clean vector theme"
                                style={{
                                    minHeight: 42,
                                    padding: '0 0.75rem',
                                    borderRadius: 10,
                                    border: '1px solid rgba(255,255,255,0.14)',
                                    background: 'rgba(30,41,59,0.7)',
                                    color: '#cbd5e1',
                                    fontSize: '0.8rem',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.35rem',
                                }}
                            >
                                <RotateCcw size={14} /> Vector
                            </button>
                        )}
                    </div>
                </div>

                {/* RIGHT: AI Magic Controls, Theme Gallery & Guest Perks */}
                <div className="invite-studio-controls">
                    {(statusMessage || errorMessage) && (
                        <div
                            role="status"
                            aria-live="polite"
                            style={{
                                padding: '0.65rem 0.9rem',
                                borderRadius: 12,
                                fontSize: '0.84rem',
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

                    {/* 1. AI Magic Copy & Theme Styler (Free for everyone) */}
                    <fieldset className="invite-fieldset">
                        <legend>1. Describe Your Vibe (AI Auto-Styles Copy &amp; Theme)</legend>

                        <div style={{ marginBottom: '0.65rem' }}>
                            <label
                                htmlFor={`${uid}-vibe-input`}
                                style={{
                                    display: 'block',
                                    fontSize: '0.8rem',
                                    color: '#cbd5e1',
                                    marginBottom: '0.3rem',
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
                                placeholder="e.g. Rooftop sunset spritz, Diwali gold, Kids jungle safari..."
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

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem', marginTop: '0.75rem' }}>
                            <button
                                type="button"
                                onClick={handleMagicStyle}
                                disabled={isStyling}
                                style={{
                                    flex: '1 1 200px',
                                    minHeight: 46,
                                    padding: '0.65rem 1rem',
                                    borderRadius: 12,
                                    border: 'none',
                                    background: 'linear-gradient(135deg, #6366f1, #a855f7)',
                                    color: '#fff',
                                    fontWeight: 700,
                                    fontSize: '0.88rem',
                                    cursor: isStyling ? 'wait' : 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '0.45rem',
                                }}
                            >
                                <Wand2 size={17} />
                                {isStyling ? 'Styling Magic...' : '✨ Magic Style Copy & Theme (Free)'}
                            </button>

                            <button
                                type="button"
                                onClick={() => handleGenerateCustomArt(null)}
                                disabled={isGeneratingArt}
                                style={{
                                    flex: '1 1 190px',
                                    minHeight: 46,
                                    padding: '0.65rem 0.9rem',
                                    borderRadius: 12,
                                    border: '1px solid rgba(236, 72, 153, 0.45)',
                                    background: 'rgba(236, 72, 153, 0.14)',
                                    color: '#fbcfe8',
                                    fontWeight: 700,
                                    fontSize: '0.84rem',
                                    cursor: isGeneratingArt ? 'wait' : 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '0.4rem',
                                }}
                            >
                                <ImageIcon size={16} />
                                {isGeneratingArt
                                    ? 'Painting AI Backdrop...'
                                    : `🎨 Custom AI Art${
                                          aiArtCredits ? ` (${aiArtCredits.remaining} left)` : ''
                                      }`}
                            </button>
                        </div>
                    </fieldset>

                    {/* 2. Instant Designer Themes ($0 unlimited) */}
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
                                            height: 22,
                                            borderRadius: 7,
                                            background: t.swatch,
                                            display: 'block',
                                        }}
                                    />
                                    <span style={{ fontSize: '0.78rem', fontWeight: 700, lineHeight: 1.15 }}>
                                        {t.emojis[0]} {t.name}
                                    </span>
                                </button>
                            ))}
                        </div>

                        {sharedBackdrops.length > 0 && (
                            <div style={{ marginTop: '0.75rem' }}>
                                <div style={{ fontSize: '0.76rem', color: '#94a3b8', marginBottom: '0.4rem', fontWeight: 600 }}>
                                    Trending AI Artworks (Free — 0 credits):
                                </div>
                                <div style={{ display: 'flex', gap: '0.5rem', overflowX: 'auto', paddingBottom: '0.25rem' }}>
                                    {sharedBackdrops.slice(0, 8).map((sb) => (
                                        <button
                                            key={sb.id}
                                            type="button"
                                            onClick={() => handleGenerateCustomArt(sb.id)}
                                            title={`Apply ${sb.label}`}
                                            style={{
                                                width: 64,
                                                height: 76,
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
                        </div>
                    </fieldset>

                    {/* 4. Fine-Tune Copy (Collapsible so UI stays clean) */}
                    <details className="invite-fieldset" style={{ cursor: 'pointer' }}>
                        <summary style={{ fontSize: '0.82rem', fontWeight: 700, color: '#cbd5e1' }}>
                            ✏️ Fine-Tune Headline, Note &amp; Dress Code
                        </summary>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginTop: '0.75rem' }}>
                            <div>
                                <label
                                    htmlFor={`${uid}-headline`}
                                    style={{ display: 'block', fontSize: '0.78rem', color: '#94a3b8', marginBottom: 4 }}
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
                                    style={{ display: 'block', fontSize: '0.78rem', color: '#94a3b8', marginBottom: 4 }}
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
                                    style={{ display: 'block', fontSize: '0.78rem', color: '#94a3b8', marginBottom: 4 }}
                                >
                                    Invitation Note
                                </label>
                                <textarea
                                    id={`${uid}-msg`}
                                    rows={3}
                                    className="invite-studio-input"
                                    style={{ minHeight: 76, resize: 'vertical' }}
                                    value={message}
                                    onChange={(e) => setMessage(e.target.value)}
                                />
                            </div>
                        </div>
                    </details>
                </div>
            </div>

            {/* Footer Action Bar */}
            <div className="invite-studio-footer">
                <button
                    type="button"
                    onClick={handleSaveOnly}
                    disabled={isSaving}
                    style={{
                        minHeight: 46,
                        padding: '0.65rem 1rem',
                        borderRadius: 12,
                        border: '1px solid rgba(255,255,255,0.16)',
                        background: 'rgba(30,41,59,0.85)',
                        color: '#e2e8f0',
                        fontWeight: 600,
                        fontSize: '0.86rem',
                        cursor: 'pointer',
                    }}
                >
                    {isSaving ? 'Saving...' : 'Save Design'}
                </button>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem' }}>
                    <button
                        type="button"
                        onClick={handleCopyGroupLink}
                        disabled={isSaving}
                        style={{
                            minHeight: 46,
                            padding: '0.65rem 1rem',
                            borderRadius: 12,
                            border: '1px solid rgba(99, 102, 241, 0.45)',
                            background: 'rgba(99, 102, 241, 0.16)',
                            color: '#c7d2fe',
                            fontWeight: 700,
                            fontSize: '0.86rem',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.4rem',
                        }}
                    >
                        {copiedLink ? <CheckCircle2 size={17} color="#34d399" /> : <Copy size={17} />}
                        {copiedLink ? 'Copied Group Link!' : 'Copy Group Link'}
                    </button>

                    <button
                        type="button"
                        onClick={handleShareWhatsAppGroup}
                        disabled={isSaving}
                        style={{
                            minHeight: 46,
                            padding: '0.65rem 1.15rem',
                            borderRadius: 12,
                            border: 'none',
                            background: '#25D366',
                            color: '#052e16',
                            fontWeight: 800,
                            fontSize: '0.88rem',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                        }}
                    >
                        <Share2 size={17} /> Share Invite on WhatsApp
                    </button>
                </div>
            </div>
        </dialog>
    );
};

export default GenerateInviteModal;
