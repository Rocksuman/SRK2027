const mongoose = require('mongoose');

const planSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true },
  durationDays: { type: Number, required: true, min: 1 },
  price: { type: Number, required: true, min: 1 },
  originalPrice: { type: Number, default: 0 },
  discountBadge: { type: String, default: '' }
}, { _id: true });

const pageSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  subtitle: { type: String, default: 'Membership', trim: true },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  description: { type: String, default: 'Join our premium community for exclusive original content, updates and member discussions.' },
  logoUrl: { type: String, default: '' },
  bannerUrl: { type: String, default: '' },
  bannerColor: { type: String, default: 'linear-gradient(135deg, #1e1b4b 0%, #3730a3 100%)' },
  buttonColor: { type: String, default: '#635bff' },
  redirectUrl: { type: String, default: '' },
  telegramChannelId: { type: String, default: '' }, // e.g. -1001234567890
  autoAcceptTelegram: { type: Boolean, default: true },
  isActive: { type: Boolean, default: true },
  plans: { type: [planSchema], default: [] },
  views: { type: Number, default: 0 }
}, { timestamps: true });

module.exports = mongoose.model('Page', pageSchema);
