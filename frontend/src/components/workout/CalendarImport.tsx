import BusyButton from '../BusyButton';
import {useState, type FormEvent} from 'react';
import {importCalendar, type CalendarImportResult} from '../../api/workouts';

export default function CalendarImport({onImported}: {onImported: (firstDate: string) => void}) {
 const [file, setFile] = useState<File | null>(null);
 const [busy, setBusy] = useState(false);
 const [result, setResult] = useState<CalendarImportResult | null>(null);
 const [error, setError] = useState('');

 async function submit(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  if (!file || busy) return;
  const form = event.currentTarget;
  setBusy(true);
  setResult(null);
  setError('');
  try {
   const report = await importCalendar(file);
   setResult(report);
   if (report.first_date) onImported(report.first_date);
   form.reset();
   setFile(null);
  } catch (failure) {
   setError(failure instanceof Error ? failure.message : 'Couldn’t import the calendar.');
  } finally {
   setBusy(false);
  }
 }

 return (
  <section id="calendar-import" className="workout-library" aria-labelledby="calendar-import-title">
   <h2 id="calendar-import-title">Import calendar workouts</h2>
   <p id="calendar-import-help">
    Choose a TrainingPeaks Workout Summary CSV or a CSV with <code>scheduled_date</code>, <code>name</code>,{' '}
    <code>workout_type</code>, and <code>duration_minutes</code> columns. Use YYYY-MM-DD dates and whole minutes
    in your own CSV. You can also include <code>notes</code> and <code>target_intensity</code> (0.75 means 75% of FTP).
    Workouts are added to your calendar on their original dates.
   </p>
   <form onSubmit={submit} className="workout-library-import">
    <label htmlFor="calendar-import-file">Calendar CSV file</label>
    <input id="calendar-import-file" type="file" accept=".csv" aria-describedby="calendar-import-help"
     required disabled={busy} onChange={event => setFile(event.target.files?.[0] ?? null)}/>
    <div><BusyButton type="submit" className="outline" aria-busy={busy} disabled={busy || !file}>
     {busy ? 'Importing…' : 'Import workouts'}
    </BusyButton></div>
   </form>
   {error && <p role="alert">{error}</p>}
   <div role="status">
    {result && <p>{result.imported_count} imported, {result.skipped.length} skipped.</p>}
   </div>
   {result && result.skipped.length > 0 && <ul className="calendar-import-skipped" aria-label="Skipped calendar rows">
    {result.skipped.map(({row, reason}) => <li key={row}>Row {row} · {reason}</li>)}
   </ul>}
  </section>
 );
}
