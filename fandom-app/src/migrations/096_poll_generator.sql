-- «Generar encuesta»: fuentes (canal de WhatsApp y grupo de avisos), imagen de resultados y límite diario.

-- Canal y grupo de avisos que lee el bot, largo mínimo de los textos que sirven y firma de la imagen de resultados.
ALTER TABLE wa_config
  ADD COLUMN channel_jid TEXT, ADD COLUMN channel_name TEXT,
  ADD COLUMN notices_jid TEXT, ADD COLUMN notices_name TEXT,
  ADD COLUMN min_chars INTEGER NOT NULL DEFAULT 400 CHECK(min_chars BETWEEN 50 AND 5000),
  ADD COLUMN brand TEXT NOT NULL DEFAULT 'alw_ txt dinámicas' CHECK(char_length(btrim(brand)) BETWEEN 1 AND 40);

-- Textos que llegan del canal o del grupo de avisos. Los mensajes seguidos de una misma persona se unen en uno
-- (una traducción larga enviada en partes). "keys": huella de cada mensaje, para no guardarlo dos veces.
CREATE TABLE source_posts(
 id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 chat_jid TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN('channel','notices')), author_jid TEXT,
 keys TEXT[] NOT NULL, text TEXT NOT NULL CHECK(char_length(text) BETWEEN 1 AND 20000),
 posted_at TIMESTAMPTZ NOT NULL, last_at TIMESTAMPTZ NOT NULL,
 used INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX source_posts_chat ON source_posts(chat_jid, last_at DESC);
CREATE INDEX source_posts_keys ON source_posts USING GIN(keys);

-- Cada vez que se pulsa «Generar encuesta» (para el límite diario del plan gratuito).
CREATE TABLE poll_generations(
 id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
 kind TEXT NOT NULL CHECK(kind IN('fact','opinion')), ok BOOLEAN NOT NULL DEFAULT false,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX poll_generations_day ON poll_generations(created_at);

-- De dónde salió una encuesta generada (publicación del canal/avisos o enlaces de internet) y cuándo se publicaron los resultados.
ALTER TABLE polls ADD COLUMN source JSONB, ADD COLUMN results_sent_at TIMESTAMPTZ;

ALTER TABLE source_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE poll_generations ENABLE ROW LEVEL SECURITY;
