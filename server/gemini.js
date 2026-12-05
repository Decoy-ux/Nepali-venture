const { getConfig } = require('./env');

const EVALUATION_SCHEMA = {
  type: 'object',
  properties: {
    score_market: { type: 'number', description: 'Score 0-25 for Nepal + global/diaspora market size' },
    score_nepal_benefit: { type: 'number', description: 'Score 0-25 for probable economic/social benefit to Nepal' },
    score_case_fit: { type: 'number', description: 'Score 0-20 for problem-solution fit & case strength' },
    score_business_model: { type: 'number', description: 'Score 0-15 for revenue & defensibility' },
    score_readiness: { type: 'number', description: 'Score 0-15 for stage & execution readiness' },
    ai_verdict: {
      type: 'string',
      enum: ['High-Conviction Fundable', 'Promising Venture', 'Needs Refinement', 'Early Concept']
    },
    ai_summary: { type: 'string' },
    ai_market_analysis: { type: 'string' },
    ai_benefit_analysis: { type: 'string' },
    ai_strengths: { type: 'array', items: { type: 'string' } },
    ai_risks: { type: 'array', items: { type: 'string' } }
  },
  required: [
    'score_market', 'score_nepal_benefit', 'score_case_fit', 'score_business_model',
    'score_readiness', 'ai_verdict', 'ai_summary', 'ai_market_analysis',
    'ai_benefit_analysis', 'ai_strengths', 'ai_risks'
  ]
};

const DEEP_REFINE_SCHEMA = {
  type: 'object',
  properties: {
    refined_concept: { type: 'string' },
    market_deep_dive: { type: 'string' },
    benefit_amplification: { type: 'string' },
    roadmap_90_days: { type: 'array', items: { type: 'string' } },
    recommended_partners: { type: 'array', items: { type: 'string' } },
    fundability_score_projected: { type: 'number' }
  },
  required: [
    'refined_concept', 'market_deep_dive', 'benefit_amplification',
    'roadmap_90_days', 'recommended_partners', 'fundability_score_projected'
  ]
};

function extractInteractionText(interaction) {
  if (typeof interaction?.output_text === 'string' && interaction.output_text) {
    return interaction.output_text;
  }
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const parts = [];
  for (const step of steps) {
    if (step?.type !== 'model_output') continue;
    const content = Array.isArray(step.content) ? step.content : [];
    for (const block of content) {
      if (block?.type === 'text' && typeof block.text === 'string') {
        parts.push(block.text);
      }
    }
  }
  return parts.join('');
}

async function callGemini(prompt, { systemInstruction, responseSchema = null } = {}) {
  const { geminiApiKey, geminiModel } = getConfig();
  if (!geminiApiKey) {
    return { ok: false, reason: 'missing_api_key' };
  }

  const body = {
    model: geminiModel || 'gemini-4-hydrogen',
    input: prompt,
    store: false
  };
  if (systemInstruction) {
    body.system_instruction = systemInstruction;
  }
  if (responseSchema) {
    body.response_format = {
      type: 'text',
      mime_type: 'application/json',
      schema: responseSchema
    };
  }

  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': geminiApiKey,
        'Api-Revision': '2026-05-20'
      },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, reason: `api_error_${res.status}`, detail: errText.slice(0, 300) };
    }
    const data = await res.json();
    const text = extractInteractionText(data);
    if (!text) {
      return { ok: false, reason: 'empty_response' };
    }
    if (responseSchema) {
      const cleaned = text.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      return { ok: true, data: JSON.parse(cleaned) };
    }
    return { ok: true, text };
  } catch (err) {
    return { ok: false, reason: 'network_error', detail: err.message };
  }
}

function clamp(num, min, max) {
  return Math.max(min, Math.min(max, Number(num) || 0));
}

function heuristicEvaluate(idea) {
  const combined = `${idea.problem_statement} ${idea.solution_summary} ${idea.target_market_size} ${idea.business_model} ${idea.nepal_benefit} ${idea.traction_notes || ''}`.toLowerCase();

  let scoreMarket = 13.5;
  if (/billion|crore|million|tam|sam|export|remittance|diaspora|b2b|nationwide|77 districts/.test(combined)) scoreMarket += 5.5;
  if (idea.target_market_size.length > 90) scoreMarket += 2.5;
  if (/(saas|fintech|agritech|energy|hydro|export)/.test((idea.sector || '').toLowerCase())) scoreMarket += 1.5;

  let scoreBenefit = 14.0;
  if (/farmer|rural|jobs|employment|import|export|solar|clean|health|education|woman|youth|palika|municipality|remote/.test(combined)) scoreBenefit += 6.5;
  if (idea.nepal_benefit.length > 90) scoreBenefit += 2.5;

  let scoreCase = 12.0;
  if (idea.problem_statement.length > 80 && idea.solution_summary.length > 80) scoreCase += 4.5;
  if (/pilot|loi|survey|tested|prototype|users|customers/.test(combined)) scoreCase += 2.0;

  let scoreModel = 9.0;
  if (/subscription|commission|fee|saas|margin|b2b|pay-per|licensing/.test(combined)) scoreModel += 3.5;
  if (idea.business_model.length > 60) scoreModel += 1.5;

  let scoreReadiness = 7.5;
  if (idea.stage === 'Revenue') scoreReadiness += 6.0;
  else if (idea.stage === 'MVP') scoreReadiness += 4.5;
  else if (idea.stage === 'Prototype') scoreReadiness += 2.5;
  if (Number(idea.team_size) >= 2) scoreReadiness += 1.5;

  scoreMarket = Number(clamp(scoreMarket, 8, 25).toFixed(1));
  scoreBenefit = Number(clamp(scoreBenefit, 8, 25).toFixed(1));
  scoreCase = Number(clamp(scoreCase, 7, 20).toFixed(1));
  scoreModel = Number(clamp(scoreModel, 5, 15).toFixed(1));
  scoreReadiness = Number(clamp(scoreReadiness, 5, 15).toFixed(1));
  const scoreTotal = Number((scoreMarket + scoreBenefit + scoreCase + scoreModel + scoreReadiness).toFixed(1));

  let verdict = 'Early Concept';
  if (scoreTotal >= 84) verdict = 'High-Conviction Fundable';
  else if (scoreTotal >= 72) verdict = 'Promising Venture';
  else if (scoreTotal >= 60) verdict = 'Needs Refinement';

  return {
    score_total: scoreTotal,
    score_market: scoreMarket,
    score_nepal_benefit: scoreBenefit,
    score_case_fit: scoreCase,
    score_business_model: scoreModel,
    score_readiness: scoreReadiness,
    ai_verdict: verdict,
    ai_summary: `Heuristic Preview Evaluation for "${idea.title}": Targets ${idea.sector} from ${idea.city}, ${idea.province} with a ${idea.stage} stage profile. Add GEMINI_API_KEY in .env for live Gemini 4 Hydrogen evaluation.`,
    ai_market_analysis: `Evaluated market framing (${idea.target_market_size.slice(0, 140)}...). Clearer bottom-up unit pricing and Nepal TAM/SAM segmentation will boost panel conviction.`,
    ai_benefit_analysis: `Strong alignment with Nepal priorities in ${idea.sector}: ${idea.nepal_benefit.slice(0, 140)}...`,
    ai_strengths: [
      `Clear Nepal-specific problem framing in ${idea.sector}`,
      `Structured revenue hypothesis (${idea.stage} stage, team of ${idea.team_size})`
    ],
    ai_risks: [
      'Quantify customer acquisition cost (CAC) across Nepali cities/districts',
      'Validate regulatory, logistics, or payment settlement friction early'
    ],
    ai_source: 'heuristic'
  };
}

async function evaluateIdeaWithGemini(idea) {
  const systemInstruction = `You are the Lead Investment & Impact Evaluator on the "Nepal Venture" Venture Fund Panel.
You evaluate Nepalese startup and social-enterprise ideas strictly on:
1. Case Strength & Problem-Solution Fit (0-20)
2. Market Size in Nepal + Diaspora/Export Potential (0-25)
3. Probable Benefit to Nepal (jobs, rural inclusion, import substitution, exports, sustainability) (0-25)
4. Business Model & Defensibility (0-15)
5. Execution Readiness & Traction (0-15)
Be realistic, constructive, and specific to Nepal's economy, geography, regulations (NRB, Palikas, customs, digital payments like eSewa/Khalti/ConnectIPS), and talent.`;

  const prompt = `Evaluate this structured idea submission and return JSON matching the schema:

IDEA SUBMISSION:
Title: ${idea.title}
Tagline: ${idea.tagline}
Location: ${idea.city}, ${idea.province}
Sector: ${idea.sector}
Stage: ${idea.stage} | Team Size: ${idea.team_size} | Funding Ask: NPR ${idea.funding_needed_npr}
Problem Statement: ${idea.problem_statement}
Solution: ${idea.solution_summary}
Target Market Size: ${idea.target_market_size}
Business Model: ${idea.business_model}
Probable Benefit to Nepal: ${idea.nepal_benefit}
Traction Notes: ${idea.traction_notes || 'None yet'}`;

  const result = await callGemini(prompt, { systemInstruction, responseSchema: EVALUATION_SCHEMA });
  if (!result.ok) {
    return heuristicEvaluate(idea);
  }

  const d = result.data;
  const scoreMarket = Number(clamp(d.score_market, 0, 25).toFixed(1));
  const scoreBenefit = Number(clamp(d.score_nepal_benefit, 0, 25).toFixed(1));
  const scoreCase = Number(clamp(d.score_case_fit, 0, 20).toFixed(1));
  const scoreModel = Number(clamp(d.score_business_model, 0, 15).toFixed(1));
  const scoreReadiness = Number(clamp(d.score_readiness, 0, 15).toFixed(1));
  const scoreTotal = Number((scoreMarket + scoreBenefit + scoreCase + scoreModel + scoreReadiness).toFixed(1));

  return {
    score_total: scoreTotal,
    score_market: scoreMarket,
    score_nepal_benefit: scoreBenefit,
    score_case_fit: scoreCase,
    score_business_model: scoreModel,
    score_readiness: scoreReadiness,
    ai_verdict: d.ai_verdict || (scoreTotal >= 82 ? 'High-Conviction Fundable' : 'Promising Venture'),
    ai_summary: d.ai_summary || '',
    ai_market_analysis: d.ai_market_analysis || '',
    ai_benefit_analysis: d.ai_benefit_analysis || '',
    ai_strengths: Array.isArray(d.ai_strengths) ? d.ai_strengths : [],
    ai_risks: Array.isArray(d.ai_risks) ? d.ai_risks : [],
    ai_source: 'gemini'
  };
}

function heuristicDeepRefine(idea) {
  const projected = Math.min(96, Math.round((idea.score_total || 72) + 7));
  return {
    refined_concept: `Focus "${idea.title}" on a narrow beachhead in ${idea.city} (${idea.province}) first: package a clear paid pilot for 10–15 anchor customers before expanding nationally. Simplify onboarding for Nepali mobile/QR workflows (eSewa/Khalti/ConnectIPS) and publish transparent ROI metrics.`,
    market_deep_dive: `Your stated market ("${idea.target_market_size.slice(0, 110)}...") becomes much stronger for the Fund Panel when broken into: (1) Beachhead customers reachable in 6 months in ${idea.province}, (2) Urban hub expansion (Kathmandu Valley + Pokhara + Biratnagar), and (3) Export or diaspora monetization.`,
    benefit_amplification: `To maximize measurable benefit to Nepal: track jobs created, local NPR retained or foreign exchange earned, and rural/women inclusion metrics quarterly so impact funds and provincial grants can co-invest.`,
    roadmap_90_days: [
      `Days 1–30: Interview 20 target buyers in ${idea.city} and secure 3 written pilot commitments.`,
      'Days 31–60: Build/ship the minimum workflow solving the highest-pain step and test unit pricing.',
      'Days 61–90: Present validated unit economics and retention data back to the Nepal Venture Fund Panel.'
    ],
    recommended_partners: [
      `${idea.province} Chamber of Commerce & Industry`,
      'Nepal Innovation & Startup Incubator Networks',
      `${idea.sector} Local Guilds & Academic Labs (e.g. IOE / KU)`
    ],
    fundability_score_projected: projected,
    source: 'heuristic'
  };
}

async function deepRefineIdeaWithGemini(idea) {
  const systemInstruction = `You are Gemini Deep Venture Analyst for Nepal Venture.
After 2-4 days of thorough reflection on a founder's concept, you write a deeply actionable refinement memo that helps the Nepalese founder sharpen their concept, expand market clarity, maximize Nepal impact, and become more fundable for the Nepal Venture Fund Panel.`;

  const prompt = `Produce a deep 2-4 day concept refinement report matching the JSON schema.

IDEA DETAILS:
Title: ${idea.title}
Tagline: ${idea.tagline}
Founder: ${idea.founder_name} (${idea.city}, ${idea.province})
Sector: ${idea.sector} | Stage: ${idea.stage} | Score so far: ${idea.score_total}/100
Problem: ${idea.problem_statement}
Solution: ${idea.solution_summary}
Market Size: ${idea.target_market_size}
Business Model: ${idea.business_model}
Nepal Benefit: ${idea.nepal_benefit}
Initial AI Summary: ${idea.ai_summary}`;

  const result = await callGemini(prompt, { systemInstruction, responseSchema: DEEP_REFINE_SCHEMA });
  if (!result.ok) {
    return heuristicDeepRefine(idea);
  }
  const d = result.data;
  return {
    refined_concept: d.refined_concept || '',
    market_deep_dive: d.market_deep_dive || '',
    benefit_amplification: d.benefit_amplification || '',
    roadmap_90_days: Array.isArray(d.roadmap_90_days) ? d.roadmap_90_days : [],
    recommended_partners: Array.isArray(d.recommended_partners) ? d.recommended_partners : [],
    fundability_score_projected: clamp(d.fundability_score_projected || idea.score_total + 5, 50, 99),
    source: 'gemini'
  };
}

async function ideateWithGemini(idea, history, userMessage) {
  const systemInstruction = `You are Nepal Venture Mentor (powered by Gemini), an encouraging, sharp Nepali startup & venture mentor.
Help the founder brainstorm, refine their concept, estimate Nepal TAM/SAM in NPR, design a business model, find probable co-founders/meetups in Nepal, and prepare for the Fund Panel.
Keep responses structured, practical, concise, and tailored to Nepal.`;

  const contextBlock = idea
    ? `CURRENT IDEA CONTEXT:
Title: ${idea.title} (${idea.sector}, ${idea.city}, ${idea.province}, Stage: ${idea.stage}, Current Score: ${idea.score_total}/100)
Problem: ${idea.problem_statement}
Solution: ${idea.solution_summary}
Market Size: ${idea.target_market_size}
Business Model: ${idea.business_model}
Benefit to Nepal: ${idea.nepal_benefit}\n\n`
    : 'GENERAL IDEATION SESSION (No specific submitted idea attached yet).\n\n';

  const convoText = (history || [])
    .slice(-8)
    .map(m => `${m.role === 'user' ? 'Founder' : 'Nepal Venture Mentor'}: ${m.content}`)
    .join('\n');

  const prompt = `${contextBlock}${convoText ? `RECENT CONVERSATION:\n${convoText}\n\n` : ''}Founder: ${userMessage}\n\nProvide clear, actionable guidance, including 2-3 specific next questions or improvements they can apply directly to their pitch.`;

  const result = await callGemini(prompt, { systemInstruction });
  if (result.ok) {
    return { reply: result.text, source: 'gemini' };
  }

  const titleLabel = idea ? `"${idea.title}"` : 'your Nepal venture idea';
  const cityLabel = idea ? idea.city : 'Kathmandu / Pokhara';
  return {
    reply: `Here is a structured venture mentorship breakdown for ${titleLabel} (Heuristic Mentor Mode — add GEMINI_API_KEY in .env for live Gemini):

1. **Sharpen the Wedge in ${cityLabel}**: Narrow down to your first 25 paying users or B2B pilot partners. Who feels this pain every single week?
2. **Strengthen Market Sizing (NPR)**: Frame both Bottom-Up SAM (Number of target buyers in Nepal × Annual Price in NPR) and Export/Diaspora upside if applicable.
3. **Boost Probable Benefit to Nepal**: Highlight measurable outcomes—jobs created, import substitution, digital inclusion, or rural income uplift—because the Fund Panel weights Nepal Benefit at 25%.
4. **Next Step to Ideate**: Reply with which section you want to rewrite (*Problem*, *Market Size*, *Business Model*, or *90-Day Pilot*) and I will help craft a tighter version!`,
    source: 'heuristic'
  };
}

module.exports = {
  evaluateIdeaWithGemini,
  deepRefineIdeaWithGemini,
  ideateWithGemini
};
