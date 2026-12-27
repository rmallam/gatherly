import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Shield } from 'lucide-react';

const PrivacyPolicy = () => {
    return (
        <div style={{ minHeight: '100vh', background: 'var(--bg-primary, #0f172a)', color: 'var(--text-primary, #f8fafc)', padding: '1.5rem 1rem 4rem' }}>
            <div style={{ maxWidth: '800px', margin: '0 auto' }}>
                <div style={{ marginBottom: '1.25rem' }}>
                    <Link
                        to="/login"
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.4rem',
                            color: '#a855f7',
                            textDecoration: 'none',
                            fontWeight: 600,
                            fontSize: '0.9rem',
                        }}
                    >
                        <ArrowLeft size={16} /> Back to HostEze
                    </Link>
                </div>

                <div
                    className="card"
                    style={{
                        padding: '1.75rem',
                        borderRadius: '18px',
                        lineHeight: 1.65,
                        background: 'var(--bg-card, #1e293b)',
                        border: '1px solid rgba(255,255,255,0.1)',
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.75rem' }}>
                        <Shield size={24} color="#a855f7" />
                        <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800 }}>
                            Privacy Policy — HostEZE (HostEze)
                        </h1>
                    </div>

                    <p style={{ fontSize: '0.85rem', opacity: 0.8, marginBottom: '1.5rem' }}>
                        Effective &amp; Last Updated: December 28, 2026 • App Package: <code>com.hosteze.app</code> • Developer: Vyogo Technologies (reach.hosteze@gmail.com)
                    </p>

                    <h2 style={{ fontSize: '1.15rem', marginTop: '1.25rem' }}>1. Data We Collect</h2>
                    <ul>
                        <li><strong>Account &amp; OTP Sign-In:</strong> Name, email address, and/or phone number used to authenticate your account via one-time verification codes (OTP) or password.</li>
                        <li><strong>Event &amp; Guest RSVP Data:</strong> Event titles, dates, venues, invitation designs, guest names, optional phone/email, RSVP responses, party size, dietary preferences, and optional song/potluck notes.</li>
                        <li><strong>Device Permissions:</strong> Camera (used solely in real time to scan guest QR tickets or photograph receipts you select), Contacts (optional, accessed only when you tap Import Contacts), Biometrics (local OS unlock only), and Push Notification tokens.</li>
                    </ul>

                    <h2 style={{ fontSize: '1.15rem', marginTop: '1.25rem' }}>2. How Data Is Used &amp; Processed</h2>
                    <p>
                        We use your information strictly to provide event creation, digital invitations, RSVP tracking, AI planning/invitation generation (processed via Google Gemini API), push updates (OneSignal/FCM), OTP/notification delivery (Resend/Twilio), image hosting (Cloudinary), and optional Pro subscriptions (Google Play Billing &amp; RevenueCat). We never sell personal data or run third-party ad networks. Public invitation pages mask attendee names and never expose guest phone numbers or email addresses.
                    </p>

                    <h2 style={{ fontSize: '1.15rem', marginTop: '1.25rem' }}>3. Security, Retention &amp; Account Deletion</h2>
                    <p>
                        All traffic is encrypted in transit via HTTPS/TLS. You can permanently delete your account and all associated events, guest lists, and personal data at any time inside the app under <strong>Profile &rarr; Delete Account</strong>, via <a href="https://events.hosteze.app/delete-account.html" target="_blank" rel="noopener noreferrer" style={{ color: '#a855f7' }}>https://events.hosteze.app/delete-account.html</a>, or by emailing <a href="mailto:reach.hosteze@gmail.com" style={{ color: '#a855f7' }}>reach.hosteze@gmail.com</a>.
                    </p>

                    <h2 style={{ fontSize: '1.15rem', marginTop: '1.25rem' }}>4. Contact</h2>
                    <p style={{ marginBottom: 0 }}>
                        Vyogo Technologies • Email: <a href="mailto:reach.hosteze@gmail.com" style={{ color: '#a855f7' }}>reach.hosteze@gmail.com</a> • Full static policy: <a href="https://events.hosteze.app/privacy-policy.html" target="_blank" rel="noopener noreferrer" style={{ color: '#a855f7' }}>https://events.hosteze.app/privacy-policy.html</a>
                    </p>
                </div>
            </div>
        </div>
    );
};

export default PrivacyPolicy;
