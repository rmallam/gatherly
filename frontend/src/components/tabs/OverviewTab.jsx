import React, { useState, useEffect } from 'react';
import { useBackButton } from '../../hooks/useBackButton';
import { useNavigate } from 'react-router-dom';
import { Calendar, MapPin, Users, CheckCircle, X, DollarSign, Clock, Sparkles, Wand2, Copy, Share2, Pencil, Camera, Music, Utensils, MessageSquare, Gamepad2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import AttendanceStatsWidget from '../AttendanceStatsWidget';
import AIBudgetOptimizer from '../ai/AIBudgetOptimizer';
import GenerateInviteModal from '../GenerateInviteModal';
import EditEventModal from '../EditEventModal';
import { getInviteTheme, getGroupInviteUrl, formatCleanVenueLine, formatEventTimeRange, parseLocalEventDate } from '../../utils/inviteThemes';
import { computeEventHeadcountBreakdown } from '../../utils/guestBreakdownUtils';
import { shareInvitePosterAndLink } from '../../utils/invitePosterShare';
import CategoryTourWrapper from '../tours/CategoryTourWrapper';
import { formatCurrency } from '../../utils/currencyUtils';
import '../../pages/EventTabs.css';
import { FEATURES } from '../../config/features';

const OverviewTab = ({ event, onTabChange, onEditEvent }) => {
    const { API_URL } = useApp();
    const navigate = useNavigate();
    const [showGuestModal, setShowGuestModal] = useState(false);
    useBackButton(() => setShowGuestModal(false), showGuestModal);
    const [modalTitle, setModalTitle] = useState('');
    const [modalGuests, setModalGuests] = useState([]);
    const [showAIOptimizer, setShowAIOptimizer] = useState(false);
    const [showInviteStudio, setShowInviteStudio] = useState(false);
    const [showLocalEditModal, setShowLocalEditModal] = useState(false);
    const [copiedGroupLink, setCopiedGroupLink] = useState(false);
    const [copiedPlaylist, setCopiedPlaylist] = useState(false);

    const openEditModal = () => {
        if (onEditEvent) {
            onEditEvent();
        } else {
            setShowLocalEditModal(true);
        }
    };

    // Shared Event Data State
    const [sharedData, setSharedData] = useState({
        totalPotentialBudget: 0,
        totalExpenses: 0,
        nextScheduleItem: null,
        recentExpenses: [],
        loading: true
    });

    if (!event) return null;

    const isSharedEvent = FEATURES.SHARED_EVENTS && event.event_type === 'shared';

    // Shared Event Overview (Trip-focused)
    if (isSharedEvent) {
        useEffect(() => {
            const fetchSharedData = async () => {
                try {
                    const token = localStorage.getItem('token');
                    const headers = { 'Authorization': `Bearer ${token}` };

                    // 1. Fetch Expenses (Budget)
                    const expensesRes = await fetch(`${API_URL}/events/${event.id}/expenses`, { headers });
                    const expensesData = await expensesRes.json();

                    let totalExpenses = 0;
                    let recentExpenses = [];
                    if (expensesRes.ok) {
                        const expenses = expensesData.expenses || [];
                        totalExpenses = expenses.reduce((sum, exp) => sum + parseFloat(exp.amount), 0);
                        recentExpenses = expenses.slice(0, 3);
                    }

                    // 2. Fetch Schedule
                    const scheduleRes = await fetch(`${API_URL}/events/${event.id}/schedule`, { headers });
                    const scheduleData = await scheduleRes.json();

                    let nextItem = null;
                    if (scheduleRes.ok) {
                        const items = scheduleData.scheduleItems || [];
                        const now = new Date();
                        nextItem = items
                            .sort((a, b) => new Date(a.start_time) - new Date(b.start_time))
                            .find(item => new Date(item.start_time) > now);
                    }

                    setSharedData({
                        totalExpenses,
                        nextScheduleItem: nextItem,
                        recentExpenses,
                        loading: false
                    });

                } catch (err) {
                    console.error("Failed to fetch shared event data", err);
                    setSharedData(prev => ({ ...prev, loading: false }));
                }
            };

            fetchSharedData();
        }, [event.id]);

        const totalParticipants = (event.guests?.length || 0) + 1; // +1 for organizer
        const eventDate = parseLocalEventDate(event.date);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (eventDate) eventDate.setHours(0, 0, 0, 0);
        const daysUntil = eventDate ? Math.round((eventDate - today) / (1000 * 60 * 60 * 24)) : null;

        // Calculate trip duration
        let tripDuration = 1;
        if (event.end_date && event.date) {
            const start = parseLocalEventDate(event.date);
            const end = parseLocalEventDate(event.end_date);
            if (start && end) {
                tripDuration = Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1);
            }
        }

        const sharedQuickActions = [
            { label: 'Add Expense', icon: <DollarSign size={20} />, onClick: () => onTabChange && onTabChange('expenses'), color: '#10b981' }, // Green
            { label: 'Schedule', icon: <Calendar size={20} />, onClick: () => onTabChange && onTabChange('schedule'), color: '#f59e0b' }, // Amber
            { label: 'Messages', icon: <Users size={20} />, onClick: () => onTabChange && onTabChange('messages'), color: '#3b82f6' }, // Blue
        ];

        return (
            <div className="event-tab-page">
                <CategoryTourWrapper
                    tabId="overview"
                    steps={[
                        {
                            target: '.tour-quick-actions',
                            content: 'Use these quick actions to navigate to key areas of your event.',
                            placement: 'bottom',
                            disableBeacon: true,
                        }
                    ]}
                />
                {/* Minimal Hero Section (Shared/Trip View) */}
                <div style={{ marginBottom: 28, padding: '0 4px' }}>
                    <div style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '6px 12px',
                        borderRadius: '20px',
                        background: 'rgba(59, 130, 246, 0.15)',
                        color: '#60a5fa',
                        fontSize: '13px',
                        fontWeight: 600,
                        marginBottom: 12
                    }}>
                        <Calendar size={14} />
                        {daysUntil !== null ? (daysUntil > 0 ? `${daysUntil} Days Away` : daysUntil === 0 ? 'Trip starts today!' : 'Trip Completed') : 'No Date Set'}
                    </div>

                    <h1 style={{
                        fontSize: '32px',
                        fontWeight: 800,
                        color: 'var(--text-primary)',
                        margin: '0 0 12px 0',
                        letterSpacing: '-0.5px',
                        lineHeight: 1.1
                    }}>
                        {event.title}
                    </h1>

                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 16, fontSize: '15px', color: 'var(--text-secondary)' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <MapPin size={16} className="text-tertiary" />
                            <a 
                                href={`https://maps.google.com/?q=${encodeURIComponent(event.location || '')}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ color: 'inherit', textDecoration: 'none', cursor: 'pointer' }}
                            >
                                {event.location || 'Location TBD'}
                            </a>
                        </span>
                        <span style={{ width: 4, height: 4, background: 'var(--text-tertiary)', borderRadius: '50%' }}></span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <Clock size={16} className="text-tertiary" />
                            {tripDuration} Day Trip
                        </span>
                    </div>
                </div>

                {/* Quick Actions Row */}
                <div className="tab-stats-grid tour-quick-actions" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 24 }}>
                    {sharedQuickActions.map((action, index) => (
                        <div key={index} className="stats-card" onClick={action.onClick} style={{ cursor: 'pointer', padding: 12 }}>
                            <div style={{ width: 40, height: 40, borderRadius: 12, background: `${action.color}20`, color: action.color, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                                {action.icon}
                            </div>
                            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{action.label}</span>
                        </div>
                    ))}
                </div>

                {/* Stats Grid */}
                <div className="tab-stats-grid">
                    <div className="stats-card">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                            <DollarSign size={14} color="#10b981" />
                            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Total Spent</span>
                        </div>
                        <span style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)' }}>{formatCurrency(sharedData.totalExpenses, event.country)}</span>
                    </div>
                    <div className="stats-card">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                            <Users size={14} color="#6366f1" />
                            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Group Size</span>
                        </div>
                        <span style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)' }}>{totalParticipants}</span>
                    </div>
                </div>

                {/* Insights Section */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                    {/* Up Next */}
                    <div>
                        <div className="section-header">
                            <h3 className="section-title">Up Next</h3>
                            <button onClick={() => onTabChange && onTabChange('schedule')} className="tab-action-btn" style={{ fontSize: 13, color: 'var(--primary)', padding: 0, background: 'none' }}>View Schedule</button>
                        </div>
                        {sharedData.nextScheduleItem ? (
                            <div className="tab-list-item" style={{ background: 'var(--bg-secondary)', borderLeft: '4px solid var(--primary)' }}>
                                <div style={{ flex: 1 }}>
                                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600, marginBottom: 4 }}>
                                        {new Date(sharedData.nextScheduleItem.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </div>
                                    <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>{sharedData.nextScheduleItem.title}</div>
                                    {sharedData.nextScheduleItem.location && <div style={{ fontSize: 13, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}><MapPin size={12} /> {sharedData.nextScheduleItem.location}</div>}
                                </div>
                            </div>
                        ) : (
                            <div className="tab-empty-state" style={{ padding: 20 }}>No upcoming activities</div>
                        )}
                    </div>

                    {/* Recent Expenses */}
                    <div>
                        <div className="section-header">
                            <h3 className="section-title">Recent Activity</h3>
                            <button onClick={() => onTabChange && onTabChange('expenses')} className="tab-action-btn" style={{ fontSize: 13, color: 'var(--primary)', padding: 0, background: 'none' }}>View All</button>
                        </div>
                        <div className="tab-list">
                            {sharedData.recentExpenses.length > 0 ? (
                                sharedData.recentExpenses.map((exp, i) => (
                                    <div key={i} className="tab-list-item">
                                        <div style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(16, 185, 129, 0.1)', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><DollarSign size={18} /></div>
                                        <div style={{ flex: 1 }}>
                                            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{exp.description}</div>
                                            <div style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{exp.category} • {new Date(exp.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</div>
                                        </div>
                                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{formatCurrency(exp.amount, event.country)}</div>
                                    </div>
                                ))
                            ) : (
                                <div className="tab-empty-state" style={{ padding: 20 }}>No expenses added yet</div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // Host Event Overview (Guest-focused with True Headcount, Dietary & Playlist aggregates)
    const guestList = (event.guests || []).filter(Boolean);
    const totalGuests = guestList.length;
    const confirmedGuests = guestList.filter(g => g.rsvp_status === 'going' || g.rsvp === true);
    const confirmedHeadcount = confirmedGuests.reduce(
        (sum, g) => sum + Math.max(1, parseInt(g.expected_party_size || 1, 10) || 1),
        0
    );
    const maybeGuests = guestList.filter(g => g.rsvp_status === 'maybe');
    const maybeHeadcount = maybeGuests.reduce(
        (sum, g) => sum + Math.max(1, parseInt(g.expected_party_size || 1, 10) || 1),
        0
    );
    const checkedInGuests = guestList.filter(g => g.attended);
    const checkedInHeadcount = checkedInGuests.reduce(
        (sum, g) => sum + Math.max(1, parseInt(g.actual_party_size || g.attended_count || g.attendedCount || 1, 10) || 1),
        0
    );
    const declinedRSVP = guestList.filter(g => g.rsvp_status === 'declined' || g.rsvp === false).length;

    const activeGuests = guestList.filter(g => g.rsvp_status !== 'declined' && g.rsvp !== false);
    const headcountBreakdown = computeEventHeadcountBreakdown(guestList);
    const dietarySummary = headcountBreakdown.specialDietarySummary;
    const hasCateringOrHeadcountData =
        headcountBreakdown.going.totalHeadcount > 0 ||
        headcountBreakdown.maybe.totalHeadcount > 0;

    // Aggregate Crowd Song Requests, Potluck & Guest Notes
    const songRequests = activeGuests
        .filter(g => (g.song_request || '').trim())
        .map(g => ({ id: g.id, song: g.song_request.trim(), by: g.name }));

    const potluckItems = activeGuests
        .filter(g => (g.bringing_item || '').trim())
        .map(g => ({ id: g.id, item: g.bringing_item.trim(), by: g.name }));

    const guestNotes = guestList
        .filter(g => (g.guest_note || '').trim())
        .map(g => ({
            id: g.id,
            note: g.guest_note.trim(),
            by: g.name,
            status: g.rsvp_status || (g.rsvp === true ? 'going' : g.rsvp === false ? 'declined' : 'pending'),
        }));

    // Task Stats
    const totalTasks = event.tasks?.length || 0;
    const pendingTasks = event.tasks?.filter(t => t.status === 'pending') || [];

    // Countdown
    const eventDate = parseLocalEventDate(event.date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (eventDate) eventDate.setHours(0, 0, 0, 0);
    const daysUntil = eventDate ? Math.round((eventDate - today) / (1000 * 60 * 60 * 24)) : null;

    const attendanceDenominator = confirmedHeadcount > 0 ? confirmedHeadcount : totalGuests;
    const attendanceRate = attendanceDenominator > 0 ? Math.min(100, Math.round((checkedInHeadcount / attendanceDenominator) * 100)) : 0;

    return (
        <div className="event-tab-page">
            <CategoryTourWrapper
                tabId="overview"
                steps={[
                    {
                        target: '.tour-quick-actions',
                        content: 'Use these quick actions to navigate key areas like scanning guests, viewing attendance, or managing your budget.',
                        placement: 'bottom',
                        disableBeacon: true,
                    }
                ]}
            />
            {/* Minimal Hero Section (Host View) */}
            <div style={{ marginBottom: 28, padding: '0 4px' }}>
                <div style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 12px',
                    borderRadius: '20px',
                    background: 'rgba(99, 102, 241, 0.15)',
                    color: '#818cf8',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: 12
                }}>
                    <Calendar size={14} />
                    {daysUntil !== null ? (daysUntil > 0 ? `${daysUntil} Days Away` : daysUntil === 0 ? 'Today!' : 'Event Passed') : 'No Date Set'}
                </div>

                <h1 style={{
                    fontSize: '32px',
                    fontWeight: 800,
                    color: 'var(--text-primary)',
                    margin: '0 0 12px 0',
                    letterSpacing: '-0.5px',
                    lineHeight: 1.1
                }}>
                    {event.title}
                </h1>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12, fontSize: '15px', color: 'var(--text-secondary)' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Clock size={16} className="text-tertiary" />
                        {eventDate
                            ? eventDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                            : 'Date TBD'}
                        {formatEventTimeRange(event) ? ` • ${formatEventTimeRange(event)}` : ''}
                    </span>
                    {formatCleanVenueLine(event) && (
                        <>
                            <span style={{ width: 4, height: 4, background: 'var(--text-tertiary)', borderRadius: '50%' }}></span>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <MapPin size={16} className="text-tertiary" />
                                <a 
                                    href={`https://maps.google.com/?q=${encodeURIComponent(formatCleanVenueLine(event))}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{ color: 'inherit', textDecoration: 'none', cursor: 'pointer' }}
                                >
                                    {formatCleanVenueLine(event)}
                                </a>
                            </span>
                        </>
                    )}
                    {event.role !== 'guest' && (
                        <button
                            type="button"
                            onClick={openEditModal}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                minHeight: 34,
                                padding: '4px 11px',
                                borderRadius: 999,
                                border: formatEventTimeRange(event)
                                    ? '1px solid rgba(129, 140, 248, 0.4)'
                                    : '1.5px solid rgba(245, 158, 11, 0.65)',
                                background: formatEventTimeRange(event)
                                    ? 'rgba(99, 102, 241, 0.14)'
                                    : 'rgba(245, 158, 11, 0.18)',
                                color: formatEventTimeRange(event) ? '#c7d2fe' : '#fde68a',
                                fontSize: '12.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            {formatEventTimeRange(event) ? (
                                <>
                                    <Pencil size={13} /> Edit Date &amp; Time
                                </>
                            ) : (
                                <>
                                    <Clock size={13} /> Set Event Time
                                </>
                            )}
                        </button>
                    )}
                </div>
            </div>

            {/* Quick Actions Row */}
            <div className="tab-stats-grid tour-quick-actions" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginBottom: 20 }}>
                <div className="stats-card" onClick={() => navigate('/scanner')} style={{ cursor: 'pointer', padding: 12 }}>
                    <div style={{ width: 40, height: 40, borderRadius: 12, background: 'rgba(99, 102, 241, 0.12)', color: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                        <Users size={20} />
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>Scan Guest</span>
                </div>
                <div className="stats-card" onClick={() => onTabChange && onTabChange('guests')} style={{ cursor: 'pointer', padding: 12 }}>
                    <div style={{ width: 40, height: 40, borderRadius: 12, background: 'rgba(16, 185, 129, 0.12)', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                        <Users size={20} />
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>Guest List</span>
                </div>
                <div className="stats-card" onClick={() => onTabChange && onTabChange('photos')} style={{ cursor: 'pointer', padding: 12 }}>
                    <div style={{ width: 40, height: 40, borderRadius: 12, background: 'rgba(236, 72, 153, 0.14)', color: '#f472b6', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                        <Camera size={20} />
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>Party Photos</span>
                </div>
            </div>

            {/* Magic AI Invite & WhatsApp Group Link Hero Card */}
            {(() => {
                const inviteDesign = event.inviteDesign || event.data?.inviteDesign || {};
                const activeTheme = getInviteTheme(inviteDesign.themeId);
                const groupUrl = getGroupInviteUrl(event.id);
                return (
                    <div
                        style={{
                            marginBottom: 24,
                            padding: '1.15rem 1.25rem',
                            borderRadius: 18,
                            background: inviteDesign.backdropUrl
                                ? `linear-gradient(135deg, rgba(9, 6, 24, 0.84), rgba(15, 23, 42, 0.9)), url(${inviteDesign.backdropUrl}) center / cover`
                                : activeTheme.pageBg,
                            border: `1.5px solid ${activeTheme.cardBorder}`,
                            color: activeTheme.textPrimary,
                            boxShadow: '0 14px 32px rgba(0, 0, 0, 0.22)',
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                            <div>
                                <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: activeTheme.accent, marginBottom: 4 }}>
                                    ✨ Magic AI Invitation • {activeTheme.name}
                                </div>
                                <div style={{ fontSize: 17, fontWeight: 800, fontFamily: activeTheme.headlineFont }}>
                                    {inviteDesign.headline || event.title}
                                </div>
                                <div style={{ fontSize: 12.5, opacity: 0.85, marginTop: 2 }}>
                                    Drop 1 link in WhatsApp — guests RSVP in 10s, request songs &amp; get QR tickets.
                                </div>
                            </div>
                        </div>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                            {event.role !== 'guest' && (
                            <button
                                type="button"
                                onClick={() => setShowInviteStudio(true)}
                                style={{
                                    minHeight: 40,
                                    padding: '0.45rem 0.9rem',
                                    borderRadius: 11,
                                    border: 'none',
                                    background: activeTheme.buttonBg,
                                    color: activeTheme.buttonText,
                                    fontWeight: 800,
                                    fontSize: 13,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                }}
                            >
                                <Wand2 size={15} /> Design AI Invite
                            </button>
                            )}

                            <button
                                type="button"
                                onClick={async () => {
                                    try {
                                        await navigator.clipboard.writeText(groupUrl);
                                    } catch {
                                        const ta = document.createElement('textarea');
                                        ta.value = groupUrl;
                                        document.body.appendChild(ta);
                                        ta.select();
                                        document.execCommand('copy');
                                        document.body.removeChild(ta);
                                    }
                                    setCopiedGroupLink(true);
                                    setTimeout(() => setCopiedGroupLink(false), 2200);
                                }}
                                style={{
                                    minHeight: 40,
                                    padding: '0.45rem 0.85rem',
                                    borderRadius: 11,
                                    border: `1px solid ${activeTheme.cardBorder}`,
                                    background: 'rgba(15, 23, 42, 0.55)',
                                    color: '#ffffff',
                                    fontWeight: 700,
                                    fontSize: 13,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                }}
                            >
                                <Copy size={14} /> {copiedGroupLink ? 'Link Copied!' : 'Copy Group Link'}
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    shareInvitePosterAndLink({
                                        event,
                                        inviteUrl: groupUrl,
                                    });
                                }}
                                style={{
                                    minHeight: 40,
                                    padding: '0.45rem 0.9rem',
                                    borderRadius: 11,
                                    border: 'none',
                                    background: '#25D366',
                                    color: '#052e16',
                                    fontWeight: 800,
                                    fontSize: 13,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 6,
                                }}
                            >
                                <Share2 size={14} /> Share on WhatsApp
                            </button>

                            {onTabChange && (
                                <button
                                    type="button"
                                    onClick={() => onTabChange('games')}
                                    style={{
                                        minHeight: 40,
                                        padding: '0.45rem 0.85rem',
                                        borderRadius: 11,
                                        border: '1px solid rgba(250, 204, 21, 0.45)',
                                        background: 'rgba(245, 158, 11, 0.18)',
                                        color: '#fef08a',
                                        fontWeight: 800,
                                        fontSize: 13,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 6,
                                    }}
                                >
                                    <Gamepad2 size={15} /> Host Tambola &amp; Games
                                </button>
                            )}
                        </div>
                    </div>
                );
            })()}

            {/* AI Budget Optimizer */}
            {FEATURES.AI_ASSISTANT && !isSharedEvent && (
                <div style={{ marginBottom: 24 }}>
                    <button
                        onClick={() => setShowAIOptimizer(!showAIOptimizer)}
                        className="btn btn-secondary"
                        style={{
                            width: '100%',
                            background: showAIOptimizer ? 'var(--bg-secondary)' : 'transparent',
                            borderColor: showAIOptimizer ? 'var(--primary)' : 'var(--border-color)',
                            color: showAIOptimizer ? 'var(--primary)' : 'var(--text-primary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.5rem',
                            padding: '0.75rem'
                        }}
                    >
                        <Sparkles size={16} />
                        {showAIOptimizer ? 'Hide Budget Optimizer' : 'AI Budget Optimizer'}
                    </button>

                    {showAIOptimizer && (
                        <div style={{ marginTop: '1rem' }}>
                            <AIBudgetOptimizer event={event} />
                        </div>
                    )}
                </div>
            )}

            {/* Attendance Analytics */}
            {event.guests && event.guests.length > 0 && (
                <AttendanceStatsWidget guests={event.guests} />
            )}

            {/* Host Headcount (Adults / Kids + Kids Age Groups), Veg / Non-Veg Catering, Playlist & Notes Hub */}
            {(hasCateringOrHeadcountData || dietarySummary.length > 0 || songRequests.length > 0 || potluckItems.length > 0 || guestNotes.length > 0) && (
                <div
                    style={{
                        background: 'var(--bg-card)',
                        borderRadius: 'var(--radius-lg)',
                        padding: '1.2rem',
                        marginBottom: '1.4rem',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '1.1rem',
                    }}
                >
                    <h3
                        style={{
                            margin: 0,
                            fontSize: '0.96rem',
                            fontWeight: 800,
                            color: 'var(--text-primary)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                        }}
                    >
                        <Sparkles size={17} style={{ color: '#a855f7' }} />
                        Headcount, Catering (Veg / Non-Veg), Playlist &amp; Notes
                    </h3>

                    {/* 1A. Adults vs Kids Breakdown + Kids Age Groups */}
                    {hasCateringOrHeadcountData && (
                        <div>
                            <div
                                style={{
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.05em',
                                    color: 'var(--text-secondary)',
                                    marginBottom: '0.5rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 6,
                                }}
                            >
                                <Users size={14} style={{ color: '#818cf8' }} />
                                Adults &amp; Kids Breakdown (Confirmed Going)
                            </div>

                            <div
                                style={{
                                    display: 'grid',
                                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                                    gap: '0.6rem',
                                }}
                            >
                                <div
                                    style={{
                                        padding: '0.65rem 0.85rem',
                                        borderRadius: 12,
                                        background: 'rgba(99, 102, 241, 0.12)',
                                        border: '1px solid rgba(129, 140, 248, 0.3)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                    }}
                                >
                                    <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                        🧑 Adults
                                    </span>
                                    <strong style={{ fontSize: '1.15rem', fontWeight: 800, color: '#a5b4fc' }}>
                                        {headcountBreakdown.going.adults}
                                    </strong>
                                </div>

                                <div
                                    style={{
                                        padding: '0.65rem 0.85rem',
                                        borderRadius: 12,
                                        background: 'rgba(236, 72, 153, 0.12)',
                                        border: '1px solid rgba(244, 114, 182, 0.3)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                    }}
                                >
                                    <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                        🧒 Kids
                                    </span>
                                    <strong style={{ fontSize: '1.15rem', fontWeight: 800, color: '#f472b6' }}>
                                        {headcountBreakdown.going.kids}
                                    </strong>
                                </div>
                            </div>

                            {headcountBreakdown.maybe.totalHeadcount > 0 && (
                                <div style={{ fontSize: '0.75rem', color: '#fbbf24', marginTop: '0.4rem', fontWeight: 600 }}>
                                    + Maybe buffer: {headcountBreakdown.maybe.adults} Adults • {headcountBreakdown.maybe.kids} Kids
                                </div>
                            )}

                            {/* Kids Age Group Pills */}
                            {headcountBreakdown.kidsAgeBreakdown.length > 0 && (
                                <div style={{ marginTop: '0.6rem' }}>
                                    <div
                                        style={{
                                            fontSize: '0.72rem',
                                            fontWeight: 700,
                                            color: 'var(--text-secondary)',
                                            marginBottom: '0.35rem',
                                        }}
                                    >
                                        🧒 Kids by Age Group:
                                    </div>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                                        {headcountBreakdown.kidsAgeBreakdown.map((ag) => (
                                            <span
                                                key={ag.key}
                                                title={
                                                    ag.families.length > 0
                                                        ? `Families: ${ag.families.join(', ')}`
                                                        : undefined
                                                }
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: 5,
                                                    padding: '0.3rem 0.7rem',
                                                    borderRadius: 999,
                                                    fontSize: '0.78rem',
                                                    fontWeight: 700,
                                                    background: 'rgba(244, 114, 182, 0.14)',
                                                    border: '1px solid rgba(244, 114, 182, 0.35)',
                                                    color: '#fbcfe8',
                                                }}
                                            >
                                                {ag.emoji} {ag.shortLabel}:{' '}
                                                <strong>{ag.goingCount}</strong>
                                                {ag.maybeCount > 0 ? ` (+${ag.maybeCount} maybe)` : ''}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* 1B. Veg vs Non-Veg Catering Breakdown */}
                    {hasCateringOrHeadcountData && (() => {
                        const gVeg = headcountBreakdown.going.veg;
                        const gNonVeg = headcountBreakdown.going.nonVeg;
                        const gUnspec = headcountBreakdown.going.unspecifiedFood;
                        const gTotal = Math.max(1, headcountBreakdown.going.totalHeadcount);
                        return (
                            <div>
                                <div
                                    style={{
                                        fontSize: '0.75rem',
                                        fontWeight: 700,
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.05em',
                                        color: 'var(--text-secondary)',
                                        marginBottom: '0.5rem',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 6,
                                    }}
                                >
                                    <Utensils size={14} style={{ color: '#34d399' }} />
                                    Veg &amp; Non-Veg Food Breakdown (Confirmed Going)
                                </div>

                                <div
                                    style={{
                                        display: 'grid',
                                        gridTemplateColumns:
                                            gUnspec > 0
                                                ? 'repeat(3, minmax(0, 1fr))'
                                                : 'repeat(2, minmax(0, 1fr))',
                                        gap: '0.55rem',
                                    }}
                                >
                                    <div
                                        style={{
                                            padding: '0.6rem 0.75rem',
                                            borderRadius: 12,
                                            background: 'rgba(16, 185, 129, 0.14)',
                                            border: '1px solid rgba(52, 211, 153, 0.35)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 6,
                                        }}
                                    >
                                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#a7f3d0' }}>
                                            🌿 Veg
                                        </span>
                                        <strong style={{ fontSize: '1.1rem', fontWeight: 800, color: '#34d399' }}>
                                            {gVeg}
                                        </strong>
                                    </div>

                                    <div
                                        style={{
                                            padding: '0.6rem 0.75rem',
                                            borderRadius: 12,
                                            background: 'rgba(249, 115, 22, 0.14)',
                                            border: '1px solid rgba(251, 146, 60, 0.38)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 6,
                                        }}
                                    >
                                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#fed7aa' }}>
                                            🍗 Non-Veg
                                        </span>
                                        <strong style={{ fontSize: '1.1rem', fontWeight: 800, color: '#fb923c' }}>
                                            {gNonVeg}
                                        </strong>
                                    </div>

                                    {gUnspec > 0 && (
                                        <div
                                            style={{
                                                padding: '0.6rem 0.75rem',
                                                borderRadius: 12,
                                                background: 'rgba(148, 163, 184, 0.1)',
                                                border: '1px solid rgba(148, 163, 184, 0.25)',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                gap: 6,
                                            }}
                                        >
                                            <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                                ❔ Unset
                                            </span>
                                            <strong style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                                                {gUnspec}
                                            </strong>
                                        </div>
                                    )}
                                </div>

                                {/* Proportional Veg / Non-Veg Visual Bar */}
                                {headcountBreakdown.going.totalHeadcount > 0 && (
                                    <div
                                        style={{
                                            display: 'flex',
                                            height: 7,
                                            borderRadius: 999,
                                            overflow: 'hidden',
                                            marginTop: '0.55rem',
                                            background: 'rgba(148, 163, 184, 0.2)',
                                        }}
                                    >
                                        {gVeg > 0 && (
                                            <div
                                                style={{
                                                    width: `${(gVeg / gTotal) * 100}%`,
                                                    background: '#10b981',
                                                }}
                                            />
                                        )}
                                        {gNonVeg > 0 && (
                                            <div
                                                style={{
                                                    width: `${(gNonVeg / gTotal) * 100}%`,
                                                    background: '#f97316',
                                                }}
                                            />
                                        )}
                                    </div>
                                )}

                                {(headcountBreakdown.maybe.veg > 0 || headcountBreakdown.maybe.nonVeg > 0) && (
                                    <div style={{ fontSize: '0.74rem', color: '#fbbf24', marginTop: '0.4rem', fontWeight: 600 }}>
                                        + Maybe food buffer: 🌿 {headcountBreakdown.maybe.veg} Veg • 🍗 {headcountBreakdown.maybe.nonVeg} Non-Veg
                                    </div>
                                )}
                            </div>
                        );
                    })()}

                    {/* 1C. Special Dietary & Allergy Tally */}
                    {dietarySummary.length > 0 && (
                        <div>
                            <div
                                style={{
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.05em',
                                    color: 'var(--text-secondary)',
                                    marginBottom: '0.45rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 6,
                                }}
                            >
                                <Utensils size={14} style={{ color: '#34d399' }} />
                                Allergies &amp; Special Dietary Notes
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                                {dietarySummary.map((item) => {
                                    const isAllergy = /allerg/i.test(item.label);
                                    return (
                                        <span
                                            key={item.label}
                                            title={`Guests: ${item.names.join(', ')}`}
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: 6,
                                                padding: '0.35rem 0.75rem',
                                                borderRadius: 999,
                                                fontSize: '0.8rem',
                                                fontWeight: 700,
                                                background: isAllergy
                                                    ? 'rgba(239, 68, 68, 0.16)'
                                                    : 'rgba(16, 185, 129, 0.14)',
                                                border: `1px solid ${
                                                    isAllergy
                                                        ? 'rgba(248, 113, 113, 0.45)'
                                                        : 'rgba(52, 211, 153, 0.35)'
                                                }`,
                                                color: isAllergy ? '#fca5a5' : '#6ee7b7',
                                            }}
                                        >
                                            {isAllergy ? '⚠️' : '🥗'} {item.label}:{' '}
                                            <strong>{item.count}</strong>
                                        </span>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* 2. Crowd Song Requests */}
                    {songRequests.length > 0 && (
                        <div>
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                    marginBottom: '0.45rem',
                                }}
                            >
                                <span
                                    style={{
                                        fontSize: '0.75rem',
                                        fontWeight: 700,
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.05em',
                                        color: 'var(--text-secondary)',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 6,
                                    }}
                                >
                                    <Music size={14} style={{ color: '#c084fc' }} />
                                    Requested Songs ({songRequests.length})
                                </span>
                                <button
                                    type="button"
                                    onClick={async () => {
                                        const text = songRequests
                                            .map((s, idx) => `${idx + 1}. ${s.song} (req. by ${s.by})`)
                                            .join('\n');
                                        try {
                                            await navigator.clipboard.writeText(text);
                                        } catch {
                                            const ta = document.createElement('textarea');
                                            ta.value = text;
                                            document.body.appendChild(ta);
                                            ta.select();
                                            document.execCommand('copy');
                                            document.body.removeChild(ta);
                                        }
                                        setCopiedPlaylist(true);
                                        setTimeout(() => setCopiedPlaylist(false), 2200);
                                    }}
                                    style={{
                                        padding: '3px 10px',
                                        borderRadius: 999,
                                        border: '1px solid rgba(192, 132, 252, 0.4)',
                                        background: 'rgba(168, 85, 247, 0.14)',
                                        color: '#e9d5ff',
                                        fontSize: '0.74rem',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                    }}
                                >
                                    <Copy size={12} /> {copiedPlaylist ? 'Copied!' : 'Copy Playlist'}
                                </button>
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                                {songRequests.map((s) => (
                                    <span
                                        key={s.id}
                                        style={{
                                            padding: '0.3rem 0.7rem',
                                            borderRadius: 999,
                                            background: 'rgba(168, 85, 247, 0.12)',
                                            border: '1px solid rgba(192, 132, 252, 0.25)',
                                            color: 'var(--text-primary)',
                                            fontSize: '0.8rem',
                                        }}
                                    >
                                        🎵 <strong>{s.song}</strong>{' '}
                                        <span style={{ color: 'var(--text-secondary)' }}>({s.by})</span>
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* 3. Potluck Items */}
                    {potluckItems.length > 0 && (
                        <div>
                            <div
                                style={{
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.05em',
                                    color: 'var(--text-secondary)',
                                    marginBottom: '0.4rem',
                                }}
                            >
                                🍲 Potluck Contributions
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                                {potluckItems.map((p) => (
                                    <span
                                        key={p.id}
                                        style={{
                                            padding: '0.3rem 0.7rem',
                                            borderRadius: 999,
                                            background: 'rgba(245, 158, 11, 0.12)',
                                            border: '1px solid rgba(251, 191, 36, 0.28)',
                                            color: 'var(--text-primary)',
                                            fontSize: '0.8rem',
                                        }}
                                    >
                                        🍲 <strong>{p.item}</strong>{' '}
                                        <span style={{ color: 'var(--text-secondary)' }}>({p.by})</span>
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* 4. Guest Notes */}
                    {guestNotes.length > 0 && (
                        <div>
                            <div
                                style={{
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.05em',
                                    color: 'var(--text-secondary)',
                                    marginBottom: '0.45rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 6,
                                }}
                            >
                                <MessageSquare size={14} style={{ color: '#38bdf8' }} />
                                Notes from Guests ({guestNotes.length})
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                                {guestNotes.slice(0, 8).map((n) => (
                                    <div
                                        key={n.id}
                                        style={{
                                            padding: '0.5rem 0.75rem',
                                            borderRadius: 10,
                                            background: 'rgba(255, 255, 255, 0.04)',
                                            border: '1px solid rgba(255, 255, 255, 0.07)',
                                            fontSize: '0.82rem',
                                            color: 'var(--text-primary)',
                                        }}
                                    >
                                        <strong>{n.by}:</strong> &ldquo;{n.note}&rdquo;
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* At a Glance Stats */}
            <h3 className="section-title">At a Glance</h3>
            <div className="tab-stats-grid">
                {/* RSVP Card (Span 2) */}
                <div className="stats-card" style={{ gridColumn: 'span 2', flexDirection: 'row', justifyContent: 'space-between', textAlign: 'left' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div style={{ width: 48, height: 48, borderRadius: 12, background: 'rgba(99, 102, 241, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Users size={24} color="var(--primary)" />
                        </div>
                        <div>
                            <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1 }}>
                                {confirmedHeadcount}
                            </div>
                            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                                Total People Going ({confirmedGuests.length} {confirmedGuests.length === 1 ? 'RSVP' : 'RSVPs'})
                            </div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: '#a5b4fc', marginTop: 2 }}>
                                🧑 {headcountBreakdown.going.adults} Adults • 🧒 {headcountBreakdown.going.kids} Kids
                            </div>
                            {(headcountBreakdown.going.veg > 0 || headcountBreakdown.going.nonVeg > 0) && (
                                <div style={{ fontSize: 12, fontWeight: 700, color: '#34d399', marginTop: 1 }}>
                                    🌿 {headcountBreakdown.going.veg} Veg • 🍗 {headcountBreakdown.going.nonVeg} Non-Veg
                                </div>
                            )}
                        </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                        {maybeHeadcount > 0 && (
                            <div style={{ fontSize: 13, fontWeight: 700, color: '#f59e0b' }}>
                                {maybeHeadcount} Maybe
                            </div>
                        )}
                        <div style={{ fontSize: 13, fontWeight: 700, color: '#ef4444' }}>{declinedRSVP} Declined</div>
                    </div>
                </div>

                {/* Checked In */}
                <div className="stats-card" style={{ alignItems: 'flex-start', textAlign: 'left' }}>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 4 }}>Checked In</div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                        <span style={{ fontSize: 24, fontWeight: 700, color: 'var(--text-primary)' }}>{checkedInHeadcount}</span>
                        <span style={{ fontSize: 12, color: '#10b981', fontWeight: 600 }}>{attendanceRate}%</span>
                    </div>
                    <div style={{ width: '100%', height: 4, background: 'var(--bg-tertiary)', borderRadius: 2, marginTop: 8, overflow: 'hidden' }}>
                        <div style={{ width: `${attendanceRate}%`, height: '100%', background: '#10b981' }} />
                    </div>
                </div>

                {/* Pending Tasks — a Planning feature, hidden when that tab is off */}
                {FEATURES.PLANNING_TAB && (
                <div className="stats-card" style={{ alignItems: 'flex-start', textAlign: 'left' }}>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 4 }}>Pending Tasks</div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                        <span style={{ fontSize: 24, fontWeight: 700, color: 'var(--text-primary)' }}>{pendingTasks.length}</span>
                        <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>/ {totalTasks}</span>
                    </div>
                    <div style={{ width: '100%', height: 4, background: 'var(--bg-tertiary)', borderRadius: 2, marginTop: 8, overflow: 'hidden' }}>
                        <div style={{ width: `${totalTasks > 0 ? ((totalTasks - pendingTasks.length) / totalTasks) * 100 : 0}%`, height: '100%', background: 'var(--warning)' }} />
                    </div>
                </div>
                )}
            </div>

            {/* List Preview (Tasks) */}
            {
                event.tasks && event.tasks.length > 0 && pendingTasks.length > 0 && (
                    <div style={{ marginTop: 24 }}>
                        <h3 className="section-title">Action Items</h3>
                        <div className="tab-list">
                            {pendingTasks.slice(0, 3).map(task => (
                                <div key={task.id} className="tab-list-item">
                                    <div style={{ width: 20, height: 20, borderRadius: 6, border: '2px solid var(--text-tertiary)' }} />
                                    <div style={{ flex: 1, fontSize: 14, fontWeight: 500, color: 'var(--text-primary)' }}>{task.text || task.title}</div>
                                    {task.assignee && (
                                        <div style={{ fontSize: 11, padding: '2px 8px', background: 'var(--bg-tertiary)', borderRadius: 10, color: 'var(--text-secondary)' }}>{task.assignee}</div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                )
            }

            {/* Guest Modal */}
            {
                showGuestModal && (
                    <div className="modal-overlay" onClick={() => setShowGuestModal(false)}>
                        <div className="modal-card" onClick={e => e.stopPropagation()}>
                            <div className="section-header">
                                <h3 className="section-title">{modalTitle}</h3>
                                <button onClick={() => setShowGuestModal(false)} style={{ border: 'none', background: 'transparent' }}><X size={20} /></button>
                            </div>
                            <div className="tab-list">
                                {modalGuests.length === 0 ? (
                                    <div className="tab-empty-state">No guests found</div>
                                ) : (
                                    modalGuests.map(guest => (
                                        <div key={guest.id} className="tab-list-item">
                                            <div style={{ flex: 1 }}>
                                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{guest.name}</div>
                                                {guest.phone && <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{guest.phone}</div>}
                                            </div>
                                            {guest.attended && <CheckCircle size={16} color="#10b981" />}
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    </div>
                )
            }
            <GenerateInviteModal
                isOpen={showInviteStudio}
                onClose={() => setShowInviteStudio(false)}
                event={event}
            />

            {!onEditEvent && (
                <EditEventModal
                    isOpen={showLocalEditModal}
                    onClose={() => setShowLocalEditModal(false)}
                    event={event}
                />
            )}
        </div >
    );
};

export default OverviewTab;
