DO $$
DECLARE
	target record;
BEGIN
	FOR target IN
		SELECT schemaname, tablename FROM pg_tables WHERE schemaname = 'public'
	LOOP
		EXECUTE format(
			'ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',
			target.schemaname,
			target.tablename
		);
	END LOOP;
END $$;
