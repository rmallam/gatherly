import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PartyPhotoAlbum from '../../components/PartyPhotoAlbum';

describe('PartyPhotoAlbum (Zero-Login Guest Photo Drop & Host Moderation)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        HTMLDialogElement.prototype.showModal = vi.fn(function () {
            this.setAttribute('open', '');
        });
        HTMLDialogElement.prototype.close = vi.fn(function () {
            this.removeAttribute('open');
        });
    });

    const sampleEvent = {
        id: 'evt-party-10',
        title: "Avy's 10th Soccer Party",
    };

    const samplePhotos = [
        {
            id: 'photo-1',
            event_id: 'evt-party-10',
            guest_id: 'guest-99',
            uploader_name: 'Priya S.',
            uploader_role: 'guest',
            image_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
            caption: 'Goal celebration!',
        },
    ];

    it('prompts un-RSVPd visitors to complete 5-second RSVP first when tapping Drop Party Photos', () => {
        const onRequireRsvp = vi.fn();
        render(
            <PartyPhotoAlbum
                event={sampleEvent}
                mode="guest"
                guest={null}
                initialPhotos={samplePhotos}
                onRequireRsvp={onRequireRsvp}
            />
        );

        expect(screen.getByText(/Shared Party Photo Album/i)).toBeInTheDocument();
        expect(screen.getByText(/Priya S\./i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Drop Party Photos/i }));

        expect(onRequireRsvp).toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent(/Tap "Going" or "Maybe"/i);
    });

    it('opens lightbox and exposes Delete moderation button for Host mode', () => {
        render(
            <PartyPhotoAlbum
                event={sampleEvent}
                mode="host"
                initialPhotos={samplePhotos}
            />
        );

        expect(screen.getByRole('button', { name: /Ask Guests for Photos/i })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /View photo shared by Priya S\./i }));
        expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();
        expect(screen.getByRole('button', { name: /Delete/i })).toBeInTheDocument();
    });
});
