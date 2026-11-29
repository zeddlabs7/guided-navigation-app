import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions/v2';
import * as admin from 'firebase-admin';
import * as crypto from 'crypto';

const FUNCTIONS_REGION = 'me-central2';
const db = admin.firestore();

const WHATSAPP_OTP_COLLECTION = 'whatsappOtpCodes';
const OTP_EXPIRY_MINUTES = 5;
const MAX_VERIFY_ATTEMPTS = 5;
const MAX_SENDS_PER_HOUR = 5;
const RESEND_COOLDOWN_SECONDS = 60;

function getWhatsAppConfig() {
  return {
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
    templateName: process.env.WHATSAPP_OTP_TEMPLATE_NAME || process.env.WHATSAPP_TEMPLATE_NAME,
    templateLanguage: process.env.WHATSAPP_OTP_TEMPLATE_LANGUAGE || 'en_US',
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v21.0',
  };
}

const HMAC_KEY = process.env.WHATSAPP_OTP_HMAC_KEY || 'yadul-otp-default-key';

function hashPhone(phone: string): string {
  return crypto.createHash('sha256').update(phone).digest('hex');
}

function hmacCode(code: string): string {
  return crypto.createHmac('sha256', HMAC_KEY).update(code).digest('hex');
}

function generateOTP(): string {
  return crypto.randomInt(100000, 999999).toString();
}

function isValidE164(phone: string): boolean {
  return /^\+[1-9]\d{1,14}$/.test(phone);
}

interface SendData {
  phoneNumber: string;
}

export const sendWhatsAppOTP = onCall(
  { region: FUNCTIONS_REGION },
  async (request) => {
    const { phoneNumber } = request.data as SendData;

    if (!phoneNumber || !isValidE164(phoneNumber)) {
      throw new HttpsError('invalid-argument', 'Valid E.164 phone number required');
    }

    const docId = hashPhone(phoneNumber);
    const docRef = db.collection(WHATSAPP_OTP_COLLECTION).doc(docId);
    const existing = await docRef.get();

    if (existing.exists) {
      const docData = existing.data()!;
      const sends: number[] = docData.sendTimestamps ?? [];
      const oneHourAgo = Date.now() - 60 * 60 * 1000;
      const recentSends = sends.filter((t: number) => t > oneHourAgo);

      if (recentSends.length >= MAX_SENDS_PER_HOUR) {
        throw new HttpsError(
          'resource-exhausted',
          'Too many OTP requests. Please try again later.'
        );
      }

      // Enforce resend cooldown
      if (recentSends.length > 0) {
        const lastSend = Math.max(...recentSends);
        const secondsSinceLast = (Date.now() - lastSend) / 1000;
        if (secondsSinceLast < RESEND_COOLDOWN_SECONDS) {
          throw new HttpsError(
            'resource-exhausted',
            `Please wait ${Math.ceil(RESEND_COOLDOWN_SECONDS - secondsSinceLast)} seconds before requesting a new code.`
          );
        }
      }
    }

    const code = generateOTP();
    const now = Date.now();
    const expiresAt = now + OTP_EXPIRY_MINUTES * 60 * 1000;

    const existingSends: number[] = existing.exists
      ? (existing.data()!.sendTimestamps ?? []).filter((t: number) => t > now - 60 * 60 * 1000)
      : [];

    await docRef.set({
      codeHmac: hmacCode(code),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      expiresAt,
      attempts: 0,
      consumed: false,
      sendTimestamps: [...existingSends, now],
    });

    const { accessToken, phoneNumberId, templateName, templateLanguage, apiVersion } = getWhatsAppConfig();

    if (!accessToken || !phoneNumberId || !templateName) {
      logger.error('WhatsApp secrets not configured', {
        hasAccessToken: !!accessToken,
        hasPhoneNumberId: !!phoneNumberId,
        hasTemplateName: !!templateName,
      });
      throw new HttpsError('internal', 'WhatsApp service not configured');
    }

    const recipientNumber = phoneNumber.replace('+', '');

    try {
      const response = await fetch(
        `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: recipientNumber,
            type: 'template',
            template: {
              name: templateName,
              language: { code: templateLanguage },
              components: [
                {
                  type: 'body',
                  parameters: [
                    { type: 'text', text: code },
                  ],
                },
                {
                  type: 'button',
                  sub_type: 'url',
                  index: '0',
                  parameters: [
                    { type: 'text', text: code },
                  ],
                },
              ],
            },
          }),
        }
      );

      if (!response.ok) {
        const errorBody = await response.text();
        logger.error('WhatsApp API error', { status: response.status, body: errorBody });

        // Check for template-not-approved error
        if (errorBody.includes('template') && (errorBody.includes('not found') || errorBody.includes('not approved'))) {
          throw new HttpsError(
            'failed-precondition',
            'WhatsApp message template is not yet approved. Please try again later.'
          );
        }

        throw new HttpsError('internal', 'Failed to send verification code. Please try again.');
      }

      logger.info('WhatsApp OTP sent successfully', { phoneHash: docId });
    } catch (e: unknown) {
      if (e instanceof HttpsError) throw e;
      logger.error('WhatsApp API network error', { error: e });
      throw new HttpsError('internal', 'Failed to send verification code. Please try again.');
    }

    return { success: true, expiresInSeconds: OTP_EXPIRY_MINUTES * 60 };
  }
);

interface VerifyData {
  phoneNumber: string;
  code: string;
}

export const verifyWhatsAppOTP = onCall(
  { region: FUNCTIONS_REGION },
  async (request) => {
    const { phoneNumber, code } = request.data as VerifyData;

    if (!phoneNumber || !isValidE164(phoneNumber)) {
      throw new HttpsError('invalid-argument', 'Valid E.164 phone number required');
    }

    if (!code || !/^\d{6}$/.test(code)) {
      throw new HttpsError('invalid-argument', 'Valid 6-digit code required');
    }

    const docId = hashPhone(phoneNumber);
    const docRef = db.collection(WHATSAPP_OTP_COLLECTION).doc(docId);

    // Use a transaction for atomic verify-and-consume
    const result = await db.runTransaction(async (tx) => {
      const otpDoc = await tx.get(docRef);

      if (!otpDoc.exists) {
        throw new HttpsError('not-found', 'No OTP request found. Please request a new code.');
      }

      const otpData = otpDoc.data()!;

      if (otpData.consumed) {
        throw new HttpsError('failed-precondition', 'Code already used. Please request a new one.');
      }

      if (Date.now() > otpData.expiresAt) {
        tx.delete(docRef);
        throw new HttpsError('deadline-exceeded', 'Code has expired. Please request a new one.');
      }

      if (otpData.attempts >= MAX_VERIFY_ATTEMPTS) {
        tx.delete(docRef);
        throw new HttpsError(
          'resource-exhausted',
          'Too many failed attempts. Please request a new code.'
        );
      }

      if (hmacCode(code) !== otpData.codeHmac) {
        tx.update(docRef, { attempts: admin.firestore.FieldValue.increment(1) });
        const remaining = MAX_VERIFY_ATTEMPTS - otpData.attempts - 1;
        throw new HttpsError(
          'permission-denied',
          `Invalid code. ${remaining} attempt${remaining !== 1 ? 's' : ''} remaining.`
        );
      }

      // Mark as consumed atomically
      tx.update(docRef, { consumed: true });

      return { verified: true };
    });

    if (!result.verified) {
      throw new HttpsError('internal', 'Verification failed');
    }

    // Create or retrieve the Firebase Auth user (for Firestore session)
    let uid: string;
    try {
      const userRecord = await admin.auth().getUserByPhoneNumber(phoneNumber);
      uid = userRecord.uid;
    } catch (e: unknown) {
      const authError = e as { code?: string };
      if (authError.code === 'auth/user-not-found') {
        const newUser = await admin.auth().createUser({ phoneNumber });
        uid = newUser.uid;
      } else {
        throw new HttpsError('internal', 'Failed to look up user');
      }
    }

    // Ensure Firestore user document exists
    const userDocRef = db.collection('users').doc(uid);
    const userDoc = await userDocRef.get();
    if (!userDoc.exists) {
      await userDocRef.set({
        phoneNumber,
        email: null,
        languagePreference: 'en',
        isActive: true,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    const customToken = await admin.auth().createCustomToken(uid);

    logger.info('WhatsApp OTP verified, session established', { phoneHash: docId, uid });

    return { customToken };
  }
);
