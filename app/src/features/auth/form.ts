import { translate } from '@/i18n';
import type { LoginRequest, RegisterRequest } from '@/types/api';

/**
 * Limits for the account forms. The API enforces the same limits (`AuthLimits` in
 * backend/src/LinkUp.Api/Dtos/AuthDtos.cs), so keep both in sync.
 */
export const AuthLimits = {
  emailMaxLength: 254,
  passwordMinLength: 8,
  passwordMaxLength: 128,
  displayNameMaxLength: 50,
} as const;

export type AuthForm = {
  email: string;
  password: string;
  /** Only used when registering. */
  displayName: string;
};

export type AuthErrors = Partial<Record<keyof AuthForm, string>>;

export const emptyAuthForm: AuthForm = { email: '', password: '', displayName: '' };

// Deliberately as lenient as the server's check: something@something. Real validation is the server's.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;

function validateEmail(email: string): string | undefined {
  const value = email.trim();
  if (!value) return translate('auth.emailRequired');
  if (value.length > AuthLimits.emailMaxLength || !EMAIL_PATTERN.test(value)) {
    return translate('auth.emailInvalid');
  }
}

export function validateLogin(form: AuthForm): AuthErrors {
  const errors: AuthErrors = {};

  const email = validateEmail(form.email);
  if (email) errors.email = email;

  if (!form.password) errors.password = translate('auth.passwordRequired');
  else if (form.password.length > AuthLimits.passwordMaxLength) {
    errors.password = translate('auth.passwordMax', { value: AuthLimits.passwordMaxLength });
  }

  return errors;
}

export function validateRegister(form: AuthForm): AuthErrors {
  const errors: AuthErrors = {};

  const email = validateEmail(form.email);
  if (email) errors.email = email;

  if (form.password.length < AuthLimits.passwordMinLength) {
    errors.password = translate('auth.minLength', { value: AuthLimits.passwordMinLength });
  } else if (form.password.length > AuthLimits.passwordMaxLength) {
    errors.password = translate('auth.maxLength', { value: AuthLimits.passwordMaxLength });
  }

  const displayName = form.displayName.trim();
  if (!displayName) errors.displayName = translate('auth.nameRequired');
  else if (displayName.length > AuthLimits.displayNameMaxLength) {
    errors.displayName = translate('auth.maxLength', { value: AuthLimits.displayNameMaxLength });
  }

  return errors;
}

/** Passwords are sent exactly as typed: spaces can be part of one. */
export function toLoginRequest(form: AuthForm): LoginRequest {
  return { email: form.email.trim(), password: form.password };
}

export function toRegisterRequest(form: AuthForm): RegisterRequest {
  return { ...toLoginRequest(form), displayName: form.displayName.trim() };
}
