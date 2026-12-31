require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Razorpay = require('razorpay');

const Page = require('./models/Page');
const Coupon = require('./models/Coupon');
const Order = require('./models/Order');
const { initTelegramBot, runExpiryTasks } = require('./telegramBot');

const app = express();
const PORT = process.env.PORT || 3000;

const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'srkprimemax-v2-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /jpeg|jpg|png|webp|gif/.test(path.extname(file.originalname).toLowerCase());
    if (ok) return cb(null, true);
    cb(new Error('Only image files are allowed.'));
  }
});

function getRazorpayInstance() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return null;
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
  });
}

function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  return res.redirect('/admin/login');
}

function makeSlug(text) {
  return text.toString().toLowerCase().trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

async function seedDefaultData() {
  const existingPage = await Page.findOne({ slug: 'srkstore' });
  if (!existingPage) {
    await Page.create({
      title: 'SRKStore',
      subtitle: 'Membership',
      slug: 'srkstore',
      description: 'Join our premium community for exclusive original content, updates and member discussions.',
      bannerColor: 'linear-gradient(135deg, #1e1b4b 0%, #3730a3 100%)',
      buttonColor: '#635bff',
      redirectUrl: 'https://t.me/+your_invite_link',
      telegramChannelId: '',
      isActive: true,
      plans: [
        { label: 'For 1 Month', durationDays: 30, price: 45, originalPrice: 0, discountBadge: '' },
        { label: 'For 90 Days', durationDays: 90, price: 59, originalPrice: 135, discountBadge: '-56% OFF' }
      ]
    });
  }
  const existingCoupon = await Coupon.findOne({ code: 'WELCOME10' });
  if (!existingCoupon) {
    await Coupon.create({ code: 'WELCOME10', discountPercent: 10, isActive: true, maxUses: 0 });
  }
}

// ==================== PUBLIC ROUTES ====================
app.get('/health', (req, res) => res.json({ status: 'ok', version: '2.0', time: new Date().toISOString() }));

app.get('/', async (req, res) => {
  const def = await Page.findOne({ slug: 'srkprimemax', isActive: true });
  if (def) return res.redirect(`/p/${def.slug}`);
  const pages = await Page.find({ isActive: true }).sort({ createdAt: -1 });
  res.render('home', { pages });
});

app.get('/p/:slug', async (req, res) => {
  const page = await Page.findOne({ slug: req.params.slug.toLowerCase(), isActive: true });
  if (!page) return res.status(404).render('not-found');
  page.views += 1;
  await page.save();
  res.render('membership', { page, razorpayKeyId: process.env.RAZORPAY_KEY_ID || '' });
});

app.post('/api/coupon/validate', async (req, res) => {
  const code = (req.body.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ valid: false, message: 'Please enter a coupon code.' });
  const coupon = await Coupon.findOne({ code, isActive: true });
  if (!coupon) return res.status(404).json({ valid: false, message: 'Invalid or inactive coupon.' });
  if (coupon.expiresAt && new Date() > coupon.expiresAt) return res.status(400).json({ valid: false, message: 'Coupon expired.' });
  if (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) return res.status(400).json({ valid: false, message: 'Usage limit reached.' });
  res.json({ valid: true, code: coupon.code, discountPercent: coupon.discountPercent, message: `${coupon.code} applied! ${coupon.discountPercent}% OFF` });
});
app.post('/api/payment/create-trial-subscription', async (req, res) => {
  try {
    const { telegramUserId, customerName } = req.body;
    const razorpay = getRazorpayInstance();
    if (!razorpay) return res.status(400).json({ error: 'Razorpay API key missing.' });

    // Aaj se theek 30 din baad ka timestamp (seconds mein)
    const thirtyDaysLater = Math.floor(Date.now() / 1000) + (30 * 24 * 60 * 60);

    const subscription = await razorpay.subscriptions.create({
      plan_id: process.env.RAZORPAY_45_PLAN_ID, // Render Environment Variable se aayega
      total_count: 12,
      start_at: thirtyDaysLater,
      customer_notify: 1,
      addons: [
        {
          item: {
            name: 'First Month Trial Offer',
            amount: 900, // ₹9 = 900 paise
            currency: 'INR'
          }
        }
      ],
      notes: {
        telegramUserId: telegramUserId || '',
        customerName: customerName || '',
        offerType: '9rs_first_month'
      }
    });

    res.json({
      keyId: process.env.RAZORPAY_KEY_ID,
      subscriptionId: subscription.id,
      shortUrl: subscription.short_url
    });
  } catch (err) {
    console.error('Trial Subscription Error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/payment/create-order', async (req, res) => {
  try {
    const { pageId, planId, couponCode, customerName, customerPhone, telegramUserId } = req.body;
    const page = await Page.findById(pageId);
    if (!page) return res.status(404).json({ error: 'Page not found.' });
    const plan = page.plans.id(planId);
    if (!plan) return res.status(404).json({ error: 'Plan not found.' });

    let baseAmount = Number(plan.price);
    let discountAmount = 0;
    let appliedCoupon = '';
    if (couponCode) {
      const coupon = await Coupon.findOne({ code: couponCode.trim().toUpperCase(), isActive: true });
      if (coupon && (!coupon.expiresAt || new Date() <= coupon.expiresAt) && (coupon.maxUses === 0 || coupon.usedCount < coupon.maxUses)) {
        discountAmount = Math.round((baseAmount * coupon.discountPercent) / 100);
        appliedCoupon = coupon.code;
      }
    }
    const finalAmount = Math.max(1, baseAmount - discountAmount);
    const amountPaise = Math.round(finalAmount * 100);

    const razorpay = getRazorpayInstance();
    if (!razorpay) return res.status(400).json({ error: 'Razorpay API keys not configured in .env / Render.' });

         const cleanPhone = (customerPhone || '').replace(/\D/g, '').slice(-10);
 const paymentLink = await razorpay.paymentLink.create({
   amount: amountPaise,
   currency: 'INR',
   description: `Payment ${plan.label}`,
   reference_id: `rcpt_${Date.now()}`,
   customer: cleanPhone.length === 10 ? {
     name: (customerName || 'Customer').trim(),
     contact: `+91${cleanPhone}`,
     email: 'customer@example.com'
   } : undefined,
   notify: { sms: false, email: false },
   reminder_enable: false,
   callback_url: `${process.env.PUBLIC_BASE_URL}/api/payment/link-callback`,
   callback_method: 'get',
   notes: { pageSlug: page.slug, planLabel: plan.label, telegramUserId: telegramUserId || '' }
 });

    await Order.create({
      pageId: page._id,
      pageSlug: page.slug,
      pageTitle: page.title,
      planLabel: plan.label,
      durationDays: plan.durationDays,
      baseAmount,
      discountAmount,
      finalAmount,
      couponCode: appliedCoupon,
      customerName: (customerName || '').trim(),
      customerPhone: (customerPhone || '').trim(),
      telegramUserId: (telegramUserId || '').trim(),
      telegramChannelId: page.telegramChannelId || '',
      razorpayOrderId: paymentLink.id,
      status: 'created'
    });

    res.json({ paymentUrl: paymentLink.short_url, orderId: paymentLink.id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not create payment order.' });
  }
});

app.post('/api/payment/verify', async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || '')
      .update(`${razorpay_order_id}|${razorpay_payment_id}`).digest('hex');

    if (expected !== razorpay_signature) {
      await Order.findOneAndUpdate({ razorpayOrderId: razorpay_order_id }, { status: 'failed' });
      return res.status(400).json({ verified: false, message: 'Invalid signature.' });
    }

    const order = await Order.findOne({ razorpayOrderId: razorpay_order_id });
    if (!order) return res.status(404).json({ verified: false, message: 'Order not found.' });

    const now = new Date();
    order.razorpayPaymentId = razorpay_payment_id;
    order.razorpaySignature = razorpay_signature;
    order.status = 'paid';
    order.paidAt = now;
    order.expiresAt = new Date(now.getTime() + order.durationDays * 24 * 60 * 60 * 1000);
    await order.save();

    if (order.couponCode) {
      await Coupon.findOneAndUpdate({ code: order.couponCode }, { $inc: { usedCount: 1 } });
    }
    const page = await Page.findById(order.pageId);
    res.json({ verified: true, redirectUrl: page?.redirectUrl || '', expiresAt: order.expiresAt });
  } catch (err) {
    res.status(500).json({ verified: false, message: 'Verification error.' });
  }
});

// ==================== ADMIN ROUTES ====================
app.get('/admin/login', (req, res) => res.render('admin-login', { error: '' }));
app.post('/admin/login', (req, res) => {
  if (req.body.username === (process.env.ADMIN_USERNAME || 'admin') && req.body.password === (process.env.ADMIN_PASSWORD || 'admin123')) {
    req.session.isAdmin = true;
    return res.redirect('/admin');
  }
  res.render('admin-login', { error: 'Invalid credentials.' });
});
app.get('/admin/logout', (req, res) => req.session.destroy(() => res.redirect('/admin/login')));

app.get('/admin', requireAdmin, async (req, res) => {
  const pages = await Page.find().sort({ createdAt: -1 });
  const coupons = await Coupon.find().sort({ createdAt: -1 });
  const recentOrders = await Order.find().sort({ createdAt: -1 }).limit(50);
  const paidOrders = await Order.find({ status: { $in: ['paid', 'expired'] } });
  const totalRevenue = paidOrders.reduce((s, o) => s + (o.finalAmount || 0), 0);
  const activeMembers = await Order.countDocuments({ status: 'paid', expiresAt: { $gt: new Date() } });

  res.render('admin-dashboard', {
    pages, coupons, recentOrders, totalRevenue, activeMembers,
    totalPaidOrders: paidOrders.length,
    totalViews: pages.reduce((s, p) => s + (p.views || 0), 0),
    botActive: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    msg: req.query.msg || ''
  });
});

// Export orders as CSV
app.get('/admin/orders/export-csv', requireAdmin, async (req, res) => {
  const orders = await Order.find().sort({ createdAt: -1 });
  const header = 'OrderID,Page,Plan,Amount,Coupon,CustomerName,Phone,TelegramUserID,Status,PaidAt,ExpiresAt\n';
  const rows = orders.map(o => [
    o.razorpayOrderId, `"${o.pageTitle}"`, `"${o.planLabel}"`, o.finalAmount, o.couponCode,
    `"${o.customerName}"`, o.customerPhone, o.telegramUserId, o.status,
    o.paidAt ? o.paidAt.toISOString() : '', o.expiresAt ? o.expiresAt.toISOString() : ''
  ].join(',')).join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="srkprimemax-orders.csv"');
  res.send(header + rows);
});

// Manually trigger Telegram expiry check
app.post('/admin/telegram/run-expiry', requireAdmin, async (req, res) => {
  await runExpiryTasks();
  res.redirect('/admin?msg=Telegram+expiry+check+executed');
});

app.get('/admin/pages/new', requireAdmin, (req, res) => res.render('admin-page-form', { page: null, error: '' }));

app.post('/admin/pages', requireAdmin, upload.fields([{ name: 'logo', maxCount: 1 }, { name: 'banner', maxCount: 1 }]), async (req, res) => {
  try {
    const slug = makeSlug(req.body.slug || req.body.title);
    if (await Page.findOne({ slug })) return res.render('admin-page-form', { page: null, error: `Slug "${slug}" already exists.` });
    await Page.create({
      title: req.body.title.trim(),
      subtitle: (req.body.subtitle || 'Membership').trim(),
      slug,
      description: (req.body.description || '').trim(),
      logoUrl: req.files?.logo ? `/uploads/${req.files.logo[0].filename}` : '',
      bannerUrl: req.files?.banner ? `/uploads/${req.files.banner[0].filename}` : '',
      buttonColor: req.body.buttonColor || '#635bff',
      redirectUrl: (req.body.redirectUrl || '').trim(),
      telegramChannelId: (req.body.telegramChannelId || '').trim(),
      isActive: req.body.isActive === 'on',
      plans: parsePlans(req.body)
    });
    res.redirect('/admin?msg=Page+created');
  } catch (err) {
    res.render('admin-page-form', { page: null, error: 'Error creating page.' });
  }
});

app.get('/admin/pages/:id/edit', requireAdmin, async (req, res) => {
  const page = await Page.findById(req.params.id);
  if (!page) return res.redirect('/admin?msg=Page+not+found');
  res.render('admin-page-form', { page, error: '' });
});

app.post('/admin/pages/:id', requireAdmin, upload.fields([{ name: 'logo', maxCount: 1 }, { name: 'banner', maxCount: 1 }]), async (req, res) => {
  const page = await Page.findById(req.params.id);
  if (!page) return res.redirect('/admin?msg=Not+found');
  const slug = makeSlug(req.body.slug || req.body.title);
  page.title = req.body.title.trim();
  page.subtitle = (req.body.subtitle || 'Membership').trim();
  page.slug = slug;
  page.description = (req.body.description || '').trim();
  page.buttonColor = req.body.buttonColor || page.buttonColor;
  page.redirectUrl = (req.body.redirectUrl || '').trim();
  page.telegramChannelId = (req.body.telegramChannelId || '').trim();
  page.isActive = req.body.isActive === 'on';
  page.plans = parsePlans(req.body);
  if (req.files?.logo) page.logoUrl = `/uploads/${req.files.logo[0].filename}`;
  if (req.files?.banner) page.bannerUrl = `/uploads/${req.files.banner[0].filename}`;
  await page.save();
  res.redirect('/admin?msg=Page+updated');
});

app.post('/admin/pages/:id/delete', requireAdmin, async (req, res) => {
  await Page.findByIdAndDelete(req.params.id);
  res.redirect('/admin?msg=Page+deleted');
});

app.post('/admin/coupons', requireAdmin, async (req, res) => {
  const code = (req.body.code || '').trim().toUpperCase();
  if (code) {
    await Coupon.findOneAndUpdate(
      { code },
      { code, discountPercent: Number(req.body.discountPercent || 10), maxUses: Number(req.body.maxUses || 0), isActive: true },
      { upsert: true }
    );
  }
  res.redirect('/admin?msg=Coupon+saved');
});

app.post('/admin/coupons/:id/delete', requireAdmin, async (req, res) => {
  await Coupon.findByIdAndDelete(req.params.id);
  res.redirect('/admin?msg=Coupon+deleted');
});

function parsePlans(body) {
  const labels = [].concat(body.planLabel || []);
  const prices = [].concat(body.planPrice || []);
  const days = [].concat(body.planDays || []);
  const badges = [].concat(body.planBadge || []);
  const out = [];
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] && Number(prices[i]) > 0 && Number(days[i]) > 0) {
      out.push({ label: labels[i].trim(), price: Number(prices[i]), durationDays: Number(days[i]), discountBadge: (badges[i] || '').trim() });
    }
  }
  return out;
}

if (process.env.MONGODB_URI) {
  mongoose.connect(process.env.MONGODB_URI).then(async () => {
    console.log('✅ Connected to MongoDB');
    await seedDefaultData();
    initTelegramBot();
  }).catch(err => console.error('❌ MongoDB error:', err));
} else {
  console.warn('⚠️ MONGODB_URI missing in .env');
}

app.listen(PORT, () => console.log(`🚀 SRKPrimeMax v2 running on port ${PORT}`));
