// Envoi d'e-mails par le serveur SMTP de la praticienne (Infomaniak, Google, Microsoft…).
export async function sendMail(smtp, msg) {
  const { default: nodemailer } = await import("nodemailer");
  const port = Number(smtp.port) || 587;
  const transport = nodemailer.createTransport({
    host: smtp.host, port, secure: port === 465, requireTLS: port === 587,
    auth: { user: smtp.user, pass: smtp.pass },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000,
  });
  try { return await transport.sendMail(msg); }
  finally { transport.close(); }
}
