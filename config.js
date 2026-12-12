// PolitikSim – config.js
// Trage hier die Werte aus Supabase ein: Project Settings > API.
// Der anon key ist öffentlich vorgesehen und durch die RLS-Regeln aus database.sql geschützt.
// Den service_role-Key niemals hier eintragen.
export const SUPABASE_URL = "https://maegnibqldewhipqclpe.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_AxV4aEGXHfL3FiNpmO52hA_SQA5R1_q";

// Name (Slug) der Edge Function, so wie er in der Funktions-URL steht: .../functions/v1/<NAME>
// Supabase vergibt im Dashboard manchmal einen anderen Slug als den Anzeigenamen (zum Beispiel "dynamic-server").
export const TICK_FUNCTION = "dynamic-service";