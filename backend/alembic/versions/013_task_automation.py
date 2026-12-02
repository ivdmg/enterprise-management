"""Add tenant-scoped employee identities and durable task delivery jobs."""

from alembic import op

revision = "013_task_automation"
down_revision = "012_business_audit"


def upgrade():
    op.execute("""
        CREATE TABLE task_staff (
            company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
            id uuid NOT NULL DEFAULT gen_random_uuid(),
            code varchar(64) NOT NULL,
            name varchar(255) NOT NULL,
            role varchar(100) NOT NULL,
            active boolean NOT NULL DEFAULT true,
            telegram_chat_id bigint CHECK (telegram_chat_id > 0),
            PRIMARY KEY (company_id, id),
            UNIQUE (company_id, code),
            UNIQUE (telegram_chat_id)
        )
    """)
    op.execute("""
        CREATE TABLE task_telegram_invites (
            token_hash text PRIMARY KEY,
            company_id uuid NOT NULL,
            staff_id uuid NOT NULL,
            expires_at timestamptz NOT NULL,
            used_at timestamptz,
            FOREIGN KEY (company_id, staff_id) REFERENCES task_staff(company_id,id) ON DELETE CASCADE
        )
    """)
    op.execute("CREATE INDEX ix_task_telegram_invites_staff ON task_telegram_invites(company_id, staff_id)")
    op.execute("""
        ALTER TABLE operational_tasks
            ADD COLUMN staff_id uuid,
            ADD COLUMN sheet_task_id text,
            ADD CONSTRAINT uq_operational_tasks_company_id_id UNIQUE(company_id,id),
            ADD CONSTRAINT uq_operational_tasks_sheet_task_id UNIQUE(company_id,sheet_task_id),
            ADD CONSTRAINT fk_operational_tasks_staff FOREIGN KEY(company_id,staff_id)
                REFERENCES task_staff(company_id,id)
    """)
    op.execute("CREATE INDEX ix_operational_tasks_staff ON operational_tasks(company_id, staff_id, due_date) WHERE deleted_at IS NULL")
    op.execute("""
        CREATE TABLE task_delivery (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            company_id uuid NOT NULL,
            task_id uuid NOT NULL,
            kind text NOT NULL CHECK (kind IN ('telegram','sheets')),
            status text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','waiting_link','sent','failed','skipped')),
            attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
            available_at timestamptz NOT NULL DEFAULT now(),
            last_error text,
            delivered_at timestamptz,
            UNIQUE (company_id,task_id,kind),
            FOREIGN KEY (company_id,task_id) REFERENCES operational_tasks(company_id,id) ON DELETE CASCADE
        )
    """)
    op.execute("CREATE INDEX ix_task_delivery_pending ON task_delivery(company_id, kind, available_at) WHERE status = 'pending'")
    op.execute("""
        CREATE TABLE task_digest (
            company_id uuid NOT NULL,
            staff_id uuid NOT NULL,
            day date NOT NULL,
            PRIMARY KEY (company_id,staff_id,day),
            FOREIGN KEY (company_id,staff_id) REFERENCES task_staff(company_id,id) ON DELETE CASCADE
        )
    """)
    tenant = "NULLIF(current_setting('app.company_id', true), '')::uuid"
    for table in ("task_staff", "task_telegram_invites", "task_delivery", "task_digest"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING (company_id = {tenant}) WITH CHECK (company_id = {tenant})")

    op.execute("""
        CREATE FUNCTION public.task_telegram_invite_company(p_token_hash text) RETURNS uuid
        LANGUAGE sql SECURITY DEFINER SET search_path TO pg_catalog, pg_temp AS $$
            SELECT i.company_id FROM public.task_telegram_invites i
            JOIN public.task_staff s ON (s.company_id,s.id)=(i.company_id,i.staff_id)
            JOIN public.companies c ON c.id=i.company_id
            WHERE i.token_hash=p_token_hash AND i.used_at IS NULL AND i.expires_at>now() AND s.active AND c.is_active
        $$
    """)
    op.execute("""
        CREATE FUNCTION public.task_telegram_chat_company(p_chat_id bigint) RETURNS uuid
        LANGUAGE sql SECURITY DEFINER SET search_path TO pg_catalog, pg_temp AS $$
            SELECT s.company_id FROM public.task_staff s JOIN public.companies c ON c.id=s.company_id
            WHERE s.telegram_chat_id=p_chat_id AND s.active AND c.is_active
        $$
    """)
    op.execute("""
        CREATE FUNCTION public.task_telegram_enabled_companies() RETURNS SETOF uuid
        LANGUAGE sql SECURITY DEFINER SET search_path TO pg_catalog, pg_temp AS $$
            SELECT DISTINCT s.company_id FROM public.task_staff s JOIN public.companies c ON c.id=s.company_id
            WHERE s.active AND c.is_active
        $$
    """)
    for signature in ("task_telegram_invite_company(text)", "task_telegram_chat_company(bigint)", "task_telegram_enabled_companies()"):
        op.execute(f"REVOKE ALL ON FUNCTION public.{signature} FROM PUBLIC")


def downgrade():
    op.execute("DROP FUNCTION public.task_telegram_enabled_companies()")
    op.execute("DROP FUNCTION public.task_telegram_chat_company(bigint)")
    op.execute("DROP FUNCTION public.task_telegram_invite_company(text)")
    for table in ("task_digest", "task_delivery", "task_telegram_invites"):
        op.drop_table(table)
    op.execute("""
        ALTER TABLE operational_tasks DROP CONSTRAINT fk_operational_tasks_staff,
          DROP CONSTRAINT uq_operational_tasks_sheet_task_id,
          DROP CONSTRAINT uq_operational_tasks_company_id_id,
          DROP COLUMN sheet_task_id, DROP COLUMN staff_id
    """)
    op.drop_table("task_staff")
