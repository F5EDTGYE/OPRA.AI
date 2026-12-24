import { createClient } from "@supabase/supabase-js";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
// Browser client. Data access is enforced by Row Level Security.
export const supabase = url && key ? createClient(url, key) : null;
