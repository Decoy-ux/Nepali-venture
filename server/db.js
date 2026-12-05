const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
let dbInstance = null;

function getDb() {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const dbPath = path.join(DATA_DIR, 'nepal-venture.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedIfEmpty(db);
  dbInstance = db;
  return dbInstance;
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ideas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      tagline TEXT NOT NULL,
      founder_name TEXT NOT NULL,
      founder_email TEXT NOT NULL,
      city TEXT NOT NULL,
      province TEXT NOT NULL,
      sector TEXT NOT NULL,
      stage TEXT NOT NULL,
      team_size INTEGER NOT NULL DEFAULT 1,
      funding_needed_npr INTEGER NOT NULL DEFAULT 0,
      problem_statement TEXT NOT NULL,
      solution_summary TEXT NOT NULL,
      target_market_size TEXT NOT NULL,
      business_model TEXT NOT NULL,
      nepal_benefit TEXT NOT NULL,
      traction_notes TEXT DEFAULT '',
      score_total REAL NOT NULL DEFAULT 0,
      score_market REAL NOT NULL DEFAULT 0,
      score_nepal_benefit REAL NOT NULL DEFAULT 0,
      score_case_fit REAL NOT NULL DEFAULT 0,
      score_business_model REAL NOT NULL DEFAULT 0,
      score_readiness REAL NOT NULL DEFAULT 0,
      ai_verdict TEXT NOT NULL DEFAULT 'Pending',
      ai_summary TEXT NOT NULL DEFAULT '',
      ai_market_analysis TEXT NOT NULL DEFAULT '',
      ai_benefit_analysis TEXT NOT NULL DEFAULT '',
      ai_strengths TEXT NOT NULL DEFAULT '[]',
      ai_risks TEXT NOT NULL DEFAULT '[]',
      ai_source TEXT NOT NULL DEFAULT 'heuristic',
      panel_interest_count INTEGER NOT NULL DEFAULT 0,
      panel_pledged_npr INTEGER NOT NULL DEFAULT 0,
      feedback_delay_days INTEGER NOT NULL DEFAULT 3,
      deep_feedback_due_at TEXT NOT NULL,
      deep_feedback_status TEXT NOT NULL DEFAULT 'scheduled',
      deep_feedback_json TEXT DEFAULT '',
      deep_feedback_completed_at TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pledges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      idea_id INTEGER NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      panelist_name TEXT NOT NULL,
      panelist_org TEXT NOT NULL,
      amount_npr INTEGER NOT NULL,
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      idea_id INTEGER NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL DEFAULT 'Panel Member',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      city TEXT NOT NULL,
      venue TEXT NOT NULL,
      date_label TEXT NOT NULL,
      time_label TEXT NOT NULL,
      organizer TEXT NOT NULL,
      description TEXT NOT NULL,
      rsvp_count INTEGER NOT NULL DEFAULT 0,
      is_free INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meetup_places (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      place_type TEXT NOT NULL,
      city TEXT NOT NULL,
      area TEXT NOT NULL,
      best_for TEXT NOT NULL,
      best_times TEXT NOT NULL,
      description TEXT NOT NULL,
      vibe_tags TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS email_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      idea_id INTEGER NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      to_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      body_text TEXT NOT NULL,
      body_html TEXT NOT NULL,
      delivery_mode TEXT NOT NULL,
      status_message TEXT NOT NULL,
      sent_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ideation_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      idea_id INTEGER,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

function addDaysIso(baseDate, days) {
  const d = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
  return d.toISOString();
}

function seedIfEmpty(db) {
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM ideas').get();
  if (countRow.cnt > 0) return;

  const now = new Date();
  const sampleIdeas = [
    {
      title: 'KrishiSheet Solar Cold-Hubs',
      tagline: 'Pay-per-crate solar cold storage along mid-hill vegetable corridors',
      founder_name: 'Aarav Adhikari',
      founder_email: 'aarav.adhikari@example.com',
      city: 'Pokhara',
      province: 'Gandaki',
      sector: 'AgriTech',
      stage: 'MVP',
      team_size: 4,
      funding_needed_npr: 4500000,
      problem_statement: 'Over 30% of fresh vegetables and apples from Mustang, Kaski, and Kavre spoil before reaching urban mandis in Kathmandu and Pokhara due to lack of cold chain and high grid electricity costs.',
      solution_summary: 'Modular 5-metric-ton solar-thermal cold rooms placed at cooperative collection centers with IoT temperature alerts and mobile QR crate tracking.',
      target_market_size: 'Nepal horticultural post-harvest market is ~NPR 95 Billion annually; targeting 400 agricultural cooperatives across 18 hill districts (SAM: NPR 2.4 Billion).',
      business_model: 'Pay-per-kg-day storage fee (NPR 2.5/kg/day) plus 4% B2B marketplace commission connecting farmers directly to Kathmandu hotels and supermarkets.',
      nepal_benefit: 'Reduces post-harvest spoilage by 60%, raises smallholder farmer income by 28%, cuts vegetable import dependency from India, and creates 120+ rural technician jobs.',
      traction_notes: '1 pilot unit running in Hemja, Kaski serving 64 farmers with 92% utilization.',
      score_total: 89.5,
      score_market: 22.5,
      score_nepal_benefit: 24.0,
      score_case_fit: 18.0,
      score_business_model: 13.0,
      score_readiness: 12.0,
      ai_verdict: 'High-Conviction Fundable',
      ai_summary: 'Strong unit economics grounded in an acute agricultural bottleneck in Nepal with clear import-substitution upside.',
      ai_market_analysis: 'Large domestic SAM across hill-to-valley vegetable corridors; cooperative B2B model lowers customer acquisition cost.',
      ai_benefit_analysis: 'Exceptional direct impact on rural farmer livelihoods, food security, and clean solar cold-chain infrastructure.',
      ai_strengths: JSON.stringify([
        'Proven pilot traction in Hemja with 92% capacity utilization',
        'Pay-per-crate model removes upfront CAPEX barrier for smallholders',
        'Strong import-substitution potential for seasonal produce'
      ]),
      ai_risks: JSON.stringify([
        'Hardware maintenance logistics in remote hill municipalities',
        'Working capital cycle if wholesale buyers delay payments'
      ]),
      ai_source: 'gemini',
      panel_interest_count: 5,
      panel_pledged_npr: 2800000,
      feedback_delay_days: 3,
      deep_feedback_due_at: addDaysIso(now, 2),
      deep_feedback_status: 'scheduled',
      deep_feedback_json: '',
      deep_feedback_completed_at: '',
      created_at: addDaysIso(now, -1)
    },
    {
      title: 'SetuRemit SME Treasury',
      tagline: 'Zero-friction remittance-backed working capital for Nepali exporters & freelancers',
      founder_name: 'Pratiksha Shrestha',
      founder_email: 'pratiksha.s@example.com',
      city: 'Lalitpur',
      province: 'Bagmati',
      sector: 'FinTech & Remittance',
      stage: 'Prototype',
      team_size: 3,
      funding_needed_npr: 6000000,
      problem_statement: 'Nepali IT agencies, SaaS freelancers, and handicraft exporters wait 14–30 days for cross-border invoice settlement and struggle to access collateral-free working capital from local banks.',
      solution_summary: 'NRB-compliant receivable scoring platform that partners with licensed Nepali commercial banks to offer instant NPR credit lines backed by verified foreign remittance/export invoices.',
      target_market_size: 'Nepal receives $11B+ in annual remittances and ~$500M+ in IT/digital service exports; 75,000+ active remote tech workers and 12,000 export SMEs (SAM: NPR 4.8 Billion fee pool).',
      business_model: '1.2% origination & underwriting SaaS fee shared with partner BFIs plus FX spread optimization alerts.',
      nepal_benefit: 'Formalizes digital export inflows through banking channels, accelerates Nepal’s IT export economy, and empowers youth-led digital agencies to hire locally instead of brain drain.',
      traction_notes: 'LOI signed with 18 Kathmandu software studios and 1 Class-A bank innovation sandbox discussion.',
      score_total: 85.0,
      score_market: 23.0,
      score_nepal_benefit: 20.5,
      score_case_fit: 17.5,
      score_business_model: 12.5,
      score_readiness: 11.5,
      ai_verdict: 'High-Conviction Fundable',
      ai_summary: 'Addresses a high-velocity export segment (Nepali IT & creative SMEs) with compelling B2B bank partnership leverage.',
      ai_market_analysis: 'Fast-growing digital export corridor with high average invoice sizes and repeat monthly cashflow.',
      ai_benefit_analysis: 'Directly keeps tech talent employed in Nepal by improving agency liquidity and formal foreign currency inflow.',
      ai_strengths: JSON.stringify([
        'Capital-light bank-partner model avoids heavy balance-sheet lending risk',
        'Strong founder-market fit targeting Nepal IT export boom'
      ]),
      ai_risks: JSON.stringify([
        'Nepal Rastra Bank regulatory approval timelines',
        'Dependency on Class-A bank API integration speed'
      ]),
      ai_source: 'gemini',
      panel_interest_count: 4,
      panel_pledged_npr: 2200000,
      feedback_delay_days: 2,
      deep_feedback_due_at: addDaysIso(now, -0.1),
      deep_feedback_status: 'emailed',
      deep_feedback_json: JSON.stringify({
        refined_concept: 'Launch initially as an NRB-sandbox Invoice Verification & Cashflow Dashboard for Class-A banks before offering automated credit lines, cutting regulatory wait time by 6 months.',
        market_deep_dive: 'Nepal IT exports are growing ~22% YoY; focusing on the 450 mid-sized Kathmandu/Lalitpur agencies with $15k-$80k monthly invoices yields fastest PMF.',
        benefit_amplification: 'Add a verified "Remit-to-Home" payroll bridge enabling agencies to pay distributed engineers across Pokhara, Biratnagar, and Butwal seamlessly.',
        roadmap_90_days: [
          'Days 1-30: Close 1 Class-A bank MoU using the 18 studio LOIs as underwriting proof.',
          'Days 31-60: Launch invoice tracking & tax/TDS compliance helper for IT exporters.',
          'Days 61-90: Process first NPR 5 Crore in verified export receivables.'
        ],
        recommended_partners: ['Nepal Bankers Association Innovation Desk', 'NAS-IT Nepal', 'FinTech Alliance Nepal'],
        fundability_score_projected: 91
      }),
      deep_feedback_completed_at: addDaysIso(now, -0.05),
      created_at: addDaysIso(now, -3)
    },
    {
      title: 'BhasaBridge Nepali Voice AI',
      tagline: 'Nepali & regional language voice assistant for rural healthcare and civic services',
      founder_name: 'Suman Tamang',
      founder_email: 'suman.tamang@example.com',
      city: 'Kathmandu',
      province: 'Bagmati',
      sector: 'HealthTech',
      stage: 'MVP',
      team_size: 5,
      funding_needed_npr: 3500000,
      problem_statement: 'Most digital health apps and government portals are text-heavy English interfaces, excluding elderly citizens and rural health post workers across Nepal’s 77 districts.',
      solution_summary: 'Lightweight Nepali, Maithili, and Tamang voice-first triage and appointment assistant working over low-bandwidth smartphones and IVR phone calls.',
      target_market_size: '753 local municipalities (Palikas), 3,800+ health posts, and 600+ private clinics/hospitals (SAM: NPR 1.6 Billion B2G/B2B SaaS).',
      business_model: 'Annual municipal & hospital licensing (NPR 1.5L–4L/year per institution) plus NGO public-health deployment contracts.',
      nepal_benefit: 'Bridges healthcare access gap for non-English/low-literacy populations and helps Female Community Health Volunteers (FCHVs) log maternal health data 4x faster.',
      traction_notes: 'Open-source Nepali ASR benchmarked at 11% WER; 2 rural clinics in Sindhupalchok testing beta.',
      score_total: 82.0,
      score_market: 19.0,
      score_nepal_benefit: 24.5,
      score_case_fit: 16.5,
      score_business_model: 11.0,
      score_readiness: 11.0,
      ai_verdict: 'Promising Venture',
      ai_summary: 'Deep social impact and strong AI technical moat in Nepali speech recognition; municipal procurement cycle needs careful pacing.',
      ai_market_analysis: 'Public-sector + private clinic hybrid GTM balances impact scale with faster private revenue.',
      ai_benefit_analysis: 'Transformative digital inclusion for rural mothers, seniors, and community health workers across Nepal.',
      ai_strengths: JSON.stringify([
        'Strong proprietary Nepali & regional dialect dataset advantage',
        'Dual IVR + smartphone reach covers low-connectivity districts'
      ]),
      ai_risks: JSON.stringify([
        'Long Palika/government procurement cycles',
        'Medical liability framing requires strict clinical disclaimers'
      ]),
      ai_source: 'gemini',
      panel_interest_count: 3,
      panel_pledged_npr: 1500000,
      feedback_delay_days: 4,
      deep_feedback_due_at: addDaysIso(now, 3),
      deep_feedback_status: 'scheduled',
      deep_feedback_json: '',
      deep_feedback_completed_at: '',
      created_at: addDaysIso(now, -1)
    },
    {
      title: 'EcoTrail Nepal Pass',
      tagline: 'Unified digital trekker pass, local homestay booking & emergency beacon network',
      founder_name: 'Nisha Gurung',
      founder_email: 'nisha.g@example.com',
      city: 'Biratnagar',
      province: 'Koshi',
      sector: 'Tourism & Hospitality',
      stage: 'Idea',
      team_size: 2,
      funding_needed_npr: 2200000,
      problem_statement: 'Independent and community-trail trekkers in Eastern Nepal (Kanchenjunga, Makalu, Mundum Trail) struggle to find verified homestays, local guides, and offline safety check-ins.',
      solution_summary: 'Offline-first mobile pass bundling verified community homestays, licensed local guides, and automated family safety check-ins.',
      target_market_size: '1.1M+ annual international tourists + 3M+ domestic Nepali travelers; Eastern Nepal adventure segment is rapidly expanding (SAM: NPR 1.1 Billion).',
      business_model: '10% booking commission on homestays & guide packages plus premium trekker safety insurance add-on.',
      nepal_benefit: 'Decentralizes tourism income beyond Annapurna/Everest into Koshi & Sudurpashchim villages while boosting trekker safety.',
      traction_notes: 'Mapped 42 homestays along Mundum Trail with community committee support.',
      score_total: 74.5,
      score_market: 18.5,
      score_nepal_benefit: 20.0,
      score_case_fit: 15.0,
      score_business_model: 11.5,
      score_readiness: 9.5,
      ai_verdict: 'Promising Venture',
      ai_summary: 'Great regional differentiation focusing on under-monetized Eastern Nepal trails and domestic adventure travelers.',
      ai_market_analysis: 'Domestic youth trekking boom provides year-round demand outside peak autumn/spring foreign seasons.',
      ai_benefit_analysis: 'Spreads tourism rupees directly to rural indigenous homestay families.',
      ai_strengths: JSON.stringify([
        'Clear niche on Mundum & Eastern trails with low OTA competition',
        'Community-first homestay supply already partially mapped'
      ]),
      ai_risks: JSON.stringify([
        'Seasonal cashflow dips during monsoon',
        'Requires digital literacy onboarding for rural homestay hosts'
      ]),
      ai_source: 'gemini',
      panel_interest_count: 2,
      panel_pledged_npr: 750000,
      feedback_delay_days: 3,
      deep_feedback_due_at: addDaysIso(now, 2.5),
      deep_feedback_status: 'scheduled',
      deep_feedback_json: '',
      deep_feedback_completed_at: '',
      created_at: addDaysIso(now, -0.5)
    }
  ];

  const insertIdea = db.prepare(`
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
      @ai_benefit_analysis, @ai_strengths, @ai_risks, @ai_source, @panel_interest_count,
      @panel_pledged_npr, @feedback_delay_days, @deep_feedback_due_at, @deep_feedback_status,
      @deep_feedback_json, @deep_feedback_completed_at, @created_at
    )
  `);

  for (const idea of sampleIdeas) {
    insertIdea.run(idea);
  }

  // Seed pledges
  const insertPledge = db.prepare(`
    INSERT INTO pledges (idea_id, panelist_name, panelist_org, amount_npr, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertPledge.run(1, 'Ramesh Koirala', 'Himalayan Angel Syndicate', 1500000, 'Strong interest in co-leading the Gandaki cold-chain rollout.', addDaysIso(now, -0.8));
  insertPledge.run(1, 'Dr. Sunita Bhattarai', 'Nepal Impact Ventures', 1300000, 'Would love to connect you with Kavre vegetable cooperatives.', addDaysIso(now, -0.4));
  insertPledge.run(2, 'Bikash Sharma', 'Kathmandu Seed Collective', 2200000, 'Impressive B2B bank sandbox angle; happy to advise on NRB compliance.', addDaysIso(now, -1.5));

  // Seed panel comments
  const insertComment = db.prepare(`
    INSERT INTO comments (idea_id, author_name, author_role, body, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertComment.run(1, 'Manish Joshi', 'Supply Chain Mentor', 'Have you tested leasing batteries separately with local micro-finance cooperatives to halve upfront unit cost?', addDaysIso(now, -0.6));
  insertComment.run(2, 'Anjali Rana', 'FinTech Panelist', 'If you add automated IRD export tax certificate generation, IT agencies will adopt this overnight.', addDaysIso(now, -1.2));

  // Seed outbox for idea #2 (already completed 2-4 day deep feedback)
  db.prepare(`
    INSERT INTO email_outbox (idea_id, to_email, subject, body_text, body_html, delivery_mode, status_message, sent_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    2,
    'pratiksha.s@example.com',
    '[Nepal Venture] Your 2-4 Day Gemini Deep Concept Analysis & Refinement: SetuRemit SME Treasury',
    'Namaste Pratiksha Shrestha,\n\nAfter our 2-day deep venture review on SetuRemit SME Treasury, Gemini AI has prepared your concept refinement report and 90-day validation roadmap.\n\nRefined Concept: Launch initially as an NRB-sandbox Invoice Verification & Cashflow Dashboard for Class-A banks before offering automated credit lines, cutting regulatory wait time by 6 months.',
    '<p><strong>Namaste Pratiksha Shrestha,</strong></p><p>After our scheduled 2-day deep venture review on <strong>SetuRemit SME Treasury</strong>, Gemini AI has prepared your concept refinement report and 90-day validation roadmap.</p>',
    'simulated_outbox',
    'Logged in Demo Outbox (Configure GMAIL_USER & GMAIL_APP_PASSWORD in .env for live Gmail delivery)',
    addDaysIso(now, -0.05)
  );

  // Seed Nepal Events
  const insertEvent = db.prepare(`
    INSERT INTO events (title, category, city, venue, date_label, time_label, organizer, description, rsvp_count, is_free, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const events = [
    ['Kathmandu AI & Founders Pitch Night', 'Pitch & Demo', 'Kathmandu', 'Clock b Business Innovations, Durbar Marg', 'Every 2nd Friday', '5:30 PM - 8:00 PM', 'Nepal Startup Collective', '5-minute live founder pitches followed by angel panel Q&A and open co-founder speed networking.', 68, 1],
    ['Patan Makers & Builders Chai Meetup', 'Co-Founder Mixer', 'Lalitpur', 'Jhamsikhel Innovation Courtyard', 'This Saturday', '10:30 AM - 1:00 PM', 'Lalitpur Builders Guild', 'Casual Saturday morning meetup for engineers, product designers, and first-time founders looking for co-founders.', 44, 1],
    ['Pokhara Tourism, AgriTech & Remote Work Summit', 'Sector Summit', 'Pokhara', 'Lakeside Center Point Hub', 'Next Thursday', '2:00 PM - 6:00 PM', 'Gandaki Venture Forum', 'Connect with Gandaki province investors, tourism operators, and agri-entrepreneurs building outside Kathmandu.', 52, 1],
    ['Biratnagar Industrial & Youth Startup Forum', 'Startup Forum', 'Biratnagar', 'Morang Chamber Innovation Hall', 'Dec 19, 2026', '1:00 PM - 5:00 PM', 'Koshi Entrepreneurship Cell', 'Bridging manufacturing SMEs in Eastern Nepal with tech builders, supply-chain startups, and seed capital.', 39, 1],
    ['Chitwan Agri & HealthTech Ideation Camp', 'Hackathon / Ideation', 'Bharatpur', 'Chitwan Innovation & Maker Space', 'Dec 26, 2026', '9:30 AM - 4:30 PM', 'Narayani Youth Tech', 'Full-day hands-on concept refinement workshop using Gemini AI and local domain mentors.', 31, 1]
  ];
  for (const e of events) {
    insertEvent.run(...e, now.toISOString());
  }

  // Seed Probable Places to Meet Up in Nepal
  const insertPlace = db.prepare(`
    INSERT INTO meetup_places (name, place_type, city, area, best_for, best_times, description, vibe_tags)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const places = [
    [
      'Jhamsikhel Startup & Tech Café Strip',
      'Founder Café District',
      'Lalitpur',
      'Jhamsikhel / Sanepa',
      'Meeting tech co-founders, UI/UX designers & remote engineers',
      'Weekdays 2 PM - 6 PM, Saturday mornings',
      'Lalitpur’s densest concentration of indie cafes, remote developers, and angel coffee chats. Ideal for informal 1-on-1 idea validation.',
      JSON.stringify(['Co-founders', 'Tech Talent', 'Casual Coffee'])
    ],
    [
      'Pulchowk Engineering & Innovation Courtyard',
      'University & Maker Hub',
      'Lalitpur',
      'Pulchowk Campus Vicinity',
      'Finding AI/ML engineers, hardware prototypers & hackathon teams',
      'Tue-Thu afternoons, Weekend hackathons',
      'Vibrant ecosystem around IOE Pulchowk where student robotics teams, AI researchers, and early-stage technical founders gather.',
      JSON.stringify(['Engineers', 'Hardware', 'AI Builders'])
    ],
    [
      'Durbar Marg & Kamaladi Venture Lounges',
      'Coworking & Investor Hub',
      'Kathmandu',
      'Durbar Marg / Hattisar',
      'Pitching angel syndicates, FinTech mentors & corporate partners',
      'Mon-Fri 10 AM - 5 PM',
      'Central business district coworking hubs and incubator offices frequented by Nepali diaspora angels, VC scouts, and B2B founders.',
      JSON.stringify(['Investors', 'FinTech', 'B2B Mentors'])
    ],
    [
      'Pokhara Lakeside Nomad & Founders Hub',
      'Coworking & Community Space',
      'Pokhara',
      'Lakeside Street 6-14',
      'Tourism tech, remote SaaS builders & lifestyle/sustainability startups',
      'Wed-Sat 11 AM - 5 PM',
      'Relaxed lakeside workspaces bringing together Pokhara entrepreneurs, visiting diaspora technologists, and eco-tourism innovators.',
      JSON.stringify(['TourismTech', 'Remote SaaS', 'Diaspora'])
    ],
    [
      'Biratnagar Chamber & Eastern Innovation Desk',
      'Incubator & Trade Hub',
      'Biratnagar',
      'Traffic Chowk / Main Road',
      'Manufacturing, logistics, cross-border trade & AgriTech ventures',
      'Sun-Thu 11 AM - 4 PM',
      'Active commercial network where traditional industrialists meet young Koshi Province entrepreneurs pitching supply-chain modernization.',
      JSON.stringify(['Supply Chain', 'AgriTech', 'Industry'])
    ],
    [
      'Bharatpur Chitwan Founders Commons',
      'Community Coworking',
      'Bharatpur',
      'Narayangarh / Chaubiskothi',
      'Agri-business, EduTech & central-Nepal youth founders',
      'Fri-Sat 1 PM - 6 PM',
      'Accessible central hub connecting Kathmandu, Pokhara, and Terai agricultural entrepreneurs for weekend ideation circles.',
      JSON.stringify(['Central Nepal', 'Youth Founders', 'AgriBusiness'])
    ]
  ];
  for (const p of places) {
    insertPlace.run(...p);
  }
}

module.exports = { getDb };
