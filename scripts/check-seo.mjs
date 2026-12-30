#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const ROUTES = ["/", "/dashboard", "/assignments", "/assistant", "/about"];
const PUBLIC_DIR_CANDIDATES = [".output/public", "dist/client", "dist"];
const FORBIDDEN_PATTERNS = [
  { label: "<SITE_ORIGIN>", pattern: /<SITE_ORIGIN>/ },
  { label: "localhost", pattern: /localhost/i },
  { label: "127.0.0.1", pattern: /127\.0\.0\.1/ },
  { label: ".lovable.app", pattern: /\.lovable\.app\b/i },
  { label: ".lovableproject.com", pattern: /\.lovableproject\.com\b/i },
  { label: ".lovable.dev", pattern: /\.lovable\.dev\b/i },
];

const failures = [];
const addFailure = (message) => failures.push(message);

function normalizeOrigin(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    addFailure(`Invalid URL: ${raw}`);
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    addFailure(`URL must be http(s): ${raw}`);
    return null;
  }
  return url.origin;
}

function readProductionOrigin() {
  const source = readFileSync(
    path.join(process.cwd(), "src/lib/seo.ts"),
    "utf8",
  );
  const match = source.match(/origin:\s*["'`](https?:\/\/[^"'`]+)["'`]/);
  if (!match) {
    addFailure("Could not read the production origin from src/lib/seo.ts");
    return null;
  }
  return normalizeOrigin(match[1]);
}

function canonicalFor(origin, route) {
  return route === "/" ? `${origin}/` : `${origin}${route}`;
}

function decodeEntities(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, code) =>
      String.fromCodePoint(parseInt(code, 16)),
    )
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
}

function getAttribute(tag, name) {
  const re = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + "`" + `]+))`,
    "i",
  );
  const match = tag.match(re);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

function getTitle(html) {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? decodeEntities(match[1].trim()) : "";
}

function getMetaContent(html, name) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if ((getAttribute(tag, "name") ?? "").toLowerCase() === name) {
      const content = getAttribute(tag, "content");
      if (content !== undefined) return decodeEntities(content.trim());
    }
  }
  return "";
}

function getCanonicals(html) {
  const canonicals = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = (getAttribute(tag, "rel") ?? "").toLowerCase().split(/\s+/);
    if (!rel.includes("canonical")) continue;
    const href = getAttribute(tag, "href");
    if (href !== undefined) canonicals.push(href);
  }
  return canonicals;
}

function hasNoindexMeta(html) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = (getAttribute(tag, "name") ?? "").toLowerCase();
    if (name !== "robots" && name !== "googlebot") continue;
    const content = (getAttribute(tag, "content") ?? "").toLowerCase();
    if (content.includes("noindex")) return true;
  }
  return false;
}

function collectJsonNodes(value, nodes = []) {
  if (Array.isArray(value)) {
    for (const item of value) collectJsonNodes(item, nodes);
  } else if (value && typeof value === "object") {
    nodes.push(value);
    for (const child of Object.values(value)) collectJsonNodes(child, nodes);
  }
  return nodes;
}

function hasType(node, type) {
  const nodeType = node["@type"];
  return Array.isArray(nodeType) ? nodeType.includes(type) : nodeType === type;
}

function collectForbiddenJsonKeys(value, found, trail = "$") {
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      collectForbiddenJsonKeys(item, found, `${trail}[${index}]`),
    );
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      const nextTrail = `${trail}.${key}`;
      if (key === "offers" || key === "aggregateRating" || key === "review") {
        found.push(nextTrail);
      }
      collectForbiddenJsonKeys(child, found, nextTrail);
    }
  }
}

function checkForbiddenText(text, label) {
  for (const { label: name, pattern } of FORBIDDEN_PATTERNS) {
    if (pattern.test(text))
      addFailure(`${label}: contains forbidden value "${name}"`);
  }
}

function checkRouteHtml(route, html, origin, source) {
  const label = `${source} ${route}`;
  if (!html.trim()) {
    addFailure(`${label}: empty HTML`);
    return { title: "", description: "" };
  }
  if (!/<h1(?:\s|>)/i.test(html)) addFailure(`${label}: missing <h1>`);
  if (!/<html\b[^>]*\blang\s*=\s*["']en["']/i.test(html)) {
    addFailure(`${label}: missing <html lang="en">`);
  }
  if (hasNoindexMeta(html)) addFailure(`${label}: contains a noindex meta tag`);

  const canonicals = getCanonicals(html);
  const expectedCanonical = canonicalFor(origin, route);
  if (canonicals.length === 0) {
    addFailure(`${label}: missing canonical link`);
  } else if (canonicals.length > 1) {
    addFailure(`${label}: multiple canonical links (${canonicals.join(", ")})`);
  } else if (canonicals[0] !== expectedCanonical) {
    addFailure(
      `${label}: canonical is ${canonicals[0]}, expected ${expectedCanonical}`,
    );
  }

  checkForbiddenText(html, label);

  const jsonLd = [];
  const scriptRe =
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(scriptRe)) {
    try {
      jsonLd.push(JSON.parse(match[1]));
    } catch (error) {
      addFailure(`${label}: invalid JSON-LD (${error.message})`);
    }
  }
  const nodes = jsonLd.flatMap((value) => collectJsonNodes(value));
  const forbiddenKeys = [];
  for (const value of jsonLd) collectForbiddenJsonKeys(value, forbiddenKeys);
  if (forbiddenKeys.length > 0) {
    addFailure(
      `${label}: JSON-LD contains forbidden keys: ${forbiddenKeys.join(", ")}`,
    );
  }
  if (route === "/") {
    if (!nodes.some((node) => hasType(node, "WebSite"))) {
      addFailure(`${label}: missing WebSite structured data`);
    }
    const app = nodes.find((node) => hasType(node, "WebApplication"));
    if (!app) {
      addFailure(`${label}: missing WebApplication structured data`);
    } else if (app.applicationCategory !== "EducationalApplication") {
      addFailure(
        `${label}: WebApplication applicationCategory is ${JSON.stringify(app.applicationCategory)}, expected "EducationalApplication"`,
      );
    }
  } else if (
    nodes.some(
      (node) => hasType(node, "WebSite") || hasType(node, "WebApplication"),
    )
  ) {
    addFailure(
      `${label}: WebSite/WebApplication structured data must appear on / only`,
    );
  }

  const title = getTitle(html);
  const description = getMetaContent(html, "description");
  if (!title) addFailure(`${label}: missing <title>`);
  if (!description) addFailure(`${label}: missing meta description`);
  return { title, description };
}

function checkUniqueMetadata(results) {
  const titles = new Map();
  const descriptions = new Map();
  for (const [route, { title, description }] of Object.entries(results)) {
    if (title) {
      if (titles.has(title)) {
        addFailure(
          `Duplicate title shared by ${titles.get(title)} and ${route}: ${title}`,
        );
      } else {
        titles.set(title, route);
      }
    }
    if (description) {
      if (descriptions.has(description)) {
        addFailure(
          `Duplicate description shared by ${descriptions.get(description)} and ${route}: ${description}`,
        );
      } else {
        descriptions.set(description, route);
      }
    }
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function checkRobots(text, origin, source) {
  const label = `${source} robots.txt`;
  if (!text.trim()) {
    addFailure(`${label}: empty file`);
    return;
  }
  const disallow = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^Disallow\s*:\s*\S+/i.test(line));
  if (disallow.length > 0) {
    addFailure(`${label}: contains Disallow (${disallow.join("; ")})`);
  }
  const sitemapLine = new RegExp(
    `^\\s*Sitemap\\s*:\\s*${escapeRegExp(origin)}/sitemap\\.xml\\s*$`,
    "mi",
  );
  if (!sitemapLine.test(text)) {
    addFailure(`${label}: missing Sitemap line for ${origin}/sitemap.xml`);
  }
  const agents = [...text.matchAll(/^\s*User-agent\s*:\s*(.+?)\s*$/gim)].map(
    (match) => match[1].trim(),
  );
  if (agents.length !== 1 || agents[0] !== "*") {
    addFailure(
      `${label}: expected a single "User-agent: *" group, found ${JSON.stringify(agents)}`,
    );
  }
  checkForbiddenText(text, label);
}

function decodeXml(value) {
  return decodeEntities(value);
}

function checkSitemap(text, origin, source) {
  const label = `${source} sitemap.xml`;
  if (!/<urlset\b/i.test(text)) {
    addFailure(`${label}: not a urlset sitemap`);
    return;
  }
  const locs = [...text.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map(
    (match) => decodeXml(match[1].trim()),
  );
  const expected = ROUTES.map((route) => canonicalFor(origin, route));
  const expectedSet = new Set(expected);
  const locSet = new Set(locs);
  if (locs.length !== ROUTES.length || locSet.size !== ROUTES.length) {
    addFailure(
      `${label}: expected exactly ${ROUTES.length} unique URLs, found ${locs.length} (${locs.join(", ")})`,
    );
  }
  for (const url of expected) {
    if (!locSet.has(url)) addFailure(`${label}: missing URL ${url}`);
  }
  for (const url of locs) {
    if (!expectedSet.has(url)) addFailure(`${label}: unexpected URL ${url}`);
  }
  checkForbiddenText(text, label);
}

function routeFileCandidates(route) {
  if (route === "/") return ["index.html"];
  return [`${route.slice(1)}/index.html`, `${route.slice(1)}.html`];
}

function findPublicDir(dirArg) {
  if (dirArg) {
    const resolved = path.resolve(process.cwd(), dirArg);
    return existsSync(resolved) ? resolved : null;
  }
  for (const candidate of PUBLIC_DIR_CANDIDATES) {
    const resolved = path.resolve(process.cwd(), candidate);
    if (
      existsSync(path.join(resolved, "index.html")) &&
      existsSync(path.join(resolved, "robots.txt"))
    ) {
      return resolved;
    }
  }
  return null;
}

async function listHtmlFiles(dir) {
  const files = [];
  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && entry.name.endsWith(".html")) files.push(full);
    }
  }
  await walk(dir);
  return files;
}

async function checkBuildOutput(origin, dirArg) {
  const publicDir = findPublicDir(dirArg);
  if (!publicDir) {
    addFailure(
      `Build output not found${dirArg ? ` at ${dirArg}` : ` (looked in ${PUBLIC_DIR_CANDIDATES.join(", ")})`}. Run "npm run build" first.`,
    );
    return null;
  }
  const source = `build ${path.relative(process.cwd(), publicDir) || "."}`;
  console.log(`Checking ${source} for ${origin}`);

  const robots = await readFile(
    path.join(publicDir, "robots.txt"),
    "utf8",
  ).catch(() => null);
  if (robots === null) addFailure(`${source} robots.txt: missing file`);
  else checkRobots(robots, origin, source);

  const sitemap = await readFile(
    path.join(publicDir, "sitemap.xml"),
    "utf8",
  ).catch(() => null);
  if (sitemap === null) addFailure(`${source} sitemap.xml: missing file`);
  else checkSitemap(sitemap, origin, source);

  const results = {};
  for (const route of ROUTES) {
    let html = null;
    let file = null;
    for (const candidate of routeFileCandidates(route)) {
      const full = path.join(publicDir, candidate);
      if (!existsSync(full)) continue;
      file = candidate;
      html = await readFile(full, "utf8").catch(() => null);
      break;
    }
    if (html === null) {
      addFailure(`${source} ${route}: no prerendered HTML found`);
      continue;
    }
    results[route] = checkRouteHtml(route, html, origin, source);
    if (file !== routeFileCandidates(route)[0]) {
      addFailure(
        `${source} ${route}: expected ${routeFileCandidates(route)[0]}, found ${file}`,
      );
    }
  }
  checkUniqueMetadata(results);

  const allHtml = await listHtmlFiles(publicDir);
  for (const file of allHtml) {
    if (
      ROUTES.some((route) =>
        routeFileCandidates(route).some((candidate) =>
          file.endsWith(candidate),
        ),
      )
    ) {
      continue;
    }
    const html = await readFile(file, "utf8").catch(() => "");
    checkForbiddenText(html, `${source} ${path.relative(publicDir, file)}`);
  }
  return source;
}

async function fetchDirect(url, label) {
  let response;
  try {
    response = await fetch(url, {
      redirect: "manual",
      headers: { "user-agent": "TrackItSeoCheck/1.0" },
    });
  } catch (error) {
    addFailure(`${label}: fetch failed (${error.message})`);
    return null;
  }
  if (response.status !== 200) {
    const location = response.headers.get("location");
    addFailure(
      `${label}: expected direct 200, got ${response.status}${location ? ` -> ${location}` : ""}`,
    );
    return null;
  }
  return response;
}

async function checkLive(origin) {
  console.log(`Checking live site ${origin}`);

  const robotsResponse = await fetchDirect(
    `${origin}/robots.txt`,
    "live /robots.txt",
  );
  if (robotsResponse) {
    const contentType = robotsResponse.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("text/plain")) {
      addFailure(
        `live /robots.txt: expected text/plain, got ${contentType || "none"}`,
      );
    }
    checkRobots(await robotsResponse.text(), origin, "live");
  }

  const sitemapResponse = await fetchDirect(
    `${origin}/sitemap.xml`,
    "live /sitemap.xml",
  );
  if (sitemapResponse) {
    const contentType = sitemapResponse.headers.get("content-type") ?? "";
    if (!/xml/i.test(contentType)) {
      addFailure(
        `live /sitemap.xml: expected XML content-type, got ${contentType || "none"}`,
      );
    }
    checkSitemap(await sitemapResponse.text(), origin, "live");
  }

  const results = {};
  for (const route of ROUTES) {
    const url = canonicalFor(origin, route);
    const response = await fetchDirect(url, `live ${route}`);
    if (!response) continue;
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("text/html")) {
      addFailure(
        `live ${route}: expected HTML content-type, got ${contentType || "none"}`,
      );
    }
    const xRobotsTag = response.headers.get("x-robots-tag") ?? "";
    if (/noindex/i.test(xRobotsTag)) {
      addFailure(
        `live ${route}: X-Robots-Tag contains noindex (${xRobotsTag})`,
      );
    }
    results[route] = checkRouteHtml(
      route,
      await response.text(),
      origin,
      "live",
    );
  }
  checkUniqueMetadata(results);

  const missingUrl = `${origin}/__seo-check-missing-page__`;
  const missingResponse = await fetch(`${missingUrl}`, {
    redirect: "manual",
  }).catch((error) => {
    addFailure(`live unknown URL: fetch failed (${error.message})`);
    return null;
  });
  if (missingResponse) {
    if (missingResponse.status !== 404) {
      addFailure(
        `live unknown URL ${missingUrl}: expected 404, got ${missingResponse.status}`,
      );
    } else {
      const noindexHeader = /noindex/i.test(
        missingResponse.headers.get("x-robots-tag") ?? "",
      );
      const html = await missingResponse.text();
      if (!noindexHeader && !hasNoindexMeta(html)) {
        addFailure(
          "live unknown URL 404 response has no noindex meta or header",
        );
      }
    }
  }
}

function usage() {
  return [
    "Usage:",
    "  node scripts/check-seo.mjs [--dir <public-output-dir>]",
    "  node scripts/check-seo.mjs --url <origin>",
    "",
    "Without --url, checks the prerendered build output (default: .output/public).",
  ].join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  let urlMode = null;
  let dirArg = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--url") {
      const value = args[index + 1];
      if (!value) {
        console.error("Missing value for --url\n\n" + usage());
        process.exit(2);
      }
      urlMode = value;
      index += 1;
    } else if (arg === "--dir") {
      const value = args[index + 1];
      if (!value) {
        console.error("Missing value for --dir\n\n" + usage());
        process.exit(2);
      }
      dirArg = value;
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log(usage());
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}\n\n${usage()}`);
      process.exit(2);
    }
  }

  const origin = urlMode ? normalizeOrigin(urlMode) : readProductionOrigin();
  if (!origin) {
    for (const failure of failures) console.error(`FAIL ${failure}`);
    process.exit(1);
  }

  if (urlMode) {
    await checkLive(origin);
  } else {
    await checkBuildOutput(origin, dirArg);
  }

  if (failures.length > 0) {
    for (const failure of failures) console.error(`FAIL ${failure}`);
    console.error(`\nSEO check failed with ${failures.length} issue(s).`);
    process.exit(1);
  }
  console.log(`\nSEO check passed for ${ROUTES.length} routes.`);
}

await main();
