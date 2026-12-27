import {Link} from 'react-router-dom';

// The signed-in app's own 404, inside the shell so the menu still works.
export default function PageNotFound() {
 return (
  <section aria-labelledby="not-found-title">
   <h1 id="not-found-title">Page not found</h1>
   <p>There’s no page at this address, or your account can’t open it.</p>
   <Link to="/today">Go to Today</Link>
  </section>
 );
}
