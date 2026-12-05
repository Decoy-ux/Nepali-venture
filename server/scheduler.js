const { deepRefineIdeaWithGemini } = require('./gemini');
const { sendDeepFeedbackEmail } = require('./mailer');

let running = false;

async function processIdeaDeepFeedback(db, idea) {
  db.prepare(`UPDATE ideas SET deep_feedback_status = 'processing' WHERE id = ?`).run(idea.id);
  const analysis = await deepRefineIdeaWithGemini(idea);
  const completedAt = new Date().toISOString();

  const mailResult = await sendDeepFeedbackEmail(db, idea, analysis);
  const nextStatus = mailResult.deliveryMode === 'error' ? 'completed' : 'emailed';

  db.prepare(`
    UPDATE ideas
    SET deep_feedback_status = ?,
        deep_feedback_json = ?,
        deep_feedback_completed_at = ?
    WHERE id = ?
  `).run(nextStatus, JSON.stringify(analysis), completedAt, idea.id);

  return {
    ideaId: idea.id,
    title: idea.title,
    status: nextStatus,
    analysis,
    mail: mailResult
  };
}

async function processDueDeepFeedbacks(db) {
  if (running) return [];
  running = true;
  const results = [];
  try {
    const nowIso = new Date().toISOString();
    const dueIdeas = db.prepare(`
      SELECT * FROM ideas
      WHERE deep_feedback_status = 'scheduled' AND deep_feedback_due_at <= ?
      ORDER BY deep_feedback_due_at ASC
    `).all(nowIso);

    for (const idea of dueIdeas) {
      const res = await processIdeaDeepFeedback(db, idea);
      results.push(res);
    }
  } finally {
    running = false;
  }
  return results;
}

async function runDeepFeedbackNow(db, ideaId) {
  const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(ideaId);
  if (!idea) return null;
  return processIdeaDeepFeedback(db, idea);
}

function startScheduler(db, intervalMs = 60_000) {
  // Run once shortly after startup, then periodically
  setTimeout(() => {
    processDueDeepFeedbacks(db).catch(() => {});
  }, 2000);

  const timer = setInterval(() => {
    processDueDeepFeedbacks(db).catch(() => {});
  }, intervalMs);
  timer.unref();
  return timer;
}

module.exports = {
  processDueDeepFeedbacks,
  runDeepFeedbackNow,
  startScheduler
};
