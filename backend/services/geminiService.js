import { GoogleGenAI } from '@google/genai';
import { CURATED_THEMES, compressBackdropToWebp, generateProceduralArtBackdrop, getThemeConfig } from './inviteRenderer.js';

const DEFAULT_MODEL = 'gemini-helium';
const INVITE_TEXT_MODEL = 'gemini-3.1-flash-lite';
const INVITE_IMAGE_MODEL = 'gemini-3.1-flash-lite-image';

function hasLiveGeminiKey() {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  return Boolean(key && key !== 'dummy_key_for_development' && !key.startsWith('test_'));
}

function getGenAIClient() {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || 'dummy_key_for_development';
  return new GoogleGenAI({ apiKey });
}

function cleanJsonResponse(rawText) {
  let text = String(rawText || '').trim();
  if (text.startsWith('```json')) {
    text = text.replace(/^```json\s*/i, '').replace(/\s*```$/, '');
  } else if (text.startsWith('```')) {
    text = text.replace(/^```\s*/, '').replace(/\s*```$/, '');
  }
  return text.trim();
}

async function generateTextWithGemini(prompt, { model = DEFAULT_MODEL, jsonSchema = null } = {}) {
  const ai = getGenAIClient();
  const request = {
    model,
    input: prompt,
    store: false,
  };
  if (jsonSchema) {
    request.response_format = {
      type: 'text',
      mime_type: 'application/json',
      schema: jsonSchema,
    };
  }
  const interaction = await ai.interactions.create(request);
  return interaction.output_text || '';
}

/**
 * Pick an intelligent curated theme based on keywords when AI is offline or as a baseline.
 */
export function inferThemeFromText(text = '') {
  const lower = String(text).toLowerCase();
  if (/diwali|mehndi|sangeet|haldi|indian|bollywood|eid|puja|festive/.test(lower)) return 'royal-marigold';
  if (/80s|retro|disco|funk|synth/.test(lower)) return 'retro-disco';
  if (/beach|tropical|pool|luau|summer|sunset|palm|bbq/.test(lower)) return 'tropical-sunset';
  if (/club|neon|rave|cocktail|afterparty|dj|rooftop|night/.test(lower)) return 'midnight-neon';
  if (/gala|black tie|formal|awards|corporate|anniversary|luxury/.test(lower)) return 'golden-gala';
  if (/wedding|garden|floral|engagement|bridal|botanical/.test(lower)) return 'enchanted-garden';
  if (/baby|shower|pastel|sweet|tea|christening/.test(lower)) return 'pastel-cloud';
  if (/ocean|yacht|boat|coastal|cruise|surf/.test(lower)) return 'ocean-breeze';
  if (/dinner|wine|supper|cozy|thanksgiving|christmas|feast/.test(lower)) return 'cozy-candlelight';
  if (/game|arcade|lan|tech|hackathon|cyber/.test(lower)) return 'cyber-arcade';
  if (/minimal|modern|gallery|brunch|coffee/.test(lower)) return 'editorial-minimal';
  if (/kid|birthday|bday|safari|fiesta|party/.test(lower)) return 'safari-fiesta';
  return 'midnight-neon';
}

function buildFallbackInviteDesign(eventData, { tone = 'Casual', theme = '', themeId = '' } = {}) {
  const chosenThemeId =
    (themeId && CURATED_THEMES[themeId] ? themeId : null) ||
    inferThemeFromText(`${eventData.title || ''} ${eventData.description || ''} ${theme} ${tone}`);
  const preset = getThemeConfig(chosenThemeId);

  const parseSafeDate = (raw) => {
    if (!raw) return null;
    const m = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0) : new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const parsedDateObj = parseSafeDate(eventData.date);
  const formattedDate = parsedDateObj
    ? parsedDateObj.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      })
    : 'Date TBA';
  const venueLabel = eventData.venue?.name || eventData.location || 'Location inside';

  const supertitle =
    tone === 'Formal'
      ? 'TOGETHER WITH GREAT JOY'
      : tone === 'Fun'
        ? "LET'S CELEBRATE!"
        : tone === 'Humorous'
          ? 'CLEAR YOUR SCHEDULE'
          : "YOU'RE INVITED";

  const truncateWordBoundary = (str, max = 42) => {
    const clean = String(str || '').trim();
    if (clean.length <= max) return clean;
    const cut = clean.slice(0, max - 1);
    const lastSpace = cut.lastIndexOf(' ');
    return `${(lastSpace > 16 ? cut.slice(0, lastSpace) : cut).trim()}…`;
  };

  const vibeTag = theme ? truncateWordBoundary(theme, 42) : `${preset.name} Experience`;
  const dressCode =
    tone === 'Formal'
      ? 'Cocktail / Evening Attire'
      : theme
        ? truncateWordBoundary(`${theme} Vibe`, 38)
        : 'Come Ready to Celebrate';

  const message =
    tone === 'Formal'
      ? `We would be honored by your presence at ${eventData.title || 'our celebration'} on ${formattedDate}. Join us at ${venueLabel} for a memorable evening.`
      : `Join us for ${eventData.title || 'an unforgettable celebration'} on ${formattedDate} at ${venueLabel}! Tap below to RSVP in seconds — we can't wait to celebrate with you.`;

  const whatsappBlurb = `${preset.emojis[0]} You're invited to *${eventData.title || 'our event'}*! (${formattedDate})${theme ? ` • Vibe: ${theme}` : ''}\nTap below to RSVP in 10 seconds:`;

  return {
    themeId: preset.id,
    tone,
    themePrompt: theme || '',
    supertitle,
    headline: eventData.title || 'Special Gathering',
    message,
    dressCode,
    vibeTag,
    floatingEmojis: preset.emojis,
    interactiveWidget: /dinner|bbq|potluck|picnic|family/i.test(`${eventData.title} ${theme}`) ? 'potluck' : 'song',
    colors: {
      accent: preset.accent,
      secondaryAccent: preset.secondaryAccent,
      primaryText: preset.primaryText,
    },
    whatsappBlurb,
  };
}

/**
 * Ultra-low-cost (~$0.001) AI Invite Design generator powered by gemini-3.1-flash-lite.
 * Produces structured copy, theme preset selection, dress code, floating emojis, and WhatsApp blurb.
 */
export async function generateSmartInviteDesign(eventData, options = {}) {
  const { tone = 'Casual', theme = '', prompt = '', themeId = '' } = options;
  const combinedVibe = [theme, prompt].filter(Boolean).join(' — ');

  if (!hasLiveGeminiKey()) {
    return buildFallbackInviteDesign(eventData, { tone, theme: combinedVibe, themeId });
  }

  const themeIds = Object.keys(CURATED_THEMES);
  const schema = {
    type: 'object',
    properties: {
      themeId: {
        type: 'string',
        enum: themeIds,
        description: 'Best visual theme preset ID matching the event vibe.',
      },
      supertitle: {
        type: 'string',
        description: 'Short uppercase kicker above the event title (max 32 chars).',
      },
      headline: {
        type: 'string',
        description: 'Punchy display headline for the poster card (max 46 chars).',
      },
      message: {
        type: 'string',
        description: 'Warm, engaging 2-3 sentence invitation note tailored to the tone and culture.',
      },
      dressCode: {
        type: 'string',
        description: 'Suggested dress code or attire hint (max 36 chars).',
      },
      vibeTag: {
        type: 'string',
        description: 'Short catchy vibe pill, e.g. "Rooftop Beats & Sunset Spritz" (max 40 chars).',
      },
      floatingEmojis: {
        type: 'array',
        items: { type: 'string' },
        description: '3 to 4 single emojis matching the celebration mood.',
      },
      interactiveWidget: {
        type: 'string',
        enum: ['song', 'potluck', 'both'],
        description: 'Best interactive guest prompt for this event.',
      },
      whatsappBlurb: {
        type: 'string',
        description: '2-line punchy WhatsApp message intro inviting friends to tap the link below (no URLs inside).',
      },
    },
    required: [
      'themeId',
      'supertitle',
      'headline',
      'message',
      'dressCode',
      'vibeTag',
      'floatingEmojis',
      'interactiveWidget',
      'whatsappBlurb',
    ],
  };

  try {
    const userPrompt = `You are a world-class event creative director and copywriter (think Partiful & Apple Invites).
Design an irresistible digital event invitation for:
- Title: ${eventData.title || 'Special Event'}
- Description: ${eventData.description || 'Not provided'}
- Date: ${eventData.date || 'TBD'}
- Time: ${eventData.time || 'TBD'}
- Venue: ${eventData.venue?.name || eventData.location || 'TBD'}
- Requested Tone: ${tone}
- Host Vibe / Custom Instructions: ${combinedVibe || 'Make it celebratory and memorable'}
${themeId && CURATED_THEMES[themeId] ? `- Locked Theme Preset: ${themeId} (MUST use this themeId)` : ''}

Available theme presets:
${themeIds.map((id) => `- ${id}: ${CURATED_THEMES[id].name} (${CURATED_THEMES[id].category})`).join('\n')}

Make the copy punchy, culturally resonant, warm, and genuinely exciting for guests.`;

    const outputText = await generateTextWithGemini(userPrompt, {
      model: INVITE_TEXT_MODEL,
      jsonSchema: schema,
    });
    const parsed = JSON.parse(cleanJsonResponse(outputText));
    const resolvedThemeId =
      themeId && CURATED_THEMES[themeId]
        ? themeId
        : CURATED_THEMES[parsed.themeId]
          ? parsed.themeId
          : inferThemeFromText(combinedVibe || eventData.title);
    const preset = getThemeConfig(resolvedThemeId);

    return {
      themeId: resolvedThemeId,
      tone,
      themePrompt: combinedVibe,
      supertitle: String(parsed.supertitle || "YOU'RE INVITED").slice(0, 44),
      headline: String(parsed.headline || eventData.title || 'Special Event').slice(0, 60),
      message: String(parsed.message || '').slice(0, 420),
      dressCode: String(parsed.dressCode || '').slice(0, 48),
      vibeTag: String(parsed.vibeTag || preset.name).slice(0, 48),
      floatingEmojis:
        Array.isArray(parsed.floatingEmojis) && parsed.floatingEmojis.length > 0
          ? parsed.floatingEmojis.slice(0, 4)
          : preset.emojis,
      interactiveWidget: ['song', 'potluck', 'both'].includes(parsed.interactiveWidget)
        ? parsed.interactiveWidget
        : 'song',
      colors: {
        accent: preset.accent,
        secondaryAccent: preset.secondaryAccent,
        primaryText: preset.primaryText,
      },
      whatsappBlurb: String(parsed.whatsappBlurb || '').slice(0, 280),
    };
  } catch (error) {
    console.warn('[Gemini] Smart invite design fallback triggered:', error.message);
    return buildFallbackInviteDesign(eventData, { tone, theme: combinedVibe, themeId });
  }
}

/**
 * Ultra-low-cost (~$0.0004) optional AI Party Trivia question drafter using gemini-3.1-flash-lite.
 * Falls back cleanly to $0 curated questions when offline/unconfigured.
 */
export async function generatePartyTriviaQuestions(eventData = {}, { topic = '', count = 6 } = {}) {
  const safeCount = Math.min(10, Math.max(4, Number(count) || 6));
  const cleanTopic = String(topic || eventData.title || 'Fun Party & Celebration').trim().slice(0, 120);

  const fallbackBuild = () => [
    {
      question: `What's the #1 rule at ${eventData.title || 'today’s celebration'}?`,
      options: ['Have an amazing time!', 'Leave early', 'No smiling allowed', 'Skip the cake'],
      correctIndex: 0,
    },
    {
      question: 'Which country has won the most FIFA World Cup titles in men’s football?',
      options: ['Germany', 'Argentina', 'Brazil', 'France'],
      correctIndex: 2,
    },
    {
      question: 'How many numbers are on a classic 3×9 Indian Tambola (Housie) ticket?',
      options: ['12 numbers', '15 numbers', '18 numbers', '27 numbers'],
      correctIndex: 1,
    },
    {
      question: 'Which planet in our solar system is famous for its spectacular icy rings?',
      options: ['Mars', 'Jupiter', 'Saturn', 'Neptune'],
      correctIndex: 2,
    },
    {
      question: 'In soccer, what is it called when one player scores 3 goals in a single match?',
      options: ['Triple Crown', 'Hat-trick', 'Grand Slam', 'Golden Boot'],
      correctIndex: 1,
    },
    {
      question: 'Which sweet treat is traditionally topped with candles at a birthday celebration?',
      options: ['Garlic Bread', 'Birthday Cake', 'Caesar Salad', ' Nachos'],
      correctIndex: 1,
    },
  ].slice(0, safeCount);

  if (!hasLiveGeminiKey()) {
    return fallbackBuild();
  }

  const schema = {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            question: { type: 'string', description: 'Fun, clear party trivia question (max 140 chars).' },
            options: {
              type: 'array',
              items: { type: 'string' },
              description: 'Exactly 4 short answer choices (max 55 chars each).',
            },
            correctIndex: {
              type: 'integer',
              description: '0-based index (0, 1, 2, or 3) of the correct option.',
            },
          },
          required: ['question', 'options', 'correctIndex'],
        },
      },
    },
    required: ['questions'],
  };

  try {
    const prompt = `Create ${safeCount} lively, family-friendly, crowd-pleasing multiple-choice party trivia questions for a live celebration.
Event Title: ${eventData.title || 'Party Celebration'}
Requested Quiz Topic / Theme: ${cleanTopic}

Rules:
- Exactly 4 short options per question and 1 unambiguous correctIndex (0..3).
- Keep it fun, upbeat, and enjoyable for mixed ages (kids, friends, and family).
- Never include personal secrets, offensive content, or obscure trick questions.`;

    const raw = await generateTextWithGemini(prompt, {
      model: INVITE_TEXT_MODEL,
      jsonSchema: schema,
    });
    const parsed = JSON.parse(cleanJsonResponse(raw));
    if (!Array.isArray(parsed?.questions) || parsed.questions.length === 0) {
      return fallbackBuild();
    }
    return parsed.questions
      .slice(0, safeCount)
      .map((q) => {
        const opts = Array.isArray(q.options)
          ? q.options.slice(0, 4).map((o) => String(o || '').trim().slice(0, 80))
          : [];
        while (opts.length < 4) opts.push(`Option ${opts.length + 1}`);
        const idx = Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < 4 ? q.correctIndex : 0;
        return {
          question: String(q.question || 'Trivia Question').trim().slice(0, 180),
          options: opts,
          correctIndex: idx,
        };
      });
  } catch (err) {
    console.warn('[AI-TRIVIA] Falling back to built-in trivia:', err.message);
    return fallbackBuild();
  }
}

/**
 * Generates a bespoke 1K text-free invitation artwork backdrop using gemini-3.1-flash-lite-image
 * (~$0.0336 per event), then compresses to ~70KB WebP via sharp.
 * Falls back to procedural sharp SVG art only if GEMINI_API_KEY is missing in dev/CI.
 */
export async function generateCustomInviteBackdrop(eventData, options = {}) {
  const { tone = 'Casual', theme = '', prompt = '', themeId = '' } = options;
  const resolvedThemeId =
    (themeId && CURATED_THEMES[themeId] ? themeId : null) ||
    inferThemeFromText(`${eventData.title || ''} ${theme} ${prompt}`);
  const preset = getThemeConfig(resolvedThemeId);

  if (!hasLiveGeminiKey()) {
    const backdropUrl = await generateProceduralArtBackdrop(resolvedThemeId);
    return { backdropUrl, themeId: resolvedThemeId, provider: 'procedural' };
  }

  const artDirection = [theme, prompt, preset.name].filter(Boolean).join(', ');
  const imagePrompt = `Create a stunning luxury digital event invitation background artwork for "${eventData.title || 'Celebration'}".
Art Direction & Vibe: ${artDirection} (${tone} mood).
Composition rules:
- Rich decorative framing, lighting, florals, architecture, or atmospheric textures around the borders and corners.
- Keep the central area atmospheric and softly uncluttered so white typography overlaid later will be effortless to read.
- STRICT RULE: DO NOT include any text, letters, words, numbers, dates, signage, or watermarks anywhere in the artwork. Pure visual illustration / photography only.`;

  try {
    const ai = getGenAIClient();
    const interaction = await ai.interactions.create({
      model: INVITE_IMAGE_MODEL,
      input: imagePrompt,
      store: false,
      response_modalities: ['image'],
      response_format: {
        type: 'image',
        aspect_ratio: '3:4',
        image_size: '1K',
      },
    });

    let base64Image = interaction.output_image?.data || null;
    if (!base64Image && Array.isArray(interaction.steps)) {
      for (const step of interaction.steps) {
        if (step.type === 'model_output' && Array.isArray(step.content)) {
          const imgPart = step.content.find((c) => c.type === 'image' && c.data);
          if (imgPart) {
            base64Image = imgPart.data;
            break;
          }
        }
      }
    }

    if (!base64Image) {
      throw new Error('No image data returned from Gemini image model');
    }

    const rawBuffer = Buffer.from(base64Image, 'base64');
    const backdropUrl = await compressBackdropToWebp(rawBuffer);
    return { backdropUrl, themeId: resolvedThemeId, provider: INVITE_IMAGE_MODEL };
  } catch (error) {
    console.warn('[Gemini] Custom backdrop generation fell back to procedural vector art:', error.message);
    const backdropUrl = await generateProceduralArtBackdrop(resolvedThemeId);
    return { backdropUrl, themeId: resolvedThemeId, provider: 'procedural-fallback' };
  }
}

/**
 * Get AI-powered budget suggestions for an event
 */
export async function getBudgetSuggestions(eventData) {
  try {
    const prompt = `You are an expert event planner with 20 years of experience. Generate a detailed budget recommendation.

Event Details:
- Type: ${eventData.eventType || 'General Event'}
- Guests: ${eventData.guestCount || 100}
- Location: ${eventData.location || 'United States'} (User Country: ${eventData.country || 'US'})
- Current Budget: $${eventData.budget || 5000}
- Date: ${eventData.date || 'Not specified'}

IMPORTANT: Respond ONLY with valid JSON in this exact format:
{
  "recommendedBudget": { "min": 8000, "max": 12000, "reasoning": "Based on similar events..." },
  "categories": [
    {
      "name": "Venue",
      "amount": 3000,
      "percentage": 35,
      "reasoning": "Outdoor venues in this location typically cost...",
      "marketComparison": "15% below average",
      "tip": "Book 6 months in advance for best rates"
    }
  ],
  "savingsTips": ["Switch to buffet style and save $400"],
  "insights": ["Your budget is well-balanced for this event type"]
}`;

    const text = await generateTextWithGemini(prompt);
    return JSON.parse(cleanJsonResponse(text));
  } catch (error) {
    console.error('Gemini API error:', error);
    throw new Error('Failed to generate budget suggestions');
  }
}

/**
 * Get AI-powered menu suggestions
 */
export async function getMenuSuggestions(eventData, extraInstructions = '') {
  try {
    const countryMap = {
      US: 'United States',
      IN: 'India',
      GB: 'United Kingdom',
      AE: 'United Arab Emirates',
      AU: 'Australia',
      CA: 'Canada',
    };
    const countryCode = eventData.country || 'US';
    const countryName = countryMap[countryCode] || countryCode;

    const prompt = `You are an expert caterer and menu planner specializing in authentic ${countryName} cuisine and others.
Event Details:
- Title: ${eventData.title || 'Event'}
- Theme/Description: ${eventData.description || 'Not specified'}
- Type: ${eventData.eventType || 'General Event'}
- Guests: ${eventData.guestCount || 100}
- Cuisine Preference: ${eventData.cuisine || 'Authentic Local'}
- Dietary Restrictions: ${eventData.dietary || 'None specified'}
- Catering Budget: ${eventData.cateringBudget}
- Location: ${eventData.location || countryName} (${countryCode})
${extraInstructions ? `\nSPECIAL USER INSTRUCTIONS:\n${extraInstructions}\n` : ''}

IMPORTANT: Respond ONLY with valid JSON in this detailed format:
{
  "menu": {
    "appetizers": [{"name": "Specific Dish Name", "quantity": "amount", "cost": 0, "description": "Description"}],
    "mains": [],
    "desserts": [],
    "beverages": []
  },
  "costBreakdown": { "appetizers": 0, "mains": 0, "desserts": 0, "beverages": 0, "total": 0, "costPerPerson": 0 },
  "dietaryAccommodations": [],
  "tips": []
}`;

    const text = await generateTextWithGemini(prompt);
    return JSON.parse(cleanJsonResponse(text));
  } catch (error) {
    console.error('Gemini API error:', error);
    throw new Error('Failed to generate menu suggestions');
  }
}

/**
 * Get AI-powered decor ideas
 */
export async function getDecorIdeas(eventData) {
  try {
    const countryMap = {
      US: 'United States',
      IN: 'India',
      GB: 'United Kingdom',
      AE: 'United Arab Emirates',
      AU: 'Australia',
      CA: 'Canada',
    };
    const countryCode = eventData.country || 'US';
    const countryName = countryMap[countryCode] || countryCode;

    const prompt = `You are an expert event decorator specializing in events in ${countryName}.
Event Details:
- Type: ${eventData.eventType || 'General Event'}
- Venue Type: ${eventData.venueType || 'Indoor'}
- Season: ${eventData.season || 'Spring'}
- Decor Budget: ${eventData.decorBudget}
- Style: ${eventData.style || 'Traditional'}
- Location: ${countryName} (${countryCode})

IMPORTANT: Respond ONLY with valid JSON in this exact format:
{
  "theme": "Theme Name",
  "description": "Description",
  "colorPalette": ["Color 1", "Color 2"],
  "decorItems": [{ "category": "Category", "items": "Item details", "cost": 0, "diyTip": "Tip" }],
  "totalCost": 0,
  "savingsTips": [],
  "shoppingList": []
}`;

    const text = await generateTextWithGemini(prompt);
    return JSON.parse(cleanJsonResponse(text));
  } catch (error) {
    console.error('Gemini API error:', error);
    throw new Error('Failed to generate decor ideas');
  }
}

/**
 * Get cost optimization suggestions
 */
export async function getCostOptimization(eventData) {
  try {
    const prompt = `You are an expert budget analyst for events. Analyze spending and provide optimization suggestions.
Event Details:
- Total Budget: $${eventData.totalBudget || 10000}
- Current Spending: $${eventData.currentSpending || 7500}
- Days Until Event: ${eventData.daysUntil || 60}
Current Expenses:
${JSON.stringify(eventData.expenses || [], null, 2)}

IMPORTANT: Respond ONLY with valid JSON in this exact format:
{
  "analysis": { "currentSpending": 7500, "projectedFinal": 9200, "percentageUsed": 75, "daysRemaining": 60, "status": "on-track", "alert": "Summary" },
  "savingsOpportunities": [{ "category": "Catering", "suggestion": "Suggestion", "savings": 450, "impact": "Low" }],
  "reallocations": [{ "from": "Decorations", "to": "Entertainment", "amount": 500, "reasoning": "Reason" }],
  "recommendations": ["Book remaining vendors"]
}`;

    const text = await generateTextWithGemini(prompt);
    return JSON.parse(cleanJsonResponse(text));
  } catch (error) {
    console.error('Gemini Optimization Error:', error);
    throw new Error('Failed to generate cost optimization suggestions');
  }
}

/**
 * Generate a predictive Smart Schedule
 */
export async function generateSchedule(eventData, userPrompt) {
  try {
    const prompt = `You are an expert event coordinator. Auto-generate a schedule based on: "${userPrompt}"
Event Details:
- Title: ${eventData.title || 'Event'}
- Type: ${eventData.eventType || 'General'}
- Date: ${eventData.date || 'Not set'}

IMPORTANT: Respond ONLY with valid JSON in this exact format:
{
  "scheduleItems": [
    { "title": "Guest Arrival", "description": "Welcome drinks.", "start_time": "14:00", "end_time": "14:30", "location": "Main Foyer" }
  ]
}`;

    const text = await generateTextWithGemini(prompt);
    return JSON.parse(cleanJsonResponse(text));
  } catch (error) {
    console.error('Gemini Schedule Error:', error);
    throw new Error('Failed to generate schedule');
  }
}

/**
 * Check if the AI should proactively greet the user based on event context
 */
export async function checkProactiveGreeting(userEvents) {
  try {
    if (!userEvents || userEvents.length === 0 || !hasLiveGeminiKey()) return null;

    const prompt = `You are a proactive event planning assistant. Review the user's upcoming events.
If an event is within 7 days and has an issue (e.g. low RSVP rate, missing venue), generate a short 1-2 sentence greeting.
Otherwise return NULL.
Events:
${JSON.stringify(userEvents, null, 2)}`;

    const text = (await generateTextWithGemini(prompt, { model: INVITE_TEXT_MODEL })).trim();
    if (!text || text === 'NULL' || text === '"NULL"' || text === 'null') return null;
    return text;
  } catch (error) {
    console.error('Gemini Proactive Greeting Error:', error);
    return null;
  }
}

/**
 * Generate a smart Gift Registry
 */
export async function generateGiftRegistry(eventData, userPrompt) {
  try {
    const prompt = `You are an expert gift concierge. Generate gift ideas based on: "${userPrompt}"
Event Details:
- Title: ${eventData.title || 'Event'}
- Type: ${eventData.eventType || 'General'}
- Date: ${eventData.date || 'Not set'}

IMPORTANT: Respond ONLY with valid JSON in this exact format:
{
  "gifts": [
    { "name": "Vitamix Blender", "description": "High-performance blender.", "estimated_price": 350.0, "priority": "High", "category": "Kitchen", "url": "https://www.amazon.com/s?k=vitamix+blender" }
  ]
}`;

    const text = await generateTextWithGemini(prompt);
    return JSON.parse(cleanJsonResponse(text));
  } catch (error) {
    console.error('Gemini Gift Registry Error:', error);
    throw new Error('Failed to generate gift registry');
  }
}

/**
 * Generate Intelligent Task Breakdown
 */
export async function generateTaskBreakdown(eventData, userPrompt) {
  try {
    const prompt = `You are an expert event planner. Generate a task checklist based on: "${userPrompt}"
Event Details:
- Title: ${eventData.title || 'Event'}
- Theme/Description: ${eventData.description || 'Not specified'}
- Type: ${eventData.eventType || 'General'}
- Location: ${eventData.location || 'Not specified'}
- Date: ${eventData.date || 'Not set'}

Categories must be one of: 'planning', 'booking', 'day-of', 'post-event'. Priorities: 'high', 'medium', 'low'.
IMPORTANT: Respond ONLY with valid JSON in this exact format:
{
  "tasks": [
    { "title": "Finalize Guest List", "category": "planning", "priority": "high", "deadline": "2026-05-01", "status": "not-started" }
  ]
}`;

    const text = await generateTextWithGemini(prompt);
    return JSON.parse(cleanJsonResponse(text));
  } catch (error) {
    console.error('Gemini Task Breakdown Error:', error);
    throw new Error('Failed to generate task breakdown');
  }
}

/**
 * Analyze Vendor Quote Text
 */
export async function analyzeQuote(quoteText, eventData) {
  try {
    const prompt = `You are an expert event planner and negotiator. Analyze this vendor quote:
"${quoteText}"
Event: ${eventData.title || 'Event'} (${eventData.eventType || 'General'})

IMPORTANT: Respond ONLY with valid JSON in this exact format:
{
  "vendor_name": "Name of Vendor",
  "category": "other",
  "total_cost": 1500.0,
  "included_items": ["Item 1"],
  "hidden_fees": ["18% gratuity not included"],
  "negotiation_tactics": ["Ask for a weekday discount"]
}`;

    const text = await generateTextWithGemini(prompt);
    return JSON.parse(cleanJsonResponse(text));
  } catch (error) {
    console.error('Gemini Quote Analysis Error:', error);
    throw new Error('Failed to analyze quote');
  }
}

/**
 * Check if the input is a valid receipt and extract details
 */
export async function analyzeReceipt(imagePart, mimeType = 'image/jpeg') {
  try {
    const ai = getGenAIClient();
    const prompt = `You are an expert expense tracker. Analyze this image.
1. Determine if this is a receipt, invoice, or bill. If NOT, return {"isReceipt": false}.
2. If it IS a receipt, extract amount, currency, date (YYYY-MM-DD), merchant, category ('food', 'transport', 'accommodation', 'activities', 'entertainment', 'other'), tax, tip, and lineItems.
IMPORTANT: Respond ONLY with valid JSON.`;

    const interaction = await ai.interactions.create({
      model: DEFAULT_MODEL,
      store: false,
      input: [
        { type: 'text', text: prompt },
        { type: 'image', data: imagePart, mime_type: mimeType },
      ],
    });

    return JSON.parse(cleanJsonResponse(interaction.output_text));
  } catch (error) {
    console.error('Gemini Receipt Analysis Error:', error);
    throw new Error('Failed to analyze receipt');
  }
}

/**
 * Legacy text invitation generator (now backed by generateSmartInviteDesign for backward compatibility)
 */
export async function generateInvitation(eventData, tone = 'Standard', theme = 'None') {
  const cleanTheme = theme === 'None' ? '' : theme;
  const design = await generateSmartInviteDesign(eventData, { tone, theme: cleanTheme });
  return `${design.supertitle}\n✨ ${design.headline} ✨\n\n${design.message}\n\n${design.dressCode ? `👗 Vibe / Attire: ${design.dressCode}` : ''}`.trim();
}

/**
 * Legacy image invitation data generator (kept for backward compatibility)
 */
export async function generateImageInvitationData(eventData, tone = 'Standard', theme = 'None') {
  const cleanTheme = theme === 'None' ? '' : theme;
  const design = await generateSmartInviteDesign(eventData, { tone, theme: cleanTheme });
  const preset = getThemeConfig(design.themeId);
  return {
    themeId: design.themeId,
    colors: {
      background: preset.bgMid,
      primaryText: preset.primaryText,
      accent: preset.accent,
    },
    typography: {
      headlineFont: preset.headlineFont,
      bodyFont: preset.bodyFont,
    },
    content: {
      supertitle: design.supertitle,
      headline: design.headline,
      dateAndTime: eventData.date ? new Date(eventData.date).toDateString() : 'Date TBD',
      location: eventData.venue?.name || eventData.location || 'Location TBD',
      footer: design.vibeTag || 'Tap to RSVP!',
    },
  };
}

/**
 * Parse natural language intent into a structured JSON action.
 */
export async function parseUserIntent(userMessage, currentContext = {}) {
  try {
    const prompt = `You are an intelligent AI Assistant built into the HostEze App.
Map the user's natural language command strictly to one of:
ADD_GUESTS, ADD_EXPENSE, CREATE_EVENT, UPDATE_EVENT, RSVP_GUEST, REMOVE_GUEST, GENERAL_CHAT.

CURRENT CONTEXT:
${JSON.stringify(currentContext, null, 2)}

USER MESSAGE:
"${userMessage}"

Respond ONLY with valid JSON:
{
  "action": "GENERAL_CHAT",
  "message": "...",
  "data": {}
}`;

    const text = await generateTextWithGemini(prompt);
    return JSON.parse(cleanJsonResponse(text));
  } catch (error) {
    console.error('Intent Parser Error DETAILS:', error);
    throw new Error('Failed to parse AI intent');
  }
}

/**
 * Get AI-powered venue details based on a location name or address
 */
export async function getVenueDetails(venueQuery) {
  try {
    const prompt = `You are an expert event planner and venue locator. Venue query: "${venueQuery}".
Respond ONLY with valid JSON:
{
  "name": "Exact Name of Venue",
  "address": "123 Main St, City, Country",
  "capacity": 200,
  "phone": "",
  "contact": "Event Coordinator",
  "amenities": ["Parking", "WiFi"],
  "notes": "Helpful summary"
}`;

    const text = await generateTextWithGemini(prompt, { model: INVITE_TEXT_MODEL });
    return JSON.parse(cleanJsonResponse(text));
  } catch (error) {
    console.error('Gemini Venue Details Error:', error);
    throw new Error('Failed to generate venue details');
  }
}
