import React, { useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Download, Share2 } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const QRGenerator = ({ payload, name, eventTitle, phoneNumber, minimal = false, theme = null }) => {
    const qrRef = useRef();
    const [sharing, setSharing] = useState(false);

    const handleDownload = async () => {
        try {
            const canvas = qrRef.current.querySelector('canvas');
            if (!canvas) {
                console.error('Canvas not found');
                return;
            }

            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));

            // Try Capacitor Filesystem for Android/iOS
            try {
                if (Capacitor.isNativePlatform()) {
                    const reader = new FileReader();
                    reader.readAsDataURL(blob);
                    await new Promise(resolve => reader.onloadend = resolve);
                    const base64Data = reader.result.split(',')[1];

                    const fileName = `invite-${name.replace(/\s+/g, '-').toLowerCase()}-${Date.now()}.png`;

                    await Filesystem.writeFile({
                        path: fileName,
                        data: base64Data,
                        directory: Directory.Documents
                    });

                    alert(`QR code saved to Documents folder as ${fileName}`);
                    return;
                }
            } catch (err) {
                console.log('Not a native platform, using browser download:', err);
            }

            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.download = `invite-${name.replace(/\s+/g, '-').toLowerCase()}.png`;
            link.href = url;
            link.click();
            URL.revokeObjectURL(url);
        } catch (error) {
            console.error('Error downloading QR code:', error);
            alert('Failed to save QR code');
        }
    };

    const shareQR = async () => {
        setSharing(true);
        try {
            const canvas = qrRef.current.querySelector('canvas');
            if (!canvas) throw new Error('QR code not found');

            const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));

            try {
                if (Capacitor.isNativePlatform()) {
                    const reader = new FileReader();
                    reader.readAsDataURL(blob);
                    await new Promise(resolve => reader.onloadend = resolve);
                    const base64Data = reader.result.split(',')[1];

                    const fileName = `${name}-qr-code.png`;
                    const savedFile = await Filesystem.writeFile({
                        path: fileName,
                        data: base64Data,
                        directory: Directory.Cache
                    });

                    await Share.share({
                        title: 'Event QR Code',
                        text: `QR Code for ${name} - ${eventTitle}`,
                        url: savedFile.uri,
                        dialogTitle: 'Share QR Code'
                    });

                    setSharing(false);
                    return;
                }
            } catch (err) {
                console.log('Capacitor share not available, trying web API:', err);
            }

            const file = new File([blob], `${name}-qr-ticket.png`, { type: 'image/png' });

            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file], title: 'Event QR Code' });
            } else if (navigator.share) {
                await navigator.share({ text: 'Event QR Code', title: 'Event QR Code' });
            } else {
                handleDownload();
            }
        } catch (error) {
            if (error.name !== 'AbortError') {
                console.error('Error sharing:', error);
                handleDownload();
            }
        } finally {
            setSharing(false);
        }
    };

    const isThemed = Boolean(theme);
    const borderColor = isThemed ? theme.cardBorder : 'var(--border)';
    const primaryText = isThemed ? theme.textPrimary : 'var(--text-primary)';
    const secondaryText = isThemed ? theme.textSecondary : 'var(--text-secondary)';
    const accentColor = isThemed ? theme.accent : '#818cf8';

    return (
        <div
            ref={qrRef}
            className={minimal ? 'minimal-qr' : isThemed ? 'themed-qr-pass' : 'card'}
            style={{
                width: '100%',
                padding: 0,
                overflow: 'hidden',
                borderRadius: minimal ? 0 : 20,
                background: minimal
                    ? 'transparent'
                    : isThemed
                      ? theme.isLight
                          ? 'rgba(255, 255, 255, 0.72)'
                          : 'rgba(8, 12, 26, 0.52)'
                      : 'var(--bg-card)',
                boxShadow: minimal ? 'none' : '0 12px 30px rgba(0, 0, 0, 0.18)',
                border: minimal ? 'none' : `1px solid ${borderColor}`,
            }}
        >
            {/* Ticket Stub Header */}
            {!minimal && (
                <div
                    style={{
                        background: isThemed
                            ? `linear-gradient(135deg, ${accentColor}26 0%, ${(theme.secondaryAccent || accentColor)}14 100%)`
                            : 'linear-gradient(135deg, rgba(99, 102, 241, 0.24) 0%, rgba(139, 92, 246, 0.18) 100%)',
                        padding: '1.05rem 1.15rem 0.95rem',
                        textAlign: 'center',
                        borderBottom: `1.5px dashed ${borderColor}`,
                    }}
                >
                    <p
                        style={{
                            color: accentColor,
                            fontSize: '0.68rem',
                            fontWeight: 800,
                            textTransform: 'uppercase',
                            letterSpacing: '0.09em',
                            margin: '0 0 0.3rem',
                        }}
                    >
                        {eventTitle}
                    </p>
                    <h4
                        style={{
                            color: primaryText,
                            fontFamily: isThemed ? theme.headlineFont : 'inherit',
                            fontSize: '1.22rem',
                            fontWeight: 800,
                            margin: 0,
                            lineHeight: 1.25,
                        }}
                    >
                        {name}
                    </h4>
                    {phoneNumber && (
                        <p
                            style={{
                                color: secondaryText,
                                fontSize: '0.8rem',
                                margin: '0.25rem 0 0',
                                fontWeight: 500,
                            }}
                        >
                            {phoneNumber}
                        </p>
                    )}
                </div>
            )}

            {/* QR Tile */}
            <div
                style={{
                    padding: minimal ? '1rem 0' : '1.25rem 1.15rem 1rem',
                    display: 'flex',
                    justifyContent: 'center',
                }}
            >
                <div
                    style={{
                        padding: '0.65rem',
                        background: '#ffffff',
                        borderRadius: 16,
                        boxShadow: minimal ? 'none' : '0 8px 22px rgba(0, 0, 0, 0.16)',
                        border: '1px solid rgba(15, 23, 42, 0.08)',
                        lineHeight: 0,
                    }}
                >
                    <QRCodeCanvas
                        value={JSON.stringify(payload)}
                        size={minimal ? 220 : 164}
                        fgColor="#0f172a"
                        bgColor="#ffffff"
                        level="M"
                        includeMargin={true}
                    />
                </div>
            </div>

            {/* Pass Actions */}
            {!minimal && (
                <div style={{ padding: '0 1.15rem 1.1rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                        <button
                            type="button"
                            onClick={handleDownload}
                            style={{
                                minHeight: 42,
                                padding: '0.55rem 0.75rem',
                                borderRadius: 12,
                                border: `1px solid ${borderColor}`,
                                background: isThemed
                                    ? theme.isLight
                                        ? 'rgba(15, 23, 42, 0.05)'
                                        : 'rgba(255, 255, 255, 0.08)'
                                    : 'rgba(255, 255, 255, 0.08)',
                                color: primaryText,
                                fontSize: '0.83rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '0.4rem',
                            }}
                        >
                            <Download size={15} /> Save Pass
                        </button>
                        <button
                            type="button"
                            onClick={shareQR}
                            disabled={sharing}
                            style={{
                                minHeight: 42,
                                padding: '0.55rem 0.75rem',
                                borderRadius: 12,
                                border: 'none',
                                background: isThemed
                                    ? theme.buttonBg
                                    : 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                                color: isThemed ? theme.buttonText : '#ffffff',
                                fontSize: '0.83rem',
                                fontWeight: 800,
                                cursor: sharing ? 'wait' : 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '0.4rem',
                            }}
                        >
                            {sharing ? (
                                'Sharing...'
                            ) : (
                                <>
                                    <Share2 size={15} /> Share Pass
                                </>
                            )}
                        </button>
                    </div>

                    <p
                        style={{
                            fontSize: '0.74rem',
                            color: secondaryText,
                            opacity: 0.85,
                            textAlign: 'center',
                            margin: '0.75rem 0 0',
                            lineHeight: 1.4,
                        }}
                    >
                        Present this pass at the entrance for quick check-in
                    </p>
                </div>
            )}
        </div>
    );
};

export default QRGenerator;
