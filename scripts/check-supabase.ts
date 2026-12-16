import { assertSupabaseTarget, supabaseEnabled } from "../app/services/supabase-config.server";

if (supabaseEnabled()) assertSupabaseTarget();
