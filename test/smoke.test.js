const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { createAppServer } = require('../server/index');

function invoke(server, method, path, bodyObj) {
  return new Promise((resolve, reject) => {
    const req = new PassThrough();
    req.method = method;
    req.url = path;
    req.headers = { host: '127.0.0.1:3000', 'content-type': 'application/json' };

    const chunks = [];
    let statusCode = 200;
    const headers = {};
    const res = new PassThrough();
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      Object.assign(headers, hdrs);
    };
    res.setHeader = (k, v) => { headers[k.toLowerCase()] = v; };
    res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    res.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let json = null;
      try { json = JSON.parse(text); } catch {}
      resolve({ status: statusCode, headers, text, json });
    });
    res.on('error', reject);

    server.emit('request', req, res);
    if (bodyObj !== undefined) {
      req.end(JSON.stringify(bodyObj));
    } else {
      req.end();
    }
  });
}

async function run() {
  const { server, db } = createAppServer();

  let createdIdeaId = null;
  let createdEventId = null;

  try {
    // 1. Static HTML
    const homeRes = await invoke(server, 'GET', '/');
    assert.equal(homeRes.status, 200);
    assert.ok(homeRes.text.includes('Nepal Venture'));

    // 2. Health
    const healthRes = await invoke(server, 'GET', '/api/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.json.ok, true);
    assert.ok(healthRes.json.stats.total_ideas >= 4);

    // 3. Ranked Ideas
    const listRes = await invoke(server, 'GET', '/api/ideas');
    assert.equal(listRes.status, 200);
    const ideas = listRes.json.ideas;
    assert.ok(ideas.length >= 4);
    for (let i = 1; i < ideas.length; i++) {
      assert.ok(ideas[i - 1].score_total >= ideas[i].score_total);
    }

    // 4. Submit Structured Idea
    const postRes = await invoke(server, 'POST', '/api/ideas', {
      title: 'Himalayan Micro-Hydro IoT',
      tagline: 'Predictive load balancing for rural Nepali micro-hydro grids',
      founder_name: 'Kiran Gurung',
      founder_email: 'kiran.gurung@example.com',
      city: 'Lamjung',
      province: 'Gandaki',
      sector: 'Hydro & Clean Energy',
      stage: 'Prototype',
      team_size: 3,
      funding_needed_npr: 3200000,
      problem_statement: 'Rural micro-hydro plants in Nepal suffer frequent voltage drops and transformer burnouts during evening peak hours.',
      solution_summary: 'Low-cost smart load controllers and GSM telemetry alerts installed at community micro-hydro stations.',
      target_market_size: '3,000+ community micro-hydro schemes across hill districts of Nepal (SAM: NPR 1.2 Billion).',
      business_model: 'Hardware installation fee plus NPR 4,500/month monitoring subscription per plant.',
      nepal_benefit: 'Prevents rural blackouts, powers agro-processing mills, and creates local clean-energy maintenance jobs.',
      traction_notes: 'Tested on 1 community plant in Lamjung.',
      feedback_delay_days: 3
    });
    assert.equal(postRes.status, 201);
    createdIdeaId = postRes.json.idea.id;
    assert.ok(postRes.json.idea.score_total > 0);
    assert.equal(postRes.json.idea.deep_feedback_status, 'scheduled');
    assert.equal(postRes.json.idea.feedback_delay_days, 3);

    // 5. Fund Panel Pledge & Comment
    const pledgeRes = await invoke(server, 'POST', `/api/ideas/${createdIdeaId}/pledge`, {
      panelist_name: 'Sita Poudel',
      panelist_org: 'Gandaki Angels',
      amount_npr: 500000,
      note: 'Great rural energy reliability case.'
    });
    assert.equal(pledgeRes.status, 201);
    assert.equal(pledgeRes.json.idea.panel_interest_count, 1);

    const commentRes = await invoke(server, 'POST', `/api/ideas/${createdIdeaId}/comments`, {
      author_name: 'Dipak Thapa',
      author_role: 'Energy Mentor',
      body: 'Check AEPC subsidy compatibility for municipal scale.'
    });
    assert.equal(commentRes.status, 201);

    // 6. Trigger 2-4 day Deep Analysis & Gmail Outbox
    const deepRes = await invoke(server, 'POST', `/api/ideas/${createdIdeaId}/deep-feedback`);
    assert.equal(deepRes.status, 200);
    assert.equal(deepRes.json.result.status, 'emailed');
    assert.equal(deepRes.json.result.analysis.roadmap_90_days.length, 3);

    const outboxRes = await invoke(server, 'GET', '/api/outbox');
    assert.equal(outboxRes.status, 200);
    assert.ok(outboxRes.json.emails.some(e => e.idea_id === createdIdeaId));

    // 7. Ideate & Refine + Re-score
    const ideateRes = await invoke(server, 'POST', '/api/ideate', {
      ideaId: createdIdeaId,
      message: 'How can we lower unit hardware cost?'
    });
    assert.equal(ideateRes.status, 200);
    assert.ok(ideateRes.json.reply.length > 20);

    const patchRes = await invoke(server, 'PATCH', `/api/ideas/${createdIdeaId}`, {
      target_market_size: '3,300+ community micro-hydro plants across 60 hill districts + export to Himalayan regions (SAM: NPR 2.1 Billion).'
    });
    assert.equal(patchRes.status, 200);

    // 8. Events & Probable Meetup Places
    const eventsRes = await invoke(server, 'GET', '/api/events');
    assert.equal(eventsRes.status, 200);
    assert.ok(eventsRes.json.events.length >= 5);

    const placesRes = await invoke(server, 'GET', '/api/places');
    assert.equal(placesRes.status, 200);
    assert.ok(placesRes.json.places.length >= 6);

    const newEvRes = await invoke(server, 'POST', '/api/events', {
      title: 'Pokhara CleanTech Founders Tea',
      category: 'Co-Founder Mixer',
      city: 'Pokhara',
      venue: 'Lakeside Hub',
      date_label: 'Jan 5, 2027',
      time_label: '4:00 PM',
      organizer: 'Gandaki Builders',
      description: 'Informal clean-energy founder networking.'
    });
    assert.equal(newEvRes.status, 201);
    createdEventId = newEvRes.json.event.id;

    const rsvpRes = await invoke(server, 'POST', `/api/events/${createdEventId}/rsvp`);
    assert.equal(rsvpRes.status, 200);

    console.log('All smoke tests passed!');
  } finally {
    if (createdIdeaId) {
      db.prepare('DELETE FROM ideation_messages WHERE idea_id = ?').run(createdIdeaId);
      db.prepare('DELETE FROM ideas WHERE id = ?').run(createdIdeaId);
    }
    if (createdEventId) {
      db.prepare('DELETE FROM events WHERE id = ?').run(createdEventId);
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
