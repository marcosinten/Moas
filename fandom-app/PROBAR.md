# Cómo probar el sistema

Necesitas Node.js 18 o superior (https://nodejs.org) y una base PostgreSQL: lo más fácil es un proyecto gratis de Supabase
(mira DESPLIEGUE.md, paso 1). Usa un proyecto de **pruebas**, separado del real.

    cp .env.example .env     # pega tu DATABASE_URL; para probar en local borra la línea NODE_ENV=production
    npm install
    npm run seed-demo        # SOLO PARA PRUEBAS: crea 3 administradoras y 12 integrantes de ejemplo
    npm start

Abre http://localhost:3000   (con un Postgres local sin SSL agrega `DB_SSL=false` en .env)

Usuarios de prueba (clave `demo1234`): **laura** (superadmin), **sofia**, **mia**.
Para ver las invitaciones abre dos ventanas: una en modo normal con laura y otra en modo incógnito con sofia.

## Qué probar
1. laura -> Votaciones -> Crear: nombre, fecha, hora, supervisora (Sofía) y colaboradoras.
2. sofia -> 🔔: aparece la invitación; Aceptar. laura recibe el aviso y ve a Sofía confirmada (✔).
3. Entrar a la votación: ✔/✖ por integrante; al marcar ✔ se abre la ventana de votos (+ / −, nunca menos de 0). Guardar participación.
4. Finalizar: queda bloqueada (solo se puede eliminar). Aparece en 🕒 Historial.
5. laura -> Administradoras: crear, editar (nombre, usuario, rol, activa), restablecer clave (muestra la clave temporal una sola vez) y eliminar. Las administradoras que ya participaron en dinámicas o votaciones se dan de baja en lugar de borrarse; nadie puede eliminarse a sí misma y siempre queda al menos una superadmin activa.
6. **Seleccionar varios**: en Integrantes, Dinámicas, Votaciones y Administradoras, el botón "Seleccionar varios" activa la selección (clic en las cards, "Seleccionar todo", Esc para salir) y permite eliminar en bloque. Dentro de una dinámica o votación sirve para marcar varios integrantes como "Participó" / "No participó" de una vez (luego se pulsa "Guardar participación").
7. **Encuestas**: Nueva encuesta (pregunta, de 2 a 12 opciones y, si quieres, la respuesta correcta) → **Enviar al grupo** (necesita el bot conectado; ver DESPLIEGUE.md) → el grupo vota → **Recibir respuestas**: muestra cuántas votaron y cuántas se identificaron, da 1 punto a cada integrante y cierra la encuesta. **Publicar resultados**: el bot envía al grupo una imagen pastel con los porcentajes (y la respuesta correcta, si la tenía). No da puntos.
8. **Cómo reconoce a cada integrante**: primero por el celular registrado y, si no tiene número, por su **@usuario de WhatsApp** (el que aparece en su perfil de WhatsApp, no el de Instagram o TikTok). **Votos sin identificar**: votos que no coinciden con ningún celular ni usuario registrado. Se vinculan a un integrante (recibe los puntos y se recuerda para las próximas) o se descartan (por ejemplo, una administradora).
9. **Dinámicas**: al crearlas se elige cuántos **puntos** vale participar; cada integrante marcado con ✔ los suma.
10. **Generar encuesta** (necesita `GEMINI_API_KEY`; ver DESPLIEGUE.md, paso 6): elige **Dato** (sale de una publicación larga del canal o del grupo de avisos) u **Opinión** (sale de lo que comenta el fandom en internet), y un tema si quieres. Se abre el formulario con la encuesta propuesta y su fuente: revísala, corrígela si hace falta y guárdala o envíala.
11. **Ranking**: Mensual (cada mes empieza de cero) y Anual (total del año), en las pestañas General, Encuestas y Dinámicas. Al **eliminar** un integrante se borran todos sus puntos; para conservar su historial, edítalo y desmarca «Activo en el grupo».

## Para usar de verdad (sin datos de prueba)
Usa la base real y crea tu cuenta con `npm run create-admin -- usuario "Nombre" superadmin`. Luego sigue DESPLIEGUE.md.
