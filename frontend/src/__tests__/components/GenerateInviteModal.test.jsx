import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GenerateInviteModal from '../../components/GenerateInviteModal';

const mockFetchEvents = vi.fn();

vi.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ token: 'test-jwt-token' }),
}));

vi.mock('../../context/AppContext', () => ({
    useApp: () => ({ fetchEvents: mockFetchEvents }),
}));

describe('GenerateInviteModal (Host AI Invite Studio)', () => {
    const sampleEvent = {
        id: 'evt-101',
        title: 'Diwali Night Gala',
        date: '2027-11-04T19:00:00.000Z',
        time: '7:00 PM',
        location: 'Grand Ballroom, Sydney',
        inviteDesign: {
            themeId: 'midnight-neon',
            supertitle: "YOU'RE INVITED",
            headline: 'Diwali Night Gala',
            message: 'Join us for lights and music!',
        },
    };

    beforeEach(() => {
        vi.clearAllMocks();
        // Polyfill HTMLDialogElement.showModal / close for jsdom
        HTMLDialogElement.prototype.showModal = vi.fn(function () {
            this.setAttribute('open', '');
        });
        HTMLDialogElement.prototype.close = vi.fn(function () {
            this.removeAttribute('open');
        });

        global.fetch = vi.fn(async (url, opts) => {
            if (String(url).includes('/invites/themes')) {
                return {
                    ok: true,
                    json: async () => ({ themes: [], sharedBackdrops: [] }),
                };
            }
            if (String(url).includes('/ai-invite-design')) {
                return {
                    ok: true,
                    json: async () => ({
                        inviteDesign: {
                            themeId: 'royal-marigold',
                            supertitle: 'FESTIVAL OF LIGHTS',
                            headline: 'Royal Diwali Celebration',
                            message: 'Celebrate with diyas, sweets, and dancing!',
                            dressCode: 'Festive Indian & Gold',
                            guestPerks: {
                                allowOpenRsvp: true,
                                askDietary: true,
                                enableSongRequests: true,
                                enablePotluck: false,
                                showGuestWall: true,
                            },
                        },
                        aiArtCredits: { tier: 'free', used: 0, limit: 2, remaining: 2 },
                    }),
                };
            }
            if (String(url).includes('/invite-design') && opts?.method === 'PUT') {
                const parsed = JSON.parse(opts.body);
                return {
                    ok: true,
                    json: async () => ({
                        success: true,
                        inviteDesign: parsed.inviteDesign,
                    }),
                };
            }
            return { ok: true, json: async () => ({}) };
        });
    });

    it('opens native <dialog> via showModal, runs AI Magic Style, switches themes, toggles perks, and saves design', async () => {
        const onClose = vi.fn();
        const onInviteGenerated = vi.fn();

        render(
            <GenerateInviteModal
                isOpen={true}
                onClose={onClose}
                event={sampleEvent}
                onInviteGenerated={onInviteGenerated}
            />
        );

        expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();
        expect(screen.getByText('AI Invite Studio')).toBeInTheDocument();

        // Enter vibe prompt & click AI Magic Style
        fireEvent.change(screen.getByLabelText(/Event Vibe or Theme Prompt/i), {
            target: { value: 'Royal Diwali marigolds and golden lanterns' },
        });
        fireEvent.click(screen.getByRole('button', { name: /Magic Style Copy & Theme/i }));

        // Verify live poster preview updates with AI response
        expect(await screen.findByText('Royal Diwali Celebration')).toBeInTheDocument();
        expect(screen.getByText(/Festive Indian & Gold/i)).toBeInTheDocument();
        expect(screen.getByText(/2 left/i)).toBeInTheDocument();

        // Verify Door Check-In QR Pass is OFF by default for personal/house parties
        const qrToggle = screen.getByLabelText(/Door Check-In QR Pass/i);
        expect(qrToggle.checked).toBe(false);

        // Toggle Potluck perk & Save Design
        fireEvent.click(screen.getByLabelText(/Potluck/i));
        fireEvent.click(screen.getByRole('button', { name: 'Save Design' }));

        await waitFor(() => {
            expect(onInviteGenerated).toHaveBeenCalledWith(
                expect.objectContaining({
                    themeId: 'royal-marigold',
                    headline: 'Royal Diwali Celebration',
                    guestPerks: expect.objectContaining({
                        enablePotluck: true,
                        enableQrPass: false,
                    }),
                })
            );
        });
    });

    it('copies group link synchronously inside the tap gesture without blocking on async save', async () => {
        const writeTextMock = vi.fn().mockResolvedValue(undefined);
        Object.assign(navigator, {
            clipboard: { writeText: writeTextMock },
        });

        render(
            <GenerateInviteModal
                isOpen={true}
                onClose={vi.fn()}
                event={{
                    ...sampleEvent,
                    location: '42 Example St, 42 Example St, Melbourne VIC 3000, Australia',
                }}
                onInviteGenerated={vi.fn()}
            />
        );

        // Deduplicated address should appear in preview without "42 Example St, 42 Example St"
        expect(screen.getByText(/42 Example St, Melbourne VIC 3000, Australia/i)).toBeInTheDocument();
        expect(screen.queryByText(/42 Example St, 42 Example St/i)).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Copy Group Link/i }));
        expect(writeTextMock).toHaveBeenCalledWith('https://events.hosteze.app/invite/evt-101');
        expect(await screen.findByText(/Group RSVP link copied!/i)).toBeInTheDocument();
    });

    it('shares BOTH the rendered Poster PNG image file and the RSVP link via Web Share API on mobile', async () => {
        // Mock minimal 2D canvas context in jsdom so synchronous poster rendering produces a PNG File
        const fakePngDataUrl =
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
        const getContextSpy = vi
            .spyOn(HTMLCanvasElement.prototype, 'getContext')
            .mockReturnValue({
                createLinearGradient: () => ({ addColorStop: () => {} }),
                createRadialGradient: () => ({ addColorStop: () => {} }),
                fillRect: () => {},
                beginPath: () => {},
                moveTo: () => {},
                arcTo: () => {},
                closePath: () => {},
                stroke: () => {},
                fill: () => {},
                fillText: () => {},
                measureText: (txt) => ({ width: String(txt).length * 10 }),
            });
        const toDataUrlSpy = vi
            .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
            .mockReturnValue(fakePngDataUrl);

        const shareMock = vi.fn().mockResolvedValue(undefined);
        const canShareMock = vi.fn().mockReturnValue(true);
        Object.assign(navigator, {
            share: shareMock,
            canShare: canShareMock,
        });

        render(
            <GenerateInviteModal
                isOpen={true}
                onClose={vi.fn()}
                event={sampleEvent}
                onInviteGenerated={vi.fn()}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: /Share on WhatsApp/i }));

        await waitFor(() => {
            expect(canShareMock).toHaveBeenCalled();
            expect(shareMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    files: [expect.any(File)],
                    text: expect.stringContaining('https://events.hosteze.app/invite/evt-101'),
                })
            );
        });

        const sharedFile = shareMock.mock.calls[0][0].files[0];
        expect(sharedFile.type).toBe('image/png');
        expect(sharedFile.name).toMatch(/\.png$/);

        getContextSpy.mockRestore();
        toDataUrlSpy.mockRestore();
    });
});
