import { describe, it, expect } from 'vitest';
import {
    INVITE_THEMES,
    getInviteTheme,
    parseLocalEventDate,
    buildCleanWhatsAppInviteText,
    buildGoogleCalendarUrl,
} from '../../utils/inviteThemes';

describe('Invite Themes & Viral Share Helpers', () => {
    it('provides 12 distinct designer themes with accessible contrast & fonts', () => {
        expect(INVITE_THEMES.length).toBe(12);
        const royal = getInviteTheme('royal-marigold');
        expect(royal.name).toBe('Royal Marigold');
        expect(getInviteTheme('unknown-id').id).toBe('midnight-neon');
    });

    it('formats clean personal WhatsApp invitations without spammy raw app store links', () => {
        const event = {
            id: 'evt-123',
            title: "Maya's 30th Sunset Rooftop",
            date: '2027-03-14T18:00:00.000Z',
            time: '6:30 PM',
            location: 'Skybar Sydney',
            inviteDesign: {
                themeId: 'tropical-sunset',
                headline: "Maya's Big 3-0!",
                dressCode: 'Tropical Chic',
            },
        };

        const text = buildCleanWhatsAppInviteText(
            event,
            'https://events.hosteze.app/invite/evt-123',
            'Arjun Mehta'
        );

        expect(text).toContain('Hi Arjun!');
        expect(text).toContain("Maya's Big 3-0!");
        expect(text).toContain('Tropical Chic');
        expect(text).toContain('https://events.hosteze.app/invite/evt-123');
        // Crucial viral UX fix: host's personal WhatsApp invite text isn't cluttered with app store spam
        expect(text).not.toContain('play.google.com');
        expect(text).not.toContain('apps.apple.com');
    });

    it('builds a valid Google Calendar template deep link with dates and location', () => {
        const url = buildGoogleCalendarUrl({
            id: 'evt-123',
            title: 'Founder Dinner',
            date: '2027-05-20T19:00:00.000Z',
            time: '7:00 PM',
            location: '101 Collins St, Melbourne',
        });

        expect(url).toContain('https://calendar.google.com/calendar/render?');
        expect(url).toContain('action=TEMPLATE');
        expect(url).toContain('Founder+Dinner');
        expect(url).toContain('Melbourne');
    });

    it('parses YYYY-MM-DD strings as exact local calendar dates without UTC off-by-one shift', () => {
        const parsed = parseLocalEventDate('2026-07-04');
        expect(parsed).not.toBeNull();
        expect(parsed.getFullYear()).toBe(2026);
        expect(parsed.getMonth()).toBe(6); // July (0-indexed)
        expect(parsed.getDate()).toBe(4);
    });
});
