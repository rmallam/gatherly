import { parsePhoneNumberWithError } from 'libphonenumber-js';
import 'dotenv/config'; // Load env vars immediately
import express from 'express';
import cors from 'cors';
import bodyParser from 'body-parser';
import compression from 'compression';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import * as cheerio from 'cheerio';
import sharp from 'sharp';
import { generateToken, hashPassword, authMiddleware } from './server/auth.js';
import { initializeDatabase, query, transaction } from './db/connection.js';
import { validateEmail } from './server/validators.js';
import { sendVerificationEmail } from './server/email.js';
import { initTwilio, sendSMS } from './services/reminderService.js';
import { checkSMSQuota, getSMSUsageStats, getSMSLogs } from './services/smsTrackingService.js';
import { startReminderCron } from './jobs/reminderCron.js';
import { sendAnnouncement, sendThankYouMessages, getCommunications } from './controllers/communicationController.js';
import {
    sendNotificationToUser,
    sendNotificationToUsers,
    registerDeviceToken,
    removeDeviceToken,
    getUnreadCount
} from './services/notificationService.js';
import eventWallRoutes from './routes/eventWall.js';
import uploadRoutes from './routes/upload.js';
import contactsRoutes from './routes/contacts.js';
import contactGroupsRoutes from './routes/contact-groups.js';
import { getBudgetSuggestions, getMenuSuggestions, getDecorIdeas, getCostOptimization, analyzeReceipt, generateInvitation, generateImageInvitationData, parseUserIntent, generateTaskBreakdown, generateGiftRegistry } from './services/geminiService.js';
import { requireProTier } from './middleware/proTierCheck.js';
import expenseRoutes from './routes/expenses.js';
import scheduleRoutes from './routes/schedule.js';
import giftsRoutes from './routes/gifts.js';
import iapRoutes from './routes/iapRoutes.js';
import invitesRoutes, { canUserManageEvent, formatPrivacySafeDisplayName } from './routes/invites.js';
import gamesRoutes from './routes/games.js';
import { renderInviteCardPng } from './services/inviteRenderer.js';

const app = express();

// Background helper to populate AI tasks and gifts for a newly created event
async function autoPopulateEvent(eventId, userId, eventTitle, eventType) {
    try {
        console.log(`[AI-CHAT] Starting auto-population for Event ${eventId} (${eventType})`);
        const eventData = { title: eventTitle, eventType: eventType, date: null };

        // 1. Generate Tasks
        try {
            const taskData = await generateTaskBreakdown(eventData, `Create a standard checklist for a ${eventType}`);
            if (taskData && taskData.tasks && taskData.tasks.length > 0) {
                for (const task of taskData.tasks) {
                    await query(
                        'INSERT INTO tasks (id, event_id, title, category, priority, status) VALUES ($1, $2, $3, $4, $5, $6)',
                        [uuidv4(), eventId, task.title, task.category || 'planning', task.priority || 'medium', 'not-started']
                    );
                }
                console.log(`[AI-CHAT] Auto-populated ${taskData.tasks.length} tasks for Event ${eventId}`);
            }
        } catch (taskErr) {
            console.error(`[AI-CHAT] Failed to auto-populate tasks for Event ${eventId}:`, taskErr);
        }

        // 2. Generate Gifts
        try {
            const giftData = await generateGiftRegistry(eventData, `Suggest some standard gifts for a ${eventType}`);
            if (giftData && giftData.gifts && giftData.gifts.length > 0) {
                for (const gift of giftData.gifts) {
                    await query(
                        'INSERT INTO gifts (id, event_id, name, description, estimated_price, priority, url, category, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
                        [uuidv4(), eventId, gift.name, gift.description, gift.estimated_price || 0, gift.priority || 'Medium', gift.url, gift.category || 'Other', 'Available']
                    );
                }
                console.log(`[AI-CHAT] Auto-populated ${giftData.gifts.length} gifts for Event ${eventId}`);
            }
        } catch (giftErr) {
            console.error(`[AI-CHAT] Failed to auto-populate gifts for Event ${eventId}:`, giftErr);
        }

        console.log(`[AI-CHAT] Auto-population completed for Event ${eventId}`);
    } catch (err) {
        console.error(`[AI-CHAT] Global error during auto-population for Event ${eventId}:`, err);
    }
}

// Trust proxy - Required for Render.com and rate limiting
app.set('trust proxy', 1);

// Security Headers - Helmet.js
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            connectSrc: ["'self'", "https://hosteze.app", "https://events.hosteze.app", "https://gatherly-backend-3vmv.onrender.com"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
            fontSrc: ["'self'", "https://fonts.gstatic.com"],
            scriptSrc: ["'self'", "'unsafe-inline'", "https://hosteze.app", "https://events.hosteze.app"],
            imgSrc: ["'self'", "data:", "blob:", "https://res.cloudinary.com", "https://hosteze.app", "https://events.hosteze.app", "https://gatherly-backend-3vmv.onrender.com"],
        },
    },
    crossOriginEmbedderPolicy: false, // Disabled explicitly as it breaks cross-origin images (Cloudinary, Google, etc.)
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: {
        maxAge: 31536000,
        includeSubDomains: true,
        preload: true
    }
}));

// Set Permissions-Policy header (ZAP Low Vulnerability fix)
app.use((req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
});

// CORS Configuration - Secure for production
const allowedOrigins = [
    'http://localhost:5173',   // Vite dev server
    'http://localhost:3000',   // Alternative dev port
    'capacitor://localhost',   // Capacitor iOS
    'ionic://localhost',       // Capacitor Android
    'http://localhost',        // Capacitor fallback
    'https://localhost',       // Capacitor HTTPS mode
    'https://gatherly-backend-3vmv.onrender.com', // Production backend (for invite.html)
    'https://events.hosteze.app', // Custom domain
    'https://hosteze.app', // Primary domain
].filter(Boolean);

app.use(cors({
    origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        console.warn(`Blocked CORS request from unauthorized origin: ${origin}`);
        callback(new Error('Not allowed by CORS'));
    },
    credentials: true
}));

// Rate Limiting — sized so 40+ party guests + host sharing one home/venue Wi-Fi NAT IP never hit 429
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 1800,
    message: 'Too many requests from this IP, please try again later.',
});
app.use('/api/', limiter);

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: 'Too many login attempts, please try again later.',
    skipSuccessfulRequests: true,
});
// Passwordless auth endpoints (send-otp / verify-otp) carry their own limiters.

// Protect expensive AI routes
const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 15, // limit each IP to 15 requests per window for AI usage
    message: 'Too many requests to AI integrations from this IP, please try again after 15 minutes.',
});
app.use('/api/ai', aiLimiter);

// Protect SMS and Email integrations to prevent toll fraud
const smsLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 100, // per hour per IP — raised from 10 so hosts sharing a venue/office Wi-Fi aren't locked out of OTP login
    message: 'Too many messages sent from this IP, please try again after an hour.',
});

const legacyInviteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 45,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many invite requests from this IP, please try again shortly.' },
});

// Body parser
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: '50mb' }));

// Compression - Gzip all responses
app.use(compression({
    filter: (req, res) => {
        if (
            req.headers['x-no-compression'] ||
            req.headers.accept?.includes('text/event-stream') ||
            req.path?.endsWith('/games/stream')
        ) {
            return false;
        }
        return compression.filter(req, res);
    },
    threshold: 1024, // Only compress responses larger than 1KB
    level: 6 // Compression level (0-9, 6 is default balance)
}));

// Serve static files (for email verification page and frontend assets)
app.use(express.static('public', {
    setHeaders: (res, filePath) => {
        // Cache frontend assets forever (they have unique hashes) to fix ZAP cache warnings
        if (filePath.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
            // No cache for index.html or other roots
            res.setHeader('Cache-Control', 'public, max-age=0');
        }
    }
}));

// Serve Uploads Directory (Local Storage)
// This serves files from backend/uploads at https://api/uploads/filename.jpg
app.use('/uploads', express.static(path.join(path.resolve(), 'uploads')));

// Upload Routes — require auth so this isn't an open pipe into Cloudinary.
app.use('/api/upload', authMiddleware, uploadRoutes);
app.use('/api', invitesRoutes);
app.use('/api', gamesRoutes);

// AI Invitation Generation Route (Free for all hosts to power viral invites)
app.post('/api/events/:id/ai-invite', aiLimiter, authMiddleware, async (req, res) => {
    try {
        const eventId = req.params.id;
        const { tone = 'Standard', theme = 'None' } = req.body;

        // Verify user owns the event
        const eventResult = await query(
            'SELECT title, description, date, location, data FROM events WHERE id = $1 AND user_id = $2',
            [eventId, req.user.id]
        );

        if (eventResult.rows.length === 0) {
            return res.status(403).json({ error: 'Not authorized or event not found' });
        }

        const dbEvent = eventResult.rows[0];
        const eventData = {
            title: dbEvent.title,
            description: dbEvent.description,
            date: dbEvent.date,
            time: dbEvent.data?.time || 'TBD',
            eventType: dbEvent.data?.eventType || 'General',
            venue: { name: dbEvent.location || 'TBD', address: '' }
        };

        console.log(`[AI-INVITE] Processing request for Event ID: ${eventId}, Tone: ${tone}, Theme: ${theme}`);
        console.log(`[AI-INVITE] Event Data constructed:`, JSON.stringify(eventData, null, 2));

        const invitationText = await generateInvitation(eventData, tone, theme);
        console.log(`[AI-INVITE] Successfully generated invitation text length: ${invitationText?.length}`);

        res.json({ invitation: invitationText });
    } catch (error) {
        console.error('[AI-INVITE] Request failed with error:', error);
        res.status(500).json({ error: 'Failed to generate invitation', details: error.message });
    }
});

// AI Task Breakdown Route
app.post('/api/events/:id/tasks/generate', aiLimiter, authMiddleware, requireProTier, async (req, res) => {
    try {
        const eventId = req.params.id;
        const { prompt } = req.body;

        if (!prompt) {
            return res.status(400).json({ error: 'Prompt is required' });
        }

        // Verify user owns or is part of the event
        const eventResult = await query(
            'SELECT title, description, date, location, data FROM events WHERE id = $1 AND user_id = $2',
            [eventId, req.user.id]
        );

        if (eventResult.rows.length === 0) {
            return res.status(403).json({ error: 'Not authorized or event not found' });
        }

        const dbEvent = eventResult.rows[0];
        const eventData = {
            title: dbEvent.title,
            description: dbEvent.description,
            location: dbEvent.location,
            date: dbEvent.date,
            eventType: dbEvent.data?.eventType || 'General'
        };

        const { generateTaskBreakdown } = await import('./services/geminiService.js');
        const tasksResponse = await generateTaskBreakdown(eventData, prompt);

        res.json(tasksResponse);
    } catch (error) {
        console.error('[AI-TASKS] Request failed with error:', error);
        res.status(500).json({ error: 'Failed to generate tasks', details: error.message });
    }
});

// AI Vendor Quote Analyzer Route
app.post('/api/events/:id/vendors/analyze', aiLimiter, authMiddleware, requireProTier, async (req, res) => {
    try {
        const eventId = req.params.id;
        const { quoteText } = req.body;

        if (!quoteText) {
            return res.status(400).json({ error: 'Quote text is required' });
        }

        // Verify user owns or is part of the event
        const eventResult = await query(
            'SELECT title, description, date, location, data FROM events WHERE id = $1 AND user_id = $2',
            [eventId, req.user.id]
        );

        if (eventResult.rows.length === 0) {
            return res.status(403).json({ error: 'Not authorized or event not found' });
        }

        const dbEvent = eventResult.rows[0];
        const eventData = {
            title: dbEvent.title,
            description: dbEvent.description,
            date: dbEvent.date,
            eventType: dbEvent.data?.eventType || 'General'
        };

        const { analyzeQuote } = await import('./services/geminiService.js');
        const quoteResponse = await analyzeQuote(quoteText, eventData);

        res.json(quoteResponse);
    } catch (error) {
        console.error('[AI-QUOTE] Request failed with error:', error);
        res.status(500).json({ error: 'Failed to analyze quote', details: error.message });
    }
});

// AI Image Invitation Generation Route (Upgraded to themed poster renderer)
app.post('/api/events/:id/ai-invite-image', aiLimiter, authMiddleware, async (req, res) => {
    try {
        const eventId = req.params.id;
        const { tone = 'Casual', theme = '' } = req.body || {};

        const eventResult = await query(
            'SELECT id, title, description, date, location, data FROM events WHERE id = $1 AND user_id = $2',
            [eventId, req.user.id]
        );

        if (eventResult.rows.length === 0) {
            return res.status(403).json({ error: 'Not authorized or event not found' });
        }

        const dbEvent = eventResult.rows[0];
        const eventData = {
            title: dbEvent.title,
            description: dbEvent.description,
            date: dbEvent.date,
            time: dbEvent.data?.time || 'TBD',
            eventType: dbEvent.data?.eventType || 'General',
            venue: dbEvent.data?.venue || { name: dbEvent.location || 'TBD', address: '' }
        };

        const inviteData = await generateImageInvitationData(eventData, tone, theme);
        const mergedForPoster = {
            ...dbEvent,
            data: {
                ...(dbEvent.data || {}),
                inviteDesign: {
                    ...(dbEvent.data?.inviteDesign || {}),
                    themeId: inviteData.themeId,
                    supertitle: inviteData.content?.supertitle,
                    headline: inviteData.content?.headline,
                    vibeTag: inviteData.content?.footer,
                },
            },
        };

        const pngBuffer = await renderInviteCardPng(mergedForPoster, { mode: 'poster' });
        const base64Image = `data:image/png;base64,${pngBuffer.toString('base64')}`;
        res.json({ image: base64Image });
    } catch (error) {
        console.error('[AI-IMAGE-INVITE] Request failed with error:', error);
        res.status(500).json({ error: 'Failed to generate visual invitation', details: error.message });
    }
});

// AI Proactive Greeting Route
app.get('/api/ai/proactive-greeting', authMiddleware, requireProTier, async (req, res) => {
    try {
        const userId = req.user.id;

        // Fetch all user events with some basic stats for context
        const eventsResult = await query(
            `SELECT e.id, e.title, e.date, e.data->>'eventType' as "eventType",
                   (SELECT COUNT(*) FROM guests WHERE event_id = e.id) as total_guests,
                   (SELECT COUNT(*) FROM guests WHERE event_id = e.id AND status = 'attending') as attending_guests
             FROM events e WHERE e.user_id = $1 AND (e.date IS NULL OR e.date >= CURRENT_DATE) 
             ORDER BY e.date ASC NULLS LAST LIMIT 3`,
            [userId]
        );

        if (eventsResult.rows.length === 0) {
            return res.json({ greeting: null });
        }

        const { checkProactiveGreeting } = await import('./services/geminiService.js');
        const greeting = await checkProactiveGreeting(eventsResult.rows);

        res.json({ greeting });
    } catch (error) {
        console.error('[AI-PROACTIVE] Error:', error);
        res.status(500).json({ error: 'Failed to check proactive greeting' });
    }
});

// AI Assistant Chatbot Route
app.post('/api/ai/chat', authMiddleware, requireProTier, async (req, res) => {
    try {
        const { message, context } = req.body;

        if (!message) {
            return res.status(400).json({ error: 'Message is required' });
        }

        console.log(`[AI - CHAT] Parsing intent for user message: "${message}"`);
        const intent = await parseUserIntent(message, context);
        console.log(`[AI - CHAT] Parsed Intent: `, intent);

        let result = null;

        const verifyUserOwnsEvent = async (targetEventId) => {
            if (!targetEventId) return false;
            const ownership = await query(
                'SELECT id FROM events WHERE id = $1 AND user_id = $2',
                [targetEventId, req.user.id]
            );
            return ownership.rows.length > 0;
        };

        // Execute action based on parsed intent
        switch (intent.action) {
            case 'ADD_GUESTS': {
                const guestEventId = intent.data?.eventId || context?.eventId;
                if (intent.data?.guests && Array.isArray(intent.data.guests) && guestEventId) {
                    if (!(await verifyUserOwnsEvent(guestEventId))) {
                        return res.status(403).json({ error: 'Not authorized to modify this event' });
                    }
                    const guestsAdded = [];
                    for (const guest of intent.data.guests) {
                        const guestId = uuidv4();
                        const newGuest = await query(
                            'INSERT INTO guests (id, event_id, name, email, phone) VALUES ($1, $2, $3, $4, $5) RETURNING *',
                            [guestId, guestEventId, guest.name, guest.email || null, guest.phone || null]
                        );
                        guestsAdded.push(newGuest.rows[0]);
                    }
                    result = { added: guestsAdded.length, guests: guestsAdded };
                } else if (!guestEventId) {
                    intent.action = 'GENERAL_CHAT';
                    intent.message = "I can add those guests, but you didn't specify which event. Can you tell me which one? (You can say something like 'Add them to my Birthday party').";
                }
                break;
            }

            case 'ADD_EXPENSE': {
                const expenseEventId = intent.data?.eventId || context?.eventId;
                if (intent.data && expenseEventId) {
                    if (!(await verifyUserOwnsEvent(expenseEventId))) {
                        return res.status(403).json({ error: 'Not authorized to modify this event' });
                    }
                    // Make sure budget exists first to avoid foreign key issues
                    await query(
                        'INSERT INTO budgets (id, event_id, total_budget, currency) VALUES ($1, $2, $3, $4) ON CONFLICT (event_id) DO NOTHING',
                        [uuidv4(), expenseEventId, 0, 'USD']
                    );

                    const expenseId = uuidv4();
                    const newExpense = await query(
                        'INSERT INTO expenses (id, event_id, category, description, amount, vendor, paid, date) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *',
                        [expenseId, expenseEventId, intent.data.category || 'Other', intent.data.description, intent.data.amount, null, false, new Date().toISOString().split('T')[0]]
                    );
                    result = newExpense.rows[0];
                } else if (!expenseEventId) {
                    intent.action = 'GENERAL_CHAT';
                    intent.message = "I can add that expense, but which event is it for?";
                }
                break;
            }

            case 'CREATE_EVENT':
                if (intent.data) {
                    const eventId = uuidv4();
                    const eventType = intent.data.eventType || 'General';
                    const newEvent = await query(
                        'INSERT INTO events (id, user_id, title, date, location, description, event_type, country, data) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *',
                        [eventId, req.user.id, intent.data.title, intent.data.date || new Date().toISOString().split('T')[0], intent.data.location || null, intent.data.description || null, eventType, 'US', JSON.stringify({ eventType: eventType })]
                    );
                    result = newEvent.rows[0];

                    // Kick off background auto-population
                    autoPopulateEvent(eventId, req.user.id, intent.data.title, eventType);
                    intent.message = `Event created! 🎉 I have started setting up your customized event Tasks and Gift Registry in the background. They will be ready in a moment.`;
                }
                break;

            case 'UPDATE_EVENT': {
                const updateEventId = intent.data?.eventId || context?.eventId;
                if (intent.data && updateEventId) {
                    if (!(await verifyUserOwnsEvent(updateEventId))) {
                        return res.status(403).json({ error: 'Not authorized to modify this event' });
                    }
                    const updates = [];
                    const values = [];
                    let valIdx = 1;

                    if (intent.data.title) { updates.push(`title = $${valIdx++}`); values.push(intent.data.title); }
                    if (intent.data.date) { updates.push(`date = $${valIdx++}`); values.push(intent.data.date); }
                    if (intent.data.location) { updates.push(`location = $${valIdx++}`); values.push(intent.data.location); }
                    if (intent.data.description) { updates.push(`description = $${valIdx++}`); values.push(intent.data.description); }

                    if (updates.length > 0) {
                        values.push(updateEventId);
                        const idParamIdx = valIdx++;

                        values.push(req.user.id);
                        const userIdParamIdx = valIdx++;

                        const updateQuery = `UPDATE events SET ${updates.join(', ')} WHERE id = $${idParamIdx} AND user_id = $${userIdParamIdx} RETURNING *`;
                        const updatedEvent = await query(updateQuery, values);
                        if (updatedEvent.rows.length > 0) {
                            result = updatedEvent.rows[0];
                        }
                    }
                } else if (!updateEventId) {
                    intent.action = 'GENERAL_CHAT';
                    intent.message = "I can update that event, but which one did you mean?";
                }
                break;
            }

            case 'RSVP_GUEST': {
                const rsvpEventId = intent.data?.eventId || context?.eventId;
                if (intent.data?.guestName && rsvpEventId) {
                    if (!(await verifyUserOwnsEvent(rsvpEventId))) {
                        return res.status(403).json({ error: 'Not authorized to modify this event' });
                    }
                    const guestQuery = await query(
                        'SELECT id FROM guests WHERE event_id = $1 AND name ILIKE $2 LIMIT 1',
                        [rsvpEventId, `%${intent.data.guestName}%`]
                    );

                    if (guestQuery.rows.length > 0) {
                        const guestId = guestQuery.rows[0].id;
                        const status = intent.data.status !== undefined ? intent.data.status : true;

                        await query(
                            'UPDATE guests SET rsvp = $1 WHERE id = $2 AND event_id = $3',
                            [status, guestId, rsvpEventId]
                        );
                        result = { success: true, guestId, status };
                    } else {
                        intent.message = `I couldn't find a guest named ${intent.data.guestName} on the guest list for this event.`;
                        intent.action = 'GENERAL_CHAT';
                    }
                } else if (!rsvpEventId) {
                    intent.action = 'GENERAL_CHAT';
                    intent.message = "I can record that RSVP, but which event is it for?";
                }
                break;
            }

            case 'REMOVE_GUEST': {
                const removeEventId = intent.data?.eventId || context?.eventId;
                if (intent.data?.guestName && removeEventId) {
                    if (!(await verifyUserOwnsEvent(removeEventId))) {
                        return res.status(403).json({ error: 'Not authorized to modify this event' });
                    }
                    const guestQuery = await query(
                        'SELECT id FROM guests WHERE event_id = $1 AND name ILIKE $2 LIMIT 1',
                        [removeEventId, `%${intent.data.guestName}%`]
                    );

                    if (guestQuery.rows.length > 0) {
                        const guestId = guestQuery.rows[0].id;

                        await query(
                            'DELETE FROM guests WHERE id = $1 AND event_id = $2',
                            [guestId, removeEventId]
                        );
                        result = { success: true, deletedGuestId: guestId };
                    } else {
                        intent.message = `I couldn't find a guest named ${intent.data.guestName} to remove.`;
                        intent.action = 'GENERAL_CHAT';
                    }
                } else if (!removeEventId) {
                    intent.action = 'GENERAL_CHAT';
                    intent.message = "I can remove that guest, but which event are they on?";
                }
                break;
            }

            case 'GENERAL_CHAT':
                // Handled natively by the return JSON
                break;

            default:
                console.log(`[AI-CHAT] Unsupported action: ${intent.action}`);
        }

        res.json({
            success: true,
            reply: intent.message,
            action: intent.action,
            data: result
        });

    } catch (error) {
        console.error('[AI-CHAT] Request failed with error:', error);
        res.status(500).json({ error: 'Failed to process AI request', details: error.message });
    }
});

// Serve Digital Asset Links file for Android App Links
app.get('/.well-known/assetlinks.json', (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.sendFile('public/.well-known/assetlinks.json', { root: '.' });
});

// Helper function to normalize phone numbers for matching
// Handles: +919876543210, 919876543210, 9876543210
function normalizePhone(phone) {
    if (!phone) return null;
    const trimmed = phone.trim();
    if (trimmed.startsWith('+')) {
        try {
            return parsePhoneNumberWithError(trimmed).format('E.164');
        } catch (error) {
            console.error('Phone parse error:', error.message);
        }
    }
    // Fallback: strip non-digits, keep last 10
    return trimmed.replace(/\D/g, '').slice(-10);
}

// === HEALTH CHECK ===
app.get('/api/health', async (req, res) => {
    try {
        // Check database connectivity
        await query('SELECT 1');

        res.json({
            status: 'ok',
            database: 'connected',
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        res.status(503).json({
            status: 'error',
            database: 'disconnected',
            error: error.message,
            timestamp: new Date().toISOString()
        });
    }
});

// === AUTH ROUTES ===

app.get('/api/auth/me', authMiddleware, async (req, res) => {
    try {
        const result = await query('SELECT id, name, email, phone, email_verified, profile_picture_url, bio, is_admin, subscription_tier, event_count, sms_credits FROM users WHERE id = $1', [req.user.id]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        const user = result.rows[0];
        res.json({
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                phone: user.phone,
                emailVerified: user.email_verified,
                profilePictureUrl: user.profile_picture_url,
                bio: user.bio,
                is_admin: user.is_admin,
                subscription_tier: user.subscription_tier || 'free',
                event_count: user.event_count || 0,
                sms_credits: user.sms_credits || 0
            }
        });
    } catch (error) {
        console.error('Get current user error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// === SMS USAGE ROUTES ===

// Get current user's SMS usage
app.get('/api/sms/usage', authMiddleware, async (req, res) => {
    try {
        const quota = await checkSMSQuota(req.user.id);
        res.json(quota);
    } catch (error) {
        console.error('Get SMS usage error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Get SMS usage statistics
app.get('/api/sms/stats', authMiddleware, async (req, res) => {
    try {
        const { period = 'month' } = req.query;
        const stats = await getSMSUsageStats(req.user.id, period);
        res.json(stats);
    } catch (error) {
        console.error('Get SMS stats error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Get SMS logs with pagination
app.get('/api/sms/logs', authMiddleware, async (req, res) => {
    try {
        const { page = 1, limit = 20 } = req.query;
        const logs = await getSMSLogs(req.user.id, parseInt(page), parseInt(limit));
        res.json(logs);
    } catch (error) {
        console.error('Get SMS logs error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Email verification endpoint
app.get('/api/auth/verify-email', async (req, res) => {
    try {
        const { token } = req.query;

        if (!token) {
            return res.status(400).json({ error: 'Verification token is required' });
        }

        const result = await query(
            'SELECT * FROM users WHERE verification_token = $1',
            [token]
        );

        if (result.rows.length === 0) {
            return res.status(400).json({ error: 'Invalid verification token' });
        }

        const user = result.rows[0];

        // Check if already verified
        if (user.email_verified) {
            return res.json({ message: 'Email already verified', alreadyVerified: true });
        }

        // Check if token expired
        if (new Date() > new Date(user.verification_token_expires)) {
            return res.status(400).json({ error: 'Verification token has expired' });
        }

        // Mark as verified and clear token
        await query(
            'UPDATE users SET email_verified = $1, verification_token = NULL, verification_token_expires = NULL WHERE id = $2',
            [true, user.id]
        );

        res.json({ message: 'Email verified successfully!', verified: true });
    } catch (error) {
        console.error('Email verification error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Resend verification email
app.post('/api/auth/resend-verification', async (req, res) => {
    try {
        const { email } = req.body;

        if (!email) {
            return res.status(400).json({ error: 'Email is required' });
        }

        const result = await query('SELECT * FROM users WHERE email = $1', [email.toLowerCase().trim()]);

        if (result.rows.length === 0) {
            // Don't reveal if email exists or not
            return res.json({ message: 'If an account exists with this email, a verification email has been sent' });
        }

        const user = result.rows[0];

        if (user.email_verified) {
            return res.json({ message: 'Email is already verified' });
        }

        // Generate new token
        const verificationToken = crypto.randomBytes(32).toString('hex');
        const tokenExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

        await query(
            'UPDATE users SET verification_token = $1, verification_token_expires = $2 WHERE id = $3',
            [verificationToken, tokenExpires, user.id]
        );

        // Send verification email
        try {
            await sendVerificationEmail(user, verificationToken);
        } catch (emailError) {
            console.error('Failed to send verification email:', emailError);
            return res.status(500).json({ error: 'Failed to send verification email' });
        }

        res.json({ message: 'Verification email sent successfully' });
    } catch (error) {
        console.error('Resend verification error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// === OTP AUTH ROUTES ===
import { sendOTP, verifyOTP, isEmailIdentifier } from './services/otpService.js';

/**
 * Normalize a login identifier (email or phone) into the canonical form we
 * store OTPs and users under. Returns { identifier, channel } or { error }.
 */
function normalizeAuthIdentifier(raw) {
    if (!raw || typeof raw !== 'string' || !raw.trim()) {
        return { error: 'Email or phone number is required' };
    }
    const value = raw.trim();

    if (isEmailIdentifier(value)) {
        const emailValidation = validateEmail(value);
        if (!emailValidation.valid) {
            return { error: emailValidation.error || 'Invalid email address' };
        }
        return { identifier: emailValidation.email, channel: 'email' };
    }

    // Phone: default to +91 for bare 10-digit numbers (app's primary region).
    let normalizedPhone = value.replace(/[^\d+]/g, '');
    if (!normalizedPhone.startsWith('+')) {
        const digits = normalizedPhone.replace(/\D/g, '');
        if (digits.length < 10) {
            return { error: 'Invalid phone number' };
        }
        if (digits.length === 10) {
            normalizedPhone = '+91' + digits;
        } else if (digits.startsWith('91')) {
            normalizedPhone = '+' + digits;
        } else {
            normalizedPhone = '+91' + digits;
        }
    }
    return { identifier: normalizedPhone, channel: 'sms' };
}

// Send OTP (passwordless — email or phone)
app.post('/api/auth/send-otp', smsLimiter, async (req, res) => {
    try {
        // Accept `identifier`, or legacy `email` / `phone`.
        const raw = req.body.identifier || req.body.email || req.body.phone;
        const norm = normalizeAuthIdentifier(raw);
        if (norm.error) {
            return res.status(400).json({ error: norm.error });
        }

        const result = await sendOTP(norm.identifier);

        if (!result.success) {
            return res.status(500).json({ error: result.error || 'Failed to send code' });
        }

        res.json({
            success: true,
            message: `Verification code sent via ${norm.channel === 'email' ? 'email' : 'SMS'}`,
            identifier: norm.identifier,
            channel: norm.channel
        });
    } catch (error) {
        console.error('Send OTP error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Verify OTP & Login/Signup (passwordless — email or phone)
app.post('/api/auth/verify-otp', authLimiter, async (req, res) => {
    try {
        const raw = req.body.identifier || req.body.email || req.body.phone;
        const { code, name } = req.body;

        const norm = normalizeAuthIdentifier(raw);
        if (norm.error) {
            return res.status(400).json({ error: norm.error });
        }
        if (!code) {
            return res.status(400).json({ error: 'Verification code is required' });
        }

        const verification = await verifyOTP(norm.identifier, code);
        if (!verification.valid) {
            return res.status(400).json({ error: verification.reason || 'Invalid code' });
        }

        // Find the user by whichever channel they authenticated with.
        let result;
        const canonicalPhone = norm.channel === 'sms' ? normalizePhone(norm.identifier) || norm.identifier : null;
        if (norm.channel === 'email') {
            result = await query('SELECT * FROM users WHERE email = $1', [norm.identifier]);
        } else {
            result = await query(
                `SELECT * FROM users WHERE
                 phone IS NOT NULL AND (
                   phone = $1
                   OR REGEXP_REPLACE(phone, '[^0-9+]', '', 'g') = $1
                   OR (
                     LEFT(TRIM(phone), 1) != '+'
                     AND LENGTH(REGEXP_REPLACE(phone, '[^0-9]', '', 'g')) = 10
                     AND ('+91' || REGEXP_REPLACE(phone, '[^0-9]', '', 'g')) = $1
                   )
                 )`,
                [canonicalPhone]
            );
        }

        let user;
        let isNewUser = false;

        if (result.rows.length > 0) {
            user = result.rows[0];
        } else {
            // Create a new passwordless user. We still store a random password
            // to satisfy the NOT NULL column, but it is never used to log in.
            isNewUser = true;
            const userId = uuidv4();
            const displayName = (name && name.trim()) ? name.trim() : 'Guest';
            const randomPassword = hashPassword(crypto.randomBytes(24).toString('hex'));

            if (norm.channel === 'email') {
                await query(
                    `INSERT INTO users(id, name, email, password, email_verified)
                     VALUES($1, $2, $3, $4, $5)`,
                    [userId, displayName, norm.identifier, randomPassword, true]
                );
                await query('UPDATE guests SET user_id = $1 WHERE email = $2 AND user_id IS NULL', [userId, norm.identifier]);
            } else {
                await query(
                    `INSERT INTO users(id, name, phone, password, email_verified)
                     VALUES($1, $2, $3, $4, $5)`,
                    [userId, displayName, canonicalPhone, randomPassword, true]
                );
                await query(
                    `UPDATE guests SET user_id = $1
                     WHERE user_id IS NULL AND phone IS NOT NULL
                     AND (
                       phone = $2
                       OR REGEXP_REPLACE(phone, '[^0-9+]', '', 'g') = $2
                       OR (
                         LEFT(TRIM(phone), 1) != '+'
                         AND LENGTH(REGEXP_REPLACE(phone, '[^0-9]', '', 'g')) = 10
                         AND ('+91' || REGEXP_REPLACE(phone, '[^0-9]', '', 'g')) = $2
                       )
                     )`,
                    [userId, canonicalPhone]
                );
            }

            const newUserResult = await query('SELECT * FROM users WHERE id = $1', [userId]);
            user = newUserResult.rows[0];
        }

        // If an existing user just verified their email for the first time, mark it.
        if (!isNewUser && norm.channel === 'email' && !user.email_verified) {
            await query('UPDATE users SET email_verified = true WHERE id = $1', [user.id]);
            user.email_verified = true;
        }

        // Optionally set the name for an existing user who never had one.
        if (name && name.trim() && (!user.name || user.name === 'Guest')) {
            await query('UPDATE users SET name = $1 WHERE id = $2', [name.trim(), user.id]);
            user.name = name.trim();
        }

        const token = generateToken(user);
        const userResponse = {
            id: user.id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            emailVerified: user.email_verified,
            is_admin: user.is_admin,
            subscription_tier: user.subscription_tier || 'free',
            event_count: user.event_count || 0,
            sms_credits: user.sms_credits || 0,
            subscription_status: user.subscription_status || 'inactive'
        };

        res.json({ token, user: userResponse, isNewUser });
    } catch (error) {
        console.error('Verify OTP error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Forgot password - Request password reset

// Verify reset token validity
// Redirect /reset-password to app deep link
app.get('/reset-password', (req, res) => {
    const { token } = req.query;

    if (!token || typeof token !== 'string') {
        return res.status(400).send('Missing reset token');
    }

    if (!/^[A-Za-z0-9_-]{16,256}$/.test(token)) {
        return res.status(400).send('Invalid reset token format');
    }

    // Redirect to custom URL scheme that opens the app
    const appDeepLink = `hosteze://reset-password?token=${encodeURIComponent(token)}`;
    const safeHref = appDeepLink.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const safeJsDeepLink = JSON.stringify(appDeepLink);

    // HTML page that redirects to app, with fallback
    res.send(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Reset Password - HostEze</title>
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <style>
                body {
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    min-height: 100vh;
                    margin: 0;
                    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                    color: white;
                    text-align: center;
                    padding: 20px;
                }
                .container {
                    max-width: 400px;
                }
                h1 { font-size: 24px; margin-bottom: 16px; }
                p { font-size: 16px; line-height: 1.6; margin-bottom: 24px; opacity: 0.9; }
                .spinner {
                    border: 3px solid rgba(255,255,255,0.3);
                    border-top: 3px solid white;
                    border-radius: 50%;
                    width: 40px;
                    height: 40px;
                    animation: spin 1s linear infinite;
                    margin: 0 auto 20px;
                }
                @keyframes spin {
                    0% { transform: rotate(0deg); }
                    100% { transform: rotate(360deg); }
                }
                a {
                    color: white;
                    text-decoration: underline;
                }
            </style>
        </head>
        <body>
            <div class="container">
                <div class="spinner"></div>
                <h1>Opening HostEze App...</h1>
                <p>If the app doesn't open automatically, <a href="${safeHref}">click here</a>.</p>
                <p style="font-size: 14px; margin-top: 40px;">
                    Don't have the app? <a href="https://play.google.com/store">Download from Play Store</a>
                </p>
            </div>
            <script>
                // Attempt to open the app
                window.location.href = ${safeJsDeepLink};
                
                // Fallback: if app doesn't open in 2 seconds, show instructions
                setTimeout(() => {
                    document.querySelector('h1').textContent = 'Tap the link above to open HostEze';
                }, 2000);
            </script>
        </body>
        </html>
    `);
});

// Redirect common invite route aliases or typos (e.g. /invithe/:id, /invites/:id, /i/:id) to /invite/:id
app.get(/^\/(invit[a-z]+|i)\/([0-9a-fA-F-]{8,})\/?$/, (req, res, next) => {
    const prefix = req.params[0];
    if (prefix === 'invite') {
        return next();
    }
    const eventId = req.params[1];
    const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    return res.redirect(302, `/invite/${encodeURIComponent(eventId)}${qs}`);
});

// OpenGraph tag interceptor (Serve index.html with rich dynamic OG poster tags)
app.get('/invite/:id', async (req, res, next) => {
    try {
        // Canonicalize human browsers from *.onrender.com to events.hosteze.app so
        // guest cookies & localStorage stay unified on one domain across all party visits!
        const reqHost = String(req.get('host') || '').toLowerCase();
        const ua = String(req.headers['user-agent'] || '');
        const isSocialBot = /whatsapp|facebookexternalhit|twitterbot|slackbot|telegrambot|linkedinbot|discordbot/i.test(ua);
        if (
            process.env.NODE_ENV === 'production' &&
            reqHost.endsWith('.onrender.com') &&
            !isSocialBot
        ) {
            const qs = req.originalUrl.includes('?')
                ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
                : '';
            return res.redirect(302, `https://events.hosteze.app/invite/${encodeURIComponent(req.params.id)}${qs}`);
        }

        const eventId = req.params.id;

        const eventResult = await query(
            'SELECT title, date, location, description, cover_image_url, data FROM events WHERE id = $1',
            [eventId]
        );

        if (eventResult.rows.length === 0) {
            return next();
        }

        const event = eventResult.rows[0];
        const candidatePaths = [
            frontendPath ? path.join(frontendPath, 'index.html') : null,
            path.join(path.resolve(), '..', 'frontend', 'dist', 'index.html'),
            path.join(path.resolve(), '..', 'frontend', 'index.html'),
        ].filter(Boolean);

        const indexPath = candidatePaths.find((p) => fs.existsSync(p));
        if (!indexPath) {
            console.warn('index.html not found, falling back to next() middleware');
            return next();
        }

        const html = fs.readFileSync(indexPath, 'utf-8');
        const $ = cheerio.load(html);

        const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
        const host = req.get('host') || 'events.hosteze.app';
        const origin = process.env.PUBLIC_APP_URL
            ? process.env.PUBLIC_APP_URL.replace(/\/$/, '')
            : `${proto}://${host}`;

        const design = event.data?.inviteDesign || {};
        const dateSnippet = event.date
            ? new Date(event.date).toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
              })
            : null;
        const cleanLocation = event.location
            ? event.location
                  .split(',')
                  .map((p) => p.trim())
                  .filter((p, i, arr) => p && (i === 0 || p.toLowerCase() !== arr[i - 1].toLowerCase()))
                  .join(', ')
            : null;
        const detailsPrefix = [dateSnippet, cleanLocation].filter(Boolean).join(' • ');
        const title = `✨ ${design.headline || event.title || "You're Invited!"}`;
        const description = [
            detailsPrefix,
            design.message || event.description || 'Tap to RSVP in 10 seconds & get your QR entry pass.',
        ]
            .filter(Boolean)
            .join(' — ')
            .slice(0, 220);

        const versionParam = design.updatedAt
            ? `?v=${encodeURIComponent(design.updatedAt)}`
            : '?v=1';
        const isExternalCover =
            typeof event.cover_image_url === 'string' &&
            /^https?:\/\//.test(event.cover_image_url) &&
            !event.cover_image_url.includes('/og-card.png');
        const imageUrl = isExternalCover
            ? event.cover_image_url
            : `${origin}/api/public/events/${encodeURIComponent(eventId)}/og-card.png${versionParam}`;
        const url = `${origin}/invite/${encodeURIComponent(eventId)}`;

        const metaTags = [
            ['property', 'og:type', 'website'],
            ['property', 'og:site_name', 'HostEze'],
            ['property', 'og:title', title],
            ['property', 'og:description', description],
            ['property', 'og:image', imageUrl],
            ['property', 'og:image:secure_url', imageUrl],
            ['property', 'og:image:type', 'image/png'],
            ['property', 'og:image:width', '1200'],
            ['property', 'og:image:height', '630'],
            ['property', 'og:url', url],
            ['name', 'twitter:card', 'summary_large_image'],
            ['name', 'twitter:title', title],
            ['name', 'twitter:description', description],
            ['name', 'twitter:image', imageUrl],
        ];
        for (const [keyAttr, keyVal, contentVal] of metaTags) {
            $('head').append($('<meta>').attr(keyAttr, keyVal).attr('content', String(contentVal)));
        }

        res.send($.html());
    } catch (error) {
        console.error('OpenGraph intercept error:', error);
        next();
    }
});

// Verify reset token

// Reset password with token

// === USER PROFILE ROUTES ===

// Get current user's profile
app.get('/api/users/profile', authMiddleware, async (req, res) => {
    try {
        const result = await query(
            'SELECT id, name, email, phone, profile_picture_url, bio, email_verified, created_at, updated_at, subscription_tier, event_count, sms_credits FROM users WHERE id = $1',
            [req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        const user = result.rows[0];
        res.json({
            id: user.id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            profilePictureUrl: user.profile_picture_url,
            bio: user.bio,
            emailVerified: user.email_verified,
            createdAt: user.created_at,
            updatedAt: user.updated_at,
            subscription_tier: user.subscription_tier || 'free',
            event_count: user.event_count || 0,
            sms_credits: user.sms_credits || 0
        });
    } catch (error) {
        console.error('Get profile error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Update user profile
app.patch('/api/users/profile', authMiddleware, async (req, res) => {
    try {
        const { name, phone, bio, profilePictureUrl } = req.body;

        // Validate inputs
        if (name && (!name.trim() || name.trim().length < 2)) {
            return res.status(400).json({ error: 'Name must be at least 2 characters' });
        }

        if (phone && phone.trim()) {
            const cleanPhone = phone.replace(/\D/g, '');
            // Accept either 10 digits (legacy) or 12+ digits (with country code like +91)
            if (cleanPhone.length < 10 || cleanPhone.length > 15) {
                return res.status(400).json({ error: 'Please enter a valid phone number' });
            }

            // Check if phone is already used by another user
            const existingPhone = await query(
                'SELECT id FROM users WHERE phone = $1 AND id != $2',
                [phone.trim(), req.user.id]
            );
            if (existingPhone.rows.length > 0) {
                return res.status(400).json({ error: 'Phone number already in use' });
            }
        }

        if (bio && bio.length > 500) {
            return res.status(400).json({ error: 'Bio must be less than 500 characters' });
        }

        // Build update query dynamically
        const updates = [];
        const values = [];
        let paramCount = 1;

        if (name !== undefined) {
            updates.push(`name = $${paramCount++} `);
            values.push(typeof name === 'string' ? name.trim() : name);
        }
        if (phone !== undefined) {
            const trimmedPhone = typeof phone === 'string' ? phone.trim() || null : null;
            if (!trimmedPhone && !req.user.email) {
                return res.status(400).json({
                    error: 'Phone number cannot be removed when no email address is linked to your account.',
                });
            }
            const normalizedProfilePhone = trimmedPhone ? normalizePhone(trimmedPhone) || trimmedPhone : null;
            updates.push(`phone = $${paramCount++} `);
            values.push(normalizedProfilePhone);
        }
        if (bio !== undefined) {
            updates.push(`bio = $${paramCount++} `);
            values.push(typeof bio === 'string' ? bio.trim() || null : null);
        }
        if (profilePictureUrl !== undefined) {
            updates.push(`profile_picture_url = $${paramCount++} `);
            values.push(profilePictureUrl || null);
        }

        if (updates.length === 0) {
            return res.status(400).json({ error: 'No fields to update' });
        }

        values.push(req.user.id);

        const result = await query(
            `UPDATE users 
             SET ${updates.join(', ')}
             WHERE id = $${paramCount}
             RETURNING id, name, email, phone, profile_picture_url, bio, email_verified, created_at, updated_at`,
            values
        );

        const user = result.rows[0];

        // RETROACTIVE SYNC: Link previous guest records that have matching new phone/email
        if (phone) {
            const normalizedUserPhone = normalizePhone(phone);
            await query(
                `UPDATE guests SET user_id = $1 
                 WHERE user_id IS NULL 
                 AND phone IS NOT NULL 
                 AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 8) = $2`,
                (() => { const l8 = normalizedUserPhone ? normalizedUserPhone.replace(/\D/g, '').slice(-8) : null; return [req.user.id, l8]; })()
            );
        }
        if (user.email) {
            await query(
                `UPDATE guests SET user_id = $1 WHERE LOWER(email) = LOWER($2) AND user_id IS NULL`,
                [req.user.id, user.email]
            );
        }

        res.json({
            id: user.id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            profilePictureUrl: user.profile_picture_url,
            bio: user.bio,
            emailVerified: user.email_verified,
            createdAt: user.created_at,
            updatedAt: user.updated_at
        });
    } catch (error) {
        console.error('Update profile error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Change password

// === EVENT ROUTES ===
app.get('/api/events', authMiddleware, async (req, res) => {
    try {
        // Get events created by the user
        const createdEvents = await query(
            `SELECT e.*, u.name as user_name,
            (SELECT json_agg(g.*) FROM (SELECT * FROM guests WHERE event_id = e.id ORDER BY added_at DESC LIMIT 500) g) as guests,
    'organizer' as role
             FROM events e 
             LEFT JOIN users u ON e.user_id = u.id
             WHERE e.user_id = $1 
             ORDER BY e.created_at DESC
             LIMIT 100`,
            [req.user.id]
        );

        // Get events where user is invited as a guest (but NOT the organizer)
        const invitedEvents = await query(
            `SELECT e.*, u.name as user_name,
    (SELECT json_agg(g.*) FROM (SELECT * FROM guests WHERE event_id = e.id ORDER BY added_at DESC LIMIT 500) g) as guests,
        'guest' as role,
        g.id as guest_id,
        g.rsvp,
        g.attended
             FROM events e
             LEFT JOIN users u ON e.user_id = u.id
             JOIN guests g ON g.event_id = e.id
             WHERE g.user_id = $1 AND e.user_id != $1
             ORDER BY e.date DESC
             LIMIT 100`,
            [req.user.id]
        );

        console.log('📊 Events query for user:', req.user.id, req.user.email || req.user.phone);
        console.log('  ✅ Created (organizer):', createdEvents.rows.length, createdEvents.rows.map(e => e.title));
        console.log('  👥 Invited (guest):', invitedEvents.rows.length, invitedEvents.rows.map(e => e.title));

        // Merge created and invited events
        const allEvents = [...createdEvents.rows, ...invitedEvents.rows];

        // Merge data column into each event while protecting host & guest PII for non-organizers
        const events = allEvents.map(event => {
            const { data, role: rawRole, ...eventFields } = event;
            const eventData = data || {};
            const isManager =
                rawRole === 'organizer' ||
                canUserManageEvent({ ...eventFields, data: eventData }, req.user);
            const effectiveRole = isManager ? 'organizer' : rawRole;
            const rawGuests = Array.isArray(event.guests) ? event.guests : [];

            if (isManager || eventFields.event_type === 'shared') {
                return {
                    ...eventFields,
                    ...eventData,
                    role: effectiveRole,
                    guests: rawGuests,
                };
            }

            // Regular invited guest on a host event: return only public event fields + own guest row
            const safeGuests = rawGuests
                .filter((g) => g && String(g.user_id) === String(req.user.id))
                .map((g) => ({
                    id: g.id,
                    name: g.name,
                    rsvp: g.rsvp,
                    rsvp_status: g.rsvp_status,
                    expected_party_size: g.expected_party_size,
                    attended: g.attended,
                }));

            return {
                id: eventFields.id,
                title: eventFields.title,
                date: eventFields.date,
                time: eventData.time || null,
                location: eventFields.location,
                description: eventFields.description,
                country: eventFields.country,
                cover_image_url: eventFields.cover_image_url,
                user_name: eventFields.user_name,
                venue: eventData.venue || null,
                inviteDesign: eventData.inviteDesign || {},
                role: 'guest',
                guest_id: eventFields.guest_id,
                rsvp: eventFields.rsvp,
                attended: eventFields.attended,
                guests: safeGuests,
            };
        });

        res.json(events);
    } catch (error) {
        console.error('Get events error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

app.post('/api/events', authMiddleware, async (req, res) => {
    try {
        const { title, date, location, description, eventType, country, venue, ...extraData } = req.body;
        const eventId = uuidv4();

        // Convert empty strings to null for optional fields
        const eventDate = date && date.trim() !== '' ? date : null;
        let eventLocation = location && location.trim() !== '' ? location : null;
        const eventDescription = description && description.trim() !== '' ? description : null;
        const eventTypeValue = eventType || 'host'; // Default to 'host' if not provided
        const eventCountry = country || 'US';

        if (venue && (venue.address || venue.name)) {
            if (venue.name && venue.address && venue.name !== venue.address) {
                eventLocation = `${venue.name}, ${venue.address}`;
            } else {
                eventLocation = venue.name || venue.address;
            }
        }
        if (venue) extraData.venue = venue;

        // Check event limits for Free tier
        const userResult = await query('SELECT subscription_tier, name FROM users WHERE id = $1', [req.user.id]);
        const userTier = userResult.rows[0]?.subscription_tier || 'free';
        const userName = userResult.rows[0]?.name;

        // Free-plan event cap. Configurable via FREE_EVENT_LIMIT; 0 / unset
        // disables it (the default during the core-loop market test, so repeat
        // hosts aren't paywalled while we learn whether they come back).
        const freeEventLimit = parseInt(process.env.FREE_EVENT_LIMIT || '0', 10);
        if (freeEventLimit > 0 && userTier === 'free' && eventTypeValue === 'host') {
            // Count only 'host' events for the limit
            const countResult = await query("SELECT COUNT(*) FROM events WHERE user_id = $1 AND event_type = 'host'", [req.user.id]);
            const currentCount = parseInt(countResult.rows[0].count);

            if (currentCount >= freeEventLimit) {
                return res.status(403).json({
                    error: 'Free limit reached',
                    code: 'LIMIT_REACHED',
                    limit: freeEventLimit,
                    message: `You have reached the limit of ${freeEventLimit} hosted events on the Free plan. Delete an old event or upgrade to Pro to create more.`
                });
            }
        }

        await query(
            'INSERT INTO events (id, user_id, title, date, location, description, event_type, country, data) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
            [eventId, req.user.id, title, eventDate, eventLocation, eventDescription, eventTypeValue, eventCountry, JSON.stringify(extraData)]
        );

        // Update event count cache only for hosted events
        if (eventTypeValue === 'host') {
            await query('UPDATE users SET event_count = event_count + 1 WHERE id = $1', [req.user.id]);
        }

        const event = {
            id: eventId,
            user_id: req.user.id,
            user_name: userName,
            title,
            date: eventDate,
            location: eventLocation,
            description: eventDescription,
            event_type: eventTypeValue,
            country: eventCountry,
            guests: [],
            ...extraData
        };

        res.json(event);
    } catch (error) {
        console.error('Create event error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

app.put('/api/events/:id', authMiddleware, async (req, res) => {
    try {
        const existingRes = await query('SELECT * FROM events WHERE id = $1', [req.params.id]);
        if (existingRes.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }
        const existingEvent = existingRes.rows[0];
        if (!canUserManageEvent(existingEvent, req.user)) {
            return res.status(403).json({ error: 'Not authorized to edit this event' });
        }

        // Do not overwrite guests array or stale inviteDesign/quota counters from spread frontend state
        const {
            title,
            date,
            location,
            description,
            country,
            venue,
            guests: _ignoredGuests,
            inviteDesign: _ignoredDesign,
            aiArtUsed: _ignoredArtQuota,
            aiTriviaUsed: _ignoredTriviaQuota,
            ...extraData
        } = req.body;

        let finalLocation = location;
        if (venue) {
            const vName = (venue.name || '').trim();
            const vAddr = (venue.address || '').trim();
            if (vName && vAddr) {
                finalLocation = vAddr.toLowerCase().startsWith(vName.toLowerCase())
                    ? vAddr
                    : `${vName}, ${vAddr}`;
            } else if (vName || vAddr) {
                finalLocation = vName || vAddr;
            }
            extraData.venue = venue;
        }

        const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
        const host = req.get('host') || 'events.hosteze.app';
        const origin = process.env.PUBLIC_APP_URL
            ? process.env.PUBLIC_APP_URL.replace(/\/$/, '')
            : `${proto}://${host}`;
        const existingCover = existingEvent.cover_image_url || '';
        const shouldRefreshOgCover = !existingCover || existingCover.includes('/og-card.png');
        const refreshedCoverUrl = shouldRefreshOgCover
            ? `${origin}/api/public/events/${encodeURIComponent(req.params.id)}/og-card.png?v=${Date.now()}`
            : existingCover;

        try {
            await query(
                `UPDATE events
                 SET title = $1,
                     date = $2,
                     location = $3,
                     description = $4,
                     country = COALESCE($5, country),
                     cover_image_url = $7,
                     data = COALESCE(data, '{}'::jsonb) || $6::jsonb
                 WHERE id = $8`,
                [
                    title,
                    date || null,
                    finalLocation || null,
                    description || null,
                    country || null,
                    JSON.stringify(extraData),
                    refreshedCoverUrl,
                    req.params.id,
                ]
            );
        } catch (colErr) {
            await query(
                `UPDATE events
                 SET title = $1,
                     date = $2,
                     location = $3,
                     description = $4,
                     country = COALESCE($5, country),
                     data = COALESCE(data, '{}'::jsonb) || $6::jsonb
                 WHERE id = $7`,
                [
                    title,
                    date || null,
                    finalLocation || null,
                    description || null,
                    country || null,
                    JSON.stringify(extraData),
                    req.params.id,
                ]
            );
        }

        res.json({ success: true, location: finalLocation || null, cover_image_url: refreshedCoverUrl });
    } catch (error) {
        console.error('Update event error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

app.delete('/api/events/:id', authMiddleware, async (req, res) => {
    try {
        const deleteResult = await query(
            'DELETE FROM events WHERE id = $1 AND user_id = $2 RETURNING event_type',
            [req.params.id, req.user.id]
        );

        if (deleteResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found or unauthorized' });
        }

        const deletedType = deleteResult.rows[0].event_type;
        if (deletedType === 'host' || !deletedType) {
            await query('UPDATE users SET event_count = GREATEST(0, event_count - 1) WHERE id = $1', [req.user.id]);
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Delete event error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// === NOTIFICATION ROUTES ===

// Register device token
app.post('/api/notifications/register-device', authMiddleware, async (req, res) => {
    try {
        const { playerId, platform } = req.body;

        if (!playerId) {
            return res.status(400).json({ error: 'Player ID is required' });
        }

        if (!platform || !['android', 'ios', 'web'].includes(platform)) {
            return res.status(400).json({ error: 'Valid platform is required (android/ios/web)' });
        }

        await registerDeviceToken(req.user.id, playerId, platform);

        res.json({ success: true, message: 'Device registered successfully' });
    } catch (error) {
        console.error('Register device error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Remove device token
app.delete('/api/notifications/device/:playerId', authMiddleware, async (req, res) => {
    try {
        await removeDeviceToken(req.params.playerId);
        res.json({ success: true, message: 'Device removed successfully' });
    } catch (error) {
        console.error('Remove device error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Get user's notifications (paginated)
app.get('/api/notifications', authMiddleware, async (req, res) => {
    try {
        const { limit = 20, offset = 0, unreadOnly = 'false' } = req.query;

        let sqlQuery = `
            SELECT id, type, title, body, data, read, created_at
            FROM notifications
            WHERE user_id = $1
    `;

        if (unreadOnly === 'true') {
            sqlQuery += ' AND read = FALSE';
        }

        sqlQuery += ' ORDER BY created_at DESC LIMIT $2 OFFSET $3';

        const result = await query(sqlQuery, [req.user.id, limit, offset]);

        res.json({
            notifications: result.rows,
            hasMore: result.rows.length === parseInt(limit)
        });
    } catch (error) {
        console.error('Get notifications error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Get unread notification count
app.get('/api/notifications/unread-count', authMiddleware, async (req, res) => {
    try {
        const count = await getUnreadCount(req.user.id);
        res.json({ count });
    } catch (error) {
        console.error('Get unread count error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Mark notification as read
app.patch('/api/notifications/:id/read', authMiddleware, async (req, res) => {
    try {
        const result = await query(
            'UPDATE notifications SET read = TRUE WHERE id = $1 AND user_id = $2 RETURNING *',
            [req.params.id, req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Notification not found' });
        }

        res.json({ success: true, notification: result.rows[0] });
    } catch (error) {
        console.error('Mark as read error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Mark all notifications as read
app.patch('/api/notifications/mark-all-read', authMiddleware, async (req, res) => {
    try {
        await query(
            'UPDATE notifications SET read = TRUE WHERE user_id = $1 AND read = FALSE',
            [req.user.id]
        );

        res.json({ success: true, message: 'All notifications marked as read' });
    } catch (error) {
        console.error('Mark all as read error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Delete notification
app.delete('/api/notifications/:id', authMiddleware, async (req, res) => {
    try {
        const result = await query(
            'DELETE FROM notifications WHERE id = $1 AND user_id = $2 RETURNING id',
            [req.params.id, req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Notification not found' });
        }

        res.json({ success: true, message: 'Notification deleted' });
    } catch (error) {
        console.error('Delete notification error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// === GUEST ROUTES ===
app.post('/api/events/:eventId/guests', authMiddleware, async (req, res) => {
    try {
        const { name, email, phone } = req.body;
        const guestId = uuidv4();

        // Verify event access - user must be owner OR participant (for shared events)
        const eventCheck = await query(
            `SELECT e.id, e.event_type FROM events e
             WHERE e.id = $1 AND(
        e.user_id = $2 
                 OR EXISTS(
            SELECT 1 FROM guests g 
                     WHERE g.event_id = e.id 
                     AND g.user_id = $2
        )
    )`,
            [req.params.eventId, req.user.id]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        // Check guest limits for Free tier (configurable via FREE_GUEST_LIMIT; 0/unset = disabled while Pro is off)
        const freeGuestLimit = parseInt(process.env.FREE_GUEST_LIMIT || '0', 10);
        if (freeGuestLimit > 0) {
            const userResult = await query('SELECT subscription_tier FROM users WHERE id = $1', [req.user.id]);
            const userTier = userResult.rows[0]?.subscription_tier || 'free';

            if (userTier === 'free') {
                const countResult = await query('SELECT COUNT(*) FROM guests WHERE event_id = $1', [req.params.eventId]);
                const currentCount = parseInt(countResult.rows[0].count, 10);

                if (currentCount >= freeGuestLimit) {
                    return res.status(403).json({
                        error: 'Free limit reached',
                        code: 'LIMIT_REACHED',
                        limit: freeGuestLimit,
                        message: `You have reached the limit of ${freeGuestLimit} guests per event.`
                    });
                }
            }
        }

        // Check for duplicate guest (by phone or email)
        // Only check if we have actual phone or email to check against
        const hasPhone = phone && phone.trim().length > 0;
        const hasEmail = email && email.trim().length > 0;

        if (hasPhone || hasEmail) {
            let duplicateName = null;

            // Check phone duplicate
            if (hasPhone) {
                const normalizedPhone = phone.replace(/[\s\-\+]/g, '');
                const phoneCheck = await query(
                    `SELECT g.name FROM guests g 
                     WHERE g.event_id = $1 
                     AND g.phone IS NOT NULL 
                     AND g.phone != ''
                     AND REPLACE(REPLACE(REPLACE(g.phone, ' ', ''), '-', ''), '+', '') = $2
                     LIMIT 1`,
                    [req.params.eventId, normalizedPhone]
                );
                if (phoneCheck.rows.length > 0) {
                    duplicateName = phoneCheck.rows[0].name;
                }
            }

            // Check email duplicate (only if phone didn't find duplicate)
            if (!duplicateName && hasEmail) {
                const emailCheck = await query(
                    `SELECT g.name FROM guests g 
                     WHERE g.event_id = $1 
                     AND g.email IS NOT NULL 
                     AND g.email != ''
                     AND g.email = $2
                     LIMIT 1`,
                    [req.params.eventId, email]
                );
                if (emailCheck.rows.length > 0) {
                    duplicateName = emailCheck.rows[0].name;
                }
            }

            if (duplicateName) {
                return res.status(400).json({
                    error: `Already invited: ${duplicateName} `,
                    duplicate: true
                });
            }
        }

        await query(
            'INSERT INTO guests (id, event_id, name, email, phone) VALUES ($1, $2, $3, $4, $5)',
            [guestId, req.params.eventId, name, email || null, phone || null]
        );

        // Auto-link to existing user if phone or email matches
        let linkedUserId = null;
        if (phone) {
            const normalized = normalizePhone(phone);
            if (normalized) {
                const userByPhone = await query(
                    `SELECT id FROM users WHERE 
                     phone IS NOT NULL AND id != $2 AND
                     RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 8) = $1
                     ORDER BY created_at DESC LIMIT 1`,
                    [normalized ? normalized.replace(/\D/g, '').slice(-8) : null, req.user.id]
                );
                if (userByPhone.rows.length > 0) {
                    linkedUserId = userByPhone.rows[0].id;
                }
            }
        }
        if (!linkedUserId && email) {
            const userByEmail = await query(
                'SELECT id FROM users WHERE email = $1 AND id != $2 ORDER BY created_at DESC LIMIT 1',
                [email, req.user.id]
            );
            if (userByEmail.rows.length > 0) {
                linkedUserId = userByEmail.rows[0].id;
            }
        }

        // Update guest with user_id if found
        if (linkedUserId) {
            await query(
                'UPDATE guests SET user_id = $1 WHERE id = $2',
                [linkedUserId, guestId]
            );

            // Send notification to the guest if they have a user account
            try {
                // Get event details for notification
                const eventResult = await query(
                    'SELECT title FROM events WHERE id = $1',
                    [req.params.eventId]
                );

                if (eventResult.rows.length > 0) {
                    const eventTitle = eventResult.rows[0].title;

                    await sendNotificationToUser(linkedUserId, {
                        type: 'guest_added',
                        title: 'New Event Invitation',
                        body: `You've been added to ${eventTitle}`,
                        data: {
                            eventId: req.params.eventId,
                            eventTitle: eventTitle
                        }
                    });

                    console.log(`📨 Notification sent to user ${linkedUserId} for event ${eventTitle}`);
                }
            } catch (notifError) {
                // Don't fail the request if notification fails
                console.error('Failed to send notification:', notifError);
            }
        }

        // Auto-save to user's contact library
        let contactId = null;
        try {
            console.log('🔍 AUTO-SAVE: Starting auto-save to contacts for user:', req.user.id);
            console.log('🔍 AUTO-SAVE: Guest data:', { name, phone, email });

            // Check if contact already exists (by phone or email)
            const existingContact = await query(
                `SELECT id FROM user_contacts 
                 WHERE user_id = $1 
                 AND ((phone IS NOT NULL AND phone = $2) OR (email IS NOT NULL AND email = $3))
                 LIMIT 1`,
                [req.user.id, phone || null, email || null]
            );

            console.log('🔍 AUTO-SAVE: Existing contact check result:', existingContact.rows);

            if (existingContact.rows.length > 0) {
                // Contact exists, just link it
                contactId = existingContact.rows[0].id;
                console.log('✅ AUTO-SAVE: Found existing contact, ID:', contactId);
            } else {
                // Create new contact
                console.log('🔍 AUTO-SAVE: Creating new contact...');
                const contactResult = await query(
                    `INSERT INTO user_contacts (user_id, name, phone, email)
                     VALUES ($1, $2, $3, $4)
                     RETURNING id`,
                    [req.user.id, name, phone || null, email || null]
                );

                if (contactResult.rows.length > 0) {
                    contactId = contactResult.rows[0].id;
                    console.log('✅ AUTO-SAVE: Created new contact, ID:', contactId);
                }
            }

            // Link the guest to the contact
            if (contactId) {
                console.log('🔍 AUTO-SAVE: Linking guest to contact...', { guestId, contactId });
                await query(
                    'UPDATE guests SET contact_id = $1 WHERE id = $2',
                    [contactId, guestId]
                );
                console.log('✅ AUTO-SAVE: Successfully linked guest to contact!');
            } else {
                console.log('⚠️ AUTO-SAVE: No contactId found, skipping link');
            }
        } catch (contactError) {
            // Don't fail guest addition if contact save fails
            console.error('❌ AUTO-SAVE ERROR: Failed to save to contact library:', contactError);
        }

        const guest = { id: guestId, name, email, phone, rsvp: null, attended: false, attended_count: 0 };
        res.json(guest);
    } catch (error) {
        console.error('Add guest error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});


app.post('/api/events/:eventId/guests/bulk', authMiddleware, async (req, res) => {
    try {
        const { guests } = req.body;

        // Verify event access - user must be owner OR participant (for shared events)
        const eventCheck = await query(
            `SELECT e.id, e.event_type FROM events e
             WHERE e.id = $1 AND (
                 e.user_id = $2 
                 OR EXISTS (
                     SELECT 1 FROM guests g 
                     WHERE g.event_id = e.id 
                     AND g.user_id = $2
                 )
             )`,
            [req.params.eventId, req.user.id]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        // Check guest limits for Free tier (configurable via FREE_GUEST_LIMIT; 0/unset = disabled while Pro is off)
        const freeGuestLimit = parseInt(process.env.FREE_GUEST_LIMIT || '0', 10);
        if (freeGuestLimit > 0) {
            const userResult = await query('SELECT subscription_tier FROM users WHERE id = $1', [req.user.id]);
            const userTier = userResult.rows[0]?.subscription_tier || 'free';

            if (userTier === 'free') {
                const countResult = await query('SELECT COUNT(*) FROM guests WHERE event_id = $1', [req.params.eventId]);
                const currentCount = parseInt(countResult.rows[0].count, 10);

                if (currentCount + guests.length > freeGuestLimit) {
                    const remaining = Math.max(0, freeGuestLimit - currentCount);
                    return res.status(403).json({
                        error: 'Free limit reached',
                        code: 'LIMIT_REACHED',
                        limit: freeGuestLimit,
                        current: currentCount,
                        remaining: remaining,
                        message: `You can only add ${remaining} more guests to this event.`
                    });
                }
            }
        }

        const addedGuests = [];
        const skippedGuests = [];

        for (const guest of guests) {
            // Check for duplicate
            const hasPhone = guest.phone && guest.phone.trim().length > 0;
            const hasEmail = guest.email && guest.email.trim().length > 0;

            if (hasPhone || hasEmail) {
                const normalizedPhone = hasPhone ? guest.phone.replace(/[\s\-\+]/g, '') : null;
                const duplicateCheck = await query(
                    `SELECT g.name FROM guests g 
                     WHERE g.event_id = $1 
                     AND (
                         ($2::text IS NOT NULL AND $2 != '' AND g.phone IS NOT NULL AND g.phone != '' AND REPLACE(REPLACE(REPLACE(g.phone, ' ', ''), '-', ''), '+', '') = $2)
                         OR ($3::text IS NOT NULL AND $3 != '' AND g.email IS NOT NULL AND g.email != '' AND g.email = $3)
                     )
                     LIMIT 1`,
                    [req.params.eventId, normalizedPhone, guest.email]
                );

                if (duplicateCheck.rows.length > 0) {
                    skippedGuests.push({ name: guest.name, reason: `Already invited: ${duplicateCheck.rows[0].name}` });
                    continue;
                }
            }

            const guestId = uuidv4();
            await query(
                'INSERT INTO guests (id, event_id, name, email, phone) VALUES ($1, $2, $3, $4, $5)',
                [guestId, req.params.eventId, guest.name, guest.email || null, guest.phone || null]
            );

            // Auto-link to existing user
            let linkedUserId = null;
            if (guest.phone) {
                const normalized = normalizePhone(guest.phone);
                if (normalized) {
                    const userByPhone = await query(
                        `SELECT id FROM users WHERE 
                         phone IS NOT NULL AND id != $2 AND
                         RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 8) = $1
                         ORDER BY created_at DESC LIMIT 1`,
                        [normalized ? normalized.replace(/\D/g, '').slice(-8) : null, req.user.id]
                    );
                    if (userByPhone.rows.length > 0) {
                        linkedUserId = userByPhone.rows[0].id;
                    }
                }
            }
            if (!linkedUserId && guest.email) {
                const userByEmail = await query(
                    'SELECT id FROM users WHERE email = $1 AND id != $2 ORDER BY created_at DESC LIMIT 1',
                    [guest.email, req.user.id]
                );
                if (userByEmail.rows.length > 0) {
                    linkedUserId = userByEmail.rows[0].id;
                }
            }
            if (linkedUserId) {
                await query(
                    'UPDATE guests SET user_id = $1 WHERE id = $2',
                    [linkedUserId, guestId]
                );
            }

            // Auto-save to user's contact library
            let contactId = null;
            try {
                // Check if contact already exists (by phone or email)
                const existingContact = await query(
                    `SELECT id FROM user_contacts 
                     WHERE user_id = $1 
                     AND ((phone IS NOT NULL AND phone = $2) OR (email IS NOT NULL AND email = $3))
                     LIMIT 1`,
                    [req.user.id, guest.phone || null, guest.email || null]
                );

                if (existingContact.rows.length > 0) {
                    // Contact exists, just link it
                    contactId = existingContact.rows[0].id;
                } else {
                    // Create new contact
                    const contactResult = await query(
                        `INSERT INTO user_contacts (user_id, name, phone, email)
                         VALUES ($1, $2, $3, $4)
                         RETURNING id`,
                        [req.user.id, guest.name, guest.phone || null, guest.email || null]
                    );

                    if (contactResult.rows.length > 0) {
                        contactId = contactResult.rows[0].id;
                    }
                }

                // Link the guest to the contact
                if (contactId) {
                    await query(
                        'UPDATE guests SET contact_id = $1 WHERE id = $2',
                        [contactId, guestId]
                    );
                }
            } catch (contactError) {
                // Don't fail guest addition if contact save fails
                console.error('Contact auto-save error:', contactError);
            }

            addedGuests.push({ id: guestId, ...guest, rsvp: null, attended: false, attended_count: 0 });
        }

        res.json({
            added: addedGuests,
            skipped: skippedGuests,
            message: skippedGuests.length > 0 ? `${addedGuests.length} added, ${skippedGuests.length} skipped (duplicates)` : undefined
        });
    } catch (error) {
        console.error('Bulk add guests error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Invite entire contact group to event
app.post('/api/events/:eventId/invite-group/:groupId', authMiddleware, async (req, res) => {
    try {
        const { eventId, groupId } = req.params;
        const userId = req.user.id;

        // Verify event ownership
        const eventCheck = await query(
            'SELECT id FROM events WHERE id = $1 AND user_id = $2',
            [eventId, userId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        // Verify group ownership
        const groupCheck = await query(
            'SELECT id, name FROM contact_groups WHERE id = $1 AND user_id = $2',
            [groupId, userId]
        );

        if (groupCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Group not found' });
        }

        const groupName = groupCheck.rows[0].name;

        // Get all contacts in the group
        const groupMembers = await query(
            `SELECT uc.* 
            FROM user_contacts uc
            INNER JOIN contact_group_members cgm ON cgm.contact_id = uc.id
            WHERE cgm.group_id = $1`,
            [groupId]
        );

        const addedGuests = [];
        const skippedGuests = [];

        for (const contact of groupMembers.rows) {
            // Check if already invited
            const hasPhone = contact.phone && contact.phone.trim().length > 0;
            const hasEmail = contact.email && contact.email.trim().length > 0;

            if (hasPhone || hasEmail) {
                const normalizedPhone = hasPhone ? contact.phone.replace(/[\s\-\+]/g, '') : null;
                const duplicateCheck = await query(
                    `SELECT g.name FROM guests g 
                     WHERE g.event_id = $1 
                     AND (
                         ($2::text IS NOT NULL AND $2 != '' AND g.phone IS NOT NULL AND g.phone != '' AND REPLACE(REPLACE(REPLACE(g.phone, ' ', ''), '-', ''), '+', '') = $2)
                         OR ($3::text IS NOT NULL AND $3 != '' AND g.email IS NOT NULL AND g.email != '' AND g.email = $3)
                     )
                     LIMIT 1`,
                    [eventId, normalizedPhone, contact.email]
                );

                if (duplicateCheck.rows.length > 0) {
                    skippedGuests.push({ name: contact.name, reason: `Already invited` });
                    continue;
                }
            }

            // Add as guest
            const guestId = uuidv4();
            const insertResult = await query(
                `INSERT INTO guests (id, event_id, name, email, phone, contact_id)
                VALUES ($1, $2, $3, $4, $5, $6)
                RETURNING *`,
                [guestId, eventId, contact.name, contact.email || null, contact.phone || null, contact.id]
            );

            // Auto-link to existing user
            let linkedUserId = null;
            if (contact.phone) {
                const normalized = normalizePhone(contact.phone);
                if (normalized) {
                    const userByPhone = await query(
                        `SELECT id FROM users WHERE 
                         phone IS NOT NULL AND 
                         SUBSTRING(REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '+', ''), -10) = $1`,
                        [normalized]
                    );
                    if (userByPhone.rows.length > 0) {
                        linkedUserId = userByPhone.rows[0].id;
                    }
                }
            }
            if (!linkedUserId && contact.email) {
                const userByEmail = await query(
                    'SELECT id FROM users WHERE email = $1',
                    [contact.email]
                );
                if (userByEmail.rows.length > 0) {
                    linkedUserId = userByEmail.rows[0].id;
                }
            }
            if (linkedUserId) {
                await query(
                    'UPDATE guests SET user_id = $1 WHERE id = $2',
                    [linkedUserId, guestId]
                );
            }

            addedGuests.push(insertResult.rows[0]);
        }

        res.json({
            added: addedGuests.length,
            skipped: skippedGuests.length,
            guests: addedGuests,
            message: `Invited ${addedGuests.length} contacts from "${groupName}" group${skippedGuests.length > 0 ? ` (${skippedGuests.length} already invited)` : ''}`
        });
    } catch (error) {
        console.error('Invite group error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

app.put('/api/events/:eventId/guests/:guestId/rsvp', legacyInviteLimiter, async (req, res) => {
    try {
        const { eventId, guestId } = req.params;
        const { rsvp, rsvpStatus } = req.body;
        const normalizedBool =
            rsvpStatus === 'maybe' ? null : rsvp === true ? true : rsvp === false ? false : null;
        const normalizedStatus =
            rsvpStatus || (rsvp === true ? 'going' : rsvp === false ? 'declined' : 'maybe');

        const result = await query(
            `UPDATE guests
             SET rsvp = $1, rsvp_status = $2, rsvp_updated_at = CURRENT_TIMESTAMP
             WHERE id = $3 AND event_id = $4
             RETURNING id, event_id, name, rsvp, rsvp_status, expected_party_size, rsvp_updated_at`,
            [normalizedBool, normalizedStatus, guestId, eventId]
        );

        if (result.rowCount === 0) {
            console.error('RSVP failed: Guest not found/mismatch');
            return res.status(404).json({ error: 'Guest not found or invalid event' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error('RSVP server error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

app.put('/api/events/:eventId/guests/:guestId/attend', authMiddleware, async (req, res) => {
    try {
        const { count } = req.body;

        // Verify the event belongs to the caller before touching its guests.
        const eventResult = await query('SELECT user_id FROM events WHERE id = $1', [req.params.eventId]);
        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }
        if (eventResult.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        await query(
            'UPDATE guests SET attended = true, attended_count = attended_count + $1 WHERE id = $2 AND event_id = $3',
            [count || 1, req.params.guestId, req.params.eventId]
        );

        res.json({ success: true });
    } catch (error) {
        console.error('Mark attendance error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

app.delete('/api/events/:eventId/guests/:guestId', authMiddleware, async (req, res) => {
    try {
        const eventResult = await query('SELECT * FROM events WHERE id = $1', [req.params.eventId]);
        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }
        if (!canUserManageEvent(eventResult.rows[0], req.user)) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        try {
            await query('DELETE FROM event_party_game_players WHERE guest_id = $1 AND event_id = $2', [
                req.params.guestId,
                req.params.eventId,
            ]);
        } catch {
            // Table may not exist yet on fresh DB
        }
        await query('DELETE FROM guests WHERE id = $1 AND event_id = $2', [req.params.guestId, req.params.eventId]);
        res.json({ success: true });
    } catch (error) {
        console.error('Delete guest error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Check-in guest (supports both initial check-in and incremental 'add' for late-arriving +1s)
app.post('/api/events/:eventId/guests/:guestId/checkin', authMiddleware, async (req, res) => {
    try {
        const { eventId, guestId } = req.params;
        const { count, mode = 'set' } = req.body || {};
        const clampedCount = Math.min(50, Math.max(1, Math.round(Number(count)) || 1));

        const eventResult = await query('SELECT * FROM events WHERE id = $1', [eventId]);
        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }
        if (!canUserManageEvent(eventResult.rows[0], req.user)) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const isIncremental = mode === 'add';
        const result = await query(
            isIncremental
                ? `UPDATE guests
                   SET attended = true,
                       actual_party_size = LEAST(50, COALESCE(NULLIF(actual_party_size, 0), attended_count, 0) + $1),
                       attended_count = LEAST(50, COALESCE(NULLIF(actual_party_size, 0), attended_count, 0) + $1),
                       check_in_time = COALESCE(check_in_time, NOW())
                   WHERE id = $2 AND event_id = $3
                   RETURNING *`
                : `UPDATE guests
                   SET attended = true,
                       actual_party_size = $1,
                       attended_count = $1,
                       check_in_time = COALESCE(check_in_time, NOW())
                   WHERE id = $2 AND event_id = $3
                   RETURNING *`,
            [clampedCount, guestId, eventId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Guest not found' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error('Check-in error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});


// === PUBLIC ROUTES (for RSVP) ===
// Handled by ./routes/invites.js (/api/public/events/:id, /api/public/events/:eventId/rsvp, og-card.png, poster.png)

// === INVITE/RSVP ROUTES ===
// Note: /invite/:eventId is now handled by the React app (see bottom of file)

// Get event and guest data for invite page (strict public allowlist; no guest PII)
app.get('/api/events/:eventId/invite/:guestId', legacyInviteLimiter, async (req, res) => {
    try {
        const { eventId, guestId } = req.params;

        const eventResult = await query(
            'SELECT id, title, date, location, description, data FROM events WHERE id = $1',
            [eventId]
        );

        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const guestResult = await query(
            'SELECT id, name, rsvp, rsvp_status, expected_party_size FROM guests WHERE id = $1 AND event_id = $2',
            [guestId, eventId]
        );

        if (guestResult.rows.length === 0) {
            return res.status(404).json({ error: 'Guest not found' });
        }

        const eventRow = eventResult.rows[0];
        const eventData = eventRow.data || {};
        const safeEvent = {
            id: eventRow.id,
            title: eventRow.title,
            date: eventRow.date,
            time: eventData.time || null,
            location: eventRow.location || null,
            description: eventRow.description || null,
            venue: eventData.venue || null,
            inviteDesign: eventData.inviteDesign || {},
        };

        res.json({
            event: safeEvent,
            guest: guestResult.rows[0],
        });
    } catch (error) {
        console.error('Fetch invite data error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// ========================================
// BUDGET & EXPENSE ENDPOINTS  
// ========================================

// Get budget for event
app.get('/api/events/:eventId/budget', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const result = await query(
            'SELECT * FROM budgets WHERE event_id = $1',
            [eventId]
        );

        res.json(result.rows[0] || null);
    } catch (error) {
        console.error('Get budget error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Create budget for event
app.post('/api/events/:eventId/budget', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;
        const { total_budget, currency } = req.body;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const budgetId = uuidv4();
        const result = await query(
            'INSERT INTO budgets (id, event_id, total_budget, currency) VALUES ($1, $2, $3, $4) RETURNING *',
            [budgetId, eventId, total_budget, currency || 'USD']
        );

        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error('Create budget error:', error);
        if (error.code === '23505') { // Unique constraint violation
            res.status(400).json({ error: 'Budget already exists for this event' });
        } else {
            res.status(500).json({ error: 'Server error' });
        }
    }
});

// Update budget
app.put('/api/events/:eventId/budget', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;
        const { total_budget, currency } = req.body;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const result = await query(
            'UPDATE budgets SET total_budget = $1, currency = $2, updated_at = NOW() WHERE event_id = $3 RETURNING *',
            [total_budget, currency, eventId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Budget not found' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error('Update budget error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Delete budget
app.delete('/api/events/:eventId/budget', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        await query('DELETE FROM budgets WHERE event_id = $1', [eventId]);
        res.json({ message: 'Budget deleted successfully' });
    } catch (error) {
        console.error('Delete budget error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Admin: Update User Tier (Toggle Pro)
app.put('/api/admin/users/:id/tier', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const { id } = req.params;
        const { tier } = req.body; // 'pro' or 'free'

        if (!['pro', 'free'].includes(tier)) {
            return res.status(400).json({ error: 'Invalid tier' });
        }

        const credits = tier === 'pro' ? 250 : 0;

        await query(
            'UPDATE users SET subscription_tier = $1, subscription_status = $2, sms_credits = $3 WHERE id = $4',
            [tier, 'active', credits, id]
        );

        res.json({ message: `User upgraded to ${tier} with ${credits} credits`, tier, credits });
    } catch (error) {
        console.error('Update tier error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Get all expenses for event
app.get('/api/events/:eventId/budget-expenses', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const result = await query(
            'SELECT * FROM expenses WHERE event_id = $1 ORDER BY date DESC, created_at DESC',
            [eventId]
        );

        res.json(result.rows);
    } catch (error) {
        console.error('Get expenses error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Add expense
app.post('/api/events/:eventId/budget-expenses', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;
        const { category, description, amount, vendor, paid, date } = req.body;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const expenseId = uuidv4();
        const result = await query(
            'INSERT INTO expenses (id, event_id, category, description, amount, vendor, paid, date) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *',
            [expenseId, eventId, category, description, amount, vendor, paid || false, date || new Date()]
        );

        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error('Add expense error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Update expense
app.put('/api/events/:eventId/budget-expenses/:expenseId', authMiddleware, async (req, res) => {
    try {
        const { eventId, expenseId } = req.params;
        const { category, description, amount, vendor, paid, date } = req.body;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const result = await query(
            'UPDATE expenses SET category = $1, description = $2, amount = $3, vendor = $4, paid = $5, date = $6, updated_at = NOW() WHERE id = $7 AND event_id = $8 RETURNING *',
            [category, description, amount, vendor, paid, date, expenseId, eventId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Expense not found' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error('Update expense error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Delete expense
app.delete('/api/events/:eventId/budget-expenses/:expenseId', authMiddleware, async (req, res) => {
    try {
        const { eventId, expenseId } = req.params;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        await query('DELETE FROM expenses WHERE id = $1 AND event_id = $2', [expenseId, eventId]);
        res.json({ message: 'Expense deleted successfully' });
    } catch (error) {
        console.error('Delete expense error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Get expense summary
app.get('/api/events/:eventId/budget-expenses/summary', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        // Get budget
        const budgetResult = await query(
            'SELECT * FROM budgets WHERE event_id = $1',
            [eventId]
        );

        // Get total expenses
        const expensesResult = await query(
            'SELECT SUM(amount) as total FROM expenses WHERE event_id = $1',
            [eventId]
        );

        // Get expenses by category
        const categoryResult = await query(
            'SELECT category, SUM(amount) as total FROM expenses WHERE event_id = $1 GROUP BY category',
            [eventId]
        );

        // Get guest count for cost per guest
        const guestResult = await query(
            'SELECT COUNT(*) as count FROM guests WHERE event_id = $1',
            [eventId]
        );

        const budget = budgetResult.rows[0];
        const totalSpent = parseFloat(expensesResult.rows[0]?.total || 0);
        const guestCount = parseInt(guestResult.rows[0]?.count || 0);

        const byCategory = {};
        categoryResult.rows.forEach(row => {
            byCategory[row.category] = parseFloat(row.total);
        });

        res.json({
            total_budget: budget?.total_budget || 0,
            currency: budget?.currency || 'USD',
            total_spent: totalSpent,
            remaining: (budget?.total_budget || 0) - totalSpent,
            by_category: byCategory,
            cost_per_guest: guestCount > 0 ? (totalSpent / guestCount).toFixed(2) : 0,
            guest_count: guestCount
        });
    } catch (error) {
        console.error('Get summary error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// ========================================
// SMART REMINDERS ENDPOINTS
// ========================================

// Get all reminders for event
app.get('/api/events/:eventId/reminders', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const result = await query(
            'SELECT * FROM reminders WHERE event_id = $1 ORDER BY send_at ASC',
            [eventId]
        );

        res.json(result.rows);
    } catch (error) {
        console.error('Get reminders error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Create reminder
app.post('/api/events/:eventId/reminders', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;
        const { reminder_type, recipient_type, send_at, message } = req.body;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const reminderId = uuidv4();
        const result = await query(
            'INSERT INTO reminders (id, event_id, reminder_type, recipient_type, send_at, message) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
            [reminderId, eventId, reminder_type, recipient_type, send_at, message]
        );

        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error('Create reminder error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Update reminder
app.put('/api/events/:eventId/reminders/:reminderId', authMiddleware, async (req, res) => {
    try {
        const { eventId, reminderId } = req.params;
        const { reminder_type, recipient_type, send_at, message } = req.body;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const result = await query(
            'UPDATE reminders SET reminder_type = $1, recipient_type = $2, send_at = $3, message = $4 WHERE id = $5 AND event_id = $6 RETURNING *',
            [reminder_type, recipient_type, send_at, message, reminderId, eventId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Reminder not found' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error('Update reminder error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Delete reminder
app.delete('/api/events/:eventId/reminders/:reminderId', authMiddleware, async (req, res) => {
    try {
        const { eventId, reminderId } = req.params;

        // Verify event belongs to user
        const eventCheck = await query(
            'SELECT user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (eventCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        if (eventCheck.rows[0].user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        await query('DELETE FROM reminders WHERE id = $1 AND event_id = $2', [reminderId, eventId]);
        res.json({ message: 'Reminder deleted successfully' });
    } catch (error) {
        console.error('Delete reminder error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Auto-schedule reminders for event
app.post('/api/events/:eventId/reminders/auto-schedule', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;

        // Get event with date
        const eventResult = await query(
            'SELECT * FROM events WHERE id = $1 AND user_id = $2',
            [eventId, req.user.id]
        );

        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const event = eventResult.rows[0];
        if (!event.date) {
            return res.status(400).json({ error: 'Event must have a date to schedule reminders' });
        }

        const eventDate = new Date(event.date);
        const reminders = [];

        // RSVP Follow-up - 7 days before event
        const rsvpDate = new Date(eventDate);
        rsvpDate.setDate(rsvpDate.getDate() - 7);
        if (rsvpDate > new Date()) {
            reminders.push({
                id: uuidv4(),
                event_id: eventId,
                reminder_type: 'rsvp_followup',
                recipient_type: 'guests',
                send_at: rsvpDate,
                message: `Don't forget to RSVP for ${event.title}!`
            });
        }

        // Day Before Event - 24 hours before
        const dayBeforeDate = new Date(eventDate);
        dayBeforeDate.setDate(dayBeforeDate.getDate() - 1);
        if (dayBeforeDate > new Date()) {
            reminders.push({
                id: uuidv4(),
                event_id: eventId,
                reminder_type: 'event_tomorrow',
                recipient_type: 'guests',
                send_at: dayBeforeDate,
                message: `See you tomorrow at ${event.title}!`
            });
        }

        // Event Starting Soon - 2 hours before
        const twoHoursBefore = new Date(eventDate);
        twoHoursBefore.setHours(twoHoursBefore.getHours() - 2);
        if (twoHoursBefore > new Date()) {
            reminders.push({
                id: uuidv4(),
                event_id: eventId,
                reminder_type: 'event_starting',
                recipient_type: 'guests',
                send_at: twoHoursBefore,
                message: `${event.title} starts in 2 hours!`
            });
        }

        // Insert reminders
        for (const reminder of reminders) {
            await query(
                'INSERT INTO reminders (id, event_id, reminder_type, recipient_type, send_at, message) VALUES ($1, $2, $3, $4, $5, $6)',
                [reminder.id, reminder.event_id, reminder.reminder_type, reminder.recipient_type, reminder.send_at, reminder.message]
            );
        }

        res.json({ message: `${reminders.length} reminders scheduled`, reminders });
    } catch (error) {
        console.error('Auto-schedule error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Test endpoint to manually trigger reminder check
app.post('/api/admin/process-reminders', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const { processPendingReminders } = await import('./jobs/reminderCron.js');
        console.log('Manual reminder check triggered by user:', req.user.email);
        await processPendingReminders();
        res.json({ message: 'Reminder check completed. Check server logs for details.' });
    } catch (error) {
        console.error('Manual reminder check error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ==================== COMMUNICATIONS ====================

// Event Social Wall Routes - using /api/wall prefix to avoid conflicts
app.use('/api/wall', eventWallRoutes);

// User Contacts Routes
app.use('/api/contacts', contactsRoutes);

// Contact Groups Routes
app.use('/api/contact-groups', contactGroupsRoutes);

// IAP / RevenueCat Webhook Routes (Must be before generic /api routes to avoid auth middleware)
app.use('/api/iap', iapRoutes);

// Receipt Analysis Endpoint (Pro Feature)
app.post('/api/gemini/analyze-receipt', aiLimiter, authMiddleware, requireProTier, async (req, res) => {
    try {
        const { image, mimeType } = req.body;

        if (!image) {
            return res.status(400).json({ error: 'Image data is required' });
        }

        // Limit check could go here if needed per user

        const analysis = await analyzeReceipt(image, mimeType || 'image/jpeg');
        res.json(analysis);

    } catch (error) {
        console.error('Receipt analysis error:', error);
        res.status(500).json({ error: 'Failed to analyze receipt' });
    }
});

// Expense Routes
app.use('/api', expenseRoutes);

// Schedule Routes
app.use('/api', scheduleRoutes);

// Gifts CRUD
app.use('/api', giftsRoutes);

// Send announcement to guests
app.post('/api/events/:eventId/communications/announcement', authMiddleware, sendAnnouncement);

// Send thank you messages to attended guests
app.post('/api/events/:eventId/communications/thank-you', authMiddleware, sendThankYouMessages);

// Get communication history
app.get('/api/events/:eventId/communications', authMiddleware, getCommunications);

// === ADMIN MIDDLEWARE ===
function adminMiddleware(req, res, next) {
    if (!req.user || !req.user.is_admin) {
        return res.status(403).json({ error: 'Admin access required' });
    }
    next();
}

// === ADMIN ROUTES ===
app.get('/api/admin/stats', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const usersCount = await query('SELECT COUNT(*) as count FROM users');
        const eventsCount = await query('SELECT COUNT(*) as count FROM events');
        const guestsCount = await query('SELECT COUNT(*) as count FROM guests');
        const recentSignups = await query(`SELECT COUNT(*) as count FROM users WHERE created_at >= NOW() - INTERVAL '7 days'`);
        const monthlySignups = await query(`SELECT COUNT(*) as count FROM users WHERE created_at >= NOW() - INTERVAL '30 days'`);
        const activeEvents = await query(`SELECT COUNT(*) as count FROM events WHERE date >= CURRENT_DATE`);

        res.json({
            users: {
                total: parseInt(usersCount.rows[0].count),
                last7Days: parseInt(recentSignups.rows[0].count),
                last30Days: parseInt(monthlySignups.rows[0].count)
            },
            events: {
                total: parseInt(eventsCount.rows[0].count),
                active: parseInt(activeEvents.rows[0].count)
            },
            guests: {
                total: parseInt(guestsCount.rows[0].count)
            }
        });
    } catch (error) {
        console.error('Admin stats error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

app.get('/api/admin/users', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const { page = 1, limit = 20, search = '' } = req.query;
        const offset = (page - 1) * limit;

        let queryText = `SELECT id, name, email, phone, is_admin, email_verified, created_at, subscription_tier FROM users`;
        let countQuery = 'SELECT COUNT(*) as count FROM users';
        const params = [];

        if (search) {
            queryText += ` WHERE name ILIKE $1 OR email ILIKE $1 OR phone ILIKE $1`;
            countQuery += ` WHERE name ILIKE $1 OR email ILIKE $1 OR phone ILIKE $1`;
            params.push(`%${search}%`);
        }

        queryText += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
        params.push(limit, offset);

        const users = await query(queryText, params);
        const totalCount = await query(countQuery, search ? [`%${search}%`] : []);

        res.json({
            users: users.rows,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total: parseInt(totalCount.rows[0].count),
                pages: Math.ceil(parseInt(totalCount.rows[0].count) / limit)
            }
        });
    } catch (error) {
        console.error('Admin users list error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

async function deleteUserAccountTransactional(targetUserId) {
    await transaction(async (client) => {
        const optionalCleanups = [
            ['DELETE FROM sms_usage WHERE user_id = $1', [targetUserId]],
            ['UPDATE communications SET created_by = NULL WHERE created_by = $1', [targetUserId]],
            ['DELETE FROM communications WHERE created_by = $1', [targetUserId]],
            ['DELETE FROM event_settlements WHERE from_user = $1 OR to_user = $1', [targetUserId]],
            ['DELETE FROM event_expense_splits WHERE user_id = $1', [targetUserId]],
            ['DELETE FROM event_expenses WHERE paid_by = $1', [targetUserId]],
            ['DELETE FROM event_schedule_items WHERE created_by = $1', [targetUserId]],
            ['DELETE FROM device_tokens WHERE user_id = $1', [targetUserId]],
            ['UPDATE shared_invite_backdrops SET created_by = NULL WHERE created_by = $1', [targetUserId]],
        ];
        for (const [sql, params] of optionalCleanups) {
            await client.query('SAVEPOINT sp_user_cleanup');
            try {
                await client.query(sql, params);
                await client.query('RELEASE SAVEPOINT sp_user_cleanup');
            } catch {
                await client.query('ROLLBACK TO SAVEPOINT sp_user_cleanup');
            }
        }

        await client.query('DELETE FROM events WHERE user_id = $1', [targetUserId]);
        await client.query('UPDATE guests SET user_id = NULL WHERE user_id = $1', [targetUserId]);
        await client.query('DELETE FROM user_contacts WHERE user_id = $1', [targetUserId]);
        await client.query('DELETE FROM notifications WHERE user_id = $1', [targetUserId]);
        await client.query('DELETE FROM users WHERE id = $1', [targetUserId]);
    });
}

// Self-service account deletion (Google Play User Data & Apple App Store 5.1.1(v) compliance)
app.delete('/api/users/me', authMiddleware, async (req, res) => {
    try {
        await deleteUserAccountTransactional(req.user.id);
        res.setHeader('Clear-Site-Data', '"cookies", "storage"');
        res.json({ success: true, message: 'Your account and hosted event data have been permanently deleted.' });
    } catch (error) {
        console.error('Self-service delete account error:', error);
        res.status(500).json({ error: 'Failed to delete account. Please contact support@vyogo.tech.' });
    }
});

app.delete('/api/admin/users/:id', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const userId = req.params.id;

        if (userId === req.user.id) {
            return res.status(400).json({ error: 'Cannot delete your own admin account' });
        }

        const userCheck = await query('SELECT id, name FROM users WHERE id = $1', [userId]);
        if (userCheck.rows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        await deleteUserAccountTransactional(userId);

        res.json({ success: true, message: `User ${userCheck.rows[0].name} deleted successfully` });
    } catch (error) {
        console.error('Admin delete user error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// === SERVE FRONTEND (for web-based invitation links) ===
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Try multiple possible locations for the frontend build
const possiblePaths = [
    path.join(__dirname, '../frontend/dist'),
    path.join(__dirname, '../../frontend/dist'),
    path.join(process.cwd(), 'frontend/dist'),
    path.join(process.cwd(), '../frontend/dist')
];

let frontendPath = null;
for (const testPath of possiblePaths) {
    if (fs.existsSync(testPath)) {
        frontendPath = testPath;
        console.log('✓ Found frontend build at:', frontendPath);
        break;
    }
}


if (!frontendPath) {
    console.warn('⚠️  Frontend build not found. Web invitations will not work. Checked paths:', possiblePaths);
    frontendPath = path.join(__dirname, '../frontend/dist'); // Fallback
}

// Serve static files from React build
app.use(express.static(frontendPath));

// ============================================================================
// AI BUDGET ASSISTANT ENDPOINTS (Pro Feature)
// ============================================================================

/**
 * Get AI-powered budget suggestions
 */
app.post('/api/events/:eventId/ai/budget-suggestions', aiLimiter, authMiddleware, requireProTier, async (req, res) => {
    console.log('🤖 AI Budget Suggestions Request:', {
        eventId: req.params.eventId,
        userId: req.user?.id,
        hasGeminiKey: !!process.env.GEMINI_API_KEY
    });
    try {
        const eventId = req.params.eventId;

        // Get event details
        const eventResult = await query(
            'SELECT * FROM events WHERE id = $1 AND user_id = $2',
            [eventId, req.user.id]
        );

        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const event = eventResult.rows[0];

        // Get current budget
        const budgetResult = await query(
            'SELECT total_budget FROM budgets WHERE event_id = $1',
            [eventId]
        );

        const eventData = {
            eventType: event.event_type || 'General Event',
            guestCount: req.body.guestCount || 100,
            location: event.location || 'United States',
            budget: budgetResult.rows[0]?.total_budget || req.body.budget || 5000,
            date: event.date || new Date().toISOString(),
            country: req.body.country || 'US'
        };

        const suggestions = await getBudgetSuggestions(eventData);

        res.json({
            success: true,
            suggestions
        });
    } catch (error) {
        console.error('AI budget suggestions error:', error);
        res.status(500).json({
            error: 'Failed to generate budget suggestions',
            message: error.message
        });
    }
});

/**
 * Get AI-powered menu suggestions
 */
app.post('/api/events/:eventId/ai/menu-suggestions', aiLimiter, authMiddleware, requireProTier, async (req, res) => {
    try {
        const eventId = req.params.eventId;

        const eventResult = await query(
            'SELECT * FROM events WHERE id = $1 AND user_id = $2',
            [eventId, req.user.id]
        );

        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const event = eventResult.rows[0];

        console.log('[API] Menu Suggestions Request Body:', JSON.stringify(req.body, null, 2));

        const eventData = {
            title: event.title,
            description: event.description || '',
            location: event.location || '',
            eventType: event.event_type || event.data?.eventType || 'General Event',
            guestCount: req.body.guestCount || 100,
            cuisine: req.body.cuisine || 'Mixed',
            cateringBudget: req.body.cateringBudget || 2500,
            dietary: req.body.dietary || 'None specified',
            // Prefer DB country if frontend sends 'US' (default) or nothing, otherwise use frontend
            country: (req.body.country && req.body.country !== 'US') ? req.body.country : (event.country || 'US')
        };

        const extraInstructions = req.body.extraInstructions || '';
        const menuSuggestions = await getMenuSuggestions(eventData, extraInstructions);

        res.json({
            success: true,
            menu: menuSuggestions
        });
    } catch (error) {
        console.error('AI menu suggestions error:', error);
        res.status(500).json({
            error: 'Failed to generate menu suggestions',
            message: error.message
        });
    }
});

/**
 * Get AI-powered decor ideas
 */
app.post('/api/events/:eventId/ai/decor-ideas', aiLimiter, authMiddleware, requireProTier, async (req, res) => {
    try {
        const eventId = req.params.eventId;

        const eventResult = await query(
            'SELECT * FROM events WHERE id = $1 AND user_id = $2',
            [eventId, req.user.id]
        );

        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const event = eventResult.rows[0];

        console.log('[API] Decor Ideas Request Body:', JSON.stringify(req.body, null, 2));

        const eventData = {
            eventType: event.event_type || 'General Event',
            venueType: req.body.venueType || 'Indoor',
            season: req.body.season || 'Spring',
            decorBudget: req.body.decorBudget || 800,
            style: req.body.style || 'Modern',
            // Prefer DB country if frontend sends 'US' (default) or nothing, otherwise use frontend
            country: (req.body.country && req.body.country !== 'US') ? req.body.country : (event.country || 'US')
        };

        const decorIdeas = await getDecorIdeas(eventData);

        res.json({
            success: true,
            decor: decorIdeas
        });
    } catch (error) {
        console.error('AI decor ideas error:', error);
        res.status(500).json({
            error: 'Failed to generate decor ideas',
            message: error.message
        });
    }
});

/**
 * Get AI-powered cost optimization
 */
app.post('/api/events/:eventId/ai/cost-optimization', aiLimiter, authMiddleware, requireProTier, async (req, res) => {
    try {
        const eventId = req.params.eventId;

        const eventResult = await query(
            'SELECT * FROM events WHERE id = $1 AND user_id = $2',
            [eventId, req.user.id]
        );

        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const event = eventResult.rows[0];

        // Get budget and expenses
        const budgetResult = await query(
            'SELECT total_budget FROM budgets WHERE event_id = $1',
            [eventId]
        );

        const expensesResult = await query(
            'SELECT category, amount, description FROM expenses WHERE event_id = $1',
            [eventId]
        );

        const totalBudget = budgetResult.rows[0]?.total_budget || 10000;
        const expenses = expensesResult.rows;
        const currentSpending = expenses.reduce((sum, exp) => sum + parseFloat(exp.amount), 0);

        const eventData = {
            totalBudget,
            currentSpending,
            daysUntil: req.body.daysUntil || 60,
            expenses: expenses.map(exp => ({
                category: exp.category,
                amount: parseFloat(exp.amount),
                description: exp.description
            }))
        };

        const optimization = await getCostOptimization(eventData);

        res.json({
            success: true,
            optimization
        });
    } catch (error) {
        console.error('AI cost optimization error:', error);
        res.status(500).json({
            error: 'Failed to generate cost optimization',
            message: error.message
        });
    }
});

/**
 * Get AI-powered venue details
 */
app.post('/api/events/:eventId/ai/venue-details', aiLimiter, authMiddleware, requireProTier, async (req, res) => {
    try {
        const eventId = req.params.eventId;

        const eventResult = await query(
            'SELECT * FROM events WHERE id = $1 AND user_id = $2',
            [eventId, req.user.id]
        );

        if (eventResult.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        const { location } = req.body;
        if (!location) {
            return res.status(400).json({ error: 'Location is required' });
        }

        console.log(`[API] Venue Details Request for location: ${location}`);
        
        // Use geminiService
        const { getVenueDetails } = await import('./services/geminiService.js');
        const venueData = await getVenueDetails(location);

        res.json({
            success: true,
            venue: venueData
        });
    } catch (error) {
        console.error('AI venue details error:', error);
        res.status(500).json({
            error: 'Failed to generate venue details',
            message: error.message
        });
    }
});

// ============================================================================
// STATIC LEGAL PAGES & FRONTEND SERVING (Must be last)
// ============================================================================

// Always serve crawlable static HTML for Google Play / App Store policy reviewers
// regardless of whether .html suffix is included in the URL.
app.get(['/privacy', '/privacy-policy', '/privacy-policy.html'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'privacy-policy.html'));
});

app.get(['/delete-account', '/delete-account.html'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'delete-account.html'));
});

app.get(['/verify-email', '/verify-email.html'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'verify-email.html'));
});

// SPA fallback - serve index.html for all non-API/non-asset routes
app.get('*', (req, res) => {
    // Don't serve index.html for API routes or static assets
    if (req.path.startsWith('/api/') || req.path.startsWith('/assets/')) {
        return res.status(404).json({ error: 'Not found' });
    }

    const indexPath = path.join(frontendPath, 'index.html');
    res.sendFile(indexPath, (err) => {
        if (err) {
            console.error('Error serving index.html:', err);
            res.status(500).send('Frontend not available');
        }
    });
});

// Initialize database and start server (skip auto-listen under Jest tests)
const PORT = process.env.PORT || 3001;

if (process.env.NODE_ENV !== 'test') {
    initializeDatabase()
        .then(() => {
            // Initialize Twilio
            initTwilio();

            // Start reminder cron job
            startReminderCron();

            app.listen(PORT, () => {
                console.log(`✓ Server running on port ${PORT}`);
            });
        })
        .catch(err => {
            console.error('Failed to initialize database:', err);
            process.exit(1);
        });
}

export default app;

