'use strict';

let activeDeliveries = 0;

function createAlertSender(config, deps = {}) {
  const request = deps.fetch || globalThis.fetch;
  const sleep = deps.sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const logger = deps.logger || console;
  const env = deps.env || process.env;
  const now = deps.now || Date.now;
  const createTransport = deps.createTransport || (options => require('nodemailer').createTransport(options));
  let lastDropWarningAt = -Infinity;

  async function sendWebhook(alert, entry) {
    if (!config.alerts.webhookUrl) return { status: 'disabled', attempts: 0 };
    const body = JSON.stringify({ alert_type: alert.type, message: alert.message,
      source_ip: entry.ip, path: entry.path, timestamp: entry.timestamp });
    for (let attempt = 1; attempt <= 3; attempt++) {
      let retryable = true, failure = 'network error or timeout';
      try {
        const response = await request(config.alerts.webhookUrl, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
          redirect: 'error', signal: AbortSignal.timeout(5000)
        });
        if (response.body) await response.body.cancel().catch(() => {});
        if (response.ok) return { status: 'delivered', attempts: attempt };
        failure = `HTTP ${response.status}`;
        retryable = response.status === 429 || response.status >= 500;
      } catch {
        // Arbitrary error strings can contain secret webhook URLs.
      }
      logger.error(`[HONEYPOT] Webhook alert failed: ${failure} (attempt ${attempt}/3)`);
      if (!retryable || attempt === 3) return { status: 'failed', attempts: attempt };
      await sleep(250 * (2 ** (attempt - 1)));
    }
  }

  async function sendEmail(alert, entry) {
    if (!config.alerts.emailTo || !env.SMTP_HOST) return { status: 'disabled' };
    let transporter;
    try {
      transporter = createTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT) || 587,
        secure: env.SMTP_SECURE === 'true', connectionTimeout: 10000,
        greetingTimeout: 10000, socketTimeout: 10000,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } });
      await transporter.sendMail({
        from: `"DjJesseJay Honeypot" <${env.SMTP_USER}>`, to: config.alerts.emailTo,
        subject: `[HONEYPOT] ${alert.type.toUpperCase()}`,
        text: `Alert Type: ${alert.type}\nMessage: ${alert.message}\nSource IP: ${entry.ip}\nPath: ${entry.path}\nTime: ${entry.timestamp}`
      });
      return { status: 'delivered' };
    } catch {
      logger.error('[HONEYPOT] Email alert failed');
      return { status: 'failed' };
    } finally { if (transporter?.close) transporter.close(); }
  }

  return async (alert, entry) => {
    if (!config.alerts.enableAlerts) return { disabled: true };
    if (activeDeliveries >= 4) {
      const time = now();
      if (time - lastDropWarningAt >= 60000) {
        lastDropWarningAt = time;
        logger.warn('[HONEYPOT] Alert capacity reached; excess alert dropped');
      }
      return { dropped: true };
    }
    activeDeliveries++;
    try {
      logger.warn('[HONEYPOT ALERT]', JSON.stringify({ type: alert.type, ip: entry.ip, path: entry.path }));
      const webhook = await sendWebhook(alert, entry);
      const email = await sendEmail(alert, entry);
      return { webhook, email };
    } finally { activeDeliveries--; }
  };
}

module.exports = { createAlertSender };
