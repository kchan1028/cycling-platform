// Says a load failed and offers it again, so a page never shows missing data as if it were empty.
export default function LoadError({message, onRetry}: {message: string; onRetry: () => void}) {
 return (
  <div className="load-error" role="alert">
   <p>{message}</p>
   <button type="button" className="outline" onClick={onRetry}>Try again</button>
  </div>
 );
}
