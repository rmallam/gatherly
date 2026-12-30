import React, { useState, useEffect, useRef, useId } from 'react';
import { Camera, Trash2, Download, X, Share2, Loader, Sparkles } from 'lucide-react';
import API_URL from '../config/api';
import { useBackButton } from '../hooks/useBackButton';
import { compressImage } from '../utils/imageUtils';
import { getGroupInviteUrl } from '../utils/inviteThemes';
import './PartyPhotoAlbum.css';

/**
 * Shared Party Photo Album — works for:
 *  - Zero-login RSVP'd guests on PublicInvitation (mode="guest", passing guest={guest})
 *  - Host moderation & uploads inside EventDetailsTabs (mode="host", using JWT token)
 */
const PartyPhotoAlbum = ({
    event,
    mode = 'guest',
    guest = null,
    guestToken = null,
    initialPhotos = null,
    theme = null,
    onRequireRsvp = null,
}) => {
    const uid = useId();
    const fileInputRef = useRef(null);
    const lightboxRef = useRef(null);

    const [photos, setPhotos] = useState(Array.isArray(initialPhotos) ? initialPhotos : []);
    const [loading, setLoading] = useState(!Array.isArray(initialPhotos));
    const [uploadingCount, setUploadingCount] = useState(0);
    const [caption, setCaption] = useState('');
    const [statusMsg, setStatusMsg] = useState('');
    const [errorMsg, setErrorMsg] = useState('');
    const [activePhoto, setActivePhoto] = useState(null);
    const [deletingId, setDeletingId] = useState(null);

    useBackButton(() => setActivePhoto(null), Boolean(activePhoto));

    const isHost = mode === 'host';
    const accentColor = theme?.accent || '#818cf8';
    const buttonBg = theme?.buttonBg || 'linear-gradient(135deg, #6366f1, #8b5cf6)';
    const buttonText = theme?.buttonText || '#ffffff';
    const borderColor = theme?.cardBorder || 'rgba(255, 255, 255, 0.14)';
    const secondaryText = theme?.textSecondary || '#94a3b8';

    const loadPhotos = async () => {
        if (!event?.id) return;
        try {
            const headers = {};
            const hostJwt = isHost ? localStorage.getItem('token') : null;
            if (hostJwt) {
                headers.Authorization = `Bearer ${hostJwt}`;
            } else if (guestToken) {
                headers['x-guest-token'] = guestToken;
            }
            const qs =
                !isHost && guest?.id && guestToken
                    ? `?guestId=${encodeURIComponent(guest.id)}`
                    : '';
            const res = await fetch(
                `${API_URL}/public/events/${encodeURIComponent(event.id)}/photos${qs}`,
                { headers, credentials: 'include' }
            );
            if (res.ok) {
                const data = await res.json();
                setPhotos(Array.isArray(data.photos) ? data.photos : []);
            }
        } catch (err) {
            console.error('Failed to load party photos:', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (Array.isArray(initialPhotos)) {
            setPhotos(initialPhotos);
            setLoading(false);
        } else {
            loadPhotos();
        }
    }, [event?.id, guest?.id]);

    useEffect(() => {
        const dialog = lightboxRef.current;
        if (!dialog) return;
        if (activePhoto) {
            if (!dialog.open) {
                dialog.showModal();
            }
        } else if (dialog.open) {
            dialog.close();
        }
    }, [activePhoto]);

    const handleLightboxBackdropClick = (e) => {
        const dialog = lightboxRef.current;
        if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
        if (e.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
            rect.top <= e.clientY &&
            e.clientY <= rect.top + rect.height &&
            rect.left <= e.clientX &&
            e.clientX <= rect.left + rect.width;
        if (!inside) {
            setActivePhoto(null);
        }
    };

    const handleTriggerPicker = () => {
        setErrorMsg('');
        setStatusMsg('');
        if (!isHost) {
            const guestStatus =
                guest?.rsvp_status ||
                (guest?.rsvp === true ? 'going' : guest?.rsvp === false ? 'declined' : null);
            if (!guest?.id || guestStatus === 'declined') {
                setErrorMsg('Tap "Going" or "Maybe" and enter your name above first (takes 5 seconds!) so your photos show your name.');
                onRequireRsvp?.();
                return;
            }
        }
        fileInputRef.current?.click();
    };

    const handleFilesSelected = async (e) => {
        const selected = Array.from(e.target.files || []).slice(0, 5);
        e.target.value = '';
        if (selected.length === 0) return;

        setErrorMsg('');
        setStatusMsg('');
        setUploadingCount(selected.length);

        const token = isHost ? localStorage.getItem('token') : null;
        const trimmedCaption = caption.trim();
        const uploadedPhotos = [];

        try {
            for (const file of selected) {
                if (file.size > 15 * 1024 * 1024) {
                    throw new Error(`"${file.name}" is over 15 MB. Please pick a smaller image.`);
                }

                const compressedDataUrl = await compressImage(file, {
                    maxWidth: 1400,
                    maxHeight: 1400,
                    quality: 0.78,
                    preferWebp: true,
                });

                const headers = { 'Content-Type': 'application/json' };
                if (token) {
                    headers.Authorization = `Bearer ${token}`;
                } else if (guestToken) {
                    headers['x-guest-token'] = guestToken;
                }

                const res = await fetch(
                    `${API_URL}/public/events/${encodeURIComponent(event.id)}/photos`,
                    {
                        method: 'POST',
                        credentials: 'include',
                        headers,
                        body: JSON.stringify({
                            image: compressedDataUrl,
                            caption: trimmedCaption || null,
                            guestId: guest?.id || null,
                            guestToken: !isHost ? guestToken || null : undefined,
                        }),
                    }
                );
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                    throw new Error(data.error || 'Could not upload photo');
                }
                if (data.photo) {
                    uploadedPhotos.push(data.photo);
                    // Append immediately so partial multi-photo upload failures never hide succeeded photos
                    setPhotos((prev) => [data.photo, ...prev]);
                }
            }

            if (uploadedPhotos.length > 0) {
                setCaption('');
                setStatusMsg(
                    uploadedPhotos.length === 1
                        ? '📸 Photo added to the party album!'
                        : `📸 ${uploadedPhotos.length} photos added to the party album!`
                );
            }
        } catch (err) {
            setErrorMsg(err.message || 'Failed to upload photo. Please try again.');
        } finally {
            setUploadingCount(0);
        }
    };

    const canDeletePhoto = (photo) => {
        if (!photo) return false;
        if (isHost) return true;
        return Boolean(photo.can_delete);
    };

    const handleDeletePhoto = async (photo) => {
        if (!photo || deletingId) return;
        setDeletingId(photo.id);
        setErrorMsg('');
        try {
            const token = isHost ? localStorage.getItem('token') : null;
            const headers = {};
            if (token) {
                headers.Authorization = `Bearer ${token}`;
            } else if (guestToken) {
                headers['x-guest-token'] = guestToken;
            }
            const qs = !isHost && guest?.id ? `?guestId=${encodeURIComponent(guest.id)}` : '';
            const res = await fetch(
                `${API_URL}/public/events/${encodeURIComponent(event.id)}/photos/${encodeURIComponent(photo.id)}${qs}`,
                {
                    method: 'DELETE',
                    credentials: 'include',
                    headers,
                }
            );
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.error || 'Could not delete photo');
            }
            setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
            if (activePhoto?.id === photo.id) {
                setActivePhoto(null);
            }
            setStatusMsg('Photo removed from album.');
        } catch (err) {
            setErrorMsg(err.message || 'Failed to delete photo');
        } finally {
            setDeletingId(null);
        }
    };

    const handleShareAlbumWhatsApp = () => {
        const albumUrl = `${getGroupInviteUrl(event.id)}#photos`;
        const msg = `📸 Drop & download our "${event.title}" party photos in one shared album (no app login needed!):\n👉 ${albumUrl}`;
        const link = document.createElement('a');
        link.href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    return (
        <div className="party-album-wrap" id="photos">
            <div className="party-album-header">
                <div>
                    <h3
                        style={{
                            margin: 0,
                            fontSize: isHost ? '1.15rem' : '1.05rem',
                            fontWeight: 800,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                        }}
                    >
                        <Camera size={19} style={{ color: accentColor }} />
                        Shared Party Photo Album
                        {photos.length > 0 && (
                            <span
                                style={{
                                    fontSize: '0.78rem',
                                    padding: '2px 8px',
                                    borderRadius: 999,
                                    background: 'rgba(128,128,128,0.18)',
                                    color: accentColor,
                                }}
                            >
                                {photos.length}
                            </span>
                        )}
                    </h3>
                    <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: secondaryText }}>
                        {isHost
                            ? 'Guests who RSVP can drop party photos right from your invite link — zero login required.'
                            : 'Snap a great moment? Drop your photos here so everyone at the party can enjoy & save them!'}
                    </p>
                </div>

                {isHost && (
                    <div className="party-album-actions">
                        <button
                            type="button"
                            onClick={handleShareAlbumWhatsApp}
                            style={{
                                minHeight: 40,
                                padding: '0.45rem 0.85rem',
                                borderRadius: 11,
                                border: 'none',
                                background: '#25D366',
                                color: '#052e16',
                                fontWeight: 800,
                                fontSize: '0.8rem',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                            }}
                        >
                            <Share2 size={14} /> Ask Guests for Photos
                        </button>
                    </div>
                )}
            </div>

            {/* Hidden Multi-Photo Input */}
            <input
                ref={fileInputRef}
                id={`${uid}-photo-file`}
                type="file"
                accept="image/*"
                multiple
                onChange={handleFilesSelected}
                style={{
                    position: 'absolute',
                    clipPath: 'inset(50%)',
                    width: 1,
                    height: 1,
                    overflow: 'hidden',
                }}
            />

            {/* Optional Caption + Drop Photos CTA */}
            <div className="party-album-upload-row">
                <label htmlFor={`${uid}-caption`} style={{ position: 'absolute', clipPath: 'inset(50%)', width: 1, height: 1, overflow: 'hidden' }}>
                    Optional photo caption
                </label>
                <input
                    id={`${uid}-caption`}
                    name="caption"
                    type="text"
                    maxLength={140}
                    placeholder="Optional caption (e.g. Cake time! 🎂)"
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    className="party-album-caption-input"
                    style={{
                        background: theme?.isLight ? 'rgba(255,255,255,0.9)' : 'rgba(15, 23, 42, 0.72)',
                        border: `1px solid ${borderColor}`,
                        color: theme?.textPrimary || '#f8fafc',
                    }}
                />
                <button
                    type="button"
                    disabled={uploadingCount > 0}
                    onClick={handleTriggerPicker}
                    style={{
                        minHeight: 46,
                        padding: '0.6rem 1.05rem',
                        borderRadius: 12,
                        border: 'none',
                        background: buttonBg,
                        color: buttonText,
                        fontWeight: 800,
                        fontSize: '0.86rem',
                        cursor: uploadingCount > 0 ? 'wait' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.4rem',
                        flexShrink: 0,
                    }}
                >
                    <Camera size={16} />
                    {uploadingCount > 0
                        ? `Uploading (${uploadingCount})...`
                        : 'Drop Party Photos'}
                </button>
            </div>

            {statusMsg && (
                <div
                    role="status"
                    aria-live="polite"
                    style={{
                        padding: '0.6rem 0.85rem',
                        borderRadius: 11,
                        background: 'rgba(16, 185, 129, 0.16)',
                        border: '1px solid rgba(16, 185, 129, 0.4)',
                        fontSize: '0.82rem',
                        fontWeight: 700,
                    }}
                >
                    {statusMsg}
                </div>
            )}

            {errorMsg && (
                <div
                    role="alert"
                    style={{
                        padding: '0.6rem 0.85rem',
                        borderRadius: 11,
                        background: 'rgba(239, 68, 68, 0.16)',
                        border: '1px solid rgba(239, 68, 68, 0.4)',
                        color: '#fecaca',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                    }}
                >
                    {errorMsg}
                </div>
            )}

            {/* Photo Grid or Empty State */}
            {loading ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '1.5rem' }}>
                    <Loader size={24} style={{ color: accentColor, animation: 'spin 1s linear infinite' }} />
                </div>
            ) : photos.length === 0 ? (
                <div
                    style={{
                        padding: '1.4rem 1rem',
                        borderRadius: 14,
                        border: `1px dashed ${borderColor}`,
                        background: 'rgba(128, 128, 128, 0.07)',
                        textAlign: 'center',
                    }}
                >
                    <div style={{ fontSize: '1.5rem', marginBottom: '0.25rem' }}>📸 ✨</div>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: '0.2rem' }}>
                        No party photos yet — be the first!
                    </div>
                    <div style={{ fontSize: '0.8rem', color: secondaryText }}>
                        {isHost
                            ? 'Tap "Ask Guests for Photos" on party day so everyone drops their best shots here instead of flooding WhatsApp.'
                            : 'Bookmark this link for party day to drop & download everyone’s best photos in full clarity.'}
                    </div>
                </div>
            ) : (
                <div className="party-album-grid">
                    {photos.map((photo) => (
                        <button
                            key={photo.id}
                            type="button"
                            className="party-album-tile"
                            onClick={() => setActivePhoto(photo)}
                            aria-label={`View photo shared by ${photo.uploader_name}`}
                        >
                            <img src={photo.image_url} alt={photo.caption || `Party photo by ${photo.uploader_name}`} loading="lazy" />
                            <div className="party-album-tile-meta">
                                {photo.uploader_role === 'host' ? '👑 ' : '📸 '}
                                {photo.uploader_name}
                                {photo.caption ? ` • ${photo.caption}` : ''}
                            </div>
                        </button>
                    ))}
                </div>
            )}

            {/* Full-Screen Photo Lightbox Dialog */}
            <dialog
                ref={lightboxRef}
                closedby="any"
                className="party-photo-lightbox"
                aria-labelledby={`${uid}-lightbox-title`}
                onClose={() => setActivePhoto(null)}
                onClick={handleLightboxBackdropClick}
            >
                {activePhoto && (
                    <>
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.5rem',
                                padding: '0.85rem 1rem',
                                borderBottom: '1px solid rgba(255,255,255,0.1)',
                            }}
                        >
                            <div style={{ minWidth: 0 }}>
                                <h1
                                    id={`${uid}-lightbox-title`}
                                    style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: '#f8fafc' }}
                                >
                                    Shared by {activePhoto.uploader_name}
                                </h1>
                                {activePhoto.caption && (
                                    <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#cbd5e1' }}>
                                        {activePhoto.caption}
                                    </p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => setActivePhoto(null)}
                                aria-label="Close photo viewer"
                                style={{
                                    width: 36,
                                    height: 36,
                                    borderRadius: 10,
                                    border: 'none',
                                    background: 'rgba(255,255,255,0.08)',
                                    color: '#e2e8f0',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="party-lightbox-img-wrap">
                            <img
                                src={activePhoto.image_url}
                                alt={activePhoto.caption || `Photo by ${activePhoto.uploader_name}`}
                            />
                        </div>

                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.6rem',
                                padding: '0.85rem 1rem',
                                borderTop: '1px solid rgba(255,255,255,0.1)',
                            }}
                        >
                            <a
                                href={activePhoto.image_url}
                                download={`hosteze-party-photo-${activePhoto.id.slice(0, 6)}.webp`}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                    minHeight: 42,
                                    padding: '0.5rem 0.95rem',
                                    borderRadius: 10,
                                    background: 'rgba(99, 102, 241, 0.22)',
                                    border: '1px solid rgba(129, 140, 248, 0.45)',
                                    color: '#e0e7ff',
                                    fontWeight: 700,
                                    fontSize: '0.83rem',
                                    textDecoration: 'none',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                }}
                            >
                                <Download size={15} /> Save Photo
                            </a>

                            {canDeletePhoto(activePhoto) && (
                                <button
                                    type="button"
                                    disabled={deletingId === activePhoto.id}
                                    onClick={() => handleDeletePhoto(activePhoto)}
                                    style={{
                                        minHeight: 42,
                                        padding: '0.5rem 0.9rem',
                                        borderRadius: 10,
                                        border: '1px solid rgba(239, 68, 68, 0.45)',
                                        background: 'rgba(239, 68, 68, 0.16)',
                                        color: '#fca5a5',
                                        fontWeight: 700,
                                        fontSize: '0.82rem',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 6,
                                    }}
                                >
                                    <Trash2 size={15} />
                                    {deletingId === activePhoto.id ? 'Removing...' : 'Delete'}
                                </button>
                            )}
                        </div>
                    </>
                )}
            </dialog>
        </div>
    );
};

export default PartyPhotoAlbum;
