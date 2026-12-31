import crypto from 'crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { v4 as uuidv4 } from 'uuid';
import { query, transaction } from '../db/connection.js';
import { authMiddleware } from '../server/auth.js';
import { generatePartyTriviaQuestions } from '../services/geminiService.js';
import {
    verifyGuestToken,
    publicAttendeeKey,
    resolveOptionalHostUser,
    sanitizeText,
    formatPrivacySafeDisplayName,
    canUserManageEvent,
    readVerifiedGuestIdFromCookie,
} from './invites.js';

const router = express.Router();

const MAX_AI_TRIVIA_DRAFTS_PER_EVENT = 5;
const MAX_SSE_CLIENTS_PER_EVENT = 180;

const gameActionLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 900,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many game actions from this network. Please wait a moment.' },
});

const gameReadLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 1800,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many game refresh requests. Please wait a moment.' },
});

const triviaAiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many AI trivia requests. Please wait a few minutes.' },
});

// ============================================================================
// $0 BUILT-IN TAMBOLA CALLOUTS (1..90), TRIVIA PACKS & PARTY WHEEL DARES
// ============================================================================
export const TAMBOLA_CALLOUTS = {
    1: "Kelly's Eye — Number 1",
    2: 'One Little Duck',
    3: 'Cup of Tea',
    4: 'Knock at the Door',
    5: 'Man Alive — High Five!',
    6: 'Super Sixer!',
    7: 'Lucky Seven',
    8: 'Garden Gate',
    9: 'Doctor’s Orders',
    10: 'Big Double Digits — Number 10!',
    11: 'Legs Eleven',
    12: 'One Dozen',
    13: 'Unlucky for Some, Lucky Today!',
    14: 'Valentine’s Day',
    15: 'Young and Keen',
    16: 'Sweet Sixteen',
    17: 'Dancing Queen',
    18: 'Coming of Age',
    19: 'Goodbye Teens',
    20: 'One Score — Twenty!',
    21: 'Key of the Door',
    22: 'Two Little Ducks — Quack Quack!',
    25: 'Duck and Dive',
    30: 'Dirty Thirty / Triple Ten',
    33: 'All the Threes',
    40: 'Life Begins at Forty',
    44: 'Droopy Drawers — All the Fours',
    45: 'Halfway There!',
    50: 'Half a Century!',
    55: 'Snakes Alive',
    66: 'Clickety Click',
    77: 'Sunset Strip — Double Seven',
    88: 'Two Fat Ladies',
    89: 'Nearly There!',
    90: 'Top of the House — Ninety!',
};

export function getTambolaCallout(num) {
    return TAMBOLA_CALLOUTS[num] || `Number ${num}`;
}

export const TAMBOLA_PRIZE_DEFS = [
    { key: 'early_five', label: '⚡ Early Five', desc: 'First 5 called numbers anywhere on your ticket' },
    { key: 'top_line', label: '⬆️ Top Line', desc: 'All 5 numbers in the top row' },
    { key: 'middle_line', label: '➡️ Middle Line', desc: 'All 5 numbers in the middle row' },
    { key: 'bottom_line', label: '⬇️ Bottom Line', desc: 'All 5 numbers in the bottom row' },
    { key: 'four_corners', label: '📐 Four Corners', desc: 'First & last numbers of top and bottom rows' },
    { key: 'full_house', label: '👑 Full House', desc: 'All 15 numbers on your ticket!' },
];

export const BUILTIN_TRIVIA_PACKS = {
    emoji_decoder_party: {
        id: 'emoji_decoder_party',
        name: '🎬 Emoji Movie, Cartoon & Soccer Decoder',
        questions: [
            {
                question: '🦁 👑 🌅 🐗 — Decode this famous animated movie!',
                options: ['Madagascar', 'The Lion King', 'The Jungle Book', 'Zootopia'],
                correctIndex: 1,
            },
            {
                question: '🕷️ 🧑 🕸️ 🏙️ — Which superhero do these emojis represent?',
                options: ['Batman', 'Iron Man', 'Spider-Man', 'Ant-Man'],
                correctIndex: 2,
            },
            {
                question: '⚽ 🐐 🇦🇷 🏆 — Decode this world-famous soccer legend!',
                options: ['Cristiano Ronaldo', 'Kylian Mbappé', 'Lionel Messi', 'Neymar Jr.'],
                correctIndex: 2,
            },
            {
                question: '⚡ 👓 🪄 🏰 — Guess the magical movie & book series!',
                options: ['Lord of the Rings', 'Harry Potter', 'Percy Jackson', 'Chronicles of Narnia'],
                correctIndex: 1,
            },
            {
                question: '❄️ 👸 ⛄ 🦌 — Decode this hit animated musical!',
                options: ['Moana', 'Tangled', 'Frozen', 'Brave'],
                correctIndex: 2,
            },
            {
                question: '⛏️ 🟩 💥 🧱 — Guess the iconic video game!',
                options: ['Roblox', 'Fortnite', 'Minecraft', 'Super Mario'],
                correctIndex: 2,
            },
            {
                question: '🚂 🏃‍♀️ 🤚 💑 — Decode this legendary Bollywood blockbuster!',
                options: ['3 Idiots', 'DDLJ (Dilwale Dulhania Le Jayenge)', 'Chennai Express', 'Jab We Met'],
                correctIndex: 1,
            },
            {
                question: '🐠 🔍 🌊 🐢 — Decode this Pixar underwater adventure!',
                options: ['Luca', 'The Little Mermaid', 'Shark Tale', 'Finding Nemo'],
                correctIndex: 3,
            },
            {
                question: '🐼 🥋 🥟 🐉 — Guess the animated martial-arts movie!',
                options: ['Kung Fu Panda', 'Mulan', 'Big Hero 6', 'Ninja Turtles'],
                correctIndex: 0,
            },
            {
                question: '🏎️ ⚡ 🏆 🛣️ — "Ka-Chow!" Decode the Pixar movie!',
                options: ['Turbo', 'Cars', 'Toy Story', 'Planes'],
                correctIndex: 1,
            },
        ],
    },
    birthday_star_template: {
        id: 'birthday_star_template',
        name: '🎂 How Well Do You Know the Birthday Star?',
        questions: [
            {
                question: 'What is the Birthday Star’s absolute favorite food or party treat?',
                options: ['Pizza', 'Biryani', 'Burgers & Fries', 'Pasta'],
                correctIndex: 0,
            },
            {
                question: 'Which sport or activity could the Birthday Star play all day long?',
                options: ['Cricket', 'Basketball', 'Soccer', 'Swimming'],
                correctIndex: 2,
            },
            {
                question: 'If the Birthday Star could pick ONE superpower today, what would it be?',
                options: ['Invisibility', 'Super Speed', 'Flying', 'Time Travel'],
                correctIndex: 1,
            },
            {
                question: 'Who is the Birthday Star’s favorite hero, player, or game character?',
                options: ['Spider-Man', 'Iron Man', 'Lionel Messi', 'Mario'],
                correctIndex: 2,
            },
            {
                question: 'What is the Birthday Star’s favorite ice cream or cake flavor?',
                options: ['Chocolate', 'Vanilla', 'Strawberry', 'Cookies & Cream'],
                correctIndex: 0,
            },
            {
                question: 'How old is our Birthday Superstar turning at this celebration?',
                options: ['8 years old', '9 years old', '10 years old!', '11 years old'],
                correctIndex: 2,
            },
        ],
    },
    soccer_champions: {
        id: 'soccer_champions',
        name: '⚽ Soccer & World Cup Mania',
        questions: [
            {
                question: 'How many players from one team are on the pitch during a standard soccer match?',
                options: ['9 players', '10 players', '11 players', '12 players'],
                correctIndex: 2,
            },
            {
                question: 'What is it called when a player scores 3 goals in a single game?',
                options: ['Hat-trick', 'Triple Kick', 'Golden Boot', 'bicycle Kick'],
                correctIndex: 0,
            },
            {
                question: 'Which country won the 2022 FIFA Men’s World Cup in a legendary penalty shootout?',
                options: ['France', 'Brazil', 'Argentina', 'Croatia'],
                correctIndex: 2,
            },
            {
                question: 'Which famous shirt number is worn by playmakers like Pelé, Messi, and Maradona?',
                options: ['Number 1', 'Number 4', 'Number 10', 'Number 99'],
                correctIndex: 2,
            },
            {
                question: 'How long is a regulation professional football match (excluding extra time)?',
                options: ['60 minutes', '80 minutes', '90 minutes', '100 minutes'],
                correctIndex: 2,
            },
            {
                question: 'What color card does a referee show to send a player off the field?',
                options: ['Blue card', 'Green card', 'Orange card', 'Red card'],
                correctIndex: 3,
            },
            {
                question: 'Which country is home to Australia’s national women’s football team, the Matildas?',
                options: ['New Zealand', 'Australia', 'England', 'Canada'],
                correctIndex: 1,
            },
            {
                question: 'Which player on the field is allowed to touch the ball with their hands inside the penalty box?',
                options: ['Striker', 'Captain', 'Goalkeeper', 'Winger'],
                correctIndex: 2,
            },
        ],
    },
    kids_family_party: {
        id: 'kids_family_party',
        name: '🎉 All-Ages Family Party Pop Quiz',
        questions: [
            {
                question: 'Which sea creature actually has THREE hearts and blue blood?',
                options: ['Dolphin', 'Octopus', 'Great White Shark', 'Sea Turtle'],
                correctIndex: 1,
            },
            {
                question: 'In the movie The Lion King, what does "Hakuna Matata" mean?',
                options: ['Run very fast', 'No worries', 'King of the jungle', 'Time for dinner'],
                correctIndex: 1,
            },
            {
                question: 'Which planet in our solar system is the biggest?',
                options: ['Earth', 'Mars', 'Saturn', 'Jupiter'],
                correctIndex: 3,
            },
            {
                question: 'What is the fastest land animal in the world?',
                options: ['Lion', 'Cheetah', 'Kangaroo', 'Greyhound'],
                correctIndex: 1,
            },
            {
                question: 'How many colors are in a classic rainbow?',
                options: ['5 colors', '6 colors', '7 colors', '9 colors'],
                correctIndex: 2,
            },
            {
                question: 'Which food never spoils — archaeologists even found edible jars of it in ancient pyramids?',
                options: ['Cheese', 'Honey', 'Chocolate', 'Bread'],
                correctIndex: 1,
            },
            {
                question: 'In Minecraft, which green creature sneaks up and explodes if you get too close?',
                options: ['Enderman', 'Creeper', 'Villager', 'Zombie'],
                correctIndex: 1,
            },
            {
                question: 'Which continent is the only one that is ALSO a single country?',
                options: ['Europe', 'South America', 'Australia', 'Africa'],
                correctIndex: 2,
            },
        ],
    },
    bollywood_festive: {
        id: 'bollywood_festive',
        name: '🎬 Bollywood, Music & Desi Classics',
        questions: [
            {
                question: 'Which iconic film features the train scene with Raj pulling Simran aboard?',
                options: ['Sholay', 'DDLJ', '3 Idiots', 'Kabhi Khushi Kabhie Gham'],
                correctIndex: 1,
            },
            {
                question: 'In 3 Idiots, what reassuring phrase does Rancho tell everyone to say?',
                options: ['Chak De!', 'All Izz Well', 'Picture Abhi Baaki Hai', 'Jai Ho'],
                correctIndex: 1,
            },
            {
                question: 'Which song from RRR won the Academy Award (Oscar) for Best Original Song?',
                options: ['Kala Chashma', 'Naatu Naatu', 'Chaiyya Chaiyya', 'Gallan Goodiyaan'],
                correctIndex: 1,
            },
            {
                question: 'How many numbers are printed on an authentic Indian Tambola / Housie ticket?',
                options: ['10', '15', '18', '25'],
                correctIndex: 1,
            },
            {
                question: 'Which sweet is round, golden, soaked in sugar syrup, and a staple at every Desi party?',
                options: ['Gulab Jamun', 'Samosa', 'Dhokla', 'Paneer Tikka'],
                correctIndex: 0,
            },
            {
                question: 'Who composed the Oscar-winning soundtrack for Slumdog Millionaire?',
                options: ['Pritam', 'A. R. Rahman', 'Shankar-Ehsaan-Loy', 'Amit Trivedi'],
                correctIndex: 1,
            },
        ],
    },
    aussie_world_trivia: {
        id: 'aussie_world_trivia',
        name: '🌏 Aussie & World Fun Facts',
        questions: [
            {
                question: 'Which Australian city hosted the famous 2000 Summer Olympic Games?',
                options: ['Melbourne', 'Brisbane', 'Sydney', 'Perth'],
                correctIndex: 2,
            },
            {
                question: 'Which adorable smiling marsupial is native to Rottnest Island in Western Australia?',
                options: ['Koala', 'Quokka', 'Wombat', 'Platypus'],
                correctIndex: 1,
            },
            {
                question: 'Which ocean lies along Australia’s east coast?',
                options: ['Atlantic Ocean', 'Arctic Ocean', 'Pacific Ocean', 'Mediterranean Sea'],
                correctIndex: 2,
            },
            {
                question: 'Which Grand Slam tennis tournament is played in Melbourne every January?',
                options: ['Wimbledon', 'French Open', 'US Open', 'Australian Open'],
                correctIndex: 3,
            },
            {
                question: 'What are the two animals featured on the Australian Coat of Arms?',
                options: ['Koala & Wombat', 'Kangaroo & Emu', 'Dingo & Platypus', 'Kookaburra & Wallaby'],
                correctIndex: 1,
            },
            {
                question: 'What is the capital city of Australia?',
                options: ['Sydney', 'Melbourne', 'Canberra', 'Adelaide'],
                correctIndex: 2,
            },
        ],
    },
};

export const PARTY_WHEEL_DARES = [
    '🕺 Show off your best 10-second goal celebration or dance move!',
    '🎤 Sing one line of your favorite party song out loud!',
    '🤳 Take a funny group selfie and drop it in the Shared Party Photo Album!',
    '✌️ Challenge the birthday star (or host) to best-of-3 Rock-Paper-Scissors!',
    '😂 Tell your best clean dad joke to the room!',
    '🦸 Strike your best superhero pose for 5 seconds!',
    '👏 Give a 15-second dramatic movie-trailer toast to today’s celebration!',
    '🎁 Lucky Winner! Claim first pick at snacks, cake, or a party prize!',
];

// ============================================================================
// SELF-HEALING SCHEMA ENSURE (Idempotent safety net if server booted pre-migration)
// ============================================================================
let gamesTablesEnsured = false;
async function ensureGamesTables() {
    if (gamesTablesEnsured) return;
    await query(`
        CREATE TABLE IF NOT EXISTS event_party_games (
            id UUID PRIMARY KEY,
            event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
            game_type VARCHAR(32) NOT NULL,
            title VARCHAR(160) NOT NULL,
            status VARCHAR(24) NOT NULL DEFAULT 'lobby',
            state JSONB NOT NULL DEFAULT '{}'::jsonb,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS event_party_game_players (
            id UUID PRIMARY KEY,
            game_id UUID NOT NULL REFERENCES event_party_games(id) ON DELETE CASCADE,
            event_id UUID NOT NULL,
            guest_id UUID NOT NULL,
            display_name VARCHAR(80) NOT NULL,
            ticket JSONB,
            marked JSONB DEFAULT '[]'::jsonb,
            score INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (game_id, guest_id)
        );
    `);
    gamesTablesEnsured = true;
}

// ============================================================================
// AUTHENTIC 3x9 INDIAN TAMBOLA / HOUSIE TICKET GENERATOR & CLAIM VERIFIER
// ============================================================================
function shuffleCrypto(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = crypto.randomInt(0, i + 1);
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

export function generateTambolaTicket() {
    // 1. Every column 0..8 gets at least 1 number; distribute 6 more up to max 3/col -> sum = 15
    const colCounts = new Array(9).fill(1);
    let remaining = 6;
    while (remaining > 0) {
        const col = crypto.randomInt(0, 9);
        if (colCounts[col] < 3) {
            colCounts[col] += 1;
            remaining -= 1;
        }
    }

    // 2. Assign rows (0, 1, 2) so each row has exact count 5
    const rowRemaining = [5, 5, 5];
    const gridMask = Array.from({ length: 3 }, () => new Array(9).fill(false));

    // Columns with 3 numbers occupy all 3 rows
    for (let c = 0; c < 9; c += 1) {
        if (colCounts[c] === 3) {
            gridMask[0][c] = true;
            gridMask[1][c] = true;
            gridMask[2][c] = true;
            rowRemaining[0] -= 1;
            rowRemaining[1] -= 1;
            rowRemaining[2] -= 1;
        }
    }

    // Columns with 2 numbers pick the 2 rows with highest remaining capacity (ties broken randomly)
    const twoCols = shuffleCrypto(
        colCounts.map((cnt, idx) => (cnt === 2 ? idx : -1)).filter((idx) => idx >= 0)
    );
    for (const c of twoCols) {
        const rankedRows = shuffleCrypto([0, 1, 2]).sort(
            (a, b) => rowRemaining[b] - rowRemaining[a]
        );
        const [r1, r2] = rankedRows.slice(0, 2);
        gridMask[r1][c] = true;
        gridMask[r2][c] = true;
        rowRemaining[r1] -= 1;
        rowRemaining[r2] -= 1;
    }

    // Columns with 1 number fill the exact remaining row slots
    const oneCols = shuffleCrypto(
        colCounts.map((cnt, idx) => (cnt === 1 ? idx : -1)).filter((idx) => idx >= 0)
    );
    const openRowSlots = [];
    for (let r = 0; r < 3; r += 1) {
        for (let k = 0; k < rowRemaining[r]; k += 1) {
            openRowSlots.push(r);
        }
    }
    const shuffledSlots = shuffleCrypto(openRowSlots);
    for (let i = 0; i < oneCols.length; i += 1) {
        gridMask[shuffledSlots[i]][oneCols[i]] = true;
    }

    // 3. Populate each column with strictly ascending numbers from its standard Housie range
    const ticket = Array.from({ length: 3 }, () => new Array(9).fill(null));
    for (let c = 0; c < 9; c += 1) {
        const min = c === 0 ? 1 : c * 10;
        const max = c === 8 ? 90 : c * 10 + 9;
        const pool = [];
        for (let n = min; n <= max; n += 1) pool.push(n);
        const chosen = shuffleCrypto(pool)
            .slice(0, colCounts[c])
            .sort((a, b) => a - b);

        let ptr = 0;
        for (let r = 0; r < 3; r += 1) {
            if (gridMask[r][c]) {
                ticket[r][c] = chosen[ptr];
                ptr += 1;
            }
        }
    }

    return ticket;
}

export function verifyTambolaPrizeClaim(
    ticket,
    calledNumbers = [],
    prizeKey,
    markedNumbers = null
) {
    if (!Array.isArray(ticket) || ticket.length !== 3) {
        return { valid: false, reason: 'Invalid ticket structure', verifiedNumbers: [] };
    }
    const calledSet = new Set((calledNumbers || []).map((n) => Number(n)));
    const markedSet = Array.isArray(markedNumbers)
        ? new Set(markedNumbers.map((n) => Number(n)))
        : null;
    const rowNums = (r) => (ticket[r] || []).filter((n) => Number.isInteger(n));
    const allNums = [...rowNums(0), ...rowNums(1), ...rowNums(2)];

    let targetNums = [];
    if (prizeKey === 'early_five') {
        const calledMatched = allNums.filter((n) => calledSet.has(n)).sort((a, b) => a - b);
        if (!markedSet) {
            return {
                valid: calledMatched.length >= 5,
                hitCount: calledMatched.length,
                requiredCount: 5,
                missingCount: Math.max(0, 5 - calledMatched.length),
                verifiedNumbers: calledMatched,
            };
        }
        const markedAndCalled = calledMatched.filter((n) => markedSet.has(n));
        if (calledMatched.length < 5) {
            return {
                valid: false,
                reason: 'uncalled',
                hitCount: calledMatched.length,
                markedHitCount: markedAndCalled.length,
                requiredCount: 5,
                missingCount: Math.max(0, 5 - calledMatched.length),
                verifiedNumbers: markedAndCalled,
            };
        }
        if (markedAndCalled.length < 5) {
            return {
                valid: false,
                reason: 'unmarked',
                unmarkedCalledCount: 5 - markedAndCalled.length,
                hitCount: markedAndCalled.length,
                calledHitCount: calledMatched.length,
                requiredCount: 5,
                missingCount: 5 - markedAndCalled.length,
                verifiedNumbers: markedAndCalled,
            };
        }
        return {
            valid: true,
            hitCount: markedAndCalled.length,
            requiredCount: 5,
            missingCount: 0,
            verifiedNumbers: markedAndCalled,
        };
    } else if (prizeKey === 'top_line') {
        targetNums = rowNums(0);
    } else if (prizeKey === 'middle_line') {
        targetNums = rowNums(1);
    } else if (prizeKey === 'bottom_line') {
        targetNums = rowNums(2);
    } else if (prizeKey === 'four_corners') {
        const top = rowNums(0);
        const bottom = rowNums(2);
        targetNums = [top[0], top[top.length - 1], bottom[0], bottom[bottom.length - 1]].filter(
            (n) => Number.isInteger(n)
        );
    } else if (prizeKey === 'full_house') {
        targetNums = allNums;
    } else {
        return { valid: false, reason: 'Unknown prize category', verifiedNumbers: [] };
    }

    const calledMatched = targetNums.filter((n) => calledSet.has(n)).sort((a, b) => a - b);
    const uncalledMissing = targetNums.filter((n) => !calledSet.has(n));
    if (!markedSet) {
        return {
            valid: targetNums.length > 0 && uncalledMissing.length === 0,
            hitCount: calledMatched.length,
            requiredCount: targetNums.length,
            missingCount: uncalledMissing.length,
            verifiedNumbers: calledMatched,
        };
    }

    const markedAndCalled = calledMatched.filter((n) => markedSet.has(n));
    if (uncalledMissing.length > 0) {
        return {
            valid: false,
            reason: 'uncalled',
            hitCount: calledMatched.length,
            markedHitCount: markedAndCalled.length,
            requiredCount: targetNums.length,
            missingCount: uncalledMissing.length,
            verifiedNumbers: markedAndCalled,
        };
    }
    if (markedAndCalled.length < targetNums.length) {
        return {
            valid: false,
            reason: 'unmarked',
            unmarkedCalledCount: targetNums.length - markedAndCalled.length,
            hitCount: markedAndCalled.length,
            calledHitCount: calledMatched.length,
            requiredCount: targetNums.length,
            missingCount: targetNums.length - markedAndCalled.length,
            verifiedNumbers: markedAndCalled,
        };
    }

    return {
        valid: targetNums.length > 0,
        hitCount: markedAndCalled.length,
        requiredCount: targetNums.length,
        missingCount: 0,
        verifiedNumbers: markedAndCalled,
    };
}

// Per-player Bogey anti-spam cooldown tracker (`${gameId}:${guestId}` -> expiresAtMs)
const TAMBOLA_BOGEY_COOLDOWN_MS = 12_000;
const tambolaBogeyCooldowns = new Map();

function shouldEnforceBogeyCooldown(req) {
    return (
        process.env.NODE_ENV !== 'test' ||
        req.headers?.['x-enforce-bogey-cooldown'] === '1'
    );
}

// ============================================================================
// REAL-TIME SERVER-SENT EVENTS (SSE) HUB PER EVENT
// ============================================================================
const eventSseClients = new Map(); // eventId -> Set<res>

function registerSseClient(eventId, res) {
    let clients = eventSseClients.get(eventId);
    if (!clients) {
        clients = new Set();
        eventSseClients.set(eventId, clients);
    }
    if (clients.size >= MAX_SSE_CLIENTS_PER_EVENT) {
        return false;
    }
    clients.add(res);
    return true;
}

function unregisterSseClient(eventId, res) {
    const clients = eventSseClients.get(eventId);
    if (!clients) return;
    clients.delete(res);
    if (clients.size === 0) {
        eventSseClients.delete(eventId);
    }
}

async function broadcastGamesSnapshot(eventId) {
    const clients = eventSseClients.get(eventId);
    if (!clients || clients.size === 0) return;
    try {
        const snapshot = await buildEventGamesPayload(eventId, {
            isHost: false,
            verifiedGuestId: null,
        });
        const payloadStr = `event: games_update\ndata: ${JSON.stringify(snapshot)}\n\n`;
        for (const res of clients) {
            try {
                res.write(payloadStr);
            } catch {
                unregisterSseClient(eventId, res);
            }
        }
    } catch (err) {
        console.warn('[GAMES-SSE] Broadcast failed:', err.message);
    }
}

// ============================================================================
// ANTI-CHEAT PUBLIC SANITIZER (Strips unrevealed Trivia answers & private tickets)
// ============================================================================
function isGameNaturallyComplete(gameRow) {
    const state = gameRow?.state || {};
    if (gameRow?.game_type === 'tambola') {
        const calledLen = Array.isArray(state.calledNumbers) ? state.calledNumbers.length : 0;
        const enabled = Array.isArray(state.enabledPrizes) ? state.enabledPrizes : [];
        const prizes = state.prizes || {};
        const allPrizesWon = enabled.length > 0 && enabled.every((k) => Boolean(prizes[k]));
        return calledLen >= 90 || allPrizesWon;
    }
    if (gameRow?.game_type === 'trivia') {
        const questions = Array.isArray(state.questions) ? state.questions : [];
        const qIdx = Number.isInteger(state.currentQuestionIndex) ? state.currentQuestionIndex : -1;
        return (
            questions.length > 0 &&
            qIdx >= questions.length - 1 &&
            state.questionStatus === 'revealed'
        );
    }
    if (gameRow?.game_type === 'wheel') {
        const segments = Array.isArray(state.segments) ? state.segments : [];
        return segments.length === 0;
    }
    return false;
}

function extractPlayerTeam(playerRow) {
    const raw =
        playerRow?.marked && typeof playerRow.marked === 'object' && !Array.isArray(playerRow.marked)
            ? playerRow.marked._team
            : null;
    return raw === 'kids' || raw === 'parents' ? raw : null;
}

function computeKidsVsParentsStandings(players = []) {
    const buckets = {
        kids: { playerCount: 0, totalScore: 0, avgScore: 0, topScorer: null, topScore: 0 },
        parents: { playerCount: 0, totalScore: 0, avgScore: 0, topScorer: null, topScore: 0 },
    };

    for (const p of players) {
        const team = extractPlayerTeam(p);
        if (!team) continue;
        const b = buckets[team];
        const sc = Number(p.score) || 0;
        b.playerCount += 1;
        b.totalScore += sc;
        if (sc > b.topScore) {
            b.topScore = sc;
            b.topScorer = p.display_name || null;
        }
    }

    for (const key of ['kids', 'parents']) {
        const b = buckets[key];
        b.avgScore = b.playerCount > 0 ? Math.round(b.totalScore / b.playerCount) : 0;
    }

    const kidsAvg = buckets.kids.avgScore;
    const parentsAvg = buckets.parents.avgScore;
    const leader =
        kidsAvg === 0 && parentsAvg === 0
            ? 'tied'
            : kidsAvg > parentsAvg
              ? 'kids'
              : parentsAvg > kidsAvg
                ? 'parents'
                : 'tied';

    return {
        kids: {
            playerCount: buckets.kids.playerCount,
            totalScore: buckets.kids.totalScore,
            avgScore: kidsAvg,
            topScorer: buckets.kids.topScorer,
        },
        parents: {
            playerCount: buckets.parents.playerCount,
            totalScore: buckets.parents.totalScore,
            avgScore: parentsAvg,
            topScorer: buckets.parents.topScorer,
        },
        leader,
        leadMargin: Math.abs(kidsAvg - parentsAvg),
    };
}

function sanitizeGameForViewer(gameRow, players = [], { isHost = false, verifiedGuestId = null } = {}) {
    const state = gameRow.state || {};
    let safeState = { ...state };
    const effectivePaused = Boolean(state.isPaused) || gameRow.status === 'paused';

    if (gameRow.game_type === 'tambola') {
        const lastNumber =
            Array.isArray(state.calledNumbers) && state.calledNumbers.length > 0
                ? state.calledNumbers[state.calledNumbers.length - 1]
                : null;
        safeState = {
            calledNumbers: Array.isArray(state.calledNumbers) ? state.calledNumbers : [],
            lastNumber,
            lastCallout: lastNumber ? getTambolaCallout(lastNumber) : null,
            isPaused: effectivePaused,
            pauseReason: state.pauseReason || null,
            activeAnnouncement: state.activeAnnouncement || null,
            prizes: state.prizes || {},
            enabledPrizes: state.enabledPrizes || TAMBOLA_PRIZE_DEFS.map((p) => p.key),
            lastClaimEvent: state.lastClaimEvent || null,
        };
    } else if (gameRow.game_type === 'trivia') {
        const rawQuestions = Array.isArray(state.questions) ? state.questions : [];
        const currentIndex = Number.isInteger(state.currentQuestionIndex)
            ? state.currentQuestionIndex
            : -1;
        const questionStatus = state.questionStatus || 'waiting'; // 'waiting' | 'open' | 'revealed'

        // CRITICAL ANTI-CHEAT: Never expose correctIndex to non-hosts until question is revealed or game finished!
        const safeQuestions = rawQuestions.map((q, idx) => {
            const canSeeAnswer =
                isHost ||
                gameRow.status === 'finished' ||
                idx < currentIndex ||
                (idx === currentIndex && questionStatus === 'revealed');
            return {
                question: q.question,
                options: q.options,
                ...(canSeeAnswer ? { correctIndex: q.correctIndex } : {}),
            };
        });

        const teamMode = state.teamMode === 'kids_vs_parents' ? 'kids_vs_parents' : 'solo';
        safeState = {
            packId: state.packId || 'custom',
            teamMode,
            ...(teamMode === 'kids_vs_parents'
                ? { teamStandings: computeKidsVsParentsStandings(players) }
                : {}),
            currentQuestionIndex: currentIndex,
            questionStatus,
            questionOpenedAt: state.questionOpenedAt || null,
            totalQuestions: rawQuestions.length,
            isPaused: effectivePaused,
            pauseReason: state.pauseReason || null,
            questions: isHost
                ? safeQuestions
                : currentIndex >= 0 && currentIndex < safeQuestions.length
                  ? safeQuestions.map((sq, idx) =>
                        idx <= currentIndex
                            ? sq
                            : { question: `Question ${idx + 1}`, options: [] }
                    )
                  : [],
        };
    } else if (gameRow.game_type === 'wheel') {
        safeState = {
            wheelMode: state.wheelMode || 'guests', // 'guests' | 'dares'
            removeWinnerOnSpin: Boolean(state.removeWinnerOnSpin),
            segments: Array.isArray(state.segments) ? state.segments : [],
            lastSpin: state.lastSpin || null,
            spinHistory: Array.isArray(state.spinHistory) ? state.spinHistory.slice(0, 15) : [],
            isPaused: effectivePaused,
            pauseReason: state.pauseReason || null,
        };
    }

    const leaderboard = [...players]
        .sort((a, b) => (b.score || 0) - (a.score || 0))
        .slice(0, 25)
        .map((p) => ({
            playerKey: publicAttendeeKey(gameRow.event_id, p.guest_id),
            displayName: p.display_name,
            score: p.score || 0,
            team: extractPlayerTeam(p),
        }));

    let myPlayer = null;
    if (verifiedGuestId) {
        const matched = players.find((p) => String(p.guest_id) === String(verifiedGuestId));
        if (matched) {
            myPlayer = {
                displayName: matched.display_name,
                ticket: matched.ticket || null,
                marked: matched.marked || (gameRow.game_type === 'trivia' ? {} : []),
                score: matched.score || 0,
                team: extractPlayerTeam(matched),
            };
        }
    }

    return {
        id: gameRow.id,
        eventId: gameRow.event_id,
        gameType: gameRow.game_type,
        title: gameRow.title,
        status: gameRow.status,
        playerCount: players.length,
        leaderboard,
        state: safeState,
        ...(myPlayer ? { myPlayer } : {}),
        createdAt: gameRow.created_at,
        updatedAt: gameRow.updated_at,
    };
}

async function buildEventGamesPayload(eventId, { isHost = false, verifiedGuestId = null } = {}) {
    await ensureGamesTables();
    const gamesRes = await query(
        `SELECT * FROM event_party_games
         WHERE event_id = $1
         ORDER BY
            CASE status
                WHEN 'live' THEN 0
                WHEN 'lobby' THEN 1
                WHEN 'paused' THEN 2
                ELSE 3
            END,
            updated_at DESC,
            created_at DESC
         LIMIT 20`,
        [eventId]
    );

    if (gamesRes.rows.length === 0) {
        return { games: [], activeGameId: null };
    }

    const playersRes = await query(
        'SELECT * FROM event_party_game_players WHERE event_id = $1',
        [eventId]
    );
    const playersByGame = new Map();
    for (const p of playersRes.rows) {
        if (!playersByGame.has(p.game_id)) playersByGame.set(p.game_id, []);
        playersByGame.get(p.game_id).push(p);
    }

    const games = gamesRes.rows.map((g) =>
        sanitizeGameForViewer(g, playersByGame.get(g.id) || [], { isHost, verifiedGuestId })
    );
    const active =
        games.find((g) => g.status === 'live' || g.status === 'lobby') ||
        (!isHost ? games.find((g) => g.status === 'paused') : null) ||
        null;
    return {
        games,
        activeGameId: active ? active.id : null,
    };
}

async function tallyTriviaQuestionScores(gameId, state, dbRunner = query) {
    const qIdx = state?.currentQuestionIndex;
    const question = (state?.questions || [])[qIdx];
    if (!Number.isInteger(qIdx) || !question) return;

    const runQuery = typeof dbRunner === 'function' ? dbRunner : (t, p) => dbRunner.query(t, p);
    const playersRes = await runQuery(
        'SELECT * FROM event_party_game_players WHERE game_id = $1',
        [gameId]
    );
    for (const player of playersRes.rows) {
        const answersMap =
            player.marked && typeof player.marked === 'object' && !Array.isArray(player.marked)
                ? { ...player.marked }
                : {};
        const entry = answersMap[String(qIdx)];
        if (!entry || entry.tallied) continue;

        const isCorrect = Number(entry.choiceIndex) === Number(question.correctIndex);
        const elapsedMs = Math.max(0, Number(entry.elapsedMs) || 0);
        const speedBonus = isCorrect
            ? Math.max(0, Math.round(500 * Math.max(0, 1 - elapsedMs / 20000)))
            : 0;
        const earnedPoints = isCorrect ? 1000 + speedBonus : 0;

        answersMap[String(qIdx)] = {
            ...entry,
            isCorrect,
            earnedPoints,
            tallied: true,
        };
        await runQuery(
            'UPDATE event_party_game_players SET marked = $1, score = COALESCE(score, 0) + $2 WHERE id = $3',
            [JSON.stringify(answersMap), earnedPoints, player.id]
        );
    }
}

async function requireEventManager(req, res, eventId) {
    const evRes = await query('SELECT * FROM events WHERE id = $1', [eventId]);
    if (evRes.rows.length === 0) {
        res.status(404).json({ error: 'Event not found' });
        return null;
    }
    const eventRow = evRes.rows[0];
    if (!canUserManageEvent(eventRow, req.user)) {
        res.status(403).json({ error: 'Only the event host or co-organizers can control party games.' });
        return null;
    }
    return eventRow;
}

// ============================================================================
// 1. CATALOG OF $0 BUILT-IN TRIVIA PACKS & TAMBOLA PRIZES
// ============================================================================
router.get('/games/catalog', (_req, res) => {
    res.json({
        tambolaPrizes: TAMBOLA_PRIZE_DEFS,
        triviaPacks: Object.values(BUILTIN_TRIVIA_PACKS).map((p) => ({
            id: p.id,
            name: p.name,
            questionCount: p.questions.length,
            questions: p.questions,
        })),
        wheelDares: PARTY_WHEEL_DARES,
    });
});

// ============================================================================
// 2. PUBLIC / HOST SNAPSHOT & REAL-TIME SSE STREAM
// ============================================================================
router.get('/public/events/:eventId/games', gameReadLimiter, async (req, res) => {
    try {
        const { eventId } = req.params;
        const evRes = await query('SELECT * FROM events WHERE id = $1', [eventId]);
        if (evRes.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const hostUser = await resolveOptionalHostUser(req);
        const isHost = Boolean(hostUser && canUserManageEvent(evRes.rows[0], hostUser));

        const callerGuestId = req.query.guestId || null;
        const callerGuestToken = req.headers['x-guest-token'] || req.query.guestToken || null;
        const verifiedGuestId =
            callerGuestId && verifyGuestToken(eventId, callerGuestId, callerGuestToken)
                ? callerGuestId
                : readVerifiedGuestIdFromCookie(req, eventId);

        const payload = await buildEventGamesPayload(eventId, { isHost, verifiedGuestId });
        res.json(payload);
    } catch (err) {
        console.error('[GAMES-GET] Error:', err);
        res.status(500).json({ error: 'Failed to load party games' });
    }
});

router.get('/public/events/:eventId/games/stream', async (req, res) => {
    const { eventId } = req.params;
    try {
        const evRes = await query('SELECT id FROM events WHERE id = $1', [eventId]);
        if (evRes.rows.length === 0) {
            return res.status(404).end();
        }

        if (!registerSseClient(eventId, res)) {
            return res.status(429).json({ error: 'Live room stream at capacity; falling back to poll.' });
        }

        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();

        const initial = await buildEventGamesPayload(eventId, {
            isHost: false,
            verifiedGuestId: null,
        });
        res.write(`event: games_update\ndata: ${JSON.stringify(initial)}\n\n`);

        const heartbeat = setInterval(() => {
            try {
                res.write(': ping\n\n');
            } catch {
                clearInterval(heartbeat);
                unregisterSseClient(eventId, res);
            }
        }, 20000);

        req.on('close', () => {
            clearInterval(heartbeat);
            unregisterSseClient(eventId, res);
        });
    } catch (err) {
        unregisterSseClient(eventId, res);
        res.status(500).end();
    }
});

// ============================================================================
// 3. HOST: OPTIONAL AI TRIVIA QUESTION DRAFTER (Capped at 5/event; $0 fallback)
// ============================================================================
router.post(
    '/events/:eventId/games/ai-trivia',
    triviaAiLimiter,
    authMiddleware,
    async (req, res) => {
        try {
            const { eventId } = req.params;
            const eventRow = await requireEventManager(req, res, eventId);
            if (!eventRow) return;

            const eventData = eventRow.data || {};
            const used = Math.max(0, parseInt(eventData.aiTriviaUsed || 0, 10) || 0);
            if (used >= MAX_AI_TRIVIA_DRAFTS_PER_EVENT) {
                return res.status(403).json({
                    error: `You've used all ${MAX_AI_TRIVIA_DRAFTS_PER_EVENT} AI quiz drafts for this event. Pick any built-in free pack or edit questions directly!`,
                    code: 'AI_TRIVIA_LIMIT_REACHED',
                });
            }

            const topic = sanitizeText(req.body?.topic, 120) || eventRow.title;
            const count = Math.min(10, Math.max(4, parseInt(req.body?.count || 6, 10) || 6));

            const questions = await generatePartyTriviaQuestions(
                { title: eventRow.title, description: eventRow.description },
                { topic, count }
            );

            const nextData = { ...eventData, aiTriviaUsed: used + 1 };
            await query('UPDATE events SET data = $1 WHERE id = $2', [
                JSON.stringify(nextData),
                eventId,
            ]);

            res.json({
                questions,
                aiTriviaCredits: {
                    used: used + 1,
                    limit: MAX_AI_TRIVIA_DRAFTS_PER_EVENT,
                    remaining: Math.max(0, MAX_AI_TRIVIA_DRAFTS_PER_EVENT - (used + 1)),
                },
            });
        } catch (err) {
            console.error('[GAMES-AI-TRIVIA] Error:', err);
            res.status(500).json({ error: 'Failed to draft trivia questions' });
        }
    }
);

// ============================================================================
// 4. HOST: CREATE A PARTY GAME (TAMBOLA | TRIVIA | LUCKY WHEEL)
// ============================================================================
router.post('/events/:eventId/games', authMiddleware, async (req, res) => {
    try {
        await ensureGamesTables();
        const { eventId } = req.params;
        const eventRow = await requireEventManager(req, res, eventId);
        if (!eventRow) return;

        const { gameType, title, config = {} } = req.body || {};
        if (!['tambola', 'trivia', 'wheel'].includes(gameType)) {
            return res.status(400).json({ error: 'Invalid gameType. Choose tambola, trivia, or wheel.' });
        }

        // Preserve unfinished games as 'paused' when switching to another game (e.g. Tambola -> Quiz),
        // unless the older game already completed naturally or replacePausedOfSameType was requested!
        const replaceSameType = Boolean(config.replacePausedOfSameType);
        const prevActiveRes = await query(
            `SELECT * FROM event_party_games
             WHERE event_id = $1 AND status IN ('lobby', 'live', 'paused')`,
            [eventId]
        );
        for (const oldGame of prevActiveRes.rows) {
            const shouldFinish =
                isGameNaturallyComplete(oldGame) ||
                (replaceSameType && oldGame.game_type === gameType);

            if (shouldFinish) {
                if (oldGame.game_type === 'trivia' && oldGame.state?.questionStatus === 'open') {
                    await tallyTriviaQuestionScores(oldGame.id, oldGame.state);
                }
                if (oldGame.status !== 'finished') {
                    const finishedState = {
                        ...(oldGame.state || {}),
                        isPaused: false,
                        pauseReason: null,
                    };
                    await query(
                        `UPDATE event_party_games
                         SET status = 'finished', state = $1, updated_at = CURRENT_TIMESTAMP
                         WHERE id = $2`,
                        [JSON.stringify(finishedState), oldGame.id]
                    );
                }
            } else if (oldGame.status === 'live' || oldGame.status === 'lobby') {
                const pausedState = {
                    ...(oldGame.state || {}),
                    isPaused: true,
                    pauseReason:
                        'Paused while playing another game — all tickets & scores are saved!',
                    activeAnnouncement: null,
                };
                await query(
                    `UPDATE event_party_games
                     SET status = 'paused', state = $1, updated_at = CURRENT_TIMESTAMP
                     WHERE id = $2`,
                    [JSON.stringify(pausedState), oldGame.id]
                );
            }
        }

        let defaultTitle = 'Live Party Game';
        let initialState = {};
        let initialStatus = config.autoStart === false ? 'lobby' : 'live';

        if (gameType === 'tambola') {
            defaultTitle = '🎟️ Live Party Tambola';
            const validPrizeKeys = new Set(TAMBOLA_PRIZE_DEFS.map((p) => p.key));
            const enabledPrizes = Array.isArray(config.enabledPrizes)
                ? config.enabledPrizes.filter((k) => validPrizeKeys.has(k))
                : TAMBOLA_PRIZE_DEFS.map((p) => p.key);
            initialState = {
                calledNumbers: [],
                isPaused: false,
                pauseReason: null,
                activeAnnouncement: null,
                enabledPrizes: enabledPrizes.length > 0 ? enabledPrizes : TAMBOLA_PRIZE_DEFS.map((p) => p.key),
                prizes: {},
                lastClaimEvent: null,
            };
        } else if (gameType === 'trivia') {
            const pack = BUILTIN_TRIVIA_PACKS[config.packId];
            const teamMode = config.teamMode === 'kids_vs_parents' ? 'kids_vs_parents' : 'solo';
            const basePackTitle = pack ? pack.name : '🧠 Live Party Trivia';
            defaultTitle =
                teamMode === 'kids_vs_parents'
                    ? `⚡ Kids vs. Parents: ${basePackTitle}`
                    : basePackTitle;
            const incomingQuestions = Array.isArray(config.questions) && config.questions.length > 0
                ? config.questions
                : pack
                  ? pack.questions
                  : BUILTIN_TRIVIA_PACKS.kids_family_party.questions;

            const cleanQuestions = incomingQuestions.slice(0, 15).map((q, idx) => {
                const opts = Array.isArray(q.options)
                    ? q.options.slice(0, 4).map((o, oi) => sanitizeText(o, 80) || `Option ${oi + 1}`)
                    : ['Option 1', 'Option 2', 'Option 3', 'Option 4'];
                while (opts.length < 4) opts.push(`Option ${opts.length + 1}`);
                const cIdx =
                    Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < 4
                        ? q.correctIndex
                        : 0;
                return {
                    question: sanitizeText(q.question, 180) || `Question ${idx + 1}`,
                    options: opts,
                    correctIndex: cIdx,
                };
            });

            initialState = {
                packId: pack ? pack.id : 'custom',
                teamMode,
                questions: cleanQuestions,
                currentQuestionIndex: initialStatus === 'lobby' ? -1 : 0,
                questionStatus: initialStatus === 'lobby' ? 'waiting' : 'open',
                questionOpenedAt: initialStatus === 'lobby' ? null : Date.now(),
            };
        } else if (gameType === 'wheel') {
            const wheelMode = config.wheelMode === 'dares' ? 'dares' : 'guests';
            defaultTitle = wheelMode === 'dares' ? '🎡 Party Dare Spinner' : '🎡 Guest Lucky Draw';
            let segments = [];

            if (Array.isArray(config.segments) && config.segments.length >= 2) {
                segments = config.segments
                    .map((s) => sanitizeText(s, 80))
                    .filter(Boolean)
                    .slice(0, 60);
            } else if (wheelMode === 'dares') {
                segments = [...PARTY_WHEEL_DARES];
            } else {
                const guestsRes = await query(
                    `SELECT name, rsvp, rsvp_status, attended FROM guests WHERE event_id = $1 ORDER BY added_at ASC`,
                    [eventId]
                );
                const goingGuests = guestsRes.rows.filter(
                    (g) => g.attended || g.rsvp_status === 'going' || g.rsvp === true
                );
                const sourceList = goingGuests.length >= 2 ? goingGuests : guestsRes.rows;
                segments = sourceList.map((g) => formatPrivacySafeDisplayName(g.name)).slice(0, 60);
                if (segments.length < 2) {
                    segments = ['Host', 'Birthday Star', 'Lucky Guest #1', 'Lucky Guest #2'];
                }
            }

            initialState = {
                wheelMode,
                removeWinnerOnSpin: Boolean(config.removeWinnerOnSpin),
                segments,
                lastSpin: null,
                spinHistory: [],
            };
        }

        const gameId = uuidv4();
        const cleanTitle = sanitizeText(title, 140) || defaultTitle;

        const insertRes = await query(
            `INSERT INTO event_party_games (id, event_id, game_type, title, status, state)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING *`,
            [gameId, eventId, gameType, cleanTitle, initialStatus, JSON.stringify(initialState)]
        );

        await broadcastGamesSnapshot(eventId);
        res.status(201).json({
            success: true,
            game: sanitizeGameForViewer(insertRes.rows[0], [], { isHost: true }),
        });
    } catch (err) {
        console.error('[GAMES-CREATE] Error:', err);
        res.status(500).json({ error: 'Failed to create party game' });
    }
});

// ============================================================================
// 5. HOST CONTROLS: CALL NUMBER (TAMBOLA), NEXT/REVEAL (TRIVIA), SPIN (WHEEL), END
// ============================================================================
router.post('/events/:eventId/games/:gameId/action', authMiddleware, async (req, res) => {
    try {
        await ensureGamesTables();
        const { eventId, gameId } = req.params;
        const eventRow = await requireEventManager(req, res, eventId);
        if (!eventRow) return;

        const { action } = req.body || {};
        if (action === 'delete') {
            await query('DELETE FROM event_party_game_players WHERE game_id = $1', [gameId]);
            await query('DELETE FROM event_party_games WHERE id = $1 AND event_id = $2', [
                gameId,
                eventId,
            ]);
            await broadcastGamesSnapshot(eventId);
            return res.json({ success: true, deletedId: gameId });
        }

        const txResult = await transaction(async (client) => {
            const gameRes = await client.query(
                'SELECT * FROM event_party_games WHERE id = $1 AND event_id = $2 FOR UPDATE',
                [gameId, eventId]
            );
            if (gameRes.rows.length === 0) {
                return { status: 404, body: { error: 'Game not found' } };
            }

            const game = gameRes.rows[0];
            const state = { ...(game.state || {}) };
            let nextStatus = game.status;

            if (action === 'start') {
                nextStatus = 'live';
                if (game.game_type === 'trivia') {
                    if ((state.currentQuestionIndex ?? -1) < 0) {
                        state.currentQuestionIndex = 0;
                    }
                    state.questionStatus = 'open';
                    state.questionOpenedAt = Date.now();
                }
            } else if (action === 'finish') {
                if (game.game_type === 'trivia' && state.questionStatus === 'open') {
                    await tallyTriviaQuestionScores(gameId, state, client);
                    state.questionStatus = 'revealed';
                }
                state.isPaused = false;
                state.pauseReason = null;
                state.activeAnnouncement = null;
                nextStatus = 'finished';
            } else if (action === 'shelve_game') {
                if (game.status === 'finished') {
                    return { status: 400, body: { error: 'This game round has already finished.' } };
                }
                nextStatus = 'paused';
                state.isPaused = true;
                state.pauseReason =
                    sanitizeText(req.body?.reason, 120) ||
                    'Game paused by Host — all tickets & scores are saved';
                state.activeAnnouncement = null;
            } else if (action === 'pause_game') {
                state.isPaused = true;
                state.pauseReason =
                    sanitizeText(req.body?.reason, 120) || 'Game paused by Host for discussion';
            } else if (action === 'resume_game') {
                if (game.status === 'finished') {
                    return { status: 400, body: { error: 'This game round has already finished.' } };
                }
                // Pause any OTHER currently live/lobby games on this event so we switch back cleanly without losing them!
                const otherLiveRes = await client.query(
                    `SELECT * FROM event_party_games
                     WHERE event_id = $1 AND id <> $2 AND status IN ('lobby', 'live')
                     FOR UPDATE`,
                    [eventId, gameId]
                );
                for (const other of otherLiveRes.rows) {
                    const otherNextStatus = isGameNaturallyComplete(other) ? 'finished' : 'paused';
                    const otherState = {
                        ...(other.state || {}),
                        isPaused: otherNextStatus === 'paused',
                        pauseReason:
                            otherNextStatus === 'paused'
                                ? 'Paused while playing another game — ready to resume anytime!'
                                : null,
                        activeAnnouncement: null,
                    };
                    await client.query(
                        `UPDATE event_party_games
                         SET status = $1, state = $2, updated_at = CURRENT_TIMESTAMP
                         WHERE id = $3`,
                        [otherNextStatus, JSON.stringify(otherState), other.id]
                    );
                }

                nextStatus = 'live';
                state.isPaused = false;
                state.pauseReason = null;
                state.activeAnnouncement = null;
                if (game.game_type === 'trivia' && state.questionStatus === 'open') {
                    state.questionOpenedAt = Date.now();
                }
            } else if (game.game_type === 'tambola' && action === 'draw_number') {
                if (nextStatus === 'finished') {
                    return {
                        status: 400,
                        body: { error: 'This Tambola round has already finished.' },
                    };
                }
                if (state.isPaused) {
                    return {
                        status: 400,
                        body: {
                            error: 'Game is currently paused! Tap Resume Calling when ready.',
                            code: 'GAME_PAUSED',
                        },
                    };
                }
                nextStatus = 'live';
                const called = Array.isArray(state.calledNumbers) ? [...state.calledNumbers] : [];
                const calledSet = new Set(called);
                const uncalled = [];
                for (let n = 1; n <= 90; n += 1) {
                    if (!calledSet.has(n)) uncalled.push(n);
                }
                if (uncalled.length === 0) {
                    nextStatus = 'finished';
                } else {
                    const picked = uncalled[crypto.randomInt(0, uncalled.length)];
                    called.push(picked);
                    state.calledNumbers = called;
                }
            } else if (game.game_type === 'trivia' && action === 'reveal_answer') {
                if (state.questionStatus === 'open') {
                    await tallyTriviaQuestionScores(gameId, state, client);
                }
                state.questionStatus = 'revealed';
            } else if (game.game_type === 'trivia' && action === 'next_question') {
                if (state.questionStatus === 'open') {
                    await tallyTriviaQuestionScores(gameId, state, client);
                }
                const questions = Array.isArray(state.questions) ? state.questions : [];
                const nextIdx =
                    (Number.isInteger(state.currentQuestionIndex)
                        ? state.currentQuestionIndex
                        : -1) + 1;
                if (nextIdx >= questions.length) {
                    nextStatus = 'finished';
                    state.questionStatus = 'revealed';
                } else {
                    nextStatus = 'live';
                    state.currentQuestionIndex = nextIdx;
                    state.questionStatus = 'open';
                    state.questionOpenedAt = Date.now();
                }
            } else if (game.game_type === 'wheel' && action === 'spin_wheel') {
                let segments = Array.isArray(state.segments) ? [...state.segments] : [];
                if (
                    state.removeWinnerOnSpin &&
                    state.lastSpin?.winnerLabel &&
                    segments.length > 1
                ) {
                    const exactIdx =
                        Number.isInteger(state.lastSpin.winnerIndex) &&
                        segments[state.lastSpin.winnerIndex] === state.lastSpin.winnerLabel
                            ? state.lastSpin.winnerIndex
                            : segments.indexOf(state.lastSpin.winnerLabel);
                    if (exactIdx !== -1) {
                        segments.splice(exactIdx, 1);
                    }
                }
                if (segments.length === 0) {
                    return { status: 400, body: { error: 'No items remaining on the wheel!' } };
                }
                const winnerIndex = crypto.randomInt(0, segments.length);
                const winnerLabel = segments[winnerIndex];
                const spinRecord = {
                    spinId: uuidv4().slice(0, 8),
                    winnerIndex,
                    winnerLabel,
                    spunAt: new Date().toISOString(),
                };
                state.segments = segments;
                state.lastSpin = spinRecord;
                state.spinHistory = [
                    spinRecord,
                    ...(Array.isArray(state.spinHistory) ? state.spinHistory : []),
                ].slice(0, 20);
                nextStatus = 'live';
            } else {
                return { status: 400, body: { error: 'Unsupported game action' } };
            }

            const updatedRes = await client.query(
                `UPDATE event_party_games
                 SET status = $1, state = $2, updated_at = CURRENT_TIMESTAMP
                 WHERE id = $3 AND event_id = $4
                 RETURNING *`,
                [nextStatus, JSON.stringify(state), gameId, eventId]
            );
            const playersRes = await client.query(
                'SELECT * FROM event_party_game_players WHERE game_id = $1',
                [gameId]
            );
            return {
                status: 200,
                updatedRow: updatedRes.rows[0],
                players: playersRes.rows,
            };
        });

        if (txResult.status !== 200) {
            return res.status(txResult.status).json(txResult.body);
        }

        await broadcastGamesSnapshot(eventId);
        res.json({
            success: true,
            game: sanitizeGameForViewer(txResult.updatedRow, txResult.players, { isHost: true }),
        });
    } catch (err) {
        console.error('[GAMES-ACTION] Error:', err);
        res.status(500).json({ error: 'Failed to update game state' });
    }
});

// ============================================================================
// 6. ZERO-LOGIN GUEST GAMEPLAY (STRICT HMAC guestToken AUTHORIZATION!)
// ============================================================================
async function verifyPlayingGuest(req, res, eventId) {
    let guestId = req.body?.guestId || req.query?.guestId || null;
    const guestToken = req.body?.guestToken || req.headers['x-guest-token'] || null;
    let verifiedByCookie = false;

    if (!guestId) {
        const cookieGuestId = readVerifiedGuestIdFromCookie(req, eventId);
        if (cookieGuestId) {
            guestId = cookieGuestId;
            verifiedByCookie = true;
        }
    }

    if (!guestId) {
        res.status(403).json({
            error: 'Enter your name first (takes 3 seconds!) to join the live game.',
            code: 'RSVP_REQUIRED_FOR_GAMES',
        });
        return null;
    }

    if (!verifiedByCookie && !verifyGuestToken(eventId, guestId, guestToken)) {
        const cookieGuestId = readVerifiedGuestIdFromCookie(req, eventId);
        if (!cookieGuestId || String(cookieGuestId) !== String(guestId)) {
            res.status(403).json({
                error: 'Invalid or missing guest game token. Please confirm your name first.',
                code: 'INVALID_GUEST_TOKEN',
            });
            return null;
        }
    }

    const guestRes = await query(
        'SELECT id, name, rsvp, rsvp_status FROM guests WHERE id = $1 AND event_id = $2',
        [guestId, eventId]
    );
    if (guestRes.rows.length === 0) {
        res.status(403).json({
            error: 'Guest pass not found for this event. Please RSVP above first!',
            code: 'RSVP_REQUIRED_FOR_GAMES',
        });
        return null;
    }
    const guest = guestRes.rows[0];
    if (guest.rsvp_status === 'declined' || guest.rsvp === false) {
        res.status(403).json({
            error: 'Switch your RSVP to Going or Maybe above to jump into the game!',
        });
        return null;
    }
    return guest;
}

// Guest joins game (receives deterministic server-generated Tambola ticket or Trivia seat)
router.post(
    '/public/events/:eventId/games/:gameId/join',
    gameActionLimiter,
    async (req, res) => {
        try {
            await ensureGamesTables();
            const { eventId, gameId } = req.params;
            const guest = await verifyPlayingGuest(req, res, eventId);
            if (!guest) return;

            const gameRes = await query(
                'SELECT * FROM event_party_games WHERE id = $1 AND event_id = $2',
                [gameId, eventId]
            );
            if (gameRes.rows.length === 0) {
                return res.status(404).json({ error: 'Game not found' });
            }
            const game = gameRes.rows[0];
            if (game.status === 'finished') {
                return res.status(400).json({ error: 'This game round has already ended.' });
            }

            const existingPlayerRes = await query(
                'SELECT * FROM event_party_game_players WHERE game_id = $1 AND guest_id = $2',
                [gameId, guest.id]
            );

            if (existingPlayerRes.rows.length === 0) {
                const ticket = game.game_type === 'tambola' ? generateTambolaTicket() : null;
                const initialMarked = game.game_type === 'trivia' ? {} : [];
                const insRes = await query(
                    `INSERT INTO event_party_game_players (
                        id, game_id, event_id, guest_id, display_name, ticket, marked, score
                     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0)
                     ON CONFLICT (game_id, guest_id) DO NOTHING
                     RETURNING id`,
                    [
                        uuidv4(),
                        gameId,
                        eventId,
                        guest.id,
                        formatPrivacySafeDisplayName(guest.name),
                        ticket ? JSON.stringify(ticket) : null,
                        JSON.stringify(initialMarked),
                    ]
                );
                if (insRes.rows.length > 0) {
                    await broadcastGamesSnapshot(eventId);
                }
            }

            const playersRes = await query(
                'SELECT * FROM event_party_game_players WHERE game_id = $1',
                [gameId]
            );
            res.json({
                success: true,
                game: sanitizeGameForViewer(game, playersRes.rows, {
                    isHost: false,
                    verifiedGuestId: guest.id,
                }),
            });
        } catch (err) {
            console.error('[GAMES-JOIN] Error:', err);
            res.status(500).json({ error: 'Failed to join game' });
        }
    }
);

// Guest daubs / un-daubs a number on their Tambola ticket (persisted across mobile reloads)
router.post(
    '/public/events/:eventId/games/:gameId/mark',
    gameActionLimiter,
    async (req, res) => {
        try {
            await ensureGamesTables();
            const { eventId, gameId } = req.params;
            const guest = await verifyPlayingGuest(req, res, eventId);
            if (!guest) return;

            const num = Number(req.body?.number);
            if (!Number.isInteger(num) || num < 1 || num > 90) {
                return res.status(400).json({ error: 'Invalid Tambola number' });
            }

            const gameRes = await query(
                'SELECT status, game_type, state FROM event_party_games WHERE id = $1 AND event_id = $2',
                [gameId, eventId]
            );
            if (gameRes.rows.length === 0) {
                return res.status(404).json({ error: 'Game not found' });
            }
            const game = gameRes.rows[0];

            const playerRes = await query(
                'SELECT * FROM event_party_game_players WHERE game_id = $1 AND guest_id = $2',
                [gameId, guest.id]
            );
            if (playerRes.rows.length === 0) {
                return res.status(404).json({ error: 'Join the Tambola game first to get a ticket.' });
            }
            const player = playerRes.rows[0];
            const ticketNums = new Set((player.ticket || []).flat().filter((n) => Number.isInteger(n)));
            if (!ticketNums.has(num)) {
                return res.status(400).json({ error: 'Number is not on your ticket.' });
            }

            const calledSet = new Set(
                ((game.state && game.state.calledNumbers) || []).map((n) => Number(n))
            );
            const currentMarked = new Set(
                (Array.isArray(player.marked) ? player.marked : []).map((n) => Number(n))
            );
            if (currentMarked.has(num)) {
                currentMarked.delete(num);
            } else {
                if (!calledSet.has(num)) {
                    return res.status(400).json({
                        error: `Number ${num} hasn't been called yet! Listen to the caller.`,
                        code: 'NUMBER_NOT_CALLED',
                        number: num,
                    });
                }
                currentMarked.add(num);
            }
            const updatedMarked = [...currentMarked];

            await query(
                'UPDATE event_party_game_players SET marked = $1 WHERE id = $2',
                [JSON.stringify(updatedMarked), player.id]
            );

            res.json({ success: true, marked: updatedMarked });
        } catch (err) {
            console.error('[GAMES-MARK] Error:', err);
            res.status(500).json({ error: 'Failed to mark number' });
        }
    }
);

// Guest claims a Tambola prize — 100% server-verified against calledNumbers (zero bogey disputes!)
router.post(
    '/public/events/:eventId/games/:gameId/claim',
    gameActionLimiter,
    async (req, res) => {
        try {
            await ensureGamesTables();
            const { eventId, gameId } = req.params;
            const guest = await verifyPlayingGuest(req, res, eventId);
            if (!guest) return;

            const { prizeKey } = req.body || {};
            const prizeDef = TAMBOLA_PRIZE_DEFS.find((p) => p.key === prizeKey);
            if (!prizeDef) {
                return res.status(400).json({ error: 'Invalid Tambola prize category' });
            }

            const enforceCooldown = shouldEnforceBogeyCooldown(req);
            const cooldownKey = `${gameId}:${guest.id}`;
            if (enforceCooldown) {
                const expiresAt = tambolaBogeyCooldowns.get(cooldownKey) || 0;
                if (expiresAt > Date.now()) {
                    const remSec = Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000));
                    return res.status(429).json({
                        error: `⏳ Bogey penalty! Wait ${remSec}s and mark your ticket carefully before claiming again.`,
                        code: 'BOGEY_COOLDOWN',
                        cooldownSeconds: remSec,
                    });
                }
            }

            const claimTx = await transaction(async (client) => {
                const gameRes = await client.query(
                    'SELECT * FROM event_party_games WHERE id = $1 AND event_id = $2 FOR UPDATE',
                    [gameId, eventId]
                );
                if (gameRes.rows.length === 0) {
                    return { status: 404, body: { error: 'Game not found' } };
                }
                const game = gameRes.rows[0];
                if (game.status === 'paused') {
                    return {
                        status: 400,
                        body: {
                            error: 'This Tambola round is currently paused while another game is active. Ask the host to resume Tambola to claim!',
                            code: 'GAME_PAUSED',
                        },
                    };
                }
                if (game.game_type !== 'tambola' || game.status !== 'live') {
                    return { status: 400, body: { error: 'Tambola game is not currently live.' } };
                }

                const state = { ...(game.state || {}) };
                const enabled = state.enabledPrizes || TAMBOLA_PRIZE_DEFS.map((p) => p.key);
                if (!enabled.includes(prizeKey)) {
                    return {
                        status: 400,
                        body: {
                            error: 'This prize category is not enabled for this round.',
                            code: 'PRIZE_DISABLED',
                        },
                    };
                }

                const prizes = { ...(state.prizes || {}) };
                if (prizes[prizeKey]) {
                    return {
                        status: 409,
                        body: {
                            error: `${prizeDef.label} was already won by ${prizes[prizeKey].winnerName}!`,
                            alreadyClaimed: true,
                            winner: prizes[prizeKey],
                        },
                    };
                }

                const playerRes = await client.query(
                    'SELECT * FROM event_party_game_players WHERE game_id = $1 AND guest_id = $2',
                    [gameId, guest.id]
                );
                if (playerRes.rows.length === 0) {
                    return { status: 404, body: { error: 'Join the game first to claim a prize.' } };
                }
                const player = playerRes.rows[0];

                const verification = verifyTambolaPrizeClaim(
                    player.ticket,
                    state.calledNumbers || [],
                    prizeKey,
                    Array.isArray(player.marked) ? player.marked : []
                );

                if (!verification.valid) {
                    const isUnmarkedReason = verification.reason === 'unmarked';
                    const cooldownSec = !isUnmarkedReason && enforceCooldown ? 12 : 0;
                    return {
                        status: 200,
                        isBogey: true,
                        triggerCooldown: !isUnmarkedReason && enforceCooldown,
                        body: {
                            success: false,
                            valid: false,
                            bogey: true,
                            code: isUnmarkedReason ? 'NUMBERS_NOT_MARKED' : 'BOGEY_UNCALLED',
                            cooldownSeconds: cooldownSec,
                            hitCount: verification.hitCount,
                            requiredCount: verification.requiredCount,
                            missingCount: verification.missingCount,
                            verifiedNumbers: verification.verifiedNumbers,
                            message: isUnmarkedReason
                                ? `✏️ Tap & mark your called numbers green on your ticket first! (${verification.hitCount}/${verification.requiredCount} marked on your ticket).`
                                : `Oops — Bogey! Only ${verification.hitCount}/${verification.requiredCount} numbers for ${prizeDef.label} have been called (${verification.missingCount} not called yet).${cooldownSec ? ' Wait 12s before claiming again.' : ''}`,
                        },
                    };
                }

                const winnerRecord = {
                    prizeKey,
                    prizeLabel: prizeDef.label,
                    winnerName: player.display_name,
                    playerKey: publicAttendeeKey(eventId, guest.id),
                    verifiedNumbers: verification.verifiedNumbers,
                    totalCalledAtWin: (state.calledNumbers || []).length,
                    claimedAt: new Date().toISOString(),
                };
                prizes[prizeKey] = winnerRecord;
                state.prizes = prizes;
                state.lastClaimEvent = winnerRecord;
                state.activeAnnouncement = {
                    id: uuidv4().slice(0, 8),
                    type: 'prize_won',
                    ...winnerRecord,
                };

                const bonusPoints = prizeKey === 'full_house' ? 500 : 200;
                await client.query(
                    'UPDATE event_party_game_players SET score = COALESCE(score, 0) + $1 WHERE id = $2',
                    [bonusPoints, player.id]
                );

                let nextStatus = game.status;
                if (enabled.every((k) => Boolean(prizes[k]))) {
                    nextStatus = 'finished';
                    state.isPaused = false;
                    state.pauseReason = null;
                } else {
                    state.isPaused = true;
                    state.pauseReason = `${player.display_name} claimed ${prizeDef.label}!`;
                }

                const updatedGameRes = await client.query(
                    `UPDATE event_party_games
                     SET status = $1, state = $2, updated_at = CURRENT_TIMESTAMP
                     WHERE id = $3 AND event_id = $4
                     RETURNING *`,
                    [nextStatus, JSON.stringify(state), gameId, eventId]
                );
                const allPlayersRes = await client.query(
                    'SELECT * FROM event_party_game_players WHERE game_id = $1',
                    [gameId]
                );

                return {
                    status: 200,
                    isBogey: false,
                    winnerRecord,
                    playerDisplayName: player.display_name,
                    updatedRow: updatedGameRes.rows[0],
                    allPlayers: allPlayersRes.rows,
                };
            });

            if (claimTx.status !== 200) {
                return res.status(claimTx.status).json(claimTx.body);
            }
            if (claimTx.isBogey) {
                if (claimTx.triggerCooldown) {
                    tambolaBogeyCooldowns.set(
                        cooldownKey,
                        Date.now() + TAMBOLA_BOGEY_COOLDOWN_MS
                    );
                }
                return res.status(200).json(claimTx.body);
            }

            await broadcastGamesSnapshot(eventId);
            res.json({
                success: true,
                valid: true,
                winner: claimTx.winnerRecord,
                message: `🎉 WINNER! ${claimTx.playerDisplayName} claimed ${prizeDef.label}!`,
                game: sanitizeGameForViewer(claimTx.updatedRow, claimTx.allPlayers, {
                    isHost: false,
                    verifiedGuestId: guest.id,
                }),
            });
        } catch (err) {
            console.error('[GAMES-CLAIM] Error:', err);
            res.status(500).json({ error: 'Failed to verify Tambola claim' });
        }
    }
);

// Guest picks or switches their side ('kids' vs 'parents') in Kids vs. Parents Team Battle Trivia
router.post(
    '/public/events/:eventId/games/:gameId/team',
    gameActionLimiter,
    async (req, res) => {
        try {
            await ensureGamesTables();
            const { eventId, gameId } = req.params;
            const guest = await verifyPlayingGuest(req, res, eventId);
            if (!guest) return;

            const team = req.body?.team;
            if (team !== 'kids' && team !== 'parents') {
                return res.status(400).json({ error: 'Choose either Team Kids or Team Parents.' });
            }

            const gameRes = await query(
                'SELECT * FROM event_party_games WHERE id = $1 AND event_id = $2',
                [gameId, eventId]
            );
            if (gameRes.rows.length === 0) {
                return res.status(404).json({ error: 'Game not found' });
            }
            const game = gameRes.rows[0];
            if (game.game_type !== 'trivia' || game.status === 'finished') {
                return res.status(400).json({ error: 'Team selection is not open for this game.' });
            }

            let playerRes = await query(
                'SELECT * FROM event_party_game_players WHERE game_id = $1 AND guest_id = $2',
                [gameId, guest.id]
            );
            if (playerRes.rows.length === 0) {
                await query(
                    `INSERT INTO event_party_game_players (
                        id, game_id, event_id, guest_id, display_name, marked, score
                     ) VALUES ($1, $2, $3, $4, $5, $6, 0)
                     ON CONFLICT (game_id, guest_id) DO NOTHING`,
                    [
                        uuidv4(),
                        gameId,
                        eventId,
                        guest.id,
                        formatPrivacySafeDisplayName(guest.name),
                        JSON.stringify({ _team: team }),
                    ]
                );
            } else {
                const player = playerRes.rows[0];
                const answersMap =
                    player.marked && typeof player.marked === 'object' && !Array.isArray(player.marked)
                        ? { ...player.marked }
                        : {};
                answersMap._team = team;
                await query('UPDATE event_party_game_players SET marked = $1 WHERE id = $2', [
                    JSON.stringify(answersMap),
                    player.id,
                ]);
            }

            await broadcastGamesSnapshot(eventId);
            const allPlayersRes = await query(
                'SELECT * FROM event_party_game_players WHERE game_id = $1',
                [gameId]
            );

            res.json({
                success: true,
                team,
                game: sanitizeGameForViewer(game, allPlayersRes.rows, {
                    isHost: false,
                    verifiedGuestId: guest.id,
                }),
            });
        } catch (err) {
            console.error('[GAMES-TEAM] Error:', err);
            res.status(500).json({ error: 'Failed to join team' });
        }
    }
);

// Guest submits a Trivia answer (locked to 1 submission per question, server-scored with speed bonus)
router.post(
    '/public/events/:eventId/games/:gameId/answer',
    gameActionLimiter,
    async (req, res) => {
        try {
            await ensureGamesTables();
            const { eventId, gameId } = req.params;
            const guest = await verifyPlayingGuest(req, res, eventId);
            if (!guest) return;

            const choiceIndex = Number(req.body?.choiceIndex);
            if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex > 3) {
                return res.status(400).json({ error: 'Invalid answer choice' });
            }

            const gameRes = await query(
                'SELECT * FROM event_party_games WHERE id = $1 AND event_id = $2',
                [gameId, eventId]
            );
            if (gameRes.rows.length === 0) {
                return res.status(404).json({ error: 'Game not found' });
            }
            const game = gameRes.rows[0];
            const state = game.state || {};
            if (
                game.game_type !== 'trivia' ||
                game.status !== 'live' ||
                state.questionStatus !== 'open'
            ) {
                return res.status(400).json({ error: 'Answers are closed for this question!' });
            }

            const qIdx = state.currentQuestionIndex;
            const question = (state.questions || [])[qIdx];
            if (!question) {
                return res.status(400).json({ error: 'No active question' });
            }

            let playerRes = await query(
                'SELECT * FROM event_party_game_players WHERE game_id = $1 AND guest_id = $2',
                [gameId, guest.id]
            );
            if (playerRes.rows.length === 0) {
                await query(
                    `INSERT INTO event_party_game_players (
                        id, game_id, event_id, guest_id, display_name, marked, score
                     ) VALUES ($1, $2, $3, $4, $5, '{}'::jsonb, 0)
                     ON CONFLICT (game_id, guest_id) DO NOTHING`,
                    [uuidv4(), gameId, eventId, guest.id, formatPrivacySafeDisplayName(guest.name)]
                );
                playerRes = await query(
                    'SELECT * FROM event_party_game_players WHERE game_id = $1 AND guest_id = $2',
                    [gameId, guest.id]
                );
            }

            const player = playerRes.rows[0];
            const answersMap =
                player.marked && typeof player.marked === 'object' && !Array.isArray(player.marked)
                    ? { ...player.marked }
                    : {};

            if (req.body?.team === 'kids' || req.body?.team === 'parents') {
                answersMap._team = req.body.team;
            }

            if (answersMap[String(qIdx)] !== undefined) {
                return res.status(409).json({ error: 'You already locked in your answer!' });
            }

            const elapsedMs = Math.max(0, Date.now() - (state.questionOpenedAt || Date.now()));

            // Anti-cheat: record choice & response speed ONLY — points are tallied when Host reveals answer!
            answersMap[String(qIdx)] = {
                choiceIndex,
                elapsedMs,
                tallied: false,
            };

            await query(
                'UPDATE event_party_game_players SET marked = $1 WHERE id = $2',
                [JSON.stringify(answersMap), player.id]
            );

            await broadcastGamesSnapshot(eventId);
            const allPlayersRes = await query(
                'SELECT * FROM event_party_game_players WHERE game_id = $1',
                [gameId]
            );

            res.json({
                success: true,
                lockedChoiceIndex: choiceIndex,
                game: sanitizeGameForViewer(game, allPlayersRes.rows, {
                    isHost: false,
                    verifiedGuestId: guest.id,
                }),
            });
        } catch (err) {
            console.error('[GAMES-ANSWER] Error:', err);
            res.status(500).json({ error: 'Failed to submit answer' });
        }
    }
);

export default router;
