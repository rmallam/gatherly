/**
 * Middleware to check if user has Pro subscription
 */
export const requireProTier = (req, res, next) => {
    console.log('🔒 Pro Tier Check:', {
        userId: req.user?.id,
        email: req.user?.email,
        subscription_tier: req.user?.subscription_tier,
        subscription_status: req.user?.subscription_status
    });

    if (!req.user) {
        return res.status(401).json({ error: 'Authentication required' });
    }

    const hasProTier =
        req.user.subscription_tier === 'pro' || req.user.subscription_tier === 'premium';
    const isActive = req.user.subscription_status === 'active';

    if (!hasProTier || !isActive) {
        return res.status(403).json({
            error: 'Pro subscription required',
            feature: 'AI Budget Assistant',
            upgradeUrl: '/pro',
            message: 'An active Pro subscription is required to access AI-powered features'
        });
    }

    next();
};
