/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_API_URL: string;
  readonly VITE_STAGE?: string;
  /** Admin console only. The public site has no sign-in. */
  readonly VITE_AUTH_MODE?: 'dev' | 'cognito';
  readonly VITE_COGNITO_USER_POOL_ID?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  /** Admin console only: where the public site is. */
  readonly VITE_PUBLIC_URL?: string;
}
