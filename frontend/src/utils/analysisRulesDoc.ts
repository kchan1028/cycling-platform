// The sections of docs/analysis-rules.md, so the admin rule page shows each rule's values in the doc's own words
// rather than a second copy. A section is "## Title (`key`)" with a table of Value | Current | What it does.

export interface RuleDocRow {
 // The value's name in code (`PROFILE_MARGIN_PCT`), or null for a row that isn't one (the polarization formula).
 name: string | null;
 label: string;
 current: string;
 what: string;
}

export interface RuleDocSection {
 title: string;
 rows: RuleDocRow[];
}

function cells(line: string) {
 return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
}

export function parseRuleSections(markdown: string): Record<string, RuleDocSection> {
 const sections: Record<string, RuleDocSection> = {};
 for (const chunk of markdown.split(/^## /m).slice(1)) {
  const [heading, ...lines] = chunk.split('\n');
  const match = heading.trim().match(/^(.*) \(`(\w+)`\)$/);
  if (!match) continue;
  const rows = lines
   .filter(line => line.startsWith('| ') && !/^\| (Value|---) /.test(line))
   .map(line => {
    const [label, current, what] = cells(line);
    const name = label.match(/^`([\w.]+)`$/)?.[1] ?? null;
    return {name, label: name ?? label, current, what};
   });
  sections[match[2]] = {title: match[1], rows};
 }
 return sections;
}
