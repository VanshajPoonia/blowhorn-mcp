// SPDX-License-Identifier: Apache-2.0
"use strict";
/*
 * The tool tables and tool counts in the docs, rendered from
 * hosted/schemas/hosted-mcp-tools.json, the one place the hosted tool list,
 * each tool's scope and the Cloud version floors live.
 *
 * Each doc marks the regions it takes from the contract:
 *
 *   <!-- BEGIN GENERATED hosted-tools:<region> ... -->
 *   (written by scripts/generate.js; never edit by hand)
 *   <!-- END GENERATED hosted-tools:<region> -->
 *
 * `make generate` rewrites what is between the markers; `make check` fails
 * when it differs (check.js drift) and when the hand-written copy around the
 * regions states a tool count, or names a tool or scope the contract does not
 * serve (check.js facts, `handCopyProblems`).
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const CONTRACT_FILE = "hosted/schemas/hosted-mcp-tools.json";

/** The regions each doc carries, in the order they appear. */
const DOC_REGIONS = {
  "README.md": ["summary", "table"],
  "llms-install.md": ["summary"],
  "skills/blowhorn/SKILL.md": ["skill"],
  "hosted/README.md": ["floors"],
};

/** Tool-shaped names hand copy may use although no Cloud version serves them as a tool, each with its reason. */
const NOT_TOOLS = {
  updateMediaAsset: "README.md explains why it is not a hosted tool: changing retention can act as a delete",
  getConnectionsStatusSummary: "the Cloud function hosted/README.md names for blowhorn-mcp#70, not an MCP tool",
  runAt: "an input of createSchedule and updateSchedule (when a one-time schedule runs), not a tool",
};

/** Docs that describe the contract itself, so they may name its contract-only (served: false) operations. */
const CONTRACT_DOCS = new Set(["hosted/README.md"]);

const BEGIN = (region) => `<!-- BEGIN GENERATED hosted-tools:${region}: scripts/generate.js writes this from ${CONTRACT_FILE}; edit that file and run make generate -->`;
const END = (region) => `<!-- END GENERATED hosted-tools:${region} -->`;
const REGION_RE = /<!-- BEGIN GENERATED hosted-tools:([a-z-]+):[^>]*-->\n[\s\S]*?<!-- END GENERATED hosted-tools:\1 -->/g;

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];

/** `n` in words up to twenty, digits above, as house style writes counts. */
function words(n) {
  return n < WORDS.length ? WORDS[n] : String(n);
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const code = (s) => `\`${s}\``;

/** "a", "a and b", "a, b and c". */
function list(items) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function readContract(root = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(root, CONTRACT_FILE), "utf8"));
}

/** The operations `set` (a floor or belowFloor) lists, required or optional, in contract order. */
function opsIn(contract, set) {
  const listed = new Set([...set.required, ...set.optional]);
  return contract.operations.filter((o) => listed.has(o.name));
}

/** The highest floor production Cloud serves: the highest without `released: false`. Throws when there is none, so no doc claims an unreleased set. */
function liveFloor(contract) {
  const live = contract.floors.filter((f) => f.released !== false).at(-1);
  if (!live) throw new Error(`${CONTRACT_FILE}: no floor is released, so no tool can be documented as available`);
  return live;
}

/** The floor the next Cloud release carries (`released: false`, always the highest), or null. */
function nextFloor(contract) {
  const top = contract.floors.at(-1);
  return top?.released === false ? top : null;
}

/** The operations production serves at its newest recorded version (the live floor), in contract order: what the docs call available. */
function servedTools(contract) {
  return opsIn(contract, liveFloor(contract));
}

/** The operations the next Cloud release adds (in the unreleased floor, not the live one), in contract order; [] when there is no unreleased floor. */
function arrivingTools(contract) {
  const next = nextFloor(contract);
  if (!next) return [];
  const live = new Set(servedTools(contract).map((o) => o.name));
  return opsIn(contract, next).filter((o) => !live.has(o.name));
}

/** Every operation the highest floor lists, released or not: the tools hand copy may name. */
function listedTools(contract) {
  return opsIn(contract, contract.floors.at(-1));
}

/** `ops` grouped by scope in first-seen order: [[scope, [op, ...]], ...]. */
function byScope(ops) {
  const groups = new Map();
  for (const op of ops) groups.set(op.scope, [...(groups.get(op.scope) ?? []), op]);
  return [...groups];
}

/** Where a doc links to the Tools table: in the README itself, else the README on GitHub. */
const toolsLink = (file) => (file === "README.md" ? "#tools" : "https://github.com/blowhorn-ai/blowhorn-mcp#tools");

/** "eight read and two write", or one side alone when the other is empty. */
function readWrite(ops) {
  const reads = ops.filter((o) => o.access === "read").length;
  const writes = ops.length - reads;
  return [reads && `${words(reads)} read`, writes && `${words(writes)} write`].filter(Boolean).join(" and ");
}

/** The sentence that names what the next Cloud release adds, or "" when nothing is pending. */
function arriving(contract) {
  const ops = arrivingTools(contract);
  if (!ops.length) return "";
  const kinds = new Set(ops.map((o) => o.access));
  const what = kinds.size === 1 ? `${words(ops.length)} ${[...kinds][0]}${ops.length === 1 ? "" : "s"}` : `${words(ops.length)} tools, ${readWrite(ops)}`;
  return `The next Blowhorn Cloud release (${nextFloor(contract).production}) adds ${what}: ${list(ops.map((o) => code(o.name)))}. They are not available before that release.`;
}

/** The paragraph that names every served tool by access, with the scope each write needs, and what the next release adds. */
function summary(contract, file) {
  const tools = servedTools(contract);
  const reads = tools.filter((o) => o.access === "read");
  const writes = tools.filter((o) => o.access === "write");
  const out = [`At Blowhorn Cloud ${liveFloor(contract).production} and later the hosted server lists ${tools.length} tools.`];
  if (reads.length) out.push(`${capital(words(reads.length))} read: ${list(reads.map((o) => code(o.name)))}.`);
  if (writes.length) {
    const groups = byScope(writes).map(([scope, ops]) => `${list(ops.map((o) => code(o.name)))} ${ops.length === 1 ? "needs" : "need"} the ${code(scope)} scope`);
    out.push(`${capital(words(writes.length))} write: ${groups.join("; ")}.`);
  }
  const next = arriving(contract);
  if (next) out.push(next);
  out.push(`[Tools](${toolsLink(file)}) lists what each does, the scope each names and which ones need a feature of the organization's plan.`);
  return out.join(" ");
}

/** How a table names a tool's access: Read, Write, or Sensitive write for a write that can end or withdraw something. */
const accessLabel = (o) => (o.access === "read" ? "Read" : o.sensitive ? "Sensitive write" : "Write");

/** One table of `ops`: name, access, scope, plan gate, what it does. */
function opsTable(ops) {
  const rows = ops.map((o) => `| ${code(o.name)} | ${accessLabel(o)} | ${code(o.scope)} | ${o.planGated ? "Yes" : "No"} | ${o.summary} |`);
  return ["| Tool | Access | Scope | Plan-gated | What it does |", "|------|--------|-------|------------|--------------|", ...rows].join("\n");
}

/** The table of every served tool and, when the next release adds tools, a second table of those under its own heading line. */
function table(contract) {
  const out = [opsTable(servedTools(contract))];
  const ops = arrivingTools(contract);
  if (ops.length) out.push(`Arriving with the next Blowhorn Cloud release (${nextFloor(contract).production}), not available before it:`, opsTable(ops));
  return out.join("\n\n");
}

/** The skill's count sentence and tables. */
function skill(contract) {
  const tools = servedTools(contract);
  return `The hosted server lists ${tools.length} tools: ${readWrite(tools)}.\n\n${table(contract)}`;
}

/** The floors table: the exact tool set a live production Cloud version is held to. Staging has no column: its version is a label that orders no builds. */
function floors(contract) {
  const first = contract.floors[0];
  const below = contract.belowFloor;
  const rows = [`| Below ${first.name} | below ${first.production} | ${below.required.length}${below.optional.length ? `, plus ${list(below.optional.map(code))} optional` : ""} | ${list(below.required.map(code))} |`];
  contract.floors.forEach((f, i) => {
    const before = i === 0 ? below : contract.floors[i - 1];
    const had = new Set(before.required);
    const added = f.required.filter((n) => !had.has(n)).map((n) => `${code(n)}${before.optional.includes(n) ? " (now required)" : ""}`);
    const optional = f.optional.length ? `, plus ${list(f.optional.map(code))} optional` : "";
    const production = f.released === false ? `${f.production} (the next release; not live yet)` : f.production;
    rows.push(`| ${f.name} | ${production} | ${f.required.length}${optional} | ${list(added)} |`);
  });
  return ["| Floor | Production Cloud | Tools | Required from this floor on |", "|-------|------------------|-------|-----------------------------|", ...rows].join("\n");
}

const RENDER = { summary, table, skill, floors };

/** `text` with every generated region of `file` rewritten from `contract`. Throws when a region is missing, repeated or unknown. */
function renderDoc(file, text, contract) {
  const want = DOC_REGIONS[file];
  const found = [...text.matchAll(REGION_RE)].map((m) => m[1]);
  const problems = [];
  for (const region of want) {
    const n = found.filter((r) => r === region).length;
    if (n !== 1) problems.push(`${file}: the generated region hosted-tools:${region} appears ${n} times, not once`);
  }
  for (const region of found) if (!want.includes(region)) problems.push(`${file}: hosted-tools:${region} is not a region this file carries (${want.join(", ")})`);
  const strays = (text.match(/<!-- (BEGIN|END) GENERATED hosted-tools:/g) ?? []).length;
  if (strays !== found.length * 2) problems.push(`${file}: a hosted-tools BEGIN or END marker has no partner`);
  if (problems.length) throw new Error(problems.join("\n"));
  return text.replace(REGION_RE, (_, region) => `${BEGIN(region)}\n${RENDER[region](contract, file)}\n${END(region)}`);
}

/** { relativePath: text } for every doc that carries generated regions, from the files and contract under `root`. */
function renderDocs(root = ROOT) {
  const contract = readContract(root);
  const out = {};
  for (const file of Object.keys(DOC_REGIONS)) out[file] = renderDoc(file, fs.readFileSync(path.join(root, file), "utf8"), contract);
  return out;
}

/** `text` with its generated regions blanked, line count kept, so hand copy is checked alone and line numbers still point at the file. */
function handCopy(text) {
  return text.replace(REGION_RE, (m) => m.replace(/[^\n]/g, ""));
}

/** A count word. "one" and "zero" are left out: "no one reads it" is prose, and copy never counts a single tool. */
const NUMBER = `(?:\\d+|(?:twenty-)?(?:${WORDS.filter((w) => w !== "zero" && w !== "one").join("|")})|twenty-one)`;
/** A tool count: "14 tools", "ten read", "four write tools", "two media upload tools", "the seven reads". */
const COUNT_RES = [
  new RegExp(`(?:^|[.:;]\\s+|\\|\\s*)${NUMBER}\\s+(?:read|write)\\b(?!-|\\s+scopes?\\b)`, "i"),
  new RegExp(`\\b${NUMBER}\\s+(?:(?:hosted|served|read|write|read-only|content|media|upload|more|other|MCP)\\s+){0,3}(?:tools\\b(?!\\/)|tool\\b(?!\\s+calls?\\b|\\/))`, "i"),
  new RegExp(`\\b${NUMBER}\\s+(?:read|write)(?:s|\\s+tools?)?\\b(?![-\\w])(?=\\s*[:,.;)]|\\s+(?:and|tools?|scope|need)\\b)`, "i"),
  new RegExp(`\\b${NUMBER}\\s+(?:reads|writes)\\b(?!\\s+(?:per|a|an|each|every)\\b)`, "i"),
];
/** A name shaped like a tool: an operationId verb then a capital. */
const TOOL_SHAPED = /\b(?:get|list|insert|update|create|complete|delete|remove|publish|approve|deny|send|share|run|upload|download|cancel|retract|pause|resume|stop)[A-Z][A-Za-z0-9]*\b/g;
/** A name shaped like an MCP scope, in backticks. */
const SCOPE_SHAPED = /`([a-z][a-z_]*:(?:read|write))`/g;

/**
 * Problems with the hand-written copy of `file` (`text`): a tool count outside a generated region, a tool-shaped
 * name that no recorded Cloud serves, or a scope no tool names. `[]` when there are none. A tool the next Cloud
 * release adds (the unreleased floor) may be named: hand copy that does says it arrives with that release.
 */
function handCopyProblems(file, text, contract) {
  const served = new Set((CONTRACT_DOCS.has(file) ? contract.operations : listedTools(contract)).map((o) => o.name));
  const scopes = new Set(contract.operations.map((o) => o.scope));
  const problems = [];
  handCopy(text)
    .split("\n")
    .forEach((line, i) => {
      const at = `${file}:${i + 1}`;
      if (COUNT_RES.some((re) => re.test(line))) problems.push(`  ${at}: states a tool count ("${COUNT_RES.map((re) => line.match(re)?.[0].trim()).find(Boolean).replace(/^[.:;|\s]+/, "")}"); counts live only in the generated hosted-tools regions`);
      for (const name of new Set(line.match(TOOL_SHAPED))) {
        if (!served.has(name) && !(name in NOT_TOOLS)) problems.push(`  ${at}: names ${name}, which no Cloud version in ${CONTRACT_FILE} serves`);
      }
      for (const m of line.matchAll(SCOPE_SHAPED)) {
        if (!scopes.has(m[1])) problems.push(`  ${at}: names scope ${m[1]}, which no operation in ${CONTRACT_FILE} names`);
      }
    });
  return problems;
}

module.exports = { CONTRACT_FILE, DOC_REGIONS, NOT_TOOLS, BEGIN, END, arrivingTools, handCopy, handCopyProblems, listedTools, liveFloor, nextFloor, readContract, renderDoc, renderDocs, servedTools, words };
