# Nepal Venture

**Ideas deserve a way forward.**

Nepal Venture is a founder-focused platform for turning early-stage ideas into clearer, better-evaluated ventures. It brings structured venture submissions, AI-assisted assessment, investor discovery, founder refinement, delayed review reports, and startup-community discovery into one place.

## What it includes

- **Structured venture submissions:** founder and location details, sector, stage, funding ask in NPR, problem, solution, market sizing, business model, and expected benefit to Nepal.
- **Gemini-assisted evaluation:** weighted scoring across market size (25), benefit to Nepal (25), case fit (20), business model (15), and execution readiness (15). A heuristic preview is available when Gemini credentials are not configured.
- **Fund Panel:** ranked venture listings, filters, detailed case views, funding pledges, and panel feedback.
- **Venture Studio:** an interactive Gemini mentor to challenge assumptions and refine venture concepts.
- **Delayed deep review:** persistent SQLite jobs schedule a deeper concept review 2–4 days after submission, including a strategic wedge, market analysis, 90-day roadmap, and potential Nepali partners. Reports are sent through Gmail SMTP when configured, with an in-app outbox preview.
- **Startup ecosystem:** event listings, RSVP and event posting, plus curated coworking, university, and founder meetup locations.

## Technology

- Node.js 22.5+ (uses built-in `node:sqlite`)
- Native `node:http`, `node:tls`, and `fetch`
- SQLite
- HTML, CSS, and vanilla JavaScript
- Google Gemini Interactions API
- Gmail SMTP

## Run locally

1. Install Node.js 22.5 or newer.
2. Copy `.env.example` to `.env`.
3. Add `GEMINI_API_KEY` and Gmail credentials if you want live AI and email delivery. The app can run in heuristic preview mode without them.
4. Install and start:

   ```bash
   npm install
   npm start
   ```

5. Open <http://127.0.0.1:3000>.

Run the smoke tests with:

```bash
npm test
```

## Configuration

See `.env.example` for available settings. Keep real API keys and Gmail app passwords in `.env`; never commit that file or expose credentials in browser code.

## Notes

- Scores are decision-support signals, not guarantees of investment performance or business success.
- Event and meetup information should be verified with organizers before attending.
- The delayed review scheduler runs within the application process; deploy it on a persistent service with durable storage so scheduled jobs can execute reliably.
