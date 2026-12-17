import os
import secrets
from functools import wraps
from flask import (
    Flask,
    render_template,
    request,
    jsonify,
    session,
    redirect,
    url_for,
)
import psycopg2
from psycopg2.extras import RealDictCursor
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(
    __name__,
    template_folder=os.path.join(BASE_DIR, "templates"),
    static_folder=os.path.join(BASE_DIR, "static"),
)

app.config["SECRET_KEY"] = os.environ.get(
    "SECRET_KEY", "amigo-secreto-neon-secret-troque-em-producao"
)
ADMIN_PIN = os.environ.get("ADMIN_PIN", "natal2026")

_db_initialized = False


def get_database_url() -> str:
    url = (
        os.environ.get("POSTGRES_URL")
        or os.environ.get("DATABASE_URL")
        or os.environ.get("POSTGRES_PRISMA_URL")
        or ""
    ).strip()
    if not url:
        raise RuntimeError(
            "Variavel DATABASE_URL ou POSTGRES_URL nao configurada. "
            "Conecte o PostgreSQL Neon na Vercel ou configure o arquivo .env."
        )
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql://", 1)
    return url


def get_db():
    url = get_database_url()
    kwargs = {"cursor_factory": RealDictCursor}
    if "sslmode=" not in url and "localhost" not in url and "127.0.0.1" not in url:
        kwargs["sslmode"] = "require"
    return psycopg2.connect(url, **kwargs)


def init_db() -> None:
    global _db_initialized
    if _db_initialized:
        return
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS participants (
                    id SERIAL PRIMARY KEY,
                    name TEXT NOT NULL,
                    name_norm TEXT NOT NULL UNIQUE,
                    wishlist TEXT NOT NULL DEFAULT '',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS draws (
                    id SERIAL PRIMARY KEY,
                    giver_id INTEGER NOT NULL UNIQUE REFERENCES participants(id) ON DELETE CASCADE,
                    receiver_id INTEGER NOT NULL UNIQUE REFERENCES participants(id) ON DELETE CASCADE,
                    drawn BOOLEAN NOT NULL DEFAULT FALSE,
                    drawn_at TIMESTAMPTZ,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    CONSTRAINT chk_not_self CHECK (giver_id <> receiver_id)
                );
                """
            )
            defaults = {
                "event_name": "Amigo Secreto de Natal",
                "budget": "",
                "event_date": "",
                "draw_open": "0",
            }
            for key, value in defaults.items():
                cur.execute(
                    """
                    INSERT INTO settings (key, value)
                    VALUES (%s, %s)
                    ON CONFLICT (key) DO NOTHING
                    """,
                    (key, value),
                )
        conn.commit()
    _db_initialized = True


def normalize_name(name: str) -> str:
    return " ".join(name.strip().lower().split())


def get_settings(cur) -> dict:
    cur.execute("SELECT key, value FROM settings")
    return {row["key"]: row["value"] for row in cur.fetchall()}


def generate_derangement(ids: list[int]) -> list[tuple[int, int]]:
    """Ciclo aleatorio unico: garante que ninguem tira a si mesmo e ninguem se repete."""
    if len(ids) < 2:
        raise ValueError("Cadastre pelo menos 2 participantes para gerar o sorteio.")
    shuffled = list(ids)
    rng = secrets.SystemRandom()
    rng.shuffle(shuffled)
    n = len(shuffled)
    return [(shuffled[i], shuffled[(i + 1) % n]) for i in range(n)]


def admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not session.get("is_admin"):
            return jsonify({"error": "Acesso restrito ao organizador."}), 401
        return fn(*args, **kwargs)

    return wrapper


@app.before_request
def ensure_db():
    if request.endpoint == "static":
        return
    try:
        init_db()
    except RuntimeError as exc:
        if request.path.startswith("/api/"):
            return jsonify({"error": str(exc)}), 500
        return render_template("error.html", message=str(exc)), 500


# ===================== PAGINAS =====================

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/admin")
def admin_page():
    return render_template("admin.html", is_admin=bool(session.get("is_admin")))


@app.route("/admin/logout")
def admin_logout():
    session.pop("is_admin", None)
    return redirect(url_for("admin_page"))


# ===================== API PUBLICA (PARTICIPANTE) =====================

@app.route("/api/public/info", methods=["GET"])
def api_public_info():
    with get_db() as conn:
        with conn.cursor() as cur:
            settings = get_settings(cur)
            cur.execute(
                """
                SELECT p.id, p.name, COALESCE(d.drawn, FALSE) AS drawn
                FROM participants p
                LEFT JOIN draws d ON d.giver_id = p.id
                ORDER BY p.name ASC
                """
            )
            participants = [dict(r) for r in cur.fetchall()]
            total = len(participants)
            drawn_count = sum(1 for p in participants if p["drawn"])

    return jsonify(
        {
            "event_name": settings.get("event_name", "Amigo Secreto de Natal"),
            "budget": settings.get("budget", ""),
            "event_date": settings.get("event_date", ""),
            "draw_open": settings.get("draw_open") == "1",
            "total_participants": total,
            "drawn_count": drawn_count,
            "participants": participants,
        }
    )


@app.route("/api/spin", methods=["POST"])
def api_spin():
    """
    Participante informa seu nome e roda o sorteio.
    - Acao permitida apenas 1 vez por pessoa (controlada com lock transacional no PostgreSQL).
    - Garante que ninguem tire a si mesmo nem repita sorteados.
    """
    data = request.get_json(silent=True) or {}
    raw_name = (data.get("name") or "").strip()
    if not raw_name:
        return jsonify({"error": "Informe ou selecione o seu nome."}), 400

    norm = normalize_name(raw_name)

    with get_db() as conn:
        with conn.cursor() as cur:
            settings = get_settings(cur)
            if settings.get("draw_open") != "1":
                return (
                    jsonify(
                        {
                            "error": "O sorteio ainda nao foi liberado pelo organizador."
                        }
                    ),
                    403,
                )

            cur.execute(
                "SELECT id, name FROM participants WHERE name_norm = %s",
                (norm,),
            )
            giver = cur.fetchone()
            if not giver:
                return (
                    jsonify(
                        {
                            "error": "Nome nao encontrado na lista. Verifique se digitou exatamente como foi cadastrado."
                        }
                    ),
                    404,
                )

            # Lock exclusivo na linha do participante para impedir duplo clique / concorrencia
            cur.execute(
                """
                SELECT d.id, d.drawn, d.drawn_at, r.name AS receiver_name, r.wishlist AS receiver_wishlist
                FROM draws d
                JOIN participants r ON r.id = d.receiver_id
                WHERE d.giver_id = %s
                FOR UPDATE
                """,
                (giver["id"],),
            )
            draw_row = cur.fetchone()

            if not draw_row:
                return (
                    jsonify(
                        {
                            "error": "Sorteio ainda nao preparado para este participante. Avise o organizador."
                        }
                    ),
                    400,
                )

            if draw_row["drawn"]:
                return (
                    jsonify(
                        {
                            "error": f"{giver['name']}, voce ja realizou o seu sorteio! Cada participante pode rodar apenas 1 vez.",
                            "already_drawn": True,
                        }
                    ),
                    409,
                )

            cur.execute(
                """
                UPDATE draws
                SET drawn = TRUE, drawn_at = NOW()
                WHERE id = %s
                """,
                (draw_row["id"],),
            )
        conn.commit()

    return jsonify(
        {
            "ok": True,
            "giver_name": giver["name"],
            "receiver_name": draw_row["receiver_name"],
            "receiver_wishlist": draw_row["receiver_wishlist"] or "",
        }
    )


# ===================== API ADMIN (ORGANIZADOR) =====================

@app.route("/api/admin/login", methods=["POST"])
def api_admin_login():
    data = request.get_json(silent=True) or {}
    pin = (data.get("pin") or "").strip()
    if secrets.compare_digest(pin, ADMIN_PIN):
        session["is_admin"] = True
        return jsonify({"ok": True})
    return jsonify({"error": "Senha incorreta."}), 401


@app.route("/api/admin/state", methods=["GET"])
@admin_required
def api_admin_state():
    with get_db() as conn:
        with conn.cursor() as cur:
            settings = get_settings(cur)
            cur.execute(
                """
                SELECT
                    p.id,
                    p.name,
                    p.wishlist,
                    COALESCE(d.drawn, FALSE) AS drawn,
                    d.drawn_at
                FROM participants p
                LEFT JOIN draws d ON d.giver_id = p.id
                ORDER BY p.id ASC
                """
            )
            participants = []
            for row in cur.fetchall():
                item = dict(row)
                item["drawn_at"] = (
                    item["drawn_at"].isoformat() if item["drawn_at"] else None
                )
                participants.append(item)

            cur.execute("SELECT COUNT(*) AS cnt FROM draws")
            has_draw = cur.fetchone()["cnt"] > 0

    return jsonify(
        {
            "settings": settings,
            "participants": participants,
            "has_draw": has_draw,
            "draw_open": settings.get("draw_open") == "1",
        }
    )


@app.route("/api/admin/settings", methods=["POST"])
@admin_required
def api_admin_settings():
    data = request.get_json(silent=True) or {}
    event_name = (data.get("event_name") or "Amigo Secreto de Natal").strip()[:100]
    budget = (data.get("budget") or "").strip()[:60]
    event_date = (data.get("event_date") or "").strip()[:60]

    with get_db() as conn:
        with conn.cursor() as cur:
            for key, value in [
                ("event_name", event_name or "Amigo Secreto de Natal"),
                ("budget", budget),
                ("event_date", event_date),
            ]:
                cur.execute(
                    """
                    INSERT INTO settings (key, value)
                    VALUES (%s, %s)
                    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
                    """,
                    (key, value),
                )
        conn.commit()
    return jsonify({"ok": True})


@app.route("/api/admin/participants", methods=["POST"])
@admin_required
def api_admin_add_participants():
    data = request.get_json(silent=True) or {}
    bulk_text = data.get("bulk")
    added = []
    skipped = []

    with get_db() as conn:
        with conn.cursor() as cur:
            settings = get_settings(cur)
            if settings.get("draw_open") == "1":
                return (
                    jsonify(
                        {
                            "error": "O sorteio ja esta liberado. Resete o sorteio antes de alterar os participantes."
                        }
                    ),
                    409,
                )

            entries = []
            if bulk_text is not None:
                lines = [ln.strip() for ln in str(bulk_text).splitlines() if ln.strip()]
                if not lines:
                    return jsonify({"error": "Informe pelo menos um nome."}), 400
                for line in lines:
                    parts = [p.strip() for p in line.split("-", 1)]
                    name = parts[0][:80]
                    wishlist = parts[1][:200] if len(parts) > 1 else ""
                    if name:
                        entries.append((name, wishlist))
            else:
                name = (data.get("name") or "").strip()[:80]
                wishlist = (data.get("wishlist") or "").strip()[:200]
                if not name:
                    return jsonify({"error": "O nome e obrigatorio."}), 400
                entries.append((name, wishlist))

            for name, wishlist in entries:
                norm = normalize_name(name)
                cur.execute(
                    """
                    INSERT INTO participants (name, name_norm, wishlist)
                    VALUES (%s, %s, %s)
                    ON CONFLICT (name_norm) DO NOTHING
                    RETURNING id
                    """,
                    (name, norm, wishlist),
                )
                if cur.fetchone():
                    added.append(name)
                else:
                    skipped.append(name)

            if not added and bulk_text is None:
                return jsonify({"error": f"'{entries[0][0]}' ja esta cadastrado."}), 409

            if added:
                cur.execute("DELETE FROM draws")
        conn.commit()

    return jsonify({"ok": True, "added": added, "skipped": skipped})


@app.route("/api/admin/participants/<int:participant_id>", methods=["DELETE"])
@admin_required
def api_admin_delete_participant(participant_id: int):
    with get_db() as conn:
        with conn.cursor() as cur:
            settings = get_settings(cur)
            if settings.get("draw_open") == "1":
                return (
                    jsonify(
                        {
                            "error": "Resete o sorteio antes de remover participantes."
                        }
                    ),
                    409,
                )
            cur.execute("DELETE FROM participants WHERE id = %s", (participant_id,))
            if cur.rowcount == 0:
                return jsonify({"error": "Participante nao encontrado."}), 404
            cur.execute("DELETE FROM draws")
        conn.commit()
    return jsonify({"ok": True})


@app.route("/api/admin/draw/start", methods=["POST"])
@admin_required
def api_admin_start_draw():
    """Gera o emparelhamento completo sem repeticoes no PostgreSQL e libera para os participantes rodarem."""
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM participants ORDER BY id ASC")
            ids = [row["id"] for row in cur.fetchall()]
            if len(ids) < 2:
                return (
                    jsonify(
                        {
                            "error": "Cadastre pelo menos 2 participantes (ideal: 3 ou mais) para iniciar o sorteio."
                        }
                    ),
                    400,
                )

            pairs = generate_derangement(ids)
            cur.execute("DELETE FROM draws")
            for giver_id, receiver_id in pairs:
                cur.execute(
                    """
                    INSERT INTO draws (giver_id, receiver_id, drawn)
                    VALUES (%s, %s, FALSE)
                    """,
                    (giver_id, receiver_id),
                )
            cur.execute(
                """
                INSERT INTO settings (key, value)
                VALUES ('draw_open', '1')
                ON CONFLICT (key) DO UPDATE SET value = '1'
                """
            )
        conn.commit()

    return jsonify({"ok": True, "total": len(pairs)})


@app.route("/api/admin/draw/reset", methods=["POST"])
@admin_required
def api_admin_reset_draw():
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM draws")
            cur.execute(
                """
                INSERT INTO settings (key, value)
                VALUES ('draw_open', '0')
                ON CONFLICT (key) DO UPDATE SET value = '0'
                """
            )
        conn.commit()
    return jsonify({"ok": True})


@app.route("/api/admin/participants/clear", methods=["POST"])
@admin_required
def api_admin_clear_all():
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM draws")
            cur.execute("DELETE FROM participants")
            cur.execute(
                """
                INSERT INTO settings (key, value)
                VALUES ('draw_open', '0')
                ON CONFLICT (key) DO UPDATE SET value = '0'
                """
            )
        conn.commit()
    return jsonify({"ok": True})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=True)
