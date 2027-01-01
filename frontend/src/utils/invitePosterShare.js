import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';
import {
    getInviteTheme,
    parseLocalEventDate,
    formatCleanVenueLine,
    formatEventTimeRange,
    buildCleanWhatsAppInviteText,
} from './inviteThemes';

const THEME_CANVAS_BG = {
    'royal-marigold': ['#2a0615', '#4c0d24', '#19030b'],
    'midnight-neon': ['#070514', '#150d33', '#05030d'],
    'tropical-sunset': ['#3b1106', '#7c2d12', '#1e1b4b'],
    'golden-gala': ['#09090b', '#18181b', '#09090b'],
    'enchanted-garden': ['#04241c', '#0b3d30', '#031712'],
    'safari-fiesta': ['#1e1b4b', '#4c1d95', '#172554'],
    'editorial-minimal': ['#faf8f5', '#f2ede4', '#ebe4d8'],
    'pastel-cloud': ['#fdf2f8', '#eef2ff', '#f5f3ff'],
    'retro-disco': ['#2e1065', '#831843', '#1e1b4b'],
    'ocean-breeze': ['#082f49', '#075985', '#0f172a'],
    'cozy-candlelight': ['#180f0a', '#361e10', '#0f0906'],
    'cyber-arcade': ['#020617', '#0f172a', '#030712'],
    // Legacy theme aliases for backwards compatibility
    'champagne-noir': ['#0c0b0e', '#1c1813', '#0a0a0c'],
    'tropical-fiesta': ['#04211d', '#083b36', '#031716'],
    'garden-botanical': ['#f5f8f2', '#e7f0e2', '#eef4ea'],
    'sunset-terracotta': ['#2a100c', '#4d1c14', '#1f0b08'],
    'bollywood-glam': ['#28051e', '#4b0a37', '#170316'],
    'minimal-atelier': ['#faf9f6', '#f2efe9', '#f7f5f0'],
};

function wrapCanvasLines(ctx, text, maxWidth, maxLines = 4) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const lines = [];
    let current = '';

    for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (ctx.measureText(candidate).width <= maxWidth || !current) {
            current = candidate;
        } else {
            lines.push(current);
            current = word;
            if (lines.length >= maxLines - 1) break;
        }
    }
    if (current && lines.length < maxLines) {
        const usedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
        const remainingWords = words.slice(usedWords).join(' ');
        if (ctx.measureText(remainingWords).width <= maxWidth) {
            lines.push(remainingWords);
        } else {
            let trimmed = remainingWords;
            while (trimmed.length > 3 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
                trimmed = trimmed.slice(0, -1).trimEnd();
            }
            lines.push(`${trimmed}…`);
        }
    }
    return lines;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
}

function dataUrlToFile(dataUrl, filename = 'hosteze-invite-poster.png') {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
        return null;
    }
    const parts = dataUrl.split(',');
    if (parts.length < 2) return null;
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const binary = atob(parts[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new File([bytes], filename, { type: mime });
}

/**
 * Loads an HTMLImageElement for custom AI backdrop URLs (used for pre-warming).
 */
export function preloadBackdropImage(backdropUrl, timeoutMs = 1500) {
    return new Promise((resolve) => {
        if (!backdropUrl || typeof Image === 'undefined') {
            resolve(null);
            return;
        }
        const img = new Image();
        let settled = false;
        const finish = (val) => {
            if (!settled) {
                settled = true;
                resolve(val);
            }
        };
        const timer = setTimeout(() => finish(null), timeoutMs);
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            clearTimeout(timer);
            finish(img);
        };
        img.onerror = () => {
            clearTimeout(timer);
            finish(null);
        };
        img.src = backdropUrl;
    });
}

/**
 * Synchronously renders a crisp 900x1200 vertical invitation poster onto an offscreen <canvas>
 * and returns { dataUrl, file } with ZERO async network latency so mobile Web Share API
 * preserves transient user-gesture activation 100% of the time.
 */
export function renderInvitePosterSync(event, loadedBackdropImg = null) {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1200;

    let ctx = null;
    try {
        ctx = canvas.getContext('2d');
    } catch {
        return null;
    }
    if (!ctx) return null;

    const W = 900;
    const H = 1200;
    const design = event?.inviteDesign || event?.data?.inviteDesign || {};
    const theme = getInviteTheme(design.themeId);
    const stops =
        THEME_CANVAS_BG[theme.id] ||
        (theme.isLight ? ['#faf8f5', '#f2ede4', '#ebe4d8'] : THEME_CANVAS_BG['midnight-neon']);
    const hasBackdrop = Boolean(loadedBackdropImg && loadedBackdropImg.width > 0);

    // 1. Background layer (Custom AI Art OR Multi-stop Designer Theme Gradient)
    if (hasBackdrop) {
        const scale = Math.max(W / loadedBackdropImg.width, H / loadedBackdropImg.height);
        const drawW = loadedBackdropImg.width * scale;
        const drawH = loadedBackdropImg.height * scale;
        ctx.drawImage(loadedBackdropImg, (W - drawW) / 2, (H - drawH) / 2, drawW, drawH);

        const scrim = ctx.createLinearGradient(0, 0, 0, H);
        scrim.addColorStop(0, 'rgba(6, 8, 18, 0.55)');
        scrim.addColorStop(0.5, 'rgba(6, 8, 18, 0.72)');
        scrim.addColorStop(1, 'rgba(6, 8, 18, 0.90)');
        ctx.fillStyle = scrim;
        ctx.fillRect(0, 0, W, H);
    } else {
        const bgGrad = ctx.createLinearGradient(0, 0, W, H);
        bgGrad.addColorStop(0, stops[0]);
        bgGrad.addColorStop(0.5, stops[1]);
        bgGrad.addColorStop(1, stops[2]);
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        // Ambient radial accent glows
        const glowTop = ctx.createRadialGradient(180, 160, 20, 180, 160, 420);
        glowTop.addColorStop(0, `${theme.accent}44`);
        glowTop.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glowTop;
        ctx.fillRect(0, 0, W, H);

        const glowBottom = ctx.createRadialGradient(740, 1020, 20, 740, 1020, 440);
        glowBottom.addColorStop(0, `${theme.secondaryAccent || theme.accent}38`);
        glowBottom.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glowBottom;
        ctx.fillRect(0, 0, W, H);
    }

    // 2. Outer decorative frame
    drawRoundedRect(ctx, 36, 36, W - 72, H - 72, 36);
    ctx.strokeStyle = hasBackdrop ? 'rgba(255,255,255,0.28)' : theme.cardBorder;
    ctx.lineWidth = 3;
    ctx.stroke();

    const primaryTextColor = hasBackdrop ? '#ffffff' : theme.textPrimary;
    const secondaryTextColor = hasBackdrop ? '#e2e8f0' : theme.textSecondary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    // 3. Top Emojis
    const emojis = (design.floatingEmojis?.length ? design.floatingEmojis : theme.emojis) || ['✨', '🎉'];
    ctx.font = '44px system-ui, "Apple Color Emoji", "Noto Color Emoji", sans-serif';
    ctx.fillStyle = primaryTextColor;
    ctx.fillText(emojis.slice(0, 3).join('   '), W / 2, 92);

    // 4. Supertitle
    const supertitle = String(design.supertitle || "YOU'RE INVITED").toUpperCase();
    ctx.font = '800 22px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = theme.accent;
    ctx.fillText(supertitle.slice(0, 42), W / 2, 168);

    // 5. Headline
    const headline = design.headline || event?.title || 'Special Celebration';
    const headlineSize = headline.length > 34 ? 50 : 58;
    ctx.font = `800 ${headlineSize}px Georgia, system-ui, -apple-system, serif`;
    ctx.fillStyle = primaryTextColor;
    const headlineLines = wrapCanvasLines(ctx, headline, 730, 3);
    let cursorY = 216;
    for (const line of headlineLines) {
        ctx.fillText(line, W / 2, cursorY);
        cursorY += headlineSize * 1.18;
    }

    // 6. Hosted by badge
    const hostName = event?.user_name || event?.hostName || '';
    if (hostName) {
        cursorY += 12;
        const hostText = `Hosted by ${hostName}`;
        ctx.font = '600 22px system-ui, -apple-system, sans-serif';
        const pillW = Math.min(540, ctx.measureText(hostText).width + 54);
        drawRoundedRect(ctx, (W - pillW) / 2, cursorY, pillW, 44, 22);
        ctx.fillStyle = theme.isLight && !hasBackdrop ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.14)';
        ctx.fill();
        ctx.fillStyle = secondaryTextColor;
        ctx.fillText(hostText, W / 2, cursorY + 11);
        cursorY += 66;
    } else {
        cursorY += 18;
    }

    // 7. Invitation Message
    const message =
        design.message ||
        event?.description ||
        'Join us for an unforgettable celebration! Tap the link below to RSVP in 10 seconds.';
    ctx.font = '500 26px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = secondaryTextColor;
    const msgLines = wrapCanvasLines(ctx, message, 710, 4);
    for (const line of msgLines) {
        ctx.fillText(line, W / 2, cursorY);
        cursorY += 38;
    }

    // 8. Frosted Event Details Box (Date/Time + Venue + Dress Code/Vibe)
    const boxY = Math.max(cursorY + 28, 675);
    const boxH = 265;
    drawRoundedRect(ctx, 78, boxY, W - 156, boxH, 28);
    ctx.fillStyle =
        theme.isLight && !hasBackdrop ? 'rgba(255, 255, 255, 0.82)' : 'rgba(8, 11, 24, 0.66)';
    ctx.fill();
    ctx.strokeStyle = hasBackdrop ? 'rgba(255,255,255,0.24)' : theme.cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    let detailY = boxY + 34;
    const parsedPosterDate = parseLocalEventDate(event?.date);
    const formattedDate = parsedPosterDate
        ? parsedPosterDate.toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
          })
        : 'Date TBD';
    const timePart = formatEventTimeRange(event);
    const whenLine = `📅  ${formattedDate}${timePart ? ` • ${timePart}` : ''}`;
    ctx.font = '700 27px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = primaryTextColor;
    ctx.fillText(whenLine, W / 2, detailY);
    detailY += 48;

    const cleanVenue = formatCleanVenueLine(event);
    if (cleanVenue) {
        ctx.font = '500 24px system-ui, -apple-system, sans-serif';
        ctx.fillStyle = secondaryTextColor;
        const venueLines = wrapCanvasLines(ctx, `📍 ${cleanVenue}`, 680, 2);
        for (const vLine of venueLines) {
            ctx.fillText(vLine, W / 2, detailY);
            detailY += 34;
        }
    }

    const badgeParts = [
        design.dressCode ? `👗 ${design.dressCode}` : null,
        design.vibeTag ? `✨ ${design.vibeTag}` : null,
    ].filter(Boolean);
    if (badgeParts.length > 0) {
        detailY += 10;
        ctx.font = '700 21px system-ui, -apple-system, sans-serif';
        ctx.fillStyle = theme.accent;
        const badgeLine = wrapCanvasLines(ctx, badgeParts.join('   •   '), 680, 1)[0] || '';
        ctx.fillText(badgeLine, W / 2, detailY);
    }

    // 9. Bottom RSVP Call-To-Action Button Banner
    const enableQrPass = Boolean(design.guestPerks?.enableQrPass);
    const ctaY = 988;
    drawRoundedRect(ctx, 115, ctaY, W - 230, 78, 39);
    ctx.fillStyle = theme.accent;
    ctx.fill();

    ctx.font = '800 26px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = theme.buttonText || '#090618';
    ctx.fillText(
        enableQrPass
            ? '🎉  Tap Link in Message to RSVP & Get QR Pass'
            : '🎉  Tap Link in Message to RSVP in 10 Seconds',
        W / 2,
        ctaY + 25
    );

    // 10. Subtle Brand Footer
    ctx.font = '700 18px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = secondaryTextColor;
    ctx.globalAlpha = 0.72;
    ctx.fillText(
        enableQrPass
            ? 'HOSTEZE  •  10-SECOND RSVP  •  SONG REQUESTS  •  QR CHECK-IN'
            : 'HOSTEZE  •  10-SECOND RSVP  •  SONG REQUESTS  •  SHARED PHOTOS',
        W / 2,
        1106
    );
    ctx.globalAlpha = 1;

    try {
        const dataUrl = canvas.toDataURL('image/png');
        const safeSlug = String(event?.title || 'invite')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
            .slice(0, 32) || 'invite';
        const filename = `hosteze-${safeSlug}-poster.png`;
        const file = dataUrlToFile(dataUrl, filename);
        return { dataUrl, file, filename };
    } catch {
        return null;
    }
}

/**
 * Shares BOTH the 900x1200 Invitation Poster Image AND the RSVP message + link:
 * 1. Native Android/iOS (Capacitor): writes PNG to Cache and invokes native Share sheet with `files` + `text`.
 * 2. Mobile Web (Android Chrome / iOS Safari): invokes `navigator.share({ files: [posterFile], text })`
 *    synchronously inside the user tap gesture so WhatsApp attaches the full Poster Image + clickable RSVP caption!
 * 3. Desktop Web fallback: downloads the Poster PNG + opens WhatsApp Web with the RSVP text.
 */
export async function shareInvitePosterAndLink({
    event,
    inviteUrl,
    guestName = '',
    phone = '',
    prebuiltPoster = null,
}) {
    const design = event?.inviteDesign || event?.data?.inviteDesign || {};
    const text = buildCleanWhatsAppInviteText(event, inviteUrl, guestName);
    const poster = prebuiltPoster || renderInvitePosterSync(event);

    // 1. Native Capacitor Android / iOS App
    if (Capacitor.isNativePlatform()) {
        if (poster?.dataUrl) {
            try {
                const base64Data = poster.dataUrl.split(',')[1];
                const fileName = `hosteze-invite-${event?.id || 'event'}-${Date.now()}.png`;
                await Filesystem.writeFile({
                    path: fileName,
                    data: base64Data,
                    directory: Directory.Cache,
                });
                const fileUri = await Filesystem.getUri({
                    path: fileName,
                    directory: Directory.Cache,
                });
                await Share.share({
                    title: design.headline || event?.title || 'Event Invitation',
                    text,
                    files: [fileUri.uri],
                    dialogTitle: 'Share Invite Poster & RSVP Link',
                });
                return { mode: 'native-image' };
            } catch (err) {
                if (err?.message && /cancel/i.test(err.message)) {
                    return { mode: 'cancelled' };
                }
                console.warn('Native image share fallback to text:', err);
            }
        }
        try {
            await Share.share({
                title: design.headline || event?.title || 'Event Invitation',
                text,
                dialogTitle: 'Share Event Invitation',
            });
            return { mode: 'native-text' };
        } catch (err) {
            if (err?.message && /cancel/i.test(err.message)) {
                return { mode: 'cancelled' };
            }
        }
    }

    // 2. Mobile Web Share API Level 2 (Android Chrome, iOS Safari, Samsung Internet)
    // Attaches the actual Poster PNG image + caption containing the clickable RSVP link!
    if (
        poster?.file &&
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function'
    ) {
        let canShareFiles = false;
        try {
            canShareFiles = navigator.canShare({ files: [poster.file] });
        } catch {
            canShareFiles = false;
        }

        if (canShareFiles) {
            try {
                await navigator.share({
                    files: [poster.file],
                    text,
                });
                return { mode: 'web-share-image' };
            } catch (err) {
                if (err?.name === 'AbortError' || (err?.message && /cancel|abort/i.test(err.message))) {
                    return { mode: 'cancelled' };
                }
                console.warn('Web file share fell back to wa.me:', err);
            }
        }
    }

    // 3. Desktop Browser Fallback (or browsers without file-share support):
    // Auto-download the poster image so the host has it ready, then launch WhatsApp with the link.
    if (poster?.dataUrl && typeof document !== 'undefined') {
        try {
            const dl = document.createElement('a');
            dl.href = poster.dataUrl;
            dl.download = poster.filename || 'hosteze-invite-poster.png';
            document.body.appendChild(dl);
            dl.click();
            document.body.removeChild(dl);
        } catch {
            // Ignore download errors in test/restricted environments
        }
    }

    const cleanPhone = String(phone || '').replace(/\D/g, '');
    const waUrl = cleanPhone
        ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
        : `https://wa.me/?text=${encodeURIComponent(text)}`;

    if (typeof document !== 'undefined') {
        const link = document.createElement('a');
        link.href = waUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    return { mode: poster?.dataUrl ? 'desktop-download-and-wa' : 'wa-link' };
}
