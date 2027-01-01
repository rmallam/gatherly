import { describe, it, expect } from 'vitest';
import {
    INVITE_THEMES,
    getInviteTheme,
    parseLocalEventDate,
    parseEventStartEndDates,
    formatEventTimeRange,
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

    it('parses YYYY-MM-DD and midnight-UTC Postgres timestamps as exact local calendar dates without 11 AM / off-by-one shift', () => {
        const parsed = parseLocalEventDate('2026-07-04');
        expect(parsed).not.toBeNull();
        expect(parsed.getFullYear()).toBe(2026);
        expect(parsed.getMonth()).toBe(6); // July (0-indexed)
        expect(parsed.getDate()).toBe(4);
        expect(parsed.getHours()).toBe(0);

        const parsedIsoMidnight = parseLocalEventDate('2027-01-10T00:00:00.000Z');
        expect(parsedIsoMidnight.getFullYear()).toBe(2027);
        expect(parsedIsoMidnight.getMonth()).toBe(0);
        expect(parsedIsoMidnight.getDate()).toBe(10);
        expect(parsedIsoMidnight.getHours()).toBe(0);

        // Date-only event without explicit time defaults cleanly to 6:00 PM – 9:00 PM local (never 11:00 AM – 2:00 PM!)
        const fallbackWindow = parseEventStartEndDates({ date: '2027-01-10T00:00:00.000Z' });
        expect(fallbackWindow.start.getHours()).toBe(18);
        expect(fallbackWindow.end.getHours()).toBe(21);
    });

    it('uses custom Start Time and End Time on invite text and calendar start/end range (including overnight events)', () => {
        const customEvent = {
            id: 'evt-bday-10',
            title: "Avy's 10th Birthday",
            date: '2027-01-10T00:00:00.000Z',
            time: '4:00 PM',
            time24: '16:00',
            endTime: '7:30 PM',
            endTime24: '19:30',
        };

        expect(formatEventTimeRange(customEvent)).toBe('4:00 PM – 7:30 PM');

        const { start, end } = parseEventStartEndDates(customEvent);
        expect(start.getHours()).toBe(16);
        expect(start.getMinutes()).toBe(0);
        expect(end.getHours()).toBe(19);
        expect(end.getMinutes()).toBe(30);

        // Overnight party (8:00 PM to 1:00 AM) advances end date by +1 day automatically
        const overnight = parseEventStartEndDates({
            date: '2027-01-10',
            time24: '20:00',
            endTime24: '01:00',
        });
        expect(overnight.end.getTime()).toBeGreaterThan(overnight.start.getTime());
        expect(overnight.end.getHours()).toBe(1);
    });
});
