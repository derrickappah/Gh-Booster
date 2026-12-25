const express = require('express');
const fs = require('fs');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const compression = require('compression');
const path = require('path');

const { globalLimiter } = require('./middleware/rateLimiter');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');

// Import Routes
const authRoutes = require('./routes/authRoutes');
const serviceRoutes = require('./routes/serviceRoutes');
const orderRoutes = require('./routes/orderRoutes');
const depositRoutes = require('./routes/depositRoutes');
const ticketRoutes = require('./routes/ticketRoutes');
const adminRoutes = require('./routes/adminRoutes');
const apiV2Routes = require('./routes/apiV2Routes');
const newsRoutes = require('./routes/newsRoutes');
const referralRoutes = require('./routes/referralRoutes');
const childPanelRoutes = require('./routes/childPanelRoutes');
const transactionRoutes = require('./routes/transactionRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const rssRoutes = require('./routes/rssRoutes');
const cronRoutes = require('./routes/cronRoutes');

const app = express();
// Trust proxy configuration for Vercel/reverse proxies. Override with TRUST_PROXY env var if needed.
// Trust only the first proxy hop in production; never accept arbitrary proxy headers.
app.set('trust proxy', process.env.NODE_ENV === 'production' ? 1 : false);

// Security Hardening & Compression
app.use(helmet({
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://unpkg.com", "https://cdnjs.cloudflare.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com"],
      imgSrc: ["'self'", "data:", "https:", "blob:"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "https://cdn.jsdelivr.net", "https://cdnjs.cloudflare.com"],
      connectSrc: ["'self'", "https://jdvzcmexrkkiutbwbxos.supabase.co", "https://api.moolre.com", "https://sandbox.moolre.com"],
      frameSrc: ["'self'", "https://checkout.moolre.com", "https://sandbox.moolre.com"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: []
    }
  }
}));

const allowedOrigins = [
  process.env.APP_URL,
  'https://ghbooster.com',
  'https://www.ghbooster.com',
  'https://ghbooster.vercel.app',
  ...(process.env.NODE_ENV !== 'production' ? [
    'http://localhost:5000',
    'http://localhost:3000',
    'http://127.0.0.1:5000'
  ] : [])
];
app.use(cors({
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true
}));
app.use(compression());
app.use(cookieParser());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({
  limit: '200kb',
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '200kb' }));

// Apply Rate Limiting to /api
app.use('/api', globalLimiter);

// Prevent caching of sensitive API responses
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
});

// Function to register API endpoints under a prefix
const registerAppRoutes = (prefix) => {
  app.use(`${prefix}/auth`, authRoutes);
  app.use(`${prefix}/services`, serviceRoutes);
  app.use(`${prefix}/orders`, orderRoutes);
  app.use(`${prefix}/deposits`, depositRoutes);
  app.use(`${prefix}/tickets`, ticketRoutes);
  app.use(`${prefix}/admin`, adminRoutes);
  app.use(`${prefix}/v2`, apiV2Routes);
  app.use(`${prefix}/news`, newsRoutes);
  app.use(`${prefix}/referrals`, referralRoutes);
  app.use(`${prefix}/child-panels`, childPanelRoutes);
  app.use(`${prefix}/transactions`, transactionRoutes);
  app.use(`${prefix}/payments`, paymentRoutes);
  app.use(`${prefix}/cron`, cronRoutes);
  app.use(`${prefix}/settings`, settingsRoutes);
};

// 1. Mount API Routes for /api and /api/v1 prefixes FIRST so API requests return JSON immediately
registerAppRoutes('/api');
registerAppRoutes('/api/v1');

// Health Check Endpoints
app.get(['/api/health', '/health'], (req, res) => {
  const missingVars = [];
  if (!process.env.SUPABASE_URL) missingVars.push('SUPABASE_URL');
  if (!process.env.SUPABASE_ANON_KEY) missingVars.push('SUPABASE_ANON_KEY');
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) missingVars.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!process.env.JWT_SECRET) missingVars.push('JWT_SECRET');

  const isHealthy = missingVars.length === 0;
  res.status(isHealthy ? 200 : 503).json({
    success: isHealthy,
    status: isHealthy ? 'operational' : 'degraded',
    message: isHealthy ? 'GhBooster backend operational' : 'Service temporarily unavailable',
    timestamp: new Date().toISOString()
  });
});


// 2. 301 Permanent Redirect middleware for legacy .html URLs
app.use((req, res, next) => {
  if (req.path.endsWith('.html') && req.method === 'GET') {
    if (req.path === '/index.html') {
      const query = req.url.slice(req.path.length);
      return res.redirect(301, '/' + query);
    }
    if (req.path === '/api.html') {
      const query = req.url.slice(req.path.length);
      return res.redirect(301, '/api-docs' + query);
    }
    const cleanPath = req.path.slice(0, -5);
    const query = req.url.slice(req.path.length);
    return res.redirect(301, cleanPath + query);
  }
  next();
});

// 3. Clean Extensionless Page Routes Mapping (Serves HTML when requested by browser)
const pageRoutesMap = {
  '/': 'index.html',
  '/dashboard': 'dashboard.html',
  '/login': 'login.html',
  '/register': 'register.html',
  '/orders': 'orders.html',
  '/add-funds': 'add-funds.html',
  '/wallet': 'add-funds.html',
  '/account': 'account.html',
  '/profile': 'account.html',
  '/services': 'services.html',
  '/bulk-order': 'bulk-order.html',
  '/transactions': 'transactions.html',
  '/tickets': 'tickets.html',
  '/referrals': 'referrals.html',
  '/child-panel': 'child-panel.html',
  '/api-docs': 'api-docs.html',
  '/api': 'api.html',
  '/faq': 'faq.html',
  '/terms': 'terms.html',
  '/reviews': 'reviews.html',
  '/blog': 'blog.html',
  '/order-detail': 'order-detail.html',
  '/admin-dashboard': 'admin-dashboard.html',
  '/admin-users': 'admin-users.html',
  '/admin-orders': 'admin-orders.html',
  '/admin-services': 'admin-services.html',
  '/admin-providers': 'admin-providers.html',
  '/admin-deposits': 'admin-deposits.html',
  '/admin-transactions': 'admin-transactions.html',
  '/admin-payments': 'admin-payments.html',
  '/admin-tickets': 'admin-tickets.html',
  '/admin-referrals': 'admin-referrals.html',
  '/admin-child-panels': 'admin-child-panels.html',
  '/admin-bonuses': 'admin-bonuses.html',
  '/admin-promotions': 'admin-promotions.html',
  '/admin-news': 'admin-news.html',
  '/admin-logs': 'admin-logs.html',
  '/admin-settings': 'admin-settings.html',
  '/blog-instagram-followers': 'blog-instagram-followers.html',
  '/blog-telegram-members': 'blog-telegram-members.html',
  '/blog-tiktok-views': 'blog-tiktok-views.html',
  '/blog-youtube-subscribers': 'blog-youtube-subscribers.html',
  '/review-aba-ecommerce-case-study': 'review-aba-ecommerce-case-study.html',
  '/review-ghbooster-smm': 'review-ghbooster-smm.html'
};

// Redirect authenticated users away from public entry and authentication pages.
// Invalid or expired tokens are ignored so users can still reach the login page.
const { authenticateToken } = require('./middleware/authMiddleware');
const redirectAuthenticatedUsers = async (req, res, next) => {
  let authenticated = false;
  const dummyRes = {
    status: () => dummyRes,
    json: () => { authenticated = false; }
  };

  await authenticateToken(req, dummyRes, () => {
    authenticated = Boolean(req.user);
  });

  if (authenticated) {
    return res.redirect('/dashboard');
  }

  next();
};

// Server-side protection for admin pages — redirect unauthenticated users & non-admins
const adminPageMiddleware = async (req, res, next) => {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.substring(7)
    : (req.cookies?.token || req.cookies?.jwt || req.cookies?.sb_access_token || null);

  if (!token) {
    return res.redirect('/login');
  }

  let authFailed = false;
  const dummyRes = {
    status: () => dummyRes,
    json: () => { authFailed = true; }
  };

  await authenticateToken(req, dummyRes, () => {});

  if (authFailed || !req.user) {
    return res.redirect('/login');
  }

  if (!req.user.is_admin) {
    return res.redirect('/dashboard');
  }

  next();
};

Object.entries(pageRoutesMap).forEach(([routePath, htmlFileName]) => {
  const handlers = [];
  if (['/', '/login', '/register'].includes(routePath)) {
    handlers.push(redirectAuthenticatedUsers);
  }
  if (routePath.startsWith('/admin-')) {
    handlers.push(adminPageMiddleware);
  }
  handlers.push((req, res) => {
    if (routePath.startsWith('/dashboard') || routePath.startsWith('/admin-')) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    return res.sendFile(path.join(__dirname, '..', htmlFileName));
  });
  app.get(routePath, ...handlers);
});

// Middleware for defense-in-depth SEO protection on private dashboard routes
app.use(['/dashboard', '/dashboard/*'], (req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});

// Fallback to order-detail.html for order detail views
app.get(['/dashboard/orders/:id', '/order-detail'], (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.sendFile(path.join(__dirname, '..', 'order-detail.html'));
});

// Block access to sensitive files/directories
app.use((req, res, next) => {
  const blockedPaths = ['/server/', '/node_modules/', '/.env', '/.git', '/package.json', '/package-lock.json', '/gulpfile.js', '/build.js', '/tailwind.config.js', '/scripts/'];
  const lowerPath = req.path.toLowerCase();
  if (blockedPaths.some(b => lowerPath.startsWith(b) || lowerPath === b)) {
    return res.status(403).json({ success: false, error: 'Access denied' });
  }
  next();
});

// 4. Serve static assets (js, css, images, etc.)
const staticOptions = {
  maxAge: 0,
  etag: true,
  dotfiles: 'deny',
  setHeaders: (res, filepath) => {
    if (filepath.endsWith('.html') || filepath.endsWith('.js') || filepath.match(/\.(png|jpg|jpeg|gif|webp|svg|ico)$/)) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    } else if (filepath.match(/\.(css|woff|woff2|ttf|eot)$/)) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    }
  }
};
app.use('/src', express.static(path.join(__dirname, '..', 'src'), staticOptions));
app.use('/dist', express.static(path.join(__dirname, '..', 'dist'), staticOptions));
app.use('/favicon.ico', express.static(path.join(__dirname, '..', 'favicon.ico')));
app.use('/manifest.json', express.static(path.join(__dirname, '..', 'manifest.json')));
app.use('/service-worker.js', express.static(path.join(__dirname, '..', 'service-worker.js')));

// 5. Root level API routes fallback removed to enforce /api prefix and rate limiting.
// (registerAppRoutes('') removed to fix HIGH-06)

// Serve favicon.ico, robots.txt, sitemap.xml & llms.txt
app.get('/favicon.ico', (req, res) => {
  res.type('image/x-icon');
  res.sendFile(path.join(__dirname, '..', 'favicon.ico'));
});

app.get('/robots.txt', (req, res) => {
  res.type('text/plain');
  res.sendFile(path.join(__dirname, '..', 'robots.txt'));
});

app.get('/sitemap.xml', (req, res) => {
  res.type('application/xml');
  res.sendFile(path.join(__dirname, '..', 'sitemap.xml'));
});

app.get(['/llms.txt', '/.well-known/llms.txt'], (req, res) => {
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.sendFile(path.join(__dirname, '..', 'llms.txt'));
});

// RSS Feed Endpoints (Pinterest compatible)
app.use(['/rss.xml', '/rss', '/feed.xml', '/feed', '/api/rss'], rssRoutes);

// Handling 404 & Errors
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
