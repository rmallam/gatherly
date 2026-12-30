import React, { useState, Suspense, lazy } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { useBackButton } from '../hooks/useBackButton';
import TabNavigation from '../components/TabNavigation';
import OverviewTab from '../components/tabs/OverviewTab';
import EditEventModal from '../components/EditEventModal';
import PartyPhotoAlbum from '../components/PartyPhotoAlbum';
import PartyGamesArena from '../components/PartyGamesArena';
import { LayoutDashboard, Users, MessageCircle, ArrowLeft, Trash2, Pencil, Calendar, Image as ImageIcon, ClipboardList, DollarSign, ScanLine, Camera, Gamepad2 } from 'lucide-react';
import { FEATURES } from '../config/features';

import './EventDetails.css';

// Guests is the Lane-1 hero surface, so it stays eagerly loaded.
import EventDetails from './EventDetails';
import EventDetailsTour from '../components/tours/EventDetailsTour';

// Heavier / secondary tabs are code-split so they don't bloat the initial
// event screen. They only download when the user actually opens that tab.
const PlanningTab = lazy(() => import('../components/tabs/PlanningTab'));
const ScheduleTab = lazy(() => import('../components/tabs/ScheduleTab'));
const GalleryTab = lazy(() => import('../components/tabs/GalleryTab'));
const MessagesTab = lazy(() => import('../components/tabs/MessagesTab'));
const ExpensesDashboard = lazy(() => import('../components/expenses/ExpensesDashboard'));

// Lightweight fallback shown while a lazy tab chunk loads.
const TabLoading = () => (
    <div style={{ display: 'flex', justifyContent: 'center', padding: '48px', color: 'var(--text-secondary)' }}>
        Loading…
    </div>
);

const EventDetailsTabs = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { getEvent, updateEvent, deleteEvent } = useApp();
    const event = getEvent(id);
    const [activeTab, setActiveTab] = useState('overview');
    const [hasOpenedGames, setHasOpenedGames] = useState(false);
    const [showDeleteEventConfirm, setShowDeleteEventConfirm] = useState(false);
    const [showEditEventModal, setShowEditEventModal] = useState(false);
    const [tabsCollapsed, setTabsCollapsed] = useState(false);

    const handleTabSelect = (nextTab) => {
        if (nextTab === 'games') {
            setHasOpenedGames(true);
        }
        setActiveTab(nextTab);
    };

    useBackButton(() => setShowDeleteEventConfirm(false), showDeleteEventConfirm);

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

    const handleUpdateCatering = (items) => {
        updateEvent(id, {
            ...event,
            catering: { items }
        });
    };



    const handleUpdateTasks = (tasks) => {
        updateEvent(id, {
            ...event,
            tasks
        });
    };

    const handleUpdateVenue = (venue) => {
        updateEvent(id, {
            ...event,
            venue
        });
    };

    const handleUpdateDecorations = (decorations) => {
        updateEvent(id, { ...event, decorations });
    };

    const handleUpdateGifts = (gifts) => {
        updateEvent(id, { ...event, gifts });
    };

    const handleUpdateEntertainment = (entertainment) => {
        updateEvent(id, { ...event, entertainment });
    };

    const handleUpdateVendors = (vendors) => {
        updateEvent(id, { ...event, vendors });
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

    // Shared/trip events are gated off for the core-loop market test.
    const isSharedEvent = FEATURES.SHARED_EVENTS && event.event_type === 'shared';

    // Tabs for Host Events (Birthday, Wedding, Party). Overview + Guests + Party Photos
    // form the viral core loop; everything else only appears when its flag is on.
    const hostEventTabs = [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard },
        { id: 'guests', label: 'Guests', icon: Users, badge: event.guests?.length || 0 },
        { id: 'games', label: 'Games', icon: Gamepad2, badge: null },
        { id: 'photos', label: 'Photos', icon: Camera, badge: null },
        FEATURES.PLANNING_TAB && { id: 'planning', label: 'Planning', icon: ClipboardList, badge: null },
        FEATURES.GALLERY_TAB && { id: 'gallery', label: 'Gallery', icon: ImageIcon, badge: null },
        FEATURES.MESSAGES_TAB && { id: 'messages', label: 'Messages', icon: MessageCircle, badge: null }
    ].filter(Boolean);

    // Tabs for Shared Events (Trip, Outing, Group Activity)
    const sharedEventTabs = [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard },
        { id: 'schedule', label: 'Schedule', icon: Calendar, badge: null },
        { id: 'guests', label: 'Participants', icon: Users, badge: event.guests?.length || 0 },
        { id: 'expenses', label: 'Expenses', icon: DollarSign, badge: null },
        { id: 'gallery', label: 'Gallery', icon: ImageIcon, badge: null },
        { id: 'messages', label: 'Messages', icon: MessageCircle, badge: null }
    ];

    const tabs = isSharedEvent ? sharedEventTabs : hostEventTabs;

    return (
        <div className="event-details-container">
            <EventDetailsTour />
            {/* Sticky Event Title Header */}
            <div className="event-header-sticky">
                <div className="event-header-title-group">
                    <button
                        onClick={() => navigate('/manager')}
                        className="event-back-btn"
                    >
                        <ArrowLeft size={20} />
                    </button>
                    <h1 className="event-title">
                        {event.title}
                    </h1>
                </div>
                <div className="event-header-actions">
                    {!isSharedEvent && (
                        <button
                            onClick={() => navigate('/scanner')}
                            className="btn-checkin"
                            title="Scan guest QR codes to check them in"
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '8px 14px',
                                border: 'none',
                                borderRadius: '10px',
                                background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                                color: '#fff',
                                fontSize: '14px',
                                fontWeight: 600,
                                cursor: 'pointer',
                            }}
                        >
                            <ScanLine size={16} strokeWidth={2.5} /> Check In
                        </button>
                    )}
                    {FEATURES.EVENT_WALL && (
                        <Link
                            to={`/event/${id}/wall`}
                            className="btn-wall"
                        >
                            <MessageCircle size={16} strokeWidth={2.5} /> Wall
                        </Link>
                    )}
                    {event.role !== 'guest' && (
                        <button
                            type="button"
                            onClick={() => setShowEditEventModal(true)}
                            id="edit-event-button"
                            data-testid="edit-event-button"
                            className="btn-delete-event"
                            title="Edit Event Date & Details"
                            aria-label="Edit Event Date and Details"
                            style={{
                                color: '#a5b4fc',
                                borderColor: 'rgba(129, 140, 248, 0.35)',
                                background: 'rgba(99, 102, 241, 0.14)',
                            }}
                        >
                            <Pencil size={16} />
                        </button>
                    )}
                    {event.role !== 'guest' && (
                        <button
                            onClick={() => setShowDeleteEventConfirm(true)}
                            id="delete-event-button"
                            data-testid="delete-event-button"
                            className="btn-delete-event"
                            title="Delete Event"
                        >
                            <Trash2 size={16} />
                        </button>
                    )}
                </div>
            </div>

            <div style={{ padding: '16px' }}>
                {/* Tab Navigation with Collapse Toggle */}
                <div style={{ marginBottom: '16px' }}>
                    <button
                        onClick={() => setTabsCollapsed(!tabsCollapsed)}
                        className="tabs-collapse-btn"
                    >
                        {tabsCollapsed ? '▶' : '▼'} {tabsCollapsed ? 'Show Tabs' : 'Hide Tabs'}
                    </button>
                    {!tabsCollapsed && (
                        <TabNavigation tabs={tabs} activeTab={activeTab} onTabChange={handleTabSelect} />
                    )}
                </div>

                {/* Tab Content */}
                <div>
                    {activeTab === 'overview' && (
                        <OverviewTab
                            event={event}
                            onTabChange={handleTabSelect}
                            onEditEvent={() => setShowEditEventModal(true)}
                        />
                    )}
                    {activeTab === 'guests' && <EventDetails />}
                    {(activeTab === 'games' || hasOpenedGames) && (
                        <div
                            className="card"
                            style={{
                                display: activeTab === 'games' ? 'block' : 'none',
                                padding: '1.15rem',
                                borderRadius: 16,
                                background: 'var(--bg-card)',
                                border: '1px solid var(--border)',
                            }}
                        >
                            <PartyGamesArena
                                event={event}
                                mode="host"
                                isTabVisible={activeTab === 'games'}
                            />
                        </div>
                    )}
                    {activeTab === 'photos' && (
                        <div
                            className="card"
                            style={{
                                padding: '1.15rem',
                                borderRadius: 16,
                                background: 'var(--bg-card)',
                                border: '1px solid var(--border)',
                            }}
                        >
                            <PartyPhotoAlbum event={event} mode="host" />
                        </div>
                    )}
                    <Suspense fallback={<TabLoading />}>
                        {activeTab === 'schedule' && <ScheduleTab event={event} />}
                        {activeTab === 'expenses' && <ExpensesDashboard eventId={id} event={event} />}

                        {activeTab === 'planning' && (
                            <PlanningTab
                                event={event}
                                handleUpdateCatering={handleUpdateCatering}
                                handleUpdateTasks={handleUpdateTasks}
                                handleUpdateVenue={handleUpdateVenue}
                                handleUpdateDecorations={handleUpdateDecorations}
                                handleUpdateGifts={handleUpdateGifts}
                                handleUpdateEntertainment={handleUpdateEntertainment}
                                handleUpdateVendors={handleUpdateVendors}
                            />
                        )}

                        {activeTab === 'gallery' && <GalleryTab event={event} />}
                        {activeTab === 'messages' && <MessagesTab event={event} />}
                    </Suspense>
                </div>

                {/* Delete Event Confirmation Modal */}
                {showDeleteEventConfirm && (
                    <div className="glass-modal-overlay" onClick={() => setShowDeleteEventConfirm(false)}>
                        <div className="glass-modal-content" onClick={e => e.stopPropagation()}>
                            <h3>Delete Event?</h3>
                            <p>
                                Are you sure you want to delete <strong>{event.title}</strong>? This will permanently delete the event and all {event.guests?.length || 0} guest{event.guests?.length !== 1 ? 's' : ''}. This action cannot be undone.
                            </p>
                            <div className="glass-modal-actions">
                                <button
                                    onClick={() => setShowDeleteEventConfirm(false)}
                                    className="btn-cancel"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleDeleteEvent}
                                    id="confirm-delete-event-button"
                                    data-testid="confirm-delete-event-button"
                                    className="btn-danger-solid"
                                >
                                    <Trash2 size={16} /> Delete Event
                                </button>
                            </div>
                        </div>
                    </div>
                )}
                <EditEventModal
                    isOpen={showEditEventModal}
                    onClose={() => setShowEditEventModal(false)}
                    event={event}
                />
            </div>
        </div>
    );
};

export default EventDetailsTabs;
