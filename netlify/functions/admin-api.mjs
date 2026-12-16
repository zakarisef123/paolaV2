import { getStore } from "@netlify/blobs";
import { createApi } from "../shared/admin-core.mjs";
import { sendMail } from "../shared/mailer.mjs";
import { aspsms } from "../shared/sms.mjs";

const api = createApi(() => getStore({ name: "homeomed-admin", region: "eu-central-1", consistency: "strong" }), { sendMail, sms: aspsms });

export default async (req, context) => api(req, { ip: context && context.ip });

export const config = { path: "/api/admin/*" };
