import nodemailer from 'nodemailer';
import { config as appConfig } from '../../config.js';

let transporter;
function getTransporter() {
  // Without SMTP_URL, emails are rendered and recorded but not sent (handy for demos and tests).
  transporter ??= nodemailer.createTransport(appConfig.smtpUrl || { jsonTransport: true });
  return transporter;
}

export const sendEmail = {
  type: 'sendEmail',
  label: 'Send Email',
  category: 'action',
  retryable: true,
  description: 'Send an email over SMTP. Without SMTP_URL it records the email instead of sending it.',
  fields: [
    { key: 'to', label: 'To', type: 'text', placeholder: '{{trigger.body.email}}', default: '' },
    { key: 'subject', label: 'Subject', type: 'text', default: '' },
    { key: 'body', label: 'Body', type: 'textarea', default: '' },
    { key: 'retries', label: 'Retries', type: 'number', default: 3 },
  ],
  outputs: ['default'],

  validate(config) {
    const errors = [];
    if (!String(config.to ?? '').trim()) errors.push('"To" is required');
    if (!String(config.subject ?? '').trim()) errors.push('Subject is required');
    return errors;
  },

  async execute({ config, render }) {
    const message = {
      from: appConfig.mailFrom,
      to: render(config.to),
      subject: render(config.subject),
      text: render(config.body ?? ''),
    };
    const info = await getTransporter().sendMail(message);
    return {
      output: {
        messageId: info.messageId,
        to: message.to,
        subject: message.subject,
        delivered: Boolean(appConfig.smtpUrl),
      },
    };
  },
};

export const log = {
  type: 'log',
  label: 'Log',
  category: 'action',
  description: 'Write a message to the run log. Useful while building.',
  fields: [{ key: 'message', label: 'Message', type: 'textarea', placeholder: 'New lead: {{trigger.body.email}}', default: '' }],
  outputs: ['default'],
  validate: () => [],
  async execute({ config, render }) {
    const message = render(config.message ?? '');
    return { output: { message } };
  },
};
