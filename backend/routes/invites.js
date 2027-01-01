import crypto from 'crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import sharp from 'sharp';
import { v2 as cloudinary } from 'cloudinary';
import { v4 as uuidv4 } from 'uuid';
import { query } from '../db/connection.js';
import { authMiddleware, verifyToken } from '../server/auth.js';
import { sendNotificationToUser } from '../services/notificationService.js';
import { sendRsvpAlertEmail } from '../server/email.js';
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

const partyPhotoUploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many photo uploads in a short period. Please wait a few minutes.' },
});

const publicEventReadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 150,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many public invitation requests. Please wait a few minutes.' },
});

const MAX_PARTY_PHOTOS_PER_EVENT = 150;
const MAX_PARTY_PHOTO_BYTES = 3.5 * 1024 * 1024; // ~3.5MB max after client compression
const MAX_PARTY_PHOTO_PIXELS = 25_000_000; // Guard against decompression-bomb images

export const VALID_KID_AGE_GROUPS = ['0-4', '5-9', '10-13', '14-17'];

let guestBreakdownColumnsEnsured = false;
async function ensureGuestBreakdownColumns() {
    if (guestBreakdownColumnsEnsured) return;
    const alters = [
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS adults_count INTEGER',
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS kids_count INTEGER DEFAULT 0',
        "ALTER TABLE guests ADD COLUMN IF NOT EXISTS kids_ages JSONB DEFAULT '[]'::jsonb",
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS veg_count INTEGER',
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS non_veg_count INTEGER',
    ];
    for (const sql of alters) {
        await query(sql).catch(() => {});
    }
    guestBreakdownColumnsEnsured = true;
}

function parseKidsAgesArray(raw) {
    if (!raw) return [];
    let arr = raw;
    if (typeof raw === 'string') {
        try {
            arr = JSON.parse(raw);
        } catch {
            arr = raw.split(',').map((s) => s.trim());
        }
    }
    if (!Array.isArray(arr)) return [];
    return arr
        .map((item) => String(item || '').trim())
        .filter((item) => VALID_KID_AGE_GROUPS.includes(item))
        .slice(0, 15);
}

/**
 * Normalizes Adults + Kids + Kids Age Groups + Veg/Non-Veg counts consistently
 * across new RSVPs, returning guest updates, and quick extras patches.
 */
function resolveGuestBreakdown(body = {}, rsvpStatus = 'going', existingGuest = null) {
    if (rsvpStatus === 'declined') {
        return {
            partySize: 1,
            adultsCount: 1,
            kidsCount: 0,
            kidsAges: [],
            vegCount: null,
            nonVegCount: null,
        };
    }

    const hasExplicitAdultsOrKids =
        body.adultsCount !== undefined || body.kidsCount !== undefined;
    const hasExplicitPartySize =
        body.partySize !== undefined || body.plusOnes !== undefined;

    let adultsCount = null;
    let kidsCount = 0;
    let partySize = 1;
    let kidsAges = [];

    if (hasExplicitAdultsOrKids) {
        adultsCount = Math.min(
            15,
            Math.max(1, Math.round(Number(body.adultsCount ?? 1)) || 1)
        );
        kidsCount = Math.min(
            10,
            Math.max(0, Math.round(Number(body.kidsCount ?? 0)) || 0)
        );
        partySize = Math.min(25, adultsCount + kidsCount);
        kidsAges =
            kidsCount > 0
                ? parseKidsAgesArray(body.kidsAges ?? existingGuest?.kids_ages).slice(0, kidsCount)
                : [];
    } else if (hasExplicitPartySize) {
        const rawParty =
            body.partySize !== undefined ? Number(body.partySize) : Number(body.plusOnes);
        partySize = Math.min(20, Math.max(1, Math.round(rawParty) || 1));
        if (
            existingGuest &&
            Number(existingGuest.adults_count || 0) + Number(existingGuest.kids_count || 0) ===
                partySize
        ) {
            adultsCount = Number(existingGuest.adults_count);
            kidsCount = Number(existingGuest.kids_count || 0);
            kidsAges = kidsCount > 0 ? parseKidsAgesArray(existingGuest.kids_ages).slice(0, kidsCount) : [];
        } else {
            adultsCount = partySize;
            kidsCount = 0;
            kidsAges = [];
        }
    } else if (existingGuest) {
        partySize = Math.max(1, parseInt(existingGuest.expected_party_size || 1, 10) || 1);
        if (
            existingGuest.adults_count !== null &&
            existingGuest.adults_count !== undefined
        ) {
            adultsCount = Math.max(1, parseInt(existingGuest.adults_count, 10) || 1);
            kidsCount = Math.max(0, parseInt(existingGuest.kids_count || 0, 10) || 0);
            kidsAges = kidsCount > 0 ? parseKidsAgesArray(existingGuest.kids_ages).slice(0, kidsCount) : [];
        } else {
            adultsCount = partySize;
            kidsCount = 0;
            kidsAges = [];
        }
    } else {
        partySize = 1;
        adultsCount = 1;
        kidsCount = 0;
        kidsAges = [];
    }

    // Resolve Veg vs Non-Veg counts
    let vegCount = null;
    let nonVegCount = null;
    const foodPref =
        typeof body.foodPreference === 'string'
            ? body.foodPreference.trim().toLowerCase()
            : null;
    const hasExplicitVegCounts =
        body.vegCount !== undefined || body.nonVegCount !== undefined;

    if (foodPref === 'veg' || foodPref === 'all_veg') {
        vegCount = partySize;
        nonVegCount = 0;
    } else if (foodPref === 'non_veg' || foodPref === 'non-veg' || foodPref === 'all_non_veg') {
        vegCount = 0;
        nonVegCount = partySize;
    } else if (foodPref === 'unspecified' || foodPref === 'none') {
        vegCount = null;
        nonVegCount = null;
    } else if (foodPref === 'mixed' || hasExplicitVegCounts) {
        if (body.vegCount === null && body.nonVegCount === null) {
            vegCount = null;
            nonVegCount = null;
        } else {
            const v = Math.min(
                partySize,
                Math.max(0, Math.round(Number(body.vegCount ?? 0)) || 0)
            );
            const nv =
                body.nonVegCount !== undefined && body.nonVegCount !== null
                    ? Math.min(
                          partySize - v,
                          Math.max(0, Math.round(Number(body.nonVegCount)) || 0)
                      )
                    : Math.max(0, partySize - v);
            vegCount = v;
            nonVegCount = nv;
        }
    } else if (typeof body.dietaryRestrictions === 'string' && body.dietaryRestrictions.trim()) {
        const lower = body.dietaryRestrictions.toLowerCase();
        if (/\b(veg|vegetarian|vegan|jain)\b/.test(lower) && !/non[-\s]?veg/.test(lower)) {
            vegCount = partySize;
            nonVegCount = 0;
        } else if (/non[-\s]?veg/.test(lower)) {
            vegCount = 0;
            nonVegCount = partySize;
        }
    }

    if (
        vegCount === null &&
        nonVegCount === null &&
        foodPref === null &&
        !hasExplicitVegCounts &&
        existingGuest &&
        (existingGuest.veg_count !== null && existingGuest.veg_count !== undefined)
    ) {
        const prevVeg = Math.max(0, parseInt(existingGuest.veg_count || 0, 10) || 0);
        const prevNonVeg = Math.max(0, parseInt(existingGuest.non_veg_count || 0, 10) || 0);
        if (prevVeg + prevNonVeg === partySize) {
            vegCount = prevVeg;
            nonVegCount = prevNonVeg;
        } else if (prevVeg > 0 && prevNonVeg === 0) {
            vegCount = partySize;
            nonVegCount = 0;
        } else if (prevNonVeg > 0 && prevVeg === 0) {
            vegCount = 0;
            nonVegCount = partySize;
        }
    }

    return {
        partySize,
        adultsCount,
        kidsCount,
        kidsAges,
        vegCount,
        nonVegCount,
    };
}

/**
 * Stateless HMAC-SHA256 capability token binding (eventId, guestId) to the
 * server's JWT_SECRET so guests cannot impersonate or mutate another guest's
 * RSVP, perks, or party photos even if a UUID were ever observed.
 */
export function signGuestToken(eventId, guestId) {
    return crypto
        .createHmac('sha256', process.env.JWT_SECRET)
        .update(`guest:${String(eventId)}:${String(guestId)}`)
        .digest('hex');
}

export function verifyGuestToken(eventId, guestId, candidateToken) {
    if (
        !eventId ||
        !guestId ||
        typeof candidateToken !== 'string' ||
        !/^[0-9a-f]{64}$/i.test(candidateToken)
    ) {
        return false;
    }
    const expected = Buffer.from(signGuestToken(eventId, guestId), 'hex');
    const actual = Buffer.from(candidateToken, 'hex');
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
}

/**
 * Irreversible opaque key for public attendee chips so real guest UUIDs are
 * never broadcast in public socialProof feeds.
 */
export function publicAttendeeKey(eventId, guestId) {
    return crypto
        .createHmac('sha256', process.env.JWT_SECRET)
        .update(`att:${String(eventId)}:${String(guestId)}`)
        .digest('hex')
        .slice(0, 14);
}

/**
 * Strip guest PII (email, phone) from all public-facing guest objects.
 */
function sanitizePublicGuest(g) {
    if (!g) return null;
    const partySize = Math.max(1, parseInt(g.expected_party_size || 1, 10) || 1);
    const kidsCount = Math.max(0, parseInt(g.kids_count || 0, 10) || 0);
    const adultsCount =
        g.adults_count !== null && g.adults_count !== undefined
            ? Math.max(1, parseInt(g.adults_count, 10) || 1)
            : Math.max(1, partySize - kidsCount);
    return {
        id: g.id,
        name: g.name,
        rsvp: g.rsvp,
        rsvp_status: g.rsvp_status || null,
        expected_party_size: partySize,
        adults_count: adultsCount,
        kids_count: kidsCount,
        kids_ages: parseKidsAgesArray(g.kids_ages),
        veg_count: g.veg_count !== null && g.veg_count !== undefined ? Number(g.veg_count) : null,
        non_veg_count:
            g.non_veg_count !== null && g.non_veg_count !== undefined
                ? Number(g.non_veg_count)
                : null,
        dietary_restrictions: g.dietary_restrictions || null,
        guest_note: g.guest_note || null,
        song_request: g.song_request || null,
        bringing_item: g.bringing_item || null,
        attended: Boolean(g.attended),
    };
}

/**
 * Strip uploader guest_id & cloudinary_public_id from public photo feeds;
 * compute boolean can_delete server-side only for verified owners or hosts.
 */
function sanitizePublicPhoto(photo, { isHost = false, verifiedGuestId = null } = {}) {
    const isOwner =
        Boolean(verifiedGuestId) &&
        Boolean(photo.guest_id) &&
        String(verifiedGuestId) === String(photo.guest_id);
    return {
        id: photo.id,
        event_id: photo.event_id,
        uploader_name: photo.uploader_name,
        uploader_role: photo.uploader_role,
        image_url: photo.image_url,
        caption: photo.caption || null,
        created_at: photo.created_at,
        can_delete: Boolean(isHost || isOwner),
    };
}

export async function resolveOptionalHostUser(req) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    if (!decoded?.id) return null;
    try {
        const res = await query(
            'SELECT id, name, email, phone, is_admin FROM users WHERE id = $1',
            [decoded.id]
        );
        return res.rows[0] || null;
    } catch {
        return null;
    }
}

export function sanitizeText(val, maxLen = 200) {
    if (val === undefined || val === null) return null;
    const cleaned = String(val)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .trim();
    return cleaned ? cleaned.slice(0, maxLen) : null;
}

export function normalizePhoneDigits(phone) {
    if (!phone) return '';
    return String(phone).replace(/\D/g, '');
}

export function normalizePersonName(name) {
    return String(name || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
}

function getGuestCookieName(eventId) {
    const clean = String(eventId || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
    return `hosteze_gs_${clean}`;
}

export function setGuestSessionCookie(req, res, eventId, guestId) {
    if (!eventId || !guestId) return;
    const cookieName = getGuestCookieName(eventId);
    const token = signGuestToken(eventId, guestId);
    const value = encodeURIComponent(`${guestId}.${token}`);
    const isHttps =
        req.secure ||
        req.headers['x-forwarded-proto'] === 'https' ||
        process.env.NODE_ENV === 'production';
    const maxAge = 180 * 24 * 60 * 60; // 180 days
    const attrs = [
        `${cookieName}=${value}`,
        'Path=/',
        `Max-Age=${maxAge}`,
        'HttpOnly',
        'SameSite=Lax',
    ];
    if (isHttps) attrs.push('Secure');
    res.append('Set-Cookie', attrs.join('; '));
}

export function readVerifiedGuestIdFromCookie(req, eventId) {
    const rawCookie = req.headers?.cookie;
    if (!rawCookie || typeof rawCookie !== 'string') return null;
    const targetName = getGuestCookieName(eventId);
    for (const part of rawCookie.split(';')) {
        const eqIdx = part.indexOf('=');
        if (eqIdx === -1) continue;
        const key = part.slice(0, eqIdx).trim();
        if (key !== targetName) continue;
        let decoded = '';
        try {
            decoded = decodeURIComponent(part.slice(eqIdx + 1).trim());
        } catch {
            return null;
        }
        const dotIdx = decoded.indexOf('.');
        if (dotIdx === -1) return null;
        const candidateGuestId = decoded.slice(0, dotIdx);
        const candidateToken = decoded.slice(dotIdx + 1);
        if (verifyGuestToken(eventId, candidateGuestId, candidateToken)) {
            return candidateGuestId;
        }
    }
    return null;
}

function getPublicOrigin(req) {
    if (process.env.PUBLIC_APP_URL) {
        return process.env.PUBLIC_APP_URL.replace(/\/$/, '');
    }
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.get('host') || 'events.hosteze.app';
    return `${proto}://${host}`;
}

export function formatPrivacySafeDisplayName(fullName) {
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

export function canUserManageEvent(eventRow, user) {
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
        enablePhotoWall:
            incomingPerks.enablePhotoWall !== undefined
                ? Boolean(incomingPerks.enablePhotoWall)
                : existingPerks.enablePhotoWall !== undefined
                  ? Boolean(existingPerks.enablePhotoWall)
                  : true,
        enableQrPass:
            incomingPerks.enableQrPass !== undefined
                ? Boolean(incomingPerks.enableQrPass)
                : existingPerks.enableQrPass !== undefined
                  ? Boolean(existingPerks.enableQrPass)
                  : false,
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
            'Tap below to RSVP in seconds — we cannot wait to celebrate with you!',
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
                        ? `Each event includes ${quota.limit} custom AI artwork generations — all 12 designer themes and community backdrops remain unlimited & free!`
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

        // Optional inline Date & Start/End Time update from AI Invite Studio
        const sched = req.body?.eventSchedule;
        if (sched && typeof sched === 'object') {
            if (sched.time !== undefined) {
                updatedData.time = sanitizeText(sched.time, 24) || '';
            }
            if (sched.time24 !== undefined) {
                updatedData.time24 = /^\d{2}:\d{2}$/.test(String(sched.time24 || ''))
                    ? String(sched.time24)
                    : '';
            }
            if (sched.endTime !== undefined) {
                updatedData.endTime = sanitizeText(sched.endTime, 24) || '';
            }
            if (sched.endTime24 !== undefined) {
                updatedData.endTime24 = /^\d{2}:\d{2}$/.test(String(sched.endTime24 || ''))
                    ? String(sched.endTime24)
                    : '';
            }
            if (sched.date !== undefined) {
                const rawDateStr = String(sched.date || '').trim();
                if (!rawDateStr) {
                    await query('UPDATE events SET date = NULL WHERE id = $1', [eventId]);
                } else if (/^\d{4}-\d{2}-\d{2}$/.test(rawDateStr)) {
                    await query('UPDATE events SET date = $1 WHERE id = $2', [rawDateStr, eventId]);
                }
            }
        }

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
router.get('/public/events/:id', publicEventReadLimiter, async (req, res) => {
    try {
        await ensureGuestBreakdownColumns();
        const eventId = req.params.id;
        const eventsResult = await query(
            'SELECT e.*, u.name as user_name FROM events e LEFT JOIN users u ON e.user_id = u.id WHERE e.id = $1',
            [eventId]
        );

        if (eventsResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const rawEvent = eventsResult.rows[0];
        const eventJsonData = rawEvent.data || {};
        const hostUser = await resolveOptionalHostUser(req);
        const isHost = Boolean(hostUser && canUserManageEvent(rawEvent, hostUser));

        // Strict public field allowlist — never leak user_id, co-organizer PII,
        // vendor quotes, private host tasks, budgets, or internal quota counters.
        const event = {
            id: rawEvent.id,
            title: rawEvent.title,
            date: rawEvent.date,
            time: eventJsonData.time || null,
            time24: eventJsonData.time24 || null,
            endTime: eventJsonData.endTime || null,
            endTime24: eventJsonData.endTime24 || null,
            location: rawEvent.location || null,
            description: rawEvent.description || null,
            country: rawEvent.country || eventJsonData.country || null,
            cover_image_url: rawEvent.cover_image_url || null,
            user_name: rawEvent.user_name || null,
            venue: eventJsonData.venue || null,
            inviteDesign: eventJsonData.inviteDesign || {},
        };

        // Fetch specific invited/returning guest via ?guest=<id> OR persistent signed HttpOnly cookie
        // (Guest UUIDs are never exposed in public feeds; email & phone are always stripped.)
        let verifiedCallerGuestId = null;
        const lookupGuestId = req.query.guest || readVerifiedGuestIdFromCookie(req, eventId);
        if (lookupGuestId) {
            const guestResult = await query(
                `SELECT id, name, rsvp, rsvp_status, expected_party_size,
                        adults_count, kids_count, kids_ages, veg_count, non_veg_count,
                        dietary_restrictions, guest_note, song_request, bringing_item, attended
                 FROM guests WHERE id = $1 AND event_id = $2`,
                [lookupGuestId, eventId]
            );
            if (guestResult.rows.length > 0) {
                const matchedGuest = guestResult.rows[0];
                event.currentUserGuest = sanitizePublicGuest(matchedGuest);
                event.guestToken = signGuestToken(eventId, matchedGuest.id);
                verifiedCallerGuestId = matchedGuest.id;
                setGuestSessionCookie(req, res, eventId, matchedGuest.id);
            }
        }

        // Compute privacy-safe social proof (NEVER expose guest UUIDs, phone numbers, or emails!)
        const allGuestsRes = await query(
            `SELECT id, name, rsvp, rsvp_status, expected_party_size, guest_note, song_request, bringing_item, added_at
             FROM guests
             WHERE event_id = $1
             ORDER BY COALESCE(rsvp_updated_at, added_at) DESC`,
            [eventId]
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
                    id: publicAttendeeKey(eventId, g.id),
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

        const photoWallEnabled = eventJsonData.inviteDesign?.guestPerks?.enablePhotoWall !== false;
        if (!photoWallEnabled && !isHost) {
            event.partyPhotos = [];
        } else {
            try {
                const photosRes = await query(
                    `SELECT id, event_id, guest_id, uploader_name, uploader_role, image_url, caption, created_at
                     FROM event_party_photos
                     WHERE event_id = $1
                     ORDER BY created_at DESC
                     LIMIT 120`,
                    [eventId]
                );
                event.partyPhotos = photosRes.rows.map((row) =>
                    sanitizePublicPhoto(row, {
                        isHost,
                        verifiedGuestId: verifiedCallerGuestId,
                    })
                );
            } catch {
                event.partyPhotos = [];
            }
        }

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
        await ensureGuestBreakdownColumns();
        const { eventId } = req.params;
        const {
            guestId: bodyGuestId,
            guestToken: bodyGuestToken,
            forceNewGuest,
            name,
            email,
            phone,
            response,
            partySize,
            plusOnes,
            adultsCount,
            kidsCount,
            kidsAges,
            foodPreference,
            vegCount,
            nonVegCount,
            dietaryRestrictions,
            note,
            songRequest,
            bringingItem,
        } = req.body || {};

        const eventResult = await query(
            `SELECT e.id, e.user_id, e.title, e.data, u.email AS host_email, u.name AS host_name
             FROM events e
             LEFT JOIN users u ON e.user_id = u.id
             WHERE e.id = $1`,
            [eventId]
        );
        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const eventRow = eventResult.rows[0];
        const eventData = eventRow.data || {};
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

        const hasExplicitPartyInput =
            partySize !== undefined ||
            plusOnes !== undefined ||
            adultsCount !== undefined ||
            kidsCount !== undefined ||
            foodPreference !== undefined ||
            vegCount !== undefined ||
            nonVegCount !== undefined;

        const cleanName = sanitizeText(name, 120);
        const cleanEmail = sanitizeText(email, 160)?.toLowerCase() || null;
        const cleanPhone = sanitizeText(phone, 32);
        const cleanDietary = sanitizeText(dietaryRestrictions, 200);
        const cleanNote = sanitizeText(note, 240);
        const cleanSong = sanitizeText(songRequest, 140);
        const cleanBringing = sanitizeText(bringingItem, 140);

        let existingGuest = null;
        let matchedByNameOnly = false;

        // 1. Match by explicit guestId ONLY when paired with a valid signed guestToken (or Host JWT)
        if (!forceNewGuest && bodyGuestId) {
            const suppliedToken = bodyGuestToken || req.headers['x-guest-token'];
            const hostUser = await resolveOptionalHostUser(req);
            const isHost = Boolean(hostUser && canUserManageEvent(eventRow, hostUser));
            if (!isHost && !verifyGuestToken(eventId, bodyGuestId, suppliedToken)) {
                return res.status(403).json({
                    error: 'Invalid or missing guest authorization token. Please reload your invite link.',
                });
            }
            const byId = await query(
                'SELECT * FROM guests WHERE id = $1 AND event_id = $2',
                [bodyGuestId, eventId]
            );
            if (byId.rows.length > 0) {
                existingGuest = byId.rows[0];
            }
        }

        // 1B. Match by persistent signed HttpOnly device cookie if guest didn't explicitly switch identity
        if (!forceNewGuest && !existingGuest && !bodyGuestId) {
            const cookieGuestId = readVerifiedGuestIdFromCookie(req, eventId);
            if (cookieGuestId) {
                const byCookie = await query(
                    'SELECT * FROM guests WHERE id = $1 AND event_id = $2',
                    [cookieGuestId, eventId]
                );
                if (byCookie.rows.length > 0) {
                    const cg = byCookie.rows[0];
                    if (
                        !cleanName ||
                        normalizePersonName(cg.name) === normalizePersonName(cleanName)
                    ) {
                        existingGuest = cg;
                    }
                }
            }
        }

        // 2. Deduplicate by email, normalized phone digits, OR exact normalized name on this event
        if (!forceNewGuest && !existingGuest && (cleanEmail || cleanPhone || cleanName)) {
            const candidates = await query(
                'SELECT * FROM guests WHERE event_id = $1 ORDER BY added_at ASC',
                [eventId]
            );
            const targetDigits = normalizePhoneDigits(cleanPhone).replace(/^0+/, '');
            const targetTail = targetDigits.length >= 9 ? targetDigits.slice(-9) : targetDigits;

            // 2A. Exact email or phone tail match first (strongest identifier)
            if (cleanEmail || (targetTail && targetTail.length >= 8)) {
                existingGuest =
                    candidates.rows.find((g) => {
                        if (cleanEmail && g.email && g.email.toLowerCase() === cleanEmail) {
                            return true;
                        }
                        if (targetTail && targetTail.length >= 8 && g.phone) {
                            const gDigits = normalizePhoneDigits(g.phone).replace(/^0+/, '');
                            const gTail = gDigits.length >= 9 ? gDigits.slice(-9) : gDigits;
                            if (gTail === targetTail) return true;
                        }
                        return false;
                    }) || null;
            }

            // 2B. Exact normalized name match (prevents duplicate guest rows when returning
            // guests re-open the link in WhatsApp/Chrome without typing a phone number!)
            if (!existingGuest && cleanName) {
                const normTarget = normalizePersonName(cleanName);
                const nameMatch =
                    candidates.rows.find((g) => {
                        if (normalizePersonName(g.name) !== normTarget) return false;
                        // Do not merge two genuinely different people who supplied different phones/emails
                        if (cleanEmail && g.email && g.email.toLowerCase() !== cleanEmail) {
                            return false;
                        }
                        if (targetTail && targetTail.length >= 8 && g.phone) {
                            const gDigits = normalizePhoneDigits(g.phone).replace(/^0+/, '');
                            const gTail = gDigits.length >= 9 ? gDigits.slice(-9) : gDigits;
                            if (gTail && gTail !== targetTail) return false;
                        }
                        return true;
                    }) || null;

                if (nameMatch) {
                    existingGuest = nameMatch;
                    matchedByNameOnly = true;
                }
            }
        }

        const breakdown = resolveGuestBreakdown(req.body || {}, rsvpStatus, existingGuest);
        const clampedPartySize = breakdown.partySize;

        const previousRsvpStatus = existingGuest?.rsvp_status || null;
        let guest;
        if (existingGuest) {
            // Security safeguard: an unverified name-only submission cannot cancel an existing 'going' guest!
            if (
                matchedByNameOnly &&
                existingGuest.rsvp_status === 'going' &&
                rsvpStatus === 'declined'
            ) {
                return res.status(403).json({
                    error: 'To cancel an existing confirmed RSVP, please open your personal invitation link or enter the phone/email used when RSVPing.',
                });
            }
            const nextDietary =
                dietaryRestrictions !== undefined
                    ? cleanDietary
                    : existingGuest.dietary_restrictions;
            const nextNote = note !== undefined ? cleanNote : existingGuest.guest_note;
            const nextSong = songRequest !== undefined ? cleanSong : existingGuest.song_request;
            const nextBringing =
                bringingItem !== undefined ? cleanBringing : existingGuest.bringing_item;

            const updateResult = await query(
                `UPDATE guests
                 SET name = COALESCE($1, name),
                     email = COALESCE($2, email),
                     phone = COALESCE($3, phone),
                     rsvp = $4,
                     rsvp_status = $5,
                     expected_party_size = $6,
                     adults_count = $7,
                     kids_count = $8,
                     kids_ages = $9,
                     veg_count = $10,
                     non_veg_count = $11,
                     dietary_restrictions = $12,
                     guest_note = $13,
                     song_request = $14,
                     bringing_item = $15,
                     rsvp_updated_at = CURRENT_TIMESTAMP
                 WHERE id = $16 AND event_id = $17
                 RETURNING *`,
                [
                    cleanName,
                    cleanEmail,
                    cleanPhone,
                    rsvpBool,
                    rsvpStatus,
                    breakdown.partySize,
                    breakdown.adultsCount,
                    breakdown.kidsCount,
                    JSON.stringify(breakdown.kidsAges),
                    breakdown.vegCount,
                    breakdown.nonVegCount,
                    nextDietary,
                    nextNote,
                    nextSong,
                    nextBringing,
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
                    expected_party_size, adults_count, kids_count, kids_ages,
                    veg_count, non_veg_count, dietary_restrictions, guest_note,
                    song_request, bringing_item, rsvp_updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6, $7,
                    $8, $9, $10, $11,
                    $12, $13, $14, $15,
                    $16, $17, CURRENT_TIMESTAMP
                )
                RETURNING *`,
                [
                    newGuestId,
                    eventId,
                    cleanName,
                    cleanEmail,
                    cleanPhone,
                    rsvpBool,
                    rsvpStatus,
                    breakdown.partySize,
                    breakdown.adultsCount,
                    breakdown.kidsCount,
                    JSON.stringify(breakdown.kidsAges),
                    breakdown.vegCount,
                    breakdown.nonVegCount,
                    cleanDietary,
                    cleanNote,
                    cleanSong,
                    cleanBringing,
                ]
            );
            guest = insertResult.rows[0];
        }

        const isSilentGameRejoin =
            Boolean(existingGuest) &&
            previousRsvpStatus === guest.rsvp_status &&
            !hasExplicitPartyInput &&
            !cleanDietary &&
            !cleanNote &&
            !cleanSong &&
            !cleanBringing;

        // Fire non-blocking instant Push + Email alert to the event host (skip on silent game rejoins)
        if (process.env.NODE_ENV !== 'test' && eventRow.user_id && !isSilentGameRejoin) {
            const guestLabel = guest?.name || cleanName || 'A guest';
            const partyBadge =
                rsvpStatus === 'going' && clampedPartySize > 1
                    ? ` (+${clampedPartySize - 1}, ${clampedPartySize} total)`
                    : '';
            const dietarySnippet =
                cleanDietary && cleanDietary !== 'None' ? ` • 🥗 ${cleanDietary}` : '';
            const songSnippet = cleanSong ? ` • 🎵 "${cleanSong}"` : '';

            const pushTitle =
                rsvpStatus === 'going'
                    ? `🎉 New RSVP: ${eventRow.title}`
                    : rsvpStatus === 'maybe'
                      ? `🤔 Maybe RSVP: ${eventRow.title}`
                      : `RSVP Update: ${eventRow.title}`;

            const pushBody =
                rsvpStatus === 'going'
                    ? `${guestLabel}${partyBadge} is Going!${dietarySnippet}${songSnippet}`
                    : rsvpStatus === 'maybe'
                      ? `${guestLabel} marked Maybe${cleanNote ? ` — "${cleanNote}"` : ''}`
                      : `${guestLabel} can't make it${cleanNote ? ` — "${cleanNote}"` : ''}`;

            Promise.allSettled([
                sendNotificationToUser(eventRow.user_id, {
                    type: 'rsvp_update',
                    title: pushTitle,
                    body: pushBody,
                    data: { eventId, guestId: guest?.id },
                }),
                eventRow.host_email
                    ? sendRsvpAlertEmail({
                          to: eventRow.host_email,
                          hostName: eventRow.host_name,
                          eventTitle: eventRow.title,
                          eventId,
                          guestName: guestLabel,
                          rsvpStatus,
                          partySize: clampedPartySize,
                          dietary: cleanDietary,
                          songRequest: cleanSong,
                          note: cleanNote,
                      })
                    : Promise.resolve(),
            ]).catch(() => {});
        }

        setGuestSessionCookie(req, res, eventId, guest.id);

        res.json({
            success: true,
            reusedExistingGuest: Boolean(existingGuest),
            message: existingGuest ? 'Welcome back! RSVP updated.' : 'RSVP saved!',
            guest: sanitizePublicGuest(guest),
            guestToken: signGuestToken(eventId, guest.id),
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
        await ensureGuestBreakdownColumns();
        const { eventId, guestId } = req.params;
        const { dietaryRestrictions, note, songRequest, bringingItem, guestToken } =
            req.body || {};

        const eventRes = await query('SELECT * FROM events WHERE id = $1', [eventId]);
        if (eventRes.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const hostUser = await resolveOptionalHostUser(req);
        const isHost = Boolean(hostUser && canUserManageEvent(eventRes.rows[0], hostUser));
        const suppliedToken = guestToken || req.headers['x-guest-token'];
        const cookieGuestId = readVerifiedGuestIdFromCookie(req, eventId);
        const hasCookieAuth = Boolean(cookieGuestId && String(cookieGuestId) === String(guestId));

        if (!isHost && !hasCookieAuth && !verifyGuestToken(eventId, guestId, suppliedToken)) {
            return res.status(403).json({
                error: 'Unauthorized guest update. Please reload your personal RSVP pass.',
            });
        }

        const existingRes = await query(
            'SELECT * FROM guests WHERE id = $1 AND event_id = $2',
            [guestId, eventId]
        );
        if (existingRes.rows.length === 0) {
            return res.status(404).json({ error: 'Guest ticket not found' });
        }

        const current = existingRes.rows[0];
        const currentStatus =
            current.rsvp_status ||
            (current.rsvp === true ? 'going' : current.rsvp === false ? 'declined' : 'going');
        const breakdown = resolveGuestBreakdown(req.body || {}, currentStatus, current);

        const nextDietary =
            dietaryRestrictions !== undefined
                ? sanitizeText(dietaryRestrictions, 200)
                : current.dietary_restrictions;
        const nextNote = note !== undefined ? sanitizeText(note, 240) : current.guest_note;
        const nextSong =
            songRequest !== undefined ? sanitizeText(songRequest, 140) : current.song_request;
        const nextBringing =
            bringingItem !== undefined ? sanitizeText(bringingItem, 140) : current.bringing_item;

        const updated = await query(
            `UPDATE guests
             SET dietary_restrictions = $1,
                 guest_note = $2,
                 song_request = $3,
                 bringing_item = $4,
                 expected_party_size = $5,
                 adults_count = $6,
                 kids_count = $7,
                 kids_ages = $8,
                 veg_count = $9,
                 non_veg_count = $10,
                 rsvp_updated_at = CURRENT_TIMESTAMP
             WHERE id = $11 AND event_id = $12
             RETURNING *`,
            [
                nextDietary,
                nextNote,
                nextSong,
                nextBringing,
                breakdown.partySize,
                breakdown.adultsCount,
                breakdown.kidsCount,
                JSON.stringify(breakdown.kidsAges),
                breakdown.vegCount,
                breakdown.nonVegCount,
                guestId,
                eventId,
            ]
        );

        res.json({ success: true, guest: sanitizePublicGuest(updated.rows[0]) });
    } catch (error) {
        console.error('[GUEST-EXTRAS] Error:', error);
        res.status(500).json({ error: 'Failed to update guest preferences' });
    }
});

// ============================================================================
// 9. ZERO-LOGIN SHARED PARTY PHOTO ALBUM (CONFIRMED GUESTS + HOST MODERATION)
// ============================================================================
router.get('/public/events/:eventId/photos', publicEventReadLimiter, async (req, res) => {
    try {
        const { eventId } = req.params;
        const evCheck = await query('SELECT * FROM events WHERE id = $1', [eventId]);
        if (evCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const eventRow = evCheck.rows[0];
        const eventData = eventRow.data || {};
        const photoWallEnabled = eventData.inviteDesign?.guestPerks?.enablePhotoWall !== false;

        const hostUser = await resolveOptionalHostUser(req);
        const isHost = Boolean(hostUser && canUserManageEvent(eventRow, hostUser));

        if (!photoWallEnabled && !isHost) {
            return res.json({ photos: [] });
        }

        const callerGuestId = req.query.guestId || null;
        const callerGuestToken = req.headers['x-guest-token'] || req.query.guestToken || null;
        const verifiedGuestId =
            callerGuestId && verifyGuestToken(eventId, callerGuestId, callerGuestToken)
                ? callerGuestId
                : readVerifiedGuestIdFromCookie(req, eventId);

        const photosRes = await query(
            `SELECT id, event_id, guest_id, uploader_name, uploader_role, image_url, caption, created_at
             FROM event_party_photos
             WHERE event_id = $1
             ORDER BY created_at DESC
             LIMIT 150`,
            [eventId]
        );
        res.json({
            photos: photosRes.rows.map((row) =>
                sanitizePublicPhoto(row, { isHost, verifiedGuestId })
            ),
        });
    } catch (error) {
        console.error('[PARTY-PHOTOS-GET] Error:', error);
        res.status(500).json({ error: 'Failed to load party photos' });
    }
});

router.post('/public/events/:eventId/photos', partyPhotoUploadLimiter, async (req, res) => {
    try {
        const { eventId } = req.params;
        const { image, caption, guestId, guestToken } = req.body || {};

        if (!image || typeof image !== 'string' || !/^data:image\/(webp|jpe?g|png);base64,/i.test(image)) {
            return res.status(400).json({ error: 'Please select a valid JPEG, PNG, or WebP photo.' });
        }

        const commaIdx = image.indexOf(',');
        const rawBase64 = commaIdx >= 0 ? image.slice(commaIdx + 1) : '';
        const rawBuffer = Buffer.from(rawBase64, 'base64');
        if (!rawBuffer.length || rawBuffer.length > MAX_PARTY_PHOTO_BYTES) {
            return res.status(413).json({ error: 'Photo is too large. Please try another photo.' });
        }

        const eventRes = await query('SELECT * FROM events WHERE id = $1', [eventId]);
        if (eventRes.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }
        const eventRow = eventRes.rows[0];
        const eventData = eventRow.data || {};
        const photoWallEnabled = eventData.inviteDesign?.guestPerks?.enablePhotoWall !== false;

        // Authorize either Host/Co-organizer (JWT) OR RSVP'd Guest (valid guestId + signed guestToken)
        const hostUser = await resolveOptionalHostUser(req);
        const isHost = Boolean(hostUser && canUserManageEvent(eventRow, hostUser));

        let resolvedGuestId = null;
        let uploaderName = null;
        let uploaderRole = 'guest';

        if (isHost) {
            uploaderRole = 'host';
            uploaderName = sanitizeText(hostUser.name, 60) || 'Host';
        } else {
            if (!photoWallEnabled) {
                return res.status(403).json({
                    error: 'The host has turned off guest photo uploads for this event.',
                });
            }
            const cookieGuestId = readVerifiedGuestIdFromCookie(req, eventId);
            const effectiveGuestId = guestId || cookieGuestId;
            if (!effectiveGuestId) {
                return res.status(403).json({
                    error: 'Please RSVP first (takes 10 seconds!) so we can tag your photos in the party album.',
                    code: 'RSVP_REQUIRED_FOR_PHOTOS',
                });
            }
            const suppliedToken = guestToken || req.headers['x-guest-token'];
            const isCookieMatch =
                Boolean(cookieGuestId) && String(cookieGuestId) === String(effectiveGuestId);
            if (!isCookieMatch && !verifyGuestToken(eventId, effectiveGuestId, suppliedToken)) {
                return res.status(403).json({
                    error: 'Invalid or missing guest authorization token. Please RSVP on this device first.',
                    code: 'INVALID_GUEST_TOKEN',
                });
            }
            const guestRes = await query(
                'SELECT id, name, rsvp, rsvp_status FROM guests WHERE id = $1 AND event_id = $2',
                [effectiveGuestId, eventId]
            );
            if (guestRes.rows.length === 0) {
                return res.status(403).json({
                    error: 'Guest pass not found for this event. Please RSVP above first!',
                    code: 'RSVP_REQUIRED_FOR_PHOTOS',
                });
            }
            const gRow = guestRes.rows[0];
            if (gRow.rsvp_status === 'declined' || gRow.rsvp === false) {
                return res.status(403).json({
                    error: 'Switch your RSVP to Going or Maybe above to share party photos!',
                });
            }
            resolvedGuestId = gRow.id;
            uploaderName = formatPrivacySafeDisplayName(gRow.name);
        }

        // Server-side pixel validation + automatic EXIF/GPS metadata stripping via sharp
        let cleanWebpBuffer;
        try {
            cleanWebpBuffer = await sharp(rawBuffer, { limitInputPixels: MAX_PARTY_PHOTO_PIXELS })
                .rotate()
                .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
                .webp({ quality: 80 })
                .toBuffer();
        } catch {
            return res.status(400).json({
                error: 'Invalid or corrupted image file. Please choose a valid photo.',
            });
        }
        const sanitizedImageDataUrl = `data:image/webp;base64,${cleanWebpBuffer.toString('base64')}`;

        const countRes = await query(
            'SELECT COUNT(*) AS count FROM event_party_photos WHERE event_id = $1',
            [eventId]
        );
        if (parseInt(countRes.rows[0]?.count || '0', 10) >= MAX_PARTY_PHOTOS_PER_EVENT) {
            return res.status(403).json({
                error: `This party album has reached its ${MAX_PARTY_PHOTOS_PER_EVENT}-photo limit.`,
            });
        }

        let storedImageUrl = sanitizedImageDataUrl;
        let cloudinaryPublicId = null;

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
                const uploaded = await cloudinary.uploader.upload(sanitizedImageDataUrl, {
                    folder: `hosteze_party_photos/${eventId}`,
                    resource_type: 'image',
                    transformation: [{ width: 1400, height: 1400, crop: 'limit', quality: 'auto' }],
                });
                storedImageUrl = uploaded.secure_url;
                cloudinaryPublicId = uploaded.public_id;
            } catch (cloudErr) {
                console.warn('[PARTY-PHOTO] Cloudinary upload fell back to inline WebP:', cloudErr.message);
            }
        }

        const photoId = uuidv4();
        const cleanCaption = sanitizeText(caption, 160);

        const insertRes = await query(
            `INSERT INTO event_party_photos (
                id, event_id, guest_id, uploader_name, uploader_role, image_url, cloudinary_public_id, caption
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING id, event_id, guest_id, uploader_name, uploader_role, image_url, caption, created_at`,
            [
                photoId,
                eventId,
                resolvedGuestId,
                uploaderName,
                uploaderRole,
                storedImageUrl,
                cloudinaryPublicId,
                cleanCaption,
            ]
        );

        if (process.env.NODE_ENV !== 'test' && !isHost && eventRow.user_id) {
            sendNotificationToUser(eventRow.user_id, {
                type: 'party_photo',
                title: `📸 New Party Photo — ${eventRow.title}`,
                body: `${uploaderName} just dropped a photo into your party album!`,
                data: { eventId, photoId },
            }).catch(() => {});
        }

        res.status(201).json({
            success: true,
            photo: sanitizePublicPhoto(insertRes.rows[0], {
                isHost,
                verifiedGuestId: resolvedGuestId,
            }),
        });
    } catch (error) {
        console.error('[PARTY-PHOTOS-POST] Error:', error);
        res.status(500).json({ error: 'Failed to upload party photo' });
    }
});

router.delete('/public/events/:eventId/photos/:photoId', partyPhotoUploadLimiter, async (req, res) => {
    try {
        const { eventId, photoId } = req.params;
        const callerGuestId = req.query.guestId || req.body?.guestId || null;
        const callerGuestToken =
            req.headers['x-guest-token'] || req.body?.guestToken || req.query.guestToken || null;

        const eventRes = await query('SELECT * FROM events WHERE id = $1', [eventId]);
        if (eventRes.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }
        const eventRow = eventRes.rows[0];

        const photoRes = await query(
            'SELECT * FROM event_party_photos WHERE id = $1 AND event_id = $2',
            [photoId, eventId]
        );
        if (photoRes.rows.length === 0) {
            return res.status(404).json({ error: 'Photo not found' });
        }
        const photo = photoRes.rows[0];

        const hostUser = await resolveOptionalHostUser(req);
        const isHost = Boolean(hostUser && canUserManageEvent(eventRow, hostUser));
        const cookieGuestId = readVerifiedGuestIdFromCookie(req, eventId);
        const resolvedCallerGuestId = callerGuestId || cookieGuestId;
        const isOriginalGuestUploader =
            Boolean(resolvedCallerGuestId) &&
            Boolean(photo.guest_id) &&
            String(resolvedCallerGuestId) === String(photo.guest_id) &&
            ((Boolean(cookieGuestId) && String(cookieGuestId) === String(resolvedCallerGuestId)) ||
                verifyGuestToken(eventId, resolvedCallerGuestId, callerGuestToken));

        if (!isHost && !isOriginalGuestUploader) {
            return res.status(403).json({
                error: 'Only the event host or the guest who shared this photo can remove it.',
            });
        }

        if (
            photo.cloudinary_public_id &&
            process.env.CLOUDINARY_CLOUD_NAME &&
            process.env.CLOUDINARY_API_KEY &&
            process.env.CLOUDINARY_API_SECRET &&
            process.env.NODE_ENV !== 'test'
        ) {
            cloudinary.uploader.destroy(photo.cloudinary_public_id).catch(() => {});
        }

        await query('DELETE FROM event_party_photos WHERE id = $1 AND event_id = $2', [
            photoId,
            eventId,
        ]);

        res.json({ success: true, deletedId: photoId });
    } catch (error) {
        console.error('[PARTY-PHOTOS-DELETE] Error:', error);
        res.status(500).json({ error: 'Failed to delete photo' });
    }
});

export default router;
