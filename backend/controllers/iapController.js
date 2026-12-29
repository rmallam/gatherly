import { query } from '../db/connection.js';

const PRO_GRANT_EVENT_TYPES = new Set([
    'INITIAL_PURCHASE',
    'RENEWAL',
    'UNCANCELLATION',
    'PRODUCT_CHANGE',
    'SUBSCRIPTION_EXTENDED'
]);

const CONSUMABLE_PURCHASE_EVENT_TYPES = new Set([
    'INITIAL_PURCHASE',
    'NON_RENEWING_PURCHASE'
]);

const PRO_REVOKE_EVENT_TYPES = new Set([
    'EXPIRATION',
    'REFUND'
]);

const PRO_KEEP_UNTIL_EXPIRY_EVENT_TYPES = new Set([
    'CANCELLATION'
]);

export const handleRevenueCatWebhook = async (req, res) => {
    try {
        const event = req.body.event;

        // Security Check: Verify Auth Token (fail CLOSED).
        const authHeader = req.headers.authorization;
        const expectedToken = process.env.REVENUECAT_WEBHOOK_AUTH_TOKEN;

        if (!expectedToken) {
            console.error('🚨 REVENUECAT_WEBHOOK_AUTH_TOKEN is not configured — refusing to process webhook.');
            return res.status(503).json({ error: 'Webhook not configured' });
        }

        if (authHeader !== expectedToken && authHeader !== `Bearer ${expectedToken}`) {
            console.warn('⚠️ Webhook Unauthorized: Invalid Token');
            return res.status(401).json({ error: 'Unauthorized' });
        }

        if (!event || !event.type || !event.app_user_id) {
            return res.status(400).json({ error: 'Invalid payload' });
        }

        const { type, app_user_id, entitlement_id, entitlement_ids } = event;

        console.log(`🔔 Webhook received: ${type} for user ${app_user_id}`);

        // Handle Consumable SMS Packs (Non-Renewing) ONLY on verified purchase event types
        const productId = event?.product_id;
        if (productId && CONSUMABLE_PURCHASE_EVENT_TYPES.has(type)) {
            let creditsToAdd = 0;
            if (productId.includes('sms_100')) creditsToAdd = 100;
            else if (productId.includes('sms_300')) creditsToAdd = 300;
            else if (productId.includes('sms_500')) creditsToAdd = 500;

            if (creditsToAdd > 0) {
                console.log(`💰 Consumable Purchase: Adding ${creditsToAdd} credits for user ${app_user_id}`);
                const creditResult = await query(
                    'UPDATE users SET sms_credits = sms_credits + $1 WHERE id = $2 RETURNING sms_credits',
                    [creditsToAdd, app_user_id]
                );
                console.log(`✅ New Credit Balance: ${creditResult.rows[0]?.sms_credits}`);
                return res.status(200).json({ message: 'Credits added' });
            }
        }

        // Strict allowlist of entitlement-changing event types
        if (PRO_REVOKE_EVENT_TYPES.has(type)) {
            const result = await query(
                `UPDATE users 
                 SET subscription_tier = 'free', 
                     subscription_status = 'expired', 
                     revenuecat_id = $1,
                     sms_credits = 0
                 WHERE id = $2 
                 RETURNING id, email, subscription_tier, sms_credits`,
                [app_user_id, app_user_id]
            );
            if (result.rowCount === 0) {
                console.warn(`⚠️ Webhook Warning: User ${app_user_id} not found in DB.`);
            }
            return res.status(200).json({ message: 'Subscription expired/revoked' });
        }

        if (PRO_KEEP_UNTIL_EXPIRY_EVENT_TYPES.has(type)) {
            // Cancelled auto-renew: keep active until EXPIRATION arrives, do NOT re-grant SMS credits
            await query(
                `UPDATE users SET revenuecat_id = $1 WHERE id = $2`,
                [app_user_id, app_user_id]
            );
            return res.status(200).json({ message: 'Cancellation recorded' });
        }

        if (!PRO_GRANT_EVENT_TYPES.has(type)) {
            console.log(`ℹ️ Ignoring non-entitlement RevenueCat event type: ${type}`);
            return res.status(200).json({ message: `Ignored event type ${type}` });
        }

        const hasAllowedEntitlement =
            !entitlement_id && (!Array.isArray(entitlement_ids) || entitlement_ids.length === 0)
                ? true
                : entitlement_id === 'pro_access' ||
                  (Array.isArray(entitlement_ids) && entitlement_ids.includes('pro_access'));

        if (!hasAllowedEntitlement) {
            console.warn(`⚠️ Unexpected entitlement ID '${entitlement_id}' on ${type}; refusing Pro upgrade.`);
            return res.status(200).json({ message: 'Unrecognized entitlement ignored' });
        }

        const result = await query(
            `UPDATE users 
             SET subscription_tier = 'pro', 
                 subscription_status = 'active', 
                 revenuecat_id = $1,
                 sms_credits = GREATEST(COALESCE(sms_credits, 0), 250)
             WHERE id = $2 
             RETURNING id, email, subscription_tier, sms_credits`,
            [app_user_id, app_user_id]
        );

        if (result.rowCount === 0) {
            console.warn(`⚠️ Webhook Warning: User ${app_user_id} not found in DB. Update skipped.`);
        } else {
            console.log(`✅ User ${result.rows[0].email} updated to pro (Credits: ${result.rows[0].sms_credits})`);
        }

        res.status(200).json({ message: 'Webhook processed' });
    } catch (error) {
        console.error('Webhook processing error:', error);
        res.status(500).json({ error: 'Server error' });
    }
};
