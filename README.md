# SRKPrimeMax Membership Studio v2 (Advanced)

## What's New in v2:
- **Telegram Bot Auto-Accept**: Automatically approves join requests when a paid, non-expired member requests to join your channel.
- **Telegram Bot Auto-Remove**: Hourly cron job bans & immediately unbans expired members (so they can rejoin after renewal).
- **24-Hour Renewal Reminder**: Bot automatically DMs users 24 hours before expiry with the renewal page link.
- **CSV Order Export**: One-click export of all orders from `/admin/orders/export-csv`.
- **Manual Expiry Check Button**: Test or run expiry cleanup anytime from the Admin Dashboard.
- **All v1 Features Included**: Razorpay checkout & verification, MongoDB Atlas, multi-page custom URLs, photo uploads, price & duration editor, coupons (`WELCOME10`).

## Environment Variables (Render / .env)
- `MONGODB_URI`
- `SESSION_SECRET`
- `ADMIN_USERNAME`
- `ADMIN_PASSWORD`
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `TELEGRAM_BOT_TOKEN` (from @BotFather)
- `PUBLIC_BASE_URL` (e.g. `https://your-app.onrender.com`)

## Telegram Setup
1. Create a bot with `@BotFather` and copy the token.
2. Add the bot as **Admin** in your private Telegram channel with:
   - **Invite Users via Link**
   - **Ban Users**
3. Enter your channel ID (e.g. `-1001234567890`) inside the page settings in `/admin`.
