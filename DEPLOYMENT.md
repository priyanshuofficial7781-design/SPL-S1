# Shrihati Premier League (SPL) Season 1 — Deployment & Setup Guide

Complete free-tier production stack using **GitHub**, **Cloudflare Pages**, and **Supabase**.

---

## 1. Supabase Free Tier Setup (Database, Auth & Private Storage)

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase Dashboard and execute the migration scripts in order:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_rls_and_storage.sql`
3. Verify under **Storage** that the `spl-private-media` bucket exists and is marked **Private** (`public = false`).
4. Create your Tournament Admin account:
   - Go to **Authentication -> Users -> Add User** (Email + Strong Password).
   - Run `supabase/seed.sql` (updating the email if different) in the **SQL Editor** so that user is registered in `public.admin_users`.
5. Copy your keys from **Project Settings -> API**:
   - `Project URL` -> `VITE_SUPABASE_URL`
   - `anon public` key -> `VITE_SUPABASE_ANON_KEY`
   - `service_role` key -> `SUPABASE_SERVICE_ROLE_KEY` (keep strictly server-side!)

---

## 2. Optional Cloudflare Turnstile (Free Anti-Bot CAPTCHA)

1. In your Cloudflare Dashboard, open **Turnstile -> Add Widget**.
2. Add your Cloudflare Pages domain (`*.pages.dev` and custom domain).
3. Copy the **Site Key** (`VITE_TURNSTILE_SITE_KEY`) and **Secret Key** (`TURNSTILE_SECRET_KEY`).
4. *Note:* Even without Turnstile keys, the server automatically enforces a signed single-use challenge and IP rate limiting.

---

## 3. Cloudflare Pages Deployment (Free Tier)

1. Push this repository to a **GitHub** repository.
2. Open **Cloudflare Dashboard -> Workers & Pages -> Create -> Pages -> Connect to Git**.
3. Configure build settings:
   - **Framework preset**: `Vite`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Add **Environment Variables** in Cloudflare Pages Settings (for both Production and Preview):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (encrypt/secret)
   - `SPL_SESSION_SECRET` (random 64-char hex string, encrypt/secret)
   - `SPL_UPI_ID` (your official tournament UPI ID, e.g. `spl.shrihati@upi`)
   - `SPL_UPI_NAME` (`Shrihati Premier League`)
   - Optional: `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`
5. Deploy! Cloudflare automatically compiles both the Vite frontend (`dist/`) and the secure server-side API endpoints (`functions/api/**`).

---

## 4. Local Development & Preview

1. Copy `.env.example` to `.env` (optional—works out-of-the-box in local full-stack preview mode with file-backed persistence in `.data/`).
2. Run `npm install` and `npm run dev` (starts Express + Vite on port `3000`).
3. On first visit to `/admin` in local mode (when `SPL_ADMIN_PASSCODE` and Supabase are not configured), use the **First-Run Admin Setup** form to claim your admin password securely (`scrypt`-hashed on the server).
