import express from 'express';
import { query } from '../db/connection.js';
import { authMiddleware } from '../server/auth.js';
import { sendNotificationToUsers } from '../services/notificationService.js';

const router = express.Router();

/**
 * Verify that userId is either the event organizer or an invited guest on eventId.
 */
async function hasEventWallAccess(eventId, userId) {
    const accessResult = await query(
        `SELECT e.id
         FROM events e
         LEFT JOIN users u ON u.id = $2
         WHERE e.id = $1
           AND (
             e.user_id = $2
             OR EXISTS (
               SELECT 1 FROM guests g
               WHERE g.event_id = e.id
                 AND (
                   g.user_id = $2
                   OR (u.email IS NOT NULL AND g.email IS NOT NULL AND LOWER(g.email) = LOWER(u.email))
                   OR (u.phone IS NOT NULL AND g.phone IS NOT NULL AND g.phone = u.phone)
                 )
             )
           )
         LIMIT 1`,
        [eventId, userId]
    );
    return accessResult.rows.length > 0;
}

/**
 * Resolve the caller's participant ID strictly from (eventId, req.user.id).
 */
async function resolveCallerParticipantId(eventId, userId) {
    const res = await query(
        `SELECT ep.id
         FROM event_participants ep
         JOIN guests g ON ep.guest_id = g.id
         WHERE ep.event_id = $1 AND g.user_id = $2
         LIMIT 1`,
        [eventId, userId]
    );
    return res.rows[0]?.id || null;
}

// Get event details
router.get('/:eventId/details', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;
        const allowed = await hasEventWallAccess(eventId, req.user.id);
        if (!allowed) {
            return res.status(403).json({ error: 'Not authorized to view this event wall' });
        }

        const result = await query(
            'SELECT id, title, description, date, location, user_id FROM events WHERE id = $1',
            [eventId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Event not found' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error('Get event details error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Join an event wall (become a participant)
router.post('/:eventId/join', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;
        const { profilePhoto, bio, funFact, relationshipToHost } = req.body;
        const userId = req.user.id;

        // Find guest record for this user at this event
        const guestCheck = await query(
            `SELECT g.* FROM guests g 
             WHERE g.event_id = $1 AND g.user_id = $2`,
            [eventId, userId]
        );

        let guestId = null;

        if (guestCheck.rows.length > 0) {
            guestId = guestCheck.rows[0].id;
        } else {
            // Fetch user details to match against guests
            const userDetails = await query(
                'SELECT email, phone FROM users WHERE id = $1',
                [userId]
            );

            if (userDetails.rows.length > 0) {
                const { email, phone } = userDetails.rows[0];
                const conditions = [];
                const matchParams = [eventId];
                if (email) {
                    matchParams.push(email);
                    conditions.push(`LOWER(email) = LOWER($${matchParams.length})`);
                }
                if (phone) {
                    matchParams.push(phone);
                    conditions.push(`phone = $${matchParams.length}`);
                }

                if (conditions.length > 0) {
                    const guestMatch = await query(
                        `SELECT * FROM guests WHERE event_id = $1 AND (${conditions.join(' OR ')})`,
                        matchParams
                    );

                    if (guestMatch.rows.length > 0) {
                        guestId = guestMatch.rows[0].id;
                        await query(
                            'UPDATE guests SET user_id = $1 WHERE id = $2 AND user_id IS NULL',
                            [userId, guestId]
                        );
                    }
                }
            }

            if (!guestId) {
                // Check if user is the event organizer
                const eventCheck = await query(
                    'SELECT * FROM events WHERE id = $1 AND user_id = $2',
                    [eventId, userId]
                );

                if (eventCheck.rows.length > 0) {
                    const userDetails = await query(
                        'SELECT name, email, phone FROM users WHERE id = $1',
                        [userId]
                    );

                    if (userDetails.rows.length === 0) {
                        return res.status(404).json({ error: 'User not found' });
                    }

                    const user = userDetails.rows[0];
                    const newGuest = await query(
                        `INSERT INTO guests (id, event_id, user_id, name, email, phone) 
                         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5) RETURNING id`,
                        [eventId, userId, user.name, user.email, user.phone]
                    );
                    guestId = newGuest.rows[0].id;
                } else {
                    return res.status(403).json({ error: 'Event not found or access denied' });
                }
            }
        }

        // Check if already joined as participant
        const existingParticipant = await query(
            'SELECT * FROM event_participants WHERE event_id = $1 AND guest_id = $2',
            [eventId, guestId]
        );

        if (existingParticipant.rows.length > 0) {
            return res.json({ participant: existingParticipant.rows[0] });
        }

        // Join the event wall
        const result = await query(
            `INSERT INTO event_participants 
            (event_id, guest_id, profile_photo_url, bio, fun_fact, relationship_to_host)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *`,
            [eventId, guestId, profilePhoto, bio, funFact, relationshipToHost]
        );

        res.json({ participant: result.rows[0] });
    } catch (error) {
        console.error('❌ Error joining event:', error);
        res.status(500).json({ error: 'Failed to join event' });
    }
});

// Get event participants
router.get('/:eventId/participants', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;
        const userId = req.user.id;

        const allowed = await hasEventWallAccess(eventId, userId);
        if (!allowed) {
            return res.status(403).json({ error: 'Not authorized to view participants of this event' });
        }

        const result = await query(
            `SELECT 
                ep.*,
                g.name as guest_name,
                g.email,
                g.phone,
                CASE WHEN g.user_id = $2 THEN true ELSE false END as is_current_user
            FROM event_participants ep
            JOIN guests g ON ep.guest_id = g.id
            WHERE ep.event_id = $1
            ORDER BY ep.joined_at DESC`,
            [eventId, userId]
        );

        res.json({ participants: result.rows });
    } catch (error) {
        console.error('Error fetching participants:', error);
        res.status(500).json({ error: 'Failed to fetch participants' });
    }
});

// Update participant profile (caller must own the participant record in this event)
router.patch('/:eventId/participants/:participantId', authMiddleware, async (req, res) => {
    try {
        const { eventId, participantId } = req.params;
        const { profilePhoto, bio, funFact, relationshipToHost } = req.body;
        const userId = req.user.id;

        const result = await query(
            `UPDATE event_participants ep
             SET profile_photo_url = COALESCE($1, ep.profile_photo_url),
                 bio = COALESCE($2, ep.bio),
                 fun_fact = COALESCE($3, ep.fun_fact),
                 relationship_to_host = COALESCE($4, ep.relationship_to_host)
             FROM guests g
             WHERE ep.id = $5
               AND ep.event_id = $6
               AND ep.guest_id = g.id
               AND g.user_id = $7
             RETURNING ep.*`,
            [profilePhoto, bio, funFact, relationshipToHost, participantId, eventId, userId]
        );

        if (result.rows.length === 0) {
            return res.status(403).json({ error: 'Participant not found or not authorized' });
        }

        res.json({ participant: result.rows[0] });
    } catch (error) {
        console.error('Error updating participant:', error);
        res.status(500).json({ error: 'Failed to update participant' });
    }
});

// Get event wall posts
router.get('/:eventId/posts', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;
        const allowed = await hasEventWallAccess(eventId, req.user.id);
        if (!allowed) {
            return res.status(403).json({ error: 'Not authorized to view posts for this event' });
        }

        const parsedLimit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
        const parsedOffset = Math.max(0, parseInt(req.query.offset, 10) || 0);
        const type = req.query.type || 'all';

        const params = [eventId, req.user.id];

        let sqlQuery = `
            SELECT 
                ep.*,
                part.profile_photo_url,
                g.name as author_name,
                g.user_id as author_user_id,
                u.profile_picture_url as author_profile_picture,
                COUNT(DISTINCT pl.id) as like_count,
                COUNT(DISTINCT pc.id) as comment_count,
                CASE WHEN EXISTS(
                    SELECT 1 FROM post_likes pl2 
                    JOIN event_participants ep2 ON pl2.participant_id = ep2.id
                    JOIN guests g2 ON ep2.guest_id = g2.id
                    WHERE pl2.post_id = ep.id AND g2.user_id = $2
                ) THEN true ELSE false END as user_has_liked
            FROM event_posts ep
            JOIN event_participants part ON ep.participant_id = part.id
            JOIN guests g ON part.guest_id = g.id
            LEFT JOIN users u ON g.user_id = u.id
            LEFT JOIN post_likes pl ON ep.id = pl.post_id
            LEFT JOIN post_comments pc ON ep.id = pc.post_id
            WHERE ep.event_id = $1 AND ep.is_approved = true
        `;

        if (type !== 'all') {
            sqlQuery += ` AND ep.post_type = $${params.length + 1}`;
            params.push(type);
        }

        sqlQuery += `
            GROUP BY ep.id, part.profile_photo_url, g.name, g.user_id, u.profile_picture_url
            ORDER BY ep.is_pinned DESC, ep.created_at DESC
            LIMIT $${params.length + 1} OFFSET $${params.length + 2}
        `;

        params.push(parsedLimit, parsedOffset);

        const result = await query(sqlQuery, params);

        res.json({
            posts: result.rows,
            hasMore: result.rows.length === parsedLimit
        });
    } catch (error) {
        console.error('Error fetching posts:', error);
        res.status(500).json({ error: 'Failed to fetch posts' });
    }
});

// Create new post (resolve participantId strictly from authenticated user)
router.post('/:eventId/posts', authMiddleware, async (req, res) => {
    try {
        const { eventId } = req.params;
        const { type, content, photoUrl } = req.body;

        const callerParticipantId = await resolveCallerParticipantId(eventId, req.user.id);
        if (!callerParticipantId) {
            return res.status(403).json({ error: 'Not a participant of this event' });
        }

        const result = await query(
            `INSERT INTO event_posts 
            (event_id, participant_id, post_type, content, photo_url)
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *`,
            [eventId, callerParticipantId, type, content, photoUrl]
        );

        // Fetch the complete post with author info
        const postWithAuthor = await query(
            `SELECT 
                ep.*,
                part.profile_photo_url,
                g.name as author_name,
                g.user_id as author_user_id
            FROM event_posts ep
            JOIN event_participants part ON ep.participant_id = part.id
            JOIN guests g ON part.guest_id = g.id
            WHERE ep.id = $1`,
            [result.rows[0].id]
        );

        const post = postWithAuthor.rows[0];

        // Send notifications to event organizer and guests
        try {
            const eventResult = await query(
                'SELECT e.title, e.user_id FROM events e WHERE e.id = $1',
                [eventId]
            );

            if (eventResult.rows.length > 0) {
                const event = eventResult.rows[0];
                const authorUserId = post.author_user_id;

                const recipientsResult = await query(
                    `SELECT DISTINCT user_id 
                     FROM (
                         SELECT $1::uuid as user_id
                         UNION
                         SELECT g.user_id
                         FROM guests g 
                         WHERE g.event_id = $2 AND g.user_id IS NOT NULL
                     ) AS all_users
                     WHERE user_id IS NOT NULL AND user_id != $3`,
                    [event.user_id, eventId, authorUserId || '']
                );

                const recipientIds = recipientsResult.rows.map(r => r.user_id);

                if (recipientIds.length > 0) {
                    const contentPreview = content && content.length > 50
                        ? content.substring(0, 50) + '...'
                        : (content || 'Posted a photo');

                    await sendNotificationToUsers(recipientIds, {
                        type: 'event_wall_post',
                        title: `New post in ${event.title}`,
                        body: `${post.author_name}: ${contentPreview}`,
                        data: {
                            eventId: eventId,
                            postId: post.id,
                            eventTitle: event.title
                        }
                    });
                }
            }
        } catch (notifError) {
            console.error('Failed to send event wall notification:', notifError);
        }

        res.json({ post });
    } catch (error) {
        console.error('Error creating post:', error);
        res.status(500).json({ error: 'Failed to create post' });
    }
});

// Delete post
router.delete('/:eventId/posts/:postId', authMiddleware, async (req, res) => {
    try {
        const { eventId, postId } = req.params;
        const userId = req.user.id;

        const authCheck = await query(
            `SELECT ep.* FROM event_posts ep
            JOIN event_participants part ON ep.participant_id = part.id
            JOIN guests g ON part.guest_id = g.id
            JOIN events e ON ep.event_id = e.id
            WHERE ep.id = $1 AND ep.event_id = $2
            AND (e.user_id = $3 OR g.user_id = $3)`,
            [postId, eventId, userId]
        );

        if (authCheck.rows.length === 0) {
            return res.status(403).json({ error: 'Not authorized to delete this post' });
        }

        await query('DELETE FROM event_posts WHERE id = $1 AND event_id = $2', [postId, eventId]);

        res.json({ success: true });
    } catch (error) {
        console.error('Error deleting post:', error);
        res.status(500).json({ error: 'Failed to delete post' });
    }
});

// Like a post (resolve participantId strictly from authenticated user)
router.post('/:eventId/posts/:postId/like', authMiddleware, async (req, res) => {
    try {
        const { eventId, postId } = req.params;

        const callerParticipantId = await resolveCallerParticipantId(eventId, req.user.id);
        if (!callerParticipantId) {
            return res.status(403).json({ error: 'Not a participant of this event' });
        }

        const postCheck = await query(
            'SELECT id FROM event_posts WHERE id = $1 AND event_id = $2',
            [postId, eventId]
        );
        if (postCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Post not found in this event' });
        }

        const existing = await query(
            'SELECT * FROM post_likes WHERE post_id = $1 AND participant_id = $2',
            [postId, callerParticipantId]
        );

        if (existing.rows.length > 0) {
            return res.json({ like: existing.rows[0] });
        }

        const result = await query(
            'INSERT INTO post_likes (post_id, participant_id) VALUES ($1, $2) RETURNING *',
            [postId, callerParticipantId]
        );

        const countResult = await query(
            'SELECT COUNT(*) as like_count FROM post_likes WHERE post_id = $1',
            [postId]
        );

        res.json({
            like: result.rows[0],
            likeCount: parseInt(countResult.rows[0].like_count, 10)
        });
    } catch (error) {
        console.error('Error liking post:', error);
        res.status(500).json({ error: 'Failed to like post' });
    }
});

// Unlike a post
router.delete('/:eventId/posts/:postId/like/:participantId', authMiddleware, async (req, res) => {
    try {
        const { eventId, postId, participantId } = req.params;
        const userId = req.user.id;

        const authCheck = await query(
            `SELECT pl.*, e.user_id as event_owner_id, g.user_id as like_owner_id
             FROM post_likes pl
             JOIN event_posts p ON pl.post_id = p.id
             JOIN event_participants ep ON pl.participant_id = ep.id
             JOIN guests g ON ep.guest_id = g.id
             JOIN events e ON e.id = p.event_id
             WHERE p.event_id = $1 AND pl.post_id = $2 AND pl.participant_id = $3`,
            [eventId, postId, participantId]
        );

        if (authCheck.rows.length === 0) {
            return res.status(404).json({ error: 'Like not found' });
        }

        const like = authCheck.rows[0];
        const isEventOwner = like.event_owner_id === userId;
        const isLikeOwner = like.like_owner_id === userId;

        if (!isEventOwner && !isLikeOwner) {
            return res.status(403).json({ error: 'Not authorized to delete this like' });
        }

        await query(
            'DELETE FROM post_likes WHERE post_id = $1 AND participant_id = $2',
            [postId, participantId]
        );

        const countResult = await query(
            'SELECT COUNT(*) as like_count FROM post_likes WHERE post_id = $1',
            [postId]
        );

        res.json({
            success: true,
            likeCount: parseInt(countResult.rows[0].like_count, 10)
        });
    } catch (error) {
        console.error('Error unliking post:', error);
        res.status(500).json({ error: 'Failed to unlike post' });
    }
});

export default router;
