/**
 * CSV Export utilities for HostEze
 * Export guest lists with RSVP and check-in data
 */

import { getGuestPartySplit } from './guestBreakdownUtils';

/**
 * Convert guest data to CSV format
 */
const convertToCSV = (data) => {
    if (data.length === 0) return '';

    const headers = Object.keys(data[0]);
    const csvRows = [
        headers.join(','),
        ...data.map(row =>
            headers.map(header => {
                const value = row[header];
                // Escape quotes and wrap in quotes if contains comma
                const escaped = String(value).replace(/"/g, '""');
                return escaped.includes(',') ? `"${escaped}"` : escaped;
            }).join(',')
        )
    ];

    return csvRows.join('\n');
};

/**
 * Trigger CSV file download
 */
export const downloadCSV = (csvContent, filename) => {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);

    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};

const resolveRsvpLabel = (guest) => {
    if (guest.rsvp_status === 'going' || guest.rsvp === true) return 'Confirmed';
    if (guest.rsvp_status === 'maybe') return 'Maybe';
    if (guest.rsvp_status === 'declined' || guest.rsvp === false) return 'Declined';
    return 'No Response';
};

const formatSafeDate = (raw) => {
    if (!raw) return 'N/A';
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? 'N/A' : d.toLocaleDateString();
};

const formatSafeTime = (raw) => {
    if (!raw) return 'N/A';
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? 'N/A' : d.toLocaleTimeString();
};

/**
 * Export all guests from an event
 */
export const exportAllGuests = (event) => {
    if (!event || !event.guests || event.guests.length === 0) {
        alert('No guests to export');
        return;
    }

    const guestData = event.guests.filter(Boolean).map(guest => {
        const addedRaw = guest.added_at || guest.created_at || guest.addedAt;
        const checkedInCount = guest.attended
            ? (guest.actual_party_size || guest.attended_count || guest.attendedCount || 1)
            : 0;
        const split = getGuestPartySplit(guest);
        return {
            'Name': guest.name || '',
            'Phone': guest.phone || 'N/A',
            'RSVP Status': resolveRsvpLabel(guest),
            'Party Size': split.total,
            'Adults': split.adults,
            'Kids': split.kids,
            'Kids Age Groups': split.kidsAges.length > 0 ? split.kidsAges.join(' | ') : '',
            'Veg Count': split.hasFoodSplit ? split.veg : '',
            'Non-Veg Count': split.hasFoodSplit ? split.nonVeg : '',
            'Special Dietary / Allergies': split.specialDiet || 'None',
            'Checked In': guest.attended ? 'Yes' : 'No',
            'Checked-In Count': checkedInCount,
            'Song Request': guest.song_request || '',
            'Added Date': formatSafeDate(addedRaw),
            'Added Time': formatSafeTime(addedRaw)
        };
    });

    const csv = convertToCSV(guestData);
    const filename = `${(event.title || 'event').replace(/[^a-z0-9]/gi, '_')}_all_guests_${new Date().toISOString().split('T')[0]}.csv`;

    downloadCSV(csv, filename);
};

/**
 * Export only checked-in guests
 */
export const exportCheckedInGuests = (event) => {
    if (!event || !event.guests) {
        alert('No guests to export');
        return;
    }

    const checkedInGuests = event.guests.filter(g => g && g.attended);

    if (checkedInGuests.length === 0) {
        alert('No checked-in guests to export');
        return;
    }

    const guestData = checkedInGuests.map(guest => {
        const addedRaw = guest.added_at || guest.created_at || guest.addedAt;
        const checkInRaw = guest.checked_in_at || guest.lastAttendedAt || guest.checkInTime || addedRaw;
        return {
            'Name': guest.name || '',
            'Phone': guest.phone || 'N/A',
            'Checked-In Count': guest.actual_party_size || guest.attended_count || guest.attendedCount || 1,
            'RSVP Status': resolveRsvpLabel(guest),
            'Added Date': formatSafeDate(addedRaw),
            'Check-in Time': formatSafeTime(checkInRaw)
        };
    });

    const csv = convertToCSV(guestData);
    const filename = `${(event.title || 'event').replace(/[^a-z0-9]/gi, '_')}_checked_in_${new Date().toISOString().split('T')[0]}.csv`;

    downloadCSV(csv, filename);
};

/**
 * Export RSVP summary
 */
export const exportRSVPSummary = (event) => {
    if (!event || !event.guests) {
        alert('No data to export');
        return;
    }

    const list = event.guests.filter(Boolean);
    const total = list.length || 1;
    const confirmed = list.filter(g => g.rsvp_status === 'going' || g.rsvp === true).length;
    const maybe = list.filter(g => g.rsvp_status === 'maybe').length;
    const declined = list.filter(g => g.rsvp_status === 'declined' || g.rsvp === false).length;
    const pending = list.length - confirmed - maybe - declined;
    const checkedIn = list.filter(g => g.attended).length;

    const summaryData = [
        { 'Metric': 'Total Guests', 'Count': list.length },
        { 'Metric': 'RSVP Confirmed', 'Count': confirmed },
        { 'Metric': 'RSVP Maybe', 'Count': maybe },
        { 'Metric': 'RSVP Declined', 'Count': declined },
        { 'Metric': 'No Response', 'Count': pending },
        { 'Metric': 'Checked In', 'Count': checkedIn },
        { 'Metric': 'Response Rate', 'Count': `${Math.round(((confirmed + maybe + declined) / total) * 100)}%` },
        { 'Metric': 'Check-in Rate', 'Count': `${Math.round((checkedIn / total) * 100)}%` }
    ];

    const csv = convertToCSV(summaryData);
    const filename = `${(event.title || 'event').replace(/[^a-z0-9]/gi, '_')}_summary_${new Date().toISOString().split('T')[0]}.csv`;

    downloadCSV(csv, filename);
};
