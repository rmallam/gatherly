import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import PublicInvitation from '../../pages/PublicInvitation';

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
});
