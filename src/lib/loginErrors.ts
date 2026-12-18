type LoginFailure = Error & { code?: string; status?: number; context?: Response };

/** Never expose account lookup results; classify transport/status only. */
export async function usernameLoginFailure(error: unknown): Promise<LoginFailure> {
  const source = error as LoginFailure | null;
  const status = source?.context?.status ?? source?.status;
  const result: LoginFailure = new Error('Sign-in could not complete.');
  result.status = status;
  result.code = status === 429 ? 'over_request_rate_limit' : status && status >= 500 ? 'service_unavailable' :
    status === 401 ? 'invalid_credentials' : !status ? 'network_error' : 'service_unavailable';
  return result;
}
export function loginFailureMessage(error: unknown, registration = false): string {
  const value = error as LoginFailure | null, code = value?.code, status = value?.status;
  if (registration && (code === 'user_already_exists' || code === 'email_exists')) return 'This email is already registered. Log in or use Forgot Password.';
  if (registration && code === 'weak_password') return 'Choose a stronger password with at least 8 characters.';
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit' || status === 429) return 'Too many attempts. Wait a few minutes before trying again.';
  if (code === 'network_error' || code === 'service_unavailable' || (status && status >= 500) ||
    value?.name === 'AuthRetryableFetchError' || value?.name === 'TypeError') return 'Sign-in is temporarily unavailable. Check your connection and try again shortly.';
  return registration ? 'Registration failed. Check the email, password, or account availability.' : 'Invalid login. Check your username or email and password, or use Forgot Password.';
}
