import { Link, useLocation } from 'react-router-dom';
import PolyphonicMark from '@/components/PolyphonicMark';
import { isRealMnemosHost, POLYPHONIC_ORIGIN } from '@/lib/domainMode';
import { invitationKey, rememberKey } from './invitationKey';
import './conversations.css';

export default function InvitationEntry() {
  const { hash } = useLocation();
  const token = invitationKey(hash);
  const next = '?next=' + encodeURIComponent('/commons/invitation');
  const crossOrigin = isRealMnemosHost();
  const polyphonicInviteUrl = token
    ? `${POLYPHONIC_ORIGIN}/commons/invitation#invite=${encodeURIComponent(token)}`
    : `${POLYPHONIC_ORIGIN}/commons`;
  return (
    <main className="ci-guest">
      <section>
        <PolyphonicMark size={35} />
        <h1>{token ? 'A private room invitation' : 'Invitation unavailable'}</h1>
        <p>
          {token
            ? crossOrigin
              ? 'Continue on Polyphonic to sign in, see who invited you, and decide whether to join.'
              : 'Sign in to see who invited you and decide whether to join.'
            : 'Open the original invitation to continue.'}
        </p>
        {token ? (
          crossOrigin ? (
            <div>
              <a href={polyphonicInviteUrl}>Continue to sign in</a>
              <Link to="/">Explore Commons</Link>
            </div>
          ) : (
            <div>
              <Link to={'/auth/login' + next} onClick={() => rememberKey(token)}>
                Sign in
              </Link>
              <Link to={'/auth/signup' + next} onClick={() => rememberKey(token)}>
                Create account
              </Link>
            </div>
          )
        ) : (
          <Link to="/commons">Explore Polyphonic</Link>
        )}
      </section>
    </main>
  );
}
