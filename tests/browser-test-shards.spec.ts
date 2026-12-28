// @covers .github/workflows/ci.yml
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {expect, test} from '@playwright/test';

function jobBlock(workflow: string, id: string): string {
 const lines = workflow.split('\n');
 const start = lines.findIndex(line => line === `  ${id}:`);
 expect(start, `workflow job ${id}`).toBeGreaterThan(-1);
 let end = lines.length;
 for (let index = start + 1; index < lines.length; index++) {
  if (/^  [A-Za-z0-9_-]+:\s*$/.test(lines[index])) {
   end = index;
   break;
  }
 }
 return lines.slice(start, end).join('\n');
}

test('the required Playwright check passes only when both browser shards succeed @smoke', () => {
 const workflow = readFileSync(path.join(process.cwd(), '.github/workflows/ci.yml'), 'utf8');
 const browser = jobBlock(workflow, 'e2e');
 const gate = jobBlock(workflow, 'playwright');

 expect(browser).toContain('fail-fast: false');
 expect(browser).toMatch(/shard:\s*\[1,\s*2\]/);
 const playwrightRuns = browser.split('\n').filter(line => line.includes('npx playwright test'));
 expect(playwrightRuns).toEqual(['      - run: npx playwright test --shard=${{ matrix.shard }}/2']);
 expect(browser).toContain('name: playwright-report-${{ matrix.shard }}');

 expect(gate).toContain('name: Playwright');
 expect(gate).toContain('needs: e2e');
 expect(gate).toMatch(/if:\s*always\(\)/);
 const gateRuns = gate.split('\n').filter(line => line.includes('- run:'));
 expect(gateRuns).toEqual(['      - run: test "$RESULT" = success']);
 expect(gate).toContain('RESULT: ${{ needs.e2e.result }}');
});
