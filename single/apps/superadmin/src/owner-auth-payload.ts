export function buildOwnerLoginPayload(email: string, password: string, mfaCode: string) {
  const normalizedMfaCode = mfaCode.trim();
  return {
    email: email.trim().toLowerCase(),
    password,
    ...(normalizedMfaCode ? { mfaCode: normalizedMfaCode } : {}),
  };
}
