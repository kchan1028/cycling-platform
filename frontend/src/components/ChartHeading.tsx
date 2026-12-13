// A data view's heading states its finding ("Your 5-minute power is up 12 W"); the chart's
// name sits above it as a label and names the region, so landmarks stay stable as the finding changes.
export default function ChartHeading({id, kind, finding, level = 2}: {
 id?: string;
 kind: string;
 finding: string;
 level?: 2 | 3;
}) {
 const Heading = level === 2 ? 'h2' : 'h3';
 return <>
  <p className="chart-kind">{kind}</p>
  <Heading id={id} className="chart-finding">{finding}</Heading>
 </>;
}
