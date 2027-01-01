import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function cleanValue(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const supabaseUrl = cleanValue(import.meta.env.VITE_SUPABASE_URL as string | undefined);
const supabaseAnonKey = cleanValue(import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

export const isSupabaseBrowserConfigured = Boolean(
  isValidHttpUrl(supabaseUrl) && supabaseAnonKey
);

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (!isSupabaseBrowserConfigured) {
    return null;
  }
  if (!browserClient) {
    try {
      browserClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
    } catch {
      return null;
    }
  }
  return browserClient;
}
