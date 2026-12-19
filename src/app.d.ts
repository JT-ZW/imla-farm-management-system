import type { SupabaseClient, User } from '@supabase/supabase-js';

declare global {
  namespace App {
    interface Locals {
      supabase: SupabaseClient | null;
      authReady: boolean;
      activeSession: () => Promise<{ user: User; id: string; expiresAt: number; context: string } | null>;
      browserContext: string | null;
      startActivity: (accessToken: string) => boolean;
      extendActivity: (id: string) => number;
      endSession: () => Promise<void>;
    }
  }
}

export {};
