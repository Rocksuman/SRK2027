const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  pageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Page', required: true },
  pageSlug: { type: String, required: true },
  pageTitle: { type: String, required: true },
  planLabel: { type: String, required: true },
  durationDays: { type: Number, required: true },
  baseAmount: { type: Number, required: true },
  discountAmount: { type: Number, default: 0 },
  finalAmount: { type: Number, required: true },
  couponCode: { type: String, default: '' },
  customerName: { type: String, default: '' },
  customerPhone: { type: String, default: '' },
  customerEmail: { type: String, default: '' },
  telegramUserId: { type: String, default: '' }, // Auto-accept & auto-remove key
  telegramUsername: { type: String, default: '' },
  telegramChannelId: { type: String, default: '' },
  razorpayOrderId: { type: String, required: true },
  razorpayPaymentId: { type: String, default: '' },
  razorpaySignature: { type: String, default: '' },
  status: { type: String, enum: ['created', 'paid', 'failed', 'expired'], default: 'created' },
  paidAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  removedFromChannel: { type: Boolean, default: false },
  reminderSent: { type: Boolean, default: false }
}, { timestamps: true });

module.exports = mongoose.model('Order', orderSchema);
