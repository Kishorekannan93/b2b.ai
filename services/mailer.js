const nodemailer = require('nodemailer');

async function sendEmail({ host, port, user, pass, fromName, to, subject, body, attachments = [] }) {
  if (!user || !pass) {
    throw new Error('SMTP credentials (email and app password) are required.');
  }

  const cleanPass = String(pass).replace(/\s+/g, '');

  const transporter = nodemailer.createTransport({
    host: host || 'smtp.gmail.com',
    port: Number(port) || 587,
    secure: Number(port) === 465,
    auth: { user, pass: cleanPass }
  });

  const from = fromName ? `"${fromName}" <${user}>` : user;

  const info = await transporter.sendMail({
    from,
    to,
    subject,
    text: body,
    attachments
  });

  return info.messageId;
}

module.exports = { sendEmail };
