-- 单条事务性语句。只在首次建列时导入族记，避免覆盖后续用户修改或清空的值。
DO $migration$
BEGIN
  SET LOCAL lock_timeout = '5s';
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'contacts'
        AND column_name IN ('gender', 'birth_year', 'is_deceased', 'courtesy_name')) = 4 THEN
    RETURN;
  END IF;

  ALTER TABLE public.contacts
    ADD COLUMN gender text CHECK (gender IN ('男', '女')),
    ADD COLUMN birth_year smallint CHECK (birth_year BETWEEN 1000 AND 9999),
    ADD COLUMN is_deceased boolean,
    ADD COLUMN courtesy_name text;

  WITH fields AS (
    SELECT c.id, btrim(piece) AS value, pos
    FROM public.contacts c JOIN public.people p ON p.id = c.id
    CROSS JOIN LATERAL unnest(string_to_array(p.description, '·')) WITH ORDINALITY AS f(piece, pos)
    WHERE c.tags->>'zid' IS NOT NULL AND p.description LIKE '族记·%'
  ), profile AS (
    SELECT id,
      CASE WHEN count(DISTINCT value) FILTER (WHERE value IN ('男','女')) = 1
           THEN max(value) FILTER (WHERE value IN ('男','女')) END AS gender,
      CASE WHEN count(DISTINCT value) FILTER (WHERE value ~ '^生于[0-9]{4}$') = 1
           THEN max(substring(value FROM '^生于([0-9]{4})$'))::smallint END AS birth_year,
      CASE WHEN bool_or(value = '已故') THEN true END AS is_deceased,
      CASE WHEN count(DISTINCT value) FILTER (WHERE value ~ '^字.+$') = 1
           THEN max(substring(value FROM '^字(.+)$')) END AS courtesy_name,
      string_agg(value, '·' ORDER BY pos) FILTER (
        WHERE value <> '' AND value !~ '^(族记|本人|男|女|第[0-9]+代|生于[0-9]{4}|已故|字.+|[父母配][:：].*)$'
      ) AS note
    FROM fields GROUP BY id
  ), migrated AS (
    UPDATE public.contacts c SET
      gender = profile.gender,
      birth_year = CASE WHEN profile.birth_year BETWEEN 1000 AND extract(year FROM current_date)
                        THEN profile.birth_year END,
      is_deceased = profile.is_deceased,
      courtesy_name = profile.courtesy_name
    FROM profile WHERE c.id = profile.id
    RETURNING c.id, profile.note
  )
  UPDATE public.people p SET notes = concat_ws(E'\n', nullif(p.notes, ''), m.note)
  FROM migrated m WHERE p.id = m.id AND m.note IS NOT NULL AND p.notes IS DISTINCT FROM m.note;
END
$migration$;
