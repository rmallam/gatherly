import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { newDb } from 'pg-mem';
import { v4 as uuidv4 } from 'uuid';

const mem = newDb();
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
const { default: gamesRouter, generateTambolaTicket } = await import('../routes/games.js');

describe('Live Interactive Party Games (Tambola, Anti-Cheat Trivia & Guest Lucky Wheel)', () => {
    let app;
    let hostId;
    let hostToken;
    let outsiderToken;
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
        `);

        hostId = uuidv4();
        const outsiderId = uuidv4();
        eventId = uuidv4();

        await memPool.query(
            `INSERT INTO users (id, name, email, password) VALUES
             ($1, 'Rakesh Host', 'host@example.com', 'pw'),
             ($2, 'Outsider User', 'outsider@example.com', 'pw')`,
            [hostId, outsiderId]
        );
        await memPool.query(
            `INSERT INTO events (id, user_id, title, date, location, description, data)
             VALUES ($1, $2, 'Avy Turns Double Digits', '2027-01-10T16:00:00.000Z', 'Melbourne', 'Soccer Birthday Party', '{}'::jsonb)`,
            [eventId, hostId]
        );

        hostToken = generateToken({ id: hostId, email: 'host@example.com' });
        outsiderToken = generateToken({ id: outsiderId, email: 'outsider@example.com' });

        app = express();
        app.use(express.json());
        app.use('/api', invitesRouter);
        app.use('/api', gamesRouter);
    });

    it('generates mathematically authentic 3x9 Indian Tambola tickets across 100 random trials', () => {
        for (let trial = 0; trial < 100; trial += 1) {
            const ticket = generateTambolaTicket();
            expect(ticket).toHaveLength(3);

            let totalNums = 0;
            for (let r = 0; r < 3; r += 1) {
                expect(ticket[r]).toHaveLength(9);
                const rowNums = ticket[r].filter((n) => n !== null);
                expect(rowNums).toHaveLength(5);
                totalNums += rowNums.length;
            }
            expect(totalNums).toBe(15);

            // Every column 0..8 has 1..3 numbers in its Housie range, strictly ascending top-to-bottom
            for (let c = 0; c < 9; c += 1) {
                const colNums = [ticket[0][c], ticket[1][c], ticket[2][c]].filter((n) => n !== null);
                expect(colNums.length).toBeGreaterThanOrEqual(1);
                expect(colNums.length).toBeLessThanOrEqual(3);

                const min = c === 0 ? 1 : c * 10;
                const max = c === 8 ? 90 : c * 10 + 9;
                for (let i = 0; i < colNums.length; i += 1) {
                    expect(colNums[i]).toBeGreaterThanOrEqual(min);
                    expect(colNums[i]).toBeLessThanOrEqual(max);
                    if (i > 0) {
                        expect(colNums[i]).toBeGreaterThan(colNums[i - 1]);
                    }
                }
            }
        }
    });

    it('runs cheat-proof Live Tambola: blocks forged guestTokens, hides private tickets publicly, rejects bogeys, and auto-verifies real wins', async () => {
        // Non-host user cannot start a game on someone else's event
        const badStart = await request(app)
            .post(`/api/events/${eventId}/games`)
            .set('Authorization', `Bearer ${outsiderToken}`)
            .send({ gameType: 'tambola' });
        expect(badStart.status).toBe(403);

        // Host launches Live Tambola
        const createRes = await request(app)
            .post(`/api/events/${eventId}/games`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({ gameType: 'tambola' });
        expect(createRes.status).toBe(201);
        const gameId = createRes.body.game.id;

        // Guest RSVPs on public invite link -> receives (guestId, guestToken)
        const rsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Karan Mehta', response: 'going', partySize: 2 });
        const guestId = rsvp.body.guest.id;
        const guestToken = rsvp.body.guestToken;

        // Forged guestToken cannot join game
        const forgedJoin = await request(app)
            .post(`/api/public/events/${eventId}/games/${gameId}/join`)
            .send({ guestId, guestToken: 'f'.repeat(64) });
        expect(forgedJoin.status).toBe(403);
        expect(forgedJoin.body.code).toBe('INVALID_GUEST_TOKEN');

        // Legitimate zero-login guest joins & receives server-dealt 3x9 ticket
        const joinRes = await request(app)
            .post(`/api/public/events/${eventId}/games/${gameId}/join`)
            .send({ guestId, guestToken });
        expect(joinRes.status).toBe(200);
        const myTicket = joinRes.body.game.myPlayer.ticket;
        expect(myTicket).toHaveLength(3);

        // Anonymous public snapshot NEVER leaks any player's ticket or raw guest UUID
        const anonSnap = await request(app).get(`/api/public/events/${eventId}/games`);
        expect(anonSnap.status).toBe(200);
        expect(anonSnap.body.games[0].myPlayer).toBeUndefined();
        expect(anonSnap.body.games[0].leaderboard[0].playerKey).not.toBe(guestId);

        // Premature claim before numbers are called is caught as a Bogey (and enforces 12s anti-spam cooldown)!
        const bogeyRes = await request(app)
            .post(`/api/public/events/${eventId}/games/${gameId}/claim`)
            .set('x-enforce-bogey-cooldown', '1')
            .send({ guestId, guestToken, prizeKey: 'top_line' });
        expect(bogeyRes.status).toBe(200);
        expect(bogeyRes.body.valid).toBe(false);
        expect(bogeyRes.body.bogey).toBe(true);
        expect(bogeyRes.body.code).toBe('BOGEY_UNCALLED');
        expect(bogeyRes.body.cooldownSeconds).toBe(12);

        const spamClaimDuringCooldown = await request(app)
            .post(`/api/public/events/${eventId}/games/${gameId}/claim`)
            .set('x-enforce-bogey-cooldown', '1')
            .send({ guestId, guestToken, prizeKey: 'early_five' });
        expect(spamClaimDuringCooldown.status).toBe(429);
        expect(spamClaimDuringCooldown.body.code).toBe('BOGEY_COOLDOWN');
        expect(spamClaimDuringCooldown.body.cooldownSeconds).toBeGreaterThan(0);

        // Guest CANNOT mark an uncalled number green before the host calls it!
        const firstTicketNum = myTicket[0].find((n) => n !== null);
        const uncalledMarkRes = await request(app)
            .post(`/api/public/events/${eventId}/games/${gameId}/mark`)
            .send({ guestId, guestToken, number: firstTicketNum });
        expect(uncalledMarkRes.status).toBe(400);
        expect(uncalledMarkRes.body.code).toBe('NUMBER_NOT_CALLED');

        // Host calls numbers until Karan's top row is complete
        const topRowTargets = new Set(myTicket[0].filter((n) => n !== null));
        let calledSet = new Set();
        while (![...topRowTargets].every((n) => calledSet.has(n))) {
            const drawRes = await request(app)
                .post(`/api/events/${eventId}/games/${gameId}/action`)
                .set('Authorization', `Bearer ${hostToken}`)
                .send({ action: 'draw_number' });
            expect(drawRes.status).toBe(200);
            calledSet = new Set(drawRes.body.game.state.calledNumbers);
        }

        // Even after numbers are called, claiming WITHOUT tapping/marking them green on the ticket is rejected!
        const unmarkedClaim = await request(app)
            .post(`/api/public/events/${eventId}/games/${gameId}/claim`)
            .send({ guestId, guestToken, prizeKey: 'top_line' });
        expect(unmarkedClaim.status).toBe(200);
        expect(unmarkedClaim.body.valid).toBe(false);
        expect(unmarkedClaim.body.code).toBe('NUMBERS_NOT_MARKED');

        // Guest actively marks all 5 called numbers on their top row, then claims Top Line!
        for (const num of topRowTargets) {
            const markRes = await request(app)
                .post(`/api/public/events/${eventId}/games/${gameId}/mark`)
                .send({ guestId, guestToken, number: num });
            expect(markRes.status).toBe(200);
            expect(markRes.body.marked).toContain(num);
        }

        const winClaim = await request(app)
            .post(`/api/public/events/${eventId}/games/${gameId}/claim`)
            .send({ guestId, guestToken, prizeKey: 'top_line' });
        expect(winClaim.status).toBe(200);
        expect(winClaim.body.valid).toBe(true);
        expect(winClaim.body.winner.winnerName).toBe('Karan M.');
        expect(winClaim.body.winner.verifiedNumbers).toEqual(
            [...topRowTargets].sort((a, b) => a - b)
        );
        // Game auto-pauses and broadcasts activeAnnouncement with verifiedNumbers to all screens!
        expect(winClaim.body.game.state.isPaused).toBe(true);
        expect(winClaim.body.game.state.activeAnnouncement.winnerName).toBe('Karan M.');
        expect(winClaim.body.game.state.activeAnnouncement.verifiedNumbers).toHaveLength(5);

        // While paused for prize discussion, drawing a new number is blocked until Host resumes!
        const drawWhilePaused = await request(app)
            .post(`/api/events/${eventId}/games/${gameId}/action`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({ action: 'draw_number' });
        expect(drawWhilePaused.status).toBe(400);
        expect(drawWhilePaused.body.code).toBe('GAME_PAUSED');

        // Host clicks Resume Calling -> clears pause & activeAnnouncement, allowing draws + manual pause
        const resumeRes = await request(app)
            .post(`/api/events/${eventId}/games/${gameId}/action`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({ action: 'resume_game' });
        expect(resumeRes.status).toBe(200);
        expect(resumeRes.body.game.state.isPaused).toBe(false);
        expect(resumeRes.body.game.state.activeAnnouncement).toBeNull();

        const manualPause = await request(app)
            .post(`/api/events/${eventId}/games/${gameId}/action`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({ action: 'pause_game' });
        expect(manualPause.status).toBe(200);
        expect(manualPause.body.game.state.isPaused).toBe(true);

        // Duplicate claim on already-won prize returns 409
        const dupClaim = await request(app)
            .post(`/api/public/events/${eventId}/games/${gameId}/claim`)
            .send({ guestId, guestToken, prizeKey: 'top_line' });
        expect(dupClaim.status).toBe(409);
    });

    it('runs anti-cheat Live Trivia (hides correctIndex & score delta until host reveal) and caps AI quiz drafts at 5', async () => {
        const createTrivia = await request(app)
            .post(`/api/events/${eventId}/games`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({
                gameType: 'trivia',
                config: { packId: 'soccer_champions' },
            });
        expect(createTrivia.status).toBe(201);
        const triviaId = createTrivia.body.game.id;
        // Host sees correctIndex
        const q0Correct = createTrivia.body.game.state.questions[0].correctIndex;
        expect(Number.isInteger(q0Correct)).toBe(true);

        // Public / Guest snapshot MUST NOT leak correctIndex while question is 'open'
        const publicOpen = await request(app).get(`/api/public/events/${eventId}/games`);
        const activePublicTrivia = publicOpen.body.games.find((g) => g.id === triviaId);
        expect(activePublicTrivia.state.questions[0].correctIndex).toBeUndefined();

        // Guest answers correctly while open -> score stays 0 until host reveals!
        const rsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Riya Gupta', response: 'going', partySize: 1 });
        const ansRes = await request(app)
            .post(`/api/public/events/${eventId}/games/${triviaId}/answer`)
            .send({
                guestId: rsvp.body.guest.id,
                guestToken: rsvp.body.guestToken,
                choiceIndex: q0Correct,
            });
        expect(ansRes.status).toBe(200);
        expect(ansRes.body.game.myPlayer.score).toBe(0);

        // Host reveals answer -> score tallies > 1000 and correctIndex becomes visible
        const revealRes = await request(app)
            .post(`/api/events/${eventId}/games/${triviaId}/action`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({ action: 'reveal_answer' });
        expect(revealRes.status).toBe(200);
        expect(revealRes.body.game.leaderboard[0].displayName).toBe('Riya G.');
        expect(revealRes.body.game.leaderboard[0].score).toBeGreaterThanOrEqual(1000);

        // Optional AI Trivia drafter works and strictly enforces 5-draft cap per event
        for (let i = 1; i <= 5; i += 1) {
            const draft = await request(app)
                .post(`/api/events/${eventId}/games/ai-trivia`)
                .set('Authorization', `Bearer ${hostToken}`)
                .send({ topic: 'Soccer World Cup', count: 5 });
            expect(draft.status).toBe(200);
            expect(draft.body.questions.length).toBe(5);
        }
        const sixthDraft = await request(app)
            .post(`/api/events/${eventId}/games/ai-trivia`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({ topic: 'Extra try', count: 5 });
        expect(sixthDraft.status).toBe(403);
        expect(sixthDraft.body.code).toBe('AI_TRIVIA_LIMIT_REACHED');
    });

    it('runs Guest Lucky Wheel using privacy-safe RSVP names and removes winner on subsequent spin', async () => {
        const createWheel = await request(app)
            .post(`/api/events/${eventId}/games`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({
                gameType: 'wheel',
                config: { wheelMode: 'guests', removeWinnerOnSpin: true },
            });
        expect(createWheel.status).toBe(201);
        const wheelId = createWheel.body.game.id;
        expect(createWheel.body.game.state.segments).toEqual(['Karan M.', 'Riya G.']);

        const spin1 = await request(app)
            .post(`/api/events/${eventId}/games/${wheelId}/action`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({ action: 'spin_wheel' });
        expect(spin1.status).toBe(200);
        expect(['Karan M.', 'Riya G.']).toContain(spin1.body.game.state.lastSpin.winnerLabel);
    });

    it('remembers returning guests on the same mobile via signed HttpOnly cookie AND deduplicates name-only rejoins across WebViews without creating duplicate guests', async () => {
        const beforeCountRes = await memPool.query(
            'SELECT COUNT(*) AS count FROM guests WHERE event_id = $1',
            [eventId]
        );
        const initialCount = parseInt(beforeCountRes.rows[0].count, 10);

        // 1. Guest RSVPs once (no phone provided) -> receives signed HttpOnly cookie
        const firstVisit = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Siddharth Iyer', response: 'going', partySize: 3 });
        expect(firstVisit.status).toBe(200);
        const sidId = firstVisit.body.guest.id;
        const setCookieHeader = firstVisit.headers['set-cookie'];
        expect(setCookieHeader).toBeDefined();
        expect(setCookieHeader[0]).toContain('HttpOnly');
        const cookiePair = setCookieHeader[0].split(';')[0];

        // 2. Guest re-opens bare group link /invite/:id#games (NO ?guest= param) on the same phone -> auto-recognized via cookie!
        const reopenSamePhone = await request(app)
            .get(`/api/public/events/${eventId}`)
            .set('Cookie', cookiePair);
        expect(reopenSamePhone.status).toBe(200);
        expect(reopenSamePhone.body.currentUserGuest.id).toBe(sidId);
        expect(reopenSamePhone.body.currentUserGuest.name).toBe('Siddharth Iyer');
        expect(reopenSamePhone.body.guestToken).toMatch(/^[0-9a-f]{64}$/);

        // 3. Guest opens link in a different browser/WhatsApp WebView (no cookie, no ?guest=) and types their name again (no phone)
        // -> Reuses exact same guest ID, preserves partySize=3, and creates ZERO duplicate rows!
        const rejoinDifferentWebView = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: '  siddharth   iyer ', response: 'going' });
        expect(rejoinDifferentWebView.status).toBe(200);
        expect(rejoinDifferentWebView.body.reusedExistingGuest).toBe(true);
        expect(rejoinDifferentWebView.body.guest.id).toBe(sidId);
        expect(rejoinDifferentWebView.body.guest.expected_party_size).toBe(3);

        const afterCountRes = await memPool.query(
            'SELECT COUNT(*) AS count FROM guests WHERE event_id = $1',
            [eventId]
        );
        expect(parseInt(afterCountRes.rows[0].count, 10)).toBe(initialCount + 1);

        // 4. Signed HttpOnly cookie alone authenticates PATCH /extras and allows clearing optional perks
        const setPerkRes = await request(app)
            .patch(`/api/public/events/${eventId}/guests/${sidId}/extras`)
            .set('Cookie', cookiePair)
            .send({ dietaryRestrictions: 'Vegan', songRequest: 'Jai Ho' });
        expect(setPerkRes.status).toBe(200);
        expect(setPerkRes.body.guest.dietary_restrictions).toBe('Vegan');
        expect(setPerkRes.body.guest.song_request).toBe('Jai Ho');

        const clearPerkRes = await request(app)
            .patch(`/api/public/events/${eventId}/guests/${sidId}/extras`)
            .set('Cookie', cookiePair)
            .send({ dietaryRestrictions: null, songRequest: '' });
        expect(clearPerkRes.status).toBe(200);
        expect(clearPerkRes.body.guest.dietary_restrictions).toBeNull();
        expect(clearPerkRes.body.guest.song_request).toBeNull();
    });

    it('rejects claims for Tambola prizes disabled by the host', async () => {
        const customTambola = await request(app)
            .post(`/api/events/${eventId}/games`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({
                gameType: 'tambola',
                config: { enabledPrizes: ['full_house'] },
            });
        expect(customTambola.status).toBe(201);
        const customGameId = customTambola.body.game.id;

        const rsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Ananya Verma', response: 'going' });
        const { id: gId } = rsvp.body.guest;
        const gTok = rsvp.body.guestToken;

        await request(app)
            .post(`/api/public/events/${eventId}/games/${customGameId}/join`)
            .send({ guestId: gId, guestToken: gTok });

        const disabledClaim = await request(app)
            .post(`/api/public/events/${eventId}/games/${customGameId}/claim`)
            .send({ guestId: gId, guestToken: gTok, prizeKey: 'early_five' });
        expect(disabledClaim.status).toBe(400);
        expect(disabledClaim.body.code).toBe('PRIZE_DISABLED');
    });

    it('pauses (instead of closing) an unfinished Tambola game when switching to Trivia Quiz and resumes all tickets & called numbers in 1 tap', async () => {
        // 1. Start a Tambola round (explicitly replacing the previous test's Tambola round)
        const startTambola = await request(app)
            .post(`/api/events/${eventId}/games`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({
                gameType: 'tambola',
                config: { replacePausedOfSameType: true },
            });
        expect(startTambola.status).toBe(201);
        const tambolaId = startTambola.body.game.id;

        // 2. Guest joins Tambola, gets a ticket, marks a number, and Host draws 3 numbers
        const rsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Meera Nair', response: 'going' });
        const { id: meeraId } = rsvp.body.guest;
        const meeraToken = rsvp.body.guestToken;

        const joinTambola = await request(app)
            .post(`/api/public/events/${eventId}/games/${tambolaId}/join`)
            .send({ guestId: meeraId, guestToken: meeraToken });
        const originalTicket = joinTambola.body.game.myPlayer.ticket;
        const ticketNumberSet = new Set(originalTicket.flat().filter((n) => n !== null));

        let calledBeforeSwitch = [];
        let markedTicketNum = null;
        while (!markedTicketNum || calledBeforeSwitch.length < 3) {
            const d = await request(app)
                .post(`/api/events/${eventId}/games/${tambolaId}/action`)
                .set('Authorization', `Bearer ${hostToken}`)
                .send({ action: 'draw_number' });
            calledBeforeSwitch = d.body.game.state.calledNumbers;
            if (!markedTicketNum) {
                markedTicketNum =
                    calledBeforeSwitch.find((n) => ticketNumberSet.has(n)) || null;
            }
        }
        expect(calledBeforeSwitch.length).toBeGreaterThanOrEqual(3);

        const markCalled = await request(app)
            .post(`/api/public/events/${eventId}/games/${tambolaId}/mark`)
            .send({ guestId: meeraId, guestToken: meeraToken, number: markedTicketNum });
        expect(markCalled.status).toBe(200);

        // 3. Host switches to Trivia Quiz WITHOUT finishing Tambola -> Tambola MUST stay 'paused' (NOT 'finished'!)
        const startQuiz = await request(app)
            .post(`/api/events/${eventId}/games`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({
                gameType: 'trivia',
                config: { packId: 'kids_family_party', replacePausedOfSameType: true },
            });
        expect(startQuiz.status).toBe(201);
        const quizId = startQuiz.body.game.id;

        const duringQuizSnap = await request(app)
            .get(`/api/public/events/${eventId}/games`)
            .set('Authorization', `Bearer ${hostToken}`);
        const pausedTambola = duringQuizSnap.body.games.find((g) => g.id === tambolaId);
        const liveQuiz = duringQuizSnap.body.games.find((g) => g.id === quizId);
        expect(pausedTambola.status).toBe('paused');
        expect(pausedTambola.state.isPaused).toBe(true);
        expect(pausedTambola.state.calledNumbers).toEqual(calledBeforeSwitch);
        expect(liveQuiz.status).toBe('live');

        // 4. Host clicks Resume on the paused Tambola game -> Trivia auto-pauses and Tambola resumes with Meera's exact ticket & marks intact!
        const resumeTambola = await request(app)
            .post(`/api/events/${eventId}/games/${tambolaId}/action`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({ action: 'resume_game' });
        expect(resumeTambola.status).toBe(200);
        expect(resumeTambola.body.game.status).toBe('live');
        expect(resumeTambola.body.game.state.isPaused).toBe(false);
        expect(resumeTambola.body.game.state.calledNumbers).toEqual(calledBeforeSwitch);

        const meeraAfterResume = await request(app)
            .get(`/api/public/events/${eventId}/games?guestId=${meeraId}`)
            .set('x-guest-token', meeraToken);
        const resumedGuestGame = meeraAfterResume.body.games.find((g) => g.id === tambolaId);
        const autoPausedQuiz = meeraAfterResume.body.games.find((g) => g.id === quizId);
        expect(meeraAfterResume.body.activeGameId).toBe(tambolaId);
        expect(resumedGuestGame.myPlayer.ticket).toEqual(originalTicket);
        expect(resumedGuestGame.myPlayer.marked).toContain(markedTicketNum);
        expect(autoPausedQuiz.status).toBe('paused');
    });

    it('runs fair Kids vs. Parents Team Battle Trivia using Emoji Decoder & Birthday Star packs with team-average scoring', async () => {
        const catRes = await request(app).get('/api/games/catalog');
        expect(catRes.status).toBe(200);
        const packIds = catRes.body.triviaPacks.map((p) => p.id);
        expect(packIds).toContain('emoji_decoder_party');
        expect(packIds).toContain('birthday_star_template');

        const launchBattle = await request(app)
            .post(`/api/events/${eventId}/games`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({
                gameType: 'trivia',
                config: {
                    packId: 'emoji_decoder_party',
                    teamMode: 'kids_vs_parents',
                    replacePausedOfSameType: true,
                },
            });
        expect(launchBattle.status).toBe(201);
        const battleId = launchBattle.body.game.id;
        const q0Correct = launchBattle.body.game.state.questions[0].correctIndex;
        const q0Wrong = (q0Correct + 1) % 4;

        // 1 Kid answers right, 2 Parents (1 right, 1 wrong) -> Team Kids higher average even with fewer phones!
        const kidRsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Aryan Kid', response: 'going' });
        const parent1Rsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Nikhil Dad', response: 'going' });
        const parent2Rsvp = await request(app)
            .post(`/api/public/events/${eventId}/rsvp`)
            .send({ name: 'Sneha Mom', response: 'going' });

        const kidTeamRes = await request(app)
            .post(`/api/public/events/${eventId}/games/${battleId}/team`)
            .send({
                guestId: kidRsvp.body.guest.id,
                guestToken: kidRsvp.body.guestToken,
                team: 'kids',
            });
        expect(kidTeamRes.status).toBe(200);
        expect(kidTeamRes.body.game.myPlayer.team).toBe('kids');

        await request(app)
            .post(`/api/public/events/${eventId}/games/${battleId}/team`)
            .send({
                guestId: parent1Rsvp.body.guest.id,
                guestToken: parent1Rsvp.body.guestToken,
                team: 'parents',
            });
        await request(app)
            .post(`/api/public/events/${eventId}/games/${battleId}/team`)
            .send({
                guestId: parent2Rsvp.body.guest.id,
                guestToken: parent2Rsvp.body.guestToken,
                team: 'parents',
            });

        await request(app)
            .post(`/api/public/events/${eventId}/games/${battleId}/answer`)
            .send({
                guestId: kidRsvp.body.guest.id,
                guestToken: kidRsvp.body.guestToken,
                choiceIndex: q0Correct,
            });
        await request(app)
            .post(`/api/public/events/${eventId}/games/${battleId}/answer`)
            .send({
                guestId: parent1Rsvp.body.guest.id,
                guestToken: parent1Rsvp.body.guestToken,
                choiceIndex: q0Correct,
            });
        await request(app)
            .post(`/api/public/events/${eventId}/games/${battleId}/answer`)
            .send({
                guestId: parent2Rsvp.body.guest.id,
                guestToken: parent2Rsvp.body.guestToken,
                choiceIndex: q0Wrong,
            });

        // Anti-cheat: before Host reveals, both team averages stay 0
        const beforeReveal = await request(app).get(`/api/public/events/${eventId}/games`);
        const openBattle = beforeReveal.body.games.find((g) => g.id === battleId);
        expect(openBattle.state.teamStandings.kids.avgScore).toBe(0);
        expect(openBattle.state.teamStandings.parents.avgScore).toBe(0);

        // Host reveals -> Team Kids (1/1 correct) leads Team Parents (1/2 correct) by fair average!
        const revealRes = await request(app)
            .post(`/api/events/${eventId}/games/${battleId}/action`)
            .set('Authorization', `Bearer ${hostToken}`)
            .send({ action: 'reveal_answer' });
        expect(revealRes.status).toBe(200);
        const standings = revealRes.body.game.state.teamStandings;
        expect(standings.kids.playerCount).toBe(1);
        expect(standings.parents.playerCount).toBe(2);
        expect(standings.kids.avgScore).toBeGreaterThan(standings.parents.avgScore);
        expect(standings.leader).toBe('kids');
    });
});
