const MoolreService = require('../services/moolreService');

class PaymentController {
  /**
   * GET /api/payments/gateways
   * Returns all gateway configurations for the admin panel.
   */
  static async getGatewayConfigs(req, res, next) {
    try {
      const configs = await MoolreService.getGatewayConfigs();
      res.json({ success: true, gateways: configs });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/payments/moolre/configure
   * Admin: Save Moolre API credentials and settings.
   */
  static async configureMoolre(req, res, next) {
    try {
      const { apiUser, apiKey, apiPubkey, accountNumber, environment, enabled, minDeposit, webhookSecret } = req.body;
      const result = await MoolreService.saveCredentials({
        apiUser, apiKey, apiPubkey, accountNumber, environment, enabled, minDeposit, webhookSecret
      });
      res.json({ success: true, ...result });
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/payments/moolre/initiate
   * Authenticated user: Generate a Moolre hosted payment link.
   */
  static async initiatePayment(req, res, next) {
    try {
      const { amount, email, description } = req.body;

      if (!amount) {
        return res.status(400).json({ success: false, error: 'Amount is required.' });
      }

      // Derive the app URL from the incoming request so it works in both
      // development (localhost) and production (Vercel / custom domain)
      // without needing to set APP_URL as an environment variable.
      const appUrl = process.env.APP_URL || 'https://ghbooster.com';
      let parsedAppUrl;
      try {
        parsedAppUrl = new URL(appUrl);
      } catch {
        return res.status(500).json({ success: false, error: 'Payment return URL is not configured correctly.' });
      }
      if (parsedAppUrl.protocol !== 'https:' && process.env.NODE_ENV === 'production') {
        return res.status(500).json({ success: false, error: 'Payment return URL must use HTTPS in production.' });
      }

      const result = await MoolreService.generatePaymentLink({
        userId: req.user.id,
        amount,
        email: email || req.user.email,
        description: description || 'GhBooster wallet top-up',
        appUrl
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  }

  /**
   * GET /api/payments/moolre/verify/:reference
   * Check the status of a Moolre payment by reference.
   */
  static async verifyPayment(req, res, next) {
    try {
      const { reference } = req.params;
      const result = await MoolreService.verifyPayment({ reference, userId: req.user.id });
      res.json(result);
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/payments/moolre/webhook
   * Public webhook endpoint for Moolre payment callbacks.
   * Called by Moolre when payment status changes.
   */
  static async handleWebhook(req, res, next) {
    try {
      const signatureHeader = req.headers['x-moolre-signature'] ||
                              req.headers['x-webhook-signature'] ||
                              req.headers['x-signature'] ||
                              req.headers['signature'] ||
                              req.headers['x-moolre-secret'] || '';
      const result = await MoolreService.handleWebhook(req.body, signatureHeader, req.rawBody);
      res.json({ received: true, ...result });
    } catch (err) {
      console.error('[Moolre Webhook Error]', err.message);
      res.status(500).json({ received: false, error: 'Webhook processing failed' });
    }
  }

  /**
   * POST /api/payments/moolre/complete
   * Authenticated user: Called on return from Moolre hosted page to credit wallet.
   */
  static async completePayment(req, res, next) {
    try {
      const { reference } = req.body;
      if (!reference) return res.status(400).json({ success: false, error: 'Reference is required.' });
      const result = await MoolreService.completePaymentFromRedirect({
        reference,
        userId: req.user.id
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/payments/moolre/approve
   * Admin: Manually approve/credit a pending transaction.
   */
  static async adminApproveTransaction(req, res, next) {
    try {
      const { reference } = req.body;
      if (!reference) {
        return res.status(400).json({ success: false, error: 'Reference is required.' });
      }
      const result = await MoolreService.adminApproveTransaction({
        reference,
        adminId: req.user.id
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  }
}

module.exports = PaymentController;
