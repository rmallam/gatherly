import React, { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { FEATURES } from '../config/features';
import QRGenerator from '../components/QRGenerator';
import BulkImport from '../components/BulkImport';
import ContactPicker from '../components/ContactPicker';
import ContactSelector from '../components/ContactSelector';
import UpgradeModal from '../components/UpgradeModal';
import { exportAllGuests, exportCheckedInGuests, downloadCSV } from '../utils/csvExport';
import { UserPlus, QrCode, Search, CheckCircle2, ArrowLeft, Users, Upload, Smartphone, Download, Share2, Plus, X, MessageCircle, Trash2, Wand2, Copy, Link2 } from 'lucide-react';
import GenerateInviteModal from '../components/GenerateInviteModal';
import { getGroupInviteUrl, getPersonalInviteUrl, buildCleanWhatsAppInviteText } from '../utils/inviteThemes';
import { getGuestPartySplit } from '../utils/guestBreakdownUtils';
import { shareInvitePosterAndLink } from '../utils/invitePosterShare';
import CategoryTourWrapper from '../components/tours/CategoryTourWrapper';
import { useBackButton } from '../hooks/useBackButton';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';
const EventDetails = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { getEvent, addGuest, addBulkGuests, deleteGuest, deleteEvent } = useApp();
    const { user } = useAuth();
    const event = getEvent(id);

    const [newGuest, setNewGuest] = useState({ name: '', phone: '', email: '' });
    const [guestCountryCode, setGuestCountryCode] = useState('+91');
    const [search, setSearch] = useState('');
    const [showQR, setShowQR] = useState(null);
    const [showBulkImport, setShowBulkImport] = useState(false);
    const [showContactPicker, setShowContactPicker] = useState(false);
    const [showContactSelector, setShowContactSelector] = useState(false);
    const [showAddGuestModal, setShowAddGuestModal] = useState(false);
    const [sharedGuestId, setSharedGuestId] = useState(null);
    const [copiedPersonalLinkId, setCopiedPersonalLinkId] = useState(null);
    const [invitingGuest, setInvitingGuest] = useState(null);
    const [addingGuest, setAddingGuest] = useState(false);
    const [deleteConfirmGuest, setDeleteConfirmGuest] = useState(null);
    const [showDeleteEventConfirm, setShowDeleteEventConfirm] = useState(false);
    const [showUpgradeModal, setShowUpgradeModal] = useState(false);
    const [upgradeTriggerReason, setUpgradeTriggerReason] = useState('');
    const [selectedGuests, setSelectedGuests] = useState([]);
    const [isBulkSending, setIsBulkSending] = useState(false);
    const [showAiInviteModal, setShowAiInviteModal] = useState(false);
    const [customInviteText, setCustomInviteText] = useState('');
    const [copiedGroupInvite, setCopiedGroupInvite] = useState(false);

    useBackButton(() => setShowQR(null), !!showQR);
    useBackButton(() => setShowBulkImport(false), showBulkImport);
    useBackButton(() => setShowContactPicker(false), showContactPicker);
    useBackButton(() => setShowContactSelector(false), showContactSelector);
    useBackButton(() => setShowAddGuestModal(false), showAddGuestModal);
    useBackButton(() => setDeleteConfirmGuest(null), !!deleteConfirmGuest);
    useBackButton(() => setShowDeleteEventConfirm(false), showDeleteEventConfirm);
    useBackButton(() => setShowUpgradeModal(false), showUpgradeModal);
    useBackButton(() => setShowAiInviteModal(false), showAiInviteModal);

    if (!event) {
        return (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '50vh', textAlign: 'center', gap: '1.5rem' }}>
                <h2 style={{ fontSize: '1.875rem', fontWeight: 700, color: 'var(--text-primary)' }}>Event not found</h2>
                <Link to="/manager" className="btn btn-secondary">
                    <ArrowLeft size={18} /> Back to Dashboard
                </Link>
            </div>
        );
    }

    const handleAddGuest = async (e, shouldInvite = false) => {
        e.preventDefault();
        if (!newGuest.name.trim() || addingGuest) return;

        // Validate that either phone or email is provided
        if (!newGuest.phone.trim() && !newGuest.email.trim()) {
            alert('Please provide either a phone number or an email address.');
            return;
        }

        // Strip leading trunk 0s when combining with international dialing code
        const cleanLocalDigits = newGuest.phone.trim().replace(/\D/g, '').replace(/^0+/, '');
        const fullPhone = cleanLocalDigits ? `${guestCountryCode}${cleanLocalDigits}` : null;

        // Check for duplicates
        const isDuplicate = (event.guests || []).filter(Boolean).some(g =>
            g.name && g.name.toLowerCase() === newGuest.name.trim().toLowerCase() &&
            (!fullPhone || g.phone === fullPhone)
        );

        if (isDuplicate) {
            alert('This guest has already been added!');
            return;
        }

        setAddingGuest(true);
        try {
            const addedGuest = await addGuest(id, {
                name: newGuest.name.trim(),
                phone: fullPhone,
                email: newGuest.email.trim() || null
            });

            if (shouldInvite && addedGuest) {
                // Share invitation after adding
                setTimeout(() => handleInviteGuest(addedGuest), 500);
            }

            // Clear form and close modal on success
            setNewGuest({ name: '', phone: '', email: '' });
            setShowAddGuestModal(false);
        } catch (error) {
            console.error('Failed to add guest:', error);

            if (FEATURES.PRO_UPSELL && (error.message.includes('limit reached') || error.message.includes('Limit reached') || error.message.includes('upgrade'))) {
                setUpgradeTriggerReason(error.message);
                setShowUpgradeModal(true);
            } else {
                alert(error.message || 'Failed to add guest. Please try again.');
            }
        } finally {
            setAddingGuest(false);
        }
    };

    const handleBulkImport = (contacts) => {
        addBulkGuests(id, contacts);
    };

    const handleSelectContacts = async (selectedContacts, shouldInvite = false) => {
        // Filter out duplicates before adding
        const uniqueContacts = selectedContacts.filter(contact => {
            const isDuplicate = (event.guests || []).filter(Boolean).some(g =>
                (g.name && contact.name && g.name.toLowerCase() === contact.name.toLowerCase()) ||
                (contact.phone && g.phone && g.phone === contact.phone)
            );
            return !isDuplicate;
        });

        if (uniqueContacts.length === 0) {
            alert('All selected contacts have already been added as guests!');
            return;
        }

        if (uniqueContacts.length < selectedContacts.length) {
            const skipped = selectedContacts.length - uniqueContacts.length;
            alert(`${skipped} duplicate${skipped > 1 ? 's' : ''} skipped. Adding ${uniqueContacts.length} new guest${uniqueContacts.length > 1 ? 's' : ''}.`);
        }

        const guests = uniqueContacts.map(contact => ({
            name: contact.name,
            phone: contact.phone,
            email: contact.email || ''
        }));

        await addBulkGuests(id, guests);

        // If shouldInvite is true, share invitation for each guest with phone
        if (shouldInvite && guests.length > 0) {
            // Wait a moment for guests to be added
            setTimeout(async () => {
                const updatedEvent = getEvent(id);
                const newlyAddedGuests = updatedEvent.guests.slice(-guests.length);

                for (const guest of newlyAddedGuests) {
                    if (guest.phone) {
                        await handleInviteGuest(guest);
                        // Small delay between invites
                        await new Promise(resolve => setTimeout(resolve, 500));
                    }
                }
            }, 500);
        }
    };

    // Helper to share image invite using Native Capacitor or Web Share
    const shareImageInvite = async (guest, guestQRUrl) => {
        try {
            const base64Data = customInviteText.split(',')[1];
            const fileName = `invite-${guest.id}-${Date.now()}.png`;

            await Filesystem.writeFile({
                path: fileName,
                data: base64Data,
                directory: Directory.Cache
            });

            const fileUri = await Filesystem.getUri({
                path: fileName,
                directory: Directory.Cache
            });

            await Share.share({
                title: `Invitation to ${event.title}`,
                text: `👇 Click for your Entry Ticket & RSVP:\n${guestQRUrl}`,
                url: fileUri.uri,
                dialogTitle: `Invite ${guest.name}`
            });
            return true;
        } catch (err) {
            console.error('Error sharing native image:', err);
            // Fallback for Web Browsers
            if (navigator.share) {
                try {
                    const res = await fetch(customInviteText);
                    const blob = await res.blob();
                    const file = new File([blob], 'invite.png', { type: 'image/png' });
                    await navigator.share({
                        title: `Invitation to ${event.title}`,
                        text: `👇 Click for your Entry Ticket & RSVP:\n${guestQRUrl}`,
                        files: [file]
                    });
                    return true;
                } catch (webshareErr) {
                    console.error('Web share fallback failed:', webshareErr);
                    // Continue to ultimate fallback
                }
            }

            // Ultimate fallback for Desktop Web
            console.log('Falling back to file download and manual WhatsApp launch');
            try {
                // 1. Force download the image
                const link = document.createElement('a');
                link.href = customInviteText;
                link.download = `invite-${(guest.name || 'guest').replace(/\s+/g, '-')}.png`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);

                // 2. Open WhatsApp Web manually for the text link
                if (guest.phone) {
                    const cleanPhone = guest.phone.replace(/\D/g, '');
                    const whatsappUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(`Here is your visual invitation! 👇\n${guestQRUrl}`)}`;
                    window.open(whatsappUrl, '_blank');
                }
                return true;
            } catch (fallbackErr) {
                console.error('Ultimate fallback failed:', fallbackErr);
                throw fallbackErr;
            }
        }
    };

    // WhatsApp-specific invite (shares Poster Image + Personalized RSVP Link on mobile/native)
    const handleWhatsAppInvite = async (guest) => {
        if (invitingGuest) return;

        try {
            setInvitingGuest(guest.id);

            const guestQRUrl = getPersonalInviteUrl(id, guest.id);
            const isLegacyImage = typeof customInviteText === 'string' && customInviteText.startsWith('data:image');

            if (isLegacyImage) {
                await shareImageInvite(guest, guestQRUrl);
                setSharedGuestId(guest.id);
                setTimeout(() => setSharedGuestId(null), 2000);
                return;
            }

            await shareInvitePosterAndLink({
                event,
                inviteUrl: guestQRUrl,
                guestName: guest.name,
                phone: guest.phone || '',
            });

            setSharedGuestId(guest.id);
            setTimeout(() => setSharedGuestId(null), 2000);
        } catch (err) {
            console.error('Error sending WhatsApp invite:', err);
            alert(`Failed to send WhatsApp invitation: ${err.message}`);
        } finally {
            setInvitingGuest(null);
        }
    };

    // Bulk WhatsApp invite
    const handleBulkWhatsAppInvite = async () => {
        const guestsToInvite = selectedGuests
            .map(guestId => event.guests.find(g => g.id === guestId))
            .filter(g => g && g.phone);

        if (guestsToInvite.length === 0) {
            alert('Please select guests with phone numbers to invite.');
            return;
        }

        const confirm = window.confirm(`Send WhatsApp invitations to ${guestsToInvite.length} guest(s)?`);
        if (!confirm) return;

        setIsBulkSending(true);

        try {
            for (let i = 0; i < guestsToInvite.length; i++) {
                const guest = guestsToInvite[i];

                const guestQRUrl = getPersonalInviteUrl(id, guest.id);
                const inviteText = buildCleanWhatsAppInviteText(event, guestQRUrl, guest.name);

                const cleanPhone = (guest.phone || '').replace(/\D/g, '');
                const whatsappUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(inviteText)}`;

                window.open(whatsappUrl, '_blank');

                // Add delay between opens to prevent popup blocking
                if (i < guestsToInvite.length - 1) {
                    await new Promise(resolve => setTimeout(resolve, 600));
                }
            }

            // Clear selection after sending
            setSelectedGuests([]);
            alert(`Invitations sent to ${guestsToInvite.length} guest(s)!`);
        } catch (err) {
            console.error('Error sending bulk invitations:', err);
            alert('Failed to send some invitations. Please try again.');
        } finally {
            setIsBulkSending(false);
        }
    };

    // Selection helpers
    const toggleGuestSelection = (guestId) => {
        setSelectedGuests(prev =>
            prev.includes(guestId)
                ? prev.filter(id => id !== guestId)
                : [...prev, guestId]
        );
    };

    const toggleSelectAll = () => {
        if (selectedGuests.length === filteredGuests.length) {
            setSelectedGuests([]);
        } else {
            setSelectedGuests(filteredGuests.map(g => g.id));
        }
    };

    // Generic share dialog (shares Poster Image + Personalized RSVP Link)
    const handleInviteGuest = async (guest) => {
        if (invitingGuest) return;

        try {
            setInvitingGuest(guest.id);

            const guestQRUrl = getPersonalInviteUrl(id, guest.id);
            const isLegacyImage = typeof customInviteText === 'string' && customInviteText.startsWith('data:image');

            if (isLegacyImage) {
                await shareImageInvite(guest, guestQRUrl);
                setSharedGuestId(guest.id);
                setTimeout(() => setSharedGuestId(null), 2000);
                return;
            }

            await shareInvitePosterAndLink({
                event,
                inviteUrl: guestQRUrl,
                guestName: guest.name,
                phone: guest.phone || '',
            });

            setSharedGuestId(guest.id);
            setTimeout(() => setSharedGuestId(null), 2000);
        } catch (err) {
            console.error('Error inviting guest:', err);
            alert(`Failed to send invitation: ${err.message}`);
        } finally {
            setInvitingGuest(null);
        }
    };

    const handleDeleteGuest = async (guest) => {
        try {
            await deleteGuest(id, guest.id);
            setDeleteConfirmGuest(null);
        } catch (err) {
            console.error('Error deleting guest:', err);
            alert('Failed to delete guest. Please try again.');
        }
    };

    const handleDeleteEvent = async () => {
        try {
            await deleteEvent(id);
            setShowDeleteEventConfirm(false);
            navigate('/manager');
        } catch (err) {
            console.error('Error deleting event:', err);
            alert('Failed to delete event. Please try again.');
        }
    };

    const handleExportGuests = async () => {
        // Only gate behind Pro when PRO_UPSELL is enabled
        if (FEATURES.PRO_UPSELL && (!user?.subscription_tier || user?.subscription_tier === 'free')) {
            setShowAddGuestModal(false);
            setUpgradeTriggerReason('Exporting guest lists is a Pro feature. Upgrade to export your data.');
            setShowUpgradeModal(true);
            return;
        }

        try {
            exportAllGuests(event);
            setShowAddGuestModal(false);
        } catch (error) {
            console.error('Export failed:', error);
            alert('Failed to export. Please try again.');
        }
    };

    const filteredGuests = (event.guests || [])
        .filter(g => g && typeof g === 'object')
        .filter(g => {
            const nameMatch = g.name ? g.name.toLowerCase().includes(search.toLowerCase()) : false;
            const phoneMatch = g.phone ? g.phone.includes(search) : false;
            return nameMatch || phoneMatch;
        })
        .sort((a, b) => {
            const rawA = a.added_at || a.created_at || a.addedAt;
            const rawB = b.added_at || b.created_at || b.addedAt;
            const dateA = rawA ? new Date(rawA) : new Date(0);
            const dateB = rawB ? new Date(rawB) : new Date(0);
            return dateB - dateA;
        });

    const totalGuests = event.guests?.length || 0;
    const checkedInGuests = event.guests?.filter(g => g.attended).length || 0;

    return (
        <div style={{ maxWidth: '75rem', margin: '0 auto' }}>
            <CategoryTourWrapper
                tabId="guests"
                steps={[
                    {
                        target: '.tour-add-guest-actions',
                        content: 'Welcome to the Guest list! You can manually add guests, export lists, or use AI to draft beautiful invitations for WhatsApp!',
                        placement: 'bottom',
                        disableBeacon: true,
                    },
                    {
                        target: '.tour-bulk-actions-bar',
                        content: 'Once guests are added, you can select them to send bulk WhatsApp invitations or track RSVPs!',
                        placement: 'bottom',
                    }
                ]}
            />
            {/* Simple Header */}
            <div style={{ marginBottom: '2rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                    <div>
                        <h1 style={{ fontSize: '1.875rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                            Guests
                        </h1>
                        <p style={{ fontSize: '0.9375rem', color: 'var(--text-secondary)' }}>
                            {totalGuests} invited • {checkedInGuests} checked in
                        </p>
                    </div>

                    <div className="tour-add-guest-actions" style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
                        {event.role !== 'guest' && (
                        <button
                            type="button"
                            onClick={() => setShowAiInviteModal(true)}
                            className="btn btn-secondary"
                            style={{ fontSize: '0.875rem', background: 'linear-gradient(135deg, rgba(99,102,241,0.16), rgba(236,72,153,0.16))', color: '#c084fc', borderColor: 'rgba(168,85,247,0.35)', fontWeight: 700 }}
                        >
                            <Wand2 size={16} /> AI Invite Studio
                        </button>
                        )}
                        <button
                            type="button"
                            onClick={async () => {
                                const url = getGroupInviteUrl(id);
                                try {
                                    await navigator.clipboard.writeText(url);
                                } catch {
                                    const ta = document.createElement('textarea');
                                    ta.value = url;
                                    document.body.appendChild(ta);
                                    ta.select();
                                    document.execCommand('copy');
                                    document.body.removeChild(ta);
                                }
                                setCopiedGroupInvite(true);
                                setTimeout(() => setCopiedGroupInvite(false), 2200);
                            }}
                            className="btn btn-secondary"
                            style={{ fontSize: '0.875rem' }}
                        >
                            <Copy size={16} /> {copiedGroupInvite ? 'Link Copied!' : 'Group Link'}
                        </button>
                        <button
                            type="button"
                            onClick={() => exportAllGuests(event)}
                            className="btn btn-secondary"
                            style={{ fontSize: '0.875rem' }}
                        >
                            <Download size={16} /> Export
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowAddGuestModal(true)}
                            className="btn btn-primary"
                        >
                            <Plus size={18} /> Add Guest
                        </button>
                    </div>
                </div>
            </div>

            {/* Search */}
            <div style={{ marginBottom: '1.5rem' }}>
                <div style={{ position: 'relative' }}>
                    <Search size={18} style={{ position: 'absolute', left: '0.875rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
                    <input
                        type="text"
                        className="input"
                        style={{ paddingLeft: '2.75rem' }}
                        placeholder="Search guests by name or phone..."
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                    />
                </div>
            </div>

            {/* Bulk Actions Bar */}
            {filteredGuests.length > 0 && (
                <div className="tour-bulk-actions-bar" style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '1rem',
                    padding: '0.75rem 1rem',
                    background: 'var(--bg-secondary)',
                    borderRadius: 'var(--radius-md)',
                    gap: '1rem'
                }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.875rem', fontWeight: 500 }}>
                        <input
                            type="checkbox"
                            checked={selectedGuests.length === filteredGuests.length && filteredGuests.length > 0}
                            onChange={toggleSelectAll}
                            style={{ cursor: 'pointer', width: '16px', height: '16px' }}
                        />
                        {selectedGuests.length > 0 ? `${selectedGuests.length} selected` : 'Select All'}
                    </label>

                    {selectedGuests.length > 0 && (
                        <button
                            onClick={handleBulkWhatsAppInvite}
                            disabled={isBulkSending}
                            className="btn btn-primary"
                            style={{ fontSize: '0.875rem', padding: '0.5rem 1rem' }}
                        >
                            <MessageCircle size={16} />
                            {isBulkSending ? 'Sending...' : `Send WhatsApp (${selectedGuests.length})`}
                        </button>
                    )}
                </div>
            )}

            {/* Guest Cards */}
            {filteredGuests.length === 0 ? (
                <div style={{ padding: '3rem 2rem', textAlign: 'center', backgroundColor: 'var(--bg-secondary)', borderRadius: '16px' }}>
                    <Users size={48} style={{ color: 'var(--text-tertiary)', margin: '0 auto 1rem' }} />
                    <p style={{ color: 'var(--text-secondary)' }}>
                        {search ? 'No guests found matching your search.' : 'No guests added yet.'}
                    </p>
                    {!search && (
                        <button
                            onClick={() => setShowAddGuestModal(true)}
                            className="btn btn-primary"
                            style={{ marginTop: '1rem' }}
                        >
                            <Plus size={18} /> Add Your First Guest
                        </button>
                    )}
                </div>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {filteredGuests.map(guest => (
                        <div
                            key={guest.id}
                            style={{
                                padding: '1rem 0.5rem',
                                transition: 'all 0.2s',
                                borderRadius: '8px'
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-secondary)'}
                            onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                                {/* Checkbox */}
                                <input
                                    type="checkbox"
                                    checked={selectedGuests.includes(guest.id)}
                                    onChange={() => toggleGuestSelection(guest.id)}
                                    onClick={(e) => e.stopPropagation()}
                                    style={{ cursor: 'pointer', width: '18px', height: '18px', flexShrink: 0 }}
                                />

                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.375rem' }}>
                                        <h4 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
                                            {guest.name}
                                        </h4>
                                        {/* Plus-One Badge */}
                                        {guest.expected_party_size > 1 && (
                                            <span style={{
                                                background: '#3b82f6',
                                                color: 'white',
                                                padding: '2px 8px',
                                                borderRadius: '12px',
                                                fontSize: '0.75rem',
                                                fontWeight: 600
                                            }}>
                                                +{guest.expected_party_size - 1}
                                            </span>
                                        )}
                                        {/* Actual Check-in Badge */}
                                        {guest.attended && guest.actual_party_size > 1 && (
                                            <span style={{
                                                background: '#10b981',
                                                color: 'white',
                                                padding: '2px 8px',
                                                borderRadius: '12px',
                                                fontSize: '0.75rem',
                                                fontWeight: 600
                                            }}>
                                                ✓ {guest.actual_party_size}
                                            </span>
                                        )}
                                    </div>
                                    <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                                        {guest.phone ? (
                                            <a href={`tel:${guest.phone}`} style={{ color: 'var(--primary)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.25rem', whiteSpace: 'nowrap' }}>
                                                <Smartphone size={14} /> {guest.phone}
                                            </a>
                                        ) : (
                                            <span>No phone</span>
                                        )}
                                        {guest.attended && (
                                            <span className="badge badge-success">
                                                <CheckCircle2 size={12} /> Checked In
                                            </span>
                                        )}
                                        {guest.rsvp === true && !guest.attended && (
                                            <span style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '0.25rem',
                                                fontSize: '0.75rem',
                                                fontWeight: '600',
                                                color: '#059669',
                                                background: '#d1fae5',
                                                padding: '0.25rem 0.5rem',
                                                borderRadius: '0.375rem'
                                            }}>
                                                ✓ Confirmed
                                            </span>
                                        )}
                                        {guest.rsvp === false && (
                                            <span style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '0.25rem',
                                                fontSize: '0.75rem',
                                                fontWeight: '600',
                                                color: '#dc2626',
                                                background: '#fee2e2',
                                                padding: '0.25rem 0.5rem',
                                                borderRadius: '0.375rem'
                                            }}>
                                                ✕ Declined
                                            </span>
                                        )}
                                        {guest.rsvp_status === 'maybe' && !guest.attended && (
                                            <span style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '0.25rem',
                                                fontSize: '0.75rem',
                                                fontWeight: '600',
                                                color: '#b45309',
                                                background: '#fef3c7',
                                                padding: '0.25rem 0.5rem',
                                                borderRadius: '0.375rem'
                                            }}>
                                                🤔 Maybe
                                            </span>
                                        )}
                                        {(() => {
                                            const split = getGuestPartySplit(guest);
                                            const ageText =
                                                split.kidsAges.length > 0
                                                    ? ` (${split.kidsAges.map((a) => `${a}y`).join(', ')})`
                                                    : '';
                                            return (
                                                <>
                                                    {split.kids > 0 && (
                                                        <span
                                                            style={{
                                                                fontSize: '0.75rem',
                                                                padding: '0.2rem 0.5rem',
                                                                borderRadius: '0.375rem',
                                                                background: 'rgba(244, 114, 182, 0.16)',
                                                                color: '#f472b6',
                                                                fontWeight: 700,
                                                            }}
                                                        >
                                                            🧑 {split.adults}A • 🧒 {split.kids}K{ageText}
                                                        </span>
                                                    )}
                                                    {split.hasFoodSplit && (
                                                        <span
                                                            style={{
                                                                fontSize: '0.75rem',
                                                                padding: '0.2rem 0.5rem',
                                                                borderRadius: '0.375rem',
                                                                background:
                                                                    split.nonVeg > 0 && split.veg === 0
                                                                        ? 'rgba(249, 115, 22, 0.15)'
                                                                        : 'rgba(16, 185, 129, 0.14)',
                                                                color:
                                                                    split.nonVeg > 0 && split.veg === 0
                                                                        ? '#fb923c'
                                                                        : '#34d399',
                                                                fontWeight: 700,
                                                            }}
                                                        >
                                                            {split.veg > 0 && split.nonVeg > 0
                                                                ? `🌿 ${split.veg} Veg • 🍗 ${split.nonVeg} Non-Veg`
                                                                : split.veg > 0
                                                                  ? `🌿 ${split.veg} Veg`
                                                                  : `🍗 ${split.nonVeg} Non-Veg`}
                                                        </span>
                                                    )}
                                                    {split.specialDiet && (
                                                        <span
                                                            style={{
                                                                fontSize: '0.75rem',
                                                                padding: '0.2rem 0.5rem',
                                                                borderRadius: '0.375rem',
                                                                background: 'rgba(245, 158, 11, 0.14)',
                                                                color: '#fcd34d',
                                                                fontWeight: 600,
                                                            }}
                                                        >
                                                            🥗 {split.specialDiet}
                                                        </span>
                                                    )}
                                                </>
                                            );
                                        })()}
                                        {guest.song_request && (
                                            <span style={{ fontSize: '0.75rem', padding: '0.2rem 0.5rem', borderRadius: '0.375rem', background: 'rgba(168, 85, 247, 0.15)', color: '#c084fc', fontWeight: 600 }}>
                                                🎵 {guest.song_request}
                                            </span>
                                        )}
                                        {guest.bringing_item && (
                                            <span style={{ fontSize: '0.75rem', padding: '0.2rem 0.5rem', borderRadius: '0.375rem', background: 'rgba(245, 158, 11, 0.15)', color: '#fbbf24', fontWeight: 600 }}>
                                                🍲 {guest.bringing_item}
                                            </span>
                                        )}
                                    </div>
                                    {guest.guest_note && (
                                        <div style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', marginTop: '0.3rem', fontStyle: 'italic' }}>
                                            💬 &ldquo;{guest.guest_note}&rdquo;
                                        </div>
                                    )}
                                </div>

                                {/* Action Buttons */}
                                <div style={{ display: 'flex', gap: '0.5rem', flexShrink: 0 }}>
                                    {/* WhatsApp Button */}
                                    {guest.phone && (
                                        <button
                                            onClick={() => handleWhatsAppInvite(guest)}
                                            className="btn btn-secondary"
                                            style={{
                                                width: '36px',
                                                height: '36px',
                                                padding: '0',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                background: '#25D366',
                                                color: 'white',
                                                border: 'none',
                                                borderRadius: 'var(--radius-md)'
                                            }}
                                            title="Send via WhatsApp"
                                        >
                                            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                                                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L0 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                                            </svg>
                                        </button>
                                    )}
                                    {/* Copy Personal 1-Tap Guest Link Button */}
                                    <button
                                        onClick={async () => {
                                            const personalUrl = getPersonalInviteUrl(id, guest.id);
                                            try {
                                                await navigator.clipboard.writeText(personalUrl);
                                            } catch {
                                                const ta = document.createElement('textarea');
                                                ta.value = personalUrl;
                                                document.body.appendChild(ta);
                                                ta.select();
                                                document.execCommand('copy');
                                                document.body.removeChild(ta);
                                            }
                                            setCopiedPersonalLinkId(guest.id);
                                            setTimeout(() => setCopiedPersonalLinkId(null), 2000);
                                        }}
                                        className="btn btn-secondary"
                                        style={{
                                            width: '36px',
                                            height: '36px',
                                            padding: '0',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            borderRadius: 'var(--radius-md)',
                                            color: copiedPersonalLinkId === guest.id ? '#10b981' : undefined,
                                        }}
                                        title={
                                            copiedPersonalLinkId === guest.id
                                                ? 'Personal link copied!'
                                                : 'Copy personal 1-tap invite & game link'
                                        }
                                    >
                                        {copiedPersonalLinkId === guest.id ? (
                                            <CheckCircle2 size={18} />
                                        ) : (
                                            <Link2 size={18} />
                                        )}
                                    </button>
                                    {/* Generic Share Button */}
                                    <button
                                        onClick={() => handleInviteGuest(guest)}
                                        className="btn btn-secondary tour-invite-btn"
                                        style={{ width: '36px', height: '36px', padding: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--radius-md)' }}
                                        title={sharedGuestId === guest.id ? "Shared!" : "Share invitation"}
                                    >
                                        {sharedGuestId === guest.id ? <CheckCircle2 size={18} /> : <Share2 size={18} />}
                                    </button>
                                    {/* QR Code Button */}
                                    <button
                                        onClick={() => setShowQR(guest.id)}
                                        className="btn btn-secondary"
                                        style={{ width: '36px', height: '36px', padding: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--radius-md)' }}
                                        title="Show QR Code"
                                    >
                                        <QrCode size={18} />
                                    </button>
                                    {/* Delete Button */}
                                    <button
                                        onClick={() => setDeleteConfirmGuest(guest)}
                                        className="btn btn-danger"
                                        style={{ width: '36px', height: '36px', padding: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--radius-md)', background: '#ef4444', color: 'white', border: 'none' }}
                                        title="Delete guest"
                                    >
                                        <Trash2 size={18} />
                                    </button>
                                </div>
                            </div>

                            {showQR === guest.id && (
                                <div style={{ position: 'fixed', inset: 0, zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', backgroundColor: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(4px)' }} onClick={() => setShowQR(null)}>
                                    <div onClick={e => e.stopPropagation()} style={{ position: 'relative' }}>
                                        {/* Close Button */}
                                        <button
                                            onClick={() => setShowQR(null)}
                                            style={{
                                                position: 'absolute',
                                                top: '-12px',
                                                right: '-12px',
                                                width: '40px',
                                                height: '40px',
                                                borderRadius: '50%',
                                                background: '#ef4444',
                                                border: '2px solid #1f2937',
                                                boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                color: 'white',
                                                zIndex: 10,
                                                transition: 'all 0.2s'
                                            }}
                                        >
                                            <X size={24} />
                                        </button>

                                        <QRGenerator
                                            name={guest.name}
                                            eventTitle={event.title}
                                            phoneNumber={guest.phone}
                                            payload={{
                                                eventId: event.id,
                                                guestId: guest.id,
                                                name: guest.name,
                                                valid: true,
                                                timestamp: Date.now()
                                            }}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* Add Guest Modal */}
            {showAddGuestModal && (
                <div style={{ position: 'fixed', inset: 0, zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', backgroundColor: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(4px)' }} onClick={() => setShowAddGuestModal(false)}>
                    <div style={{
                        maxWidth: '500px',
                        width: '100%',
                        padding: '2rem',
                        background: '#1f2937', // Solid dark background
                        borderRadius: '16px',
                        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
                        border: '1px solid rgba(255, 255, 255, 0.1)'
                    }} onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                            <h3 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#f9fafb' }}>Add Guest</h3>
                            <button onClick={() => setShowAddGuestModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9ca3af' }}>
                                <X size={24} />
                            </button>
                        </div>

                        <form onSubmit={handleAddGuest} style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.5rem' }}>
                            <div>
                                <label className="text-sm text-muted" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500, color: '#9ca3af' }}>Name *</label>
                                <input
                                    type="text"
                                    className="input"
                                    value={newGuest.name}
                                    onChange={e => setNewGuest({ ...newGuest, name: e.target.value })}
                                    placeholder="John Doe"
                                    required
                                    style={{ background: '#374151', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#f9fafb' }}
                                />
                            </div>
                            <div>
                                <label className="text-sm text-muted" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500, color: '#9ca3af' }}>Phone (optional)</label>
                                <div style={{ display: 'flex', gap: '0.5rem' }}>
                                    <select
                                        value={guestCountryCode}
                                        onChange={e => setGuestCountryCode(e.target.value)}
                                        className="input"
                                        style={{ width: '120px', background: '#374151', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#f9fafb' }}
                                    >
                                        <option value="+91">🇮🇳 +91</option>
                                        <option value="+1">🇺🇸 +1</option>
                                        <option value="+44">🇬🇧 +44</option>
                                        <option value="+61">🇦🇺 +61</option>
                                        <option value="+64">🇳🇿 +64</option>
                                        <option value="+65">🇸🇬 +65</option>
                                        <option value="+971">🇦🇪 +971</option>
                                    </select>
                                    <input
                                        type="tel"
                                        className="input"
                                        value={newGuest.phone}
                                        onChange={e => setNewGuest({ ...newGuest, phone: e.target.value.replace(/\D/g, '') })}
                                        placeholder="9876543210"
                                        maxLength={15}
                                        style={{ flex: 1, background: '#374151', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#f9fafb' }}
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="text-sm text-muted" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 500, color: '#9ca3af' }}>Email (optional)</label>
                                <input
                                    type="email"
                                    className="input"
                                    value={newGuest.email}
                                    onChange={e => setNewGuest({ ...newGuest, email: e.target.value })}
                                    placeholder="john@example.com"
                                    style={{ background: '#374151', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#f9fafb' }}
                                />
                            </div>

                            {/* Two Button Options */}
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '0.5rem' }}>
                                <button
                                    type="button"
                                    onClick={(e) => handleAddGuest(e, false)}
                                    className="btn btn-secondary"
                                    style={{ justifyContent: 'center', background: 'transparent', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#e5e7eb' }}
                                    disabled={addingGuest}
                                >
                                    <UserPlus size={16} /> {addingGuest ? 'Adding...' : 'Add to List'}
                                </button>
                                <button
                                    type="button"
                                    onClick={(e) => handleAddGuest(e, true)}
                                    className="btn btn-primary"
                                    style={{ justifyContent: 'center' }}
                                    disabled={addingGuest}
                                >
                                    <Share2 size={16} /> {addingGuest ? 'Adding...' : 'Add & Invite'}
                                </button>
                            </div>
                        </form>

                        <div style={{ paddingTop: '1.5rem', borderTop: '1px solid rgba(255, 255, 255, 0.1)' }}>
                            <h4 style={{ fontSize: '0.875rem', fontWeight: 600, color: '#9ca3af', marginBottom: '1rem' }}>Quick Import</h4>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                                <button
                                    type="button"
                                    onClick={() => { setShowAddGuestModal(false); setShowContactSelector(true); }}
                                    className="btn btn-secondary"
                                    style={{ width: '100%', justifyContent: 'center', background: 'rgba(255, 255, 255, 0.05)', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#e5e7eb', border: 'none' }}
                                >
                                    <Users size={16} /> Add from Contacts
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setShowAddGuestModal(false); setShowBulkImport(true); }}
                                    className="btn btn-secondary"
                                    style={{ width: '100%', justifyContent: 'center', background: 'rgba(255, 255, 255, 0.05)', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#e5e7eb', border: 'none' }}
                                >
                                    <Upload size={16} /> Import from CSV
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setShowAddGuestModal(false); setShowContactPicker(true); }}
                                    className="btn btn-secondary"
                                    style={{ width: '100%', justifyContent: 'center', background: 'rgba(255, 255, 255, 0.05)', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#e5e7eb', border: 'none' }}
                                >
                                    <Smartphone size={16} /> Import from Phone
                                </button>

                                <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.1)', margin: '0.5rem 0' }} />

                                <button
                                    type="button"
                                    onClick={handleExportGuests}
                                    className="btn btn-secondary"
                                    style={{ width: '100%', justifyContent: 'center', background: 'rgba(255, 255, 255, 0.05)', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#ffd700', border: 'none' }}
                                >
                                    <Download size={16} /> Export Guest List (Pro)
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Bulk Import Modal */}
            {showBulkImport && (
                <BulkImport
                    onImport={handleBulkImport}
                    onClose={() => setShowBulkImport(false)}
                />
            )}

            {/* Contact Picker Modal */}
            {showContactPicker && (
                <ContactPicker
                    onImport={handleBulkImport}
                    onClose={() => setShowContactPicker(false)}
                />
            )}

            {/* Contact Selector Modal */}
            {showContactSelector && (
                <ContactSelector
                    isOpen={showContactSelector}
                    onClose={() => setShowContactSelector(false)}
                    onSelectContacts={handleSelectContacts}
                    event={event}
                />
            )}

            {/* Delete Confirmation Modal */}
            {deleteConfirmGuest && (
                <div style={{ position: 'fixed', inset: 0, zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', backgroundColor: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(4px)' }} onClick={() => setDeleteConfirmGuest(null)}>
                    <div style={{
                        maxWidth: '400px',
                        width: '100%',
                        padding: '2rem',
                        background: '#1f2937', // Solid dark background
                        borderRadius: '16px',
                        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
                        border: '1px solid rgba(255, 255, 255, 0.1)'
                    }} onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                            <h3 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#f9fafb' }}>Delete Guest?</h3>
                            <p style={{ color: '#d1d5db' }}>
                                Are you sure you want to delete <strong>{deleteConfirmGuest.name}</strong>? This action cannot be undone.
                            </p>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '0.5rem' }}>
                                <button
                                    onClick={() => setDeleteConfirmGuest(null)}
                                    className="btn btn-secondary"
                                    style={{ justifyContent: 'center', background: 'transparent', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#e5e7eb' }}
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={() => handleDeleteGuest(deleteConfirmGuest)}
                                    className="btn btn-primary"
                                    style={{ justifyContent: 'center', background: '#ef4444', border: 'none' }}
                                >
                                    <Trash2 size={16} /> Delete
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Event Confirmation Modal */}
            {showDeleteEventConfirm && (
                <div style={{ position: 'fixed', inset: 0, zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', backgroundColor: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(4px)' }} onClick={() => setShowDeleteEventConfirm(false)}>
                    <div style={{
                        maxWidth: '400px',
                        width: '100%',
                        padding: '2rem',
                        background: '#1f2937', // Solid dark background
                        borderRadius: '16px',
                        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
                        border: '1px solid rgba(255, 255, 255, 0.1)'
                    }} onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                            <h3 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#f9fafb' }}>Delete Event?</h3>
                            <p style={{ color: '#d1d5db' }}>
                                Are you sure you want to delete <strong>{event.title}</strong>? This will permanently delete the event and all {totalGuests} guest{totalGuests !== 1 ? 's' : ''}. This action cannot be undone.
                            </p>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '0.5rem' }}>
                                <button
                                    onClick={() => setShowDeleteEventConfirm(false)}
                                    className="btn btn-secondary"
                                    style={{ justifyContent: 'center', background: 'transparent', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#e5e7eb' }}
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleDeleteEvent}
                                    id="confirm-delete-event-button"
                                    data-testid="confirm-delete-event-button"
                                    className="btn btn-primary"
                                    style={{ justifyContent: 'center', background: '#ef4444', border: 'none' }}
                                >
                                    <Trash2 size={16} /> Delete Event
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* AI Invite Studio Modal */}
            <GenerateInviteModal
                isOpen={showAiInviteModal}
                onClose={() => setShowAiInviteModal(false)}
                event={event}
                onInviteGenerated={(designOrText) => {
                    if (typeof designOrText === 'string') {
                        setCustomInviteText(designOrText);
                    }
                }}
            />
        </div>
    );
};
export default EventDetails;
