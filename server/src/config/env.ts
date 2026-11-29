import dotenv from "dotenv";

dotenv.config();

const MIN_SECRET_LENGTH = 32;

/**
 * The secret that signs login tokens. Anyone who knows it can forge a token
 * for any user, so the server refuses to start without a long one.
 */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET || "";

  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be set in server/.env and be at least ${MIN_SECRET_LENGTH} characters. ` +
        `Generate one with: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
    );
  }

  return secret;
}
