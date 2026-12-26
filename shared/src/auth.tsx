import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Amplify } from 'aws-amplify';
import { confirmResetPassword, confirmSignIn, fetchAuthSession, resetPassword, signIn, signOut as cognitoSignOut, type SignInOutput } from 'aws-amplify/auth';
import { api, ApiError, setAuthHeaderProvider } from './api';
import { CoBrand, SITE_NAME } from './brand';
import { Button, ErrorNote, Field } from './components';
import type { Me, User } from './types';

// Two sign-in modes:
//   cognito - production and pull request previews. Email and password. Nobody can create their own account.
//   dev     - local development only. Pick a sample user; scripts/dev_api.py trusts the X-Dev-User header.
const MODE: 'dev' | 'cognito' = import.meta.env.VITE_AUTH_MODE === 'dev' ? 'dev' : 'cognito';
const DEV_KEY = 'nanoos-dev-user';
let devUser: string | null = null;

if (MODE === 'dev') {
  devUser = sessionStorage.getItem(DEV_KEY);
} else {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID || '',
        userPoolClientId: import.meta.env.VITE_COGNITO_CLIENT_ID || '',
      },
    },
  });
}

setAuthHeaderProvider(async (): Promise<Record<string, string>> => {
  if (MODE === 'dev') return devUser ? { 'X-Dev-User': devUser } : {};
  const token = (await fetchAuthSession()).tokens?.idToken?.toString();
  return token ? { Authorization: `Bearer ${token}` } : {};
});

function setDevUser(id: string | null) {
  devUser = id;
  if (id) sessionStorage.setItem(DEV_KEY, id);
  else sessionStorage.removeItem(DEV_KEY);
}

interface AuthValue {
  me: User;
  signOut: () => Promise<void>;
}
const AuthContext = createContext<AuthValue | null>(null);
export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}

/** Shows the sign-in screen until somebody is signed in, and the app after that. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<User | null>(null);
  const [loading, setLoading] = useState(MODE === 'cognito' || Boolean(devUser));

  /** Returns an error message, or null when signed in. */
  const loadMe = useCallback(async (): Promise<string | null> => {
    try {
      setMe((await api.get<Me>('/admin/me')).user);
      return null;
    } catch (err) {
      // The API refused this browser's session, so drop it and start clean. A lost connection leaves it alone.
      if (MODE === 'cognito' && err instanceof ApiError && err.status === 401) await cognitoSignOut().catch(() => undefined);
      setMe(null);
      return err instanceof Error ? err.message : 'Sign-in failed.';
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (MODE === 'cognito' || devUser) loadMe();
  }, [loadMe]);

  const signOut = useCallback(async () => {
    if (MODE === 'dev') setDevUser(null);
    else await cognitoSignOut();
    setMe(null);
  }, []);

  if (loading) return <p className="empty">Loading…</p>;
  if (me) return <AuthContext.Provider value={{ me, signOut }}>{children}</AuthContext.Provider>;
  return (
    <main className="login">
      <div className="login-card">
        <CoBrand />
        <div className="login-body">
          <h1>Admin console</h1>
          <p className="muted">{SITE_NAME}</p>
          {MODE === 'dev' ? <DevLogin onSignedIn={loadMe} /> : <CognitoLogin onSignedIn={loadMe} />}
        </div>
      </div>
    </main>
  );
}

type LoginProps = { onSignedIn: () => Promise<string | null> };

function DevLogin({ onSignedIn }: LoginProps) {
  const [people, setPeople] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ personas: User[] }>('/dev/personas')
      .then((r) => setPeople(r.personas))
      .catch(() => setError('The local API is not running. Start it with: npm run dev:api'));
  }, []);

  const pick = async (id: string) => {
    setDevUser(id);
    const problem = await onSignedIn();
    if (problem) {
      setDevUser(null);
      setError(problem);
    }
  };

  return (
    <div className="stack">
      <p className="notice">Local development with sample data. Choose who to sign in as.</p>
      {error && <ErrorNote>{error}</ErrorNote>}
      {people.map((person) => (
        <Button key={person.userId} onClick={() => pick(person.userId)}>
          {person.name}{person.status !== 'active' && ' (disabled)'}
        </Button>
      ))}
    </div>
  );
}

// newPassword: an account starts with a temporary password that Cognito emails, and Cognito will not sign
// anyone in until they choose their own.
type Step = 'signIn' | 'newPassword' | 'forgot' | 'reset';
const PASSWORD_RULE = 'At least 12 characters, with a lower case letter and a number.';
const SUBMIT: Record<Step, string> = {
  signIn: 'Sign in',
  newPassword: 'Set password and sign in',
  forgot: 'Email me a code',
  reset: 'Set password and sign in',
};

const TOO_MANY = 'Too many tries in a short time. Wait a few minutes and try again.';
const NO_MATCH = 'That email and password do not match an account. Check both and try again.';
const REASONS: Record<string, string> = {
  InvalidPasswordException: `That password is too short or too simple. ${PASSWORD_RULE}`,
  CodeMismatchException: 'That is not the code we sent. Check the email and type it again.',
  ExpiredCodeException: 'That code has run out. Go back and ask for a new one.',
  LimitExceededException: TOO_MANY,
  TooManyRequestsException: TOO_MANY,
  TooManyFailedAttemptsException: TOO_MANY,
  UserNotFoundException: NO_MATCH,
};

function explain(err: unknown): string {
  if (!(err instanceof Error)) return 'That did not work. Try again.';
  if (err.name === 'NotAuthorizedException') return /attempts exceeded/i.test(err.message) ? TOO_MANY : NO_MATCH;
  if (err.name === 'UserLambdaValidationException') return 'This account is not active. Ask another admin for help.';
  if (err.name === 'NetworkError') return 'No connection. Check your internet and try again.';
  return REASONS[err.name] ?? 'That did not work. Try again.';
}

function CognitoLogin({ onSignedIn }: LoginProps) {
  const [step, setStep] = useState<Step>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const working = useRef(false); // Enter or a password manager can send the form twice

  const follow = async (result: SignInOutput) => {
    if (result.nextStep.signInStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') setStep('newPassword');
    else if (result.isSignedIn) setError(await onSignedIn());
    else setError('This account needs a sign-in step this console does not support.');
  };

  const enter = async (username: string, using: string) => {
    try {
      await follow(await signIn({ username, password: using }));
    } catch (err) {
      // This browser still holds an old session: drop it and sign in again.
      if (!(err instanceof Error) || err.name !== 'UserAlreadyAuthenticatedException') throw err;
      await cognitoSignOut();
      await follow(await signIn({ username, password: using }));
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    const username = email.trim().toLowerCase();
    try {
      if (step === 'newPassword') await follow(await confirmSignIn({ challengeResponse: newPassword }));
      else if (step === 'forgot') {
        await resetPassword({ username });
        setStep('reset');
      } else if (step === 'reset') {
        await confirmResetPassword({ username, confirmationCode: code.trim(), newPassword });
        await enter(username, newPassword);
      } else await enter(username, password);
    } catch (err) {
      setError(explain(err));
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const goTo = (next: Step) => {
    setError(null);
    setNewPassword('');
    setCode('');
    setStep(next);
  };

  return (
    <form onSubmit={submit} className="stack">
      {error && <ErrorNote>{error}</ErrorNote>}
      {step === 'reset' && <p className="notice" role="status">If {email} has an account, a 6-digit code is on its way to it.</p>}
      {(step === 'signIn' || step === 'forgot') && (
        <Field label="Email">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus />
        </Field>
      )}
      {step === 'signIn' && (
        <Field label="Password">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </Field>
      )}
      {step === 'reset' && (
        <Field label="Code from the email">
          <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" required autoFocus />
        </Field>
      )}
      {(step === 'newPassword' || step === 'reset') && (
        <Field label="Choose a new password" hint={PASSWORD_RULE}>
          <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={12} autoComplete="new-password" required />
        </Field>
      )}
      <Button type="submit" variant="primary" disabled={busy}>{busy ? 'One moment…' : SUBMIT[step]}</Button>
      {step === 'signIn' && <Button variant="quiet" onClick={() => goTo('forgot')}>Forgot your password?</Button>}
      {step !== 'signIn' && <Button variant="quiet" onClick={() => goTo('signIn')}>Back to sign in</Button>}
    </form>
  );
}
