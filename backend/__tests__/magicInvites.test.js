import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import sharp from 'sharp';
import { newDb } from 'pg-mem';
import { v4 as uuidv4 } from 'uuid';

// Build an in-memory PostgreSQL instance using pg-mem to test the real SQL queries,
// quota enforcement, sharp PNG/WebP rendering, and privacy-safe social proof end-to-end.
const mem = newDb();
mem.public.registerFunction({
    name: 'coalesce_test_noop',
    returns: 'text',
    implementation: () => 'ok',
});

const pgMemAdapter = mem.adapters.createPg();
const memPool = new pgMemAdapter.Pool();

jest.unstable_mockModule('../db/connection.js', () => ({
    query: (text, params) => memPool.query(text, params),
    initializeDatabase: async () => {},
    transaction: async (cb) => cb(memPool),
    default: memPool,
}));

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jest_test_secret_key_minimum_32_chars';

const { generateToken } = await import('../server/auth.js');
const { default: invitesRouter } = await import('../routes/invites.js');

describe('Magic AI Invites, Quota Guardrails, Sharp OG Poster & Open-Link Self-RSVP', () => {
    let app;
    let freeUserId;
    let freeToken;
    let eventId;

    beforeAll(async () => {
        await memPool.query(`
            CREATE TABLE users (
                id UUID PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                email VARCHAR(255),
                phone VARCHAR(20),
                password TEXT NOT NULL,
                is_admin BOOLEAN DEFAULT false,
                subscription_tier VARCHAR(20) DEFAULT 'free',
                subscription_status VARCHAR(20) DEFAULT 'active'
            );
            CREATE TABLE events (
                id UUID PRIMARY KEY,
                user_id UUID NOT NULL,
                title VARCHAR(255) NOT NULL,
                date TIMESTAMP,
                location VARCHAR(500),
                description TEXT,
                data JSONB DEFAULT '{}'::jsonb,
                cover_image_url TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE guests (
                id UUID PRIMARY KEY,
                event_id UUID NOT NULL,
                name VARCHAR(255) NOT NULL,
                email VARCHAR(255),
                phone VARCHAR(50),
                rsvp BOOLEAN,
                rsvp_status VARCHAR(20),
                attended BOOLEAN DEFAULT false,
                expected_party_size INTEGER DEFAULT 1,
                dietary_restrictions VARCHAR(255),
                guest_note VARCHAR(280),
                song_request VARCHAR(180),
                bringing_item VARCHAR(180),
                added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                rsvp_updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE shared_invite_backdrops (
                id UUID PRIMARY KEY,
                theme_key VARCHAR(120) NOT NULL,
                label VARCHAR(120) NOT NULL,
                event_category VARCHAR(60) DEFAULT 'general',
                image_data TEXT NOT NULL,
                palette JSONB DEFAULT '{}'::jsonb,
                usage_count INTEGER DEFAULT 1,
                created_by UUID,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE event_party_photos (
                id UUID PRIMARY KEY,
                event_id UUID NOT NULL,
                guest_id UUID,
                uploader_name VARCHAR(120) NOT NULL,
                uploader_role VARCHAR(20) DEFAULT 'guest',
                image_url TEXT NOT NULL,
                cloudinary_public_id VARCHAR(255),
                caption VARCHAR(200),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        freeUserId = uuidv4();
        eventId = uuidv4();
        await memPool.query(
            `INSERT INTO users (id, name, email, password, subscription_tier, subscription_status)
             VALUES ($1, $2, $3, $4, 'free', 'active')`,
            [freeUserId, 'Rakesh Host', 'host@example.com', 'hashed_pw']
        );
        await memPool.query(
            `INSERT INTO events (id, user_id, title, date, location, description, data)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
                eventId,
                freeUserId,
                'Diwali Rooftop Celebration',
                '2027-11-01T19:00:00.000Z',
                'Skyline Terrace, Melbourne',
                'Festive lights, cocktails & music',
                JSON.stringify({ time: '7:00 PM' }),
            ]
        );

        freeToken = generateToken({
            id: freeUserId,
            email: 'host@example.com',
            subscription_tier: 'free',
            subscription_status: 'active',
        });

        app = express();
        app.use(express.json({ limit: '10mb' }));
        app.use('/api', invitesRouter);
    });

    it('allows FREE-tier hosts to generate AI Smart Invite Design (no paywall block) and auto-saves cover_image_url', async () => {
        const res = await request(app)
            .post(`/api/events/${eventId}/ai-invite-design`)
            .set('Authorization', `Bearer ${freeToken}`)
            .send({ tone: 'Fun', theme: 'Diwali festive gold & marigolds' });

        expect(res.status).toBe(200);
        expect(res.body.inviteDesign).toBeDefined();
        expect(res.body.inviteDesign.themeId).toBe('royal-marigold');
        expect(res.body.cover_image_url).toContain(`/api/public/events/${eventId}/og-card.png`);
        expect(res.body.aiArtCredits).toEqual({
            tier: 'free',
            used: 0,
            limit: 2,
            remaining: 2,
        });
    });

    it('enforces 2 free custom AI artworks per event on Free tier, while allowing unlimited $0 community cache reuse', async () => {
        // 1st generation -> allowed
        const gen1 = await request(app)
            .post(`/api/events/${eventId}/ai-invite-backdrop`)
            .set('Authorization', `Bearer ${freeToken}`)
            .send({ tone: 'Fun', theme: 'Diwali golden lanterns' });
        expect(gen1.status).toBe(200);
        expect(gen1.body.backdropUrl).toMatch(/^data:image\/webp;base64,/);
        expect(gen1.body.aiArtCredits.remaining).toBe(1);

        // 2nd generation -> allowed
        const gen2 = await request(app)
            .post(`/api/events/${eventId}/ai-invite-backdrop`)
            .set('Authorization', `Bearer ${freeToken}`)
            .send({ tone: 'Formal', theme: 'Royal palace arch' });
        expect(gen2.status).toBe(200);
        expect(gen2.body.aiArtCredits.remaining).toBe(0);

        // 3rd generation -> blocked with INVITE_ART_LIMIT_REACHED
        const gen3 = await request(app)
            .post(`/api/events/${eventId}/ai-invite-backdrop`)
            .set('Authorization', `Bearer ${freeToken}`)
            .send({ tone: 'Fun', theme: 'Third try' });
        expect(gen3.status).toBe(403);
        expect(gen3.body.code).toBe('INVITE_ART_LIMIT_REACHED');

        // Picking from Trending Community Backdrops -> allowed at 0 credits!
        const themesRes = await request(app)
            .get('/api/invites/themes')
            .set('Authorization', `Bearer ${freeToken}`);
        expect(themesRes.status).toBe(200);
        expect(themesRes.body.sharedBackdrops.length).toBeGreaterThanOrEqual(2);

        const cachedId = themesRes.body.sharedBackdrops[0].id;
        const reuseRes = await request(app)
            .post(`/api/events/${eventId}/ai-invite-backdrop`)
            .set('Authorization', `Bearer ${freeToken}`)
            .send({ cachedBackdropId: cachedId });
        expect(reuseRes.status).toBe(200);
        expect(reuseRes.body.provider).toBe('community-cache');
    });

    it('renders valid 1200x630 OpenGraph PNG and 900x1200 Poster PNG via sharp with cross-origin headers', async () => {
        const ogRes = await request(app).get(`/api/public/events/${eventId}/og-card.png`);
        expect(ogRes.status).toBe(200);
        expect(ogRes.headers['content-type']).toBe('image/png');
        expect(ogRes.headers['cross-origin-resource-policy']).toBe('cross-origin');
        const ogMeta = await sharp(ogRes.body).metadata();
        expect(ogMeta.width).toBe(1200);
        expect(ogMeta.height).toBe(630);

        const posterRes = await request(app).get(`/api/public/events/${eventId}/poster.png?download=1`);
        expect(posterRes.status).toBe(200);
        expect(posterRes.headers['content-disposition']).toContain('attachment;');
        const posterMeta = await sharp(posterRes.body).metadata();
        expect(posterMeta.width).toBe(900);
        expect(posterMeta.height).toBe(1200);
    });

    it('supports frictionless Open-Link Self-RSVP (WhatsApp group flow), deduplicates by phone, and protects guest PII in socialProof', async () => {
        // 1. Open-link guest RSVPs without pre-existing guestId
        const rsvp1 = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({
                name: 'Priya Sharma',
                phone: '+61 412 345 678',
                email: 'priya@example.com',
                response: 'going',
                partySize: 3,
                dietaryRestrictions: 'Vegetarian',
                songRequest: 'Kala Chashma',
                note: 'Bringing homemade mithai!',
            });

        expect(rsvp1.status).toBe(200);
        expect(rsvp1.body.success).toBe(true);
        expect(rsvp1.body.guest.id).toBeDefined();
        expect(rsvp1.body.guest.email).toBeUndefined();
        expect(rsvp1.body.guest.phone).toBeUndefined();
        expect(rsvp1.body.guestToken).toMatch(/^[0-9a-f]{64}$/);
        expect(rsvp1.body.guest.expected_party_size).toBe(3);
        const createdGuestId = rsvp1.body.guest.id;
        const priyaGuestToken = rsvp1.body.guestToken;

        // 2. Re-submitting with formatted local phone deduplicates instead of creating a second row
        const rsvpDup = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({
                name: 'Priya Sharma',
                phone: '0412345678',
                response: 'going',
                partySize: 4,
            });
        expect(rsvpDup.status).toBe(200);
        expect(rsvpDup.body.guest.id).toBe(createdGuestId);
        expect(rsvpDup.body.guest.expected_party_size).toBe(4);

        // 3. Patching extras WITHOUT a valid signed guestToken is blocked with 403
        const unauthPatch = await request(app)
            .patch(`/api/public/events/${eventId}/guests/${createdGuestId}/extras`)
            .send({ bringingItem: 'Hijacked item' });
        expect(unauthPatch.status).toBe(403);

        // Patching extras WITH valid signed guestToken works in 1 tap
        const patchRes = await request(app)
            .patch(`/api/public/events/${eventId}/guests/${createdGuestId}/extras`)
            .set('x-guest-token', priyaGuestToken)
            .send({ bringingItem: 'box of Kaju Katli' });
        expect(patchRes.status).toBe(200);
        expect(patchRes.body.guest.bringing_item).toBe('box of Kaju Katli');
        expect(patchRes.body.guest.email).toBeUndefined();
        expect(patchRes.body.guest.phone).toBeUndefined();

        // 4. Public event fetch returns live socialProof WITHOUT leaking guest UUIDs, phone, or email
        const pubRes = await request(app).get(`/api/public/events/${eventId}`);
        expect(pubRes.status).toBe(200);
        expect(pubRes.body.socialProof.goingCount).toBe(4);
        expect(pubRes.body.socialProof.attendees).toHaveLength(1);

        const attendee = pubRes.body.socialProof.attendees[0];
        expect(attendee.displayName).toBe('Priya S.');
        expect(attendee.id).not.toBe(createdGuestId);
        expect(attendee.id).toHaveLength(14);
        expect(attendee.phone).toBeUndefined();
        expect(attendee.email).toBeUndefined();
        expect(pubRes.body.socialProof.playlist).toEqual([
            { song: 'Kala Chashma', by: 'Priya S.' },
        ]);
        expect(pubRes.body.socialProof.potluckList).toEqual([
            { item: 'box of Kaju Katli', by: 'Priya S.' },
        ]);
    });

    it('allows co-organizers to save invite designs, blocks non-host guests with 403, and self-heals missing cover_image_url column', async () => {
        const coOrgId = uuidv4();
        const outsiderId = uuidv4();
        await memPool.query(
            `INSERT INTO users (id, name, email, password) VALUES ($1, 'Co Org', 'coorg@example.com', 'pw'), ($2, 'Guest User', 'guest@example.com', 'pw')`,
            [coOrgId, outsiderId]
        );

        // Attach co-organizer to event data JSONB
        const curEv = await memPool.query('SELECT data FROM events WHERE id = $1', [eventId]);
        const evData = curEv.rows[0].data || {};
        evData.organizers = [{ id: coOrgId, email: 'coorg@example.com' }];
        await memPool.query('UPDATE events SET data = $1 WHERE id = $2', [JSON.stringify(evData), eventId]);

        const coOrgToken = generateToken({ id: coOrgId, email: 'coorg@example.com' });
        const outsiderToken = generateToken({ id: outsiderId, email: 'guest@example.com' });

        // Outsider / guest gets clear 403
        const guestTry = await request(app)
            .put(`/api/events/${eventId}/invite-design`)
            .set('Authorization', `Bearer ${outsiderToken}`)
            .send({ inviteDesign: { themeId: 'tropical-fiesta', headline: 'Guest Edit' } });
        expect(guestTry.status).toBe(403);

        // Simulate production schema missing cover_image_url before migration
        await memPool.query('ALTER TABLE events DROP COLUMN cover_image_url');

        // Co-organizer saves invite design -> self-heals without 500
        const coOrgSave = await request(app)
            .put(`/api/events/${eventId}/invite-design`)
            .set('Authorization', `Bearer ${coOrgToken}`)
            .send({ inviteDesign: { themeId: 'tropical-fiesta', headline: 'Co-Org Fiesta' } });
        expect(coOrgSave.status).toBe(200);
        expect(coOrgSave.body.inviteDesign.headline).toBe('Co-Org Fiesta');
    });

    it('supports zero-login Shared Party Photo Drop for confirmed guests, blocks un-RSVPd strangers, and lets host moderate', async () => {
        const realPhotoBuf = await sharp({
            create: {
                width: 8,
                height: 8,
                channels: 3,
                background: { r: 245, g: 158, b: 11 },
            },
        })
            .jpeg({ quality: 90 })
            .withExif({
                IFD0: { Make: 'TestPhone', ImageDescription: 'Home GPS Leak Test' },
            })
            .toBuffer();
        const realPhotoDataUrl = `data:image/jpeg;base64,${realPhotoBuf.toString('base64')}`;

        // 1. Un-RSVP'd anonymous visitor without guestId is blocked with 403
        const anonUpload = await request(app)
            .post(`/api/public/events/${eventId}/photos`)
            .send({ image: realPhotoDataUrl, caption: 'Crasher photo' });
        expect(anonUpload.status).toBe(403);
        expect(anonUpload.body.code).toBe('RSVP_REQUIRED_FOR_PHOTOS');

        // 2. RSVP'd guest uploads photo with zero account login using their guestId + signed guestToken
        const guestRsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Aarav Patel', response: 'going', partySize: 2 });
        const aaravId = guestRsvp.body.guest.id;
        const aaravToken = guestRsvp.body.guestToken;

        // Forged/missing guestToken with known guestId is rejected with 403
        const forgedUpload = await request(app)
            .post(`/api/public/events/${eventId}/photos`)
            .send({
                guestId: aaravId,
                guestToken: '0'.repeat(64),
                image: realPhotoDataUrl,
                caption: 'Impersonated upload',
            });
        expect(forgedUpload.status).toBe(403);
        expect(forgedUpload.body.code).toBe('INVALID_GUEST_TOKEN');

        // Non-image polyglot disguised with data:image/png;base64 prefix is rejected with 400 by sharp
        const fakePolyglot = `data:image/png;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
        const polyglotRes = await request(app)
            .post(`/api/public/events/${eventId}/photos`)
            .send({
                guestId: aaravId,
                guestToken: aaravToken,
                image: fakePolyglot,
                caption: 'XSS attempt',
            });
        expect(polyglotRes.status).toBe(400);

        const guestPhoto = await request(app)
            .post(`/api/public/events/${eventId}/photos`)
            .send({
                guestId: aaravId,
                guestToken: aaravToken,
                image: realPhotoDataUrl,
                caption: 'Cake cutting!',
            });
        expect(guestPhoto.status).toBe(201);
        expect(guestPhoto.body.photo.uploader_name).toBe('Aarav P.');
        expect(guestPhoto.body.photo.uploader_role).toBe('guest');
        expect(guestPhoto.body.photo.guest_id).toBeUndefined();
        expect(guestPhoto.body.photo.can_delete).toBe(true);

        // Verify EXIF metadata was stripped and re-encoded to clean WebP
        const storedB64 = guestPhoto.body.photo.image_url.split(',')[1];
        const storedMeta = await sharp(Buffer.from(storedB64, 'base64')).metadata();
        expect(storedMeta.format).toBe('webp');
        expect(storedMeta.exif).toBeUndefined();
        const photoId = guestPhoto.body.photo.id;

        // Public photo feed NEVER exposes uploader guest_id or can_delete=true to anonymous callers
        const publicFeed = await request(app).get(`/api/public/events/${eventId}/photos`);
        expect(publicFeed.status).toBe(200);
        expect(publicFeed.body.photos[0].guest_id).toBeUndefined();
        expect(publicFeed.body.photos[0].can_delete).toBe(false);

        // 3. Another guest CANNOT delete Aarav's photo (nor can someone passing Aarav's guestId without Aarav's token)
        const otherGuest = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Meera Nair', response: 'going', partySize: 1 });
        const badDelete = await request(app)
            .delete(`/api/public/events/${eventId}/photos/${photoId}?guestId=${otherGuest.body.guest.id}`)
            .set('x-guest-token', otherGuest.body.guestToken);
        expect(badDelete.status).toBe(403);

        const spoofedIdDelete = await request(app).delete(
            `/api/public/events/${eventId}/photos/${photoId}?guestId=${aaravId}`
        );
        expect(spoofedIdDelete.status).toBe(403);

        // 4. Host CAN moderate and delete any photo via JWT
        const hostDelete = await request(app)
            .delete(`/api/public/events/${eventId}/photos/${photoId}`)
            .set('Authorization', `Bearer ${freeToken}`);
        expect(hostDelete.status).toBe(200);

        const listAfter = await request(app).get(`/api/public/events/${eventId}/photos`);
        expect(listAfter.status).toBe(200);
        expect(listAfter.body.photos).toHaveLength(0);
    });

    it('enforces strict public allowlist (zero host/vendor/organizer leaks), blocks RSVP IDOR hijacking, and hides photos when enablePhotoWall is off', async () => {
        // Seed private host planning fields & co-organizer PII into event.data
        const curEv = await memPool.query('SELECT data FROM events WHERE id = $1', [eventId]);
        const evData = curEv.rows[0].data || {};
        evData.vendors = [{ name: 'Secret Caterer', quote: 4500, phone: '+61499999999' }];
        evData.tasks = [{ title: 'Buy surprise gift' }];
        evData.organizers = [{ email: 'secret-coorg@example.com', phone: '+61488888888' }];
        await memPool.query('UPDATE events SET data = $1 WHERE id = $2', [JSON.stringify(evData), eventId]);

        // Create an invited guest with private email & phone
        const invitedGuestId = uuidv4();
        await memPool.query(
            `INSERT INTO guests (id, event_id, name, email, phone, rsvp, rsvp_status)
             VALUES ($1, $2, 'confidential Guest', 'private.vip@example.com', '+61477777777', true, 'going')`,
            [invitedGuestId, eventId]
        );

        // 1. Anonymous public event fetch must NEVER expose user_id, data, vendors, tasks, or organizers
        const anonEvent = await request(app).get(`/api/public/events/${eventId}`);
        expect(anonEvent.status).toBe(200);
        expect(anonEvent.body.user_id).toBeUndefined();
        expect(anonEvent.body.data).toBeUndefined();
        expect(anonEvent.body.vendors).toBeUndefined();
        expect(anonEvent.body.tasks).toBeUndefined();
        expect(anonEvent.body.organizers).toBeUndefined();
        expect(anonEvent.body.aiArtUsed).toBeUndefined();

        // 2. Even on personal invite link ?guest=<uuid>, guest email & phone are stripped, while guestToken is issued
        const personalEvent = await request(app).get(
            `/api/public/events/${eventId}?guest=${invitedGuestId}`
        );
        expect(personalEvent.status).toBe(200);
        expect(personalEvent.body.currentUserGuest.id).toBe(invitedGuestId);
        expect(personalEvent.body.currentUserGuest.email).toBeUndefined();
        expect(personalEvent.body.currentUserGuest.phone).toBeUndefined();
        expect(personalEvent.body.guestToken).toMatch(/^[0-9a-f]{64}$/);

        // 3. Attempting to hijack invitedGuestId via POST /rsvp WITHOUT guestToken is rejected with 403
        const hijackRsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({
                guestId: invitedGuestId,
                name: 'Attacker',
                response: 'declined',
            });
        expect(hijackRsvp.status).toBe(403);

        // Legitimate personal-link 1-tap RSVP WITH guestToken succeeds
        const legitRsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({
                guestId: invitedGuestId,
                guestToken: personalEvent.body.guestToken,
                response: 'going',
                partySize: 2,
            });
        expect(legitRsvp.status).toBe(200);
        expect(legitRsvp.body.guest.expected_party_size).toBe(2);

        // 4. Upload a host photo, then disable enablePhotoWall -> public photo feed hides photos, host JWT still sees them
        const tinyBuf = await sharp({
            create: { width: 4, height: 4, channels: 3, background: { r: 16, g: 185, b: 129 } },
        })
            .webp()
            .toBuffer();
        const hostUpload = await request(app)
            .post(`/api/public/events/${eventId}/photos`)
            .set('Authorization', `Bearer ${freeToken}`)
            .send({ image: `data:image/webp;base64,${tinyBuf.toString('base64')}`, caption: 'Host shot' });
        expect(hostUpload.status).toBe(201);

        await request(app)
            .put(`/api/events/${eventId}/invite-design`)
            .set('Authorization', `Bearer ${freeToken}`)
            .send({ inviteDesign: { guestPerks: { enablePhotoWall: false } } });

        const publicPhotosWhenDisabled = await request(app).get(`/api/public/events/${eventId}/photos`);
        expect(publicPhotosWhenDisabled.status).toBe(200);
        expect(publicPhotosWhenDisabled.body.photos).toEqual([]);

        const publicEventWhenDisabled = await request(app).get(`/api/public/events/${eventId}`);
        expect(publicEventWhenDisabled.body.partyPhotos).toEqual([]);

        const hostPhotosWhenDisabled = await request(app)
            .get(`/api/public/events/${eventId}/photos`)
            .set('Authorization', `Bearer ${freeToken}`);
        expect(hostPhotosWhenDisabled.status).toBe(200);
        expect(hostPhotosWhenDisabled.body.photos).toHaveLength(1);
    });

    it('persists Adults, Kids with Age Groups, and mixed Veg / Non-Veg food counts across RSVP and extras updates', async () => {
        const familyRsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({
                name: 'Deepak Kulkarni',
                response: 'going',
                adultsCount: 2,
                kidsCount: 2,
                kidsAges: ['0-4', '10-13'],
                foodPreference: 'mixed',
                vegCount: 1,
                nonVegCount: 3,
                dietaryRestrictions: '1 Veg, 3 Non-Veg • Nut Allergy',
            });

        expect(familyRsvp.status).toBe(200);
        expect(familyRsvp.body.guest.expected_party_size).toBe(4);
        expect(familyRsvp.body.guest.adults_count).toBe(2);
        expect(familyRsvp.body.guest.kids_count).toBe(2);
        expect(familyRsvp.body.guest.kids_ages).toEqual(['0-4', '10-13']);
        expect(familyRsvp.body.guest.veg_count).toBe(1);
        expect(familyRsvp.body.guest.non_veg_count).toBe(3);

        // Returning guest updates kids count & switches to All Non-Veg via PATCH /extras
        const gId = familyRsvp.body.guest.id;
        const gTok = familyRsvp.body.guestToken;
        const patchRes = await request(app)
            .patch(`/api/public/events/${eventId}/guests/${gId}/extras`)
            .set('x-guest-token', gTok)
            .send({
                adultsCount: 2,
                kidsCount: 1,
                kidsAges: ['5-9'],
                foodPreference: 'non_veg',
                vegCount: 0,
                nonVegCount: 3,
            });
        expect(patchRes.status).toBe(200);
        expect(patchRes.body.guest.expected_party_size).toBe(3);
        expect(patchRes.body.guest.adults_count).toBe(2);
        expect(patchRes.body.guest.kids_count).toBe(1);
        expect(patchRes.body.guest.kids_ages).toEqual(['5-9']);
        expect(patchRes.body.guest.veg_count).toBe(0);
        expect(patchRes.body.guest.non_veg_count).toBe(3);
    });
});
