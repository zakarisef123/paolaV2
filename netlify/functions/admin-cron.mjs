// Tâche planifiée : rappels par e-mail et SMS 24 h avant les rendez-vous, envois en attente, ménage.
import { getStore } from "@netlify/blobs";
import { createApi } from "../shared/admin-core.mjs";
import { sendMail } from "../shared/mailer.mjs";
import { aspsms } from "../shared/sms.mjs";

const api = createApi(() => getStore({ name: "homeomed-admin", region: "eu-central-1", consistency: "strong" }), { sendMail, sms: aspsms });

export default async () => {
  try {
    const r = await api.cron();
    console.log("admin-cron", JSON.stringify(r));
  } catch (e) {
    console.error("admin-cron", e);
  }
};

export const config = { schedule: "*/10 * * * *" };
