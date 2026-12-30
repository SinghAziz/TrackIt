# Search and AI discoverability

Production origin: https://trackit.harazizsingh.com

## Implementation

- Route metadata and product facts live in `src/lib/seo.ts`.
- All five routes (`/`, `/dashboard`, `/assignments`, `/assistant`, `/about`) are prerendered at build time using TanStack Start's `prerender` option. Each route returns HTML with its heading and content without JavaScript; saved browser-local assignments are never baked into that HTML.
- Public pages include canonical URLs and social cards. The homepage includes linked WebSite, WebApplication, and FAQPage JSON-LD; each public route includes a self-referencing WebPage JSON-LD.
- The homepage FAQ is visible to visitors and generated from the same facts as its FAQPage schema.
- Each application route declares its own robots directive; the shared root layout does not emit a conflicting `noindex` tag. All current routes are public browser-only pages and are eligible for indexing. Unknown URLs return a non-indexable 404 response (meta tag and `X-Robots-Tag`).
- `public/robots.txt` permits crawling, including of noindex pages so crawlers can read that directive. This does not change authentication or authorize access to private data.
- `public/sitemap.xml` lists all public routes. Update it when those routes change. URL fragments are not separate pages.
- `public/social-card.png` is a static 1200 × 630 preview image.
- `public/llms.txt` is a short plain-text summary for AI crawlers and readers. Google Search does not need it.

## Verification and maintenance

After deployment, check page source for canonical URLs and parse the JSON-LD, fetch `/robots.txt` and `/sitemap.xml`, and verify each public route has an indexable robots directive. Run `npm run build && npm run check:seo` locally to verify prerendered output, and `npm run check:seo -- --url https://trackit.harazizsingh.com` after deployment. Check structured data with Schema.org Validator; Google only supports some schema types as rich results, and FAQ rich results have restricted eligibility.

Submit the sitemap in Google Search Console and Bing Webmaster Tools using the site owner's accounts. Inspect the indexed homepage and check hosting/CDN crawler rules; repository changes cannot override a CDN block. Track organic visits, AI referrals, and conversions where analytics are already available. Revisit content and sample AI-search citations quarterly. A third-party audit score does not establish actual citation visibility, and indexing or citations are not guaranteed.

Keep product descriptions factual. Do not add invented reviews, prices, credentials, or automatic freshness dates. Preserve the existing app logic and Lovable integration. AI search bots and AI training bots serve different purposes; these changes do not add any special training permissions.

## Validation for this change

Production build and TypeScript checks pass before and after the changes. ESLint passes for all changed TypeScript files. All 8 existing tests pass. Browser smoke check: assignments load and the add-assignment dialog opens and cancels successfully.

Local HTTP checks verify one canonical URL, one robots meta tag, one H1 on each public page, valid JSON-LD, visible FAQ/schema agreement, public-only sitemap URLs, crawler configuration, social image delivery, and non-indexable 404 responses. The automated guard (`scripts/check-seo.mjs`, Node built-ins only) checks the same rules against build output or a deployed origin, and prerendered HTML is verified for each of the five routes.

The repository-wide baseline lint already fails with Prettier CRLF formatting errors and 14 warnings. This change does not attempt an unrelated whole-project formatting cleanup.

These checks verify the local application, not production deployment, indexing, or AI citations. Merge and deploy the branch before performing the live-site checks above.
