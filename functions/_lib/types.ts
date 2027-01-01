export interface CloudflareEnv {
  VITE_SUPABASE_URL: string;
  VITE_SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SPL_SESSION_SECRET: string;
  SPL_UPI_ID?: string;
  SPL_UPI_NAME?: string;
  SPL_ADMIN_EMAIL?: string;
  VITE_TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
}

export interface PagesContext {
  request: Request;
  env: CloudflareEnv;
  params: Record<string, string>;
}
