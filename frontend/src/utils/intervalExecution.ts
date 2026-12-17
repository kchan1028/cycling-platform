import type {IntervalExecutionData} from '../api/performance';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function recentLabel(days: number) {
 return days % 7 === 0 ? `the last ${days / 7} weeks` : `the last ${days} days`;
}

// The card's title: the share of interval time in target on recent key sessions, against earlier in the season.
export function intervalExecutionFinding(data: IntervalExecutionData) {
 const {recent, earlier, rules} = data;
 const lately = recentLabel(rules.recent_days);
 if (!recent && !earlier) return 'No key sessions with interval time in target yet';
 if (!recent) return `${earlier!.within_pct}% of interval time in target this season, no key sessions in ${lately}`;
 const lead = `${recent.within_pct}% of interval time in target in ${lately}`;
 if (!earlier) return `${lead} (${plural(recent.rides, 'key session')})`;
 if (recent.within_pct === earlier.within_pct) return `${lead}, the same as earlier in the season`;
 return `${lead}, ${recent.within_pct > earlier.within_pct ? 'up' : 'down'} from ${earlier.within_pct}% earlier in the season`;
}

// Notes on key sessions the chart leaves out, in the rider's words.
export function intervalLeftOutNotes(data: IntervalExecutionData) {
 const {waiting, no_usable_time: noTime} = data.left_out;
 const notes = [];
 if (waiting) notes.push(`${plural(waiting, 'key session')} ${waiting === 1 ? 'is' : 'are'} waiting for analysis.`);
 if (noTime) notes.push(`${plural(noTime, 'key session')} had too little power or heart-rate time against a target to count.`);
 return notes;
}
