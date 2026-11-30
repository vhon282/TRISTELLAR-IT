-- Enable Supabase Realtime replication for shared cmms_state snapshot
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.cmms_state;
EXCEPTION
  WHEN duplicate_object OR undefined_object THEN NULL;
END $$;
