import { jsonResponse, signPayloadWeb } from '../_lib/security.ts';
import type { PagesContext } from '../_lib/types.ts';

export const onRequestGet = async ({ env }: PagesContext): Promise<Response> => {
  const rand = new Uint8Array(2);
  crypto.getRandomValues(rand);
  const a = 2 + (rand[0] % 16);
  const b = 1 + (rand[1] % 11);
  const nonce = crypto.randomUUID();
  const secret = env.SPL_SESSION_SECRET || env.SUPABASE_SERVICE_ROLE_KEY;
  const challengeToken = await signPayloadWeb({ ans: a + b, nonce }, secret, 600);
  return jsonResponse({
    challengeToken,
    question: `Security Check: What is ${a} + ${b}?`,
  });
};
