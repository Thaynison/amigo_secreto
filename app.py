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


def generate_unique_pin(cur) -> str:
    """Gera um PIN numerico unico de 6 digitos para o participante."""
    for _ in range(50):
        pin = f"{secrets.randbelow(900000) + 100000}"
        cur.execute("SELECT 1 FROM participants WHERE access_pin = %s", (pin,))
        if not cur.fetchone():
            return pin
    raise RuntimeError("Nao foi possivel gerar um PIN unico.")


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
                    access_pin TEXT UNIQUE,
                    sizes TEXT NOT NULL DEFAULT '',
                    favorites TEXT NOT NULL DEFAULT '',
                    dislikes TEXT NOT NULL DEFAULT '',
                    notes TEXT NOT NULL DEFAULT '',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """
            )
            # Migracao segura caso a tabela ja exista no Neon
            cur.execute("ALTER TABLE participants ADD COLUMN IF NOT EXISTS access_pin TEXT;")
            cur.execute("ALTER TABLE participants ADD COLUMN IF NOT EXISTS sizes TEXT NOT NULL DEFAULT '';")
            cur.execute("ALTER TABLE participants ADD COLUMN IF NOT EXISTS favorites TEXT NOT NULL DEFAULT '';")
            cur.execute("ALTER TABLE participants ADD COLUMN IF NOT EXISTS dislikes TEXT NOT NULL DEFAULT '';")
            cur.execute("ALTER TABLE participants ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';")
            cur.execute(
                """
                CREATE UNIQUE INDEX IF NOT EXISTS idx_participants_access_pin
                ON participants (access_pin)
                WHERE access_pin IS NOT NULL;
                """
            )

            # Gera PIN automaticamente para participantes antigos sem PIN
            cur.execute(
                "SELECT id FROM participants WHERE access_pin IS NULL OR access_pin = ''"
            )
            for row in cur.fetchall():
                pin = generate_unique_pin(cur)
                cur.execute(
                    "UPDATE participants SET access_pin = %s WHERE id = %s",
                    (pin, row["id"]),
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


def build_receiver_profile(row: dict) -> dict:
    return {
        "name": row["receiver_name"],
        "wishlist": row["receiver_wishlist"] or "",
        "sizes": row["receiver_sizes"] or "",
        "favorites": row["receiver_favorites"] or "",
        "dislikes": row["receiver_dislikes"] or "",
        "notes": row["receiver_notes"] or "",
    }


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


# ===================== API PUBLICA (PARTICIPANTE VIA PIN) =====================

@app.route("/api/public/info", methods=["GET"])
def api_public_info():
    with get_db() as conn:
        with conn.cursor() as cur:
            settings = get_settings(cur)
            cur.execute("SELECT COUNT(*) AS total FROM participants")
            total = cur.fetchone()["total"]
            cur.execute("SELECT COUNT(*) AS drawn_count FROM draws WHERE drawn = TRUE")
            drawn_count = cur.fetchone()["drawn_count"]

    return jsonify(
        {
            "event_name": settings.get("event_name", "Amigo Secreto de Natal"),
            "budget": settings.get("budget", ""),
            "event_date": settings.get("event_date", ""),
            "draw_open": settings.get("draw_open") == "1",
            "total_participants": total,
            "drawn_count": drawn_count,
        }
    )


@app.route("/api/profile/access", methods=["POST"])
def api_profile_access():
    """
    Participante informa seu PIN pessoal para entrar no perfil.
    - Se ja sorteou, retorna imediatamente quem tirou + informacoes completas da pessoa.
    - Se ainda nao sorteou, libera a roleta para rodar 1 unica vez.
    """
    data = request.get_json(silent=True) or {}
    pin = "".join(ch for ch in str(data.get("pin") or "") if ch.isalnum()).strip()
    if not pin:
        return jsonify({"error": "Digite o seu PIN de acesso."}), 400

    with get_db() as conn:
        with conn.cursor() as cur:
            settings = get_settings(cur)
            draw_open = settings.get("draw_open") == "1"

            cur.execute(
                "SELECT id, name, access_pin FROM participants WHERE access_pin = %s",
                (pin,),
            )
            participant = cur.fetchone()
            if not participant:
                return jsonify({"error": "PIN invalido. Verifique o codigo com o organizador."}), 404

            cur.execute(
                """
                SELECT
                    d.drawn,
                    d.drawn_at,
                    r.name AS receiver_name,
                    r.wishlist AS receiver_wishlist,
                    r.sizes AS receiver_sizes,
                    r.favorites AS receiver_favorites,
                    r.dislikes AS receiver_dislikes,
                    r.notes AS receiver_notes
                FROM draws d
                JOIN participants r ON r.id = d.receiver_id
                WHERE d.giver_id = %s
                """,
                (participant["id"],),
            )
            draw_row = cur.fetchone()

            # Lista de nomes apenas para animacao visual da roleta (se ainda nao rodou)
            cur.execute(
                "SELECT name FROM participants WHERE id <> %s ORDER BY name ASC",
                (participant["id"],),
            )
            pool_names = [r["name"] for r in cur.fetchall()]

    if not draw_open or not draw_row:
        return jsonify(
            {
                "ok": True,
                "giver_name": participant["name"],
                "draw_open": False,
                "drawn": False,
                "receiver": None,
                "pool_names": [],
            }
        )

    if draw_row["drawn"]:
        return jsonify(
            {
                "ok": True,
                "giver_name": participant["name"],
                "draw_open": True,
                "drawn": True,
                "drawn_at": draw_row["drawn_at"].isoformat() if draw_row["drawn_at"] else None,
                "receiver": build_receiver_profile(draw_row),
                "pool_names": [],
            }
        )

    return jsonify(
        {
            "ok": True,
            "giver_name": participant["name"],
            "draw_open": True,
            "drawn": False,
            "receiver": None,
            "pool_names": pool_names,
        }
    )


@app.route("/api/spin", methods=["POST"])
def api_spin():
    """
    Roda o sorteio usando o PIN do participante.
    - Acao permitida 1 unica vez (lock FOR UPDATE no PostgreSQL).
    - Depois de rodar, qualquer acesso futuro com o PIN mostra o perfil salvo.
    """
    data = request.get_json(silent=True) or {}
    pin = "".join(ch for ch in str(data.get("pin") or "") if ch.isalnum()).strip()
    if not pin:
        return jsonify({"error": "PIN obrigatorio."}), 400

    with get_db() as conn:
        with conn.cursor() as cur:
            settings = get_settings(cur)
            if settings.get("draw_open") != "1":
                return (
                    jsonify({"error": "O sorteio ainda nao foi liberado pelo organizador."}),
                    403,
                )

            cur.execute(
                "SELECT id, name FROM participants WHERE access_pin = %s",
                (pin,),
            )
            giver = cur.fetchone()
            if not giver:
                return jsonify({"error": "PIN invalido."}), 404

            cur.execute(
                """
                SELECT
                    d.id,
                    d.drawn,
                    d.drawn_at,
                    r.name AS receiver_name,
                    r.wishlist AS receiver_wishlist,
                    r.sizes AS receiver_sizes,
                    r.favorites AS receiver_favorites,
                    r.dislikes AS receiver_dislikes,
                    r.notes AS receiver_notes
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
                    jsonify({"error": "Sorteio ainda nao preparado. Avise o organizador."}),
                    400,
                )

            already_drawn = bool(draw_row["drawn"])
            if not already_drawn:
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
            "already_drawn": already_drawn,
            "giver_name": giver["name"],
            "receiver": build_receiver_profile(draw_row),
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
                    p.access_pin,
                    p.wishlist,
                    p.sizes,
                    p.favorites,
                    p.dislikes,
                    p.notes,
                    COALESCE(d.drawn, FALSE) AS drawn,
                    d.drawn_at,
                    r.name AS receiver_name,
                    r.wishlist AS receiver_wishlist
                FROM participants p
                LEFT JOIN draws d ON d.giver_id = p.id
                LEFT JOIN participants r ON r.id = d.receiver_id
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
                    wishlist = parts[1][:300] if len(parts) > 1 else ""
                    if name:
                        entries.append((name, wishlist))
            else:
                name = (data.get("name") or "").strip()[:80]
                wishlist = (data.get("wishlist") or "").strip()[:300]
                if not name:
                    return jsonify({"error": "O nome e obrigatorio."}), 400
                entries.append((name, wishlist))

            for name, wishlist in entries:
                norm = normalize_name(name)
                pin = generate_unique_pin(cur)
                cur.execute(
                    """
                    INSERT INTO participants (name, name_norm, wishlist, access_pin)
                    VALUES (%s, %s, %s, %s)
                    ON CONFLICT (name_norm) DO NOTHING
                    RETURNING id
                    """,
                    (name, norm, wishlist, pin),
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


@app.route("/api/admin/participants/<int:participant_id>/details", methods=["PUT"])
@admin_required
def api_admin_update_participant_details(participant_id: int):
    """Permite ao admin salvar informacoes especificas de cada pessoa a qualquer momento."""
    data = request.get_json(silent=True) or {}
    wishlist = (data.get("wishlist") or "").strip()[:400]
    sizes = (data.get("sizes") or "").strip()[:200]
    favorites = (data.get("favorites") or "").strip()[:300]
    dislikes = (data.get("dislikes") or "").strip()[:300]
    notes = (data.get("notes") or "").strip()[:600]

    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE participants
                SET wishlist = %s,
                    sizes = %s,
                    favorites = %s,
                    dislikes = %s,
                    notes = %s
                WHERE id = %s
                """,
                (wishlist, sizes, favorites, dislikes, notes, participant_id),
            )
            if cur.rowcount == 0:
                return jsonify({"error": "Participante nao encontrado."}), 404
        conn.commit()
    return jsonify({"ok": True})


@app.route("/api/admin/participants/<int:participant_id>/regenerate-pin", methods=["POST"])
@admin_required
def api_admin_regenerate_pin(participant_id: int):
    with get_db() as conn:
        with conn.cursor() as cur:
            new_pin = generate_unique_pin(cur)
            cur.execute(
                "UPDATE participants SET access_pin = %s WHERE id = %s",
                (new_pin, participant_id),
            )
            if cur.rowcount == 0:
                return jsonify({"error": "Participante nao encontrado."}), 404
        conn.commit()
    return jsonify({"ok": True, "access_pin": new_pin})


@app.route("/api/admin/participants/<int:participant_id>", methods=["DELETE"])
@admin_required
def api_admin_delete_participant(participant_id: int):
    with get_db() as conn:
        with conn.cursor() as cur:
            settings = get_settings(cur)
            if settings.get("draw_open") == "1":
                return (
                    jsonify({"error": "Resete o sorteio antes de remover participantes."}),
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
