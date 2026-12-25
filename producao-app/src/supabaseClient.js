import { createClient } from '@supabase/supabase-js'

// Na Vercel, VITE_SUPABASE_URL/ANON_KEY apontam para o Supabase do servidor da empresa (desde 25/12/2026).
// Sem elas, cai no banco online antigo (só como caminho de volta).
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://giendnvcmkaqdminmeyz.supabase.co'
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ||'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdpZW5kbnZjbWthcWRtaW5tZXl6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3MzEwNzU0MjAsImV4cCI6MjA0NjY1MTQyMH0.Ys5rggtFvbrI-YBPseR41JVRv5QI4TDHVNBChPN9GB8'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
