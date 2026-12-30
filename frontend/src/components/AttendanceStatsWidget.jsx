import React, { useMemo } from 'react';
import { TrendingUp } from 'lucide-react';
import { computeEventHeadcountBreakdown } from '../utils/guestBreakdownUtils';

const AttendanceStatsWidget = ({ guests = [] }) => {
    const stats = useMemo(() => {
        const valid = (guests || []).filter(Boolean);
        const breakdown = computeEventHeadcountBreakdown(valid);
        const checkedIn = valid.filter((g) => g.attended);

        const totalCheckedIn = checkedIn.reduce(
            (sum, g) =>
                sum +
                Math.max(
                    1,
                    parseInt(
                        g.actual_party_size || g.attended_count || g.attendedCount || 1,
                        10
                    ) || 1
                ),
            0
        );

        return {
            totalInvited: valid.length,
            goingRsvps: breakdown.going.rsvpCount,
            goingHeadcount: breakdown.going.totalHeadcount,
            goingAdults: breakdown.going.adults,
            goingKids: breakdown.going.kids,
            goingVeg: breakdown.going.veg,
            goingNonVeg: breakdown.going.nonVeg,
            maybeHeadcount: breakdown.maybe.totalHeadcount,
            maybeAdults: breakdown.maybe.adults,
            maybeKids: breakdown.maybe.kids,
            totalCheckedIn,
        };
    }, [guests]);

    return (
        <div
            style={{
                background: 'var(--bg-card)',
                borderRadius: 'var(--radius-lg)',
                padding: '1.25rem',
                marginBottom: '1.25rem',
                border: '1px solid var(--border)',
            }}
        >
            <h3
                style={{
                    fontSize: '0.96rem',
                    fontWeight: 700,
                    marginBottom: '0.95rem',
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                }}
            >
                <TrendingUp size={18} style={{ color: 'var(--primary)' }} />
                True Headcount &amp; Door Check-In
            </h3>

            <div
                style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: '0.85rem',
                }}
            >
                {/* Total People Going (Adults + Kids / +1s) */}
                <div
                    style={{
                        padding: '0.75rem',
                        borderRadius: 12,
                        background: 'rgba(16, 185, 129, 0.1)',
                        border: '1px solid rgba(16, 185, 129, 0.25)',
                        textAlign: 'center',
                    }}
                >
                    <div
                        style={{
                            fontSize: '1.85rem',
                            fontWeight: 800,
                            color: '#10b981',
                            lineHeight: 1.1,
                        }}
                    >
                        {stats.goingHeadcount}
                    </div>
                    <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: 3 }}>
                        People Going ({stats.goingRsvps} {stats.goingRsvps === 1 ? 'RSVP' : 'RSVPs'})
                    </div>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#6ee7b7', marginTop: 2 }}>
                        🧑 {stats.goingAdults} {stats.goingAdults === 1 ? 'Adult' : 'Adults'} • 🧒 {stats.goingKids} {stats.goingKids === 1 ? 'Kid' : 'Kids'}
                    </div>
                    {(stats.goingVeg > 0 || stats.goingNonVeg > 0) && (
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', marginTop: 1 }}>
                            🌿 {stats.goingVeg} Veg • 🍗 {stats.goingNonVeg} Non-Veg
                        </div>
                    )}
                </div>

                {/* Maybe Headcount */}
                <div
                    style={{
                        padding: '0.75rem',
                        borderRadius: 12,
                        background: 'rgba(245, 158, 11, 0.08)',
                        border: '1px solid rgba(245, 158, 11, 0.22)',
                        textAlign: 'center',
                    }}
                >
                    <div
                        style={{
                            fontSize: '1.85rem',
                            fontWeight: 800,
                            color: '#f59e0b',
                            lineHeight: 1.1,
                        }}
                    >
                        {stats.maybeHeadcount}
                    </div>
                    <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: 3 }}>
                        Maybe (Headcount)
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                        {stats.maybeHeadcount > 0
                            ? `🧑 ${stats.maybeAdults} Adults • 🧒 ${stats.maybeKids} Kids`
                            : 'including +1s'}
                    </div>
                </div>

                {/* Checked In at Door */}
                <div
                    style={{
                        padding: '0.75rem',
                        borderRadius: 12,
                        background: 'rgba(56, 189, 248, 0.09)',
                        border: '1px solid rgba(56, 189, 248, 0.22)',
                        textAlign: 'center',
                    }}
                >
                    <div
                        style={{
                            fontSize: '1.85rem',
                            fontWeight: 800,
                            color: '#38bdf8',
                            lineHeight: 1.1,
                        }}
                    >
                        {stats.totalCheckedIn}
                    </div>
                    <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: 3 }}>
                        Checked In
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                        scanned at door
                    </div>
                </div>

                {/* Total Guest Rows / Links */}
                <div
                    style={{
                        padding: '0.75rem',
                        borderRadius: 12,
                        background: 'rgba(255, 255, 255, 0.04)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        textAlign: 'center',
                    }}
                >
                    <div
                        style={{
                            fontSize: '1.85rem',
                            fontWeight: 800,
                            color: 'var(--text-primary)',
                            lineHeight: 1.1,
                        }}
                    >
                        {stats.totalInvited}
                    </div>
                    <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: 3 }}>
                        Guest Entries
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                        invited / self-RSVP
                    </div>
                </div>
            </div>
        </div>
    );
};

export default AttendanceStatsWidget;
