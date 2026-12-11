type Rule = [language: string, test: (text: string) => boolean];

const all =
  (...patterns: RegExp[]) =>
  (text: string) =>
    patterns.every((p) => p.test(text));
const any =
  (...patterns: RegExp[]) =>
  (text: string) =>
    patterns.some((p) => p.test(text));

function isJson(text: string) {
  if (!/^\s*[[{]/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

// Ordered from most to least distinctive. A rule that cannot be sure must not match.
const RULES: Rule[] = [
  ["json", isJson],
  ["bash", (t) => /^#!.*\b(ba|z)?sh\b/.test(t)],
  ["python", (t) => /^#!.*\bpython/.test(t)],
  [
    "mermaid",
    (t) =>
      /^\s*(graph (TD|TB|LR|RL|BT)|flowchart (TD|TB|LR|RL|BT)|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|gantt|mindmap|timeline|quadrantChart)\b/.test(
        t,
      ),
  ],
  ["tikz", any(/\\begin\{tikzpicture\}/)],
  ["music-abc", all(/^X:\s*\d+/m, /^K:/m)],
  ["diff", all(/^(diff --git |--- )/m, /^@@ /m)],
  ["dockerfile", all(/^(#.*\n)*FROM \S+/, /^(RUN|COPY|CMD|ENTRYPOINT|WORKDIR) /m)],
  [
    "html",
    (t) =>
      /^\s*(<!doctype html|<(html|head|body|div|section|article|main|ul|form|p|h[1-6]|button|script|style|img|input|a)\b[^>]*>)/i.test(
        t,
      ),
  ],
  ["xml", (t) => /^\s*<\?xml/.test(t)],
  ["go", any(/^package \w+\s*$/m, /^func (\(\w+ \*?\w+\) )?\w+\(.*\{\s*$/m)],
  ["rust", any(/^\s*(pub )?fn \w+.*(->.*)?\{\s*$/m, /\blet mut \w+/, /println!\(/)],
  ["cpp", all(/#include\s*</, /std::|\bclass \w+|cout\b|template\s*</)],
  ["c", any(/^#include\s*[<"]/m)],
  [
    "sql",
    (t) =>
      /^\s*(--.*\n\s*)*(select\b[\s\S]+\bfrom\b|insert into\b|update \w+[\s\S]+\bset\b|delete from\b|create (or replace )?(unique )?(table|index|view|function|database)\b|alter table\b|drop table\b|with \w+ as \()/i.test(
        t,
      ),
  ],
  [
    "python",
    any(
      /^\s*(async )?def \w+\(.*\).*:\s*(#.*)?$/m,
      /^from [\w.]+ import /m,
      /^import [\w.]+( as \w+)?\s*$/m,
      /^class \w+(\(.*\))?:\s*$/m,
      /^(for|if|while) .+:\s*$/m,
      /^print\(/m,
    ),
  ],
  ["tsx", all(/(return\s*\(?\s*<[A-Za-z]|=>\s*\(?\s*<[A-Za-z])/, /:\s*\w+(<.*>)?\s*[=;,)}]|\binterface \w+/)],
  ["jsx", any(/return\s*\(?\s*<[A-Za-z][^>]*>/, /=>\s*\(?\s*<[A-Z][^>]*>/)],
  [
    "typescript",
    any(
      /^\s*(export )?interface \w+[^;]*\{/m,
      /^\s*(export )?type \w+(<.*>)? =/m,
      /\b(const|let) \w+: ?[\w<>[\]|]+ =/,
      /\w\??: ?(string|number|boolean|unknown|void|any)\b(\[\])?\s*[,;)=]/,
    ),
  ],
  [
    "javascript",
    any(
      /^\s*(export )?(async )?function\*? \w*\(.*\{/m,
      /^\s*(const|let) [\w{[][^()]* = /m,
      /\bconsole\.(log|error)\(/,
      /\brequire\(["']/,
    ),
  ],
  ["toml", all(/^\[[\w.-]+\]\s*$/m, /^[\w.-]+ = (".*"|\d|true|false|\[)/m)],
  ["ini", all(/^\[[^\]]+\]\s*$/m, /^[\w.-]+\s*=/m)],
  ["css", any(/^\s*[.#:@]?[\w-][^{};\n]*\{\s*\n?\s*(--)?[\w-]+:\s*[^;{}]+;/m)],
  [
    "bash",
    any(
      /^\s*\$ \w+/m,
      /^\s*(sudo|apt|brew|npm|pnpm|npx|yarn|git|docker|kubectl|curl|cd|mkdir|chmod|export|ssh|pip|cargo|systemctl|echo) \S+/m,
      /^\s*if \[\[? /m,
    ),
  ],
  ["yaml", isYaml],
];

function isYaml(text: string) {
  const lines = text.split("\n").filter((l) => l.trim() && !/^\s*#/.test(l));
  // Prose such as "Note: something" also looks like YAML, so nesting is required.
  return (
    lines.length > 2 &&
    lines.some((l) => /^\s*[\w.-]+:\s*$/.test(l)) &&
    lines.some((l) => /^\s+(- )?\S/.test(l)) &&
    lines.every((l) => /^\s*(- )?["']?[\w./-]+["']?:(\s|$)|^\s*- \S/.test(l))
  );
}

/** The language of a block, or null when the rules are unsure. */
export function detectLanguage(text: string): string | null {
  if (!text.trim()) return null;
  return RULES.find(([, test]) => test(text))?.[0] ?? null;
}
