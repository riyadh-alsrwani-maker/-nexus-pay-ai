-- ==================================================
-- NEXUS PAY AI
-- CENTRAL FINANCIAL DATABASE
-- Version 1.0.0
-- ==================================================

PRAGMA foreign_keys = ON;

-- 1. USERS
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user'
        CHECK (role IN ('owner', 'admin', 'user')),
    account_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (account_status IN ('pending', 'active', 'suspended')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. FINANCIAL ACCOUNTS
CREATE TABLE IF NOT EXISTS financial_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    account_name TEXT NOT NULL,
    account_type TEXT NOT NULL,
    asset_code TEXT NOT NULL,
    provider_name TEXT,
    external_reference TEXT,
    account_status TEXT NOT NULL DEFAULT 'active'
        CHECK (account_status IN ('active', 'inactive', 'suspended')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (owner_id)
        REFERENCES users(id)
        ON DELETE RESTRICT
);

-- 3. JOURNAL ENTRIES
CREATE TABLE IF NOT EXISTS journal_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reference_code TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    entry_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (entry_status IN ('pending', 'posted', 'reversed')),
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (created_by)
        REFERENCES users(id)
        ON DELETE RESTRICT
);

-- 4. JOURNAL LINES
CREATE TABLE IF NOT EXISTS journal_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    journal_entry_id INTEGER NOT NULL,
    account_id INTEGER NOT NULL,
    asset_code TEXT NOT NULL,
    amount_atoms TEXT NOT NULL,
    asset_decimals INTEGER NOT NULL,
    direction TEXT NOT NULL
        CHECK (direction IN ('debit', 'credit')),

    FOREIGN KEY (journal_entry_id)
        REFERENCES journal_entries(id)
        ON DELETE RESTRICT,

    FOREIGN KEY (account_id)
        REFERENCES financial_accounts(id)
        ON DELETE RESTRICT
);

-- 5. INVESTMENT POSITIONS
CREATE TABLE IF NOT EXISTS investment_positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    investment_name TEXT NOT NULL,
    asset_code TEXT NOT NULL,
    investment_type TEXT NOT NULL,
    invested_atoms TEXT NOT NULL,
    current_value_atoms TEXT,
    asset_decimals INTEGER NOT NULL,
    investment_status TEXT NOT NULL DEFAULT 'proposed'
        CHECK (
            investment_status IN (
                'proposed',
                'pending_approval',
                'active',
                'closed',
                'rejected'
            )
        ),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (owner_id)
        REFERENCES users(id)
        ON DELETE RESTRICT
);

-- 6. PROFIT ALLOCATIONS
CREATE TABLE IF NOT EXISTS profit_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    asset_code TEXT NOT NULL,
    total_profit_atoms TEXT NOT NULL,
    reinvestment_atoms TEXT NOT NULL DEFAULT '0',
    owner_distribution_atoms TEXT NOT NULL DEFAULT '0',
    allocation_status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (owner_id)
        REFERENCES users(id)
        ON DELETE RESTRICT
);

-- 7. FINANCIAL APPROVAL REQUESTS
CREATE TABLE IF NOT EXISTS approval_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    requested_by INTEGER NOT NULL,
    operation_type TEXT NOT NULL,
    amount_atoms TEXT,
    asset_code TEXT,
    operation_details TEXT NOT NULL,
    approval_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
            approval_status IN (
                'pending',
                'approved',
                'rejected',
                'cancelled'
            )
        ),
    reviewed_by INTEGER,
    reviewed_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (requested_by)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    FOREIGN KEY (reviewed_by)
        REFERENCES users(id)
        ON DELETE RESTRICT
);

-- 8. AUDIT LOGS
CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    action TEXT NOT NULL,
    resource_type TEXT,
    resource_id TEXT,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE RESTRICT
);

-- 9. INDEXES
CREATE INDEX IF NOT EXISTS idx_accounts_owner
ON financial_accounts(owner_id);

CREATE INDEX IF NOT EXISTS idx_journal_status
ON journal_entries(entry_status);

CREATE INDEX IF NOT EXISTS idx_journal_lines_entry
ON journal_lines(journal_entry_id);

CREATE INDEX IF NOT EXISTS idx_investments_owner
ON investment_positions(owner_id);

CREATE INDEX IF NOT EXISTS idx_profit_owner
ON profit_allocations(owner_id);

CREATE INDEX IF NOT EXISTS idx_approvals_status
ON approval_requests(approval_status);

CREATE INDEX IF NOT EXISTS idx_audit_user
ON audit_logs(user_id);

-- ==================================================
-- END OF NEXUS DATABASE SCHEMA
-- ==================================================
-- ==================================================
-- 10. SECURE OWNER SESSIONS
-- ==================================================

CREATE TABLE IF NOT EXISTS owner_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    user_id INTEGER NOT NULL,

    token_hash TEXT NOT NULL UNIQUE,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    expires_at TEXT NOT NULL,

    last_seen_at TEXT,

    revoked_at TEXT,

    FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE RESTRICT
);

-- Session lookup
CREATE INDEX IF NOT EXISTS idx_owner_sessions_user
ON owner_sessions(user_id);

CREATE INDEX IF NOT EXISTS idx_owner_sessions_expiry
ON owner_sessions(expires_at);

-- Prevent multiple owner accounts
CREATE UNIQUE INDEX IF NOT EXISTS idx_single_owner
ON users(role)
WHERE role = 'owner';

-- ==================================================
-- END OF OWNER SECURITY SCHEMA
-- ==================================================
