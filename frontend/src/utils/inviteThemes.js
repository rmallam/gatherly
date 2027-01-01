/**
 * Curated Designer Themes, Calendar Helpers (.ics + Google Calendar),
 * and Clean WhatsApp Invite Formatting for HostEze Invitations.
 */

export const INVITE_THEMES = [
    {
        id: 'royal-marigold',
        name: 'Royal Marigold',
        tag: 'Festive & Desi',
        swatch: 'linear-gradient(135deg, #3b0a1e, #881337, #f59e0b)',
        pageBg: 'radial-gradient(circle at 50% 0%, rgba(245, 158, 11, 0.22), transparent 55%), linear-gradient(160deg, #2a0615 0%, #4c0d24 48%, #19030b 100%)',
        cardBg: 'rgba(42, 8, 22, 0.82)',
        cardBorder: 'rgba(245, 158, 11, 0.36)',
        accent: '#f59e0b',
        secondaryAccent: '#fb7185',
        textPrimary: '#fffbeb',
        textSecondary: '#fde68a',
        buttonBg: 'linear-gradient(135deg, #f59e0b, #d97706)',
        buttonText: '#1c0903',
        headlineFont: "'Playfair Display', Georgia, serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['🪔', '✨', '🌼', '🎊'],
        isLight: false,
    },
    {
        id: 'midnight-neon',
        name: 'Midnight Neon',
        tag: 'Cocktail & Club',
        swatch: 'linear-gradient(135deg, #090618, #ec4899, #38bdf8)',
        pageBg: 'radial-gradient(circle at 18% 12%, rgba(236, 72, 153, 0.26), transparent 45%), radial-gradient(circle at 85% 82%, rgba(56, 189, 248, 0.22), transparent 48%), linear-gradient(160deg, #070514 0%, #150d33 52%, #05030d 100%)',
        cardBg: 'rgba(17, 13, 38, 0.82)',
        cardBorder: 'rgba(236, 72, 153, 0.35)',
        accent: '#f472b6',
        secondaryAccent: '#38bdf8',
        textPrimary: '#f8fafc',
        textSecondary: '#cbd5e1',
        buttonBg: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
        buttonText: '#ffffff',
        headlineFont: "'Syne', system-ui, sans-serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['🪩', '⚡', '🍸', '🎶'],
        isLight: false,
    },
    {
        id: 'tropical-sunset',
        name: 'Tropical Sunset',
        tag: 'Rooftop & Pool',
        swatch: 'linear-gradient(135deg, #7c2d12, #ea580c, #fbbf24)',
        pageBg: 'radial-gradient(circle at 50% 10%, rgba(251, 191, 36, 0.28), transparent 50%), linear-gradient(165deg, #3b1106 0%, #7c2d12 45%, #1e1b4b 100%)',
        cardBg: 'rgba(43, 16, 14, 0.8)',
        cardBorder: 'rgba(251, 191, 36, 0.35)',
        accent: '#fbbf24',
        secondaryAccent: '#fb7185',
        textPrimary: '#fff7ed',
        textSecondary: '#fed7aa',
        buttonBg: 'linear-gradient(135deg, #f97316, #eab308)',
        buttonText: '#1c0a00',
        headlineFont: "'Playfair Display', Georgia, serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['🌴', '🍹', '🌅', '✨'],
        isLight: false,
    },
    {
        id: 'golden-gala',
        name: 'Golden Gala',
        tag: 'Black Tie',
        swatch: 'linear-gradient(135deg, #09090b, #27272a, #eab308)',
        pageBg: 'radial-gradient(circle at 50% 0%, rgba(234, 179, 8, 0.2), transparent 52%), linear-gradient(180deg, #09090b 0%, #18181b 50%, #09090b 100%)',
        cardBg: 'rgba(20, 20, 23, 0.86)',
        cardBorder: 'rgba(234, 179, 8, 0.4)',
        accent: '#facc15',
        secondaryAccent: '#fde047',
        textPrimary: '#fafaf9',
        textSecondary: '#d6d3d1',
        buttonBg: 'linear-gradient(135deg, #eab308, #ca8a04)',
        buttonText: '#09090b',
        headlineFont: "'Playfair Display', Georgia, serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['🥂', '✨', '🎩', '🌟'],
        isLight: false,
    },
    {
        id: 'enchanted-garden',
        name: 'Enchanted Garden',
        tag: 'Wedding & Floral',
        swatch: 'linear-gradient(135deg, #064e3b, #047857, #6ee7b7)',
        pageBg: 'radial-gradient(circle at 50% 8%, rgba(110, 231, 183, 0.2), transparent 52%), linear-gradient(165deg, #04241c 0%, #0b3d30 50%, #031712 100%)',
        cardBg: 'rgba(6, 40, 31, 0.82)',
        cardBorder: 'rgba(110, 231, 183, 0.34)',
        accent: '#6ee7b7',
        secondaryAccent: '#fde68a',
        textPrimary: '#ecfdf5',
        textSecondary: '#a7f3d0',
        buttonBg: 'linear-gradient(135deg, #10b981, #059669)',
        buttonText: '#ffffff',
        headlineFont: "'Playfair Display', Georgia, serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['🌿', '🌸', '✨', '🥂'],
        isLight: false,
    },
    {
        id: 'safari-fiesta',
        name: 'Confetti Fiesta',
        tag: 'Birthday & Kids',
        swatch: 'linear-gradient(135deg, #312e81, #7e22ce, #facc15)',
        pageBg: 'radial-gradient(circle at 20% 15%, rgba(250, 204, 21, 0.22), transparent 45%), radial-gradient(circle at 82% 78%, rgba(52, 211, 153, 0.22), transparent 45%), linear-gradient(160deg, #1e1b4b 0%, #4c1d95 52%, #172554 100%)',
        cardBg: 'rgba(30, 27, 75, 0.82)',
        cardBorder: 'rgba(250, 204, 21, 0.38)',
        accent: '#facc15',
        secondaryAccent: '#34d399',
        textPrimary: '#ffffff',
        textSecondary: '#e0e7ff',
        buttonBg: 'linear-gradient(135deg, #facc15, #f59e0b)',
        buttonText: '#1e1b4b',
        headlineFont: "'Syne', system-ui, sans-serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['🎈', '🎂', '🎉', '🥳'],
        isLight: false,
    },
    {
        id: 'editorial-minimal',
        name: 'Editorial Minimal',
        tag: 'Brunch & Chic',
        swatch: 'linear-gradient(135deg, #faf8f5, #e7e0d6, #18181b)',
        pageBg: 'linear-gradient(180deg, #faf8f5 0%, #f0ebe3 100%)',
        cardBg: 'rgba(255, 255, 255, 0.9)',
        cardBorder: 'rgba(24, 24, 27, 0.14)',
        accent: '#18181b',
        secondaryAccent: '#b45309',
        textPrimary: '#18181b',
        textSecondary: '#52525b',
        buttonBg: 'linear-gradient(135deg, #18181b, #3f3f46)',
        buttonText: '#ffffff',
        headlineFont: "'Playfair Display', Georgia, serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['✨', '🥂', '🤍', '🕯️'],
        isLight: true,
    },
    {
        id: 'pastel-cloud',
        name: 'Pastel Dream',
        tag: 'Baby & Bridal',
        swatch: 'linear-gradient(135deg, #fce7f3, #e0e7ff, #9333ea)',
        pageBg: 'radial-gradient(circle at 15% 15%, rgba(244, 114, 182, 0.2), transparent 45%), linear-gradient(160deg, #fdf2f8 0%, #eef2ff 52%, #f5f3ff 100%)',
        cardBg: 'rgba(255, 255, 255, 0.88)',
        cardBorder: 'rgba(147, 51, 234, 0.22)',
        accent: '#9333ea',
        secondaryAccent: '#ec4899',
        textPrimary: '#1e1b4b',
        textSecondary: '#4c1d95',
        buttonBg: 'linear-gradient(135deg, #9333ea, #ec4899)',
        buttonText: '#ffffff',
        headlineFont: "'Playfair Display', Georgia, serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['☁️', '🎀', '✨', '🌷'],
        isLight: true,
    },
    {
        id: 'retro-disco',
        name: 'Retro 80s Disco',
        tag: 'Throwback',
        swatch: 'linear-gradient(135deg, #4c1d95, #be185d, #22d3ee)',
        pageBg: 'radial-gradient(circle at 50% 0%, rgba(244, 114, 182, 0.3), transparent 50%), linear-gradient(165deg, #2e1065 0%, #831843 50%, #1e1b4b 100%)',
        cardBg: 'rgba(46, 16, 101, 0.82)',
        cardBorder: 'rgba(244, 114, 182, 0.38)',
        accent: '#f472b6',
        secondaryAccent: '#22d3ee',
        textPrimary: '#fdf4ff',
        textSecondary: '#f5d0fe',
        buttonBg: 'linear-gradient(135deg, #ec4899, #06b6d4)',
        buttonText: '#ffffff',
        headlineFont: "'Syne', system-ui, sans-serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['🕺', '🪩', '💿', '🍹'],
        isLight: false,
    },
    {
        id: 'ocean-breeze',
        name: 'Coastal Breeze',
        tag: 'Beach & Yacht',
        swatch: 'linear-gradient(135deg, #082f49, #0284c7, #38bdf8)',
        pageBg: 'radial-gradient(circle at 50% 5%, rgba(56, 189, 248, 0.25), transparent 52%), linear-gradient(165deg, #082f49 0%, #075985 50%, #0f172a 100%)',
        cardBg: 'rgba(8, 47, 73, 0.82)',
        cardBorder: 'rgba(56, 189, 248, 0.35)',
        accent: '#38bdf8',
        secondaryAccent: '#fde047',
        textPrimary: '#f0f9ff',
        textSecondary: '#bae6fd',
        buttonBg: 'linear-gradient(135deg, #0ea5e9, #2563eb)',
        buttonText: '#ffffff',
        headlineFont: "'Playfair Display', Georgia, serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['🌊', '🐚', '☀️', '🥂'],
        isLight: false,
    },
    {
        id: 'cozy-candlelight',
        name: 'Candlelight Dinner',
        tag: 'Dinner & Wine',
        swatch: 'linear-gradient(135deg, #1c120c, #7c2d12, #fb923c)',
        pageBg: 'radial-gradient(circle at 50% 12%, rgba(251, 146, 60, 0.24), transparent 50%), linear-gradient(170deg, #180f0a 0%, #361e10 50%, #0f0906 100%)',
        cardBg: 'rgba(32, 19, 12, 0.84)',
        cardBorder: 'rgba(251, 146, 60, 0.34)',
        accent: '#fb923c',
        secondaryAccent: '#fcd34d',
        textPrimary: '#fff7ed',
        textSecondary: '#fed7aa',
        buttonBg: 'linear-gradient(135deg, #ea580c, #d97706)',
        buttonText: '#ffffff',
        headlineFont: "'Playfair Display', Georgia, serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['🕯️', '🍷', '🍽️', '✨'],
        isLight: false,
    },
    {
        id: 'cyber-arcade',
        name: 'Cyber Lounge',
        tag: 'Gaming & Tech',
        swatch: 'linear-gradient(135deg, #020617, #1e293b, #22d3ee)',
        pageBg: 'radial-gradient(circle at 80% 12%, rgba(34, 211, 238, 0.22), transparent 46%), radial-gradient(circle at 20% 80%, rgba(168, 85, 247, 0.2), transparent 46%), linear-gradient(165deg, #020617 0%, #0f172a 50%, #030712 100%)',
        cardBg: 'rgba(15, 23, 42, 0.84)',
        cardBorder: 'rgba(34, 211, 238, 0.34)',
        accent: '#22d3ee',
        secondaryAccent: '#a855f7',
        textPrimary: '#f8fafc',
        textSecondary: '#94a3b8',
        buttonBg: 'linear-gradient(135deg, #06b6d4, #6366f1)',
        buttonText: '#ffffff',
        headlineFont: "'Syne', system-ui, sans-serif",
        bodyFont: "'Plus Jakarta Sans', system-ui, sans-serif",
        emojis: ['🎮', '🚀', '⚡', '👾'],
        isLight: false,
    },
];

export function getInviteTheme(themeId) {
    return INVITE_THEMES.find((t) => t.id === themeId) || INVITE_THEMES[1]; // midnight-neon default
}

/**
 * Parses YYYY-MM-DD (and midnight-UTC YYYY-MM-DDT00:00:00.000Z date-only rows from Postgres)
 * as local calendar dates (00:00 local time) instead of UTC midnight, preventing
 * 1-day-early shifts in Western timezones and 11:00 AM shifts in Australia (UTC+11).
 */
export function parseLocalEventDate(raw) {
    if (!raw) return null;
    if (raw instanceof Date) {
        return Number.isNaN(raw.getTime()) ? null : new Date(raw.getTime());
    }
    const str = String(raw).trim();
    const ymd = str.match(
        /^(\d{4})-(\d{2})-(\d{2})(?:[T\s]00:00(?::00(?:\.0+)?(?:Z|\+00:?00)?)?)?$/
    );
    if (ymd) {
        return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 0, 0, 0, 0);
    }
    const parsed = new Date(str);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parseClockTimeToHoursMinutes(raw) {
    if (!raw) return null;
    const str = String(raw).trim();
    if (!str || str.toUpperCase() === 'TBD') return null;

    const match12 = str.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (match12) {
        let hours = parseInt(match12[1], 10);
        const minutes = parseInt(match12[2], 10);
        if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59) return null;
        const period = match12[3].toUpperCase();
        if (period === 'PM' && hours < 12) hours += 12;
        if (period === 'AM' && hours === 12) hours = 0;
        return { hours, minutes };
    }

    const match24 = str.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (match24) {
        const hours = parseInt(match24[1], 10);
        const minutes = parseInt(match24[2], 10);
        if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
        return { hours, minutes };
    }
    return null;
}

export function formatTime12Hour(raw) {
    const parsed = parseClockTimeToHoursMinutes(raw);
    if (!parsed) return '';
    const period = parsed.hours >= 12 ? 'PM' : 'AM';
    const hour12 = parsed.hours % 12 === 0 ? 12 : parsed.hours % 12;
    return `${hour12}:${String(parsed.minutes).padStart(2, '0')} ${period}`;
}

export function toTimeInputValue(raw24, rawDisplay) {
    const parsed =
        parseClockTimeToHoursMinutes(raw24) || parseClockTimeToHoursMinutes(rawDisplay);
    if (!parsed) return '';
    return `${String(parsed.hours).padStart(2, '0')}:${String(parsed.minutes).padStart(2, '0')}`;
}

export function formatEventTimeRange(event) {
    if (!event) return '';
    const rawStart =
        event.time24 || event.data?.time24 || event.time || event.data?.time || '';
    const rawEnd =
        event.endTime24 || event.data?.endTime24 || event.endTime || event.data?.endTime || '';
    const startDisplay =
        formatTime12Hour(rawStart) ||
        (String(rawStart).trim().toUpperCase() !== 'TBD' ? String(rawStart).trim() : '');
    const endDisplay =
        formatTime12Hour(rawEnd) ||
        (String(rawEnd).trim().toUpperCase() !== 'TBD' ? String(rawEnd).trim() : '');

    if (startDisplay && endDisplay) {
        return `${startDisplay} – ${endDisplay}`;
    }
    return startDisplay || '';
}

export function getPublicAppBaseUrl() {
    if (import.meta.env.VITE_APP_URL) {
        return import.meta.env.VITE_APP_URL.replace(/\/$/, '');
    }
    if (
        import.meta.env.MODE === 'development' &&
        typeof window !== 'undefined' &&
        /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(window.location?.origin || '')
    ) {
        return window.location.origin;
    }
    return 'https://events.hosteze.app';
}

export function formatCleanVenueLine(event) {
    if (!event) return '';
    const v = event.venue || event.data?.venue || null;
    const name = (v?.name || '').trim();
    const address = (v?.address || event.location || '').trim();
    if (!name && !address) return '';
    if (name && address.toLowerCase().startsWith(name.toLowerCase())) {
        return address;
    }
    // Deduplicate accidental "42 Example St, 42 Example St, Melbourne..." strings
    const parts = address.split(',').map((p) => p.trim()).filter(Boolean);
    const deduped = parts.filter((part, idx) => idx === 0 || part.toLowerCase() !== parts[idx - 1].toLowerCase());
    const cleanAddr = deduped.join(', ');
    if (name && !cleanAddr.toLowerCase().startsWith(name.toLowerCase())) {
        return `${name}, ${cleanAddr}`;
    }
    return cleanAddr || name;
}

export function getGroupInviteUrl(eventId) {
    return `${getPublicAppBaseUrl()}/invite/${eventId}`;
}

export function getPersonalInviteUrl(eventId, guestId) {
    return guestId
        ? `${getPublicAppBaseUrl()}/invite/${eventId}?guest=${guestId}`
        : getGroupInviteUrl(eventId);
}

/**
 * Clean, personal WhatsApp message that lets the rich OpenGraph poster card shine
 * without cluttering the host's text with raw app store URLs.
 */
export function buildCleanWhatsAppInviteText(event, inviteUrl, guestName = '') {
    const design = event?.inviteDesign || event?.data?.inviteDesign || {};
    const theme = getInviteTheme(design.themeId);
    const leadEmoji = design.floatingEmojis?.[0] || theme.emojis[0] || '✨';

    const greeting = guestName ? `Hi ${guestName.split(' ')[0]}! ` : '';

    if (design.whatsappBlurb) {
        return `${leadEmoji} ${greeting}${design.whatsappBlurb}\n\n👉 ${inviteUrl}`;
    }

    const parsedEventDate = parseLocalEventDate(event?.date);
    const dateStr = parsedEventDate
        ? parsedEventDate.toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
          })
        : '';
    const timeStr = formatEventTimeRange(event);
    const whenLine = [dateStr, timeStr].filter(Boolean).join(' at ');
    const whereLine =
        event?.venue?.name || event?.data?.venue?.name || event?.location || '';

    const details = [
        whenLine ? `📅 ${whenLine}` : '',
        whereLine ? `📍 ${whereLine}` : '',
        design.dressCode ? `👗 ${design.dressCode}` : '',
    ]
        .filter(Boolean)
        .join('\n');

    const enableQrPass = Boolean(design.guestPerks?.enableQrPass);
    const ctaLine = enableQrPass
        ? 'Tap below to RSVP in 10 seconds & get your QR entry pass:'
        : 'Tap below to RSVP in 10 seconds:';

    return `${leadEmoji} ${greeting}You're invited to *${design.headline || event?.title || 'our celebration'}*!${
        details ? `\n\n${details}` : ''
    }\n\n${ctaLine}\n👉 ${inviteUrl}`;
}

export function parseEventStartEndDates(event) {
    const baseDate = parseLocalEventDate(event?.date) || new Date(Date.now() + 7 * 86400000);
    const start = new Date(baseDate);
    const parsedStart = parseClockTimeToHoursMinutes(
        event?.time24 || event?.data?.time24 || event?.time || event?.data?.time || ''
    );

    if (parsedStart) {
        start.setHours(parsedStart.hours, parsedStart.minutes, 0, 0);
    } else if (start.getHours() === 0 && start.getMinutes() === 0) {
        start.setHours(18, 0, 0, 0);
    }

    const parsedEnd = parseClockTimeToHoursMinutes(
        event?.endTime24 || event?.data?.endTime24 || event?.endTime || event?.data?.endTime || ''
    );
    let end;
    if (parsedEnd) {
        end = new Date(start);
        end.setHours(parsedEnd.hours, parsedEnd.minutes, 0, 0);
        if (end.getTime() <= start.getTime()) {
            end.setDate(end.getDate() + 1);
        }
    } else {
        end = new Date(start.getTime() + 3 * 60 * 60 * 1000);
    }

    return { start, end };
}

function toCalendarUtcStamp(date) {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function buildGoogleCalendarUrl(event) {
    const { start, end } = parseEventStartEndDates(event);
    const design = event?.inviteDesign || event?.data?.inviteDesign || {};
    const venue = event?.venue || event?.data?.venue;
    const location =
        [venue?.name, venue?.address].filter(Boolean).join(', ') || event?.location || '';
    const details = [
        design.message || event?.description || '',
        design.dressCode ? `Dress code: ${design.dressCode}` : '',
        `Event Pass & Details: ${getGroupInviteUrl(event?.id)}`,
    ]
        .filter(Boolean)
        .join('\n\n');

    const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: design.headline || event?.title || 'Event Invitation',
        dates: `${toCalendarUtcStamp(start)}/${toCalendarUtcStamp(end)}`,
        details,
        location,
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function downloadIcsCalendarFile(event) {
    const { start, end } = parseEventStartEndDates(event);
    const design = event?.inviteDesign || event?.data?.inviteDesign || {};
    const venue = event?.venue || event?.data?.venue;
    const location =
        [venue?.name, venue?.address].filter(Boolean).join(', ') || event?.location || '';
    const summary = (design.headline || event?.title || 'Event').replace(/\r?\n/g, ' ');
    const description = [
        design.message || event?.description || '',
        design.dressCode ? `Dress code: ${design.dressCode}` : '',
        `Ticket link: ${getGroupInviteUrl(event?.id)}`,
    ]
        .filter(Boolean)
        .join('\\n');

    const icsContent = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//HostEze//Smart Invitations//EN',
        'BEGIN:VEVENT',
        `UID:hosteze-${event?.id || Date.now()}@hosteze.app`,
        `DTSTAMP:${toCalendarUtcStamp(new Date())}`,
        `DTSTART:${toCalendarUtcStamp(start)}`,
        `DTEND:${toCalendarUtcStamp(end)}`,
        `SUMMARY:${summary}`,
        `LOCATION:${location.replace(/\r?\n/g, ' ')}`,
        `DESCRIPTION:${description}`,
        'END:VEVENT',
        'END:VCALENDAR',
    ].join('\r\n');

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${summary.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'event'}.ics`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
