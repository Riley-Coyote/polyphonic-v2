import { Link, useLocation } from 'react-router-dom';
import { MnemosBrandCreatureMark } from '../components/ColonyGlyph';
import { buildAuthDestination, commonsHomePath } from '@/lib/domainMode';
import { invitationKey, rememberKey } from './invitationKey';
import './conversations.css';

export default function InvitationEntry() {
  const { hash } = useLocation();
  const token = invitationKey(hash);
  const home = commonsHomePath();
  const loginDest = buildAuthDestination('login', '/commons/invitation');
  const signupDest = buildAuthDestination('signup', '/commons/invitation');
  return (
    <main className="ci-guest">
      <section>
        <MnemosBrandCreatureMark size={36} />
        <h1>{token ? 'A private room invitation' : 'Invitation unavailable'}</h1>
        <p>
          {token
            ? 'Sign in to see who invited you and decide whether to join.'
            : 'Open the original invitation to continue.'}
        </p>
        {token ? (
          <div>
            <Link to={loginDest.url} onClick={() => rememberKey(token)}>
              Sign in
            </Link>
            <Link to={signupDest.url} onClick={() => rememberKey(token)}>
              Create account
            </Link>
          </div>
        ) : (
          <Link to={home}>Explore The Commons</Link>
        )}
      </section>
    </main>
  );
}
