import express from 'express';
import rateLimit from 'express-rate-limit';
import { v4 as uuidv4 } from 'uuid';
import { query } from '../db/connection.js';
import { authMiddleware } from '../server/auth.js';
import {
    generateSmartInviteDesign,
    generateCustomInviteBackdrop,
} from '../services/geminiService.js';
import {
    CURATED_THEMES,
    getThemeConfig,
    renderInviteCardPng,
} from '../services/inviteRenderer.js';

const router = express.Router();

const FREE_ART_LIMIT_PER_EVENT = 2;
const PRO_ART_LIMIT_PER_EVENT = 15;

const inviteAiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many AI invite requests. Please try again in a few minutes.' },
});

const publicRsvpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 45,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many RSVP submissions from this network. Please try again shortly.' },
});

function sanitizeText(val, maxLen = 200) {
    if (val === undefined || val === null) return null;
    const cleaned = String(val)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .trim();
    return cleaned ? cleaned.slice(0, maxLen) : null;
}

function normalizePhoneDigits(phone) {
    if (!phone) return '';
    return String(phone).replace(/\D/g, '');
}

function getPublicOrigin(req) {
    if (process.env.PUBLIC_APP_URL) {
        return process.env.PUBLIC_APP_URL.replace(/\/$/, '');
    }
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.get('host') || 'events.hosteze.app';
    return `${proto}://${host}`;
}

function formatPrivacySafeDisplayName(fullName) {
    const parts = String(fullName || 'Guest').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'Guest';
    if (parts.length === 1) return parts[0].slice(0, 24);
    const first = parts[0].slice(0, 20);
    const lastInitial = parts[parts.length - 1][0]?.toUpperCase() || '';
    return lastInitial ? `${first} ${lastInitial}.` : first;
}

function formatInitials(fullName) {
    const parts = String(fullName || 'G').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'G';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function canUserManageEvent(eventRow, user) {
    if (!eventRow || !user) return false;
    if (String(eventRow.user_id) === String(user.id)) return true;
    if (user.is_admin) return true;
    const orgLists = [eventRow.organizers, eventRow.data?.organizers].filter(Array.isArray);
    for (const list of orgLists) {
        if (
            list.some(
                (org) =>
                    org &&
                    (String(org.id || org.user_id || org.userId) === String(user.id) ||
                        (user.email && org.email && org.email.toLowerCase() === user.email.toLowerCase()) ||
                        (user.phone && org.phone && normalizePhoneDigits(org.phone) === normalizePhoneDigits(user.phone)))
            )
        ) {
            return true;
        }
    }
    return false;
}

async function persistEventInviteData(eventId, updatedData, coverImageUrl) {
    const jsonStr = JSON.stringify(updatedData);
    try {
        await query('UPDATE events SET data = $1, cover_image_url = $2 WHERE id = $3', [
            jsonStr,
            coverImageUrl,
            eventId,
        ]);
    } catch (err) {
        if (err?.code === '42703' || String(err?.message || '').includes('cover_image_url')) {
            try {
                await query('ALTER TABLE events ADD COLUMN IF NOT EXISTS cover_image_url TEXT');
                await query('UPDATE events SET data = $1, cover_image_url = $2 WHERE id = $3', [
                    jsonStr,
                    coverImageUrl,
                    eventId,
                ]);
                return;
            } catch {
                await query('UPDATE events SET data = $1 WHERE id = $2', [jsonStr, eventId]);
                return;
            }
        }
        throw err;
    }
}

function getArtQuotaInfo(user, eventData) {
    const isPro =
        (user?.subscription_tier === 'pro' || user?.subscription_tier === 'premium') &&
        user?.subscription_status !== 'inactive';
    const limit = isPro ? PRO_ART_LIMIT_PER_EVENT : FREE_ART_LIMIT_PER_EVENT;
    const used = Math.max(0, parseInt(eventData?.aiArtUsed || 0, 10) || 0);
    return {
        tier: isPro ? 'pro' : 'free',
        used,
        limit,
        remaining: Math.max(0, limit - used),
    };
}

function sanitizeInviteDesignPayload(incoming = {}, existing = {}, eventTitle = '') {
    const themeId = CURATED_THEMES[incoming.themeId]
        ? incoming.themeId
        : CURATED_THEMES[existing.themeId]
          ? existing.themeId
          : 'midnight-neon';
    const preset = getThemeConfig(themeId);

    const existingPerks = existing.guestPerks || {};
    const incomingPerks = incoming.guestPerks || {};
    const guestPerks = {
        allowOpenRsvp:
            incomingPerks.allowOpenRsvp !== undefined
                ? Boolean(incomingPerks.allowOpenRsvp)
                : existingPerks.allowOpenRsvp !== undefined
                  ? Boolean(existingPerks.allowOpenRsvp)
                  : true,
        askDietary:
            incomingPerks.askDietary !== undefined
                ? Boolean(incomingPerks.askDietary)
                : existingPerks.askDietary !== undefined
                  ? Boolean(existingPerks.askDietary)
                  : true,
        enableSongRequests:
            incomingPerks.enableSongRequests !== undefined
                ? Boolean(incomingPerks.enableSongRequests)
                : existingPerks.enableSongRequests !== undefined
                  ? Boolean(existingPerks.enableSongRequests)
                  : true,
        enablePotluck:
            incomingPerks.enablePotluck !== undefined
                ? Boolean(incomingPerks.enablePotluck)
                : existingPerks.enablePotluck !== undefined
                  ? Boolean(existingPerks.enablePotluck)
                  : false,
        showGuestWall:
            incomingPerks.showGuestWall !== undefined
                ? Boolean(incomingPerks.showGuestWall)
                : existingPerks.showGuestWall !== undefined
                  ? Boolean(existingPerks.showGuestWall)
                  : true,
    };

    let backdropUrl =
        incoming.backdropUrl !== undefined ? incoming.backdropUrl : existing.backdropUrl || null;
    if (backdropUrl && typeof backdropUrl === 'string') {
        const isSafeBackdrop =
            backdropUrl.startsWith('data:image/') ||
            backdropUrl.startsWith('https://res.cloudinary.com/');
        if (!isSafeBackdrop) {
            backdropUrl = null;
        }
    } else {
        backdropUrl = null;
    }

    const emojis = Array.isArray(incoming.floatingEmojis)
        ? incoming.floatingEmojis.map((e) => String(e).slice(0, 8)).slice(0, 4)
        : Array.isArray(existing.floatingEmojis)
          ? existing.floatingEmojis
          : preset.emojis;

    return {
        themeId,
        tone: sanitizeText(incoming.tone ?? existing.tone, 32) || 'Casual',
        themePrompt: sanitizeText(incoming.themePrompt ?? existing.themePrompt, 140) || '',
        supertitle:
            sanitizeText(incoming.supertitle ?? existing.supertitle, 48) || "YOU'RE INVITED",
        headline:
            sanitizeText(incoming.headline ?? existing.headline, 72) ||
            sanitizeText(eventTitle, 72) ||
            'Special Gathering',
        message:
            sanitizeText(incoming.message ?? existing.message, 480) ||
            'Tap below to RSVP in seconds and claim your QR entry pass.',
        dressCode: sanitizeText(incoming.dressCode ?? existing.dressCode, 60) || '',
        vibeTag: sanitizeText(incoming.vibeTag ?? existing.vibeTag, 60) || preset.name,
        whatsappBlurb: sanitizeText(incoming.whatsappBlurb ?? existing.whatsappBlurb, 320) || '',
        floatingEmojis: emojis,
        backdropUrl,
        guestPerks,
        colors: {
            accent: preset.accent,
            secondaryAccent: preset.secondaryAccent,
            primaryText: preset.primaryText,
        },
        updatedAt: new Date().toISOString(),
    };
}

// ============================================================================
// 1. CURATED THEMES & TRENDING COMMUNITY AI BACKDROPS ($0 REUSE)
// ============================================================================
router.get('/invites/themes', authMiddleware, async (req, res) => {
    try {
        let sharedBackdrops = [];
        try {
            const sharedResult = await query(
                `SELECT id, theme_key, label, event_category, image_data, palette, usage_count
                 FROM shared_invite_backdrops
                 ORDER BY usage_count DESC, created_at DESC
                 LIMIT 16`
            );
            sharedBackdrops = sharedResult.rows;
        } catch {
            sharedBackdrops = [];
        }

        res.json({
            themes: Object.values(CURATED_THEMES),
            sharedBackdrops,
        });
    } catch (error) {
        console.error('[INVITES] Error loading themes:', error);
        res.status(500).json({ error: 'Failed to load invite themes' });
    }
});

// ============================================================================
// 2. AI SMART INVITE DESIGN (FREE FOR ALL HOSTS - ~$0.001 via gemini-3.1-flash-lite)
// ============================================================================
router.post('/events/:id/ai-invite-design', inviteAiLimiter, authMiddleware, async (req, res) => {
    try {
        const eventId = req.params.id;
        const { tone = 'Casual', theme = '', prompt = '', themeId = '', autoSave = true, clearBackdrop = false } = req.body || {};

        const eventResult = await query('SELECT * FROM events WHERE id = $1', [eventId]);
        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }
        const dbEvent = eventResult.rows[0];
        if (!canUserManageEvent(dbEvent, req.user)) {
            return res.status(403).json({
                error: 'Only the event host can customize the invitation design. You can still copy or share the invite link!',
            });
        }

        const userResult = await query(
            'SELECT subscription_tier, subscription_status FROM users WHERE id = $1',
            [req.user.id]
        ).catch(() => ({ rows: [] }));
        const userRow = userResult.rows[0] || req.user;

        const currentData = dbEvent.data || {};
        const eventPayload = {
            title: dbEvent.title,
            description: dbEvent.description,
            date: dbEvent.date,
            time: currentData.time || 'TBD',
            eventType: currentData.eventType || 'General',
            location: dbEvent.location,
            venue: currentData.venue || { name: dbEvent.location || 'TBD', address: '' },
        };

        const aiDesign = await generateSmartInviteDesign(eventPayload, {
            tone,
            theme,
            prompt,
            themeId,
        });

        // Map AI's interactiveWidget suggestion to guestPerks
        const suggestedPerks = {
            ...(currentData.inviteDesign?.guestPerks || {}),
            enableSongRequests:
                aiDesign.interactiveWidget === 'song' || aiDesign.interactiveWidget === 'both',
            enablePotluck:
                aiDesign.interactiveWidget === 'potluck' || aiDesign.interactiveWidget === 'both',
        };

        const mergedDesign = sanitizeInviteDesignPayload(
            {
                ...aiDesign,
                backdropUrl: clearBackdrop ? null : currentData.inviteDesign?.backdropUrl || null,
                guestPerks: suggestedPerks,
            },
            currentData.inviteDesign || {},
            dbEvent.title
        );

        let coverImageUrl = null;
        if (autoSave) {
            coverImageUrl = `${getPublicOrigin(req)}/api/public/events/${encodeURIComponent(eventId)}/og-card.png?v=${Date.now()}`;
            const updatedData = {
                ...currentData,
                inviteDesign: mergedDesign,
            };
            await persistEventInviteData(eventId, updatedData, coverImageUrl);
        }

        res.json({
            inviteDesign: mergedDesign,
            cover_image_url: coverImageUrl,
            aiArtCredits: getArtQuotaInfo(userRow, currentData),
        });
    } catch (error) {
        console.error('[AI-INVITE-DESIGN] Error:', error);
        res.status(500).json({ error: 'Failed to generate AI invite design' });
    }
});

// ============================================================================
// 3. AI CUSTOM ART BACKDROP (2 FREE / EVENT FOR FREE USERS, 15 FOR PRO, + $0 CACHE)
// ============================================================================
router.post('/events/:id/ai-invite-backdrop', inviteAiLimiter, authMiddleware, async (req, res) => {
    try {
        const eventId = req.params.id;
        const { tone = 'Casual', theme = '', prompt = '', themeId = '', cachedBackdropId = null } = req.body || {};

        const eventResult = await query('SELECT * FROM events WHERE id = $1', [eventId]);
        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }
        const dbEvent = eventResult.rows[0];
        if (!canUserManageEvent(dbEvent, req.user)) {
            return res.status(403).json({
                error: 'Only the event host can customize the invitation artwork.',
            });
        }

        const userResult = await query(
            'SELECT subscription_tier, subscription_status FROM users WHERE id = $1',
            [req.user.id]
        ).catch(() => ({ rows: [] }));
        const userRow = userResult.rows[0] || req.user;

        const currentData = dbEvent.data || {};
        const quota = getArtQuotaInfo(userRow, currentData);

        // Path A: Selecting a pre-generated community backdrop costs 0 credits!
        if (cachedBackdropId) {
            const cachedRes = await query(
                'SELECT * FROM shared_invite_backdrops WHERE id = $1',
                [cachedBackdropId]
            );
            if (cachedRes.rows.length === 0) {
                return res.status(404).json({ error: 'Cached backdrop not found' });
            }
            const cached = cachedRes.rows[0];
            await query(
                'UPDATE shared_invite_backdrops SET usage_count = usage_count + 1 WHERE id = $1',
                [cachedBackdropId]
            );

            const mergedDesign = sanitizeInviteDesignPayload(
                {
                    ...(currentData.inviteDesign || {}),
                    themeId: cached.palette?.themeId || themeId || currentData.inviteDesign?.themeId,
                    backdropUrl: cached.image_data,
                },
                currentData.inviteDesign || {},
                dbEvent.title
            );

            const coverImageUrl = `${getPublicOrigin(req)}/api/public/events/${encodeURIComponent(eventId)}/og-card.png?v=${Date.now()}`;
            const updatedData = {
                ...currentData,
                inviteDesign: mergedDesign,
            };
            await persistEventInviteData(eventId, updatedData, coverImageUrl);

            return res.json({
                backdropUrl: cached.image_data,
                inviteDesign: mergedDesign,
                cover_image_url: coverImageUrl,
                provider: 'community-cache',
                aiArtCredits: quota,
            });
        }

        // Path B: Fresh custom AI backdrop generation — check per-event credit cap
        if (quota.remaining <= 0) {
            return res.status(403).json({
                error: 'Custom AI artwork limit reached for this event',
                code: 'INVITE_ART_LIMIT_REACHED',
                message:
                    quota.tier === 'free'
                        ? `Free events include ${quota.limit} custom AI artwork generations (unlimited designer themes & community backdrops remain free!). Upgrade to Pro for ${PRO_ART_LIMIT_PER_EVENT} custom artworks per event.`
                        : `You have used all ${quota.limit} custom AI artwork generations for this event.`,
                aiArtCredits: quota,
            });
        }

        const eventPayload = {
            title: dbEvent.title,
            description: dbEvent.description,
            date: dbEvent.date,
            location: dbEvent.location,
        };

        const generated = await generateCustomInviteBackdrop(eventPayload, {
            tone,
            theme,
            prompt,
            themeId: themeId || currentData.inviteDesign?.themeId,
        });

        const newAiArtUsed = quota.used + 1;
        const mergedDesign = sanitizeInviteDesignPayload(
            {
                ...(currentData.inviteDesign || {}),
                themeId: generated.themeId,
                backdropUrl: generated.backdropUrl,
                themePrompt: [theme, prompt].filter(Boolean).join(' — ') || currentData.inviteDesign?.themePrompt,
            },
            currentData.inviteDesign || {},
            dbEvent.title
        );

        // Save into community cache so future hosts with similar themes can reuse for $0
        const label = sanitizeText(theme || prompt || getThemeConfig(generated.themeId).name, 100) || 'Celebration Art';
        const themeKey = `${generated.themeId}:${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64)}`;
        try {
            await query(
                `INSERT INTO shared_invite_backdrops (id, theme_key, label, event_category, image_data, palette, usage_count, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6, 1, $7)`,
                [
                    uuidv4(),
                    themeKey,
                    label,
                    getThemeConfig(generated.themeId).category,
                    generated.backdropUrl,
                    JSON.stringify({ themeId: generated.themeId }),
                    req.user.id,
                ]
            );
        } catch (cacheErr) {
            console.warn('[AI-INVITE-BACKDROP] Community cache insert skipped:', cacheErr.message);
        }

        const coverImageUrl = `${getPublicOrigin(req)}/api/public/events/${encodeURIComponent(eventId)}/og-card.png?v=${Date.now()}`;
        const updatedData = {
            ...currentData,
            aiArtUsed: newAiArtUsed,
            inviteDesign: mergedDesign,
        };
        await persistEventInviteData(eventId, updatedData, coverImageUrl);

        res.json({
            backdropUrl: generated.backdropUrl,
            inviteDesign: mergedDesign,
            cover_image_url: coverImageUrl,
            provider: generated.provider,
            aiArtCredits: getArtQuotaInfo(userRow, updatedData),
        });
    } catch (error) {
        console.error('[AI-INVITE-BACKDROP] Error:', error);
        res.status(500).json({ error: 'Failed to generate custom AI backdrop' });
    }
});

// ============================================================================
// 4. SAVE MANUAL INVITE DESIGN & GUEST PERK SETTINGS
// ============================================================================
router.put('/events/:id/invite-design', authMiddleware, async (req, res) => {
    try {
        const eventId = req.params.id;
        const eventResult = await query('SELECT * FROM events WHERE id = $1', [eventId]);
        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const dbEvent = eventResult.rows[0];
        if (!canUserManageEvent(dbEvent, req.user)) {
            return res.status(403).json({
                error: 'Only the event host can save changes to the invitation design.',
            });
        }
        const currentData = dbEvent.data || {};
        const mergedDesign = sanitizeInviteDesignPayload(
            req.body?.inviteDesign || req.body || {},
            currentData.inviteDesign || {},
            dbEvent.title
        );

        const coverImageUrl = `${getPublicOrigin(req)}/api/public/events/${encodeURIComponent(eventId)}/og-card.png?v=${Date.now()}`;
        const updatedData = {
            ...currentData,
            inviteDesign: mergedDesign,
        };

        await persistEventInviteData(eventId, updatedData, coverImageUrl);

        res.json({
            success: true,
            inviteDesign: mergedDesign,
            cover_image_url: coverImageUrl,
        });
    } catch (error) {
        console.error('[SAVE-INVITE-DESIGN] Error:', error);
        res.status(500).json({ error: 'Failed to save invite design' });
    }
});

// ============================================================================
// 5. DYNAMIC OPENGRAPH CARD (1200x630) & POSTER (900x1200) PNG ENDPOINTS
// ============================================================================
router.get('/public/events/:id/og-card.png', async (req, res) => {
    try {
        const eventResult = await query(
            'SELECT id, title, date, location, description, data FROM events WHERE id = $1',
            [req.params.id]
        );
        if (eventResult.rows.length === 0) {
            return res.status(404).send('Event not found');
        }

        const pngBuffer = await renderInviteCardPng(eventResult.rows[0], { mode: 'og' });
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.send(pngBuffer);
    } catch (error) {
        console.error('[OG-CARD] Render error:', error);
        res.status(500).send('Failed to render card');
    }
});

router.get('/public/events/:id/poster.png', async (req, res) => {
    try {
        const eventResult = await query(
            'SELECT id, title, date, location, description, data FROM events WHERE id = $1',
            [req.params.id]
        );
        if (eventResult.rows.length === 0) {
            return res.status(404).send('Event not found');
        }

        const ev = eventResult.rows[0];
        const pngBuffer = await renderInviteCardPng(ev, { mode: 'poster' });
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Cache-Control', 'public, max-age=60');
        if (req.query.download === '1') {
            const safeSlug = String(ev.title || 'invite')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '') || 'invite';
            res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-invite.png"`);
        }
        res.send(pngBuffer);
    } catch (error) {
        console.error('[POSTER] Render error:', error);
        res.status(500).send('Failed to render poster');
    }
});

// ============================================================================
// 6. PUBLIC EVENT FETCH WITH PRIVACY-SAFE SOCIAL PROOF & GUEST WIDGET FEED
// ============================================================================
router.get('/public/events/:id', async (req, res) => {
    try {
        const eventsResult = await query(
            'SELECT e.*, u.name as user_name FROM events e LEFT JOIN users u ON e.user_id = u.id WHERE e.id = $1',
            [req.params.id]
        );

        if (eventsResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const rawEvent = eventsResult.rows[0];
        const eventJsonData = rawEvent.data || {};
        const event = {
            ...rawEvent,
            ...eventJsonData,
            id: rawEvent.id,
            title: rawEvent.title,
            date: rawEvent.date,
            location: rawEvent.location,
            description: rawEvent.description,
            cover_image_url: rawEvent.cover_image_url,
            user_name: rawEvent.user_name,
            data: eventJsonData,
        };

        // Fetch specific invited/returning guest if ?guest=<id> is provided
        if (req.query.guest) {
            const guestResult = await query(
                `SELECT id, name, email, phone, rsvp, rsvp_status, expected_party_size,
                        dietary_restrictions, guest_note, song_request, bringing_item, attended
                 FROM guests WHERE id = $1 AND event_id = $2`,
                [req.query.guest, req.params.id]
            );
            if (guestResult.rows.length > 0) {
                event.currentUserGuest = guestResult.rows[0];
            }
        }

        // Compute privacy-safe social proof (NEVER expose guest phone numbers or emails!)
        const allGuestsRes = await query(
            `SELECT id, name, rsvp, rsvp_status, expected_party_size, guest_note, song_request, bringing_item, added_at
             FROM guests
             WHERE event_id = $1
             ORDER BY COALESCE(rsvp_updated_at, added_at) DESC`,
            [req.params.id]
        );

        let goingCount = 0;
        let maybeCount = 0;
        const attendees = [];
        const playlist = [];
        const potluckList = [];

        for (const g of allGuestsRes.rows) {
            const status =
                g.rsvp_status ||
                (g.rsvp === true ? 'going' : g.rsvp === false ? 'declined' : null);
            const partySize = Math.max(1, parseInt(g.expected_party_size || 1, 10) || 1);

            if (status === 'going') {
                goingCount += partySize;
            } else if (status === 'maybe') {
                maybeCount += 1;
            }

            const displayName = formatPrivacySafeDisplayName(g.name);
            if ((status === 'going' || status === 'maybe') && attendees.length < 24) {
                attendees.push({
                    id: g.id,
                    displayName,
                    initials: formatInitials(g.name),
                    status,
                    partySize,
                    note: g.guest_note || null,
                    songRequest: g.song_request || null,
                    bringingItem: g.bringing_item || null,
                });
            }

            if (g.song_request && status !== 'declined' && playlist.length < 15) {
                playlist.push({ song: g.song_request, by: displayName });
            }
            if (g.bringing_item && status !== 'declined' && potluckList.length < 20) {
                potluckList.push({ item: g.bringing_item, by: displayName });
            }
        }

        event.socialProof = {
            goingCount,
            maybeCount,
            totalInvited: allGuestsRes.rows.length,
            attendees,
            playlist,
            potluckList,
        };

        res.json(event);
    } catch (error) {
        console.error('[PUBLIC-EVENT] Fetch error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// ============================================================================
// 7. OPEN-LINK & PERSONALIZED PUBLIC RSVP + INSTANT TICKET ISSUANCE
// ============================================================================
router.post('/public/events/:eventId/rsvp', publicRsvpLimiter, async (req, res) => {
    try {
        const { eventId } = req.params;
        const {
            guestId: bodyGuestId,
            name,
            email,
            phone,
            response,
            partySize,
            plusOnes,
            dietaryRestrictions,
            note,
            songRequest,
            bringingItem,
        } = req.body || {};

        const eventResult = await query('SELECT id, title, data FROM events WHERE id = $1', [eventId]);
        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const eventData = eventResult.rows[0].data || {};
        const allowOpenRsvp = eventData.inviteDesign?.guestPerks?.allowOpenRsvp !== false;

        // Normalize RSVP response ('going' | 'yes' | true | 'maybe' | 'no' | 'declined' | false)
        let rsvpBool = null;
        let rsvpStatus = 'maybe';
        if (response === true || response === 'yes' || response === 'going') {
            rsvpBool = true;
            rsvpStatus = 'going';
        } else if (response === false || response === 'no' || response === 'declined') {
            rsvpBool = false;
            rsvpStatus = 'declined';
        } else if (response === 'maybe') {
            rsvpBool = null;
            rsvpStatus = 'maybe';
        } else {
            return res.status(400).json({ error: 'Invalid RSVP response value' });
        }

        const rawParty = partySize !== undefined ? Number(partySize) : plusOnes !== undefined ? Number(plusOnes) : 1;
        const clampedPartySize = rsvpStatus === 'declined' ? 1 : Math.min(15, Math.max(1, Math.round(rawParty) || 1));

        const cleanName = sanitizeText(name, 120);
        const cleanEmail = sanitizeText(email, 160)?.toLowerCase() || null;
        const cleanPhone = sanitizeText(phone, 32);
        const cleanDietary = sanitizeText(dietaryRestrictions, 200);
        const cleanNote = sanitizeText(note, 240);
        const cleanSong = sanitizeText(songRequest, 140);
        const cleanBringing = sanitizeText(bringingItem, 140);

        let existingGuest = null;

        // 1. Match by explicit guestId if provided and belongs to this event
        if (bodyGuestId) {
            const byId = await query(
                'SELECT * FROM guests WHERE id = $1 AND event_id = $2',
                [bodyGuestId, eventId]
            );
            if (byId.rows.length > 0) {
                existingGuest = byId.rows[0];
            }
        }

        // 2. Otherwise deduplicate by email or normalized phone subscriber digits on this event
        if (!existingGuest && (cleanEmail || cleanPhone)) {
            const candidates = await query(
                'SELECT * FROM guests WHERE event_id = $1',
                [eventId]
            );
            const targetDigits = normalizePhoneDigits(cleanPhone).replace(/^0+/, '');
            const targetTail = targetDigits.length >= 9 ? targetDigits.slice(-9) : targetDigits;

            existingGuest = candidates.rows.find((g) => {
                if (cleanEmail && g.email && g.email.toLowerCase() === cleanEmail) return true;
                if (targetTail && targetTail.length >= 8 && g.phone) {
                    const gDigits = normalizePhoneDigits(g.phone).replace(/^0+/, '');
                    const gTail = gDigits.length >= 9 ? gDigits.slice(-9) : gDigits;
                    if (gTail === targetTail) return true;
                }
                return false;
            }) || null;
        }

        let guest;
        if (existingGuest) {
            const updateResult = await query(
                `UPDATE guests
                 SET name = COALESCE($1, name),
                     email = COALESCE($2, email),
                     phone = COALESCE($3, phone),
                     rsvp = $4,
                     rsvp_status = $5,
                     expected_party_size = $6,
                     dietary_restrictions = COALESCE($7, dietary_restrictions),
                     guest_note = COALESCE($8, guest_note),
                     song_request = COALESCE($9, song_request),
                     bringing_item = COALESCE($10, bringing_item),
                     rsvp_updated_at = CURRENT_TIMESTAMP
                 WHERE id = $11 AND event_id = $12
                 RETURNING *`,
                [
                    cleanName,
                    cleanEmail,
                    cleanPhone,
                    rsvpBool,
                    rsvpStatus,
                    clampedPartySize,
                    cleanDietary,
                    cleanNote,
                    cleanSong,
                    cleanBringing,
                    existingGuest.id,
                    eventId,
                ]
            );
            guest = updateResult.rows[0];
        } else {
            if (!allowOpenRsvp) {
                return res.status(403).json({
                    error: 'This event only accepts RSVPs from personal invitation links.',
                });
            }
            if (!cleanName) {
                return res.status(400).json({ error: 'Please enter your name to RSVP.' });
            }

            const newGuestId = uuidv4();
            const insertResult = await query(
                `INSERT INTO guests (
                    id, event_id, name, email, phone, rsvp, rsvp_status,
                    expected_party_size, dietary_restrictions, guest_note,
                    song_request, bringing_item, rsvp_updated_at
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, CURRENT_TIMESTAMP)
                RETURNING *`,
                [
                    newGuestId,
                    eventId,
                    cleanName,
                    cleanEmail,
                    cleanPhone,
                    rsvpBool,
                    rsvpStatus,
                    clampedPartySize,
                    cleanDietary,
                    cleanNote,
                    cleanSong,
                    cleanBringing,
                ]
            );
            guest = insertResult.rows[0];
        }

        res.json({
            success: true,
            message: 'RSVP saved!',
            guest,
        });
    } catch (error) {
        console.error('[PUBLIC-RSVP] Error:', error);
        res.status(500).json({ error: 'Failed to submit RSVP' });
    }
});

// ============================================================================
// 8. 1-TAP GUEST MICRO-ENGAGEMENT UPDATE (SONG, POTLUCK, HYPE NOTE, DIETARY)
// ============================================================================
router.patch('/public/events/:eventId/guests/:guestId/extras', publicRsvpLimiter, async (req, res) => {
    try {
        const { eventId, guestId } = req.params;
        const { dietaryRestrictions, note, songRequest, bringingItem, partySize } = req.body || {};

        const existingRes = await query(
            'SELECT * FROM guests WHERE id = $1 AND event_id = $2',
            [guestId, eventId]
        );
        if (existingRes.rows.length === 0) {
            return res.status(404).json({ error: 'Guest ticket not found' });
        }

        const current = existingRes.rows[0];
        const nextDietary =
            dietaryRestrictions !== undefined
                ? sanitizeText(dietaryRestrictions, 200)
                : current.dietary_restrictions;
        const nextNote = note !== undefined ? sanitizeText(note, 240) : current.guest_note;
        const nextSong =
            songRequest !== undefined ? sanitizeText(songRequest, 140) : current.song_request;
        const nextBringing =
            bringingItem !== undefined ? sanitizeText(bringingItem, 140) : current.bringing_item;
        const nextPartySize =
            partySize !== undefined
                ? Math.min(15, Math.max(1, Math.round(Number(partySize)) || 1))
                : current.expected_party_size || 1;

        const updated = await query(
            `UPDATE guests
             SET dietary_restrictions = $1,
                 guest_note = $2,
                 song_request = $3,
                 bringing_item = $4,
                 expected_party_size = $5,
                 rsvp_updated_at = CURRENT_TIMESTAMP
             WHERE id = $6 AND event_id = $7
             RETURNING *`,
            [nextDietary, nextNote, nextSong, nextBringing, nextPartySize, guestId, eventId]
        );

        res.json({ success: true, guest: updated.rows[0] });
    } catch (error) {
        console.error('[GUEST-EXTRAS] Error:', error);
        res.status(500).json({ error: 'Failed to update guest preferences' });
    }
});

export default router;
