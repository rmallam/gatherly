import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PartyGamesArena from '../../components/PartyGamesArena';

vi.mock('canvas-confetti', () => ({
    default: vi.fn(),
}));

describe('PartyGamesArena (Host Console & Zero-Login Guest Live Arena)', () => {
    const sampleEvent = {
        id: 'evt-party-10',
        title: 'Avy Turns Double Digits',
    };

    beforeEach(() => {
        vi.clearAllMocks();
        global.EventSource = undefined;
    });

    it('stays completely hidden on public invitation when no game has been launched yet', async () => {
        global.fetch = vi.fn(async () => ({
            ok: true,
            json: async () => ({ games: [], activeGameId: null }),
        }));

        const { container } = render(
            <PartyGamesArena event={sampleEvent} mode="guest" guest={null} />
        );

        await waitFor(() => expect(global.fetch).toHaveBeenCalled());
        expect(container.querySelector('#games')).toBeNull();
    });

    it('renders interactive 3x9 Tambola ticket and prize claims for zero-login RSVP guest when live', async () => {
        const mockTicket = [
            [1, null, 22, null, 45, null, 61, null, 88],
            [null, 14, null, 33, null, 52, null, 74, 90],
            [7, 19, null, 38, 49, null, 68, null, null],
        ];

        global.fetch = vi.fn(async () => ({
            ok: true,
            json: async () => ({
                activeGameId: 'game-tambola-1',
                games: [
                    {
                        id: 'game-tambola-1',
                        gameType: 'tambola',
                        title: '🎟️ Live Party Tambola',
                        status: 'live',
                        playerCount: 12,
                        state: {
                            calledNumbers: [1, 7, 14, 22, 45, 10],
                            lastNumber: 10,
                            lastCallout: 'Big Double Digits — Number 10!',
                            isPaused: true,
                            activeAnnouncement: {
                                id: 'ann-1',
                                type: 'prize_won',
                                prizeKey: 'early_five',
                                prizeLabel: '⚡ Early Five',
                                winnerName: 'Priya S.',
                                verifiedNumbers: [1, 7, 14, 22, 45],
                                totalCalledAtWin: 6,
                            },
                            enabledPrizes: ['early_five', 'top_line', 'full_house'],
                            prizes: {
                                early_five: {
                                    winnerName: 'Priya S.',
                                    verifiedNumbers: [1, 7, 14, 22, 45],
                                },
                            },
                        },
                        myPlayer: {
                            displayName: 'Vikram R.',
                            ticket: mockTicket,
                            marked: [1],
                            score: 0,
                        },
                    },
                ],
            }),
        }));

        render(
            <PartyGamesArena
                event={sampleEvent}
                mode="guest"
                guest={{ id: 'g-1', name: 'Vikram Rao', rsvp_status: 'going' }}
                guestToken={'a'.repeat(64)}
            />
        );

        expect(await screen.findByText(/Big Double Digits — Number 10!/i)).toBeInTheDocument();
        expect(screen.getByText(/Priya S. finished ⚡ Early Five!/i)).toBeInTheDocument();
        expect(screen.getByText(/Game Paused • Auto-Verified by HostEze/i)).toBeInTheDocument();
        expect(screen.getByText('✓ 45')).toBeInTheDocument();
        expect(screen.getByText(/Vikram R.'s Ticket/i)).toBeInTheDocument();
        const calledBtn = screen.getByRole('button', { name: '22' });
        const uncalledBtn = screen.getByRole('button', { name: '88' });
        expect(calledBtn).not.toHaveClass('tambola-cell-called');
        expect(uncalledBtn).toHaveAttribute('aria-pressed', 'false');

        // Tapping uncalled number 88 MUST NOT mark it green and shows inline ticket hint!
        fireEvent.click(uncalledBtn);
        expect(uncalledBtn).toHaveAttribute('aria-pressed', 'false');
        expect(screen.getByText(/88 hasn't been called yet/i)).toBeInTheDocument();
    });

    it('renders Host Games Console tabs ($0 Tambola, Trivia Packs, Lucky Wheel) and launches Tambola', async () => {
        let launched = false;
        global.fetch = vi.fn(async (url, opts) => {
            if (String(url).includes('/games/catalog')) {
                return {
                    ok: true,
                    json: async () => ({
                        tambolaPrizes: [{ key: 'full_house', label: '👑 Full House' }],
                        triviaPacks: [
                            {
                                id: 'soccer_champions',
                                name: '⚽ Soccer & World Cup Mania',
                                questionCount: 1,
                                questions: [
                                    {
                                        question: 'Players on pitch?',
                                        options: ['9', '10', '11', '12'],
                                        correctIndex: 2,
                                    },
                                ],
                            },
                        ],
                    }),
                };
            }
            if (String(url).endsWith('/games') && opts?.method === 'POST') {
                launched = true;
                return {
                    ok: true,
                    json: async () => ({ success: true, game: { id: 'g-new' } }),
                };
            }
            return {
                ok: true,
                json: async () => ({
                    activeGameId: launched ? 'g-new' : null,
                    games: launched
                        ? [
                              {
                                  id: 'g-new',
                                  gameType: 'tambola',
                                  title: '🎟️ Live Party Tambola',
                                  status: 'live',
                                  playerCount: 0,
                                  state: {
                                      calledNumbers: [],
                                      enabledPrizes: ['full_house'],
                                      prizes: {},
                                  },
                              },
                          ]
                        : [],
                }),
            };
        });

        render(
            <PartyGamesArena
                event={{
                    ...sampleEvent,
                    guests: [{ id: 'g-42', name: 'Neha Kapoor', phone: '+61400123456' }],
                }}
                mode="host"
            />
        );

        expect(await screen.findByText(/Live Party Games Console/i)).toBeInTheDocument();
        expect(screen.getByText(/Personal 1-Tap Game Links per Guest/i)).toBeInTheDocument();
        expect(screen.getByText('Neha Kapoor')).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /Tambola/i })).toHaveAttribute(
            'aria-selected',
            'true'
        );

        fireEvent.click(screen.getByRole('button', { name: /Start New Live Tambola Round/i }));

        expect(await screen.findByRole('button', { name: /Call Next Number/i })).toBeInTheDocument();
    });

    it('keeps recently finished games visible on the guest arena so players see the Winner Podium', async () => {
        global.fetch = vi.fn(async () => ({
            ok: true,
            json: async () => ({
                activeGameId: null,
                games: [
                    {
                        id: 'game-trivia-done',
                        gameType: 'trivia',
                        title: '⚡ Party Trivia Showdown',
                        status: 'finished',
                        updatedAt: new Date().toISOString(),
                        playerCount: 5,
                        state: {
                            currentQuestionIndex: 0,
                            questionState: 'revealed',
                            questions: [
                                {
                                    question: 'Best party app?',
                                    options: ['HostEze', 'Paper', 'Fax', 'Pager'],
                                    correctIndex: 0,
                                },
                            ],
                        },
                        leaderboard: [{ playerKey: 'p1', displayName: 'Aarav K.', score: 1350 }],
                    },
                ],
            }),
        }));

        render(
            <PartyGamesArena
                event={sampleEvent}
                mode="guest"
                guest={{ id: 'g-1', name: 'Aarav Kumar', rsvp_status: 'going' }}
                guestToken={'b'.repeat(64)}
            />
        );

        expect(await screen.findByText(/Aarav K\./i)).toBeInTheDocument();
    });

    it('shows paused unfinished games on Host Console and resumes paused Tambola in 1 tap while Trivia is live', async () => {
        const actionCalls = [];
        global.fetch = vi.fn(async (url, opts) => {
            if (String(url).includes('/games/catalog')) {
                return {
                    ok: true,
                    json: async () => ({ tambolaPrizes: [], triviaPacks: [] }),
                };
            }
            if (String(url).includes('/action') && opts?.method === 'POST') {
                const body = JSON.parse(opts.body);
                actionCalls.push({ url: String(url), action: body.action });
                return {
                    ok: true,
                    json: async () => ({
                        success: true,
                        game: {
                            id: 'tambola-paused-1',
                            gameType: 'tambola',
                            title: '🎟️ Live Party Tambola',
                            status: 'live',
                            state: { calledNumbers: [4, 19, 77], isPaused: false },
                        },
                    }),
                };
            }
            return {
                ok: true,
                json: async () => ({
                    activeGameId: 'trivia-live-1',
                    games: [
                        {
                            id: 'trivia-live-1',
                            gameType: 'trivia',
                            title: '⚽ Soccer Mania',
                            status: 'live',
                            playerCount: 8,
                            state: {
                                currentQuestionIndex: 0,
                                totalQuestions: 5,
                                questionStatus: 'open',
                                questions: [
                                    {
                                        question: 'Players on pitch?',
                                        options: ['9', '10', '11', '12'],
                                        correctIndex: 2,
                                    },
                                ],
                            },
                        },
                        {
                            id: 'tambola-paused-1',
                            gameType: 'tambola',
                            title: '🎟️ Live Party Tambola',
                            status: 'paused',
                            playerCount: 14,
                            state: {
                                calledNumbers: [4, 19, 77],
                                isPaused: true,
                                enabledPrizes: ['full_house'],
                                prizes: {},
                            },
                        },
                    ],
                }),
            };
        });

        render(<PartyGamesArena event={sampleEvent} mode="host" />);

        expect(await screen.findByText(/Unfinished Games Paused/i)).toBeInTheDocument();
        expect(screen.getByText(/3\/90 called • 14 tickets saved/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Resume Game/i }));

        await waitFor(() =>
            expect(actionCalls).toContainEqual({
                url: expect.stringContaining('/games/tambola-paused-1/action'),
                action: 'resume_game',
            })
        );
    });

    it('renders Kids vs. Parents Tug-of-War scoreboard and 1-tap Team Kids / Team Parents picker for guests', async () => {
        const teamPicks = [];
        global.fetch = vi.fn(async (url, opts) => {
            if (String(url).includes('/team') && opts?.method === 'POST') {
                const body = JSON.parse(opts.body);
                teamPicks.push(body.team);
                return {
                    ok: true,
                    json: async () => ({
                        success: true,
                        team: body.team,
                        game: {
                            id: 'kvp-1',
                            gameType: 'trivia',
                            title: '⚡ Kids vs. Parents: Emoji Decoder',
                            status: 'live',
                            playerCount: 5,
                            state: {
                                teamMode: 'kids_vs_parents',
                                teamStandings: {
                                    kids: { playerCount: 3, avgScore: 1400 },
                                    parents: { playerCount: 2, avgScore: 950 },
                                    leader: 'kids',
                                    leadMargin: 450,
                                },
                                currentQuestionIndex: 0,
                                totalQuestions: 10,
                                questionStatus: 'open',
                                questions: [
                                    {
                                        question: '🦁 👑 🌅 🐗 — Decode this famous animated movie!',
                                        options: ['Madagascar', 'The Lion King', 'Zootopia', 'Cars'],
                                    },
                                ],
                            },
                            myPlayer: {
                                displayName: 'Aryan K.',
                                marked: { _team: 'kids' },
                                score: 0,
                                team: 'kids',
                            },
                        },
                    }),
                };
            }
            return {
                ok: true,
                json: async () => ({
                    activeGameId: 'kvp-1',
                    games: [
                        {
                            id: 'kvp-1',
                            gameType: 'trivia',
                            title: '⚡ Kids vs. Parents: Emoji Decoder',
                            status: 'live',
                            playerCount: 4,
                            state: {
                                teamMode: 'kids_vs_parents',
                                teamStandings: {
                                    kids: { playerCount: 2, avgScore: 1400 },
                                    parents: { playerCount: 2, avgScore: 950 },
                                    leader: 'kids',
                                    leadMargin: 450,
                                },
                                currentQuestionIndex: 0,
                                totalQuestions: 10,
                                questionStatus: 'open',
                                questions: [
                                    {
                                        question: '🦁 👑 🌅 🐗 — Decode this famous animated movie!',
                                        options: ['Madagascar', 'The Lion King', 'Zootopia', 'Cars'],
                                    },
                                ],
                            },
                        },
                    ],
                }),
            };
        });

        render(
            <PartyGamesArena
                event={sampleEvent}
                mode="guest"
                guest={{ id: 'g-kid', name: 'Aryan Kid', rsvp_status: 'going' }}
                guestToken={'c'.repeat(64)}
            />
        );

        expect(await screen.findByText(/Kids Lead \+450!/i)).toBeInTheDocument();
        expect(screen.getByText(/Decode this famous animated movie/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Team Kids/i }));

        await waitFor(() => expect(teamPicks).toEqual(['kids']));
        expect(await screen.findByText(/Playing for/i)).toBeInTheDocument();
    });
});
