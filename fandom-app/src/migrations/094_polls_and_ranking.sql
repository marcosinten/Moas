-- Encuestas por WhatsApp, puntos de dinamicas y ranking.

-- Puntos que vale participar en una dinamica (los decide la administradora).
ALTER TABLE events ADD COLUMN points INTEGER NOT NULL DEFAULT 1 CHECK(points BETWEEN 0 AND 1000);

-- Al eliminar un integrante se eliminan tambien todos sus puntajes.
ALTER TABLE participations DROP CONSTRAINT participations_member_id_fkey,
  ADD CONSTRAINT participations_member_id_fkey FOREIGN KEY(member_id) REFERENCES members(id) ON DELETE CASCADE;

-- Sesion del bot (credenciales y claves de cifrado de WhatsApp). Asi un reinicio de Render no obliga a escanear el QR.
CREATE TABLE wa_session(key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- Grupo al que el bot envia las encuestas (una sola fila).
CREATE TABLE wa_config(
 id INTEGER PRIMARY KEY CHECK(id=1), group_jid TEXT, group_name TEXT,
 updated_by INTEGER REFERENCES admins(id) ON DELETE SET NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
INSERT INTO wa_config(id) VALUES(1);
-- Nombre que cada persona muestra en WhatsApp, para reconocer los votos sin identificar.
CREATE TABLE wa_names(jid TEXT PRIMARY KEY, name TEXT NOT NULL CHECK(char_length(name)<=100), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
-- Cuentas de WhatsApp vinculadas a mano: a un integrante, o descartadas (por ejemplo, una administradora).
CREATE TABLE wa_identities(
 jid TEXT PRIMARY KEY, member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
 ignored BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(ignored OR member_id IS NOT NULL));
CREATE INDEX wa_identities_member ON wa_identities(member_id);

-- draft: borrador · sent: enviada, el bot anota los votos · closed: respuestas recibidas, puntos asignados.
CREATE TABLE polls(
 id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 question TEXT NOT NULL CHECK(char_length(btrim(question)) BETWEEN 1 AND 255),
 options JSONB NOT NULL CHECK(jsonb_typeof(options)='array' AND jsonb_array_length(options) BETWEEN 2 AND 12),
 correct_option INTEGER CHECK(correct_option IS NULL OR correct_option>=0),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN('draft','sent','closed')),
 created_by INTEGER NOT NULL REFERENCES admins(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 sent_by INTEGER REFERENCES admins(id), sent_at TIMESTAMPTZ, group_jid TEXT,
 wa_msg_id TEXT UNIQUE, wa_message TEXT,
 closed_by INTEGER REFERENCES admins(id), closed_at TIMESTAMPTZ,
 answer_sent_at TIMESTAMPTZ,
 CHECK(status='draft' OR (sent_at IS NOT NULL AND wa_msg_id IS NOT NULL)),
 CHECK(status<>'closed' OR closed_at IS NOT NULL));
CREATE INDEX polls_status ON polls(status, sent_at);

-- Ultimo voto de cada persona. Al recibir respuestas se marca "counted" y se vincula al integrante (member_id).
CREATE TABLE poll_votes(
 poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
 voter_jid TEXT NOT NULL, voter_pn TEXT, voter_lid TEXT,
 options JSONB NOT NULL DEFAULT '[]', vote_ts BIGINT NOT NULL DEFAULT 0,
 counted BOOLEAN NOT NULL DEFAULT false,
 member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
 ignored BOOLEAN NOT NULL DEFAULT false,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(poll_id, voter_jid));
CREATE INDEX poll_votes_member ON poll_votes(member_id) WHERE counted;

ALTER TABLE wa_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE poll_votes ENABLE ROW LEVEL SECURITY;
