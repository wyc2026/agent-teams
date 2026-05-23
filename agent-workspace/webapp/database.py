"""SQLite database layer — init, connection, seed data."""
import sqlite3
import hashlib
from pathlib import Path

DB_PATH = Path(__file__).resolve().parent / "digital_employee.db"

CREATE_USERS = """CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    email TEXT,
    display_name TEXT NOT NULL,
    role_id TEXT NOT NULL REFERENCES roles(id),
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);"""

CREATE_ROLES = """CREATE TABLE IF NOT EXISTS roles (
    id TEXT PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    description TEXT DEFAULT '',
    is_builtin INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
);"""

CREATE_ROLE_SKILLS = """CREATE TABLE IF NOT EXISTS role_skills (
    id TEXT PRIMARY KEY,
    role_id TEXT NOT NULL REFERENCES roles(id),
    skill_name TEXT NOT NULL,
    enabled INTEGER DEFAULT 1,
    UNIQUE(role_id, skill_name)
);"""

CREATE_ROLE_TOOLS = """CREATE TABLE IF NOT EXISTS role_tools (
    id TEXT PRIMARY KEY,
    role_id TEXT NOT NULL REFERENCES roles(id),
    tool_name TEXT NOT NULL,
    enabled INTEGER DEFAULT 1,
    UNIQUE(role_id, tool_name)
);"""

CREATE_USER_SKILLS = """CREATE TABLE IF NOT EXISTS user_skills (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    skill_name TEXT NOT NULL,
    enabled INTEGER DEFAULT 1,
    UNIQUE(user_id, skill_name)
);"""

CREATE_USER_TOOLS = """CREATE TABLE IF NOT EXISTS user_tools (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    tool_name TEXT NOT NULL,
    enabled INTEGER DEFAULT 1,
    UNIQUE(user_id, tool_name)
);"""

CREATE_PROJECTS = """CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    status TEXT DEFAULT 'active',
    project_type TEXT DEFAULT 'custom',
    creator_id TEXT REFERENCES users(id),
    created_by_ai INTEGER DEFAULT 0,
    thread_id TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);"""

CREATE_PROJECT_MEMBERS = """CREATE TABLE IF NOT EXISTS project_members (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id),
    user_id TEXT REFERENCES users(id),
    role TEXT DEFAULT 'member',
    UNIQUE(project_id, user_id)
);"""

CREATE_TASKS = """CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id),
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    status TEXT DEFAULT 'pending',
    priority TEXT DEFAULT 'medium',
    assignee_id TEXT REFERENCES users(id),
    creator_id TEXT REFERENCES users(id),
    created_by_ai INTEGER DEFAULT 0,
    thread_id TEXT,
    due_date TEXT,
    work_mode TEXT DEFAULT 'self',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);"""

CREATE_WORK_RECORDS = """CREATE TABLE IF NOT EXISTS work_records (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    thread_id TEXT,
    summary TEXT NOT NULL,
    record_type TEXT DEFAULT 'auto',
    created_at TEXT DEFAULT (datetime('now'))
);"""

CREATE_MCP_SERVERS = """CREATE TABLE IF NOT EXISTS mcp_servers (
    name TEXT PRIMARY KEY,
    display_name TEXT DEFAULT '',
    description TEXT DEFAULT '',
    type TEXT DEFAULT 'stdio',
    command TEXT DEFAULT '',
    args TEXT DEFAULT '[]',
    url TEXT DEFAULT '',
    enabled INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
);"""

CREATE_USER_MCP_GRANTS = """CREATE TABLE IF NOT EXISTS user_mcp_grants (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    server_name TEXT NOT NULL REFERENCES mcp_servers(name),
    granted_by TEXT REFERENCES users(id),
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, server_name)
);"""

CREATE_USER_MCP_CREDENTIALS = """CREATE TABLE IF NOT EXISTS user_mcp_credentials (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    server_name TEXT NOT NULL REFERENCES mcp_servers(name),
    api_key TEXT DEFAULT '',
    extra_env TEXT DEFAULT '{}',
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, server_name)
);"""

CREATE_SKILL_REQUESTS = """CREATE TABLE IF NOT EXISTS skill_requests (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    skill_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    review_note TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    reviewed_by TEXT REFERENCES users(id),
    reviewed_at TEXT,
    UNIQUE(user_id, skill_name)
);"""

CREATE_EMPLOYEE_PROFILES = """CREATE TABLE IF NOT EXISTS employee_profiles (
    user_id TEXT PRIMARY KEY REFERENCES users(id),
    job_title TEXT DEFAULT '',
    department TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    bio TEXT DEFAULT ''
);"""

CREATE_AGENTS = """CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    agent_name TEXT UNIQUE NOT NULL,
    avatar TEXT DEFAULT '🤖',
    is_active INTEGER DEFAULT 1,
    user_id TEXT REFERENCES users(id),
    is_digital_twin INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
);"""

CREATE_AGENT_SKILLS = """CREATE TABLE IF NOT EXISTS agent_skills (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL REFERENCES agents(id),
    skill_name TEXT NOT NULL,
    enabled INTEGER DEFAULT 1,
    UNIQUE(agent_id, skill_name)
);"""

CREATE_PROJECT_DATA_SOURCES = """CREATE TABLE IF NOT EXISTS project_data_sources (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id),
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    description TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);"""

ALL_TABLES = [
    CREATE_ROLES, CREATE_USERS, CREATE_EMPLOYEE_PROFILES,
    CREATE_ROLE_SKILLS, CREATE_ROLE_TOOLS,
    CREATE_USER_SKILLS, CREATE_USER_TOOLS,
    CREATE_SKILL_REQUESTS,
    CREATE_AGENTS, CREATE_AGENT_SKILLS,
    CREATE_PROJECT_DATA_SOURCES,
    CREATE_PROJECTS, CREATE_PROJECT_MEMBERS, CREATE_TASKS,
    CREATE_WORK_RECORDS,
    CREATE_MCP_SERVERS, CREATE_USER_MCP_GRANTS, CREATE_USER_MCP_CREDENTIALS,
]

SEED_AGENTS = [
    ('agent-hardware', '硬件接入专家', '硬件设备接入与协议解析专家', 'hardware-agent', '🤖'),
    ('agent-pm', '项目经理', '项目管理与任务协调', 'pm-agent', '📋'),
    ('agent-ui', 'UI设计专家', '用户界面与交互设计', 'ui-designer', '🎨'),
    ('agent-crawler', '数据采集专家', '网络数据采集与整理分析', 'crawler-agent', '🕷'),
    ('agent-ops', '运维监控专家', '平台运维与健康监控', 'ops-agent', '🔧'),
    ('agent-skill', '技能提升专家', '技能培训与能力提升', 'skill-agent', '📚'),
    ('agent-report', '工作报告专家', '工作报告生成与汇总', 'report-agent', '📊'),
    ('agent-market', '市场分析专家', '市场分析与行业研究', 'market-agent', '📈'),
    ('agent-po', '产品经理', '需求分析与产品规划设计', 'po-agent', '📋'),
]

SEED_ROLES = [
    ('role-admin', '管理员', '平台管理', 1),
    ('role-pm', '项目经理', '项目统筹与团队管理', 1),
    ('role-po', '产品经理', '产品规划与需求分析', 1),
    ('role-dm', '开发经理', '研发管理与技术评审', 1),
    ('role-arch', '架构师', '技术设计与架构决策', 1),
    ('role-dev', '普通开发人员', '编码实现与技术文档', 1),
    ('role-ui', 'UI/交互设计师', '界面设计与用户体验', 1),
    ('role-qa', '测试人员', '质量保障与测试用例', 1),
    ('role-ops', '运维人员', '部署运维与监控告警', 1),
]


def _hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = OFF")
    return conn


def dict_from_row(row: sqlite3.Row | None) -> dict | None:
    if row is None:
        return None
    return dict(row)


def dicts_from_rows(rows: list[sqlite3.Row]) -> list[dict]:
    return [dict(r) for r in rows]


def init_db():
    conn = get_conn()
    try:
        for stmt in ALL_TABLES:
            conn.execute(stmt)
        # Migrations for existing databases
        # Migration: recreate tasks table without FK on assignee_id (to allow agent assignment)
        for col, ddl in [
            ("project_type", "ALTER TABLE projects ADD COLUMN project_type TEXT DEFAULT 'custom'"),
            ("user_id", "ALTER TABLE agents ADD COLUMN user_id TEXT REFERENCES users(id)"),
            ("is_digital_twin", "ALTER TABLE agents ADD COLUMN is_digital_twin INTEGER DEFAULT 0"),
            ("work_mode", "ALTER TABLE tasks ADD COLUMN work_mode TEXT DEFAULT 'self'"),
            ("is_public", "ALTER TABLE agents ADD COLUMN is_public INTEGER DEFAULT 1"),
            ("owner_id", "ALTER TABLE agents ADD COLUMN owner_id TEXT REFERENCES users(id)"),
            ("run_mode", "ALTER TABLE agents ADD COLUMN run_mode TEXT DEFAULT 'cloud'"),
        ]:
            try:
                conn.execute(ddl)
            except sqlite3.OperationalError:
                pass
        for rid, name, desc, builtin in SEED_ROLES:
            conn.execute(
                "INSERT OR IGNORE INTO roles (id, name, description, is_builtin) VALUES (?, ?, ?, ?)",
                (rid, name, desc, builtin),
            )
        for aid, aname, adesc, aagent, aavatar in SEED_AGENTS:
            conn.execute(
                "INSERT OR IGNORE INTO agents (id, name, description, agent_name, avatar, is_active) VALUES (?, ?, ?, ?, ?, 1)",
                (aid, aname, adesc, aagent, aavatar),
            )
        # Create default admin user if not exists
        existing = conn.execute("SELECT id FROM users WHERE id = 'admin'").fetchone()
        if not existing:
            conn.execute(
                "INSERT INTO users (id, username, password_hash, display_name, role_id) VALUES (?, ?, ?, ?, ?)",
                ('admin', 'admin', _hash_password('admin123'), '管理员', 'role-admin'),
            )
            conn.execute(
                "INSERT INTO employee_profiles (user_id, job_title, department) VALUES (?, ?, ?)",
                ('admin', '平台管理员', '管理部'),
            )
        # Auto-create digital twin agents for all users
        existing_users = conn.execute("SELECT id, username, display_name FROM users").fetchall()
        for u in existing_users:
            dt_id = 'dt-' + u['id']
            conn.execute(
                "INSERT OR IGNORE INTO agents (id, name, description, agent_name, avatar, is_active, user_id, is_digital_twin, is_public, owner_id) VALUES (?, ?, ?, ?, ?, 1, ?, 1, 0, ?)",
                (dt_id, u['display_name'] + ' 的数字分身', u['display_name'] + ' 的 AI 数字分身', 'dt-' + u['username'], '🧑‍💻', u['id'], u['id']),
            )
        # Backfill owner_id for existing digital twins
        conn.execute("UPDATE agents SET is_public = 0, owner_id = user_id WHERE is_digital_twin = 1 AND owner_id IS NULL")
        conn.commit()
    finally:
        conn.close()
