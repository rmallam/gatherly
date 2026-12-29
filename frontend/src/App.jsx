import React, { useEffect, Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { App as CapacitorApp } from '@capacitor/app';
import { AuthProvider } from './context/AuthContext';
import { AppProvider } from './context/AppContext';
import { ThemeProvider } from './context/ThemeContext';
import { FEATURES } from './config/features';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';
import pushNotificationService from './services/PushNotificationService';

// Eagerly loaded: the first screens a user hits on cold start.
import Login from './pages/Login';
import ManagerDashboard from './pages/ManagerDashboard';

// Everything else is code-split so it isn't shipped in the initial bundle.
const Landing = lazy(() => import('./pages/Landing'));
const Signup = lazy(() => import('./pages/Signup'));
const EventDetailsTabs = lazy(() => import('./pages/EventDetailsTabs'));
const GuestEventView = lazy(() => import('./pages/GuestEventView'));
const Scanner = lazy(() => import('./pages/Scanner'));
const RSVP = lazy(() => import('./pages/RSVP'));
const PublicInvitation = lazy(() => import('./pages/PublicInvitation'));
const EventWall = lazy(() => import('./pages/EventWall'));
const Profile = lazy(() => import('./pages/Profile'));
const NotificationList = lazy(() => import('./pages/NotificationList'));
const MyContacts = lazy(() => import('./pages/MyContacts'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const PaywallPage = lazy(() => import('./pages/PaywallPage'));
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'));

// Full-screen fallback while a route chunk downloads.
const RouteLoading = () => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', color: '#8b5cf6' }}>
        Loading…
    </div>
);

import { handleAppBackButton } from './hooks/useBackButton';

// Back button handler component
function BackButtonHandler() {
    const navigate = useNavigate();
    const location = useLocation();

    useEffect(() => {
        let backButtonHandler;
        
        const setupListener = async () => {
            backButtonHandler = await CapacitorApp.addListener('backButton', ({ canGoBack }) => {
                // Let modals handle the back button first
                if (handleAppBackButton()) {
                    return;
                }

                // If on home/dashboard, exit app
                if (location.pathname === '/' || location.pathname === '/manager') {
                    CapacitorApp.exitApp();
                } else if (canGoBack || (window.history.state && window.history.state.idx > 0)) {
                    // Navigate back
                    navigate(-1);
                } else {
                    // Go to home
                    navigate('/');
                }
            });
        };
        
        setupListener();

        return () => {
            if (backButtonHandler) {
                backButtonHandler.remove();
            }
        };
    }, [navigate, location]);

    return null;
}

// Deep link handler component
function DeepLinkHandler() {
    const navigate = useNavigate();

    useEffect(() => {
        let urlOpenHandler;

        const navigateToIncomingUrl = (rawUrl) => {
            if (!rawUrl) return;
            try {
                let path, search;
                if (rawUrl.startsWith('hosteze://')) {
                    const urlWithoutScheme = rawUrl.replace('hosteze://', '');
                    const [pathPart, queryPart] = urlWithoutScheme.split('?');
                    path = '/' + pathPart.replace(/^\/+/, '');
                    search = queryPart ? '?' + queryPart : '';
                } else {
                    const url = new URL(rawUrl);
                    path = url.pathname;
                    search = url.search;
                }
                if (path && path !== '/') {
                    navigate(path + search, { replace: true });
                }
            } catch (error) {
                console.error('Error parsing deep link:', error);
            }
        };

        const setupListener = async () => {
            // Handle cold-start launch URL on Android/iOS
            try {
                const launch = await CapacitorApp.getLaunchUrl();
                if (launch?.url) {
                    navigateToIncomingUrl(launch.url);
                }
            } catch {
                // Ignore on web where getLaunchUrl is a no-op
            }

            urlOpenHandler = await CapacitorApp.addListener('appUrlOpen', (data) => {
                navigateToIncomingUrl(data?.url);
            });
        };

        setupListener();

        return () => {
            if (urlOpenHandler) {
                urlOpenHandler.remove();
            }
        };
    }, [navigate]);

    return null;
}

// Catch-all route: auto-recovers misspelled invite URLs (e.g. /invithe/<id>, /invites/<id>)
// and avoids ever showing a blank screen on unknown paths.
function SmartNotFoundRoute() {
    const location = useLocation();
    const inviteMatch = location.pathname.match(
        /^\/(?:invit[a-z]*|i)\/([0-9a-fA-F-]{8,})(?:\/)?$/
    );
    if (inviteMatch) {
        return <Navigate to={`/invite/${inviteMatch[1]}${location.search || ''}`} replace />;
    }
    return (
        <div
            style={{
                minHeight: '100vh',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '2rem',
                textAlign: 'center',
                background: '#0f172a',
                color: '#f8fafc',
            }}
        >
            <h1 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: '0.5rem' }}>
                Page Not Found
            </h1>
            <p style={{ color: '#94a3b8', marginBottom: '1.25rem', maxWidth: 360 }}>
                Check the link you opened, or head to HostEze Home.
            </p>
            <a
                href="/"
                style={{
                    padding: '0.7rem 1.3rem',
                    borderRadius: 12,
                    background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                    color: '#fff',
                    fontWeight: 700,
                    textDecoration: 'none',
                }}
            >
                Go to HostEze
            </a>
        </div>
    );
}

function App() {
    // Initialize OneSignal on app start
    useEffect(() => {
        pushNotificationService.initialize();
    }, []);

    return (
        <ErrorBoundary>
        <AuthProvider>
            <ThemeProvider>
                <AppProvider>
                    <BrowserRouter>
                        <BackButtonHandler />
                        <DeepLinkHandler />
                        <Suspense fallback={<RouteLoading />}>
                        <Routes>
                            {/* Public routes */}
                            <Route path="/login" element={<Login />} />
                            <Route path="/signup" element={<Signup />} />
                            <Route path="/privacy" element={<PrivacyPolicy />} />
                            <Route path="/privacy-policy" element={<PrivacyPolicy />} />
                            <Route path="/rsvp/:eventId/:guestId" element={<RSVP />} />
                            <Route path="/invite/:id" element={<PublicInvitation />} />
                            <Route path="/invites/:id" element={<PublicInvitation />} />
                            <Route path="/i/:id" element={<PublicInvitation />} />

                            {/* Protected routes */}
                            <Route path="/" element={
                                <ProtectedRoute>
                                    <Layout>
                                        <ManagerDashboard />
                                    </Layout>
                                </ProtectedRoute>
                            } />
                            {/* Redirect /manager to / to avoid duplicate routes */}
                            <Route path="/manager" element={<Navigate to="/" replace />} />
                            <Route path="/event/:id" element={
                                <ProtectedRoute>
                                    <Layout>
                                        <EventDetailsTabs />
                                    </Layout>
                                </ProtectedRoute>
                            } />
                            <Route path="/guest/event/:id" element={
                                <ProtectedRoute>
                                    <Layout>
                                        <GuestEventView />
                                    </Layout>
                                </ProtectedRoute>
                            } />
                            <Route path="/event/:eventId/wall" element={
                                <ProtectedRoute>
                                    <Layout>
                                        <EventWall />
                                    </Layout>
                                </ProtectedRoute>
                            } />
                            <Route path="/scanner" element={
                                <ProtectedRoute>
                                    <Layout>
                                        <Scanner />
                                    </Layout>
                                </ProtectedRoute>
                            } />
                            <Route path="/profile" element={
                                <ProtectedRoute>
                                    <Layout>
                                        <Profile />
                                    </Layout>
                                </ProtectedRoute>
                            } />
                            <Route path="/notifications" element={
                                <ProtectedRoute>
                                    <Layout>
                                        <NotificationList />
                                    </Layout>
                                </ProtectedRoute>
                            } />
                            <Route path="/contacts" element={
                                <ProtectedRoute>
                                    <Layout>
                                        <MyContacts />
                                    </Layout>
                                </ProtectedRoute>
                            } />
                            <Route path="/admin" element={
                                <ProtectedRoute>
                                    <Layout>
                                        <AdminDashboard />
                                    </Layout>
                                </ProtectedRoute>
                            } />
                            <Route path="/pro" element={
                                FEATURES.PRO_UPSELL ? (
                                    <ProtectedRoute>
                                        <Layout>
                                            <PaywallPage />
                                        </Layout>
                                    </ProtectedRoute>
                                ) : (
                                    <Navigate to="/" replace />
                                )
                            } />
                            <Route path="*" element={<SmartNotFoundRoute />} />
                        </Routes>
                        </Suspense>
                    </BrowserRouter>
                </AppProvider>
            </ThemeProvider>
        </AuthProvider>
        </ErrorBoundary>
    );
}

export default App;
