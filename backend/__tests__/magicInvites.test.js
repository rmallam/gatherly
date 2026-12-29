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
        expect(rsvp1.body.guest.expected_party_size).toBe(3);
        const createdGuestId = rsvp1.body.guest.id;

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

        // 3. Patching extras (potluck / song) works in 1 tap
        const patchRes = await request(app)
            .patch(`/api/public/events/${eventId}/guests/${createdGuestId}/extras`)
            .send({ bringingItem: 'box of Kaju Katli' });
        expect(patchRes.status).toBe(200);
        expect(patchRes.body.guest.bringing_item).toBe('box of Kaju Katli');

        // 4. Public event fetch returns live socialProof WITHOUT leaking phone or email
        const pubRes = await request(app).get(`/api/public/events/${eventId}`);
        expect(pubRes.status).toBe(200);
        expect(pubRes.body.socialProof.goingCount).toBe(4);
        expect(pubRes.body.socialProof.attendees).toHaveLength(1);

        const attendee = pubRes.body.socialProof.attendees[0];
        expect(attendee.displayName).toBe('Priya S.');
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
        const tinyWebp =
            'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

        // 1. Un-RSVP'd anonymous visitor without guestId is blocked with 403
        const anonUpload = await request(app)
            .post(`/api/public/events/${eventId}/photos`)
            .send({ image: tinyWebp, caption: 'Crasher photo' });
        expect(anonUpload.status).toBe(403);
        expect(anonUpload.body.code).toBe('RSVP_REQUIRED_FOR_PHOTOS');

        // 2. RSVP'd guest uploads photo with zero account login using their guestId
        const guestRsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Aarav Patel', response: 'going', partySize: 2 });
        const aaravId = guestRsvp.body.guest.id;

        const guestPhoto = await request(app)
            .post(`/api/public/events/${eventId}/photos`)
            .send({
                guestId: aaravId,
                image: tinyWebp,
                caption: 'Cake cutting!',
            });
        expect(guestPhoto.status).toBe(201);
        expect(guestPhoto.body.photo.uploader_name).toBe('Aarav P.');
        expect(guestPhoto.body.photo.uploader_role).toBe('guest');
        const photoId = guestPhoto.body.photo.id;

        // 3. Another guest CANNOT delete Aarav's photo
        const otherGuest = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Meera Nair', response: 'going', partySize: 1 });
        const badDelete = await request(app).delete(
            `/api/public/events/${eventId}/photos/${photoId}?guestId=${otherGuest.body.guest.id}`
        );
        expect(badDelete.status).toBe(403);

        // 4. Host CAN moderate and delete any photo via JWT
        const hostDelete = await request(app)
            .delete(`/api/public/events/${eventId}/photos/${photoId}`)
            .set('Authorization', `Bearer ${freeToken}`);
        expect(hostDelete.status).toBe(200);

        const listAfter = await request(app).get(`/api/public/events/${eventId}/photos`);
        expect(listAfter.status).toBe(200);
        expect(listAfter.body.photos).toHaveLength(0);
    });
});
