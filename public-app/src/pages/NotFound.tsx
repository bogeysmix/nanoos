import { Link } from 'react-router';

export function NotFound() {
  return (
    <div className="wrap prose">
      <h1>There is no page at this address</h1>
      <p><Link to="/">Go to coastal conditions</Link></p>
    </div>
  );
}
