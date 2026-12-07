# Publicar gratis y que quede siempre activa

Piezas (todas con plan gratuito): **Supabase** guarda los datos · **Render** corre el servidor · **UptimeRobot** lo mantiene despierto.
Los datos viven en Supabase, no en el servidor: si Render reinicia o se duerme, no se pierde nada.

## 1. Supabase (base de datos)
1. Crea una cuenta en supabase.com y un proyecto nuevo. Guarda la **contraseña de la base** que eliges (no la podrás ver después, solo restablecer).
2. Botón **Connect** (arriba) → copia la cadena **Session pooler** (puerto 5432). Se parece a:
   `postgresql://postgres.xxxx:[TU-CLAVE]@aws-0-REGION.pooler.supabase.com:5432/postgres`
   Reemplaza `[TU-CLAVE]` por tu contraseña. Si tiene símbolos (`@ : / # ?`), escríbelos codificados (`%40 %3A %2F %23 %3F`) o elige una clave solo con letras y números.
3. No necesitas crear tablas: la app las crea sola al arrancar (`src/migrations/001_init.sql`). Esa migración también activa **RLS** en todas las tablas para que nadie pueda leerlas con la clave pública de Supabase.

## 2. Crear tu cuenta de superadmin (desde tu computadora, una sola vez)
Necesitas Node.js 18+ (https://nodejs.org).

    cp .env.example .env        # y pega tu DATABASE_URL dentro de .env
    npm install
    npm run create-admin -- tuusuario "Tu Nombre" superadmin

Imprime una clave temporal; la app te pedirá cambiarla al entrar. **No uses `seed-demo` con la base real** (crea usuarios con clave `demo1234`).

## 3. Render (servidor)
1. Sube esta carpeta a un repositorio de GitHub (`.env` y `node_modules` ya están excluidos por `.gitignore`).
2. En Render: **New → Blueprint** (usa `render.yaml`) o **New → Web Service** con Build `npm install`, Start `npm start`, plan **Free**, Health Check Path `/api/health`.
3. Variables de entorno: `DATABASE_URL` (la cadena del paso 1), `NODE_ENV=production`, `SESSION_HOURS=12`.
4. Despliega. Render te da una dirección `https://...onrender.com`.

## 4. Mantenerla siempre activa (UptimeRobot)
El plan gratis de Render se duerme tras 15 minutos sin visitas, y los proyectos gratis de Supabase se pausan tras 1 semana sin actividad.
1. Crea una cuenta gratis en uptimerobot.com → **Add New Monitor** → tipo HTTP(s).
2. URL: `https://TU-APP.onrender.com/api/health`, intervalo: el más corto que permita el plan gratis (5 minutos).
3. Ese endpoint consulta la base, así que **también evita la pausa de Supabase**.

## 5. Bot de WhatsApp (encuestas)
1. Consigue un número **solo para el bot** (por ejemplo, un chip aparte) con WhatsApp instalado en un teléfono, y agrégalo al grupo.
2. Entra al panel como superadmin → **Encuestas** → **Conectar**. Aparece un código QR.
3. En el teléfono del bot: WhatsApp → **Dispositivos vinculados** → **Vincular un dispositivo** → escanea el código.
4. Cuando diga «Conectado», elige el grupo y pulsa **Guardar grupo**.

La sesión queda guardada en Supabase: si Render se reinicia, el bot se reconecta solo, sin volver a escanear.

**Cambiar el número del bot**: Encuestas → Configurar → **Desconectar**, luego **Conectar** y escanea el QR con el teléfono del número nuevo (que debe estar en el grupo) y vuelve a elegir el grupo. Antes, pulsa **Recibir respuestas** en las encuestas que sigan recibiendo votos: WhatsApp cifra los votos para el número que envió la encuesta, así que el número nuevo no podrá leer los que lleguen después. Los puntos, el ranking y las cuentas vinculadas no cambian.

Importante:
- Ejecuta **una sola copia** del servidor. Dos servidores con la misma sesión se desconectan entre sí.
- El bot solo anota votos mientras el servidor está despierto. Por eso el monitor de UptimeRobot (paso 4) también es necesario aquí. Si el servidor se durmió, WhatsApp suele entregar los votos pendientes al reconectar, pero no está garantizado.
- El bot no es una integración oficial de WhatsApp: usa el mismo sistema que WhatsApp Web. Con pocos mensajes al día el riesgo es bajo, pero WhatsApp podría bloquear el número. Por eso **nunca uses el número de una administradora**.
- Variable opcional `RANKING_TZ` (por defecto `America/Guayaquil`): zona horaria con la que se decide a qué mes pertenece una encuesta en el ranking.

## 6. «Generar encuesta» (IA gratis)
El botón **Generar encuesta** usa dos servicios con plan gratuito. Ninguno pide tarjeta.

1. **Gemini (obligatorio)**: entra a https://aistudio.google.com con una cuenta de Google → **Get API key** → **Create API key**. Copia la clave.
2. **Tavily (opcional, para las encuestas de opinión)**: crea una cuenta en https://tavily.com → copia la clave que empieza con `tvly-`. El plan gratis da 1.000 búsquedas al mes; cada encuesta de opinión usa una.
3. En Render → tu servicio → **Environment** → agrega `GEMINI_API_KEY` y, si la tienes, `TAVILY_API_KEY`. Guarda: Render reinicia solo.
4. En el panel, como superadmin: **Encuestas → Configurar** → «Fuentes para Generar encuesta»:
   - **Canal de WhatsApp**: pega el enlace del canal (`https://whatsapp.com/channel/…`) y pulsa **Seguir canal**. El bot lo sigue y lee sus publicaciones recientes.
   - **Grupo de avisos**: el número del bot tiene que estar en ese grupo. Desde que lo eliges, guarda lo que se publique ahí (WhatsApp no le da los mensajes anteriores).
   - **Mínimo de caracteres** (400 por defecto): solo los textos largos (traducciones de Weverse, textos descriptivos) sirven para las encuestas de dato. Los mensajes seguidos de una misma persona se unen.
   - **Firma de la imagen**: el texto pequeño de arriba en la imagen de resultados.

Cómo funciona:
- **Dato**: la IA lee una publicación del canal o de avisos y arma una pregunta con su respuesta correcta. Muestra la frase de la publicación que la demuestra.
- **Opinión** («Si TXT fueran animales…»): busca en internet lo que comenta el fandom y arma las opciones con lo más mencionado. Sin respuesta correcta.
- Siempre se abre como **borrador**: la administradora la revisa (la IA puede equivocarse) y luego la envía.
- **Publicar resultados**: después de «Recibir respuestas», el bot envía al grupo una imagen pastel con los porcentajes.

Límites y avisos:
- `GEN_DAILY_LIMIT` (opcional, por defecto 30): cuántas encuestas se pueden generar por día entre todas.
- `GEMINI_MODEL` (por defecto `gemini-3.8-flash`) y `GEMINI_FALLBACK_MODEL` (por defecto `gemini-3.5-flash-lite`, se usa si el primero se queda sin cupo).
- En el plan gratuito, Google puede usar lo que se le envía para mejorar sus productos. Solo se le mandan textos sobre TXT y las preguntas anteriores, nunca datos de las integrantes.
- Google y Tavily pueden cambiar sus planes gratuitos. Si un día no hay cupo, el botón lo avisa y la encuesta se escribe a mano como siempre.

## Respaldos (importante)
El plan gratis de Supabase no incluye copias de seguridad automáticas. De vez en cuando, desde tu computadora (necesita `pg_dump`, viene con PostgreSQL):

    pg_dump "TU_DATABASE_URL" -Fc -f respaldo-$(date +%F).dump

## Si algo falla
- *No arranca en Render*: mira los Logs. "Falta la variable DATABASE_URL" = no la pegaste en el panel.
- *Error de conexión / ENETUNREACH*: usa la cadena **Session pooler**, no la "Direct connection".
- *Tras días sin uso la base no responde*: entra al panel de Supabase y pulsa **Resume project**.
- *«Falta la clave de Gemini»*: agrega `GEMINI_API_KEY` en Render (paso 6).
- *No aparecen publicaciones para generar*: revisa que el canal y el grupo de avisos estén elegidos y que haya textos de al menos el mínimo de caracteres.
- *El bot aparece desconectado*: mira los Logs (líneas `[whatsapp]`). Si cerraron la sesión desde el teléfono, vuelve a conectarlo desde **Encuestas**.
