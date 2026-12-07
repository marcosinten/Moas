# Moas · Panel de gestión para una comunidad de fans

Aplicación web para que un equipo de administradoras gestione a las integrantes de una comunidad de fans: registro de integrantes, eventos y votaciones, participación, notificaciones y tarjetas de cumpleaños automáticas.

El código está en la carpeta [`fandom-app/`](fandom-app).

## Funcionalidades

- **Acceso seguro**: inicio de sesión con contraseñas cifradas (scrypt) y sesiones guardadas en la base de datos con cookie HttpOnly.
- **Roles**: superadministradora y administradoras, con perfiles, alta, edición, baja y restablecimiento de clave.
- **Integrantes**: registro con país y celular o usuario, y registro de quién agregó a cada integrante.
- **Eventos y votaciones**: creación en tres pasos, horarios según el país, invitación a colaboradoras y control de participación.
- **Notificaciones** de invitaciones y confirmaciones entre administradoras.
- **Cumpleaños**: tarjetas automáticas personalizadas con código QR de canciones.
- **Encuestas por WhatsApp**: un bot (Baileys) envía la encuesta al grupo con un botón; al pulsar «Recibir respuestas» reconoce a cada integrante por su celular y le suma 1 punto de participación.
- **Generar encuesta con IA (gratis)**: Gemini propone encuestas de dato a partir de las traducciones y avisos del canal y del grupo de avisos, o de opinión a partir de lo que comenta el fandom en internet (Tavily). La administradora la revisa antes de enviarla.
- **Imagen de resultados**: el bot publica en el grupo una imagen pastel con los porcentajes, dibujada en el servidor (SVG → PNG con resvg, tipografía Fredoka y emojis Twemoji).
- **Ranking de puntos**: mensual y anual, por encuestas (automáticas) y dinámicas (con los puntos que decide cada administradora).
- Selección múltiple para acciones en bloque.

## Tecnologías

| Área | Herramientas |
|---|---|
| Backend | Node.js · Express |
| Base de datos | PostgreSQL (Supabase) con migraciones SQL versionadas |
| Frontend | HTML · CSS · JavaScript sin frameworks |
| Despliegue | Render (Blueprint con `render.yaml`) |
| IA y búsqueda | Gemini (`@google/genai`) · Tavily (planes gratuitos) |

## Arquitectura

```text
fandom-app/
├── src/
│   ├── server.js       arranque del servidor
│   ├── core/           configuración, base de datos, migraciones y validación
│   ├── migrations/     cambios de la base de datos (001_init.sql, 002_…)
│   └── modules/        auth · members · events · notifications · profiles · birthdays · whatsapp · polls · ranking
├── public/             interfaz web
└── scripts/            creación de la primera administradora y datos de prueba
```

Cada módulo registra sus propias rutas `/api/...`, de modo que el frontend se puede reemplazar sin tocar el backend. Más detalle en [ARQUITECTURA.md](fandom-app/ARQUITECTURA.md).

## Ejecutar en local

Requisitos: Node.js 20+ y una base PostgreSQL (por ejemplo, un proyecto gratuito de Supabase).

```bash
cd fandom-app
cp .env.example .env      # agrega tu DATABASE_URL
npm install
npm run seed-demo         # solo para pruebas: crea usuarios y datos de ejemplo
npm start                 # http://localhost:3000
```

Guía de pruebas: [PROBAR.md](fandom-app/PROBAR.md) · Guía de despliegue: [DESPLIEGUE.md](fandom-app/DESPLIEGUE.md)

## Autor

**Marcos Chulde** · Estudiante de Ingeniería en Software, UNEMI · [github.com/marcosinten](https://github.com/marcosinten)
