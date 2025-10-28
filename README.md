# Lolli Reminder (Simple Panel)

Panel **simple** para gestionar mensualidades de negocios en Discord:
- ➕ Agregar negocio (solo registra, **no** envía avisos)
- ✉️ DM a un usuario
- 🗑️ Eliminar negocio
- 📅 Ver próximos pagos

Usa **SQLite** para persistencia. No incluye recordatorios automáticos.

## Requisitos
- Node.js 18 o superior
- Un bot de Discord (token, client id) y un servidor (guild id).

## Instalación
```bash
npm install
```

## Configuración
Crea un archivo `.env` en la raíz con:
```
DISCORD_TOKEN=tu_token
CLIENT_ID=tu_client_id
GUILD_ID=tu_guild_id
TZ=America/Mexico_City
```

> Puedes cambiar `TZ` a tu zona horaria.

## Uso
Inicia el bot:
```bash
npm start
```
En tu servidor de Discord, ejecuta:
```
/mensualidad panel
```
Obtendrás un embed con 4 botones. La base se crea en `mensualidades_simple.db`.

## Estructura
- `index.js` — Código del bot (panel y lógica CRUD/DM)
- `package.json` — Dependencias y scripts
- `.env.example` — Plantilla de variables de entorno
- `.gitignore` — Ignora la base SQLite y el `.env`

## Notas
- Si no aparecen los comandos, reinicia el bot o verifica `CLIENT_ID` y `GUILD_ID`.
- Si un usuario tiene los DMs cerrados, el botón **DM** no podrá enviarle mensajes.
