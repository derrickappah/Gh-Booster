const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const OrderService = require('../services/orderService');
const MoolreService = require('../services/moolreService');

/**
 * GET /api/cron/sync
 * Triggered by Vercel Cron Jobs (or external scheduler) with Authorization: Bearer <CRON_SECRET>.
 */
router.get('/sync', async (req, res) => {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return res.status(503).json({ success: false, error: 'CRON_SECRET is not configured' });
  }

  const authHeader = req.headers['authorization'] || '';
  const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';

  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(cronSecret, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }

  try {
    const [updatedOrders, repairedDeposits, expiredDeposits] = await Promise.all([
      OrderService.syncAllNonFinalizedOrders(),
      MoolreService.repairPendingCompletedTransactions(),
      MoolreService.expirePendingDeposits()
    ]);

    res.json({
      success: true,
      updatedOrders,
      repairedDeposits,
      expiredDeposits
    });
  } catch (err) {
    console.error('[Cron Sync Error]', err.message);
    res.status(500).json({ success: false, error: 'Cron sync failed' });
  }
});

module.exports = router;
