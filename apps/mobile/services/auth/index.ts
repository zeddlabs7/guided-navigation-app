import auth, { FirebaseAuthTypes } from '@react-native-firebase/auth';
import { getFunctions, httpsCallable } from '@react-native-firebase/functions';

export type FirebaseUser = FirebaseAuthTypes.User;

let _functionsInstance: ReturnType<typeof getFunctions> | null = null;
function functionsInstance() {
  if (!_functionsInstance) {
    _functionsInstance = getFunctions(undefined, 'me-central2');
  }
  return _functionsInstance;
}

/**
 * Send a WhatsApp OTP to the given phone number via Cloud Function.
 * Returns the expiry time in seconds.
 */
export async function sendWhatsAppOTP(phoneNumber: string): Promise<{ expiresInSeconds: number }> {
  const cleaned = phoneNumber.replace(/[^\d+]/g, '');
  const fn = httpsCallable<{ phoneNumber: string }, { success: boolean; expiresInSeconds: number }>(
    functionsInstance(),
    'sendWhatsAppOTP'
  );
  const result = await fn({ phoneNumber: cleaned });
  return { expiresInSeconds: result.data.expiresInSeconds };
}

/**
 * Verify the WhatsApp OTP code and sign in with the returned custom token.
 */
export async function verifyWhatsAppOTP(phoneNumber: string, code: string): Promise<void> {
  const cleaned = phoneNumber.replace(/[^\d+]/g, '');
  const fn = httpsCallable<{ phoneNumber: string; code: string }, { customToken: string }>(
    functionsInstance(),
    'verifyWhatsAppOTP'
  );
  const result = await fn({ phoneNumber: cleaned, code });
  await auth().signInWithCustomToken(result.data.customToken);
}

export function onAuthStateChange(
  callback: (user: FirebaseUser | null) => void
): () => void {
  return auth().onAuthStateChanged(callback);
}

export async function signOut(): Promise<void> {
  return auth().signOut();
}

export function getCurrentUser(): FirebaseUser | null {
  return auth().currentUser;
}

const DEV_BYPASS_UID = 'YCAilJHBfpeqoSrInaYJeqQVmwp1';

/**
 * Dev-only: calls the devSignIn Cloud Function to get a custom token
 * and signs in as the designated test user.
 */
export async function devSignIn(): Promise<void> {
  const fn = httpsCallable<{ uid: string }, { customToken: string }>(functionsInstance(), 'devSignIn');
  const result = await fn({ uid: DEV_BYPASS_UID });
  const { customToken } = result.data;
  await auth().signInWithCustomToken(customToken);
}
