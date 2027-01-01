import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import EditEventModal from '../../components/EditEventModal';

const mockUpdateEvent = vi.fn().mockResolvedValue(undefined);
const mockFetchEvents = vi.fn();

vi.mock('../../context/AppContext', () => ({
    useApp: () => ({
        updateEvent: mockUpdateEvent,
        fetchEvents: mockFetchEvents,
    }),
}));

describe('EditEventModal', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        HTMLDialogElement.prototype.showModal = vi.fn(function () {
            this.setAttribute('open', '');
        });
        HTMLDialogElement.prototype.close = vi.fn(function () {
            this.removeAttribute('open');
        });
    });

    it('pre-fills existing event date/title/location without timezone shift and saves updated date & time', async () => {
        const onClose = vi.fn();
        const sampleEvent = {
            id: 'evt-edit-1',
            title: "Avy's 10th Birthday",
            date: '2027-01-07T00:00:00.000Z',
            time: '5:00 PM',
            location: '42 Example St, 42 Example St, Melbourne VIC 3000',
            description: 'Superstar party',
            guests: [{ id: 'g1', name: 'Alex' }],
        };

        render(<EditEventModal isOpen={true} onClose={onClose} event={sampleEvent} />);

        expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();

        const dateInput = screen.getByLabelText(/Event Date/i);
        const timeInput = screen.getByLabelText(/Start Time/i);
        const endTimeInput = screen.getByLabelText(/End Time/i);
        const locInput = screen.getByLabelText(/Location \/ Address/i);

        expect(dateInput.value).toBe('2027-01-07');
        expect(timeInput.value).toBe('17:00');
        expect(endTimeInput.value).toBe('');
        expect(locInput.value).toBe('42 Example St, Melbourne VIC 3000');

        fireEvent.change(dateInput, { target: { value: '2027-01-09' } });
        fireEvent.change(timeInput, { target: { value: '18:30' } });
        fireEvent.change(endTimeInput, { target: { value: '22:00' } });
        fireEvent.change(locInput, { target: { value: '100 Harbour Esplanade, Docklands VIC' } });

        fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

        await waitFor(() => {
            expect(mockUpdateEvent).toHaveBeenCalledWith(
                'evt-edit-1',
                expect.objectContaining({
                    title: "Avy's 10th Birthday",
                    date: '2027-01-09',
                    time: '6:30 PM',
                    time24: '18:30',
                    endTime: '10:00 PM',
                    endTime24: '22:00',
                    location: '100 Harbour Esplanade, Docklands VIC',
                    venue: { name: '', address: '100 Harbour Esplanade, Docklands VIC' },
                })
            );
            expect(onClose).toHaveBeenCalled();
        });
    });
});
