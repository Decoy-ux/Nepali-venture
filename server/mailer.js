const tls = require('node:tls');
const { getConfig } = require('./env');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildDeepFeedbackEmail(idea, analysis) {
  const subject = `[Nepal Venture] Your 2-4 Day Gemini Deep Concept Analysis & Refinement: ${idea.title}`;
  const roadmap = Array.isArray(analysis.roadmap_90_days) ? analysis.roadmap_90_days : [];
  const partners = Array.isArray(analysis.recommended_partners) ? analysis.recommended_partners : [];

  const bodyText = [
    `Namaste ${idea.founder_name},`,
    '',
    `After our ${idea.feedback_delay_days}-day deep analysis window, Gemini AI and the Nepal Venture Venture Panel have completed a thorough refinement review of "${idea.title}".`,
    '',
    `Current Rank Score: ${idea.score_total}/100 (${idea.ai_verdict})`,
    `Projected Score After Refinement: ${analysis.fundability_score_projected}/100`,
    '',
    '1. REFINED CONCEPT & STRATEGIC WEDGE',
    analysis.refined_concept,
    '',
    '2. NEPAL MARKET SIZE DEEP-DIVE',
    analysis.market_deep_dive,
    '',
    '3. AMPLIFYING BENEFIT TO NEPAL',
    analysis.benefit_amplification,
    '',
    '4. 90-DAY VALIDATION ROADMAP',
    ...roadmap.map((step, i) => `  ${i + 1}. ${step}`),
    '',
    '5. RECOMMENDED NEPAL PARTNERS & ECOSYSTEMS',
    ...partners.map(p => `  - ${p}`),
    '',
    'Come back to the Nepal Venture Ideate & Refine Studio to apply these updates and re-pitch to the Fund Panel!',
    '',
    'Warm regards,',
    'Nepal Venture AI Venture Panel'
  ].join('\n');

  const bodyHtml = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 640px; margin: 0 auto; color: #1e293b; background: #f8fafc; padding: 24px; border-radius: 12px;">
      <div style="background: linear-gradient(135deg, #0f172a, #991b1b); color: #ffffff; padding: 24px; border-radius: 10px;">
        <div style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.85;">Nepal Venture • ${idea.feedback_delay_days}-Day Deep Venture Review</div>
        <h1 style="margin: 8px 0 4px; font-size: 22px;">${escapeHtml(idea.title)}</h1>
        <p style="margin: 0; font-size: 14px; opacity: 0.9;">Current Score: <strong>${idea.score_total}/100</strong> → Projected After Refinement: <strong>${analysis.fundability_score_projected}/100</strong></p>
      </div>
      <div style="background: #ffffff; padding: 22px; border-radius: 10px; margin-top: 16px; border: 1px solid #e2e8f0;">
        <p>Namaste <strong>${escapeHtml(idea.founder_name)}</strong>,</p>
        <p>Following our scheduled ${idea.feedback_delay_days}-day concept evaluation window, Gemini AI has analyzed your venture case, Nepal market sizing, and national impact potential.</p>
        <h3 style="color: #991b1b; margin-top: 18px;">1. Refined Concept & Strategic Wedge</h3>
        <p style="line-height: 1.6;">${escapeHtml(analysis.refined_concept)}</p>
        <h3 style="color: #991b1b; margin-top: 18px;">2. Nepal Market Size Deep-Dive</h3>
        <p style="line-height: 1.6;">${escapeHtml(analysis.market_deep_dive)}</p>
        <h3 style="color: #991b1b; margin-top: 18px;">3. Amplifying Benefit to Nepal</h3>
        <p style="line-height: 1.6;">${escapeHtml(analysis.benefit_amplification)}</p>
        <h3 style="color: #991b1b; margin-top: 18px;">4. 90-Day Validation Roadmap</h3>
        <ul style="line-height: 1.6;">${roadmap.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
        <h3 style="color: #991b1b; margin-top: 18px;">5. Recommended Nepali Partners & Hubs</h3>
        <ul style="line-height: 1.6;">${partners.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>
      </div>
      <p style="font-size: 12px; color: #64748b; text-align: center; margin-top: 16px;">Sent by Nepal Venture AI Venture Panel • Powered by Gemini</p>
    </div>
  `.trim();

  return { subject, bodyText, bodyHtml };
}

function sendViaGmailSmtp({ to, subject, bodyText, bodyHtml, user, pass, fromName }) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(465, 'smtp.gmail.com', { servername: 'smtp.gmail.com' });
    socket.setTimeout(15000);

    let buffer = '';
    const queue = [];

    const waitResponse = () => new Promise((res, rej) => {
      queue.push({ res, rej });
    });

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line) continue;
        // SMTP multi-line reply continues if 4th char is '-'
        if (line.length >= 4 && line[3] === '-') {
          if (queue.length > 0) {
            queue[0].multiline = (queue[0].multiline || '') + line + '\n';
          }
          continue;
        }
        const pending = queue.shift();
        if (pending) {
          const code = Number(line.slice(0, 3));
          const full = (pending.multiline || '') + line;
          if (code >= 400) pending.rej(new Error(`SMTP ${code}: ${full}`));
          else pending.res({ code, message: full });
        }
      }
    });

    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error('SMTP connection timed out'));
    });

    socket.on('error', (err) => {
      while (queue.length) queue.shift().rej(err);
      reject(err);
    });

    const cmd = async (line) => {
      const p = waitResponse();
      socket.write(`${line}\r\n`);
      return p;
    };

    (async () => {
      try {
        await waitResponse(); // greeting 220
        await cmd('EHLO nepal-venture.local');
        await cmd('AUTH LOGIN');
        await cmd(Buffer.from(user).toString('base64'));
        await cmd(Buffer.from(pass).toString('base64'));
        await cmd(`MAIL FROM:<${user}>`);
        await cmd(`RCPT TO:<${to}>`);
        await cmd('DATA');

        const boundary = `----=_NepalVenture_${Date.now()}`;
        const safeText = bodyText.replace(/^\./gm, '..');
        const safeHtml = bodyHtml.replace(/^\./gm, '..');
        const mime = [
          `From: "${fromName.replace(/"/g, '')}" <${user}>`,
          `To: <${to}>`,
          `Subject: ${subject}`,
          'MIME-Version: 1.0',
          `Content-Type: multipart/alternative; boundary="${boundary}"`,
          '',
          `--${boundary}`,
          'Content-Type: text/plain; charset="UTF-8"',
          'Content-Transfer-Encoding: 8bit',
          '',
          safeText,
          '',
          `--${boundary}`,
          'Content-Type: text/html; charset="UTF-8"',
          'Content-Transfer-Encoding: 8bit',
          '',
          safeHtml,
          '',
          `--${boundary}--`,
          '.'
        ].join('\r\n');

        const dataRes = await cmd(mime);
        await cmd('QUIT').catch(() => {});
        socket.end();
        resolve(dataRes.message);
      } catch (err) {
        socket.destroy();
        reject(err);
      }
    })();
  });
}

async function sendDeepFeedbackEmail(db, idea, analysis) {
  const cfg = getConfig();
  const { subject, bodyText, bodyHtml } = buildDeepFeedbackEmail(idea, analysis);
  const nowIso = new Date().toISOString();

  let deliveryMode = 'simulated_outbox';
  let statusMessage = 'Saved to Gmail Outbox (Add GMAIL_USER & GMAIL_APP_PASSWORD in .env for live Gmail SMTP delivery)';

  if (cfg.gmailUser && cfg.gmailAppPassword) {
    try {
      const smtpRes = await sendViaGmailSmtp({
        to: idea.founder_email,
        subject,
        bodyText,
        bodyHtml,
        user: cfg.gmailUser,
        pass: cfg.gmailAppPassword,
        fromName: cfg.gmailFromName
      });
      deliveryMode = 'gmail_smtp';
      statusMessage = `Delivered via Gmail SMTP (${smtpRes})`;
    } catch (err) {
      deliveryMode = 'error';
      statusMessage = `Gmail SMTP failed: ${err.message}`;
    }
  }

  db.prepare(`
    INSERT INTO email_outbox (idea_id, to_email, subject, body_text, body_html, delivery_mode, status_message, sent_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(idea.id, idea.founder_email, subject, bodyText, bodyHtml, deliveryMode, statusMessage, nowIso);

  return { deliveryMode, statusMessage, subject, to: idea.founder_email };
}

module.exports = {
  buildDeepFeedbackEmail,
  sendDeepFeedbackEmail
};
