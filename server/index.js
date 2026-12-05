const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const { loadEnv, getConfig } = require('./env');
loadEnv();

const { getDb } = require('./db');
const { evaluateIdeaWithGemini, ideateWithGemini } = require('./gemini');
const { processDueDeepFeedbacks, runDeepFeedbackNow, startScheduler } = require('./scheduler');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload)
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function formatIdeaRow(row, rank) {
  if (!row) return null;
  let strengths = [];
  let risks = [];
  let deepFeedback = null;
  try { strengths = JSON.parse(row.ai_strengths || '[]'); } catch {}
  try { risks = JSON.parse(row.ai_risks || '[]'); } catch {}
  try { deepFeedback = row.deep_feedback_json ? JSON.parse(row.deep_feedback_json) : null; } catch {}

  return {
    ...row,
    rank: rank || null,
    ai_strengths: strengths,
    ai_risks: risks,
    deep_feedback: deepFeedback
  };
}

function computeRankMap(db) {
  const ordered = db.prepare(`
    SELECT id FROM ideas
    ORDER BY score_total DESC, panel_interest_count DESC, id ASC
  `).all();
  const map = new Map();
  ordered.forEach((r, idx) => map.set(r.id, idx + 1));
  return map;
}

function serveStatic(reqPath, res) {
  const normalized = reqPath === '/' ? '/index.html' : reqPath;
  const safePath = path.normalize(normalized).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, safePath);
  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

function createAppServer() {
  const db = getDb();

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;
    const method = req.method.toUpperCase();

    try {
      // Health & Integration Status
      if (pathname === '/api/health' && method === 'GET') {
        const cfg = getConfig();
        const stats = db.prepare(`
          SELECT
            COUNT(*) AS total_ideas,
            COALESCE(SUM(panel_pledged_npr), 0) AS total_pledged_npr,
            SUM(CASE WHEN deep_feedback_status = 'scheduled' THEN 1 ELSE 0 END) AS scheduled_feedbacks,
            SUM(CASE WHEN deep_feedback_status IN ('emailed', 'completed') THEN 1 ELSE 0 END) AS completed_feedbacks
          FROM ideas
        `).get();
        return sendJson(res, 200, {
          ok: true,
          geminiConfigured: Boolean(cfg.geminiApiKey),
          geminiModel: cfg.geminiModel,
          gmailConfigured: Boolean(cfg.gmailUser && cfg.gmailAppPassword),
          gmailUserMasked: cfg.gmailUser ? cfg.gmailUser.replace(/(^.).*(@.*$)/, '$1***$2') : '',
          stats
        });
      }

      // Runtime session config (optional live key entry from UI)
      if (pathname === '/api/config' && method === 'POST') {
        const body = await readJsonBody(req);
        if (typeof body.geminiApiKey === 'string') process.env.GEMINI_API_KEY = body.geminiApiKey.trim();
        if (typeof body.geminiModel === 'string' && body.geminiModel.trim()) process.env.GEMINI_MODEL = body.geminiModel.trim();
        if (typeof body.gmailUser === 'string') process.env.GMAIL_USER = body.gmailUser.trim();
        if (typeof body.gmailAppPassword === 'string') process.env.GMAIL_APP_PASSWORD = body.gmailAppPassword.trim();
        const cfg = getConfig();
        return sendJson(res, 200, {
          ok: true,
          geminiConfigured: Boolean(cfg.geminiApiKey),
          gmailConfigured: Boolean(cfg.gmailUser && cfg.gmailAppPassword)
        });
      }

      // List Ranked Ideas
      if (pathname === '/api/ideas' && method === 'GET') {
        const sector = parsedUrl.searchParams.get('sector') || '';
        const province = parsedUrl.searchParams.get('province') || '';
        const stage = parsedUrl.searchParams.get('stage') || '';
        const q = (parsedUrl.searchParams.get('q') || '').trim().toLowerCase();

        const rankMap = computeRankMap(db);
        const rows = db.prepare(`
          SELECT * FROM ideas
          ORDER BY score_total DESC, panel_interest_count DESC, id ASC
        `).all();

        const filtered = rows
          .filter((r) => {
            if (sector && r.sector !== sector) return false;
            if (province && r.province !== province) return false;
            if (stage && r.stage !== stage) return false;
            if (q) {
              const hay = `${r.title} ${r.tagline} ${r.city} ${r.sector} ${r.founder_name} ${r.problem_statement}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          })
          .map((r) => formatIdeaRow(r, rankMap.get(r.id)));

        return sendJson(res, 200, { ideas: filtered });
      }

      // Submit Structured Idea -> Gemini Rank & Score -> Schedule 2-4 Day Deep Analysis
      if (pathname === '/api/ideas' && method === 'POST') {
        const body = await readJsonBody(req);
        const required = [
          'title', 'tagline', 'founder_name', 'founder_email', 'city', 'province',
          'sector', 'stage', 'problem_statement', 'solution_summary',
          'target_market_size', 'business_model', 'nepal_benefit'
        ];
        const missing = required.filter(k => !String(body[k] || '').trim());
        if (missing.length > 0) {
          return sendJson(res, 400, { error: `Please complete all structured fields: ${missing.join(', ')}` });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(body.founder_email).trim())) {
          return sendJson(res, 400, { error: 'Please provide a valid Gmail / email address for your 2-4 day deep feedback report.' });
        }

        const delayDaysRaw = Number(body.feedback_delay_days || 3);
        const feedbackDelayDays = [2, 3, 4].includes(delayDaysRaw) ? delayDaysRaw : 3;
        const now = new Date();
        const dueAt = new Date(now.getTime() + feedbackDelayDays * 24 * 60 * 60 * 1000).toISOString();

        const ideaDraft = {
          title: String(body.title).trim(),
          tagline: String(body.tagline).trim(),
          founder_name: String(body.founder_name).trim(),
          founder_email: String(body.founder_email).trim(),
          city: String(body.city).trim(),
          province: String(body.province).trim(),
          sector: String(body.sector).trim(),
          stage: String(body.stage).trim(),
          team_size: Math.max(1, Number(body.team_size || 1)),
          funding_needed_npr: Math.max(0, Number(body.funding_needed_npr || 0)),
          problem_statement: String(body.problem_statement).trim(),
          solution_summary: String(body.solution_summary).trim(),
          target_market_size: String(body.target_market_size).trim(),
          business_model: String(body.business_model).trim(),
          nepal_benefit: String(body.nepal_benefit).trim(),
          traction_notes: String(body.traction_notes || '').trim()
        };

        const aiEval = await evaluateIdeaWithGemini(ideaDraft);

        const info = db.prepare(`
          INSERT INTO ideas (
            title, tagline, founder_name, founder_email, city, province, sector, stage, team_size,
            funding_needed_npr, problem_statement, solution_summary, target_market_size, business_model,
            nepal_benefit, traction_notes, score_total, score_market, score_nepal_benefit, score_case_fit,
            score_business_model, score_readiness, ai_verdict, ai_summary, ai_market_analysis,
            ai_benefit_analysis, ai_strengths, ai_risks, ai_source, panel_interest_count,
            panel_pledged_npr, feedback_delay_days, deep_feedback_due_at, deep_feedback_status,
            deep_feedback_json, deep_feedback_completed_at, created_at
          ) VALUES (
            @title, @tagline, @founder_name, @founder_email, @city, @province, @sector, @stage, @team_size,
            @funding_needed_npr, @problem_statement, @solution_summary, @target_market_size, @business_model,
            @nepal_benefit, @traction_notes, @score_total, @score_market, @score_nepal_benefit, @score_case_fit,
            @score_business_model, @score_readiness, @ai_verdict, @ai_summary, @ai_market_analysis,
            @ai_benefit_analysis, @ai_strengths, @ai_risks, @ai_source, 0,
            0, @feedback_delay_days, @deep_feedback_due_at, 'scheduled',
            '', '', @created_at
          )
        `).run({
          ...ideaDraft,
          ...aiEval,
          ai_strengths: JSON.stringify(aiEval.ai_strengths),
          ai_risks: JSON.stringify(aiEval.ai_risks),
          feedback_delay_days: feedbackDelayDays,
          deep_feedback_due_at: dueAt,
          created_at: now.toISOString()
        });

        const rankMap = computeRankMap(db);
        const created = db.prepare('SELECT * FROM ideas WHERE id = ?').get(info.lastInsertRowid);
        return sendJson(res, 201, {
          idea: formatIdeaRow(created, rankMap.get(created.id))
        });
      }

      // Single Idea Detail + Pledges + Comments + Outbox
      const ideaDetailMatch = pathname.match(/^\/api\/ideas\/(\d+)$/);
      if (ideaDetailMatch && method === 'GET') {
        const id = Number(ideaDetailMatch[1]);
        const row = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id);
        if (!row) return sendJson(res, 404, { error: 'Idea not found' });
        const rankMap = computeRankMap(db);
        const pledges = db.prepare('SELECT * FROM pledges WHERE idea_id = ? ORDER BY id DESC').all(id);
        const comments = db.prepare('SELECT * FROM comments WHERE idea_id = ? ORDER BY id DESC').all(id);
        const emails = db.prepare('SELECT * FROM email_outbox WHERE idea_id = ? ORDER BY id DESC').all(id);
        return sendJson(res, 200, {
          idea: formatIdeaRow(row, rankMap.get(id)),
          pledges,
          comments,
          emails
        });
      }

      // Refine / Update Idea & Re-rank with Gemini
      if (ideaDetailMatch && method === 'PATCH') {
        const id = Number(ideaDetailMatch[1]);
        const existing = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Idea not found' });
        const body = await readJsonBody(req);

        const updated = {
          ...existing,
          title: body.title ? String(body.title).trim() : existing.title,
          tagline: body.tagline ? String(body.tagline).trim() : existing.tagline,
          problem_statement: body.problem_statement ? String(body.problem_statement).trim() : existing.problem_statement,
          solution_summary: body.solution_summary ? String(body.solution_summary).trim() : existing.solution_summary,
          target_market_size: body.target_market_size ? String(body.target_market_size).trim() : existing.target_market_size,
          business_model: body.business_model ? String(body.business_model).trim() : existing.business_model,
          nepal_benefit: body.nepal_benefit ? String(body.nepal_benefit).trim() : existing.nepal_benefit,
          traction_notes: typeof body.traction_notes === 'string' ? body.traction_notes.trim() : existing.traction_notes
        };

        const aiEval = await evaluateIdeaWithGemini(updated);

        db.prepare(`
          UPDATE ideas
          SET title = @title, tagline = @tagline, problem_statement = @problem_statement,
              solution_summary = @solution_summary, target_market_size = @target_market_size,
              business_model = @business_model, nepal_benefit = @nepal_benefit, traction_notes = @traction_notes,
              score_total = @score_total, score_market = @score_market, score_nepal_benefit = @score_nepal_benefit,
              score_case_fit = @score_case_fit, score_business_model = @score_business_model,
              score_readiness = @score_readiness, ai_verdict = @ai_verdict, ai_summary = @ai_summary,
              ai_market_analysis = @ai_market_analysis, ai_benefit_analysis = @ai_benefit_analysis,
              ai_strengths = @ai_strengths, ai_risks = @ai_risks, ai_source = @ai_source
          WHERE id = @id
        `).run({
          title: updated.title,
          tagline: updated.tagline,
          problem_statement: updated.problem_statement,
          solution_summary: updated.solution_summary,
          target_market_size: updated.target_market_size,
          business_model: updated.business_model,
          nepal_benefit: updated.nepal_benefit,
          traction_notes: updated.traction_notes,
          score_total: aiEval.score_total,
          score_market: aiEval.score_market,
          score_nepal_benefit: aiEval.score_nepal_benefit,
          score_case_fit: aiEval.score_case_fit,
          score_business_model: aiEval.score_business_model,
          score_readiness: aiEval.score_readiness,
          ai_verdict: aiEval.ai_verdict,
          ai_summary: aiEval.ai_summary,
          ai_market_analysis: aiEval.ai_market_analysis,
          ai_benefit_analysis: aiEval.ai_benefit_analysis,
          ai_strengths: JSON.stringify(aiEval.ai_strengths),
          ai_risks: JSON.stringify(aiEval.ai_risks),
          ai_source: aiEval.ai_source,
          id
        });

        const rankMap = computeRankMap(db);
        const fresh = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id);
        return sendJson(res, 200, { idea: formatIdeaRow(fresh, rankMap.get(id)) });
      }

      // Fund Panel Pledge / Interest
      const pledgeMatch = pathname.match(/^\/api\/ideas\/(\d+)\/pledge$/);
      if (pledgeMatch && method === 'POST') {
        const id = Number(pledgeMatch[1]);
        const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id);
        if (!idea) return sendJson(res, 404, { error: 'Idea not found' });
        const body = await readJsonBody(req);
        const panelistName = String(body.panelist_name || '').trim();
        const panelistOrg = String(body.panelist_org || 'Independent Angel').trim();
        const amountNpr = Math.max(50000, Number(body.amount_npr || 0));
        const note = String(body.note || '').trim();
        if (!panelistName) {
          return sendJson(res, 400, { error: 'Please enter your name for the Fund Panel.' });
        }

        const nowIso = new Date().toISOString();
        db.prepare(`
          INSERT INTO pledges (idea_id, panelist_name, panelist_org, amount_npr, note, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, panelistName, panelistOrg, amountNpr, note, nowIso);

        db.prepare(`
          UPDATE ideas
          SET panel_interest_count = panel_interest_count + 1,
              panel_pledged_npr = panel_pledged_npr + ?
          WHERE id = ?
        `).run(amountNpr, id);

        const rankMap = computeRankMap(db);
        const updated = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id);
        const pledges = db.prepare('SELECT * FROM pledges WHERE idea_id = ? ORDER BY id DESC').all(id);
        return sendJson(res, 201, { idea: formatIdeaRow(updated, rankMap.get(id)), pledges });
      }

      // Panel / Community Comment
      const commentMatch = pathname.match(/^\/api\/ideas\/(\d+)\/comments$/);
      if (commentMatch && method === 'POST') {
        const id = Number(commentMatch[1]);
        const idea = db.prepare('SELECT id FROM ideas WHERE id = ?').get(id);
        if (!idea) return sendJson(res, 404, { error: 'Idea not found' });
        const body = await readJsonBody(req);
        const authorName = String(body.author_name || '').trim();
        const authorRole = String(body.author_role || 'Fund Panelist').trim();
        const text = String(body.body || '').trim();
        if (!authorName || !text) {
          return sendJson(res, 400, { error: 'Name and feedback comment are required.' });
        }

        db.prepare(`
          INSERT INTO comments (idea_id, author_name, author_role, body, created_at)
          VALUES (?, ?, ?, ?, ?)
        `).run(id, authorName, authorRole, text, new Date().toISOString());

        const comments = db.prepare('SELECT * FROM comments WHERE idea_id = ? ORDER BY id DESC').all(id);
        return sendJson(res, 201, { comments });
      }

      // Trigger 2-4 Day Deep Feedback & Gmail Now
      const deepMatch = pathname.match(/^\/api\/ideas\/(\d+)\/deep-feedback$/);
      if (deepMatch && method === 'POST') {
        const id = Number(deepMatch[1]);
        const result = await runDeepFeedbackNow(db, id);
        if (!result) return sendJson(res, 404, { error: 'Idea not found' });
        return sendJson(res, 200, { result });
      }

      if (pathname === '/api/scheduler/run-due' && method === 'POST') {
        const results = await processDueDeepFeedbacks(db);
        return sendJson(res, 200, { processed: results.length, results });
      }

      // Events
      if (pathname === '/api/events' && method === 'GET') {
        const city = parsedUrl.searchParams.get('city') || '';
        const rows = db.prepare('SELECT * FROM events ORDER BY id DESC').all();
        const filtered = city ? rows.filter(e => e.city.toLowerCase() === city.toLowerCase()) : rows;
        return sendJson(res, 200, { events: filtered });
      }

      if (pathname === '/api/events' && method === 'POST') {
        const body = await readJsonBody(req);
        const required = ['title', 'category', 'city', 'venue', 'date_label', 'time_label', 'organizer', 'description'];
        const missing = required.filter(k => !String(body[k] || '').trim());
        if (missing.length > 0) {
          return sendJson(res, 400, { error: `Missing event fields: ${missing.join(', ')}` });
        }
        const info = db.prepare(`
          INSERT INTO events (title, category, city, venue, date_label, time_label, organizer, description, rsvp_count, is_free, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        `).run(
          String(body.title).trim(),
          String(body.category).trim(),
          String(body.city).trim(),
          String(body.venue).trim(),
          String(body.date_label).trim(),
          String(body.time_label).trim(),
          String(body.organizer).trim(),
          String(body.description).trim(),
          body.is_free === false ? 0 : 1,
          new Date().toISOString()
        );
        const created = db.prepare('SELECT * FROM events WHERE id = ?').get(info.lastInsertRowid);
        return sendJson(res, 201, { event: created });
      }

      const rsvpMatch = pathname.match(/^\/api\/events\/(\d+)\/rsvp$/);
      if (rsvpMatch && method === 'POST') {
        const id = Number(rsvpMatch[1]);
        const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
        if (!ev) return sendJson(res, 404, { error: 'Event not found' });
        db.prepare('UPDATE events SET rsvp_count = rsvp_count + 1 WHERE id = ?').run(id);
        const updated = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
        return sendJson(res, 200, { event: updated });
      }

      // Probable Meetup Places
      if (pathname === '/api/places' && method === 'GET') {
        const city = parsedUrl.searchParams.get('city') || '';
        const rows = db.prepare('SELECT * FROM meetup_places ORDER BY id ASC').all()
          .map(p => ({ ...p, vibe_tags: JSON.parse(p.vibe_tags || '[]') }));
        const filtered = city ? rows.filter(p => p.city.toLowerCase() === city.toLowerCase()) : rows;
        return sendJson(res, 200, { places: filtered });
      }

      // Gmail Outbox
      if (pathname === '/api/outbox' && method === 'GET') {
        const emails = db.prepare(`
          SELECT o.*, i.title AS idea_title, i.founder_name
          FROM email_outbox o
          LEFT JOIN ideas i ON i.id = o.idea_id
          ORDER BY o.id DESC
        `).all();
        return sendJson(res, 200, { emails });
      }

      // Ideation & Concept Refinement Studio
      if (pathname === '/api/ideate' && method === 'GET') {
        const ideaIdParam = parsedUrl.searchParams.get('ideaId');
        const ideaId = ideaIdParam ? Number(ideaIdParam) : null;
        const rows = ideaId
          ? db.prepare('SELECT * FROM ideation_messages WHERE idea_id = ? ORDER BY id ASC').all(ideaId)
          : db.prepare('SELECT * FROM ideation_messages WHERE idea_id IS NULL ORDER BY id ASC').all();
        return sendJson(res, 200, { messages: rows });
      }

      if (pathname === '/api/ideate' && method === 'POST') {
        const body = await readJsonBody(req);
        const ideaId = body.ideaId ? Number(body.ideaId) : null;
        const message = String(body.message || '').trim();
        if (!message) return sendJson(res, 400, { error: 'Please enter a message or question to ideate on.' });

        const idea = ideaId ? db.prepare('SELECT * FROM ideas WHERE id = ?').get(ideaId) : null;
        const history = ideaId
          ? db.prepare('SELECT * FROM ideation_messages WHERE idea_id = ? ORDER BY id ASC').all(ideaId)
          : db.prepare('SELECT * FROM ideation_messages WHERE idea_id IS NULL ORDER BY id ASC').all();

        const nowIso = new Date().toISOString();
        db.prepare('INSERT INTO ideation_messages (idea_id, role, content, created_at) VALUES (?, ?, ?, ?)')
          .run(ideaId, 'user', message, nowIso);

        const aiReply = await ideateWithGemini(idea, history, message);
        const replyIso = new Date().toISOString();
        db.prepare('INSERT INTO ideation_messages (idea_id, role, content, created_at) VALUES (?, ?, ?, ?)')
          .run(ideaId, 'assistant', aiReply.reply, replyIso);

        const updatedHistory = ideaId
          ? db.prepare('SELECT * FROM ideation_messages WHERE idea_id = ? ORDER BY id ASC').all(ideaId)
          : db.prepare('SELECT * FROM ideation_messages WHERE idea_id IS NULL ORDER BY id ASC').all();

        return sendJson(res, 200, {
          reply: aiReply.reply,
          source: aiReply.source,
          messages: updatedHistory
        });
      }

      // Static frontend fallback
      if (method === 'GET' && !pathname.startsWith('/api/')) {
        return serveStatic(pathname, res);
      }

      return sendJson(res, 404, { error: 'API route not found' });
    } catch (err) {
      console.error('Server error:', err);
      return sendJson(res, 500, { error: err.message || 'Internal server error' });
    }
  });

  return { server, db };
}

if (require.main === module) {
  const { port } = getConfig();
  const host = process.env.HOST || '0.0.0.0';
  const { server, db } = createAppServer();
  startScheduler(db, 60_000);
  server.listen(port, host, () => {
    console.log(`Nepal Venture running at http://localhost:${port}`);
  });
}

module.exports = { createAppServer };
