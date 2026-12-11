import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

if (!url || !secretKey) {
  console.warn(
    "SUPABASE_URL or SUPABASE_SECRET_KEY is not set. Recipe storage and login checks are disabled. Copy backend/env.example to backend/.env.local and ask the database owner for the team keys.",
  );
}

// Null when not configured. Search still scrapes live, but requireUser returns 503 until keys are set.
// persistSession is off because this client only runs on the server.
export const supabase =
  url && secretKey ? createClient(url, secretKey, { auth: { persistSession: false } }) : null;
