import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import PublicInvitation from '../../pages/PublicInvitation';
import { computeEventHeadcountBreakdown } from '../../utils/guestBreakdownUtils';

const mockFetchPublicEvent = vi.fn();
const mockSubmitPublicRSVP = vi.fn();

vi.mock('../../context/AppContext', () => ({
    useApp: () => ({
        fetchPublicEvent: mockFetchPublicEvent,
        submitPublicRSVP: mockSubmitPublicRSVP,
    }),
}));

vi.mock('canvas-confetti', () => ({
    default: vi.fn(),
}));

describe('PublicInvitation Interactive Open-Link Guest Flow', () => {
    const sampleEvent = {
        id: 'evt-safari-5',
        title: "Aarav's 5th Jungle Safari",
        user_name: 'Rakesh',
        date: '2027-08-15T16:00:00.000Z',
        time: '4:00 PM',
        location: 'Royal Botanic Gardens, Melbourne',
        inviteDesign: {
            themeId: 'safari-fiesta',
            supertitle: "LET'S CELEBRATE!",
            headline: "Aarav's Safari Adventure",
            message: 'Put on your explorer hats for cake, games, and magic!',
            dressCode: 'Safari Green & Gold',
            vibeTag: 'Kids Fiesta',
            guestPerks: {
                allowOpenRsvp: true,
                askDietary: true,
                enableSongRequests: true,
                enablePotluck: true,
                showGuestWall: true,
            },
        },
        socialProof: {
            goingCount: 5,
            maybeCount: 1,
            attendees: [
                {
                    id: 'g-1',
                    displayName: 'Neha K.',
                    initials: 'NK',
                    status: 'going',
                    partySize: 2,
                    note: 'Bringing cupcakes!',
                },
            ],
            playlist: [{ song: 'Hakuna Matata', by: 'Neha K.' }],
            potluckList: [{ item: 'Cupcakes', by: 'Neha K.' }],
        },
    };

    beforeEach(() => {
        vi.clearAllMocks();
        const store = new Map();
        Object.defineProperty(window, 'localStorage', {
            configurable: true,
            value: {
                getItem: (k) => (store.has(k) ? store.get(k) : null),
                setItem: (k, v) => store.set(k, String(v)),
                clear: () => store.clear(),
            },
        });
        mockFetchPublicEvent.mockResolvedValue(sampleEvent);
    });

    it('renders themed poster details, utility pills, social proof, and allows open-link Self-RSVP without ?guest param', async () => {
        mockSubmitPublicRSVP.mockResolvedValue({
            success: true,
            guestToken: 'a'.repeat(64),
            guest: {
                id: 'new-guest-99',
                name: 'Vikram Rao',
                rsvp: true,
                rsvp_status: 'going',
                expected_party_size: 2,
                dietary_restrictions: 'Vegetarian',
                song_request: 'Jai Ho',
            },
        });

        render(
            <MemoryRouter initialEntries={['/invite/evt-safari-5']}>
                <Routes>
                    <Route path="/invite/:id" element={<PublicInvitation />} />
                </Routes>
            </MemoryRouter>
        );

        // Wait for themed headline & social proof
        expect(await screen.findByText("Aarav's Safari Adventure")).toBeInTheDocument();
        expect(screen.getByText(/Safari Green & Gold/i)).toBeInTheDocument();
        expect(screen.getByText(/5 Going/i)).toBeInTheDocument();
        expect(screen.getByText(/Hakuna Matata/i)).toBeInTheDocument();
        expect(screen.getByText(/Google Calendar/i)).toBeInTheDocument();

        // Tap "Going" on an open WhatsApp group link (no ?guest= parameter)
        fireEvent.click(screen.getByRole('button', { name: /Going/i }));

        // Fill in 10-second Self-RSVP form
        fireEvent.change(screen.getByLabelText(/Your Name/i), {
            target: { value: 'Vikram Rao' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Increase party size' }));
        fireEvent.click(screen.getByRole('button', { name: 'Vegetarian' }));
        fireEvent.change(screen.getByLabelText(/Suggest a Song/i), {
            target: { value: 'Jai Ho' },
        });

        fireEvent.click(screen.getByRole('button', { name: /Confirm My RSVP/i }));

        await waitFor(() => {
            expect(mockSubmitPublicRSVP).toHaveBeenCalledWith(
                'evt-safari-5',
                expect.objectContaining({
                    name: 'Vikram Rao',
                    response: 'going',
                    partySize: 2,
                    dietaryRestrictions: 'Vegetarian',
                    songRequest: 'Jai Ho',
                })
            );
        });

        // By default (house/birthday parties), QR Pass is OFF while Shared Party Photo Album appears cleanly
        expect(await screen.findByText(/Can't wait to celebrate with you/i)).toBeInTheDocument();
        expect(screen.queryByText(/Door Check-In Pass/i)).not.toBeInTheDocument();
        expect(screen.getByText(/Shared Party Photo Album/i)).toBeInTheDocument();
        expect(screen.getByText(/Loved this interactive invite/i)).toBeInTheDocument();
    });

    it('renders sleek theme-matched Door Check-In Pass when host opts in via enableQrPass', async () => {
        mockFetchPublicEvent.mockResolvedValue({
            ...sampleEvent,
            inviteDesign: {
                ...sampleEvent.inviteDesign,
                guestPerks: {
                    ...sampleEvent.inviteDesign.guestPerks,
                    enableQrPass: true,
                },
            },
        });
        mockSubmitPublicRSVP.mockResolvedValue({
            success: true,
            guestToken: 'b'.repeat(64),
            guest: {
                id: 'new-guest-100',
                name: 'Ananya Sen',
                rsvp: true,
                rsvp_status: 'going',
                expected_party_size: 1,
            },
        });

        const { container } = render(
            <MemoryRouter initialEntries={['/invite/evt-safari-5']}>
                <Routes>
                    <Route path="/invite/:id" element={<PublicInvitation />} />
                </Routes>
            </MemoryRouter>
        );

        expect(await screen.findByText("Aarav's Safari Adventure")).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Going/i }));
        fireEvent.change(screen.getByLabelText(/Your Name/i), {
            target: { value: 'Ananya Sen' },
        });
        fireEvent.click(screen.getByRole('button', { name: /Confirm RSVP & Get QR Pass/i }));

        expect(await screen.findByText(/Door Check-In Pass/i)).toBeInTheDocument();
        expect(container.querySelector('.themed-qr-pass')).not.toBeNull();
    });

    it('lets guests pick Kids Age Groups and split Veg / Non-Veg counts, and aggregates Host Overview breakdowns accurately', async () => {
        mockSubmitPublicRSVP.mockResolvedValue({
            success: true,
            guestToken: 'c'.repeat(64),
            guest: {
                id: 'family-guest-1',
                name: 'Rohit Malhotra',
                rsvp: true,
                rsvp_status: 'going',
                expected_party_size: 4,
                adults_count: 2,
                kids_count: 2,
                kids_ages: ['0-4', '10-13'],
                veg_count: 1,
                non_veg_count: 3,
                dietary_restrictions: '1 Veg, 3 Non-Veg • Nut Allergy',
            },
        });

        render(
            <MemoryRouter initialEntries={['/invite/evt-safari-5']}>
                <Routes>
                    <Route path="/invite/:id" element={<PublicInvitation />} />
                </Routes>
            </MemoryRouter>
        );

        expect(await screen.findByText("Aarav's Safari Adventure")).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Going/i }));
        fireEvent.change(screen.getByLabelText(/Your Name/i), {
            target: { value: 'Rohit Malhotra' },
        });

        // 2 Adults + 2 Kids
        fireEvent.click(screen.getByRole('button', { name: 'Increase party size' }));
        fireEvent.click(screen.getByRole('button', { name: 'Increase kids count' }));
        fireEvent.click(screen.getByRole('button', { name: 'Increase kids count' }));

        // Pick age groups for Kid 1 (0–4 yrs) and Kid 2 (10–13 yrs)
        fireEvent.click(screen.getByRole('button', { name: /Kid 1 age 0–4 yrs/i }));
        fireEvent.click(screen.getByRole('button', { name: /Kid 2 age 10–13 yrs/i }));

        // Split food: Both (Split) -> adjust to 1 Veg, 3 Non-Veg + Nut Allergy
        fireEvent.click(screen.getByRole('button', { name: 'Both Veg and Non-Veg' }));
        fireEvent.click(screen.getByRole('button', { name: 'Decrease veg count' }));
        fireEvent.click(screen.getByRole('button', { name: 'Nut Allergy' }));

        fireEvent.click(screen.getByRole('button', { name: /Confirm My RSVP/i }));

        await waitFor(() => {
            expect(mockSubmitPublicRSVP).toHaveBeenCalledWith(
                'evt-safari-5',
                expect.objectContaining({
                    name: 'Rohit Malhotra',
                    partySize: 4,
                    adultsCount: 2,
                    kidsCount: 2,
                    kidsAges: ['0-4', '10-13'],
                    foodPreference: 'mixed',
                    vegCount: 1,
                    nonVegCount: 3,
                    dietaryRestrictions: '1 Veg, 3 Non-Veg • Nut Allergy',
                })
            );
        });

        // Verify Host Overview breakdown utility aggregates Adults, Kids Age Groups, Veg, Non-Veg & Allergies
        const breakdown = computeEventHeadcountBreakdown([
            {
                name: 'Rohit Malhotra',
                rsvp_status: 'going',
                expected_party_size: 4,
                adults_count: 2,
                kids_count: 2,
                kids_ages: ['0-4', '10-13'],
                veg_count: 1,
                non_veg_count: 3,
                dietary_restrictions: '1 Veg, 3 Non-Veg • Nut Allergy',
            },
            {
                name: 'Priya Iyer',
                rsvp_status: 'going',
                expected_party_size: 3,
                adults_count: 2,
                kids_count: 1,
                kids_ages: ['10-13'],
                veg_count: 3,
                non_veg_count: 0,
                dietary_restrictions: 'Vegetarian',
            },
        ]);

        expect(breakdown.going.totalHeadcount).toBe(7);
        expect(breakdown.going.adults).toBe(4);
        expect(breakdown.going.kids).toBe(3);
        expect(breakdown.going.veg).toBe(4);
        expect(breakdown.going.nonVeg).toBe(3);
        expect(
            breakdown.kidsAgeBreakdown.find((b) => b.key === '0-4')?.goingCount
        ).toBe(1);
        expect(
            breakdown.kidsAgeBreakdown.find((b) => b.key === '10-13')?.goingCount
        ).toBe(2);
        expect(breakdown.specialDietarySummary[0]).toEqual({
            label: 'Nut Allergy',
            count: 1,
            names: ['Rohit Malhotra'],
        });
    });

    it('organizes RSVP, Games, Who’s Coming, and Photos into accessible tabs with keyboard and #games hash navigation', async () => {
        render(
            <MemoryRouter initialEntries={['/invite/evt-safari-5#games']}>
                <Routes>
                    <Route path="/invite/:id" element={<PublicInvitation />} />
                </Routes>
            </MemoryRouter>
        );

        expect(await screen.findByText("Aarav's Safari Adventure")).toBeInTheDocument();

        const rsvpTab = screen.getByRole('tab', { name: /RSVP/i });
        const gamesTab = screen.getByRole('tab', { name: /Games/i });
        const guestsTab = screen.getByRole('tab', { name: /Who's Coming/i });
        const photosTab = screen.getByRole('tab', { name: /Photos/i });

        // #games hash opens the Games tab directly with calm pre-game waiting card
        expect(gamesTab).toHaveAttribute('aria-selected', 'true');
        expect(rsvpTab).toHaveAttribute('aria-selected', 'false');
        expect(screen.getByText(/Waiting for the Host to Start a Game/i)).toBeVisible();

        // Tap Who's Coming tab -> reveals guest wall & playlist cleanly
        fireEvent.click(guestsTab);
        expect(guestsTab).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText(/Hakuna Matata/i)).toBeVisible();

        // ArrowRight keyboard navigation moves from Who's Coming -> Photos tab
        fireEvent.keyDown(screen.getByRole('tablist', { name: /Invitation sections/i }), {
            key: 'ArrowRight',
        });
        expect(photosTab).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText(/Shared Party Photo Album/i)).toBeVisible();
    });
});
