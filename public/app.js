const state = {
  ideas: [],
  events: [],
  places: [],
  outbox: [],
  health: null,
  activeTab: 'panel',
  activeIdeaId: null,
  ideateIdeaId: ''
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNpr(amount) {
  const num = Number(amount || 0);
  if (num >= 10000000) return `NPR ${(num / 10000000).toFixed(2)} Cr`;
  if (num >= 100000) return `NPR ${(num / 100000).toFixed(1)} L`;
  return `NPR ${num.toLocaleString('en-NP')}`;
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function timeRemainingLabel(iso) {
  if (!iso) return '';
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return 'Due now';
  const hrs = Math.ceil(diffMs / (1000 * 60 * 60));
  if (hrs >= 24) {
    const days = Math.floor(hrs / 24);
    const remH = hrs % 24;
    return `In ${days}d ${remH}h`;
  }
  return `In ${hrs}h`;
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 3600);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach(panel => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
  if (tabName === 'events') loadEventsAndPlaces();
  if (tabName === 'queue') loadQueueAndOutbox();
  if (tabName === 'ideate') loadIdeateStudio();
}

async function loadHealth() {
  const data = await api('/api/health');
  state.health = data;
  const pill = document.getElementById('statusPill');
  if (data.geminiConfigured && data.gmailConfigured) {
    pill.textContent = 'Live Gemini + Gmail';
    pill.classList.add('live');
  } else if (data.geminiConfigured) {
    pill.textContent = 'Live Gemini • Outbox Preview';
    pill.classList.add('live');
  } else {
    pill.textContent = 'Heuristic Preview Mode';
    pill.classList.remove('live');
  }
  document.getElementById('statIdeas').textContent = data.stats.total_ideas;
  document.getElementById('statPledged').textContent = formatNpr(data.stats.total_pledged_npr);
  document.getElementById('statScheduled').textContent = data.stats.scheduled_feedbacks;
  document.getElementById('statCompleted').textContent = data.stats.completed_feedbacks;
}

async function loadIdeas() {
  const params = new URLSearchParams();
  const q = document.getElementById('filterSearch').value.trim();
  const sector = document.getElementById('filterSector').value;
  const province = document.getElementById('filterProvince').value;
  const stage = document.getElementById('filterStage').value;
  if (q) params.set('q', q);
  if (sector) params.set('sector', sector);
  if (province) params.set('province', province);
  if (stage) params.set('stage', stage);

  const data = await api(`/api/ideas?${params.toString()}`);
  state.ideas = data.ideas || [];
  renderIdeas();
  populateIdeateSelect();
}

function renderIdeas() {
  const grid = document.getElementById('ideasGrid');
  if (!state.ideas.length) {
    grid.innerHTML = `<div class="panel-card" style="grid-column: 1 / -1;">No matching ideas found. Try clearing filters or submit a new Nepalese idea!</div>`;
    return;
  }

  grid.innerHTML = state.ideas.map((idea) => {
    const rankClass = idea.rank <= 3 ? `top-${idea.rank}` : '';
    const deepBadge = idea.deep_feedback_status === 'emailed'
      ? `<span class="tag emailed">2–4d Report Mailed</span>`
      : `<span class="tag">${esc(idea.feedback_delay_days)}d Review: ${timeRemainingLabel(idea.deep_feedback_due_at)}</span>`;

    return `
      <article class="idea-card">
        <div class="idea-top">
          <span class="rank-badge ${rankClass}">Rank #${idea.rank}</span>
          <span class="score-pill">${Number(idea.score_total).toFixed(1)} / 100</span>
        </div>

        <div>
          <h3 class="idea-title">${esc(idea.title)}</h3>
          <p class="idea-tagline">${esc(idea.tagline)}</p>
        </div>

        <div class="meta-row">
          <span class="tag">${esc(idea.sector)}</span>
          <span class="tag">${esc(idea.city)}, ${esc(idea.province)}</span>
          <span class="tag">${esc(idea.stage)}</span>
          <span class="tag verdict">${esc(idea.ai_verdict)}</span>
          <span class="tag gemini">${idea.ai_source === 'gemini' ? 'Gemini Rated' : 'AI Preview'}</span>
          ${deepBadge}
        </div>

        <p class="small muted" style="margin:0;">${esc(idea.ai_summary || idea.problem_statement).slice(0, 155)}...</p>

        <div class="mini-bars">
          <div class="mini-metric"><span>Market Size</span><strong>${idea.score_market}/25</strong></div>
          <div class="mini-metric"><span>Nepal Benefit</span><strong>${idea.score_nepal_benefit}/25</strong></div>
          <div class="mini-metric"><span>Case &amp; Model</span><strong>${(Number(idea.score_case_fit) + Number(idea.score_business_model)).toFixed(1)}/35</strong></div>
        </div>

        <div class="card-footer">
          <div class="small">
            <strong>${idea.panel_interest_count}</strong> Panel Interests • <strong>${formatNpr(idea.panel_pledged_npr)}</strong>
          </div>
          <button class="btn btn-primary btn-sm" data-open-idea="${idea.id}">Inspect &amp; Fund</button>
        </div>
      </article>
    `;
  }).join('');

  grid.querySelectorAll('[data-open-idea]').forEach(btn => {
    btn.addEventListener('click', () => openIdeaModal(Number(btn.dataset.openIdea)));
  });
}

async function openIdeaModal(ideaId) {
  state.activeIdeaId = ideaId;
  const modal = document.getElementById('ideaModal');
  const body = document.getElementById('ideaModalBody');
  modal.classList.remove('hidden');
  body.innerHTML = '<p class="muted">Loading venture case &amp; Fund Panel data...</p>';

  try {
    const data = await api(`/api/ideas/${ideaId}`);
    const { idea, pledges, comments } = data;
    const df = idea.deep_feedback;

    body.innerHTML = `
      <div style="padding-right: 36px;">
        <div class="meta-row" style="margin-bottom:8px;">
          <span class="rank-badge">Rank #${idea.rank}</span>
          <span class="score-pill">${Number(idea.score_total).toFixed(1)} / 100</span>
          <span class="tag verdict">${esc(idea.ai_verdict)}</span>
          <span class="tag">${esc(idea.sector)}</span>
          <span class="tag">${esc(idea.city)}, ${esc(idea.province)}</span>
        </div>
        <h2 style="margin: 6px 0 4px;">${esc(idea.title)}</h2>
        <p class="muted" style="margin:0 0 12px;">${esc(idea.tagline)} — Founded by <strong>${esc(idea.founder_name)}</strong> (${esc(idea.stage)}, Team of ${idea.team_size}, Ask: ${formatNpr(idea.funding_needed_npr)})</p>
      </div>

      <div class="sub-box">
        <strong>Gemini AI Evaluation (${idea.ai_source === 'gemini' ? 'Live Gemini API' : 'Heuristic Preview'})</strong>
        <p class="small" style="margin:6px 0 10px;">${esc(idea.ai_summary)}</p>
        <div class="score-bar-list">
          ${renderScoreBar('Market Size (Nepal/Global)', idea.score_market, 25)}
          ${renderScoreBar('Probable Benefit to Nepal', idea.score_nepal_benefit, 25)}
          ${renderScoreBar('Case & Problem-Solution Fit', idea.score_case_fit, 20)}
          ${renderScoreBar('Business Model', idea.score_business_model, 15)}
          ${renderScoreBar('Execution Readiness', idea.score_readiness, 15)}
        </div>
        <div class="split-box">
          <div>
            <strong class="small">Market Sizing Analysis</strong>
            <p class="small muted" style="margin:4px 0 0;">${esc(idea.ai_market_analysis)}</p>
          </div>
          <div>
            <strong class="small">Benefit to Nepal Analysis</strong>
            <p class="small muted" style="margin:4px 0 0;">${esc(idea.ai_benefit_analysis)}</p>
          </div>
        </div>
        <div class="split-box">
          <div>
            <strong class="small">Key Strengths</strong>
            <ul class="small" style="margin:4px 0 0; padding-left:18px;">
              ${(idea.ai_strengths || []).map(s => `<li>${esc(s)}</li>`).join('')}
            </ul>
          </div>
          <div>
            <strong class="small">Key Risks to Address</strong>
            <ul class="small" style="margin:4px 0 0; padding-left:18px;">
              ${(idea.ai_risks || []).map(r => `<li>${esc(r)}</li>`).join('')}
            </ul>
          </div>
        </div>
      </div>

      <div class="split-box">
        <div class="sub-box">
          <strong>Structured Case Details</strong>
          <p class="small"><strong>Problem:</strong> ${esc(idea.problem_statement)}</p>
          <p class="small"><strong>Solution:</strong> ${esc(idea.solution_summary)}</p>
          <p class="small"><strong>Target Market Size:</strong> ${esc(idea.target_market_size)}</p>
          <p class="small"><strong>Business Model:</strong> ${esc(idea.business_model)}</p>
          <p class="small"><strong>Benefit to Nepal:</strong> ${esc(idea.nepal_benefit)}</p>
          ${idea.traction_notes ? `<p class="small"><strong>Traction:</strong> ${esc(idea.traction_notes)}</p>` : ''}
        </div>

        <div class="sub-box">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <strong>2–4 Day Deep Concept Analysis &amp; Gmail</strong>
            <button id="triggerDeepBtn" class="btn btn-secondary btn-sm">Run &amp; Gmail Now</button>
          </div>
          <p class="small muted" style="margin:6px 0;">
            Status: <strong>${esc(idea.deep_feedback_status)}</strong> • Scheduled: ${formatDateTime(idea.deep_feedback_due_at)} (${timeRemainingLabel(idea.deep_feedback_due_at)})
          </p>
          ${df ? `
            <div class="small" style="border-top:1px solid var(--border); padding-top:8px;">
              <p><strong>Refined Concept:</strong> ${esc(df.refined_concept)}</p>
              <p><strong>Market Deep-Dive:</strong> ${esc(df.market_deep_dive)}</p>
              <p><strong>90-Day Roadmap:</strong></p>
              <ul style="padding-left:18px; margin:4px 0;">${(df.roadmap_90_days || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
              <p><strong>Projected Score After Refinement:</strong> ${esc(df.fundability_score_projected)}/100</p>
            </div>
          ` : `<p class="small muted">Gemini will automatically analyze and refine this concept after the ${idea.feedback_delay_days}-day window and email ${esc(idea.founder_email)}. Click "Run & Gmail Now" to preview immediately.</p>`}
          <div style="margin-top:10px;">
            <button id="openInIdeateBtn" class="btn btn-ghost btn-sm">Refine in Ideation Studio →</button>
          </div>
        </div>
      </div>

      <div class="split-box">
        <div class="sub-box">
          <strong>Fund These Panel — Pledge Interest (${idea.panel_interest_count} backers • ${formatNpr(idea.panel_pledged_npr)})</strong>
          <form id="pledgeForm" class="stack-form">
            <input name="panelist_name" class="input" placeholder="Your Name (Angel / Panelist) *" required />
            <input name="panelist_org" class="input" placeholder="Fund / Syndicate (e.g., Kathmandu Angels)" />
            <input name="amount_npr" type="number" min="50000" step="50000" value="500000" class="input" placeholder="Interest Amount (NPR)" required />
            <input name="note" class="input" placeholder="Short note to founder..." />
            <button type="submit" class="btn btn-primary btn-sm">Pledge Fund Interest</button>
          </form>
          <div style="margin-top:10px; display:flex; flex-direction:column; gap:6px;">
            ${pledges.map(p => `<div class="small"><strong>${esc(p.panelist_name)}</strong> (${esc(p.panelist_org)}) — <strong>${formatNpr(p.amount_npr)}</strong>${p.note ? `: "${esc(p.note)}"` : ''}</div>`).join('') || '<span class="small muted">Be the first panelist to express funding interest.</span>'}
          </div>
        </div>

        <div class="sub-box">
          <strong>Panel &amp; Peer Discussion (${comments.length})</strong>
          <form id="commentForm" class="stack-form">
            <input name="author_name" class="input" placeholder="Your Name *" required />
            <input name="author_role" class="input" placeholder="Role (e.g., Mentor, Domain Expert)" />
            <textarea name="body" rows="2" class="input" placeholder="Share constructive feedback, introductions, or questions..." required></textarea>
            <button type="submit" class="btn btn-secondary btn-sm">Post Feedback</button>
          </form>
          <div style="margin-top:10px; display:flex; flex-direction:column; gap:8px;">
            ${comments.map(c => `<div class="small"><strong>${esc(c.author_name)}</strong> <span class="muted">(${esc(c.author_role)})</span><br/>${esc(c.body)}</div>`).join('') || '<span class="small muted">No comments yet.</span>'}
          </div>
        </div>
      </div>
    `;

    document.getElementById('triggerDeepBtn').addEventListener('click', async () => {
      try {
        showToast('Running Gemini Deep Concept Refinement & sending Gmail...');
        await api(`/api/ideas/${ideaId}/deep-feedback`, { method: 'POST' });
        showToast('Deep feedback completed & logged to Gmail Outbox!');
        await Promise.all([openIdeaModal(ideaId), loadIdeas(), loadHealth()]);
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById('openInIdeateBtn').addEventListener('click', () => {
      document.getElementById('ideaModal').classList.add('hidden');
      state.ideateIdeaId = String(ideaId);
      switchTab('ideate');
    });

    document.getElementById('pledgeForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api(`/api/ideas/${ideaId}/pledge`, {
          method: 'POST',
          body: JSON.stringify(Object.fromEntries(fd.entries()))
        });
        showToast('Fund interest recorded on the panel!');
        await Promise.all([openIdeaModal(ideaId), loadIdeas(), loadHealth()]);
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById('commentForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api(`/api/ideas/${ideaId}/comments`, {
          method: 'POST',
          body: JSON.stringify(Object.fromEntries(fd.entries()))
        });
        showToast('Panel feedback posted!');
        await openIdeaModal(ideaId);
      } catch (err) {
        showToast(err.message);
      }
    });
  } catch (err) {
    body.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
  }
}

function renderScoreBar(label, val, max) {
  const pct = Math.max(0, Math.min(100, (Number(val || 0) / max) * 100));
  return `
    <div class="score-bar-row">
      <span>${esc(label)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      <strong>${Number(val || 0).toFixed(1)}/${max}</strong>
    </div>
  `;
}

// Structured Idea Form Submission
document.getElementById('ideaForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('submitIdeaBtn');
  btn.disabled = true;
  btn.textContent = 'Evaluating & Ranking with Gemini...';
  try {
    const fd = new FormData(e.target);
    const payload = Object.fromEntries(fd.entries());
    const data = await api('/api/ideas', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    e.target.reset();
    showToast(`Submitted! Ranked #${data.idea.rank} with score ${data.idea.score_total}/100.`);
    await Promise.all([loadIdeas(), loadHealth()]);
    switchTab('panel');
    openIdeaModal(data.idea.id);
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Submit & Rank with Gemini AI';
  }
});

// Ideate & Refine Studio
function populateIdeateSelect() {
  const sel = document.getElementById('ideateIdeaSelect');
  const current = state.ideateIdeaId || sel.value;
  sel.innerHTML = `<option value="">General Nepal Venture Brainstorming</option>` +
    state.ideas.map(i => `<option value="${i.id}">#${i.rank} — ${esc(i.title)} (${i.score_total}/100)</option>`).join('');
  if (current) sel.value = current;
}

async function loadIdeateStudio() {
  populateIdeateSelect();
  const sel = document.getElementById('ideateIdeaSelect');
  const ideaId = sel.value;
  state.ideateIdeaId = ideaId;

  const summaryBox = document.getElementById('ideateContextSummary');
  const editBox = document.getElementById('quickEditBox');
  const idea = state.ideas.find(i => String(i.id) === String(ideaId));

  if (idea) {
    summaryBox.innerHTML = `
      <strong>${esc(idea.title)}</strong> (Rank #${idea.rank} • ${idea.score_total}/100)<br/>
      <span class="muted">${esc(idea.sector)} • ${esc(idea.city)}</span><br/>
      <p style="margin:6px 0 0;">${esc(idea.ai_summary)}</p>
    `;
    editBox.classList.remove('hidden');
    document.getElementById('editMarket').value = idea.target_market_size;
    document.getElementById('editBenefit').value = idea.nepal_benefit;
  } else {
    summaryBox.innerHTML = 'Brainstorm any new Nepalese startup concept from scratch, or select one of your ranked ideas above to refine and re-score it.';
    editBox.classList.add('hidden');
  }

  const query = ideaId ? `?ideaId=${encodeURIComponent(ideaId)}` : '';
  const data = await api(`/api/ideate${query}`);
  renderChatMessages(data.messages || []);
}

function renderChatMessages(messages) {
  const container = document.getElementById('chatMessages');
  if (!messages.length) {
    container.innerHTML = `<div class="msg assistant">Namaste! I’m the Nepal Venture Mentor, powered by Gemini. Ask me to help brainstorm a new idea for Nepal, estimate market size in NPR, strengthen your benefit to Nepal, or refine your Fund Panel pitch.</div>`;
    return;
  }
  container.innerHTML = messages.map(m => `<div class="msg ${m.role === 'user' ? 'user' : 'assistant'}">${esc(m.content)}</div>`).join('');
  container.scrollTop = container.scrollHeight;
}

document.getElementById('ideateIdeaSelect').addEventListener('change', (e) => {
  state.ideateIdeaId = e.target.value;
  loadIdeateStudio();
});

document.querySelectorAll('[data-prompt]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.getElementById('ideateInput').value = btn.dataset.prompt;
    document.getElementById('ideateInput').focus();
  });
});

document.getElementById('ideateForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('ideateInput');
  const sendBtn = document.getElementById('ideateSendBtn');
  const message = input.value.trim();
  if (!message) return;

  input.value = '';
  sendBtn.disabled = true;
  sendBtn.textContent = 'Thinking...';
  try {
    const data = await api('/api/ideate', {
      method: 'POST',
      body: JSON.stringify({
        ideaId: state.ideateIdeaId ? Number(state.ideateIdeaId) : null,
        message
      })
    });
    renderChatMessages(data.messages || []);
  } catch (err) {
    showToast(err.message);
  } finally {
    sendBtn.disabled = false;
    sendBtn.textContent = 'Send';
  }
});

document.getElementById('saveRefineBtn').addEventListener('click', async () => {
  if (!state.ideateIdeaId) return;
  const btn = document.getElementById('saveRefineBtn');
  btn.disabled = true;
  btn.textContent = 'Re-Scoring...';
  try {
    const data = await api(`/api/ideas/${state.ideateIdeaId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        target_market_size: document.getElementById('editMarket').value,
        nepal_benefit: document.getElementById('editBenefit').value
      })
    });
    showToast(`Pitch updated! New Rank #${data.idea.rank} (${data.idea.score_total}/100)`);
    await loadIdeas();
    await loadIdeateStudio();
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save & Re-Score with Gemini';
  }
});

// Events & Probable Places
async function loadEventsAndPlaces() {
  const city = document.getElementById('eventsCityFilter').value;
  const q = city ? `?city=${encodeURIComponent(city)}` : '';
  const [evData, plData] = await Promise.all([api(`/api/events${q}`), api(`/api/places${q}`)]);
  state.events = evData.events || [];
  state.places = plData.places || [];
  renderEventsAndPlaces();
}

function renderEventsAndPlaces() {
  const evList = document.getElementById('eventsList');
  evList.innerHTML = state.events.map(ev => `
    <div class="item-card">
      <div class="meta-row" style="margin-bottom:6px;">
        <span class="tag verdict">${esc(ev.category)}</span>
        <span class="tag">${esc(ev.city)}</span>
        <span class="tag">${ev.is_free ? 'Free Entry' : 'Ticketed'}</span>
      </div>
      <h4>${esc(ev.title)}</h4>
      <p class="small muted" style="margin:2px 0 8px;"><strong>${esc(ev.date_label)}</strong> • ${esc(ev.time_label)} • ${esc(ev.venue)}</p>
      <p class="small" style="margin:0 0 10px;">${esc(ev.description)}</p>
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <span class="small muted">Host: ${esc(ev.organizer)} • <strong>${ev.rsvp_count}</strong> going</span>
        <button class="btn btn-secondary btn-sm" data-rsvp="${ev.id}">RSVP / Join</button>
      </div>
    </div>
  `).join('') || '<div class="item-card muted">No events in this city yet — post one above!</div>';

  evList.querySelectorAll('[data-rsvp]').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/events/${btn.dataset.rsvp}/rsvp`, { method: 'POST' });
        showToast('RSVP confirmed! See you at the meetup.');
        loadEventsAndPlaces();
      } catch (err) {
        showToast(err.message);
      }
    });
  });

  const plList = document.getElementById('placesList');
  plList.innerHTML = state.places.map(p => `
    <div class="item-card">
      <div class="meta-row" style="margin-bottom:6px;">
        <span class="tag gemini">${esc(p.place_type)}</span>
        <span class="tag">${esc(p.city)} (${esc(p.area)})</span>
      </div>
      <h4>${esc(p.name)}</h4>
      <p class="small" style="margin:4px 0 6px;"><strong>Best for:</strong> ${esc(p.best_for)}</p>
      <p class="small muted" style="margin:0 0 8px;"><strong>Best times to meet people:</strong> ${esc(p.best_times)}</p>
      <p class="small" style="margin:0 0 8px;">${esc(p.description)}</p>
      <div class="meta-row">${(p.vibe_tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
    </div>
  `).join('') || '<div class="item-card muted">No hubs listed for this filter yet.</div>';
}

document.getElementById('eventsCityFilter').addEventListener('change', loadEventsAndPlaces);
document.getElementById('toggleEventFormBtn').addEventListener('click', () => {
  document.getElementById('newEventCard').classList.toggle('hidden');
});

document.getElementById('eventForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await api('/api/events', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd.entries())) });
    e.target.reset();
    document.getElementById('newEventCard').classList.add('hidden');
    showToast('Meetup event published!');
    loadEventsAndPlaces();
  } catch (err) {
    showToast(err.message);
  }
});

// 2-4 Day Deep Feedback Queue & Gmail Outbox
async function loadQueueAndOutbox() {
  const [ideasData, outboxData] = await Promise.all([api('/api/ideas'), api('/api/outbox')]);
  state.ideas = ideasData.ideas || [];
  state.outbox = outboxData.emails || [];

  const queueList = document.getElementById('queueList');
  queueList.innerHTML = state.ideas.map(idea => {
    const df = idea.deep_feedback;
    return `
      <div class="item-card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <h4>${esc(idea.title)}</h4>
          <span class="tag ${idea.deep_feedback_status === 'emailed' ? 'emailed' : ''}">${esc(idea.deep_feedback_status)}</span>
        </div>
        <p class="small muted" style="margin:4px 0 8px;">
          Founder: ${esc(idea.founder_name)} (${esc(idea.founder_email)}) • Window: ${idea.feedback_delay_days} days (${timeRemainingLabel(idea.deep_feedback_due_at)})
        </p>
        ${df ? `<p class="small" style="margin:0 0 8px;"><strong>Refinement Memo:</strong> ${esc(df.refined_concept)}</p>` : ''}
        <div style="display:flex; gap:8px;">
          <button class="btn btn-primary btn-sm" data-run-deep="${idea.id}">${df ? 'Re-Run &amp; Gmail' : 'Run 2–4d Analysis &amp; Gmail Now'}</button>
          <button class="btn btn-ghost btn-sm" data-inspect="${idea.id}">View Case</button>
        </div>
      </div>
    `;
  }).join('');

  queueList.querySelectorAll('[data-run-deep]').forEach(btn => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Analyzing...';
      try {
        await api(`/api/ideas/${btn.dataset.runDeep}/deep-feedback`, { method: 'POST' });
        showToast('2–4 day Deep Analysis completed & Gmail sent/logged!');
        await Promise.all([loadQueueAndOutbox(), loadHealth()]);
      } catch (err) {
        showToast(err.message);
        btn.disabled = false;
      }
    });
  });

  queueList.querySelectorAll('[data-inspect]').forEach(btn => {
    btn.addEventListener('click', () => openIdeaModal(Number(btn.dataset.inspect)));
  });

  const outboxList = document.getElementById('outboxList');
  outboxList.innerHTML = state.outbox.map(mail => `
    <div class="item-card">
      <div class="meta-row" style="margin-bottom:6px;">
        <span class="tag ${mail.delivery_mode === 'gmail_smtp' ? 'emailed' : ''}">${esc(mail.delivery_mode)}</span>
        <span class="tag">${formatDateTime(mail.sent_at)}</span>
      </div>
      <h4>${esc(mail.subject)}</h4>
      <p class="small muted" style="margin:2px 0 6px;">To: <strong>${esc(mail.to_email)}</strong> • ${esc(mail.status_message)}</p>
      <details>
        <summary class="small" style="cursor:pointer; font-weight:700;">Preview Email Body</summary>
        <pre class="small" style="white-space:pre-wrap; background:var(--bg); padding:10px; border-radius:8px; margin-top:8px; border:1px solid var(--border);">${esc(mail.body_text)}</pre>
      </details>
    </div>
  `).join('') || '<div class="item-card muted">No emails dispatched yet. Trigger a 2–4 day deep analysis on the left to preview the Gmail output.</div>';
}

document.getElementById('runDueBtn').addEventListener('click', async () => {
  try {
    const data = await api('/api/scheduler/run-due', { method: 'POST' });
    showToast(`Processed ${data.processed} due deep-feedback job(s).`);
    await Promise.all([loadQueueAndOutbox(), loadHealth()]);
  } catch (err) {
    showToast(err.message);
  }
});

// Modals & Navigation Listeners
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});
document.querySelectorAll('[data-goto]').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.goto));
});
document.getElementById('brandHome').addEventListener('click', () => switchTab('panel'));

['filterSearch', 'filterSector', 'filterProvince', 'filterStage'].forEach(id => {
  document.getElementById(id).addEventListener('input', loadIdeas);
  document.getElementById(id).addEventListener('change', loadIdeas);
});

document.getElementById('closeIdeaModalBtn').addEventListener('click', () => document.getElementById('ideaModal').classList.add('hidden'));
document.getElementById('closeIdeaModalBackdrop').addEventListener('click', () => document.getElementById('ideaModal').classList.add('hidden'));

document.getElementById('openConfigBtn').addEventListener('click', () => document.getElementById('configModal').classList.remove('hidden'));
document.getElementById('closeConfigBtn').addEventListener('click', () => document.getElementById('configModal').classList.add('hidden'));
document.getElementById('closeConfigBackdrop').addEventListener('click', () => document.getElementById('configModal').classList.add('hidden'));

document.getElementById('configForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await api('/api/config', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd.entries())) });
    document.getElementById('configModal').classList.add('hidden');
    showToast('Session configuration updated!');
    loadHealth();
  } catch (err) {
    showToast(err.message);
  }
});

// Initial Boot
(async function init() {
  await Promise.all([loadHealth(), loadIdeas()]);
})();
