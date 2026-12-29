-- 由管理员为本人记录设置标记，不依赖姓名或手机号。
DO $migration$
BEGIN
  SET LOCAL lock_timeout = '5s';
  ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS is_self boolean NOT NULL DEFAULT false;
  CREATE UNIQUE INDEX IF NOT EXISTS contacts_one_self ON public.contacts (is_self) WHERE is_self;
END
$migration$;
