import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  TextInput,
  Pressable,
  Image,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { AppText as Text } from '@/components/ui/AppText';
import Svg, { Path } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Colors, FontSize, Spacing, BorderRadius } from '@/constants/theme';
import { sendWhatsAppOTP, verifyWhatsAppOTP, devSignIn } from '@/services/auth';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';

const logoEng = require('@/assets/logo-eng.png');
const logoAr = require('@/assets/logo-ar.png');

const LANGUAGE_OPTIONS: { value: 'en' | 'ar'; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'ar', label: 'العربية' },
];

const RESEND_COOLDOWN_SECONDS = 60;

type Step = 'phone' | 'code';

export default function LoginScreen() {
  const [step, setStep] = useState<Step>('phone');
  const [phoneNumber, setPhoneNumber] = useState('+966');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLangDropdown, setShowLangDropdown] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  const { isAuthenticated, firebaseUser } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isAuthenticated && firebaseUser) {
      router.replace('/(tabs)/dashboard');
    }
  }, [isAuthenticated]);

  useEffect(() => {
    return () => {
      if (cooldownRef.current) clearInterval(cooldownRef.current);
    };
  }, []);

  function startResendCooldown() {
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
    if (cooldownRef.current) clearInterval(cooldownRef.current);
    cooldownRef.current = setInterval(() => {
      setResendCooldown((prev) => {
        if (prev <= 1) {
          if (cooldownRef.current) clearInterval(cooldownRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }

  function mapCloudFunctionError(e: any): string {
    const errCode = e?.code;
    const message = e?.message || '';

    if (errCode === 'functions/invalid-argument') {
      return t('auth.errorInvalidPhoneFormat');
    }
    if (errCode === 'functions/resource-exhausted') {
      return t('auth.errorTooManyRequests');
    }
    if (errCode === 'functions/failed-precondition') {
      return message.includes('template')
        ? t('auth.errorTemplateNotApproved')
        : t('auth.errorCodeAlreadyUsed');
    }
    if (errCode === 'functions/not-found') {
      return t('auth.errorNoOtpFound');
    }
    if (errCode === 'functions/deadline-exceeded') {
      return t('auth.errorSessionExpired');
    }
    if (errCode === 'functions/permission-denied') {
      return message || t('auth.errorInvalidVerification');
    }
    if (errCode === 'functions/internal') {
      return t('auth.errorServiceUnavailable');
    }
    return message || t('auth.errorVerificationFailed');
  }

  async function handleSendCode() {
    if (!phoneNumber.trim() || phoneNumber.length < 8) {
      setError(t('auth.errorInvalidPhone'));
      return;
    }

    setError(null);
    setLoading(true);

    try {
      await sendWhatsAppOTP(phoneNumber);
      setStep('code');
      startResendCooldown();
    } catch (e: any) {
      console.error('WhatsApp OTP send error:', e?.code, e?.message);
      setError(mapCloudFunctionError(e));
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyCode() {
    if (code.length !== 6) {
      setError(t('auth.errorInvalidCode'));
      return;
    }

    setError(null);
    setLoading(true);

    try {
      await verifyWhatsAppOTP(phoneNumber, code);
    } catch (e: any) {
      setLoading(false);
      console.error('WhatsApp OTP verify error:', e?.code, e?.message);
      const errCode = e?.code;
      if (errCode === 'functions/deadline-exceeded') {
        setError(t('auth.errorSessionExpired'));
        setStep('phone');
        setCode('');
      } else if (errCode === 'functions/resource-exhausted') {
        setError(t('auth.errorMaxAttempts'));
        setStep('phone');
        setCode('');
      } else {
        setError(mapCloudFunctionError(e));
      }
    }
  }

  async function handleResendCode() {
    if (resendCooldown > 0) return;

    setError(null);
    setLoading(true);

    try {
      await sendWhatsAppOTP(phoneNumber);
      startResendCooldown();
      setCode('');
    } catch (e: any) {
      console.error('WhatsApp OTP resend error:', e?.code, e?.message);
      setError(mapCloudFunctionError(e));
    } finally {
      setLoading(false);
    }
  }

  async function handleDevSignIn() {
    setError(null);
    setLoading(true);
    try {
      await devSignIn();
    } catch (e: any) {
      setLoading(false);
      setError(e?.message || t('auth.errorDevSignIn'));
    }
  }

  function handleBack() {
    setStep('phone');
    setCode('');
    setError(null);
    setResendCooldown(0);
    if (cooldownRef.current) clearInterval(cooldownRef.current);
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Header with logo and language dropdown */}
      <View style={styles.header}>
        <Image
          source={language === 'ar' ? logoAr : logoEng}
          style={styles.logoImage}
          resizeMode="contain"
        />
        <View style={styles.headerSpacer} />
        <View>
          <TouchableOpacity
            style={styles.langButton}
            onPress={() => setShowLangDropdown((v) => !v)}
            activeOpacity={0.7}
          >
            <Text style={styles.langText}>
              {language === 'en' ? 'EN' : 'عربي'}
            </Text>
            <Text style={styles.langChevron}>{showLangDropdown ? '▲' : '▼'}</Text>
          </TouchableOpacity>
          {showLangDropdown && (
            <View style={styles.langDropdown}>
              {LANGUAGE_OPTIONS.map((option) => {
                const isSelected = language === option.value;
                return (
                  <Pressable
                    key={option.value}
                    style={[styles.langOption, isSelected && styles.langOptionSelected]}
                    onPress={() => {
                      setShowLangDropdown(false);
                      if (option.value !== language) {
                        setLanguage(option.value);
                      }
                    }}
                  >
                    <Text style={[styles.langOptionText, isSelected && styles.langOptionTextSelected]}>
                      {option.label}
                    </Text>
                    {isSelected && (
                      <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
                        <Path d="M20 6L9 17l-5-5" stroke={Colors.primary} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                      </Svg>
                    )}
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.content}>
          <View style={styles.branding}>
            <Text style={styles.title}>{t('auth.welcome')}</Text>
            <Text style={styles.subtitle}>
              {step === 'phone'
                ? t('auth.signInSubtitle')
                : t('auth.enterCode')}
            </Text>
          </View>

          {step === 'phone' ? (
            <View style={styles.form}>
              <Text style={styles.label}>{t('auth.phoneNumber')}</Text>
              <TextInput
                style={styles.input}
                value={phoneNumber}
                onChangeText={(text) => {
                  setPhoneNumber(text);
                  setError(null);
                }}
                placeholder={t('auth.phonePlaceholder')}
                placeholderTextColor={Colors.textMuted}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                editable={!loading}
              />
              <Text style={styles.hint}>
                {t('auth.whatsappHint')}
              </Text>

              {error && <Text style={styles.error}>{error}</Text>}

              <Pressable
                style={[styles.button, styles.whatsappButton, loading && styles.buttonDisabled]}
                onPress={handleSendCode}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <View style={styles.buttonRow}>
                    <Svg width={20} height={20} viewBox="0 0 24 24" fill="#ffffff">
                      <Path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                    </Svg>
                    <Text style={styles.buttonText}>{t('auth.continueWithWhatsApp')}</Text>
                  </View>
                )}
              </Pressable>
            </View>
          ) : (
            <View style={styles.form}>
              <Pressable onPress={handleBack} style={styles.backLink}>
                <Text style={styles.backLinkText}>{t('auth.changePhone')}</Text>
              </Pressable>

              <Text style={styles.label}>{t('auth.verificationCode')}</Text>
              <Text style={styles.phoneSent}>{t('auth.whatsappSentTo', { phone: phoneNumber })}</Text>
              <TextInput
                style={[styles.input, styles.codeInput]}
                value={code}
                onChangeText={(text) => {
                  setCode(text.replace(/[^0-9]/g, '').slice(0, 6));
                  setError(null);
                }}
                placeholder="000000"
                placeholderTextColor={Colors.textMuted}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                maxLength={6}
                editable={!loading}
                autoFocus
              />

              {error && <Text style={styles.error}>{error}</Text>}

              <Pressable
                style={[styles.button, loading && styles.buttonDisabled]}
                onPress={handleVerifyCode}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.buttonText}>{t('auth.verify')}</Text>
                )}
              </Pressable>

              <Pressable
                onPress={handleResendCode}
                disabled={loading || resendCooldown > 0}
                style={styles.resendLink}
              >
                <Text style={[styles.resendText, resendCooldown > 0 && styles.resendDisabled]}>
                  {resendCooldown > 0
                    ? t('auth.resendCodeIn', { seconds: resendCooldown })
                    : t('auth.resendCode')}
                </Text>
              </Pressable>
            </View>
          )}
          <View style={styles.devSection}>
            <View style={styles.devDivider}>
              <View style={styles.devDividerLine} />
              <Text style={styles.devDividerText}>{t('auth.devOnly')}</Text>
              <View style={styles.devDividerLine} />
            </View>
            <Pressable
              style={[styles.devButton, loading && styles.buttonDisabled]}
              onPress={handleDevSignIn}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={Colors.text} />
              ) : (
                <Text style={styles.devButtonText}>{t('auth.devSignIn')}</Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    backgroundColor: Colors.surface,
  },
  logoImage: {
    height: 26,
    width: 96,
  },
  headerSpacer: {
    flex: 1,
  },
  langButton: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  langText: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  langChevron: {
    fontSize: 8,
    color: Colors.textMuted,
  },
  langDropdown: {
    position: 'absolute',
    top: 40,
    end: 0,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    minWidth: 140,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 6,
    zIndex: 100,
    overflow: 'hidden',
  },
  langOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.borderLight,
  },
  langOptionSelected: {
    backgroundColor: Colors.primaryBg,
  },
  langOptionText: {
    fontSize: FontSize.base,
    color: Colors.text,
  },
  langOptionTextSelected: {
    fontWeight: '600',
    color: Colors.primary,
  },
  keyboardView: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.xxl,
  },
  branding: {
    alignItems: 'center',
    marginBottom: Spacing.xxxl,
  },
  title: {
    fontSize: FontSize.xxxl,
    fontWeight: '700',
    color: Colors.text,
    letterSpacing: -0.5,
    marginBottom: Spacing.xs,
  },
  subtitle: {
    fontSize: FontSize.base,
    color: Colors.textMuted,
  },
  form: {
    gap: Spacing.md,
  },
  label: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  input: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 14,
    fontSize: FontSize.lg,
    color: Colors.text,
  },
  codeInput: {
    textAlign: 'center',
    letterSpacing: 8,
    fontSize: FontSize.xxl,
  },
  hint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
  },
  phoneSent: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: -Spacing.sm,
  },
  error: {
    fontSize: FontSize.sm,
    color: Colors.danger,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
  },
  button: {
    backgroundColor: Colors.text,
    paddingVertical: 14,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    marginTop: Spacing.sm,
  },
  whatsappButton: {
    backgroundColor: '#25D366',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: FontSize.base,
    fontWeight: '600',
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backLink: {
    marginBottom: Spacing.sm,
  },
  backLinkText: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  resendLink: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
  },
  resendText: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  resendDisabled: {
    color: Colors.textMuted,
  },
  devSection: {
    marginTop: Spacing.xxl,
    gap: Spacing.md,
  },
  devDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  devDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: Colors.border,
  },
  devDividerText: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    fontWeight: '600',
    letterSpacing: 1,
  },
  devButton: {
    borderWidth: 1.5,
    borderColor: '#F59E0B',
    backgroundColor: '#FFFBEB',
    paddingVertical: 14,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
  },
  devButtonText: {
    color: '#B45309',
    fontSize: FontSize.base,
    fontWeight: '600',
  },
});
