-- Baseline: today's schema as `alembic upgrade heads` builds it, minus procrastinate's tables and
-- alembic_version. Constraint and index names match Alembic's, so a schema dump of both is equal.

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

CREATE TABLE users (
    id uuid NOT NULL,
    email varchar(320) NOT NULL,
    password_hash varchar,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pk_users PRIMARY KEY (id),
    CONSTRAINT uq_users_email UNIQUE (email)
);

CREATE TABLE categories (
    id uuid NOT NULL,
    user_id uuid,
    name varchar(100) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pk_categories PRIMARY KEY (id),
    CONSTRAINT fk_categories_user_id_users FOREIGN KEY (user_id) REFERENCES users (id)
);
CREATE UNIQUE INDEX uq_categories_user_id_lower_name ON categories (user_id, lower(name));
CREATE UNIQUE INDEX uq_categories_global_lower_name ON categories (lower(name)) WHERE user_id IS NULL;

CREATE TABLE tags (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    name varchar(50) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pk_tags PRIMARY KEY (id),
    CONSTRAINT fk_tags_user_id_users FOREIGN KEY (user_id) REFERENCES users (id)
);
CREATE UNIQUE INDEX uq_tags_user_id_lower_name ON tags (user_id, lower(name));

CREATE TABLE expenses (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    amount numeric(12, 2) NOT NULL,
    currency char(3) NOT NULL DEFAULT 'PLN',
    date date NOT NULL,
    description varchar(500),
    source_url text,
    is_planned boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    category_id uuid,
    CONSTRAINT pk_expenses PRIMARY KEY (id),
    CONSTRAINT ck_expenses_amount_positive CHECK (amount > 0),
    CONSTRAINT ck_expenses_currency_code CHECK (currency ~ '^[A-Z]{3}$'),
    CONSTRAINT fk_expenses_user_id_users FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT fk_expenses_category_id_categories FOREIGN KEY (category_id)
        REFERENCES categories (id) ON DELETE SET NULL
);
CREATE INDEX ix_expenses_user_id_date ON expenses (user_id, date DESC);
CREATE INDEX ix_expenses_category_id ON expenses (category_id);

CREATE TABLE expense_tags (
    expense_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    CONSTRAINT pk_expense_tags PRIMARY KEY (expense_id, tag_id),
    CONSTRAINT fk_expense_tags_expense_id_expenses FOREIGN KEY (expense_id)
        REFERENCES expenses (id) ON DELETE CASCADE,
    CONSTRAINT fk_expense_tags_tag_id_tags FOREIGN KEY (tag_id)
        REFERENCES tags (id) ON DELETE CASCADE
);
CREATE INDEX ix_expense_tags_tag_id ON expense_tags (tag_id);

CREATE TABLE receipts (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    file_path text NOT NULL,
    content_type varchar(50) NOT NULL,
    status varchar(20) NOT NULL DEFAULT 'pending',
    raw_text text,
    ocr_metadata jsonb,
    error text,
    expense_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pk_receipts PRIMARY KEY (id),
    CONSTRAINT uq_receipts_expense_id UNIQUE (expense_id),
    CONSTRAINT ck_receipts_status CHECK (status IN ('pending', 'processing', 'done', 'failed')),
    CONSTRAINT fk_receipts_expense_id_expenses FOREIGN KEY (expense_id)
        REFERENCES expenses (id) ON DELETE SET NULL,
    CONSTRAINT fk_receipts_user_id_users FOREIGN KEY (user_id) REFERENCES users (id)
);
CREATE INDEX ix_receipts_user_id_created_at ON receipts (user_id, created_at DESC);

CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER expenses_set_updated_at BEFORE UPDATE ON expenses
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER categories_set_updated_at BEFORE UPDATE ON categories
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER receipts_set_updated_at BEFORE UPDATE ON receipts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Global categories: fixed ids, as in the Alembic migration.
INSERT INTO categories (id, user_id, name) VALUES
    ('0b6f1a10-0000-4000-8000-000000000001', NULL, 'Groceries'),
    ('0b6f1a10-0000-4000-8000-000000000002', NULL, 'Transport'),
    ('0b6f1a10-0000-4000-8000-000000000003', NULL, 'Housing'),
    ('0b6f1a10-0000-4000-8000-000000000004', NULL, 'Health'),
    ('0b6f1a10-0000-4000-8000-000000000005', NULL, 'Entertainment'),
    ('0b6f1a10-0000-4000-8000-000000000006', NULL, 'Music gear'),
    ('0b6f1a10-0000-4000-8000-000000000007', NULL, 'Other');
