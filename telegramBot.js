const TelegramBot = require('node-telegram-bot-api');
const cron = require('node-cron');
const Order = require('./models/Order');
const Page = require('./models/Page');

let botInstance = null;

function initTelegramBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.log('ℹ️ TELEGRAM_BOT_TOKEN not set. Telegram auto-accept/remove is disabled.');
    return null;
  }

  botInstance = new TelegramBot(token, { polling: true });
  console.log('🤖 Telegram Bot started (Polling mode).');

  // /start command shows user their Telegram ID for linking
  botInstance.onText(/\/start/, (msg) => {
    const userId = msg.from.id;
    const baseUrl = process.env.PUBLIC_BASE_URL || 'https://your-app.onrender.com';
    botInstance.sendMessage(
      msg.chat.id,
      `👋 Welcome!\n\nYour Telegram User ID is: \`${userId}\`\n\nPayment karte waqt ye ID enter karein taaki join request automatically accept ho sake.\n\nMembership Page: ${baseUrl}`,
      { parse_mode: 'Markdown' }
    );
  });

  // Auto-Accept Join Requests
  botInstance.on('chat_join_request', async (req) => {
    try {
      const chatId = String(req.chat.id);
      const userId = String(req.from.id);

      const activeOrder = await Order.findOne({
        telegramUserId: userId,
        telegramChannelId: chatId,
        status: 'paid',
        expiresAt: { $gt: new Date() }
      });

      if (activeOrder) {
        await botInstance.approveChatJoinRequest(chatId, req.from.id);
        console.log(`✅ Approved join request: user=${userId} channel=${chatId}`);
        botInstance.sendMessage(
          req.from.id,
          `🎉 Aapki join request *${activeOrder.pageTitle}* ke liye approve ho gayi hai!\nPlan validity: ${activeOrder.expiresAt.toLocaleDateString('en-IN')}`,
          { parse_mode: 'Markdown' }
        ).catch(() => {});
      } else {
        const page = await Page.findOne({ telegramChannelId: chatId, isActive: true });
        const link = page ? `${process.env.PUBLIC_BASE_URL || ''}/p/${page.slug}` : '';
        botInstance.sendMessage(
          req.from.id,
          `⚠️ Aapki active membership nahi mili.\nKripya pehle subscription lein${link ? ': ' + link : '.'}`
        ).catch(() => {});
      }
    } catch (err) {
      console.error('chat_join_request error:', err.message);
    }
  });

  // Cron job: Every hour check for expiring reminders & expired members
  cron.schedule('0 * * * *', async () => {
    await runExpiryTasks();
  });

  return botInstance;
}

async function runExpiryTasks() {
  if (!botInstance) return;
  const now = new Date();
  const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  // 1. Send 24-hour renewal reminder
  const expiringSoon = await Order.find({
    status: 'paid',
    reminderSent: false,
    telegramUserId: { $ne: '' },
    expiresAt: { $gt: now, $lte: in24h }
  });

  for (const order of expiringSoon) {
    try {
      const link = `${process.env.PUBLIC_BASE_URL || ''}/p/${order.pageSlug}`;
      await botInstance.sendMessage(
        order.telegramUserId,
        `⏰ Reminder: Aapki *${order.pageTitle}* membership 24 ghante mein expire hone wali hai.\nContinue rakhne ke liye renew karein: ${link}`,
        { parse_mode: 'Markdown' }
      );
      order.reminderSent = true;
      await order.save();
    } catch (err) {
      console.error('Reminder error:', err.message);
    }
  }

  // 2. Auto-remove expired members (ban + immediate unban so they can rejoin on renewal)
  const expiredOrders = await Order.find({
    status: 'paid',
    removedFromChannel: false,
    telegramUserId: { $ne: '' },
    telegramChannelId: { $ne: '' },
    expiresAt: { $lte: now }
  });

  for (const order of expiredOrders) {
    try {
      await botInstance.banChatMember(order.telegramChannelId, Number(order.telegramUserId));
      await botInstance.unbanChatMember(order.telegramChannelId, Number(order.telegramUserId));
      order.status = 'expired';
      order.removedFromChannel = true;
      await order.save();
      console.log(`🚪 Removed expired user=${order.telegramUserId} from ${order.telegramChannelId}`);

      const link = `${process.env.PUBLIC_BASE_URL || ''}/p/${order.pageSlug}`;
      await botInstance.sendMessage(
        order.telegramUserId,
        `Aapki *${order.pageTitle}* membership expire ho gayi hai, isliye aapko channel se remove kar diya gaya hai.\nWapas join karne ke liye renew karein: ${link}`,
        { parse_mode: 'Markdown' }
      ).catch(() => {});
    } catch (err) {
      console.error('Auto-remove error:', err.message);
    }
  }
}

module.exports = { initTelegramBot, runExpiryTasks };
