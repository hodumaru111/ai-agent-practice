"""Personal-schema RAG storage for shared Supabase projects.

Connects with the student's own DB account (DB_* env vars, same pattern as api/crud.py) and only
touches objects in DB_SCHEMA. No Supabase service role key. Enabled by RAG_DB_BACKEND=personal
(or its alias RAG_DB_BACKEND=postgres).
"""
import os

ENABLED_VALUES = frozenset({"personal", "postgres"})


def enabled() -> bool:
    return os.getenv("RAG_DB_BACKEND", "").strip().lower() in ENABLED_VALUES


def _schema() -> str:
    return os.environ["DB_SCHEMA"]


def connect():
    import psycopg
    conn = psycopg.connect(
        host=os.environ["DB_HOST"], port=int(os.environ["DB_PORT"]), dbname=os.environ["DB_NAME"],
        user=os.environ["DB_USER"], password=os.environ["DB_PASSWORD"], sslmode=os.environ["DB_SSLMODE"],
        connect_timeout=10)
    try:
        with conn.cursor() as cur:
            cur.execute("select current_user, current_schema()")
            user, schema = cur.fetchone()
        # Fail closed: never write to or read from anything but the student's own account and schema.
        if user != os.environ["DB_USER"].split(".")[0] or schema != _schema():
            raise PermissionError("personal DB account/schema mismatch")
        return conn
    except Exception:
        conn.close()
        raise


def _vector(values) -> str:
    return "[" + ",".join(repr(float(x)) for x in values) + "]"


def upsert_chunks(rows: list[dict]) -> int:
    from psycopg import sql
    query = sql.SQL(
        "insert into {}.poc_chunks (id, source, page, content, embedding) "
        "values (%s, %s, %s, %s, %s::extensions.vector) "
        "on conflict (id) do update set source = excluded.source, page = excluded.page, "
        "content = excluded.content, embedding = excluded.embedding").format(sql.Identifier(_schema()))
    params = [(r["id"], r["source"], r["page"], r["content"], _vector(r["embedding"])) for r in rows]
    with connect() as conn, conn.cursor() as cur:
        cur.executemany(query, params)
    return len(params)


def match_chunks(vector, match_count: int = 4) -> list[dict]:
    from psycopg import sql
    query = sql.SQL(
        "select id, source, page, content, similarity "
        "from {}.poc_match_chunks(%s::extensions.vector, %s)").format(sql.Identifier(_schema()))
    with connect() as conn, conn.cursor() as cur:
        cur.execute(query, (_vector(vector), match_count))
        cols = [d.name for d in cur.description]
        return [dict(zip(cols, row)) for row in cur.fetchall()]