// index.js — Panel simple de mensualidades (CRUD + DM en embed, sin avisos automáticos)
// Requisitos: discord.js v14, sqlite3, dayjs, dotenv
// Instala: npm i discord.js sqlite3 dayjs dotenv

require("dotenv").config();

const {
  Client, GatewayIntentBits, Partials, REST, Routes,
  SlashCommandBuilder, PermissionFlagsBits,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder,
  TextInputBuilder, TextInputStyle, InteractionType, Events
} = require("discord.js");

const sqlite3 = require("sqlite3").verbose();
const dayjs = require("dayjs");
const utc = require("dayjs/plugin/utc");
const tz = require("dayjs/plugin/timezone");
dayjs.extend(utc); dayjs.extend(tz);

// Config (.env)
const TZ = process.env.TZ || "America/Mexico_City";
const EMBED_COLOR = Number("0x" + (process.env.EMBED_COLOR || "F8BBD0")); // rosita claro por default
const DM_IMAGE_URL = (process.env.DM_IMAGE_URL || "").trim();            // banner (opcional)
const DM_SHOW_THUMBNAIL = (process.env.DM_SHOW_THUMBNAIL || "false").toLowerCase() === "true";

// --- DB ---
const db = new sqlite3.Database("./mensualidades_simple.db");
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS businesses(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE,
    due_day INTEGER CHECK(due_day BETWEEN 1 AND 31),
    contact_user_id TEXT,
    notes TEXT,
    created_at TEXT
  )`);
});

// --- Client ---
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.DirectMessages],
  partials: [Partials.Channel],
});

// --- Slash command: /mensualidad panel ---
const commands = [
  new SlashCommandBuilder()
    .setName("mensualidad")
    .setDescription("Panel de mensualidades (simple)")
    .addSubcommand(sc => sc.setName("panel").setDescription("Publica el panel con botones"))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .toJSON()
];

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
  await rest.put(
    Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID),
    { body: commands }
  );
  console.log("Slash commands listos ✅");
}

// --- Helpers ---
function nowLocal() { return dayjs().tz(TZ); }
function parseUserIdFromInput(str) {
  if (!str) return null;
  const m = str.match(/<?@?!?(\d{15,25})>?/);
  return m ? m[1] : null;
}
function isValidCdnOrImage(url) {
  if (!url) return false;
  const lower = url.toLowerCase();
  const extOK = /\.(png|jpg|jpeg|gif|webp)(\?.*)?$/.test(lower);
  const cdnOK = /^https?:\/\/cdn\.discordapp\.com\/\S+/.test(lower);
  return extOK || cdnOK;
}

// --- Panel UI ---
function buildPanelEmbed() {
  return new EmbedBuilder()
    .setTitle("📋 Panel de Mensualidades (Simple)")
    .setDescription("Usa los botones para gestionar negocios y mensajes.")
    .addFields(
      { name: "➕ Agregar negocio", value: "Registra un negocio (solo lista, **no** envía avisos)." },
      { name: "✉️ DM", value: "Envía un mensaje directo en embed (color e imagen desde .env)." },
      { name: "🗑️ Eliminar negocio", value: "Elimina un negocio por nombre." },
      { name: "📅 Ver próximos pagos", value: "Muestra los próximos cortes por fecha." }
    )
    .setFooter({ text: "Lollipop • Mensualidades (simple)" })
    .setTimestamp(new Date());
}
function buildPanelButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("mm_add").setLabel("➕ Agregar negocio").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("mm_dm").setLabel("✉️ DM").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("mm_delete").setLabel("🗑️ Eliminar negocio").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("mm_upcoming").setLabel("📅 Ver próximos pagos").setStyle(ButtonStyle.Secondary)
  );
}

// --- Modals ---
function showAddBusinessModal(interaction) {
  const modal = new ModalBuilder().setCustomId("modal_add_business").setTitle("Agregar negocio");
  const name = new TextInputBuilder().setCustomId("mb_name").setLabel("Nombre del negocio").setPlaceholder("Ej: Spooky Coffee").setStyle(TextInputStyle.Short).setRequired(true);
  const day = new TextInputBuilder().setCustomId("mb_due").setLabel("Día de corte (1-31)").setPlaceholder("Ej: 15").setStyle(TextInputStyle.Short).setRequired(true);
  const contact = new TextInputBuilder().setCustomId("mb_contact").setLabel("Usuario (ID o @mención) - opcional").setPlaceholder("@Usuario o 123456...").setStyle(TextInputStyle.Short).setRequired(false);
  const notes = new TextInputBuilder().setCustomId("mb_notes").setLabel("Notas (opcional)").setStyle(TextInputStyle.Paragraph).setRequired(false);
  modal.addComponents(
    new ActionRowBuilder().addComponents(name),
    new ActionRowBuilder().addComponents(day),
    new ActionRowBuilder().addComponents(contact),
    new ActionRowBuilder().addComponents(notes)
  );
  return interaction.showModal(modal);
}
function showDeleteBusinessModal(interaction) {
  const modal = new ModalBuilder().setCustomId("modal_del_business").setTitle("Eliminar negocio");
  const name = new TextInputBuilder().setCustomId("md_name").setLabel("Nombre exacto del negocio").setStyle(TextInputStyle.Short).setRequired(true);
  modal.addComponents(new ActionRowBuilder().addComponents(name));
  return interaction.showModal(modal);
}
function showDmModal(interaction) {
  const modal = new ModalBuilder().setCustomId("modal_dm").setTitle("Enviar DM");
  const to = new TextInputBuilder()
    .setCustomId("dm_to")
    .setLabel("Usuario (ID o @mención)")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(50);
  const msg = new TextInputBuilder()
    .setCustomId("dm_msg")
    .setLabel("Mensaje")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(1000);

  modal.addComponents(
    new ActionRowBuilder().addComponents(to),
    new ActionRowBuilder().addComponents(msg)
  );
  return interaction.showModal(modal);
}

// --- Upcoming list ---
function makeUpcomingList(cb) {
  const today = nowLocal().date();
  const thisMonth = nowLocal().month() + 1;
  const thisYear = nowLocal().year();

  db.all(`SELECT * FROM businesses`, (err, rows) => {
    if (err || !rows?.length) return cb(null, []);
    const enriched = [];
    for (const r of rows) {
      let month = thisMonth;
      let year = thisYear;
      if (r.due_day < today) {
        const next = nowLocal().add(1, "month");
        month = next.month() + 1;
        year = next.year();
      }
      const dateStr = dayjs(`${year}-${String(month).padStart(2, "0")}-${String(r.due_day).padStart(2, "0")}`).tz(TZ);
      enriched.push({ ...r, next_date: dateStr.valueOf(), label: dateStr.format("YYYY-MM-DD") });
    }
    enriched.sort((a, b) => a.next_date - b.next_date);
    cb(null, enriched);
  });
}

// --- Interactions ---
client.on("interactionCreate", async (i) => {
  try {
    // Slash
    if (i.isChatInputCommand() && i.commandName === "mensualidad" && i.options.getSubcommand() === "panel") {
      const embed = buildPanelEmbed();
      const row = buildPanelButtons();
      await i.reply({ embeds: [embed], components: [row] });
      return;
    }

    // Botones
    if (i.isButton()) {
      if (i.customId === "mm_add")   return showAddBusinessModal(i);
      if (i.customId === "mm_delete") return showDeleteBusinessModal(i);
      if (i.customId === "mm_dm")    return showDmModal(i);
      if (i.customId === "mm_upcoming") {
        return makeUpcomingList(async (_e, list) => {
          if (!list?.length) return i.reply({ content: "No hay negocios registrados aún.", ephemeral: true });
          const lines = list
            .slice(0, 20)
            .map(r => `**${r.label}** — ${r.name} (día ${r.due_day}) ${r.contact_user_id ? `— <@${r.contact_user_id}>` : ""}`);
          await i.reply({
            content: `📅 **Próximos cortes**:\n${lines.join("\n")}`,
            ephemeral: true
          });
        });
      }
    }

    // Modals
    if (i.type === InteractionType.ModalSubmit) {
      // Agregar
      if (i.customId === "modal_add_business") {
        const name = i.fields.getTextInputValue("mb_name").trim();
        const dueStr = i.fields.getTextInputValue("mb_due").trim();
        const theContact = (i.fields.getTextInputValue("mb_contact") || "").trim();
        const notes = (i.fields.getTextInputValue("mb_notes") || "").trim();

        const due_day = parseInt(dueStr, 10);
        if (isNaN(due_day) || due_day < 1 || due_day > 31) {
          return i.reply({ content: "El día de corte debe ser un número entre 1 y 31.", ephemeral: true });
        }
        const contact_user_id = parseUserIdFromInput(theContact);

        db.run(
          `INSERT INTO businesses(name, due_day, contact_user_id, notes, created_at)
           VALUES (?,?,?,?,?)
           ON CONFLICT(name) DO UPDATE SET
             due_day=excluded.due_day,
             contact_user_id=excluded.contact_user_id,
             notes=excluded.notes`,
          [name, due_day, contact_user_id || null, notes || null, new Date().toISOString()],
          function (err) {
            if (err) return i.reply({ content: "Error guardando en la base de datos.", ephemeral: true });
            return i.reply({ content: `✅ Negocio ${name} registrado/actualizado (corte día ${due_day}).`, ephemeral: true });
          }
        );
        return;
      }

      // Eliminar
      if (i.customId === "modal_del_business") {
        const name = i.fields.getTextInputValue("md_name").trim();
        db.run(`DELETE FROM businesses WHERE name = ?`, [name], function () {
          if (this.changes) {
            return i.reply({ content: `🗑️ Eliminado: ${name}.`, ephemeral: true });
          }
          return i.reply({ content: `No encontré ${name}.`, ephemeral: true });
        });
        return;
      }

      // DM (embed usa color/imagen del .env y thumbnail opcional)
      if (i.customId === "modal_dm") {
        const toStr = i.fields.getTextInputValue("dm_to").trim();
        const msg = i.fields.getTextInputValue("dm_msg").trim();
        const uid = parseUserIdFromInput(toStr);
        if (!uid) return i.reply({ content: "No pude leer el usuario. Usa ID o @mención.", ephemeral: true });

        const user = await client.users.fetch(uid).catch(() => null);
        if (!user) return i.reply({ content: "No pude obtener al usuario.", ephemeral: true });

        const embed = new EmbedBuilder()
          .setTitle("📅 Recordatorio de pago")
          .setDescription(msg)
          .setColor(EMBED_COLOR)
          .setFooter({ text: "Lollipop • Mensualidades" })
          .setTimestamp(new Date());

        if (DM_SHOW_THUMBNAIL) {
          embed.setThumbnail(client.user.displayAvatarURL());
        }
        if (isValidCdnOrImage(DM_IMAGE_URL)) {
          embed.setImage(DM_IMAGE_URL);
        }

        try {
          await user.send({ embeds: [embed] });
          return i.reply({ content: `✉️ DM enviado a <@${uid}> (embed).`, ephemeral: true });
        } catch {
          return i.reply({ content: "No pude enviar DM (tal vez lo tiene cerrado).", ephemeral: true });
        }
      }
    }
  } catch (err) {
    console.error(err);
    if (i.isRepliable()) i.reply({ content: "Ocurrió un error inesperado.", ephemeral: true }).catch(() => {});
  }
});

// Listo para futuras versiones (sin warning de deprecación)
client.once(Events.ClientReady, (c) => {
  console.log(`Conectado como ${c.user.tag}`);
});

(async () => {
  await registerCommands().catch(console.error);
  await client.login(process.env.DISCORD_TOKEN);
})();
