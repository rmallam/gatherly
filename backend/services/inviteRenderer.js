import sharp from 'sharp';
import { v2 as cloudinary } from 'cloudinary';

/**
 * 12 curated designer invitation themes shared between backend sharp rendering
 * (OpenGraph 1200x630 cards + 900x1200 downloadable posters + procedural art)
 * and frontend interactive invitation pages.
 */
export const CURATED_THEMES = {
    'royal-marigold': {
        id: 'royal-marigold',
        name: 'Royal Marigold',
        category: 'celebration',
        bgStart: '#3b0a1e',
        bgMid: '#6b122c',
        bgEnd: '#240511',
        accent: '#f59e0b',
        secondaryAccent: '#fb7185',
        primaryText: '#fffbeb',
        mutedText: '#fde68a',
        headlineFont: 'Georgia, Times New Roman, serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['🪔', '✨', '🌼', '🎊'],
        motif: 'arch',
    },
    'midnight-neon': {
        id: 'midnight-neon',
        name: 'Midnight Neon',
        category: 'party',
        bgStart: '#090618',
        bgMid: '#1a103d',
        bgEnd: '#05030d',
        accent: '#ec4899',
        secondaryAccent: '#38bdf8',
        primaryText: '#f8fafc',
        mutedText: '#cbd5e1',
        headlineFont: 'Trebuchet MS, Arial Black, sans-serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['🪩', '⚡', '🍸', '🎶'],
        motif: 'neon',
    },
    'tropical-sunset': {
        id: 'tropical-sunset',
        name: 'Tropical Sunset',
        category: 'outdoor',
        bgStart: '#431407',
        bgMid: '#9a3412',
        bgEnd: '#1e1b4b',
        accent: '#fbbf24',
        secondaryAccent: '#fb7185',
        primaryText: '#fff7ed',
        mutedText: '#fed7aa',
        headlineFont: 'Georgia, serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['🌴', '🍹', '🌅', '✨'],
        motif: 'sunset',
    },
    'golden-gala': {
        id: 'golden-gala',
        name: 'Golden Gala',
        category: 'formal',
        bgStart: '#0a0a0c',
        bgMid: '#1c1917',
        bgEnd: '#09090b',
        accent: '#eab308',
        secondaryAccent: '#fde047',
        primaryText: '#fafaf9',
        mutedText: '#e7e5e4',
        headlineFont: 'Georgia, Times New Roman, serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['🥂', '✨', '🎩', '🌟'],
        motif: 'deco',
    },
    'enchanted-garden': {
        id: 'enchanted-garden',
        name: 'Enchanted Garden',
        category: 'wedding',
        bgStart: '#062c22',
        bgMid: '#114b3b',
        bgEnd: '#041e17',
        accent: '#6ee7b7',
        secondaryAccent: '#fde68a',
        primaryText: '#ecfdf5',
        mutedText: '#a7f3d0',
        headlineFont: 'Georgia, Times New Roman, serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['🌿', '🌸', '✨', '🥂'],
        motif: 'botanical',
    },
    'editorial-minimal': {
        id: 'editorial-minimal',
        name: 'Editorial Minimal',
        category: 'modern',
        bgStart: '#faf8f5',
        bgMid: '#f3efe9',
        bgEnd: '#e7e0d6',
        accent: '#18181b',
        secondaryAccent: '#b45309',
        primaryText: '#18181b',
        mutedText: '#52525b',
        headlineFont: 'Georgia, Times New Roman, serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['✨', '🥂', '🤍', '🕯️'],
        motif: 'editorial',
        isLight: true,
    },
    'safari-fiesta': {
        id: 'safari-fiesta',
        name: 'Confetti Fiesta',
        category: 'birthday',
        bgStart: '#1e1b4b',
        bgMid: '#4c1d95',
        bgEnd: '#172554',
        accent: '#facc15',
        secondaryAccent: '#34d399',
        primaryText: '#ffffff',
        mutedText: '#e0e7ff',
        headlineFont: 'Trebuchet MS, Arial, sans-serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['🎈', '🎂', '🎉', '🥳'],
        motif: 'confetti',
    },
    'pastel-cloud': {
        id: 'pastel-cloud',
        name: 'Pastel Dream',
        category: 'shower',
        bgStart: '#fdf2f8',
        bgMid: '#eef2ff',
        bgEnd: '#f5f3ff',
        accent: '#9333ea',
        secondaryAccent: '#ec4899',
        primaryText: '#1e1b4b',
        mutedText: '#4c1d95',
        headlineFont: 'Georgia, serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['☁️', '🎀', '✨', '🌷'],
        motif: 'cloud',
        isLight: true,
    },
    'retro-disco': {
        id: 'retro-disco',
        name: 'Retro 80s Disco',
        category: 'party',
        bgStart: '#2e1065',
        bgMid: '#831843',
        bgEnd: '#1e1b4b',
        accent: '#f472b6',
        secondaryAccent: '#22d3ee',
        primaryText: '#fdf4ff',
        mutedText: '#f5d0fe',
        headlineFont: 'Trebuchet MS, Impact, sans-serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['🕺', '🪩', '💿', '🍹'],
        motif: 'rays',
    },
    'ocean-breeze': {
        id: 'ocean-breeze',
        name: 'Coastal Breeze',
        category: 'outdoor',
        bgStart: '#082f49',
        bgMid: '#0369a1',
        bgEnd: '#0f172a',
        accent: '#38bdf8',
        secondaryAccent: '#fde047',
        primaryText: '#f0f9ff',
        mutedText: '#bae6fd',
        headlineFont: 'Georgia, serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['🌊', '🐚', '☀️', '🥂'],
        motif: 'waves',
    },
    'cozy-candlelight': {
        id: 'cozy-candlelight',
        name: 'Candlelight Dinner',
        category: 'dinner',
        bgStart: '#1c120c',
        bgMid: '#3e2313',
        bgEnd: '#120b07',
        accent: '#fb923c',
        secondaryAccent: '#fcd34d',
        primaryText: '#fff7ed',
        mutedText: '#fed7aa',
        headlineFont: 'Georgia, Times New Roman, serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['🕯️', '🍷', '🍽️', '✨'],
        motif: 'bokeh',
    },
    'cyber-arcade': {
        id: 'cyber-arcade',
        name: 'Cyber Lounge',
        category: 'tech',
        bgStart: '#020617',
        bgMid: '#0f172a',
        bgEnd: '#030712',
        accent: '#22d3ee',
        secondaryAccent: '#a855f7',
        primaryText: '#f8fafc',
        mutedText: '#94a3b8',
        headlineFont: 'Trebuchet MS, Arial, sans-serif',
        bodyFont: 'Arial, Helvetica, sans-serif',
        emojis: ['🎮', '🚀', '⚡', '👾'],
        motif: 'neon',
    },
};

export function getThemeConfig(themeId) {
    return CURATED_THEMES[themeId] || CURATED_THEMES['midnight-neon'];
}

export function sanitizeHexColor(raw, fallback) {
    if (typeof raw !== 'string') return fallback;
    const trimmed = raw.trim();
    return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export function escapeXml(raw) {
    return String(raw ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function wrapLines(text, maxChars, maxLines = 3) {
    if (!text) return [];
    const words = String(text).trim().split(/\s+/);
    const lines = [];
    let current = '';
    for (const word of words) {
        if ((current + ' ' + word).trim().length > maxChars && current) {
            lines.push(current.trim());
            current = word;
            if (lines.length >= maxLines - 1) {
                // Put remainder on final line truncated cleanly
                continue;
            }
        } else {
            current = (current + ' ' + word).trim();
        }
    }
    if (current) lines.push(current.trim());
    if (lines.length > maxLines) {
        const sliced = lines.slice(0, maxLines);
        sliced[maxLines - 1] = sliced[maxLines - 1].slice(0, Math.max(4, maxChars - 1)) + '…';
        return sliced;
    }
    return lines;
}

function renderSvgMotif(motif, w, h, accent, secondary) {
    const cx = Math.round(w / 2);
    const cy = Math.round(h / 2);
    switch (motif) {
        case 'arch':
            return `
                <circle cx="${cx}" cy="${Math.round(h * 0.16)}" r="${Math.round(w * 0.42)}" fill="none" stroke="${accent}" stroke-opacity="0.18" stroke-width="2" stroke-dasharray="8 8" />
                <circle cx="${cx}" cy="${Math.round(h * 0.16)}" r="${Math.round(w * 0.34)}" fill="none" stroke="${secondary}" stroke-opacity="0.22" stroke-width="1.5" />
                <path d="M ${Math.round(w * 0.08)} ${Math.round(h * 0.92)} L ${Math.round(w * 0.08)} ${Math.round(h * 0.28)} Q ${cx} ${Math.round(h * 0.04)} ${Math.round(w * 0.92)} ${Math.round(h * 0.28)} L ${Math.round(w * 0.92)} ${Math.round(h * 0.92)} Z" fill="none" stroke="${accent}" stroke-opacity="0.38" stroke-width="2.5" />
                <rect x="${Math.round(w * 0.05)}" y="${Math.round(h * 0.05)}" width="${Math.round(w * 0.9)}" height="${Math.round(h * 0.9)}" rx="24" fill="none" stroke="${accent}" stroke-opacity="0.22" stroke-width="1.5" />
            `;
        case 'deco':
            return `
                <rect x="34" y="34" width="${w - 68}" height="${h - 68}" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="2" />
                <rect x="48" y="48" width="${w - 96}" height="${h - 96}" fill="none" stroke="${accent}" stroke-opacity="0.25" stroke-width="1" />
                <polygon points="${cx},20 ${cx + 16},34 ${cx},48 ${cx - 16},34" fill="${accent}" fill-opacity="0.55" />
                <polygon points="${cx},${h - 48} ${cx + 16},${h - 34} ${cx},${h - 20} ${cx - 16},${h - 34}" fill="${accent}" fill-opacity="0.55" />
            `;
        case 'neon':
            return `
                <circle cx="${Math.round(w * 0.18)}" cy="${Math.round(h * 0.2)}" r="${Math.round(w * 0.28)}" fill="${accent}" fill-opacity="0.18" />
                <circle cx="${Math.round(w * 0.84)}" cy="${Math.round(h * 0.78)}" r="${Math.round(w * 0.32)}" fill="${secondary}" fill-opacity="0.16" />
                <rect x="36" y="36" width="${w - 72}" height="${h - 72}" rx="28" fill="none" stroke="${accent}" stroke-opacity="0.4" stroke-width="2" />
                <line x1="0" y1="${Math.round(h * 0.85)}" x2="${w}" y2="${Math.round(h * 0.85)}" stroke="${secondary}" stroke-opacity="0.2" stroke-width="1.5" />
            `;
        case 'confetti':
            return `
                <circle cx="${Math.round(w * 0.14)}" cy="${Math.round(h * 0.16)}" r="18" fill="${accent}" fill-opacity="0.35" />
                <circle cx="${Math.round(w * 0.86)}" cy="${Math.round(h * 0.2)}" r="26" fill="${secondary}" fill-opacity="0.3" />
                <circle cx="${Math.round(w * 0.2)}" cy="${Math.round(h * 0.82)}" r="22" fill="${secondary}" fill-opacity="0.28" />
                <circle cx="${Math.round(w * 0.84)}" cy="${Math.round(h * 0.78)}" r="16" fill="${accent}" fill-opacity="0.35" />
                <circle cx="${Math.round(w * 0.75)}" cy="${Math.round(h * 0.12)}" r="9" fill="#f472b6" fill-opacity="0.45" />
                <circle cx="${Math.round(w * 0.25)}" cy="${Math.round(h * 0.12)}" r="11" fill="#38bdf8" fill-opacity="0.45" />
                <rect x="36" y="36" width="${w - 72}" height="${h - 72}" rx="32" fill="none" stroke="${accent}" stroke-opacity="0.28" stroke-width="2" stroke-dasharray="12 10" />
            `;
        case 'editorial':
            return `
                <rect x="32" y="32" width="${w - 64}" height="${h - 64}" fill="none" stroke="${accent}" stroke-opacity="0.22" stroke-width="1.5" />
                <line x1="64" y1="88" x2="${w - 64}" y2="88" stroke="${accent}" stroke-opacity="0.15" stroke-width="1" />
                <line x1="64" y1="${h - 88}" x2="${w - 64}" y2="${h - 88}" stroke="${accent}" stroke-opacity="0.15" stroke-width="1" />
            `;
        default:
            return `
                <circle cx="${cx}" cy="${Math.round(h * 0.22)}" r="${Math.round(Math.min(w, h) * 0.36)}" fill="${accent}" fill-opacity="0.15" />
                <circle cx="${Math.round(w * 0.82)}" cy="${Math.round(h * 0.82)}" r="${Math.round(Math.min(w, h) * 0.3)}" fill="${secondary}" fill-opacity="0.14" />
                <rect x="36" y="36" width="${w - 72}" height="${h - 72}" rx="28" fill="none" stroke="${accent}" stroke-opacity="0.3" stroke-width="1.75" />
            `;
    }
}

/**
 * Compress a raw PNG/JPEG buffer into a lightweight 800x1000 WebP (~60-90 KB).
 * Uploads to Cloudinary if credentials exist, otherwise returns a compact WebP data URI.
 */
export async function compressBackdropToWebp(imageBuffer) {
    const webpBuffer = await sharp(imageBuffer)
        .resize(800, 1000, { fit: 'cover', position: 'centre' })
        .webp({ quality: 80 })
        .toBuffer();

    const dataUri = `data:image/webp;base64,${webpBuffer.toString('base64')}`;

    const hasCloudinary =
        Boolean(process.env.CLOUDINARY_CLOUD_NAME) &&
        Boolean(process.env.CLOUDINARY_API_KEY) &&
        Boolean(process.env.CLOUDINARY_API_SECRET) &&
        process.env.NODE_ENV !== 'test';

    if (hasCloudinary) {
        try {
            cloudinary.config({
                cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
                api_key: process.env.CLOUDINARY_API_KEY,
                api_secret: process.env.CLOUDINARY_API_SECRET,
            });
            const uploaded = await cloudinary.uploader.upload(dataUri, {
                folder: 'hosteze_invites',
                resource_type: 'image',
            });
            if (uploaded?.secure_url) {
                return uploaded.secure_url;
            }
        } catch (err) {
            console.warn('[InviteRenderer] Cloudinary upload skipped, falling back to inline WebP:', err.message);
        }
    }

    return dataUri;
}

/**
 * Generates a rich text-free procedural art WebP backdrop using sharp SVG rasterization.
 * Used as a $0 instant fallback when GEMINI_API_KEY is not configured in dev/CI.
 */
export async function generateProceduralArtBackdrop(themeId = 'midnight-neon', customColors = {}) {
    const theme = getThemeConfig(themeId);
    const bgStart = sanitizeHexColor(customColors.bgStart, theme.bgStart);
    const bgMid = sanitizeHexColor(customColors.bgMid, theme.bgMid);
    const bgEnd = sanitizeHexColor(customColors.bgEnd, theme.bgEnd);
    const accent = sanitizeHexColor(customColors.accent, theme.accent);
    const secondary = sanitizeHexColor(customColors.secondaryAccent, theme.secondaryAccent);

    const w = 800;
    const h = 1000;
    const svg = `
    <svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
        <defs>
            <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="${bgStart}" />
                <stop offset="52%" stop-color="${bgMid}" />
                <stop offset="100%" stop-color="${bgEnd}" />
            </linearGradient>
            <radialGradient id="glow1" cx="50%" cy="22%" r="55%">
                <stop offset="0%" stop-color="${accent}" stop-opacity="0.32" />
                <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
            </radialGradient>
            <radialGradient id="glow2" cx="82%" cy="84%" r="48%">
                <stop offset="0%" stop-color="${secondary}" stop-opacity="0.28" />
                <stop offset="100%" stop-color="${secondary}" stop-opacity="0" />
            </radialGradient>
        </defs>
        <rect width="${w}" height="${h}" fill="url(#bg)" />
        <rect width="${w}" height="${h}" fill="url(#glow1)" />
        <rect width="${w}" height="${h}" fill="url(#glow2)" />
        ${renderSvgMotif(theme.motif, w, h, accent, secondary)}
    </svg>`;

    const rawPng = await sharp(Buffer.from(svg)).png().toBuffer();
    return compressBackdropToWebp(rawPng);
}

/**
 * Safely decode an event's backdrop image buffer (data:image/* or trusted Cloudinary HTTPS URL).
 */
async function loadBackdropBuffer(backdropUrl) {
    if (!backdropUrl || typeof backdropUrl !== 'string') return null;

    if (backdropUrl.startsWith('data:image/')) {
        const commaIdx = backdropUrl.indexOf(',');
        if (commaIdx === -1) return null;
        return Buffer.from(backdropUrl.slice(commaIdx + 1), 'base64');
    }

    // Strict SSRF protection: only fetch from Cloudinary HTTPS host
    try {
        const parsed = new URL(backdropUrl);
        if (parsed.protocol === 'https:' && parsed.hostname === 'res.cloudinary.com') {
            const resp = await fetch(parsed.toString(), { signal: AbortSignal.timeout(4000) });
            if (resp.ok) {
                const ab = await resp.arrayBuffer();
                return Buffer.from(ab);
            }
        }
    } catch {
        return null;
    }

    return null;
}

/**
 * Render an event's dynamic OpenGraph card (1200x630) or shareable Poster (900x1200)
 * by compositing crisp XML-escaped typography over either the AI backdrop or curated theme SVG.
 */
export async function renderInviteCardPng(event, { mode = 'og' } = {}) {
    const isPoster = mode === 'poster';
    const width = isPoster ? 900 : 1200;
    const height = isPoster ? 1200 : 630;

    const eventData = event.data || {};
    const design = event.inviteDesign || eventData.inviteDesign || {};
    const theme = getThemeConfig(design.themeId);

    const accent = sanitizeHexColor(design.colors?.accent, theme.accent);
    const secondary = sanitizeHexColor(design.colors?.secondaryAccent, theme.secondaryAccent);
    const hasCustomBackdrop = Boolean(design.backdropUrl);
    const textColor = hasCustomBackdrop
        ? '#ffffff'
        : sanitizeHexColor(design.colors?.primaryText, theme.primaryText);
    const mutedColor = hasCustomBackdrop
        ? '#e2e8f0'
        : sanitizeHexColor(design.colors?.mutedText, theme.mutedText);

    const supertitle = escapeXml((design.supertitle || "YOU'RE INVITED").toUpperCase().slice(0, 44));
    const rawHeadline = design.headline || event.title || 'Special Gathering';
    const headlineLines = wrapLines(rawHeadline, isPoster ? 20 : 28, isPoster ? 3 : 2);

    const parseSafeDate = (raw) => {
        if (!raw) return null;
        const m = String(raw)
            .trim()
            .match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s]00:00(?::00(?:\.0+)?(?:Z|\+00:?00)?)?)?$/);
        const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0) : new Date(raw);
        return Number.isNaN(d.getTime()) ? null : d;
    };
    const parsedDateObj = parseSafeDate(event.date);
    const formattedDate = parsedDateObj
        ? parsedDateObj.toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
          })
        : 'Date TBD';
    const startTimeStr = event.time || eventData.time || '';
    const endTimeStr = event.endTime || eventData.endTime || '';
    const timeStr = startTimeStr && endTimeStr ? `${startTimeStr} – ${endTimeStr}` : startTimeStr;
    const dateAndTime = escapeXml(timeStr ? `${formattedDate} • ${timeStr}` : formattedDate);

    const venueObj = event.venue || eventData.venue;
    const rawLocation =
        (venueObj?.name && venueObj?.address && venueObj.name !== venueObj.address
            ? `${venueObj.name}, ${venueObj.address}`
            : venueObj?.name || venueObj?.address || event.location) || 'RSVP for location details';
    const locationLines = wrapLines(rawLocation, isPoster ? 38 : 54, 2);
    const enableQrPass = Boolean(design.guestPerks?.enableQrPass);
    const dressOrVibe = escapeXml(
        (
            design.vibeTag ||
            (design.dressCode
                ? `Dress Code: ${design.dressCode}`
                : enableQrPass
                  ? 'Tap to RSVP & claim your QR pass'
                  : 'Tap link to RSVP & join the celebration')
        ).slice(0, 56)
    );

    const cx = Math.round(width / 2);
    const headlineFontSize = isPoster ? 64 : 56;
    const headlineLineGap = isPoster ? 74 : 64;
    const headlineStartY = isPoster ? 360 : 225;
    const afterHeadlineY = headlineStartY + headlineLines.length * headlineLineGap;

    const overlaySvg = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
        <defs>
            <linearGradient id="baseBg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="${theme.bgStart}" />
                <stop offset="50%" stop-color="${theme.bgMid}" />
                <stop offset="100%" stop-color="${theme.bgEnd}" />
            </linearGradient>
            <linearGradient id="scrim" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stop-color="#050814" stop-opacity="${hasCustomBackdrop ? '0.58' : '0'}" />
                <stop offset="50%" stop-color="#050814" stop-opacity="${hasCustomBackdrop ? '0.72' : '0'}" />
                <stop offset="100%" stop-color="#050814" stop-opacity="${hasCustomBackdrop ? '0.84' : '0'}" />
            </linearGradient>
        </defs>
        ${hasCustomBackdrop ? `<rect width="${width}" height="${height}" fill="url(#scrim)" />` : `<rect width="${width}" height="${height}" fill="url(#baseBg)" />${renderSvgMotif(theme.motif, width, height, accent, secondary)}`}

        <!-- Supertitle Pill -->
        <text x="${cx}" y="${isPoster ? 240 : 130}" text-anchor="middle" font-family="${theme.bodyFont}" font-size="${isPoster ? 22 : 19}" font-weight="bold" letter-spacing="5" fill="${accent}">
            ${supertitle}
        </text>

        <!-- Display Headline -->
        <text x="${cx}" y="${headlineStartY}" text-anchor="middle" font-family="${theme.headlineFont}" font-size="${headlineFontSize}" font-weight="bold" fill="${textColor}">
            ${headlineLines
                .map((line, idx) => `<tspan x="${cx}" dy="${idx === 0 ? 0 : headlineLineGap}">${escapeXml(line)}</tspan>`)
                .join('')}
        </text>

        <!-- Accent Divider -->
        <line x1="${cx - 90}" y1="${afterHeadlineY - 12}" x2="${cx + 90}" y2="${afterHeadlineY - 12}" stroke="${accent}" stroke-width="3" stroke-opacity="0.8" />

        <!-- Date & Time -->
        <text x="${cx}" y="${afterHeadlineY + (isPoster ? 54 : 42)}" text-anchor="middle" font-family="${theme.bodyFont}" font-size="${isPoster ? 30 : 26}" font-weight="bold" fill="${textColor}">
            ${dateAndTime}
        </text>

        <!-- Venue / Location -->
        <text x="${cx}" y="${afterHeadlineY + (isPoster ? 112 : 84)}" text-anchor="middle" font-family="${theme.bodyFont}" font-size="${isPoster ? 24 : 21}" fill="${mutedColor}">
            ${locationLines
                .map((line, idx) => `<tspan x="${cx}" dy="${idx === 0 ? 0 : 30}">${escapeXml(line)}</tspan>`)
                .join('')}
        </text>

        <!-- Footer CTA Badge -->
        <rect x="${cx - (isPoster ? 250 : 260)}" y="${height - (isPoster ? 155 : 92)}" width="${isPoster ? 500 : 520}" height="${isPoster ? 58 : 48}" rx="29" fill="${accent}" fill-opacity="${theme.isLight && !hasCustomBackdrop ? '0.12' : '0.22'}" stroke="${accent}" stroke-opacity="0.7" stroke-width="1.5" />
        <text x="${cx}" y="${height - (isPoster ? 118 : 61)}" text-anchor="middle" font-family="${theme.bodyFont}" font-size="${isPoster ? 21 : 18}" font-weight="bold" fill="${hasCustomBackdrop ? '#ffffff' : textColor}">
            ${dressOrVibe}
        </text>
        ${
            isPoster
                ? `<text x="${cx}" y="${height - 52}" text-anchor="middle" font-family="${theme.bodyFont}" font-size="18" fill="${mutedColor}" opacity="0.85">${enableQrPass ? 'RSVP &amp; Digital Entry Pass • HostEze' : '10-Second RSVP &amp; Shared Party Photos • HostEze'}</text>`
                : ''
        }
    </svg>`;

    const backdropBuffer = hasCustomBackdrop ? await loadBackdropBuffer(design.backdropUrl) : null;

    if (backdropBuffer) {
        try {
            return await sharp(backdropBuffer)
                .resize(width, height, { fit: 'cover', position: 'centre' })
                .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
                .png()
                .toBuffer();
        } catch (err) {
            console.warn('[InviteRenderer] Backdrop composite failed, falling back to vector theme:', err.message);
        }
    }

    return sharp(Buffer.from(overlaySvg)).png().toBuffer();
}
