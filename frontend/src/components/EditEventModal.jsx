import React, { useState, useEffect, useRef, useId } from 'react';
import { X, Calendar, Clock, MapPin } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useBackButton } from '../hooks/useBackButton';
import {
    formatCleanVenueLine,
    formatTime12Hour,
    toTimeInputValue,
} from '../utils/inviteThemes';
import './EditEventModal.css';

function toDateInputValue(rawDate) {
    if (!rawDate) return '';
    const str = String(rawDate);
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
        return str.slice(0, 10);
    }
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) return '';
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function addHoursToTime24(hhmm, hoursToAdd) {
    if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '';
    const [hStr, mStr] = hhmm.split(':');
    const nextH = (parseInt(hStr, 10) + hoursToAdd) % 24;
    return `${String(nextH).padStart(2, '0')}:${mStr}`;
}

const EditEventModal = ({ isOpen, onClose, event }) => {
    const uid = useId();
    const dialogRef = useRef(null);
    const titleInputRef = useRef(null);
    const { updateEvent, fetchEvents } = useApp();

    const [title, setTitle] = useState('');
    const [date, setDate] = useState('');
    const [time24, setTime24] = useState('');
    const [endTime24, setEndTime24] = useState('');
    const [location, setLocation] = useState('');
    const [description, setDescription] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');

    useBackButton(onClose, Boolean(isOpen && event));

    useEffect(() => {
        if (!isOpen || !event) return;
        setTitle(event.title || '');
        setDate(toDateInputValue(event.date));
        setTime24(
            toTimeInputValue(
                event.time24 || event.data?.time24,
                event.time || event.data?.time
            )
        );
        setEndTime24(
            toTimeInputValue(
                event.endTime24 || event.data?.endTime24,
                event.endTime || event.data?.endTime
            )
        );
        setLocation(formatCleanVenueLine(event) || event.location || '');
        setDescription(event.description || '');
        setErrorMessage('');
        // Depend only on isOpen + event.id so background polling does not reset fields mid-typing
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, event?.id]);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (isOpen && event) {
            if (!dialog.open) {
                dialog.showModal();
            }
        } else if (dialog.open) {
            dialog.close();
        }
    }, [isOpen, Boolean(event)]);

    // Fallback light-dismiss for browsers without native <dialog closedby="any">
    const handleBackdropClick = (e) => {
        const dialog = dialogRef.current;
        if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
        if (e.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
            rect.top <= e.clientY &&
            e.clientY <= rect.top + rect.height &&
            rect.left <= e.clientX &&
            e.clientX <= rect.left + rect.width;
        if (!inside) {
            onClose();
        }
    };

    if (!event) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        const trimmedTitle = title.trim();
        if (!trimmedTitle) {
            setErrorMessage('Please enter an event title.');
            titleInputRef.current?.focus();
            return;
        }

        setIsSaving(true);
        setErrorMessage('');
        try {
            const cleanLoc = location.trim();
            const formattedTime = formatTime12Hour(time24);
            const formattedEndTime = time24 ? formatTime12Hour(endTime24) : '';

            // Exclude guests array from PUT payload while keeping existing extra fields intact
            const { guests: _guests, ...eventWithoutGuests } = event;
            const updatedPayload = {
                ...eventWithoutGuests,
                title: trimmedTitle,
                date: date || null,
                time: formattedTime || '',
                time24: time24 || '',
                endTime: formattedEndTime || '',
                endTime24: time24 && endTime24 ? endTime24 : '',
                location: cleanLoc || null,
                venue: cleanLoc ? { name: '', address: cleanLoc } : null,
                description: description.trim() || null,
            };

            await updateEvent(event.id, updatedPayload);
            fetchEvents?.();
            onClose();
        } catch (err) {
            setErrorMessage(err.message || 'Could not update event details. Please try again.');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <dialog
            ref={dialogRef}
            closedby="any"
            className="edit-event-dialog"
            aria-labelledby={`${uid}-edit-title`}
            onClose={onClose}
            onClick={handleBackdropClick}
        >
            <div className="edit-event-header">
                <h1 id={`${uid}-edit-title`} className="edit-event-title">
                    Edit Event Details
                </h1>
                <button
                    type="button"
                    onClick={onClose}
                    className="edit-event-close-btn"
                    aria-label="Close edit event dialog"
                >
                    <X size={19} />
                </button>
            </div>

            <form className="edit-event-form" method="post" onSubmit={handleSubmit} noValidate>
                {errorMessage && (
                    <div
                        role="alert"
                        style={{
                            padding: '0.65rem 0.85rem',
                            borderRadius: 12,
                            background: 'rgba(239, 68, 68, 0.16)',
                            border: '1px solid rgba(239, 68, 68, 0.4)',
                            color: '#fecaca',
                            fontSize: '0.84rem',
                            fontWeight: 600,
                        }}
                    >
                        {errorMessage}
                    </div>
                )}

                <div className="edit-event-field">
                    <label htmlFor={`${uid}-title`}>
                        Event Title <span aria-hidden="true">*</span>
                    </label>
                    <input
                        ref={titleInputRef}
                        id={`${uid}-title`}
                        name="title"
                        type="text"
                        required
                        maxLength={120}
                        enterKeyHint="next"
                        className="edit-event-input"
                        value={title}
                        aria-invalid={errorMessage && !title.trim() ? 'true' : undefined}
                        onChange={(e) => {
                            setTitle(e.target.value);
                            if (errorMessage) setErrorMessage('');
                        }}
                    />
                </div>

                <div className="edit-event-field">
                    <label htmlFor={`${uid}-date`}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <Calendar size={14} /> Event Date
                        </span>
                    </label>
                    <input
                        id={`${uid}-date`}
                        name="date"
                        type="date"
                        className="edit-event-input"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                    />
                </div>

                <div className="edit-event-row-2">
                    <div className="edit-event-field">
                        <label htmlFor={`${uid}-time`}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                <Clock size={14} /> Start Time
                            </span>
                        </label>
                        <input
                            id={`${uid}-time`}
                            name="time"
                            type="time"
                            className="edit-event-input"
                            value={time24}
                            onChange={(e) => setTime24(e.target.value)}
                        />
                    </div>

                    <div className="edit-event-field">
                        <label htmlFor={`${uid}-end-time`}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                <Clock size={14} /> End Time (Optional)
                            </span>
                        </label>
                        <input
                            id={`${uid}-end-time`}
                            name="endTime"
                            type="time"
                            className="edit-event-input"
                            value={endTime24}
                            onChange={(e) => setEndTime24(e.target.value)}
                        />
                    </div>
                </div>

                {time24 && (
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '0.4rem',
                            marginTop: '-0.35rem',
                        }}
                    >
                        <span style={{ fontSize: '0.74rem', color: '#94a3b8', fontWeight: 600 }}>
                            Quick duration:
                        </span>
                        {[2, 3, 4].map((hrs) => {
                            const candidate = addHoursToTime24(time24, hrs);
                            const active = endTime24 === candidate;
                            return (
                                <button
                                    key={hrs}
                                    type="button"
                                    onClick={() => setEndTime24(candidate)}
                                    style={{
                                        minHeight: 30,
                                        padding: '0 0.6rem',
                                        borderRadius: 999,
                                        border: active
                                            ? '1px solid #818cf8'
                                            : '1px solid rgba(148, 163, 184, 0.3)',
                                        background: active
                                            ? 'rgba(99, 102, 241, 0.28)'
                                            : 'rgba(255, 255, 255, 0.05)',
                                        color: active ? '#e0e7ff' : '#cbd5e1',
                                        fontSize: '0.74rem',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    +{hrs} hrs ({formatTime12Hour(candidate)})
                                </button>
                            );
                        })}
                        {endTime24 && (
                            <button
                                type="button"
                                onClick={() => setEndTime24('')}
                                style={{
                                    minHeight: 30,
                                    padding: '0 0.55rem',
                                    borderRadius: 999,
                                    border: '1px solid rgba(148, 163, 184, 0.25)',
                                    background: 'transparent',
                                    color: '#94a3b8',
                                    fontSize: '0.73rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                }}
                            >
                                Clear end
                            </button>
                        )}
                    </div>
                )}

                <div className="edit-event-field">
                    <label htmlFor={`${uid}-location`}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <MapPin size={14} /> Location / Address
                        </span>
                    </label>
                    <input
                        id={`${uid}-location`}
                        name="location"
                        type="text"
                        autoComplete="street-address"
                        enterKeyHint="next"
                        placeholder="e.g. Grand Hall, Melbourne VIC"
                        className="edit-event-input"
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                    />
                </div>

                <div className="edit-event-field">
                    <label htmlFor={`${uid}-description`}>Theme / Description (Optional)</label>
                    <textarea
                        id={`${uid}-description`}
                        name="description"
                        rows={3}
                        maxLength={500}
                        placeholder="Add event notes, theme, or vibe..."
                        className="edit-event-textarea"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                    />
                </div>

                <div className="edit-event-actions">
                    <button
                        type="button"
                        onClick={onClose}
                        className="edit-event-btn-cancel"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={isSaving}
                        className="edit-event-btn-save"
                    >
                        {isSaving ? 'Saving...' : 'Save Changes'}
                    </button>
                </div>
            </form>
        </dialog>
    );
};

export default EditEventModal;
