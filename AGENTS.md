<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Application architecture
- Keep the demo browser-only with a shared tracker provider and validated local-storage assignments; this preserves a zero-backend portfolio experience.
- Use a synchronous AssignmentAgent adapter for rule-based behavior, separate from the chat surface; a future Python integration can replace this boundary without claiming current LLM inference.
- Keep separate home, dashboard, assignment, assistant, and about routes inside one shared shell; each page has independent metadata and navigation.
- Compose chat with AI Elements primitives, and style all visual roles through global semantic tokens; this keeps the interface consistent and reusable.

# AGENTS.md: TrackIt

## 1. Project

TrackIt is a browser-based assignment tracker for students and a portfolio demo. No accounts, no backend, no cloud sync.

- Stack: React, TypeScript, TanStack Start (file-based routing), Vite, Tailwind CSS, shadcn/Radix UI
- Production origin: `https://trackit.harazizsingh.com`

| Route | Purpose | Index |
|---|---|---|
| `/` | project home | yes |
| `/dashboard` | assignment summary | yes |
| `/assignments` | add, edit, filter, complete, delete, reset | yes |
| `/assistant` | Study Copilot | yes |
| `/about` | project explanation | yes |

Commands: `npm install`, `npm run dev`, `npm test`, `npm run lint`, `npm run build`.

## 2. Project rules (always apply)

1. Data stays in the browser. Never imply cloud sync, server storage or reminders.
2. The Study Copilot is **rule-based**, not a live AI model. Never describe it as an LLM or "AI-powered" in copy, metadata or structured data.
3. Python, Microsoft Foundry Local and Qwen belong to a separate companion project. Do not present them as part of this website.
4. Keep shared state in `src/components/tracker/store.tsx`, domain logic in `src/lib/assignments.ts` and `src/lib/demo-agent.ts`, and the chat UI separate from the decision logic.
5. Never hand-edit `src/routeTree.gen.ts`.
6. Do not change the storage key `agentic-assignments-v1` or the saved data format.
7. Use existing UI components and the tokens in `src/styles.css`.

## 3. Task: SEO and AI discoverability

Make every route crawlable, indexable and understandable without JavaScript.

**Constraints**
- No changes to design, headings, visible copy or behaviour without approval.
- No new dependencies without approval.
- Never invent ratings, reviews, user numbers, awards or features.
- No hidden text, keyword stuffing or bot-only content.

## 4. Step 0: diagnose before editing

Search Console has reported **Blocked by robots.txt** on a site of the owner's. Confirm whether it is this one, and find causes before adding anything.

1. Find every source of crawl rules: `public/robots.txt`, any `robots` server route in `src/routes/`, build scripts, host config (`vercel.json`, `netlify.toml`, `wrangler.*`, `_headers`), and any `X-Robots-Tag` or `robots` meta.
2. Fetch `https://trackit.harazizsingh.com/robots.txt` and record the status and full body. It may differ from the repo (host or CDN injected rules).
3. Ask the owner for the blocked URLs from the indexing report. Do not guess them.
4. For each blocked URL, name the rule that blocks it and say whether the block is intended.
5. Run lint, test and build. Record existing failures.
6. Check the build output: does each route have HTML containing its heading and text? Read `vite.config.ts` and the installed TanStack Start version (it may be wrapped by a preset) before changing config.

Report findings in a short table, then continue.

## 5. Indexing safety rules (never break these)

1. Production `robots.txt` has **no `Disallow` lines**. Adding one needs owner approval.
2. Exactly one source of `robots.txt`: a static file or a route, never both.
3. Never block CSS, JS, images or fonts. Google needs them to render pages.
4. Never use `robots.txt` to keep a page out of search. Use `noindex`, and leave the page crawlable so the tag can be read.
5. No `noindex` (meta or header) on the five routes above.
6. Preview and staging deployments may send `X-Robots-Tag: noindex`, decided by environment. The default must never put it on production.
7. `robots.txt` must return 200 as plain text. It must never return a server error or the app's HTML.
8. Every sitemap URL returns 200 directly (no redirect), is indexable and matches its canonical exactly.
9. Each route sets its **own** canonical. Never put a single canonical in `__root.tsx`, which would point pages at the wrong URL.
10. One URL form: HTTPS, one host, no trailing slash except `/`. Other forms redirect to it.

## 6. Implementation

**P0. Prerender all five routes** using TanStack Start's `prerender` option. Do not add a custom renderer.
- No `window`, `document` or `localStorage` access during render. The provider reads storage after mount.
- The first client render must match the server HTML (no hydration warnings). Watch date-dependent text such as "due in 2 days": compute it after mount.
- Saved assignments must never be baked into HTML. Sample data may appear if the page already shows it on first visit.

**P1. Metadata** with each route's `head()`:
- Unique `title` and description that describe what that page really does
- Self-referencing absolute canonical
- Open Graph and Twitter tags, with an existing image at an absolute URL (report if there is none)
- `<html lang="en">`
- Keep the origin in one constant, for example `src/lib/seo.ts`

**P2. Structured data**: JSON-LD `WebSite` and `WebApplication` (`applicationCategory: "EducationalApplication"`) on `/` only. No `offers`, `aggregateRating` or `review`.

**P3. `robots.txt`**:

```
User-agent: *
Allow: /

Sitemap: https://trackit.harazizsingh.com/sitemap.xml
```

This allows search and AI crawlers. Do not add per-bot groups.

**P4. Sitemap**: the five canonical URLs. Use TanStack Start's built-in sitemap or one static file, not both. Add `lastmod` only if it is accurate.

**P5. Internal links**: all five routes reachable through real `<a href>` links (router `Link`). Report gaps.

**P6. 404**: unknown URLs return status 404 with `noindex`, not the home page with 200.

**P7. `public/llms.txt`** (optional, low priority): short summary, route links, browser-only storage, rule-based assistant. Google Search does not need it.

## 7. Automated guard

Create `scripts/check-seo.mjs` using only Node built-ins, and add `"check:seo"` to `package.json`. By default it checks the build output; with `--url <origin>` it checks a deployed site. It exits non-zero if:

- `robots.txt` is missing, contains a non-empty `Disallow`, or lacks the sitemap line
- the sitemap does not list exactly the five routes
- a route has no HTML, no `<h1>`, a `noindex`, or a missing or wrong canonical
- two routes share a title or description
- `<SITE_ORIGIN>`, `localhost` or a preview hostname appears in the output
- in `--url` mode: any route or file is not a direct 200, or sends `X-Robots-Tag: noindex`

Test the guard: temporarily add `Disallow: /about`, confirm it fails, then revert.

## 8. Done means

- `npm test`, `npm run lint`, `npm run build` and `npm run check:seo` pass, or only earlier failures remain
- All five routes work on direct load and client navigation, with no console errors
- Saved assignments survive a reload
- Final report lists files changed, cause of the block (or "not determined"), checks run and not run, and open questions

Do not push or deploy.

## 9. Owner checklist after deploy (manual)

1. Run `npm run check:seo -- --url https://trackit.harazizsingh.com`.
2. If the site uses Cloudflare or a similar CDN, check that managed robots.txt or bot blocking is not overriding yours.
3. Search Console → Settings → robots.txt report: confirm the new file was fetched, and request a recrawl if it is stale.
4. URL Inspection → test each live URL → Request indexing.
5. Submit the sitemap.
6. Open the "Blocked by robots.txt" issue → **Validate fix**. Validation can take weeks.
7. Recheck the report. "Crawled - currently not indexed" is a different issue, usually about page value or duplication, and robots.txt changes will not fix it.
